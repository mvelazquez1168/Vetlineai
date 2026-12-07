// ---------------------------------------------------------------------
// EL MARCADO DEL MANUAL — un dialecto corto de Markdown, propio
//
// POR QUE PROPIO Y NO UNA BIBLIOTECA. El manual necesita ocho cosas que
// Markdown no tiene —recuadros, capturas con marcas numeradas, esquemas
// en SVG, terminos del glosario, pasos con «lo que se ve despues»,
// secciones de sedes salteables, teclas y comprobacion de enlaces— y
// todas se implementan como complementos de la biblioteca que se elija.
// Un dialecto de 300 lineas que hace exactamente eso es menos codigo que
// los complementos, y el comprobador de enlaces puede ser exacto en vez
// de buscar con una expresion regular sobre el HTML ya armado.
//
// QUE ENTIENDE
//
//   ## Titulo / ### Titulo / #### Titulo
//   parrafos, **negrita**, *cursiva*, `codigo`
//   - listas       1. listas numeradas      (anidadas con dos espacios)
//   | tablas | con | encabezado |
//   > cita
//
//   :::antes Titulo opcional        recuadro «Antes de empezar»
//   :::importante                   recuadro «Importante»
//   :::consejo                      recuadro «Consejo»
//   :::irreversible                 recuadro «Esto no se puede deshacer»
//   :::sedes                        «Si la clinica tiene varias sedes»
//   :::
//
//   :::pasos                        lista de pasos (uno por accion)
//   1. Haga clic en **Cobrar**.
//      > Se abre el panel de cobro con el saldo de la cuenta.
//   :::
//
//   {{captura nombre | pie de la figura}}
//   {{esquema nombre | pie del esquema}}
//   {{partes
//   1. La barra superior...
//   }}
//   {{tecla Ctrl+K}}
//   [[termino]]  [[termino|como se lee en el texto]]
//   [texto](#ancla-de-este-capitulo)  [texto](cap:otro-capitulo)
//   [texto](cap:otro-capitulo#ancla)  [texto](https://…)
// ---------------------------------------------------------------------

/** Pasa un titulo a un ancla: sin tildes, en minusculas y con guiones. */
export function anclaDe(texto) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

export function escapar(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// SENTINELAS CON CARACTERES DE CONTROL, no con espacios y un numero:
// escapar() no los toca y no pueden aparecer en el texto escrito a mano,
// asi que devolver cada trozo a su lugar es exacto. Con " 3 " bastaba un
// «capitulo 3 » del texto para romperlo.
const SENTINELA_A = String.fromCharCode(1);
const SENTINELA_B = String.fromCharCode(2);
const RE_SENTINELA = new RegExp(SENTINELA_A + "(\\d+)" + SENTINELA_B, "g");

const RECUADROS = {
  antes: { clase: "antes", titulo: "Antes de empezar", icono: "lista" },
  importante: { clase: "importante", titulo: "Importante", icono: "aviso" },
  consejo: { clase: "consejo", titulo: "Consejo", icono: "idea" },
  irreversible: { clase: "irreversible", titulo: "Esto no se puede deshacer", icono: "candado" },
};

const ICONOS = {
  lista:
    '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h10M4 12h10M4 18h7"/><path d="M18 5.5l2 2 3-3.5"/></svg>',
  aviso:
    '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3.5l9 16H3l9-16z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>',
  idea:
    '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 00-3.5 10.9c.6.5.9 1.2.9 1.9V16h5.2v-.2c0-.7.3-1.4.9-1.9A6 6 0 0012 3z"/></svg>',
  candado:
    '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/></svg>',
  sedes:
    '<svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 20.5h18"/><path d="M5 20.5V10l4-3 4 3v10.5"/><path d="M13 20.5V13l3-2 3 2v7.5"/></svg>',
};

/**
 * EL CONTEXTO que el marcado necesita del generador:
 *   capituloId     para armar las anclas de este capitulo
 *   glosario       Map de termino -> { ancla, corta }
 *   capturas       Map de nombre  -> { html, pie }  (ya armadas, con marcas)
 *   esquemas       Map de nombre  -> svg
 *   registrarEnlace(destino, desde)   para el comprobador
 *   registrarAncla(ancla)
 *   registrarTermino(termino, desde)
 *   avisar(mensaje)
 */
export function renderizar(texto, ctx) {
  const lineas = texto.replace(/\r\n/g, "\n").split("\n");
  const salida = [];
  let i = 0;

  const enLinea = (s) => enLineaCon(s, ctx);

  while (i < lineas.length) {
    const linea = lineas[i];

    // --- linea vacia
    if (!linea.trim()) {
      i++;
      continue;
    }

    // --- bloques :::
    const abre = linea.match(/^:::(\w+)\s*(.*)$/);
    if (abre) {
      const tipo = abre[1];
      const resto = abre[2].trim();
      const cuerpo = [];
      i++;
      let anidado = 0;
      while (i < lineas.length) {
        if (/^:::\w+/.test(lineas[i])) anidado++;
        if (/^:::\s*$/.test(lineas[i])) {
          if (anidado === 0) break;
          anidado--;
        }
        cuerpo.push(lineas[i]);
        i++;
      }
      i++; // el ::: de cierre
      salida.push(bloque(tipo, resto, cuerpo.join("\n"), ctx));
      continue;
    }

    // --- titulos
    const tit = linea.match(/^(#{2,4})\s+(.*)$/);
    if (tit) {
      const nivel = tit[1].length;
      const crudo = tit[2].trim();
      const ancla = ctx.capituloId + "-" + anclaDe(crudo);
      ctx.registrarAncla(ancla);
      salida.push(
        `<h${nivel} id="${ancla}">${enLinea(crudo)}</h${nivel}>`
      );
      if (nivel === 2) ctx.registrarSeccion({ ancla, titulo: crudo });
      i++;
      continue;
    }

    // --- tabla
    if (linea.includes("|") && /^\s*\|/.test(linea) && /^\s*\|[\s:|-]+\|\s*$/.test(lineas[i + 1] ?? "")) {
      const filas = [];
      while (i < lineas.length && /^\s*\|/.test(lineas[i])) {
        filas.push(lineas[i]);
        i++;
      }
      salida.push(tabla(filas, ctx));
      continue;
    }

    // --- cita
    if (/^>\s?/.test(linea)) {
      const trozos = [];
      while (i < lineas.length && /^>\s?/.test(lineas[i])) {
        trozos.push(lineas[i].replace(/^>\s?/, ""));
        i++;
      }
      salida.push(`<blockquote>${enLinea(trozos.join(" "))}</blockquote>`);
      continue;
    }

    // --- listas
    if (/^\s*([-*]|\d+\.)\s+/.test(linea)) {
      const trozos = [];
      while (i < lineas.length && (/^\s*([-*]|\d+\.)\s+/.test(lineas[i]) || /^\s{2,}\S/.test(lineas[i]))) {
        trozos.push(lineas[i]);
        i++;
      }
      salida.push(lista(trozos, ctx));
      continue;
    }

    // --- directiva suelta en su propia linea
    const sola = linea.match(/^\{\{(captura|esquema|partes)\b([\s\S]*)$/);
    if (sola) {
      // `partes` puede abarcar varias lineas hasta un }} solo.
      let crudo = linea;
      while (!/\}\}\s*$/.test(crudo) && i + 1 < lineas.length) {
        i++;
        crudo += "\n" + lineas[i];
      }
      i++;
      salida.push(directivaDeBloque(crudo, ctx));
      continue;
    }

    // --- parrafo
    const trozos = [];
    while (
      i < lineas.length &&
      lineas[i].trim() &&
      !/^(#{2,4}\s|:::|>\s?|\s*([-*]|\d+\.)\s)/.test(lineas[i]) &&
      !/^\{\{(captura|esquema|partes)\b/.test(lineas[i])
    ) {
      trozos.push(lineas[i]);
      i++;
    }
    salida.push(`<p>${enLinea(trozos.join(" "))}</p>`);
  }

  return salida.join("\n");
}

function bloque(tipo, resto, cuerpo, ctx) {
  if (RECUADROS[tipo]) {
    const r = RECUADROS[tipo];
    const titulo = resto || r.titulo;
    return [
      `<div class="recuadro ${r.clase}">`,
      `<p class="titulo">${ICONOS[r.icono]}${escapar(titulo)}</p>`,
      renderizar(cuerpo, ctx),
      `</div>`,
    ].join("\n");
  }

  if (tipo === "sedes") {
    // SALTEABLE A PROPOSITO: una clinica de un solo local tiene que
    // poder leer el manual sin tropezar con esto, asi que va en un
    // <details> cerrado y marcado. En papel se imprime abierto.
    const titulo = resto || "Si la clínica tiene varias sedes";
    return [
      `<details class="sedes">`,
      `<summary>${ICONOS.sedes}<span>${escapar(titulo)}</span><span class="nota">— saltéela si su clínica tiene un solo local</span></summary>`,
      `<div class="cuerpo">`,
      renderizar(cuerpo, ctx),
      `</div></details>`,
    ].join("\n");
  }

  if (tipo === "pasos") {
    return pasos(cuerpo, ctx);
  }

  ctx.avisar(`bloque «:::${tipo}» desconocido en ${ctx.capituloId}`);
  return renderizar(cuerpo, ctx);
}

/**
 * LOS PASOS. Uno por accion, numerados, y la cita de abajo es «lo que
 * se ve despues de ese paso» —que el prompt pide en cada paso a paso—.
 */
function pasos(cuerpo, ctx) {
  const lineas = cuerpo.split("\n");
  const items = [];
  let actual = null;
  for (const l of lineas) {
    const m = l.match(/^\s*(?:\d+\.|[-*])\s+(.*)$/);
    if (m) {
      if (actual) items.push(actual);
      actual = { texto: [m[1]], vera: [] };
      continue;
    }
    const v = l.match(/^\s*>\s?(.*)$/);
    if (v && actual) {
      actual.vera.push(v[1]);
      continue;
    }
    if (actual && l.trim()) actual.texto.push(l.trim());
  }
  if (actual) items.push(actual);

  const html = items.map((it) => {
    const cuerpoPaso = enLineaCon(it.texto.join(" "), ctx);
    const vera = it.vera.length
      ? `<span class="vera">${enLineaCon(it.vera.join(" "), ctx)}</span>`
      : "";
    return `<li>${cuerpoPaso}${vera}</li>`;
  });
  return `<ol class="pasos">\n${html.join("\n")}\n</ol>`;
}

function tabla(filas, ctx) {
  // LA BARRA ESCAPADA (\|) NO PARTE LA CELDA, y hace falta de verdad:
  // un termino del glosario con texto propio se escribe [[clave|texto]],
  // y esa barra adentro de una tabla partia la fila en una celda de mas.
  // El resultado no era un error de compilacion sino columnas corridas y
  // un «]]» suelto en la pantalla, que es peor: nadie lo ve hasta que
  // alguien lee esa tabla.
  const celdas = (l) =>
    l
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replace(/\\\|/g, "|"));
  const encabezado = celdas(filas[0]);
  const cuerpo = filas.slice(2).map(celdas);
  // UNA FILA CON MAS CELDAS QUE EL ENCABEZADO es, casi siempre, una
  // barra sin escapar adentro de [[termino|texto]]. No rompe el build
  // —la tabla se dibuja igual— y por eso hay que avisarlo: si no, se
  // descubre leyendo el manual terminado.
  for (const f of cuerpo) {
    if (f.length > encabezado.length) {
      ctx.avisar(
        `una fila de tabla en ${ctx.capituloId} tiene ${f.length} celdas y el encabezado ` +
          `${encabezado.length}: revise si hay una barra sin escapar (\|) adentro de la fila`
      );
    }
  }
  const th = encabezado.map((c) => `<th>${enLineaCon(c, ctx)}</th>`).join("");
  const tr = cuerpo
    .map((f) => `<tr>${f.map((c) => `<td>${enLineaCon(c, ctx)}</td>`).join("")}</tr>`)
    .join("\n");
  return `<div class="tabla-envoltura"><table><thead><tr>${th}</tr></thead><tbody>\n${tr}\n</tbody></table></div>`;
}

/** Listas con un nivel de anidado, que es todo lo que usa el manual. */
function lista(trozos, ctx) {
  const raiz = { ordenada: /^\s*\d+\./.test(trozos[0]), items: [] };
  let actual = null;
  for (const l of trozos) {
    const m = l.match(/^(\s*)(?:(\d+)\.|[-*])\s+(.*)$/);
    if (m) {
      const sangria = m[1].length;
      if (sangria >= 2 && actual) {
        if (!actual.hijos) actual.hijos = { ordenada: Boolean(m[2]), items: [] };
        actual.hijos.items.push({ texto: [m[3]] });
      } else {
        actual = { texto: [m[3]] };
        raiz.items.push(actual);
      }
      continue;
    }
    // continuacion de la linea anterior
    const destino = actual?.hijos?.items?.length
      ? actual.hijos.items[actual.hijos.items.length - 1]
      : actual;
    if (destino) destino.texto.push(l.trim());
  }

  const pintar = (nodo) => {
    const et = nodo.ordenada ? "ol" : "ul";
    const items = nodo.items
      .map(
        (it) =>
          `<li>${enLineaCon(it.texto.join(" "), ctx)}${it.hijos ? pintar(it.hijos) : ""}</li>`
      )
      .join("\n");
    return `<${et}>\n${items}\n</${et}>`;
  };
  return pintar(raiz);
}

function directivaDeBloque(crudo, ctx) {
  const m = crudo.match(/^\{\{(captura|esquema|partes)\s*([\s\S]*?)\}\}\s*$/);
  if (!m) {
    ctx.avisar(`directiva mal cerrada en ${ctx.capituloId}: ${crudo.slice(0, 60)}`);
    return "";
  }
  const tipo = m[1];
  const argumento = m[2].trim();

  if (tipo === "partes") {
    const items = argumento
      .split("\n")
      .map((l) => l.replace(/^\s*(?:\d+\.|[-*])\s+/, "").trim())
      .filter(Boolean);
    return [
      `<ol class="partes-de-la-pantalla">`,
      ...items.map((t) => `<li>${enLineaCon(t, ctx)}</li>`),
      `</ol>`,
    ].join("\n");
  }

  const [nombre, ...pieTrozos] = argumento.split("|");
  const pie = pieTrozos.join("|").trim();
  const clave = nombre.trim();

  if (tipo === "captura") {
    const fig = ctx.capturas.get(clave);
    if (!fig) {
      ctx.avisar(`falta la captura «${clave}» (la pide ${ctx.capituloId})`);
      return `<figure class="captura"><figcaption>Falta la captura «${escapar(clave)}».</figcaption></figure>`;
    }
    ctx.usarCaptura(clave);
    return fig(pie, ctx);
  }

  const svg = ctx.esquemas.get(clave);
  if (!svg) {
    ctx.avisar(`falta el esquema «${clave}» (lo pide ${ctx.capituloId})`);
    return `<figure class="esquema"><figcaption>Falta el esquema «${escapar(clave)}».</figcaption></figure>`;
  }
  ctx.usarEsquema(clave);
  return [
    `<figure class="esquema">`,
    svg,
    pie ? `<figcaption>${enLineaCon(pie, ctx)}</figcaption>` : "",
    `</figure>`,
  ].join("\n");
}

/**
 * EL MARCADO DE UNA LINEA. El orden importa: primero se protege el
 * codigo entre comillas invertidas, para que lo de adentro no se
 * interprete, y al final se devuelve a su lugar.
 */
export function enLineaCon(s, ctx) {
  const guardados = [];
  let t = String(s);

  const guardar = (html) => {
    guardados.push(html);
    return SENTINELA_A + (guardados.length - 1) + SENTINELA_B;
  };

  // `codigo`
  t = t.replace(/`([^`]+)`/g, (_, c) => guardar(`<code>${escapar(c)}</code>`));

  // {{tecla Ctrl+K}}
  t = t.replace(/\{\{tecla\s+([^}]+)\}\}/g, (_, k) =>
    guardar(
      k
        .trim()
        .split("+")
        .map((p) => `<kbd>${escapar(p.trim())}</kbd>`)
        .join("<span aria-hidden=\"true\"> + </span>")
    )
  );

  // [[termino]] y [[termino|texto]]
  t = t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, termino, visible) => {
    const clave = termino.trim();
    const entrada = ctx.glosario.get(clave.toLowerCase());
    if (!entrada) {
      ctx.avisar(`el termino «${clave}» no esta en el glosario (lo usa ${ctx.capituloId})`);
      return guardar(escapar(visible ?? clave));
    }
    ctx.registrarTermino(clave.toLowerCase());
    return guardar(
      `<a class="termino" href="#${entrada.ancla}" data-corta="${escapar(entrada.corta)}" data-termino="${escapar(entrada.termino)}">${escapar(visible ?? clave)}</a>`
    );
  });

  // enlaces
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, visible, destino) => {
    const d = destino.trim();
    if (/^https?:/.test(d)) {
      return guardar(`<a href="${escapar(d)}" rel="noreferrer">${escapar(visible)}</a>`);
    }
    const resuelto = ctx.resolverEnlace(d, visible);
    return guardar(resuelto);
  });

  t = escapar(t);

  // **negrita** y *cursiva*
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[\s(«"])\*([^*\n]+)\*(?=[\s).,;:!?»"]|$)/g, "$1<em>$2</em>");

  t = t.replace(RE_SENTINELA, (_, n) => guardados[Number(n)]);
  return t;
}
