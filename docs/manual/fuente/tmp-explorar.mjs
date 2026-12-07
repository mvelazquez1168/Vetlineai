import { abrirSesion, ir, reposo } from "./navegador.mjs";
const t = (s) => (s || "").replace(/\s+/g, " ").trim();
const rutas = process.argv.slice(3).map((r) => (r.startsWith("/") ? r : "/" + r));
const A = await abrirSesion(process.argv[2], { alto: 1100 });
for (const r of rutas) {
  await ir(A.pagina, r);
  await reposo(A.pagina, { ms: 2500 });
  console.log("\n########## " + r + "  ->  " + A.pagina.url());
  console.log("H1: " + t(await A.pagina.locator("h1").first().innerText().catch(() => "(sin h1)")));
  const tabs = await A.pagina.locator('[role="tab"], nav a, .tabs button').allInnerTexts().catch(() => []);
  if (tabs.length) console.log("PESTANAS: " + tabs.map(t).filter(Boolean).slice(0, 25).join(" | "));
  const txt = t(await A.pagina.locator("main").first().innerText().catch(() => ""));
  console.log("TEXTO: " + txt.slice(0, 3500));
}
const errs = A.errores.filter((e) => !e.includes("/admin/apariencia") && !e.includes("estado-suscripcion") && !e.includes("mi-correo"));
if (errs.length) console.log("\nERRORES: " + errs.slice(0, 8).join("\n  "));
await A.navegador.close();
