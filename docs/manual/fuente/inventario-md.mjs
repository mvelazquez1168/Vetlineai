// Escribe docs/manual/inventario-del-sistema.md a partir de lo que el
// recorrido del navegador dejó en fuente/inventario.json y de la matriz
// de permisos que exporta la base.
//
//   cd docs/manual && node fuente/inventario-md.mjs
//
// La matriz de permisos se pasa por la entrada estándar, para no abrir
// una conexión a la base desde acá:
//
//   docker exec -i postgres17 psql -U postgres -d vetplatform_manual \
//     -tAc "..." | node fuente/inventario-md.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..");
const inv = JSON.parse(readFileSync(join(AQUI, "inventario.json"), "utf8"));

const ROLES = {
  admin: "Administrador",
  medico: "Médico",
  recepcion: "Recepción",
  caja: "Caja",
  farmacia: "Farmacia",
  asistente: "Asistente técnico",
  estetica: "Estética",
  contador: "Contador",
};

const l = [];
l.push("# Inventario del sistema — tarea M0.2");
l.push("");
l.push(
  "Levantado **en el navegador**, no leyendo el código: el menú se arma con tres cosas a la vez " +
    "—los grupos de `AppShell`, los módulos habilitados de la clínica y los permisos del rol—, así " +
    "que una lista sacada del código sería la de lo que *puede* aparecer. Esta es la de lo que " +
    "**aparece**, con las ocho personas de Clinica Demo Vetline."
);
l.push("");
l.push("Se regenera con `cd docs/manual && npm run inventario` y después `node fuente/inventario-md.mjs`.");
l.push("");
l.push("## Dónde entra cada rol");
l.push("");
l.push("| Rol | Entra en | Opciones de menú que ve |");
l.push("|---|---|---|");
for (const [clave, datos] of Object.entries(inv.menuPorRol)) {
  const n = datos.grupos.reduce((a, g) => a + g.opciones.length, 0);
  l.push(`| ${ROLES[clave] ?? clave} | \`${datos.entrada}\` | ${n} |`);
}
l.push("");
l.push("## El menú, grupo por grupo, y quién ve cada opción");
l.push("");

// Todas las opciones, en el orden del administrador (que las ve todas).
const orden = [];
for (const g of inv.menuPorRol.admin.grupos) {
  for (const o of g.opciones) orden.push({ grupo: g.titulo || "(sin título)", ...o });
}
const ve = (clave, etiqueta) =>
  inv.menuPorRol[clave].grupos.some((g) => g.opciones.some((o) => o.etiqueta === etiqueta));

const claves = Object.keys(ROLES);
l.push("| Grupo | Opción | Lleva a | " + claves.map((c) => ROLES[c].slice(0, 4)).join(" | ") + " |");
l.push("|---|---|---|" + claves.map(() => "---").join("|") + "|");
let grupoAnterior = null;
for (const o of orden) {
  const g = o.grupo === grupoAnterior ? "" : o.grupo;
  grupoAnterior = o.grupo;
  l.push(
    `| ${g} | **${o.etiqueta}** | \`${o.destino}\` | ` +
      claves.map((c) => (ve(c, o.etiqueta) ? "sí" : "—")).join(" | ") +
      " |"
  );
}
l.push("");
l.push(
  "Las abreviaturas de las columnas son, en orden: " +
    claves.map((c) => `**${ROLES[c].slice(0, 4)}** ${ROLES[c]}`).join(", ") +
    "."
);
l.push("");
l.push("## Las pantallas, con su título real y sus pestañas");
l.push("");
l.push("Recorridas con el administrador, que es quien ve todo el menú.");
l.push("");
l.push("| Ruta | Título en pantalla | Pestañas |");
l.push("|---|---|---|");
for (const p of inv.pantallas) {
  if (p.error) {
    l.push(`| \`${p.ruta}\` | **no abrió**: ${p.error.slice(0, 80)} | |`);
    continue;
  }
  const pes = p.pestanas.map((x) => x.etiqueta).join(" · ");
  l.push(`| \`${p.ruta}\` | ${p.titulo || "_(sin título)_"} | ${pes} |`);
}
l.push("");

// EL RUIDO DEL SERVIDOR DE DESARROLLO NO CUENTA. Vite mantiene un
// websocket de recarga en caliente que, con el frontend publicado en un
// puerto distinto del que escucha adentro del contenedor, no conecta
// nunca. Eso ensucia TODAS las pantallas con el mismo mensaje y tapa lo
// que si importa.
const RUIDO = /ERR_EMPTY_RESPONSE|ERR_CONNECTION_RESET|\[vite\]|WebSocket connection/;
const limpias = inv.pantallas.map((p) => ({
  ...p,
  fallas: (p.fallas || []).filter((f) => !RUIDO.test(f)),
}));
const conFallas = limpias.filter((p) => p.fallas.length);
if (conFallas.length) {
  l.push("## Pantallas que reportaron algo mientras cargaban");
  l.push("");
  l.push("No todas son defectos —varias son del servidor de desarrollo—, pero quedan anotadas:");
  l.push("");
  for (const p of conFallas) {
    l.push(`- \`${p.ruta}\``);
    for (const f of p.fallas.slice(0, 6)) l.push(`  - ${f}`);
  }
  l.push("");
}

writeFileSync(join(RAIZ, "inventario-del-sistema.md"), l.join("\n"), "utf8");
console.log("escrito docs/manual/inventario-del-sistema.md — " + l.length + " líneas");
