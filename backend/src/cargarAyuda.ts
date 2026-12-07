// =====================================================================
// CARGAR EL MANUAL EN LA BASE — la entrada que SÍ existe en producción.
//
//   node dist/cargarAyuda.js            (en el servidor)
//   npm run cargar-ayuda                (en desarrollo, por ts-node)
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO EXISTE, Y NO ES UN CAPRICHO DE ORGANIZACIÓN
// ---------------------------------------------------------------------
//
// El cargador vivía en `src/scripts/cargar_ayuda.ts` y `package.json`
// tenía `cargar-ayuda:prod = node dist/scripts/cargar_ayuda.js`. Ese
// archivo **nunca existió en producción**: `tsconfig.build.json`
// excluye `src/scripts` a propósito, así que la imagen no lo trae. Y
// tampoco traía `docs-ayuda`, que es de donde el cargador lee.
//
// Resultado medido el 2026-12-06: **`ayuda_paginas` con 0 filas en
// producción**, y «Preguntarle al sistema» contestando «eso todavía no
// está en el manual» a cualquier pregunta, con 80 páginas escritas.
//
// Un comando que no se puede correr donde hace falta es un comando que
// no existe. Por eso el cargador entra por `src/` —se compila a
// `dist/cargarAyuda.js`, que sí viaja— y el manual se copia a la imagen
// (ver `Dockerfile.prod`). El guion de despliegue lo corre después de
// las migraciones, siempre.
//
// La lógica no se duplicó: vive en `ayuda/cargador.ts` y los dos
// caminos —este y el de `scripts/`— la llaman.
// =====================================================================
import { pool } from "./db";
import { cargarAyuda, directorioDeAyuda } from "./ayuda/cargador";

async function main(): Promise<void> {
  const directorio = process.argv[2] ?? directorioDeAyuda();
  const r = await cargarAyuda(pool, directorio);
  // Una línea, para que el resumen del despliegue la pueda mostrar tal
  // cual sin recortarla.
  console.log(
    `Manual cargado desde ${directorio}: ${r.archivos} página(s), ` +
      `${r.secciones} sección(es), ${r.borradas} borrada(s).`
  );
  await pool.end();
}

main().catch((err) => {
  console.error("No se pudo cargar el manual:", err);
  process.exitCode = 1;
});
