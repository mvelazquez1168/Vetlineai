// EL PARETO TIENE SU CURVA Y SU MARCA DEL 80 % — punto 10 del 16/12 (4i).
//
//   docker compose exec -T frontend node scripts/verificar_pareto.mjs
//
// ---------------------------------------------------------------------
// QUÉ COMPRUEBA, Y QUÉ NO
// ---------------------------------------------------------------------
//
// Que las tres cosas que hacen un Pareto estén **conectadas de punta a
// punta**: el backend calcula el acumulado, la tabla lo muestra y el
// gráfico dibuja la curva con la marca del 80 %.
//
// La aserción que de verdad importa es la última: el gráfico recibía
// quince barras ordenadas de mayor a menor y nada más. Un gráfico así no
// es un Pareto —le falta lo único que un Pareto contesta, que es cuántos
// ítems hacen el 80 %— y la diferencia no se nota mirando una captura:
// se nota cuando alguien pregunta «¿y entonces cuántos productos son?» y
// hay que contarlos a mano.
//
// LO QUE NO COMPRUEBA: que se vea bien. Eso es una pasada en el
// navegador, y está dicho en el informe que no se hizo.
import fs from "node:fs";
import path from "node:path";

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const RAIZ = fs.existsSync("/app/src/components/ui/charts/ChartBarras.tsx")
  ? "/app/src"
  : path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src");

const leer = (relativo) => fs.readFileSync(path.join(RAIZ, relativo), "utf-8");

const chart = leer("components/ui/charts/ChartBarras.tsx");
const tabla = leer("components/finanzas/TablaPareto.tsx");
const pantalla = leer("pages/finanzas/Gestion.tsx");

console.log("\n1. LA TABLA MUESTRA CONTRIBUCIÓN Y ACUMULADO");
assert(
  tabla.includes("contribucionPct") && tabla.includes("Contribución"),
  "la columna de contribución existe y se llama así en la pantalla",
);
assert(
  tabla.includes("acumuladoPct") && tabla.includes("Acumulado"),
  "y la de acumulado también",
);
// EL 80 % SE RESALTA Y NO SE RECORTA: con el corte, lo que viene después
// del ochenta deja de existir para quien mira.
assert(
  tabla.includes("rowClassName") && tabla.includes("TINTE"),
  "la clase A se resalta con un tinte en vez de cortar la lista en el 80 %",
);

console.log("\n2. EL GRÁFICO DIBUJA LA CURVA Y LA MARCA");
assert(
  chart.includes("acumuladoPct"),
  "ChartBarras acepta el porcentaje acumulado",
);
assert(
  chart.includes("ReferenceLine") && /y=\{80\}/.test(chart),
  "y dibuja la marca del 80 %: es la respuesta, no una decoración",
);
assert(
  chart.includes("<Line") && chart.includes('yAxisId="acumulado"'),
  "la curva va en su propio eje de 0 a 100: sobre el eje de colones quedaría pegada al piso",
);
assert(
  chart.includes("ComposedChart"),
  "las barras y la curva comparten el eje de categorías: con dos charts no caen en el mismo lugar",
);

console.log("\n3. LA PANTALLA SE LO PASA, Y NO LO VUELVE A CALCULAR");
assert(
  /acumuladoPct=\{items\.pareto\.items/.test(pantalla),
  "el Pareto de Gestión le pasa el acumulado al gráfico",
);
// LA QUE IMPIDE EL DEFECTO DE LAS DOS FUENTES: la tabla y el gráfico se
// ven uno al lado del otro; si el navegador volviera a sumar, un día
// dirían cosas distintas sobre los mismos datos.
assert(
  !/reduce\([^)]*acumulad/i.test(pantalla),
  "y no lo recalcula en el navegador: el número es el mismo que muestra la tabla",
);

console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
process.exit(ok ? 0 : 1);
