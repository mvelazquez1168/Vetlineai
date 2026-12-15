import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// LA BANDEJA DE WHATSAPP — prompt 20 (punto 12 de la cola)
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviar<T>(path: string, metodo: string, cuerpo?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: metodo,
    token: getStoredToken(),
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
}

export interface EnvioDeWhatsApp {
  id: string;
  tipo: string;
  prioridad: number;
  estado: "pendiente" | "abierto" | "enviado" | "omitido" | "vencido";
  cliente: string;
  clienteId: string;
  mascota: string | null;
  pacienteId: string | null;
  telefonoE164: string | null;
  texto: string;
  /** `true` si recepción cambió el texto antes de mandarlo. */
  editado: boolean;
  programadoPara: string;
  venceEn: string;
  abiertoPor: string | null;
  abiertoPorNombre: string | null;
  abiertoEn: string | null;
  enviadoEn: string | null;
  resultado: string | null;
  motivoOmision: string | null;
}

export interface Bandeja {
  filas: EnvioDeWhatsApp[];
  porTipo: Array<{ tipo: string; cuantos: number }>;
  motivos: ReadonlyArray<{ codigo: string; etiqueta: string }>;
  /**
   * Si la clínica tiene el canal encendido. Una bandeja vacía con el
   * canal apagado no es «no hay nada que despachar hoy».
   */
  canalActivo: boolean;
}

export interface ConfiguracionDeTipoWa {
  tipo: string;
  /** Lo que la clínica eligió para este tipo. */
  canal: "correo" | "whatsapp_asistido" | "ambos";
  /** Por dónde sale hoy: «correo» en todos mientras el canal esté apagado. */
  canalEfectivo: "correo" | "whatsapp_asistido" | "ambos";
  prioridad: number;
  topeDiario: number;
  venceEnHoras: number;
  categoria: "servicio" | "promocional";
  plantilla: string | null;
}

export interface ConfiguracionWa {
  tipos: ConfiguracionDeTipoWa[];
  clinica: {
    numero: string | null;
    codigo: string | null;
    pais: string | null;
    /** El interruptor del canal, apagado hasta que la clínica lo encienda. */
    activo: boolean;
  };
  variables: ReadonlyArray<{ clave: string; que: string }>;
  plantillasPorOmision: Record<string, string>;
}

export const whatsappApi = {
  bandeja: (todos = false) => pedir<Bandeja>(`/whatsapp/bandeja${todos ? "?todos=1" : ""}`),

  /** Toma el envío y devuelve el enlace `wa.me`. Cambia el estado. */
  abrir: (id: string) =>
    enviar<{ enlace: string; texto: string; telefonoE164: string }>(
      `/whatsapp/envios/${id}/abrir`,
      "POST",
      {}
    ),

  marcarEnviado: (id: string) =>
    enviar<{ ok: true }>(`/whatsapp/envios/${id}/enviado`, "POST", {}),

  noSeEnvio: (id: string) =>
    enviar<{ ok: true }>(`/whatsapp/envios/${id}/no-se-envio`, "POST", {}),

  omitir: (id: string, motivo: string, nota?: string | null) =>
    enviar<{ ok: true }>(`/whatsapp/envios/${id}/omitir`, "POST", { motivo, nota: nota ?? null }),

  editarTexto: (id: string, texto: string) =>
    enviar<{ ok: true }>(`/whatsapp/envios/${id}/texto`, "PATCH", { texto }),

  registrarResultado: (id: string, resultado: string) =>
    enviar<{ ok: true }>(`/whatsapp/envios/${id}/resultado`, "POST", { resultado }),

  configuracion: () => pedir<ConfiguracionWa>("/whatsapp/configuracion"),

  guardarTipo: (tipo: string, datos: Partial<ConfiguracionDeTipoWa>) =>
    enviar<ConfiguracionDeTipoWa>(`/whatsapp/configuracion/${tipo}`, "PUT", datos),

  guardarClinica: (numero: string | null, codigoPais: string | null, asistidoActivo = false) =>
    enviar<{ ok: true }>("/whatsapp/configuracion", "PUT", {
      numero,
      codigoPais,
      asistidoActivo,
    }),

  vistaPrevia: (plantilla: string) =>
    enviar<{
      texto: string;
      caracteres: number;
      enlaceDeEjemplo: string;
      /** `false` cuando la plantilla no se resuelve NI con datos de ejemplo. */
      seEnviaria: boolean;
      motivo: string | null;
      /** Las variables sin dato: se nombran para poder sacarlas o llenarlas. */
      variablesQueFaltan: string[];
      /** Las que ni existen en el catálogo: la plantilla está mal escrita. */
      variablesDesconocidas: string[];
    }>("/whatsapp/vista-previa", "POST", { plantilla }),

  metricas: (desde: string, hasta: string) =>
    pedir<{
      porTipo: Array<{
        tipo: string;
        creados: number;
        enviados: number;
        omitidos: number;
        vencidos: number;
        minutosPromedioHastaEnviar: number | null;
      }>;
      porMotivoDeOmision: Array<{ motivo: string; cuantos: number }>;
      porResultado: Array<{ resultado: string; cuantos: number }>;
      porPersona: Array<{ persona: string; enviados: number }>;
    }>(`/whatsapp/metricas?desde=${desde}&hasta=${hasta}`),
};
