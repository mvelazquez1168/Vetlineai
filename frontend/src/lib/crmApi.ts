import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente de la API del CRM (prompt 03). Tipos y llamadas, nada de
// lógica: qué se puede enviar y qué detalle se muestra lo decide el
// backend, porque es una regla y no una preferencia de pantalla.
// ---------------------------------------------------------------------

function pedir<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}
function json<T>(path: string, metodo: string, cuerpo: unknown): Promise<T> {
  return pedir<T>(path, { method: metodo, body: JSON.stringify(cuerpo) });
}

export interface EventoCrm {
  id: string;
  tipo: string;
  etiqueta: string;
  modulo: string;
  clinico: boolean;
  ocurrido_en: string;
  origen_tabla: string;
  origen_id: string | null;
  origen_existe: boolean;
  resumen: string | null;
  canal: string | null;
  finalidad: string | null;
  nota: string | null;
  persona_nombre: string | null;
  paciente_id: string | null;
  paciente_nombre: string | null;
  propietario_id: string | null;
}

export interface TipoEvento {
  codigo: string;
  etiqueta: string;
  modulo: string;
  clinico: boolean;
}

export interface ConsentimientoCrm {
  canal: "correo" | "whatsapp";
  finalidad: "salud" | "promociones";
  otorgado: boolean;
  actualizado_en: string;
}

export interface CambioConsentimiento {
  canal: string;
  finalidad: string;
  otorgado: boolean;
  fuente: string;
  nota: string | null;
  creado_en: string;
  registrado_por_nombre: string | null;
}

export interface PoliticasCrm {
  horaDesde: string;
  horaHasta: string;
  topePromocionesMes: number;
  ventanaDuplicadoHoras: number;
}



/** Un grupo de fichas que son la misma persona. Desde `98c2b89`. */
export interface GrupoDeClientes {
  clave: string;
  confianza: "alta" | "media" | "baja" | "contradictorio";
  /** Por qué el sistema cree que son el mismo, en castellano. */
  porque: string;
  fichas: Array<{
    id: string;
    nombre: string;
    numeroIdentificacion: string | null;
    telefono: string | null;
    email: string | null;
    direccion: string | null;
    pacientes: number;
    ventas: number;
    creadoEn: string;
  }>;
  /** Cuántas ventas sin ficha se destrabarían al unir el grupo. */
  ventasPorEnlazar: number;
  /** Cuál propone el sistema que quede: la que más historia tiene. */
  sugeridaId: string;
}

/**
 * Lo que devuelve CADA unión del grupo. El endpoint une de a una contra
 * la que queda, así que el grupo trae un resultado por ficha absorbida.
 */
export interface ResultadoDeUnificacion {
  unificacionId?: string;
  sobrevivienteId: string;
  absorbidoId: string;
  /** Cuántas filas se movieron, por tabla. Solo las que movieron algo. */
  movido: Record<string, number>;
  /** Lo que hubo que resolver, en castellano. */
  conflictos: string[];
}

export interface PacienteDelGrupo {
  id: string;
  nombre: string;
  numeroExpediente: number | null;
  especie: string | null;
  estado: string;
  creadoEn: string;
  atenciones: number;
  casos: number;
  puntaje: number;
}

export interface GrupoDePacientes {
  propietarioId: string;
  propietarioNombre: string;
  grupo: PacienteDelGrupo[];
}

export const crmApi = {
  // ------------------------------------------------------------------
  // DUPLICADOS Y FUSIÓN (anexo 07-03, B1).
  // ------------------------------------------------------------------
  // LOS PARES DE CLIENTES YA NO SE PIDEN DESDE NINGUNA PANTALLA. Se
  // quitó el envoltorio en vez de dejarlo sin uso: dos caminos que
  // contestan «quiénes están repetidos» con criterios distintos es la
  // misma falta que dos fuentes para un dato. La ruta
  // `GET /crm/duplicados/clientes` sigue viva en el backend y hoy no la
  // consume nadie: queda anotada para borrarla, no se toca de noche.
  // LOS GRUPOS DE CLIENTES, no los pares. El backend está desplegado
  // desde `98c2b89` y no tenía pantalla: tres fichas de la misma persona
  // se veían como tres pares sueltos, y unirlas de a dos deja la tercera
  // apuntando a una ficha ya absorbida.
  duplicadosClientesGrupos: () =>
    pedir<{ grupos: GrupoDeClientes[]; enEspera: Array<{ nombre: string; motivo: string }> }>(
      "/crm/duplicados/clientes/grupos"
    ),
  unirGrupoDeClientes: (d: {
    sobrevivienteId: string;
    absorbidosIds: string[];
    elegido?: Record<string, unknown>;
  }) =>
    json<{ unidas: number; detalle: ResultadoDeUnificacion[] }>(
      "/crm/duplicados/clientes/unir-grupo",
      "POST",
      d
    ),
  duplicadosPacientes: (propietarioId?: string) =>
    pedir<{ grupos: GrupoDePacientes[] }>(
      `/crm/duplicados/pacientes${propietarioId ? `?propietario=${propietarioId}` : ""}`
    ),
  unificaciones: () =>
    pedir<{
      unificaciones: Array<{
        id: string;
        entidad: string;
        sobreviviente_id: string;
        sobreviviente_nombre: string;
        absorbido_nombre: string;
        hecho_en: string;
        hecho_por_nombre: string | null;
      }>;
    }>("/crm/unificaciones"),
  /**
   * «No son la misma persona» (cola C, punto 18). Guarda el par para que
   * la pantalla no lo vuelva a sugerir. No mueve ningun dato.
   */
  descartarDuplicado: (entidad: "clientes" | "pacientes", d: { ids: string[]; motivo?: string }) =>
    json<{ descartados: number }>(`/crm/duplicados/${entidad}/descartar`, "POST", d),
  unificar: (
    entidad: "clientes" | "pacientes",
    d: { sobrevivienteId: string; absorbidoId: string; elegido?: Record<string, unknown> }
  ) =>
    json<{
      sobrevivienteId: string;
      absorbidoId: string;
      movido: Record<string, number>;
      conflictos: string[];
    }>(`/crm/unificar/${entidad}`, "POST", d),

  tipos: () => pedir<{ tipos: TipoEvento[] }>("/crm/tipos-evento"),

  lineaDeCliente: (propietarioId: string, filtros: Record<string, string> = {}) => {
    const q = new URLSearchParams(
      Object.entries(filtros).filter(([, v]) => v) as [string, string][]
    );
    return pedir<{ eventos: EventoCrm[] }>(
      `/crm/clientes/${propietarioId}/linea?${q.toString()}`
    );
  },

  lineaDePaciente: (pacienteId: string) =>
    pedir<{ eventos: EventoCrm[] }>(`/crm/pacientes/${pacienteId}/linea`),

  agregarNota: (propietarioId: string, texto: string, pacienteId?: string) =>
    json<{ id: string }>(`/crm/clientes/${propietarioId}/notas`, "POST", { texto, pacienteId }),

  consentimientos: (propietarioId: string) =>
    pedir<{
      consentimientos: ConsentimientoCrm[];
      historial: CambioConsentimiento[];
      preferencias: {
        canalPreferido: "correo" | "whatsapp" | null;
        horaDesde: string | null;
        horaHasta: string | null;
      };
      politicas: PoliticasCrm;
    }>(`/crm/clientes/${propietarioId}/consentimientos`),

  guardarConsentimiento: (
    propietarioId: string,
    d: { canal: string; finalidad: string; otorgado: boolean; nota?: string }
  ) => json<{ cambio: boolean }>(`/crm/clientes/${propietarioId}/consentimientos`, "PUT", d),

  guardarPreferencias: (propietarioId: string, d: Record<string, unknown>) =>
    json<{ guardado: true }>(`/crm/clientes/${propietarioId}/preferencias`, "PUT", d),

  puedeEnviar: (propietarioId: string, q: Record<string, string> = {}) =>
    pedir<{
      puede: boolean;
      motivo?: string;
      explicacion?: string;
      canal: string;
      destino?: string;
      /** El canal usado NO es el que el cliente prefiere (anexo 07-03, B4). */
      canalAlternativo?: boolean;
    }>(`/crm/clientes/${propietarioId}/puede-enviar?${new URLSearchParams(q).toString()}`),

  politicas: () => pedir<PoliticasCrm>("/crm/politicas"),
  guardarPoliticas: (d: Partial<PoliticasCrm>) => json<PoliticasCrm>("/crm/politicas", "PUT", d),

  /** La respuesta de un cliente. Con el proveedor simulado, para probar. */
  simularRespuesta: (d: { canal: string; remitente: string; texto: string }) =>
    json<{ respuestaId: string; accion: string | null; propietarioId: string | null }>(
      "/crm/respuestas",
      "POST",
      d
    ),
};
