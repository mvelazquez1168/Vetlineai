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
//   3. **Ningún paciente se queda con su nombre original.** Es la
//      aserción que de verdad cierra el problema, y corre ANTES de
//      escribir: si un solo paciente quedara con el nombre que traía, no
//      se escribe nada.
//
//      La aserción que NO está, y por qué: no se exige que el nombre
//      nuevo sea distinto de todos los nombres reales de Medicavet. La
//      primera versión lo exigía, copiando el criterio del anonimizador
//      de personas, y el resultado medido fue **73 nombres para 1 308
//      pacientes**: buscar «Carbón» en la demo devolvía dieciocho
//      perros. El argumento completo está en `anonimizar.ts`, arriba de
//      la lista; en resumen, «Luna» no identifica a nadie y lo que hacía
//      identificable a la demo era que sus nombres eran los de Medicavet
//      para los MISMOS animales.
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

  // CUÁNTOS NOMBRES COMPARTE HOY CON OTRA CLÍNICA. No es un candado
  // —ver el punto 3 del encabezado—, es la medida del problema que esto
  // resuelve, para poder decir el antes y el después.
  const compartidos = await pool.query<{ n: number }>(
    `SELECT count(DISTINCT p.nombre)::int AS n FROM pacientes p
      WHERE p.tenant_id = $1
        AND EXISTS (SELECT 1 FROM pacientes o
                     WHERE o.tenant_id <> p.tenant_id
                       AND lower(o.nombre) = lower(p.nombre))`,
    [demo.id]
  );
  console.log(`Nombres de la demo que hoy existen tal cual en otra clínica: ${compartidos.rows[0].n}`);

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
    for (const p of pacientes.rows) {
      // La clave del mapeo es `origen_id` cuando existe —es estable—, y
      // el nombre cuando no. Con el nombre como clave, volver a correr
      // el guion sobre un nombre ya ficticio daría OTRO nombre; con
      // `origen_id` da siempre el mismo.
      const clave = p.origen_id ?? p.nombre;
      const nuevo = nombreDeMascotaFicticio(SEMILLA, clave, p.nombre);
      cambios.push({ id: p.id, antes: p.nombre, despues: nuevo });
    }

    // CANDADO 3 — la aserción, antes de escribir: nadie se queda con su
    // nombre original. `cambios` ya excluye a los que coinciden, así que
    // esto tiene que dar cero siempre; si diera algo, el filtro de
    // arriba está roto y no se escribe nada.
    const sinCambiar = cambios.filter(
      (c) => normalizarParaComparar(c.antes) === normalizarParaComparar(c.despues)
    );
    if (sinCambiar.length > 0) {
      console.error(
        `\nFUGA: ${sinCambiar.length} paciente(s) se quedarían con su nombre original. ` +
          `NO se escribe nada.`
      );
      for (const f of sinCambiar.slice(0, 10)) console.error(`   ${f.antes}`);
      process.exit(1);
    }

    console.log(`\nPOR RENOMBRAR: ${cambios.length}`);
    console.log(`\nLos primeros 15:`);
    for (const c of cambios.slice(0, 15)) {
      console.log(`   ${c.antes.padEnd(28)} -> ${c.despues}`);
    }

    // LA DISTRIBUCIÓN, porque una demo con once mascotas por nombre no
    // se ve como una clínica. Medicavet tiene 787 nombres para 3 265
    // pacientes: 4,1 por nombre, y eso es la referencia.
    const porNombre = new Map<string, number>();
    for (const c of cambios) {
      const k = normalizarParaComparar(c.despues);
      porNombre.set(k, (porNombre.get(k) ?? 0) + 1);
    }
    const maximo = Math.max(...porNombre.values());
    console.log(
      `\nNombres ficticios distintos: ${porNombre.size} para ${cambios.length} pacientes ` +
        `(${(cambios.length / porNombre.size).toFixed(1)} por nombre, el más repetido ${maximo} veces)`
    );

    if (!aplicar) {
      console.log(`\nNada se escribió. Para aplicarlo: --aplicar`);
      return;
    }

    for (const c of cambios) {
      await db.query(`UPDATE pacientes SET nombre = $2 WHERE id = $1`, [c.id, c.despues]);
    }
    console.log(`\nRENOMBRADOS: ${cambios.length}`);

    // LA COMPROBACIÓN DE DESPUÉS, leyendo de la base y no de la memoria.
    //
    // ESTA CONSULTA NO PUEDE PREGUNTAR POR OTRA CLÍNICA, y la primera
    // versión lo intentaba: tenía un `WHERE o.tenant_id <> p.tenant_id`
    // y respondía 0. Un cero que no significaba nada: adentro de
    // `conAlcanceTenant` la RLS limita `pacientes` a la demo, así que la
    // subconsulta no podía ver ni una fila de otra clínica. Daba 0
    // siempre, con o sin renombrado.
    //
    // Lo que sí se comprueba acá es lo que esta corrida tenía que
    // lograr: que ningún paciente conserve el nombre con el que entró.
    const quedan = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pacientes
        WHERE origen_sistema = 'digital_vet'
          AND nombre = ANY($1)`,
      [cambios.map((c) => c.antes)]
    );
    console.log(`Pacientes que conservan un nombre de los originales: ${quedan.rows[0].n}`);
    if (quedan.rows[0].n > 0) {
      console.error(
        "ATENCIÓN: quedó al menos un nombre original. Revisar antes de dar esto por hecho."
      );
    }
  });

  await pool.end();
}

void main();
