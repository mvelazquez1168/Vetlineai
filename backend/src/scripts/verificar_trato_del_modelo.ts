// Verificador: LO QUE EL MODELO ESCRIBE VA DE USTED.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_trato_del_modelo.ts
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR Y NO SOLO EL DEL FRONTEND
// ---------------------------------------------------------------------
//
// Ya existe `verificar_trato_de_usted.mjs`, que revisa los textos
// ESCRITOS de la interfaz. No alcanza: la mitad de lo que el usuario
// lee no está escrito en el código, lo redacta el modelo, y lo que
// decide cómo suena es la instrucción que le damos.
//
// El 2 de diciembre, probando «¿Cómo está realmente el negocio?», el
// asesor contestó «podés», «revisá» y «tenías». No era un desliz del
// modelo: la instrucción decía, con todas las letras, «español
// rioplatense neutro, CON VOSEO». Tres agentes la tenían copiada.
//
// Esto revisa las instrucciones, que es donde está la causa.
import fs from "fs";
import path from "path";

const RAIZ = path.resolve(__dirname, "..");

/**
 * Las formas que delatan una instrucción de voseo.
 *
 * NO SE BUSCAN VERBOS SUELTOS en el prompt —un prompt dice «explicá»
 * dirigiéndose al modelo, y eso no lo lee nadie más—: lo que importa
 * es la instrucción SOBRE EL TONO de la respuesta.
 */
const PIDEN_VOSEO = [
  /rioplatense/i,
  /\bcon voseo\b/i,
  /\bvoseo\b(?!.*(nunca|jam[aá]s|sin|no\b))/i,
  /\btutea/i,
];

/** Y lo que tiene que estar en su lugar. */
const PIDEN_USTED = /trato de usted|tratando de usted|de usted, siempre|trata de usted/i;

/**
 * Los archivos que arman una instrucción para el modelo.
 *
 * Se detectan por su contenido y no por una lista escrita a mano: una
 * lista se queda vieja el día que alguien agrega un agente, y ese es
 * justamente el día en que vuelve el voseo.
 */
function archivosConPrompt(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    if (fs.statSync(p).isDirectory()) {
      if (e === "node_modules" || e === "migrations" || e === "scripts") continue;
      archivosConPrompt(p, acc);
      continue;
    }
    if (!e.endsWith(".ts")) continue;
    const texto = fs.readFileSync(p, "utf8");
    // Un prompt de sistema se reconoce porque le habla al modelo sobre
    // cómo responder.
    if (/FORMATO DE TU RESPUESTA|Respond[eé]s? |sos el |Sos un |eres el |SISTEMA:|systemPrompt/i.test(texto)) {
      acc.push(p);
    }
  }
  return acc;
}

let ok = true;
let total = 0;

function main(): void {
  const archivos = archivosConPrompt(path.join(RAIZ));
  console.log(`Archivos con instrucciones para el modelo: ${archivos.length}`);
  console.log("");

  const conVoseo: Array<{ archivo: string; linea: number; texto: string }> = [];

  for (const archivo of archivos) {
    const lineas = fs.readFileSync(archivo, "utf8").split("\n");
    for (let i = 0; i < lineas.length; i += 1) {
      const l = lineas[i];
      // El comentario que EXPLICA por qué no hay voseo no es una
      // instrucción de voseo.
      if (l.trimStart().startsWith("//") || l.trimStart().startsWith("*")) continue;
      if (PIDEN_USTED.test(l)) continue;
      if (PIDEN_VOSEO.some((re) => re.test(l))) {
        conVoseo.push({
          archivo: path.relative(RAIZ, archivo).replace(/\\/g, "/"),
          linea: i + 1,
          texto: l.trim().slice(0, 100),
        });
      }
    }
  }

  total += 1;
  if (conVoseo.length > 0) {
    ok = false;
    console.log("[FALLO] Hay instrucciones que le piden al modelo que vosee:");
    for (const c of conVoseo) console.log(`  · ${c.archivo}:${c.linea} — ${c.texto}`);
    console.log("");
    console.log("Quien lee la respuesta es el dueño de una clínica de Costa Rica, y todo el");
    console.log("producto lo trata de usted. Una respuesta que lo tutea suena a otro sistema.");
  } else {
    console.log("[OK] Ninguna instrucción pide voseo.");
  }

  // Y al revés: los agentes que le hablan al usuario TIENEN que decir
  // de usted. Que no pidan voseo no alcanza: sin instrucción, el
  // modelo elige.
  const QUE_HABLAN_AL_USUARIO = [
    "asesor/asesor.ts",
    "asesor/resumenDia.ts",
    "ayuda/agenteAyuda.ts",
  ];
  for (const rel of QUE_HABLAN_AL_USUARIO) {
    total += 1;
    const ruta = path.join(RAIZ, rel);
    if (!fs.existsSync(ruta)) {
      console.log(`[FALLO] No existe ${rel}: ¿se renombró? La lista quedó vieja.`);
      ok = false;
      continue;
    }
    const texto = fs.readFileSync(ruta, "utf8");
    const pide = PIDEN_USTED.test(texto);
    console.log(`[${pide ? "OK" : "FALLO"}] ${rel} le pide al modelo que trate de usted`);
    if (!pide) ok = false;
  }

  console.log("");
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

main();
