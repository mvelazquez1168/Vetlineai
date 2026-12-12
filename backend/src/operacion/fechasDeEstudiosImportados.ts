import { pool } from "../db";

// ---------------------------------------------------------------------
// LA FECHA DE LOS ESTUDIOS IMPORTADOS, CORRIDA UN DÍA
// ---------------------------------------------------------------------
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/fechasDeEstudiosImportados.js [--aplicar]
//
// Sin `--aplicar` es el ensayo en vacío: cuenta, muestra ejemplos y no
// escribe nada.
//
// ---------------------------------------------------------------------
// QUÉ ESTÁ MAL, MEDIDO EN PRODUCCIÓN EL 12 DE DICIEMBRE
// ---------------------------------------------------------------------
//
//   estudios con origen_sistema = 'digital_vet' ...... 1 440
//   guardados a las 00:00:00 UTC .................... 1 440  (el 100 %)
//   que se ven un día antes en Costa Rica ............ 1 440  (el 100 %)
//   con fecha_resultado, también a las 00:00 UTC ..... 1 442 de 1 443
//
// El estudio de Toby (expediente 2187) es del 2 de diciembre y la ficha
// dice 1 de diciembre. Es el mismo defecto que tenían los preventivos:
// la carga insertó una FECHA SUELTA —«2026-12-02»— en una columna
// `timestamptz`, y el contenedor corre en UTC, así que quedó guardado el
// instante 2026-12-02 00:00 UTC. En Costa Rica —seis horas atrás— ese
// instante es el 1 de diciembre a las 18:00.
//
// ---------------------------------------------------------------------
// POR QUÉ SE ARREGLA EL DATO Y NO LA LECTURA
// ---------------------------------------------------------------------
//
// En los preventivos la fecha vive en una columna `date` y alcanzó con
// leerla bien. Acá no: `fecha_solicitud` y `fecha_resultado` son
// `timestamptz` y **conviven dos clases de fila** —las importadas, que
// solo traen el día, y las que nacen en el sistema, que traen la hora
// real del reloj (hay una, de las 17:24:37)—. Una lectura que
// reinterpretara todo como UTC le movería la hora a las segundas.
//
// Así que se corrige el dato, y solo el de las filas que se pueden
// reconocer sin ambigüedad: las que vinieron de una importación Y están
// exactamente a las 00:00:00 UTC. Una fila con hora real nunca cae ahí.
//
// ---------------------------------------------------------------------
// A LAS DOCE DEL DÍA, Y NO A LAS 00:00 DE COSTA RICA
// ---------------------------------------------------------------------
//
// El mediodía de la clínica (18:00 UTC) cae el MISMO día en las dos
// zonas, así que la fecha se lee igual se mire desde donde se mire: en
// la ficha, en un reporte que agrupe por día y en una planilla exportada.
// Las 00:00 de Costa Rica serían las 06:00 UTC del mismo día —correcto
// hoy— pero dejarían el dato pegado al borde: cualquier lectura que por
// error use UTC volvería a correr el día. El mediodía no se corre nunca.
//
// `fecha_muestra` NO se toca: es una columna `date`, no tiene zona y no
// puede correrse.
//
// CORRERLO DOS VECES NO HACE NADA LA SEGUNDA: después del arreglo las
// filas quedan a las 18:00 UTC, y el filtro busca las de 00:00.
// ---------------------------------------------------------------------

/** La hora que no se corre nunca: el mediodía de la clínica. */
const A_LAS_DOCE = `(($COL AT TIME ZONE 'UTC')::date + time '12:00') AT TIME ZONE t.zona_horaria`;

interface Conteo {
  tenant: string;
  clinica: string;
  zona: string;
  solicitud: number;
  resultado: number;
}

async function contar(): Promise<Conteo[]> {
  const r = await pool.query<{
    tenant_id: string;
    clinica: string;
    zona_horaria: string;
    solicitud: string;
    resultado: string;
  }>(
    `SELECT e.tenant_id, t.nombre AS clinica, t.zona_horaria,
            count(*) FILTER (
              WHERE (e.fecha_solicitud AT TIME ZONE 'UTC')::time = '00:00:00'
            )::text AS solicitud,
            count(*) FILTER (
              WHERE e.fecha_resultado IS NOT NULL
                AND (e.fecha_resultado AT TIME ZONE 'UTC')::time = '00:00:00'
            )::text AS resultado
       FROM exp_estudios_lab e
       JOIN tenants t ON t.id = e.tenant_id
      WHERE e.origen_sistema IS NOT NULL
      GROUP BY e.tenant_id, t.nombre, t.zona_horaria
      HAVING count(*) FILTER (
               WHERE (e.fecha_solicitud AT TIME ZONE 'UTC')::time = '00:00:00'
             ) > 0
          OR count(*) FILTER (
               WHERE e.fecha_resultado IS NOT NULL
                 AND (e.fecha_resultado AT TIME ZONE 'UTC')::time = '00:00:00'
             ) > 0
      ORDER BY 4 DESC`
  );
  return r.rows.map((f) => ({
    tenant: f.tenant_id,
    clinica: f.clinica,
    zona: f.zona_horaria,
    solicitud: Number(f.solicitud),
    resultado: Number(f.resultado),
  }));
}

async function ejemplos(): Promise<void> {
  const r = await pool.query<{
    expediente: string;
    paciente: string;
    tipo: string;
    antes: string;
    despues: string;
  }>(
    `SELECT p.numero_expediente::text AS expediente, p.nombre AS paciente,
            e.tipo_estudio AS tipo,
            (e.fecha_solicitud AT TIME ZONE t.zona_horaria)::date::text AS antes,
            (((e.fecha_solicitud AT TIME ZONE 'UTC')::date + time '12:00')
               AT TIME ZONE t.zona_horaria AT TIME ZONE t.zona_horaria)::date::text AS despues
       FROM exp_estudios_lab e
       JOIN pacientes p ON p.id = e.paciente_id
       JOIN tenants t ON t.id = e.tenant_id
      WHERE e.origen_sistema IS NOT NULL
        AND (e.fecha_solicitud AT TIME ZONE 'UTC')::time = '00:00:00'
      ORDER BY e.fecha_solicitud DESC
      LIMIT 8`
  );
  console.log("\nOcho ejemplos, con la fecha que se ve hoy y la que va a quedar:");
  console.log("  expediente  paciente            se ve hoy    va a quedar  estudio");
  for (const f of r.rows) {
    console.log(
      `  ${f.expediente.padStart(10)}  ${f.paciente.slice(0, 18).padEnd(18)}  ` +
        `${f.antes}   ${f.despues}   ${f.tipo.slice(0, 40)}`
    );
  }
}

async function main(): Promise<void> {
  const aplicar = process.argv.includes("--aplicar");
  console.log(
    aplicar ? "Modo: APLICAR (escribe)" : "Modo: ENSAYO EN VACÍO (no escribe nada)"
  );

  const antes = await contar();
  if (antes.length === 0) {
    console.log("\nNo hay ningún estudio importado con la fecha corrida. No hay nada que hacer.");
    await pool.end();
    return;
  }

  console.log("\nQué hay para corregir, por clínica:");
  let totalSolicitud = 0;
  let totalResultado = 0;
  for (const c of antes) {
    console.log(
      `  ${c.clinica} (${c.zona}): ${c.solicitud} fecha(s) de solicitud, ` +
        `${c.resultado} de resultado`
    );
    totalSolicitud += c.solicitud;
    totalResultado += c.resultado;
  }
  console.log(`  TOTAL: ${totalSolicitud} + ${totalResultado}`);

  await ejemplos();

  if (!aplicar) {
    console.log(
      "\nEnsayo en vacío: no se escribió nada. Para aplicarlo, agregá --aplicar\n" +
        "(y hacé el respaldo antes: esto cambia datos clínicos reales)."
    );
    await pool.end();
    return;
  }

  // UNA SOLA TRANSACCIÓN, con el conteo adentro: si el UPDATE tocara una
  // cantidad distinta de la que se midió, se revierte. No es paranoia —
  // entre la medición y el UPDATE puede entrar una carga nueva—, y
  // revertir es barato comparado con explicar después por qué se movieron
  // filas que nadie contó.
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    const u1 = await cliente.query(
      `UPDATE exp_estudios_lab e
          SET fecha_solicitud = ${A_LAS_DOCE.replace("$COL", "e.fecha_solicitud")}
         FROM tenants t
        WHERE t.id = e.tenant_id
          AND e.origen_sistema IS NOT NULL
          AND (e.fecha_solicitud AT TIME ZONE 'UTC')::time = '00:00:00'`
    );
    const u2 = await cliente.query(
      `UPDATE exp_estudios_lab e
          SET fecha_resultado = ${A_LAS_DOCE.replace("$COL", "e.fecha_resultado")}
         FROM tenants t
        WHERE t.id = e.tenant_id
          AND e.origen_sistema IS NOT NULL
          AND e.fecha_resultado IS NOT NULL
          AND (e.fecha_resultado AT TIME ZONE 'UTC')::time = '00:00:00'`
    );
    console.log(
      `\nFechas de solicitud corregidas: ${u1.rowCount}\n` +
        `Fechas de resultado corregidas: ${u2.rowCount}`
    );
    if (u1.rowCount !== totalSolicitud || u2.rowCount !== totalResultado) {
      await cliente.query("ROLLBACK");
      console.error(
        `\nSE REVIRTIÓ TODO: se midieron ${totalSolicitud}+${totalResultado} filas y el UPDATE ` +
          `tocó ${u1.rowCount}+${u2.rowCount}. Volvé a correr el ensayo en vacío y mirá qué cambió.`
      );
      process.exitCode = 1;
      return;
    }
    await cliente.query("COMMIT");
    console.log("Aplicado.");
  } catch (err) {
    await cliente.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    cliente.release();
  }

  const despues = await contar();
  console.log(
    despues.length === 0
      ? "\nComprobado: ya no queda ningún estudio importado con la fecha corrida."
      : `\nOJO: todavía quedan ${despues.length} clínica(s) con filas corridas.`
  );
  await pool.end();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
