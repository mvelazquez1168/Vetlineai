import crypto from "crypto";
import { PoolClient } from "pg";
import { almacenamientoPrivado } from "../almacenamiento";

// ---------------------------------------------------------------------
// LA FOTO DE UN PACIENTE: UNA SOLA, PARA LOS DOS LADOS
// ---------------------------------------------------------------------
//
// La misma foto la cambian el cliente desde su app y la clínica desde la
// web. Es **un solo objeto en el almacenamiento y una sola columna**
// (`pacientes.foto_clave`): si la cambia la clínica, el cliente la ve en
// la app, y al revés. No hay copia que sincronizar.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTAS REGLAS VIVEN ACÁ Y NO EN CADA RUTA
// ---------------------------------------------------------------------
//
// El tope de tamaño, los formatos aceptados, la forma de la llave y el
// borrado de la foto anterior estaban escritos dentro de la ruta de la
// app. Al agregar la ruta de la clínica, la alternativa era copiarlos —y
// entonces un día la app aceptaría 5 MB y la web 8, o una de las dos
// dejaría de borrar la foto vieja y el almacenamiento se llenaría de
// huérfanos sin que nada se rompa a la vista—.
//
// `documentos_conocimiento.archivo_ref` ya enseñó esa lección: 150 de
// 153 filas con una referencia sin archivo detrás. Acá el riesgo es el
// espejo —archivo sin referencia— y el resultado es el mismo: basura que
// nadie limpia después.
// ---------------------------------------------------------------------

/** 5 MB. El mismo tope para la app y para la web. */
export const TOPE_FOTO_BYTES = 5 * 1024 * 1024;

/** Los tres formatos que produce un teléfono. Lista cerrada. */
export const TIPOS_DE_FOTO: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** El lado del cuadrado que guardan las dos puntas. */
export const LADO_DE_LA_FOTO = 640;

export class FotoRechazada extends Error {}

export interface ArchivoDeFoto {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/**
 * Guarda la foto y devuelve la llave nueva.
 *
 * El recorte cuadrado y la reducción se hacen en el navegador —el
 * backend no tiene ninguna biblioteca de imágenes, y ver
 * `cliente/recorteDeFoto.ts` para por qué—. Acá se sostienen las reglas
 * que no se pueden delegar al cliente: el formato y el tamaño. Un límite
 * que solo vive en el navegador no es un límite.
 */
export async function guardarFotoDePaciente(
  db: PoolClient,
  tenantId: string,
  pacienteId: string,
  archivo: ArchivoDeFoto
): Promise<{ clave: string }> {
  const extension = TIPOS_DE_FOTO[archivo.mimetype];
  if (!extension) {
    throw new FotoRechazada("La foto tiene que ser una imagen JPG, PNG o WEBP.");
  }
  if (archivo.size > TOPE_FOTO_BYTES) {
    throw new FotoRechazada(
      `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB. Pruebe con otra.`
    );
  }

  const anterior = await db.query<{ foto_clave: string | null }>(
    `SELECT foto_clave FROM pacientes WHERE id = $1`,
    [pacienteId]
  );
  if (anterior.rowCount === 0) {
    throw new FotoRechazada("Ese paciente no existe en esta clínica.");
  }

  const clave = `pacientes/${tenantId}/${pacienteId}/${crypto.randomUUID()}.${extension}`;
  await almacenamientoPrivado.guardar(clave, archivo.buffer, archivo.mimetype);

  // `foto_actualizada_en` NO ES UN ADORNO: `foto_url_paciente()` la
  // cuelga de la URL como `?v=`, y es lo que hace que el navegador y la
  // app pidan la foto nueva en vez de servir la vieja de su caché.
  await db.query(
    `UPDATE pacientes SET foto_clave = $2, foto_actualizada_en = now() WHERE id = $1`,
    [pacienteId, clave]
  );

  await borrarSiSobra(anterior.rows[0]?.foto_clave, clave);
  return { clave };
}

/**
 * Quita la foto: la columna queda en nulo y el objeto se borra.
 *
 * Quitar es distinto de cambiar y hace falta: una foto subida por error
 * —el perro del vecino, una pantalla, un dedo— no se puede arreglar
 * subiendo otra si no se tiene otra.
 */
export async function quitarFotoDePaciente(
  db: PoolClient,
  pacienteId: string
): Promise<{ habia: boolean }> {
  // SE LEE PRIMERO Y SE ESCRIBE DESPUÉS. Un `RETURNING` sobre la misma
  // fila que el `UPDATE` acaba de poner en nulo devuelve el valor
  // NUEVO, no el viejo: el objeto quedaría colgado en el
  // almacenamiento para siempre y nada se rompería a la vista.
  const previo = await db.query<{ foto_clave: string | null }>(
    `SELECT foto_clave FROM pacientes WHERE id = $1`,
    [pacienteId]
  );
  if (previo.rowCount === 0) {
    throw new FotoRechazada("Ese paciente no existe en esta clínica.");
  }
  const vieja = previo.rows[0].foto_clave;
  if (!vieja) return { habia: false };

  await db.query(
    `UPDATE pacientes SET foto_clave = NULL, foto_actualizada_en = now() WHERE id = $1`,
    [pacienteId]
  );
  await borrarSiSobra(vieja, null);
  return { habia: true };
}

async function borrarSiSobra(vieja: string | null | undefined, nueva: string | null): Promise<void> {
  if (!vieja || vieja === nueva) return;
  // Best-effort: si el borrado falla, lo nuevo ya está guardado y quien
  // usa la pantalla no tiene por qué enterarse de nuestro problema de
  // limpieza.
  await almacenamientoPrivado
    .eliminar(vieja)
    .catch((err) => console.error("[foto] no se pudo borrar la foto anterior", err));
}
