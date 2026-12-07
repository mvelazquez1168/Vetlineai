// =====================================================================
// EL HTML DE `/c/<slug>/` SALE CON EL NOMBRE DE LA CLÍNICA
// =====================================================================
//
// En un iPhone, el nombre que queda **debajo del ícono** al hacer
// «Agregar a inicio» sale de `apple-mobile-web-app-title`, y si no
// está, del `<title>`. Los dos decían **«Mi veterinaria»**, así que
// todas las clínicas quedaban con el mismo rótulo genérico en el
// teléfono del cliente.
//
// ---------------------------------------------------------------------
// POR QUÉ NO ALCANZA CON JAVASCRIPT
// ---------------------------------------------------------------------
//
// Es la misma lección que ya está escrita en `nginx.conf` para el
// manifiesto y el `apple-touch-icon`: **Safari lee el documento tal
// como llegó**, en el momento en que la persona toca «Agregar a
// inicio». `marca.tsx` corre después, y para entonces el atajo ya se
// creó con el nombre viejo.
//
// ---------------------------------------------------------------------
// CÓMO SE ARMA, Y POR QUÉ NO LO HACE NGINX
// ---------------------------------------------------------------------
//
// nginx ya reemplaza `__SLUG__` con un `sub_filter`, pero el nombre no
// está en la dirección: hay que ir a la base. nginx no puede, así que
// la página la arma el backend, que **pide el HTML construido al
// propio frontend** —el mismo archivo que nginx serviría— y le cambia
// las dos etiquetas.
//
// SE CACHEA POR CLÍNICA. El HTML no cambia salvo que se despliegue algo
// nuevo o la clínica se renombre, y pedirle el archivo al frontend en
// cada visita sería una llamada de red por carga. Diez minutos: lo
// suficiente para que un cambio de nombre se vea el mismo día sin que
// nadie reinicie nada.
// =====================================================================

/** Cuánto vive la página armada de una clínica. */
const VIVE_MS = 10 * 60 * 1000;

interface Guardada {
  html: string;
  hasta: number;
}

const cache = new Map<string, Guardada>();

/** Lo que el HTML no puede recibir sin escaparse. */
function escapar(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * De dónde se saca el HTML construido.
 *
 * En producción, del contenedor del frontend por la red de Docker. La
 * variable existe para no quemar el nombre del servicio: en el compose
 * de producción se llama `frontend`, y en otro entorno puede no.
 */
export function origenDelHtml(): string {
  return process.env.APP_CLIENTE_HTML_ORIGEN ?? "http://frontend";
}

/**
 * El HTML de la app del cliente para una clínica, con su nombre puesto.
 *
 * Devuelve `null` cuando no se pudo traer la plantilla: quien llama
 * debe dejar que nginx sirva el archivo como siempre. **Un nombre
 * bonito no vale una pantalla en blanco.**
 */
export async function paginaDeLaClinica(
  slug: string,
  nombre: string
): Promise<string | null> {
  const guardada = cache.get(slug);
  if (guardada && guardada.hasta > Date.now()) return guardada.html;

  let plantilla: string;
  try {
    const r = await fetch(`${origenDelHtml()}/app-cliente.html`, {
      headers: { "X-Pagina-De-La-Clinica": "1" },
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return null;
    plantilla = await r.text();
  } catch {
    return null;
  }

  const seguro = escapar(nombre);
  const html = plantilla
    // El slug, que nginx reemplaza cuando sirve el archivo él mismo:
    // viniendo por acá no pasó por ese filtro.
    .split("__SLUG__")
    .join(encodeURIComponent(slug))
    .replace(
      /<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/?>/,
      `<meta name="apple-mobile-web-app-title" content="${seguro}" />`
    )
    .replace(/<title>[^<]*<\/title>/, `<title>${seguro}</title>`)
    // El manifiesto de la plataforma, fuera: lo mismo que hace nginx.
    .replace('<link rel="manifest" href="/manifest.webmanifest">', "");

  cache.set(slug, { html, hasta: Date.now() + VIVE_MS });
  return html;
}

/** Para las pruebas y para cuando una clínica se renombra. */
export function olvidarPagina(slug?: string): void {
  if (slug) cache.delete(slug);
  else cache.clear();
}
