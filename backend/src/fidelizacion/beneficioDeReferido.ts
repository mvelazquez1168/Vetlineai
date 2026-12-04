import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// QUÉ PROMETE UN PROGRAMA DE REFERIDOS — punto 15 de la cola
//
// ---------------------------------------------------------------------
// LA FORMA DE UN BENEFICIO, EN UN SOLO LUGAR
// ---------------------------------------------------------------------
//
// Los beneficios se guardan como JSON en tres sitios —la regla de la
// versión (`fid_programa_reglas.beneficio`), el beneficio otorgado
// (`fid_beneficios.detalle`) y la configuración vigente
// (`fid_referidos_config`)— y los lee la caja. Si cada uno validara lo
// suyo, un día la caja recibiría un descuento sin porcentaje.
//
// Por eso el CHECK de la base no intenta validar el JSON: lo valida
// esto, que es lo que todos usan.
//
// ---------------------------------------------------------------------
// LOS CINCO TIPOS, Y QUÉ LÍMITE TIENE CADA UNO
// ---------------------------------------------------------------------
//
//   · **crédito** — un monto a favor. Sin límites: es plata.
//   · **descuento** — porcentaje, con **tope en colones**, **protección
//     de margen** y a qué aplica/qué excluye. Los tres límites existen
//     porque hay productos con márgenes chicos: un 20 % sobre alimento
//     puede vender por debajo del costo.
//   · **servicio gratis** — un servicio o un grupo, con **valor
//     máximo**: «un grooming gratis» no puede ser el grooming de un San
//     Bernardo si el tope son ₡15 000.
//   · **sesión extra** — una sesión más en un paquete vigente.
//   · **producto gratis** — un producto del inventario, cuántas
//     unidades y su valor máximo. **Lo aporta la clínica**; el aporte de
//     un patrocinador lo define el 17b y acá solo se deja el lugar.
// ---------------------------------------------------------------------

export type TipoBeneficio =
  | "credito"
  | "descuento"
  | "servicio_gratis"
  | "sesion_extra"
  | "producto_gratis"
  | "ninguno";

/** A qué aplica un descuento, y qué queda afuera. */
export interface AlcanceDelDescuento {
  lineas?: string[];
  categorias?: string[];
  servicios?: string[];
  productos?: string[];
}

export interface BeneficioCompleto {
  tipo: TipoBeneficio;
  /** crédito: el monto a favor. */
  monto?: number;
  /** descuento: el porcentaje. */
  porcentaje?: number;
  /** descuento: hasta cuántos colones, por grande que sea la cuenta. */
  topeColones?: number;
  /**
   * descuento: el margen que NO se puede romper, en porcentaje sobre el
   * costo. Con 15, el precio final nunca baja de costo × 1,15.
   */
  margenMinimoPct?: number;
  aplicaA?: AlcanceDelDescuento;
  excluye?: AlcanceDelDescuento;
  /** servicio gratis: cuál, o un grupo. */
  servicioId?: string;
  servicios?: string[];
  /** servicio gratis y producto gratis: hasta cuánto vale lo regalado. */
  valorMaximo?: number;
  /** sesión extra: en qué paquete o para qué servicio. */
  paqueteId?: string;
  /** producto gratis: cuál y cuántas unidades. */
  productoId?: string;
  unidades?: number;
  /**
   * Quién lo aporta. `patrocinador` **todavía no se puede elegir**: el
   * modelo de patrocinadores lo define el 17b y tiene que haber uno
   * solo. Está en el tipo para que el tablero y la base lo distingan
   * desde hoy.
   */
  aportadoPor?: "clinica" | "patrocinador";
  /**
   * A qué línea de negocio aplica el beneficio otorgado. **No** es la
   * línea que lo disparó —esa es `fid_beneficios.linea_origen`, que
   * escribe la calificación—. Venía del 15b y se conserva tal cual.
   */
  lineaNegocio?: string;
}

export class BeneficioInvalido extends Error {}

/**
 * Valida un beneficio y lo devuelve limpio.
 *
 * NO COMPLETA LO QUE FALTA con valores por omisión: un descuento sin
 * porcentaje es un error de quien configuró, y ponerle 10 % por nuestra
 * cuenta sería regalar plata de la clínica.
 *
 * DEVUELVE SOLO LOS CAMPOS DE SU TIPO: un descuento que alguna vez se
 * guardó con `monto` pierde el monto acá, y está bien. Un beneficio con
 * campos de dos tipos es un beneficio que algún día se va a leer con el
 * tipo equivocado.
 */
export function validarBeneficio(b: BeneficioCompleto, quien: string): BeneficioCompleto {
  const limpio = segunSuTipo(b, quien);
  if (b.lineaNegocio) limpio.lineaNegocio = b.lineaNegocio;
  return limpio;
}

function segunSuTipo(b: BeneficioCompleto, quien: string): BeneficioCompleto {
  const falla = (mensaje: string) => {
    throw new BeneficioInvalido(`${quien}: ${mensaje}`);
  };

  if (b.tipo === "ninguno") return { tipo: "ninguno" };

  if (b.tipo === "credito") {
    if (!(b.monto && b.monto > 0)) falla("un crédito necesita un monto mayor que cero.");
    return { tipo: "credito", monto: b.monto };
  }

  if (b.tipo === "descuento") {
    if (!(b.porcentaje && b.porcentaje > 0 && b.porcentaje <= 100)) {
      falla("un descuento necesita un porcentaje entre 1 y 100.");
    }
    if (b.topeColones !== undefined && !(b.topeColones > 0)) {
      falla("el tope en colones tiene que ser mayor que cero, o no ir.");
    }
    if (b.margenMinimoPct !== undefined && !(b.margenMinimoPct >= 0)) {
      falla("la protección de margen no puede ser negativa.");
    }
    return {
      tipo: "descuento",
      porcentaje: b.porcentaje,
      topeColones: b.topeColones,
      margenMinimoPct: b.margenMinimoPct,
      aplicaA: b.aplicaA,
      excluye: b.excluye,
    };
  }

  if (b.tipo === "servicio_gratis") {
    const unoSolo = !!b.servicioId;
    const unGrupo = (b.servicios ?? []).length > 0;
    if (!unoSolo && !unGrupo) {
      falla("un servicio gratis necesita el servicio, o un grupo de servicios.");
    }
    if (b.valorMaximo !== undefined && !(b.valorMaximo > 0)) {
      falla("el valor máximo tiene que ser mayor que cero, o no ir.");
    }
    return {
      tipo: "servicio_gratis",
      servicioId: b.servicioId,
      servicios: unGrupo ? b.servicios : undefined,
      valorMaximo: b.valorMaximo,
    };
  }

  if (b.tipo === "sesion_extra") {
    if (!b.paqueteId && !b.servicioId) {
      falla("una sesión extra necesita el paquete o el servicio.");
    }
    return { tipo: "sesion_extra", paqueteId: b.paqueteId, servicioId: b.servicioId };
  }

  if (b.tipo === "producto_gratis") {
    if (!b.productoId) falla("un producto gratis necesita el producto del inventario.");
    if (!(b.unidades && b.unidades > 0)) falla("un producto gratis necesita cuántas unidades.");
    if (b.valorMaximo !== undefined && !(b.valorMaximo > 0)) {
      falla("el valor máximo tiene que ser mayor que cero, o no ir.");
    }
    if (b.aportadoPor === "patrocinador") {
      // NO SE INVENTA UN MODELO DE PATROCINADORES. El prompt lo dice: lo
      // define el 17b, en la rama de la app del cliente, y tiene que
      // haber uno solo. Hasta que esa rama se una, el producto gratis lo
      // aporta la clínica.
      falla(
        "el producto aportado por un patrocinador todavía no está disponible: " +
          "el modelo de patrocinadores llega con el programa «comparte y gana». " +
          "Por ahora el producto lo aporta la clínica."
      );
    }
    return {
      tipo: "producto_gratis",
      productoId: b.productoId,
      unidades: b.unidades,
      valorMaximo: b.valorMaximo,
      aportadoPor: "clinica",
    };
  }

  falla(`«${b.tipo}» no es un tipo de beneficio.`);
  throw new Error("inalcanzable");
}

/** Cómo se lee un beneficio en pantalla y en el mensaje al cliente. */
export function textoDeBeneficioCompleto(b: BeneficioCompleto): string {
  const colones = (n: number) =>
    new Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC", maximumFractionDigits: 0 })
      .format(n);

  switch (b.tipo) {
    case "credito":
      return `${colones(b.monto ?? 0)} de crédito`;
    case "descuento": {
      const partes = [`${b.porcentaje}% de descuento`];
      if (b.topeColones) partes.push(`hasta ${colones(b.topeColones)}`);
      if (b.aplicaA?.lineas?.length) partes.push(`en ${b.aplicaA.lineas.join(", ")}`);
      return partes.join(" ");
    }
    case "servicio_gratis":
      return b.valorMaximo
        ? `un servicio gratis (hasta ${colones(b.valorMaximo)})`
        : "un servicio gratis";
    case "sesion_extra":
      return "una sesión extra en su paquete";
    case "producto_gratis":
      return `${b.unidades ?? 1} unidad(es) de un producto gratis`;
    default:
      return "sin beneficio";
  }
}

// ---------------------------------------------------------------------
// LA RESOLUCIÓN POR LÍNEA DE NEGOCIO
// ---------------------------------------------------------------------

/**
 * Qué beneficio corresponde, según la línea de negocio de la primera
 * compra del referido.
 *
 * EL ORDEN ES: la regla de esa línea, la regla por defecto de la
 * versión, y —si la versión no tiene reglas— el beneficio que la versión
 * guardó en su copia congelada. Lo último es el camino de
 * compatibilidad: las versiones que nacieron de la migración sí tienen
 * reglas, pero una versión creada a mano sin reglas no puede dejar al
 * referido sin promesa.
 */
export async function beneficioSegunLinea(
  db: PoolClient,
  datos: {
    tenantId: string;
    versionId: string;
    rol: "refiere" | "referido";
    lineaNegocio: string | null;
  }
): Promise<{ beneficio: BeneficioCompleto; deLaLinea: boolean }> {
  const reglas = await db.query<{ linea_negocio: string | null; beneficio: BeneficioCompleto }>(
    `SELECT linea_negocio, beneficio FROM fid_programa_reglas
      WHERE tenant_id = $1 AND version_id = $2 AND rol = $3
        AND (linea_negocio IS NULL OR linea_negocio = $4)
      -- LA DE LA LÍNEA PRIMERO: «NULLS LAST» pone la por defecto al
      -- final, así que basta con tomar la primera.
      ORDER BY linea_negocio NULLS LAST
      LIMIT 1`,
    [datos.tenantId, datos.versionId, datos.rol, datos.lineaNegocio]
  );

  if (reglas.rows.length > 0) {
    return {
      beneficio: reglas.rows[0].beneficio,
      deLaLinea: reglas.rows[0].linea_negocio !== null,
    };
  }

  const v = await db.query<{ refiere: BeneficioCompleto; referido: BeneficioCompleto }>(
    `SELECT beneficio_refiere AS refiere, beneficio_referido AS referido
       FROM fid_programa_versiones WHERE id = $1 AND tenant_id = $2`,
    [datos.versionId, datos.tenantId]
  );
  const f = v.rows[0];
  if (!f) return { beneficio: { tipo: "ninguno" }, deLaLinea: false };
  return {
    beneficio: datos.rol === "refiere" ? f.refiere : f.referido,
    deLaLinea: false,
  };
}

/**
 * La línea de negocio de la venta que calificó al referido.
 *
 * LA DE MAYOR MONTO, no la primera cargada: una cuenta con una consulta
 * de ₡15 000 y una bolsa de alimento de ₡3 000 es una visita de
 * clínica, y el orden en que el cajero cargó las líneas no dice nada.
 */
export async function lineaDeLaVenta(
  db: PoolClient,
  tenantId: string,
  cobroId: string
): Promise<string | null> {
  const r = await db.query<{ linea: string | null }>(
    `SELECT COALESCE(s.linea_negocio, p.linea_negocio) AS linea,
            sum(c.cantidad * c.precio_unitario - COALESCE(c.descuento, 0)) AS monto
       FROM vta_cobros co
       JOIN vta_cargos c ON c.cuenta_id = co.cuenta_id AND c.anulado_en IS NULL
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       LEFT JOIN inv_presentaciones pr ON pr.id = c.presentacion_id
       LEFT JOIN inv_productos p ON p.id = pr.producto_id
      WHERE co.id = $1 AND co.tenant_id = $2
      GROUP BY 1
      ORDER BY monto DESC NULLS LAST
      LIMIT 1`,
    [cobroId, tenantId]
  );
  return r.rows[0]?.linea ?? null;
}
