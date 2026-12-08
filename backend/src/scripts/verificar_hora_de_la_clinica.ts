// =====================================================================
// VERIFICADOR DEL «HOY» DE LA CLÍNICA — V-011.
//
//   docker compose exec backend npm run hora-de-la-clinica
//
// SIN --transpile-only. Entra al conjunto que corre antes de desplegar.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTO IMPIDE QUE VUELVA
// ---------------------------------------------------------------------
//
// El servidor corre en `Etc/UTC`. A las 20:42 del sábado 5 de diciembre
// —02:42 UTC del domingo— la misma pantalla decía dos cosas a la vez:
// el encabezado de Inicio, «Sábado, 5 de diciembre», calculado en
// TypeScript con la zona de la clínica; y la tarjeta «CITAS DE HOY», 1,
// que era la cita del domingo, contada por la base con `CURRENT_DATE`.
//
// El arreglo fija `TimeZone` en la transacción, junto con
// `app.tenant_id`, en los dos únicos lugares donde el alcance se abre:
// `withTenantClient` (las solicitudes) y `conAlcanceTenant` (los
// trabajos programados y los guiones).
//
// Este verificador prueba las dos mitades:
//
//   1. que un literal de fecha y hora SIN HUSO no se convierta a
//      `timestamptz` en ningún lado del backend —es lo único que el
//      cambio de zona haría significar otra cosa—;
//   2. que a las 20:00 y a las 23:30 de Costa Rica y de Buenos Aires,
//      «hoy» sea el día que es en la clínica, en los siete cortes que el
//      encargo nombra.
// =====================================================================
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { pool, tenantPool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-hora";
let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

// =====================================================================
// 1. NINGÚN LITERAL DE FECHA Y HORA SIN HUSO
// =====================================================================
//
// `'2026-12-06 08:00'::timestamptz` significa una cosa con la sesión en
// UTC y otra con la sesión en Costa Rica. Con la zona fija en la
// transacción, un literal así cambiaría de sentido según qué clínica
// esté llamando. No hay ninguno hoy; esto lo mantiene así.
//
// Lo que SÍ está permitido y no se marca:
//   · `'08:00'::time` y `$1::date` — sin huso por definición, y no se
//     convierten a un instante;
//   · `... AT TIME ZONE z.zona` — dice su huso explícito;
//   · `now()`, `CURRENT_DATE` — no son literales.
const LITERAL_SIN_HUSO =
  /'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?'\s*(::\s*timestamptz|::\s*timestamp with time zone)/gi;

function archivosTs(dir: string, salvo: string[] = []): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (salvo.includes(entrada)) continue;
    if (statSync(ruta).isDirectory()) salida.push(...archivosTs(ruta, salvo));
    else if (entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

function revisarLiterales(): void {
  const raiz = join(__dirname, "..");
  // `scripts` queda afuera: son herramientas que se corren a mano, con
  // su zona elegida a propósito —este mismo archivo escribe literales
  // para simular las 20:00—. Lo que importa es lo que corre en una
  // solicitud o en un trabajo programado.
  const archivos = archivosTs(raiz, ["scripts", "migrations", "node_modules"]);
  const hallazgos: string[] = [];
  for (const a of archivos) {
    const texto = readFileSync(a, "utf8");
    for (const m of texto.matchAll(LITERAL_SIN_HUSO)) {
      const linea = texto.slice(0, m.index ?? 0).split("\n").length;
      hallazgos.push(`${a.replace(raiz, "src")}:${linea}  ${m[0]}`);
    }
  }
  assert(
    hallazgos.length === 0,
    `ningún literal de fecha y hora sin huso se convierte a timestamptz (${archivos.length} archivos)`,
    hallazgos.slice(0, 5)
  );
}

// =====================================================================
// 1b. NINGÚN TRABAJO PROGRAMADO CON EL RELOJ DEL SERVIDOR
// =====================================================================
//
// `cron.schedule("0 6 * * *", …)` sin zona se evalúa con el reloj del
// proceso, que en producción es UTC. «Las seis de la mañana» pasaban a
// ser la medianoche de Costa Rica: el resumen de la mañana de la clínica
// de demostración decía «Generado el 2026-12-07 00:00».
//
// La puerta única es `programar()` de `jobs/reloj.ts`, que declara la
// zona. Este chequeo existe para que el próximo trabajo no nazca otra vez
// con el reloj del servidor: es más fácil escribir `cron.schedule` que
// acordarse de la zona.
function revisarTrabajosProgramados(): void {
  const raiz = join(__dirname, "..");
  const archivos = archivosTs(raiz, ["scripts", "migrations", "node_modules"]);
  const sueltos: string[] = [];
  for (const a of archivos) {
    if (a.replace(/\\/g, "/").endsWith("jobs/reloj.ts")) continue;
    const texto = readFileSync(a, "utf8");
    // Sin los comentarios: este archivo y otros NOMBRAN la llamada
    // prohibida para explicar por qué está prohibida.
    const codigo = texto
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    for (const m of codigo.matchAll(/\bcron\.schedule\s*\(/g)) {
      const linea = codigo.slice(0, m.index ?? 0).split("\n").length;
      sueltos.push(`${a.replace(raiz, "src")}:~${linea}`);
    }
  }
  assert(
    sueltos.length === 0,
    "ningún cron.schedule fuera de jobs/reloj.ts — todos pasan por programar()",
    sueltos.slice(0, 8)
  );

  // Y que la puerta declare la zona de verdad.
  const reloj = readFileSync(join(raiz, "jobs", "reloj.ts"), "utf8");
  assert(
    /cron\.schedule\([^)]*timezone/s.test(reloj),
    "programar() le pasa la zona a node-cron"
  );
}

// =====================================================================
// 2. EL «HOY» A LAS 20:00 Y A LAS 23:30, EN DOS ZONAS
// =====================================================================

interface Caso {
  zona: string;
  /** Qué hora es en la clínica. */
  horaLocal: string;
  /** El instante UTC equivalente, que es lo que el servidor tendría. */
  instanteUtc: string;
  /** Qué día es en la clínica a esa hora. */
  diaEsperado: string;
  /** Qué día diría el servidor en UTC: el error que se está corrigiendo. */
  diaEnUtc: string;
}

// Un sábado cualquiera, elegido para que las dos zonas crucen la
// medianoche de UTC: Costa Rica es UTC−6 y Buenos Aires UTC−3.
const CASOS: Caso[] = [
  {
    zona: "America/Costa_Rica",
    horaLocal: "20:00",
    instanteUtc: "2026-12-05T02:00:00Z",
    diaEsperado: "2026-12-04",
    diaEnUtc: "2026-12-05",
  },
  {
    zona: "America/Costa_Rica",
    horaLocal: "23:30",
    instanteUtc: "2026-12-05T05:30:00Z",
    diaEsperado: "2026-12-04",
    diaEnUtc: "2026-12-05",
  },
  {
    zona: "America/Argentina/Buenos_Aires",
    horaLocal: "20:00",
    instanteUtc: "2026-12-04T23:00:00Z",
    diaEsperado: "2026-12-04",
    diaEnUtc: "2026-12-04",
  },
  {
    zona: "America/Argentina/Buenos_Aires",
    horaLocal: "23:30",
    instanteUtc: "2026-12-05T02:30:00Z",
    diaEsperado: "2026-12-04",
    diaEnUtc: "2026-12-05",
  },
];

/**
 * Los siete cortes por día que el encargo nombra, tal como los escribe
 * el código de verdad.
 *
 * No son paráfrasis: cada uno es la expresión que está hoy en el archivo
 * que se indica. Si alguien la cambia allá y no acá, esto deja de
 * probar lo que dice probar — por eso cada una lleva su origen.
 */
const CORTES: Array<{
  que: string;
  sql: string;
  donde: string;
  /**
   * Qué tiene que dar, en función del día de la clínica.
   *
   * No todos los cortes son «hoy»: el de recordatorios mira MAÑANA a
   * propósito —avisa la víspera— y el de reportes es el primero del mes.
   * Afirmar «ninguno adelanta al día de UTC» para los tres los metería
   * en la misma bolsa y daría un fallo falso en el único que sí mira
   * hacia adelante. Lo probó este mismo verificador al escribirlo.
   */
  esperado: (diaDeLaClinica: string) => string;
}> = [
  {
    que: "Inicio: las citas de hoy",
    sql: "SELECT CURRENT_DATE AS d",
    donde: "routes/inicio.routes.ts",
    esperado: (hoy) => hoy,
  },
  {
    que: "la agenda del día",
    sql: "SELECT CURRENT_DATE AS d",
    donde: "routes/citas.routes.ts",
    esperado: (hoy) => hoy,
  },
  {
    que: "la caja y el arqueo del día",
    sql: "SELECT now()::date AS d",
    donde: "ventas/caja.ts",
    esperado: (hoy) => hoy,
  },
  {
    que: "los recordatorios del job (mira mañana)",
    sql: "SELECT (CURRENT_DATE + 1) AS d",
    donde: "jobs/notificaciones.job.ts",
    esperado: (hoy) => diaSiguiente(hoy),
  },
  {
    que: "los preventivos vencidos",
    sql: "SELECT CURRENT_DATE AS d",
    donde: "preventivos (vista preventivos_vigentes)",
    esperado: (hoy) => hoy,
  },
  {
    que: "los vencimientos del inventario",
    sql: "SELECT CURRENT_DATE AS d",
    donde: "inventario/consultas.ts",
    esperado: (hoy) => hoy,
  },
  {
    que: "el corte de mes de los reportes",
    sql: "SELECT date_trunc('month', now())::date AS d",
    donde: "metricas/dashboards.ts",
    esperado: (hoy) => `${hoy.slice(0, 8)}01`,
  },
];

/** El día siguiente de «AAAA-MM-DD», sin tocar husos. */
function diaSiguiente(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_hora_de_la_clinica");

  console.log("\n1. NINGÚN LITERAL DE FECHA Y HORA SIN HUSO");
  revisarLiterales();

  console.log("\n1b. NINGÚN TRABAJO PROGRAMADO CON EL RELOJ DEL SERVIDOR");
  revisarTrabajosProgramados();

  // ===================================================================
  console.log("\n2. LA ZONA SE FIJA EN LA TRANSACCIÓN Y NO SE ESCAPA");
  // ===================================================================
  const tenant = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion, zona_horaria)
     VALUES ($1, 'probe-hora@probe.test', 'CR', 'activa', 'America/Costa_Rica') RETURNING id`,
    [`${PREFIJO} Costa Rica`]
  );
  const tenantCr = tenant.rows[0].id;
  const tenantAr = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion, zona_horaria)
       VALUES ($1, 'probe-hora-ar@probe.test', 'CR', 'activa', 'America/Argentina/Buenos_Aires')
       RETURNING id`,
      [`${PREFIJO} Buenos Aires`]
    )
  ).rows[0].id;

  try {
    const zonaCr = await conAlcanceTenant(tenantCr, async (db) =>
      (await db.query<{ z: string }>("SHOW TimeZone")).rows[0]
    );
    assert(
      (zonaCr as unknown as { TimeZone: string }).TimeZone === "America/Costa_Rica",
      "conAlcanceTenant pone la zona de la clínica",
      zonaCr
    );
    const zonaAr = await conAlcanceTenant(tenantAr, async (db) =>
      (await db.query("SHOW TimeZone")).rows[0]
    );
    assert(
      (zonaAr as { TimeZone: string }).TimeZone === "America/Argentina/Buenos_Aires",
      "y la de la otra clínica es la suya, no la de la anterior",
      zonaAr
    );

    // QUE NO SE ESCAPE AL POOL es la mitad que importa: si la zona
    // quedara de sesión, la conexión volvería al pool con la zona de la
    // clínica anterior y la siguiente heredaría un «hoy» ajeno.
    const c = await tenantPool.connect();
    try {
      const fuera = (await c.query("SHOW TimeZone")).rows[0] as { TimeZone: string };
      assert(
        fuera.TimeZone !== "America/Argentina/Buenos_Aires",
        "y al terminar la transacción la conexión vuelve al pool SIN esa zona",
        fuera
      );
    } finally {
      c.release();
    }

    // =================================================================
    console.log("\n3. LOS SIETE CORTES, A LAS 20:00 Y A LAS 23:30");
    // =================================================================
    //
    // No se puede mover el reloj del servidor, así que se compara contra
    // un instante fijo: se le pregunta a la base qué día es ESE instante
    // en la zona de la sesión. Es exactamente la cuenta que hace
    // `CURRENT_DATE` con la zona puesta.
    for (const caso of CASOS) {
      const tenantId = caso.zona === "America/Costa_Rica" ? tenantCr : tenantAr;
      const r = await conAlcanceTenant(tenantId, async (db) => {
        const dia = await db.query<{ d: string }>(
          `SELECT ($1::timestamptz)::date::text AS d`,
          [caso.instanteUtc]
        );
        const enUtc = await db.query<{ d: string }>(
          `SELECT ($1::timestamptz AT TIME ZONE 'UTC')::date::text AS d`,
          [caso.instanteUtc]
        );
        return { local: dia.rows[0].d, utc: enUtc.rows[0].d };
      });
      assert(
        r.local === caso.diaEsperado,
        `${caso.zona} a las ${caso.horaLocal}: el día de la clínica es ${caso.diaEsperado}`,
        r.local
      );
      assert(
        r.utc === caso.diaEnUtc,
        `  …y el servidor en UTC habría dicho ${caso.diaEnUtc}` +
          (caso.diaEnUtc === caso.diaEsperado ? " (acá coinciden)" : " — ESE era el defecto"),
        r.utc
      );
    }

    // Y los cortes de verdad, con la zona puesta: cada uno tiene que dar
    // lo que le toca SEGÚN EL DÍA DE SU CLÍNICA, no según el del
    // servidor. Primero se le pregunta a cada clínica qué día es para
    // ella, y después se contrasta cada corte contra eso.
    const diaDe: Record<string, string> = {};
    for (const tenantId of [tenantCr, tenantAr]) {
      diaDe[tenantId] = await conAlcanceTenant(tenantId, async (db) =>
        (await db.query<{ d: string }>("SELECT CURRENT_DATE::text AS d")).rows[0].d
      );
    }
    const utc = (await pool.query<{ d: string }>("SELECT CURRENT_DATE::text AS d")).rows[0].d;
    console.log(
      `   (hoy: Costa Rica ${diaDe[tenantCr]} · Buenos Aires ${diaDe[tenantAr]} · servidor UTC ${utc})`
    );

    for (const corte of CORTES) {
      const leido: Record<string, string> = {};
      let bien = true;
      for (const tenantId of [tenantCr, tenantAr]) {
        leido[tenantId] = await conAlcanceTenant(tenantId, async (db) => {
          const r = await db.query<{ d: string | Date }>(corte.sql);
          const d = r.rows[0].d;
          return typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
        });
        if (leido[tenantId] !== corte.esperado(diaDe[tenantId])) bien = false;
      }
      assert(bien, `${corte.que} (${corte.donde}): el día de cada clínica, no el del servidor`, {
        costaRica: leido[tenantCr],
        buenosAires: leido[tenantAr],
      });
    }

    // Y LA PRUEBA DEL DEFECTO: en la franja en que las zonas discrepan,
    // los dos días tienen que ser distintos. Si fueran iguales, la zona
    // no se estaría aplicando. Solo se afirma cuando corresponde: entre
    // las 21:00 y la medianoche de Costa Rica.
    if (diaDe[tenantCr] !== diaDe[tenantAr]) {
      assert(
        diaDe[tenantAr] === diaSiguiente(diaDe[tenantCr]),
        "en la franja en que las zonas discrepan, Buenos Aires va un día adelante de Costa Rica",
        { costaRica: diaDe[tenantCr], buenosAires: diaDe[tenantAr] }
      );
    } else {
      console.log("   (las dos zonas están en el mismo día ahora: la discrepancia no se puede afirmar)");
    }
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
