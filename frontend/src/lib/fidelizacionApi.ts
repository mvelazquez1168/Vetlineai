import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente de fidelización — prompt 15a.
//
// LOS TIPOS DICEN LO QUE NO SE SABE, como en el 13 y el 14:
//
//   · `nps` es `number | null`: sin respuestas no hay NPS, y un cero
//     diría «mitad promotores, mitad detractores», que es una
//     afirmación;
//   · `costoBeneficios` es `null` y no cero: la caja todavía no marca
//     los beneficios de fidelización al cobrar, y un cero diría que no
//     costaron nada;
//   · `iaTema` y `tema` viajan separados: el primero es lo que propuso
//     el modelo, el segundo lo que confirmó una persona.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return apiFetch<T>(path, { method, token: getStoredToken(), body: JSON.stringify(body) });
}

// --- Programas --------------------------------------------------------

export interface PasoConfig {
  dia: number;
  accion: "mensaje" | "tarea";
  plantilla: string;
  asunto?: string;
  activo: boolean;
  guion?: string;
}

export interface ConfiguracionPrograma {
  pasos: PasoConfig[];
  beneficio?: { activo: boolean; porcentaje?: number; descripcion?: string };
  condolencia?: { activa: boolean; diaSiguiente: number; plantilla: string; tarjeta: boolean };
  enlaceResenas?: string | null;
  aspectos?: string[];
}

export interface Programa {
  id: string;
  tipo: string;
  activo: boolean;
  configuracion: ConfiguracionPrograma;
  actualizadoEn: string;
}

export interface Parametros {
  dueloDias: number;
  npsHorasEspera: number;
  npsDiasEntre: number;
  recuperacionNoReingresoMeses: number;
  recuperacionNoInteresaMeses: number;
  plazoQuejaHoras: number;
  plazoSugerenciaHoras: number;
}

// --- Inscripciones ----------------------------------------------------

export interface Inscripcion {
  id: string;
  tipo: string;
  propietarioId: string;
  cliente: string;
  pacienteId: string | null;
  paciente: string | null;
  pasoActual: number;
  estado: string;
  motivoCorte: string | null;
  proximoPasoEn: string | null;
  inscritaEn: string;
  pasos: number;
  pasosHechos: number;
}

// --- NPS y satisfacción ----------------------------------------------

export interface ReporteNps {
  respuestas: number;
  enviadas: number;
  promotores: number;
  neutrales: number;
  detractores: number;
  /** `null` sin respuestas: ver el encabezado. */
  nps: number | null;
  tasaRespuesta: number | null;
  lectura: string;
}

export interface RespuestaNps {
  id: string;
  cliente: string;
  propietarioId: string;
  paciente: string | null;
  medico: string | null;
  puntaje: number | null;
  clasificacion: string | null;
  comentario: string | null;
  respondidaEn: string | null;
  tareaId: string | null;
  tareaEstado: string | null;
}

export interface ReporteSatisfaccion {
  respuestas: number;
  promedio: number | null;
  porEstrellas: Record<string, number>;
  porMedico: Array<{ medico: string; respuestas: number; promedio: number }>;
  porServicio: Array<{ servicio: string; respuestas: number; promedio: number }>;
  porDia: Array<{ dia: string; respuestas: number; promedio: number }>;
  lectura: string;
}

// --- Voz del cliente --------------------------------------------------

export interface Tema {
  id: string;
  clave: string;
  etiqueta: string;
  responsableId: string | null;
  responsable: string | null;
  deLaPlataforma: boolean;
  activo: boolean;
}

export interface Comentario {
  id: string;
  propietarioId: string | null;
  cliente: string | null;
  paciente: string | null;
  medico: string | null;
  origen: string;
  canal: string;
  texto: string;
  quiereRespuesta: boolean;
  iaTema: string | null;
  iaTipo: string | null;
  iaSentimiento: string | null;
  iaUrgencia: string | null;
  iaCritico: boolean;
  iaCriticoMotivo: string | null;
  iaResumen: string | null;
  temaId: string | null;
  tema: string | null;
  tipo: string | null;
  corregida: boolean;
  estado: string;
  responsable: string | null;
  venceEn: string | null;
  vencido: boolean;
  escaladoEn: string | null;
  respuestaBorrador: string | null;
  respuesta: string | null;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoCierre: string | null;
  creadoEn: string;
}

export interface AnaliticaVoz {
  periodo: { desde: string; hasta: string };
  total: number;
  porTema: Array<{
    tema: string;
    menciones: number;
    mencionesAnterior: number;
    variacion: number | null;
    ejemplos: string[];
    lectura: string;
  }>;
  porTipo: Record<string, number>;
  buzon: {
    atendidosEnPlazo: number;
    atendidosFueraDePlazo: number;
    sinAtender: number;
    porcentajeEnPlazo: number | null;
    horasPromedio: number | null;
    lectura: string;
  };
  criticos: number;
}

// --- Tablero ----------------------------------------------------------

export interface MetricaFidelizacion {
  clave: string;
  nombre: string;
  valor: number | null;
  formato: "porcentaje" | "entero" | "dinero" | "decimal";
  definicion: string;
  salvedad?: string;
}

export interface Tablero {
  periodo: { desde: string; hasta: string };
  metricas: MetricaFidelizacion[];
  programas: Array<{
    tipo: string;
    activas: number;
    completadas: number;
    cortadas: number;
    convertidas: number;
    ingresoAtribuido: number;
    /** `null` siempre, por ahora: ver el encabezado. */
    costoBeneficios: number | null;
    lectura: string;
  }>;
  detractores: { abiertas: number; resueltas: number; vencidas: number; lectura: string };
  nps: ReporteNps;
  satisfaccion: ReporteSatisfaccion;
  voz: AnaliticaVoz;
  calculadoEn: string;
}

const periodo = (desde?: string, hasta?: string) => {
  const q = new URLSearchParams();
  if (desde) q.set("desde", desde);
  if (hasta) q.set("hasta", hasta);
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const fidelizacionApi = {
  programas: () =>
    pedir<{
      programas: Programa[];
      etiquetas: Record<string, string>;
      parametros: Parametros;
      puedeConfigurar: boolean;
    }>("/fidelizacion/programas"),

  guardarPrograma: (tipo: string, datos: { activo: boolean; configuracion: ConfiguracionPrograma }) =>
    enviarJson<{ guardado: boolean }>(`/fidelizacion/programas/${tipo}`, datos, "PUT"),

  correr: () =>
    enviarJson<{
      programasSembrados: number;
      inscritosRecuperacion: number;
      inscritosBienvenida: number;
      inscritosAniversario: number;
      pasosEnviados: number;
      pasosOmitidos: number;
      tareasCreadas: number;
      convertidas: number;
      encuestasPedidas: number;
      comentariosClasificados: number;
      escalados: number;
    }>("/fidelizacion/correr", {}),

  inscripciones: (filtros: { cliente?: string; estado?: string; tipo?: string } = {}) => {
    const q = new URLSearchParams();
    if (filtros.cliente) q.set("cliente", filtros.cliente);
    if (filtros.estado) q.set("estado", filtros.estado);
    if (filtros.tipo) q.set("tipo", filtros.tipo);
    return pedir<{ inscripciones: Inscripcion[] }>(`/fidelizacion/inscripciones?${q.toString()}`);
  },

  cortar: (id: string, motivo: string) =>
    enviarJson<{ cortada: boolean }>(
      `/fidelizacion/inscripciones/${id}/cortar`,
      { motivo },
      "PATCH"
    ),

  nps: (desde?: string, hasta?: string) =>
    pedir<{
      periodo: { desde: string; hasta: string };
      reporte: ReporteNps;
      respuestas: RespuestaNps[];
    }>(`/fidelizacion/nps${periodo(desde, hasta)}`),

  satisfaccion: (desde?: string, hasta?: string) =>
    pedir<{ periodo: { desde: string; hasta: string }; reporte: ReporteSatisfaccion }>(
      `/fidelizacion/satisfaccion${periodo(desde, hasta)}`
    ),

  voz: (filtros: { estado?: string; tema?: string; criticos?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (filtros.estado) q.set("estado", filtros.estado);
    if (filtros.tema) q.set("tema", filtros.tema);
    if (filtros.criticos) q.set("criticos", "1");
    return pedir<{ comentarios: Comentario[]; temas: Tema[]; ocultandoPropios: boolean }>(
      `/fidelizacion/voz?${q.toString()}`
    );
  },

  clasificar: (id: string) =>
    enviarJson<{ critico: boolean; motivo: string | null }>(
      `/fidelizacion/voz/${id}/clasificar`,
      {}
    ),

  corregir: (id: string, datos: { temaId?: string; tipo?: string; responsableId?: string }) =>
    enviarJson<{ corregida: boolean }>(
      `/fidelizacion/voz/${id}/clasificacion`,
      datos,
      "PATCH"
    ),

  borrador: (id: string) =>
    enviarJson<{ borrador: string; aviso: string }>(`/fidelizacion/voz/${id}/borrador`, {}),

  responder: (id: string, texto: string) =>
    enviarJson<{ respondido: boolean }>(`/fidelizacion/voz/${id}/responder`, { texto }),

  cerrarComentario: (id: string, motivo: string) =>
    enviarJson<{ cerrado: boolean }>(`/fidelizacion/voz/${id}/cerrar`, { motivo }),

  analitica: (desde?: string, hasta?: string) =>
    pedir<AnaliticaVoz>(`/fidelizacion/voz/analitica${periodo(desde, hasta)}`),

  tablero: (desde?: string, hasta?: string) =>
    pedir<Tablero>(`/fidelizacion/tablero${periodo(desde, hasta)}`),
};

// ---------------------------------------------------------------------
// LAS PÁGINAS PÚBLICAS, SIN SESIÓN
// ---------------------------------------------------------------------
//
// `publico: true` en `apiFetch` para que NO mande el token: el cliente
// de la clínica no tiene sesión, y mandar un token de otra persona
// —el de quien tenga el navegador abierto— sería peor que no mandar
// nada.

export interface TokenPublico {
  valido: boolean;
  mensaje?: string;
  yaRespondido?: boolean;
  tipo?: "nps" | "seguimiento_dia3" | "calificacion" | "voz";
  clinica?: { nombre: string; logoUrl: string | null };
  mascota?: string | null;
  datos?: { servicio?: string; conNps?: boolean; aspectos?: string[] } | null;
  tema?: unknown;
}

export const respuestaPublicaApi = {
  abrir: (tipo: string, token: string) =>
    apiFetch<TokenPublico>(`/respuesta/${tipo}/${token}`, { publico: true }),

  encuesta: (
    token: string,
    datos: {
      puntaje?: number;
      estrellas?: number;
      comentario?: string;
      aspectos?: Record<string, boolean>;
      sugerencia?: string;
    }
  ) =>
    apiFetch<{ gracias: string; enlaceResenas: string | null }>(
      `/respuesta/encuesta/${token}`,
      { method: "POST", publico: true, body: JSON.stringify(datos) }
    ),

  seguimiento: (token: string, datos: { como: "bien" | "igual" | "peor"; comentario?: string }) =>
    apiFetch<{ gracias: string }>(`/respuesta/seguimiento/${token}`, {
      method: "POST",
      publico: true,
      body: JSON.stringify(datos),
    }),

  sugerencia: (token: string, datos: { texto: string; quiereRespuesta: boolean }) =>
    apiFetch<{ gracias: string }>(`/respuesta/sugerencia/${token}`, {
      method: "POST",
      publico: true,
      body: JSON.stringify(datos),
    }),
};
