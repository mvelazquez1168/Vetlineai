import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { politicaNumero } from "../clinica/politicas";
import { indiceDelMes } from "../estacionalidad/indices";
import { resumenIva } from "./iva";

// ---------------------------------------------------------------------
// FLUJO DE CAJA PROYECTADO — prompt 10b, §3.
//
// LA PREGUNTA QUE CONTESTA ES «¿CUÁNDO?», NO «¿CUÁNTO?». La dueña de una
// clínica no necesita saber que va a tener ₡3 412 118 el 14 de febrero;
// necesita saber que la segunda semana de febrero no le alcanza para la
// planilla. Por eso la salida es por semana, con una semana marcada, y
// no un número grande al final.
//
// LO COMPROMETIDO Y LO ESTIMADO VAN SEPARADOS, SIEMPRE. Una cuenta por
// pagar con fecha de vencimiento es un hecho; la venta de la semana que
// viene es un promedio ajustado por estacionalidad. Sumarlos en una sola
// columna haría que la proyección se lea con la misma confianza, y la
// mitad de ella es una estimación.
//
// ---------------------------------------------------------------------
// EL DATO QUE FALTA, Y CÓMO SE TRATA
// ---------------------------------------------------------------------
//
// El prompt dice: «Saldo inicial: el efectivo y los bancos que registre
// el cierre diario del 10a». **El cierre diario del 10a no registra un
// saldo de bancos.** Registra el efectivo del día, los depósitos y las
// conciliaciones; `fin_cuentas_banco` tiene el nombre y la terminación
// de cada cuenta, y ninguna columna de saldo. No existe un libro de
// tesorería en el sistema.
//
// NO SE INVENTA UNA COLUMNA DE SALDO. Lo que se hace es:
//
//   1. derivar la POSICIÓN ACUMULADA de lo que el sistema sí registró
//      —cobros, depósitos, pagos y gastos—, que es correcta como
//      VARIACIÓN pero arranca en cero el día que la clínica empezó a
//      usar el sistema;
//   2. dejar que la pantalla escriba el saldo real de hoy, porque la
//      dueña lo mira en la app del banco en diez segundos;
//   3. decir cuál de los dos se usó, en la respuesta y en la pantalla.
//
// Un saldo inicial equivocado no corre la curva: la CORRE ENTERA, y con
// ella la semana de la alerta, que es justamente lo único que esta
// pantalla existe para decir. Por eso se declara y no se esconde.
// ---------------------------------------------------------------------

export interface FilaDeFlujo {
  /** El lunes de la semana, en ISO. */
  semana: string;
  etiqueta: string;
  saldoInicial: number;
  entradasComprometidas: number;
  entradasEstimadas: number;
  salidasComprometidas: number;
  salidasEstimadas: number;
  saldoFinal: number;
  /** El saldo proyectado bajó del mínimo configurado. */
  alerta: boolean;
  /** Qué compone la fila, para abrirla. */
  detalle: Array<{
    concepto: string;
    tipo: "entrada" | "salida";
    naturaleza: "comprometido" | "estimado";
    monto: number;
    origen: string;
  }>;
}

export interface ProyeccionDeFlujo {
  desde: string;
  semanas: FilaDeFlujo[];
  saldoInicial: number;
  origenDelSaldo: "escrito" | "derivado";
  saldoMinimo: number;
  /** La primera semana que baja del mínimo. `null` si ninguna. */
  primeraAlerta: string | null;
  lectura: string;
  supuestos: string[];
}

function lunesDe(f: Date): string {
  const d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()));
  const dia = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - ((dia + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * La posición de caja y bancos derivada de los flujos que el sistema
 * registró. Correcta como variación, incompleta como saldo: lo que la
 * clínica tenía antes de usar el sistema no está en ninguna tabla.
 */
export async function posicionDerivada(
  db: PoolClient,
  tenantId: string
): Promise<{ total: number; componentes: Array<{ concepto: string; monto: number }> }> {
  // DEFECTO REAL, encontrado construyendo el 15b: esto filtraba
  // `co.estado = 'cobrado'` y el CHECK de `vta_cobros` solo admite
  // «aplicado» y «anulado». No fallaba: devolvía CERO. La posición
  // derivada daba 0 y la venta proyectada del flujo daba 0, así que la
  // proyección mostraba solo lo comprometido y nadie lo habría notado
  // —un cero es un número creíble en una clínica nueva—.
  //
  // Lo encontró el verificador del 15b al insertar un cobro de prueba y
  // chocar contra el CHECK. Es el mejor argumento a favor de que los
  // fixtures inserten por el camino real.
  const cobros = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(co.total), 0)::numeric(14,2)::text AS total
       FROM vta_cobros co
      WHERE co.tenant_id = $1 AND co.anulado_en IS NULL AND co.estado = 'aplicado'`,
    [tenantId]
  );
  const pagos = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(p.monto), 0)::numeric(14,2)::text AS total
       FROM fin_pagos p
      WHERE p.tenant_id = $1 AND p.anulado_en IS NULL`,
    [tenantId]
  );
  const gastos = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(g.monto), 0)::numeric(14,2)::text AS total
       FROM fin_gastos g
      WHERE g.tenant_id = $1 AND g.estado = 'real' AND g.cuenta_pagar_id IS NULL`,
    [tenantId]
  );
  const componentes = [
    { concepto: "Cobros registrados", monto: Number(cobros.rows[0].total) },
    { concepto: "Pagos a proveedores", monto: -Number(pagos.rows[0].total) },
    { concepto: "Gastos pagados de contado", monto: -Number(gastos.rows[0].total) },
  ];
  return {
    total: Math.round(componentes.reduce((s, c) => s + c.monto, 0) * 100) / 100,
    componentes,
  };
}

export async function proyeccionDeFlujo(
  db: PoolClient,
  tenantId: string,
  opciones: { semanas?: number; saldoInicial?: number | null; desde?: string } = {}
): Promise<ProyeccionDeFlujo> {
  const semanasPedidas = Math.min(
    13,
    Math.max(4, opciones.semanas ?? (await politicaNumero(db, tenantId, "flujo.semanas")))
  );
  const saldoMinimo = await politicaNumero(db, tenantId, "flujo.saldo_minimo");
  const semanasPromedio = await politicaNumero(db, tenantId, "flujo.semanas_promedio");

  // EL DÍA DE LA CLÍNICA (D-010): la proyección arranca el lunes de
  // ESTA semana, y a las 19:00 de Costa Rica el día del servidor ya es
  // mañana —en un domingo a la noche, eso corría la proyección una
  // semana entera—.
  const hoy = opciones.desde ?? (await hoyEnLaClinica(db, tenantId));
  const primerLunes = lunesDe(new Date(hoy + "T00:00:00Z"));
  const limite = sumarDias(primerLunes, semanasPedidas * 7);

  const derivada = await posicionDerivada(db, tenantId);
  const saldoInicial =
    opciones.saldoInicial !== null && opciones.saldoInicial !== undefined
      ? opciones.saldoInicial
      : derivada.total;
  const origenDelSaldo =
    opciones.saldoInicial !== null && opciones.saldoInicial !== undefined ? "escrito" : "derivado";

  // --- ENTRADAS COMPROMETIDAS: las facturas a crédito pendientes, en la
  // semana de su vencimiento. Las ya vencidas entran en la PRIMERA
  // semana: no se pueden proyectar al pasado, y ponerlas al final sería
  // mentir sobre cuándo se espera cobrarlas.
  const porCobrar = await db.query<{ semana: string; monto: string; vencidas: number }>(
    `WITH facturas AS (
       SELECT (f.fecha_emision + (COALESCE(f.plazo_credito_dias, 0) || ' days')::interval)::date AS vence_el,
              f.total_comprobante
                - COALESCE((SELECT sum(aa.monto) FROM vta_abono_aplicaciones aa
                             WHERE aa.comprobante_id = f.id), 0) AS pendiente
         FROM fact_comprobantes f
        WHERE f.tenant_id = $1
          AND f.tipo_comprobante = '01'
          AND f.condicion_venta IN ('02', '10')
          AND f.estado IN ('aceptado', 'aceptado_parcial', 'enviado', 'en_cola')
     )
     SELECT to_char(GREATEST(date_trunc('week', vence_el), date_trunc('week', $2::date)), 'YYYY-MM-DD') AS semana,
            sum(pendiente)::numeric(14,2)::text AS monto,
            count(*) FILTER (WHERE vence_el < $2::date)::int AS vencidas
       FROM facturas
      WHERE pendiente > 0.001 AND vence_el < $3::date
      GROUP BY 1`,
    [tenantId, primerLunes, limite]
  );

  // --- SALIDAS COMPROMETIDAS: cuentas por pagar por vencimiento.
  const porPagar = await db.query<{ semana: string; monto: string }>(
    `SELECT to_char(GREATEST(date_trunc('week', c.vencimiento), date_trunc('week', $2::date)), 'YYYY-MM-DD') AS semana,
            sum(c.exigible)::numeric(14,2)::text AS monto
       FROM fin_cuentas_pagar c
      WHERE c.tenant_id = $1 AND c.exigible > 0.001 AND c.vencimiento < $3::date
      GROUP BY 1`,
    [tenantId, primerLunes, limite]
  );

  // --- SALIDAS ESTIMADAS 1: los gastos recurrentes, en la semana de su
  // día del mes. Acá vive la planilla: el sistema no tiene módulo de
  // planilla, y el salario se carga como gasto recurrente. Se dice.
  const recurrentes = await db.query<{
    descripcion: string;
    monto: string;
    dia: number;
    categoria: string | null;
  }>(
    `SELECT r.descripcion, r.monto_estimado::text AS monto, r.dia_del_mes AS dia,
            cg.nombre AS categoria
       FROM fin_gastos_recurrentes r
       LEFT JOIN fin_categorias_gasto cg ON cg.id = r.categoria_id
      WHERE r.tenant_id = $1 AND r.activo`,
    [tenantId]
  );

  // --- SALIDAS ESTIMADAS 2: comisiones aprobadas sin pagar. El sistema
  // registra la liquidación aprobada y NO registra su pago, así que se
  // proyectan una vez, en la primera semana, y la salvedad lo dice.
  const comisiones = await db.query<{ total: string; cuantas: number }>(
    `SELECT COALESCE(sum(l.total), 0)::numeric(14,2)::text AS total, count(*)::int AS cuantas
       FROM com_liquidaciones l
      WHERE l.tenant_id = $1 AND l.estado = 'aprobada' AND l.hasta < $2::date`,
    [tenantId, primerLunes]
  );

  // --- SALIDAS ESTIMADAS 3: el IVA del mes anterior, que se paga en los
  // primeros 15 días naturales del mes siguiente (formulario 150 de
  // TRIBU-CR). Si la diferencia estimada es a favor, no hay salida.
  const mesPasado = mesAnterior(hoy);
  const iva = await resumenIva(db, tenantId, mesPasado);

  // --- ENTRADAS ESTIMADAS: el promedio de las últimas semanas, ajustado
  // por el índice estacional del mes de la semana proyectada.
  const promedio = await db.query<{ promedio: string; semanas: number }>(
    `WITH semanas AS (
       SELECT date_trunc('week', co.creado_en)::date AS semana, sum(co.total) AS total
         FROM vta_cobros co
        WHERE co.tenant_id = $1 AND co.anulado_en IS NULL AND co.estado = 'aplicado'
          AND co.creado_en >= $2::date - ($3::int * 7)
          AND co.creado_en < $2::date
        GROUP BY 1
     )
     SELECT COALESCE(avg(total), 0)::numeric(14,2)::text AS promedio, count(*)::int AS semanas
       FROM semanas`,
    [tenantId, primerLunes, semanasPromedio]
  );
  const ventaBase = Number(promedio.rows[0].promedio);
  const semanasObservadas = promedio.rows[0].semanas;

  const entradas = new Map(porCobrar.rows.map((f) => [f.semana, Number(f.monto)]));
  const vencidas = porCobrar.rows.reduce((s, f) => s + f.vencidas, 0);
  const salidas = new Map(porPagar.rows.map((f) => [f.semana, Number(f.monto)]));

  const filas: FilaDeFlujo[] = [];
  let saldo = saldoInicial;
  let primeraAlerta: string | null = null;

  for (let i = 0; i < semanasPedidas; i += 1) {
    const semana = sumarDias(primerLunes, i * 7);
    const finDeSemana = sumarDias(semana, 6);
    const detalle: FilaDeFlujo["detalle"] = [];

    const entradaComprometida = entradas.get(semana) ?? 0;
    if (entradaComprometida > 0) {
      detalle.push({
        concepto: "Cuentas por cobrar que vencen",
        tipo: "entrada",
        naturaleza: "comprometido",
        monto: entradaComprometida,
        origen: "facturas a crédito pendientes",
      });
    }

    // La venta proyectada se ajusta por el índice del mes de la semana.
    const mes = Number(semana.slice(5, 7));
    const idx = await indiceDelMes(db, tenantId, "total", "", mes);
    const ventaProyectada = Math.round(ventaBase * idx.indice * 100) / 100;
    if (ventaProyectada > 0) {
      detalle.push({
        concepto: "Venta proyectada",
        tipo: "entrada",
        naturaleza: "estimado",
        monto: ventaProyectada,
        origen:
          `promedio de ${semanasObservadas} semana(s) × índice estacional ${idx.indice.toFixed(2)} ` +
          `(confianza ${idx.confianza})`,
      });
    }

    const salidaComprometida = salidas.get(semana) ?? 0;
    if (salidaComprometida > 0) {
      detalle.push({
        concepto: "Cuentas por pagar que vencen",
        tipo: "salida",
        naturaleza: "comprometido",
        monto: salidaComprometida,
        origen: "cuentas por pagar del período",
      });
    }

    let salidaEstimada = 0;
    for (const r of recurrentes.rows) {
      const fecha = diaDelMesEn(semana, finDeSemana, r.dia);
      if (!fecha) continue;
      const monto = Number(r.monto);
      salidaEstimada += monto;
      detalle.push({
        concepto: r.descripcion,
        tipo: "salida",
        naturaleza: "estimado",
        monto,
        origen: `gasto recurrente${r.categoria ? ` (${r.categoria})` : ""}, día ${r.dia} de cada mes`,
      });
    }

    if (i === 0 && Number(comisiones.rows[0].total) > 0) {
      const monto = Number(comisiones.rows[0].total);
      salidaEstimada += monto;
      detalle.push({
        concepto: "Comisiones aprobadas por pagar",
        tipo: "salida",
        naturaleza: "estimado",
        monto,
        origen: `${comisiones.rows[0].cuantas} liquidación(es) aprobada(s); el sistema no registra su pago`,
      });
    }

    const vence15 = diaDelMesEn(semana, finDeSemana, 15);
    if (vence15 && iva.diferenciaEstimada > 0) {
      salidaEstimada += iva.diferenciaEstimada;
      detalle.push({
        concepto: "IVA del mes anterior",
        tipo: "salida",
        naturaleza: "estimado",
        monto: iva.diferenciaEstimada,
        origen: `diferencia estimada de ${mesPasado.desde.slice(0, 7)}; se declara en los primeros 15 días`,
      });
    }

    const inicial = Math.round(saldo * 100) / 100;
    const final =
      Math.round(
        (inicial + entradaComprometida + ventaProyectada - salidaComprometida - salidaEstimada) * 100
      ) / 100;
    const alerta = final < saldoMinimo;
    if (alerta && primeraAlerta === null) primeraAlerta = semana;
    filas.push({
      semana,
      etiqueta: `${semana.slice(8, 10)}/${semana.slice(5, 7)} al ${finDeSemana.slice(8, 10)}/${finDeSemana.slice(5, 7)}`,
      saldoInicial: inicial,
      entradasComprometidas: entradaComprometida,
      entradasEstimadas: ventaProyectada,
      salidasComprometidas: salidaComprometida,
      salidasEstimadas: Math.round(salidaEstimada * 100) / 100,
      saldoFinal: final,
      alerta,
      detalle,
    });
    saldo = final;
  }

  const supuestos = [
    origenDelSaldo === "derivado"
      ? "EL SALDO INICIAL ES DERIVADO: el sistema no guarda el saldo del banco, así que se calculó " +
        "sumando los cobros y restando los pagos y gastos registrados. Es correcto como variación y " +
        "arranca en cero el día que la clínica empezó a usar el sistema: escriba el saldo real para " +
        "que la semana de la alerta sea la de verdad."
      : "El saldo inicial lo escribió la clínica.",
    `La venta proyectada es el promedio de ${semanasObservadas} semana(s) cobradas, ajustado por el ` +
      `índice estacional del mes. Es una estimación y va en su propia columna.`,
    "La planilla entra como gasto recurrente: el sistema no tiene módulo de planilla.",
    "Las comisiones aprobadas se proyectan una sola vez, en la primera semana, porque el sistema no " +
      "registra cuándo se pagan.",
  ];
  if (vencidas > 0) {
    supuestos.push(
      `${vencidas} factura(s) ya vencidas se proyectaron en la primera semana. Que venzan no quiere ` +
        `decir que se cobren: mire la cobranza del 10a antes de confiar en esa entrada.`
    );
  }
  if (semanasObservadas === 0) {
    supuestos.push(
      "No hay semanas cobradas en la historia reciente: la venta proyectada es cero y la proyección " +
        "solo muestra lo comprometido."
    );
  }

  return {
    desde: primerLunes,
    semanas: filas,
    saldoInicial: Math.round(saldoInicial * 100) / 100,
    origenDelSaldo,
    saldoMinimo,
    primeraAlerta,
    lectura:
      primeraAlerta === null
        ? `En las próximas ${semanasPedidas} semanas el saldo proyectado no baja del mínimo de ₡${Math.round(saldoMinimo).toLocaleString("es-CR")}.`
        : `La semana del ${primeraAlerta} el saldo proyectado baja del mínimo de ₡${Math.round(saldoMinimo).toLocaleString("es-CR")}.`,
    supuestos,
  };
}

/** El día `dia` del mes cae dentro de la semana. */
function diaDelMesEn(lunes: string, domingo: string, dia: number): string | null {
  for (let i = 0; i < 7; i += 1) {
    const f = sumarDias(lunes, i);
    if (f > domingo) break;
    if (Number(f.slice(8, 10)) === dia) return f;
  }
  // El día 31 en un mes de 30 cae el último día del mes.
  if (dia > 28) {
    for (let i = 0; i < 7; i += 1) {
      const f = sumarDias(lunes, i);
      if (f > domingo) break;
      const siguiente = sumarDias(f, 1);
      if (Number(siguiente.slice(8, 10)) === 1 && Number(f.slice(8, 10)) < dia) return f;
    }
  }
  return null;
}

function mesAnterior(hoy: string): { desde: string; hasta: string } {
  const d = new Date(hoy + "T00:00:00Z");
  const primero = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
  return { desde: primero.toISOString().slice(0, 10), hasta: ultimo.toISOString().slice(0, 10) };
}
