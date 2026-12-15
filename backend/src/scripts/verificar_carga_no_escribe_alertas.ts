// ---------------------------------------------------------------------
// LA CARGA DE DIGITAL VET NO ESCRIBE EN «ALERTA DE MANEJO»
// Defecto reportado por Miguel el 14/12/2026. Bali, N.º 2148.
// ---------------------------------------------------------------------
//
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_carga_no_escribe_alertas.ts
//
// Sin `--transpile-only`.
//
// ---------------------------------------------------------------------
// EL DEFECTO
// ---------------------------------------------------------------------
//
// `cargarMedicavetCompleto.ts` escribía «[Digital Vet] Tamaño: MEDIANO»
// en `pacientes.alerta_manejo`, y la ficha dibuja ese campo como franja
// ROJA de «Alerta de manejo». Medido en producción: **1 257 mascotas**
// migradas con una alerta de manejo que decía el tamaño del animal.
//
// La decisión de mandarlo ahí fue mía y el razonamiento estaba a medias:
// «no hacen falta seis columnas» era cierto; «entonces reuso una que ya
// se muestra» no, porque ignoraba **cómo** se muestra.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR Y NO UNA ASERCIÓN EN `verificar_migracion_dv`
// ---------------------------------------------------------------------
//
// Lo intenté ahí primero y no servía: **hay dos cargadores**.
// `verificar_migracion_dv.ts` ejercita `migracion/etapa1.ts`, que NUNCA
// escribió `alerta_manejo` —lo comprobé—, así que la aserción pasaba sin
// probar nada. El que tenía el defecto es
// `operacion/cargarMedicavetCompleto.ts`, y **no tenía verificador**.
//
// Una aserción que pasa en el arnés equivocado es peor que ninguna:
// queda en verde y da por cubierto un camino que nadie toca.
//
// ---------------------------------------------------------------------
// SE PRUEBA LA FUNCIÓN QUE ARMA LA FILA, no una carga entera
// ---------------------------------------------------------------------
//
// `camposDe()` es el punto donde se decide qué columna recibe cada dato.
// Llamarla con una fila de Digital Vet y mirar lo que devuelve prueba
// exactamente la decisión, sin levantar una carga de 1 500 mascotas. Y la
// aserción que vale para mañana es la **estructural**: el objeto no puede
// tener siquiera una clave `alerta_manejo`, así que nadie la puede volver
// a llenar sin que esto falle.
// ---------------------------------------------------------------------

import { camposDeLaFichaParaPrueba } from "../operacion/cargarMedicavetCompleto";

let ok = true;
let total = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  total += 1;
  console.log(
    `[${condicion ? "OK" : "FALLA"}] ${que}${detalle === undefined ? "" : ` ${JSON.stringify(detalle)}`}`
  );
  if (!condicion) ok = false;
}

function main() {
  // La fila tal como la lee el cargador del export de Digital Vet: las
  // claves son los encabezados de la planilla.
  const fila = {
    expediente: "2148",
    "nombre mascota": "Bali",
    Especie: "",
    Raza: "Pointer",
    Sexo: "M",
    Altura: "MEDIANO",
    "caracteristicas especiales": "Come hígado, pollito y lo que quiera comer",
  };

  console.log("\n1. El tamaño y las características van a NOTAS");
  const campos = camposDeLaFichaParaPrueba(fila) as unknown as Record<string, unknown>;
  assert(
    typeof campos.notas === "string" && campos.notas.includes("[Digital Vet]"),
    "la nota se arma con su marcador",
    campos.notas
  );
  assert(
    String(campos.notas).includes("Tamaño: MEDIANO"),
    "el tamaño está en la nota",
    campos.notas
  );
  assert(
    String(campos.notas).includes("Come hígado"),
    "y las características especiales también"
  );

  console.log("\n2. Y NO a la alerta de manejo");
  // LA ASERCIÓN ESTRUCTURAL, que es la que sirve en marzo: no alcanza con
  // que hoy esté vacía, la clave no puede existir.
  assert(
    !("alerta_manejo" in campos),
    "el objeto que la carga guarda NO tiene siquiera la clave «alerta_manejo»",
    Object.keys(campos).filter((k) => k.includes("alerta"))
  );

  console.log("\n3. Una fila sin esas columnas no inventa una nota");
  const vacia = camposDeLaFichaParaPrueba({
    expediente: "900",
    "nombre mascota": "Sin datos",
    Especie: "Perro",
  }) as unknown as Record<string, unknown>;
  assert(vacia.notas === null, "sin Altura ni características, la nota queda vacía", vacia.notas);
  assert(!("alerta_manejo" in vacia), "y tampoco aparece la alerta");

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main();
