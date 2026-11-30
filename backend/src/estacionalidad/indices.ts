import { PoolClient } from "pg";
import { Alcance, PuntoMes, Periodo, serieMensual } from "./serie";
import { eventosDe } from "./eventos";

// ---------------------------------------------------------------------
// ÍNDICES ESTACIONALES Y DESCOMPOSICIÓN — prompt 13b, §3.2 y §3.3.
//
// Un índice estacional es un MULTIPLICADOR: 1,28 es «28 % sobre un mes
// normal». Se guarda así y no como diferencia porcentual porque es como
// se aplica —multiplicando— tanto en la proyección como en el
// presupuesto estacionalizado del 10b, y una diferencia con signo se
// aplica mal una vez de cada tres.
//
// ---------------------------------------------------------------------
// POR QUÉ LA MEDIANA Y NO EL PROMEDIO
// ---------------------------------------------------------------------
//
// El índice de diciembre sale de los diciembres que hay. Con ocho años,
// ocho observaciones; con tres, tres. Un diciembre extraordinario —el
// año que se abrió la segunda sala, o el año del cierre por
// remodelación— mueve el promedio de ocho observaciones un 12 % y el de
// tres un 33 %.
//
// La mediana no se mueve: hace falta que la MITAD de los diciembres sean
// extraordinarios para que cambie. Y la clínica típica de este sistema
// tiene tres o cuatro años de historia, no treinta, así que el caso raro
// no es raro.
//
// El costo es que la mediana ignora la magnitud: si los dos diciembres
// altos fueron muy altos, el índice no lo refleja. Para eso está
// `variacion`, que viaja con el índice y dice cuánto se apartan entre sí
// las observaciones.
//
// ---------------------------------------------------------------------
// SIN DATO NO HAY ÍNDICE (§5)
// ---------------------------------------------------------------------
//
// Por debajo del mínimo de meses, LA FILA NO SE ESCRIBE. No se escribe
// con `confianza = 'baja'`, no se escribe con una marca: no se escribe.
// Es la misma decisión del 13 y por el mismo motivo: lo que no está en
// la tabla no lo puede mostrar una pantalla futura por descuido.
// ---------------------------------------------------------------------

export interface MinimosEstacionalidad {
  meses: number;
  semanasDia: number;
  montoProducto: number;
  desvioAtipico: number;
  origen: "politica" | "omision";
}

export async function minimos(
  db: PoolClient,
  tenantId: string
): Promise<MinimosEstacionalidad> {
  const r = await db.query<{ clave: string; valor: string; propio: boolean }>(
    `SELECT p.clave,
            COALESCE(tp.valor, p.valor_por_omision) AS valor,
            tp.valor IS NOT NULL AS propio
       FROM politicas p
       LEFT JOIN tenant_politicas tp ON tp.clave = p.clave AND tp.tenant_id = $1
      WHERE p.clave IN ('estacionalidad.min_meses', 'estacionalidad.min_semanas_dia',
                        'estacionalidad.min_monto_producto', 'estacionalidad.desvio_atipico')`,
    [tenantId]
  );
  const m = new Map(r.rows.map((f) => [f.clave, f]));
  const num = (clave: string, omision: number) => {
    const v = Number(m.get(clave)?.valor ?? omision);
    return Number.isFinite(v) ? v : omision;
  };
  return {
    meses: num("estacionalidad.min_meses", 24),
    semanasDia: num("estacionalidad.min_semanas_dia", 8),
    montoProducto: num("estacionalidad.min_monto_producto", 500000),
    desvioAtipico: num("estacionalidad.desvio_atipico", 3),
    origen: r.rows.some((f) => f.propio) ? "politica" : "omision",
  };
}

// ---------------------------------------------------------------------
// ESTADÍSTICA, SIN BIBLIOTECA
// ---------------------------------------------------------------------

export function mediana(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * DESVIACIÓN ABSOLUTA MEDIANA, escalada para que sea comparable con una
 * desviación estándar (el 1,4826 es la constante para la normal).
 *
 * Se usa esta y no la desviación estándar para detectar atípicos por un
 * motivo circular que importa: la desviación estándar la infla el propio
 * atípico que se busca. Un mes de cierre total duplica la desviación
 * estándar y entonces «no se aparta tanto» de ella. La MAD no se
 * contagia.
 */
export function mad(xs: number[]): number {
  if (xs.length === 0) return 0;
  const med = mediana(xs);
  return 1.4826 * mediana(xs.map((x) => Math.abs(x - med)));
}

/**
 * Media móvil centrada de 12 meses, CON LOS BORDES EXTRAPOLADOS.
 *
 * La ventana de 12 es par, así que la media móvil simple quedaría
 * corrida medio mes. La de 2×12 —medio peso en cada extremo— la centra.
 * Es la descomposición clásica, y por eso hacen falta 6 meses a cada
 * lado: los primeros y los últimos seis quedan sin tendencia.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ LOS BORDES SE EXTRAPOLAN EN VEZ DE QUEDAR EN NULO
 *
 * Porque el borde de la derecha es el presente. Con exactamente cuatro
 * años de historia, dejar los últimos seis meses sin tendencia hace que
 * el diciembre MÁS RECIENTE no aporte nada al índice de diciembre: el
 * índice se calcula sobre tres diciembres y el que falta es el único que
 * refleja la clínica de hoy.
 *
 * Lo encontró el verificador: con agosto de 2024 excluido, el índice de
 * agosto se calculaba sobre DOS agostos de los cuatro que hay. Dos
 * perdidos por el borde y uno por la exclusión.
 *
 * La extrapolación es LINEAL y usa la pendiente de los últimos doce
 * valores de tendencia que sí existen. Es un supuesto explícito —«la
 * tendencia sigue como venía»— y es el que menos daño hace: con una
 * ventana corta en los bordes, la razón al promedio tiende a 1 y el
 * patrón estacional se borra, que es peor.
 * ---------------------------------------------------------------------
 */
function tendenciaCentrada(valores: number[]): Array<number | null> {
  const n = valores.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = 6; i < n - 6; i++) {
    let suma = 0;
    for (let k = i - 6; k <= i + 6; k++) {
      // Los dos extremos pesan la mitad: así los doce meses pesan 1 cada
      // uno y el centro queda en `i`.
      suma += valores[k] * (k === i - 6 || k === i + 6 ? 0.5 : 1);
    }
    out[i] = suma / 12;
  }

  const conValor = out
    .map((v, i) => ({ i, v }))
    .filter((x): x is { i: number; v: number } => x.v !== null);
  // Con menos de dos puntos de tendencia no hay pendiente que
  // extrapolar, y extrapolar con uno sería repetirlo: mejor dejarlo en
  // nulo y que el índice diga que no alcanza.
  if (conValor.length < 2) return out;

  const pendienteDe = (puntos: Array<{ i: number; v: number }>) => {
    const k = puntos.length;
    const mx = puntos.reduce((a, p) => a + p.i, 0) / k;
    const my = puntos.reduce((a, p) => a + p.v, 0) / k;
    let num = 0;
    let den = 0;
    for (const p of puntos) {
      num += (p.i - mx) * (p.v - my);
      den += (p.i - mx) ** 2;
    }
    return den > 0 ? num / den : 0;
  };

  const primeros = conValor.slice(0, Math.min(12, conValor.length));
  const ultimos = conValor.slice(-Math.min(12, conValor.length));
  const pendIzq = pendienteDe(primeros);
  const pendDer = pendienteDe(ultimos);
  const bordeIzq = conValor[0];
  const bordeDer = conValor[conValor.length - 1];

  for (let i = 0; i < bordeIzq.i; i++) {
    // Nunca negativo: una tendencia de venta negativa no existe, y
    // dividir por ella daría un factor con el signo al revés.
    out[i] = Math.max(0, bordeIzq.v + pendIzq * (i - bordeIzq.i));
  }
  for (let i = bordeDer.i + 1; i < n; i++) {
    out[i] = Math.max(0, bordeDer.v + pendDer * (i - bordeDer.i));
  }
  return out;
}

// ---------------------------------------------------------------------
// ÍNDICES POR MES (§3.2)
// ---------------------------------------------------------------------

export interface IndiceCalculado {
  periodicidad: "mes" | "quincena" | "dia_semana" | "hora" | "evento";
  periodo: string;
  indice: number;
  n: number;
  variacion: number | null;
  confianza: "baja" | "media" | "alta";
}

/**
 * Confianza según cuántas observaciones hay y cuánto varían entre sí.
 *
 * NO ES UNA ETIQUETA DECORATIVA: la proyección y el presupuesto del 10b
 * usan los índices, y el de un diciembre que a veces es 1,6 y a veces
 * 0,9 no merece el mismo peso que uno estable. Los cortes:
 *
 *   · menos de 3 observaciones → baja, siempre;
 *   · variación relativa sobre 0,25 → baja, aunque haya ocho años: ocho
 *     diciembres que no se parecen entre sí no dan un índice de
 *     diciembre;
 *   · 5 o más observaciones y variación bajo 0,15 → alta.
 */
function confianzaDe(n: number, variacion: number | null): "baja" | "media" | "alta" {
  if (n < 3) return "baja";
  if (variacion !== null && variacion > 0.25) return "baja";
  if (n >= 5 && (variacion === null || variacion < 0.15)) return "alta";
  return "media";
}

/**
 * Los índices mensuales de una serie.
 *
 * EL MÉTODO, paso a paso y en voz alta porque es lo que hay que poder
 * discutir:
 *
 *  1. se saca la TENDENCIA con una media móvil centrada de 2×12 meses;
 *  2. cada mes se divide por su tendencia → el «factor» de ese mes, ya
 *     limpio de crecimiento. Diciembre de 2019 y diciembre de 2024 pasan
 *     a ser comparables aunque la clínica haya duplicado su tamaño en el
 *     medio;
 *  3. por cada mes del año se toma la MEDIANA de sus factores;
 *  4. las doce medianas se NORMALIZAN para que promedien 1. Sin este
 *     paso, aplicar los índices a una proyección subiría o bajaría el
 *     total: doce multiplicadores que promedian 1,04 inflan el año un
 *     4 % de la nada.
 *
 * Los meses marcados como atípicos Y CONFIRMADOS se excluyen del paso 3.
 * Los propuestos y no confirmados entran como cualquier otro: proponer
 * no es excluir.
 */
export async function indicesMensuales(
  db: PoolClient,
  tenantId: string,
  serie: PuntoMes[],
  mesesExcluidos: Set<string>
): Promise<{ indices: IndiceCalculado[]; descomposicion: FilaDescomposicion[] }> {
  void db;
  void tenantId;
  const valores = serie.map((p) => p.monto);
  const tend = tendenciaCentrada(valores);

  // Paso 2: el factor de cada mes, solo donde hay tendencia.
  const factores: Array<{ mes: string; mesDelAnio: number; factor: number | null }> = serie.map(
    (p, i) => {
      const t = tend[i];
      return {
        mes: p.mes,
        mesDelAnio: Number(p.mes.slice(5, 7)),
        // Sin tendencia no hay factor; y con tendencia cero tampoco, que
        // es el caso de una clínica que no vendió nada en doce meses.
        factor: t === null || t <= 0 ? null : p.monto / t,
      };
    }
  );

  // Paso 3: la mediana por mes del año.
  const crudos = new Map<number, { indice: number; n: number; variacion: number | null }>();
  for (let mes = 1; mes <= 12; mes++) {
    const fs = factores
      .filter((f) => f.mesDelAnio === mes && f.factor !== null && !mesesExcluidos.has(f.mes))
      .map((f) => f.factor as number);
    if (fs.length === 0) continue;
    const med = mediana(fs);
    crudos.set(mes, {
      indice: med,
      n: fs.length,
      // Variación RELATIVA: la MAD dividida por la mediana. Así un
      // 0,2 significa «se apartan un 20 %», comparable entre líneas de
      // tamaños distintos.
      variacion: fs.length >= 2 && med > 0 ? mad(fs) / med : null,
    });
  }

  // Paso 4: normalizar para que promedien 1.
  const suma = [...crudos.values()].reduce((a, c) => a + c.indice, 0);
  const factorNormal = crudos.size > 0 && suma > 0 ? crudos.size / suma : 1;

  const indices: IndiceCalculado[] = [...crudos.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([mes, c]) => ({
      periodicidad: "mes" as const,
      periodo: String(mes),
      indice: Math.round(c.indice * factorNormal * 10000) / 10000,
      n: c.n,
      variacion: c.variacion === null ? null : Math.round(c.variacion * 10000) / 10000,
      confianza: confianzaDe(c.n, c.variacion),
    }));

  // La descomposición, con el índice ya normalizado.
  const porMesDelAnio = new Map(indices.map((i) => [Number(i.periodo), i.indice]));
  const descomposicion: FilaDescomposicion[] = serie.map((p, i) => {
    const est = porMesDelAnio.get(Number(p.mes.slice(5, 7))) ?? null;
    const t = tend[i];
    return {
      mes: p.mes,
      observado: p.monto,
      tendencia: t === null ? null : Math.round(t * 100) / 100,
      estacional: est,
      // Lo que no explican ni la tendencia ni la estación. Es donde se
      // ve un mes raro antes de que nadie lo marque como atípico.
      irregular:
        t === null || est === null || est <= 0
          ? null
          : Math.round((p.monto - t * est) * 100) / 100,
      // La métrica que el diccionario del 12 expone: la venta del mes
      // como si hubiera sido un mes promedio.
      desestacionalizado:
        est === null || est <= 0 ? null : Math.round((p.monto / est) * 100) / 100,
    };
  });

  return { indices, descomposicion };
}

export interface FilaDescomposicion {
  mes: string;
  observado: number;
  tendencia: number | null;
  estacional: number | null;
  irregular: number | null;
  desestacionalizado: number | null;
}

// ---------------------------------------------------------------------
// ÍNDICES POR QUINCENA, DÍA DE LA SEMANA Y HORA (§3.2)
// ---------------------------------------------------------------------

/**
 * Índice por quincena: el efecto del pago de salarios.
 *
 * La primera quincena es del 1 al 15 y la segunda del 16 en adelante.
 * NO SE DIVIDE POR LA CANTIDAD DE DÍAS sino que se compara el promedio
 * diario de cada quincena: febrero tiene 13 días en la segunda y
 * diciembre 16, y comparar totales diría que la segunda quincena de
 * diciembre vende más «porque es diciembre».
 */
export async function indicesQuincena(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo
): Promise<IndiceCalculado[]> {
  const r = await db.query<{ quincena: number; dias: number; monto: string }>(
    `SELECT CASE WHEN EXTRACT(day FROM s.dia) <= 15 THEN 1 ELSE 2 END AS quincena,
            count(DISTINCT s.dia)::int AS dias,
            sum(s.monto)::numeric(14,2)::text AS monto
       FROM vta_serie_dia s
       ${alcance === "categoria" ? "JOIN inv_productos pr ON pr.id = s.producto_id" : ""}
      WHERE s.tenant_id = $1 AND s.dia BETWEEN $2::date AND $3::date
        ${condicion(alcance)}
      GROUP BY 1`,
    alcance === "total" ? [tenantId, p.desde, p.hasta] : [tenantId, p.desde, p.hasta, clave]
  );
  if (r.rows.length < 2) return [];

  const porDia = r.rows.map((f) => ({
    quincena: f.quincena,
    dias: f.dias,
    promedio: f.dias > 0 ? Number(f.monto) / f.dias : 0,
  }));
  const base = porDia.reduce((a, q) => a + q.promedio, 0) / porDia.length;
  if (base <= 0) return [];

  return porDia
    .sort((a, b) => a.quincena - b.quincena)
    .map((q) => ({
      periodicidad: "quincena" as const,
      periodo: String(q.quincena),
      indice: Math.round((q.promedio / base) * 10000) / 10000,
      n: q.dias,
      variacion: null,
      // Es un corte sobre muchos días, no sobre dos observaciones: la
      // confianza depende de cuántos días con venta hay detrás.
      confianza: q.dias >= 60 ? ("alta" as const) : q.dias >= 20 ? ("media" as const) : ("baja" as const),
    }));
}

/**
 * Índice por día de la semana.
 *
 * SE COMPARA EL PROMEDIO POR DÍA HÁBIL OCURRIDO, no el total: en un
 * período de 10 semanas hay 10 lunes y puede haber 11 martes, y el total
 * le daría al martes un 10 % de ventaja inventada.
 *
 * LOS DÍAS DE FERIADO QUE CIERRAN NO ENTRAN: un lunes feriado vende cero
 * y arrastraría el índice del lunes hacia abajo diciendo «los lunes son
 * flojos», cuando lo que pasó es que la clínica estaba cerrada.
 */
export async function indicesDiaSemana(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo,
  minSemanas: number
): Promise<{ indices: IndiceCalculado[]; semanas: number; faltan: number }> {
  const cerrados = (await eventosDe(db, tenantId, p.desde, p.hasta))
    .filter((e) => e.cierra)
    .map((e) => [e.desde, e.hasta] as const);

  const r = await db.query<{ dow: number; dias: number; monto: string }>(
    `SELECT EXTRACT(dow FROM s.dia)::int AS dow,
            count(DISTINCT s.dia)::int AS dias,
            sum(s.monto)::numeric(14,2)::text AS monto
       FROM vta_serie_dia s
       ${alcance === "categoria" ? "JOIN inv_productos pr ON pr.id = s.producto_id" : ""}
      WHERE s.tenant_id = $1 AND s.dia BETWEEN $2::date AND $3::date
        ${condicion(alcance)}
        ${
          cerrados.length > 0
            ? `AND NOT (${cerrados
                .map((_, i) => {
                  const a = (alcance === "total" ? 3 : 4) + i * 2;
                  return `s.dia BETWEEN $${a + 1}::date AND $${a + 2}::date`;
                })
                .join(" OR ")})`
            : ""
        }
      GROUP BY 1`,
    [
      tenantId,
      p.desde,
      p.hasta,
      ...(alcance === "total" ? [] : [clave]),
      ...cerrados.flatMap(([a, b]) => [a, b]),
    ]
  );

  const semanas = Math.floor(
    (new Date(`${p.hasta}T00:00:00Z`).getTime() - new Date(`${p.desde}T00:00:00Z`).getTime()) /
      (7 * 86400000)
  );
  if (semanas < minSemanas || r.rows.length === 0) {
    return { indices: [], semanas, faltan: Math.max(0, minSemanas - semanas) };
  }

  const porDia = r.rows.map((f) => ({
    dow: f.dow,
    dias: f.dias,
    promedio: f.dias > 0 ? Number(f.monto) / f.dias : 0,
  }));
  const base = porDia.reduce((a, d) => a + d.promedio, 0) / porDia.length;
  if (base <= 0) return { indices: [], semanas, faltan: 0 };

  return {
    semanas,
    faltan: 0,
    indices: porDia
      .sort((a, b) => a.dow - b.dow)
      .map((d) => ({
        periodicidad: "dia_semana" as const,
        periodo: String(d.dow),
        indice: Math.round((d.promedio / base) * 10000) / 10000,
        n: d.dias,
        variacion: null,
        confianza: d.dias >= 20 ? ("alta" as const) : d.dias >= 8 ? ("media" as const) : ("baja" as const),
      })),
  };
}

/**
 * El mapa de calor día × hora.
 *
 * Devuelve el monto y los cargos de cada celda. LA CAPACIDAD DE LA
 * AGENDA NO SE CALCULA ACÁ: la pone `diagnosticos.ts` cruzando con el
 * horario de la clínica del 04, porque la capacidad no es un dato de
 * ventas y mezclarlos escondería de dónde sale cada mitad del número.
 */
export async function mapaDiaHora(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{
  celdas: Array<{ dow: number; hora: number; monto: number; cargos: number; dias: number }>;
  horaDesde: number;
  horaHasta: number;
}> {
  const r = await db.query<{
    dow: number;
    hora: number;
    monto: string;
    cargos: number;
    dias: number;
  }>(
    `SELECT EXTRACT(dow FROM h.dia)::int AS dow, h.hora,
            sum(h.monto)::numeric(14,2)::text AS monto,
            sum(h.cargos)::int AS cargos,
            count(DISTINCT h.dia)::int AS dias
       FROM vta_serie_hora h
      WHERE h.tenant_id = $1 AND h.dia BETWEEN $2::date AND $3::date
      GROUP BY 1, 2
      ORDER BY 1, 2`,
    [tenantId, p.desde, p.hasta]
  );
  const celdas = r.rows.map((f) => ({
    dow: f.dow,
    hora: f.hora,
    monto: Number(f.monto),
    cargos: f.cargos,
    dias: f.dias,
  }));
  // El rango de horas que se dibuja sale de los datos, no de un 0–23
  // fijo: una clínica que abre de 8 a 18 no necesita diez columnas
  // vacías, y mostrarlas hace creer que ahí se perdió venta.
  const horas = celdas.map((c) => c.hora);
  return {
    celdas,
    horaDesde: horas.length > 0 ? Math.min(...horas) : 8,
    horaHasta: horas.length > 0 ? Math.max(...horas) : 18,
  };
}

/**
 * EL EFECTO DE UN EVENTO: la venta de sus días contra semanas
 * comparables.
 *
 * «Comparables» es lo difícil y acá significa: los mismos días de la
 * semana, en las cuatro semanas anteriores y las cuatro posteriores al
 * evento, excluyendo días de otros eventos que cierran.
 *
 * POR QUÉ NO SE COMPARA CONTRA EL PROMEDIO DEL AÑO: Semana Santa cae en
 * marzo o abril, que ya tienen su propio índice mensual. Compararla
 * contra el año entero mezclaría el efecto del evento con el del mes, y
 * terminaría atribuyéndole a Semana Santa lo que es de abril.
 */
export async function efectoDeEventos(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<IndiceCalculado[]> {
  const eventos = await eventosDe(db, tenantId, p.desde, p.hasta);
  const porClave = new Map<string, Array<{ dentro: number; fuera: number }>>();

  for (const e of eventos) {
    // Los feriados de un día no tienen efecto medible sobre la venta de
    // la clínica: tienen el efecto de estar cerrada. Se saltean, y el
    // índice por día de la semana ya los excluyó.
    if (e.cierra && e.desde === e.hasta) continue;

    const r = await db.query<{ dentro: string; fuera: string; dias_dentro: number; dias_fuera: number }>(
      `WITH dentro AS (
         SELECT sum(monto) AS monto, count(DISTINCT dia)::int AS dias
           FROM vta_serie_dia
          WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
       ),
       fuera AS (
         SELECT sum(monto) AS monto, count(DISTINCT dia)::int AS dias
           FROM vta_serie_dia
          WHERE tenant_id = $1
            AND dia BETWEEN $2::date - interval '28 days' AND $3::date + interval '28 days'
            AND dia NOT BETWEEN $2::date AND $3::date
            -- El mismo día de la semana: comparar un sábado de Semana
            -- Santa contra un miércoles cualquiera mide el día, no el
            -- evento.
            AND EXTRACT(dow FROM dia) IN (
              SELECT DISTINCT EXTRACT(dow FROM d)
                FROM generate_series($2::date, $3::date, interval '1 day') d
            )
       )
       SELECT COALESCE((SELECT monto FROM dentro), 0)::numeric(14,2)::text AS dentro,
              COALESCE((SELECT monto FROM fuera), 0)::numeric(14,2)::text AS fuera,
              COALESCE((SELECT dias FROM dentro), 0) AS dias_dentro,
              COALESCE((SELECT dias FROM fuera), 0) AS dias_fuera`,
      [tenantId, e.desde, e.hasta]
    );
    const f = r.rows[0];
    if (f.dias_dentro === 0 || f.dias_fuera === 0) continue;
    const dentro = Number(f.dentro) / f.dias_dentro;
    const fuera = Number(f.fuera) / f.dias_fuera;
    if (fuera <= 0) continue;

    const lista = porClave.get(e.clave) ?? [];
    lista.push({ dentro, fuera });
    porClave.set(e.clave, lista);
  }

  const out: IndiceCalculado[] = [];
  for (const [clave, obs] of porClave) {
    const razones = obs.map((o) => o.dentro / o.fuera);
    const med = mediana(razones);
    const variacion = razones.length >= 2 && med > 0 ? mad(razones) / med : null;
    out.push({
      periodicidad: "evento",
      periodo: clave,
      indice: Math.round(med * 10000) / 10000,
      n: razones.length,
      variacion: variacion === null ? null : Math.round(variacion * 10000) / 10000,
      confianza: confianzaDe(razones.length, variacion),
    });
  }
  return out.sort((a, b) => b.indice - a.indice);
}

function condicion(alcance: Alcance): string {
  switch (alcance) {
    case "total":
      return "";
    case "linea":
      return "AND s.linea = $4";
    case "categoria":
      return "AND pr.categoria = $4";
    case "producto":
      return "AND s.producto_id = $4::uuid";
  }
}

// ---------------------------------------------------------------------
// ATÍPICOS Y QUIEBRES (§5 y §3.3)
// ---------------------------------------------------------------------

export interface Atipico {
  mes: string;
  desvio: number;
  motivo: string;
  excluido: boolean;
}

/**
 * Propone meses atípicos. NO LOS EXCLUYE.
 *
 * Se mide sobre el IRREGULAR de la descomposición —lo que no explican ni
 * la tendencia ni la estación— y en unidades de MAD. Un mes que se
 * aparta tres MAD de lo esperado es un mes que pasó algo; cuál es la
 * pregunta que contesta la dirección, no el código.
 *
 * `ON CONFLICT ... DO UPDATE` solo toca el desvío y el motivo, NUNCA
 * `excluido`: si alguien confirmó que 2020 se excluye, el recálculo
 * nocturno no se lo deshace.
 */
export async function proponerAtipicos(
  db: PoolClient,
  tenantId: string,
  descomposicion: FilaDescomposicion[],
  desvioMinimo: number
): Promise<Atipico[]> {
  const irregulares = descomposicion
    .filter((f) => f.irregular !== null && f.tendencia !== null && f.tendencia > 0)
    .map((f) => ({ mes: f.mes, rel: (f.irregular as number) / (f.tendencia as number) }));
  if (irregulares.length < 12) return [];

  const escala = mad(irregulares.map((i) => i.rel));
  if (escala <= 0) return [];
  const centro = mediana(irregulares.map((i) => i.rel));

  const propuestos = irregulares
    .map((i) => ({ mes: i.mes, desvio: (i.rel - centro) / escala }))
    .filter((i) => Math.abs(i.desvio) >= desvioMinimo);

  for (const pr of propuestos) {
    await db.query(
      `INSERT INTO est_atipicos (tenant_id, mes, desvio, motivo)
       VALUES ($1, $2::date, $3, $4)
       ON CONFLICT (tenant_id, mes) DO UPDATE SET desvio = $3, motivo = $4`,
      [
        tenantId,
        pr.mes,
        Math.round(pr.desvio * 10000) / 10000,
        pr.desvio > 0
          ? `Vendió mucho más de lo que explican la tendencia y la época: ${pr.desvio.toFixed(1)} desvíos por encima.`
          : `Vendió mucho menos de lo que explican la tendencia y la época: ${Math.abs(pr.desvio).toFixed(1)} desvíos por debajo.`,
      ]
    );
  }

  return await atipicosDe(db, tenantId);
}

export async function atipicosDe(db: PoolClient, tenantId: string): Promise<Atipico[]> {
  const r = await db.query<{ mes: string; desvio: string; motivo: string | null; excluido: boolean }>(
    `SELECT mes::text, desvio::text, motivo, excluido
       FROM est_atipicos WHERE tenant_id = $1 ORDER BY mes`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    mes: f.mes,
    desvio: Number(f.desvio),
    motivo: f.motivo ?? "",
    excluido: f.excluido,
  }));
}

/** Los meses que la dirección CONFIRMÓ excluir. */
export async function mesesExcluidos(
  db: PoolClient,
  tenantId: string
): Promise<Set<string>> {
  const r = await db.query<{ mes: string }>(
    `SELECT mes::text FROM est_atipicos WHERE tenant_id = $1 AND excluido`,
    [tenantId]
  );
  return new Set(r.rows.map((f) => f.mes));
}

/**
 * Detecta quiebres de NIVEL y de PATRÓN.
 *
 * NIVEL: la tendencia desestacionalizada cambia de escalón. Se busca el
 * punto que mejor parte la serie en dos niveles, y se exige que el salto
 * supere el 25 % y que haya al menos 6 meses a cada lado. Sin el mínimo
 * de meses, el «quiebre» es siempre el penúltimo mes.
 *
 * PATRÓN: la correlación entre el perfil estacional del último año y el
 * de los años anteriores se cae. Es el caso que el prompt nombra —«un
 * producto que perdió su pico estacional porque los clientes lo compran
 * en otro lado»— y no lo detecta un quiebre de nivel, porque el total
 * puede ser el mismo repartido distinto.
 */
export function detectarQuiebres(
  descomposicion: FilaDescomposicion[]
): Array<{ clase: "nivel" | "patron"; mes: string; magnitud: number; lectura: string }> {
  const out: Array<{ clase: "nivel" | "patron"; mes: string; magnitud: number; lectura: string }> = [];
  const des = descomposicion.filter((f) => f.desestacionalizado !== null);
  const MIN_LADO = 6;

  if (des.length >= MIN_LADO * 2) {
    // VENTANAS LOCALES, NO «todo lo de antes contra todo lo de después».
    //
    // La primera versión comparaba la mediana de todo lo anterior contra
    // la de todo lo posterior, y el verificador la encontró mal: con un
    // escalón sembrado en julio de 2024 reportaba julio de 2025. El
    // motivo es que la serie TAMBIÉN crece, y en una serie con tendencia
    // el corte que maximiza la diferencia entre dos mitades se corre
    // hacia el final, donde la mitad de la derecha es la más alta por
    // puro crecimiento.
    //
    // Con ventanas de seis meses a cada lado, la tendencia aporta medio
    // año de crecimiento —unos pocos puntos— y un escalón del 60 %
    // aporta 60. El escalón gana donde está.
    let mejor: { i: number; salto: number } | null = null;
    for (let i = MIN_LADO; i <= des.length - MIN_LADO; i++) {
      const antes = mediana(
        des.slice(i - MIN_LADO, i).map((f) => f.desestacionalizado as number)
      );
      const despues = mediana(
        des.slice(i, i + MIN_LADO).map((f) => f.desestacionalizado as number)
      );
      if (antes <= 0) continue;
      const salto = (despues - antes) / antes;
      if (mejor === null || Math.abs(salto) > Math.abs(mejor.salto)) {
        mejor = { i, salto };
      }
    }
    if (mejor !== null && Math.abs(mejor.salto) >= 0.25) {
      out.push({
        clase: "nivel",
        mes: des[mejor.i].mes,
        magnitud: Math.round(mejor.salto * 10000) / 10000,
        lectura:
          `Desde ${mesLargo(des[mejor.i].mes)} la venta cambió de nivel: ` +
          `${mejor.salto > 0 ? "subió" : "bajó"} un ${Math.abs(mejor.salto * 100).toFixed(0)} % ` +
          `y se quedó ahí, descontada la época del año. No es un mes raro: es un escalón.`,
      });
    }
  }

  // PATRÓN: hace falta al menos dos años, y el último completo.
  if (des.length >= 24) {
    const ultimos12 = des.slice(-12);
    const previos = des.slice(0, -12);
    const perfil = (fs: FilaDescomposicion[]) => {
      const porMes = new Map<number, number[]>();
      for (const f of fs) {
        if (f.estacional === null) continue;
        const m = Number(f.mes.slice(5, 7));
        porMes.set(m, [...(porMes.get(m) ?? []), (f.observado || 0) / Math.max(1, f.tendencia ?? 1)]);
      }
      return porMes;
    };
    const a = perfil(ultimos12);
    const b = perfil(previos);
    const comunes = [...a.keys()].filter((m) => b.has(m));
    if (comunes.length >= 10) {
      const va = comunes.map((m) => mediana(a.get(m) as number[]));
      const vb = comunes.map((m) => mediana(b.get(m) as number[]));
      const corr = correlacion(va, vb);
      if (corr !== null && corr < 0.3) {
        out.push({
          clase: "patron",
          mes: ultimos12[0].mes,
          magnitud: Math.round(corr * 10000) / 10000,
          lectura:
            `El patrón del último año ya no se parece al de los años anteriores ` +
            `(se parecen un ${Math.round(Math.max(0, corr) * 100)} %). Los meses fuertes y ` +
            `flojos cambiaron de lugar: conviene revisar si los clientes se llevaron esa ` +
            `compra a otro lado o si cambió algo de la clínica.`,
        });
      }
    }
  }

  return out;
}

function correlacion(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  if (dx <= 0 || dy <= 0) return null;
  return num / Math.sqrt(dx * dy);
}

const MESES_LARGOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

export function mesLargo(mes: string): string {
  return `${MESES_LARGOS[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
}

// ---------------------------------------------------------------------
// GUARDAR Y LEER
// ---------------------------------------------------------------------

export async function guardarIndices(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  indices: IndiceCalculado[]
): Promise<void> {
  // Se borran los de este alcance y se reescriben: un índice que dejó de
  // cumplir el mínimo tiene que DESAPARECER, no quedar viejo en la
  // tabla. Es el caso de un producto que se dejó de vender.
  await db.query(
    `DELETE FROM est_indices WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3`,
    [tenantId, alcance, clave]
  );
  for (const i of indices) {
    await db.query(
      `INSERT INTO est_indices
         (tenant_id, alcance, alcance_clave, periodicidad, periodo, indice, n, variacion, confianza)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [tenantId, alcance, clave, i.periodicidad, i.periodo, i.indice, i.n, i.variacion, i.confianza]
    );
  }
}

export async function guardarDescomposicion(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  filas: FilaDescomposicion[]
): Promise<void> {
  await db.query(
    `DELETE FROM est_descomposicion WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3`,
    [tenantId, alcance, clave]
  );
  for (const f of filas) {
    await db.query(
      `INSERT INTO est_descomposicion
         (tenant_id, alcance, alcance_clave, mes, observado, tendencia, estacional,
          irregular, desestacionalizado)
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9)`,
      [
        tenantId,
        alcance,
        clave,
        f.mes,
        f.observado,
        f.tendencia,
        f.estacional,
        f.irregular,
        f.desestacionalizado,
      ]
    );
  }
}

export async function guardarQuiebres(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  quiebres: Array<{ clase: "nivel" | "patron"; mes: string; magnitud: number; lectura: string }>
): Promise<void> {
  await db.query(
    `DELETE FROM est_quiebres WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3`,
    [tenantId, alcance, clave]
  );
  for (const q of quiebres) {
    await db.query(
      `INSERT INTO est_quiebres (tenant_id, alcance, alcance_clave, clase, mes, magnitud, lectura)
       VALUES ($1, $2, $3, $4, $5::date, $6, $7)
       ON CONFLICT (tenant_id, alcance, alcance_clave, clase, mes) DO UPDATE
         SET magnitud = $6, lectura = $7, calculado_en = now()`,
      [tenantId, alcance, clave, q.clase, q.mes, q.magnitud, q.lectura]
    );
  }
}

export interface IndicesLeidos {
  mes: IndiceCalculado[];
  quincena: IndiceCalculado[];
  diaSemana: IndiceCalculado[];
  evento: IndiceCalculado[];
  calculadoEn: string | null;
}

export async function indicesDe(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string
): Promise<IndicesLeidos> {
  const r = await db.query<{
    periodicidad: IndiceCalculado["periodicidad"];
    periodo: string;
    indice: string;
    n: number;
    variacion: string | null;
    confianza: IndiceCalculado["confianza"];
    calculado_en: Date;
  }>(
    `SELECT periodicidad, periodo, indice::text, n, variacion::text, confianza, calculado_en
       FROM est_indices
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3
      ORDER BY periodicidad, length(periodo), periodo`,
    [tenantId, alcance, clave]
  );
  const mapear = (f: (typeof r.rows)[number]): IndiceCalculado => ({
    periodicidad: f.periodicidad,
    periodo: f.periodo,
    indice: Number(f.indice),
    n: f.n,
    variacion: f.variacion === null ? null : Number(f.variacion),
    confianza: f.confianza,
  });
  return {
    mes: r.rows.filter((f) => f.periodicidad === "mes").map(mapear),
    quincena: r.rows.filter((f) => f.periodicidad === "quincena").map(mapear),
    diaSemana: r.rows.filter((f) => f.periodicidad === "dia_semana").map(mapear),
    evento: r.rows.filter((f) => f.periodicidad === "evento").map(mapear),
    calculadoEn: r.rows.length > 0 ? r.rows[0].calculado_en.toISOString() : null,
  };
}

/**
 * EL ÍNDICE DE UN MES CONCRETO, que es lo que consumen la proyección, el
 * presupuesto estacionalizado del 10b y el control del 13.
 *
 * Devuelve 1 cuando no hay índice: es el neutro multiplicativo, o sea
 * «no sé, así que no ajusto». Devolver 0 apagaría el mes y devolver el
 * promedio del resto inventaría un patrón.
 */
export async function indiceDelMes(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  mesDelAnio: number
): Promise<{ indice: number; confianza: "baja" | "media" | "alta" | "sin_dato" }> {
  const r = await db.query<{ indice: string; confianza: IndiceCalculado["confianza"] }>(
    `SELECT indice::text, confianza FROM est_indices
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3
        AND periodicidad = 'mes' AND periodo = $4`,
    [tenantId, alcance, clave, String(mesDelAnio)]
  );
  if (r.rows.length === 0) return { indice: 1, confianza: "sin_dato" };
  return { indice: Number(r.rows[0].indice), confianza: r.rows[0].confianza };
}

/**
 * LA SERIE DESESTACIONALIZADA, la métrica nueva del diccionario del 12.
 *
 * Sale de `est_descomposicion` y no se recalcula: si cada dashboard la
 * recalculara, un dashboard con otro período daría otro índice para el
 * mismo mes, y entonces «las ventas desestacionalizadas de marzo»
 * tendría dos valores.
 */
export async function desestacionalizada(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo
): Promise<Array<{ mes: string; observado: number; desestacionalizado: number | null }>> {
  const r = await db.query<{ mes: string; observado: string; des: string | null }>(
    `SELECT mes::text, observado::text, desestacionalizado::text AS des
       FROM est_descomposicion
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3
        AND mes BETWEEN date_trunc('month', $4::date) AND date_trunc('month', $5::date)
      ORDER BY mes`,
    [tenantId, alcance, clave, p.desde, p.hasta]
  );
  return r.rows.map((f) => ({
    mes: f.mes,
    observado: Number(f.observado),
    desestacionalizado: f.des === null ? null : Number(f.des),
  }));
}

export async function quiebresDe(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ alcance: string; clave: string; clase: string; mes: string; magnitud: number; lectura: string }>> {
  const r = await db.query<{
    alcance: string;
    alcance_clave: string;
    clase: string;
    mes: string;
    magnitud: string;
    lectura: string;
  }>(
    `SELECT alcance, alcance_clave, clase, mes::text, magnitud::text, lectura
       FROM est_quiebres WHERE tenant_id = $1 ORDER BY mes DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    alcance: f.alcance,
    clave: f.alcance_clave,
    clase: f.clase,
    mes: f.mes,
    magnitud: Number(f.magnitud),
    lectura: f.lectura,
  }));
}

/**
 * Las series que vale la pena modelar por separado (§9).
 *
 * El total y cada línea, siempre. Las categorías y los productos, solo
 * si pasan el mínimo de venta anual: con ocho años y cientos de
 * productos, modelar todo individualmente es lo que convierte un trabajo
 * nocturno de minutos en uno de horas. Y un producto que vendió seis
 * veces en el año no tiene estacionalidad: tiene seis ventas.
 */
export async function seriesAModelar(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  montoMinimo: number
): Promise<Array<{ alcance: Alcance; clave: string; etiqueta: string; monto: number }>> {
  const out: Array<{ alcance: Alcance; clave: string; etiqueta: string; monto: number }> = [
    { alcance: "total", clave: "", etiqueta: "Toda la clínica", monto: 0 },
  ];

  const lineas = await db.query<{ linea: string; monto: string }>(
    `SELECT linea, sum(monto)::numeric(14,2)::text AS monto
       FROM vta_serie_dia
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  for (const l of lineas.rows) {
    out.push({ alcance: "linea", clave: l.linea, etiqueta: l.linea, monto: Number(l.monto) });
  }

  // El mínimo es ANUAL, así que se compara contra el prorrateo del
  // período: pedir 500 000 sobre tres meses dejaría afuera a casi todo.
  const anios = Math.max(
    1 / 12,
    (new Date(`${p.hasta}T00:00:00Z`).getTime() - new Date(`${p.desde}T00:00:00Z`).getTime()) /
      (365.25 * 86400000)
  );
  const umbral = montoMinimo * anios;

  const cats = await db.query<{ categoria: string; monto: string }>(
    `SELECT pr.categoria, sum(s.monto)::numeric(14,2)::text AS monto
       FROM vta_serie_dia s JOIN inv_productos pr ON pr.id = s.producto_id
      WHERE s.tenant_id = $1 AND s.dia BETWEEN $2::date AND $3::date
        AND pr.categoria IS NOT NULL
      GROUP BY 1 HAVING sum(s.monto) >= $4
      ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta, umbral]
  );
  for (const c of cats.rows) {
    out.push({
      alcance: "categoria",
      clave: c.categoria,
      etiqueta: c.categoria,
      monto: Number(c.monto),
    });
  }

  const prods = await db.query<{ id: string; nombre: string; monto: string }>(
    `SELECT pr.id, pr.nombre, sum(s.monto)::numeric(14,2)::text AS monto
       FROM vta_serie_dia s JOIN inv_productos pr ON pr.id = s.producto_id
      WHERE s.tenant_id = $1 AND s.dia BETWEEN $2::date AND $3::date
      GROUP BY 1, 2 HAVING sum(s.monto) >= $4
      ORDER BY 3 DESC`,
    [tenantId, p.desde, p.hasta, umbral]
  );
  for (const pr of prods.rows) {
    out.push({
      alcance: "producto",
      clave: pr.id,
      etiqueta: pr.nombre,
      monto: Number(pr.monto),
    });
  }

  return out;
}

/** Recalcula todo lo estacional de una serie y lo guarda. */
export async function recalcularEstacionalidad(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo,
  min: MinimosEstacionalidad,
  excluidos: Set<string>
): Promise<{ meses: number; indices: number; quiebres: number; suficiente: boolean }> {
  const serie = await serieMensual(db, tenantId, alcance, clave, p);
  const conVenta = serie.filter((s) => s.monto > 0).length;

  // EL MÍNIMO SE MIDE EN MESES CON VENTA, no en meses del rango: pedir
  // doce meses y recibir una clínica que abrió el mes pasado con un
  // rango de dos años daría «24 meses» y un índice basado en un mes.
  if (conVenta < min.meses) {
    await guardarIndices(db, tenantId, alcance, clave, []);
    await guardarDescomposicion(db, tenantId, alcance, clave, []);
    await guardarQuiebres(db, tenantId, alcance, clave, []);
    return { meses: conVenta, indices: 0, quiebres: 0, suficiente: false };
  }

  const { indices, descomposicion } = await indicesMensuales(db, tenantId, serie, excluidos);
  const quincena = await indicesQuincena(db, tenantId, alcance, clave, p);
  const dia = await indicesDiaSemana(db, tenantId, alcance, clave, p, min.semanasDia);
  // El efecto de los eventos se mide una vez, para toda la clínica: es
  // del calendario, no de la línea. Solo el alcance total lo calcula.
  const eventos =
    alcance === "total" ? await efectoDeEventos(db, tenantId, p) : [];

  const todos = [...indices, ...quincena, ...dia.indices, ...eventos];
  await guardarIndices(db, tenantId, alcance, clave, todos);
  await guardarDescomposicion(db, tenantId, alcance, clave, descomposicion);

  const quiebres = detectarQuiebres(descomposicion);
  await guardarQuiebres(db, tenantId, alcance, clave, quiebres);

  if (alcance === "total") {
    await proponerAtipicos(db, tenantId, descomposicion, min.desvioAtipico);
  }

  return { meses: conVenta, indices: todos.length, quiebres: quiebres.length, suficiente: true };
}

// ---------------------------------------------------------------------
// §6 — EL CONTROL ESTACIONAL QUE CONSUME EL 13
// ---------------------------------------------------------------------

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
