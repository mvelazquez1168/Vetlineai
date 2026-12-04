import { Router } from "express";
import { randomBytes } from "crypto";
import { config } from "../config";
import { pool } from "../db";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import {
  conexionDe,
  conexionesDeLaClinica,
  conexionConTokens,
  configurarConexion,
  desconectar,
  guardarConexion,
} from "../calendario/conexiones";
import { proveedorCalendarioActivo } from "../calendario/proveedorCalendarioActivo";
import {
  conexionDelCanal,
  entrantes,
  reconciliar,
  sellarAvisoPush,
} from "../calendario/sincronizar";

// ---------------------------------------------------------------------
// Las rutas del calendario externo (prompt 05, §3 y §5).
//
// LA REGLA DE PERMISOS, que es la que ordena todo este archivo: **nadie
// conecta ni desconecta la cuenta de otra persona**. Por eso ninguna
// ruta de conexión recibe un `personaId`: todas usan el de la sesión. Si
// recibiera uno, un administrador podría conectar el calendario personal
// de un médico, que es exactamente lo que el prompt prohíbe, y el
// permiso `calendario.conectar_propio` dejaría de significar «propio».
//
// Lo único que el administrador puede ver —con `calendario.ver_estado`—
// es el ESTADO: quién está conectado, cuándo sincronizó y si hay
// errores. Nunca un token, nunca el contenido del calendario.
// ---------------------------------------------------------------------

export const calendarioRouter = Router();
calendarioRouter.use(authenticate, withTenantClient);
calendarioRouter.use(soloPersonalDeLaClinica());

/**
 * El `state` de OAuth, guardado en memoria del proceso.
 *
 * ¿Por qué no en la base? Porque vive noventa segundos y es de un solo
 * uso: una tabla para esto sería una tabla que hay que limpiar. Si el
 * backend se reinicia en medio de la autorización, el canje falla con
 * «la autorización venció, vuelva a intentar», que es la respuesta
 * correcta.
 *
 * SIRVE PARA ALGO CONCRETO: sin él, cualquiera podría hacerle abrir al
 * médico una URL de callback con su propio código y quedarse conectado
 * al calendario de otro (el CSRF del flujo OAuth).
 */
const estadosPendientes = new Map<
  string,
  { tenantId: string; personaId: string; creadoEn: number }
>();

function limpiarEstadosViejos(): void {
  const corte = Date.now() - 5 * 60_000;
  for (const [k, v] of estadosPendientes) if (v.creadoEn < corte) estadosPendientes.delete(k);
}

function urlDeRetorno(): string {
  return `${config.frontendUrl}/mi-perfil/calendario`;
}

// ---------------------------------------------------------------------
// MI CALENDARIO
// ---------------------------------------------------------------------

/** El estado de mi conexión, y con qué proveedor está corriendo el sistema. */
calendarioRouter.get("/mio", async (req, res) => {
  const proveedor = proveedorCalendarioActivo();
  const disponible = proveedor.disponible();
  const conexion = await conexionDe(req.db!, req.auth!.tenantId!, req.auth!.userId);
  res.json({
    proveedor: proveedor.nombre,
    // Se dice en la pantalla, no solo en el log de arranque: un médico
    // que ve «conectado» tiene derecho a saber si eso está escribiendo
    // en su Google real o en el simulado de desarrollo.
    simulado: proveedor.nombre === "simulado",
    disponible: disponible.ok,
    falta: disponible.ok ? null : disponible.falta,
    conexion,
  });
});

/** Empieza la autorización: devuelve a dónde hay que ir. */
calendarioRouter.post(
  "/mio/conectar",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const proveedor = proveedorCalendarioActivo();
    const disponible = proveedor.disponible();
    if (!disponible.ok) {
      return res.status(503).json({
        error: `El calendario no está configurado: falta ${disponible.falta}. El resto del sistema funciona igual.`,
      });
    }
    limpiarEstadosViejos();
    const estado = randomBytes(24).toString("base64url");
    estadosPendientes.set(estado, {
      tenantId: req.auth!.tenantId!,
      personaId: req.auth!.userId,
      creadoEn: Date.now(),
    });
    res.json({ url: proveedor.urlDeAutorizacion(estado, urlDeRetorno()) });
  }
);

/** El regreso de la autorización: se canjea el código y se guardan los tokens. */
calendarioRouter.post(
  "/mio/callback",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const { codigo, estado } = req.body ?? {};
    if (typeof codigo !== "string" || typeof estado !== "string") {
      return res.status(400).json({ error: "Faltan el código y el estado de la autorización." });
    }
    limpiarEstadosViejos();
    const pendiente = estadosPendientes.get(estado);
    if (!pendiente) {
      return res.status(400).json({
        error: "La autorización venció o no corresponde a esta sesión. Vuelva a intentarlo.",
      });
    }
    // EL ESTADO ES DE QUIEN LO PIDIÓ. Que coincida con la sesión es lo
    // que impide que el código autorizado por una persona termine
    // guardado como conexión de otra.
    if (
      pendiente.personaId !== req.auth!.userId ||
      pendiente.tenantId !== req.auth!.tenantId
    ) {
      return res.status(403).json({ error: "Esa autorización no es suya." });
    }
    estadosPendientes.delete(estado);

    const proveedor = proveedorCalendarioActivo();
    try {
      const tokens = await proveedor.canjearCodigo(codigo, urlDeRetorno());
      const conexionId = await guardarConexion(req.db!, {
        tenantId: req.auth!.tenantId!,
        personaId: req.auth!.userId,
        proveedor: proveedor.nombre,
        cuenta: tokens.cuenta,
        tokenAcceso: tokens.tokenAcceso,
        tokenRefresco: tokens.tokenRefresco,
        tokenExpira: tokens.expiraEn,
        calendarioId: null,
      });
      await req.db!.query(
        `INSERT INTO cal_bitacora (tenant_id, conexion_id, tipo, detalle)
         VALUES ($1, $2, 'conectada', $3)`,
        [req.auth!.tenantId!, conexionId, `Conectada la cuenta ${tokens.cuenta ?? "(sin correo)"}.`]
      );
      res.json({ ok: true, conexionId });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "No se pudo conectar." });
    }
  }
);

/** Los calendarios de mi cuenta, para elegir en cuál aparecen las citas. */
calendarioRouter.get(
  "/mio/calendarios",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const publica = await conexionDe(req.db!, req.auth!.tenantId!, req.auth!.userId);
    if (!publica || publica.estado === "desconectado") {
      return res.status(404).json({ error: "No tiene un calendario conectado." });
    }
    const conexion = await conexionConTokens(req.db!, publica.id);
    if (!conexion) return res.status(404).json({ error: "No tiene un calendario conectado." });
    try {
      res.json({ calendarios: await proveedorCalendarioActivo().listarCalendarios(conexion) });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "No se pudo consultar." });
    }
  }
);

/** En qué calendario aparecen las citas, y si el nombre del cliente va en el evento. */
calendarioRouter.patch(
  "/mio",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const { calendarioId, incluirCliente } = req.body ?? {};
    await configurarConexion(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      calendarioId: typeof calendarioId === "string" ? calendarioId : undefined,
      incluirCliente: typeof incluirCliente === "boolean" ? incluirCliente : undefined,
    });
    res.json({ conexion: await conexionDe(req.db!, req.auth!.tenantId!, req.auth!.userId) });
  }
);

/** Desconectar: revoca afuera y borra los tokens. */
calendarioRouter.delete(
  "/mio",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const r = await desconectar(req.db!, req.auth!.tenantId!, req.auth!.userId);
    res.json(r);
  }
);

/**
 * Sincronizar ahora, a mano.
 *
 * Existe porque en desarrollo no hay avisos push y esperar dos minutos
 * al job mientras se prueba algo es una invitación a creer que no
 * funciona. Es solo sobre la conexión PROPIA.
 */
calendarioRouter.post(
  "/mio/sincronizar",
  exigirPermiso("calendario.conectar_propio"),
  async (req, res) => {
    const publica = await conexionDe(req.db!, req.auth!.tenantId!, req.auth!.userId);
    if (!publica || publica.estado === "desconectado") {
      return res.status(404).json({ error: "No tiene un calendario conectado." });
    }
    // FUERA DE LA TRANSACCIÓN DE LA REQUEST: la sincronización llama al
    // proveedor, y sostener la transacción durante una llamada de red es
    // el `idle in transaction` que este proyecto ya tuvo que corregir.
    // `cerrarTransaccion` deja la request sin conexión tomada.
    await req.cerrarTransaccion?.();
    const r = await entrantes(publica.id);
    res.json(r);
  }
);

// ---------------------------------------------------------------------
// EL ESTADO, PARA EL ADMINISTRADOR (§4, «estado visible»)
// ---------------------------------------------------------------------

calendarioRouter.get("/estado", exigirPermiso("calendario.ver_estado"), async (req, res) => {
  const conexiones = await conexionesDeLaClinica(req.db!, req.auth!.tenantId!);
  const bitacora = await req.db!.query(
    `SELECT b.id, b.tipo, b.detalle, b.creado_en, p.nombre AS persona
       FROM cal_bitacora b
       LEFT JOIN cal_conexiones c ON c.id = b.conexion_id
       LEFT JOIN personas p ON p.id = c.persona_id
      WHERE b.tenant_id = $1
      ORDER BY b.creado_en DESC LIMIT 100`,
    [req.auth!.tenantId!]
  );
  const proveedor = proveedorCalendarioActivo();
  res.json({
    proveedor: proveedor.nombre,
    simulado: proveedor.nombre === "simulado",
    // En desarrollo los avisos push no existen y la reconciliación es
    // el único mecanismo. Se dice acá para que nadie interprete
    // «sincronizado hace 2 minutos» como «sincroniza al instante».
    avisosPushPosibles: Boolean(config.backendUrlPublica?.startsWith("https://")),
    conexiones,
    bitacora: bitacora.rows,
  });
});

calendarioRouter.post(
  "/estado/:conexionId/reconciliar",
  exigirPermiso("calendario.ver_estado"),
  async (req, res) => {
    const r = await req.db!.query<{ id: string }>(
      `SELECT id FROM cal_conexiones WHERE id = $1 AND tenant_id = $2`,
      [req.params.conexionId, req.auth!.tenantId!]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "Esa conexión no existe." });
    await req.cerrarTransaccion?.();
    res.json(await reconciliar(req.params.conexionId));
  }
);

// ---------------------------------------------------------------------
// EL AVISO PUSH DEL PROVEEDOR — SIN SESIÓN
// ---------------------------------------------------------------------

/**
 * Router aparte y montado en su propio prefijo, porque Google llama
 * **sin sesión**: no hay token ni tenant en esa llamada.
 *
 * LO QUE NO HACE: confiar en el contenido. El aviso de Google no dice
 * qué cambió, solo que algo cambió en ese canal. Así que acá no se lee
 * nada del cuerpo: se resuelve el canal, se dispara la sincronización
 * —que SÍ consulta al proveedor con nuestros tokens— y se contesta 200.
 * Un aviso falso no puede hacer más que provocar una sincronización de
 * más.
 *
 * SE CONTESTA 200 SIEMPRE, incluso si el canal no existe. Google
 * reintenta y después desactiva el canal ante los errores, y un canal
 * desactivado deja a la clínica sin avisos sin que nadie se entere.
 */
export const avisosCalendarioRouter = Router();

avisosCalendarioRouter.post("/", async (req, res) => {
  const canalId = req.header("X-Goog-Channel-ID");
  const estadoRecurso = req.header("X-Goog-Resource-State");
  res.status(200).end();
  // EL «HOLA» INICIAL SE REGISTRA IGUAL, aunque no haya nada que
  // sincronizar: es la prueba de que Google **alcanza** esta dirección.
  // Sin esta línea, la única forma de saber si el canal sirve de algo
  // era esperar a que alguien moviera un evento y ver si la agenda
  // cambiaba antes de los dos minutos de la corrida.
  console.log(
    `[calendario] aviso push recibido: canal=${canalId ?? "(sin canal)"} estado=${
      estadoRecurso ?? "(sin estado)"
    }`
  );
  if (!canalId) return;
  try {
    const conexionId = await conexionDelCanal(canalId);
    if (!conexionId) {
      console.warn(`[calendario] el aviso push es de un canal desconocido: ${canalId}`);
      return;
    }
    // EL SELLO DEL AVISO, ANTES DE SINCRONIZAR. Si se pusiera después,
    // un error de la sincronización dejaría la pantalla diciendo que
    // nunca llegó ningún aviso, cuando sí llegó: son dos hechos
    // distintos y la pantalla los muestra por separado.
    await sellarAvisoPush(conexionId);
    if (estadoRecurso === "sync") return; // el «hola» inicial de Google
    await entrantes(conexionId);
  } catch (e) {
    console.error(
      "[calendario] el aviso push no se pudo atender:",
      e instanceof Error ? e.message : e
    );
  }
});

/**
 * El canje del código en el simulado, para poder probar el flujo
 * completo sin salir del sistema.
 *
 * Solo existe con el proveedor simulado. Con Google, la redirección la
 * hace Google y esta ruta no se usa: devolver un código válido acá en
 * producción sería una puerta para conectarse como otro.
 */
avisosCalendarioRouter.get("/simulado/autorizar", async (req, res) => {
  if (proveedorCalendarioActivo().nombre !== "simulado") {
    return res.status(404).end();
  }
  const estado = String(req.query.state ?? "");
  res.redirect(
    `${config.frontendUrl}/mi-perfil/calendario?code=${encodeURIComponent(
      `simulado:${estado}`
    )}&state=${encodeURIComponent(estado)}`
  );
});

/** Para el verificador: la cola pendiente de un tenant, sin tocar tokens. */
export async function pendientesEnCola(tenantId: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM cal_cola WHERE tenant_id = $1 AND estado = 'pendiente'`,
    [tenantId]
  );
  return Number(r.rows[0]?.n ?? 0);
}
