import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// ADMINISTRACIÓN DE LA CLÍNICA — prompt 04.
//
// Archivo propio y no dentro de `adminApi.ts`, que habla de agentes,
// plan y consumo: eso es la administración de la cuenta de Vetline Ai y
// esto es la administración de la clínica. Son dos cosas distintas y la
// pantalla que las junte va a tener que elegir una de las dos palabras.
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

export interface PersonaDeLaClinica {
  id: string;
  nombre: string;
  email: string;
  estado: string;
  colegiatura: string | null;
  universidad_egreso: string | null;
  anio_graduacion: number | null;
  roles: string[];
  creado_en: string;
  /** El backend lo devuelve null a propósito: `personas` no lo registra. */
  ultimo_acceso: null;
  /**
   * Si atiende pacientes (`personas.es_medico`), que es lo que decide si
   * se le pueden asignar agentes clínicos. No es lo mismo que tener el
   * rol «médico»: son independientes.
   */
  es_medico: boolean;
  /** Para avisar al desactivar: hay citas que alguien tiene que reasignar. */
  citas_futuras: number;
}

export interface RolDeLaClinica {
  codigo: string;
  nombre: string;
  descripcion: string | null;
  pantallaInicio: string | null;
  esClinico: boolean;
  personas: number;
}

export interface PermisoDelCatalogo {
  codigo: string;
  nombre: string;
  modulo: string;
  configurable: boolean;
}

export interface MatrizDeRoles {
  roles: RolDeLaClinica[];
  permisos: PermisoDelCatalogo[];
  /** `rol|permiso` de todo lo concedido, ya resuelto con lo de la clínica. */
  concedidos: string[];
  cambiados: Array<{ rol: string; permiso: string; concedido: boolean }>;
}

export interface PoliticaDeLaClinica {
  clave: string;
  nombre: string;
  descripcion: string;
  tipo: string;
  modulo: string;
  minimo: string | null;
  maximo: string | null;
  valor: string;
  origen: string;
  porRol: Array<{ rol: string; valor: string }>;
  ultimoCambio: { valor_anterior: string | null; cuando: string; quien: string | null } | null;
  /**
   * Las opciones, cuando el valor sale de un conjunto cerrado (revisión
   * de la tarde del 2026-11-30, §2). Con esto la pantalla dibuja un
   * selector y no un campo de texto libre, donde un «obligatorio» en
   * vez de «obligatoria» desactivaría un control sin avisar.
   */
  opciones?: Array<{ valor: string; etiqueta: string }>;
}

export interface BloqueHorario {
  desde: string;
  hasta: string;
}

export interface DiaDelHorario {
  dia_semana: number;
  bloques: BloqueHorario[];
  abierto: boolean;
}

export interface ExcepcionDelHorario {
  id: string;
  tipo: string;
  nombre: string;
  desde: string;
  hasta: string;
  hora_desde: string | null;
  hora_hasta: string | null;
  bloquea: boolean;
  medico_id: string | null;
  medico_nombre: string | null;
}

export interface TipoDeCita {
  id: string;
  nombre: string;
  duracion_minutos: number;
  color: string | null;
  sala_id: string | null;
  sala_nombre: string | null;
  linea_negocio: string | null;
  servicio_id: string | null;
  servicio_nombre: string | null;
  activo: boolean;
  orden: number;
}

export interface Numeracion {
  documento: string;
  prefijo: string | null;
  siguiente: number;
  digitos: number;
  actualizado_en: string;
}

export interface CambioDePolitica {
  valor_anterior: string | null;
  valor_nuevo: string;
  rol: string | null;
  cambiado_en: string;
  cambiado_por_nombre: string | null;
}

/** Una fila del catálogo CABYS del Banco Central. */
export interface FilaCabys {
  codigo: string;
  descripcion: string;
  codigoTarifaIvaSugerido: string | null;
}

export interface BusquedaCabys {
  resultados: FilaCabys[];
  /** `true` cuando el catálogo no está cargado en este servidor. */
  catalogoVacio: boolean;
  aviso?: string;
  /** `true` solo cuando se buscó un código completo y no está. */
  codigoInexistente?: boolean;
  /** Los tres códigos de servicios veterinarios, cuando no hubo nada. */
  sugeridosVeterinaria?: FilaCabys[];
}

export const clinicaApi = {
  // --- Personas -------------------------------------------------------
  personas: () => pedir<{ personas: PersonaDeLaClinica[] }>("/clinica/personas"),
  guardarRoles: (personaId: string, roles: string[]) =>
    enviar<{ roles: string[] }>(`/clinica/personas/${personaId}/roles`, "PUT", { roles }),
  desactivar: (personaId: string) =>
    enviar<{ estado: string; keycloak: string }>(
      `/clinica/personas/${personaId}/desactivar`,
      "POST"
    ),
  reactivar: (personaId: string, roles: string[]) =>
    enviar<{ estado: string }>(`/clinica/personas/${personaId}/reactivar`, "POST", { roles }),

  // --- Roles y permisos ----------------------------------------------
  roles: () => pedir<MatrizDeRoles>("/clinica/roles"),
  guardarPermisoDeRol: (rol: string, permiso: string, concedido: boolean) =>
    enviar<{ rol: string; permiso: string; concedido: boolean }>(
      "/clinica/roles/permiso",
      "PUT",
      { rol, permiso, concedido }
    ),
  misPermisos: () => pedir<{ roles: string[]; permisos: string[] }>("/clinica/mis-permisos"),

  // --- Políticas ------------------------------------------------------
  politicas: () => pedir<{ politicas: PoliticaDeLaClinica[] }>("/clinica/politicas"),
  guardarPolitica: (clave: string, valor: string, rol?: string | null) =>
    enviar<{ clave: string; valor: string }>("/clinica/politicas", "PUT", { clave, valor, rol }),
  historialDePolitica: (clave: string) =>
    pedir<{ historial: CambioDePolitica[] }>(
      `/clinica/politicas/${encodeURIComponent(clave)}/historial`
    ),

  // --- Horario y excepciones -----------------------------------------
  horario: () =>
    pedir<{ horario: DiaDelHorario[]; excepciones: ExcepcionDelHorario[] }>("/clinica/horario"),
  guardarDia: (dia: number, bloques: BloqueHorario[], abierto: boolean) =>
    enviar<{ horario: DiaDelHorario[] }>(`/clinica/horario/${dia}`, "PUT", { bloques, abierto }),
  guardarExcepcion: (datos: {
    id?: string;
    tipo: string;
    nombre: string;
    desde: string;
    hasta?: string;
    horaDesde?: string | null;
    horaHasta?: string | null;
    medicoId?: string | null;
    bloquea?: boolean;
  }) => enviar<{ id: string }>("/clinica/excepciones", "POST", datos),
  borrarExcepcion: (id: string) => enviar<{ borrada: boolean }>(`/clinica/excepciones/${id}`, "DELETE"),

  // --- Tipos de cita --------------------------------------------------
  tiposDeCita: (todos = false) =>
    pedir<{ tipos: TipoDeCita[] }>(`/clinica/tipos-cita${todos ? "?todos=1" : ""}`),
  guardarTipoDeCita: (datos: {
    id?: string;
    nombre: string;
    duracionMinutos: number;
    color?: string | null;
    salaId?: string | null;
    lineaNegocio?: string | null;
    servicioId?: string | null;
    activo?: boolean;
    orden?: number;
  }) => enviar<{ id: string }>("/clinica/tipos-cita", "POST", datos),
  /**
   * Los tipos activos SIN servicio, con la propuesta por nombre.
   *
   * La reserva de paquetes al agendar sale de `tipos_cita.servicio_id`,
   * y el formulario nunca pidió ese campo: en la base había 108 tipos y
   * ninguno con servicio.
   */
  tiposSinServicio: () =>
    pedir<{
      tipos: Array<{
        id: string;
        nombre: string;
        duracionMinutos: number;
        sugerido: { id: string; nombre: string; precio: number; duracionMin: number | null } | null;
        parecido: number | null;
      }>;
    }>("/clinica/tipos-cita/sin-servicio"),

  /** Liga de una vez los pares que la pantalla mostró. */
  ligarTiposSugeridos: (pares: Array<{ tipoId: string; servicioId: string }>) =>
    enviar<{ ligados: number }>("/clinica/tipos-cita/ligar-sugeridos", "POST", { pares }),

  desactivarTipoDeCita: (id: string) =>
    enviar<{ desactivado: boolean }>(`/clinica/tipos-cita/${id}`, "DELETE"),

  // --- CABYS ----------------------------------------------------------
  //
  // ACÁ Y NO EN `facturacionCrApi`: clasificar un servicio es parte del
  // catálogo y la pantalla que lo hace —Inventario— corre con el módulo
  // de facturación apagado (Medicavet, hoy). Es el MISMO endpoint que
  // usa la emisión manual, montado sin el módulo.
  buscarCabys: (q: string) =>
    pedir<BusquedaCabys>(`/clinica/cabys?q=${encodeURIComponent(q)}`),

  /** ¿Existe este código? Para el que se pega de 13 dígitos. */
  verificarCabys: (codigo: string) =>
    pedir<{ fila: FilaCabys | null; desconocido: boolean }>(
      `/clinica/cabys/${encodeURIComponent(codigo)}`
    ),

  // --- Numeraciones ---------------------------------------------------
  numeraciones: () => pedir<{ numeraciones: Numeracion[] }>("/clinica/numeraciones"),
  guardarNumeracion: (documento: string, prefijo: string | null, digitos: number) =>
    enviar<{ numeraciones: Numeracion[] }>(`/clinica/numeraciones/${documento}`, "PUT", {
      prefijo,
      digitos,
    }),
};

// ---------------------------------------------------------------------
// LA APP DEL CLIENTE (PWA, fase 1) — lo que la clínica configura.
//
// Vive en este archivo y no en uno propio porque es administración de la
// clínica, igual que las políticas y la apariencia: la dirección de su
// app y los términos que sus clientes aceptan. Cuando el prompt 17 traiga
// los banners, van acá.
// ---------------------------------------------------------------------

export interface VersionDeTerminos {
  id: string;
  version: number;
  resumen: string;
  terminos: string;
  privacidad: string;
  vigenteDesde: string;
  publicado: boolean;
  publicadoEn: string;
  aceptaciones: number;
}

export interface ConfiguracionAppCliente {
  /** La dirección completa, para copiarla y compartirla. */
  direccion: string | null;
  slug: string | null;
  versiones: VersionDeTerminos[];
  textoBase: { resumen: string; terminos: string; privacidad: string };
}

export const appClienteApi = {
  configuracion: () => pedir<ConfiguracionAppCliente>("/app-cliente/admin"),
  guardarTerminos: (datos: {
    resumen: string;
    terminos: string;
    privacidad: string;
    vigenteDesde: string;
    publicar: boolean;
  }) =>
    enviar<{ ok: true; id: string; version: number; publicado: boolean }>(
      "/app-cliente/admin/terminos",
      "POST",
      datos
    ),
};

/** El estado del enlace del QR del carné de una mascota, y su revocación. */
export const carneApi = {
  estado: (pacienteId: string) =>
    pedir<{ vivos: number; ultimoEn: string | null }>(`/pacientes/${pacienteId}/carne`),
  revocar: (pacienteId: string) =>
    enviar<{ cortados: number; mensaje: string }>(
      `/pacientes/${pacienteId}/carne/revocar`,
      "POST"
    ),
};
