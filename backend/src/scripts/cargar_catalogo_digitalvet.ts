// CARGA DEL CATÁLOGO DE DIGITAL VET — CABYS, IVA, precio y unidad fiscal.
//
//   # en seco (lo que hace sin banderas): no escribe nada
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/cargar_catalogo_digitalvet.ts --tenant <uuid>
//
//   # de verdad, con respaldo antes y solo con autorización de Miguel:
//   … --tenant <uuid> --escribir [--pisar] [--crear-faltantes]
//
//   # deshacer una corrida entera:
//   … --tenant <uuid> --deshacer <corrida-id>
//
// SIN --transpile-only.
//
// LOS ARCHIVOS viven en `datos-locales/digitalvet/`, que está fuera del
// repositorio porque tiene el catálogo real de Medicavet.
import path from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  cargarCatalogo,
  deshacerCarga,
  type QueSeCarga,
  type ResumenCarga,
} from "../migracion/catalogoDigitalVet";

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function mostrar(que: string, r: ResumenCarga) {
  console.log(`\n================ ${que.toUpperCase()} ================`);
  console.log(`leídos del archivo:        ${r.leidos}`);
  console.log(`cruzan con Vetline:        ${r.cruzados}`);
  console.log(`no cruzan:                 ${r.sinCruzar.length}`);
  console.log(`se crearían:               ${r.creados}`);
  console.log(`campos que cambian:        ${r.cambios.length}`);
  console.log(`EN CONFLICTO (no se pisa): ${r.conflictos.length}`);
  console.log(`CABYS que no pasan:        ${r.cabysInvalidos.length}`);

  const porCampo: Record<string, number> = {};
  for (const c of r.cambios) porCampo[c.campo] = (porCampo[c.campo] ?? 0) + 1;
  console.log(`\npor campo: ${JSON.stringify(porCampo)}`);

  if (r.conflictos.length > 0) {
    console.log(`\n--- LOS 20 PRIMEROS CONFLICTOS (tenían otro valor; NO se cambian) ---`);
    for (const c of r.conflictos.slice(0, 20)) {
      console.log(
        `   ${c.nombre.slice(0, 44).padEnd(44)} ${c.campo.padEnd(18)} ${String(c.antes).padEnd(16)} → ${c.despues}`
      );
    }
  }
  if (r.cabysInvalidos.length > 0) {
    console.log(`\n--- LOS 20 PRIMEROS CABYS QUE NO PASAN ---`);
    for (const c of r.cabysInvalidos.slice(0, 20)) {
      console.log(`   #${c.id.padEnd(6)} ${c.nombre.slice(0, 40).padEnd(40)} «${c.cabys}» — ${c.motivo}`);
    }
  }
  if (r.sinCruzar.length > 0) {
    console.log(`\n--- LOS 20 PRIMEROS QUE NO CRUZAN ---`);
    for (const c of r.sinCruzar.slice(0, 20)) {
      console.log(`   #${c.id.padEnd(6)} ${c.nombre}`);
    }
  }
}

async function main() {
  const tenantId = arg("tenant");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(1);
  }
  const carpeta = arg("carpeta") ?? path.resolve(__dirname, "../../datos-locales/digitalvet");
  const escribir = process.argv.includes("--escribir");
  const pisar = process.argv.includes("--pisar");
  const crearFaltantes = process.argv.includes("--crear-faltantes");
  const deshacer = arg("deshacer");

  const tenant = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (tenant.rowCount === 0) {
    console.error("Ese tenant no existe.");
    process.exit(1);
  }
  console.log(`CLÍNICA:  ${tenant.rows[0].nombre}`);
  console.log(`ARCHIVOS: ${carpeta}`);
  console.log(`MODO:     ${escribir ? "ESCRIBE" : "EN SECO (no escribe nada)"}`);
  if (pisar) console.log(`          --pisar: TAMBIÉN cambia los que ya tenían otro valor`);

  if (deshacer) {
    const r = await conAlcanceTenant(tenantId, (db) => deshacerCarga(db, tenantId, deshacer));
    console.log(`\nDESHECHO: ${r.devueltos} campos devueltos, ${r.desactivados} creados desactivados.`);
    await pool.end();
    return;
  }

  const resumenes: Record<string, ResumenCarga> = {};
  for (const que of ["productos", "servicios"] as QueSeCarga[]) {
    resumenes[que] = await conAlcanceTenant(tenantId, (db) =>
      cargarCatalogo(db, tenantId, {
        carpeta,
        que,
        aplicar: escribir,
        pisar,
        crearFaltantes,
      })
    );
    mostrar(que, resumenes[que]);
  }

  // CÓMO QUEDA EL CONTEO DE «SIN CABYS», que es la pregunta que origina
  // todo esto.
  const sinCabys = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ productos: string; servicios: string }>(
      `SELECT (SELECT count(*)::text FROM inv_productos
                WHERE tenant_id = $1 AND activo AND codigo_cabys IS NULL) AS productos,
              (SELECT count(*)::text FROM inv_servicios
                WHERE tenant_id = $1 AND activo AND codigo_cabys IS NULL) AS servicios`,
      [tenantId]
    )
  );
  console.log(
    `\nSIN CABYS ${escribir ? "DESPUÉS DE LA CARGA" : "AHORA (la carga no se aplicó)"}: ` +
      `${sinCabys.rows[0].productos} productos, ${sinCabys.rows[0].servicios} servicios`
  );
  if (!escribir) {
    const quedarian =
      Number(sinCabys.rows[0].productos) -
      resumenes.productos.cambios.filter((c) => c.campo === "codigo_cabys").length;
    const quedarianSrv =
      Number(sinCabys.rows[0].servicios) -
      resumenes.servicios.cambios.filter((c) => c.campo === "codigo_cabys").length;
    console.log(
      `QUEDARÍAN SIN CABYS si se aplica: ~${Math.max(quedarian, 0)} productos, ` +
        `~${Math.max(quedarianSrv, 0)} servicios`
    );
    console.log(`\nEN SECO: no se escribió nada.`);
  } else {
    console.log(`\nCORRIDAS para deshacer: ${Object.values(resumenes).map((r) => r.corridaId).join(", ")}`);
  }

  await pool.end();
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
