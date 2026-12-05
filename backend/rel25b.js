const { Pool } = require("pg");
const p = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  const c = await p.query(
    `SELECT conrelid::regclass::text AS tabla, conname, pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE contype = 'c'
        AND conrelid::regclass::text IN ('correos_enviados','notificaciones','crm_mensajes','wa_envios')
      ORDER BY 1, 2`
  );
  for (const f of c.rows) console.log(`\n-- ${f.tabla}.${f.conname}\n   ${f.def}`);
  for (const t of ["correos_enviados", "notificaciones", "crm_mensajes"]) {
    const r = await p.query(`SELECT tipo, count(*)::int AS n FROM ${t} GROUP BY tipo ORDER BY 2 DESC`);
    console.log(`\n== tipos vistos en ${t}`);
    console.log(r.rows.map((x) => `   ${x.n}\t${x.tipo}`).join("\n") || "   (ninguno)");
  }
  await p.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
