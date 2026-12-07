// Único punto para "hoy" en la zona horaria de la clínica — nunca
// `new Date().toISOString().slice(0, 10)`, que da el día en UTC. Bug real
// encontrado y corregido en el reporte de atenciones: en Costa Rica
// (UTC-6) eso hacía que todo lo posterior a las 6pm locales cayera en el
// día siguiente. Mismo criterio que `frontend/src/lib/formatFecha.ts`.
/**
 * La zona de una clínica que no declaró la suya.
 *
 * Estaba escrita nueve veces en este archivo. Una clínica sin zona es un
 * caso real —el alta no la pide— y el día que Vetline abra en otro país
 * el valor tiene que cambiar en un solo lugar.
 */
export const ZONA_POR_OMISION = "America/Costa_Rica";

export function fechaHoyEnZona(zonaHoraria: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * La hora de la clínica, «HH:MM».
 *
 * Lo mismo que `fechaHoyEnZona` para la hora: `new
 * Date().toISOString().slice(11, 16)` da la hora UTC, así que una
 * atención sin turno abierta a las 14:30 en Costa Rica quedaba
 * registrada a las 20:30.
 */
export function horaAhoraEnZona(zonaHoraria: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

/**
 * La zona horaria de una clínica, leída de la base.
 *
 * Para el dominio, que no recibe `req.auth`. En las rutas se usa
 * `req.auth!.zonaHoraria`, que ya viene resuelto por solicitud y no
 * cuesta una consulta.
 */
export async function zonaDeLaClinica(
  db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ zona_horaria: string | null }> }> },
  tenantId: string
): Promise<string> {
  const r = await db.query(`SELECT zona_horaria FROM tenants WHERE id = $1`, [tenantId]);
  return r.rows[0]?.zona_horaria ?? ZONA_POR_OMISION;
}

/**
 * Un instante, como fecha «AAAA-MM-DD» en la zona de la clínica.
 *
 * La forma general de `fechaHoyEnZona`, para cuando la fecha a mostrar
 * no es hoy: un vencimiento, un «disponible a partir de».
 */
export function fechaEnZona(instante: Date, zonaHoraria: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instante);
}

/**
 * La hora de un instante en la zona de la clinica, «HH:MM».
 *
 * La forma general de `horaAhoraEnZona`. Existe por un defecto real
 * encontrado el 2026-11-30: `puedeEnviar` decidia la franja de silencio
 * con `new Date().getHours()`, que es la hora DEL SERVIDOR. El
 * contenedor corre en UTC, asi que para una clinica de Costa Rica la
 * franja «08:00-20:00» significaba en la practica 02:00-14:00: los
 * mensajes de la tarde se frenaban y los de la madrugada salian.
 */
export function horaEnZona(instante: Date, zonaHoraria: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(instante);
}

/**
 * El instante en que el reloj de la clinica marca «HH:MM» hoy.
 *
 * Para las pruebas, que necesitan simular «las 23:30 en la clinica» sin
 * depender de la zona del servidor. `diasDesplazados` corre el dia.
 *
 * NO RESUELVE EL CAMBIO DE HORARIO de un dia para otro: usa el
 * desplazamiento vigente ahora. Costa Rica no tiene horario de verano, y
 * para el camino de produccion —reprogramar un envio— se usa
 * `proximaVezQueSeanLasHoras`, que lo calcula en Postgres.
 */
export function instanteDeHoraLocal(
  zonaHoraria: string | null | undefined,
  hhmm: string,
  diasDesplazados = 0
): Date {
  const zona = zonaHoraria ?? ZONA_POR_OMISION;
  const [hh, mm] = hhmm.split(":").map(Number);
  const hoy = fechaHoyEnZona(zona);
  const [a, m, d] = hoy.split("-").map(Number);
  const comoSiFueraUtc = Date.UTC(a, m - 1, d + diasDesplazados, hh, mm || 0, 0, 0);
  return new Date(comoSiFueraUtc - desplazamientoDeZona(zona, new Date(comoSiFueraUtc)) * 60000);
}

/** Minutos de diferencia con UTC de una zona, en un instante. */
export function desplazamientoDeZona(
  zonaHoraria: string | null | undefined,
  instante: Date
): number {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    timeZoneName: "longOffset",
  }).formatToParts(instante);
  const texto = partes.find((p) => p.type === "timeZoneName")?.value ?? "GMT+00:00";
  const m = texto.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const signo = m[1] === "-" ? -1 : 1;
  return signo * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/**
 * La proxima vez que el reloj de la clinica marque «HH:MM».
 *
 * Hoy si todavia no llego, manana si ya paso. Se calcula EN POSTGRES con
 * la zona de la clinica, que es quien sabe de cambios de horario.
 *
 * Es el unico lugar donde se decide esto: lo usan la franja de silencio
 * de `puedeEnviar` —para decir a que hora se reintenta— y la cola de
 * notificaciones encoladas —para programar el reintento—. Dos cuentas
 * distintas harian que la notificacion se despertara antes de que la
 * franja abriera, y volveria a encolarse para siempre.
 */
export async function proximaVezQueSeanLasHoras(
  db: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ cuando: Date }> }>;
  },
  tenantId: string,
  hhmm: string
): Promise<Date> {
  const r = await db.query(
    `SELECT CASE
              WHEN (now() AT TIME ZONE z.zona)::time < $2::time
                THEN ((now() AT TIME ZONE z.zona)::date + $2::time) AT TIME ZONE z.zona
              ELSE (((now() AT TIME ZONE z.zona)::date + 1) + $2::time) AT TIME ZONE z.zona
            END AS cuando
       FROM (SELECT COALESCE(zona_horaria, $3) AS zona
               FROM tenants WHERE id = $1) z`,
    [tenantId, hhmm, ZONA_POR_OMISION]
  );
  return r.rows[0].cuando;
}

/**
 * «Hoy» en la clínica, leyendo su zona de la base.
 *
 * ES LA FORMA CORTA DE `fechaHoyEnZona(await zonaDeLaClinica(...))`,
 * y existe para que el dominio no tenga excusa: la forma incorrecta
 * —`new Date().toISOString().slice(0, 10)`— era más corta de escribir
 * que la correcta, y con eso bastó para que apareciera en 25 lugares
 * (D-010). Ahora la correcta es igual de corta.
 *
 * EN LAS RUTAS NO HACE FALTA: ahí está `req.auth!.zonaHoraria`, ya
 * resuelto por solicitud, y volver a pedirlo sería una consulta por
 * pantalla.
 */
export async function hoyEnLaClinica(
  db: {
    query: (
      sql: string,
      params?: unknown[]
    ) => Promise<{ rows: Array<{ zona_horaria: string | null }> }>;
  },
  tenantId: string
): Promise<string> {
  return fechaHoyEnZona(await zonaDeLaClinica(db, tenantId));
}

/**
 * Un día «AAAA-MM-DD» corrido N días, hacia atrás o hacia adelante.
 *
 * TRABAJA SOBRE EL DÍA, NO SOBRE EL INSTANTE. La forma que uno escribe
 * sin pensar —`new Date(Date.now() - 30 * 86400000).toISOString()`— es
 * «treinta días antes de hoy EN UTC», y mezclada con un extremo que sí
 * salió de la clínica deja un rango que no es de ninguna de las dos
 * zonas. Recibiendo el día ya resuelto, la zona dejó de estar en juego.
 *
 * El mediodía evita el otro clásico: a las 00:00 UTC, restar un día con
 * horario de verano de por medio puede caer en el día equivocado.
 */
export function diasDesde(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * «30 nov 2026» — una fecha para que la lea una persona.
 *
 * El backend arma algunos textos que van directo a la pantalla —el aviso
 * de «ya hay una iniciativa igual en curso desde el …»— y ahí una fecha
 * ISO es la forma en que la base la guarda, no la forma en que alguien
 * la lee. Mismo formato que `formatearFechaCorta` del frontend.
 *
 * RECIBE UN INSTANTE Y LA ZONA: si se le pasara el texto del
 * `timestamptz` ya cortado, llegaría con el día de UTC y el problema
 * seguiría (D-010).
 */
export function fechaCortaEnZona(
  instante: Date,
  zonaHoraria: string | null | undefined
): string {
  return new Intl.DateTimeFormat("es-CR", {
    timeZone: zonaHoraria ?? ZONA_POR_OMISION,
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
    .format(instante)
    .replace(/\./g, "");
}
