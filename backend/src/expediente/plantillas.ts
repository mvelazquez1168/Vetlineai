import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LAS PLANTILLAS DEL EXAMEN POR SISTEMAS, EDITABLES POR LA CLÍNICA
// ---------------------------------------------------------------------
//
// Cierra el D-041: seis de los doce tipos de consulta de Medicavet
// --gastro entre ellos-- usan la lista de «consulta general», y la
// clínica no tenía forma de cambiarlo. El modelo existía desde la
// migración 105 y el vínculo motivo → plantilla desde la 321; lo que no
// había era pantalla ni escritura.
//
// ---------------------------------------------------------------------
// DOS REGLAS QUE MANDAN SOBRE TODO LO DEMÁS
// ---------------------------------------------------------------------
//
//   1. **Las plantillas de la plataforma no se tocan.** Se ven desde
//      todas las clínicas y son el punto de partida. Para cambiar una,
//      se duplica: la copia nace con el `tenant_id` de la clínica. Lo
//      impone la RLS (migración 328), no solo este archivo.
//
//   2. **Editar una plantilla NO cambia las atenciones ya registradas.**
//      El examen vive en `exp_examen_sistemas`, fila por atención, desde
//      que se siembra. La plantilla solo decide qué se siembra de ahora
//      en más. Una consulta de ayer con trece sistemas sigue con esos
//      trece aunque hoy la plantilla tenga cinco: lo contrario sería
//      reescribir un expediente.
// ---------------------------------------------------------------------

export class PlantillaInvalida extends Error {}

export interface PlantillaEnLista {
  id: string;
  nombre: string;
  /** `true` si es de la plataforma: se ve, no se edita. */
  deVetline: boolean;
  tipoConsulta: string;
  sistemas: string[];
  /** Qué motivos de consulta la usan hoy, con su etiqueta. */
  motivos: Array<{ codigo: string; etiqueta: string }>;
  /** De qué plantilla es copia, si se creó duplicando. */
  copiadaDe: string | null;
  activo: boolean;
}

/**
 * Las plantillas que esta clínica puede usar: las suyas y las de la
 * plataforma, con los motivos que las usan.
 *
 * Las propias primero: son las que la clínica mantiene. Las de Vetline
 * quedan abajo, de referencia.
 */
export async function listarPlantillas(
  db: PoolClient,
  tenantId: string
): Promise<PlantillaEnLista[]> {
  const r = await db.query<{
    id: string;
    nombre: string;
    de_vetline: boolean;
    tipo_consulta: string;
    sistemas: string[];
    copiada_de: string | null;
    activo: boolean;
    motivos: Array<{ codigo: string; etiqueta: string }> | null;
  }>(
    `SELECT p.id, p.nombre, (p.tenant_id IS NULL) AS de_vetline, p.tipo_consulta,
            p.sistemas, p.activo,
            orig.nombre AS copiada_de,
            -- LOS MOTIVOS QUE LA USAN, de ESTA clínica. El mismo
            -- agregado de la pantalla: sin esto, borrar una plantilla es
            -- una sorpresa.
            (SELECT json_agg(json_build_object('codigo', c.codigo, 'etiqueta', c.etiqueta)
                             ORDER BY c.orden, c.etiqueta)
               FROM exp_catalogos_clinicos c
              WHERE c.tipo = 'motivo_consulta'
                AND c.plantilla_id = p.id
                AND c.tenant_id = $1
                AND c.activo) AS motivos
       FROM exp_plantillas_atencion p
       LEFT JOIN exp_plantillas_atencion orig ON orig.id = p.copiada_de_id
      WHERE p.tenant_id = $1 OR p.tenant_id IS NULL
      ORDER BY (p.tenant_id IS NULL), lower(p.nombre)`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    deVetline: f.de_vetline,
    tipoConsulta: f.tipo_consulta,
    sistemas: f.sistemas ?? [],
    motivos: f.motivos ?? [],
    copiadaDe: f.copiada_de,
    activo: f.activo,
  }));
}

/** Los sistemas, limpios: sin vacíos, sin repetidos y en el orden dado. */
function sistemasLimpios(sistemas: unknown): string[] {
  if (!Array.isArray(sistemas)) {
    throw new PlantillaInvalida("La plantilla necesita su lista de sistemas.");
  }
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const s of sistemas) {
    const t = String(s ?? "").trim();
    if (t === "") continue;
    // REPETIDO NO ENTRA: `exp_examen_sistemas` tiene UNIQUE (atencion_id,
    // sistema), así que dos «Cardiovascular» en la misma plantilla harían
    // fallar el sembrado de la atención entera.
    const clave = t.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(t);
  }
  if (salida.length === 0) {
    throw new PlantillaInvalida(
      "Una plantilla sin ningún sistema dejaría el examen vacío. Agregue al menos uno."
    );
  }
  if (salida.length > 40) {
    throw new PlantillaInvalida(
      `${salida.length} sistemas es una lista que nadie va a completar en consulta. El máximo es 40.`
    );
  }
  return salida;
}

/** Crea una plantilla propia de la clínica. */
export async function crearPlantilla(
  db: PoolClient,
  tenantId: string,
  datos: { nombre: string; sistemas: unknown; copiadaDeId?: string | null }
): Promise<{ id: string }> {
  const nombre = String(datos.nombre ?? "").trim();
  if (nombre === "") throw new PlantillaInvalida("La plantilla necesita un nombre.");
  const sistemas = sistemasLimpios(datos.sistemas);

  // EL `tipo_consulta` NO SE PIDE. Era la llave vieja --antes de la 321
  // la plantilla se buscaba por el código del motivo-- y hoy el vínculo
  // es `exp_catalogos_clinicos.plantilla_id`. Pedirlo sería pedir un dato
  // que ya no decide nada. La columna es NOT NULL, así que se guarda un
  // código derivado del nombre, y queda dicho acá que es un residuo.
  const codigo = nombre
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);

  try {
    const r = await db.query<{ id: string }>(
      `INSERT INTO exp_plantillas_atencion
         (tenant_id, tipo_consulta, nombre, sistemas, copiada_de_id, actualizado_en)
       VALUES ($1, $2, $3, $4::text[], $5, now())
       RETURNING id`,
      [tenantId, codigo || "propia", nombre, sistemas, datos.copiadaDeId ?? null]
    );
    return r.rows[0];
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new PlantillaInvalida(`Esta clínica ya tiene una plantilla llamada «${nombre}».`);
    }
    throw err;
  }
}

/**
 * Duplica una plantilla —propia o de la plataforma— como copia editable.
 *
 * La original no se toca, y eso es el punto: una clínica que quiere
 * cambiar la lista de «Consulta general» no puede cambiársela a las
 * demás.
 */
export async function duplicarPlantilla(
  db: PoolClient,
  tenantId: string,
  plantillaId: string,
  nombreNuevo?: string
): Promise<{ id: string }> {
  const r = await db.query<{ nombre: string; sistemas: string[] }>(
    `SELECT nombre, sistemas FROM exp_plantillas_atencion
      WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
    [plantillaId, tenantId]
  );
  if (r.rows.length === 0) throw new PlantillaInvalida("Esa plantilla no existe.");

  // EL NOMBRE DE LA COPIA DICE QUE ES UNA COPIA, y si ese ya existe se
  // numera: «Consulta general (copia)», «(copia 2)». Fallar con «ese
  // nombre ya está» al apretar «Duplicar» sería hacerle resolver a la
  // persona un problema que el sistema puede resolver solo.
  const base = (nombreNuevo ?? `${r.rows[0].nombre} (copia)`).trim();
  let nombre = base;
  for (let i = 2; i < 30; i += 1) {
    const existe = await db.query(
      `SELECT 1 FROM exp_plantillas_atencion
        WHERE tenant_id = $1 AND lower(nombre) = lower($2)`,
      [tenantId, nombre]
    );
    if (existe.rows.length === 0) break;
    nombre = `${base.replace(/\s*\(copia( \d+)?\)$/, "")} (copia ${i})`;
  }

  return crearPlantilla(db, tenantId, {
    nombre,
    sistemas: r.rows[0].sistemas,
    copiadaDeId: plantillaId,
  });
}

/** Cambia el nombre o los sistemas de una plantilla PROPIA. */
export async function editarPlantilla(
  db: PoolClient,
  tenantId: string,
  plantillaId: string,
  datos: { nombre?: string; sistemas?: unknown; activo?: boolean }
): Promise<{ id: string }> {
  const actual = await db.query<{ tenant_id: string | null; nombre: string }>(
    `SELECT tenant_id, nombre FROM exp_plantillas_atencion WHERE id = $1`,
    [plantillaId]
  );
  if (actual.rows.length === 0) throw new PlantillaInvalida("Esa plantilla no existe.");
  if (actual.rows[0].tenant_id === null) {
    throw new PlantillaInvalida(
      `«${actual.rows[0].nombre}» es una plantilla de Vetline y la usan todas las clínicas. ` +
        `Use «Duplicar» y edite su copia.`
    );
  }

  const campos: string[] = [];
  const valores: unknown[] = [plantillaId, tenantId];
  if (datos.nombre !== undefined) {
    const nombre = String(datos.nombre).trim();
    if (nombre === "") throw new PlantillaInvalida("La plantilla necesita un nombre.");
    valores.push(nombre);
    campos.push(`nombre = $${valores.length}`);
  }
  if (datos.sistemas !== undefined) {
    valores.push(sistemasLimpios(datos.sistemas));
    campos.push(`sistemas = $${valores.length}::text[]`);
  }
  if (datos.activo !== undefined) {
    valores.push(datos.activo);
    campos.push(`activo = $${valores.length}`);
  }
  if (campos.length === 0) throw new PlantillaInvalida("No llegó nada que cambiar.");
  campos.push("actualizado_en = now()");

  try {
    const r = await db.query<{ id: string }>(
      `UPDATE exp_plantillas_atencion SET ${campos.join(", ")}
        WHERE id = $1 AND tenant_id = $2
        RETURNING id`,
      valores
    );
    if (r.rows.length === 0) throw new PlantillaInvalida("Esa plantilla no es de esta clínica.");
    return r.rows[0];
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new PlantillaInvalida("Esta clínica ya tiene otra plantilla con ese nombre.");
    }
    throw err;
  }
}

/**
 * Borra una plantilla propia que ningún motivo use.
 *
 * Si la usa alguno, NO se borra y se dice cuáles: borrarla dejaría esos
 * motivos sin examen por sistemas, y eso se descubre en consulta.
 */
export async function borrarPlantilla(
  db: PoolClient,
  tenantId: string,
  plantillaId: string
): Promise<{ borrada: true }> {
  const actual = await db.query<{ tenant_id: string | null; nombre: string }>(
    `SELECT tenant_id, nombre FROM exp_plantillas_atencion WHERE id = $1`,
    [plantillaId]
  );
  if (actual.rows.length === 0) throw new PlantillaInvalida("Esa plantilla no existe.");
  if (actual.rows[0].tenant_id === null) {
    throw new PlantillaInvalida(
      `«${actual.rows[0].nombre}» es de Vetline: no se puede borrar desde una clínica.`
    );
  }

  const usos = await db.query<{ etiqueta: string }>(
    `SELECT etiqueta FROM exp_catalogos_clinicos
      WHERE tipo = 'motivo_consulta' AND plantilla_id = $1 AND tenant_id = $2 AND activo
      ORDER BY etiqueta`,
    [plantillaId, tenantId]
  );
  if (usos.rows.length > 0) {
    const nombres = usos.rows.map((u) => `«${u.etiqueta}»`).join(", ");
    throw new PlantillaInvalida(
      `${usos.rows.length} tipo(s) de atención la usan (${nombres}). ` +
        `Asígneles otra plantilla antes de borrarla.`
    );
  }

  const r = await db.query(
    `DELETE FROM exp_plantillas_atencion WHERE id = $1 AND tenant_id = $2`,
    [plantillaId, tenantId]
  );
  if (r.rowCount === 0) throw new PlantillaInvalida("Esa plantilla no es de esta clínica.");
  return { borrada: true };
}

/**
 * Qué plantilla usa cada tipo de atención, para la pantalla.
 *
 * Son los motivos de consulta del catálogo de la clínica, que es donde
 * vive el «tipo de atención» desde el prompt 07c.
 */
export async function motivosConSuPlantilla(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string; codigo: string; etiqueta: string; plantillaId: string | null; plantilla: string | null }>> {
  const r = await db.query<{
    id: string;
    codigo: string;
    etiqueta: string;
    plantilla_id: string | null;
    plantilla: string | null;
  }>(
    `SELECT c.id, c.codigo, c.etiqueta, c.plantilla_id, p.nombre AS plantilla
       FROM exp_catalogos_clinicos c
       LEFT JOIN exp_plantillas_atencion p ON p.id = c.plantilla_id
      WHERE c.tipo = 'motivo_consulta' AND c.tenant_id = $1 AND c.activo
      ORDER BY c.orden, c.etiqueta`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    etiqueta: f.etiqueta,
    plantillaId: f.plantilla_id,
    plantilla: f.plantilla,
  }));
}

/**
 * Le asigna una plantilla a un tipo de atención.
 *
 * SOLO AFECTA A LO QUE VIENE: las atenciones ya registradas conservan
 * los sistemas con que se registraron, y una que esté abierta sin examen
 * sembrado tomará la plantilla nueva al abrirse. Eso no es un efecto
 * secundario: es la regla 2 de este archivo.
 */
export async function asignarPlantillaAMotivo(
  db: PoolClient,
  tenantId: string,
  motivoId: string,
  plantillaId: string
): Promise<{ motivoId: string; plantillaId: string }> {
  const p = await db.query(
    `SELECT 1 FROM exp_plantillas_atencion
      WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL) AND activo`,
    [plantillaId, tenantId]
  );
  if (p.rows.length === 0) {
    throw new PlantillaInvalida("Esa plantilla no existe o está desactivada.");
  }
  const r = await db.query(
    `UPDATE exp_catalogos_clinicos SET plantilla_id = $3
      WHERE id = $1 AND tenant_id = $2 AND tipo = 'motivo_consulta'`,
    [motivoId, tenantId, plantillaId]
  );
  if (r.rowCount === 0) throw new PlantillaInvalida("Ese tipo de atención no existe en esta clínica.");
  return { motivoId, plantillaId };
}
