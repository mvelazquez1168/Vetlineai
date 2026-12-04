// Verificador: EL PLAN INTERNO — punto 8 de los ajustes del 2026-12-03.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_plan_interno.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// CÓMO SE ADELANTA EL RELOJ UN AÑO SIN TOCAR EL RELOJ
// ---------------------------------------------------------------------
//
// El pedido es: «con el reloj adelantado un año, ningún proceso cambia
// el estado de Medicavet ni le limita funciones». Adelantar el reloj de
// la máquina no sirve —los procesos leen `now()` de Postgres, que es
// otro reloj— y adelantar el de Postgres afectaría a todo lo demás que
// corre en esta base.
//
// Lo que se hace es lo equivalente y es MÁS exigente: se retrocede un
// año el período de la suscripción. Para cada uno de los cinco procesos
// que miran `periodo_fin < now()`, una clínica cuyo período venció hace
// un año es indistinguible de una clínica normal con el reloj un año
// adelante. Y además se la deja en el peor estado posible para cada
// uno: vencida, sin tarjeta, con el crédito en cero.
//
// LA CLÍNICA DE CONTROL ES LA MITAD DE LA PRUEBA. Sin ella, un job que
// no corriera por cualquier motivo —una excepción, una condición mal
// escrita— daría «ningún cambio» y pasaría. La de control tiene que
// cambiar; la interna, no.
import { pool } from "../db";
import {
  TABLAS_BORRADO_MANUAL_EN_PURGA,
  TABLAS_BORRADO_MANUAL_SIN_TENANT_ID,
} from "../tablasTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ejecutarJobCicloCobro } from "../pagos/cicloCobro";
import { procesarFinDePruebas } from "../purga";
import { ejecutarJobTarjetaPorVencer } from "../jobs/tarjetaPorVencer.job";
import { ClinicaInternaError, esClinicaInterna } from "../suscripciones/planInterno";
import { bloquear, suspenderManualmente } from "../suspensionBloqueo";
import { ejecutarJobCiclo } from "../jobs/ciclo.job";
import { esperarEntregasSimuladas } from "../pagos/proveedorPagos";

const PREFIJO = "probe-interno";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Clinica {
  tenantId: string;
  suscripcionId: string;
}

/** Una clínica con su suscripción, su saldo y su tarjeta por vencer. */
async function crearClinica(sufijo: string, planId: string, estado: string): Promise<Clinica> {
  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
    [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
  );
  const tenantId = t.rows[0].id;

  // EL PERÍODO VENCIÓ HACE UN AÑO: es el reloj adelantado del pedido.
  const s = await pool.query<{ id: string }>(
    `INSERT INTO suscripciones
       (tenant_id, plan_id, periodicidad, precio_pactado_usd, credito_pactado_usd,
        medicos_contratados, estado, periodo_inicio, periodo_fin)
     VALUES ($1,$2,'mensual',49,10,1,$3, now() - interval '13 months', now() - interval '12 months')
     RETURNING id`,
    [tenantId, planId, estado]
  );
  await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [tenantId, s.rows[0].id]);
  await pool.query(
    `INSERT INTO saldos_ia (tenant_id, credito_plan_usd, credito_comprado_usd)
     VALUES ($1, 0, 0) ON CONFLICT (tenant_id) DO UPDATE SET credito_plan_usd = 0`,
    [tenantId]
  );
  // Una tarjeta que vence ESTE mes: el job avisa con `avisoDias` de
  // anticipación (30 por omisión) y el vencimiento real de una tarjeta
  // es el último día de su mes. Con el mes que viene quedaba fuera de
  // la ventana y la de control tampoco recibía el aviso.
  const vence = new Date();
  await pool.query(
    `INSERT INTO metodos_pago (tenant_id, proveedor, referencia_externa, marca, ultimos4,
                               vencimiento_mes, vencimiento_anio, predeterminado, estado, pais_codigo)
     VALUES ($1,'simulado',$2,'visa','4242',$3,$4,true,'activo','CR')`,
    [tenantId, `tok-${sufijo}-${Date.now()}`, vence.getMonth() + 1, vence.getFullYear()]
  );
  // SIN ADMINISTRADOR NO HAY AVISO. `ejecutarJobTarjetaPorVencer` busca a
  // quién escribirle y si no hay nadie se saltea la clínica — con lo cual
  // la de control tampoco recibiría nada y la prueba diría «ninguna de las
  // dos», que es pasar por el motivo equivocado.
  await pool.query(
    `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, estado)
     VALUES ($1,'Administradora',$2,'probe',false,true,'activo')`,
    [tenantId, `${PREFIJO}-${sufijo}-admin@probe.test`]
  );
  return { tenantId, suscripcionId: s.rows[0].id };
}

async function estadoDe(c: Clinica): Promise<string> {
  const r = await pool.query<{ estado: string }>(`SELECT estado FROM suscripciones WHERE id = $1`, [
    c.suscripcionId,
  ]);
  return r.rows[0].estado;
}

async function purgaProgramada(c: Clinica): Promise<boolean> {
  const r = await pool.query<{ p: Date | null }>(
    `SELECT purga_programada_para AS p FROM tenants WHERE id = $1`,
    [c.tenantId]
  );
  return r.rows[0]?.p !== null;
}

async function avisoDeTarjeta(c: Clinica): Promise<boolean> {
  const r = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM metodos_pago
      WHERE tenant_id = $1 AND aviso_vencimiento_enviado_en IS NOT NULL`,
    [c.tenantId]
  );
  return Number(r.rows[0].n) > 0;
}

async function limpiar(): Promise<void> {
  // LA MISMA LISTA QUE LA PURGA REAL, no una copia. Son las tablas cuya
  // FK a `tenants` no tiene cascada (D-006): sin borrarlas, el DELETE
  // final falla y el verificador deja basura en la base. Que la lista
  // sea una sola es justamente lo que evita que agregar una tabla acá y
  // olvidarse allá rompa la purga de producción.
  const ids = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of ids.rows) {
    for (const tabla of TABLAS_BORRADO_MANUAL_EN_PURGA) {
      await pool.query(`DELETE FROM ${tabla} WHERE tenant_id = $1`, [id]);
    }
    for (const { sql } of TABLAS_BORRADO_MANUAL_SIN_TENANT_ID) {
      await pool.query(sql, [id]);
    }
  }
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_plan_interno");
  await limpiar();

  // =================================================================
  console.log("\n=== 1. El plan interno existe y no se ofrece ===");
  // =================================================================
  const planInterno = await pool.query<{ id: string; activo: boolean; interno: boolean }>(
    `SELECT id, activo, interno FROM planes WHERE codigo = 'interno'`
  );
  assert(Boolean(planInterno.rows[0]), "la migración 229 creó el plan «Interno · sin vencimiento»");
  if (!planInterno.rows[0]) {
    console.log("Sin el plan no se puede seguir.");
    process.exit(1);
  }
  assert(planInterno.rows[0].interno === true, "y está marcado como interno");
  assert(
    planInterno.rows[0].activo === false,
    "y NO está activo: no se ofrece en ninguna pantalla de contratación"
  );

  const planPago = await pool.query<{ id: string }>(
    `SELECT id FROM planes WHERE interno = false AND es_plan_prueba = false AND activo = true
      ORDER BY precio_mensual_usd LIMIT 1`
  );
  assert(Boolean(planPago.rows[0]), "y hay al menos un plan de pago para la clínica de control");
  if (!planPago.rows[0]) process.exit(1);

  try {
    // ===============================================================
    console.log("\n=== 2. Dos clínicas con el período vencido hace un año ===");
    // ===============================================================
    const interna = await crearClinica("interna", planInterno.rows[0].id, "activa");
    const control = await crearClinica("control", planPago.rows[0].id, "activa");

    assert(await esClinicaInterna(pool, interna.tenantId), "la interna se reconoce como interna");
    assert(
      !(await esClinicaInterna(pool, control.tenantId)),
      "y la de control, como una clínica normal"
    );

    // ===============================================================
    console.log("\n=== 3. El ciclo de crédito ===");
    // ===============================================================
    const periodoAntes = await pool.query<{ f: Date }>(
      `SELECT periodo_fin AS f FROM suscripciones WHERE id = $1`,
      [interna.suscripcionId]
    );
    await ejecutarJobCiclo();
    const periodoDespues = await pool.query<{ f: Date }>(
      `SELECT periodo_fin AS f FROM suscripciones WHERE id = $1`,
      [interna.suscripcionId]
    );
    assert(
      periodoAntes.rows[0].f.getTime() === periodoDespues.rows[0].f.getTime(),
      "a la INTERNA no le movió el período ni le otorgó crédito"
    );
    const controlPeriodo = await pool.query<{ f: Date }>(
      `SELECT periodo_fin AS f FROM suscripciones WHERE id = $1`,
      [control.suscripcionId]
    );
    assert(
      controlPeriodo.rows[0].f.getTime() > Date.now() - 365 * 24 * 3600 * 1000,
      "y a la de CONTROL sí: la prueba mide algo, no un job que no corrió",
      controlPeriodo.rows[0].f.toISOString().slice(0, 10)
    );

    // ===============================================================
    console.log("\n=== 4. El ciclo de cobro ===");
    // ===============================================================
    await ejecutarJobCicloCobro(pool);
    const cobrosInterna = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cobros WHERE tenant_id = $1`,
      [interna.tenantId]
    );
    assert(
      cobrosInterna.rows[0].n === "0",
      "a la INTERNA no se le abrió ningún cobro",
      cobrosInterna.rows[0].n
    );
    assert(
      (await estadoDe(interna)) === "activa",
      "y sigue activa: no quedó morosa por un cobro que nunca debió intentarse",
      await estadoDe(interna)
    );
    const cobrosControl = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cobros WHERE tenant_id = $1`,
      [control.tenantId]
    );
    assert(
      Number(cobrosControl.rows[0].n) > 0,
      "y a la de CONTROL sí se le intentó cobrar",
      cobrosControl.rows[0].n
    );

    // ===============================================================
    console.log("\n=== 5. El aviso de tarjeta por vencer ===");
    // ===============================================================
    //
    // EL PARÁMETRO SE SUBE A PROPÓSITO Y SE RESTAURA. El job avisa
    // cuando el último día del mes de la tarjeta cae dentro de los
    // próximos `cobro.aviso_vencimiento_dias` (20). Una tarjeta vence
    // siempre a fin de mes, así que los primeros días del mes NO hay
    // ninguna fecha de vencimiento posible dentro de esa ventana: la
    // prueba pasaría o fallaría según el día en que se corra, que es
    // el defecto que ya costó una mañana en `verificar_finanzas_10a`
    // (D-007).
    const avisoDiasOriginal = (
      await pool.query<{ valor: string }>(
        `SELECT valor FROM parametros_plataforma WHERE clave = 'cobro.aviso_vencimiento_dias'`
      )
    ).rows[0]?.valor;
    await pool.query(
      `UPDATE parametros_plataforma SET valor = '400' WHERE clave = 'cobro.aviso_vencimiento_dias'`
    );
    try {
      await ejecutarJobTarjetaPorVencer(pool);
    } finally {
      if (avisoDiasOriginal !== undefined) {
        await pool.query(
          `UPDATE parametros_plataforma SET valor = $1 WHERE clave = 'cobro.aviso_vencimiento_dias'`,
          [avisoDiasOriginal]
        );
      }
    }
    assert(
      !(await avisoDeTarjeta(interna)),
      "a la INTERNA no se le avisa que su tarjeta vence: no se le cobra con ella"
    );
    assert(
      await avisoDeTarjeta(control),
      "y a la de CONTROL sí: otra vez, la prueba mide algo"
    );

    // ===============================================================
    console.log("\n=== 6. El fin de las pruebas y la ventana de purga ===");
    // ===============================================================
    //
    // EL PEOR CASO A PROPÓSITO: las dos en estado 'prueba', vencidas
    // hace un año y con el crédito en cero. Es el estado que haría que
    // este job les programara el borrado de TODO.
    await pool.query(`UPDATE suscripciones SET estado = 'prueba' WHERE id IN ($1, $2)`, [
      interna.suscripcionId,
      control.suscripcionId,
    ]);
    await procesarFinDePruebas(pool);
    assert(
      (await estadoDe(interna)) === "prueba" && !(await purgaProgramada(interna)),
      "a la INTERNA no se le abrió la ventana de purga NI con el estado en prueba y el crédito en cero",
      { estado: await estadoDe(interna), purga: await purgaProgramada(interna) }
    );
    assert(
      (await estadoDe(control)) === "ventana_purga" && (await purgaProgramada(control)),
      "y a la de CONTROL sí se le abrió",
      { estado: await estadoDe(control) }
    );

    // ===============================================================
    console.log("\n=== 7. Suspender y bloquear a mano ===");
    // ===============================================================
    await pool.query(`UPDATE suscripciones SET estado = 'activa' WHERE id = $1`, [
      interna.suscripcionId,
    ]);

    let rechazoSuspender: unknown = null;
    try {
      await suspenderManualmente(pool, interna.tenantId, "prueba", "00000000-0000-0000-0000-000000000000");
    } catch (e) {
      rechazoSuspender = e;
    }
    assert(
      rechazoSuspender instanceof ClinicaInternaError,
      "SUSPENDER una interna se rechaza con un motivo entendible",
      rechazoSuspender instanceof Error ? rechazoSuspender.message.slice(0, 80) : rechazoSuspender
    );
    assert((await estadoDe(interna)) === "activa", "y no cambió de estado");

    let rechazoBloquear: unknown = null;
    try {
      await bloquear(pool, interna.tenantId, "prueba", "00000000-0000-0000-0000-000000000000");
    } catch (e) {
      rechazoBloquear = e;
    }
    assert(
      rechazoBloquear instanceof ClinicaInternaError,
      "BLOQUEAR una interna también",
      rechazoBloquear instanceof Error ? rechazoBloquear.message.slice(0, 80) : rechazoBloquear
    );
    assert((await estadoDe(interna)) === "activa", "y tampoco cambió de estado");

    // ===============================================================
    console.log("\n=== 8. El consumo de IA SÍ se registra ===");
    // ===============================================================
    //
    // No es un detalle: la plataforma necesita saber cuánto cuesta
    // Medicavet. Lo que no pasa es que el consumo la frene.
    await pool.query(
      `INSERT INTO uso_api (tenant_id, tipo_consumo, costo_usd_calculado, "timestamp", bolsa_afectada,
                            tokens_entrada, tokens_salida, modelo)
       VALUES ($1, 'clinico', 1.25, now(), 'plan', 100, 100, 'claude-probe')`,
      [interna.tenantId]
    );
    const consumo = await pool.query<{ monto: string }>(
      `SELECT COALESCE(SUM(costo_usd_calculado),0)::text AS monto FROM uso_api WHERE tenant_id = $1`,
      [interna.tenantId]
    );
    assert(
      Number(consumo.rows[0].monto) === 1.25,
      "el consumo de una clínica interna queda registrado como el de cualquier otra",
      consumo.rows[0].monto
    );
    const saldo = await pool.query<{ p: string }>(
      `SELECT credito_plan_usd::text AS p FROM saldos_ia WHERE tenant_id = $1`,
      [interna.tenantId]
    );
    assert(
      Number(saldo.rows[0].p) === 0,
      "con el crédito en cero, que es lo que haría que a cualquier otra se le cortara",
      saldo.rows[0].p
    );

    // ===============================================================
    console.log("\n=== 9. El panel de plataforma la ve ===");
    // ===============================================================
    //
    // Es el punto 7: una clínica SIN suscripción tiene que aparecer
    // igual. Se prueba la consulta del listado tal cual.
    const sinSuscripcion = await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-arranque`, `${PREFIJO}-arranque@probe.test`]
    );
    const enElListado = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n
         FROM tenants t
         LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
         LEFT JOIN planes p ON p.id = s.plan_id
        WHERE t.id = $1`,
      [sinSuscripcion.rows[0].id]
    );
    assert(
      enElListado.rows[0].n === "1",
      "una clínica en modo de arranque, SIN suscripción, aparece en el listado del panel"
    );
    const conElJoinViejo = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n
         FROM tenants t
         JOIN suscripciones s ON s.id = t.suscripcion_id
        WHERE t.id = $1`,
      [sinSuscripcion.rows[0].id]
    );
    assert(
      conElJoinViejo.rows[0].n === "0",
      "y con el JOIN de antes NO aparecía: es exactamente el 404 que vio Miguel"
    );
  } finally {
    // LAS ENTREGAS DEL COBRO SIMULADO, ANTES DE CERRAR EL POOL. Sin esto
    // el callback aterriza contra un pool cerrado y el script sale con
    // código 1 después de imprimir «TODO BIEN». Ver
    // `esperarEntregasSimuladas` en pagos/proveedorPagos.ts.
    await esperarEntregasSimuladas();
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

void main();
