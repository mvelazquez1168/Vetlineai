import { PoolClient } from "pg";
import { Periodo } from "./diccionario";
import { FuerzaEvidencia, fuerza, minimos } from "./analisis";
import { controlEstacionalParaSemanas } from "../estacionalidad/indices";

// ---------------------------------------------------------------------
// ANÁLISIS: GASTO POSTERIOR Y CORRELACIÓN TEMPORAL — prompt 13, §3 y §4.
//
// Vive aparte de `analisis.ts` porque son dos preguntas distintas con
// dos métodos distintos, y mezclarlas haría un archivo donde no se sabe
// qué supuesto aplica a qué número.
//
// LAS DOS COSAS QUE ESTE ARCHIVO NO HACE, y conviene leerlas antes:
//
//   1. NO DICE «EFECTO» NI «CAUSA». Dice «gasto asociado». Los clientes
//      que usan grooming no son un grupo aleatorio: eligieron grooming.
//      Lo que se mide es cuánto más gastan que clientes PARECIDOS, y
//      «parecido» es una definición nuestra, no la realidad.
//   2. NO PRESENTA UNA CORRELACIÓN COMO UNA RELACIÓN. Dos líneas suben
//      juntas en diciembre porque en diciembre viene más gente. Por eso
//      la correlación se calcula también CONTROLANDO el volumen, y la
//      que se destaca es la controlada.
// ---------------------------------------------------------------------

// =====================================================================
// §3 — GASTO POSTERIOR
// =====================================================================

export interface GastoAsociado {
  origen: string;
  destino: string;
  ventanaDias: number;
  /** Gasto promedio en destino, de los que usaron origen. */
  promedioExpuestos: number;
  /** Lo mismo, de los comparables que no usaron origen. */
  promedioComparables: number;
  /** La diferencia. Positiva = los expuestos gastan más. */
  diferencia: number;
  ic: { bajo: number; alto: number } | null;
  nExpuestos: number;
  nComparables: number;
  evidencia: FuerzaEvidencia;
  datosInsuficientes: { faltan: number; minimo: number } | null;
  metodo: string;
  lectura: string;
}

/** Un cliente con lo que hace falta para emparejarlo. */
interface ClienteParaEmparejar {
  clienteId: string;
  /** Primer día en que usó la línea origen, dentro del período. */
  primerUso: string | null;
  /** Gasto total en los 6 meses previos al período. Para el tercil. */
  gastoPrevio: number;
  /** Visitas (días con cargos) en los 6 meses previos. Para el tercil. */
  frecuenciaPrevia: number;
  /** Las especies de sus mascotas, ordenadas, como una firma. */
  especies: string;
}

/** El tercil de un valor dentro de una lista ordenada. */
function tercil(valor: number, ordenados: number[]): 0 | 1 | 2 {
  if (ordenados.length === 0) return 0;
  const p33 = ordenados[Math.floor(ordenados.length / 3)];
  const p66 = ordenados[Math.floor((2 * ordenados.length) / 3)];
  if (valor <= p33) return 0;
  if (valor <= p66) return 1;
  return 2;
}

/**
 * Bootstrap de la diferencia de medias.
 *
 * POR QUÉ BOOTSTRAP Y NO UNA t DE STUDENT: el gasto de un cliente no se
 * distribuye normal ni de lejos —la mayoría gasta poco y unos pocos
 * gastan mucho, y una cirugía mueve la media sola—. Con n chico, la t
 * sobre una distribución así da un intervalo que no vale. El bootstrap
 * no supone forma: remuestrea lo que hay.
 *
 * `semilla` hace el resultado REPRODUCIBLE. Un intervalo que cambia cada
 * vez que se abre la pantalla no se puede discutir con nadie, y el
 * prompt pide que cada resultado se pueda reproducir.
 */
export function bootstrapDiferencia(
  expuestos: number[],
  comparables: number[],
  repeticiones = 2000,
  semilla = 12345
): { bajo: number; alto: number } | null {
  if (expuestos.length < 2 || comparables.length < 2) return null;

  // Un generador propio y simple (xorshift32), sembrado: `Math.random()`
  // no se puede sembrar, y acá la reproducibilidad es parte del
  // requisito.
  let estado = semilla >>> 0;
  const aleatorio = () => {
    estado ^= estado << 13;
    estado ^= estado >>> 17;
    estado ^= estado << 5;
    estado >>>= 0;
    return estado / 0xffffffff;
  };
  const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const remuestrear = (xs: number[]) =>
    media(Array.from({ length: xs.length }, () => xs[Math.floor(aleatorio() * xs.length)]));

  const diferencias: number[] = [];
  for (let i = 0; i < repeticiones; i++) {
    diferencias.push(remuestrear(expuestos) - remuestrear(comparables));
  }
  diferencias.sort((a, b) => a - b);
  return {
    bajo: diferencias[Math.floor(repeticiones * 0.025)],
    alto: diferencias[Math.floor(repeticiones * 0.975)],
  };
}

/**
 * ¿Después de usar A, el cliente gasta más en B?
 *
 * EL EMPAREJAMIENTO, que es el método entero y está a la vista en la
 * pantalla: los comparables son clientes que NO usaron A en la ventana,
 * emparejados por
 *
 *   · la firma de especies de sus mascotas —un gato y un perro no
 *     generan el mismo gasto—;
 *   · el tercil de gasto en los 6 meses previos;
 *   · el tercil de frecuencia en los 6 meses previos.
 *
 * Sin emparejar, la comparación mediría sobre todo que los clientes de A
 * son clientes más activos, que es otra cosa.
 *
 * LA VENTANA SE CUENTA DESDE EL PRIMER USO DE A de cada cliente, no
 * desde el inicio del período: si no, un cliente que usó A el último día
 * tendría una ventana de un día y contaría igual que uno que la usó al
 * principio.
 */
export async function gastoAsociado(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  origen: string,
  destino: string,
  ventanaDias: 30 | 60 | 90
): Promise<GastoAsociado> {
  const min = await minimos(db, tenantId);

  // Los clientes con su primer uso de A, su historia previa y su firma
  // de especies. Una consulta: el conjunto es de clientes, no de cargos.
  const r = await db.query<{
    cliente_id: string;
    primer_uso: string | null;
    gasto_previo: string;
    frecuencia_previa: number;
    especies: string | null;
  }>(
    `WITH primer AS (
       SELECT cliente_id, min(dia)::text AS primer_uso
         FROM analisis_uso_linea
        WHERE tenant_id = $1 AND linea = $4
          AND dia BETWEEN $2::date AND $3::date
        GROUP BY cliente_id
     ),
     previo AS (
       SELECT cliente_id,
              COALESCE(sum(monto), 0)::numeric(14,2)::text AS gasto,
              count(DISTINCT dia)::int AS visitas
         FROM analisis_uso_linea
        WHERE tenant_id = $1
          AND dia >= ($2::date - INTERVAL '6 months')
          AND dia < $2::date
        GROUP BY cliente_id
     ),
     activos AS (
       SELECT DISTINCT cliente_id FROM analisis_uso_linea
        WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
     )
     SELECT a.cliente_id,
            pr.primer_uso,
            COALESCE(pv.gasto, '0') AS gasto_previo,
            COALESCE(pv.visitas, 0) AS frecuencia_previa,
            (SELECT string_agg(DISTINCT lower(pa.especie), ',' ORDER BY lower(pa.especie))
               FROM pacientes pa WHERE pa.propietario_id = a.cliente_id) AS especies
       FROM activos a
       LEFT JOIN primer pr ON pr.cliente_id = a.cliente_id
       LEFT JOIN previo pv ON pv.cliente_id = a.cliente_id`,
    [tenantId, p.desde, p.hasta, origen]
  );

  const todos: ClienteParaEmparejar[] = r.rows.map((f) => ({
    clienteId: f.cliente_id,
    primerUso: f.primer_uso,
    gastoPrevio: Number(f.gasto_previo),
    frecuenciaPrevia: f.frecuencia_previa,
    especies: f.especies ?? "",
  }));

  const expuestos = todos.filter((c) => c.primerUso !== null);
  const candidatos = todos.filter((c) => c.primerUso === null);

  if (expuestos.length < min.clientes) {
    return {
      origen,
      destino,
      ventanaDias,
      promedioExpuestos: 0,
      promedioComparables: 0,
      diferencia: 0,
      ic: null,
      nExpuestos: expuestos.length,
      nComparables: candidatos.length,
      evidencia: "insuficiente",
      datosInsuficientes: { faltan: min.clientes - expuestos.length, minimo: min.clientes },
      metodo: METODO_GASTO(ventanaDias),
      lectura:
        `Datos insuficientes: ${expuestos.length} cliente(s) usaron esa línea en el período y ` +
        `hacen falta ${min.clientes}.`,
    };
  }

  // Los terciles se calculan sobre TODOS los clientes activos, no sobre
  // cada grupo: si se calcularan por grupo, el tercil alto de uno podría
  // ser el bajo del otro y el emparejamiento no emparejaría nada.
  const gastos = todos.map((c) => c.gastoPrevio).sort((a, b) => a - b);
  const frecuencias = todos.map((c) => c.frecuenciaPrevia).sort((a, b) => a - b);
  const estrato = (c: ClienteParaEmparejar) =>
    `${c.especies}|${tercil(c.gastoPrevio, gastos)}|${tercil(c.frecuenciaPrevia, frecuencias)}`;

  // El gasto en el destino, dentro de la ventana de cada cliente.
  const gastoEnDestino = async (
    cliente: ClienteParaEmparejar,
    desde: string
  ): Promise<number> => {
    const g = await db.query<{ total: string }>(
      `SELECT COALESCE(sum(monto), 0)::numeric(14,2)::text AS total
         FROM analisis_uso_linea
        WHERE tenant_id = $1 AND cliente_id = $2 AND linea = $3
          AND dia > $4::date AND dia <= ($4::date + ($5 || ' days')::interval)`,
      [tenantId, cliente.clienteId, destino, desde, String(ventanaDias)]
    );
    return Number(g.rows[0].total);
  };

  // Cada expuesto busca un comparable de su mismo estrato, SIN
  // REPETIR: un comparable usado dos veces infla la muestra sin agregar
  // información.
  const porEstrato = new Map<string, ClienteParaEmparejar[]>();
  for (const c of candidatos) {
    const k = estrato(c);
    const l = porEstrato.get(k) ?? [];
    l.push(c);
    porEstrato.set(k, l);
  }

  const gastosExpuestos: number[] = [];
  const gastosComparables: number[] = [];
  for (const e of expuestos) {
    const pool = porEstrato.get(estrato(e));
    const par = pool?.shift();
    if (!par) continue; // Sin comparable de su estrato: queda afuera.
    gastosExpuestos.push(await gastoEnDestino(e, e.primerUso!));
    // El comparable se mide desde el MISMO día que su par: si se midiera
    // desde el inicio del período, tendría una ventana más larga.
    gastosComparables.push(await gastoEnDestino(par, e.primerUso!));
  }

  const promedio = (xs: number[]) =>
    xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
  const promedioExpuestos = promedio(gastosExpuestos);
  const promedioComparables = promedio(gastosComparables);
  const diferencia = promedioExpuestos - promedioComparables;
  const ic = bootstrapDiferencia(gastosExpuestos, gastosComparables);

  // Emparejados menos de lo que pide el mínimo: no alcanza.
  if (gastosExpuestos.length < min.clientes) {
    return {
      origen,
      destino,
      ventanaDias,
      promedioExpuestos: 0,
      promedioComparables: 0,
      diferencia: 0,
      ic: null,
      nExpuestos: gastosExpuestos.length,
      nComparables: gastosComparables.length,
      evidencia: "insuficiente",
      datosInsuficientes: {
        faltan: min.clientes - gastosExpuestos.length,
        minimo: min.clientes,
      },
      metodo: METODO_GASTO(ventanaDias),
      lectura:
        `Datos insuficientes: se pudieron emparejar ${gastosExpuestos.length} cliente(s) con uno ` +
        `comparable, y hacen falta ${min.clientes}. Faltan clientes parecidos que NO usaran ` +
        `esa línea.`,
    };
  }

  const colones = (n: number) =>
    new Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC", maximumFractionDigits: 0 })
      .format(n);

  return {
    origen,
    destino,
    ventanaDias,
    promedioExpuestos,
    promedioComparables,
    diferencia,
    ic,
    nExpuestos: gastosExpuestos.length,
    nComparables: gastosComparables.length,
    // Nulo = 0 para una diferencia; «angosto» = menos de la mitad de la
    // diferencia observada, que es lo que la vuelve utilizable.
    evidencia: fuerza(
      gastosExpuestos.length,
      min.clientes,
      ic ?? { bajo: 0, alto: 0 },
      0,
      Math.max(1, Math.abs(diferencia))
    ),
    datosInsuficientes: null,
    metodo: METODO_GASTO(ventanaDias),
    lectura:
      `En los ${ventanaDias} días siguientes, los clientes que usaron esa línea gastaron ` +
      `${colones(promedioExpuestos)} en la otra, contra ${colones(promedioComparables)} de ` +
      `clientes parecidos que no la usaron. Diferencia: ${colones(diferencia)}. ` +
      `Es un gasto ASOCIADO, no un efecto: los clientes no se eligieron al azar.`,
  };
}

const METODO_GASTO = (ventana: number) =>
  `Gasto en la línea destino durante los ${ventana} días siguientes al primer uso de la línea ` +
  `origen, comparado contra clientes que no la usaron, emparejados por la firma de especies de ` +
  `sus mascotas y por los terciles de gasto y de frecuencia en los 6 meses previos al período. ` +
  `Intervalo de confianza del 95 % por bootstrap (2000 remuestreos, semilla fija para que el ` +
  `resultado sea reproducible). Cada comparable se usa una sola vez.`;

/**
 * Guarda el arrastre medido, para que el simulador del 10b y el asesor
 * del 16 lo apliquen COMO SUPUESTO.
 *
 * SOLO SI HAY EVIDENCIA. Un arrastre con evidencia insuficiente o débil
 * no se guarda: el simulador lo tomaría como un supuesto y nadie
 * recordaría que el intervalo cruzaba el cero.
 */
export async function guardarArrastre(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  g: GastoAsociado
): Promise<boolean> {
  if (g.evidencia === "insuficiente" || g.evidencia === "debil") return false;
  await db.query(
    `INSERT INTO analisis_arrastre
       (tenant_id, linea_origen, linea_destino, ventana_dias, diferencia, ic_bajo, ic_alto,
        n_expuestos, n_comparables, evidencia, metodo, periodo_desde, periodo_hasta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13::date)
     ON CONFLICT (tenant_id, linea_origen, linea_destino, ventana_dias) DO UPDATE
       SET diferencia = EXCLUDED.diferencia, ic_bajo = EXCLUDED.ic_bajo,
           ic_alto = EXCLUDED.ic_alto, n_expuestos = EXCLUDED.n_expuestos,
           n_comparables = EXCLUDED.n_comparables, evidencia = EXCLUDED.evidencia,
           metodo = EXCLUDED.metodo, periodo_desde = EXCLUDED.periodo_desde,
           periodo_hasta = EXCLUDED.periodo_hasta, calculado_en = now()`,
    [
      tenantId,
      g.origen,
      g.destino,
      g.ventanaDias,
      g.diferencia,
      g.ic?.bajo ?? null,
      g.ic?.alto ?? null,
      g.nExpuestos,
      g.nComparables,
      g.evidencia,
      g.metodo,
      p.desde,
      p.hasta,
    ]
  );
  return true;
}

// =====================================================================
// §4 — CORRELACIÓN TEMPORAL
// =====================================================================

/** Rangos para Spearman, promediando los empates. */
export function rangos(xs: number[]): number[] {
  const indices = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const r = new Array<number>(xs.length);
  let i = 0;
  while (i < indices.length) {
    let j = i;
    while (j + 1 < indices.length && indices[j + 1].v === indices[i].v) j++;
    // El rango promedio del grupo empatado. Sin esto, dos semanas con el
    // mismo ingreso recibirían rangos distintos según el orden de
    // llegada, y la correlación dependería del orden de las filas.
    const promedio = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[indices[k].i] = promedio;
    i = j + 1;
  }
  return r;
}

/** Pearson sobre dos series. La base de Spearman y de la parcial. */
export function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

/** Spearman: Pearson sobre los rangos. */
export function spearman(xs: number[], ys: number[]): number {
  return pearson(rangos(xs), rangos(ys));
}

/**
 * Los residuos de x después de quitarle lo que explica z.
 *
 * Mínimos cuadrados: x ≈ a + b·z, y el residuo es lo que queda.
 */
export function residuos(xs: number[], zs: number[]): number[] {
  const n = xs.length;
  if (n < 3) return xs.slice();
  const mz = zs.reduce((a, b) => a + b, 0) / n;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  let szz = 0;
  let szx = 0;
  for (let i = 0; i < n; i++) {
    szz += (zs[i] - mz) * (zs[i] - mz);
    szx += (zs[i] - mz) * (xs[i] - mx);
  }
  if (szz === 0) return xs.slice();
  const b = szx / szz;
  const a = mx - b * mz;
  return xs.map((x, i) => x - (a + b * zs[i]));
}

/**
 * Correlación de x e y CONTROLANDO z.
 *
 * ES LA QUE IMPORTA. Dos líneas suben juntas en diciembre porque en
 * diciembre viene más gente: la correlación cruda mide eso. Esta quita
 * de las dos series lo que explica el volumen de visitas y correlaciona
 * lo que queda.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ SOBRE LOS RESIDUOS Y NO CON LA FÓRMULA DE LA PARCIAL
 *
 * El prompt permite las dos: «correlación parcial, o sobre los residuos
 * sin tendencia ni estacionalidad». La primera versión usaba la fórmula
 * clásica —(rxy − rxz·ryz) / √((1−rxz²)(1−ryz²))— y el verificador la
 * encontró inestable, con un caso sembrado donde se sabía la respuesta:
 *
 *   dos líneas construidas como «volumen × ruido propio», con ruidos
 *   medidos como independientes (r = 0,005), daban cruda 0,97 y
 *   «controlada» 0,66. La respuesta correcta es cerca de cero.
 *
 * El motivo es numérico, y es estructural de los rangos: la serie de
 * control —visitas por semana— tiene MUCHOS EMPATES (varias semanas con
 * el mismo número de visitas), mientras las series de dinero no tienen
 * ninguno. Eso deja rxz y ryz en torno a 0,96 sin poder llegar a 1, y
 * entonces el denominador √((1−0,92)(1−0,92)) ≈ 0,08 amplifica
 * cualquier diferencia del numerador. Con denominadores así, la fórmula
 * informa ruido con tres decimales.
 *
 * Los residuos no tienen ese problema: se le quita a cada serie la parte
 * que el volumen explica, y se correlaciona lo que sobra. Sin división
 * por un número chico, sin amplificación.
 * ---------------------------------------------------------------------
 */
export function correlacionParcial(xs: number[], ys: number[], zs: number[]): number {
  return spearman(residuos(xs, zs), residuos(ys, zs));
}

/**
 * Residuos quitando VARIOS controles, uno después del otro.
 *
 * Es ortogonalización secuencial: se quita el primer control, y al
 * residuo que queda se le quita el segundo. Con controles lineales da el
 * mismo resultado que una regresión múltiple, y se escribe en tres
 * líneas en vez de resolver un sistema.
 *
 * POR QUÉ HACEN FALTA DOS CONTROLES (13b, §6): el total de visitas de la
 * semana explica que dos líneas suban juntas porque vino más gente. No
 * explica que suban juntas porque es diciembre con la MISMA cantidad de
 * gente —el aguinaldo cambia qué compra cada uno, no cuántos vienen—.
 * El índice estacional del mes controla eso.
 */
export function residuosMultiples(xs: number[], controles: number[][]): number[] {
  let r = xs.slice();
  for (const z of controles) {
    if (z.length !== xs.length) continue;
    r = residuos(r, z);
  }
  return r;
}

/** Correlación de x e y controlando todo lo que venga en `controles`. */
export function correlacionParcialMultiple(
  xs: number[],
  ys: number[],
  controles: number[][]
): number {
  return spearman(residuosMultiples(xs, controles), residuosMultiples(ys, controles));
}

/**
 * p aproximado de una correlación, por la transformación t.
 *
 * APROXIMADO Y DICHO: con n semanas chico la aproximación normal no es
 * exacta, y acá se usa para ORDENAR y para corregir por comparaciones
 * múltiples, no para afirmar «p = 0,032». La pantalla no muestra el p:
 * muestra la fuerza en palabras.
 */
export function pDeCorrelacion(r: number, n: number): number {
  if (n < 4 || Math.abs(r) >= 1) return 0;
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  // Aproximación normal a la t con n−2 grados: alcanza para ordenar.
  const z = Math.abs(t);
  const p = 2 * (1 - normalAcumulada(z));
  return Math.min(1, Math.max(0, p));
}

function normalAcumulada(z: number): number {
  // Abramowitz-Stegun 26.2.17, error < 7.5e-8.
  const b = [0.319381530, -0.356563782, 1.781477937, -1.821255978, 1.330274429];
  const t = 1 / (1 + 0.2316419 * z);
  const poli = b.reduce((acc, c, i) => acc + c * Math.pow(t, i + 1), 0);
  return 1 - (Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI)) * poli;
}

/**
 * Corrección de Benjamini-Hochberg.
 *
 * POR QUÉ HACE FALTA: con 10 líneas hay 45 pares, y con 45 pruebas al
 * 5 % se esperan dos «significativos» por puro azar. Sin corregir, la
 * pantalla mostraría dos hallazgos inventados cada vez que se abre.
 *
 * Devuelve, para cada p de entrada, si pasa el umbral corregido.
 */
export function benjaminiHochberg(ps: number[], alfa = 0.05): boolean[] {
  const m = ps.length;
  if (m === 0) return [];
  const orden = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const pasa = new Array<boolean>(m).fill(false);
  let kMax = -1;
  for (let k = 0; k < m; k++) {
    if (orden[k].p <= ((k + 1) / m) * alfa) kMax = k;
  }
  for (let k = 0; k <= kMax; k++) pasa[orden[k].i] = true;
  return pasa;
}

export interface CeldaCorrelacion {
  a: string;
  b: string;
  /** Spearman crudo, sobre las series semanales. */
  cruda: number;
  /** Spearman controlando el total de visitas. ES LA QUE MANDA. */
  controlada: number;
  semanas: number;
  /** Si pasa el umbral corregido por comparaciones múltiples. */
  destacada: boolean;
  datosInsuficientes: { faltan: number; minimo: number } | null;
  lectura: string;
}

export interface MapaDeCorrelacion {
  lineas: string[];
  celdas: CeldaCorrelacion[];
  semanas: number;
  metodo: string;
  minimos: Awaited<ReturnType<typeof minimos>>;
}

/**
 * El mapa de correlación entre líneas, cruda y controlada.
 *
 * LA QUE SE DESTACA ES LA CONTROLADA, y solo si pasa Benjamini-Hochberg.
 * La cruda se muestra al lado para que se vea la diferencia: es lo que
 * enseña por qué no hay que mirar la cruda.
 */
export async function mapaDeCorrelacion(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<MapaDeCorrelacion> {
  const min = await minimos(db, tenantId);

  const r = await db.query<{ semana: string; linea: string; monto: string }>(
    `SELECT to_char(date_trunc('week', dia), 'IYYY-IW') AS semana,
            linea,
            sum(monto)::numeric(14,2)::text AS monto
       FROM analisis_uso_linea
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
      GROUP BY 1, 2
      ORDER BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  const semanas = [...new Set(r.rows.map((f) => f.semana))].sort();
  const lineas = [...new Set(r.rows.map((f) => f.linea))].sort();
  const serie = new Map<string, number[]>();
  for (const l of lineas) serie.set(l, semanas.map(() => 0));
  for (const f of r.rows) {
    const s = serie.get(f.linea)!;
    s[semanas.indexOf(f.semana)] = Number(f.monto);
  }

  // EL CONTROL: el total de visitas por semana —días con cargos, de
  // cualquier línea—. Es el volumen, que es lo que explica que dos
  // líneas suban juntas en diciembre.
  const vis = await db.query<{ semana: string; visitas: number }>(
    `SELECT to_char(date_trunc('week', dia), 'IYYY-IW') AS semana,
            count(DISTINCT (cliente_id, dia))::int AS visitas
       FROM analisis_uso_linea
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  const visitas = semanas.map(
    (s) => vis.rows.find((f) => f.semana === s)?.visitas ?? 0
  );

  // EL SEGUNDO CONTROL: el índice estacional del mes, del 13b.
  //
  // `semanas` viene como «IYYY-IW» —año y número de semana ISO— y el
  // índice es por mes, así que hace falta la fecha del lunes de cada
  // semana para saber de qué mes es. Se pide a la base y no se calcula
  // acá: el cálculo de la semana ISO ya lo hizo Postgres y repetirlo en
  // JavaScript es la clase de duplicación que termina difiriendo en el
  // cambio de año.
  const lunes = await db.query<{ semana: string; lunes: string }>(
    `SELECT to_char(date_trunc('week', dia), 'IYYY-IW') AS semana,
            min(date_trunc('week', dia))::date::text AS lunes
       FROM analisis_uso_linea
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  const porSemana = new Map(lunes.rows.map((f) => [f.semana, f.lunes]));
  const estacional = await controlEstacionalParaSemanas(
    db,
    tenantId,
    semanas.map((s) => porSemana.get(s) ?? `${s.slice(0, 4)}-01-01`)
  );

  // SIN ÍNDICES CONFIABLES NO SE AGREGA EL CONTROL. Una columna de unos
  // en la regresión no controla nada y, peor, haría decir en el método
  // que se controló por estacionalidad cuando no se controló.
  const controles = estacional === null ? [visitas] : [visitas, estacional];

  const metodo =
    `Correlación de Spearman entre las series SEMANALES de ingresos de cada par de líneas, ` +
    `sobre ${semanas.length} semana(s). La columna «controlada» se calcula sobre los RESIDUOS: ` +
    `a cada serie se le quita por mínimos cuadrados la parte que explica el total de visitas de ` +
    `la semana` +
    (estacional === null
      ? ` —el índice estacional del 13b no se usó como segundo control porque todavía no hay ` +
        `índices con confianza suficiente—`
      : ` y, después, la parte que explica el índice estacional del mes (del 13b)`) +
    `, y se correlaciona lo que queda. Dos líneas pueden subir juntas solo porque viene ` +
    `más gente, o solo porque es diciembre. Se destaca un par solo si su correlación controlada pasa el umbral ` +
    `de Benjamini-Hochberg al 5 %, que corrige por hacer muchas comparaciones a la vez ` +
    `(${(lineas.length * (lineas.length - 1)) / 2} pares).`;

  if (semanas.length < min.semanas) {
    return {
      lineas,
      semanas: semanas.length,
      metodo,
      minimos: min,
      celdas: lineas.flatMap((a, i) =>
        lineas.slice(i + 1).map((b) => ({
          a,
          b,
          cruda: 0,
          controlada: 0,
          semanas: semanas.length,
          destacada: false,
          datosInsuficientes: {
            faltan: min.semanas - semanas.length,
            minimo: min.semanas,
          },
          lectura:
            `Datos insuficientes: hay ${semanas.length} semana(s) con movimiento y hacen falta ` +
            `${min.semanas}. Con pocas semanas, dos series cualesquiera se parecen.`,
        }))
      ),
    };
  }

  const pares: Array<{ a: string; b: string; cruda: number; controlada: number; p: number }> = [];
  for (let i = 0; i < lineas.length; i++) {
    for (let j = i + 1; j < lineas.length; j++) {
      const xs = serie.get(lineas[i])!;
      const ys = serie.get(lineas[j])!;
      const cruda = spearman(xs, ys);
      const controlada = correlacionParcialMultiple(xs, ys, controles);
      pares.push({
        a: lineas[i],
        b: lineas[j],
        cruda,
        controlada,
        p: pDeCorrelacion(controlada, semanas.length),
      });
    }
  }

  const pasa = benjaminiHochberg(pares.map((x) => x.p));

  return {
    lineas,
    semanas: semanas.length,
    metodo,
    minimos: min,
    celdas: pares.map((x, k) => ({
      a: x.a,
      b: x.b,
      cruda: x.cruda,
      controlada: x.controlada,
      semanas: semanas.length,
      destacada: pasa[k],
      datosInsuficientes: null,
      lectura:
        `Sin control, las dos series se mueven juntas ${(x.cruda * 100).toFixed(0)} %. ` +
        `Controlando el volumen${estacional === null ? "" : " y la época del año"}, ` +
        `${(x.controlada * 100).toFixed(0)} %. ` +
        (pasa[k]
          ? "La relación se sostiene al controlar el volumen."
          : estacional === null
            ? "Al controlar el volumen, la relación no se sostiene: probablemente las dos dependían de que viniera más gente."
            : "Al controlar el volumen y la época, la relación no se sostiene: probablemente las dos dependían de que viniera más gente o de que fuera esa época del año."),
    })),
  };
}
