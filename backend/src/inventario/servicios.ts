import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE SERVICIOS: editar, desactivar y unificar duplicados.
//
// POR QUÉ EDITAR ES SEGURO, y está comprobado: las trece tablas que
// dependen de un servicio lo hacen **por id** —`vta_cargos`,
// `exp_atencion_items`, `fid_paquete_componentes`, `tipos_cita`,
// `inv_lista_precio_items`, `com_reglas`…—. Ninguna guarda el nombre ni
// el código como clave, así que cambiarlos no rompe nada.
//
// LO QUE NO CAMBIA NUNCA: lo ya emitido. Una factura, un tiquete, una
// cuenta cobrada y una atención cerrada conservan el texto con el que
// salieron. Eso no es una decisión de este archivo: es que esos
// documentos guardan su propia descripción, y acá no se los toca.
// ---------------------------------------------------------------------

export interface DatosDeServicio {
  codigo?: string;
  nombre?: string;
  lineaNegocio?: string | null;
  especialidad?: string | null;
  codigoCabys?: string | null;
  codigoTarifaIva?: string | null;
  precio?: number | string | null;
  duracionMin?: number | null;
  descripcion?: string | null;
  activo?: boolean;
  descuentoMaximoPct?: number | null;
}

export class ServicioInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ServicioInvalido";
  }
}

/** Sin tildes, sin mayúsculas y sin espacios de más. Para comparar nombres. */
export function normalizarNombre(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

async function validar(
  db: PoolClient,
  tenantId: string,
  datos: DatosDeServicio,
  servicioId?: string
): Promise<void> {
  if (datos.nombre !== undefined && !datos.nombre.trim()) {
    throw new ServicioInvalido("El nombre no puede quedar vacío.");
  }
  if (datos.codigo !== undefined) {
    const codigo = datos.codigo.trim();
    if (!codigo) throw new ServicioInvalido("El código no puede quedar vacío.");
    // SIN IMPORTAR MAYÚSCULAS: para una persona, `S-CONSULTA` y
    // `s-consulta` son el mismo código, y tener los dos es el principio
    // del duplicado que esta pantalla viene a resolver.
    const r = await db.query(
      `SELECT id, nombre FROM inv_servicios
        WHERE tenant_id = $1 AND lower(codigo) = lower($2) AND ($3::uuid IS NULL OR id <> $3)`,
      [tenantId, codigo, servicioId ?? null]
    );
    if (r.rows.length > 0) {
      throw new ServicioInvalido(
        `Ya hay un servicio con el código ${codigo}: «${r.rows[0].nombre}».`
      );
    }
  }
  if (datos.codigoCabys) {
    // El CABYS es de trece dígitos. No se valida contra el catálogo acá
    // —eso lo hace el módulo de facturación, que lo tiene cargado—:
    // solo se rechaza lo que no puede ser un código.
    if (!/^\d{13}$/.test(datos.codigoCabys.trim())) {
      throw new ServicioInvalido("El código CABYS tiene que ser de trece dígitos.");
    }
  }
  if (datos.precio !== undefined && datos.precio !== null && Number(datos.precio) < 0) {
    throw new ServicioInvalido("El precio no puede ser negativo.");
  }
}

export interface DondeSeUsa {
  paquetesDelCatalogo: number;
  paquetesVendidos: number;
  listasDePrecio: Array<{ listaId: string; lista: string; precio: number }>;
  tiposDeCita: number;
  reglasDeComision: number;
  cargosHistoricos: number;
  insumos: number;
}

/**
 * Dónde está metido este servicio.
 *
 * Es lo que el formulario necesita para poder avisar ANTES de guardar:
 * «está en 2 paquetes del catálogo y en 5 vendidos». Un aviso después
 * del cambio no sirve para decidir.
 */
export async function dondeSeUsa(
  db: PoolClient,
  tenantId: string,
  servicioId: string
): Promise<DondeSeUsa> {
  const uno = async (sql: string): Promise<number> => {
    const r = await db.query<{ n: string }>(sql, [servicioId]);
    return Number(r.rows[0]?.n ?? 0);
  };
  const listas = await db.query<{ lista_id: string; lista: string; precio: string }>(
    `SELECT lp.id AS lista_id, lp.nombre AS lista, i.precio::text
       FROM inv_lista_precio_items i
       JOIN inv_listas_precio lp ON lp.id = i.lista_id
      WHERE i.servicio_id = $1 AND lp.tenant_id = $2
      ORDER BY lp.nombre`,
    [servicioId, tenantId]
  );
  return {
    paquetesDelCatalogo: await uno(
      `SELECT count(DISTINCT plantilla_id)::text AS n FROM fid_paquete_componentes WHERE servicio_id = $1`
    ),
    paquetesVendidos: await uno(
      // `fid_paquetes` son los VENDIDOS y `fid_paquete_plantillas` las
      // del catálogo: el componente cuelga de la plantilla, y el
      // paquete vendido apunta a esa plantilla.
      `SELECT count(DISTINCT pv.id)::text AS n
         FROM fid_paquete_componentes c
         JOIN fid_paquetes pv ON pv.plantilla_id = c.plantilla_id
        WHERE c.servicio_id = $1 AND pv.estado = 'activo'`
    ),
    tiposDeCita: await uno(`SELECT count(*)::text AS n FROM tipos_cita WHERE servicio_id = $1`),
    reglasDeComision: await uno(
      `SELECT count(*)::text AS n FROM com_reglas WHERE servicio_id = $1`
    ),
    cargosHistoricos: await uno(`SELECT count(*)::text AS n FROM vta_cargos WHERE servicio_id = $1`),
    insumos: await uno(
      `SELECT count(*)::text AS n FROM inv_servicio_insumos WHERE servicio_id = $1`
    ),
    listasDePrecio: listas.rows.map((f) => ({
      listaId: f.lista_id,
      lista: f.lista,
      precio: Number(f.precio),
    })),
  };
}

/**
 * Edita un servicio.
 *
 * `ajustarListasPct` propaga el cambio de precio a las listas donde el
 * servicio tenga un precio propio, con el MISMO porcentaje. Es opcional
 * y viene apagado: una lista de precios existe justamente para tener
 * otro precio, y pisarla sin preguntar sería borrar una decisión de la
 * clínica.
 */
export async function editarServicio(
  db: PoolClient,
  tenantId: string,
  servicioId: string,
  datos: DatosDeServicio,
  opciones: { ajustarListasPct?: boolean } = {}
): Promise<{ id: string; codigoAnterior: string | null }> {
  const actual = await db.query<{
    codigo: string;
    precio: string;
    codigo_alias: string[];
  }>(`SELECT codigo, precio::text, codigo_alias FROM inv_servicios WHERE id = $1 AND tenant_id = $2`, [
    servicioId,
    tenantId,
  ]);
  if (actual.rows.length === 0) throw new ServicioInvalido("Ese servicio no existe.");
  const antes = actual.rows[0];

  await validar(db, tenantId, datos, servicioId);

  const cambiaCodigo =
    datos.codigo !== undefined && datos.codigo.trim() !== antes.codigo;

  // EL CÓDIGO VIEJO SE GUARDA COMO ALIAS. Una lista impresa, una
  // importación o el sistema del contador pueden seguir usándolo, y
  // perderlo convierte un cambio de código en un dato que no se puede
  // reconciliar.
  const alias = cambiaCodigo
    ? [...new Set([...(antes.codigo_alias ?? []), antes.codigo])]
    : antes.codigo_alias ?? [];

  const precioNuevo =
    datos.precio === undefined || datos.precio === null ? null : Number(datos.precio);
  const precioAnterior = Number(antes.precio);

  await db.query(
    `UPDATE inv_servicios SET
       codigo = COALESCE($3, codigo),
       nombre = COALESCE($4, nombre),
       linea_negocio = COALESCE($5, linea_negocio),
       especialidad = $6,
       codigo_cabys = $7,
       codigo_tarifa_iva = $8,
       precio = COALESCE($9, precio),
       duracion_min = $10,
       descripcion = $11,
       activo = COALESCE($12, activo),
       descuento_maximo_pct = $13,
       codigo_alias = $14,
       actualizado_en = now()
     WHERE id = $1 AND tenant_id = $2`,
    [
      servicioId,
      tenantId,
      datos.codigo?.trim() ?? null,
      datos.nombre?.trim() ?? null,
      datos.lineaNegocio ?? null,
      datos.especialidad ?? null,
      datos.codigoCabys ?? null,
      datos.codigoTarifaIva ?? null,
      precioNuevo,
      datos.duracionMin ?? null,
      datos.descripcion ?? null,
      datos.activo ?? null,
      datos.descuentoMaximoPct ?? null,
      alias,
    ]
  );

  if (
    opciones.ajustarListasPct &&
    precioNuevo !== null &&
    precioAnterior > 0 &&
    precioNuevo !== precioAnterior
  ) {
    const factor = precioNuevo / precioAnterior;
    // El trigger de la 159 deja el historial de cada lista tocada.
    await db.query(
      `UPDATE inv_lista_precio_items i
          SET precio = round(i.precio * $2, 2)
         FROM inv_listas_precio lp
        WHERE i.lista_id = lp.id AND lp.tenant_id = $3 AND i.servicio_id = $1`,
      [servicioId, factor, tenantId]
    );
  }

  return { id: servicioId, codigoAnterior: cambiaCodigo ? antes.codigo : null };
}

// ---------------------------------------------------------------------
// DUPLICADOS
// ---------------------------------------------------------------------

export interface ParDuplicado {
  motivo: "nombre" | "parecido";
  explicacion: string;
  servicios: Array<{
    id: string;
    codigo: string;
    nombre: string;
    precio: number;
    activo: boolean;
    cargos: number;
  }>;
}

/**
 * Los posibles duplicados del catálogo.
 *
 * ---------------------------------------------------------------------
 * EL CRITERIO ES EL NOMBRE. El CABYS y el precio solo refuerzan.
 * ---------------------------------------------------------------------
 *
 * Hasta el 8 de diciembre había dos criterios sueltos y el segundo
 * —«mismo CABYS y mismo precio»— proponía unificar «CONSULTA
 * GERIÁTRICA» con «SEDACIÓN 30-40KG». Suponía que el CABYS distingue un
 * servicio de otro, y en cuanto la clínica le pone el mismo código
 * genérico a todo el catálogo el criterio se degrada a «cuestan lo
 * mismo», que no dice nada.
 *
 * Dos servicios son el mismo servicio cargado dos veces cuando se
 * LLAMAN casi igual. Eso es lo que se mide, con trigramas sobre el
 * nombre sin tildes ni mayúsculas. El CABYS igual y el precio igual
 * bajan el listón —de 0,74 a 0,62—, porque suman evidencia; por sí
 * solos no alcanzan para nada.
 *
 * ---------------------------------------------------------------------
 * SE COMPARAN PARES, Y LOS GRUPOS SE ARMAN DESPUÉS
 * ---------------------------------------------------------------------
 *
 * Si A se parece a B y B a C, los tres salen juntos. Importa que el
 * par sea la unidad: `inv_duplicados_descartados` guarda pares, así que
 * decir «estos dos no» saca una sola arista y el resto del grupo sigue
 * sugiriéndose.
 *
 * El umbral alto está puesto a propósito: «Consulta general» y
 * «Consulta de control» se parecen y son dos cosas distintas. Una
 * pantalla que sugiere unificarlas es una pantalla que alguien va a
 * obedecer.
 */
export async function duplicados(db: PoolClient, tenantId: string): Promise<ParDuplicado[]> {
  const r = await db.query<{
    id: string;
    codigo: string;
    nombre: string;
    precio: string;
    activo: boolean;
    cargos: string;
  }>(
    `SELECT s.id, s.codigo, s.nombre, s.precio::text, s.activo,
            (SELECT count(*) FROM vta_cargos c WHERE c.servicio_id = s.id)::text AS cargos
       FROM inv_servicios s
      WHERE s.tenant_id = $1 AND s.reemplazado_por_id IS NULL
      ORDER BY s.nombre`,
    [tenantId]
  );
  const porId = new Map(r.rows.map((x) => [x.id, x]));

  // LOS PARES, EN LA BASE. `similarity` es de pg_trgm, que ya está
  // instalada y es la misma que usa el buscador tolerante del 090.
  const pares = await db.query<{
    menor: string;
    mayor: string;
    sim: number;
    identico: boolean;
  }>(
    `WITH s AS (
       SELECT id, inmutable_unaccent(lower(regexp_replace(nombre, '[[:space:]]+', ' ', 'g'))) AS n,
              codigo_cabys, precio
         FROM inv_servicios
        WHERE tenant_id = $1 AND reemplazado_por_id IS NULL
     )
     SELECT least(a.id, b.id) AS menor, greatest(a.id, b.id) AS mayor,
            similarity(a.n, b.n) AS sim,
            (a.n = b.n) AS identico
       FROM s a JOIN s b ON a.id < b.id
      WHERE similarity(a.n, b.n) >= CASE
              -- El CABYS y el precio iguales suman evidencia y bajan el
              -- listón; solos no bastan.
              WHEN a.codigo_cabys IS NOT NULL AND a.codigo_cabys = b.codigo_cabys
                   AND a.precio = b.precio THEN 0.62
              ELSE 0.74
            END`,
    [tenantId]
  );

  const descartados = await db.query<{ menor: string; mayor: string }>(
    `SELECT menor::text, mayor::text FROM inv_duplicados_descartados
      WHERE tenant_id = $1 AND tipo = 'servicio'`,
    [tenantId]
  );
  const fuera = new Set(descartados.rows.map((d) => `${d.menor}|${d.mayor}`));

  // Union-find sobre las aristas que quedan.
  const padre = new Map<string, string>();
  const raiz = (x: string): string => {
    let v = padre.get(x) ?? x;
    while (v !== (padre.get(v) ?? v)) v = padre.get(v) ?? v;
    padre.set(x, v);
    return v;
  };
  const unir = (a: string, b: string): void => {
    const ra = raiz(a);
    const rb = raiz(b);
    if (ra !== rb) padre.set(ra, rb);
  };

  const vivos = pares.rows.filter((p) => !fuera.has(`${p.menor}|${p.mayor}`));
  for (const p of vivos) unir(p.menor, p.mayor);

  const grupos = new Map<string, Set<string>>();
  const identicos = new Set<string>();
  for (const p of vivos) {
    const k = raiz(p.menor);
    if (!grupos.has(k)) grupos.set(k, new Set());
    grupos.get(k)!.add(p.menor);
    grupos.get(k)!.add(p.mayor);
    if (p.identico) {
      identicos.add(p.menor);
      identicos.add(p.mayor);
    }
  }

  const salida: ParDuplicado[] = [];
  for (const [, ids] of grupos) {
    const servicios = [...ids].map((id) => porId.get(id)).filter(Boolean) as typeof r.rows;
    if (servicios.length < 2) continue;
    const todosIdenticos = servicios.every((x) => identicos.has(x.id));
    salida.push({
      motivo: todosIdenticos ? "nombre" : "parecido",
      explicacion: todosIdenticos
        ? "Tienen el mismo nombre, sin contar tildes ni mayúsculas."
        : "Se llaman casi igual.",
      servicios: servicios
        .map((x) => ({
          id: x.id,
          codigo: x.codigo,
          nombre: x.nombre,
          precio: Number(x.precio),
          activo: x.activo,
          cargos: Number(x.cargos),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    });
  }
  // Primero los idénticos, que son los seguros.
  return salida.sort((a, b) => Number(b.motivo === "nombre") - Number(a.motivo === "nombre"));
}

export interface ResultadoUnificacion {
  sobrevivienteId: string;
  absorbidoId: string;
  movido: Record<string, number>;
}

/**
 * «Estos dos no son el mismo servicio»: se guarda y no se vuelve a
 * sugerir. Se recibe el GRUPO y se descartan todas sus parejas: si el
 * usuario dice que el grupo entero está mal, está diciendo que ninguna
 * de sus parejas vale.
 */
export async function descartarDuplicado(
  db: PoolClient,
  tenantId: string,
  ids: string[],
  personaId: string | null,
  motivo?: string
): Promise<number> {
  const limpios = [...new Set(ids)].sort();
  let n = 0;
  for (let i = 0; i < limpios.length; i++) {
    for (let j = i + 1; j < limpios.length; j++) {
      const r = await db.query(
        `INSERT INTO inv_duplicados_descartados (tenant_id, tipo, menor, mayor, motivo, descartado_por)
         VALUES ($1, 'servicio', least($2::uuid,$3::uuid), greatest($2::uuid,$3::uuid), $4, $5)
         ON CONFLICT (tenant_id, tipo, menor, mayor) DO NOTHING`,
        [tenantId, limpios[i], limpios[j], motivo ?? null, personaId]
      );
      n += r.rowCount ?? 0;
    }
  }
  return n;
}

export async function unificarServicios(
  db: PoolClient,
  tenantId: string,
  datos: { sobrevivienteId: string; absorbidoId: string; motivo?: string; personaId?: string }
): Promise<ResultadoUnificacion> {
  if (datos.sobrevivienteId === datos.absorbidoId) {
    throw new ServicioInvalido("Hay que elegir dos servicios distintos.");
  }
  const r = await db.query<{ id: string }>(
    `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, [datos.sobrevivienteId, datos.absorbidoId]]
  );
  if (r.rows.length !== 2) throw new ServicioInvalido("Alguno de los dos servicios no existe.");

  const movido: Record<string, number> = {};
  const mover = async (tabla: string, columna = "servicio_id", extra = ""): Promise<void> => {
    const u = await db.query(
      `UPDATE ${tabla} SET ${columna} = $1 WHERE ${columna} = $2 ${extra}`,
      [datos.sobrevivienteId, datos.absorbidoId]
    );
    if (u.rowCount) movido[tabla] = u.rowCount;
  };

  // Las de catálogo. `tipos_cita` y `com_reglas` tienen una fila por
  // servicio como mucho, así que no hay choque de únicos.
  await mover("tipos_cita");
  await mover("com_reglas");
  await mover("fid_beneficios");

  // LOS COMPONENTES DE PAQUETE: si la MISMA plantilla ya tiene el
  // servicio que queda, mover el del absorbido dejaría el componente
  // dos veces y el paquete valdría el doble de sesiones. No hay un
  // índice único que lo impida —lo comprobé—, así que lo impide esto.
  const duplicadoEnPlantilla = await db.query(
    `DELETE FROM fid_paquete_componentes a
      WHERE a.servicio_id = $2
        AND EXISTS (SELECT 1 FROM fid_paquete_componentes b
                     WHERE b.plantilla_id = a.plantilla_id AND b.servicio_id = $1)`,
    [datos.sobrevivienteId, datos.absorbidoId]
  );
  if (duplicadoEnPlantilla.rowCount) {
    movido["fid_paquete_componentes_descartados"] = duplicadoEnPlantilla.rowCount;
  }
  await mover("fid_paquete_componentes");

  await db.query(
    `DELETE FROM inv_lista_precio_items a
      WHERE a.servicio_id = $2
        AND EXISTS (SELECT 1 FROM inv_lista_precio_items b
                     WHERE b.lista_id = a.lista_id AND b.servicio_id = $1)`,
    [datos.sobrevivienteId, datos.absorbidoId]
  );
  await mover("inv_lista_precio_items");

  // La receta de insumos: si el que queda ya tiene la suya, la del
  // absorbido no se mezcla —dos recetas sumadas darían el doble de
  // consumo—; se deja la del sobreviviente y se descarta la otra.
  const tieneInsumos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inv_servicio_insumos WHERE servicio_id = $1`,
    [datos.sobrevivienteId]
  );
  if (Number(tieneInsumos.rows[0].n) === 0) {
    await mover("inv_servicio_insumos");
  } else {
    const d = await db.query(`DELETE FROM inv_servicio_insumos WHERE servicio_id = $1`, [
      datos.absorbidoId,
    ]);
    if (d.rowCount) movido["inv_servicio_insumos_descartados"] = d.rowCount;
  }

  await db.query(
    `UPDATE inv_servicios
        SET activo = false, reemplazado_por_id = $1, reemplazado_en = now(), actualizado_en = now()
      WHERE id = $2 AND tenant_id = $3`,
    [datos.sobrevivienteId, datos.absorbidoId, tenantId]
  );

  await db.query(
    `INSERT INTO inv_servicio_unificaciones
       (tenant_id, sobreviviente_id, absorbido_id, movido, motivo, hecho_por)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
    [
      tenantId,
      datos.sobrevivienteId,
      datos.absorbidoId,
      JSON.stringify(movido),
      datos.motivo ?? null,
      datos.personaId ?? null,
    ]
  );

  return {
    sobrevivienteId: datos.sobrevivienteId,
    absorbidoId: datos.absorbidoId,
    movido,
  };
}

/** El historial de precios de un servicio, para el formulario. */
export async function historialDePrecios(
  db: PoolClient,
  tenantId: string,
  servicioId: string
): Promise<Array<{ fecha: string; anterior: number | null; nuevo: number | null; quien: string | null }>> {
  const r = await db.query(
    `SELECT h.cambiado_en, h.precio_anterior::text, h.precio_nuevo::text, p.nombre AS quien
       FROM inv_precios_historial h
       LEFT JOIN personas p ON p.id = h.cambiado_por
      WHERE h.tenant_id = $1 AND h.servicio_id = $2 AND h.lista_id IS NULL
      ORDER BY h.cambiado_en DESC
      LIMIT 50`,
    [tenantId, servicioId]
  );
  return r.rows.map((f: any) => ({
    fecha: new Date(f.cambiado_en).toISOString(),
    anterior: f.precio_anterior === null ? null : Number(f.precio_anterior),
    nuevo: f.precio_nuevo === null ? null : Number(f.precio_nuevo),
    quien: f.quien,
  }));
}
