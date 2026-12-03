// ---------------------------------------------------------------------
// LA ORTOGRAFÍA DE LOS TEXTOS QUE VE EL USUARIO.
//
// Una sola lista de palabras y un solo recorrido, usados por el
// verificador (`verificar_ortografia_textos.ts`) y por el corrector
// (`corregir_ortografia.ts`). Si fueran dos listas, el corrector
// arreglaría un conjunto y el verificador exigiría otro, y la diferencia
// no rompería nada visible: el defecto de siempre.
//
// POR QUÉ ESTO EXISTE (2026-12-02). La explicación de «Salud del
// negocio» que ve el usuario decía «La lectura de fondo de la clinica,
// ano por ano». **«Ano» no es «año»**, y en un producto para una clínica
// eso no es un detalle de estilo. El patrón venía de escribir el código
// con un teclado o un canal que se comía los acentos, y estaba repartido
// por explicaciones, mensajes, errores y pantallas.
//
// ---------------------------------------------------------------------
// LO QUE ESTA LISTA NO HACE, a propósito
// ---------------------------------------------------------------------
//
// NO corrige las palabras AMBIGUAS: `esta`/`está`, `si`/`sí`,
// `que`/`qué`, `como`/`cómo`, `donde`/`dónde`, `mas`/`más`, `el`/`él`,
// `tu`/`tú`, `mi`/`mí`, `se`/`sé`, `aun`/`aún`. Las dos formas existen y
// cuál va depende de la frase: «esta pantalla» y «la agenda está vacía»
// son las dos correctas. Una lista de palabras no puede decidir eso, y
// una corrección automática que se equivoca en la mitad de los casos es
// peor que el problema.
//
// Para esas hay un puñado de FRASES completas —«Donde esta», «Que tan»—
// que sí son decidibles, y están abajo.
// ---------------------------------------------------------------------

/**
 * Palabras cuya forma sin tilde (o sin eñe) **no existe** en castellano
 * o no se usa nunca en este producto. Clave: lo que se encuentra; valor:
 * lo que va.
 */
export const PALABRAS: Record<string, string> = {
  // --- La eñe -------------------------------------------------------
  ano: "año",
  anos: "años",
  manana: "mañana",
  mananas: "mañanas",
  pequeno: "pequeño",
  pequena: "pequeña",
  pequenos: "pequeños",
  pequenas: "pequeñas",
  nino: "niño",
  ninos: "niños",
  senal: "señal",
  senales: "señales",
  senor: "señor",
  senora: "señora",
  diseno: "diseño",
  disenos: "diseños",
  tamano: "tamaño",
  tamanos: "tamaños",
  dueno: "dueño",
  duena: "dueña",
  duenos: "dueños",
  duenas: "dueñas",
  companero: "compañero",
  companeros: "compañeros",
  companía: "compañía",
  manana_: "mañana",
  engano: "engaño",
  danino: "dañino",
  dano: "daño",
  danos: "daños",
  extrano: "extraño",
  acompana: "acompaña",
  acompanan: "acompañan",
  ensenar: "enseñar",
  ensena: "enseña",
  ensenan: "enseñan",
  cumpleanos: "cumpleaños",

  // --- Sustantivos y adjetivos frecuentes ---------------------------
  clinica: "clínica",
  clinicas: "clínicas",
  clinico: "clínico",
  clinicos: "clínicos",
  medico: "médico",
  medica: "médica",
  medicos: "médicos",
  medicas: "médicas",
  numero: "número",
  numeros: "números",
  telefono: "teléfono",
  telefonos: "teléfonos",
  diagnostico: "diagnóstico",
  diagnosticos: "diagnósticos",
  analisis: "análisis",
  informacion: "información",
  categoria: "categoría",
  categorias: "categorías",
  periodo: "período",
  periodos: "períodos",
  retencion: "retención",
  captacion: "captación",
  atencion: "atención",
  seccion: "sección",
  configuracion: "configuración",
  configuraciones: "configuraciones",
  facturacion: "facturación",
  notificacion: "notificación",
  cancelacion: "cancelación",
  reprogramacion: "reprogramación",
  autorizacion: "autorización",
  verificacion: "verificación",
  sincronizacion: "sincronización",
  reconciliacion: "reconciliación",
  conexion: "conexión",
  direccion: "dirección",
  identificacion: "identificación",
  prescripcion: "prescripción",
  descripcion: "descripción",
  desparasitacion: "desparasitación",
  vacunacion: "vacunación",
  aplicacion: "aplicación",
  operacion: "operación",
  habitacion: "habitación",
  poblacion: "población",
  proyeccion: "proyección",
  comparacion: "comparación",
  conciliacion: "conciliación",
  devolucion: "devolución",
  anulacion: "anulación",
  aprobacion: "aprobación",
  asignacion: "asignación",
  actualizacion: "actualización",
  activacion: "activación",
  importacion: "importación",
  exportacion: "exportación",
  migracion: "migración",
  validacion: "validación",
  observacion: "observación",
  indicacion: "indicación",
  evolucion: "evolución",
  presion: "presión",
  sesion: "sesión",
  dia: "día",
  dias: "días",
  ultimo: "último",
  ultima: "última",
  ultimos: "últimos",
  ultimas: "últimas",
  proximo: "próximo",
  proxima: "próxima",
  proximos: "próximos",
  proximas: "próximas",
  practico: "práctico",
  practica: "práctica",
  practicas: "prácticas",
  rapido: "rápido",
  rapida: "rápida",
  rapidos: "rápidos",
  rapidas: "rápidas",
  automatico: "automático",
  automatica: "automática",
  automaticos: "automáticos",
  automaticas: "automáticas",
  basico: "básico",
  basica: "básica",
  basicos: "básicos",
  basicas: "básicas",
  publico: "público",
  publica: "pública",
  publicos: "públicos",
  publicas: "públicas",
  unico: "único",
  unica: "única",
  unicos: "únicos",
  unicas: "únicas",
  minimo: "mínimo",
  minima: "mínima",
  minimos: "mínimos",
  minimas: "mínimas",
  maximo: "máximo",
  maxima: "máxima",
  maximos: "máximos",
  maximas: "máximas",
  metodo: "método",
  metodos: "métodos",
  credito: "crédito",
  creditos: "créditos",
  debito: "débito",
  codigo: "código",
  codigos: "códigos",
  articulo: "artículo",
  articulos: "artículos",
  calculo: "cálculo",
  calculos: "cálculos",
  parametro: "parámetro",
  parametros: "parámetros",
  margen_: "margen",
  historico: "histórico",
  historica: "histórica",
  historicos: "históricos",
  historicas: "históricas",
  electronico: "electrónico",
  electronica: "electrónica",
  electronicos: "electrónicos",
  electronicas: "electrónicas",
  energia: "energía",
  farmacia_: "farmacia",
  quirurgico: "quirúrgico",
  quirurgica: "quirúrgica",
  clinicamente: "clínicamente",
  tecnico: "técnico",
  tecnica: "técnica",
  tecnicos: "técnicos",
  tecnicas: "técnicas",
  economico: "económico",
  economica: "económica",
  estadistica: "estadística",
  estadisticas: "estadísticas",
  grafico: "gráfico",
  graficos: "gráficos",
  linea_: "línea",
  numerico: "numérico",
  numerica: "numérica",
  dolar: "dólar",
  dolares: "dólares",
  util: "útil",
  utiles: "útiles",
  facil: "fácil",
  faciles: "fáciles",
  dificil: "difícil",
  dificiles: "difíciles",
  debil: "débil",
  movil: "móvil",
  moviles: "móviles",
  version: "versión",
  razon: "razón",
  tambien: "también",
  despues: "después",
  aqui: "aquí",
  ahi: "ahí",
  alli: "allí",
  asi_: "así",
  segun: "según",
  ademas: "además",
  quizas: "quizás",
  jamas: "jamás",
  atras: "atrás",
  detras: "detrás",
  adios: "adiós",
  avion: "avión",
  camion: "camión",
  reves: "revés",
  interes: "interés",
  ingles: "inglés",
  espanol: "español",
  vera: "verá",
  veran: "verán",
  podria: "podría",
  podrian: "podrían",
  seria: "sería",
  serian: "serían",
  habria: "habría",
  tendria: "tendría",
  deberia: "debería",
  deberian: "deberían",
  queria: "quería",
  hacia_: "hacía",
  tenia: "tenía",
  tenian: "tenían",
  habia: "había",
  habian: "habían",
  sera: "será",
  seran: "serán",
  estara: "estará",
  estaran: "estarán",
  quedara: "quedará",
  quedaran: "quedarán",
  dira: "dirá",
  diran: "dirán",
  hara: "hará",
  haran: "harán",
  pondra: "pondrá",
  podra: "podrá",
  podran: "podrán",
  vendra: "vendrá",
  saldra: "saldrá",
  saldran: "saldrán",
  tendra: "tendrá",
  tendran: "tendrán",
  llegara: "llegará",
  aparecera: "aparecerá",
  apareceran: "aparecerán",
  volvera: "volverá",
  cuantos: "cuántos",
  cuantas: "cuántas",
  cuanto_: "cuánto",
  cuan: "cuán",
  quien_: "quién",
  quienes_: "quiénes",
  por_que: "por qué",
  asociacion: "asociación",
  compania: "compañía",
  companias: "compañías",
  garantia: "garantía",
  garantias: "garantías",
  mercancia: "mercancía",
  mercancias: "mercancías",
  farmacologico: "farmacológico",
  farmacologica: "farmacológica",
  patologia: "patología",
  patologias: "patologías",
  cirugia: "cirugía",
  cirugias: "cirugías",
  radiografia: "radiografía",
  radiografias: "radiografías",
  ecografia: "ecografía",
  ecografias: "ecografías",
  anestesia_: "anestesia",
  terapia_: "terapia",
  alergia_: "alergia",
  sintoma: "síntoma",
  sintomas: "síntomas",
  cronico: "crónico",
  cronica: "crónica",
  cronicos: "crónicos",
  cronicas: "crónicas",
};

/**
 * Las frases donde una palabra ambigua SÍ se puede decidir.
 *
 * Son las interrogativas y exclamativas, que es donde la tilde cambia el
 * significado y la forma sin tilde nunca es la correcta.
 */
export const FRASES: Array<[RegExp, string]> = [
  [/\bDonde esta\b/g, "Dónde está"],
  [/\bdonde esta el problema\b/gi, "dónde está el problema"],
  [/\bQue tan\b/g, "Qué tan"],
  [/\bQue significa\b/g, "Qué significa"],
  [/\bQue pasa\b/g, "Qué pasa"],
  [/\bQue hacer\b/g, "Qué hacer"],
  [/\bComo se lee\b/g, "Cómo se lee"],
  [/\bComo va\b/g, "Cómo va"],
  [/\bCuando\b(?=\s+se\s+usa)/g, "Cuándo"],
  [/\bcuanto mas\b/gi, "cuánto más"],
];

/** Palabras que NO se tocan aunque parezcan: son ambiguas de verdad. */
export const AMBIGUAS = new Set([
  "esta",
  "este",
  "si",
  "que",
  "como",
  "donde",
  "cuando",
  "mas",
  "el",
  "tu",
  "mi",
  "se",
  "aun",
  "solo",
  "te",
  "de",
]);

/**
 * Las claves que terminan en `_` son palabras CORRECTAS que están en el
 * mapa solo para que nadie las agregue por error: el sufijo las saca de
 * la búsqueda.
 */
export function palabrasBuscables(): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const [k, v] of Object.entries(PALABRAS)) {
    if (k.endsWith("_")) continue;
    if (AMBIGUAS.has(k)) continue;
    // UNA ENTRADA QUE NO CAMBIA NADA ES UN ERROR DE LA LISTA, no una
    // palabra a corregir. Me pasó con los plurales de «-ción»:
    // «atención» lleva tilde y «atenciones» NO, y haberlos puesto a los
    // dos hizo que el verificador marcara 95 textos correctos. Se
    // descarta acá y no en silencio: si alguien agrega una igual, el
    // chequeo sigue teniendo sentido.
    if (k === v) continue;
    salida[k] = v;
  }
  return salida;
}

/** Respeta las mayúsculas del original: `Ano` → `Año`, `ANO` → `AÑO`. */
export function conLaMismaCaja(original: string, corregida: string): string {
  if (original === original.toUpperCase() && original.length > 1) return corregida.toUpperCase();
  if (original[0] === original[0].toUpperCase()) {
    return corregida[0].toUpperCase() + corregida.slice(1);
  }
  return corregida;
}

/**
 * Los trozos de un archivo que SON texto para el usuario.
 *
 * Qué cuenta y qué no, y por qué:
 *
 *   · **cadenas con espacio**: una cadena de una sola palabra
 *     —`"clinica"`, `"medico"`— casi siempre es una CLAVE (un valor de
 *     un enum, el nombre de un módulo, un `tipo`), y cambiarla rompe
 *     comparaciones en silencio. Las frases tienen espacios;
 *   · **texto JSX suelto** (`<p>Donde esta…</p>`), que no está entre
 *     comillas y es lo más visible de todo;
 *   · **nunca**: SQL, nombres de clase de Tailwind, rutas de import,
 *     URLs y expresiones regulares.
 */
export interface TrozoDeTexto {
  texto: string;
  /** Desplazamiento dentro del archivo, para poder reemplazar. */
  desde: number;
  hasta: number;
}

const SQL = /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|FROM|WHERE|JOIN|GROUP BY|ORDER BY)\b/;
const CLASES = /(^|\s)(text-|bg-|border-|flex|grid|rounded|px-|py-|mt-|mb-|gap-|w-|h-|min-|max-)/;

/** La línea en la que cae un desplazamiento. */
function lineaDe(fuente: string, pos: number): string {
  const desde = fuente.lastIndexOf("\n", pos) + 1;
  const hasta = fuente.indexOf("\n", pos);
  return fuente.slice(desde, hasta === -1 ? undefined : hasta);
}

/**
 * LO QUE DELATA QUE UNA CADENA ES CÓDIGO Y NO TEXTO.
 *
 * Aprendido a la mala: la primera pasada del corrector acentuó claves de
 * objeto y columnas dentro de SQL que no tenían ninguna palabra clave de
 * SQL cerca (`pr.categoria = $4`, `s.medico_id = $1::uuid`). Filtrar por
 * palabras de SQL no alcanza; lo que alcanza es la FORMA:
 *
 *   · `$1`, `$2`  — parámetros de una consulta;
 *   · `::`        — un cast de Postgres;
 *   · `algo_cosa` — un identificador con guión bajo;
 *   · `x.y`       — una propiedad o una columna calificada;
 *   · `=`         — una asignación o una comparación.
 *
 * Una frase para una persona no tiene nada de eso. El costo de esta
 * regla es que alguna frase con un `=` adentro no se corrige sola, y
 * eso es infinitamente más barato que romper una consulta.
 */
const HUELE_A_CODIGO = /\$\d|::|\b[a-z]+_[a-z]+\b|\b[a-z]+\.[a-z]+\b|=/;

/**
 * UNA LISTA DE COLUMNAS NO ES UNA FRASE.
 *
 * `"id, nombre, codigo, orden, activo"` no tiene `$1`, ni `::`, ni
 * guiones bajos, ni puntos, ni `=`: pasaba todas las pruebas de arriba
 * y la corrección le puso la tilde a «codigo». Eso rompió el catálogo
 * de unidades de medida en producción —«column "código" does not
 * exist»— y nadie lo vio hasta que Miguel abrió la pantalla.
 *
 * La forma que la delata es la ÚNICA que tiene: tres o más palabras
 * sueltas en minúscula separadas por comas, sin verbo, sin artículos y
 * sin mayúscula inicial. Una frase en castellano con tres comas tiene
 * al menos un «de», un «la» o un «y».
 */
const PALABRA_SUELTA = "[a-z][a-z0-9_]*";
const ES_LISTA_DE_COLUMNAS = new RegExp(
  `^\\s*${PALABRA_SUELTA}(\\s*,\\s*${PALABRA_SUELTA}){2,}\\s*$`
);

export function trozosDeTexto(fuente: string, esTsx = true): TrozoDeTexto[] {
  const salida: TrozoDeTexto[] = [];

  // 1. Cadenas entre comillas (simples, dobles y plantillas).
  const comillas = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m: RegExpExecArray | null;
  while ((m = comillas.exec(fuente)) !== null) {
    // LO QUE SE SACA ANTES DE MIRAR, porque no es texto:
    //   · `${…}` es CÓDIGO —`${info.medico_nombre}` es una propiedad, no
    //     una palabra mal escrita—;
    //   · `{{…}}` son los marcadores de las plantillas del CRM
    //     (`{{clinica}}`): cambiarlos rompería el reemplazo.
    // Los dos llenaban el informe de falsos positivos que tapaban los
    // de verdad.
    const contenido = m[2].replace(/\$\{[^}]*\}/g, " ").replace(/\{\{[^}]*\}\}/g, " ");
    if (!contenido.includes(" ")) continue; // una palabra sola es una clave
    if (SQL.test(contenido)) continue;
    // UN CONTRATO JSON NO ES TEXTO. Los prompts del asesor llevan el
    // formato de respuesta adentro (`"periodo":"mes|trimestre"`), y
    // ponerle tilde a esa clave rompería el parseo de la respuesta del
    // modelo sin que falle nada en la compilación.
    if (/"\s*:\s*"/.test(contenido)) continue;
    if (CLASES.test(contenido)) continue;
    if (contenido.startsWith("/") || contenido.startsWith("http")) continue;
    if (HUELE_A_CODIGO.test(contenido)) continue;
    if (ES_LISTA_DE_COLUMNAS.test(contenido)) continue;
    // SI QUEDA UN PEDAZO DE INTERPOLACIÓN, la cadena no se leyó entera:
    // una plantilla con comillas adentro engaña a cualquier expresión
    // regular, y lo que quedó en la mano es un trozo de código. Mejor
    // no mirarlo que mirarlo mal.
    if (contenido.includes("${") || contenido.includes("}")) continue;
    salida.push({ texto: contenido, desde: m.index + 1, hasta: m.index + 1 + contenido.length });
  }

  // 2. Texto JSX suelto: lo que hay entre `>` y `<` en la misma línea.
  //
  // SOLO EN `.tsx`, Y NUNCA EN UNA LÍNEA CON `=>`. En TypeScript normal
  // el `>` de una función flecha abre un «texto» que termina en el
  // primer `<` que aparezca, y lo de en medio es CÓDIGO. Con la regla
  // suelta, la primera pasada del corrector convirtió la clave de un
  // objeto en `paquete_sesión_programada` y una condición de SQL en
  // `pr.categoría = $4`: dos defectos que yo mismo iba a introducir
  // para arreglar una falta de ortografía. Lo vi en el diff, antes de
  // commitear, y la pasada entera se revirtió.
  if (esTsx) {
    const jsx = />([^<>{}\n]{4,})</g;
    while ((m = jsx.exec(fuente)) !== null) {
      const contenido = m[1];
      if (!/[a-záéíóúñ]/i.test(contenido)) continue;
      if (lineaDe(fuente, m.index).includes("=>")) continue;
      if (HUELE_A_CODIGO.test(contenido)) continue;
      salida.push({ texto: contenido, desde: m.index + 1, hasta: m.index + 1 + contenido.length });
    }
  }

  return salida;
}

export interface Hallazgo {
  palabra: string;
  correcta: string;
  contexto: string;
}

/** Las palabras mal escritas de un trozo de texto. */
export function hallazgosEn(texto: string): Hallazgo[] {
  const salida: Hallazgo[] = [];
  const mapa = palabrasBuscables();
  // LAS PALABRAS PEGADAS A UN `_`, A UN `.` O A UNA `/` SON PARTE DE UN
  // IDENTIFICADOR O DE UNA RUTA, no palabras:
  // `receptor_numero_identificacion` es una columna, `informe_del_medico`
  // es una etiqueta del prompt y `dist/operacion/migracionDigitalVet.js`
  // es un camino de archivo. Sin esta regla el verificador pedía
  // acentuarlas, y acentuar una ruta rompe el comando que alguien va a
  // copiar y pegar. Lo aprendí corrigiéndolas y teniendo que deshacerlo.
  const palabras = [...texto.matchAll(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g)].filter((m) => {
    const antes = texto[m.index! - 1] ?? "";
    const despues = texto[m.index! + m[0].length] ?? "";
    return !"_./".includes(antes) && !"_./".includes(despues);
  }).map((m) => m[0]);
  for (const p of palabras) {
    const correcta = mapa[p.toLowerCase()];
    if (!correcta) continue;
    salida.push({
      palabra: p,
      correcta: conLaMismaCaja(p, correcta),
      contexto: texto.length > 90 ? `${texto.slice(0, 90)}…` : texto,
    });
  }
  for (const [patron] of FRASES) {
    const copia = new RegExp(patron.source, patron.flags);
    const encontrada = copia.exec(texto);
    if (encontrada) {
      salida.push({
        palabra: encontrada[0],
        correcta: "(frase con tilde)",
        contexto: texto.length > 90 ? `${texto.slice(0, 90)}…` : texto,
      });
    }
  }
  return salida;
}

/**
 * El mismo texto, con las tildes y las eñes puestas.
 *
 * SALTA LAS INTERPOLACIONES Y LOS MARCADORES: `${p.codigo}` y
 * `{{clinica}}` son código y marcadores de plantilla, y «corregirlos»
 * rompería la propiedad o el reemplazo. La corrección se aplica solo a
 * lo que hay entre medio, que es lo que una persona lee.
 */
export function corregirTrozo(crudo: string): string {
  const mapa = palabrasBuscables();
  const partes = crudo.split(/(\$\{[^}]*\}|\{\{[^}]*\}\})/g);
  const corregidas = partes.map((parte, i) => {
    // Las impares son las interpolaciones capturadas por el `split`.
    if (i % 2 === 1) return parte;
    let salida = parte.replace(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g, (palabra) => {
      const correcta = mapa[palabra.toLowerCase()];
      return correcta ? conLaMismaCaja(palabra, correcta) : palabra;
    });
    for (const [patron, reemplazo] of FRASES) {
      salida = salida.replace(new RegExp(patron.source, patron.flags), reemplazo);
    }
    return salida;
  });
  return corregidas.join("");
}
