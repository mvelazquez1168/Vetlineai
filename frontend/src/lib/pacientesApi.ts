import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";
import { ClienteParecido, PosibleDuplicado } from "./propietariosApi";

// ---------------------------------------------------------------------
// vetline-clinic-01, punto 3.3 — la ficha del paciente y su listado.
//
// Distinto de `workspaceApi.listarPacientes`, que sigue existiendo para
// el typeahead del wizard de casos (devuelve TODOS los pacientes, sin
// paginar, y solo para rol médico). Este es el equivalente de
// `propietariosApi`: pantalla de listado paginada + ficha, para médico y
// admin de clínica.
// ---------------------------------------------------------------------

export type SexoPaciente = "macho" | "hembra";
export type EstadoReproductivo = "entero" | "castrado" | "desconocido";

export type EstadoPaciente =
  | "activo"
  | "fallecido"
  | "extraviado"
  | "transferido"
  | "baja_otro";

/** Cómo se dice cada estado en pantalla. Un solo lugar. */
export const ETIQUETA_ESTADO_PACIENTE: Record<EstadoPaciente, string> = {
  activo: "Activo",
  fallecido: "Fallecido",
  extraviado: "Extraviado",
  transferido: "Transferido",
  baja_otro: "De baja",
};

export interface PacienteListado {
  id: string;
  numero_expediente: number;
  nombre: string;
  especie: string;
  raza: string | null;
  sexo: string | null;
  estado: EstadoPaciente;
  /** Qué datos básicos le faltan: lo calcula la base (anexo 07-03, A5). */
  datos_basicos_faltantes: string[];
  /** Edad ya resuelta por el backend (nunca se calcula en el cliente). */
  edad_anios: number | null;
  /**
   * La edad COMO SE LEE, armada por el backend.
   *
   * No se formatea en el navegador: `edadPaciente.ts` es el único punto
   * que decide si son semanas, meses o años. Con `edad_anios` a mano, la
   * ficha mostraba «0.5 años» para un cachorro de seis meses.
   */
  edad_legible: string | null;
  fecha_nacimiento: string | null;
  fecha_nacimiento_estimada: boolean;
  propietario_id: string;
  propietario_nombre: string;
  /** La foto que subió el dueño desde la app, con su marca de tiempo. */
  foto_url: string | null;
}

export interface PacienteFicha {
  id: string;
  numero_expediente: number;
  nombre: string;
  especie: string;
  raza_id: string | null;
  raza: string | null;
  sexo: string | null;
  estado_reproductivo: EstadoReproductivo;
  fecha_nacimiento: string | null;
  fecha_nacimiento_estimada: boolean;
  edad_anios: number | null;
  edad_legible: string | null;
  microchip: string | null;
  color: string | null;
  alergias: string | null;
  alerta_manejo: string | null;
  /**
   * Texto libre de la ficha. NO es una alerta: la ficha lo muestra como
   * nota, sin color ni franja (migración 298).
   */
  notas: string | null;
  /* Los cinco estados reales desde la migración 111; hasta el anexo
     07-03 el tipo solo conocía dos. */
  estado: EstadoPaciente;
  fecha_fallecimiento: string | null;
  baja_motivo: string | null;
  baja_en: string | null;
  creado_en: string;
  /* Los opcionales del anexo (A5). */
  pelaje: string | null;
  caracter: string | null;
  habitat: string | null;
  tipo_dieta: string | null;
  alimentacion_detalle: string | null;
  pedigri: boolean;
  pedigri_registro: string | null;
  partos: number | null;
  /* Qué datos básicos le faltan a la ficha. Lo calcula la base, no la
     pantalla: lo leen el fichero, la ficha y el expediente. */
  datos_basicos_faltantes: string[];
  /* DE DÓNDE SALIÓ LA ESPECIE (punto 29 D). «deducida» = la dedujo el
     sistema de la historia del paciente y nadie la miró; nulo = la
     escribió una persona. `especie_motivo` dice con qué evidencia. */
  especie_origen: "deducida" | "confirmada" | null;
  especie_motivo: string | null;
  especie_deducida_en: string | null;
  /* De dónde salió la ficha, cuando no la escribió nadie de la clínica
     (prompt 21 §8). `expediente_anterior` es el número que traía el
     otro sistema cuando chocaba con uno de acá. */
  origen_sistema: string | null;
  origen_id: string | null;
  importado_en: string | null;
  expediente_anterior: string | null;
  propietario_id: string;
  propietario_nombre: string;
  propietario_telefono: string | null;
  propietario_email: string | null;
  propietario_direccion: string | null;
  propietario_numero_identificacion: string | null;
  propietario_tipo_identificacion_etiqueta: string | null;
  /** La foto que subió el dueño desde la app, con su marca de tiempo. */
  foto_url: string | null;
}

export interface CuidadoPreventivoFicha {
  id: string;
  tipo: "vacunacion" | "desparasitacion";
  fecha_aplicacion: string;
  fecha_proxima_recomendada: string;
  vacuna: string | null;
  lote: string | null;
  subtipo_desparasitacion: string | null;
  producto_desparasitacion: string | null;
  registrado_por_nombre: string;
}

export interface AtencionFicha {
  id: string;
  cita_id: string;
  caso_id: string | null;
  fecha: string;
  hora_inicio: string;
  nota_medica: string | null;
  peso: string | null;
  temperatura: string | null;
  medico_nombre: string;
}

export interface CasoFicha {
  id: string;
  numero_expediente: number;
  motivo: string;
  estado: string;
  severidad: string;
  creado_en: string;
  cerrado_en: string | null;
  diagnostico_final: string | null;
  desenlace: string | null;
  tratamiento_activo: boolean | null;
  agente_nombre: string;
  medico_nombre: string;
}

export interface RecetaFicha {
  id: string;
  emitido_en: string;
  caso_id: string | null;
  con_visita: boolean;
  medico_nombre: string;
  medicamentos: string | null;
}

export interface FichaCompleta {
  paciente: PacienteFicha;
  cuidadosPreventivos: CuidadoPreventivoFicha[];
  atenciones: AtencionFicha[];
  casos: CasoFicha[];
  recetas: RecetaFicha[];
}

export type TipoEventoCronologia =
  | "atencion"
  | "caso_apertura"
  | "caso_cierre"
  | "vacunacion"
  | "desparasitacion"
  | "receta";

export interface EventoCronologiaPaciente {
  tipo: TipoEventoCronologia;
  /** Día calendario ya resuelto en la zona horaria del tenant, por el backend. */
  fecha: string;
  momento: string;
  titulo: string;
  medico_nombre: string | null;
  detalle: string | null;
  referencia_id: string;
  caso_id: string | null;
}

export interface CamposFichaPaciente {
  nombre: string;
  especie: string;
  razaId?: string | null;
  sexo?: SexoPaciente | null;
  estadoReproductivo?: EstadoReproductivo;
  fechaNacimiento?: string | null;
  edadAproximadaAnios?: number | null;
  microchip?: string | null;
  color?: string | null;
  alergias?: string | null;
  alertaManejo?: string | null;
  /* Los opcionales del anexo (A5). */
  pelaje?: string | null;
  caracter?: string | null;
  habitat?: string | null;
  tipoDieta?: string | null;
  alimentacionDetalle?: string | null;
  pedigri?: boolean;
  pedigriRegistro?: string | null;
  partos?: number | null;
}

function authedFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}

// ---------------------------------------------------------------------
// EL DUEÑO DE LA MASCOTA: CAMBIARLO, DEJARLA SIN DUEÑO, DESHACER
// (secciones 5 y 6 del prompt de las colas de la migración)
// ---------------------------------------------------------------------

/** Los datos con los que una persona RECONOCE a un cliente. */
export interface ClienteParaConfirmar {
  id: string;
  nombre: string;
  identificacion: string | null;
  telefono: string | null;
  email: string | null;
  mascotas: string[];
  ultimaVisita: string | null;
  /** Es la ficha de paso de la migración, no un cliente real. */
  esFichaDePaso: boolean;
}

export interface PendienteQueSeMueve {
  que: string;
  detalle: string;
}

export interface CambioDeshacible {
  id: string;
  pacienteId: string;
  pacienteNombre: string;
  anteriorNombre: string | null;
  nuevoNombre: string;
  motivo: string;
  cuando: string;
  quien: string | null;
}

export interface OpcionesDeDueno {
  motivos: Array<{ clave: string; etiqueta: string }>;
  actual: ClienteParaConfirmar | null;
  pendientes: PendienteQueSeMueve[];
  /** El nombre que traía el expediente, para precargar el buscador. */
  nombreDelExpediente: string | null;
  deshacibles: CambioDeshacible[];
}

export interface ResultadoCambioDueno {
  cambioId: string;
  pacienteNombre: string;
  anterior: { id: string; nombre: string };
  nuevo: { id: string; nombre: string };
  movidos: PendienteQueSeMueve[];
}

export const duenoApi = {
  opciones: (pacienteId: string) =>
    authedFetch<OpcionesDeDueno>(`/pacientes/${pacienteId}/dueno/opciones`),

  /** Los datos del cliente elegido, para la confirmación. */
  confirmacion: (pacienteId: string, propietarioId: string) =>
    authedFetch<{ cliente: ClienteParaConfirmar }>(
      `/pacientes/${pacienteId}/dueno/confirmacion?propietarioId=${encodeURIComponent(propietarioId)}`
    ),

  cambiar: (
    pacienteId: string,
    datos: {
      propietarioId?: string | null;
      dejarSinDueno?: boolean;
      motivo: string;
      nota?: string | null;
      moverPendientes?: boolean;
    }
  ) =>
    authedFetch<ResultadoCambioDueno & { aplicacionesPorAsignarDelCliente: number }>(
      `/pacientes/${pacienteId}/dueno`,
      {
        method: "POST",
        body: JSON.stringify(datos),
      }
    ),

  deshacer: (cambioId: string) =>
    authedFetch<{ pacienteNombre: string; volvioA: string }>(
      `/pacientes/cambios-dueno/${cambioId}/deshacer`,
      { method: "POST" }
    ),
};

export const pacientesApi = {
  /**
   * Guarda la foto, ya recortada en cuadrado por el navegador.
   *
   * VA COMO `FormData` Y SIN `Content-Type` PUESTO A MANO: el navegador
   * tiene que escribir el `boundary` del multipart, y si se le fija el
   * encabezado lo manda sin él y el servidor no encuentra el archivo.
   */
  guardarFoto: (pacienteId: string, foto: Blob) => {
    const cuerpo = new FormData();
    cuerpo.append("foto", foto, "foto.jpg");
    return authedFetch<{ ok: true }>(`/pacientes/${pacienteId}/foto`, {
      method: "PUT",
      body: cuerpo,
    });
  },

  quitarFoto: (pacienteId: string) =>
    authedFetch<{ habia: boolean }>(`/pacientes/${pacienteId}/foto`, { method: "DELETE" }),

  listar: (q: string, pagina: number, soloIncompletas = false) => {
    const params = new URLSearchParams({ pagina: String(pagina) });
    if (q) params.set("q", q);
    if (soloIncompletas) params.set("incompletas", "1");
    return authedFetch<{
      pacientes: PacienteListado[];
      total: number;
      pagina: number;
      porPagina: number;
    }>(`/pacientes?${params.toString()}`);
  },

  obtener: (id: string) => authedFetch<FichaCompleta>(`/pacientes/${id}`),

  /**
   * Alta de paciente (anexo 07-03, A5).
   *
   * `propietarioNuevo` crea al dueño en la misma transacción, para el
   * cliente que llega por primera vez con su mascota. Lanza
   * `PosibleDuplicado` igual que el alta de cliente.
   */
  crear: async (
    datos: CamposFichaPaciente & {
      propietarioId?: string;
      propietarioNuevo?: Record<string, unknown>;
    },
    confirmado = false
  ) => {
    const cuerpo = datos.propietarioNuevo
      ? { ...datos, propietarioNuevo: { ...datos.propietarioNuevo, confirmado } }
      : datos;
    try {
      return await authedFetch<{ paciente: PacienteFicha; propietario: { id: string } | null }>(
        "/pacientes",
        { method: "POST", body: JSON.stringify(cuerpo) }
      );
    } catch (err) {
      const datosError = (err as { data?: { codigo?: string; candidatos?: ClienteParecido[] } })?.data;
      if (datosError?.codigo === "POSIBLE_DUPLICADO") {
        throw new PosibleDuplicado(
          (err as Error).message ?? "Ya existe un cliente parecido.",
          datosError.candidatos ?? []
        );
      }
      throw err;
    }
  },

  /** La baja del paciente, con su motivo (anexo 07-03, A5). */
  darDeBaja: (
    id: string,
    datos: { estado: Exclude<EstadoPaciente, "activo">; motivo: string; fecha?: string; fechaFallecimiento?: string }
  ) =>
    authedFetch<{ paciente: PacienteFicha }>(`/pacientes/${id}/estado`, {
      method: "PATCH",
      body: JSON.stringify(datos),
    }),

  cronologia: (id: string) =>
    authedFetch<{ eventos: EventoCronologiaPaciente[] }>(`/pacientes/${id}/cronologia`),

  // Reemplazo COMPLETO: un campo que no se manda queda vacío. Mismo
  // criterio que el PATCH de propietarios.
  actualizar: (id: string, data: CamposFichaPaciente) =>
    authedFetch<{ paciente: PacienteFicha }>(`/pacientes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};
