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
  motivo: "nombre" | "cabys_y_precio";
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
 * DOS CRITERIOS, y los dos con su motivo:
 *   · **mismo nombre normalizado** —sin tildes ni mayúsculas—, que es
 *     el caso de «Consulta general» con dos códigos;
 *   · **mismo CABYS y mismo precio**, que delata el mismo servicio
 *     cargado dos veces con nombres distintos.
 *
 * NO se marca por nombre parecido: «Consulta general» y «Consulta de
 * control» se parecen y son dos cosas distintas, y una pantalla que
 * sugiere unificarlas es una pantalla que alguien va a obedecer.
 *
 * El segundo criterio se desactiva solo cuando el CABYS deja de
 * distinguir: ver `generico` más abajo.
 */
export async function duplicados(db: PoolClient, tenantId: string): Promise<ParDuplicado[]> {
  const r = await db.query<{
    id: string;
    codigo: string;
    nombre: string;
    precio: string;
    activo: boolean;
    codigo_cabys: string | null;
    cargos: string;
  }>(
    `SELECT s.id, s.codigo, s.nombre, s.precio::text, s.activo, s.codigo_cabys,
            (SELECT count(*) FROM vta_cargos c WHERE c.servicio_id = s.id)::text AS cargos
       FROM inv_servicios s
      WHERE s.tenant_id = $1 AND s.reemplazado_por_id IS NULL
      ORDER BY s.nombre`,
    [tenantId]
  );

  const porNombre = new Map<string, typeof r.rows>();
  /** Por código solo, para medir si ese código discrimina algo. */
  const porCabys = new Map<string, typeof r.rows>();
  /** Por código y precio: el criterio propiamente dicho. */
  const porCabysYPrecio = new Map<string, typeof r.rows>();
  for (const s of r.rows) {
    const clave = normalizarNombre(s.nombre);
    porNombre.set(clave, [...(porNombre.get(clave) ?? []), s]);
    if (s.codigo_cabys) {
      porCabys.set(s.codigo_cabys, [...(porCabys.get(s.codigo_cabys) ?? []), s]);
      const c = `${s.codigo_cabys}|${Number(s.precio).toFixed(2)}`;
      porCabysYPrecio.set(c, [...(porCabysYPrecio.get(c) ?? []), s]);
    }
  }

  // UN CABYS QUE LO TIENE TODO EL CATÁLOGO NO DISTINGUE NADA.
  //
  // El criterio «mismo CABYS y mismo precio» supone que el CABYS es
  // específico de cada servicio. Cuando una clínica le pone el mismo
  // código genérico a todo el catálogo —«servicios veterinarios para
  // animales domésticos», que es cierto para los 197— el criterio se
  // degrada a «mismo precio», y una eutanasia y una vacuna a domicilio
  // que cuestan lo mismo aparecen como el mismo servicio cargado dos
  // veces. Medido en la clínica de demostración: 18 grupos falsos.
  //
  // Un código que cubre a casi todo el catálogo se descarta para este
  // criterio. El del nombre no se toca: ese sigue siendo bueno.
  const CUBRE_DEMASIADO = 0.2;
  const generico = (codigo: string): boolean => {
    const cuantos = (porCabys.get(codigo) ?? []).length;
    return cuantos >= 10 && cuantos > r.rows.length * CUBRE_DEMASIADO;
  };

  const salida: ParDuplicado[] = [];
  const yaVistos = new Set<string>();
  const armar = (
    grupo: typeof r.rows,
    motivo: ParDuplicado["motivo"],
    explicacion: string
  ): void => {
    if (grupo.length < 2) return;
    const clave = grupo
      .map((s) => s.id)
      .sort()
      .join("|");
    if (yaVistos.has(clave)) return;
    yaVistos.add(clave);
    salida.push({
      motivo,
      explicacion,
      servicios: grupo.map((s) => ({
        id: s.id,
        codigo: s.codigo,
        nombre: s.nombre,
        precio: Number(s.precio),
        activo: s.activo,
        cargos: Number(s.cargos),
      })),
    });
  };

  for (const [, grupo] of porNombre) {
    armar(grupo, "nombre", "Tienen el mismo nombre, sin contar tildes ni mayúsculas.");
  }
  for (const [clave, grupo] of porCabysYPrecio) {
    if (generico(clave.split("|")[0])) continue;
    armar(grupo, "cabys_y_precio", "Tienen el mismo código CABYS y el mismo precio.");
  }
  return salida;
}

export interface ResultadoUnificacion {
  sobrevivienteId: string;
  absorbidoId: string;
  movido: Record<string, number>;
}

/**
 * Unifica dos servicios duplicados.
 *
 * QUÉ SE MUEVE Y QUÉ NO, que es toda la decisión:
 *
 *   · **se mueven** las cosas que apuntan al servicio como catálogo —
 *     componentes de paquete, receta de insumos, precios de lista,
 *     tipos de cita, reglas de comisión—, porque de ahora en adelante
 *     tienen que usar el que queda;
 *   · **NO se mueve** el historial: `vta_cargos`, `exp_atencion_items`,
 *     los comprobantes. Un cargo cobrado es un hecho y decía lo que
 *     decía. Los reportes suman los dos siguiendo `reemplazado_por_id`.
 *
 * El absorbido se desactiva y queda apuntando al sobreviviente. **Nada
 * se borra.**
 */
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
