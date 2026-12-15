import { PoolClient } from "pg";
import { Periodo } from "../metricas/diccionario";
import { indiceDelMes } from "../estacionalidad/indices";
import {
  CARGOS_DEL_PERIODO,
  COSTO_DIRECTO,
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  CUENTA_NO_ANULADA,
  FROM_CARGOS_CON_COSTO,
  INGRESO_CARGO,
  SIN_COSTO,
} from "./costos";
import { tipoCambioDelDia } from "./cuentasPagar";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO, lineaDelCargo, ETIQUETA_SIN_LINEA } from "./lineaDelCargo";

// ---------------------------------------------------------------------
// SIMULADOR DE ESCENARIOS — prompt 10b, §7 (y §3 del prompt 16).
//
// EL MOTOR ES UNA FUNCIÓN PURA. `simular(modelo, palancas)` no toca la
// base, no mira el reloj y no usa azar: con el mismo modelo y las mismas
// palancas da el mismo resultado, siempre. Eso es lo que permite que el
// asesor del 16b la llame con parámetros, muestre los supuestos ANTES de
// correr y que cualquiera reproduzca el número a mano.
//
// LO IMPURO ESTÁ SEPARADO Y SE LLAMA `construirBase`: ahí se lee el
// pasado de la clínica. Mezclarlos haría imposible probar el motor sin
// una base de datos, y entonces nadie lo probaría.
//
// ---------------------------------------------------------------------
// EL MODELO, EN CUATRO LÍNEAS
// ---------------------------------------------------------------------
//
//   ingreso        = Σ volumen × precio
//   costo variable = Σ volumen × costo variable unitario
//   margen         = ingreso − costo variable
//   resultado      = margen − costos fijos
//
// No hay nada más. Es deliberado: un simulador que modela impuestos,
// depreciación y capital de trabajo no lo entiende nadie, y la pregunta
// que la clínica hace —«¿qué pasa si subo el precio de la vacuna?»— se
// contesta con estas cuatro líneas.
//
// ---------------------------------------------------------------------
// LO QUE EL SIMULADOR NO HACE, Y DICE QUE NO HACE
// ---------------------------------------------------------------------
//
// · NO MODELA LA REACCIÓN DEL CLIENTE. Subir el precio 20 % no baja el
//   volumen por sí solo: la elasticidad no está medida y suponerla sería
//   inventar el número más importante del escenario. Si la dueña cree
//   que va a vender menos, baja el volumen con otra palanca, y entonces
//   el supuesto es suyo y está escrito.
// · NO MODELA LA COMPETENCIA, el clima ni la economía.
// · EL ARRASTRE SE APLICA SOLO SI ESTÁ MEDIDO, viene del 13, se marca
//   como supuesto y se puede apagar.
// ---------------------------------------------------------------------

export interface ItemBase {
  /** `servicio:<id>` o `producto:<id>`. */
  clave: string;
  nombre: string;
  linea: string;
  tipo: "producto" | "servicio";
  volumen: number;
  /** Precio unitario promedio efectivamente cobrado. */
  precio: number;
  costoVariableUnitario: number;
  sinCosto: boolean;
  /** Minutos que ocupa, para la restricción de capacidad. */
  minutos: number;
}

export interface ArrastreMedido {
  origen: string;
  destino: string;
  /** Colones de gasto en la línea destino por cliente expuesto. */
  diferencia: number;
  evidencia: string;
  ventanaDias: number;
}

export interface ModeloBase {
  periodo: Periodo;
  modo: "mes" | "promedio";
  mesesPromediados: number;
  items: ItemBase[];
  costosFijos: number;
  arrastre: ArrastreMedido[];
  capacidad: { minutosDisponibles: number; minutosUsados: number };
  /** Cuántos ítems del período no tienen costo: el margen está alto. */
  sinCosto: number;
  advertencias: string[];
}

export type Alcance =
  | { todo: true }
  | { linea: string }
  | { clave: string };

export type Palanca =
  | { tipo: "volumen"; alcance: Alcance; pct: number }
  | { tipo: "precio"; alcance: Alcance; pct: number }
  | { tipo: "costo_variable"; alcance: Alcance; pct: number }
  | { tipo: "costo_fijo"; nombre: string; monto: number }
  | { tipo: "capacidad"; minutosExtra: number }
  | { tipo: "mezcla"; de: string; a: string; pct: number };

export interface Resultado {
  ingresos: number;
  costoVariable: number;
  margen: number;
  margenPct: number | null;
  costosFijos: number;
  resultadoOperativo: number;
  porLinea: Array<{ linea: string; ingresos: number; margen: number }>;
  minutosNecesarios: number;
}

export interface Escenario {
  base: Resultado;
  escenario: Resultado;
  diferencia: {
    ingresos: number;
    margen: number;
    resultadoOperativo: number;
  };
  /** La cascada: de dónde a dónde se movió el resultado. */
  cascada: Array<{ concepto: string; monto: number }>;
  puntoDeEquilibrio: { facturacionNecesaria: number | null; margenPct: number | null };
  capacidad: {
    minutosDisponibles: number;
    minutosNecesarios: number;
    alcanza: boolean;
    /** Cuántos minutos —y cuántas salas-hora— faltarían. */
    faltan: number;
    mensaje: string;
  };
  arrastreAplicado: Array<{ origen: string; destino: string; monto: number; evidencia: string }>;
  supuestos: string[];
  advertencias: string[];
}

function enAlcance(item: ItemBase, a: Alcance): boolean {
  if ("todo" in a) return true;
  if ("linea" in a) return item.linea === a.linea;
  return item.clave === a.clave;
}

function evaluar(items: ItemBase[], costosFijos: number): Resultado {
  let ingresos = 0;
  let costoVariable = 0;
  let minutos = 0;
  const porLinea = new Map<string, { ingresos: number; margen: number }>();
  for (const i of items) {
    const ing = i.volumen * i.precio;
    const cos = i.volumen * i.costoVariableUnitario;
    ingresos += ing;
    costoVariable += cos;
    minutos += i.volumen * i.minutos;
    const acc = porLinea.get(i.linea) ?? { ingresos: 0, margen: 0 };
    acc.ingresos += ing;
    acc.margen += ing - cos;
    porLinea.set(i.linea, acc);
  }
  const margen = ingresos - costoVariable;
  return {
    ingresos: red(ingresos),
    costoVariable: red(costoVariable),
    margen: red(margen),
    margenPct: ingresos > 0 ? Math.round((margen / ingresos) * 1000) / 10 : null,
    costosFijos: red(costosFijos),
    resultadoOperativo: red(margen - costosFijos),
    porLinea: [...porLinea.entries()]
      .map(([linea, v]) => ({ linea, ingresos: red(v.ingresos), margen: red(v.margen) }))
      .sort((a, b) => b.margen - a.margen),
    minutosNecesarios: Math.round(minutos),
  };
}

function red(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * EL MOTOR. Función pura: mismo modelo + mismas palancas = mismo
 * resultado.
 *
 * EL ORDEN DE APLICACIÓN ESTÁ FIJADO Y ES PARTE DEL CONTRATO:
 *   1. mezcla (mueve volumen de un ítem a otro),
 *   2. volumen (lo escala),
 *   3. precio,
 *   4. costo variable,
 *   5. costos fijos,
 *   6. arrastre.
 *
 * Importa porque «+10 % de volumen» y «mover el 20 % del volumen de A a
 * B» no conmutan. Con el orden escrito, dos personas que apliquen las
 * mismas palancas llegan al mismo número, que es la única forma de que
 * un escenario se pueda discutir.
 */
export function simular(
  modelo: ModeloBase,
  palancas: Palanca[],
  opciones: { aplicarArrastre?: boolean } = {}
): Escenario {
  const base = evaluar(modelo.items, modelo.costosFijos);
  const items: ItemBase[] = modelo.items.map((i) => ({ ...i }));
  const advertencias: string[] = [];
  const supuestos: string[] = [];
  let costosFijos = modelo.costosFijos;
  let minutosExtra = 0;

  // 1. MEZCLA.
  for (const p of palancas.filter((x) => x.tipo === "mezcla")) {
    const pal = p as Extract<Palanca, { tipo: "mezcla" }>;
    const de = items.find((i) => i.clave === pal.de);
    const a = items.find((i) => i.clave === pal.a);
    if (!de || !a) {
      advertencias.push(`La palanca de mezcla menciona un ítem que no está en la base.`);
      continue;
    }
    const mueve = de.volumen * (pal.pct / 100);
    de.volumen = red(de.volumen - mueve);
    a.volumen = red(a.volumen + mueve);
    supuestos.push(
      `Se movió el ${pal.pct} % del volumen de «${de.nombre}» a «${a.nombre}»: ${red(mueve)} unidad(es). ` +
        `Se supone que el cliente que no compra el primero compra el segundo, uno por uno.`
    );
  }

  // 2. VOLUMEN. 3. PRECIO. 4. COSTO VARIABLE.
  for (const p of palancas) {
    if (p.tipo === "volumen") {
      for (const i of items) if (enAlcance(i, p.alcance)) i.volumen = red(i.volumen * (1 + p.pct / 100));
    }
  }
  for (const p of palancas) {
    if (p.tipo === "precio") {
      for (const i of items) if (enAlcance(i, p.alcance)) i.precio = red(i.precio * (1 + p.pct / 100));
      supuestos.push(
        `El cambio de precio NO mueve el volumen por sí solo: la elasticidad no está medida. ` +
          `Si espera vender menos, agregue una palanca de volumen.`
      );
    }
  }
  for (const p of palancas) {
    if (p.tipo === "costo_variable") {
      for (const i of items) {
        if (!enAlcance(i, p.alcance)) continue;
        if (i.sinCosto) {
          advertencias.push(
            `«${i.nombre}» no tiene costo cargado: subirle el costo un porcentaje no cambia nada, ` +
              `porque su costo es cero. Cargue el costo antes de simularlo.`
          );
          continue;
        }
        i.costoVariableUnitario = red(i.costoVariableUnitario * (1 + p.pct / 100));
      }
    }
  }

  // 5. COSTOS FIJOS y CAPACIDAD.
  for (const p of palancas) {
    if (p.tipo === "costo_fijo") costosFijos += p.monto;
    if (p.tipo === "capacidad") minutosExtra += p.minutosExtra;
  }

  const resultado = evaluar(items, costosFijos);

  // 6. ARRASTRE, solo si está medido y se pidió.
  const arrastreAplicado: Escenario["arrastreAplicado"] = [];
  if (opciones.aplicarArrastre) {
    for (const a of modelo.arrastre) {
      // El arrastre se aplica sobre el CAMBIO de volumen de la línea
      // origen: si la línea origen no se movió, no hay clientes nuevos
      // expuestos y no hay arrastre que aplicar.
      const volBase = modelo.items
        .filter((i) => i.linea === a.origen)
        .reduce((s, i) => s + i.volumen, 0);
      const volNuevo = items.filter((i) => i.linea === a.origen).reduce((s, i) => s + i.volumen, 0);
      const delta = volNuevo - volBase;
      if (Math.abs(delta) < 0.001) continue;
      const monto = red(delta * a.diferencia);
      arrastreAplicado.push({
        origen: a.origen,
        destino: a.destino,
        monto,
        evidencia: a.evidencia,
      });
      resultado.ingresos = red(resultado.ingresos + monto);
      // El arrastre se mide como GASTO del cliente, no como margen: se
      // le aplica el margen porcentual de la línea destino, y si la
      // línea destino no está en la base, el de la clínica.
      const destino = resultado.porLinea.find((l) => l.linea === a.destino);
      const pct =
        destino && destino.ingresos > 0
          ? destino.margen / destino.ingresos
          : resultado.ingresos > 0
            ? resultado.margen / resultado.ingresos
            : 0;
      resultado.margen = red(resultado.margen + monto * pct);
      resultado.resultadoOperativo = red(resultado.margen - resultado.costosFijos);
      supuestos.push(
        `Arrastre aplicado de «${a.origen}» a «${a.destino}»: ₡${red(a.diferencia)} por cliente, ` +
          `medido en el 13 con evidencia ${a.evidencia}, ventana de ${a.ventanaDias} días. Es un supuesto.`
      );
    }
  }

  const minutosDisponibles = modelo.capacidad.minutosDisponibles + minutosExtra;
  const faltan = Math.max(0, resultado.minutosNecesarios - minutosDisponibles);
  const salasHora = Math.ceil(faltan / 60);

  if (modelo.sinCosto > 0) {
    advertencias.push(
      `${modelo.sinCosto} ítem(s) de la base no tienen costo cargado: el margen de la base está ` +
        `sobrevaluado y el del escenario también.`
    );
  }

  return {
    base,
    escenario: resultado,
    diferencia: {
      ingresos: red(resultado.ingresos - base.ingresos),
      margen: red(resultado.margen - base.margen),
      resultadoOperativo: red(resultado.resultadoOperativo - base.resultadoOperativo),
    },
    cascada: [
      { concepto: "Resultado de la base", monto: base.resultadoOperativo },
      { concepto: "Cambio por ingresos", monto: red(resultado.ingresos - base.ingresos) },
      {
        concepto: "Cambio por costo variable",
        monto: red(-(resultado.costoVariable - base.costoVariable)),
      },
      { concepto: "Cambio por costos fijos", monto: red(-(costosFijos - modelo.costosFijos)) },
      { concepto: "Resultado del escenario", monto: resultado.resultadoOperativo },
    ],
    puntoDeEquilibrio: {
      margenPct: resultado.margenPct,
      facturacionNecesaria:
        resultado.ingresos > 0 && resultado.margen > 0
          ? red(costosFijos / (resultado.margen / resultado.ingresos))
          : null,
    },
    capacidad: {
      minutosDisponibles,
      minutosNecesarios: resultado.minutosNecesarios,
      alcanza: faltan === 0,
      faltan,
      mensaje:
        faltan === 0
          ? "El volumen del escenario entra en la agenda del período."
          : `Faltan ${faltan} minutos de agenda: unas ${salasHora} hora(s)-sala más en el período. ` +
            `El escenario no se puede cumplir sin abrir capacidad.`,
    },
    arrastreAplicado,
    supuestos: [...new Set(supuestos)],
    advertencias: [...new Set(advertencias)],
  };
}

// =====================================================================
// TORNADO DE SENSIBILIDAD (§7)
// =====================================================================

export interface BarraTornado {
  palanca: string;
  /** Resultado operativo con la palanca en −delta y en +delta. */
  abajo: number;
  arriba: number;
  /** El rango: cuánto mueve esta palanca el resultado. */
  amplitud: number;
}

/**
 * El tornado: qué palanca mueve más el resultado.
 *
 * SE MUEVE UNA PALANCA A LA VEZ, ±delta, sobre la base. No es un
 * análisis de interacciones —eso sería otra cosa, y mucho más difícil de
 * leer—: contesta «¿a qué le tengo que prestar atención?», y el orden de
 * las barras es la respuesta.
 */
export function tornado(
  modelo: ModeloBase,
  deltaPct = 10
): { barras: BarraTornado[]; delta: number; lectura: string } {
  const candidatas: Array<{ nombre: string; hacer: (pct: number) => Palanca[] }> = [
    {
      nombre: `Volumen de toda la clínica`,
      hacer: (pct) => [{ tipo: "volumen", alcance: { todo: true }, pct }],
    },
    {
      nombre: `Precio de toda la clínica`,
      hacer: (pct) => [{ tipo: "precio", alcance: { todo: true }, pct }],
    },
    {
      nombre: `Costo variable`,
      hacer: (pct) => [{ tipo: "costo_variable", alcance: { todo: true }, pct }],
    },
    {
      nombre: `Costos fijos`,
      hacer: (pct) => [
        { tipo: "costo_fijo", nombre: "sensibilidad", monto: modelo.costosFijos * (pct / 100) },
      ],
    },
  ];
  // Y las tres líneas que más margen dejan, porque son las que una
  // decisión concreta puede mover.
  const porLinea = new Map<string, number>();
  for (const i of modelo.items) {
    porLinea.set(
      i.linea,
      (porLinea.get(i.linea) ?? 0) + i.volumen * (i.precio - i.costoVariableUnitario)
    );
  }
  for (const [linea] of [...porLinea.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
    candidatas.push({
      nombre: `Volumen de ${linea}`,
      hacer: (pct) => [{ tipo: "volumen", alcance: { linea }, pct }],
    });
  }

  const barras = candidatas
    .map((c) => {
      const abajo = simular(modelo, c.hacer(-deltaPct)).escenario.resultadoOperativo;
      const arriba = simular(modelo, c.hacer(deltaPct)).escenario.resultadoOperativo;
      return {
        palanca: c.nombre,
        abajo,
        arriba,
        amplitud: red(Math.abs(arriba - abajo)),
      };
    })
    .sort((a, b) => b.amplitud - a.amplitud);

  return {
    barras,
    delta: deltaPct,
    lectura:
      barras.length === 0
        ? "No hay datos en la base para medir sensibilidad."
        : `Moviendo ${deltaPct} % una variable a la vez, la que más mueve el resultado es ` +
          `«${barras[0].palanca}»: ₡${Math.round(barras[0].amplitud).toLocaleString("es-CR")} de rango.`,
  };
}

// =====================================================================
// PREGUNTAS INVERSAS (§7)
// =====================================================================

export interface RespuestaInversa {
  pregunta: string;
  /** `null` cuando el objetivo no se alcanza moviendo esa palanca. */
  valorNecesario: number | null;
  unidad: string;
  lectura: string;
  /** Lo que haría falta de agenda para ese volumen. */
  capacidad: string | null;
}

/**
 * «¿Cuántas consultas más necesito para pagar un médico nuevo?»
 *
 * SE RESUELVE EN FORMA CERRADA, no buscando: el resultado operativo es
 * lineal en el volumen, así que la cantidad necesaria es el costo fijo
 * nuevo dividido por el margen unitario. Buscar con iteraciones daría el
 * mismo número con menos claridad.
 *
 * SE REDONDEA HACIA ARRIBA: media consulta no existe, y 7,2 consultas
 * que se informen como 7 dejan el costo sin cubrir.
 */
export function volumenNecesario(
  modelo: ModeloBase,
  d: { clave: string; costoFijoNuevo: number }
): RespuestaInversa {
  const item = modelo.items.find((i) => i.clave === d.clave);
  const nombre = item?.nombre ?? d.clave;
  const pregunta = `¿Cuántas unidades más de «${nombre}» hacen falta para cubrir ₡${Math.round(
    d.costoFijoNuevo
  ).toLocaleString("es-CR")} de costo fijo nuevo?`;
  if (!item) {
    return {
      pregunta,
      valorNecesario: null,
      unidad: "unidades",
      lectura: `«${d.clave}» no está en la base del período: no se puede calcular su margen unitario.`,
      capacidad: null,
    };
  }
  const margenUnitario = item.precio - item.costoVariableUnitario;
  if (margenUnitario <= 0) {
    return {
      pregunta,
      valorNecesario: null,
      unidad: "unidades",
      lectura:
        `«${nombre}» no deja margen (₡${red(margenUnitario)} por unidad): vender más no cubre ningún ` +
        `costo fijo. Primero hay que arreglar su precio o su costo.`,
      capacidad: null,
    };
  }
  const cantidad = Math.ceil(d.costoFijoNuevo / margenUnitario);
  const minutos = cantidad * item.minutos;
  const libres = modelo.capacidad.minutosDisponibles - modelo.capacidad.minutosUsados;
  return {
    pregunta,
    valorNecesario: cantidad,
    unidad: "unidades",
    lectura:
      `${cantidad} unidad(es) más de «${nombre}». Cada una deja ₡${Math.round(margenUnitario).toLocaleString("es-CR")} ` +
      `de margen, así que ${cantidad} × ₡${Math.round(margenUnitario).toLocaleString("es-CR")} cubre el costo nuevo. ` +
      `Hoy se hacen ${item.volumen}.`,
    capacidad:
      item.minutos > 0
        ? minutos <= libres
          ? `Ocupan ${minutos} minutos de agenda y hay ${Math.round(libres)} libres en un período como éste.`
          : `Ocupan ${minutos} minutos de agenda y solo hay ${Math.round(libres)} libres: hacen falta ` +
            `${Math.ceil((minutos - libres) / 60)} hora(s)-sala más.`
        : null,
  };
}

/** «¿Cuánto tengo que subir el precio para llegar a este resultado?» */
export function precioNecesario(
  modelo: ModeloBase,
  d: { alcance: Alcance; resultadoObjetivo: number }
): RespuestaInversa {
  const base = evaluar(modelo.items, modelo.costosFijos);
  const afectados = modelo.items.filter((i) => enAlcance(i, d.alcance));
  const ingresoAfectado = afectados.reduce((s, i) => s + i.volumen * i.precio, 0);
  const pregunta = `¿Cuánto hay que subir el precio para que el resultado operativo sea ₡${Math.round(
    d.resultadoObjetivo
  ).toLocaleString("es-CR")}?`;
  if (ingresoAfectado <= 0) {
    return {
      pregunta,
      valorNecesario: null,
      unidad: "%",
      lectura: "El alcance elegido no tiene ingresos en la base del período.",
      capacidad: null,
    };
  }
  const falta = d.resultadoObjetivo - base.resultadoOperativo;
  // Subir el precio un x % sobre el ingreso afectado agrega
  // ingresoAfectado × x al margen, porque el costo variable no cambia.
  const pct = (falta / ingresoAfectado) * 100;
  return {
    pregunta,
    valorNecesario: Math.round(pct * 10) / 10,
    unidad: "%",
    lectura:
      `Subiendo el precio ${Math.round(pct * 10) / 10} % sobre ₡${Math.round(ingresoAfectado).toLocaleString("es-CR")} ` +
      `de ingreso afectado. Supone que el volumen no cambia, que es el supuesto más fuerte de todos: ` +
      `nadie sabe cuántos clientes se van con ese aumento.`,
    capacidad: null,
  };
}

// =====================================================================
// LA BASE: LO IMPURO, SEPARADO (§7)
// =====================================================================

/**
 * Arma el modelo con lo que pasó de verdad.
 *
 * `modo: "promedio"` divide el período entre la cantidad de meses, para
 * que el escenario hable de UN mes típico. El período se pasa entero
 * igual, porque los supuestos tienen que decir de dónde salió el
 * promedio.
 */
export async function construirBase(
  db: PoolClient,
  tenantId: string,
  opciones: {
    periodo: Periodo;
    modo?: "mes" | "promedio";
    mesesPromediados?: number;
    estacionalizarMes?: number | null;
  }
): Promise<ModeloBase> {
  const modo = opciones.modo ?? "mes";
  const meses = modo === "promedio" ? Math.max(1, opciones.mesesPromediados ?? 1) : 1;
  const advertencias: string[] = [];

  const r = await db.query<{
    clave: string;
    nombre: string;
    linea: string;
    tipo: "producto" | "servicio";
    volumen: string;
    ingresos: string;
    costo: string;
    sin_costo: boolean;
    minutos: number | null;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT CASE WHEN c.servicio_id IS NOT NULL
                 THEN 'servicio:' || c.servicio_id::text
                 ELSE 'producto:' || COALESCE(pre.producto_id::text, c.descripcion) END AS clave,
            COALESCE(s.nombre, pr.nombre, c.descripcion) AS nombre,
            ${lineaDelCargo("s", "pr")} AS linea,
            CASE WHEN c.servicio_id IS NOT NULL THEN 'servicio' ELSE 'producto' END AS tipo,
            sum(c.cantidad)::text AS volumen,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            COALESCE(sum(${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS costo,
            bool_and(${SIN_COSTO}) AS sin_costo,
            max(s.duracion_min) AS minutos
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       -- LA CUENTA, PARA SABER SI LA VENTA SE ANULO (D-024).
       --
       -- Anular una cuenta pone vta_cuentas.estado = 'anulada' y NO
       -- toca vta_cargos.anulado_en de sus lineas, asi que sin este
       -- criterio el simulador partia de un ingreso mas alto que el
       -- real y todo lo que proyectaba encima arrastraba el error.
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
      WHERE ${CARGOS_DEL_PERIODO}
        AND ${CUENTA_NO_ANULADA}
      GROUP BY 1, 2, 3, 4`,
    [tenantId, opciones.periodo.desde, opciones.periodo.hasta]
  );

  let factor = 1 / meses;
  if (opciones.estacionalizarMes) {
    const idx = await indiceDelMes(db, tenantId, "total", "", opciones.estacionalizarMes);
    factor *= idx.indice;
    advertencias.push(
      `El volumen se ajustó por el índice estacional del mes ${opciones.estacionalizarMes} ` +
        `(${idx.indice.toFixed(2)}, confianza ${idx.confianza}).`
    );
    if (idx.confianza === "sin_dato" || idx.confianza === "baja") {
      advertencias.push(
        "El índice estacional de ese mes tiene confianza baja o no existe: el ajuste no agrega " +
          "información y conviene apagarlo."
      );
    }
  }

  const items: ItemBase[] = r.rows.map((f) => {
    const volumen = Number(f.volumen);
    const ingresos = Number(f.ingresos);
    const costo = Number(f.costo);
    return {
      clave: f.clave,
      nombre: f.nombre,
      linea: f.linea,
      tipo: f.tipo,
      volumen: red(volumen * factor),
      precio: volumen > 0 ? red(ingresos / volumen) : 0,
      costoVariableUnitario: volumen > 0 ? red(costo / volumen) : 0,
      sinCosto: f.sin_costo,
      minutos: f.minutos ?? 0,
    };
  });

  const tc = await tipoCambioDelDia(db, tenantId, "USD");
  const fijos = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(g.monto * CASE WHEN g.moneda = 'USD' THEN $4::numeric ELSE 1 END), 0)
              ::numeric(14,2)::text AS total
       FROM fin_gastos g
      WHERE g.tenant_id = $1 AND g.estado = 'real'
        AND g.fecha BETWEEN $2::date AND $3::date`,
    [tenantId, opciones.periodo.desde, opciones.periodo.hasta, tc]
  );

  const arr = await db.query<{
    linea_origen: string;
    linea_destino: string;
    diferencia: string;
    evidencia: string;
    ventana_dias: number;
  }>(
    `SELECT linea_origen, linea_destino, diferencia::text, evidencia, ventana_dias
       FROM analisis_arrastre WHERE tenant_id = $1`,
    [tenantId]
  );

  const capacidad = await capacidadDelPeriodo(db, tenantId, opciones.periodo);

  const sinCosto = items.filter((i) => i.sinCosto).length;
  if (items.length === 0) {
    advertencias.push("No hay ventas en el período elegido: no hay base que simular.");
  }

  return {
    periodo: opciones.periodo,
    modo,
    mesesPromediados: meses,
    items,
    costosFijos: red(Number(fijos.rows[0].total) / meses),
    arrastre: arr.rows.map((f) => ({
      origen: f.linea_origen,
      destino: f.linea_destino,
      diferencia: Number(f.diferencia),
      evidencia: f.evidencia,
      ventanaDias: f.ventana_dias,
    })),
    capacidad: {
      minutosDisponibles: Math.round(capacidad.disponibles / meses),
      minutosUsados: Math.round(capacidad.usados / meses),
    },
    sinCosto,
    advertencias,
  };
}

/**
 * La capacidad del período, en minutos.
 *
 * DISPONIBLE = horas abiertas del horario de la clínica × salas activas.
 * Es un techo generoso —ninguna clínica llena todas sus salas todas las
 * horas—, y por eso la advertencia de capacidad del simulador dice
 * «hacen falta N horas-sala» y no «no se puede»: el número sirve para
 * dimensionar, no para prohibir.
 */
async function capacidadDelPeriodo(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ disponibles: number; usados: number }> {
  const horario = await db.query<{ dia_semana: number; bloques: unknown; abierto: boolean }>(
    `SELECT dia_semana, bloques, abierto FROM clinica_horario WHERE tenant_id = $1`,
    [tenantId]
  );
  const salas = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM salas WHERE tenant_id = $1 AND activa`,
    [tenantId]
  );
  const minutosPorDia = new Map<number, number>();
  for (const h of horario.rows) {
    if (!h.abierto) continue;
    const bloques = Array.isArray(h.bloques) ? (h.bloques as Array<{ desde: string; hasta: string }>) : [];
    let minutos = 0;
    for (const b of bloques) {
      const d = aMinutos(b.desde);
      const f = aMinutos(b.hasta);
      if (d !== null && f !== null && f > d) minutos += f - d;
    }
    minutosPorDia.set(h.dia_semana, minutos);
  }
  // Se recorren los días del período de verdad: contar «22 días
  // hábiles» sería inventar un mes promedio.
  let disponibles = 0;
  const desde = new Date(p.desde + "T00:00:00Z");
  const hasta = new Date(p.hasta + "T00:00:00Z");
  for (let d = new Date(desde); d <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
    disponibles += minutosPorDia.get(d.getUTCDay()) ?? 0;
  }
  disponibles *= Math.max(1, salas.rows[0].n);

  const usados = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(ci.duracion_minutos), 0)::text AS total
       FROM citas ci
      WHERE ci.tenant_id = $1 AND ci.fecha BETWEEN $2::date AND $3::date
        AND ci.estado NOT IN ('cancelada', 'no_show')`,
    [tenantId, p.desde, p.hasta]
  );
  return { disponibles, usados: Number(usados.rows[0].total) };
}

function aMinutos(hhmm: string | undefined): number | null {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// =====================================================================
// ESCENARIOS GUARDADOS (§7)
// =====================================================================

export async function guardarEscenario(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { nombre: string; base: unknown; palancas: Palanca[]; supuestos: unknown; resultado: unknown }
): Promise<{ id: string }> {
  if (!d.nombre?.trim()) throw new Error("El escenario necesita un nombre para poder comparárselo.");
  const r = await db.query<{ id: string }>(
    `INSERT INTO fin_escenarios
       (tenant_id, nombre, base, palancas, supuestos, resultado, calculado_en, creado_por)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb, now(), $7)
     ON CONFLICT (tenant_id, nombre) DO UPDATE
       SET base = EXCLUDED.base, palancas = EXCLUDED.palancas, supuestos = EXCLUDED.supuestos,
           resultado = EXCLUDED.resultado, calculado_en = now()
     RETURNING id`,
    [
      tenantId,
      d.nombre.trim(),
      JSON.stringify(d.base),
      JSON.stringify(d.palancas),
      JSON.stringify(d.supuestos),
      JSON.stringify(d.resultado),
      personaId,
    ]
  );
  return r.rows[0];
}

export async function escenarios(
  db: PoolClient,
  tenantId: string
): Promise<
  Array<{
    id: string;
    nombre: string;
    palancas: Palanca[];
    base: unknown;
    resultado: unknown;
    calculadoEn: string | null;
    creadoEn: string;
  }>
> {
  const r = await db.query<{
    id: string;
    nombre: string;
    palancas: Palanca[];
    base: unknown;
    resultado: unknown;
    calculado_en: string | null;
    creado_en: string;
  }>(
    `SELECT id, nombre, palancas, base, resultado, calculado_en::text, creado_en::text
       FROM fin_escenarios WHERE tenant_id = $1 ORDER BY creado_en DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    palancas: f.palancas,
    base: f.base,
    resultado: f.resultado,
    calculadoEn: f.calculado_en,
    creadoEn: f.creado_en,
  }));
}

export async function borrarEscenario(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<void> {
  await db.query(`DELETE FROM fin_escenarios WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
}
