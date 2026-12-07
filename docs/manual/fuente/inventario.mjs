// ---------------------------------------------------------------------
// EL RECORRIDO QUE LEVANTA EL INVENTARIO DEL SISTEMA — tarea M0.2
//
//   cd docs/manual && npm run inventario
//
// Entra con las ocho personas de Clinica Demo Vetline y anota LO QUE SE
// VE, no lo que el codigo promete: el menu de cada rol (grupos y
// opciones, en el orden en que salen), y despues, con el administrador,
// cada pantalla con su titulo y sus pestanas.
//
// POR QUE EN NAVEGADOR Y NO LEYENDO EL CODIGO. El menu se arma con tres
// cosas a la vez —los grupos de AppShell, los modulos habilitados de la
// clinica y los permisos del rol—, y las pestanas de varias pantallas se
// filtran igual. Una lista sacada del codigo seria la lista de lo que
// PUEDE aparecer; el manual necesita la de lo que aparece.
//
// Escribe docs/manual/fuente/inventario.json, que es de donde salen el
// capitulo "Donde esta cada cosa" y la tabla de roles de cada capitulo.
// ---------------------------------------------------------------------
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { abrirSesion, cerrar, ir, PERSONAS, RAIZ_MANUAL } from "./navegador.mjs";

/**
 * LAS PANTALLAS QUE SE RECORREN, sacadas de las rutas de App.tsx.
 *
 * No estan las de /platform-admin ni /dev/muestrario: son las pantallas
 * internas de la plataforma y el prompt las deja fuera del manual.
 * Tampoco las que piden un identificador (/pacientes/:id): esas se
 * visitan en el capitulo que les toca, con un dato de la clinica de
 * demostracion.
 */
const PANTALLAS = [
  "/inicio",
  "/chat",
  "/agenda/calendario",
  "/agenda/centro-comando",
  "/agenda/lista-espera",
  "/agenda/horarios",
  "/agenda/analiticas",
  "/agenda/notificaciones",
  "/pacientes",
  "/admin/propietarios",
  "/admin/casos",
  "/admin/casos-sin-actividad",
  "/admin/agentes",
  "/workspace",
  "/ventas",
  "/ventas/cuenta-corriente",
  "/ventas/encargos",
  "/ventas/aprobaciones",
  "/ventas/contingencia",
  "/ventas/reportes",
  "/ventas/configuracion",
  "/ventas/presupuestos",
  "/ventas/cobro",
  "/inventario",
  "/inventario/servicios",
  "/inventario/bodegas",
  "/inventario/precios",
  "/inventario/movimientos",
  "/inventario/kardex",
  "/inventario/compras",
  "/inventario/conteos",
  "/inventario/alertas",
  "/inventario/controlados",
  "/inventario/sin-clasificar",
  "/inventario/venta-mostrador",
  "/facturacion",
  "/facturacion/emitir",
  "/facturacion/recibidos",
  "/facturacion/emisor",
  "/facturacion/perfiles",
  "/finanzas",
  "/finanzas/gestion",
  "/crm",
  "/crm/app-cliente",
  "/reportes",
  "/reportes/analisis",
  "/reportes/ventas-estacionalidad",
  "/admin/iniciativas",
  "/admin/fidelizacion",
  "/admin/personas",
  "/admin/clinica",
  "/admin/administracion",
  "/admin/envios",
  "/admin/calidad-datos",
  "/admin/importar-ventas",
  "/admin/migracion",
  "/admin/plan",
  "/admin/reporte-atenciones",
  "/admin/salas-y-equipos",
  "/clinic",
  "/mi-perfil/calendario",
  "/mi-perfil/contrasena",
];

/**
 * El menu lateral, tal como lo ve la sesion abierta.
 *
 * La estructura real (AppShell): nav[aria-label="Menú principal"] con un
 * div por grupo; adentro, el titulo del grupo es un button[aria-expanded]
 * —es plegable— y las opciones son enlaces, salvo la del asesor, que
 * tambien es un button porque abre un panel en vez de navegar.
 */
async function leerMenu(pagina) {
  return pagina.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Menú principal"]');
    if (!nav) return [];
    const limpiar = (n) => (n.textContent || "").replace(/\s+/g, " ").trim();
    const grupos = [];
    for (const div of nav.children) {
      const titulo = div.querySelector("button[aria-expanded]");
      const opciones = [];
      for (const nodo of div.querySelectorAll("a, button")) {
        if (nodo === titulo) continue;
        const texto = limpiar(nodo);
        if (!texto) continue;
        opciones.push({
          // El contador del menu viene pegado a la etiqueta; se separa.
          etiqueta: texto.replace(/\s*\d+$/, "").trim(),
          destino: nodo.getAttribute("href") || "(abre un panel)",
        });
      }
      grupos.push({ titulo: titulo ? limpiar(titulo) : "", opciones });
    }
    return grupos;
  });
}

/** El titulo de la pantalla y sus pestanas, tal como se ven. */
async function leerPantalla(pagina) {
  return pagina.evaluate(() => {
    const principal = document.querySelector("main") || document.body;
    const h1 = principal.querySelector("h1");
    const titulo = h1 ? h1.textContent.replace(/\s+/g, " ").trim() : "";
    // Las pestanas del sistema de diseno son enlaces o botones con
    // role="tab", y las de las secciones (agenda, inventario, caja) son
    // enlaces dentro de un nav propio.
    const vistas = new Set();
    const pestanas = [];
    for (const nodo of principal.querySelectorAll('[role="tab"], nav a')) {
      const texto = (nodo.textContent || "").replace(/\s+/g, " ").trim().replace(/\s*\d+$/, "");
      if (!texto || vistas.has(texto)) continue;
      vistas.add(texto);
      pestanas.push({ etiqueta: texto, destino: nodo.getAttribute("href") || "" });
    }
    const cuerpo = principal.textContent.replace(/\s+/g, " ").trim();
    return { titulo, pestanas, largoTexto: cuerpo.length, muestra: cuerpo.slice(0, 220) };
  });
}

async function main() {
  const resultado = { generado: new Date().toISOString(), menuPorRol: {}, pantallas: [], errores: [] };

  // 1. EL MENU DE CADA ROL.
  for (const clave of Object.keys(PERSONAS)) {
    let sesion;
    try {
      sesion = await abrirSesion(clave);
      const entrada = new URL(sesion.pagina.url()).pathname;
      // EL MEDICO ENTRA EN /workspace, que es de Vetline Ai y tiene su
      // propio encabezado sin menu lateral. Para leer SU menu de Vetline
      // Clinic hay que estar en una pantalla de la clinica.
      if (!(await sesion.pagina.$('nav[aria-label="Menú principal"]'))) {
        await ir(sesion.pagina, "/pacientes");
      }
      const menu = await leerMenu(sesion.pagina);
      resultado.menuPorRol[clave] = {
        persona: sesion.persona,
        entrada,
        menuLeidoEn: new URL(sesion.pagina.url()).pathname,
        grupos: menu,
      };
      const total = menu.reduce((a, g) => a + g.opciones.length, 0);
      console.log(clave.padEnd(11) + " entra en " + resultado.menuPorRol[clave].entrada + " — " + menu.length + " grupos, " + total + " opciones");
    } catch (e) {
      console.log(clave.padEnd(11) + " FALLO: " + e.message);
      resultado.errores.push({ rol: clave, error: String(e.message) });
    } finally {
      await cerrar(sesion);
    }
  }

  // 2. CADA PANTALLA, CON EL ADMINISTRADOR (es quien ve todo el menu).
  let sesion;
  try {
    sesion = await abrirSesion("admin", { alto: 1000 });
    for (const ruta of PANTALLAS) {
      const antes = sesion.errores.length;
      try {
        await ir(sesion.pagina, ruta);
        const datos = await leerPantalla(sesion.pagina);
        // TODO lo que la pantalla reporto mientras cargaba: respuestas
        // 4xx/5xx y errores de consola. Una captura tomada sobre una
        // pantalla que fallo no sirve, y varios de los vacios del
        // informe final salen de aca.
        const fallas = sesion.errores.slice(antes);
        resultado.pantallas.push({
          ruta,
          urlFinal: new URL(sesion.pagina.url()).pathname + new URL(sesion.pagina.url()).search,
          ...datos,
          fallas,
        });
        console.log(ruta.padEnd(38) + " " + (datos.titulo || "(sin h1)").slice(0, 44).padEnd(46) + datos.pestanas.length + " pestanas" + (fallas.length ? "  [" + fallas.length + " respuestas con error]" : ""));
      } catch (e) {
        console.log(ruta.padEnd(38) + " FALLO: " + e.message.slice(0, 80));
        resultado.pantallas.push({ ruta, error: String(e.message) });
      }
    }
  } finally {
    await cerrar(sesion);
  }

  const destino = join(RAIZ_MANUAL, "fuente", "inventario.json");
  writeFileSync(destino, JSON.stringify(resultado, null, 1), "utf8");
  console.log("\nescrito " + destino);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
