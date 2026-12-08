import { getStoredToken } from "../hooks/useAuth";

// ---------------------------------------------------------------------
// LAS FOTOS QUE PIDEN SESIÓN, EN UNA ETIQUETA <img>
// ---------------------------------------------------------------------
//
// La foto de un paciente vive en el almacenamiento privado y se sirve
// por `GET /api/pacientes/:id/foto`, que exige la sesión del personal.
// Pero una etiqueta `<img src="/api/…">` **no manda la cabecera
// Authorization**: el navegador pide la imagen sin token.
//
// Resultado medido el 8 de diciembre en producción, con la cuenta de la
// demostración: la foto que el dueño de Toby subió desde la app estaba
// guardada, la URL era correcta, y la respuesta era **401**. El avatar
// caía a su respaldo —las huellas— y desde la clínica parecía que la
// foto no existía.
//
// Acá se pide con `fetch`, que sí manda el token, y se convierte en una
// URL de objeto que la etiqueta puede usar. Es el mismo camino que usa
// la app del cliente.
//
// ---------------------------------------------------------------------
// LA CACHÉ ES NECESARIA, NO UNA OPTIMIZACIÓN
// ---------------------------------------------------------------------
//
// El listado de pacientes muestra cincuenta avatares y la agenda otros
// tantos; sin caché, cada vez que React vuelve a dibujar uno se pediría
// la imagen de nuevo. La clave es la URL completa —que ya trae el `?v=`
// del momento en que la foto cambió—, así que cambiar la foto invalida
// la entrada sola.
//
// Las URL de objeto NO se liberan. Es deliberado: liberar una que otro
// avatar todavía está usando deja un cuadro roto, y lo que se retiene
// son unas pocas decenas de miniaturas por sesión. Si algún día fueran
// miles, el límite va acá y no en cada pantalla.
// ---------------------------------------------------------------------

const enMemoria = new Map<string, Promise<string | null>>();

async function traer(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${getStoredToken() ?? ""}` },
    });
    if (!r.ok) return null;
    return URL.createObjectURL(await r.blob());
  } catch {
    return null;
  }
}

/**
 * La misma foto, pedida con la sesión. Devuelve una URL de objeto, o
 * `null` si no hay foto o no se pudo traer —que para quien mira la
 * pantalla es el mismo caso: se dibuja el respaldo—.
 */
export function fotoConSesion(url: string | null | undefined): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  // Una URL absoluta de otro origen (el logo público, por ejemplo) no
  // necesita token y no se toca.
  if (!url.startsWith("/")) return Promise.resolve(url);
  const guardada = enMemoria.get(url);
  if (guardada) return guardada;
  const pedido = traer(url);
  enMemoria.set(url, pedido);
  return pedido;
}
