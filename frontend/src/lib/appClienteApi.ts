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
  /** De que atencion es, cuando la pieza es un informe de visita. */
  atencionId?: string | null;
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

// ---------------------------------------------------------------------
// PROMPT 17 · BANNERS
// ---------------------------------------------------------------------

export interface BannerDeLaClinica {
  /** En qué retos de Comparte y gana cuenta hoy esta promoción (17b). */
  retos?: string[];
  id: string;
  titulo: string;
  textoCorto: string | null;
  etiqueta: string | null;
  boton: string;
  imagenUrl: string | null;
  imagenClave?: string | null;
  destinoTipo: "contenido" | "pdf" | "url" | "accion";
  contenidoTitulo: string | null;
  contenidoCuerpo: string | null;
  pdfClave?: string | null;
  pdfNombre: string | null;
  urlExterna: string | null;
  accion: string | null;
  accionRef: string | null;
  desde: string;
  hasta: string;
  enInicio: boolean;
  enPromociones: boolean;
  orden: number;
  publico: "todos" | "especie" | "edad" | "nuevos" | "segmento";
  especie: string | null;
  edadMinAnios: number | null;
  edadMaxAnios: number | null;
  nuevosDias: number | null;
  segmentoId: string | null;
  segmentoNombre: string | null;
  compartible: boolean;
  conversionServicioId: string | null;
  conversionDias: number;
  publicado: boolean;
  pausado: boolean;
  estado: "borrador" | "programado" | "activo" | "pausado" | "finalizado";
}

export interface MetricasDeBanner {
  vistas: number;
  clientesQueVieron: number;
  clics: number;
  clientesQueTocaron: number;
  tasaDeClic: number | null;
  compartidos: number;
  visitasAlEnlace: number;
  convirtieron: number;
  montoVendido: number;
  mideConversion: boolean;
  porDia: Array<{ dia: string; vistas: number; clics: number }>;
}

export interface QuienToco {
  propietarioId: string;
  nombre: string;
  primerClic: string;
  clics: number;
  abrioContenido: boolean;
  compartio: boolean;
  convirtio: boolean;
  monto: number;
}

export interface PanelDeBanners {
  banners: BannerDeLaClinica[];
  segmentos: Array<{ id: string; nombre: string }>;
  servicios: Array<{ id: string; nombre: string }>;
  topeDelCarrusel: number;
  excedeElCarrusel: number;
}

// =====================================================================
// COMPARTE Y GANA · prompt 17b
// =====================================================================

export interface RetoDeLaClinica {
  id: string;
  nombre: string;
  clase: "compartir" | "seguir_instagram";
  periodo: "semanal" | "mensual" | "trimestral";
  desde: string;
  hasta: string | null;
  meta: number;
  publicaciones: "todas" | "lista";
  banners: string[];
  premioTipo: "servicio" | "producto" | "descuento" | "credito";
  premioEtiqueta: string;
  premioServicioId: string | null;
  premioProductoId: string | null;
  premioUnidades: number | null;
  premioPatrocinioId: string | null;
  premioPorcentaje: number | null;
  premioMonto: number | null;
  cupoPeriodo: number | null;
  topePorCliente: number;
  diasParaCanjear: number;
  vencidoLiberaCupo: boolean;
  participan: "todos" | "segmento";
  segmentoId: string | null;
  reglamentoTexto: string | null;
  activo: boolean;
  resumen: ResumenDelReto;
}

export interface ResumenDelReto {
  periodoInicio: string;
  seReinicia: string;
  participantes: number;
  verificados: number;
  visitas: number;
  premiosEmitidos: number;
  premiosCanjeados: number;
  cupoRestante: number | null;
  clientesNuevos: number;
  /** El aviso de «con N publicaciones nadie llega a M». `null` si llega. */
  metaImposible: string | null;
}

export interface ParticipanteDelReto {
  propietarioId: string;
  nombre: string;
  verificados: number;
  esperando: number;
  faltan: number;
  gano: boolean;
  ultimoAvance: string | null;
}

export interface PanelDeRetos {
  retos: RetoDeLaClinica[];
  instagram: {
    conectada: boolean;
    usuario: string | null;
    revisionAprobada: boolean;
    porQueNoSePuede: string | null;
  };
  config: { rafagaVisitas: number; rafagaMinutos: number; diasEntreAvisos: number };
  servicios: Array<{ id: string; nombre: string }>;
  productos: Array<{ id: string; nombre: string }>;
  patrocinios: Array<{
    id: string;
    proveedor: string;
    producto: string;
    unidadesAportadas: number;
    unidadesUsadas: number;
  }>;
  segmentos: Array<{ id: string; nombre: string }>;
  compartibles: Array<{ id: string; titulo: string }>;
  hoy: string;
}

export const appClienteRetosApi = {
  panel: () => pedir<PanelDeRetos>(`/app-cliente/admin/retos`),

  crear: (r: Partial<RetoDeLaClinica>) =>
    enviar<{ id: string }>(`/app-cliente/admin/retos`, "POST", r),

  actualizar: (id: string, r: Partial<RetoDeLaClinica>) =>
    enviar<{ id: string }>(`/app-cliente/admin/retos/${id}`, "PUT", r),

  participantes: (id: string, filtro: string) =>
    pedir<{
      reto: RetoDeLaClinica;
      resumen: ResumenDelReto;
      participantes: ParticipanteDelReto[];
      resultadoDeAvisar: { lectura: string };
    }>(`/app-cliente/admin/retos/${id}/participantes?filtro=${filtro}`),

  crearIniciativa: (id: string, filtro: string) =>
    enviar<{ iniciativaId: string; yaExistia: boolean; clientes: number }>(
      `/app-cliente/admin/retos/${id}/iniciativa`,
      "POST",
      { filtro }
    ),

  /** A quién le saldría el mensaje y a quién no, con los datos de ahora. */
  prepararEnvio: (id: string, plantilla: string, clientes?: string[]) =>
    enviar<{
      destinatarios: Array<{ propietarioId: string; nombre: string; mensaje: string }>;
      excluidos: Array<{ propietarioId: string; nombre: string; motivo: string }>;
      lectura: string;
    }>(`/app-cliente/admin/retos/${id}/preparar-envio`, "POST", { plantilla, clientes }),

  /** El reporte para el patrocinador, en PDF y sin datos personales. */
  reportePatrocinador: async (id: string): Promise<Blob> => {
    const r = await fetch(
      `${import.meta.env.VITE_API_URL ?? "/api"}/app-cliente/admin/retos/${id}/reporte-patrocinador.pdf`,
      { headers: { Authorization: `Bearer ${getStoredToken() ?? ""}` } }
    );
    if (!r.ok) throw new Error("No se pudo armar el reporte.");
    return r.blob();
  },

  buscarPremio: (codigo: string) =>
    pedir<{ premio: Record<string, unknown> }>(
      `/app-cliente/admin/premios/${encodeURIComponent(codigo)}`
    ),

  canjearPremio: (id: string, cuerpo: { cargoId?: string; bodegaId?: string }) =>
    enviar<{ ok: true }>(`/app-cliente/admin/premios/${id}/canjear`, "POST", cuerpo),
};

export const appClienteBannersApi = {
  panel: () => pedir<PanelDeBanners>(`/app-cliente/admin/banners`),

  crear: (b: Partial<BannerDeLaClinica>) =>
    enviar<{ id: string }>(`/app-cliente/admin/banners`, "POST", b),

  actualizar: (id: string, b: Partial<BannerDeLaClinica>) =>
    enviar<{ id: string }>(`/app-cliente/admin/banners/${id}`, "PUT", b),

  archivar: (id: string) =>
    enviar<{ ok: true }>(`/app-cliente/admin/banners/${id}/archivar`, "POST"),

  /** Los ids en el orden nuevo, después de arrastrar. */
  reordenar: (ids: string[]) =>
    enviar<{ ok: true; movidos: number }>(`/app-cliente/admin/banners/orden`, "PUT", {
      ids,
    }),

  /** Sube la imagen o el PDF y devuelve su clave. */
  subirArchivo: async (archivo: File, tipo: "imagen" | "pdf") => {
    const cuerpo = new FormData();
    cuerpo.append("archivo", archivo);
    return apiFetch<{ clave: string; nombre: string }>(
      `/app-cliente/admin/banners/archivo?tipo=${tipo}`,
      { method: "POST", body: cuerpo, token: getStoredToken() }
    );
  },

  metricas: (id: string, filtro: string) =>
    pedir<{ banner: BannerDeLaClinica; metricas: MetricasDeBanner; quienes: QuienToco[] }>(
      `/app-cliente/admin/banners/${id}/metricas?filtro=${filtro}`
    ),

  crearIniciativa: (id: string, filtro: string) =>
    enviar<{ iniciativaId: string; yaExistia: boolean; clientes: number }>(
      `/app-cliente/admin/banners/${id}/iniciativa`,
      "POST",
      { filtro }
    ),

  exportar: async (id: string, filtro: string): Promise<Blob> => {
    const r = await fetch(
      `${import.meta.env.VITE_API_URL ?? "/api"}/app-cliente/admin/banners/${id}/exportar?filtro=${filtro}`,
      { headers: { Authorization: `Bearer ${getStoredToken() ?? ""}` } }
    );
    if (!r.ok) throw new Error("No se pudo exportar.");
    return r.blob();
  },

  clienteDePrueba: () =>
    pedir<{ cliente: { id: string; nombre: string } }>(
      `/app-cliente/admin/banners/cliente-de-prueba`
    ),

  vistaPrevia: (propietarioId: string, ubicacion: "inicio" | "promociones") =>
    pedir<{ banners: BannerDeLaClinica[] }>(
      `/app-cliente/admin/banners/vista-previa/${propietarioId}?ubicacion=${ubicacion}`
    ),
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

// =====================================================================
// FASE 4 · PATROCINIOS Y ASISTENTE, DEL LADO DE LA CLÍNICA
// =====================================================================

export interface PatrocinioDeLaClinica {
  id: string;
  /**
   * QUIÉN APORTA: una marca o el proveedor que factura, nunca los dos.
   * Lo impone el CHECK `app_patrocinios_un_aportante` en la base, así que
   * exactamente uno de estos dos ids es `null`.
   */
  proveedor_id: string | null;
  marca_id: string | null;
  /** El nombre del que aporta, sea marca o proveedor. */
  aportante: string;
  aportante_tipo: "marca" | "proveedor";
  /**
   * El mismo nombre que `aportante`.
   *
   * Se conserva porque el reporte al patrocinador y el editor de retos ya
   * lo leen. No es un dato distinto: es la misma columna con el nombre
   * viejo, y el día que esos dos dejen de usarlo, se va.
   */
  proveedor: string;
  producto_id: string;
  producto: string;
  unidades_aportadas: number;
  unidades_usadas: number;
  desde: string;
  hasta: string | null;
  nota: string | null;
}

export const appClientePatrociniosApi = {
  lista: () =>
    pedir<{
      patrocinios: PatrocinioDeLaClinica[];
      /** El catálogo de marcas: el MISMO que usan los productos. */
      marcas: Array<{ id: string; nombre: string }>;
      proveedores: Array<{ id: string; nombre: string }>;
      productos: Array<{ id: string; nombre: string }>;
    }>(`/app-cliente/admin/patrocinios`),

  /** Agrega una marca al catálogo sin salir de la pantalla. */
  crearMarca: (nombre: string) =>
    enviar<{ id: string; nombre: string }>(`/app-cliente/admin/marcas`, "POST", { nombre }),

  crear: (datos: {
    aportanteTipo: "marca" | "proveedor";
    marcaId?: string | null;
    proveedorId?: string | null;
    productoId: string;
    unidades: number;
    desde: string;
    hasta?: string | null;
    nota?: string | null;
  }) => enviar<{ id: string }>(`/app-cliente/admin/patrocinios`, "POST", datos),

  actualizar: (
    id: string,
    datos: { unidades?: number; hasta?: string | null; nota?: string | null; cerrar?: boolean }
  ) => enviar<{ ok: true }>(`/app-cliente/admin/patrocinios/${id}`, "PATCH", datos),
};

export interface ConfigDelAsistente {
  activo: boolean;
  topeDiario: number;
  horaDesde: string;
  horaHasta: string;
}

export interface ConversacionEnBandeja {
  id: string;
  paciente_id: string;
  paciente: string;
  cliente: string;
  urgencia: boolean;
  cita_id: string | null;
  revisada_en: string | null;
  ultimo_en: string;
  mensajes: number;
}

export interface MensajeDeLaConversacion {
  id: string;
  rol: "cliente" | "asistente";
  texto: string;
  urgencia: boolean;
  creadoEn: string;
  fotos: Array<{ archivoId: string }>;
  horasOfrecidas: { etiqueta: string; fecha: string } | null;
}

export const appClienteAsistenteApi = {
  configuracion: () => pedir<ConfigDelAsistente>(`/app-cliente/admin/asistente/configuracion`),

  guardarConfiguracion: (datos: Partial<ConfigDelAsistente>) =>
    enviar<ConfigDelAsistente>(`/app-cliente/admin/asistente/configuracion`, "PUT", datos),

  conversaciones: (pacienteId?: string) =>
    pedir<{ conversaciones: ConversacionEnBandeja[] }>(
      `/app-cliente/admin/asistente/conversaciones${pacienteId ? `?pacienteId=${pacienteId}` : ""}`
    ),

  conversacion: (id: string) =>
    pedir<{
      id: string;
      paciente: string;
      urgencia: boolean;
      citaId: string | null;
      mensajes: MensajeDeLaConversacion[];
    }>(`/app-cliente/admin/asistente/conversaciones/${id}`),

  marcarRevisada: (id: string) =>
    enviar<{ ok: true }>(`/app-cliente/admin/asistente/conversaciones/${id}/revisada`, "POST"),
};
