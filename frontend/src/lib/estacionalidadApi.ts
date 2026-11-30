import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente de ventas, estacionalidad y proyección — prompt 13b.
//
// LOS TIPOS DICEN LO QUE PUEDE FALTAR, igual que en el 13: un índice sin
// historia suficiente no llega como cero ni como 1, llega como una lista
// vacía con su `datosInsuficientes`. Y un punto de pronóstico trae los
// cinco cuantiles o no es un punto de pronóstico — si `p10` pudiera ser
// opcional, alguna pantalla mostraría el `p50` solo.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

export type Alcance = "total" | "linea" | "categoria" | "producto";
export type Confianza = "baja" | "media" | "alta";

export interface EstadoSerie {
  calculadoEn: string | null;
  primerDia: string | null;
  ultimoDia: string | null;
  meses: number;
  cargos: number;
  monto: number;
  ingresos12: number | null;
  diferencia12: number | null;
  lecturaDiferencia: string;
}

export interface Minimos {
  meses: number;
  semanasDia: number;
  montoProducto: number;
  desvioAtipico: number;
  origen: "politica" | "omision";
}

export interface RespuestaEstado {
  estado: EstadoSerie | null;
  minimos: Minimos;
  alcanza: { indicesMensuales: boolean; faltanMeses: number };
}

export interface FilaResumen {
  clave: string;
  etiqueta: string;
  monto: number;
  unidades: number;
  cargos: number;
  costo: number;
  /** `null` cuando hay cargos sin costo cargado: el margen es desconocido. */
  margen: number | null;
  sinCosto: number;
  anterior: number;
  variacion: number | null;
}

export interface RespuestaResumen {
  periodo: { desde: string; hasta: string };
  comparacion: { desde: string; hasta: string };
  eje: string;
  filas: FilaResumen[];
  totales: { monto: number; cargos: number };
  descomposicion: {
    cambio: number;
    porTransacciones: number;
    porTicket: number;
    residuo: number;
    palanca: "transacciones" | "ticket" | "ninguna";
    lectura: string;
  };
  crecimientos: FilaResumen[];
  caidas: FilaResumen[];
  reconciliacion: { serie: number; ingresos12: number; diferencia: number; lectura: string };
}

export interface Indice {
  periodicidad: "mes" | "quincena" | "dia_semana" | "hora" | "evento";
  periodo: string;
  indice: number;
  n: number;
  variacion: number | null;
  confianza: Confianza;
}

export interface RespuestaIndices {
  alcance: Alcance;
  clave: string;
  mes: Indice[];
  quincena: Indice[];
  diaSemana: Indice[];
  evento: Indice[];
  calculadoEn: string | null;
  minimos: Minimos;
  datosInsuficientes: { meses: number; minimo: number; lectura: string } | null;
}

export interface FranjaCapacidad {
  dow: number;
  dia: string;
  hora: number;
  demanda: number;
  abierta: boolean;
  clase: "saturada" | "ociosa" | "normal" | "cerrada";
  lectura: string;
}

export interface RespuestaMapa {
  periodo: { desde: string; hasta: string };
  celdas: Array<{ dow: number; hora: number; monto: number; cargos: number; dias: number }>;
  horaDesde: number;
  horaHasta: number;
  capacidad: { franjas: FranjaCapacidad[]; horarioConfigurado: boolean; lectura: string };
}

export interface TendenciaLinea {
  linea: string;
  pendienteAnual: number | null;
  pendienteRelativa: number | null;
  nivelActual: number;
  meses: number;
  significativa: boolean;
  lectura: string;
}

export interface RespuestaTendencia {
  alcance: Alcance;
  clave: string;
  periodo: { desde: string; hasta: string };
  serie: Array<{ mes: string; observado: number; desestacionalizado: number | null }>;
  quiebres: Array<{
    alcance: string;
    clave: string;
    clase: string;
    mes: string;
    magnitud: number;
    lectura: string;
  }>;
  porLinea: TendenciaLinea[];
  atipicos: Array<{ mes: string; desvio: number; motivo: string; excluido: boolean }>;
}

export interface PuntoPronostico {
  periodo: string;
  p50: number;
  p10: number;
  p90: number;
  p025: number;
  p975: number;
  real: number | null;
}

export interface RespuestaPronostico {
  alcance: Alcance;
  clave: string;
  paso: "mes" | "semana";
  puntos: PuntoPronostico[];
  metodo: string | null;
  wape: number | null;
  calculadoEn: string | null;
  errorReal: { periodos: number; wape: number | null; lectura: string };
  supuestos: Array<{
    id: string;
    motivo: string;
    factor: number;
    desde: string;
    hasta: string | null;
  }>;
  candidatos: Array<{
    metodo: string;
    origenes: number;
    wape: number;
    mape: number | null;
    cobertura80: number | null;
    elegido: boolean;
  }>;
  historia: Array<{ mes: string; monto: number; unidades: number; cargos: number }>;
}

export interface Evento {
  id: string;
  deLaPlataforma: boolean;
  clave: string;
  nombre: string;
  tipo: "feriado" | "temporada" | "pago" | "propio";
  anio: number;
  desde: string;
  hasta: string;
  cierra: boolean;
  revisar: boolean;
  nota: string | null;
}

export interface PicoOValle {
  mes: string;
  mesDelAnio: number;
  etiqueta: string;
  linea: string;
  indice: number;
  confianza: Confianza;
  clase: "pico" | "valle";
  accion: string;
}

export interface CompraEstacional {
  productoId: string;
  producto: string;
  unidad: string;
  demandaProyectada: number;
  existencia: number;
  pedido: number;
  faltante: number;
  indiceDelMes: number;
  mes: string;
  lectura: string;
}

const periodo = (desde: string, hasta: string) =>
  `desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`;

const deAlcance = (alcance: Alcance, clave: string) =>
  `alcance=${alcance}${alcance === "total" ? "" : `&clave=${encodeURIComponent(clave)}`}`;

export const estacionalidadApi = {
  estado: () => pedir<RespuestaEstado>("/estacionalidad/estado"),

  recalcular: () =>
    apiFetch<{
      clinica: string;
      meses: number;
      series: number;
      conIndices: number;
      pronosticos: number;
      sinDatos: number;
      realesAnotados: number;
    }>("/estacionalidad/recalcular", { method: "POST", token: getStoredToken() }),

  resumen: (
    desde: string,
    hasta: string,
    eje: string,
    filtros: { linea?: string; categoria?: string; medicoId?: string } = {}
  ) => {
    const extra = Object.entries(filtros)
      .filter(([, v]) => v)
      .map(([k, v]) => `&${k}=${encodeURIComponent(String(v))}`)
      .join("");
    return pedir<RespuestaResumen>(
      `/estacionalidad/resumen?${periodo(desde, hasta)}&eje=${eje}${extra}`
    );
  },

  exportarResumen: (desde: string, hasta: string, eje: string, formato: "excel" | "pdf") =>
    apiFetchFile(
      `/estacionalidad/resumen/exportar?${periodo(desde, hasta)}&eje=${eje}&formato=${formato}`,
      { token: getStoredToken() }
    ),

  indices: (alcance: Alcance, clave: string) =>
    pedir<RespuestaIndices>(`/estacionalidad/indices?${deAlcance(alcance, clave)}`),

  mapaDiaHora: (desde: string, hasta: string) =>
    pedir<RespuestaMapa>(`/estacionalidad/mapa-dia-hora?${periodo(desde, hasta)}`),

  tendencia: (alcance: Alcance, clave: string, desde: string, hasta: string) =>
    pedir<RespuestaTendencia>(
      `/estacionalidad/tendencia?${deAlcance(alcance, clave)}&${periodo(desde, hasta)}`
    ),

  pronostico: (alcance: Alcance, clave: string, paso: "mes" | "semana" = "mes") =>
    pedir<RespuestaPronostico>(
      `/estacionalidad/pronostico?${deAlcance(alcance, clave)}&paso=${paso}`
    ),

  eventos: (anio: number) =>
    pedir<{ anio: number; eventos: Evento[]; porRevisar: number }>(
      `/estacionalidad/eventos?anio=${anio}`
    ),

  guardarEvento: (datos: {
    id?: string;
    nombre: string;
    tipo: Evento["tipo"];
    desde: string;
    hasta: string;
    cierra?: boolean;
    nota?: string | null;
  }) =>
    apiFetch<{ id: string }>("/estacionalidad/eventos", {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify(datos),
    }),

  borrarEvento: (id: string) =>
    apiFetch<{ borrado: boolean }>(`/estacionalidad/eventos/${id}`, {
      method: "DELETE",
      token: getStoredToken(),
    }),

  calendarioPicos: (meses = 12) =>
    pedir<{ picos: PicoOValle[]; eventos: Evento[] }>(
      `/estacionalidad/calendario-picos?meses=${meses}`
    ),

  compraEstacional: (mes?: string) =>
    pedir<{ mes: string; productos: CompraEstacional[] }>(
      `/estacionalidad/compra-estacional${mes ? `?mes=${encodeURIComponent(mes)}` : ""}`
    ),

  guardarSupuesto: (datos: {
    alcance: Alcance;
    clave: string;
    desde: string;
    hasta?: string | null;
    factor: number;
    motivo: string;
  }) =>
    apiFetch<{ id: string }>("/estacionalidad/supuestos", {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify(datos),
    }),

  quitarSupuesto: (id: string) =>
    apiFetch<{ quitado: boolean }>(`/estacionalidad/supuestos/${id}`, {
      method: "DELETE",
      token: getStoredToken(),
    }),

  marcarAtipico: (mes: string, excluido: boolean) =>
    apiFetch<{ mes: string; excluido: boolean; recalculado: boolean }>(
      `/estacionalidad/atipicos/${mes}`,
      { method: "PATCH", token: getStoredToken(), body: JSON.stringify({ excluido }) }
    ),

  /**
   * LAS SEMANAS QUE SE VAN A SATURAR (13b §6). Detrás de `agenda.ver`:
   * lo mira la recepción cuando agenda, no la dirección.
   */
  saturacion: (semanas = 4) =>
    pedir<{
      semanas: Array<{
        desde: string;
        hasta: string;
        agendadas: number;
        capacidad: number | null;
        ocupacionPct: number | null;
        demandaEsperada: number | null;
        indiceUsado: number | null;
        confianzaDelIndice: string;
        riesgo: "saturada" | "al_limite" | "normal" | "sin_datos";
        lectura: string;
      }>;
      horarioConfigurado: boolean;
      lectura: string;
    }>(`/estacionalidad/saturacion?semanas=${semanas}`),

  presupuesto: (meta: number, anio: number) =>
    pedir<{
      meses: Array<{ mes: string; etiqueta: string; meta: number; indice: number | null }>;
      sinIndice: number[];
      lectura: string;
    }>(`/estacionalidad/presupuesto?meta=${meta}&anio=${anio}&alcance=total`),
};
