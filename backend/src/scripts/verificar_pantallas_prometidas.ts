// Verificador: TODA PANTALLA QUE EL BACKEND PROMETE EXISTE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_pantallas_prometidas.ts
//
// Corre dentro de `npm run antes-del-despliegue`.
//
// SIN `--transpile-only`: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE — hallazgo del 2026-12-01, relevando el panel del 16b
// ---------------------------------------------------------------------
//
// El asesor de gestión tiene una promesa central, escrita en su propio
// código: «ver de dónde sale» lleva a la pantalla donde está el mismo
// número, **que es la única forma de que alguien pueda no creerle al
// asesor y comprobarlo**. Cada diagnóstico declara su `pantalla` y cada
// respuesta trae el botón.
//
// Al relevar el panel medí a dónde llevan esas promesas, y varias no
// llevaban a ninguna parte:
//
//   · los DOCE diagnósticos de rentabilidad declaraban
//     `/finanzas/rentabilidad`, que no es una ruta: la pantalla es
//     `/finanzas/gestion` con la pestaña `rentabilidad`. Es justo la
//     familia de la que habla el 16b;
//   · el pasivo de paquetes declaraba `/fidelizacion?tab=paquetes`,
//     cuando la pantalla vive bajo `/admin`;
//   · el resumen de la mañana y la bandeja del día declaraban
//     `/ventas/caja`, que tampoco existe: la caja del día es el índice
//     `/ventas`, y `caja/:id` pide el id de la sesión;
//   · la bandeja declaraba además `/ventas/presupuestos` y
//     `/inventario/compras` sin el segmento intermedio que les falta.
//
// Todas caían en el comodín `*`. Nadie lo veía porque ningún chequeo
// comparaba las dos mitades: el backend declara un TEXTO y el árbol de
// rutas vive en el frontend. `tsc` no puede ver esto —son dos cadenas de
// caracteres— y las pruebas de API tampoco, porque por API la pantalla
// no se abre nunca.
//
// ES LA MISMA FAMILIA DE DEFECTO que el vínculo sin campo del 1b y que
// el estado sin setter del cobro: una mitad construida, la otra ausente,
// y todo en verde.
//
// ---------------------------------------------------------------------
// QUÉ MIRA
// ---------------------------------------------------------------------
//
//   1. Toda ruta que el backend promete —`pantalla:`, `enlace:`— existe
//      en el árbol de `App.tsx`, armado con su anidamiento.
//   2. Cuando la promesa trae `?tab=`, esa pestaña existe en la pantalla
//      de destino. Un `?tab=` que no coincide no falla: abre la primera
//      pestaña, y el que lo apretó cree que está viendo lo que pidió.
//   3. Todo `contexto` del catálogo de preguntas del asesor es una ruta
//      real. Un contexto que no coincide con ninguna ruta deja a esa
//      pregunta fuera de «De esta pantalla» para siempre.
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { PANTALLA, nombreDePantalla, tieneNombreEscrito } from "../pantallas";

const FRONT = "/app/frontend-src";
const BACK = join(__dirname, "..");

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

// =====================================================================
// 1. EL ÁRBOL DE RUTAS DEL FRONTEND
// =====================================================================

interface Ruta {
  ruta: string;
  componente: string | null;
  esIndice: boolean;
}

/**
 * Sin comentarios, para poder buscar `<Route` sin falsos positivos.
 *
 * NO ES COSMÉTICO. El primer `<Route` de `App.tsx` está dentro de un
 * comentario que explica por qué el archivo es un fragmento, y un
 * comentario con una llave sin pareja desbalancea el conteo del resto
 * del archivo: con los comentarios adentro, este parser devolvía CERO
 * rutas y el chequeo entero pasaba a ser decorativo. Lo salvó la
 * aserción de que se leyeron más de 60 rutas, que está ahí para esto.
 */
function sinComentarios(fuente: string): string {
  return fuente
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "") // {/* comentario JSX */}
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*\/\/.*$/gm, "");
}

/**
 * Las rutas de `App.tsx`, con su anidamiento resuelto.
 *
 * NO es una expresión regular sobre `path="…"`: eso daría `caja/:id`
 * suelto, sin el `/ventas` que lo contiene, y el chequeo sería inútil
 * justo donde importa. Se recorre el archivo en orden encontrando
 * `<Route` y `</Route>`, con una pila de prefijos.
 *
 * El final de la etiqueta de apertura se busca contando llaves, porque
 * `element={<Cobro />}` tiene un `/>` adentro que no es el de la
 * etiqueta.
 */
function rutasDeApp(fuenteConComentarios: string): Ruta[] {
  const fuente = sinComentarios(fuenteConComentarios);
  const salida: Ruta[] = [];
  // LA PILA GUARDA PREFIJOS YA COMPLETOS, y se lee el último. Juntarlos
  // con `join` fue el primer intento y daba `/inventario/inventario`:
  // una ruta de disposición sin `path` hereda el prefijo entero, y
  // apilar ESE prefijo y después concatenar toda la pila lo cuenta dos
  // veces. Se vio imprimiendo la lista, no leyéndola.
  const pila: string[] = [];
  let i = 0;

  while (i < fuente.length) {
    let abre = fuente.indexOf("<Route", i);
    // `<Routes>` NO es una ruta: es el contenedor. Se exige que después
    // de `<Route` venga un espacio o el cierre de la etiqueta.
    while (abre !== -1 && !/[\s>/]/.test(fuente[abre + "<Route".length] ?? "")) {
      abre = fuente.indexOf("<Route", abre + 1);
    }
    const cierra = fuente.indexOf("</Route>", i);
    if (abre === -1 && cierra === -1) break;

    if (cierra !== -1 && (abre === -1 || cierra < abre)) {
      pila.pop();
      i = cierra + "</Route>".length;
      continue;
    }

    let j = abre + "<Route".length;
    let llaves = 0;
    let fin = -1;
    for (; j < fuente.length; j++) {
      const c = fuente[j];
      if (c === "{") llaves++;
      // El conteo no baja de cero: una llave sin pareja no puede dejar
      // al parser buscando un `>` que ya pasó.
      else if (c === "}") llaves = Math.max(0, llaves - 1);
      else if (c === ">" && llaves === 0) {
        fin = j;
        break;
      }
    }
    if (fin === -1) break;
    const etiqueta = fuente.slice(abre, fin);
    const soloCierra = /\/\s*$/.test(etiqueta);

    const m = etiqueta.match(/\bpath=\{?"([^"]*)"/);
    const esIndice = /\bindex\b/.test(etiqueta) && !m;
    const prefijo = pila.length > 0 ? pila[pila.length - 1] : "";
    const propia = m ? (m[1].startsWith("/") ? m[1] : `${prefijo}/${m[1]}`) : prefijo;
    if (esIndice || m) {
      salida.push({
        ruta: (esIndice ? prefijo || "/" : propia).replace(/\/{2,}/g, "/"),
        componente: componenteDeLaEtiqueta(etiqueta),
        esIndice,
      });
    }
    if (!soloCierra) pila.push(propia);
    i = fin + 1;
  }
  return salida;
}

/**
 * El componente que dibuja una ruta: el ÚLTIMO de su `element`.
 *
 * `element={<ConPermiso permiso="x"><Gestion /></ConPermiso>}` tiene dos
 * componentes, y el que importa es el de adentro: los de afuera son
 * guardas. Tomar el primero daría `ConPermiso` en media docena de
 * pantallas.
 */
function componenteDeLaEtiqueta(etiqueta: string): string | null {
  const desde = etiqueta.indexOf("element=");
  if (desde === -1) return null;
  const nombres = [...etiqueta.slice(desde).matchAll(/<([A-Z][A-Za-z0-9_]*)/g)].map((x) => x[1]);
  return nombres.length > 0 ? nombres[nombres.length - 1] : null;
}

/**
 * La ruta del árbol que atiende esta dirección, o `null`.
 *
 * `/pacientes/:id` atiende `/pacientes/abc`; `/ventas` NO atiende
 * `/ventas/caja`. Cuando dos entradas dan la misma dirección —la de
 * disposición y su `index`— gana la del `index`: es la que dibuja la
 * pantalla, y la otra es el marco.
 */
function rutaQueAtiende(candidata: string, rutas: Ruta[]): Ruta | null {
  const partes = candidata.split("?")[0].split("/").filter(Boolean);
  const coinciden = rutas.filter((r) => {
    if (r.ruta === "*") return false;
    const esperadas = r.ruta.split("/").filter(Boolean);
    if (esperadas.length !== partes.length) return false;
    return esperadas.every((e, k) => e.startsWith(":") || e === partes[k]);
  });
  return coinciden.find((r) => r.esIndice) ?? coinciden[0] ?? null;
}

function rutaExiste(candidata: string, rutas: Ruta[]): boolean {
  return rutaQueAtiende(candidata, rutas) !== null;
}

/** De `Gestion` a `pages/finanzas/Gestion.tsx`, por su import. */
function archivoDelComponente(app: string, componente: string): string | null {
  const imp = app.match(
    new RegExp(`import\\s*\\{[^}]*\\b${componente}\\b[^}]*\\}\\s*from\\s*"\\./([^"]+)"`)
  );
  return imp ? `${imp[1]}.tsx` : null;
}

// =====================================================================
// 2. LO QUE EL BACKEND PROMETE
// =====================================================================

/**
 * Las pantallas del frontend: `.tsx` además de `.ts`.
 *
 * `archivosTs` mira solo `.ts` porque el backend no tiene otra cosa, y
 * usarla sobre el frontend devolvía CERO pantallas: el chequeo de
 * pestañas anidadas pasaba sin mirar nada. Lo descubrí probando que la
 * regla FALLARA al quitar el arreglo, que es la única forma de saber
 * que un chequeo chequea.
 */
function archivosDelFrontend(dir: string, salida: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivosDelFrontend(ruta, salida);
    else if (entrada.endsWith(".tsx") || entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

function archivosTs(dir: string, salida: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivosTs(ruta, salida);
    else if (entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

/**
 * Los módulos que producen enlaces a pantallas.
 *
 * Son los que el relevamiento encontró escribiendo rutas a mano: los
 * diagnósticos del asesor, sus acciones, el resumen de la mañana, la
 * bandeja del día y los diagnósticos de finanzas y de inventario.
 */
const MODULOS_CON_ENLACES = ["asesor", "metricas", "finanzas", "estacionalidad", "inventario"];

/** Una ruta de la aplicación escrita a mano, que es lo que ya no se hace. */
const LITERAL_DE_RUTA = /"(\/(?:admin|agenda|crm|fidelizacion|finanzas|inventario|pacientes|reportes|ventas)[a-z0-9/:?=&_-]*)"/g;

async function main() {
  console.log("\n5. Dos pestañas anidadas no comparten el parámetro de la URL");
  // EL DEFECTO (2026-12-02, visto en el navegador): `ConfiguracionAgenda`
  // se dibuja DENTRO de las pestañas de `Clinica`, y las dos usaban
  // `tab`. Al tocar «Tipos de cita» la URL quedaba en `?tab=tipos` —que
  // para las pestañas de afuera no existe— y la página entera volvía a
  // «Datos».
  //
  // NO SE PUEDE VER LEYENDO UNA PANTALLA SOLA: las dos están bien por
  // separado. Hay que mirar quién dibuja a quién, y por eso el chequeo
  // vive acá, donde ya se recorre el frontend entero.
  // `archivosTs` solo mira `.ts`, y las pantallas son `.tsx`: con esa
  // funcion la lista daba CERO y el chequeo pasaba sin mirar nada.
  // Lo descubri probando que la regla FALLARA al quitar el arreglo, que
  // es la unica forma de saber que un chequeo chequea.
  const conPestanas = archivosDelFrontend(FRONT).filter((r: string) =>
    readFileSync(r, "utf8").includes("<Tabs")
  );
  const parametroDe = (fuente: string) =>
    fuente.match(/<Tabs[\s\S]{0,300}?parametro="([^"]+)"/)?.[1] ?? "tab";
  const anidadosMalos: string[] = [];
  for (const padre of conPestanas) {
    const fuentePadre = readFileSync(padre, "utf8");
    for (const hijo of conPestanas) {
      if (hijo === padre) continue;
      const nombre = (hijo.split(/[\\/]/).pop() ?? "").replace(/\.tsx$/, "");
      // El padre lo IMPORTA y lo DIBUJA: las dos cosas, porque importar
      // un tipo no anida nada.
      if (!new RegExp(`from "[^"]*${nombre}"`).test(fuentePadre)) continue;
      if (!new RegExp(`<${nombre}[\\s/>]`).test(fuentePadre)) continue;
      if (parametroDe(fuentePadre) === parametroDe(readFileSync(hijo, "utf8"))) {
        anidadosMalos.push(
          `${(padre.split(/[\\/]/).pop() ?? "")} dibuja a ${nombre} y las dos usan «?${parametroDe(fuentePadre)}=»`
        );
      }
    }
  }
  assert(
    anidadosMalos.length === 0,
    `las ${conPestanas.length} pantallas con pestañas no se pisan entre sí`,
    anidadosMalos
  );

  console.log("\nTODA PANTALLA QUE EL BACKEND PROMETE EXISTE\n" + "-".repeat(72));

  try {
    statSync(FRONT);
  } catch {
    console.error(
      `\nNo existe ${FRONT}.\n` +
        "Este chequeo lee las fuentes del frontend por un montaje de solo lectura.\n" +
        "Agregalo en docker-compose.yml (servicio backend):\n" +
        "  - ./frontend/src:/app/frontend-src:ro"
    );
    process.exit(1);
  }

  const app = readFileSync(join(FRONT, "App.tsx"), "utf8");
  const rutas = rutasDeApp(app);
  console.log(`\n1. ${rutas.length} ruta(s) en App.tsx`);
  assert(rutas.length > 60, "el árbol de rutas se leyó completo", rutas.length);
  assert(rutaExiste("/finanzas/gestion", rutas), "el parser resuelve una ruta anidada");
  assert(rutaExiste("/ventas", rutas), "el parser resuelve un índice");
  assert(rutaExiste("/pacientes/cualquier-id", rutas), "el parser resuelve un parámetro");
  assert(!rutaExiste("/ventas/caja", rutas), "y NO acepta un segmento que no existe");
  assert(
    archivoDelComponente(app, "Gestion") === "pages/finanzas/Gestion.tsx",
    "el componente de una ruta se resuelve a su archivo"
  );

  console.log("\n2. Las pantallas que el backend promete");
  const promesas = Object.entries(PANTALLA);
  console.log(`   ${promesas.length} pantalla(s) en el catálogo de pantallas.ts`);
  const muertas = promesas.filter(([, p]) => !rutaExiste(p, rutas));
  assert(
    muertas.length === 0,
    "ninguna pantalla del catálogo lleva a una ruta inexistente",
    muertas.length > 0 ? muertas.map(([k, p]) => `${k} → ${p}`) : ""
  );

  // Y QUE NADIE VUELVA A ESCRIBIRLAS A MANO. Sin esto, el catálogo
  // quedaría correcto y el defecto volvería por el costado: el que
  // agrega un diagnóstico escribe la ruta que recuerda.
  const aMano: string[] = [];
  for (const modulo of MODULOS_CON_ENLACES) {
    for (const ruta of archivosTs(join(BACK, modulo))) {
      const fuente = readFileSync(ruta, "utf8");
      const relativa = ruta.slice(BACK.length + 1).replace(/\\/g, "/");
      for (const m of fuente.matchAll(LITERAL_DE_RUTA)) aMano.push(`${relativa}: ${m[1]}`);
    }
  }
  assert(
    aMano.length === 0,
    `los ${MODULOS_CON_ENLACES.length} módulos con enlaces usan el catálogo y no literales`,
    aMano
  );

  console.log("\n3. La pestaña del `?tab=` existe en la pantalla de destino");
  // UN `?tab=` QUE NO COINCIDE NO FALLA: `Tabs` abre la primera pestaña
  // y el que apretó el enlace cree que está viendo lo que pidió. Es peor
  // que un 404, porque no se nota.
  //
  // Si no se puede resolver qué archivo dibuja la ruta, la aserción
  // FALLA. Un chequeo que se saltea lo que no entiende no chequea nada.
  const sinPestana: string[] = [];
  for (const [, pantalla] of promesas) {
    const [ruta, consulta] = pantalla.split("?");
    if (!consulta?.startsWith("tab=")) continue;
    const tab = consulta.slice(4);
    const destino = rutaQueAtiende(ruta, rutas);
    const archivo = destino?.componente ? archivoDelComponente(app, destino.componente) : null;
    if (!archivo) {
      sinPestana.push(
        `${pantalla} — no se pudo resolver qué archivo dibuja ${ruta} ` +
          `(componente: ${destino?.componente ?? "ninguno"})`
      );
      continue;
    }
    let fuente = "";
    try {
      fuente = readFileSync(join(FRONT, archivo), "utf8");
    } catch {
      sinPestana.push(`${pantalla} — no se pudo leer ${archivo}`);
      continue;
    }
    if (!fuente.includes(`"${tab}"`)) sinPestana.push(`${pantalla} — ${archivo} no tiene "${tab}"`);
  }
  assert(sinPestana.length === 0, "todo `?tab=` apunta a una pestaña que existe", sinPestana);

  console.log("\n4. El contexto de cada pregunta del asesor es una ruta real");
  const preguntas = await pool.query<{ codigo: string; contexto: string }>(
    `SELECT codigo, contexto FROM agente_preguntas WHERE contexto IS NOT NULL ORDER BY codigo`
  );
  const contextosMuertos = preguntas.rows.filter((p) => !rutaExiste(p.contexto, rutas));
  assert(
    contextosMuertos.length === 0,
    `los ${preguntas.rowCount} contextos del catálogo son rutas reales`,
    contextosMuertos.map((p) => `${p.codigo} → ${p.contexto}`)
  );

  // ===================================================================
  // 5. EL NOMBRE LEGIBLE DE CADA PANTALLA
  // ===================================================================
  //
  // POR QUÉ ESTÁ ACÁ: el asesor redacta «¿Qué estoy viendo en X?» con
  // el nombre que sale de `nombreDePantalla`. Si ese nombre no existe,
  // la frase sale con la ruta cruda —el defecto del 2026-12-02 en
  // Inicio—; y si existe pero no coincide con la etiqueta del menú,
  // son dos nombres para la misma pantalla, que es como empiezan a
  // divergir.
  console.log("\n5. El nombre legible de cada pantalla");

  const sinNombre = Object.entries(PANTALLA).filter(([, ruta]) => !tieneNombreEscrito(ruta));
  assert(
    sinNombre.length === 0,
    `las ${Object.keys(PANTALLA).length} pantallas del catálogo tienen nombre escrito`,
    sinNombre.map(([k, r]) => `${k} → ${r} → «${nombreDePantalla(r)}»`)
  );

  assert(
    !Object.values(PANTALLA).some((r) => nombreDePantalla(r).includes("/")),
    "ningún nombre de pantalla contiene una ruta"
  );

  // EL MENÚ MANDA. Se leen las etiquetas de `GRUPOS` en AppShell y se
  // exige que el nombre del backend sea exactamente esa etiqueta.
  const shell = readFileSync(join(FRONT, "components/AppShell.tsx"), "utf8");
  const inicioGrupos = shell.indexOf("const GRUPOS");
  const finGrupos = shell.indexOf("\n];", inicioGrupos);
  const grupos = shell.slice(inicioGrupos, finGrupos);
  const opciones: Array<{ to: string; etiqueta: string }> = [];
  const re = /to:\s*"([^"]+)"[\s\S]{0,400}?etiqueta:\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(grupos))) opciones.push({ to: m[1], etiqueta: m[2] });
  assert(opciones.length >= 25, `se leyeron las opciones del menú`, opciones.length);

  const discrepan = opciones
    .filter((o) => o.to.startsWith("/"))
    .filter((o) => nombreDePantalla(o.to) !== o.etiqueta);
  assert(
    discrepan.length === 0,
    "el nombre de cada pantalla es la etiqueta de su opción del menú",
    discrepan.map((o) => `${o.to}: menú «${o.etiqueta}» ≠ backend «${nombreDePantalla(o.to)}»`)
  );

  // Y LA PESTAÑA SE PEGA CON «›», que es lo que pide el prompt:
  // «Reportes › Ventas › Tendencia», nunca una dirección.
  assert(
    nombreDePantalla("/reportes/ventas-estacionalidad", "Tendencia") ===
      "Ventas y estacionalidad › Tendencia",
    "la pestaña se agrega al nombre con «›»",
    nombreDePantalla("/reportes/ventas-estacionalidad", "Tendencia")
  );
  // Y UNA RUTA CON UN ID ADENTRO se nombra igual que su pantalla.
  assert(
    nombreDePantalla("/pacientes/9f3b2c1a-0000-4000-8000-000000000001") ===
      "Ficha del paciente",
    "la ficha de un paciente se nombra sin el id",
    nombreDePantalla("/pacientes/9f3b2c1a-0000-4000-8000-000000000001")
  );

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
