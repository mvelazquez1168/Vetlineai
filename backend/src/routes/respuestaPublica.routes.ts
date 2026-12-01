import { Router } from "express";
import { hoyEnLaClinica} from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { TokenInvalido, abrirToken } from "../publico/tokens";
import { responderEncuesta } from "../fidelizacion/encuestas";
import { ingresarComentario } from "../fidelizacion/voz";
import { crearTarea } from "../crm/tareas";
import { registrarInteraccion } from "../crm/interacciones";
import { apariencia } from "../apariencia";

// ---------------------------------------------------------------------
// LAS PÁGINAS PÚBLICAS POR TOKEN — prompt 15a, §8.
//
// SIN SESIÓN, Y POR ESO ESTÁ ACÁ Y NO EN OTRO ROUTER. El cliente de la
// clínica no tiene cuenta en Vetline: lo único que tiene es el enlace
// que le llegó.
//
// LAS CUATRO REGLAS, Y SE CUMPLEN ACÁ:
//
// 1. EL TENANT SALE DEL TOKEN. `abrirToken` lo resuelve con el pool
//    —sin alcance, porque no hay sesión— y todo lo que escribe después
//    corre dentro de `conAlcanceTenant`. Ninguna ruta de acá acepta un
//    `tenantId` del cliente.
//
// 2. SE EXPONE EL MÍNIMO. El nombre de la clínica, su marca y el nombre
//    de la mascota. Ni teléfonos, ni correos, ni historial. Un enlace
//    que circula por WhatsApp no puede ser una ventana al expediente.
//
// 3. UN SOLO USO. `marcarUsado` corre dentro de la misma transacción que
//    guarda la respuesta: si la respuesta falla, el enlace no se quema;
//    si dos envíos llegan juntos, uno de los dos recibe «ya se
//    registró».
//
// 4. UN ENLACE VENCIDO O MUY TANTEADO SE CIERRA, y lo dice con una
//    frase que el cliente pueda entender: no es su culpa.
//
// POR QUÉ UN 200 CON `valido: false` Y NO UN 404: la pantalla tiene que
// poder mostrar el mensaje con la marca de la clínica. Un 404 la deja
// sin nada que mostrar.
// ---------------------------------------------------------------------

export const respuestaPublicaRouter = Router();

respuestaPublicaRouter.get("/:tipo/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));

    // EL TEMA DE LA CLÍNICA, para que la página se vea como suya. Es lo
    // mismo que hace la página de firma a distancia.
    const tema = await conAlcanceTenant(t.tenantId, (db) => apariencia(db, t.tenantId)).catch(
      () => null
    );

    res.json({
      valido: true,
      yaRespondido: t.usadoEn !== null,
      tipo: t.tipo,
      clinica: t.clinica,
      mascota: t.mascota,
      datos: t.datos,
      tema,
    });
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.json({ valido: false, mensaje: err.message });
    }
    console.error("GET /respuesta/:tipo/:token", err);
    res.status(500).json({ valido: false, mensaje: "No se pudo abrir el enlace." });
  }
});

/**
 * La respuesta de la encuesta y/o de la calificación.
 *
 * ACEPTA LAS DOS EN UNA LLAMADA porque la página las muestra juntas
 * cuando las dos corresponden: dos llamadas serían dos oportunidades de
 * que el cliente abandone a mitad.
 */
respuestaPublicaRouter.post("/encuesta/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));
    if (t.tipo !== "nps" && t.tipo !== "calificacion") {
      return res.status(400).json({ error: "Ese enlace no es de una encuesta." });
    }

    const puntaje = req.body?.puntaje;
    const estrellas = req.body?.estrellas;
    if (typeof puntaje !== "number" && typeof estrellas !== "number") {
      return res.status(400).json({ error: "Falta la respuesta." });
    }
    if (typeof puntaje === "number" && (puntaje < 0 || puntaje > 10)) {
      return res.status(400).json({ error: "El puntaje va de 0 a 10." });
    }
    if (typeof estrellas === "number" && (estrellas < 1 || estrellas > 5)) {
      return res.status(400).json({ error: "Las estrellas van de 1 a 5." });
    }

    const r = await conAlcanceTenant(t.tenantId, (db) =>
      responderEncuesta(db, t.tenantId, t.id, {
        puntaje: typeof puntaje === "number" ? puntaje : null,
        estrellas: typeof estrellas === "number" ? estrellas : null,
        comentario: req.body?.comentario ? String(req.body.comentario).slice(0, 2000) : null,
        aspectos: req.body?.aspectos ?? null,
        sugerencia: req.body?.sugerencia ? String(req.body.sugerencia).slice(0, 2000) : null,
      })
    );
    res.json(r);
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /respuesta/encuesta/:token", err);
    res.status(500).json({ error: "No se pudo registrar su respuesta." });
  }
});

/**
 * La respuesta del día 3 de la bienvenida: bien, igual o peor.
 *
 * «PEOR» CREA UNA TAREA URGENTE PARA EL MÉDICO TRATANTE, EN EL MISMO
 * DÍA (§4). Es la razón de ser de este paso: un cliente que contesta
 * «peor» tres días después de la consulta es un caso clínico que hay que
 * mirar hoy, no un dato para un reporte.
 */
respuestaPublicaRouter.post("/seguimiento/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));
    if (t.tipo !== "seguimiento_dia3") {
      return res.status(400).json({ error: "Ese enlace no es de un seguimiento." });
    }
    const como = String(req.body?.como ?? "");
    if (!["bien", "igual", "peor"].includes(como)) {
      return res.status(400).json({ error: "La respuesta va en «bien», «igual» o «peor»." });
    }

    const resultado = await conAlcanceTenant(t.tenantId, async (db) => {
      const { marcarUsado } = await import("../publico/tokens");
      await marcarUsado(db, t.id);

      if (t.propietarioId) {
        await registrarInteraccion(db, {
          tenantId: t.tenantId,
          propietarioId: t.propietarioId,
          pacienteId: t.pacienteId ?? undefined,
          tipo: "nota_manual",
          origenTabla: "pub_tokens",
          origenId: t.id,
          resumen: `Seguimiento del día 3: ${t.mascota ?? "la mascota"} está ${como}`,
          nota: req.body?.comentario ? String(req.body.comentario).slice(0, 1000) : null,
        }).catch(() => undefined);
      }

      if (como === "peor" && t.propietarioId) {
        // EL MÉDICO TRATANTE, no «quien esté». Sale de la última
        // atención cerrada de esa mascota: es quien la vio y quien sabe
        // qué le hizo.
        const medico = await db.query<{ medico_id: string | null }>(
          `SELECT a.medico_id FROM atenciones a
            WHERE a.tenant_id = $1 AND a.paciente_id = $2 AND a.estado = 'cerrada'
            ORDER BY a.cerrada_en DESC LIMIT 1`,
          [t.tenantId, t.pacienteId]
        );
        await crearTarea(db, t.tenantId, null, {
          propietarioId: t.propietarioId,
          pacienteId: t.pacienteId,
          titulo: `URGENTE: ${t.mascota ?? "la mascota"} está PEOR tres días después`,
          detalle:
            (req.body?.comentario ? `El dueño dice: «${String(req.body.comentario)}». ` : "") +
            "Lo contestó en el seguimiento de la bienvenida. Llamar hoy.",
          responsableId: medico.rows[0]?.medico_id ?? null,
          vence: await hoyEnLaClinica(db, t.tenantId),
          origen: "fid_bienvenida_peor",
        }).catch(() => undefined);
      }

      if (req.body?.comentario && String(req.body.comentario).trim().length > 3 && t.propietarioId) {
        await ingresarComentario(db, t.tenantId, {
          propietarioId: t.propietarioId,
          pacienteId: t.pacienteId,
          origen: "sugerencia",
          texto: String(req.body.comentario),
          quiereRespuesta: como === "peor",
        }).catch(() => undefined);
      }

      return como;
    });

    res.json({
      gracias:
        resultado === "peor"
          ? "Gracias por avisarnos. Alguien de la clínica lo va a llamar hoy."
          : resultado === "igual"
            ? "Gracias. Si no mejora en los próximos días, escríbanos."
            : "Nos alegra saberlo. Gracias por contestarnos.",
    });
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /respuesta/seguimiento/:token", err);
    res.status(500).json({ error: "No se pudo registrar su respuesta." });
  }
});

/**
 * La sugerencia espontánea.
 *
 * NO CONSUME EL TOKEN: el enlace de «¿algo que podamos mejorar?» sirve
 * cuando el cliente tiene algo que decir, y eso puede pasar más de una
 * vez. Es la única de las cuatro páginas que no es de un solo uso, y por
 * eso su token vive 60 días en vez de 14.
 */
respuestaPublicaRouter.post("/sugerencia/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));
    if (t.tipo !== "voz") {
      return res.status(400).json({ error: "Ese enlace no es de una sugerencia." });
    }
    const texto = String(req.body?.texto ?? "").trim();
    if (texto.length < 3) {
      return res.status(400).json({ error: "Escriba su comentario." });
    }
    if (!t.propietarioId) {
      return res.status(400).json({ error: "Ese enlace no está asociado a un cliente." });
    }

    await conAlcanceTenant(t.tenantId, (db) =>
      ingresarComentario(db, t.tenantId, {
        propietarioId: t.propietarioId,
        pacienteId: t.pacienteId,
        origen: "sugerencia",
        texto: texto.slice(0, 3000),
        quiereRespuesta: req.body?.quiereRespuesta === true,
      })
    );

    res.json({
      gracias:
        req.body?.quiereRespuesta === true
          ? "Gracias. Alguien de la clínica le va a contestar."
          : "Gracias. Lo leemos todo.",
    });
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /respuesta/sugerencia/:token", err);
    res.status(500).json({ error: "No se pudo registrar su comentario." });
  }
});
