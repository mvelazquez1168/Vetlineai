import { apiFetchFile } from "./api";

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
//
// ---------------------------------------------------------------------
// POR `apiFetchFile` Y NO POR `fetch` A SECAS
// ---------------------------------------------------------------------
//
// La primera versión usaba `fetch` con `getStoredToken()`, que lee el
// token de `localStorage` **tal como está**. Si el token de acceso está
// vencido —y vence seguido—, esa llamada devuelve 401 mientras todas
// las demás pantallas siguen funcionando, porque el resto de la
// aplicación pasa por `apiFetch`, que **renueva el token y reintenta**.
//
// Medido en la prueba de ida y vuelta del 8 de diciembre: un 401 sobre
// `/api/pacientes/:id/foto?v=…` con la sesión abierta y todo lo demás
// respondiendo 200.
//
// ---------------------------------------------------------------------
// LO QUE FALLÓ NO SE GUARDA EN LA CACHÉ
// ---------------------------------------------------------------------
//
// Y este era el defecto grave: la versión anterior guardaba **la
// promesa**, fallara o no. Un 401 pasajero dejaba esa URL marcada como
// «no hay foto» para toda la sesión. Es la explicación de «el
// encabezado sigue con el ícono genérico» aunque la foto esté guardada.
// ---------------------------------------------------------------------

const enMemoria = new Map<string, Promise<string | null>>();

async function traer(url: string): Promise<string> {
  // `apiFetchFile` ya le pone el prefijo de la API.
  const { blob } = await apiFetchFile(url.replace(/^\/api/, ""));
  return URL.createObjectURL(blob);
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

  const pedido = traer(url).catch(() => {
    // EL FALLO SE OLVIDA. Si quedara guardado, un 401 de un segundo
    // —un token que acababa de vencer— dejaría ese avatar con las
    // huellas para TODA la sesión, y recargar la pestaña sería el
    // único arreglo.
    enMemoria.delete(url);
    return null;
  });
  enMemoria.set(url, pedido);
  return pedido;
}

/**
 * Olvida la foto guardada para una URL.
 *
 * HACE FALTA AL CAMBIARLA DESDE LA CLÍNICA. La caché está indexada por
 * URL completa, y la URL trae el `?v=` del momento en que la foto
 * cambió: una foto nueva es una URL nueva y la caché no estorba.
 *
 * El problema es la URL VIEJA. Entre que se guarda la foto y que la
 * pantalla vuelve a pedir el paciente —con su URL nueva—, cualquier
 * componente que todavía tenga la vieja en las manos la resolvería con
 * la imagen anterior, desde memoria, sin pedir nada. Se ve como «guardé
 * la foto y no cambió».
 */
export function olvidarFoto(url: string | null | undefined): void {
  if (!url) return;
  enMemoria.delete(url);
}
