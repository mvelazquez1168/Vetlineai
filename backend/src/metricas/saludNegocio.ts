import { PoolClient } from "pg";
import { fechaHoyEnZona, hoyEnLaClinica } from "../fecha";
import { clientesConActividad } from "./diccionario";
import {
  CUENTA_NO_ANULADA,
  INGRESO_CARGO,
} from "../finanzas/costos";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO } from "../finanzas/lineaDelCargo";

// ---------------------------------------------------------------------
// SALUD DEL NEGOCIO — prompt 16c, §1.
//
// La pregunta que ni el asesor ni los reportes contestaban: **¿cómo está
// realmente el negocio?** No «cuánto vendí este mes», sino si la clínica
// está reteniendo, si la gente vuelve, cuánto gasta cada uno y de qué
// vive la venta.
//
// ---------------------------------------------------------------------
// TRES DECISIONES QUE DEFINEN TODO LO DEMÁS
// ---------------------------------------------------------------------
//
// 1. **CLIENTE ACTIVO ES UNO SOLO**, y es el del diccionario del 12:
//    tuvo una atención o una venta. Hay una sola función
//    (`clientesConActividad`) y acá se usa esa. Dos definiciones darían
//    dos retenciones, y la retención es la métrica guía del potencial.
//
// 2. **LA VENTA SALE DE LOS COMPROBANTES**, igual que la métrica
//    `ingresos` del 12: lo facturado sin impuestos, menos las notas de
//    crédito. Si la salud del negocio usara otra fuente, el asesor y la
//    pantalla de resultados dirían dos cifras distintas para «cuánto
//    vendí», que es exactamente lo que el 16 prohíbe.
//
// 3. **EL CONTADO SIN CLIENTE NO SE PUEDE REPARTIR ENTRE CLIENTES**, así
//    que se excluye de todo lo que divida por cliente —venta por
//    cliente, frecuencia, concentración— y se informa cuánto pesa. No se
//    esconde: una clínica con 40 % de contado tiene que saber que sus
//    indicadores por cliente miran el 60 % restante.
//
// ---------------------------------------------------------------------
// LOS PERÍODOS INCOMPLETOS SE DICEN
// ---------------------------------------------------------------------
//
// Un año en curso tiene menos meses que los anteriores y comparar sus
// totales sin decirlo es la forma más fácil de concluir que la clínica
// se está hundiendo. Cada período trae `completo` y `meses`, y la
// pantalla lo rotula: «2026, 11 meses».
// ---------------------------------------------------------------------

/**
 * LA VENTA, DESDE LOS CARGOS Y NO DESDE LOS COMPROBANTES (D-022).
 *
 * Este modulo sumaba `fact_comprobantes` en SEIS consultas. Para una
 * clinica que todavia no factura electronicamente eso es cero, y Medicavet
 * arranca con Hacienda en enero: TODO el analisis de clientes del asesor
 * —valor historico, clientes perdidos, los de una sola visita, la
 * concentracion en el top 20 %— le devolvia vacio.
 *
 * `INGRESO_CARGO` es la misma expresion que usa Finanzas y que ahora usa
 * el diccionario: no se copia, se importa. Incluye el valor reconocido
 * de un paquete prepagado, que es por lo que hace falta el LEFT JOIN de
 * abajo.
 *
 * QUE CAMBIA DE SIGNIFICADO, y hay que saberlo:
 *
 *   · el CLIENTE pasa a ser `vta_cuentas.propietario_id`. Antes era
 *     `fact_comprobantes.receptor_propietario_id`, que no es lo mismo: a
 *     un cliente se le puede facturar a nombre de otro;
 *   · «facturas» pasa a ser CUENTAS: `count(DISTINCT c.cuenta_id)`. Una
 *     cuenta es una visita que se cobro, que es lo que estas metricas
 *     querian contar;
 *   · la NOTA DE CREDITO ya no resta aparte. Un cargo anulado no suma, y
 *     esa es la forma que tiene una venta de deshacerse en los cargos.
 */
const VENTA_CARGO = INGRESO_CARGO;

/**
 * De donde sale la venta por cliente. El LEFT JOIN es por los paquetes.
 *
 * SE EXPORTA para que el analisis de clientes de una sola visita use
 * LA MISMA definicion y no una copia: el porcentaje que el asesor dice
 * («X % vino una sola vez») y el desglose que abre abajo tienen que dar
 * el mismo numero, y dos expresiones iguales escritas en dos archivos
 * dejan de serlo en cuanto alguien toca una.
 */
export const FROM_CARGOS = `
  FROM vta_cargos c
  JOIN vta_cuentas cu ON cu.id = c.cuenta_id
  LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id`;

/** Igual: se exporta, no se copia. */
export const CARGO_VALIDO = `
  c.tenant_id = $1
  AND c.anulado_en IS NULL
  -- UNA VENTA ANULADA NO ES UN INGRESO (ver CUENTA_NO_ANULADA). Todas
  -- las consultas de este archivo unen la cuenta con el alias cu.
  AND ${CUENTA_NO_ANULADA}`;

export interface PeriodoSalud {
  /** «2025», «Últimos 12 meses». */
  etiqueta: string;
  desde: string;
  hasta: string;
  /** Un año en curso no es comparable con uno cerrado, y se dice. */
  completo: boolean;
  meses: number;
}

export interface MetricasDelPeriodo {
  periodo: PeriodoSalud;
  ventaNeta: number;
  /** Lo facturado sin cliente identificado, que no entra en los por-cliente. */
  ventaDeContado: number;
  clientesActivos: number;
  clientesNuevos: number;
  /** De los activos del período anterior, cuántos siguen activos. `null` sin base. */
  retencionPct: number | null;
  retencionBase: number;
  facturasPorCliente: number | null;
  visitasPorCliente: number | null;
  ventaPorCliente: number | null;
  /** Porcentaje de activos con una sola factura en el período. */
  unaSolaVisitaPct: number | null;
  /** Porcentaje de la venta que hace el 20 % de los clientes que más compran. */
  concentracionPct: number | null;
}

export interface SaludDelNegocio {
  periodos: MetricasDelPeriodo[];
  /** Mezcla de la venta por línea de negocio, en los últimos 12 meses. */
  mezcla: Array<{ linea: string; monto: number; porcentaje: number }>;
  /** Los que no tienen línea asignada, que es un dato que falta. */
  sinCategoriaPct: number;
  cohortes: Array<{ anio: number; clientes: number; siguenPorAnio: Array<{ anio: number; pct: number }> }>;
  perdidos: { cantidad: number; ventaAnualPromedio: number; umbralMeses: number };
  cumplimientoPreventivo: {
    aTiempo: number;
    vencidasSinAplicar: number;
    porcentaje: number | null;
  };
  tendencia: {
    ventaUltimos12: number;
    pico3Anios: number;
    variacionContraPicoPct: number | null;
  };
  salvedades: string[];
  calculadoEn: string;
}

/** Los años con actividad más los últimos 12 meses móviles. */
export function periodosDeSalud(hoy: string, anios = 4): PeriodoSalud[] {
  const anioActual = Number(hoy.slice(0, 4));
  const mesActual = Number(hoy.slice(5, 7));
  const diaActual = Number(hoy.slice(8, 10));
  const diasDelMes = new Date(Date.UTC(anioActual, mesActual, 0)).getUTCDate();
  // LOS MESES TRANSCURRIDOS, no el numero del mes: el 2 de diciembre el
  // anio va por 11,1 meses, no por 12. Decir «12 meses» de un anio que
  // no termino lo hace parecer comparable con uno cerrado, que es
  // justamente lo que esta columna viene a evitar.
  const mesesCorridos = Math.round(((mesActual - 1 + diaActual / diasDelMes) * 10)) / 10;
  const salida: PeriodoSalud[] = [];
  for (let a = anioActual - anios + 1; a <= anioActual; a += 1) {
    const esActual = a === anioActual;
    // UN ANIO EN CURSO PUEDE ESTAR COMPLETO: el 31 de diciembre ya
    // paso entero. Marcarlo incompleto ahi dejaba al anio afuera del
    // pico de tres anios y la tendencia se comparaba contra el anio
    // anterior. Lo encontro el verificador, no el navegador.
    const terminado = !esActual || hoy >= `${a}-12-31`;
    salida.push({
      etiqueta: String(a),
      desde: `${a}-01-01`,
      hasta: esActual ? hoy : `${a}-12-31`,
      completo: terminado,
      meses: terminado ? 12 : mesesCorridos,
    });
  }
  const hace12 = new Date(`${hoy}T00:00:00Z`);
  hace12.setUTCFullYear(hace12.getUTCFullYear() - 1);
  salida.push({
    etiqueta: "Últimos 12 meses",
    desde: hace12.toISOString().slice(0, 10),
    hasta: hoy,
    completo: true,
    meses: 12,
  });
  return salida;
}

async function metricasDe(
  db: PoolClient,
  tenantId: string,
  periodo: PeriodoSalud,
  anterior: { desde: string; hasta: string } | null,
  /** Ver `MINIMO_PARA_MEDIR_RETENCION` y el comentario de más abajo. */
  minimoRetencion: number
): Promise<MetricasDelPeriodo> {
  // LA VENTA, por cliente y de contado, en una sola pasada.
  const venta = await db.query<{
    total: string;
    contado: string;
    clientes: number;
    facturas: number;
    una_sola: number;
    top20: string;
    con_cliente: string;
  }>(
    `WITH por_cliente AS (
       SELECT cu.propietario_id AS cliente,
              sum(${VENTA_CARGO}) AS monto,
              count(DISTINCT c.cuenta_id) AS facturas
         ${FROM_CARGOS}
        WHERE ${CARGO_VALIDO}
          AND c.creado_en::date BETWEEN $2::date AND $3::date
          AND cu.propietario_id IS NOT NULL
        GROUP BY 1
     ),
     ordenados AS (
       SELECT monto, row_number() OVER (ORDER BY monto DESC) AS puesto, count(*) OVER () AS total
         FROM por_cliente
     )
     SELECT
       COALESCE((SELECT sum(${VENTA_CARGO}) ${FROM_CARGOS}
                  WHERE ${CARGO_VALIDO}
                    AND c.creado_en::date BETWEEN $2::date AND $3::date), 0)::text AS total,
       COALESCE((SELECT sum(${VENTA_CARGO}) ${FROM_CARGOS}
                  WHERE ${CARGO_VALIDO}
                    AND c.creado_en::date BETWEEN $2::date AND $3::date
                    AND cu.propietario_id IS NULL), 0)::text AS contado,
       (SELECT count(*)::int FROM por_cliente) AS clientes,
       (SELECT COALESCE(sum(facturas), 0)::int FROM por_cliente) AS facturas,
       (SELECT count(*)::int FROM por_cliente WHERE facturas = 1) AS una_sola,
       COALESCE((SELECT sum(monto) FROM ordenados
                  WHERE puesto <= GREATEST(1, ceil(total * 0.2))), 0)::text AS top20,
       COALESCE((SELECT sum(monto) FROM por_cliente), 0)::text AS con_cliente`,
    [tenantId, periodo.desde, periodo.hasta]
  );
  const v = venta.rows[0];

  // LOS ACTIVOS Y LOS NUEVOS, con la definición única de «activo».
  const activos = await clientesConActividad(db, tenantId, {
    desde: periodo.desde,
    hasta: periodo.hasta,
  });
  const previos = await clientesConActividad(db, tenantId, {
    desde: "1900-01-01",
    hasta: new Date(new Date(`${periodo.desde}T00:00:00Z`).getTime() - 86400000)
      .toISOString()
      .slice(0, 10),
  });
  let nuevos = 0;
  for (const id of activos) if (!previos.has(id)) nuevos += 1;

  let retencionPct: number | null = null;
  let retencionBase = 0;
  if (anterior) {
    const antes = await clientesConActividad(db, tenantId, anterior);
    retencionBase = antes.size;
    // CON MUY POCOS CLIENTES EN EL AÑO BASE, NO SE MIDE.
    //
    // Hallazgo de la prueba del 2026-12-02 sobre «¿Cómo está realmente
    // el negocio?»: la lectura afirmaba que en 2023 y 2024 la retención
    // había sido del 100 %. Era cierto en aritmética y falso como
    // afirmación: la clínica tenía DOS clientes en el año base y los
    // dos volvieron. Un 100 % así invita a una conclusión —«retenemos
    // todo, hay que traer gente nueva»— que los datos no sostienen.
    //
    // El mínimo es 10 y no 30 a propósito: con diez clientes un punto
    // pesa diez puntos porcentuales, que ya es grueso pero se puede
    // leer con la salvedad al lado; con menos, el número es ruido.
    // Debajo del mínimo se devuelve `null` —«sin medir»—, que es lo que
    // el resto del sistema ya sabe mostrar.
    if (antes.size >= minimoRetencion) {
      let siguen = 0;
      for (const id of antes) if (activos.has(id)) siguen += 1;
      retencionPct = Math.round((siguen / antes.size) * 1000) / 10;
    }
  }

  // LAS VISITAS son atenciones, y NO son lo mismo que las facturas: una
  // visita puede no facturarse y una cuenta puede juntar dos visitas.
  // Van las dos cifras y cada una con su nombre.
  const visitas = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
      WHERE a.tenant_id = $1 AND pa.propietario_id IS NOT NULL
        AND a.creado_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, periodo.desde, periodo.hasta]
  );

  const clientes = v.clientes;
  const conCliente = Number(v.con_cliente);
  const redondear = (n: number) => Math.round(n * 10) / 10;
  return {
    periodo,
    ventaNeta: Math.round(Number(v.total)),
    ventaDeContado: Math.round(Number(v.contado)),
    clientesActivos: activos.size,
    clientesNuevos: nuevos,
    retencionPct,
    retencionBase,
    facturasPorCliente: clientes > 0 ? redondear(v.facturas / clientes) : null,
    visitasPorCliente:
      activos.size > 0 ? redondear(Number(visitas.rows[0].n) / activos.size) : null,
    ventaPorCliente: clientes > 0 ? Math.round(conCliente / clientes) : null,
    unaSolaVisitaPct: clientes > 0 ? redondear((v.una_sola / clientes) * 100) : null,
    concentracionPct: conCliente > 0 ? redondear((Number(v.top20) / conCliente) * 100) : null,
  };
}

/**
 * Cuántos clientes tiene que haber en el año base para que la retención
 * signifique algo. Ver el comentario en `metricasDe`.
 */
export const MINIMO_PARA_MEDIR_RETENCION = 10;

export async function saludDelNegocio(
  db: PoolClient,
  tenantId: string,
  opciones: {
    zonaHoraria?: string | null;
    umbralPerdidoMeses?: number;
    anios?: number;
    /**
     * El dia de corte. Sin el, hoy en la zona de la clinica.
     *
     * Existe para el verificador: una asercion sobre «el anio en curso»
     * que depende del dia real pasa hoy y falla maniana.
     */
    hoy?: string;
    /**
     * Cuántos clientes tiene que haber en el año base para medir la
     * retención. Sin él, `MINIMO_PARA_MEDIR_RETENCION`.
     *
     * Existe para el verificador, igual que `hoy`, y por la misma
     * razón: la clínica de prueba tiene TRES clientes inventados y la
     * aritmética de la retención se comprueba con ellos. Bajándolo a 1
     * se verifica que el cálculo da 66,7 %; con el valor de fábrica se
     * verifica, en la misma corrida, que con tres clientes se niega a
     * medir. Las dos mitades se prueban, que es lo que haría falta de
     * todos modos.
     *
     * NO ES UNA CONFIGURACIÓN DE LA CLÍNICA: nadie puede cambiarlo
     * desde ninguna pantalla, y no debería. Un umbral estadístico que
     * cada clínica elige es un umbral que alguien baja hasta que el
     * número le gusta.
     */
    minimoRetencion?: number;
  } = {}
): Promise<SaludDelNegocio> {
  const hoy = opciones.hoy ?? fechaHoyEnZona(opciones.zonaHoraria);
  const minimoRetencion = opciones.minimoRetencion ?? MINIMO_PARA_MEDIR_RETENCION;
  const umbralPerdidoMeses = opciones.umbralPerdidoMeses ?? 12;
  const periodos = periodosDeSalud(hoy, opciones.anios ?? 4);

  const metricas: MetricasDelPeriodo[] = [];
  for (let i = 0; i < periodos.length; i += 1) {
    const p = periodos[i];
    // El anterior de un año es el año de antes; el de «últimos 12
    // meses» son los 12 anteriores a esos.
    let anterior: { desde: string; hasta: string } | null = null;
    if (p.etiqueta === "Últimos 12 meses") {
      const d = new Date(`${p.desde}T00:00:00Z`);
      const h = new Date(`${p.desde}T00:00:00Z`);
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      anterior = { desde: d.toISOString().slice(0, 10), hasta: h.toISOString().slice(0, 10) };
    } else {
      const a = Number(p.etiqueta) - 1;
      anterior = { desde: `${a}-01-01`, hasta: `${a}-12-31` };
    }
    metricas.push(await metricasDe(db, tenantId, p, anterior, minimoRetencion));
  }

  const ultimos12 = metricas[metricas.length - 1];

  // LA MEZCLA, por línea de negocio de cada cargo. Es la clasificación
  // que ya existe en el catálogo y en cada venta: no se inventa otra.
  const mezcla = await db.query<{ linea: string | null; monto: string }>(
    `SELECT ${LINEA_DEL_CARGO} AS linea,
            sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0))::text AS monto
       FROM vta_cargos c
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       ${JOIN_LINEA_DEL_CARGO}
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND cu.abierta_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1
      ORDER BY 2 DESC`,
    [tenantId, ultimos12.periodo.desde, ultimos12.periodo.hasta]
  );
  const totalMezcla = mezcla.rows.reduce((a, x) => a + Number(x.monto), 0);
  const sinCategoria = mezcla.rows
    .filter((x) => !x.linea)
    .reduce((a, x) => a + Number(x.monto), 0);

  // LOS PERDIDOS: sin actividad en el umbral, con lo que facturaban.
  // EL CORTE ES `hoy`, NO `now()`. Con `now()` el calculo de una
  // clinica cuyo ultimo dato es de hace dos anios daria «todos
  // perdidos», y el verificador —que corre sobre una historia que
  // termina en 2025— lo daba: 5 de 5. El corte tiene que ser el mismo
  // dia con el que se calculo todo lo demas.
  const perdidos = await db.query<{ cantidad: number; promedio: string }>(
    `WITH activos AS (
       SELECT DISTINCT pa.propietario_id AS id
         FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1 AND pa.propietario_id IS NOT NULL
          AND a.creado_en > $3::date - ($2 || ' months')::interval
       UNION
       SELECT DISTINCT cu.propietario_id
         FROM vta_cuentas cu
        WHERE cu.tenant_id = $1 AND cu.propietario_id IS NOT NULL
          AND cu.abierta_en > $3::date - ($2 || ' months')::interval
     ),
     perdidos AS (
       SELECT p.id
         FROM propietarios p
        WHERE p.tenant_id = $1
          AND NOT EXISTS (SELECT 1 FROM activos a WHERE a.id = p.id)
          AND EXISTS (
            SELECT 1 FROM vta_cargos c
              JOIN vta_cuentas cu ON cu.id = c.cuenta_id
             WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
               AND cu.propietario_id = p.id
          )
     )
     SELECT (SELECT count(*)::int FROM perdidos) AS cantidad,
            COALESCE((
              SELECT avg(anual) FROM (
                SELECT sum(${VENTA_CARGO}) /
                       GREATEST(1, EXTRACT(YEAR FROM age(max(c.creado_en), min(c.creado_en))) + 1)
                       AS anual
                  ${FROM_CARGOS}
                 WHERE ${CARGO_VALIDO}
                   AND cu.propietario_id IN (SELECT id FROM perdidos)
                 GROUP BY cu.propietario_id
              ) x
            ), 0)::text AS promedio`,
    [tenantId, String(umbralPerdidoMeses), hoy]
  );

  // EL CUMPLIMIENTO PREVENTIVO: de los que ya debían aplicarse, cuántos
  // se aplicaron. Se mira la fecha recomendada, no la aplicación: lo
  // que interesa es lo que venció sin hacerse.
  const preventivo = await db.query<{ a_tiempo: number; vencidas: number }>(
    `WITH vencidas AS (
       -- POR LA DEFINICIÓN ÚNICA («preventivos_vigentes», migración 234).
       --
       -- ACÁ EL EFECTO ERA DOBLE: cada aplicación histórica contaba
       -- como una obligación vencida, así que el denominador del
       -- cumplimiento crecía con el historial y el porcentaje salía
       -- peor cuanto más completo el expediente.
       SELECT cp.id, cp.paciente_id, cp.tipo, cp.fecha_proxima_recomendada AS cuando
         FROM preventivos_vigentes cp
        WHERE cp.tenant_id = $1
          AND cp.fecha_proxima_recomendada IS NOT NULL
          AND cp.fecha_proxima_recomendada < CURRENT_DATE
          AND cp.fecha_proxima_recomendada > CURRENT_DATE - interval '24 months'
     )
     SELECT
       count(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM cuidados_preventivos s
          WHERE s.tenant_id = $1 AND s.paciente_id = v.paciente_id AND s.tipo = v.tipo
            AND s.fecha_aplicacion >= v.cuando - interval '30 days'
            AND s.fecha_aplicacion <= v.cuando + interval '60 days'
       ))::int AS a_tiempo,
       count(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM cuidados_preventivos s
          WHERE s.tenant_id = $1 AND s.paciente_id = v.paciente_id AND s.tipo = v.tipo
            AND s.fecha_aplicacion >= v.cuando - interval '30 days'
            AND s.fecha_aplicacion <= v.cuando + interval '60 days'
       ))::int AS vencidas
     FROM vencidas v`,
    [tenantId]
  );
  const pv = preventivo.rows[0] ?? { a_tiempo: 0, vencidas: 0 };
  const totalPreventivo = pv.a_tiempo + pv.vencidas;

  // LAS COHORTES: de los que entraron cada año, cuántos siguen activos
  // en los años siguientes.
  const cohortes: SaludDelNegocio["cohortes"] = [];
  const anioActual = Number(hoy.slice(0, 4));
  for (const p of periodos.filter((x) => x.etiqueta !== "Últimos 12 meses")) {
    const anio = Number(p.etiqueta);
    const delAnio = await clientesConActividad(db, tenantId, p);
    const previos = await clientesConActividad(db, tenantId, {
      desde: "1900-01-01",
      hasta: `${anio - 1}-12-31`,
    });
    const nuevos = [...delAnio].filter((id) => !previos.has(id));
    const siguenPorAnio: Array<{ anio: number; pct: number }> = [];
    for (let a = anio + 1; a <= anioActual; a += 1) {
      const activosA = await clientesConActividad(db, tenantId, {
        desde: `${a}-01-01`,
        hasta: a === anioActual ? hoy : `${a}-12-31`,
      });
      const siguen = nuevos.filter((id) => activosA.has(id)).length;
      siguenPorAnio.push({
        anio: a,
        pct: nuevos.length > 0 ? Math.round((siguen / nuevos.length) * 1000) / 10 : 0,
      });
    }
    cohortes.push({ anio, clientes: nuevos.length, siguenPorAnio });
  }

  // LA TENDENCIA contra el pico de los últimos tres años.
  const pico = metricas
    .filter((m) => m.periodo.etiqueta !== "Últimos 12 meses" && m.periodo.completo)
    .slice(-3)
    .reduce((a, m) => Math.max(a, m.ventaNeta), 0);

  const salvedades: string[] = [];
  const contadoPct =
    ultimos12.ventaNeta > 0
      ? Math.round((ultimos12.ventaDeContado / ultimos12.ventaNeta) * 1000) / 10
      : 0;
  if (contadoPct > 0) {
    salvedades.push(
      `El ${contadoPct} % de la venta de los últimos 12 meses es de contado sin cliente ` +
        "identificado: no entra en los indicadores por cliente."
    );
  }
  const sinCategoriaPct =
    totalMezcla > 0 ? Math.round((sinCategoria / totalMezcla) * 1000) / 10 : 0;
  if (sinCategoriaPct > 15) {
    salvedades.push(
      `El ${sinCategoriaPct} % de la venta no tiene línea de negocio asignada: la mezcla por ` +
        "categoría no se puede leer hasta clasificar esos ítems."
    );
  }
  const incompletos = metricas.filter((m) => !m.periodo.completo);
  for (const m of incompletos) {
    salvedades.push(
      `${m.periodo.etiqueta} va por ${m.periodo.meses} mes(es), hasta el ${m.periodo.hasta}: ` +
        "no es comparable con un año entero."
    );
  }
  const sinRetencion = metricas.filter(
    (m) => m.retencionPct === null && m.retencionBase > 0
  );
  if (sinRetencion.length > 0) {
    salvedades.push(
      `Pocos datos para medir retención en ${sinRetencion
        .map((m) => `${m.periodo.etiqueta} (${m.retencionBase} cliente(s) en el año base)`)
        .join(", ")}: hacen falta al menos ${MINIMO_PARA_MEDIR_RETENCION} para que el ` +
        "porcentaje signifique algo."
    );
  }
  if (totalPreventivo === 0) {
    salvedades.push(
      "No hay preventivos con fecha recomendada vencida en los últimos 24 meses, así que no hay " +
        "cumplimiento que medir."
    );
  }

  return {
    periodos: metricas,
    mezcla: mezcla.rows
      .filter((x) => x.linea)
      .map((x) => ({
        linea: x.linea as string,
        monto: Math.round(Number(x.monto)),
        porcentaje: totalMezcla > 0 ? Math.round((Number(x.monto) / totalMezcla) * 1000) / 10 : 0,
      })),
    sinCategoriaPct,
    cohortes,
    perdidos: {
      cantidad: perdidos.rows[0].cantidad,
      ventaAnualPromedio: Math.round(Number(perdidos.rows[0].promedio)),
      umbralMeses: umbralPerdidoMeses,
    },
    cumplimientoPreventivo: {
      aTiempo: pv.a_tiempo,
      vencidasSinAplicar: pv.vencidas,
      porcentaje:
        totalPreventivo > 0 ? Math.round((pv.a_tiempo / totalPreventivo) * 1000) / 10 : null,
    },
    tendencia: {
      ventaUltimos12: ultimos12.ventaNeta,
      pico3Anios: pico,
      variacionContraPicoPct:
        pico > 0 ? Math.round(((ultimos12.ventaNeta - pico) / pico) * 1000) / 10 : null,
    },
    salvedades,
    calculadoEn: new Date().toISOString(),
  };
}

// =====================================================================
// LOS DRILL-DOWN — «cada número abre su lista» (§1)
// =====================================================================

export async function listaDeClientesPerdidos(
  db: PoolClient,
  tenantId: string,
  umbralMeses = 12,
  /** El dia de corte. El mismo con el que se calculo la salud. */
  hoy?: string
): Promise<Array<Record<string, unknown>>> {
  // EL CORTE ES EL DIA DE LA CLINICA, NO EL DE UTC. Con el dia de UTC,
  // una clinica de Costa Rica que abra esta lista despues de las 6 de la
  // tarde corta por el dia siguiente y mueve el umbral de 12 meses un dia
  // entero: un cliente que volvio hace justo 12 meses aparece perdido.
  // Lo encontro el verificador `dia-de-la-clinica`, no yo.
  const corte = hoy ?? (await hoyEnLaClinica(db, tenantId));
  const r = await db.query(
    `WITH activos AS (
       SELECT DISTINCT pa.propietario_id AS id
         FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1 AND pa.propietario_id IS NOT NULL
          AND a.creado_en > $3::date - ($2 || ' months')::interval
       UNION
       SELECT DISTINCT cu.propietario_id
         FROM vta_cuentas cu
        WHERE cu.tenant_id = $1 AND cu.propietario_id IS NOT NULL
          AND cu.abierta_en > $3::date - ($2 || ' months')::interval
     )
     SELECT p.nombre AS cliente, p.telefono,
            max(c.creado_en)::date::text AS ultima_compra,
            count(DISTINCT c.cuenta_id)::int AS facturas,
            round(sum(${VENTA_CARGO}))::int AS venta_historica,
            p.id
       FROM propietarios p
       JOIN vta_cuentas cu ON cu.propietario_id = p.id
       JOIN vta_cargos c ON c.cuenta_id = cu.id AND ${CARGO_VALIDO}
       LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
      WHERE p.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM activos a WHERE a.id = p.id)
      GROUP BY p.id, p.nombre, p.telefono
      ORDER BY 5 DESC`,
    [tenantId, String(umbralMeses), corte]
  );
  return r.rows;
}

export async function listaDeUnaSolaVisita(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string }
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT pr.nombre AS cliente, pr.telefono,
            min(c.creado_en)::date::text AS unica_compra,
            round(sum(${VENTA_CARGO}))::int AS monto,
            pr.id
       ${FROM_CARGOS}
       JOIN propietarios pr ON pr.id = cu.propietario_id
      WHERE ${CARGO_VALIDO}
        AND c.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY pr.id, pr.nombre, pr.telefono
     HAVING count(DISTINCT c.cuenta_id) = 1
      ORDER BY 4 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}
