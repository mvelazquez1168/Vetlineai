import { pool } from "../db";

// ---------------------------------------------------------------------
// LOS LABORATORIOS VIEJOS, MARCADOS COMO REVISADOS
//
//   node dist/operacion/marcarLaboratoriosRevisados.js \
//     --slug <slug> [--dias 30] [--aplicar]
//
// Sin `--aplicar` no escribe nada: cuenta y muestra por año.
//
// ---------------------------------------------------------------------
// POR QUÉ HACE FALTA
// ---------------------------------------------------------------------
//
// Una clínica que importa su historia entra con todos sus laboratorios
// en «resultado recibido, nadie lo vio»: para la base son pendientes.
//
// Medido en producción el 8 de diciembre: **Medicavet arranca con 1 188
// laboratorios sin revisar**, de 2020 a 2026 —241 hemogramas, 150
// coprológicos, 126 urianálisis—. El aviso «resultados de laboratorio
// sin revisar» queda encendido desde el primer día y con un número que
// nadie va a bajar: nadie va a revisar un hemograma de 2021.
//
// Un aviso que no se puede apagar deja de ser un aviso. Enseña a
// ignorar la franja de alertas, y ahí se pierden los resultados de
// verdad.
//
// ---------------------------------------------------------------------
// QUÉ MARCA, Y QUÉ NO
// ---------------------------------------------------------------------
//
// Solo lo que tiene **más de `--dias`** (30 por omisión). Lo reciente se
// deja pendiente a propósito: es lo que de verdad hay que mirar.
//
// `visto_por` queda **NULO**. Eso es deliberado y es la diferencia
// entre un dato y una mentira: nadie lo revisó. Se marca como visto para
// que deje de avisar, no para decir que un médico lo leyó. Quien mire la
// ficha ve el estudio con sus valores; lo que no ve es un nombre que no
// corresponde.
//
// NO TOCA los anulados ni los estudios de imágenes: esos ya no cuentan
// como pendientes desde la migración 268.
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
  const dias = Number(argumento("dias") ?? 30);

  if (!slug) {
    console.error("Falta --slug <slug>. Esto escribe en una sola clínica, nunca en todas.");
    process.exit(1);
  }
  if (!Number.isFinite(dias) || dias < 0) {
    console.error("El parámetro de antigüedad en días tiene que ser un número.");
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`,
    [slug]
  );
  if (t.rowCount === 0) {
    console.error(`No existe la clínica «${slug}».`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})`);
  console.log(`Se marcarían los que tienen más de ${dias} día(s).\n`);

  // El predicado es el único del sistema (migración 268): si cambiara,
  // este guion cambiaría con él y no habría que acordarse.
  const CONDICION = `
    e.tenant_id = $1
    AND exp_estudio_pendiente_de_revisar(e)
    AND e.fecha_resultado < now() - ($2::text || ' days')::interval
  `;

  const porAnio = await pool.query<{ a: number; n: number }>(
    `SELECT extract(year from e.fecha_resultado)::int AS a, count(*)::int AS n
       FROM exp_estudios_lab e
      WHERE ${CONDICION}
      GROUP BY 1 ORDER BY 1`,
    [tenantId, String(dias)]
  );
  for (const f of porAnio.rows) console.log(`   ${f.a}: ${f.n}`);
  const total = porAnio.rows.reduce((a, x) => a + x.n, 0);

  const quedan = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM exp_estudios_lab e
      WHERE e.tenant_id = $1 AND exp_estudio_pendiente_de_revisar(e)
        AND e.fecha_resultado >= now() - ($2::text || ' days')::interval`,
    [tenantId, String(dias)]
  );

  console.log(`\nPOR MARCAR: ${total}`);
  console.log(`QUEDAN PENDIENTES (los de los últimos ${dias} días): ${quedan.rows[0].n}`);

  if (!aplicar) {
    console.log("\nNada se escribió. Para aplicarlo: --aplicar");
    await pool.end();
    return;
  }

  const r = await pool.query(
    `UPDATE exp_estudios_lab e SET visto_en = now()
      WHERE ${CONDICION}`,
    [tenantId, String(dias)]
  );
  console.log(`\nMARCADOS: ${r.rowCount}. \`visto_por\` queda nulo: nadie los revisó de verdad.`);
  await pool.end();
}

void main();
