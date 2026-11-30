import { PoolClient } from "pg";
import { indiceDelMes } from "../estacionalidad/indices";
import { Periodo } from "../metricas/diccionario";

// ---------------------------------------------------------------------
// DIAGNÓSTICOS DE INVENTARIO — prompt 16b, §1.
//
// El prompt del asesor dice: «Si alguno de esos módulos no dejó su
// diagnóstico, **se construye aquí, en el módulo dueño**, no dentro del
// agente». El inventario no había dejado el suyo —tenía existencias,
// kardex y alertas de vencimiento, no ABC, rotación, stock muerto ni
// quiebres—, así que vive acá, en `inventario/`, y la pantalla de
// inventario lo muestra sin IA.
//
// ---------------------------------------------------------------------
// LAS SEIS PREGUNTAS, Y DE DÓNDE SALE CADA UNA
// ---------------------------------------------------------------------
//
//   1. ABC por valor y por margen — qué pocos productos explican la
//      mayor parte de la plata.
//   2. Rotación y días de cobertura — cuánto dura lo que hay.
//   3. Stock muerto y capital inmovilizado — qué está dormido.
//   4. Quiebres y ventas perdidas — qué no se pudo vender.
//   5. Vencimientos y mermas — qué se va a perder y qué se perdió.
//   6. Mínimos y máximos sugeridos — qué pedir y cuánto.
//
// ---------------------------------------------------------------------
// EL QUIEBRE ES UNA RECONSTRUCCIÓN, NO UN REGISTRO
// ---------------------------------------------------------------------
//
// Nadie asienta «vino un cliente, pidió el antipulgas y no había». Esa
// venta perdida no está en ninguna tabla y no puede estar: no se puede
// registrar lo que no pasó.
//
// Lo que sí se puede es **reconstruir el saldo día por día desde los
// movimientos** y ver cuántos días el producto estuvo en cero. Con eso
// y la velocidad de venta de los días en que SÍ había, se estima lo que
// se dejó de vender. Es una estimación y viaja declarada como tal: la
// pantalla dice «estimado» y el método, y nunca se presenta como una
// venta medida.
// ---------------------------------------------------------------------

const SALIDAS = `('venta', 'atencion', 'consumo_interno')`;

export interface FilaAbc {
  productoId: string;
  nombre: string;
  linea: string | null;
  /** Lo que se vendió del producto en el período, a precio. */
  ingresos: number;
  /** Lo que costó. */
  costo: number;
  margen: number;
  /** El valor del inventario que hay hoy, a costo. */
  valorEnStock: number;
  /** A, B o C según el margen acumulado (80 / 95 / 100 %). */
  claseMargen: "A" | "B" | "C";
  /** A, B o C según el valor en stock. */
  claseValor: "A" | "B" | "C";
  acumuladoMargenPct: number;
}

/**
 * ABC por valor y por margen.
 *
 * DOS CLASIFICACIONES, NO UNA, y es el punto del diagnóstico: un
 * producto puede ser **A de valor** —tiene medio millón dormido en la
 * bodega— y **C de margen** —no deja nada—. Esa combinación es el peor
 * caso del inventario, y con una sola letra no se ve.
 *
 * Los cortes son los clásicos: A hasta el 80 % acumulado, B hasta el
 * 95 %, C el resto.
 */
export async function abc(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ filas: FilaAbc[]; lectura: string }> {
  const r = await db.query<{
    producto_id: string;
    nombre: string;
    linea: string | null;
    ingresos: string;
    costo: string;
    valor_stock: string;
  }>(
    `WITH ventas AS (
       SELECT pre.producto_id,
              sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)) AS ingresos,
              sum(COALESCE(m.cantidad_base * m.costo_unitario, 0)) AS costo
         FROM vta_cargos c
         JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
         LEFT JOIN inv_movimientos m ON m.id = c.movimiento_id
        WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
          AND c.creado_en::date BETWEEN $2::date AND $3::date
        GROUP BY 1
     ),
     stock AS (
       SELECT l.producto_id, sum(l.cantidad * l.costo_unitario) AS valor
         FROM inv_lotes l
        WHERE l.tenant_id = $1 AND l.cantidad > 0
        GROUP BY 1
     )
     SELECT pr.id AS producto_id, pr.nombre, pr.linea_negocio AS linea,
            COALESCE(v.ingresos, 0)::numeric(14,2)::text AS ingresos,
            COALESCE(v.costo, 0)::numeric(14,2)::text AS costo,
            COALESCE(s.valor, 0)::numeric(14,2)::text AS valor_stock
       FROM inv_productos pr
       LEFT JOIN ventas v ON v.producto_id = pr.id
       LEFT JOIN stock s ON s.producto_id = pr.id
      WHERE pr.tenant_id = $1 AND pr.activo
        AND (v.ingresos IS NOT NULL OR s.valor IS NOT NULL)`,
    [tenantId, p.desde, p.hasta]
  );

  const base = r.rows.map((f) => ({
    productoId: f.producto_id,
    nombre: f.nombre,
    linea: f.linea,
    ingresos: Number(f.ingresos),
    costo: Number(f.costo),
    margen: Math.round((Number(f.ingresos) - Number(f.costo)) * 100) / 100,
    valorEnStock: Number(f.valor_stock),
  }));

  const clasificar = (
    lista: typeof base,
    valor: (x: (typeof base)[number]) => number
  ): Map<string, { clase: "A" | "B" | "C"; acumulado: number }> => {
    const total = lista.reduce((s, x) => s + Math.max(0, valor(x)), 0);
    const ordenada = [...lista].sort((a, b) => valor(b) - valor(a));
    const salida = new Map<string, { clase: "A" | "B" | "C"; acumulado: number }>();
    let acumulado = 0;
    for (const x of ordenada) {
      // LA CLASE SE DECIDE CON EL ACUMULADO **ANTES** DE ESTE ÍTEM, y es
      // la convención del ABC, no un detalle: con el acumulado después,
      // un producto que solo explica el 89 % del valor del inventario
      // saldría «B», y un producto que explica el 100 % saldría «C». El
      // primero de la lista es A por definición.
      const antes = total > 0 ? (acumulado / total) * 100 : 0;
      acumulado += Math.max(0, valor(x));
      const pct = total > 0 ? (acumulado / total) * 100 : 0;
      salida.set(x.productoId, {
        clase: antes < 80 ? "A" : antes < 95 ? "B" : "C",
        acumulado: Math.round(pct * 10) / 10,
      });
    }
    return salida;
  };

  const porMargen = clasificar(base, (x) => x.margen);
  const porValor = clasificar(base, (x) => x.valorEnStock);

  const filas: FilaAbc[] = base
    .map((x) => ({
      ...x,
      claseMargen: porMargen.get(x.productoId)?.clase ?? "C",
      claseValor: porValor.get(x.productoId)?.clase ?? "C",
      acumuladoMargenPct: porMargen.get(x.productoId)?.acumulado ?? 100,
    }))
    .sort((a, b) => b.margen - a.margen);

  const a = filas.filter((f) => f.claseMargen === "A");
  const dormidos = filas.filter((f) => f.claseValor === "A" && f.claseMargen === "C");
  return {
    filas,
    lectura:
      filas.length === 0
        ? "No hay productos con ventas ni con existencia."
        : `${a.length} de ${filas.length} producto(s) explican el 80 % del margen del inventario.` +
          (dormidos.length > 0
            ? ` Y ${dormidos.length} tienen mucho capital en bodega y poco margen: ${dormidos
                .slice(0, 3)
                .map((f) => f.nombre)
                .join(", ")}.`
            : ""),
  };
}

export interface FilaRotacion {
  productoId: string;
  nombre: string;
  /** Unidades que salieron en el período. */
  salidas: number;
  existencia: number;
  /** Costo de lo que salió ÷ valor promedio en stock. Veces por año. */
  rotacionAnual: number | null;
  /** Cuántos días dura la existencia al ritmo del período. */
  diasCobertura: number | null;
  valorEnStock: number;
}

/**
 * Rotación y días de cobertura.
 *
 * EL DENOMINADOR ES EL STOCK DE HOY, no el promedio del período, y hay
 * que decirlo: el sistema no guarda el valor del inventario día por día,
 * así que el promedio no es reconstruible sin recorrer todos los
 * movimientos de todos los productos. Con el stock de hoy la rotación
 * sirve para comparar productos entre sí —que es la pregunta— y no para
 * publicar un indicador contable.
 *
 * LOS DÍAS DE COBERTURA SON LA CIFRA ÚTIL: «me queda para 8 días» se
 * entiende sin saber qué es la rotación.
 */
export async function rotacion(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ filas: FilaRotacion[]; dias: number; lectura: string }> {
  const dias = Math.max(
    1,
    Math.round(
      (new Date(p.hasta + "T00:00:00Z").getTime() - new Date(p.desde + "T00:00:00Z").getTime()) /
        86400000
    ) + 1
  );
  const r = await db.query<{
    producto_id: string;
    nombre: string;
    salidas: string;
    costo_salidas: string;
    existencia: string;
    valor_stock: string;
  }>(
    `WITH salidas AS (
       SELECT m.producto_id,
              sum(m.cantidad_base) AS unidades,
              sum(m.cantidad_base * m.costo_unitario) AS costo
         FROM inv_movimientos m
        WHERE m.tenant_id = $1 AND m.tipo IN ${SALIDAS}
          AND m.creado_en::date BETWEEN $2::date AND $3::date
        GROUP BY 1
     ),
     stock AS (
       SELECT l.producto_id, sum(l.cantidad) AS existencia,
              sum(l.cantidad * l.costo_unitario) AS valor
         FROM inv_lotes l WHERE l.tenant_id = $1 GROUP BY 1
     )
     SELECT pr.id AS producto_id, pr.nombre,
            COALESCE(s.unidades, 0)::text AS salidas,
            COALESCE(s.costo, 0)::numeric(14,2)::text AS costo_salidas,
            COALESCE(st.existencia, 0)::text AS existencia,
            COALESCE(st.valor, 0)::numeric(14,2)::text AS valor_stock
       FROM inv_productos pr
       LEFT JOIN salidas s ON s.producto_id = pr.id
       LEFT JOIN stock st ON st.producto_id = pr.id
      WHERE pr.tenant_id = $1 AND pr.activo
      ORDER BY pr.nombre`,
    [tenantId, p.desde, p.hasta]
  );

  const filas = r.rows.map((f) => {
    const salidas = Number(f.salidas);
    const existencia = Number(f.existencia);
    const valor = Number(f.valor_stock);
    const costoSalidas = Number(f.costo_salidas);
    const porDia = salidas / dias;
    return {
      productoId: f.producto_id,
      nombre: f.nombre,
      salidas,
      existencia,
      // Anualizada para que el número sea comparable con el de cualquier
      // otro período: «3 veces al año» no depende de si se miró un mes
      // o un trimestre.
      rotacionAnual:
        valor > 0 ? Math.round(((costoSalidas / valor) * (365 / dias)) * 100) / 100 : null,
      diasCobertura: porDia > 0 ? Math.round(existencia / porDia) : null,
      valorEnStock: valor,
    };
  });

  const criticos = filas.filter((f) => f.diasCobertura !== null && f.diasCobertura < 15);
  return {
    filas,
    dias,
    lectura:
      criticos.length === 0
        ? "Ningún producto con ventas tiene menos de 15 días de cobertura."
        : `${criticos.length} producto(s) tienen menos de 15 días de cobertura al ritmo de venta del período.`,
  };
}

export interface FilaStockMuerto {
  productoId: string;
  nombre: string;
  existencia: number;
  valorInmovilizado: number;
  /** Días desde la última salida. `null` si nunca salió. */
  diasSinMover: number | null;
  ultimaSalida: string | null;
  /** Si tiene lotes que además se vencen, es urgente. */
  vencePronto: boolean;
}

/**
 * Stock muerto y capital inmovilizado.
 *
 * «Sin movimiento en N días» con N configurable, 90 por omisión. Un
 * producto que nunca salió **cuenta**, con `diasSinMover: null`: es el
 * peor caso y con un `0` se mezclaría con lo que salió hoy.
 */
export async function stockMuerto(
  db: PoolClient,
  tenantId: string,
  dias = 90
): Promise<{ filas: FilaStockMuerto[]; capitalTotal: number; lectura: string }> {
  const r = await db.query<{
    producto_id: string;
    nombre: string;
    existencia: string;
    valor: string;
    ultima_salida: string | null;
    dias_sin_mover: number | null;
    vence_pronto: boolean;
  }>(
    `WITH stock AS (
       SELECT l.producto_id, sum(l.cantidad) AS existencia,
              sum(l.cantidad * l.costo_unitario) AS valor,
              bool_or(l.vencimiento_efectivo IS NOT NULL
                      AND l.vencimiento_efectivo <= CURRENT_DATE + INTERVAL '90 days') AS vence
         FROM inv_lotes l
        WHERE l.tenant_id = $1 AND l.cantidad > 0
        GROUP BY 1
     ),
     ultima AS (
       SELECT m.producto_id, max(m.creado_en)::date AS fecha
         FROM inv_movimientos m
        WHERE m.tenant_id = $1 AND m.tipo IN ${SALIDAS}
        GROUP BY 1
     )
     SELECT pr.id AS producto_id, pr.nombre,
            s.existencia::text, s.valor::numeric(14,2)::text,
            u.fecha::text AS ultima_salida,
            CASE WHEN u.fecha IS NULL THEN NULL
                 ELSE (CURRENT_DATE - u.fecha)::int END AS dias_sin_mover,
            COALESCE(s.vence, false) AS vence_pronto
       FROM inv_productos pr
       JOIN stock s ON s.producto_id = pr.id
       LEFT JOIN ultima u ON u.producto_id = pr.id
      WHERE pr.tenant_id = $1 AND pr.activo
        AND (u.fecha IS NULL OR u.fecha < CURRENT_DATE - ($2 || ' days')::interval)
      ORDER BY s.valor DESC`,
    [tenantId, dias]
  );
  const filas = r.rows.map((f) => ({
    productoId: f.producto_id,
    nombre: f.nombre,
    existencia: Number(f.existencia),
    valorInmovilizado: Number(f.valor),
    diasSinMover: f.dias_sin_mover,
    ultimaSalida: f.ultima_salida,
    vencePronto: f.vence_pronto,
  }));
  const capital = Math.round(filas.reduce((s, f) => s + f.valorInmovilizado, 0) * 100) / 100;
  const nunca = filas.filter((f) => f.diasSinMover === null).length;
  return {
    filas,
    capitalTotal: capital,
    lectura:
      filas.length === 0
        ? `Ningún producto con existencia lleva más de ${dias} días sin salir.`
        : `${filas.length} producto(s) llevan más de ${dias} días sin salir y tienen ` +
          `₡${Math.round(capital).toLocaleString("es-CR")} inmovilizados` +
          (nunca > 0 ? `, y ${nunca} nunca salieron` : "") +
          `. ${filas.filter((f) => f.vencePronto).length} además se vencen en los próximos 90 días.`,
  };
}

export interface FilaQuiebre {
  productoId: string;
  nombre: string;
  /** Días del período en que el saldo reconstruido estuvo en cero. */
  diasEnCero: number;
  /** Unidades por día en los días en que había. */
  ventaDiaria: number;
  unidadesPerdidasEstimadas: number;
  /** A precio de venta vigente. */
  ventaPerdidaEstimada: number;
}

/**
 * Quiebres y ventas perdidas, RECONSTRUIDOS.
 *
 * El saldo se reconstruye sumando los movimientos día por día, hacia
 * atrás desde hoy. Un día cuenta como quiebre cuando el saldo acumulado
 * hasta el día anterior es cero o menos.
 *
 * LA VENTA PERDIDA ES UNA ESTIMACIÓN y el método viaja con el número:
 * unidades por día en los días con stock × días en cero × precio. No
 * supone que el cliente habría comprado igual ni que se fue a otra
 * clínica: solo dice cuánto se habría vendido al ritmo propio.
 */
export async function quiebres(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ filas: FilaQuiebre[]; totalEstimado: number; metodo: string; lectura: string }> {
  // El saldo por producto y día, acumulado desde el primer movimiento.
  const r = await db.query<{
    producto_id: string;
    nombre: string;
    dia: string;
    saldo: string;
    precio: string | null;
  }>(
    `WITH delta AS (
       SELECT m.producto_id, m.creado_en::date AS dia,
              sum(CASE WHEN t.direccion = 'entrada' THEN m.cantidad_base ELSE -m.cantidad_base END) AS delta
         FROM inv_movimientos m
         JOIN inv_tipos_movimiento t ON t.codigo = m.tipo
        WHERE m.tenant_id = $1
        GROUP BY 1, 2
     )
     SELECT d.producto_id, pr.nombre, d.dia::text,
            sum(d.delta) OVER (PARTITION BY d.producto_id ORDER BY d.dia)::text AS saldo,
            (SELECT pre.precio_venta::text FROM inv_presentaciones pre
              WHERE pre.producto_id = d.producto_id AND pre.para_venta AND pre.activo
              ORDER BY pre.factor LIMIT 1) AS precio
       FROM delta d
       JOIN inv_productos pr ON pr.id = d.producto_id
      WHERE pr.tenant_id = $1 AND pr.activo
      ORDER BY d.producto_id, d.dia`,
    [tenantId]
  );

  const desde = new Date(p.desde + "T00:00:00Z").getTime();
  const hasta = new Date(p.hasta + "T00:00:00Z").getTime();
  const diasDelPeriodo = Math.max(1, Math.round((hasta - desde) / 86400000) + 1);

  interface Acc {
    nombre: string;
    precio: number;
    puntos: Array<{ dia: number; saldo: number }>;
  }
  const porProducto = new Map<string, Acc>();
  for (const f of r.rows) {
    const acc = porProducto.get(f.producto_id) ?? {
      nombre: f.nombre,
      precio: Number(f.precio ?? 0),
      puntos: [],
    };
    acc.puntos.push({ dia: new Date(f.dia + "T00:00:00Z").getTime(), saldo: Number(f.saldo) });
    porProducto.set(f.producto_id, acc);
  }

  // Las salidas del período, para la velocidad de venta.
  const salidas = await db.query<{ producto_id: string; unidades: string }>(
    `SELECT m.producto_id, sum(m.cantidad_base)::text AS unidades
       FROM inv_movimientos m
      WHERE m.tenant_id = $1 AND m.tipo IN ${SALIDAS}
        AND m.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  const vendidas = new Map(salidas.rows.map((f) => [f.producto_id, Number(f.unidades)]));

  const filas: FilaQuiebre[] = [];
  for (const [id, acc] of porProducto) {
    // Se recorre el período día por día con el saldo vigente de cada día.
    let i = 0;
    let saldo = 0;
    let diasEnCero = 0;
    for (let t = desde; t <= hasta; t += 86400000) {
      while (i < acc.puntos.length && acc.puntos[i].dia <= t) {
        saldo = acc.puntos[i].saldo;
        i += 1;
      }
      if (saldo <= 0) diasEnCero += 1;
    }
    if (diasEnCero === 0) continue;
    const unidades = vendidas.get(id) ?? 0;
    const diasConStock = diasDelPeriodo - diasEnCero;
    // Sin un solo día con stock no hay con qué estimar la velocidad: el
    // producto no se puede decir «perdido», se puede decir «no se tuvo».
    const ventaDiaria = diasConStock > 0 ? unidades / diasConStock : 0;
    const perdidas = Math.round(ventaDiaria * diasEnCero * 100) / 100;
    if (perdidas <= 0) continue;
    filas.push({
      productoId: id,
      nombre: acc.nombre,
      diasEnCero,
      ventaDiaria: Math.round(ventaDiaria * 100) / 100,
      unidadesPerdidasEstimadas: perdidas,
      ventaPerdidaEstimada: Math.round(perdidas * acc.precio * 100) / 100,
    });
  }
  filas.sort((a, b) => b.ventaPerdidaEstimada - a.ventaPerdidaEstimada);
  const total = Math.round(filas.reduce((s, f) => s + f.ventaPerdidaEstimada, 0) * 100) / 100;

  return {
    filas,
    totalEstimado: total,
    metodo:
      "El saldo se reconstruye sumando los movimientos día por día; un día cuenta como quiebre " +
      "cuando el saldo era cero o menos. La venta perdida se estima con la velocidad de venta de " +
      "los días en que SÍ había stock, al precio vigente. Es una estimación: nadie registra la " +
      "venta que no se hizo.",
    lectura:
      filas.length === 0
        ? "Ningún producto con ventas estuvo en cero durante el período."
        : `${filas.length} producto(s) estuvieron sin stock algún día del período. Venta perdida ` +
          `estimada: ₡${Math.round(total).toLocaleString("es-CR")}.`,
  };
}

export interface FilaSugerencia {
  productoId: string;
  nombre: string;
  existencia: number;
  consumoDiario: number;
  /** Plazo de entrega medido en las órdenes de compra reales. */
  diasEntrega: number;
  diasEntregaMedido: boolean;
  minimoSugerido: number;
  maximoSugerido: number;
  minimoActual: number;
  /** Cuánto pedir hoy para llegar al máximo. */
  pedirAhora: number;
  proveedor: string | null;
  /**
   * EL AJUSTE ESTACIONAL — prompt 13b, §6: «los puntos de reorden y las
   * cantidades sugeridas ajustados a la estación: la orden sugerida
   * antes del pico usa la demanda proyectada, no el promedio».
   *
   * Es el índice del mes que el pedido va a cubrir (hoy más el plazo de
   * entrega), de la línea de negocio del producto. `1` significa «este
   * mes es un mes normal»; `null`, que no hay índice con confianza
   * suficiente y la sugerencia quedó con el promedio.
   */
  indiceEstacional: number | null;
  /** El mes que el pedido cubre, para poder decirlo en la pantalla. */
  mesQueCubre: number;
  /** `true` cuando el índice movió la cantidad sugerida. */
  ajustadoPorEstacion: boolean;
}

/**
 * Mínimos y máximos sugeridos, y qué pedir esta semana.
 *
 * MÍNIMO = consumo diario × (plazo de entrega + días de seguridad).
 * MÁXIMO = mínimo + consumo de un ciclo de reposición (30 días).
 *
 * EL PLAZO DE ENTREGA SE MIDE, no se supone: es la mediana de los días
 * entre `enviada_en` y `recibida_en` de las órdenes de compra de ese
 * proveedor. Si el proveedor no tiene órdenes recibidas, se usa el
 * promedio de la clínica, y si tampoco hay, 7 días — y la fila dice
 * `diasEntregaMedido: false`, para que nadie confunda un supuesto con
 * una medición.
 *
 * `dias_stock_seguridad` sale de `inv_parametros`, que ya existe.
 */
export async function sugerenciasDeCompra(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{
  filas: FilaSugerencia[];
  diasSeguridad: number;
  plazoPorOmision: number;
  lectura: string;
}> {
  const par = await db.query<{ dias: number }>(
    `SELECT dias_stock_seguridad AS dias FROM inv_parametros WHERE tenant_id = $1`,
    [tenantId]
  );
  const diasSeguridad = par.rows[0]?.dias ?? 7;

  const plazos = await db.query<{ proveedor_id: string; dias: string }>(
    `SELECT proveedor_id,
            percentile_cont(0.5) WITHIN GROUP (
              ORDER BY GREATEST(0, (recibida_en::date - enviada_en::date))
            )::text AS dias
       FROM inv_ordenes_compra
      WHERE tenant_id = $1 AND enviada_en IS NOT NULL AND recibida_en IS NOT NULL
      GROUP BY 1`,
    [tenantId]
  );
  const porProveedor = new Map(plazos.rows.map((f) => [f.proveedor_id, Number(f.dias)]));
  const promedioClinica =
    plazos.rows.length > 0
      ? Math.round(
          plazos.rows.reduce((s, f) => s + Number(f.dias), 0) / plazos.rows.length
        )
      : null;

  const dias = Math.max(
    1,
    Math.round(
      (new Date(p.hasta + "T00:00:00Z").getTime() - new Date(p.desde + "T00:00:00Z").getTime()) /
        86400000
    ) + 1
  );

  const r = await db.query<{
    producto_id: string;
    nombre: string;
    existencia: string;
    salidas: string;
    minimo: string;
    proveedor_id: string | null;
    proveedor: string | null;
    linea_negocio: string | null;
  }>(
    `WITH salidas AS (
       SELECT m.producto_id, sum(m.cantidad_base) AS unidades
         FROM inv_movimientos m
        WHERE m.tenant_id = $1 AND m.tipo IN ${SALIDAS}
          AND m.creado_en::date BETWEEN $2::date AND $3::date
        GROUP BY 1
     ),
     stock AS (
       SELECT l.producto_id, sum(l.cantidad) AS existencia
         FROM inv_lotes l WHERE l.tenant_id = $1 GROUP BY 1
     )
     SELECT pr.id AS producto_id, pr.nombre,
            COALESCE(st.existencia, 0)::text AS existencia,
            COALESCE(s.unidades, 0)::text AS salidas,
            COALESCE(pr.minimo, 0)::text AS minimo,
            pr.proveedor_preferido_id AS proveedor_id,
            pv.nombre AS proveedor,
            pr.linea_negocio
       FROM inv_productos pr
       LEFT JOIN salidas s ON s.producto_id = pr.id
       LEFT JOIN stock st ON st.producto_id = pr.id
       LEFT JOIN inv_proveedores pv ON pv.id = pr.proveedor_preferido_id
      WHERE pr.tenant_id = $1 AND pr.activo
        AND COALESCE(s.unidades, 0) > 0
      ORDER BY pr.nombre`,
    [tenantId, p.desde, p.hasta]
  );

  // LA ESTACIONALIDAD DEL 13b, POR LÍNEA DE NEGOCIO.
  //
  // Se piden los índices UNA VEZ —no uno por producto—: son a lo sumo
  // una docena de líneas, y preguntar por producto serían cientos de
  // consultas para la misma respuesta.
  //
  // EL ÍNDICE QUE IMPORTA NO ES EL DE HOY: es el del mes que el pedido
  // va a cubrir. Un pedido que tarda 20 días en llegar y dura un mes
  // abastece noviembre y diciembre; pedir con el índice de octubre deja
  // a la clínica corta en diciembre, que es justo lo que el §6 pide
  // evitar («la orden sugerida antes del pico usa la demanda proyectada,
  // no el promedio»).
  const lineas = Array.from(new Set(r.rows.map((f) => f.linea_negocio ?? "otros")));
  const hoy = new Date();
  const indices = new Map<string, { indice: number; confianza: string; mes: number }>();
  for (const linea of lineas) {
    // El mes que el pedido cubre: hoy más el plazo típico de la clínica.
    const cubre = new Date(hoy.getTime());
    cubre.setUTCDate(cubre.getUTCDate() + (promedioClinica ?? 7) + diasSeguridad);
    const mes = cubre.getUTCMonth() + 1;
    const i = await indiceDelMes(db, tenantId, "linea", linea, mes);
    indices.set(linea, { indice: i.indice, confianza: i.confianza, mes });
  }

  const filas = r.rows.map((f) => {
    const consumoDiario = Number(f.salidas) / dias;
    const medido = f.proveedor_id !== null && porProveedor.has(f.proveedor_id);
    const plazo = medido
      ? (porProveedor.get(f.proveedor_id as string) as number)
      : (promedioClinica ?? 7);

    // CONFIANZA BAJA NO AJUSTA NADA. Es la misma regla que el calendario
    // de compras del 13b: un índice de cinco observaciones movería el
    // pedido por ruido, y pedir de más por ruido cuesta plata parada.
    const est = indices.get(f.linea_negocio ?? "otros");
    const usable = est && est.confianza !== "sin_dato" && est.confianza !== "baja";
    const factor = usable ? est!.indice : 1;

    const minimo = Math.ceil(consumoDiario * factor * (plazo + diasSeguridad));
    const maximo = Math.ceil(minimo + consumoDiario * factor * 30);
    const existencia = Number(f.existencia);
    return {
      productoId: f.producto_id,
      nombre: f.nombre,
      existencia,
      consumoDiario: Math.round(consumoDiario * 100) / 100,
      diasEntrega: plazo,
      diasEntregaMedido: medido,
      minimoSugerido: minimo,
      maximoSugerido: maximo,
      minimoActual: Number(f.minimo),
      pedirAhora: existencia <= minimo ? Math.max(0, maximo - existencia) : 0,
      proveedor: f.proveedor,
      indiceEstacional: usable ? Math.round(est!.indice * 100) / 100 : null,
      mesQueCubre: est?.mes ?? hoy.getUTCMonth() + 1,
      ajustadoPorEstacion: usable ? Math.abs(est!.indice - 1) >= 0.05 : false,
    };
  });

  const aPedir = filas.filter((f) => f.pedirAhora > 0);
  const ajustados = filas.filter((f) => f.ajustadoPorEstacion);
  return {
    filas,
    diasSeguridad,
    plazoPorOmision: promedioClinica ?? 7,
    lectura:
      (aPedir.length === 0
        ? "Ningún producto con ventas está en o debajo de su mínimo sugerido."
        : `${aPedir.length} producto(s) hay que pedir: están en o debajo del mínimo sugerido ` +
          `(consumo diario × índice del mes que cubre × (plazo de entrega + ${diasSeguridad} ` +
          `días de seguridad)).`) +
      (ajustados.length > 0
        ? ` En ${ajustados.length} de ellos la cantidad está ajustada por la estación del mes que ` +
          `el pedido va a cubrir; donde el índice no tiene confianza suficiente se usa el promedio.`
        : " Ninguna cantidad está ajustada por estación: la clínica todavía no tiene índices con" +
          " confianza suficiente, o el mes que el pedido cubre es un mes normal."),
  };
}

export interface FilaMerma {
  motivo: string;
  unidades: number;
  costo: number;
}

/** Lo que se perdió: mermas, vencimientos y ajustes negativos. */
export async function mermas(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ filas: FilaMerma[]; total: number; lectura: string }> {
  const r = await db.query<{ motivo: string; unidades: string; costo: string }>(
    `SELECT m.tipo AS motivo,
            sum(m.cantidad_base)::text AS unidades,
            sum(m.cantidad_base * m.costo_unitario)::numeric(14,2)::text AS costo
       FROM inv_movimientos m
      WHERE m.tenant_id = $1
        AND m.tipo IN ('merma', 'vencimiento', 'ajuste_negativo')
        AND m.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 3 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  const filas = r.rows.map((f) => ({
    motivo: f.motivo,
    unidades: Number(f.unidades),
    costo: Number(f.costo),
  }));
  const total = Math.round(filas.reduce((s, f) => s + f.costo, 0) * 100) / 100;
  return {
    filas,
    total,
    lectura:
      total === 0
        ? "No se perdió inventario en el período."
        : `Se perdieron ₡${Math.round(total).toLocaleString("es-CR")} de inventario en el período, ` +
          `entre mermas, vencimientos y ajustes negativos.`,
  };
}
