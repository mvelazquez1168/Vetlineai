import { Request, Response, Router } from "express";
import {
  BeneficioNoAplicable,
  aplicarBeneficioALinea,
} from "../fidelizacion/beneficioEnCaja";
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
import { config } from "../config";
import {
  activarPlantilla,
  economia,
  guardarPlantilla,
  NoSePuedeBorrar,
  borrarPlantilla,
  plantillas,
  restriccionesIncumplidas,
  venderPaquete,
} from "../fidelizacion/paquetes";
import {
  coberturas,
  consumir,
  consumosDe,
  paquetesDelCliente,
} from "../fidelizacion/consumoPaquetes";
import {
  ajustarSaldo,
  calcularReembolso,
  cancelar,
  congelar,
  extender,
  operacionesDe,
  paquetesVendidos,
  saldosDe,
  reactivar,
  transferir,
} from "../fidelizacion/operacionesPaquetes";
import {
  beneficiosPendientes,
  calificarYOtorgar,
  codigoDe,
  configuracion as configuracionReferidos,
  embajadores,
  guardarConfiguracion as guardarConfiguracionReferidos,
  marcarBeneficioAplicado,
  referidosDe,
  registrar as registrarReferido,
  reporte as reporteReferidos,
} from "../fidelizacion/referidos";
import {
  BeneficioInvalido,
  guardarReglas,
  versionVigente,
  versiones as versionesDelPrograma,
} from "../fidelizacion/programaVersiones";
import { tableroDeVersiones } from "../fidelizacion/tableroDeVersiones";
import {
  ingresoReconocido,
  pasivo,
  rentabilidadPorPlantilla,
} from "../finanzas/paquetesPrepagados";
import { categoriasDePaquete } from "../fidelizacion/categoriasPaquete";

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

// =====================================================================
// PAQUETES PREPAGADOS Y REFERIDOS — prompt 15b
//
// Van en ESTE router y no en uno nuevo: son fidelización, están detrás
// del mismo módulo y comparten el `fallo()` de arriba, que ya traduce
// los errores de validación a 400 con su mensaje.
//
// CADA RUTA CON SU PERMISO, y son ocho distintos a propósito (§C):
// vender un paquete lo hace caja, configurarlo lo hace dirección, y
// ajustar un saldo a mano es otra cosa que las dos.
// =====================================================================

// --- Las plantillas ---------------------------------------------------

fidelizacionRouter.get(
  "/paquetes/plantillas",
  exigirAlgunPermiso(["paquetes.configurar", "paquetes.vender"]),
  async (req, res) => {
    try {
      res.json({
        plantillas: await plantillas(req.db!, req.auth!.tenantId!, {
          soloVigentes: req.query.vigentes === "true",
        }),
        categorias: await categoriasDePaquete(req.db!, req.auth!.tenantId!),
      });
    } catch (err) {
      fallo(res, err, "paquetes/plantillas");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/plantillas/economia",
  exigirPermiso("paquetes.configurar"),
  async (req, res) => {
    try {
      res.json(
        await economia(req.db!, req.auth!.tenantId!, {
          precio: req.body?.precio ?? null,
          descuentoPct: req.body?.descuentoPct ?? null,
          componentes: Array.isArray(req.body?.componentes) ? req.body.componentes : [],
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/economia");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/plantillas",
  exigirPermiso("paquetes.configurar"),
  async (req, res) => {
    try {
      res.status(201).json(
        await guardarPlantilla(req.db!, req.auth!.tenantId!, req.auth!.userId, req.body, {
          // LA AUTORIZACIÓN ES DE QUIEN GUARDA, y solo vale si tiene el
          // permiso de configurar: el cuerpo de la petición no puede
          // nombrar a otra persona como autorizante.
          autorizadoPor: req.body?.autorizarMargen ? req.auth!.userId : null,
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/plantillas POST");
    }
  }
);

// BORRAR UNA PLANTILLA QUE NUNCA SE VENDIO.
//
// Pide `paquetes.configurar`, el mismo permiso que crearla: quien arma el
// catalogo es quien puede sacar del catalogo lo que armo mal.
//
// EL 409 NO ES UN ERROR DEL SERVIDOR, es la respuesta: «esto ya se
// vendio, desactivalo». La pantalla lo usa para ofrecer la alternativa en
// vez de mostrar un rojo sin salida.
fidelizacionRouter.delete(
  "/paquetes/plantillas/:id",
  exigirPermiso("paquetes.configurar"),
  async (req, res) => {
    try {
      res.json(await borrarPlantilla(req.db!, req.auth!.tenantId!, req.params.id));
    } catch (err) {
      if (err instanceof NoSePuedeBorrar) {
        res.status(409).json({ error: err.message, sePuedeDesactivar: true });
        return;
      }
      fallo(res, err, "paquetes/plantillas DELETE");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/plantillas/:id/activa",
  exigirPermiso("paquetes.configurar"),
  async (req, res) => {
    try {
      await activarPlantilla(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        Boolean(req.body?.activa)
      );
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "paquetes/activa");
    }
  }
);

// --- La venta y el consumo -------------------------------------------

fidelizacionRouter.get(
  "/paquetes/restricciones/:plantillaId",
  exigirPermiso("paquetes.vender"),
  async (req, res) => {
    try {
      res.json({
        incumplidas: await restriccionesIncumplidas(
          req.db!,
          req.auth!.tenantId!,
          req.params.plantillaId,
          (req.query.pacienteId as string) || null
        ),
      });
    } catch (err) {
      fallo(res, err, "paquetes/restricciones");
    }
  }
);

fidelizacionRouter.post("/paquetes/vender", exigirPermiso("paquetes.vender"), async (req, res) => {
  try {
    res.status(201).json(
      await venderPaquete(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        plantillaId: String(req.body?.plantillaId ?? ""),
        cuentaId: String(req.body?.cuentaId ?? ""),
        propietarioId: String(req.body?.propietarioId ?? ""),
        pacienteId: req.body?.pacienteId ?? null,
        origen: req.body?.origen === "atencion" ? "atencion" : "mostrador",
        atencionId: req.body?.atencionId ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "paquetes/vender");
  }
});

fidelizacionRouter.get("/paquetes/cobertura", async (req, res) => {
  try {
    res.json({
      coberturas: await coberturas(req.db!, req.auth!.tenantId!, {
        propietarioId: String(req.query.propietarioId ?? ""),
        pacienteId: (req.query.pacienteId as string) || null,
        presentacionId: (req.query.presentacionId as string) || null,
        servicioId: (req.query.servicioId as string) || null,
      }),
    });
  } catch (err) {
    fallo(res, err, "paquetes/cobertura");
  }
});

fidelizacionRouter.post("/paquetes/consumir", async (req, res) => {
  try {
    // LA AUTORIZACIÓN DEL INTERVALO MÍNIMO necesita el permiso de
    // ajustar: saltear la indicación de un producto no es una decisión
    // de mostrador.
    const puedeAutorizar = tienePermiso(req, "paquetes.ajustar");
    res.json(
      await consumir(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        paqueteId: String(req.body?.paqueteId ?? ""),
        componenteId: String(req.body?.componenteId ?? ""),
        cargoId: req.body?.cargoId ?? null,
        pacienteId: req.body?.pacienteId ?? null,
        atencionId: req.body?.atencionId ?? null,
        cantidad: Number(req.body?.cantidad ?? 1),
        presentacionId: req.body?.presentacionId ?? null,
        servicioId: req.body?.servicioId ?? null,
        autorizadoPor: req.body?.autorizar && puedeAutorizar ? req.auth!.userId : null,
        autorizacionMotivo: req.body?.autorizacionMotivo ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "paquetes/consumir");
  }
});

// --- Los paquetes vendidos -------------------------------------------

fidelizacionRouter.get("/paquetes/cliente/:propietarioId", async (req, res) => {
  try {
    res.json({
      paquetes: await paquetesDelCliente(req.db!, req.auth!.tenantId!, req.params.propietarioId),
      beneficios: await beneficiosPendientes(
        req.db!,
        req.auth!.tenantId!,
        req.params.propietarioId
      ),
    });
  } catch (err) {
    fallo(res, err, "paquetes/cliente");
  }
});

fidelizacionRouter.get(
  "/paquetes/vendidos",
  exigirAlgunPermiso(["paquetes.configurar", "paquetes.vender"]),
  async (req, res) => {
    try {
      res.json({
        paquetes: await paquetesVendidos(req.db!, req.auth!.tenantId!, {
          plantillaId: (req.query.plantillaId as string) || undefined,
          estado: (req.query.estado as string) || undefined,
          venceAntesDe: (req.query.venceAntesDe as string) || undefined,
        }),
      });
    } catch (err) {
      fallo(res, err, "paquetes/vendidos");
    }
  }
);

fidelizacionRouter.get("/paquetes/:id/detalle", async (req, res) => {
  try {
    res.json({
      consumos: await consumosDe(req.db!, req.auth!.tenantId!, req.params.id),
      operaciones: await operacionesDe(req.db!, req.auth!.tenantId!, req.params.id),
      reembolso: await calcularReembolso(req.db!, req.auth!.tenantId!, req.params.id),
      // Lo que la pantalla necesita para TRANSFERIR y CORREGIR EL SALDO
      // (A5): sin esto las dos operaciones existían solo por API.
      ...(await saldosDe(req.db!, req.auth!.tenantId!, req.params.id)),
    });
  } catch (err) {
    fallo(res, err, "paquetes/detalle");
  }
});

// --- Las operaciones --------------------------------------------------

fidelizacionRouter.post(
  "/paquetes/:id/congelar",
  exigirPermiso("paquetes.congelar_extender"),
  async (req, res) => {
    try {
      res.json(
        await congelar(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          motivo: String(req.body?.motivo ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/congelar");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/:id/reactivar",
  exigirPermiso("paquetes.congelar_extender"),
  async (req, res) => {
    try {
      res.json(
        await reactivar(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          motivo: String(req.body?.motivo ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/reactivar");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/:id/extender",
  exigirPermiso("paquetes.congelar_extender"),
  async (req, res) => {
    try {
      res.json(
        await extender(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          dias: Number(req.body?.dias ?? 0),
          motivo: String(req.body?.motivo ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/extender");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/:id/transferir",
  exigirPermiso("paquetes.transferir"),
  async (req, res) => {
    try {
      res.json(
        await transferir(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          propietarioId: req.body?.propietarioId ?? null,
          pacienteId: req.body?.pacienteId ?? null,
          motivo: String(req.body?.motivo ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/transferir");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/:id/cancelar",
  exigirPermiso("paquetes.cancelar"),
  async (req, res) => {
    try {
      res.json(
        await cancelar(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          motivo: String(req.body?.motivo ?? ""),
          comoCredito: Boolean(req.body?.comoCredito),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/cancelar");
    }
  }
);

fidelizacionRouter.post(
  "/paquetes/:id/ajustar",
  exigirPermiso("paquetes.ajustar"),
  async (req, res) => {
    try {
      res.json(
        await ajustarSaldo(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          paqueteId: req.params.id,
          componenteId: String(req.body?.componenteId ?? ""),
          usado: Number(req.body?.usado ?? 0),
          motivo: String(req.body?.motivo ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "paquetes/ajustar");
    }
  }
);

// --- La contabilidad de los paquetes (§A7) ---------------------------

fidelizacionRouter.get(
  "/paquetes/finanzas",
  exigirPermiso("finanzas.resultados.ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 12);
      res.json({
        pasivo: await pasivo(req.db!, req.auth!.tenantId!, (req.query.aFecha as string) || undefined),
        ingreso: await ingresoReconocido(req.db!, req.auth!.tenantId!, p),
        rentabilidad: await rentabilidadPorPlantilla(req.db!, req.auth!.tenantId!, p),
      });
    } catch (err) {
      fallo(res, err, "paquetes/finanzas");
    }
  }
);

// --- Referidos --------------------------------------------------------

fidelizacionRouter.get("/referidos/configuracion", async (req, res) => {
  try {
    res.json(await configuracionReferidos(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "referidos/configuracion");
  }
});

fidelizacionRouter.post(
  "/referidos/configuracion",
  exigirPermiso("referidos.configurar"),
  async (req, res) => {
    try {
      res.json(
        await guardarConfiguracionReferidos(req.db!, req.auth!.tenantId!, req.auth!.userId, req.body)
      );
    } catch (err) {
      fallo(res, err, "referidos/configuración POST");
    }
  }
);

// --- Versiones del programa y reglas por línea de negocio (punto 15) --

fidelizacionRouter.get(
  "/referidos/versiones",
  exigirAlgunPermiso(["referidos.configurar", "referidos.gestionar", "crm.ver"]),
  async (req, res) => {
    try {
      const vigente = await versionVigente(req.db!, req.auth!.tenantId!);
      res.json({ vigente, versiones: await versionesDelPrograma(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "referidos/versiones");
    }
  }
);

/**
 * Guarda las reglas por línea de negocio. ABRE UNA VERSIÓN NUEVA si
 * cambiaron, y lo dice en la respuesta: la pantalla tiene que poder
 * avisar que de ahora en más la promesa es otra.
 */
fidelizacionRouter.post(
  "/referidos/reglas",
  exigirPermiso("referidos.configurar"),
  async (req, res) => {
    try {
      const r = await guardarReglas(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        nombre: req.body?.nombre ?? null,
        reglas: Array.isArray(req.body?.reglas) ? req.body.reglas : [],
      });
      res.json(r);
    } catch (err) {
      if (err instanceof BeneficioInvalido) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "referidos/reglas");
    }
  }
);

fidelizacionRouter.get(
  "/referidos/tablero-versiones",
  exigirAlgunPermiso(["referidos.configurar", "referidos.gestionar", "crm.ver"]),
  async (req, res) => {
    try {
      res.json({ versiones: await tableroDeVersiones(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "referidos/tablero-versiones");
    }
  }
);

/**
 * Lo que las reglas necesitan elegir: líneas de negocio, servicios y
 * productos.
 *
 * VA ACÁ Y NO EN `/inventario/catalogos` porque esa ruta exige el módulo
 * de inventario: quien configura el programa de referidos no
 * necesariamente lo tiene habilitado, y la pantalla quedaría sin poder
 * elegir el servicio de regalo.
 */
fidelizacionRouter.get(
  "/referidos/opciones",
  exigirAlgunPermiso(["referidos.configurar", "referidos.gestionar"]),
  async (req, res) => {
    try {
      const [lineas, servicios, productos] = await Promise.all([
        req.db!.query(`SELECT codigo, nombre FROM lineas_negocio WHERE activo ORDER BY orden`),
        req.db!.query(
          `SELECT id, nombre FROM inv_servicios WHERE tenant_id = $1 AND activo ORDER BY nombre`,
          [req.auth!.tenantId!]
        ),
        req.db!.query(
          `SELECT id, nombre, categoria FROM inv_productos
            WHERE tenant_id = $1 AND activo ORDER BY nombre`,
          [req.auth!.tenantId!]
        ),
      ]);
      res.json({
        lineasNegocio: lineas.rows,
        servicios: servicios.rows,
        productos: productos.rows,
        categorias: [
          ...new Set(
            productos.rows
              .map((p: { categoria: string | null }) => p.categoria)
              .filter((c: string | null): c is string => Boolean(c))
          ),
        ].sort(),
      });
    } catch (err) {
      fallo(res, err, "referidos/opciones");
    }
  }
);

fidelizacionRouter.get("/referidos/codigo/:propietarioId", async (req, res) => {
  try {
    const codigo = await codigoDe(req.db!, req.auth!.tenantId!, req.params.propietarioId);
    res.json({
      codigo,
      enlace: `${config.frontendUrl}/r/referido/${encodeURIComponent(codigo)}`,
      referidos: await referidosDe(req.db!, req.auth!.tenantId!, req.params.propietarioId),
    });
  } catch (err) {
    fallo(res, err, "referidos/codigo");
  }
});

fidelizacionRouter.post(
  "/referidos/registrar",
  exigirPermiso("referidos.gestionar"),
  async (req, res) => {
    try {
      res.json(
        await registrarReferido(req.db!, req.auth!.tenantId!, req.auth!.userId, {
          codigo: req.body?.codigo ?? null,
          quienRefiereId: req.body?.quienRefiereId ?? null,
          referidoId: String(req.body?.referidoId ?? ""),
        })
      );
    } catch (err) {
      fallo(res, err, "referidos/registrar");
    }
  }
);

fidelizacionRouter.post(
  "/referidos/calificar",
  exigirPermiso("referidos.gestionar"),
  async (req, res) => {
    try {
      res.json(await calificarYOtorgar(req.db!, req.auth!.tenantId!));
    } catch (err) {
      fallo(res, err, "referidos/calificar");
    }
  }
);

fidelizacionRouter.post(
  "/referidos/beneficios/:id/aplicar",
  exigirPermiso("referidos.gestionar"),
  async (req, res) => {
    try {
      // CON CARGO, SE APLICA DE VERDAD (revision de la tarde del
      // 2026-11-30, §5): el descuento entra en la linea con su motivo y
      // su codigo de Hacienda, y recien entonces el beneficio se marca.
      //
      // SIN CARGO, solo se marca. Es el caso de los beneficios que no se
      // aplican a una linea —la sesion extra de un paquete— y el que ya
      // existia.
      if (req.body?.cargoId) {
        const r = await aplicarBeneficioALinea(req.db!, req.auth!.tenantId!, {
          beneficioId: req.params.id,
          cargoId: String(req.body.cargoId),
          personaId: req.auth!.userId ?? null,
        });
        return res.json({ ok: true, ...r });
      }
      await marcarBeneficioAplicado(req.db!, req.auth!.tenantId!, req.params.id, null);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof BeneficioNoAplicable) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "referidos/beneficios/aplicar");
    }
  }
);

fidelizacionRouter.get(
  "/referidos/reporte",
  exigirAlgunPermiso(["referidos.configurar", "referidos.gestionar", "crm.ver"]),
  async (req, res) => {
    try {
      res.json({
        reporte: await reporteReferidos(req.db!, req.auth!.tenantId!),
        embajadores: await embajadores(req.db!, req.auth!.tenantId!),
      });
    } catch (err) {
      fallo(res, err, "referidos/reporte");
    }
  }
);
