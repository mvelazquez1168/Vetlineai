// Capturas del capítulo «Catálogos, cumplimiento y auditoría».
//
// Cuatro de las siete pestañas de «Administración de la clínica». Las
// otras tres —personal y turnos, comisiones— están en el capítulo de
// personal, que es donde las busca quien las necesita.

async function recorteDesde(pagina, texto, alto = 640) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 30000 });
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(900);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 48);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

const base = "/admin/administracion";

export default [
  {
    nombre: "admin-catalogos",
    rol: "admin",
    ruta: base + "?tab=catalogos",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("Un solo lugar para encontrarlos todos")' },
      { numero: 2, selector: ':text("Familias y subfamilias")' },
      { numero: 3, selector: ':text("Bodegas")' },
    ],
  },
  {
    nombre: "admin-cumplimiento",
    rol: "admin",
    ruta: base + "?tab=cumplimiento",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("La lista de permisos viene sugerida")' },
      { numero: 2, selector: ':text("Permiso sanitario de funcionamiento")' },
      { numero: 3, selector: ':text("Libro de medicamentos controlados")' },
    ],
  },
  {
    nombre: "admin-eventos",
    rol: "admin",
    ruta: base + "?tab=eventos",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/están por revisar/", 660);
    },
  },
  {
    nombre: "admin-auditoria",
    rol: "admin",
    ruta: base + "?tab=auditoria",
    alto: 1050,
    espera: 3500,
  },
];
