import { useCallback, useEffect, useRef, useState } from "react";
import { Icono, NombreIcono } from "../ui/Icono";

// ---------------------------------------------------------------------
// LA BARRA DE PESTAÑAS DEL EXPEDIENTE — pedido del 11 de diciembre
// ---------------------------------------------------------------------
//
// «Hoy las pestañas se pierden en la pantalla y se pasan de largo al
// hacer scroll.»
//
// Era literal: doce pestañas en texto gris sobre el mismo fondo blanco
// de todo lo demás, con una línea de 2 px debajo de la activa, y sin
// nada que las fijara. En el expediente de un paciente con historia
// —donde la pestaña «Línea de tiempo» mide 57 eventos de alto— bajar a
// leer significaba perder de vista en qué sección se estaba y tener que
// volver arriba para cambiar.
//
// Tres cosas cambian:
//
//   1. **fondo propio**, teñido con el color de la clínica
//      (`bg-primary-suave`), para que la barra sea un objeto y no un
//      renglón de texto suelto;
//   2. **la activa es una píldora sólida** y no un subrayado fino;
//   3. **la barra se pega** justo debajo de la franja del paciente.
//
// POR QUÉ LA PÍLDORA VA DEL COLOR DE LA CLÍNICA Y NO DEL DE ACENTO.
//
// El pedido decía «píldora o subrayado grueso del color de acento», y
// medí las dos antes de elegir. El acento por omisión es
// `74 144 217`: blanco encima da **3,34 : 1**, por debajo del 4,5 : 1
// que pide WCAG AA para texto normal. El primario por omisión
// —`15 118 110`— da **5,47 : 1**, y además `--color-sobre-primary` lo
// calcula `calcularTema` eligiendo blanco o casi negro según el color
// que la clínica haya puesto, con AA comprobado (`tema.ts:181-183`).
// Dicho de otro modo: la píldora del color de la clínica se lee con
// cualquier color de clínica, y la del acento no se leía ni con el de
// fábrica.
//
// El acento sí se usa, donde no es texto: el anillo de foco.
//
// LAS FLECHAS NO SON DECORACIÓN. En una tablet las doce pestañas no
// entran, y una tira que se desplaza sin decir que se desplaza es una
// tira donde «Consentimientos» no existe. Se dibujan cuando queda algo
// hacia ese lado y se esconden cuando no, que es la única forma de que
// signifiquen algo.
// ---------------------------------------------------------------------

export interface PestanaDelExpediente<C extends string = string> {
  clave: C;
  etiqueta: string;
  icono: NombreIcono;
}

/** Cuánto corre la tira con cada flecha: poco más de media vista. */
const PASO = 0.6;

export function BarraDePestanas<C extends string>({
  pestanas,
  activa,
  alElegir,
}: {
  pestanas: ReadonlyArray<PestanaDelExpediente<C>>;
  activa: C;
  alElegir: (clave: C) => void;
}) {
  const tira = useRef<HTMLDivElement>(null);
  const [puedeIzquierda, setPuedeIzquierda] = useState(false);
  const [puedeDerecha, setPuedeDerecha] = useState(false);

  const medir = useCallback((): void => {
    const t = tira.current;
    if (!t) return;
    // El margen de 2 px evita que un redondeo de medio píxel deje la
    // flecha derecha encendida para siempre al final de la tira.
    setPuedeIzquierda(t.scrollLeft > 2);
    setPuedeDerecha(t.scrollLeft + t.clientWidth < t.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const t = tira.current;
    if (!t) return;
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(t);
    t.addEventListener("scroll", medir, { passive: true });
    return () => {
      observador.disconnect();
      t.removeEventListener("scroll", medir);
    };
  }, [medir, pestanas.length]);

  // LA PESTAÑA ACTIVA SE TRAE A LA VISTA. Sin esto, entrar por un
  // enlace a «Consentimientos» —la última— deja la barra mostrando
  // «Resumen» y la pestaña abierta fuera de la pantalla.
  useEffect(() => {
    const t = tira.current;
    const boton = t?.querySelector<HTMLElement>(`[data-clave="${activa}"]`);
    if (!t || !boton) return;
    const izquierda = boton.offsetLeft - t.clientWidth / 2 + boton.offsetWidth / 2;
    t.scrollTo({ left: Math.max(0, izquierda), behavior: "smooth" });
  }, [activa]);

  const correr = (direccion: -1 | 1): void => {
    const t = tira.current;
    if (!t) return;
    t.scrollBy({ left: direccion * t.clientWidth * PASO, behavior: "smooth" });
  };

  const flecha = (direccion: -1 | 1, visible: boolean) => (
    <button
      type="button"
      onClick={() => correr(direccion)}
      tabIndex={-1}
      aria-hidden="true"
      // SE ESCONDE CON `invisible`, NO CON `hidden`: así el ancho de la
      // flecha sigue reservado y la tira no salta medio centímetro cada
      // vez que se llega a una punta.
      className={[
        "absolute top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full",
        "border border-black/10 bg-surface text-text-primary shadow-sm hover:bg-black/5",
        direccion === -1 ? "left-1" : "right-1",
        visible ? "" : "invisible",
      ].join(" ")}
    >
      <Icono nombre={direccion === -1 ? "chevron-izquierda" : "chevron-derecha"} tamano={16} />
    </button>
  );

  return (
    <div
      // SE PEGA DEBAJO DE LA FRANJA DEL PACIENTE, no a un número fijo:
      // `--alto-franja-pegada` la publica `PageHeader` midiéndose. El
      // `z-20` la deja por debajo del `z-30` de la franja, que es el
      // orden correcto cuando las dos están pegadas.
      style={{ top: "var(--alto-franja-pegada, 0px)" }}
      className="sticky z-20 -mx-4 mb-4 bg-background px-4 pb-2 pt-2 sm:-mx-6 sm:px-6"
    >
      <div className="relative rounded-xl border border-primary/15 bg-primary-suave p-1.5">
        {flecha(-1, puedeIzquierda)}
        <div
          ref={tira}
          role="tablist"
          aria-label="Secciones del expediente"
          // `scrollbar-none` no existe acá: la barra del navegador en
          // una tira de 44 px de alto se come un tercio. Se esconde con
          // la utilidad propia de `index.css`.
          className="sin-barra-de-scroll flex gap-1 overflow-x-auto scroll-smooth px-9"
        >
          {pestanas.map((p) => {
            const esActiva = p.clave === activa;
            return (
              <button
                key={p.clave}
                type="button"
                role="tab"
                data-clave={p.clave}
                aria-selected={esActiva}
                onClick={() => alElegir(p.clave)}
                className={[
                  "flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  esActiva
                    ? "bg-primary font-semibold text-sobre-primary shadow-sm"
                    : "text-text-muted hover:bg-black/5 hover:text-text-primary",
                ].join(" ")}
              >
                <Icono nombre={p.icono} tamano={16} />
                {p.etiqueta}
              </button>
            );
          })}
        </div>
        {flecha(1, puedeDerecha)}
      </div>
    </div>
  );
}
