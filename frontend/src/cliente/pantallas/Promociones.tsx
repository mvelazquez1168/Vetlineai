import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BannerDelCliente, apiCliente } from "../apiCliente";
import { AvisoDeError, AvisoInformativo, IconoFlecha, Pantalla } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 17 · PROMOCIONES — prompt 17.
//
// Y el CARRUSEL de Inicio, que es el mismo banner en otra forma: por
// eso `TarjetaDeBanner` vive acá y la importa `Inicio.tsx`. Dos
// componentes casi iguales serían dos lugares donde arreglar el día que
// cambie cómo se cuenta un clic.
//
// ---------------------------------------------------------------------
// LA VISTA SE CUENTA CUANDO SE VE DE VERDAD
// ---------------------------------------------------------------------
//
// El prompt lo pide con número: «al menos el 50 % en pantalla durante 1
// segundo o más». Eso no se puede saber desde el servidor y tampoco con
// un `useEffect` al montar —un banner que está abajo del todo se
// montaría igual sin que nadie lo haya visto—. Lo mide
// `IntersectionObserver` con `threshold: 0.5` y un reloj de un segundo
// que se cancela si el banner sale antes.
//
// El servidor además deduplica por sesión, así que ni un error de acá
// puede inflar el número.
// ---------------------------------------------------------------------

/** Cuánto tiene que estar a la vista para contar. */
const MS_PARA_CONTAR = 1000;

function useVistaReal(
  bannerId: string,
  ubicacion: "inicio" | "promociones",
  slug: string
): (el: HTMLElement | null) => void {
  const yaContada = useRef(false);
  const reloj = useRef<number | null>(null);
  const observador = useRef<IntersectionObserver | null>(null);

  return useCallback(
    (el: HTMLElement | null) => {
      observador.current?.disconnect();
      if (!el || yaContada.current) return;
      observador.current = new IntersectionObserver(
        (entradas) => {
          const visible = entradas[0]?.isIntersecting === true;
          if (visible && reloj.current === null) {
            reloj.current = window.setTimeout(() => {
              yaContada.current = true;
              void apiCliente
                .eventoDeBanner(slug, bannerId, "vista", ubicacion)
                .catch(() => undefined);
              observador.current?.disconnect();
            }, MS_PARA_CONTAR);
          } else if (!visible && reloj.current !== null) {
            window.clearTimeout(reloj.current);
            reloj.current = null;
          }
        },
        { threshold: 0.5 }
      );
      observador.current.observe(el);
    },
    [bannerId, ubicacion, slug]
  );
}

export function TarjetaDeBanner({
  b,
  ubicacion,
  compacta = false,
}: {
  b: BannerDelCliente;
  ubicacion: "inicio" | "promociones";
  /** La del carrusel es más baja y no muestra el botón de compartir. */
  compacta?: boolean;
}) {
  const marca = useMarca();
  const navegar = useNavigate();
  const refVista = useVistaReal(b.id, ubicacion, marca.slug);
  const [compartiendo, setCompartiendo] = useState(false);

  async function tocar() {
    void apiCliente.eventoDeBanner(marca.slug, b.id, "clic", ubicacion).catch(() => undefined);
    switch (b.destinoTipo) {
      case "contenido":
        navegar(`/c/${marca.slug}/promociones/${b.id}`);
        return;
      case "pdf":
        if (b.pdfUrl) {
          void apiCliente
            .eventoDeBanner(marca.slug, b.id, "contenido_abierto", ubicacion)
            .catch(() => undefined);
          // EL PDF SE ABRE CON EL TOKEN DE LA SESIÓN, así que no sirve
          // un `<a href>`: se baja y se abre el blob. Es el mismo
          // camino que los documentos de la fase 2.
          const d = await apiCliente.descargarPdfDeBanner(marca.slug, b.id, b.pdfUrl);
          if (d) window.open(d.url, "_blank", "noopener");
        }
        return;
      case "url":
        if (b.urlExterna) window.open(b.urlExterna, "_blank", "noopener");
        return;
      case "accion":
        if (b.accion === "reservar") {
          navegar(`/c/${marca.slug}/pedir-cita${b.accionRef ? `?servicio=${b.accionRef}` : ""}`);
        } else if (b.accion === "comparte_y_gana") {
          navegar(`/c/${marca.slug}/comparte-y-gana`);
        } else if (b.accion === "invitar") {
          // LA PANTALLA 18 YA EXISTE (fase 4). Hasta ahora esta acción
          // caía en «Comparte y gana», que es otro programa: el de
          // retos por compartir, no el de referidos.
          navegar(`/c/${marca.slug}/invitar`);
        } else if (b.accion === "paquete" && b.accionRef) {
          navegar(`/c/${marca.slug}/paquetes/${b.accionRef}`);
        }
        return;
    }
  }

  async function compartir() {
    setCompartiendo(true);
    try {
      const d = await apiCliente.enlaceParaCompartir(marca.slug, b.id);
      const texto = `${d.titulo}${d.texto ? ` — ${d.texto}` : ""}`;
      // EL MENÚ DEL TELÉFONO SI EXISTE. `navigator.share` es lo que el
      // diseño pide; en un navegador de escritorio no existe y se cae
      // a copiar el enlace, que es lo único honesto que se puede
      // ofrecer ahí.
      if (navigator.share) {
        await navigator.share({ title: d.titulo, text: texto, url: d.enlace });
      } else {
        await navigator.clipboard.writeText(`${texto}\n${d.enlace}`);
      }
      // EL EVENTO SE REGISTRA DESPUÉS DE COMPARTIR, no antes: si el
      // cliente abre el menú y lo cierra, no compartió nada, y el reto
      // del 17b premia por compartir.
      void apiCliente
        .eventoDeBanner(marca.slug, b.id, "compartido", ubicacion)
        .catch(() => undefined);
    } catch {
      /* canceló el menú de compartir: no es un error */
    } finally {
      setCompartiendo(false);
    }
  }

  const alto = compacta ? "h-[150px]" : "h-[170px]";

  return (
    <div ref={refVista} className="overflow-hidden rounded-[18px] bg-surface">
      <button
        type="button"
        onClick={() => void tocar()}
        className="block w-full text-left"
      >
        {/* LA BANDA, con la etiqueta y el título ENCIMA, como el
            recorrido de referencia (pantalla 17). Es la misma banda con
            o sin imagen: si hay foto va de fondo, y si no, el color de
            la clínica. Dos cajas distintas según hubiera imagen hacían
            que la misma promoción se viera de dos formas.

            Que el texto se lea sobre la foto lo mide el editor de la
            clínica al subirla (`contrasteDelTitulo`) y avisa ahí. Acá no
            se pinta ningún velo oscuro de oficio: taparía la foto que la
            clínica eligió y, peor, volvería mentiroso aquel aviso. */}
        <div
          className={`${alto} relative flex w-full items-end overflow-hidden p-4 ${
            b.imagenUrl ? "bg-primary/10" : "bg-primary"
          }`}
        >
          {b.imagenUrl && (
            <img
              src={b.imagenUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div className="relative flex flex-col gap-1">
            {b.etiqueta && (
              <span className="text-[11px] font-bold uppercase tracking-wide text-sobre-primary">
                {b.etiqueta}
              </span>
            )}
            <span className="max-w-[240px] text-[20px] font-extrabold leading-tight text-sobre-primary">
              {b.titulo}
            </span>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 flex-col gap-1">
            {b.textoCorto && (
              <span className="text-[14px] leading-relaxed text-text-tenue-fuerte">
                {b.textoCorto}
              </span>
            )}
          </div>
          <span className="flex shrink-0 items-center gap-1 text-[14px] font-bold text-primary">
            {b.boton}
            <IconoFlecha tamano={16} />
          </span>
        </div>
      </button>
      {b.compartible && !compacta && (
        <button
          type="button"
          onClick={() => void compartir()}
          disabled={compartiendo}
          className="flex min-h-11 w-full items-center justify-center gap-2 border-t border-primary/10 text-[14px] font-bold text-primary disabled:opacity-50"
        >
          Compartir
        </button>
      )}
    </div>
  );
}

/** El carrusel de Inicio: los banners que van ahí, desplazables. */
export function CarruselDeBanners({ banners }: { banners: BannerDelCliente[] }) {
  if (banners.length === 0) return null;
  return (
    // SE DESBORDA SOLO POR LA DERECHA. La primera versión usaba
    // `-mx-6 px-6` para que el carrusel llegara a los dos bordes, y la
    // primera tarjeta terminaba pegada al borde izquierdo mientras el
    // resto de la pantalla respeta su margen: se veía torcido. Con
    // `-mr-6` el carrusel arranca alineado con el saludo y se escapa
    // hacia la derecha, que es lo que dice «hay más».
    <div className="-mr-6 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 pr-6">
      {banners.map((b) => (
        <div key={b.id} className="w-[84%] shrink-0 snap-start">
          <TarjetaDeBanner b={b} ubicacion="inicio" compacta />
        </div>
      ))}
    </div>
  );
}

export function Promociones() {
  const marca = useMarca();
  const [banners, setBanners] = useState<BannerDelCliente[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .banners(marca.slug, "promociones")
      .then((r) => vivo && setBanners(r.banners))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudieron cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-4 px-6 pb-8">
        <h1 className="m-0 text-[24px] font-bold leading-tight">Promociones de {marca.nombre}</h1>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {banners?.length === 0 && (
          <AvisoInformativo>
            Por ahora no hay promociones. Cuando {marca.nombre} publique alguna, la va a ver acá.
          </AvisoInformativo>
        )}

        {(banners ?? []).map((b) => (
          <TarjetaDeBanner key={b.id} b={b} ubicacion="promociones" />
        ))}
      </div>
    </Pantalla>
  );
}
