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
import {
  asignarLlamadas,
  segmentoDesdeFiltros,
  segmentoDesdeSeleccion,
} from "../crm/recuperacion";
import {
  RESULTADOS_POR_RECUPERAR,
  SeguimientoInvalido,
  registrarSeguimiento,
} from "../crm/seguimientoPorRecuperar";
import { aExcel, aPdf, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import { crearIniciativa } from "../asesor/iniciativas";

/** El tope de filas de una exportación, el mismo que el fichero de clientes. */
const TOPE_DE_EXPORTACION = 5000;

/** El origen que marca en `crm_tareas` las llamadas de una iniciativa. */
const ORIGEN_INICIATIVA_LLAMADAS = "iniciativa_llamadas";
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
  filasDeLimpiezaDental,
  GRUPOS_DE_LIMPIEZA,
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
/**
 * LOS FILTROS DE «POR RECUPERAR», leidos de la URL en UN SOLO LUGAR.
 *
 * Los leen tres: la lista, la exportacion y el segmento dinamico. Si
 * cada uno los leyera por su cuenta, el archivo exportado podria traer
 * otra cosa que la pantalla —que es el defecto clasico de una
 * exportacion— y el segmento guardaria un filtro distinto del que se
 * veia.
 */
function filtrosDeRecuperacion(q: Record<string, string | undefined>) {
  return {
    // «canino,felino» → ["canino", "felino"]. Vacio es undefined y no
    // un arreglo vacio: el arreglo vacio filtraria TODO.
    especies: q.especies ? q.especies.split(",").filter(Boolean) : undefined,
    actividadDesde: q.actividadDesde || null,
    actividadHasta: q.actividadHasta || null,
    gastoMinimo: q.gastoMinimo ? Number(q.gastoMinimo) : null,
    pendientesMinimo: q.pendientesMinimo ? Number(q.pendientesMinimo) : null,
  };
}

crmGestionRouter.get("/por-recuperar", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    // PAGINADA Y BUSCABLE (hallazgo 6). La pantalla dibujaba los 234 en
    // una sola tabla y Miguel creyó que faltaban filas.
    res.json(
      await clientesPorRecuperar(req.db!, req.auth!.tenantId!, {
        texto: req.query.q ? String(req.query.q) : "",
        pagina: Number(req.query.pagina ?? 1) || 1,
        porPagina: 25,
        // LOS CUATRO FILTROS DEL PUNTO 22. Van por la URL para que una
        // lista filtrada se pueda pegar en un mensaje.
        ...filtrosDeRecuperacion(req.query as Record<string, string | undefined>),
      })
    );
  } catch (err) {
    fallo(res, err, "por-recuperar");
  }
});

// ---------------------------------------------------------------------
// QUE SE HACE CON LA SELECCION — cola C, punto 22
// ---------------------------------------------------------------------
//
// GUARDAR UN SEGMENTO Y REPARTIR LLAMADAS son del administrador, no de
// quien mira: un segmento queda en el catalogo de la clinica y una
// asignacion le pone trabajo a otra persona. Anotar el resultado de una
// llamada, que es lo que hace la recepcion todo el dia, sigue con
// `crm.ver`.

/** Guarda la seleccion como un segmento FIJO: estos clientes y no otros. */
crmGestionRouter.post(
  "/por-recuperar/segmento",
  // EL PERMISO QUE YA EXISTE Y DESCRIBE ESTO: «Crear y editar
  // segmentos». Mi primera version puso `crm.editar`, que NO EXISTE;
  // lo habria cachado `verificar_permisos_declarados`.
  exigirPermiso("crm.segmentos.editar"),
  async (req, res) => {
    const { nombre, ids, desdeFiltros } = req.body as {
      nombre?: string;
      ids?: string[];
      desdeFiltros?: boolean;
    };
    if (!nombre || nombre.trim().length < 3) {
      return res.status(400).json({ error: "El segmento necesita un nombre de al menos 3 letras." });
    }
    try {
      if (desdeFiltros) {
        const r = await segmentoDesdeFiltros(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
          nombre,
          filtros: filtrosDeRecuperacion(req.query as Record<string, string | undefined>),
        });
        return res.status(201).json({ id: r.id, tipo: "dinamico", sinTraducir: r.sinTraducir });
      }
      const id = await segmentoDesdeSeleccion(
        req.db!,
        req.auth!.tenantId!,
        req.auth!.userId ?? null,
        { nombre, ids: ids ?? [] }
      );
      res.status(201).json({ id, tipo: "fijo", sinTraducir: [] });
    } catch (err) {
      fallo(res, err, "POST /por-recuperar/segmento");
    }
  }
);

/** Reparte las llamadas: una tarea abierta por cliente, con responsable. */
crmGestionRouter.post(
  "/por-recuperar/asignar",
  // UNO NUEVO (migracion 278) y no `crm.oportunidades.asignar`:
  // reusar ese haria que su etiqueta —«Asignar oportunidades»— dejara
  // de describir lo que permite, y quien configura los roles decide
  // con la etiqueta.
  exigirPermiso("crm.llamadas.asignar"),
  async (req, res) => {
    const { ids, responsableId, nota } = req.body as {
      ids?: string[];
      responsableId?: string;
      nota?: string;
    };
    if (!responsableId) return res.status(400).json({ error: "Falta a quien se le asigna." });
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "No hay clientes elegidos." });
    }
    try {
      res.json(
        await asignarLlamadas(req.db!, req.auth!.tenantId!, {
          ids,
          responsableId,
          creadoPor: req.auth!.userId ?? null,
          nota: nota ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "POST /por-recuperar/asignar");
    }
  }
);

/** Los resultados posibles de la llamada, para que la pantalla no los copie. */
crmGestionRouter.get(
  "/por-recuperar/resultados",
  exigirPermiso("crm.ver"),
  async (_req, res) => {
    res.json({ resultados: RESULTADOS_POR_RECUPERAR });
  }
);

/**
 * «Llamado», con su resultado — hallazgo 6.
 *
 * EXIGE EL PERMISO DE CONTACTO y no solo `crm.ver`: anotar que se llamó
 * a un cliente es escribir en su historia, no mirarla.
 */
crmGestionRouter.post(
  "/por-recuperar/:propietarioId/seguimiento",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      res.json(
        await registrarSeguimiento(req.db!, req.auth!.tenantId!, {
          propietarioId: String(req.params.propietarioId),
          resultado: String(req.body?.resultado ?? "") as never,
          nota: req.body?.nota ?? null,
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      if (err instanceof SeguimientoInvalido) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "por-recuperar/seguimiento");
    }
  }
);

/**
 * La planilla para repartir las llamadas — hallazgo 6.
 *
 * SE ARMA EN EL BACKEND, con la misma función que la pantalla: un CSV
 * hecho en el navegador exportaría las 25 filas de la página. Ver el
 * encabezado de `exportacion/tabla.ts`.
 */
crmGestionRouter.get(
  "/por-recuperar/exportar",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const pagina = await clientesPorRecuperar(req.db!, req.auth!.tenantId!, {
        texto: req.query.q ? String(req.query.q) : "",
        pagina: 1,
        porPagina: 5000,
      });
      const tabla = {
        titulo: "Clientes por recuperar",
        subtitulo:
          `${pagina.total} cliente(s). Todo lo que deben sus mascotas venció hace más del ` +
          "tope de antigüedad y no vienen desde entonces.",
        columnas: [
          { clave: "cliente", titulo: "Cliente" },
          { clave: "telefono", titulo: "Teléfono" },
          { clave: "email", titulo: "Correo" },
          { clave: "mascotas", titulo: "Mascotas", tipo: "numero" as const },
          { clave: "pendientes", titulo: "Pendientes", tipo: "numero" as const },
          { clave: "masReciente", titulo: "Vencido más reciente", tipo: "fecha" as const },
          { clave: "ultimaActividad", titulo: "Última actividad", tipo: "fecha" as const },
          { clave: "seguimiento", titulo: "Seguimiento" },
        ],
        filas: pagina.filas.map((f) => ({
          cliente: f.cliente,
          telefono: f.telefono ?? "",
          email: f.email ?? "",
          mascotas: f.mascotas,
          pendientes: f.pendientes,
          masReciente: f.masReciente,
          ultimaActividad: f.ultimaActividad ?? "",
          seguimiento: f.seguimiento
            ? `${f.seguimiento.resultado} (${f.seguimiento.cuando}` +
              `${f.seguimiento.quien ? `, ${f.seguimiento.quien}` : ""})`
            : "",
        })),
      };
      const opciones = await marcaYAutor(req);
      if (req.query.formato === "pdf") {
        const pdf = await aPdf(tabla, opciones);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${nombreDeArchivo("por-recuperar", "pdf", req.auth?.zonaHoraria)}"`
        );
        return res.send(pdf);
      }
      const xlsx = aExcel(tabla, opciones);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("por-recuperar", "xlsx", req.auth?.zonaHoraria)}"`
      );
      return res.send(xlsx);
    } catch (err) {
      fallo(res, err, "por-recuperar/exportar");
    }
  }
);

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
      // LA PÁGINA, NO «LOS 100 DE MAYOR GASTO» (hallazgo 7). Un segmento
      // de 248 clientes mostraba 100 y no había forma de ver el resto.
      // `evaluar` sigue dando el total del segmento ENTERO —sin la
      // búsqueda— porque es el número que define al segmento; `listar`
      // devuelve además el total de lo filtrado.
      const r = await evaluar(req.db!, req.auth!.tenantId!, regla, 0);
      const pagina = await listar(req.db!, req.auth!.tenantId!, regla, 25, {
        pagina: Number(req.body?.pagina ?? 1) || 1,
        texto: req.body?.q ? String(req.body.q) : "",
      });
      res.json({
        total: r.total,
        filas: pagina.filas,
        totalFiltrado: pagina.total,
        pagina: pagina.pagina,
        porPagina: pagina.porPagina,
      });
    } catch (err) {
      fallo(res, err, "segmentos/evaluar");
    }
  }
);

/**
 * La planilla del segmento entero — hallazgo 7.
 *
 * El mismo tope y el mismo aviso que las otras exportaciones: una
 * planilla cortada en silencio se usa para contar clientes y da un
 * número menor que el real.
 */
crmGestionRouter.post(
  "/segmentos/exportar",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const regla = reglaDelCuerpo(req);
      const pagina = await listar(req.db!, req.auth!.tenantId!, regla, TOPE_DE_EXPORTACION, {
        pagina: 1,
        texto: req.body?.q ? String(req.body.q) : "",
      });
      const tabla = {
        titulo: String(req.body?.nombre ?? "Segmento de clientes"),
        subtitulo: `${pagina.total} cliente(s).`,
        columnas: [
          { clave: "nombre", titulo: "Cliente" },
          { clave: "telefono", titulo: "Teléfono" },
          { clave: "email", titulo: "Correo" },
          { clave: "mascotas", titulo: "Mascotas", tipo: "numero" as const },
          { clave: "ultimaVisita", titulo: "Última visita", tipo: "fecha" as const },
          { clave: "gastoTotal", titulo: "Gasto acumulado", tipo: "dinero" as const },
        ],
        filas: pagina.filas.map((f) => ({
          nombre: f.nombre,
          telefono: f.telefono ?? "",
          email: f.email ?? "",
          mascotas: f.mascotas,
          ultimaVisita: f.ultimaVisita ?? "",
          gastoTotal: f.gastoTotal,
        })),
        aviso:
          pagina.total > TOPE_DE_EXPORTACION
            ? `Se exportaron las primeras ${TOPE_DE_EXPORTACION} filas de ${pagina.total}.`
            : undefined,
      };
      const opciones = await marcaYAutor(req);
      const xlsx = aExcel(tabla, opciones);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("segmento", "xlsx", req.auth?.zonaHoraria)}"`
      );
      return res.send(xlsx);
    } catch (err) {
      fallo(res, err, "segmentos/exportar");
    }
  }
);

// ---------------------------------------------------------------------
// EL SEGMENTO «LIMPIEZA DENTAL», EN TRES GRUPOS — Miguel, 16/12
// ---------------------------------------------------------------------
//
// Lo que Miguel quiere ver antes de decidir el descuento. Son LECTURAS:
// no manda nada, no crea campaña y no escribe una fila.
//
// VA EN EL ROUTER DEL CRM y no en uno propio porque es un segmento: el
// mismo permiso (`crm.ver`), la misma pantalla y, cuando Fiorela arme la
// campaña, el mismo motor de reglas —la condición `limpieza_dental` que
// este trabajo agregó— va a decidir el público.
// ---------------------------------------------------------------------
crmGestionRouter.get(
  "/segmentos/limpieza-dental",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const filas = await filasDeLimpiezaDental(req.db!, req.auth!.tenantId!);
      // LOS CONTEOS SALEN DE LAS MISMAS FILAS, no de tres `count(*)`
      // aparte: dos consultas con el mismo criterio escrito dos veces es
      // cómo el encabezado termina diciendo 84 y la lista mostrando 78.
      const grupos = GRUPOS_DE_LIMPIEZA.map((g) => ({
        ...g,
        total: filas.filter((f) => f.grupo === g.grupo).length,
        conAvisoManana: filas.filter((f) => f.grupo === g.grupo && f.recibeAvisoManana).length,
      }));
      res.json({ grupos, filas });
    } catch (err) {
      fallo(res, err, "segmentos/limpieza-dental");
    }
  }
);

crmGestionRouter.post(
  "/segmentos/limpieza-dental/exportar",
  exigirPermiso("crm.ver"),
  async (req, res) => {
    try {
      const filas = await filasDeLimpiezaDental(req.db!, req.auth!.tenantId!);
      const tabla = {
        titulo: "Limpieza dental — base para la campaña",
        subtitulo: GRUPOS_DE_LIMPIEZA.map(
          (g) => `${g.etiqueta}: ${filas.filter((f) => f.grupo === g.grupo).length}`
        ).join(" · "),
        columnas: [
          { clave: "grupo", titulo: "Grupo" },
          { clave: "cliente", titulo: "Cliente" },
          { clave: "mascota", titulo: "Mascota" },
          { clave: "especie", titulo: "Especie" },
          { clave: "edad", titulo: "Edad (años)", tipo: "numero" as const },
          { clave: "ultimaLimpieza", titulo: "Última limpieza", tipo: "fecha" as const },
          { clave: "ultimaVisita", titulo: "Última visita", tipo: "fecha" as const },
          { clave: "email", titulo: "Correo" },
          { clave: "telefono", titulo: "Teléfono" },
          { clave: "aviso", titulo: "¿Recibe aviso mañana?" },
        ],
        filas: filas.map((f) => ({
          grupo: f.etiqueta,
          cliente: f.cliente,
          // «(sin asignar)» Y NO VACÍO: una celda en blanco en el grupo B
          // se lee como un dato que falta por error, y acá es el dato: la
          // limpieza existe y todavía no se sabe de qué mascota es.
          mascota: f.mascota ?? (f.grupo === "sin_asignar" ? "(sin asignar)" : ""),
          especie: f.especie ?? "",
          edad: f.edad ?? "",
          ultimaLimpieza: f.ultimaLimpieza ?? "",
          ultimaVisita: f.ultimaVisita ?? "",
          email: f.email ?? "",
          telefono: f.telefono ?? "",
          aviso: f.recibeAvisoManana ? "Sí" : "No",
        })),
      };
      const opciones = await marcaYAutor(req);
      const xlsx = aExcel(tabla, opciones);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("limpieza-dental", "xlsx", req.auth?.zonaHoraria)}"`
      );
      return res.send(xlsx);
    } catch (err) {
      fallo(res, err, "segmentos/limpieza-dental/exportar");
    }
  }
);

/**
 * «Crear iniciativa de llamadas» — hallazgo 7.
 *
 * Convierte el segmento —o los clientes marcados— en una tarea de
 * contacto por cliente, repartibles entre personas, y abre UNA iniciativa
 * para que el avance se vea donde ya se mide todo lo demás.
 *
 * NO HAY TABLA NUEVA: las tareas son `crm_tareas` y la iniciativa es
 * `iniciativas`, las mismas que usa el asesor. Una «lista de llamadas»
 * propia habría quedado fuera de Iniciativas y de la bandeja del día.
 */
crmGestionRouter.post(
  "/segmentos/iniciativa-de-llamadas",
  exigirPermiso("crm.contactar"),
  async (req, res) => {
    try {
      const nombre = String(req.body?.nombre ?? "Segmento").slice(0, 80);
      const ids: string[] = Array.isArray(req.body?.clientes)
        ? req.body.clientes.map(String)
        : [];
      // SIN SELECCIÓN, EL SEGMENTO ENTERO. Es lo que el hallazgo pide
      // («seleccionar varios para aplicar las acciones solo a una
      // parte»): la selección acota, su ausencia no.
      const clientes = ids.length > 0 ? ids : (await evaluar(req.db!, req.auth!.tenantId!, reglaDelCuerpo(req), 0)).clientes;
      if (clientes.length === 0) {
        return res.status(400).json({ error: "El segmento no tiene ningún cliente." });
      }

      const responsables: string[] = Array.isArray(req.body?.responsables)
        ? req.body.responsables.map(String).filter((x: string) => x.length > 0)
        : [];

      let creadas = 0;
      for (let i = 0; i < clientes.length; i += 1) {
        // EL REPARTO ES POR TURNOS entre las personas elegidas. Sin
        // personas, las tareas quedan sin responsable y cualquiera las
        // toma — que es mejor que asignárselas todas a quien apretó el
        // botón.
        const responsable =
          responsables.length > 0 ? responsables[i % responsables.length] : null;
        await crearTarea(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
          propietarioId: clientes[i],
          titulo: `Llamar — ${nombre}`,
          detalle: req.body?.guion ? String(req.body.guion).slice(0, 2000) : null,
          responsableId: responsable,
          vence: req.body?.vence ? String(req.body.vence) : null,
          origen: ORIGEN_INICIATIVA_LLAMADAS,
        });
        creadas += 1;
      }

      // EL CONTEXTO DEL ASESOR SE ARMA ACÁ con lo que la sesión ya trae.
      // `crearIniciativa` lo pide porque nació del asesor, pero no
      // necesita nada del asesor: solo quién y en qué clínica.
      const iniciativa = await crearIniciativa(
        req.db!,
        {
          tenantId: req.auth!.tenantId!,
          personaId: req.auth!.userId,
          permisos: req.auth!.permisos ?? new Set<string>(),
          zonaHoraria: req.auth!.zonaHoraria,
        },
        {
          titulo: `Llamadas: ${nombre}`.slice(0, 160),
          diagnostico: null,
          accion: "iniciativa_llamadas",
          destinoTabla: "crm_tareas",
          destinoId: null,
          lista: clientes,
          // LA MÉTRICA ES LA QUE YA EXISTE —«clientes de la lista que
          // volvieron»— y no una nueva: es exactamente lo que una
          // iniciativa de llamadas quiere mover, y medirla de otra forma
          // daría dos números para lo mismo.
          metrica: "clientes_recuperados",
          horizonteDias: 30,
          mensajeId: null,
        }
      );

      res.status(201).json({ tareas: creadas, iniciativaId: iniciativa.id, venceEn: iniciativa.venceEn });
    } catch (err) {
      fallo(res, err, "segmentos/iniciativa-de-llamadas");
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
