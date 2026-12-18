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
      // UN COMENTARIO NO ES CÓDIGO (17/12). Esta prueba marcaba como
      // culpables las líneas donde el comentario EXPLICA el defecto
      // --«el header es pegado con capa de marco»--, que es justo lo que
      // hay que escribir para que nadie lo repita. Un verificador que
      // castiga la explicación enseña a no explicar.
      const comentario = /^\s*(\/\/|\*|\/\*)/.test(linea);
      if (!comentario && /\bz-\[?\d+\]?/.test(linea) && !linea.includes("capa(")) {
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

  // =================================================================
  console.log("\n4. EL CSS PLANO TAMBIÉN RESPETA LA ESCALA");
  // =================================================================
  //
  // POR QUÉ ESTO NO ESTABA, y es el agujero por el que se coló el defecto
  // del 17/12: esta prueba solo leía archivos `.tsx` cuyo NOMBRE pareciera
  // un desplegable, y solo reconocía el z-index en su forma Tailwind
  // (`z-[60]`). `index.css` no es `.tsx`, `AppShell.tsx` no se llama
  // «…Menu», y `.franja-pegada` escribe su z-index en CSS plano: tres
  // razones para que ninguno fuera leído. El menú del perfil quedaba
  // debajo de la cabecera del paciente y esto decía 9/9.
  //
  // Ahora: todo z-index escrito en el CSS tiene que ser un valor de la
  // escala. Un 31 suelto gana por un punto y nadie sabe por qué.
  const css = fs.readFileSync(path.join(RAIZ, "index.css"), "utf-8");
  const valoresDeLaEscala = new Set(
    [...capas.matchAll(/([A-Z_]+):\s*(\d+)/g)].map((m) => Number(m[2]))
  );
  const fueraDeEscala = [];
  for (const m of css.matchAll(/z-index:\s*(-?\d+)/g)) {
    const v = Number(m[1]);
    // El 0 y el 1 son apilamiento local --un pseudo-elemento sobre su
    // propio fondo--, no capas de pantalla.
    if (v <= 1) continue;
    if (!valoresDeLaEscala.has(v)) fueraDeEscala.push(v);
  }
  assert(
    fueraDeEscala.length === 0,
    "ningún z-index del CSS está fuera de la escala: un número suelto gana sin que nadie lo decida",
    fueraDeEscala
  );

  // =================================================================
  console.log("\n5. LOS DESPLEGABLES DEL MARCO SE DIBUJAN EN UN PORTAL");
  // =================================================================
  //
  // LA ASERCIÓN DEL DEFECTO REAL, y la que ningún número habría salvado.
  // El `<header>` del AppShell es pegado con capa de marco, y **un
  // elemento posicionado con z-index crea un contexto de apilamiento**:
  // adentro, la capa del menú solo compite con sus hermanos; hacia
  // afuera, todo el header vale lo que vale el header. La cabecera del
  // paciente vale lo mismo y va después en el documento, así que ganaba
  // ella y cortaba el menú.
  //
  // No se arregla subiendo el número: se arregla saliendo del árbol. Por
  // eso lo que se exige acá no es una capa sino un portal.
  const shell = fs.readFileSync(path.join(RAIZ, "components/AppShell.tsx"), "utf-8");
  const dentroDelHeader = shell.slice(shell.indexOf("<header"), shell.indexOf("</header>"));
  const componentesDelHeader = [...dentroDelHeader.matchAll(/<([A-Z][A-Za-z]+)\s*\/?>/g)].map(
    (m) => m[1]
  );
  const porPortal = [];
  const sinPortal = [];
  for (const nombre of new Set(componentesDelHeader)) {
    const archivo = archivos.find((a) => path.basename(a).replace(/\.tsx?$/, "") === nombre);
    if (!archivo) continue;
    const texto = fs.readFileSync(archivo, "utf-8");
    // Abre algo flotante si tiene estado de abierto. Si no abre nada --un
    // botón, un ícono-- no hay nada que verificar acá.
    if (!/setAbierto|abierto/.test(texto)) continue;
    const esPortal = /PopoverAnclado|createPortal|PanelLateral|ListaFlotante|<Modal/.test(texto);
    (esPortal ? porPortal : sinPortal).push(path.relative(RAIZ, archivo));
  }
  assert(
    sinPortal.length === 0,
    "todo lo que el encabezado abre se dibuja en un portal: adentro del header, ninguna capa alcanza",
    { porPortal, sinPortal }
  );
  assert(
    porPortal.length >= 3,
    "y son los tres que el encabezado tiene: el chat, la campana y el menú del perfil",
    porPortal
  );

  // =================================================================
  console.log("\n6. EL CASO QUE SE ESCAPÓ, POR SU NOMBRE");
  // =================================================================
  //
  // Una aserción nominal, y a propósito: el menú del perfil sobre la
  // ficha del paciente es EL caso que Medicavet reportó dos veces. Las
  // reglas de arriba lo cubren en general; esta deja escrito cuál fue,
  // para que quien lo vuelva a romper lea el nombre y no un número.
  for (const [archivo, quien] of [
    ["components/MenuDeUsuario.tsx", "el menú del perfil (las iniciales, arriba a la derecha)"],
    ["components/NotificacionesPersonalesBell.tsx", "la campana de avisos"],
  ]) {
    const texto = fs.readFileSync(path.join(RAIZ, archivo), "utf-8");
    assert(
      texto.includes("PopoverAnclado"),
      `${quien} sale del árbol del encabezado: sin esto queda debajo de la cabecera del paciente`,
      archivo
    );
    assert(
      !/className={`absolute [^`]*capa\("DESPLEGABLE"\)/.test(texto),
      `y ya no se posiciona con «absolute» adentro del header — ${quien}`,
      archivo
    );
  }

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main();
