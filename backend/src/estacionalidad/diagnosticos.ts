import { PoolClient } from "pg";
import { Alcance, Periodo, serieMensual } from "./serie";
import {
  FilaDescomposicion,
  MinimosEstacionalidad,
  indicesDe,
  mediana,
  mesLargo,
  minimos,
  quiebresDe,
} from "./indices";
import {
  calcularPronostico,
  errorReal,
  guardarPronostico,
  pronosticoGuardado,
} from "./pronostico";
import { eventosDe } from "./eventos";

// ---------------------------------------------------------------------
// LOS DIAGNÓSTICOS PARA EL ASESOR — prompt 13b, §7.
//
// Funciones deterministas, tipadas, que devuelven la LISTA ACCIONABLE
// del contrato C1. El modelo de lenguaje del 16b **nunca calcula**: pide
// uno de estos y explica lo que devuelve. Por eso cada diagnóstico trae
// su `lectura` ya escrita y sus números por separado: si el 16b tuviera
// que derivar el porcentaje, lo derivaría distinto cada vez.
//
// TODOS DEVUELVEN «no alcanza» EN VEZ DE UN NÚMERO FLOJO. Un diagnóstico
// que no puede hacerse se dice; el que se dice a medias es el que
// termina en una decisión de compra.
// ---------------------------------------------------------------------

const ETIQUETA_MES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

const ETIQUETA_DIA = [
  "domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado",
];

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}

// ---------------------------------------------------------------------
// 1. LAS VENTAS DEL PERÍODO CONTRA SU ESTACIONALIDAD
// ---------------------------------------------------------------------

export interface VentasContraEstacionalidad {
  periodo: Periodo;
  observado: number;
  /** Lo que la época del año y la tendencia hacían esperar. */
  esperado: number | null;
  brecha: number | null;
  brechaRelativa: number | null;
  /** Las líneas que más explican la brecha, de mayor a menor. */
  explican: Array<{ linea: string; aporte: number; observado: number; esperado: number }>;
  datosInsuficientes: { meses: number; minimo: number } | null;
  lectura: string;
}

/**
 * ¿La caída es normal para la época?
 *
 * ES LA PREGUNTA MÁS FRECUENTE Y LA MÁS MAL CONTESTADA. «Bajamos 18 %
 * contra el mes pasado» no dice nada si el mes pasado era diciembre.
 *
 * Lo esperado sale de la TENDENCIA del mes por su ÍNDICE: la tendencia
 * dice en qué nivel está la clínica, el índice dice cuánto suele mover
 * ese mes. Si no hay tendencia —el mes es de los últimos seis, donde la
 * media móvil centrada no llega— se usa el último nivel conocido, y se
 * dice.
 */
export async function ventasContraEstacionalidad(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<VentasContraEstacionalidad> {
  const min = await minimos(db, tenantId);
  const desc = await db.query<{
    mes: string;
    observado: string;
    tendencia: string | null;
    estacional: string | null;
  }>(
    `SELECT mes::text, observado::text, tendencia::text, estacional::text
       FROM est_descomposicion
      WHERE tenant_id = $1 AND alcance = 'total' AND alcance_clave = ''
      ORDER BY mes`,
    [tenantId]
  );

  if (desc.rows.length < min.meses) {
    return {
      periodo: p,
      observado: 0,
      esperado: null,
      brecha: null,
      brechaRelativa: null,
      explican: [],
      datosInsuficientes: { meses: desc.rows.length, minimo: min.meses },
      lectura:
        `Historia insuficiente: hay ${desc.rows.length} mes(es) con el cálculo hecho y se ` +
        `necesitan ${min.meses}. Sin eso no se puede decir si una caída es de la época o de la ` +
        `clínica, que es justo lo que esta pregunta contesta.`,
    };
  }

  const dentro = desc.rows.filter((f) => f.mes >= p.desde.slice(0, 8) + "01" && f.mes <= p.hasta);
  if (dentro.length === 0) {
    return {
      periodo: p,
      observado: 0,
      esperado: null,
      brecha: null,
      brechaRelativa: null,
      explican: [],
      datosInsuficientes: null,
      lectura: "No hay meses con cálculo dentro del período elegido.",
    };
  }

  // El último nivel conocido, para los meses donde la media móvil
  // centrada todavía no llega (los últimos seis).
  const conTendencia = desc.rows.filter((f) => f.tendencia !== null);
  const ultimoNivel =
    conTendencia.length > 0 ? Number(conTendencia[conTendencia.length - 1].tendencia) : null;

  let observado = 0;
  let esperado = 0;
  let huboEstimado = false;
  for (const f of dentro) {
    observado += Number(f.observado);
    const t = f.tendencia !== null ? Number(f.tendencia) : ultimoNivel;
    const e = f.estacional !== null ? Number(f.estacional) : 1;
    if (t === null) continue;
    if (f.tendencia === null) huboEstimado = true;
    esperado += t * e;
  }

  const brecha = Math.round((observado - esperado) * 100) / 100;
  const rel = esperado > 0 ? brecha / esperado : null;

  // Las líneas que explican la brecha: cada una contra su propio mismo
  // mes del año anterior, que es el contrafactual más simple y el que la
  // dirección puede verificar a mano.
  const porLinea = await db.query<{ linea: string; actual: string; anterior: string }>(
    `SELECT linea,
            COALESCE(sum(monto) FILTER (WHERE dia BETWEEN $2::date AND $3::date), 0)
              ::numeric(14,2)::text AS actual,
            COALESCE(sum(monto) FILTER (
              WHERE dia BETWEEN ($2::date - interval '1 year') AND ($3::date - interval '1 year')
            ), 0)::numeric(14,2)::text AS anterior
       FROM vta_serie_dia
      WHERE tenant_id = $1
        AND (dia BETWEEN $2::date AND $3::date
             OR dia BETWEEN ($2::date - interval '1 year') AND ($3::date - interval '1 year'))
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  const explican = porLinea.rows
    .map((f) => ({
      linea: f.linea,
      observado: Number(f.actual),
      esperado: Number(f.anterior),
      aporte: Math.round((Number(f.actual) - Number(f.anterior)) * 100) / 100,
    }))
    .filter((x) => Math.abs(x.aporte) > 0)
    .sort((a, b) => Math.abs(b.aporte) - Math.abs(a.aporte))
    .slice(0, 5);

  const señal =
    rel === null
      ? "sin referencia"
      : rel > 0.05
        ? "por encima"
        : rel < -0.05
          ? "por debajo"
          : "en línea";

  return {
    periodo: p,
    observado: Math.round(observado * 100) / 100,
    esperado: Math.round(esperado * 100) / 100,
    brecha,
    brechaRelativa: rel === null ? null : Math.round(rel * 10000) / 10000,
    explican,
    datosInsuficientes: null,
    lectura:
      `Se vendió ${moneda(observado)} y la época del año con el nivel actual de la clínica ` +
      `hacían esperar ${moneda(esperado)}: ${
        señal === "en línea"
          ? "está en línea con lo esperado, así que lo que cambió es el calendario y no el negocio"
          : `está ${señal} por ${moneda(Math.abs(brecha))} (${((rel ?? 0) * 100).toFixed(1)} %)`
      }.` +
      (explican.length > 0
        ? ` Lo que más lo explica, contra el mismo período del año anterior: ${explican
            .slice(0, 3)
            .map((e) => `${e.linea} ${e.aporte >= 0 ? "+" : ""}${moneda(e.aporte)}`)
            .join(", ")}.`
        : "") +
      (huboEstimado
        ? " Para los meses más recientes se usó el último nivel conocido: la tendencia centrada " +
          "necesita seis meses a cada lado y todavía no llega hasta ahí."
        : ""),
  };
}

// ---------------------------------------------------------------------
// 2. TENDENCIA REAL POR LÍNEA
// ---------------------------------------------------------------------

export interface TendenciaDeLinea {
  linea: string;
  /** Pendiente ANUAL en colones, sobre la serie desestacionalizada. */
  pendienteAnual: number | null;
  /** La pendiente como proporción del nivel: 0,12 es «crece 12 % al año». */
  pendienteRelativa: number | null;
  nivelActual: number;
  meses: number;
  significativa: boolean;
  lectura: string;
}

/**
 * Qué crece y qué cae DE VERDAD.
 *
 * Se ajusta una recta por mínimos cuadrados sobre la serie
 * DESESTACIONALIZADA, no sobre la observada: sobre la observada, la
 * pendiente de una serie que termina en diciembre siempre sube.
 *
 * «SIGNIFICATIVA» NO ES UN ADORNO: se exige que la pendiente supere la
 * dispersión de los residuos de la propia recta. Doce meses que oscilan
 * un 30 % alrededor de un nivel plano tienen una pendiente distinta de
 * cero por puro azar, y presentarla como crecimiento es el error que
 * este módulo existe para no cometer.
 */
export async function tendenciaPorLinea(
  db: PoolClient,
  tenantId: string
): Promise<TendenciaDeLinea[]> {
  const r = await db.query<{
    alcance_clave: string;
    mes: string;
    des: string | null;
    observado: string;
  }>(
    `SELECT alcance_clave, mes::text, desestacionalizado::text AS des, observado::text
       FROM est_descomposicion
      WHERE tenant_id = $1 AND alcance = 'linea'
      ORDER BY alcance_clave, mes`,
    [tenantId]
  );

  const porLinea = new Map<string, Array<{ mes: string; valor: number }>>();
  for (const f of r.rows) {
    // Sin desestacionalizar no entra: usar el observado mezclaría las
    // dos cosas en la misma recta.
    if (f.des === null) continue;
    const lista = porLinea.get(f.alcance_clave) ?? [];
    lista.push({ mes: f.mes, valor: Number(f.des) });
    porLinea.set(f.alcance_clave, lista);
  }

  const out: TendenciaDeLinea[] = [];
  for (const [linea, serie] of porLinea) {
    const n = serie.length;
    if (n < 12) {
      out.push({
        linea,
        pendienteAnual: null,
        pendienteRelativa: null,
        nivelActual: n > 0 ? serie[n - 1].valor : 0,
        meses: n,
        significativa: false,
        lectura: `${linea}: hay ${n} mes(es) desestacionalizados y hacen falta 12 para hablar de tendencia.`,
      });
      continue;
    }

    const mx = (n - 1) / 2;
    const my = serie.reduce((a, s) => a + s.valor, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - mx) * (serie[i].valor - my);
      den += (i - mx) ** 2;
    }
    const pendienteMensual = den > 0 ? num / den : 0;
    const intercepto = my - pendienteMensual * mx;

    // Dispersión de los residuos: cuánto se aparta la serie de su propia
    // recta. Si la pendiente de 12 meses no supera esa dispersión, la
    // recta no explica nada que el ruido no explique igual.
    const residuos = serie.map((s, i) => s.valor - (intercepto + pendienteMensual * i));
    const dispersion = Math.sqrt(residuos.reduce((a, e) => a + e * e, 0) / Math.max(1, n - 2));
    const pendienteAnual = pendienteMensual * 12;
    const significativa = Math.abs(pendienteAnual) > dispersion;

    out.push({
      linea,
      pendienteAnual: Math.round(pendienteAnual * 100) / 100,
      pendienteRelativa: my > 0 ? Math.round((pendienteAnual / my) * 10000) / 10000 : null,
      nivelActual: Math.round(serie[n - 1].valor * 100) / 100,
      meses: n,
      significativa,
      lectura: significativa
        ? `${linea} ${pendienteAnual >= 0 ? "crece" : "cae"} ${moneda(Math.abs(pendienteAnual))} ` +
          `por año, descontada la época (${(((pendienteAnual / (my || 1)) * 100)).toFixed(0)} % ` +
          `sobre su nivel). Sobre ${n} meses, el movimiento supera el ruido de la propia serie.`
        : `${linea} no muestra una tendencia que se distinga del ruido: la variación mes a mes ` +
          `(${moneda(dispersion)}) es mayor que el movimiento de un año ` +
          `(${moneda(Math.abs(pendienteAnual))}). No crece ni cae: oscila.`,
    });
  }

  return out.sort((a, b) => (b.pendienteRelativa ?? -9) - (a.pendienteRelativa ?? -9));
}

// ---------------------------------------------------------------------
// 3. PICOS Y VALLES PRÓXIMOS
// ---------------------------------------------------------------------

export interface PicoOValle {
  mes: string;
  mesDelAnio: number;
  etiqueta: string;
  linea: string;
  indice: number;
  confianza: "baja" | "media" | "alta";
  clase: "pico" | "valle";
  accion: string;
}

/**
 * Qué viene en los próximos meses, por línea, con la acción sugerida.
 *
 * Es lo que el CRM (14) usa para lanzar una campaña UN MES ANTES del
 * pico, y el inventario (06) para comprar antes. Por eso devuelve el mes
 * calendario y no solo el índice: «grooming sube en diciembre» no sirve
 * sin saber que hay que comprar en noviembre.
 *
 * SOLO ÍNDICES DE CONFIANZA MEDIA O ALTA. Un pico de confianza baja es
 * una coincidencia de dos años, y comprar 120 unidades por una
 * coincidencia es exactamente el daño que este módulo tiene que evitar.
 */
export async function picosYValles(
  db: PoolClient,
  tenantId: string,
  mesesAdelante = 3,
  desdeMes?: string
): Promise<PicoOValle[]> {
  const lineas = await db.query<{ clave: string }>(
    `SELECT DISTINCT alcance_clave AS clave FROM est_indices
      WHERE tenant_id = $1 AND alcance = 'linea' AND periodicidad = 'mes'`,
    [tenantId]
  );

  const base = desdeMes ? new Date(`${desdeMes}T00:00:00Z`) : new Date();
  const out: PicoOValle[] = [];

  for (const l of lineas.rows) {
    const idx = await indicesDe(db, tenantId, "linea", l.clave);
    for (let k = 1; k <= mesesAdelante; k++) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, 1));
      const mesDelAnio = d.getUTCMonth() + 1;
      const i = idx.mes.find((x) => Number(x.periodo) === mesDelAnio);
      if (!i || i.confianza === "baja") continue;
      if (i.indice >= 1.15) {
        out.push({
          mes: d.toISOString().slice(0, 10),
          mesDelAnio,
          etiqueta: ETIQUETA_MES[mesDelAnio - 1],
          linea: l.clave,
          indice: i.indice,
          confianza: i.confianza,
          clase: "pico",
          accion:
            `En ${ETIQUETA_MES[mesDelAnio - 1]} esta línea suele vender un ` +
            `${Math.round((i.indice - 1) * 100)} % más que un mes normal. Conviene pedir el ` +
            `inventario con un mes de anticipación y reforzar la agenda; una campaña sale mejor ` +
            `lanzada antes del pico que durante.`,
        });
      } else if (i.indice <= 0.85) {
        out.push({
          mes: d.toISOString().slice(0, 10),
          mesDelAnio,
          etiqueta: ETIQUETA_MES[mesDelAnio - 1],
          linea: l.clave,
          indice: i.indice,
          confianza: i.confianza,
          clase: "valle",
          accion:
            `En ${ETIQUETA_MES[mesDelAnio - 1]} esta línea suele vender un ` +
            `${Math.round((1 - i.indice) * 100)} % menos. Es el mes para una promoción o para ` +
            `llamar a los clientes que no vinieron: no conviene cargar inventario.`,
        });
      }
    }
  }

  return out.sort((a, b) => (a.mes === b.mes ? b.indice - a.indice : a.mes.localeCompare(b.mes)));
}

// ---------------------------------------------------------------------
// 4. COMPRA ESTACIONAL (§6, inventario)
// ---------------------------------------------------------------------

export interface CompraEstacional {
  productoId: string;
  producto: string;
  unidad: string;
  /** Unidades que la proyección estacional espera vender. */
  demandaProyectada: number;
  existencia: number;
  pedido: number;
  faltante: number;
  indiceDelMes: number;
  mes: string;
  lectura: string;
}

/**
 * Los productos cuya demanda proyectada supera el stock más lo pedido.
 *
 * LA DEMANDA SE PROYECTA EN UNIDADES, NO EN DINERO: el que compra pide
 * frascos, y un aumento de precios no cambia cuántos frascos hacen
 * falta. Es la parte de la §5 —«unidades y dinero por separado»— que se
 * nota acá y no en una pantalla.
 *
 * EL MÉTODO ES DELIBERADAMENTE SIMPLE: el promedio de unidades de ese
 * mes en los años anteriores, por el índice del mes de la línea. No se
 * corre Holt-Winters por producto: con cientos de productos sería el
 * trabajo nocturno de horas que la §9 prohíbe, y para decidir una compra
 * la diferencia entre los dos métodos es menor que la variabilidad del
 * proveedor.
 */
export async function compraEstacional(
  db: PoolClient,
  tenantId: string,
  mesObjetivo: string
): Promise<CompraEstacional[]> {
  const mesDelAnio = Number(mesObjetivo.slice(5, 7));

  const r = await db.query<{
    id: string;
    nombre: string;
    unidad_base: string;
    linea: string | null;
    unidades_mes: string;
    anios: number;
    existencia: string;
    pedido: string;
  }>(
    `WITH historico AS (
       -- Unidades de ESE MES del año, en los años anteriores.
       SELECT s.producto_id,
              sum(s.unidades) AS unidades,
              count(DISTINCT date_part('year', s.dia))::int AS anios
         FROM vta_serie_dia s
        WHERE s.tenant_id = $1
          AND s.producto_id IS NOT NULL
          AND date_part('month', s.dia) = $2
          AND s.dia < date_trunc('month', $3::date)
        GROUP BY 1
     ),
     stock AS (
       SELECT l.producto_id, COALESCE(sum(l.cantidad), 0) AS existencia
         FROM inv_lotes l WHERE l.tenant_id = $1 GROUP BY 1
     ),
     pedido AS (
       -- Lo ya pedido y no recibido. Una orden «sugerida» NO cuenta:
       -- todavía no se le pidió nada a nadie.
       SELECT ol.producto_id,
              COALESCE(sum(ol.cantidad_pedida - COALESCE(ol.cantidad_recibida_base, 0)), 0) AS pedido
         FROM inv_orden_compra_lineas ol
         JOIN inv_ordenes_compra o ON o.id = ol.orden_id
        WHERE ol.tenant_id = $1
          AND o.estado IN ('enviada', 'recibida_parcial')
        GROUP BY 1
     )
     SELECT p.id, p.nombre, p.unidad_base, p.linea_negocio AS linea,
            (h.unidades / GREATEST(1, h.anios))::numeric(14,3)::text AS unidades_mes,
            h.anios,
            COALESCE(st.existencia, 0)::numeric(14,3)::text AS existencia,
            COALESCE(pe.pedido, 0)::numeric(14,3)::text AS pedido
       FROM historico h
       JOIN inv_productos p ON p.id = h.producto_id
       LEFT JOIN stock st ON st.producto_id = p.id
       LEFT JOIN pedido pe ON pe.producto_id = p.id
      WHERE p.activo AND h.anios >= 2
      ORDER BY p.nombre`,
    [tenantId, mesDelAnio, mesObjetivo]
  );

  const out: CompraEstacional[] = [];
  for (const f of r.rows) {
    // El índice de la LÍNEA del producto, no del producto: la mayoría de
    // los productos no tiene índice propio (no pasan el mínimo de venta)
    // y el de su línea es la mejor señal disponible.
    const idx = f.linea
      ? await db.query<{ indice: string }>(
          `SELECT indice::text FROM est_indices
            WHERE tenant_id = $1 AND alcance = 'linea' AND alcance_clave = $2
              AND periodicidad = 'mes' AND periodo = $3 AND confianza <> 'baja'`,
          [tenantId, f.linea, String(mesDelAnio)]
        )
      : { rows: [] as Array<{ indice: string }> };
    const indice = idx.rows.length > 0 ? Number(idx.rows[0].indice) : 1;

    const demanda = Number(f.unidades_mes) * indice;
    const existencia = Number(f.existencia);
    const pedido = Number(f.pedido);
    const faltante = demanda - existencia - pedido;
    if (faltante <= 0) continue;

    out.push({
      productoId: f.id,
      producto: f.nombre,
      unidad: f.unidad_base,
      demandaProyectada: Math.round(demanda * 1000) / 1000,
      existencia,
      pedido,
      faltante: Math.ceil(faltante),
      indiceDelMes: indice,
      mes: mesObjetivo,
      lectura:
        `En ${ETIQUETA_MES[mesDelAnio - 1]} se esperan ${Math.round(demanda)} ${f.unidad_base} ` +
        `de «${f.nombre}»` +
        (indice !== 1
          ? ` (un ${Math.round((indice - 1) * 100)} % ${indice > 1 ? "más" : "menos"} que un mes normal, por la época)`
          : "") +
        `. Hay ${Math.round(existencia)} en inventario` +
        (pedido > 0 ? ` y ${Math.round(pedido)} ya pedidas` : "") +
        `: faltan ${Math.ceil(faltante)}. Promedio de ${f.anios} año(s) anteriores del mismo mes.`,
    });
  }

  return out.sort((a, b) => b.faltante - a.faltante);
}

// ---------------------------------------------------------------------
// 5. CAPACIDAD OCIOSA Y SATURACIÓN (§6, agenda)
// ---------------------------------------------------------------------

export interface FranjaDeCapacidad {
  dow: number;
  dia: string;
  hora: number;
  /** Cargos promedio por día en esa franja. */
  demanda: number;
  abierta: boolean;
  clase: "saturada" | "ociosa" | "normal" | "cerrada";
  lectura: string;
}

/**
 * Demanda esperada por día y franja CONTRA EL HORARIO DE LA CLÍNICA.
 *
 * LA CAPACIDAD NO SE INVENTA: sale de `clinica_horario`, la misma tabla
 * que usa la agenda para no ofrecer un horario imposible. Si la clínica
 * no configuró su horario, esta función lo dice en vez de suponer de 8 a
 * 18: suponer el horario convierte «cerrado» en «capacidad ociosa», y
 * eso es un consejo para abrir los domingos basado en nada.
 *
 * «Saturada» y «ociosa» se miden contra la MEDIANA de las franjas
 * abiertas, no contra el promedio: con dos franjas muertas, el promedio
 * baja y de repente todo lo demás «está saturado».
 */
export async function capacidadPorFranja(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ franjas: FranjaDeCapacidad[]; horarioConfigurado: boolean; lectura: string }> {
  const horario = await db.query<{ dia_semana: number; bloques: unknown; abierto: boolean }>(
    `SELECT dia_semana, bloques, abierto FROM clinica_horario WHERE tenant_id = $1`,
    [tenantId]
  );

  const abiertoEn = new Map<string, boolean>();
  for (const h of horario.rows) {
    const bloques = Array.isArray(h.bloques)
      ? (h.bloques as Array<{ desde?: string; hasta?: string }>)
      : [];
    for (const b of bloques) {
      const desde = Number((b.desde ?? "").slice(0, 2));
      const hasta = Number((b.hasta ?? "").slice(0, 2));
      if (!Number.isFinite(desde) || !Number.isFinite(hasta)) continue;
      for (let hora = desde; hora < hasta; hora++) {
        abiertoEn.set(`${h.dia_semana}:${hora}`, h.abierto);
      }
    }
  }

  const r = await db.query<{ dow: number; hora: number; cargos: number; dias: number }>(
    `SELECT EXTRACT(dow FROM dia)::int AS dow, hora,
            sum(cargos)::int AS cargos, count(DISTINCT dia)::int AS dias
       FROM vta_serie_hora
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
      GROUP BY 1, 2`,
    [tenantId, p.desde, p.hasta]
  );

  // Cuántas veces ocurrió cada día de la semana en el período: dividir
  // por los días CON VENTA le daría ventaja a las franjas que nunca
  // vendieron nada (cero días, cero demanda, no aparece).
  const ocurrencias = new Map<number, number>();
  const d0 = new Date(`${p.desde}T00:00:00Z`);
  const d1 = new Date(`${p.hasta}T00:00:00Z`);
  for (let d = new Date(d0); d <= d1; d = new Date(d.getTime() + 86400000)) {
    const dow = d.getUTCDay();
    ocurrencias.set(dow, (ocurrencias.get(dow) ?? 0) + 1);
  }

  const observadas = new Map<string, number>();
  for (const f of r.rows) {
    const veces = ocurrencias.get(f.dow) ?? 1;
    observadas.set(`${f.dow}:${f.hora}`, f.cargos / veces);
  }

  const horarioConfigurado = abiertoEn.size > 0;
  const claves = horarioConfigurado
    ? [...abiertoEn.keys()]
    : [...observadas.keys()];

  const demandas = claves
    .map((k) => observadas.get(k) ?? 0)
    .filter((v) => v > 0);
  const centro = demandas.length > 0 ? mediana(demandas) : 0;

  const franjas: FranjaDeCapacidad[] = claves
    .map((k) => {
      const [dowStr, horaStr] = k.split(":");
      const dow = Number(dowStr);
      const hora = Number(horaStr);
      const demanda = Math.round((observadas.get(k) ?? 0) * 100) / 100;
      const abierta = horarioConfigurado ? (abiertoEn.get(k) ?? false) : true;
      const clase: FranjaDeCapacidad["clase"] = !abierta
        ? "cerrada"
        : centro <= 0
          ? "normal"
          : demanda >= centro * 1.5
            ? "saturada"
            : demanda <= centro * 0.5
              ? "ociosa"
              : "normal";
      return {
        dow,
        dia: ETIQUETA_DIA[dow],
        hora,
        demanda,
        abierta,
        clase,
        lectura:
          clase === "cerrada"
            ? `${ETIQUETA_DIA[dow]} a las ${hora}:00 la clínica está cerrada.`
            : clase === "saturada"
              ? `${ETIQUETA_DIA[dow]} a las ${hora}:00 hay ${demanda.toFixed(1)} cargos por día, ` +
                `un ${Math.round((demanda / centro - 1) * 100)} % sobre una franja típica. ` +
                `Conviene reforzar personal o abrir más cupos.`
              : clase === "ociosa"
                ? `${ETIQUETA_DIA[dow]} a las ${hora}:00 hay ${demanda.toFixed(1)} cargos por ` +
                  `día, menos de la mitad de una franja típica. Es una franja para ofrecer ` +
                  `turnos o mover controles.`
                : `${ETIQUETA_DIA[dow]} a las ${hora}:00: ${demanda.toFixed(1)} cargos por día, en línea con el resto.`,
      };
    })
    .sort((a, b) => (a.dow === b.dow ? a.hora - b.hora : a.dow - b.dow));

  return {
    franjas,
    horarioConfigurado,
    lectura: horarioConfigurado
      ? `Se comparó la demanda contra el horario configurado de la clínica. La franja típica ` +
        `tiene ${centro.toFixed(1)} cargos por día.`
      : "La clínica no tiene horario configurado, así que no hay con qué comparar la demanda: " +
        "lo que se muestra son las franjas donde hubo ventas, sin decir si las demás están " +
        "cerradas u ociosas. Configure el horario en Administración y este diagnóstico cambia.",
  };
}

// ---------------------------------------------------------------------
// 6. EL PAQUETE COMPLETO, QUE ES LO QUE EL 16b PIDE
// ---------------------------------------------------------------------

export interface DiagnosticoDeVentas {
  periodo: Periodo;
  minimos: MinimosEstacionalidad;
  contraEstacionalidad: VentasContraEstacionalidad;
  tendencias: TendenciaDeLinea[];
  proyeccion: {
    puntos: Array<{ periodo: string; p50: number; p10: number; p90: number; real: number | null }>;
    metodo: string | null;
    wape: number | null;
    errorReal: string;
    lectura: string;
  };
  picos: PicoOValle[];
  compras: CompraEstacional[];
  capacidad: { franjas: FranjaDeCapacidad[]; horarioConfigurado: boolean; lectura: string };
  quiebres: Array<{ alcance: string; clave: string; clase: string; mes: string; magnitud: number; lectura: string }>;
  calculadoEn: string;
}

/**
 * Todo junto. Es la función que el 16b expone como herramienta.
 *
 * LEE DE LAS TABLAS Y NO RECALCULA, salvo lo barato. El trabajo nocturno
 * dejó los índices, la descomposición y los pronósticos; recalcularlos
 * acá haría que la respuesta del asesor tarde minutos y que dos
 * preguntas seguidas den números distintos si entró una venta en el
 * medio.
 */
export async function diagnosticoDeVentas(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<DiagnosticoDeVentas> {
  const min = await minimos(db, tenantId);
  const contra = await ventasContraEstacionalidad(db, tenantId, p);
  const tend = await tendenciaPorLinea(db, tenantId);
  const pron = await pronosticoGuardado(db, tenantId, "total", "", "mes");
  const err = await errorReal(db, tenantId, "total", "");
  const picos = await picosYValles(db, tenantId, 3);

  // El mes objetivo de la compra es el SIGUIENTE, no el actual: comprar
  // para el mes que ya empezó llega tarde.
  const ahora = new Date();
  const mesSiguiente = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
  const compras = await compraEstacional(db, tenantId, mesSiguiente);
  const capacidad = await capacidadPorFranja(db, tenantId, p);
  const quiebres = await quiebresDe(db, tenantId);

  const primero = pron.puntos.find((x) => x.real === null);

  return {
    periodo: p,
    minimos: min,
    contraEstacionalidad: contra,
    tendencias: tend,
    proyeccion: {
      puntos: pron.puntos.map((x) => ({
        periodo: x.periodo,
        p50: x.p50,
        p10: x.p10,
        p90: x.p90,
        real: x.real,
      })),
      metodo: pron.metodo,
      wape: pron.wape,
      errorReal: err.lectura,
      lectura:
        pron.puntos.length === 0
          ? "Todavía no hay proyección calculada. Se calcula en el trabajo nocturno, o a pedido."
          : primero
            ? `Para ${mesLargo(primero.periodo)}: lo más probable ${moneda(primero.p50)}, y ` +
              `entre ${moneda(primero.p10)} y ${moneda(primero.p90)} en 8 de cada 10 ` +
              `escenarios.${pron.wape !== null ? ` Error de validación: ${(pron.wape * 100).toFixed(1)} %.` : ""}`
            : "La proyección guardada ya está toda en el pasado: hace falta recalcularla.",
    },
    picos,
    compras,
    capacidad,
    quiebres,
    calculadoEn: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------
// §6 — LO QUE EL RESTO DEL SISTEMA LEE DE ACÁ
// ---------------------------------------------------------------------

/**
 * EL PRESUPUESTO ESTACIONALIZADO, para el 10b.
 *
 * Una meta anual NO SE DIVIDE ENTRE 12. Con una meta de ₡120 millones,
 * dividir da ₡10 millones por mes, y entonces setiembre «no cumple» cada
 * año y diciembre «cumple» cada año, sin que nadie haya hecho nada
 * distinto. Repartir por el índice es lo que convierte una meta en algo
 * que se puede medir mes a mes.
 *
 * Los meses sin índice reciben el reparto parejo del remanente, y la
 * función dice cuáles son.
 */
export async function presupuestoEstacionalizado(
  db: PoolClient,
  tenantId: string,
  metaAnual: number,
  anio: number,
  alcance: Alcance = "total",
  clave = ""
): Promise<{
  meses: Array<{ mes: string; etiqueta: string; meta: number; indice: number | null }>;
  sinIndice: number[];
  lectura: string;
}> {
  const idx = await indicesDe(db, tenantId, alcance, clave);
  const porMes = new Map(idx.mes.map((i) => [Number(i.periodo), i.indice]));

  const conIndice = [...Array(12).keys()]
    .map((i) => i + 1)
    .filter((m) => porMes.has(m));
  const sinIndice = [...Array(12).keys()].map((i) => i + 1).filter((m) => !porMes.has(m));

  // El peso de cada mes con índice. Los índices ya promedian 1, pero si
  // faltan meses hay que renormalizar sobre los que están: si no, la
  // suma de las metas mensuales no daría la meta anual.
  const sumaIndices = conIndice.reduce((a, m) => a + (porMes.get(m) ?? 0), 0);
  const parteConIndice = conIndice.length / 12;
  const montoConIndice = metaAnual * parteConIndice;
  const montoSinIndice = metaAnual - montoConIndice;

  const meses = [...Array(12).keys()].map((i) => {
    const m = i + 1;
    const indice = porMes.get(m) ?? null;
    const meta =
      indice !== null && sumaIndices > 0
        ? (montoConIndice * indice) / sumaIndices
        : sinIndice.length > 0
          ? montoSinIndice / sinIndice.length
          : 0;
    return {
      mes: `${anio}-${String(m).padStart(2, "0")}-01`,
      etiqueta: ETIQUETA_MES[i],
      meta: Math.round(meta * 100) / 100,
      indice,
    };
  });

  return {
    meses,
    sinIndice,
    lectura:
      sinIndice.length === 0
        ? `La meta de ${moneda(metaAnual)} se repartió entre los doce meses según su índice ` +
          `estacional, no en doce partes iguales. El mes más alto queda en ` +
          `${moneda(Math.max(...meses.map((m) => m.meta)))} y el más bajo en ` +
          `${moneda(Math.min(...meses.map((m) => m.meta)))}.`
        : `${sinIndice.length} mes(es) todavía no tienen índice estacional ` +
          `(${sinIndice.map((m) => ETIQUETA_MES[m - 1]).join(", ")}): a esos les tocó el ` +
          `reparto parejo de la parte que les corresponde. Los demás se repartieron por su índice.`,
  };
}

/**
 * EL CONTROL ESTACIONAL PARA EL 13.
 *
 * El 13 controla sus correlaciones por el volumen de visitas de la
 * semana. Esto le agrega el índice estacional del mes como SEGUNDO
 * control: dos líneas pueden moverse juntas porque las dos siguen el
 * calendario, incluso con el volumen de visitas constante.
 *
 * Devuelve el vector de índices alineado con las semanas que el 13 ya
 * tiene, o `null` si no hay índices con confianza suficiente —y en ese
 * caso el 13 sigue con su control de siempre en vez de usar unos
 * mentirosos—.
 */
export async function controlEstacionalParaSemanas(
  db: PoolClient,
  tenantId: string,
  semanas: string[]
): Promise<number[] | null> {
  const idx = await indicesDe(db, tenantId, "total", "");
  const utiles = idx.mes.filter((i) => i.confianza !== "baja");
  if (utiles.length < 8) return null;
  const porMes = new Map(utiles.map((i) => [Number(i.periodo), i.indice]));
  const vector = semanas.map((s) => porMes.get(Number(s.slice(5, 7))) ?? 1);
  // Si casi todo quedó en el neutro, el control no controla nada y
  // decirlo es mejor que agregar una columna de unos a la regresión.
  const distintos = new Set(vector.map((v) => v.toFixed(3)));
  return distintos.size >= 3 ? vector : null;
}

/**
 * EL CALENDARIO DE PRÓXIMOS PICOS Y VALLES PARA EL CRM (14).
 *
 * Doce meses por línea, con la acción. Es lo mismo que `picosYValles`
 * con un horizonte largo, y existe aparte para que el 14 no tenga que
 * saber el parámetro.
 */
export async function calendarioDePicos(
  db: PoolClient,
  tenantId: string
): Promise<PicoOValle[]> {
  return await picosYValles(db, tenantId, 12);
}

/** El recálculo de los pronósticos de una clínica, para el job y el botón. */
export async function recalcularPronosticos(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  min: MinimosEstacionalidad,
  excluidos: Set<string>,
  series: Array<{ alcance: Alcance; clave: string }>
): Promise<{ calculadas: number; sinDatos: number }> {
  let calculadas = 0;
  let sinDatos = 0;
  for (const s of series) {
    const pr = await calcularPronostico(db, tenantId, s.alcance, s.clave, p, {
      paso: "mes",
      pasos: 12,
      minMeses: min.meses,
      excluidos,
    });
    await guardarPronostico(db, tenantId, pr);
    if (pr.datosInsuficientes) sinDatos++;
    else calculadas++;

    // El pronóstico SEMANAL solo del total y de las líneas: es lo que el
    // flujo proyectado del 10b necesita, y por producto serían cientos
    // de series de 52 semanas para nada.
    if (s.alcance === "total" || s.alcance === "linea") {
      const sem = await calcularPronostico(db, tenantId, s.alcance, s.clave, p, {
        paso: "semana",
        pasos: 13,
        minMeses: min.meses,
      });
      await guardarPronostico(db, tenantId, sem);
    }
  }
  return { calculadas, sinDatos };
}

/** Un alias legible para los eventos del próximo trimestre. */
export async function eventosProximos(
  db: PoolClient,
  tenantId: string,
  meses = 3
): Promise<Awaited<ReturnType<typeof eventosDe>>> {
  const hoy = new Date();
  const hasta = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + meses, 1));
  return await eventosDe(
    db,
    tenantId,
    hoy.toISOString().slice(0, 10),
    hasta.toISOString().slice(0, 10)
  );
}

/** Reexportado para que el verificador no tenga que importar de dos lados. */
export type { FilaDescomposicion };
export { serieMensual };
