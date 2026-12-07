// =====================================================================
// SIEMBRA PARA VER EN PANTALLA LA FACTURA LIGADA A SU ORDEN (punto 26).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sembrar_factura_con_orden.ts --clinica "All Pets"
//
// SOLO EN DESARROLLO. Lo dice `exigirEntornoDeDesarrollo`.
//
// ---------------------------------------------------------------------
// POR QUÉ HACE FALTA
// ---------------------------------------------------------------------
//
// El selector «¿Corresponde a una orden de compra?» solo aparece cuando
// hay un comprobante recibido de un proveedor que ADEMÁS tiene una orden
// sin factura. En la base de desarrollo no existía ese par, así que la
// parte de la pantalla que más importa del punto 26 —la que impide que
// la mercadería entre dos veces— quedó sin verse. Esto lo arma.
//
// No inventa nada que el sistema no vaya a tener: una orden recibida de
// verdad, por el camino de verdad, y un comprobante con el mismo
// proveedor.
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearOrden, recibirOrden } from "../inventario/compras";
import { ordenesParaFactura } from "../facturacion/compraDesdeXml";

function valorDe(nombre: string): string | null {
  const i = process.argv.indexOf(nombre);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("sembrar_factura_con_orden");
  const patron = valorDe("--clinica") ?? "All Pets";

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%' || $1 || '%'`,
    [patron]
  );
  if (t.rows.length !== 1) {
    throw new Error(`"${patron}" coincide con ${t.rows.length} clínicas; tiene que ser una.`);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre}`);

  await conAlcanceTenant(tenantId, async (db) => {
    // EL PROVEEDOR SE EMPAREJA POR CÉDULA, no por nombre: es lo que
    // hace la pantalla, y con razón —dos proveedores pueden llamarse
    // parecido y la cédula del XML es la que Hacienda certificó—. La
    // semilla toma uno que TENGA cédula, y si ninguno la tiene se la
    // pone, porque sin eso el selector no puede aparecer nunca.
    let prov = await db.query<{ id: string; nombre: string; numero_identificacion: string }>(
      `SELECT id, nombre, numero_identificacion FROM inv_proveedores
        WHERE activo AND numero_identificacion IS NOT NULL AND numero_identificacion <> ''
        ORDER BY nombre LIMIT 1`
    );
    if (!prov.rows[0]) {
      prov = await db.query<{ id: string; nombre: string; numero_identificacion: string }>(
        `UPDATE inv_proveedores SET tipo_identificacion = '02',
                numero_identificacion = '3101' || lpad((random()*999999)::int::text, 6, '0')
          WHERE id = (SELECT id FROM inv_proveedores WHERE activo ORDER BY nombre LIMIT 1)
        RETURNING id, nombre, numero_identificacion`
      );
    }
    const bod = await db.query<{ id: string }>(
      `SELECT id FROM inv_bodegas WHERE es_default OR true ORDER BY es_default DESC LIMIT 1`
    );
    const pres = await db.query<{ producto_id: string; id: string }>(
      `SELECT pr.id, pr.producto_id
         FROM inv_presentaciones pr
         JOIN inv_productos p ON p.id = pr.producto_id
        WHERE pr.para_compra AND pr.activo AND p.activo
        ORDER BY p.nombre LIMIT 1`
    );
    if (!prov.rows[0] || !bod.rows[0] || !pres.rows[0]) {
      throw new Error("La clínica no tiene proveedor, bodega o presentación de compra.");
    }
    const persona = await db.query<{ id: string }>(`SELECT id FROM personas LIMIT 1`);

    // 1. La orden, pedida y RECIBIDA: es el caso que duplicaba.
    const orden = await crearOrden(db, tenantId, {
      proveedorId: prov.rows[0].id,
      bodegaId: bod.rows[0].id,
      lineas: [
        {
          productoId: pres.rows[0].producto_id,
          presentacionId: pres.rows[0].id,
          cantidadPedida: 3,
          costoUnitario: 4500,
        },
      ],
      estado: "aprobada",
      creadoPor: persona.rows[0]?.id,
    });
    const lineas = await db.query<{ id: string }>(
      `SELECT id FROM inv_orden_compra_lineas WHERE orden_id = $1`,
      [orden.id]
    );
    await recibirOrden(db, tenantId, orden.id, {
      lineas: [
        {
          lineaId: lineas.rows[0].id,
          cantidadRecibida: 3,
          costoUnitario: 4500,
          lote: { numero: `SEMILLA-${orden.numero}`, vencimiento: "2028-01-31" },
        },
      ],
      personaId: persona.rows[0]?.id,
    });

    // 2. El emisor de la clínica, que `fact_recibidos` exige.
    let emisor = (await db.query<{ id: string }>(`SELECT id FROM fact_emisores LIMIT 1`)).rows[0];
    if (!emisor) {
      emisor = (
        await db.query<{ id: string }>(
          `INSERT INTO fact_emisores
             (tenant_id, tipo_identificacion, numero_identificacion, nombre,
              codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
              ubicacion_distrito, ubicacion_otras_senas, correo, proveedor_sistemas)
           VALUES ($1,'02','3101999999',$2,'862002','1','01','01','De prueba',
                   'semilla@probe.test','3101999999')
           RETURNING id`,
          [tenantId, t.rows[0].nombre]
        )
      ).rows[0];
    }

    // 3. El comprobante del MISMO proveedor, sin registrar todavía.
    const clave = String(Date.now()).padStart(50, "9").slice(0, 50);
    const rec = await db.query<{ id: string }>(
      `INSERT INTO fact_recibidos
         (tenant_id, emisor_id, clave, consecutivo, emisor_identificacion, emisor_nombre,
          fecha_emision, total_comprobante, moneda, tipo_comprobante, xml_recibido)
       VALUES ($1,$2,$3,$4,$6,$5,current_date,15255,'CRC','01','<x/>')
       RETURNING id`,
      [
        tenantId,
        emisor.id,
        clave,
        String(orden.numero).padStart(8, "0"),
        prov.rows[0].nombre,
        prov.rows[0].numero_identificacion,
      ]
    );

    const candidatas = await ordenesParaFactura(db, tenantId, prov.rows[0].id);
    console.log(
      JSON.stringify(
        {
          proveedor: prov.rows[0].nombre,
          orden: orden.numero,
          comprobante: rec.rows[0].id,
          ordenesQueSeOfrecen: candidatas.map((c) => `#${c.numero} (${c.estado})`),
        },
        null,
        2
      )
    );
  });
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
