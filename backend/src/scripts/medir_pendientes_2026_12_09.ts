// Guion: LAS TRES MEDICIONES QUE QUEDARON PENDIENTES, SOLO LECTURA
//
//   docker compose exec backend npx ts-node \
//     src/scripts/medir_pendientes_2026_12_09.ts
//
// ---------------------------------------------------------------------
// QUÉ MIDE Y POR QUÉ NO SE MIDIÓ ANTES
// ---------------------------------------------------------------------
//
// Las tres salieron de trabajos del 9 de diciembre y las tres necesitan
// los datos de producción para contestarse. Durante el horario de
// Medicavet (07:00 a 19:00) no se toca producción, así que quedaron para
// la noche.
//
// **ESTE GUION NO ESCRIBE NADA.** Solo `SELECT`. Es lo que permite
// correrlo contra producción sin respaldo previo: no hay nada que
// deshacer.
//
// LA CLÍNICA DE DEMOSTRACIÓN TAMBIÉN SE MIDE, ETIQUETADA.
//
// La primera versión la excluía —la pregunta es sobre Medicavet— y en
// local las tres mediciones devolvían «nada» en las tres. Un guion que
// solo dice «nada» no está verificado: no se distingue de uno que
// pregunta mal. Con la demostración adentro, en local las consultas
// devuelven números de verdad y se ve que funcionan; al correrlo en
// producción, la etiqueta `(demo)` dice cuáles no cuentan.
//
//   1. ¿Cuántas atenciones cerradas de Medicavet NO dejaron su
//      interacción en el CRM? Si el número es alto, la línea de tiempo
//      del cliente está incompleta y nadie lo sabe.
//   2. ¿Cuántas citas quedaron fuera del horario de la clínica, y
//      cuántas de esas sin que nadie lo autorizara? Es el resto de la
//      cita de las 00:36 que apareció en la agenda.
//   3. ¿Cuánto cambia el ingreso del último año al excluir las cuentas
//      anuladas? En local la diferencia eran ₡293 305; el número de
//      producción es el que importa, porque es el que Miguel vio en la
//      pantalla.
import { pool } from "../db";
// LA MEDICIÓN USA LA MISMA DEFINICIÓN QUE LAS PANTALLAS.
//
// Escribí `sum(c.total)` y `vta_cargos` no tiene esa columna: el ingreso
// de un cargo es `cantidad * precio_unitario - descuento + lo
// reconocido de un paquete`, y eso vive en un solo lugar desde el
// D-022. Medir con una cuenta propia habría dado un número que no es el
// que Miguel ve, que es justamente lo que se quiere comparar.
import { INGRESO_CARGO } from "../finanzas/costos";
// `CTE_COSTO_RECETA` NO entra acá: filtra por `si.tenant_id = $1`, o sea
// que está hecha para una consulta de UNA clínica, y esta medición
// recorre todas. Tampoco hace falta: ese CTE es para el COSTO, y acá se
// mide el INGRESO, que solo necesita la unión de paquetes.

async function main(): Promise<void> {
  const clinicas = await pool.query<{ nombre: string; demo: boolean }>(
    `SELECT nombre, COALESCE(es_demostracion, false) AS demo FROM tenants ORDER BY nombre`
  );
  const reales = clinicas.rows.filter((c) => !c.demo).length;
  console.log(
    `${clinicas.rows.length} clínicas: ${reales} reales y ` +
      `${clinicas.rows.length - reales} de demostración.\n`
  );

  // =================================================================
  console.log("=== 1. Atenciones cerradas sin su interacción de CRM ===");
  // =================================================================
  //
  // `crm_interacciones` se escribe con `origen_tabla = 'atenciones'` y
  // `origen_id` = el id de la atención. `origen_id` es **uuid**, no
  // texto: comparar con `a.id::text` da «operator does not exist:
  // uuid = text». Una atención cerrada sin su fila
  // es una visita que no aparece en la línea de tiempo del cliente.
  const sinInteraccion = await pool.query<{
    clinica: string;
    cerradas: string;
    con_interaccion: string;
    sin: string;
  }>(
    `SELECT t.nombre || CASE WHEN COALESCE(t.es_demostracion, false)
                            THEN ' (demo)' ELSE '' END AS clinica,
            count(*)::text AS cerradas,
            count(i.id)::text AS con_interaccion,
            (count(*) - count(i.id))::text AS sin
       FROM atenciones a
       JOIN tenants t ON t.id = a.tenant_id
       LEFT JOIN crm_interacciones i
              ON i.origen_tabla = 'atenciones' AND i.origen_id = a.id
      WHERE a.estado = 'cerrada'
      GROUP BY 1
      ORDER BY 1`
  );
  for (const f of sinInteraccion.rows) {
    console.log(
      `  ${f.clinica}: ${f.cerradas} cerradas, ${f.con_interaccion} con interacción, ` +
        `**${f.sin} sin**`
    );
  }
  if (sinInteraccion.rows.length === 0) console.log("  (ninguna atención cerrada)");

  // =================================================================
  console.log("\n=== 2. Citas fuera del horario de la clínica ===");
  // =================================================================
  //
  // `citas` NO guarda un instante: guarda `fecha` (date) y `hora_inicio`
  // (time), las dos en los términos de la clínica. O sea que acá **no
  // hay conversión de zona que hacer**, y la cita de las 00:36 que
  // apareció en la agenda no venía de leer UTC en la base: era de cómo
  // se dibujaba. Lo supuse al revés y lo corrigió el esquema.
  //
  // Y el sistema ya registra quién autorizó una cita fuera de horario
  // (`fuera_de_horario_por`, `fuera_de_horario_motivo`), así que lo que
  // importa es cuántas están fuera SIN esa autorización: esas son las
  // que entraron por un camino que no preguntó.
  const fueraDeHora = await pool.query<{
    clinica: string;
    total: string;
    fuera: string;
    sin_autorizar: string;
    ejemplo: string | null;
  }>(
    `SELECT t.nombre || CASE WHEN COALESCE(t.es_demostracion, false)
                            THEN ' (demo)' ELSE '' END AS clinica,
            count(*)::text AS total,
            count(*) FILTER (
              WHERE c.hora_inicio < time '06:00' OR c.hora_inicio >= time '20:00'
            )::text AS fuera,
            count(*) FILTER (
              WHERE (c.hora_inicio < time '06:00' OR c.hora_inicio >= time '20:00')
                AND c.fuera_de_horario_por IS NULL
            )::text AS sin_autorizar,
            min(c.fecha::text || ' ' || c.hora_inicio::text) FILTER (
              WHERE c.hora_inicio < time '06:00' OR c.hora_inicio >= time '20:00'
            ) AS ejemplo
       FROM citas c
       JOIN tenants t ON t.id = c.tenant_id
      GROUP BY 1
      HAVING count(*) FILTER (
               WHERE c.hora_inicio < time '06:00' OR c.hora_inicio >= time '20:00'
             ) > 0
      ORDER BY 1`
  );
  for (const f of fueraDeHora.rows) {
    console.log(
      `  ${f.clinica}: ${f.fuera} de ${f.total} citas fuera de 06:00-20:00, ` +
        `${f.sin_autorizar} SIN autorización` +
        (f.ejemplo ? ` (la primera: ${f.ejemplo})` : "")
    );
  }
  if (fueraDeHora.rows.length === 0) {
    console.log("  ninguna cita fuera de 06:00-20:00 en ninguna clínica");
  }

  // =================================================================
  console.log("\n=== 3. Cuánto ingreso venía de cuentas anuladas ===");
  // =================================================================
  //
  // La misma cuenta que `finanzas/costos.ts`, con y sin el criterio
  // `CUENTA_NO_ANULADA` que se agregó el 9 de diciembre. La diferencia
  // es lo que las pantallas de ingresos mostraban de más.
  const anuladas = await pool.query<{
    clinica: string;
    con_anuladas: string;
    sin_anuladas: string;
    diferencia: string;
    cuentas: string;
  }>(
    // `pc` es la unión de paquetes que `INGRESO_CARGO` necesita para el
    // valor reconocido; sale del mismo `FROM` que usan las pantallas.
    `SELECT t.nombre || CASE WHEN COALESCE(t.es_demostracion, false)
                            THEN ' (demo)' ELSE '' END AS clinica,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS con_anuladas,
            COALESCE(sum(${INGRESO_CARGO}) FILTER (
              WHERE COALESCE(cu.estado, 'cobrada') <> 'anulada'
            ), 0)::numeric(14,2)::text AS sin_anuladas,
            (sum(${INGRESO_CARGO}) - COALESCE(sum(${INGRESO_CARGO}) FILTER (
              WHERE COALESCE(cu.estado, 'cobrada') <> 'anulada'
            ), 0))::numeric(14,2)::text AS diferencia,
            count(DISTINCT cu.id) FILTER (WHERE cu.estado = 'anulada')::text AS cuentas
       FROM vta_cargos c
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       JOIN tenants t ON t.id = c.tenant_id
       LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
      WHERE c.anulado_en IS NULL
        AND c.creado_en >= now() - interval '1 year'
      GROUP BY 1
      HAVING count(DISTINCT cu.id) FILTER (WHERE cu.estado = 'anulada') > 0
      ORDER BY 1`
  );
  for (const f of anuladas.rows) {
    console.log(
      `  ${f.clinica}: con anuladas ₡${f.con_anuladas}, sin ₡${f.sin_anuladas} — ` +
        `diferencia ₡${f.diferencia} en ${f.cuentas} cuenta(s) anulada(s)`
    );
  }
  if (anuladas.rows.length === 0) {
    console.log("  ninguna clínica tiene cuentas anuladas en el último año");
  }

  console.log("\nNo se escribió nada: las tres son consultas de solo lectura.");
  await pool.end();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await pool.end();
  process.exit(1);
});
