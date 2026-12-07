// =====================================================================
// UN RESPALDO TIENE QUE PODER RESTAURARSE ENTERO — hallazgo H1.
//
//   docker compose exec backend npm run restauracion-limpia
//
// SIN --transpile-only. Entra al conjunto que corre antes de desplegar.
//
// ---------------------------------------------------------------------
// QUÉ PASÓ
// ---------------------------------------------------------------------
//
// Al copiar la base para la rama de sedes, `pg_restore` falló en dos
// objetos y **terminó con código 0**:
//
//     COPY failed for table "invitaciones_medico":
//       ERROR: relation "roles" does not exist
//       CONTEXT: SQL function "roles_existen" during inlining
//
// `invitaciones_medico` tiene un CHECK que llama a `roles_existen()`, y
// esa función consultaba `roles` sin calificar el esquema. `pg_restore`
// corre con `search_path = ''`. La tabla quedó vacía, la FK que la
// referencia no se creó, y el proceso dijo que todo salió bien.
//
// Eso es el camino de un restablecimiento desde un respaldo de
// producción. Por eso esto es una prueba y no una nota.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ ASÍ
// ---------------------------------------------------------------------
//
// 1. **La regla**: ninguna función usada por un CHECK o por un DEFAULT
//    puede quedarse sin `search_path` fijo. Es barato, es estructural y
//    corre en milisegundos.
//
// 2. **El hecho**: un `pg_dump` + `pg_restore` de la base de desarrollo
//    a una base temporal, sin un solo error, y con los MISMOS conteos
//    en todas las tablas. Esto es lo que de verdad cierra el hallazgo:
//    la regla sola podría estar mirando el lugar equivocado.
//
//    El punto 2 necesita `pg_dump`/`pg_restore` en el contenedor y
//    permiso para crear una base. Si no están, se dice y se sigue: la
//    regla igual corre. Lo que NO se hace es callarlo.
// =====================================================================
import { execFileSync } from "child_process";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const BASE_TEMPORAL = "vetplatform_prueba_restauracion";
let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** La cadena de conexión partida, para pasársela a pg_dump. */
function conexion(): { host: string; port: string; user: string; pass: string; db: string } {
  const u = new URL(process.env.DATABASE_URL ?? "");
  return {
    host: u.hostname,
    port: u.port || "5432",
    user: decodeURIComponent(u.username),
    pass: decodeURIComponent(u.password),
    db: u.pathname.replace(/^\//, ""),
  };
}

function hay(programa: string): boolean {
  try {
    execFileSync("sh", ["-c", `command -v ${programa}`], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_restauracion_limpia");

  // ===================================================================
  console.log("\n1. LA REGLA: funciones de CHECK y DEFAULT con search_path fijo");
  // ===================================================================
  const sinSearchPath = await pool.query<{ funcion: string; usada_por: string }>(
    `SELECT DISTINCT p.oid::regprocedure::text AS funcion,
            CASE WHEN d.classid = 'pg_constraint'::regclass THEN 'un CHECK' ELSE 'un DEFAULT' END
              AS usada_por
       FROM pg_depend d
       JOIN pg_proc p ON p.oid = d.refobjid
      WHERE d.refclassid = 'pg_proc'::regclass
        AND d.classid IN ('pg_constraint'::regclass, 'pg_attrdef'::regclass)
        AND NOT EXISTS (
          SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) AS c(v)
           WHERE c.v LIKE 'search_path=%'
        )
      ORDER BY 1`
  );
  assert(
    sinSearchPath.rows.length === 0,
    "ninguna función usada por un CHECK o un DEFAULT se queda sin search_path fijo",
    sinSearchPath.rows
  );

  // ¿Y LA REGLA SIRVE, O MIRA AL VACÍO? Hoy no queda ninguna función
  // usada por un CHECK —la migración 260 sacó la última, justamente
  // porque un CHECK que consulta otra tabla no sobrevive a una
  // restauración—, así que «cero hallazgos» no prueba nada por sí solo.
  //
  // Se le pone delante una infracción de verdad y se mira si la
  // encuentra. Es la única forma de saber que el guardián está vivo: un
  // guardián que nunca se vio fallar no es un guardián.
  const cli = await pool.connect();
  let detectada: string[] = [];
  try {
    await cli.query("BEGIN");
    await cli.query(`CREATE FUNCTION probe_sin_search_path() RETURNS boolean AS $$
      SELECT EXISTS (SELECT 1 FROM roles) $$ LANGUAGE sql STABLE`);
    await cli.query(`CREATE TABLE probe_con_check (
      id int PRIMARY KEY, CONSTRAINT probe_check CHECK (probe_sin_search_path()))`);
    const r = await cli.query<{ funcion: string }>(
      `SELECT DISTINCT p.oid::regprocedure::text AS funcion
         FROM pg_depend d JOIN pg_proc p ON p.oid = d.refobjid
        WHERE d.refclassid = 'pg_proc'::regclass
          AND d.classid IN ('pg_constraint'::regclass, 'pg_attrdef'::regclass)
          AND NOT EXISTS (
            SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) AS x(v)
             WHERE x.v LIKE 'search_path=%')`
    );
    detectada = r.rows.map((x) => x.funcion);
  } finally {
    await cli.query("ROLLBACK").catch(() => {});
    cli.release();
  }
  assert(
    detectada.some((f) => f.startsWith("probe_sin_search_path")),
    "y la regla ENCUENTRA una infracción cuando se le pone una delante",
    detectada
  );

  // ===================================================================
  console.log("\n2. EL HECHO: pg_dump y pg_restore completos, sin perder filas");
  // ===================================================================
  if (!hay("pg_dump") || !hay("pg_restore") || !hay("createdb")) {
    console.log(
      "[AVISO] Este contenedor no trae pg_dump/pg_restore/createdb: la prueba de la\n" +
        "        restauración NO se corrió. La regla de arriba sí. Para correrla entera:\n" +
        "        apk add --no-cache postgresql17-client, o correrla desde el servidor."
    );
    await pool.end();
    console.log("\n" + "-".repeat(70));
    console.log(ok ? `TODO BIEN (${total}/${total}, sin la restauración)` : "HAY FALLOS");
    process.exit(ok ? 0 : 1);
  }

  const c = conexion();
  const env = { ...process.env, PGPASSWORD: c.pass };
  const comunes = ["-h", c.host, "-p", c.port, "-U", c.user];
  const archivo = "/tmp/prueba-restauracion.dump";

  const antes = await conteos(c.db);

  console.log("   volcando…");
  execFileSync("pg_dump", [...comunes, "-Fc", "-f", archivo, c.db], { env, stdio: "pipe" });

  console.log("   creando la base temporal…");
  try {
    execFileSync("dropdb", [...comunes, "--if-exists", BASE_TEMPORAL], { env, stdio: "pipe" });
  } catch {
    /* no existía */
  }
  execFileSync("createdb", [...comunes, BASE_TEMPORAL], { env, stdio: "pipe" });

  console.log("   restaurando…");
  let salida = "";
  let errores = 0;
  try {
    salida = execFileSync(
      "pg_restore",
      [...comunes, "-d", BASE_TEMPORAL, "--no-owner", "--exit-on-error", archivo],
      { env, stdio: "pipe" }
    ).toString();
  } catch (e) {
    const err = e as { stderr?: Buffer };
    salida = err.stderr?.toString() ?? String(e);
    errores = 1;
  }
  assert(errores === 0, "pg_restore termina SIN un solo error", salida.slice(0, 600));

  const despues = await conteos(BASE_TEMPORAL);
  const distintas = [...antes.entries()].filter(([t, n]) => despues.get(t) !== n);
  assert(
    distintas.length === 0,
    `las ${antes.size} tablas tienen los mismos conteos antes y después`,
    distintas.slice(0, 10).map(([t, n]) => `${t}: ${n} -> ${despues.get(t) ?? "(no está)"}`)
  );

  // La FK que se perdía, por su nombre: es el síntoma concreto del
  // hallazgo y conviene que la prueba lo nombre.
  const fk = await enLaBase(
    BASE_TEMPORAL,
    `SELECT count(*)::text AS n FROM pg_constraint
      WHERE conname = 'invitacion_enlace_copiado_invitacion_id_fkey'`
  );
  assert(fk === "1", "y la FK que se perdía (invitacion_enlace_copiado_invitacion_id_fkey) está");

  try {
    execFileSync("dropdb", [...comunes, "--if-exists", BASE_TEMPORAL], { env, stdio: "pipe" });
  } catch {
    /* que quede, no es grave */
  }
  await pool.end();

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

/** Cuántas filas tiene cada tabla, para comparar antes y después. */
async function conteos(base: string): Promise<Map<string, string>> {
  const { Pool } = await import("pg");
  const u = new URL(process.env.DATABASE_URL ?? "");
  u.pathname = `/${base}`;
  const p = new Pool({ connectionString: u.toString() });
  try {
    const tablas = await p.query<{ t: string }>(
      `SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`
    );
    const m = new Map<string, string>();
    for (const { t } of tablas.rows) {
      const r = await p.query<{ n: string }>(`SELECT count(*)::text AS n FROM public."${t}"`);
      m.set(t, r.rows[0].n);
    }
    return m;
  } finally {
    await p.end();
  }
}

async function enLaBase(base: string, sql: string): Promise<string> {
  const { Pool } = await import("pg");
  const u = new URL(process.env.DATABASE_URL ?? "");
  u.pathname = `/${base}`;
  const p = new Pool({ connectionString: u.toString() });
  try {
    return (await p.query<{ n: string }>(sql)).rows[0].n;
  } finally {
    await p.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
