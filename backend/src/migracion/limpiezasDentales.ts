import { PoolClient } from "pg";
import { proximaSugerida } from "../expediente/preventivos";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// LA LIMPIEZA DENTAL COMO PREVENTIVO — punto 27
// ---------------------------------------------------------------------
//
// Medicavet vendió 321 limpiezas dentales entre 2020 y 2026 y **ninguna
// quedó ligada a una mascota**: en Digital Vet son un cargo de venta del
// cliente, no un procedimiento del paciente. Así que no aparecen en
// ninguna ficha y no generan ningún aviso.
//
// Miguel lo pidió porque **genera demanda**: una limpieza dental es una
// venta que se repite, y el cliente no vuelve solo.
//
// ---------------------------------------------------------------------
// LAS DOS DECISIONES DEL 16/12, Y LO QUE CAMBIAN
// ---------------------------------------------------------------------
//
//   1. **Cada 12 meses, configurable por clínica**
//      (`recordatorios.meses_entre_limpiezas_dentales`, migración 313).
//      Sin intervalo no hay vencimiento, y sin vencimiento esto no es un
//      preventivo sino una línea de historia.
//
//   2. **Las extracciones no cuentan; «TX periodontal + extracción» sí.**
//      Una extracción no reemplaza una profilaxis: contarla reiniciaría
//      el reloj del aviso sin que la boca haya quedado limpia, justo en
//      el animal que más seguimiento necesita. El tratamiento periodontal
//      sí incluye la limpieza, y por eso entra.
//
// QUÉ ÍTEM ES UNA LIMPIEZA **NO SE DECIDE ACÁ**: se decide en
// `mig_items_aplicacion.tipo`, que es la tabla donde la clínica ya validó
// qué ítem de Digital Vet es una vacuna y cuál una desparasitación. La
// migración 313 marcó ahí los de limpieza. Este módulo lee esa tabla, y
// por eso la cola «por asignar» y la ficha tratan la limpieza igual que a
// las otras aplicaciones, sin un tercer camino.
//
// ---------------------------------------------------------------------
// LA REGLA DE ASIGNACIÓN, Y POR QUÉ ES TAN CONSERVADORA
// ---------------------------------------------------------------------
//
// **La última limpieza de cada cliente se asigna solo si el cliente tiene
// una única mascota activa.** La puso Miguel y es la única que no inventa
// nada: con dos mascotas no hay forma de saber a cuál se le hizo, y
// adivinar escribiría un procedimiento falso en un expediente clínico.
//
// LA ÚLTIMA Y NO TODAS: lo que importa para el vencimiento es cuándo fue
// la más reciente. Cargar las seis limpiezas históricas de un paciente no
// cambia el próximo aviso y llena la ficha de filas sin autor.
//
// Las demás van a la cola «aplicacion_por_asignar», la misma que ya
// resuelven las vacunas sin paciente, para que la clínica diga de quién
// son.
// ---------------------------------------------------------------------

/**
 * CADA CUÁNTO SE REPITE SALE DEL PROTOCOLO, no de una política.
 *
 * La 313 lo puso en `recordatorios.meses_entre_limpiezas_dentales`, y al
 * conectar el registro desde la atención apareció que ese número YA VIVE
 * en `exp_protocolos_preventivos` —de donde salen las próximas fechas de
 * toda vacuna y toda desparasitación, editable por la clínica, y con
 * valor por especie, que es el caso de los 6 meses en razas pequeñas—.
 * Dos lugares con el mismo número es un defecto aunque hoy coincidan, así
 * que la política se borró (migración 314) y queda el protocolo.
 *
 * Doce meses es el valor de fábrica; si la clínica borró el protocolo, se
 * usa este para no dejar la limpieza sin vencimiento.
 */
const MESES_SI_NO_HAY_PROTOCOLO = 12;

/**
 * Los cargos que cuentan como limpieza, leídos de donde se decide.
 *
 * Es una expresión y no una lista de textos **a propósito**: la lista de
 * descripciones vive en `mig_items_aplicacion`, y tenerla además acá
 * serían dos lugares que un día dirían cosas distintas.
 */
const ES_UNA_LIMPIEZA = `EXISTS (
  SELECT 1 FROM mig_items_aplicacion mi
   WHERE mi.tenant_id = cg.tenant_id
     AND mi.item_origen = cg.descripcion
     AND mi.tipo = 'limpieza_dental'
)`;

export interface LimpiezaCandidata {
  cargoId: string;
  propietarioId: string;
  cliente: string;
  descripcion: string;
  fecha: string;
  /** Mascotas activas del cliente. Con una sola, se asigna. */
  mascotas: Array<{ pacienteId: string; nombre: string }>;
}

export interface ResumenLimpiezas {
  /** Cargos de limpieza en total, para poder cuadrar con la medición. */
  cargos: number;
  /** La última de cada cliente: una candidata por cliente. */
  candidatas: number;
  /** Clientes con una sola mascota activa: las que se asignan. */
  asignables: number;
  /** Clientes con dos o más: van a la cola. */
  aLaCola: number;
  /** Clientes sin ninguna mascota activa: no hay a quién asignarle. */
  sinMascota: number;
  asignadas: number;
  encoladas: number;
  mesesIntervalo: number;
  aplicado: boolean;
}

/**
 * LA ÚLTIMA LIMPIEZA DE CADA CLIENTE, con sus mascotas activas.
 *
 * Una fila por cliente. El `DISTINCT ON` ordenado por fecha descendente
 * es lo que lo garantiza, y es la forma correcta de «la última de cada»
 * en Postgres: hacerlo con `max(fecha)` y volver a unir trae dos filas
 * cuando un cliente se hizo dos limpiezas el mismo día.
 */
export async function ultimaLimpiezaPorCliente(
  db: PoolClient,
  tenantId: string
): Promise<LimpiezaCandidata[]> {
  const r = await db.query<{
    cargo_id: string;
    propietario_id: string;
    cliente: string;
    descripcion: string;
    fecha: string;
    mascotas: Array<{ pacienteId: string; nombre: string }> | null;
  }>(
    `WITH limpiezas AS (
       SELECT DISTINCT ON (cu.propietario_id)
              cg.id AS cargo_id,
              cu.propietario_id,
              pr.nombre AS cliente,
              cg.descripcion,
              COALESCE(cu.cerrada_en, cu.abierta_en)::date::text AS fecha
         FROM vta_cargos cg
         JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
         JOIN propietarios pr ON pr.id = cu.propietario_id
        WHERE cg.tenant_id = $1
          AND cg.anulado_en IS NULL
          AND cu.estado <> 'anulada'
          AND cu.propietario_id IS NOT NULL
          AND ${ES_UNA_LIMPIEZA}
        ORDER BY cu.propietario_id, COALESCE(cu.cerrada_en, cu.abierta_en) DESC
     )
     SELECT l.*,
            (SELECT jsonb_agg(jsonb_build_object('pacienteId', pa.id, 'nombre', pa.nombre)
                              ORDER BY pa.nombre)
               FROM pacientes pa
              WHERE pa.propietario_id = l.propietario_id
                AND pa.estado = 'activo') AS mascotas
       FROM limpiezas l
      ORDER BY l.fecha DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    cargoId: f.cargo_id,
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    descripcion: f.descripcion,
    fecha: f.fecha,
    mascotas: f.mascotas ?? [],
  }));
}

/**
 * Asigna las que se pueden y encola las que no.
 *
 * En seco por omisión (`aplicar: false`): cuenta y no escribe. Es la
 * misma forma que `limpiarDuplicados`, y existe porque un número que no
 * se miró antes de escribir es un número que nadie revisó.
 */
export async function asignarLimpiezas(
  db: PoolClient,
  tenantId: string,
  o: { aplicar: boolean; personaId?: string | null }
): Promise<ResumenLimpiezas> {
  const protocolo = await proximaSugerida(db, { tipo: "limpieza_dental" });
  const meses = protocolo?.meses ?? MESES_SI_NO_HAY_PROTOCOLO;

  const cargos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM vta_cargos cg
      WHERE cg.tenant_id = $1 AND cg.anulado_en IS NULL AND ${ES_UNA_LIMPIEZA}`,
    [tenantId]
  );

  const candidatas = await ultimaLimpiezaPorCliente(db, tenantId);
  const asignables = candidatas.filter((c) => c.mascotas.length === 1);
  const aLaCola = candidatas.filter((c) => c.mascotas.length > 1);
  const sinMascota = candidatas.filter((c) => c.mascotas.length === 0);

  const resumen: ResumenLimpiezas = {
    cargos: Number(cargos.rows[0].n),
    candidatas: candidatas.length,
    asignables: asignables.length,
    aLaCola: aLaCola.length,
    sinMascota: sinMascota.length,
    asignadas: 0,
    encoladas: 0,
    mesesIntervalo: meses,
    aplicado: o.aplicar,
  };
  if (!o.aplicar) return resumen;

  for (const c of asignables) {
    const paciente = c.mascotas[0];

    // NO SE DUPLICA SI YA ESTÁ. Correr esto dos veces no puede escribir
    // dos limpiezas de la misma fecha: es el mismo error que en los
    // preventivos duplicados, y acá sería más caro porque el segundo
    // registro movería el vencimiento.
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM cuidados_preventivos
        WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'limpieza_dental'
          AND fecha_aplicacion = $3::date
        LIMIT 1`,
      [tenantId, paciente.pacienteId, c.fecha]
    );
    if (ya.rowCount) continue;

    const nuevo = await db.query<{ id: string; fecha_proxima_recomendada: string }>(
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
          historico, origen_sistema, confianza)
       VALUES ($1,$2,'limpieza_dental',$3::date,
               $3::date + ($4::int || ' months')::interval,
               -- HISTÓRICO: la hizo el sistema anterior, no esta atención.
               true, 'digital_vet',
               -- «probable» Y NO «confirmada»: la limpieza existió —hay un
               -- cargo— pero A QUÉ MASCOTA fue lo dedujo una regla. La
               -- ficha lo muestra distinto y la clínica puede corregirlo.
               'probable')
       RETURNING id, fecha_proxima_recomendada::text`,
      [tenantId, paciente.pacienteId, c.fecha, meses]
    );

    // EL EVENTO DE LA LÍNEA DE TIEMPO, sin el cual la limpieza existe en
    // la base y NO EXISTE EN LA PANTALLA: la ficha arma sus pestañas
    // desde `crm_interacciones`, no desde `cuidados_preventivos`. La
    // primera versión de este módulo no lo escribía, y por eso las 84
    // asignadas el 16/12 a las 09:08 no se veían en ninguna ficha
    // —lo preguntó Miguel y la migración 314 las rescató—.
    //
    // `ocurridoEn` ES LA FECHA DE LA LIMPIEZA y no la de hoy: con hoy,
    // todas aparecerían amontonadas el mismo día.
    await registrarInteraccion(db, {
      tenantId,
      tipo: "limpieza_dental",
      pacienteId: paciente.pacienteId,
      propietarioId: c.propietarioId,
      ocurridoEn: `${c.fecha}T12:00:00Z`,
      origenTabla: "cuidados_preventivos",
      origenId: nuevo.rows[0].id,
      personaId: o.personaId ?? null,
      resumen: "Limpieza dental",
      nota: `deducida del cargo «${c.descripcion}»`,
    });

    await db.query(
      `INSERT INTO limpiezas_dentales_asignadas
         (tenant_id, cuidado_id, paciente_id, propietario_id, cargo_id,
          descripcion_cargo, fecha_cargo, fecha_proxima, meses_intervalo, regla, asignado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8::date,$9,$10,$11)`,
      [
        tenantId,
        nuevo.rows[0].id,
        paciente.pacienteId,
        c.propietarioId,
        c.cargoId,
        c.descripcion,
        c.fecha,
        nuevo.rows[0].fecha_proxima_recomendada,
        meses,
        "ultima limpieza del cliente, y el cliente tiene una sola mascota activa",
        o.personaId ?? null,
      ]
    );
    resumen.asignadas += 1;
  }

  // LAS QUE NO SE PUEDEN ASIGNAR, A LA COLA QUE YA EXISTE.
  //
  // `aplicacion_por_asignar` es la misma cola de las vacunas sin
  // paciente, y la pantalla que la resuelve ya está construida. El
  // `origen_id` es el número de documento de Digital Vet, que es con lo
  // que esa pantalla une la fila con su cuenta: sin él, la fila aparece y
  // no se puede resolver.
  //
  // SOLO LAS DE VARIAS MASCOTAS, Y NO LAS 18 DE CLIENTES SIN NINGUNA
  // MASCOTA ACTIVA. La primera versión encolaba las dos, y habría metido
  // 18 filas que la pantalla **no muestra**: esa consulta pide
  // `candidatos <> '[]'` —sin ninguna mascota candidata no hay botón que
  // ofrecer—, así que habrían quedado pendientes para siempre, invisibles,
  // inflando el contador de la cola. Se cuentan y se informan
  // (`sinMascota`), que es lo que de verdad se puede hacer con ellas:
  // alguien tiene que decidir si ese cliente tiene una mascota sin ficha o
  // si ya no es cliente.
  for (const c of aLaCola) {
    const doc = await db.query<{ origen_id: string }>(
      `SELECT cu.origen_id
         FROM vta_cargos cg JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
        WHERE cg.id = $1 AND cu.origen_sistema = 'digital_vet'`,
      [c.cargoId]
    );
    if (!doc.rowCount || !doc.rows[0].origen_id) continue;

    const ya = await db.query<{ id: string }>(
      `SELECT id FROM mig_pendientes
        WHERE tenant_id = $1 AND cola = 'aplicacion_por_asignar' AND origen_id = $2
        LIMIT 1`,
      [tenantId, doc.rows[0].origen_id]
    );
    if (ya.rowCount) continue;

    await db.query(
      `INSERT INTO mig_pendientes
         (tenant_id, cola, entidad, origen_id, detalle, candidatos, estado)
       VALUES ($1,'aplicacion_por_asignar','paciente',$2,$3,$4::jsonb,'pendiente')`,
      [
        tenantId,
        doc.rows[0].origen_id,
        `«${c.descripcion}» del ${c.fecha} (cliente ${c.cliente})`,
        JSON.stringify(
          c.mascotas.map((m) => ({ nombre: m.nombre, especie: "", pacienteId: m.pacienteId }))
        ),
      ]
    );
    resumen.encoladas += 1;
  }

  return resumen;
}

/**
 * Deshace la asignación entera.
 *
 * Existe porque la regla puede estar bien y el resultado mal: si Fiorela
 * encuentra que varias quedaron en la mascota equivocada, revertir tiene
 * que ser una orden y no una tarde de borrados a mano.
 */
export async function deshacerAsignacion(
  db: PoolClient,
  tenantId: string
): Promise<{ borradas: number }> {
  const r = await db.query(
    `DELETE FROM cuidados_preventivos
      WHERE tenant_id = $1
        AND id IN (SELECT cuidado_id FROM limpiezas_dentales_asignadas WHERE tenant_id = $1)`,
    [tenantId]
  );
  await db.query(`DELETE FROM limpiezas_dentales_asignadas WHERE tenant_id = $1`, [tenantId]);
  return { borradas: r.rowCount ?? 0 };
}
