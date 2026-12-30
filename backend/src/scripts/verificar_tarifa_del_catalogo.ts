// LA TARIFA DE IVA SALE DEL CATÁLOGO, Y DE NINGÚN OTRO LADO
// 27 de diciembre de 2026
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_tarifa_del_catalogo.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// En Medicavet Pruebas, «GROOMING COMPLETO» —estética, 13 %, ₡13 700
// con IVA— se cobraba así:
//
//     neto      ₡12 123,89   (= 13 700 / 1,13)
//     impuesto     ₡484,96   (= 4 % del neto)
//     total     ₡12 608,85
//
// El neto derivado al 13 % y el impuesto al 4 %: **dos tarifas en la
// misma línea**. El 13 % estaba fosilizado en el precio del catálogo
// —así lo guardó la migración, sin IVA— y el 4 % en
// `codigo_tarifa_iva` de esa misma fila. Dos números que se
// contradicen, viviendo juntos, y nada los comparaba.
//
// La caja no tenía la culpa: lee la tarifa del cargo, que se congela
// del catálogo al agregar la línea. Lo que faltaba era que alguien
// exigiera que **el impuesto que se cobra sea el de la tarifa con la
// que se armó el precio**.
//
// ---------------------------------------------------------------------
// LO QUE EXIGE
// ---------------------------------------------------------------------
//
//   1. la línea de la caja lleva **la tarifa del catálogo**, no otra;
//   2. para cada línea, **neto × (1 + tarifa) = total**, con la tarifa
//      del catálogo y ninguna otra — la propiedad que el defecto rompía;
//   3. un ítem **sin tarifa** se cobra a la general, nunca a cero ni a
//      un régimen especial (ver `TARIFA_IVA_POR_OMISION`);
//   4. el **desglose por tarifa** suma exactamente el impuesto del
//      total: el tiquete no puede contradecirse solo;
//   5. el **tiquete** trae ese desglose con la tarifa del catálogo;
//   6. el **comprobante v4.4** declara esa misma tarifa y cuadra;
//   7. el **cierre de caja** y la **exportación contable** cobran lo
//      mismo que la cuenta dijo;
//   8. la **devolución del IVA por tarjeta NO toca al 13 %**: grooming
//      con tarjeta se cobra completo, y el servicio de salud al 4 % sí
//      devuelve. Es el escenario que Miguel pidió probar;
//   9. la línea ya cargada **no cambia** si después se corrige el
//      catálogo —el precio de una venta es un hecho—, pero la
//      siguiente sí sale con la tarifa nueva.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  TARIFA_IVA_POR_OMISION,
  abrirCuenta,
  agregarCargo,
  desgloseDeIva,
  lineasParaFacturar,
  totalDeCuenta,
} from "../ventas/cuentas";
import { abrirSesion, esperadoDeSesion } from "../ventas/caja";
import { cobrar, datosDeTiquete } from "../ventas/cobros";
import { devolucionDeLaCuenta } from "../ventas/devolucionIva";
import { tablaContable } from "../finanzas/exportacionContable";

const PREFIJO = "probe-tarifa-catalogo";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(obtenido: unknown, esperado: unknown, msg: string) {
  const mismo = JSON.stringify(obtenido) === JSON.stringify(esperado);
  assert(mismo, msg, mismo ? `= ${JSON.stringify(obtenido)}` : { obtenido, esperado });
}

async function limpiar(): Promise<void> {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Redondeo a céntimos, el mismo que usa `totalDeCuenta`. */
const cent = (n: number): number => Math.round(n * 100) / 100;

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_tarifa_del_catalogo");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["inventario", "ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  const persona = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico,
                             password_hash)
       VALUES ($1,'Quien cobra',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    )
  ).rows[0].id;

  await conAlcanceTenant(tenantId, async (db) => {
    // ------------------------------------------------------------------
    // EL CATÁLOGO. El grooming es el caso real: precio SIN IVA derivado
    // al 13 % (13 700 / 1,13), y su tarifa tiene que ser la general.
    // ------------------------------------------------------------------
    const PRECIO_GROOMING = 12123.89;
    const servicio = async (
      codigo: string,
      nombre: string,
      precio: number,
      tarifa: string | null
    ): Promise<string> =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio,
                                      codigo_tarifa_iva, precio, activo)
           VALUES ($1,$2,$3,'grooming',$4,$5,true) RETURNING id`,
          [tenantId, codigo, nombre, tarifa, precio]
        )
      ).rows[0].id;

    const grooming = await servicio("GROOM", "GROOMING COMPLETO", PRECIO_GROOMING, "08");
    const consulta = await servicio("CONS", "Consulta veterinaria", 50000, "04");
    const sinTarifa = await servicio("STAR", "Servicio sin tarifa", 10000, null);
    const exento = await servicio("EXEN", "Servicio exento", 20000, "10");

    const bodegaId = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
         VALUES ($1,'BOD1','Bodega',true,true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const cajaId = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, activo)
         VALUES ($1,'Caja',$2,true) RETURNING id`,
        [tenantId, bodegaId]
      )
    ).rows[0].id;
    const sesion = await abrirSesion(db, tenantId, { cajaId, personaId: persona, fondoCrc: 0 });

    // ==================================================================
    console.log("\n=== 1. El caso de Medicavet: el grooming al 13 %, no al 4 %");
    // ==================================================================
    const c1 = await abrirCuenta(db, tenantId, {});
    await agregarCargo(db, tenantId, {
      cuentaId: c1.id,
      origen: "manual",
      servicioId: grooming,
      cantidad: 1,
      personaId: persona,
    });

    const cargo1 = (
      await db.query<{ precio_unitario: string; codigo_tarifa_iva: string | null }>(
        `SELECT precio_unitario::text, codigo_tarifa_iva FROM vta_cargos WHERE cuenta_id = $1`,
        [c1.id]
      )
    ).rows[0];
    igual(
      cargo1.codigo_tarifa_iva,
      "08",
      "la línea lleva LA TARIFA DEL CATÁLOGO, no una inventada"
    );
    igual(Number(cargo1.precio_unitario), PRECIO_GROOMING, "y el precio del catálogo");

    const t1 = await totalDeCuenta(db, c1.id);
    igual(t1.neto, PRECIO_GROOMING, "neto");
    igual(t1.impuesto, 1576.11, "impuesto al 13 %, que es lo que dice el catálogo");
    igual(t1.total, 13700.0, "total ₡13 700,00 — el precio real del servicio");
    assert(
      t1.impuesto !== 484.96,
      "y NO ₡484,96, que es lo que daba con la tarifa equivocada",
      t1.impuesto
    );

    // ==================================================================
    console.log("\n=== 2. neto × (1 + tarifa) = total, para CADA tarifa del catálogo");
    // ==================================================================
    // La propiedad, no el número: se arma una cuenta por tarifa y se
    // comprueba la identidad contra la tarifa que el catálogo declara.
    for (const [servicioId, nombre] of [
      [grooming, "08 · 13 %"],
      [consulta, "04 · 4 %"],
      [exento, "10 · exenta"],
    ] as Array<[string, string]>) {
      const cx = await abrirCuenta(db, tenantId, {});
      await agregarCargo(db, tenantId, {
        cuentaId: cx.id,
        origen: "manual",
        servicioId,
        cantidad: 3,
        personaId: persona,
      });
      const tx = await totalDeCuenta(db, cx.id);
      const tarifa = (
        await db.query<{ tarifa: string }>(
          `SELECT t.tarifa::text
             FROM vta_cargos c
             JOIN fact_cat_tarifa_iva t ON t.codigo = c.codigo_tarifa_iva
            WHERE c.cuenta_id = $1`,
          [cx.id]
        )
      ).rows[0].tarifa;
      igual(
        tx.total,
        cent(tx.neto * (1 + Number(tarifa) / 100)),
        `${nombre}: neto × (1 + tarifa) = total`
      );
    }

    // ==================================================================
    console.log("\n=== 3. Sin tarifa en el catálogo: la general, nunca cero ni un régimen especial");
    // ==================================================================
    const c3 = await abrirCuenta(db, tenantId, {});
    await agregarCargo(db, tenantId, {
      cuentaId: c3.id,
      origen: "manual",
      servicioId: sinTarifa,
      cantidad: 1,
      personaId: persona,
    });
    const t3 = await totalDeCuenta(db, c3.id);
    igual(TARIFA_IVA_POR_OMISION, "08", "el piso documentado es la GENERAL");
    igual(t3.impuesto, 1300.0, "una línea sin tarifa paga el 13 %, no 0 y no 4 %");

    // ==================================================================
    console.log("\n=== 4. El desglose por tarifa suma el impuesto del total");
    // ==================================================================
    const c4 = await abrirCuenta(db, tenantId, {});
    for (const s of [grooming, consulta, exento]) {
      await agregarCargo(db, tenantId, {
        cuentaId: c4.id,
        origen: "manual",
        servicioId: s,
        cantidad: 1,
        personaId: persona,
      });
    }
    const t4 = await totalDeCuenta(db, c4.id);
    const d4 = await desgloseDeIva(db, c4.id);
    igual(
      cent(d4.reduce((a, l) => a + l.impuesto, 0)),
      t4.impuesto,
      "el desglose y el total no se contradicen"
    );
    igual(
      cent(d4.reduce((a, l) => a + l.base, 0)),
      cent(t4.neto),
      "y las bases suman el neto"
    );
    igual(
      d4.map((l) => l.codigo).sort(),
      ["04", "08", "10"],
      "con una fila por tarifa del catálogo, sin mezclarlas"
    );
    for (const l of d4) {
      igual(
        l.impuesto,
        cent((l.base * l.tarifa) / 100),
        `la fila ${l.codigo} (${l.tarifa} %) cuadra consigo misma`
      );
    }

    // ==================================================================
    console.log("\n=== 5. El grooming con TARJETA se cobra completo: al 13 % no hay devolución");
    // ==================================================================
    const dev1 = await devolucionDeLaCuenta(db, tenantId, c1.id, [
      { medio: "02", montoCrc: 13700 },
    ]);
    igual(dev1.impuestoDeSaludCrc, 0, "el grooming no tiene impuesto al 4 %");
    igual(dev1.totalCrc, 0, "así que no se devuelve nada, aunque se pague con tarjeta");

    const cobro1 = await cobrar(db, tenantId, {
      cuentaId: c1.id,
      sesionId: sesion.id,
      personaId: persona,
      // El número de autorización lo exige el cobro con tarjeta: es lo
      // que concilia contra el cierre del datáfono.
      medios: [{ medio: "02", moneda: "CRC", monto: 13700, referencia: "123456" }],
    });
    const saldo1 = await totalDeCuenta(db, c1.id);
    igual(saldo1.cobrado, 13700.0, "se cobran ₡13 700,00 con tarjeta");
    igual(saldo1.ivaDevuelto, 0, "sin IVA devuelto");
    igual(saldo1.saldo, 0, "y la cuenta queda saldada");

    // El mismo grooming en EFECTIVO da exactamente lo mismo.
    const c5 = await abrirCuenta(db, tenantId, {});
    await agregarCargo(db, tenantId, {
      cuentaId: c5.id,
      origen: "manual",
      servicioId: grooming,
      cantidad: 1,
      personaId: persona,
    });
    const t5 = await totalDeCuenta(db, c5.id);
    igual(t5.total, 13700.0, "y en efectivo el total es el MISMO: ₡13 700,00");

    // ==================================================================
    console.log("\n=== 6. El servicio de salud al 4 % sí devuelve, y eso no cambió");
    // ==================================================================
    const c6 = await abrirCuenta(db, tenantId, {});
    await agregarCargo(db, tenantId, {
      cuentaId: c6.id,
      origen: "manual",
      servicioId: consulta,
      cantidad: 1,
      personaId: persona,
    });
    const t6 = await totalDeCuenta(db, c6.id);
    igual(t6.impuesto, 2000.0, "la consulta documenta su 4 %");
    const dev6 = await devolucionDeLaCuenta(db, tenantId, c6.id, [
      { medio: "02", montoCrc: 52000 },
    ]);
    igual(dev6.totalCrc, 2000.0, "y con tarjeta se le devuelve entero");

    // ==================================================================
    console.log("\n=== 7. El tiquete lleva el desglose del catálogo");
    // ==================================================================
    const tiq = await datosDeTiquete(db, cobro1.cobroId);
    assert(
      tiq.desgloseIva.length > 0,
      "el tiquete trae el IVA abierto por tarifa",
      tiq.desgloseIva
    );
    igual(
      tiq.desgloseIva.map((i) => i.codigo),
      ["08"],
      "y la tarifa que imprime es la del catálogo"
    );
    igual(
      tiq.desgloseIva.map((i) => i.impuesto),
      [1576.11],
      "con el impuesto del 13 %, no el del 4 %"
    );

    // ==================================================================
    console.log("\n=== 8. El comprobante v4.4 declara la misma tarifa");
    // ==================================================================
    const lineas = await lineasParaFacturar(db, c1.id);
    igual(
      lineas.map((l) => l.impuestos.map((i) => i.codigoTarifaIva)).flat(),
      ["08"],
      "la línea del comprobante lleva la tarifa del catálogo"
    );
    igual(Number(lineas[0].precioUnitario), PRECIO_GROOMING, "con el mismo precio unitario");

    // ==================================================================
    console.log("\n=== 9. El cierre de caja cobra lo mismo que dijo la cuenta");
    // ==================================================================
    const esperado = await esperadoDeSesion(db, sesion.id);
    const tarjeta = esperado.find((l) => l.medio === "tarjeta" && l.moneda === "CRC");
    igual(
      Number(tarjeta?.esperado ?? 0),
      13700.0,
      "el turno espera los ₡13 700,00 del grooming"
    );

    // ==================================================================
    console.log("\n=== 10. La exportación contable, con el mismo número");
    // ==================================================================
    const hoy = (
      await db.query<{ d: string }>(`SELECT (now() AT TIME ZONE 'America/Costa_Rica')::date::text AS d`)
    ).rows[0].d;
    const tabla = await tablaContable(db, tenantId, "cobros", hoy, hoy);
    const suma = tabla.filas.reduce(
      (a, f) => a + Number((f as Record<string, unknown>).monto_crc ?? 0),
      0
    );
    igual(cent(suma), 13700.0, "el cuaderno de cobros suma lo mismo");

    // ==================================================================
    console.log("\n=== 11. Corregir el catálogo NO reescribe una venta ya hecha");
    // ==================================================================
    await db.query(`UPDATE inv_servicios SET codigo_tarifa_iva = '04' WHERE id = $1`, [grooming]);
    const t1b = await totalDeCuenta(db, c1.id);
    igual(t1b.impuesto, 1576.11, "la línea ya cobrada sigue al 13 %: una venta es un hecho");

    const c11 = await abrirCuenta(db, tenantId, {});
    await agregarCargo(db, tenantId, {
      cuentaId: c11.id,
      origen: "manual",
      servicioId: grooming,
      cantidad: 1,
      personaId: persona,
    });
    const t11 = await totalDeCuenta(db, c11.id);
    igual(t11.impuesto, 484.96, "y la línea NUEVA sale con la tarifa nueva del catálogo");

    // ==================================================================
    console.log("\n=== 12. El catálogo contra el CABYS: la incoherencia se puede ver");
    // ==================================================================
    // No es una regla que frene: hay exoneraciones legítimas. Es la
    // consulta que encuentra los casos como el grooming, para que
    // alguien los mire.
    await db.query(
      `INSERT INTO fact_cat_cabys (codigo, descripcion, codigo_tarifa_iva_sugerido, activo)
       VALUES ('9700000000000','Servicio de estética animal','08',true)
       ON CONFLICT (codigo) DO NOTHING`
    );
    await db.query(
      `UPDATE inv_servicios SET codigo_cabys = '9700000000000' WHERE id = $1`,
      [grooming]
    );
    const discrepan = await db.query<{ nombre: string; tiene: string; segun_cabys: string }>(
      `SELECT s.nombre, s.codigo_tarifa_iva AS tiene, cb.codigo_tarifa_iva_sugerido AS segun_cabys
         FROM inv_servicios s
         JOIN fact_cat_cabys cb ON cb.codigo = s.codigo_cabys
        WHERE s.tenant_id = $1 AND s.activo
          AND s.codigo_tarifa_iva IS DISTINCT FROM cb.codigo_tarifa_iva_sugerido`,
      [tenantId]
    );
    igual(
      discrepan.rows.map((f) => [f.nombre, f.tiene, f.segun_cabys]),
      [["GROOMING COMPLETO", "04", "08"]],
      "el grooming al 4 % con un CABYS que dice 13 % aparece en la lista"
    );
  });

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  if (!ok) process.exit(1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
