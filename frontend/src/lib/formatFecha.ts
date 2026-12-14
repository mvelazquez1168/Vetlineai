// Zona horaria de referencia para vistas que no tienen un tenant activo
// (ej. Base de Conocimiento en Platform Admin, que no pertenece a ninguna
// clínica) — coincide con el default de tenants.zona_horaria en el backend.
export const ZONA_HORARIA_PLATAFORMA = "America/Costa_Rica";

/**
 * Único punto de formateo de fecha/hora del frontend. Nunca concatenar
 * strings ni usar toLocaleDateString/toLocaleTimeString sueltos — todos
 * pasan por acá, con una zona horaria explícita (nunca implícita/UTC).
 */
const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * «AAAA-MM-DD HH:MM[:SS][zona]» — con ESPACIO en vez de «T».
 *
 * Es lo que devuelve Postgres al convertir un `timestamp` a texto, y lo
 * que llega en varias respuestas de la API.
 */
const CON_ESPACIO = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(.*)$/;

/**
 * El desfase «+00» o «-06» SIN MINUTOS, al final.
 *
 * Postgres lo escribe así al pasar un `timestamptz` a texto, y NO ES ISO
 * VÁLIDO: el estándar pide «+00:00». Safari lo rechaza, y V8 también
 * --probado-- en cuanto el separador es «T». O sea que normalizar el
 * espacio a «T» sin tocar el desfase ROMPE lo que antes funcionaba en
 * Chrome. Son los dos arreglos o ninguno.
 *
 * EXIGE QUE HAYA HORA ANTES. Sin el `\d{2}:\d{2}` adelante, este patrón
 * se come el día de una fecha de calendario: «2022-02-08» terminaba como
 * «2022-02:00». Lo encontré probando la normalización con casos reales,
 * no leyéndola --y habría roto TODA fecha sin hora del sistema--.
 */
const DESFASE_CORTO = /(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})$/;

/** Lo que se muestra cuando la fecha no se puede leer. */
const SIN_FECHA = "sin fecha";

/**
 * El `Date` de un texto, o `null` si no se puede.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO DEL 14 DE DICIEMBRE: SAFARI TUMBABA LA PESTAÑA
 * ---------------------------------------------------------------------
 *
 * Reporte de producción, Medicavet, Safari en Mac: al cargar resultados
 * sobre un estudio de laboratorio importado, la pestaña quedaba en «Esta
 * parte no se pudo mostrar» con
 *
 *     date value is not finite in DateTimeFormat format()
 *
 * Son dos defectos encadenados, y los dos se arreglan acá:
 *
 *  1. **SAFARI NO PARSEA «AAAA-MM-DD HH:MM».** Con espacio en vez de
 *     «T», `new Date()` devuelve `Invalid Date` en Safari y en iOS, y
 *     funciona en Chrome y Firefox. Por eso nadie lo había visto: el
 *     formato con espacio es el que Postgres produce al pasar un
 *     `timestamp` a texto. Se normaliza antes de parsear.
 *
 *  2. **`Intl.DateTimeFormat.format()` LANZA con un Date inválido.** No
 *     devuelve «Invalid Date» como `toString()`: tira un `RangeError`. Y
 *     como esto corre dentro del render, React desmonta el subárbol
 *     entero: una fecha mala no se veía mal, se llevaba puesta la
 *     pestaña. Ahora se valida antes.
 *
 * NINGUNA FECHA PUEDE VOLVER A TUMBAR UNA PANTALLA. Si no se puede leer,
 * se muestra «sin fecha» y se registra en la consola con el valor
 * original, para que quede rastro de qué llegó mal en vez de un hueco
 * silencioso.
 */
export function aFechaValida(fecha: string | null | undefined): Date | null {
  if (!fecha) return null;
  const texto = String(fecha).trim();
  if (texto === "") return null;
  // LAS DOS NORMALIZACIONES, en este orden y las dos obligatorias:
  // el espacio a «T» --que es lo que Safari necesita-- y el desfase corto
  // a «+HH:00» --que es lo que el ISO pide y lo que Safari exige en
  // cuanto hay una «T»--. Con una sola, el valor real de producción
  // («2026-12-14 18:51:50.615836+00») pasa de funcionar en Chrome a
  // fallar en los dos.
  const normalizado = texto
    .replace(CON_ESPACIO, "$1T$2$3")
    .replace(DESFASE_CORTO, "$1$2:00");
  const d = new Date(normalizado);
  if (Number.isNaN(d.getTime())) {
    // CON EL VALOR ORIGINAL, no con el normalizado: lo que hace falta
    // saber es qué llegó, no qué intentamos hacer con eso.
    console.warn("[formatFecha] fecha ilegible, se muestra «sin fecha»:", fecha);
    return null;
  }
  return d;
}

export function formatearFecha(
  fecha: string,
  zonaHoraria: string | null | undefined,
  opciones: Intl.DateTimeFormatOptions
): string {
  // UNA FECHA DE CALENDARIO NO TIENE ZONA HORARIA, y convertirla es el
  // error. "2026-12-26" es el 26 de diciembre en todas partes; pero
  // `new Date("2026-12-26")` lo interpreta como medianoche UTC, y al
  // mostrarlo en Costa Rica (UTC-6) da el 25.
  //
  // DEFECTO REAL, visto en el catálogo de inventario: un lote que vence
  // el 26 se mostraba venciendo el 25. Pasaba en TODA columna de fecha
  // sin hora —vencimientos, fechas de aplicación, fechas de nacimiento—
  // y nadie lo notaba porque un día de diferencia no se ve raro.
  //
  // Se arregla acá y no en cada pantalla, que es para lo que existe
  // este módulo.
  if (SOLO_FECHA.test(fecha)) {
    const [anio, mes, dia] = fecha.split("-").map(Number);
    // «0000-00-00» PASA EL PATRÓN Y NO ES UNA FECHA. `Date.UTC(0, -1, 0)`
    // devuelve un Date perfectamente válido --el 30 de noviembre de
    // 1899-- así que no lanza: muestra una fecha absurda, que es peor,
    // porque nadie la cuestiona. Los ceros vienen de migraciones viejas.
    // Lo encontró la prueba, no la lectura del código.
    if (anio < 1900 || mes < 1 || mes > 12 || dia < 1 || dia > 31) {
      console.warn("[formatFecha] fecha de calendario imposible:", fecha);
      return SIN_FECHA;
    }
    return new Intl.DateTimeFormat("es", {
      timeZone: "UTC",
      ...opciones,
    }).format(new Date(Date.UTC(anio, mes - 1, dia)));
  }
  const d = aFechaValida(fecha);
  // NO SE LLAMA A `format()` CON UN DATE INVÁLIDO: lanza un RangeError y,
  // dentro del render, se lleva puesta la pantalla entera. Ver
  // `aFechaValida`.
  if (d === null) return SIN_FECHA;
  return new Intl.DateTimeFormat("es", {
    timeZone: zonaHoraria ?? ZONA_HORARIA_PLATAFORMA,
    ...opciones,
  }).format(d);
}

export function formatearFechaCorta(fecha: string, zonaHoraria: string | null | undefined): string {
  return formatearFecha(fecha, zonaHoraria, { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * La hora para una persona: «22:58», sin segundos.
 *
 * Los traía, y en las seis pantallas que la usan los segundos son
 * ruido: «entró a las 22:58:03» no le dice a nadie nada que «22:58» no
 * diga, y la precisión de más sugiere una exactitud que el dato no
 * tiene (el ingreso se sella cuando alguien abre la atención, no cuando
 * el animal cruzó la puerta). Si algún día hace falta el segundo —un
 * registro de auditoría—, va en una función con ese nombre.
 */
export function formatearHora(fecha: string, zonaHoraria: string | null | undefined): string {
  return formatearFecha(fecha, zonaHoraria, { hour: "2-digit", minute: "2-digit" });
}

// El día calendario de "ahora" en la zona horaria de la clínica — NUNCA
// `new Date().toISOString().slice(0, 10)`, que da el día en UTC. Bug real:
// en Costa Rica (UTC-6) eso hace que todo lo posterior a las 6pm locales
// caiga en el día siguiente (ver bug de reporte de atenciones vacío).
export function fechaHoyEnZona(zonaHoraria: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaHoraria ?? ZONA_HORARIA_PLATAFORMA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// "Hoy, 09:30 AM" / "Ayer, 04:15 PM" / fecha completa para cualquier otro
// día — la comparación de "es hoy/ayer" se hace en la zona horaria del
// tenant (nunca la del navegador), con locale en-CA como clave yyyy-mm-dd
// solo para comparar días, nunca para mostrarse.
export function formatearFechaRelativa(fecha: string, zonaHoraria: string | null | undefined): string {
  const zona = zonaHoraria ?? ZONA_HORARIA_PLATAFORMA;
  const claveDia = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

  const hoy = claveDia(new Date());
  const ayer = claveDia(new Date(Date.now() - 24 * 60 * 60 * 1000));
  // EL MISMO DEFECTO QUE EN `formatearFecha`, y hay que arreglarlo acá
  // también: esta función llama a `format()` dos veces por su cuenta --el
  // día y la hora-- y las dos lanzaban con un Date inválido. Un arreglo
  // solo en `formatearFecha` habría dejado esta mitad rota, que es
  // exactamente la clase de arreglo a medias que después nadie encuentra.
  const fechaObj = aFechaValida(fecha);
  if (fechaObj === null) return SIN_FECHA;
  const dia = claveDia(fechaObj);
  const hora = new Intl.DateTimeFormat("es", { timeZone: zona, hour: "2-digit", minute: "2-digit" }).format(fechaObj);

  if (dia === hoy) return `Hoy, ${hora}`;
  if (dia === ayer) return `Ayer, ${hora}`;
  return formatearFecha(fecha, zonaHoraria, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * «AAAA-MM-DDTHH:MM» en la zona de la clínica, para un `datetime-local`.
 *
 * D-010: lo que había era `new Date().toISOString().slice(0, 16)`, que
 * da la fecha Y LA HORA en UTC. En el registro de una venta en
 * contingencia eso prellenaba seis horas adelante, y quien lo mira no
 * tiene por qué notarlo: una hora plausible no se ve mal.
 */
export function fechaHoraParaInput(zonaHoraria: string | null | undefined): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaHoraria ?? "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? "00";
  return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
}

/**
 * Cuándo se abrió una cuenta de caja, dicho como se habla.
 *
 * «hoy 10:42», «ayer 18:10», «28 nov 09:15». Pedido del 1 de diciembre,
 * §1: en caja la referencia con la que la gente se ubica es la hora, no
 * «hace 3 horas».
 *
 * EL «HOY» ES EL DE LA CLÍNICA, no el del navegador ni el del servidor.
 * Es el mismo criterio de `fechaHoyEnZona` y por el mismo motivo: una
 * caja abierta a las 23:30 de Costa Rica ya es «ayer» en UTC, y la
 * pantalla diría ayer sobre algo que pasó hace veinte minutos.
 */
export function formatearAperturaDeCuenta(
  instante: string,
  zonaHoraria: string | null | undefined
): string {
  const d = new Date(instante);
  const hora = new Intl.DateTimeFormat("es-CR", {
    timeZone: zonaHoraria ?? undefined,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const enZona = (x: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zonaHoraria ?? undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(x);
  const dia = enZona(d);
  const hoy = fechaHoyEnZona(zonaHoraria);
  if (dia === hoy) return `hoy ${hora}`;
  // El mediodía UTC como ancla para restar un día: evita que el cálculo
  // caiga en el borde de la medianoche en zonas con desfase de media hora.
  const ayer = enZona(new Date(Date.parse(`${hoy}T12:00:00Z`) - 86400000));
  if (dia === ayer) return `ayer ${hora}`;
  return `${formatearFechaCorta(dia, zonaHoraria)} ${hora}`;
}
