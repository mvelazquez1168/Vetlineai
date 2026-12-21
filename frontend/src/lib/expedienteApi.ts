import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente de la API del expediente clínico (prompt 07, bloque A).
//
// Mismo criterio que `inventarioApi` y `ventasApi`: tipos y llamadas,
// nada de lógica. La franja de alertas, la completitud, las banderas de
// laboratorio y la ficha racial las calcula el backend — si la pantalla
// las recalculara, el PDF y la pantalla podrían decir distinto.
// ---------------------------------------------------------------------

function pedir<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}
function json<T>(path: string, metodo: string, cuerpo: unknown): Promise<T> {
  return pedir<T>(path, { method: metodo, body: JSON.stringify(cuerpo) });
}

/**
 * LA CONSULTA, LEIDA DE CORRIDO (cola C, punto 15).
 *
 * Espejo de `ResumenDeLaAtencion` del backend. Lo arma
 * `expediente/resumenAtencion.ts` y lo leen tres: esta pantalla cuando
 * la atencion esta cerrada, el panel de «la consulta anterior» al abrir
 * una nueva, y el PDF.
 */
export interface ResumenDeLaAtencion {
  cabecera: {
    atencionId: string;
    fecha: string | null;
    cerradaEn: string | null;
    estado: string;
    cerrada: boolean;
    tipoConsulta: string | null;
    paciente: string;
    especie: string | null;
    raza: string | null;
    expediente: number | null;
    propietario: string | null;
    medico: string | null;
    firmadaPor: string | null;
    ingresoEn: string | null;
    salidaEn: string | null;
    esEstancia: boolean;
    importada: boolean;
    origenSistema: string | null;
  };
  motivo: { consulta: string | null; anamnesis: string | null };
  /** El examen físico en texto libre. */
  examenGeneral: string | null;
  signos: Array<{ etiqueta: string; valor: string }>;
  examen: {
    anormales: Array<{ sistema: string; hallazgo: string | null }>;
    normales: string[];
    noEvaluados: string[];
    textoCorrido: string;
    sinExaminar: boolean;
  };
  diagnosticos: Array<{ tipo: string; descripcion: string }>;
  evolucion: {
    evaluacion: string | null;
    plan: string | null;
    indicacionesCliente: string | null;
    notaMedica: string | null;
  };
  control: { fecha: string | null; motivo: string | null };
  cobrado: {
    items: Array<{ descripcion: string; cantidad: number; total: number }>;
    total: number;
    cuentaNumero: number | null;
  };
  receta: Array<{
    medicamento: string;
    dosis: string | null;
    frecuencia: string | null;
    duracion: string | null;
    indicaciones: string | null;
  }>;
  preventivos: Array<{
    tipo: string;
    detalle: string | null;
    fecha: string | null;
    proxima: string | null;
  }>;
  estudios: Array<{ tipo: string; estado: string; laboratorio: string | null }>;
  adendas: Array<{
    id: string;
    motivo: string;
    texto: string;
    autor_nombre: string | null;
    creado_en: string;
  }>;
  /** Los consentimientos firmados en esa visita (vista completa). */
  consentimientos: Array<{
    id: string;
    titulo: string;
    firmante: string;
    firmanteIdentificacion: string | null;
    firmadoEn: string;
    testigo: string | null;
    archivoId: string | null;
  }>;
  /** Los adjuntos de la atención y de sus estudios (vista completa). */
  adjuntos: Array<{
    id: string;
    nombre: string;
    descripcion: string | null;
    esImagen: boolean;
    origen: "atencion" | "laboratorio";
  }>;
  vacia: boolean;
}

export interface AlertaExpediente {
  tipo: "alergia" | "manejo" | "cronico" | "preventivo" | "saldo" | "hallazgo" | "estudio";
  severidad: "alta" | "media" | "baja";
  texto: string;
  detalle?: string;
}

export interface Problema {
  id: string;
  descripcion: string;
  estado: "activo" | "cronico" | "resuelto";
  fecha_inicio: string;
  fecha_resolucion: string | null;
  nota: string | null;
  atenciones: number;
}

export interface Alergia {
  id: string;
  tipo: string;
  sustancia: string;
  grupo: string | null;
  severidad: string;
  reaccion: string | null;
  nota: string | null;
  medicamento_nombre: string | null;
}

export interface EncabezadoExpediente {
  paciente: Record<string, string | number | boolean | null>;
  cliente: Record<string, string | null> | null;
  alertas: AlertaExpediente[];
  problemas: Problema[];
  alergias: Alergia[];
  medicacionActiva: Array<{
    receta_id: string;
    medicamento: string;
    dosis: string | null;
    frecuencia: string | null;
    duracion: string | null;
    fecha_fin: string | null;
    duracionEstructurada: boolean;
  }>;
  completitud: { porcentaje: number; faltan: string[] };
  pesoActual: number | null;
}

export interface EventoHistoria {
  tipo: string;
  fecha: string;
  titulo: string;
  detalle: string | null;
  medico: string | null;
  referencia_id: string;
  /** Cargado de la cartilla, no aplicado en la clinica. */
  historico: boolean;
  /** Cuando el evento es un caso: su agente y su medico tratante. */
  caso_agente_id?: string | null;
  caso_medico_id?: string | null;
  /** Registrado en una atencion que sigue abierta: todavia no es definitivo. */
  en_atencion_en_curso?: boolean;
  /** La atencion abierta de la que cuelga. */
  atencion_id?: string | null;
  /** El diagnostico del evento, cuando lo hay. */
  diagnostico?: string | null;
  /** De que sistema vino el registro, o null si nacio en Vetline. */
  origen_sistema?: string | null;
}

/** Lo que el informe trae y la pantalla de revisión muestra (07e, §1). */
export type TipoResultadoAnalito = "numerico" | "cualitativo" | "texto";

export interface LecturaDeInforme {
  reconocidos: Array<{
    codigo: string;
    nombre: string;
    unidad: string | null;
    /** `null` cuando el analito no se mide con un número. */
    valor: number | null;
    /** Lo que dijo el informe, para los cualitativos y los de texto. */
    valorTexto: string | null;
    tipoResultado: TipoResultadoAnalito;
    referencia: { minimo: number | null; maximo: number | null } | null;
  }>;
  /** Lo que NO entró, con el motivo. Se muestra: callarlo sería peor. */
  noReconocidos: Array<{ etiqueta: string; valor: string; motivo: string }>;
  avisos: string[];
  origen: "pdf" | "csv" | "pdf_sin_texto";
  /** Qué clase de estudio parece ser el informe (§5). */
  tipoDetectado?: string | null;
  /** `true` cuando lo detectado no se parece a lo registrado. */
  tipoDiscrepa?: boolean;
  /** El nombre del archivo que se leyó, cuando salió del adjunto. */
  archivo?: string;
}

/** Un analito del catálogo, con su forma de medirse (migración 213). */
export interface AnalitoDeCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  tipoResultado: TipoResultadoAnalito;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  opciones: string[] | null;
  valorNormal: string | null;
  grupo: string | null;
  /** `true` cuando lo agregó esta clínica, no la plataforma. */
  propio: boolean;
  sinonimos: string[];
}

/** Un analito con toda su historia, para la vista Analítica (§7). */
export interface SerieDeAnalito {
  codigo: string;
  nombre: string;
  grupo: string | null;
  tipoResultado: TipoResultadoAnalito;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  ultimo: PuntoDeSerieLab | null;
  anterior: PuntoDeSerieLab | null;
  estado: "normal" | "alterado" | "sin_referencia";
  variacionPct: number | null;
  /** El cambio ALEJA el valor del rango: subir no es malo por sí mismo. */
  empeora: boolean;
  mediciones: number;
  puntos: PuntoDeSerieLab[];
}

export interface PuntoDeSerieLab {
  fecha: string;
  valor: number | null;
  valorTexto: string | null;
  bandera: string | null;
  estudioId: string;
  tipoEstudio: string;
}

/** Una interpretación con IA de un estudio (07e, §2). */
export interface InterpretacionLab {
  id: string;
  estudio_id: string;
  pedida_en: string;
  pedida_por_nombre: string | null;
  modelo: string;
  texto: string;
  texto_revisado: string | null;
  revisada_en: string | null;
  revisada_por_nombre: string | null;
  no_interpretados: Array<{ etiqueta: string; valor: string; motivo: string }>;
  tokens_entrada: number;
  tokens_salida: number;
  explicacion_cliente: string | null;
  explicacion_publicada_en: string | null;
}

export interface EstudioLab {
  id: string;
  tipo_estudio: string;
  estado: string;
  es_externo: boolean;
  laboratorio: string | null;
  fecha_solicitud: string;
  /** Cuándo se tomó la muestra (anexo 07-03, A6). */
  fecha_muestra: string | null;
  fecha_resultado: string | null;
  observaciones: string | null;
  solicitado_por_nombre: string | null;
  solicitado_por: string | null;
  visto_en: string | null;
  /**
   * Un ultrasonido no es un laboratorio: va en «Imágenes y documentos».
   * Lo decide la base a partir del nombre del tipo, en un solo lugar,
   * para que corregir el tipo mueva el estudio de pestaña solo.
   */
  es_imagen: boolean;
  /**
   * La categoría que alguien eligió a mano, o `null` cuando la decide el
   * nombre (migración 290). Es lo que permite que la pantalla diga
   * «elegida» en vez de hacer creer que el nombre ya no manda.
   */
  categoria_elegida: "laboratorio" | "imagen" | null;
  anulado_en: string | null;
  anulacion_motivo: string | null;
  anulado_por_nombre: string | null;
  /** Cuántas correcciones tiene: con cero no se ofrece su historia. */
  cambios: number;
  /** Los archivos del resultado: uno o varios. */
  adjuntos: Array<{ id: string; nombre_archivo: string; tipo: string | null }>;
  resultados: Array<{
    analito: string;
    valor: number | string | null;
    valor_texto: string | null;
    unidad: string | null;
    ref_min: number | null;
    ref_max: number | null;
    /**
     * «alterado» es la bandera de un cualitativo fuera de su valor
     * normal —un cultivo positivo— y la agrego la migracion 213. El
     * tipo no la tenia, y por eso la tabla de resultados no la podia
     * ni comparar: un cultivo positivo se veia igual que un normal.
     */
    bandera: "alto" | "bajo" | "normal" | "alterado" | null;
  }>;
}

export interface Tendencia {
  codigo: string;
  nombre: string | null;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  puntos: Array<{ fecha: string; valor: number; bandera: string | null; estudioId: string }>;
}

export interface GroomingRegistro {
  id: string;
  fecha: string;
  groomer_nombre: string | null;
  tipo_corte: string | null;
  comportamiento: string | null;
  observaciones: string | null;
  servicios: string[];
  hallazgos: Array<{ id: string; tipo: string; descripcion: string; atendido_en: string | null }>;
}

export interface FichaRacial {
  raza: string | null;
  especie: string;
  texto: string | null;
  coincidio: boolean;
  seccionAgrupada: boolean;
  motivo: string | null;
}

// --- Abrir un caso de Vetline Ai desde el expediente (#79) -----------

export interface OpcionesParaAbrirCaso {
  /** La clínica tiene al menos un agente habilitado. */
  vetlineAiActivo: boolean;
  /** Los agentes que ESTE médico puede usar. */
  agentes: Array<{ id: string; nombre: string }>;
  casoAbierto: {
    id: string;
    motivo: string;
    creadoEn: string;
    agenteId: string;
    medicoId: string | null;
  } | null;
  contexto: {
    texto: string;
    partes: Array<{ titulo: string; contenido: string }>;
    atencionAbiertaId: string | null;
  };
  credito: { permitido: boolean; motivo: string | null };
}

export const expedienteApi = {
  encabezado: (pacienteId: string) =>
    pedir<EncabezadoExpediente>(`/expediente/pacientes/${pacienteId}`),

  /**
   * Emite un certificado de vacunas y se lo manda al cliente.
   *
   * El PDF NO pasa por acá: se descarga con `apiFetchFile`, porque es un
   * archivo y no un JSON. Esta llamada es la otra mitad —el envío—, y
   * devuelve `enviado: false` con su motivo cuando el cliente no tiene
   * un canal consentido, que no es un error sino una respuesta.
   */
  enviarCertificadoVacunas: (pacienteId: string) =>
    pedir<{ enviado: boolean; motivo?: string; urlVerificacion: string }>(
      `/expediente/pacientes/${pacienteId}/certificado-vacunas/enviar`,
      { method: "POST" }
    ),

  lineaDeTiempo: (pacienteId: string, filtros: Record<string, string> = {}) =>
    pedir<{ eventos: EventoHistoria[] }>(
      `/expediente/pacientes/${pacienteId}/linea-de-tiempo?${new URLSearchParams(filtros)}`
    ),

  buscar: (pacienteId: string, q: string) =>
    pedir<{
      coincidencias: Array<{
        tipo: string;
        fecha: string;
        donde: string;
        fragmento: string;
        referencia_id: string;
      }>;
    }>(`/expediente/pacientes/${pacienteId}/buscar?q=${encodeURIComponent(q)}`),

  evolucion: (pacienteId: string) =>
    pedir<{
      puntos: Array<{ fecha: string; peso: string | null; temperatura: string | null; medico: string | null }>;
    }>(`/expediente/pacientes/${pacienteId}/evolucion`),

  fichaRacial: (pacienteId: string) =>
    pedir<FichaRacial>(`/expediente/pacientes/${pacienteId}/ficha-racial`),

  problemas: (pacienteId: string) =>
    pedir<{ problemas: Problema[] }>(`/expediente/pacientes/${pacienteId}/problemas`),
  agregarProblema: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/expediente/pacientes/${pacienteId}/problemas`, "POST", d),
  cambiarProblema: (problemaId: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/expediente/problemas/${problemaId}`, "PUT", d),

  alergias: (pacienteId: string) =>
    pedir<{ alergias: Alergia[] }>(`/expediente/pacientes/${pacienteId}/alergias`),
  registrarAlergia: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/expediente/pacientes/${pacienteId}/alergias`, "POST", d),
  /** ¿Es alérgico a esto? Se consulta ANTES de confirmar una receta. */
  avisosDeAlergia: (pacienteId: string, farmaco: Record<string, string>) =>
    pedir<{ avisos: Array<{ alergia: Alergia; porque: string }> }>(
      `/expediente/pacientes/${pacienteId}/avisos-alergia?${new URLSearchParams(farmaco)}`
    ),

  /**
   * LA CONSULTA LEIDA DE CORRIDO (cola C, punto 15).
   *
   * El mismo objeto que arma el PDF. El tipo se declara acá entero y no
   * se importa del backend porque este proyecto no comparte tipos entre
   * los dos lados; lo que mantiene los dos de acuerdo es el verificador
   * por HTTP, que pega al endpoint de verdad.
   */
  resumenDeLaAtencion: (atencionId: string) =>
    pedir<ResumenDeLaAtencion>(`/expediente/atenciones/${atencionId}/resumen`),
  /** La consulta anterior del paciente, excluyendo la que se escribe ahora. */
  atencionAnterior: (pacienteId: string, excluir?: string | null) =>
    pedir<{ anterior: ResumenDeLaAtencion | null }>(
      `/expediente/pacientes/${pacienteId}/atencion-anterior` +
        (excluir ? `?excluir=${encodeURIComponent(excluir)}` : "")
    ),

  adendas: (atencionId: string) =>
    pedir<{
      adendas: Array<{
        id: string;
        motivo: string;
        texto: string;
        autor_nombre: string | null;
        creado_en: string;
      }>;
    }>(`/expediente/atenciones/${atencionId}/adendas`),
  agregarAdenda: (atencionId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/expediente/atenciones/${atencionId}/adendas`, "POST", d),
  cerrarAtencion: (atencionId: string) =>
    json<{ ok: true }>(`/expediente/atenciones/${atencionId}/cerrar`, "POST", {}),

  laboratorio: (pacienteId: string) =>
    pedir<{
      estudios: EstudioLab[];
      analitos: Array<{ codigo: string; nombre: string; unidad: string; mediciones: number }>;
    }>(`/expediente/pacientes/${pacienteId}/laboratorio`),
  tendencia: (pacienteId: string, codigo: string) =>
    pedir<Tendencia>(`/expediente/pacientes/${pacienteId}/laboratorio/tendencia/${codigo}`),

  /** TODAS las series del paciente, en una llamada (§7 de los ajustes). */
  analitica: (pacienteId: string) =>
    pedir<{ series: SerieDeAnalito[]; grupos: string[]; alterados: number }>(
      `/expediente/pacientes/${pacienteId}/laboratorio/analitica`
    ),

  /** El catálogo de analitos de la clínica, con los tres tipos. */
  catalogoAnalitos: (especie?: string | null) =>
    pedir<{ analitos: AnalitoDeCatalogo[] }>(
      `/expediente/laboratorio/catalogo${especie ? `?especie=${encodeURIComponent(especie)}` : ""}`
    ),

  /** Agregar un analito desde el modal de carga (§4). */
  agregarAnalito: (d: {
    codigo?: string | null;
    nombre: string;
    tipoResultado: TipoResultadoAnalito;
    unidad?: string | null;
    refMin?: number | null;
    refMax?: number | null;
    opciones?: string[] | null;
    valorNormal?: string | null;
    grupo?: string | null;
  }) => json<AnalitoDeCatalogo>("/expediente/laboratorio/catalogo", "POST", d),

  /** «Asociar a un analito existente»: el texto del informe queda aprendido. */
  asociarSinonimo: (analitoId: string, texto: string) =>
    json<{ texto: string }>("/expediente/laboratorio/catalogo/sinonimo", "POST", {
      analitoId,
      texto,
    }),
  solicitarEstudio: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/expediente/pacientes/${pacienteId}/laboratorio`, "POST", d),
  cargarResultados: (estudioId: string, d: Record<string, unknown>) =>
    json<{ cargados: number; conBandera: number }>(
      `/expediente/laboratorio/${estudioId}/resultados`,
      "POST",
      d
    ),
  /**
   * Lee el informe adjunto y devuelve los valores PROPUESTOS.
   *
   * No guarda nada: lo que vuelve llena la pantalla de revisión. Va por
   * `FormData` porque es un archivo, así que no usa `json()`.
   */
  /**
   * Lee el informe QUE YA ESTÁ ADJUNTO (§2 de los ajustes del
   * 2026-11-30).
   *
   * Es la que se llama al abrir la revisión: antes el sistema pedía
   * volver a subir un archivo que ya tenía.
   */
  leerAdjunto: (estudioId: string) =>
    json<LecturaDeInforme>(`/expediente/laboratorio/${estudioId}/leer-adjunto`, "POST", {}),

  leerInforme: async (estudioId: string, archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append("archivo", archivo);
    return apiFetch<LecturaDeInforme>(`/expediente/laboratorio/${estudioId}/leer-informe`, {
      method: "POST",
      body: cuerpo,
      token: getStoredToken(),
    });
  },
  /**
   * Pide la interpretación.
   *
   * `interpretacion: null` con `motivo` NO es un error: es un estudio
   * sin valores numéricos que interpretar, y no se cobró nada.
   */
  interpretarEstudio: (estudioId: string) =>
    json<{
      interpretacion: InterpretacionLab | null;
      motivo?: string;
      noInterpretados?: Array<{ etiqueta: string; valor: string; motivo: string }>;
    }>(`/expediente/laboratorio/${estudioId}/interpretar`, "POST", {}),
  interpretaciones: (estudioId: string) =>
    pedir<{ interpretaciones: InterpretacionLab[] }>(
      `/expediente/laboratorio/${estudioId}/interpretaciones`
    ),
  revisarInterpretacion: (id: string, texto: string) =>
    json<{ interpretacion: InterpretacionLab }>(
      `/expediente/laboratorio/interpretaciones/${id}/revisar`,
      "POST",
      { texto }
    ),
  explicacionCliente: (id: string) =>
    json<{ interpretacion: InterpretacionLab }>(
      `/expediente/laboratorio/interpretaciones/${id}/explicacion`,
      "POST",
      {}
    ),
  publicarExplicacion: (id: string) =>
    json<{ publicada: true }>(
      `/expediente/laboratorio/interpretaciones/${id}/publicar`,
      "POST",
      {}
    ),

  marcarVisto: (estudioId: string) =>
    json<{ ok: true }>(`/expediente/laboratorio/${estudioId}/visto`, "POST", {}),

  /**
   * Los médicos de la clínica, para los selectores del expediente.
   * Existe porque `GET /admin/medicos` es solo para administradores.
   */
  medicosDeLaClinica: () =>
    pedir<{ medicos: Array<{ id: string; nombre: string }> }>("/expediente/medicos"),

  /** Corregir un estudio ya cargado. Devuelve qué cambió. */
  editarEstudio: (
    estudioId: string,
    cambios: {
      tipoEstudio?: string;
      /** `null` = que la decida el nombre del estudio. */
      categoria?: "laboratorio" | "imagen" | null;
      fechaMuestra?: string | null;
      esExterno?: boolean;
      laboratorio?: string | null;
      solicitadoPor?: string | null;
      observaciones?: string | null;
    }
  ) =>
    json<{
      cambios: Array<{ campo: string; etiqueta: string; antes: string | null; despues: string | null }>;
      cambioDePestana: boolean;
      esImagenAhora: boolean;
    }>(`/expediente/laboratorio/${estudioId}`, "PATCH", cambios),

  anularEstudio: (estudioId: string, motivo: string) =>
    json<{ ok: true }>(`/expediente/laboratorio/${estudioId}/anular`, "POST", { motivo }),

  cambiosDelEstudio: (estudioId: string) =>
    pedir<{
      cambios: Array<{
        campo: string;
        etiqueta: string;
        valor_antes: string | null;
        valor_despues: string | null;
        cambiado_en: string;
        quien: string | null;
      }>;
    }>(`/expediente/laboratorio/${estudioId}/cambios`),

  quitarAdjuntoDelEstudio: (estudioId: string, archivoId: string) =>
    json<{ ok: true }>(
      `/expediente/laboratorio/${estudioId}/adjuntos/${archivoId}`,
      "DELETE",
      {}
    ),
  estudiosSinVer: () =>
    pedir<{
      estudios: Array<{
        id: string;
        tipo_estudio: string;
        fecha_resultado: string;
        paciente: string;
        paciente_id: string;
        alterados: number;
      }>;
    }>("/expediente/laboratorio/sin-ver"),

  grooming: (pacienteId: string) =>
    pedir<{ grooming: GroomingRegistro[] }>(`/expediente/pacientes/${pacienteId}/grooming`),
  registrarGrooming: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string; hallazgos: number }>(
      `/expediente/pacientes/${pacienteId}/grooming`,
      "POST",
      d
    ),
  atenderHallazgo: (hallazgoId: string, d: Record<string, unknown> = {}) =>
    json<{ ok: true }>(`/expediente/grooming/hallazgos/${hallazgoId}/atender`, "POST", d),

  plantillasConsentimiento: () =>
    pedir<{
      plantillas: Array<{ id: string; tipo: string; titulo: string; cuerpo: string; activo: boolean }>;
    }>("/expediente/consentimientos/plantillas"),
  sembrarPlantillasBase: () =>
    json<{ creadas: number }>("/expediente/consentimientos/plantillas/base", "POST", {}),
  prepararConsentimiento: (pacienteId: string, plantillaId: string, procedimiento = "") =>
    pedir<{ titulo: string; texto: string; firmanteSugerido: string; identificacion: string | null }>(
      `/expediente/pacientes/${pacienteId}/consentimientos/preparar?plantilla=${plantillaId}&procedimiento=${encodeURIComponent(procedimiento)}`
    ),
  consentimientos: (pacienteId: string) =>
    pedir<{
      consentimientos: Array<{
        id: string;
        titulo: string;
        firmante_nombre: string;
        firmante_identificacion: string | null;
        firmado_en: string;
        testigo: string | null;
        /** false en los firmados con la imagen de relleno (ver migración 167). */
        firma_valida: boolean;
        firma_invalida_motivo: string | null;
        firmado_a_distancia: boolean;
        firmante_relacion: string | null;
        /** Si tiene huella y por lo tanto se puede comprobar su integridad. */
        verificable: boolean;
      }>;
    }>(`/expediente/pacientes/${pacienteId}/consentimientos`),
  firmarConsentimiento: (pacienteId: string, d: Record<string, unknown>) =>
    json<{
      id: string;
      huella: string;
      /** Si el PDF se le pudo mandar al cliente, y si no, por qué. */
      envio?: { enviado: boolean; motivo?: string };
    }>(`/expediente/pacientes/${pacienteId}/consentimientos`, "POST", d),

  /** El PDF del consentimiento firmado, con la evidencia y la huella. */
  consentimientoPdf: (id: string) =>
    apiFetchFile(`/expediente/consentimientos/${id}/pdf`, { token: getStoredToken() }),

  /**
   * Le manda al cliente el enlace para firmar desde su teléfono.
   *
   * NO devuelve el enlace: el que tiene que abrirlo es el cliente, por
   * su canal. Devolverlo acá invitaría a abrirlo desde el mostrador y
   * firmar por él, que es lo que la firma a distancia evita.
   */
  firmaADistancia: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string; canal: string; destino: string; vence: string }>(
      `/expediente/pacientes/${pacienteId}/consentimientos/a-distancia`,
      "POST",
      d
    ),

  // --- Anexo del 07 -------------------------------------------------

  /** Peso, temperatura y condición corporal por visita (A1). */
  tendenciaSignos: (pacienteId: string) =>
    pedir<{ tendencias: TendenciaSigno[] }>(`/expediente/pacientes/${pacienteId}/tendencia-signos`),

  /** Quién está en la clínica ahora (A2). No es del paciente: es de la clínica. */
  enLaClinica: () => pedir<{ pacientes: PacienteEnLaClinica[] }>("/expediente/en-la-clinica"),

  /**
   * LOS PAQUETES QUE CUBREN LO DE ESTA ATENCIÓN (15b §A3).
   *
   * Devuelve un ítem por cada cosa que un paquete del cliente podría
   * cubrir, con sus coberturas ordenadas por vencimiento —la primera es
   * la que vence antes— y con lo que el médico ya eligió.
   */
  paquetesDeLaAtencion: (atencionId: string) =>
    pedir<{
      items: Array<{
        itemId: string;
        descripcion: string;
        cantidad: number;
        total: number;
        paqueteId: string | null;
        componenteId: string | null;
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
      }>;
      propietarioId: string | null;
    }>(`/expediente/atenciones/${atencionId}/paquetes`),

  /** Marcar —o desmarcar— que un ítem sale de un paquete. */
  marcarItemConPaquete: (
    atencionId: string,
    itemId: string,
    eleccion: { paqueteId: string; componenteId: string } | null
  ) =>
    json<{ ok: true }>(
      `/expediente/atenciones/${atencionId}/items/${itemId}/paquete`,
      "PATCH",
      eleccion ?? {}
    ),
  /** Todo lo que el botón «Abrir caso con IA» necesita saber. */
  opcionesParaAbrirCaso: (pacienteId: string) =>
    pedir<OpcionesParaAbrirCaso>(`/expediente/pacientes/${pacienteId}/caso-nuevo`),

  abrirCasoConIA: (
    pacienteId: string,
    datos: { agenteId: string; motivo?: string | null }
  ) =>
    json<{
      caso: { id: string; motivo: string; numero_expediente: unknown };
      contexto: string;
      atencionId: string | null;
    }>(`/expediente/pacientes/${pacienteId}/caso-nuevo`, "POST", datos),
};

// ---------------------------------------------------------------------
// LA ATENCIÓN QUE GENERA CARGOS — bloque B
// ---------------------------------------------------------------------

export interface SistemaExaminado {
  sistema: string;
  estado: "normal" | "anormal" | "no_evaluado";
  nota: string | null;
}

export interface DiagnosticoAtencion {
  id: string;
  tipo: "presuntivo" | "definitivo";
  descripcion: string;
  problema_id: string | null;
  creado_por_nombre: string | null;
}

export interface ItemAtencion {
  id: string;
  tipo: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  descuento: number;
  total: number;
  cobrado: boolean;
  dispensado_aqui: boolean;
}

export interface AtencionDetalle {
  atencion: Record<string, string | number | null>;
  sistemas: SistemaExaminado[];
  diagnosticos: DiagnosticoAtencion[];
  items: ItemAtencion[];
  total: number;
}


/** Anexo del 07, A1 — la serie de un signo a lo largo de las visitas. */
export interface TendenciaSigno {
  signo: "peso" | "temperatura" | "condicion_corporal";
  etiqueta: string;
  unidad: string;
  puntos: Array<{ fecha: string; valor: number }>;
}

/** Anexo del 07, A1 — el examen ordenado para leerlo. */
export interface ResumenExamen {
  anormales: Array<{ sistema: string; hallazgo: string | null }>;
  normales: string[];
  noEvaluados: string[];
  textoCorrido: string;
  sinExaminar: boolean;
}

/** Anexo del 07, A2 — quién está adentro ahora. */
export interface PacienteEnLaClinica {
  /** Entró hace demasiado y no es una estancia: nadie marcó su salida. */
  sinSalidaRegistrada?: boolean;
  atencionId: string;
  pacienteId: string;
  paciente: string;
  especie: string | null;
  propietario: string;
  medico: string | null;
  ingresoEn: string;
  minutosAdentro: number;
  esEstancia: boolean;
  estanciaMotivo: string | null;
  estadoAtencion: string;
}

export const atencionApi = {
  /**
   * LOS TIPOS DE CONSULTA, del mismo catalogo que los motivos.
   *
   * Sale de `exp_catalogos_clinicos.motivo_consulta` --el que la clinica
   * edita en Administracion-- y no de los codigos de las plantillas. La
   * plantilla pasa a ser un atributo: `tiene_plantilla` dice si ese tipo
   * precarga sistemas y textos o si abre la atencion en blanco.
   */
  tiposDeConsulta: () =>
    pedir<{
      tipos: Array<{
        tipo_consulta: string;
        nombre: string;
        orden: number;
        plantilla_id: string | null;
        sistemas: string[];
        tiene_plantilla: boolean;
      }>;
    }>("/expediente/atenciones/tipos-de-consulta"),

  abrir: (d: Record<string, unknown>) =>
    json<{ atencion: { id: string; citaId: string; estado: string; creada: boolean } }>(
      "/expediente/atenciones",
      "POST",
      d
    ),

  detalle: (atencionId: string) => pedir<AtencionDetalle>(`/expediente/atenciones/${atencionId}`),

  /** La atención empezada de este paciente, si hay alguna. */
  enCurso: (pacienteId: string) =>
    pedir<{ atencionId: string | null; detalle: AtencionDetalle | null }>(
      `/expediente/pacientes/${pacienteId}/atencion-en-curso`
    ),

  /**
   * Guardado de la atención (anexo 07-03, A4).
   *
   * `campos.version` viaja con el resto: el servidor compara y responde
   * 409 si otra sesión escribió en el medio, en vez de pisar.
   */
  guardar: (atencionId: string, campos: Record<string, unknown>) =>
    json<{
      guardado: true;
      version: number;
      guardadoEn: string;
      /**
       * LO QUE NO ENTRÓ, y el resto SÍ (17/12). Un número mal escrito
       * --«3/5» en Condición corporal-- hacía fallar el UPDATE entero y
       * se llevaba puesta la evaluación.
       */
      rechazados?: Array<{ campo: string; comoSeLlama: string; valor: string; porque: string }>;
    }>(
      `/expediente/atenciones/${atencionId}`,
      "PATCH",
      campos
    ),

  /**
   * LAS CONSULTAS CERRADAS A MEDIO LLENAR — D-042.
   *
   * `desde` viaja como fecha ISO y no como «30 días»: el servidor no
   * tiene por qué conocer los rangos que ofrece la pantalla.
   */
  incompletas: (opciones: { desde?: string; soloControlados?: boolean } = {}) =>
    pedir<{
      atenciones: Array<{
        id: string;
        numero: number | null;
        pacienteId: string;
        paciente: string;
        propietario: string | null;
        medico: string | null;
        cerradaEn: string;
        faltantes: string[];
        tocaElLibro: boolean;
      }>;
    }>(
      `/expediente/atenciones/incompletas?${new URLSearchParams({
        ...(opciones.desde ? { desde: opciones.desde } : {}),
        ...(opciones.soloControlados ? { soloControlados: "true" } : {}),
      }).toString()}`
    ),

  /**
   * LAS REGLAS DE LOS CAMPOS NUMÉRICOS, servidas por el backend.
   *
   * La pantalla NO las escribe: las pide. Es la misma tabla que decide
   * qué se guarda, así que no puede haber dos versiones.
   */
  reglasDeCampos: () =>
    pedir<{
      numericos: Record<
        string,
        {
          minimo: number;
          maximo: number;
          comoSeLlama: string;
          decimales: number;
          escala?: number;
        }
      >;
    }>("/expediente/reglas-de-campos"),

  /** El examen en PDF, con la marca de la clínica (anexo 07-03, A1). */
  examenPdf: (atencionId: string) =>
    apiFetchFile(`/expediente/atenciones/${atencionId}/examen.pdf`, { token: getStoredToken() }),

  /** Tomar la atención o renovar el latido (anexo 07-03, A4). */
  latido: (atencionId: string) =>
    json<{
      mio: boolean;
      porPersonaId: string | null;
      porNombre: string | null;
      desde: string | null;
      contenido: Record<string, unknown>;
    }>(`/expediente/atenciones/${atencionId}/latido`, "POST", {}),

  /** Soltarla al salir de la pantalla. */
  soltarAtencion: (atencionId: string) =>
    pedir<{ ok: true }>(`/expediente/atenciones/${atencionId}/latido`, { method: "DELETE" }),

  aplicarPlantilla: (atencionId: string, tipoConsulta: string) =>
    json<{ plantillaId: string | null; sistemas: string[] }>(
      `/expediente/atenciones/${atencionId}/plantilla`,
      "POST",
      { tipoConsulta }
    ),

  marcarSistema: (
    atencionId: string,
    sistema: string,
    estado: string,
    nota?: string | null
  ) =>
    json<{ guardado: true }>(
      `/expediente/atenciones/${atencionId}/sistemas/${encodeURIComponent(sistema)}`,
      "PUT",
      { estado, nota }
    ),

  agregarDiagnostico: (atencionId: string, d: Record<string, unknown>) =>
    json<{ id: string; problemaId: string | null }>(
      `/expediente/atenciones/${atencionId}/diagnosticos`,
      "POST",
      d
    ),

  agregarItem: (atencionId: string, d: Record<string, unknown>) =>
    json<{ id: string; descripcion: string; precioUnitario: number; total: number }>(
      `/expediente/atenciones/${atencionId}/items`,
      "POST",
      d
    ),

  quitarItem: (atencionId: string, itemId: string) =>
    json<{ quitado: true }>(
      `/expediente/atenciones/${atencionId}/items/${itemId}`,
      "DELETE",
      {}
    ),

  cuenta: (atencionId: string) =>
    pedir<{ items: ItemAtencion[]; total: number; yaCobrado: number }>(
      `/expediente/atenciones/${atencionId}/cuenta`
    ),

  avisosReceta: (pacienteId: string, presentacionId: string) =>
    pedir<{ avisos: Array<{ porque: string; severidad: string; detalle: string }> }>(
      `/expediente/pacientes/${pacienteId}/avisos-receta?presentacionId=${presentacionId}`
    ),

  cerrar: (atencionId: string, d: Record<string, unknown> = {}) =>
    json<{
      cuentaId: string;
      cuentaNumero: number;
      cargos: number;
      total: number;
      movimientos: number;
      preventivos: number;
      controlCitaId: string | null;
      yaEstabaCerrada: boolean;
      /** Cargos vivos en la cuenta y cuánto falta cobrar. Ver el backend. */
      cargosEnLaCuenta: number;
      totalPendiente: number;
      recetaFirmada: boolean;
      recetaLineas: number;
      /**
       * QUÉ QUEDÓ SIN LLENAR (17/12). Vacío = completa. Con algo adentro,
       * la atención quedó marcada para revisar y la pantalla lo dice con
       * estas mismas palabras: no se vuelven a redactar acá.
       */
      faltantes: string[];
    }>(`/expediente/atenciones/${atencionId}/cerrar`, "POST", d),

  // --- prompt 07c ----------------------------------------------------

  /** Los productos de una acción, ya filtrados por su tipo clínico. */
  catalogoClinico: (tipo?: TipoClinico, q?: string, uso?: "venta" | "consumo") =>
    pedir<{ productos: ProductoClinico[] }>(
      `/expediente/catalogo-clinico?${new URLSearchParams({
        ...(tipo ? { tipo } : {}),
        ...(q ? { q } : {}),
        ...(uso ? { uso } : {}),
      }).toString()}`
    ),

  proximaSugerida: (p: {
    tipo: "vacunacion" | "desparasitacion" | "limpieza_dental";
    especie?: string;
    productoId?: string;
    nombre?: string;
    /** Desde cuándo se cuenta el protocolo. Por omisión, hoy. */
    desde?: string;
  }) =>
    pedir<{ fecha: string | null; meses: number | null; origen: string | null }>(
      `/expediente/proxima-sugerida?${new URLSearchParams(
        Object.entries(p).filter(([, v]) => v) as [string, string][]
      ).toString()}`
    ),

  receta: (atencionId: string) =>
    pedir<RecetaDeAtencion>(`/expediente/atenciones/${atencionId}/receta`),

  agregarLineaReceta: (atencionId: string, d: Record<string, unknown>) =>
    json<LineaRecetaCalculada>(`/expediente/atenciones/${atencionId}/receta/lineas`, "POST", d),

  quitarLineaReceta: (atencionId: string, lineaId: string) =>
    json<{ quitada: true }>(
      `/expediente/atenciones/${atencionId}/receta/lineas/${lineaId}`,
      "DELETE",
      {}
    ),

  /**
   * VALIDAR LA RECETA CON IA (punto 11). Opcional, advisorio y nunca
   * automático: lo llama el médico cuando quiere.
   */
  validarReceta: (atencionId: string) =>
    json<ValidacionDeReceta>(`/expediente/atenciones/${atencionId}/receta/validar`, "POST", {}),

  /** Marca una observación como revisada, con nota opcional. */
  marcarObservacionRevisada: (atencionId: string, indice: number, nota: string | null) =>
    json<ValidacionDeReceta>(
      `/expediente/atenciones/${atencionId}/receta/validacion/${indice}/revisada`,
      "POST",
      { nota }
    ),

  repetirReceta: (atencionId: string, recetaId: string) =>
    json<{ copiadas: number; recalculadas: number }>(
      `/expediente/atenciones/${atencionId}/receta/repetir`,
      "POST",
      { recetaId }
    ),

  recetasAnteriores: (pacienteId: string, excluirAtencion?: string) =>
    pedir<{
      recetas: Array<{ id: string; fecha: string; medico: string; lineas: number; resumen: string }>;
    }>(
      `/expediente/pacientes/${pacienteId}/recetas${
        excluirAtencion ? `?excluirAtencion=${excluirAtencion}` : ""
      }`
    ),


  enviarReceta: (atencionId: string) =>
    json<{ enviado: boolean; motivo: string | null; destinatario: string | null }>(
      `/expediente/atenciones/${atencionId}/receta/enviar`,
      "POST",
      {}
    ),

  pedirEstudio: (atencionId: string, d: Record<string, unknown>) =>
    json<{ id: string; conCargo: boolean }>(
      `/expediente/atenciones/${atencionId}/estudios`,
      "POST",
      d
    ),

  estudios: (atencionId: string) =>
    pedir<{
      estudios: Array<{
        id: string;
        tipo: string;
        externo: boolean;
        laboratorio: string | null;
        estado: string;
      }>;
    }>(`/expediente/atenciones/${atencionId}/estudios`),

  resumenCierre: (atencionId: string) =>
    pedir<ResumenCierre>(`/expediente/atenciones/${atencionId}/resumen-cierre`),

  /**
   * Adjuntar el resultado de un laboratorio (anexo 07-03, A6).
   *
   * Va al MISMO endpoint que el adjunto de un caso de Vetline Ai, con
   * el mismo límite de 25 MB, la misma tabla de tipos y el mismo
   * almacenamiento privado: lo único que cambia es a qué cuelga.
   */
  adjuntarAlEstudio: (estudioLabId: string, archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append("estudioLabId", estudioLabId);
    cuerpo.append("archivo", archivo);
    return pedir<{ archivo: { id: string; nombre_archivo: string; tipo: string } }>("/archivos", {
      method: "POST",
      body: cuerpo,
    });
  },

  /** Registrar un laboratorio FUERA de una atencion (anexo 07-03, A6). */
  registrarLaboratorioDePaciente: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/expediente/pacientes/${pacienteId}/laboratorio`, "POST", d),

  /** Cerrar un pendiente con su resultado, sin crear otro registro. */
  cerrarPendienteConResultado: (
    estudioId: string,
    datos: { fechaMuestra?: string | null; observaciones?: string | null }
  ) => json<{ ok: true }>(`/expediente/laboratorio/${estudioId}/resultado`, "POST", datos),

  /** Los catálogos clínicos: vías, frecuencias, unidades de dosis. */
  catalogosClinicos: () =>
    pedir<Record<string, Array<{ id: string; codigo: string; etiqueta: string; horas: number | null }>>>(
      "/expediente/catalogos-clinicos"
    ),

  preventivoHistorico: (pacienteId: string, d: Record<string, unknown>) =>
    json<{ id: string; proxima: string }>(
      `/expediente/pacientes/${pacienteId}/preventivo-historico`,
      "POST",
      d
    ),

  // --- Anexo del 07, A1 y A2 ----------------------------------------

  /** El examen ordenado: primero lo anormal. */
  examen: (atencionId: string) => pedir<ResumenExamen>(`/expediente/atenciones/${atencionId}/examen`),

  registrarSalida: (atencionId: string) =>
    json<{ salidaEn: string }>(`/expediente/atenciones/${atencionId}/salida`, "POST", {}),

  deshacerSalida: (atencionId: string) =>
    pedir<{ ok: true }>(`/expediente/atenciones/${atencionId}/salida`, { method: "DELETE" }),

  marcarEstancia: (atencionId: string, esEstancia: boolean, motivo?: string | null) =>
    json<{ ok: true }>(`/expediente/atenciones/${atencionId}/estancia`, "PUT", { esEstancia, motivo }),

};

// --- Tipos del prompt 07c ---------------------------------------------

export type TipoClinico = "vacuna" | "antiparasitario" | "medicamento" | "insumo" | "otro";

/** La posología que la clínica cargó para el producto (anexo 07-03, A3). */
export interface PosologiaSugerida {
  dosisPorKg: number | null;
  dosisFija: number | null;
  unidadDosis: string | null;
  viaAdministracion: string | null;
  frecuencia: string | null;
  duracionCantidad: number | null;
  duracionUnidad: "dias" | "semanas" | "meses" | null;
}

export interface ProductoClinico {
  presentacionId: string;
  productoId: string;
  nombre: string;
  presentacion: string;
  /** Lo que se busca ademas del nombre, y lo que se muestra para elegir. */
  codigo: string | null;
  principioActivo: string | null;
  concentracion: string | null;
  codigoBarras: string | null;
  tipoClinico: TipoClinico | null;
  requiereReceta: boolean;
  precio: number | null;
  /** Existencia total, en la unidad de la presentacion. */
  existencia: number;
  posologia: PosologiaSugerida | null;
  lotes: Array<{ id: string; numero: string; vence: string | null; cantidad: number }>;
}

export interface LineaRecetaCalculada {
  id: string;
  orden: number;
  nombre: string;
  medicamentoId?: string | null;
  presentacionId?: string | null;
  textoLibre?: string | null;
  dosisCantidad?: number | null;
  dosisUnidad?: string | null;
  dosisPorKg?: boolean;
  viaCodigo?: string | null;
  frecuenciaCodigo?: string | null;
  duracionCantidad?: number | null;
  duracionUnidad?: "dias" | "semanas" | "meses" | null;
  cantidadTotal?: number | null;
  indicaciones?: string | null;
  dispensadoAqui?: boolean;
  cantidadDispensada?: number | null;
  pesoBaseKg: number | null;
  dosisTotal: number | null;
  explicacionDosis: string | null;
  atencionItemId: string | null;
}

/** Una observación de la validación con IA de la receta. */
export interface ObservacionDeValidacion {
  categoria: string;
  medicamento_afectado: string;
  descripcion: string;
  nivel: "alta" | "media";
  /** De dónde sale: el dato del expediente que la motivó. */
  fuente: string;
  revisada?: { por: string | null; nombre: string | null; en: string; nota: string | null } | null;
}

export interface ValidacionDeReceta {
  meta: { estado_validacion: "completada" | "informacion_insuficiente" };
  alertas: ObservacionDeValidacion[];
  resumen_validacion: string;
  /** Qué se mandó a revisar. `null` cuando no se llamó al modelo. */
  contexto?: Array<{ titulo: string; contenido: string }> | null;
  validador?: string;
}

export interface RecetaDeAtencion {
  id: string | null;
  pesoKg: number | null;
  /** De dónde salió el peso y de cuándo es (anexo 07-03, A3). */
  pesoOrigen: "dictado" | "atencion_actual" | "ultima_atencion" | null;
  pesoFecha: string | null;
  pesoAntiguedadDias: number | null;
  pesoViejo: boolean;
  estado: string;
  lineas: LineaRecetaCalculada[];
  avisos: Array<{ porque: string; severidad: string; detalle: string; linea: string }>;
  sinGrupoFarmacologico: string[];
  /** La revisión con IA guardada, si se pidió (punto 11). */
  validacionIa: ValidacionDeReceta | null;
}

export interface ResumenCierre {
  cargos: Array<{ descripcion: string; cantidad: number; total: number }>;
  total: number;
  salidas: Array<{ descripcion: string; cantidad: number; lote: string | null }>;
  recordatorios: Array<{ que: string; cuando: string }>;
  control: { fecha: string; motivo: string | null } | null;
  receta: { lineas: number; dispensadas: number } | null;
  /** Lo que de verdad no deja cerrar: ya cerrada, o quien mira no firma. */
  impedimentos: Impedimento[];
  /** Lo que falta y cierra igual (17/12). Ámbar, no rojo. */
  advertencias: Impedimento[];
}

export interface Impedimento {
  /** La frase que se lee. */
  texto: string;
  /** Dónde está lo que falta, en las palabras de la pantalla. */
  donde?: string;
  /** El id del campo al que lleva el enlace. */
  ancla?: string;
}

/**
 * LOS IDS DE LOS CAMPOS A LOS QUE UN IMPEDIMENTO LLEVA.
 *
 * ES UNA COPIA de `ANCLAS_DE_LA_ATENCION` de
 * `backend/src/expediente/atencion.ts`, y la copia existe porque el
 * frente no puede importar del backend. No está defendida con un
 * comentario: `verificar_cierre_de_atencion.ts` compara las dos listas y
 * falla si alguien toca una sola. Es lo que hace que renombrar el campo
 * se note antes de que el enlace deje de llevar a ningún lado.
 */
export const ANCLAS_DE_LA_ATENCION = {
  evaluacion: "campo-evaluacion",
  notaMedica: "campo-nota-medica",
  examenPorSistemas: "tarjeta-examen-sistemas",
} as const;
