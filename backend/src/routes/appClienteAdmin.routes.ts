import { Router } from "express";
import { PoolClient } from "pg";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { authenticate, withTenantClient } from "../middleware/auth";
import { conAlcanceTenant } from "../alcanceTenant";
import { SinCreditoParaIa } from "../expediente/labModelo";
import {
  panelDeLaClinica,
  publicar,
  retener,
  retirar,
  verPublicacion,
} from "../appCliente/publicaciones";
import {
  RespuestaIlegible,
  asegurarInforme,
  estaCompleto,
  guardarInforme,
  pedirBorradorAlModelo,
  verInforme,
  verInformePorId,
} from "../appCliente/informe";
import { prepararDocumento } from "../appCliente/documentos";
import { prepararResultado } from "../appCliente/resultados";
import {
  configuracion as configuracionDeSeguimiento,
  guardarConfiguracion as guardarConfiguracionDeSeguimiento,
} from "../appCliente/seguimiento";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
// --- Fase 3 ---
import { configuracion, guardarConfiguracion } from "../appCliente/reservas";
// --- Fase 4: el asistente ---
import {
  configuracion as configDelAsistente,
  guardarConfiguracion as guardarConfigDelAsistente,
  marcarRevisada,
  verConversacion,
} from "../appCliente/asistente";
import { bandeja, confirmar, proponerOtraHora, rechazar } from "../appCliente/solicitudes";
// --- Prompt 17: banners ---
import crypto from "crypto";
import { almacenamientoPrivado } from "../almacenamiento";
import {
  TOPE_DEL_CARRUSEL,
  archivar as archivarBanner,
  guardar as guardarBanner,
  listar as listarBanners,
  paraElCliente as bannersParaElCliente,
  reordenar as reordenarBanners,
  verBanner,
} from "../appCliente/banners";
import {
  FiltroDeQuienes,
  metricas as metricasDelBanner,
  quienesTocaron,
} from "../appCliente/bannerEventos";
import { crearIniciativa } from "../asesor/iniciativas";
import { aExcel, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import { requiereModulo } from "../tenantModulos";
import { guardarVersion, textoBase, versiones } from "../appCliente/terminos";
import { config } from "../config";
import { hoyEnLaClinica } from "../fecha";
import {
  FiltroParticipantes,
  buscarPremio,
  canjear as canjearPremio,
  configuracionDeRetos,
  guardarReto,
  listarRetos,
  participantes,
  publicacionesDelReto,
  resumenDelReto,
  verReto,
} from "../appCliente/retos";
import {
  prepararEnvio,
  resultadoDeAvisar,
  sugerencias as sugerenciasDeReto,
} from "../appCliente/retoAvisos";
import {
  configuracion as configuracionInstagram,
  guardarConfiguracion as guardarConfiguracionInstagram,
} from "../appCliente/instagram";
import { salidaDePremio } from "../appCliente/premioEnInventario";
import { datosDelReporte, reporteDelPatrocinador } from "../appCliente/reportePatrocinador";

// ---------------------------------------------------------------------
// LO QUE LA CLÍNICA CONFIGURA DE SU APP — fase 1, punto 3.
//
// Por ahora, los términos y la política de privacidad, más la dirección
// de la app para poder compartirla. El prompt 17 agrega acá los banners,
// y por eso el camino es `/app-cliente/admin` y no `/terminos-app`: lo
// que viene después cuelga de la misma rama.
//
// EL PERMISO ES `clinica.configurar`, el mismo que la pantalla de datos
// de la clínica y el de apariencia: redactar los términos que sus
// clientes aceptan es configurar la clínica, no operar la caja.
// ---------------------------------------------------------------------

export const appClienteAdminRouter = Router();

appClienteAdminRouter.use(authenticate, withTenantClient);
appClienteAdminRouter.use(soloPersonalDeLaClinica());
appClienteAdminRouter.use(requiereModulo("app_cliente"));

/**
 * El estado de la app de ESTA clínica: su dirección, sus versiones de
 * términos y el texto base por si no tiene ninguna.
 *
 * La dirección va en la respuesta porque es lo primero que la clínica
 * necesita —para pegarla en su Instagram o imprimirla en el mostrador— y
 * no hay ningún otro lugar donde se pueda ver.
 */
appClienteAdminRouter.get("/", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const t = await req.db!.query<{ nombre: string; slug: string | null; telefono: string | null }>(
      `SELECT nombre, slug, telefono FROM tenants WHERE id = $1`,
      [req.auth!.tenantId]
    );
    const clinica = t.rows[0];
    if (!clinica) return res.status(404).json({ error: "Esa clínica no existe." });

    res.json({
      direccion: clinica.slug ? `${config.frontendUrl}/c/${clinica.slug}` : null,
      slug: clinica.slug,
      versiones: await versiones(req.db!, req.auth!.tenantId!),
      // EL TEXTO BASE se calcula siempre y no se guarda de oficio: una
      // fila creada al encender el módulo sería una fila que hay que
      // migrar el día que el texto base cambie. La pantalla lo ofrece
      // como punto de partida y la clínica decide.
      textoBase: textoBase(clinica.nombre, clinica.telefono),
    });
  } catch (err) {
    console.error("GET /app-cliente/admin", err);
    res.status(500).json({ error: "No se pudo cargar la configuración de la app." });
  }
});

appClienteAdminRouter.post("/terminos", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const r = await guardarVersion(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      resumen: String(req.body?.resumen ?? ""),
      terminos: String(req.body?.terminos ?? ""),
      privacidad: String(req.body?.privacidad ?? ""),
      vigenteDesde: String(req.body?.vigenteDesde ?? ""),
      publicar: req.body?.publicar === true,
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json(r);
  } catch (err) {
    console.error("POST /app-cliente/admin/terminos", err);
    res.status(500).json({ error: "No se pudieron guardar los términos." });
  }
});

// =====================================================================
// FASE 2 · EL PANEL «PARA LA APP DEL CLIENTE»
//
// Todo lo de acá está detrás de `requiereModulo("app_cliente")`, que el
// router ya monta: el punto 7 pide que esto solo aparezca si la clínica
// tiene la app encendida, y con el gate en el router no hay forma de
// que una ruta nueva se olvide.
//
// EL PERMISO ES `expediente.escribir` Y NO `clinica.configurar`: publicar
// el informe de una visita es un acto clínico de quien atendió, no
// configuración de la clínica. Lo de arriba —los términos, la
// dirección— sí es configuración, y por eso tienen permisos distintos.
// =====================================================================

/** El panel de una mascota: lo publicado, lo retenido y lo pendiente. */
appClienteAdminRouter.get(
  "/panel/:pacienteId",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      const piezas = await panelDeLaClinica(req.db!, req.auth!.tenantId!, req.params.pacienteId);
      // CADA PIEZA CON SU TÍTULO. Una lista de uuid con un estado al
      // lado no le sirve a nadie: lo que el médico necesita saber es
      // «el informe del 2 de diciembre» y «el hemograma».
      const conTitulo: Array<Record<string, unknown>> = [];
      for (const p of piezas) {
        let titulo: string = p.tipo;
        let fecha: string | null = p.publicadoEn;
        if (p.tipo === "informe") {
          const r = await req.db!.query<{ fecha: string | null }>(
            `SELECT COALESCE(a.cerrada_en, a.creado_en)::date::text AS fecha
               FROM app_cli_informes i JOIN atenciones a ON a.id = i.atencion_id
              WHERE i.id = $1`,
            [p.referenciaId]
          );
          fecha = r.rows[0]?.fecha ?? fecha;
          // EL TÍTULO NO LLEVA LA FECHA. La llevaba, y en ISO
          // —«Informe de la visita del 2026-12-02»—, que es la forma en
          // que nadie escribe una fecha. La fecha viaja aparte, en
          // `fecha`, y la pantalla la escribe como el resto del
          // sistema: «2 dic 2026».
          titulo = "Informe de la visita";
        } else if (p.tipo === "documento") {
          const r = await req.db!.query<{ nombre_archivo: string }>(
            `SELECT nombre_archivo FROM archivos WHERE id = $1`,
            [p.referenciaId]
          );
          titulo = r.rows[0]?.nombre_archivo ?? "Documento";
        } else {
          const r = await req.db!.query<{ tipo_estudio: string }>(
            `SELECT e.tipo_estudio FROM exp_lab_interpretaciones li
               JOIN exp_estudios_lab e ON e.id = li.estudio_id WHERE li.id = $1`,
            [p.referenciaId]
          );
          titulo = r.rows[0]?.tipo_estudio ?? "Resultado de laboratorio";
        }
        conTitulo.push({ ...p, titulo, fecha });
      }
      res.json({ piezas: conTitulo });
    } catch (err) {
      console.error("GET /app-cliente/admin/panel/:pacienteId", err);
      res.status(500).json({ error: "No se pudo cargar el panel de la app." });
    }
  }
);

/**
 * Publicar, retirar y retener.
 *
 * Un solo endpoint con una acción y no tres rutas: las tres hacen lo
 * mismo —cambiar el estado de una publicación— y separarlas habría
 * obligado a repetir la validación del tipo y la referencia tres veces.
 */
appClienteAdminRouter.post(
  "/publicaciones/:tipo/:referenciaId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    const tipo = req.params.tipo;
    if (tipo !== "informe" && tipo !== "documento" && tipo !== "resultado") {
      return res.status(400).json({ error: "Tipo de publicación desconocido." });
    }
    const accion = req.body?.accion;
    const motivo = typeof req.body?.motivo === "string" ? req.body.motivo : null;
    try {
      let r;
      if (accion === "publicar") {
        // UN INFORME VACÍO NO SE PUBLICA. Sería mandarle al cliente una
        // hoja en blanco firmada por la clínica.
        if (tipo === "informe") {
          const i = await verInformePorId(req.db!, req.params.referenciaId);
          if (!i || !estaCompleto(i)) {
            return res.status(409).json({
              error:
                "El informe está vacío. Escriba al menos qué encontraron y qué van a hacer antes de publicarlo.",
            });
          }
        }
        r = await publicar(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId
        );
      } else if (accion === "retirar") {
        r = await retirar(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId,
          motivo
        );
      } else if (accion === "retener") {
        r = await retener(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId,
          motivo
        );
      } else {
        return res.status(400).json({ error: "La acción tiene que ser publicar, retirar o retener." });
      }
      if (!r.ok) return res.status(404).json({ error: r.error });
      res.json({ publicacion: r.publicacion });
    } catch (err) {
      console.error("POST /app-cliente/admin/publicaciones", err);
      res.status(500).json({ error: "No se pudo cambiar la publicación." });
    }
  }
);

// ---------------------------------------------------------------------
// EL INFORME DE LA VISITA
// ---------------------------------------------------------------------
appClienteAdminRouter.get(
  "/atenciones/:atencionId/informe",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      let informe = await verInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
      if (!informe) {
        // La fila la crea el cierre de la atención. Si la atención se
        // cerró antes de que existiera la fase 2 —o con el módulo
        // apagado— no está, y se crea al abrir el panel.
        await asegurarInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
        informe = await verInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
      }
      if (!informe) return res.status(404).json({ error: "Esa atención no existe." });
      res.json({
        informe,
        publicacion: await verPublicacion(req.db!, req.auth!.tenantId!, "informe", informe.id),
      });
    } catch (err) {
      console.error("GET /app-cliente/admin/atenciones/:id/informe", err);
      res.status(500).json({ error: "No se pudo cargar el informe." });
    }
  }
);

appClienteAdminRouter.put(
  "/atenciones/:atencionId/informe",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const nombre = await nombreDeLaPersona(req.db!, req.auth!.userId);
      const informe = await guardarInforme(
        req.db!,
        req.auth!.tenantId!,
        req.params.atencionId,
        {
          queEncontramos: String(req.body?.queEncontramos ?? ""),
          queHacemos: String(req.body?.queHacemos ?? ""),
          cuandoLlamar: String(req.body?.cuandoLlamar ?? ""),
          proximoControl: String(req.body?.proximoControl ?? ""),
        },
        { id: req.auth!.userId, nombre }
      );
      if (!informe) return res.status(404).json({ error: "Esa atención no tiene informe." });
      res.json({ informe });
    } catch (err) {
      console.error("PUT /app-cliente/admin/atenciones/:id/informe", err);
      res.status(500).json({ error: "No se pudo guardar el informe." });
    }
  }
);

/**
 * El borrador con IA.
 *
 * TRES PASOS, Y EL DEL MEDIO SIN TRANSACCIÓN: leer el contexto, cerrar
 * la transacción, llamar al modelo, y abrir una corta para guardar. Es
 * el patrón que `alcanceTenant.ts` existe para imponer, y acá importa
 * porque la llamada tarda entre diez y treinta segundos.
 *
 * SI NO HAY SALDO, SE DICE Y NO SE ROMPE. El punto 1 lo pide: «si la
 * clínica no tiene saldo, el médico puede escribirlo a mano». Un 402
 * con su frase es lo que permite que la pantalla ofrezca eso en vez de
 * un error rojo.
 */
appClienteAdminRouter.post(
  "/atenciones/:atencionId/informe/borrador",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    const tenantId = req.auth!.tenantId!;
    const personaId = req.auth!.userId;
    const atencionId = req.params.atencionId;
    try {
      await asegurarInforme(req.db!, tenantId, atencionId);
      const nombre = await nombreDeLaPersona(req.db!, personaId);
      // La llamada al modelo va con la transacción de la solicitud ya
      // cerrada. `pedirBorradorAlModelo` necesita un cliente para la
      // compuerta de crédito y el registro de uso, así que abre el suyo.
      await req.cerrarTransaccion!();

      let texto;
      try {
        texto = await conAlcanceTenant(
          tenantId,
          (db) => pedirBorradorAlModelo(db, { tenantId, personaId, atencionId }),
          personaId
        );
      } catch (err) {
        if (err instanceof SinCreditoParaIa) {
          return res.status(402).json({
            error: err.message,
            code: "SIN_CREDITO",
            sugerencia: "Puede escribir el resumen a mano y publicarlo igual.",
          });
        }
        if (err instanceof RespuestaIlegible) {
          return res.status(502).json({ error: err.message });
        }
        throw err;
      }

      const informe = await conAlcanceTenant(
        tenantId,
        (db) => guardarInforme(db, tenantId, atencionId, texto, { id: personaId, nombre }, true),
        personaId
      );
      res.json({
        informe,
        // SE DICE QUE ES UN BORRADOR, y que hay que leerlo. La pantalla
        // lo muestra arriba del texto: un resumen generado que alguien
        // publique sin leer es el riesgo de toda esta función.
        aviso:
          "Esto es un borrador escrito por el modelo a partir de su atención. Léalo y corríjalo antes de publicarlo.",
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/atenciones/:id/informe/borrador", err);
      res.status(500).json({ error: "No se pudo generar el borrador." });
    }
  }
);

// ---------------------------------------------------------------------
// COMPARTIR UN DOCUMENTO
// ---------------------------------------------------------------------
appClienteAdminRouter.post(
  "/documentos/:archivoId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const r = await prepararDocumento(req.db!, req.auth!.tenantId!, req.params.archivoId);
      if (!r.ok) return res.status(409).json({ error: r.error });
      // COMPARTIR Y PUBLICAR EN UN SOLO CLIC es lo normal para un
      // documento: a diferencia del informe, acá no hay nada que
      // redactar. `publicar: false` deja la puerta abierta a prepararlo
      // y publicarlo después.
      if (req.body?.publicar !== false) {
        await publicar(
          req.db!,
          req.auth!.tenantId!,
          "documento",
          req.params.archivoId,
          req.auth!.userId
        );
      }
      res.json({
        publicacion: await verPublicacion(
          req.db!,
          req.auth!.tenantId!,
          "documento",
          req.params.archivoId
        ),
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/documentos/:archivoId", err);
      res.status(500).json({ error: "No se pudo compartir el documento." });
    }
  }
);

// ---------------------------------------------------------------------
// EL RESULTADO DE LABORATORIO
//
// No genera nada: la explicación al cliente la escribe el médico en el
// panel del laboratorio (prompt 07e). Esto solo la lleva a la app.
// ---------------------------------------------------------------------
appClienteAdminRouter.post(
  "/resultados/:interpretacionId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const r = await prepararResultado(
        req.db!,
        req.auth!.tenantId!,
        req.params.interpretacionId
      );
      if (!r.ok) return res.status(409).json({ error: r.error });
      if (req.body?.publicar !== false) {
        await publicar(
          req.db!,
          req.auth!.tenantId!,
          "resultado",
          req.params.interpretacionId,
          req.auth!.userId
        );
      }
      res.json({
        publicacion: await verPublicacion(
          req.db!,
          req.auth!.tenantId!,
          "resultado",
          req.params.interpretacionId
        ),
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/resultados/:id", err);
      res.status(500).json({ error: "No se pudo publicar el resultado." });
    }
  }
);

// ---------------------------------------------------------------------
// LA CONFIGURACIÓN DEL SEGUIMIENTO
// ---------------------------------------------------------------------
appClienteAdminRouter.get(
  "/seguimiento",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      // LOS TIPOS QUE LA CLÍNICA USA DE VERDAD, no una lista inventada:
      // salen de sus propias atenciones y de su catálogo de plantillas.
      const tipos = await req.db!.query<{ tipo: string }>(
        `SELECT DISTINCT tipo_consulta AS tipo FROM atenciones
          WHERE tenant_id = $1 AND tipo_consulta IS NOT NULL
          ORDER BY 1`,
        [req.auth!.tenantId]
      );
      res.json({
        tipos: tipos.rows.map((t) => t.tipo),
        configuracion: await configuracionDeSeguimiento(req.db!, req.auth!.tenantId!),
      });
    } catch (err) {
      console.error("GET /app-cliente/admin/seguimiento", err);
      res.status(500).json({ error: "No se pudo cargar la configuración del seguimiento." });
    }
  }
);

appClienteAdminRouter.put(
  "/seguimiento",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const tipo = String(req.body?.tipoConsulta ?? "").trim();
      if (!tipo) return res.status(400).json({ error: "Falta el tipo de atención." });
      await guardarConfiguracionDeSeguimiento(
        req.db!,
        req.auth!.tenantId!,
        tipo,
        req.body?.activo === true,
        Number(req.body?.dias ?? 3)
      );
      res.json({ configuracion: await configuracionDeSeguimiento(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      console.error("PUT /app-cliente/admin/seguimiento", err);
      res.status(500).json({ error: "No se pudo guardar la configuración." });
    }
  }
);

/** El nombre de quien firma el informe. No viaja en el token. */
async function nombreDeLaPersona(db: PoolClient, personaId: string): Promise<string | null> {
  const r = await db.query<{ nombre: string }>(`SELECT nombre FROM personas WHERE id = $1`, [
    personaId,
  ]);
  return r.rows[0]?.nombre ?? null;
}

// =====================================================================
// FASE 3 · RESERVAS EN LÍNEA Y LA BANDEJA DE SOLICITUDES
//
// DOS PERMISOS DISTINTOS, Y LA LÍNEA ES LA MISMA QUE EN LA FASE 2:
//
//   · configurar QUÉ se reserva y CUÁNDO abre la agenda es
//     `clinica.configurar` — es una política de la clínica sobre su
//     propia agenda;
//   · contestar una solicitud es `agenda.editar` — es trabajo de
//     recepción, y quien atiende el teléfono tiene que poder hacerlo
//     sin ser administrador.
// =====================================================================

appClienteAdminRouter.get("/reservas", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const cfg = await configuracion(req.db!, req.auth!.tenantId!);
    const servicios = await req.db!.query(
      `SELECT s.id, s.tipo_cita_id, s.etiqueta, s.indicaciones, s.duracion_minutos,
              s.activo, s.orden, tc.nombre AS tipo_cita,
              COALESCE(s.duracion_minutos, tc.duracion_minutos) AS duracion_efectiva,
              (SELECT json_agg(json_build_object('id', p.id, 'nombre', p.nombre) ORDER BY p.nombre)
                 FROM app_cli_reservas_medicos m JOIN personas p ON p.id = m.medico_id
                WHERE m.servicio_id = s.id) AS medicos,
              (SELECT json_agg(json_build_object(
                        'id', f.id, 'medicoId', f.medico_id, 'diaSemana', f.dia_semana,
                        'desde', f.desde::text, 'hasta', f.hasta::text) ORDER BY f.dia_semana, f.desde)
                 FROM app_cli_reservas_franjas f
                WHERE f.servicio_id = s.id) AS franjas
         FROM app_cli_reservas_servicios s
         JOIN tipos_cita tc ON tc.id = s.tipo_cita_id
        WHERE s.tenant_id = $1
        ORDER BY s.orden, s.etiqueta`,
      [req.auth!.tenantId!]
    );
    const disponibles = await req.db!.query(
      `SELECT tc.id, tc.nombre, tc.duracion_minutos
         FROM tipos_cita tc
        WHERE tc.tenant_id = $1 AND tc.activo
          AND NOT EXISTS (SELECT 1 FROM app_cli_reservas_servicios s
                           WHERE s.tipo_cita_id = tc.id)
        ORDER BY tc.orden, tc.nombre`,
      [req.auth!.tenantId!]
    );
    const medicos = await req.db!.query(
      `SELECT id, nombre FROM personas
        WHERE tenant_id = $1 AND es_medico AND estado = 'activo' ORDER BY nombre`,
      [req.auth!.tenantId!]
    );
    res.json({
      configuracion: cfg,
      servicios: servicios.rows,
      tiposDisponibles: disponibles.rows,
      medicos: medicos.rows,
    });
  } catch (err) {
    console.error("[app-cliente] GET /admin/reservas", err);
    res.status(500).json({ error: "No se pudo cargar la configuración de reservas." });
  }
});

appClienteAdminRouter.put("/reservas", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const b = req.body ?? {};
    const cfg = await guardarConfiguracion(req.db!, req.auth!.tenantId!, {
      activo: typeof b.activo === "boolean" ? b.activo : undefined,
      modo: b.modo === "automatica" || b.modo === "solicitud" ? b.modo : undefined,
      antelacionMinimaHoras: numeroEntre(b.antelacionMinimaHoras, 0, 720),
      diasAFuturo: numeroEntre(b.diasAFuturo, 1, 365),
      ventanaCancelacionHoras: numeroEntre(b.ventanaCancelacionHoras, 0, 720),
      retencionMinutos: numeroEntre(b.retencionMinutos, 15, 10080),
      maxPendientesPorCliente: numeroEntre(b.maxPendientesPorCliente, 1, 50),
    });
    res.json({ configuracion: cfg });
  } catch (err) {
    console.error("[app-cliente] PUT /admin/reservas", err);
    res.status(500).json({ error: "No se pudo guardar." });
  }
});

/** Un número dentro de su rango, o `undefined` para no tocarlo. */
function numeroEntre(v: unknown, min: number, max: number): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  return Math.min(max, Math.max(min, Math.round(v)));
}

appClienteAdminRouter.post(
  "/reservas/servicios",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (typeof b.tipoCitaId !== "string" || typeof b.etiqueta !== "string" || !b.etiqueta.trim()) {
        return res.status(400).json({ error: "Falta el tipo de cita o su nombre en la app." });
      }
      const r = await req.db!.query<{ id: string }>(
        `INSERT INTO app_cli_reservas_servicios
           (tenant_id, tipo_cita_id, etiqueta, indicaciones, duracion_minutos, orden)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id, tipo_cita_id) DO UPDATE
           SET etiqueta = EXCLUDED.etiqueta, indicaciones = EXCLUDED.indicaciones,
               duracion_minutos = EXCLUDED.duracion_minutos, activo = true
         RETURNING id`,
        [
          req.auth!.tenantId!,
          b.tipoCitaId,
          b.etiqueta.trim().slice(0, 80),
          typeof b.indicaciones === "string" ? b.indicaciones.trim().slice(0, 300) || null : null,
          numeroEntre(b.duracionMinutos, 5, 480) ?? null,
          numeroEntre(b.orden, 0, 999) ?? 100,
        ]
      );
      res.json({ id: r.rows[0].id });
    } catch (err) {
      console.error("[app-cliente] POST /admin/reservas/servicios", err);
      res.status(500).json({ error: "No se pudo guardar el servicio." });
    }
  }
);

appClienteAdminRouter.delete(
  "/reservas/servicios/:id",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      // SE APAGA, NO SE BORRA: las solicitudes que ya existen apuntan a
      // este servicio y borrarlo las dejaría sin nombre.
      await req.db!.query(
        `UPDATE app_cli_reservas_servicios SET activo = false
          WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, req.auth!.tenantId]
      );
      res.json({ ok: true });
    } catch (err) {
      console.error("[app-cliente] DELETE /admin/reservas/servicios/:id", err);
      res.status(500).json({ error: "No se pudo quitar el servicio." });
    }
  }
);

appClienteAdminRouter.put(
  "/reservas/servicios/:id/medicos",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const ids: string[] = Array.isArray(req.body?.medicos)
        ? req.body.medicos.filter((x: unknown) => typeof x === "string")
        : [];
      await req.db!.query(`DELETE FROM app_cli_reservas_medicos WHERE servicio_id = $1`, [
        req.params.id,
      ]);
      for (const id of ids) {
        await req.db!.query(
          `INSERT INTO app_cli_reservas_medicos (servicio_id, tenant_id, medico_id)
           VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [req.params.id, req.auth!.tenantId!, id]
        );
      }
      res.json({ ok: true });
    } catch (err) {
      console.error("[app-cliente] PUT /admin/reservas/servicios/:id/medicos", err);
      res.status(500).json({ error: "No se pudieron guardar los profesionales." });
    }
  }
);

appClienteAdminRouter.put(
  "/reservas/servicios/:id/franjas",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const franjas: Array<{
        medicoId?: string | null;
        diaSemana: number;
        desde: string;
        hasta: string;
      }> = Array.isArray(req.body?.franjas) ? req.body.franjas : [];
      await req.db!.query(`DELETE FROM app_cli_reservas_franjas WHERE servicio_id = $1`, [
        req.params.id,
      ]);
      for (const f of franjas) {
        if (
          typeof f.diaSemana !== "number" ||
          f.diaSemana < 0 ||
          f.diaSemana > 6 ||
          !/^\d{2}:\d{2}$/.test(f.desde) ||
          !/^\d{2}:\d{2}$/.test(f.hasta) ||
          f.desde >= f.hasta
        ) {
          return res.status(400).json({ error: "Hay una franja con un día o una hora inválidos." });
        }
        await req.db!.query(
          `INSERT INTO app_cli_reservas_franjas
             (tenant_id, servicio_id, medico_id, dia_semana, desde, hasta)
           VALUES ($1,$2,$3,$4,$5::time,$6::time)`,
          [req.auth!.tenantId!, req.params.id, f.medicoId ?? null, f.diaSemana, f.desde, f.hasta]
        );
      }
      res.json({ ok: true });
    } catch (err) {
      console.error("[app-cliente] PUT /admin/reservas/servicios/:id/franjas", err);
      res.status(500).json({ error: "No se pudieron guardar las franjas." });
    }
  }
);

// --- La bandeja ------------------------------------------------------

appClienteAdminRouter.get("/solicitudes", exigirPermiso("agenda.ver"), async (req, res) => {
  try {
    res.json({
      solicitudes: await bandeja(req.db!, req.auth!.tenantId!, {
        incluirCerradas: req.query.todas === "1",
      }),
    });
  } catch (err) {
    console.error("[app-cliente] GET /admin/solicitudes", err);
    res.status(500).json({ error: "No se pudieron cargar las solicitudes." });
  }
});

appClienteAdminRouter.post(
  "/solicitudes/:id/:accion",
  exigirPermiso("agenda.editar"),
  async (req, res) => {
    try {
      const quien = req.auth!.userId;
      const b = req.body ?? {};
      let r: { ok: true } | { ok: false; error: string };
      if (req.params.accion === "confirmar") {
        r = await confirmar(req.db!, req.auth!.tenantId!, req.params.id, quien);
      } else if (req.params.accion === "rechazar") {
        r = await rechazar(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          quien,
          typeof b.motivo === "string" ? b.motivo : null
        );
      } else if (req.params.accion === "proponer") {
        r = await proponerOtraHora(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          quien,
          typeof b.fecha === "string" ? b.fecha : "",
          typeof b.hora === "string" ? b.hora : "",
          typeof b.nota === "string" ? b.nota : null
        );
      } else {
        return res.status(400).json({ error: "Esa acción no existe." });
      }
      if (!r.ok) return res.status(409).json({ error: r.error });
      res.json({ ok: true });
    } catch (err) {
      console.error("[app-cliente] POST /admin/solicitudes/:id/:accion", err);
      res.status(500).json({ error: "No se pudo contestar la solicitud." });
    }
  }
);

/** Sugerirle una cita a un cliente, desde el expediente. */
appClienteAdminRouter.post(
  "/sugeridas",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (typeof b.pacienteId !== "string" || typeof b.titulo !== "string" || !b.titulo.trim()) {
        return res.status(400).json({ error: "Falta la mascota o el título." });
      }
      const p = await req.db!.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM pacientes WHERE id = $1 AND tenant_id = $2`,
        [b.pacienteId, req.auth!.tenantId]
      );
      if (!p.rows[0]?.propietario_id) {
        return res.status(404).json({ error: "Esa mascota no tiene dueño registrado." });
      }
      const r = await req.db!.query<{ id: string }>(
        `INSERT INTO app_cli_citas_sugeridas
           (tenant_id, propietario_id, paciente_id, servicio_id, titulo, motivo,
            sugerida_para, origen, origen_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7::date,'manual',$8)
         ON CONFLICT (tenant_id, paciente_id, origen, origen_id) DO UPDATE
           SET titulo = EXCLUDED.titulo, motivo = EXCLUDED.motivo,
               sugerida_para = EXCLUDED.sugerida_para, estado = 'abierta'
         RETURNING id`,
        [
          req.auth!.tenantId!,
          p.rows[0].propietario_id,
          b.pacienteId,
          typeof b.servicioId === "string" ? b.servicioId : null,
          b.titulo.trim().slice(0, 120),
          typeof b.motivo === "string" ? b.motivo.trim().slice(0, 300) || null : null,
          typeof b.sugeridaPara === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.sugeridaPara)
            ? b.sugeridaPara
            : null,
          req.auth!.userId,
        ]
      );
      res.json({ id: r.rows[0].id });
    } catch (err) {
      console.error("[app-cliente] POST /admin/sugeridas", err);
      res.status(500).json({ error: "No se pudo sugerir la cita." });
    }
  }
);

// =====================================================================
// PROMPT 17 · BANNERS
//
// El permiso es `app_cliente.banners` y no `clinica.configurar`:
// publicar una promoción es trabajo comercial. Ver la migración 252.
// =====================================================================

const subirArchivoDeBanner = subidaEnMemoria({
  // 10 MB, que es el tope del PDF. La imagen se comprueba aparte: su
  // tope es 1 MB y lo dice el prompt.
  limits: { fileSize: 10 * 1024 * 1024 },
});

appClienteAdminRouter.get(
  "/banners",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const banners = await listarBanners(req.db!, req.auth!.tenantId!);
      // LO QUE LA PANTALLA NECESITA PARA ARMAR EL FORMULARIO, en la
      // misma llamada: sin esto son tres viajes más para dibujar tres
      // desplegables.
      const segmentos = await req.db!.query(
        `SELECT id, nombre FROM crm_segmentos WHERE tenant_id = $1 ORDER BY nombre`,
        [req.auth!.tenantId!]
      );
      const servicios = await req.db!.query(
        `SELECT id, nombre FROM inv_servicios
          WHERE tenant_id = $1 AND activo ORDER BY nombre LIMIT 300`,
        [req.auth!.tenantId!]
      );
      const activos = banners.filter((b) => b.estado === "activo" && b.enInicio).length;

      // EN QUÉ RETOS CUENTA CADA PROMOCIÓN (17b, §5b). Quien publica
      // tiene que saber qué está prometiendo: una promoción que suma
      // en un reto le dice al cliente «+1» y eso es una promesa de la
      // clínica, no un adorno.
      const enRetos = await req.db!.query<{ banner_id: string; nombre: string }>(
        `SELECT b.id AS banner_id, r.nombre
           FROM app_banners b
           JOIN app_retos r ON r.tenant_id = b.tenant_id
            AND r.activo AND r.clase = 'compartir'
            AND r.desde <= current_date
            AND (r.hasta IS NULL OR r.hasta >= current_date)
            AND (r.publicaciones = 'todas' OR EXISTS (
              SELECT 1 FROM app_reto_publicaciones rp
               WHERE rp.reto_id = r.id AND rp.banner_id = b.id
            ))
          WHERE b.tenant_id = $1 AND b.compartible`,
        [req.auth!.tenantId!]
      );
      const porBanner = new Map<string, string[]>();
      for (const f of enRetos.rows) {
        porBanner.set(f.banner_id, [...(porBanner.get(f.banner_id) ?? []), f.nombre]);
      }

      res.json({
        banners: banners.map((b) => ({ ...b, retos: porBanner.get(b.id) ?? [] })),
        segmentos: segmentos.rows,
        servicios: servicios.rows,
        topeDelCarrusel: TOPE_DEL_CARRUSEL,
        // SE AVISA ACÁ Y NO EN LA PANTALLA: el tope lo aplica el
        // backend al servir el carrusel, así que quien lo sabe es él.
        excedeElCarrusel: Math.max(0, activos - TOPE_DEL_CARRUSEL),
      });
    } catch (err) {
      console.error("[banners] GET /admin/banners", err);
      res.status(500).json({ error: "No se pudieron cargar los banners." });
    }
  }
);

appClienteAdminRouter.post(
  "/banners",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const r = await guardarBanner(req.db!, req.auth!.tenantId!, req.auth!.userId, req.body ?? {});
      if (!r.ok) return res.status(400).json({ error: r.error });
      res.json({ id: r.id });
    } catch (err) {
      console.error("[banners] POST /admin/banners", err);
      res.status(500).json({ error: "No se pudo guardar el banner." });
    }
  }
);

/**
 * El orden nuevo después de arrastrar.
 *
 * VA ANTES DE `/banners/:id`, Y NO ES CAPRICHO: Express compara en
 * orden de registro y «orden» entraría por `:id` como si fuera un
 * identificador. Si alguien mueve esta ruta más abajo, arrastrar deja
 * de funcionar con un 400 que no explica nada.
 */
appClienteAdminRouter.put(
  "/banners/orden",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : null;
      if (!ids) return res.status(400).json({ error: "Faltan los banners a ordenar." });
      res.json(await reordenarBanners(req.db!, req.auth!.tenantId!, ids));
    } catch (err) {
      console.error("[banners] PUT /admin/banners/orden", err);
      res.status(500).json({ error: "No se pudo guardar el orden." });
    }
  }
);

appClienteAdminRouter.put(
  "/banners/:id",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const r = await guardarBanner(
        req.db!,
        req.auth!.tenantId!,
        req.auth!.userId,
        req.body ?? {},
        req.params.id
      );
      if (!r.ok) return res.status(400).json({ error: r.error });
      res.json({ id: r.id });
    } catch (err) {
      console.error("[banners] PUT /admin/banners/:id", err);
      res.status(500).json({ error: "No se pudo guardar el banner." });
    }
  }
);

appClienteAdminRouter.post(
  "/banners/:id/archivar",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const r = await archivarBanner(req.db!, req.auth!.tenantId!, req.params.id);
      if (!r.ok) return res.status(404).json({ error: "No encontramos ese banner." });
      res.json({ ok: true });
    } catch (err) {
      console.error("[banners] POST /admin/banners/:id/archivar", err);
      res.status(500).json({ error: "No se pudo archivar." });
    }
  }
);

/** La imagen o el PDF. Devuelve la clave, que es lo que el banner guarda. */
appClienteAdminRouter.post(
  "/banners/archivo",
  exigirPermiso("app_cliente.banners"),
  subirArchivoDeBanner.single("archivo"),
  async (req, res) => {
    try {
      const f = req.file;
      if (!f) return res.status(400).json({ error: "No llegó ningún archivo." });
      const esPdf = req.query.tipo === "pdf";

      if (esPdf) {
        if (f.mimetype !== "application/pdf") {
          return res.status(400).json({ error: "Ese archivo no es un PDF." });
        }
      } else {
        const VALIDAS = ["image/jpeg", "image/png", "image/webp"];
        if (!VALIDAS.includes(f.mimetype)) {
          return res.status(400).json({ error: "La imagen tiene que ser JPG, PNG o WebP." });
        }
        // EL TOPE DE LA IMAGEN ES 1 MB y el de multer son 10: multer
        // no puede tener dos límites en la misma ruta, así que el de
        // la imagen se comprueba acá, con su propio mensaje.
        if (f.size > 1024 * 1024) {
          return res.status(400).json({
            error: `Esa imagen pesa ${Math.round(f.size / 1024)} KB y el máximo es 1 MB. Bájela de peso y vuelva a subirla.`,
          });
        }
      }

      const ext = esPdf ? ".pdf" : f.mimetype === "image/png" ? ".png" : f.mimetype === "image/webp" ? ".webp" : ".jpg";
      const clave = `banners/${req.auth!.tenantId!}/${crypto.randomUUID()}${ext}`;
      // AL ALMACENAMIENTO PRIVADO, no al público: una promoción es de
      // la clínica y se sirve por un endpoint que sabe quién pregunta.
      // El logo va al público porque viaja dentro de correos que se
      // leen sin sesión; esto no.
      await almacenamientoPrivado.guardar(clave, f.buffer, f.mimetype);
      res.json({ clave, nombre: f.originalname });
    } catch (err) {
      console.error("[banners] POST /admin/banners/archivo", err);
      res.status(500).json({ error: "No se pudo subir el archivo." });
    }
  }
);

appClienteAdminRouter.get(
  "/banners/:id/metricas",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const b = await verBanner(req.db!, req.auth!.tenantId!, req.params.id);
      if (!b) return res.status(404).json({ error: "No encontramos ese banner." });
      const filtro = (req.query.filtro as FiltroDeQuienes) ?? "todos";
      res.json({
        banner: b,
        metricas: await metricasDelBanner(req.db!, req.auth!.tenantId!, b),
        quienes: await quienesTocaron(req.db!, req.auth!.tenantId!, b, filtro),
      });
    } catch (err) {
      console.error("[banners] GET /admin/banners/:id/metricas", err);
      res.status(500).json({ error: "No se pudieron cargar las métricas." });
    }
  }
);

/** «Crear iniciativa con estos clientes». */
appClienteAdminRouter.post(
  "/banners/:id/iniciativa",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const b = await verBanner(req.db!, req.auth!.tenantId!, req.params.id);
      if (!b) return res.status(404).json({ error: "No encontramos ese banner." });
      const filtro = (req.body?.filtro as FiltroDeQuienes) ?? "sin_convertir";
      const clientes = await quienesTocaron(req.db!, req.auth!.tenantId!, b, filtro);
      if (clientes.length === 0) {
        return res.status(409).json({ error: "No hay ningún cliente en esa lista." });
      }
      // LA MISMA FUNCIÓN QUE USA EL CRM, no una copia: `crearIniciativa`
      // ya sabe de métricas, horizonte y de no abrir dos iguales.
      const iniciativa = await crearIniciativa(
        req.db!,
        {
          tenantId: req.auth!.tenantId!,
          personaId: req.auth!.userId,
          permisos: req.auth!.permisos ?? new Set<string>(),
          zonaHoraria: req.auth!.zonaHoraria,
        },
        {
          titulo: `Seguir a quienes tocaron «${b.titulo}»`.slice(0, 160),
          // `diagnostico` es VARCHAR(48) y `accion` VARCHAR(32): la
          // primera versión les puso frases y la base las rechazó. La
          // acción es un CÓDIGO —así la llama el CRM— y el diagnóstico
          // es corto a propósito: lo largo va en el título.
          diagnostico: `${clientes.length} tocaron y no compraron`.slice(0, 48),
          accion: "seguimiento_banner",
          destinoTabla: "app_banners",
          destinoId: b.id,
          lista: clientes.map((c) => c.propietarioId),
          metrica: "venta_atribuida",
          horizonteDias: 30,
          mensajeId: null,
        }
      );
      res.json({ iniciativaId: iniciativa.id, yaExistia: iniciativa.yaExistia, clientes: clientes.length });
    } catch (err) {
      console.error("[banners] POST /admin/banners/:id/iniciativa", err);
      res.status(500).json({ error: "No se pudo crear la iniciativa." });
    }
  }
);

appClienteAdminRouter.get(
  "/banners/:id/exportar",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const b = await verBanner(req.db!, req.auth!.tenantId!, req.params.id);
      if (!b) return res.status(404).json({ error: "No encontramos ese banner." });
      const filtro = (req.query.filtro as FiltroDeQuienes) ?? "todos";
      const clientes = await quienesTocaron(req.db!, req.auth!.tenantId!, b, filtro);
      const buffer = aExcel(
        {
          titulo: `Clientes que tocaron «${b.titulo}»`,
          subtitulo: `${clientes.length} cliente(s)`,
          columnas: [
            { clave: "nombre", titulo: "Cliente", tipo: "texto" },
            { clave: "primerClic", titulo: "Primer toque", tipo: "fecha" },
            { clave: "clics", titulo: "Toques", tipo: "numero" },
            { clave: "abrio", titulo: "Abrió el contenido", tipo: "texto" },
            { clave: "compartio", titulo: "Compartió", tipo: "texto" },
            { clave: "convirtio", titulo: "Compró", tipo: "texto" },
            { clave: "monto", titulo: "Monto", tipo: "dinero" },
          ],
          filas: clientes.map((c) => ({
            nombre: c.nombre,
            primerClic: c.primerClic,
            clics: c.clics,
            abrio: c.abrioContenido ? "Sí" : "No",
            compartio: c.compartio ? "Sí" : "No",
            convirtio: c.convirtio ? "Sí" : "No",
            monto: c.monto,
          })),
        },
        await marcaYAutor(req)
      );
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("banner", "xlsx", req.auth?.zonaHoraria)}"`
      );
      res.send(buffer);
    } catch (err) {
      console.error("[banners] GET /admin/banners/:id/exportar", err);
      res.status(500).json({ error: "No se pudo exportar." });
    }
  }
);

/**
 * «Ver como cliente»: con qué cliente de prueba se mira.
 *
 * Devuelve el de prueba de la app si existe, y si no el primero con
 * mascota activa. NO inventa uno: la vista previa tiene que mostrar lo
 * que un cliente de verdad va a ver, con su segmento aplicado, y un
 * cliente inventado no tiene mascotas ni visitas y haría que todos los
 * banners segmentados parezcan rotos.
 */
appClienteAdminRouter.get(
  "/banners/cliente-de-prueba",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const r = await req.db!.query<{ id: string; nombre: string }>(
        `SELECT p.id, p.nombre
           FROM propietarios p
          WHERE p.tenant_id = $1 AND p.unificado_hacia_id IS NULL
            AND EXISTS (SELECT 1 FROM pacientes pa
                         WHERE pa.propietario_id = p.id AND pa.estado = 'activo')
          ORDER BY (p.origen_sistema = 'prueba_app_cliente') DESC, p.creado_en
          LIMIT 1`,
        [req.auth!.tenantId!]
      );
      if (!r.rows[0]) {
        return res.status(409).json({
          error:
            "Esta clínica todavía no tiene ningún cliente con mascota activa, " +
            "así que no hay a quién mirarle la app.",
        });
      }
      res.json({ cliente: r.rows[0] });
    } catch (err) {
      console.error("[banners] GET /admin/banners/cliente-de-prueba", err);
      res.status(500).json({ error: "No se pudo elegir un cliente." });
    }
  }
);

/** Lo que ese cliente vería, para la vista previa. */
appClienteAdminRouter.get(
  "/banners/vista-previa/:propietarioId",
  exigirPermiso("app_cliente.banners"),
  async (req, res) => {
    try {
      const ubicacion = req.query.ubicacion === "promociones" ? "promociones" : "inicio";
      res.json({
        banners: await bannersParaElCliente(
          req.db!,
          req.auth!.tenantId!,
          req.params.propietarioId,
          ubicacion
        ),
      });
    } catch (err) {
      console.error("[banners] GET /admin/banners/vista-previa/:id", err);
      res.status(500).json({ error: "No se pudo armar la vista previa." });
    }
  }
);

// =====================================================================
// COMPARTE Y GANA — prompt 17b, del lado de la clínica.
//
// Cuelga de `/app-cliente/admin` como los banners y por el mismo
// motivo: el reto se arma sobre las promociones, y quien las publica es
// quien arma el reto. El permiso `app_cliente.retos` lo hereda quien
// tiene `app_cliente.banners`.
// =====================================================================

appClienteAdminRouter.get("/retos", exigirPermiso("app_cliente.retos"), async (req, res) => {
  try {
    const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
    const retos = await listarRetos(req.db!, req.auth!.tenantId!);
    const conResumen = [];
    for (const r of retos) {
      conResumen.push({
        ...r,
        banners: await publicacionesDelReto(req.db!, r.id),
        resumen: await resumenDelReto(req.db!, req.auth!.tenantId!, r, hoy),
      });
    }
    // LOS CATÁLOGOS VIAJAN CON EL PANEL, en una sola llamada: el
    // editor del reto necesita servicios, productos, patrocinios,
    // segmentos y promociones compartibles para poder armarse, y cinco
    // peticiones más al abrir un modal se notan.
    const tenantId = req.auth!.tenantId!;
    const servicios = await req.db!.query(
      `SELECT id, nombre FROM inv_servicios WHERE tenant_id = $1 AND activo ORDER BY nombre`,
      [tenantId]
    );
    const productos = await req.db!.query(
      `SELECT id, nombre FROM inv_productos WHERE tenant_id = $1 AND activo ORDER BY nombre`,
      [tenantId]
    );
    const patrocinios = await req.db!.query(
      // El aportante puede ser una marca (migracion 292): LEFT en los dos
      // y coalesce. Con el JOIN interno de antes, un reto no podia elegir
      // como premio un patrocinio de marca porque no aparecia en la
      // lista, sin ningun error que lo explicara.
      `SELECT pa.id, coalesce(pr.nombre, ma.nombre) AS proveedor, p.nombre AS producto,
              pa.unidades_aportadas AS "unidadesAportadas",
              pa.unidades_usadas AS "unidadesUsadas"
         FROM app_patrocinios pa
         LEFT JOIN inv_proveedores pr ON pr.id = pa.proveedor_id
         LEFT JOIN inv_marcas ma ON ma.id = pa.marca_id
         JOIN inv_productos p ON p.id = pa.producto_id
        WHERE pa.tenant_id = $1
          AND pa.desde <= current_date AND (pa.hasta IS NULL OR pa.hasta >= current_date)
        ORDER BY coalesce(pr.nombre, ma.nombre)`,
      [tenantId]
    );
    const segmentos = await req.db!.query(
      `SELECT id, nombre FROM crm_segmentos WHERE tenant_id = $1 ORDER BY nombre`,
      [tenantId]
    );
    const compartibles = await req.db!.query(
      `SELECT id, titulo FROM app_banners
        WHERE tenant_id = $1 AND compartible ORDER BY orden, titulo`,
      [tenantId]
    );

    res.json({
      retos: conResumen,
      instagram: await configuracionInstagram(req.db!, tenantId),
      config: await configuracionDeRetos(req.db!, tenantId),
      servicios: servicios.rows,
      productos: productos.rows,
      patrocinios: patrocinios.rows,
      segmentos: segmentos.rows,
      compartibles: compartibles.rows,
      hoy,
    });
  } catch (err) {
    console.error("[retos] GET /admin/retos", err);
    res.status(500).json({ error: "No se pudieron cargar los retos." });
  }
});

appClienteAdminRouter.post("/retos", exigirPermiso("app_cliente.retos"), async (req, res) => {
  try {
    const r = await guardarReto(req.db!, req.auth!.tenantId!, req.body ?? {});
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.status(201).json({ id: r.id });
  } catch (err) {
    console.error("[retos] POST /admin/retos", err);
    res.status(500).json({ error: "No se pudo guardar el reto." });
  }
});

appClienteAdminRouter.put("/retos/:id", exigirPermiso("app_cliente.retos"), async (req, res) => {
  try {
    const r = await guardarReto(req.db!, req.auth!.tenantId!, req.body ?? {}, req.params.id);
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ id: r.id });
  } catch (err) {
    console.error("[retos] PUT /admin/retos/:id", err);
    res.status(500).json({ error: "No se pudo guardar el reto." });
  }
});

appClienteAdminRouter.get(
  "/retos/:id/participantes",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const filtro = (req.query.filtro as FiltroParticipantes) ?? "todos";
      res.json({
        reto,
        resumen: await resumenDelReto(req.db!, req.auth!.tenantId!, reto, hoy),
        participantes: await participantes(req.db!, req.auth!.tenantId!, reto, hoy, filtro),
        resultadoDeAvisar: await resultadoDeAvisar(req.db!, req.auth!.tenantId!, reto.id),
      });
    } catch (err) {
      console.error("[retos] GET /admin/retos/:id/participantes", err);
      res.status(500).json({ error: "No se pudieron cargar los participantes." });
    }
  }
);

/** Las sugerencias de iniciativa que hoy tendrían sentido (§5c). */
appClienteAdminRouter.get(
  "/retos/sugerencias",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      res.json({ sugerencias: await sugerenciasDeReto(req.db!, req.auth!.tenantId!, hoy) });
    } catch (err) {
      console.error("[retos] GET /admin/retos/sugerencias", err);
      res.status(500).json({ error: "No se pudieron calcular las sugerencias." });
    }
  }
);

/**
 * Crear la iniciativa con los participantes filtrados.
 *
 * LA LISTA SE RESUELVE AL ENVIAR, no acá: lo que se guarda es a quién
 * se pensó avisarle, y `prepararEnvio` vuelve a mirar en el momento del
 * envío quién sigue teniendo sentido. Ver §5c.
 */
appClienteAdminRouter.post(
  "/retos/:id/iniciativa",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const filtro = (req.body?.filtro as FiltroParticipantes) ?? "cerca";
      const lista = await participantes(req.db!, req.auth!.tenantId!, reto, hoy, filtro);
      if (lista.length === 0) {
        return res.status(409).json({ error: "No hay ningún cliente en esa lista." });
      }
      const iniciativa = await crearIniciativa(
        req.db!,
        {
          tenantId: req.auth!.tenantId!,
          personaId: req.auth!.userId,
          permisos: req.auth!.permisos ?? new Set<string>(),
          zonaHoraria: req.auth!.zonaHoraria,
        },
        {
          titulo: `Empujar a quienes están cerca en «${reto.nombre}»`.slice(0, 160),
          diagnostico: `${lista.length} con avance sin premio`.slice(0, 48),
          accion: "empuje_reto",
          destinoTabla: "app_retos",
          destinoId: reto.id,
          lista: lista.map((p) => p.propietarioId),
          metrica: "venta_atribuida",
          horizonteDias: 30,
          mensajeId: null,
        }
      );
      res.json({
        iniciativaId: iniciativa.id,
        yaExistia: iniciativa.yaExistia,
        clientes: lista.length,
      });
    } catch (err) {
      console.error("[retos] POST /admin/retos/:id/iniciativa", err);
      res.status(500).json({ error: "No se pudo crear la iniciativa." });
    }
  }
);

/**
 * La vista previa del envío: a quién le saldría y a quién no, con los
 * datos de AHORA. La clínica lo ve antes de aprobar.
 */
appClienteAdminRouter.post(
  "/retos/:id/preparar-envio",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const plantilla =
        typeof req.body?.plantilla === "string" && req.body.plantilla.trim()
          ? req.body.plantilla
          : "Le faltan {faltan} compartidos para ganar {premio}.";
      const candidatos: string[] = Array.isArray(req.body?.clientes)
        ? req.body.clientes
        : (await participantes(req.db!, req.auth!.tenantId!, reto, hoy, "cerca")).map(
            (p) => p.propietarioId
          );
      res.json(
        await prepararEnvio(req.db!, req.auth!.tenantId!, reto, plantilla, candidatos, hoy)
      );
    } catch (err) {
      console.error("[retos] POST /admin/retos/:id/preparar-envio", err);
      res.status(500).json({ error: "No se pudo preparar el envío." });
    }
  }
);

/**
 * El envío de verdad: lo mismo que `preparar-envio`, pero anotando.
 *
 * LO LLAMA QUIEN MANDA —hoy la iniciativa del asesor— y por eso está
 * separado de la vista previa: el límite de «un aviso de reto cada N
 * días» se cuenta sobre lo que salió, no sobre lo que alguien miró.
 *
 * NO MANDA EL MENSAJE. Devuelve a quién y con qué texto; el envío lo
 * hace la iniciativa, que ya existe. Un segundo camino de envío sería
 * el tercer lugar desde donde sale un correo en esta aplicación.
 */
appClienteAdminRouter.post(
  "/retos/:id/avisar",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const plantilla =
        typeof req.body?.plantilla === "string" && req.body.plantilla.trim()
          ? req.body.plantilla
          : "Le faltan {faltan} compartidos para ganar {premio}.";
      const candidatos: string[] = Array.isArray(req.body?.clientes)
        ? req.body.clientes
        : (await participantes(req.db!, req.auth!.tenantId!, reto, hoy, "cerca")).map(
            (p) => p.propietarioId
          );
      res.json(
        await prepararEnvio(
          req.db!,
          req.auth!.tenantId!,
          reto,
          plantilla,
          candidatos,
          hoy,
          true
        )
      );
    } catch (err) {
      console.error("[retos] POST /admin/retos/:id/avisar", err);
      res.status(500).json({ error: "No se pudo preparar el envío." });
    }
  }
);

// --- PATROCINADORES ---------------------------------------------------

appClienteAdminRouter.get(
  "/patrocinios",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      // EL JOIN DEL APORTANTE ES LEFT, Y SON DOS. Quien aporta puede ser
      // una marca (`inv_marcas`) o el proveedor que factura
      // (`inv_proveedores`), nunca los dos: lo impone el CHECK
      // `app_patrocinios_un_aportante` de la migración 292. Con un JOIN
      // interno, los patrocinios de marca desaparecerían de la lista sin
      // error ninguno.
      const r = await req.db!.query(
        `SELECT pa.id, pa.proveedor_id, pa.marca_id,
                coalesce(pr.nombre, ma.nombre) AS aportante,
                CASE WHEN pa.marca_id IS NOT NULL THEN 'marca' ELSE 'proveedor' END
                  AS aportante_tipo,
                -- La columna proveedor se conserva por compatibilidad: el
                -- reporte al patrocinador y el editor de retos ya la leen.
                coalesce(pr.nombre, ma.nombre) AS proveedor,
                pa.producto_id,
                p.nombre AS producto, pa.unidades_aportadas, pa.unidades_usadas,
                pa.desde::text, pa.hasta::text, pa.nota
           FROM app_patrocinios pa
           LEFT JOIN inv_proveedores pr ON pr.id = pa.proveedor_id
           LEFT JOIN inv_marcas ma ON ma.id = pa.marca_id
           JOIN inv_productos p ON p.id = pa.producto_id
          WHERE pa.tenant_id = $1
          ORDER BY pa.desde DESC`,
        [req.auth!.tenantId!]
      );
      // LOS APORTANTES Y LOS PRODUCTOS VIAJAN CON LA LISTA. La
      // pantalla de patrocinios (fase 4, punto 4b) necesita los dos
      // para el formulario de alta, y pedirlos por separado la
      // obligaría a tres llamadas para dibujar una tabla.
      //
      // LAS MARCAS SON LAS MISMAS QUE USAN LOS PRODUCTOS
      // (`inv_productos.marca_id` → `inv_marcas`), para que un patrocinio
      // se pueda ligar después a los productos de esa marca. No se crea
      // un catálogo nuevo: el que había estaba construido y sin usar.
      const marcas = await req.db!.query(
        `SELECT id, nombre FROM inv_marcas WHERE tenant_id = $1 AND activo
          ORDER BY orden, nombre`,
        [req.auth!.tenantId!]
      );
      const proveedores = await req.db!.query(
        `SELECT id, nombre FROM inv_proveedores WHERE tenant_id = $1 AND activo
          ORDER BY nombre`,
        [req.auth!.tenantId!]
      );
      const productos = await req.db!.query(
        `SELECT id, nombre FROM inv_productos WHERE tenant_id = $1 AND activo
          ORDER BY nombre LIMIT 500`,
        [req.auth!.tenantId!]
      );
      res.json({
        patrocinios: r.rows,
        marcas: marcas.rows,
        proveedores: proveedores.rows,
        productos: productos.rows,
      });
    } catch (err) {
      console.error("[retos] GET /admin/patrocinios", err);
      res.status(500).json({ error: "No se pudieron cargar los patrocinios." });
    }
  }
);

// AGREGAR UNA MARCA SIN SALIR DE LA PANTALLA.
//
// Pedido explícito: «si no está, se agrega desde ahí mismo y queda en el
// catálogo que corresponde». La alternativa --mandar al usuario a
// Inventario › Catálogos, cargar la marca y volver-- hace que el
// formulario a medio llenar se pierda, y entonces nadie carga la marca:
// elige cualquier proveedor y el dato queda mal para siempre.
//
// Queda en `inv_marcas`, que es el MISMO catálogo que usan los
// productos. No se crea una tabla de marcas del patrocinio.
appClienteAdminRouter.post(
  "/marcas",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const nombre = String(req.body?.nombre ?? "").trim();
      if (nombre.length < 2) {
        return res.status(400).json({ error: "Escriba el nombre de la marca." });
      }
      if (nombre.length > 80) {
        return res.status(400).json({ error: "El nombre de la marca es muy largo (80 máximo)." });
      }
      // YA EXISTE => SE DEVUELVE LA QUE HAY, no un error. El índice único
      // es (tenant_id, nombre); quien escribe una marca que ya está
      // quiere usarla, y hacerle resolver un conflicto no le aporta nada.
      // `activo = true` porque si estaba desactivada y alguien la vuelve
      // a cargar, lo que quiere es volver a usarla.
      const r = await req.db!.query<{ id: string; nombre: string }>(
        `INSERT INTO inv_marcas (tenant_id, nombre)
         VALUES ($1, $2)
         ON CONFLICT (tenant_id, nombre) DO UPDATE SET activo = true
         RETURNING id, nombre`,
        [req.auth!.tenantId!, nombre]
      );
      res.status(201).json(r.rows[0]);
    } catch (err) {
      console.error("[retos] POST /admin/marcas", err);
      res.status(500).json({ error: "No se pudo guardar la marca." });
    }
  }
);

appClienteAdminRouter.post(
  "/patrocinios",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      // QUIEN APORTA ES UNO DE LOS DOS, y el cuerpo lo dice con un tipo
      // explícito en vez de adivinarse por cuál id vino: un cliente que
      // mande los dos tiene que recibir un 400 acá, no una violación de
      // CHECK con un mensaje de Postgres.
      const tipo = b.aportanteTipo ?? (b.marcaId ? "marca" : "proveedor");
      const aportanteId = tipo === "marca" ? b.marcaId : b.proveedorId;
      if (b.marcaId && b.proveedorId) {
        return res.status(400).json({
          error: "Un patrocinio lo aporta una marca o un proveedor, no los dos.",
        });
      }
      if (!aportanteId || !b.productoId || !b.unidades || !b.desde) {
        return res.status(400).json({
          error: "Falta quién aporta, el producto, cuántas unidades aportó o desde cuándo.",
        });
      }
      const r = await req.db!.query<{ id: string }>(
        `INSERT INTO app_patrocinios
           (tenant_id, proveedor_id, marca_id, producto_id, unidades_aportadas,
            desde, hasta, nota)
         VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8) RETURNING id`,
        [
          req.auth!.tenantId!,
          tipo === "marca" ? null : aportanteId,
          tipo === "marca" ? aportanteId : null,
          b.productoId,
          b.unidades,
          b.desde,
          b.hasta ?? null,
          b.nota ?? null,
        ]
      );
      res.status(201).json({ id: r.rows[0].id });
    } catch (err) {
      console.error("[retos] POST /admin/patrocinios", err);
      res.status(500).json({ error: "No se pudo guardar el patrocinio." });
    }
  }
);

// --- INSTAGRAM --------------------------------------------------------

appClienteAdminRouter.put(
  "/instagram",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      res.json(
        await guardarConfiguracionInstagram(req.db!, req.auth!.tenantId!, {
          igBusinessId: b.igBusinessId ?? null,
          usuario: b.usuario ?? null,
          token: b.token ?? null,
          revisionAprobada: b.revisionAprobada === true,
        })
      );
    } catch (err) {
      console.error("[retos] PUT /admin/instagram", err);
      res.status(500).json({ error: "No se pudo guardar la conexión con Instagram." });
    }
  }
);

// --- PREMIOS, DEL LADO DEL MOSTRADOR ---------------------------------

/**
 * Buscar un premio por su código (el del QR o el que el cliente dicta).
 *
 * EL PERMISO ES `caja.cobrar`, no el de armar retos: quien canjea es
 * quien cobra, y no tiene por qué poder cambiar las reglas del reto.
 */
appClienteAdminRouter.get(
  "/premios/:codigo",
  exigirPermiso("caja.cobrar"),
  async (req, res) => {
    try {
      const p = await buscarPremio(req.db!, req.auth!.tenantId!, req.params.codigo);
      if (!p) return res.status(404).json({ error: "No encontramos ningún premio con ese código." });
      res.json({ premio: p });
    } catch (err) {
      console.error("[retos] GET /admin/premios/:codigo", err);
      res.status(500).json({ error: "No se pudo buscar el premio." });
    }
  }
);

appClienteAdminRouter.post(
  "/premios/:id/canjear",
  exigirPermiso("caja.cobrar"),
  async (req, res) => {
    try {
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const r = await canjearPremio(req.db!, req.auth!.tenantId!, {
        premioId: req.params.id,
        personaId: req.auth!.userId,
        cargoId: req.body?.cargoId ?? null,
        bodegaId: req.body?.bodegaId ?? null,
        hoy,
        registrarSalida: salidaDePremio(req.db!, req.auth!.tenantId!, req.auth!.userId),
      });
      if (!r.ok) return res.status(409).json({ error: r.error });
      res.json(r);
    } catch (err) {
      console.error("[retos] POST /admin/premios/:id/canjear", err);
      res.status(500).json({ error: "No se pudo canjear el premio." });
    }
  }
);

/** El reporte para el patrocinador, en PDF y sin datos personales. */
appClienteAdminRouter.get(
  "/retos/:id/reporte-patrocinador.pdf",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      const { marca } = await marcaYAutor(req);
      const pdf = await reporteDelPatrocinador(
        req.db!,
        req.auth!.tenantId!,
        reto,
        marca,
        hoy
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="patrocinio.pdf"`
      );
      res.send(pdf);
    } catch (err) {
      console.error("[retos] GET reporte-patrocinador", err);
      res.status(500).json({ error: "No se pudo armar el reporte." });
    }
  }
);

/** Los mismos números, para la pantalla. */
appClienteAdminRouter.get(
  "/retos/:id/reporte",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const reto = await verReto(req.db!, req.auth!.tenantId!, req.params.id);
      if (!reto) return res.status(404).json({ error: "No encontramos ese reto." });
      const hoy = await hoyEnLaClinica(req.db!, req.auth!.tenantId!);
      res.json(await datosDelReporte(req.db!, req.auth!.tenantId!, reto, hoy));
    } catch (err) {
      console.error("[retos] GET /admin/retos/:id/reporte", err);
      res.status(500).json({ error: "No se pudo armar el reporte." });
    }
  }
);

// ---------------------------------------------------------------------
// PATROCINIOS (fase 4, punto 4b) — edición y cierre
// ---------------------------------------------------------------------
//
// NO HAY COLUMNA `estado`: un patrocinio está cerrado cuando su
// `hasta` ya pasó. Cerrarlo es ponerle de fecha de fin el día de hoy,
// y eso lo deja igual que uno que venció solo. Un estado aparte
// permitiría la combinación imposible «cerrado pero vigente hasta
// marzo», que alguien tendría que decidir cómo interpretar.
// ---------------------------------------------------------------------

appClienteAdminRouter.patch(
  "/patrocinios/:id",
  exigirPermiso("app_cliente.retos"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      const tenantId = req.auth!.tenantId!;

      const actual = await req.db!.query<{ unidades_usadas: number }>(
        `SELECT unidades_usadas FROM app_patrocinios WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, tenantId]
      );
      if (!actual.rows[0]) return res.status(404).json({ error: "No existe ese patrocinio." });

      // NO SE PUEDE APORTAR MENOS DE LO YA ENTREGADO. Bajar las
      // unidades por debajo de las usadas dejaría «quedan -3», y los
      // premios que ya se entregaron no se pueden deshacer desde acá.
      if (b.unidades !== undefined && Number(b.unidades) < actual.rows[0].unidades_usadas) {
        return res.status(409).json({
          error:
            `Ya se entregaron ${actual.rows[0].unidades_usadas} unidades de este patrocinio: ` +
            `no puede aportar menos que eso.`,
        });
      }

      await req.db!.query(
        `UPDATE app_patrocinios SET
           unidades_aportadas = COALESCE($3, unidades_aportadas),
           hasta = CASE WHEN $4 THEN current_date ELSE COALESCE($5::date, hasta) END,
           nota = COALESCE($6, nota)
         WHERE id = $1 AND tenant_id = $2`,
        [
          req.params.id,
          tenantId,
          b.unidades ?? null,
          b.cerrar === true,
          b.hasta ?? null,
          b.nota ?? null,
        ]
      );
      res.json({ ok: true });
    } catch (err) {
      console.error("[retos] PATCH /admin/patrocinios/:id", err);
      res.status(500).json({ error: "No se pudo guardar el patrocinio." });
    }
  }
);

// ---------------------------------------------------------------------
// EL ASISTENTE, DEL LADO DE LA CLÍNICA (fase 4, punto 4)
// ---------------------------------------------------------------------

appClienteAdminRouter.get(
  "/asistente/configuracion",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      res.json(await configDelAsistente(req.db!, req.auth!.tenantId!));
    } catch (err) {
      console.error("[asistente] GET /admin/asistente/configuracion", err);
      res.status(500).json({ error: "No se pudo cargar." });
    }
  }
);

appClienteAdminRouter.put(
  "/asistente/configuracion",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (b.topeDiario !== undefined && (Number(b.topeDiario) < 1 || Number(b.topeDiario) > 50)) {
        return res.status(400).json({ error: "El tope diario va de 1 a 50 consultas." });
      }
      const guardada = await guardarConfigDelAsistente(req.db!, req.auth!.tenantId!, {
        activo: typeof b.activo === "boolean" ? b.activo : undefined,
        topeDiario: b.topeDiario === undefined ? undefined : Number(b.topeDiario),
        horaDesde: b.horaDesde,
        horaHasta: b.horaHasta,
      });
      res.json(guardada);
    } catch (err) {
      console.error("[asistente] PUT /admin/asistente/configuracion", err);
      res.status(500).json({ error: "No se pudo guardar." });
    }
  }
);

/**
 * Las conversaciones del asistente, para la clínica.
 *
 * SIN FILTRO DE PACIENTE DEVUELVE LAS PENDIENTES DE REVISAR, que es
 * la pregunta que alguien de recepción se hace de verdad («¿quedó
 * algo sin mirar?»). Con `pacienteId`, las de esa mascota, que es lo
 * que muestra la ficha.
 */
appClienteAdminRouter.get(
  "/asistente/conversaciones",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      const pacienteId = typeof req.query.pacienteId === "string" ? req.query.pacienteId : null;
      const r = await req.db!.query(
        `SELECT c.id, c.paciente_id, pa.nombre AS paciente, pr.nombre AS cliente,
                c.urgencia, c.cita_id, c.revisada_en::text, c.ultimo_en::text,
                (SELECT count(*) FROM app_cli_mensajes m WHERE m.conversacion_id = c.id)::int AS mensajes
           FROM app_cli_conversaciones c
           JOIN pacientes pa ON pa.id = c.paciente_id
           JOIN propietarios pr ON pr.id = c.propietario_id
          WHERE c.tenant_id = $1
            AND ($2::uuid IS NULL OR c.paciente_id = $2)
            AND ($2::uuid IS NOT NULL OR c.revisada_en IS NULL)
          ORDER BY c.urgencia DESC, c.ultimo_en DESC
          LIMIT 100`,
        [req.auth!.tenantId!, pacienteId]
      );
      res.json({ conversaciones: r.rows });
    } catch (err) {
      console.error("[asistente] GET /admin/asistente/conversaciones", err);
      res.status(500).json({ error: "No se pudieron cargar." });
    }
  }
);

appClienteAdminRouter.get(
  "/asistente/conversaciones/:id",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      const c = await verConversacion(req.db!, req.auth!.tenantId!, req.params.id);
      if (!c) return res.status(404).json({ error: "No existe esa conversación." });
      res.json(c);
    } catch (err) {
      console.error("[asistente] GET /admin/asistente/conversaciones/:id", err);
      res.status(500).json({ error: "No se pudo cargar." });
    }
  }
);

appClienteAdminRouter.post(
  "/asistente/conversaciones/:id/revisada",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      const ok = await marcarRevisada(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.auth!.userId ?? null
      );
      if (!ok) return res.status(409).json({ error: "Esa conversación ya estaba revisada." });
      res.json({ ok: true });
    } catch (err) {
      console.error("[asistente] POST /admin/asistente/conversaciones/:id/revisada", err);
      res.status(500).json({ error: "No se pudo marcar." });
    }
  }
);
