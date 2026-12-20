// LA MARCHA BLANCA NO LE ESCRIBE A NADIE — 20 de diciembre de 2026.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_marcha_blanca.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ ES EL VERIFICADOR MÁS IMPORTANTE DE ESTA TANDA
// ---------------------------------------------------------------------
//
// «Medicavet Pruebas» es una copia de Medicavet CON LOS CORREOS Y
// TELÉFONOS REALES de sus clientes. Si de esa clínica sale un
// recordatorio, una campaña o un WhatsApp, le llega a una persona de
// verdad, firmado por una clínica que no existe. Un mensaje enviado no
// se desenvía.
//
// El prompt lo pone como condición de avance: «antes de copiar un solo
// cliente... Este punto se verifica antes de seguir».
//
//   1. La clínica está marcada como interna.
//   2. Un intento FORZADO de correo queda frenado, y el registro dice
//      por qué.
//   3. El canal de mensajes --WhatsApp y campañas-- también lo frena, y
//      con su propio motivo: `clinica_interna`.
//   4. Los módulos son los que el prompt pide.
//   5. No se copió NADA del expediente ni ventas.
//   6. El tiquete lleva la cédula jurídica de VEL ALFA.
//
// Corre contra la clínica que encuentre por `slug`; si no existe, lo
// dice y termina sin fallar: en local puede no estar.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { veredictoDeDemostracion } from "../clinicaDemostracion";
import { puedeEnviar } from "../crm/consentimientos";

const SLUG = "medicavet-pruebas";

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

async function main() {
  const t = (
    await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
      `SELECT id, nombre, es_demostracion FROM tenants WHERE slug = $1`,
      [SLUG]
    )
  ).rows[0];
  if (!t) {
    console.log(`No existe la clínica "${SLUG}". Nada que verificar acá.`);
    await pool.end();
    return;
  }

  console.log(`=== 1. «${t.nombre}» está marcada como interna ===`);
  assert(t.es_demostracion === true, "es_demostracion = true", t.es_demostracion);

  console.log("\n=== 2. Un correo forzado queda frenado ===");
  // SE PIDE EL VEREDICTO DEL PUNTO ÚNICO, que es lo que consulta
  // `enviarCorreoTransaccional` antes de hablar con Resend. Probarlo acá
  // es probar el mismo freno, sin mandar nada a ningún lado.
  for (const tipo of ["recordatorio_cita", "campana", "desparasitacion_proxima"]) {
    const v = await veredictoDeDemostracion(pool, t.id, tipo, "cliente.real@gmail.com");
    assert(v.bloquear === true, `"${tipo}" a una dirección real: bloqueado`, v.motivo?.slice(0, 70));
  }
  const plataforma = await veredictoDeDemostracion(pool, null, "alta", "soporte@vetlineai.com");
  assert(
    plataforma.bloquear === false,
    "y un correo de la PLATAFORMA --sin clínica-- sigue saliendo: el bloqueo es de la clínica"
  );

  console.log("\n=== 3. El canal de mensajes también ===");
  const cliente = (
    await conAlcanceTenant(t.id, (db) =>
      db.query<{ id: string }>(
        `SELECT id FROM propietarios WHERE tenant_id = $1 AND telefono IS NOT NULL LIMIT 1`,
        [t.id]
      )
    )
  ).rows[0];
  if (!cliente) {
    assert(false, "hay al menos un cliente con teléfono para probar el freno");
  } else {
    const v = await conAlcanceTenant(t.id, (db) =>
      puedeEnviar(db, {
        tenantId: t.id,
        propietarioId: cliente.id,
        finalidad: "promociones",
        tipo: "campana",
        automatico: true,
      })
    );
    assert(v.puede === false, "la campaña no sale");
    igual(v.motivo, "clinica_interna", "y el motivo lo dice: clinica_interna");
  }

  console.log("\n=== 4. Los módulos ===");
  const mods = await pool.query<{ modulo: string; estado: string }>(
    `SELECT modulo, estado FROM tenant_modulos WHERE tenant_id = $1 ORDER BY modulo`,
    [t.id]
  );
  const estado = Object.fromEntries(mods.rows.map((m) => [m.modulo, m.estado]));
  igual(estado.ventas, "habilitado", "Ventas y caja encendido");
  igual(estado.inventario, "habilitado", "Inventario y farmacia encendido");
  igual(estado.facturacion, "deshabilitado", "Facturación electrónica APAGADA");
  igual(estado.crm, "deshabilitado", "CRM apagado");
  igual(estado.app_cliente, "deshabilitado", "App del cliente apagada");

  console.log("\n=== 5. Nada del expediente, nada de ventas ===");
  const vacias = await conAlcanceTenant(t.id, async (db) => {
    const n = async (tabla: string) =>
      Number(
        (
          await db.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM ${tabla} WHERE tenant_id = $1`,
            [t.id]
          )
        ).rows[0].n
      );
    return {
      atenciones: await n("atenciones"),
      preventivos: await n("cuidados_preventivos"),
      recetas: await n("recetas"),
      estudios: await n("exp_estudios_lab"),
    };
  });
  for (const [tabla, cuantas] of Object.entries(vacias)) {
    igual(cuantas, 0, `${tabla}: ninguna`);
  }

  // LOS CORREOS NO SE CUENTAN: SE MIRA A QUIÉN FUERON.
  //
  // `correos_enviados` NO está vacía y está bien que no lo esté: las
  // invitaciones del personal salieron a nuestras propias direcciones
  // @vetlineai.com. Contar filas habría dado «3 vs 0» y eso no es el
  // defecto. Lo que no puede pasar es que un correo haya salido a un
  // CLIENTE, y eso se pregunta cruzando con `propietarios`.
  const aClientes = await conAlcanceTenant(t.id, (db) =>
    db.query<{ n: string; muestra: string | null }>(
      `SELECT count(*)::text AS n, min(ce.destinatario) AS muestra
         FROM correos_enviados ce
        WHERE ce.tenant_id = $1
          AND lower(ce.destinatario) IN (
            SELECT lower(p.email) FROM propietarios p
             WHERE p.tenant_id = $1 AND p.email IS NOT NULL
          )`,
      [t.id]
    )
  );
  igual(
    aClientes.rows[0].n,
    "0",
    "ni un correo salió a la dirección de un cliente"
  );
  if (aClientes.rows[0].n !== "0") {
    console.log("   PRIMERO:", aClientes.rows[0].muestra);
  }
  const delPersonal = await conAlcanceTenant(t.id, (db) =>
    db.query<{ tipo: string; destinatario: string }>(
      `SELECT tipo, destinatario FROM correos_enviados WHERE tenant_id = $1`,
      [t.id]
    )
  );
  console.log(`   (${delPersonal.rows.length} correo(s) del personal, a direcciones nuestras)`);

  console.log("\n=== 6. El tiquete lleva la cédula de VEL ALFA ===");
  const emisor = (
    await pool.query<{ tipo_identificacion: string; numero_identificacion: string; nombre: string }>(
      `SELECT tipo_identificacion, numero_identificacion, nombre
         FROM fact_emisores WHERE tenant_id = $1`,
      [t.id]
    )
  ).rows[0];
  assert(!!emisor, "la clínica tiene emisor para la cabecera del tiquete");
  if (emisor) {
    const medicavet = (
      await pool.query<{ numero_identificacion: string }>(
        // CALIFICADA: `numero_identificacion` existe en las dos tablas del
        // JOIN y Postgres contesta «column reference is ambiguous».
        `SELECT e.numero_identificacion FROM fact_emisores e
           JOIN tenants t2 ON t2.id = e.tenant_id
          WHERE t2.nombre = 'Medicavet' LIMIT 1`
      )
    ).rows[0];
    if (medicavet) {
      igual(
        emisor.numero_identificacion,
        medicavet.numero_identificacion,
        "y es la MISMA cédula jurídica que la de Medicavet (VEL ALFA S.A.)"
      );
    } else {
      console.log("   (Medicavet no está en esta base: no se puede comparar la cédula.)");
    }
    igual(emisor.tipo_identificacion, "02", "del tipo 02, cédula jurídica");
  }

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : "\nHAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

void main();
