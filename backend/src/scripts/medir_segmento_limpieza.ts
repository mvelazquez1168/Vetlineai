// LOS TRES GRUPOS DEL SEGMENTO «LIMPIEZA DENTAL», contados.
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/medir_segmento_limpieza.ts --tenant <uuid>
// Solo lee.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { filasDeLimpiezaDental, GRUPOS_DE_LIMPIEZA } from "../crm/segmentos";

const tenantId = process.argv[process.argv.indexOf("--tenant") + 1];

async function main() {
  await conAlcanceTenant(tenantId, async (db) => {
    const filas = await filasDeLimpiezaDental(db, tenantId);
    for (const g of GRUPOS_DE_LIMPIEZA) {
      const suyas = filas.filter((f) => f.grupo === g.grupo);
      const conAviso = suyas.filter((f) => f.recibeAvisoManana).length;
      const conCorreo = suyas.filter((f) => f.email).length;
      console.log(
        `${g.etiqueta.padEnd(28)} ${String(suyas.length).padStart(5)} filas · ` +
          `${conCorreo} con correo · ${conAviso} con aviso mañana`
      );
    }
    console.log(`\nTOTAL: ${filas.length} filas`);
    console.log("\nTres ejemplos de cada grupo:");
    for (const g of GRUPOS_DE_LIMPIEZA) {
      for (const f of filas.filter((x) => x.grupo === g.grupo).slice(0, 3)) {
        console.log(
          `   ${g.grupo.padEnd(12)} ${f.cliente.slice(0, 26).padEnd(26)} ` +
            `${(f.mascota ?? "(sin asignar)").padEnd(14)} ${f.especie ?? "-"} ` +
            `edad=${f.edad ?? "-"} ult.limpieza=${f.ultimaLimpieza ?? "-"} ` +
            `ult.visita=${f.ultimaVisita ?? "-"} aviso=${f.recibeAvisoManana}`
        );
      }
    }
  });
  await pool.end();
}
main().catch((e) => { console.error("MURIÓ:", e); process.exit(1); });
