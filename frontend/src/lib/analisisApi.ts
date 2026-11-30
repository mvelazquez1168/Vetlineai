import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente del análisis y las correlaciones — prompt 13.
//
// LOS TIPOS REFLEJAN QUE UN NÚMERO PUEDE NO EXISTIR. `adhesion`, `lift`
// e `ic` son `| null`, y `datosInsuficientes` dice qué falta. No es una
// comodidad del backend: es lo que impide que una pantalla muestre un
// porcentaje calculado sobre cinco clientes, porque el número
// directamente no viaja.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviar<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: "POST", token: getStoredToken() });
}

export type FuerzaEvidencia = "insuficiente" | "debil" | "moderada" | "fuerte";

export interface CeldaAfinidad {
  origen: string;
  destino: string;
  nOrigen: number;
  nAmbas: number;
  adhesion: number | null;
  lift: number | null;
  base: number;
  ic: { bajo: number; alto: number } | null;
  evidencia: FuerzaEvidencia;
  datosInsuficientes: { faltan: number; minimo: number } | null;
  lectura: string;
}

export interface MatrizAfinidad {
  lineas: string[];
  celdas: CeldaAfinidad[];
  clientesActivos: number;
  minimos: { clientes: number; semanas: number; origen: "politica" | "omision" };
  calculo: {
    calculadoEn: string | null;
    hastaDia: string | null;
    clientes: number;
    cargos: number;
    anonimosCargos: number;
    anonimosMonto: number;
  } | null;
}

export interface GastoAsociado {
  origen: string;
  destino: string;
  ventanaDias: number;
  promedioExpuestos: number;
  promedioComparables: number;
  diferencia: number;
  ic: { bajo: number; alto: number } | null;
  nExpuestos: number;
  nComparables: number;
  evidencia: FuerzaEvidencia;
  datosInsuficientes: { faltan: number; minimo: number } | null;
  metodo: string;
  lectura: string;
  guardadoComoArrastre: boolean;
}

export interface MapaCorrelacion {
  lineas: string[];
  semanas: number;
  metodo: string;
  minimos: { clientes: number; semanas: number; origen: "politica" | "omision" };
  celdas: Array<{
    a: string;
    b: string;
    cruda: number;
    controlada: number;
    semanas: number;
    destacada: boolean;
    datosInsuficientes: { faltan: number; minimo: number } | null;
    lectura: string;
  }>;
}

export interface DiagnosticoDeLinea {
  linea: string;
  periodo: { desde: string; hasta: string };
  contra: { desde: string; hasta: string };
  descomposicion: {
    actual: number;
    anterior: number;
    cambio: number;
    clientesActual: number;
    clientesAnterior: number;
    frecuenciaActual: number;
    frecuenciaAnterior: number;
    ticketActual: number;
    ticketAnterior: number;
    porClientes: number;
    porFrecuencia: number;
    porTicket: number;
    residuo: number;
    palanca: "clientes" | "frecuencia" | "ticket" | "ninguna";
    lectura: string;
  };
  penetracion: Array<{
    destino: string;
    clientesSinUsar: number;
    adhesionActual: number | null;
    lift: number | null;
    potencialEstimado: number | null;
    lectura: string;
  }>;
  preventivosVencidos: Array<{
    pacienteId: string;
    paciente: string;
    clienteId: string | null;
    cliente: string | null;
    tipo: string;
    vacuna: string | null;
    vencioEl: string;
    diasVencido: number;
    montoEstimado: number | null;
  }>;
  preventivosMonto: number;
  controlesNoAgendados: Array<{
    pacienteId: string;
    paciente: string;
    clienteId: string | null;
    cliente: string | null;
    propuestoPara: string;
    motivo: string | null;
    medico: string | null;
  }>;
  calculadoEn: string;
}

const periodo = (desde: string, hasta: string) =>
  `desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`;

export const analisisApi = {
  afinidad: (desde: string, hasta: string) =>
    pedir<MatrizAfinidad>(`/metricas/analisis/afinidad?${periodo(desde, hasta)}`),

  clientesDeCelda: (
    desde: string,
    hasta: string,
    origen: string,
    destino: string,
    cuales: "nunca" | "usaron"
  ) =>
    pedir<{ cuales: string; clientes: Array<Record<string, unknown>> }>(
      `/metricas/analisis/afinidad/${encodeURIComponent(origen)}/${encodeURIComponent(destino)}` +
        `?${periodo(desde, hasta)}&cuales=${cuales}`
    ),

  gastoPosterior: (
    desde: string,
    hasta: string,
    origen: string,
    destino: string,
    ventana: number
  ) =>
    pedir<GastoAsociado>(
      `/metricas/analisis/gasto-posterior/${encodeURIComponent(origen)}/` +
        `${encodeURIComponent(destino)}?${periodo(desde, hasta)}&ventana=${ventana}`
    ),

  temporal: (desde: string, hasta: string) =>
    pedir<MapaCorrelacion>(`/metricas/analisis/temporal?${periodo(desde, hasta)}`),

  diagnostico: (desde: string, hasta: string, linea: string) =>
    pedir<DiagnosticoDeLinea>(
      `/metricas/analisis/diagnostico/${encodeURIComponent(linea)}?${periodo(desde, hasta)}`
    ),

  /**
   * La lista de una celda, exportada.
   *
   * VA POR EL BACKEND y no se arma en el navegador: el PDF tiene que
   * llevar el aviso estadístico y la marca de la clínica, y las dos
   * cosas viven allá.
   */
  exportarCelda: (
    desde: string,
    hasta: string,
    origen: string,
    destino: string,
    cuales: "nunca" | "usaron",
    formato: "excel" | "pdf"
  ) =>
    apiFetchFile(
      `/metricas/analisis/afinidad/${encodeURIComponent(origen)}/` +
        `${encodeURIComponent(destino)}/exportar?${periodo(desde, hasta)}` +
        `&cuales=${cuales}&formato=${formato}`,
      { token: getStoredToken() }
    ),

  /** El arrastre guardado, que el 10b y el 16 aplican como supuesto. */
  arrastre: () =>
    pedir<{ arrastre: Array<Record<string, unknown>> }>("/metricas/analisis/arrastre"),

  recalcular: () =>
    enviar<{ clientes: number; cargos: number; anonimos: number; anonimosMonto: number }>(
      "/metricas/analisis/recalcular"
    ),
};
