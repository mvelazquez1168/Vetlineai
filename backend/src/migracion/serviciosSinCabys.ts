import { PoolClient } from "pg";
import { verificarCodigoCabys } from "../facturacion/buscarCabys";

// ---------------------------------------------------------------------
// «SERVICIOS SIN CABYS», RESUELTA EN LA PANTALLA — punto 9 §3
//
// ---------------------------------------------------------------------
// LO QUE PASABA
// ---------------------------------------------------------------------
//
// La cola listaba los servicios sin clasificar y ofrecía **«Marcar como
// resuelto»**: ir al catálogo, buscar el servicio, abrir su ficha,
// escribir el código a mano, volver a la cola y marcar. Son 197
// servicios en Medicavet. Nadie lo iba a hacer, y la tarifa de impuesto
// quedaba vacía en los 197.
//
// Ahora se clasifica desde acá, y **en bloque**: se eligen los servicios
// que comparten clasificación —que son muchos, porque el BCCR tiene un
// solo código para «Servicios veterinarios para animales domésticos»— y
// se les pone el código de una vez. Es el mismo patrón que «vacunas y
// desparasitaciones por asignar»: el dato que falta es exactamente el
// que la cola conoce.
//
// ---------------------------------------------------------------------
// ACÁ SÍ SE RECHAZA UN CÓDIGO QUE NO EXISTE, y en el editor no
// ---------------------------------------------------------------------
//
// En el editor de un servicio, pegar un código que no está en el
// catálogo **avisa pero deja guardar**: el catálogo del BCCR se publica
// una vez al año y un código nuevo puede ser legítimo, y ahí es UN
// servicio que una persona está mirando.
//
// Acá es al revés: esto escribe el mismo código en decenas de servicios
// de una sola vez. Un código equivocado aplicado en bloque es un trabajo
// de limpieza mucho más caro que un rechazo, así que se verifica contra
// el catálogo y se rechaza con el motivo.
//
// La única excepción es el servidor donde el catálogo NO está cargado:
// ahí no se puede verificar nada, y decir «no existe» sería mentir. En
// ese caso se deja pasar, porque la alternativa es no poder clasificar
// nada.
// ---------------------------------------------------------------------

export class ClasificacionInvalida extends Error {}

export interface ServicioSinCabys {
  /** La fila de la cola, que es lo que se marca como resuelto. */
  pendienteId: string;
  servicioId: string | null;
  nombre: string;
  codigo: string | null;
  lineaNegocio: string | null;
  precio: string | null;
  /** Lo que la cola guardó al importar, por si el servicio ya no está. */
  detalle: string;
}

/**
 * Los servicios sin CABYS que la migración dejó pendientes.
 *
 * SE UNE CON `inv_servicios` y se excluye lo que ya tiene código: un
 * servicio que alguien clasificó desde el catálogo no tiene que seguir
 * apareciendo acá como pendiente. Eso pasa de verdad —la cola y la ficha
 * son dos caminos al mismo dato— y una cola que muestra trabajo ya hecho
 * se deja de mirar.
 */
export async function serviciosSinCabys(
  db: PoolClient,
  tenantId: string
): Promise<{ servicios: ServicioSinCabys[]; yaClasificados: number }> {
  const r = await db.query<{
    pendiente_id: string;
    servicio_id: string | null;
    nombre: string | null;
    codigo: string | null;
    linea_negocio: string | null;
    precio: string | null;
    detalle: string;
    tiene_cabys: boolean;
  }>(
    `SELECT p.id AS pendiente_id,
            s.id AS servicio_id,
            s.nombre,
            s.codigo,
            s.linea_negocio,
            s.precio::text AS precio,
            p.detalle,
            (s.codigo_cabys IS NOT NULL AND s.codigo_cabys <> '') AS tiene_cabys
       FROM mig_pendientes p
       LEFT JOIN inv_servicios s ON s.id = p.destino_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1
        AND p.cola = 'servicio_sin_cabys'
        AND p.estado = 'pendiente'
      ORDER BY s.nombre NULLS LAST, p.detalle`,
    [tenantId]
  );

  return {
    servicios: r.rows
      .filter((f) => !f.tiene_cabys)
      .map((f) => ({
        pendienteId: f.pendiente_id,
        servicioId: f.servicio_id,
        nombre: f.nombre ?? f.detalle,
        codigo: f.codigo,
        lineaNegocio: f.linea_negocio,
        precio: f.precio,
        detalle: f.detalle,
      })),
    // SE INFORMA, no se esconde: «12 ya están clasificados y se pueden
    // cerrar» es una respuesta útil, y permite cerrarlos en bloque.
    yaClasificados: r.rows.filter((f) => f.tiene_cabys).length,
  };
}

/**
 * Pone el mismo código CABYS (y su tarifa) en los servicios elegidos y
 * cierra sus filas de la cola.
 *
 * Una sola transacción —la de la solicitud—: o se clasifican todos los
 * marcados o ninguno. Media clasificación deja a la persona sin saber
 * cuáles quedaron.
 */
export async function clasificarServicios(
  db: PoolClient,
  tenantId: string,
  datos: {
    pendientes: string[];
    codigoCabys: string;
    codigoTarifaIva: string | null;
    personaId: string | null;
  }
): Promise<{ clasificados: number; descripcion: string | null }> {
  const codigo = datos.codigoCabys.trim();
  if (!/^\d{13}$/.test(codigo)) {
    throw new ClasificacionInvalida("El código CABYS tiene 13 dígitos.");
  }

  const { fila, desconocido } = await verificarCodigoCabys(db, codigo);
  if (!fila && !desconocido) {
    throw new ClasificacionInvalida(
      `El código ${codigo} no está en el catálogo CABYS. Búsquelo por su descripción: ` +
        "ponerlo en varios servicios de una vez y que esté mal es peor que no ponerlo."
    );
  }

  const r = await db.query<{ servicio: string }>(
    `UPDATE inv_servicios s
        SET codigo_cabys = $3,
            -- La tarifa solo se escribe si vino: la sugerencia del
            -- catálogo es una sugerencia, y quien clasifica puede haber
            -- dejado la que el servicio ya tenía.
            codigo_tarifa_iva = COALESCE($4, s.codigo_tarifa_iva),
            actualizado_en = now()
      WHERE s.tenant_id = $1
        AND s.id IN (
          SELECT destino_id FROM mig_pendientes
           WHERE tenant_id = $1 AND id = ANY($2::uuid[])
             AND cola = 'servicio_sin_cabys' AND estado = 'pendiente'
        )
      RETURNING s.nombre AS servicio`,
    [tenantId, datos.pendientes, codigo, datos.codigoTarifaIva]
  );

  await db.query(
    `UPDATE mig_pendientes
        SET estado = 'resuelto', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE tenant_id = $1 AND id = ANY($2::uuid[])
        AND cola = 'servicio_sin_cabys' AND estado = 'pendiente'`,
    [
      tenantId,
      datos.pendientes,
      datos.personaId,
      `Clasificado como ${codigo}${fila ? ` (${fila.descripcion})` : ""} desde la pantalla.`,
    ]
  );

  return { clasificados: r.rowCount ?? 0, descripcion: fila?.descripcion ?? null };
}

/**
 * Cierra las filas de la cola cuyo servicio YA tiene código.
 *
 * Existe porque el dato se puede arreglar por los dos caminos, y el que
 * se arregló por el catálogo dejaba su fila abierta para siempre. No
 * escribe nada en el servicio: solo cierra lo que ya está hecho.
 */
export async function cerrarYaClasificados(
  db: PoolClient,
  tenantId: string,
  personaId: string | null
): Promise<number> {
  const r = await db.query(
    `UPDATE mig_pendientes p
        SET estado = 'resuelto', resuelto_por = $2, resuelto_en = now(),
            motivo_resolucion = 'El servicio ya tenía su código CABYS.'
      WHERE p.tenant_id = $1
        AND p.cola = 'servicio_sin_cabys'
        AND p.estado = 'pendiente'
        AND EXISTS (
          SELECT 1 FROM inv_servicios s
           WHERE s.id = p.destino_id AND s.tenant_id = p.tenant_id
             AND s.codigo_cabys IS NOT NULL AND s.codigo_cabys <> ''
        )`,
    [tenantId, personaId]
  );
  return r.rowCount ?? 0;
}
