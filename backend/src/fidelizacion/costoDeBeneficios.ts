import { PoolClient } from "pg";
import { Beneficio as BeneficioDePrograma, TipoPrograma } from "./programas";
import { configuracion as configuracionReferidos } from "./referidos";

// ---------------------------------------------------------------------
// LO QUE CUESTAN LOS BENEFICIOS — cierre de la §9 del prompt 15a,
// revisión de la tarde del 2026-11-30.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO EXISTE
// ---------------------------------------------------------------------
//
// El tablero de fidelización mostraba `costoBeneficios: null` y lo
// explicaba así: «la caja todavía no marca el beneficio». Era verdad y
// era incompleto. Al conectarlo aparecieron dos cosas:
//
//   · el beneficio que la clínica configura en el programa viajaba como
//     `{{beneficio}}` y el job lo BORRABA del correo, así que el cliente
//     nunca lo recibía;
//   · y nada quedaba registrado, así que el cliente llegaba con el
//     correo y el cajero le hacía un descuento a mano, indistinguible
//     de cualquier otro.
//
// Desde la migración 205 el beneficio del programa es una fila de
// `fid_beneficios` con su inscripción, así que el costo se puede sumar
// por tipo de programa. Este archivo es el ÚNICO lugar que lo suma: lo
// usan el tablero del 15a y el reporte de referidos del 15b, que antes
// tenían dos cuentas distintas —la del reporte contaba solo los
// beneficios de tipo `credito` y daba cero para un 20 % de descuento—.
//
// ---------------------------------------------------------------------
// OTORGADO NO ES APLICADO, Y LA DIFERENCIA IMPORTA
// ---------------------------------------------------------------------
//
// Un beneficio otorgado es una promesa: puede vencer sin que el cliente
// vuelva. Un beneficio aplicado es plata que la clínica resignó. Los dos
// números se devuelven por separado y ninguno se presenta como el otro;
// el «otorgado pendiente» de un descuento porcentual, además, no se
// puede poner en colones —el 10 % de qué depende de la línea—, así que
// viaja como conteo y no como monto.
// ---------------------------------------------------------------------

export interface CostoDeUnOrigen {
  /** Cuántos se otorgaron en el período. */
  otorgados: number;
  /** Cuántos de esos se aplicaron. */
  aplicados: number;
  /** Lo que costaron los aplicados, en moneda. */
  costoAplicado: number;
  /** Cuántos siguen pendientes (una promesa, todavía no un costo). */
  pendientes: number;
  /** Cuántos vencieron sin usarse. */
  vencidos: number;
  lectura: string;
}

export interface CostoDeBeneficios {
  /** Por tipo de programa del 15a. */
  porPrograma: Partial<Record<TipoPrograma, CostoDeUnOrigen>>;
  /** Los de referido del 15b, juntos. */
  referidos: CostoDeUnOrigen;
  /** Todo lo aplicado en el período, de cualquier origen. */
  costoAplicadoTotal: number;
}

function moneda(n: number): string {
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}

function lectura(c: Omit<CostoDeUnOrigen, "lectura">): string {
  if (c.otorgados === 0) return "No se otorgó ninguno en el período.";
  const partes = [`${c.otorgados} otorgado(s)`];
  partes.push(`${c.aplicados} aplicado(s) por ${moneda(c.costoAplicado)}`);
  if (c.pendientes > 0) partes.push(`${c.pendientes} sin usar todavía`);
  if (c.vencidos > 0) partes.push(`${c.vencidos} vencido(s)`);
  return `${partes.join(", ")}. El costo es el de los APLICADOS: lo otorgado y no usado no costó nada.`;
}

/**
 * El costo de los beneficios otorgados en el período.
 *
 * EL PERÍODO FILTRA POR OTORGAMIENTO, no por aplicación: la pregunta del
 * tablero es «qué me costó lo que ofrecí en estos meses», y un beneficio
 * de noviembre que se aplica en enero sigue siendo costo de la campaña
 * de noviembre. Por eso `costoAplicado` de un período reciente puede
 * subir después: se dice en la lectura.
 */
export async function costoDeBeneficios(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string }
): Promise<CostoDeBeneficios> {
  const r = await db.query<{
    origen: string;
    otorgados: number;
    aplicados: number;
    costo: string;
    pendientes: number;
    vencidos: number;
  }>(
    `SELECT COALESCE(i.tipo, 'referidos') AS origen,
            count(*)::int AS otorgados,
            count(*) FILTER (WHERE b.estado = 'aplicado')::int AS aplicados,
            COALESCE(sum(b.monto_aplicado) FILTER (WHERE b.estado = 'aplicado'), 0)
              ::numeric(14,2)::text AS costo,
            count(*) FILTER (WHERE b.estado = 'pendiente')::int AS pendientes,
            count(*) FILTER (WHERE b.estado = 'vencido')::int AS vencidos
       FROM fid_beneficios b
       LEFT JOIN fid_inscripciones i ON i.id = b.inscripcion_id
      WHERE b.tenant_id = $1
        AND b.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  const vacio: Omit<CostoDeUnOrigen, "lectura"> = {
    otorgados: 0,
    aplicados: 0,
    costoAplicado: 0,
    pendientes: 0,
    vencidos: 0,
  };
  const porPrograma: Partial<Record<TipoPrograma, CostoDeUnOrigen>> = {};
  let referidos: CostoDeUnOrigen = { ...vacio, lectura: lectura(vacio) };
  let total = 0;

  for (const f of r.rows) {
    const c = {
      otorgados: f.otorgados,
      aplicados: f.aplicados,
      costoAplicado: Number(f.costo),
      pendientes: f.pendientes,
      vencidos: f.vencidos,
    };
    total += c.costoAplicado;
    const conLectura: CostoDeUnOrigen = { ...c, lectura: lectura(c) };
    if (f.origen === "referidos") referidos = conLectura;
    else porPrograma[f.origen as TipoPrograma] = conLectura;
  }

  return { porPrograma, referidos, costoAplicadoTotal: total };
}

/**
 * El beneficio que el programa prometió, registrado como beneficio real.
 *
 * SE OTORGA CUANDO EL MENSAJE SALE, no al inscribir: si el cliente quedó
 * excluido —sin consentimiento, tope del mes, mascota de baja— nunca
 * recibió la promesa y no corresponde darle el beneficio.
 *
 * ES IDEMPOTENTE por el índice único parcial sobre `inscripcion_id`: el
 * job corre todos los días y un paso puede reintentarse. Sin eso, el
 * mismo cliente acumularía un beneficio por corrida.
 *
 * Devuelve `null` cuando el programa no tiene beneficio activo, que es
 * lo normal: los siete programas nacen con el beneficio apagado.
 */
export async function otorgarBeneficioDePrograma(
  db: PoolClient,
  tenantId: string,
  d: {
    inscripcionId: string;
    propietarioId: string;
    beneficio: BeneficioDePrograma | undefined;
  }
): Promise<{ id: string; texto: string } | null> {
  const b = d.beneficio;
  if (!b?.activo) return null;
  if (!(Number(b.porcentaje) > 0)) return null;

  // CUÁNTO DURA: la misma vigencia que los beneficios de referido, leída
  // de donde ya vive, para no tener dos números que signifiquen lo
  // mismo y se separen.
  const dias = (await configuracionReferidos(db, tenantId)).beneficioVenceDias;
  const r = await db.query<{ id: string }>(
    `INSERT INTO fid_beneficios
       (tenant_id, propietario_id, inscripcion_id, rol, tipo, porcentaje, vence_en)
     VALUES ($1,$2,$3,'programa','descuento',$4,(CURRENT_DATE + ($5::int || ' days')::interval)::date)
     ON CONFLICT (inscripcion_id) WHERE inscripcion_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [tenantId, d.propietarioId, d.inscripcionId, b.porcentaje, dias]
  );
  if (r.rows.length === 0) return null;
  return { id: r.rows[0].id, texto: textoDelBeneficioDePrograma(b) };
}

/**
 * La frase que reemplaza a `{{beneficio}}` en el mensaje.
 *
 * LA DESCRIPCIÓN MANDA sobre el porcentaje: la clínica escribió «10 % en
 * la consulta de chequeo» porque el beneficio es de la consulta, no de
 * todo. Mostrar solo «10 % de descuento» prometería más de lo que la
 * clínica quiso dar.
 */
export function textoDelBeneficioDePrograma(b: BeneficioDePrograma): string {
  if (b.descripcion && b.descripcion.trim() !== "") return b.descripcion.trim();
  return `${b.porcentaje} % de descuento`;
}
