// LO COBRADO ES NETO DEL VUELTO — Caja del día, 19 de diciembre de 2026.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_cobrado_neto.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// EL CASO, CON LOS NÚMEROS DE MIGUEL
// ---------------------------------------------------------------------
//
// Clínica Demo: dos cobros de **₡1 356** en efectivo, cada uno pagado con
// un billete de **₡2 000**, vuelto **₡644**. Las tarjetas «Cobrado en
// esta sesión», «Cobrado hoy» y «Efectivo» decían **₡4 000** --lo
// entregado-- en vez de **₡2 712** --lo cobrado--, mientras «Lo que
// debería haber» decía ₡52 712 y estaba bien.
//
// Esa es la prueba: los cuatro números tienen que salir de la misma
// definición. No se arma con INSERT a mano --eso probaría la vista y no
// el camino-- sino con `cobrar()`, que es por donde entra una venta de
// verdad.
//
// ---------------------------------------------------------------------
// QUÉ MÁS SE COMPRUEBA
// ---------------------------------------------------------------------
//
//   · el BRUTO se conserva (`monto_crc_bruto` = ₡4 000): hay preguntas
//     legítimas que lo necesitan y la vista no lo tira;
//   · un cobro SIN vuelto no cambia de número --la regla no puede cobrar
//     peaje al caso normal--;
//   · un cobro MIXTO (tarjeta + efectivo con vuelto) le descuenta el
//     vuelto al efectivo y deja la tarjeta intacta;
//   · el reporte de ventas y la caja del día dan el MISMO total, que es
//     la razón de que la regla viva una sola vez;
//   · los documentos internos saben de qué cobro son (D-047), que es lo
//     que permite contarlos en la tarjeta.

import type { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { abrirSesion, esperadoDeSesion, diaDeLaSesion, grupoDeArqueo } from "../ventas/caja";
import { agregarCargo, desgloseDeIva, totalDeCuenta } from "../ventas/cuentas";
import { cobrar } from "../ventas/cobros";
import { reporteDeVentas } from "../ventas/reportes";
import { fechaHoyEnZona } from "../fecha";

const PREFIJO = "probe-neto";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(a: unknown, b: unknown, msg: string) {
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    msg,
    `${JSON.stringify(a)} vs ${JSON.stringify(b)}`
  );
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/**
 * Lo que la pantalla suma en «Cobrado en esta sesión», por medio.
 *
 * RECIBE LA CONEXIÓN CON ALCANCE DE TENANT, no `pool`. Mi primera
 * versión consultaba con `pool` y devolvía CERO FILAS: la RLS está
 * haciendo exactamente su trabajo --sin tenant en la sesión no se ve
 * nada-- y la aserción parecía un defecto del neteo.
 */
async function tarjetasPorMedio(
  db: PoolClient,
  sesionId: string
): Promise<Array<{ medio: string; moneda: string; monto_crc: number; bruto: number }>> {
  const r = await db.query<{
    medio: string;
    moneda: string;
    monto_crc: string;
    bruto: string;
  }>(
    // LA MISMA CONSULTA DE LA RUTA: si acá se escribiera otra, la
    // aserción probaría la vista y no lo que la pantalla muestra.
    `SELECT cm.medio, cm.moneda,
            sum(cm.monto_crc)::text AS monto_crc,
            sum(cm.monto_crc_bruto)::text AS bruto
       FROM vta_cobro_medios_neto cm
      WHERE cm.sesion_id = $1 AND cm.estado = 'aplicado'
      GROUP BY cm.medio, cm.moneda`,
    [sesionId]
  );
  return r.rows.map((f) => ({
    medio: grupoDeArqueo(f.medio),
    moneda: f.moneda,
    monto_crc: Number(f.monto_crc),
    bruto: Number(f.bruto),
  }));
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cobrado_neto");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  // FACTURACIÓN APAGADA, como la Clínica Demo: así cada venta sale con
  // documento interno y de paso se comprueba que se cuentan.
  for (const m of ["ventas", "inventario", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en)
       VALUES ($1,$2,'habilitado',now())`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      // CON COLEGIATURA: el trigger la exige en cuanto la persona queda
      // marcada como medica, y los roles por omision la marcan.
      `INSERT INTO personas (tenant_id, nombre, email, es_admin_clinica, estado,
                             password_hash, colegiatura)
       VALUES ($1,'Cajera de prueba',$2,true,'activo','sin-login-verificador','VET-NETO-1')
       RETURNING id`,
      [tenantId, `${PREFIJO}-cajera@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const bodegaId = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
           VALUES ($1,'PROBE-NETO','Bodega de prueba',true) RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const cajaId = (
        await db.query<{ id: string }>(
          `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, terminal)
           VALUES ($1,'Caja de prueba',$2,'00001') RETURNING id`,
          [tenantId, bodegaId]
        )
      ).rows[0].id;

      const FONDO = 50000;
      const sesion = await abrirSesion(db, tenantId, {
        cajaId,
        fondoCrc: FONDO,
        personaId,
      });

      /**
       * Una cuenta con un cargo al precio pedido, y su TOTAL con IVA.
       *
       * EL IVA ES DE DÓNDE SALEN LOS ₡1 356 DE MIGUEL: un cargo de ₡1 200
       * más el 13 % da ₡1 356 exactos. Mi primera versión cargaba ₡1 356 y
       * la cuenta pedía ₡1 532,28, así que el vuelto no daba ₡644 y las
       * cuatro aserciones fallaban por el fixture, no por el neteo.
       */
      const cuentaCon = async (precio: number): Promise<{ id: string; total: number }> => {
        const numero = (
          await db.query<{ n: number }>(
            `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
            [tenantId]
          )
        ).rows[0].n;
        const cuentaId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas (tenant_id, numero, estado) VALUES ($1,$2,'abierta')
             RETURNING id`,
            [tenantId, numero]
          )
        ).rows[0].id;
        await agregarCargo(db, tenantId, {
          cuentaId,
          origen: "mostrador",
          descripcion: "Consulta de prueba",
          cantidad: 1,
          precioUnitario: precio,
          lineaNegocio: "consulta",
          personaId,
        });
        return { id: cuentaId, total: (await totalDeCuenta(db, cuentaId)).total };
      };

      // ==============================================================
      console.log("\n=== 1. El caso de la Demo: ₡1 356 pagados con ₡2 000, dos veces ===");
      for (let i = 0; i < 2; i += 1) {
        const cuenta = await cuentaCon(1200);
        igual(cuenta.total, 1356, `la cuenta ${i + 1} pide ₡1 356 (₡1 200 + 13 %)`);
        const r = await cobrar(db, tenantId, {
          cuentaId: cuenta.id,
          sesionId: sesion.id,
          medios: [{ medio: "01", moneda: "CRC", monto: 2000 }],
          personaId,
        });
        igual(Number(r.vueltoCrc ?? 0), 644, `el cobro ${i + 1} devuelve ₡644 de vuelto`);
      }

      const porMedio = await tarjetasPorMedio(db, sesion.id);
      const efectivo = porMedio.find((l) => l.medio === "efectivo" && l.moneda === "CRC");
      igual(efectivo?.monto_crc, 2712, "la tarjeta «Efectivo» dice ₡2 712, no ₡4 000");
      igual(
        porMedio.reduce((a, l) => a + l.monto_crc, 0),
        2712,
        "y «Cobrado en esta sesión» --la suma de las tarjetas-- también"
      );
      igual(efectivo?.bruto, 4000, "el bruto se conserva: por la gaveta pasaron ₡4 000");

      // ==============================================================
      console.log("\n=== 2. Los cuatro números, de la misma definición ===");
      const dia = await diaDeLaSesion(db, tenantId, sesion.id);
      igual(Number(dia.cobradoHoyCrc), 2712, "«Cobrado hoy» dice ₡2 712");
      igual(dia.cobrosDeHoy, 2, "y cuenta los dos cobros");

      const esperado = await esperadoDeSesion(db, sesion.id);
      const efectivoEsperado = esperado.find((e) => e.medio === "efectivo" && e.moneda === "CRC");
      igual(
        efectivoEsperado?.esperado,
        FONDO + 2712,
        "«Lo que debería haber» sigue dando fondo + lo cobrado (₡52 712)"
      );

      const hoy = fechaHoyEnZona("America/Costa_Rica");
      const reporte = await reporteDeVentas(db, "ventas", hoy, hoy);
      const filaEfectivo = (reporte.filas as Array<{ medio: string; total: string }>).find(
        (f) => f.medio === "01"
      );
      igual(
        Number(filaEfectivo?.total),
        2712,
        "y el reporte de ventas dice el MISMO número que la caja del día"
      );

      // ==============================================================
      console.log("\n=== 3. Un cobro sin vuelto no cambia ===");
      const exacta = await cuentaCon(5000);
      await cobrar(db, tenantId, {
        cuentaId: exacta.id,
        sesionId: sesion.id,
        medios: [{ medio: "01", moneda: "CRC", monto: exacta.total }],
        personaId,
      });
      const tras = await tarjetasPorMedio(db, sesion.id);
      const efectivo2 = tras.find((l) => l.medio === "efectivo" && l.moneda === "CRC");
      igual(
        efectivo2?.monto_crc,
        2712 + exacta.total,
        "pagar justo suma su monto entero: la regla no le cobra peaje al caso normal"
      );

      // ==============================================================
      console.log("\n=== 4. Mixto: el vuelto sale del efectivo, no de la tarjeta ===");
      // La cuenta pide su total con IVA; se paga ₡6 000 con tarjeta y el
      // resto en efectivo CON ₡1 000 DE MÁS, así que el vuelto es ₡1 000.
      // La tarjeta tiene que quedar en ₡6 000 enteros: por el datáfono no
      // vuelve nada nunca.
      const mixta = await cuentaCon(10000);
      const enEfectivo = mixta.total - 6000 + 1000;
      const rMixto = await cobrar(db, tenantId, {
        cuentaId: mixta.id,
        sesionId: sesion.id,
        medios: [
          { medio: "02", moneda: "CRC", monto: 6000, referencia: "AUTH-PROBE-1" },
          { medio: "01", moneda: "CRC", monto: enEfectivo },
        ],
        personaId,
      });
      igual(Number(rMixto.vueltoCrc ?? 0), 1000, "el mixto devuelve ₡1 000");
      const trasMixto = await tarjetasPorMedio(db, sesion.id);
      igual(
        trasMixto.find((l) => l.medio === "tarjeta" && l.moneda === "CRC")?.monto_crc,
        6000,
        "la tarjeta queda en ₡6 000 enteros: por el datáfono no vuelve nada"
      );
      igual(
        trasMixto.find((l) => l.medio === "efectivo" && l.moneda === "CRC")?.monto_crc,
        Math.round((2712 + exacta.total + enEfectivo - 1000) * 100) / 100,
        "y el vuelto se lo lleva el efectivo"
      );
      igual(
        Math.round(trasMixto.reduce((a, l) => a + l.monto_crc, 0) * 100) / 100,
        Math.round((2712 + exacta.total + mixta.total) * 100) / 100,
        "el total de las tarjetas es exactamente lo cobrado"
      );

      // ==============================================================
      console.log("\n=== 4 bis. El IVA del tiquete, abierto por tarifa (20/12) ===");
      // El tiquete decía «Impuesto» en una sola línea. Ahora dice cuánto se
      // vendió a cada tarifa y cuánto IVA pagó, y lo que suma tiene que ser
      // EXACTAMENTE el total: un desglose que no cuadra con el total hace
      // que el tiquete se contradiga solo.
      const desglose = await desgloseDeIva(db, exacta.id);
      assert(desglose.length > 0, `el desglose trae ${desglose.length} tarifa(s)`);
      const sumaBase = desglose.reduce((a, d) => a + d.base, 0);
      const sumaIva = desglose.reduce((a, d) => a + d.impuesto, 0);
      igual(
        Math.round((sumaBase + sumaIva) * 100) / 100,
        exacta.total,
        "base + IVA del desglose da el total de la cuenta, al céntimo"
      );
      igual(desglose[0].tarifa, 13, "la tarifa es del 13 %");
      igual(desglose[0].base, 5000, "y la base, los ₡5 000 sin impuesto");

      console.log("\n=== 5. Los documentos internos saben de qué cobro son (D-047) ===");
      const docs = await db.query<{ n: string; sin_cobro: string }>(
        `SELECT count(*)::text AS n,
                count(*) FILTER (WHERE cobro_id IS NULL)::text AS sin_cobro
           FROM vta_documentos_internos WHERE tenant_id = $1`,
        [tenantId]
      );
      igual(docs.rows[0].n, "4", "las cuatro ventas salieron con documento interno");
      igual(docs.rows[0].sin_cobro, "0", "y las cuatro saben de qué cobro son");

      const porSesion = await db.query<{ n: string }>(
        // ES LA CONSULTA DE LA TARJETA: cuántos cobros de ESTA sesión
        // salieron con documento interno.
        `SELECT count(*)::text AS n FROM vta_documentos_internos d
           JOIN vta_cobros co ON co.id = d.cobro_id
          WHERE co.sesion_id = $1`,
        [sesion.id]
      );
      igual(porSesion.rows[0].n, "4", "y la tarjeta puede contarlos por sesión");
    });
  } finally {
    console.log("\n=== 6. Limpieza ===");
    await limpiar();
    const quedan = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM tenants WHERE nombre LIKE $1`,
      [`${PREFIJO}%`]
    );
    igual(quedan.rows[0].n, "0", "la clínica de prueba se borró");
  }

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : "\nHAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

void main();
