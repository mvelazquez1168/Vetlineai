import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { correrFidelizacionDe } from "../jobs/fidelizacion.job";
import { politicaNumero } from "../clinica/politicas";
import { correosApagados, enviosRealesHabilitados } from "../entorno";
import { POLITICA_DUENOS_POR_DIA } from "../recordatorios/resumenPreventivos";
import { topeSemanal } from "../recordatorios/topeDeFrecuencia";

// ---------------------------------------------------------------------
// LA SIMULACIÓN DE LOS PROGRAMAS DE FIDELIZACIÓN — para el lunes 14
// ---------------------------------------------------------------------
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/simulacionFidelizacion.js --tenant <uuid>
//
// «Simulación de bienvenida, aniversario y recuperación con tandas. No
// enciendas nada; preparala.»
//
// ---------------------------------------------------------------------
// CORRE EL JOB DE VERDAD Y DESPUÉS LO DESHACE
// ---------------------------------------------------------------------
//
// No reimplementa quién entra en cada programa. Abre una transacción,
// llama a `correrFidelizacionDe` —el mismo job que va a correr el lunes,
// con sus criterios, su antirrepetido y su tope— y al terminar hace
// ROLLBACK. Los números son exactos porque son los del job; no queda ni
// una fila.
//
// UNA SIMULACIÓN QUE CALCULA POR SU CUENTA no sirve para decidir si se
// enciende: diría una cosa y el lunes pasaría otra. Es el mismo motivo
// por el que la vista previa del envío llama a la cola de verdad.
//
// ---------------------------------------------------------------------
// LA GUARDA QUE NO SE NEGOCIA
// ---------------------------------------------------------------------
//
// El job manda correos. Hoy no sale ninguno porque la clínica está con
// `CORREOS_APAGADOS=1` —el arranque de Medicavet—, y el ROLLBACK borra
// el registro. Pero si alguien corre esto el día que los correos estén
// encendidos, **los mensajes salen igual**: el rollback deshace filas, no
// deshace un correo entregado.
//
// Así que con los correos encendidos esto NO CORRE, y lo dice. Es la
// diferencia entre una simulación y un envío.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

function tandas(cuantos: number, porDia: number): string {
  if (cuantos === 0) return "ninguna";
  if (porDia <= 0) return `${cuantos} el primer día (sin tope por día)`;
  const dias = Math.ceil(cuantos / porDia);
  return dias === 1
    ? `1 día (${cuantos} de ${porDia})`
    : `${dias} días de ${porDia} (el último, ${cuantos - porDia * (dias - 1)})`;
}

async function main(): Promise<void> {
  // LA PREGUNTA NO ES «¿ESTÁN APAGADOS?» SINO «¿PUEDE SALIR ALGO?».
  //
  // Son dos puertas distintas y las dos sirven: en el ambiente local no
  // hay `CORREOS_APAGADOS` —lo que frena todo es que falta
  // `ENVIOS_REALES=1`— y en producción es al revés. La primera versión
  // de esto solo miraba la segunda y se negaba a correr en local, donde
  // justamente no hay ningún riesgo.
  const puedeSalirAlgo = enviosRealesHabilitados() && !correosApagados();
  if (puedeSalirAlgo) {
    console.error(
      "NO SE CORRE CON LOS CORREOS ENCENDIDOS.\n" +
        "Esta simulación llama al job de verdad y lo deshace con ROLLBACK, pero un correo\n" +
        "entregado no se deshace. Poné CORREOS_APAGADOS=1 y volvé a correrla."
    );
    process.exit(2);
  }

  const comoSiEstuvieranEncendidos = process.argv.includes("--como-si-estuvieran-encendidos");
  const tenantId = argumento("tenant");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rowCount === 0) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }
  const clinica = t.rows[0].nombre;

  const db = await pool.connect();
  try {
    // El alcance de tenant, igual que en cualquier otra escritura: con
    // la RLS forzada, sin esto el job no ve ni una fila.
    await db.query("BEGIN");
    // EL MISMO `set_config` QUE `conAlcanceTenant`, y parametrizado: con
    // el id interpolado en la cadena, un valor con comilla sería una
    // inyección en el punto exacto donde se decide qué clínica se ve.
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);

    // ---------------------------------------------------------------
    // «COMO SI ESTUVIERAN ENCENDIDOS»
    // ---------------------------------------------------------------
    //
    // Medido en producción el 12 de diciembre: en Medicavet los siete
    // programas están APAGADOS menos «fallecimiento». Así que la
    // simulación a secas contesta cero en todo, y ese cero es cierto
    // pero no es la pregunta: lo que hay que saber antes del lunes es
    // **a cuántos les llegaría si se encienden**.
    //
    // Con esta bandera se encienden los tres del pedido DENTRO de la
    // transacción que se va a revertir. En la base no queda encendido
    // nada: es la misma transacción que después hace ROLLBACK, y la
    // comprobación del final lo verifica.
    if (comoSiEstuvieranEncendidos) {
      const encendidos = await db.query(
        `UPDATE fid_programas SET activo = true
          WHERE tenant_id = $1 AND tipo IN ('recuperacion', 'bienvenida', 'aniversario')
            AND activo = false`,
        [tenantId]
      );
      console.log(
        `(se encendieron ${encendidos.rowCount} programa(s) SOLO dentro de esta transacción)
`
      );
    }

    const porDia = await politicaNumero(db, tenantId, POLITICA_DUENOS_POR_DIA);
    const tope = await topeSemanal(db, tenantId);

    console.log(`Clínica: ${clinica}`);
    console.log(`Tope de clientes por día: ${porDia}`);
    console.log(
      tope.activo
        ? `Tope de frecuencia: un mensaje cada ${tope.diasEntreMensajes} días por cliente`
        : "Tope de frecuencia: APAGADO"
    );
    console.log(
      correosApagados()
        ? "Correos: APAGADOS por CORREOS_APAGADOS (nada sale; esto es una simulación)"
        : "Correos: SIMULADOS, falta ENVIOS_REALES=1 (nada sale; esto es una simulación)"
    );
    console.log("");
    const r = await correrFidelizacionDe(db, tenantId, clinica);

    const programas = await db.query<{ tipo: string; activo: boolean }>(
      `SELECT tipo, activo FROM fid_programas WHERE tenant_id = $1 ORDER BY tipo`,
      [tenantId]
    );
    console.log(
      "Programas: " +
        programas.rows.map((x) => `${x.tipo}=${x.activo ? "ON" : "off"}`).join(" ")
    );
    console.log("");
    console.log("Si el job corriera ahora:");
    console.log(`  programas sembrados ......................... ${r.programasSembrados}`);
    console.log(
      `  BIENVENIDA, clientes nuevos inscritos ....... ${r.inscritosBienvenida}` +
        `  → ${tandas(r.inscritosBienvenida, porDia)}`
    );
    console.log(
      `  ANIVERSARIO, inscritos ...................... ${r.inscritosAniversario}` +
        `  → ${tandas(r.inscritosAniversario, porDia)}`
    );
    console.log(
      `  RECUPERACIÓN, clientes en riesgo inscritos .. ${r.inscritosRecuperacion}` +
        `  → ${tandas(r.inscritosRecuperacion, porDia)}`
    );
    console.log("");
    console.log("Y de los pasos que ya estaban en curso:");
    console.log(`  mensajes que habrían salido ................. ${r.pasosEnviados}`);
    console.log(`  pasos OMITIDOS por una exclusión ............ ${r.pasosOmitidos}`);
    console.log(`  tareas de llamada creadas ................... ${r.tareasCreadas}`);
    console.log(`  encuestas pedidas ........................... ${r.encuestasPedidas}`);
    console.log(`  conversiones cerradas ....................... ${r.convertidas}`);
    console.log(`  avisos de paquete ........................... ${r.avisosDePaquete}`);
    console.log(`  beneficios otorgados ........................ ${r.beneficiosOtorgados}`);

    // POR QUÉ SE OMITIÓ CADA UNO. El job devuelve el total; el detalle
    // queda en las inscripciones, que todavía existen DENTRO de esta
    // transacción: después del ROLLBACK no hay forma de preguntarlo.
    const porMotivo = await db.query<{ motivo: string; n: string }>(
      `SELECT COALESCE(motivo_corte, 'sin motivo') AS motivo, count(*)::text AS n
         FROM fid_inscripciones
        WHERE tenant_id = $1 AND cerrada_en > now() - interval '1 minute'
        GROUP BY 1 ORDER BY 2 DESC`,
      [tenantId]
    );
    if (porMotivo.rows.length > 0) {
      console.log("\nLas que se cerraron en esta misma corrida, por motivo:");
      for (const f of porMotivo.rows) {
        console.log(`  ${String(f.n).padStart(6)}  ${f.motivo}`);
      }
    }

    await db.query("ROLLBACK");
    console.log("\nROLLBACK hecho: no quedó ninguna fila de esta simulación.");

    // Y SE COMPRUEBA, no se asume. Un ROLLBACK que no revierte es el
    // peor final posible para un guion que dice «simulación».
    //
    // CON ALCANCE DE TENANT, y no con el pool a secas: la RLS está
    // FORZADA, así que una consulta sin alcance devuelve cero filas
    // SIEMPRE. Una comprobación que no puede fallar no es una
    // comprobación —y ésta es la que dice que no quedó nada—.
    const quedaron = await conAlcanceTenant(tenantId, (otro) =>
      otro.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM fid_inscripciones
          WHERE tenant_id = $1 AND inscrita_en > now() - interval '5 minutes'`,
        [tenantId]
      )
    );
    console.log(
      Number(quedaron.rows[0].n) === 0
        ? "Comprobado contra la base: cero inscripciones nuevas."
        : `OJO: quedaron ${quedaron.rows[0].n} inscripciones de los últimos 5 minutos.`
    );
  } catch (err) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    db.release();
    await pool.end();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
