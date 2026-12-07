// Capturas del capítulo «Personal, roles, turnos y comisiones».
//
// EL TEMA VIVE EN DOS PANTALLAS Y EL CAPÍTULO LO DICE: quién trabaja y
// qué puede hacer está en Personas; cuándo trabaja y cuánto se le paga,
// en Administración de la clínica. No es un capricho del manual: son
// dos entradas distintas del menú.
//
// LA MATRIZ DE PERMISOS es muy ancha y muy alta. Se captura su primer
// bloque, que ya muestra las ocho columnas de rol y las tres formas de
// casilla —fija, encendida y apagada—, que es lo que hay que explicar.

async function recorteDesde(pagina, texto, alto = 620) {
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

export default [
  {
    nombre: "personas-lista",
    rol: "admin",
    ruta: "/admin/personas",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: 'button:has-text("Invitaciones")' },
      { numero: 2, selector: 'button:has-text("Roles y permisos")' },
      { numero: 3, selector: "thead" },
      { numero: 4, selector: 'tbody tr:first-child td:last-child' },
    ],
  },
  {
    nombre: "personas-invitaciones",
    rol: "admin",
    ruta: "/admin/personas?tab=invitaciones",
    alto: 1050,
    espera: 3000,
  },
  {
    nombre: "personas-roles",
    rol: "admin",
    ruta: "/admin/personas?tab=roles",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Las casillas que no se pueden tocar/", 660);
    },
  },
  {
    nombre: "personal-turnos",
    rol: "admin",
    ruta: "/admin/administracion?tab=personal",
    alto: 1050,
    espera: 3500,
    marcas: [
      { numero: 1, selector: 'button:has-text("Copiar a la semana siguiente")' },
      { numero: 2, selector: 'button:has-text("Agregar turno")' },
      { numero: 3, selector: 'button:has-text("Horas para el contador")' },
    ],
  },
  {
    nombre: "personal-comisiones",
    rol: "admin",
    ruta: "/admin/administracion?tab=comisiones",
    alto: 1050,
    espera: 3000,
  },
];
