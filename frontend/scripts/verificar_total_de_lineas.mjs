// ---------------------------------------------------------------------
// REGISTRAR UNA COMPRA: ORDEN, FOCO Y TOTAL — punto 6 del 14/12
// ---------------------------------------------------------------------
//
// Dos clases de aserción, a propósito:
//
//  1. **La aritmética se EJECUTA.** `lib/totalDeLineas.ts` se transpila
//     con esbuild y se corre con números reales. Un verificador que
//     vuelve a escribir la cuenta no verifica la cuenta: comprueba que
//     dos copias coincidan, y las dos pueden estar mal igual.
//  2. **La pantalla se lee como texto**, que es lo único posible sin un
//     navegador. Por eso cada aserción de pantalla mira una propiedad
//     --la línea nueva va al principio del arreglo, el `name` lleva la
//     clave y no el índice-- y no un literal cualquiera.
//
// Lo que NO se verifica acá y queda dicho: que el cursor efectivamente
// caiga en «Cantidad» al agregar. Eso necesita un navegador y está
// anotado en el informe como no verificado.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";
import { build } from "esbuild";

let fallas = 0;
function ok(condicion, que, detalle) {
  console.log(`  ${condicion ? "✓" : "✗"} ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  if (!condicion) fallas += 1;
}

console.log("\nRegistrar una compra: el total, el orden y el foco\n");

// --- 1. la aritmética, ejecutada de verdad ---------------------------
const paquete = await build({
  entryPoints: ["src/lib/totalDeLineas.ts"],
  bundle: true,
  format: "esm",
  write: false,
  platform: "neutral",
});
const modulo = await import(
  `data:text/javascript;base64,${Buffer.from(paquete.outputFiles[0].text).toString("base64")}`
);
const { totalDeLineas } = modulo;

console.log("  La suma:");
{
  const r = totalDeLineas([
    { cantidad: "3", costo: "1500" },
    { cantidad: "2", costo: "250.5" },
  ]);
  ok(
    r.unidades === 5 && r.monto === 5001 && r.conCosto === 2,
    "    suma unidades y monto por separado",
    `${r.unidades} u · ₡${r.monto}`
  );
}
{
  // UN CAMPO A MEDIO ESCRIBIR NO ROMPE EL TOTAL. Es el estado normal
  // mientras se teclea; un NaN propagado deja la pantalla sin decir nada
  // por una tecla.
  const r = totalDeLineas([
    { cantidad: "1.", costo: "" },
    { cantidad: "-", costo: "abc" },
    { cantidad: "4", costo: "100" },
  ]);
  ok(
    r.unidades === 5 && r.monto === 400,
    "    un campo a medio escribir cuenta como cero, no deja el total en NaN",
    `${r.unidades} u · ₡${r.monto}`
  );
}
{
  // LA COMA DECIMAL. En Costa Rica se teclea «1,5» tanto como «1.5», y
  // Number("1,5") es NaN.
  const r = totalDeLineas([{ cantidad: "1,5", costo: "1000" }]);
  ok(r.unidades === 1.5 && r.monto === 1500, "    la coma decimal se acepta", `₡${r.monto}`);
}
{
  // EL MONTO INCOMPLETO SE PUEDE DETECTAR. `conCosto` menor que la
  // cantidad de líneas es lo que la pantalla usa para avisar que el
  // total suma solo parte: un monto que parece el total y no lo es es
  // peor que no mostrarlo.
  const r = totalDeLineas([
    { cantidad: "1", costo: "100" },
    { cantidad: "1", costo: "" },
  ]);
  ok(
    r.conCosto === 1 && r.monto === 100,
    "    y se sabe cuándo el monto suma solo parte de las líneas",
    `${r.conCosto} de 2 con costo`
  );
}
{
  // EL REDONDEO ES DEL TOTAL, no de cada línea: redondear una por una
  // acumula el error y con quince líneas la diferencia se ve.
  const r = totalDeLineas(Array.from({ length: 3 }, () => ({ cantidad: "1", costo: "0.005" })));
  ok(r.monto === 0.02, "    redondea el total, no cada línea", `₡${r.monto}`);
}

console.log("");

// --- 2. la pantalla ---------------------------------------------------
const sinComentarios = (t) =>
  t.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const compras = sinComentarios(readFileSync("src/pages/inventario/Compras.tsx", "utf8"));

console.log("  La pantalla de compras:");
// LA LÍNEA NUEVA VA PRIMERO. Se mira la propiedad --el objeto nuevo
// antes del spread-- y no un literal: `[{ clave, … }, ...c.lineas]`
// contra `[...c.lineas, { … }]`.
ok(
  /lineas: \[\s*\{[\s\S]*?\},\s*\.\.\.c\.lineas,\s*\]/.test(compras),
  "    la línea nueva entra ARRIBA en la compra directa, no al final",
  /\.\.\.c\.lineas,\s*\{/.test(compras) ? "sigue entrando al final" : "arriba"
);
ok(
  /lineas: \[\s*\{[\s\S]*?\},\s*\.\.\.o\.lineas,\s*\]/.test(compras),
  "    y también en la orden de compra"
);
ok(
  (compras.match(/name=\{`linea-\$\{l\.clave\}-\$\{campo\}`\}/g) ?? []).length === 1 &&
    /name=\{`orden-\$\{l\.clave\}-cantidad`\}/.test(compras),
  "    el name de cada campo lleva la CLAVE de la línea, no su posición",
  "con la línea nueva arriba, el índice ya no identifica nada"
);
ok(
  !/name=\{`linea-\$\{i\}-/.test(compras) && !/name=\{`cantidad-\$\{i\}`\}/.test(compras),
  "    y no quedó ningún campo nombrado por índice"
);
ok(
  (compras.match(/key=\{l\.clave\}/g) ?? []).length === 2,
  "    el key de la fila es la clave: con el índice, React rehace cada fila y se pierde el foco",
  (compras.match(/key=\{l\.clave\}/g) ?? []).length
);
ok(
  /\[name="linea-\$\{clave\}-cantidad"\]/.test(compras) &&
    /\[name="orden-\$\{clave\}-cantidad"\]/.test(compras),
  "    el foco se pone en Cantidad de la línea recién agregada, en las dos pantallas"
);
ok(
  (compras.match(/querySelector<HTMLInputElement>\('\[name="buscar-producto-compra"\]'\)/g) ?? [])
    .length >= 3,
  "    Enter vuelve al buscador, para seguir cargando el tiquete sin el mouse",
  (compras.match(/buscar-producto-compra/g) ?? []).length
);
ok(
  /lineaNueva === l\.clave/.test(compras),
  "    la línea recién agregada queda resaltada"
);
ok(
  /vencimiento: ""/.test(compras) && !/vencimiento: hoy/.test(compras),
  "    «Vence» nace VACÍO, nunca con la fecha de hoy"
);
ok(
  /l\.vencimiento !== "" && l\.vencimiento < compraDirecta\.fecha/.test(compras) &&
    /window\.confirm/.test(compras),
  "    y un vencimiento anterior al documento avisa antes de registrar, sin bloquear",
  "casi siempre es un año mal tecleado"
);
ok(
  (compras.match(/<ResumenDeLineas lineas=/g) ?? []).length === 2,
  "    el total va arriba en las dos pantallas de compras, sin bajar",
  (compras.match(/<ResumenDeLineas/g) ?? []).length
);

console.log("");
console.log("  Un solo cálculo del total:");
// EL CÁLCULO NO SE COPIA. Si una pantalla vuelve a escribir la suma,
// son dos respuestas a la misma pregunta.
const resumen = readFileSync("src/components/inventario/ResumenDeLineas.tsx", "utf8");
ok(
  /from "\.\.\/\.\.\/lib\/totalDeLineas"/.test(resumen) && !/let monto = 0/.test(resumen),
  "    el componente usa la función compartida y no tiene su propia suma"
);
const presupuesto = sinComentarios(readFileSync("src/pages/ventas/PresupuestoNuevo.tsx", "utf8"));
ok(
  /plural\(lineas\.length, "línea", "líneas"\)/.test(presupuesto) &&
    (presupuesto.match(/formatearMonto\(total\)/g) ?? []).length === 2,
  "    el presupuesto muestra el total ARRIBA además de al pie",
  "con diez líneas, el del pie queda fuera de la pantalla"
);

console.log("");
if (fallas > 0) {
  console.log(`HAY ${fallas} FALLA(S).`);
  process.exit(1);
}
console.log("TODO OK.");
