// ---------------------------------------------------------------------
// LO IMPORTADO NO SE LEE COMO «NO EVALUADO» — pedido del 10 de diciembre
// ---------------------------------------------------------------------
//
// «En la vista completa de lo importado, las secciones vacías se ocultan
// o se marcan como "no se registró en Digital Vet". Nunca como "no
// evaluado".»
//
// La diferencia no es de redacción. «No evaluado» es una afirmación
// clínica: alguien miró ese sistema y decidió no evaluarlo. Una consulta
// de 2021 traída de otro sistema no permite afirmar eso: lo único que se
// sabe es que el archivo no trajo el dato.
//
// Esto se verifica sobre el TEXTO del componente y no en el navegador a
// propósito: el defecto es una cadena fija, y una cadena fija se defiende
// leyéndola. La pasada visual la hace el navegador aparte.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";

const RESUMEN = "src/components/expediente/ResumenDeLaConsulta.tsx";
const fuente = readFileSync(RESUMEN, "utf8");
let fallas = 0;

function afirmar(condicion, que, detalle) {
  if (condicion) {
    console.log(`  ✓ ${que}`);
  } else {
    fallas += 1;
    console.log(`  ✗ ${que}${detalle === undefined ? "" : ` — ${JSON.stringify(detalle)}`}`);
  }
}

console.log("La atención importada no dice «no evaluado»");

// 1. «no evaluado» sigue existiendo —es correcto para una atención de
//    esta clínica— pero NUNCA suelto: siempre detrás de la condición.
const sueltos = [...fuente.matchAll(/"no evaluado"/g)];
afirmar(sueltos.length > 0, "la etiqueta «no evaluado» sigue estando para lo propio");
afirmar(
  /sinDatoDelSistema \? noSeRegistro : "no evaluado"/.test(fuente),
  "y está detrás de la condición de origen, no suelta"
);

// 2. El texto de lo importado es el que pidió Miguel.
afirmar(
  /No se registró en \$\{/.test(fuente),
  "el texto de lo que no vino es «No se registró en …»"
);
afirmar(
  /"Sin evaluar: "/.test(fuente) && /\$\{noSeRegistro\}: /.test(fuente),
  "la línea agrupada también cambia según el origen"
);

// 3. La etiqueta nombra el sistema, y en la demostración no.
//
// SE MIDE LA PROPIEDAD, NO EL LITERAL. Esto decía
// `c.origenSistema === "digital_vet"` y fijaba la forma exacta de una
// comparación: el día que esa decisión se mudó a `etiquetaDeOrigen`
// —para que la línea de tiempo y la ficha no tuvieran tres copias de
// la misma regla— el verificador falló sin que nada se hubiera roto.
// Lo que importa es que la pantalla pregunte por el nombre a la fuente
// única y que esa fuente conozca Digital Vet y calle en la demo.
const fuenteDelOrigen = readFileSync("src/lib/origenDeLosDatos.ts", "utf8");
afirmar(
  /etiquetaDeOrigen\(/.test(fuente),
  "la pantalla pide el nombre del sistema a la fuente única"
);
afirmar(
  /digital_vet:\s*"Digital Vet"/.test(fuenteDelOrigen),
  "y esa fuente dice «Digital Vet» cuando el origen es digital_vet"
);
afirmar(
  /esDemostracion\)\s*return null/.test(fuenteDelOrigen),
  "y en la clínica de demostración no nombra ningún sistema"
);
afirmar(
  /user\?\.esDemostracion/.test(fuente),
  "la pantalla le pasa si está en la demostración"
);

// 4. Ninguna sección vacía ocupa lugar: la nota va UNA vez al pie.
afirmar(
  /noTrajoElSistema/.test(fuente) && /completa && sinDatoDelSistema/.test(fuente),
  "lo que no trajo el sistema se dice una sola vez, y solo en la vista completa"
);
afirmar(
  !/sin registrar/i.test(fuente),
  "y no aparece ningún «sin registrar» repetido"
);

if (fallas > 0) {
  console.log(`\n✗ atencion-importada: ${fallas} fallas`);
  process.exit(1);
}
console.log("\n✓ atencion-importada: TODO OK");
