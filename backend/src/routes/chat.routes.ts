import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import {
  ChatInvalido,
  abrirDirecta,
  cambiarParticipantes,
  canalDeLaClinica,
  conversacionesDe,
  crearGrupo,
  detalleDeConversacion,
  noLeidosDe,
  personasParaChat,
  silenciar,
} from "../chat/conversaciones";
import {
  ContextoTipo,
  editar,
  eliminar,
  enviar,
  guardarRapido,
  marcarLeida,
  contextoParaEnviar,
  mensajesDe,
  rapidosDe,
} from "../chat/mensajes";
import { avisarAlMedicoDeLaAtencion } from "../chat/avisos";

// ---------------------------------------------------------------------
// EL CHAT INTERNO — prompt 18.
//
// PORTADO de `routes/mensajeria.ts` de NutriSmart: Fastify → Express, y
// `pool` + `resolverAlcance` → `req.db` con el tenant y la persona que ya
// resolvió el middleware de Vetline.
//
// SIN PERMISO PROPIO, y es la decisión del prompt: coordinarse es de todo
// el personal de la clínica. La guarda es `soloPersonalDeLaClinica()`, la
// misma de los demás routers, y la autorización fina la da la
// PARTICIPACIÓN —ver `chat/conversaciones.ts`—: un administrador no entra
// a un hilo ajeno por ser administrador.
//
// NO LLEVA `requiereModulo`. El chat no es un módulo contratable: es
// infraestructura de la clínica, como la campana. Una clínica que solo
// tiene Vetline Ai también necesita que la recepción le avise al médico
// que llegó el paciente.
// ---------------------------------------------------------------------

export const chatRouter = Router();

chatRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());

function fallo(res: Response, err: unknown, contexto: string) {
  if (err instanceof ChatInvalido) {
    // 404 y no 403 para «no es tuya»: un 403 confirmaría que existe.
    const noEncontrada = err.message.includes("No se encontró");
    return res.status(noEncontrada ? 404 : 400).json({ error: err.message });
  }
  console.error(`[chat] ${contexto}`, err);
  res.status(500).json({ error: "No se pudo completar la operación del chat." });
}

// --- La bandeja -------------------------------------------------------

chatRouter.get("/conversaciones", async (req, res) => {
  try {
    res.json({
      conversaciones: await conversacionesDe(req.db!, req.auth!.tenantId!, req.auth!.userId),
    });
  } catch (err) {
    fallo(res, err, "GET /conversaciones");
  }
});

chatRouter.get("/no-leidos", async (req, res) => {
  try {
    res.json(await noLeidosDe(req.db!, req.auth!.tenantId!, req.auth!.userId));
  } catch (err) {
    fallo(res, err, "GET /no-leidos");
  }
});

chatRouter.get("/personas", async (req, res) => {
  try {
    res.json({
      personas: await personasParaChat(req.db!, req.auth!.tenantId!, req.auth!.userId),
    });
  } catch (err) {
    fallo(res, err, "GET /personas");
  }
});

chatRouter.get("/rapidos", async (req, res) => {
  try {
    res.json({ rapidos: await rapidosDe(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /rápidos");
  }
});

chatRouter.post("/rapidos", exigirPermiso("chat.rapidos_editar"), async (req, res) => {
  try {
    await guardarRapido(req.db!, req.auth!.tenantId!, {
      id: req.body?.id ?? null,
      texto: String(req.body?.texto ?? ""),
      activo: req.body?.activo,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /rápidos");
  }
});

// --- Abrir una conversación -------------------------------------------

chatRouter.post("/directas", async (req, res) => {
  try {
    const id = await abrirDirecta(
      req.db!,
      req.auth!.tenantId!,
      req.auth!.userId,
      String(req.body?.personaId ?? "")
    );
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "POST /directas");
  }
});

chatRouter.post("/grupos", async (req, res) => {
  try {
    const id = await crearGrupo(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      nombre: String(req.body?.nombre ?? ""),
      participantes: Array.isArray(req.body?.participantes) ? req.body.participantes : [],
    });
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "POST /grupos");
  }
});

chatRouter.post("/canal", async (req, res) => {
  try {
    res.json({ id: await canalDeLaClinica(req.db!, req.auth!.tenantId!, req.auth!.userId) });
  } catch (err) {
    fallo(res, err, "POST /canal");
  }
});

chatRouter.patch("/conversaciones/:id/participantes", async (req, res) => {
  try {
    res.json(
      await cambiarParticipantes(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        conversacionId: req.params.id,
        agregar: Array.isArray(req.body?.agregar) ? req.body.agregar : [],
        quitar: Array.isArray(req.body?.quitar) ? req.body.quitar : [],
      })
    );
  } catch (err) {
    fallo(res, err, "PATCH /participantes");
  }
});

chatRouter.patch("/conversaciones/:id/silenciar", async (req, res) => {
  try {
    await silenciar(
      req.db!,
      req.auth!.tenantId!,
      req.auth!.userId,
      req.params.id,
      Boolean(req.body?.silenciada)
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PATCH /silenciar");
  }
});

chatRouter.get("/conversaciones/:id", async (req, res) => {
  try {
    const d = await detalleDeConversacion(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId
    );
    if (!d) return res.status(404).json({ error: "No se encontró la conversación." });
    res.json(d);
  } catch (err) {
    fallo(res, err, "GET /conversaciones/:id");
  }
});

// --- El contexto de «enviar mensaje sobre esto» ------------------------

chatRouter.get("/contexto", async (req, res) => {
  try {
    const tipo = String(req.query.tipo ?? "") as ContextoTipo;
    const id = String(req.query.id ?? "");
    if (!["paciente", "atencion", "cita", "cuenta"].includes(tipo) || id === "") {
      return res.status(400).json({ error: "Falta el tipo o el identificador del contexto." });
    }
    res.json(
      await contextoParaEnviar(
        req.db!,
        req.auth!.tenantId!,
        tipo,
        id,
        req.auth!.permisos ?? new Set<string>(),
        req.auth!.userId
      )
    );
  } catch (err) {
    fallo(res, err, "GET /chat/contexto");
  }
});

// --- El hilo ----------------------------------------------------------

chatRouter.get("/conversaciones/:id/mensajes", async (req, res) => {
  try {
    res.json({
      mensajes: await mensajesDe(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.auth!.userId,
        req.auth!.permisos ?? new Set<string>(),
        // LA MARCA DEL SONDEO VIAJA COMO TEXTO y se pasa tal cual: ver el
        // encabezado de `chat/mensajes.ts`, punto 2.
        typeof req.query.desde === "string" ? req.query.desde : null
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /mensajes");
  }
});

chatRouter.post("/conversaciones/:id/mensajes", async (req, res) => {
  try {
    const contextoTipo = req.body?.contextoTipo as ContextoTipo | undefined;
    res.status(201).json(
      await enviar(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        conversacionId: req.params.id,
        contenido: String(req.body?.contenido ?? ""),
        contextoTipo: contextoTipo ?? null,
        contextoId: req.body?.contextoId ?? null,
        menciones: Array.isArray(req.body?.menciones) ? req.body.menciones : [],
        archivoId: req.body?.archivoId ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /mensajes");
  }
});

chatRouter.patch("/conversaciones/:id/leer", async (req, res) => {
  try {
    await marcarLeida(req.db!, req.auth!.tenantId!, req.params.id, req.auth!.userId);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PATCH /leer");
  }
});

chatRouter.patch("/mensajes/:id", async (req, res) => {
  try {
    await editar(
      req.db!,
      req.auth!.tenantId!,
      req.auth!.userId,
      req.params.id,
      String(req.body?.contenido ?? "")
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PATCH /mensajes/:id");
  }
});

chatRouter.delete("/mensajes/:id", async (req, res) => {
  try {
    await eliminar(req.db!, req.auth!.tenantId!, req.auth!.userId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "DELETE /mensajes/:id");
  }
});

// --- «Avisar al médico» (§4) ------------------------------------------

chatRouter.post("/avisar-al-medico", async (req, res) => {
  try {
    res.status(201).json(
      await avisarAlMedicoDeLaAtencion(
        req.db!,
        req.auth!.tenantId!,
        req.auth!.userId,
        String(req.body?.atencionId ?? ""),
        req.body?.texto ?? null
      )
    );
  } catch (err) {
    fallo(res, err, "POST /avisar-al-médico");
  }
});
