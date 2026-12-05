import { PoolClient } from "pg";
import { registrarBorrador, clientePuedeVer, publicadas, marcarVisto } from "./publicaciones";

// ---------------------------------------------------------------------
// LOS DOCUMENTOS QUE LA DOCTORA COMPARTE — fase 2, punto 2.
//
// NO HAY TABLA NUEVA. Los documentos del expediente ya viven en
// `archivos`, con su `paciente_id`, su `tipo_documento`, su descripción
// y su clave en el almacenamiento. Lo único que faltaba era **quién
// decidió que el cliente lo vea**, y eso lo resuelve
// `app_cli_publicaciones` igual que para el informe y el resultado.
//
// Crear una tabla «documentos de la app» habría significado copiar el
// archivo o copiar su referencia, y las dos cosas terminan igual: el
// día que alguien borre el original, la app sigue mostrando algo que ya
// no existe.
//
// ---------------------------------------------------------------------
// «PREPARADO CON VETLINE AI»
// ---------------------------------------------------------------------
//
// El punto 2 lo pide como una marca del documento. No es un campo nuevo:
// `archivos.es_externo` ya distingue lo que trajo el cliente de lo que
// produjo la clínica, y los informes que genera Vetline Ai entran por
// `casos` — tienen `caso_id`. Eso alcanza para decirlo sin inventar una
// columna que alguien tendría que acordarse de marcar.
// ---------------------------------------------------------------------

export interface DocumentoCompartido {
  id: string;
  nombre: string;
  tipo: string | null;
  descripcion: string | null;
  fecha: string | null;
  pacienteId: string;
  /** `true` si lo preparó Vetline Ai (viene de un caso). */
  deVetlineAi: boolean;
  /** `null` mientras el cliente no lo abrió: es lo que pinta el «Nuevo». */
  vistoEn: string | null;
  publicadoEn: string | null;
}

/**
 * Comparte un documento con el cliente, en estado borrador.
 *
 * Lo llama la ficha del paciente. Deja la pieza lista para publicar,
 * **no publicada**: el principio de la fase es que nada sale sin que
 * alguien lo decida, y compartir y publicar son el mismo clic solo
 * cuando quien comparte así lo pide.
 */
export async function prepararDocumento(
  db: PoolClient,
  tenantId: string,
  archivoId: string
): Promise<{ ok: boolean; error?: string }> {
  const a = await db.query<{ paciente_id: string | null; propietario_id: string | null }>(
    `SELECT ar.paciente_id, pa.propietario_id
       FROM archivos ar
       LEFT JOIN pacientes pa ON pa.id = ar.paciente_id
      WHERE ar.id = $1`,
    [archivoId]
  );
  const f = a.rows[0];
  if (!f) return { ok: false, error: "Ese documento no existe." };
  if (!f.paciente_id) {
    return {
      ok: false,
      error: "Ese documento no está asociado a ninguna mascota: no hay a quién compartírselo.",
    };
  }
  await registrarBorrador(db, {
    tenantId,
    tipo: "documento",
    referenciaId: archivoId,
    pacienteId: f.paciente_id,
    propietarioId: f.propietario_id,
  });
  return { ok: true };
}

/**
 * Los documentos que este cliente puede ver.
 *
 * Arranca de `app_cli_publicaciones` y no de `archivos`, y el orden
 * importa: si arrancara de los archivos y filtrara después, el día que
 * alguien se olvide del filtro la app mostraría el expediente entero.
 */
export async function documentosDelCliente(
  db: PoolClient,
  propietarioId: string,
  pacienteId?: string
): Promise<DocumentoCompartido[]> {
  const pubs = await publicadas(db, propietarioId, { tipo: "documento", pacienteId });
  if (pubs.length === 0) return [];

  const r = await db.query<{
    id: string;
    nombre_archivo: string;
    tipo_documento: string | null;
    descripcion: string | null;
    fecha_documento: string | null;
    paciente_id: string;
    de_vetline: boolean;
  }>(
    `SELECT ar.id, ar.nombre_archivo, ar.tipo_documento, ar.descripcion,
            ar.fecha_documento::text, ar.paciente_id,
            (ar.caso_id IS NOT NULL) AS de_vetline
       FROM archivos ar
      WHERE ar.id = ANY($1::uuid[])`,
    [pubs.map((p) => p.referenciaId)]
  );
  const porId = new Map(r.rows.map((f) => [f.id, f]));

  return pubs
    .map((p) => {
      const f = porId.get(p.referenciaId);
      if (!f) return null;
      return {
        id: f.id,
        nombre: f.nombre_archivo,
        tipo: f.tipo_documento,
        descripcion: f.descripcion,
        fecha: f.fecha_documento ?? p.publicadoEn,
        pacienteId: f.paciente_id,
        deVetlineAi: f.de_vetline,
        vistoEn: p.vistoEn,
        publicadoEn: p.publicadoEn,
      };
    })
    .filter((x): x is DocumentoCompartido => x !== null)
    // EL MÁS RECIENTE ARRIBA, por la fecha del DOCUMENTO. Mismo motivo
    // que en los resultados: compartir tres documentos de una visita
    // les da el mismo `publicado_en` y el orden entre ellos quedaba a
    // criterio del planificador.
    .sort((a, b) => {
      const fa = a.fecha ?? "";
      const fb = b.fecha ?? "";
      if (fa !== fb) return fa < fb ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
}

/**
 * La clave del archivo, para servírselo al cliente — si puede verlo.
 *
 * Devuelve `null` cuando la publicación no existe, no está publicada o
 * es de otro cliente. Es la misma comprobación de la ficha y vive acá
 * para que la ruta no la escriba por su cuenta.
 */
export async function claveSiPuedeVerlo(
  db: PoolClient,
  propietarioId: string,
  archivoId: string
): Promise<{ clave: string; nombre: string } | null> {
  const puede = await clientePuedeVer(db, propietarioId, "documento", archivoId);
  if (!puede) return null;
  const r = await db.query<{ url: string; nombre_archivo: string }>(
    `SELECT url, nombre_archivo FROM archivos WHERE id = $1`,
    [archivoId]
  );
  const f = r.rows[0];
  if (!f) return null;
  await marcarVisto(db, propietarioId, "documento", archivoId);
  // `archivos.url` guarda una ruta relativa («/uploads/casos/x.pdf») y
  // no la clave del almacenamiento. Se le saca el prefijo igual que en
  // `archivos.routes.ts`: es la misma conversión y, si algún día cambia,
  // tiene que cambiar en los dos lados a la vez.
  return { clave: f.url.replace(/^\/uploads\//, ""), nombre: f.nombre_archivo };
}
