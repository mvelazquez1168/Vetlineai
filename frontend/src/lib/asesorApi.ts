import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";
import { ContextoPantalla } from "./contextoPantalla";
import { NombreIcono } from "../components/ui/Icono";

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

/**
 * El color y el ícono de cada categoría — «Todo lleva color» de la guía.
 *
 * Acá y no en el panel porque también los usan las fichas de categoría
 * y las tarjetas de sugerencia: el mismo color para la misma cosa en los
 * dos lugares. Los colores son los `modulo-*` del tema, que son los que
 * la clínica ve en el menú para esos mismos módulos.
 */
export const COLOR_CATEGORIA: Record<CategoriaPregunta, { texto: string; fondo: string }> = {
  ventas: { texto: "text-modulo-caja", fondo: "bg-modulo-caja/10" },
  rentabilidad: { texto: "text-modulo-facturacion", fondo: "bg-modulo-facturacion/10" },
  inventario: { texto: "text-modulo-inventario", fondo: "bg-modulo-inventario/10" },
  clientes: { texto: "text-modulo-pacientes", fondo: "bg-modulo-pacientes/10" },
  simulacion: { texto: "text-modulo-ia", fondo: "bg-modulo-ia/10" },
  mercadeo: { texto: "text-modulo-agenda", fondo: "bg-modulo-agenda/10" },
};

export const ICONO_CATEGORIA: Record<CategoriaPregunta, NombreIcono> = {
  ventas: "reportes",
  rentabilidad: "plan",
  inventario: "inventario",
  clientes: "personas",
  simulacion: "panel",
  mercadeo: "crm",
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
  /**
   * La explicacion ESCRITA de la seccion (16b, seccion 2).
   *
   * Tercera clase de afirmacion, junto al hallazgo —que lo calculo el
   * codigo— y al por que —que lo escribio el modelo—. Esta la escribimos
   * nosotros y es igual para todas las clinicas, y la pantalla lo dice.
   */
  explicacion: {
    clave: string;
    titulo: string;
    queEs: string;
    comoSeLee: string;
    queDecisiones: string;
    ejemplo: string;
  } | null;
  /** El recorrido de las secciones de una pestana («explicame esta pantalla»). */
  recorrido?: Array<{ clave: string; titulo: string; queEs: string }>;
  modelo?: string;
}

export interface ExplicacionDisponible {
  clave: string;
  titulo: string;
  pantalla: string;
  termino?: string;
}

export interface Interpretacion {
  codigo: string | null;
  texto: string | null;
  parametros: Record<string, unknown>;
  confianza: string;
  /** Que clase de pregunta era. Ver `interpretar` en el backend. */
  tipo: "pregunta" | "explicacion" | "pantalla" | "concepto" | "sin_ia" | "ninguna";
  explicacion?: string | null;
  concepto?: { termino: string; explicacion: string } | null;
  /** Con `pantalla` o `sin_ia`: las secciones de esta pestana. */
  secciones?: Array<{ clave: string; titulo: string }>;
  /** Con `sin_ia`: por que no se pudo usar el modelo. */
  motivo?: string | null;
  /** Las tres mas parecidas cuando no esta cubierta (seccion 5). */
  sugerencias: Array<{ codigo: string; texto: string; categoria: string }>;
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
  /** Ya se había ejecutado: no se creó nada nuevo. */
  yaEstaba?: boolean;
  /** Hay una igual en curso: la pantalla pregunta antes de insistir. */
  requiereConfirmacion?: boolean;
  /** Cuándo se mide la iniciativa. */
  venceEn?: string;
  /** Cuántos clientes quedaron en la lista. */
  clientes?: number;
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
    /** Donde esta parada la persona (seccion 1). */
    pantalla?: ContextoPantalla | null;
  }) => enviar<RespuestaAsesor>("/asesor/preguntar", d),
  interpretar: (texto: string, ruta?: string | null, pantalla?: ContextoPantalla | null) =>
    enviar<Interpretacion>("/asesor/interpretar", { texto, ruta, pantalla }),
  /** «Que significa esto?» sobre una seccion (secciones 2 y 3). */
  explicar: (d: {
    clave: string;
    conversacionId?: string | null;
    pantalla?: ContextoPantalla | null;
  }) => enviar<RespuestaAsesor>("/asesor/explicar", d),
  /** «Explicame esta pantalla»: recorre las secciones de la pestana. */
  explicarPantalla: (d: {
    ruta: string;
    pestanaClave?: string | null;
    titulo?: string | null;
    conversacionId?: string | null;
    pantalla?: ContextoPantalla | null;
  }) => enviar<RespuestaAsesor>("/asesor/explicar-pantalla", d),
  /** Las 3 o 4 preguntas de esta pantalla, y sus secciones explicadas. */
  deLaPantalla: (ruta: string) =>
    pedir<{ preguntas: PreguntaDelCatalogo[]; explicaciones: ExplicacionDisponible[] }>(
      `/asesor/preguntas-de-pantalla?ruta=${encodeURIComponent(ruta)}`
    ),
  explicaciones: (ruta?: string | null) =>
    pedir<{ explicaciones: ExplicacionDisponible[] }>(
      `/asesor/explicaciones${ruta ? `?ruta=${encodeURIComponent(ruta)}` : ""}`
    ),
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
    /** «Crear otra de todos modos», cuando ya hay una igual en curso. */
    forzar?: boolean;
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

// ---------------------------------------------------------------------
// «LAS INICIATIVAS CAMBIARON» — defecto del 2026-11-30.
//
// Al crear una iniciativa desde el asesor y volver a la pantalla, no
// aparecía hasta recargar con F5. Y al cancelar una, la tarjeta se
// quedaba.
//
// EL AVISO ES UN EVENTO DE LA VENTANA, igual que el de abrir el chat y
// el de abrir el asesor: el que crea no conoce a los que miran, y los
// que miran no tienen por qué estar montados. Un estado global para
// esto sería un almacén entero para un solo «volvé a pedir».
//
// QUIÉN LO DISPARA: ejecutar una acción del asesor y cancelar una
// iniciativa. QUIÉN ESCUCHA: la pantalla de Iniciativas y la lista de
// campañas del CRM —la campaña nace con la iniciativa—.
// ---------------------------------------------------------------------

export const EVENTO_INICIATIVAS = "vetline:iniciativas";

export function avisarIniciativasCambiaron(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(EVENTO_INICIATIVAS));
}

/** Para los que muestran iniciativas o campañas: `useEffect` de una línea. */
export function alCambiarIniciativas(cb: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENTO_INICIATIVAS, cb);
  return () => window.removeEventListener(EVENTO_INICIATIVAS, cb);
}
