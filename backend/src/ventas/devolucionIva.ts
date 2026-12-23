import { PoolClient } from "pg";
import { politica, politicaBooleana } from "../clinica/politicas";
import {
  DevolucionCalculada,
  PoliticaDevolucionIva,
  TARIFA_CON_DEVOLUCION,
  devolucionDeIva,
} from "../facturacion/calculo";
import { aMonto, aNumero } from "../facturacion/decimal";
import { desgloseDeIva } from "./cuentas";

// ---------------------------------------------------------------------
// LA DEVOLUCIÓN DEL IVA, DEL LADO DE LA CAJA.
//
// La REGLA vive en `facturacion/calculo.ts` —`devolucionDeIva`— y es la
// misma que usa el comprobante electrónico. Este archivo solo hace dos
// cosas que el facturador no puede hacer: leer la política de la clínica
// y sacar el impuesto al 4 % de los cargos de una cuenta.
//
// POR QUÉ NO SE CALCULA DEL COMPROBANTE: porque cuando la clínica tiene
// el envío a Hacienda apagado —Medicavet hoy— no hay comprobante. La
// caja tiene que poder decir «IVA devuelto ₡2 000» igual, y el tiquete
// imprimirlo. Si el número saliera del comprobante, en la marcha blanca
// no habría ninguno.
// ---------------------------------------------------------------------

/** Las tres decisiones de borde, leídas de las políticas de la clínica. */
export async function politicaDeDevolucion(
  db: PoolClient,
  tenantId: string
): Promise<PoliticaDevolucionIva> {
  const enMixto = await politica(db, tenantId, "iva.devolucion_en_pago_mixto");
  return {
    activa: await politicaBooleana(db, tenantId, "iva.devolucion_tarjeta"),
    // Un valor fuera del conjunto no puede cambiar la regla en silencio:
    // `guardarPolitica` ya lo rechaza contra `OPCIONES_DE_POLITICA`, y
    // acá se cae a lo proporcional, que es lo de omisión.
    enMixto:
      enMixto === "completa" || enMixto === "ninguna" || enMixto === "proporcional"
        ? enMixto
        : "proporcional",
    sinpeDevuelve: await politicaBooleana(db, tenantId, "iva.devolucion_sinpe"),
  };
}

/** El impuesto de las líneas al 4 % de una cuenta, en colones. */
export async function impuestoDeSaludDeLaCuenta(
  db: PoolClient,
  cuentaId: string
): Promise<number> {
  const desglose = await desgloseDeIva(db, cuentaId);
  return desglose
    .filter((d) => d.codigo === TARIFA_CON_DEVOLUCION)
    .reduce((a, d) => a + d.impuesto, 0);
}

export interface DevolucionDeLaCuenta extends DevolucionCalculada {
  /** En colones, que es como habla la caja. */
  totalCrc: number;
  impuestoDeSaludCrc: number;
}

/**
 * Cuánto IVA no se le cobra a esta cuenta con este reparto de medios.
 *
 * `medios` es el reparto ANTES de la devolución: los montos que el
 * cajero asignó, que suman el total con IVA. Ver la nota larga de
 * `devolucionDeIva` sobre por qué la proporción se toma de ahí y no del
 * total ya reducido.
 */
export async function devolucionDeLaCuenta(
  db: PoolClient,
  tenantId: string,
  cuentaId: string,
  medios: Array<{ medio: string; montoCrc: number }>
): Promise<DevolucionDeLaCuenta> {
  const impuestoDeSaludCrc = await impuestoDeSaludDeLaCuenta(db, cuentaId);
  const r = devolucionDeIva({
    impuestoDeSalud: aMonto(impuestoDeSaludCrc),
    medios: medios.map((m) => ({ codigo: m.medio, monto: aMonto(m.montoCrc) })),
    politica: await politicaDeDevolucion(db, tenantId),
  });
  return {
    ...r,
    // A DOS DECIMALES, que es la moneda real: el facturador trabaja en
    // cienmilésimas para que Hacienda cuadre, pero lo que se cobra en el
    // mostrador son colones con céntimos.
    totalCrc: Math.round(aNumero(r.total) * 100) / 100,
    impuestoDeSaludCrc,
  };
}
