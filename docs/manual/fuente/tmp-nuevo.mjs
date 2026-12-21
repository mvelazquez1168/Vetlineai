import { abrirSesion, cerrar, ir, reposo } from "./navegador.mjs";
import { writeFileSync } from "node:fs";
const out = [];
const volcar = async (p, t) => {
  const d = await p.evaluate(() => {
    const tx = (el) => (el.innerText || "").trim().replace(/\s+/g, " ");
    const u = (a) => [...new Set(a.filter((x) => x && x.length < 160))];
    const m = document.querySelector('[role="dialog"]') || document.querySelector("main") || document.body;
    return {
      url: location.pathname + location.search,
      enc: u([...m.querySelectorAll("h1,h2,h3,h4")].map(tx)),
      bot: u([...m.querySelectorAll("button")].map(tx)),
      lab: u([...m.querySelectorAll("label,th")].map(tx)),
      sel: u([...m.querySelectorAll("select")].map((x) => [...x.options].map((o) => o.text).join(" / "))),
      texto: tx(m).slice(0, 1700),
    };
  });
  out.push("\n##### " + t + "  ->  " + d.url + "\nENC: " + d.enc.join(" | ") + "\nBOT: " + d.bot.join(" | ") + "\nCAMPOS: " + d.lab.join(" | ") + "\nSELECTS: " + d.sel.join(" || ") + "\nTEXTO: " + d.texto + "\n");
};
const RUTAS = [
  ["admin", "/admin/consultas-por-completar"],
  ["admin", "/admin/lo-que-se-enviaria"],
  ["admin", "/facturacion/emisor"],
  ["admin", "/facturacion"],
];
let s = null, quien = null;
for (const [rol, ruta] of RUTAS) {
  if (quien !== rol) { if (s) await cerrar(s); s = await abrirSesion(rol); quien = rol; }
  try { await ir(s.pagina, ruta); await reposo(s.pagina, { ms: 2200 }); await volcar(s.pagina, ruta); }
  catch (e) { out.push("\n##### " + ruta + " NO ABRE: " + String(e).slice(0, 150)); }
  console.log("ok", ruta);
}
await cerrar(s);
writeFileSync("recorrido-nuevo.txt", out.join("\n"), "utf8");
