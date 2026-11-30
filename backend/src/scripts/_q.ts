import { pool } from "../db";
const sql = process.argv.slice(2).join(" ");
(async () => {
  try { const r = await pool.query(sql); console.log(JSON.stringify(r.rows)); }
  catch (e) { console.error("ERROR:", (e as Error).message); }
  finally { await pool.end(); }
})();
