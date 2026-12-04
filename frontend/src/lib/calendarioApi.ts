import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente del calendario externo (prompt 05, §3 y §4).
//
// NINGUNA de estas funciones recibe una persona: todas son sobre la
// propia. Es la regla del §5 —«nadie conecta ni desconecta la cuenta de
// otra persona»— y acá se ve: si el cliente no puede nombrar a otro, la
// pantalla no puede ofrecerlo por error.
// ---------------------------------------------------------------------

function pedir<T>(path: string, init?: RequestInit): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken(), ...init });
}

export interface ConexionDeCalendario {
  id: string;
  personaId: string;
  personaNombre: string;
  proveedor: string;
  cuenta: string | null;
  calendarioId: string | null;
  estado: "conectado" | "con_errores" | "desconectado";
  ultimoError: string | null;
  ultimaSyncEn: string | null;
  ultimaReconciliacionEn: string | null;
  incluirCliente: boolean;
  avisosPush: boolean;
  /**
   * Cuándo llegó el último aviso instantáneo del proveedor.
   *
   * Distinto de `ultimaSyncEn`, que también la refresca la revisión de
   * cada dos minutos: por eso la pantalla muestra las dos.
   */
  ultimoAvisoPushEn: string | null;
  pendientesEnCola: number;
}

export interface MiCalendario {
  proveedor: string;
  /** El sistema está corriendo contra el calendario simulado. Se dice en la pantalla. */
  simulado: boolean;
  disponible: boolean;
  falta: string | null;
  conexion: ConexionDeCalendario | null;
}

export interface EstadoDeCalendarios {
  proveedor: string;
  simulado: boolean;
  /** Si los avisos push son posibles en este ambiente (hacen falta HTTPS y dominio verificado). */
  avisosPushPosibles: boolean;
  conexiones: ConexionDeCalendario[];
  bitacora: Array<{
    id: string;
    tipo: string;
    detalle: string | null;
    creado_en: string;
    persona: string | null;
  }>;
}

export const calendarioApi = {
  mio: () => pedir<MiCalendario>("/calendario/mio"),
  conectar: () => pedir<{ url: string }>("/calendario/mio/conectar", { method: "POST" }),
  callback: (codigo: string, estado: string) =>
    pedir<{ ok: boolean; conexionId: string }>("/calendario/mio/callback", {
      method: "POST",
      body: JSON.stringify({ codigo, estado }),
    }),
  calendarios: () =>
    pedir<{ calendarios: Array<{ id: string; nombre: string; principal: boolean }> }>(
      "/calendario/mio/calendarios"
    ),
  configurar: (datos: { calendarioId?: string; incluirCliente?: boolean }) =>
    pedir<{ conexion: ConexionDeCalendario | null }>("/calendario/mio", {
      method: "PATCH",
      body: JSON.stringify(datos),
    }),
  desconectar: () =>
    pedir<{ desconectada: boolean }>("/calendario/mio", { method: "DELETE" }),
  sincronizar: () =>
    pedir<{
      aplicados: number;
      rechazados: number;
      bloques: number;
      avisos: Array<{ citaId: string | null; motivo: string }>;
    }>("/calendario/mio/sincronizar", { method: "POST" }),

  estado: () => pedir<EstadoDeCalendarios>("/calendario/estado"),
  reconciliar: (conexionId: string) =>
    pedir<{ faltaban: number; sobraban: number; desalineados: number; detalle: string[] }>(
      `/calendario/estado/${conexionId}/reconciliar`,
      { method: "POST" }
    ),
};
