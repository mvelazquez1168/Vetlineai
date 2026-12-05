import { PoolClient } from "pg";
import { politicaBooleana, politicaNumero } from "../clinica/politicas";

// ---------------------------------------------------------------------
// LA PURGA DE LOS ENVÍOS POR RETENCIÓN (punto 25, §2)
//
// Pasado el plazo que fija la clínica, se borra EL CONTENIDO de los
// mensajes viejos —el asunto y el cuerpo— y se conserva el registro
// mínimo: fecha, tipo, origen, canal, estado y de quién era.
//
// ---------------------------------------------------------------------
// POR QUÉ SE BORRA EL CONTENIDO Y NO LA FILA
// ---------------------------------------------------------------------
//
// Porque de la fila dependen tres cosas que la clínica usa todos los
// días y que no tienen nada de personal:
//
//   · los TOPES DE FRECUENCIA del CRM («no más de 4 promocionales por
//     cliente y mes») se cuentan sobre `crm_mensajes`;
//   · la MEDICIÓN DE CAMPAÑAS compara quién recibió contra quién compró;
//   · el HISTORIAL DE RECORDATORIOS evita escribirle dos veces lo mismo
//     al mismo dueño.
//
// Lo que pesa y lo que es personal es el CUERPO del mensaje. Eso es lo
// que se va.
//
// ---------------------------------------------------------------------
// LO QUE NO SE PURGA NUNCA
// ---------------------------------------------------------------------
//
// La evidencia legal de la clínica:
//
//   · `crm_consentimientos` y `crm_consentimiento_historial` —qué
//     autorizó cada cliente y cuándo—, que además tienen un trigger que
//     prohíbe UPDATE y DELETE;
//   · `exp_consentimientos` —los consentimientos clínicos firmados—;
//   · las bajas de avisos, que viven en el mismo historial.
//
// Ninguna de esas tablas se menciona en este archivo, y el verificador
// comprueba que después de purgar siguen intactas. Es la clase de
// promesa que no alcanza con escribir.
// ---------------------------------------------------------------------

export interface PlanDePurga {
  modo: "simulacion" | "real";
  retencionMeses: number;
  /** Desde qué fecha hacia atrás se borra el contenido. */
  cortaEn: string;
  borradoTotalActivo: boolean;
  borradoTotalAnios: number | null;
  /** Desde qué fecha hacia atrás se borra la fila entera. */
  borradoTotalCortaEn: string | null;
  porTabla: Record<string, number>;
  total: number;
}

/** Las tablas que guardan contenido de un mensaje al cliente. */
const CONTENIDO: Array<{
  tabla: string;
  /** Qué columnas se vacían. */
  columnas: string[];
  /** La columna que dice cuándo se mandó. */
  fecha: string;
  /** La marca de purga. */
  marca: string;
}> = [
  {
    tabla: "correos_enviados",
    columnas: ["asunto"],
    fecha: "enviado_en",
    marca: "contenido_purgado_en",
  },
  {
    tabla: "notificaciones",
    columnas: ["asunto", "contenido", "datos_correo"],
    fecha: "creado_en",
    marca: "contenido_purgado_en",
  },
  {
    tabla: "crm_mensajes",
    columnas: ["contenido"],
    fecha: "creado_en",
    marca: "contenido_purgado_en",
  },
  {
    tabla: "wa_envios",
    columnas: ["texto", "texto_original", "nota_omision"],
    fecha: "creado_en",
    marca: "texto_purgado_en",
  },
];

async function parametros(
  db: PoolClient,
  tenantId: string
): Promise<{ retencionMeses: number; borradoTotalActivo: boolean; borradoTotalAnios: number }> {
  const retencionMeses = await politicaNumero(db, tenantId, "envios.retencion_meses").catch(
    () => 24
  );
  const borradoTotalActivo = await politicaBooleana(
    db,
    tenantId,
    "envios.borrado_total_activo"
  ).catch(() => false);
  const borradoTotalAnios = await politicaNumero(db, tenantId, "envios.borrado_total_anios").catch(
    () => 5
  );
  return { retencionMeses, borradoTotalActivo, borradoTotalAnios };
}

/**
 * Qué se borraría, sin borrar nada.
 *
 * Es la misma cuenta que hace la purga de verdad —las dos usan
 * `CONTENIDO` y los mismos plazos—, así que el número que muestra la
 * pantalla es el que se va a ejecutar. Una simulación que contara de
 * otra forma no serviría para decidir.
 */
export async function simularPurgaDeEnvios(
  db: PoolClient,
  tenantId: string
): Promise<PlanDePurga> {
  const { retencionMeses, borradoTotalActivo, borradoTotalAnios } = await parametros(db, tenantId);
  const porTabla: Record<string, number> = {};
  let total = 0;

  for (const t of CONTENIDO) {
    const r = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ${t.tabla}
        WHERE tenant_id = $1
          AND ${t.fecha} < now() - ($2::text || ' months')::interval
          AND ${t.marca} IS NULL
          AND (${t.columnas.map((c) => `${c} IS NOT NULL`).join(" OR ")})`,
      [tenantId, String(retencionMeses)]
    );
    porTabla[t.tabla] = Number(r.rows[0].n);
    total += Number(r.rows[0].n);
  }

  if (borradoTotalActivo) {
    for (const t of CONTENIDO) {
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ${t.tabla}
          WHERE tenant_id = $1 AND ${t.fecha} < now() - ($2::text || ' years')::interval`,
        [tenantId, String(borradoTotalAnios)]
      );
      porTabla[`${t.tabla} (fila entera)`] = Number(r.rows[0].n);
      total += Number(r.rows[0].n);
    }
  }

  const corte = await db.query<{ contenido: string; total: string | null }>(
    `SELECT (now() - ($1::text || ' months')::interval)::date::text AS contenido,
            CASE WHEN $2::boolean
                 THEN (now() - ($3::text || ' years')::interval)::date::text
            END AS total`,
    [String(retencionMeses), borradoTotalActivo, String(borradoTotalAnios)]
  );

  return {
    modo: "simulacion",
    retencionMeses,
    cortaEn: corte.rows[0].contenido,
    borradoTotalActivo,
    borradoTotalAnios: borradoTotalActivo ? borradoTotalAnios : null,
    borradoTotalCortaEn: corte.rows[0].total,
    porTabla,
    total,
  };
}

/**
 * Borra el contenido viejo y deja constancia.
 *
 * `ejecutadoPor` en `null` cuando la corrió el trabajo diario.
 */
export async function purgarEnvios(
  db: PoolClient,
  tenantId: string,
  ejecutadoPor: string | null = null
): Promise<PlanDePurga> {
  const plan = await simularPurgaDeEnvios(db, tenantId);
  const porTabla: Record<string, number> = {};
  let total = 0;

  for (const t of CONTENIDO) {
    const sets = t.columnas.map((c) => `${c} = NULL`).join(", ");
    const r = await db.query(
      `UPDATE ${t.tabla}
          SET ${sets}, ${t.marca} = now()
        WHERE tenant_id = $1
          AND ${t.fecha} < now() - ($2::text || ' months')::interval
          AND ${t.marca} IS NULL
          AND (${t.columnas.map((c) => `${c} IS NOT NULL`).join(" OR ")})`,
      [tenantId, String(plan.retencionMeses)]
    );
    porTabla[t.tabla] = r.rowCount ?? 0;
    total += r.rowCount ?? 0;
  }

  if (plan.borradoTotalActivo && plan.borradoTotalAnios !== null) {
    for (const t of CONTENIDO) {
      const r = await db.query(
        `DELETE FROM ${t.tabla}
          WHERE tenant_id = $1 AND ${t.fecha} < now() - ($2::text || ' years')::interval`,
        [tenantId, String(plan.borradoTotalAnios)]
      );
      porTabla[`${t.tabla} (fila entera)`] = r.rowCount ?? 0;
      total += r.rowCount ?? 0;
    }
  }

  await db.query(
    `INSERT INTO envios_purga_corridas
       (tenant_id, modo, retencion_meses, borrado_total_anios, por_tabla, ejecutado_por)
     VALUES ($1, 'real', $2, $3, $4::jsonb, $5)`,
    [
      tenantId,
      plan.retencionMeses,
      plan.borradoTotalAnios,
      JSON.stringify(porTabla),
      ejecutadoPor,
    ]
  );

  return { ...plan, modo: "real", porTabla, total };
}

/** Anota que alguien miró qué se iba a borrar. */
export async function anotarSimulacion(
  db: PoolClient,
  tenantId: string,
  plan: PlanDePurga,
  ejecutadoPor: string | null
): Promise<void> {
  await db.query(
    `INSERT INTO envios_purga_corridas
       (tenant_id, modo, retencion_meses, borrado_total_anios, por_tabla, ejecutado_por)
     VALUES ($1, 'simulacion', $2, $3, $4::jsonb, $5)`,
    [
      tenantId,
      plan.retencionMeses,
      plan.borradoTotalAnios,
      JSON.stringify(plan.porTabla),
      ejecutadoPor,
    ]
  );
}

export interface CorridaDePurga {
  id: string;
  modo: string;
  retencionMeses: number;
  borradoTotalAnios: number | null;
  porTabla: Record<string, number>;
  corridaEn: string;
  ejecutadoPor: string | null;
}

export async function corridasDePurga(
  db: PoolClient,
  tenantId: string,
  limite = 20
): Promise<CorridaDePurga[]> {
  const r = await db.query<{
    id: string;
    modo: string;
    retencion_meses: number;
    borrado_total_anios: number | null;
    por_tabla: Record<string, number>;
    corrida_en: string;
    ejecutado_por: string | null;
  }>(
    `SELECT c.id, c.modo, c.retencion_meses, c.borrado_total_anios, c.por_tabla,
            c.corrida_en::text, p.nombre AS ejecutado_por
       FROM envios_purga_corridas c
       LEFT JOIN personas p ON p.id = c.ejecutado_por
      WHERE c.tenant_id = $1
      ORDER BY c.corrida_en DESC
      LIMIT $2`,
    [tenantId, limite]
  );
  return r.rows.map((f) => ({
    id: f.id,
    modo: f.modo,
    retencionMeses: f.retencion_meses,
    borradoTotalAnios: f.borrado_total_anios,
    porTabla: f.por_tabla ?? {},
    corridaEn: f.corrida_en,
    ejecutadoPor: f.ejecutado_por,
  }));
}
