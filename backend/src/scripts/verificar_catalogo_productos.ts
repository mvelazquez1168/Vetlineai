// =====================================================================
// VERIFICADOR DEL CATÁLOGO DE PRODUCTOS — punto 27 de la cola.
//
//   docker compose exec backend npm run catalogo-27
//
// SIN --transpile-only. Entra en la cadena de antes de desplegar.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE SER CIERTO
// ---------------------------------------------------------------------
//
//  * El ensayo en vacío **no escribe**. Es la primera, porque este guion
//    corre sobre los datos reales de una clínica y el modo por omisión
//    tiene que ser inofensivo.
//  * El catálogo entra **sin una sola unidad de existencia**: eso lo fija
//    la toma física, y un número viejo es un número inventado.
//  * Una línea de venta se liga por el código que su descripción trae
//    adelante, y lo que ya es un servicio se liga al servicio, no se
//    convierte en producto.
//  * Lo que no está en el reporte se crea igual —si no, seis años de
//    ventas quedan ilegibles— y queda **por revisar** en Calidad de
//    datos, con el motivo escrito.
//  * Correrlo dos veces no duplica nada.
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  armarCatalogo,
  codigoDeLaDescripcion,
  filasDelReporte,
  normalizar,
} from "../migracion/catalogoProductos";

const PREFIJO = "probe-catalogo";
let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown): void {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const CSV = [
  "dv_id,codigo,codigo_barras,nombre,linea,cabys,tarifa,existencia,minimo,costo,precio,proveedor",
  "8,7441003111318,7441003111318,AMOXICILINA LA 1 ML,farmacia,3564099000000,08,212,100,300,1402.65,CORPECO",
  "9,DV-9,,BRAVECTO GATO 6.25 - 12.5 KG,farmacia,3564008000000,08,0,0,22630.21,30637.17,VETIM",
  "10,472,,CATETER PARA GATO CON ESTILETE,pet_shop,,08,2,0,2900,4424.78,",
].join("\n");

async function limpiar(): Promise<void> {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`DELETE FROM mig_pendientes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM vta_cargos WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM vta_cuentas WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_presentaciones WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_productos WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_servicios WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_proveedores WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

interface Escenario {
  tenantId: string;
  servicioId: string;
}

async function montar(): Promise<Escenario> {
  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
     VALUES ($1, 'probe-catalogo@probe.test', 'CR', 'activa') RETURNING id`,
    [`${PREFIJO} clínica`]
  );
  const tenantId = t.rows[0].id;

  return await conAlcanceTenant(tenantId, async (db) => {
    const servicio = await db.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio, activo)
       VALUES ($1,'SRV-1','GROOMING YORKIE','grooming',15000,true) RETURNING id`,
      [tenantId]
    );
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, numero, estado) VALUES ($1, 1, 'abierta') RETURNING id`,
      [tenantId]
    );
    // CUATRO LÍNEAS DE VENTA IMPORTADAS, una de cada caso posible.
    const cargo = async (descripcion: string, veces: number, precio: number) => {
      for (let i = 0; i < veces; i++) {
        await db.query(
          `INSERT INTO vta_cargos (tenant_id, cuenta_id, origen, descripcion, cantidad,
                                   precio_unitario, descuento)
           VALUES ($1,$2,'manual',$3,1,$4,0)`,
          [tenantId, cuenta.rows[0].id, descripcion, precio]
        );
      }
    };
    await cargo("7441003111318 AMOXICILINA LA 1 ML", 5, 1402.65); // está en el reporte
    await cargo("472 CATETER PARA GATO CON ESTILETE", 3, 4424.78); // también
    await cargo("GROOMING YORKIE", 7, 15000); // es un servicio
    await cargo("794 AMOXI-TABS TAB 250MG", 4, 900); // descontinuado
    return { tenantId, servicioId: servicio.rows[0].id };
  });
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_catalogo_productos");
  await limpiar();
  const e = await montar();
  const reporte = filasDelReporte(CSV);

  try {
    // =================================================================
    console.log("\n1. LA LECTURA DEL REPORTE");
    // =================================================================
    assert(reporte.length === 3, "el CSV se lee entero", reporte.length);
    assert(
      reporte[0].codigo === "7441003111318" && reporte[0].linea === "farmacia",
      "con su código y su línea de negocio"
    );
    assert(reporte[2].cabys === null, "y un CABYS vacío queda en nulo, no en cadena vacía");
    assert(
      codigoDeLaDescripcion("216  MELOXIVET INYECTABLE 20 ML") === "216",
      "el código sale del principio de la descripción"
    );
    assert(normalizar("Grooming Yorkie ") === "GROOMING YORKIE", "y el nombre se normaliza para comparar");

    // =================================================================
    console.log("\n2. EL ENSAYO EN VACÍO NO ESCRIBE");
    // =================================================================
    const ensayo = await conAlcanceTenant(e.tenantId, async (db) => {
      await db.query("BEGIN");
      const r = await armarCatalogo(db, e.tenantId, reporte, { escribir: false });
      await db.query("ROLLBACK");
      return r;
    });
    assert(ensayo.productosCreados === 3, "cuenta los tres productos del reporte", ensayo.productosCreados);
    assert(
      ensayo.lineasLigadasAProducto === 8,
      "y las ocho lineas que el reporte liga (5 + 3) — el ensayo INDEXA lo que crearia",
      ensayo.lineasLigadasAProducto
    );
    assert(
      ensayo.productosDesdeVentas === 1,
      "y no confunde con «desde las ventas» lo que el reporte ya trae",
      ensayo.productosDesdeVentas
    );
    assert(
      ensayo.lineasLigadasAServicio === 7,
      "y las siete líneas que son de un servicio",
      ensayo.lineasLigadasAServicio
    );
    const tras = await conAlcanceTenant(e.tenantId, async (db) =>
      Number(
        (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM inv_productos`)).rows[0].n
      )
    );
    assert(tras === 0, "y NO escribió ni un producto", tras);

    // =================================================================
    console.log("\n3. APLICAR");
    // =================================================================
    const r = await conAlcanceTenant(e.tenantId, async (db) => {
      await db.query("BEGIN");
      const x = await armarCatalogo(db, e.tenantId, reporte, { escribir: true });
      await db.query("COMMIT");
      return x;
    });
    // LA ASERCION QUE JUSTIFICA EL ENSAYO: tiene que predecir lo mismo
    // que aplicar, numero por numero. La primera corrida contra
    // produccion decia «1 483 productos desde las ventas» y al aplicar
    // habrian sido 537: el ensayo no indexaba lo que iba a crear.
    assert(
      JSON.stringify(ensayo) === JSON.stringify(r),
      "EL ENSAYO PREDICE EXACTAMENTE LO QUE PASA AL APLICAR",
      `ensayo ${JSON.stringify(ensayo)} vs aplicado ${JSON.stringify(r)}`
    );
    assert(r.productosCreados === 3, "entran los tres del reporte", r.productosCreados);
    assert(r.proveedoresCreados === 2, "y sus dos proveedores", r.proveedoresCreados);
    assert(
      r.productosDesdeVentas === 1,
      "más el descontinuado que solo aparece en las ventas",
      r.productosDesdeVentas
    );

    await conAlcanceTenant(e.tenantId, async (db) => {
      const stock = await db.query<{ n: string }>(
        `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes`
      );
      assert(
        Number(stock.rows[0].n) === 0,
        "EL INVENTARIO ARRANCA EN CERO: la existencia la fija la toma física",
        stock.rows[0].n
      );
      const movs = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_movimientos WHERE tenant_id = $1`,
        [e.tenantId]
      );
      assert(Number(movs.rows[0].n) === 0, "y no se escribió ningún movimiento", movs.rows[0].n);

      const amoxi = await db.query<{ codigo_cabys: string; linea_negocio: string; precio: string }>(
        `SELECT p.codigo_cabys, p.linea_negocio, pres.precio_venta::text AS precio
           FROM inv_productos p JOIN inv_presentaciones pres ON pres.producto_id = p.id
          WHERE p.tenant_id = $1 AND p.codigo = '7441003111318'`,
        [e.tenantId]
      );
      assert(amoxi.rows[0].codigo_cabys === "3564099000000", "el CABYS viene del reporte");
      assert(Number(amoxi.rows[0].precio) === 1402.65, "y el precio también", amoxi.rows[0].precio);

      const ligadas = await db.query<{ producto: string; servicio: string; sueltas: string }>(
        `SELECT count(*) FILTER (WHERE presentacion_id IS NOT NULL)::text AS producto,
                count(*) FILTER (WHERE servicio_id IS NOT NULL)::text AS servicio,
                count(*) FILTER (WHERE presentacion_id IS NULL AND servicio_id IS NULL)::text AS sueltas
           FROM vta_cargos WHERE tenant_id = $1`,
        [e.tenantId]
      );
      assert(
        Number(ligadas.rows[0].producto) === 12,
        "doce líneas quedan ligadas a un producto (5 + 3 + 4)",
        ligadas.rows[0].producto
      );
      assert(
        Number(ligadas.rows[0].servicio) === 7,
        "y las siete del grooming al SERVICIO, no a un producto inventado",
        ligadas.rows[0].servicio
      );
      assert(Number(ligadas.rows[0].sueltas) === 0, "no queda ninguna suelta", ligadas.rows[0].sueltas);

      const pendiente = await db.query<{ detalle: string; origen_id: string }>(
        `SELECT detalle, origen_id FROM mig_pendientes
          WHERE tenant_id = $1 AND cola = 'item_sin_catalogo' AND estado = 'pendiente'`,
        [e.tenantId]
      );
      assert(pendiente.rowCount === 1, "el descontinuado queda POR REVISAR", pendiente.rowCount);
      assert(
        pendiente.rows[0].detalle.includes("CABYS"),
        "y dice qué le falta, no solo que falta algo",
        pendiente.rows[0].detalle.slice(0, 90)
      );

      const sinServicio = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_productos
          WHERE tenant_id = $1 AND nombre ILIKE '%GROOMING%'`,
        [e.tenantId]
      );
      assert(
        Number(sinServicio.rows[0].n) === 0,
        "un servicio NO se convirtió en producto",
        sinServicio.rows[0].n
      );
    });

    // =================================================================
    console.log("\n4. CORRERLO DOS VECES NO DUPLICA");
    // =================================================================
    const segunda = await conAlcanceTenant(e.tenantId, async (db) => {
      await db.query("BEGIN");
      const x = await armarCatalogo(db, e.tenantId, reporte, { escribir: true });
      await db.query("COMMIT");
      return x;
    });
    assert(segunda.productosCreados === 0, "la segunda corrida no crea nada", segunda.productosCreados);
    assert(
      segunda.productosDesdeVentas === 0,
      "ni siquiera el descontinuado, que ya tiene su producto",
      segunda.productosDesdeVentas
    );
    const totales = await conAlcanceTenant(e.tenantId, async (db) =>
      Number(
        (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM inv_productos`)).rows[0].n
      )
    );
    assert(totales === 4, "siguen siendo cuatro productos", totales);
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
