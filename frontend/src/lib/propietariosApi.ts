import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";
import { Regla } from "./crmGestionApi";
import { Propietario } from "./workspaceApi";

export interface PropietarioListado {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  numero_identificacion: string | null;
  tipo_identificacion_etiqueta: string | null;
  cantidad_pacientes: number;
  /** Cuándo entró a la clínica (ajustes del 2026-11-30, §5). */
  ingreso: string | null;
  ultima_visita: string | null;
  /** El indicador del 14, calculado con la MISMA cuenta. */
  riesgo: NivelDeRiesgo;
}

export type NivelDeRiesgo = "alto" | "medio" | "bajo" | "sin_historial";

/**
 * Los filtros del fichero.
 *
 * Viajan como parámetros sueltos y el BACKEND los traduce a una regla
 * del motor de segmentos del 14. La pantalla no arma la regla a
 * propósito: si la armara acá, habría dos traducciones —una para ver y
 * otra para exportar— y el día que difieran, el archivo no va a coincidir
 * con la tabla que el usuario estaba mirando.
 */
export interface FiltrosDelFichero {
  q?: string;
  ingresoDesde?: string;
  ingresoHasta?: string;
  mascotasMin?: string;
  mascotasMax?: string;
  diasSinVisitaMin?: string;
  diasSinVisitaMax?: string;
  riesgo?: NivelDeRiesgo[];
}

export function parametrosDelFichero(f: FiltrosDelFichero): URLSearchParams {
  const params = new URLSearchParams();
  if (f.q?.trim()) params.set("q", f.q.trim());
  if (f.ingresoDesde) params.set("ingresoDesde", f.ingresoDesde);
  if (f.ingresoHasta) params.set("ingresoHasta", f.ingresoHasta);
  if (f.mascotasMin) params.set("mascotasMin", f.mascotasMin);
  if (f.mascotasMax) params.set("mascotasMax", f.mascotasMax);
  if (f.diasSinVisitaMin) params.set("diasSinVisitaMin", f.diasSinVisitaMin);
  if (f.diasSinVisitaMax) params.set("diasSinVisitaMax", f.diasSinVisitaMax);
  if (f.riesgo && f.riesgo.length > 0) params.set("riesgo", f.riesgo.join(","));
  return params;
}

function authedFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}


/** Un cliente que ya existe y se parece al que se está por crear (A5). */
export interface ClienteParecido {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  numeroIdentificacion: string | null;
  criterios: Array<"identificacion" | "telefono" | "correo" | "nombre">;
  puntaje: number;
  pacientes: number;
}

/**
 * El 409 del alta cuando hay un cliente parecido.
 *
 * No es un error de validación: es una pregunta. La pantalla muestra los
 * candidatos y deja elegir entre usar el que existe o crear igual con
 * `confirmado: true`.
 */
export class PosibleDuplicado extends Error {
  constructor(
    mensaje: string,
    public readonly candidatos: ClienteParecido[]
  ) {
    super(mensaje);
    this.name = "PosibleDuplicado";
  }
}

/** Cómo pudo llegar un cliente a la clínica (anexo 07-03, B3). */
export interface FuenteReferencia {
  id: string;
  codigo: string;
  etiqueta: string;
  /** Cuando es true, el formulario pide ADEMÁS qué cliente lo trajo. */
  pide_referidor: boolean;
}

export const propietariosApi = {
  /**
   * El catálogo de fuentes: las de la plataforma más las de la clínica.
   * Lo pide el formulario de cliente y nada más; si falla, el alta sigue
   * sin la pregunta, porque es un dato opcional.
   */
  /**
   * Autocompletar por identificación (anexo 07-03, B2).
   *
   * NUNCA RECHAZA por «no se encontró»: la respuesta siempre es 200 con
   * `encontrado` y, si no, el motivo. El formulario sigue manual.
   */
  consultarIdentificacion: (tipoIdentificacionId: string, numero: string) =>
    authedFetch<{
      encontrado: boolean;
      nombre?: string | null;
      datos?: Record<string, unknown> | null;
      motivo?: string | null;
      deCache?: boolean;
      proveedor?: string;
    }>(
      `/propietarios/consultar-identificacion?tipoIdentificacionId=${encodeURIComponent(
        tipoIdentificacionId
      )}&numero=${encodeURIComponent(numero)}`
    ),

  fuentesReferencia: () =>
    authedFetch<{ fuentes: FuenteReferencia[] }>("/propietarios/fuentes-referencia"),

  // Fichero de clientes de la clínica — pantalla de listado, distinta del
  // typeahead de 10 resultados que ya usa el wizard de casos/citas
  // (workspaceApi.buscarPropietarios).
  listar: (filtros: FiltrosDelFichero, pagina: number) => {
    const params = parametrosDelFichero(filtros);
    params.set("pagina", String(pagina));
    return authedFetch<{
      propietarios: PropietarioListado[];
      total: number;
      pagina: number;
      porPagina: number;
      /**
       * LA REGLA QUE EL BACKEND APLICÓ.
       *
       * Vuelve para que «guardar como segmento» mande exactamente esto
       * al CRM, sin volver a traducir los filtros en la pantalla. Es lo
       * que hace que el segmento guardado sea el que el usuario estaba
       * viendo y no uno parecido.
       */
      regla: Regla;
      filtrosAplicados: string;
    }>(`/propietarios?${params.toString()}`);
  },

  /**
   * La exportación, con los MISMOS filtros y en el backend.
   *
   * No se arma en el navegador: acá solo hay la página cargada —veinte
   * filas— y un archivo con veinte filas se usa para contar clientes.
   */
  exportar: (filtros: FiltrosDelFichero, formato: "excel" | "pdf") => {
    const params = parametrosDelFichero(filtros);
    params.set("formato", formato);
    return apiFetchFile(`/propietarios/exportar?${params.toString()}`, {
      token: getStoredToken(),
    });
  },

  obtener: (id: string) => authedFetch<{ propietario: Propietario }>(`/propietarios/${id}`),

  /**
   * Alta de cliente desde el fichero (anexo 07-03, A5).
   *
   * Lanza `PosibleDuplicado` cuando ya hay alguien con la misma
   * identificación o el mismo teléfono, para que la pantalla ofrezca
   * usar el que existe en vez de crear el duplicado que después habría
   * que unificar.
   */
  crear: async (datos: Record<string, unknown>, confirmado = false) => {
    try {
      return await authedFetch<{ propietario: Propietario }>("/propietarios", {
        method: "POST",
        body: JSON.stringify({ ...datos, confirmado }),
      });
    } catch (err) {
      // `ApiError.data` es el cuerpo completo de la respuesta: ahí
      // viajan el código y los candidatos.
      const cuerpo = (err as { data?: { codigo?: string; candidatos?: ClienteParecido[] } })?.data;
      if (cuerpo?.codigo === "POSIBLE_DUPLICADO") {
        throw new PosibleDuplicado(
          (err as Error).message ?? "Ya existe un cliente parecido.",
          cuerpo.candidatos ?? []
        );
      }
      throw err;
    }
  },

  // nombre/telefono/email/direccion únicamente — la identificación no se
  // acepta acá a propósito (ver backend/src/routes/propietarios.routes.ts).
  actualizar: (
    id: string,
    data: {
      nombre: string;
      telefono?: string;
      email?: string;
      direccion?: string;
      fuenteReferenciaId?: string | null;
      referidoPorPropietarioId?: string | null;
      /* LA IDENTIFICACIÓN YA VIAJA (revisión del 2026-11-30, §2). Antes
         no, a propósito: era inmutable. El problema de eso era peor que
         el que evitaba —una cédula mal tecleada quedaba así para
         siempre—, así que ahora se puede corregir: con comprobantes
         emitidos el backend responde 409 pidiendo `confirmado`, los
         comprobantes no cambian y el cambio queda en la línea de
         tiempo. */
      tipoIdentificacionId?: string | null;
      numeroIdentificacion?: string | null;
      confirmado?: boolean;
    }
  ) =>
    authedFetch<{ propietario: Propietario }>(`/propietarios/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};
