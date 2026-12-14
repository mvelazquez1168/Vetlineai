import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL COSTO DIRECTO DE UN CARGO — prompt 10b, §1 y §2.
//
// UNA SOLA DEFINICIÓN DE COSTO PARA TODO EL SISTEMA. El estado de
// resultados, la rentabilidad por producto, el margen del dashboard del
// 12 y el simulador usan este módulo: dos definiciones de costo son dos
// márgenes, y entonces la clínica no tiene ninguno.
//
// EL COSTO DIRECTO DE UN CARGO TIENE TRES COMPONENTES, y antes del 10b
// el diccionario del 12 solo contaba el primero:
//
//   1. PRODUCTO — lo que salió del inventario con la venta. Vive en el
//      movimiento que el cargo generó (`vta_cargos.movimiento_id`).
//   2. INSUMOS DEL SERVICIO — la gasa, el anestésico y el hilo de una
//      cirugía. Se descargan del inventario como movimientos de la
//      atención, pero NO quedan ligados al cargo del servicio, así que
//      no se podían sumar al margen de ese servicio. Se calculan desde
//      la receta (`inv_servicio_insumos`), que es justamente lo que la
//      §2 del 10b manda.
//   3. COMISIÓN — lo que la clínica le paga a quien hizo o refirió el
//      cargo. Está en `com_liquidacion_lineas` del 11.
//
// EL DEFECTO QUE ESTO CIERRA: hasta el 10b, el margen de una cirugía era
// su precio completo —no tenía costo de producto— y aparecía con el 100 %
// de margen, que es exactamente lo que la guía §8.3 prohíbe. La cirugía
// no es el ítem más rentable de la clínica; era el peor medido.
//
// ---------------------------------------------------------------------
// EL COSTO DE REPOSICIÓN, Y POR QUÉ NO EL DEL DÍA
// ---------------------------------------------------------------------
//
// El insumo de una receta se valora al ÚLTIMO costo conocido de ese
// producto, no al que regía el día del cargo. La receta no dice de qué
// lote salió la gasa, así que el costo por lote no es reconstruible; y
// la pregunta que la clínica se hace —«¿me sigue dando margen esta
// cirugía?»— se contesta con lo que cuesta reponer el insumo hoy, no
// con lo que costó en marzo. Queda declarado en el diccionario.
//
// ---------------------------------------------------------------------
// EL TIEMPO NO ESTÁ ACÁ
// ---------------------------------------------------------------------
//
// El costo del minuto de una persona y de una sala es un SUPUESTO que la
// clínica configura (`fin_costo_minuto`), no un desembolso asentado. Por
// eso no entra en el costo directo ni en el margen de contribución: entra
// aparte, en el «costo real del servicio» de la §2, que lo muestra como
// lo que es. Mezclarlos haría que el margen de contribución de la clínica
// cambiara cada vez que alguien edita un supuesto.
// ---------------------------------------------------------------------

/**
 * Costo de la receta de insumos de cada servicio, al último costo
 * conocido de cada producto. `$1` es el tenant.
 *
 * `incompleto` dice que algún insumo de la receta no tiene costo: el
 * total está subvaluado y la pantalla lo tiene que decir, nunca
 * presentarlo como el costo completo.
 */
/**
 * EL ÚLTIMO COSTO CONOCIDO DE UN PRODUCTO, en una sola definición.
 *
 * Es el `costo_unitario` del movimiento más reciente que lo traiga: una
 * compra, un ajuste con costo, un inventario inicial. Se devuelve como
 * texto de un `LATERAL` porque lo usan dos consultas --el costo de la
 * receta de un servicio y el detalle insumo por insumo de la pantalla--
 * y las dos tienen que decir el mismo número.
 *
 * Escribirlo dos veces es lo que hace que la pantalla muestre ₡1 200 de
 * costo y el reporte ₡1 350 sin que nadie entienda por qué.
 */
export function ultimoCostoConocido(producto: string, tenant: string): string {
  return `LEFT JOIN LATERAL (
        SELECT m.costo_unitario AS costo
          FROM inv_movimientos m
         WHERE m.tenant_id = ${tenant}
           AND m.producto_id = ${producto}
           AND m.costo_unitario IS NOT NULL
           AND m.costo_unitario > 0
         ORDER BY m.creado_en DESC
         LIMIT 1
      ) cu ON true`;
}

export const CTE_COSTO_RECETA = `
  costo_receta AS (
    SELECT si.servicio_id,
           sum(si.cantidad * pre.factor * COALESCE(cu.costo, 0))::numeric(14,4) AS costo,
           bool_or(cu.costo IS NULL) AS incompleto,
           count(*)::int AS insumos
      FROM inv_servicio_insumos si
      JOIN inv_presentaciones pre ON pre.id = si.presentacion_id
      ${ultimoCostoConocido("pre.producto_id", "si.tenant_id")}
     WHERE si.tenant_id = $1
     GROUP BY si.servicio_id
  )
`;

/**
 * La comisión aprobada de cada cargo. Las liquidaciones en BORRADOR no
 * entran: todavía nadie se comprometió a pagarlas, y meterlas al costo
 * haría que el margen de un mes cambiara cuando alguien abre un
 * borrador y lo descarta.
 */
export const CTE_COMISION_POR_CARGO = `
  comision_cargo AS (
    SELECT cl.cargo_id, sum(cl.monto)::numeric(14,2) AS comision
      FROM com_liquidacion_lineas cl
      JOIN com_liquidaciones l ON l.id = cl.liquidacion_id
     WHERE cl.tenant_id = $1
       AND l.estado = 'aprobada'
       AND cl.cargo_id IS NOT NULL
     GROUP BY cl.cargo_id
  )
`;

/**
 * El costo directo de un cargo, en una sola expresión, para usar dentro
 * de una consulta que ya tenga `vta_cargos c` y los dos CTE de arriba
 * unidos como `cr` (costo_receta) y `cc` (comision_cargo), más el
 * movimiento del producto como `m`.
 */
export const COSTO_DIRECTO = `
  (
    -- EL COSTO DEL MOVIMIENTO SIEMPRE GANA: es lo que costó ESA unidad.
    -- El costo de referencia del producto es el respaldo para los cargos
    -- que no tienen movimiento, y solo para ellos.
    --
    -- Medicavet entra con 48 868 cargos importados de Digital Vet y CERO
    -- movimientos de inventario —el inventario es una fase posterior—.
    -- Sin este respaldo, 30 475 cargos de producto costaban 0, su margen
    -- salía del 100 % y Rentabilidad los listaba todos como «sin costo
    -- cargado». El día que enciendan el inventario, cada venta nueva se
    -- costea con su compra real y esta rama deja de intervenir sola.
    COALESCE(
      m.cantidad_base * m.costo_unitario,
      prod_ref.costo_referencia * c.cantidad,
      0
    )
    + COALESCE(cr.costo, 0) * c.cantidad
    + COALESCE(cc.comision, 0)
  )
`;

/**
 * ¿El costo de este cargo es una ESTIMACIÓN o es el costo real?
 *
 * Hace falta que la pantalla lo pueda decir. Un margen calculado con el
 * costo de lista no es el margen: es una estimación, y presentarla como
 * un hecho es lo que convierte un reporte en una decisión equivocada.
 */
export const COSTO_ES_ESTIMADO = `
  (m.id IS NULL AND prod_ref.costo_referencia IS NOT NULL)
`;

/**
 * El `FROM` compartido: el cargo con sus tres fuentes de costo y con el
 * consumo de paquete que le reconoce ingreso.
 *
 * El `LEFT JOIN` del consumo es lo que hace que `INGRESO_CARGO` pueda
 * sumarlo. Va acá y no en cada consulta por el mismo motivo que el
 * resto: un `FROM` repetido es un `FROM` que se desincroniza.
 */
export const FROM_CARGOS_CON_COSTO = `
  FROM vta_cargos c
  LEFT JOIN inv_movimientos m ON m.id = c.movimiento_id
  LEFT JOIN costo_receta cr ON cr.servicio_id = c.servicio_id
  LEFT JOIN comision_cargo cc ON cc.cargo_id = c.id
  LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
  -- El producto del cargo, SOLO para su costo de referencia. Se une por
  -- la presentación porque es lo que el cargo guarda; un cargo de
  -- servicio no tiene presentación y no entra por acá.
  LEFT JOIN inv_presentaciones pres_ref ON pres_ref.id = c.presentacion_id
  LEFT JOIN inv_productos prod_ref ON prod_ref.id = pres_ref.producto_id
`;

/**
 * «Sin costo cargado»: un cargo cuyo costo directo es cero teniendo algo
 * que costar. Es la regla de la guía §8.3: nunca se muestra como 100 %
 * de margen, se cuenta aparte y se lleva a la lista para completarlo.
 *
 * Un servicio SIN RECETA no es un servicio sin costo: es un servicio al
 * que nadie le cargó la receta. Los dos casos se cuentan igual acá —hay
 * que completarlos— y la pantalla distingue cuál es cuál.
 */
export const SIN_COSTO = `
  (
    (c.presentacion_id IS NOT NULL AND COALESCE(m.costo_unitario, 0) = 0)
    OR (c.servicio_id IS NOT NULL AND COALESCE(cr.costo, 0) = 0)
  )
`;

/**
 * EL INGRESO DE UN CARGO, Y POR QUÉ SUMA EL PAQUETE.
 *
 * Un cargo normal es cantidad × precio menos el descuento. Pero desde el
 * 15b hay cargos **a ₡0 que sí generaron ingreso**: la sesión que el
 * cliente consume de un paquete prepagado, que pagó hace tres meses.
 *
 * Si el ingreso fuera solo el del cargo, una vacuna consumida del
 * paquete entraría con su COSTO —la vacuna sale del inventario— y con
 * ingreso cero, y el margen de vacunación se iría a negativo por una
 * venta que sí se cobró. El valor reconocido del consumo es exactamente
 * lo que esa sesión vale, congelado al vender el paquete, y se suma acá:
 * en el único lugar donde se define qué es el ingreso de un cargo.
 */
export const INGRESO_CARGO = `
  ((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0) + COALESCE(pc.valor_reconocido, 0))
`;

/**
 * UNA VENTA ANULADA NO ES UN INGRESO, aunque el cargo siga vivo.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE ESTO CIERRA
 * ---------------------------------------------------------------------
 *
 * Anular una cuenta pone `vta_cuentas.estado = 'anulada'` y NO toca
 * `vta_cargos.anulado_en` de sus líneas. Así que toda consulta que
 * filtrara solo `c.anulado_en IS NULL` seguía contando esas líneas como
 * ingreso.
 *
 * Medido en la base local el 9 de diciembre de 2026: **19 cuentas
 * anuladas con 17 cargos sin anular dentro**. Dos de los ocho
 * consumidores de `INGRESO_CARGO` sí lo excluían —el gasto histórico de
 * «Por recuperar» y la ficha del cliente— y seis no, así que la misma
 * pregunta («cuánto dejó este cliente») tenía dos respuestas según la
 * pantalla.
 *
 * Es el mismo defecto que D-022 pero en la otra dirección: ahí faltaba
 * sumar el consumo del paquete, acá sobraba sumar la venta anulada.
 *
 * ---------------------------------------------------------------------
 * CÓMO SE USA
 * ---------------------------------------------------------------------
 *
 * Requiere la cuenta unida como `cu`. Donde la consulta no une la
 * cuenta, no se puede aplicar: queda anotado en el informe en vez de
 * agregar un join silencioso que cambie los conteos de arriba.
 */
export const CUENTA_NO_ANULADA = `
  COALESCE(cu.estado, 'cobrada') <> 'anulada'
`;

export const CARGOS_DEL_PERIODO = `
  c.tenant_id = $1
  AND c.anulado_en IS NULL
  AND c.creado_en::date BETWEEN $2::date AND $3::date
`;

// =====================================================================
// EL COSTO POR MINUTO (§2)
// =====================================================================

export interface CostoMinuto {
  ambito: "rol" | "sala";
  clave: string;
  /** El nombre legible: «Médico», «Quirófano 1». */
  etiqueta: string;
  costoMinuto: number;
  vigenteDesde: string;
  nota: string | null;
}

/**
 * Los costos por minuto vigentes a una fecha: para cada rol y cada sala,
 * la fila más reciente cuya vigencia ya empezó.
 */
export async function costosPorMinuto(
  db: PoolClient,
  tenantId: string,
  aFecha: string
): Promise<CostoMinuto[]> {
  const r = await db.query<{
    ambito: "rol" | "sala";
    clave: string;
    etiqueta: string;
    costo_minuto: string;
    vigente_desde: string;
    nota: string | null;
  }>(
    `SELECT DISTINCT ON (cm.ambito, cm.clave)
            cm.ambito, cm.clave,
            COALESCE(r.nombre, s.nombre, cm.clave) AS etiqueta,
            cm.costo_minuto::text, cm.vigente_desde::text, cm.nota
       FROM fin_costo_minuto cm
       LEFT JOIN roles r ON cm.ambito = 'rol' AND r.codigo = cm.clave
       LEFT JOIN salas s ON cm.ambito = 'sala' AND s.id::text = cm.clave
      WHERE cm.tenant_id = $1 AND cm.vigente_desde <= $2::date
      ORDER BY cm.ambito, cm.clave, cm.vigente_desde DESC`,
    [tenantId, aFecha]
  );
  return r.rows.map((f) => ({
    ambito: f.ambito,
    clave: f.clave,
    etiqueta: f.etiqueta,
    costoMinuto: Number(f.costo_minuto),
    vigenteDesde: f.vigente_desde,
    nota: f.nota,
  }));
}

export interface CostoMinutoInvalido {
  mensaje: string;
}

export async function guardarCostoMinuto(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: {
    ambito: "rol" | "sala";
    clave: string;
    costoMinuto: number;
    vigenteDesde: string;
    nota?: string | null;
  }
): Promise<void> {
  if (d.ambito !== "rol" && d.ambito !== "sala") {
    throw new CostoMinutoError("El ámbito del costo por minuto es «rol» o «sala».");
  }
  if (!Number.isFinite(d.costoMinuto) || d.costoMinuto < 0) {
    throw new CostoMinutoError("El costo por minuto no puede ser negativo.");
  }
  // LA PROMESA DE LA COLUMNA `clave` SE VERIFICA ACÁ, que es donde se
  // escribe: la migración explica por qué no puede ser una FK.
  const existe =
    d.ambito === "rol"
      ? await db.query(`SELECT 1 FROM roles WHERE codigo = $1`, [d.clave])
      : await db.query(`SELECT 1 FROM salas WHERE id = $1::uuid AND tenant_id = $2`, [
          d.clave,
          tenantId,
        ]);
  if (existe.rowCount === 0) {
    throw new CostoMinutoError(
      d.ambito === "rol" ? `No existe el rol «${d.clave}».` : "No existe esa sala en la clínica."
    );
  }
  await db.query(
    `INSERT INTO fin_costo_minuto
       (tenant_id, ambito, clave, costo_minuto, vigente_desde, nota, creado_por)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7)
     ON CONFLICT (tenant_id, ambito, clave, vigente_desde) DO UPDATE
       SET costo_minuto = EXCLUDED.costo_minuto, nota = EXCLUDED.nota,
           creado_por = EXCLUDED.creado_por`,
    [tenantId, d.ambito, d.clave, d.costoMinuto, d.vigenteDesde, d.nota ?? null, personaId]
  );
}

export class CostoMinutoError extends Error {}

export interface CostoDelServicio {
  servicioId: string;
  servicio: string;
  lineaNegocio: string | null;
  precio: number;
  duracionMin: number;
  insumos: number;
  insumosIncompletos: boolean;
  /** Minutos × costo del minuto del rol que lo hace. Es un supuesto. */
  tiempoPersonal: number;
  tiempoSala: number;
  /** Insumos + tiempo. La §2 lo llama «costo real del servicio». */
  total: number;
  /** Lo que falta para que este costo sea completo. */
  faltantes: string[];
}

/**
 * El costo real de un servicio: su receta de insumos más el tiempo de
 * personal y de sala.
 *
 * EL ROL QUE LO HACE: se usa el costo por minuto del rol `medico` para
 * los servicios de especialidad clínica y el del rol que la clínica haya
 * configurado para la línea en los demás. Si no hay costo por minuto
 * cargado, el tiempo vale cero y `faltantes` lo dice: un cero silencioso
 * convertiría un supuesto que falta en un costo que no existe.
 */
export async function costoDeServicios(
  db: PoolClient,
  tenantId: string,
  aFecha: string
): Promise<CostoDelServicio[]> {
  const costos = await costosPorMinuto(db, tenantId, aFecha);
  const porRol = new Map(costos.filter((c) => c.ambito === "rol").map((c) => [c.clave, c]));
  const salas = costos.filter((c) => c.ambito === "sala");
  // El costo de sala que se aplica es el PROMEDIO de las salas con costo
  // cargado: el servicio no dice en qué sala se hace, y elegir la más
  // cara o la más barata sería inventar el dato.
  const costoSala =
    salas.length > 0 ? salas.reduce((s, c) => s + c.costoMinuto, 0) / salas.length : null;

  const r = await db.query<{
    id: string;
    nombre: string;
    linea_negocio: string | null;
    precio: string;
    duracion_min: number | null;
    costo: string | null;
    incompleto: boolean | null;
    insumos: number | null;
  }>(
    `WITH ${CTE_COSTO_RECETA}
     SELECT s.id, s.nombre, s.linea_negocio, s.precio::text, s.duracion_min,
            cr.costo::text, cr.incompleto, cr.insumos
       FROM inv_servicios s
       LEFT JOIN costo_receta cr ON cr.servicio_id = s.id
      WHERE s.tenant_id = $1 AND s.activo
      ORDER BY s.nombre`,
    [tenantId]
  );

  const costoMedico = porRol.get("medico")?.costoMinuto ?? null;
  return r.rows.map((f) => {
    const duracion = f.duracion_min ?? 0;
    const insumos = Math.round(Number(f.costo ?? 0) * 100) / 100;
    const tiempoPersonal = costoMedico === null ? 0 : Math.round(costoMedico * duracion * 100) / 100;
    const tiempoSala = costoSala === null ? 0 : Math.round(costoSala * duracion * 100) / 100;
    const faltantes: string[] = [];
    if (!f.insumos) faltantes.push("no tiene receta de insumos cargada");
    else if (f.incompleto) faltantes.push("algún insumo de la receta no tiene costo");
    if (costoMedico === null) faltantes.push("no hay costo por minuto del personal");
    if (costoSala === null) faltantes.push("no hay costo por minuto de sala");
    if (!duracion) faltantes.push("el servicio no tiene duración cargada");
    return {
      servicioId: f.id,
      servicio: f.nombre,
      lineaNegocio: f.linea_negocio,
      precio: Number(f.precio),
      duracionMin: duracion,
      insumos,
      insumosIncompletos: Boolean(f.incompleto),
      tiempoPersonal,
      tiempoSala,
      total: Math.round((insumos + tiempoPersonal + tiempoSala) * 100) / 100,
      faltantes,
    };
  });
}

// =====================================================================
// EL INGRESO DE LA VENTA: UNA SOLA FUNCIÓN PARA TODO EL SISTEMA
// =====================================================================
//
// D-022. «Cuánto vendimos» se contestaba desde DOS tablas distintas:
// Finanzas sumaba `vta_cargos` y Reportes, Inicio, el asesor, Ventas y
// estacionalidad y las exportaciones sumaban `fact_comprobantes`. En
// Medicavet, que no tiene ni un comprobante porque la factura
// electrónica arranca en enero, eso daba **₡0 en una pantalla y ₡7,2
// millones en la otra** para el mismo mes.
//
// La venta es la venta: lo que la clínica cobró, esté facturado
// electrónicamente o no. El comprobante es la vista FISCAL de esa venta
// y tiene su propia cifra —«Facturado electrónicamente»—, que para
// Medicavet hoy es ₡0 y es correcto que lo sea.
//
// NO SE PUEDEN SUMAR LAS DOS. Se verificó: `fact_comprobantes` no tiene
// ninguna columna que lo ligue a `vta_cuentas` —se buscaron `%cuenta%`,
// `%vta%`, `%sesion%`, `%origen%`—, así que no hay por dónde unirlas sin
// contar doble. Queda en el backlog, con fecha para antes del 1 de
// enero.
//
// Esta función vive acá, al lado de `INGRESO_CARGO`, a propósito: quien
// venga a cambiar la definición del ingreso ve las dos cosas juntas y no
// puede cambiar una sin ver la otra.

export interface PeriodoDeVenta {
  desde: string;
  hasta: string;
}

/**
 * Lo que la clínica vendió en el período, del cargo mismo.
 *
 * Mismo `INGRESO_CARGO` y mismo `CARGOS_DEL_PERIODO` que usan el estado
 * de resultados y la rentabilidad, así que las dos pantallas no pueden
 * dar números distintos.
 */
export async function ingresoDeVenta(
  db: PoolClient,
  tenantId: string,
  p: PeriodoDeVenta
): Promise<number> {
  const r = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(${INGRESO_CARGO}), 0)::numeric(14,2)::text AS total
       FROM vta_cargos c
       LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
      WHERE ${CARGOS_DEL_PERIODO}`,
    [tenantId, p.desde, p.hasta]
  );
  return Number(r.rows[0].total);
}

/** Las cuentas cobradas del período, para el ticket promedio. */
export async function cuentasDeVenta(
  db: PoolClient,
  tenantId: string,
  p: PeriodoDeVenta
): Promise<number> {
  // SE CUENTAN LAS CUENTAS QUE TIENEN CARGOS DEL PERÍODO, no las que
  // tienen `cerrada_en` en el período.
  //
  // `cerrada_en` se leía sin la zona de la clínica, y en Medicavet
  // **21 306 de 21 313** cuentas cobradas tienen el día de cierre
  // distinto al de apertura por eso. El ticket promedio salía de dividir
  // el ingreso de unos días entre las cuentas de otros.
  const r = await db.query<{ n: number }>(
    `SELECT count(DISTINCT c.cuenta_id)::int AS n
       FROM vta_cargos c
      WHERE ${CARGOS_DEL_PERIODO}`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows[0].n;
}

/** El detalle que compone el ingreso. Mismo `WHERE` que el total. */
export async function listaDeIngresoDeVenta(
  db: PoolClient,
  tenantId: string,
  p: PeriodoDeVenta
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT c.creado_en::date::text AS fecha,
            cu.numero AS cuenta,
            COALESCE(pr.nombre, cu.cliente_nombre, 'Contado') AS cliente,
            c.descripcion,
            pac.nombre AS paciente,
            c.linea_negocio,
            (${INGRESO_CARGO})::numeric(14,2) AS monto,
            c.id
       FROM vta_cargos c
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
       LEFT JOIN propietarios pr ON pr.id = cu.propietario_id
       LEFT JOIN pacientes pac ON pac.id = c.paciente_id
      WHERE ${CARGOS_DEL_PERIODO}
      ORDER BY c.creado_en DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}
