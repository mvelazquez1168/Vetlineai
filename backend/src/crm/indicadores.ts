import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// INDICADORES POR CLIENTE — prompt 14, §6.
//
// Tres números, y los tres explican su valor en una frase. No es una
// cortesía de interfaz: son números que se usan para decidir a quién
// llamar, y «riesgo alto» sin el motivo hace que la recepción llame al
// que el sistema eligió sin entender por qué.
//
// ---------------------------------------------------------------------
// LA REGLA QUE ATRAVIESA LOS TRES: SIN HISTORIAL, NO HAY NÚMERO
// ---------------------------------------------------------------------
//
// Con menos de tres visitas no hay intervalo habitual, así que no hay
// riesgo de abandono: hay «sin historial suficiente». Es la misma
// decisión del 13 y del 13b, y por el mismo motivo — un riesgo alto
// calculado sobre dos visitas manda a la recepción a llamar a alguien
// que vino por primera vez el mes pasado.
// ---------------------------------------------------------------------

export type NivelRiesgo = "bajo" | "medio" | "alto" | "sin_historial";
export type Nivel = "baja" | "media" | "alta";

export interface ValorDeVida {
  /** Margen acumulado real, del diccionario del 12. */
  margenAcumulado: number;
  /** Lo facturado, para contexto. */
  gastoAcumulado: number;
  /** La proyección, APARTE y con su supuesto. */
  proyeccion: number | null;
  supuesto: string;
  lectura: string;
}

export interface RiesgoAbandono {
  nivel: NivelRiesgo;
  visitas: number;
  diasSinVenir: number | null;
  /** Su propio intervalo habitual, en días. */
  intervaloHabitual: number | null;
  lectura: string;
}

export interface Propension {
  linea: string;
  nivel: Nivel;
  /** Qué proporción de los clientes parecidos usa esa línea. */
  adhesionDeParecidos: number | null;
  lectura: string;
}

export interface IndicadoresCliente {
  propietarioId: string;
  valorDeVida: ValorDeVida;
  riesgo: RiesgoAbandono;
  propension: Propension[];
}

/**
 * VALOR DE VIDA: lo que dejó más lo que probablemente deje.
 *
 * El margen acumulado sale de `vta_cargos` menos el costo de
 * `inv_movimientos`, que es la definición del 12. La proyección es
 * deliberadamente simple —frecuencia histórica × ticket histórico × 24
 * meses— y VA APARTE, con su supuesto escrito.
 *
 * POR QUÉ NO UN MODELO: un valor de vida con descuento financiero y
 * curva de supervivencia sobre una clínica de 300 clientes es precisión
 * fingida. Lo que la dirección necesita saber es «este cliente vale como
 * diez de los otros», y eso lo dice la cuenta simple.
 *
 * LOS CARGOS SIN COSTO NO SE CUENTAN COMO MARGEN COMPLETO: igual que en
 * el 12, si hay ítems sin costo cargado el margen se marca como parcial
 * en la lectura, en vez de hacer pasar el ingreso entero por margen.
 */
export async function valorDeVida(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<ValorDeVida> {
  const r = await db.query<{
    gasto: string;
    costo: string;
    sin_costo: number;
    visitas: number;
    primera: string | null;
    ultima: string | null;
  }>(
    `SELECT COALESCE(sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)), 0)
              ::numeric(14,2)::text AS gasto,
            COALESCE(sum(m.cantidad_base * m.costo_unitario), 0)::numeric(14,2)::text AS costo,
            count(*) FILTER (
              WHERE c.presentacion_id IS NOT NULL
                AND (m.costo_unitario IS NULL OR m.costo_unitario = 0)
            )::int AS sin_costo,
            count(DISTINCT cu.id)::int AS visitas,
            min(cu.abierta_en)::date::text AS primera,
            max(cu.abierta_en)::date::text AS ultima
       FROM vta_cuentas cu
       JOIN vta_cargos c ON c.cuenta_id = cu.id AND c.anulado_en IS NULL
       LEFT JOIN inv_movimientos m ON m.id = c.movimiento_id
      WHERE cu.tenant_id = $1 AND cu.propietario_id = $2`,
    [tenantId, propietarioId]
  );
  const f = r.rows[0];
  const gasto = Number(f.gasto);
  const margen = gasto - Number(f.costo);

  let proyeccion: number | null = null;
  let supuesto =
    "Sin al menos dos visitas no hay con qué proyectar: el valor que se muestra es solo lo que ya dejó.";
  if (f.visitas >= 2 && f.primera && f.ultima && f.primera !== f.ultima) {
    const dias =
      (new Date(`${f.ultima}T00:00:00Z`).getTime() -
        new Date(`${f.primera}T00:00:00Z`).getTime()) /
      86400000;
    const visitasPorAnio = dias > 0 ? (f.visitas / dias) * 365 : 0;
    const margenPorVisita = f.visitas > 0 ? margen / f.visitas : 0;
    proyeccion = Math.round(visitasPorAnio * margenPorVisita * 2 * 100) / 100;
    supuesto =
      `Supone que sigue viniendo al mismo ritmo (${visitasPorAnio.toFixed(1)} visitas al año) ` +
      `dejando el mismo margen por visita (${moneda(margenPorVisita)}), durante dos años. ` +
      `No es una promesa: es la cuenta más simple que se puede revisar a mano.`;
  }

  return {
    margenAcumulado: Math.round(margen * 100) / 100,
    gastoAcumulado: gasto,
    proyeccion,
    supuesto,
    lectura:
      `Dejó ${moneda(gasto)} en ${f.visitas} visita(s), con un margen de ${moneda(margen)}` +
      (f.sin_costo > 0
        ? `. Ojo: ${f.sin_costo} cargo(s) salieron de inventario sin costo cargado, así que el ` +
          `margen real es MENOR que ese.`
        : ".") +
      (proyeccion !== null
        ? ` Si sigue como viene, en dos años dejaría unos ${moneda(proyeccion)} más.`
        : ""),
  };
}

/**
 * RIESGO DE ABANDONO, contra SU PROPIO intervalo.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ CONTRA SU PROPIO INTERVALO Y NO CONTRA UN PROMEDIO
 * ---------------------------------------------------------------------
 *
 * Un cliente que viene cada cuatro meses y lleva catorce sin venir está
 * en riesgo. Uno que viene una vez al año y lleva catorce meses, también
 * — pero mucho menos. Con un umbral único de «seis meses sin venir», el
 * primero no aparecería hasta que fuera tarde y el segundo aparecería
 * siempre.
 *
 * El intervalo habitual es la MEDIANA de los días entre visitas, no el
 * promedio: una urgencia al día siguiente de un control mete un
 * intervalo de 1 día que baja el promedio y vuelve a todo el mundo de
 * riesgo alto.
 *
 * Los cortes: 2× su intervalo es medio, 3× es alto. Son redondos y están
 * acá para poder discutirlos.
 */
export async function riesgoDeAbandono(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<RiesgoAbandono> {
  const r = await db.query<{ dia: string }>(
    `SELECT DISTINCT a.cerrada_en::date::text AS dia
       FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
      WHERE a.tenant_id = $1 AND pa.propietario_id = $2 AND a.estado = 'cerrada'
      ORDER BY 1`,
    [tenantId, propietarioId]
  );
  const dias = r.rows.map((f) => f.dia);

  if (dias.length < VISITAS_MINIMAS_PARA_RIESGO) {
    return {
      nivel: "sin_historial",
      visitas: dias.length,
      diasSinVenir:
        dias.length > 0
          ? Math.floor(
              (Date.now() - new Date(`${dias[dias.length - 1]}T00:00:00Z`).getTime()) / 86400000
            )
          : null,
      intervaloHabitual: null,
      lectura:
        dias.length === 0
          ? "Nunca tuvo una atención cerrada, así que no hay historial con el que comparar."
          : `Tiene ${dias.length} visita(s): con menos de tres no hay un intervalo habitual, y sin ` +
            `eso «riesgo alto» sería una opinión. Sin historial suficiente.`,
    };
  }

  const intervalos: number[] = [];
  for (let i = 1; i < dias.length; i++) {
    intervalos.push(
      (new Date(`${dias[i]}T00:00:00Z`).getTime() -
        new Date(`${dias[i - 1]}T00:00:00Z`).getTime()) /
        86400000
    );
  }
  const ordenados = [...intervalos].sort((a, b) => a - b);
  const m = Math.floor(ordenados.length / 2);
  const habitual =
    ordenados.length % 2 === 1 ? ordenados[m] : (ordenados[m - 1] + ordenados[m]) / 2;

  const sinVenir = Math.floor(
    (Date.now() - new Date(`${dias[dias.length - 1]}T00:00:00Z`).getTime()) / 86400000
  );

  const razon = habitual > 0 ? sinVenir / habitual : 0;
  const nivel: NivelRiesgo =
    razon >= CORTE_RIESGO_ALTO ? "alto" : razon >= CORTE_RIESGO_MEDIO ? "medio" : "bajo";

  const meses = (d: number) => (d / 30).toFixed(d >= 60 ? 0 : 1);

  return {
    nivel,
    visitas: dias.length,
    diasSinVenir: sinVenir,
    intervaloHabitual: Math.round(habitual),
    lectura:
      nivel === "bajo"
        ? `Viene cada ${meses(habitual)} mes(es) y lleva ${meses(sinVenir)}: está en su ritmo.`
        : `Riesgo ${nivel}: ${meses(sinVenir)} mes(es) sin venir; antes venía cada ` +
          `${meses(habitual)}. Son ${razon.toFixed(1)} veces su intervalo habitual.`,
  };
}

/**
 * PROPENSIÓN POR LÍNEA: qué tan probable es que use una que hoy no usa.
 *
 * Sale de la AFINIDAD DEL 13 y de los clientes parecidos. Concretamente:
 * para cada línea que el cliente no usa, se mira qué proporción de los
 * clientes que SÍ usan las mismas líneas que él usa también la otra.
 *
 * Es la misma pregunta de la matriz de afinidad, mirada desde un cliente
 * en vez de desde un par de líneas. No se recalcula la afinidad: se lee
 * `analisis_uso_linea`, que es la base del 13.
 *
 * SE DEVUELVE ALTA, MEDIA O BAJA Y NO UN PORCENTAJE. El porcentaje
 * existe y está en `adhesionDeParecidos`, pero mostrarlo como «68 % de
 * probabilidad» sería atribuirle a un promedio de grupo una precisión
 * sobre una persona que no tiene. Los niveles son honestos y alcanzan
 * para ordenar una lista de llamadas.
 */
export async function propensionPorLinea(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  minimoParecidos = 10
): Promise<Propension[]> {
  const usa = await db.query<{ linea: string }>(
    `SELECT DISTINCT linea FROM analisis_uso_linea
      WHERE tenant_id = $1 AND cliente_id = $2`,
    [tenantId, propietarioId]
  );
  const suyas = usa.rows.map((f) => f.linea);
  if (suyas.length === 0) {
    return [];
  }

  const todas = await db.query<{ linea: string }>(
    `SELECT DISTINCT linea FROM analisis_uso_linea WHERE tenant_id = $1`,
    [tenantId]
  );
  const candidatas = todas.rows.map((f) => f.linea).filter((l) => !suyas.includes(l));
  if (candidatas.length === 0) return [];

  const out: Propension[] = [];
  for (const linea of candidatas) {
    const r = await db.query<{ parecidos: number; usan: number }>(
      `WITH parecidos AS (
         -- Clientes que usan TODAS las líneas que usa este cliente.
         -- «Parecido» acá es eso y nada más: es una definición pobre y
         -- es la que se puede explicar en una frase, que es lo que la
         -- recepción necesita.
         SELECT u.cliente_id
           FROM analisis_uso_linea u
          WHERE u.tenant_id = $1 AND u.linea = ANY($3)
            AND u.cliente_id <> $2
          GROUP BY u.cliente_id
         HAVING count(DISTINCT u.linea) = array_length($3, 1)
       )
       SELECT (SELECT count(*)::int FROM parecidos) AS parecidos,
              (SELECT count(*)::int FROM parecidos p
                WHERE EXISTS (
                  SELECT 1 FROM analisis_uso_linea u2
                   WHERE u2.tenant_id = $1 AND u2.cliente_id = p.cliente_id AND u2.linea = $4
                )) AS usan`,
      [tenantId, propietarioId, suyas, linea]
    );
    const f = r.rows[0];
    if (f.parecidos < minimoParecidos) {
      // SIN PARECIDOS SUFICIENTES NO SE OPINA. Se devuelve la línea con
      // nivel bajo y la explicación, en vez de omitirla: omitirla haría
      // creer que esa línea no existe.
      out.push({
        linea,
        nivel: "baja",
        adhesionDeParecidos: null,
        lectura:
          `Solo hay ${f.parecidos} cliente(s) con el mismo perfil, y hacen falta ` +
          `${minimoParecidos} para decir algo. No es que sea poco probable: es que no se sabe.`,
      });
      continue;
    }
    const adhesion = f.usan / f.parecidos;
    const nivel: Nivel = adhesion >= 0.5 ? "alta" : adhesion >= 0.2 ? "media" : "baja";
    out.push({
      linea,
      nivel,
      adhesionDeParecidos: Math.round(adhesion * 10000) / 10000,
      lectura:
        `${f.usan} de ${f.parecidos} clientes con el mismo perfil usan esta línea ` +
        `(${Math.round(adhesion * 100)} %). Es una proporción del grupo, no una probabilidad ` +
        `de esta persona.`,
    });
  }

  return out.sort((a, b) => (b.adhesionDeParecidos ?? -1) - (a.adhesionDeParecidos ?? -1));
}

export async function indicadoresDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<IndicadoresCliente> {
  return {
    propietarioId,
    valorDeVida: await valorDeVida(db, tenantId, propietarioId),
    riesgo: await riesgoDeAbandono(db, tenantId, propietarioId),
    propension: await propensionPorLinea(db, tenantId, propietarioId),
  };
}

/**
 * Los clientes en riesgo alto, para la bandeja del día.
 *
 * SE CALCULA EN SQL Y NO CLIENTE POR CLIENTE: con 2 000 clientes, llamar
 * a `riesgoDeAbandono` para cada uno son 2 000 consultas y la bandeja
 * del día tardaría un minuto en abrir. La definición es la misma —la
 * mediana de los intervalos y el corte en 3×— y por eso está escrita al
 * lado, para que se vea que es la misma cuenta.
 */
// ---------------------------------------------------------------------
// LOS CORTES Y LA CUENTA DEL RIESGO, EN UN SOLO LUGAR
// ---------------------------------------------------------------------
//
// Revisión del 2026-11-30: la cuenta ya vivía en dos formas —la de
// TypeScript, cliente por cliente, y la de SQL de `clientesEnRiesgo`—
// y los §5 de los ajustes pedían una TERCERA: filtrar el fichero de
// clientes por nivel de riesgo. Tres copias de «la mediana de los
// intervalos, corte en 3×» es la receta para que un día el fichero diga
// «riesgo alto» y la ficha del mismo cliente diga «bajo».
//
// Así que los cortes son constantes y la cuenta en SQL es una función
// que devuelve la EXPRESIÓN. La versión de TypeScript se queda porque
// explica su resultado en una frase —que es el requisito del 14— pero
// usa los mismos dos números.

/** A partir de dos veces su intervalo habitual, el riesgo es medio. */
export const CORTE_RIESGO_MEDIO = 2;
/** A partir de tres, alto. */
export const CORTE_RIESGO_ALTO = 3;
/** Con menos de tres visitas no hay intervalo habitual que comparar. */
export const VISITAS_MINIMAS_PARA_RIESGO = 3;

/**
 * El nivel de riesgo como EXPRESIÓN SQL, para una clínica y un cliente
 * que el llamador escribe (pueden ser `$1` y `base.id`, o literales de
 * una CTE).
 *
 * Devuelve 'alto' | 'medio' | 'bajo' | 'sin_historial', los mismos
 * cuatro valores de `NivelRiesgo`.
 */
export function sqlNivelDeRiesgo(tenantExpr: string, clienteExpr: string): string {
  const visitas = `
    SELECT DISTINCT a.cerrada_en::date AS dia
      FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
     WHERE a.tenant_id = ${tenantExpr} AND pa.propietario_id = ${clienteExpr}
       AND a.estado = 'cerrada'`;
  return `(
    SELECT CASE
      WHEN v.n < ${VISITAS_MINIMAS_PARA_RIESGO} THEN 'sin_historial'
      WHEN v.habitual IS NULL OR v.habitual <= 0 THEN 'sin_historial'
      WHEN v.sin_venir >= v.habitual * ${CORTE_RIESGO_ALTO} THEN 'alto'
      WHEN v.sin_venir >= v.habitual * ${CORTE_RIESGO_MEDIO} THEN 'medio'
      ELSE 'bajo'
    END
    FROM (
      SELECT count(*)::int AS n,
             (CURRENT_DATE - max(d.dia))::int AS sin_venir,
             -- LA MEDIANA, no el promedio: una urgencia al día
             -- siguiente de un control mete un intervalo de 1 día.
             (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x.dias)
                FROM (SELECT d2.dia - lag(d2.dia) OVER (ORDER BY d2.dia) AS dias
                        FROM (${visitas}) d2) x
               WHERE x.dias IS NOT NULL) AS habitual
        FROM (${visitas}) d
    ) v
  )`;
}

export async function clientesEnRiesgo(
  db: PoolClient,
  tenantId: string,
  limite = 50
): Promise<Array<{
  propietarioId: string;
  cliente: string;
  visitas: number;
  diasSinVenir: number;
  intervaloHabitual: number;
  lectura: string;
}>> {
  const r = await db.query<{
    id: string;
    nombre: string;
    visitas: number;
    sin_venir: number;
    habitual: string;
  }>(
    `WITH visitas AS (
       SELECT pa.propietario_id AS cliente_id, a.cerrada_en::date AS dia
         FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1 AND a.estado = 'cerrada' AND pa.propietario_id IS NOT NULL
        GROUP BY 1, 2
     ),
     intervalos AS (
       SELECT cliente_id,
              dia - lag(dia) OVER (PARTITION BY cliente_id ORDER BY dia) AS dias
         FROM visitas
     ),
     resumen AS (
       SELECT v.cliente_id,
              count(*)::int AS visitas,
              (CURRENT_DATE - max(v.dia))::int AS sin_venir,
              -- LA MEDIANA, no el promedio: una urgencia al día
              -- siguiente de un control mete un intervalo de 1 día.
              (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY i.dias)
                 FROM intervalos i WHERE i.cliente_id = v.cliente_id AND i.dias IS NOT NULL
              ) AS habitual
         FROM visitas v GROUP BY v.cliente_id
     )
     SELECT p.id, p.nombre, r.visitas, r.sin_venir, r.habitual::text
       FROM resumen r
       JOIN propietarios p ON p.id = r.cliente_id
      WHERE r.visitas >= ${VISITAS_MINIMAS_PARA_RIESGO}
        AND r.habitual IS NOT NULL AND r.habitual > 0
        AND r.sin_venir >= r.habitual * ${CORTE_RIESGO_ALTO}
        AND p.unificado_hacia_id IS NULL
      ORDER BY r.sin_venir::numeric / r.habitual DESC
      LIMIT ${Math.max(1, Math.min(500, limite))}`,
    [tenantId]
  );

  return r.rows.map((f) => {
    const habitual = Number(f.habitual);
    return {
      propietarioId: f.id,
      cliente: f.nombre,
      visitas: f.visitas,
      diasSinVenir: f.sin_venir,
      intervaloHabitual: Math.round(habitual),
      lectura:
        `${(f.sin_venir / 30).toFixed(0)} mes(es) sin venir; antes venía cada ` +
        `${(habitual / 30).toFixed(habitual >= 60 ? 0 : 1)}.`,
    };
  });
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}
