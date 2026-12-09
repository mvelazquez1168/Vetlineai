import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// NINGÚN SELECTOR LARGO SIN BUSCADOR
//   node scripts/verificar_selector_con_buscador.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// QUÉ DEFECTO IMPIDE
// ---------------------------------------------------------------------
//
// La regla vive dentro de `<Select>`: si la lista pasa de
// `OPCIONES_PARA_BUSCADOR`, el selector se busca escribiendo. Los 63
// selectores alimentados por una lista del servidor la heredan sin que
// nadie decida nada, y el que se escriba mañana también.
//
// Por eso este verificador NO cuenta opciones ni exige un literal de
// código: eso ya es verdad por construcción, y una aserción así se
// rompería el día que alguien mejore el componente. Verifica las dos
// únicas formas de saltarse la regla:
//
//   1. **Un `<select>` crudo**, escrito a mano, que no pasa por el
//      componente. Es por donde el defecto volvió tres veces: la
//      atención, el laboratorio y los seis formularios de inventario.
//   2. **`sinBuscador`**, que fuerza el desplegable corto. Es legítimo
//      para una lista ORDENADA —los doce meses, los años de
//      vencimiento de una tarjeta— y es un escape si no se dice por qué.
//
// Las dos se admiten **con una razón escrita arriba de la llamada**. Lo
// que se prohíbe no es el `<select>` crudo: es el `<select>` crudo del
// que nadie puede decir por qué.
//
// ---------------------------------------------------------------------
// POR QUÉ UNA RAZÓN ESCRITA Y NO UNA LISTA DE ARCHIVOS PERMITIDOS
// ---------------------------------------------------------------------
//
// Una lista de excepciones en este archivo envejece sola: hay que venir
// a tocarla cada vez que una pantalla se renombra, y el día que se
// renombra nadie se acuerda de por qué estaba permitida. La razón viaja
// con el código que la necesita y se lee justo donde hay que decidir.
//
// ---------------------------------------------------------------------
// LO QUE NO MIRA, Y HAY QUE DECIRLO
// ---------------------------------------------------------------------
//
// No puede saber **de dónde sale la lista** de un `<select>` crudo. Si
// alguien escribe la razón «son tres opciones fijas» y después las
// cambia por un catálogo del servidor, esto no lo ve. Lo que cubre es
// que exista la decisión; que siga siendo cierta lo dice quien la lee.
// ---------------------------------------------------------------------

const RAIZ = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/** Cuántas líneas hacia arriba se admite que esté la razón. */
const LINEAS_DE_CONTEXTO = 14;

const MARCA_CRUDO = "SELECTOR-CRUDO-JUSTIFICADO:";
const MARCA_SIN_BUSCADOR = "SIN-BUSCADOR-PORQUE:";

/**
 * El componente mismo. Es el único lugar donde un `<select>` crudo es
 * exactamente lo que corresponde —es la rama corta de `<Select>`— y
 * donde `sinBuscador` se declara en vez de usarse.
 */
const EL_COMPONENTE = "Select.tsx";

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

/**
 * ¿Es una línea de comentario?
 *
 * DEFECTO QUE ESTO CIERRA, y lo encontró su propia primera corrida: el
 * verificador acusó a `ModalEditarEstudio.tsx` y a
 * `FormularioPaciente.tsx`, y las dos están BIEN. Lo que tienen es un
 * comentario que **habla** de un `<select>`: en una dice «`Select` y no
 * un `<select>` a mano» —justo la decisión que este verificador
 * defiende— y en la otra, «un `<select>` cuyo `value` no coincide con
 * ninguna opción». Acusar a quien escribió por qué hizo lo correcto es
 * la forma más rápida de que nadie vuelva a escribirlo.
 */
function esComentario(linea) {
  const t = linea.trim();
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*");
}

/** ¿Hay una razón escrita en las líneas de arriba? */
function hayRazon(lineas, i, marca) {
  const desde = Math.max(0, i - LINEAS_DE_CONTEXTO);
  return lineas.slice(desde, i).some((l) => l.includes(marca));
}

const problemas = [];
let revisados = 0;

for (const ruta of archivos(RAIZ)) {
  if (ruta.endsWith(join("ui", EL_COMPONENTE))) continue;
  revisados++;
  const lineas = readFileSync(ruta, "utf8").split("\n");
  const corto = ruta.slice(RAIZ.length + 1).replace(/\\/g, "/");

  for (let i = 0; i < lineas.length; i++) {
    if (esComentario(lineas[i])) continue;
    // 1. Un `<select` crudo, en sus dos formas: `<select>` en una línea
    //    y `<select` con los atributos abajo.
    if (/<select[\s>]/.test(lineas[i]) && !hayRazon(lineas, i, MARCA_CRUDO)) {
      problemas.push(
        `${corto}:${i + 1} · <select> crudo sin razón escrita.\n` +
          `    Use <Select> —hereda el buscador— o escriba arriba:\n` +
          `    {/* ${MARCA_CRUDO} <por qué este no pasa por el componente> */}`
      );
    }
    // 2. `sinBuscador` en una llamada.
    if (/\bsinBuscador\b/.test(lineas[i]) && !hayRazon(lineas, i, MARCA_SIN_BUSCADOR)) {
      problemas.push(
        `${corto}:${i + 1} · sinBuscador sin razón escrita.\n` +
          `    Escriba arriba:\n` +
          `    {/* ${MARCA_SIN_BUSCADOR} <por qué la lista es ordenada> */}`
      );
    }
  }
}

if (problemas.length > 0) {
  console.error(`✗ selector-con-buscador — ${problemas.length} sin razón escrita:\n`);
  for (const p of problemas) console.error(`  ${p}\n`);
  process.exit(1);
}

console.log(`✓ selector-con-buscador (${revisados} archivos)`);
