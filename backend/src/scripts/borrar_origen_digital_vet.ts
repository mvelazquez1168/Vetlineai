// Guion: BORRAR DE LA DEMOSTRACIÓN LO QUE VINO DE DIGITAL VET
// — punto 29 de la cola C, segunda mitad.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/borrar_origen_digital_vet.ts [<tenantId>] [--aplicar]
//
// Sin `--aplicar` **no borra nada**: cuenta, tabla por tabla, y muestra
// lo que borraría.
//
// Lo que hace de verdad vive en `src/demo/borrarOrigen.ts`, porque lo
// usan dos: este guion y `verificar_demo_sintetica.ts`. Un verificador
// con su propia copia del orden de borrado no verifica nada.
//
// ---------------------------------------------------------------------
// LAS GUARDAS
// ---------------------------------------------------------------------
//
//  · `tenants.es_demostracion` tiene que ser `true`. Es la que impide
//    el accidente que no se puede deshacer: correr esto contra Medicavet
//    borraría su expediente entero, porque sus datos TAMBIÉN tienen
//    `origen_sistema = 'digital_vet'` —vinieron de la misma migración—.
//    No hay segunda oportunidad, así que la guarda es una columna y no
//    un nombre de clínica, que cualquiera cambia desde una pantalla.
//  · sin `--aplicar` no borra.
//  · imprime el nombre de la clínica ANTES de hacer nada.
//  · una sola transacción: si algo se niega, no queda media
//    demostración.
import { pool } from "../db";
import { borrarOrigen, contarPorTabla } from "../demo/borrarOrigen";
import { ORIGEN_SINTETICO, exigirClinicaDeDemostracion } from "../demo/pacientesSinteticos";

/**
 * EL ORIGEN QUE SE BORRA.
 *
 * La cadena `'digital_vet'` está escrita a mano en 14 lugares de
 * `src/migracion/`. No se unifica acá —sería un barrido aparte, con su
 * propia corrida de la cadena entera— pero queda anotado: es una sola
 * cosa escrita catorce veces.
 */
const ORIGEN_POR_OMISION = "digital_vet";

/**
 * QUÉ ORIGEN SE BORRA.
 *
 * Por omisión el de Digital Vet, que es para lo que existe el guion.
 * `--origen demo_sintetico` borra lo GENERADO, y eso también hace falta:
 * es la única forma de volver a sembrar la demostración con otra
 * distribución sin levantar la base de cero. Mismo código, misma
 * guarda, mismo informe previo.
 */
const ORIGEN = (() => {
  const i = process.argv.indexOf("--origen");
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : ORIGEN_POR_OMISION;
})();

async function main(): Promise<void> {
  const tenantId =
    process.argv.find((a) => /^[0-9a-f-]{36}$/i.test(a)) ??
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM tenants WHERE es_demostracion ORDER BY creado_en LIMIT 1`
      )
    ).rows[0]?.id;
  if (!tenantId) {
    console.log("[FALLO] No hay ninguna clínica marcada como de demostración.");
    await pool.end();
    process.exit(1);
  }
  const aplicar = process.argv.includes("--aplicar");

  const c = await pool.connect();
  let fallo = false;
  try {
    const nombre = await exigirClinicaDeDemostracion(c, tenantId);
    console.log(`Clínica: «${nombre}» (${tenantId})`);
    console.log(`Origen a borrar: «${ORIGEN}»\n`);

    // LO GENERADO SE CUENTA ANTES, para poder afirmar después que no se
    // tocó. Es la aserción que importa de todo esto: lo que queda en pie
    // tiene que seguir en pie.
    const generados = await c.query<{ p: string; cl: string }>(
      `SELECT (SELECT count(*)::text FROM pacientes
                WHERE tenant_id = $1 AND origen_sistema = $2) AS p,
              (SELECT count(*)::text FROM propietarios
                WHERE tenant_id = $1 AND origen_sistema = $2) AS cl`,
      [tenantId, ORIGEN_SINTETICO]
    );
    const generadosAntes = Number(generados.rows[0].p);
    if (ORIGEN === ORIGEN_SINTETICO) {
      console.log(
        "Se borra LO GENERADO: la demostración queda sin clientes sintéticos.\n"
      );
    } else {
      console.log(
        `Generados que NO se tocan: ${generados.rows[0].cl} cliente(s), ` +
          `${generadosAntes} paciente(s).\n`
      );
    }

    if (!aplicar) {
      const cuenta = await contarPorTabla(c, tenantId, ORIGEN);
      for (const p of cuenta.filter((x) => !x.cascada)) {
        console.log(
          `  ${"  ".repeat(p.nivel)}${p.tabla}: ${p.filas}${p.filas === 0 ? " (nada)" : ""}`
        );
      }
      const cascada = cuenta.filter((x) => x.cascada);
      if (cascada.length > 0) {
        console.log("\n  Y se van solas, por cascada:");
        for (const p of cascada) console.log(`    ${p.tabla}: ${p.filas}`);
      }
      const total = cuenta.reduce((a, p) => a + p.filas, 0);
      console.log(
        `\nTotal que DESAPARECE: ${total} fila(s) en ${cuenta.filter((x) => x.filas > 0).length} ` +
          `tabla(s) con datos.`
      );
      console.log("SIN `--aplicar`: no se borró nada.");
      return;
    }

    await c.query("BEGIN");
    // SIN `SET CONSTRAINTS ALL DEFERRED`: el orden de borrado se calcula
    // del catálogo, así que no hace falta diferir nada — y diferir era
    // lo que dejaba eventos pendientes que impedían apagar los triggers
    // de solo-agregar. Ver el comentario de `borrarOrigen`.
    const r = await borrarOrigen(c, tenantId, ORIGEN, (l) => console.log(`  ${l}`));
    await c.query("COMMIT");

    if (r.conTriggerApagado.length > 0) {
      console.log(
        `\n(${r.conTriggerApagado.length} tabla(s) con trigger de DELETE, apagado dentro de ` +
          `la transacción y vuelto a encender: ${r.conTriggerApagado.join(", ")})`
      );
    }
    const despues = await c.query<{ dv: string; gen: string }>(
      `SELECT (SELECT count(*) FROM pacientes WHERE tenant_id = $1 AND origen_sistema = $2)
            + (SELECT count(*) FROM propietarios WHERE tenant_id = $1 AND origen_sistema = $2)
            AS dv,
              (SELECT count(*) FROM pacientes WHERE tenant_id = $1 AND origen_sistema = $3)
            AS gen`,
      [tenantId, ORIGEN, ORIGEN_SINTETICO]
    );
    console.log(
      `\nListo: ${r.borradas} fila(s) borradas. Quedan ${despues.rows[0].dv} de origen ` +
        (ORIGEN === ORIGEN_SINTETICO
          ? `«${ORIGEN}».`
          : `«${ORIGEN}», y los ${despues.rows[0].gen} paciente(s) generados siguen en pie`) +
        (ORIGEN === ORIGEN_SINTETICO || Number(despues.rows[0].gen) === generadosAntes
          ? "."
          : " — ¡CAMBIARON, revisar!")
    );
  } catch (err) {
    try {
      await c.query("ROLLBACK");
    } catch {
      /* ya estaba fuera de transacción */
    }
    console.error(`\n[FALLO] ${err instanceof Error ? err.message : err}`);
    console.error("No se borró nada: la transacción se deshizo entera.");
    fallo = true;
  } finally {
    c.release();
    await pool.end();
  }
  if (fallo) process.exit(1);
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
