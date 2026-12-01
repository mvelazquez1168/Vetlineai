import { pool } from "./db";
import {
  ETIQUETA_MODULO,
  MODULOS,
  Modulo,
  esModuloValido,
  cambiarModulo,
  modulosHabilitados,
} from "./tenantModulos";

// ---------------------------------------------------------------------
// vetline-clinic-01, punto 2 — comando de operación para habilitar o
// deshabilitar un módulo de Vetline Clinic en una clínica.
//
//   npm run habilitar-modulo -- <tenantId> <modulo> [--deshabilitar]
//   npm run habilitar-modulo -- --listar <tenantId>
//
// En producción, con la imagen compilada:
//   node dist/habilitarModulo.js <tenantId> <modulo>
//
// Por qué un comando versionado y no una migración ni un UPDATE a mano:
// el mismo criterio que ya se aplicó a `crearAdminPlataforma.ts`. Un paso
// que "solo se hace una vez" se hace distinto cada vez, y acá el dato que
// varía es un UUID de tenant — exactamente lo que no debe quedar escrito
// dentro de una migración.
//
// Usa el pool admin (no `tenantPool`): no hay sesión de usuario ni
// `app.tenant_id` que setear, y el rol de la aplicación no debería poder
// habilitarse módulos a sí mismo.
// ---------------------------------------------------------------------

function uso(): never {
  console.error(
    [
      "Uso:",
      "  npm run habilitar-modulo -- <tenantId> <modulo> [--deshabilitar]",
      "  npm run habilitar-modulo -- --listar <tenantId>",
      "",
      `Módulos válidos: ${MODULOS.join(", ")}`,
    ].join("\n")
  );
  process.exit(1);
}

async function listar(tenantId: string) {
  const tenant = await pool.query(`SELECT nombre FROM tenants WHERE id = $1`, [tenantId]);
  if (tenant.rows.length === 0) {
    console.error(`No existe ninguna clínica con el id ${tenantId}.`);
    process.exit(1);
  }
  const habilitados = await modulosHabilitados(pool, tenantId);
  console.log(`Clínica: ${tenant.rows[0].nombre} (${tenantId})`);
  for (const m of MODULOS) {
    const estado = habilitados.includes(m) ? "habilitado" : "no habilitado";
    console.log(`  ${habilitados.includes(m) ? "✓" : "·"} ${m.padEnd(12)} ${ETIQUETA_MODULO[m]} — ${estado}`);
  }
}

/** `--motivo "texto"`, opcional, para que la auditoría diga por qué. */
function motivoDe(args: string[]): string | null {
  const i = args.indexOf("--motivo");
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

async function main() {
  // process.argv: [node, script, ...args]. `npm run ... -- a b` llega acá
  // como argv[2]=a, argv[3]=b.
  const args = process.argv.slice(2);
  if (args.length === 0) uso();

  if (args[0] === "--listar") {
    if (!args[1]) uso();
    await listar(args[1]);
    return;
  }

  const [tenantId, moduloCrudo] = args;
  if (!tenantId || !moduloCrudo) uso();

  if (!esModuloValido(moduloCrudo)) {
    console.error(`"${moduloCrudo}" no es un módulo válido. Módulos: ${MODULOS.join(", ")}`);
    process.exit(1);
  }
  const modulo: Modulo = moduloCrudo;
  const estado = args.includes("--deshabilitar") ? "deshabilitado" : "habilitado";

  // POR LA MISMA PUERTA QUE LA PANTALLA (§6 del ajuste del 2026-12-01).
  //
  // Antes llamaba a `fijarEstadoModulo` directo, que escribe una fila y
  // nada más. Ahora pasa por `cambiarModulo`, así el comando tiene la
  // misma validación de dependencias y deja el mismo registro de
  // auditoría —con `origen: "comando"`, que es lo que permite
  // distinguirlos después—.
  //
  // `--si` es la confirmación del arrastre. Sin ella, el comando
  // IMPRIME qué se va a arrastrar y no hace nada: es el equivalente de
  // la pantalla preguntando, y vale igual para quien opera a las tres de
  // la mañana sin nadie a quien consultarle.
  const confirmado = args.includes("--si");
  const resultado = await cambiarModulo(pool, tenantId, modulo, estado, {
    confirmado,
    origen: "comando",
    motivo: motivoDe(args),
  });

  if (!resultado.ok && resultado.motivo === "tenant_inexistente") {
    console.error(`No existe ninguna clínica con el id ${tenantId}.`);
    process.exit(1);
  }

  const tenant = await pool.query(`SELECT nombre FROM tenants WHERE id = $1`, [tenantId]);
  const nombre = tenant.rows[0].nombre;

  if (!resultado.ok && resultado.motivo === "falta_confirmar") {
    console.log(`\n${resultado.aviso}\n`);
    if (resultado.tambienSeEncienden.length > 0) {
      console.log(`  Se encienden con él: ${resultado.tambienSeEncienden.join(", ")}`);
    }
    if (resultado.tambienSeApagan.length > 0) {
      console.log(`  Se apagan con él:    ${resultado.tambienSeApagan.join(", ")}`);
    }
    console.log(`\nNo se cambió nada. Volvé a correrlo con --si para hacerlo.`);
    await listar(tenantId);
    process.exit(0);
  }

  if (!resultado.ok) {
    console.error("No se pudo cambiar el módulo.");
    process.exit(1);
  }

  if (resultado.cambio.aplicados.length === 0) {
    console.log(`"${ETIQUETA_MODULO[modulo]}" ya estaba ${estado} en ${nombre}. Sin cambios.`);
  } else {
    for (const a of resultado.cambio.aplicados) {
      console.log(`"${ETIQUETA_MODULO[a.modulo]}" en ${nombre}: → ${a.estado}.`);
    }
  }

  await listar(tenantId);
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err);
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
