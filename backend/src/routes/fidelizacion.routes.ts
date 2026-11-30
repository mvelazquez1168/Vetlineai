import { Request, Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import {
  exigirAlgunPermiso,
  exigirPermiso,
  soloPersonalDeLaClinica,
  tienePermiso,
} from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { fechaHoyEnZona } from "../fecha";
import {
  ConfiguracionPrograma,
  ETIQUETA_PROGRAMA,
  TipoPrograma,
  guardarPrograma,
  parametros,
  programasDe,
} from "../fidelizacion/programas";
import { cortar, inscripcionesDe, queSeCancelo } from "../fidelizacion/motor";
import {
  reporteNps,
  reporteSatisfaccion,
  respuestasNps,
} from "../fidelizacion/encuestas";
import {
  analiticaVoz,
  bandejaDeVoz,
  cerrar,
  clasificarComentario,
  corregirClasificacion,
  escalarVencidos,
  ingresarComentario,
  redactarBorrador,
  responder,
  temasDe,
} from "../fidelizacion/voz";
import { correrFidelizacionDe } from "../jobs/fidelizacion.job";
import { tablero } from "../fidelizacion/tablero";

// ---------------------------------------------------------------------
// FIDELIZACIÓN — prompt 15a.
//
// CUATRO PERMISOS Y UNA REGLA QUE NO ES DE PERMISOS:
//
//   · `fidelizacion.configurar` — tocar los programas. Solo dirección:
//     encender uno manda mensajes a todos los clientes de la clínica.
//   · `fidelizacion.ver_tablero` — el tablero.
//   · `nps.ver_respuestas` — las respuestas con su comentario.
//   · `voz_cliente.ver` / `.responder` / `.configurar`.
//
// LA REGLA QUE NO ES DE PERMISOS: un médico NO ve los comentarios sobre
// sí mismo, salvo que dirección lo habilite (§8c). Se aplica en la
// consulta y no en la pantalla: si estuviera en la pantalla, la
// respuesta de la API ya traería el texto.
// ---------------------------------------------------------------------

export const fidelizacionRouter = Router();
fidelizacionRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
fidelizacionRouter.use(requiereModulo("crm"));

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  if (
    /no existe|ya |no tiene|Escriba|tiene que|pasa el tope|Falta|va en|no se puede|El paso|Hay dos/i.test(
      mensaje
    )
  ) {
    return res.status(400).json({ error: mensaje });
  }
  console.error(`[fidelizacion] ${donde}:`, err);
  res.status(500).json({ error: "No se pudo completar la operación." });
}

function periodoDe(req: Request, mesesAtras = 3): { desde: string; hasta: string } {
  const hoy = fechaHoyEnZona(req.auth!.zonaHoraria);
  const d = new Date(`${hoy}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - mesesAtras);
  const desde = String(req.query.desde ?? d.toISOString().slice(0, 10));
  const hasta = String(req.query.hasta ?? hoy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    throw new Error("Las fechas van en formato AAAA-MM-DD.");
  }
  return { desde, hasta };
}

// ---------------------------------------------------------------------
// §10 — CONFIGURACIÓN
// ---------------------------------------------------------------------
fidelizacionRouter.get(
  "/programas",
  exigirAlgunPermiso(["fidelizacion.configurar", "fidelizacion.ver_tablero"]),
  async (req, res) => {
    try {
      res.json({
        programas: await programasDe(req.db!, req.auth!.tenantId!),
        etiquetas: ETIQUETA_PROGRAMA,
        parametros: await parametros(req.db!, req.auth!.tenantId!),
        puedeConfigurar: tienePermiso(req, "fidelizacion.configurar"),
      });
    } catch (err) {
      fallo(res, err, "programas");
    }
  }
);

fidelizacionRouter.put(
  "/programas/:tipo",
  exigirPermiso("fidelizacion.configurar"),
  async (req, res) => {
    try {
      const tipo = String(req.params.tipo) as TipoPrograma;
      if (!(tipo in ETIQUETA_PROGRAMA)) {
        throw new Error("Ese programa no existe.");
      }
      await guardarPrograma(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, tipo, {
        activo: req.body?.activo === true,
        configuracion: (req.body?.configuracion ?? {}) as ConfiguracionPrograma,
      });
      res.json({ guardado: true });
    } catch (err) {
      fallo(res, err, "programas/guardar");
    }
  }
);

fidelizacionRouter.post(
  "/correr",
  exigirPermiso("fidelizacion.configurar"),
  async (req, res) => {
    try {
      res.json(await correrFidelizacionDe(req.db!, req.auth!.tenantId!, "esta clínica"));
    } catch (err) {
      fallo(res, err, "correr");
    }
  }
);

// ---------------------------------------------------------------------
// §3 a §6 — LAS INSCRIPCIONES
// ---------------------------------------------------------------------
fidelizacionRouter.get(
  "/inscripciones",
  exigirAlgunPermiso(["fidelizacion.ver_tablero", "crm.ver"]),
  async (req, res) => {
    try {
      res.json({
        inscripciones: await inscripcionesDe(req.db!, req.auth!.tenantId!, {
          propietarioId: req.query.cliente ? String(req.query.cliente) : undefined,
          estado: req.query.estado ? String(req.query.estado) : undefined,
          tipo: req.query.tipo ? (String(req.query.tipo) as TipoPrograma) : undefined,
          limite: 300,
        }),
      });
    } catch (err) {
      fallo(res, err, "inscripciones");
    }
  }
);

/**
 * Cortar una secuencia a mano, con su motivo.
 *
 * LOS MOTIVOS SON UNA LISTA y no texto libre: «no_le_interesa» y
 * «se_mudo» bloquean al cliente por 12 meses, y eso no puede depender
 * de cómo alguien escribió la frase.
 */
const MOTIVOS_DE_CORTE = [
  "no_le_interesa",
  "se_mudo",
  "ya_agendo",
  "numero_equivocado",
  "no_contesta",
  "otro",
] as const;

fidelizacionRouter.patch(
  "/inscripciones/:id/cortar",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      const motivo = String(req.body?.motivo ?? "");
      if (!(MOTIVOS_DE_CORTE as readonly string[]).includes(motivo)) {
        throw new Error(`El motivo va en: ${MOTIVOS_DE_CORTE.join(", ")}.`);
      }
      const n = await cortar(
        req.db!,
        req.auth!.tenantId!,
        { inscripcionId: String(req.params.id) },
        motivo
      );
      if (n === 0) throw new Error("Esa inscripción no existe o ya está cerrada.");
      res.json({ cortada: true, motivo });
    } catch (err) {
      fallo(res, err, "inscripciones/cortar");
    }
  }
);

fidelizacionRouter.get(
  "/pacientes/:id/que-se-cancelo",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      res.json(await queSeCancelo(req.db!, req.auth!.tenantId!, String(req.params.id)));
    } catch (err) {
      fallo(res, err, "que-se-cancelo");
    }
  }
);

// ---------------------------------------------------------------------
// §7 y §8b — NPS Y SATISFACCIÓN
// ---------------------------------------------------------------------
fidelizacionRouter.get("/nps", exigirPermiso("nps.ver_respuestas"), async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({
      periodo: p,
      reporte: await reporteNps(req.db!, req.auth!.tenantId!, p, {
        medicoId: req.query.medico ? String(req.query.medico) : null,
        lineaNegocio: req.query.linea ? String(req.query.linea) : null,
      }),
      respuestas: await respuestasNps(req.db!, req.auth!.tenantId!, p, {
        clasificacion: req.query.clasificacion as never,
      }),
    });
  } catch (err) {
    fallo(res, err, "nps");
  }
});

fidelizacionRouter.get(
  "/satisfaccion",
  exigirPermiso("nps.ver_respuestas"),
  async (req, res) => {
    try {
      const p = periodoDe(req);
      res.json({ periodo: p, reporte: await reporteSatisfaccion(req.db!, req.auth!.tenantId!, p) });
    } catch (err) {
      fallo(res, err, "satisfaccion");
    }
  }
);

// ---------------------------------------------------------------------
// §8c — LA VOZ DEL CLIENTE
// ---------------------------------------------------------------------
fidelizacionRouter.get("/voz", exigirPermiso("voz_cliente.ver"), async (req, res) => {
  try {
    // UN MÉDICO NO VE LOS COMENTARIOS SOBRE SÍ MISMO.
    //
    // La excepción —«salvo que dirección lo habilite»— es tener
    // `voz_cliente.configurar`: si dirección le da ese permiso a un
    // médico, es porque decidió que vea todo. No hace falta un segundo
    // interruptor para la misma decisión.
    const ocultar =
      req.auth!.esMedico && !tienePermiso(req, "voz_cliente.configurar")
        ? (req.auth!.userId ?? null)
        : null;
    res.json({
      comentarios: await bandejaDeVoz(req.db!, req.auth!.tenantId!, {
        estado: req.query.estado as never,
        temaId: req.query.tema ? String(req.query.tema) : undefined,
        soloCriticos: req.query.criticos === "1",
        ocultarSobreMedico: ocultar,
        limite: 200,
      }),
      temas: await temasDe(req.db!, req.auth!.tenantId!),
      ocultandoPropios: ocultar !== null,
    });
  } catch (err) {
    fallo(res, err, "voz");
  }
});

fidelizacionRouter.post("/voz", exigirPermiso("voz_cliente.responder"), async (req, res) => {
  try {
    // El comentario que la recepción anota porque el cliente lo dijo por
    // teléfono. Entra por el mismo lugar que los de la página pública.
    const id = await ingresarComentario(req.db!, req.auth!.tenantId!, {
      propietarioId: req.body?.propietarioId ?? null,
      pacienteId: req.body?.pacienteId ?? null,
      origen: "sugerencia",
      canal: "telefono",
      texto: String(req.body?.texto ?? ""),
      quiereRespuesta: req.body?.quiereRespuesta === true,
    });
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "voz/crear");
  }
});

fidelizacionRouter.post(
  "/voz/:id/clasificar",
  exigirPermiso("voz_cliente.responder"),
  async (req, res) => {
    try {
      res.json(await clasificarComentario(req.db!, req.auth!.tenantId!, String(req.params.id)));
    } catch (err) {
      fallo(res, err, "voz/clasificar");
    }
  }
);

fidelizacionRouter.patch(
  "/voz/:id/clasificacion",
  exigirPermiso("voz_cliente.responder"),
  async (req, res) => {
    try {
      await corregirClasificacion(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        req.auth!.userId ?? null,
        {
          temaId: req.body?.temaId ?? null,
          tipo: req.body?.tipo ?? null,
          responsableId: req.body?.responsableId ?? null,
        }
      );
      res.json({ corregida: true });
    } catch (err) {
      fallo(res, err, "voz/corregir");
    }
  }
);

fidelizacionRouter.post(
  "/voz/:id/borrador",
  exigirPermiso("voz_cliente.responder"),
  async (req, res) => {
    try {
      const borrador = await redactarBorrador(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id)
      );
      res.json({
        borrador,
        aviso:
          "Esto es un borrador. Léalo, corríjalo y recién entonces mándelo: ninguna respuesta " +
          "sale sin que una persona la haya revisado.",
      });
    } catch (err) {
      fallo(res, err, "voz/borrador");
    }
  }
);

fidelizacionRouter.post(
  "/voz/:id/responder",
  exigirPermiso("voz_cliente.responder"),
  async (req, res) => {
    try {
      if (!req.auth!.userId) throw new Error("No se puede responder sin saber quién responde.");
      await responder(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        req.auth!.userId,
        String(req.body?.texto ?? "")
      );
      res.json({ respondido: true });
    } catch (err) {
      fallo(res, err, "voz/responder");
    }
  }
);

fidelizacionRouter.post(
  "/voz/:id/cerrar",
  exigirPermiso("voz_cliente.responder"),
  async (req, res) => {
    try {
      await cerrar(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        String(req.body?.motivo ?? "")
      );
      res.json({ cerrado: true });
    } catch (err) {
      fallo(res, err, "voz/cerrar");
    }
  }
);

fidelizacionRouter.post(
  "/voz/escalar-vencidos",
  exigirPermiso("voz_cliente.configurar"),
  async (req, res) => {
    try {
      res.json({ escalados: await escalarVencidos(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "voz/escalar");
    }
  }
);

fidelizacionRouter.get(
  "/voz/analitica",
  exigirPermiso("voz_cliente.ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 1);
      res.json(await analiticaVoz(req.db!, req.auth!.tenantId!, p));
    } catch (err) {
      fallo(res, err, "voz/analitica");
    }
  }
);

// ---------------------------------------------------------------------
// §9 — EL TABLERO
// ---------------------------------------------------------------------
fidelizacionRouter.get(
  "/tablero",
  exigirPermiso("fidelizacion.ver_tablero"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 12);
      res.json(await tablero(req.db!, req.auth!.tenantId!, p));
    } catch (err) {
      fallo(res, err, "tablero");
    }
  }
);
