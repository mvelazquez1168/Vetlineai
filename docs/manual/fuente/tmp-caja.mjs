import { abrirSesion, cerrar, ir, reposo } from "./navegador.mjs";
import { writeFileSync } from "node:fs";
const out = [];
const volcar = async (p, t) => {
  const d = await p.evaluate(() => {
    const tx = (el) => (el.innerText || "").trim().replace(/\s+/g, " ");
    const u = (a) => [...new Set(a.filter((x) => x && x.length < 170))];
    const m = document.querySelector('[role="dialog"]') || document.querySelector("main") || document.body;
    return {
      url: location.pathname + location.search,
      enc: u([...m.querySelectorAll("h1,h2,h3,h4")].map(tx)),
      bot: u([...m.querySelectorAll("button")].map(tx)),
      lab: u([...m.querySelectorAll("label,th")].map(tx)),
      texto: tx(m).slice(0, 2200),
    };
  });
  out.push("\n##### " + t + " -> " + d.url + "\nENC: " + d.enc.join(" | ") + "\nBOT: " + d.bot.join(" | ") + "\nCAMPOS: " + d.lab.join(" | ") + "\nTEXTO: " + d.texto + "\n");
};
const s = await abrirSesion("caja");
const p = s.pagina;
for (const r of ["/caja", "/caja?tab=dia", "/caja?tab=arqueo"]) {
  try { await ir(p, r); await reposo(p, { ms: 2200 }); await volcar(p, r); console.log("ok", r); }
  catch (e) { out.push("\n##### " + r + " FALLA: " + String(e).slice(0, 120)); }
}
await cerrar(s);
writeFileSync("recorrido-caja.txt", out.join("\n"), "utf8");
