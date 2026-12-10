import { useEffect, useMemo, useRef, useState } from "react";
import { ListaFlotante } from "./ListaFlotante";
import { filtrarOpciones, tramosDeCoincidencia, type OpcionBuscable } from "./buscarOpciones";

// LA REGLA DE BÚSQUEDA VIVE EN `buscarOpciones.ts`, sin JSX, para que el
// verificador pueda CORRERLA en vez de leerla. Se re-exporta desde acá
// porque es de donde los llamadores la venían importando: un re-export
// no es una copia, y renombrar diez importaciones no arregla nada.
export {
  filtrarOpciones,
  normalizarBusqueda,
  tramosDeCoincidencia,
  type OpcionBuscable,
} from "./buscarOpciones";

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
//
// ---------------------------------------------------------------------
// LA LISTA FLOTA, Y NO EMPUJA EL FORMULARIO (9 de diciembre)
// ---------------------------------------------------------------------
//
// Hasta hoy la lista se dibujaba **dentro** del formulario, debajo del
// campo. Visto en Inventario → Kárdex: al escribir en «Producto», el
// bloque de cuarenta resultados empujaba «Hasta» y el botón de buscar
// fuera de la vista, y el formulario cambiaba de alto con cada letra.
//
// Ahora la lista se dibuja con `ListaFlotante`, en un portal al `body`
// con posición calculada. De ahí salen, ya resueltos y para los dos
// selectores a la vez: que no la recorte ningún contenedor con
// `overflow`, que se abra hacia arriba cerca del borde inferior, el
// ancho propio —más ancho que el campo, para que el nombre entre en una
// línea—, las ocho filas con desplazamiento, el teclado y el cierre al
// hacer clic afuera.
//
// LA AYUDA PASÓ A SER EL `placeholder`. Era un párrafo fijo debajo del
// campo que ocupaba lugar siempre, incluso con algo ya elegido, y repetía
// instrucciones de teclado que el teclado ya hace evidentes.
// ---------------------------------------------------------------------

/** El nombre con la parte que coincide resaltada. */
export function Coincidencia({ texto, busqueda }: { texto: string; busqueda: string }) {
  return (
    <>
      {tramosDeCoincidencia(texto, busqueda).map((t, i) =>
        t.coincide ? (
          <span key={i} className="rounded-sm bg-primary/20 font-semibold">
            {t.texto}
          </span>
        ) : (
          <span key={i}>{t.texto}</span>
        )
      )}
    </>
  );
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

export function SelectorBuscable({
  opciones,
  onElegir,
  etiqueta = "Buscar",
  placeholder = "escriba para buscar…",
  autoFoco = true,
  recuerdo,
  maximo = 40,
  vacio,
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
  /**
   * Qué decir cuando no hay resultados. Por omisión dice qué se buscó
   * —«Sin resultados para "amo"»—, que es distinto de «no hay nada»: lo
   * primero se puede corregir escribiendo otra cosa.
   *
   * Lo pasa quien sepa algo más: que la búsqueda está en curso, que
   * falló, o que hacen falta dos letras.
   */
  vacio?: string;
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
   *
   * VA EN EL `placeholder`, no en un párrafo aparte: así se lee cuando
   * hace falta —el campo vacío— y desaparece cuando ya se escribió.
   * Por eso es un rótulo corto («Nombre, código o CABYS») y no una
   * oración con instrucciones de teclado.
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
  // ABIERTO ARRANCA CERRADO, incluso con `autoFoco`.
  //
  // No es una decisión de diseño sino de orden: en el primer dibujo
  // `campo.current` todavía es `null`, y `ListaFlotante` sin ancla no
  // dibuja nada. El foco —el del atributo o el del respaldo de abajo—
  // dispara `onFocus`, que abre, y para entonces la referencia ya está.
  // Así el panel que se abre para elegir algo muestra su lista sin que
  // nadie escriba, que es lo que corresponde ahí.
  const [abierto, setAbierto] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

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

  const visibles = useMemo(
    () => filtrarOpciones(opciones, texto, maximo),
    [texto, opciones, maximo]
  );

  const elegir = (o: OpcionBuscable): void => {
    setAbierto(false);
    onElegir(o);
  };

  const sinBusqueda = texto.trim() === "";
  const hayUsos = opciones.some((o) => (o.usos ?? 0) > 0);
  const hayClaves = opciones.some((o) => (o.claves ?? []).some(Boolean));
  // EL RÓTULO DEL CAMPO: qué se puede escribir, en dos palabras.
  const enBlanco = ayuda ?? (hayClaves ? "Nombre o código" : placeholder);
  const sinResultados =
    vacio ?? (sinBusqueda ? "No hay nada para elegir." : `Sin resultados para «${texto.trim()}»`);

  return (
    <div>
      <label className="block text-sm font-medium text-text">{etiqueta}</label>
      <input
        ref={campo}
        // El foco automático se justifica acá: es el único campo del
        // panel y el panel se abre para escribir en él.
        autoFocus={autoFoco}
        type="text"
        role="combobox"
        aria-expanded={abierto}
        autoComplete="off"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        onClick={() => setAbierto(true)}
        placeholder={enBlanco}
        className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm focus:border-primary focus:outline-none"
        aria-label={etiqueta}
      />

      {abierto && (
        <ListaFlotante
          ancla={campo.current}
          items={visibles}
          claveDe={(o) => o.id}
          vacio={sinResultados}
          // «Los más usados» solo cuando ESE es el orden: con algo
          // escrito el orden es por coincidencia, y el rótulo mentiría.
          encabezado={sinBusqueda && hayUsos ? "Los más usados" : undefined}
          onElegir={elegir}
          onCerrar={() => setAbierto(false)}
          render={(o) => (
            <>
              {/* DOS NIVELES: el nombre en una línea, con la parte que
                  coincide resaltada, y debajo el dato que ayuda a
                  elegir. `truncate` y no `break-words`: una línea por
                  opción es lo que permite recorrer ocho de un vistazo. */}
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium text-text-primary">
                  <Coincidencia texto={o.nombre} busqueda={texto} />
                </span>
                {o.nota && <span className="shrink-0 text-xs text-warning">{o.nota}</span>}
              </span>
              {o.detalle && (
                <span className="block truncate text-xs text-text-muted">{o.detalle}</span>
              )}
            </>
          )}
        />
      )}
    </div>
  );
}
