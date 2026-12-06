import { PoolClient } from "pg";
import { siguienteNumeroDeOrden } from "./numeroDeOrden";

// ---------------------------------------------------------------------
// LA ORDEN DE COMPRA LA ARMA LA CLÍNICA — sección 5 del prompt del
// 1 de diciembre.
//
// «La sugerencia es una ayuda, no la única forma de pedir.» Hasta acá
// una orden solo podía nacer de `sugerirOrden`: no se podía agregar un
// producto que el sistema no propuso, ni subir una cantidad, ni mover
// una línea a otro proveedor, ni cancelar sin borrar.
//
// ---------------------------------------------------------------------
// QUÉ SE PUEDE TOCAR, SEGÚN DÓNDE ESTÁ LA ORDEN
// ---------------------------------------------------------------------
//
//   · `sugerida` y `aprobada` → todo.
//   · `enviada` → solo con motivo, y queda la versión anterior. El
//     proveedor ya la tiene: cambiarla sin dejar rastro es pedir una
//     cosa y reclamar otra.
//   · `recibida`, `recibida_parcial`, `cancelada` → no se edita. Las
//     diferencias de lo que llegó se manejan en la recepción, que es
//     donde se miran contra la mercadería.
//
// Todo lo que cambia deja su fila en `inv_orden_compra_historial` con
// quién, cuándo, por qué y **cómo estaba antes**. Sin el «antes» el
// historial dice que algo cambió pero no qué, que es casi lo mismo que
// no decir nada.
// ---------------------------------------------------------------------

export class OrdenNoEditable extends Error {
  constructor(
    mensaje: string,
    readonly motivo: "estado" | "no_existe" | "sin_motivo" | "vacia" = "estado"
  ) {
    super(mensaje);
  }
}

const EDITABLES_SIN_MOTIVO = ["sugerida", "aprobada"];
const EDITABLE_CON_MOTIVO = "enviada";

export interface LineaEditada {
  /** La línea que ya existe. Sin esto, es una línea nueva. */
  id?: string;
  productoId: string;
  presentacionId: string;
  cantidad: number;
  costoUnitario?: number;
  motivoAjuste?: string | null;
}

interface OrdenActual {
  id: string;
  numero: number;
  estado: string;
  proveedor_id: string;
  bodega_id: string;
}

async function leerOrden(
  db: PoolClient,
  tenantId: string,
  ordenId: string
): Promise<OrdenActual> {
  const o = await db.query<OrdenActual>(
    `SELECT id, numero, estado, proveedor_id, bodega_id
       FROM inv_ordenes_compra WHERE id = $1 AND tenant_id = $2`,
    [ordenId, tenantId]
  );
  if (o.rows.length === 0) throw new OrdenNoEditable("Esa orden no existe.", "no_existe");
  return o.rows[0];
}

/** Cómo está la orden ahora, para guardarlo antes de cambiarla. */
async function retrato(db: PoolClient, ordenId: string): Promise<unknown> {
  const o = await db.query(
    `SELECT numero, estado, proveedor_id, bodega_id, factura_proveedor FROM inv_ordenes_compra
      WHERE id = $1`,
    [ordenId]
  );
  const l = await db.query(
    `SELECT producto_id, presentacion_id, cantidad_pedida, cantidad_sugerida,
            costo_unitario, motivo_ajuste
       FROM inv_orden_compra_lineas WHERE orden_id = $1 ORDER BY id`,
    [ordenId]
  );
  return { orden: o.rows[0], lineas: l.rows };
}

export async function anotarEnHistorial(
  db: PoolClient,
  tenantId: string,
  datos: {
    ordenId: string;
    accion: string;
    motivo?: string | null;
    antes?: unknown;
    personaId?: string | null;
  }
): Promise<void> {
  // EL NOMBRE SE GUARDA, no se resuelve al leer: si esa persona deja la
  // clínica, el historial tiene que seguir diciendo quién fue.
  const nombre = datos.personaId
    ? (
        await db.query<{ nombre: string }>(`SELECT nombre FROM personas WHERE id = $1`, [
          datos.personaId,
        ])
      ).rows[0]?.nombre ?? null
    : null;

  await db.query(
    `INSERT INTO inv_orden_compra_historial
       (tenant_id, orden_id, accion, motivo, antes, persona_id, persona_nombre)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)`,
    [
      tenantId,
      datos.ordenId,
      datos.accion,
      datos.motivo?.trim() || null,
      datos.antes === undefined ? null : JSON.stringify(datos.antes),
      datos.personaId ?? null,
      nombre,
    ]
  );
}

/**
 * Cambia las líneas de una orden.
 *
 * Las líneas que llegan son **la orden entera**, no un parche: lo que
 * no viene, se borró. Es lo que hace una pantalla de edición, y
 * tratarlo como parche obligaría a mandar «borrá esta» aparte.
 */
export async function editarOrden(
  db: PoolClient,
  tenantId: string,
  ordenId: string,
  datos: {
    lineas: LineaEditada[];
    motivo?: string | null;
    personaId?: string | null;
  }
): Promise<{ lineas: number; volvioAAprobacion: boolean }> {
  const o = await leerOrden(db, tenantId, ordenId);

  if (![...EDITABLES_SIN_MOTIVO, EDITABLE_CON_MOTIVO].includes(o.estado)) {
    throw new OrdenNoEditable(
      `La orden está «${o.estado}» y no se edita. Si llegó distinto de lo pedido, eso se resuelve en la recepción.`
    );
  }
  if (o.estado === EDITABLE_CON_MOTIVO && !datos.motivo?.trim()) {
    throw new OrdenNoEditable(
      "Esa orden ya se envió al proveedor: para cambiarla hay que decir por qué.",
      "sin_motivo"
    );
  }
  if (datos.lineas.length === 0) {
    throw new OrdenNoEditable("Una orden sin líneas no pide nada. Si no va a pedir, cancélela.", "vacia");
  }

  const antes = await retrato(db, ordenId);

  // LO SUGERIDO NO SE PIERDE AL EDITAR. La primera vez que una línea se
  // toca, se guarda lo que el sistema había propuesto; después ya está
  // guardado y no se pisa. Es lo que permite mostrar «pedía 12» al lado
  // de la cantidad nueva.
  await db.query(
    `UPDATE inv_orden_compra_lineas
        SET cantidad_sugerida = cantidad_pedida
      WHERE orden_id = $1 AND cantidad_sugerida IS NULL`,
    [ordenId]
  );

  const conservadas = datos.lineas.filter((l) => l.id).map((l) => l.id as string);
  await db.query(
    `DELETE FROM inv_orden_compra_lineas
      WHERE orden_id = $1 AND NOT (id = ANY($2::uuid[]))`,
    [ordenId, conservadas]
  );

  for (const l of datos.lineas) {
    if (l.cantidad <= 0) {
      throw new OrdenNoEditable("Una línea con cantidad cero no es una línea: quítela.", "vacia");
    }
    if (l.id) {
      await db.query(
        `UPDATE inv_orden_compra_lineas
            SET producto_id = $2, presentacion_id = $3, cantidad_pedida = $4,
                costo_unitario = COALESCE($5, costo_unitario),
                motivo_ajuste = $6
          WHERE id = $1 AND orden_id = $7`,
        [l.id, l.productoId, l.presentacionId, l.cantidad, l.costoUnitario ?? null,
         l.motivoAjuste?.trim() || null, ordenId]
      );
    } else {
      await db.query(
        `INSERT INTO inv_orden_compra_lineas
           (tenant_id, orden_id, producto_id, presentacion_id, cantidad_pedida,
            costo_unitario, motivo_ajuste)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (orden_id, presentacion_id)
           DO UPDATE SET cantidad_pedida = EXCLUDED.cantidad_pedida,
                         costo_unitario = EXCLUDED.costo_unitario,
                         motivo_ajuste = EXCLUDED.motivo_ajuste`,
        [tenantId, ordenId, l.productoId, l.presentacionId, l.cantidad,
         l.costoUnitario ?? 0, l.motivoAjuste?.trim() || null]
      );
    }
  }

  // UNA ORDEN ENVIADA QUE SE MODIFICA VUELVE A APROBACIÓN. Quien la
  // aprobó aprobó otra cosa; si el monto cambió, tiene que volver a
  // mirarla.
  let volvioAAprobacion = false;
  if (o.estado === EDITABLE_CON_MOTIVO) {
    await db.query(
      `UPDATE inv_ordenes_compra SET estado = 'aprobada', enviada_en = NULL WHERE id = $1`,
      [ordenId]
    );
    volvioAAprobacion = true;
  }

  await anotarEnHistorial(db, tenantId, {
    ordenId,
    accion: "editada",
    motivo: datos.motivo,
    antes,
    personaId: datos.personaId,
  });

  return { lineas: datos.lineas.length, volvioAAprobacion };
}

/**
 * Mueve una línea a la orden de otro proveedor, creándola si hace falta.
 *
 * Es el caso de «este me lo deja más barato el otro»: la línea no se
 * borra y se vuelve a escribir a mano, se mueve, y las dos órdenes
 * quedan con su historial.
 */
export async function moverLineaDeProveedor(
  db: PoolClient,
  tenantId: string,
  datos: {
    lineaId: string;
    proveedorDestinoId: string;
    personaId?: string | null;
  }
): Promise<{ ordenDestinoId: string; numeroDestino: number; creada: boolean }> {
  const l = await db.query<{
    orden_id: string;
    producto_id: string;
    presentacion_id: string;
    cantidad_pedida: string;
    costo_unitario: string;
    bodega_id: string;
    estado: string;
  }>(
    `SELECT l.orden_id, l.producto_id, l.presentacion_id, l.cantidad_pedida,
            l.costo_unitario, o.bodega_id, o.estado
       FROM inv_orden_compra_lineas l
       JOIN inv_ordenes_compra o ON o.id = l.orden_id
      WHERE l.id = $1 AND l.tenant_id = $2`,
    [datos.lineaId, tenantId]
  );
  if (l.rows.length === 0) throw new OrdenNoEditable("Esa línea no existe.", "no_existe");
  const linea = l.rows[0];
  if (!EDITABLES_SIN_MOTIVO.includes(linea.estado)) {
    throw new OrdenNoEditable(
      `La orden está «${linea.estado}»: para mover una línea hay que modificarla primero con su motivo.`
    );
  }

  // ¿YA HAY UNA ORDEN ABIERTA DE ESE PROVEEDOR PARA ESA BODEGA? Se usa
  // esa. Crear una orden por cada línea movida llenaría la pantalla de
  // órdenes de una línea.
  const abierta = await db.query<{ id: string; numero: number }>(
    `SELECT id, numero FROM inv_ordenes_compra
      WHERE tenant_id = $1 AND proveedor_id = $2 AND bodega_id = $3
        AND estado IN ('sugerida','aprobada')
      ORDER BY numero DESC LIMIT 1`,
    [tenantId, datos.proveedorDestinoId, linea.bodega_id]
  );

  let ordenDestinoId: string;
  let numeroDestino: number;
  let creada = false;
  if (abierta.rows.length > 0) {
    ordenDestinoId = abierta.rows[0].id;
    numeroDestino = abierta.rows[0].numero;
  } else {
    numeroDestino = await siguienteNumeroDeOrden(db, { tenantId });
    const nueva = await db.query<{ id: string }>(
      `INSERT INTO inv_ordenes_compra (tenant_id, numero, proveedor_id, bodega_id, estado, creado_por)
       VALUES ($1,$2,$3,$4,'sugerida',$5) RETURNING id`,
      [tenantId, numeroDestino, datos.proveedorDestinoId, linea.bodega_id, datos.personaId ?? null]
    );
    ordenDestinoId = nueva.rows[0].id;
    creada = true;
    await anotarEnHistorial(db, tenantId, {
      ordenId: ordenDestinoId,
      accion: "creada",
      motivo: "Nació al mover una línea desde otra orden.",
      personaId: datos.personaId,
    });
  }

  const antes = await retrato(db, linea.orden_id);
  await db.query(
    `INSERT INTO inv_orden_compra_lineas
       (tenant_id, orden_id, producto_id, presentacion_id, cantidad_pedida, costo_unitario)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (orden_id, presentacion_id)
       DO UPDATE SET cantidad_pedida = inv_orden_compra_lineas.cantidad_pedida + EXCLUDED.cantidad_pedida`,
    [tenantId, ordenDestinoId, linea.producto_id, linea.presentacion_id,
     linea.cantidad_pedida, linea.costo_unitario]
  );
  await db.query(`DELETE FROM inv_orden_compra_lineas WHERE id = $1`, [datos.lineaId]);

  await anotarEnHistorial(db, tenantId, {
    ordenId: linea.orden_id,
    accion: "proveedor_cambiado",
    motivo: `Una línea pasó a la orden n.º ${numeroDestino}.`,
    antes,
    personaId: datos.personaId,
  });

  return { ordenDestinoId, numeroDestino, creada };
}

/** Cancela una orden con su motivo. No la borra: la explica. */
export async function cancelarOrden(
  db: PoolClient,
  tenantId: string,
  ordenId: string,
  datos: { motivo: string; personaId?: string | null }
): Promise<void> {
  const o = await leerOrden(db, tenantId, ordenId);
  if (!datos.motivo?.trim()) {
    throw new OrdenNoEditable("Para cancelar una orden hay que decir por qué.", "sin_motivo");
  }
  if (["recibida", "recibida_parcial"].includes(o.estado)) {
    throw new OrdenNoEditable(
      "Esa orden ya recibió mercadería: cancelarla borraría una entrada que existe. Lo que sobra se devuelve al proveedor."
    );
  }
  if (o.estado === "cancelada") return;

  const antes = await retrato(db, ordenId);
  await db.query(
    `UPDATE inv_ordenes_compra
        SET estado = 'cancelada', cancelada_en = now(), cancelada_por = $2, cancelada_motivo = $3
      WHERE id = $1`,
    [ordenId, datos.personaId ?? null, datos.motivo.trim()]
  );
  await anotarEnHistorial(db, tenantId, {
    ordenId,
    accion: "cancelada",
    motivo: datos.motivo,
    antes,
    personaId: datos.personaId,
  });
}

/** Copia una orden anterior, para los pedidos que se repiten. */
export async function duplicarOrden(
  db: PoolClient,
  tenantId: string,
  ordenId: string,
  personaId?: string | null
): Promise<{ id: string; numero: number; lineas: number }> {
  const o = await leerOrden(db, tenantId, ordenId);
  const numero = await siguienteNumeroDeOrden(db, { tenantId });
  const nueva = await db.query<{ id: string }>(
    `INSERT INTO inv_ordenes_compra (tenant_id, numero, proveedor_id, bodega_id, estado, creado_por)
     VALUES ($1,$2,$3,$4,'sugerida',$5) RETURNING id`,
    [tenantId, numero, o.proveedor_id, o.bodega_id, personaId ?? null]
  );
  // Se copia lo pedido, NO lo recibido ni la factura: es un pedido
  // nuevo que se parece a uno viejo, no una copia de aquella compra.
  const copiadas = await db.query(
    `INSERT INTO inv_orden_compra_lineas
       (tenant_id, orden_id, producto_id, presentacion_id, cantidad_pedida, costo_unitario)
     SELECT $1, $2, producto_id, presentacion_id, cantidad_pedida, costo_unitario
       FROM inv_orden_compra_lineas WHERE orden_id = $3`,
    [tenantId, nueva.rows[0].id, ordenId]
  );
  await anotarEnHistorial(db, tenantId, {
    ordenId: nueva.rows[0].id,
    accion: "creada",
    motivo: `Copiada de la orden n.º ${o.numero}.`,
    personaId,
  });
  return { id: nueva.rows[0].id, numero, lineas: copiadas.rowCount ?? 0 };
}

/** Lo que le pasó a una orden, en orden. */
export async function historialDeOrden(
  db: PoolClient,
  tenantId: string,
  ordenId: string
): Promise<
  Array<{
    accion: string;
    motivo: string | null;
    persona: string | null;
    cuando: string;
    antes: unknown;
  }>
> {
  const r = await db.query<{
    accion: string;
    motivo: string | null;
    persona_nombre: string | null;
    creado_en: string;
    antes: unknown;
  }>(
    `SELECT accion, motivo, persona_nombre, creado_en::text, antes
       FROM inv_orden_compra_historial
      WHERE tenant_id = $1 AND orden_id = $2
      ORDER BY creado_en`,
    [tenantId, ordenId]
  );
  return r.rows.map((h) => ({
    accion: h.accion,
    motivo: h.motivo,
    persona: h.persona_nombre,
    cuando: h.creado_en,
    antes: h.antes,
  }));
}
