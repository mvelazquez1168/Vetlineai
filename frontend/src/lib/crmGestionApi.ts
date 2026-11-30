import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente del CRM completo — prompt 14.
//
// LOS TIPOS DICEN LO QUE NO SE SABE. `entregados` y `leidos` son
// `number | null` porque con el proveedor simulado NO SE SABEN: los
// informa el webhook del proveedor real, y Converza todavía no está
// conectado (§5). Si fueran `number`, la pantalla mostraría 0 y eso se
// lee como «nadie lo abrió», que es una afirmación falsa.
//
// `ventaIncremental` también es `| null`: sin grupo de control no hay
// forma de saber cuánta venta agregó la campaña, solo cuánta apareció.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return apiFetch<T>(path, { method, token: getStoredToken(), body: JSON.stringify(body) });
}

// --- Segmentos --------------------------------------------------------

export type Condicion =
  | { campo: "especie"; valores: string[] }
  | { campo: "raza"; valores: string[] }
  | { campo: "etapa_vida"; valores: Array<"cachorro" | "adulto" | "senior"> }
  | { campo: "dias_sin_visita"; op: "mayor" | "menor"; valor: number }
  | { campo: "visitas"; op: "mayor" | "menor"; valor: number }
  | { campo: "gasto_linea"; linea: string; op: "mayor" | "menor"; valor: number }
  | { campo: "usa_linea"; linea: string; op: "si" | "no" }
  | { campo: "preventivos_vencidos"; op: "mayor"; valor: number }
  | { campo: "consentimiento"; finalidad: "salud" | "promociones"; op: "si" | "no" }
  | { campo: "canal_preferido"; valores: Array<"whatsapp" | "correo"> }
  | { campo: "fuente_referencia"; valores: string[] }
  | { campo: "saldo"; op: "mayor" | "menor"; valor: number };

export type Regla = { todas: Regla[] } | { alguna: Regla[] } | { no: Regla } | Condicion;

export interface Segmento {
  id: string;
  nombre: string;
  descripcion: string | null;
  reglas: Regla;
  deFabrica: boolean;
  creadoEn: string;
}

export interface FilaSegmento {
  propietarioId: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  mascotas: number;
  ultimaVisita: string | null;
  gastoTotal: number;
}

// --- Oportunidades ----------------------------------------------------

export interface Oportunidad {
  id: string;
  origen: string;
  propietarioId: string;
  cliente: string;
  pacienteId: string | null;
  paciente: string | null;
  responsableId: string | null;
  responsable: string | null;
  titulo: string;
  detalle: string | null;
  valorEstimado: number;
  fechaLimite: string | null;
  estado: string;
  motivoDescarte: string | null;
  detectadaEn: string;
  contactadaEn: string | null;
  citaId: string | null;
  cuentaId: string | null;
  montoReal: number | null;
  datos: Record<string, unknown> | null;
  enEspera: boolean;
}

export interface ResumenOportunidades {
  abiertas: number;
  valorAbierto: number;
  convertidas30: number;
  valorConvertido30: number;
  convertidasConContacto30: number;
  porOrigen: Array<{ origen: string; abiertas: number; valor: number }>;
  lectura: string;
}

// --- Tareas y bandeja -------------------------------------------------

export interface Tarea {
  id: string;
  propietarioId: string | null;
  cliente: string | null;
  pacienteId: string | null;
  paciente: string | null;
  titulo: string;
  detalle: string | null;
  responsableId: string | null;
  responsable: string | null;
  vence: string | null;
  estado: string;
  resultado: string | null;
  origen: string;
  oportunidadId: string | null;
  creadaEn: string;
}

export interface Bandeja {
  oportunidades: Oportunidad[];
  tareas: Tarea[];
  respuestasSinAtender: Array<{
    respuestaId: string;
    propietarioId: string;
    cliente: string;
    canal: string;
    texto: string;
    recibidaEn: string;
  }>;
  enRiesgo: Array<{
    propietarioId: string;
    cliente: string;
    visitas: number;
    diasSinVenir: number;
    intervaloHabitual: number;
    lectura: string;
  }>;
  hoy: {
    tareasCerradas: number;
    oportunidadesContactadas: number;
    oportunidadesConvertidas: number;
    pendientesParaManana: number;
  };
  lectura: string;
  simulado: boolean;
}

// --- Campañas ---------------------------------------------------------

export interface Oferta {
  tipo: "descuento" | "servicio" | "ninguna";
  porcentaje?: number;
  servicioId?: string;
  descripcion?: string;
}

/** Cómo se aprueba una campaña en esta clínica. */
export interface ReglaDeAprobacion {
  modo: "obligatoria" | "opcional";
  aprobadores: number;
  /** `true` si la clínica eligió el modo; `false` si lo decidió su tamaño. */
  configurada: boolean;
  lectura: string;
}

export interface Campana {
  id: string;
  nombre: string;
  segmentoId: string | null;
  segmento: string | null;
  canal: "whatsapp" | "correo";
  asunto: string | null;
  cuerpo: string;
  oferta: Oferta | null;
  desde: string;
  hasta: string | null;
  ventanaDias: number;
  controlPct: number;
  estado: string;
  costoEstimado: number | null;
  impactoMargen: number | null;
  creadoPor: string | null;
  creadaEn: string;
  aprobadaPor: string | null;
  aprobadaEn: string | null;
  /** La aprobó quien la creó (revisión de la tarde del 2026-11-30, §2). */
  autoaprobada?: boolean;
  autoaprobadaMotivo?: string | null;
  enviadaEn: string | null;
}

export interface Previsualizacion {
  total: number;
  contactables: number;
  noContactables: Array<{ motivo: string; cuantos: number; explicacion: string }>;
  control: number;
  recibirian: number;
  costoEstimado: number;
  impactoMargen: number | null;
  lecturaImpacto: string;
  controlConcluyente: boolean;
  lecturaControl: string;
  ejemplo: string | null;
}

export interface Medicion {
  campanaId: string;
  nombre: string;
  estado: string;
  simulado: boolean;
  enviados: number;
  /** `null` con el proveedor simulado: no se sabe. Ver el encabezado. */
  entregados: number | null;
  leidos: number | null;
  respondidos: number;
  excluidos: number;
  control: number;
  ventaEnvio: number;
  ventaControl: number;
  promedioEnvio: number;
  promedioControl: number;
  diferenciaPorCliente: number | null;
  ventaIncremental: number | null;
  citasEnvio: number;
  citasControl: number;
  costo: number;
  neto: number | null;
  concluyente: boolean;
  lectura: string;
}

// --- Indicadores ------------------------------------------------------

export interface IndicadoresCliente {
  propietarioId: string;
  valorDeVida: {
    margenAcumulado: number;
    gastoAcumulado: number;
    proyeccion: number | null;
    supuesto: string;
    lectura: string;
  };
  riesgo: {
    nivel: "bajo" | "medio" | "alto" | "sin_historial";
    visitas: number;
    diasSinVenir: number | null;
    intervaloHabitual: number | null;
    lectura: string;
  };
  propension: Array<{
    linea: string;
    nivel: "baja" | "media" | "alta";
    adhesionDeParecidos: number | null;
    lectura: string;
  }>;
}

export const crmGestionApi = {
  hoy: () => pedir<Bandeja>("/crm/hoy"),
  resumen: () => pedir<ResumenOportunidades>("/crm/resumen"),

  segmentos: () => pedir<{ segmentos: Segmento[] }>("/crm/segmentos"),
  evaluarSegmento: (reglas: Regla) =>
    enviarJson<{ total: number; filas: FilaSegmento[] }>("/crm/segmentos/evaluar", { reglas }),
  guardarSegmento: (datos: {
    id?: string;
    nombre: string;
    descripcion?: string | null;
    reglas: Regla;
  }) => enviarJson<{ id: string }>("/crm/segmentos", datos),
  borrarSegmento: (id: string) =>
    apiFetch<{ borrado: boolean }>(`/crm/segmentos/${id}`, {
      method: "DELETE",
      token: getStoredToken(),
    }),

  oportunidades: (filtros: { cliente?: string; principales?: boolean; estados?: string } = {}) => {
    const q = new URLSearchParams();
    if (filtros.cliente) q.set("cliente", filtros.cliente);
    if (filtros.principales) q.set("principales", "1");
    if (filtros.estados) q.set("estados", filtros.estados);
    return pedir<{ oportunidades: Oportunidad[] }>(`/crm/oportunidades?${q.toString()}`);
  },
  detectar: () =>
    enviarJson<{
      detectadas: number;
      yaExistian: number;
      vencidas: number;
      convertidas: number;
      avisados: number;
      bloqueados: number;
      apagados: number;
    }>("/crm/oportunidades/detectar", {}),
  contactada: (id: string, nota?: string) =>
    enviarJson<{ contactada: boolean }>(`/crm/oportunidades/${id}/contactada`, { nota }, "PATCH"),
  descartar: (id: string, motivo: string) =>
    enviarJson<{ descartada: boolean }>(`/crm/oportunidades/${id}/descartar`, { motivo }, "PATCH"),
  asignar: (id: string, responsableId: string | null) =>
    enviarJson<{ asignada: boolean }>(
      `/crm/oportunidades/${id}/asignar`,
      { responsableId },
      "PATCH"
    ),

  cliente: (id: string) =>
    pedir<{
      indicadores: IndicadoresCliente;
      oportunidades: Oportunidad[];
      tareas: Tarea[];
    }>(`/crm/cliente/${id}`),

  tareas: (filtros: { cliente?: string; estado?: string } = {}) => {
    const q = new URLSearchParams();
    if (filtros.cliente) q.set("cliente", filtros.cliente);
    if (filtros.estado) q.set("estado", filtros.estado);
    return pedir<{ tareas: Tarea[] }>(`/crm/tareas?${q.toString()}`);
  },
  crearTarea: (datos: {
    propietarioId?: string | null;
    pacienteId?: string | null;
    titulo: string;
    detalle?: string | null;
    responsableId?: string | null;
    vence?: string | null;
    oportunidadId?: string | null;
  }) => enviarJson<{ id: string }>("/crm/tareas", datos),
  cerrarTarea: (id: string, estado: "hecha" | "descartada", resultado: string) =>
    enviarJson<{ cerrada: boolean }>(`/crm/tareas/${id}/cerrar`, { estado, resultado }, "PATCH"),

  registrarContacto: (datos: {
    propietarioId: string;
    pacienteId?: string | null;
    tipo: "llamada" | "visita";
    resultado: string;
  }) => enviarJson<{ registrado: boolean }>("/crm/contactos", datos),

  atenderRespuesta: (id: string, accion: string) =>
    enviarJson<{ atendida: boolean }>(`/crm/respuestas/${id}/atender`, { accion }, "PATCH"),

  campanas: () =>
    pedir<{
      campanas: Campana[];
      variables: Array<{ clave: string; descripcion: string }>;
      simulado: boolean;
      /** Quién puede aprobar, ya resuelto por el backend. */
      aprobacion: ReglaDeAprobacion;
    }>("/crm/campanas"),
  previsualizar: (datos: {
    reglas: Regla;
    canal: "whatsapp" | "correo";
    cuerpo: string;
    oferta?: Oferta | null;
    controlPct?: number;
  }) => enviarJson<Previsualizacion>("/crm/campanas/previsualizar", datos),
  guardarCampana: (datos: {
    id?: string;
    nombre: string;
    segmentoId: string;
    canal: "whatsapp" | "correo";
    asunto?: string | null;
    cuerpo: string;
    oferta?: Oferta | null;
    desde: string;
    hasta?: string | null;
    ventanaDias?: number;
    controlPct?: number;
  }) => enviarJson<{ id: string }>("/crm/campanas", datos),
  aprobar: (id: string) =>
    enviarJson<{
      campanaId: string;
      total: number;
      contactables: number;
      control: number;
      aEnviar: number;
      excluidos: number;
    }>(`/crm/campanas/${id}/aprobar`, {}),
  enviarCampana: (id: string, lote = 50) =>
    enviarJson<{
      enviados: number;
      bloqueados: number;
      reprogramados: number;
      pendientes: number;
      simulado: boolean;
    }>(`/crm/campanas/${id}/enviar`, { lote }),
  medicion: (id: string) => pedir<Medicion>(`/crm/campanas/${id}/medicion`),
  destinatarios: (id: string) =>
    pedir<{
      destinatarios: Array<{
        grupo: string;
        motivo: string | null;
        enviado_en: string | null;
        cliente: string;
        propietario_id: string;
        estado_mensaje: string | null;
      }>;
    }>(`/crm/campanas/${id}/destinatarios`),
};
