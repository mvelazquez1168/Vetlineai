import { PoolClient } from "pg";
import { indiceDelMes } from "./indices";

// ---------------------------------------------------------------------
// LAS SEMANAS QUE SE VAN A SATURAR — prompt 13b, §6:
// «Agenda y personal (05): demanda esperada por día y franja contra la
// capacidad; aviso de semanas que se van a saturar y de franjas que
// conviene llenar.»
//
// EL DEFECTO QUE ESTO CIERRA, de la matriz de cobertura del 2026-11-30:
// la estacionalidad estaba calculada y la agenda no la usaba para nada.
// El 13b dejó `capacidadPorFranja` —qué franja está floja— y el 16b lo
// consume como herramienta del asesor, pero NADIE le avisaba a la
// recepción que la semana del 15 de diciembre va a quedar corta.
//
// ---------------------------------------------------------------------
// CÓMO SE MIDE, Y QUÉ SE DECLARA
// ---------------------------------------------------------------------
//
// Tres números por semana, y los tres se devuelven por separado para que
// la pantalla pueda mostrarlos y nadie tenga que creer en el veredicto:
//
//   1. LO YA AGENDADO: las citas que esa semana ya tiene.
//   2. LA CAPACIDAD: las horas que la clínica abre esa semana (de
//      `clinica_horario`), por la cantidad de médicos activos, divididas
//      por la duración típica de una cita. Es una capacidad TEÓRICA y se
//      dice así: nadie atiende nueve horas seguidas sin parar.
//   3. LA DEMANDA ESPERADA: el promedio de citas por semana de las
//      últimas doce, multiplicado por el ÍNDICE ESTACIONAL del mes de
//      esa semana. Es lo que agrega el 13b: en diciembre no se espera el
//      promedio del año.
//
// CUÁNDO AVISA: cuando lo ya agendado pasa el 85 % de la capacidad, o
// cuando la demanda esperada la pasa. El 85 % no es un número mágico y
// se dice en la lectura: por encima de eso, una urgencia no entra.
//
// SIN ÍNDICE CONFIABLE NO SE PROYECTA: se avisa solo por lo agendado, y
// la respuesta lo declara con `indiceUsado: null`. Proyectar con un
// índice de confianza baja sería inventar una alarma.
// ---------------------------------------------------------------------

/** Por encima de esto, la semana ya no tiene aire para una urgencia. */
const UMBRAL_LLENO = 0.85;
/** Minutos de una cita típica, cuando la clínica no tiene tipos cargados. */
const MINUTOS_POR_OMISION = 30;

export interface SemanaConRiesgo {
  /** El lunes de esa semana. */
  desde: string;
  hasta: string;
  agendadas: number;
  /** Capacidad teórica en citas. `null` si la clínica no tiene horario. */
  capacidad: number | null;
  ocupacionPct: number | null;
  /** Lo que se espera que llegue, ya con la estación aplicada. */
  demandaEsperada: number | null;
  indiceUsado: number | null;
  confianzaDelIndice: string;
  riesgo: "saturada" | "al_limite" | "normal" | "sin_datos";
  lectura: string;
}

function lunesDe(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // getUTCDay(): 0 es domingo. La semana de la clínica arranca el lunes.
  const dow = x.getUTCDay();
  const resta = dow === 0 ? 6 : dow - 1;
  x.setUTCDate(x.getUTCDate() - resta);
  return x;
}

const ISO = (d: Date) => d.toISOString().slice(0, 10);

export async function semanasQueSeSaturan(
  db: PoolClient,
  tenantId: string,
  semanas = 4
): Promise<{ semanas: SemanaConRiesgo[]; horarioConfigurado: boolean; lectura: string }> {
  // --- La capacidad semanal, de las horas que la clínica abre ---------
  const horario = await db.query<{ dia_semana: number; bloques: unknown; abierto: boolean }>(
    `SELECT dia_semana, bloques, abierto FROM clinica_horario WHERE tenant_id = $1`,
    [tenantId]
  );
  let minutosPorSemana = 0;
  for (const h of horario.rows) {
    if (!h.abierto) continue;
    const bloques = Array.isArray(h.bloques)
      ? (h.bloques as Array<{ desde?: string; hasta?: string }>)
      : [];
    for (const b of bloques) {
      const [hd, md] = (b.desde ?? "").split(":").map(Number);
      const [hh, mh] = (b.hasta ?? "").split(":").map(Number);
      if (!Number.isFinite(hd) || !Number.isFinite(hh)) continue;
      minutosPorSemana += Math.max(0, (hh * 60 + (mh || 0)) - (hd * 60 + (md || 0)));
    }
  }

  const medicos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM personas
      WHERE tenant_id = $1 AND es_medico AND estado = 'activo'`,
    [tenantId]
  );
  const cuantosMedicos = Math.max(1, Number(medicos.rows[0].n));

  const duracion = await db.query<{ minutos: string | null }>(
    `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY duracion_minutos)::text AS minutos
       FROM citas
      WHERE tenant_id = $1 AND duracion_minutos IS NOT NULL
        AND fecha >= current_date - interval '90 days'`,
    [tenantId]
  );
  const minutosCita = Number(duracion.rows[0]?.minutos ?? 0) || MINUTOS_POR_OMISION;

  const capacidadSemanal =
    minutosPorSemana > 0
      ? Math.floor((minutosPorSemana * cuantosMedicos) / minutosCita)
      : null;

  // --- El promedio de las últimas doce semanas ------------------------
  const historico = await db.query<{ promedio: string | null }>(
    `SELECT (count(*)::numeric / 12)::text AS promedio
       FROM citas
      WHERE tenant_id = $1
        AND fecha >= current_date - interval '84 days' AND fecha < current_date
        AND estado <> 'cancelada'`,
    [tenantId]
  );
  const promedioSemanal = Number(historico.rows[0]?.promedio ?? 0);

  // --- Semana por semana ---------------------------------------------
  const salida: SemanaConRiesgo[] = [];
  const base = lunesDe(new Date());
  for (let i = 0; i < semanas; i++) {
    const desde = new Date(base.getTime());
    desde.setUTCDate(desde.getUTCDate() + i * 7);
    const hasta = new Date(desde.getTime());
    hasta.setUTCDate(hasta.getUTCDate() + 6);

    const agendadas = Number(
      (
        await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM citas
            WHERE tenant_id = $1 AND fecha BETWEEN $2::date AND $3::date
              AND estado <> 'cancelada'`,
          [tenantId, ISO(desde), ISO(hasta)]
        )
      ).rows[0].n
    );

    // EL ÍNDICE DEL MES DE ESA SEMANA, del total de la clínica: la
    // agenda no se llena por línea de negocio, se llena entera.
    const mes = desde.getUTCMonth() + 1;
    const idx = await indiceDelMes(db, tenantId, "total", "", mes);
    const indiceUsable = idx.confianza !== "sin_dato" && idx.confianza !== "baja";
    const demandaEsperada =
      promedioSemanal > 0
        ? Math.round(promedioSemanal * (indiceUsable ? idx.indice : 1))
        : null;

    const ocupacion =
      capacidadSemanal && capacidadSemanal > 0 ? agendadas / capacidadSemanal : null;

    let riesgo: SemanaConRiesgo["riesgo"] = "normal";
    if (capacidadSemanal === null || demandaEsperada === null) riesgo = "sin_datos";
    else if (
      (ocupacion ?? 0) >= 1 ||
      (demandaEsperada !== null && demandaEsperada > capacidadSemanal)
    ) {
      riesgo = "saturada";
    } else if ((ocupacion ?? 0) >= UMBRAL_LLENO) riesgo = "al_limite";

    const lectura =
      riesgo === "sin_datos"
        ? capacidadSemanal === null
          ? "No se puede estimar: la clínica no tiene su horario cargado."
          : "No se puede estimar: hacen falta doce semanas de citas para tener un promedio."
        : riesgo === "saturada"
          ? `La semana del ${ISO(desde)} ya tiene ${agendadas} citas sobre una capacidad de ` +
            `${capacidadSemanal}` +
            (demandaEsperada !== null && demandaEsperada > (capacidadSemanal ?? 0)
              ? `, y se esperan ${demandaEsperada}` +
                (indiceUsable
                  ? ` (el mes ${mes} rinde ${idx.indice.toFixed(2)} veces un mes normal)`
                  : "")
              : "") +
            `. Conviene abrir horas o reforzar el equipo.`
          : riesgo === "al_limite"
            ? `La semana del ${ISO(desde)} está al ${Math.round((ocupacion ?? 0) * 100)} % de su ` +
              `capacidad teórica (${agendadas} de ${capacidadSemanal}). Por encima del 85 % una ` +
              `urgencia ya no entra.`
            : `La semana del ${ISO(desde)} tiene ${agendadas} de ${capacidadSemanal} y se esperan ` +
              `${demandaEsperada ?? "—"}: hay lugar.`;

    salida.push({
      desde: ISO(desde),
      hasta: ISO(hasta),
      agendadas,
      capacidad: capacidadSemanal,
      ocupacionPct: ocupacion === null ? null : Math.round(ocupacion * 100),
      demandaEsperada,
      indiceUsado: indiceUsable ? Math.round(idx.indice * 100) / 100 : null,
      confianzaDelIndice: idx.confianza,
      riesgo,
      lectura,
    });
  }

  const enRiesgo = salida.filter((s) => s.riesgo === "saturada" || s.riesgo === "al_limite");
  return {
    semanas: salida,
    horarioConfigurado: capacidadSemanal !== null,
    lectura:
      capacidadSemanal === null
        ? "Sin el horario de la clínica cargado no se puede medir la capacidad de la agenda."
        : enRiesgo.length === 0
          ? `Las próximas ${semanas} semanas tienen lugar: ninguna pasa el 85 % de su capacidad.`
          : `${enRiesgo.length} de las próximas ${semanas} semanas se van a quedar cortas. La ` +
            `capacidad es TEÓRICA —horas abiertas × médicos ÷ duración típica—: nadie atiende ` +
            `nueve horas seguidas, así que el límite real es más bajo.`,
  };
}
