import { PoolClient } from "pg";
import { estadoDelArqueo } from "./arqueos";

// ---------------------------------------------------------------------
// LAS ALERTAS DE CONTROLADOS (§9 del prompt 19)
//
// Seis alertas, todas **deterministas**: salen de contar filas, no de
// una opinión del modelo. «Sin dato no hay recomendación» quiere decir
// que cuando falta el dato la alerta NO aparece, en vez de aparecer con
// un número inventado.
//
// La sexta —el consumo de una persona muy por encima de su promedio—
// es la única que compara, y por eso lleva **el detalle de los asientos
// que la explican**: una alerta que dice «Ana consumió mucho» y no
// muestra cuánto ni de qué es una acusación, no un aviso.
// ---------------------------------------------------------------------

export type ClaseDeAlerta =
  | "arqueo_vencido"
  | "diferencia_en_arqueo"
  | "envase_vencido"
  | "desecho_sin_testigo"
  | "lote_por_vencer"
  | "consumo_fuera_de_rango";

export interface AlertaControlados {
  clase: ClaseDeAlerta;
  /** Una línea, la que se lee en la campana. */
  titulo: string;
  /** Qué hacer, en una frase. */
  queHacer: string;
  gravedad: "alta" | "media";
  /** Lo que sostiene la alerta: filas, números, nombres. */
  detalle: unknown;
}

/** Días antes del vencimiento en que un lote ya es noticia. */
export const DIAS_PARA_AVISAR_VENCIMIENTO = 60;

/**
 * Cuántas veces el promedio es «muy por encima».
 *
 * DOS, y no 1,5 ni 3. Con 1,5 una semana con dos cirugías largas ya
 * suena la alarma, y la alarma que suena por nada se apaga. Con 3, un
 * desvío sostenido pasa desapercibido medio año.
 */
export const VECES_EL_PROMEDIO = 2;

/** Mínimo de asientos de una persona para que comparar signifique algo. */
const MINIMO_PARA_COMPARAR = 5;

export async function alertasDeControlados(
  db: PoolClient,
  tenantId: string,
  opciones: { diasDelPeriodo?: number } = {}
): Promise<AlertaControlados[]> {
  const dias = opciones.diasDelPeriodo ?? 30;
  const alertas: AlertaControlados[] = [];

  // --- 1. El arqueo vencido ------------------------------------------
  const arqueo = await estadoDelArqueo(db, tenantId);
  if (arqueo.vencido) {
    alertas.push({
      clase: "arqueo_vencido",
      titulo:
        arqueo.ultimoEn === null
          ? "Nunca se arqueó el armario de controlados"
          : `El arqueo de controlados está atrasado ${arqueo.diasDeAtraso} día(s)`,
      queHacer: "Abrir un arqueo desde Controlados › Arqueos y contar con un testigo.",
      gravedad: "alta",
      detalle: arqueo,
    });
  }

  // --- 2. La diferencia del último arqueo cerrado --------------------
  const dif = await db.query<{
    id: string;
    cerrado_en: string;
    lineas_con_diferencia: number;
    productos: string[];
  }>(
    `SELECT a.id, a.cerrado_en::text, a.lineas_con_diferencia,
            ARRAY(SELECT p.nombre FROM ctl_arqueo_lineas li
                    JOIN inv_productos p ON p.id = li.producto_id
                   WHERE li.arqueo_id = a.id AND li.diferencia IS NOT NULL
                     AND li.diferencia <> 0
                   ORDER BY p.nombre) AS productos
       FROM ctl_arqueos a
      WHERE a.tenant_id = $1 AND a.estado = 'cerrado' AND a.lineas_con_diferencia > 0
      ORDER BY a.cerrado_en DESC
      LIMIT 1`,
    [tenantId]
  );
  if (dif.rows[0]) {
    const d = dif.rows[0];
    alertas.push({
      clase: "diferencia_en_arqueo",
      titulo: `El último arqueo cerró con ${d.lineas_con_diferencia} diferencia(s)`,
      queHacer: "Revisar el arqueo y su justificación en Controlados › Arqueos.",
      gravedad: "alta",
      detalle: { arqueoId: d.id, cerradoEn: d.cerrado_en, productos: d.productos },
    });
  }

  // --- 3. Los frascos abiertos pasados de plazo ----------------------
  const envases = await db.query<{
    id: string;
    codigo: string;
    producto: string;
    restante: string;
    unidad: string;
    vence_en: string;
    dias: string;
  }>(
    `SELECT e.id, e.codigo, p.nombre AS producto, e.contenido_restante::text AS restante,
            COALESCE(p.unidad_control, p.unidad_base) AS unidad,
            e.vence_en::text, (CURRENT_DATE - e.vence_en)::text AS dias
       FROM ctl_envases e
       JOIN inv_productos p ON p.id = e.producto_id
      WHERE e.tenant_id = $1 AND e.estado = 'abierto'
        AND e.vence_en IS NOT NULL AND e.vence_en < CURRENT_DATE
      ORDER BY e.vence_en`,
    [tenantId]
  );
  if (envases.rows.length > 0) {
    alertas.push({
      clase: "envase_vencido",
      titulo:
        envases.rows.length === 1
          ? `El frasco ${envases.rows[0].codigo} de ${envases.rows[0].producto} pasó su plazo de uso`
          : `${envases.rows.length} frascos abiertos pasaron su plazo de uso`,
      queHacer: "Cerrarlos y desechar el sobrante con un testigo.",
      gravedad: "media",
      detalle: envases.rows.map((f) => ({
        envaseId: f.id,
        codigo: f.codigo,
        producto: f.producto,
        restante: Number(f.restante),
        unidad: f.unidad,
        venceEn: f.vence_en,
        diasDeAtraso: Number(f.dias),
      })),
    });
  }

  // --- 4. Los desechos esperando testigo -----------------------------
  const pend = await db.query<{ n: string; productos: string[] }>(
    `SELECT count(*)::text AS n,
            ARRAY(SELECT DISTINCT p.nombre FROM ctl_desechos_pendientes d2
                    JOIN inv_productos p ON p.id = d2.producto_id
                   WHERE d2.tenant_id = $1 AND d2.estado = 'pendiente') AS productos
       FROM ctl_desechos_pendientes d
      WHERE d.tenant_id = $1 AND d.estado = 'pendiente'`,
    [tenantId]
  );
  if (Number(pend.rows[0].n) > 0) {
    alertas.push({
      clase: "desecho_sin_testigo",
      titulo: `${pend.rows[0].n} desecho(s) esperan testigo`,
      queHacer:
        "Otra persona con el permiso de testigo tiene que confirmarlos desde su propia sesión. Hasta entonces, esa sustancia sigue contando en el libro.",
      gravedad: "alta",
      detalle: { cuantos: Number(pend.rows[0].n), productos: pend.rows[0].productos },
    });
  }

  // --- 5. Los lotes por vencer con saldo en el libro -----------------
  const lotes = await db.query<{
    lote_id: string;
    lote: string;
    producto: string;
    vence: string;
    dias: string;
    saldo: string;
    unidad: string;
  }>(
    `SELECT DISTINCT ON (l.id)
            l.id AS lote_id, l.numero AS lote, p.nombre AS producto,
            l.vencimiento_efectivo::text AS vence,
            (l.vencimiento_efectivo - CURRENT_DATE)::text AS dias,
            lib.saldo::text, lib.unidad
       FROM inv_lotes l
       JOIN inv_productos p ON p.id = l.producto_id
       JOIN ctl_libro lib ON lib.lote_id = l.id AND lib.tenant_id = $1
      WHERE p.sustancia_controlada_id IS NOT NULL
        AND l.vencimiento_efectivo IS NOT NULL
        AND l.vencimiento_efectivo <= CURRENT_DATE + $2::int
      ORDER BY l.id, lib.creado_en DESC, lib.id DESC`,
    [tenantId, DIAS_PARA_AVISAR_VENCIMIENTO]
  );
  const porVencer = lotes.rows.filter((f) => Number(f.saldo) > 0);
  if (porVencer.length > 0) {
    alertas.push({
      clase: "lote_por_vencer",
      titulo:
        porVencer.length === 1
          ? `El lote ${porVencer[0].lote} de ${porVencer[0].producto} vence en ${porVencer[0].dias} día(s)`
          : `${porVencer.length} lotes de controlados vencen en menos de ${DIAS_PARA_AVISAR_VENCIMIENTO} días`,
      queHacer:
        "Lo que no se vaya a usar hay que desecharlo con testigo antes de que venza, no después.",
      gravedad: "media",
      detalle: porVencer.map((f) => ({
        loteId: f.lote_id,
        lote: f.lote,
        producto: f.producto,
        venceEn: f.vence,
        dias: Number(f.dias),
        saldo: Number(f.saldo),
        unidad: f.unidad,
      })),
    });
  }

  // --- 6. El consumo de una persona, contra su propio promedio -------
  //
  // SE COMPARA CONTRA EL PROMEDIO DE LA CLÍNICA en el mismo período, no
  // contra el histórico de esa persona: un médico nuevo no tiene
  // histórico, y el que más opera siempre va a consumir más que su
  // propio promedio de hace un año.
  const consumo = await db.query<{
    responsable_id: string;
    persona: string;
    producto: string;
    asientos: string;
    total: string;
    unidad: string;
    promedio_clinica: string;
  }>(
    `WITH porPersona AS (
       SELECT l.responsable_id, l.producto_id, l.unidad,
              count(*)::int AS asientos,
              sum(abs(l.cantidad)) AS total
         FROM ctl_libro l
        WHERE l.tenant_id = $1 AND l.tipo = 'administracion'
          AND l.creado_en >= now() - ($2::int || ' days')::interval
          AND l.responsable_id IS NOT NULL
        GROUP BY l.responsable_id, l.producto_id, l.unidad
     ), promedio AS (
       SELECT producto_id, unidad, avg(total) AS media, count(*)::int AS personas
         FROM porPersona GROUP BY producto_id, unidad
     )
     SELECT pp.responsable_id, per.nombre AS persona, p.nombre AS producto,
            pp.asientos::text, pp.total::text, pp.unidad,
            pr.media::text AS promedio_clinica
       FROM porPersona pp
       JOIN promedio pr ON pr.producto_id = pp.producto_id AND pr.unidad = pp.unidad
       JOIN inv_productos p ON p.id = pp.producto_id
       LEFT JOIN personas per ON per.id = pp.responsable_id
      WHERE pr.personas > 1
        AND pp.asientos >= $3::int
        AND pp.total > pr.media * $4::numeric
      ORDER BY pp.total DESC`,
    [tenantId, dias, MINIMO_PARA_COMPARAR, VECES_EL_PROMEDIO]
  );
  for (const c of consumo.rows) {
    // EL DETALLE: los asientos que lo explican, no solo el número.
    const asientos = await db.query<{
      creado_en: string;
      cantidad: string;
      paciente: string | null;
      motivo: string | null;
    }>(
      `SELECT l.creado_en::text, l.cantidad::text, pac.nombre AS paciente, l.motivo
         FROM ctl_libro l
         LEFT JOIN pacientes pac ON pac.id = l.paciente_id
        WHERE l.tenant_id = $1 AND l.tipo = 'administracion'
          AND l.responsable_id = $2
          AND l.producto_id = (SELECT id FROM inv_productos WHERE nombre = $3 LIMIT 1)
          AND l.creado_en >= now() - ($4::int || ' days')::interval
        ORDER BY l.creado_en DESC`,
      [tenantId, c.responsable_id, c.producto, dias]
    );
    alertas.push({
      clase: "consumo_fuera_de_rango",
      titulo: `${c.persona ?? "Alguien"} administró ${Number(c.total)} ${c.unidad} de ${
        c.producto
      } en ${dias} días, contra un promedio de ${Number(Number(c.promedio_clinica).toFixed(2))}`,
      queHacer:
        "Mirar los asientos del detalle: puede ser una semana con más cirugías, o un dato mal cargado, o algo que hay que preguntar.",
      gravedad: "media",
      detalle: {
        personaId: c.responsable_id,
        persona: c.persona,
        producto: c.producto,
        total: Number(c.total),
        unidad: c.unidad,
        promedioClinica: Number(c.promedio_clinica),
        vecesElPromedio: Number((Number(c.total) / Number(c.promedio_clinica)).toFixed(2)),
        asientos: asientos.rows.map((a) => ({
          cuando: a.creado_en,
          cantidad: Number(a.cantidad),
          paciente: a.paciente,
          motivo: a.motivo,
        })),
      },
    });
  }

  return alertas;
}
