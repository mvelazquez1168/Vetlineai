// ---------------------------------------------------------------------
// EL GENERADOR DEL MANUAL
//
//   cd docs/manual && npm run manual
//
// Arma UN archivo, docs/manual/manual-de-usuario-vetline-clinic.html,
// autocontenido: estilos, guion, tipografia, capturas e iconos van
// adentro. Se abre con doble clic, sin servidor y sin conexion.
//
// LO QUE COMPRUEBA ANTES DE ESCRIBIR, y si algo falla no escribe nada:
//
//   · ningun enlace interno roto (el prompt lo pide explicito);
//   · ningun termino del glosario usado sin estar definido;
//   · ninguna captura o esquema pedido que no exista;
//   · el contraste de cada par texto/fondo del libro de marca, AA;
//   · que el archivo no pase de 40 MB.
//
// LO QUE INFORMA AL TERMINAR: tamano, cantidad de capturas, de entradas
// del glosario, y LAS SECCIONES QUE SIGUEN CON ORIGEN «especificacion»
// —las que se escribieron desde el pedido porque la pantalla todavia no
// existe para capturarla—. Esa lista es la que se vacia a medida que
// cada pieza se termina.
// ---------------------------------------------------------------------
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { anclaDe, escapar, renderizar } from "./marcado.mjs";
import { icono } from "./iconos.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..");
const DIR_CONTENIDO = join(AQUI, "contenido");
const DIR_CAPTURAS = join(RAIZ, "capturas");
const DIR_ESQUEMAS = join(AQUI, "esquemas");
const DIR_FUENTES = join(AQUI, "fuentes");
const SALIDA = join(RAIZ, "manual-de-usuario-vetline-clinic.html");
const TOPE_BYTES = 40 * 1024 * 1024;

const avisos = [];
const errores = [];
function avisar(m) {
  avisos.push(m);
}
function fallar(m) {
  errores.push(m);
}

// =====================================================================
// 1. CONTRASTE — el prompt pide AA sobre cada color de la marca
// =====================================================================

const MARCA = {
  turquesa: "#23B3B1",
  azul: "#102F59",
  coral: "#F47676",
  violeta: "#8012FF",
  marfil: "#FCF9F6",
  tenue: "#4E6A8C",
  blanco: "#FFFFFF",
};

function luminancia(hex) {
  const c = hex.replace("#", "");
  const partes = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const lin = partes.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contraste(a, b) {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * CADA PAR QUE EL MANUAL USA DE VERDAD para poner texto encima de un
 * fondo. No estan el turquesa ni el coral sobre marfil porque el manual
 * NO los usa para texto —2,5:1 y 2,6:1, no alcanzan—: pintan filetes,
 * iconos y fondos suaves, y encima va siempre el azul oscuro. Esto es
 * lo que hace que esa decision no se pueda deshacer por descuido: si
 * alguien pone turquesa de color de texto, lo agrega aca y el generador
 * falla.
 */
const PARES = [
  { que: "texto y titulos sobre el fondo", frente: MARCA.azul, fondo: MARCA.marfil, minimo: 4.5 },
  { que: "texto secundario sobre el fondo", frente: MARCA.tenue, fondo: MARCA.marfil, minimo: 4.5 },
  { que: "texto sobre papel blanco", frente: MARCA.azul, fondo: MARCA.blanco, minimo: 4.5 },
  { que: "el menu lateral", frente: "#DBE4EE", fondo: MARCA.azul, minimo: 4.5 },
  { que: "la opcion activa del menu", frente: MARCA.turquesa, fondo: MARCA.azul, minimo: 4.5 },
  { que: "el titulo de la barra superior", frente: MARCA.blanco, fondo: MARCA.azul, minimo: 4.5 },
  { que: "los terminos del glosario", frente: MARCA.violeta, fondo: MARCA.marfil, minimo: 4.5 },
  { que: "el texto de los recuadros de aviso", frente: MARCA.azul, fondo: "#FDEAEA", minimo: 4.5 },
  { que: "el texto de los recuadros de «antes de empezar»", frente: MARCA.azul, fondo: "#E4F5F5", minimo: 4.5 },
  { que: "el texto de los recuadros de consejo", frente: MARCA.azul, fondo: "#F1E7FF", minimo: 4.5 },
  { que: "el numero de los pasos", frente: MARCA.blanco, fondo: MARCA.azul, minimo: 4.5 },
  { que: "la chapa de una marca sobre una captura", frente: MARCA.blanco, fondo: MARCA.azul, minimo: 4.5 },
];

const medidas = PARES.map((p) => {
  const c = contraste(p.frente, p.fondo);
  if (c < p.minimo) {
    fallar(
      `contraste insuficiente en ${p.que}: ${p.frente} sobre ${p.fondo} da ${c.toFixed(2)}:1 y el minimo es ${p.minimo}:1`
    );
  }
  return { ...p, medido: Number(c.toFixed(2)) };
});

// =====================================================================
// 2. LAS PIEZAS DEL DISCO
// =====================================================================

function leer(ruta) {
  return readFileSync(ruta, "utf8");
}

/** Lee un archivo de contenido con su encabezado `--- ... ---`. */
function leerConEncabezado(ruta) {
  const crudo = leer(ruta).replace(/^﻿/, "");
  const m = crudo.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${ruta} no tiene encabezado --- ... ---`);
  const meta = {};
  for (const linea of m[1].split("\n")) {
    if (!linea.trim() || linea.trim().startsWith("#")) continue;
    const i = linea.indexOf(":");
    if (i < 0) continue;
    const clave = linea.slice(0, i).trim();
    let valor = linea.slice(i + 1).trim();
    if (valor.startsWith("[") && valor.endsWith("]")) {
      meta[clave] = valor
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      meta[clave] = valor;
    }
  }
  return { meta, cuerpo: m[2] };
}

/** La tipografia, incrustada. Dos archivos: es una fuente variable. */
function fuentesCss() {
  const indice = JSON.parse(leer(join(DIR_FUENTES, "indice.json")));
  return indice
    .map((f) => {
      const datos = readFileSync(join(DIR_FUENTES, f.archivo)).toString("base64");
      return [
        "@font-face{",
        'font-family:"Montserrat";',
        "font-style:normal;",
        "font-weight:100 900;",
        "font-display:swap;",
        `src:url(data:font/woff2;base64,${datos}) format("woff2");`,
        `unicode-range:${f.rango};`,
        "}",
      ].join("");
    })
    .join("\n");
}

/**
 * LAS CAPTURAS. Cada una es `<nombre>.webp` mas `<nombre>.json` con su
 * tamano real, y opcionalmente `<nombre>.marcas.json` con las marcas
 * numeradas. Las marcas van en coordenadas relativas (0 a 1) para que
 * el SVG encima de la imagen siga siendo exacto aunque la imagen se
 * escale al ancho de la columna.
 */
function cargarCapturas() {
  const mapa = new Map();
  if (!existsSync(DIR_CAPTURAS)) return mapa;
  for (const archivo of readdirSync(DIR_CAPTURAS)) {
    if (!archivo.endsWith(".webp")) continue;
    const nombre = archivo.replace(/\.webp$/, "");
    const datos = readFileSync(join(DIR_CAPTURAS, archivo)).toString("base64");
    const metaRuta = join(DIR_CAPTURAS, nombre + ".json");
    const meta = existsSync(metaRuta) ? JSON.parse(leer(metaRuta)) : { ancho: 1280, alto: 800 };
    const marcasRuta = join(DIR_CAPTURAS, nombre + ".marcas.json");
    const marcas = existsSync(marcasRuta) ? JSON.parse(leer(marcasRuta)) : [];
    mapa.set(nombre, (pie, ctx) => figuraCaptura(nombre, datos, meta, marcas, pie, ctx));
  }
  return mapa;
}

function figuraCaptura(nombre, datos, meta, marcas, pie, ctx) {
  const svg = marcas.length ? svgDeMarcas(marcas, meta) : "";
  const alt = pie ? escapar(pie.replace(/\[\[|\]\]/g, "")) : "Pantalla de Vetline Clinic";
  return [
    `<figure class="captura" id="${ctx.capituloId}-fig-${anclaDe(nombre)}">`,
    `<span class="lienzo">`,
    `<img src="data:image/webp;base64,${datos}" width="${meta.ancho}" height="${meta.alto}" alt="${alt}" loading="lazy" decoding="async">`,
    svg,
    `</span>`,
    pie ? `<figcaption>${ctx.enLinea(pie)}</figcaption>` : "",
    `</figure>`,
  ].join("\n");
}

/**
 * LAS MARCAS, EN SVG ENCIMA DE LA IMAGEN y no pintadas en ella, como
 * pide el prompt: asi el numero se puede leer a cualquier tamano, no se
 * pixela al imprimir, y si la captura se vuelve a tomar las marcas
 * siguen donde iban.
 */
function svgDeMarcas(marcas, meta) {
  // EL LIENZO VA EN PIXELES DE LA IMAGEN, no en porcentajes. Un
  // `transform="translate(68%, 40%)"` no es valido en SVG —el navegador
  // lo descarta y la chapa del numero se amontona en la esquina—, y eso
  // fue justamente lo que paso la primera vez. Con `viewBox` del tamano
  // real de la captura, las coordenadas son pixeles, el SVG se estira
  // junto con la imagen y los circulos siguen siendo circulos porque la
  // imagen conserva su proporcion.
  const W = meta.ancho || 1280;
  const H = meta.alto || 800;
  const piezas = marcas.map((m) => {
    const x = m.x * W;
    const y = m.y * H;
    const partes = [];
    if (m.ancho && m.alto) {
      partes.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(m.ancho * W).toFixed(1)}" height="${(m.alto * H).toFixed(1)}" rx="7" fill="none" stroke="#F47676" stroke-width="3" stroke-dasharray="8 5"/>`
      );
    }
    // LA CHAPA VA AL LADO DEL RECUADRO, NO ENCIMA. Sobre la esquina
    // tapaba justo la etiqueta del campo (la primera version tapaba
    // «¿Olvidaste tu contraseña?» entera). A la izquierda cuando hay
    // lugar, y si el elemento pega contra el borde izquierdo, a la
    // derecha. Circulo azul oscuro con el numero en blanco (13,4:1) y
    // un aro blanco que la despega de lo que haya debajo.
    const alturaCaja = (m.alto ?? 0) * H;
    const anchoCaja = (m.ancho ?? 0) * W;
    const cy = alturaCaja ? y + alturaCaja / 2 : y + 2;
    const cx = !anchoCaja ? x + 2 : x > 44 ? x - 24 : x + anchoCaja + 24;
    partes.push(
      `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})">` +
        `<circle r="17" fill="#102F59" stroke="#FFFFFF" stroke-width="3"/>` +
        `<text text-anchor="middle" dy="6.5" font-family="Montserrat, Segoe UI, sans-serif" font-size="19" font-weight="700" fill="#FFFFFF">${m.numero}</text>` +
        `</g>`
    );
    return partes.join("");
  });
  return `<svg class="marcas" aria-hidden="true" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${piezas.join("")}</svg>`;
}

function cargarEsquemas() {
  const mapa = new Map();
  if (!existsSync(DIR_ESQUEMAS)) return mapa;
  for (const archivo of readdirSync(DIR_ESQUEMAS)) {
    if (!archivo.endsWith(".svg")) continue;
    mapa.set(archivo.replace(/\.svg$/, ""), leer(join(DIR_ESQUEMAS, archivo)).trim());
  }
  return mapa;
}

// =====================================================================
// 3. EL GLOSARIO
// =====================================================================

/**
 * El glosario se escribe en un solo archivo con esta forma:
 *
 *   ## Cuenta por pagar
 *   corta: Lo que la clinica le debe a un proveedor.
 *   donde: [Finanzas › Cuentas por pagar](cap:finanzas#…)
 *   relacionado: proveedor, orden de compra
 *
 *   Definicion larga, en parrafos, con **negrita** y [[otros terminos]].
 *
 *   ejemplo: Recibe 40 cajas de vacuna y la factura…
 */
function cargarGlosario() {
  const ruta = join(DIR_CONTENIDO, "glosario.md");
  if (!existsSync(ruta)) return { entradas: [], porClave: new Map() };
  const { cuerpo } = leerConEncabezado(ruta);
  const bloques = cuerpo.split(/\n(?=## )/);
  const entradas = [];
  for (const b of bloques) {
    const m = b.match(/^##\s+(.+)$/m);
    if (!m) continue;
    const termino = m[1].trim();
    const resto = b.slice(b.indexOf("\n") + 1);
    const campo = (nombre) => {
      const r = resto.match(new RegExp("^" + nombre + ":\\s*(.+)$", "m"));
      return r ? r[1].trim() : "";
    };
    const definicion = resto
      .split("\n")
      .filter((l) => !/^(corta|donde|relacionado|ejemplo|sinonimos):/.test(l.trim()))
      .join("\n")
      .trim();
    entradas.push({
      termino,
      clave: termino.toLowerCase(),
      ancla: "glosario-" + anclaDe(termino),
      corta: campo("corta"),
      donde: campo("donde"),
      relacionado: campo("relacionado"),
      ejemplo: campo("ejemplo"),
      sinonimos: campo("sinonimos")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
      definicion,
    });
  }
  entradas.sort((a, b) => a.termino.localeCompare(b.termino, "es"));
  const porClave = new Map();
  for (const e of entradas) {
    porClave.set(e.clave, e);
    for (const s of e.sinonimos) porClave.set(s, e);
    if (!e.corta) fallar(`la entrada «${e.termino}» del glosario no tiene «corta:»`);
  }
  return { entradas, porClave };
}

// =====================================================================
// 4. ARMADO
// =====================================================================

const indiceContenido = JSON.parse(leer(join(DIR_CONTENIDO, "indice.json")));
const glosario = cargarGlosario();
const capturas = cargarCapturas();
const esquemas = cargarEsquemas();

const anclas = new Set();
const enlaces = [];
const terminosUsados = new Set();
// Los que se usan SOLO dentro del glosario (en el «relacionado» de otra
// entrada) no cuentan: lo que interesa saber es que termino no aparece
// en ningun capitulo del manual.
const terminosEnCapitulos = new Set();
// EN QUE CAPITULOS SE USA CADA TERMINO. Es lo que llena el «Dónde
// aparece» de la entrada del glosario sin que nadie lo escriba a mano:
// una lista escrita aparte envejece en cuanto se mueve una seccion, y
// esta sale de las mismas marcas [[termino]] del texto.
const usosPorTermino = new Map();
const capturasUsadas = new Set();
const esquemasUsados = new Set();
const secciones = [];
const capitulos = [];

// Primero se registran TODOS los capitulos y sus anclas conocidas, para
// que un enlace a un capitulo que se renderiza despues no de por roto.
for (const parte of indiceContenido.partes) {
  for (const archivo of parte.capitulos) {
    const { meta } = leerConEncabezado(join(DIR_CONTENIDO, archivo));
    anclas.add(meta.id);
    capitulos.push({ id: meta.id, titulo: meta.titulo, parte: parte.titulo, archivo, meta });
  }
}
for (const e of glosario.entradas) anclas.add(e.ancla);
anclas.add("glosario");

const enlacesDiferidos = [];

/**
 * Resuelve un enlace del marcado y lo deja anotado para comprobarlo.
 *
 * EL SIGNO DE PREGUNTA AL FINAL —`cap:agenda?`— es un ENLACE DIFERIDO: el
 * texto quiere enlazar a un capitulo que todavia no esta escrito. Se
 * dibuja como el nombre de la pantalla en negrita, y el dia que ese
 * capitulo exista se convierte solo en un enlace, sin que nadie tenga
 * que volver a recorrer el manual buscando donde faltaba uno. El
 * generador informa cuantos quedan sin resolver.
 *
 * Es lo contrario de dejar el enlace roto y «arreglarlo despues»: el
 * comprobador de enlaces sigue siendo estricto con todos los demas.
 */
function resolverEnlace(destino, visible, capituloId) {
  if (destino.endsWith("?")) {
    const limpio = destino.slice(0, -1);
    const id = limpio.startsWith("cap:") ? limpio.slice(4).split("#")[0] : null;
    if (!id || !anclas.has(id)) {
      enlacesDiferidos.push({ destino: limpio, desde: capituloId, visible });
      return `<strong>${escapar(visible)}</strong>`;
    }
    return resolverEnlace(limpio, visible, capituloId);
  }
  let objetivo = destino;
  let href;
  if (destino.startsWith("cap:")) {
    const sinPrefijo = destino.slice(4);
    const [cap, ancla] = sinPrefijo.split("#");
    objetivo = ancla ? cap + "-" + ancla : cap;
    href = "#" + cap + (ancla ? "." + cap + "-" + ancla : "");
  } else if (destino.startsWith("#")) {
    const a = destino.slice(1);
    objetivo = a.startsWith("glosario-") ? a : capituloId + "-" + a;
    href = "#" + (a.startsWith("glosario-") ? "glosario." + a : capituloId + "." + objetivo);
  } else {
    fallar(`enlace «${destino}» en ${capituloId}: tiene que ser #ancla, cap:capitulo o http(s)`);
    return escapar(visible);
  }
  enlaces.push({ destino: objetivo, desde: capituloId, visible });
  return `<a href="${escapar(href)}" data-interno="si" data-destino="${escapar(visible)}">${escapar(visible)}</a>`;
}

const cuerpos = [];

for (const cap of capitulos) {
  const { meta, cuerpo } = leerConEncabezado(join(DIR_CONTENIDO, cap.archivo));
  const ctx = {
    capituloId: meta.id,
    glosario: glosario.porClave,
    capturas,
    esquemas,
    avisar,
    registrarAncla: (a) => anclas.add(a),
    registrarSeccion: (s) => secciones.push({ ...s, capitulo: meta.id, donde: meta.titulo }),
    registrarTermino: (t) => {
      terminosUsados.add(t);
      terminosEnCapitulos.add(t);
      const e = glosario.porClave.get(t);
      if (!e) return;
      if (!usosPorTermino.has(e.clave)) usosPorTermino.set(e.clave, new Map());
      usosPorTermino.get(e.clave).set(meta.id, meta.titulo);
    },
    usarCaptura: (n) => capturasUsadas.add(n),
    usarEsquema: (n) => esquemasUsados.add(n),
    resolverEnlace: (d, v) => resolverEnlace(d, v, meta.id),
  };
  ctx.enLinea = (s) => renderizar(s, ctx).replace(/^<p>|<\/p>$/g, "");

  const html = renderizar(cuerpo, ctx);
  cap.origen = meta.origen ?? "sistema";
  cap.modulo = meta.modulo ?? "";
  cuerpos.push(
    [
      `<section class="capitulo" id="${meta.id}" data-origen="${escapar(cap.origen)}">`,
      `<h1>${escapar(meta.titulo)}</h1>`,
      meta.bajada ? `<p class="bajada">${ctx.enLinea(meta.bajada)}</p>` : "",
      html,
      `</section>`,
    ].join("\n")
  );

  // El texto plano de cada seccion, para el buscador.
  const plano = html
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  cap.textoPlano = plano;
}

// --- El glosario, como capitulo propio -------------------------------

{
  const html = glosario.entradas
    .map((e) => {
      const ctx = {
        capituloId: "glosario",
        glosario: glosario.porClave,
        capturas,
        esquemas,
        avisar,
        registrarAncla: (a) => anclas.add(a),
        registrarSeccion: () => {},
        registrarTermino: (t) => terminosUsados.add(t),
        usarCaptura: (n) => capturasUsadas.add(n),
        usarEsquema: (n) => esquemasUsados.add(n),
        resolverEnlace: (d, v) => resolverEnlace(d, v, "glosario"),
      };
      ctx.enLinea = (s) => renderizar(s, ctx).replace(/^<p>|<\/p>$/g, "");
      const campos = [];
      if (e.ejemplo)
        campos.push(`<p class="campo"><span class="rotulo">En la clínica</span>${ctx.enLinea(e.ejemplo)}</p>`);
      // DONDE APARECE, calculado. Si la entrada trae su propio
      // «donde:» manda ese —a veces conviene apuntar a una pantalla
      // concreta—; si no, se arma con los capitulos que de verdad
      // marcaron el termino.
      const usos = usosPorTermino.get(e.clave);
      const donde = e.donde
        ? e.donde
        : usos && usos.size
          ? [...usos.entries()].map(([id, titulo]) => `[${titulo}](cap:${id})`).join(' · ')
          : '';
      if (donde)
        campos.push(`<p class="campo"><span class="rotulo">Dónde aparece</span>${ctx.enLinea(donde)}</p>`);
      if (e.relacionado)
        campos.push(
          `<p class="campo"><span class="rotulo">Relacionado</span>${ctx.enLinea(
            e.relacionado
              .split(",")
              .map((t) => `[[${t.trim()}]]`)
              .join(", ")
          )}</p>`
        );
          secciones.push({ ancla: e.ancla, titulo: e.termino, capitulo: "glosario", donde: "Glosario" });
      return [
        `<div class="entrada-glosario">`,
        `<h3 id="${e.ancla}">${escapar(e.termino)}</h3>`,
        ctx.enLinea(e.definicion || e.corta),
        ...campos,
        `</div>`,
      ].join("\n");
    })
    .join("\n");

  cuerpos.push(
    [
      `<section class="capitulo" id="glosario" data-origen="sistema">`,
      `<h1>Glosario</h1>`,
      `<p class="bajada">Todos los términos que el manual usa, en orden alfabético. Cada uno con una definición llana, un ejemplo de clínica y dónde aparece en el sistema.</p>`,
      html,
      `</section>`,
    ].join("\n")
  );
  capitulos.push({
    id: "glosario",
    titulo: "Glosario",
    parte: "Consulta rápida",
    origen: "sistema",
    textoPlano: glosario.entradas.map((e) => e.termino + " " + e.corta).join(" "),
  });
}

// --- LA PORTADA: tarjetas grandes, una por capitulo ------------------
//
// Es lo primero que se ve y el lugar al que se vuelve con un clic desde
// cualquier parte (el nombre de la barra de arriba). Cada tarjeta trae
// el icono del modulo —el mismo que la opcion del menu de la
// aplicacion—, su nombre y la linea de `resumen` del capitulo. La
// division en grupos sale de `indice.json`.

{
  const porIdCap = new Map(capitulos.map((c) => [c.id, c]));
  const tarjeta = (id, chica) => {
    const c = porIdCap.get(id);
    if (!c) {
      fallar(`la portada nombra el capitulo «${id}», que no existe`);
      return "";
    }
    const resumen = c.meta?.resumen ?? "";
    const activar = c.meta?.modulo
      ? `<span class="activar">Necesita el módulo ${escapar(c.meta.modulo)}</span>`
      : "";
    return [
      `<a class="tarjeta" href="#${c.id}">`,
      `<span class="chapa">${icono(c.meta?.icono ?? "panel")}</span>`,
      `<span class="nombre">${escapar(c.titulo)}</span>`,
      resumen ? `<span class="para-que">${escapar(resumen)}</span>` : "",
      chica ? "" : activar,
      `</a>`,
    ].join("");
  };

  const grupos = (indiceContenido.portada?.grupos ?? []).map((g) => {
    const chica = Boolean(g.chicas);
    return [
      `<h2>${escapar(g.titulo)}</h2>`,
      `<div class="tarjetas${chica ? " chicas" : ""}">`,
      g.capitulos.map((id) => tarjeta(id, chica)).join("\n"),
      `</div>`,
    ].join("\n");
  });

  cuerpos.unshift(
    [
      `<section class="capitulo portada" id="portada" data-origen="sistema">`,
      `<h1>${escapar(indiceContenido.portada?.titulo ?? "Manual de usuario")}</h1>`,
      `<p class="bajada">${escapar(indiceContenido.portada?.bajada ?? "")}</p>`,
      ...grupos,
      `</section>`,
    ].join("\n")
  );
  capitulos.unshift({
    id: "portada",
    titulo: indiceContenido.portada?.titulo ?? "Manual de usuario",
    parte: "",
    origen: "sistema",
    textoPlano: "",
  });
  anclas.add("portada");
}

// =====================================================================
// 5. COMPROBACIONES
// =====================================================================

for (const e of enlaces) {
  if (!anclas.has(e.destino)) {
    fallar(`enlace roto: «${e.visible}» en ${e.desde} apunta a «${e.destino}», que no existe`);
  }
}

const sinUsar = glosario.entradas.filter((e) => !terminosEnCapitulos.has(e.clave));
const capturasSinUsar = [...capturas.keys()].filter((n) => !capturasUsadas.has(n));
const esquemasSinUsar = [...esquemas.keys()].filter((n) => !esquemasUsados.has(n));

// =====================================================================
// 6. EL ARCHIVO
// =====================================================================

function indiceLateral() {
  // La portada, arriba de todo y sin grupo: es el camino de vuelta.
  const inicio =
    '<div class="parte"><ul><li>' +
    '<a href="#portada" data-capitulo="portada">Portada</a>' +
    "</li></ul></div>";
  const partes = indiceContenido.partes.map((parte) => {
    const items = parte.capitulos
      .map((archivo) => {
        const cap = capitulos.find((c) => c.archivo === archivo);
        const subs = secciones.filter((s) => s.capitulo === cap.id);
        const sub = subs.length
          ? `<ul class="subindice">${subs
              .map(
                (s) =>
                  `<li><a href="#${cap.id}.${s.ancla}" data-capitulo="${cap.id}" data-ancla="${s.ancla}">${escapar(
                    s.titulo
                  )}</a></li>`
              )
              .join("")}</ul>`
          : "";
        return `<li><a href="#${cap.id}" data-capitulo="${cap.id}">${escapar(cap.titulo)}</a>${sub}</li>`;
      })
      .join("");
    return [
      `<div class="parte">`,
      `<button type="button" aria-expanded="true">${escapar(parte.titulo)}<span class="flecha" aria-hidden="true">▾</span></button>`,
      `<ul>${items}</ul>`,
      `</div>`,
    ].join("");
  });

  const subsGlosario = secciones.filter((s) => s.capitulo === "glosario");
  partes.push(
    [
      `<div class="parte">`,
      `<button type="button" aria-expanded="true">Glosario<span class="flecha" aria-hidden="true">▾</span></button>`,
      `<ul><li><a href="#glosario" data-capitulo="glosario">Todos los términos (${subsGlosario.length})</a></li></ul>`,
      `</div>`,
    ].join("")
  );
  return [inicio, ...partes].join("\n");
}

function navegacionEntreCapitulos() {
  return capitulos
    .map((c, i) => {
      const anterior = capitulos[i - 1];
      const siguiente = capitulos[i + 1];
      return [
        `<nav class="navegacion-capitulos" data-de="${c.id}">`,
        anterior
          ? `<a class="anterior" href="#${anterior.id}"><span class="rotulo">Anterior</span>${escapar(anterior.titulo)}</a>`
          : `<span></span>`,
        siguiente
          ? `<a class="siguiente" href="#${siguiente.id}"><span class="rotulo">Siguiente</span>${escapar(siguiente.titulo)}</a>`
          : `<span></span>`,
        `</nav>`,
      ].join("");
    })
    .join("\n");
}

const datosBusqueda = {
  capitulos: capitulos.map((c) => ({ id: c.id, titulo: c.titulo, parte: c.parte })),
  secciones: [
    ...capitulos.map((c) => ({
      ref: c.id,
      capitulo: c.id,
      titulo: c.titulo,
      donde: c.parte,
      // EL TEXTO ENTERO del capitulo, no un recorte: el buscador tiene
      // que encontrar la palabra aunque este en la ultima tabla. Lo que
      // esto suma al archivo es texto plano comprimible, y es lo que
      // hace que buscar sirva de algo.
      texto: c.textoPlano || "",
    })),
    ...secciones.map((s) => ({
      ref: s.capitulo + "." + s.ancla,
      capitulo: s.capitulo,
      titulo: s.titulo,
      donde: s.donde,
      texto: "",
    })),
  ],
};

const html = [
  "<!doctype html>",
  '<html lang="es-CR">',
  "<head>",
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  "<title>Vetline Clinic · Manual de usuario</title>",
  '<meta name="description" content="Manual de usuario de Vetline Clinic: la guía de la clínica para agenda, expediente, caja, facturación, inventario, compras, finanzas, CRM y reportes.">',
  "<style>",
  fuentesCss(),
  leer(join(AQUI, "tema.css")),
  "</style>",
  "</head>",
  "<body>",
  '<header class="barra">',
  '<button type="button" id="boton-menu" class="boton-menu" aria-label="Mostrar el índice">☰</button>',
  '<a class="marca" href="#portada" title="Volver a la portada">Vetline Clinic <em>· Manual de usuario</em></a>',
  '<span class="separador"></span>',
  '<div class="buscador">',
  '<input type="search" id="busqueda" placeholder="Buscar en el manual…" autocomplete="off" aria-label="Buscar en el manual">',
  '<div class="resultados" id="resultados" role="listbox"></div>',
  "</div>",
  "</header>",
  '<div class="disposicion">',
  '<aside class="indice" id="indice" aria-label="Índice del manual">',
  indiceLateral(),
  "</aside>",
  '<main class="lectura">',
  '<nav class="migas" id="migas" aria-label="Migas de pan"></nav>',
  '<div class="portada-impresion"><h1>Vetline Clinic</h1><p>Manual de usuario</p></div>',
  cuerpos.join("\n"),
  navegacionEntreCapitulos(),
  "</main>",
  "</div>",
  '<div class="coincidencias" id="coincidencias" role="status">',
  '<span class="cuenta" id="cuenta-coincidencias">0 de 0</span>',
  '<button type="button" class="anterior" aria-label="Coincidencia anterior">‹</button>',
  '<button type="button" class="siguiente" aria-label="Coincidencia siguiente">›</button>',
  '<button type="button" class="cerrar" aria-label="Quitar el resaltado">×</button>',
  '</div>',
  '<button type="button" class="volver-arriba" id="volver-arriba" aria-label="Volver arriba">↑</button>',
  "<script>window.__MANUAL__=" + JSON.stringify(datosBusqueda) + ";</script>",
  "<script>",
  leer(join(AQUI, "app.js")),
  "</script>",
  "</body>",
  "</html>",
].join("\n");

const bytes = Buffer.byteLength(html, "utf8");
if (bytes > TOPE_BYTES) {
  fallar(
    `el archivo pesaria ${(bytes / 1024 / 1024).toFixed(1)} MB y el tope es 40 MB; baje la calidad de las capturas antes de quitar ninguna`
  );
}

// =====================================================================
// 7. INFORME
// =====================================================================

if (errores.length) {
  console.error("\nNO SE ESCRIBIO NADA. " + errores.length + (errores.length === 1 ? " error:" : " errores:"));
  for (const e of errores) console.error("  · " + e);
  process.exit(1);
}

writeFileSync(SALIDA, html, "utf8");

const porEspecificacion = capitulos.filter((c) => c.origen === "especificacion");
const mixtos = capitulos.filter((c) => c.origen === "mixto");

console.log("Escrito " + SALIDA);
console.log(
  "  " +
    (bytes / 1024 / 1024).toFixed(2) +
    " MB · " +
    capitulos.length +
    " capitulos · " +
    capturasUsadas.size +
    " capturas · " +
    esquemasUsados.size +
    " esquemas · " +
    glosario.entradas.length +
    " entradas de glosario · " +
    enlaces.length +
    " enlaces internos, todos vivos"
);
console.log("  contraste: " + medidas.map((m) => m.medido + ":1").join(" ") + " (minimo AA en los " + medidas.length + " pares)");

if (porEspecificacion.length || mixtos.length) {
  console.log("\nSecciones con origen «especificacion» (todavia sin capturas reales):");
  for (const c of [...porEspecificacion, ...mixtos]) console.log("  · " + c.id + " — " + c.titulo + " (" + c.origen + ")");
}
if (enlacesDiferidos.length) {
  const porDestino = new Map();
  for (const e of enlacesDiferidos) {
    const k = e.destino.replace(/^cap:/, "");
    porDestino.set(k, (porDestino.get(k) ?? 0) + 1);
  }
  console.log(
    "\nEnlaces diferidos (el capitulo todavia no existe; se vuelven enlaces solos cuando exista): " +
      [...porDestino.entries()].map(([k, n]) => k + " x" + n).join(", ")
  );
}
if (sinUsar.length) console.log("\nTerminos del glosario que ningun capitulo usa todavia: " + sinUsar.map((e) => e.termino).join(", "));
if (capturasSinUsar.length) console.log("Capturas en disco que ningun capitulo usa: " + capturasSinUsar.join(", "));
if (esquemasSinUsar.length) console.log("Esquemas en disco que ningun capitulo usa: " + esquemasSinUsar.join(", "));
if (avisos.length) {
  console.log("\nAvisos:");
  for (const a of avisos) console.log("  · " + a);
}

// Un resumen leible por el avance y por el informe final.
writeFileSync(
  join(AQUI, "ultimo-generado.json"),
  JSON.stringify(
    {
      bytes,
      mb: Number((bytes / 1024 / 1024).toFixed(2)),
      capitulos: capitulos.map((c) => ({ id: c.id, titulo: c.titulo, parte: c.parte, origen: c.origen })),
      capturas: capturasUsadas.size,
      esquemas: esquemasUsados.size,
      glosario: glosario.entradas.length,
      enlacesInternos: enlaces.length,
      contraste: medidas,
      enlacesDiferidos: enlacesDiferidos.length,
      capitulosQueFaltan: [...new Set(enlacesDiferidos.map((e) => e.destino.replace(/^cap:/, "")))].sort(),
      terminosSinUsar: sinUsar.map((e) => e.termino),
      capturasSinUsar,
      avisos,
    },
    null,
    1
  ),
  "utf8"
);
