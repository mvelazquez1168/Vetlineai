import { PRODUCTOS, PROVEEDORES, ProductoDemo } from "./productosDemo";

// =====================================================================
// CARGAR EL CATÁLOGO DE LA CLÍNICA DE DEMOSTRACIÓN
//
// Proveedores, productos con su CABYS, presentaciones, lotes con
// vencimiento, existencia de arranque y unas órdenes de compra.
//
// ---------------------------------------------------------------------
// LA EXISTENCIA ENTRA COMO MOVIMIENTO, NO COMO NÚMERO
// ---------------------------------------------------------------------
//
// `inv_lotes.cantidad` la mantiene un disparador a partir de
// `inv_movimientos`. Escribirle la cantidad al lote directamente dejaría
// el kardex vacío: el inventario diría «hay 36» y la pantalla de
// movimientos no podría explicar de dónde salieron. Cada existencia
// entra con un movimiento de tipo `inventario_inicial`, que es
// exactamente lo que es.
//
// ---------------------------------------------------------------------
// SE PUEDE VOLVER A CORRER
// ---------------------------------------------------------------------
//
// Todo lo que crea lleva el código `DEMO-###`. Al empezar borra lo suyo
// y vuelve a sembrar. Los movimientos de inventario NO se borran —son
// inmutables por disparador, y está bien que lo sean—, así que se borran
// los productos, y la cascada se lleva sus lotes y sus movimientos.
// =====================================================================

export const MARCA_CATALOGO = "DEMO";

/** Desde qué número numera el seed sus órdenes de compra. */
const PRIMERA_ORDEN = 9001;

export interface ResultadoCatalogo {
  proveedores: number;
  productos: number;
  sinCabys: string[];
  bajoMinimo: number;
  lotesPorVencer: number;
  lotesVencidos: number;
  ordenesCompra: number;
  controlados: number;
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

/** El código con el que el seed reconoce lo suyo: DEMO-001, DEMO-002… */
function codigoDe(indice: number): string {
  return `${MARCA_CATALOGO}-${String(indice + 1).padStart(3, "0")}`;
}

/** La línea de negocio que le toca a cada familia. */
function lineaDe(familia: string): string {
  if (familia === "Vacunas") return "vacunacion";
  if (familia === "Alimentos" || familia === "Accesorios" || familia === "Higiene") return "pet_shop";
  if (familia === "Material medico") return "consulta";
  return "farmacia";
}

export async function sembrarCatalogo(
  db: Ejecutor,
  tenantId: string,
  bodegaId: string,
  personaId: string
): Promise<ResultadoCatalogo> {
  // -------------------------------------------------------------------
  // 1. LO DE ANTES SE ACTUALIZA, NO SE BORRA
  // -------------------------------------------------------------------
  //
  // El primer intento borraba sus productos y los volvía a crear. No se
  // puede, y la base tiene razón: el libro de medicamentos controlados
  // no acepta un DELETE —«una corrección se escribe como un asiento de
  // ajuste, con su motivo y su responsable»— y el envase de una ketamina
  // tampoco se borra. Son registros ante el Ministerio de Salud.
  //
  // Así que el catálogo se vuelve a correr actualizando lo que ya está,
  // por código. Lo único que sí se borra son las órdenes de compra del
  // seed, que no tienen esa protección.
  // `inv_ordenes_compra.numero` es un entero, no un texto: la marca del
  // seed no puede ir en el nombre. Las órdenes del seed son las 9001 en
  // adelante, un rango al que la numeración real no va a llegar en la
  // clínica de demostración.
  await db.query(
    `DELETE FROM inv_ordenes_compra WHERE tenant_id = $1 AND numero >= ${PRIMERA_ORDEN}`,
    [tenantId]
  );
  // -------------------------------------------------------------------
  // 2. PROVEEDORES
  // -------------------------------------------------------------------
  const proveedorIds: string[] = [];
  for (const p of PROVEEDORES) {
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM inv_proveedores WHERE tenant_id = $1 AND nombre = $2 LIMIT 1`,
      [tenantId, p.nombre]
    );
    const id =
      ya.rows[0]?.id ??
      (
        await db.query<{ id: string }>(
          `INSERT INTO inv_proveedores (tenant_id, nombre, contacto_nombre, contacto_telefono,
                                        dias_credito, activo)
           VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
          [tenantId, p.nombre, p.contacto, p.telefono, p.dias]
        )
      ).rows[0].id;
    proveedorIds.push(id);
  }

  // -------------------------------------------------------------------
  // 3. LAS SUSTANCIAS CONTROLADAS QUE YA EXISTEN
  // -------------------------------------------------------------------
  const sustancias = new Map<string, string>();
  const subs = await db.query<{ id: string; nombre: string }>(
    `SELECT DISTINCT ON (nombre) id, nombre FROM ctl_sustancias ORDER BY nombre, id`
  );
  subs.rows.forEach((s) => sustancias.set(s.nombre.toLowerCase(), s.id));

  // -------------------------------------------------------------------
  // 4. LOS PRODUCTOS
  // -------------------------------------------------------------------
  const sinCabys: string[] = [];
  let cargados = 0;
  let bajoMinimo = 0;
  let porVencer = 0;
  let vencidos = 0;
  let controlados = 0;
  const presentacionPorIndice = new Map<number, { producto: string; presentacion: string; costo: number }>();

  for (let i = 0; i < PRODUCTOS.length; i++) {
    const p: ProductoDemo = PRODUCTOS[i];

    // EL CABYS SE COMPRUEBA CONTRA EL CATÁLOGO OFICIAL. Si el código no
    // está, el producto no entra: un producto sin CABYS válido no se
    // puede facturar, y cargarlo sería dejarle el problema a quien lo
    // venda.
    const cab = await db.query<{ codigo: string; tarifa: string | null }>(
      `SELECT codigo, codigo_tarifa_iva_sugerido AS tarifa
         FROM fact_cat_cabys WHERE codigo = $1`,
      [p.cabys]
    );
    if (cab.rows.length === 0 || !cab.rows[0].tarifa) {
      sinCabys.push(`${p.nombre} (${p.cabys})`);
      continue;
    }

    const codigo = codigoDe(i);
    const sustanciaId = p.controlado ? sustancias.get(p.controlado.toLowerCase()) ?? null : null;
    if (p.controlado && !sustanciaId) sinCabys.push(`${p.nombre}: no existe la sustancia ${p.controlado}`);
    if (sustanciaId) controlados++;

    const prod = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, categoria, linea_negocio,
                                  codigo_cabys, codigo_tarifa_iva, unidad_base, minimo,
                                  punto_reorden, requiere_receta, requiere_refrigeracion,
                                  tipo_clinico, proveedor_preferido_id,
                                  sustancia_controlada_id, unidad_control, sustancia_por_unidad_base,
                                  activo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'unidad',$8,$9,$10,$11,$12,$13,$14,
               CASE WHEN $14::uuid IS NULL THEN NULL ELSE 'mg' END,
               CASE WHEN $14::uuid IS NULL THEN NULL ELSE 1 END,
               true)
       ON CONFLICT (tenant_id, codigo) DO UPDATE
          SET nombre = EXCLUDED.nombre, categoria = EXCLUDED.categoria,
              linea_negocio = EXCLUDED.linea_negocio,
              codigo_cabys = EXCLUDED.codigo_cabys,
              codigo_tarifa_iva = EXCLUDED.codigo_tarifa_iva,
              minimo = EXCLUDED.minimo, punto_reorden = EXCLUDED.punto_reorden,
              requiere_receta = EXCLUDED.requiere_receta,
              requiere_refrigeracion = EXCLUDED.requiere_refrigeracion,
              tipo_clinico = EXCLUDED.tipo_clinico,
              proveedor_preferido_id = EXCLUDED.proveedor_preferido_id,
              activo = true
       RETURNING id`,
      [
        tenantId,
        codigo,
        p.nombre,
        p.familia,
        lineaDe(p.familia),
        cab.rows[0].codigo,
        cab.rows[0].tarifa,
        p.minimo,
        Math.ceil(p.minimo * 1.5),
        p.receta ?? false,
        p.frio ?? false,
        p.tipoClinico ?? null,
        proveedorIds[i % proveedorIds.length],
        sustanciaId,
      ]
    );

    const pres = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, precio_venta, para_compra, para_venta,
                                       para_consumo)
       VALUES ($1,$2,$3,'Unidad',1,'Unid',$4,true,true,true)
       ON CONFLICT (tenant_id, codigo_interno) DO UPDATE
          SET precio_venta = EXCLUDED.precio_venta
       RETURNING id`,
      [tenantId, prod.rows[0].id, codigo, p.precio]
    );
    presentacionPorIndice.set(i, {
      producto: prod.rows[0].id,
      presentacion: pres.rows[0].id,
      costo: p.costo,
    });

    // EL VENCIMIENTO ES LA ESCENA. Un lote que vence dentro de treinta
    // días y uno ya vencido son lo que hace que la pantalla de alertas
    // tenga algo que mostrar.
    const vencimiento =
      p.escena === "vencido"
        ? "current_date - 12"
        : p.escena === "vence_30"
          ? "current_date + 18"
          : `current_date + ${120 + (i % 9) * 45}`;
    if (p.escena === "vencido") vencidos++;
    if (p.escena === "vence_30") porVencer++;
    if (p.escena === "bajo_minimo") bajoMinimo++;

    // `xmax = 0` distingue la fila recién insertada de la actualizada.
    // Hace falta: el movimiento de existencia inicial se escribe UNA
    // vez, porque volver a escribirlo duplicaría el stock en cada
    // corrida.
    const lote = await db.query<{ id: string; nuevo: boolean }>(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento, costo_unitario, cantidad)
       VALUES ($1,$2,$3,$4,${vencimiento},$5,0)
       ON CONFLICT (producto_id, bodega_id, numero) DO UPDATE
          SET vencimiento = EXCLUDED.vencimiento, costo_unitario = EXCLUDED.costo_unitario
       RETURNING id, (xmax = 0) AS nuevo`,
      [tenantId, prod.rows[0].id, bodegaId, `L-${codigo}`, p.costo]
    );

    if (p.existencia > 0 && lote.rows[0].nuevo) {
      await db.query(
        `INSERT INTO inv_movimientos (tenant_id, tipo, producto_id, bodega_id, lote_id,
                                      cantidad_base, presentacion_id, cantidad_presentacion,
                                      costo_unitario, motivo, persona_id)
         VALUES ($1,'inventario_inicial',$2,$3,$4,$5,$6,$5,$7,'toma_inicial',$8)`,
        [
          tenantId,
          prod.rows[0].id,
          bodegaId,
          lote.rows[0].id,
          p.existencia,
          pres.rows[0].id,
          p.costo,
          personaId,
        ]
      );
    }
    cargados++;
  }

  // -------------------------------------------------------------------
  // 5. TRES ÓRDENES DE COMPRA, EN TRES ESTADOS
  // -------------------------------------------------------------------
  //
  // Una recibida, una enviada esperando mercadería y una sugerida por el
  // sistema. Con una sola, la pantalla de compras no muestra en qué se
  // diferencian los estados, que es justo lo que hay que enseñar.
  const estados = ["recibida", "enviada", "sugerida"];
  let ordenes = 0;
  const indices = [...presentacionPorIndice.keys()];
  for (let k = 0; k < estados.length; k++) {
    if (indices.length === 0) break;
    const orden = await db.query<{ id: string }>(
      `INSERT INTO inv_ordenes_compra (tenant_id, numero, proveedor_id, bodega_id, estado,
                                       creado_por, creado_en, enviada_en, recibida_en)
       VALUES ($1,$2,$3,$4,$5::text,$6, now() - ($7 || ' days')::interval,
               CASE WHEN $5::text <> 'sugerida' THEN now() - ($7 || ' days')::interval END,
               CASE WHEN $5::text = 'recibida' THEN now() - ($8 || ' days')::interval END)
       RETURNING id`,
      [
        tenantId,
        PRIMERA_ORDEN + k,
        proveedorIds[k % proveedorIds.length],
        bodegaId,
        estados[k],
        personaId,
        String(30 - k * 10),
        String(24 - k * 10),
      ]
    );
    for (let j = 0; j < 6; j++) {
      const idx = indices[(k * 7 + j * 3) % indices.length];
      const d = presentacionPorIndice.get(idx)!;
      await db.query(
        `INSERT INTO inv_orden_compra_lineas (tenant_id, orden_id, producto_id, presentacion_id,
                                              cantidad_pedida, cantidad_recibida_base, costo_unitario)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          tenantId,
          orden.rows[0].id,
          d.producto,
          d.presentacion,
          10 + j * 5,
          estados[k] === "recibida" ? 10 + j * 5 : 0,
          d.costo,
        ]
      );
    }
    ordenes++;
  }

  const bajo = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM inv_productos p
      WHERE p.tenant_id = $1 AND p.codigo LIKE $2 AND p.minimo > 0
        AND COALESCE((SELECT sum(l.cantidad) FROM inv_lotes l WHERE l.producto_id = p.id), 0) < p.minimo`,
    [tenantId, `${MARCA_CATALOGO}-%`]
  );

  return {
    proveedores: proveedorIds.length,
    productos: cargados,
    sinCabys,
    bajoMinimo: bajo.rows[0].n,
    lotesPorVencer: porVencer,
    lotesVencidos: vencidos,
    ordenesCompra: ordenes,
    controlados,
  };
}
