import { PoolClient } from "pg";
import { hoyEnLaClinica } from "../fecha";
import { politicaNumero } from "../clinica/politicas";
import { registrarHistorico } from "../expediente/preventivos";

// ---------------------------------------------------------------------
// LA REVISIÓN DE LA CLÍNICA, ANTES DE QUE SALGA UN CORREO
// ---------------------------------------------------------------------
//
// Medicavet enciende los recordatorios de vacunas el 16 de diciembre con
// **925 vacunas por vencer**, y el desglose medido en producción dice de
// dónde salen: 26 vencen en los próximos 30 días, 55 vencieron hace
// menos de 90, 226 hace entre 91 y 365, y **618 hace más de un año**.
//
// Esas 618 son seis años de historia importada de Digital Vet. Adentro
// hay mascotas que murieron, clientes que se mudaron, vacunas puestas en
// otra clínica y filas duplicadas por la importación. Nadie puede
// separarlas desde la base: lo sabe la clínica, mirando. Esto es la
// pantalla donde lo dice.
//
// ---------------------------------------------------------------------
// LA REGLA DEL CORTE, Y POR QUÉ NO SE REVISA TODO
// ---------------------------------------------------------------------
//
// Pedir que alguien confirme una por una las 925 es la forma más segura
// de que no se revise ninguna. Así que:
//
//   · hasta el corte —90 días por omisión, configurable en Políticas—
//     **se da por aceptado** y el recordatorio sale;
//   · más viejo que el corte queda **por revisar** y no sale nada hasta
//     que alguien lo acepte.
//
// Con el corte en 90 días, en Medicavet eso es 81 que salen solas y 844
// que esperan una decisión.
//
// ---------------------------------------------------------------------
// UNA SOLA DEFINICIÓN, EN LA BASE
// ---------------------------------------------------------------------
//
// El estado de revisión lo calcula `preventivo_estado_revision` (migración
// 285), y lo leen las tres cosas que tienen que coincidir: la lista, los
// contadores de arriba y la compuerta del recordatorio. Si cada una lo
// armara, la pantalla diría «se le va a escribir» y el job no
// escribiría —o, peor, al revés—.
// ---------------------------------------------------------------------

export const POLITICA_DIAS_REVISION = "recordatorios.dias_para_revision";

/** Lo que se puede decidir sobre un vencimiento. */
export type EstadoDeRevision =
  | "aceptada"
  | "aceptada_por_omision"
  | "por_revisar"
  | "eliminada";

export const MOTIVOS_DE_ELIMINACION = [
  "ya_vacunado_en_otro_lugar",
  "fallecido",
  "ya_no_es_cliente",
  "no_aplica",
  "duplicado",
] as const;
export type MotivoDeEliminacion = (typeof MOTIVOS_DE_ELIMINACION)[number];

/**
 * LA COMPUERTA DEL RECORDATORIO, como expresión SQL.
 *
 * Se exporta para que `resumenPreventivos.ts` la pegue en su consulta en
 * vez de escribir una parecida. Espera que la consulta tenga:
 *
 *   · `pv` — una fila de `preventivos_vigentes`;
 *   · `rev` — el `LEFT JOIN preventivos_revision` por `cuidado_id`;
 *   · `$2` = la fecha de hoy en la clínica, `$5` = el corte en días.
 *
 * SOLO FRENA LAS VACUNAS, y hay que decir por qué: la pantalla de
 * revisión es la de «Vacunas por vencer». Si esto frenara también las
 * desparasitaciones, toda desparasitación vencida hace más de 90 días
 * quedaría «por revisar» **sin ninguna pantalla donde aceptarla**, y los
 * recordatorios de desparasitación se apagarían en silencio. Lo
 * eliminado a mano sí frena siempre: si alguien dijo «esta mascota
 * falleció», eso vale para todo.
 */
export const RECORDATORIO_PASA_LA_REVISION = `(
  COALESCE(rev.estado, '') <> 'eliminada'
  AND (
    pv.tipo <> 'vacunacion'
    OR preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $5::int)
       IN ('aceptada', 'aceptada_por_omision')
  )
)`;

export interface FilaDeVacunaPorVencer {
  cuidadoId: string;
  pacienteId: string;
  paciente: string;
  especie: string | null;
  propietarioId: string;
  cliente: string;
  telefono: string | null;
  email: string | null;
  vacuna: string | null;
  /** La fecha en que correspondía. */
  fecha: string;
  /** Positivo si ya pasó; negativo si todavía no vence. */
  diasVencida: number;
  /** El último día en que el cliente vino, por atención o por compra. */
  ultimaVisita: string | null;
  clienteVinoEn12Meses: boolean;
  estadoRevision: EstadoDeRevision;
  motivo: MotivoDeEliminacion | null;
  revisadoPor: string | null;
  revisadoEn: string | null;
}

export interface Contadores {
  aceptadas: number;
  porRevisar: number;
  eliminadas: number;
  /** El corte vigente, para poder explicarlo en la pantalla. */
  diasCorte: number;
}

export interface FiltrosDeLaLista {
  /** `proximas` | `1_90` | `91_365` | `mas_1_ano` */
  antiguedad?: string;
  estado?: EstadoDeRevision;
  especie?: string;
  /** Solo los clientes que vinieron en los últimos 12 meses. */
  vinoEn12Meses?: boolean;
  pagina?: number;
  porPagina?: number;
}

/** Los meses que cuentan como «vino hace poco», igual que en el CRM. */
const MESES_DE_ACTIVIDAD = 12;

/**
 * La última vez que el cliente vino, con el mismo criterio de «visita»
 * que la ficha del cliente: una atención cerrada o una compra no
 * anulada. No se cuenta la cita programada, que no dice que vino.
 */
const ULTIMA_VISITA = `(
  SELECT max(d) FROM (
    SELECT max(a.cerrada_en::date) AS d
      FROM atenciones a
      JOIN pacientes pa2 ON pa2.id = a.paciente_id
     WHERE pa2.propietario_id = pr.id AND a.estado = 'cerrada'
    UNION ALL
    SELECT max(COALESCE(cu.cerrada_en, cu.abierta_en)::date)
      FROM vta_cuentas cu
     WHERE cu.propietario_id = pr.id AND cu.estado <> 'anulada'
  ) v(d)
)`;

export async function listaDeVacunasPorVencer(
  db: PoolClient,
  tenantId: string,
  filtros: FiltrosDeLaLista = {}
): Promise<{ filas: FilaDeVacunaPorVencer[]; total: number; contadores: Contadores }> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const corte = await politicaNumero(db, tenantId, POLITICA_DIAS_REVISION);
  const pagina = Math.max(1, filtros.pagina ?? 1);
  const porPagina = Math.min(200, Math.max(1, filtros.porPagina ?? 50));

  const DESDE = `
    FROM preventivos_vigentes pv
    JOIN pacientes pa ON pa.id = pv.paciente_id
    JOIN propietarios pr ON pr.id = pa.propietario_id
    LEFT JOIN preventivos_revision rev
           ON rev.cuidado_id = pv.id AND rev.tenant_id = pv.tenant_id
    LEFT JOIN personas per ON per.id = rev.revisado_por`;

  // QUIÉNES ENTRAN EN LA LISTA, y es la misma condición para las filas y
  // para los contadores. Si fueran dos, el día que una cambie la
  // pantalla diría «844 por revisar» mostrando otra cosa: es el defecto
  // que Miguel ya encontró en «Estudios por asignar», 2 456 arriba y 0
  // en la lista.
  const QUIENES = `
   WHERE pv.tenant_id = $1
     AND pv.tipo = 'vacunacion'
     AND pv.fecha_proxima_recomendada IS NOT NULL
     -- LA MISMA VENTANA QUE LA TARJETA de Inicio y de Pacientes: lo que
     -- vence en 30 días o ya venció. Si acá fuera otra, el número de la
     -- tarjeta y el de la lista no coincidirían, que es exactamente lo
     -- que esta pantalla viene a explicar.
     AND pv.fecha_proxima_recomendada <= $2::date + 30`;

  const contados = await db.query<{
    aceptadas: number;
    por_revisar: number;
    eliminadas: number;
  }>(
    `SELECT
       count(*) FILTER (WHERE preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int)
                              IN ('aceptada', 'aceptada_por_omision'))::int AS aceptadas,
       count(*) FILTER (WHERE preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int)
                              = 'por_revisar')::int AS por_revisar,
       count(*) FILTER (WHERE rev.estado = 'eliminada')::int AS eliminadas
     ${DESDE}${QUIENES}`,
    [tenantId, hoy, corte]
  );

  const valores: unknown[] = [tenantId, hoy, corte];
  const condiciones: string[] = [];
  const agregar = (sql: string, valor: unknown) => {
    valores.push(valor);
    condiciones.push(sql.replace("$?", `$${valores.length}`));
  };

  if (filtros.estado) {
    agregar(
      `preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int) = $?`,
      filtros.estado
    );
  }
  if (filtros.especie) agregar(`lower(pa.especie) = lower($?)`, filtros.especie);
  if (filtros.antiguedad) {
    // Los cuatro grupos que pidió Miguel, con los días vencida.
    const rangos: Record<string, string> = {
      proximas: `($2::date - pv.fecha_proxima_recomendada) < 1`,
      "1_90": `($2::date - pv.fecha_proxima_recomendada) BETWEEN 1 AND 90`,
      "91_365": `($2::date - pv.fecha_proxima_recomendada) BETWEEN 91 AND 365`,
      mas_1_ano: `($2::date - pv.fecha_proxima_recomendada) > 365`,
    };
    const r = rangos[filtros.antiguedad];
    if (r) condiciones.push(r);
  }
  if (filtros.vinoEn12Meses) {
    // Los 12 meses son una constante del código, no un filtro del
    // usuario: va interpolada y no como parámetro, igual que en el CRM.
    condiciones.push(
      `${ULTIMA_VISITA} >= $2::date - '${MESES_DE_ACTIVIDAD} months'::interval`
    );
  }

  const donde = condiciones.length > 0 ? ` AND ${condiciones.join(" AND ")}` : "";

  const r = await db.query(
    `SELECT pv.id AS cuidado_id, pv.paciente_id, pa.nombre AS paciente, pa.especie,
            pr.id AS propietario_id, pr.nombre AS cliente, pr.telefono, pr.email,
            pv.vacuna,
            pv.fecha_proxima_recomendada::text AS fecha,
            ($2::date - pv.fecha_proxima_recomendada)::int AS dias_vencida,
            ${ULTIMA_VISITA}::text AS ultima_visita,
            (${ULTIMA_VISITA} >= $2::date - '${MESES_DE_ACTIVIDAD} months'::interval) AS vino_en_12,
            preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int) AS estado_revision,
            rev.motivo,
            per.nombre AS revisado_por,
            rev.revisado_en::text AS revisado_en,
            count(*) OVER ()::int AS total
     ${DESDE}${QUIENES}${donde}
     ORDER BY pv.fecha_proxima_recomendada ASC, pa.nombre
     LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
    valores
  );

  return {
    filas: r.rows.map((f: Record<string, unknown>) => ({
      cuidadoId: String(f.cuidado_id),
      pacienteId: String(f.paciente_id),
      paciente: String(f.paciente),
      especie: (f.especie as string) ?? null,
      propietarioId: String(f.propietario_id),
      cliente: String(f.cliente),
      telefono: (f.telefono as string) ?? null,
      email: (f.email as string) ?? null,
      vacuna: (f.vacuna as string) ?? null,
      fecha: String(f.fecha),
      diasVencida: Number(f.dias_vencida),
      ultimaVisita: (f.ultima_visita as string) ?? null,
      clienteVinoEn12Meses: Boolean(f.vino_en_12),
      estadoRevision: f.estado_revision as EstadoDeRevision,
      motivo: (f.motivo as MotivoDeEliminacion) ?? null,
      revisadoPor: (f.revisado_por as string) ?? null,
      revisadoEn: (f.revisado_en as string) ?? null,
    })),
    total: r.rows.length > 0 ? Number(r.rows[0].total) : 0,
    contadores: {
      aceptadas: contados.rows[0].aceptadas,
      porRevisar: contados.rows[0].por_revisar,
      eliminadas: contados.rows[0].eliminadas,
      diasCorte: corte,
    },
  };
}

/**
 * Aceptar o eliminar, de uno o de varios.
 *
 * ACEPTAR BORRA LA FILA en vez de escribir `estado = 'aceptada'` cuando
 * la regla ya la aceptaba sola. Si no, la tabla se llenaría de filas que
 * no dicen nada —«acepto lo que ya estaba aceptado»— y el contador de
 * «eliminadas» del día que alguien cambie el corte quedaría mintiendo.
 * Cuando el corte la dejaría «por revisar», la fila SÍ se escribe: ahí la
 * aceptación es una decisión.
 */
export async function revisar(
  db: PoolClient,
  tenantId: string,
  datos: {
    cuidadoIds: string[];
    accion: "aceptar" | "eliminar";
    motivo?: MotivoDeEliminacion;
    motivoFecha?: string | null;
    nota?: string | null;
  },
  personaId: string
): Promise<{ revisadas: number }> {
  if (datos.cuidadoIds.length === 0) return { revisadas: 0 };
  if (datos.accion === "eliminar" && !datos.motivo) {
    throw new Error("Sacar una vacuna de la lista pide decir por qué.");
  }
  if (datos.accion === "eliminar" && !MOTIVOS_DE_ELIMINACION.includes(datos.motivo!)) {
    throw new Error(`Motivo desconocido: ${datos.motivo}`);
  }

  if (datos.accion === "eliminar") {
    const r = await db.query(
      `INSERT INTO preventivos_revision
         (tenant_id, cuidado_id, estado, motivo, motivo_fecha, nota, revisado_por)
       SELECT $1, pv.id, 'eliminada', $3, $4::date, $5, $6
         FROM preventivos_vigentes pv
        WHERE pv.tenant_id = $1 AND pv.id = ANY($2::uuid[])
       ON CONFLICT (tenant_id, cuidado_id) DO UPDATE
         SET estado = 'eliminada', motivo = EXCLUDED.motivo,
             motivo_fecha = EXCLUDED.motivo_fecha, nota = EXCLUDED.nota,
             revisado_por = EXCLUDED.revisado_por, revisado_en = now()`,
      [
        tenantId,
        datos.cuidadoIds,
        datos.motivo,
        datos.motivoFecha ?? null,
        datos.nota ?? null,
        personaId,
      ]
    );
    return { revisadas: r.rowCount ?? 0 };
  }

  const hoy = await hoyEnLaClinica(db, tenantId);
  const corte = await politicaNumero(db, tenantId, POLITICA_DIAS_REVISION);
  // Las que la regla ya aceptaba: alcanza con borrar lo que hubiera.
  await db.query(
    `DELETE FROM preventivos_revision rev
      USING preventivos_vigentes pv
      WHERE rev.tenant_id = $1 AND rev.cuidado_id = pv.id
        AND pv.id = ANY($2::uuid[])
        AND ($3::date - pv.fecha_proxima_recomendada) <= $4::int`,
    [tenantId, datos.cuidadoIds, hoy, corte]
  );
  const r = await db.query(
    `INSERT INTO preventivos_revision (tenant_id, cuidado_id, estado, revisado_por)
     SELECT $1, pv.id, 'aceptada', $5
       FROM preventivos_vigentes pv
      WHERE pv.tenant_id = $1 AND pv.id = ANY($2::uuid[])
        AND ($3::date - pv.fecha_proxima_recomendada) > $4::int
     ON CONFLICT (tenant_id, cuidado_id) DO UPDATE
       SET estado = 'aceptada', motivo = NULL, motivo_fecha = NULL,
           revisado_por = EXCLUDED.revisado_por, revisado_en = now()`,
    [tenantId, datos.cuidadoIds, hoy, corte, personaId]
  );
  return { revisadas: (r.rowCount ?? 0) + datos.cuidadoIds.length };
}

/**
 * «Se la pusimos y no quedó registrada»: registra la aplicación y cierra
 * el vencimiento.
 *
 * No escribe ninguna revisión, y eso es a propósito: al aparecer una
 * aplicación nueva, `preventivos_vigentes` pasa a mostrarla y la fila
 * vieja —con su revisión, si tenía— sale de la lista sola. Ver el
 * encabezado de la migración 285.
 */
export async function registrarAplicada(
  db: PoolClient,
  tenantId: string,
  datos: { cuidadoId: string; fechaAplicacion?: string; lote?: string | null },
  personaId: string
): Promise<{ id: string; proxima: string }> {
  const previo = await db.query<{
    paciente_id: string;
    vacuna: string | null;
    producto_id: string | null;
  }>(
    `SELECT paciente_id, vacuna, producto_id FROM cuidados_preventivos
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, datos.cuidadoId]
  );
  if (previo.rows.length === 0) {
    throw new Error("No encontré esa vacuna en el expediente.");
  }
  const p = previo.rows[0];
  const hoy = await hoyEnLaClinica(db, tenantId);
  // POR EL MISMO CAMINO QUE EL REGISTRO HISTÓRICO, que ya calcula la
  // próxima fecha con el protocolo del producto o de la especie. Escribir
  // acá un `INSERT` propio sería la segunda forma de registrar una
  // vacuna, con otra próxima fecha.
  return registrarHistorico(
    db,
    tenantId,
    {
      pacienteId: p.paciente_id,
      tipo: "vacunacion",
      nombre: p.vacuna ?? "Vacuna",
      productoId: p.producto_id,
      fechaAplicacion: datos.fechaAplicacion ?? hoy,
      lote: datos.lote ?? null,
      lugar: "en la clínica",
    },
    personaId
  );
}
