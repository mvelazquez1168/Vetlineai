import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// LA APP DEL CLIENTE, DESDE EL LADO DE LA CLÍNICA — fase 2.
//
// Archivo propio y no dentro de `expedienteApi.ts`: lo que hay acá no es
// el expediente, es qué parte del expediente puede ver el cliente. Son
// dos preguntas distintas y mezclarlas haría que la pantalla que publica
// importe de un módulo que habla de diagnósticos.
//
// NO CONFUNDIR CON `src/cliente/apiCliente.ts`, que es el módulo de la
// APP del cliente y manda un token de cliente. Este manda el token del
// personal, como cualquier otra pantalla de la clínica.
// ---------------------------------------------------------------------

function pedir<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}

function enviar<T>(path: string, metodo: string, cuerpo?: unknown): Promise<T> {
  return pedir<T>(path, {
    method: metodo,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
}

export type TipoPublicable = "informe" | "documento" | "resultado";

export interface PiezaPublicable {
  id: string;
  tipo: TipoPublicable;
  referenciaId: string;
  titulo: string;
  fecha: string | null;
  estado: "borrador" | "publicado" | "retenido";
  publicadoEn: string | null;
  publicadoNombre: string | null;
  retiradoEn: string | null;
  notaInterna: string | null;
  vistoEn: string | null;
}

export interface InformeParaElCliente {
  id: string;
  atencionId: string;
  pacienteId: string;
  queEncontramos: string;
  queHacemos: string;
  cuandoLlamar: string;
  proximoControl: string;
  generadoConIa: boolean;
  revisadoNombre: string | null;
}

export interface ConfigDeSeguimiento {
  tipoConsulta: string;
  activo: boolean;
  dias: number;
}

// ---------------------------------------------------------------------
// FASE 3 · RESERVAS EN LÍNEA Y LA BANDEJA DE SOLICITUDES
// ---------------------------------------------------------------------

export interface ConfigDeReservas {
  activo: boolean;
  modo: "automatica" | "solicitud";
  antelacionMinimaHoras: number;
  diasAFuturo: number;
  ventanaCancelacionHoras: number;
  retencionMinutos: number;
  maxPendientesPorCliente: number;
}

export interface FranjaDeReserva {
  id?: string;
  medicoId: string | null;
  diaSemana: number;
  desde: string;
  hasta: string;
}

export interface ServicioDeReserva {
  id: string;
  tipo_cita_id: string;
  tipo_cita: string;
  etiqueta: string;
  indicaciones: string | null;
  duracion_minutos: number | null;
  duracion_efectiva: number;
  activo: boolean;
  orden: number;
  medicos: Array<{ id: string; nombre: string }> | null;
  franjas: FranjaDeReserva[] | null;
}

export interface PanelDeReservas {
  configuracion: ConfigDeReservas;
  servicios: ServicioDeReserva[];
  tiposDisponibles: Array<{ id: string; nombre: string; duracion_minutos: number }>;
  medicos: Array<{ id: string; nombre: string }>;
}

export interface SolicitudEnBandeja {
  id: string;
  cliente: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  fecha: string;
  hora: string;
  duracionMinutos: number;
  notaCliente: string | null;
  estado: string;
  retenerHasta: string;
  creadoEn: string;
}

export const appClienteReservasApi = {
  panel: () => pedir<PanelDeReservas>(`/app-cliente/admin/reservas`),

  guardar: (c: Partial<ConfigDeReservas>) =>
    enviar<{ configuracion: ConfigDeReservas }>(`/app-cliente/admin/reservas`, "PUT", c),

  agregarServicio: (datos: {
    tipoCitaId: string;
    etiqueta: string;
    indicaciones?: string | null;
    duracionMinutos?: number | null;
  }) => enviar<{ id: string }>(`/app-cliente/admin/reservas/servicios`, "POST", datos),

  quitarServicio: (id: string) =>
    enviar<{ ok: true }>(`/app-cliente/admin/reservas/servicios/${id}`, "DELETE"),

  guardarMedicos: (id: string, medicos: string[]) =>
    enviar<{ ok: true }>(`/app-cliente/admin/reservas/servicios/${id}/medicos`, "PUT", { medicos }),

  guardarFranjas: (id: string, franjas: FranjaDeReserva[]) =>
    enviar<{ ok: true }>(`/app-cliente/admin/reservas/servicios/${id}/franjas`, "PUT", { franjas }),

  solicitudes: (todas = false) =>
    pedir<{ solicitudes: SolicitudEnBandeja[] }>(
      `/app-cliente/admin/solicitudes${todas ? "?todas=1" : ""}`
    ),

  contestar: (
    id: string,
    accion: "confirmar" | "rechazar" | "proponer",
    cuerpo: { motivo?: string | null; fecha?: string; hora?: string; nota?: string | null } = {}
  ) => enviar<{ ok: true }>(`/app-cliente/admin/solicitudes/${id}/${accion}`, "POST", cuerpo),
};

export const appClienteExpedienteApi = {
  panel: (pacienteId: string) =>
    pedir<{ piezas: PiezaPublicable[] }>(`/app-cliente/admin/panel/${pacienteId}`),

  informe: (atencionId: string) =>
    pedir<{ informe: InformeParaElCliente; publicacion: PiezaPublicable | null }>(
      `/app-cliente/admin/atenciones/${atencionId}/informe`
    ),

  guardarInforme: (
    atencionId: string,
    texto: {
      queEncontramos: string;
      queHacemos: string;
      cuandoLlamar: string;
      proximoControl: string;
    }
  ) =>
    enviar<{ informe: InformeParaElCliente }>(
      `/app-cliente/admin/atenciones/${atencionId}/informe`,
      "PUT",
      texto
    ),

  generarBorrador: (atencionId: string) =>
    enviar<{ informe: InformeParaElCliente; aviso: string }>(
      `/app-cliente/admin/atenciones/${atencionId}/informe/borrador`,
      "POST"
    ),

  cambiarPublicacion: (
    tipo: TipoPublicable,
    referenciaId: string,
    accion: "publicar" | "retirar" | "retener",
    motivo?: string | null
  ) =>
    enviar<{ publicacion: PiezaPublicable }>(
      `/app-cliente/admin/publicaciones/${tipo}/${referenciaId}`,
      "POST",
      { accion, motivo }
    ),

  compartirDocumento: (archivoId: string, publicar = true) =>
    enviar<{ publicacion: PiezaPublicable }>(
      `/app-cliente/admin/documentos/${archivoId}`,
      "POST",
      { publicar }
    ),

  publicarResultado: (interpretacionId: string, publicar = true) =>
    enviar<{ publicacion: PiezaPublicable }>(
      `/app-cliente/admin/resultados/${interpretacionId}`,
      "POST",
      { publicar }
    ),

  seguimiento: () =>
    pedir<{ tipos: string[]; configuracion: ConfigDeSeguimiento[] }>(
      `/app-cliente/admin/seguimiento`
    ),

  guardarSeguimiento: (tipoConsulta: string, activo: boolean, dias: number) =>
    enviar<{ configuracion: ConfigDeSeguimiento[] }>(
      `/app-cliente/admin/seguimiento`,
      "PUT",
      { tipoConsulta, activo, dias }
    ),
};
