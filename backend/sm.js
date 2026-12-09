const { pool } = require("/app/src/db");
(async () => {
  const c = await pool.query("select column_name from information_schema.columns where table_name='schema_migrations' order by ordinal_position");
  console.log("columnas: " + c.rows.map((r) => r.column_name).join(", "));
  await pool.end();
})().catch((e) => { console.error("FALLO " + e.message); process.exit(1); });
