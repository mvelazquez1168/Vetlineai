// ---------------------------------------------------------------------
// LA REVISION DE LENGUAJE DEL MANUAL
//
// El prompt pide buscar «terminos tecnicos sin explicar y jerga de
// desarrollo». Hacerlo leyendo cincuenta capitulos una vez sirve para
// esa vez; hacerlo con un guion sirve tambien para el capitulo que se
// escriba el mes que viene.
//
// Busca tres cosas:
//
//   1. JERGA DE DESARROLLO — palabras que no tienen nada que hacer en
//      un manual para una veterinaria o una recepcionista.
//   2. TERMINOS QUE EXIGEN GLOSARIO — los fiscales y financieros, que
//      el prompt obliga a explicar y enlazar. Se avisa cuando un
//      capitulo usa uno y NO lo marca ni una vez.
//   3. TUTEO — el manual trata de usted. El sistema a veces tutea, asi
//      que las citas textuales estan exceptuadas.
//
// LO QUE SE CITA DE LA PANTALLA NO CUENTA. Un capitulo que explica que
// la auditoria muestra «POST /api/...» TIENE que escribir eso: lo que
// se revisa es el texto del manual, no lo que el manual cita. Por eso
// se saltan las lineas entre comillas angulares, las de bloque de cita
// y lo que va entre acentos graves.
//
//   node fuente/revisar-lenguaje.mjs
// ---------------------------------------------------------------------
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const DIR = join(AQUI, "contenido");

const JERGA = [
  "tenant", "endpoint", "backend", "frontend", "base de datos", "uuid", "token",
  "json", "sql", "commit", "repositorio", "componente", "query", "deploy",
  "hook", "props", "modal", "dashboard", "login", "logout", "click", "checkbox",
  "dropdown", "tooltip", "upload", "download", "cache", "browser", "default",
  "setup", "script", "debug", "stack", "framework", "middleware", "payload",
  "parsear", "renderizar", "migración de datos", "schema", "foreign key",
];

// Los que el prompt obliga a explicar y enlazar al glosario.
const EXIGEN_GLOSARIO = [
  "margen", "margen de contribución", "iva", "cabys", "consecutivo",
  "nota de crédito", "comprobante electrónico", "arqueo", "kárdex",
  "costo promedio", "línea de negocio", "pasivo", "devengado",
  "cuenta por cobrar", "cuenta corriente", "anticipo", "saldo", "lote",
  "existencia", "medio de pago",
];

const TUTEO = /\b(tenés|podés|querés|hacé|debés|tu clínica|tus clientes|tu cuenta|tus datos)\b/i;

/** Quita lo que es cita de pantalla, codigo o nombre de archivo. */
function limpiar(linea) {
  return linea
    .replace(/«[^»]*»/g, " ")        // cita textual de la pantalla
    .replace(/`[^`]*`/g, " ")        // codigo o texto literal
    .replace(/\{\{[^}]*\}\}/g, " ")  // capturas, esquemas, teclas
    .replace(/\]\([^)]*\)/g, " ");   // destino de un enlace
}

const archivos = readdirSync(DIR)
  // La plantilla no es un capitulo: es el molde para escribir uno.
  .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
  .sort();

let problemas = 0;
const faltaGlosario = [];

for (const f of archivos) {
  const texto = readFileSync(join(DIR, f), "utf8");
  const lineas = texto.split("\n");
  let enCita = false;

  lineas.forEach((cruda, i) => {
    const t = cruda.trim();
    if (t.startsWith(">")) return;      // bloque de cita: es de la pantalla
    if (t.startsWith("<!--")) return;
    if (/^(id|titulo|icono|resumen|bajada|origen|modulo):/.test(t)) return;
    const l = limpiar(cruda);

    for (const j of JERGA) {
      const re = new RegExp("(?<![\\w-])" + j.replace(/ /g, "\\s+") + "(?![\\w-])", "i");
      if (re.test(l)) {
        console.log(`  JERGA   ${f}:${i + 1}  «${j}»`);
        console.log(`          ${t.slice(0, 110)}`);
        problemas += 1;
      }
    }
    if (TUTEO.test(l)) {
      console.log(`  TUTEO   ${f}:${i + 1}`);
      console.log(`          ${t.slice(0, 110)}`);
      problemas += 1;
    }
  });

  if (f === "glosario.md") continue;
  const plano = texto.toLowerCase();
  // Para el conteo por capitulo se descartan tambien los bloques de
  // cita: lo que dice la pantalla es de la pantalla.
  const sinCitas = limpiar(
    texto
      .split("\n")
      // Fuera las citas y los titulos (que son nombres de pantalla).
      .filter((l) => !l.trim().startsWith(">") && !l.trim().startsWith("#"))
      .join("\n")
      // Y lo que ya esta marcado: [[tarifa de IVA]] explica IVA.
      .replace(/\[\[[^\]]*\]\]/g, " ")
  );
  for (const termino of EXIGEN_GLOSARIO) {
    const usa = new RegExp("(?<![\\w-])" + termino + "(?![\\w-])", "i").test(sinCitas);
    // UN ENLACE AL CAPITULO TAMBIEN EXPLICA: «[anticipo](cap:caja)»
    // manda al lugar donde esta contado, y exigirle ademas la marca
    // del glosario seria pedir dos enlaces en la misma palabra.
    const marcado =
      plano.includes("[[" + termino) ||
      plano.includes("|" + termino + "]]") ||
      plano.includes("[" + termino + "](");
    if (usa && !marcado) faltaGlosario.push(`${f}  «${termino}»`);
  }
}

if (faltaGlosario.length) {
  console.log("\nTERMINOS QUE EL CAPITULO USA Y NUNCA ENLAZA AL GLOSARIO:");
  for (const x of faltaGlosario) console.log("  " + x);
}

console.log(
  "\n" +
    (problemas === 0 ? "Sin jerga de desarrollo ni tuteo." : problemas + " problema(s) de lenguaje.") +
    (faltaGlosario.length ? "  " + faltaGlosario.length + " termino(s) sin enlazar." : "")
);
