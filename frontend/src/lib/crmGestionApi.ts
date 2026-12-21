import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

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
  /**
   * Ninguna de sus mascotas se vacunó en los últimos N meses.
   *
   * Es otra pregunta que «preventivos vencidos»: ese cuenta lo que ya
   * venció según la fecha recomendada, y no ve al paciente que nunca
   * tuvo una vacuna registrada. Este mira hacia atrás, que es la
   * pregunta de una campaña de recuperación.
   */
  | { campo: "sin_vacunas_desde"; meses: number }
  | { campo: "consentimiento"; finalidad: "salud" | "promociones"; op: "si" | "no" }
  | { campo: "canal_preferido"; valores: Array<"whatsapp" | "correo"> }
  | { campo: "fuente_referencia"; valores: string[] }
  | { campo: "saldo"; op: "mayor" | "menor"; valor: number }
  // LAS SEIS QUE FALTABAN. El motor del backend las acepta desde los
  // prompts 13, 16b y los filtros del fichero, y este tipo se había
  // quedado en las doce originales: un segmento guardado desde otra
  // pantalla con una de estas reglas no se podía ni describir acá.
  | { campo: "cantidad_mascotas"; op: "mayor" | "menor" | "igual"; valor: number }
  | { campo: "riesgo_abandono"; niveles: Array<"alto" | "medio" | "bajo" | "sin_historial"> }
  | { campo: "fecha_ingreso"; desde?: string | null; hasta?: string | null }
  | { campo: "texto"; valor: string }
  /** Una lista fija de clientes. NO se recalcula: es una foto. */
  | { campo: "en_lista"; ids: string[] };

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
  /** `null` = no se sabe cuánto vale. NO es cero. */
  valorEstimado: number | null;
  valorOrigen?: string | null;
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

/**
 * El rótulo de cada origen de oportunidad.
 *
 * Vive acá y no en la pantalla (revisión de la tarde del 2026-11-30,
 * §3): lo usan la lista del CRM, la ficha 360 y la pestaña de Calidad de
 * datos, y la tercera fue la que mostró que estaba escrito dentro de
 * `Crm.tsx`. Tres copias de ocho rótulos es tres lugares donde uno dice
 * «Cambió de etapa» y otro «Cambió de etapa de vida».
 */
export interface PlantillaDeOportunidad {
  origen: string;
  asunto: string;
  cuerpo: string;
  /** `false` cuando todavía es la de la plataforma, sin editar. */
  propia: boolean;
  /** De qué módulo sale el hecho que dispara esta oportunidad. */
  moduloRequerido: string | null;
  moduloEtiqueta: string | null;
  /** `true` si no depende de ninguno o si el suyo está encendido. */
  moduloEncendido: boolean;
}

export const ETIQUETA_ORIGEN: Record<string, string> = {
  preventivo_vencido: "Preventivo vencido",
  preventivo_por_vencer: "Preventivo por vencer",
  recompra: "Se le está acabando",
  control_no_agendado: "Control sin agendar",
  presupuesto_sin_convertir: "Presupuesto sin convertir",
  cambio_etapa_vida: "Cambió de etapa",
  capacidad_ociosa: "Hueco en la agenda",
  inventario_por_vencer: "Producto por vencer",
};

export interface ResumenOportunidades {
  abiertas: number;
  /** Cuántas abiertas no tienen valor porque falta un precio. */
  sinEstimar: number;
  valorAbierto: number;
  convertidas30: number;
  valorConvertido30: number;
  convertidasConContacto30: number;
  porOrigen: Array<{
    origen: string;
    abiertas: number;
    valor: number | null;
    sinEstimar: number;
  }>;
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
    /**
     * `null` cuando NINGÚN cargo del cliente tiene costo cargado.
     *
     * Sin un solo costo, el margen es el ingreso con otro nombre.
     * Mostrarlo le dice a la clínica que gana el 100 %, y es el caso de
     * las ventas importadas: no hay movimiento de inventario del cual
     * sacar un costo.
     */
    margenAcumulado: number | null;
    gastoAcumulado: number;
    /** Cargos costeados con el costo de lista y no con la compra real. */
    cargosConCostoEstimado: number;
    /** Cuántos cargos quedaron afuera del margen por no tener costo. */
    cargosSinCosto: number;
    /** Cuántos cargos hay en total, para poder decir «todos». */
    cargos: number;
    proyeccion: number | null;
    supuesto: string;
    lectura: string;
    /**
     * Las dos cifras, porque son dos cosas: `cuentas` son las cuentas de
     * caja —dos el mismo día son dos— y `diasConCompra` son los días en
     * que dejó dinero, que es lo que la clínica llama una visita.
     */
    visitas: { cuentas: number; diasConCompra: number };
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

/**
 * Un cliente al que el recordatorio automático ya no le llega.
 *
 * Todo lo que debe venció hace más que el tope de antigüedad. La lista
 * se trabaja por teléfono: por eso trae el teléfono y la última visita,
 * que es lo que alguien necesita antes de llamar.
 */
export interface ClientePorRecuperar {
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  mascotas: number;
  pendientes: number;
  masReciente: string;
  /**
   * La última señal de vida del cliente: una atención, una venta o una
   * cita completada. Se llama «actividad» y no «visita» porque es lo que
   * mide: antes miraba solo atenciones y un cliente que pasó a comprar
   * alimento salía con «sin registro».
   */
  ultimaActividad: string | null;
  /** En qué quedó la última llamada, o `null` si nadie llamó. */
  seguimiento: { resultado: string; cuando: string; quien: string | null } | null;
  /**
   * Lo que gastó en toda su historia (punto 22), con la única definición
   * de ingreso del sistema. Sirve para decidir a quién llamar primero.
   */
  gastado: number;
  /**
   * Quién tiene la llamada abierta, o `null`. Es distinto del
   * seguimiento: una llamada repartida y todavía sin hacer.
   */
  asignadaA: string | null;
}

/** Los cuatro filtros de «Por recuperar» (cola C, punto 22). */
export interface FiltrosPorRecuperar {
  especies?: string[];
  actividadDesde?: string;
  actividadHasta?: string;
  gastoMinimo?: string;
  pendientesMinimo?: string;
}

export interface PaginaPorRecuperar {
  filas: ClientePorRecuperar[];
  total: number;
  pagina: number;
  porPagina: number;
  /** Las especies que hay en la base, para que el filtro ofrezca lo que existe. */
  especiesDisponibles: string[];
}

export interface ResultadoDeLlamada {
  clave: string;
  etiqueta: string;
  /** Qué ofrece la pantalla después de guardar, si ofrece algo. */
  ofrece: "baja_mascota" | "cortar_avisos" | null;
}

/**
 * LA COLA DE LA URL, ARMADA UNA SOLA VEZ.
 *
 * La usan la lista y el segmento dinamico. Si cada uno la armara, el
 * segmento podria guardar un filtro distinto del que se estaba viendo.
 */
function colaDeFiltros(opciones: {
  pagina?: number;
  q?: string;
  filtros?: FiltrosPorRecuperar;
}): string {
  const q = new URLSearchParams();
  if (opciones.pagina && opciones.pagina > 1) q.set("pagina", String(opciones.pagina));
  if (opciones.q) q.set("q", opciones.q);
  const f = opciones.filtros;
  if (f) {
    // UNA LISTA VACIA NO SE MANDA: el backend la leeria como «ninguna
    // especie» y no traeria nada.
    if (f.especies && f.especies.length > 0) q.set("especies", f.especies.join(","));
    if (f.actividadDesde) q.set("actividadDesde", f.actividadDesde);
    if (f.actividadHasta) q.set("actividadHasta", f.actividadHasta);
    if (f.gastoMinimo) q.set("gastoMinimo", f.gastoMinimo);
    if (f.pendientesMinimo) q.set("pendientesMinimo", f.pendientesMinimo);
  }
  return q.toString();
}

/** Un grupo del segmento de limpieza dental, con su conteo. */
export interface GrupoLimpiezaResumen {
  grupo: "toca" | "sin_asignar" | "nunca";
  etiqueta: string;
  descripcion: string;
  total: number;
  /** Cuántos de ese grupo reciben el recordatorio de limpieza mañana. */
  conAvisoManana: number;
}

/** Una fila del segmento: es POR MASCOTA, no por cliente. */
export interface FilaLimpieza {
  grupo: "toca" | "sin_asignar" | "nunca";
  etiqueta: string;
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  /** NULL en el grupo B: la limpieza todavía no tiene mascota. */
  pacienteId: string | null;
  mascota: string | null;
  especie: string | null;
  edad: number | null;
  ultimaLimpieza: string | null;
  ultimaVisita: string | null;
  recibeAvisoManana: boolean;
}

export const crmGestionApi = {
  hoy: () => pedir<Bandeja>("/crm/hoy"),
  resumen: () => pedir<ResumenOportunidades>("/crm/resumen"),
  /**
   * LOS FILTROS VIAJAN EN LA URL, no en el cuerpo, y en UN SOLO ARMADO
   * (`colaDeFiltros`): la lista, la exportacion y el segmento dinamico
   * usan el mismo, asi que el archivo exportado no puede traer otra
   * cosa que la pantalla.
   */
  porRecuperar: (
    opciones: { pagina?: number; q?: string; filtros?: FiltrosPorRecuperar } = {}
  ) => {
    const cola = colaDeFiltros(opciones);
    return pedir<PaginaPorRecuperar>(`/crm/por-recuperar${cola ? `?${cola}` : ""}`);
  },
  /** Guarda la seleccion como segmento fijo, o los filtros como dinamico. */
  segmentoPorRecuperar: (
    d: { nombre: string; ids?: string[]; desdeFiltros?: boolean },
    filtros?: FiltrosPorRecuperar
  ) => {
    const cola = colaDeFiltros({ filtros });
    return enviarJson<{ id: string; tipo: "fijo" | "dinamico"; sinTraducir: string[] }>(
      `/crm/por-recuperar/segmento${cola ? `?${cola}` : ""}`,
      d
    );
  },
  /** Reparte las llamadas entre el equipo. */
  asignarLlamadas: (d: { ids: string[]; responsableId: string; nota?: string }) =>
    enviarJson<{
      asignadas: number;
      yaAsignados: Array<{ propietarioId: string; responsable: string | null }>;
    }>("/crm/por-recuperar/asignar", d),
  resultadosDeLlamada: () =>
    pedir<{ resultados: ResultadoDeLlamada[] }>("/crm/por-recuperar/resultados"),
  // SE LLAMA «DE RECUPERACIÓN» porque ya existe `registrarLlamada`, que
  // es la de una OPORTUNIDAD. Dos cosas distintas con el mismo nombre
  // chocaron en el mismo objeto, y el nombre corto no decía a cuál de
  // las dos listas pertenece.
  registrarLlamadaDeRecuperacion: (
    propietarioId: string,
    resultado: string,
    nota?: string | null
  ) =>
    enviarJson<{ ofrece: "baja_mascota" | "cortar_avisos" | null; etiqueta: string }>(
      `/crm/por-recuperar/${propietarioId}/seguimiento`,
      { resultado, nota: nota ?? null }
    ),
  exportarPorRecuperar: (formato: "excel" | "pdf", q: string) =>
    apiFetchFile(
      `/crm/por-recuperar/exportar?${new URLSearchParams({ formato, q }).toString()}`,
      { token: getStoredToken() }
    ),

  segmentos: () => pedir<{ segmentos: Segmento[] }>("/crm/segmentos"),
  evaluarSegmento: (reglas: Regla, opciones: { pagina?: number; q?: string } = {}) =>
    enviarJson<{
      total: number;
      filas: FilaSegmento[];
      totalFiltrado: number;
      pagina: number;
      porPagina: number;
    }>("/crm/segmentos/evaluar", {
      reglas,
      pagina: opciones.pagina ?? 1,
      q: opciones.q ?? "",
    }),
  // EL SEGMENTO «LIMPIEZA DENTAL», en tres grupos (Miguel, 16/12). Solo
  // lee: es la base de una campaña que Fiorela arma después.
  limpiezaDental: () =>
    apiFetch<{ grupos: GrupoLimpiezaResumen[]; filas: FilaLimpieza[] }>(
      "/crm/segmentos/limpieza-dental",
      { token: getStoredToken() }
    ),
  limpiezaDentalExcel: () =>
    apiFetchFile("/crm/segmentos/limpieza-dental/exportar", {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify({}),
    }),
  exportarSegmento: (reglas: Regla, nombre: string, q: string) =>
    apiFetchFile("/crm/segmentos/exportar", {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify({ reglas, nombre, q }),
    }),
  iniciativaDeLlamadas: (datos: {
    reglas: Regla;
    nombre: string;
    clientes?: string[];
    responsables?: string[];
    vence?: string | null;
    guion?: string | null;
  }) =>
    enviarJson<{ tareas: number; iniciativaId: string; venceEn: string }>(
      "/crm/segmentos/iniciativa-de-llamadas",
      datos
    ),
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

  oportunidades: (
    filtros: {
      cliente?: string;
      principales?: boolean;
      estados?: string;
      /** El id de la persona responsable. La ruta ya lo aceptaba. */
      responsable?: string;
    } = {}
  ) => {
    const q = new URLSearchParams();
    if (filtros.cliente) q.set("cliente", filtros.cliente);
    if (filtros.principales) q.set("principales", "1");
    if (filtros.estados) q.set("estados", filtros.estados);
    if (filtros.responsable) q.set("responsable", filtros.responsable);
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

  // --- LAS ACCIONES DEL §3 (revisión de la tarde del 2026-11-30) -----

  /**
   * El mensaje que se le va a mandar, y las llamadas que ya se le
   * hicieron. Van juntos en una llamada porque los dos modales los
   * necesitan y son del mismo trabajo.
   */
  mensajeDeOportunidad: (id: string) =>
    pedir<{
      mensaje: { asunto: string; cuerpo: string } | null;
      llamadas: Array<{
        resultado: string;
        nota: string | null;
        quien: string | null;
        cuando: string;
      }>;
    }>(`/crm/oportunidades/${id}/mensaje`),

  // SE MANDA LO QUE SE VE (§2 del paquete de la noche del 2026-11-30):
  // el asunto y el cuerpo viajan editados. Antes la pantalla no mandaba
  // nada y el backend ignoraba el campo, así que lo editado no salía.
  contactarOportunidad: (id: string, mensaje?: { asunto: string; cuerpo: string }) =>
    enviarJson<{ enviado: boolean; motivo?: string; asunto: string }>(
      `/crm/oportunidades/${id}/contactar`,
      mensaje ? { asunto: mensaje.asunto, mensaje: mensaje.cuerpo } : {}
    ),

  /** Las plantillas de los mensajes, por tipo de oportunidad. */
  plantillasDeOportunidad: () =>
    pedir<{ plantillas: PlantillaDeOportunidad[] }>("/crm/oportunidades/plantillas"),

  guardarPlantillaDeOportunidad: (origen: string, datos: { asunto: string; cuerpo: string }) =>
    enviarJson<{ plantillas: PlantillaDeOportunidad[] }>(
      `/crm/oportunidades/plantillas/${encodeURIComponent(origen)}`,
      datos,
      "PUT"
    ),

  registrarLlamada: (id: string, resultado: string, nota?: string) =>
    enviarJson<{ llamadaId: string; estado: string; lectura: string }>(
      `/crm/oportunidades/${id}/llamada`,
      { resultado, nota }
    ),

  /** Alias explícito: la pantalla descarta de a una con este nombre. */
  descartarOportunidad: (id: string, motivo: string) =>
    enviarJson<{ descartada: boolean }>(`/crm/oportunidades/${id}/descartar`, { motivo }, "PATCH"),

  asignarVarias: (ids: string[], responsableId: string | null) =>
    enviarJson<{ tocadas: number; salteadas: number; avisos: string[] }>(
      "/crm/oportunidades/asignar-varias",
      { ids, responsableId }
    ),

  descartarVarias: (ids: string[], motivo: string) =>
    enviarJson<{ tocadas: number; salteadas: number; avisos: string[] }>(
      "/crm/oportunidades/descartar-varias",
      { ids, motivo }
    ),

  segmentoDesdeOportunidades: (ids: string[], nombre: string) =>
    enviarJson<{ segmentoId: string; clientes: number }>("/crm/oportunidades/segmento", {
      ids,
      nombre,
    }),

  /** Lo que no se pudo valorar, para Calidad de datos. */
  oportunidadesSinEstimar: () =>
    pedir<{ faltan: Array<{ origen: string; cuantas: number; falta: string }> }>(
      "/crm/oportunidades/sin-estimar"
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
