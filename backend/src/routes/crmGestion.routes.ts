import { Request, Response, Router } from "express";
import { fechaHoyEnZona} from "../fecha";
import {
  asignarVarias,
  contactarPorCorreo,
  descartarVarias,
  llamadasDe,
  guardarPlantillaDeOportunidad,
  mensajeSugerido,
  plantillasDeOportunidad,
  registrarLlamada,
  segmentoDesdeOportunidades,
} from "../crm/accionesOportunidad";
import { oportunidadesSinEstimar } from "../crm/valorOportunidad";
import { clientesPorRecuperar } from "../recordatorios/resumenPreventivos";
import { reglaDeAprobacion } from "../crm/aprobacionCampana";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import {
  Regla,
  borrarSegmento,
  evaluar,
  guardarSegmento,
  listar,
  segmentosDe,
  sembrarSugeridos,
} from "../crm/segmentos";
import {
  asignar,
  descartar,
  listarOportunidades,
  marcarContactada,
  resumen,
} from "../crm/oportunidades";
import {
  Oferta,
  VARIABLES,
  aprobar,
  campanasDe,
  enviar,
  guardarCampana,
  medir,
  previsualizar,
} from "../crm/campanas";
import { indicadoresDe } from "../crm/indicadores";
import {
  atenderRespuesta,
  bandejaDelDia,
  cerrarTarea,
  crearTarea,
  registrarContacto,
  tareasDe,
} from "../crm/tareas";
import { correrCrmDe } from "../jobs/crm.job";
import { proveedorMensajeria } from "../crm/mensajeria";

// ---------------------------------------------------------------------
// CRM COMPLETO — prompt 14.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO Y NO `crm.routes.ts`
// ---------------------------------------------------------------------
//
// `crm.routes.ts` es del 03 y sirve la LÍNEA DE TIEMPO, los
// consentimientos y los duplicados. Esas rutas las usa el expediente de
// Vetline Ai —la ficha del paciente muestra la línea de tiempo— y NO
// están detrás del módulo `crm`.
//
// Lo del 14 sí tiene que estar: «una clínica solo con Vetline Ai no ve
// nada del CRM». Meter `requiereModulo("crm")` en el router del 03
// habría apagado la línea de tiempo de la ficha del paciente en toda
// clínica sin el módulo, que es un defecto y no una mejora.
//
// Los dos routers se montan en `/api/crm` y no chocan: las rutas del 03
// son `/clientes/...` (plural) y las de acá `/cliente/:id` (singular),
// `/hoy`, `/segmentos`, `/oportunidades`, `/tareas`, `/campanas`.
//
// Lo descubrí sobrescribiendo el archivo por error y mirando el `git
// diff`: 208 líneas del 03 iban a desaparecer. Queda escrito para que
// la próxima vez se vea de entrada.
//
// SEIS PERMISOS, Y EL CONTADOR NO TIENE NINGUNO (§8). Es el único rol
// con un «no» explícito en el prompt: el CRM habla con los clientes de
// la clínica, y eso no es trabajo de contabilidad.
//
// `crm.ver` LEE, `crm.contactar` TOCA. La separación importa: recepción
// puede llamar y mandar mensajes, pero no crear segmentos ni aprobar
// campañas. Un mensaje a un cliente es reversible con una disculpa; una
// campaña a trescientos, no.
// ---------------------------------------------------------------------

export const crmGestionRouter = Router();
crmGestionRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
crmGestionRouter.use(requiereModulo("crm"));

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  if (
    /no existe|ya está|no puede|Escriba|necesita|pasa el tope|no tiene|Falta|va en|no se puede/i.test(
      mensaje
    )
  ) {
    return res.status(400).json({ error: mensaje });
  }
  console.error(`[crm] ${donde}:`, err);
  res.status(500).json({ error: "No se pudo completar la operación del CRM." });
}

function reglaDelCuerpo(req: Request): Regla {
  const r = req.body?.reglas;
  if (!r || typeof r !== "object") {
    throw new Error("Falta la regla del segmento.");
  }
  return r as Regla;
}

// ---------------------------------------------------------------------
// §7 — LA BANDEJA DEL DÍA. Es la pantalla de inicio del CRM.
// ---------------------------------------------------------------------
crmGestionRouter.get("/hoy", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json({
      ...(await bandejaDelDia(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null)),
      simulado: proveedorMensajeria().nombre === "simulado",
    });
  } catch (err) {
    fallo(res, err, "hoy");
  }
});

crmGestionRouter.get("/resumen", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json(await resumen(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "resumen");
  }
});

// ---------------------------------------------------------------------
// POR RECUPERAR — a quién el correo automático ya no alcanza
// ---------------------------------------------------------------------
//
// Son los clientes cuyo preventivo más reciente venció hace más que el
// tope de antigüedad (`recordatorios.antiguedad_maxima_meses`). No
// reciben recordatorio y aparecen acá para que alguien los llame.
//
// LA LISTA SE CALCULA, NO SE GUARDA. Un detector que escriba filas
// —como los de oportunidades— tendría que mantenerlas al día cuando el
// cliente vuelve, cuando la clínica cambia el tope o cuando la mascota
// se da de baja. Acá la pregunta es barata y la respuesta siempre es la
// de hoy.
//
// Y SALE DEL MISMO MÓDULO que decide los recordatorios, no de una
// consulta propia: así «a quién le escribimos» y «a quién no le
// escribimos» no pueden dejar a alguien afuera de las dos listas ni
// meterlo en las dos.
// ---------------------------------------------------------------------
crmGestionRouter.get("/por-recuperar", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json(await clientesPorRecuperar(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "por-recuperar");
  }
});

// ---------------------------------------------------------------------
// §2 — SEGMENTOS
// ---------------------------------------------------------------------
crmGestionRouter.get("/segmentos", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    // LOS CUATRO SUGERIDOS SE SIEMBRAN AL ABRIR LA PANTALLA, no en un
    // job: una clínica nueva tiene que ver algo la primera vez que
    // entra, y es idempotente.
    await sembrarSugeridos(req.db!, req.auth!.tenantId!);
    res.json({ segmentos: await segmentosDe(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "segmentos");
  }
});

crmGestionRouter.post(
  "/segmentos/evaluar",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const regla = reglaDelCuerpo(req);
      const r = await evaluar(req.db!, req.auth!.tenantId!, regla, 0);
      const filas = await listar(req.db!, req.auth!.tenantId!, regla, 100);
      res.json({ total: r.total, filas });
    } catch (err) {
      fallo(res, err, "segmentos/evaluar");
    }
  }
);

crmGestionRouter.post(
  "/segmentos",
  exigirPermiso("crm.segmentos.editar"),
  async (req, res) => {
    try {
      const id = await guardarSegmento(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        id: req.body?.id ?? null,
        nombre: String(req.body?.nombre ?? ""),
        descripcion: req.body?.descripcion ?? null,
        reglas: reglaDelCuerpo(req),
      });
      res.status(201).json({ id });
    } catch (err) {
      fallo(res, err, "segmentos/guardar");
    }
  }
);

crmGestionRouter.delete(
  "/segmentos/:id",
  exigirPermiso("crm.segmentos.editar"),
  async (req, res) => {
    try {
      await borrarSegmento(req.db!, req.auth!.tenantId!, String(req.params.id));
      res.json({ borrado: true });
    } catch (err) {
      fallo(res, err, "segmentos/borrar");
    }
  }
);

// ---------------------------------------------------------------------
// §3 — OPORTUNIDADES
// ---------------------------------------------------------------------
crmGestionRouter.get("/oportunidades", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    const estados = req.query.estados
      ? String(req.query.estados).split(",")
      : undefined;
    res.json({
      oportunidades: await listarOportunidades(req.db!, req.auth!.tenantId!, {
        estados: estados as never,
        propietarioId: req.query.cliente ? String(req.query.cliente) : null,
        responsableId: req.query.responsable ? String(req.query.responsable) : null,
        soloPrincipales: req.query.principales === "1",
        limite: 300,
      }),
    });
  } catch (err) {
    fallo(res, err, "oportunidades");
  }
});

crmGestionRouter.post(
  "/oportunidades/detectar",
  exigirPermiso("crm.segmentos.editar"),
  async (req, res) => {
    try {
      const nombre = "esta clínica";
      res.json(await correrCrmDe(req.db!, req.auth!.tenantId!, nombre));
    } catch (err) {
      fallo(res, err, "oportunidades/detectar");
    }
  }
);

crmGestionRouter.patch(
  "/oportunidades/:id/asignar",
  exigirPermiso("crm.oportunidades.asignar"),
  async (req, res) => {
    try {
      await asignar(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        req.body?.responsableId ?? null
      );
      res.json({ asignada: true });
    } catch (err) {
      fallo(res, err, "oportunidades/asignar");
    }
  }
);

crmGestionRouter.patch(
  "/oportunidades/:id/contactada",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      await marcarContactada(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        req.auth!.userId ?? null,
        req.body?.nota ? String(req.body.nota) : undefined
      );
      res.json({ contactada: true });
    } catch (err) {
      fallo(res, err, "oportunidades/contactada");
    }
  }
);

crmGestionRouter.patch(
  "/oportunidades/:id/descartar",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      await descartar(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        String(req.body?.motivo ?? ""),
        req.auth!.userId ?? null
      );
      res.json({ descartada: true });
    } catch (err) {
      fallo(res, err, "oportunidades/descartar");
    }
  }
);

// ---------------------------------------------------------------------
// LAS ACCIONES SOBRE UNA OPORTUNIDAD (revisión de la tarde del
// 2026-11-30, §3)
//
// Todas detrás de `crm.contactar`, el mismo permiso que ya gateaba
// «marcar contactada» y «descartar»: son el mismo trabajo.
//
// La de ASIGNAR usa `crm.oportunidades.asignar`, que es otro: decidir a
// quién le toca un cliente es una decisión de quien reparte el trabajo,
// no de quien lo hace.
// ---------------------------------------------------------------------

// --- Las plantillas de los mensajes (§2 del paquete de la noche) ------
//
// VAN ANTES DE `/oportunidades/:id/...`: Express toma la primera ruta
// que coincide, y `/oportunidades/plantillas` encajaría en
// `/oportunidades/:id` si estuviera después.

crmGestionRouter.get(
  "/oportunidades/plantillas",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      res.json({ plantillas: await plantillasDeOportunidad(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "oportunidades/plantillas");
    }
  }
);

crmGestionRouter.put(
  "/oportunidades/plantillas/:origen",
  // NO EXISTE UN PERMISO «crm.configurar»: el que gobierna escribir los
  // textos que le salen al cliente es el de crear campañas, que es la
  // misma decisión —qué le dice la clínica a su gente—. Inventar un
  // permiso nuevo para esto habría dejado a la matriz de roles con una
  // fila que nadie tiene.
  exigirPermiso("crm.campanas.crear"),
  async (req, res) => {
    try {
      await guardarPlantillaDeOportunidad(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        origen: String(req.params.origen),
        asunto: String(req.body?.asunto ?? ""),
        cuerpo: String(req.body?.cuerpo ?? ""),
      });
      res.json({ plantillas: await plantillasDeOportunidad(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "oportunidades/plantillas/guardar");
    }
  }
);

crmGestionRouter.get(
  "/oportunidades/:id/mensaje",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      // EL MENSAJE QUE SE VA A MANDAR, no uno parecido: sale de la misma
      // función que el envío, que a su vez sale de la plantilla
      // configurable de ese tipo (§2 del paquete de la noche).
      const mensaje = await mensajeSugerido(req.db!, req.auth!.tenantId!, String(req.params.id));
      res.json({
        mensaje,
        llamadas: await llamadasDe(req.db!, String(req.params.id)),
      });
    } catch (err) {
      fallo(res, err, "oportunidades/mensaje");
    }
  }
);

crmGestionRouter.post(
  "/oportunidades/:id/contactar",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      res.json(
        await contactarPorCorreo(req.db!, req.auth!.tenantId!, {
          oportunidadId: String(req.params.id),
          mensaje: req.body?.mensaje ? String(req.body.mensaje) : null,
          asunto: req.body?.asunto ? String(req.body.asunto) : null,
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "oportunidades/contactar");
    }
  }
);

crmGestionRouter.post(
  "/oportunidades/:id/llamada",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      res.json(
        await registrarLlamada(req.db!, req.auth!.tenantId!, {
          oportunidadId: String(req.params.id),
          resultado: req.body?.resultado,
          nota: req.body?.nota ? String(req.body.nota) : null,
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "oportunidades/llamada");
    }
  }
);

// --- Las acciones en bloque ------------------------------------------

crmGestionRouter.post(
  "/oportunidades/asignar-varias",
  exigirPermiso("crm.oportunidades.asignar"),
  async (req, res) => {
    try {
      res.json(
        await asignarVarias(
          req.db!,
          req.auth!.tenantId!,
          Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [],
          req.body?.responsableId ? String(req.body.responsableId) : null
        )
      );
    } catch (err) {
      fallo(res, err, "oportunidades/asignar-varias");
    }
  }
);

crmGestionRouter.post(
  "/oportunidades/descartar-varias",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      res.json(
        await descartarVarias(
          req.db!,
          req.auth!.tenantId!,
          Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [],
          String(req.body?.motivo ?? ""),
          req.auth!.userId ?? null
        )
      );
    } catch (err) {
      fallo(res, err, "oportunidades/descartar-varias");
    }
  }
);

crmGestionRouter.post(
  "/oportunidades/segmento",
  exigirPermiso("crm.segmentos.editar"),
  async (req, res) => {
    try {
      res.json(
        await segmentoDesdeOportunidades(
          req.db!,
          req.auth!.tenantId!,
          Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [],
          {
            nombre: String(req.body?.nombre ?? "Oportunidades"),
            personaId: req.auth!.userId ?? null,
          }
        )
      );
    } catch (err) {
      fallo(res, err, "oportunidades/segmento");
    }
  }
);

crmGestionRouter.get(
  "/oportunidades/sin-estimar",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      res.json({ faltan: await oportunidadesSinEstimar(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "oportunidades/sin-estimar");
    }
  }
);

// ---------------------------------------------------------------------
// §1 y §6 — LA FICHA 360: indicadores, oportunidades y tareas
// ---------------------------------------------------------------------
crmGestionRouter.get("/cliente/:id", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    const propietarioId = String(req.params.id);
    res.json({
      indicadores: await indicadoresDe(req.db!, req.auth!.tenantId!, propietarioId),
      oportunidades: await listarOportunidades(req.db!, req.auth!.tenantId!, {
        propietarioId,
        limite: 50,
      }),
      tareas: await tareasDe(req.db!, req.auth!.tenantId!, { propietarioId, limite: 50 }),
    });
  } catch (err) {
    fallo(res, err, "cliente");
  }
});

// ---------------------------------------------------------------------
// TAREAS Y CONTACTOS
// ---------------------------------------------------------------------
crmGestionRouter.get("/tareas", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json({
      tareas: await tareasDe(req.db!, req.auth!.tenantId!, {
        propietarioId: req.query.cliente ? String(req.query.cliente) : null,
        responsableId: req.query.responsable ? String(req.query.responsable) : null,
        estado: (req.query.estado as never) ?? "abierta",
        limite: 300,
      }),
    });
  } catch (err) {
    fallo(res, err, "tareas");
  }
});

crmGestionRouter.post("/tareas", exigirPermiso("crm.contactar"), async (req, res) => {
  try {
    const id = await crearTarea(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
      propietarioId: req.body?.propietarioId ?? null,
      pacienteId: req.body?.pacienteId ?? null,
      titulo: String(req.body?.titulo ?? ""),
      detalle: req.body?.detalle ?? null,
      responsableId: req.body?.responsableId ?? null,
      vence: req.body?.vence ?? null,
      oportunidadId: req.body?.oportunidadId ?? null,
    });
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "tareas/crear");
  }
});

crmGestionRouter.patch("/tareas/:id/cerrar", exigirPermiso("crm.contactar"), async (req, res) => {
  try {
    const estado = req.body?.estado === "descartada" ? "descartada" : "hecha";
    await cerrarTarea(
      req.db!,
      req.auth!.tenantId!,
      String(req.params.id),
      estado,
      String(req.body?.resultado ?? ""),
      req.auth!.userId ?? null
    );
    res.json({ cerrada: true });
  } catch (err) {
    fallo(res, err, "tareas/cerrar");
  }
});

crmGestionRouter.post("/contactos", exigirPermiso("crm.contactar"), async (req, res) => {
  try {
    await registrarContacto(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
      propietarioId: String(req.body?.propietarioId ?? ""),
      pacienteId: req.body?.pacienteId ?? null,
      tipo: req.body?.tipo === "visita" ? "visita" : "llamada",
      resultado: String(req.body?.resultado ?? ""),
    });
    res.status(201).json({ registrado: true });
  } catch (err) {
    fallo(res, err, "contactos");
  }
});

crmGestionRouter.patch(
  "/respuestas/:id/atender",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      await atenderRespuesta(
        req.db!,
        req.auth!.tenantId!,
        String(req.params.id),
        String(req.body?.accion ?? "")
      );
      res.json({ atendida: true });
    } catch (err) {
      fallo(res, err, "respuestas/atender");
    }
  }
);

// ---------------------------------------------------------------------
// §4 — CAMPAÑAS
// ---------------------------------------------------------------------
crmGestionRouter.get("/campanas", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json({
      campanas: await campanasDe(req.db!, req.auth!.tenantId!),
      variables: VARIABLES,
      simulado: proveedorMensajeria().nombre === "simulado",
      // LA REGLA DE APROBACIÓN VIAJA CON LA LISTA (revisión de la tarde
      // del 2026-11-30, §2) y no en un endpoint propio: la pantalla la
      // necesita siempre que muestra campañas, y una llamada más sería
      // una espera más en la pantalla que la gente abre para mandar.
      aprobacion: await reglaDeAprobacion(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "campanas");
  }
});

crmGestionRouter.post(
  "/campanas/previsualizar",
  exigirPermiso("crm.campanas.crear"),
  async (req, res) => {
    try {
      res.json(
        await previsualizar(req.db!, req.auth!.tenantId!, {
          reglas: reglaDelCuerpo(req),
          canal: req.body?.canal === "correo" ? "correo" : "whatsapp",
          cuerpo: String(req.body?.cuerpo ?? ""),
          oferta: (req.body?.oferta ?? null) as Oferta | null,
          controlPct: Number(req.body?.controlPct ?? 0),
        })
      );
    } catch (err) {
      fallo(res, err, "campanas/previsualizar");
    }
  }
);

crmGestionRouter.post("/campanas", exigirPermiso("crm.campanas.crear"), async (req, res) => {
  try {
    const id = await guardarCampana(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
      id: req.body?.id ?? null,
      nombre: String(req.body?.nombre ?? ""),
      segmentoId: String(req.body?.segmentoId ?? ""),
      canal: req.body?.canal === "correo" ? "correo" : "whatsapp",
      asunto: req.body?.asunto ?? null,
      cuerpo: String(req.body?.cuerpo ?? ""),
      oferta: (req.body?.oferta ?? null) as Oferta | null,
      // EL DÍA DE LA CLÍNICA (D-010): una campaña creada a las 19:00
      // de Costa Rica arrancaba mañana.
      desde: String(req.body?.desde ?? fechaHoyEnZona(req.auth!.zonaHoraria)),
      hasta: req.body?.hasta ?? null,
      ventanaDias: Number(req.body?.ventanaDias ?? 30),
      controlPct: Number(req.body?.controlPct ?? 0),
    });
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "campanas/guardar");
  }
});

crmGestionRouter.post(
  "/campanas/:id/aprobar",
  exigirPermiso("crm.campanas.aprobar"),
  async (req, res) => {
    try {
      if (!req.auth!.userId) {
        throw new Error("No se puede aprobar sin saber quién aprueba.");
      }
      res.json(
        await aprobar(req.db!, req.auth!.tenantId!, String(req.params.id), req.auth!.userId)
      );
    } catch (err) {
      fallo(res, err, "campanas/aprobar");
    }
  }
);

crmGestionRouter.post(
  "/campanas/:id/enviar",
  exigirPermiso("crm.campanas.aprobar"),
  async (req, res) => {
    try {
      res.json(
        await enviar(
          req.db!,
          req.auth!.tenantId!,
          String(req.params.id),
          Number(req.body?.lote ?? 50)
        )
      );
    } catch (err) {
      fallo(res, err, "campanas/enviar");
    }
  }
);

crmGestionRouter.get("/campanas/:id/medicion", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json(await medir(req.db!, req.auth!.tenantId!, String(req.params.id)));
  } catch (err) {
    fallo(res, err, "campanas/medicion");
  }
});

crmGestionRouter.get(
  "/campanas/:id/destinatarios",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const r = await req.db!.query(
        `SELECT d.grupo, d.motivo, d.enviado_en, p.nombre AS cliente, p.id AS propietario_id,
                me.estado AS estado_mensaje
           FROM crm_campana_destinatarios d
           JOIN propietarios p ON p.id = d.propietario_id
           LEFT JOIN crm_mensajes me ON me.id = d.mensaje_id
          WHERE d.campana_id = $1 AND d.tenant_id = $2
          ORDER BY d.grupo, p.nombre
          LIMIT 1000`,
        [String(req.params.id), req.auth!.tenantId]
      );
      res.json({ destinatarios: r.rows });
    } catch (err) {
      fallo(res, err, "campanas/destinatarios");
    }
  }
);
