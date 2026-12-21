// QUÉ SALDRÍA MAÑANA, con el filtro de 12 meses y las limpiezas dentales.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/medir_tanda_del_jueves.ts --tenant <uuid> [--hoy 2026-12-17]
//
// Solo lee. Está pensado para correr contra una COPIA RESTAURADA de
// producción, que es donde se puede medir sin tocar nada.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { colaDeResumenes, excluidosDelResumen } from "../recordatorios/resumenPreventivos";

function arg(n: string) {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const tenantId = arg("tenant")!;
  const hoy = arg("hoy") ?? "2026-12-17";
  await conAlcanceTenant(tenantId, async (db) => {
    const cola = await colaDeResumenes(db, tenantId, { hoy });
    const pendientes = cola.flatMap((d) => d.mascotas.flatMap((m) => m.pendientes));
    const porTipo: Record<string, number> = {};
    for (const p of pendientes) porTipo[p.tipo] = (porTipo[p.tipo] ?? 0) + 1;

    console.log(`FECHA SIMULADA: ${hoy}\n`);
    console.log(`Dueños con algo que avisar:  ${cola.length}`);
    console.log(`Mascotas:                    ${new Set(cola.flatMap((d) => d.mascotas.map((m) => m.pacienteId))).size}`);
    console.log(`Líneas de pendiente:         ${pendientes.length}`);
    console.log(`  por tipo: ${JSON.stringify(porTipo)}`);

    const anios: Record<string, number> = {};
    for (const p of pendientes) {
      const a = p.fecha.slice(0, 4);
      anios[a] = (anios[a] ?? 0) + 1;
    }
    console.log(`  por año del vencimiento: ${JSON.stringify(anios)}`);

    const viejas = pendientes.filter((p) => /pendiente desde el .*?(20[0-2]\d)/.test(p.frase) &&
      Number(p.frase.match(/pendiente desde el .*?(20[0-2]\d)/)![1]) < Number(hoy.slice(0, 4)));
    console.log(`\nLíneas que dicen «pendiente desde» un año anterior: ${viejas.length}`);
    for (const v of viejas.slice(0, 5)) console.log(`   ${v.frase}`);

    const ex = await excluidosDelResumen(db, tenantId, { hoy });
    console.log(`\nExcluidos (estaban en la ventana y no salen): ${ex.length}`);
    const porMotivo: Record<string, number> = {};
    for (const e of ex) porMotivo[e.motivo] = (porMotivo[e.motivo] ?? 0) + 1;
    console.log(`  ${JSON.stringify(porMotivo)}`);

    const limpiezas = cola.filter((d) => d.mascotas.some((m) => m.pendientes.some((p) => p.tipo === "limpieza_dental")));
    console.log(`\nRECORDATORIOS DE LIMPIEZA DENTAL: ${limpiezas.length} dueño(s)`);
    for (const d of limpiezas.slice(0, 10)) {
      for (const m of d.mascotas) {
        for (const p of m.pendientes.filter((x) => x.tipo === "limpieza_dental")) {
          console.log(`   ${d.cliente.slice(0, 26).padEnd(26)} ${m.nombre.padEnd(12)} ${p.frase}`);
        }
      }
    }
  });
  await pool.end();
}
main().catch((e) => { console.error("MURIÓ:", e); process.exit(1); });
