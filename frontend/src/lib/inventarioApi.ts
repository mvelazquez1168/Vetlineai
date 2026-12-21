import { getStoredToken } from "../hooks/useAuth";
import { apiFetch, apiFetchFile } from "./api";

// ---------------------------------------------------------------------
// Cliente de la API del módulo `inventario`.
//
// Mismo criterio que `facturacionCrApi`: acá viven los tipos y las
// llamadas, nada de lógica. La conversión a unidad base, el FEFO y el
// umbral de aprobación son del backend, y la pantalla no los replica —
// si los replicara habría dos reglas para lo mismo.
// ---------------------------------------------------------------------

function pedir<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, token: getStoredToken() });
}

function json<T>(path: string, metodo: string, cuerpo: unknown): Promise<T> {
  return pedir<T>(path, { method: metodo, body: JSON.stringify(cuerpo) });
}

export interface OpcionCodigo {
  codigo: string;
  nombre: string;
}

export interface CatalogosInventario {
  lineasNegocio: OpcionCodigo[];
  especialidades: OpcionCodigo[];
  tiposMovimiento: Array<OpcionCodigo & { direccion: "entrada" | "salida"; origen_tipico: string }>;
  motivos: Array<OpcionCodigo & { exige_detalle: boolean }>;
  unidadesMedida: Array<{ codigo: string; descripcion: string }>;
  tarifasIva: Array<OpcionCodigo & { tarifa: string }>;
}

export interface Bodega {
  id: string;
  codigo: string;
  nombre: string;
  es_default: boolean;
  activo: boolean;
  /** Dónde está físicamente (revisión del 2026-11-30, §4). */
  sede?: string | null;
  responsable_id?: string | null;
  responsable?: string | null;
  /**
   * QUÉ TIENE ADENTRO. Va con la bodega y no en otra llamada: es lo que
   * decide si se puede desactivar, y preguntarlo aparte haría que la
   * pantalla ofrezca desactivar algo que el backend va a rechazar.
   */
  productos?: number;
  unidades?: string;
}

export interface ProductoListado {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  linea_negocio: string;
  unidad_base: string;
  minimo: string;
  punto_reorden: string;
  requiere_receta: boolean;
  es_controlado: boolean;
  requiere_refrigeracion: boolean;
  medicamento_id: string | null;
  existencia: string;
  proximo_vencimiento: string | null;
  /** La existencia en presentacion natural, armada por el backend: "6 cajas y 4 tabletas (124 tabletas)". */
  existencia_presentada: string;
  presentacion_mayor: string | null;
  /**
   * El precio de la presentacion mas chica que se venda, de referencia
   * para poder elegir en el selector. `null` cuando el producto no tiene
   * ninguna presentacion de venta con precio cargado.
   *
   * NO es lo que se va a cobrar: eso sale de `precioVigente` en el
   * backend, que puede reemplazarlo por el de una lista de precios
   * vigente. Mostrarlo en el selector es para distinguir «AMOXICILINA
   * 250» de «AMOXICILINA 500», no para cotizar.
   */
  precio_venta: string | null;
  /** El nombre de esa presentacion: «tableta», «caja», «ml». */
  precio_presentacion: string | null;
}

export interface LineaKardex {
  id: string;
  tipo: string;
  tipo_nombre: string;
  direccion: "entrada" | "salida";
  producto: string;
  producto_id: string;
  unidad_base: string;
  cantidad_base: string;
  costo_unitario: string | null;
  creado_en: string;
  bodega: string;
  lote: string | null;
  presentacion: string | null;
  cantidad_presentacion: string | null;
  motivo: string | null;
  motivo_detalle: string | null;
  persona: string | null;
  paciente: string | null;
  atencion_id: string | null;
  /** Cantidad x costo unitario, calculado en la base (cola C, punto 19). */
  valor: string | null;
  /**
   * El saldo DESPUES de este movimiento. Solo viene con un producto
   * fijado: con todos mezclados sumaria cajas con frascos.
   */
  saldo: string | null;
  /** La otra mitad de un traslado, si lo es. */
  movimiento_par_id: string | null;
  /** La bodega de la otra mitad: «Farmacia -> Quirofano». */
  bodega_par: string | null;
}

/** El saldo inicial y el final de un kardex de UN producto. */
export interface SaldosDelKardex {
  inicial: string;
  final: string;
  entradas: string;
  salidas: string;
  valorEntradas: string;
  valorSalidas: string;
}

export interface Presentacion {
  id: string;
  codigo_interno: string;
  codigo_barras: string | null;
  nombre: string;
  factor: string;
  unidad_medida: string;
  precio_venta: string | null;
  para_compra: boolean;
  para_venta: boolean;
  para_consumo: boolean;
  activo: boolean;
}

export interface Lote {
  id: string;
  numero: string;
  bodega: string;
  bodega_id: string;
  vencimiento: string | null;
  vencimiento_efectivo: string | null;
  fecha_apertura: string | null;
  costo_unitario: string;
  cantidad: string;
}

export interface ExistenciaPresentada {
  bodegaId: string;
  bodegaNombre: string;
  cantidad: number;
  presentacion: { texto: string };
}

export interface DetalleProducto {
  producto: Record<string, unknown> & { id: string; nombre: string; unidad_base: string };
  presentaciones: Presentacion[];
  lotes: Lote[];
  existencias: ExistenciaPresentada[];
}


export interface ConsumoPorOrigen {
  tipo: string;
  tipoNombre: string;
  cantidad: number;
  movimientos: number;
  pacientes: Array<{ pacienteId: string; nombre: string; atencionId: string | null; cantidad: number }>;
}

/** Lo que muestra la tira de indicadores del catálogo. */
export interface ResumenInventario {
  valor_costo: string;
  bajo_minimo: number;
  por_vencer_60: number;
  ajustes_pendientes: number;
}

export interface Alertas {
  bajoMinimo: Array<Record<string, string>>;
  enPuntoReorden: Array<Record<string, string>>;
  porVencer30: Array<Record<string, string>>;
  porVencer60: Array<Record<string, string>>;
  porVencer90: Array<Record<string, string>>;
  envasesAbiertosVencidos: Array<Record<string, string>>;
  lotesVencidosConExistencia: Array<Record<string, string>>;
}

export interface Ajuste {
  id: string;
  tipo: "positivo" | "negativo";
  estado: "pendiente" | "aprobado" | "rechazado" | "aplicado";
  motivo_nombre: string;
  motivo_detalle: string | null;
  valor: string;
  solicitado_en: string;
  solicitado_por_nombre: string | null;
  aprobado_por_nombre: string | null;
  lineas: number;
}

export interface LineaSugerida {
  productoId: string;
  productoNombre: string;
  presentacionId: string;
  presentacionNombre: string;
  factor: number;
  existencia: number;
  cantidadPedida: number;
  costoUnitario: number;
  explicacion: string;
}

export interface OrdenListada {
  id: string;
  numero: number;
  estado: string;
  proveedor: string;
  bodega: string;
  factura_proveedor: string | null;
  creado_en: string;
  lineas: number;
}

export interface LineaOrdenDetalle {
  id: string;
  producto: string;
  producto_id: string;
  presentacion_id: string;
  unidad_base: string;
  presentacion: string;
  factor: string;
  cantidad_pedida: string;
  cantidad_recibida_base: string;
  costo_unitario: string;
  explicacion: string | null;
  /** Lo que el sistema sugería, si la línea nació de una sugerencia y
      después alguien la cambió. Nulo si nadie la tocó. */
  cantidad_sugerida: string | null;
  motivo_ajuste: string | null;
}

export interface Conteo {
  id: string;
  bodega: string;
  tipo: "total" | "ciclico" | "grupo" | "inicial";
  /**
   * Por qué se hizo. Obligatorio en la toma inicial: fija la existencia
   * de partida de una bodega y sus diferencias no son mermas.
   */
  motivo: string | null;
  /** Por qué se agrupó, cuando el conteo es de un grupo. */
  grupo_criterio: string | null;
  grupo_valor: string | null;
  estado: "abierto" | "cerrado" | "cancelado";
  creado_en: string;
  lineas: number;
  contadas: number;
}

export interface Servicio {
  id: string;
  codigo: string;
  nombre: string;
  linea_negocio: string;
  especialidad: string | null;
  precio: string;
  duracion_min: number | null;
  costo_insumos: string;
  /** Los que faltaban en el tipo aunque el backend ya los devolvía (`s.*`). */
  codigo_cabys: string | null;
  codigo_tarifa_iva: string | null;
  descripcion: string | null;
  activo: boolean;
  descuento_maximo_pct: string | null;
  /** Unificación: si este servicio fue absorbido, por cuál. */
  reemplazado_por_id: string | null;
  reemplazado_por: string | null;
  codigo_alias: string[] | null;
  /** Veces que se cobró en los últimos 90 días: ordena el selector. */
  usos?: number;
}

/** Dónde está metido un servicio. Lo trae el detalle, para poder avisar antes de guardar. */
export interface UsoDelServicio {
  paquetesDelCatalogo: number;
  paquetesVendidos: number;
  listasDePrecio: Array<{ listaId: string; lista: string; precio: number }>;
  tiposDeCita: number;
  reglasDeComision: number;
  cargosHistoricos: number;
  insumos: number;
}

export interface CambioDePrecio {
  fecha: string;
  anterior: number | null;
  nuevo: number | null;
  quien: string | null;
}

export type TipoClinicoProducto = "vacuna" | "antiparasitario" | "medicamento" | "insumo" | "otro";

export interface ProductoSinClasificar {
  id: string;
  codigo: string | null;
  nombre: string;
  categoria: string | null;
  familia: string | null;
  principioActivo: string | null;
  sugerencia: { tipo: TipoClinicoProducto; porque: string } | null;
}

/** Lo que el panel de impacto muestra antes de registrar un movimiento. */
export interface ImpactoMovimiento {
  movimiento: string;
  direccion: "entrada" | "salida" | "traslado";
  productoNombre: string;
  unidadBase: string;
  bodegas: Array<{
    id: string;
    nombre: string;
    antes: number;
    despues: number;
    papel: "origen" | "destino" | "unica";
  }>;
  lotes: Array<{
    numero: string;
    vencimiento: string | null;
    cantidad: number;
    costoUnitario: number;
  }>;
  faltante: number;
  dejaNegativo: boolean;
  permiteStockNegativo: boolean;
  valor: number;
  umbral: number | null;
  requiereAprobacion: boolean;
}

/** Cuanto tiene que haber de un producto EN UNA BODEGA (punto 20). */
export interface MinimoDeBodega {
  productoId: string;
  producto: string;
  bodegaId: string;
  bodega: string;
  unidadBase: string;
  minimo: string;
  existencia: string;
}

/** Que se puede reponer moviendo, sin comprar. */
export interface SugerenciaDeTraslado {
  productoId: string;
  producto: string;
  unidadBase: string;
  destinoId: string;
  destino: string;
  existenciaDestino: string;
  minimoDestino: string;
  falta: string;
  origenId: string;
  origen: string;
  existenciaOrigen: string;
  minimoOrigen: string;
  sugerido: string;
  /** Si moviendo todo lo que el origen puede dar igual no alcanza. */
  alcanzaSolo: boolean;
}

export const inventarioApi = {
  catalogos: () => pedir<CatalogosInventario>("/inventario/catalogos"),

  // --- CLASIFICACIÓN CLÍNICA (defecto del 2026-11-27, punto 3) -------
  cuantosSinClasificar: () =>
    pedir<{ cuantos: number }>("/inventario/sin-clasificar/cuantos"),

  sinClasificar: (f: { categoria?: string; familia?: string; q?: string; limite?: number } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") q.set(k, String(v));
    return pedir<{
      productos: ProductoSinClasificar[];
      total: number;
      categorias: Array<{ categoria: string; cantidad: number }>;
      tipos: Array<{ valor: TipoClinicoProducto; etiqueta: string }>;
    }>(`/inventario/sin-clasificar?${q.toString()}`);
  },

  /** Uno o muchos, por el mismo camino. */
  clasificar: (productoIds: string[], tipo: TipoClinicoProducto) =>
    json<{ cambiados: number; quedan: number }>("/inventario/clasificar", "POST", {
      productoIds,
      tipo,
    }),
  bodegas: () => pedir<{ bodegas: Bodega[] }>("/inventario/bodegas"),

  /**
   * Cuánto hay de cada producto, lote a lote.
   *
   * El filtro de bodega va al SERVIDOR y no a la pantalla: cambia la
   * cantidad de cada lote, no solo qué filas se muestran.
   */
  existenciasPorProducto: (f: {
    q?: string;
    bodega?: string;
    soloConExistencia?: boolean;
  }) => {
    const p = new URLSearchParams();
    if (f.q) p.set("q", f.q);
    if (f.bodega) p.set("bodega", f.bodega);
    if (f.soloConExistencia) p.set("soloConExistencia", "true");
    return pedir<{
      productos: Array<{
        id: string;
        codigo: string;
        nombre: string;
        categoria: string | null;
        unidad_base: string;
        minimo: string | null;
        requiere_refrigeracion: boolean;
        es_controlado: boolean;
        existencia: string;
        lotes: Array<{
          id: string;
          codigo: string | null;
          cantidad: string;
          vencimiento: string | null;
          bodega: string | null;
        }>;
      }>;
      total: number;
      unidades: number;
    }>(`/inventario/existencias-por-producto?${p.toString()}`);
  },
  crearBodega: (d: {
    codigo: string;
    nombre: string;
    sede?: string;
    responsableId?: string;
    esDefault?: boolean;
  }) => json<{ id: string }>("/inventario/bodegas", "POST", d),

  /**
   * Corregir una bodega. Los campos que no vienen no se tocan.
   *
   * `activo: false` y `esDefault` pueden ser rechazados con un 409 que
   * trae el motivo escrito —existencia pendiente, o es la principal—:
   * la pantalla lo muestra tal cual.
   */
  actualizarBodega: (
    id: string,
    d: {
      nombre?: string;
      sede?: string;
      responsableId?: string;
      esDefault?: boolean;
      activo?: boolean;
    }
  ) => json<{ ok: true }>(`/inventario/bodegas/${id}`, "PATCH", d),

  productos: (f: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") q.set(k, String(v));
    return pedir<{ productos: ProductoListado[]; total: number }>(
      `/inventario/productos?${q.toString()}`
    );
  },
  producto: (id: string) => pedir<DetalleProducto>(`/inventario/productos/${id}`),
  crearProducto: (d: Record<string, unknown>) =>
    json<{ id: string }>("/inventario/productos", "POST", d),
  actualizarProducto: (id: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/inventario/productos/${id}`, "PUT", d),
  crearPresentacion: (productoId: string, d: Record<string, unknown>) =>
    json<{ id: string }>(`/inventario/productos/${productoId}/presentaciones`, "POST", d),
  borrarPresentacion: (id: string) =>
    pedir<{ ok: true }>(`/inventario/presentaciones/${id}`, { method: "DELETE" }),

  kardex: (id: string, f: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
    return pedir<{ movimientos: LineaKardex[] }>(
      `/inventario/productos/${id}/kardex?${q.toString()}`
    );
  },
  consumo: (id: string, desde: string, hasta: string) =>
    pedir<{ origenes: ConsumoPorOrigen[] }>(
      `/inventario/productos/${id}/consumo?desde=${desde}&hasta=${hasta}`
    ),

  movimiento: (d: Record<string, unknown>) =>
    json<{ movimientos: unknown[] }>("/inventario/movimientos", "POST", d),
  traslado: (d: Record<string, unknown>) => json<unknown>("/inventario/traslados", "POST", d),

  /**
   * QUÉ VA A PASAR, antes de registrar nada (punto 10).
   *
   * La pantalla NO lo calcula: el FEFO, el valor y el umbral salen de las
   * mismas funciones que deciden al registrar. Una cuenta propia en el
   * navegador avisaría distinto de lo que el servidor hace.
   */
  impacto: (f: {
    movimiento: string;
    productoId: string;
    bodegaId: string;
    bodegaDestinoId?: string;
    cantidadBase: string;
  }) => pedir<ImpactoMovimiento>(`/inventario/impacto?${new URLSearchParams(f).toString()}`),

  alertas: () => pedir<Alertas>("/inventario/alertas"),

  // EL MINIMO POR BODEGA Y «REPONER DESDE» (cola C, punto 20). Distinto
  // de `inv_productos.minimo`, que es el total y decide una compra:
  // este decide un TRASLADO.
  minimosBodega: (f: { bodega?: string; producto?: string } = {}) =>
    pedir<{ minimos: MinimoDeBodega[] }>(
      `/inventario/minimos-bodega?${new URLSearchParams(
        Object.entries(f).filter(([, v]) => v) as [string, string][]
      ).toString()}`
    ),
  fijarMinimoBodega: (d: { productoId: string; bodegaId: string; minimo: number | null }) =>
    json<{ guardado: true }>("/inventario/minimos-bodega", "PUT", d),
  sugerenciasTraslado: () =>
    pedir<{ sugerencias: SugerenciaDeTraslado[] }>("/inventario/sugerencias-traslado"),

  /** Los cuatro indicadores del catálogo, en una sola consulta. */
  resumen: () => pedir<ResumenInventario>("/inventario/resumen"),

  ajustes: (estado?: string) =>
    pedir<{ ajustes: Ajuste[]; pendientes: number }>(
      `/inventario/ajustes${estado ? `?estado=${estado}` : ""}`
    ),
  solicitarAjuste: (d: Record<string, unknown>) =>
    json<{ id: string; estado: string; requiereAprobacion: boolean; valor: string; umbral: string }>(
      "/inventario/ajustes",
      "POST",
      d
    ),
  aprobarAjuste: (id: string) => json<{ ok: true }>(`/inventario/ajustes/${id}/aprobar`, "POST", {}),
  rechazarAjuste: (id: string) =>
    json<{ ok: true }>(`/inventario/ajustes/${id}/rechazar`, "POST", {}),

  servicios: (estado: "activos" | "inactivos" | "todos" = "activos") =>
    pedir<{ servicios: Servicio[] }>(`/inventario/servicios?estado=${estado}`),

  /**
   * EDITAR UN SERVICIO (ajustes del 2026-12-01).
   *
   * Hasta este cambio el catálogo era de solo escritura: se creaba y no
   * se podía tocar, y para corregir un error de tipeo había que crear
   * otro servicio. De ahí salieron los dos «Consulta general».
   */
  editarServicio: (
    id: string,
    d: Record<string, unknown> & { ajustarListasPct?: boolean }
  ) => json<{ id: string; codigoAnterior: string | null }>(`/inventario/servicios/${id}`, "PATCH", d),

  serviciosDuplicados: () =>
    pedir<{
      pares: Array<{
        motivo: "nombre" | "parecido";
        explicacion: string;
        servicios: Array<{
          id: string;
          codigo: string;
          nombre: string;
          precio: number;
          activo: boolean;
          cargos: number;
        }>;
      }>;
    }>("/inventario/servicios-duplicados"),

  /** «No son duplicados»: el grupo deja de sugerirse en esta clínica. */
  descartarDuplicado: (ids: string[], motivo?: string) =>
    json<{ parejasDescartadas: number }>(
      "/inventario/servicios-duplicados/descartar",
      "POST",
      { ids, motivo }
    ),

  unificarServicios: (d: { sobrevivienteId: string; absorbidoId: string; motivo?: string }) =>
    json<{ movido: Record<string, number> }>("/inventario/servicios/unificar", "POST", d),
  servicio: (id: string) =>
    pedir<{
      servicio: Servicio;
      insumos: Array<Record<string, string>>;
      uso: UsoDelServicio;
      historialPrecios: CambioDePrecio[];
    }>(`/inventario/servicios/${id}`),
  crearServicio: (d: Record<string, unknown>) =>
    json<{ id: string }>("/inventario/servicios", "POST", d),
  agregarInsumo: (servicioId: string, d: { presentacionId: string; cantidad: number }) =>
    json<{ id: string }>(`/inventario/servicios/${servicioId}/insumos`, "POST", d),
  quitarInsumo: (servicioId: string, id: string) =>
    pedir<void>(`/inventario/servicios/${servicioId}/insumos/${id}`, { method: "DELETE" }),

  proveedores: () =>
    pedir<{ proveedores: Array<Record<string, string>> }>("/inventario/proveedores"),
  crearProveedor: (d: Record<string, unknown>) =>
    json<{ id: string }>("/inventario/proveedores", "POST", d),
  vincularProducto: (proveedorId: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/inventario/proveedores/${proveedorId}/productos`, "POST", d),
  ordenSugerida: (proveedorId: string) =>
    pedir<{ lineas: LineaSugerida[] }>(`/inventario/proveedores/${proveedorId}/orden-sugerida`),

  ordenes: (estado?: string) =>
    pedir<{ ordenes: OrdenListada[] }>(`/inventario/ordenes${estado ? `?estado=${estado}` : ""}`),
  orden: (id: string) =>
    pedir<{ orden: OrdenListada; lineas: LineaOrdenDetalle[] }>(`/inventario/ordenes/${id}`),
  crearOrden: (d: Record<string, unknown>) =>
    json<{ id: string; numero: number }>("/inventario/ordenes", "POST", d),
  cambiarEstadoOrden: (id: string, estado: string) =>
    json<{ ok: true }>(`/inventario/ordenes/${id}/estado`, "POST", { estado }),
  // --- La orden la arma y la edita la clínica (punto 26, sección 5) ---
  editarLineasDeOrden: (
    id: string,
    d: { lineas: Array<Record<string, unknown>>; motivo?: string | null }
  ) => json<{ lineas: number; volvioAAprobacion: boolean }>(
    `/inventario/ordenes/${id}/lineas`,
    "PUT",
    d
  ),
  moverLineaDeProveedor: (lineaId: string, proveedorId: string) =>
    json<{ ordenDestinoId: string; numeroDestino: number; creada: boolean }>(
      `/inventario/ordenes/lineas/${lineaId}/proveedor`,
      "POST",
      { proveedorId }
    ),
  cancelarOrden: (id: string, motivo: string) =>
    json<{ ok: true }>(`/inventario/ordenes/${id}/cancelar`, "POST", { motivo }),
  duplicarOrden: (id: string) =>
    json<{ id: string; numero: number; lineas: number }>(
      `/inventario/ordenes/${id}/duplicar`,
      "POST",
      {}
    ),
  historialDeOrden: (id: string) =>
    pedir<{
      historial: Array<{
        accion: string;
        motivo: string | null;
        persona: string | null;
        cuando: string;
      }>;
    }>(`/inventario/ordenes/${id}/historial`),

  /** Buscar un producto para comprarlo: presentación de compra y último costo. */
  productosParaComprar: (q: string) =>
    pedir<{
      productos: Array<{
        productoId: string;
        presentacionId: string;
        nombre: string;
        presentacion: string;
        ultimoCosto: number | null;
      }>;
    }>(`/inventario/productos-para-comprar?q=${encodeURIComponent(q)}`),

  /** La compra de urgencia: sin orden previa y sin comprobante electrónico. */
  compraDirecta: (d: Record<string, unknown>) =>
    json<{ compraId: string; numero: number; movimientos: number; cuentaPorPagarId: string | null }>(
      "/inventario/compras-directas",
      "POST",
      d
    ),

  recibirOrden: (id: string, d: Record<string, unknown>) =>
    json<{ estado: string; diferencias: Array<Record<string, number | string>> }>(
      `/inventario/ordenes/${id}/recibir`,
      "POST",
      d
    ),

  conteos: () => pedir<{ conteos: Conteo[] }>("/inventario/conteos"),
  /**
   * LOS GRUPOS QUE SE PUEDEN CONTAR, con cuántos productos tiene cada
   * uno. Es lo que llena la lista de «Contar un grupo»: antes la
   * categoría se escribía a mano y había que saber cómo estaba tecleada.
   */
  gruposParaContar: (bodegaId?: string) =>
    pedir<{
      grupos: Array<{
        criterio: "linea_negocio" | "categoria" | "controlados";
        valor: string;
        etiqueta: string;
        productos: number;
      }>;
    }>(`/inventario/conteos/grupos${bodegaId ? `?bodega=${bodegaId}` : ""}`),

  /**
   * El conteo con sus líneas FILTRADAS, su avance y el conteo a ciegas
   * ya resuelto por el servidor. Con 1 409 productos, sin filtros la
   * pantalla no se puede recorrer.
   */
  conteo: (id: string, filtros: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtros)) if (v) q.set(k, v);
    const s = q.toString();
    return pedir<{
      conteo: Conteo;
      lineas: Array<Record<string, string | null>>;
      presentaciones: Array<{
        id: string;
        producto_id: string;
        nombre: string;
        factor: string;
      }>;
      avance: { contadas: number; total: number; conDiferencia: number; mias: number };
      /** `true` cuando la clínica cuenta a ciegas: el sistema viene nulo. */
      aCiegas: boolean;
      mostradas: number;
      encontradas: number;
      tope: number;
    }>(`/inventario/conteos/${id}${s ? `?${s}` : ""}`);
  },
  abrirConteo: (d: Record<string, unknown>) =>
    json<{ id: string; lineas: number }>("/inventario/conteos", "POST", d),
  anotarConteo: (conteoId: string, lineaId: string, d: Record<string, unknown>) =>
    json<{ cantidadBase: number }>(
      `/inventario/conteos/${conteoId}/lineas/${lineaId}`,
      "PUT",
      d
    ),
  /**
   * La planilla del conteo, para llenarla a mano.
   *
   * Devuelve la RUTA y no el archivo: la descarga la hace el navegador
   * con su propia barra de progreso, que es lo que una planilla de mil
   * líneas necesita.
   */
  rutaDeLaPlanilla: (conteoId: string, filtros: Record<string, string | undefined> = {}) => {
    // LA PLANILLA RESPETA LOS FILTROS: quien eligió «solo farmacia, lo que
    // falta» y descarga espera esa planilla, no las 1 409 filas. Si la
    // descarga los ignorara, habría que filtrar de nuevo en Excel.
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtros)) if (v) q.set(k, v);
    const s = q.toString();
    return `/api/inventario/conteos/${conteoId}/planilla.xlsx${s ? `?${s}` : ""}`;
  },

  /** La planilla llena. Devuelve qué se anotó y qué no se pudo leer. */
  cargarPlanilla: async (conteoId: string, archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append("planilla", archivo);
    const r = await fetch(`/api/inventario/conteos/${conteoId}/planilla`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getStoredToken() ?? ""}` },
      body: cuerpo,
    });
    const datos = await r.json();
    if (!r.ok) throw new Error(datos?.error ?? "No se pudo cargar la planilla.");
    return datos as {
      anotadas: number;
      vacias: number;
      rechazadas: Array<{ fila: number; motivo: string; valor?: string }>;
    };
  },

  cerrarConteo: (id: string) =>
    json<{ diferencias: unknown[]; sinContar: number }>(
      `/inventario/conteos/${id}/cerrar`,
      "POST",
      {}
    ),

  parametros: () =>
    pedir<{ parametros: { umbral_aprobacion_ajuste: string; dias_stock_seguridad: number } }>(
      "/inventario/parametros"
    ),
  guardarParametros: (d: Record<string, unknown>) =>
    json<{ ok: true }>("/inventario/parametros", "PUT", d),

  /** Los lotes que se movieron, para el filtro de lote. */
  kardexLotes: (producto?: string) =>
    pedir<{ lotes: Array<{ id: string; numero: string; producto: string }> }>(
      `/inventario/kardex/lotes${producto ? `?producto=${producto}` : ""}`
    ),
  /** El kardex general: el producto es un filtro mas, no un requisito. */
  kardexGeneral: (f: Record<string, string>) =>
    pedir<{
      movimientos: LineaKardex[];
      /** El inicial y el final, o null sin un producto fijado. */
      saldos: SaldosDelKardex | null;
      tope: number;
      topeAlcanzado: boolean;
    }>(`/inventario/kardex?${new URLSearchParams(f).toString()}`),
  kardexPersonas: () =>
    pedir<{ personas: Array<{ id: string; nombre: string }> }>("/inventario/kardex/personas"),
  /**
   * La exportacion sale del BACKEND con los filtros aplicados, y se
   * trae como blob autenticado: un <a href> no puede mandar el header
   * Authorization, y un CSV armado en el navegador exportaria solo lo
   * que la pantalla tiene cargado.
   */
  exportarKardex: (formato: "excel" | "pdf", f: Record<string, string>) =>
    apiFetchFile(
      `/inventario/kardex/exportar?${new URLSearchParams({ ...f, formato }).toString()}`,
      { token: getStoredToken() }
    ),

  listasPrecio: () => pedir<{ listas: ListaPrecio[] }>("/inventario/listas-precio"),
  crearListaPrecio: (d: Record<string, unknown>) =>
    json<{ id: string }>("/inventario/listas-precio", "POST", d),
  editarListaPrecio: (id: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/inventario/listas-precio/${id}`, "PUT", d),
  itemsListaPrecio: (id: string) =>
    pedir<{ items: ItemListaPrecio[] }>(`/inventario/listas-precio/${id}/items`),
  fijarItemListaPrecio: (id: string, d: Record<string, unknown>) =>
    json<{ ok: true }>(`/inventario/listas-precio/${id}/items`, "PUT", d),
  vistaPreviaPrecios: (d: Record<string, unknown>) =>
    json<{
      filas: FilaPrecioMasivo[];
      /** Lo que SE VA A APLICAR: no cuenta las bloqueadas por margen. */
      cuantos: number;
      sinPrecio: number;
      /** Cuantas quedan afuera por la proteccion de margen. */
      bloqueadas: number;
      /** Cuantas no se pudieron comprobar: sin costo conocido. */
      sinCosto: number;
    }>(
      "/inventario/precios/vista-previa",
      "POST",
      d
    ),
  aplicarPrecios: (d: Record<string, unknown>) =>
    json<{ aplicadas: number; filas: FilaPrecioMasivo[] }>(
      "/inventario/precios/aplicar",
      "POST",
      d
    ),
};

export interface ListaPrecio {
  id: string;
  codigo: string;
  nombre: string;
  vigenteDesde: string | null;
  vigenteHasta: string | null;
  activo: boolean;
  items: number;
  vigenteHoy: boolean;
}

export interface ItemListaPrecio {
  id: string | null;
  presentacionId: string | null;
  servicioId: string | null;
  etiqueta: string;
  lineaNegocio: string | null;
  precioBase: number;
  precioLista: number | null;
}

export interface FilaPrecioMasivo {
  presentacionId: string | null;
  servicioId: string | null;
  etiqueta: string;
  actual: number;
  nuevo: number;
  /** El costo con el que se midio el margen, o null si no se conoce. */
  costo?: number | null;
  /** El margen que deja el precio nuevo, en porcentaje sobre el costo. */
  margen?: number | null;
  /** Por que esta fila NO se va a aplicar. null cuando se aplica. */
  bloqueada?: string | null;
}

/** Montos en colones, con el mismo formato que usa el facturador. */
export function formatearMonto(valor: string | number, moneda = "CRC"): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat("es-CR", { style: "currency", currency: moneda }).format(n);
}

/** Cantidades: sin decimales cuando es entero. */
export function formatearCantidad(valor: string | number): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}
