// ---------------------------------------------------------------------
// LAS CAPTURAS DEL MANUAL
//
//   cd docs/manual && npm run capturar                 (todas)
//   cd docs/manual && npm run capturar -- entrar inicio  (solo esas)
//
// Cada captura esta declarada en `capturas/guiones/*.mjs`: que rol la
// toma, que hace en la pantalla antes de disparar, y DONDE VAN LAS
// MARCAS NUMERADAS —por selector, no por coordenada—.
//
// POR QUE POR SELECTOR. Una marca escrita como «x: 0,42; y: 0,18» queda
// mal en cuanto la pantalla cambia de alto o se agrega un boton, y nadie
// se entera hasta que alguien mira la figura. Preguntandole al navegador
// donde esta «el boton Cobrar» la marca se vuelve a calcular sola en
// cada corrida, y si el boton ya no existe la corrida avisa.
//
// Deja, por cada captura: `<nombre>.webp`, `<nombre>.json` con su tamano
// y `<nombre>.marcas.json` con las marcas en coordenadas relativas.
// ---------------------------------------------------------------------
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { abrirSesion, abrirSesionAnonima, capturar, cerrar, DIR_CAPTURAS, ir, reposo } from "./navegador.mjs";

const DIR_GUIONES = join(DIR_CAPTURAS, "guiones");

function cargarGuiones() {
  const todos = [];
  let archivos = [];
  try {
    archivos = readdirSync(DIR_GUIONES).filter((a) => a.endsWith(".mjs")).sort();
  } catch {
    console.log("No hay guiones de captura todavia (" + DIR_GUIONES + ")");
    return todos;
  }
  return { archivos };
}

/**
 * Calcula las marcas de una captura preguntandole al navegador donde
 * quedo cada elemento, y las guarda en coordenadas relativas al recorte
 * que se acaba de tomar.
 */
async function calcularMarcas(pagina, marcas, tamano, recorte) {
  const salida = [];
  for (const m of marcas) {
    const caja = await pagina
      .locator(m.selector)
      .first()
      .boundingBox()
      .catch(() => null);
    if (!caja) {
      console.log("    AVISO: la marca " + m.numero + " no encontro «" + m.selector + "»");
      continue;
    }
    const origenX = recorte ? recorte.x : 0;
    const origenY = recorte ? recorte.y : 0;
    const ancho = recorte ? recorte.width : tamano.ancho;
    const alto = recorte ? recorte.height : tamano.alto;
    // La chapa va en la esquina superior izquierda del elemento, un
    // poco adentro, para que no tape el borde.
    const x = (caja.x - origenX + (m.dx ?? 10)) / ancho;
    const y = (caja.y - origenY + (m.dy ?? 10)) / alto;
    const marca = { numero: m.numero, x: Number(x.toFixed(5)), y: Number(y.toFixed(5)) };
    if (m.caja !== false) {
      // RECORTADO AL VISOR. Un elemento mas alto que la pantalla —el
      // menu lateral, una tabla larga— tiene una caja que sigue mas
      // abajo del recorte, y el recuadro de la marca se dibujaria
      // saliendose de la imagen. La primera version marcaba el menu con
      // un alto de 3,24 veces la captura.
      const x0 = Math.max(0, (caja.x - origenX) / ancho);
      const y0 = Math.max(0, (caja.y - origenY) / alto);
      // FUERA DEL RECORTE NO SE MARCA. Si el elemento arranca mas abajo
      // (o mas a la derecha) de lo que la captura abarca, el alto
      // recortado da negativo y el navegador descarta el <rect> con un
      // error de consola. Mejor avisar y no dibujar la marca que dejar
      // un recuadro invalido en el archivo.
      if (y0 >= 1 || x0 >= 1) {
        console.log("    AVISO: la marca " + m.numero + " («" + m.selector + "») cae fuera del recorte");
        continue;
      }
      marca.x = Number(x0.toFixed(5));
      marca.y = Number(y0.toFixed(5));
      marca.ancho = Number(Math.max(0, Math.min(caja.width / ancho, 1 - x0)).toFixed(5));
      marca.alto = Number(Math.max(0, Math.min(caja.height / alto, 1 - y0)).toFixed(5));
    }
    salida.push(marca);
  }
  return salida;
}

async function main() {
  const pedidos = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const { archivos } = cargarGuiones();
  if (!archivos || !archivos.length) return;

  // Se carga todo primero: un error de sintaxis en un guion tiene que
  // aparecer antes de abrir el navegador.
  const guiones = [];
  for (const a of archivos) {
    const mod = await import(pathToFileURL(join(DIR_GUIONES, a)).href);
    for (const g of mod.default) guiones.push({ ...g, archivo: a });
  }

  const elegidos = pedidos.length ? guiones.filter((g) => pedidos.includes(g.nombre)) : guiones;
  if (!elegidos.length) {
    console.log("Ninguna captura coincide con: " + pedidos.join(", "));
    process.exit(1);
  }

  // Agrupadas por rol: entrar al sistema es lo que mas tarda. Las
  // pantallas que se ven sin sesion van todas juntas en «publico».
  const porRol = new Map();
  for (const g of elegidos) {
    const rol = g.publica ? "publico" : g.rol ?? "admin";
    if (!porRol.has(rol)) porRol.set(rol, []);
    porRol.get(rol).push(g);
  }

  let hechas = 0;
  const fallos = [];
  for (const [rol, lista] of porRol) {
    console.log("\n=== " + rol + " (" + lista.length + ") ===");
    let sesion;
    try {
      sesion = rol === "publico" ? await abrirSesionAnonima({ alto: 900 }) : await abrirSesion(rol, { alto: 900 });
      for (const g of lista) {
        try {
          console.log("  " + g.nombre + (g.ruta ? "  " + g.ruta : ""));
          if (g.ruta) await ir(sesion.pagina, g.ruta);
          if (g.alto) await sesion.pagina.setViewportSize({ width: 1280, height: g.alto });
          let recorte;
          if (g.antes) recorte = await g.antes(sesion.pagina, { reposo, sesion });
          await reposo(sesion.pagina, { ms: g.espera ?? 400 });
          const tamano = await capturar(sesion.pagina, g.nombre, {
            completa: g.completa ?? false,
            recorte: recorte ?? g.recorte,
            calidad: g.calidad,
          });
          const marcas = g.marcas ? await calcularMarcas(sesion.pagina, g.marcas, tamano, recorte ?? g.recorte) : [];
          writeFileSync(join(DIR_CAPTURAS, g.nombre + ".marcas.json"), JSON.stringify(marcas, null, 1));
          if (g.marcas && marcas.length !== g.marcas.length) {
            fallos.push(g.nombre + ": " + (g.marcas.length - marcas.length) + " marcas no encontraron su elemento");
          }
          hechas++;
        } catch (e) {
          console.log("    FALLO: " + String(e.message).slice(0, 200));
          fallos.push(g.nombre + ": " + String(e.message).slice(0, 160));
        }
        if (g.alto) await sesion.pagina.setViewportSize({ width: 1280, height: 900 });
      }
    } finally {
      await cerrar(sesion);
    }
  }

  console.log("\n" + hechas + " de " + elegidos.length + " capturas tomadas.");
  if (fallos.length) {
    console.log("Con problemas:");
    for (const f of fallos) console.log("  · " + f);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
