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
  ENLACE_DE_BAJA_DE_MUESTRA,
  SuerteDelMensaje,
  enviarPruebaDelResumen,
  mensajeDeEjemplo,
  vistaPreviaDelEnvio,
} from "../recordatorios/vistaPrevia";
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

/**
 * Cómo se le dice a una persona lo que le va a pasar a cada mensaje.
 *
 * ESTÁ ACÁ Y NO EN EL MÓDULO porque es texto de pantalla, y el módulo
 * decide, no redacta. Lo comparten la planilla y el verificador.
 */
export const ETIQUETA_DE_SUERTE: Record<SuerteDelMensaje, string> = {
  sale: "Sale",
  sale_mas_tarde: "Sale más tarde (fuera de la franja horaria)",
  pospuesto: "Se pospone a la semana que viene",
  no_sale: "No sale",
};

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

// ---------------------------------------------------------------------
// LA VISTA PREVIA DEL ENVÍO DE RECORDATORIOS — pedido para el lunes 14
// ---------------------------------------------------------------------
//
// «La lista exacta de lo que se enviaría», con su exportación, antes de
// encender nada.
//
// POR QUÉ VIVE EN ESTE ROUTER Y NO EN UNO PROPIO: es la otra mitad del
// registro de envíos. Acá se ve lo que VA A SALIR y en `GET /` lo que
// YA SALIÓ, con la misma pantalla, el mismo permiso y la misma
// exportación. Dos rutas en dos routers distintos para la misma
// pregunta —«¿qué le estamos mandando a mis clientes?»— serían dos
// lugares donde buscar.
//
// EL PERMISO ES `cliente.ver`, igual que el registro: es una lista de
// clientes y de lo que se les va a decir. Encender el envío, en cambio,
// pide `clinica.configurar`, y eso está en la pantalla de
// notificaciones, no acá.
// ---------------------------------------------------------------------

enviosRouter.get("/vista-previa", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const hoy = typeof req.query.hoy === "string" && req.query.hoy.trim() !== ""
      ? req.query.hoy.trim()
      : undefined;
    res.json(await vistaPreviaDelEnvio(req.db!, req.auth!.tenantId!, { hoy }));
  } catch (err) {
    fallo(res, err, "GET /vista-previa");
  }
});

// UNA FILA POR DOSIS, no por cliente: la planilla se abre para
// revisarla con la clínica —«¿a Mía de verdad le toca la triple?»— y
// eso se revisa dosis por dosis. El agrupado por cliente se ve en la
// pantalla, donde se puede desplegar; en una planilla, «3 dosis» sin
// decir cuáles no se puede revisar.
enviosRouter.get("/vista-previa.xlsx", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const hoy = typeof req.query.hoy === "string" && req.query.hoy.trim() !== ""
      ? req.query.hoy.trim()
      : undefined;
    const vp = await vistaPreviaDelEnvio(req.db!, req.auth!.tenantId!, { hoy });
    const { marca, usuario, zonaHoraria } = await marcaYAutor(req);

    const filas: Array<Record<string, unknown>> = [];
    for (const f of vp.filas) {
      for (const m of f.mascotas) {
        for (const p of m.pendientes) {
          filas.push({
            suerte: ETIQUETA_DE_SUERTE[f.suerte],
            tanda: f.tanda === 0 ? "" : f.tanda,
            cliente: f.cliente,
            mascota: m.nombre,
            que: p.frase,
            fecha: p.fecha,
            estadoDosis: p.vencido ? "vencida" : "por vencer",
            canal: f.canal,
            destino: f.destino ?? "",
            porQue: f.porQue,
          });
        }
      }
    }

    const buffer = aExcel(
      {
        titulo: "Lo que se enviaría — recordatorios de vacunas y desparasitaciones",
        subtitulo:
          `Al ${vp.hoy} · ${vp.resumen.mensajes} mensaje(s) a enviar, ` +
          `${vp.resumen.dosis} dosis, ${vp.resumen.pospuestos} pospuesto(s) por el tope` +
          (vp.tope.activo
            ? ` de un mensaje cada ${vp.tope.diasEntreMensajes} día(s)`
            : " (el tope está apagado)") +
          ` · hasta ${vp.duenosPorDia} cliente(s) por día`,
        columnas: [
          { clave: "suerte", titulo: "Qué le pasa" },
          { clave: "tanda", titulo: "Tanda" },
          { clave: "cliente", titulo: "Cliente" },
          { clave: "mascota", titulo: "Mascota" },
          { clave: "que", titulo: "Qué le toca" },
          { clave: "fecha", titulo: "Fecha", tipo: "fecha" },
          { clave: "estadoDosis", titulo: "Estado" },
          { clave: "canal", titulo: "Canal" },
          { clave: "destino", titulo: "A dónde" },
          { clave: "porQue", titulo: "Detalle" },
        ],
        filas,
      },
      { marca, usuario, zonaHoraria }
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo("lo-que-se-enviaria", "xlsx")}"`
    );
    res.send(buffer);
  } catch (err) {
    fallo(res, err, "GET /vista-previa.xlsx");
  }
});

// EL MENSAJE DE UN CLIENTE, con sus variables puestas. Es la segunda
// mitad de la vista previa: la tabla dice a quién y la pantalla de al
// lado muestra QUÉ le va a llegar.
enviosRouter.get(
  "/vista-previa/:propietarioId/mensaje",
  exigirPermiso("cliente.ver"),
  async (req, res) => {
    try {
      const hoy = typeof req.query.hoy === "string" && req.query.hoy.trim() !== ""
        ? req.query.hoy.trim()
        : undefined;
      const m = await mensajeDeEjemplo(
        req.db!,
        req.auth!.tenantId!,
        req.params.propietarioId,
        { hoy }
      );
      if (!m) {
        res.status(404).json({
          error: "Ese cliente no está en la cola de hoy, así que no hay mensaje que mostrar.",
        });
        return;
      }
      res.json({ ...m, enlaceDeBajaDeMuestra: ENLACE_DE_BAJA_DE_MUESTRA });
    } catch (err) {
      fallo(res, err, "GET /vista-previa/:propietarioId/mensaje");
    }
  }
);

// EL ENVÍO DE PRUEBA. Pide `clinica.configurar` y no `cliente.ver`: los
// dos anteriores MUESTRAN, éste MANDA un correo de verdad. Ver el
// comentario de `enviarPruebaDelResumen` para los únicos dos destinos
// que acepta.
enviosRouter.post(
  "/vista-previa/:propietarioId/prueba",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const a = typeof req.body?.a === "string" ? req.body.a : "";
      if (a.trim() === "") {
        res.status(400).json({ error: "Falta a qué dirección mandar la prueba." });
        return;
      }
      const hoy = typeof req.body?.hoy === "string" && req.body.hoy.trim() !== ""
        ? req.body.hoy.trim()
        : undefined;
      const r = await enviarPruebaDelResumen(req.db!, req.auth!.tenantId!, {
        propietarioId: req.params.propietarioId,
        a,
        hoy,
      });
      // UN RECHAZO NO ES UN ERROR DEL SERVIDOR: la dirección no
      // permitida, o el cliente que ya no está en la cola, son
      // respuestas con motivo, y la pantalla las muestra tal cual.
      res.status(r.enviado ? 200 : 400).json(r);
    } catch (err) {
      fallo(res, err, "POST /vista-previa/:propietarioId/prueba");
    }
  }
);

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
