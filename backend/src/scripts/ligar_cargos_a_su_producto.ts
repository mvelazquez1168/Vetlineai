// ---------------------------------------------------------------------
// LIGAR LOS CARGOS IMPORTADOS A SU PRODUCTO DEL CATÁLOGO
//
//   node dist/scripts/ligar_cargos_a_su_producto.js --tenant <id|nombre>
//   node dist/scripts/ligar_cargos_a_su_producto.js --tenant <id|nombre> --aplicar
//
// Sin `--aplicar` no escribe nada: cuenta cuántos cargos ligaría, cuánto
// costo aparecería, y muestra veinte ejemplos de los que NO casan.
// ---------------------------------------------------------------------
//
// POR QUÉ
//
// Reportado por Miguel el 10 de diciembre: Finanzas → Resultados, del 1
// al 10 de diciembre, mostraba ingresos ₡2 563 243, **costo directo ₡0
// y margen 100 %**, con el aviso «50 cargos del período no tienen costo
// cargado». Los costos de 883 productos se habían cargado el 8.
//
// Medido en producción antes de escribir esto:
//
//     cargos del 1 al 10 de diciembre ........... 126
//     con servicio ligado ........................ 50
//     con PRESENTACIÓN ligada ..................... 0   ← la causa
//     sin ligar a nada ........................... 76
//     productos del catálogo con costo ..... 883 de 1 409
//
// `COSTO_DIRECTO` (`finanzas/costos.ts`) llega al costo de referencia
// por `vta_cargos.presentacion_id → inv_presentaciones → inv_productos`.
// La importación diaria ligaba el servicio y **nunca el producto**, así
// que ese camino estaba cortado para todas las líneas de producto. El
// costo estaba cargado; lo que faltaba era el camino.
//
// Eso ya se corrigió para las importaciones nuevas. Este guion es para
// las que ya están guardadas.
//
// ---------------------------------------------------------------------
// LO QUE NO HACE
// ---------------------------------------------------------------------
//
//   · **no inventa ligaduras**: usa `presentacionDeLaLinea`, que casa
//     por el código que la descripción trae adelante («1854 Shampoo
//     Neutraderm 350 ml» → «1854») y, si no, por el nombre normalizado.
//     Lo que no casa queda sin ligar y sigue contándose como «sin costo
//     cargado», que es lo honesto;
//   · **no toca el precio, ni la cantidad, ni el descuento, ni la
//     cuenta**. Escribe UNA columna: `presentacion_id`, y solo donde
//     está vacía;
//   · **no toca cargos de servicio**: un servicio con presentación
//     sumaría su costo dos veces, por la receta y por el producto;
//   · **no toca el catálogo**. Los precios que la clínica cargue a mano
//     mandan y este guion no los lee siquiera.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { indiceDePresentaciones, presentacionDeLaLinea } from "../migracion/catalogoProductos";

function argumento(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const quien = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");
  if (!quien) {
    console.error("Falta --tenant <id o nombre>");
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE id::text = $1 OR nombre = $1 OR slug = $1`,
    [quien]
  );
  if (t.rows.length === 0) {
    console.error(`No encontré la clínica «${quien}».`);
    process.exit(1);
  }
  const { id: tenantId, nombre } = t.rows[0];
  console.log(`Clínica: ${nombre}`);
  console.log(aplicar ? "Modo: APLICAR\n" : "Modo: ENSAYO (no escribe nada)\n");

  await conAlcanceTenant(tenantId, async (db) => {
    const indice = await indiceDePresentaciones(db);
    console.log(`Índice del catálogo: ${indice.size} claves.`);

    const candidatos = await db.query<{
      id: string;
      descripcion: string;
      cantidad: string;
    }>(
      `SELECT c.id, c.descripcion, c.cantidad::text
         FROM vta_cargos c
        WHERE c.tenant_id = $1
          AND c.presentacion_id IS NULL
          -- Un servicio no se liga a un producto: su costo sale de la
          -- receta, y ligarlo lo contaría dos veces.
          AND c.servicio_id IS NULL
          AND c.anulado_en IS NULL`,
      [tenantId]
    );
    console.log(`Cargos sin presentación y sin servicio: ${candidatos.rows.length}`);

    const ligar: Array<{ id: string; presentacionId: string }> = [];
    const sinCasar: string[] = [];
    for (const c of candidatos.rows) {
      const p = presentacionDeLaLinea(indice, c.descripcion);
      if (p) ligar.push({ id: c.id, presentacionId: p });
      else sinCasar.push(c.descripcion);
    }
    console.log(`  casan con el catálogo .... ${ligar.length}`);
    console.log(`  no casan ................. ${sinCasar.length}`);

    if (sinCasar.length > 0) {
      console.log("\nVeinte de los que NO casan (quedan como están):");
      for (const d of [...new Set(sinCasar)].slice(0, 20)) console.log(`  · ${d}`);
    }

    if (ligar.length === 0) {
      console.log("\nNada que ligar.");
      return;
    }

    // CUÁNTO COSTO APARECERÍA, antes de escribir. Es el número que
    // Miguel va a ver cambiar en Finanzas, así que se dice primero.
    const costo = await db.query<{ costo: string; cargos: number }>(
      `SELECT COALESCE(sum(pr.costo_referencia * c.cantidad), 0)::numeric(14,2)::text AS costo,
              count(*)::int AS cargos
         FROM vta_cargos c
         JOIN unnest($2::uuid[], $3::uuid[]) AS l(cargo_id, presentacion_id)
           ON l.cargo_id = c.id
         JOIN inv_presentaciones p ON p.id = l.presentacion_id
         JOIN inv_productos pr ON pr.id = p.producto_id
        WHERE c.tenant_id = $1 AND pr.costo_referencia IS NOT NULL`,
      [tenantId, ligar.map((l) => l.id), ligar.map((l) => l.presentacionId)]
    );
    console.log(
      `\nDe los que casan, ${costo.rows[0].cargos} llegan a un producto CON costo,` +
        ` y sumarían ₡${Number(costo.rows[0].costo).toLocaleString("es-CR")} de costo directo.`
    );

    if (!aplicar) {
      console.log("\nEnsayo: no se escribió nada. Con --aplicar se liga.");
      return;
    }

    const r = await db.query(
      `UPDATE vta_cargos c
          SET presentacion_id = l.presentacion_id
         FROM unnest($2::uuid[], $3::uuid[]) AS l(cargo_id, presentacion_id)
        WHERE c.id = l.cargo_id
          AND c.tenant_id = $1
          -- OTRA VEZ LAS CONDICIONES, acá adentro: entre el ensayo y el
          -- UPDATE pudo entrar una importación. Un guion que confía en
          -- la lista que armó hace un minuto pisa lo que llegó después.
          AND c.presentacion_id IS NULL
          AND c.servicio_id IS NULL
          AND c.anulado_en IS NULL`,
      [tenantId, ligar.map((l) => l.id), ligar.map((l) => l.presentacionId)]
    );
    console.log(`\nLigados: ${r.rowCount ?? 0} cargos.`);
  });

  await pool.end();
}

void main().catch((e) => {
  console.error("ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
