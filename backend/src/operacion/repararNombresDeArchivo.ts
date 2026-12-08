import { pool } from "../db";
import { nombreEnUtf8 } from "../almacenamiento/nombreSubido";

// ---------------------------------------------------------------------
// LOS NOMBRES DE ARCHIVO QUE YA ESTÁN GUARDADOS MAL
//
//   node dist/operacion/repararNombresDeArchivo.js [--aplicar]
//
// Sin `--aplicar` no escribe: lista lo que cambiaría, por clínica.
//
// El daño se produjo al subir (ver `almacenamiento/nombreSubido.ts`) y
// ya está corregido en ese camino. Esto arregla lo que entró antes.
//
// SOLO SE TOCA EL NOMBRE QUE SE MUESTRA. La `url` es la llave del
// objeto en el almacenamiento —un uuid— y no se toca ni se mira: si se
// renombrara, el archivo dejaría de encontrarse.
// ---------------------------------------------------------------------

async function main(): Promise<void> {
  const aplicar = process.argv.includes("--aplicar");

  const filas = await pool.query<{
    id: string;
    nombre_archivo: string;
    slug: string | null;
    clinica: string | null;
  }>(
    // `archivos` no tiene tenant_id: cuelga de un paciente o de un caso,
    // y a veces de ninguno de los dos (un adjunto del chat). La clínica
    // se resuelve por el primero que haya.
    `SELECT a.id, a.nombre_archivo, t.slug, t.nombre AS clinica
       FROM archivos a
       LEFT JOIN pacientes p ON p.id = a.paciente_id
       LEFT JOIN casos c ON c.id = a.caso_id
       LEFT JOIN tenants t ON t.id = COALESCE(p.tenant_id, c.tenant_id)
      WHERE a.nombre_archivo ~ '[ÃâÂ]'
      ORDER BY t.slug NULLS LAST, a.nombre_archivo`
  );

  const porClinica = new Map<string, number>();
  let cambiarian = 0;
  for (const f of filas.rows) {
    const nuevo = nombreEnUtf8(f.nombre_archivo);
    if (nuevo === f.nombre_archivo) continue;
    const donde = f.slug ?? "(sin clínica)";
    porClinica.set(donde, (porClinica.get(donde) ?? 0) + 1);
    cambiarian++;
    console.log(`   ${donde}: «${f.nombre_archivo}» → «${nuevo}»`);
    if (aplicar) {
      await pool.query(`UPDATE archivos SET nombre_archivo = $2 WHERE id = $1`, [f.id, nuevo]);
    }
  }

  console.log(`\n${aplicar ? "REPARADOS" : "POR REPARAR"}: ${cambiarian}`);
  for (const [slug, n] of porClinica) console.log(`   ${slug}: ${n}`);
  if (!aplicar) console.log("\nNada se escribió. Para aplicarlo: --aplicar");
  await pool.end();
}

void main();
