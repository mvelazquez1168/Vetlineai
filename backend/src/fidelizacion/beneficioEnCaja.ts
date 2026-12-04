import { PoolClient } from "pg";
import { editarLinea } from "../ventas/lineas";
import { marcarBeneficioAplicado } from "./referidos";
import { BeneficioCompleto } from "./beneficioDeReferido";
import {
  BeneficioFueraDeAlcance,
  descuentoConLimites,
  lineaParaBeneficio,
} from "./limitesDelBeneficio";

// ---------------------------------------------------------------------
// APLICAR UN BENEFICIO DE REFERIDO A UNA LÍNEA — revisión de la tarde
// del 2026-11-30, §5.
//
// ---------------------------------------------------------------------
// QUÉ HABÍA, Y POR QUÉ NO ALCANZABA
// ---------------------------------------------------------------------
//
// El 15b dejó tres piezas: `beneficiosPendientes()` los lista,
// `marcarBeneficioAplicado()` los marca, y el panel de la caja los
// MUESTRA. Lo que no había es lo del medio: aplicarlos.
//
// `marcarBeneficioAplicado` solo cambia el estado del beneficio. El
// cargo seguía costando lo mismo, así que el cajero veía «20 % de
// descuento en su primera visita», apretaba, y el total no se movía.
// Peor que no tener el botón.
//
// ---------------------------------------------------------------------
// UN BENEFICIO ES UN DESCUENTO, Y PASA POR DONDE PASAN LOS DESCUENTOS
// ---------------------------------------------------------------------
//
// Es la regla del §6 de la mañana: cobrar menos que la lista lleva su
// motivo y su código de Hacienda, siempre. Un beneficio de referido no
// es la excepción —el comprobante tiene que explicar por qué esa línea
// salió más barata—.
//
// LO QUE SÍ CAMBIA es quién autoriza: lo autorizó el PROGRAMA cuando el
// referido calificó, no el cajero. Por eso va con `yaAprobado`, el mismo
// camino que usa la conversión de un presupuesto aceptado: el tope no se
// vuelve a mirar porque la decisión de cobrar menos ya se tomó, y el
// código del descuento sigue siendo obligatorio.
//
// Sin eso, un programa de referidos del 20 % chocaría con el tope de
// descuento del 10 % y el beneficio sería imposible de aplicar — que es
// exactamente lo que pasó en la demostración del 15b.
//
// ---------------------------------------------------------------------
// «SERVICIO GRATIS» ES UN DESCUENTO DEL 100 %, NO UN PRECIO EN CERO
// ---------------------------------------------------------------------
//
// Por lo mismo: la línea sale con su precio y su descuento total, así
// que el comprobante dice «baño ₡15 000 menos ₡15 000» en vez de un baño
// que vale cero. El cliente ve lo que le regalaron y la clínica puede
// medir lo que regaló.
// ---------------------------------------------------------------------

export class BeneficioNoAplicable extends Error {}

/**
 * El motivo de descuento de cada origen de beneficio.
 *
 * Las dos etiquetas las siembran las migraciones 204 y 205 para todas
 * las clinicas, con codigo de Hacienda 06.
 */
const ETIQUETA_MOTIVO: Record<string, string> = {
  refiere: "Beneficio de referido",
  referido: "Beneficio de referido",
  programa: "Beneficio de fidelización",
};

export interface ResultadoAplicacion {
  aplicado: boolean;
  /** Cuánto se le descontó. */
  descuento: number;
  /** Qué límite recortó el descuento, si alguno. */
  limites: string[];
  /** Lo que la caja tiene que saber aunque el beneficio se haya aplicado. */
  avisos: string[];
  lectura: string;
}

export async function aplicarBeneficioALinea(
  db: PoolClient,
  tenantId: string,
  datos: { beneficioId: string; cargoId: string; personaId: string | null }
): Promise<ResultadoAplicacion> {
  const b = await db.query<{
    tipo: string;
    porcentaje: string | null;
    monto: string | null;
    estado: string;
    propietario_id: string;
    rol: string;
    detalle: BeneficioCompleto | null;
    servicio_id: string | null;
    producto_id: string | null;
    unidades: string | null;
  }>(
    `SELECT tipo, porcentaje::text, monto::text, estado, propietario_id, rol,
            detalle, servicio_id, producto_id, unidades::text
       FROM fid_beneficios WHERE id = $1 AND tenant_id = $2`,
    [datos.beneficioId, tenantId]
  );
  if (b.rows.length === 0) throw new BeneficioNoAplicable("Ese beneficio no existe.");
  const ben = b.rows[0];
  if (ben.estado !== "pendiente") {
    throw new BeneficioNoAplicable(`Ese beneficio está «${ben.estado}»: ya no se puede aplicar.`);
  }

  // LA LÍNEA CON SU COSTO: sin el costo no se puede proteger el margen,
  // y la protección de margen es uno de los cuatro límites del punto 15.
  const c = await lineaParaBeneficio(db, tenantId, datos.cargoId);
  if (!c) {
    throw new BeneficioNoAplicable("Esa línea no existe o ya se quitó de la cuenta.");
  }
  const dueñoDeLaCuenta = await db.query<{ propietario_id: string | null }>(
    `SELECT propietario_id FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`,
    [c.cuentaId, tenantId]
  );

  // EL BENEFICIO ES DE UN CLIENTE: no se aplica a la cuenta de otro.
  // Parece obvio y es el tipo de cosa que nadie comprueba hasta que
  // alguien usa el beneficio de su vecino.
  const propietarioDeLaCuenta = dueñoDeLaCuenta.rows[0]?.propietario_id ?? null;
  if (propietarioDeLaCuenta && propietarioDeLaCuenta !== ben.propietario_id) {
    throw new BeneficioNoAplicable(
      "Ese beneficio es de otro cliente. Un beneficio de referido no se transfiere."
    );
  }

  if (ben.tipo === "credito") {
    // EL CRÉDITO NO SE APLICA A UNA LÍNEA: ya vive como anticipo del
    // cliente y la caja lo cobra con el medio «saldo a favor». Decirlo
    // es mejor que aplicarlo dos veces.
    throw new BeneficioNoAplicable(
      "Ese beneficio es un crédito a favor: ya está en el saldo del cliente. Cóbrelo con el " +
        "medio «Saldo a favor del cliente» en vez de descontarlo de una línea."
    );
  }

  // LA PROMESA COMPLETA, CON SUS LÍMITES.
  //
  // `detalle` es la promesa congelada al otorgar (migración 244). Los
  // beneficios de antes no la tienen, y para ellos se arma desde las
  // columnas sueltas: sin límites, que es exactamente lo que se les
  // prometió. Un beneficio viejo no gana un tope retroactivo.
  const promesa: BeneficioCompleto = ben.detalle ?? {
    tipo: ben.tipo as BeneficioCompleto["tipo"],
    porcentaje: ben.porcentaje === null ? undefined : Number(ben.porcentaje),
    monto: ben.monto === null ? undefined : Number(ben.monto),
    servicioId: ben.servicio_id ?? undefined,
    productoId: ben.producto_id ?? undefined,
    unidades: ben.unidades === null ? undefined : Number(ben.unidades),
  };

  let descuento: number;
  let limites: string[];
  let avisos: string[];
  try {
    const limitado = descuentoConLimites(promesa, c);
    descuento = limitado.descuento;
    limites = limitado.limites;
    avisos = limitado.avisos;
  } catch (err) {
    // EL MISMO ERROR QUE YA ENTIENDE LA CAJA: la ruta lo contesta con un
    // 409 y la pantalla lo muestra como aviso. Dos clases de error para
    // «este beneficio no va acá» harían que una de las dos no se
    // mostrara.
    if (err instanceof BeneficioFueraDeAlcance) {
      throw new BeneficioNoAplicable(err.message);
    }
    throw err;
  }

  // EL MOTIVO DICE DE DONDE SALIO EL DESCUENTO. Un beneficio de referido
  // y uno de un programa de fidelizacion son dos cosas distintas para la
  // clinica —una la trajo un cliente, la otra la ofrecio la clinica— y el
  // comprobante no tiene por que confundirlas.
  const etiquetaMotivo = ETIQUETA_MOTIVO[ben.rol] ?? ETIQUETA_MOTIVO.referido;
  // EL CATALOGO ES EL DE LA PLATAFORMA MAS EL DE LA CLINICA, igual que en
  // `motivosDeDescuento`. Las dos etiquetas las siembran las migraciones
  // 204 y 205 con `tenant_id` NULL; si una clinica creo su propia
  // version con el mismo nombre, gana la suya.
  const motivo = await db.query<{ id: string }>(
    `SELECT id FROM vta_motivos_descuento
      WHERE (tenant_id = $1 OR tenant_id IS NULL) AND etiqueta = $2 AND activo
      ORDER BY tenant_id NULLS LAST
      LIMIT 1`,
    [tenantId, etiquetaMotivo]
  );
  if (motivo.rows.length === 0) {
    throw new BeneficioNoAplicable(
      `Falta el motivo de descuento «${etiquetaMotivo}» en el catálogo de la clínica.`
    );
  }

  await editarLinea(db, tenantId, {
    cuentaId: c.cuentaId,
    cargoId: datos.cargoId,
    descuento: c.descuentoActual + descuento,
    motivoDescuentoId: motivo.rows[0].id,
    personaId: datos.personaId ?? undefined,
    // NO SE TOCA EL PRECIO, así que el permiso de precio no hace falta.
    puedeEditarPrecio: false,
    // LO AUTORIZÓ EL PROGRAMA, no el cajero: ver el encabezado.
    yaAprobado: true,
  });

  await marcarBeneficioAplicado(db, tenantId, datos.beneficioId, datos.cargoId, descuento);

  const moneda = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;
  const base =
    promesa.tipo === "servicio_gratis" || promesa.tipo === "producto_gratis"
      ? limites.length === 0
        ? `«${c.descripcion}» queda en cero: sale con su precio y un descuento del 100 %, así el ` +
          `comprobante dice lo que se regaló.`
        : `A «${c.descripcion}» se le descontó ${moneda(descuento)} de ${moneda(c.bruto)}: ` +
          `el regalo llega hasta ahí por el ${limites.join(" y el ")}.`
      : limites.length === 0
        ? `Se le descontó ${promesa.porcentaje} % de «${c.descripcion}» (${moneda(descuento)}).`
        : `Se le descontó ${moneda(descuento)} de «${c.descripcion}»: el ${promesa.porcentaje} % ` +
          `daba más, y lo recortó el ${limites.join(" y el ")}.`;

  return {
    aplicado: true,
    descuento,
    limites,
    avisos,
    // EL RECORTE SE DICE EN LA MISMA FRASE, no en una nota al pie: el
    // cajero le tiene que poder explicar al cliente por qué su 20 %
    // fueron ₡10 000 mientras lo tiene enfrente.
    lectura: avisos.length ? `${base} ${avisos.join(" ")}` : base,
  };
}
