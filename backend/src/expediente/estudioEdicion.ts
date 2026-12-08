import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// CORREGIR UN ESTUDIO YA CARGADO, CON SU HISTORIA
// ---------------------------------------------------------------------
//
// Caso real: dos ultrasonidos de Mikka (expediente 2168) quedaron
// cargados como «Hemograma», y uno con el laboratorio escrito
// «Ibeitar» en vez de «Albeitar». No había forma de arreglarlo.
//
// Lo que no se puede corregir se borra y se vuelve a cargar; ahí se
// pierde quién lo pidió, cuándo se tomó la muestra y el archivo. Por
// eso se corrige en su lugar, y cada campo que cambia deja su fila de
// historia con el valor anterior.
//
// ---------------------------------------------------------------------
// QUIÉN PUEDE CORREGIR
// ---------------------------------------------------------------------
//
// El médico que lo cargó y los administradores de la clínica. No
// cualquier médico: el estudio es parte de la historia clínica que
// alguien firmó, y que otro la reescriba sin ser el autor ni el
// responsable del expediente es lo que un colegio de veterinarios
// pregunta primero.
// ---------------------------------------------------------------------

/** Los campos que se pueden corregir, con el nombre que ve el usuario. */
export const CAMPOS_EDITABLES = {
  tipo_estudio: "Tipo de estudio",
  fecha_muestra: "Fecha de la muestra",
  es_externo: "Laboratorio externo",
  laboratorio: "Nombre del laboratorio",
  solicitado_por: "Médico que lo pidió",
  observaciones: "Observaciones",
} as const;

export type CampoEditable = keyof typeof CAMPOS_EDITABLES;

export interface CambiosDelEstudio {
  tipoEstudio?: string;
  fechaMuestra?: string | null;
  esExterno?: boolean;
  laboratorio?: string | null;
  solicitadoPor?: string | null;
  observaciones?: string | null;
}

interface FilaEstudio {
  id: string;
  tenant_id: string;
  paciente_id: string;
  tipo_estudio: string;
  fecha_muestra: string | null;
  es_externo: boolean;
  laboratorio: string | null;
  solicitado_por: string | null;
  observaciones: string | null;
  anulado_en: string | null;
}

export class EstudioNoEncontrado extends Error {}
export class EstudioAnulado extends Error {}
export class NoEsSuyo extends Error {}

async function leer(db: PoolClient, estudioId: string): Promise<FilaEstudio> {
  const r = await db.query<FilaEstudio>(
    `SELECT id, tenant_id, paciente_id, tipo_estudio, fecha_muestra::text AS fecha_muestra,
            es_externo, laboratorio, solicitado_por, observaciones, anulado_en
       FROM exp_estudios_lab WHERE id = $1`,
    [estudioId]
  );
  if (r.rowCount === 0) throw new EstudioNoEncontrado("Ese estudio no existe en esta clínica.");
  return r.rows[0];
}

/**
 * ¿Puede esta persona tocar este estudio?
 *
 * Se resuelve acá y no en la ruta para que editar, anular y cambiar los
 * adjuntos no puedan discrepar entre sí.
 */
function puedeTocar(estudio: FilaEstudio, personaId: string, esAdminClinica: boolean): boolean {
  return esAdminClinica || estudio.solicitado_por === personaId;
}

/** El texto que se guarda en la historia para cada campo. */
function comoTexto(campo: CampoEditable, valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (campo === "es_externo") return valor ? "externo" : "interno";
  return String(valor);
}

export interface ResultadoEdicion {
  cambios: Array<{ campo: string; etiqueta: string; antes: string | null; despues: string | null }>;
  /** Si el estudio pasó de laboratorio a imágenes o al revés. */
  cambioDePestana: boolean;
  esImagenAhora: boolean;
}

export async function editarEstudio(
  db: PoolClient,
  estudioId: string,
  cambios: CambiosDelEstudio,
  quien: { personaId: string; esAdminClinica: boolean }
): Promise<ResultadoEdicion> {
  const antes = await leer(db, estudioId);
  if (antes.anulado_en) {
    throw new EstudioAnulado("Un estudio anulado no se edita. Cargue uno nuevo.");
  }
  if (!puedeTocar(antes, quien.personaId, quien.esAdminClinica)) {
    throw new NoEsSuyo(
      "Solo el médico que cargó el estudio o un administrador de la clínica pueden corregirlo."
    );
  }

  // El tipo no puede quedar vacío: es lo único que identifica al
  // estudio en la lista y en el PDF.
  if (cambios.tipoEstudio !== undefined && !cambios.tipoEstudio.trim()) {
    throw new Error("Un estudio necesita su tipo (hemograma, ultrasonido, radiografía…).");
  }

  const nuevos: Partial<Record<CampoEditable, unknown>> = {};
  if (cambios.tipoEstudio !== undefined) {
    nuevos.tipo_estudio = cambios.tipoEstudio.trim().slice(0, 40);
  }
  if (cambios.fechaMuestra !== undefined) nuevos.fecha_muestra = cambios.fechaMuestra || null;
  if (cambios.esExterno !== undefined) nuevos.es_externo = cambios.esExterno;
  if (cambios.laboratorio !== undefined) {
    nuevos.laboratorio = cambios.laboratorio?.trim().slice(0, 120) || null;
  }
  if (cambios.solicitadoPor !== undefined) nuevos.solicitado_por = cambios.solicitadoPor || null;
  if (cambios.observaciones !== undefined) {
    nuevos.observaciones = cambios.observaciones?.trim() || null;
  }

  // UN ESTUDIO INTERNO NO TIENE LABORATORIO EXTERNO. Dejar el nombre
  // viejo colgando al desmarcar «externo» es el camino por el que la
  // lista termina diciendo «interno: Albeitar».
  const seraExterno =
    nuevos.es_externo !== undefined ? Boolean(nuevos.es_externo) : antes.es_externo;
  if (!seraExterno) nuevos.laboratorio = null;

  const aplicados: ResultadoEdicion["cambios"] = [];
  const sets: string[] = [];
  const valores: unknown[] = [estudioId];

  for (const [campo, valor] of Object.entries(nuevos) as Array<[CampoEditable, unknown]>) {
    const textoAntes = comoTexto(campo, (antes as unknown as Record<string, unknown>)[campo]);
    const textoDespues = comoTexto(campo, valor);
    if (textoAntes === textoDespues) continue;
    valores.push(valor);
    // `fecha_muestra` es date y `solicitado_por` uuid: sin el molde
    // explícito, Postgres no deduce el tipo de un parámetro que llega
    // como NULL.
    const molde = campo === "fecha_muestra" ? "::date" : campo === "solicitado_por" ? "::uuid" : "";
    sets.push(`${campo} = $${valores.length}${molde}`);
    aplicados.push({
      campo,
      etiqueta: CAMPOS_EDITABLES[campo],
      antes: textoAntes,
      despues: textoDespues,
    });
  }

  if (aplicados.length === 0) {
    const r = await db.query<{ imagen: boolean }>(
      `SELECT exp_es_estudio_de_imagen(tipo_estudio) AS imagen
         FROM exp_estudios_lab WHERE id = $1`,
      [estudioId]
    );
    return { cambios: [], cambioDePestana: false, esImagenAhora: r.rows[0].imagen };
  }

  const r = await db.query<{ imagen: boolean; antes_imagen: boolean }>(
    `UPDATE exp_estudios_lab SET ${sets.join(", ")}
      WHERE id = $1
      RETURNING exp_es_estudio_de_imagen(tipo_estudio) AS imagen,
                exp_es_estudio_de_imagen($${valores.length + 1}::text) AS antes_imagen`,
    [...valores, antes.tipo_estudio]
  );

  for (const c of aplicados) {
    await db.query(
      `INSERT INTO exp_estudios_cambios
         (tenant_id, estudio_id, campo, valor_antes, valor_despues, cambiado_por)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [antes.tenant_id, estudioId, c.campo, c.antes, c.despues, quien.personaId]
    );
  }

  const { imagen, antes_imagen } = r.rows[0];
  return { cambios: aplicados, cambioDePestana: imagen !== antes_imagen, esImagenAhora: imagen };
}

/**
 * ANULAR: la fila queda, deja de contar y dice por qué.
 *
 * Borrarla de verdad deja un hueco que nadie puede explicar después —
 * y si alguien ya la vio y decidió algo con ella, el hueco es el
 * problema, no el dato equivocado—.
 */
export async function anularEstudio(
  db: PoolClient,
  estudioId: string,
  motivo: string,
  quien: { personaId: string; esAdminClinica: boolean }
): Promise<void> {
  if (!motivo?.trim()) {
    throw new Error("Para anular un estudio hace falta decir por qué.");
  }
  const estudio = await leer(db, estudioId);
  if (estudio.anulado_en) return; // ya estaba: anular dos veces no es un error
  if (!puedeTocar(estudio, quien.personaId, quien.esAdminClinica)) {
    throw new NoEsSuyo(
      "Solo el médico que cargó el estudio o un administrador de la clínica pueden anularlo."
    );
  }
  await db.query(
    `UPDATE exp_estudios_lab
        SET anulado_en = now(), anulado_por = $2, anulacion_motivo = $3
      WHERE id = $1`,
    [estudioId, quien.personaId, motivo.trim()]
  );
  await db.query(
    `INSERT INTO exp_estudios_cambios
       (tenant_id, estudio_id, campo, valor_antes, valor_despues, cambiado_por)
     VALUES ($1,$2,'anulado',NULL,$3,$4)`,
    [estudio.tenant_id, estudioId, motivo.trim(), quien.personaId]
  );
}

export interface CambioDelEstudio {
  campo: string;
  etiqueta: string;
  valor_antes: string | null;
  valor_despues: string | null;
  cambiado_en: string;
  quien: string | null;
}

export async function historialDelEstudio(
  db: PoolClient,
  estudioId: string
): Promise<CambioDelEstudio[]> {
  const r = await db.query<CambioDelEstudio>(
    `SELECT c.campo, c.valor_antes, c.valor_despues, c.cambiado_en, per.nombre AS quien
       FROM exp_estudios_cambios c
       LEFT JOIN personas per ON per.id = c.cambiado_por
      WHERE c.estudio_id = $1
      ORDER BY c.cambiado_en DESC`,
    [estudioId]
  );
  return r.rows.map((c) => ({
    ...c,
    etiqueta:
      c.campo === "anulado"
        ? "Anulado"
        : c.campo === "adjunto"
          ? "Archivos adjuntos"
          : (CAMPOS_EDITABLES[c.campo as CampoEditable] ?? c.campo),
  }));
}

/**
 * Quitar un adjunto del estudio.
 *
 * El archivo se desprende del estudio y no se borra del almacenamiento:
 * puede estar también en un caso o en la línea de tiempo del paciente,
 * y borrarlo ahí sería borrar algo que esta pantalla no mostró.
 */
export async function quitarAdjunto(
  db: PoolClient,
  estudioId: string,
  archivoId: string,
  quien: { personaId: string; esAdminClinica: boolean }
): Promise<void> {
  const estudio = await leer(db, estudioId);
  if (!puedeTocar(estudio, quien.personaId, quien.esAdminClinica)) {
    throw new NoEsSuyo(
      "Solo el médico que cargó el estudio o un administrador pueden tocar sus archivos."
    );
  }
  const r = await db.query<{ nombre_archivo: string }>(
    `UPDATE archivos SET estudio_lab_id = NULL
      WHERE id = $1 AND estudio_lab_id = $2
      RETURNING nombre_archivo`,
    [archivoId, estudioId]
  );
  if (r.rowCount === 0) return;
  // NO HAY UN «INFORME PRINCIPAL» QUE SOLTAR. La migración 101 tenía
  // `exp_estudios_lab.archivo_id` para un único archivo y la 123 la
  // quitó al pasar a «uno o varios»: los adjuntos cuelgan solo de
  // `archivos.estudio_lab_id`. Escribirla acá rompía la operación
  // entera con «column archivo_id does not exist».
  await db.query(
    `INSERT INTO exp_estudios_cambios
       (tenant_id, estudio_id, campo, valor_antes, valor_despues, cambiado_por)
     VALUES ($1,$2,'adjunto',$3,NULL,$4)`,
    [estudio.tenant_id, estudioId, r.rows[0].nombre_archivo, quien.personaId]
  );
}

/** Dejar constancia de que se agregó un archivo (lo sube `archivos.routes`). */
export async function anotarAdjuntoAgregado(
  db: PoolClient,
  tenantId: string,
  estudioId: string,
  nombreArchivo: string,
  personaId: string
): Promise<void> {
  await db.query(
    `INSERT INTO exp_estudios_cambios
       (tenant_id, estudio_id, campo, valor_antes, valor_despues, cambiado_por)
     VALUES ($1,$2,'adjunto',NULL,$3,$4)`,
    [tenantId, estudioId, nombreArchivo, personaId]
  );
}
