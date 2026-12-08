import { pool } from "../db";
import { PRODUCTOS } from "../seeds/demo/productosDemo";

// ---------------------------------------------------------------------
// LAS TILDES DEL CATÁLOGO DE DEMOSTRACIÓN
//
//   node dist/operacion/tildesDelCatalogoDemo.js --slug <slug> [--aplicar]
//
// Sin `--aplicar` no escribe: lista lo que cambiaría.
//
// ---------------------------------------------------------------------
// POR QUÉ UN GUION APARTE Y NO VOLVER A CORRER EL SEED
// ---------------------------------------------------------------------
//
// El seed completo también rehace la agenda, la caja y los laboratorios
// del día. Correrlo dos horas antes de una demostración cambiaría
// números que ya se verificaron en pantalla, por una corrección que es
// solo de texto. Esto toca el nombre y nada más.
//
// La fuente de los nombres es `PRODUCTOS`: el mismo arreglo del
// que nace el catálogo. No hay una segunda lista de nombres que pueda
// divergir —se busca por el código `DEMO-NNN`, que es el orden del
// arreglo—.
//
// ---------------------------------------------------------------------
// DE DÓNDE SALIÓ EL PROBLEMA
// ---------------------------------------------------------------------
//
// El catálogo se escribió sin tildes: «Antibioticos y antiinflamatorios»,
// «razas pequenas», «Amoxicilina + clavulanico», «Shampoo». En una
// demostración delante de un cliente, un catálogo así se lee como
// descuido. Son 59 nombres y familias.
// ---------------------------------------------------------------------

const SLUGS_PERMITIDOS = ["clinica-demo-vetline", "clinica-all-pets"];

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

function codigoDe(indice: number): string {
  return `DEMO-${String(indice + 1).padStart(3, "0")}`;
}

async function main(): Promise<void> {
  const slug = argumento("slug");
  const aplicar = argumento("aplicar") !== null;

  if (!slug || !SLUGS_PERMITIDOS.includes(slug)) {
    console.error(
      `Esto es solo para la clínica de demostración. --slug tiene que ser uno de: ${SLUGS_PERMITIDOS.join(", ")}`
    );
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`,
    [slug]
  );
  if (t.rowCount === 0) {
    console.error(`No existe la clínica «${slug}» en esta base.`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})\n`);

  let nombres = 0;
  let familias = 0;

  for (let i = 0; i < PRODUCTOS.length; i++) {
    const p = PRODUCTOS[i];
    const codigo = codigoDe(i);

    // SE LEE PRIMERO Y SE ESCRIBE DESPUÉS, no al revés: en seco no se
    // toca la base, y lo que se imprime es el valor que de verdad está
    // guardado hoy.
    const actual = await pool.query<{ nombre: string; categoria: string | null }>(
      `SELECT nombre, categoria FROM inv_productos WHERE tenant_id = $1 AND codigo = $2`,
      [tenantId, codigo]
    );
    if (actual.rowCount === 0) continue;
    const a = actual.rows[0];
    const cambiaNombre = a.nombre !== p.nombre;
    const cambiaFamilia = a.categoria !== p.familia;
    if (!cambiaNombre && !cambiaFamilia) continue;

    if (cambiaNombre) {
      console.log(`   ${codigo}: «${a.nombre}» → «${p.nombre}»`);
      nombres++;
    }
    if (cambiaFamilia) {
      console.log(`   ${codigo}: familia «${a.categoria ?? "sin familia"}» → «${p.familia}»`);
      familias++;
    }

    if (aplicar) {
      await pool.query(
        `UPDATE inv_productos SET nombre = $3, categoria = $4
          WHERE tenant_id = $1 AND codigo = $2`,
        [tenantId, codigo, p.nombre, p.familia]
      );
    }
  }

  console.log(
    aplicar
      ? `\nCORREGIDOS: ${nombres} nombre(s) y ${familias} familia(s).`
      : `\nPOR CORREGIR: ${nombres} nombre(s) y ${familias} familia(s).\nNada se escribió. Para aplicarlo: --aplicar`
  );
  await pool.end();
}

void main();
