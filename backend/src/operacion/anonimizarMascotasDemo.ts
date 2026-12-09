import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { nombreDeMascotaFicticio, normalizarParaComparar } from "../migracion/anonimizar";

// ---------------------------------------------------------------------
// LOS NOMBRES DE MASCOTA DE LA DEMO, CAMBIADOS POR FICTICIOS
//
//   node dist/operacion/anonimizarMascotasDemo.js [--aplicar]
//
// Sin `--aplicar` no escribe nada: da el informe y se va.
//
// ---------------------------------------------------------------------
// POR QUÉ HACE FALTA
// ---------------------------------------------------------------------
//
// La anonimización del 21c se hace EN ORIGEN —sobre los archivos de
// Digital Vet, antes de cargarlos— y cubre el nombre del dueño, la
// cédula, los teléfonos, el correo, la dirección y los nombres del
// personal. Eso funciona y está verificado.
//
// Lo que no cubría era **el nombre de la mascota**. Medido el 8 de
// diciembre en producción: **766 de los 787** nombres de mascota de la
// clínica de demostración existen tal cual en Medicavet.
//
// Un nombre de mascota no es un dato inocente. «Mikka» más «9 Bebés» más
// la fecha de la consulta identifica a una clienta para cualquiera que
// conozca la clínica, y la historia clínica que cuelga de esa ficha es
// real.
//
// Esto corre SOBRE LA BASE y no en origen, porque los datos ya están
// cargados. Es la excepción, no el método: lo que se cargue de acá en
// adelante pasa por el anonimizador de origen.
//
// ---------------------------------------------------------------------
// TRES CANDADOS, Y NINGUNO SOBRA
// ---------------------------------------------------------------------
//
//   1. **Solo la clínica de demostración**, identificada por
//      `tenants.es_demostracion = true` **y** por nombre —el mismo
//      criterio doble que usa el seed—. Si el slug no está en la lista
//      permitida, no corre.
//   2. **Solo los pacientes de origen `digital_vet`.** Los que el seed
//      creó ya tienen nombres inventados y no hay por qué tocarlos.
//   3. **Ningún candidato puede ser un nombre real de Medicavet.** Es la
//      misma precaución que el anonimizador de personas, y por el mismo
//      motivo: con 120 nombres y 1 308 pacientes, muchos candidatos caen
//      sobre uno que existe de verdad. Si eso pasara, el resultado sería
//      el nombre de una mascota real pegado a la historia de otra, que
//      es peor que el problema que se quiere resolver.
//
// El mapeo es determinista: la misma mascota da siempre el mismo nombre
// ficticio, así que el guion se puede volver a correr y no renombra lo
// ya renombrado.
// ---------------------------------------------------------------------

/** Las únicas clínicas donde esto puede correr. */
const PERMITIDAS = new Set(["clinica-demo-vetline", "clinica-all-pets"]);

/** La semilla del 21c: tiene que ser la misma para que el mapeo no cambie. */
const SEMILLA = "vetline-demo-21c";

function argumento(nombre: string): boolean {
  return process.argv.includes(`--${nombre}`);
}

async function main(): Promise<void> {
  const aplicar = argumento("aplicar");

  // CANDADO 1 — la clínica.
  const t = await pool.query<{ id: string; nombre: string; slug: string; es_demostracion: boolean }>(
    `SELECT id, nombre, slug, es_demostracion FROM tenants WHERE slug = ANY($1)`,
    [[...PERMITIDAS]]
  );
  const demo = t.rows.find((f) => f.es_demostracion);
  if (!demo) {
    console.error(
      `No hay ninguna clínica de demostración (es_demostracion = true) entre ${[...PERMITIDAS].join(
        ", "
      )}. Encontradas: ${t.rows.map((f) => `${f.slug}(demo=${f.es_demostracion})`).join(", ") || "ninguna"}`
    );
    process.exit(1);
  }
  if (!PERMITIDAS.has(demo.slug)) {
    console.error(`«${demo.slug}» no está en la lista permitida.`);
    process.exit(1);
  }
  console.log(`Clínica: ${demo.nombre} (${demo.slug})`);

  // LOS NOMBRES REALES DE LAS OTRAS CLÍNICAS, para no caer encima de uno.
  // Se leen con el pool y no con el alcance de la demo a propósito: la
  // pregunta es justamente «¿este nombre existe en otra clínica?».
  const reales = await pool.query<{ nombre: string }>(
    `SELECT DISTINCT nombre FROM pacientes WHERE tenant_id <> $1`,
    [demo.id]
  );
  const ocupados = new Set(reales.rows.map((f) => normalizarParaComparar(f.nombre)));
  console.log(`Nombres de mascota que existen en OTRAS clínicas: ${ocupados.size}`);

  await conAlcanceTenant(demo.id, async (db) => {
    // CANDADO 2 — solo los importados.
    const pacientes = await db.query<{ id: string; nombre: string; origen_id: string | null }>(
      `SELECT id, nombre, origen_id FROM pacientes
        WHERE origen_sistema = 'digital_vet'
        ORDER BY nombre`
    );
    console.log(`Pacientes de origen digital_vet: ${pacientes.rowCount}`);

    const otros = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pacientes WHERE origen_sistema IS DISTINCT FROM 'digital_vet'`
    );
    console.log(`Pacientes que NO se tocan (del seed o creados a mano): ${otros.rows[0].n}`);

    const cambios: Array<{ id: string; antes: string; despues: string }> = [];
    const yaFicticios: string[] = [];
    for (const p of pacientes.rows) {
      // La clave del mapeo es `origen_id` cuando existe —es estable—, y
      // el nombre cuando no. Con el nombre como clave, volver a correr
      // el guion sobre un nombre ya ficticio daría OTRO nombre; con
      // `origen_id` da siempre el mismo.
      const clave = p.origen_id ?? p.nombre;
      const nuevo = nombreDeMascotaFicticio(SEMILLA, clave, ocupados);
      if (normalizarParaComparar(nuevo) === normalizarParaComparar(p.nombre)) {
        yaFicticios.push(p.nombre);
        continue;
      }
      cambios.push({ id: p.id, antes: p.nombre, despues: nuevo });
    }

    // CANDADO 3 — la aserción, antes de escribir.
    const fugas = cambios.filter((c) => ocupados.has(normalizarParaComparar(c.despues)));
    if (fugas.length > 0) {
      console.error(
        `\nFUGA: ${fugas.length} nombre(s) ficticio(s) coinciden con un nombre real de otra ` +
          `clínica. NO se escribe nada.`
      );
      for (const f of fugas.slice(0, 10)) console.error(`   ${f.antes} -> ${f.despues}`);
      process.exit(1);
    }

    console.log(`\nPOR RENOMBRAR: ${cambios.length}`);
    console.log(`YA tenían el nombre ficticio (nada que hacer): ${yaFicticios.length}`);
    console.log(`\nLos primeros 15:`);
    for (const c of cambios.slice(0, 15)) {
      console.log(`   ${c.antes.padEnd(28)} -> ${c.despues}`);
    }

    const distintos = new Set(cambios.map((c) => normalizarParaComparar(c.despues)));
    console.log(`\nNombres ficticios distintos: ${distintos.size} para ${cambios.length} pacientes`);

    if (!aplicar) {
      console.log(`\nNada se escribió. Para aplicarlo: --aplicar`);
      return;
    }

    for (const c of cambios) {
      await db.query(`UPDATE pacientes SET nombre = $2 WHERE id = $1`, [c.id, c.despues]);
    }
    console.log(`\nRENOMBRADOS: ${cambios.length}`);

    // LA COMPROBACIÓN DE DESPUÉS, leyendo de la base y no de la memoria.
    const quedan = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pacientes p
        WHERE p.origen_sistema = 'digital_vet'
          AND EXISTS (SELECT 1 FROM pacientes o
                       WHERE o.tenant_id <> p.tenant_id
                         AND lower(o.nombre) = lower(p.nombre))`
    );
    console.log(
      `Pacientes de la demo cuyo nombre todavía existe en otra clínica: ${quedan.rows[0].n}`
    );
  });

  await pool.end();
}

void main();
