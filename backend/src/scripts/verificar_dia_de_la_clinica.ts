/**
 * «HOY» ES EL DÍA DE LA CLÍNICA, NO EL DEL SERVIDOR — D-010.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_dia_de_la_clinica.ts
 *
 * SIN --transpile-only. Entra al conjunto de antes del despliegue.
 *
 * ---------------------------------------------------------------------
 * QUÉ PASABA
 * ---------------------------------------------------------------------
 *
 * `new Date().toISOString().slice(0, 10)` da el día en UTC. El
 * contenedor corre en UTC, así que en Costa Rica —seis horas atrás—
 * entre las 18:00 y la medianoche «hoy» era MAÑANA. Estaba en 25
 * lugares del backend y 19 del frontend, y lo que rompía no era
 * evidente:
 *
 *   · una iniciativa medida hoy no entraba en el resumen de la mañana
 *     —así apareció, a las 19:50 del 2026-11-30, en el verificador del
 *     16b, sin que nadie hubiera tocado su código—;
 *   · el «mes en curso» del asesor pasaba a ser el siguiente el último
 *     día del mes a partir de las 18:00;
 *   · la proyección de flujo arrancaba una semana tarde si se miraba un
 *     domingo a la noche;
 *   · un beneficio de referido vencía un día antes de lo escrito.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA ESTO, Y POR QUÉ ASÍ
 * ---------------------------------------------------------------------
 *
 * 1. LAS DOS HORAS QUE EL PEDIDO NOMBRA: las 19:00 y las 23:59 de Costa
 *    Rica. En UTC las dos caen en el día SIGUIENTE, así que una función
 *    que mire UTC devolvería dos días distintos del real. No se cambia
 *    el reloj del proceso —eso afecta a todo lo demás y no se puede
 *    hacer en paralelo—: se construyen los dos instantes y se pregunta
 *    qué día es en la clínica.
 *
 * 2. QUE LA ZONA ES DE LA CLÍNICA, no una constante: la misma función
 *    con una clínica en Madrid da otro día, y eso también se afirma.
 *
 * 3. QUE EL PATRÓN NO VOLVIÓ. En el frontend lo cuida ESLint
 *    (`no-restricted-syntax`); el backend no tiene ESLint, así que lo
 *    cuida esto. Es la misma idea que el verificador de tarjetas: la
 *    forma incorrecta es más corta de escribir que la correcta, y sin
 *    algo que la frene vuelve sola.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { fechaEnZona, fechaHoyEnZona, hoyEnLaClinica, instanteDeHoraLocal } from "../fecha";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const CR = "America/Costa_Rica";
const PREFIJO = "probe-dia";

/** Todos los .ts del backend, menos los scripts y `fecha.ts`. */
function fuentes(dir: string, salida: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e === "scripts" || e === "node_modules" || e === "migrations") continue;
      fuentes(p, salida);
    } else if (e.endsWith(".ts") && e !== "fecha.ts") {
      salida.push(p);
    }
  }
  return salida;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_dia_de_la_clinica");

  // =================================================================
  console.log("\n=== 1. Las 19:00 y las 23:59 de Costa Rica son HOY ===");
  const hoyCR = fechaHoyEnZona(CR);
  const siete = instanteDeHoraLocal(CR, "19:00");
  const casiMedianoche = instanteDeHoraLocal(CR, "23:59");

  assert(
    fechaEnZona(siete, CR) === hoyCR,
    "a las 19:00 de la clínica, «hoy» sigue siendo hoy",
    { instante: siete.toISOString(), enLaClinica: fechaEnZona(siete, CR), hoy: hoyCR }
  );
  assert(
    fechaEnZona(casiMedianoche, CR) === hoyCR,
    "a las 23:59 también: un minuto antes de medianoche el día no cambió",
    {
      instante: casiMedianoche.toISOString(),
      enLaClinica: fechaEnZona(casiMedianoche, CR),
      hoy: hoyCR,
    }
  );

  // LA PRUEBA NO PRUEBA NADA SI LAS DOS HORAS NO CAEN EN OTRO DÍA EN
  // UTC: con el servidor en Costa Rica, las dos darían hoy igual y la
  // aserción de arriba pasaría por el motivo equivocado.
  assert(
    siete.toISOString().slice(0, 10) !== hoyCR &&
      casiMedianoche.toISOString().slice(0, 10) !== hoyCR,
    "Y EN UTC LAS DOS CAEN EN OTRO DÍA: es lo que hace que la prueba pruebe algo",
    {
      enUtc: [siete.toISOString().slice(0, 10), casiMedianoche.toISOString().slice(0, 10)],
      enLaClinica: hoyCR,
    }
  );

  // =================================================================
  console.log("\n=== 2. La zona es de la clínica, no una constante ===");
  const enMadrid = fechaEnZona(casiMedianoche, "Europe/Madrid");
  assert(
    enMadrid !== hoyCR,
    "a las 23:59 de Costa Rica, en Madrid ya es otro día: la zona de cada clínica decide",
    { costaRica: hoyCR, madrid: enMadrid }
  );

  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  const enCr = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-cr`, `${PREFIJO}-cr@probe.test`]
    )
  ).rows[0].id;
  const enEspana = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','Europe/Madrid') RETURNING id`,
      [`${PREFIJO}-es`, `${PREFIJO}-es@probe.test`]
    )
  ).rows[0].id;

  try {
    const diaCr = await hoyEnLaClinica(pool, enCr);
    const diaEs = await hoyEnLaClinica(pool, enEspana);
    assert(
      diaCr === fechaHoyEnZona(CR),
      "`hoyEnLaClinica` lee la zona de la clínica de la base y devuelve su día",
      { base: diaCr, esperado: fechaHoyEnZona(CR) }
    );
    assert(
      diaEs === fechaHoyEnZona("Europe/Madrid"),
      "y para una clínica en Madrid devuelve el de Madrid, que puede ser otro",
      { cr: diaCr, madrid: diaEs }
    );

    // =================================================================
    console.log("\n=== 3. El patrón no volvió al backend ===");
    // LA ÚNICA EXCEPCIÓN, con su motivo escrito —el mismo criterio que
    // el verificador de tarjetas—: el pie de una exportación SIN zona
    // conocida dice la hora UTC y lo aclara en el documento. Es mejor
    // un papel que diga en qué reloj está que uno que invente una zona.
    const EXCEPCIONES = new Map([
      [
        "src/marca/marcaClinica.ts",
        "el pie de exportación sin zona: imprime «UTC» y lo dice en el documento",
      ],
    ]);

    const archivos = fuentes("src");
    const culpables: string[] = [];
    for (const f of archivos) {
      const texto = readFileSync(f, "utf8");
      // `new Date()` SIN ARGUMENTOS seguido de `toISOString().slice`.
      // Un `new Date(unaFecha).toISOString().slice(0, 10)` es otra cosa
      // —dar formato a una fecha ya calculada— y es correcto.
      if (EXCEPCIONES.has(f.split("\\").join("/"))) continue;
      const re = /new Date\(\)\s*\.toISOString\(\)\s*\.slice\(\s*0\s*,\s*(10|16|7)\s*\)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(texto)) !== null) {
        const linea = texto.slice(0, m.index).split("\n").length;
        culpables.push(`${f}:${linea}`);
      }
    }
    assert(
      culpables.length === 0,
      "ningún archivo del backend calcula «hoy» en UTC: se usa `hoyEnLaClinica(db, tenantId)` " +
        "o `fechaHoyEnZona(req.auth!.zonaHoraria)`",
      culpables.slice(0, 10)
    );
    console.log(`  (${archivos.length} archivos revisados)`);

    // =================================================================
    console.log("\n=== 4. Y LOS VERIFICADORES TAMPOCO ===");
    // =================================================================
    //
    // ESTA SECCION LA PAGO UN DIA ENTERO. El mismo defecto aparecio tres
    // veces el 6 y el 7 de diciembre, y las tres en un VERIFICADOR, no
    // en el producto:
    //
    //   * `comparte-y-gana` e `instagram-follow` creaban el reto con la
    //     fecha UTC y el producto lo buscaba con la de la clinica (D-015,
    //     dos dias buscando una causa que no estaba en el producto);
    //   * `whatsapp-asistido` pedia las metricas del dia de UTC mientras
    //     `metricasDeEnvios` contaba con el de la clinica, y a las 18:50
    //     de Costa Rica daban todas cero.
    //
    // La seccion 3 no los veia porque `fuentes()` salta `src/scripts` a
    // proposito. Un verificador que miente cuesta mas caro que el defecto
    // que buscaba: manda a revisar producto sano.
    //
    // ---------------------------------------------------------------
    // YA NO HAY LISTA DE EXCEPCIONES: D-018 CERRADO
    // ---------------------------------------------------------------
    //
    // Habia un trinquete con diecisiete nombres. Los diecisiete se
    // revisaron uno por uno el 7 de diciembre: dieciseis preguntaban por
    // un dia para COMPARAR contra datos que el producto fecha en la zona
    // de la clinica, y pasaron a `hoyEnLaClinica(pool, tenantId)`. El que
    // queda —`verificar_revision_2026_11_27`— usa el dia de UTC **a
    // proposito**, porque su trabajo es demostrar que el producto NO lo
    // usa, y lo declara en su propia linea.
    //
    // La excepcion es LOCAL y no central: se escribe
    // `// dia-utc-a-proposito: <motivo>` en la linea o en la de arriba.
    // Una lista en este archivo envejece sin que nadie la mire; un
    // comentario al lado del codigo lo lee el que lo esta cambiando.
    //
    // ---------------------------------------------------------------
    // SE MIRA EL CODIGO, NO LA PROSA
    // ---------------------------------------------------------------
    //
    // Los comentarios se quitan antes de buscar. Sin eso, los dos
    // archivos que YA se arreglaron seguian saliendo marcados —porque
    // explican en un comentario cual era la forma mala— y la unica
    // manera de ponerlos en verde habria sido **dejar de explicarla**.
    // Un detector que castiga la documentacion termina borrandola.
    //
    // Por lo mismo este archivo ya no se excluye a si mismo: nombra el
    // patron en su documentacion, y ahora eso no cuenta.
    const PATRON = /new Date\(\)\s*\.toISOString\(\)\s*\.slice\(\s*0\s*,\s*(10|16|7)\s*\)/g;
    const MARCA_A_PROPOSITO = "dia-utc-a-proposito";

    /** El mismo texto con los comentarios en blanco, sin mover ni una linea. */
    function sinComentarios(texto: string): string {
      return texto
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        // El `[^:]` deja afuera el `//` de «http://»: sin el, una linea
        // con una direccion se borraba entera desde ahi, y el codigo que
        // viniera despues dejaba de mirarse.
        // La linea se acorta pero NO desaparece: la clase sin salto no
        // cruza lineas, asi que la cuenta de lineas —y los numeros que
        // este verificador informa— sigue siendo la del archivo real.
        .replace(/(^|[^:])\/\/[^\n]*/g, (_todo, antes: string) => antes);
    }

    const deScripts: string[] = [];
    for (const e of readdirSync("src/scripts")) {
      if (!e.endsWith(".ts")) continue;
      const f = `src/scripts/${e}`;
      const original = readFileSync(f, "utf8");
      const lineas = original.split("\n");
      const codigo = sinComentarios(original);
      let m: RegExpExecArray | null;
      PATRON.lastIndex = 0;
      while ((m = PATRON.exec(codigo)) !== null) {
        const nro = codigo.slice(0, m.index).split("\n").length;
        // La marca vale en su linea o en la de arriba: a veces el motivo
        // no entra al final de la linea de codigo.
        const cerca = `${lineas[nro - 2] ?? ""}\n${lineas[nro - 1] ?? ""}`;
        if (cerca.includes(MARCA_A_PROPOSITO)) continue;
        deScripts.push(`${f}:${nro}`);
      }
    }
    assert(
      deScripts.length === 0,
      "ningun verificador calcula «hoy» en UTC: se le pregunta a la base por el dia de la " +
        `clinica, o se declara con «${MARCA_A_PROPOSITO}» por que no (D-018 cerrado)`,
      deScripts.slice(0, 10)
    );

    // Y LA REGLA ENCUENTRA UNO. Sin esto, un detector que dejo de
    // detectar —un `readdirSync` que mira la carpeta equivocada, un
    // patron que una refactorizacion dejo sin coincidencias— se ve
    // exactamente igual que un repositorio limpio.
    const falso = [
      "const x = new Date()",
      "  .toISOString()",
      "  .slice(0, 10);",
    ].join("\n");
    let encontradas = 0;
    PATRON.lastIndex = 0;
    while (PATRON.exec(sinComentarios(falso)) !== null) encontradas += 1;
    assert(encontradas === 1, "y la regla lo encuentra cuando se le pone uno delante", encontradas);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
