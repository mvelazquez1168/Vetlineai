// ---------------------------------------------------------------------
// LA PROMOCIÓN, DIBUJADA. UNA SOLA VEZ, PARA LOS DOS LADOS.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTO EXISTE
// ---------------------------------------------------------------------
//
// La clínica tiene que ver su promoción **como la va a ver el cliente**,
// en la lista, mientras la escribe y en «Ver números». Hasta hoy la
// lista mostraba el título en texto plano: la clínica subía una imagen y
// no sabía cómo quedaba hasta abrir la app con una sesión de cliente.
//
// La forma obvia —copiar el JSX al panel de la clínica— es la
// equivocada: serían dos dibujos que se parecen hoy y divergen en el
// primer cambio, y la vista previa pasaría a mentir sin que nada se
// rompa. Así que lo que se dibuja vive acá, en un componente **puro**, y
// lo usan los dos.
//
// ---------------------------------------------------------------------
// PURO A PROPÓSITO: SIN ROUTER, SIN SESIÓN Y SIN EVENTOS
// ---------------------------------------------------------------------
//
// `TarjetaDeBanner` —la de la app— es esto más el comportamiento: contar
// la vista cuando se ve de verdad, contar el clic, navegar al destino y
// compartir. Nada de eso puede correr en el panel de la clínica:
//
//   · contaría vistas y clics que ningún cliente hizo, e inflaría
//     justamente los números que la clínica mira al lado;
//   · necesitaría una sesión de cliente y un `<ProveedorDeMarca>`, que
//     en la app de la clínica no existen.
//
// Por eso la separación no es estética: es lo que hace que la vista
// previa no ensucie la métrica.
// ---------------------------------------------------------------------

/** Lo único que hace falta para dibujar una promoción. */
export interface BannerDibujable {
  titulo: string;
  etiqueta: string | null;
  textoCorto: string | null;
  boton: string;
  imagenUrl: string | null;
}

function Flecha({ tamano = 16 }: { tamano?: number }) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function TarjetaDeBannerVisual({
  b,
  compacta = false,
}: {
  b: BannerDibujable;
  /** La del carrusel es más baja. */
  compacta?: boolean;
}) {
  const alto = compacta ? "h-[150px]" : "h-[170px]";

  return (
    <div className="overflow-hidden rounded-[18px] bg-surface">
      {/* LA BANDA, con la etiqueta y el título ENCIMA, como el recorrido
          de referencia (pantalla 17). Es la misma banda con o sin
          imagen: si hay foto va de fondo, y si no, el color de la
          clínica. Dos cajas distintas según hubiera imagen hacían que la
          misma promoción se viera de dos formas.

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
          <img src={b.imagenUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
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
          <Flecha />
        </span>
      </div>
    </div>
  );
}

/** El ancho con el que la app dibuja la tarjeta. La escala sale de acá. */
export const ANCHO_EN_LA_APP = 390;

/**
 * La misma tarjeta, encogida a un ancho dado.
 *
 * SE ESCALA, NO SE REDIBUJA. `transform: scale` sobre el componente de
 * verdad garantiza que lo que la clínica ve sea exactamente lo que el
 * cliente ve, con las mismas proporciones, el mismo recorte de la foto y
 * el mismo salto de línea del título. Volver a maquetarlo «más chico»
 * sería la reproducción aparte que este archivo existe para evitar.
 */
export function TarjetaDeBannerAEscala({
  b,
  ancho,
  compacta = true,
}: {
  b: BannerDibujable;
  ancho: number;
  compacta?: boolean;
}) {
  const escala = ancho / ANCHO_EN_LA_APP;
  // El alto real del componente a 390 px: la banda más el pie.
  const altoEnLaApp = (compacta ? 150 : 170) + 72;

  return (
    <div
      style={{ width: ancho, height: altoEnLaApp * escala }}
      className="shrink-0 overflow-hidden"
    >
      <div
        style={{
          width: ANCHO_EN_LA_APP,
          transform: `scale(${escala})`,
          transformOrigin: "top left",
        }}
      >
        <TarjetaDeBannerVisual b={b} compacta={compacta} />
      </div>
    </div>
  );
}
