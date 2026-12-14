import { createHash, randomInt } from "crypto";
import { PoolClient } from "pg";
import {
  ETIQUETA_DEL_GRUPO,
  Grupo,
  consentimientosDe,
  registrarConsentimiento,
} from "../crm/consentimientos";
import { registrarInteraccion } from "../crm/interacciones";
import { enviarCorreoTransaccional } from "../correos";
import { nombreDePila } from "../nombreDePila";

// ---------------------------------------------------------------------
// MI CUENTA — pantalla 14.
//
// ---------------------------------------------------------------------
// LOS CUATRO INTERRUPTORES SON EL CONSENTIMIENTO DEL CRM
// ---------------------------------------------------------------------
//
// No una copia, y la diferencia es todo el punto: lo que el cliente
// apaga acá la clínica lo ve apagado en la ficha, queda en el historial
// de consentimientos —que es la prueba legal— y lo respeta
// `puedeEnviar()`, que es el único cuello de botella por el que pasa
// cualquier envío.
//
// La fuente que se registra es `respuesta_cliente`: lo decidió él, no
// la recepción. Esa distinción existe en el CRM desde el principio y
// acá es donde se vuelve verdadera.
//
// ---------------------------------------------------------------------
// EL CORREO SE CAMBIA CON UN CÓDIGO, EL RESTO NO
// ---------------------------------------------------------------------
//
// El teléfono y la dirección se cambian y listo. El correo no: es LA
// LLAVE de la app —con él se pide el código de acceso— así que
// cambiarlo a ciegas deja a alguien afuera de su propia cuenta por un
// dedazo, o peor, deja entrar a quien escribió mal el suyo y cayó en
// una casilla ajena. Se manda un código a la dirección NUEVA y recién
// cuando vuelve se cambia.
// ---------------------------------------------------------------------

export interface DatosDeLaCuenta {
  nombre: string;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
}

export async function datosDeLaCuenta(
  db: PoolClient,
  propietarioId: string
): Promise<DatosDeLaCuenta> {
  const r = await db.query<DatosDeLaCuenta>(
    `SELECT nombre, email, telefono, direccion FROM propietarios WHERE id = $1`,
    [propietarioId]
  );
  return r.rows[0];
}

export type ResultadoDato = { ok: true } | { ok: false; error: string };

/**
 * El teléfono y la dirección, que se cambian directo.
 *
 * Y QUEDA EN LA LÍNEA DE TIEMPO. Hoy `PATCH /api/propietarios/:id`
 * solo registra el cambio de la identificación: nombre, correo,
 * teléfono y dirección se cambian sin dejar rastro. Que el dueño los
 * cambie desde su teléfono, sin que nadie de la clínica esté mirando,
 * hace que ese rastro pase de conveniente a necesario: si mañana un
 * recordatorio no llegó, la clínica tiene que poder ver que el número
 * cambió el martes.
 */
export async function cambiarDatos(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  datos: { telefono?: string | null; direccion?: string | null }
): Promise<ResultadoDato> {
  const antes = await datosDeLaCuenta(db, propietarioId);
  const telefono =
    datos.telefono === undefined ? antes.telefono : (datos.telefono ?? "").trim() || null;
  const direccion =
    datos.direccion === undefined ? antes.direccion : (datos.direccion ?? "").trim() || null;

  if (telefono !== null && telefono.replace(/\D/g, "").length < 8) {
    return { ok: false, error: "Ese teléfono no parece completo." };
  }
  if (direccion !== null && direccion.length > 300) {
    return { ok: false, error: "La dirección es demasiado larga." };
  }
  if (telefono === antes.telefono && direccion === antes.direccion) return { ok: true };

  await db.query(`UPDATE propietarios SET telefono = $2, direccion = $3 WHERE id = $1`, [
    propietarioId,
    telefono,
    direccion,
  ]);

  const cambios: string[] = [];
  if (telefono !== antes.telefono) cambios.push(`teléfono: ${antes.telefono ?? "—"} → ${telefono ?? "—"}`);
  if (direccion !== antes.direccion) cambios.push("dirección");
  await registrarInteraccion(db, {
    tenantId,
    // `nota_manual` y no un tipo nuevo: `crm_tipos_evento` y el tipo de
    // TypeScript son dos listas del mismo concepto y
    // `verificar_tipos_interaccion.ts` falla si difieren. Agregar un
    // tipo obliga a tocar las dos, y acá no hace falta.
    tipo: "nota_manual",
    propietarioId,
    origenTabla: "propietarios",
    // `origenId` EN NULO, Y NO EL ID DEL CLIENTE. `registrarInteraccion`
    // deduplica por `(tipo, origen_tabla, origen_id)` cuando hay
    // origen: con el id del cliente ahí, la PRIMERA vez que cambia sus
    // datos se registra y todas las siguientes se descartan en
    // silencio. Lo encontró el verificador —cambió el correo, después
    // el teléfono, y el segundo no dejó rastro—. Esto no viene de una
    // fila que pueda repetirse: es un hecho con su fecha.
    origenId: null,
    resumen: `El dueño cambió sus datos desde la app — ${cambios.join("; ")}`,
  });
  return { ok: true };
}

// ---------------------------------------------------------------------
// EL CORREO
// ---------------------------------------------------------------------

const MINUTOS_DE_VIGENCIA = 10;

export type ResultadoCorreo =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Paso 1: mandar el código a la dirección nueva.
 *
 * El código se guarda hasheado, igual que el de entrar, y con
 * `proposito = 'cambiar_correo'` para que no sirva para iniciar sesión.
 */
export async function pedirCodigoDeCorreo(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  emailNuevo: string
): Promise<ResultadoCorreo> {
  const email = emailNuevo.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "Esa dirección no parece válida." };
  }
  const actual = await datosDeLaCuenta(db, propietarioId);
  if ((actual.email ?? "").toLowerCase() === email) {
    return { ok: false, error: "Ese ya es su correo." };
  }
  // NO SE DICE SI LA DIRECCIÓN YA ES DE OTRO CLIENTE. Contestar «ese
  // correo ya está registrado» convertiría esta pantalla en una forma
  // de averiguar quién es cliente de la clínica. El código se manda
  // igual y el cambio falla después, con un mensaje que no distingue.
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.query(
    `INSERT INTO app_cli_codigos
       (tenant_id, propietario_id, email, codigo_hash, vence_en, proposito)
     VALUES ($1,$2,$3,$4, now() + ($5 || ' minutes')::interval, 'cambiar_correo')`,
    [
      tenantId,
      propietarioId,
      email,
      createHash("sha256").update(codigo, "utf8").digest("hex"),
      String(MINUTOS_DE_VIGENCIA),
    ]
  );
  await enviarCorreoTransaccional(db, tenantId, email, "correo_nuevo_codigo", {
    nombreCliente: nombreDePila(actual.nombre) || actual.nombre,
    codigo,
    minutos: MINUTOS_DE_VIGENCIA,
  });
  return { ok: true };
}

/** Paso 2: el código vuelve y el correo cambia. */
export async function confirmarCorreo(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  emailNuevo: string,
  codigo: string
): Promise<ResultadoCorreo> {
  const email = emailNuevo.trim().toLowerCase();
  const hash = createHash("sha256").update(codigo.trim(), "utf8").digest("hex");
  const r = await db.query<{ id: string }>(
    `SELECT id FROM app_cli_codigos
      WHERE tenant_id = $1 AND propietario_id = $2 AND email = $3
        AND proposito = 'cambiar_correo' AND codigo_hash = $4
        AND usado_en IS NULL AND vence_en > now()
      ORDER BY creado_en DESC LIMIT 1`,
    [tenantId, propietarioId, email, hash]
  );
  if (r.rows.length === 0) {
    return { ok: false, error: "Ese código no es válido o ya venció. Pida uno nuevo." };
  }

  const antes = await datosDeLaCuenta(db, propietarioId);
  try {
    await db.query(`UPDATE propietarios SET email = $2 WHERE id = $1`, [propietarioId, email]);
  } catch {
    return {
      ok: false,
      error: "No pudimos cambiar su correo. Llame a la clínica y lo resolvemos.",
    };
  }
  await db.query(`UPDATE app_cli_codigos SET usado_en = now() WHERE id = $1`, [r.rows[0].id]);
  await registrarInteraccion(db, {
    tenantId,
    tipo: "nota_manual",
    propietarioId,
    origenTabla: "propietarios",
    origenId: null, // Ver el comentario de `cambiarDatos`.
    resumen: `El dueño cambió su correo desde la app — ${antes.email ?? "—"} → ${email}`,
  });
  return { ok: true };
}

// ---------------------------------------------------------------------
// LOS RECORDATORIOS
// ---------------------------------------------------------------------

export interface Interruptor {
  grupo: Grupo;
  etiqueta: string;
  activo: boolean;
}

const ORDEN: Array<{ grupo: Grupo; etiqueta: string; finalidad: "salud" | "promociones" }> = [
  { grupo: "dosis", etiqueta: "Dosis de medicamentos", finalidad: "salud" },
  { grupo: "preventivos", etiqueta: "Vacunas y desparasitación", finalidad: "salud" },
  { grupo: "citas", etiqueta: "Citas", finalidad: "salud" },
  { grupo: "promociones", etiqueta: "Promociones de la clínica", finalidad: "promociones" },
];

/**
 * Los cuatro interruptores, tal como están en el CRM.
 *
 * SIN FILA, EL VALOR ES EL DE LA FINALIDAD, que es la regla que ya
 * existía: salud sin fila es sí (es el aviso que la clínica le debe) y
 * promociones sin fila es no (es opt-in, nadie autorizó nada).
 */
export async function interruptores(
  db: PoolClient,
  propietarioId: string
): Promise<Interruptor[]> {
  const filas = await consentimientosDe(db, propietarioId);
  return ORDEN.map((o) => {
    const porGrupo = filas.find((f) => f.canal === "correo" && f.grupo === o.grupo);
    if (porGrupo) return { grupo: o.grupo, etiqueta: o.etiqueta, activo: porGrupo.otorgado };
    const general = filas.find(
      (f) => f.canal === "correo" && f.finalidad === o.finalidad && !f.grupo
    );
    return {
      grupo: o.grupo,
      etiqueta: o.etiqueta,
      activo: general ? general.otorgado : o.finalidad === "salud",
    };
  });
}

export async function cambiarInterruptor(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  grupo: Grupo,
  activo: boolean
): Promise<ResultadoDato> {
  const o = ORDEN.find((x) => x.grupo === grupo);
  if (!o) return { ok: false, error: "Ese aviso no existe." };
  // LOS DOS CANALES A LA VEZ. El cliente apagó «dosis», no «dosis por
  // correo»: la pantalla no pregunta por canal y ofrecerle apagar uno
  // solo sería inventarle una decisión que no tomó. Si mañana la app
  // deja elegir canal, acá se separa.
  for (const canal of ["correo", "whatsapp"] as const) {
    await registrarConsentimiento(db, tenantId, {
      propietarioId,
      canal,
      finalidad: o.finalidad,
      grupo,
      otorgado: activo,
      fuente: "respuesta_cliente",
      nota: `Desde la app del cliente: ${ETIQUETA_DEL_GRUPO[grupo]}`,
    });
  }
  return { ok: true };
}

// ---------------------------------------------------------------------
// LAS SESIONES
// ---------------------------------------------------------------------

/**
 * Cerrar sesión en TODOS los dispositivos.
 *
 * Es lo que se toca cuando se perdió un teléfono, así que no deja
 * ninguna viva — tampoco la actual: quien lo pidió sabe que va a tener
 * que volver a entrar, y dejarse una sesión abierta sería justo la que
 * está en el teléfono perdido si lo pidió desde otro lado.
 */
export async function cerrarTodasLasSesiones(
  db: PoolClient,
  propietarioId: string
): Promise<number> {
  const r = await db.query(
    `UPDATE app_cli_sesiones SET cerrada_en = now()
      WHERE propietario_id = $1 AND cerrada_en IS NULL`,
    [propietarioId]
  );
  return r.rowCount ?? 0;
}
