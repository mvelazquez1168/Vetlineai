// Verificador: TODO PERMISO QUE EL CÓDIGO EXIGE, EXISTE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_permisos_declarados.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// `exigirPermiso("expediente.editar")` compila, arranca y no se queja:
// recibe un `string` cualquiera. Lo que pasa después es que NADIE tiene
// ese permiso —no existe en el catálogo— así que la ruta devuelve 403
// para todo el mundo, para siempre, con un mensaje que suena a problema
// de configuración de la clínica («Pedíselo a un administrador»). Del
// otro lado, `puede("expediente.editar")` devuelve `false` siempre y el
// botón no se dibuja nunca, así que nadie llega siquiera al 403.
//
// Es exactamente lo que pasó con el panel de la app del cliente: el
// permiso del catálogo es `expediente.escribir` y el código pedía
// `expediente.editar`. No lo encontró ningún verificador —los dos lados
// eran coherentes entre sí y el error estaba en los dos— y tampoco
// `tsc`. Lo encontró mirar la pantalla con un médico de verdad y ver
// que el botón de publicar no estaba.
//
// Un permiso mal escrito es una pantalla muerta, y esa clase de defecto
// no se arregla una vez: se cierra.
//
// ---------------------------------------------------------------------
// QUÉ MIRA
// ---------------------------------------------------------------------
//
//   · `exigirPermiso("…")` y `tienePermiso("…")` en el backend;
//   · `puede("…")` en el frontend;
//
// y compara cada código contra `permisos.codigo` en la base. El
// catálogo lo siembra la migración 139: la base es la fuente, no una
// lista copiada acá que mañana diverja.

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const BACK = join(__dirname, "..");
// El código del frontend se monta de solo lectura en el contenedor,
// igual que para el verificador de ortografía.
const FRONT = "/app/frontend-src";

/**
 * `exigirPermiso("x")`, `tienePermiso(req, "x")`, `puede("x")` y las dos
 * formas en que un permiso viaja como DATO.
 *
 * Las dos últimas se agregaron el 09/12 por un defecto propio: el
 * reporte «Ventas por período» declaraba su permiso en un mapa
 * (`PERMISO = { "ventas-por-periodo": "ventas.reportes_ver" }`) y el
 * catálogo de reportes en un campo `permiso:` de su tabla de entradas.
 * Ninguna de las dos es una llamada, así que este verificador —que
 * existe justamente para esto— no las miraba, y el permiso inventado
 * sobrevivió hasta la pasada por el navegador.
 *
 * El patrón `permiso: "…"` es amplio a propósito: cualquier objeto de
 * configuración que nombre un permiso entra solo, sin que haya que
 * acordarse de agregarlo acá.
 */
const PATRONES = [
  /\bexigirPermiso\(\s*"([^"]+)"/g,
  /\btienePermiso\([^,)]*,\s*"([^"]+)"/g,
  /\bpuede\(\s*"([^"]+)"/g,
  // Un permiso como campo de un objeto: `permiso: "caja.ver"`.
  /\bpermisos?:\s*"([^"]+)"/g,
  // Un permiso como VALOR de un mapa cuya clave es otra cosa, que es
  // como lo declaran los reportes básicos. Se exige el punto para no
  // tragarse cualquier cadena de cualquier mapa.
  /^\s*"[^"]+":\s*"([a-z_]+\.[a-z_]+)",?\s*$/g,
];

interface Uso {
  codigo: string;
  archivo: string;
  linea: number;
}

function archivos(raiz: string): string[] {
  const salida: string[] = [];
  let entradas: string[];
  try {
    entradas = readdirSync(raiz);
  } catch {
    return salida;
  }
  for (const nombre of entradas) {
    if (nombre === "node_modules" || nombre === "dist" || nombre === ".git") continue;
    const ruta = join(raiz, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.(ts|tsx)$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

function usos(rutas: string[]): Uso[] {
  const salida: Uso[] = [];
  for (const ruta of rutas) {
    // El propio verificador y el módulo de permisos nombran códigos de
    // ejemplo en sus comentarios: se saltean.
    if (ruta.endsWith("verificar_permisos_declarados.ts")) continue;
    const texto = readFileSync(ruta, "utf8");
    const lineas = texto.split("\n");
    for (let i = 0; i < lineas.length; i++) {
      const linea = lineas[i];
      // Una línea que es un comentario no declara nada.
      if (/^\s*(\/\/|\*|\/\*)/.test(linea)) continue;
      for (const patron of PATRONES) {
        patron.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = patron.exec(linea)) !== null) {
          salida.push({ codigo: m[1], archivo: ruta, linea: i + 1 });
        }
      }
    }
  }
  return salida;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_permisos_declarados");

  const catalogo = new Set(
    (await pool.query<{ codigo: string }>(`SELECT codigo FROM permisos`)).rows.map((f) => f.codigo)
  );
  if (catalogo.size === 0) {
    console.log("[FALLO] La tabla `permisos` está vacía: ¿corrieron las migraciones?");
    await pool.end();
    process.exit(1);
  }

  const encontrados = [...usos(archivos(BACK)), ...usos(archivos(FRONT))];
  const malos = encontrados.filter((u) => !catalogo.has(u.codigo));
  const distintos = new Set(encontrados.map((u) => u.codigo));

  console.log(`Permisos en el catálogo: ${catalogo.size}`);
  console.log(`Códigos exigidos por el código: ${distintos.size} (${encontrados.length} usos)`);

  if (malos.length > 0) {
    console.log(`\n[FALLO] ${malos.length} uso(s) piden un permiso que NO existe:\n`);
    for (const u of malos) {
      const corto = u.archivo.replace(BACK, "backend/src").replace(FRONT, "frontend/src");
      console.log(`  ${corto}:${u.linea}  «${u.codigo}»`);
      // Lo más útil del mensaje: qué quiso escribir. Se buscan los
      // códigos del mismo módulo.
      const modulo = u.codigo.split(".")[0];
      const parecidos = [...catalogo].filter((c) => c.startsWith(`${modulo}.`));
      if (parecidos.length > 0) console.log(`     ¿quiso decir? ${parecidos.join(", ")}`);
    }
    console.log(
      "\nUn permiso que no está en el catálogo no se lo puede dar nadie: la ruta responde 403\n" +
        "para todo el mundo y el botón no se dibuja nunca. Corrija el código o agregue el\n" +
        "permiso al catálogo con una migración."
    );
    await pool.end();
    process.exit(1);
  }

  console.log("\n[OK] Todo permiso exigido por el código existe en el catálogo.");
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
