import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente de la migración desde Digital Vet — prompt 21 §8.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, { method: "POST", token: getStoredToken(), body: JSON.stringify(body) });
}

export interface ResumenDeCola {
  clave: string;
  etiqueta: string;
  explicacion: string;
  pendientes: number;
  resueltos: number;
}

export interface FilaPendiente {
  id: string;
  cola: string;
  entidad: string;
  origenId: string | null;
  destinoId: string | null;
  destinoNombre: string | null;
  detalle: string;
  candidatos: Array<Record<string, unknown>>;
  estado: string;
  creadoEn: string;
  /**
   * El cambio de dueño que esta fila resolvió, si todavía se puede
   * deshacer (7 días). `null` = no hay nada que deshacer.
   */
  cambioDeshacibleId: string | null;
  /** Por qué se cerró. Otro dato que `detalle`, que dice por qué estaba pendiente. */
  motivoResolucion: string | null;
  /** Quién la cerró. `null` = la cerró el sistema. */
  resueltoPor: string | null;
  resueltoEn: string | null;
}

export interface EstadoMigracion {
  migracionEnCurso: boolean;
  activadaEn: string | null;
  liberadaEn: string | null;
  liberadaPor: string | null;
  lotes: Array<{
    id: string;
    etapa: string;
    modo: string;
    archivos: string[];
    empezadoEn: string;
    terminadoEn: string | null;
    resumen: Record<string, unknown>;
  }>;
  importados: { clientes: number; pacientes: number; servicios: number };
  alcanzablesPorCorreo: number;
  pendientesSinResolver: number;
}

export const migracionApi = {
  estado: () => pedir<EstadoMigracion>("/migracion/estado"),
  colas: () => pedir<{ colas: ResumenDeCola[] }>("/migracion/colas"),
  cola: (clave: string, resueltos = false) =>
    pedir<{ filas: FilaPendiente[] }>(
      `/migracion/colas/${encodeURIComponent(clave)}${resueltos ? "?resueltos=1" : ""}`
    ),
  resolver: (id: string, estado: "resuelto" | "descartado") =>
    enviarJson<{ ok: true }>(`/migracion/pendientes/${id}/resolver`, { estado }),
  asignarDueno: (id: string, propietarioId: string) =>
    // Devuelve el id del cambio: es lo que la pantalla necesita para
    // ofrecer «Deshacer» en el aviso inmediato.
    enviarJson<{ ok: true; cambioId: string; pacienteNombre: string }>(
      `/migracion/pendientes/${id}/asignar-dueno`,
      { propietarioId }
    ),
  // `confirmado` viaja en el cuerpo porque el backend lo exige: ver el
  // comentario del endpoint. No es una formalidad del cliente.
  liberarEnvios: () => enviarJson<{ ok: true }>("/migracion/envios/liberar", { confirmado: true }),
  apagarEnvios: () => enviarJson<{ ok: true }>("/migracion/envios/apagar", {}),
};
