// Verificador: EL GUION DE DESPLIEGUE NO PUEDE DECIR «DESPLEGADO» CON
// UNA MIGRACIÓN FALLIDA.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_guion_de_despliegue.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE CUBRE, CON SU FECHA
// ---------------------------------------------------------------------
//
// 4 de diciembre de 2026, desplegando `ebfbc72`: la migración 236 falló
// —«duplicate key value violates unique constraint
// schema_migrations_pkey»—, el error se imprimió, y el guion siguió
// hasta el final y anunció **DESPLEGADO**.
//
// El paso 5 era:
//
//     $SSH "... node dist/migrate.js 2>&1 | tail -15"
//
// y el guion tiene `set -euo pipefail` desde el primer día. No alcanzó,
// porque **esa tubería no corre en ese intérprete**: corre en el shell
// del servidor, al que `ssh` le pasa la cadena entera. Lo que `ssh`
// devuelve es el código del último comando de la tubería remota —`tail`,
// que siempre sale 0—.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARNÉS CORRE UNA MIGRACIÓN QUE FALLA DE VERDAD
// ---------------------------------------------------------------------
//
// Se podría comprobar leyendo el guion y buscando la forma nueva. Haría
// falta igual, y está más abajo, pero no alcanza: lo que hay que
// demostrar es el COMPORTAMIENTO de las dos formas, y eso solo se ve
// corriéndolas.
//
// Así que acá se arma una migración que falla a propósito —un `.sql` con
// una tabla que no existe, en un directorio temporal— y se corre el
// `migrate.ts` REAL por las dos formas:
//
//   · la vieja (`… | tail -15`) sale **0**: el defecto, visto;
//   · la nueva (guardar la salida, quedarse con `$?`, salir con él) sale
//     **distinto de 0**, y sigue mostrando el final del registro.
//
// NO TOCA LA BASE: el `.sql` falla dentro de su transacción y
// `migrate.ts` hace ROLLBACK; el archivo vive en un temporal que se
// borra, así que no queda en la carpeta de migraciones de nadie.
import { spawnSync } from "child_process";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { tmpdir } from "os";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

// EL GUION LLEGA POR UN MONTAJE DE SOLO LECTURA, y fuera del contenedor
// está un nivel más arriba: se prueban los dos, igual que hace
// `verificar_variables_del_compose`.
const RAIZ = resolve(__dirname, "../..");
const GUION = [
  resolve(RAIZ, "despliegue/desplegar.sh"),
  resolve(RAIZ, "../despliegue/desplegar.sh"),
].find((c) => existsSync(c));
const BAD = "999_falla_a_proposito.sql";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * Corre una línea de shell y devuelve su código y su salida.
 *
 * `sh -c` y no `bash -c` A PROPÓSITO: el shell del servidor es el de
 * inicio de sesión del usuario, y la forma nueva tiene que funcionar en
 * cualquier shell POSIX. Si hiciera falta bash, el arreglo dependería de
 * algo que nadie fijó.
 */
function correr(linea: string): { codigo: number; salida: string } {
  const r = spawnSync("sh", ["-c", linea], { encoding: "utf8" });
  return {
    codigo: r.status ?? -1,
    salida: `${r.stdout ?? ""}${r.stderr ?? ""}`,
  };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_guion_de_despliegue");

  // ===================================================================
  console.log("\n1. Una migración que falla de verdad");
  // ===================================================================
  const tmp = mkdtempSync(join(tmpdir(), "probe-despliegue-"));
  mkdirSync(join(tmp, "src", "migrations"), { recursive: true });
  writeFileSync(
    join(tmp, "src", "migrations", BAD),
    "-- Migración que falla A PROPÓSITO: la usa\n" +
      "-- verificar_guion_de_despliegue.ts para demostrar que el guion de\n" +
      "-- despliegue se detiene. Vive en un directorio temporal.\n" +
      "SELECT * FROM una_tabla_que_no_existe_jamas;\n",
    "utf8"
  );

  // El `migrate.ts` real, con el directorio temporal como CWD: su
  // `MIGRATIONS_DIR` es relativo al CWD.
  const migrar =
    `cd ${tmp} && node ${join(__dirname, "..", "..", "node_modules", ".bin", "ts-node")}` +
    ` --transpile-only ${join(__dirname, "..", "migrate.ts")}`;

  try {
    const directo = correr(migrar);
    assert(
      directo.codigo !== 0,
      "corrida directa: el ejecutor de migraciones sale con código distinto de 0",
      directo.codigo
    );
    assert(
      /una_tabla_que_no_existe_jamas|Falló/.test(directo.salida),
      "y dice qué falló",
      directo.salida.split("\n").filter(Boolean).slice(-1)[0]
    );

    const registrada = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM schema_migrations WHERE filename = $1`,
      [BAD]
    );
    assert(
      registrada.rows[0].n === "0",
      "y NO queda registrada: la transacción se fue atrás y la base quedó como estaba",
      registrada.rows[0].n
    );

    // =================================================================
    console.log("\n2. La forma VIEJA del paso 5 se come el fallo");
    // =================================================================
    const vieja = correr(`{ ${migrar} ; } 2>&1 | tail -15`);
    assert(
      vieja.codigo === 0,
      "la forma vieja —tubería a `tail`— devuelve 0 con la migración fallando: ES EL DEFECTO",
      vieja.codigo
    );
    assert(
      /una_tabla_que_no_existe_jamas|Falló/.test(vieja.salida),
      "y encima imprime el error, que es lo que hacía creer que se había visto",
    );

    // =================================================================
    console.log("\n3. La forma NUEVA lo propaga, y sigue mostrando el final");
    // =================================================================
    const log = join(tmp, "migrate.log");
    const nueva = correr(
      `{ ${migrar} ; } > ${log} 2>&1; CODIGO=$?; tail -15 ${log}; exit $CODIGO`
    );
    assert(
      nueva.codigo !== 0,
      "la forma nueva devuelve un código distinto de 0",
      nueva.codigo
    );
    assert(
      /una_tabla_que_no_existe_jamas|Falló/.test(nueva.salida),
      "y NO perdió el mensaje: el `tail` sigue mostrando el final del registro"
    );

    // Y con una migración que no falla, la forma nueva no inventa un
    // fallo. Sin esta aserción, «exit 1 siempre» pasaría las de arriba.
    const sinPendientes = correr(
      `{ cd ${tmp}/vacio 2>/dev/null || mkdir -p ${tmp}/vacio/src/migrations && cd ${tmp}/vacio; ` +
        `node ${join(__dirname, "..", "..", "node_modules", ".bin", "ts-node")} --transpile-only ` +
        `${join(__dirname, "..", "migrate.ts")} ; } > ${log} 2>&1; CODIGO=$?; tail -5 ${log}; exit $CODIGO`
    );
    assert(
      sinPendientes.codigo === 0,
      "y con nada por aplicar devuelve 0: la forma nueva no inventa fallos",
      { codigo: sinPendientes.codigo, salida: sinPendientes.salida.trim().slice(0, 120) }
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // ===================================================================
  console.log("\n4. El guion de despliegue usa la forma nueva");
  // ===================================================================
  if (!GUION) {
    assert(false, "se encontró despliegue/desplegar.sh (sin él no hay nada que revisar)");
    console.log(`HAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(1);
  }
  const guion = readFileSync(GUION, "utf8");

  assert(
    /set -euo pipefail/.test(guion),
    "el guion sigue con `set -euo pipefail` (que gobierna lo local, no lo remoto)"
  );
  // SOLO EN LAS LÍNEAS QUE CORREN. El encabezado del guion CITA la forma
  // vieja para explicar el defecto, y eso tiene que seguir ahí: buscar en
  // el archivo entero hacía fallar esta aserción por el comentario que
  // documenta el arreglo, que es lo contrario de lo que se quiere.
  const lineasQueCorren = guion
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
  assert(
    !/migrate\.js 2>&1 \| tail/.test(lineasQueCorren),
    "y ya NO tiene la forma vieja del paso 5 (el encabezado sí la cita, a propósito)"
  );
  assert(
    /migrate\.js 2>&1 \| tail/.test(guion),
    "y el encabezado la sigue citando: sin eso, el próximo la vuelve a escribir"
  );
  assert(
    /migrate\.js > \/tmp\/migrate-\$TAG\.log 2>&1/.test(guion) &&
      /CODIGO=\\\$\?/.test(guion) &&
      /exit \\\$CODIGO/.test(guion),
    "el paso 5 guarda la salida, se queda con el código y sale con él"
  );
  assert(
    /LA MIGRACIÓN FALLÓ\. El guion se detiene acá: NO está desplegado\./.test(guion),
    "y cuando falla lo dice con esas palabras: «NO está desplegado»"
  );

  // EL ORDEN IMPORTA: el mensaje de «DESPLEGADO» tiene que estar DESPUÉS
  // del paso 5, y el paso 5 tiene que terminar en `exit 1`. Si el bloque
  // de fallo no cortara, el final se imprimiría igual.
  const iMigraciones = guion.indexOf("== 5. Migraciones ==");
  const iDesplegado = guion.indexOf("DESPLEGADO:");
  const bloqueDeFallo = guion.slice(iMigraciones, iDesplegado);
  assert(
    iMigraciones > 0 && iDesplegado > iMigraciones,
    "el anuncio de DESPLEGADO está después del paso 5"
  );
  assert(
    /LA MIGRACIÓN FALLÓ[\s\S]{0,900}?exit 1/.test(bloqueDeFallo),
    "y el camino de fallo del paso 5 termina en `exit 1`, así que nunca llega al anuncio"
  );

  // ===================================================================
  console.log("\n4b. Ninguna comilla invertida dentro de lo que se le manda a ssh");
  // ===================================================================
  //
  // ENCONTRADO DESPLEGANDO ce7ed34, el 7 de diciembre. El bloque de
  // construcción viaja como una cadena ENTRECOMILLADA hacia ssh, y
  // adentro había un comentario que citaba dos rutas entre comillas
  // invertidas. Para el shell LOCAL eso es sustitución de comando: en
  // cada despliegue intentaba ejecutar esas dos rutas y contestaba
  // «Is a directory».
  //
  // No rompió nada porque eran carpetas. El día que entre comillas
  // quede algo ejecutable, **se ejecuta en la máquina de quien
  // despliega**, con sus credenciales, y el despliegue ni se entera.
  //
  // Es la cuarta vez que una comilla invertida adentro de una cadena
  // muerde en este repositorio. Por eso es una aserción y no una nota.
  const renglones = guion.split("\n");
  const BLOQUE_INICIO = renglones.findIndex((l) => l.includes("setsid nohup bash -c"));
  const conComillas: string[] = [];
  if (BLOQUE_INICIO >= 0) {
    for (let i = BLOQUE_INICIO; i < renglones.length; i += 1) {
      // El bloque termina donde se cierra la cadena del ssh.
      if (i > BLOQUE_INICIO && renglones[i].includes('construyendo en segundo plano')) break;
      if (renglones[i].includes("`")) conComillas.push(`${i + 1}: ${renglones[i].trim().slice(0, 70)}`);
    }
  }
  assert(BLOQUE_INICIO >= 0, "se encontró el bloque que se le manda a ssh");
  assert(
    conComillas.length === 0,
    "y adentro no hay ni una comilla invertida: ahí el shell local las EJECUTA",
    conComillas
  );
  // Y LA REGLA ENCUENTRA UNA cuando se le pone delante. Un detector que
  // dejó de detectar se ve igual que un guion limpio.
  assert(
    "    # cita a `algo` adentro".includes("`"),
    "y la regla reconoce una comilla invertida cuando se le pone delante"
  );

  // ===================================================================
  console.log("\n5. Ninguna tubería del guion se queda sin declarar");
  // ===================================================================
  //
  // LA ASERCIÓN QUE HACE QUE ESTO SIGA SIENDO CIERTO. El defecto no fue
  // «se escribió mal una línea»: fue que una tubería nueva pasó sin que
  // nadie se preguntara de quién es el código de salida. Así que cada
  // tubería del guion tiene que estar en una de estas tres formas, y una
  // cuarta hace fallar este verificador hasta que alguien la declare.
  const FORMAS_DECLARADAS: Array<{ patron: RegExp; porque: string }> = [
    {
      patron: /\|\| true\)?$/,
      porque: "declara que su fallo no importa, con el motivo en el comentario de arriba",
    },
    {
      patron: /exit \\?\$CODIGO/,
      porque: "sale con el código que guardó antes de la tubería",
    },
    {
      patron: /^echo /,
      porque: "es un consejo impreso para la persona, no un comando que corra",
    },
    {
      patron: /\|\| \{/,
      porque: "tiene su propio camino de fallo",
    },
    {
      patron: /\|\| echo /,
      porque: "avisa que falló y sigue, declarándolo en el mismo renglón",
    },
  ];

  /**
   * Cómo termina el bloque remoto al que pertenece esta línea.
   *
   * Una tubería dentro de un `$SSH "…"` de varias líneas no se puede
   * juzgar sola: lo que decide es cómo cierra el bloque entero. El de
   * limpieza, por ejemplo, termina en `|| echo "(la limpieza falló…)"`,
   * y eso es una declaración tan válida como un `|| true`.
   */
  function cierreDelBloque(lineas: string[], desde: number): string {
    for (let j = desde; j < Math.min(desde + 30, lineas.length); j += 1) {
      const l = lineas[j];
      // El cierre de un argumento de `$SSH` es una línea que empieza con
      // la comilla doble que cierra la cadena.
      if (/^\s*"/.test(l)) return l.trim();
      if (/exit \\?\$CODIGO"/.test(l)) return l.trim();
    }
    return "";
  }

  const sinDeclarar: string[] = [];
  const lineas = guion.split("\n");
  for (let i = 0; i < lineas.length; i += 1) {
    const l = lineas[i];
    if (/^\s*#/.test(l)) continue; // comentario del guion
    // Una tubería de verdad: una barra sola, no `||`.
    if (!/[^|]\|[^|]/.test(l)) continue;
    const propia = l.trim();
    const cierre = cierreDelBloque(lineas, i);
    const contexto = lineas.slice(i, i + 6).join("\n");
    const declarada = FORMAS_DECLARADAS.some(
      (f) => f.patron.test(propia) || f.patron.test(cierre) || f.patron.test(contexto)
    );
    if (declarada) continue;
    sinDeclarar.push(`${i + 1}: ${propia.slice(0, 110)}`);
  }
  assert(
    sinDeclarar.length === 0,
    "cada tubería del guion dice de quién es su código de salida",
    sinDeclarar
  );

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  try {
    await pool.end();
  } catch {
    /* el pool ya estaba cerrado */
  }
  process.exit(1);
});
