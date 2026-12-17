import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// A QUÉ DOCUMENTO APUNTA CADA FILA DE LA COLA — D-023
// ---------------------------------------------------------------------
//
// EL DEFECTO QUE ESTO CIERRA: «Estudios por asignar» decía 2 456 arriba y
// mostraba 0 en la lista. La recarga de ventas del 13/12 cambió la clave
// del documento —de «el número solo» a «tipo|año|número»— y no reescribió
// `mig_pendientes.origen_id`, así que el `JOIN` de la pantalla se caía en
// la primera línea. El contador y la lista se calculaban por caminos
// distintos y nadie comparaba los dos números.
//
// CÓMO SE ARREGLÓ DE FONDO: la cola dejó de apuntar al documento por un
// texto y pasó a apuntarlo por `cuenta_id`, una clave foránea de verdad.
// Un texto que guarda la identidad de otra fila se rompe en silencio el
// día que esa identidad cambia de forma; una clave foránea no.
//
// POR QUÉ ESTE MÓDULO NO TIENE LA LÓGICA: la resolución vive en la
// función `mig_resolver_cuenta_de_pendientes` de la migración 317, en la
// base. La llaman la propia migración, la carga, la recarga de ventas y
// el verificador: si fuera una copia en cada uno, la próxima vez que
// cambie el criterio tres dirían una cosa y la cuarta otra. Acá solo está
// el nombre de la función y el tipo de lo que devuelve.
// ---------------------------------------------------------------------

export interface ResolucionDeDocumentos {
  /** Filas que quedaron apuntando a su documento. */
  resueltos: number;
  /**
   * El mismo número existe en más de un documento —tipo o año distintos—.
   * NO se emparejan a la fuerza: pondría el estudio en la venta
   * equivocada, y una vez asignado nadie lo vuelve a mirar.
   */
  ambiguos: number;
  /** El número no existe en ningún documento de la clínica. */
  sinDocumento: number;
  /**
   * El documento existe pero NO TIENE CLIENTE.
   *
   * Encontrado midiendo producción justo después de aplicar la 317: de
   * las 2 456 de Medicavet, 254 eran ambiguas y **619 ventas no tenían
   * cliente**, así que el contador prometía 2 202 y la lista mostraba
   * 1 583. Es el mismo defecto de la 317 un tamaño más chico.
   *
   * No se pueden resolver eligiendo: la pregunta de la cola es de cuál
   * mascota DEL CLIENTE es, y sin cliente no hay entre qué elegir.
   *
   * Y HOY NO SE PUEDEN DESTRABAR DESDE NINGUNA PANTALLA. Lo dije mal una
   * vez: `asignarClienteDeCuenta` rechaza cualquier cuenta que no esté
   * `abierta` —«lo que se cobró se cobró»— y estas 619 cuelgan de 486
   * cuentas **cobradas**, todas importadas. Las 619 sí tienen el nombre
   * del cliente en texto. Ver D-040.
   */
  sinCliente: number;
}

/**
 * Vuelve a atar las colas con documento a su venta.
 *
 * ES IDEMPOTENTE: solo toca las filas con `cuenta_id` en NULL, así que
 * correrla dos veces no cambia nada. Se puede llamar al final de
 * cualquier carga o recarga que escriba ventas.
 */
export async function resolverDocumentosDeLaCola(
  db: PoolClient,
  tenantId: string
): Promise<ResolucionDeDocumentos> {
  const r = await db.query<{
    resueltos: number;
    ambiguos: number;
    sin_documento: number;
    sin_cliente: number;
  }>(`SELECT * FROM mig_resolver_cuenta_de_pendientes($1)`, [tenantId]);
  const f = r.rows[0];
  return {
    resueltos: Number(f?.resueltos ?? 0),
    ambiguos: Number(f?.ambiguos ?? 0),
    sinDocumento: Number(f?.sin_documento ?? 0),
    sinCliente: Number(f?.sin_cliente ?? 0),
  };
}

/**
 * Las colas cuyo `origen_id` es un documento de venta.
 *
 * Se leen de la base y no de una constante de acá por la misma razón de
 * arriba: la lista autoritativa es `mig_colas_con_documento()`.
 */
export async function colasConDocumento(db: PoolClient): Promise<string[]> {
  const r = await db.query<{ colas: string[] }>(`SELECT mig_colas_con_documento() AS colas`);
  return r.rows[0]?.colas ?? [];
}
