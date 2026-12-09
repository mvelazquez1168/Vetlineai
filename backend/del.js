const { pool } = require("/app/src/db");
(async () => {
  const r = await pool.query("DELETE FROM schema_migrations WHERE filename LIKE '272%'");
  console.log("borradas: " + r.rowCount);
  await pool.end();
})().catch((e) => { console.error("FALLO " + e.message); process.exit(1); });
