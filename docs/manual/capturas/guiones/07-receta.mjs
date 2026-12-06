// Capturas del capítulo «Receta y validación con IA».
//
// El guion DEJA LA RECETA COMO LA ENCONTRÓ en lo que importa: antes de
// cargar su línea quita las que hubiera, así que correrlo dos veces da
// la misma captura y no se van acumulando amoxicilinas en el borrador
// de Toby.
//
// Toby sirve para esto por tres razones: es alérgico a la penicilina,
// tiene una enfermedad renal crónica y tiene laboratorios con la
// creatinina alta. Una amoxicilina sobre ese expediente dispara
// observaciones de verdad, no un «todo bien» que no enseña nada.

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

async function abrirReceta(pagina) {
  await pagina.locator("text=/^Atención actual$/").first().click();
  await pagina.waitForTimeout(2500);
  await pagina.keyboard.press("Alt+r");
  await pagina.waitForTimeout(2000);
  return pagina.locator('[role="dialog"]').first();
}

/** Deja la receta vacía: quita las líneas que hayan quedado de antes. */
async function vaciarLaReceta(panel, pagina) {
  for (let i = 0; i < 10; i++) {
    const quitar = panel.locator('button:has-text("Quitar")').first();
    if (!(await quitar.count())) break;
    await quitar.click();
    await pagina.waitForTimeout(900);
  }
}

async function cargarUnaLinea(panel, pagina) {
  await panel.locator('input[placeholder*="Nombre, código"]').fill("Amoxicilina");
  await pagina.waitForTimeout(2000);
  // EL RESULTADO ES UN <button>, y hay que elegirlo como tal: con un
  // selector de texto suelto, Playwright toma el nodo de texto de
  // adentro, el clic no selecciona nada y el panel se queda con el
  // buscador abierto —y entonces «Agregar a la receta» nunca se
  // habilita, sin decir por que—. Se espera a «Elegir otro», que es lo
  // que aparece cuando el medicamento quedo elegido de verdad.
  await panel.getByRole("button", { name: /Amoxicilina 500 mg comprimidos/ }).first().click();
  await panel.locator("text=/Elegir otro/").first().waitFor({ timeout: 20000 });
  await pagina.waitForTimeout(800);
  // EL CAMPO «Dosis», BUSCADO POR SU ROTULO y no por posicion: segun se
  // haya cerrado o no el buscador de medicamentos, el input de la dosis
  // es el primero o el segundo del panel, y escribir «15» en el
  // buscador deja el boton de agregar deshabilitado sin decir por que.
  await panel.locator('xpath=//*[normalize-space(text())="Dosis"]/following::input[1]').fill("15");
  await pagina.waitForTimeout(800);
  await panel.locator('button:has-text("Agregar a la receta")').click();
  await pagina.waitForTimeout(2500);
}

export default [
  {
    nombre: "receta-panel",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      const panel = await abrirReceta(pagina);
      await vaciarLaReceta(panel, pagina);
      await pagina.waitForTimeout(800);
    },
  },
  {
    nombre: "receta-linea-cargada",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      const panel = await abrirReceta(pagina);
      await vaciarLaReceta(panel, pagina);
      await cargarUnaLinea(panel, pagina);
    },
  },
  {
    nombre: "receta-validacion-ia",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    espera: 1200,
    async antes(pagina) {
      const panel = await abrirReceta(pagina);
      await vaciarLaReceta(panel, pagina);
      await cargarUnaLinea(panel, pagina);
      // «Validar con IA» la primera vez; si la receta ya se reviso una
      // vez en esta atencion, el mismo boton dice «Revisar otra vez».
      await panel
        .getByRole("button", { name: /Validar con IA|Revisar otra vez/ })
        .first()
        .click();
      // La revisión tarda: se espera a que aparezca el recuento.
      await panel
        .locator("text=/observación\\(es\\)/")
        .first()
        .waitFor({ timeout: 90000 })
        .catch(() => {});
      await pagina.waitForTimeout(1500);
    },
  },
];
