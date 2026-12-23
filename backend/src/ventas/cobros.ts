import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { conAlcanceTenant } from "../alcanceTenant";
import { actividadParaEmitir } from "../facturacion/actividades";
import { emitir } from "../facturacion/emision";
import { comoSeDocumentaLaVenta } from "../facturacion/bloqueoEmision";
import { DocumentoVenta } from "../facturacion/tipos";
import { tipoDeCambioDelDia } from "./caja";
import { desgloseDeIva, lineasParaFacturar, totalDeCuenta } from "./cuentas";
import { devolucionDeLaCuenta, politicaDeDevolucion } from "./devolucionIva";
import { comisionVigente, costoDelCobro, MEDIO_TARJETA } from "./comisionesTarjeta";
import {
  Deudor,
  aplicarAnticipos,
  deudorCliente,
  revisarVentaACredito,
  saldoAFavor,
} from "./credito";
import { EleccionReceptor, resolverReceptor } from "../facturacion/perfilesFacturacion";

// ---------------------------------------------------------------------
// COBROS.
//
// Un cobro paga una cuenta, total o parcialmente, y puede combinar
// varios medios (pago mixto). El comprobante lo emite el facturador por
// su API; acá queda la referencia.
//
// DÓLARES. El cliente entrega dólares, el sistema los convierte al tipo
// del día y **el vuelto se da en colones**, que es como cobra la
// clínica. Por eso cada medio guarda su moneda, su tipo de cambio y su
// equivalente en colones: el arqueo necesita los dólares por separado
// (se cuentan dólares) y el total de la cuenta necesita los colones.
//
// EL TIPO DE CAMBIO SE CONGELA EN EL COBRO. Guardarlo en la fila y no
// mirarlo después significa que un cobro de la semana pasada sigue
// diciendo a cuánto se convirtió, aunque hoy el dólar esté en otro
// valor.
//
// EL ORDEN: primero se emite el comprobante, después se registra el
// cobro. Si se registrara primero y la emisión fallara, habría dinero
// cobrado sin comprobante y nadie lo notaría hasta el cierre.
// ---------------------------------------------------------------------

export interface MedioCobro {
  /** Código de Hacienda (Nota 6) o `anticipo`/`credito`. */
  medio: string;
  /**
   * EL BANCO Y EL TIPO DE TARJETA (prompt 08b, A4).
   *
   * Sin esto no hay forma de saber cuánto se queda el banco: la comisión
   * es distinta por banco y por débito o crédito, y es el costo
   * financiero que la rentabilidad del 10 necesita.
   *
   * Opcionales a propósito: una clínica que no cargó sus comisiones
   * sigue cobrando con tarjeta igual, y el cobro queda sin el dato en
   * vez de no poder hacerse.
   */
  banco?: string | null;
  tipoTarjeta?: "debito" | "credito" | null;
  marcaTarjeta?: string | null;
  moneda?: string;
  /** Lo que entrega el cliente, en SU moneda. */
  monto: number;
  referencia?: string;
}

export interface SolicitudCobro {
  cuentaId: string;
  sesionId: string;
  medios: MedioCobro[];
  /**
   * A NOMBRE DE QUIÉN SALE LA FACTURA (sección 3 bis del prompt 08).
   *
   * Las cuatro opciones las resuelve `resolverReceptor`, el mismo punto
   * único que usa la pantalla "Emitir" del facturador: el dueño, un
   * perfil guardado de ese cliente, cualquier cliente o perfil
   * existente, o uno nuevo. Sin elección se usa `receptor` tal como
   * venga (lo que ya hacía), y sin ninguno de los dos sale tiquete.
   */
  eleccionReceptor?: EleccionReceptor;
  /** `01` factura (exige receptor identificado) o `04` tiquete. */
  tipoComprobante?: "01" | "04";
  /**
   * LA MONEDA DEL COMPROBANTE. Por defecto colones, "salvo que el
   * cliente pida factura en dólares" (prompt 08, §3).
   *
   * Es independiente de la moneda con la que PAGA: se puede pagar en
   * colones una factura en dólares y al revés. Los montos del
   * comprobante se convierten con el tipo de cambio del día, el mismo
   * que usa el arqueo, y ese tipo queda guardado en el comprobante —
   * Hacienda lo exige y además es lo que hace la factura reconstruible.
   */
  monedaComprobante?: string;
  /** Para una venta a crédito: condición 02 o 10, con su plazo. */
  condicionVenta?: string;
  plazoCreditoDias?: number;
  receptor?: DocumentoVenta["receptor"];
  observaciones?: string;
  personaId?: string;
  /**
   * Con qué actividad económica emitir, cuando quien cobra la elige en
   * la pantalla (prompt 09b, B1). Sin esto, la resuelve la regla de la
   * línea de negocio y después la predeterminada del emisor.
   */
  codigoActividad?: string;
}

export interface ResultadoCobro {
  cobroId: string;
  total: number;
  recibidoCrc: number;
  vueltoCrc: number;
  /**
   * El IVA del 4 % que no se le cobró al cliente por pagar con tarjeta
   * (Ley 9635 art. 11), y por qué dio eso. La pantalla lo muestra y el
   * tiquete lo imprime.
   */
  ivaDevuelto: number;
  motivoDevolucion?: string;
  comprobanteId?: string;
  consecutivo?: string;
  estadoComprobante?: string;
  /**
   * El número del documento interno, cuando «Enviar comprobantes a
   * Hacienda» está apagado y por lo tanto NO hay comprobante. Es lo que
   * la caja imprime y con lo que la clínica nombra esa venta.
   */
  documentoInternoNumero?: number;
}

/** Los dos medios que NO son de Hacienda: saldan sin entregar dinero. */
const MEDIOS_INTERNOS = new Set(["anticipo", "credito"]);

/**
 * Cobra una cuenta.
 *
 * `db` es la transacción de quien llama **solo para leer y escribir el
 * cobro**: la emisión del comprobante abre sus propias transacciones
 * cortas (habla con Hacienda y no puede hacerlo con una transacción
 * sostenida). Por eso recibe también `tenantId`.
 */
export async function cobrar(
  db: PoolClient,
  tenantId: string,
  s: SolicitudCobro
): Promise<ResultadoCobro> {
  if (s.medios.length === 0) throw new Error("Un cobro necesita al menos un medio de pago.");

  const cuenta = await db.query<{
    estado: string;
    propietario_id: string | null;
    cliente_nombre: string | null;
  }>(`SELECT estado, propietario_id, cliente_nombre FROM vta_cuentas WHERE id = $1`, [s.cuentaId]);
  if (cuenta.rows.length === 0) throw new Error(`No existe la cuenta ${s.cuentaId}.`);
  if (cuenta.rows[0].estado === "anulada") throw new Error("Esa cuenta está anulada.");

  const totales = await totalDeCuenta(db, s.cuentaId);
  if (totales.saldo <= 0) {
    throw new Error("Esa cuenta ya está cobrada por completo.");
  }

  // --- A nombre de quién sale ---------------------------------------
  //
  // El receptor se resuelve ACÁ, antes de emitir, porque de él depende
  // quién es el deudor si la venta es a crédito.
  const resuelto = s.eleccionReceptor
    ? await resolverReceptor(db, tenantId, s.eleccionReceptor, cuenta.rows[0].propietario_id)
    : null;
  const receptorFinal = resuelto?.receptor ?? s.receptor;
  // El deudor por defecto es el dueño de la cuenta: es quien debe
  // cuando la factura sale a su nombre, que es el caso común.
  const deudor: Deudor | null =
    resuelto?.deudor ??
    (cuenta.rows[0].propietario_id ? deudorCliente(cuenta.rows[0].propietario_id) : null);

  // El saldo a favor pertenece a quien paga, no a la cuenta.
  const deudorDelAnticipo = deudor ?? deudorCliente(cuenta.rows[0].propietario_id ?? "");


  // --- Convertir cada medio a colones -------------------------------
  const convertidos: Array<MedioCobro & { tipoCambio: number; montoCrc: number; esFiscal: boolean }> =
    [];
  for (const m of s.medios) {
    if (!(m.monto > 0)) throw new Error(`El monto de ${m.medio} tiene que ser mayor que cero.`);
    const moneda = m.moneda ?? "CRC";
    const tipoCambio = moneda === "CRC" ? 1 : await tipoDeCambioDelDia(db, tenantId, moneda);
    if (m.medio === "02" && !m.referencia?.trim()) {
      throw new Error(
        "Un cobro con tarjeta lleva el número de autorización del datáfono: es lo que permite conciliar contra el cierre del BAC."
      );
    }
    if (m.medio === "06" && !m.referencia?.trim()) {
      throw new Error("Un cobro por SINPE Móvil lleva su número de referencia.");
    }
    convertidos.push({
      ...m,
      moneda,
      tipoCambio,
      montoCrc: Math.round(m.monto * tipoCambio * 100) / 100,
      esFiscal: !MEDIOS_INTERNOS.has(m.medio),
    });
  }

  // --- EL CRÉDITO SE VALIDA ACÁ, ANTES QUE NADA FISCAL --------------
  //
  // Las cinco validaciones viven en `revisarVentaACredito` y las
  // comparte con la vista previa de la pantalla, así que el aviso que
  // el cajero ve antes de apretar y el error que recibe si aprieta
  // igual son el mismo texto. Ver el bloque largo de `credito.ts`.
  //
  // VA ANTES DEL COMPROBANTE a propósito: mientras no se llamaba,
  // pasarse del límite moría más adelante con «La facturación
  // electrónica está bloqueada» —el mensaje correcto del paso
  // equivocado—, y quien cobraba no se enteraba nunca del problema real.
  const credito = await revisarVentaACredito(db, {
    deudor,
    medios: convertidos,
    condicionVenta: s.condicionVenta ?? "01",
  });
  if (!credito.ok) throw new Error(credito.motivo);

  // EL ANTICIPO SE VERIFICA Y SE CONSUME ACÁ.
  //
  // DEFECTO REAL QUE ESTO CIERRA: `anticipo` era un medio interno que
  // saldaba la cuenta sin mirar si el cliente tenía ese saldo a favor y
  // sin descontarlo. Es decir: se podía cerrar una cuenta con plata
  // imaginaria, emitir la factura, y el saldo a favor del cliente
  // quedaba intacto para volver a "usarlo" la próxima vez.
  const porAnticipo =
    Math.round(
      convertidos.filter((m) => m.medio === "anticipo").reduce((a, m) => a + m.montoCrc, 0) * 100
    ) / 100;
  if (porAnticipo > 0) {
    if (!cuenta.rows[0].propietario_id) {
      throw new Error(
        "Para pagar con anticipo la cuenta tiene que estar a nombre de un cliente: el saldo a favor es de alguien."
      );
    }
    // El saldo a favor es de QUIEN PAGA: si la empresa dejó un
    // anticipo, es el de la empresa. Por eso se mira el deudor y no el
    // dueño de la cuenta.
    const deAnticipo = deudorDelAnticipo;
    const disponible = await saldoAFavor(db, deAnticipo);
    if (porAnticipo > disponible + 0.01) {
      throw new Error(
        `Se quiere aplicar ${porAnticipo} de anticipo y el cliente tiene ${disponible} a favor.`
      );
    }
  }

  const recibidoCrc = Math.round(convertidos.reduce((a, m) => a + m.montoCrc, 0) * 100) / 100;

  // --- EL IVA QUE NO SE LE COBRA AL CLIENTE --------------------------
  //
  // Ley 9635 art. 11: las líneas de servicio de salud al 4 % pagadas con
  // tarjeta documentan su IVA y no se lo cobran. Va acá, con el reparto
  // de medios ya convertido a colones, porque de esto depende cuánto hay
  // que cobrar: el total baja en ese monto.
  //
  // La regla es la MISMA función que usa el comprobante electrónico
  // (`facturacion/calculo.ts`), así que el tiquete y la factura no se
  // pueden contradecir.
  const devolucion = await devolucionDeLaCuenta(
    db,
    tenantId,
    s.cuentaId,
    convertidos.map((m) => ({ medio: m.medio, montoCrc: m.montoCrc }))
  );
  const ivaDevuelto = devolucion.totalCrc;
  const saldoACobrar = Math.max(Math.round((totales.saldo - ivaDevuelto) * 100) / 100, 0);

  // Lo que se aplica a la cuenta nunca supera lo que hay que cobrar: si
  // el cliente entrega de más, la diferencia es vuelto, no un cobro
  // mayor.
  const aplicado = Math.min(recibidoCrc, saldoACobrar);
  const vueltoCrc = Math.round((recibidoCrc - aplicado) * 100) / 100;

  // Solo el efectivo da vuelto. Pagar 50 000 con tarjeta por una cuenta
  // de 30 000 no es "vuelto de 20 000": es un error de digitación.
  if (vueltoCrc > 0) {
    const efectivo = convertidos
      .filter((m) => m.medio === "01")
      .reduce((a, m) => a + m.montoCrc, 0);
    if (vueltoCrc > efectivo + 0.01) {
      throw new Error(
        `Se recibieron ${recibidoCrc} para un saldo de ${saldoACobrar}` +
          (ivaDevuelto > 0
            ? ` —${totales.saldo} menos ${ivaDevuelto} de IVA devuelto por pago con tarjeta—`
            : "") +
          `, y el vuelto de ${vueltoCrc} no sale del efectivo entregado (${efectivo}). Revisá los montos.`
      );
    }
  }

  // --- Emitir el comprobante ANTES de registrar el cobro ------------
  const esCredito = (s.condicionVenta ?? "01") !== "01";
  let comprobanteId: string | undefined;
  let consecutivo: string | undefined;
  let estadoComprobante: string | undefined;

  const lineas = await lineasParaFacturar(db, s.cuentaId);
  if (lineas.length === 0) throw new Error("La cuenta no tiene cargos: no hay nada que cobrar.");

  // Solo se factura la PRIMERA vez. Un pago parcial posterior no emite
  // otra factura por lo mismo: eso duplicaría el ingreso.
  const yaFacturada = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_cobros
      WHERE cuenta_id = $1 AND estado = 'aplicado' AND comprobante_id IS NOT NULL`,
    [s.cuentaId]
  );
  // ¿ESTA CLÍNICA MANDA COMPROBANTES A HACIENDA? (Miguel, 15/12 22:46)
  //
  // Si la clínica apagó el envío, la caja **ni siquiera lo intenta**: la
  // venta se cierra igual y se deja un documento interno con su propia
  // numeración. Es lo que destraba la marcha blanca, donde Medicavet
  // tiene que cobrar antes de empezar a facturar.
  //
  // Se distingue del bloqueo de la plataforma a propósito: ese sí tiene
  // que hacer fallar el cobro, porque existe cuando algo está mal. Lo
  // separa `apagadoPorLaClinica`, por el motivo escrito en la fila.
  //
  // Y NO ES RETROACTIVO: cuando se encienda el envío, estas ventas no se
  // mandan hacia atrás. Emitirlas después duplicaría el ingreso
  // declarado, porque el cobro ya quedó registrado en otro lado.
  // UNA SOLA PREGUNTA, TRES CAUSAS (18/12). Antes esto era
  // `apagadoPorLaClinica`, que solo reconocía el interruptor: con el
  // bloqueo de arranque de la Clínica Demo --o con el módulo de
  // facturación apagado, que ni se miraba-- la caja creía que había que
  // emitir, llamaba a Hacienda y el cobro entero fallaba con
  // «La facturación electrónica está bloqueada…». La venta no se
  // registraba, la caja no se movía, y quien cobraba se quedaba sin
  // poder cobrar.
  const comoDocumenta = await comoSeDocumentaLaVenta(tenantId);
  const envioApagado = comoDocumenta.documento === "interno";
  const hayQueFacturar = yaFacturada.rows[0].n === "0" && !envioApagado;
  let documentoInternoNumero: number | undefined;

  // -------------------------------------------------------------------
  // LO QUE SE FACTURA, SE CIERRA — D-025, opcion A (Miguel, 16/12)
  // -------------------------------------------------------------------
  //
  // El documento --comprobante electronico o documento interno-- se emite
  // por el TOTAL de la cuenta, y una sola vez. Asi que una cuenta que ya
  // tiene documento es una venta terminada: lo que el cliente no pago no
  // es «una cuenta todavia abierta», es una **cuenta por cobrar**.
  //
  // EL DEFECTO QUE ESTO CIERRA: dejar la cuenta abierta despues de
  // facturarla hacia que la siguiente visita de ese cliente cayera en la
  // misma cuenta --`cuentaAbiertaDe` reusa la que este abierta-- y sus
  // cargos se cobraran **sin comprobante**, porque facturar solo pasa la
  // primera vez. Medido con una sonda dentro de esta misma funcion:
  //
  //     yaFacturada=0  hayQueFacturar=true   -> emite la factura
  //     yaFacturada=1  hayQueFacturar=false  -> no emite nada
  //
  // ...las dos ventas en la misma cuenta.
  //
  // POR QUE SE RECHAZA EN VEZ DE PASAR EL RESTO A CREDITO SOLO: pasarlo
  // solo le daria credito a un cliente que puede no tenerlo habilitado, o
  // por encima de su limite, sin que nadie lo decida. El medio `credito`
  // existe justo para eso y pasa por las cinco validaciones de
  // `revisarVentaACredito`. Quien cobra elige: cobra el resto, o lo pone
  // en la cuenta del cliente.
  //
  // Y NO TOCA EL CASO NORMAL: un cobro que cubre el total --en efectivo,
  // tarjeta, mixto o entero a credito-- no ve esta validacion nunca.
  if (hayQueFacturar || (envioApagado && yaFacturada.rows[0].n === "0")) {
    const recibidoParaCerrar =
      Math.round(convertidos.reduce((a, m) => a + m.montoCrc, 0) * 100) / 100;
    // EL IVA DEVUELTO TAMBIÉN SALDA, aunque no sea plata.
    //
    // Se compara contra `saldoACobrar` y no contra `totales.saldo`: con
    // una devolución por pago con tarjeta, los medios suman MENOS que el
    // total de la cuenta a propósito --esa diferencia es el IVA que no se
    // le cobró al cliente-- y la venta no queda a medio cobrar por eso.
    // Sin esta distinción, toda venta de un servicio al 4 % pagada con
    // tarjeta se rechazaba pidiendo «₡2 000 que faltan».
    if (recibidoParaCerrar + 0.01 < saldoACobrar) {
      const falta = Math.round((saldoACobrar - recibidoParaCerrar) * 100) / 100;
      throw new Error(
        `Esta venta se va a facturar por el total (₡${totales.total}` +
          (ivaDevuelto > 0 ? `, menos ₡${ivaDevuelto} de IVA devuelto por pago con tarjeta` : "") +
          `) y los medios de pago suman ₡${recibidoParaCerrar}: faltan ₡${falta}. Una venta ` +
          `facturada no queda a medio cobrar. Cobrá el resto, o agregá ₡${falta} con el medio ` +
          `«a crédito» para que quede en la cuenta por cobrar del cliente.`
      );
    }
  }

  if (envioApagado && yaFacturada.rows[0].n === "0") {
    // `.total`, NO EL OBJETO (18/12). `totalDeCuenta` devuelve
    // `{neto, descuentos, impuesto, total, cobrado, saldo}` y acá se
    // pasaba entero a una columna `numeric`: Postgres respondía
    // «invalid input syntax for type numeric: "{"neto":…}"» y el
    // documento interno NUNCA se llegó a crear desde que se escribió,
    // el 15/12. No se vio porque el verificador de entonces comprobaba
    // el estado del interruptor, no el resultado del cobro.
    const totalDoc = (await totalDeCuenta(db, s.cuentaId)).total;
    // EL NÚMERO LO DA LA BASE, no el código: dos cobros simultáneos
    // calculándolo acá se llevarían el mismo, y el UNIQUE de la tabla es
    // lo único que lo impide de verdad.
    const doc = await db.query<{ numero: number }>(
      `INSERT INTO vta_documentos_internos
         (tenant_id, numero, cuenta_id, total, motivo, emitido_por)
       VALUES ($1, vta_siguiente_documento_interno($1), $2, $3, $4, $5)
       RETURNING numero`,
      [
        tenantId,
        s.cuentaId,
        totalDoc,
        // EL MOTIVO REAL, no uno fijo: ahora son tres --el módulo
        // apagado, un bloqueo de la plataforma o el interruptor-- y el
        // papel tiene que decir cuál, porque es lo que explica por qué
        // ese cliente no recibió una factura.
        comoDocumenta.porque ?? "La clínica no está emitiendo comprobantes electrónicos",
        s.personaId ?? null,
      ]
    );
    documentoInternoNumero = doc.rows[0].numero;
  }

  if (hayQueFacturar) {
    // SIN DATOS, TIQUETE. No es una degradación silenciosa: es lo que
    // el prompt pide, y la pantalla ya mostró qué falta para factura.
    const tipo = s.tipoComprobante ?? (receptorFinal?.identificacion ? "01" : "04");
    if (tipo === "01" && !receptorFinal?.identificacion) {
      throw new Error(
        "Para una factura hace falta la identificación del receptor. Elegí a quién se le factura, " +
          "cargale la identificación, o emití un tiquete."
      );
    }
    // El tipo de cambio del comprobante se resuelve ANTES de armarlo:
    // si la clínica no lo cargó hoy, se dice en vez de emitir una
    // factura en dólares con un tipo inventado.
    const monedaDoc = (s.monedaComprobante ?? "CRC").toUpperCase();
    let tipoCambioDoc = 1;
    if (monedaDoc !== "CRC") {
      tipoCambioDoc = await tipoDeCambioDelDia(db, tenantId, monedaDoc);
    }

    // LOS MONTOS DEL COMPROBANTE VAN EN SU MONEDA. Hacienda lee los
    // importes del XML en la moneda declarada y usa `TipoCambio` para
    // llevarlos a colones; poner el precio en colones con
    // CodigoMoneda=USD facturaría 520 veces el valor. Los cargos de la
    // cuenta están en colones, así que se dividen.
    const lineasEnMoneda =
      tipoCambioDoc === 1
        ? lineas
        : lineas.map((l) => ({
            ...l,
            precioUnitario: Math.round((Number(l.precioUnitario) / tipoCambioDoc) * 100000) / 100000,
            descuentos: l.descuentos?.map((d) => ({
              ...d,
              monto: Math.round((Number(d.monto) / tipoCambioDoc) * 100000) / 100000,
            })),
          }));

    // CON QUÉ ACTIVIDAD ECONÓMICA SALE (prompt 09b, B1).
    //
    // Se resuelve ANTES de armar el documento: si la cuenta mezcla dos
    // actividades, `actividadParaEmitir` lanza y el cobro se detiene sin
    // haber emitido nada. Es lo correcto: un comprobante admite una sola
    // actividad y emitir con cualquiera de las dos dejaría la mitad de
    // la venta declarada donde no va.
    const actividad = await conAlcanceTenant(tenantId, async (db2) => {
      const e = await db2.query<{ id: string }>(
        `SELECT id FROM fact_emisores WHERE tenant_id = $1 LIMIT 1`,
        [tenantId]
      );
      if (e.rows.length === 0) {
        // Sin emisor no hay facturación electrónica habilitada, y el
        // cobro sigue su camino sin comprobante: no es asunto de esta
        // función decidirlo.
        return null;
      }
      return actividadParaEmitir(db2, tenantId, e.rows[0].id, {
        lineasNegocio: lineas.map((l) => l.lineaNegocio ?? null),
        actividadElegida: s.codigoActividad,
      });
    });

    const documento: DocumentoVenta = {
      tipoComprobante: tipo,
      codigoActividad: actividad?.codigo,
      moneda: monedaDoc,
      tipoCambio: tipoCambioDoc,
      condicionVenta: s.condicionVenta ?? "01",
      plazoCreditoDias: esCredito ? s.plazoCreditoDias : undefined,
      receptor: receptorFinal,
      // `receptor_propietario_id` significa "el receptor ES este
      // cliente", así que cuando el receptor es un perfil va NULL.
      //
      // La primera versión guardaba acá el dueño de la cuenta "para no
      // perder el vínculo", y el efecto fue que la factura de la
      // empresa aparecía ADEMÁS en la cuenta corriente del dueño: la
      // misma deuda cobrada a dos personas. El vínculo con el dueño ya
      // existe por otro lado y no se perdió: el cobro apunta a la
      // cuenta, y la cuenta es del dueño.
      receptorPropietarioId: deudor?.tipo === "cliente" ? deudor.id : undefined,
      receptorPerfilId: resuelto?.perfilId,
      observaciones: s.observaciones,
      lineas: lineasEnMoneda,
      // Los medios que van al XML son los FISCALES. El anticipo y el
      // crédito no son medios de pago de Hacienda.
      //
      // Y van por lo APLICADO, no por lo entregado: con dos o más
      // medios Hacienda valida que la suma dé exactamente el total del
      // comprobante, y el vuelto no es parte de la factura. El vuelto
      // se descuenta del EFECTIVO, que es de donde sale físicamente —
      // ya se comprobó más arriba que alcanza.
      mediosPago: (() => {
        const fiscales = convertidos.filter((m) => m.esFiscal);
        if (fiscales.length === 0) return [{ codigo: "99", otro: "Saldo a favor del cliente" }];

        let porDescontar = vueltoCrc;
        const declarados = fiscales.map((m) => {
          let monto = m.montoCrc;
          if (m.medio === "01" && porDescontar > 0) {
            const quita = Math.min(monto, porDescontar);
            monto = Math.round((monto - quita) * 100) / 100;
            porDescontar = Math.round((porDescontar - quita) * 100) / 100;
          }
          // En la moneda del COMPROBANTE: Hacienda valida que los
          // medios sumen su total, y ese total está en dólares cuando
          // la factura es en dólares.
          return {
            codigo: m.medio,
            monto:
              tipoCambioDoc === 1
                ? monto
                : Math.round((monto / tipoCambioDoc) * 100000) / 100000,
          };
        });

        // Un medio que quedó en cero tras el vuelto no se declara: el
        // cliente pagó 20 000 en efectivo por 12 204 y el resto es
        // vuelto, no un medio de pago de cero.
        const conMonto = declarados.filter((d) => d.monto > 0);
        if (conMonto.length === 1) return [{ codigo: conMonto[0].codigo }];
        return conMonto;
      })(),
      // LA POLÍTICA DE LA CLÍNICA VIAJA CON EL DOCUMENTO. El facturador
      // vuelve a calcular la devolución con la misma regla; si no la
      // recibiera usaría la de omisión, y podría declararle a Hacienda un
      // IVA devuelto distinto del que la caja no cobró.
      devolucionIva: await politicaDeDevolucion(db, tenantId),
      claveIdempotencia: `cuenta:${s.cuentaId}`,
    };

    const emitido = await emitir(tenantId, documento);
    comprobanteId = emitido.comprobanteId;
    consecutivo = emitido.consecutivo;
    estadoComprobante = emitido.estado;
  }

  // --- Registrar el cobro -------------------------------------------
  const c = await db.query<{ id: string }>(
    `INSERT INTO vta_cobros (tenant_id, cuenta_id, sesion_id, cobrado_por, total, vuelto_crc,
                             comprobante_id, iva_devuelto)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      tenantId,
      s.cuentaId,
      s.sesionId,
      s.personaId ?? null,
      aplicado,
      vueltoCrc,
      comprobanteId ?? null,
      ivaDevuelto,
    ]
  );
  const cobroId = c.rows[0].id;

  // EL DOCUMENTO INTERNO APUNTA A SU COBRO — D-047.
  //
  // Va acá y no en el INSERT de arriba porque el documento se crea ANTES
  // que el cobro --necesita el total de la cuenta y el número de la
  // base--, así que el id del cobro todavía no existía. Un UPDATE en la
  // misma transacción: o quedan los dos o no queda ninguno.
  //
  // `documentoInternoNumero` solo tiene valor cuando este cobro emitió el
  // documento; un segundo cobro parcial de la misma cuenta no lo toca.
  if (documentoInternoNumero !== undefined) {
    await db.query(
      `UPDATE vta_documentos_internos SET cobro_id = $1
        WHERE tenant_id = $2 AND numero = $3`,
      [cobroId, tenantId, documentoInternoNumero]
    );
  }

  // Consumido DESPUÉS de que el cobro existe: si la emisión del
  // comprobante hubiera fallado, el anticipo del cliente seguiría
  // disponible.
  if (porAnticipo > 0) {
    await aplicarAnticipos(db, deudorDelAnticipo, Math.min(porAnticipo, aplicado));
  }

  for (const m of convertidos) {
    // LA COMISIÓN SE CONGELA ACÁ (prompt 08b, A4). Se calcula con la
    // vigente hoy y se guarda el número: cuando el banco renegocie,
    // este cobro tiene que seguir explicando su neto con la comisión
    // que le aplicaba, no con la nueva.
    const costo =
      m.medio === MEDIO_TARJETA
        ? costoDelCobro(
            m.montoCrc,
            await comisionVigente(db, tenantId, {
              banco: m.banco,
              tipoTarjeta: m.tipoTarjeta,
              marca: m.marcaTarjeta,
            })
          )
        : { comisionEstimada: null, netoEsperado: null, comisionId: null };

    await db.query(
      `INSERT INTO vta_cobro_medios (tenant_id, cobro_id, medio, es_fiscal, moneda, monto,
                                     tipo_cambio, monto_crc, referencia,
                                     banco, tipo_tarjeta, marca_tarjeta,
                                     comision_estimada, neto_esperado, comision_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        tenantId, cobroId, m.medio, m.esFiscal, m.moneda, m.monto, m.tipoCambio, m.montoCrc,
        m.referencia ?? null,
        m.medio === MEDIO_TARJETA ? m.banco ?? null : null,
        m.medio === MEDIO_TARJETA ? m.tipoTarjeta ?? null : null,
        m.medio === MEDIO_TARJETA ? m.marcaTarjeta ?? null : null,
        costo.comisionEstimada, costo.netoEsperado, costo.comisionId,
      ]
    );
  }

  // LA CUENTA SE CIERRA SI QUEDO SALDADA **O SI SE FACTURO** (D-025).
  //
  // Las dos condiciones dicen lo mismo desde dos lados, y estan las dos a
  // proposito: la validacion de mas arriba garantiza que una cuenta
  // facturada quede saldada, y esta garantiza que, si alguna vez esa
  // validacion se saltara, la cuenta igual no quede abierta para
  // tragarse los cargos de la proxima visita. Una de las dos sobra
  // mientras la otra funcione; ninguna sobra el dia que la otra falle.
  const despues = await totalDeCuenta(db, s.cuentaId);
  const seFacturo = !!comprobanteId || documentoInternoNumero !== undefined;
  if (despues.saldo <= 0.01 || seFacturo) {
    await db.query(
      `UPDATE vta_cuentas SET estado = 'cobrada', cerrada_en = now() WHERE id = $1`,
      [s.cuentaId]
    );
  }

  // CRM (prompt 03): el cobro y su comprobante, en la misma
  // transaccion. El cliente del evento es el DEUDOR cuando la venta fue
  // a credito a un perfil de facturacion, y el dueno de la cuenta en
  // cualquier otro caso: la linea de tiempo es de quien tiene la
  // relacion con la clinica.
  const clienteDelEvento =
    deudor?.tipo === "cliente" ? deudor.id : cuenta.rows[0].propietario_id;
  if (clienteDelEvento) {
    await registrarInteraccion(db, {
      tenantId,
      tipo: "cobro",
      propietarioId: clienteDelEvento,
      origenTabla: "vta_cobros",
      origenId: cobroId,
      personaId: s.personaId ?? null,
      resumen: `${aplicado.toFixed(2)} en ${convertidos.length} medio(s)`,
    });
    if (comprobanteId) {
      await registrarInteraccion(db, {
        tenantId,
        tipo: "comprobante_emitido",
        propietarioId: clienteDelEvento,
        origenTabla: "fact_comprobantes",
        origenId: comprobanteId,
        personaId: s.personaId ?? null,
        resumen: consecutivo ?? null,
      });
      if (estadoComprobante === "aceptado" || estadoComprobante === "rechazado") {
        await registrarInteraccion(db, {
          tenantId,
          tipo: estadoComprobante === "aceptado" ? "comprobante_aceptado" : "comprobante_rechazado",
          propietarioId: clienteDelEvento,
          origenTabla: "fact_comprobantes",
          origenId: comprobanteId,
          resumen: consecutivo ?? null,
        });
      }
    }
  }

  return {
    cobroId,
    total: aplicado,
    ivaDevuelto,
    motivoDevolucion: devolucion.motivo,
    recibidoCrc,
    vueltoCrc,
    comprobanteId,
    consecutivo,
    estadoComprobante,
    // CUANDO NO HAY COMPROBANTE, HAY DOCUMENTO INTERNO. La pantalla
    // necesita el número para imprimirlo y para nombrar la venta; sin
    // esto, con el envío apagado el cobro vuelve sin nada que mostrar.
    documentoInternoNumero,
  };
}

/**
 * Lo que hay que mostrar en el tiquete térmico de un cobro.
 *
 * Una sola consulta y un solo tipo: el tiquete lo dibuja el navegador,
 * pero QUÉ dice lo decide el servidor. Si la pantalla lo armara, el
 * tiquete reimpreso podría decir algo distinto del original.
 */
export async function datosDeTiquete(db: PoolClient, cobroId: string) {
  const c = await db.query(
    // `co.cuenta_id` NO ESTABA, y de él dependía el desglose del IVA.
    //
    // DEFECTO REAL, encontrado el 23/12 por el verificador del IVA
    // devuelto: el desglose por tarifa se agregó el 20/12 con
    // `c.rows[0].cuenta_id ? await desgloseDeIva(...) : []`, y esa
    // columna nunca viajó en el SELECT. `undefined` es falso, así que el
    // desglose SIEMPRE salía vacío y el tiquete caía a la línea única
    // «Impuesto» de antes. Se veía bien: el tiquete seguía imprimiendo
    // un total correcto, solo que sin abrir el IVA por tarifa, que era
    // justamente lo que se había pedido.
    `SELECT co.id, co.cuenta_id, co.total, co.vuelto_crc, co.iva_devuelto, co.creado_en,
            cu.numero AS cuenta_numero, cu.cliente_nombre,
            per.nombre AS cajero,
            caja.nombre AS caja,
            cmp.clave, cmp.consecutivo, cmp.tipo_comprobante, cmp.estado AS estado_comprobante,
            cmp.total_impuesto, cmp.total_venta_neta, cmp.total_descuentos,
            cmp.total_comprobante, cmp.moneda AS moneda_comprobante, cmp.tipo_cambio,
            t.nombre AS clinica, t.logo_url,
            -- EL DOCUMENTO INTERNO, cuando la clínica tiene el envío a
            -- Hacienda apagado (pantallas de caja, 2/3).
            --
            -- SE ESCRIBÍA Y NO SE LEÍA EN NINGUNA PARTE: «cobrar» inserta
            -- la fila con su numeración propia desde el 15/12 y el
            -- tiquete nunca la mostró, así que el cajero entregaba un
            -- papel sin número y sin decir qué era. Un documento que no
            -- se puede entregar no sirve de nada.
            di.numero AS documento_interno_numero,
            di.motivo AS documento_interno_motivo,
            e.nombre AS emisor_nombre, e.numero_identificacion AS emisor_identificacion,
            e.ubicacion_otras_senas, e.telefono_numero, e.correo AS emisor_correo
       FROM vta_cobros co
       JOIN vta_sesiones_caja s ON s.id = co.sesion_id
       JOIN vta_cajas caja ON caja.id = s.caja_id
       LEFT JOIN vta_cuentas cu ON cu.id = co.cuenta_id
       LEFT JOIN personas per ON per.id = co.cobrado_por
       LEFT JOIN fact_comprobantes cmp ON cmp.id = co.comprobante_id
       LEFT JOIN tenants t ON t.id = co.tenant_id
       LEFT JOIN fact_emisores e ON e.tenant_id = co.tenant_id
       -- Por la CUENTA y no por el cobro: el documento interno se emite
       -- una vez por venta, y un segundo cobro parcial de la misma cuenta
       -- tiene que reimprimir ESE número, no quedarse sin ninguno.
       LEFT JOIN vta_documentos_internos di ON di.cuenta_id = co.cuenta_id
      WHERE co.id = $1`,
    [cobroId]
  );
  if (c.rows.length === 0) throw new Error(`No existe el cobro ${cobroId}.`);

  const medios = await db.query(
    `SELECT cm.medio, cm.moneda, cm.monto, cm.monto_crc, cm.referencia, mp.nombre AS medio_nombre
       FROM vta_cobro_medios cm
       LEFT JOIN fact_cat_medio_pago mp ON mp.codigo = cm.medio
      WHERE cm.cobro_id = $1`,
    [cobroId]
  );

  const lineas = c.rows[0].cuenta_numero
    ? await db.query(
        // EL `id` Y SI SALIO DEL INVENTARIO (pantallas de caja, 3/3).
        //
        // La devolucion se pide sobre UNA linea, asi que la pantalla
        // necesita su id; y solo se puede devolver lo que salio del
        // inventario --un servicio ya prestado se anula, no se devuelve--,
        // que es lo que dice `movimiento_id`.
        //
        // Van en esta consulta y no en una propia porque el tiquete ya es
        // la fuente unica de «que dice esta venta»: una segunda consulta
        // podria ofrecer para devolver una linea que el tiquete no
        // muestra.
        `SELECT id, descripcion, cantidad, precio_unitario, descuento,
                movimiento_id IS NOT NULL AS salio_del_inventario
           FROM vta_cargos
          WHERE cuenta_id = (SELECT cuenta_id FROM vta_cobros WHERE id = $1)
            AND anulado_en IS NULL
          ORDER BY creado_en`,
        [cobroId]
      )
    : { rows: [] };

  // EL TIQUETE TÉRMICO HABLA EN COLONES, porque es el documento de la
  // caja: las líneas salen de los cargos (colones) y el total, de lo que
  // se cobró (colones). Pero el neto, el impuesto y los descuentos salen
  // del COMPROBANTE, y el comprobante puede estar emitido en dólares.
  //
  // Con una factura en dólares eso daba un tiquete que decía
  // «Venta neta ₡0,48 · Impuesto ₡0,06 · TOTAL ₡282,50»: los dos
  // primeros eran dólares con el signo de colón. Se vio en el navegador,
  // no en la API. Acá se llevan a colones con el tipo de cambio del
  // propio comprobante, y la moneda de emisión se informa aparte.
  const cobro = c.rows[0];
  const tc = Number(cobro.tipo_cambio ?? 1) || 1;
  if (cobro.moneda_comprobante && cobro.moneda_comprobante !== "CRC") {
    for (const columna of ["total_venta_neta", "total_impuesto", "total_descuentos"]) {
      const valor = cobro[columna];
      if (valor !== null && valor !== undefined) {
        cobro[columna] = Math.round(Number(valor) * tc * 100) / 100;
      }
    }
  }

  // EL DESGLOSE DEL IVA, POR TARIFA (20/12). Sale de la cuenta y no del
  // comprobante: el tiquete tiene que mostrarlo también cuando la
  // clínica no factura --que es el caso de la marcha blanca y el de
  // Medicavet hoy--, y entonces no hay comprobante del que sacarlo.
  const desgloseIva = c.rows[0].cuenta_id
    ? await desgloseDeIva(db, c.rows[0].cuenta_id as string)
    : [];

  // EL IVA DEVUELTO SALE DEL COBRO, no de un recálculo.
  //
  // Reimprimir un tiquete tiene que dar el mismo papel que la primera
  // vez. Si acá se volviera a calcular con las políticas de HOY, un
  // tiquete de ayer reimpreso después de que el contador cambie la
  // política del pago mixto diría otro número que el que el cliente
  // tiene en la mano.
  cobro.iva_devuelto = Number(cobro.iva_devuelto ?? 0);

  return { cobro, medios: medios.rows, lineas: lineas.rows, desgloseIva };
}
