import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE SUSTANCIAS CONTROLADAS (§2 del prompt 19)
//
// MIXTO, como `razas` o `inv_motivos`: las de plataforma (`tenant_id`
// nulo) son la semilla por país, y cada clínica puede agregar las suyas
// y desactivar las que no maneja. Nunca edita ni borra las de
// plataforma: si no las usa, las desactiva para ella.
//
// «Sin verificar» ES EL ESTADO DE FÁBRICA, y es lo primero que la
// pantalla dice. Las diez sustancias que sembró la migración 224 salen
// de la literatura veterinaria, **no** de la Junta de Vigilancia de
// Drogas ni del Colegio: afirmarlas como ciertas sería hacerle creer a
// una clínica que su libro cumple una norma que nadie leyó.
//
// Y LA VERIFICACIÓN ES DE CADA CLÍNICA, no de la lista: vive en
// `ctl_sustancias_verificadas`, una fila por clínica y sustancia, con
// la norma contra la que se hizo. Si Medicavet confirma «Ketamina»
// contra el reglamento 37111-S, ninguna otra clínica del país heredó
// ese trabajo. Por eso `ctl_sustancias` ya no tiene columna
// `verificada` (migración 257).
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
  /** Contra qué norma o documento la verificó esta clínica. */
  verificadaNorma: string | null;
  /** Lo que anotó quien verificó; es de la verificación, no de la sustancia. */
  verificadaNotas: string | null;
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
    verificada_norma: string | null;
    verificada_notas: string | null;
    notas: string | null;
    propia: boolean;
    productos: string;
  }>(
    `SELECT s.id, s.nombre, s.clase, s.lista, s.maximo_por_receta::text,
            s.activa, (v.sustancia_id IS NOT NULL) AS verificada,
            v.verificada_por_nombre, v.verificada_en::text,
            v.norma AS verificada_norma, v.notas AS verificada_notas,
            s.notas,
            (s.tenant_id IS NOT NULL) AS propia,
            (SELECT count(*)::text FROM inv_productos p
              WHERE p.sustancia_controlada_id = s.id) AS productos
       FROM ctl_sustancias s
       LEFT JOIN ctl_sustancias_verificadas v
              ON v.sustancia_id = s.id AND v.tenant_id = $1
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
    verificadaNorma: f.verificada_norma,
    verificadaNotas: f.verificada_notas,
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

  // EL UPDATE SE ARMA CON LOS CAMPOS QUE LLEGARON, no con COALESCE.
  //
  // Con `COALESCE($n, columna)` no hay forma de **vaciar** un campo: si
  // alguien borra la lista o las notas en la pantalla, el valor viejo
  // vuelve solo. «No mandó el campo» y «lo mandó vacío» son dos cosas
  // distintas y acá se distinguen: `undefined` no se toca, `null` borra.
  const campos: string[] = [];
  const valores: unknown[] = [datos.id, tenantId];
  const set = (columna: string, valor: unknown) => {
    valores.push(valor);
    campos.push(`${columna} = $${valores.length}`);
  };
  if (datos.nombre !== undefined) set("nombre", datos.nombre.trim());
  if (datos.clase !== undefined) set("clase", datos.clase);
  if (datos.lista !== undefined) set("lista", datos.lista?.trim() || null);
  if (datos.maximoPorReceta !== undefined) set("maximo_por_receta", datos.maximoPorReceta);
  if (datos.notas !== undefined) set("notas", datos.notas?.trim() || null);
  if (datos.activa !== undefined) set("activa", datos.activa);
  if (campos.length === 0) return;

  try {
    await db.query(
      `UPDATE ctl_sustancias SET ${campos.join(", ")}, actualizado_en = now()
        WHERE id = $1 AND tenant_id = $2`,
      valores
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new SustanciaNoValida(
        `Ya existe otra sustancia con ese nombre en la lista de la clínica.`,
        "repetida"
      );
    }
    throw err;
  }
}

/**
 * La clínica declara que revisó esa sustancia contra una norma.
 *
 * QUEDA QUIÉN, CUÁNDO Y CONTRA QUÉ, y se puede quitar: una lista que se
 * marca como verificada sin decir quién lo hizo ni contra qué documento
 * no es una verificación, es una casilla.
 *
 * Sirve para las de plataforma y para las propias, porque la fila es de
 * esta clínica en las dos: hasta la migración 257 esto escribía
 * `WHERE tenant_id = $2` sobre `ctl_sustancias` y por eso las diez
 * sustancias sembradas —las únicas que una clínica usa de verdad— no se
 * podían verificar nunca.
 */
export async function verificarSustancia(
  db: PoolClient,
  tenantId: string,
  datos: {
    id: string;
    personaId: string;
    verificada: boolean;
    norma?: string | null;
    notas?: string | null;
  }
): Promise<void> {
  const existe = await db.query(
    `SELECT 1 FROM ctl_sustancias
      WHERE id = $1 AND (tenant_id IS NULL OR tenant_id = $2)
        AND pais_codigo = (SELECT pais_codigo FROM tenants WHERE id = $2)`,
    [datos.id, tenantId]
  );
  if (!existe.rows[0]) throw new SustanciaNoValida("Esa sustancia no existe.", "no_existe");

  if (!datos.verificada) {
    await db.query(
      `DELETE FROM ctl_sustancias_verificadas WHERE tenant_id = $1 AND sustancia_id = $2`,
      [tenantId, datos.id]
    );
    return;
  }

  const norma = datos.norma?.trim();
  if (!norma) {
    throw new SustanciaNoValida(
      "Falta contra qué norma o documento la verificó: sin eso, nadie puede volver a revisarla.",
      "no_existe"
    );
  }

  // El nombre de quien verifica se guarda junto a la fila, no se resuelve
  // al leer: es quien lo hizo ese día, aunque después se renombre o deje
  // la clínica.
  const quien = await db.query<{ nombre: string }>(
    `SELECT nombre FROM personas WHERE id = $1 AND tenant_id = $2`,
    [datos.personaId, tenantId]
  );

  await db.query(
    `INSERT INTO ctl_sustancias_verificadas
       (tenant_id, sustancia_id, norma, verificada_en, verificada_por, verificada_por_nombre, notas)
     VALUES ($1, $2, $3, now(), $4, $5, $6)
     ON CONFLICT (tenant_id, sustancia_id) DO UPDATE
        SET norma = EXCLUDED.norma,
            verificada_en = EXCLUDED.verificada_en,
            verificada_por = EXCLUDED.verificada_por,
            verificada_por_nombre = EXCLUDED.verificada_por_nombre,
            notas = EXCLUDED.notas`,
    [
      tenantId,
      datos.id,
      norma,
      datos.personaId,
      quien.rows[0]?.nombre ?? "sin registro",
      datos.notas?.trim() || null,
    ]
  );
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
              WHERE s.activa
                AND NOT EXISTS (SELECT 1 FROM ctl_sustancias_verificadas v
                                 WHERE v.sustancia_id = s.id AND v.tenant_id = t.id)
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
