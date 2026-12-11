// Diagnóstico de un solo uso: el reporte DIN-65 contra lo importado.
//   node dist/operacion/diagnosticoConsultasDigitalVet.js --archivo <ruta> --tenant <id|nombre>
// Solo lee. No escribe nada.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { leerTablaHtml } from "../migracion/lectores";

function arg(n: string): string | undefined {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const ruta = arg("archivo");
  const quien = arg("tenant");
  if (!ruta || !quien) {
    console.error("Faltan --archivo y --tenant");
    process.exit(1);
  }
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE id::text = $1 OR nombre = $1 OR slug = $1`,
    [quien]
  );
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre}`);

  const filas = leerTablaHtml(ruta, "consultas de Digital Vet");
  console.log(`\nFilas del archivo: ${filas.length}`);
  console.log(`Columnas: ${Object.keys(filas[0] ?? {}).join(" | ")}`);

  const clave = (f: Record<string, string>): string =>
    String(f.Id ?? f.id ?? f.ID ?? "").trim();
  const campo = (f: Record<string, string>, ...nombres: string[]): string => {
    for (const n of nombres) {
      for (const k of Object.keys(f)) {
        if (k.toLowerCase().replace(/\s+/g, "") === n.toLowerCase().replace(/\s+/g, "")) {
          return String(f[k] ?? "").trim();
        }
      }
    }
    return "";
  };

  const ids = filas.map(clave).filter(Boolean);
  console.log(`Con Id: ${ids.length}, distintos: ${new Set(ids).size}`);

  const conDetalle = filas.filter((f) => campo(f, "Detalle").length > 0).length;
  const largos = filas.map((f) => campo(f, "Detalle").length);
  console.log(`Con «Detalle»: ${conDetalle}  ·  más largo: ${Math.max(0, ...largos)} caracteres`);
  console.log(`Con diagnóstico: ${filas.filter((f) => campo(f, "DiagnosticoPresuntivo", "Diagnóstico Presuntivo").length > 0).length}`);
  console.log(`Con plan tx: ${filas.filter((f) => campo(f, "plantx", "plan tx", "Plan Tx").length > 0).length}`);
  console.log(`Con recomendaciones: ${filas.filter((f) => campo(f, "Recomendaciones").length > 0).length}`);
  console.log(`Con notas: ${filas.filter((f) => campo(f, "Notas").length > 0).length}`);

  // CON ALCANCE DE TENANT: la RLS esta forzada, y el `pool` pelado ve
  // cero filas. La primera version de este diagnostico dijo «0
  // atenciones importadas» con 4 354 en la base.
  const enBase = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ origen_id: string; n_anam: number; n_plan: number }>(
      `SELECT origen_id,
              length(COALESCE(anamnesis,'')) AS n_anam,
              length(COALESCE(plan_tratamiento,'')) AS n_plan
         FROM atenciones
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id IS NOT NULL`,
      [tenantId]
    )
  );
  const porId = new Map(enBase.rows.map((r) => [String(r.origen_id).trim(), r]));
  console.log(`\nEn la base: ${enBase.rows.length} atenciones importadas con origen_id`);

  const coinciden = ids.filter((i) => porId.has(i));
  const faltan = ids.filter((i) => !porId.has(i));
  const sobran = [...porId.keys()].filter((i) => !ids.includes(i));
  console.log(`  coinciden por Id ....... ${coinciden.length}`);
  console.log(`  faltan (crear) ......... ${faltan.length}`);
  console.log(`  en la base y no en el archivo: ${sobran.length}`);

  // De las que coinciden, cuántas tienen el campo en el archivo y vacío en la base.
  let aCompletar = 0;
  for (const f of filas) {
    const i = clave(f);
    const fila = porId.get(i);
    if (!fila) continue;
    const hayDetalle = campo(f, "Detalle").length > 0;
    const hayPlan = campo(f, "plantx", "plan tx", "Plan Tx").length > 0;
    if ((hayDetalle && Number(fila.n_anam) === 0) || (hayPlan && Number(fila.n_plan) === 0)) {
      aCompletar += 1;
    }
  }
  console.log(`  coinciden pero les falta contenido: ${aCompletar}`);

  // La de Sora, para mirarla de cerca.
  for (const id of ["1619", "1865", "5304"]) {
    const f = filas.find((x) => clave(x) === id);
    if (!f) {
      console.log(`\nId ${id}: NO está en el archivo`);
      continue;
    }
    console.log(`\nId ${id} — ${campo(f, "Mascota")} — ${campo(f, "Fecha")}`);
    console.log(`  motivo: ${campo(f, "MotivoConsulta", "Motivo Consulta").slice(0, 80)}`);
    console.log(`  detalle (${campo(f, "Detalle").length}): ${campo(f, "Detalle").slice(0, 160)}`);
    console.log(`  plan: ${campo(f, "plantx", "plan tx", "Plan Tx").slice(0, 80)}`);
  }
  await pool.end();
})().catch((e) => {
  console.error("ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
