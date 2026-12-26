import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente de la API del módulo `ventas`.
//
// Mismo criterio que los otros dos: tipos y llamadas, nada de lógica.
// La conversión de dólares, el vuelto, el umbral del arqueo y la
// política de descuentos viven en el backend, y la pantalla no los
// replica.
// ---------------------------------------------------------------------

function pedir<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}
function json<T>(path: string, metodo: string, cuerpo: unknown): Promise<T> {
  return pedir<T>(path, { method: metodo, body: JSON.stringify(cuerpo) });
}

export interface LoteDisponibleApi {
  id: string;
  numero: string;
  cantidad: number;
  vence: string | null;
}

/** Un resultado del buscador del catálogo: lo que el cliente se lleva. */
export type HallazgoDelCatalogo =
  | {
      tipo: "producto";
      id: string;
      titulo: string;
      detalle: string;
      precio: number | null;
      existencia: number;
      unidad: string;
      factor: number;
      esControlado: boolean;
      lotes: LoteDisponibleApi[];
    }
  | { tipo: "servicio"; id: string; titulo: string; detalle: string; precio: number }
  | { tipo: "paquete"; id: string; titulo: string; detalle: string; precio: number };

/** Lo que impide guardar una línea, con lo que hace falta para resolverlo. */
export type BloqueoDeLinea =
  | { tipo: "falta_motivo"; mensaje: string }
  | {
      tipo: "sobre_el_tope";
      mensaje: string;
      topePct: number;
      pctPedido: number;
      origen: string;
      monto: number;
    }
  | { tipo: "otro"; mensaje: string };

export interface VistaPreviaDeLinea {
  precioLista: number;
  precioQueQueda: number;
  rebajaPorPrecio: number;
  descuentoPedido: number;
  descuentoTotal: number;
  bruto: number;
  neto: number;
  exigeMotivo: boolean;
  bloqueo: BloqueoDeLinea | null;
}

export type MedioArqueo = "efectivo" | "tarjeta" | "sinpe" | "otros";

export interface Caja {
  id: string;
  nombre: string;
  bodega: string;
  bodega_id: string;
  sucursal: string;
  terminal: string;
  imprime_tiquete: boolean;
  sesion_abierta: string | null;
}

export interface Sesion {
  id: string;
  caja: string;
  estado: "abierta" | "cerrada";
  fondo_crc: string;
  fondo_usd: string;
  abierta_en: string;
  abierta_por_nombre: string | null;
  cerrada_en: string | null;
  cerrada_por_nombre: string | null;
}

export interface LineaEsperada {
  medio: MedioArqueo;
  moneda: string;
  esperado: number;
}

export interface CobroListado {
  id: string;
  total: string;
  vuelto_crc: string;
  creado_en: string;
  estado: string;
  cajero: string | null;
  cuenta_numero: number | null;
  cliente_nombre: string | null;
  consecutivo: string | null;
  tipo_comprobante: string | null;
}

export interface MovimientoEfectivo {
  id: string;
  tipo: string;
  moneda: string;
  monto: string;
  categoria_gasto: string | null;
  motivo: string;
  persona: string | null;
  creado_en: string;
}

export interface CuentaListada {
  id: string;
  numero: number;
  /**
   * El cliente de la cuenta. Llega del backend —`vta_cuentas`— y no del
   * estado de la pantalla: una cuenta que viene de una atención trae su
   * cliente, y al recargar la pantalla tiene que seguir ahí.
   */
  propietario_id: string | null;
  cliente_nombre: string | null;
  estado: string;
  abierta_en: string;
  cargos: number;
  total: string;
  /** Las descripciones de los cargos, para no tener que abrir la cuenta. */
  resumen: string | null;
  /**
   * De dónde vienen los cargos: `atencion`, `mostrador`, `encargo`,
   * `presupuesto`, `manual`, o `mixta` cuando hay de más de uno. Es
   * `null` en una cuenta vacía. Se deriva de los cargos porque la cuenta
   * no guarda su origen.
   */
  origen_cargos: string | null;
  /** Cuántas mascotas distintas tienen cargos en la cuenta. */
  pacientes: number;
  primer_paciente: string | null;
  antiguedad_segundos: number;
}

/** Cuánto entró por cada medio de pago en la sesión. */
export interface LineaPorMedio {
  medio: string;
  moneda: string;
  es_fiscal: boolean;
  monto: string;
  monto_crc: string;
  cobros: number;
}

export interface Cargo {
  id: string;
  descripcion: string;
  cantidad: string;
  precio_unitario: string;
  descuento: string;
  paciente: string | null;
  creado_por_nombre: string | null;
  anulado_en: string | null;
  /** Nombre de la lista de precio que determinó el precio, si hubo una. */
  lista_precio_nombre?: string | null;
  /**
   * QUÉ SE COBRA, por su id — del 15b.
   *
   * El endpoint los devolvía desde siempre (`SELECT g.*`) y el tipo no
   * los declaraba, así que para el frontend no existían. Los necesita
   * el panel de paquetes: para saber si una línea está cubierta hay que
   * preguntar por el servicio o la presentación, no por su descripción.
   */
  servicio_id?: string | null;
  presentacion_id?: string | null;
  paciente_id?: string | null;
}

export interface TotalesCuenta {
  neto: number;
  descuentos: number;
  impuesto: number;
  total: number;
  cobrado: number;
  saldo: number;
}

export interface Aprobacion {
  id: string;
  tipo: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  monto: string | null;
  motivo: string;
  solicitada_en: string;
  resuelta_en: string | null;
  solicitada_por_nombre: string | null;
  resuelta_por_nombre: string | null;
}

export interface Encargo {
  id: string;
  cliente: string;
  propietario_id: string;
  producto: string | null;
  producto_id: string | null;
  descripcion: string;
  cantidad: string;
  estado: string;
  creado_en: string;
  /** Lo que el cliente dejó al encargarlo, y lo que todavía no se aplicó. */
  anticipo: string;
  anticipo_disponible: string;
  /** La orden de compra con la que se pidió, si se armó una. */
  orden_numero: number | null;
  orden_compra_id: string | null;
  lote_reservado_id: string | null;
  cantidad_reservada: string;
}

export interface Provisional {
  id: string;
  numero: number;
  estado: string;
  caja: string | null;
  fecha_venta: string | null;
}


// ---------------------------------------------------------------------
// LA CONFIGURACIÓN DE LA CAJA — prompt 08b, A2, A3 y A4.
// ---------------------------------------------------------------------

export interface TopeDescuento {
  id: string;
  rol: string;
  /** `null` = sin tope propio: rige el general de la clínica. */
  tope_pct: string | null;
  puede_autorizar: boolean;
}

export interface MotivoDescuento {
  id: string;
  etiqueta: string;
  codigo_hacienda: string;
  codigo_hacienda_otro: string | null;
  exige_autorizacion: boolean;
}

export interface Denominacion {
  id: string;
  moneda: string;
  valor: string;
  especie: string;
  /** Apagada = la clinica la quito de su planilla de conteo. */
  activo: boolean;
  de_la_clinica: boolean;
}

export interface ComisionTarjeta {
  id: string;
  banco: string;
  tipo_tarjeta: string;
  marca: string | null;
  comision_pct: string;
  comision_fija: string;
  vigente_desde: string;
}

/** Hasta cuánto puede descontar quien pregunta, en esta línea. */
export interface TopeVigente {
  topePct: number | null;
  origen: "producto" | "servicio" | "rol" | "clinica" | "sin_tope";
  detalle: { producto: number | null; servicio: number | null; rol: number | null; clinica: number | null };
  puedeAutorizar: boolean;
}

export interface ConciliacionTarjetas {
  filas: Array<{
    banco: string | null;
    tipoTarjeta: string | null;
    marca: string | null;
    sistemaCantidad: number;
    sistemaMonto: number;
    loteCantidad: number | null;
    loteMonto: number | null;
    diferencia: number | null;
  }>;
  cobros: Array<{
    cobroId: string;
    banco: string | null;
    tipoTarjeta: string | null;
    monto: number;
    referencia: string | null;
    comisionEstimada: number | null;
    netoEsperado: number | null;
    cobradoEn: string;
  }>;
  totalSistema: number;
  totalLote: number | null;
  diferenciaDelTotal: number | null;
  cobrosSinBanco: number;
  diferenciaTotal: number;
  comisionTotal: number;
}


// ---------------------------------------------------------------------
// PRESUPUESTOS — prompt 08b, A1.
// ---------------------------------------------------------------------

export interface PresupuestoListado {
  id: string;
  numero: number;
  estado: string;
  cliente_nombre: string | null;
  propietario_id: string | null;
  paciente_nombre: string | null;
  vence_el: string | null;
  creado_en: string;
  vencido: boolean;
  total: number;
}

export interface PresupuestoDetalleDatos {
  id: string;
  numero: number;
  estado: string;
  cliente_nombre: string | null;
  propietario_id: string | null;
  paciente_id: string | null;
  paciente_nombre: string | null;
  atencion_id: string | null;
  observaciones: string | null;
  vigencia_dias: number;
  vence_el: string | null;
  vencido: boolean;
  respondido_como: string | null;
  respuesta_nota: string | null;
  cuenta_id: string | null;
  cuenta_numero: number | null;
  anticipado: number;
  total: number;
  lineas: Array<{
    id: string;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    nota: string | null;
    descuento_naturaleza: string | null;
  }>;
}

export const ventasApi = {
  // ------------------------------------------------------------------
  // Presupuestos (prompt 08b, A1).
  // ------------------------------------------------------------------
  presupuestos: (q: { estado?: string; cliente?: string; porVencer?: boolean } = {}) => {
    const p = new URLSearchParams();
    if (q.estado) p.set("estado", q.estado);
    if (q.cliente) p.set("cliente", q.cliente);
    if (q.porVencer) p.set("porVencer", "1");
    return pedir<{ presupuestos: PresupuestoListado[] }>(`/ventas/presupuestos?${p.toString()}`);
  },
  presupuesto: (id: string) =>
    pedir<{ presupuesto: PresupuestoDetalleDatos }>(`/ventas/presupuestos/${id}`),
  crearPresupuesto: (d: Record<string, unknown>) =>
    json<{ id: string; numero: number; total: number }>("/ventas/presupuestos", "POST", d),
  enviarPresupuesto: (id: string) =>
    json<{ ok: true }>(`/ventas/presupuestos/${id}/enviar`, "POST", {}),
  responderPresupuesto: (id: string, d: { acepta: boolean; como: string; nota?: string }) =>
    json<{ ok: true }>(`/ventas/presupuestos/${id}/respuesta`, "POST", d),
  convertirPresupuesto: (
    id: string,
    d: { cuentaId?: string; sesionId?: string; bodegaId?: string; precioVencido?: string } = {}
  ) =>
    json<{
      cuentaId: string;
      cuentaNumero: number;
      cargos: number;
      total: number;
      anticipoDisponible: number;
      avisos: string[];
    }>(`/ventas/presupuestos/${id}/convertir`, "POST", d),
  presupuestoPdf: (id: string) =>
    apiFetchFile(`/ventas/presupuestos/${id}/pdf`, { token: getStoredToken() }),

  // ------------------------------------------------------------------
  // Configuración de la caja (prompt 08b, A2, A3 y A4).
  // ------------------------------------------------------------------
  /** El personal de la clínica: quién recibió un vale, quién hizo un servicio. */
  personalDeLaClinica: () =>
    pedir<{
      personas: Array<{ id: string; nombre: string; es_medico: boolean; es_admin_clinica: boolean }>;
    }>("/ventas/personal"),
  /**
   * Las denominaciones del arqueo. Con `todas`, tambien las apagadas, que
   * es lo unico que permite volver a encender una: sin eso, quitarla la
   * saca de la lista y ya no hay donde apretar.
   */
  denominaciones: (todas = false) =>
    pedir<{ denominaciones: Denominacion[] }>(
      `/ventas/denominaciones${todas ? "?todas=1" : ""}`
    ),
  crearDenominacion: (d: Record<string, unknown>) =>
    json<{ id: string }>("/ventas/denominaciones", "POST", d),
  motivosDescuento: () => pedir<{ motivos: MotivoDescuento[] }>("/ventas/motivos-descuento"),
  topesDescuento: () => pedir<{ topes: TopeDescuento[] }>("/ventas/topes-descuento"),
  guardarTopeDescuento: (d: { rol: string; topePct: number | null; puedeAutorizar: boolean }) =>
    json<{ ok: true }>("/ventas/topes-descuento", "PUT", d),
  /** El tope que rige para una línea concreta, antes de escribir el descuento. */
  topeVigente: (q: { presentacion?: string; servicio?: string } = {}) => {
    const p = new URLSearchParams();
    if (q.presentacion) p.set("presentacion", q.presentacion);
    if (q.servicio) p.set("servicio", q.servicio);
    return pedir<TopeVigente>(`/ventas/tope-descuento?${p.toString()}`);
  },
  comisionesTarjeta: () => pedir<{ comisiones: ComisionTarjeta[] }>("/ventas/comisiones-tarjeta"),
  crearComisionTarjeta: (d: Record<string, unknown>) =>
    json<{ id: string }>("/ventas/comisiones-tarjeta", "POST", d),
  guardarLoteDatafono: (sesionId: string, lineas: Array<Record<string, unknown>>) =>
    json<{ guardadas: number }>(`/ventas/sesiones/${sesionId}/lote-datafono`, "PUT", { lineas }),
  conciliacionTarjetas: (sesionId: string) =>
    pedir<ConciliacionTarjetas>(`/ventas/sesiones/${sesionId}/conciliacion-tarjetas`),

  cajas: () => pedir<{ cajas: Caja[] }>("/ventas/cajas"),
  crearCaja: (d: Record<string, unknown>) => json<{ id: string }>("/ventas/cajas", "POST", d),

  sesion: (id: string) =>
    pedir<{
      sesion: Sesion;
      comprobantes: {
        facturas: number;
        tiquetes: number;
        /** Ventas cerradas con documento interno: la facturación estaba apagada. */
        internos: number;
        sinComprobante: number;
      };
      /**
       * La clínica cuenta a ciegas y el conteo todavía no se confirmó:
       * el esperado NO viene en la respuesta (el servidor lo quita, no
       * la pantalla lo esconde).
       */
      arqueoCiego?: boolean;
      /**
       * Lo contado que quedó sellado al confirmar, o `null` si todavía
       * no se confirmó. Se muestra sin poder cambiarse.
       */
      conteoSellado?: Array<{ medio: string; moneda: string; declarado: number }> | null;
      esperado: Array<LineaEsperada & { esperadoOculto?: boolean }>;
      cobros: CobroListado[];
      movimientos: MovimientoEfectivo[];
      cuentasAbiertas: CuentaListada[];
      porMedio: LineaPorMedio[];
    }>(`/ventas/sesiones/${id}`),
  abrirSesion: (d: { cajaId: string; fondoCrc?: number; fondoUsd?: number }) =>
    json<{ id: string }>("/ventas/sesiones", "POST", d),
  cerrarSesion: (id: string, d: Record<string, unknown>) =>
    json<{
      cerrada: boolean;
      lineas: Array<LineaEsperada & { declarado: number; diferencia: number }>;
      diferenciaTotalCrc: number;
      umbral: number;
      aprobacionId?: string;
    }>(`/ventas/sesiones/${id}/cerrar`, "POST", d),
  /** Qué hay que contar, sin decir cuánto (arqueo ciego). */
  queContar: (id: string) =>
    pedir<{
      ciego: boolean;
      conteoConfirmado: boolean;
      confirmadoEn: string | null;
      aContar: Array<{ medio: string; moneda: string }>;
    }>(`/ventas/sesiones/${id}/que-contar`),

  /**
   * Confirma el conteo y devuelve la comparación con el esperado.
   *
   * Es el único momento en que el esperado aparece: desde acá, lo
   * contado ya no se puede cambiar.
   */
  confirmarArqueo: (id: string, d: Record<string, unknown>) =>
    json<{
      lineas: Array<LineaEsperada & { declarado: number; diferencia: number }>;
      diferenciaTotalCrc: number;
      umbral: number;
      pasaElUmbral: boolean;
      pideMotivo: boolean;
    }>(`/ventas/sesiones/${id}/arqueo`, "POST", d),

  /** Deja contar otra vez. Solo quien puede aprobar diferencias. */
  reabrirArqueo: (id: string) =>
    json<{ ok: true }>(`/ventas/sesiones/${id}/arqueo/reabrir`, "POST", {}),

  movimientoEfectivo: (sesionId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/ventas/sesiones/${sesionId}/efectivo`, "POST", d),

  /**
   * El tipo de cambio del día, CON SU FECHA Y SU FUENTE (revisión del
   * 2026-11-30, §3): «₡520» puede ser de hoy o de hace tres semanas, y
   * en un comprobante esa diferencia la paga alguien.
   */
  tipoCambio: (moneda = "USD") =>
    pedir<{
      valor: number | null;
      moneda?: string;
      fecha?: string | null;
      fuente?: string | null;
      aviso?: string;
    }>(`/ventas/tipo-cambio?moneda=${moneda}`),
  guardarTipoCambio: (valor: number) => json<{ ok: true }>("/ventas/tipo-cambio", "PUT", { valor }),

  cuentas: (estado = "abierta") =>
    pedir<{ cuentas: CuentaListada[] }>(`/ventas/cuentas?estado=${estado}`),
  /**
   * DESCARTAR LA CUENTA QUE NO LLEGO A TENER NADA.
   *
   * No la cierra --cerrar es lo que hace el cobro, y una cuenta cerrada en
   * cero es una venta de cero en los reportes--: la borra, y su numero
   * vuelve a estar disponible. El backend comprueba las seis tablas que
   * cuelgan de una cuenta antes de borrar, y devuelve 409 si tiene algo.
   */
  /** Qué se va a llevar puesto la anulación, antes de confirmar. */
  resumenParaAnular: (id: string) =>
    pedir<{
      numero: number;
      estado: string;
      cargos: number;
      total: number;
      cargosDeAtencion: number;
      cobros: number;
      sePuede: boolean;
      motivoNo?: string;
    }>(`/ventas/cuentas/${id}/anular`),

  /**
   * ANULAR UNA CUENTA VACÍA: sin aprobación y sin motivo escrito.
   *
   * No lleva motivo porque no hay nada que explicar: la cuenta está en
   * cero. El servidor comprueba que de verdad lo esté y escribe él el
   * motivo que la base exige.
   */
  anularCuentaVacia: (id: string) =>
    json<{ anulada: boolean; numero: number }>(
      `/ventas/cuentas/${id}/anular-vacia`,
      "POST",
      {}
    ),

  anularCuenta: (id: string, motivo: string) =>
    json<{ numero: number; mudados: number; numeroDestino: number | null; anulados: number }>(
      `/ventas/cuentas/${id}/anular`,
      "POST",
      { motivo }
    ),

  /** La vista previa de la acción masiva: las mismas que se van a anular. */
  cuentasVaciasViejas: (dias: number) =>
    pedir<{
      dias: number;
      cuentas: Array<{ id: string; numero: number; dias: number; cliente: string | null }>;
    }>(`/ventas/cuentas-vacias-viejas?dias=${dias}`),

  anularCuentasVaciasViejas: (dias: number, motivo: string) =>
    json<{ anuladas: number[]; motivo: string }>(
      `/ventas/cuentas-vacias-viejas/anular`,
      "POST",
      { dias, motivo }
    ),

  descartarCuenta: (id: string) =>
    pedir<{ descartada: true; numero: number }>(`/ventas/cuentas/${id}`, { method: "DELETE" }),

  /**
   * Descarta la cuenta vacía AL SALIR de la pantalla.
   *
   * ES OTRA FUNCIÓN Y NO LA DE ARRIBA por dos cosas que solo valen al
   * salir:
   *
   *  · `keepalive` — un `fetch` normal se cancela cuando el documento se
   *    descarga, así que al cerrar la pestaña la cuenta quedaba igual.
   *  · **el error se traga** — nadie va a ver un aviso en una pantalla que
   *    se está yendo, y si el descarte falla porque entró un cargo, eso es
   *    justamente lo correcto: la cuenta ya no está vacía.
   */
  descartarCuentaAlSalir: async (id: string) => {
    try {
      // `keepalive` VIAJA POR `apiFetch`, que pasa las opciones a `fetch`:
      // reimplementar el fetch acá habría dejado una segunda forma de
      // llamar a la API, sin el token ni el manejo de errores comunes.
      await pedir(`/ventas/cuentas/${id}`, { method: "DELETE", keepalive: true });
    } catch {
      // ver arriba
    }
  },

  cuenta: (id: string) =>
    pedir<{ cuenta: CuentaListada; cargos: Cargo[]; totales: TotalesCuenta }>(
      `/ventas/cuentas/${id}`
    ),
  abrirCuenta: (d: { propietarioId?: string; sesionId?: string }) =>
    json<{ id: string; numero: number }>("/ventas/cuentas", "POST", d),
  agregarCargo: (cuentaId: string, d: Record<string, unknown>) =>
    json<{ id: string; descripcion: string; total: number; totales: TotalesCuenta }>(
      `/ventas/cuentas/${cuentaId}/cargos`,
      "POST",
      d
    ),
  /**
   * Editar una línea ya cargada (ajustes del 2026-11-30, §6).
   *
   * El permiso de precio lo resuelve el BACKEND: la pantalla esconde el
   * campo cuando no lo tiene, pero esconder no es prohibir.
   */
  /**
   * QUÉ PASARÍA SI SE GUARDARA ESTA LÍNEA, sin guardarla.
   *
   * La pantalla la llama mientras se escribe. El precio de referencia es
   * el del CATÁLOGO y lo sabe el servidor: el modal no lo tiene, y
   * calcularlo contra el precio de la línea fue el defecto del 24/12.
   */
  vistaPreviaCargo: (
    cuentaId: string,
    cargoId: string,
    d: {
      cantidad?: number;
      precioUnitario?: number;
      descuento?: number;
      motivoDescuentoId?: string | null;
    }
  ) =>
    json<VistaPreviaDeLinea>(
      `/ventas/cuentas/${cuentaId}/cargos/${cargoId}/vista-previa`,
      "POST",
      d
    ),

  editarCargo: (
    cuentaId: string,
    cargoId: string,
    d: {
      cantidad?: number;
      precioUnitario?: number;
      descuento?: number;
      motivoDescuentoId?: string | null;
      descripcion?: string;
    }
  ) =>
    json<{
      cargoId: string;
      reemplazada: boolean;
      aviso?: string;
      totales: TotalesCuenta;
    }>(`/ventas/cuentas/${cuentaId}/cargos/${cargoId}`, "PATCH", d),

  /** Quitarla. No borra: anula y devuelve el producto a su lote. */
  quitarCargo: (cuentaId: string, cargoId: string, motivo?: string) =>
    json<{ cargoAnulado: string; totales: TotalesCuenta }>(
      `/ventas/cuentas/${cuentaId}/cargos/${cargoId}` +
        (motivo ? `?motivo=${encodeURIComponent(motivo)}` : ""),
      "DELETE",
      {}
    ),

  /**
   * CÓMO SE VA A DOCUMENTAR LA VENTA (18/12): comprobante electrónico o
   * documento interno. La caja lo pregunta antes de dibujar el
   * formulario de cobro.
   */
  comoSeDocumenta: () =>
    pedir<{
      documento: "electronico" | "interno";
      porque: string | null;
      pideDatosFiscales: boolean;
    }>("/ventas/como-se-documenta"),

  /**
   * CUÁNTO HAY QUE COBRAR CON ESTE REPARTO DE MEDIOS.
   *
   * El total a cobrar depende de cómo se paga: con tarjeta, el IVA del
   * 4 % de los servicios de salud no se le cobra al cliente (Ley 9635
   * art. 11). Sin esta consulta habría que apretar «Cobrar» para
   * enterarse de cuánto se cobra.
   */
  vistaPreviaCobro: (cuentaId: string, medios: Array<{ medio: string; montoCrc: number }>) =>
    json<{
      saldo: number;
      impuestoDeSalud: number;
      ivaDevuelto: number;
      motivo: string;
      aCobrar: number;
    }>(`/ventas/cuentas/${cuentaId}/cobrar/vista-previa`, "POST", { medios }),

  cobrar: (cuentaId: string, d: Record<string, unknown>) =>
    json<{
      cobroId: string;
      total: number;
      recibidoCrc: number;
      vueltoCrc: number;
      ivaDevuelto: number;
      motivoDevolucion?: string;
      comprobanteId?: string;
      consecutivo?: string;
      estadoComprobante?: string;
    }>(`/ventas/cuentas/${cuentaId}/cobrar`, "POST", d),

  tiquete: (cobroId: string) =>
    pedir<{
      cobro: Record<string, string | number | null>;
      medios: Array<Record<string, string | null>>;
      /**
       * Las líneas de la venta. Traen `id` y `salio_del_inventario`
       * porque la devolución se pide sobre UNA línea y solo se puede
       * devolver lo que salió del inventario.
       */
      lineas: Array<{
        id: string;
        descripcion: string;
        cantidad: string;
        precio_unitario: string;
        descuento: string | null;
        salio_del_inventario: boolean;
      }>;
      /**
       * El IVA abierto POR TARIFA, para imprimir subtotal e impuesto de
       * cada una antes del total. Sale de la cuenta y no del comprobante:
       * una clínica que no factura también tiene que ver su desglose.
       */
      desgloseIva?: Array<{
        codigo: string;
        tarifa: number;
        base: number;
        impuesto: number;
      }>;
    }>(`/ventas/cobros/${cobroId}/tiquete`),

  /**
   * El cliente DE LA CUENTA (no el receptor del comprobante).
   *
   * Se guarda en el backend y no solo en la pantalla: al recargar o
   * reabrir la cuenta tiene que seguir asociado, con sus paquetes, su
   * saldo a favor y su crédito.
   */
  asignarClienteDeCuenta: (cuentaId: string, propietarioId: string | null) =>
    json<{ propietarioId: string | null; clienteNombre: string | null }>(
      `/ventas/cuentas/${cuentaId}/cliente`,
      "PATCH",
      { propietarioId }
    ),

  cuentaCorriente: (propietarioId: string) =>
    pedir<{
      facturas: Array<Record<string, string | number | null>>;
      abonos: Array<Record<string, string | null>>;
      anticipos: Array<Record<string, string | null>>;
      credito: { habilitado: boolean; limite: number; plazoDias: number; usado: number; disponible: number };
      saldoAFavor: number;
    }>(`/ventas/clientes/${propietarioId}/cuenta-corriente`),
  /**
   * LAS CINCO VALIDACIONES DEL CRÉDITO, antes de cobrar.
   *
   * Contesta el MISMO veredicto —y el mismo texto— con el que
   * `cobrar()` va a rechazar la venta: adentro llama a la función que
   * usa el cobro. No hay una validación de pantalla y otra de backend.
   */
  revisarCredito: (d: {
    deudorId: string | null;
    deudorTipo?: "cliente" | "perfil";
    condicionVenta: string;
    medios: Array<{ medio: string; monto: number; moneda?: string }>;
  }) =>
    json<{
      ok: boolean;
      problema?: string;
      motivo?: string;
      montoACredito: number;
      estado: { habilitado: boolean; limite: number; usado: number; disponible: number } | null;
    }>("/ventas/credito/revisar", "POST", d),
  guardarCredito: (propietarioId: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/ventas/clientes/${propietarioId}/credito`, "PUT", d),
  abonar: (d: Record<string, unknown>) =>
    json<{ abonoId: string; repConsecutivo?: string; repEstado?: string; aplicado: number }>(
      "/ventas/abonos",
      "POST",
      d
    ),
  anticipo: (d: Record<string, unknown>) => json<{ id: string }>("/ventas/anticipos", "POST", d),

  encargos: () => pedir<{ encargos: Encargo[] }>("/ventas/encargos"),
  crearEncargo: (d: Record<string, unknown>) =>
    json<{ id: string; anticipoId?: string }>("/ventas/encargos", "POST", d),
  /**
   * Cada transición lleva sus datos: la orden de compra al pedir, el
   * lote al recibir, la cuenta al entregar. Por eso el cuerpo es
   * abierto y no tres parámetros fijos.
   */
  estadoEncargo: (id: string, estado: string, datos: Record<string, unknown> = {}) =>
    json<{
      ok?: true;
      ordenCompraId?: string | null;
      numeroOrden?: number;
      loteId?: string;
      reservado?: number;
      cargoId?: string;
      anticipoDisponible?: number;
      saldoAFavorDelCliente?: number;
    }>(`/ventas/encargos/${id}/estado`, "POST", { estado, ...datos }),

  /**
   * EL CATÁLOGO VENDIBLE, BUSCADO EN EL SERVIDOR.
   *
   * Productos, servicios y paquetes en una consulta. Reemplaza el
   * «traer 100 y filtrar en memoria» que dejaba 1 309 de los 1 409
   * productos de Medicavet fuera del alcance de la caja.
   */
  buscarCatalogo: (q: string, bodegaId?: string | null) =>
    pedir<{
      hallazgos: HallazgoDelCatalogo[];
      hay: number;
      mostrados: number;
    }>(
      `/ventas/catalogo?q=${encodeURIComponent(q)}${
        bodegaId ? `&bodega=${encodeURIComponent(bodegaId)}` : ""
      }`
    ),

  aprobaciones: () => pedir<{ aprobaciones: Aprobacion[] }>("/ventas/aprobaciones"),
  solicitarAprobacion: (d: Record<string, unknown>) =>
    json<{ id: string }>("/ventas/aprobaciones", "POST", d),
  resolverAprobacion: (id: string, aprobar: boolean, nota?: string) =>
    json<{ aplicada: boolean; detalle?: Record<string, unknown> }>(
      `/ventas/aprobaciones/${id}/resolver`,
      "POST",
      { aprobar, nota }
    ),

  provisionales: () => pedir<{ provisionales: Provisional[] }>("/ventas/provisionales"),
  emitirTalonario: (cantidad: number, cajaId?: string) =>
    json<{ desde: number; hasta: number; numeros: number[] }>(
      "/ventas/provisionales/talonario",
      "POST",
      { cantidad, cajaId }
    ),
  regularizar: (d: Record<string, unknown>) =>
    json<{ comprobanteId: string; consecutivo: string; estado: string }>(
      "/ventas/provisionales/regularizar",
      "POST",
      d
    ),

  parametros: () =>
    pedir<{
      parametros: {
        umbral_diferencia_arqueo: string;
        descuento_maximo_pct: string;
        lista_precio_id?: string | null;
        /** Si el cierre abre contando por denominación (prompt 08b, A2). */
        arqueo_por_denominacion?: boolean;
    /** La clinica cobra en otro sistema: mientras sea true, «cargos fugados» no acusa nada. */
    cobra_fuera_de_vetline?: boolean;
      };
    }>("/ventas/parametros"),
  guardarParametros: (d: Record<string, unknown>) =>
    json<{ ok: true }>("/ventas/parametros", "PUT", d),

  /**
   * La exportación del reporte sale del BACKEND con el mismo cálculo que
   * la pantalla, y se trae como blob autenticado: un <a href> no puede
   * mandar el header Authorization.
   */
  exportarReporte: (cual: string, desde: string, hasta: string, formato: "excel" | "pdf") =>
    apiFetchFile(
      `/ventas/reportes/${cual}/exportar?desde=${desde}&hasta=${hasta}&formato=${formato}`,
      { token: getStoredToken() }
    ),

  /**
   * El comprobante del cierre, en PDF (prompt 08b, A2 y A4).
   *
   * Blob autenticado y no un `<a href>`: la ruta exige el token y un
   * enlace directo no lo manda.
   */
  comprobanteDeCierre: (sesionId: string) =>
    apiFetchFile(`/ventas/sesiones/${sesionId}/cierre.pdf`, { token: getStoredToken() }),

  reporte: (cual: string, desde: string, hasta: string) =>
    pedir<{
      titulo: string;
      // El backend declara las columnas al lado de su consulta, y la
      // exportación usa las mismas: una sola lista para los dos caminos.
      columnas: Array<{
        clave: string;
        titulo: string;
        tipo?: "texto" | "numero" | "dinero" | "fecha";
      }>;
      filas: Array<Record<string, string | number | null>>;
      ignoraPeriodo?: boolean;
    }>(`/ventas/reportes/${cual}?desde=${desde}&hasta=${hasta}`),
};

export function formatearMonto(valor: string | number, moneda = "CRC"): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat("es-CR", { style: "currency", currency: moneda }).format(n);
}

/** Etiquetas de los medios del arqueo, en el orden del cuadro del cliente. */
export const ETIQUETA_MEDIO: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjetas",
  sinpe: "SINPE Móvil",
  otros: "Otros",
  // `anticipo` y `credito` NO son medios de Hacienda: son formas
  // internas de saldar una cuenta, y la tabla las distingue con
  // `es_fiscal`. Aparecen igual en el resumen del dia porque el cajero
  // necesita saber cuanto se cobro contra un anticipo o a credito —no
  // entro plata, pero la cuenta se salda—.
  anticipo: "Contra anticipo",
  credito: "A crédito",
};

/** Qué tiene que declarar el cajero en cada medio, en palabras. */
export const QUE_DECLARAR: Record<string, string> = {
  efectivo: "Lo contado",
  tarjeta: "El total del cierre del datáfono",
  sinpe: "El total confirmado",
  otros: "El total confirmado",
};
