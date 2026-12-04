import { Router } from "express";
import crypto from "crypto";
import multer from "multer";
import QRCode from "qrcode";
import { almacenamientoPrivado } from "../almacenamiento";
import { contentTypePorClave } from "../almacenamiento/contentType";
import { autenticarCliente, soloCliente } from "../appCliente/autenticarCliente";
import {
  CAMPOS_DE_LA_MASCOTA,
  fichaDeMascota,
  inicio,
  mascotaEsDelCliente,
} from "../appCliente/datos";
import { carneEnPdf, emitirOReusarCarne, nombreDeArchivo } from "../appCliente/carne";
import { aceptar, estadoDeAceptacion } from "../appCliente/terminos";
import { cerrarSesion } from "../appCliente/sesion";
import { marcaDeLaClinica } from "../pdf/marcaPdf";

// ---------------------------------------------------------------------
// LA API DE LA APP DEL CLIENTE, CON SESIÓN.
//
// Todo pasa por `autenticarCliente`, que además de resolver la sesión
// comprueba que el módulo `app_cliente` esté encendido y pone
// `app.tenant_id` **y** `app.propietario_id` en la transacción.
//
// NINGÚN HANDLER DE ACÁ LEE `req.auth`, y ninguno de los sesenta routers
// de la clínica lee `req.cliente`. Son dos mundos sin puente — ver el
// encabezado de `appCliente/autenticarCliente.ts`.
//
// `/mi` en el camino, y no el id del cliente: el cliente de la sesión es
// el único cliente que estas rutas pueden leer, así que ponerlo en la
// URL solo serviría para invitar a cambiarlo.
// ---------------------------------------------------------------------

export const appClienteDatosRouter = Router();

appClienteDatosRouter.use(autenticarCliente, soloCliente);

// 5 MB, el tope del punto 5 del prompt. `multer` corta el flujo al
// llegar, no bufferiza de más.
const TOPE_FOTO_BYTES = 5 * 1024 * 1024;
const subirFoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TOPE_FOTO_BYTES },
});

/** Los tres formatos que un teléfono produce. Lista cerrada. */
const TIPOS_DE_FOTO: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function ipDe(req: { ip?: string; headers: Record<string, unknown> }): string | null {
  const reenviada = req.headers["x-forwarded-for"];
  if (typeof reenviada === "string" && reenviada.trim() !== "") {
    return reenviada.split(",")[0].trim().slice(0, 64);
  }
  return (req.ip ?? "").slice(0, 64) || null;
}

// ---------------------------------------------------------------------
// INICIO (pantalla 3)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/inicio", async (req, res) => {
  try {
    const datos = await inicio(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId);
    res.json(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/inicio", err);
    res.status(500).json({ error: "No se pudo cargar su información." });
  }
});

// ---------------------------------------------------------------------
// TÉRMINOS (pantalla 2)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/terminos", async (req, res) => {
  try {
    res.json(
      await estadoDeAceptacion(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId)
    );
  } catch (err) {
    console.error("[app-cliente] GET /mi/terminos", err);
    res.status(500).json({ error: "No se pudieron cargar los términos." });
  }
});

appClienteDatosRouter.post("/terminos/aceptar", async (req, res) => {
  try {
    const terminosId = typeof req.body?.terminosId === "string" ? req.body.terminosId : "";
    if (!terminosId) return res.status(400).json({ error: "Falta indicar qué versión acepta." });
    const ok = await aceptar(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      terminosId,
      ipDe(req)
    );
    if (!ok) {
      return res.status(409).json({
        error: "Esa versión ya no es la vigente. Vuelva a cargar la pantalla.",
      });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/terminos/aceptar", err);
    res.status(500).json({ error: "No se pudo registrar su aceptación." });
  }
});

// ---------------------------------------------------------------------
// LA FICHA DE LA MASCOTA (pantalla 4)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id", async (req, res) => {
  try {
    const ficha = await fichaDeMascota(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id
    );
    // 404 TAMBIÉN CUANDO ES DE OTRO CLIENTE, con el mismo cuerpo: ver la
    // nota de `fichaDeMascota`. Cambiar el id en la URL no devuelve
    // nada ni dice nada.
    if (!ficha) return res.status(404).json({ error: "No encontramos esa mascota." });
    res.json({ mascota: ficha });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id", err);
    res.status(500).json({ error: "No se pudo cargar la mascota." });
  }
});

/**
 * El contrato de campos permitidos, servido para que el verificador lo
 * compruebe contra la respuesta real en vez de contra una lista escrita
 * a mano dos veces.
 *
 * NO es información sensible: son nombres de campos, los mismos que
 * cualquiera ve en la respuesta de su propia ficha. Y que viva en la API
 * es lo que permite que el verificador falle cuando alguien agregue un
 * campo sin agregarlo a la lista.
 */
appClienteDatosRouter.get("/campos-permitidos", (_req, res) => {
  res.json({ mascota: CAMPOS_DE_LA_MASCOTA });
});

// ---------------------------------------------------------------------
// LA FOTO
//
// Va al ámbito PRIVADO del almacenamiento y se sirve por este endpoint,
// nunca por URL directa: es la foto de la mascota de una persona, no un
// logo. El ámbito público existe para lo que un cliente de correo tiene
// que poder cargar sin sesión.
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/foto", async (req, res) => {
  try {
    const r = await req.db!.query<{ foto_clave: string | null }>(
      `SELECT foto_clave FROM pacientes WHERE id = $1 AND propietario_id = $2`,
      [req.params.id, req.cliente!.propietarioId]
    );
    const clave = r.rows[0]?.foto_clave;
    if (!clave) return res.status(404).end();
    const datos = await almacenamientoPrivado.leer(clave);
    res.setHeader("Content-Type", contentTypePorClave(clave));
    // PRIVADA, y el encabezado lo dice: sin esto, un proxy compartido
    // podría guardar la foto de una mascota y servirla a otro.
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/foto", err);
    res.status(404).end();
  }
});

appClienteDatosRouter.put("/mascotas/:id/foto", subirFoto.single("foto"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No llegó ninguna foto." });
    }
    const extension = TIPOS_DE_FOTO[req.file.mimetype];
    if (!extension) {
      return res.status(400).json({
        error: "La foto tiene que ser una imagen JPG, PNG o WEBP.",
      });
    }
    // EL TOPE, OTRA VEZ ACÁ. `multer` ya corta en 5 MB, y se vuelve a
    // comprobar porque el límite del cliente no es un límite: la app
    // recorta y reduce la imagen antes de subirla, y si ese código
    // cambia o alguien llama al endpoint a mano, el que tiene que
    // sostener la regla es el servidor.
    if (req.file.size > TOPE_FOTO_BYTES) {
      return res.status(400).json({
        error: `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB.`,
      });
    }

    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }

    const anterior = await req.db!.query<{ foto_clave: string | null }>(
      `SELECT foto_clave FROM pacientes WHERE id = $1`,
      [req.params.id]
    );

    const clave =
      `pacientes/${req.cliente!.tenantId}/${req.params.id}/` +
      `${crypto.randomUUID()}.${extension}`;
    await almacenamientoPrivado.guardar(clave, req.file.buffer, req.file.mimetype);

    await req.db!.query(
      `UPDATE pacientes SET foto_clave = $2, foto_actualizada_en = now() WHERE id = $1`,
      [req.params.id, clave]
    );

    // LA ANTERIOR SE BORRA. `documentos_conocimiento.archivo_ref` ya
    // enseñó que lo que queda colgado sin que nada se rompa es lo que se
    // acumula para siempre: 150 de 153 filas con una referencia sin
    // archivo detrás. Acá es al revés —archivo sin referencia— y el
    // resultado es el mismo: basura que nadie va a limpiar después.
    //
    // Best-effort: si el borrado falla, la foto nueva ya está guardada y
    // el cliente no tiene por qué enterarse de nuestro problema de
    // limpieza.
    const vieja = anterior.rows[0]?.foto_clave;
    if (vieja && vieja !== clave) {
      almacenamientoPrivado
        .eliminar(vieja)
        .catch((err) => console.error("[app-cliente] no se pudo borrar la foto anterior", err));
    }

    res.json({ ok: true });
  } catch (err) {
    // El error de tamaño de multer llega como una excepción con código.
    if ((err as { code?: string }).code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        error: `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB. Pruebe con otra.`,
      });
    }
    console.error("[app-cliente] PUT /mi/mascotas/:id/foto", err);
    res.status(500).json({ error: "No se pudo guardar la foto." });
  }
});

// ---------------------------------------------------------------------
// EL CARNÉ (pantalla 5)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/carne", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).json({ error: "No encontramos esa mascota." });
    res.json({
      emitidoEn: carne.contenido.emitidoEn,
      clinica: carne.contenido.clinica,
      paciente: carne.contenido.paciente,
      responsable: carne.contenido.responsable,
      dosis: carne.contenido.dosis,
      urlVerificacion: carne.urlVerificacion,
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne", err);
    res.status(500).json({ error: "No se pudo armar el carné." });
  }
});

// EL QR COMO IMAGEN, para la pantalla.
//
// Lo dibuja el servidor con `qrcode`, que ya está instalado y es el
// mismo que usan el PDF del carné y el del comprobante electrónico.
// Agregar una biblioteca de QR al frontend habría dejado dos
// generadores del mismo código de barras en el proyecto, y el día que
// uno cambie de versión el de la pantalla y el del papel van a ser
// distintos.
appClienteDatosRouter.get("/mascotas/:id/carne.png", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).end();
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).end();
    const png = await QRCode.toBuffer(carne.urlVerificacion, { margin: 0, width: 420 });
    res.setHeader("Content-Type", "image/png");
    // `private`: lleva un enlace que identifica a esta mascota. Una
    // caché compartida no debe guardarlo.
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(png);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne.png", err);
    res.status(500).end();
  }
});

appClienteDatosRouter.get("/mascotas/:id/carne.pdf", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).json({ error: "No encontramos esa mascota." });
    const marca = await marcaDeLaClinica(req.db!, req.cliente!.tenantId);
    const pdf = await carneEnPdf(carne.contenido, marca, carne.urlVerificacion);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo(carne.contenido)}"`
    );
    res.send(pdf);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne.pdf", err);
    res.status(500).json({ error: "No se pudo generar el PDF." });
  }
});

// ---------------------------------------------------------------------
// CERRAR SESIÓN
// ---------------------------------------------------------------------
appClienteDatosRouter.post("/salir", async (req, res) => {
  try {
    await cerrarSesion(req.db!, req.cliente!.sesionId);
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/salir", err);
    res.status(500).json({ error: "No se pudo cerrar la sesión." });
  }
});
