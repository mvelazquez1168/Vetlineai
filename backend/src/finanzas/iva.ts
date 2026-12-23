import { PoolClient } from "pg";
import { Periodo } from "../metricas/diccionario";
import { zonaDeLaClinica } from "../fecha";

// ---------------------------------------------------------------------
// IVA DEL PERÍODO — prompt 10b, §5.
//
// ES UN RESUMEN INFORMATIVO PARA EL CONTADOR, NO LA DECLARACIÓN. La
// declaración la presenta el contador en el sistema de Hacienda, y esta
// pantalla lo dice en letras grandes. Lo que hace es ahorrarle la parte
// mecánica: sumar el IVA de los comprobantes emitidos por tarifa, restar
// las notas de crédito y sumar el acreditable de los recibidos.
//
// ---------------------------------------------------------------------
// LO QUE ESTE RESUMEN **NO** HACE, Y HAY QUE SABERLO
// ---------------------------------------------------------------------
//
// · NO aplica proporcionalidad. Una clínica con ventas exentas no puede
//   acreditar el 100 % del IVA de sus compras, y el factor de
//   proporcionalidad es un cálculo anual con reglas propias. Acá se
//   informa el acreditable COMPLETO y la salvedad lo dice.
// · NO decide la condición del impuesto de cada compra: usa la que la
//   clínica declaró al aceptar el comprobante recibido (el mensaje de
//   aceptación ya lleva «condición del impuesto» y «monto a acreditar»),
//   que es el dato que el contador va a defender.
// · NO incluye comprobantes rechazados ni anulados.
// · NO prorratea nada por fecha de pago: el IVA se devenga con la
//   emisión, no con el cobro.
// ---------------------------------------------------------------------

export interface FilaPorTarifa {
  codigoTarifa: string;
  nombre: string;
  tarifaPct: number;
  /** Base imponible de las líneas con esa tarifa. */
  base: number;
  impuesto: number;
  comprobantes: number;
}

export interface ResumenIva {
  periodo: Periodo;
  ventas: {
    porTarifa: FilaPorTarifa[];
    impuestoFacturado: number;
    impuestoNotasCredito: number;
    /** Facturado menos notas de crédito: el IVA que se cobró de verdad. */
    impuestoNeto: number;
    /**
     * EL IVA QUE SE DOCUMENTÓ Y NO SE LE COBRÓ AL CLIENTE, por haber
     * pagado con tarjeta un servicio de salud al 4 % (Ley 9635 art. 11).
     *
     * Va aparte y NO restado del facturado: la clínica lo declara igual
     * —por eso está en `impuestoFacturado`— y después lo recupera ante
     * Hacienda. Restarlo acá haría declarar de menos y perder el
     * crédito.
     *
     * Sale de los COBROS de caja y no de los comprobantes, por la misma
     * razón que el tiquete: con el envío a Hacienda apagado no hay
     * comprobante del que sacarlo, y Medicavet está así hoy.
     */
    ivaDevueltoPorTarjeta: number;
    exento: number;
    exonerado: number;
  };
  compras: {
    comprobantes: number;
    totalComprobantes: number;
    impuestoTotal: number;
    /** Lo que la clínica declaró como acreditable al aceptar. */
    acreditable: number;
    sinAceptar: number;
  };
  diferenciaEstimada: number;
  /**
   * POR QUÉ EL IVA PUEDE DAR CERO TENIENDO VENTAS.
   *
   * Es nulo cuando el resumen sale de comprobantes de verdad. Cuando el
   * período no tiene ni un comprobante electrónico pero sí tiene ventas
   * cobradas, acá viene la explicación con los números: sin esto, la
   * pantalla muestra un ₡0 que se lee como «no se vendió nada».
   */
  sinComprobantes: {
    cuentas: number;
    cargos: number;
    montoVendido: number;
    cargosConTarifa: number;
  } | null;
  advertencias: string[];
  /** La fuente oficial: qué se confirmó y qué no. */
  fuenteOficial: string;
}

/** Los comprobantes de venta que cuentan, con el mismo criterio del 12. */
const ACEPTADOS = `f.estado IN ('aceptado', 'aceptado_parcial', 'enviado', 'en_cola')`;

export async function resumenIva(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<ResumenIva> {
  const porTarifa = await db.query<{
    codigo: string;
    nombre: string | null;
    tarifa: string | null;
    base: string;
    impuesto: string;
    comprobantes: number;
  }>(
    `SELECT COALESCE(li.codigo_tarifa_iva, '08') AS codigo,
            min(t.nombre) AS nombre,
            min(li.tarifa)::text AS tarifa,
            sum(CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END
                * COALESCE(l.base_imponible, l.subtotal, 0))::numeric(14,2)::text AS base,
            sum(CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END
                * COALESCE(li.monto, 0))::numeric(14,2)::text AS impuesto,
            count(DISTINCT f.id)::int AS comprobantes
       FROM fact_comprobantes f
       JOIN fact_comprobante_lineas l ON l.comprobante_id = f.id
       JOIN fact_linea_impuestos li ON li.linea_id = l.id
       LEFT JOIN fact_cat_tarifa_iva t ON t.codigo = li.codigo_tarifa_iva
      WHERE f.tenant_id = $1
        AND f.fecha_emision::date BETWEEN $2::date AND $3::date
        AND f.tipo_comprobante IN ('01', '03', '04')
        AND ${ACEPTADOS}
      GROUP BY 1
      ORDER BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  const totales = await db.query<{
    facturado: string;
    notas: string;
    exento: string;
    exonerado: string;
  }>(
    `SELECT COALESCE(sum(f.total_impuesto) FILTER (WHERE f.tipo_comprobante IN ('01','04')), 0)
              ::numeric(14,2)::text AS facturado,
            COALESCE(sum(f.total_impuesto) FILTER (WHERE f.tipo_comprobante = '03'), 0)
              ::numeric(14,2)::text AS notas,
            COALESCE(sum(CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END * f.total_exento), 0)
              ::numeric(14,2)::text AS exento,
            COALESCE(sum(CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END * f.total_exonerado), 0)
              ::numeric(14,2)::text AS exonerado
       FROM fact_comprobantes f
      WHERE f.tenant_id = $1
        AND f.fecha_emision::date BETWEEN $2::date AND $3::date
        AND f.tipo_comprobante IN ('01', '03', '04')
        AND ${ACEPTADOS}`,
    [tenantId, p.desde, p.hasta]
  );

  const compras = await db.query<{
    comprobantes: number;
    total: string;
    impuesto: string;
    acreditable: string;
    sin_aceptar: number;
  }>(
    `SELECT count(*)::int AS comprobantes,
            COALESCE(sum(r.total_comprobante), 0)::numeric(14,2)::text AS total,
            COALESCE(sum(r.total_impuesto), 0)::numeric(14,2)::text AS impuesto,
            COALESCE(sum(r.mensaje_monto_impuesto_acreditar), 0)::numeric(14,2)::text AS acreditable,
            count(*) FILTER (WHERE r.mensaje_tipo IS NULL)::int AS sin_aceptar
       FROM fact_recibidos r
      WHERE r.tenant_id = $1
        AND r.fecha_emision::date BETWEEN $2::date AND $3::date
        AND r.receptor_es_la_clinica
        AND (r.mensaje_tipo IS NULL OR r.mensaje_tipo IN ('01', '02'))`,
    [tenantId, p.desde, p.hasta]
  );

  // ¿HAY VENTAS AUNQUE NO HAYA COMPROBANTES?
  //
  // Medicavet contesta que sí: 21 381 cuentas cobradas, 49 050 cargos, y
  // CERO comprobantes electrónicos, porque sus ventas se cargaron desde
  // Digital Vet y la facturación electrónica todavía no está encendida.
  // El resumen daba ₡0 y no decía por qué, que es lo que se reportó como
  // «el IVA del período sale en cero».
  //
  // No se calcula un IVA a partir de las ventas: los cargos importados no
  // traen tarifa (0 de 49 050 la tienen), así que cualquier número saldría
  // de suponer una tarifa que nadie declaró. Lo que corresponde es decir
  // que el dato no existe, y con cuántas ventas quedaron afuera.
  const ventasSinComprobante = await db.query<{
    cuentas: number;
    cargos: number;
    monto: string;
    con_tarifa: number;
  }>(
    `SELECT count(DISTINCT c.id)::int AS cuentas,
            count(g.id)::int AS cargos,
            COALESCE(sum(g.precio_unitario * g.cantidad), 0)::numeric(14,2)::text AS monto,
            count(g.id) FILTER (WHERE g.codigo_tarifa_iva IS NOT NULL)::int AS con_tarifa
       FROM vta_cuentas c
       JOIN vta_cargos g ON g.cuenta_id = c.id
      WHERE c.tenant_id = $1
        AND c.estado <> 'anulada'
        AND (COALESCE(c.cerrada_en, c.abierta_en) AT TIME ZONE $4)::date
            BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta, await zonaDeLaClinica(db, tenantId)]
  );

  // EL IVA DEVUELTO DEL PERÍODO, de los cobros de caja.
  //
  // Por la fecha del cobro y en la zona de la clínica, igual que las
  // ventas sin comprobante de más arriba: un cobro de las 6 p. m. del 31
  // no puede caer en el mes siguiente porque UTC diga otra cosa.
  const devuelto = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(co.iva_devuelto), 0)::numeric(14,2)::text AS total
       FROM vta_cobros co
      WHERE co.tenant_id = $1
        AND co.estado = 'aplicado'
        AND (co.creado_en AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta, await zonaDeLaClinica(db, tenantId)]
  );

  const facturado = Number(totales.rows[0].facturado);
  const notas = Number(totales.rows[0].notas);
  const neto = Math.round((facturado - notas) * 100) / 100;
  const acreditable = Number(compras.rows[0].acreditable);
  const sinAceptar = compras.rows[0].sin_aceptar;

  const advertencias = [
    "Este resumen NO es la declaración. La declaración del IVA la presenta el contador en el " +
      "sistema de Hacienda, y es él quien decide qué es acreditable.",
    "No se aplica proporcionalidad: si la clínica tiene ventas exentas, el IVA acreditable de sus " +
      "compras puede ser menor al que se muestra acá. El factor de proporcionalidad es un cálculo " +
      "anual con reglas propias.",
    "El IVA se imputa a la fecha de emisión del comprobante, no a la del cobro.",
    "La declaración vigente es el formulario 150 (IVA01), mensual, en TRIBU-CR: el D-104 de ATV " +
      "dejó de usarse el 6 de octubre de 2025.",
  ];
  if (sinAceptar > 0) {
    advertencias.push(
      `${sinAceptar} comprobante(s) recibido(s) todavía no tienen mensaje de aceptación: su IVA no ` +
        `entra en el acreditable hasta que se acepten, y el plazo para responderlos se vence.`
    );
  }
  const v = ventasSinComprobante.rows[0];
  const hayComprobantes = totales.rows[0].facturado !== "0.00" || (porTarifa.rowCount ?? 0) > 0;
  const sinComprobantes =
    !hayComprobantes && v.cargos > 0
      ? {
          cuentas: v.cuentas,
          cargos: v.cargos,
          montoVendido: Number(v.monto),
          cargosConTarifa: v.con_tarifa,
        }
      : null;
  if (sinComprobantes) {
    advertencias.unshift(
      `EL IVA DA CERO PORQUE NO HAY COMPROBANTES, NO PORQUE NO HAYA VENTAS. En el período hay ` +
        `${sinComprobantes.cuentas.toLocaleString("es-CR")} venta(s) cobrada(s) por ` +
        `₡${Math.round(sinComprobantes.montoVendido).toLocaleString("es-CR")}, y ninguna factura ` +
        `electrónica emitida. ` +
        (sinComprobantes.cargosConTarifa === 0
          ? `Además, ninguno de los ${sinComprobantes.cargos.toLocaleString("es-CR")} renglones ` +
            `cobrados trae tarifa de IVA, así que el impuesto no se puede reconstruir desde la ` +
            `venta: habría que suponer una tarifa que nadie declaró. `
          : `${sinComprobantes.cargosConTarifa.toLocaleString("es-CR")} de ` +
            `${sinComprobantes.cargos.toLocaleString("es-CR")} renglones traen tarifa; el resto no. `) +
        `Este resumen vuelve a tener sentido cuando la facturación electrónica esté encendida y ` +
        `las ventas salgan con su comprobante.`
    );
  }

  const sumaPorTarifa = porTarifa.rows.reduce((s, f) => s + Number(f.impuesto), 0);
  if (Math.abs(sumaPorTarifa - neto) > 1) {
    advertencias.push(
      `La suma del IVA por tarifa (₡${Math.round(sumaPorTarifa).toLocaleString("es-CR")}) no coincide ` +
        `con el total de los comprobantes (₡${Math.round(neto).toLocaleString("es-CR")}). ` +
        `Hay líneas sin impuesto desglosado: el detalle muestra cuáles.`
    );
  }

  return {
    periodo: p,
    ventas: {
      porTarifa: porTarifa.rows.map((f) => ({
        codigoTarifa: f.codigo,
        nombre: f.nombre ?? `Tarifa ${f.codigo}`,
        tarifaPct: Number(f.tarifa ?? 0),
        base: Number(f.base),
        impuesto: Number(f.impuesto),
        comprobantes: f.comprobantes,
      })),
      impuestoFacturado: facturado,
      impuestoNotasCredito: notas,
      impuestoNeto: neto,
      ivaDevueltoPorTarjeta: Number(devuelto.rows[0].total),
      exento: Number(totales.rows[0].exento),
      exonerado: Number(totales.rows[0].exonerado),
    },
    compras: {
      comprobantes: compras.rows[0].comprobantes,
      totalComprobantes: Number(compras.rows[0].total),
      impuestoTotal: Number(compras.rows[0].impuesto),
      acreditable,
      sinAceptar,
    },
    diferenciaEstimada: Math.round((neto - acreditable) * 100) / 100,
    sinComprobantes,
    advertencias,
    fuenteOficial: FUENTE_OFICIAL,
  };
}

// ---------------------------------------------------------------------
// LA FUENTE OFICIAL: QUÉ SE CONFIRMÓ Y QUÉ NO (§5 del prompt).
//
// LO QUE SE CONFIRMÓ, en documentos del propio Ministerio de Hacienda
// (hacienda.go.cr), consultados el 30 de noviembre de 2026:
//
//   · «Nueva codificación de declaraciones en TRIBU-CR» — el impuesto al
//     valor agregado del RÉGIMEN GENERAL se declara con el **formulario
//     150 (IVA01), de periodicidad MENSUAL**. El régimen agropecuario usa
//     el 151 (IVA02), cuatrimestral.
//   · Con la entrada de TRIBU-CR (6 de octubre de 2025) en reemplazo de
//     ATV, **el D-104 dejó de ser el formulario vigente**. Cualquier
//     pantalla que hable de «el D-104» quedó vieja, y este módulo no lo
//     nombra por eso.
//   · «Actualización de anexos del IVA» (resolución MH-DGT-RES-0033-2025)
//     — al formulario 150 se le agregaron secciones al final para
//     **liquidar créditos fiscales aplicando la regla de
//     proporcionalidad**, y una sección V con los datos del profesional
//     en ciencias contables que elabora la declaración.
//
// LO QUE NO SE PUDO CONFIRMAR: la numeración exacta de las casillas del
// formulario 150. Los documentos oficiales que la traen son PDF cuyo
// texto no es extraíble desde acá, y la plataforma TRIBU-CR exige sesión
// de contribuyente.
//
// POR ESO ESTE RESUMEN NO DICE «CASILLA 23». Usa los nombres de lo que
// suma —IVA de ventas por tarifa, IVA acreditable de compras, diferencia
// estimada—, en el mismo orden en que el formulario 150 los pide, y el
// traslado lo hace el contador. Inventar números de casilla sería peor
// que no tenerlos: el contador confiaría en un mapeo que nadie verificó,
// y el error aparecería en una declaración presentada.
//
// Y LA PROPORCIONALIDAD NO SE CALCULA ACÁ a propósito: es una sección
// propia del formulario, con reglas que dependen del año entero de la
// clínica. Este resumen informa el acreditable completo y lo advierte.
// ---------------------------------------------------------------------
const FUENTE_OFICIAL =
  "Confirmado en hacienda.go.cr (30/11/2026): el IVA del régimen general se declara con el " +
  "formulario 150 (IVA01), mensual, en TRIBU-CR, que reemplazó al D-104 el 6 de octubre de 2025. " +
  "No se pudo confirmar la numeración de las casillas, así que este resumen usa los nombres de lo " +
  "que suma —no números de casilla— y el traslado al formulario lo hace el contador.";

export interface FilaDetalleIva {
  origen: "venta" | "compra";
  fecha: string;
  tipo: string;
  consecutivo: string | null;
  contraparte: string | null;
  base: number;
  impuesto: number;
  tarifa: string | null;
  estado: string;
}

/** El detalle comprobante por comprobante, que es lo que se exporta. */
export async function detalleIva(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<FilaDetalleIva[]> {
  const ventas = await db.query<{
    fecha: string;
    tipo: string;
    consecutivo: string;
    contraparte: string | null;
    base: string;
    impuesto: string;
    estado: string;
  }>(
    `SELECT f.fecha_emision::date::text AS fecha,
            f.tipo_comprobante AS tipo,
            f.consecutivo,
            f.receptor_nombre AS contraparte,
            (CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END * f.total_gravado)
              ::numeric(14,2)::text AS base,
            (CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END * f.total_impuesto)
              ::numeric(14,2)::text AS impuesto,
            f.estado
       FROM fact_comprobantes f
      WHERE f.tenant_id = $1
        AND f.fecha_emision::date BETWEEN $2::date AND $3::date
        AND f.tipo_comprobante IN ('01', '03', '04')
        AND ${ACEPTADOS}
      ORDER BY f.fecha_emision, f.consecutivo`,
    [tenantId, p.desde, p.hasta]
  );
  const compras = await db.query<{
    fecha: string;
    tipo: string;
    consecutivo: string | null;
    contraparte: string | null;
    impuesto: string;
    acreditable: string | null;
    estado: string | null;
  }>(
    `SELECT r.fecha_emision::date::text AS fecha,
            r.tipo_comprobante AS tipo,
            r.consecutivo,
            r.emisor_nombre AS contraparte,
            COALESCE(r.total_impuesto, 0)::numeric(14,2)::text AS impuesto,
            r.mensaje_monto_impuesto_acreditar::text AS acreditable,
            r.mensaje_tipo AS estado
       FROM fact_recibidos r
      WHERE r.tenant_id = $1
        AND r.fecha_emision::date BETWEEN $2::date AND $3::date
        AND r.receptor_es_la_clinica
      ORDER BY r.fecha_emision`,
    [tenantId, p.desde, p.hasta]
  );
  return [
    ...ventas.rows.map((f) => ({
      origen: "venta" as const,
      fecha: f.fecha,
      tipo: f.tipo,
      consecutivo: f.consecutivo,
      contraparte: f.contraparte,
      base: Number(f.base),
      impuesto: Number(f.impuesto),
      tarifa: null,
      estado: f.estado,
    })),
    ...compras.rows.map((f) => ({
      origen: "compra" as const,
      fecha: f.fecha,
      tipo: f.tipo,
      consecutivo: f.consecutivo,
      contraparte: f.contraparte,
      base: 0,
      impuesto: Number(f.acreditable ?? f.impuesto),
      tarifa: null,
      estado: f.estado === null ? "sin aceptar" : f.estado === "01" ? "aceptado" : "parcial/rechazado",
    })),
  ];
}
