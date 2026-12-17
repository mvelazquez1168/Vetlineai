// NINGÚN DESPLEGABLE DEBAJO DEL ENCABEZADO — punto 9 del 16/12 (el 4g).
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_capas_de_pantalla.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ MIRA, Y POR QUÉ MIRA EL CÓDIGO Y NO LA PANTALLA
// ---------------------------------------------------------------------
//
// El síntoma —un menú tapado por el encabezado— se ve en el navegador,
// pero la CAUSA está en el código y es contable: cada componente elegía
// su `z-index` a mano. Contados el 17/12: **doce valores distintos en
// catorce archivos**. Nadie podía decir, al escribir un componente nuevo,
// si su menú iba a quedar arriba o abajo del encabezado. `MenuAcciones` y
// `MenuExportar` estaban en 20; el encabezado, en 30.
//
// Una pasada visual encuentra el menú que está mal HOY. Esto encuentra el
// que va a estar mal mañana, que es lo que de verdad hace falta: el
// defecto se escribe en un archivo y aparece seis meses después en una
// pantalla que nadie relacionó con él.
//
// LO QUE ESTO NO REEMPLAZA: mirar la pantalla. Un menú puede estar en la
// capa correcta y quedar recortado igual si un contenedor con `overflow`
// lo corta --eso es otro defecto, el de las tablas que se desbordan, y
// tiene su propia entrada--.
import fs from "node:fs";
import path from "node:path";

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

// EL CONTENEDOR DEL FRONTEND MONTA `./frontend` EN `/app`, asi que su
// `src` es el que hay que mirar. Corrido desde la maquina, la ruta
// relativa al guion da lo mismo.
const RAIZ = fs.existsSync("/app/src/components/ui/capas.ts")
  ? "/app/src"
  : path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src");

function archivosTsx(dir) {
  const salida = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) salida.push(...archivosTsx(completo));
    else if (/\.tsx?$/.test(entrada.name)) salida.push(completo);
  }
  return salida;
}

/**
 * Los desplegables que la persona abre con un clic.
 *
 * SE IDENTIFICAN POR SU NOMBRE y no por una marca en el código: un
 * componente nuevo que se llame «…Menu» o «…Combobox» entra solo en esta
 * prueba, que es justo lo que hace falta para que no se olvide.
 */
const DESPLEGABLES = /Menu|Combobox|Bell|ListaFlotante|Popover|Dropdown/;

function main() {
  const archivos = archivosTsx(RAIZ);

  // =================================================================
  console.log("\n1. LA ESCALA EXISTE Y ESTÁ COMPLETA");
  // =================================================================
  const capas = fs.readFileSync(path.join(RAIZ, "components/ui/capas.ts"), "utf-8");
  for (const nombre of ["CONTENIDO_PEGADO", "MARCO", "DESPLEGABLE", "PANEL", "MODAL", "AVISO"]) {
    assert(
      new RegExp(`${nombre}:\\s*\\d+`).test(capas) && capas.includes(`${nombre}: "z-[`),
      `la capa ${nombre} tiene número y clase: Tailwind no puede generar la clase en ejecución`,
      nombre
    );
  }

  // =================================================================
  console.log("\n2. UN DESPLEGABLE VA ARRIBA DEL MARCO");
  // =================================================================
  //
  // Es la aserción del defecto: el orden tiene que ser este y no al
  // revés. Si alguien bajara DESPLEGABLE por debajo de MARCO, todos los
  // menús volverían a quedar tapados de una sola vez.
  const numero = (nombre) =>
    Number(new RegExp(`${nombre}:\\s*(\\d+)`).exec(capas)?.[1] ?? "0");
  assert(
    numero("DESPLEGABLE") > numero("MARCO"),
    "DESPLEGABLE está por encima de MARCO: un menú debajo del encabezado es un menú invisible",
    { marco: numero("MARCO"), desplegable: numero("DESPLEGABLE") }
  );
  assert(
    numero("AVISO") > numero("MODAL"),
    "y un aviso por encima de un modal: el caso típico es el error de guardar DESDE un modal",
    { modal: numero("MODAL"), aviso: numero("AVISO") }
  );

  // =================================================================
  console.log("\n3. NINGÚN DESPLEGABLE SE ELIGE SU PROPIA CAPA");
  // =================================================================
  const culpables = [];
  for (const archivo of archivos) {
    const nombre = path.basename(archivo);
    if (!DESPLEGABLES.test(nombre)) continue;
    if (nombre === "capas.ts") continue;
    const lineas = fs.readFileSync(archivo, "utf-8").split(/\r?\n/);
    lineas.forEach((linea, i) => {
      // Un z-index literal en un desplegable: justo lo que volvió a
      // dejar dos menús debajo del encabezado.
      if (/\bz-\[?\d+\]?/.test(linea) && !linea.includes("capa(")) {
        culpables.push({
          archivo: path.relative(RAIZ, archivo),
          linea: i + 1,
          texto: linea.trim().slice(0, 90),
        });
      }
    });
  }
  assert(
    culpables.length === 0,
    "ningún menú, campana ni autocompletado escribe su z-index a mano: todos piden una capa",
    culpables
  );

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main();
