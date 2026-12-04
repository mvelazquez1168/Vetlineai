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
  /** Las tres últimas consultas de la mascota, para reconocerla. */
  ultimasConsultas: string[];
  /** Los candidatos en palabras. Reemplaza al `JSON.stringify` de antes. */
  candidatosLegibles: Array<{ id: string | null; texto: string; origen: string | null }>;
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

// ---------------------------------------------------------------------
// VACUNAS Y DESPARASITACIONES POR ASIGNAR — secciones 1 y 2
// ---------------------------------------------------------------------

export interface MascotaCandidata {
  pacienteId: string;
  nombre: string;
  especie: string | null;
  edadAnios: number | null;
}

export interface AplicacionPorAsignar {
  pendienteId: string;
  tipo: "vacunacion" | "desparasitacion";
  subtipo: string | null;
  producto: string;
  fecha: string;
  propietarioId: string;
  cliente: string;
  documento: string | null;
  porQue: string;
  candidatas: MascotaCandidata[];
}

export interface ColaDeAplicaciones {
  filas: AplicacionPorAsignar[];
  recientes: number;
  antiguas: number;
  mesesDelFiltro: number;
  /**
   * Las filas de la MISMA cola que no son aplicaciones: estudios de
   * laboratorio cuya muestra no se pudo ligar a una mascota. Se dicen
   * para que el número de la cola cuadre con lo que la pantalla muestra.
   */
  estudiosSinMascota: number;
  motivos: Array<{ clave: string; etiqueta: string }>;
}

export interface ClienteSinMascota {
  propietarioId: string;
  cliente: string;
  telefono: string | null;
  email: string | null;
  aplicaciones: number;
  masReciente: string;
  productos: string[];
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
    enviarJson<{
      ok: true;
      cambioId: string;
      pacienteNombre: string;
      /** Sección 4: las del cliente nuevo que siguen esperando mascota. */
      aplicacionesPorAsignarDelCliente: number;
    }>(
      `/migracion/pendientes/${id}/asignar-dueno`,
      { propietarioId }
    ),
  // `confirmado` viaja en el cuerpo porque el backend lo exige: ver el
  // comentario del endpoint. No es una formalidad del cliente.
  liberarEnvios: () => enviarJson<{ ok: true }>("/migracion/envios/liberar", { confirmado: true }),
  apagarEnvios: () => enviarJson<{ ok: true }>("/migracion/envios/apagar", {}),

  // --- Las aplicaciones por asignar -------------------------------
  aplicaciones: (todas = false) =>
    pedir<ColaDeAplicaciones>(`/migracion/aplicaciones${todas ? "?todas=1" : ""}`),
  clientesSinMascota: (todas = false) =>
    pedir<{ clientes: ClienteSinMascota[] }>(
      `/migracion/clientes-sin-mascota${todas ? "?todas=1" : ""}`
    ),
  asignarAplicaciones: (pendientes: string[], pacienteId: string) =>
    enviarJson<{ asignadas: number }>("/migracion/aplicaciones/asignar", {
      pendientes,
      pacienteId,
    }),
  descartarAplicacion: (pendienteId: string, motivo: string, nota?: string | null) =>
    enviarJson<{ ok: true }>("/migracion/aplicaciones/descartar", {
      pendienteId,
      motivo,
      nota: nota ?? null,
    }),
  crearMascotaYAsignar: (datos: {
    propietarioId: string;
    nombre: string;
    especie: string;
    sexo?: string | null;
    razaId?: string | null;
    pendientes: string[];
  }) =>
    enviarJson<{ pacienteId: string; asignadas: number }>(
      "/migracion/aplicaciones/crear-mascota",
      datos
    ),
  /** «Marcar como resuelto» a mano, con su motivo (sección 3). */
  marcar: (id: string, estado: "resuelto" | "descartado", nota?: string | null) =>
    enviarJson<{ ok: true }>(`/migracion/pendientes/${id}/marcar`, {
      estado,
      nota: nota ?? null,
    }),
};
