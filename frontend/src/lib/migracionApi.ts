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
  /**
   * De los pendientes, cuántos la lista NO puede mostrar porque no se
   * pudo saber de qué venta salieron (D-023). `0` en las colas que no
   * tienen documento: ahí la pregunta no aplica.
   */
  sinResolver: number;
  ambiguos: number;
  sinDocumento: number;
  sinCliente: number;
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
  /** La edad como se lee, armada por el backend. */
  edadLegible: string | null;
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
  motivos: Array<{ clave: string; etiqueta: string }>;
}

/**
 * Un estudio de laboratorio cuya muestra no se pudo ligar a una mascota.
 *
 * TIENE SU PROPIA COLA desde el punto 16. Antes compartía la de las
 * vacunas y el backend los separaba leyendo el texto del detalle: de las
 * 2 755 filas de Medicavet, 2 456 eran estudios.
 */
export interface EstudioPorAsignar {
  pendienteId: string;
  estudio: string;
  /** El tipo limpio, que es el que va a quedar en el expediente. */
  tipo: string;
  laboratorio: string | null;
  fecha: string;
  propietarioId: string;
  cliente: string;
  documento: string | null;
  porQue: string;
  candidatas: MascotaCandidata[];
}

export interface ColaDeEstudios {
  filas: EstudioPorAsignar[];
  recientes: number;
  antiguas: number;
  mesesDelFiltro: number;
  /** Filas cuyo cliente no tiene ninguna mascota: hay que crearla. */
  sinMascotas: number;
  clientesSinMascotas: number;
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

/** Un servicio que la migración dejó sin clasificar. */
export interface ServicioSinCabys {
  pendienteId: string;
  servicioId: string | null;
  nombre: string;
  codigo: string | null;
  lineaNegocio: string | null;
  precio: string | null;
  detalle: string;
}

/** Un servicio o producto cuya tarifa de IVA no es la que sugiere su CABYS. */
export interface TarifaQueNoCuadra {
  id: string;
  clase: "servicio" | "producto";
  nombre: string;
  codigoCabys: string;
  tarifaCargada: string;
  tarifaSugerida: string;
}

/** Un servicio cuyo precio salió de promediar el acumulado importado. */
export interface PrecioPorRevisar {
  id: string;
  codigo: string;
  nombre: string;
  precio: string;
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
    /** Las filas de la cola de estudios, si se crea desde ahí. */
    estudios?: string[];
  }) =>
    enviarJson<{ pacienteId: string; asignadas: number; estudiosAsignados: number }>(
      "/migracion/aplicaciones/crear-mascota",
      datos
    ),

  // --- Los estudios de laboratorio por asignar (punto 16) ---------
  estudios: (todas = false) =>
    pedir<ColaDeEstudios>(`/migracion/estudios${todas ? "?todas=1" : ""}`),
  asignarEstudios: (pendientes: string[], pacienteId: string) =>
    enviarJson<{
      asignados: number;
      detalle: Array<{
        pacienteNombre: string;
        estudio: string;
        tipo: string;
        fecha: string;
        colgadoDeLaAtencion: boolean;
      }>;
    }>("/migracion/estudios/asignar", { pendientes, pacienteId }),
  descartarEstudio: (pendienteId: string, motivo: string, nota?: string | null) =>
    enviarJson<{ ok: true }>("/migracion/estudios/descartar", {
      pendienteId,
      motivo,
      nota: nota ?? null,
    }),
  /**
   * Cierra en bloque los estudios de más de N meses.
   *
   * CON `ensayo` SOLO CUENTA: la pantalla pregunta primero cuántos son
   * para poder decirlo antes de que alguien confirme. Dos mil filas no
   * tienen «deshacer».
   */
  cerrarEstudiosViejos: (meses: number, ensayo: boolean) =>
    enviarJson<{ cerrados: number; ensayo: boolean }>("/migracion/estudios/cerrar-viejos", {
      meses,
      ensayo,
    }),
  // --- Servicios sin CABYS (punto 9 §3) ---------------------------
  //
  // La BÚSQUEDA de códigos no está acá: está en `clinicaApi.buscarCabys`,
  // que es el endpoint del catálogo y no pide el módulo de facturación.
  // Acá está la cola: qué servicios faltan y cómo se cierran.
  serviciosSinCabys: () =>
    pedir<{ servicios: ServicioSinCabys[]; yaClasificados: number }>(
      "/migracion/servicios-sin-cabys"
    ),
  clasificarServicios: (pendientes: string[], codigoCabys: string, codigoTarifaIva: string | null) =>
    enviarJson<{ clasificados: number; descripcion: string | null }>(
      "/migracion/servicios-sin-cabys/clasificar",
      { pendientes, codigoCabys, codigoTarifaIva }
    ),
  /** Cierra las filas cuyo servicio ya se clasificó desde el catálogo. */
  cerrarServiciosYaClasificados: () =>
    enviarJson<{ cerrados: number }>("/migracion/servicios-sin-cabys/cerrar-hechos", {}),

  // --- Tarifas y precios (punto 24, §3) ---------------------------
  //
  // Las dos colas que hacen que un comprobante salga mal y que el
  // rechazo de Hacienda llegue días después. No se corrigen solas: una
  // tarifa distinta de la que sugiere el CABYS puede ser correcta —un
  // servicio exento—, así que la clínica acepta o deja con su motivo.
  tarifasQueNoCuadran: () =>
    pedir<{ filas: TarifaQueNoCuadra[] }>("/migracion/tarifas-que-no-cuadran"),
  aceptarTarifasSugeridas: (ids: string[]) =>
    enviarJson<{ servicios: number; productos: number }>(
      "/migracion/tarifas-que-no-cuadran/aceptar",
      { ids }
    ),
  preciosPorRevisar: () =>
    pedir<{ servicios: PrecioPorRevisar[] }>("/migracion/precios-por-revisar"),
  confirmarPreciosRevisados: (ids: string[]) =>
    enviarJson<{ confirmados: number }>("/migracion/precios-revisados", { ids }),

  /** «Marcar como resuelto» a mano, con su motivo (sección 3). */
  marcar: (id: string, estado: "resuelto" | "descartado", nota?: string | null) =>
    enviarJson<{ ok: true }>(`/migracion/pendientes/${id}/marcar`, {
      estado,
      nota: nota ?? null,
    }),
};
