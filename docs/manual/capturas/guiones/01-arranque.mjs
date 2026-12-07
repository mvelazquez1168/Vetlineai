// Capturas del capítulo «Qué es Vetline Clinic y cómo entrar».
//
// `rolPublico: true` marca las pantallas que se ven SIN sesión: la de
// ingreso y la de restablecer la contraseña. El resto entra con el rol
// que se indique.

export default [
  {
    nombre: "entrar-pantalla",
    rol: "admin",
    publica: true,
    ruta: "/login",
    marcas: [
      { numero: 1, selector: 'input[name="email"]' },
      { numero: 2, selector: 'input[name="password"]' },
      { numero: 3, selector: 'input[type="checkbox"]' },
      { numero: 4, selector: 'button[type="submit"]' },
      { numero: 5, selector: 'a[href="/restablecer-contrasena"]' },
      { numero: 6, selector: 'a[href="/registro"]' },
    ],
  },
  {
    nombre: "entrar-error",
    rol: "admin",
    publica: true,
    ruta: "/login",
    async antes(pagina) {
      await pagina.locator('input[name="email"]').fill("manual.medico@demo.vetlineai.com");
      await pagina.locator('input[name="password"]').fill("una-clave-que-no-es");
      await pagina.locator('button[type="submit"]').click();
      await pagina.locator('[role="alert"]').first().waitFor({ timeout: 30000 });
    },
    marcas: [{ numero: 1, selector: '[role="alert"]' }],
  },
  {
    nombre: "restablecer-contrasena",
    rol: "admin",
    publica: true,
    ruta: "/restablecer-contrasena",
  },
  {
    nombre: "mi-contrasena",
    rol: "medico",
    ruta: "/mi-perfil/contrasena",
  },
];
