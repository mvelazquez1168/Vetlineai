import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Las vacunas por vencer y su revisión — #151.
//
// La tarjeta «Vacunas por vencer» de Inicio y de Pacientes mostraba un
// número y llevaba al fichero de pacientes SIN FILTRAR: con 925 en
// Medicavet, un número que nadie puede abrir. Este es el cliente de la
// lista que está detrás, y de las tres decisiones que la clínica puede
// tomar sobre cada fila antes de que salga un correo.
// ---------------------------------------------------------------------

export type EstadoDeRevision =
  | "aceptada"
  | "aceptada_por_omision"
  | "por_revisar"
  | "eliminada";

export type MotivoDeEliminacion =
  | "ya_vacunado_en_otro_lugar"
  | "fallecido"
  | "ya_no_es_cliente"
  | "no_aplica"
  | "duplicado";

/** Cómo se lee cada motivo. Uno solo, para la lista y para el modal. */
export const MOTIVOS: Array<{ valor: MotivoDeEliminacion; etiqueta: string }> = [
  { valor: "ya_vacunado_en_otro_lugar", etiqueta: "Ya vacunado en otro lugar" },
  { valor: "fallecido", etiqueta: "Falleció" },
  { valor: "ya_no_es_cliente", etiqueta: "Ya no es cliente" },
  { valor: "no_aplica", etiqueta: "No aplica" },
  { valor: "duplicado", etiqueta: "Duplicado de la importación" },
];

export const ESTADOS: Array<{ valor: EstadoDeRevision; etiqueta: string }> = [
  { valor: "aceptada", etiqueta: "Aceptadas a mano" },
  { valor: "aceptada_por_omision", etiqueta: "Aceptadas por omisión" },
  { valor: "por_revisar", etiqueta: "Por revisar" },
  { valor: "eliminada", etiqueta: "Eliminadas de la lista" },
];

export const ANTIGUEDADES = [
  { valor: "proximas", etiqueta: "Vencen en los próximos 30 días" },
  { valor: "1_90", etiqueta: "Vencidas hace 1 a 90 días" },
  { valor: "91_365", etiqueta: "Vencidas hace 91 a 365 días" },
  { valor: "mas_1_ano", etiqueta: "Vencidas hace más de un año" },
];

export interface VacunaPorVencer {
  cuidadoId: string;
  pacienteId: string;
  paciente: string;
  especie: string | null;
  propietarioId: string;
  cliente: string;
  telefono: string | null;
  email: string | null;
  vacuna: string | null;
  fecha: string;
  /** Positivo si ya pasó; negativo si todavía no vence. */
  diasVencida: number;
  ultimaVisita: string | null;
  clienteVinoEn12Meses: boolean;
  estadoRevision: EstadoDeRevision;
  motivo: MotivoDeEliminacion | null;
  revisadoPor: string | null;
  revisadoEn: string | null;
}

export interface PaginaDeVacunas {
  filas: VacunaPorVencer[];
  total: number;
  contadores: {
    aceptadas: number;
    porRevisar: number;
    eliminadas: number;
    /** El corte vigente, para poder explicarlo en pantalla. */
    diasCorte: number;
  };
}

export interface FiltrosDeVacunas {
  antiguedad?: string;
  estado?: EstadoDeRevision | "";
  especie?: string;
  vino?: boolean;
  pagina?: number;
}

export const preventivosApi = {
  vacunasPorVencer: (f: FiltrosDeVacunas = {}) => {
    const cola = new URLSearchParams();
    if (f.antiguedad) cola.set("antiguedad", f.antiguedad);
    if (f.estado) cola.set("estado", f.estado);
    if (f.especie) cola.set("especie", f.especie);
    // «1» explícito: el backend no acepta la cadena vacía como falso.
    if (f.vino) cola.set("vino", "1");
    if (f.pagina && f.pagina > 1) cola.set("pagina", String(f.pagina));
    const q = cola.toString();
    return apiFetch<PaginaDeVacunas>(`/preventivos/vacunas-por-vencer${q ? `?${q}` : ""}`, {
      token: getStoredToken(),
    });
  },
  revisar: (d: {
    cuidadoIds: string[];
    accion: "aceptar" | "eliminar";
    motivo?: MotivoDeEliminacion;
    motivoFecha?: string | null;
    nota?: string | null;
  }) =>
    apiFetch<{ revisadas: number }>("/preventivos/revision", {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify(d),
    }),
  registrarAplicada: (cuidadoId: string, d: { fechaAplicacion?: string; lote?: string } = {}) =>
    apiFetch<{ id: string; proxima: string }>(`/preventivos/${cuidadoId}/aplicada`, {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify(d),
    }),
};
