import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA FICHA DE PASO: «DUEÑO POR IDENTIFICAR (IMPORTADO)»
//
// Es UNA SOLA por clínica, y es a dónde se cuelgan las mascotas cuyo
// dueño todavía no se sabe. Nació en la migración —el reporte de
// pacientes de Digital Vet trae el NOMBRE del dueño y no su id, y un
// nombre puede ser de dos clientes— y ahora la usa también «Dejar sin
// dueño» en la ficha del paciente.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO EXISTE
// ---------------------------------------------------------------------
//
// El nombre estaba escrito TRES VECES en dos archivos: una constante en
// `migracion/etapa1.ts` y dos literales sueltos en
// `migracion/etapa2Carga.ts`. Mientras solo escribía la migración eso
// era un detalle; desde que «Dejar sin dueño» tiene que devolver la
// mascota a ESA MISMA ficha, dejó de serlo: con dos nombres distintos
// habría dos fichas de paso, la mascota volvería a una y la cola
// miraría la otra, y nadie vería un error —solo una mascota que no
// aparece donde debería—.
//
// Es la regla de siempre: un dato en dos lugares es un defecto aunque
// hoy coincidan, porque la divergencia no rompe nada visible.
//
// ---------------------------------------------------------------------
// NO LLEVA ORIGEN, A PROPÓSITO
// ---------------------------------------------------------------------
//
// `origen_sistema` y `origen_id` quedan vacíos porque no es un cliente
// de Digital Vet: es un artefacto nuestro. Si llevara origen, la
// reejecución de la migración lo trataría como un cliente importado más.
// ---------------------------------------------------------------------

/** El nombre es el mensaje: quien la vea tiene que saber qué hacer con ella. */
export const NOMBRE_FICHA_DE_PASO = "Dueño por identificar (importado)";

/**
 * El id de la ficha de paso de esta clínica, creándola si hace falta.
 *
 * NO SE CREA «POR LAS DUDAS»: una clínica donde todos los dueños se
 * resolvieron bien no tiene por qué tener un cliente llamado «Dueño por
 * identificar» en su fichero.
 */
export async function fichaDePaso(db: PoolClient, tenantId: string): Promise<string> {
  const ya = await db.query<{ id: string }>(
    `SELECT id FROM propietarios WHERE tenant_id = $1 AND nombre = $2 LIMIT 1`,
    [tenantId, NOMBRE_FICHA_DE_PASO]
  );
  if (ya.rows[0]) return ya.rows[0].id;

  const r = await db.query<{ id: string }>(
    `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1, $2) RETURNING id`,
    [tenantId, NOMBRE_FICHA_DE_PASO]
  );
  return r.rows[0].id;
}

/**
 * Si este cliente ES la ficha de paso.
 *
 * Lo usa la ficha del paciente para decidir si el botón dice «Asignar
 * dueño» o «Cambiar de dueño»: no es lo mismo ponerle dueño a una
 * mascota que no lo tiene que cambiárselo a una que sí.
 */
export async function esFichaDePaso(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<boolean> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM propietarios
      WHERE tenant_id = $1 AND id = $2 AND nombre = $3`,
    [tenantId, propietarioId, NOMBRE_FICHA_DE_PASO]
  );
  return r.rows[0].n !== "0";
}
