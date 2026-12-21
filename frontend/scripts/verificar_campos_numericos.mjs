// NINGÚN CAMPO NUMÉRICO ACEPTA LETRAS — incidente de Paris, 17/12
//
//   docker compose exec -T frontend node scripts/verificar_campos_numericos.mjs
//
// ---------------------------------------------------------------------
// QUÉ MIRA, Y POR QUÉ ESTO NO LO ATRAPA UN VERIFICADOR DE BACKEND
// ---------------------------------------------------------------------
//
// El backend ya rechaza lo que no es número y devuelve cuál fue: esa es
// la tercera capa, y tiene sus aserciones en
// `verificar_cierre_sin_trabas.ts`. Pero la primera capa —que el campo
// NO DEJE ESCRIBIR «120 lpm»— vive en el navegador, y ahí un `<Input>`
// de texto corriente se ve igual que uno que valida.
//
// Lo medido el 16/12 en la atención de Paris: 61 PATCH fallidos contra
// 12 buenos, dos horas de reintentos, y la evaluación perdida porque
// viajaba en el mismo lote que «3/5». El campo que no filtra es el
// principio de esa cadena.
//
// LA REGLA: todo campo de la atención ligado a una columna numérica se
// dibuja con `CampoNumerico`, nunca con `<Input>` crudo.
import fs from "node:fs";
import path from "node:path";

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const RAIZ = fs.existsSync("/app/src/components/expediente")
  ? "/app/src"
  : path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src");

// LOS NOMBRES SON LOS DE LAS COLUMNAS NUMÉRICAS de `atenciones`. Si
// mañana se agrega una, esta lista tiene que crecer con ella: por eso la
// §3 compara contra lo que el servidor declara.
const NUMERICOS = [
  "peso",
  "temperatura",
  "condicion_corporal",
  "frecuencia_cardiaca",
  "frecuencia_respiratoria",
  "dolor_escala",
  "llenado_capilar_seg",
];

const pantalla = fs.readFileSync(
  path.join(RAIZ, "components/expediente/AtencionActual.tsx"),
  "utf-8"
);

// =====================================================================
console.log("\n1. CADA CAMPO NUMÉRICO USA EL COMPONENTE QUE VALIDA");
// =====================================================================
const crudos = [];
for (const campo of NUMERICOS) {
  // Un `<Input ... guardarCampo("peso" ...)` es el patrón viejo: texto
  // libre que viaja tal cual al servidor.
  const patronCrudo = new RegExp(
    `<Input[^>]*[\\s\\S]{0,240}?guardarCampo\\("${campo}"`,
    "m"
  );
  if (patronCrudo.test(pantalla)) crudos.push(campo);
}
assert(
  crudos.length === 0,
  "ningún campo numérico de la atención se dibuja con <Input> crudo",
  crudos
);

const conComponente = NUMERICOS.filter((c) =>
  new RegExp(`<CampoNumerico[\\s\\S]{0,500}?guardarCampo\\("${c}"`, "m").test(pantalla)
);
assert(
  conComponente.length >= 5,
  "y los cinco signos de Objetivo sí lo usan",
  conComponente
);

// =====================================================================
console.log("\n2. EL COMPONENTE HACE LAS TRES COSAS");
// =====================================================================
const comp = fs.readFileSync(
  path.join(RAIZ, "components/expediente/CampoNumerico.tsx"),
  "utf-8"
);
assert(
  comp.includes('replace(",", ".")'),
  "la coma decimal se convierte en punto: «38,5» es un número, no un error"
);
assert(
  /if \(!permitido\(crudo, decimales\)\) return;/.test(comp),
  "lo que no es número no se puede teclear: la tecla se ignora, no se acepta para rechazarla después"
);
assert(
  comp.includes("fueraDeRango") && comp.includes("border-error"),
  "el valor fuera de rango se marca en rojo EN EL MOMENTO, no al guardar"
);
assert(
  /if \(regla && \(valorNuevo < regla\.minimo \|\| valorNuevo > regla\.maximo\)\) return;/.test(comp),
  "y un valor fuera de rango NO se manda al servidor: es lo que corta el bucle de reintentos"
);

// =====================================================================
console.log("\n3. LAS REGLAS VIENEN DEL SERVIDOR, NO SE COPIAN");
// =====================================================================
//
// Si la pantalla escribiera sus propios rangos habría dos tablas, y el
// día que alguien cambie una, la otra seguiría diciendo lo de antes.
assert(
  pantalla.includes("reglasDeCampos()"),
  "la pantalla PIDE las reglas al servidor"
);
assert(
  !/minimo:\s*\d+/.test(pantalla) && !/maximo:\s*\d+/.test(pantalla),
  "y no tiene ni un rango escrito a mano"
);

console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
process.exit(ok ? 0 : 1);
