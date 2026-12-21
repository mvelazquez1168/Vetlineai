import { abrirSesion, cerrar, reposo } from "./navegador.mjs";
import { writeFileSync } from "node:fs";
const s = await abrirSesion("medico");
const p = s.pagina;
const out = [];
const volcar = async (t) => {
  const d = await p.evaluate(() => {
    const tx = (el) => (el.innerText || "").trim().replace(/\s+/g, " ");
    const u = (a) => [...new Set(a.filter((x) => x && x.length < 170))];
    const m = document.querySelector('[role="dialog"]') || document.querySelector("main") || document.body;
    return {
      enc: u([...m.querySelectorAll("h1,h2,h3,h4")].map(tx)),
      bot: u([...m.querySelectorAll("button")].map(tx)),
      lab: u([...m.querySelectorAll("label,th")].map(tx)),
      texto: tx(m).slice(0, 2600),
    };
  });
  out.push("\n##### " + t + "\nENC: " + d.enc.join(" | ") + "\nBOT: " + d.bot.join(" | ") + "\nCAMPOS: " + d.lab.join(" | ") + "\nTEXTO: " + d.texto + "\n");
};
await p.goto("http://localhost:5191/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c");
await reposo(p, { ms: 2500 });
const tab = p.locator("button").filter({ hasText: /^Atención actual$/ }).last();
await tab.evaluate((n) => n.scrollIntoView({ block: "center" }));
await tab.click();
await reposo(p, { ms: 2600 });
await volcar("Atención actual");
await cerrar(s);
writeFileSync("recorrido-atencion.txt", out.join("\n"), "utf8");
console.log("ok");
