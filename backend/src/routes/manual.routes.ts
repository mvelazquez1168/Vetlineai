import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { soloPersonalDeLaClinica } from "../permisos";
import { manualPublicado } from "../manual/manual";
import { capituloDeLaAyuda, capituloDeLaRuta } from "../manual/capitulos";

// ---------------------------------------------------------------------
// EL MANUAL DE USUARIO, SOLO PARA QUIEN ENTRÓ.
//
// SIN PERMISO, PERO CON SESIÓN. Cualquiera que trabaje en la clínica
// puede leer el manual entero: esconderle a la recepción el capítulo de
// finanzas no le quita el acceso a la pantalla —eso lo hacen los
// permisos—, solo le quita el saber para qué sirve.
//
// Lo que sí hace falta es haber entrado. Sin sesión esto contesta 401 y
// la dirección copiada y pegada en otra pestaña no abre nada, que es la
// prueba del pedido.
//
// NO LLEVA `withTenantClient`: no toca la base. Abrir una transacción
// para mandar un archivo estático sería sostenerla trece megabytes de
// escritura al socket, y eso es exactamente lo que mantiene conexiones
// «idle in transaction» (ver el informe de septiembre).
// ---------------------------------------------------------------------

export const manualRouter = Router();
manualRouter.use(authenticate, soloPersonalDeLaClinica());

/**
 * El capítulo que corresponde a una pantalla o a una página de ayuda.
 *
 * Existe para que la interfaz NO adivine: el mapa vive en el backend,
 * en un solo lugar, y las dos pantallas que lo usan —el asesor y la
 * ayuda— preguntan lo mismo.
 */
manualRouter.get("/capitulo", (req, res) => {
  const capitulo =
    capituloDeLaRuta(typeof req.query.ruta === "string" ? req.query.ruta : null) ??
    capituloDeLaAyuda(typeof req.query.ayuda === "string" ? req.query.ayuda : null);
  res.json({ capitulo, publicado: manualPublicado() !== null });
});

manualRouter.get("/", (req, res) => {
  const m = manualPublicado();
  if (!m) {
    // 503 Y NO 404: el manual existe, lo que falta es que este
    // despliegue lo haya traído. Es un problema del servidor, y decirlo
    // así es lo que hace que alguien lo arregle en vez de buscar un
    // enlace roto.
    return res.status(503).json({
      error: "El manual no está publicado en este servidor todavía.",
    });
  }

  // CACHÉ POR VERSIÓN. El `ETag` es el hash del contenido: mientras no
  // se despliegue un manual nuevo, el navegador manda `If-None-Match` y
  // esto contesta 304 sin mover los trece megabytes.
  const etag = `"${m.version}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "private, no-cache");
  // Que no quede en una caché compartida: va con sesión.
  res.setHeader("Vary", "Authorization");
  if (req.headers["if-none-match"] === etag) return res.status(304).end();

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Length", String(m.bytes));
  // `inline` y no `attachment`: el manual se LEE en una pestaña, no se
  // baja a la carpeta de descargas.
  res.setHeader("Content-Disposition", 'inline; filename="manual-vetline-clinic.html"');
  res.send(m.html);
});
