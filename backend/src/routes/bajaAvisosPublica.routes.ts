import { Router } from "express";
import { conAlcanceTenant } from "../alcanceTenant";
import { apariencia } from "../apariencia";
import { TokenInvalido, abrirToken } from "../publico/tokens";
import { cambiarRecepcionDeAvisos, estadoDeAvisos } from "../recordatorios/bajaDeAvisos";

// ---------------------------------------------------------------------
// «DEJAR DE RECIBIR ESTOS AVISOS» — la página, sin sesión
//
// El cliente de la clínica no tiene cuenta en Vetline. Lo único que
// tiene es el enlace del pie del correo, y con eso tiene que alcanzarle.
//
// ---------------------------------------------------------------------
// LO QUE NO SE HACE ACÁ, Y ES LO MÁS IMPORTANTE
// ---------------------------------------------------------------------
//
// **NO SE DA DE BAJA CON EL GET.** La baja es un POST, con un botón que
// la persona aprieta.
//
// Parece una formalidad y no lo es: los clientes de correo y los
// antivirus corporativos **abren los enlaces de un correo por su cuenta**
// para comprobar que no son maliciosos. Un enlace que diera de baja al
// abrirlo daría de baja a media lista sin que nadie hiciera clic, y el
// síntoma sería «dejaron de llegar los recordatorios» sin ninguna pista
// de por qué.
//
// Es el mismo motivo por el que el enlace no es de un solo uso: ver
// `publico/tokens.ts`.
//
// ---------------------------------------------------------------------
// LO QUE SE EXPONE
// ---------------------------------------------------------------------
//
// El nombre de la clínica, su marca, el primer nombre del cliente y si
// hoy recibe avisos. Nada más: ni teléfono, ni correo, ni mascotas, ni
// historial. Un enlace que viaja por correo no puede ser una ventana al
// expediente.
// ---------------------------------------------------------------------

export const bajaAvisosPublicaRouter = Router();

bajaAvisosPublicaRouter.get("/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));
    if (t.tipo !== "baja_avisos") {
      return res.json({ valido: false, mensaje: "Este enlace no es válido." });
    }
    if (!t.propietarioId) {
      return res.json({ valido: false, mensaje: "Este enlace no es válido." });
    }

    const { estado, tema } = await conAlcanceTenant(t.tenantId, async (db) => ({
      estado: await estadoDeAvisos(db, t.propietarioId!),
      tema: await apariencia(db, t.tenantId).catch(() => null),
    }));

    res.json({
      valido: true,
      clinica: t.clinica,
      // SOLO EL PRIMER NOMBRE. El apellido completo en una página pública
      // le confirmaría a quien tenga el enlace de quién es.
      nombre: estado.nombreCliente ? estado.nombreCliente.trim().split(/\s+/)[0] : null,
      recibe: estado.recibe,
      tema,
    });
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.json({ valido: false, mensaje: err.message });
    }
    console.error("GET /baja-avisos/:token", err);
    res.status(500).json({ valido: false, mensaje: "No se pudo abrir el enlace." });
  }
});

/**
 * El cambio de verdad. `recibir: false` da de baja, `true` lo deshace.
 *
 * El token NO se marca usado: el mismo enlace tiene que servir para
 * volver atrás.
 */
bajaAvisosPublicaRouter.post("/:token", async (req, res) => {
  try {
    const t = await abrirToken(String(req.params.token));
    if (t.tipo !== "baja_avisos" || !t.propietarioId) {
      return res.status(400).json({ error: "Este enlace no es válido." });
    }
    const recibir = req.body?.recibir === true;

    await conAlcanceTenant(t.tenantId, (db) =>
      cambiarRecepcionDeAvisos(db, t.tenantId, t.propietarioId!, recibir)
    );

    res.json({
      recibe: recibir,
      mensaje: recibir
        ? "Listo: va a volver a recibir los avisos de sus mascotas."
        : "Listo: no le vamos a enviar más avisos automáticos. Los documentos que pida —su factura, su receta, un resultado— le siguen llegando.",
    });
  } catch (err) {
    if (err instanceof TokenInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /baja-avisos/:token", err);
    res.status(500).json({ error: "No se pudo registrar su decisión." });
  }
});
