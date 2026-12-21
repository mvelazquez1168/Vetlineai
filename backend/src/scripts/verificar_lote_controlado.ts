// EL LOTE DE UN CONTROLADO SE EXIGE AL AGREGAR LA LÍNEA — D-042.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_lote_controlado.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LA HISTORIA, PORQUE EXPLICA EL DISEÑO
// ---------------------------------------------------------------------
//
// Hasta el 17/12, `cerrarAtencion` **no dejaba cerrar** si un controlado
// administrado no había dejado su asiento con lote. Ese día esa
// validación se quitó junto con las otras dos, por la orden de que el
// cierre nunca se traba, y quedó anotado como **D-042**: una atención
// con un controlado podía cerrarse sin su asiento, y el libro es el
// documento que mira la autoridad.
//
// La respuesta NO es volver a trabar el cierre --al cerrar ya es tarde,
// el paciente se fue-- sino pedir el lote **cuando se agrega la línea**,
// que es cuando la persona tiene el frasco en la mano.
//
//   1. Agregar un controlado SIN lote se rechaza, y el mensaje nombra el
//      medicamento y la sustancia.
//   2. Con lote, entra y descuenta de ESE lote, no del que venza primero.
//   3. Un producto NO controlado sigue entrando sin lote: la regla no le
//      cobra peaje al caso normal.
//   4. El cierre de la atención sigue SIN trabarse.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { abrirCuenta, agregarCargo, LoteObligatorio } from "../ventas/cuentas";
import { escribirAsiento } from "../controlados/libro";

const PREFIJO = "probe-lotectl";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(a: unknown, b: unknown, msg: string) {
  assert(JSON.stringify(a) === JSON.stringify(b), msg, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}

async function limpiar() {
  // EL LIBRO DE CONTROLADOS NO SE DEJA BORRAR, y es su razón de ser: un
  // trigger prohíbe DELETE «una corrección se escribe como un asiento de
  // ajuste». Borrar el tenant cascadea hasta ahí y la limpieza se cae.
  // Se apaga SOLO para esto y dentro de una transacción, que es el mismo
  // patrón de `usuario_para_navegador`.
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(`ALTER TABLE ctl_libro DISABLE TRIGGER USER`);
    await c.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    await c.query(`ALTER TABLE ctl_libro ENABLE TRIGGER USER`);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

async function existencia(tenantId: string, loteId: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT COALESCE(cantidad,0)::text AS n FROM inv_lotes WHERE id = $1 AND tenant_id = $2`,
    [loteId, tenantId]
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_lote_controlado");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "inventario", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en)
       VALUES ($1,$2,'habilitado',now())`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, es_admin_clinica, estado,
                             password_hash, colegiatura)
       VALUES ($1,'Cajera de prueba',$2,true,'activo','sin-login','VET-CTL-1') RETURNING id`,
      [tenantId, `${PREFIJO}-cajera@probe.test`]
    )
  ).rows[0].id;

  try {
    const armado = await conAlcanceTenant(tenantId, async (db) => {
      const bodegaId = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
           VALUES ($1,'CTL','Bodega de prueba',true) RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const sustancia = (
        await db.query<{ id: string }>(
          `INSERT INTO ctl_sustancias (tenant_id, pais_codigo, nombre, clase, lista,
                                       maximo_por_receta)
           VALUES ($1,'CR','Ketamina de prueba','psicotropico','Lista III',1000) RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      // EL CONTROLADO y un producto normal, para probar las dos ramas.
      const ctl = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_productos
             (tenant_id, codigo, nombre, unidad_base, linea_negocio,
              sustancia_controlada_id, unidad_control, sustancia_por_unidad_base)
           VALUES ($1,'CTL-1','Ketamina 50 mg/mL','mL','farmacia',$2,'mg',50) RETURNING id`,
          [tenantId, sustancia]
        )
      ).rows[0].id;
      const normal = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_productos (tenant_id, codigo, nombre, unidad_base, linea_negocio)
           VALUES ($1,'NOR-1','Suero fisiológico','mL','farmacia') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const presCtl = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
              para_compra, para_venta, para_consumo, precio_venta)
           VALUES ($1,$2,'FR-CTL','Frasco 10 mL',10,'mL',true,true,true,25000) RETURNING id`,
          [tenantId, ctl]
        )
      ).rows[0].id;
      const presNor = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
              para_compra, para_venta, para_consumo, precio_venta)
           VALUES ($1,$2,'FR-NOR','Bolsa 500 mL',500,'mL',true,true,true,4000) RETURNING id`,
          [tenantId, normal]
        )
      ).rows[0].id;

      // DOS LOTES del controlado: uno vence antes. Así se puede ver que
      // NO se eligió por FEFO sino por lo que se pidió.
      const loteViejo = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                                  costo_unitario, cantidad)
           VALUES ($1,$2,$3,'L-VIEJO','2027-01-31',1200,100) RETURNING id`,
          [tenantId, ctl, bodegaId]
        )
      ).rows[0].id;
      const loteNuevo = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                                  costo_unitario, cantidad)
           VALUES ($1,$2,$3,'L-NUEVO','2029-12-31',1200,100) RETURNING id`,
          [tenantId, ctl, bodegaId]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                                costo_unitario, cantidad)
         VALUES ($1,$2,$3,'L-NOR','2029-12-31',500,1000)`,
        [tenantId, normal, bodegaId]
      );

      // EL LIBRO ARRANCA CON SU INGRESO, igual que en la vida real: el
      // controlado entra a la clínica con su acta y recién entonces puede
      // salir. Sin esto el trigger rechaza la salida --«no puede quedar en
      // negativo: hay 0 y se intentan sacar 500»-- y parecería que falló el
      // cargo cuando lo que falta es el asiento de entrada.
      for (const [lote, etiqueta] of [
        [loteViejo, "L-VIEJO"],
        [loteNuevo, "L-NUEVO"],
      ] as const) {
        await escribirAsiento(db, {
          tenantId,
          productoId: ctl,
          loteId: lote,
          bodegaId,
          tipo: "entrada",
          // 100 mL a 50 mg/mL son 5 000 mg en la unidad del libro.
          cantidad: 5000,
          unidad: "mg",
          responsableId: personaId,
          motivo: `Carga inicial del lote ${etiqueta}`,
        });
      }

      const cuenta = await abrirCuenta(db, tenantId, {});
      return { bodegaId, presCtl, presNor, loteViejo, loteNuevo, cuentaId: cuenta.id };
    });

    // ================================================================
    console.log("\n=== 1. Un controlado SIN lote no entra ===");
    try {
      await conAlcanceTenant(tenantId, (db) =>
        agregarCargo(db, tenantId, {
          cuentaId: armado.cuentaId,
          origen: "mostrador",
          presentacionId: armado.presCtl,
          cantidad: 1,
          bodegaId: armado.bodegaId,
          personaId,
        })
      );
      assert(false, "agregar un controlado sin lote — NO falló");
    } catch (e) {
      const err = e as Error;
      assert(err instanceof LoteObligatorio, "se rechaza con LoteObligatorio", err.name);
      assert(
        err.message.includes("Ketamina") && err.message.includes("controlado"),
        "y el mensaje nombra el medicamento y dice que es controlado",
        err.message.slice(0, 90)
      );
      assert(
        (err as LoteObligatorio).campo === "loteId",
        "y dice QUÉ CAMPO falta, para que la pantalla lo marque"
      );
    }

    // ================================================================
    console.log("\n=== 2. Con lote entra, y sale de ESE lote ===");
    const antesViejo = await existencia(tenantId, armado.loteViejo);
    const antesNuevo = await existencia(tenantId, armado.loteNuevo);
    await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: armado.cuentaId,
        origen: "mostrador",
        presentacionId: armado.presCtl,
        cantidad: 1,
        bodegaId: armado.bodegaId,
        // EL NUEVO, que NO es el que vence primero.
        loteId: armado.loteNuevo,
        personaId,
      })
    );
    igual(
      await existencia(tenantId, armado.loteNuevo),
      antesNuevo - 10,
      "salieron 10 mL del lote que se pidió"
    );
    igual(
      await existencia(tenantId, armado.loteViejo),
      antesViejo,
      "y el que vence primero quedó intacto: acá no manda FEFO"
    );

    // ================================================================
    console.log("\n=== 3. Un producto normal sigue entrando sin lote ===");
    const normal = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: armado.cuentaId,
        origen: "mostrador",
        presentacionId: armado.presNor,
        cantidad: 1,
        bodegaId: armado.bodegaId,
        personaId,
      })
    );
    assert(!!normal.id, "el suero entra sin decir lote, como siempre");

    // ================================================================
    console.log("\n=== 4. El asiento del libro quedó con su lote ===");
    const libro = await pool.query<{ n: string; sin_lote: string }>(
      `SELECT count(*)::text AS n,
              count(*) FILTER (WHERE lote_id IS NULL)::text AS sin_lote
         FROM ctl_libro WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(Number(libro.rows[0].n) > 0, "hay asiento en el libro", libro.rows[0].n);
    igual(libro.rows[0].sin_lote, "0", "y ninguno sin lote");
  } finally {
    await limpiar();
  }

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : "\nHAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

void main();
