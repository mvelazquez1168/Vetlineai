import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA RECETA Y LAS DOSIS DEL DÍA — fase 2, punto 3.
//
// ---------------------------------------------------------------------
// LOS HORARIOS LOS PROPONE LA CLÍNICA Y LOS MUEVE EL CLIENTE
// ---------------------------------------------------------------------
//
// «Cada 8 horas» no es un horario: es una regla. La clínica la convierte
// en 8:00, 16:00 y 24:00 —que es lo que `exp_catalogos_clinicos` ya sabe,
// porque ahí está la columna `horas` de cada frecuencia— y en esa casa
// se dan a las 7, las 15 y las 23. Por eso los horarios son filas y el
// cliente los puede mover de a uno.
//
// LA PROPUESTA ARRANCA A LAS 8:00 y reparte el día. No a medianoche: una
// pauta de cada 12 horas que empiece a las 0:00 le pide al dueño que se
// levante a dar una pastilla, y nadie lo hace. Arrancando a las 8, cada
// 12 da 8:00 y 20:00, que es lo que una persona hace de verdad.
//
// ---------------------------------------------------------------------
// LAS TOMAS SE GUARDAN POR (HORARIO, DÍA)
// ---------------------------------------------------------------------
//
// No «la dosis 14 de 21». Si el dueño se saltea un día, un contador
// correría la numeración de todas las siguientes y el día 20 diría 19.
// Con (horario, día) no hay nada que correr: el martes a las 8 se dio o
// no se dio.
// ---------------------------------------------------------------------

/** La hora a la que arranca una pauta, en el reloj de una persona. */
const HORA_DE_INICIO = 8;

export interface Horario {
  id: string;
  hora: string;
  /** `true` si ya se marcó para el día que se preguntó. */
  dada: boolean;
}

export interface LineaDeReceta {
  itemId: string;
  medicamento: string;
  dosis: string | null;
  via: string | null;
  frecuencia: string | null;
  duracion: string | null;
  indicaciones: string | null;
  /** Qué día del tratamiento es hoy, y de cuántos. `null` si no se sabe. */
  dia: number | null;
  dias: number | null;
  horarios: Horario[];
}

export interface RecetaDelCliente {
  id: string;
  atencionId: string | null;
  pacienteId: string;
  emitidaEn: string | null;
  /** `true` mientras el tratamiento está en curso. */
  vigente: boolean;
  recordarDosis: boolean;
  instrucciones: string | null;
  lineas: LineaDeReceta[];
}

/**
 * Las horas que propone la clínica para una frecuencia.
 *
 * Devuelve `[]` cuando la frecuencia no se puede repartir —«según
 * necesidad», «dosis única»—: ahí no hay horario que proponer, y
 * inventar uno sería peor que no mostrar ninguno.
 */
export function horasPropuestas(horasEntreDosis: number | null): string[] {
  if (!horasEntreDosis || horasEntreDosis <= 0 || horasEntreDosis > 24) return [];
  const cuantas = Math.round(24 / horasEntreDosis);
  if (cuantas < 1 || cuantas > 8) return [];
  const salida: string[] = [];
  for (let i = 0; i < cuantas; i++) {
    const h = (HORA_DE_INICIO + i * horasEntreDosis) % 24;
    salida.push(`${String(Math.floor(h)).padStart(2, "0")}:00`);
  }
  return salida.sort();
}

/**
 * Crea los horarios propuestos de una receta recién emitida.
 *
 * Idempotente por el `UNIQUE (receta_item_id, hora)`: volver a llamarla
 * no duplica nada **y no pisa lo que el cliente movió**, que es lo que
 * importa. Si el cliente cambió las 8:00 por las 7:00, una segunda
 * corrida agregaría las 8:00 de vuelta — por eso solo propone cuando la
 * línea todavía no tiene ningún horario.
 */
export async function proponerHorarios(
  db: PoolClient,
  tenantId: string,
  recetaId: string
): Promise<number> {
  const items = await db.query<{ id: string; horas: string | null }>(
    `SELECT ri.id,
            (SELECT c.horas FROM exp_catalogos_clinicos c
              WHERE c.tipo = 'frecuencia' AND c.codigo = ri.frecuencia_codigo
                AND (c.tenant_id IS NULL OR c.tenant_id = $2)
              ORDER BY c.tenant_id NULLS LAST LIMIT 1) AS horas
       FROM receta_items ri
      WHERE ri.receta_id = $1
        AND NOT EXISTS (SELECT 1 FROM app_cli_dosis_horarios h WHERE h.receta_item_id = ri.id)
      ORDER BY ri.orden`,
    [recetaId, tenantId]
  );
  let creados = 0;
  for (const it of items.rows) {
    const horas = horasPropuestas(it.horas === null ? null : Number(it.horas));
    for (let i = 0; i < horas.length; i++) {
      await db.query(
        `INSERT INTO app_cli_dosis_horarios (tenant_id, receta_item_id, hora, orden)
         VALUES ($1, $2, $3::time, $4)
         ON CONFLICT (receta_item_id, hora) DO NOTHING`,
        [tenantId, it.id, horas[i], i]
      );
      creados += 1;
    }
  }
  return creados;
}

/**
 * Mueve un horario. Lo hace el cliente desde su app.
 *
 * Devuelve `false` si ese horario no es de una receta de este cliente:
 * el mismo criterio que la ficha, sin decir si existe.
 */
export async function moverHorario(
  db: PoolClient,
  propietarioId: string,
  horarioId: string,
  hora: string
): Promise<boolean> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return false;
  const r = await db.query(
    `UPDATE app_cli_dosis_horarios h
        SET hora = $3::time
      WHERE h.id = $2
        AND EXISTS (
          SELECT 1 FROM receta_items ri
            JOIN recetas r ON r.id = ri.receta_id
            JOIN pacientes pa ON pa.id = r.paciente_id
           WHERE ri.id = h.receta_item_id AND pa.propietario_id = $1
        )`,
    [propietarioId, horarioId, hora]
  );
  return (r.rowCount ?? 0) > 0;
}

export async function marcarDosis(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  horarioId: string,
  dia: string,
  dada: boolean
): Promise<boolean> {
  const suyo = await db.query(
    `SELECT 1 FROM app_cli_dosis_horarios h
       JOIN receta_items ri ON ri.id = h.receta_item_id
       JOIN recetas r ON r.id = ri.receta_id
       JOIN pacientes pa ON pa.id = r.paciente_id
      WHERE h.id = $1 AND pa.propietario_id = $2`,
    [horarioId, propietarioId]
  );
  if (suyo.rows.length === 0) return false;

  if (dada) {
    await db.query(
      `INSERT INTO app_cli_dosis_tomas (tenant_id, horario_id, dia)
       VALUES ($1, $2, $3::date) ON CONFLICT (horario_id, dia) DO NOTHING`,
      [tenantId, horarioId, dia]
    );
  } else {
    // DESMARCAR SE PUEDE, y tiene que poderse: el dedo se va solo en un
    // teléfono, y una dosis marcada por error que no se pueda corregir
    // hace que el cliente deje de usar la lista.
    await db.query(`DELETE FROM app_cli_dosis_tomas WHERE horario_id = $1 AND dia = $2::date`, [
      horarioId,
      dia,
    ]);
  }
  return true;
}

interface FilaDeItem {
  receta_id: string;
  atencion_id: string | null;
  paciente_id: string;
  emitido_en: string | null;
  recordar_dosis: boolean;
  instrucciones: string | null;
  item_id: string;
  medicamento: string | null;
  dosis: string | null;
  via: string | null;
  frecuencia: string | null;
  duracion_cantidad: number | null;
  duracion_unidad: string | null;
  indicaciones: string | null;
}

/** Los días que dura un tratamiento, o `null` si no se puede saber. */
function diasDeTratamiento(cantidad: number | null, unidad: string | null): number | null {
  if (!cantidad || cantidad <= 0 || !unidad) return null;
  if (unidad === "dias") return cantidad;
  if (unidad === "semanas") return cantidad * 7;
  if (unidad === "meses") return cantidad * 30;
  return null;
}

function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde.slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${hasta}T12:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Las recetas de una mascota, tal como las ve el cliente.
 *
 * SOLO LAS DE UNA ATENCIÓN CON INFORME PUBLICADO. El punto 3 dice «la
 * receta emitida de la atención **se publica con la atención**»: la
 * receta no tiene su propio interruptor, cuelga del informe de su
 * visita. Una receta de una atención que el médico retuvo no se ve, que
 * es lo correcto — si decidió dar la noticia en persona, el tratamiento
 * es parte de esa conversación.
 */
/**
 * El código de la unidad de duración, como se le dice a una persona.
 *
 * Lo que no esté en la tabla se devuelve tal cual: una unidad nueva
 * saldrá fea, no rota, y eso se ve y se arregla.
 */
function enPalabras(unidad: string, cantidad: number): string {
  const uno = cantidad === 1;
  const tabla: Record<string, [string, string]> = {
    dias: ["día", "días"],
    semanas: ["semana", "semanas"],
    meses: ["mes", "meses"],
    horas: ["hora", "horas"],
    aplicaciones: ["aplicación", "aplicaciones"],
    dosis: ["dosis", "dosis"],
  };
  const par = tabla[unidad.toLowerCase()];
  return par ? (uno ? par[0] : par[1]) : unidad;
}

export async function recetasDelCliente(
  db: PoolClient,
  propietarioId: string,
  pacienteId: string,
  hoy: string
): Promise<RecetaDelCliente[]> {
  const r = await db.query<FilaDeItem>(
    `SELECT r.id AS receta_id, r.atencion_id, r.paciente_id, r.emitido_en::text,
            r.recordar_dosis, r.instrucciones_propietario AS instrucciones,
            ri.id AS item_id,
            COALESCE(ri.nombre_impreso, m.nombre, ri.texto_libre) AS medicamento,
            ri.dosis, ri.via_administracion AS via, ri.frecuencia,
            ri.duracion_cantidad, ri.duracion_unidad, ri.indicaciones
       FROM recetas r
       JOIN pacientes pa ON pa.id = r.paciente_id
       JOIN receta_items ri ON ri.receta_id = r.id
       LEFT JOIN medicamentos m ON m.id = ri.medicamento_id
      WHERE pa.propietario_id = $1
        AND r.paciente_id = $2
        AND r.estado = 'emitida'
        -- LA PUERTA: la atención de esta receta tiene su informe
        -- publicado. Sin esto, una receta de una visita retenida se
        -- vería igual.
        AND EXISTS (
          SELECT 1 FROM app_cli_informes i
            JOIN app_cli_publicaciones p
              ON p.tipo = 'informe' AND p.referencia_id = i.id AND p.estado = 'publicado'
           WHERE i.atencion_id = r.atencion_id
        )
      ORDER BY r.emitido_en DESC, ri.orden`,
    [propietarioId, pacienteId]
  );

  const horarios = await db.query<{
    id: string;
    receta_item_id: string;
    hora: string;
    dada: boolean;
  }>(
    `SELECT h.id, h.receta_item_id, to_char(h.hora, 'HH24:MI') AS hora,
            EXISTS (SELECT 1 FROM app_cli_dosis_tomas t
                     WHERE t.horario_id = h.id AND t.dia = $2::date) AS dada
       FROM app_cli_dosis_horarios h
       JOIN receta_items ri ON ri.id = h.receta_item_id
       JOIN recetas r ON r.id = ri.receta_id
       JOIN pacientes pa ON pa.id = r.paciente_id
      WHERE pa.propietario_id = $1 AND r.paciente_id = $3
      ORDER BY h.hora`,
    [propietarioId, hoy, pacienteId]
  );
  const porItem = new Map<string, Horario[]>();
  for (const h of horarios.rows) {
    const lista = porItem.get(h.receta_item_id) ?? [];
    lista.push({ id: h.id, hora: h.hora, dada: h.dada });
    porItem.set(h.receta_item_id, lista);
  }

  const recetas = new Map<string, RecetaDelCliente>();
  for (const f of r.rows) {
    let receta = recetas.get(f.receta_id);
    if (!receta) {
      receta = {
        id: f.receta_id,
        atencionId: f.atencion_id,
        pacienteId: f.paciente_id,
        emitidaEn: f.emitido_en,
        vigente: false,
        recordarDosis: f.recordar_dosis,
        instrucciones: f.instrucciones,
        lineas: [],
      };
      recetas.set(f.receta_id, receta);
    }
    const dias = diasDeTratamiento(f.duracion_cantidad, f.duracion_unidad);
    const transcurridos = f.emitido_en ? diasEntre(f.emitido_en, hoy) + 1 : null;
    const dia = transcurridos !== null && transcurridos >= 1 ? transcurridos : null;
    receta.lineas.push({
      itemId: f.item_id,
      medicamento: f.medicamento ?? "Medicamento",
      dosis: f.dosis,
      via: f.via,
      frecuencia: f.frecuencia,
      // LA UNIDAD SE TRADUCE, no se pega tal cual. `duracion_unidad`
      // guarda el código del catálogo —`dias`, sin tilde, porque es un
      // identificador— y pegarlo en la frase le mostraba al cliente
      // «5 dias». El verificador de ortografía no lo ve porque el texto
      // no está en el código: sale de la base.
      duracion:
        f.duracion_cantidad && f.duracion_unidad
          ? `${f.duracion_cantidad} ${enPalabras(f.duracion_unidad, f.duracion_cantidad)}`
          : null,
      indicaciones: f.indicaciones,
      dia: dias !== null && dia !== null ? Math.min(dia, dias) : dia,
      dias,
      horarios: porItem.get(f.item_id) ?? [],
    });
    // VIGENTE = alguna línea todavía en curso. Una receta con una línea
    // de 7 días y otra de 30 sigue vigente el día 10.
    if (receta.lineas.some((l) => l.dias === null || (l.dia !== null && l.dia <= l.dias))) {
      receta.vigente = true;
    }
  }
  return [...recetas.values()];
}

export interface DosisDeHoy {
  horarioId: string;
  hora: string;
  medicamento: string;
  dosis: string | null;
  pacienteId: string;
  pacienteNombre: string;
  dada: boolean;
}

/**
 * Las dosis de HOY de todas las mascotas de un cliente.
 *
 * Es lo que la tarjeta de Inicio muestra y lo que el recordatorio por
 * correo manda. Una sola consulta para los dos, por lo mismo de siempre:
 * si fueran dos, el correo y la pantalla podrían decir cosas distintas.
 */
export async function dosisDeHoy(
  db: PoolClient,
  propietarioId: string,
  hoy: string
): Promise<DosisDeHoy[]> {
  const r = await db.query<{
    horario_id: string;
    hora: string;
    medicamento: string | null;
    dosis: string | null;
    paciente_id: string;
    paciente: string;
    dada: boolean;
  }>(
    `SELECT h.id AS horario_id, to_char(h.hora, 'HH24:MI') AS hora,
            COALESCE(ri.nombre_impreso, m.nombre, ri.texto_libre) AS medicamento,
            ri.dosis, pa.id AS paciente_id, pa.nombre AS paciente,
            EXISTS (SELECT 1 FROM app_cli_dosis_tomas t
                     WHERE t.horario_id = h.id AND t.dia = $2::date) AS dada
       FROM app_cli_dosis_horarios h
       JOIN receta_items ri ON ri.id = h.receta_item_id
       JOIN recetas r ON r.id = ri.receta_id
       JOIN pacientes pa ON pa.id = r.paciente_id
       LEFT JOIN medicamentos m ON m.id = ri.medicamento_id
      WHERE pa.propietario_id = $1
        AND pa.estado = 'activo'
        AND r.estado = 'emitida'
        AND EXISTS (
          SELECT 1 FROM app_cli_informes i
            JOIN app_cli_publicaciones p
              ON p.tipo = 'informe' AND p.referencia_id = i.id AND p.estado = 'publicado'
           WHERE i.atencion_id = r.atencion_id
        )
        -- TODAVÍA EN CURSO. Sin esto, un tratamiento de 7 días seguiría
        -- pidiendo dosis para siempre.
        AND (
          ri.duracion_cantidad IS NULL OR ri.duracion_unidad IS NULL
          OR r.emitido_en::date + (
               ri.duracion_cantidad * CASE ri.duracion_unidad
                 WHEN 'dias' THEN 1 WHEN 'semanas' THEN 7 WHEN 'meses' THEN 30 ELSE 1 END
             ) * interval '1 day' >= $2::date
        )
      ORDER BY h.hora, pa.nombre`,
    [propietarioId, hoy]
  );
  return r.rows.map((f) => ({
    horarioId: f.horario_id,
    hora: f.hora,
    medicamento: f.medicamento ?? "Medicamento",
    dosis: f.dosis,
    pacienteId: f.paciente_id,
    pacienteNombre: f.paciente,
    dada: f.dada,
  }));
}

/** Enciende o apaga los recordatorios de una receta. Lo hace el cliente. */
export async function cambiarRecordatorio(
  db: PoolClient,
  propietarioId: string,
  recetaId: string,
  activo: boolean
): Promise<boolean> {
  const r = await db.query(
    `UPDATE recetas SET recordar_dosis = $3
      WHERE id = $2
        AND EXISTS (SELECT 1 FROM pacientes pa
                     WHERE pa.id = recetas.paciente_id AND pa.propietario_id = $1)`,
    [propietarioId, recetaId, activo]
  );
  return (r.rowCount ?? 0) > 0;
}
