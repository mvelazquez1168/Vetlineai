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

// ---------------------------------------------------------------------
// LO QUE SE ENVIARÍA — la vista previa del lunes 14
// ---------------------------------------------------------------------
//
// La otra mitad del registro: acá está lo que VA A SALIR y arriba lo que
// YA SALIÓ. Los dos con el mismo permiso y la misma exportación.
//
// NINGÚN CRITERIO SE REPITE ACÁ. El servidor devuelve, por cliente, qué
// le pasa a su mensaje y por qué, en la frase que va a quedar en el
// registro; la pantalla la muestra tal cual.
// ---------------------------------------------------------------------

export type SuerteDelMensaje = "sale" | "sale_mas_tarde" | "pospuesto" | "no_sale";

export interface FilaDeVistaPrevia {
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  suerte: SuerteDelMensaje;
  canal: "correo" | "whatsapp" | "push";
  destino: string | null;
  porQue: string;
  motivo: string | null;
  dosis: number;
  mascotas: Array<{
    nombre: string;
    pendientes: Array<{ tipo: string; frase: string; fecha: string; vencido: boolean }>;
  }>;
  fechaMasCercana: string;
  tramo: "vencido" | "vence_pronto";
  tanda: number;
}

export interface VistaPreviaDelEnvio {
  hoy: string;
  filas: FilaDeVistaPrevia[];
  resumen: {
    mensajes: number;
    mascotas: number;
    dosis: number;
    porCanal: Array<{ canal: string; n: number }>;
    pospuestos: number;
    fuera: Array<{ motivo: string; n: number }>;
  };
  duenosPorDia: number;
  /** De qué tanda habla esta vista — pedido de Miguel del 16/12. */
  tanda: {
    fecha: string;
    esHoy: boolean;
    enviadosHoy: number;
    ultimoEnvioHoy: string | null;
    proximoEnvio: string;
    horaDeSalida: number;
  };
  tope: { activo: boolean; diasEntreMensajes: number };
  interruptores: {
    vacunacionActivo: boolean;
    diasAvisoVacunacion: number;
    desparasitacionActivo: boolean;
    diasAvisoDesparasitacion: number;
    /** El tercer tipo, desde la 313. Ver el comentario en vistaPrevia.ts. */
    limpiezaDentalActivo: boolean;
    diasAvisoLimpiezaDental: number;
  };
}

export interface MensajeDeEjemplo {
  propietarioId: string;
  cliente: string;
  destino: string | null;
  canal: string;
  asunto: string;
  html: string;
  texto: string;
  contenido: string;
  suerte: SuerteDelMensaje;
  porQue: string;
  enlaceDeBajaDeMuestra: string;
}

export interface ResultadoDePrueba {
  enviado: boolean;
  simulado: boolean;
  destino: string;
  asunto: string;
  motivo: string | null;
}

export const vistaPreviaApi = {
  /** `hoy` en blanco = el día de hoy en la zona de la clínica. */
  cargar: (hoy?: string) =>
    pedir<VistaPreviaDelEnvio>(
      hoy ? `/envios/vista-previa?hoy=${encodeURIComponent(hoy)}` : "/envios/vista-previa"
    ),
  mensaje: (propietarioId: string) =>
    pedir<MensajeDeEjemplo>(`/envios/vista-previa/${propietarioId}/mensaje`),
  prueba: (propietarioId: string, a: string) =>
    enviarJson<ResultadoDePrueba>(`/envios/vista-previa/${propietarioId}/prueba`, { a }),
  rutaDeLaPlanilla: () => "/api/envios/vista-previa.xlsx",
};
