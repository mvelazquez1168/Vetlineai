import paleta from "./paleta-datos.json";

// ---------------------------------------------------------------------
// Paleta de datos y color por línea de negocio.
//
// Los HEX viven en `paleta-datos.json`, no acá: los necesitan tres
// consumidores (tailwind.config.js para emitir los tokens, este archivo
// para los charts y las leyendas, y el verificador que los mide) y un
// valor en tres lugares es un valor que va a divergir. El JSON es la
// fuente; este archivo le pone nombre y significado.
//
// CÓMO SE ELIGIERON, porque no fue a ojo. Un primer intento a mano (una
// escalera de L* con tonos repartidos cada 36°) lo rechazó el propio
// verificador: ocho pares se confundían entre sí o con un semántico —
// `datos-9` quedaba a ΔE2000 10.9 del `accent` y `datos-10` a 10.9 del
// `success`. Así que los diez salen de una búsqueda en espacio LCh
// (`scripts/verificar-paleta-datos.mjs` los mide; la búsqueda fue un
// script descartable) que maximiza la PEOR separación perceptual sujeta
// a las restricciones duras:
//
//   - Contraste contra `surface` (#FFFFFF) y `background` (#FAF7F2): el
//     mínimo es 3:1 (WCAG 1.4.11, objetos gráficos que no son texto).
//     El peor de los diez queda en 3.39:1 sobre blanco y 3.17:1 sobre
//     el crema.
//   - Luminosidad creciente y monótona, de 0.032 a 0.260. Es lo que pide
//     la guía rectora: que se distingan también en escala de grises, no
//     solo por tono.
//   - CIEDE2000 >= 24 contra `success`, `warning`, `error` y `accent`:
//     los semánticos quedan reservados para estados y ninguna categoría
//     se les puede parecer.
//   - CIEDE2000 entre pares: 18.7 en el peor caso.
//
// EL TECHO MEDIDO, que vale conocer antes de agregar un color: exigir
// 3:1 contra BLANCO acota la luminosidad útil a L* <= 58 aprox., y
// dentro de esa banda la cantidad de colores y la separación posible se
// pelean. Medido con la misma búsqueda:
//
//      8 colores  ->  peor ΔE2000 22.6
//      9 colores  ->  peor ΔE2000 20.4
//     10 colores  ->  peor ΔE2000 18.7
//
// Los tres valores están muy por encima del umbral de percepción (~2.3)
// y del "son colores distintos" (~10). Se eligió 10 porque cada línea de
// negocio tiene que tener su color fijo (guía §3) y con 8 dos líneas
// compartirían color en el chart principal. Si algún día se prefiere el
// margen extra, bajar a 8 es una decisión informada por esa tabla.
// ---------------------------------------------------------------------

/**
 * Los diez colores de la paleta categórica, en orden de luminosidad
 * creciente. Usalos en ESE orden cuando las categorías no tienen un
 * color propio asignado (ej. top de productos): así dos series contiguas
 * siempre difieren lo más posible.
 */
export const PALETA_DATOS = [
  paleta.datos1,
  paleta.datos2,
  paleta.datos3,
  paleta.datos4,
  paleta.datos5,
  paleta.datos6,
  paleta.datos7,
  paleta.datos8,
  paleta.datos9,
  paleta.datos10,
] as const;

/**
 * Las líneas de negocio de la clínica (guía rectora, sección 3). Es la
 * dimensión sobre la que se construyen los dashboards y las
 * correlaciones.
 *
 * El orden de esta lista NO es cosmético: es el que usa el color fijo de
 * abajo, así que cambiarlo le cambia el color a todas las líneas en todas
 * las pantallas. Agregue al final.
 */
export const LINEAS_NEGOCIO = [
  "consulta",
  "cirugia",
  "hospitalizacion",
  "laboratorio",
  "imagen",
  "farmacia",
  "pet_shop",
  "grooming",
  "hotel",
  "vacunacion",
] as const;

export type LineaNegocio = (typeof LINEAS_NEGOCIO)[number];

/**
 * Etiqueta visible de cada línea. Vive junto al color por el mismo
 * motivo: una leyenda necesita las dos cosas, y tener la etiqueta en
 * cada pantalla es la forma de que una diga "Pet shop" y otra "Petshop".
 */
/**
 * EL CODIGO Y LA ETIQUETA DE UN CARGO SIN LINEA.
 *
 * Decision de Miguel del 15/12. Habia NUEVE copias de este texto y no
 * coincidian: «Sin linea asignada» en cuatro lugares, «Sin linea» en
 * otros cuatro y «sin linea asignada» en uno. Nadie lo iba a notar,
 * porque cada pantalla se ve por separado.
 *
 * El CODIGO sigue siendo `sin_linea` --esta en las consultas del
 * backend-- y la ETIQUETA es la palabra que se pidio.
 */
export const SIN_LINEA = "sin_linea";
export const ETIQUETA_SIN_LINEA = "Sin clasificar";

/**
 * El nombre de una linea de negocio para mostrar.
 *
 * UNA SOLA FUNCION para las siete pantallas que agrupan por linea. Un
 * codigo que no este en el catalogo se muestra tal cual: inventarle un
 * nombre esconderia que llego algo que no conocemos.
 */
export function etiquetaDeLinea(linea: string | null | undefined): string {
  if (!linea || linea === SIN_LINEA) return ETIQUETA_SIN_LINEA;
  return ETIQUETA_LINEA_NEGOCIO[linea as LineaNegocio] ?? linea;
}

export const ETIQUETA_LINEA_NEGOCIO: Record<LineaNegocio, string> = {
  consulta: "Consulta",
  cirugia: "Cirugía",
  hospitalizacion: "Hospitalización",
  laboratorio: "Laboratorio",
  imagen: "Imagen",
  farmacia: "Farmacia",
  pet_shop: "Pet shop",
  grooming: "Grooming",
  hotel: "Hotel",
  vacunacion: "Vacunación",
};

/**
 * EL MAPA. Un solo lugar donde una línea de negocio tiene su color, y lo
 * usan charts, badges y leyendas por igual: la consulta es del mismo
 * color en todas las pantallas.
 *
 * Son 10 líneas y 10 colores, uno por línea. La guía pedía una paleta de
 * 8; con 8 colores dos líneas tendrían que compartir, y las dos
 * aparecerían juntas en el primer chart de ingresos por línea, que es
 * justamente el chart principal. Se extendió a 10 y queda reportado.
 */
export const COLOR_LINEA_NEGOCIO: Record<LineaNegocio, string> = {
  consulta: paleta.datos1,
  cirugia: paleta.datos2,
  hospitalizacion: paleta.datos3,
  laboratorio: paleta.datos4,
  imagen: paleta.datos5,
  farmacia: paleta.datos6,
  pet_shop: paleta.datos7,
  grooming: paleta.datos8,
  hotel: paleta.datos9,
  vacunacion: paleta.datos10,
};

/**
 * Color de una línea de negocio, tolerante a un valor que no esté en la
 * lista (puede venir de la base). Devuelve un gris neutro en vez de
 * `undefined`: un chart con un `fill` vacío se dibuja invisible, y eso
 * se ve como "no hay datos" en vez de como "falta mapear esta línea".
 */
export const COLOR_LINEA_DESCONOCIDA = "#5A6B82"; // = text-muted

export function colorDeLinea(linea: string): string {
  return COLOR_LINEA_NEGOCIO[linea as LineaNegocio] ?? COLOR_LINEA_DESCONOCIDA;
}

// ---------------------------------------------------------------------
// EL TIPO CLÍNICO DE UN PRODUCTO, con su color fijo.
//
// Pedido del 2026-11-27: el chip «Marcar sugeridos: vacuna» y la
// etiqueta «QUIZÁ VACUNA» de la fila tienen que ser del MISMO color,
// para que se correspondan de un vistazo. Si cada uno eligiera el suyo,
// la correspondencia habría que deducirla leyendo.
//
// Van acá y no en la pantalla por la misma razón que las líneas de
// negocio: un mapa, y lo usan el chip, la etiqueta y cualquier chart que
// agrupe por tipo.
//
// SE ELIGEN CINCO DE LOS DIEZ, salteados (1, 3, 5, 7, 9), para que la
// separación perceptual entre ellos sea mayor que la del peor par de la
// paleta completa: son cinco cosas que se miran juntas en la misma
// lista.
// ---------------------------------------------------------------------

export const TIPOS_CLINICOS = [
  "vacuna",
  "antiparasitario",
  "medicamento",
  "insumo",
  "otro",
] as const;

export type TipoClinicoProducto = (typeof TIPOS_CLINICOS)[number];

export const COLOR_TIPO_CLINICO: Record<TipoClinicoProducto, string> = {
  vacuna: paleta.datos1,
  antiparasitario: paleta.datos3,
  medicamento: paleta.datos5,
  insumo: paleta.datos7,
  otro: paleta.datos9,
};

export const ETIQUETA_TIPO_CLINICO: Record<TipoClinicoProducto, string> = {
  vacuna: "Vacuna",
  antiparasitario: "Antiparasitario",
  medicamento: "Medicamento",
  insumo: "Insumo",
  otro: "Otro",
};

export function colorDeTipoClinico(tipo: string | null | undefined): string {
  if (!tipo) return COLOR_LINEA_DESCONOCIDA;
  return COLOR_TIPO_CLINICO[tipo as TipoClinicoProducto] ?? COLOR_LINEA_DESCONOCIDA;
}

/**
 * Color de la categoría número `indice` cuando no hay un color fijo.
 * Cicla por la paleta — con más de 10 categorías en un mismo chart el
 * color deja de identificar nada, así que si esto cicla es señal de que
 * el chart necesita agrupar en "otros", no más colores.
 */
export function colorPorIndice(indice: number): string {
  return PALETA_DATOS[indice % PALETA_DATOS.length];
}

// ---------------------------------------------------------------------
// EL COLOR FIJO DE CADA MÉTRICA.
//
// Pedido del 2026-11-27: «color fijo por métrica, desde un solo mapa».
// Hasta hoy los charts de una serie usaban `colorPorIndice(0)`, así que
// el color salía de la POSICIÓN y no de la métrica: los ingresos eran
// `datos1` en el dashboard y `datos1` también la temperatura del
// paciente, y una serie que cambiaba de orden cambiaba de color. Un
// color que depende de la posición no identifica nada.
//
// LA REGLA: si una métrica aparece en más de una pantalla, va acá. Si
// aparece en una sola y no tiene un contrario con el que se la pueda
// confundir, `colorPorIndice` alcanza.
//
// LAS CUATRO SEMÁNTICAS. `ausencias`, `cargos_fugados`, `vencido` y
// `saldo_en_contra` usan
// los colores de estado y no la paleta categórica, a propósito: no son
// una categoría más, son la métrica de algo que salió mal. Es la única
// excepción a la regla de la paleta (que reserva success/warning/error
// para estados), y existe porque acá el estado ES la métrica. Pintar
// «no presentadas» del mismo azul que «citas» obliga a leer la leyenda
// para saber cuál es la mala.
// ---------------------------------------------------------------------

//
// LAS FAMILIAS COMPARTEN COLOR A PROPÓSITO. «Ingresos» y «facturación
// atribuida» son los dos dinero que entra; «citas» y «ocupación» son los
// dos la agenda. Darles un color distinto a cada una gastaría la paleta
// en diferencias que a nadie le importan, y además rompería lo que sí
// importa: que el dinero se vea como dinero en las nueve pantallas donde
// aparece. Lo que NUNCA comparte color es algo que entra con algo que
// sale.
export const COLOR_METRICA: Record<string, string> = {
  // Dinero que entra
  ingresos: paleta.datos1,
  facturacion_atribuida: paleta.datos1,
  // Un tono distinto del ingreso a proposito: son dos cifras, no una.
  facturado_electronicamente: paleta.datos4,
  // Dinero que sale
  gastos: paleta.datos6,
  // Resultado y promedios
  utilidad: paleta.datos3,
  ticket_promedio: paleta.datos8,
  // Lo que está pendiente de cobrar
  saldo: paleta.datos10,
  por_cobrar: paleta.datos10,
  // Agenda
  citas: paleta.datos2,
  ocupacion: paleta.datos2,
  // Clínica
  atenciones: paleta.datos4,
  pacientes_nuevos: paleta.datos5,
  clientes_nuevos: paleta.datos7,
  consumo: paleta.datos9,
  // Signos del paciente — uno por signo, para que las tres tarjetas de
  // tendencia no se vean como la misma medición repetida.
  peso: paleta.datos1,
  temperatura: paleta.datos5,
  condicion_corporal: paleta.datos8,
  // Fidelización y encuestas (§1 de la revisión de la noche del
  // 2026-11-30). Estas ocho métricas NO estaban en el mapa, y por eso
  // el tablero de Fidelización salía casi entero del mismo azul: la
  // pantalla resolvía el color con un `metrica={clave.includes("ingreso")
  // ? "ingresos" : "atenciones"}`, así que ocho tarjetas distintas
  // compartían el color de «atenciones».
  //
  // LOS COLORES SE ELIGIERON PARA QUE NO CHOQUEN DENTRO DE ESA PANTALLA,
  // que es lo que pide la regla: en un grupo de tarjetas, cada una de un
  // color mientras los colores alcancen. Y el dinero sigue siendo el
  // color del dinero: lo recuperado es `ingresos` y lo que cuestan los
  // beneficios es `gastos`.
  // LOS COLORES SE ELIGIERON MIRANDO LA PANTALLA: las nueve tarjetas del
  // tablero de Fidelizacion son `retencion_anual`, `frecuencia`,
  // `regreso_90_con`, `regreso_90_sin`, `en_secuencia`, `recuperados`,
  // `ingreso_recuperado`, `detractores_vencidas` y `nps`, y las nueve
  // reciben un color distinto de la paleta. Las tres restantes
  // —satisfaccion, costo de beneficios, voz— solo salen en la tabla.
  retencion: paleta.datos2,
  frecuencia: paleta.datos8,
  regreso: paleta.datos5,
  regreso_sin: paleta.datos10,
  en_secuencia: paleta.datos4,
  recuperados: paleta.datos3,
  detractores: paleta.datos9,
  nps: paleta.datos7,
  satisfaccion: paleta.datos3,
  voz: paleta.datos9,
  comentarios: paleta.datos4,
  inscripciones: paleta.datos8,
  referidos: paleta.datos6,
  // Las cuatro semánticas. Ver la nota de arriba.
  ausencias: "#B42318", // = error
  cargos_fugados: "#B42318", // = error: es plata que se escapó
  vencido: "#B45309", // = warning
  saldo_en_contra: "#B42318", // = error
};

/**
 * Normaliza el nombre de una métrica a su clave: sin acentos, en
 * minúsculas y con guion bajo. Así la pantalla puede pasar el texto que
 * ya muestra —«No presentadas», «Condición corporal»— sin mantener una
 * segunda lista de claves al lado de las etiquetas.
 */
export function claveDeMetrica(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

/** Los sinónimos que las pantallas ya usan, resueltos a la misma clave. */
const SINONIMOS_METRICA: Record<string, string> = {
  no_presentadas: "ausencias",
  no_presentada: "ausencias",
  inasistencias: "ausencias",
  cobros: "ingresos",
  ventas: "ingresos",
  egresos: "gastos",
  pagos: "gastos",
  condicion: "condicion_corporal",
  // Del 10b. El margen y el resultado operativo son la misma familia que
  // «utilidad», y el costo directo y los fijos son gasto: no se agregan
  // colores nuevos para no multiplicar significados en el mismo tablero.
  // Las claves tal como las nombra el backend del 15a. Se mapean en vez
  // de agregar colores nuevos: «retención anual» y «retención» son la
  // misma medición.
  retencion_anual: "retencion",
  regreso_90_con: "regreso",
  regreso_con_bienvenida: "regreso",
  regreso_90_sin: "regreso_sin",
  detractores_vencidas: "detractores",
  ingreso_recuperado: "ingresos",
  costo_beneficios: "gastos",
  voz_en_plazo: "voz",
  satisfaccion_visita: "satisfaccion",
  margen: "utilidad",
  margen_de_contribucion: "utilidad",
  resultado: "utilidad",
  resultado_operativo: "utilidad",
  costo_directo: "gastos",
  costos_fijos: "gastos",
  costo: "gastos",
  // Del 15b. Un descuento y el ahorro de un paquete son plata que la
  // clinica resigna: misma familia que gasto. Y el pasivo de los
  // paquetes prepagados es plata que se debe, igual que un saldo por
  // cobrar, solo que en el otro sentido: misma familia que saldo.
  descuento: "gastos",
  ahorro: "gastos",
  pasivo: "saldo",
};

/**
 * Color de una métrica por su nombre. Devuelve `undefined` cuando la
 * métrica no está mapeada, para que el chart pueda caer en
 * `colorPorIndice`: un color inventado sería peor que el de la paleta
 * por índice, porque parecería significar algo.
 */
export function colorDeMetrica(nombre: string): string | undefined {
  const clave = claveDeMetrica(nombre);
  return COLOR_METRICA[SINONIMOS_METRICA[clave] ?? clave];
}

// ---------------------------------------------------------------------
// EL RESPALDO: UN COLOR ESTABLE PARA UNA MÉTRICA QUE NO ESTÁ EN EL MAPA
// ---------------------------------------------------------------------
//
// Hasta la revisión de la noche del 2026-11-30, una métrica que no
// estaba en `COLOR_METRICA` dejaba la tarjeta con el primario del tema.
// Eso es correcto para UNA tarjeta y es el defecto reportado para una
// FILA: si cinco métricas de la misma pantalla faltan en el mapa, las
// cinco salen del mismo azul y la fila se lee como cinco veces lo mismo.
//
// El respaldo reparte la paleta por el NOMBRE de la métrica, no por su
// posición en la pantalla. Dos propiedades que importan:
//
//   · ES ESTABLE: la misma métrica cae siempre en el mismo color, acá y
//     en la otra pantalla donde aparezca. Repartir por orden de
//     aparición haría que el color de una métrica cambiara al agregar
//     una tarjeta arriba;
//   · ES DISTINTO, en la práctica, para nombres distintos.
//
// NO REEMPLAZA AL CATÁLOGO, y el verificador de tarjetas lo recuerda: un
// color repartido por nombre no SIGNIFICA nada. Si la métrica importa,
// va en `COLOR_METRICA` con su color elegido.
const DATOS_EN_ORDEN = [
  paleta.datos1,
  paleta.datos2,
  paleta.datos3,
  paleta.datos4,
  paleta.datos5,
  paleta.datos6,
  paleta.datos7,
  paleta.datos8,
  paleta.datos9,
  paleta.datos10,
];

export function colorDeRespaldo(nombre: string): string {
  const clave = claveDeMetrica(nombre);
  let h = 0;
  for (let i = 0; i < clave.length; i += 1) h = (h * 31 + clave.charCodeAt(i)) % 100000;
  return DATOS_EN_ORDEN[h % DATOS_EN_ORDEN.length];
}

/** ¿Esta métrica tiene color elegido, o cae en el respaldo? */
export function metricaEnElCatalogo(nombre: string): boolean {
  return colorDeMetrica(nombre) !== undefined;
}

// ---------------------------------------------------------------------
// EL ÍCONO DE CADA MÉTRICA — §1 de la revisión de la noche.
// ---------------------------------------------------------------------
//
// «El ícono en el círculo de color sólido no se ve en Fidelización ›
// Tablero: las tarjetas solo muestran la franja.» No era un problema de
// contraste: esas tarjetas NO PASABAN `icono`, y el círculo solo se
// dibuja cuando hay uno. Setenta y cuatro tarjetas del sistema estaban
// igual.
//
// Se resuelve donde ya se resuelve el color —en la métrica— y no
// escribiendo un ícono en setenta y cuatro lugares: el mismo dato que
// decide el color decide el dibujo, así que no pueden separarse. Quien
// quiera otro ícono lo pasa explícitamente y gana el suyo.
export const ICONO_METRICA: Record<string, string> = {
  ingresos: "caja",
  facturacion_atribuida: "caja",
  facturado_electronicamente: "comprobante",
  gastos: "caja",
  utilidad: "reportes",
  ticket_promedio: "comprobante",
  saldo: "comprobante",
  citas: "cita",
  ocupacion: "hora",
  atenciones: "clinico",
  pacientes_nuevos: "paciente",
  clientes_nuevos: "propietario",
  consumo: "agente",
  peso: "clinico",
  temperatura: "clinico",
  condicion_corporal: "clinico",
  retencion: "personas",
  frecuencia: "hora",
  regreso: "personas",
  regreso_sin: "personas",
  en_secuencia: "crm",
  recuperados: "propietario",
  detractores: "aviso",
  nps: "campana",
  satisfaccion: "check",
  voz: "chat",
  comentarios: "chat",
  inscripciones: "crm",
  referidos: "personas",
  ausencias: "aviso",
  cargos_fugados: "aviso",
  vencido: "aviso",
  saldo_en_contra: "aviso",
};

export function iconoDeMetrica(nombre: string): string | undefined {
  const clave = claveDeMetrica(nombre);
  return ICONO_METRICA[SINONIMOS_METRICA[clave] ?? clave];
}
