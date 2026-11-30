import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente del asesor de gestión — prompt 16b.
//
// LOS TIPOS DICEN DE DÓNDE SALE CADA PARTE DE LA RESPUESTA, y eso no es
// decoración: `hallazgo` lo escribe el código (es la lectura del
// diagnóstico) y `porQue`/`accion` los escribe el modelo. La pantalla
// los muestra distinto por eso mismo, y `cifrasNoVerificadas` marca lo
// que el código no pudo encontrar en los datos.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviar<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: "POST",
    token: getStoredToken(),
    body: JSON.stringify(body),
  });
}

export type CategoriaPregunta =
  | "ventas"
  | "rentabilidad"
  | "inventario"
  | "clientes"
  | "simulacion"
  | "mercadeo";

export const ETIQUETA_CATEGORIA: Record<CategoriaPregunta, string> = {
  ventas: "Ventas y estacionalidad",
  rentabilidad: "Rentabilidad",
  inventario: "Inventario",
  clientes: "Clientes",
  simulacion: "Simulación y decisiones",
  mercadeo: "Mercadeo",
};

export interface PreguntaDelCatalogo {
  id: string;
  codigo: string;
  texto: string;
  categoria: CategoriaPregunta;
  diagnosticos: string[];
  parametros: Record<string, unknown>;
  permiso: string | null;
  contexto: string | null;
  deLaPlataforma: boolean;
  favorita?: boolean;
  veces?: number;
}

export interface BloqueRespuesta {
  tipo: "kpi" | "tabla" | "texto" | "lista";
  titulo: string;
  valor?: string;
  filas?: Array<Record<string, unknown>>;
  pantalla?: string | null;
}

export interface RespuestaAsesor {
  conversacionId: string;
  mensajeId: string;
  respondio: boolean;
  motivo?: string;
  entendido?: { codigo: string; texto: string; parametros: Record<string, unknown> } | null;
  /** Lo escribe el código: es la lectura del diagnóstico. */
  hallazgo: string;
  /** Lo escribe el modelo. */
  porQue: string | null;
  accion: string | null;
  bloques: BloqueRespuesta[];
  supuestos: string[];
  pantallas: string[];
  medicion: { metrica: string; valorInicial: number | null; horizonteDias: number } | null;
  acciones: Array<{ accion: string; etiqueta: string; nivel: string; lista: number }>;
  siguientes: Array<{ codigo: string; texto: string; parametros: Record<string, unknown> }>;
  cifrasNoVerificadas: string[];
  glosario: { termino: string; explicacion: string } | null;
  modelo?: string;
}

export interface Interpretacion {
  codigo: string | null;
  texto: string | null;
  parametros: Record<string, unknown>;
  confianza: string;
}

export interface ResultadoAccion {
  accion: string;
  ejecutada: boolean;
  descripcion: string;
  destinoTabla?: string;
  destinoId?: string;
  iniciativaId?: string;
  pantalla?: string;
  nivel: string;
  advertencias: string[];
}

export interface Iniciativa {
  id: string;
  titulo: string;
  diagnostico: string | null;
  accion: string;
  destinoTabla: string | null;
  destinoId: string | null;
  lista: unknown[];
  metrica: string;
  metricaNombre: string;
  comoSeLee: string;
  valorInicial: number | null;
  horizonteDias: number;
  venceEn: string;
  valorFinal: number | null;
  medidoEn: string | null;
  resultado: string | null;
  estado: string;
  persona: string | null;
  creadoEn: string;
}

export interface BloqueDelDia {
  clave: string;
  titulo: string;
  valor: string;
  urgencia: "alta" | "media" | "baja";
  detalle: string;
  pantalla: string | null;
  pregunta: string | null;
  filas?: Array<Record<string, unknown>>;
}

export interface ResumenDelDia {
  fecha: string;
  bloques: BloqueDelDia[];
  texto: string | null;
  modelo: string | null;
  generadoEn: string;
}

export const asesorApi = {
  preguntas: (filtros: { categoria?: string; contexto?: string } = {}) =>
    pedir<{ preguntas: PreguntaDelCatalogo[] }>(
      `/asesor/preguntas?${new URLSearchParams(
        Object.entries(filtros).filter(([, v]) => v) as [string, string][]
      ).toString()}`
    ),
  herramientas: () =>
    pedir<{
      herramientas: Array<{
        codigo: string;
        titulo: string;
        paraQue: string;
        modulo: string;
        permiso: string;
      }>;
    }>("/asesor/herramientas"),
  preguntar: (d: {
    preguntaId?: string;
    codigo?: string;
    parametros?: Record<string, unknown>;
    conversacionId?: string | null;
    ruta?: string | null;
  }) => enviar<RespuestaAsesor>("/asesor/preguntar", d),
  interpretar: (texto: string, ruta?: string | null) =>
    enviar<Interpretacion>("/asesor/interpretar", { texto, ruta }),
  valorar: (mensajeId: string, valoracion: 1 | -1) =>
    enviar<{ ok: true }>("/asesor/valorar", { mensajeId, valoracion }),
  favorita: (preguntaId: string, favorita: boolean) =>
    enviar<{ ok: true }>("/asesor/favorita", { preguntaId, favorita }),
  guardarPropia: (d: { codigoBase: string; texto: string; parametros: Record<string, unknown> }) =>
    enviar<{ id: string }>("/asesor/preguntas-propias", d),
  accion: (d: {
    accion: string;
    confirmado?: boolean;
    mensajeId?: string | null;
    diagnostico?: string | null;
    titulo: string;
    lista: Array<Record<string, unknown>>;
    metrica?: string | null;
    horizonteDias?: 30 | 60 | 90;
  }) => enviar<ResultadoAccion>("/asesor/accion", d),
  autonomia: () =>
    pedir<{ autonomia: Array<{ accion: string; nivel: string }> }>("/asesor/autonomia"),
  guardarAutonomia: (accion: string, nivel: string) =>
    enviar<{ autonomia: Array<{ accion: string; nivel: string }> }>("/asesor/autonomia", {
      accion,
      nivel,
    }),
  iniciativas: (estado?: string) =>
    pedir<{
      iniciativas: Iniciativa[];
      historia: { porCliente: number | null; campanas: number };
    }>(`/asesor/iniciativas${estado ? `?estado=${estado}` : ""}`),
  cancelarIniciativa: (id: string, motivo: string) =>
    enviar<{ ok: true }>(`/asesor/iniciativas/${id}/cancelar`, { motivo }),
  resumen: () => pedir<ResumenDelDia>("/asesor/resumen"),
  regenerarResumen: () => enviar<ResumenDelDia>("/asesor/resumen/regenerar", {}),
  sinPregunta: () =>
    pedir<{ preguntas: Array<{ texto: string; veces: number; ultima: string }> }>(
      "/asesor/sin-pregunta"
    ),
};
