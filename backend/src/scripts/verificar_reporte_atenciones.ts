// EL REPORTE DE ATENCIONES DICE LA VERDAD — defecto del 10 de diciembre.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_reporte_atenciones.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ SE VERIFICA, Y POR QUÉ ESTAS COSAS
// ---------------------------------------------------------------------
//
// En Medicavet, del 1 al 31 de diciembre, el reporte mostraba **una
// sola fila** con «Invalid Date» en la fecha, sin expediente, y decía
// que no había casos sin cita. Medido contra producción, del 1 al 10:
//
//     citas completadas .............. 1   ← lo que contaba el reporte
//     ATENCIONES del rango ........... 3   (1 cerrada, 2 en borrador)
//     casos de Vetline Ai del rango .. 0   ← por eso «no hay casos sin cita»
//
// El uno no era un error de filtro: era la respuesta correcta a la
// pregunta equivocada. El reporte leía `citas` —el modelo de Vetline
// Ai, donde la cita cuelga de un caso— y Medicavet trabaja con
// atenciones y pacientes.
//
// Las cuatro aserciones que no pueden faltar:
//
//   1. el total son las ATENCIONES del rango, no las citas completadas;
//   2. la fecha viaja como TEXTO. Si volviera a ser un `Date`, el JSON
//      la mandaría como «…T00:00:00.000Z» y la pantalla mostraría otra
//      vez «Invalid Date»;
//   3. el expediente sale del PACIENTE y se llena;
//   4. una atención SIN cita aparece en la lista aparte, con su fecha.
//
// Y una quinta que es la trampa de este reporte: una atención **sin
// cita** tiene que seguir teniendo horas —las de la atención— porque si
// no, una consulta real queda sin horario en el papel del colegio.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ZONA_POR_OMISION, fechaHoyEnZona } from "../fecha";
import { generarPdfReporteAtenciones } from "../reporteAtencionesPdf";
import { obtenerDatosReporteAtenciones } from "../reporteAtencionesDatos";
import { marcaDeLaClinica } from "../marca/marcaClinica";

const PREFIJO = "probe-reporte-at";
const HOY = fechaHoyEnZona(ZONA_POR_OMISION);

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

function haceDias(n: number): string {
  const d = new Date(`${HOY}T12:00:00Z`);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_reporte_atenciones");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'expediente','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );
  const medicoId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado, password_hash, colegiatura)
       VALUES ($1,'Ana Solís',$2,true,true,'activo','sin-login','VET-RPT-7788') RETURNING id`,
      [tenantId, `${PREFIJO}-medico@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const propietarioId = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,'Dueño de prueba','88887777') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const pacienteId = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
           VALUES ($1,$2,7788,'Kyro','Canino','activo') RETURNING id`,
          [tenantId, propietarioId]
        )
      ).rows[0].id;

      // --- UNA ATENCIÓN CON CITA ------------------------------------
      const citaId = (
        await db.query<{ id: string }>(
          `INSERT INTO citas
             (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin, estado, duracion_minutos, motivo_consulta)
           VALUES ($1,$2,$3,$4::date,'09:00','09:30','completada',30,'control') RETURNING id`,
          [tenantId, pacienteId, medicoId, haceDias(3)]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO atenciones
           (tenant_id, paciente_id, medico_id, cita_id, estado, cerrada_en, creado_en)
         VALUES ($1,$2,$3,$4,'cerrada',
                 ($5::date + time '09:30') AT TIME ZONE 'America/Costa_Rica',
                 ($5::date + time '09:00') AT TIME ZONE 'America/Costa_Rica')`,
        [tenantId, pacienteId, medicoId, citaId, haceDias(3)]
      );

      // --- UNA ATENCIÓN SIN CITA, que es la que el reporte perdía ---
      //
      // `atenciones.cita_id` es nullable pero hay un CHECK que pide
      // cita o un sistema de origen (migración 231): esta nace con
      // origen, como las importadas, que es justo el caso real.
      await db.query(
        `INSERT INTO atenciones
           (tenant_id, paciente_id, medico_id, estado, origen_sistema, cerrada_en, creado_en)
         VALUES ($1,$2,$3,'cerrada','digital_vet',
                 ($4::date + time '15:45') AT TIME ZONE 'America/Costa_Rica',
                 ($4::date + time '15:10') AT TIME ZONE 'America/Costa_Rica')`,
        [tenantId, pacienteId, medicoId, haceDias(2)]
      );

      // --- Y UNA EN BORRADOR ----------------------------------------
      await db.query(
        `INSERT INTO atenciones
           (tenant_id, paciente_id, medico_id, estado, origen_sistema, creado_en)
         VALUES ($1,$2,$3,'borrador','digital_vet',
                 ($4::date + time '11:00') AT TIME ZONE 'America/Costa_Rica')`,
        [tenantId, pacienteId, medicoId, haceDias(1)]
      );

      // Una cita completada SIN atención: lo que el reporte contaba
      // antes. No tiene que inventar una fila por ella.
      await db.query(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin, estado, duracion_minutos, motivo_consulta)
         VALUES ($1,$2,$3,$4::date,'16:00','16:30','completada',30,'sin atencion')`,
        [tenantId, pacienteId, medicoId, haceDias(4)]
      );

      const datos = await obtenerDatosReporteAtenciones(
        db,
        { desde: haceDias(10), hasta: HOY },
        undefined,
        "America/Costa_Rica"
      );

      // 1. EL TOTAL SON LAS ATENCIONES.
      assert(datos.totalAtenciones === 3, "el total son las 3 atenciones del rango", datos.totalAtenciones);
      assert(
        datos.atenciones.length === 3,
        "y la tabla trae esas 3, no la cita completada sin atención",
        datos.atenciones.map((a: any) => a.estado)
      );

      // 2. LA FECHA ES TEXTO. Es lo que evita el «Invalid Date».
      const primera = datos.atenciones[0];
      assert(
        typeof primera.fecha === "string",
        "la fecha llega como texto, no como Date",
        typeof primera.fecha
      );
      assert(
        /^\d{4}-\d{2}-\d{2}$/.test(primera.fecha),
        "y con la forma de un día, sin hora ni zona pegada atrás",
        primera.fecha
      );
      assert(
        primera.fecha === haceDias(3),
        "la atención con cita se fecha el día de su cita",
        [primera.fecha, haceDias(3)]
      );

      // 3. EL EXPEDIENTE SALE DEL PACIENTE.
      assert(
        datos.atenciones.every((a: any) => a.numero_expediente === 7788),
        "todas traen el número de expediente del paciente",
        datos.atenciones.map((a: any) => a.numero_expediente)
      );

      // 4. LA QUE NO TIENE CITA, EN SU LISTA, CON SU FECHA.
      assert(datos.casosSinCita.length === 2, "las 2 sin cita están listadas", datos.casosSinCita.length);
      assert(
        datos.casosSinCita.every((c: any) => /^\d{4}-\d{2}-\d{2}$/.test(c.fecha)),
        "y cada una con su fecha",
        datos.casosSinCita.map((c: any) => c.fecha)
      );

      // 5. UNA ATENCIÓN SIN CITA IGUAL TIENE HORAS.
      const sinCita = datos.atenciones.find((a: any) => !a.con_cita && a.estado === "cerrada");
      assert(
        sinCita?.hora_inicio === "15:10" && sinCita?.hora_fin === "15:45",
        "la atención sin cita toma las horas de la atención misma",
        [sinCita?.hora_inicio, sinCita?.hora_fin]
      );
      // La que sí tiene cita toma las de la cita.
      const conCita = datos.atenciones.find((a: any) => a.con_cita);
      assert(
        conCita?.hora_inicio?.startsWith("09:00") && conCita?.hora_fin?.startsWith("09:30"),
        "y la que tiene cita, las de la agenda",
        [conCita?.hora_inicio, conCita?.hora_fin]
      );

      // 6. EL REPARTO POR ESTADO: un borrador no es una consulta firmada.
      const cerradas = datos.porEstado.find((e: any) => e.estado === "cerrada")?.total;
      const borradores = datos.porEstado.find((e: any) => e.estado === "borrador")?.total;
      assert(cerradas === 2 && borradores === 1, "el reparto por estado es 2 cerradas y 1 borrador", datos.porEstado);

      // 7. LOS TOTALES POR MÉDICO SUMAN EL TOTAL.
      const suma = datos.totalesPorMedico.reduce((a: number, t: any) => a + t.total, 0);
      assert(suma === datos.totalAtenciones, "los totales por médico suman el total", [suma, datos.totalAtenciones]);

      // 8. EL PDF SE GENERA Y NO LLEVA NINGÚN «Invalid Date».
      const pdf = await generarPdfReporteAtenciones(
        {
          clinica: {
            nombre: "Clínica de prueba",
            nombre_fiscal: null,
            numero_identificacion: null,
            tipo_identificacion_etiqueta: null,
          },
          rango: { desde: haceDias(10), hasta: HOY },
          generadoPor: "Ana Solís",
          generadoEn: new Date(),
          zonaHoraria: "America/Costa_Rica",
          ...datos,
        },
        await marcaDeLaClinica(db, tenantId),
        undefined
      );
      assert(pdf.length > 1000, "el PDF se genera", `${pdf.length} bytes`);
      const comoTexto = pdf.toString("latin1");
      assert(!comoTexto.includes("Invalid Date"), "y no dice «Invalid Date» en ninguna parte");
      assert(!comoTexto.includes("NaN"), "ni «NaN»");
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

void main();
