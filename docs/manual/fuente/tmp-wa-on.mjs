import { abrirSesion, ir, reposo } from "./navegador.mjs";
const t = (s) => (s || "").replace(/\s+/g, " ").trim();
const A = await abrirSesion("admin", { alto: 1200 });
await ir(A.pagina, "/admin/clinica?tab=notificaciones");
await reposo(A.pagina, { ms: 3000 });
const nodo = A.pagina.locator("text=/Despachar avisos por WhatsApp/i").first();
await nodo.waitFor({ timeout: 30000 });
await nodo.evaluate((n) => n.scrollIntoView({ block: "center" }));
await A.pagina.waitForTimeout(800);
// El numero de la clinica, que la pantalla pide antes de encender.
const tel = A.pagina.locator('input[name="wa-numero"]').first();
await tel.waitFor({ timeout: 30000 });
await tel.fill("8812-3456");
// El interruptor del canal: la casilla que esta DENTRO del rotulo
// «Despachar avisos por WhatsApp», no la primera de la pantalla.
const caja = A.pagina
  .locator('label:has-text("Despachar avisos por WhatsApp") input[type="checkbox"]')
  .first();
console.log("checkbox antes:", await caja.isChecked());
if (!(await caja.isChecked())) await caja.check();
console.log("checkbox despues:", await caja.isChecked());
await A.pagina.locator("button", { hasText: /Guardar el número y el canal/i }).first().click();
await A.pagina.waitForTimeout(3000);
console.log("aviso:", t(await A.pagina.locator('[role="status"], [role="alert"]').allInnerTexts().then(x=>x.join(" | ")).catch(()=>"")));
await A.navegador.close();
