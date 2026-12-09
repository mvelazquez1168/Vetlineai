// Guion: LOS CORREOS FRENADOS A PROPÓSITO NO SON CORREOS FALLIDOS
//
//   docker compose exec backend npx ts-node \
//     src/scripts/corregir_correos_frenados.ts [--aplicar]
//
// Sin `--aplicar` **no escribe nada**: cuenta y muestra una muestra.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// Hasta la migración 282, `correos_enviados.resultado` tenía tres
// valores y un correo que el sistema decidió NO mandar —clínica de
// demostración, avisos frenados para el arranque— se registraba como
// **fallido**, con el motivo en `error`.
//
// La pantalla de Envíos a clientes cuenta los fallidos como fallas del
// sistema. Así que la demostración mostraba decenas de fallas que nunca
// ocurrieron, y quien mira ese número para saber si los correos están
// llegando saca la conclusión opuesta a la verdad.
//
// El código ya escribe `frenado` (migración 282). Este guion arregla las
// filas que quedaron.
//
// ---------------------------------------------------------------------
// CÓMO DISTINGUE UNO DEL OTRO, Y POR QUÉ NO VA EN LA MIGRACIÓN
// ---------------------------------------------------------------------
//
// Por el TEXTO DEL MOTIVO. Los frenos deliberados los escribe un solo
// lugar (`clinicaDemostracion.ts::veredictoDeDemostracion`) y todos
// empiezan con «Clínica de demostración:». Un fallo real lleva el
// mensaje del proveedor («Unable to fetch data…», un rechazo de Resend).
//
// Eso es un criterio sobre el CONTENIDO de un campo de texto, y por eso
// no va dentro de una migración: una migración que reinterpreta datos a
// ciegas es la clase de cosa que no se puede revisar antes de que pase.
// Acá se cuenta primero, se muestra, y solo con `--aplicar` se escribe.
//
// Es un UPDATE sobre datos de producción: cambia cómo se lee el pasado,
// no borra nada, y es reversible —el motivo queda intacto en `error`—.
import { pool } from "../db";

/** El prefijo que escribe el único lugar que frena un correo. */
const MARCA_DEL_FRENO = "Clínica de demostración:";

async function main(): Promise<void> {
  const aplicar = process.argv.includes("--aplicar");

  const resumen = await pool.query<{
    tenant: string;
    motivo: string;
    n: string;
  }>(
    `SELECT COALESCE(t.nombre, '(sin clínica)') AS tenant,
            left(ce.error, 60) AS motivo,
            count(*)::text AS n
       FROM correos_enviados ce
       LEFT JOIN tenants t ON t.id = ce.tenant_id
      WHERE ce.resultado = 'fallido'
        AND ce.error LIKE $1 || '%'
      GROUP BY 1, 2
      ORDER BY 3 DESC`,
    [MARCA_DEL_FRENO]
  );

  const total = resumen.rows.reduce((a, f) => a + Number(f.n), 0);
  console.log(`Filas marcadas «fallido» que en realidad se frenaron: ${total}\n`);
  for (const f of resumen.rows) {
    console.log(`  ${f.n.padStart(6)}  ${f.tenant} — ${f.motivo}…`);
  }

  // LO QUE NO SE TOCA, DICHO EN VOZ ALTA. Un guion que solo informa lo
  // que cambia deja al que lo corre sin saber qué quedó afuera.
  const fallosReales = await pool.query<{ n: string; motivo: string }>(
    `SELECT count(*)::text AS n, left(error, 60) AS motivo
       FROM correos_enviados
      WHERE resultado = 'fallido' AND (error IS NULL OR error NOT LIKE $1 || '%')
      GROUP BY 2
      ORDER BY 1 DESC
      LIMIT 10`,
    [MARCA_DEL_FRENO]
  );
  const reales = fallosReales.rows.reduce((a, f) => a + Number(f.n), 0);
  console.log(`\nFallos REALES que quedan como fallido (no se tocan): ${reales}`);
  for (const f of fallosReales.rows) {
    console.log(`  ${f.n.padStart(6)}  ${f.motivo ?? "(sin motivo)"}…`);
  }

  if (!aplicar) {
    console.log("\nSIN `--aplicar`: no se escribió nada.");
    await pool.end();
    return;
  }

  const r = await pool.query(
    `UPDATE correos_enviados
        SET resultado = 'frenado'
      WHERE resultado = 'fallido'
        AND error LIKE $1 || '%'`,
    [MARCA_DEL_FRENO]
  );
  console.log(`\nListo: ${r.rowCount} fila(s) pasaron de «fallido» a «frenado».`);
  console.log("El motivo queda intacto en `error`: esto es reversible.");
  await pool.end();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await pool.end();
  process.exit(1);
});
