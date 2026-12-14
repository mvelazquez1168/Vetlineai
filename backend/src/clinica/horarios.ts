import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// ¿SE PUEDE CITAR A ESTA HORA? — prompt 04, sección 3.
//
// Una sola función que la agenda consulta antes de agendar. Antes no
// existía: `horarios_configuracion` guardaba el horario de cada médico
// y nadie lo comparaba contra la cita, y el horario de la clínica no
// existía en ninguna parte.
//
// EL ORDEN DE LAS TRES PREGUNTAS, y por qué ese:
//
//   1. **¿la clínica abre ese día y a esa hora?** Es el marco: nadie
//      atiende con la clínica cerrada, ni el médico más dispuesto.
//   2. **¿hay una excepción que bloquee?** Un feriado, las vacaciones
//      del médico, un bloqueo puntual.
//   3. **¿el médico trabaja a esa hora?** Dentro del marco.
//
// Si la 1 falla, las otras dos no importan. Y el motivo que se devuelve
// es el de la primera que falla: decirle «el médico no trabaja los
// domingos» cuando la clínica está cerrada el domingo manda a la
// recepción a mirar el lugar equivocado.
//
// NO BLOQUEA POR SÍ MISMA: devuelve el veredicto. Quien agenda decide
// si pide el permiso de excepción, que es lo que el prompt pide.
// ---------------------------------------------------------------------

export interface Bloque {
  desde: string;
  hasta: string;
}

export interface VeredictoHorario {
  permitido: boolean;
  /** Por qué no, en castellano, listo para mostrar. */
  motivo?: string;
  /** Qué nivel lo frenó: para que la pantalla sepa qué ofrecer arreglar. */
  nivel?: "clinica" | "excepcion" | "medico";
  /** Lo que sí está disponible ese día, para proponer otra hora. */
  bloquesDelDia?: Bloque[];
}

function aMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

function dentroDeAlguno(bloques: Bloque[], desde: number, hasta: number): boolean {
  return bloques.some((b) => desde >= aMinutos(b.desde) && hasta <= aMinutos(b.hasta));
}

/**
 * Si se puede agendar en esa fecha y hora.
 *
 * `horaFin` se calcula con la duración: una cita de 30 minutos a las
 * 16:45 con la clínica cerrando a las 17:00 **sí entra**; la misma a
 * las 16:50 no. Comparar solo la hora de inicio dejaría citas que
 * terminan con la clínica cerrada, que es el error que la recepción
 * descubre cuando el cliente ya está en la sala.
 */
export async function sePuedeAgendar(
  db: PoolClient,
  tenantId: string,
  datos: {
    fecha: string;
    horaInicio: string;
    duracionMinutos: number;
    medicoId?: string | null;
  }
): Promise<VeredictoHorario> {
  const inicio = aMinutos(datos.horaInicio);
  const fin = inicio + datos.duracionMinutos;

  // 1. EL HORARIO DE LA CLÍNICA.
  const dia = await db.query<{ dia_semana: number; bloques: Bloque[]; abierto: boolean }>(
    `SELECT dia_semana, bloques, abierto
       FROM clinica_horario
      WHERE tenant_id = $1 AND dia_semana = EXTRACT(DOW FROM $2::date)::int`,
    [tenantId, datos.fecha]
  );
  // SIN HORARIO CONFIGURADO NO SE BLOQUEA NADA. Una clínica que nunca
  // abrió esta pantalla tiene que poder seguir agendando como antes:
  // un control que nace prohibiendo todo es un control que se apaga.
  if (dia.rows.length > 0) {
    const h = dia.rows[0];
    if (!h.abierto) {
      return {
        permitido: false,
        motivo: `La clínica no abre los ${nombreDia(h.dia_semana)}.`,
        nivel: "clinica",
        bloquesDelDia: [],
      };
    }
    if (h.bloques.length > 0 && !dentroDeAlguno(h.bloques, inicio, fin)) {
      return {
        permitido: false,
        motivo: `La clínica atiende ${h.bloques.map((b) => `de ${b.desde} a ${b.hasta}`).join(" y ")}, y la cita de ${datos.horaInicio} termina ${aHora(fin)}.`,
        nivel: "clinica",
        bloquesDelDia: h.bloques,
      };
    }
  }

  // 2. LAS EXCEPCIONES: feriados, vacaciones y bloqueos.
  const exc = await db.query<{
    tipo: string;
    nombre: string;
    hora_desde: string | null;
    hora_hasta: string | null;
    medico_id: string | null;
  }>(
    `SELECT tipo, nombre, hora_desde::text, hora_hasta::text, medico_id
       FROM clinica_excepciones
      WHERE tenant_id = $1
        AND bloquea
        AND $2::date BETWEEN desde AND hasta
        -- Las de la clínica aplican a todos; las de un médico, solo a él.
        AND (medico_id IS NULL OR medico_id = $3::uuid)`,
    [tenantId, datos.fecha, datos.medicoId ?? null]
  );
  for (const e of exc.rows) {
    const todoElDia = e.hora_desde === null;
    const choca =
      todoElDia ||
      !(fin <= aMinutos(e.hora_desde!) || inicio >= aMinutos(e.hora_hasta!));
    if (choca) {
      return {
        permitido: false,
        motivo: todoElDia
          ? `${e.nombre}: ${e.tipo === "feriado" ? "es feriado" : e.tipo === "vacaciones" ? "está de vacaciones" : "hay un bloqueo"} ese día.`
          : `${e.nombre}: hay un bloqueo de ${e.hora_desde!.slice(0, 5)} a ${e.hora_hasta!.slice(0, 5)}.`,
        nivel: "excepcion",
      };
    }
  }

  // 3. EL HORARIO DEL MÉDICO, dentro del marco.
  if (datos.medicoId) {
    const m = await db.query<{ bloques: Bloque[]; activo: boolean }>(
      `SELECT bloques, activo FROM horarios_configuracion
        WHERE tenant_id = $1 AND medico_id = $2
          AND dia_semana = EXTRACT(DOW FROM $3::date)::int`,
      [tenantId, datos.medicoId, datos.fecha]
    );
    if (m.rows.length > 0 && m.rows[0].activo) {
      const bloques = m.rows[0].bloques ?? [];
      if (bloques.length > 0 && !dentroDeAlguno(bloques, inicio, fin)) {
        return {
          permitido: false,
          motivo: `Ese médico atiende ${bloques.map((b) => `de ${b.desde} a ${b.hasta}`).join(" y ")} ese día.`,
          nivel: "medico",
          bloquesDelDia: bloques,
        };
      }
    }
  }

  return { permitido: true };
}

function nombreDia(dow: number): string {
  return ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"][dow];
}

function aHora(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------
// LA CONFIGURACIÓN, para la pantalla.
// ---------------------------------------------------------------------

export async function horarioDeLaClinica(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ dia_semana: number; bloques: Bloque[]; abierto: boolean }>> {
  const r = await db.query<{ dia_semana: number; bloques: Bloque[]; abierto: boolean }>(
    `SELECT dia_semana, bloques, abierto FROM clinica_horario
      WHERE tenant_id = $1 ORDER BY dia_semana`,
    [tenantId]
  );
  return r.rows;
}

export async function guardarHorarioDelDia(
  db: PoolClient,
  tenantId: string,
  datos: { diaSemana: number; bloques: Bloque[]; abierto: boolean }
): Promise<void> {
  for (const b of datos.bloques) {
    if (aMinutos(b.hasta) <= aMinutos(b.desde)) {
      throw new Error(`El bloque de ${b.desde} a ${b.hasta} termina antes de empezar.`);
    }
  }
  await db.query(
    `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
     VALUES ($1,$2,$3::jsonb,$4)
     ON CONFLICT (tenant_id, dia_semana) DO UPDATE
       SET bloques = EXCLUDED.bloques, abierto = EXCLUDED.abierto,
           actualizado_en = now()`,
    [tenantId, datos.diaSemana, JSON.stringify(datos.bloques), datos.abierto]
  );
}

export async function excepcionesDeLaClinica(
  db: PoolClient,
  tenantId: string,
  desde?: string
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT e.id, e.tipo, e.nombre, e.desde::text, e.hasta::text,
            e.hora_desde::text, e.hora_hasta::text, e.bloquea,
            e.medico_id, p.nombre AS medico_nombre
       FROM clinica_excepciones e
       LEFT JOIN personas p ON p.id = e.medico_id
      WHERE e.tenant_id = $1
        AND e.hasta >= COALESCE($2::date, CURRENT_DATE - 30)
      ORDER BY e.desde`,
    [tenantId, desde ?? null]
  );
  return r.rows;
}

export async function guardarExcepcion(
  db: PoolClient,
  tenantId: string,
  datos: {
    id?: string;
    tipo: string;
    nombre: string;
    desde: string;
    hasta: string;
    horaDesde?: string | null;
    horaHasta?: string | null;
    medicoId?: string | null;
    bloquea?: boolean;
  }
): Promise<{ id: string }> {
  if (datos.id) {
    const r = await db.query<{ id: string }>(
      `UPDATE clinica_excepciones
          SET tipo = $2, nombre = $3, desde = $4, hasta = $5,
              hora_desde = $6, hora_hasta = $7, medico_id = $8,
              bloquea = COALESCE($9, bloquea)
        WHERE id = $1 RETURNING id`,
      [
        datos.id,
        datos.tipo,
        datos.nombre,
        datos.desde,
        datos.hasta,
        datos.horaDesde || null,
        datos.horaHasta || null,
        datos.medicoId || null,
        datos.bloquea ?? null,
      ]
    );
    if (r.rows.length === 0) throw new Error("Esa excepción no existe.");
    return r.rows[0];
  }
  const r = await db.query<{ id: string }>(
    `INSERT INTO clinica_excepciones
       (tenant_id, tipo, nombre, desde, hasta, hora_desde, hora_hasta, medico_id, bloquea)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,true))
     RETURNING id`,
    [
      tenantId,
      datos.tipo,
      datos.nombre,
      datos.desde,
      datos.hasta,
      datos.horaDesde || null,
      datos.horaHasta || null,
      datos.medicoId || null,
      datos.bloquea ?? null,
    ]
  );
  return r.rows[0];
}

export async function borrarExcepcion(db: PoolClient, id: string): Promise<void> {
  await db.query(`DELETE FROM clinica_excepciones WHERE id = $1`, [id]);
}

// ---------------------------------------------------------------------
// SUMAR MINUTOS HÁBILES — punto 8 de la cola del 14 de diciembre
// ---------------------------------------------------------------------
//
// El plazo con el que una reserva de la app del cliente se guarda corría
// en HORAS DE RELOJ: `now() + '240 minutes'`. Una solicitud de las 22:00
// vencía a las 02:00, de madrugada, sin que nadie la hubiera visto; a las
// 06:00 el job la pasaba a «vencida» y la agenda liberaba la hora. El
// cliente se enteraba de que le cancelaron sola.
//
// Esta función suma N minutos saltando lo que la clínica tiene cerrado:
// noches, los días que no abre y los feriados configurados.
//
// REUSA EL HORARIO QUE YA EXISTE, no uno propio: los mismos
// `clinica_horario` y `clinica_excepciones` que mira `sePuedeAgendar`. Un
// segundo horario al lado del primero es la forma de que un día la
// agenda diga que la clínica abre y el plazo diga que no.
//
// QUÉ PASA SIN HORARIO CONFIGURADO: se cae a horas de reloj, igual que
// antes. Es el mismo criterio de `sePuedeAgendar` —«un control que nace
// prohibiendo todo es un control que se apaga»—: una clínica que nunca
// abrió esa pantalla no puede quedarse con las reservas sin vencer nunca.
// ---------------------------------------------------------------------

/** Hasta dónde se busca un día abierto antes de rendirse. */
const DIAS_QUE_SE_MIRAN = 60;

export interface MinutosHabiles {
  /** El instante en que se cumple el plazo. */
  vence: Date;
  /**
   * Cuándo vuelve a abrir la clínica, si el momento de partida cae
   * cerrado. `null` cuando ya está abierta: así quien llama le dice al
   * cliente «se la confirmamos a partir de las 8:00» solo cuando
   * corresponde, en vez de siempre.
   */
  abreEn: Date | null;
  /** `false` cuando no hay horario cargado y se contó por reloj. */
  enHorario: boolean;
}

interface DiaDeHorario {
  dia_semana: number;
  bloques: Bloque[];
  abierto: boolean;
}

/**
 * Suma `minutos` hábiles a partir de `desde`.
 *
 * El recorrido es día por día: para cada uno se toman los bloques
 * abiertos, se les restan las excepciones que bloquean, y se va
 * consumiendo el saldo. Es O(días) y no una fórmula cerrada a propósito:
 * con bloques partidos —8 a 12 y 14 a 18— y feriados de medio día, una
 * fórmula se equivoca en los bordes y nadie lo nota hasta que una reserva
 * vence antes de tiempo.
 */
export async function sumarMinutosHabiles(
  db: PoolClient,
  tenantId: string,
  desde: Date,
  minutos: number,
  /** La zona de la clínica. Sin ella el «día» sería el del servidor. */
  zona: string
): Promise<MinutosHabiles> {
  const horario = await db.query<DiaDeHorario>(
    `SELECT dia_semana, bloques, abierto FROM clinica_horario WHERE tenant_id = $1`,
    [tenantId]
  );
  if (horario.rows.length === 0) {
    // SIN HORARIO: horas de reloj, como antes. No es un error.
    return {
      vence: new Date(desde.getTime() + minutos * 60_000),
      abreEn: null,
      enHorario: false,
    };
  }
  const porDia = new Map(horario.rows.map((d) => [d.dia_semana, d]));

  // Las excepciones de la CLÍNICA —no las de un médico— en la ventana que
  // se va a recorrer. Se traen de una vez: pedirlas día por día serían
  // sesenta consultas dentro de una transacción corta.
  const exc = await db.query<{
    desde: string;
    hasta: string;
    hora_desde: string | null;
    hora_hasta: string | null;
  }>(
    `SELECT desde::text, hasta::text, hora_desde::text, hora_hasta::text
       FROM clinica_excepciones
      WHERE tenant_id = $1 AND bloquea AND medico_id IS NULL
        AND hasta >= ($2::timestamptz AT TIME ZONE $3)::date
        AND desde <= (($2::timestamptz AT TIME ZONE $3)::date + $4::int)`,
    [tenantId, desde.toISOString(), zona, DIAS_QUE_SE_MIRAN]
  );

  let saldo = minutos;
  let abreEn: Date | null = null;
  let cursor = new Date(desde.getTime());
  /**
   * Si el INSTANTE DE PARTIDA cae con la clínica abierta.
   *
   * Se decide una sola vez, mirando el punto de partida, y no bloque por
   * bloque: la primera versión marcaba `abreEn` al entrar al bloque de la
   * tarde --porque las 11:00 son antes de las 13:00-- y entonces una
   * solicitud hecha a las 11 de la mañana, con la clínica atendiendo, le
   * decía al cliente «se la confirmamos a partir de las 13:00». Lo
   * encontró el verificador, no la pantalla.
   *
   * Que el corte del mediodía SÍ cuente como cerrada es a propósito: a
   * las 12:30 no hay nadie que confirme, y decirle al cliente «a partir
   * de las 13:00» es verdad y es útil.
   */
  let yaEstabaAbierta = false;

  for (let i = 0; i < DIAS_QUE_SE_MIRAN; i += 1) {
    const fecha = fechaEnZona(cursor, zona);
    const dow = diaDeLaSemanaEnZona(cursor, zona);
    const dia = porDia.get(dow);
    const minutoDelDia = i === 0 ? minutosDelDiaEnZona(cursor, zona) : 0;

    if (dia && dia.abierto) {
      // Sin bloques declarados, el día está abierto entero: es como lo
      // interpreta `sePuedeAgendar`, y las dos tienen que coincidir.
      const bloques =
        dia.bloques.length > 0 ? dia.bloques : [{ desde: "00:00", hasta: "24:00" }];
      const abiertos = restarExcepciones(bloques, fecha, exc.rows);
      if (i === 0) {
        yaEstabaAbierta = abiertos.some(
          (b) => minutoDelDia >= aMinutos(b.desde) && minutoDelDia < aMinutos(b.hasta)
        );
      }
      for (const b of abiertos) {
        const inicio = Math.max(aMinutos(b.desde), minutoDelDia);
        const fin = aMinutos(b.hasta);
        if (fin <= inicio) continue;
        if (abreEn === null && !yaEstabaAbierta && minutoDelDia < aMinutos(b.desde)) {
          // La clínica todavía no abrió: esto es lo que se le dice al
          // cliente que mandó la solicitud a las 22:00.
          abreEn = instanteEnZona(fecha, aMinutos(b.desde), zona);
        }
        const disponible = fin - inicio;
        if (saldo <= disponible) {
          return {
            vence: instanteEnZona(fecha, inicio + saldo, zona),
            abreEn,
            enHorario: true,
          };
        }
        saldo -= disponible;
      }
    }
    cursor = new Date(cursor.getTime() + 24 * 3600_000);
  }

  // SESENTA DÍAS CERRADA. No debería pasar, y si pasa no se devuelve una
  // fecha inventada: se cae a horas de reloj y se dice que no se contó en
  // horario, para que quien llama lo pueda reportar.
  return {
    vence: new Date(desde.getTime() + minutos * 60_000),
    abreEn,
    enHorario: false,
  };
}

/**
 * Los bloques del día menos lo que las excepciones bloquean.
 *
 * Una excepción de todo el día deja el día sin bloques. Una de medio día
 * —«feriado hasta las 12»— parte el bloque en dos: eso es lo que una
 * fórmula cerrada de «sumar horas hábiles» no sabe hacer.
 */
function restarExcepciones(
  bloques: Bloque[],
  fecha: string,
  excepciones: Array<{
    desde: string;
    hasta: string;
    hora_desde: string | null;
    hora_hasta: string | null;
  }>
): Bloque[] {
  const delDia = excepciones.filter((e) => e.desde <= fecha && fecha <= e.hasta);
  if (delDia.length === 0) return bloques;
  if (delDia.some((e) => e.hora_desde === null)) return [];

  let resultado = bloques;
  for (const e of delDia) {
    const bd = aMinutos(e.hora_desde!);
    const bh = aMinutos(e.hora_hasta!);
    const siguiente: Bloque[] = [];
    for (const b of resultado) {
      const d = aMinutos(b.desde);
      const h = aMinutos(b.hasta);
      if (bh <= d || bd >= h) {
        siguiente.push(b);
        continue;
      }
      if (d < bd) siguiente.push({ desde: b.desde, hasta: aHora(bd) });
      if (bh < h) siguiente.push({ desde: aHora(bh), hasta: b.hasta });
    }
    resultado = siguiente;
  }
  return resultado;
}

// --- La zona de la clínica, sin librerías ----------------------------
//
// `Intl.DateTimeFormat` con `timeZone` es lo único del estándar que sabe
// de zonas horarias de verdad, incluido el horario de verano. Costa Rica
// no lo tiene, pero esto corre para cualquier clínica.

function partesEnZona(d: Date, zona: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(d)) p[x.type] = x.value;
  return p;
}

export function fechaEnZona(d: Date, zona: string): string {
  const p = partesEnZona(d, zona);
  return `${p.year}-${p.month}-${p.day}`;
}

function minutosDelDiaEnZona(d: Date, zona: string): number {
  const p = partesEnZona(d, zona);
  return Number(p.hour) * 60 + Number(p.minute);
}

function diaDeLaSemanaEnZona(d: Date, zona: string): number {
  const dias: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return dias[partesEnZona(d, zona).weekday] ?? 0;
}

/**
 * El instante UTC de una fecha y un minuto del día EN la zona.
 *
 * Se resuelve por aproximación y corrección —se arma el instante como si
 * fuera UTC y se le resta el desfase medido en esa misma zona— porque el
 * estándar no ofrece el camino inverso. Dos pasadas alcanzan incluso en
 * el salto de horario de verano, donde el desfase del resultado puede no
 * ser el del punto de partida.
 */
function instanteEnZona(fecha: string, minutoDelDia: number, zona: string): Date {
  const [a, m, d] = fecha.split("-").map(Number);
  const objetivo = Date.UTC(
    a,
    m - 1,
    d,
    Math.floor(minutoDelDia / 60),
    minutoDelDia % 60
  );
  let t = objetivo;
  for (let i = 0; i < 2; i += 1) {
    const p = partesEnZona(new Date(t), zona);
    const comoSeVe = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute)
    );
    t += objetivo - comoSeVe;
  }
  return new Date(t);
}
