// LA CAJA QUE CRUZA LA MEDIANOCHE Y EL CIERRE SIN CONTEO — cola C, punto 27.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_caja_dia_y_conteo_27.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA
// ---------------------------------------------------------------------
//
//   1. Una sesión abierta AYER se reconoce como de otro día, y el
//      «cobrado hoy» separa los cobros de hoy de los de ayer. Ese es el
//      defecto: la pantalla rotulaba «Cobrado hoy» el total de la
//      sesión, o sea los dos días sumados.
//   2. Cerrar SIN CONTAR deja el esperado como declarado **y queda
//      escrito**: en la sesión y en cada línea del arqueo. Una
//      diferencia de cero ahí no significa que la caja cuadró.
//   3. Un conteo a ciegas YA CONFIRMADO no se puede tapar con «sin
//      conteo»: sería la puerta para contar, ver que falta plata, y
//      cerrar como si nadie hubiera contado.
//   4. El cierre normal sigue exigiendo justificación por diferencia.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { abrirSesion, cerrarSesion, diaDeLaSesion } from "../ventas/caja";

const PREFIJO = "probe-cajadia";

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
  exigirEntornoDeDesarrollo("verificar_caja_dia_y_conteo_27");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado, password_hash)
       VALUES ($1,'Caja de prueba',$2,false,true,'activo','sin-login-verificador')
       RETURNING id`,
      [tenantId, `${PREFIJO}-caja@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // UNA CAJA CUELGA DE UNA BODEGA (`bodega_id` es NOT NULL): lo
      // que se cobra sale de algún lado físico, y por eso la caja no
      // existe suelta.
      const bodegaId = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_bodegas (tenant_id, codigo, nombre)
           VALUES ($1,'PROBE-27','Bodega de prueba') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      // UNA CAJA POR ESCENARIO.
      //
      // `abrirSesion` rechaza abrir una segunda sesión en una caja que
      // ya tiene una abierta —y hace bien: dos sesiones en la misma
      // gaveta no se pueden arquear—. Los escenarios 3 y 4 dejan su
      // sesión abierta a propósito (el cierre se rechaza), así que cada
      // uno necesita su caja.
      // CADA CAJA CON SU TERMINAL. El par (sucursal, terminal) es ÚNICO
      // por clínica, y es el que va en el consecutivo de Hacienda: dos
      // cajas con el mismo terminal emitirían comprobantes con la misma
      // numeración.
      let terminal = 0;
      const nuevaCaja = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, terminal)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [tenantId, nombre, bodegaId, String(++terminal).padStart(5, "0")]
          )
        ).rows[0].id;
      const cajaId = await nuevaCaja("Caja principal");

      /** Un cobro aplicado en esta sesión, con la fecha que se le diga. */
      const cobro = async (sesionId: string, cuando: string, monto: number) => {
        const numero = (
          await db.query<{ n: number }>(
            `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
            [tenantId]
          )
        ).rows[0].n;
        const cuentaId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas (tenant_id, numero, estado, abierta_en, cerrada_en)
             VALUES ($1,$2,'cobrada',$3::timestamptz,$3::timestamptz) RETURNING id`,
            [tenantId, numero, cuando]
          )
        ).rows[0].id;
        // LA CUENTA NECESITA SU CARGO. Un trigger de la base
        // (`vta_no_sobrecobrar`) rechaza cobrar más de lo que la cuenta
        // debe, y una cuenta sin cargos debe cero: cualquier cobro es un
        // sobrecobro. Es correcto, y obliga a que la prueba arme la
        // venta completa en vez de un cobro suelto.
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
              linea_negocio, creado_en)
           VALUES ($1,$2,'manual','Consulta de prueba',1,$3,'consulta',$4::timestamptz)`,
          [tenantId, cuentaId, monto, cuando]
        );
        // EL COBRO Y SU MEDIO SON DOS TABLAS: un cobro se puede pagar
        // mitad en efectivo y mitad con tarjeta, así que la moneda y el
        // monto viven en el medio y no en el cobro.
        const cobroId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cobros
               (tenant_id, sesion_id, cuenta_id, total, estado, creado_en, cobrado_por)
             VALUES ($1,$2,$3,$4,'aplicado',$5::timestamptz,$6) RETURNING id`,
            [tenantId, sesionId, cuentaId, monto, cuando, personaId]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cobro_medios
             (tenant_id, cobro_id, medio, es_fiscal, moneda, monto, tipo_cambio, monto_crc)
           VALUES ($1,$2,'efectivo',true,'CRC',$3,1,$3)`,
          [tenantId, cobroId, monto]
        );
      };

      // ============================================================
      console.log("\n=== 1. Una sesión abierta AYER ===");
      const abierta = await abrirSesion(db, tenantId, {
        cajaId,
        fondoCrc: 10000,
        personaId,
      });
      // `abrirSesion` devuelve la sesión con su id directo: lo
      // comprobé contra su firma y no lo adiviné con un `??`.
      const sesionId = abierta.id;

      // Se la corre a ayer. En producción esto pasa solo: la caja no se
      // cierra por su cuenta.
      await db.query(
        `UPDATE vta_sesiones_caja SET abierta_en = now() - interval '1 day' WHERE id = $1`,
        [sesionId]
      );

      // ₡20 000 de ayer y ₡5 000 de hoy, en la MISMA sesión.
      const ayer = new Date(Date.now() - 86400000).toISOString();
      await cobro(sesionId, ayer, 20000);
      await cobro(sesionId, new Date().toISOString(), 5000);

      const dia = await diaDeLaSesion(db, tenantId, sesionId);
      assert(dia.esDeOtroDia, "la sesión se reconoce como de otro día", {
        abrio: dia.diaEnQueSeAbrio,
        hoy: dia.diaDeLaClinica,
      });
      assert(
        Number(dia.cobradoHoyCrc) === 5000,
        "«COBRADO HOY» SON LOS ₡5 000 DE HOY, no los ₡25 000 de la sesión",
        dia.cobradoHoyCrc
      );
      assert(dia.cobrosDeHoy === 1, "y un solo cobro de hoy", dia.cobrosDeHoy);

      // ============================================================
      console.log("\n=== 2. Cerrar SIN CONTAR queda escrito ===");
      const r = await cerrarSesion(db, tenantId, sesionId, {
        lineas: [],
        personaId,
        sinConteo: true,
        sinConteoMotivo: "No alcanzó el tiempo",
      });
      assert(r.cerrada, "la caja se cierra", r.cerrada);
      assert(
        r.lineas.every((l) => l.declarado === l.esperado && l.diferencia === 0),
        "el declarado es el esperado: no hay otro número",
        r.lineas.map((l) => ({ medio: l.medio, esp: l.esperado, dec: l.declarado }))
      );

      const s = await db.query<{ sin_conteo: boolean; motivo: string | null; estado: string }>(
        `SELECT cerrada_sin_conteo AS sin_conteo, sin_conteo_motivo AS motivo, estado
           FROM vta_sesiones_caja WHERE id = $1`,
        [sesionId]
      );
      assert(
        s.rows[0].sin_conteo === true && s.rows[0].estado === "cerrada",
        "LA SESIÓN QUEDA MARCADA como cerrada sin conteo",
        s.rows[0]
      );
      assert(
        s.rows[0].motivo === "No alcanzó el tiempo",
        "y con el motivo que escribió la persona",
        s.rows[0].motivo
      );

      const lineas = await db.query<{ sin_conteo: boolean; diferencia: string }>(
        `SELECT sin_conteo, diferencia::text FROM vta_arqueo_lineas WHERE sesion_id = $1`,
        [sesionId]
      );
      assert(
        lineas.rows.length > 0 && lineas.rows.every((l) => l.sin_conteo === true),
        "Y CADA LÍNEA DEL ARQUEO también: el reporte lee las líneas, no la sesión",
        lineas.rows
      );
      assert(
        lineas.rows.every((l) => Number(l.diferencia) === 0),
        "la diferencia es cero, y por eso hacía falta la marca: sin ella parecería que cuadró",
        lineas.rows.map((l) => l.diferencia)
      );

      // ============================================================
      console.log("\n=== 3. Un conteo confirmado no se tapa con «sin conteo» ===");
      const otra = await abrirSesion(db, tenantId, {
        cajaId: await nuevaCaja("Caja del conteo sellado"),
        fondoCrc: 10000,
        personaId,
      });
      const sesion2 = otra.id;
      await cobro(sesion2, new Date().toISOString(), 7000);
      // Se sella un conteo: la persona contó ₡17 000 antes de ver el esperado.
      await db.query(
        `INSERT INTO vta_arqueo_lineas
           (tenant_id, sesion_id, medio, moneda, esperado, declarado, declarado_en)
         VALUES ($1,$2,'efectivo','CRC',0,17000, now())`,
        [tenantId, sesion2]
      );
      await db.query(
        `UPDATE vta_sesiones_caja SET conteo_confirmado_en = now(), conteo_confirmado_por = $2
          WHERE id = $1`,
        [sesion2, personaId]
      );

      let rechazo = "";
      await db.query("SAVEPOINT intento_tapar");
      await cerrarSesion(db, tenantId, sesion2, {
        lineas: [],
        personaId,
        sinConteo: true,
      }).catch((e: Error) => {
        rechazo = e.message;
      });
      await db.query("ROLLBACK TO SAVEPOINT intento_tapar");
      assert(
        rechazo.includes("ya tiene un conteo confirmado"),
        "SE RECHAZA: contar, ver que falta plata y cerrar «sin conteo» sería la puerta de atrás",
        rechazo
      );

      // ============================================================
      console.log("\n=== 4. El cierre normal sigue exigiendo justificar ===");
      const tercera = await abrirSesion(db, tenantId, {
        cajaId: await nuevaCaja("Caja del cierre normal"),
        fondoCrc: 10000,
        personaId,
      });
      const sesion3 = tercera.id;
      await cobro(sesion3, new Date().toISOString(), 3000);

      let faltaMotivo = "";
      await db.query("SAVEPOINT intento_sin_motivo");
      await cerrarSesion(db, tenantId, sesion3, {
        // Declara ₡1 000 menos de lo esperado, sin justificación.
        lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 12000 }],
        personaId,
      }).catch((e: Error) => {
        faltaMotivo = e.message;
      });
      await db.query("ROLLBACK TO SAVEPOINT intento_sin_motivo");
      assert(
        faltaMotivo.includes("sin justificar"),
        "una diferencia sin motivo sigue frenando el cierre: «sin conteo» no aflojó eso",
        faltaMotivo
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
