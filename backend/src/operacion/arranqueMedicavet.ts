// Deja la clínica de Medicavet lista para diciembre (prompt 23, §1).
//
//   docker run --rm --network ubuntu_interna --env-file .env.prod \
//     <imagen> node dist/scripts/arranque_medicavet.js [--aplicar]
//
// SIN `--aplicar` solo dice qué haría. Es un script que corre contra
// PRODUCCIÓN: mirar primero no es una formalidad.
//
// ---------------------------------------------------------------------
// QUÉ DEJA CONFIGURADO, Y QUÉ NO TOCA
// ---------------------------------------------------------------------
//
// DEJA:
//   · la clínica, con su país, su zona horaria y su correo de respuesta;
//   · los módulos de diciembre encendidos y los tres de enero apagados;
//   · el BLOQUEO DURO de la emisión a Hacienda, con su motivo escrito;
//   · los avisos: todos apagados menos los cuatro del arranque, con la
//     fecha de corte puesta en el día de la clínica y el modo piloto
//     vacío hasta que se sepa el id de la doctora.
//
// NO TOCA:
//   · ningún dato real de pacientes: esa carga es un paso aparte;
//   · las otras clínicas de la base;
//   · el encendido de los correos, que es una decisión de Miguel.
//
// ES IDEMPOTENTE: correrlo dos veces deja lo mismo. Un script de
// arranque que no se puede repetir es un script que nadie se anima a
// correr la segunda vez.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { bloquearEmision, motivoDeBloqueo } from "../facturacion/bloqueoEmision";
import { hoyEnLaClinica } from "../fecha";

const APLICAR = process.argv.includes("--aplicar");

/**
 * LA CLÍNICA ES UN PARÁMETRO desde el 21c.
 *
 * La de demostración necesita exactamente el mismo arranque que
 * Medicavet —los mismos módulos, el mismo bloqueo de Hacienda, los
 * mismos cinco avisos, la misma marca de migración—, y copiar este
 * guion para cambiarle el nombre habría sido garantizar que dentro de
 * un mes las dos clínicas arranquen distinto sin que nadie se entere.
 *
 * Sin `--nombre`, sigue siendo Medicavet: los comandos que ya están
 * escritos en la bitácora del despliegue no cambian.
 */
function argumento(nombre: string, porOmision: string): string {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return porOmision;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : porOmision;
}

const NOMBRE = argumento("nombre", "Medicavet");
const PAIS = "CR";
const ZONA = "America/Costa_Rica";

/** El correo al que responde un cliente que recibe un aviso de la clínica. */
const REPLY_TO = argumento("reply-to", process.env.MEDICAVET_REPLY_TO ?? "vamzz@hotmail.com");
const CORREO_CLINICA = argumento("email", process.env.MEDICAVET_EMAIL ?? REPLY_TO);

/** Diciembre: lo clínico y lo comercial blando. Sin caja, sin facturación, sin inventario. */
const MODULOS_ENCENDIDOS = ["expediente", "crm", "finanzas"] as const;
const MODULOS_APAGADOS = ["ventas", "facturacion", "inventario"] as const;

const MOTIVO_BLOQUEO =
  "Arranque de diciembre de 2026: la clínica factura en Digital Vet. " +
  "Ningún comprobante puede salir de Vetline hacia Hacienda hasta que se habilite a propósito.";

/**
 * Los cuatro avisos del arranque. El resto queda apagado.
 *
 * Los nombres son los de las columnas de `configuracion_notificaciones`:
 * si alguno no existe, el script lo dice en vez de fallar en silencio.
 */
const AVISOS_ENCENDIDOS = [
  "confirmacion_cita_activo",
  "recordatorio_cita_activo",
  // Los nombres REALES de las columnas, confirmados contra la base. La
  // primera corrida pidio `vacuna_proxima_activo` y
  // `desparasitacion_proxima_activo`, que no existen; el script lo dijo
  // en vez de encender nada y seguir como si tal cosa.
  "vacunacion_activo",
  "desparasitacion_activo",
  // «Resultados de laboratorio listos» e «informe de la visita» son el
  // mismo interruptor en este sistema: el informe que se le manda al
  // dueno cuando el medico lo libera.
  "informe_disponible_activo",
];

async function main(): Promise<void> {
  console.log(APLICAR ? "=== APLICANDO ===" : "=== ENSAYO (nada se escribe) ===");

  // --- 1. La clínica ----------------------------------------------
  const existente = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE lower(nombre) = lower($1)`,
    [NOMBRE]
  );
  let tenantId: string;
  if (existente.rows[0]) {
    tenantId = existente.rows[0].id;
    console.log(`1. La clínica ya existe: ${tenantId}`);
  } else if (APLICAR) {
    const r = await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1, 'activa', $2, $3, $4) RETURNING id`,
      [NOMBRE, CORREO_CLINICA, PAIS, ZONA]
    );
    tenantId = r.rows[0].id;
    console.log(`1. Clínica creada: ${tenantId}`);
  } else {
    console.log(`1. Se crearía la clínica «${NOMBRE}» (${PAIS}, ${ZONA}, respuesta a ${REPLY_TO})`);
    await pool.end();
    return;
  }

  if (APLICAR) {
    await pool.query(
      `UPDATE tenants SET email = $2, pais_codigo = $3, zona_horaria = $4 WHERE id = $1`,
      [tenantId, CORREO_CLINICA, PAIS, ZONA]
    );
  }

  // --- 2. Los módulos ----------------------------------------------
  //
  // Los estados son `habilitado` y `deshabilitado`, no `activo` e
  // `inactivo`: lo dice el CHECK de `tenant_modulos`. La primera
  // corrida fallo con `tenant_modulos_estado_check` por escribir
  // «activo», que es la palabra que usa el resto del sistema para otras
  // cosas.
  for (const modulo of MODULOS_ENCENDIDOS) {
    if (APLICAR) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en)
         VALUES ($1, $2, 'habilitado', now())
         ON CONFLICT (tenant_id, modulo) DO UPDATE
           SET estado = 'habilitado', habilitado_en = now(), deshabilitado_en = NULL,
               actualizado_en = now()`,
        [tenantId, modulo]
      );
    }
    console.log(`2. ${modulo}: ENCENDIDO`);
  }
  for (const modulo of MODULOS_APAGADOS) {
    if (APLICAR) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado, deshabilitado_en)
         VALUES ($1, $2, 'deshabilitado', now())
         ON CONFLICT (tenant_id, modulo) DO UPDATE
           SET estado = 'deshabilitado', deshabilitado_en = now(), actualizado_en = now()`,
        [tenantId, modulo]
      );
    }
    console.log(`2. ${modulo}: APAGADO (enero)`);
  }

  // --- 3. El bloqueo duro de Hacienda ------------------------------
  if (APLICAR) {
    await conAlcanceTenant(tenantId, (db) => bloquearEmision(db, tenantId, MOTIVO_BLOQUEO));
  }
  console.log(`3. Emisión a Hacienda: BLOQUEADA — ${MOTIVO_BLOQUEO.slice(0, 60)}…`);

  // --- 4. Los avisos ------------------------------------------------
  const columnas = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_name = 'configuracion_notificaciones' AND column_name LIKE '%_activo'`
  );
  const todas = columnas.rows.map((f) => f.column_name);
  const desconocidas = AVISOS_ENCENDIDOS.filter((a) => !todas.includes(a));
  if (desconocidas.length > 0) {
    console.log(`   AVISO: estas columnas no existen y se ignoran: ${desconocidas.join(", ")}`);
  }
  const encender = AVISOS_ENCENDIDOS.filter((a) => todas.includes(a));
  const apagar = todas.filter((c) => !encender.includes(c));

  if (APLICAR) {
    const hoy = await conAlcanceTenant(tenantId, (db) => hoyEnLaClinica(db, tenantId));
    const sets = [
      ...encender.map((c) => `${c} = true`),
      ...apagar.map((c) => `${c} = false`),
      `envios_desde = '${hoy}'::date`,
    ].join(", ");
    await pool.query(
      `INSERT INTO configuracion_notificaciones (tenant_id) VALUES ($1)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId]
    );
    await pool.query(
      `UPDATE configuracion_notificaciones SET ${sets} WHERE tenant_id = $1`,
      [tenantId]
    );
    console.log(`4. Avisos encendidos: ${encender.join(", ")}`);
    console.log(`4. Avisos apagados: ${apagar.length}`);
    console.log(`4. Fecha de corte (día de la clínica): ${hoy}`);
  } else {
    console.log(`4. Se encenderían: ${encender.join(", ")}; se apagarían ${apagar.length}`);
  }

  // --- 5. Lo que queda afuera, dicho en voz alta --------------------
  console.log("");
  console.log("LO QUE ESTE SCRIPT NO HACE, a propósito:");
  console.log("  · no carga ningún dato real: esa es una decisión aparte;");
  console.log("  · no enciende el envío de correos del ambiente");
  console.log("    (CORREOS_APAGADOS / CORREOS_SOLO_A siguen mandando);");
  console.log("  · no crea usuarios: hacen falta los nombres y las colegiaturas reales;");
  console.log("  · no pone la doctora del piloto: hace falta su id de persona.");

  // --- 6. Estado final ----------------------------------------------
  if (APLICAR) {
    const bloqueo = await motivoDeBloqueo(tenantId);
    const mods = await pool.query<{ modulo: string; estado: string }>(
      `SELECT modulo, estado FROM tenant_modulos WHERE tenant_id = $1 ORDER BY modulo`,
      [tenantId]
    );
    console.log("");
    console.log("=== COMO QUEDÓ ===");
    console.log(`clínica: ${tenantId}`);
    console.log(`bloqueo de Hacienda: ${bloqueo ? "SÍ" : "NO"}`);
    console.log(`módulos: ${mods.rows.map((m) => `${m.modulo}=${m.estado}`).join(", ")}`);
  }

  await pool.end();
}

void main();
