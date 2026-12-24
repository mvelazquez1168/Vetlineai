// BAJAR EL PRECIO EN CAJA TIENE QUE PODER GUARDARSE
//
//   node scripts/verificar_editor_de_linea.mjs
//
// Entra en `npm run build`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El 2026-12-24, con el permiso `caja.precio_editar` recién dado a
// recepción, Medicavet Pruebas reportó que al bajar el precio por
// debajo del catálogo **«Guardar» no guardaba**. Tres causas:
//
// 1. el selector de motivo vivía dentro de `{puedeDescontar && …}`, y
//    recepción no tiene `caja.descuento`: la rebaja exigía un motivo
//    que la pantalla no ofrecía;
// 2. el modal comparaba el precio nuevo contra el de la LÍNEA y el
//    servidor contra el del CATÁLOGO, así que la vista previa decía una
//    cosa y el guardado hacía otra;
// 3. pasarse del tope moría en un error sin salida, cuando lo que esa
//    persona necesita es poder pedir la aprobación.
//
// Las tres son invisibles para quien tiene permiso de descontar, que es
// con quien se probó cuando se construyó. Por eso un verificador.
import { readFileSync } from "node:fs";

const ARCHIVO = "src/components/ventas/EditorDeLinea.tsx";
const fuente = readFileSync(ARCHIVO, "utf8");

/** El archivo sin comentarios: lo que de verdad corre. */
const codigo = fuente
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .filter((l) => !l.trim().startsWith("//"))
  .join("\n");

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`  ${cond ? "OK  " : "FALLO"} ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

console.log("Editar una línea en caja: que bajar el precio se pueda guardar\n");

// --- 1. El motivo, disponible cuando hay rebaja ----------------------
assert(
  /\{\(puedeDescontar \|\| hayRebaja\) &&/.test(codigo),
  "el motivo se ofrece cuando hay rebaja, aunque la persona no tenga el permiso de descontar"
);
// Lo que queda detrás de «puedeDescontar» a secas: tiene que ser el
// campo de descuento escrito a mano, y NADA MÁS. El motivo ahí adentro
// era el defecto.
const bloqueSoloDescontar = (() => {
  const i = codigo.indexOf("{puedeDescontar && (");
  if (i < 0) return "";
  const fin = codigo.indexOf(")}", i);
  return fin < 0 ? codigo.slice(i) : codigo.slice(i, fin);
})();
assert(
  bloqueSoloDescontar.includes('name="descuentoLinea"'),
  "el campo de descuento a mano sigue pidiendo su propio permiso"
);
assert(
  !bloqueSoloDescontar.includes('name="motivoLinea"'),
  "y el motivo YA NO está encerrado ahí adentro: así era imposible de elegir sin ese permiso"
);

// --- 2. La referencia es el catálogo, no la línea --------------------
assert(
  !/n\(precio\)\s*<\s*Number\(cargo\.precio_unitario\)/.test(codigo),
  "la rebaja NO se calcula contra el precio de la línea: la referencia es el catálogo"
);
assert(
  /vistaPreviaCargo\(/.test(codigo),
  "el cálculo lo hace el servidor, con la misma función que después guarda"
);
assert(
  /previa\.precioLista/.test(codigo),
  "y el precio de catálogo se muestra, para que quien cobra sepa desde dónde baja"
);

// --- 3. Un freno siempre ofrece una salida ---------------------------
assert(
  /sobre_el_tope/.test(codigo) && /solicitarAprobacion\(/.test(codigo),
  "pasarse del tope ofrece PEDIR LA APROBACIÓN, no un error sin salida"
);
assert(
  /falta_motivo/.test(codigo),
  "y la falta de motivo se nombra como tal, porque se resuelve en el mismo modal"
);
assert(
  /e instanceof ApiError/.test(codigo) && /bloqueo/.test(codigo),
  "el 409 del guardado se lee con su cuerpo: ahí vienen el tope y lo pedido"
);

// --- 4. El freno se lee mientras se decide ---------------------------
assert(
  /setBloqueo\(/.test(codigo),
  "el freno vive en el estado y no en un aviso que se va solo: hay que poder leerlo mientras se decide"
);

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} comprobaciones`);
process.exit(ok ? 0 : 1);
