import { getStoredToken } from "../hooks/useAuth";
import { NoLeidoDeConversacion } from "./avisosQueSuenan";
import { apiFetch, apiFetchBlob } from "./api";

// ---------------------------------------------------------------------
// Cliente del chat interno — prompt 18.
//
// PORTADO de `web-professional/src/api/mensajeria.ts` de NutriSmart, con
// el envoltorio autenticado de Vetline (el token viaja por omisión).
//
// `MAX_MENSAJE` se declara acá y se usa en el `maxLength` del cuadro de
// texto: el mismo número que valida el backend. Si fueran dos, el
// cuadro dejaría escribir algo que el servidor rechaza.
// ---------------------------------------------------------------------

export const MAX_MENSAJE = 4000;

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return apiFetch<T>(path, { method, token: getStoredToken(), body: JSON.stringify(body) });
}

export type ContextoTipo = "paciente" | "atencion" | "cita" | "cuenta";

export interface ConversacionDeChat {
  id: string;
  tipo: "directa" | "grupo" | "canal";
  titulo: string;
  ultimoMensajeEn: string | null;
  ultimoContenido: string | null;
  ultimoAutor: string | null;
  noLeidos: number;
  silenciada: boolean;
  mencionPendiente: boolean;
  /** Tiene un «Avisar al médico» sin leer. */
  avisoPendiente?: boolean;
  participantes: number;
}

export interface MensajeDeChat {
  id: string;
  autorId: string;
  autor: string;
  contenido: string;
  /**
   * CON MICROSEGUNDOS, y es lo que el sondeo reenvía como `desde`. Ver
   * el encabezado de `backend/src/chat/mensajes.ts`: si se le quitara
   * precisión, el último mensaje volvería en cada vuelta.
   */
  creadoEn: string;
  editado: boolean;
  eliminado: boolean;
  mio: boolean;
  menciones: string[];
  contexto: {
    tipo: ContextoTipo;
    id: string;
    /** `null` cuando quien lee no puede ver ese registro: «sin acceso». */
    etiqueta: string | null;
    enlace: string | null;
  } | null;
  adjunto: {
    id: string;
    nombre: string;
    tipo: string | null;
    /** Bytes. `null` en los adjuntos anteriores a la migración 210. */
    tamano: number | null;
  } | null;
  /**
   * «persona» es lo que alguien escribió; «sistema» es un aviso del hilo
   * («agregó a Ana», «salió del grupo»), que se pinta como una línea en
   * el medio y no como una burbuja.
   */
  tipo: "persona" | "sistema";
}

export interface PersonaDeChat {
  id: string;
  /** «Dra. Melany Velásquez Chaves»: para ELEGIR en una lista. */
  nombre: string;
  /** «Dra. Velásquez»: cómo se le HABLA, y lo que escribe «Mencionar». */
  tratamiento: string;
  roles: string[];
}

export interface DetalleDeConversacion {
  id: string;
  tipo: string;
  titulo: string;
  silenciada: boolean;
  participantes: Array<{
    id: string;
    nombre: string;
    tratamiento: string;
    /** Cuál de los participantes es quien está mirando la pantalla. */
    esUsted: boolean;
    ultimoLeidoEn: string | null;
  }>;
}

export const chatApi = {
  conversaciones: () =>
    pedir<{ conversaciones: ConversacionDeChat[] }>("/chat/conversaciones"),

  noLeidos: () =>
    pedir<{
      total: number;
      conversaciones: number;
      menciones: number;
      /** Conversaciones con un «Avisar al médico» sin leer. */
      avisos: number;
      /** Hace cuántos minutos espera el aviso más viejo. */
      avisoEsperandoMinutos: number | null;
      /**
       * Lo mismo, conversación por conversación. Es lo que usa el aviso
       * sonoro para saber EN CUÁL subió: el número agregado no alcanza,
       * porque la conversación abierta en la pantalla no suena.
       */
      detalle?: NoLeidoDeConversacion[];
    }>("/chat/no-leidos"),

  personas: () => pedir<{ personas: PersonaDeChat[] }>("/chat/personas"),

  rapidos: () =>
    pedir<{ rapidos: Array<{ id: string; texto: string; deLaPlataforma: boolean }> }>(
      "/chat/rapidos"
    ),

  guardarRapido: (datos: { id?: string | null; texto: string; activo?: boolean }) =>
    enviarJson<{ ok: true }>("/chat/rapidos", datos),

  abrirDirecta: (personaId: string) =>
    enviarJson<{ id: string }>("/chat/directas", { personaId }),

  crearGrupo: (nombre: string, participantes: string[]) =>
    enviarJson<{ id: string }>("/chat/grupos", { nombre, participantes }),

  canal: () => enviarJson<{ id: string }>("/chat/canal", {}),

  detalle: (id: string) => pedir<DetalleDeConversacion>(`/chat/conversaciones/${id}`),

  cambiarParticipantes: (id: string, datos: { agregar?: string[]; quitar?: string[] }) =>
    enviarJson<{ agregados: number; quitados: number; sali: boolean }>(
      `/chat/conversaciones/${id}/participantes`,
      datos,
      "PATCH"
    ),

  silenciar: (id: string, silenciada: boolean) =>
    enviarJson<{ ok: true }>(`/chat/conversaciones/${id}/silenciar`, { silenciada }, "PATCH"),

  /** La ficha del contexto y a quién proponerle el mensaje (§ «sobre esto»). */
  contexto: (tipo: ContextoTipo, id: string) =>
    pedir<ContextoParaEnviar>(
      `/chat/contexto?tipo=${encodeURIComponent(tipo)}&id=${encodeURIComponent(id)}`
    ),

  mensajes: (id: string, desde?: string | null) =>
    pedir<{ mensajes: MensajeDeChat[] }>(
      `/chat/conversaciones/${id}/mensajes${desde ? `?desde=${encodeURIComponent(desde)}` : ""}`
    ),

  enviar: (
    id: string,
    datos: {
      contenido: string;
      contextoTipo?: ContextoTipo | null;
      contextoId?: string | null;
      menciones?: string[];
      archivoId?: string | null;
    }
  ) => enviarJson<{ id: string; creadoEn: string }>(`/chat/conversaciones/${id}/mensajes`, datos),

  /**
   * Sube el adjunto A LA CONVERSACIÓN, y después se manda el mensaje con
   * su id. Son dos pasos porque el archivo viaja como `multipart` y el
   * mensaje como JSON; el backend valida que el adjunto sea de esta
   * conversación al enviar.
   */
  subirAdjunto: (conversacionId: string, archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append("chatConversacionId", conversacionId);
    cuerpo.append("archivo", archivo);
    return apiFetch<{ archivo: { id: string; nombre_archivo: string; tipo: string | null } }>(
      "/archivos",
      { method: "POST", token: getStoredToken(), body: cuerpo }
    );
  },

  /**
   * El adjunto se trae como blob y NO con un `<img src>` directo: la
   * ruta pide el header de autorización, así que un `src` sin sesión
   * daría 401. Es el mismo camino que los adjuntos del caso.
   */
  adjunto: (archivoId: string) => apiFetchBlob(`/archivos/${archivoId}`, { token: getStoredToken() }),

  marcarLeida: (id: string) =>
    enviarJson<{ ok: true }>(`/chat/conversaciones/${id}/leer`, {}, "PATCH"),

  editar: (mensajeId: string, contenido: string) =>
    enviarJson<{ ok: true }>(`/chat/mensajes/${mensajeId}`, { contenido }, "PATCH"),

  eliminar: (mensajeId: string) =>
    apiFetch<{ ok: true }>(`/chat/mensajes/${mensajeId}`, {
      method: "DELETE",
      token: getStoredToken(),
    }),

  /** «Avisar al médico» de la caja (§4): un mensaje con el enlace. */
  avisarAlMedico: (atencionId: string, texto?: string) =>
    enviarJson<{ conversacionId: string; mensajeId: string; medico: string }>(
      "/chat/avisar-al-medico",
      { atencionId, texto }
    ),
};

// ---------------------------------------------------------------------
// ABRIR EL CHAT DESDE CUALQUIER PANTALLA
//
// Un evento del navegador y no un estado compartido: el panel vive en el
// marco (AppShell) y los botones de «enviar mensaje sobre esto» están en
// pantallas que no son sus hijas. Un contexto de React obligaría a
// envolver la aplicación entera para algo que solo necesita decir «abrí,
// con esto adjunto».
// ---------------------------------------------------------------------

export const EVENTO_ABRIR_CHAT = "vetline:abrir-chat";

export interface SugerenciaDeDestino {
  personaId: string;
  nombre: string;
  /** Por qué se sugiere. Se muestra tal cual, sin reinterpretarlo. */
  motivo: string;
}

export interface ContextoParaEnviar {
  /** «Cleo · Golden Retriever · N.º 47». Null si el permiso no alcanza. */
  etiqueta: string | null;
  enlace: string | null;
  sugeridos: SugerenciaDeDestino[];
}

export interface AbrirChatDetalle {
  /** La conversación a abrir, si ya se sabe cuál. */
  conversacionId?: string;
  /** Con quién hablar: abre (o encuentra) la directa. */
  personaId?: string;
  /** Lo que queda adjunto al mensaje. */
  contextoTipo?: ContextoTipo;
  contextoId?: string;
  /** Texto propuesto en el cuadro, editable antes de enviar. */
  texto?: string;
}

export function abrirChat(detalle: AbrirChatDetalle): void {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_CHAT, { detail: detalle }));
}
