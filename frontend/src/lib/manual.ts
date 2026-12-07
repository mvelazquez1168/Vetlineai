import { apiFetch, apiFetchBlob } from "./api";
import { getStoredToken } from "../hooks/useAuth";

// ---------------------------------------------------------------------
// ABRIR EL MANUAL DE USUARIO
//
// El manual vive detrás de la sesión (`GET /api/manual`), así que no se
// puede poner en un `href` y listo: hay que pedirlo con el token y
// abrir lo que llega. Es el mismo camino que los PDF del expediente.
//
// ---------------------------------------------------------------------
// LA PESTAÑA SE ABRE PRIMERO, Y NO ES UN DETALLE
// ---------------------------------------------------------------------
//
// `window.open` después de un `await` llega fuera del gesto del clic y
// el navegador lo bloquea como ventana emergente. Por eso la pestaña se
// abre vacía EN EL MISMO CLIC y recién después se le pone la dirección
// del manual. Si la descarga falla, esa pestaña se cierra.
//
// Trece megabytes se descargan una sola vez: el backend manda un `ETag`
// con el hash del contenido, así que la segunda apertura es un 304.
// ---------------------------------------------------------------------

/** El capítulo que corresponde a una pantalla o a una página de ayuda. */
export async function capituloDelManual(donde: {
  ruta?: string | null;
  ayuda?: string | null;
}): Promise<string | null> {
  const q = new URLSearchParams();
  if (donde.ruta) q.set("ruta", donde.ruta);
  if (donde.ayuda) q.set("ayuda", donde.ayuda);
  try {
    const r = await apiFetch<{ capitulo: string | null; publicado: boolean }>(
      `/manual/capitulo?${q.toString()}`,
      { token: getStoredToken() }
    );
    return r.publicado ? r.capitulo : null;
  } catch {
    // Sin capítulo no se ofrece el botón. Un botón que a veces no lleva
    // a ningún lado se deja de usar entero.
    return null;
  }
}

/**
 * Abre el manual en una pestaña, en su capítulo si se le pasa uno.
 *
 * Devuelve el mensaje de error cuando no se pudo, para que quien llama
 * lo muestre donde corresponda.
 */
export async function abrirManual(capitulo?: string | null): Promise<string | null> {
  // SIN `noopener`, Y NO ES UN DESCUIDO. Con esa bandera `window.open`
  // **devuelve null** —ese es su punto: el que abre no puede tocar la
  // ventana nueva—, y acá hace falta tocarla para ponerle la dirección
  // del manual cuando termine de bajar. Con `noopener` el manual se
  // abría ENCIMA de la pantalla donde estaba la persona, porque el
  // camino de respaldo usa `window.location`. Se vio en la pasada del
  // navegador: después de abrirlo, la app ya no estaba.
  //
  // No hay riesgo que cubrir: la dirección es un `blob:` de este mismo
  // origen, armado acá, no una página de afuera.
  const pestana = window.open("", "_blank");
  try {
    const blob = await apiFetchBlob("/manual", { token: getStoredToken() });
    const url = URL.createObjectURL(blob);
    const destino = capitulo ? `${url}#${capitulo}` : url;
    if (pestana) pestana.location.href = destino;
    else window.location.href = destino;
    // El objeto se suelta tarde: revocarlo enseguida deja la pestaña en
    // blanco porque todavía no terminó de cargar los trece megabytes.
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return null;
  } catch (err) {
    pestana?.close();
    return err instanceof Error ? err.message : "No se pudo abrir el manual.";
  }
}
