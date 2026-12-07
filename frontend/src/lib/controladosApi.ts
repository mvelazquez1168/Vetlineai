import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// MEDICAMENTOS CONTROLADOS — prompt 19 (punto 23 de la cola)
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

export type TipoAsiento =
  | "entrada"
  | "administracion"
  | "dispensa"
  | "desecho"
  | "ajuste"
  | "arqueo";

export interface AsientoDelLibro {
  id: string;
  creadoEn: string;
  tipo: TipoAsiento;
  producto: string;
  sustancia: string | null;
  lote: string | null;
  envase: string | null;
  cantidad: number;
  unidad: string;
  saldo: number;
  responsable: string | null;
  testigo: string | null;
  paciente: string | null;
  documento: string | null;
  formularioOficial: string | null;
  motivo: string | null;
  hash: string;
}

export interface SaldoDelLibro {
  productoId: string;
  producto: string;
  loteId: string | null;
  lote: string | null;
  saldo: number;
  unidad: string;
  ultimoMovimiento: string;
}

export interface IntegridadDelLibro {
  integro: boolean;
  asientos: number;
  rotoEn: { id: string; creadoEn: string; motivo: string } | null;
}

export interface Sustancia {
  id: string;
  nombre: string;
  clase: "psicotropico" | "estupefaciente";
  lista: string | null;
  maximoPorReceta: number | null;
  activa: boolean;
  verificada: boolean;
  verificadaPorNombre: string | null;
  verificadaEn: string | null;
  /** Contra qué norma o documento la verificó esta clínica. */
  verificadaNorma: string | null;
  verificadaNotas: string | null;
  notas: string | null;
  /** `true` si la clínica la creó; las de la lista del país no se editan. */
  propia: boolean;
  productos: number;
}

export interface ConfiguracionControlados {
  paisCodigo: string;
  requiereFormularioOficial: boolean;
  frecuenciaArqueoDias: number;
  diasEnvaseAbierto: number;
  bodegaResguardoId: string | null;
  bodegaResguardoNombre: string | null;
  responsableId: string | null;
  responsableNombre: string | null;
  sustanciasSinVerificar: number;
}

export interface EnvaseAbierto {
  id: string;
  codigo: string;
  productoId: string;
  producto: string;
  loteId: string;
  lote: string;
  contenidoInicial: number;
  contenidoRestante: number;
  unidad: string;
  abiertoEn: string;
  abiertoPorNombre: string | null;
  venceEn: string | null;
  vencido: boolean;
  desechoPendiente: boolean;
}

export interface DesechoPendiente {
  id: string;
  producto: string;
  lote: string | null;
  envaseCodigo: string | null;
  cantidad: number;
  unidad: string;
  motivo: string;
  solicitadoPor: string;
  solicitadoPorNombre: string | null;
  solicitadoEn: string;
}

export interface LineaDeArqueo {
  id: string;
  producto: string;
  lote: string | null;
  envaseCodigo: string | null;
  unidad: string;
  saldoLibro: number;
  contado: number | null;
  diferencia: number | null;
  justificacion: string | null;
  ajustado: boolean;
}

export interface Arqueo {
  id: string;
  estado: "abierto" | "cerrado" | "anulado";
  iniciadoPorNombre: string | null;
  iniciadoEn: string;
  testigoNombre: string | null;
  cerradoEn: string | null;
  lineasConDiferencia: number;
  observaciones: string | null;
  lineas: LineaDeArqueo[];
}

export interface EstadoDelArqueo {
  frecuenciaDias: number;
  ultimoEn: string | null;
  proximoEn: string | null;
  vencido: boolean;
  diasDeAtraso: number;
}

export interface AlertaControlados {
  clase:
    | "arqueo_vencido"
    | "diferencia_en_arqueo"
    | "envase_vencido"
    | "desecho_sin_testigo"
    | "lote_por_vencer"
    | "consumo_fuera_de_rango";
  titulo: string;
  queHacer: string;
  gravedad: "alta" | "media";
  detalle: unknown;
}

export interface LineaPorEntregar {
  recetaItemId: string;
  emitidaEn: string;
  paciente: string | null;
  propietario: string | null;
  medico: string | null;
  producto: string;
  sustancia: string;
  presentacion: string | null;
  cantidadDispensada: number | null;
  formularioOficial: string | null;
  diasDesdeLaReceta: number;
}

export const controladosApi = {
  libro: (filtros: { desde?: string; hasta?: string; productoId?: string; tipo?: string } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtros)) if (v) q.set(k, String(v));
    return pedir<{
      asientos: AsientoDelLibro[];
      saldos: SaldoDelLibro[];
      integridad: IntegridadDelLibro;
    }>(`/controlados/libro${q.toString() ? `?${q}` : ""}`);
  },

  sustancias: (todas = false) =>
    pedir<{ sustancias: Sustancia[]; advertencia: string }>(
      `/controlados/sustancias${todas ? "?todas=1" : ""}`
    ),
  crearSustancia: (datos: {
    nombre: string;
    clase: "psicotropico" | "estupefaciente";
    lista?: string | null;
    maximoPorReceta?: number | null;
    notas?: string | null;
  }) => enviar<{ id: string }>("/controlados/sustancias", "POST", datos),
  guardarSustancia: (id: string, datos: Partial<Sustancia>) =>
    enviar<{ ok: true }>(`/controlados/sustancias/${id}`, "PUT", datos),
  /**
   * `norma` es obligatoria cuando se verifica: el backend rechaza la
   * llamada sin ella. Para quitar la verificación va `verificada: false`
   * y la norma no hace falta.
   */
  verificarSustancia: (
    id: string,
    verificada: boolean,
    norma?: string | null,
    notas?: string | null
  ) =>
    enviar<{ ok: true }>(`/controlados/sustancias/${id}/verificar`, "POST", {
      verificada,
      norma,
      notas,
    }),

  configuracion: () => pedir<ConfiguracionControlados>("/controlados/configuracion"),
  guardarConfiguracion: (datos: Partial<ConfiguracionControlados>) =>
    enviar<ConfiguracionControlados>("/controlados/configuracion", "PUT", datos),

  envases: () => pedir<{ envases: EnvaseAbierto[] }>("/controlados/envases"),
  abrirEnvase: (datos: {
    productoId: string;
    loteId: string;
    presentacionId?: string | null;
    contenidoInicial?: number | null;
    codigo?: string | null;
  }) =>
    enviar<{ id: string; codigo: string; contenido: number; unidad: string; venceEn: string }>(
      "/controlados/envases",
      "POST",
      datos
    ),
  administrar: (
    envaseId: string,
    datos: { dosis: number; via?: string | null; atencionId?: string | null; pacienteId?: string | null }
  ) =>
    enviar<{ restante: number; unidad: string }>(
      `/controlados/envases/${envaseId}/administrar`,
      "POST",
      datos
    ),
  cerrarEnvase: (envaseId: string, datos: { testigoId?: string | null; motivo?: string | null }) =>
    enviar<
      | { cerrado: true; desechado: number; unidad: string }
      | { cerrado: false; desechoPendienteId: string; cantidad: number; unidad: string }
    >(`/controlados/envases/${envaseId}/cerrar`, "POST", datos),

  desechos: () => pedir<{ desechos: DesechoPendiente[] }>("/controlados/desechos"),
  confirmarDesecho: (id: string) =>
    enviar<{ cantidad: number; unidad: string; producto: string }>(
      `/controlados/desechos/${id}/confirmar`,
      "POST",
      {}
    ),
  rechazarDesecho: (id: string, motivo?: string | null) =>
    enviar<{ ok: true }>(`/controlados/desechos/${id}/rechazar`, "POST", { motivo }),

  arqueos: () =>
    pedir<{ arqueos: Array<Omit<Arqueo, "lineas"> & { lineas: number }>; estado: EstadoDelArqueo }>(
      "/controlados/arqueos"
    ),
  abrirArqueo: (observaciones?: string | null) =>
    enviar<Arqueo>("/controlados/arqueos", "POST", { observaciones }),
  verArqueo: (id: string) => pedir<Arqueo>(`/controlados/arqueos/${id}`),
  contar: (arqueoId: string, lineaId: string, contado: number, justificacion?: string | null) =>
    enviar<{ diferencia: number }>(
      `/controlados/arqueos/${arqueoId}/lineas/${lineaId}`,
      "PUT",
      { contado, justificacion }
    ),
  cerrarArqueo: (arqueoId: string, testigoId: string, observaciones?: string | null) =>
    enviar<{ lineas: number; conDiferencia: number; ajustes: number }>(
      `/controlados/arqueos/${arqueoId}/cerrar`,
      "POST",
      { testigoId, observaciones }
    ),

  alertas: () => pedir<{ alertas: AlertaControlados[] }>("/controlados/alertas"),

  porEntregar: () => pedir<{ lineas: LineaPorEntregar[] }>("/controlados/por-entregar"),
  entregar: (recetaItemId: string, datos: { formularioOficial?: string | null } = {}) =>
    enviar<{ producto: string; cantidad: number; unidad: string; formularioOficial: string | null }>(
      `/controlados/por-entregar/${recetaItemId}`,
      "POST",
      datos
    ),
};
