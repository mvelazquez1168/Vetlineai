import { PoolClient } from "pg";
import { ZONA_POR_OMISION } from "./fecha";

// ---------------------------------------------------------------------
// EL REPORTE DE ATENCIONES LEE `atenciones`, Y HASTA HOY LEÍA `citas`
// ---------------------------------------------------------------------
//
// Reportado por Miguel el 10 de diciembre: en Medicavet, del 1 al 31 de
// diciembre, el reporte mostraba **una sola fila**, con «Invalid Date»
// en la fecha, sin expediente, y «no hay casos sin cita».
//
// Medido contra la base de producción, del 1 al 10 de diciembre:
//
//     citas completadas .................. 1   ← lo que contaba el reporte
//     citas del rango (todos los estados)  6   (3 programadas, 2 en consulta, 1 completada)
//     ATENCIONES del rango ............... 3   (1 cerrada, 2 en borrador), las tres con cita
//     casos de Vetline Ai del rango ...... 0   ← por eso «no hay casos sin cita»
//
// O sea: el reporte estaba armado sobre el modelo de Vetline Ai —una
// cita que cuelga de un caso— y Medicavet trabaja con el de Vetline
// Clinic: la ATENCIÓN es el registro clínico, el paciente tiene su
// número de expediente, y los casos de IA son otra cosa que casi no usa.
//
// El uno no era un error de filtro: era la respuesta correcta a la
// pregunta equivocada.
//
// LAS CUATRO CORRECCIONES
//
//   1. la fuente es `atenciones`, no `citas`;
//   2. el número de expediente sale de `pacientes`, no de `casos` —el
//      paciente de la única fila SÍ tenía expediente, el 2167—;
//   3. las fechas salen `::text` desde la base. `citas.fecha` es `date`,
//      node-postgres la convierte en `Date`, el JSON la manda como
//      «2026-12-08T00:00:00.000Z» y la pantalla le pegaba otro
//      «T00:00:00Z» atrás: eso es el «Invalid Date». Es la misma familia
//      que D-018 y que la fecha del control de ayer;
//   4. «sin cita asociada» mira atenciones sin cita, con su fecha, en
//      vez de casos de IA sin cita.
//
// QUÉ CUENTA COMO ATENCIÓN DEL RANGO. Todas las no anuladas, con su
// estado a la vista, y el total dice el reparto: «3 (1 cerrada, 2 en
// borrador)». Mostrar solo las cerradas daría otra vez 1 en Medicavet y
// se leería igual que el defecto; esconder el estado haría pasar un
// borrador por una consulta firmada.
//
// LA FECHA DE LA ATENCIÓN, en la zona de la clínica: la de su cita si la
// tiene —es el día que la clínica agendó— y si no, el día en que se
// cerró o se abrió. `AT TIME ZONE` y no `::date` a secas: el servidor
// está en UTC y en Costa Rica eso cambia de día a las 18:00 (D-010).
export async function obtenerDatosReporteAtenciones(
  db: PoolClient,
  rango: { desde: string; hasta: string },
  medicoId?: string,
  zona?: string
) {
  const zonaClinica = zona ?? ZONA_POR_OMISION;
  const params: any[] = [rango.desde, rango.hasta, zonaClinica];
  let filtroMedico = "";
  if (medicoId) {
    params.push(medicoId);
    filtroMedico = `AND a.medico_id = $${params.length}`;
  }

  // EL DÍA DE LA ATENCIÓN, una sola vez: lo usan el filtro del rango, la
  // columna y el orden. Escrito tres veces, el día que cambie uno el
  // reporte ordenaría por una fecha y mostraría otra.
  const DIA_DE_LA_ATENCION = `COALESCE(
    ci.fecha,
    (a.cerrada_en AT TIME ZONE $3)::date,
    (a.creado_en AT TIME ZONE $3)::date
  )`;

  const atencionesResult = await db.query(
    `SELECT a.id,
            ${DIA_DE_LA_ATENCION}::text AS fecha,
            -- LAS HORAS: las de la cita cuando hay cita, y si no, las de
            -- la atención misma. Una atención sin cita igual pasó a una
            -- hora, y el reporte la tiene que poder decir.
            COALESCE(ci.hora_inicio::text,
                     to_char(a.creado_en AT TIME ZONE $3, 'HH24:MI')) AS hora_inicio,
            COALESCE(ci.hora_fin::text,
                     to_char(a.cerrada_en AT TIME ZONE $3, 'HH24:MI')) AS hora_fin,
            -- EL EXPEDIENTE ES DEL PACIENTE. Antes salía de casos, que
            -- en Medicavet están casi vacíos: la columna venía en blanco
            -- para pacientes que sí tienen número.
            pa.numero_expediente,
            pa.nombre AS paciente_nombre,
            a.estado,
            (a.cita_id IS NOT NULL) AS con_cita,
            per.id AS medico_id,
            COALESCE(persona_nombre_con_titulo(per.titulo, per.nombre),
                     NULLIF(btrim(COALESCE(a.medico_nombre_origen, '')), ''),
                     'Sin médico registrado') AS medico_nombre,
            per.colegiatura
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
       LEFT JOIN citas ci ON ci.id = a.cita_id
       LEFT JOIN personas per ON per.id = a.medico_id
      WHERE a.estado <> 'anulada'
        AND ${DIA_DE_LA_ATENCION} BETWEEN $1::date AND $2::date
        ${filtroMedico}
      ORDER BY ${DIA_DE_LA_ATENCION}, hora_inicio`,
    params
  );

  // LAS QUE NO TIENEN CITA, con su fecha. Salen de la misma consulta de
  // arriba —son un subconjunto— para que no haya forma de que la lista y
  // el cuadro se contradigan.
  const sinCita = atencionesResult.rows
    .filter((f: any) => !f.con_cita)
    .map((f: any) => ({
      id: f.id,
      fecha: f.fecha,
      numero_expediente: f.numero_expediente,
      paciente_nombre: f.paciente_nombre,
      medico_nombre: f.medico_nombre,
    }));

  const totalesPorMedico = new Map<string, { medicoNombre: string; total: number }>();
  for (const fila of atencionesResult.rows) {
    const clave = fila.medico_id ?? fila.medico_nombre;
    const actual = totalesPorMedico.get(clave) ?? {
      medicoNombre: fila.medico_nombre,
      total: 0,
    };
    actual.total += 1;
    totalesPorMedico.set(clave, actual);
  }

  const porEstado = new Map<string, number>();
  for (const fila of atencionesResult.rows) {
    porEstado.set(fila.estado, (porEstado.get(fila.estado) ?? 0) + 1);
  }

  return {
    atenciones: atencionesResult.rows,
    // `casosSinCita` conserva el nombre que la pantalla y el PDF ya leen,
    // pero ahora son ATENCIONES sin cita. El rótulo de la pantalla
    // cambió junto con esto: decía «casos» y no eran casos.
    casosSinCita: sinCita,
    totalAtenciones: atencionesResult.rows.length,
    totalesPorMedico: Array.from(totalesPorMedico.values()),
    /** El reparto por estado, para que un borrador no pase por consulta firmada. */
    porEstado: Array.from(porEstado.entries()).map(([estado, total]) => ({ estado, total })),
  };
}
