import { pool } from "../db";
import { especieCanonica } from "../especiePaciente";

// ---------------------------------------------------------------------
// LA ESPECIE DE CADA PACIENTE, ESCRITA DE UNA SOLA MANERA
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/normalizarEspecies.js [--slug <slug>] [--aplicar]
//
// Sin `--slug` cuenta TODAS las clínicas y no escribe nada: es el modo
// con el que se mira antes de tocar. Sin `--aplicar` tampoco escribe.
//
// ---------------------------------------------------------------------
// POR QUÉ IMPORTA, Y NO ES UN DETALLE DE PRESENTACIÓN
// ---------------------------------------------------------------------
//
// `pacientes.especie` tiene un vocabulario único —«Canino», «Felino»— y
// el catálogo de razas tiene el suyo —'canina', 'felina'—, con un solo
// puente entre los dos (`especiePaciente.ts`). Un paciente guardado como
// «canino» en minúscula no cruza ese puente: al editar su ficha, el
// selector de raza aparece vacío y no se le puede elegir ninguna.
//
// Pasó de verdad: «9 Bebés», expediente 1684 de la clínica de
// demostración. La migración 165 ya había normalizado lo que existía
// entonces; lo que entró después por la importación y por la deducción
// de especie volvió a traer otras escrituras.
//
// ---------------------------------------------------------------------
// LO VACÍO NO SE ADIVINA
// ---------------------------------------------------------------------
//
// Hay pacientes con la especie en blanco: el export de Digital Vet no la
// trae. Eso NO es un problema de escritura y no se toca acá. Para eso
// está `deducirEspecie.ts`, que la infiere de las vacunas aplicadas y
// deja dicho de dónde la sacó. Inventarla sería peor que no tenerla.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const slug = argumento("slug");
  const aplicar = argumento("aplicar") !== null;

  const filas = await pool.query<{ slug: string; nombre: string; especie: string; n: number }>(
    `SELECT t.slug, t.nombre, p.especie, count(*)::int AS n
       FROM pacientes p JOIN tenants t ON t.id = p.tenant_id
      ${slug ? "WHERE t.slug = $1" : ""}
      GROUP BY 1, 2, 3
      ORDER BY 1, 4 DESC`,
    slug ? [slug] : []
  );

  console.log("CÓMO ESTÁ ESCRITA HOY");
  let clinica = "";
  const porArreglar = new Map<string, Array<{ de: string; a: string; n: number }>>();
  for (const f of filas.rows) {
    if (f.slug !== clinica) {
      console.log(`\n== ${f.nombre} (${f.slug})`);
      clinica = f.slug;
    }
    const canonica = especieCanonica(f.especie);
    const estado =
      f.especie.trim() === ""
        ? "en blanco — no se adivina, es trabajo de deducirEspecie.js"
        : canonica === null
          ? "NO SE RECONOCE — hay que mirarlo a mano"
          : canonica === f.especie
            ? "bien"
            : `→ «${canonica}»`;
    console.log(`   ${JSON.stringify(f.especie).padEnd(12)} ${String(f.n).padStart(5)}   ${estado}`);
    if (canonica !== null && canonica !== f.especie) {
      if (!porArreglar.has(f.slug)) porArreglar.set(f.slug, []);
      porArreglar.get(f.slug)!.push({ de: f.especie, a: canonica, n: f.n });
    }
  }

  const total = [...porArreglar.values()].flat().reduce((s, x) => s + x.n, 0);
  console.log(`\nPACIENTES POR NORMALIZAR: ${total}`);
  for (const [s, cambios] of porArreglar) {
    console.log(`   ${s}: ${cambios.reduce((a, x) => a + x.n, 0)}`);
  }

  if (!slug) {
    console.log("\nSin --slug no se escribe nada: esto es solo para mirar.");
    console.log("Para corregir una clínica: --slug <slug> --aplicar");
    await pool.end();
    return;
  }
  if (!aplicar) {
    console.log("\nNada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const cambios = porArreglar.get(slug) ?? [];
  let hechos = 0;
  for (const c of cambios) {
    const r = await pool.query(
      `UPDATE pacientes p SET especie = $3
         FROM tenants t
        WHERE t.id = p.tenant_id AND t.slug = $1 AND p.especie = $2`,
      [slug, c.de, c.a]
    );
    hechos += r.rowCount ?? 0;
    console.log(`   «${c.de}» → «${c.a}»: ${r.rowCount}`);
  }
  console.log(`\nNORMALIZADOS: ${hechos}`);
  await pool.end();
}

void main();
