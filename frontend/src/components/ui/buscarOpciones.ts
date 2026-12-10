// ---------------------------------------------------------------------
// BUSCAR EN UNA LISTA DE OPCIONES — la regla, sin dibujo
// ---------------------------------------------------------------------
//
// Esto estaba dentro de `SelectorBuscable.tsx`, mezclado con el JSX.
// Salió por una razón concreta: **no se podía verificar**. El verificador
// es un script de Node, el componente tiene JSX, y Node 20 no sabe leer
// ni `.tsx` ni tipos. Con la regla en un `.ts` sin JSX, el verificador la
// transpila con esbuild y la corre de verdad, en vez de buscar cadenas de
// texto en el archivo y suponer que hacen lo que dicen.
//
// Y lo que hay que correr de verdad es el mapeo de tildes: la búsqueda
// ignora tildes y mayúsculas, pero el resaltado tiene que cortar el texto
// ORIGINAL. `normalize("NFD")` cambia el largo —la «í» se parte en dos—,
// así que cualquier posición calculada sobre el texto normalizado está
// corrida. Eso no se ve leyendo el código; se ve corriéndolo.
//
// Hay DOS formas de mostrar la misma lista y una sola de filtrarla:
//
//   · `SelectorBuscable`, el campo con su lista flotante, en los paneles
//     que se abren para elegir una cosa («Agregar un servicio», el
//     laboratorio, la receta);
//   · `<Select>`, que dibuja una caja cerrada como un `<select>` nativo
//     y abre la misma lista flotante. Es lo de un formulario o una celda.
//
// Si cada uno filtrara por su cuenta, «rx torax» encontraría la
// radiografía en un lado y no en el otro, y nadie sabría cuál de los dos
// está bien. Ver [[una sola fuente, no copias que divergen]].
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
  /**
   * Un aviso corto a la derecha: «sin existencia», «vencido».
   *
   * AVISA, NO BLOQUEA. Antes había también una `deshabilitada`, y de los
   * cuatro llamadores la usaban CERO: prometía una opción apagada que
   * nadie apagaba y que la lista flotante no sabe dibujar como tal —se
   * vería elegible y Enter no haría nada—. Se fue.
   */
  nota?: string | null;
}

/** Minúsculas y sin tildes. Es la misma regla en los dos lados. */
export function normalizarBusqueda(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * El filtro y el orden.
 *
 *   · **Sin tildes y sin mayúsculas.** El catálogo importado mezcla
 *     «ULTRASONIDO», «Ultrasonido» y «Ecografía»; quien escribe teclea
 *     «ecografia». Las tres tienen que encontrarse.
 *   · **Por palabras sueltas, en cualquier orden.** «rx torax» encuentra
 *     «RADIOGRAFÍA DE TÓRAX». Buscar la frase completa obligaría a
 *     escribirla igual que está cargada, que es justo lo que nadie sabe.
 *   · **También por código y por CABYS.** El lector de código de barras
 *     escribe en el mismo campo, y quien busca por CABYS lo hace para
 *     revisar la facturación.
 *   · **Primero lo que empieza con lo escrito**, después lo que lo
 *     contiene.
 *   · **Los más usados arriba cuando no se escribió nada.** Una clínica
 *     usa veinte cosas todos los días y las otras ciento setenta una vez
 *     al mes.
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

/**
 * EL TEXTO NORMALIZADO, SABIENDO DE DÓNDE SALIÓ CADA LETRA.
 *
 * Hace falta para poder resaltar: la búsqueda es sin tildes y sin
 * mayúsculas, así que «dermato» coincide con «DERMATOLOGIA» y con
 * «Dermatología», pero `normalize("NFD")` CAMBIA EL LARGO del texto —la
 * «í» se parte en dos— y entonces la posición del hallazgo ya no sirve
 * para cortar el texto original. Esto normaliza letra por letra y se
 * queda con de dónde salió cada una.
 */
function conProcedencia(texto: string): { normal: string; de: number[] } {
  let normal = "";
  const de: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    for (const c of normalizarBusqueda(texto[i])) {
      normal += c;
      de.push(i);
    }
  }
  return { normal, de };
}

/**
 * El nombre partido en tramos, diciendo cuál coincide con lo escrito.
 *
 * POR QUÉ RESALTAR. Con «amo» escrito, la lista devuelve «AMOXICILINA»,
 * «CLAVAMOX» y «AMOXI-CLAV»: las tres son respuestas correctas y no se
 * parece en nada el motivo. Ver la parte que coincide es lo que explica
 * por qué cada una está ahí, y es gratis.
 *
 * Se resaltan TODAS las apariciones de TODAS las palabras escritas,
 * porque la búsqueda también es por palabras sueltas en cualquier orden:
 * con «rx torax» hay que ver las dos.
 */
export function tramosDeCoincidencia(
  nombre: string,
  busqueda: string
): Array<{ texto: string; coincide: boolean }> {
  const palabras = normalizarBusqueda(busqueda).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return [{ texto: nombre, coincide: false }];

  const { normal, de } = conProcedencia(nombre);
  const marcada = new Array(nombre.length).fill(false);
  for (const palabra of palabras) {
    let desde = 0;
    for (;;) {
      const i = normal.indexOf(palabra, desde);
      if (i < 0) break;
      for (let k = i; k < i + palabra.length; k++) marcada[de[k]] = true;
      desde = i + palabra.length;
    }
  }

  const tramos: Array<{ texto: string; coincide: boolean }> = [];
  for (let i = 0; i < nombre.length; i++) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo.coincide === marcada[i]) ultimo.texto += nombre[i];
    else tramos.push({ texto: nombre[i], coincide: marcada[i] });
  }
  return tramos;
}
