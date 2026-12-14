import { PoolClient } from "pg";
import { verificarCodigoCabys } from "./buscarCabys";

// ---------------------------------------------------------------------
// ASIGNAR EL CABYS SIN SALIR DEL COBRO — punto 3 de caja
// ---------------------------------------------------------------------
//
// Pedido de Medicavet: «si un producto, servicio o paquete no tiene
// CABYS, la pantalla de cobro debe permitir asignárselo ahí mismo, y el
// código queda guardado en el catálogo —no solo en esa factura—. Hoy hay
// que abandonar el cobro, ir al catálogo y volver, con el cliente
// esperando».
//
// ---------------------------------------------------------------------
// POR QUÉ NO ALCANZABA CON LO QUE YA HABÍA
// ---------------------------------------------------------------------
//
// Ya existía `serviciosSinCabys` / `clasificarServicios`, pero mira la
// COLA DE LA MIGRACIÓN: solo ve lo que `mig_pendientes` marcó, y solo
// servicios. Para el momento del cobro hace falta otra pregunta: «de todo
// lo que esta clínica vende hoy, ¿qué no se puede facturar?». Un producto
// cargado a mano la semana pasada no tiene fila en la cola y rompe la
// factura igual.
//
// Entonces: misma regla de escritura, misma validación del código, misma
// tarifa sugerida; pero la lista sale del CATÁLOGO ACTIVO, no de la cola.
// Y al clasificar se cierra también la fila de la cola si existía, para
// que los dos caminos no digan cosas distintas sobre el mismo servicio.
//
// ---------------------------------------------------------------------
// LOS PAQUETES NO ESTÁN EN ESTA LISTA, Y NO ES UN OLVIDO
// ---------------------------------------------------------------------
//
// El pedido dice «producto, servicio o paquete». Un paquete que factura
// al vender necesita su propio código y lo valida `faltaParaVender`; uno
// que factura al consumir no necesita ninguno, y lo que necesita es que
// sus ítems tengan el suyo --eso lo revisa `faltaEnLosItems`--. Las dos
// cosas se resuelven arreglando el PRODUCTO o el SERVICIO, que es lo que
// esta lista ofrece. Poner el paquete acá sería ofrecer escribirle un
// código a algo que en la mitad de los casos no debe tenerlo.
// ---------------------------------------------------------------------

export interface ItemSinCabys {
  id: string;
  clase: "servicio" | "producto";
  nombre: string;
  codigo: string | null;
  /** Qué le falta: el código, la tarifa, o las dos. */
  falta: "cabys" | "tarifa" | "ambos";
  codigoCabys: string | null;
  codigoTarifaIva: string | null;
  /** Veces que se cobró en los últimos 90 días: lo urgente primero. */
  usos: number;
}

export class AsignacionInvalida extends Error {}

/**
 * Lo que la clínica vende y hoy no se puede facturar.
 *
 * ORDENADO POR USO, no alfabéticamente. Con 197 servicios sin clasificar,
 * una lista alfabética hace que quien está cobrando empiece por
 * «Aplicación de inyectable» aunque lo que tenga adelante sea la
 * consulta. Lo que más se cobró en noventa días va primero.
 */
export async function itemsSinCabys(
  db: PoolClient,
  tenantId: string,
  opciones: { busqueda?: string | null; limite?: number } = {}
): Promise<{ items: ItemSinCabys[]; total: number }> {
  const q = (opciones.busqueda ?? "").trim();
  const limite = Math.min(Math.max(opciones.limite ?? 50, 1), 200);

  const sql = `
    WITH faltan AS (
      SELECT s.id, 'servicio'::text AS clase, s.nombre, s.codigo,
             s.codigo_cabys, s.codigo_tarifa_iva
        FROM inv_servicios s
       WHERE s.tenant_id = $1 AND s.activo AND s.reemplazado_por_id IS NULL
         AND (s.codigo_cabys IS NULL OR btrim(s.codigo_cabys) = ''
              OR s.codigo_tarifa_iva IS NULL OR btrim(s.codigo_tarifa_iva) = '')
      UNION ALL
      SELECT p.id, 'producto'::text, p.nombre, p.codigo,
             p.codigo_cabys, p.codigo_tarifa_iva
        FROM inv_productos p
       WHERE p.tenant_id = $1 AND p.activo
         AND (p.codigo_cabys IS NULL OR btrim(p.codigo_cabys) = ''
              OR p.codigo_tarifa_iva IS NULL OR btrim(p.codigo_tarifa_iva) = '')
    ),
    usados AS (
      SELECT f.id,
             (SELECT count(*)
                FROM vta_cargos g
               WHERE g.tenant_id = $1
                 AND g.creado_en > now() - interval '90 days'
                 AND (g.servicio_id = f.id
                      OR g.presentacion_id IN (
                        SELECT pr.id FROM inv_presentaciones pr WHERE pr.producto_id = f.id
                      ))
             )::int AS usos
        FROM faltan f
    )
    SELECT f.*, u.usos
      FROM faltan f JOIN usados u ON u.id = f.id
     WHERE ($2::text IS NULL
            OR inmutable_unaccent(f.nombre) ILIKE '%' || inmutable_unaccent($2) || '%'
            OR f.codigo ILIKE '%' || $2 || '%')
     ORDER BY u.usos DESC, f.nombre
     LIMIT $3`;

  const r = await db.query<{
    id: string;
    clase: "servicio" | "producto";
    nombre: string;
    codigo: string | null;
    codigo_cabys: string | null;
    codigo_tarifa_iva: string | null;
    usos: number;
  }>(sql, [tenantId, q === "" ? null : q, limite]);

  const total = await db.query<{ n: string }>(
    `SELECT (
       (SELECT count(*) FROM inv_servicios s
         WHERE s.tenant_id = $1 AND s.activo AND s.reemplazado_por_id IS NULL
           AND (s.codigo_cabys IS NULL OR btrim(s.codigo_cabys) = ''
                OR s.codigo_tarifa_iva IS NULL OR btrim(s.codigo_tarifa_iva) = ''))
       +
       (SELECT count(*) FROM inv_productos p
         WHERE p.tenant_id = $1 AND p.activo
           AND (p.codigo_cabys IS NULL OR btrim(p.codigo_cabys) = ''
                OR p.codigo_tarifa_iva IS NULL OR btrim(p.codigo_tarifa_iva) = ''))
     )::text AS n`,
    [tenantId]
  );

  return {
    items: r.rows.map((f) => {
      const sinCabys = !f.codigo_cabys || f.codigo_cabys.trim() === "";
      const sinTarifa = !f.codigo_tarifa_iva || f.codigo_tarifa_iva.trim() === "";
      return {
        id: f.id,
        clase: f.clase,
        nombre: f.nombre,
        codigo: f.codigo,
        falta: sinCabys && sinTarifa ? "ambos" : sinCabys ? "cabys" : "tarifa",
        codigoCabys: f.codigo_cabys,
        codigoTarifaIva: f.codigo_tarifa_iva,
        usos: f.usos,
      };
    }),
    total: Number(total.rows[0].n),
  };
}

/**
 * Escribe el código EN EL CATÁLOGO, no en la factura.
 *
 * Es la diferencia que pedía Medicavet. Ponerlo solo en la línea del
 * comprobante arregla esa factura y deja la próxima igual de rota: el
 * cajero vuelve a pelear con lo mismo mañana.
 *
 * MISMA VALIDACIÓN QUE LA COLA DE MIGRACIÓN. El código se comprueba
 * contra `fact_cat_cabys` antes de escribirlo en nada: ponerlo en varios
 * ítems de una vez y que esté mal es peor que no ponerlo. Y la tarifa, si
 * no viene, sale de la que el catálogo sugiere para ese código --el IVA
 * viaja con el código, no se elige aparte--.
 *
 * TAMBIÉN CIERRA LA FILA DE LA COLA, si la había. El dato se puede
 * arreglar por dos caminos y el que no se usó no puede quedar diciendo
 * que falta algo que ya está.
 */
export async function asignarCabysAlCatalogo(
  db: PoolClient,
  tenantId: string,
  datos: {
    items: Array<{ clase: "servicio" | "producto"; id: string }>;
    codigoCabys: string;
    codigoTarifaIva?: string | null;
    personaId: string | null;
  }
): Promise<{ asignados: number; descripcion: string | null; tarifa: string | null }> {
  const codigo = datos.codigoCabys.trim();
  if (!/^\d{13}$/.test(codigo)) {
    throw new AsignacionInvalida("El código CABYS tiene 13 dígitos.");
  }
  if (datos.items.length === 0) {
    throw new AsignacionInvalida("No se marcó ningún producto ni servicio.");
  }

  const { fila, desconocido } = await verificarCodigoCabys(db, codigo);
  if (!fila && !desconocido) {
    throw new AsignacionInvalida(
      `El código ${codigo} no está en el catálogo CABYS. Búsquelo por su descripción: ` +
        "ponerlo en varios ítems de una vez y que esté mal es peor que no ponerlo."
    );
  }
  const tarifa = datos.codigoTarifaIva ?? fila?.codigoTarifaIvaSugerido ?? null;

  const servicios = datos.items.filter((i) => i.clase === "servicio").map((i) => i.id);
  const productos = datos.items.filter((i) => i.clase === "producto").map((i) => i.id);
  let asignados = 0;

  if (servicios.length > 0) {
    const r = await db.query(
      `UPDATE inv_servicios
          SET codigo_cabys = $3,
              codigo_tarifa_iva = COALESCE($4, codigo_tarifa_iva),
              actualizado_en = now()
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, servicios, codigo, tarifa]
    );
    asignados += r.rowCount ?? 0;
  }
  if (productos.length > 0) {
    const r = await db.query(
      `UPDATE inv_productos
          SET codigo_cabys = $3,
              codigo_tarifa_iva = COALESCE($4, codigo_tarifa_iva),
              actualizado_en = now()
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, productos, codigo, tarifa]
    );
    asignados += r.rowCount ?? 0;
  }

  // La cola de la migración, si ese servicio estaba ahí.
  if (servicios.length > 0) {
    await db.query(
      `UPDATE mig_pendientes
          SET estado = 'resuelto', resuelto_por = $3, resuelto_en = now(),
              motivo_resolucion = $4
        WHERE tenant_id = $1 AND cola = 'servicio_sin_cabys' AND estado = 'pendiente'
          AND destino_id = ANY($2::uuid[])`,
      [
        tenantId,
        servicios,
        datos.personaId,
        `Clasificado como ${codigo}${fila ? ` (${fila.descripcion})` : ""} desde el cobro.`,
      ]
    );
  }

  return { asignados, descripcion: fila?.descripcion ?? null, tarifa };
}
