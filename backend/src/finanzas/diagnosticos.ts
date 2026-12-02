import { PoolClient } from "pg";
import { Periodo } from "../metricas/diccionario";
import { politicaNumero } from "../clinica/politicas";
import { costoDeServicios } from "./costos";
import {
  erosion,
  impactoDeDescuentos,
  margenDeItems,
  matriz,
  pareto,
  puntoDeEquilibrio,
  rentabilidadPor,
  itemsSinCosto,
  variacion,
  cuadrante,
} from "./rentabilidad";
import { PANTALLA } from "../pantallas";

// ---------------------------------------------------------------------
// DIAGNÓSTICOS PARA EL ASESOR — prompt 10b, §6.
//
// SON LAS MISMAS FUNCIONES QUE LA PANTALLA, envueltas en una forma
// uniforme. El 16b las va a llamar como herramientas, y la regla es la
// de la guía: **el agente no calcula nada**. Si el asesor dijera un
// número que la pantalla no muestra, la dueña tendría dos verdades y
// ninguna forma de decidir cuál creer.
//
// CADA DIAGNÓSTICO TRAE SU LECTURA Y SUS SUPUESTOS, en texto. No es
// adorno: es lo que el asesor tiene que repetir cuando conteste. Un
// diagnóstico sin su salvedad se vuelve una afirmación, y varias de
// éstas —el costo por minuto, el reparto, el arrastre— son supuestos de
// la clínica y no hechos medidos.
// ---------------------------------------------------------------------

export type ClaveDiagnostico =
  // Rentabilidad
  | "margen_por_linea"
  | "margen_por_medico"
  | "margen_por_item"
  | "costo_real_del_servicio"
  | "precio_contra_costo"
  | "erosion_de_margen"
  | "descuentos_dados"
  | "mezcla"
  | "punto_de_equilibrio"
  // No rentables
  | "cuadrantes"
  | "margen_negativo"
  | "sin_costo_cargado";

export interface Diagnostico {
  clave: ClaveDiagnostico;
  titulo: string;
  /** La respuesta en una o dos frases, para que el asesor la repita. */
  lectura: string;
  /** Las filas que la pantalla muestra. */
  datos: Array<Record<string, unknown>>;
  supuestos: string[];
  /** A qué pantalla lleva, para que el asesor pueda mandar a verla. */
  pantalla: string;
}

export const DIAGNOSTICOS: Array<{ clave: ClaveDiagnostico; titulo: string; grupo: "rentabilidad" | "no_rentables" }> = [
  { clave: "margen_por_linea", titulo: "Margen por línea de negocio", grupo: "rentabilidad" },
  { clave: "margen_por_medico", titulo: "Margen por médico", grupo: "rentabilidad" },
  { clave: "margen_por_item", titulo: "Margen por producto y servicio", grupo: "rentabilidad" },
  { clave: "costo_real_del_servicio", titulo: "Costo real de cada servicio", grupo: "rentabilidad" },
  { clave: "precio_contra_costo", titulo: "Precio frente al costo actualizado", grupo: "rentabilidad" },
  { clave: "erosion_de_margen", titulo: "Erosión de margen", grupo: "rentabilidad" },
  { clave: "descuentos_dados", titulo: "Descuentos dados", grupo: "rentabilidad" },
  { clave: "mezcla", titulo: "Variación de precio, volumen y mezcla", grupo: "rentabilidad" },
  { clave: "punto_de_equilibrio", titulo: "Punto de equilibrio", grupo: "rentabilidad" },
  { clave: "cuadrantes", titulo: "Cuadrantes de volumen y margen", grupo: "no_rentables" },
  { clave: "margen_negativo", titulo: "Ítems con margen negativo o bajo el mínimo", grupo: "no_rentables" },
  { clave: "sin_costo_cargado", titulo: "Ítems sin costo cargado", grupo: "no_rentables" },
];

// Los doce diagnosticos de rentabilidad se ven en la misma pantalla.
// Decia `/finanzas/rentabilidad`, que no es una ruta: ver `pantallas.ts`.
const PANTALLA_DE_RENTABILIDAD = PANTALLA.rentabilidad;

export async function diagnostico(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  clave: ClaveDiagnostico
): Promise<Diagnostico> {
  const titulo = DIAGNOSTICOS.find((d) => d.clave === clave)?.titulo ?? clave;
  const base = { clave, titulo, pantalla: PANTALLA_DE_RENTABILIDAD };

  if (clave === "margen_por_linea" || clave === "margen_por_medico") {
    const filas = await rentabilidadPor(db, tenantId, p, clave === "margen_por_linea" ? "linea" : "medico");
    const mejor = filas[0];
    const peor = filas[filas.length - 1];
    return {
      ...base,
      lectura:
        filas.length === 0
          ? "No hay ventas en el período."
          : `${mejor.nombre} deja el mayor margen (₡${Math.round(mejor.margen).toLocaleString("es-CR")}, ` +
            `${mejor.margenPct ?? 0} %) y ${peor.nombre} el menor (₡${Math.round(peor.margen).toLocaleString("es-CR")}).`,
      datos: filas as unknown as Array<Record<string, unknown>>,
      supuestos: [
        "Margen de contribución: ingresos menos costo directo (producto, insumos del servicio y comisión aprobada).",
        "No incluye el reparto de gastos generales, que vive en el estado de resultados.",
        ...(filas.some((f) => f.sinCosto > 0)
          ? ["Hay cargos sin costo cargado: el margen de esas filas está sobrevaluado."]
          : []),
      ],
    };
  }

  if (clave === "margen_por_item") {
    const { items, sinCosto, avisoDelTiempo } = await margenDeItems(db, tenantId, p);
    const top = items.filter((i) => !i.sinCosto).slice(0, 10);
    return {
      ...base,
      lectura:
        items.length === 0
          ? "No hay ventas en el período."
          : `${top[0]?.nombre ?? "—"} es el ítem que más margen deja. ` +
            (sinCosto > 0 ? `${sinCosto} ítem(s) no tienen costo cargado y se muestran aparte.` : ""),
      datos: items as unknown as Array<Record<string, unknown>>,
      supuestos: [avisoDelTiempo, "Un ítem sin costo cargado no se muestra con 100 % de margen."],
    };
  }

  if (clave === "costo_real_del_servicio") {
    const costos = await costoDeServicios(db, tenantId, p.hasta);
    const incompletos = costos.filter((c) => c.faltantes.length > 0).length;
    return {
      ...base,
      lectura:
        `El costo real de un servicio es su receta de insumos más el tiempo de personal y de sala. ` +
        `${incompletos} de ${costos.length} servicio(s) tienen el costo incompleto.`,
      datos: costos as unknown as Array<Record<string, unknown>>,
      supuestos: [
        "El costo por minuto de un rol y de una sala es un SUPUESTO que configura la clínica: nadie " +
          "factura un minuto de quirófano.",
        "El costo de sala que se aplica es el promedio de las salas con costo cargado, porque el " +
          "servicio no dice en qué sala se hace.",
      ],
    };
  }

  if (clave === "precio_contra_costo") {
    const costos = await costoDeServicios(db, tenantId, p.hasta);
    const minimo = await politicaNumero(db, tenantId, "margen.minimo");
    const filas = costos
      .filter((c) => c.precio > 0)
      .map((c) => ({
        servicio: c.servicio,
        linea: c.lineaNegocio,
        precio: c.precio,
        costo: c.total,
        margen: Math.round((c.precio - c.total) * 100) / 100,
        margenPct: Math.round(((c.precio - c.total) / c.precio) * 1000) / 10,
        bajoElMinimo: c.total > 0 && (c.precio - c.total) / c.precio < minimo / 100,
        faltantes: c.faltantes,
      }))
      .sort((a, b) => a.margenPct - b.margenPct);
    const bajos = filas.filter((f) => f.bajoElMinimo).length;
    return {
      ...base,
      lectura:
        bajos === 0
          ? `Ningún servicio con costo completo queda debajo del mínimo de ${minimo} %.`
          : `${bajos} servicio(s) quedan debajo del margen mínimo de ${minimo} % con el costo actualizado.`,
      datos: filas,
      supuestos: [
        `El mínimo sale de la política «margen.minimo» (${minimo} %).`,
        "Un servicio sin costo cargado no se cuenta como «debajo del mínimo»: se cuenta como sin costo.",
      ],
    };
  }

  if (clave === "erosion_de_margen") {
    const { alertas, margenMinimo } = await erosion(db, tenantId);
    return {
      ...base,
      lectura:
        alertas.length === 0
          ? "No hay alertas de erosión: ningún costo subió sin que el precio se moviera."
          : `${alertas.length} alerta(s): ${alertas
              .slice(0, 3)
              .map((a) => a.nombre)
              .join(", ")}${alertas.length > 3 ? "…" : ""}.`,
      datos: alertas as unknown as Array<Record<string, unknown>>,
      supuestos: [
        "Se compara la última compra con la anterior y se mira si el precio cambió después de esa compra.",
        `El margen mínimo de la política es ${margenMinimo} %.`,
        "Lo que alguien ya marcó como revisado no vuelve a avisar hasta que el costo cambie otra vez.",
      ],
    };
  }

  if (clave === "descuentos_dados") {
    const d = await impactoDeDescuentos(db, tenantId, p);
    return {
      ...base,
      lectura: d.lectura,
      datos: [
        ...d.porMotivo.map((m) => ({ agrupador: "motivo", ...m })),
        ...d.porPersona.map((m) => ({ agrupador: "persona", ...m })),
      ],
      supuestos: [
        "El descuento se compara contra el margen y no contra el ingreso: sale del margen.",
        "«Autorizados» cuenta los cargos cuyo descuento pasó por una autorización explícita.",
      ],
    };
  }

  if (clave === "mezcla") {
    const v = await variacion(db, tenantId, p);
    const mayor = v[0];
    return {
      ...base,
      lectura: mayor ? mayor.lectura : "No hay con qué comparar el período.",
      datos: v as unknown as Array<Record<string, unknown>>,
      supuestos: [
        "La descomposición está ordenada: volumen al margen unitario viejo, precio al volumen nuevo, " +
          "y la mezcla es el residuo. Otro orden da otros tres números que suman lo mismo.",
      ],
    };
  }

  if (clave === "punto_de_equilibrio") {
    const e = await puntoDeEquilibrio(db, tenantId, p);
    return {
      ...base,
      lectura:
        e.facturacionNecesaria === null
          ? "No se puede calcular: el período no tiene margen positivo."
          : `Hay que facturar ₡${Math.round(e.facturacionNecesaria).toLocaleString("es-CR")} para cubrir ` +
            `₡${Math.round(e.costosFijos).toLocaleString("es-CR")} de costos fijos con un margen del ${e.margenPct} %. ` +
            `Se facturó ₡${Math.round(e.facturacionReal).toLocaleString("es-CR")}.`,
      datos: e.porLinea as unknown as Array<Record<string, unknown>>,
      supuestos: e.supuestos,
    };
  }

  if (clave === "cuadrantes") {
    const { items } = await margenDeItems(db, tenantId, p);
    const m = matriz(items);
    const par = pareto(items);
    return {
      ...base,
      // LOS NOMBRES CLÁSICOS, Y SU ACCIÓN (pedido de Miguel del
      // 2026-11-30). La lectura decía «con volumen sin margen», que hay
      // que traducir cada vez que se lee; «caballo de batalla» ya
      // significa algo. Y cada cuadrante llega con qué hacer: un ítem
      // clasificado y sin decisión es una etiqueta.
      lectura:
        `${par.lectura} En la matriz: ${m.conteo.estrella} estrella(s), ` +
        `${m.conteo.volumen_sin_margen} caballo(s) de batalla, ${m.conteo.margen_sin_volumen} ` +
        `enigma(s) y ${m.conteo.a_revisar} perro(s).`,
      datos: m.items.map((i) => ({
        ...i,
        cuadranteNombre: cuadrante(i.cuadrante).nombre,
        cuadranteExplicacion: cuadrante(i.cuadrante).explicacion,
        accionSugerida: cuadrante(i.cuadrante).accion,
      })),
      supuestos: [
        `Los cortes son las medianas del catálogo: volumen ${m.cortes.volumen}, margen unitario ₡${m.cortes.margenUnitario}.`,
        `${m.sinClasificar} ítem(s) no se clasificaron porque no tienen costo cargado.`,
        // LOS NOMBRES SE EXPLICAN EN EL SUPUESTO: quien pregunta esto al
        // asesor puede no conocer la ingeniería de menú, y cuatro
        // nombres sin glosario son cuatro adivinanzas.
        ...m.cuadrantes.map((c) => `${c.nombre}: ${c.explicacion} ${c.accion}`),
      ],
    };
  }

  if (clave === "margen_negativo") {
    const { items } = await margenDeItems(db, tenantId, p);
    const minimo = await politicaNumero(db, tenantId, "margen.minimo");
    const filas = items
      .filter((i) => !i.sinCosto && (i.margen < 0 || (i.margenPct ?? 100) < minimo))
      .sort((a, b) => (a.margenPct ?? 0) - (b.margenPct ?? 0));
    return {
      ...base,
      lectura:
        filas.length === 0
          ? `Ningún ítem con costo cargado queda debajo del mínimo de ${minimo} %.`
          : `${filas.length} ítem(s) debajo del mínimo de ${minimo} %, ` +
            `${filas.filter((f) => f.margen < 0).length} de ellos con margen NEGATIVO: se venden a pérdida.`,
      datos: filas as unknown as Array<Record<string, unknown>>,
      supuestos: [
        `El mínimo sale de la política «margen.minimo» (${minimo} %).`,
        "Los ítems sin costo cargado no entran acá: están en su propio diagnóstico.",
      ],
    };
  }

  const sin = await itemsSinCosto(db, tenantId, p);
  return {
    ...base,
    lectura:
      sin.length === 0
        ? "Todos los ítems vendidos en el período tienen costo cargado."
        : `${sin.length} ítem(s) vendidos sin costo cargado, por ₡${Math.round(
            sin.reduce((s, i) => s + i.ingresos, 0)
          ).toLocaleString("es-CR")} de ingreso. Su margen aparece más alto de lo que es.`,
    datos: sin as unknown as Array<Record<string, unknown>>,
    supuestos: [
      "Un producto sin costo de compra se arregla en el producto; un servicio sin receta, en la receta del servicio.",
      "Mientras falte el costo, NO se muestra 100 % de margen: se muestra «sin costo».",
    ],
  };
}

/** Todos los diagnósticos de un grupo, para la pantalla y para el 16b. */
export async function diagnosticosDe(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  grupo: "rentabilidad" | "no_rentables"
): Promise<Diagnostico[]> {
  const claves = DIAGNOSTICOS.filter((d) => d.grupo === grupo).map((d) => d.clave);
  const salida: Diagnostico[] = [];
  for (const c of claves) salida.push(await diagnostico(db, tenantId, p, c));
  return salida;
}
