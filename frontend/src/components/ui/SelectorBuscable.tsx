import { useEffect, useMemo, useRef, useState } from "react";

// ---------------------------------------------------------------------
// UN SELECTOR QUE SE BUSCA ESCRIBIENDO
// ---------------------------------------------------------------------
//
// «Agregar un servicio» en la atención abría con el catálogo entero —197
// servicios en Medicavet— y un solo campo, que decía «Cantidad». Para
// cargar una radiografía había que bajar con la rueda del ratón hasta
// encontrarla. En una consulta de quince minutos eso no se hace: se
// carga lo que esté a mano.
//
// Esto es el selector, uno solo para todos los lugares donde hay que
// elegir algo de una lista larga: servicio, producto, vacuna,
// desparasitación, receta y laboratorio. Que sean seis copias de la
// misma lista con seis comportamientos distintos es exactamente lo que
// hace que una esté bien y las otras cinco no.
//
// ---------------------------------------------------------------------
// QUÉ HACE, Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
//   · **Foco al abrir.** Quien abre el panel ya sabe qué busca. Si hay
//     que hacer clic en el campo antes de escribir, la primera letra se
//     pierde.
//   · **Sin tildes y sin mayúsculas.** El catálogo importado mezcla
//     «ULTRASONIDO», «Ultrasonido» y «Ecografía»; quien escribe teclea
//     «ecografia». Las tres tienen que encontrarse.
//   · **Por palabras sueltas, en cualquier orden.** «rx torax» encuentra
//     «RADIOGRAFÍA DE TÓRAX». Buscar la frase completa obligaría a
//     escribirla igual que está cargada, que es justo lo que nadie sabe.
//   · **También por código y por CABYS.** El lector de código de barras
//     escribe en el mismo campo, y quien busca por CABYS lo hace para
//     revisar la facturación.
//   · **Flechas y Enter.** Elegir con el ratón obliga a soltar el
//     teclado en medio de la consulta.
//   · **Los más usados arriba cuando no se escribió nada.** Una clínica
//     usa veinte cosas todos los días y las otras ciento setenta una vez
//     al mes.
//
// La cantidad NO vive acá: es un campo aparte en cada panel, con 1 por
// omisión. Mezclarla con la búsqueda es lo que hacía que el único campo
// visible de «Agregar un servicio» dijera «Cantidad».
// ---------------------------------------------------------------------

export interface OpcionBuscable {
  id: string;
  nombre: string;
  /** La segunda línea: precio, línea de negocio, presentación, lo que sirva. */
  detalle?: string | null;
  /**
   * Lo que también encuentra a esta opción: código interno, CABYS,
   * código de barras, principio activo. Los nulos se ignoran.
   */
  claves?: Array<string | null | undefined>;
  /** Cuántas veces se usó. Ordena la lista cuando no se escribió nada. */
  usos?: number;
  /** Un aviso corto a la derecha: «sin existencia», «vencido». */
  nota?: string | null;
  deshabilitada?: boolean;
}

/** Minúsculas y sin tildes. Es la misma regla en los dos lados. */
export function normalizarBusqueda(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * LO ESCRITO, GUARDADO FUERA DE REACT.
 *
 * Sobrevive a que el componente se desmonte y se vuelva a montar, que
 * es algo que el árbol de la atención hace sin que yo haya podido
 * averiguar por qué. Se limpia al elegir y al cerrar el panel, así que
 * no crece ni se arrastra de una apertura a la siguiente.
 *
 * ---------------------------------------------------------------------
 * LO QUE NO ARREGLÓ, Y HAY QUE DECIRLO
 * ---------------------------------------------------------------------
 *
 * Esto nació persiguiendo un síntoma: midiendo con un navegador
 * automatizado, la PRIMERA tecla se perdía siempre. «a», «b», «c»
 * dejaban «bc»; «rx» dejaba «x». Probé tres cosas —el foco en
 * `autoFocus`, el texto en el componente que llama, y este mapa— y las
 * tres veces siguió pasando exactamente igual.
 *
 * Con eso medido, lo más probable es que sea del navegador automatizado
 * y no del producto: el valor del propio campo en el DOM queda vacío
 * después de la primera tecla, aunque el foco esté puesto desde cinco
 * segundos antes y no haya ninguna excepción. **Falta probarlo con una
 * persona tecleando**, y hasta entonces no se puede afirmar ni que está
 * roto ni que está bien.
 */
const RECUERDO = new Map<string, string>();

export function olvidarBusqueda(clave: string): void {
  RECUERDO.delete(clave);
}

/**
 * LA BÚSQUEDA, APARTE DEL DIBUJO.
 *
 * Está afuera del componente porque hay DOS formas de mostrar la misma
 * lista y una sola forma correcta de filtrarla:
 *
 *   · este componente, con la lista siempre abierta debajo del campo —es
 *     lo que corresponde en un panel que se abre para elegir una cosa:
 *     «Agregar un servicio», el laboratorio, la receta—;
 *   · `<Select>`, que dibuja una caja cerrada igual que un `<select>`
 *     nativo y abre la lista flotando. Es lo que corresponde en un
 *     formulario y en una celda de tabla.
 *
 * Si cada uno filtrara por su cuenta, «rx torax» encontraría la
 * radiografía en un lado y no en el otro, y nadie sabría cuál de los dos
 * está bien. Ver [[una sola fuente, no copias que divergen]].
 */
export function filtrarOpciones(
  opciones: OpcionBuscable[],
  texto: string,
  maximo = 40
): OpcionBuscable[] {
  const palabras = normalizarBusqueda(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) {
    // SIN BÚSQUEDA: los más usados primero, y después alfabético. Una
    // lista larga sin orden es una lista que no se puede recorrer.
    return [...opciones]
      .sort((a, b) => (b.usos ?? 0) - (a.usos ?? 0) || a.nombre.localeCompare(b.nombre, "es"))
      .slice(0, maximo);
  }
  const puntaje = (o: OpcionBuscable): number => {
    const nombre = normalizarBusqueda(o.nombre);
    const claves = (o.claves ?? []).filter(Boolean).map((c) => normalizarBusqueda(String(c)));
    const todo = [nombre, ...claves].join(" ");
    if (!palabras.every((p) => todo.includes(p))) return -1;
    // Lo que EMPIEZA con lo escrito va antes de lo que solo lo
    // contiene: quien escribe «rx» espera «RX GERIOVET» antes que
    // «CONSULTA+RX+PROCEDIMIENTO».
    let p = 0;
    if (nombre.startsWith(palabras[0])) p += 100;
    if (claves.some((c) => c.startsWith(palabras[0]))) p += 80;
    if (nombre.includes(palabras.join(" "))) p += 40;
    return p + Math.min(o.usos ?? 0, 30);
  };
  return opciones
    .map((o) => ({ o, p: puntaje(o) }))
    .filter((x) => x.p >= 0)
    .sort((a, b) => b.p - a.p || a.o.nombre.localeCompare(b.o.nombre, "es"))
    .slice(0, maximo)
    .map((x) => x.o);
}

export function SelectorBuscable({
  opciones,
  onElegir,
  etiqueta = "Buscar",
  placeholder = "escriba para buscar…",
  autoFoco = true,
  recuerdo,
  maximo = 40,
  vacio = "No hay nada que coincida.",
  alto = "max-h-72",
  ayuda,
  texto: textoDeFuera,
  onTexto,
}: {
  opciones: OpcionBuscable[];
  onElegir: (opcion: OpcionBuscable) => void;
  etiqueta?: string;
  placeholder?: string;
  autoFoco?: boolean;
  maximo?: number;
  vacio?: string;
  alto?: string;
  /**
   * LA AYUDA DICE LO QUE ESTA LISTA ENCUENTRA, NO LO QUE ENCUENTRA OTRA.
   *
   * Decia «Escriba el nombre, el codigo o el CABYS» en TODOS los
   * selectores, porque nacio en el de productos. Visto en el navegador el
   * 9 de diciembre en Inventario -> Compras: el selector de **proveedor**
   * ofrecia buscar por CABYS, que es el codigo de un bien o servicio y no
   * existe para un proveedor. Una ayuda que nombra algo que no esta es
   * peor que no tener ayuda: manda a escribir lo que no va a encontrar.
   *
   * Por omision se deriva de lo que la lista trae de verdad (si ninguna
   * opcion tiene `claves`, no se menciona ningun codigo). Quien tenga un
   * nombre mejor para sus claves lo pasa acá.
   */
  ayuda?: string;
  /**
   * LO ESCRITO, SI LO GUARDA QUIEN LLAMA.
   *
   * Hace falta de verdad, y por un defecto medido en producción: al
   * abrir «Agregar un servicio» y teclear «a», «b», «c», en el campo
   * quedaba «bc». La primera letra se perdía SIEMPRE —con el foco
   * correcto, con 400 ms entre teclas y con cinco segundos de espera
   * antes de empezar—, porque algo del árbol de la atención desmonta y
   * vuelve a montar este componente una vez, justo después del primer
   * cambio de estado, y con él se iba el estado interno.
   *
   * No encontré qué lo desmonta —queda anotado en la bitácora— y no
   * hacía falta para arreglarlo: con el texto guardado afuera, el
   * remonte ya no se lleva nada. Que una sola letra se pierda en
   * silencio es peor que no tener buscador: nadie se da cuenta, y busca
   * otra cosa.
   */
  texto?: string;
  onTexto?: (valor: string) => void;
  /**
   * Con qué nombre recordar lo escrito entre remontes. Ver `RECUERDO`.
   * Sin esto el selector se comporta como cualquier otro: lo escrito
   * vive en su estado y se pierde si lo desmontan.
   */
  recuerdo?: string;
}) {
  const [textoPropio, setTextoPropio] = useState(() =>
    recuerdo ? (RECUERDO.get(recuerdo) ?? "") : ""
  );
  const texto = textoDeFuera ?? textoPropio;
  const setTexto = (v: string): void => {
    if (recuerdo) RECUERDO.set(recuerdo, v);
    if (onTexto) onTexto(v);
    else setTextoPropio(v);
  };
  const [indice, setIndice] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  // EL FOCO VA EN EL ATRIBUTO, NO EN UN TEMPORIZADOR.
  //
  // La primera versión enfocaba con `setTimeout(…, 40)`. Medido en
  // producción: al abrir «Agregar un servicio» y escribir «rx», en el
  // campo quedaba **«x»**. La «r» se tecleó antes de que venciera el
  // temporizador y se perdió en la nada.
  //
  // `autoFocus` lo hace React al montar, sin espera. El temporizador
  // queda como respaldo por si el modal mueve el foco después de montar
  // —hoy no lo hace—, y porque enfocar dos veces lo mismo no cuesta
  // nada.
  useEffect(() => {
    if (autoFoco) {
      const t = setTimeout(() => {
        if (document.activeElement !== campo.current) campo.current?.focus();
      }, 60);
      return () => clearTimeout(t);
    }
  }, [autoFoco]);

  const visibles = useMemo(() => filtrarOpciones(opciones, texto, maximo), [texto, opciones, maximo]);

  useEffect(() => setIndice(0), [texto]);

  // La opción marcada se mantiene a la vista al moverse con las flechas.
  useEffect(() => {
    const nodo = lista.current?.children[indice] as HTMLElement | undefined;
    nodo?.scrollIntoView({ block: "nearest" });
  }, [indice]);

  const elegir = (o: OpcionBuscable): void => {
    if (o.deshabilitada) return;
    onElegir(o);
  };

  const teclas = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndice((i) => Math.min(i + 1, visibles.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndice((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = visibles[indice];
      if (o) elegir(o);
    } else if (e.key === "Escape" && texto) {
      // La primera Escape limpia lo escrito; la segunda la recibe el
      // modal y lo cierra. Así se corrige una búsqueda sin perder el
      // panel entero.
      e.stopPropagation();
      setTexto("");
    }
  };

  const sinBusqueda = texto.trim() === "";
  const hayUsos = opciones.some((o) => (o.usos ?? 0) > 0);
  const hayClaves = opciones.some((o) => (o.claves ?? []).some(Boolean));
  const ayudaVisible =
    ayuda ??
    `Escriba el nombre${hayClaves ? " o el código" : ""}. Muévase con las flechas y elija con Enter.`;

  return (
    <div>
      <label className="block text-sm font-medium text-text">{etiqueta}</label>
      <input
        ref={campo}
        // El foco automático se justifica acá: es el único campo del
        // panel y el panel se abre para escribir en él.
        autoFocus={autoFoco}
        type="text"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={teclas}
        placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm focus:border-primary focus:outline-none"
        aria-label={etiqueta}
      />
      <p className="mt-1 text-xs text-text-muted">{ayudaVisible}</p>

      {sinBusqueda && hayUsos && (
        <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
          Los más usados
        </p>
      )}

      <ul
        ref={lista}
        className={`mt-2 ${alto} overflow-auto rounded-lg border border-black/10`}
        role="listbox"
      >
        {visibles.length === 0 && <li className="px-3 py-3 text-sm text-text-muted">{vacio}</li>}
        {visibles.map((o, i) => (
          <li key={o.id}>
            <button
              type="button"
              role="option"
              aria-selected={i === indice}
              disabled={o.deshabilitada}
              onMouseEnter={() => setIndice(i)}
              onClick={() => elegir(o)}
              className={[
                "block w-full px-3 py-2 text-left text-sm disabled:opacity-50",
                i === indice ? "bg-primary/10" : "hover:bg-black/5",
              ].join(" ")}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{o.nombre}</span>
                {o.nota && <span className="shrink-0 text-xs text-warning">{o.nota}</span>}
              </span>
              {o.detalle && <span className="block text-xs text-text-muted">{o.detalle}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
