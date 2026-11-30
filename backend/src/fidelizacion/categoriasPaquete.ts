import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LAS CATEGORÍAS DE PAQUETE — prompt 15b, §A1: «las categorías son una
// lista editable».
//
// Mismo molde que `crm_palabras_baja` y `crm_fuentes_referencia`: la
// semilla es de la plataforma y cada clínica puede agregar las suyas. La
// de la clínica GANA sobre la de la plataforma cuando comparten clave,
// que es lo que permite renombrar «Grooming» a «Estética» sin tocar la
// semilla ni perder los paquetes que ya la usaban.
// ---------------------------------------------------------------------

export interface CategoriaPaquete {
  clave: string;
  etiqueta: string;
  deLaPlataforma: boolean;
  activa: boolean;
}

export async function categoriasDePaquete(
  db: PoolClient,
  tenantId: string
): Promise<CategoriaPaquete[]> {
  const r = await db.query<{
    clave: string;
    etiqueta: string;
    de_plataforma: boolean;
    activa: boolean;
  }>(
    `SELECT DISTINCT ON (clave)
            clave, etiqueta, (tenant_id IS NULL) AS de_plataforma, activa
       FROM fid_paquete_categorias
      WHERE tenant_id IS NULL OR tenant_id = $1
      ORDER BY clave, (tenant_id IS NULL)`,
    [tenantId]
  );
  return r.rows
    .filter((f) => f.activa)
    .map((f) => ({
      clave: f.clave,
      etiqueta: f.etiqueta,
      deLaPlataforma: f.de_plataforma,
      activa: f.activa,
    }))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
}

export async function guardarCategoria(
  db: PoolClient,
  tenantId: string,
  d: { clave: string; etiqueta: string; activa?: boolean }
): Promise<void> {
  const clave = d.clave
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 32);
  if (clave.length < 2) throw new Error("La categoría necesita un nombre.");
  await db.query(
    `INSERT INTO fid_paquete_categorias (tenant_id, clave, etiqueta, activa)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (tenant_id, clave) WHERE tenant_id IS NOT NULL
       DO UPDATE SET etiqueta = EXCLUDED.etiqueta, activa = EXCLUDED.activa`,
    [tenantId, clave, d.etiqueta.trim(), d.activa ?? true]
  );
}
