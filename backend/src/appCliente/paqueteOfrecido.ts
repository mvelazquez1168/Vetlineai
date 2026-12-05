import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL PAQUETE QUE UN BANNER OFRECE — el destino «ver un paquete» que el
// prompt 17 dejó sin terminar.
//
// ---------------------------------------------------------------------
// SE MIRA, NO SE COMPRA
// ---------------------------------------------------------------------
//
// La app del cliente no cobra. No hay carrito, no hay pasarela y no va
// a haberla en esta fase: los paquetes se venden en el mostrador o en
// la atención (`vender_en_atencion`). Así que esta pantalla dice qué
// incluye y cuánto vale, y el botón lleva a pedir una cita.
//
// Inventar un «Comprar» que termine en «acérquese a la clínica» sería
// peor que no tenerlo: el cliente toca esperando pagar.
//
// ---------------------------------------------------------------------
// SOLO LAS PLANTILLAS QUE ESTÁN A LA VENTA
// ---------------------------------------------------------------------
//
// `activa`, `vigente` y la ventana `venta_desde`/`venta_hasta`. Un
// banner puede sobrevivir a la promoción que anuncia; si la plantilla
// dejó de venderse, la respuesta es «ya no está disponible» y no la
// ficha de algo que la clínica no puede vender hoy.
// ---------------------------------------------------------------------

export interface PaqueteOfrecido {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: number;
  /** Lo que el cliente ahorra, si la plantilla declara un descuento. */
  descuentoPct: number | null;
  vigenciaDias: number | null;
  componentes: Array<{ etiqueta: string; cantidad: number; lectura: string }>;
}

export async function paqueteOfrecido(
  db: PoolClient,
  tenantId: string,
  plantillaId: string
): Promise<PaqueteOfrecido | null> {
  const p = await db.query<{
    id: string;
    nombre: string;
    descripcion: string | null;
    precio: string;
    descuento_pct: string | null;
    vigencia_dias: number | null;
  }>(
    `SELECT id, nombre, descripcion, precio, descuento_pct, vigencia_dias
       FROM fid_paquete_plantillas
      WHERE id = $1 AND tenant_id = $2
        AND activa AND vigente
        AND (venta_desde IS NULL OR venta_desde <= current_date)
        AND (venta_hasta IS NULL OR venta_hasta >= current_date)`,
    [plantillaId, tenantId]
  );
  if (!p.rows[0]) return null;

  const c = await db.query<{ etiqueta: string; cantidad: string }>(
    `SELECT etiqueta, cantidad FROM fid_paquete_componentes
      WHERE plantilla_id = $1 AND tenant_id = $2
      ORDER BY orden, etiqueta`,
    [plantillaId, tenantId]
  );

  const f = p.rows[0];
  return {
    id: f.id,
    nombre: f.nombre,
    descripcion: f.descripcion,
    precio: Number(f.precio),
    descuentoPct: f.descuento_pct === null ? null : Number(f.descuento_pct),
    vigenciaDias: f.vigencia_dias,
    componentes: c.rows.map((x) => {
      const n = Number(x.cantidad);
      return {
        etiqueta: x.etiqueta,
        cantidad: n,
        // LA LECTURA LA ARMA EL SERVIDOR, igual que en los paquetes que
        // el cliente ya tiene: así las dos pantallas dicen lo mismo.
        lectura: n === 1 ? `1 ${x.etiqueta}` : `${n} ${x.etiqueta}`,
      };
    }),
  };
}
