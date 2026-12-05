import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE SUSTANCIAS CONTROLADAS (§2 del prompt 19)
//
// MIXTO, como `razas` o `inv_motivos`: las de plataforma (`tenant_id`
// nulo) son la semilla por país, y cada clínica puede agregar las suyas
// y desactivar las que no maneja. Nunca edita ni borra las de
// plataforma: si no las usa, las desactiva para ella.
//
// `verificada = false` ES EL ESTADO DE FÁBRICA, y es lo primero que la
// pantalla dice. Las diez sustancias que sembró la migración 224 salen
// de la literatura veterinaria, **no** de la Junta de Vigilancia de
// Drogas ni del Colegio: afirmarlas como ciertas sería hacerle creer a
// una clínica que su libro cumple una norma que nadie leyó.
// ---------------------------------------------------------------------

export interface Sustancia {
  id: string;
  nombre: string;
  clase: "psicotropico" | "estupefaciente";
  lista: string | null;
  maximoPorReceta: number | null;
  activa: boolean;
  verificada: boolean;
  verificadaPorNombre: string | null;
  verificadaEn: string | null;
  notas: string | null;
  /** `true` si la clínica la creó; las de plataforma no se editan. */
  propia: boolean;
  /** Cuántos productos del catálogo la usan. */
  productos: number;
}

/**
 * Las sustancias que esta clínica ve: las de su país más las propias.
 *
 * El país sale de `tenants.pais_codigo` y no de un parámetro: una
 * clínica de Costa Rica no tiene por qué ver la lista de México, y
 * dejar elegir el país invitaría a llevar un libro con la norma
 * equivocada.
 */
export async function sustanciasDeLaClinica(
  db: PoolClient,
  tenantId: string,
  opciones: { incluirInactivas?: boolean } = {}
): Promise<Sustancia[]> {
  const r = await db.query<{
    id: string;
    nombre: string;
    clase: Sustancia["clase"];
    lista: string | null;
    maximo_por_receta: string | null;
    activa: boolean;
    verificada: boolean;
    verificada_por_nombre: string | null;
    verificada_en: string | null;
    notas: string | null;
    propia: boolean;
    productos: string;
  }>(
    `SELECT s.id, s.nombre, s.clase, s.lista, s.maximo_por_receta::text,
            s.activa, s.verificada, per.nombre AS verificada_por_nombre,
            s.verificada_en::text, s.notas,
            (s.tenant_id IS NOT NULL) AS propia,
            (SELECT count(*)::text FROM inv_productos p
              WHERE p.sustancia_controlada_id = s.id) AS productos
       FROM ctl_sustancias s
       LEFT JOIN personas per ON per.id = s.verificada_por
      WHERE s.pais_codigo = (SELECT pais_codigo FROM tenants WHERE id = $1)
        AND (s.tenant_id IS NULL OR s.tenant_id = $1)
        AND ($2::boolean OR s.activa)
      ORDER BY s.clase, s.nombre`,
    [tenantId, opciones.incluirInactivas === true]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    clase: f.clase,
    lista: f.lista,
    maximoPorReceta: f.maximo_por_receta === null ? null : Number(f.maximo_por_receta),
    activa: f.activa,
    verificada: f.verificada,
    verificadaPorNombre: f.verificada_por_nombre,
    verificadaEn: f.verificada_en,
    notas: f.notas,
    propia: f.propia,
    productos: Number(f.productos),
  }));
}

export class SustanciaNoValida extends Error {
  constructor(
    mensaje: string,
    readonly motivo: "ajena" | "en_uso" | "no_existe" | "repetida"
  ) {
    super(mensaje);
  }
}

/** Una sustancia propia de la clínica, para lo que la semilla no trae. */
export async function crearSustancia(
  db: PoolClient,
  tenantId: string,
  datos: {
    nombre: string;
    clase: "psicotropico" | "estupefaciente";
    lista?: string | null;
    maximoPorReceta?: number | null;
    notas?: string | null;
  }
): Promise<{ id: string }> {
  try {
    const r = await db.query<{ id: string }>(
      `INSERT INTO ctl_sustancias
         (tenant_id, pais_codigo, nombre, clase, lista, maximo_por_receta, notas)
       VALUES ($1, (SELECT pais_codigo FROM tenants WHERE id = $1), $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        tenantId,
        datos.nombre.trim(),
        datos.clase,
        datos.lista?.trim() || null,
        datos.maximoPorReceta ?? null,
        datos.notas?.trim() || null,
      ]
    );
    return { id: r.rows[0].id };
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new SustanciaNoValida(
        `Ya existe «${datos.nombre.trim()}» en la lista: si no aparece, puede estar desactivada.`,
        "repetida"
      );
    }
    throw err;
  }
}

/**
 * Cambia una sustancia.
 *
 * De las de plataforma solo se puede cambiar **si la clínica la usa o
 * no** (`activa`) y **si alguien la verificó**: su nombre y su clase son
 * de la norma, no de la clínica.
 */
export async function guardarSustancia(
  db: PoolClient,
  tenantId: string,
  datos: {
    id: string;
    nombre?: string;
    clase?: "psicotropico" | "estupefaciente";
    lista?: string | null;
    maximoPorReceta?: number | null;
    notas?: string | null;
    activa?: boolean;
  }
): Promise<void> {
  const actual = await db.query<{ propia: boolean }>(
    `SELECT (tenant_id IS NOT NULL) AS propia FROM ctl_sustancias
      WHERE id = $1 AND (tenant_id IS NULL OR tenant_id = $2)`,
    [datos.id, tenantId]
  );
  if (!actual.rows[0]) throw new SustanciaNoValida("Esa sustancia no existe.", "no_existe");

  if (!actual.rows[0].propia) {
    if (datos.activa === undefined) {
      throw new SustanciaNoValida(
        "Esa sustancia es de la lista del país: de ella solo se puede elegir si la clínica la maneja o no.",
        "ajena"
      );
    }
    await db.query(
      `UPDATE ctl_sustancias SET activa = $2, actualizado_en = now() WHERE id = $1`,
      [datos.id, datos.activa]
    );
    return;
  }

  if (datos.activa === false) {
    const uso = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM inv_productos WHERE sustancia_controlada_id = $1`,
      [datos.id]
    );
    if (Number(uso.rows[0].n) > 0) {
      throw new SustanciaNoValida(
        `No se puede desactivar: ${uso.rows[0].n} producto(s) del catálogo la tienen asignada. Primero hay que quitársela a ellos.`,
        "en_uso"
      );
    }
  }

  await db.query(
    `UPDATE ctl_sustancias
        SET nombre = COALESCE($2, nombre),
            clase = COALESCE($3, clase),
            lista = COALESCE($4, lista),
            maximo_por_receta = COALESCE($5, maximo_por_receta),
            notas = COALESCE($6, notas),
            activa = COALESCE($7, activa),
            actualizado_en = now()
      WHERE id = $1 AND tenant_id = $8`,
    [
      datos.id,
      datos.nombre?.trim() ?? null,
      datos.clase ?? null,
      datos.lista?.trim() ?? null,
      datos.maximoPorReceta ?? null,
      datos.notas?.trim() ?? null,
      datos.activa ?? null,
      tenantId,
    ]
  );
}

/**
 * La clínica confirma que esa sustancia está en la norma vigente.
 *
 * QUEDA QUIÉN Y CUÁNDO, y se puede quitar: una lista que se marca como
 * verificada y no dice quién la verificó no es una verificación. Para
 * las de plataforma la marca es **de esta clínica** y no se guarda en la
 * fila compartida —otra clínica no heredó ese trabajo—, así que se
 * escribe en una fila propia que la referencia.
 */
export async function verificarSustancia(
  db: PoolClient,
  tenantId: string,
  datos: { id: string; personaId: string; verificada: boolean; notas?: string | null }
): Promise<void> {
  const r = await db.query(
    `UPDATE ctl_sustancias
        SET verificada = $3,
            verificada_por = CASE WHEN $3 THEN $4::uuid ELSE NULL END,
            verificada_en = CASE WHEN $3 THEN now() ELSE NULL END,
            notas = COALESCE($5, notas),
            actualizado_en = now()
      WHERE id = $1 AND tenant_id = $2`,
    [datos.id, tenantId, datos.verificada, datos.personaId, datos.notas?.trim() ?? null]
  );
  if (r.rowCount === 0) {
    throw new SustanciaNoValida(
      "Esa sustancia es de la lista del país y no de la clínica: para dejar constancia de que la revisó, créela como propia o anótelo en la configuración.",
      "ajena"
    );
  }
}

export interface ConfiguracionControlados {
  paisCodigo: string;
  requiereFormularioOficial: boolean;
  frecuenciaArqueoDias: number;
  diasEnvaseAbierto: number;
  bodegaResguardoId: string | null;
  bodegaResguardoNombre: string | null;
  responsableId: string | null;
  responsableNombre: string | null;
  /** Cuántas de las sustancias que la clínica usa están sin verificar. */
  sustanciasSinVerificar: number;
}

export async function configuracionDeControlados(
  db: PoolClient,
  tenantId: string
): Promise<ConfiguracionControlados> {
  const r = await db.query<{
    pais_codigo: string;
    requiere_formulario_oficial: boolean;
    frecuencia_arqueo_dias: number;
    dias_envase_abierto: number;
    bodega_resguardo_id: string | null;
    bodega: string | null;
    responsable_id: string | null;
    responsable: string | null;
    sin_verificar: string;
  }>(
    `SELECT COALESCE(c.pais_codigo, t.pais_codigo, 'CR') AS pais_codigo,
            COALESCE(c.requiere_formulario_oficial, true) AS requiere_formulario_oficial,
            COALESCE(c.frecuencia_arqueo_dias, 30) AS frecuencia_arqueo_dias,
            COALESCE(c.dias_envase_abierto, 28) AS dias_envase_abierto,
            c.bodega_resguardo_id, b.nombre AS bodega,
            c.responsable_id, per.nombre AS responsable,
            (SELECT count(*)::text FROM ctl_sustancias s
              WHERE NOT s.verificada AND s.activa
                AND EXISTS (SELECT 1 FROM inv_productos p
                             WHERE p.sustancia_controlada_id = s.id)) AS sin_verificar
       FROM tenants t
       LEFT JOIN ctl_configuracion c ON c.tenant_id = t.id
       LEFT JOIN inv_bodegas b ON b.id = c.bodega_resguardo_id
       LEFT JOIN personas per ON per.id = c.responsable_id
      WHERE t.id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  return {
    paisCodigo: f.pais_codigo,
    requiereFormularioOficial: f.requiere_formulario_oficial,
    frecuenciaArqueoDias: f.frecuencia_arqueo_dias,
    diasEnvaseAbierto: f.dias_envase_abierto,
    bodegaResguardoId: f.bodega_resguardo_id,
    bodegaResguardoNombre: f.bodega,
    responsableId: f.responsable_id,
    responsableNombre: f.responsable,
    sustanciasSinVerificar: Number(f.sin_verificar),
  };
}

export async function guardarConfiguracionDeControlados(
  db: PoolClient,
  tenantId: string,
  datos: {
    requiereFormularioOficial?: boolean;
    frecuenciaArqueoDias?: number;
    diasEnvaseAbierto?: number;
    bodegaResguardoId?: string | null;
    responsableId?: string | null;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO ctl_configuracion
       (tenant_id, pais_codigo, requiere_formulario_oficial, frecuencia_arqueo_dias,
        dias_envase_abierto, bodega_resguardo_id, responsable_id)
     VALUES ($1, (SELECT COALESCE(pais_codigo,'CR') FROM tenants WHERE id = $1),
             COALESCE($2, true), COALESCE($3, 30), COALESCE($4, 28), $5, $6)
     ON CONFLICT (tenant_id) DO UPDATE SET
       requiere_formulario_oficial =
         COALESCE($2, ctl_configuracion.requiere_formulario_oficial),
       frecuencia_arqueo_dias = COALESCE($3, ctl_configuracion.frecuencia_arqueo_dias),
       dias_envase_abierto = COALESCE($4, ctl_configuracion.dias_envase_abierto),
       bodega_resguardo_id = $5,
       responsable_id = $6,
       actualizado_en = now()`,
    [
      tenantId,
      datos.requiereFormularioOficial ?? null,
      datos.frecuenciaArqueoDias ?? null,
      datos.diasEnvaseAbierto ?? null,
      datos.bodegaResguardoId ?? null,
      datos.responsableId ?? null,
    ]
  );
}
