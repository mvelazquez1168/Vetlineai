import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA DEFINICIÓN ÚNICA DE «ESTE NOMBRE SE PARECE AL QUE ESCRIBIERON»
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE CIERRA
// ---------------------------------------------------------------------
//
// Hallazgo 2 de las pruebas en producción: **«Mylo» no encuentra a
// «Maylo»**. Y la causa no era que la búsqueda tolerante no existiera
// —existe desde la migración 090— sino que había TRES búsquedas de
// nombres distintas:
//
//   · la paleta de comandos (Ctrl+K) y la de clientes: trigramas, con
//     el umbral 0.3 escrito **dos veces**, en dos archivos;
//   · el fichero de Pacientes y el de Clientes: `ILIKE '%texto%'`, que
//     es coincidencia de subcadena y no tolera **ningún** error. Es el
//     buscador donde Miguel escribió «Mylo».
//
// Tres criterios para la misma pregunta. Alguien arreglaba uno y los
// otros dos seguían igual, sin que nada fallara.
//
// ---------------------------------------------------------------------
// POR QUÉ LOS TRIGRAMAS SOLOS NO ALCANZAN
// ---------------------------------------------------------------------
//
// Medido contra la base, con el umbral 0.3 de la migración 090:
//
//   mylo    / maylo     0.375  pasa   <- el caso del hallazgo
//   tobi    / toby      0.429  pasa
//   rocky   / roky      0.375  pasa
//   pelusa  / peluza    0.400  pasa
//   nube    / nub       0.500  pasa
//   ---------------------------------
//   mora    / mura      0.250  NO     <- una letra cambiada, 4 letras
//   milo    / mylo      0.250  NO     <- ídem
//   lucas   / luna      0.222  NO     (y está bien que no pase)
//
// En un nombre corto, cambiar una letra se lleva una proporción grande
// de los trigramas. Bajar el umbral a 0.22 para rescatar «mora/mura»
// metería «lucas/luna», que no es un error de tipeo sino otro nombre.
//
// Así que la tolerancia se dice de las dos formas, y basta con una:
//
//   · **trigramas** con el umbral 0.3, que usa el índice GIN y resuelve
//     los nombres de largo normal;
//   · **distancia de edición** (`levenshtein_less_equal`, migración
//     240), que dice literalmente lo que el pedido pide: «una letra de
//     más, de menos o cambiada». Una para nombres cortos, dos para los
//     largos.
//
// LA DISTANCIA NO ENTRA CON MENOS DE CUATRO LETRAS. Con «sol» a
// distancia 1 entran «sal», «sel», «col», «son», «dol»…: a esa altura
// no es tolerar un error, es listar el diccionario. Y quien escribe tres
// letras está escribiendo un prefijo, que el `LIKE` ya cubre.
//
// ---------------------------------------------------------------------
// Y POR QUÉ LA BÚSQUEDA ES DE DOS PASOS
// ---------------------------------------------------------------------
//
// Esto empezó con un comentario mío que era FALSO. Decía que la rama de
// trigramas «usa el índice GIN», y el plan de la consulta decía otra
// cosa: **`Seq Scan`**. Un `OR` entre una condición indexable y otras
// que no lo son obliga a recorrer la tabla entera; el índice no entra
// por ninguna parte.
//
// Medido con 10 000 nombres (tabla temporal, índice GIN, `ANALYZE`
// hecho, tres corridas):
//
//   solo la rama de trigramas, con el índice      8,7 ms   (Bitmap Heap Scan)
//   la condición completa, con distancia         213 / 221 / 227 ms  (Seq Scan)
//
// Veinticinco veces más caro, y creciendo con la tabla. Hoy la clínica
// más grande tiene 2 619 pacientes y 5 883 clientes, así que «funciona»
// — pero un buscador que se escribe letra por letra no puede costar
// doscientos milisegundos por tecla, y el número empeora solo.
//
// Así que la búsqueda tiene DOS PASOS:
//
//   1. la condición **indexada** —trigramas y subcadena—, que resuelve
//      el caso del hallazgo («mylo» → «maylo» es 0.375, pasa) y casi
//      todo lo demás;
//   2. solo si eso trajo MENOS DE `MINIMO_RESULTADOS` filas, la
//      condición **tolerante**, que agrega la distancia de edición y sí
//      recorre la tabla. Es el caso raro: «mura» por «mora», o un
//      apellido con una letra cambiada.
//
// El costo del segundo paso se paga cuando la búsqueda no encontró nada
// —que es cuando a nadie le molesta esperar— y no en cada tecla.
// ---------------------------------------------------------------------

/**
 * Qué tan parecido tiene que ser para aparecer. 0.3 es el default de
 * pg_trgm y está calibrado en la migración 090 contra casos reales; se
 * fija explícitamente por transacción porque es una propiedad de la
 * búsqueda, no de la instancia donde corra.
 */
export const UMBRAL_SIMILITUD = 0.3;

/** Menos de esto, la distancia de edición no se usa. Ver el encabezado. */
export const MINIMO_PARA_DISTANCIA = 4;

/** Hasta este largo, se tolera UNA letra; de ahí en adelante, dos. */
export const LARGO_PARA_DOS_ERRORES = 6;

/**
 * Con menos resultados que esto, vale la pena el segundo paso.
 *
 * No es cero a propósito: «mora» encuentra la mascota «Mora» y ahí se
 * detendría, sin ofrecer nunca «Mura» —que puede ser la que se buscaba
 * mal escrita—. Tres es «no encontré casi nada, probemos más ancho».
 */
export const MINIMO_RESULTADOS = 3;

/**
 * Cuántas letras de diferencia se perdonan para este texto.
 *
 * `0` significa «no uses distancia»: con tres letras o menos, tolerar
 * una diferencia devuelve media clínica.
 */
export function toleranciaDeDistancia(texto: string): 0 | 1 | 2 {
  const n = texto.trim().length;
  if (n < MINIMO_PARA_DISTANCIA) return 0;
  return n < LARGO_PARA_DOS_ERRORES ? 1 : 2;
}

/**
 * Fija el umbral de trigramas para esta transacción.
 *
 * LOCAL a la transacción (tercer argumento `true`), igual que
 * `app.tenant_id`: al terminar se va con ella y la conexión vuelve al
 * pool sin un umbral pegado de otra request.
 */
export async function fijarUmbralDeSimilitud(db: PoolClient): Promise<void> {
  await db.query("SELECT set_config('pg_trgm.similarity_threshold', $1, true)", [
    String(UMBRAL_SIMILITUD),
  ]);
}

/** El texto normalizado como lo está el índice: sin tildes y en minúsculas. */
function normal(expresion: string): string {
  return `inmutable_unaccent(lower(${expresion}))`;
}

/**
 * La condición de parecido, para el `WHERE`.
 *
 * `columna` es la expresión de la columna (`p.nombre`) y `param` el
 * número del parámetro con el texto buscado (`1` para `$1`).
 *
 * `conDistancia` elige el paso: `false` —el primero, y el que se usa
 * siempre— es la parte indexable; `true` agrega la distancia de edición
 * y recorre la tabla. Ver el encabezado: la diferencia medida es de
 * 8,7 ms contra 213 ms con 10 000 nombres.
 *
 * LA EXPRESIÓN DE TRIGRAMAS ES IDÉNTICA A LA INDEXADA en la migración
 * 090. Si difiriera en un `lower`, el índice no entraría y la búsqueda
 * recorrería la tabla sin fallar — exactamente lo que estaba pasando
 * por el `OR` con la distancia.
 */
export function condicionNombreParecido(
  columna: string,
  param: number,
  texto: string,
  conDistancia = false
): string {
  const col = normal(columna);
  const q = normal(`$${param}`);
  const tolerancia = conDistancia ? toleranciaDeDistancia(texto) : 0;

  // SUBCADENA TAMBIÉN, que es como se busca de verdad en un fichero:
  // «luna» tiene que encontrar «Luna Bella», y los trigramas de un
  // nombre corto dentro de uno largo no siempre llegan al umbral.
  const partes = [
    `${col} % ${q}`,
    `${col} LIKE '%' || ${q} || '%'`,
  ];
  if (tolerancia > 0) {
    // `levenshtein_less_equal` corta de entrada cuando ya pasó del
    // máximo: es bastante más barato que `levenshtein` completo, y acá
    // se evalúa fila por fila.
    partes.push(`levenshtein_less_equal(${col}, ${q}, ${tolerancia}) <= ${tolerancia}`);

    // Y PALABRA POR PALABRA, que es el caso que de verdad aparece en el
    // mostrador: nadie escribe los tres nombres del cliente. Medido con
    // «Velazquez» contra «Sergio Velásquez Mora»:
    //
    //   similitud de la cadena entera      0.28   <- POR DEBAJO del 0.3
    //   distancia de la cadena entera      3      <- fuera de tolerancia
    //   distancia de la palabra «velasquez»  1    <- acá está
    //
    // Sin esta rama, buscar un apellido con una letra cambiada no
    // encuentra a nadie, y el 0.28 muestra lo fino que era: pasaba o no
    // pasaba por centésimas según cuántos nombres tenga la persona.
    partes.push(
      `EXISTS (SELECT 1 FROM unnest(string_to_array(${col}, ' ')) palabra
                WHERE levenshtein_less_equal(palabra, ${q}, ${tolerancia}) <= ${tolerancia})`
    );
  }
  return `(${partes.join(" OR ")})`;
}

/**
 * El puntaje del parecido, para el `ORDER BY`.
 *
 * **LA COINCIDENCIA EXACTA SIEMPRE PRIMERO**, que es lo que el pedido
 * pide: quien escribe el nombre completo y bien no puede ver tercero al
 * paciente que buscaba. Después el que empieza igual, después la
 * similitud.
 *
 * ---------------------------------------------------------------------
 * UNA PALABRA ENTERA VALE MÁS QUE UN PARECIDO, y antes no
 * ---------------------------------------------------------------------
 *
 * Había solo tres escalones —exacto, empieza igual, similitud— y entre
 * el segundo y el tercero se caía todo lo que importa de un nombre
 * latinoamericano, que es **el apellido**.
 *
 * Medido en Medicavet el 9 de diciembre:
 *
 *   «alvarez» → GUILLERMO ALVAREZ con **0,44**
 *
 * «ALVAREZ» es una palabra entera del nombre y sacaba menos de la mitad
 * del puntaje, porque la similitud trigramática compara la cadena
 * COMPLETA y «guillermo alvarez» tiene el doble de largo que lo buscado.
 * Un apellido completo y bien escrito competía de igual a igual con un
 * error de tipeo en otro nombre.
 *
 * Ahora hay cinco escalones, y los dos nuevos son los que faltaban:
 *
 *   1,00  el nombre completo, igual
 *   0,95  el nombre empieza así
 *   0,90  **una palabra entera es exactamente lo buscado** (el apellido)
 *   0,85  **una palabra empieza así**
 *   …     la similitud, como antes
 *
 * El orden entre 0,90 y 0,85 importa: «mora» tiene que traer primero a
 * MARY ALVAREZ MORA —palabra entera— y después a MORALES.
 */
export function puntajeNombreParecido(columna: string, param: number): string {
  const col = normal(columna);
  const q = normal(`$${param}`);
  return `CASE
            WHEN ${col} = ${q} THEN 1.0
            WHEN ${col} LIKE ${q} || '%' THEN 0.95
            WHEN ${col} LIKE '% ' || ${q} THEN 0.9
            WHEN ${col} LIKE '% ' || ${q} || ' %' THEN 0.9
            WHEN ${col} LIKE '% ' || ${q} || '%' THEN 0.85
            ELSE similarity(${col}, ${q})
          END`;
}

/**
 * CUÁNTO PESA LA MASCOTA FRENTE AL CLIENTE, en un solo lugar.
 *
 * El criterio era «la mascota pesa menos que el cliente», y estaba
 * escrito como `* 0.95` en la búsqueda de propietarios. Con eso una
 * mascota de nombre EXACTO sacaba 1,00 × 0,95 = **0,95**, que es
 * exactamente lo mismo que un cliente cuyo nombre EMPIEZA con lo
 * buscado. Empate, y el desempate era alfabético.
 *
 * Medido: buscar «ana» en Medicavet devolvía primero a **AUGUSTO
 * ALCIDES VALERIO RODRIGUEZ** —dueño de una mascota que empieza con
 * «Ana»— y después a **ANA BEATRIZ MOYA**. Es el mismo defecto que
 * Miguel reportó con «Sora» trayendo dueños «Mora».
 *
 * Con 0,8 la mascota queda por debajo de cualquier coincidencia de
 * palabra entera del cliente (0,90) y por encima de un parecido flojo,
 * que es el orden que corresponde: quien escribe un nombre de persona
 * busca a la persona, y quien escribe un nombre de mascota que ningún
 * cliente tiene igual sigue encontrando la mascota.
 */
export const PESO_DE_LA_MASCOTA = 0.8;

/**
 * UN TELÉFONO SE BUSCA POR DÍGITOS, NO POR TEXTO.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE CIERRA
 * ---------------------------------------------------------------------
 *
 * La búsqueda de clientes y el fichero de pacientes comparaban
 * `telefono LIKE $1 || '%'`. Medido en Medicavet el 9 de diciembre: los
 * teléfonos están guardados **con el prefijo del país**:
 *
 *     AABUNDIA SRL   tel +50660164417
 *
 * Así que buscar «60164417» —los ocho dígitos que la recepcionista tiene
 * en la pantalla del teléfono— no encontraba **nada**. Lo único que
 * funcionaba era escribir «+506» primero, que nadie hace.
 *
 * Y al revés también: una clínica que guarde «8016-4417» con guion no
 * encuentra «80164417».
 *
 * ---------------------------------------------------------------------
 * LA REGLA
 * ---------------------------------------------------------------------
 *
 * Se quitan los no-dígitos de los dos lados y se compara que el número
 * guardado **termine** con lo buscado —que cubre el prefijo de país— o
 * que **empiece** con lo buscado —que cubre al que escribe el número
 * completo con código—.
 *
 * NO ES «CONTIENE», y la diferencia importa: «4417» dentro de
 * «+50644174417» no es ese teléfono, es una casualidad. Terminar o
 * empezar son las dos formas en que un número de verdad se escribe de
 * menos.
 *
 * DESDE CUATRO DÍGITOS. Con menos, cualquier cosa coincide con media
 * clínica y el resultado es ruido.
 */
export function condicionTelefonoPorDigitos(columna: string, param: number): string {
  const col = `regexp_replace(COALESCE(${columna}, ''), '[^0-9]', '', 'g')`;
  const q = `regexp_replace($${param}, '[^0-9]', '', 'g')`;
  return `(length(${q}) >= 4
           AND ${col} <> ''
           AND (${col} LIKE '%' || ${q} OR ${col} LIKE ${q} || '%'))`;
}

/**
 * Lo mismo para la identificación. Es otra función y no la misma con
 * otro nombre porque **la regla es distinta**: una cédula se escribe
 * entera o desde el principio, nunca desde el final —nadie busca a
 * alguien por los últimos cuatro dígitos de su cédula—, y «termina con»
 * traería cualquier cédula que acabe igual.
 */
export function condicionIdentificacionPorDigitos(columna: string, param: number): string {
  const col = `regexp_replace(COALESCE(${columna}, ''), '[^0-9]', '', 'g')`;
  const q = `regexp_replace($${param}, '[^0-9]', '', 'g')`;
  return `(length(${q}) >= 4 AND ${col} <> '' AND ${col} LIKE ${q} || '%')`;
}
