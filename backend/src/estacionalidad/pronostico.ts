import { PoolClient } from "pg";
import { Alcance, Periodo, serieMensual, serieSemanal } from "./serie";
import { mediana } from "./indices";

// ---------------------------------------------------------------------
// LA PROYECCIÓN — prompt 13b, §4.
//
// SIEMPRE CON RANGO, NUNCA UN NÚMERO SOLO. «Diciembre: entre ₡8,2 y
// ₡9,1 millones; lo más probable, ₡8,6». Las cinco columnas del rango
// son obligatorias en la tabla por eso: si alguna pudiera faltar, alguna
// pantalla mostraría el p50 solo y la dirección lo leería como un dato.
//
// ---------------------------------------------------------------------
// TRES MÉTODOS, Y LA ELECCIÓN SE MIDE
// ---------------------------------------------------------------------
//
// No se elige el método por gusto ni por el que «suele andar mejor»: se
// prueban los tres contra el pasado de ESTA clínica y gana el de menor
// error. Es lo que el prompt llama validación hacia atrás con origen
// móvil, y es lo que hace la diferencia entre una proyección y un
// número con tres decimales.
//
//   · ESTACIONAL INGENUO — «lo mismo que el año pasado en este mes».
//     Parece poco y es el que gana cuando la clínica es estable: no
//     tiene parámetros que ajustar mal.
//   · HOLT-WINTERS, aditivo y multiplicativo. El multiplicativo supone
//     que la estación escala con el nivel —si la clínica duplica su
//     tamaño, diciembre duplica su pico—, que es el caso normal en
//     ventas. El aditivo supone un pico de monto fijo.
//   · DESCOMPOSICIÓN MÁS TENDENCIA — se extrapola la tendencia
//     desestacionalizada en línea recta y se le vuelve a aplicar el
//     índice del mes.
//
// LOS PARÁMETROS DE HOLT-WINTERS SE BUSCAN EN UNA REJILLA, no se fijan.
// Fijar alfa en 0,3 porque «es lo usual» es exactamente el tipo de
// decisión que después nadie puede justificar. La rejilla es gruesa
// (de 0,1 en 0,1) a propósito: con series de 24 a 96 meses, afinar más
// es ajustarse al ruido.
//
// ---------------------------------------------------------------------
// DE DÓNDE SALE EL RANGO
// ---------------------------------------------------------------------
//
// De los ERRORES REALES de la validación hacia atrás, no de una fórmula
// que supone normalidad. Se toman los errores relativos que el método
// cometió al proyectar a ese mismo horizonte y se usan sus cuantiles.
//
// POR QUÉ ASÍ: la venta de una clínica chica no es normal ni simétrica
// —un mes malo puede caer 40 % y uno bueno rara vez sube 40 %—, y un
// intervalo simétrico de ±2 desviaciones da un piso negativo. Con los
// errores observados, el rango hereda la asimetría real.
//
// El piso es cero: una proyección de venta negativa no existe.
// ---------------------------------------------------------------------

export type Metodo =
  | "estacional_ingenuo"
  | "holt_winters_mult"
  | "holt_winters_adit"
  | "descomposicion";

/** La versión del cálculo. Sube cuando cambia algo que mueve el número. */
export const VERSION_PRONOSTICO = 1;

const ESTACION_MES = 12;

// ---------------------------------------------------------------------
// LOS MÉTODOS
// ---------------------------------------------------------------------

/**
 * Cada método recibe la historia y cuántos pasos proyectar, y devuelve
 * los valores. `null` cuando no puede: no se devuelve cero ni el último
 * valor, porque las dos cosas serían un pronóstico inventado.
 */
type Proyector = (historia: number[], pasos: number, estacion: number) => number[] | null;

const estacionalIngenuo: Proyector = (h, pasos, estacion) => {
  if (h.length < estacion) return null;
  // Lo mismo que hace una estación. Para el paso 13 vuelve a usar el
  // mes 1 ya proyectado, que es exactamente «lo mismo que el año
  // pasado» dos años después.
  const serie = [...h];
  const out: number[] = [];
  for (let i = 0; i < pasos; i++) {
    const v = serie[serie.length - estacion];
    out.push(v);
    serie.push(v);
  }
  return out;
};

function holtWinters(
  h: number[],
  pasos: number,
  estacion: number,
  modo: "aditivo" | "multiplicativo",
  alfa: number,
  beta: number,
  gamma: number
): number[] | null {
  // Hacen falta DOS estaciones completas: una para inicializar los
  // índices y otra para tener algo que ajustar. Con una sola, los
  // índices iniciales son la serie y el método no aprende nada.
  if (h.length < estacion * 2) return null;

  // El multiplicativo divide por el índice, así que un cero lo revienta.
  // No se "arregla" sumando uno: si la clínica tuvo meses en cero, el
  // multiplicativo no aplica y el aditivo sí.
  if (modo === "multiplicativo" && h.some((v) => v <= 0)) return null;

  // Inicialización clásica: nivel = promedio de la primera estación,
  // pendiente = diferencia promedio entre las dos primeras estaciones.
  const prom1 = h.slice(0, estacion).reduce((a, b) => a + b, 0) / estacion;
  const prom2 = h.slice(estacion, estacion * 2).reduce((a, b) => a + b, 0) / estacion;
  let nivel = prom1;
  let pendiente = (prom2 - prom1) / estacion;

  const indices: number[] = [];
  for (let i = 0; i < estacion; i++) {
    indices.push(modo === "multiplicativo" ? (prom1 > 0 ? h[i] / prom1 : 1) : h[i] - prom1);
  }

  for (let t = 0; t < h.length; t++) {
    const idx = indices[t % estacion];
    const nivelAnterior = nivel;
    if (modo === "multiplicativo") {
      if (idx === 0) return null;
      nivel = alfa * (h[t] / idx) + (1 - alfa) * (nivelAnterior + pendiente);
      pendiente = beta * (nivel - nivelAnterior) + (1 - beta) * pendiente;
      if (nivel === 0) return null;
      indices[t % estacion] = gamma * (h[t] / nivel) + (1 - gamma) * idx;
    } else {
      nivel = alfa * (h[t] - idx) + (1 - alfa) * (nivelAnterior + pendiente);
      pendiente = beta * (nivel - nivelAnterior) + (1 - beta) * pendiente;
      indices[t % estacion] = gamma * (h[t] - nivel) + (1 - gamma) * idx;
    }
    if (!Number.isFinite(nivel) || !Number.isFinite(pendiente)) return null;
  }

  const out: number[] = [];
  for (let k = 1; k <= pasos; k++) {
    const idx = indices[(h.length + k - 1) % estacion];
    const v =
      modo === "multiplicativo"
        ? (nivel + k * pendiente) * idx
        : nivel + k * pendiente + idx;
    if (!Number.isFinite(v)) return null;
    out.push(Math.max(0, v));
  }
  return out;
}

/**
 * Holt-Winters con búsqueda de parámetros en rejilla.
 *
 * El criterio de la búsqueda es el error DENTRO de la historia (un paso
 * adelante, sobre la última estación), no el del backtesting: si se
 * eligieran los parámetros con el mismo backtesting que después compara
 * los métodos, el método quedaría ajustado a la prueba que tiene que
 * pasar. Es el error clásico de elegir dos veces con el mismo dato.
 */
function holtWintersBuscando(
  modo: "aditivo" | "multiplicativo"
): Proyector {
  return (h, pasos, estacion) => {
    if (h.length < estacion * 2 + 3) return null;
    const corte = h.length - estacion;
    const entrenamiento = h.slice(0, corte);
    const validacion = h.slice(corte);

    let mejor: { error: number; params: [number, number, number] } | null = null;
    for (let a = 1; a <= 9; a++) {
      for (let b = 0; b <= 4; b++) {
        for (let g = 1; g <= 9; g += 2) {
          const alfa = a / 10;
          const beta = b / 10;
          const gamma = g / 10;
          const pred = holtWinters(entrenamiento, estacion, estacion, modo, alfa, beta, gamma);
          if (pred === null) continue;
          let err = 0;
          let suma = 0;
          for (let i = 0; i < validacion.length; i++) {
            err += Math.abs(validacion[i] - pred[i]);
            suma += Math.abs(validacion[i]);
          }
          const wape = suma > 0 ? err / suma : Number.POSITIVE_INFINITY;
          if (mejor === null || wape < mejor.error) {
            mejor = { error: wape, params: [alfa, beta, gamma] };
          }
        }
      }
    }
    if (mejor === null) return null;
    return holtWinters(h, pasos, estacion, modo, ...mejor.params);
  };
}

/**
 * Descomposición más tendencia: se quita la estación, se extrapola una
 * recta por mínimos cuadrados y se vuelve a poner la estación.
 *
 * LA RECTA SE AJUSTA SOLO SOBRE LAS ÚLTIMAS DOS ESTACIONES y no sobre
 * toda la historia: con ocho años, una recta sobre el total ignora que
 * la clínica dejó de crecer hace dos. El costo es que reacciona más a lo
 * reciente, que es lo que se quiere en un pronóstico a doce meses.
 */
const descomposicionMasTendencia: Proyector = (h, pasos, estacion) => {
  if (h.length < estacion * 2) return null;

  // Índices estacionales por el mismo criterio que `indices.ts`: razón
  // al promedio móvil, mediana por posición, normalizados a 1.
  const idx: number[] = [];
  for (let m = 0; m < estacion; m++) {
    const razones: number[] = [];
    for (let i = m; i < h.length; i += estacion) {
      const desde = Math.max(0, i - Math.floor(estacion / 2));
      const hasta = Math.min(h.length, i + Math.floor(estacion / 2) + 1);
      const vent = h.slice(desde, hasta);
      const prom = vent.reduce((a, b) => a + b, 0) / vent.length;
      if (prom > 0) razones.push(h[i] / prom);
    }
    idx.push(razones.length > 0 ? mediana(razones) : 1);
  }
  const sumaIdx = idx.reduce((a, b) => a + b, 0);
  if (sumaIdx <= 0) return null;
  const norm = idx.map((v) => (v * estacion) / sumaIdx);

  const des = h.map((v, i) => (norm[i % estacion] > 0 ? v / norm[i % estacion] : v));
  const ventana = des.slice(-estacion * 2);
  const n = ventana.length;
  const mx = (n - 1) / 2;
  const my = ventana.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (ventana[i] - my);
    den += (i - mx) ** 2;
  }
  const pendiente = den > 0 ? num / den : 0;
  const base = my + pendiente * (n - 1 - mx);

  const out: number[] = [];
  for (let k = 1; k <= pasos; k++) {
    const t = base + pendiente * k;
    out.push(Math.max(0, t * norm[(h.length + k - 1) % estacion]));
  }
  return out;
};

const METODOS: Array<{ clave: Metodo; nombre: string; proyector: Proyector }> = [
  { clave: "estacional_ingenuo", nombre: "Estacional ingenuo", proyector: estacionalIngenuo },
  {
    clave: "holt_winters_mult",
    nombre: "Holt-Winters multiplicativo",
    proyector: holtWintersBuscando("multiplicativo"),
  },
  {
    clave: "holt_winters_adit",
    nombre: "Holt-Winters aditivo",
    proyector: holtWintersBuscando("aditivo"),
  },
  {
    clave: "descomposicion",
    nombre: "Descomposición más tendencia",
    proyector: descomposicionMasTendencia,
  },
];

export const NOMBRE_METODO: Record<Metodo, string> = {
  estacional_ingenuo: "Estacional ingenuo",
  holt_winters_mult: "Holt-Winters multiplicativo",
  holt_winters_adit: "Holt-Winters aditivo",
  descomposicion: "Descomposición más tendencia",
};

// ---------------------------------------------------------------------
// VALIDACIÓN HACIA ATRÁS CON ORIGEN MÓVIL
// ---------------------------------------------------------------------

export interface ResultadoBacktest {
  metodo: Metodo;
  origenes: number;
  wape: number;
  mape: number | null;
  cobertura80: number | null;
  /** Los errores relativos observados, para armar el rango después. */
  erroresRelativos: number[];
}

/**
 * Prueba un método moviendo el origen mes a mes.
 *
 * CÓMO: se corta la historia en un punto, se proyecta `horizonte` pasos
 * y se compara contra lo que realmente pasó. Después se corre el corte
 * un mes y se repite. El método nunca ve el futuro de su propio corte,
 * que es la única forma de que el error medido signifique algo.
 *
 * WAPE Y NO MAPE COMO CRITERIO PRINCIPAL: el MAPE divide por el valor
 * real de cada mes, así que un mes flojo de ₡50 000 con un error de
 * ₡25 000 aporta un 50 % y pesa lo mismo que un error de ₡4 millones en
 * diciembre. El WAPE divide la suma de errores por la suma de ventas, y
 * así cada colón pesa igual. El MAPE se calcula igual y se muestra,
 * porque es el que la gente conoce.
 */
export function backtest(
  historia: number[],
  horizonte: number,
  estacion: number,
  minimoEntrenamiento: number
): ResultadoBacktest[] {
  const out: ResultadoBacktest[] = [];

  for (const m of METODOS) {
    let errorAbs = 0;
    let sumaReal = 0;
    const porcentuales: number[] = [];
    const relativos: number[] = [];
    let origenes = 0;

    for (let corte = minimoEntrenamiento; corte + horizonte <= historia.length; corte++) {
      const entrenamiento = historia.slice(0, corte);
      const real = historia.slice(corte, corte + horizonte);
      const pred = m.proyector(entrenamiento, horizonte, estacion);
      if (pred === null) continue;
      origenes++;
      for (let i = 0; i < horizonte; i++) {
        errorAbs += Math.abs(real[i] - pred[i]);
        sumaReal += Math.abs(real[i]);
        if (real[i] > 0) porcentuales.push(Math.abs(real[i] - pred[i]) / real[i]);
        // El error RELATIVO A LA PREDICCIÓN y con signo: es lo que se
        // usa para el rango. Con signo, porque la asimetría importa.
        if (pred[i] > 0) relativos.push((real[i] - pred[i]) / pred[i]);
      }
    }

    if (origenes === 0) continue;
    const wape = sumaReal > 0 ? errorAbs / sumaReal : Number.POSITIVE_INFINITY;
    out.push({
      metodo: m.clave,
      origenes,
      wape: Math.round(wape * 10000) / 10000,
      mape:
        porcentuales.length > 0
          ? Math.round((porcentuales.reduce((a, b) => a + b, 0) / porcentuales.length) * 10000) /
            10000
          : null,
      cobertura80: cobertura(relativos),
      erroresRelativos: relativos,
    });
  }

  return out.sort((a, b) => a.wape - b.wape);
}

/**
 * Qué proporción de los errores cae dentro del intervalo del 80 % que
 * esos mismos errores definen.
 *
 * ES CASI UNA TAUTOLOGÍA Y SIRVE IGUAL: si los errores fueran pocos o
 * muy concentrados, el cuantil empírico daría una cobertura lejos de
 * 0,8, y eso avisa de que el rango no es confiable. Un 0,8 clavado con
 * 200 errores dice otra cosa que un 0,8 con 6.
 */
function cobertura(relativos: number[]): number | null {
  if (relativos.length < 10) return null;
  const bajo = cuantil(relativos, 0.1);
  const alto = cuantil(relativos, 0.9);
  const dentro = relativos.filter((e) => e >= bajo && e <= alto).length;
  return Math.round((dentro / relativos.length) * 10000) / 10000;
}

export function cuantil(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const i = Math.floor(pos);
  const resto = pos - i;
  return i + 1 < s.length ? s[i] * (1 - resto) + s[i + 1] * resto : s[i];
}

// ---------------------------------------------------------------------
// EL PRONÓSTICO COMPLETO
// ---------------------------------------------------------------------

export interface PuntoPronostico {
  periodo: string;
  p50: number;
  p10: number;
  p90: number;
  p025: number;
  p975: number;
}

export interface Pronostico {
  alcance: Alcance;
  clave: string;
  paso: "mes" | "semana";
  metodo: Metodo;
  nombreMetodo: string;
  wape: number | null;
  mape: number | null;
  cobertura80: number | null;
  origenes: number;
  candidatos: ResultadoBacktest[];
  puntos: PuntoPronostico[];
  /** Los supuestos manuales que se aplicaron, para mostrarlos. */
  supuestos: Array<{ id: string; motivo: string; factor: number; desde: string; hasta: string | null }>;
  mesesDeHistoria: number;
  datosInsuficientes: { hay: number; minimo: number } | null;
  lectura: string;
}

/**
 * Calcula el pronóstico de una serie.
 *
 * SIN HISTORIA SUFICIENTE DEVUELVE `datosInsuficientes` Y NINGÚN PUNTO.
 * No devuelve una proyección «con poca confianza»: una proyección
 * estacional sobre 14 meses no tiene de dónde sacar el patrón de
 * diciembre, y marcarla como floja no evita que alguien compre con ella.
 */
export async function calcularPronostico(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo,
  opciones: {
    paso: "mes" | "semana";
    pasos: number;
    minMeses: number;
    excluidos?: Set<string>;
  }
): Promise<Pronostico> {
  const { paso, pasos, minMeses } = opciones;
  const estacion = paso === "mes" ? ESTACION_MES : 52;

  const serie =
    paso === "mes"
      ? (await serieMensual(db, tenantId, alcance, clave, p)).map((x) => ({
          periodo: x.mes,
          monto: x.monto,
        }))
      : (await serieSemanal(db, tenantId, alcance, clave, p)).map((x) => ({
          periodo: x.semana,
          monto: x.monto,
        }));

  // LOS MESES EXCLUIDOS NO SE BORRAN DE LA SERIE: se interpolan.
  //
  // Borrarlos correría el calendario —marzo pasaría a ocupar el lugar de
  // febrero— y eso destruye la estacionalidad, que es exactamente lo que
  // se está midiendo. Interpolar mantiene la posición y quita el valor
  // raro, que es lo que se quería.
  const excl = opciones.excluidos ?? new Set<string>();
  const valores = serie.map((s) => s.monto);
  if (paso === "mes") {
    for (let i = 0; i < serie.length; i++) {
      if (!excl.has(serie[i].periodo)) continue;
      const antes = valores[i - 1];
      const despues = valores[i + 1];
      valores[i] =
        antes !== undefined && despues !== undefined
          ? (antes + despues) / 2
          : (antes ?? despues ?? valores[i]);
    }
  }

  const conVenta = valores.filter((v) => v > 0).length;
  const minimo = paso === "mes" ? minMeses : Math.max(8, Math.round((minMeses / 12) * 52));

  if (conVenta < minimo) {
    return {
      alcance,
      clave,
      paso,
      metodo: "estacional_ingenuo",
      nombreMetodo: NOMBRE_METODO.estacional_ingenuo,
      wape: null,
      mape: null,
      cobertura80: null,
      origenes: 0,
      candidatos: [],
      puntos: [],
      supuestos: [],
      mesesDeHistoria: conVenta,
      datosInsuficientes: { hay: conVenta, minimo },
      lectura:
        `Historia insuficiente: hay ${conVenta} ${paso === "mes" ? "mes(es)" : "semana(s)"} ` +
        `con ventas y se necesitan ${minimo}. Sin eso no hay patrón estacional que proyectar, ` +
        `y una proyección sin patrón es el promedio disfrazado de pronóstico.`,
    };
  }

  // El horizonte del backtesting es el mismo que se va a proyectar: el
  // error de proyectar un mes no dice nada sobre el error de proyectar
  // doce, y medir uno para prometer el otro es la trampa habitual.
  const horizonte = Math.min(pasos, Math.max(1, Math.floor(valores.length / 4)));
  const minEntrenamiento = Math.max(estacion * 2, minimo - horizonte);
  const candidatos = backtest(valores, horizonte, estacion, minEntrenamiento);

  if (candidatos.length === 0) {
    return {
      alcance,
      clave,
      paso,
      metodo: "estacional_ingenuo",
      nombreMetodo: NOMBRE_METODO.estacional_ingenuo,
      wape: null,
      mape: null,
      cobertura80: null,
      origenes: 0,
      candidatos: [],
      puntos: [],
      supuestos: [],
      mesesDeHistoria: conVenta,
      datosInsuficientes: { hay: conVenta, minimo: minEntrenamiento + horizonte },
      lectura:
        "Hay historia, pero no alcanza para validar ningún método contra el pasado: harían " +
        `falta al menos ${minEntrenamiento + horizonte} períodos. Proyectar sin esa validación ` +
        "daría un número sin forma de saber cuánto creerle.",
    };
  }

  const ganador = candidatos[0];
  const metodo = METODOS.find((m) => m.clave === ganador.metodo);
  const pred = metodo ? metodo.proyector(valores, pasos, estacion) : null;
  if (pred === null || !metodo) {
    // Pasó la validación y ahora no puede proyectar: no se cambia de
    // método en silencio. Decirlo es la única salida honesta.
    return {
      alcance,
      clave,
      paso,
      metodo: ganador.metodo,
      nombreMetodo: NOMBRE_METODO[ganador.metodo],
      wape: ganador.wape,
      mape: ganador.mape,
      cobertura80: ganador.cobertura80,
      origenes: ganador.origenes,
      candidatos,
      puntos: [],
      supuestos: [],
      mesesDeHistoria: conVenta,
      datosInsuficientes: null,
      lectura:
        "El método que mejor validó no pudo proyectar sobre la serie completa. Es un caso " +
        "raro —suele ser una serie con ceros— y se informa en vez de cambiar de método sin avisar.",
    };
  }

  const supuestos = await supuestosActivos(db, tenantId, alcance, clave);
  const puntos: PuntoPronostico[] = [];
  const ultimo = serie[serie.length - 1].periodo;

  for (let k = 0; k < pasos; k++) {
    const periodo = siguientePeriodo(ultimo, k + 1, paso);
    const factor = factorDeSupuestos(supuestos, periodo);
    const base = pred[k] * factor;
    // El rango se arma con los cuantiles de los errores observados,
    // aplicados como multiplicador sobre el punto. Nunca por debajo de
    // cero: una venta negativa no existe.
    const e = ganador.erroresRelativos;
    puntos.push({
      periodo,
      p50: redondear(base),
      p10: redondear(Math.max(0, base * (1 + cuantil(e, 0.1)))),
      p90: redondear(Math.max(0, base * (1 + cuantil(e, 0.9)))),
      p025: redondear(Math.max(0, base * (1 + cuantil(e, 0.025)))),
      p975: redondear(Math.max(0, base * (1 + cuantil(e, 0.975)))),
    });
  }

  const primero = puntos[0];
  return {
    alcance,
    clave,
    paso,
    metodo: ganador.metodo,
    nombreMetodo: NOMBRE_METODO[ganador.metodo],
    wape: ganador.wape,
    mape: ganador.mape,
    cobertura80: ganador.cobertura80,
    origenes: ganador.origenes,
    candidatos,
    puntos,
    supuestos,
    mesesDeHistoria: conVenta,
    datosInsuficientes: null,
    lectura:
      `Se eligió ${NOMBRE_METODO[ganador.metodo]} porque fue el de menor error al proyectar ` +
      `contra el pasado de esta clínica: ${(ganador.wape * 100).toFixed(1)} % de error promedio ` +
      `sobre ${ganador.origenes} prueba(s)` +
      (candidatos.length > 1
        ? `, contra ${(candidatos[1].wape * 100).toFixed(1)} % del siguiente ` +
          `(${NOMBRE_METODO[candidatos[1].metodo]}).`
        : ".") +
      (primero
        ? ` Para ${primero.periodo}: lo más probable ${moneda(primero.p50)}, y entre ` +
          `${moneda(primero.p10)} y ${moneda(primero.p90)} en 8 de cada 10 escenarios.`
        : "") +
      (supuestos.length > 0
        ? ` Incluye ${supuestos.length} supuesto(s) manual(es): ${supuestos
            .map((s) => s.motivo)
            .join("; ")}.`
        : ""),
  };
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}

/** El período `k` pasos después del último, como fecha ISO. */
export function siguientePeriodo(ultimo: string, k: number, paso: "mes" | "semana"): string {
  const d = new Date(`${ultimo}T00:00:00Z`);
  if (paso === "semana") {
    return new Date(d.getTime() + k * 7 * 86400000).toISOString().slice(0, 10);
  }
  // Día 1 para que no haya corrimiento: sumar un mes al 31 de enero
  // daría el 3 de marzo.
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------
// SUPUESTOS MANUALES (§4)
// ---------------------------------------------------------------------

export async function supuestosActivos(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string
): Promise<Array<{ id: string; motivo: string; factor: number; desde: string; hasta: string | null }>> {
  const r = await db.query<{
    id: string;
    motivo: string;
    factor: string;
    desde: string;
    hasta: string | null;
  }>(
    // Los supuestos del TOTAL se aplican a todas las series: «subimos
    // precios 5 %» no es de una línea. Los de una línea, solo a ella.
    `SELECT id, motivo, factor::text, desde::text, hasta::text
       FROM est_supuestos
      WHERE tenant_id = $1 AND activo
        AND (alcance = 'total' OR (alcance = $2 AND alcance_clave = $3))
      ORDER BY desde`,
    [tenantId, alcance, clave]
  );
  return r.rows.map((f) => ({
    id: f.id,
    motivo: f.motivo,
    factor: Number(f.factor),
    desde: f.desde,
    hasta: f.hasta,
  }));
}

function factorDeSupuestos(
  supuestos: Array<{ factor: number; desde: string; hasta: string | null }>,
  periodo: string
): number {
  return supuestos
    .filter((s) => periodo >= s.desde && (s.hasta === null || periodo <= s.hasta))
    .reduce((a, s) => a * s.factor, 1);
}

export async function guardarSupuesto(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    alcance: Alcance;
    clave: string;
    desde: string;
    hasta?: string | null;
    factor: number;
    motivo: string;
  }
): Promise<string> {
  const motivo = datos.motivo.trim();
  if (motivo.length < 5) {
    // EL MOTIVO ES OBLIGATORIO Y NO ES BUROCRACIA: un factor de 1,15 sin
    // motivo es indistinguible de un error de tipeo seis meses después,
    // y mientras tanto la clínica compra con él.
    throw new Error(
      "Escriba el motivo del supuesto: qué va a cambiar y desde cuándo. Un ajuste sin motivo " +
        "no se puede revisar después."
    );
  }
  if (!(datos.factor > 0)) {
    throw new Error("El factor tiene que ser mayor que cero. Para «la mitad», use 0,5.");
  }
  const r = await db.query<{ id: string }>(
    `INSERT INTO est_supuestos
       (tenant_id, alcance, alcance_clave, desde, hasta, factor, motivo, creado_por)
     VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8)
     RETURNING id`,
    [
      tenantId,
      datos.alcance,
      datos.clave,
      datos.desde,
      datos.hasta ?? null,
      datos.factor,
      motivo,
      personaId,
    ]
  );
  return r.rows[0].id;
}

export async function quitarSupuesto(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<void> {
  // Se desactiva, no se borra: el pronóstico que la dirección leyó el
  // mes pasado se armó con él, y borrarlo dejaría ese número sin
  // explicación.
  const r = await db.query(
    `UPDATE est_supuestos SET activo = false WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  if (r.rowCount === 0) throw new Error("Ese supuesto no existe en esta clínica.");
}

// ---------------------------------------------------------------------
// GUARDAR Y LEER
// ---------------------------------------------------------------------

export async function guardarPronostico(
  db: PoolClient,
  tenantId: string,
  pr: Pronostico
): Promise<void> {
  await db.query(
    `DELETE FROM est_pronosticos
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3 AND paso = $4`,
    [tenantId, pr.alcance, pr.clave, pr.paso]
  );
  for (const pt of pr.puntos) {
    await db.query(
      `INSERT INTO est_pronosticos
         (tenant_id, alcance, alcance_clave, paso, periodo, p50, p10, p90, p025, p975,
          metodo, error_wape, version)
       VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        tenantId,
        pr.alcance,
        pr.clave,
        pr.paso,
        pt.periodo,
        pt.p50,
        pt.p10,
        pt.p90,
        pt.p025,
        pt.p975,
        pr.metodo,
        pr.wape,
        VERSION_PRONOSTICO,
      ]
    );
  }

  await db.query(
    `DELETE FROM est_backtest WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3`,
    [tenantId, pr.alcance, pr.clave]
  );
  for (const c of pr.candidatos) {
    await db.query(
      `INSERT INTO est_backtest
         (tenant_id, alcance, alcance_clave, metodo, origenes, wape, mape, cobertura80, elegido)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (tenant_id, alcance, alcance_clave, metodo) DO UPDATE
         SET origenes = $5, wape = $6, mape = $7, cobertura80 = $8, elegido = $9,
             calculado_en = now()`,
      [
        tenantId,
        pr.alcance,
        pr.clave,
        c.metodo,
        c.origenes,
        c.wape,
        c.mape,
        c.cobertura80,
        c.metodo === pr.metodo,
      ]
    );
  }
}

/**
 * Anota lo que realmente pasó en los períodos ya vencidos.
 *
 * ES LO QUE PERMITE DECIR «en los últimos 6 meses la proyección acertó
 * con un error promedio del 7 %», que es distinto del error de la
 * validación: la validación mide el método, esto mide el pronóstico que
 * la dirección realmente leyó.
 *
 * Solo escribe donde `real_monto` está vacío: un pronóstico ya cerrado
 * no se vuelve a juzgar con la serie recalculada de hoy.
 */
export async function anotarReales(
  db: PoolClient,
  tenantId: string
): Promise<number> {
  const r = await db.query(
    `UPDATE est_pronosticos p
        SET real_monto = v.monto, real_en = now()
       FROM (
         SELECT date_trunc('month', dia)::date AS mes,
                sum(monto)::numeric(14,2) AS monto
           FROM vta_serie_dia WHERE tenant_id = $1
          GROUP BY 1
       ) v
      WHERE p.tenant_id = $1
        AND p.paso = 'mes'
        AND p.alcance = 'total'
        AND p.real_monto IS NULL
        AND p.periodo = v.mes
        -- Solo meses CERRADOS: anotar el mes en curso compararía doce
        -- meses proyectados contra nueve días vendidos.
        AND p.periodo < date_trunc('month', now())`,
    [tenantId]
  );
  return r.rowCount ?? 0;
}

export interface ErrorReal {
  periodos: number;
  wape: number | null;
  lectura: string;
}

/** El error REAL de los últimos períodos ya ocurridos. */
export async function errorReal(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  cuantos = 6
): Promise<ErrorReal> {
  const r = await db.query<{ p50: string; real: string }>(
    `SELECT p50::text, real_monto::text AS real
       FROM est_pronosticos
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3
        AND paso = 'mes' AND real_monto IS NOT NULL
      ORDER BY periodo DESC LIMIT $4`,
    [tenantId, alcance, clave, cuantos]
  );
  if (r.rows.length === 0) {
    return {
      periodos: 0,
      wape: null,
      lectura:
        "Todavía no hay meses proyectados que ya hayan pasado, así que no se puede decir " +
        "cuánto acertó. El primer número de estos va a aparecer el mes que viene.",
    };
  }
  let err = 0;
  let suma = 0;
  for (const f of r.rows) {
    err += Math.abs(Number(f.real) - Number(f.p50));
    suma += Math.abs(Number(f.real));
  }
  const wape = suma > 0 ? err / suma : null;
  return {
    periodos: r.rows.length,
    wape: wape === null ? null : Math.round(wape * 10000) / 10000,
    lectura:
      wape === null
        ? `Hay ${r.rows.length} mes(es) ya ocurrido(s), pero sin ventas contra las que comparar.`
        : `En los últimos ${r.rows.length} mes(es) ya ocurridos, la proyección se equivocó en ` +
          `promedio un ${(wape * 100).toFixed(1)} %.`,
  };
}

export async function pronosticoGuardado(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  paso: "mes" | "semana"
): Promise<{
  puntos: Array<PuntoPronostico & { real: number | null }>;
  metodo: string | null;
  wape: number | null;
  calculadoEn: string | null;
}> {
  const r = await db.query<{
    periodo: string;
    p50: string;
    p10: string;
    p90: string;
    p025: string;
    p975: string;
    metodo: string;
    error_wape: string | null;
    real_monto: string | null;
    calculado_en: Date;
  }>(
    `SELECT periodo::text, p50::text, p10::text, p90::text, p025::text, p975::text,
            metodo, error_wape::text, real_monto::text, calculado_en
       FROM est_pronosticos
      WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3 AND paso = $4
      ORDER BY periodo`,
    [tenantId, alcance, clave, paso]
  );
  return {
    puntos: r.rows.map((f) => ({
      periodo: f.periodo,
      p50: Number(f.p50),
      p10: Number(f.p10),
      p90: Number(f.p90),
      p025: Number(f.p025),
      p975: Number(f.p975),
      real: f.real_monto === null ? null : Number(f.real_monto),
    })),
    metodo: r.rows.length > 0 ? r.rows[0].metodo : null,
    wape: r.rows.length > 0 && r.rows[0].error_wape !== null ? Number(r.rows[0].error_wape) : null,
    calculadoEn: r.rows.length > 0 ? r.rows[0].calculado_en.toISOString() : null,
  };
}
