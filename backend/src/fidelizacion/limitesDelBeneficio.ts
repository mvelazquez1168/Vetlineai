import { PoolClient } from "pg";
import {
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  COSTO_DIRECTO,
  CUENTA_NO_ANULADA,
  FROM_CARGOS_CON_COSTO,
  SIN_COSTO,
} from "../finanzas/costos";
import { AlcanceDelDescuento, BeneficioCompleto } from "./beneficioDeReferido";

// ---------------------------------------------------------------------
// CUÁNTO SE PUEDE DESCONTAR DE VERDAD — punto 15.5
//
// ---------------------------------------------------------------------
// POR QUÉ UN BENEFICIO NECESITA LÍMITES
// ---------------------------------------------------------------------
//
// «20 % de descuento» suena inofensivo hasta que el referido compra un
// saco de alimento de ₡45 000 que la clínica paga a ₡38 000: el 20 %
// son ₡9 000 y la venta pierde ₡2 000. El margen de alimento es de un
// dígito, el de una consulta no.
//
// Los cuatro límites del prompt atacan eso desde ángulos distintos y
// **ninguno sustituye a los otros**:
//
//   · **a qué aplica / qué excluye** — el descuento no toca el alimento
//     ni los medicamentos, y listo. Es el límite más fuerte y el más
//     fácil de explicar al cliente.
//   · **tope en colones** — el 20 % de una cuenta de ₡300 000 son
//     ₡60 000. El tope corta el caso raro sin tener que enumerar
//     categorías.
//   · **protección de margen** — el único que depende del COSTO de lo
//     que se vende, y por eso el único que protege a un producto nuevo
//     que nadie se acordó de excluir.
//   · **valor máximo** — para lo que se regala entero: un grooming
//     gratis no puede ser el grooming de un San Bernardo.
//
// ---------------------------------------------------------------------
// LA DECISIÓN INCÓMODA: UNA LÍNEA SIN COSTO CARGADO
// ---------------------------------------------------------------------
//
// La protección de margen necesita el costo. Si la línea no lo tiene
// —un servicio sin receta, un producto sin movimiento con costo—, hay
// dos salidas malas: no aplicar el beneficio prometido, o aplicarlo
// como si el margen fuera infinito.
//
// Se aplica, y se devuelve un **aviso** que dice que el margen no se
// pudo verificar y por qué. Negarle en el mostrador un beneficio que la
// clínica prometió, por un dato que falta en el catálogo, le hace pagar
// al cliente un problema que no es suyo; y el aviso es lo que lleva ese
// dato a arreglarse. Es la regla de la guía §8.3: nunca presentar la
// falta de costo como 100 % de margen.
// ---------------------------------------------------------------------

export interface LineaParaBeneficio {
  cargoId: string;
  cuentaId: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuentoActual: number;
  bruto: number;
  servicioId: string | null;
  presentacionId: string | null;
  productoId: string | null;
  lineaNegocio: string | null;
  /** `inv_productos.categoria` (texto). Los servicios no tienen. */
  categoria: string | null;
  costoDirecto: number;
  sinCostoCargado: boolean;
}

export interface LimiteAplicado {
  /** Cuánto se puede descontar, ya con todos los límites aplicados. */
  descuento: number;
  /** Qué límite mordió, para decirlo en pantalla. */
  limites: string[];
  avisos: string[];
}

export class BeneficioFueraDeAlcance extends Error {}

/** La línea de la cuenta con su costo, para poder proteger el margen. */
export async function lineaParaBeneficio(
  db: PoolClient,
  tenantId: string,
  cargoId: string
): Promise<LineaParaBeneficio | null> {
  const r = await db.query<{
    cargo_id: string;
    cuenta_id: string;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    servicio_id: string | null;
    presentacion_id: string | null;
    producto_id: string | null;
    linea_negocio: string | null;
    categoria: string | null;
    costo: string;
    sin_costo: boolean;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT c.id AS cargo_id, c.cuenta_id, c.descripcion,
            c.cantidad::text, c.precio_unitario::text, COALESCE(c.descuento, 0)::text AS descuento,
            c.servicio_id, c.presentacion_id,
            pre.producto_id,
            COALESCE(s.linea_negocio, p.linea_negocio) AS linea_negocio,
            p.categoria,
            ${COSTO_DIRECTO}::numeric(14,4)::text AS costo,
            ${SIN_COSTO} AS sin_costo
     ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos p ON p.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       -- LA CUENTA (D-024). Mirar solo c.anulado_en no alcanza: se anula
       -- la CUENTA y sus lineas quedan vivas, asi que un cargo de una
       -- venta anulada todavia podia otorgar un beneficio. El cliente se
       -- quedaba con el premio de una venta que no existio.
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
      WHERE c.tenant_id = $1 AND c.id = $2 AND c.anulado_en IS NULL
        AND ${CUENTA_NO_ANULADA}`,
    [tenantId, cargoId]
  );
  if (r.rowCount === 0) return null;
  const f = r.rows[0];
  const cantidad = Number(f.cantidad);
  const precio = Number(f.precio_unitario);
  return {
    cargoId: f.cargo_id,
    cuentaId: f.cuenta_id,
    descripcion: f.descripcion,
    cantidad,
    precioUnitario: precio,
    descuentoActual: Number(f.descuento),
    bruto: cantidad * precio,
    servicioId: f.servicio_id,
    presentacionId: f.presentacion_id,
    productoId: f.producto_id,
    lineaNegocio: f.linea_negocio,
    categoria: f.categoria,
    costoDirecto: Number(f.costo),
    sinCostoCargado: Boolean(f.sin_costo),
  };
}

/** ¿La línea está dentro de «a qué aplica» y fuera de «qué excluye»? */
function alcanzaA(linea: LineaParaBeneficio, a: AlcanceDelDescuento | undefined): boolean {
  if (!a) return false;
  if (a.lineas?.length && linea.lineaNegocio && a.lineas.includes(linea.lineaNegocio)) return true;
  if (a.categorias?.length && linea.categoria && a.categorias.includes(linea.categoria)) {
    return true;
  }
  if (a.servicios?.length && linea.servicioId && a.servicios.includes(linea.servicioId)) return true;
  if (a.productos?.length && linea.productoId && a.productos.includes(linea.productoId)) return true;
  return false;
}

function hayAlgo(a: AlcanceDelDescuento | undefined): boolean {
  if (!a) return false;
  return Boolean(
    a.lineas?.length || a.categorias?.length || a.servicios?.length || a.productos?.length
  );
}

/**
 * El descuento que le corresponde a esta línea, con los cuatro límites.
 *
 * LANZA cuando la línea está fuera del alcance del beneficio: es un
 * «acá no», no un «cero». Un cero silencioso dejaría el beneficio
 * marcado como aplicado sin descontar nada, que es el defecto que la
 * caja ya tuvo una vez con `marcarBeneficioAplicado`.
 */
export function descuentoConLimites(
  beneficio: BeneficioCompleto,
  linea: LineaParaBeneficio
): LimiteAplicado {
  const limites: string[] = [];
  const avisos: string[] = [];

  // 1. ALCANCE. `excluye` gana sobre `aplicaA`: lo excluido está
  // excluido aunque la línea esté nombrada en los dos, porque la
  // exclusión es la decisión más específica que tomó quien configuró.
  if (hayAlgo(beneficio.excluye) && alcanzaA(linea, beneficio.excluye)) {
    throw new BeneficioFueraDeAlcance(
      `«${linea.descripcion}» está excluida del beneficio. Aplíquelo a otra línea de la cuenta.`
    );
  }
  if (hayAlgo(beneficio.aplicaA) && !alcanzaA(linea, beneficio.aplicaA)) {
    throw new BeneficioFueraDeAlcance(
      `El beneficio no aplica a «${linea.descripcion}». Aplíquelo a una línea de las que cubre.`
    );
  }

  // 1b. LO QUE SE REGALÓ ES ESO Y NO OTRA COSA. «Un baño gratis» no se
  // aplica a una consulta, y «2 latas Pro Plan» no se aplican a tres
  // latas: el beneficio cubre dos y la tercera se cobra. Sin esto, el
  // beneficio sería un descuento del 100 % sobre la línea que el cajero
  // eligiera.
  if (beneficio.tipo === "servicio_gratis") {
    const permitidos = [
      ...(beneficio.servicioId ? [beneficio.servicioId] : []),
      ...(beneficio.servicios ?? []),
    ];
    if (permitidos.length && !(linea.servicioId && permitidos.includes(linea.servicioId))) {
      throw new BeneficioFueraDeAlcance(
        `El beneficio es un servicio de regalo en particular y «${linea.descripcion}» no es ese ` +
          `servicio. Cárguelo en la cuenta y aplíquelo ahí.`
      );
    }
  }
  if (beneficio.tipo === "producto_gratis") {
    if (beneficio.productoId && linea.productoId !== beneficio.productoId) {
      throw new BeneficioFueraDeAlcance(
        `El beneficio es un producto de regalo en particular y «${linea.descripcion}» no es ese ` +
          `producto. Cárguelo en la cuenta y aplíquelo ahí.`
      );
    }
  }

  // 2. EL DESCUENTO CRUDO, SEGÚN EL TIPO.
  let descuento: number;
  if (beneficio.tipo === "descuento") {
    const pct = beneficio.porcentaje ?? 0;
    if (!(pct > 0)) {
      throw new BeneficioFueraDeAlcance("El beneficio no tiene porcentaje cargado.");
    }
    descuento = redondear(linea.bruto * (pct / 100));
  } else if (beneficio.tipo === "producto_gratis") {
    // LAS UNIDADES REGALADAS SON LAS QUE SON. Si el beneficio cubre dos
    // latas y la línea tiene tres, la tercera se cobra: el descuento es
    // por las dos, no por la línea entera.
    const cubiertas = Math.min(linea.cantidad, beneficio.unidades ?? linea.cantidad);
    descuento = redondear(cubiertas * linea.precioUnitario);
    if (cubiertas < linea.cantidad) {
      limites.push(`regalo de ${cubiertas} de ${linea.cantidad} unidad(es)`);
    }
  } else if (beneficio.tipo === "servicio_gratis") {
    descuento = linea.bruto;
  } else {
    throw new BeneficioFueraDeAlcance(
      `Un beneficio de tipo «${beneficio.tipo}» no se descuenta de una línea de la cuenta.`
    );
  }

  // 3. EL TOPE EN COLONES.
  if (beneficio.topeColones && descuento > beneficio.topeColones) {
    descuento = beneficio.topeColones;
    limites.push(`tope de ${colones(beneficio.topeColones)}`);
  }

  // 4. EL VALOR MÁXIMO de lo que se regala entero.
  if (beneficio.valorMaximo && descuento > beneficio.valorMaximo) {
    descuento = beneficio.valorMaximo;
    limites.push(`valor máximo de ${colones(beneficio.valorMaximo)}`);
  }

  // 5. LA PROTECCIÓN DE MARGEN.
  if (beneficio.margenMinimoPct !== undefined && beneficio.margenMinimoPct !== null) {
    if (linea.sinCostoCargado || !(linea.costoDirecto > 0)) {
      avisos.push(
        `No se pudo verificar el margen de «${linea.descripcion}»: la línea no tiene costo ` +
          `cargado. El beneficio se aplicó igual; cargue el costo en el catálogo para que la ` +
          `protección de margen funcione.`
      );
    } else {
      const piso = linea.costoDirecto * (1 + beneficio.margenMinimoPct / 100);
      const margenPermite = redondear(linea.bruto - linea.descuentoActual - piso);
      if (margenPermite <= 0) {
        throw new BeneficioFueraDeAlcance(
          `«${linea.descripcion}» ya está en su precio mínimo: con la protección de ` +
            `margen del ${beneficio.margenMinimoPct} % no se le puede descontar nada. ` +
            `Aplique el beneficio a otra línea de la cuenta.`
        );
      }
      if (descuento > margenPermite) {
        descuento = margenPermite;
        limites.push(`protección de margen del ${beneficio.margenMinimoPct} %`);
      }
    }
  }

  // 6. NUNCA MÁS QUE LO QUE QUEDA POR COBRAR. Dos beneficios sobre la
  // misma línea no pueden dejarla en negativo.
  const disponible = redondear(linea.bruto - linea.descuentoActual);
  if (descuento > disponible) {
    descuento = disponible;
    limites.push("lo que quedaba por descontar de la línea");
  }
  if (!(descuento > 0)) {
    throw new BeneficioFueraDeAlcance(
      `«${linea.descripcion}» ya está sin nada que descontar. Aplique el beneficio a otra línea.`
    );
  }

  return { descuento: redondear(descuento), limites, avisos };
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}

function colones(n: number): string {
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}
