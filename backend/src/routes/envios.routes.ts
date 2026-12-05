import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { aExcel, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import {
  FiltrosDeEnvios,
  GrupoDeEnvio,
  contenidoDelEnvio,
  listarEnvios,
  opcionesDeFiltro,
  resumenDeEnvios,
} from "../envios/registro";
import { ETIQUETA_DE_GRUPO, ETIQUETA_DE_ORIGEN } from "../envios/etiquetas";
import {
  anotarSimulacion,
  corridasDePurga,
  purgarEnvios,
  simularPurgaDeEnvios,
} from "../envios/purga";

// ---------------------------------------------------------------------
// ENVÍOS A CLIENTES (punto 25)
//
// El registro único de lo que se le mandó a un cliente, sus filtros, su
// exportación y su purga por retención.
//
// QUIÉN LO VE: el personal de la clínica con `cliente.ver` —es el
// historial de comunicación de sus clientes, y la recepción tiene que
// poder contestar «¿le avisamos?»—. La PURGA, en cambio, pide
// `clinica.configurar`: borra contenido y eso no lo decide quien atiende
// el teléfono.
// ---------------------------------------------------------------------

export const enviosRouter = Router();

enviosRouter.use(authenticate, withTenantClient);
enviosRouter.use(soloPersonalDeLaClinica());

function fallo(res: Response, err: unknown, donde: string) {
  console.error(`[envios] ${donde}:`, err);
  res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
}

function filtrosDe(q: Record<string, unknown>): FiltrosDeEnvios {
  const texto = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  return {
    desde: texto(q.desde),
    hasta: texto(q.hasta),
    tipo: texto(q.tipo),
    origen: texto(q.origen),
    grupo: (texto(q.grupo) as GrupoDeEnvio | null) ?? null,
    canal: texto(q.canal),
    estado: texto(q.estado),
    propietarioId: texto(q.propietarioId),
    pacienteId: texto(q.pacienteId),
    texto: texto(q.q),
    pagina: Number(q.pagina ?? 0) || 0,
    porPagina: Number(q.porPagina ?? 50) || 50,
  };
}

enviosRouter.get("/", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const filtros = filtrosDe(req.query as Record<string, unknown>);
    const [pagina, resumen] = await Promise.all([
      listarEnvios(req.db!, req.auth!.tenantId!, filtros),
      resumenDeEnvios(req.db!, req.auth!.tenantId!, filtros),
    ]);
    res.json({ ...pagina, resumen });
  } catch (err) {
    fallo(res, err, "GET /");
  }
});

enviosRouter.get("/opciones", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const o = await opcionesDeFiltro(req.db!, req.auth!.tenantId!);
    res.json({ ...o, etiquetasDeOrigen: ETIQUETA_DE_ORIGEN, etiquetasDeGrupo: ETIQUETA_DE_GRUPO });
  } catch (err) {
    fallo(res, err, "GET /opciones");
  }
});

// LA EXPORTACIÓN USA EL MISMO FILTRO QUE LA PANTALLA, a propósito: lo
// que se baja es lo que se está viendo. Una exportación que trajera
// «todo» sería otra consulta y otro número.
enviosRouter.get("/exportar.xlsx", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const filtros = filtrosDe(req.query as Record<string, unknown>);
    // Hasta 500 filas, y el subtítulo de la planilla lo dice cuando el
    // filtro tiene más: es una planilla para revisar, no un respaldo.
    // Una exportación que dijera «todo» y trajera 500 sería peor que
    // esta, que dice cuántas trajo y de cuántas.
    const pagina = await listarEnvios(req.db!, req.auth!.tenantId!, {
      ...filtros,
      pagina: 0,
      porPagina: 500,
    });
    const { marca, usuario, zonaHoraria } = await marcaYAutor(req);
    const buffer = aExcel(
      {
        titulo: "Envíos a clientes",
        subtitulo:
          `${pagina.total} envío(s) en el filtro actual` +
          (pagina.total > pagina.envios.length
            ? ` · se exportan los ${pagina.envios.length} más recientes`
            : ""),
        columnas: [
          { clave: "enviadoEn", titulo: "Fecha", tipo: "fecha" },
          { clave: "propietario", titulo: "Cliente" },
          { clave: "paciente", titulo: "Mascota" },
          { clave: "tipoEtiqueta", titulo: "Tipo" },
          { clave: "origenEtiqueta", titulo: "Origen" },
          { clave: "canal", titulo: "Canal" },
          { clave: "estado", titulo: "Estado" },
          { clave: "asunto", titulo: "Asunto" },
          { clave: "destinatario", titulo: "Destinatario" },
          { clave: "error", titulo: "Motivo del fallo" },
        ],
        filas: pagina.envios.map((e) => ({
          ...e,
          origenEtiqueta: ETIQUETA_DE_ORIGEN[e.origen] ?? e.origen,
        })) as unknown as Array<Record<string, unknown>>,
      },
      { marca, usuario, zonaHoraria }
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo("envios-a-clientes", "xlsx")}"`
    );
    res.send(buffer);
  } catch (err) {
    fallo(res, err, "GET /exportar.xlsx");
  }
});

enviosRouter.get("/:fuente/:id/contenido", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    res.json(
      await contenidoDelEnvio(req.db!, req.auth!.tenantId!, req.params.fuente, req.params.id)
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes("no existe")) {
      return res.status(404).json({ error: err.message });
    }
    fallo(res, err, "GET /:fuente/:id/contenido");
  }
});

// --- LA PURGA --------------------------------------------------------
//
// La simulación también queda registrada: saber que alguien miró qué se
// iba a borrar es parte de la historia.
enviosRouter.get("/purga/simulacion", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const plan = await simularPurgaDeEnvios(req.db!, req.auth!.tenantId!);
    res.json({ plan, corridas: await corridasDePurga(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /purga/simulacion");
  }
});

enviosRouter.post("/purga/simular", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const plan = await simularPurgaDeEnvios(req.db!, req.auth!.tenantId!);
    await anotarSimulacion(req.db!, req.auth!.tenantId!, plan, req.auth!.userId ?? null);
    res.json({ plan });
  } catch (err) {
    fallo(res, err, "POST /purga/simular");
  }
});

// PIDE `confirmado: true`, igual que el interruptor de los envíos de la
// migración: esto borra contenido y un POST suelto —un reintento, un
// script— no debería poder hacerlo.
enviosRouter.post("/purga/correr", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    if (req.body?.confirmado !== true) {
      return res.status(400).json({
        error:
          "Falta la confirmación. Esto borra el contenido de los mensajes más viejos que el plazo " +
          "de retención, y no se puede deshacer.",
      });
    }
    const hecho = await purgarEnvios(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null);
    res.json({ hecho });
  } catch (err) {
    fallo(res, err, "POST /purga/correr");
  }
});
