import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// ENVÍOS A CLIENTES (punto 25)
//
// El registro único de lo que se le mandó a un cliente. El servidor lo
// calcula uniendo las tablas que ya registran cada envío; acá no se
// arma nada: lo que llega se muestra.
//
// LAS ETIQUETAS VIENEN DEL SERVIDOR (`tipoEtiqueta`, `etiquetasDeOrigen`)
// porque el servidor es el que conoce los 73 tipos y el que escribe la
// planilla de Excel. Un segundo diccionario acá sería el mismo dato en
// dos lugares.
// ---------------------------------------------------------------------

export type GrupoDeEnvio = "servicio" | "comercial" | "transaccional" | "interno";

export interface Envio {
  fuente: "correo" | "whatsapp_asistido" | "aviso";
  id: string;
  enviadoEn: string;
  tipo: string;
  tipoEtiqueta: string;
  origen: string;
  grupo: GrupoDeEnvio;
  canal: string;
  estado: string;
  error: string | null;
  asunto: string | null;
  destinatario: string | null;
  propietarioId: string | null;
  propietario: string | null;
  /** El cliente se dedujo de la dirección de correo, no de su id. */
  propietarioPorCorreo: boolean;
  pacienteId: string | null;
  paciente: string | null;
  tieneContenido: boolean;
  purgadoEn: string | null;
  campana: string | null;
  abiertoEn: string | null;
  rebotadoEn: string | null;
}

export interface ResumenDeEnvios {
  enviados: number;
  simulados: number;
  fallidos: number;
  rebotados: number;
  sinCliente: number;
  porGrupo: Array<{ grupo: GrupoDeEnvio; n: number }>;
}

export interface FiltrosDeEnvios {
  desde?: string;
  hasta?: string;
  tipo?: string;
  origen?: string;
  grupo?: string;
  canal?: string;
  estado?: string;
  propietarioId?: string;
  pacienteId?: string;
  q?: string;
  pagina?: number;
  porPagina?: number;
}

export interface PlanDePurga {
  modo: "simulacion" | "real";
  retencionMeses: number;
  cortaEn: string;
  borradoTotalActivo: boolean;
  borradoTotalAnios: number | null;
  borradoTotalCortaEn: string | null;
  porTabla: Record<string, number>;
  total: number;
}

export interface CorridaDePurga {
  id: string;
  modo: string;
  retencionMeses: number;
  borradoTotalAnios: number | null;
  porTabla: Record<string, number>;
  corridaEn: string;
  ejecutadoPor: string | null;
}

function parametros(f: FiltrosDeEnvios): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (v !== undefined && v !== null && String(v) !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: "POST",
    token: getStoredToken(),
    body: JSON.stringify(body),
  });
}

export const enviosApi = {
  listar: (f: FiltrosDeEnvios = {}) =>
    pedir<{
      envios: Envio[];
      total: number;
      pagina: number;
      porPagina: number;
      resumen: ResumenDeEnvios;
    }>(`/envios${parametros(f)}`),

  opciones: () =>
    pedir<{
      tipos: Array<{ tipo: string; etiqueta: string; n: number }>;
      origenes: Array<{ origen: string; grupo: GrupoDeEnvio; n: number }>;
      canales: string[];
      estados: string[];
      etiquetasDeOrigen: Record<string, string>;
      etiquetasDeGrupo: Record<string, string>;
    }>("/envios/opciones"),

  contenido: (fuente: string, id: string) =>
    pedir<{
      asunto: string | null;
      contenido: string | null;
      purgadoEn: string | null;
      /** `purgado` o `no_guardado`: no es lo mismo y la pantalla lo dice. */
      motivoSinContenido: string | null;
    }>(`/envios/${fuente}/${id}/contenido`),

  /**
   * La ruta de la planilla, no el archivo.
   *
   * La descarga la hace el navegador, con el MISMO filtro que está en
   * pantalla: lo que se baja es lo que se está viendo.
   */
  rutaDeLaPlanilla: (f: FiltrosDeEnvios = {}) => `/api/envios/exportar.xlsx${parametros(f)}`,

  purga: () =>
    pedir<{ plan: PlanDePurga; corridas: CorridaDePurga[] }>("/envios/purga/simulacion"),
  simularPurga: () => enviarJson<{ plan: PlanDePurga }>("/envios/purga/simular", {}),
  correrPurga: () =>
    enviarJson<{ hecho: PlanDePurga }>("/envios/purga/correr", { confirmado: true }),
};
