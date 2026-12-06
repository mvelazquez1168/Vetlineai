import { obtenerEnv } from "../lib/runtimeEnv";

// ---------------------------------------------------------------------
// LAS LLAMADAS DE LA APP DEL CLIENTE.
//
// MÓDULO APARTE DE `lib/api.ts`, Y ESA ES SU RAZÓN DE EXISTIR.
//
// `lib/api.ts` manda el token del PERSONAL en toda llamada por omisión
// (el arreglo del defecto del 2026-11-27: «lo seguro no se pide»). En un
// teléfono compartido —el de la recepcionista que además es clienta de
// la clínica— reusarlo acá mandaría su token de personal a los endpoints
// del cliente. No rompería nada visible, y eso es lo peor.
//
// Así que la app del cliente tiene su propio módulo, con su propia clave
// de almacenamiento y su propio encabezado. Los dos mundos no se tocan.
// ---------------------------------------------------------------------

const API = obtenerEnv("VITE_API_URL") ?? "http://localhost:4000/api";

/**
 * La clave del token, con su propio prefijo.
 *
 * `vetline_cliente:` y no `vetplatform_`: comparten `localStorage`
 * porque comparten origen, y dos claves que se parecen son dos claves
 * que alguien va a confundir.
 *
 * LA CLAVE LLEVA EL SLUG DE LA CLÍNICA. Un teléfono puede ser cliente de
 * dos clínicas distintas, y la sesión de una no sirve para la otra: sin
 * el slug, entrar a la segunda cerraría la primera sin avisar.
 */
function claveToken(slug: string): string {
  return `vetline_cliente:token:${slug}`;
}

export function tokenGuardado(slug: string): string | null {
  try {
    return localStorage.getItem(claveToken(slug));
  } catch {
    // Safari en modo privado puede negar `localStorage`. Sin token la
    // app pide el correo otra vez, que es un inconveniente y no un
    // error.
    return null;
  }
}

export function guardarToken(slug: string, token: string): void {
  try {
    localStorage.setItem(claveToken(slug), token);
  } catch {
    /* ver arriba */
  }
}

export function olvidarToken(slug: string): void {
  try {
    localStorage.removeItem(claveToken(slug));
    olvidarTodoLoGuardado(slug);
  } catch {
    /* ver arriba */
  }
}

export class ErrorDeApi extends Error {
  constructor(
    public readonly estado: number,
    mensaje: string,
    public readonly cuerpo?: unknown
  ) {
    super(mensaje);
    this.name = "ErrorDeApi";
  }
}

/** Lo que se muestra cuando no hay red. Una sola frase, en un solo lugar. */
export const SIN_CONEXION = "Sin conexión";

export class ErrorSinConexion extends Error {
  constructor() {
    super(SIN_CONEXION);
    this.name = "ErrorSinConexion";
  }
}

async function llamar<T>(
  ruta: string,
  opciones: {
    metodo?: string;
    cuerpo?: unknown;
    slug?: string;
    /** `true` para las rutas de `/publico`, que no llevan token. */
    publico?: boolean;
    formulario?: FormData;
  } = {}
): Promise<T> {
  const cabeceras: Record<string, string> = {};
  if (!opciones.publico) {
    const token = opciones.slug ? tokenGuardado(opciones.slug) : null;
    if (!token) throw new ErrorDeApi(401, "Su sesión no está iniciada.");
    cabeceras.Authorization = `Bearer ${token}`;
  }
  if (opciones.cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";

  let respuesta: Response;
  try {
    respuesta = await fetch(`${API}${ruta}`, {
      method: opciones.metodo ?? (opciones.cuerpo !== undefined || opciones.formulario ? "POST" : "GET"),
      headers: cabeceras,
      body: opciones.formulario
        ? opciones.formulario
        : opciones.cuerpo !== undefined
          ? JSON.stringify(opciones.cuerpo)
          : undefined,
    });
  } catch {
    // `fetch` solo tira por red. Un 500 no llega acá.
    throw new ErrorSinConexion();
  }

  if (respuesta.status === 204) return undefined as T;

  const texto = await respuesta.text();
  let datos: unknown = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = null;
  }

  if (!respuesta.ok) {
    const mensaje =
      (datos && typeof datos === "object" && typeof (datos as { error?: string }).error === "string"
        ? (datos as { error: string }).error
        : null) ?? "No se pudo completar la operación.";
    // LA SESIÓN QUE DEJÓ DE SERVIR se borra acá, en el único lugar por el
    // que pasan todas las llamadas: si cada pantalla tuviera que
    // acordarse, la que se olvide quedaría en un bucle de 401.
    if (respuesta.status === 401 && opciones.slug) olvidarToken(opciones.slug);
    throw new ErrorDeApi(respuesta.status, mensaje, datos);
  }
  return datos as T;
}

// =====================================================================
// LO ÚLTIMO QUE SE VIO, PARA CUANDO NO HAY CONEXIÓN
// =====================================================================
//
// EL SERVICE WORKER NO PUEDE HACER ESTO, y es la razón por la que está
// acá. `vite.config.ts` declara `/api/*` como `NetworkOnly` por una
// decisión de privacidad explícita y comentada: sin conexión, la API
// FALLA en vez de servir datos clínicos viejos guardados en el teléfono.
// Invertir esa regla para la app del cliente la invertiría para la app
// de la clínica también.
//
// Así que el «sin conexión» del punto 7 lo resuelve la app: guarda lo
// último que mostró —las mascotas y el carné, lo que el prompt enumera— y
// lo vuelve a mostrar con su fecha y el aviso. Tres consecuencias
// buenas: el alcance es exactamente el pedido (no se cachea todo),
// «nada se edita sin conexión» es cierto por construcción porque esto
// solo guarda lecturas, y al cerrar sesión se borra.

function claveCache(slug: string, que: string): string {
  return `vetline_cliente:cache:${slug}:${que}`;
}

export interface Guardado<T> {
  datos: T;
  /** Cuándo se guardó, en ISO. Es lo que la app muestra en el aviso. */
  cuando: string;
}

export function guardar<T>(slug: string, que: string, datos: T): void {
  try {
    localStorage.setItem(
      claveCache(slug, que),
      JSON.stringify({ datos, cuando: new Date().toISOString() })
    );
  } catch {
    /* sin espacio o sin permiso: el aviso de sin conexión dirá que no hay nada */
  }
}

export function leerGuardado<T>(slug: string, que: string): Guardado<T> | null {
  try {
    const crudo = localStorage.getItem(claveCache(slug, que));
    if (!crudo) return null;
    const v = JSON.parse(crudo) as Guardado<T>;
    return v && typeof v.cuando === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Al cerrar sesión no queda nada de esta clínica en el teléfono. */
export function olvidarTodoLoGuardado(slug: string): void {
  try {
    const prefijo = `vetline_cliente:cache:${slug}:`;
    const aBorrar: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefijo)) aBorrar.push(k);
    }
    for (const k of aBorrar) localStorage.removeItem(k);
  } catch {
    /* nada que borrar */
  }
}

// =====================================================================
// LOS TIPOS DE LA API
// =====================================================================

export interface TemaCalculado {
  primario: string;
  primarioHover: string;
  primarioSuave: string;
  primarioOscuro: string;
  primarioBorde: string;
  sobrePrimario: string;
  primarioTexto: string;
}

export type MarcaDeLaClinica =
  | { existe: false }
  | {
      existe: true;
      slug: string;
      nombre: string;
      telefono: string | null;
      logoUrl: string | null;
      tema: TemaCalculado;
      minutosDelCodigo: number;
    };

export type EstadoPreventivo = "al_dia" | "por_vencer" | "vencida" | "sin_fecha";
export type Tono = "ok" | "aviso" | "alerta" | "neutro";

export interface LineaPreventiva {
  serie: string;
  etiqueta: string;
  ultimaAplicacion: string;
  proxima: string | null;
  estado: EstadoPreventivo;
  etiquetaEstado: string;
  tono: Tono;
  historico: boolean;
}

// =====================================================================
// FASE 2 · DESPUÉS DE LA VISITA
// =====================================================================

export interface Novedad {
  tipo: "informe" | "documento" | "resultado";
  referenciaId: string;
  pacienteId: string;
  pacienteNombre: string;
  titulo: string;
  detalle: string | null;
  publicadoEn: string | null;
}

export interface ContadorDeSeccion {
  total: number;
  nuevos: number;
}

export interface VisitaEnLista {
  informeId: string;
  fecha: string | null;
  medico: string | null;
  queEncontramos: string;
  nuevo: boolean;
}

export interface InformeDeVisita {
  id: string;
  pacienteId: string;
  paciente: string;
  fecha: string | null;
  queEncontramos: string;
  queHacemos: string;
  cuandoLlamar: string;
  proximoControl: string;
  controlFecha: string | null;
  revisadoPor: string | null;
  /** La factura de la visita, si hay una sola y Hacienda la aceptó. */
  comprobanteId?: string | null;
}

export interface HorarioDeDosis {
  id: string;
  hora: string;
  dada: boolean;
}

export interface LineaDeReceta {
  itemId: string;
  medicamento: string;
  dosis: string | null;
  via: string | null;
  frecuencia: string | null;
  duracion: string | null;
  indicaciones: string | null;
  dia: number | null;
  dias: number | null;
  horarios: HorarioDeDosis[];
}

export interface RecetaDelCliente {
  id: string;
  atencionId: string | null;
  pacienteId: string;
  emitidaEn: string | null;
  vigente: boolean;
  recordarDosis: boolean;
  instrucciones: string | null;
  lineas: LineaDeReceta[];
}

export interface DocumentoCompartido {
  id: string;
  nombre: string;
  tipo: string | null;
  descripcion: string | null;
  fecha: string | null;
  pacienteId: string;
  deVetlineAi: boolean;
  vistoEn: string | null;
  publicadoEn: string | null;
}

export interface ValorDeResultado {
  analito: string;
  valor: string | null;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  bandera: string | null;
  estado: "normal" | "algo_alto" | "algo_bajo" | "fuera_de_rango" | "sin_rango";
  tendencia: "sube" | "baja" | "igual" | null;
}

export interface ResultadoDelCliente {
  interpretacionId: string;
  estudioId: string;
  pacienteId: string;
  tipoEstudio: string;
  fecha: string | null;
  laboratorio: string | null;
  comentario: string;
  valores: ValorDeResultado[];
  vistoEn: string | null;
  publicadoEn: string | null;
  archivoId: string | null;
}

export interface EvolucionDeAnalito {
  analito: string;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  puntos: Array<{ fecha: string; valor: number }>;
  queSignifica: string | null;
}

export interface DosisDeHoy {
  horarioId: string;
  hora: string;
  medicamento: string;
  dosis: string | null;
  pacienteId: string;
  pacienteNombre: string;
  dada: boolean;
}

export interface SeguimientoPendiente {
  id: string;
  pacienteId: string;
  pacienteNombre: string;
  atencionId: string;
  pedirEn: string;
}

export interface Mascota {
  id: string;
  nombre: string;
  especie: string | null;
  raza: string | null;
  sexo: string | null;
  edad: string | null;
  fotoUrl: string | null;
  pesoKg: number | null;
  pesoFecha: string | null;
  estado: string;
  resumenPreventivo: { texto: string; tono: Tono };
  dosisPendientesHoy: number;
}

export interface Ficha extends Mascota {
  vacunas: LineaPreventiva[];
  desparasitaciones: LineaPreventiva[];
  tieneCarne: boolean;
  visitas: ContadorDeSeccion;
  documentos: ContadorDeSeccion;
  resultados: ContadorDeSeccion;
}

export interface Inicio {
  cliente: { nombre: string };
  clinica: { nombre: string; telefono: string | null };
  mascotas: Mascota[];
  mascotasInactivas: Mascota[];
  loProximo: Novedad[];
  dosisPendientesHoy: number;
}

export interface TerminosVigentes {
  id: string;
  version: number;
  resumen: string[];
  terminos: string;
  privacidad: string;
  vigenteDesde: string;
}

export interface EstadoDeAceptacion {
  terminos: TerminosVigentes | null;
  aceptado: boolean;
}

export interface DosisDelCarne {
  etiqueta: string;
  tipo: "vacunacion" | "desparasitacion";
  aplicada: string;
  proxima: string | null;
  historico: boolean;
}

export interface Carne {
  emitidoEn: string;
  clinica: { nombre: string; direccion: string | null; telefono: string | null };
  paciente: { nombre: string; especie: string | null; raza: string | null; sexo: string | null };
  responsable: { nombre: string };
  dosis: DosisDelCarne[];
  urlVerificacion: string;
}

export type CarnePublico =
  | { valido: false }
  | {
      valido: true;
      emitidoEn: string;
      clinica: { nombre: string };
      paciente: { nombre: string; especie: string | null; raza: string | null; sexo: string | null };
      responsable: { nombre: string };
      dosis: DosisDelCarne[];
    };

export interface FichaParaElegir {
  id: string;
  nombre: string;
  mascotas: number;
}

export type ResultadoEntrar =
  | { token: string; venceEn: string; nombre: string }
  | { elegir: FichaParaElegir[] };

// =====================================================================
// LAS LLAMADAS
// =====================================================================

// ---------------------------------------------------------------------
// FASE 3 · CITAS Y CUENTA
// ---------------------------------------------------------------------

export interface CitaProxima {
  id: string;
  fecha: string;
  hora: string;
  pacienteId: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  estado: "pendiente" | "confirmada";
  pedidaDesdeApp: boolean;
  puedeCambiar: boolean;
}

export interface CitaAnterior {
  id: string;
  fecha: string;
  paciente: string;
  servicio: string | null;
  informeId: string | null;
}

export interface SolicitudPendiente {
  id: string;
  fecha: string;
  hora: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  estado: string;
  retenerHasta: string;
  propuestaFecha: string | null;
  propuestaHora: string | null;
  respuesta: string | null;
}

export interface CitaSugerida {
  id: string;
  pacienteId: string;
  paciente: string;
  titulo: string;
  motivo: string | null;
  sugeridaPara: string | null;
  servicioId: string | null;
}

export interface MisCitas {
  proximas: CitaProxima[];
  sugeridas: CitaSugerida[];
  solicitudes: SolicitudPendiente[];
  anteriores: CitaAnterior[];
  reservas: { activo: boolean; modo: "automatica" | "solicitud" };
  clinica: { nombre: string; direccion: string | null; telefono: string | null };
}

export interface ServicioReservable {
  id: string;
  tipoCitaId: string;
  etiqueta: string;
  indicaciones: string | null;
  duracionMinutos: number;
  medicos: Array<{ id: string; nombre: string }>;
}

export interface Reservables {
  activo: boolean;
  modo?: "automatica" | "solicitud";
  diasAFuturo?: number;
  servicios: ServicioReservable[];
}

export interface CuentaDelCliente {
  cuenta: { nombre: string; email: string | null; telefono: string | null; direccion: string | null };
  avisos: Array<{ grupo: string; etiqueta: string; activo: boolean }>;
  mascotas: {
    activas: Array<{ id: string; nombre: string; especie: string; estado: string }>;
    otras: Array<{ id: string; nombre: string; especie: string; estado: string }>;
  };
}

// ---------------------------------------------------------------------
// PROMPT 17 · BANNERS
// ---------------------------------------------------------------------

export interface BannerDelCliente {
  id: string;
  titulo: string;
  textoCorto: string | null;
  etiqueta: string | null;
  boton: string;
  imagenUrl: string | null;
  destinoTipo: "contenido" | "pdf" | "url" | "accion";
  urlExterna: string | null;
  accion: string | null;
  accionRef: string | null;
  compartible: boolean;
  /** Ya firmado y con vencimiento; lo arma el servidor. */
  pdfUrl: string | null;
}

// =====================================================================
// COMPARTE Y GANA · prompt 17b
// =====================================================================

export type EstadoDeReto = "suma" | "ya_sumo" | "esperando" | "agotado" | "no_aplica";

export interface RetoDelBanner {
  estado: EstadoDeReto;
  retos: number;
  nombres: string[];
  /** La frase lista para mostrar. La arma el servidor. */
  lectura: string;
}

export interface ProgresoDeReto {
  retoId: string;
  nombre: string;
  clase: "compartir" | "seguir_instagram";
  periodoInicio: string;
  seReinicia: string;
  meta: number;
  verificados: number;
  esperando: number;
  faltan: number;
  premiosDelCliente: number;
  yaLlegoASuTope: boolean;
  cupoRestante: number | null;
  cupoTotal: number | null;
  agotado: boolean;
  premioEtiqueta: string;
  reglamentoTexto: string | null;
  tieneReglamentoPdf: boolean;
  patrocinado: boolean;
}

export interface PublicacionDelReto {
  id: string;
  titulo: string;
  imagenUrl: string | null;
  reto: RetoDelBanner;
}

export interface CuentaDeInstagram {
  vinculada: boolean;
  usuario: string | null;
  sigue: boolean | null;
  verificadoEn: string | null;
}

export interface DatosDeRetos {
  retos: ProgresoDeReto[];
  publicaciones: PublicacionDelReto[];
  premiosDisponibles: number;
  instagram: CuentaDeInstagram;
}

export interface PremioDelCliente {
  id: string;
  codigo: string;
  retoNombre: string;
  premioEtiqueta: string;
  tipo: "servicio" | "producto" | "descuento" | "credito";
  servicioId: string | null;
  estado: "emitido" | "canjeado" | "vencido";
  venceEn: string;
  emitidoEn: string;
  canjeadoEn: string | null;
  beneficioId: string | null;
}

// =====================================================================
// FASE 4 · PAQUETES, AVISOS, INVITACIONES Y ASISTENTE
// =====================================================================

export interface ComponenteDelPaquete {
  nombre: string;
  total: number;
  usado: number;
  quedan: number;
  lectura: string;
}

export interface PaqueteDelCliente {
  id: string;
  nombre: string;
  pacienteId: string | null;
  paciente: string | null;
  estado: "vigente" | "agotado" | "vencido" | "congelado" | "cancelado";
  venceEn: string;
  compradoEn: string;
  componentes: ComponenteDelPaquete[];
}

export interface LineaDeCompra {
  descripcion: string;
  paciente: string | null;
  monto: number;
  cubiertoPorPaquete: boolean;
}

export interface CompraDelCliente {
  id: string;
  fecha: string;
  total: number;
  lineas: LineaDeCompra[];
  comprobanteId: string | null;
  tipoComprobante: string | null;
}

export interface PaquetesYPagos {
  vigentes: PaqueteDelCliente[];
  anteriores: PaqueteDelCliente[];
  compras: CompraDelCliente[];
}

export interface AvisoDelCliente {
  id: string;
  tipo: string;
  titulo: string;
  detalle: string | null;
  pacienteId: string | null;
  paciente: string | null;
  fecha: string;
  leida: boolean;
  grupo: "hoy" | "semana" | "antes";
  destino: string | null;
}

export interface Invitacion {
  activo: boolean;
  codigo: string | null;
  enlace: string | null;
  ganaQuienInvita: string | null;
  ganaElInvitado: string | null;
  textoParaCompartir: string | null;
  invitados: Array<{
    nombre: string;
    estado: "invitado" | "registrado" | "primera_visita" | "beneficio";
    etiqueta: string;
    registradoEn: string;
  }>;
  quedanEsteAno: number | null;
}

export interface OfertaDeHoras {
  servicioId: string;
  etiqueta: string;
  fecha: string;
  horas: Array<{ hora: string; medicoId: string }>;
}

export interface MensajeDelAsistente {
  id: string;
  rol: "cliente" | "asistente";
  texto: string;
  horasOfrecidas: OfertaDeHoras | null;
  urgencia: boolean;
  fotos: Array<{ archivoId: string }>;
  creadoEn: string;
}

export interface ConversacionDelAsistente {
  id: string;
  pacienteId: string;
  paciente: string;
  urgencia: boolean;
  citaId: string | null;
  mensajes: MensajeDelAsistente[];
}

export interface RespuestaDelAsistente {
  ok: boolean;
  motivo?: "apagado" | "fuera_de_horario" | "tope_diario" | "sin_saldo" | "sin_modelo";
  mensaje: string;
  urgencia: boolean;
  telefono?: string | null;
  horas?: Array<{ hora: string; medicoId: string }>;
  servicioId?: string | null;
  fecha?: string;
  servicio?: string;
  conversacionId?: string;
}

export interface PaqueteOfrecido {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: number;
  descuentoPct: number | null;
  vigenciaDias: number | null;
  componentes: Array<{ etiqueta: string; cantidad: number; lectura: string }>;
}

export const apiCliente = {
  // --- Fase 4 --------------------------------------------------
  paqueteOfrecido: (slug: string, id: string) =>
    llamar<PaqueteOfrecido>(`/app-cliente/mi/paquetes-ofrecidos/${id}`, { slug }),
  paquetesYPagos: (slug: string) =>
    llamar<PaquetesYPagos>(`/app-cliente/mi/paquetes-y-pagos`, { slug }),

  comprobante: (slug: string, id: string) =>
    descargarAutenticado(slug, `/app-cliente/mi/comprobantes/${id}/pdf`),

  avisos: (slug: string) =>
    llamar<{ avisos: AvisoDelCliente[]; sinLeer: number }>(`/app-cliente/mi/avisos`, { slug }),

  avisosSinLeer: (slug: string) =>
    llamar<{ sinLeer: number }>(`/app-cliente/mi/avisos/sin-leer`, { slug }),

  marcarAvisoLeido: (slug: string, avisoId: string | null) =>
    llamar<{ marcados: number }>(`/app-cliente/mi/avisos/leidos`, {
      slug,
      cuerpo: { avisoId },
    }),

  clavePush: (slug: string) =>
    llamar<{ clave: string }>(`/app-cliente/mi/push/clave`, { slug }),

  registrarPush: (slug: string, s: { endpoint: string; p256dh: string; auth: string }) =>
    llamar<{ ok: true }>(`/app-cliente/mi/push/dispositivos`, { slug, cuerpo: s }),

  darDeBajaPush: (slug: string, endpoint: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/push/dispositivos`, {
      slug,
      metodo: "DELETE",
      cuerpo: { endpoint },
    }),

  invitacion: (slug: string) => llamar<Invitacion>(`/app-cliente/mi/invitar`, { slug }),

  asistente: (slug: string) =>
    llamar<{ disponible: boolean; desde: string; hasta: string; avisoAceptado: boolean }>(
      `/app-cliente/mi/asistente`,
      { slug }
    ),

  aceptarAvisoDelAsistente: (slug: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/asistente/aviso`, { slug, metodo: "POST", cuerpo: {} }),

  conversacion: (slug: string, pacienteId: string) =>
    llamar<{ conversacion: ConversacionDelAsistente | null }>(
      `/app-cliente/mi/asistente/${pacienteId}`,
      { slug }
    ),

  consultarAlAsistente: (
    slug: string,
    pacienteId: string,
    texto: string,
    fotos: string[]
  ) =>
    llamar<RespuestaDelAsistente>(`/app-cliente/mi/asistente/${pacienteId}`, {
      slug,
      cuerpo: { texto, fotos },
    }),

  agendarConElAsistente: (
    slug: string,
    pacienteId: string,
    datos: {
      conversacionId: string;
      servicioId: string;
      medicoId: string;
      fecha: string;
      hora: string;
    }
  ) =>
    llamar<{ ok: boolean; modo?: string; citaId?: string }>(
      `/app-cliente/mi/asistente/${pacienteId}/agendar`,
      { slug, cuerpo: datos }
    ),

  // --- Comparte y gana (17b) -----------------------------------
  retos: (slug: string) => llamar<DatosDeRetos>(`/app-cliente/mi/retos`, { slug }),

  premios: (slug: string) =>
    llamar<{ premios: PremioDelCliente[] }>(`/app-cliente/mi/premios`, { slug }),

  enlaceDeInstagram: (slug: string) =>
    llamar<{
      disponible: boolean;
      enlace: string | null;
      referencia: string | null;
      motivo: string | null;
    }>(`/app-cliente/mi/instagram/enlace`, { slug }),

  verificarInstagram: (slug: string) =>
    llamar<{ cumplido: boolean; premioId?: string | null; mensaje: string }>(
      `/app-cliente/mi/instagram/verificar`,
      { slug, metodo: "POST" }
    ),

  marca: (slug: string) =>
    llamar<MarcaDeLaClinica>(`/app-cliente/publico/clinica/${encodeURIComponent(slug)}`, {
      publico: true,
    }),

  pedirCodigo: (slug: string, email: string) =>
    llamar<{ ok: true; mensaje: string }>(
      `/app-cliente/publico/clinica/${encodeURIComponent(slug)}/codigo`,
      { publico: true, cuerpo: { email } }
    ),

  entrar: (slug: string, email: string, codigo: string, propietarioId?: string) =>
    llamar<ResultadoEntrar>(`/app-cliente/publico/clinica/${encodeURIComponent(slug)}/entrar`, {
      publico: true,
      cuerpo: { email, codigo, ...(propietarioId ? { propietarioId } : {}) },
    }),

  carnePublico: (token: string) =>
    llamar<CarnePublico>(`/app-cliente/publico/carne/${encodeURIComponent(token)}`, {
      publico: true,
    }),

  inicio: (slug: string) => llamar<Inicio>(`/app-cliente/mi/inicio`, { slug }),

  mascota: (slug: string, id: string) =>
    llamar<{ mascota: Ficha }>(`/app-cliente/mi/mascotas/${id}`, { slug }),

  terminos: (slug: string) => llamar<EstadoDeAceptacion>(`/app-cliente/mi/terminos`, { slug }),

  aceptarTerminos: (slug: string, terminosId: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/terminos/aceptar`, { slug, cuerpo: { terminosId } }),

  carne: (slug: string, id: string) =>
    llamar<Carne>(`/app-cliente/mi/mascotas/${id}/carne`, { slug }),

  subirFoto: (slug: string, id: string, archivo: Blob, nombre: string) => {
    const fd = new FormData();
    fd.append("foto", archivo, nombre);
    return llamar<{ ok: true }>(`/app-cliente/mi/mascotas/${id}/foto`, {
      slug,
      metodo: "PUT",
      formulario: fd,
    });
  },

  salir: (slug: string) => llamar<{ ok: true }>(`/app-cliente/mi/salir`, { slug, cuerpo: {} }),

  // --- Fase 2 -------------------------------------------------------

  visitas: (slug: string, pacienteId: string) =>
    llamar<{ visitas: VisitaEnLista[] }>(`/app-cliente/mi/mascotas/${pacienteId}/visitas`, {
      slug,
    }),

  informe: (slug: string, informeId: string) =>
    llamar<{ informe: InformeDeVisita; recetas: RecetaDelCliente[] }>(
      `/app-cliente/mi/informes/${informeId}`,
      { slug }
    ),

  documentos: (slug: string, pacienteId: string) =>
    llamar<{ documentos: DocumentoCompartido[] }>(
      `/app-cliente/mi/mascotas/${pacienteId}/documentos`,
      { slug }
    ),

  resultados: (slug: string, pacienteId: string) =>
    llamar<{ resultados: ResultadoDelCliente[] }>(
      `/app-cliente/mi/mascotas/${pacienteId}/resultados`,
      { slug }
    ),

  marcarResultadoVisto: (slug: string, interpretacionId: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/resultados/${interpretacionId}/visto`, {
      slug,
      cuerpo: {},
    }),

  evolucion: (slug: string, pacienteId: string, analito: string) =>
    llamar<{ evolucion: EvolucionDeAnalito }>(
      `/app-cliente/mi/mascotas/${pacienteId}/evolucion?analito=${encodeURIComponent(analito)}`,
      { slug }
    ),

  recetas: (slug: string, pacienteId: string) =>
    llamar<{ recetas: RecetaDelCliente[] }>(`/app-cliente/mi/mascotas/${pacienteId}/recetas`, {
      slug,
    }),

  dosisDeHoy: (slug: string) =>
    llamar<{ dia: string; dosis: DosisDeHoy[] }>(`/app-cliente/mi/dosis-de-hoy`, { slug }),

  marcarDosis: (slug: string, horarioId: string, dada: boolean, dia?: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/dosis/${horarioId}/marcar`, {
      slug,
      cuerpo: { dada, ...(dia ? { dia } : {}) },
    }),

  moverDosis: (slug: string, horarioId: string, hora: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/dosis/${horarioId}/hora`, {
      slug,
      metodo: "PUT",
      cuerpo: { hora },
    }),

  recordarDosis: (slug: string, recetaId: string, activo: boolean) =>
    llamar<{ ok: true }>(`/app-cliente/mi/recetas/${recetaId}/recordatorio`, {
      slug,
      metodo: "PUT",
      cuerpo: { activo },
    }),

  seguimientos: (slug: string) =>
    llamar<{ seguimientos: SeguimientoPendiente[] }>(`/app-cliente/mi/seguimientos`, { slug }),

  responderSeguimiento: (
    slug: string,
    id: string,
    respuesta: "mejor" | "igual" | "peor",
    nota: string | null
  ) =>
    llamar<{
      ok: true;
      esUrgente: boolean;
      telefonoClinica: string | null;
      aviso: string | null;
    }>(`/app-cliente/mi/seguimientos/${id}/responder`, { slug, cuerpo: { respuesta, nota } }),

  // --- Fase 3 ---
  citas: (slug: string) => llamar<MisCitas>(`/app-cliente/mi/citas`, { slug }),

  cancelarCita: (slug: string, id: string, motivo: string | null) =>
    llamar<{ ok: true }>(`/app-cliente/mi/citas/${id}/cancelar`, { slug, cuerpo: { motivo } }),

  moverCita: (slug: string, id: string, fecha: string, hora: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/citas/${id}/mover`, { slug, cuerpo: { fecha, hora } }),

  reservables: (slug: string) =>
    llamar<Reservables>(`/app-cliente/mi/reservas/servicios`, { slug }),

  horasLibres: (slug: string, servicio: string, fecha: string, medico?: string | null) =>
    llamar<{ horas: Array<{ hora: string; medicoId: string }>; duracionMinutos: number }>(
      `/app-cliente/mi/reservas/horas?servicio=${encodeURIComponent(servicio)}` +
        `&fecha=${encodeURIComponent(fecha)}` +
        (medico ? `&medico=${encodeURIComponent(medico)}` : ""),
      { slug }
    ),

  pedirCita: (
    slug: string,
    datos: {
      pacienteId: string;
      servicioId: string;
      medicoId: string;
      fecha: string;
      hora: string;
      nota?: string | null;
    }
  ) =>
    llamar<
      | { ok: true; modo: "automatica"; citaId: string }
      | { ok: true; modo: "solicitud"; solicitudId: string; retenerHasta: string }
    >(`/app-cliente/mi/reservas`, { slug, cuerpo: datos }),

  aceptarPropuesta: (slug: string, id: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/solicitudes/${id}/aceptar`, { slug, cuerpo: {} }),

  descartarSugerida: (slug: string, id: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/sugeridas/${id}/descartar`, { slug, cuerpo: {} }),

  cuenta: (slug: string) => llamar<CuentaDelCliente>(`/app-cliente/mi/cuenta`, { slug }),

  guardarDatos: (slug: string, datos: { telefono?: string; direccion?: string }) =>
    llamar<{ cuenta: CuentaDelCliente["cuenta"] }>(`/app-cliente/mi/cuenta/datos`, {
      slug,
      metodo: "PUT",
      cuerpo: datos,
    }),

  pedirCodigoDeCorreo: (slug: string, email: string) =>
    llamar<{ ok: true }>(`/app-cliente/mi/cuenta/correo/codigo`, { slug, cuerpo: { email } }),

  confirmarCorreo: (slug: string, email: string, codigo: string) =>
    llamar<{ cuenta: CuentaDelCliente["cuenta"] }>(`/app-cliente/mi/cuenta/correo/confirmar`, {
      slug,
      cuerpo: { email, codigo },
    }),

  cambiarAviso: (slug: string, grupo: string, activo: boolean) =>
    llamar<{ avisos: CuentaDelCliente["avisos"] }>(`/app-cliente/mi/cuenta/avisos/${grupo}`, {
      slug,
      metodo: "PUT",
      cuerpo: { activo },
    }),

  salirDeTodo: (slug: string) =>
    llamar<{ ok: true; sesiones: number }>(`/app-cliente/mi/cuenta/salir-de-todo`, {
      slug,
      cuerpo: {},
    }),

  // --- Prompt 17 ---
  banners: (slug: string, ubicacion: "inicio" | "promociones") =>
    llamar<{ banners: BannerDelCliente[] }>(
      `/app-cliente/mi/banners?ubicacion=${ubicacion}`,
      { slug }
    ),

  contenidoDeBanner: (slug: string, id: string) =>
    llamar<{
      titulo: string;
      cuerpo: string;
      imagenUrl: string | null;
      accion: string | null;
      accionRef: string | null;
      boton: string;
    }>(`/app-cliente/mi/banners/${id}/contenido`, { slug }),

  eventoDeBanner: (
    slug: string,
    id: string,
    tipo: "vista" | "clic" | "contenido_abierto" | "compartido",
    /**
     * Dónde pasó. Se omite cuando no fue en ninguna de las dos
     * pantallas con métrica propia: compartir desde «Comparte y
     * gana» es un compartido de verdad, pero no es una interacción
     * con el carrusel de Inicio ni con la lista de Promociones.
     */
    ubicacion?: "inicio" | "promociones"
  ) =>
    llamar<{ ok: true; duplicado: boolean }>(`/app-cliente/mi/banners/${id}/eventos`, {
      slug,
      cuerpo: { tipo, ubicacion },
    }),

  enlaceParaCompartir: (slug: string, id: string) =>
    llamar<{ enlace: string; titulo: string; texto: string | null; imagenUrl: string | null }>(
      `/app-cliente/mi/banners/${id}/compartir`,
      { slug }
    ),

  /** El PDF viaja con el token de la sesión, así que se baja y se abre. */
  descargarPdfDeBanner: (slug: string, _id: string, ruta: string) =>
    descargarAutenticado(slug, ruta.replace(/^\/api/, "")),
};

/**
 * La URL absoluta de algo que el backend sirve con sesión.
 *
 * Las URLs que vienen de la API son relativas al backend (`/api/...`) y
 * `VITE_API_URL` puede apuntar a otro origen. Esto las compone una vez,
 * en vez de que cada pantalla arme la suya.
 */
export function urlDeApi(ruta: string): string {
  const origen = API.replace(/\/api\/?$/, "");
  return ruta.startsWith("/api/") ? `${origen}${ruta}` : `${API}${ruta}`;
}

/**
 * La foto y el PDF llevan el token en la URL y no en una cabecera.
 *
 * Es inevitable: un `<img src>` y una descarga del navegador no mandan
 * cabeceras. Lo que se hace es NO poner el token ahí —se descarga con
 * `fetch` autenticado y se convierte en un objeto local—, que es lo que
 * hacen estas dos funciones. Así el token no queda en el historial del
 * navegador ni en el registro de ningún proxy.
 */
export async function descargarAutenticado(
  slug: string,
  ruta: string
): Promise<{ url: string; nombre: string } | null> {
  const token = tokenGuardado(slug);
  if (!token) return null;
  const r = await fetch(urlDeApi(ruta), { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const blob = await r.blob();
  const cabecera = r.headers.get("content-disposition") ?? "";
  const nombre = /filename="([^"]+)"/.exec(cabecera)?.[1] ?? "descarga";
  return { url: URL.createObjectURL(blob), nombre };
}
