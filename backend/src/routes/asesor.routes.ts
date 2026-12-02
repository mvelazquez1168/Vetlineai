import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { ContextoAsesor, ContextoPantalla, HerramientaNoPermitida } from "../asesor/herramientas";
import {
  catalogoDeHerramientas,
  explicacionesPara,
  guardarPreguntaDeLaClinica,
  interpretar,
  marcarFavorita,
  preguntas,
  preguntasDeLaPantalla,
  responderExplicacion,
  responderPantalla,
  responderPregunta,
  sinPregunta,
  valorar,
} from "../asesor/asesor";
import { AccionInvalida, autonomia, ejecutarAccion, guardarAutonomia } from "../asesor/acciones";
import { cancelarIniciativa, iniciativas, historiaParaEstimar } from "../asesor/iniciativas";
import { resumenDelDia } from "../asesor/resumenDia";

// ---------------------------------------------------------------------
// EL ASESOR DE GESTIÓN — rutas (prompt 16b).
//
// Detrás del módulo `finanzas` y del permiso `asesor.usar`. Lo que el
// asesor pueda contestar depende de los OTROS permisos de la persona:
// el catálogo de preguntas se filtra y cada herramienta chequea el suyo.
// Por eso acá no hay más que `asesor.usar`: poner la rentabilidad en la
// puerta dejaría a recepción sin poder preguntar nada, y hay preguntas
// que recepción tiene que poder hacer.
// ---------------------------------------------------------------------

export const asesorRouter = Router();
asesorRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
asesorRouter.use(requiereModulo("finanzas"));
asesorRouter.use(exigirPermiso("asesor.usar"));

/**
 * EL CONTEXTO DE PANTALLA LLEGA POR EL CUERPO, no por la query (§1).
 *
 * El defecto que esto cierra, encontrado relevando el panel el
 * 2026-12-01: `ctxDe` leía la entidad de `req.query` y
 * `POST /asesor/preguntar` manda un CUERPO. Así que `ctx.entidad` era
 * siempre nulo, `parametrosDeHerramienta` tenía listas tres ramas que no
 * se activaban nunca y las columnas `entidad`/`entidad_id` de la
 * conversación se escribían siempre vacías.
 *
 * Se siguen leyendo los de la query para los GET, que es donde el
 * cuerpo no existe.
 */
function ctxDe(req: {
  auth?: { tenantId?: string | null; userId: string; permisos?: Set<string>; zonaHoraria?: string | null };
  query: Record<string, unknown>;
  body?: Record<string, unknown>;
}): ContextoAsesor {
  const entidadTipo = req.query.entidad as string | undefined;
  const entidadId = req.query.entidadId as string | undefined;
  const p = (req.body?.pantalla ?? null) as ContextoPantalla | null;
  const texto = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
  const pantalla: ContextoPantalla | null = p
    ? {
        ruta: texto(p.ruta),
        pestana: texto(p.pestana),
        pestanaClave: texto(p.pestanaClave),
        seccion: texto(p.seccion),
        desde: texto(p.desde),
        hasta: texto(p.hasta),
        entidad:
          p.entidad && texto(p.entidad.tipo) && texto(p.entidad.id)
            ? { tipo: p.entidad.tipo, id: p.entidad.id }
            : null,
      }
    : null;
  return {
    tenantId: req.auth!.tenantId!,
    personaId: req.auth!.userId,
    permisos: req.auth!.permisos ?? new Set<string>(),
    zonaHoraria: req.auth!.zonaHoraria,
    entidad: entidadTipo && entidadId ? { tipo: entidadTipo, id: entidadId } : null,
    pantalla,
  };
}

function fallo(res: Response, err: unknown, donde: string) {
  if (err instanceof HerramientaNoPermitida) {
    return res.status(403).json({ error: err.message, permisoFaltante: err.permiso });
  }
  if (err instanceof AccionInvalida) {
    return res.status(409).json({ error: err.message });
  }
  const e = err as { message?: string };
  if (e.message?.includes("no está en el catálogo") || e.message?.includes("no existe")) {
    return res.status(404).json({ error: e.message });
  }
  console.error(donde, err);
  res.status(500).json({ error: "Error inesperado en el asesor." });
}

// --- El catálogo de preguntas ----------------------------------------

asesorRouter.get("/preguntas", async (req, res) => {
  try {
    res.json({
      preguntas: await preguntas(req.db!, ctxDe(req), {
        categoria: (req.query.categoria as string) || undefined,
        contexto: (req.query.contexto as string) || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /asesor/preguntas");
  }
});

/**
 * LAS 3 O 4 PREGUNTAS DE ESTA PANTALLA (§7.2).
 *
 * Existe aparte de `/preguntas` porque la regla de «cuáles son las de
 * esta pantalla» vive en el backend y no en el panel: antes el panel
 * filtraba con `startsWith` y en `/finanzas/gestion` eso daba SIETE.
 */
asesorRouter.get("/preguntas-de-pantalla", async (req, res) => {
  try {
    const ruta = String(req.query.ruta ?? "");
    if (!ruta.startsWith("/")) return res.status(400).json({ error: "Falta la ruta." });
    res.json({
      preguntas: await preguntasDeLaPantalla(req.db!, ctxDe(req), ruta),
      explicaciones: explicacionesPara(ctxDe(req), ruta),
    });
  } catch (err) {
    fallo(res, err, "GET /asesor/preguntas-de-pantalla");
  }
});

/** El catálogo de explicaciones, para los íconos «¿Qué significa?» (§3). */
asesorRouter.get("/explicaciones", async (req, res) => {
  try {
    res.json({ explicaciones: explicacionesPara(ctxDe(req), (req.query.ruta as string) || null) });
  } catch (err) {
    fallo(res, err, "GET /asesor/explicaciones");
  }
});

/**
 * «Explícame esta pantalla» (urgente del 2026-12-01).
 *
 * Recorre las secciones de la pestaña activa. Existe aparte de
 * `/explicar` porque la pregunta es otra: no «qué es esto» sino «qué hay
 * acá», y la respuesta es una lista y no una sección.
 */
asesorRouter.post("/explicar-pantalla", async (req, res) => {
  try {
    const ctx = ctxDe(req);
    const ruta = String(req.body?.ruta ?? ctx.pantalla?.ruta ?? "");
    if (!ruta.startsWith("/")) return res.status(400).json({ error: "Falta la ruta." });
    res.json(
      await responderPantalla(req.db!, ctx, {
        ruta,
        pestana: req.body?.pestanaClave ?? ctx.pantalla?.pestanaClave ?? null,
        titulo: req.body?.titulo ?? ctx.pantalla?.pestana ?? null,
        conversacionId: req.body?.conversacionId ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/explicar-pantalla");
  }
});

/**
 * «¿Qué significa esto?» (§2 y §3).
 *
 * No pide confirmación como el texto libre: en una explicación no hay
 * nada que confirmar.
 */
asesorRouter.post("/explicar", async (req, res) => {
  try {
    res.json(
      await responderExplicacion(
        req.db!,
        ctxDe(req),
        String(req.body?.clave ?? ""),
        req.body?.conversacionId ?? null
      )
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/explicar");
  }
});

asesorRouter.get("/herramientas", async (req, res) => {
  try {
    res.json({ herramientas: catalogoDeHerramientas(ctxDe(req).permisos) });
  } catch (err) {
    fallo(res, err, "GET /asesor/herramientas");
  }
});

// --- Preguntar --------------------------------------------------------

asesorRouter.post("/preguntar", async (req, res) => {
  try {
    res.json(
      await responderPregunta(req.db!, ctxDe(req), {
        preguntaId: req.body?.preguntaId ?? null,
        codigo: req.body?.codigo ?? null,
        parametros: req.body?.parametros ?? {},
        conversacionId: req.body?.conversacionId ?? null,
        ruta: req.body?.ruta ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/preguntar");
  }
});

/**
 * Texto libre: devuelve LO QUE ENTENDIÓ, no la respuesta.
 *
 * La §7 pide que el asesor «muestre cuál entendió y sus parámetros antes
 * de ejecutar». La pantalla muestra eso y, si la persona confirma, llama
 * a `/preguntar` con el código.
 */
asesorRouter.post("/interpretar", async (req, res) => {
  try {
    const texto = String(req.body?.texto ?? "").trim();
    if (texto.length < 4) return res.status(400).json({ error: "Escriba la pregunta." });
    const r = await interpretar(req.db!, ctxDe(req), texto, req.body?.ruta ?? null);
    // SE REGISTRA LO QUE NO SE PUDO CONTESTAR, Y ESO YA NO ES «SIN
    // CÓDIGO». Una explicación y un concepto se contestan sin ninguna
    // pregunta del catálogo detrás: con la condición vieja —`codigo ===
    // null`— se habrían registrado como preguntas no cubiertas y la
    // lista de «lo que falta agregar» se habría llenado de preguntas
    // que el asesor sí contesta.
    if (r.tipo === "ninguna") {
      // Es la lista de preguntas que falta agregar al catálogo.
      const conv = await req.db!.query<{ id: string }>(
        `INSERT INTO agente_conversaciones (tenant_id, persona_id, titulo, ruta)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [req.auth!.tenantId!, req.auth!.userId, texto.slice(0, 160), req.body?.ruta ?? null]
      );
      await req.db!.query(
        `INSERT INTO agente_mensajes (tenant_id, conversacion_id, rol, texto, respondio, motivo)
         VALUES ($1,$2,'usuario',$3,false,'sin_pregunta')`,
        [req.auth!.tenantId!, conv.rows[0].id, texto]
      );
    }
    res.json(r);
  } catch (err) {
    fallo(res, err, "POST /asesor/interpretar");
  }
});

asesorRouter.post("/valorar", async (req, res) => {
  try {
    const v = Number(req.body?.valoracion);
    if (v !== 1 && v !== -1) return res.status(400).json({ error: "La valoración es 1 o −1." });
    await valorar(req.db!, req.auth!.tenantId!, String(req.body?.mensajeId), v as 1 | -1);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /asesor/valorar");
  }
});

asesorRouter.get("/sin-pregunta", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.json({ preguntas: await sinPregunta(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /asesor/sin-pregunta");
  }
});

asesorRouter.post("/favorita", async (req, res) => {
  try {
    await marcarFavorita(
      req.db!,
      ctxDe(req),
      String(req.body?.preguntaId),
      Boolean(req.body?.favorita)
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /asesor/favorita");
  }
});

asesorRouter.post("/preguntas-propias", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.status(201).json(
      await guardarPreguntaDeLaClinica(req.db!, ctxDe(req), {
        codigoBase: String(req.body?.codigoBase ?? ""),
        texto: String(req.body?.texto ?? ""),
        parametros: req.body?.parametros ?? {},
      })
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/preguntas-propias");
  }
});

// --- Las conversaciones ----------------------------------------------

asesorRouter.get("/conversaciones", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT c.id, c.titulo, c.ruta, c.creado_en::text,
              (SELECT count(*) FROM agente_mensajes m WHERE m.conversacion_id = c.id)::int AS mensajes
         FROM agente_conversaciones c
        WHERE c.tenant_id = $1 AND c.persona_id = $2
        ORDER BY c.creado_en DESC LIMIT 30`,
      [req.auth!.tenantId!, req.auth!.userId]
    );
    res.json({ conversaciones: r.rows });
  } catch (err) {
    fallo(res, err, "GET /asesor/conversaciones");
  }
});

asesorRouter.get("/conversaciones/:id", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT m.id, m.rol, m.texto, m.respondio, m.motivo, m.valoracion, m.creado_en::text,
              p.texto AS pregunta
         FROM agente_mensajes m
         LEFT JOIN agente_preguntas p ON p.id = m.pregunta_id
        WHERE m.conversacion_id = $1 AND m.tenant_id = $2
        ORDER BY m.creado_en`,
      [req.params.id, req.auth!.tenantId!]
    );
    const llamadas = await req.db!.query(
      `SELECT l.mensaje_id, l.herramienta, l.parametros, l.filas, l.ms, l.error
         FROM agente_llamadas l
         JOIN agente_mensajes m ON m.id = l.mensaje_id
        WHERE m.conversacion_id = $1 AND l.tenant_id = $2
        ORDER BY l.creado_en`,
      [req.params.id, req.auth!.tenantId!]
    );
    res.json({ mensajes: r.rows, llamadas: llamadas.rows });
  } catch (err) {
    fallo(res, err, "GET /asesor/conversaciones/:id");
  }
});

// --- Las acciones y la autonomía -------------------------------------

asesorRouter.get("/autonomia", async (req, res) => {
  try {
    res.json({ autonomia: await autonomia(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /asesor/autonomia");
  }
});

asesorRouter.post("/autonomia", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const accion = String(req.body?.accion ?? "");
    const nivel = String(req.body?.nivel ?? "");
    if (!["informa", "sugiere", "confirma", "solo"].includes(nivel)) {
      return res.status(400).json({ error: "Ese nivel de autonomía no existe." });
    }
    await guardarAutonomia(req.db!, ctxDe(req), accion, nivel);
    res.json({ autonomia: await autonomia(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "POST /asesor/autonomia");
  }
});

asesorRouter.post("/accion", exigirPermiso("asesor.ejecutar"), async (req, res) => {
  try {
    res.json(
      await ejecutarAccion(req.db!, ctxDe(req), {
        accion: req.body?.accion,
        confirmado: Boolean(req.body?.confirmado),
        mensajeId: req.body?.mensajeId ?? null,
        diagnostico: req.body?.diagnostico ?? null,
        titulo: String(req.body?.titulo ?? "Acción del asesor"),
        lista: Array.isArray(req.body?.lista) ? req.body.lista : [],
        cuerpo: req.body?.cuerpo,
        asunto: req.body?.asunto ?? null,
        canal: req.body?.canal,
        proveedorId: req.body?.proveedorId ?? null,
        bodegaId: req.body?.bodegaId ?? null,
        responsableId: req.body?.responsableId ?? null,
        metrica: req.body?.metrica ?? null,
        horizonteDias: req.body?.horizonteDias ?? 30,
        // «Crear otra de todos modos»: la respuesta a la pregunta que
        // devuelve `requiereConfirmacion`.
        forzar: Boolean(req.body?.forzar),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/accion");
  }
});

// --- Las iniciativas --------------------------------------------------

asesorRouter.get("/iniciativas", exigirPermiso("iniciativas.ver"), async (req, res) => {
  try {
    res.json({
      iniciativas: await iniciativas(req.db!, req.auth!.tenantId!, {
        estado: (req.query.estado as string) || undefined,
      }),
      historia: await historiaParaEstimar(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "GET /asesor/iniciativas");
  }
});

asesorRouter.post(
  "/iniciativas/:id/cancelar",
  exigirPermiso("iniciativas.ver"),
  async (req, res) => {
    try {
      await cancelarIniciativa(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        String(req.body?.motivo ?? "sin motivo")
      );
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /asesor/iniciativas/:id/cancelar");
    }
  }
);

// --- El resumen de la mañana -----------------------------------------

asesorRouter.get("/resumen", async (req, res) => {
  try {
    res.json(
      await resumenDelDia(req.db!, req.auth!.tenantId!, {
        zonaHoraria: req.auth!.zonaHoraria,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /asesor/resumen");
  }
});

asesorRouter.post("/resumen/regenerar", async (req, res) => {
  try {
    res.json(
      await resumenDelDia(req.db!, req.auth!.tenantId!, {
        zonaHoraria: req.auth!.zonaHoraria,
        personaId: req.auth!.userId,
        regenerar: true,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /asesor/resumen/regenerar");
  }
});
