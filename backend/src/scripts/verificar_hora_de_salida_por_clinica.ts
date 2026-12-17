// A QUÉ HORA SALEN LOS AVISOS, POR CLÍNICA — punto 8 del 16/12 (el 4e).
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_hora_de_salida_por_clinica.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE PODER VER FALLAR
// ---------------------------------------------------------------------
//
//   1. **La hora sale de la política, no del código.** Era
//      `HORA_DE_SALIDA = 10` y era la misma para todas; cambiarla pedía un
//      despliegue.
//   2. **Dos clínicas con horas distintas no actúan en el mismo momento.**
//      Es el punto entero: si `clinicasEnSuHora` devolviera siempre las
//      dos, la política sería decorativa.
//   3. **La pantalla y el trabajo dicen lo mismo.** «Lo que se enviaría»
//      promete una hora de salida; si leyera la constante mientras el
//      trabajo lee la política, la pantalla mentiría —que es el defecto
//      que este archivo existe para impedir—.
//   4. **La zona horaria de la clínica manda**, no la del servidor: una
//      clínica en otra zona manda a SU hora.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  CUANDO_SALEN_LOS_AVISOS,
  HORA_DE_SALIDA_DE_FABRICA,
  POLITICA_HORA_DE_SALIDA,
  clinicasEnSuHora,
  horaDeSalidaDe,
} from "../jobs/notificaciones.job";
import { vistaPreviaDelEnvio } from "../recordatorios/vistaPrevia";

const PREFIJO = "probe-hora";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function crearClinica(sufijo: string, zona: string): Promise<string> {
  return (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR',$3) RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`, zona]
    )
  ).rows[0].id;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_hora_de_salida_por_clinica");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const laDeLasDiez = await crearClinica("diez", "America/Costa_Rica");
  const laDeLasSiete = await crearClinica("siete", "America/Costa_Rica");

  try {
    // =================================================================
    console.log("\n1. EL CRON PASÓ A SER CADA HORA");
    // =================================================================
    //
    // No es un detalle: un solo cron no puede dispararse a horas
    // distintas para clínicas distintas, así que si siguiera siendo
    // «0 10 * * 1-5» la política no podría funcionar nunca.
    assert(
      CUANDO_SALEN_LOS_AVISOS.startsWith("0 * * * "),
      "el trabajo corre cada hora: es lo que permite que cada clínica tenga la suya",
      CUANDO_SALEN_LOS_AVISOS
    );

    // =================================================================
    console.log("\n2. SIN TOCAR NADA, LA HORA ES LA DE FÁBRICA");
    // =================================================================
    assert(
      (await horaDeSalidaDe(laDeLasDiez)) === HORA_DE_SALIDA_DE_FABRICA,
      "una clínica que no cambió nada manda a la hora de fábrica",
      await horaDeSalidaDe(laDeLasDiez)
    );

    // =================================================================
    console.log("\n3. CADA CLÍNICA CON SU HORA");
    // =================================================================
    //
    // Se les pone a las dos una hora distinta de la actual y una la hora
    // actual, para poder comprobar que `clinicasEnSuHora` separa.
    const horaLocal = Number(
      (
        await pool.query<{ h: string }>(
          `SELECT extract(hour FROM (now() AT TIME ZONE 'America/Costa_Rica'))::text AS h`
        )
      ).rows[0].h
    );
    const otraHora = (horaLocal + 5) % 24;

    // DOS SENTENCIAS, no un CTE: el DELETE y el INSERT de un mismo CTE
    // ven la misma foto de la tabla, así que el INSERT chocaría con la
    // fila que el DELETE todavía no borró --lo delató
    // `idx_tenant_politicas_general`, el índice único parcial sobre
    // (tenant_id, clave) con rol IS NULL--.
    const poner = async (tenantId: string, hora: number) => {
      await pool.query(
        `DELETE FROM tenant_politicas WHERE tenant_id = $1 AND clave = $2 AND rol IS NULL`,
        [tenantId, POLITICA_HORA_DE_SALIDA]
      );
      await pool.query(
        `INSERT INTO tenant_politicas (tenant_id, clave, valor) VALUES ($1,$2,$3)`,
        [tenantId, POLITICA_HORA_DE_SALIDA, String(hora)]
      );
    };

    await poner(laDeLasDiez, horaLocal);
    await poner(laDeLasSiete, otraHora);

    assert(
      (await horaDeSalidaDe(laDeLasDiez)) === horaLocal,
      "la hora guardada es la que devuelve la función, no la de fábrica",
      { esperada: horaLocal, obtenida: await horaDeSalidaDe(laDeLasDiez) }
    );

    const enSuHora = await clinicasEnSuHora();
    // LA ASERCIÓN QUE IMPORTA: una sí y la otra no, en el mismo momento.
    assert(
      enSuHora.includes(laDeLasDiez) && !enSuHora.includes(laDeLasSiete),
      "a esta hora actúa la clínica que la puso y NO la que puso otra: eso es «por clínica»",
      {
        horaLocal,
        otraHora,
        laDeLasDiez: enSuHora.includes(laDeLasDiez),
        laDeLasSiete: enSuHora.includes(laDeLasSiete),
      }
    );

    // =================================================================
    console.log("\n4. LA ZONA DE LA CLÍNICA MANDA, NO LA DEL SERVIDOR");
    // =================================================================
    //
    // Misma hora configurada, zona distinta: no pueden actuar las dos en
    // el mismo momento salvo que la diferencia de zonas sea cero.
    const enTokio = await crearClinica("tokio", "Asia/Tokyo");
    await poner(enTokio, horaLocal);
    const horaEnTokio = Number(
      (
        await pool.query<{ h: string }>(
          `SELECT extract(hour FROM (now() AT TIME ZONE 'Asia/Tokyo'))::text AS h`
        )
      ).rows[0].h
    );
    const deNuevo = await clinicasEnSuHora();
    assert(
      deNuevo.includes(enTokio) === (horaEnTokio === horaLocal),
      "la de Tokio actúa cuando en TOKIO es su hora, no cuando lo es acá",
      { horaLocal, horaEnTokio, actua: deNuevo.includes(enTokio) }
    );

    // =================================================================
    console.log("\n5. LA PANTALLA DICE LA MISMA HORA QUE EL TRABAJO");
    // =================================================================
    //
    // Es la aserción de «una sola fuente»: con la constante en la
    // pantalla y la política en el trabajo, «Lo que se enviaría»
    // prometería las 10:00 mientras el correo sale a otra hora, y nadie
    // lo notaría hasta que un cliente preguntara.
    await poner(laDeLasSiete, 7);
    const vista = await conAlcanceTenant(laDeLasSiete, (db) =>
      vistaPreviaDelEnvio(db, laDeLasSiete)
    );
    assert(
      vista.tanda.horaDeSalida === 7,
      "«Lo que se enviaría» muestra la hora de ESA clínica, no la del código",
      vista.tanda.horaDeSalida
    );
    assert(
      vista.tanda.horaDeSalida === (await horaDeSalidaDe(laDeLasSiete)),
      "y es exactamente la que el trabajo va a usar: la misma función para los dos",
      {
        pantalla: vista.tanda.horaDeSalida,
        trabajo: await horaDeSalidaDe(laDeLasSiete),
      }
    );
  } catch (e) {
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
