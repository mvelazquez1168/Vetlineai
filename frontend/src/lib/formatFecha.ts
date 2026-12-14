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
    return new Intl.DateTimeFormat("es", {
      timeZone: "UTC",
      ...opciones,
    }).format(new Date(Date.UTC(anio, mes - 1, dia)));
  }
  return new Intl.DateTimeFormat("es", {
    timeZone: zonaHoraria ?? ZONA_HORARIA_PLATAFORMA,
    ...opciones,
  }).format(new Date(fecha));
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
  const fechaObj = new Date(fecha);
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
