import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL LIBRO DE CONTROL DE MEDICAMENTOS CONTROLADOS (prompt 19, §4).
//
// Este archivo es el ÚNICO que escribe en `ctl_libro`, y lo hace desde
// `registrarMovimiento`: toda entrada y toda salida de un producto
// controlado deja su asiento en la misma transacción que el movimiento
// de stock. No hay un camino que mueva existencias sin escribir el
// libro, y no hay un camino que escriba el libro sin mover existencias
// —salvo el `arqueo`, que es constancia de lo contado, y el `ajuste`,
// que es la corrección con su motivo—.
//
// LO QUE **NO** HACE ESTE ARCHIVO, y está en la migración 224: calcular
// el saldo, encadenar el hash y rechazar el negativo. Eso lo hace un
// trigger. El motivo es que un `INSERT` directo —un script, una
// migración futura, una consola— tiene que quedar encadenado igual; si
// el cálculo viviera acá, bastaría con no pasar por acá para romper la
// cadena sin que nada avisara.
// ---------------------------------------------------------------------

export type TipoAsiento =
  | "entrada"
  | "administracion"
  | "dispensa"
  | "desecho"
  | "ajuste"
  | "arqueo";

export interface ProductoControlado {
  id: string;
  nombre: string;
  sustanciaId: string;
  sustancia: string;
  clase: "psicotropico" | "estupefaciente";
  /** La unidad en la que se lleva el libro: mg o mL. */
  unidadControl: string;
  /** Cuánta sustancia hay por unidad base. */
  concentracion: number | null;
  unidadBase: string;
  maximoPorReceta: number | null;
}

/**
 * ¿Este producto es controlado? Devuelve con qué se lleva su libro.
 *
 * Una sola consulta y un solo lugar que responde la pregunta: el resto
 * del sistema —inventario, atención, receta, caja— pregunta acá en vez
 * de mirar `sustancia_controlada_id` por su cuenta. Si mañana «ser
 * controlado» depende de algo más, cambia una función.
 */
export async function productoControlado(
  db: PoolClient,
  productoId: string
): Promise<ProductoControlado | null> {
  const r = await db.query<{
    id: string;
    nombre: string;
    sustancia_id: string;
    sustancia: string;
    clase: "psicotropico" | "estupefaciente";
    unidad_control: string | null;
    concentracion: string | null;
    unidad_base: string;
    maximo_por_receta: string | null;
  }>(
    `SELECT p.id, p.nombre, s.id AS sustancia_id, s.nombre AS sustancia, s.clase,
            p.unidad_control, p.concentracion, p.unidad_base, s.maximo_por_receta
       FROM inv_productos p
       JOIN ctl_sustancias s ON s.id = p.sustancia_controlada_id
      WHERE p.id = $1 AND s.activa`,
    [productoId]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id,
    nombre: f.nombre,
    sustanciaId: f.sustancia_id,
    sustancia: f.sustancia,
    clase: f.clase,
    // Sin unidad de control cargada se lleva el libro en la unidad base
    // del producto. Es lo honesto: inventar «mg» sin concentración
    // daría cantidades falsas en el libro de una autoridad.
    unidadControl: f.unidad_control ?? f.unidad_base,
    concentracion: f.concentracion === null ? null : Number(f.concentracion),
    unidadBase: f.unidad_base,
    maximoPorReceta: f.maximo_por_receta === null ? null : Number(f.maximo_por_receta),
  };
}

/**
 * Pasa una cantidad de la unidad del INVENTARIO a la del LIBRO.
 *
 * Un frasco de ketamina se inventaría en mL y el libro se lleva en mg:
 * 10 mL a 50 mg/mL son 500 mg. Si las dos unidades coinciden, o falta
 * la concentración, no se convierte —y no se inventa el factor—.
 */
export function aUnidadDeControl(p: ProductoControlado, cantidadBase: number): number {
  if (p.unidadControl === p.unidadBase) return cantidadBase;
  if (!p.concentracion) return cantidadBase;
  return Number((cantidadBase * p.concentracion).toFixed(4));
}

/** Y al revés, para descontar del stock lo que se administró en mg. */
export function aUnidadBase(p: ProductoControlado, cantidadControl: number): number {
  if (p.unidadControl === p.unidadBase) return cantidadControl;
  if (!p.concentracion) return cantidadControl;
  return Number((cantidadControl / p.concentracion).toFixed(4));
}

export interface AsientoNuevo {
  tenantId: string;
  productoId: string;
  loteId?: string | null;
  envaseId?: string | null;
  bodegaId?: string | null;
  tipo: TipoAsiento;
  /** Con signo: positivo entra, negativo sale. En unidad de control. */
  cantidad: number;
  unidad: string;
  responsableId?: string | null;
  testigoId?: string | null;
  atencionId?: string | null;
  pacienteId?: string | null;
  propietarioId?: string | null;
  movimientoId?: string | null;
  documento?: string | null;
  formularioOficial?: string | null;
  motivo?: string | null;
}

export interface AsientoEscrito {
  id: string;
  saldo: number;
  hash: string;
}

/**
 * Escribe un asiento. **El único camino.**
 *
 * Recibe la transacción abierta y no la abre: el asiento tiene que ser
 * atómico con el movimiento de stock que lo origina. Que el saldo quede
 * en negativo lo rechaza el trigger, y ese error sube tal cual: el
 * mensaje ya dice cuánto hay y cuánto se quiso sacar.
 */
export async function escribirAsiento(
  db: PoolClient,
  a: AsientoNuevo
): Promise<AsientoEscrito> {
  const r = await db.query<{ id: string; saldo: string; hash: string }>(
    `INSERT INTO ctl_libro (
       tenant_id, producto_id, lote_id, envase_id, bodega_id, tipo,
       cantidad, unidad, responsable_id, testigo_id, atencion_id,
       paciente_id, propietario_id, movimiento_id, documento,
       formulario_oficial, motivo,
       /* El trigger los sobrescribe; van en el INSERT porque son NOT
          NULL y porque así se ve que no los decide quien llama. */
       saldo, hash
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, 0, '')
     RETURNING id, saldo::text, hash`,
    [
      a.tenantId,
      a.productoId,
      a.loteId ?? null,
      a.envaseId ?? null,
      a.bodegaId ?? null,
      a.tipo,
      a.cantidad,
      a.unidad,
      a.responsableId ?? null,
      a.testigoId ?? null,
      a.atencionId ?? null,
      a.pacienteId ?? null,
      a.propietarioId ?? null,
      a.movimientoId ?? null,
      a.documento ?? null,
      a.formularioOficial ?? null,
      a.motivo ?? null,
    ]
  );
  return { id: r.rows[0].id, saldo: Number(r.rows[0].saldo), hash: r.rows[0].hash };
}

/**
 * El tipo de asiento que le corresponde a un movimiento de inventario.
 *
 * `null` = ese movimiento no se anota en el libro. Hoy solo los
 * traslados entre bodegas: la sustancia no sale de la clínica y el
 * saldo del libro no cambia. Queda dicho acá y no en un `if` suelto
 * para que la próxima persona vea la lista completa de decisiones.
 */
export function tipoDeAsientoPara(tipoMovimiento: string): TipoAsiento | null {
  switch (tipoMovimiento) {
    case "compra":
    case "devolucion_cliente":
    case "entrada_inicial":
      return "entrada";
    case "venta":
      return "dispensa";
    case "consumo_interno":
    case "uso_atencion":
      return "administracion";
    case "merma":
    case "vencimiento":
      return "desecho";
    case "ajuste_positivo":
    case "ajuste_negativo":
      return "ajuste";
    case "traslado_saliente":
    case "traslado_entrante":
      return null;
    default:
      // Un tipo nuevo de movimiento NO pasa en silencio: se anota como
      // ajuste, que obliga a mirarlo en el libro, en vez de perderse.
      return "ajuste";
  }
}

export interface FilaDelLibro {
  id: string;
  creadoEn: string;
  tipo: TipoAsiento;
  producto: string;
  lote: string | null;
  envase: string | null;
  cantidad: number;
  unidad: string;
  saldo: number;
  responsable: string | null;
  testigo: string | null;
  paciente: string | null;
  documento: string | null;
  formularioOficial: string | null;
  motivo: string | null;
  hash: string;
  hashAnterior: string | null;
}

/** El libro, con filtros. */
export async function verLibro(
  db: PoolClient,
  tenantId: string,
  filtros: {
    productoId?: string;
    loteId?: string;
    tipo?: TipoAsiento;
    responsableId?: string;
    desde?: string;
    hasta?: string;
    limite?: number;
  } = {}
): Promise<FilaDelLibro[]> {
  const cond: string[] = ["l.tenant_id = $1"];
  const args: unknown[] = [tenantId];
  const agregar = (sql: string, valor: unknown) => {
    args.push(valor);
    cond.push(sql.replace("$n", `$${args.length}`));
  };
  if (filtros.productoId) agregar("l.producto_id = $n", filtros.productoId);
  if (filtros.loteId) agregar("l.lote_id = $n", filtros.loteId);
  if (filtros.tipo) agregar("l.tipo = $n", filtros.tipo);
  if (filtros.responsableId) agregar("l.responsable_id = $n", filtros.responsableId);
  if (filtros.desde) agregar("l.creado_en >= $n::date", filtros.desde);
  if (filtros.hasta) agregar("l.creado_en < ($n::date + 1)", filtros.hasta);

  const r = await db.query(
    `SELECT l.id, l.creado_en, l.tipo, p.nombre AS producto, lo.numero AS lote,
            e.codigo AS envase, l.cantidad::text, l.unidad, l.saldo::text,
            r.nombre AS responsable, t.nombre AS testigo, pa.nombre AS paciente,
            l.documento, l.formulario_oficial, l.motivo, l.hash, l.hash_anterior
       FROM ctl_libro l
       JOIN inv_productos p ON p.id = l.producto_id
       LEFT JOIN inv_lotes lo ON lo.id = l.lote_id
       LEFT JOIN ctl_envases e ON e.id = l.envase_id
       LEFT JOIN personas r ON r.id = l.responsable_id
       LEFT JOIN personas t ON t.id = l.testigo_id
       LEFT JOIN pacientes pa ON pa.id = l.paciente_id
      WHERE ${cond.join(" AND ")}
      ORDER BY l.creado_en DESC, l.id DESC
      LIMIT ${Math.min(filtros.limite ?? 500, 2000)}`,
    args
  );
  return r.rows.map((f: any) => ({
    id: f.id,
    creadoEn: new Date(f.creado_en).toISOString(),
    tipo: f.tipo,
    producto: f.producto,
    lote: f.lote,
    envase: f.envase,
    cantidad: Number(f.cantidad),
    unidad: f.unidad,
    saldo: Number(f.saldo),
    responsable: f.responsable,
    testigo: f.testigo,
    paciente: f.paciente,
    documento: f.documento,
    formularioOficial: f.formulario_oficial,
    motivo: f.motivo,
    hash: f.hash,
    hashAnterior: f.hash_anterior,
  }));
}

export interface IntegridadDelLibro {
  integro: boolean;
  asientos: number;
  /** El primer asiento donde la cadena no cierra, si hay alguno. */
  rotoEn: { id: string; creadoEn: string; motivo: string } | null;
}

/**
 * Recalcula la cadena completa y dice si el libro está íntegro.
 *
 * SE RECALCULA EN LA BASE, con la misma función `digest` y la misma
 * fórmula del trigger. Si se recalculara en TypeScript, habría dos
 * fórmulas —la que escribe y la que verifica— y bastaría con que una
 * cambiara para que el libro se declarara roto sin estarlo, o íntegro
 * sin serlo.
 */
export async function verificarIntegridad(
  db: PoolClient,
  tenantId: string
): Promise<IntegridadDelLibro> {
  const r = await db.query<{
    id: string;
    creado_en: string;
    hash: string;
    hash_anterior: string | null;
    hash_esperado: string;
    hash_anterior_real: string | null;
  }>(
    `WITH ordenado AS (
       SELECT l.*,
              lag(l.hash) OVER (ORDER BY l.creado_en, l.id) AS hash_anterior_real
         FROM ctl_libro l
        WHERE l.tenant_id = $1
     )
     SELECT id, creado_en, hash, hash_anterior, hash_anterior_real,
            encode(digest(
              COALESCE(hash_anterior_real, '') || '|' ||
              tenant_id::text || '|' ||
              producto_id::text || '|' ||
              COALESCE(lote_id::text, '') || '|' ||
              tipo || '|' ||
              to_char(cantidad, 'FM999999999990.0000') || '|' ||
              to_char(saldo, 'FM999999999990.0000') || '|' ||
              COALESCE(responsable_id::text, '') || '|' ||
              COALESCE(testigo_id::text, '') || '|' ||
              COALESCE(motivo, ''),
              'sha256'), 'hex') AS hash_esperado
       FROM ordenado
      ORDER BY creado_en, id`,
    [tenantId]
  );

  for (const f of r.rows) {
    if (f.hash_anterior !== f.hash_anterior_real) {
      return {
        integro: false,
        asientos: r.rows.length,
        rotoEn: {
          id: f.id,
          creadoEn: new Date(f.creado_en).toISOString(),
          motivo: "El asiento no apunta al que lo precede: falta uno o se reordenaron.",
        },
      };
    }
    if (f.hash !== f.hash_esperado) {
      return {
        integro: false,
        asientos: r.rows.length,
        rotoEn: {
          id: f.id,
          creadoEn: new Date(f.creado_en).toISOString(),
          motivo: "El contenido del asiento no coincide con su huella: alguien lo cambió.",
        },
      };
    }
  }
  return { integro: true, asientos: r.rows.length, rotoEn: null };
}

/** El saldo actual por producto y lote, según el libro. */
export async function saldosDelLibro(
  db: PoolClient,
  tenantId: string,
  productoId?: string
): Promise<
  Array<{
    productoId: string;
    producto: string;
    loteId: string | null;
    lote: string | null;
    saldo: number;
    unidad: string;
    ultimoMovimiento: string;
  }>
> {
  const r = await db.query(
    `SELECT DISTINCT ON (l.producto_id, l.lote_id)
            l.producto_id, p.nombre AS producto, l.lote_id, lo.numero AS lote,
            l.saldo::text, l.unidad, l.creado_en
       FROM ctl_libro l
       JOIN inv_productos p ON p.id = l.producto_id
       LEFT JOIN inv_lotes lo ON lo.id = l.lote_id
      WHERE l.tenant_id = $1 AND ($2::uuid IS NULL OR l.producto_id = $2)
      ORDER BY l.producto_id, l.lote_id, l.creado_en DESC, l.id DESC`,
    [tenantId, productoId ?? null]
  );
  return r.rows.map((f: any) => ({
    productoId: f.producto_id,
    producto: f.producto,
    loteId: f.lote_id,
    lote: f.lote,
    saldo: Number(f.saldo),
    unidad: f.unidad,
    ultimoMovimiento: new Date(f.creado_en).toISOString(),
  }));
}
