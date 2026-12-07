/* =====================================================================
   LO QUE EL MANUAL HACE EN EL NAVEGADOR

   Sin servidor y sin conexion: todo lo que hay aca trabaja sobre el
   mismo archivo. Son siete cosas:

     1. la portada de tarjetas y un capitulo a la vez (en papel se
        imprime todo);
     2. el indice lateral que sigue donde se esta, con partes plegables;
     3. las migas de pan;
     4. el buscador tipo navegador: busca mientras se escribe, sin
        tildes ni mayusculas, tolera un error de escritura, agrupa por
        capitulo y cada resultado es un vinculo al punto exacto;
     5. la palabra buscada queda RESALTADA en el texto al llegar, con
        «anterior / siguiente» para recorrer las coincidencias;
     6. los globos del glosario al pasar el cursor;
     7. «volver arriba» y el menu del celular.

   DATOS es el indice de busqueda que escribio el generador. No hay nada
   que pedirle a ningun servidor.
   ===================================================================== */
(function () {
  "use strict";

  var DATOS = window.__MANUAL__ || { secciones: [], capitulos: [] };
  document.documentElement.classList.add("con-js");

  var indice = document.getElementById("indice");
  var migas = document.getElementById("migas");
  var capitulos = Array.prototype.slice.call(document.querySelectorAll(".capitulo"));
  var navegaciones = Array.prototype.slice.call(document.querySelectorAll(".navegacion-capitulos"));
  var PORTADA = "portada";
  var porId = {};
  capitulos.forEach(function (c) {
    porId[c.id] = c;
  });

  function escapar(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function normalizar(s) {
    return String(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  }

  // ------------------------------------------------- un capitulo a la vez

  function infoDe(id) {
    for (var i = 0; i < DATOS.capitulos.length; i++) {
      if (DATOS.capitulos[i].id === id) return DATOS.capitulos[i];
    }
    return null;
  }

  function mostrar(id, ancla) {
    var destino = porId[id] ? id : PORTADA;

    capitulos.forEach(function (c) {
      if (c.id === destino) c.setAttribute("data-activo", "si");
      else c.removeAttribute("data-activo");
    });
    navegaciones.forEach(function (n) {
      if (n.getAttribute("data-de") === destino) n.setAttribute("data-activo", "si");
      else n.removeAttribute("data-activo");
    });

    var enlaces = indice.querySelectorAll("a[data-capitulo]");
    Array.prototype.forEach.call(enlaces, function (a) {
      var esCapitulo = a.getAttribute("data-capitulo") === destino;
      var esSubseccion = Boolean(a.getAttribute("data-ancla"));
      if (esCapitulo && !esSubseccion) a.setAttribute("data-activo", "si");
      else a.removeAttribute("data-activo");
      var li = a.parentNode;
      if (li && li.tagName === "LI" && !esSubseccion) {
        if (esCapitulo) {
          li.setAttribute("data-abierto", "si");
          var parte = a.closest(".parte");
          if (parte) parte.removeAttribute("data-plegada");
        } else {
          li.removeAttribute("data-abierto");
        }
      }
    });

    var info = infoDe(destino);
    document.title = (info && destino !== PORTADA ? info.titulo + " · " : "") + "Vetline Clinic · Manual de usuario";
    if (destino === PORTADA) {
      migas.innerHTML = "";
    } else {
      migas.innerHTML =
        '<a href="#' + PORTADA + '">Manual de usuario</a>' +
        '<span aria-hidden="true">›</span>' +
        "<span>" + escapar((info && info.parte) || "") + "</span>" +
        '<span aria-hidden="true">›</span>' +
        "<strong>" + escapar((info && info.titulo) || destino) + "</strong>";
    }

    if (ancla) {
      var nodo = document.getElementById(ancla);
      if (nodo) {
        nodo.scrollIntoView({ block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0 });
  }

  /* El hash lleva capitulo y ancla separados por un punto
     —#caja.caja-abrir-la-caja— para que dos capitulos puedan tener una
     seccion con el mismo nombre sin confundirse. */
  function desdeHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (!h) {
      mostrar(PORTADA, null);
      return;
    }
    var punto = h.indexOf(".");
    if (punto > 0) {
      mostrar(h.slice(0, punto), h.slice(punto + 1));
    } else if (porId[h]) {
      mostrar(h, null);
    } else {
      var nodo = document.getElementById(h);
      var cap = nodo ? nodo.closest(".capitulo") : null;
      if (cap) mostrar(cap.id, h);
      else mostrar(PORTADA, null);
    }
    if (pendiente) {
      resaltarEn(porId[capituloActual()], pendiente);
      pendiente = null;
    }
  }

  function capituloActual() {
    var activo = document.querySelector(".capitulo[data-activo='si']");
    return activo ? activo.id : PORTADA;
  }

  window.addEventListener("hashchange", function () {
    desdeHash();
    cerrarMenu();
  });

  // --------------------------------------------------------- partes plegables

  Array.prototype.forEach.call(indice.querySelectorAll(".parte > button"), function (b) {
    b.addEventListener("click", function () {
      var parte = b.parentNode;
      if (parte.getAttribute("data-plegada") === "si") parte.removeAttribute("data-plegada");
      else parte.setAttribute("data-plegada", "si");
    });
  });

  // --------------------------------------------------------- menu del celular

  var botonMenu = document.getElementById("boton-menu");
  function cerrarMenu() {
    indice.removeAttribute("data-abierto");
  }
  if (botonMenu) {
    botonMenu.addEventListener("click", function () {
      if (indice.getAttribute("data-abierto") === "si") cerrarMenu();
      else indice.setAttribute("data-abierto", "si");
    });
  }
  indice.addEventListener("click", function (e) {
    if (e.target.closest("a")) cerrarMenu();
  });

  // ================================================================
  // RESALTAR LA PALABRA EN EL TEXTO
  //
  // Se recorren los nodos de texto del capitulo y se parte el que tiene
  // la palabra, para envolverla en <mark>. Sobre el DOM y no sobre el
  // HTML: reemplazar en innerHTML rompe los atributos (una busqueda de
  // «data» dejaria el documento invalido).
  // ================================================================

  var marcas = [];
  var marcaActual = -1;
  var pendiente = null;
  var barra = document.getElementById("coincidencias");
  var cuenta = document.getElementById("cuenta-coincidencias");

  function limpiarResaltado() {
    var viejas = document.querySelectorAll("mark.hallazgo");
    Array.prototype.forEach.call(viejas, function (m) {
      var padre = m.parentNode;
      padre.replaceChild(document.createTextNode(m.textContent), m);
      padre.normalize();
    });
    marcas = [];
    marcaActual = -1;
    if (barra) barra.removeAttribute("data-visible");
  }

  function resaltarEn(raiz, aguja) {
    limpiarResaltado();
    if (!raiz || !aguja || aguja.length < 2) return;
    var paseador = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentNode;
        if (p && (p.tagName === "SCRIPT" || p.tagName === "STYLE" || p.closest("svg"))) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    var nodos = [];
    var n;
    while ((n = paseador.nextNode())) nodos.push(n);

    nodos.forEach(function (nodo) {
      var texto = nodo.nodeValue;
      var plano = normalizar(texto);
      var desde = 0;
      var i = plano.indexOf(aguja, desde);
      if (i < 0) return;
      var fragmento = document.createDocumentFragment();
      var cursor = 0;
      while (i >= 0) {
        if (i > cursor) fragmento.appendChild(document.createTextNode(texto.slice(cursor, i)));
        var m = document.createElement("mark");
        m.className = "hallazgo";
        m.textContent = texto.slice(i, i + aguja.length);
        fragmento.appendChild(m);
        marcas.push(m);
        cursor = i + aguja.length;
        i = plano.indexOf(aguja, cursor);
      }
      if (cursor < texto.length) fragmento.appendChild(document.createTextNode(texto.slice(cursor)));
      nodo.parentNode.replaceChild(fragmento, nodo);
    });

    if (!marcas.length) return;
    // Los <details> de sedes se abren si la palabra cayo adentro: una
    // coincidencia escondida es una coincidencia que no se encuentra.
    marcas.forEach(function (m) {
      var det = m.closest("details");
      while (det) {
        det.open = true;
        det = det.parentNode ? det.parentNode.closest("details") : null;
      }
    });
    irAMarca(0);
    if (barra) barra.setAttribute("data-visible", "si");
  }

  function irAMarca(n) {
    if (!marcas.length) return;
    marcaActual = (n + marcas.length) % marcas.length;
    marcas.forEach(function (m, i) {
      if (i === marcaActual) m.setAttribute("data-actual", "si");
      else m.removeAttribute("data-actual");
    });
    marcas[marcaActual].scrollIntoView({ block: "center", behavior: "smooth" });
    if (cuenta) cuenta.textContent = marcaActual + 1 + " de " + marcas.length;
  }

  if (barra) {
    barra.querySelector(".anterior").addEventListener("click", function () {
      irAMarca(marcaActual - 1);
    });
    barra.querySelector(".siguiente").addEventListener("click", function () {
      irAMarca(marcaActual + 1);
    });
    barra.querySelector(".cerrar").addEventListener("click", limpiarResaltado);
  }

  // ================================================================
  // EL BUSCADOR
  // ================================================================

  var campo = document.getElementById("busqueda");
  var panel = document.getElementById("resultados");

  var INDICE = DATOS.secciones.map(function (s) {
    var busca = normalizar(s.titulo + " " + s.donde + " " + (s.texto || ""));
    return {
      ref: s.ref,
      capitulo: s.capitulo,
      titulo: s.titulo,
      donde: s.donde,
      texto: s.texto || "",
      busca: busca,
      palabras: busca.split(/[^a-z0-9ñ]+/).filter(function (p) {
        return p.length > 3;
      }),
    };
  });

  /**
   * TOLERA UN ERROR DE ESCRITURA: una letra de mas, de menos o cambiada.
   * No es una distancia de edicion completa —no hace falta y es cara con
   * un indice de miles de palabras—: se compara avanzando por las dos
   * palabras y se permite un solo desacuerdo.
   */
  function casiIgual(a, b) {
    if (a === b) return true;
    var da = a.length - b.length;
    if (da > 1 || da < -1) return false;
    var i = 0;
    var j = 0;
    var fallas = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      if (++fallas > 1) return false;
      if (a.length > b.length) i++;
      else if (a.length < b.length) j++;
      else {
        i++;
        j++;
      }
    }
    return fallas + (a.length - i) + (b.length - j) <= 1;
  }

  function trozoCon(texto, aguja) {
    var plano = normalizar(texto);
    var i = plano.indexOf(aguja);
    if (i < 0) return texto.slice(0, 120) + (texto.length > 120 ? "…" : "");
    var desde = Math.max(0, i - 45);
    return (desde > 0 ? "…" : "") + texto.slice(desde, i + aguja.length + 80) + "…";
  }

  function resaltarTrozo(texto, aguja) {
    var plano = normalizar(texto);
    var i = plano.indexOf(aguja);
    if (i < 0) return escapar(texto);
    return (
      escapar(texto.slice(0, i)) +
      "<mark>" +
      escapar(texto.slice(i, i + aguja.length)) +
      "</mark>" +
      escapar(texto.slice(i + aguja.length))
    );
  }

  var activo = -1;

  function buscar() {
    var crudo = campo.value.trim();
    var q = normalizar(crudo);
    if (q.length < 2) {
      panel.removeAttribute("data-abierto");
      panel.innerHTML = "";
      return;
    }

    var hallados = [];
    for (var i = 0; i < INDICE.length; i++) {
      var s = INDICE[i];
      var enTitulo = normalizar(s.titulo).indexOf(q);
      var enTexto = s.busca.indexOf(q);
      var peso = enTitulo >= 0 ? 0 : enTexto >= 0 ? 1 : -1;
      if (peso < 0 && q.length >= 4) {
        // Con un error de escritura: solo si no hubo coincidencia exacta.
        for (var p = 0; p < s.palabras.length; p++) {
          if (casiIgual(s.palabras[p], q)) {
            peso = 2;
            break;
          }
        }
      }
      if (peso < 0) continue;
      hallados.push({ s: s, peso: peso });
      if (hallados.length > 120) break;
    }
    hallados.sort(function (a, b) {
      return a.peso - b.peso;
    });

    if (!hallados.length) {
      panel.innerHTML = '<p class="vacio">No encontramos nada con «' + escapar(crudo) + "».</p>";
      panel.setAttribute("data-abierto", "si");
      return;
    }

    // Agrupados por capitulo, en el orden del manual.
    var orden = DATOS.capitulos.map(function (c) {
      return c.id;
    });
    hallados.sort(function (a, b) {
      var d = orden.indexOf(a.s.capitulo) - orden.indexOf(b.s.capitulo);
      return d !== 0 ? d : a.peso - b.peso;
    });

    var html = [];
    var grupo = null;
    var mostrados = 0;
    for (var k = 0; k < hallados.length && mostrados < 40; k++) {
      var h = hallados[k];
      var info = infoDe(h.s.capitulo);
      var nombreCap = info ? info.titulo : h.s.capitulo;
      if (nombreCap !== grupo) {
        grupo = nombreCap;
        html.push('<p class="grupo">' + escapar(nombreCap) + "</p>");
      }
      html.push(
        '<a href="#' + h.s.ref + '" data-n="' + mostrados + '" data-q="' + escapar(q) + '">' +
          '<span class="donde">' + escapar(h.s.donde) + (h.peso === 2 ? " · parecido" : "") + "</span>" +
          '<span class="que">' + resaltarTrozo(h.s.titulo, q) + "</span>" +
          (h.s.texto ? '<span class="trozo">' + resaltarTrozo(trozoCon(h.s.texto, q), q) + "</span>" : "") +
          "</a>"
      );
      mostrados++;
    }
    if (hallados.length > mostrados) {
      html.push('<p class="pie">y ' + (hallados.length - mostrados) + " coincidencias más</p>");
    }
    panel.innerHTML = html.join("");
    panel.setAttribute("data-abierto", "si");
    activo = -1;
  }

  if (campo) {
    campo.addEventListener("input", buscar);
    campo.addEventListener("focus", buscar);
    campo.addEventListener("keydown", function (e) {
      var opciones = panel.querySelectorAll("a");
      if (e.key === "Escape") {
        panel.removeAttribute("data-abierto");
        campo.blur();
        return;
      }
      if (!opciones.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        activo = (activo + (e.key === "ArrowDown" ? 1 : -1) + opciones.length) % opciones.length;
        Array.prototype.forEach.call(opciones, function (o, n) {
          if (n === activo) o.setAttribute("data-activo", "si");
          else o.removeAttribute("data-activo");
        });
        opciones[activo].scrollIntoView({ block: "nearest" });
      }
      if (e.key === "Enter") {
        e.preventDefault();
        (opciones[activo >= 0 ? activo : 0]).click();
      }
    });

    panel.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a) return;
      // La palabra queda resaltada al llegar: se guarda y la aplica
      // `desdeHash` cuando el capitulo de destino ya este visible.
      pendiente = a.getAttribute("data-q");
      panel.removeAttribute("data-abierto");
      if (location.hash === a.getAttribute("href")) {
        // Mismo destino: no hay hashchange, se aplica a mano.
        desdeHash();
      }
    });

    document.addEventListener("click", function (e) {
      if (!e.target.closest(".buscador")) panel.removeAttribute("data-abierto");
    });
  }

  // Ctrl+K y Ctrl+F abren el buscador del manual, no el del navegador:
  // el del navegador solo ve el capitulo que esta a la vista, y este ve
  // el manual entero.
  document.addEventListener("keydown", function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === "k" || e.key === "K" || e.key === "f" || e.key === "F")) {
      e.preventDefault();
      campo.focus();
      campo.select();
      buscar();
      return;
    }
    if (e.key === "Escape") limpiarResaltado();
    if (e.key === "F3" || (mod && e.key === "g")) {
      if (marcas.length) {
        e.preventDefault();
        irAMarca(marcaActual + (e.shiftKey ? -1 : 1));
      }
    }
  });

  // --------------------------------------------------- globos del glosario

  var globo = document.createElement("div");
  globo.className = "globo";
  globo.setAttribute("role", "tooltip");
  document.body.appendChild(globo);

  function mostrarGlobo(a) {
    globo.innerHTML =
      '<span class="cual">' + escapar(a.getAttribute("data-termino") || a.textContent) + "</span>" +
      escapar(a.getAttribute("data-corta") || "");
    globo.setAttribute("data-abierto", "si");
    var r = a.getBoundingClientRect();
    var x = Math.min(Math.max(8, r.left), window.innerWidth - globo.offsetWidth - 8);
    var y = r.top - globo.offsetHeight - 8;
    if (y < 8) y = r.bottom + 8;
    globo.style.left = x + "px";
    globo.style.top = y + "px";
  }

  document.addEventListener("mouseover", function (e) {
    var a = e.target.closest ? e.target.closest("a.termino") : null;
    if (a) mostrarGlobo(a);
  });
  document.addEventListener("mouseout", function (e) {
    if (e.target.closest && e.target.closest("a.termino")) globo.removeAttribute("data-abierto");
  });
  document.addEventListener("focusin", function (e) {
    var a = e.target.closest ? e.target.closest("a.termino") : null;
    if (a) mostrarGlobo(a);
  });
  document.addEventListener("focusout", function () {
    globo.removeAttribute("data-abierto");
  });

  // --------------------------------------------------------- volver arriba

  var arriba = document.getElementById("volver-arriba");
  window.addEventListener("scroll", function () {
    globo.removeAttribute("data-abierto");
    if (window.scrollY > 500) arriba.setAttribute("data-visible", "si");
    else arriba.removeAttribute("data-visible");
  });
  arriba.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ------------------------------------------------------------- arranque

  desdeHash();
})();
