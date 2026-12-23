import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente de resultados, rentabilidad, flujo, presupuesto, IVA y
// simulador — prompt 10b.
//
// LOS TIPOS DICEN LO QUE PUEDE FALTAR, y acá eso es la mitad del módulo:
//
//   · `margenPct: number | null` — sin ingresos no hay porcentaje, y un
//     cero se leería como «no deja margen»;
//   · `resultadoOperativo: number | null` por línea — sin reparto de
//     gastos generales una línea NO tiene resultado operativo, y poner
//     el margen en su lugar sería decir que el alquiler no existe;
//   · `sinCosto: boolean` en cada ítem — es lo que impide que la
//     pantalla dibuje un 100 % de margen;
//   · los entregados del 14 siguen siendo `null` donde no se miden
//     (`costoBeneficios` ya se mide desde la revisión del 2026-11-30).
//
// Y cada respuesta trae sus `supuestos` o `salvedades` en texto: la
// pantalla los muestra A LA VISTA, no detrás de un ícono.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

function enviar<T>(path: string, body: unknown, metodo: "POST" | "DELETE" = "POST"): Promise<T> {
  return apiFetch<T>(path, {
    token: getStoredToken(),
    method: metodo,
    body: JSON.stringify(body),
  });
}

const rango = (desde: string, hasta: string) => `desde=${desde}&hasta=${hasta}`;

// --- §1 Estado de resultados ----------------------------------------

export type CriterioReparto = "por_ingresos" | "por_horas" | "por_metros";

export interface LineaDelResultado {
  linea: string;
  nombre: string;
  ingresos: number;
  costoDirecto: number;
  margen: number;
  margenPct: number | null;
  sinCosto: number;
  gastosDirectos: number;
  resultadoAntesDelReparto: number;
  generalesRepartidos: number | null;
  pesoDelReparto: number | null;
  resultadoOperativo: number | null;
}

export interface ResumenComparable {
  periodo: { desde: string; hasta: string };
  ingresos: number;
  costoDirecto: number;
  margen: number;
  gastos: number;
  resultadoOperativo: number;
}

export interface EstadoDeResultados {
  periodo: { desde: string; hasta: string };
  lineas: LineaDelResultado[];
  totales: {
    ingresos: number;
    costoDirecto: number;
    margen: number;
    margenPct: number | null;
    gastosDirectos: number;
    gastosGenerales: number;
    resultadoOperativo: number;
  };
  reparto: {
    activo: boolean;
    criterio: CriterioReparto;
    explicacion: string;
    faltante: string | null;
  };
  sinCosto: number;
  comparacion: { anterior: ResumenComparable | null; anioAnterior: ResumenComparable | null };
  salvedades: string[];
}

export interface FilaDetalle {
  fecha: string;
  concepto: string;
  cliente: string | null;
  cantidad: number | null;
  ingreso: number | null;
  costo: number | null;
  gasto: number | null;
  destino: string | null;
}

export interface ConfigReparto {
  activo: boolean;
  criterio: CriterioReparto;
  metros: Array<{ linea: string; metros: number }>;
}

// --- §2 Rentabilidad -------------------------------------------------

export interface FilaRentabilidad {
  clave: string;
  nombre: string;
  ingresos: number;
  costoDirecto: number;
  margen: number;
  margenPct: number | null;
  participacionPct: number | null;
  margenAnterior: number | null;
  variacionPct: number | null;
  sinCosto: number;
}

export interface ItemRentable {
  tipo: "producto" | "servicio";
  id: string | null;
  nombre: string;
  linea: string | null;
  volumen: number;
  ingresos: number;
  precioPromedio: number;
  costoDirecto: number;
  costoUnitario: number | null;
  margen: number;
  margenUnitario: number | null;
  margenPct: number | null;
  sinCosto: boolean;
  costoRealDelServicio: number | null;
  margenConTiempo: number | null;
  faltantesDelCosto: string[];
}

export type Cuadrante = "estrella" | "volumen_sin_margen" | "margen_sin_volumen" | "a_revisar";

export interface RespuestaItems {
  periodo: { desde: string; hasta: string };
  items: ItemRentable[];
  sinCosto: number;
  avisoDelTiempo: string;
  pareto: {
    /**
     * TODAS las filas, ordenadas y clasificadas A/B/C. Antes el backend
     * cortaba en el 80 % y la pantalla dibujaba quince barras: de 412
     * ítems se veían 15, por un criterio que no se podía cambiar.
     */
    items: Array<{
      posicion: number;
      nombre: string;
      tipo: "producto" | "servicio";
      id: string | null;
      linea: string | null;
      volumen: number;
      ingresos: number;
      margen: number;
      contribucionPct: number;
      acumuladoPct: number;
      clase: "A" | "B" | "C";
      cuadrante: Cuadrante | null;
      sinCosto: boolean;
      /** Lo que pide la tabla de rentabilidad por ítem (punto 12). */
      precioPromedio: number;
      costoUnitario: number | null;
      margenUnitario: number | null;
      costoRealDelServicio: number | null;
      faltantesDelCosto: string[];
    }>;
    criterio: "margen" | "ingresos";
    cuantos: number;
    delCatalogoPct: number;
    lectura: string;
    /** Cuántos quedaron en cero o en negativo: van al final, no se descartan. */
    enCero: number;
  };
  matriz: {
    cortes: { volumen: number; margenUnitario: number };
    items: Array<{
      nombre: string;
      tipo: "producto" | "servicio";
      id: string | null;
      volumen: number;
      margenUnitario: number | null;
      margen: number;
      cuadrante: Cuadrante;
      sinCosto: boolean;
    }>;
    conteo: Record<Cuadrante, number>;
    sinClasificar: number;
    /**
     * Los cuatro cuadrantes, con su nombre clásico de la ingeniería de
     * menú, su explicación y la acción sugerida.
     *
     * VIENEN DEL BACKEND, no se escriben acá: la pantalla tenía su propia
     * copia de los cuatro nombres y el asesor leía otra, así que el
     * nombre que el usuario veía dependía de dónde lo mirara.
     */
    cuadrantes: Array<{
      clave: Cuadrante;
      nombre: string;
      explicacion: string;
      accion: string;
    }>;
  };
}

export interface AlertaErosion {
  tipo: "costo_subio" | "bajo_minimo";
  productoId: string | null;
  servicioId: string | null;
  nombre: string;
  linea: string | null;
  costoAnterior: number | null;
  costoActual: number;
  subidaPct: number | null;
  precio: number;
  margenPct: number | null;
  precioDesde: string | null;
  mensaje: string;
}

export interface ItemSinCosto {
  tipo: "producto" | "servicio";
  id: string;
  nombre: string;
  linea: string | null;
  vendidos: number;
  ingresos: number;
  motivo: string;
}

export interface ImpactoDescuentos {
  total: number;
  sobreMargenPct: number | null;
  porMotivo: Array<{ motivo: string; monto: number; cargos: number; autorizados: number }>;
  porPersona: Array<{ persona: string; monto: number; cargos: number }>;
  lectura: string;
}

export interface MargenDeCampana {
  campanaId: string;
  nombre: string;
  estado: string;
  ventaAtribuida: number;
  costoMensajes: number;
  margenEstimado: number;
  resultado: number;
  salvedad: string;
}

export interface Variacion {
  linea: string;
  nombre: string;
  margenAntes: number;
  margenAhora: number;
  diferencia: number;
  porVolumen: number;
  porPrecio: number;
  porMezcla: number;
  lectura: string;
}

export interface PuntoDeEquilibrio {
  costosFijos: number;
  margenPct: number | null;
  facturacionNecesaria: number | null;
  facturacionReal: number;
  cubiertoPct: number | null;
  porLinea: Array<{
    linea: string;
    nombre: string;
    margenPct: number | null;
    facturacionNecesaria: number | null;
    facturacionReal: number;
  }>;
  supuestos: string[];
}

export interface ClienteRentable {
  propietarioId: string;
  nombre: string;
  visitas: number;
  ingresos: number;
  margen: number;
  margenPct: number | null;
  margenAcumulado: number;
  primeraVisita: string | null;
}

export interface CostoDelServicio {
  servicioId: string;
  servicio: string;
  lineaNegocio: string | null;
  precio: number;
  duracionMin: number;
  insumos: number;
  insumosIncompletos: boolean;
  tiempoPersonal: number;
  tiempoSala: number;
  total: number;
  faltantes: string[];
}

export interface CostoMinuto {
  ambito: "rol" | "sala";
  clave: string;
  etiqueta: string;
  costoMinuto: number;
  vigenteDesde: string;
  nota: string | null;
}

// --- §3 Flujo --------------------------------------------------------

export interface FilaDeFlujo {
  semana: string;
  etiqueta: string;
  saldoInicial: number;
  entradasComprometidas: number;
  entradasEstimadas: number;
  salidasComprometidas: number;
  salidasEstimadas: number;
  saldoFinal: number;
  alerta: boolean;
  detalle: Array<{
    concepto: string;
    tipo: "entrada" | "salida";
    naturaleza: "comprometido" | "estimado";
    monto: number;
    origen: string;
  }>;
}

export interface ProyeccionDeFlujo {
  desde: string;
  semanas: FilaDeFlujo[];
  saldoInicial: number;
  origenDelSaldo: "escrito" | "derivado";
  saldoMinimo: number;
  primeraAlerta: string | null;
  lectura: string;
  supuestos: string[];
}

// --- §4 Presupuesto --------------------------------------------------

export type Semaforo = "verde" | "ambar" | "rojo" | "sin_meta";

export interface Presupuesto {
  id: string;
  anio: number;
  nombre: string;
  vigente: boolean;
  nota: string | null;
  creadoEn: string;
  lineas: number;
  totalIngresos: number;
  totalGastos: number;
}

export interface LineaPresupuesto {
  mes: number;
  linea: string | null;
  tipo: "ingreso" | "gasto";
  monto: number;
}

export interface Seguimiento {
  anio: number;
  presupuestoId: string | null;
  presupuestoNombre: string | null;
  filas: Array<{
    mes: number;
    linea: string | null;
    nombre: string;
    tipo: "ingreso" | "gasto";
    presupuesto: number;
    real: number;
    diferencia: number;
    diferenciaPct: number | null;
    semaforo: Semaforo;
  }>;
  resumenPorMes: Array<{
    mes: number;
    ingresoPresupuestado: number;
    ingresoReal: number;
    gastoPresupuestado: number;
    gastoReal: number;
    semaforo: Semaforo;
  }>;
  cortes: { ingresoAmbar: number; ingresoRojo: number; gastoAmbar: number; gastoRojo: number };
  salvedades: string[];
}

// --- §5 IVA ----------------------------------------------------------

export interface ResumenIva {
  periodo: { desde: string; hasta: string };
  ventas: {
    porTarifa: Array<{
      codigoTarifa: string;
      nombre: string;
      tarifaPct: number;
      base: number;
      impuesto: number;
      comprobantes: number;
    }>;
    impuestoFacturado: number;
    impuestoNotasCredito: number;
    impuestoNeto: number;
    /**
     * El IVA del 4 % que se documentó y no se le cobró al cliente por
     * pagar con tarjeta (Ley 9635 art. 11). Va APARTE y no restado del
     * facturado: la clínica lo declara igual y lo recupera después.
     */
    ivaDevueltoPorTarjeta: number;
    exento: number;
    exonerado: number;
  };
  compras: {
    comprobantes: number;
    totalComprobantes: number;
    impuestoTotal: number;
    acreditable: number;
    sinAceptar: number;
  };
  diferenciaEstimada: number;
  /**
   * Por que el IVA da cero teniendo ventas: nulo cuando el resumen sale
   * de comprobantes de verdad; con los numeros cuando el periodo tiene
   * ventas cobradas y ninguna factura electronica.
   */
  sinComprobantes: {
    cuentas: number;
    cargos: number;
    montoVendido: number;
    cargosConTarifa: number;
  } | null;
  advertencias: string[];
  fuenteOficial: string;
}

// --- §6 Diagnósticos -------------------------------------------------

export interface Diagnostico {
  clave: string;
  titulo: string;
  lectura: string;
  datos: Array<Record<string, unknown>>;
  supuestos: string[];
  pantalla: string;
}

// --- §7 Simulador ----------------------------------------------------

export type Alcance = { todo: true } | { linea: string } | { clave: string };

export type Palanca =
  | { tipo: "volumen"; alcance: Alcance; pct: number }
  | { tipo: "precio"; alcance: Alcance; pct: number }
  | { tipo: "costo_variable"; alcance: Alcance; pct: number }
  | { tipo: "costo_fijo"; nombre: string; monto: number }
  | { tipo: "capacidad"; minutosExtra: number }
  | { tipo: "mezcla"; de: string; a: string; pct: number };

export interface ItemBase {
  clave: string;
  nombre: string;
  linea: string;
  tipo: "producto" | "servicio";
  volumen: number;
  precio: number;
  costoVariableUnitario: number;
  sinCosto: boolean;
  minutos: number;
}

export interface ModeloBase {
  periodo: { desde: string; hasta: string };
  modo: "mes" | "promedio";
  mesesPromediados: number;
  items: ItemBase[];
  costosFijos: number;
  arrastre: Array<{
    origen: string;
    destino: string;
    diferencia: number;
    evidencia: string;
    ventanaDias: number;
  }>;
  capacidad: { minutosDisponibles: number; minutosUsados: number };
  sinCosto: number;
  advertencias: string[];
}

export interface ResultadoSimulado {
  ingresos: number;
  costoVariable: number;
  margen: number;
  margenPct: number | null;
  costosFijos: number;
  resultadoOperativo: number;
  porLinea: Array<{ linea: string; ingresos: number; margen: number }>;
  minutosNecesarios: number;
}

export interface Escenario {
  base: ResultadoSimulado;
  escenario: ResultadoSimulado;
  diferencia: { ingresos: number; margen: number; resultadoOperativo: number };
  cascada: Array<{ concepto: string; monto: number }>;
  puntoDeEquilibrio: { facturacionNecesaria: number | null; margenPct: number | null };
  capacidad: {
    minutosDisponibles: number;
    minutosNecesarios: number;
    alcanza: boolean;
    faltan: number;
    mensaje: string;
  };
  arrastreAplicado: Array<{ origen: string; destino: string; monto: number; evidencia: string }>;
  supuestos: string[];
  advertencias: string[];
}

export interface RespuestaCorrida {
  modelo: { periodo: { desde: string; hasta: string }; modo: string; advertencias: string[] };
  escenario: Escenario;
  tornado: {
    barras: Array<{ palanca: string; abajo: number; arriba: number; amplitud: number }>;
    delta: number;
    lectura: string;
  };
}

export interface RespuestaInversa {
  pregunta: string;
  valorNecesario: number | null;
  unidad: string;
  lectura: string;
  capacidad: string | null;
}

export interface EscenarioGuardado {
  id: string;
  nombre: string;
  palancas: Palanca[];
  base: unknown;
  resultado: unknown;
  calculadoEn: string | null;
  creadoEn: string;
}

/** Una fila del Pareto de clientes, tal como la arma `rentabilidad.ts`. */
export interface FilaDeClientePareto {
  posicion: number;
  propietarioId: string;
  nombre: string;
  /** Cuántas mascotas suyas tuvieron cargos en el período. */
  mascotas: number;
  /** Días distintos con compra, no cantidad de cuentas. */
  visitas: number;
  ingresos: number;
  margen: number;
  margenPct: number | null;
  ticketPromedio: number;
  lineas: string[];
  ultimaVisita: string | null;
  diasSinVenir: number | null;
  contribucionPct: number;
  acumuladoPct: number;
  clase: "A" | "B" | "C";
  /** Del mismo `clientesEnRiesgo` que el CRM, no de un criterio propio. */
  enRiesgo: boolean;
}

export const resultadosApi = {
  // §1
  estado: (desde: string, hasta: string, reparto?: boolean) =>
    pedir<EstadoDeResultados>(
      `/resultados/estado?${rango(desde, hasta)}${reparto === undefined ? "" : `&reparto=${reparto}`}`
    ),
  detalleDeLinea: (desde: string, hasta: string, linea: string, que: "ingresos" | "gastos") =>
    pedir<{ filas: FilaDetalle[] }>(
      `/resultados/estado/detalle?${rango(desde, hasta)}&linea=${encodeURIComponent(linea)}&que=${que}`
    ),
  reparto: () => pedir<ConfigReparto>("/resultados/reparto"),
  guardarReparto: (d: {
    criterio: CriterioReparto;
    activo: boolean;
    metros: Array<{ linea: string; metros: number }>;
  }) => enviar<ConfigReparto>("/resultados/reparto", d),
  // La exportación lleva las salvedades IMPRESAS adentro del archivo: un
  // estado de resultados en Excel sin ellas se lee como un estado
  // financiero, y no lo es.
  exportarEstado: (desde: string, hasta: string, reparto: boolean, formato: "xlsx" | "pdf") =>
    apiFetchFile(`/resultados/estado.${formato}?${rango(desde, hasta)}&reparto=${reparto}`, {
      token: getStoredToken(),
    }),

  // §2
  rentabilidad: (desde: string, hasta: string, por: "linea" | "especialidad" | "medico") =>
    pedir<{ periodo: { desde: string; hasta: string }; agrupador: string; filas: FilaRentabilidad[] }>(
      `/resultados/rentabilidad?${rango(desde, hasta)}&por=${por}`
    ),
  items: (desde: string, hasta: string, criterio: "margen" | "ingresos" = "margen") =>
    pedir<RespuestaItems>(
      `/resultados/rentabilidad/items?${rango(desde, hasta)}&criterio=${criterio}`
    ),
  sinCosto: (desde: string, hasta: string) =>
    pedir<{ items: ItemSinCosto[] }>(`/resultados/rentabilidad/sin-costo?${rango(desde, hasta)}`),
  erosion: () =>
    pedir<{ alertas: AlertaErosion[]; margenMinimo: number }>("/resultados/rentabilidad/erosion"),
  atenderErosion: (d: { productoId: string; costoVisto: number; decision: string; nota?: string }) =>
    enviar<{ alertas: AlertaErosion[]; margenMinimo: number }>(
      "/resultados/rentabilidad/erosion/atender",
      d
    ),
  descuentos: (desde: string, hasta: string) =>
    pedir<{ descuentos: ImpactoDescuentos; campanas: MargenDeCampana[] }>(
      `/resultados/rentabilidad/descuentos?${rango(desde, hasta)}`
    ),
  variacion: (desde: string, hasta: string) =>
    pedir<{ filas: Variacion[] }>(`/resultados/rentabilidad/variacion?${rango(desde, hasta)}`),
  equilibrio: (desde: string, hasta: string) =>
    pedir<PuntoDeEquilibrio>(`/resultados/rentabilidad/equilibrio?${rango(desde, hasta)}`),
  clientes: (desde: string, hasta: string) =>
    pedir<{ clientes: ClienteRentable[] }>(`/resultados/rentabilidad/clientes?${rango(desde, hasta)}`),
  /**
   * EL PARETO DE CLIENTES (punto 11 del 16/12).
   *
   * Distinto de `clientes`, que devuelve los primeros cincuenta por
   * margen para la tarjeta del dashboard. Este devuelve TODOS los del
   * período con lo que hace falta para decidir: mascotas, visitas, ticket
   * promedio, qué consume, última visita y si está en riesgo.
   */
  paretoClientes: (desde: string, hasta: string, criterio: "ingresos" | "margen") =>
    pedir<{
      clientes: FilaDeClientePareto[];
      criterio: "ingresos" | "margen";
      cuantos: number;
      delTotalPct: number;
      lectura: string;
      enRiesgoDelOchenta: number;
    }>(
      `/resultados/rentabilidad/pareto-clientes?${rango(desde, hasta)}&criterio=${criterio}`
    ),
  servicios: (desde: string, hasta: string) =>
    pedir<{ servicios: CostoDelServicio[]; costosPorMinuto: CostoMinuto[] }>(
      `/resultados/rentabilidad/servicios?${rango(desde, hasta)}`
    ),
  guardarCostoMinuto: (d: {
    ambito: "rol" | "sala";
    clave: string;
    costoMinuto: number;
    vigenteDesde: string;
    nota?: string | null;
  }) => enviar<{ costosPorMinuto: CostoMinuto[] }>("/resultados/rentabilidad/costo-minuto", d),
  exportarRentabilidad: (desde: string, hasta: string, formato: "xlsx" | "pdf") =>
    apiFetchFile(`/resultados/rentabilidad.${formato}?${rango(desde, hasta)}`, {
      token: getStoredToken(),
    }),

  // §3
  flujo: (d: { semanas?: number; saldoInicial?: number | null }) =>
    pedir<ProyeccionDeFlujo>(
      `/resultados/flujo?semanas=${d.semanas ?? 8}` +
        (d.saldoInicial === null || d.saldoInicial === undefined ? "" : `&saldoInicial=${d.saldoInicial}`)
    ),
  posicion: () =>
    pedir<{ total: number; componentes: Array<{ concepto: string; monto: number }> }>(
      "/resultados/flujo/posicion"
    ),

  // §4
  presupuestos: (anio?: number) =>
    pedir<{ presupuestos: Presupuesto[] }>(
      `/resultados/presupuestos${anio ? `?anio=${anio}` : ""}`
    ),
  lineasDePresupuesto: (id: string) =>
    pedir<{ lineas: LineaPresupuesto[] }>(`/resultados/presupuestos/${id}/lineas`),
  crearPresupuesto: (d: {
    anio: number;
    nombre: string;
    nota?: string | null;
    vigente?: boolean;
    lineas?: LineaPresupuesto[];
  }) => enviar<{ id: string }>("/resultados/presupuestos", d),
  guardarLineas: (id: string, lineas: LineaPresupuesto[]) =>
    enviar<{ guardadas: number }>(`/resultados/presupuestos/${id}/lineas`, { lineas }),
  fijarVigente: (id: string) => enviar<{ ok: true }>(`/resultados/presupuestos/${id}/vigente`, {}),
  desdeAnioAnterior: (anio: number, ajustePct: number) =>
    enviar<{ lineas: LineaPresupuesto[]; mesesSinDatos: number[]; aviso: string }>(
      "/resultados/presupuestos/desde-anio-anterior",
      { anio, ajustePct }
    ),
  leerCsv: (texto: string) =>
    enviar<{
      lineas: LineaPresupuesto[];
      errores: Array<{ fila: number; texto: string; motivo: string }>;
    }>("/resultados/presupuestos/leer-csv", { texto }),
  seguimiento: (anio: number, presupuestoId?: string | null) =>
    pedir<Seguimiento>(
      `/resultados/presupuestos/seguimiento?anio=${anio}${presupuestoId ? `&presupuestoId=${presupuestoId}` : ""}`
    ),

  // §5
  iva: (desde: string, hasta: string) => pedir<ResumenIva>(`/resultados/iva?${rango(desde, hasta)}`),
  exportarIva: (desde: string, hasta: string, formato: "xlsx" | "pdf") =>
    apiFetchFile(`/resultados/iva.${formato}?${rango(desde, hasta)}`, { token: getStoredToken() }),

  // §6
  diagnosticos: (desde: string, hasta: string, grupo: "rentabilidad" | "no_rentables") =>
    pedir<{
      periodo: { desde: string; hasta: string };
      catalogo: Array<{ clave: string; titulo: string; grupo: string }>;
      diagnosticos: Diagnostico[];
    }>(`/resultados/diagnosticos?${rango(desde, hasta)}&grupo=${grupo}`),

  // §7
  base: (desde: string, hasta: string, d: { modo?: "mes" | "promedio"; meses?: number; mesObjetivo?: number | null }) =>
    pedir<ModeloBase>(
      `/resultados/simulador/base?${rango(desde, hasta)}&modo=${d.modo ?? "mes"}` +
        `&meses=${d.meses ?? 1}${d.mesObjetivo ? `&mesObjetivo=${d.mesObjetivo}` : ""}`
    ),
  correr: (d: {
    periodo: { desde: string; hasta: string };
    modo?: "mes" | "promedio";
    mesesPromediados?: number;
    mesObjetivo?: number | null;
    palancas: Palanca[];
    aplicarArrastre?: boolean;
  }) => enviar<RespuestaCorrida>("/resultados/simulador/correr", d),
  inversa: (d: {
    pregunta: "volumen" | "precio";
    clave?: string;
    costoFijoNuevo?: number;
    alcance?: Alcance;
    resultadoObjetivo?: number;
  }) => enviar<RespuestaInversa>("/resultados/simulador/inversa", d),
  escenarios: () =>
    pedir<{ escenarios: EscenarioGuardado[] }>("/resultados/simulador/escenarios"),
  guardarEscenario: (d: {
    nombre: string;
    base: unknown;
    palancas: Palanca[];
    supuestos: unknown;
    resultado: unknown;
  }) => enviar<{ id: string }>("/resultados/simulador/escenarios", d),
  borrarEscenario: (id: string) =>
    enviar<{ ok: true }>(`/resultados/simulador/escenarios/${id}`, {}, "DELETE"),
};
