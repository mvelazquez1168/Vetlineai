import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { Periodo, periodoAnterior, porLineaDeNegocio } from "../metricas/diccionario";
import { politicaNumero } from "../clinica/politicas";
import {
  CARGOS_DEL_PERIODO,
  COSTO_DIRECTO,
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  CUENTA_NO_ANULADA,
  FROM_CARGOS_CON_COSTO,
  INGRESO_CARGO,
  SIN_COSTO,
  costoDeServicios,
} from "./costos";
import { tipoCambioDelDia } from "./cuentasPagar";
// EL RIESGO SE TOMA DEL MISMO LUGAR QUE EL CRM, no de un criterio propio:
// tres visitas minimo y 3x el intervalo del cliente. Un segundo criterio
// seria un cliente «en riesgo» aca y «al dia» en el CRM.
import { clientesEnRiesgo } from "../crm/indicadores";
import {
  ETIQUETA_SIN_LINEA,
  JOIN_LINEA_DEL_CARGO,
  LINEA_DEL_CARGO,
  lineaDelCargo,
} from "./lineaDelCargo";

// ---------------------------------------------------------------------
// RENTABILIDAD Y MÁRGENES — prompt 10b, §2 (guía §8.3).
//
// EL MARGEN DE CONTRIBUCIÓN ES LA MEDIDA PRINCIPAL, y no el resultado
// después de repartir el alquiler: es lo único que una decisión de
// precio o de mezcla mueve de verdad. El reparto vive en el estado de
// resultados y se muestra aparte, justamente para que no se cuele acá.
//
// LA REGLA QUE ATRAVIESA TODO EL ARCHIVO: un ítem sin costo cargado se
// muestra como «sin costo», NUNCA con margen del 100 %. Y la pantalla
// dice cuántos hay y lleva a la lista para completarlos, porque el
// número no se arregla mirándolo: se arregla cargando el costo. Esto
// pasa de verdad con los productos importados de Digital Vet, que vienen
// con costo 0.
// ---------------------------------------------------------------------

export interface FilaRentabilidad {
  clave: string;
  nombre: string;
  ingresos: number;
  costoDirecto: number;
  margen: number;
  margenPct: number | null;
  /** Qué parte del margen total de la clínica explica esta fila. */
  participacionPct: number | null;
  /** El margen del período anterior, para la tendencia. `null` si no hay. */
  margenAnterior: number | null;
  variacionPct: number | null;
  sinCosto: number;
}

function filas(
  datos: Array<{ clave: string; nombre: string; ingresos: number; costo: number; sinCosto: number }>,
  anteriores: Map<string, number>
): FilaRentabilidad[] {
  const margenTotal = datos.reduce((s, d) => s + (d.ingresos - d.costo), 0);
  return datos
    .map((d) => {
      const margen = Math.round((d.ingresos - d.costo) * 100) / 100;
      const antes = anteriores.get(d.clave) ?? null;
      return {
        clave: d.clave,
        nombre: d.nombre,
        ingresos: d.ingresos,
        costoDirecto: d.costo,
        margen,
        margenPct: d.ingresos > 0 ? Math.round((margen / d.ingresos) * 1000) / 10 : null,
        participacionPct:
          margenTotal > 0 ? Math.round((margen / margenTotal) * 1000) / 10 : null,
        margenAnterior: antes,
        variacionPct:
          antes !== null && antes !== 0 ? Math.round(((margen - antes) / Math.abs(antes)) * 1000) / 10 : null,
        sinCosto: d.sinCosto,
      };
    })
    .sort((a, b) => b.margen - a.margen);
}

/** El agrupador: por línea, por especialidad del servicio o por médico. */
export type Agrupador = "linea" | "especialidad" | "medico";

const EXPRESION_AGRUPADOR: Record<Agrupador, { clave: string; nombre: string; join: string }> = {
  linea: {
    // LA REGLA UNICA (ver `finanzas/lineaDelCargo.ts`): la linea de un
    // cargo es la de su servicio o la de su producto, igual para lo
    // importado y para lo cobrado en Vetline. Antes leia la columna
    // `c.linea_negocio`, que el importador nunca escribio: los 49 050
    // cargos importados de Medicavet caian TODOS en «sin linea», y el
    // Pareto por linea no mostraba nada de la historia de la clinica.
    clave: LINEA_DEL_CARGO,
    nombre: `COALESCE(ln.nombre, '${ETIQUETA_SIN_LINEA}')`,
    join: `${JOIN_LINEA_DEL_CARGO} LEFT JOIN lineas_negocio ln ON ln.codigo = ${LINEA_DEL_CARGO}`,
  },
  especialidad: {
    clave: "COALESCE(s.especialidad, 'sin_especialidad')",
    nombre: "COALESCE(s.especialidad, 'Sin especialidad')",
    join: "",
  },
  medico: {
    // `realizado_por` es quien HIZO el cargo, que es la pregunta de la
    // rentabilidad por médico. `referido_por` es otra pregunta —quién lo
    // trajo— y tiene su propia vista en las comisiones del 11.
    clave: "COALESCE(c.realizado_por::text, 'sin_medico')",
    nombre: "COALESCE(per.nombre, 'Sin médico registrado')",
    join: "LEFT JOIN personas per ON per.id = c.realizado_por",
  },
};

export async function rentabilidadPor(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  agrupador: Agrupador
): Promise<FilaRentabilidad[]> {
  const actual = await grupos(db, tenantId, p, agrupador);
  const previo = await grupos(db, tenantId, periodoAnterior(p), agrupador);
  return filas(
    actual,
    new Map(previo.map((d) => [d.clave, Math.round((d.ingresos - d.costo) * 100) / 100]))
  );
}

async function grupos(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  agrupador: Agrupador
): Promise<Array<{ clave: string; nombre: string; ingresos: number; costo: number; sinCosto: number }>> {
  const e = EXPRESION_AGRUPADOR[agrupador];
  const r = await db.query<{
    clave: string;
    nombre: string;
    ingresos: string;
    costo: string;
    sin_costo: number;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT ${e.clave} AS clave,
            min(${e.nombre}) AS nombre,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            COALESCE(sum(${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS costo,
            count(*) FILTER (WHERE ${SIN_COSTO})::int AS sin_costo
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       ${e.join}
      WHERE ${CARGOS_DEL_PERIODO}
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows.map((f) => ({
    clave: f.clave,
    nombre: f.nombre,
    ingresos: Number(f.ingresos),
    costo: Number(f.costo),
    sinCosto: f.sin_costo,
  }));
}

// =====================================================================
// MARGEN POR PRODUCTO Y POR SERVICIO (§2)
// =====================================================================

export interface ItemRentable {
  tipo: "producto" | "servicio";
  id: string | null;
  nombre: string;
  linea: string | null;
  volumen: number;
  ingresos: number;
  /** Precio promedio efectivamente cobrado, después de descuentos. */
  precioPromedio: number;
  costoDirecto: number;
  costoUnitario: number | null;
  margen: number;
  margenUnitario: number | null;
  margenPct: number | null;
  /** `true` cuando el ítem no tiene costo cargado: NO es 100 % de margen. */
  sinCosto: boolean;
  /**
   * Solo para servicios: insumos + tiempo de personal y de sala, que es
   * un SUPUESTO configurado y no un desembolso asentado.
   */
  costoRealDelServicio: number | null;
  margenConTiempo: number | null;
  faltantesDelCosto: string[];
}

export async function margenDeItems(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ items: ItemRentable[]; sinCosto: number; avisoDelTiempo: string }> {
  const r = await db.query<{
    tipo: "producto" | "servicio";
    id: string | null;
    nombre: string;
    linea: string | null;
    volumen: string;
    ingresos: string;
    costo: string;
    sin_costo: boolean;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT CASE WHEN c.servicio_id IS NOT NULL THEN 'servicio' ELSE 'producto' END AS tipo,
            COALESCE(c.servicio_id::text, pre.producto_id::text) AS id,
            COALESCE(s.nombre, pr.nombre, c.descripcion) AS nombre,
            ${lineaDelCargo("s", "pr")} AS linea,
            sum(c.cantidad)::text AS volumen,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            COALESCE(sum(${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS costo,
            bool_and(${SIN_COSTO}) AS sin_costo
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
      WHERE ${CARGOS_DEL_PERIODO}
      GROUP BY 1, 2, 3, 4
      ORDER BY 6 DESC`,
    [tenantId, p.desde, p.hasta]
  );

  const costosServicio = new Map(
    (await costoDeServicios(db, tenantId, p.hasta)).map((c) => [c.servicioId, c])
  );

  const items = r.rows.map((f) => {
    const volumen = Number(f.volumen);
    const ingresos = Number(f.ingresos);
    const costo = Number(f.costo);
    const margen = Math.round((ingresos - costo) * 100) / 100;
    const cs = f.tipo === "servicio" && f.id ? costosServicio.get(f.id) : undefined;
    const costoReal = cs ? cs.total : null;
    return {
      tipo: f.tipo,
      id: f.id,
      nombre: f.nombre,
      linea: f.linea,
      volumen,
      ingresos,
      precioPromedio: volumen > 0 ? Math.round((ingresos / volumen) * 100) / 100 : 0,
      costoDirecto: costo,
      costoUnitario: volumen > 0 ? Math.round((costo / volumen) * 100) / 100 : null,
      margen,
      margenUnitario: volumen > 0 ? Math.round((margen / volumen) * 100) / 100 : null,
      margenPct: ingresos > 0 ? Math.round((margen / ingresos) * 1000) / 10 : null,
      sinCosto: f.sin_costo,
      costoRealDelServicio: costoReal,
      margenConTiempo:
        costoReal === null ? null : Math.round((ingresos - costoReal * volumen) * 100) / 100,
      faltantesDelCosto: cs?.faltantes ?? [],
    };
  });

  return {
    items,
    sinCosto: items.filter((i) => i.sinCosto).length,
    avisoDelTiempo:
      "El «costo real del servicio» suma el tiempo de personal y de sala, que es un supuesto que " +
      "configura la clínica y no un gasto asentado. El margen de contribución NO lo incluye.",
  };
}

// =====================================================================
// PARETO Y MATRIZ VOLUMEN × MARGEN (§2)
// =====================================================================

/**
 * EL ALGORITMO DEL PARETO, UNA SOLA VEZ.
 *
 * Lo usan la tabla de ítems y la de clientes, y el día que haya una
 * tercera lo va a usar también. Escribirlo de nuevo en cada una es
 * garantizar que un día la clase A de una tabla se calcule distinto que
 * la de la otra --y la diferencia no rompe nada visible: dos tablas que
 * dicen «80 %» sobre dos conjuntos distintos--.
 *
 * ---------------------------------------------------------------------
 * LAS TRES DECISIONES QUE ESTÁN ACÁ Y NO EN CADA LLAMADA
 * ---------------------------------------------------------------------
 *
 *  1. **Los que no aportan no se descartan: van al final.** Un ítem con
 *     margen negativo no tiene «porcentaje de contribución» --no
 *     contribuye, resta-- pero es el primero que hay que mirar. La
 *     versión vieja los filtraba antes de ordenar y desaparecían.
 *
 *  2. **La clase se decide con el acumulado ANTES de esa fila.** El que
 *     cruza el 80 % es parte del 80 %. Mirándolo después, el que
 *     completa el ochenta queda clasificado como primero del quince por
 *     ciento, que es justo lo contrario de lo que significa.
 *
 *  3. **80 / 95**, no 80 / 15 / 5 sumando: los cortes son del acumulado,
 *     así que B termina en 95 y no en «80 + 15».
 */
export function clasificarPareto<T>(
  filas: T[],
  valorDe: (f: T) => number
): Array<{
  fila: T;
  posicion: number;
  contribucionPct: number;
  acumuladoPct: number;
  clase: ClasePareto;
}> {
  const aportan = filas.filter((f) => valorDe(f) > 0).sort((a, b) => valorDe(b) - valorDe(a));
  const resto = filas.filter((f) => valorDe(f) <= 0).sort((a, b) => valorDe(a) - valorDe(b));
  const total = aportan.reduce((s, f) => s + valorDe(f), 0);

  const salida: Array<{
    fila: T;
    posicion: number;
    contribucionPct: number;
    acumuladoPct: number;
    clase: ClasePareto;
  }> = [];
  let acumulado = 0;
  for (const f of aportan) {
    const v = valorDe(f);
    const previo = total > 0 ? (acumulado / total) * 100 : 0;
    acumulado += v;
    salida.push({
      fila: f,
      posicion: salida.length + 1,
      contribucionPct: total > 0 ? Math.round((v / total) * 1000) / 10 : 0,
      acumuladoPct: total > 0 ? Math.round((acumulado / total) * 1000) / 10 : 0,
      clase: previo < 80 ? "A" : previo < 95 ? "B" : "C",
    });
  }
  for (const f of resto) {
    salida.push({
      fila: f,
      posicion: salida.length + 1,
      contribucionPct: 0,
      acumuladoPct: 100,
      clase: "C",
    });
  }
  return salida;
}

/** Cuántos forman la clase A, para la lectura. */
export function cuantosEnA(
  clasificadas: Array<{ clase: ClasePareto }>
): number {
  return clasificadas.filter((c) => c.clase === "A").length;
}

/**
 * Cómo se nombra el criterio DENTRO de la frase, con su preposición.
 *
 * Decía «el 80 % de el margen». El bug es viejo y chiquito, y aparecía en
 * los dos Pareto --el de ítems y el de clientes-- porque cada uno armaba
 * `de ${queEs}` con un `queEs` que ya traía el artículo. La contracción
 * «del» no se puede armar pegando «de» y «el»: hay que elegirla.
 *
 * Se devuelve la preposición incluida, no el sustantivo suelto, para que
 * quien escriba la frase no tenga que acordarse de contraer.
 */
export function delCriterio(criterio: CriterioPareto): string {
  return criterio === "ingresos" ? "de los ingresos" : "del margen";
}

export type CriterioPareto = "margen" | "ingresos";

/** La clase A/B/C del 80/15/5. */
export type ClasePareto = "A" | "B" | "C";

export interface FilaDePareto {
  /** 1, 2, 3… en el orden del criterio elegido. */
  posicion: number;
  nombre: string;
  tipo: "producto" | "servicio";
  id: string | null;
  linea: string | null;
  volumen: number;
  ingresos: number;
  margen: number;
  /** Qué parte del total aporta esta fila. */
  contribucionPct: number;
  /** Lo que aportan esta y todas las anteriores. */
  acumuladoPct: number;
  /** A = hasta el 80 % acumulado, B = hasta el 95 %, C = el resto. */
  clase: ClasePareto;
  /**
   * El cuadrante de la matriz, cuando se pasó la clasificación. Viene de
   * la MISMA cuenta que la matriz, nunca de una segunda.
   */
  cuadrante: Cuadrante | null;
  /** `true` cuando el ítem no tiene costo cargado y el margen miente. */
  sinCosto: boolean;
  // ---------------------------------------------------------------
  // LO QUE PIDE LA TABLA DE RENTABILIDAD POR ÍTEM (punto 12)
  // ---------------------------------------------------------------
  //
  // Viajan en la misma fila y no en una segunda consulta porque es el
  // mismo ítem: pedirlos aparte obligaría a cruzar dos listas por nombre
  // --que es justo lo que hacía falta evitar-- y a mantener dos órdenes
  // que tienen que coincidir.
  precioPromedio: number;
  costoUnitario: number | null;
  margenUnitario: number | null;
  /** El costo con el tiempo de personal y sala. Es un supuesto, no un gasto. */
  costoRealDelServicio: number | null;
  /** Qué le falta a ese costo para estar completo. Vacío = está completo. */
  faltantesDelCosto: string[];
}

export interface Pareto {
  /**
   * TODAS las filas, no las del 80 %.
   *
   * Antes la lista se cortaba apenas el acumulado llegaba al 80 %, así
   * que el resto del catálogo no se veía nunca. Y el gráfico dibujaba
   * los primeros quince: de 412 ítems se veían 15, elegidos por un
   * criterio que no se podía cambiar. Quien corta ahora es la pantalla,
   * que puede mostrar el resto.
   */
  items: FilaDePareto[];
  /** Por qué criterio está ordenado: cambia el orden y las clases. */
  criterio: CriterioPareto;
  /** Cuántos ítems forman el 80 % (la clase A). */
  cuantos: number;
  /** Qué porcentaje del catálogo son esos. */
  delCatalogoPct: number;
  /** La lectura en una línea, para que nadie tenga que interpretarla. */
  lectura: string;
  /**
   * Los que quedan afuera del orden por tener el criterio en cero o
   * negativo. NO se descartan --antes sí, y eran justo los que más urge
   * mirar--: van al final, contados aparte.
   */
  enCero: number;
}

/** La llave con la que un ítem se encuentra en las dos listas. */
function llaveDeItem(i: { tipo: string; id: string | null; nombre: string }): string {
  return `${i.tipo}-${i.id ?? i.nombre}`;
}

/**
 * El Pareto del catálogo, por margen o por ingresos.
 *
 * ---------------------------------------------------------------------
 * LO QUE ESTA FUNCIÓN PERDÍA, Y YA NO
 * ---------------------------------------------------------------------
 *
 * Relevamiento del 11 de diciembre, confirmado leyendo el código:
 *
 *   1. Calculaba SOLO por margen. No había forma de preguntar «¿quiénes
 *      me traen la plata?», que es la otra mitad de la pregunta.
 *   2. DESCARTABA los de margen cero o negativo antes de ordenar. Los
 *      que más urge mirar no aparecían en ninguna parte.
 *   3. CORTABA la lista en el 80 %. El resto del catálogo no se veía.
 *
 * Los tres eran el mismo error de fondo: decidir acá lo que decide quien
 * mira. Ahora devuelve todo, ordenado y clasificado, y la pantalla elige
 * cuánto muestra.
 */
export function pareto(
  items: ItemRentable[],
  /**
   * La clasificación de la matriz, para que cada fila pueda mostrar su
   * cuadrante con el mismo color y el mismo nombre. Opcional: quien solo
   * quiere el 80/20 no tiene que calcular la matriz.
   */
  clasificacion?: { items: ItemDeMatriz[] },
  criterio: CriterioPareto = "margen"
): Pareto {
  const cuadrantePorItem = new Map<string, Cuadrante | null>();
  for (const m of clasificacion?.items ?? []) {
    cuadrantePorItem.set(llaveDeItem(m), m.sinCosto ? null : m.cuadrante);
  }

  const valorDe = (i: ItemRentable) => (criterio === "ingresos" ? i.ingresos : i.margen);

  // EL ALGORITMO ES EL COMPARTIDO, no una copia: ver `clasificarPareto`.
  // La tabla de clientes usa el mismo, y el día que haya una tercera va a
  // usar el mismo también.
  const clasificadas = clasificarPareto(items, valorDe);
  const salida: FilaDePareto[] = clasificadas.map((c) => ({
    posicion: c.posicion,
    nombre: c.fila.nombre,
    tipo: c.fila.tipo,
    id: c.fila.id,
    linea: c.fila.linea,
    volumen: c.fila.volumen,
    ingresos: c.fila.ingresos,
    margen: c.fila.margen,
    contribucionPct: c.contribucionPct,
    acumuladoPct: c.acumuladoPct,
    clase: c.clase,
    cuadrante: cuadrantePorItem.get(llaveDeItem(c.fila)) ?? null,
    sinCosto: c.fila.sinCosto,
    precioPromedio: c.fila.precioPromedio,
    costoUnitario: c.fila.costoUnitario,
    margenUnitario: c.fila.margenUnitario,
    costoRealDelServicio: c.fila.costoRealDelServicio,
    faltantesDelCosto: c.fila.faltantesDelCosto,
  }));
  const cuantos = cuantosEnA(clasificadas);
  const resto = items.filter((i) => valorDe(i) <= 0);

  const delCatalogo = items.length > 0 ? Math.round((cuantos / items.length) * 1000) / 10 : 0;
  const queEs = delCriterio(criterio);
  return {
    items: salida,
    criterio,
    cuantos,
    delCatalogoPct: delCatalogo,
    enCero: resto.length,
    lectura:
      items.length === 0
        ? "No hay ventas en el período."
        : `${cuantos} de ${items.length} ítems —el ${delCatalogo} % del catálogo— generan el 80 % ${queEs}.` +
          (resto.length > 0
            ? ` Otros ${resto.length} están en cero o en negativo y van al final.`
            : ""),
  };
}

export type Cuadrante = "estrella" | "volumen_sin_margen" | "margen_sin_volumen" | "a_revisar";

export interface ItemDeMatriz {
  nombre: string;
  tipo: "producto" | "servicio";
  id: string | null;
  volumen: number;
  margenUnitario: number | null;
  margen: number;
  cuadrante: Cuadrante;
  sinCosto: boolean;
}

/**
 * LOS CUATRO CUADRANTES, CON SU NOMBRE CLÁSICO — pedido de Miguel del
 * 2026-11-30.
 *
 * Son los nombres de la **ingeniería de menú**, la técnica con la que un
 * restaurante decide qué hacer con cada plato cruzando cuánto se vende
 * con cuánto deja. La idea es la misma acá, y usar su vocabulario tiene
 * una ventaja concreta: «Caballo de batalla» es una expresión que ya
 * significa algo —el que sostiene el día aunque no luzca— y «Volumen sin
 * margen» hay que traducirla cada vez que se lee.
 *
 * CADA UNO LLEVA SU ACCIÓN, y eso es la mitad del valor del cuadro: un
 * ítem clasificado y sin qué hacer con él es una etiqueta. La acción
 * dice qué se decide, no qué se mira.
 *
 * LAS CLAVES NO CAMBIAN —`volumen_sin_margen`, `margen_sin_volumen`—
 * porque describen el criterio con el que el código clasifica, que es
 * exactamente lo que tienen que describir. El nombre clásico es para
 * quien lee la pantalla. La equivalencia vive acá y en ningún otro lado.
 *
 * ESTE ES EL ÚNICO LUGAR donde están escritos: la pantalla de Finanzas
 * tenía su propia copia de los cuatro nombres y el asesor leía la de
 * acá, así que eran dos listas que podían separarse —y el nombre que el
 * usuario viera dependería de dónde lo mirara—.
 */
export interface DescripcionCuadrante {
  clave: Cuadrante;
  /** El nombre clásico de la ingeniería de menú. */
  nombre: string;
  /** Qué significa, en una línea. */
  explicacion: string;
  /** Qué se hace con lo que cae acá. */
  accion: string;
}

export const CUADRANTES: DescripcionCuadrante[] = [
  {
    clave: "estrella",
    nombre: "Estrella",
    explicacion: "Se vende mucho y deja buen margen.",
    accion: "Cuidar: que no falte, que no baje de calidad y que no se le toque el precio sin pensar.",
  },
  {
    clave: "volumen_sin_margen",
    nombre: "Caballo de batalla",
    explicacion: "Se vende mucho, deja poco.",
    accion:
      "Revisar precio o costo: es lo que sostiene el día, así que un punto de margen acá vale " +
      "más que en cualquier otro cuadrante.",
  },
  {
    clave: "margen_sin_volumen",
    nombre: "Enigma",
    explicacion: "Deja buen margen, se vende poco.",
    accion: "Promover: si se vendiera más, sería una estrella. Averiguar por qué no se vende.",
  },
  {
    clave: "a_revisar",
    nombre: "Perro",
    explicacion: "Se vende poco y deja poco.",
    accion:
      "Evaluar si se mantiene: a veces hay que tenerlo igual —un medicamento que salva una " +
      "vida al año— y entonces la decisión es tenerlo a sabiendas.",
  },
];

const POR_CLAVE: Record<Cuadrante, DescripcionCuadrante> = {
  estrella: CUADRANTES[0],
  volumen_sin_margen: CUADRANTES[1],
  margen_sin_volumen: CUADRANTES[2],
  a_revisar: CUADRANTES[3],
};

/** El cuadrante, para mostrarlo. */
export function cuadrante(clave: Cuadrante): DescripcionCuadrante {
  return POR_CLAVE[clave];
}

/**
 * El nombre con su explicación, en una línea.
 *
 * Es lo que usan el asesor y las exportaciones, donde no hay espacio
 * para dos renglones: «Caballo de batalla (se vende mucho, deja poco)».
 */
export const NOMBRE_CUADRANTE: Record<Cuadrante, string> = {
  estrella: `${POR_CLAVE.estrella.nombre} (se vende mucho y deja buen margen)`,
  volumen_sin_margen: `${POR_CLAVE.volumen_sin_margen.nombre} (se vende mucho, deja poco)`,
  margen_sin_volumen: `${POR_CLAVE.margen_sin_volumen.nombre} (deja buen margen, se vende poco)`,
  a_revisar: `${POR_CLAVE.a_revisar.nombre} (se vende poco y deja poco)`,
};

/**
 * La matriz volumen × margen.
 *
 * LOS CORTES SON LAS MEDIANAS, no promedios: un solo ítem de volumen
 * enorme correría el promedio y mandaría a todo el catálogo al cuadrante
 * de «poco volumen». Con la mediana, la mitad del catálogo queda de cada
 * lado por construcción, que es lo que una matriz de cuadrantes quiere
 * decir.
 *
 * LOS ÍTEMS SIN COSTO NO SE CLASIFICAN POR SU MARGEN: se marcan y se
 * listan aparte. Clasificar como «estrella» a un producto cuyo costo
 * nadie cargó es el error que esta pantalla existe para no cometer.
 */
export function matriz(items: ItemRentable[]): {
  cortes: { volumen: number; margenUnitario: number };
  items: ItemDeMatriz[];
  conteo: Record<Cuadrante, number>;
  sinClasificar: number;
  /**
   * Los cuatro cuadrantes con su nombre, su explicación y su acción.
   *
   * VIAJAN CON LOS DATOS para que la pantalla no tenga su propia copia
   * de los nombres —la tenía, y una lista en dos lugares es una lista
   * que un día dice dos cosas—.
   */
  cuadrantes: DescripcionCuadrante[];
} {
  const clasificables = items.filter((i) => !i.sinCosto && i.margenUnitario !== null);
  const corteVolumen = mediana(clasificables.map((i) => i.volumen));
  const corteMargen = mediana(clasificables.map((i) => i.margenUnitario as number));
  const salida: ItemDeMatriz[] = items.map((i) => {
    const altoVolumen = i.volumen >= corteVolumen;
    const altoMargen = (i.margenUnitario ?? 0) >= corteMargen;
    const cuadrante: Cuadrante = altoVolumen
      ? altoMargen
        ? "estrella"
        : "volumen_sin_margen"
      : altoMargen
        ? "margen_sin_volumen"
        : "a_revisar";
    return {
      nombre: i.nombre,
      tipo: i.tipo,
      id: i.id,
      volumen: i.volumen,
      margenUnitario: i.margenUnitario,
      margen: i.margen,
      cuadrante,
      sinCosto: i.sinCosto,
    };
  });
  const conteo: Record<Cuadrante, number> = {
    estrella: 0,
    volumen_sin_margen: 0,
    margen_sin_volumen: 0,
    a_revisar: 0,
  };
  for (const i of salida) if (!i.sinCosto) conteo[i.cuadrante] += 1;
  return {
    cortes: { volumen: corteVolumen, margenUnitario: corteMargen },
    items: salida,
    conteo,
    sinClasificar: salida.filter((i) => i.sinCosto).length,
    cuadrantes: CUADRANTES,
  };
}

function mediana(xs: number[]): number {
  if (xs.length === 0) return 0;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

// =====================================================================
// EROSIÓN DE MARGEN (§2)
// =====================================================================

export interface AlertaErosion {
  tipo: "costo_subio" | "bajo_minimo";
  productoId: string | null;
  servicioId: string | null;
  nombre: string;
  linea: string | null;
  costoAnterior: number | null;
  costoActual: number;
  subidaPct: number | null;
  precio: number;
  margenPct: number | null;
  /** Desde cuándo el precio no se mueve. */
  precioDesde: string | null;
  mensaje: string;
}

/**
 * Las dos alertas de erosión de la §2.
 *
 * 1. EL COSTO SUBIÓ Y EL PRECIO NO. Se compara la última compra con la
 *    anterior, y se mira si hubo algún cambio de precio DESPUÉS de esa
 *    compra (`inv_precios_historial`). Si no lo hubo, el margen se comió
 *    la diferencia y nadie lo decidió.
 * 2. UN SERVICIO QUEDÓ DEBAJO DEL MÍNIMO de la política `margen.minimo`.
 *
 * LO QUE YA MIRÓ ALGUIEN NO VUELVE A AVISAR, hasta que el costo cambie
 * otra vez: la decisión fue sobre el costo que se vio, no sobre éste.
 */
export async function erosion(
  db: PoolClient,
  tenantId: string
): Promise<{ alertas: AlertaErosion[]; margenMinimo: number }> {
  const margenMinimo = await politicaNumero(db, tenantId, "margen.minimo");

  const costos = await db.query<{
    producto_id: string;
    nombre: string;
    linea: string | null;
    costo_actual: string;
    costo_anterior: string | null;
    compra_en: string;
    precio: string | null;
    precio_desde: string | null;
    atendida: boolean;
  }>(
    `WITH compras AS (
       SELECT m.producto_id, m.costo_unitario, m.creado_en,
              row_number() OVER (PARTITION BY m.producto_id ORDER BY m.creado_en DESC) AS n
         FROM inv_movimientos m
        WHERE m.tenant_id = $1 AND m.tipo = 'compra'
          AND m.costo_unitario IS NOT NULL AND m.costo_unitario > 0
     ),
     ultima AS (SELECT * FROM compras WHERE n = 1),
     previa AS (SELECT * FROM compras WHERE n = 2)
     SELECT u.producto_id,
            pr.nombre,
            pr.linea_negocio AS linea,
            u.costo_unitario::text AS costo_actual,
            pv.costo_unitario::text AS costo_anterior,
            u.creado_en::text AS compra_en,
            (SELECT pre.precio_venta::text FROM inv_presentaciones pre
              WHERE pre.producto_id = u.producto_id AND pre.para_venta AND pre.activo
              ORDER BY pre.factor LIMIT 1) AS precio,
            (SELECT max(h.cambiado_en)::text FROM inv_precios_historial h
               JOIN inv_presentaciones pre2 ON pre2.id = h.presentacion_id
              WHERE pre2.producto_id = u.producto_id) AS precio_desde,
            EXISTS (
              SELECT 1 FROM fin_erosion_atendida ea
               WHERE ea.tenant_id = $1 AND ea.producto_id = u.producto_id
                 AND ea.costo_visto = u.costo_unitario
            ) AS atendida
       FROM ultima u
       JOIN inv_productos pr ON pr.id = u.producto_id
       LEFT JOIN previa pv ON pv.producto_id = u.producto_id
      WHERE pr.tenant_id = $1 AND pr.activo
        AND pv.costo_unitario IS NOT NULL
        AND u.costo_unitario > pv.costo_unitario`,
    [tenantId]
  );

  const alertas: AlertaErosion[] = [];
  for (const f of costos.rows) {
    if (f.atendida) continue;
    // El precio cambió DESPUÉS de la compra: alguien ya reaccionó.
    if (f.precio_desde && f.precio_desde > f.compra_en) continue;
    const actual = Number(f.costo_actual);
    const anterior = f.costo_anterior === null ? null : Number(f.costo_anterior);
    const precio = f.precio === null ? 0 : Number(f.precio);
    const subida =
      anterior && anterior > 0 ? Math.round(((actual - anterior) / anterior) * 1000) / 10 : null;
    alertas.push({
      tipo: "costo_subio",
      productoId: f.producto_id,
      servicioId: null,
      nombre: f.nombre,
      linea: f.linea,
      costoAnterior: anterior,
      costoActual: actual,
      subidaPct: subida,
      precio,
      margenPct: precio > 0 ? Math.round(((precio - actual) / precio) * 1000) / 10 : null,
      precioDesde: f.precio_desde,
      mensaje:
        `El costo de «${f.nombre}» subió ${subida === null ? "" : subida + " % "}` +
        `en la última compra y el precio de venta no se movió desde entonces.`,
    });
  }

  // 2. Servicios debajo del margen mínimo de la política.
  const servicios = await costoDeServicios(
    db,
    tenantId,
    await hoyEnLaClinica(db, tenantId)
  );
  for (const s of servicios) {
    if (s.precio <= 0) continue;
    // Un servicio sin ningún costo cargado NO entra: no se puede decir
    // que está debajo del mínimo cuando el costo está en cero por falta
    // de dato. Entra en la lista de «sin costo», que es otra cosa.
    if (s.total === 0) continue;
    const pct = Math.round(((s.precio - s.total) / s.precio) * 1000) / 10;
    if (pct >= margenMinimo) continue;
    alertas.push({
      tipo: "bajo_minimo",
      productoId: null,
      servicioId: s.servicioId,
      nombre: s.servicio,
      linea: s.lineaNegocio,
      costoAnterior: null,
      costoActual: s.total,
      subidaPct: null,
      precio: s.precio,
      margenPct: pct,
      precioDesde: null,
      mensaje:
        `«${s.servicio}» deja ${pct} % de margen contando insumos y tiempo, debajo del ` +
        `mínimo de ${margenMinimo} % que fijó la clínica.`,
    });
  }

  return { alertas, margenMinimo };
}

export async function atenderErosion(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { productoId: string; costoVisto: number; decision: string; nota?: string | null }
): Promise<void> {
  await db.query(
    `INSERT INTO fin_erosion_atendida
       (tenant_id, producto_id, costo_visto, decision, nota, atendido_por)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (tenant_id, producto_id, costo_visto) DO UPDATE
       SET decision = EXCLUDED.decision, nota = EXCLUDED.nota,
           atendido_por = EXCLUDED.atendido_por, atendido_en = now()`,
    [tenantId, d.productoId, d.costoVisto, d.decision, d.nota ?? null, personaId]
  );
}

// =====================================================================
// IMPACTO DE DESCUENTOS Y DE CAMPAÑAS (§2)
// =====================================================================

export interface ImpactoDescuentos {
  total: number;
  /** Qué parte del margen bruto se fue en descuentos. */
  sobreMargenPct: number | null;
  porMotivo: Array<{ motivo: string; monto: number; cargos: number; autorizados: number }>;
  porPersona: Array<{ persona: string; monto: number; cargos: number; sobreTopePct: number | null }>;
  lectura: string;
}

export async function impactoDeDescuentos(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<ImpactoDescuentos> {
  const porMotivo = await db.query<{
    motivo: string;
    monto: string;
    cargos: number;
    autorizados: number;
  }>(
    `SELECT COALESCE(md.etiqueta, c.descuento_codigo_otro, 'Sin motivo registrado') AS motivo,
            sum(c.descuento)::numeric(14,2)::text AS monto,
            count(*)::int AS cargos,
            count(*) FILTER (WHERE c.descuento_autorizado_por IS NOT NULL)::int AS autorizados
       FROM vta_cargos c
       LEFT JOIN vta_motivos_descuento md ON md.id = c.motivo_descuento_id
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND COALESCE(c.descuento, 0) > 0
        AND c.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta]
  );

  const porPersona = await db.query<{ persona: string; monto: string; cargos: number }>(
    `SELECT COALESCE(per.nombre, 'Sin registrar') AS persona,
            sum(c.descuento)::numeric(14,2)::text AS monto,
            count(*)::int AS cargos
       FROM vta_cargos c
       LEFT JOIN personas per ON per.id = COALESCE(c.descuento_autorizado_por, c.creado_por)
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND COALESCE(c.descuento, 0) > 0
        AND c.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta]
  );

  const lineas = await porLineaDeNegocio(db, tenantId, p);
  const margen = lineas.reduce((s, l) => s + l.margen, 0);
  const total = porMotivo.rows.reduce((s, f) => s + Number(f.monto), 0);

  return {
    total: Math.round(total * 100) / 100,
    // EL DESCUENTO SALE DEL MARGEN, NO DEL INGRESO: por eso se compara
    // contra el margen. Un descuento del 10 % sobre el precio puede ser
    // el 40 % del margen de ese ítem, y es la cifra que importa.
    sobreMargenPct: margen > 0 ? Math.round((total / (margen + total)) * 1000) / 10 : null,
    porMotivo: porMotivo.rows.map((f) => ({
      motivo: f.motivo,
      monto: Number(f.monto),
      cargos: f.cargos,
      autorizados: f.autorizados,
    })),
    porPersona: porPersona.rows.map((f) => ({
      persona: f.persona,
      monto: Number(f.monto),
      cargos: f.cargos,
      sobreTopePct: null,
    })),
    lectura:
      total === 0
        ? "No se dieron descuentos en el período."
        : `Los descuentos del período costaron ₡${Math.round(total).toLocaleString("es-CR")} de margen. ` +
          `El descuento sale del margen, no del precio: un 10 % sobre el precio puede ser la mitad del margen del ítem.`,
  };
}

export interface MargenDeCampana {
  campanaId: string;
  nombre: string;
  estado: string;
  ventaAtribuida: number;
  /** El costo de los mensajes, del 14. */
  costoMensajes: number;
  /** Margen estimado de la venta atribuida, con el margen de la clínica. */
  margenEstimado: number;
  resultado: number;
  /** Por qué el margen es estimado y no exacto. */
  salvedad: string;
}

/**
 * El margen neto de cada campaña contra su venta atribuida.
 *
 * EL MARGEN DE LA VENTA ATRIBUIDA ES ESTIMADO, y la salvedad lo dice: la
 * venta atribuida del 14 es un MONTO por cliente, no la lista de cargos,
 * así que no se puede calcular el costo exacto de lo que compró. Se
 * aplica el margen porcentual de la clínica en el período, que es el
 * mejor estimador disponible y es explícito.
 */
export async function margenDeCampanas(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<MargenDeCampana[]> {
  const lineas = await porLineaDeNegocio(db, tenantId, p);
  const ingresos = lineas.reduce((s, l) => s + l.ingresos, 0);
  const margen = lineas.reduce((s, l) => s + l.margen, 0);
  const margenPct = ingresos > 0 ? margen / ingresos : 0;

  const r = await db.query<{
    id: string;
    nombre: string;
    estado: string;
    venta: string;
    costo: string;
  }>(
    `SELECT ca.id, ca.nombre, ca.estado,
            COALESCE(sum(d.venta_atribuida), 0)::numeric(14,2)::text AS venta,
            COALESCE(ca.costo_estimado, 0)::numeric(14,2)::text AS costo
       FROM crm_campanas ca
       LEFT JOIN crm_campana_destinatarios d
              ON d.campana_id = ca.id AND d.grupo = 'tratamiento'
      WHERE ca.tenant_id = $1
        AND ca.enviada_en::date BETWEEN $2::date AND $3::date
      GROUP BY ca.id, ca.nombre, ca.estado, ca.costo_estimado
      ORDER BY 4 DESC`,
    [tenantId, p.desde, p.hasta]
  );

  return r.rows.map((f) => {
    const venta = Number(f.venta);
    const costo = Number(f.costo);
    const margenEstimado = Math.round(venta * margenPct * 100) / 100;
    return {
      campanaId: f.id,
      nombre: f.nombre,
      estado: f.estado,
      ventaAtribuida: venta,
      costoMensajes: costo,
      margenEstimado,
      resultado: Math.round((margenEstimado - costo) * 100) / 100,
      salvedad:
        `El margen se estima aplicando el ${Math.round(margenPct * 1000) / 10} % de margen de la ` +
        `clínica en el período a la venta atribuida. La venta atribuida es un monto por cliente, ` +
        `no la lista de cargos, así que su costo exacto no es reconstruible.`,
    };
  });
}

// =====================================================================
// VARIACIÓN DE PRECIO, VOLUMEN Y MEZCLA (§2)
// =====================================================================

export interface Variacion {
  linea: string;
  nombre: string;
  margenAntes: number;
  margenAhora: number;
  diferencia: number;
  /** Lo que explica el cambio de volumen, al margen unitario viejo. */
  porVolumen: number;
  /** Lo que explica el cambio de margen unitario, al volumen nuevo. */
  porPrecio: number;
  /** Lo que explica haber vendido otra mezcla de ítems. */
  porMezcla: number;
  lectura: string;
}

/**
 * Por qué cambió el margen de una línea entre dos períodos.
 *
 * LA DESCOMPOSICIÓN ES EXACTA Y ESTÁ ORDENADA: volumen al margen
 * unitario viejo, después precio al volumen nuevo, y la mezcla es el
 * residuo. Ordenarla distinto da otros tres números que suman lo mismo,
 * y por eso el orden se declara acá y la pantalla lo repite: una
 * descomposición sin su orden es tres números que nadie puede reproducir.
 */
export async function variacion(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  contra?: Periodo
): Promise<Variacion[]> {
  const previo = contra ?? periodoAnterior(p);
  const ahora = await itemsPorLinea(db, tenantId, p);
  const antes = await itemsPorLinea(db, tenantId, previo);
  const nombres = await db.query<{ codigo: string; nombre: string }>(
    `SELECT codigo, nombre FROM lineas_negocio`
  );
  const nombre = new Map(nombres.rows.map((f) => [f.codigo, f.nombre]));

  const salida: Variacion[] = [];
  for (const linea of new Set([...ahora.keys(), ...antes.keys()])) {
    const a = antes.get(linea) ?? new Map();
    const b = ahora.get(linea) ?? new Map();
    let porVolumen = 0;
    let porPrecio = 0;
    let margenAntes = 0;
    let margenAhora = 0;
    for (const item of new Set([...a.keys(), ...b.keys()])) {
      const va = a.get(item);
      const vb = b.get(item);
      const qa = va?.volumen ?? 0;
      const qb = vb?.volumen ?? 0;
      const ma = va && va.volumen > 0 ? va.margen / va.volumen : 0;
      const mb = vb && vb.volumen > 0 ? vb.margen / vb.volumen : 0;
      margenAntes += va?.margen ?? 0;
      margenAhora += vb?.margen ?? 0;
      porVolumen += (qb - qa) * ma;
      porPrecio += (mb - ma) * qb;
    }
    const diferencia = margenAhora - margenAntes;
    const porMezcla = diferencia - porVolumen - porPrecio;
    salida.push({
      linea,
      nombre: nombre.get(linea) ?? "Sin línea asignada",
      margenAntes: red(margenAntes),
      margenAhora: red(margenAhora),
      diferencia: red(diferencia),
      porVolumen: red(porVolumen),
      porPrecio: red(porPrecio),
      porMezcla: red(porMezcla),
      lectura: lecturaDeVariacion(red(diferencia), red(porVolumen), red(porPrecio), red(porMezcla)),
    });
  }
  return salida.sort((x, y) => Math.abs(y.diferencia) - Math.abs(x.diferencia));
}

function lecturaDeVariacion(dif: number, vol: number, pre: number, mez: number): string {
  if (dif === 0) return "El margen no cambió.";
  const partes: Array<[string, number]> = [
    ["el volumen", vol],
    ["el margen unitario", pre],
    ["la mezcla de lo que se vendió", mez],
  ];
  const mayor = partes.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  const verbo = dif > 0 ? "subió" : "bajó";
  return (
    `El margen ${verbo} ₡${Math.abs(Math.round(dif)).toLocaleString("es-CR")}. ` +
    `Lo que más pesó fue ${mayor[0]} (₡${Math.round(mayor[1]).toLocaleString("es-CR")}).`
  );
}

function red(n: number): number {
  return Math.round(n * 100) / 100;
}

async function itemsPorLinea(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Map<string, Map<string, { volumen: number; margen: number }>>> {
  const r = await db.query<{
    linea: string;
    item: string;
    volumen: string;
    margen: string;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT ${LINEA_DEL_CARGO} AS linea,
            COALESCE(c.servicio_id::text, pre.producto_id::text, c.descripcion) AS item,
            sum(c.cantidad)::text AS volumen,
            COALESCE(sum(${INGRESO_CARGO} - ${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS margen
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DEL_PERIODO}
      GROUP BY 1, 2`,
    [tenantId, p.desde, p.hasta]
  );
  const m = new Map<string, Map<string, { volumen: number; margen: number }>>();
  for (const f of r.rows) {
    if (!m.has(f.linea)) m.set(f.linea, new Map());
    m.get(f.linea)!.set(f.item, { volumen: Number(f.volumen), margen: Number(f.margen) });
  }
  return m;
}

// =====================================================================
// PUNTO DE EQUILIBRIO (§2)
// =====================================================================

export interface PuntoDeEquilibrio {
  /** Gastos del período que no dependen del volumen. */
  costosFijos: number;
  /** Margen de contribución sobre ingresos, del período. */
  margenPct: number | null;
  /** Cuánto hay que facturar para cubrir los fijos. */
  facturacionNecesaria: number | null;
  /** Lo que se facturó de verdad. */
  facturacionReal: number;
  /** Qué parte del mes ya está cubierta. */
  cubiertoPct: number | null;
  porLinea: Array<{
    linea: string;
    nombre: string;
    margenPct: number | null;
    facturacionNecesaria: number | null;
    facturacionReal: number;
  }>;
  supuestos: string[];
}

/**
 * El punto de equilibrio de la clínica y de cada línea.
 *
 * LOS «COSTOS FIJOS» SON LOS GASTOS DEL PERÍODO, y eso es un supuesto
 * fuerte que la pantalla declara: `fin_gastos` no distingue fijo de
 * variable. Los costos variables de verdad —el producto que sale del
 * inventario, los insumos, la comisión— ya están DENTRO del margen de
 * contribución, así que lo que queda en gastos es casi todo fijo: el
 * alquiler, la luz, los salarios. «Casi» es la palabra importante, y por
 * eso es un supuesto y no un hecho.
 *
 * POR LÍNEA, con los gastos directos de la línea más su parte de los
 * generales según el criterio de reparto: una línea no tiene punto de
 * equilibrio propio sin decidir qué parte del alquiler le toca.
 */
export async function puntoDeEquilibrio(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<PuntoDeEquilibrio> {
  const tc = await tipoCambioDelDia(db, tenantId, "USD");
  const g = await db.query<{ linea: string | null; total: string }>(
    `SELECT g.linea_negocio AS linea,
            sum(g.monto * CASE WHEN g.moneda = 'USD' THEN $4::numeric ELSE 1 END)
              ::numeric(14,2)::text AS total
       FROM fin_gastos g
      WHERE g.tenant_id = $1 AND g.estado = 'real'
        AND g.fecha BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta, tc]
  );
  const directos = new Map<string, number>();
  let generales = 0;
  for (const f of g.rows) {
    if (f.linea === null) generales += Number(f.total);
    else directos.set(f.linea, Number(f.total));
  }
  const fijos = [...directos.values()].reduce((s, v) => s + v, 0) + generales;

  const lineas = await porLineaDeNegocio(db, tenantId, p);
  const ingresos = lineas.reduce((s, l) => s + l.ingresos, 0);
  const margen = lineas.reduce((s, l) => s + l.margen, 0);
  const pct = ingresos > 0 ? margen / ingresos : null;

  return {
    costosFijos: red(fijos),
    margenPct: pct === null ? null : Math.round(pct * 1000) / 10,
    facturacionNecesaria: pct && pct > 0 ? red(fijos / pct) : null,
    facturacionReal: red(ingresos),
    cubiertoPct: pct && pct > 0 && fijos > 0 ? Math.round((margen / fijos) * 1000) / 10 : null,
    porLinea: lineas.map((l) => {
      const pctLinea = l.ingresos > 0 ? l.margen / l.ingresos : null;
      const fijosLinea =
        (directos.get(l.linea) ?? 0) + (ingresos > 0 ? (generales * l.ingresos) / ingresos : 0);
      return {
        linea: l.linea,
        nombre: l.linea,
        margenPct: pctLinea === null ? null : Math.round(pctLinea * 1000) / 10,
        facturacionNecesaria: pctLinea && pctLinea > 0 ? red(fijosLinea / pctLinea) : null,
        facturacionReal: l.ingresos,
      };
    }),
    supuestos: [
      "Se toman como costos fijos TODOS los gastos del período: `fin_gastos` no distingue fijo de " +
        "variable. Los costos variables (producto, insumos, comisión) ya están dentro del margen de contribución.",
      "El punto de equilibrio por línea reparte los gastos generales por ingresos, porque una línea " +
        "no tiene punto de equilibrio propio sin decidir qué parte del alquiler le toca.",
    ],
  };
}

// =====================================================================
// RENTABILIDAD POR CLIENTE (§2)
// =====================================================================

export interface ClienteRentable {
  propietarioId: string;
  nombre: string;
  visitas: number;
  ingresos: number;
  margen: number;
  margenPct: number | null;
  /** Margen de TODA la historia, que es lo que alimenta el valor de vida del 14. */
  margenAcumulado: number;
  primeraVisita: string | null;
}

export async function rentabilidadPorCliente(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  limite = 50
): Promise<ClienteRentable[]> {
  const r = await db.query<{
    propietario_id: string;
    nombre: string;
    visitas: number;
    ingresos: string;
    margen: string;
    acumulado: string;
    primera: string | null;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO},
     cargos AS (
       SELECT cu.propietario_id,
              c.cuenta_id,
              c.creado_en,
              ${INGRESO_CARGO} AS ingreso,
              ${COSTO_DIRECTO} AS costo
         ${FROM_CARGOS_CON_COSTO}
         JOIN vta_cuentas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
          -- UNA VENTA ANULADA NO ES UN INGRESO: ver CUENTA_NO_ANULADA.
          AND ${CUENTA_NO_ANULADA}
          AND cu.propietario_id IS NOT NULL
     )
     SELECT g.propietario_id,
            pr.nombre,
            count(DISTINCT g.cuenta_id) FILTER (
              WHERE g.creado_en::date BETWEEN $2::date AND $3::date
            )::int AS visitas,
            COALESCE(sum(g.ingreso) FILTER (
              WHERE g.creado_en::date BETWEEN $2::date AND $3::date
            ), 0)::numeric(14,2)::text AS ingresos,
            COALESCE(sum(g.ingreso - g.costo) FILTER (
              WHERE g.creado_en::date BETWEEN $2::date AND $3::date
            ), 0)::numeric(14,2)::text AS margen,
            COALESCE(sum(g.ingreso - g.costo), 0)::numeric(14,2)::text AS acumulado,
            min(g.creado_en)::date::text AS primera
       FROM cargos g
       JOIN propietarios pr ON pr.id = g.propietario_id
      WHERE pr.tenant_id = $1
      GROUP BY 1, 2
     HAVING COALESCE(sum(g.ingreso) FILTER (
              WHERE g.creado_en::date BETWEEN $2::date AND $3::date
            ), 0) > 0
      ORDER BY 5 DESC
      LIMIT $4`,
    [tenantId, p.desde, p.hasta, limite]
  );
  return r.rows.map((f) => {
    const ingresos = Number(f.ingresos);
    const margen = Number(f.margen);
    return {
      propietarioId: f.propietario_id,
      nombre: f.nombre,
      visitas: f.visitas,
      ingresos,
      margen,
      margenPct: ingresos > 0 ? Math.round((margen / ingresos) * 1000) / 10 : null,
      margenAcumulado: Number(f.acumulado),
      primeraVisita: f.primera,
    };
  });
}

// =====================================================================
// ÍTEMS SIN COSTO CARGADO (§2 y guía §8.3)
// =====================================================================

export interface ItemSinCosto {
  tipo: "producto" | "servicio";
  id: string;
  nombre: string;
  linea: string | null;
  vendidos: number;
  ingresos: number;
  motivo: string;
}

/**
 * La lista a la que lleva «hay N ítems sin costo».
 *
 * DOS MOTIVOS DISTINTOS, y la lista los distingue porque se arreglan en
 * pantallas distintas: un producto sin costo de compra se arregla en el
 * producto; un servicio sin receta, en la receta del servicio.
 */
export async function itemsSinCosto(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<ItemSinCosto[]> {
  const r = await db.query<{
    tipo: "producto" | "servicio";
    id: string;
    nombre: string;
    linea: string | null;
    vendidos: string;
    ingresos: string;
    tiene_receta: boolean;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT CASE WHEN c.servicio_id IS NOT NULL THEN 'servicio' ELSE 'producto' END AS tipo,
            COALESCE(c.servicio_id::text, pre.producto_id::text) AS id,
            COALESCE(s.nombre, pr.nombre, c.descripcion) AS nombre,
            COALESCE(s.linea_negocio, pr.linea_negocio) AS linea,
            sum(c.cantidad)::text AS vendidos,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            bool_or(cr.insumos > 0) AS tiene_receta
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
      WHERE ${CARGOS_DEL_PERIODO}
        AND ${SIN_COSTO}
        AND COALESCE(c.servicio_id::text, pre.producto_id::text) IS NOT NULL
      GROUP BY 1, 2, 3, 4
      ORDER BY 6 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows.map((f) => ({
    tipo: f.tipo,
    id: f.id,
    nombre: f.nombre,
    linea: f.linea,
    vendidos: Number(f.vendidos),
    ingresos: Number(f.ingresos),
    motivo:
      f.tipo === "producto"
        ? "el producto no tiene costo de compra registrado"
        : f.tiene_receta
          ? "algún insumo de la receta no tiene costo"
          : "el servicio no tiene receta de insumos cargada",
  }));
}

// =====================================================================
// EL PARETO DE CLIENTES — punto 13 de la cola del 14 de diciembre
// =====================================================================
//
// «Finanzas → Rentabilidad, junto a productos y servicios y con el mismo
// componente: tres pestañas que contestan la misma clase de pregunta
// tienen que verse y funcionar igual.»
//
// ---------------------------------------------------------------------
// QUÉ CAMBIA RESPECTO DE `rentabilidadPorCliente`
// ---------------------------------------------------------------------
//
// Aquella devuelve los primeros cincuenta por margen y nada más: ni
// mascotas, ni ticket promedio, ni última visita, ni las líneas que el
// cliente consume. Sirve para la tarjeta «mejores clientes» del
// dashboard, y se queda como está.
//
// Esta devuelve TODOS los del período, con lo que hace falta para
// decidir: a quién llamar, a quién no perder. Es la misma diferencia que
// hay entre el Pareto de ítems viejo y el nuevo.
//
// ---------------------------------------------------------------------
// EL RIESGO NO SE CALCULA ACÁ
// ---------------------------------------------------------------------
//
// Se toma de `clientesEnRiesgo` (`crm/indicadores.ts`), que es el mismo
// que usan la bandeja del día y el programa de recuperación: tres visitas
// mínimo y 3× el intervalo propio del cliente. Un segundo criterio de
// riesgo en esta tabla sería un cliente «en riesgo» acá y «al día» en el
// CRM, y nadie sabría cuál creer. Lo pide el propio punto.
// =====================================================================

export interface FilaDeClientePareto {
  posicion: number;
  propietarioId: string;
  nombre: string;
  /** Cuántas mascotas suyas tuvieron cargos en el período. */
  mascotas: number;
  /** Días distintos con compra, no cantidad de cuentas. */
  visitas: number;
  ingresos: number;
  margen: number;
  margenPct: number | null;
  /** Ingresos ÷ visitas. Lo que deja cada vez que viene. */
  ticketPromedio: number;
  /** Las líneas de negocio que consume, para saber qué le falta ofrecerle. */
  lineas: string[];
  ultimaVisita: string | null;
  /** Días desde la última compra. `null` si nunca compró en el período. */
  diasSinVenir: number | null;
  contribucionPct: number;
  acumuladoPct: number;
  clase: ClasePareto;
  /** Del mismo `clientesEnRiesgo` que el CRM, no de un criterio propio. */
  enRiesgo: boolean;
}

export interface ParetoDeClientes {
  clientes: FilaDeClientePareto[];
  criterio: CriterioPareto;
  cuantos: number;
  delTotalPct: number;
  lectura: string;
  /**
   * LA ALERTA QUE VALE LA PANTALLA: los del 80 % que además están en
   * riesgo o hace mucho que no vienen. Son los que más cuesta perder.
   */
  enRiesgoDelOchenta: number;
}

export async function paretoDeClientes(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  criterio: CriterioPareto = "ingresos"
): Promise<ParetoDeClientes> {
  const r = await db.query<{
    propietario_id: string;
    nombre: string;
    mascotas: number;
    visitas: number;
    ingresos: string;
    margen: string;
    lineas: string[] | null;
    ultima: string | null;
    dias_sin_venir: number | null;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO},
     cargos AS (
       SELECT cu.propietario_id,
              c.cuenta_id,
              c.paciente_id,
              ${LINEA_DEL_CARGO} AS linea_negocio,
              c.creado_en,
              ${INGRESO_CARGO} AS ingreso,
              ${COSTO_DIRECTO} AS costo
         ${FROM_CARGOS_CON_COSTO}
         ${JOIN_LINEA_DEL_CARGO}
         JOIN vta_cuentas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
          AND ${CUENTA_NO_ANULADA}
          AND cu.propietario_id IS NOT NULL
          AND c.creado_en::date BETWEEN $2::date AND $3::date
     )
     SELECT g.propietario_id,
            pr.nombre,
            count(DISTINCT g.paciente_id)::int AS mascotas,
            -- VISITAS = DÍAS DISTINTOS CON COMPRA, no cantidad de cuentas.
            -- Es el mismo criterio que la ficha del cliente usa desde la
            -- cola C: dos cuentas el mismo día son una visita.
            count(DISTINCT g.creado_en::date)::int AS visitas,
            COALESCE(sum(g.ingreso), 0)::numeric(14,2)::text AS ingresos,
            COALESCE(sum(g.ingreso - g.costo), 0)::numeric(14,2)::text AS margen,
            array_remove(array_agg(DISTINCT g.linea_negocio), NULL) AS lineas,
            max(g.creado_en)::date::text AS ultima,
            (CURRENT_DATE - max(g.creado_en)::date)::int AS dias_sin_venir
       FROM cargos g
       JOIN propietarios pr ON pr.id = g.propietario_id
      WHERE pr.tenant_id = $1 AND pr.unificado_hacia_id IS NULL
      GROUP BY 1, 2
     HAVING COALESCE(sum(g.ingreso), 0) <> 0
      ORDER BY 5 DESC`,
    [tenantId, p.desde, p.hasta]
  );

  // EL RIESGO, DEL MISMO LUGAR QUE EL CRM. Se pide una sola vez y se
  // cruza por id: pedirlo cliente por cliente serían cientos de
  // consultas dentro de una transacción corta.
  const riesgo = await clientesEnRiesgo(db, tenantId, 1000);
  const enRiesgo = new Set(riesgo.map((x) => x.propietarioId));

  const base = r.rows.map((f) => {
    const ingresos = Number(f.ingresos);
    const margen = Number(f.margen);
    const visitas = f.visitas;
    return {
      propietarioId: f.propietario_id,
      nombre: f.nombre,
      mascotas: f.mascotas,
      visitas,
      ingresos,
      margen,
      margenPct: ingresos > 0 ? Math.round((margen / ingresos) * 1000) / 10 : null,
      // EL TICKET PROMEDIO SE DIVIDE POR VISITAS, no por cuentas: es «lo
      // que deja cada vez que viene», que es la pregunta real.
      ticketPromedio: visitas > 0 ? Math.round((ingresos / visitas) * 100) / 100 : 0,
      lineas: f.lineas ?? [],
      ultimaVisita: f.ultima,
      diasSinVenir: f.dias_sin_venir,
      enRiesgo: enRiesgo.has(f.propietario_id),
    };
  });

  const clasificadas = clasificarPareto(base, (c) =>
    criterio === "margen" ? c.margen : c.ingresos
  );
  const clientes: FilaDeClientePareto[] = clasificadas.map((c) => ({
    posicion: c.posicion,
    ...c.fila,
    contribucionPct: c.contribucionPct,
    acumuladoPct: c.acumuladoPct,
    clase: c.clase,
  }));

  const cuantos = cuantosEnA(clasificadas);
  const delTotal = base.length > 0 ? Math.round((cuantos / base.length) * 1000) / 10 : 0;
  const enRiesgoDelOchenta = clientes.filter((c) => c.clase === "A" && c.enRiesgo).length;
  const queEs = delCriterio(criterio);

  return {
    clientes,
    criterio,
    cuantos,
    delTotalPct: delTotal,
    enRiesgoDelOchenta,
    lectura:
      base.length === 0
        ? "Ningún cliente compró en el período."
        : `${cuantos} de ${base.length} clientes generan el 80 % ${queEs}.` +
          (enRiesgoDelOchenta > 0
            ? ` ${enRiesgoDelOchenta} de ellos está en riesgo: son los que más cuesta perder.`
            : ""),
  };
}
