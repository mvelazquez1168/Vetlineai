import { PoolClient } from "pg";
import { validarDescuento } from "./descuentos";
import { registrarMovimiento } from "../inventario/movimientos";
import { precioVigente } from "../inventario/precios";
import { comoSeDocumentaLaVenta } from "../facturacion/bloqueoEmision";
import { devolverCargo } from "./aprobaciones";

// ---------------------------------------------------------------------
// CUENTAS Y CARGOS.
//
// `agregarCargo` es **el punto único de entrada de cargos**, con la
// referencia a su origen. Hoy lo usan la venta de mostrador y el cargo
// manual; mañana la atención (prompt 07) lo va a usar igual, sin tocar
// nada de caja. Por eso el origen es un campo y no tres funciones
// parecidas.
//
// EL CARGO DESCUENTA INVENTARIO EN EL MOMENTO, no al cobrar. Es lo
// correcto: el producto sale del estante cuando se lo lleva el cliente,
// y una cuenta de hospitalización que acumula cargos tres días no puede
// tener el stock "reservado en el aire" todo ese tiempo. El movimiento
// queda ligado al cargo (`movimiento_id`) para que una devolución sepa
// qué revertir.
//
// EL TOTAL DE LA CUENTA no se guarda: se calcula de sus cargos. Un
// total guardado sería el mismo dato en dos lugares, y el día que
// divergieran ganaría el equivocado.
// ---------------------------------------------------------------------

export interface SolicitudCargo {
  cuentaId: string;
  origen: "mostrador" | "manual" | "atencion" | "encargo" | "presupuesto";
  origenId?: string;
  presentacionId?: string;
  servicioId?: string;
  descripcion?: string;
  pacienteId?: string;
  cantidad: number;
  precioUnitario?: number;
  descuento?: number;
  descuentoCodigo?: string;
  descuentoNaturaleza?: string;
  descuentoAutorizadoPor?: string;
  /** El motivo del catálogo (prompt 08b, A3). De ahí sale el código. */
  motivoDescuentoId?: string | null;
  /**
   * EL DESCUENTO YA SE AUTORIZÓ EN OTRO DOCUMENTO (prompt 08b, A1).
   *
   * Lo usa la conversión de un presupuesto aceptado: el tope y la
   * autorización se controlaron al COTIZAR, que es cuando se decidió
   * cobrar menos. Volver a controlarlo acá pediría la autorización dos
   * veces por lo mismo, y además chocaría con «nadie autoriza su propio
   * descuento» cuando convierte la misma persona que cotizó.
   *
   * NO ES UNA PUERTA DE ESCAPE: el código del descuento sigue siendo
   * obligatorio, y el documento que lo respalda queda en `origen` y
   * `origen_id` del cargo.
   */
  descuentoYaAprobado?: boolean;
  /**
   * QUIÉN REALIZÓ el servicio o la venta (prompt 08b, A5).
   *
   * Distinto de `personaId`, que es quien lo registra. En una misma
   * cuenta pueden intervenir el médico, el groomer y el anestesista, y
   * el honorario del prompt 11 se liquida sobre esto.
   */
  realizadoPor?: string | null;
  /** Qué médico o funcionario derivó el caso. Opcional. */
  referidoPor?: string | null;
  personaId?: string;
  /** De dónde sale el stock. Por defecto, la bodega de la caja. */
  bodegaId?: string;
  /** Para un cargo que NO debe descontar inventario (un servicio). */
  sinDescargo?: boolean;
  /**
   * La atención que originó el cargo (prompt 07, bloque B).
   *
   * Cambia el TIPO del movimiento de inventario: lo que sale en una
   * consulta es un movimiento de tipo `atencion` con su atención y su
   * paciente, no una `venta` de mostrador. El kardex de ese lote tiene
   * que poder decir en qué visita y a qué paciente se aplicó.
   */
  atencionId?: string;
  /**
   * Para forzar un lote en la salida, en vez de FEFO: una vacuna se
   * registra con el lote que el médico tiene en la mano.
   */
  loteId?: string;
  /**
   * La lista de precio que rige esta venta (nocturno, convenio…). Si no
   * viene, se usa la preseleccionada de la caja, y si tampoco hay, el
   * precio base del catálogo. Un `precioUnitario` explícito gana sobre
   * las dos cosas: es el precio que una persona decidió a mano.
   */
  listaPrecioId?: string | null;
  /** Para un cargo manual: lo fiscal, que el catálogo no puede aportar. */
  codigoCabys?: string;
  codigoTarifaIva?: string;
  unidadMedida?: string;
  lineaNegocio?: string;
}

export interface CargoAgregado {
  id: string;
  descripcion: string;
  total: number;
  movimientoId?: string;
}

/**
 * La cuenta abierta que el cliente ya tiene, si la tiene.
 *
 * DEFECTO DEL 2026-11-27 (caso Kira), y es de plata: `abrirCuenta`
 * SIEMPRE creaba una cuenta nueva, aunque el comentario de quien la
 * llamaba dijera «la que el cliente ya tiene abierta, o una nueva». Una
 * atención cerrada, reabierta y vuelta a cerrar dejó al cliente con
 * TRES cuentas abiertas —619, 624 y 625— con los cargos repartidos: en
 * caja se cobra una y las otras quedan ahí.
 *
 * Reusar es lo correcto: la cuenta es la cuenta del cliente, no la de
 * la visita. Lo que la cierra es el cobro.
 *
 * ---------------------------------------------------------------------
 * PERO NO SE REUSA UNA CUENTA QUE YA SE FACTURO — D-025, opcion A
 * ---------------------------------------------------------------------
 *
 * Una cuenta ya facturada --con comprobante electronico o con documento
 * interno-- es una venta **terminada**. Si la siguiente visita cae ahi,
 * los cargos nuevos se cobran sin comprobante, porque `cobrar` solo
 * factura la primera vez (y esa regla es correcta: emitir una segunda
 * factura duplicaria el ingreso declarado).
 *
 * Medido en produccion el 16/12: **cero** cuentas abiertas con
 * comprobante y cero con documento interno, asi que esto no repara nada
 * --lo previene para enero, cuando Medicavet empiece a facturar--.
 *
 * Es la segunda linea de defensa: la primera es que `cobrar` ya no deja
 * una cuenta facturada sin saldar. Van las dos porque el dia que una se
 * rompa, la otra sigue impidiendo que una venta salga sin factura.
 */
export async function cuentaAbiertaDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string | null | undefined
): Promise<{ id: string; numero: number } | null> {
  if (!propietarioId) return null;
  const r = await db.query<{ id: string; numero: number }>(
    `SELECT id, numero FROM vta_cuentas cu
      WHERE cu.tenant_id = $1 AND cu.propietario_id = $2 AND cu.estado = 'abierta'
        AND NOT EXISTS (SELECT 1 FROM vta_cobros co
                         WHERE co.cuenta_id = cu.id AND co.comprobante_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM vta_documentos_internos d WHERE d.cuenta_id = cu.id)
        -- Y LA VENTA EN CONTINGENCIA YA REGULARIZADA, que es el tercer
        -- camino por el que una cuenta llega a estar facturada: su
        -- comprobante no cuelga de «vta_cobros» sino de
        -- «vta_provisionales», asi que las dos condiciones de arriba no
        -- lo veian. (Sin comillas invertidas: estamos dentro de una
        -- plantilla de texto de TypeScript.)
        AND NOT EXISTS (SELECT 1 FROM vta_provisionales pr
                         WHERE pr.cuenta_id = cu.id AND pr.comprobante_id IS NOT NULL)
      ORDER BY cu.abierta_en
      LIMIT 1`,
    [tenantId, propietarioId]
  );
  return r.rows[0] ?? null;
}

export async function abrirCuenta(
  db: PoolClient,
  tenantId: string,
  datos: { propietarioId?: string; sesionId?: string }
): Promise<{ id: string; numero: number }> {
  // Consecutivo por clínica, serializado con un lock de transacción —
  // mismo motivo que en las órdenes de compra: `FOR UPDATE` no se puede
  // usar con un agregado y bloquear la última fila no sirve con cero.
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1 || ':vta_cuenta'))`, [tenantId]);

  // SI EL CLIENTE YA TIENE UNA ABIERTA, ES ESA. Ver `cuentaAbiertaDe`:
  // abrir una segunda reparte los cargos de una misma visita entre dos
  // cuentas, y en caja se cobra una sola.
  const yaAbierta = await cuentaAbiertaDe(db, tenantId, datos.propietarioId);
  if (yaAbierta) return yaAbierta;

  const ultimo = await db.query<{ numero: number }>(
    `SELECT COALESCE(max(numero), 0) AS numero FROM vta_cuentas WHERE tenant_id = $1`,
    [tenantId]
  );
  const numero = Number(ultimo.rows[0].numero) + 1;

  let nombre: string | null = null;
  if (datos.propietarioId) {
    const p = await db.query<{ nombre: string }>(`SELECT nombre FROM propietarios WHERE id = $1`, [
      datos.propietarioId,
    ]);
    nombre = p.rows[0]?.nombre ?? null;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, cliente_nombre, sesion_id)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [tenantId, numero, datos.propietarioId ?? null, nombre, datos.sesionId ?? null]
  );
  return { id: r.rows[0].id, numero };
}

/** Lo que impide descartar una cuenta, dicho para una persona. */
export class NoSePuedeDescartar extends Error {}

/**
 * DESCARTAR UNA CUENTA QUE NO LLEGÓ A TENER NADA.
 *
 * Pedido de Medicavet: «no crear cuentas vacías». Medido en producción el
 * 14 de diciembre: hay **2 cuentas abiertas sin un solo cargo** --y
 * ninguna cobrada vacía--, así que no es una plaga, pero cada una se lleva
 * un número del consecutivo y queda en la lista de cuentas abiertas
 * molestando a quien cobra.
 *
 * ---------------------------------------------------------------------
 * DESCARTAR, NO CERRAR
 * ---------------------------------------------------------------------
 *
 * Una cuenta vacía no se «cierra»: cerrar es lo que hace el cobro, y una
 * cuenta cerrada en ₡0 es una venta de cero que después aparece en los
 * reportes. Se BORRA, y su número vuelve a estar disponible. No hay nada
 * fiscal en juego: el consecutivo de `vta_cuentas` es interno --el de
 * Hacienda es el del comprobante, que es otro-- y una cuenta sin cargos
 * nunca tuvo comprobante.
 *
 * ---------------------------------------------------------------------
 * QUÉ CUENTA COMO «VACÍA», Y POR QUÉ SE MIRAN SEIS COSAS Y NO UNA
 * ---------------------------------------------------------------------
 *
 * No alcanza con que no tenga cargos. De una cuenta cuelgan seis tablas,
 * y cinco de ellas con `ON DELETE SET NULL`: borrarla con cualquiera de
 * esas filas apuntando no da error --la FK se pone en nulo en silencio--
 * y el cobro, el anticipo o la oportunidad quedan huérfanos sin que nadie
 * se entere. Por eso se comprueban las seis antes de borrar:
 *
 *   vta_cargos         cuenta_id             CASCADE: se iría con ella
 *   vta_cobros         cuenta_id             SET NULL
 *   vta_presupuestos   cuenta_id             SET NULL
 *   vta_provisionales  cuenta_id             SET NULL
 *   crm_oportunidades  cuenta_id             SET NULL
 *   fid_inscripciones  convertida_cuenta_id  SET NULL
 *
 * Las seis salen de `information_schema`, leídas de la base y no de la
 * memoria: la primera versión de esta función listaba `vta_anticipos`
 * --que no tiene columna de cuenta-- y le ponía `convertida_cuenta_id` a
 * `vta_presupuestos`, que la tiene en `fid_inscripciones`. Dos de seis
 * mal por suponer en vez de mirar.
 */
export async function descartarCuentaVacia(
  db: PoolClient,
  tenantId: string,
  cuentaId: string
): Promise<{ numero: number }> {
  const c = await db.query<{ numero: number; estado: string }>(
    `SELECT numero, estado FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`,
    [cuentaId, tenantId]
  );
  if (c.rowCount === 0) throw new NoSePuedeDescartar("Esa cuenta no existe.");
  if (c.rows[0].estado !== "abierta") {
    throw new NoSePuedeDescartar(
      `La cuenta #${c.rows[0].numero} está ${c.rows[0].estado}: solo se descarta una cuenta abierta ` +
        "que nunca tuvo nada."
    );
  }

  const atada = await db.query<{ que: string; n: string }>(
    `SELECT 'cargos' AS que, count(*)::text AS n FROM vta_cargos WHERE cuenta_id = $1
     UNION ALL SELECT 'cobros', count(*)::text FROM vta_cobros WHERE cuenta_id = $1
     UNION ALL SELECT 'presupuestos', count(*)::text FROM vta_presupuestos WHERE cuenta_id = $1
     UNION ALL SELECT 'ventas provisionales', count(*)::text FROM vta_provisionales
        WHERE cuenta_id = $1
     UNION ALL SELECT 'oportunidades', count(*)::text FROM crm_oportunidades WHERE cuenta_id = $1
     UNION ALL SELECT 'inscripciones', count(*)::text FROM fid_inscripciones
        WHERE convertida_cuenta_id = $1`,
    [cuentaId]
  );
  const conAlgo = atada.rows.filter((f) => Number(f.n) > 0);
  if (conAlgo.length > 0) {
    throw new NoSePuedeDescartar(
      `La cuenta #${c.rows[0].numero} no está vacía: tiene ` +
        conAlgo.map((f) => `${f.n} ${f.que}`).join(", ") +
        ". Lo que se cobra se cobra, y lo que se anula se anula; descartar no es ninguna de las dos."
    );
  }

  await db.query(`DELETE FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`, [cuentaId, tenantId]);
  return { numero: c.rows[0].numero };
}

/**
 * El cliente de una cuenta YA ABIERTA.
 *
 * DEFECTO DEL 2026-12-01 (cuenta #2703), y es de los caros: el commit
 * `b0c031a` —«el receptor de la factura puede no ser el dueño»— quitó el
 * buscador de cliente de la pantalla de cobro y no lo reemplazó. El
 * receptor del comprobante quedó bien resuelto y el CLIENTE DE LA CUENTA
 * se perdió: `setCliente` dejó de tener quien lo llamara, así que en una
 * venta de mostrador el cliente era siempre nulo.
 *
 * Con el cliente en nulo no funcionaba nada de lo que cuelga de él —los
 * paquetes prepagados (vender y usar), los beneficios de referidos, el
 * saldo a favor como medio de pago y la cuenta corriente—, y todo eso
 * estaba entregado y probado por API. Es el ejemplo exacto de por qué
 * una prueba de API no reemplaza una de pantalla.
 *
 * SON DOS COSAS DISTINTAS Y LAS DOS EXISTEN: el cliente de la cuenta es
 * de quién es la cuenta —sus paquetes, su saldo, su crédito—; el receptor
 * es a nombre de quién sale el comprobante, que puede ser su empresa o
 * una fundación. Confundirlos fue lo que produjo este defecto.
 *
 * `null` es «venta sin cliente (contado)», que es un caso legítimo del
 * mostrador y no un dato faltante.
 */
/**
 * El cliente ya tiene OTRA cuenta abierta.
 *
 * Es un error con datos, no un texto. Con el mensaje suelto, la pantalla
 * solo podía repetirlo; con el id y el número puede ofrecer «Ir a la
 * cuenta #N», y con `vacia` puede ofrecer cerrarla. Es exactamente lo que
 * faltaba cuando Miguel recibió el aviso y se quedó buscando la cuenta en
 * una lista paginada de diez en diez.
 *
 * SE SIGUE AVISANDO EN VEZ DE FUSIONAR: fusionar dos cuentas es mover
 * plata de una a otra, y eso lo decide una persona, no un clic de un
 * buscador.
 */
export class CuentaDuplicada extends Error {
  readonly otra: { cuentaId: string; numero: number; vacia: boolean };
  constructor(mensaje: string, otra: { cuentaId: string; numero: number; vacia: boolean }) {
    super(mensaje);
    this.name = "CuentaDuplicada";
    this.otra = otra;
  }
}

export async function asignarClienteDeCuenta(
  db: PoolClient,
  tenantId: string,
  cuentaId: string,
  propietarioId: string | null
): Promise<{ propietarioId: string | null; clienteNombre: string | null }> {
  const cuenta = await db.query<{ estado: string; numero: number }>(
    `SELECT estado, numero FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`,
    [cuentaId, tenantId]
  );
  if (cuenta.rows.length === 0) throw new Error("No existe esa cuenta.");
  // UNA CUENTA COBRADA NO CAMBIA DE DUEÑO. Lo que se cobró se cobró, y
  // el comprobante ya salió: moverle el cliente después cambiaría a quién
  // se le descontó un paquete o un saldo.
  if (cuenta.rows[0].estado !== "abierta") {
    throw new Error(
      `La cuenta #${cuenta.rows[0].numero} ya está ${cuenta.rows[0].estado}: no se le puede cambiar el cliente.`
    );
  }

  let nombre: string | null = null;
  if (propietarioId) {
    const p = await db.query<{ nombre: string }>(
      `SELECT nombre FROM propietarios WHERE id = $1 AND tenant_id = $2`,
      [propietarioId, tenantId]
    );
    if (p.rows.length === 0) throw new Error("Ese cliente no existe en esta clínica.");
    nombre = p.rows[0].nombre;

    // SI EL CLIENTE YA TIENE OTRA CUENTA ABIERTA, SE AVISA Y NO SE
    // ASIGNA. Es el mismo invariante que `abrirCuenta` defiende desde el
    // defecto de Kira: dos cuentas abiertas del mismo cliente reparten
    // los cargos de una visita, en caja se cobra una y la otra queda ahí.
    //
    // Se avisa en vez de fusionar: fusionar dos cuentas es mover cargos
    // de plata y eso lo decide una persona, no un clic de un buscador.
    //
    // EL AVISO TRAE EL ID Y SI LA OTRA ESTÁ VACÍA, no solo el número.
    //
    // Reclamo de Miguel del 1 de diciembre: recibió «Hugo Espinoza ya
    // tiene la cuenta #2712 abierta» y NO PUDO ENCONTRARLA. Con el
    // número a secas, la pantalla no puede ofrecer «Ir a la cuenta #N»;
    // con el id, sí. Y saber si está vacía permite la tercera salida
    // —«Cerrar la #N y usar esta»—, que es la que de verdad resuelve el
    // caso frecuente: una cuenta que se abrió sin querer.
    const otra = await db.query<{ id: string; numero: number; cargos: string }>(
      `SELECT c.id, c.numero,
              (SELECT count(*)::text FROM vta_cargos g WHERE g.cuenta_id = c.id)
                AS cargos
         FROM vta_cuentas c
        WHERE c.tenant_id = $1 AND c.propietario_id = $2 AND c.estado = 'abierta'
          AND c.id <> $3
        ORDER BY c.abierta_en LIMIT 1`,
      [tenantId, propietarioId, cuentaId]
    );
    if (otra.rows.length > 0) {
      const o = otra.rows[0];
      throw new CuentaDuplicada(
        `${nombre} ya tiene la cuenta #${o.numero} abierta. ` +
          "Dos cuentas abiertas del mismo cliente reparten los cargos de la misma visita.",
        { cuentaId: o.id, numero: Number(o.numero), vacia: o.cargos === "0" }
      );
    }
  }

  await db.query(
    `UPDATE vta_cuentas SET propietario_id = $2, cliente_nombre = $3
      WHERE id = $1 AND tenant_id = $4`,
    [cuentaId, propietarioId, nombre, tenantId]
  );
  return { propietarioId, clienteNombre: nombre };
}

/**
 * La lista de precio que la caja tiene preseleccionada. Es un parámetro
 * de la clínica, no del cajero: si cada cajero pudiera elegir en
 * silencio, el mismo producto saldría a dos precios el mismo día.
 */
async function listaPreseleccionada(db: PoolClient, tenantId: string): Promise<string | null> {
  const r = await db.query<{ lista_precio_id: string | null }>(
    `SELECT lista_precio_id FROM vta_parametros WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.lista_precio_id ?? null;
}

/** Qué se está cobrando, resuelto desde el catálogo. */
async function resolverQueSeCobra(
  db: PoolClient,
  s: SolicitudCargo,
  listaId: string | null
): Promise<{
  descripcion: string;
  precio: number;
  cabys: string | null;
  tarifa: string | null;
  unidad: string | null;
  linea: string | null;
  productoId: string | null;
  /** La lista que determinó el precio, o null si salió del base. */
  listaAplicada: string | null;
}> {
  if (s.presentacionId) {
    const r = await db.query<{
      nombre: string;
      precio_venta: string | null;
      unidad_medida: string;
      producto_id: string;
      producto: string;
      codigo_cabys: string | null;
      codigo_tarifa_iva: string | null;
      linea_negocio: string;
    }>(
      `SELECT pr.nombre, pr.precio_venta, pr.unidad_medida, pr.producto_id,
              p.nombre AS producto, p.codigo_cabys, p.codigo_tarifa_iva, p.linea_negocio
         FROM inv_presentaciones pr
         JOIN inv_productos p ON p.id = pr.producto_id
        WHERE pr.id = $1 AND pr.activo`,
      [s.presentacionId]
    );
    if (r.rows.length === 0) throw new Error("Esa presentación no existe o está inactiva.");
    const f = r.rows[0];
    // El precio sale del PUNTO ÚNICO de precios, no de esta consulta:
    // la lista de precio reemplaza al base cuando cubre el ítem y está
    // vigente. `precio_venta` se sigue leyendo arriba porque es el
    // fallback que ese módulo usa.
    const tasado =
      s.precioUnitario !== undefined
        ? null
        : await precioVigente(db, { presentacionId: s.presentacionId }, { listaId });
    return {
      descripcion: s.descripcion ?? `${f.producto} — ${f.nombre}`,
      precio: s.precioUnitario ?? tasado!.precio,
      cabys: f.codigo_cabys,
      tarifa: f.codigo_tarifa_iva,
      unidad: f.unidad_medida,
      linea: f.linea_negocio,
      productoId: f.producto_id,
      listaAplicada: tasado?.listaId ?? null,
    };
  }

  if (s.servicioId) {
    const r = await db.query<{
      nombre: string;
      precio: string;
      codigo_cabys: string | null;
      codigo_tarifa_iva: string | null;
      linea_negocio: string;
    }>(
      `SELECT nombre, precio, codigo_cabys, codigo_tarifa_iva, linea_negocio
         FROM inv_servicios WHERE id = $1 AND activo`,
      [s.servicioId]
    );
    if (r.rows.length === 0) throw new Error("Ese servicio no existe o está inactivo.");
    const f = r.rows[0];
    const tasado =
      s.precioUnitario !== undefined
        ? null
        : await precioVigente(db, { servicioId: s.servicioId }, { listaId });
    return {
      descripcion: s.descripcion ?? f.nombre,
      precio: s.precioUnitario ?? tasado!.precio,
      cabys: f.codigo_cabys,
      tarifa: f.codigo_tarifa_iva,
      unidad: "Sp",
      linea: f.linea_negocio,
      productoId: null,
      listaAplicada: tasado?.listaId ?? null,
    };
  }

  if (!s.descripcion?.trim()) {
    throw new Error("Un cargo manual necesita una descripción: es lo que va a salir en la factura.");
  }
  if (s.precioUnitario === undefined) {
    throw new Error("Un cargo manual necesita su precio.");
  }
  return {
    descripcion: s.descripcion.trim(),
    precio: s.precioUnitario,
    cabys: s.codigoCabys ?? null,
    tarifa: s.codigoTarifaIva ?? null,
    unidad: s.unidadMedida ?? "Unid",
    linea: s.lineaNegocio ?? null,
    productoId: null,
    // Un cargo manual trae su precio escrito a mano: ninguna lista lo
    // determinó, y decir que sí sería mentir en la auditoría.
    listaAplicada: null,
  };
}

/**
 * EL PUNTO ÚNICO de entrada de cargos.
 *
 * Valida el descuento contra la política, descarga inventario cuando
 * corresponde y deja el cargo ligado a su movimiento.
 */
/**
 * Falta el lote de un medicamento controlado.
 *
 * TIENE SU PROPIA CLASE para que la pantalla pueda marcar EL CAMPO y no
 * limitarse a un aviso suelto: `campo` dice cuál.
 */
export class LoteObligatorio extends Error {
  readonly campo = "loteId";
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "LoteObligatorio";
  }
}

export async function agregarCargo(
  db: PoolClient,
  tenantId: string,
  s: SolicitudCargo
): Promise<CargoAgregado> {
  const cuenta = await db.query<{ estado: string; sesion_id: string | null }>(
    `SELECT estado, sesion_id FROM vta_cuentas WHERE id = $1`,
    [s.cuentaId]
  );
  if (cuenta.rows.length === 0) throw new Error(`No existe la cuenta ${s.cuentaId}.`);
  if (cuenta.rows[0].estado !== "abierta") {
    throw new Error(`La cuenta está "${cuenta.rows[0].estado}": no admite cargos nuevos.`);
  }

  // La lista: la del pedido, o la preseleccionada de la caja. `null`
  // explícito en el pedido significa "a precio base", y por eso se
  // distingue de `undefined`.
  const listaId =
    s.listaPrecioId !== undefined ? s.listaPrecioId : await listaPreseleccionada(db, tenantId);

  const que = await resolverQueSeCobra(db, s, listaId);

  // EL CABYS SE EXIGE ACÁ, no al facturar. Hacienda lo pide en cada
  // línea de factura y tiquete (Nota 17), y todo cargo termina en un
  // comprobante. Descubrirlo al cobrar significaría el cliente
  // esperando en el mostrador mientras alguien busca el código; acá se
  // descubre cuando se arma la cuenta, que es cuando se puede
  // arreglar.
  //
  // PERO SOLO SI LA CLÍNICA FACTURA (Miguel, 15/12 22:46). Con «Enviar
  // comprobantes a Hacienda» apagado no hay comprobante donde ponerlo, y
  // exigirlo igual es lo que hoy deja a Medicavet sin poder cobrar: el
  // relevamiento de la marcha blanca midió que un servicio sin CABYS
  // hace fallar `agregarCargo` y la venta no llega ni a empezar.
  //
  // El cargo entra, y que al producto le falta el código se avisa en la
  // pantalla sin frenar a nadie: es un dato que hay que completar antes
  // de encender la facturación, no antes de cobrar.
  // LA MISMA PREGUNTA QUE EL COBRO (18/12): `seEnvianComprobantes` solo
  // miraba el bloqueo, no el módulo. Con el módulo de facturación
  // apagado --Clínica Demo-- devolvía `true` y el cargo exigía CABYS
  // para un comprobante que nunca se iba a emitir.
  if (!que.cabys && (await comoSeDocumentaLaVenta(tenantId)).documento === "electronico") {
    throw new Error(
      `"${que.descripcion}" no tiene código CABYS, y Hacienda lo exige en cada línea del ` +
        `comprobante. ` +
        (s.presentacionId || s.servicioId
          ? "Hay que cargárselo al producto o servicio en el catálogo."
          : "Un cargo manual tiene que traerlo.")
    );
  }

  const bruto = que.precio * s.cantidad;
  const descuento = s.descuento ?? 0;

  if (descuento < 0) throw new Error("Un descuento no puede ser negativo.");
  if (descuento > bruto) throw new Error("El descuento no puede superar el valor de la línea.");

  // EL DESCUENTO LO VALIDA `ventas/descuentos.ts` (prompt 08b, A3).
  //
  // Acá había un solo tope —el de la clínica— comparado a mano. Ahora
  // son tres niveles y vale el menor, el motivo sale de un catálogo
  // mapeado a los códigos de Hacienda, y el autorizador se verifica en
  // vez de creerle al id que llegó en el body.
  let codigoDescuento: string | null = s.descuentoCodigo ?? null;
  let codigoDescuentoOtro: string | null = null;
  let naturalezaDelMotivo: string | null = null;
  let motivoId: string | null = s.motivoDescuentoId ?? null;
  if (descuento > 0 && s.descuentoYaAprobado) {
    // Ya aprobado en su documento: se exige el código —el comprobante lo
    // necesita igual— y no se vuelve a mirar el tope.
    if (!s.descuentoCodigo) {
      throw new Error(
        "Un descuento ya aprobado igual lleva su código: el comprobante electrónico lo exige."
      );
    }
  } else if (descuento > 0) {
    const chequeo = await validarDescuento(db, tenantId, {
      bruto,
      descuento,
      presentacionId: s.presentacionId,
      servicioId: s.servicioId,
      personaId: s.personaId,
      motivoId: s.motivoDescuentoId,
      codigoHacienda: s.descuentoCodigo,
      autorizadoPor: s.descuentoAutorizadoPor,
    });
    codigoDescuento = chequeo.codigoHacienda;
    codigoDescuentoOtro = chequeo.codigoHaciendaOtro;
    naturalezaDelMotivo = chequeo.etiqueta;
    motivoId = chequeo.motivoId;
  }

  // -------------------------------------------------------------------
  // EL LOTE DE UN CONTROLADO SE EXIGE ACÁ — D-042, 20 de diciembre
  // -------------------------------------------------------------------
  //
  // Antes se exigía AL CERRAR la atención, y el 17/12 esa validación se
  // quitó junto con las otras dos por la orden de que el cierre nunca se
  // traba. Quedó anotado como D-042: una atención con un controlado podía
  // cerrarse sin su asiento, y el libro es el documento que mira la
  // autoridad.
  //
  // LA RESPUESTA NO ES VOLVER A TRABAR EL CIERRE: es pedir el lote CUANDO
  // SE AGREGA LA LÍNEA, que es el momento en que la persona tiene el
  // frasco en la mano y puede leerlo. Al cerrar ya es tarde --el paciente
  // se fue-- y por eso trababa.
  //
  // Vale para los tres caminos --la caja, la atención y cualquier otro--
  // porque los tres pasan por acá. Y sin FEFO: de qué lote salió un
  // controlado no lo decide un algoritmo.
  if (que.productoId && s.presentacionId && !s.sinDescargo && !s.loteId) {
    const { productoControlado } = await import("../controlados/libro");
    const ctl = await productoControlado(db, que.productoId);
    if (ctl) {
      throw new LoteObligatorio(
        `${ctl.nombre} es un medicamento controlado (${ctl.sustancia}): hay que decir de ` +
          `qué lote sale antes de agregarlo. El libro de controlados no admite un ` +
          `asiento sin lote.`
      );
    }
  }

  let movimientoId: string | undefined;
  // Se descarga inventario solo si hay presentación y no se pidió lo
  // contrario. Un servicio no descarga por sí mismo: lo hace su receta
  // de insumos, y eso es del prompt 07.
  if (que.productoId && s.presentacionId && !s.sinDescargo) {
    let bodegaId = s.bodegaId;
    if (!bodegaId && cuenta.rows[0].sesion_id) {
      const b = await db.query<{ bodega_id: string }>(
        `SELECT c.bodega_id FROM vta_sesiones_caja s
           JOIN vta_cajas c ON c.id = s.caja_id WHERE s.id = $1`,
        [cuenta.rows[0].sesion_id]
      );
      bodegaId = b.rows[0]?.bodega_id;
    }
    if (!bodegaId) {
      const b = await db.query<{ id: string }>(
        `SELECT id FROM inv_bodegas WHERE es_default AND activo LIMIT 1`
      );
      bodegaId = b.rows[0]?.id;
    }
    if (!bodegaId) throw new Error("No hay bodega de la que descontar: la caja necesita una.");

    const movimientos = await registrarMovimiento(db, tenantId, {
      tipo: s.atencionId ? "atencion" : "venta",
      productoId: que.productoId,
      bodegaId,
      presentacionId: s.presentacionId,
      cantidadPresentacion: s.cantidad,
      loteId: s.loteId,
      pacienteId: s.pacienteId,
      atencionId: s.atencionId,
      personaId: s.personaId,
    });
    movimientoId = movimientos[0]?.id;
  }

  // QUÉ COSTÓ ESTA LÍNEA, HOY. Se resuelve antes del INSERT para
  // guardarlo con el cargo: el movimiento de esta venta si lo hay, el
  // costo de referencia vigente hoy si no, la receta si es un servicio.
  // Si no hay ninguno, la línea queda SIN COSTO, que es la verdad.
  const { costoParaCongelar } = await import("../finanzas/costos");
  const congelado = await costoParaCongelar(db, tenantId, {
    movimientoId: movimientoId ?? null,
    presentacionId: s.presentacionId ?? null,
    servicioId: s.servicioId ?? null,
    cantidad: s.cantidad,
  });

  const r = await db.query<{ id: string }>(
    `INSERT INTO vta_cargos (tenant_id, cuenta_id, origen, origen_id, presentacion_id,
                             servicio_id, descripcion, paciente_id, cantidad, precio_unitario,
                             descuento, descuento_codigo, descuento_naturaleza,
                             descuento_autorizado_por, codigo_cabys, codigo_tarifa_iva,
                             unidad_medida, linea_negocio, movimiento_id, creado_por,
                             lista_precio_id, motivo_descuento_id, realizado_por, referido_por,
                             descuento_codigo_otro,
                             costo_congelado, costo_congelado_origen, costo_congelado_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
             $22,$23,$24,$25,$26,$27, CASE WHEN $26::numeric IS NULL THEN NULL ELSE now() END)
     RETURNING id`,
    [
      tenantId, s.cuentaId, s.origen, s.origenId ?? null, s.presentacionId ?? null,
      s.servicioId ?? null, que.descripcion, s.pacienteId ?? null, s.cantidad, que.precio,
      descuento, codigoDescuento,
      // LA NATURALEZA Y EL «OTRO» SON DOS CAMPOS DEL XSD, no uno.
      // `NaturalezaDescuento` dice en qué consiste; `CodigoDescuentoOTRO`
      // explica el código 99. Si no vino la naturaleza escrita, la
      // etiqueta del motivo es exactamente eso.
      s.descuentoNaturaleza ?? naturalezaDelMotivo,
      s.descuentoAutorizadoPor ?? null, que.cabys, que.tarifa, que.unidad, que.linea,
      movimientoId ?? null, s.personaId ?? null, que.listaAplicada,
      motivoId,
      // QUIÉN LO HIZO: lo que pidió el pedido, o quien lo registró. El
      // respaldo no es «nadie»: en el 95 % de los casos el que cobra es
      // el que atendió, y dejarlo en NULL haría que el honorario del 11
      // tenga que adivinar.
      s.realizadoPor ?? s.personaId ?? null,
      s.referidoPor ?? null,
      codigoDescuentoOtro,
      // EL COSTO SE CONGELA ACÁ — defecto 5 del 20/12.
      //
      // Es el único lugar donde nacen los cargos, así que es el único
      // lugar donde se puede congelar. Antes el costo se recalculaba en
      // cada reporte contra `inv_productos.costo_referencia`, o sea
      // contra el costo de HOY: actualizar la lista de costos reescribía
      // el margen de todas las ventas pasadas.
      congelado?.costo ?? null,
      congelado?.origen ?? null,
    ]
  );

  return { id: r.rows[0].id, descripcion: que.descripcion, total: bruto - descuento, movimientoId };
}

export interface TotalCuenta {
  neto: number;
  descuentos: number;
  impuesto: number;
  total: number;
  cobrado: number;
  /**
   * EL IVA QUE NO SE LE COBRÓ AL CLIENTE por pagar con tarjeta un
   * servicio de salud al 4 % (Ley 9635 art. 11). No es plata que entró
   * —la clínica la recupera ante Hacienda— pero SÍ salda la cuenta: sin
   * contarlo, toda venta con devolución quedaría con un saldo abierto
   * por ese monto para siempre.
   */
  ivaDevuelto: number;
  saldo: number;
}

/**
 * LA TARIFA DE IVA CUANDO LA LÍNEA NO DECLARA NINGUNA.
 *
 * DEFECTO DEL 2026-12-01, y es de plata. Había DOS criterios distintos
 * para el mismo dato faltante:
 *
 *   - `totalDeCuenta` usaba `COALESCE(t.tarifa, 0)`: la cuenta cobraba
 *     CERO de impuesto;
 *   - `lineasParaFacturar` usaba `?? "08"`: el comprobante declaraba el
 *     13 % a Hacienda.
 *
 * O sea: en un paquete de ₡50 000 sin tarifa, la caja cobraba ₡50 000 y
 * el comprobante declaraba ₡56 500. La clínica le quedaba debiendo el
 * impuesto a Hacienda de una plata que nunca cobró, y nada lo avisaba.
 * Se vio por el síntoma que reportó Miguel —«el paquete se vende sin
 * IVA»—, pero no es de los paquetes: es de CUALQUIER cargo sin tarifa.
 *
 * SE ELIGE LA GENERAL Y NO EL CERO, por tres razones:
 *
 *   1. Es lo que el comprobante ya declaraba, así que alinear la cuenta
 *      es corregir, no asumir un riesgo nuevo: el impuesto ya se debía.
 *   2. Una línea sin impuesto declarado hace que Hacienda RECHACE el
 *      comprobante. «No declaré nada» no es lo mismo que «no cobré IVA»:
 *      para no cobrar IVA existe la tarifa exenta (10), que se declara.
 *   3. Cobrar de más a un cliente es visible y se corrige; declarar de
 *      menos a Hacienda no se ve y se paga.
 *
 * Lo correcto sigue siendo que cada línea traiga su tarifa. Por eso una
 * plantilla de paquete que factura al vender NO SE PUEDE ACTIVAR sin
 * ella (ver `fidelizacion/paquetes.ts`), y por eso este valor es un
 * piso, no una política.
 */
export const TARIFA_IVA_POR_OMISION = "08";

/**
 * El total de una cuenta, calculado de sus cargos.
 *
 * Es una **estimación de referencia para la pantalla**: el total que
 * manda es el que calcula el motor del facturador al emitir, con las
 * reglas del Anexo. Acá se usa la tarifa de cada línea para que el
 * cajero vea un número correcto mientras arma la cuenta.
 */
/** Una fila del desglose: cuánto se vendió a esta tarifa y cuánto IVA pagó. */
export interface LineaDeIva {
  /** El código de tarifa de Hacienda (`08` = 13 %, `01` = exento, …). */
  codigo: string;
  /** El porcentaje, para rotular: 13, 2, 1, 0. */
  tarifa: number;
  /** Lo vendido a esa tarifa, sin impuesto y ya con el descuento restado. */
  base: number;
  /** El impuesto de esa base. */
  impuesto: number;
}

/**
 * El IVA de una cuenta, ABIERTO POR TARIFA.
 *
 * El tiquete mostraba un «Impuesto» de una sola línea, y con eso no se
 * puede saber qué parte de la venta pagó 13 % y qué parte estaba
 * exenta: ni el cliente que reclama, ni el contador que concilia, ni
 * la clínica que quiere entender su propia factura.
 *
 * MISMA ARITMÉTICA QUE `totalDeCuenta`, a propósito: el mismo join con
 * la misma tarifa por omisión y el mismo redondeo. Si el desglose
 * sumara distinto que el total, el tiquete se contradiría solo.
 */
export async function desgloseDeIva(
  db: PoolClient,
  cuentaId: string
): Promise<LineaDeIva[]> {
  const r = await db.query<{ codigo: string; tarifa: string; base: string; impuesto: string }>(
    `SELECT COALESCE(c.codigo_tarifa_iva, $2) AS codigo,
            COALESCE(t.tarifa, 0)::text       AS tarifa,
            sum(c.cantidad * c.precio_unitario - c.descuento)::text AS base,
            sum((c.cantidad * c.precio_unitario - c.descuento)
                * COALESCE(t.tarifa, 0) / 100)::text AS impuesto
       FROM vta_cargos c
       LEFT JOIN fact_cat_tarifa_iva t
              ON t.codigo = COALESCE(c.codigo_tarifa_iva, $2)
      WHERE c.cuenta_id = $1 AND c.anulado_en IS NULL
      GROUP BY 1, 2
      ORDER BY 2 DESC`,
    [cuentaId, TARIFA_IVA_POR_OMISION]
  );
  return r.rows.map((f) => ({
    codigo: f.codigo,
    tarifa: Number(f.tarifa),
    base: Math.round(Number(f.base) * 100) / 100,
    impuesto: Math.round(Number(f.impuesto) * 100) / 100,
  }));
}

export async function totalDeCuenta(db: PoolClient, cuentaId: string): Promise<TotalCuenta> {
  const r = await db.query<{
    neto: string;
    descuentos: string;
    impuesto: string;
  }>(
    `SELECT COALESCE(sum(c.cantidad * c.precio_unitario - c.descuento), 0)::text AS neto,
            COALESCE(sum(c.descuento), 0)::text AS descuentos,
            COALESCE(sum((c.cantidad * c.precio_unitario - c.descuento)
                         * COALESCE(t.tarifa, 0) / 100), 0)::text AS impuesto
       FROM vta_cargos c
       -- LA MISMA TARIFA POR OMISION QUE EL COMPROBANTE. Antes el join
       -- era contra codigo_tarifa_iva pelado y una linea sin tarifa no
       -- sumaba impuesto, mientras el comprobante declaraba el 13 %:
       -- ver TARIFA_IVA_POR_OMISION (sin comillas invertidas: estamos
       -- dentro de una plantilla de texto de TypeScript).
       LEFT JOIN fact_cat_tarifa_iva t
              ON t.codigo = COALESCE(c.codigo_tarifa_iva, $2)
      WHERE c.cuenta_id = $1 AND c.anulado_en IS NULL`,
    [cuentaId, TARIFA_IVA_POR_OMISION]
  );
  const cob = await db.query<{ total: string; iva_devuelto: string }>(
    `SELECT COALESCE(sum(total), 0)::text AS total,
            COALESCE(sum(iva_devuelto), 0)::text AS iva_devuelto
       FROM vta_cobros
      WHERE cuenta_id = $1 AND estado = 'aplicado'`,
    [cuentaId]
  );

  const neto = Number(r.rows[0].neto);
  const impuesto = Math.round(Number(r.rows[0].impuesto) * 100) / 100;
  const total = Math.round((neto + impuesto) * 100) / 100;
  const cobrado = Number(cob.rows[0].total);
  const ivaDevuelto = Number(cob.rows[0].iva_devuelto);

  return {
    neto,
    descuentos: Number(r.rows[0].descuentos),
    impuesto,
    total,
    cobrado,
    ivaDevuelto,
    // EL IVA DEVUELTO SALDA, aunque no sea plata. Ver `TotalCuenta`.
    saldo: Math.round((total - cobrado - ivaDevuelto) * 100) / 100,
  };
}

/**
 * Los cargos de una cuenta convertidos en líneas del documento de
 * venta del facturador.
 *
 * La conversión vive acá y no en la ruta: es la traducción entre el
 * vocabulario de caja (cargo) y el del facturador (línea), y tiene que
 * ser una sola.
 */
export async function lineasParaFacturar(db: PoolClient, cuentaId: string) {
  const r = await db.query<{
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    descuento_codigo: string | null;
    descuento_codigo_otro: string | null;
    descuento_naturaleza: string | null;
    codigo_cabys: string | null;
    codigo_tarifa_iva: string | null;
    registro_medicamento: string | null;
    forma_farmaceutica: string | null;
    codigo_comercial: string | null;
    codigo_comercial_tipo: string | null;
    linea_negocio: string | null;
    unidad_medida: string | null;
  }>(
    // LOS CAMPOS FISCALES DEL PRODUCTO (prompt 09b, B3) salen del
    // catálogo en el momento de facturar y no se copian al cargo: el
    // número de registro del Ministerio de Salud es del producto, no de
    // la venta, y si cambia hay que facturar con el corregido. El
    // precio sí está congelado en el cargo, porque eso es lo que el
    // cliente aceptó.
    `SELECT c.descripcion, c.cantidad, c.precio_unitario, c.descuento, c.descuento_codigo,
            c.descuento_codigo_otro, c.descuento_naturaleza, c.codigo_cabys,
            c.codigo_tarifa_iva, c.unidad_medida,
            p.registro_medicamento, p.forma_farmaceutica,
            p.codigo_comercial, p.codigo_comercial_tipo,
            -- La línea de negocio del cargo decide con qué actividad
            -- económica sale el comprobante (prompt 09b, B1).
            c.linea_negocio
       FROM vta_cargos c
       LEFT JOIN inv_presentaciones pr ON pr.id = c.presentacion_id
       LEFT JOIN inv_productos p ON p.id = pr.producto_id
      WHERE c.cuenta_id = $1 AND c.anulado_en IS NULL
      ORDER BY c.creado_en`,
    [cuentaId]
  );

  return r.rows.map((c) => ({
    codigoCabys: c.codigo_cabys ?? undefined,
    registroMedicamento: c.registro_medicamento ?? undefined,
    formaFarmaceutica: c.forma_farmaceutica ?? undefined,
    codigoComercial:
      c.codigo_comercial && c.codigo_comercial_tipo
        ? { tipo: c.codigo_comercial_tipo, codigo: c.codigo_comercial }
        : undefined,
    lineaNegocio: c.linea_negocio ?? undefined,
    cantidad: c.cantidad,
    unidadMedida: c.unidad_medida ?? "Unid",
    detalle: c.descripcion,
    precioUnitario: c.precio_unitario,
    descuentos:
      Number(c.descuento) > 0
        ? [
            {
              monto: c.descuento,
              codigoDescuento: c.descuento_codigo ?? "99",
              // El texto del 99 viaja al XML: un «otros descuentos» sin
              // explicación es lo que después nadie puede justificar
              // ante Hacienda.
              codigoDescuentoOtro: c.descuento_codigo_otro ?? undefined,
              naturaleza: c.descuento_naturaleza ?? undefined,
            },
          ]
        : undefined,
    // Sin tarifa declarada se usa la general, y es LA MISMA CONSTANTE
    // que usa `totalDeCuenta`: tener el literal escrito en los dos
    // lugares fue justamente lo que dejó que divergieran.
    impuestos: [
      { codigo: "01", codigoTarifaIva: c.codigo_tarifa_iva ?? TARIFA_IVA_POR_OMISION },
    ],
  }));
}

// ---------------------------------------------------------------------
// LAS CUENTAS ABIERTAS DEMASIADO VIEJAS — §4 del paquete de la noche del
// 2026-11-30.
//
// «Las cuentas abiertas por más de N días se marcan en la lista y entran
// al resumen de la mañana y a la bandeja del día, para que no queden
// ventas sin cobrar.»
//
// UNA SOLA CUENTA PARA LOS TRES LUGARES. La lista de la caja, el resumen
// de la mañana y la bandeja del día preguntan lo mismo; con tres
// consultas, un día dirían tres números distintos y nadie sabría cuál
// creer.
//
// EL UMBRAL ES UNA POLÍTICA (`caja.cuenta_abierta_dias`, migración 209)
// y se lee acá, no en cada pantalla: si cada una leyera la suya, la
// pantalla y el aviso podrían usar umbrales distintos.
//
// SOLO LAS QUE TIENEN ALGO QUE COBRAR. Una cuenta abierta sin cargos no
// es una venta perdida: es una cuenta que alguien abrió y no usó. Esas
// las limpia el cierre, no un aviso.
// ---------------------------------------------------------------------

export interface CuentaAtrasada {
  id: string;
  numero: number;
  cliente: string | null;
  paciente: string | null;
  dias: number;
  total: number;
}

export async function cuentasAbiertasAtrasadas(
  db: PoolClient,
  tenantId: string
): Promise<{ dias: number; cuentas: CuentaAtrasada[] }> {
  const { politicaNumero } = await import("../clinica/politicas");
  const dias = await politicaNumero(db, tenantId, "caja.cuenta_abierta_dias").catch(() => 3);
  const r = await db.query<{
    id: string;
    numero: number;
    cliente: string | null;
    paciente: string | null;
    dias: string;
    total: string;
  }>(
    `SELECT c.id, c.numero, c.cliente_nombre AS cliente,
            min(pa.nombre) AS paciente,
            floor(EXTRACT(EPOCH FROM (now() - c.abierta_en)) / 86400)::text AS dias,
            sum(g.cantidad * g.precio_unitario - g.descuento)::numeric(14,2)::text AS total
       FROM vta_cuentas c
       JOIN vta_cargos g ON g.cuenta_id = c.id AND g.anulado_en IS NULL
       LEFT JOIN pacientes pa ON pa.id = g.paciente_id
      WHERE c.tenant_id = $1
        AND c.estado = 'abierta'
        AND c.abierta_en < now() - ($2::int || ' days')::interval
      GROUP BY c.id, c.numero, c.cliente_nombre
      ORDER BY c.abierta_en`,
    [tenantId, dias]
  );
  return {
    dias,
    cuentas: r.rows.map((f) => ({
      id: f.id,
      numero: f.numero,
      cliente: f.cliente,
      paciente: f.paciente,
      dias: Number(f.dias),
      total: Number(f.total),
    })),
  };
}

// =====================================================================
// ANULAR UNA CUENTA — §5 del prompt de caja del 1 de diciembre
// =====================================================================
//
// El estado `anulada` estaba en el CHECK de `vta_cuentas` desde que la
// tabla nació, y no había ninguna función que lo escribiera ni ningún
// botón que lo usara: un estado declarado y muerto. Miguel terminó
// anulando diecisiete cuentas de prueba de All Pets por SQL a mano.
//
// ---------------------------------------------------------------------
// LOS CARGOS DE UNA ATENCIÓN NO SE PIERDEN: SE MUDAN
// ---------------------------------------------------------------------
//
// Es la parte que importa. Un cargo que nació de una atención es trabajo
// clínico que SE HIZO: la vacuna se aplicó, el examen se corrió. Anular
// la cuenta no deshace nada de eso, y marcar esos cargos como anulados
// sería cobrarle a la clínica el error administrativo de haber abierto
// dos cuentas.
//
// Por eso se mueven a una cuenta nueva, abierta, del mismo cliente. La
// cuenta anulada queda con su número y sin cargos; la nueva queda
// pendiente de cobro, que es donde tiene que estar el trabajo hecho.
//
// Los cargos de mostrador, en cambio, SÍ se anulan: nacieron en esa
// cuenta y con ella se van.
//
// ---------------------------------------------------------------------
// LO QUE NO SE PUEDE ANULAR
// ---------------------------------------------------------------------
//
// Una cuenta con cobros. Anular una cuenta ya cobrada es devolver plata,
// y eso tiene su propio camino --la nota de crédito-- con sus reglas y su
// comprobante. Acá se para y se dice por qué.
// =====================================================================

/** No se pudo anular, con el motivo en castellano. */
export class NoSePuedeAnular extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "NoSePuedeAnular";
  }
}

export interface ResumenParaAnular {
  numero: number;
  estado: string;
  cargos: number;
  total: number;
  /** Cuántos vienen de una atención: esos se mudan, no se anulan. */
  cargosDeAtencion: number;
  cobros: number;
  /** `false` cuando ya tiene cobros: ahí no se anula, se hace nota de crédito. */
  sePuede: boolean;
  /** Por qué no, cuando no se puede. */
  motivoNo?: string;
}

/**
 * Qué va a pasar si se anula, ANTES de anular.
 *
 * El prompt lo pide explícito: «si tiene cargos, la pantalla dice cuántos
 * y su total antes de confirmar». Una confirmación que no dice qué se
 * lleva puesto no es una confirmación, es un trámite.
 */
export async function resumenParaAnular(
  db: PoolClient,
  tenantId: string,
  cuentaId: string
): Promise<ResumenParaAnular> {
  const c = await db.query<{
    numero: number;
    estado: string;
    cargos: string;
    total: string;
    de_atencion: string;
    cobros: string;
  }>(
    `SELECT c.numero, c.estado,
            COALESCE(x.cargos, 0)::text       AS cargos,
            COALESCE(x.total, 0)::text        AS total,
            COALESCE(x.de_atencion, 0)::text  AS de_atencion,
            (SELECT count(*) FROM vta_cobros b WHERE b.cuenta_id = c.id)::text AS cobros
       FROM vta_cuentas c
       LEFT JOIN LATERAL (
         SELECT count(*) AS cargos,
                sum(g.cantidad * g.precio_unitario - g.descuento) AS total,
                count(*) FILTER (WHERE g.origen = 'atencion') AS de_atencion
           FROM vta_cargos g
          WHERE g.cuenta_id = c.id AND g.anulado_en IS NULL
       ) x ON true
      WHERE c.id = $1 AND c.tenant_id = $2`,
    [cuentaId, tenantId]
  );
  if (c.rowCount === 0) throw new NoSePuedeAnular("Esa cuenta no existe.");
  const f = c.rows[0];
  const cobros = Number(f.cobros);
  const sePuede = f.estado === "abierta" && cobros === 0;
  return {
    numero: Number(f.numero),
    estado: f.estado,
    cargos: Number(f.cargos),
    total: Number(f.total),
    cargosDeAtencion: Number(f.de_atencion),
    cobros,
    sePuede,
    motivoNo: sePuede
      ? undefined
      : cobros > 0
        ? `La cuenta #${f.numero} ya tiene ${cobros} cobro(s): no se anula, se hace una nota de crédito.`
        : `La cuenta #${f.numero} está ${f.estado}: solo se anula una cuenta abierta.`,
  };
}

export interface CuentaAnulada {
  numero: number;
  /** Cuántos cargos se mudaron a una cuenta nueva. */
  mudados: number;
  /** El número de la cuenta nueva, si hizo falta crearla. */
  numeroDestino: number | null;
  /** Cuántos cargos se anularon con la cuenta. */
  anulados: number;
}

/**
 * EL MOTIVO QUE ESCRIBE EL SISTEMA cuando se anula una cuenta vacía.
 *
 * La base exige motivo para toda cuenta anulada
 * (`vta_cuentas_anulada_con_motivo`, migración 294) y tiene razón: una
 * cuenta anulada sin motivo es la fila que nadie puede explicar después.
 *
 * Pero a quien anula una cuenta en CERO no se le pide que escriba nada:
 * no hay nada que explicar, y obligarlo a inventar un texto es lo que
 * llena la base de «asdf». Lo escribe el sistema, y dice exactamente lo
 * que pasó.
 */
export const MOTIVO_CUENTA_VACIA = "Cuenta sin cargos, anulada desde la caja";

/**
 * Anula una cuenta VACÍA: sin aprobación y sin motivo escrito.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ES OTRA FUNCIÓN Y NO UN PARÁMETRO DE `anularCuenta`
 * ---------------------------------------------------------------------
 *
 * Porque son dos actos distintos. Anular una cuenta CON CARGOS deshace
 * una venta: hay que decir por qué, hace falta el permiso `caja.anular`
 * y queda la discusión de qué pasa con los cargos de la atención. Anular
 * una cuenta EN CERO no deshace nada —no hay nada— y pedir aprobación
 * para eso es hacerle perder el tiempo a dos personas.
 *
 * Un parámetro `sinMotivo` en la función de siempre habría sido una
 * puerta: el día que alguien lo pasara por error, una venta real se
 * anularía sin que nadie la explique. Acá la puerta no existe, porque
 * esta función **comprueba que la cuenta esté vacía** y no hay forma de
 * decirle que no lo compruebe.
 *
 * SE ANULA, NO SE BORRA. `descartarCuentaVacia` existe y BORRA la fila
 * —para que el número vuelva a estar libre—; esto deja la cuenta en
 * `anulada` con quién y cuándo, que es lo que se pidió. Son dos cosas
 * distintas y las dos tienen su lugar: descartar es «me equivoqué al
 * abrirla hace diez segundos», anular es «esta cuenta existió y se
 * cierra sin cobrar».
 */
export async function anularCuentaVacia(
  db: PoolClient,
  tenantId: string,
  cuentaId: string,
  personaId: string | null
): Promise<{ numero: number }> {
  const c = await db.query<{ numero: number; estado: string }>(
    `SELECT numero, estado FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`,
    [cuentaId, tenantId]
  );
  if (c.rowCount === 0) throw new NoSePuedeAnular("Esa cuenta no existe.");
  if (c.rows[0].estado !== "abierta") {
    throw new NoSePuedeAnular(
      `La cuenta #${c.rows[0].numero} está ${c.rows[0].estado}: solo se anula una cuenta abierta.`
    );
  }

  // LA MISMA DEFINICIÓN DE «VACÍA» QUE AL DESCARTAR, y por el mismo
  // motivo: de una cuenta cuelgan seis tablas, y «no tiene cargos» no
  // alcanza. Un presupuesto o una oportunidad apuntando a esta cuenta la
  // vuelven una cuenta con historia.
  const atada = await db.query<{ que: string; n: string }>(
    `SELECT 'cargos' AS que, count(*)::text AS n FROM vta_cargos
       WHERE cuenta_id = $1 AND anulado_en IS NULL
     UNION ALL SELECT 'cobros', count(*)::text FROM vta_cobros
       WHERE cuenta_id = $1 AND estado = 'aplicado'
     UNION ALL SELECT 'presupuestos', count(*)::text FROM vta_presupuestos WHERE cuenta_id = $1
     UNION ALL SELECT 'ventas provisionales', count(*)::text FROM vta_provisionales
        WHERE cuenta_id = $1
     UNION ALL SELECT 'oportunidades', count(*)::text FROM crm_oportunidades WHERE cuenta_id = $1
     UNION ALL SELECT 'inscripciones', count(*)::text FROM fid_inscripciones
        WHERE convertida_cuenta_id = $1`,
    [cuentaId]
  );
  const conAlgo = atada.rows.filter((f) => Number(f.n) > 0);
  if (conAlgo.length > 0) {
    throw new NoSePuedeAnular(
      `La cuenta #${c.rows[0].numero} no está vacía: tiene ` +
        conAlgo.map((f) => `${f.n} ${f.que}`).join(", ") +
        ". Una cuenta con algo adentro se anula por el camino de siempre, con su motivo."
    );
  }

  await db.query(
    `UPDATE vta_cuentas
        SET estado = 'anulada', anulada_en = now(), anulada_por = $2,
            anulacion_motivo = $3
      WHERE id = $1 AND tenant_id = $4`,
    [cuentaId, personaId, MOTIVO_CUENTA_VACIA, tenantId]
  );
  return { numero: c.rows[0].numero };
}

/**
 * Anula una cuenta abierta.
 *
 * EL MOTIVO ES OBLIGATORIO y lo valida también la base
 * (`vta_cuentas_anulada_con_motivo`, migración 294). Acá se valida antes
 * para poder dar un mensaje en castellano en vez de una violación de
 * CHECK.
 */
export async function anularCuenta(
  db: PoolClient,
  tenantId: string,
  cuentaId: string,
  datos: { motivo: string; personaId: string | null }
): Promise<CuentaAnulada> {
  const motivo = (datos.motivo ?? "").trim();
  if (motivo.length < 5) {
    throw new NoSePuedeAnular(
      "Escriba por qué se anula la cuenta: es lo que va a leer quien revise la caja."
    );
  }

  const resumen = await resumenParaAnular(db, tenantId, cuentaId);
  if (!resumen.sePuede) throw new NoSePuedeAnular(resumen.motivoNo!);

  // 1. LOS CARGOS DE ATENCIÓN SE MUDAN. Ver el comentario de arriba: el
  //    trabajo clínico se hizo y hay que poder cobrarlo.
  let mudados = 0;
  let numeroDestino: number | null = null;
  if (resumen.cargosDeAtencion > 0) {
    const vieja = await db.query<{ propietario_id: string | null; cliente_nombre: string | null }>(
      `SELECT propietario_id, cliente_nombre FROM vta_cuentas WHERE id = $1`,
      [cuentaId]
    );
    // LA CUENTA NUEVA SE ABRE CON `abrirCuenta`, no con un INSERT propio.
    //
    // `vta_cuentas.numero` es NOT NULL sin default: lo asigna `abrirCuenta`
    // y es el UNICO camino que lo hace --que es justamente lo que pedía la
    // §7 del mismo prompt, «si hay dos caminos que asignan número, que
    // quede uno solo»--. Mi primer intento fue un INSERT a mano y reventó
    // con un NOT NULL, que es exactamente el aviso de que estaba
    // construyendo el segundo camino.
    const destino = await abrirCuenta(db, tenantId, {
      propietarioId: vieja.rows[0]?.propietario_id ?? undefined,
    });
    numeroDestino = destino.numero;
    const movidos = await db.query(
      `UPDATE vta_cargos SET cuenta_id = $1
        WHERE cuenta_id = $2 AND origen = 'atencion' AND anulado_en IS NULL`,
      [destino.id, cuentaId]
    );
    mudados = movidos.rowCount ?? 0;
  }

  // 2. LO QUE QUEDA SE ANULA CON LA CUENTA, Y EL PRODUCTO VUELVE AL LOTE.
  //
  //    Son los cargos de mostrador: nacieron acá y acá se van.
  //
  //    D-046 (19/12): hasta hoy esto era un `UPDATE` que marcaba
  //    `anulado_en` y nada más. Quitar UNA línea sí devolvía el producto
  //    --`quitarLinea` pasa por `devolverCargo`--, pero anular la cuenta
  //    ENTERA no, y `vta_cargos` no tiene ningún trigger que lo tapara.
  //    Como el stock sale cuando el producto se CARGA y no cuando se
  //    cobra, una cuenta anulada dejaba el lote descontado para siempre:
  //    el sistema creía que había menos de lo que había, el mínimo de
  //    bodega disparaba una compra que no hacía falta y la diferencia
  //    aparecía recién en el conteo físico.
  //
  //    AHORA PASA POR EL MISMO CAMINO QUE «QUITAR»: `devolverCargo` anula
  //    el cargo y, si tenía movimiento de inventario, repone al lote del
  //    que salió. Los que no movieron inventario --un servicio-- siguen
  //    anulándose igual, y eso lo decide `devolverCargo`, no esta función.
  const paraAnular = await db.query<{ id: string }>(
    `SELECT id FROM vta_cargos WHERE cuenta_id = $1 AND anulado_en IS NULL`,
    [cuentaId]
  );
  for (const c of paraAnular.rows) {
    await devolverCargo(db, tenantId, c.id, `Cuenta ${resumen.numero} anulada: ${motivo}`);
  }
  const anulados = { rowCount: paraAnular.rows.length };

  // 3. LA CUENTA. No se borra: el número es un consecutivo, y un hueco en
  //    un consecutivo es una pregunta sin respuesta para quien revisa.
  await db.query(
    `UPDATE vta_cuentas
        SET estado = 'anulada', anulada_en = now(), anulada_por = $2,
            anulacion_motivo = $3, cerrada_en = COALESCE(cerrada_en, now())
      WHERE id = $1 AND tenant_id = $4`,
    [cuentaId, datos.personaId, motivo, tenantId]
  );

  return {
    numero: resumen.numero,
    mudados,
    numeroDestino,
    anulados: anulados.rowCount ?? 0,
  };
}

export interface CuentaVaciaVieja {
  id: string;
  numero: number;
  dias: number;
  cliente: string | null;
}

/**
 * Las cuentas vacías de más de N días, para la acción masiva.
 *
 * SOLO VACÍAS Y SOLO ABIERTAS. La acción masiva existe para limpiar lo
 * que quedó de pruebas y de cobros a medio empezar, no para cerrar
 * cuentas con trabajo adentro: una por una es el camino para esas, con su
 * motivo escrito.
 *
 * Es la MISMA consulta que usa la anulación masiva, y por eso es una
 * función y no una consulta repetida en la ruta: la vista previa tiene que
 * mostrar exactamente lo que se va a anular. Dos consultas parecidas es la
 * forma de que la vista previa diga doce y se anulen trece.
 */
export async function cuentasVaciasViejas(
  db: PoolClient,
  tenantId: string,
  dias: number
): Promise<CuentaVaciaVieja[]> {
  const r = await db.query<{ id: string; numero: number; dias: string; cliente: string | null }>(
    `SELECT c.id, c.numero,
            floor(EXTRACT(EPOCH FROM (now() - c.abierta_en)) / 86400)::text AS dias,
            c.cliente_nombre AS cliente
       FROM vta_cuentas c
      WHERE c.tenant_id = $1
        AND c.estado = 'abierta'
        AND c.abierta_en < now() - ($2::int || ' days')::interval
        AND NOT EXISTS (SELECT 1 FROM vta_cargos g WHERE g.cuenta_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM vta_cobros b WHERE b.cuenta_id = c.id)
      ORDER BY c.abierta_en`,
    [tenantId, dias]
  );
  return r.rows.map((f) => ({
    id: f.id,
    numero: Number(f.numero),
    dias: Number(f.dias),
    cliente: f.cliente,
  }));
}

/**
 * Anula de una vez las cuentas vacías de más de N días.
 *
 * Reusa `anularCuenta` en vez de un UPDATE masivo: así el motivo, la
 * auditoría y las validaciones son exactamente las mismas que cuando se
 * anula una sola. Un camino rápido que se salta las reglas del camino
 * normal es la forma de que las dos se separen con el tiempo.
 */
export async function anularCuentasVaciasViejas(
  db: PoolClient,
  tenantId: string,
  datos: { dias: number; motivo: string; personaId: string | null }
): Promise<{ anuladas: number[]; motivo: string }> {
  const candidatas = await cuentasVaciasViejas(db, tenantId, datos.dias);
  const motivo =
    (datos.motivo ?? "").trim() ||
    `Cuenta vacía de más de ${datos.dias} día(s), anulada en limpieza.`;
  const anuladas: number[] = [];
  for (const c of candidatas) {
    const r = await anularCuenta(db, tenantId, c.id, { motivo, personaId: datos.personaId });
    anuladas.push(r.numero);
  }
  return { anuladas, motivo };
}
