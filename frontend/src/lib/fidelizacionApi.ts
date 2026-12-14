import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente de fidelización — prompt 15a.
//
// LOS TIPOS DICEN LO QUE NO SE SABE, como en el 13 y el 14:
//
//   · `nps` es `number | null`: sin respuestas no hay NPS, y un cero
//     diría «mitad promotores, mitad detractores», que es una
//     afirmación;
//   · `costoBeneficios` ya se mide —es lo que la caja descontó al
//     aplicar los beneficios de ese programa— y sigue siendo `null`
//     cuando el programa no otorga ninguno: ahí «₡0» diría «ofrecimos
//     algo que no costó nada», y la verdad es que no se ofrece nada;
//   · `iaTema` y `tema` viajan separados: el primero es lo que propuso
//     el modelo, el segundo lo que confirmó una persona.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviarJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return apiFetch<T>(path, { method, token: getStoredToken(), body: JSON.stringify(body) });
}

// --- Programas --------------------------------------------------------

export interface PasoConfig {
  dia: number;
  accion: "mensaje" | "tarea";
  plantilla: string;
  asunto?: string;
  activo: boolean;
  guion?: string;
}

export interface ConfiguracionPrograma {
  pasos: PasoConfig[];
  beneficio?: { activo: boolean; porcentaje?: number; descripcion?: string };
  condolencia?: { activa: boolean; diaSiguiente: number; plantilla: string; tarjeta: boolean };
  enlaceResenas?: string | null;
  aspectos?: string[];
}

export interface Programa {
  id: string;
  tipo: string;
  activo: boolean;
  configuracion: ConfiguracionPrograma;
  actualizadoEn: string;
}

export interface Parametros {
  dueloDias: number;
  npsHorasEspera: number;
  npsDiasEntre: number;
  recuperacionNoReingresoMeses: number;
  recuperacionNoInteresaMeses: number;
  plazoQuejaHoras: number;
  plazoSugerenciaHoras: number;
}

// --- Inscripciones ----------------------------------------------------

export interface Inscripcion {
  id: string;
  tipo: string;
  propietarioId: string;
  cliente: string;
  pacienteId: string | null;
  paciente: string | null;
  pasoActual: number;
  estado: string;
  motivoCorte: string | null;
  proximoPasoEn: string | null;
  inscritaEn: string;
  pasos: number;
  pasosHechos: number;
}

// --- NPS y satisfacción ----------------------------------------------

export interface ReporteNps {
  respuestas: number;
  enviadas: number;
  promotores: number;
  neutrales: number;
  detractores: number;
  /** `null` sin respuestas: ver el encabezado. */
  nps: number | null;
  tasaRespuesta: number | null;
  lectura: string;
}

export interface RespuestaNps {
  id: string;
  cliente: string;
  propietarioId: string;
  paciente: string | null;
  medico: string | null;
  puntaje: number | null;
  clasificacion: string | null;
  comentario: string | null;
  respondidaEn: string | null;
  tareaId: string | null;
  tareaEstado: string | null;
}

export interface ReporteSatisfaccion {
  respuestas: number;
  promedio: number | null;
  porEstrellas: Record<string, number>;
  porMedico: Array<{ medico: string; respuestas: number; promedio: number }>;
  porServicio: Array<{ servicio: string; respuestas: number; promedio: number }>;
  porDia: Array<{ dia: string; respuestas: number; promedio: number }>;
  lectura: string;
}

// --- Voz del cliente --------------------------------------------------

export interface Tema {
  id: string;
  clave: string;
  etiqueta: string;
  responsableId: string | null;
  responsable: string | null;
  deLaPlataforma: boolean;
  activo: boolean;
}

export interface Comentario {
  id: string;
  propietarioId: string | null;
  cliente: string | null;
  paciente: string | null;
  medico: string | null;
  origen: string;
  canal: string;
  texto: string;
  quiereRespuesta: boolean;
  iaTema: string | null;
  iaTipo: string | null;
  iaSentimiento: string | null;
  iaUrgencia: string | null;
  iaCritico: boolean;
  iaCriticoMotivo: string | null;
  iaResumen: string | null;
  temaId: string | null;
  tema: string | null;
  tipo: string | null;
  corregida: boolean;
  estado: string;
  responsable: string | null;
  venceEn: string | null;
  vencido: boolean;
  escaladoEn: string | null;
  respuestaBorrador: string | null;
  respuesta: string | null;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoCierre: string | null;
  creadoEn: string;
}

export interface AnaliticaVoz {
  periodo: { desde: string; hasta: string };
  total: number;
  porTema: Array<{
    tema: string;
    menciones: number;
    mencionesAnterior: number;
    variacion: number | null;
    ejemplos: string[];
    lectura: string;
  }>;
  porTipo: Record<string, number>;
  buzon: {
    atendidosEnPlazo: number;
    atendidosFueraDePlazo: number;
    sinAtender: number;
    porcentajeEnPlazo: number | null;
    horasPromedio: number | null;
    lectura: string;
  };
  criticos: number;
  /**
   * El cruce de cada tema contra los datos reales (§8c).
   *
   * `apoya` tiene tres valores: `true` el dato acompaña la queja,
   * `false` NO la acompaña —y eso también es información—, `null` no se
   * puede saber con lo que hay cargado.
   */
  cruce: Array<{
    tema: string;
    menciones: number;
    dato: "ocupacion_agenda" | "ticket" | "volumen_medico";
    apoya: boolean | null;
    lectura: string;
  }>;
}

// --- Tablero ----------------------------------------------------------

export interface MetricaFidelizacion {
  clave: string;
  nombre: string;
  valor: number | null;
  formato: "porcentaje" | "entero" | "dinero" | "decimal";
  definicion: string;
  salvedad?: string;
}

export interface Tablero {
  periodo: { desde: string; hasta: string };
  metricas: MetricaFidelizacion[];
  programas: Array<{
    tipo: string;
    activas: number;
    completadas: number;
    cortadas: number;
    convertidas: number;
    ingresoAtribuido: number;
    /** `null` siempre, por ahora: ver el encabezado. */
    costoBeneficios: number | null;
    lectura: string;
  }>;
  detractores: { abiertas: number; resueltas: number; vencidas: number; lectura: string };
  nps: ReporteNps;
  satisfaccion: ReporteSatisfaccion;
  voz: AnaliticaVoz;
  calculadoEn: string;
}

const periodo = (desde?: string, hasta?: string) => {
  const q = new URLSearchParams();
  if (desde) q.set("desde", desde);
  if (hasta) q.set("hasta", hasta);
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const fidelizacionApi = {
  programas: () =>
    pedir<{
      programas: Programa[];
      etiquetas: Record<string, string>;
      parametros: Parametros;
      puedeConfigurar: boolean;
    }>("/fidelizacion/programas"),

  guardarPrograma: (tipo: string, datos: { activo: boolean; configuracion: ConfiguracionPrograma }) =>
    enviarJson<{ guardado: boolean }>(`/fidelizacion/programas/${tipo}`, datos, "PUT"),

  correr: () =>
    enviarJson<{
      programasSembrados: number;
      inscritosRecuperacion: number;
      inscritosBienvenida: number;
      inscritosAniversario: number;
      pasosEnviados: number;
      pasosOmitidos: number;
      tareasCreadas: number;
      convertidas: number;
      encuestasPedidas: number;
      comentariosClasificados: number;
      escalados: number;
    }>("/fidelizacion/correr", {}),

  inscripciones: (filtros: { cliente?: string; estado?: string; tipo?: string } = {}) => {
    const q = new URLSearchParams();
    if (filtros.cliente) q.set("cliente", filtros.cliente);
    if (filtros.estado) q.set("estado", filtros.estado);
    if (filtros.tipo) q.set("tipo", filtros.tipo);
    return pedir<{ inscripciones: Inscripcion[] }>(`/fidelizacion/inscripciones?${q.toString()}`);
  },

  cortar: (id: string, motivo: string) =>
    enviarJson<{ cortada: boolean }>(
      `/fidelizacion/inscripciones/${id}/cortar`,
      { motivo },
      "PATCH"
    ),

  nps: (desde?: string, hasta?: string) =>
    pedir<{
      periodo: { desde: string; hasta: string };
      reporte: ReporteNps;
      respuestas: RespuestaNps[];
    }>(`/fidelizacion/nps${periodo(desde, hasta)}`),

  satisfaccion: (desde?: string, hasta?: string) =>
    pedir<{ periodo: { desde: string; hasta: string }; reporte: ReporteSatisfaccion }>(
      `/fidelizacion/satisfaccion${periodo(desde, hasta)}`
    ),

  voz: (filtros: { estado?: string; tema?: string; criticos?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (filtros.estado) q.set("estado", filtros.estado);
    if (filtros.tema) q.set("tema", filtros.tema);
    if (filtros.criticos) q.set("criticos", "1");
    return pedir<{ comentarios: Comentario[]; temas: Tema[]; ocultandoPropios: boolean }>(
      `/fidelizacion/voz?${q.toString()}`
    );
  },

  clasificar: (id: string) =>
    enviarJson<{ critico: boolean; motivo: string | null }>(
      `/fidelizacion/voz/${id}/clasificar`,
      {}
    ),

  corregir: (id: string, datos: { temaId?: string; tipo?: string; responsableId?: string }) =>
    enviarJson<{ corregida: boolean }>(
      `/fidelizacion/voz/${id}/clasificacion`,
      datos,
      "PATCH"
    ),

  borrador: (id: string) =>
    enviarJson<{ borrador: string; aviso: string }>(`/fidelizacion/voz/${id}/borrador`, {}),

  responder: (id: string, texto: string) =>
    enviarJson<{ respondido: boolean }>(`/fidelizacion/voz/${id}/responder`, { texto }),

  cerrarComentario: (id: string, motivo: string) =>
    enviarJson<{ cerrado: boolean }>(`/fidelizacion/voz/${id}/cerrar`, { motivo }),

  analitica: (desde?: string, hasta?: string) =>
    pedir<AnaliticaVoz>(`/fidelizacion/voz/analitica${periodo(desde, hasta)}`),

  tablero: (desde?: string, hasta?: string) =>
    pedir<Tablero>(`/fidelizacion/tablero${periodo(desde, hasta)}`),
};

// ---------------------------------------------------------------------
// LAS PÁGINAS PÚBLICAS, SIN SESIÓN
// ---------------------------------------------------------------------
//
// `público: true` en `apiFetch` para que NO mande el token: el cliente
// de la clínica no tiene sesión, y mandar un token de otra persona
// —el de quien tenga el navegador abierto— sería peor que no mandar
// nada.

export interface TokenPublico {
  valido: boolean;
  mensaje?: string;
  yaRespondido?: boolean;
  tipo?: "nps" | "seguimiento_dia3" | "calificacion" | "voz";
  clinica?: { nombre: string; logoUrl: string | null };
  mascota?: string | null;
  datos?: { servicio?: string; conNps?: boolean; aspectos?: string[] } | null;
  tema?: unknown;
}

export const respuestaPublicaApi = {
  abrir: (tipo: string, token: string) =>
    apiFetch<TokenPublico>(`/respuesta/${tipo}/${token}`, { publico: true }),

  encuesta: (
    token: string,
    datos: {
      puntaje?: number;
      estrellas?: number;
      comentario?: string;
      aspectos?: Record<string, boolean>;
      sugerencia?: string;
    }
  ) =>
    apiFetch<{ gracias: string; enlaceResenas: string | null }>(
      `/respuesta/encuesta/${token}`,
      { method: "POST", publico: true, body: JSON.stringify(datos) }
    ),

  seguimiento: (token: string, datos: { como: "bien" | "igual" | "peor"; comentario?: string }) =>
    apiFetch<{ gracias: string }>(`/respuesta/seguimiento/${token}`, {
      method: "POST",
      publico: true,
      body: JSON.stringify(datos),
    }),

  sugerencia: (token: string, datos: { texto: string; quiereRespuesta: boolean }) =>
    apiFetch<{ gracias: string }>(`/respuesta/sugerencia/${token}`, {
      method: "POST",
      publico: true,
      body: JSON.stringify(datos),
    }),
};

// ---------------------------------------------------------------------
// PAQUETES PREPAGADOS Y REFERIDOS — prompt 15b.
//
// LOS TIPOS SIGUEN DICIENDO LO QUE NO SE SABE:
//
//   · `margenPct` y `ahorroPct` son `number | null`: sin precio de
//     lista no hay porcentaje, y un cero diría «no ahorra nada»;
//   · `componentesSinCosto` existe para que la pantalla pueda avisar
//     que el margen está CALCULADO CON COSTO INCOMPLETO, en vez de
//     mostrar un margen alto que en realidad es un costo que falta;
//   · `pasivo` no es «lo que entró»: es lo que la clínica DEBE. Va con
//     ese nombre en el tipo para que ninguna pantalla lo sume a los
//     ingresos del día.
// ---------------------------------------------------------------------

export interface ComponenteDePlantilla {
  id?: string;
  etiqueta: string;
  presentacionId?: string | null;
  servicioId?: string | null;
  grupo?: { servicios?: string[]; presentaciones?: string[] } | null;
  cantidad: number;
  intervaloMinDias?: number | null;
  calendario?: { tipo: "edad_semanas" | "cada_dias"; valores?: number[]; valor?: number } | null;
  valorReferencia?: number | null;
}

export interface EconomiaDelPaquete {
  precioDeLista: number;
  precio: number;
  ahorroCliente: number;
  ahorroPct: number | null;
  costoEstimado: number;
  componentesSinCosto: number;
  margen: number;
  margenPct: number | null;
  margenMinimo: number;
  bajoElMinimo: boolean;
}

export interface Plantilla {
  id: string;
  codigo: string;
  version: number;
  vigente: boolean;
  nombre: string;
  descripcion: string | null;
  categoria: string;
  precio: number;
  alcance: "una_mascota" | "compartido" | "cualquier_mascota";
  restricciones: Record<string, unknown>;
  vigenciaDias: number;
  vigenciaDesde: string;
  alVencer: string;
  alVencerPct: number | null;
  graciaDias: number | null;
  beneficios: unknown[];
  activa: boolean;
  cupoMaximo: number | null;
  venderEnAtencion: boolean;
  permiteCongelar: boolean;
  permiteTransferir: boolean;
  cancelacion: string;
  cancelacionCargoPct: number;
  facturaAl: string;
  codigoCabys: string | null;
  codigoTarifaIva: string | null;
  lineaNegocio: string | null;
  vendidos: number;
  componentes: Array<{
    id: string;
    etiqueta: string;
    presentacionId: string | null;
    servicioId: string | null;
    grupo: { servicios?: string[]; presentaciones?: string[] } | null;
    cantidad: number;
    intervaloMinDias: number | null;
    calendario: unknown;
    valorReferencia: number;
  }>;
}

export interface CategoriaPaquete {
  clave: string;
  etiqueta: string;
  deLaPlataforma: boolean;
  activa: boolean;
}

export interface PaqueteVendidoEnLista {
  id: string;
  plantilla: string;
  cliente: string;
  paciente: string | null;
  estado: string;
  compradoEn: string;
  venceEn: string;
  precioCobrado: number;
  usado: number;
  total: number;
  /** Lo que la clínica todavía le debe a este cliente. */
  pasivo: number;
}

export interface PaqueteDelCliente {
  id: string;
  plantillaId: string;
  nombre: string;
  categoria: string;
  estado: string;
  venceEn: string;
  pacienteId: string | null;
  paciente: string | null;
  precioCobrado: number;
  pasivo: number;
  componentes: Array<{
    componenteId: string;
    etiqueta: string;
    total: number;
    usado: number;
    disponible: number;
    valorReferencia: number;
    ultimoUsoEn: string | null;
    /** Qué cubre: hace falta para marcar el tipo de cita cubierto. */
    servicioId: string | null;
    presentacionId: string | null;
  }>;
  insignia: string;
}

export interface BeneficioPendiente {
  id: string;
  tipo: string;
  monto: number | null;
  porcentaje: number | null;
  servicioId: string | null;
  servicio: string | null;
  venceEn: string | null;
  texto: string;
}

export interface ConsumoDePaquete {
  id: string;
  fecha: string;
  etiqueta: string;
  cantidad: number;
  valorReconocido: number;
  paciente: string | null;
  persona: string | null;
  autorizado: boolean;
  motivo: string | null;
}

export interface OperacionDePaquete {
  tipo: string;
  motivo: string;
  datos: unknown;
  persona: string | null;
  fecha: string;
}

export interface Reembolso {
  valorNoConsumido: number;
  cargo: number;
  aDevolver: number;
  politica: string;
  explicacion: string;
}

export interface PasivoDePaquetes {
  aFecha: string;
  cobrado: number;
  reconocido: number;
  pasivo: number;
  paquetes: number;
  porPlantilla: Array<{ plantilla: string; paquetes: number; cobrado: number; pasivo: number }>;
  salvedades: string[];
}

export interface IngresoDePaquetes {
  periodo: { desde: string; hasta: string };
  porConsumo: number;
  porVencimiento: number;
  aCredito: number;
  consumos: number;
  lectura: string;
}

export interface RentabilidadDePlantilla {
  plantillaId: string;
  plantilla: string;
  version: number;
  vendidos: number;
  cobrado: number;
  costoConsumido: number;
  costoComprometido: number;
  margen: number;
  margenPct: number | null;
  tasaConsumoPct: number | null;
  vencidosSinUsar: number;
  salvedad: string;
}

export type TipoBeneficio =
  | "credito"
  | "descuento"
  | "servicio_gratis"
  | "sesion_extra"
  | "producto_gratis"
  | "ninguno";

/** A qué aplica un descuento, y qué queda afuera. */
export interface AlcanceDelDescuento {
  lineas?: string[];
  categorias?: string[];
  servicios?: string[];
  productos?: string[];
}

export interface Beneficio {
  tipo: TipoBeneficio;
  monto?: number;
  porcentaje?: number;
  servicioId?: string;
  lineaNegocio?: string;
  // LOS LÍMITES DEL PUNTO 15. El backend los valida en
  // `fidelizacion/beneficioDeReferido.ts` y los impone en la caja: acá
  // solo se editan y se muestran.
  topeColones?: number;
  margenMinimoPct?: number;
  aplicaA?: AlcanceDelDescuento;
  excluye?: AlcanceDelDescuento;
  servicios?: string[];
  valorMaximo?: number;
  paqueteId?: string;
  productoId?: string;
  unidades?: number;
  aportadoPor?: "clinica" | "patrocinador";
}

export interface ReglaDelPrograma {
  id?: string;
  /** NULL = la regla por defecto de la versión. */
  lineaNegocio: string | null;
  rol: "refiere" | "referido";
  beneficio: Beneficio;
}

export interface VersionDelPrograma {
  id: string;
  version: number;
  nombre: string | null;
  vigenteDesde: string;
  vigenteHasta: string | null;
  activo: boolean;
  condiciones: {
    beneficioRefiere: Beneficio;
    beneficioReferido: Beneficio;
    montoMinimo: number | null;
    diasParaCalificar: number;
    beneficioVenceDias: number;
    topeAnual: number;
    rechazarMismoContacto: boolean;
  };
  reglas: ReglaDelPrograma[];
}

export interface FilaDeVersion {
  versionId: string;
  version: number;
  nombre: string | null;
  vigenteDesde: string;
  vigenteHasta: string | null;
  vigente: boolean;
  activo: boolean;
  promesa: string;
  registrados: number;
  premiados: number;
  pendientes: number;
  vencidos: number;
  conversionPct: number | null;
  ventasGeneradas: number;
  costoAplicado: number;
  costoDeLaClinica: number;
  aporteDePatrocinadores: number;
  retorno: number | null;
  lectura: string;
}

export interface OpcionesDeReglas {
  lineasNegocio: Array<{ codigo: string; nombre: string }>;
  servicios: Array<{ id: string; nombre: string }>;
  productos: Array<{ id: string; nombre: string; categoria: string | null }>;
  categorias: string[];
}

export interface ConfigReferidos {
  activo: boolean;
  beneficioRefiere: Beneficio;
  beneficioReferido: Beneficio;
  montoMinimo: number | null;
  diasParaCalificar: number;
  beneficioVenceDias: number;
  topeAnual: number;
  rechazarMismoContacto: boolean;
  textoParaCompartir: string | null;
}

export interface Embajador {
  propietarioId: string;
  cliente: string;
  codigo: string | null;
  referidos: number;
  premiados: number;
  pendientes: number;
  generado: number;
  lectura: string;
}

export interface ReporteReferidos {
  registrados: number;
  calificados: number;
  premiados: number;
  vencidos: number;
  rechazados: number;
  conversionPct: number | null;
  costoOtorgado: number;
  costoUsado: number;
  ingresoGenerado: number;
  lectura: string;
  alertas: Array<{ cliente: string; motivo: string }>;
}

export interface ReferidoDeCliente {
  id: string;
  cliente: string;
  estado: string;
  registradoEn: string;
  calificaHasta: string;
}

export interface DatosPublicosDelCodigo {
  codigo: string;
  clinica: string;
  quienRefiere: string;
  beneficioTexto: string;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
}

export const paquetesApi = {
  // --- El catálogo ---------------------------------------------------
  /**
   * Borra una plantilla que nunca se vendió.
   *
   * Un 409 NO es una falla: es «esto ya se vendió, desactivalo». La
   * pantalla lo distingue por `sePuedeDesactivar`.
   */
  borrarPlantilla: (id: string) =>
    enviarJson<{ borradas: number; codigo: string }>(
      `/fidelizacion/paquetes/plantillas/${id}`,
      {},
      "DELETE"
    ),

  plantillas: (soloVigentes = false) =>
    pedir<{ plantillas: Plantilla[]; categorias: CategoriaPaquete[] }>(
      `/fidelizacion/paquetes/plantillas${soloVigentes ? "?vigentes=true" : ""}`
    ),

  economia: (datos: {
    precio: number | null;
    descuentoPct: number | null;
    componentes: ComponenteDePlantilla[];
  }) => enviarJson<EconomiaDelPaquete>("/fidelizacion/paquetes/plantillas/economia", datos),

  guardarPlantilla: (datos: unknown) =>
    enviarJson<{ id: string; version: number }>("/fidelizacion/paquetes/plantillas", datos),

  activar: (id: string, activa: boolean) =>
    enviarJson<{ ok: true }>(`/fidelizacion/paquetes/plantillas/${id}/activa`, { activa }),

  // --- Venta y consumo -----------------------------------------------
  /**
   * Los motivos por los que NO se le puede vender a esa mascota. Lista
   * vacía significa que sí. Son FRASES, no códigos: salen escritas para
   * poder leérselas al cliente en el mostrador.
   */
  restricciones: (plantillaId: string, pacienteId?: string | null) =>
    pedir<{ incumplidas: string[] }>(
      `/fidelizacion/paquetes/restricciones/${plantillaId}${
        pacienteId ? `?pacienteId=${encodeURIComponent(pacienteId)}` : ""
      }`
    ),

  vender: (datos: {
    plantillaId: string;
    cuentaId: string;
    propietarioId: string;
    pacienteId?: string | null;
    origen?: "mostrador" | "atencion";
    atencionId?: string | null;
  }) =>
    enviarJson<{
      id: string;
      nombre: string;
      vence: string;
      /** Dónde quedó: la pantalla no siempre la sabe de antemano. */
      cuentaId: string;
      leyenda?: string | null;
      saldos: unknown[];
    }>("/fidelizacion/paquetes/vender", datos),

  cobertura: (q: {
    propietarioId: string;
    pacienteId?: string | null;
    presentacionId?: string | null;
    servicioId?: string | null;
  }) => {
    const p = new URLSearchParams({ propietarioId: q.propietarioId });
    if (q.pacienteId) p.set("pacienteId", q.pacienteId);
    if (q.presentacionId) p.set("presentacionId", q.presentacionId);
    if (q.servicioId) p.set("servicioId", q.servicioId);
    return pedir<{
      coberturas: Array<{
        paqueteId: string;
        paqueteNombre: string;
        componenteId: string;
        componenteEtiqueta: string;
        disponible: number;
        valorReferencia: number;
        venceEn: string;
        bloqueo: string | null;
        autorizable: boolean;
      }>;
    }>(`/fidelizacion/paquetes/cobertura?${p.toString()}`);
  },

  consumir: (datos: Record<string, unknown>) =>
    enviarJson<{
      consumoId: string;
      paqueteId: string;
      valorReconocido: number;
      disponible: number;
      agotado: boolean;
      avisos: string[];
    }>("/fidelizacion/paquetes/consumir", datos),

  // --- Los paquetes vendidos -----------------------------------------
  delCliente: (propietarioId: string) =>
    pedir<{ paquetes: PaqueteDelCliente[]; beneficios: BeneficioPendiente[] }>(
      `/fidelizacion/paquetes/cliente/${propietarioId}`
    ),

  vendidos: (filtros: { plantillaId?: string; estado?: string; venceAntesDe?: string } = {}) => {
    const p = new URLSearchParams();
    if (filtros.plantillaId) p.set("plantillaId", filtros.plantillaId);
    if (filtros.estado) p.set("estado", filtros.estado);
    if (filtros.venceAntesDe) p.set("venceAntesDe", filtros.venceAntesDe);
    const q = p.toString();
    return pedir<{ paquetes: PaqueteVendidoEnLista[] }>(
      `/fidelizacion/paquetes/vendidos${q ? `?${q}` : ""}`
    );
  },

  detalle: (id: string) =>
    pedir<{
      consumos: ConsumoDePaquete[];
      operaciones: OperacionDePaquete[];
      reembolso: Reembolso;
      /** El dueño actual, para no ofrecerle transferirle a sí mismo. */
      propietarioId: string;
      pacienteId: string | null;
      /** Si la plantilla lo permite. El botón no existe cuando no. */
      permiteTransferir: boolean;
      /** Los saldos por componente, para poder corregir uno (A5). */
      saldos: Array<{
        componenteId: string;
        etiqueta: string;
        usado: number;
        total: number;
        valorReferencia: number;
      }>;
    }>(`/fidelizacion/paquetes/${id}/detalle`),

  // --- Las operaciones, todas con motivo -----------------------------
  congelar: (id: string, motivo: string) =>
    enviarJson<unknown>(`/fidelizacion/paquetes/${id}/congelar`, { motivo }),
  reactivar: (id: string, motivo: string) =>
    enviarJson<{ venceEn: string; diasCongelado: number }>(
      `/fidelizacion/paquetes/${id}/reactivar`,
      { motivo }
    ),
  extender: (id: string, dias: number, motivo: string) =>
    enviarJson<{ venceEn: string }>(`/fidelizacion/paquetes/${id}/extender`, { dias, motivo }),
  transferir: (
    id: string,
    datos: { propietarioId?: string | null; pacienteId?: string | null; motivo: string }
  ) => enviarJson<unknown>(`/fidelizacion/paquetes/${id}/transferir`, datos),
  cancelar: (id: string, datos: { motivo: string; comoCredito: boolean }) =>
    enviarJson<{ aDevolver: number; creditoId: string | null }>(
      `/fidelizacion/paquetes/${id}/cancelar`,
      datos
    ),
  ajustar: (id: string, datos: { componenteId: string; usado: number; motivo: string }) =>
    enviarJson<unknown>(`/fidelizacion/paquetes/${id}/ajustar`, datos),

  // --- La contabilidad -----------------------------------------------
  finanzas: (q: { desde?: string; hasta?: string; aFecha?: string } = {}) => {
    const p = new URLSearchParams();
    if (q.desde) p.set("desde", q.desde);
    if (q.hasta) p.set("hasta", q.hasta);
    if (q.aFecha) p.set("aFecha", q.aFecha);
    const s = p.toString();
    return pedir<{
      pasivo: PasivoDePaquetes;
      ingreso: IngresoDePaquetes;
      rentabilidad: RentabilidadDePlantilla[];
    }>(`/fidelizacion/paquetes/finanzas${s ? `?${s}` : ""}`);
  },
};

export const referidosApi = {
  configuracion: () => pedir<ConfigReferidos>("/fidelizacion/referidos/configuracion"),
  guardarConfiguracion: (datos: Partial<ConfigReferidos>) =>
    enviarJson<ConfigReferidos>("/fidelizacion/referidos/configuracion", datos),

  codigoDe: (propietarioId: string) =>
    pedir<{ codigo: string; enlace: string; referidos: ReferidoDeCliente[] }>(
      `/fidelizacion/referidos/codigo/${propietarioId}`
    ),

  registrar: (datos: {
    codigo?: string | null;
    quienRefiereId?: string | null;
    referidoId: string;
  }) =>
    enviarJson<{
      referidoId: string | null;
      estado: string;
      motivo?: string;
      quienRefiere?: string;
    }>("/fidelizacion/referidos/registrar", datos),

  calificar: () =>
    enviarJson<{ calificados: number; premiados: number; detalle: unknown[] }>(
      "/fidelizacion/referidos/calificar",
      {}
    ),

  /**
   * Aplica un beneficio de referido.
   *
   * CON `cargoId` se aplica DE VERDAD (revisión de la tarde del
   * 2026-11-30, §5): el descuento entra en esa línea con su motivo y su
   * código de Hacienda. Sin `cargoId` solo se marca, que es el caso de
   * los beneficios que no van a una línea —la sesión extra de un
   * paquete—.
   */
  aplicarBeneficio: (id: string, cargoId?: string | null) =>
    enviarJson<{ ok: true; descuento?: number; lectura?: string }>(
      `/fidelizacion/referidos/beneficios/${id}/aplicar`,
      { cargoId }
    ),

  reporte: () =>
    pedir<{ reporte: ReporteReferidos; embajadores: Embajador[] }>(
      "/fidelizacion/referidos/reporte"
    ),

  // --- Versiones del programa y reglas por linea (punto 15) ----------

  versiones: () =>
    pedir<{ vigente: VersionDelPrograma; versiones: VersionDelPrograma[] }>(
      "/fidelizacion/referidos/versiones"
    ),

  /**
   * Guarda las reglas por linea de negocio.
   *
   * DEVUELVE `abrioVersion` porque cambiar una regla abre una version
   * nueva del programa: la pantalla tiene que poder decir «de ahora en
   * mas la promesa es otra; los referidos que ya estaban esperando
   * conservan la anterior».
   */
  guardarReglas: (datos: { nombre?: string | null; reglas: ReglaDelPrograma[] }) =>
    enviarJson<{ version: VersionDelPrograma; abrioVersion: boolean }>(
      "/fidelizacion/referidos/reglas",
      datos
    ),

  tableroDeVersiones: () =>
    pedir<{ versiones: FilaDeVersion[] }>("/fidelizacion/referidos/tablero-versiones"),

  opcionesDeReglas: () => pedir<OpcionesDeReglas>("/fidelizacion/referidos/opciones"),

  /**
   * La página pública del enlace. SIN SESIÓN: la abre quien recibió el
   * mensaje.
   *
   * DEVUELVE UN ENVOLTORIO Y NO LOS DATOS SUELTOS, igual que las páginas
   * públicas del 15a: un código inválido es un 200 con `valido: false`,
   * porque la página tiene que poder mostrar el mensaje.
   */
  publico: (codigo: string) =>
    apiFetch<{
      valido: boolean;
      mensaje?: string;
      datos?: DatosPublicosDelCodigo;
      tema?: { primario?: string; logoUrl?: string | null; nombre?: string } | null;
    }>(`/referido/${encodeURIComponent(codigo)}`, { publico: true }),
};

// ---------------------------------------------------------------------
// «DEJAR DE RECIBIR ESTOS AVISOS» — la página pública del pie del correo
//
// Vive acá y no en un archivo propio porque comparte todo con las cuatro
// páginas públicas de arriba: sin sesión, por token, con la marca de la
// clínica. Un archivo nuevo para dos llamadas sería un archivo nuevo.
// ---------------------------------------------------------------------
export interface EstadoDeBajaDeAvisos {
  valido: boolean;
  mensaje?: string;
  clinica?: { nombre: string; logoUrl: string | null };
  nombre?: string | null;
  /** `true` = hoy recibe los avisos automáticos. */
  recibe?: boolean;
  tema?: unknown;
}

export const bajaAvisosApi = {
  abrir: (token: string) =>
    apiFetch<EstadoDeBajaDeAvisos>(`/baja-avisos/${token}`, { publico: true }),

  cambiar: (token: string, recibir: boolean) =>
    apiFetch<{ recibe: boolean; mensaje: string }>(`/baja-avisos/${token}`, {
      method: "POST",
      publico: true,
      body: JSON.stringify({ recibir }),
    }),
};
