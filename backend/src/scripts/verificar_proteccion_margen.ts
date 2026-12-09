// LA PROTECCIÓN DE MARGEN DE LAS LISTAS DE PRECIO — cola C, punto 21.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_proteccion_margen.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ HACE FALTA PROBARLO CON DATOS PROPIOS
// ---------------------------------------------------------------------
//
// La protección mide el precio nuevo contra `inv_productos.costo_referencia`.
// Medido el 9 de diciembre en la base local: **0 de 1 927 productos
// tienen ese costo**, porque lo llena un import puntual del archivo de
// Digital Vet (`importarCostosDigitalVet.ts --aplicar`) que acá nunca
// se corrió.
//
// Con la base como está, la protección diría «sin costo» para todo y no
// bloquearía nada. Eso NO significa que ande: significa que no se puede
// comprobar. Así que este verificador se siembra su propio producto con
// costo conocido y mide las tres situaciones:
//
//   1. una bajada que deja el precio DEBAJO del costo → bloqueada;
//   2. una bajada que deja margen pero menos del mínimo → bloqueada;
//   3. una subida que deja margen de sobra → se aplica.
//
// Y la cuarta, que es la que importa de verdad: **una fila bloqueada no
// se escribe**. Si la protección solo pintara un aviso en la vista
// previa, apretar «Aplicar» igual bajaría el precio.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { aplicarMasiva, vistaPreviaMasiva } from "../inventario/precios";

const PREFIJO = "probe-margen21";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_proteccion_margen");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'inventario','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // Un producto con COSTO CONOCIDO: 1 000 de costo, 2 000 de precio.
      // Margen de partida: 100 %.
      const prod = (
        await db.query<{ id: string }>(
          // `codigo` es NOT NULL: lo pone la pantalla del catalogo, no
          // un default.
          `INSERT INTO inv_productos
             (tenant_id, codigo, nombre, unidad_base, activo, linea_negocio, costo_referencia)
           VALUES ($1, 'PROBE-CON-COSTO', 'Producto con costo', 'unidad', true, 'farmacia', 1000)
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const pres = (
        await db.query<{ id: string }>(
          // TRES COLUMNAS OBLIGATORIAS que la pantalla llena y una
          // insercion a mano no: `codigo_interno`, `unidad_medida` —con
          // FK al catalogo de Hacienda, asi que 'Unid' y no 'unidad'— y
          // `factor`.
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, unidad_medida, factor,
              precio_venta, activo, para_venta)
           VALUES ($1, $2, 'PROBE-P1', 'Unidad', 'Unid', 1, 2000, true, true) RETURNING id`,
          [tenantId, prod]
        )
      ).rows[0].id;

      const base = {
        destino: "base" as const,
        incluirServicios: false,
        redondeo: "colon" as const,
      };

      // =============================================================
      console.log("\n=== 1. Debajo del costo: bloqueada ===");
      // −60 % sobre 2 000 = 800, y el costo es 1 000.
      const bajo = await vistaPreviaMasiva(db, tenantId, {
        ...base,
        porcentaje: -60,
        margenMinimo: 20,
      });
      const filaBaja = bajo.filas.find((f) => f.presentacionId === pres);
      assert(filaBaja?.nuevo === 800, "el precio nuevo sería 800", filaBaja?.nuevo);
      assert(filaBaja?.costo === 1000, "y el costo con el que se mide es 1 000", filaBaja?.costo);
      assert(
        Boolean(filaBaja?.bloqueada),
        "QUEDA BLOQUEADA: 800 está debajo del costo de 1 000",
        filaBaja?.bloqueada
      );
      assert(
        bajo.cuantos === 0 && bajo.bloqueadas === 1,
        "y `cuantos` NO la cuenta: es lo que se va a aplicar, no lo que se encontró",
        { cuantos: bajo.cuantos, bloqueadas: bajo.bloqueadas }
      );

      // =============================================================
      console.log("\n=== 2. Con margen, pero menos del mínimo: bloqueada ===");
      // −35 % sobre 2 000 = 1 300: margen del 30 %, y el mínimo es 50 %.
      const flaco = await vistaPreviaMasiva(db, tenantId, {
        ...base,
        porcentaje: -35,
        margenMinimo: 50,
      });
      const filaFlaca = flaco.filas.find((f) => f.presentacionId === pres);
      assert(filaFlaca?.margen === 30, "el margen sería del 30 %", filaFlaca?.margen);
      assert(
        Boolean(filaFlaca?.bloqueada),
        "y queda bloqueada porque el mínimo pedido es 50 %",
        filaFlaca?.bloqueada
      );

      // =============================================================
      console.log("\n=== 3. Sin protección, la misma bajada pasa ===");
      const sinProteccion = await vistaPreviaMasiva(db, tenantId, {
        ...base,
        porcentaje: -35,
        margenMinimo: null,
      });
      const filaLibre = sinProteccion.filas.find((f) => f.presentacionId === pres);
      assert(
        !filaLibre?.bloqueada && sinProteccion.cuantos === 1,
        "APAGAR LA PROTECCIÓN ES UNA DECISIÓN VÁLIDA: liquidar algo por vencer",
        { bloqueada: filaLibre?.bloqueada, cuantos: sinProteccion.cuantos }
      );

      // =============================================================
      console.log("\n=== 4. Lo bloqueado NO SE ESCRIBE ===");
      const r = await aplicarMasiva(db, tenantId, {
        ...base,
        porcentaje: -60,
        margenMinimo: 20,
      });
      assert(r.aplicadas === 0, "no se aplicó ninguna", r.aplicadas);
      const despues = await db.query<{ precio_venta: string }>(
        `SELECT precio_venta FROM inv_presentaciones WHERE id = $1`,
        [pres]
      );
      assert(
        Number(despues.rows[0].precio_venta) === 2000,
        "y EL PRECIO SIGUE EN 2 000: la protección bloquea de verdad, no solo avisa",
        despues.rows[0].precio_venta
      );

      // =============================================================
      console.log("\n=== 5. Una subida con margen de sobra sí se aplica ===");
      const sube = await aplicarMasiva(db, tenantId, {
        ...base,
        porcentaje: 10,
        margenMinimo: 20,
      });
      assert(sube.aplicadas === 1, "se aplicó", sube.aplicadas);
      const final = await db.query<{ precio_venta: string }>(
        `SELECT precio_venta FROM inv_presentaciones WHERE id = $1`,
        [pres]
      );
      assert(
        Number(final.rows[0].precio_venta) === 2200,
        "y el precio quedó en 2 200",
        final.rows[0].precio_venta
      );

      // =============================================================
      console.log("\n=== 6. Un producto SIN costo no se bloquea, se declara ===");
      const sinCosto = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_productos
             (tenant_id, codigo, nombre, unidad_base, activo, linea_negocio)
           VALUES ($1, 'PROBE-SIN-COSTO', 'Producto sin costo', 'unidad', true, 'farmacia')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const presSin = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, unidad_medida, factor,
              precio_venta, activo, para_venta)
           VALUES ($1, $2, 'PROBE-P2', 'Unidad', 'Unid', 1, 500, true, true) RETURNING id`,
          [tenantId, sinCosto]
        )
      ).rows[0].id;
      const mezcla = await vistaPreviaMasiva(db, tenantId, {
        ...base,
        porcentaje: -60,
        margenMinimo: 20,
      });
      const filaSin = mezcla.filas.find((f) => f.presentacionId === presSin);
      assert(
        filaSin !== undefined && !filaSin.bloqueada && filaSin.margen === null,
        "NO SE BLOQUEA Y NO SE INVENTA UN MARGEN: no se puede afirmar que deje pérdida",
        { bloqueada: filaSin?.bloqueada, margen: filaSin?.margen }
      );
      assert(
        mezcla.sinCosto === 1,
        "y se cuenta aparte, para que la pantalla pueda decir cuántos no se comprobaron",
        mezcla.sinCosto
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLAS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
