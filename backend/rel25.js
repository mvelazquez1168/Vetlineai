const { Pool } = require("pg");
const p = new Pool({ connectionString: process.env.DATABASE_URL });
const tablas = ["notificaciones","correos_enviados","crm_mensajes","crm_campanas","crm_campana_destinatarios","nps_encuestas","wa_envios","app_cli_mensajes","notificacion_preventivos","configuracion_notificaciones"];
(async () => {
  for (const t of tablas) {
    const r = await p.query(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position",
      [t]
    );
    const n = await p.query(`SELECT count(*)::int AS n FROM ${t}`);
    console.log(`\n== ${t}  (${n.rows[0].n} filas)`);
    console.log(r.rows.map((x) => "  " + x.column_name + " : " + x.data_type).join("\n"));
  }
  await p.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
