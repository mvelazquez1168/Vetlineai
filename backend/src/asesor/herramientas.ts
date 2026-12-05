import { PoolClient } from "pg";
import { resumenDelReto, retosVigentes } from "../appCliente/retos";
import { fechaHoyEnZona} from "../fecha";
import { Periodo, periodoAnterior } from "../metricas/diccionario";
import { politicaNumero } from "../clinica/politicas";
// 10b
import { ClaveDiagnostico, DIAGNOSTICOS, diagnostico } from "../finanzas/diagnosticos";
import { margenDeCampanas, rentabilidadPorCliente } from "../finanzas/rentabilidad";
import { estadoDeResultados, mismoPeriodoAnioAnterior } from "../finanzas/resultados";
import { proyeccionDeFlujo } from "../finanzas/flujoCaja";
import { seguimiento } from "../finanzas/presupuesto";
import { resumenIva } from "../finanzas/iva";
import { Palanca, construirBase, simular, tornado, volumenNecesario } from "../finanzas/simulador";
// 13b
import {
  capacidadPorFranja,
  compraEstacional,
  calendarioDePicos,
  tendenciaPorLinea,
  ventasContraEstacionalidad,
  diagnosticoDeVentas,
} from "../estacionalidad/diagnosticos";
import { calcularPronostico } from "../estacionalidad/pronostico";
// 13
import {
  controlesNoAgendados,
  descomposicion,
  oportunidadesDePenetracion,
  preventivosVencidos,
} from "../metricas/diagnosticoLinea";
// 12
import { clientesNuevos, porLineaDeNegocio, retencion, cargosFugados, porCobrar } from "../metricas/diccionario";
// 14
import { clientesEnRiesgo } from "../crm/indicadores";
import { listarOportunidades } from "../crm/oportunidades";
// 15a
import { reporteNps } from "../fidelizacion/encuestas";
import { bandejaDeVoz } from "../fidelizacion/voz";
import { tablero } from "../fidelizacion/tablero";
// 06
import {
  abc,
  mermas,
  quiebres,
  rotacion,
  stockMuerto,
  sugerenciasDeCompra,
} from "../inventario/diagnosticos";
import { alertasDeInventario } from "../inventario/consultas";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE HERRAMIENTAS DEL ASESOR — prompt 16b, §«Principios».
//
// «**Herramientas, no SQL libre.**» El asesor no escribe consultas: pide
// una de estas, con parámetros tipados. Cada una es una función que YA
// EXISTE y que YA TIENE SU PANTALLA, de modo que:
//
//   1. el número del asesor y el de la pantalla son el mismo número —no
//      hay dos cálculos, y por lo tanto no hay dos verdades—;
//   2. el diagnóstico sirve **sin IA**: la pantalla está ahí;
//   3. cada respuesta puede decir «ver de dónde sale» y llevar a esa
//      pantalla.
//
// ---------------------------------------------------------------------
// EL PERMISO ES DE LA HERRAMIENTA, Y SE CHEQUEA EN CÓDIGO
// ---------------------------------------------------------------------
//
// El agente «actúa como el usuario»: con sus permisos y su tenant. Eso
// NO se le pide al modelo —una regla que depende de que el modelo se
// acuerde es una regla que un día no se cumple—: `ejecutarHerramienta`
// corta antes de llamar a la función si el permiso falta, y
// `herramientasPara` filtra el catálogo que se le ofrece.
//
// A una recepcionista no se le muestran márgenes porque la herramienta
// del margen pide `finanzas.rentabilidad.ver`, no porque el modelo sea
// prudente.
//
// ---------------------------------------------------------------------
// LO QUE NINGUNA HERRAMIENTA HACE
// ---------------------------------------------------------------------
//
// Ninguna escribe nada. Las acciones viven aparte (`acciones.ts`), pasan
// por las puertas únicas de cada módulo y respetan la autonomía del §5.
// Un catálogo donde leer y escribir se mezclan es un catálogo donde un
// día algo escribe sin que nadie lo decida.
// ---------------------------------------------------------------------

/**
 * DÓNDE ESTÁ PARADA LA PERSONA — §1 del 16b.
 *
 * Lo manda el panel en cada pregunta: la ruta, la pestaña, la sección, el
 * período que la pantalla tiene puesto y la entidad seleccionada.
 *
 * ANTES EXISTÍA LA MITAD: `ContextoAsesor.entidad` se leía de
 * `req.query` y `POST /asesor/preguntar` manda un CUERPO, así que nunca
 * llegaba. `parametrosDeHerramienta` tenía listas las tres ramas
 * —`productoId`, `servicioId`, `propietarioId`— y no se activaba
 * ninguna, y las columnas `entidad`/`entidad_id` de la conversación se
 * escribían siempre nulas. Esto es esa mitad que faltaba.
 */
export interface ContextoPantalla {
  ruta?: string | null;
  /**
   * El nombre de la pestaña TAL COMO LO VE LA PERSONA: «Tendencia».
   *
   * Va separado de `pestanaClave` —el valor del `?tab=`— porque son dos
   * cosas distintas: una se le muestra a una persona y la otra se
   * compara con el catálogo. Mezclarlas fue el defecto del 2026-12-01:
   * el aviso del panel mostraba `/reportes/ventas-estacionalidad`, que
   * no es ni una cosa ni la otra.
   */
  pestana?: string | null;
  /** La clave del `?tab=`: `tendencia`. Es la que se compara. */
  pestanaClave?: string | null;
  seccion?: string | null;
  /** El período que la pantalla tiene puesto, si lo tiene. */
  desde?: string | null;
  hasta?: string | null;
  entidad?: { tipo: string; id: string } | null;
}

export interface ContextoAsesor {
  tenantId: string;
  personaId: string;
  permisos: Set<string>;
  zonaHoraria?: string | null;
  /** La entidad de la que se está hablando, si la pantalla la dio. */
  entidad?: { tipo: string; id: string } | null;
  /** Dónde está parada la persona (§1). */
  pantalla?: ContextoPantalla | null;
}

export interface ParametrosHerramienta {
  periodo?: Periodo;
  /** La zona de la clínica, para resolver «hoy» cuando no hay período. */
  zonaHoraria?: string | null;
  linea?: string | null;
  productoId?: string | null;
  servicioId?: string | null;
  propietarioId?: string | null;
  medicoId?: string | null;
  dias?: number | null;
  palancas?: Palanca[];
  costoFijoNuevo?: number | null;
  claveItem?: string | null;
  anio?: number | null;
}

export interface ResultadoHerramienta {
  herramienta: string;
  titulo: string;
  /** La respuesta en una o dos frases. La escribe el código, no el modelo. */
  lectura: string;
  /** Las filas que la pantalla muestra. */
  datos: unknown;
  /** Lo que hay que decir junto a la cifra para que no se malinterprete. */
  supuestos: string[];
  /** A qué pantalla lleva «ver de dónde sale». */
  pantalla: string | null;
}

import {
  ingresoReconocido as ingresoDePaquetes,
  pasivo as pasivoDePaquetes,
  rentabilidadPorPlantilla as rentabilidadDePaquetes,
} from "../finanzas/paquetesPrepagados";
import { PANTALLA } from "../pantallas";
import { listaDeClientesPerdidos, saludDelNegocio } from "../metricas/saludNegocio";
import { potencialDeCrecimiento } from "../metricas/potencial";

export interface Herramienta {
  codigo: string;
  titulo: string;
  /** Qué contesta, en una línea: es lo que el modelo lee para elegir. */
  paraQue: string;
  modulo: string;
  permiso: string;
  ejecutar: (
    db: PoolClient,
    ctx: ContextoAsesor,
    p: ParametrosHerramienta
  ) => Promise<ResultadoHerramienta>;
}

/** El período por omisión: el mes en curso. */
function periodoDe(p: ParametrosHerramienta): Periodo {
  if (p.periodo) return p.periodo;
  // EL MES EN CURSO EN LA CLÍNICA (D-010): con el día del servidor,
  // el 30 de noviembre a las 19:00 de Costa Rica el «mes en curso»
  // pasaba a ser diciembre.
  const hoy = fechaHoyEnZona(p.zonaHoraria);
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

function envolver(
  codigo: string,
  titulo: string,
  lectura: string,
  datos: unknown,
  supuestos: string[],
  pantalla: string | null
): ResultadoHerramienta {
  return { herramienta: codigo, titulo, lectura, datos, supuestos, pantalla };
}

const colones = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

// =====================================================================
// LAS HERRAMIENTAS
// =====================================================================

/**
 * Los doce diagnósticos del 10b entran de una vez: comparten firma y
 * forma de respuesta. Escribirlos uno por uno sería copiar doce veces la
 * misma envoltura y dejar que se separen con el tiempo.
 */
const DEL_10B: Herramienta[] = DIAGNOSTICOS.map((d) => ({
  codigo: d.clave,
  titulo: d.titulo,
  paraQue:
    d.grupo === "rentabilidad"
      ? `Rentabilidad: ${d.titulo.toLowerCase()}`
      : `Lo que no es rentable: ${d.titulo.toLowerCase()}`,
  modulo: "10b",
  permiso: "finanzas.rentabilidad.ver",
  ejecutar: async (db, ctx, p) => {
    const r = await diagnostico(db, ctx.tenantId, periodoDe(p), d.clave as ClaveDiagnostico);
    return envolver(r.clave, r.titulo, r.lectura, r.datos, r.supuestos, r.pantalla);
  },
}));

const OTRAS: Herramienta[] = [
  // --- 12: lo que pasó ------------------------------------------------
  {
    codigo: "ventas_del_mes",
    titulo: "Ventas del período, contra el anterior y contra el año pasado",
    paraQue: "Cuánto se vendió y cómo va contra el período anterior y contra el mismo del año pasado",
    modulo: "12",
    permiso: "reportes.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const ahora = await porLineaDeNegocio(db, ctx.tenantId, per);
      const antes = await porLineaDeNegocio(db, ctx.tenantId, periodoAnterior(per));
      const anioPasado = await porLineaDeNegocio(db, ctx.tenantId, mismoPeriodoAnioAnterior(per));
      const suma = (xs: typeof ahora) => xs.reduce((s, x) => s + x.ingresos, 0);
      const a = suma(ahora);
      const b = suma(antes);
      const c = suma(anioPasado);
      const variacion = (x: number, y: number) =>
        y === 0 ? null : Math.round(((x - y) / y) * 1000) / 10;
      return envolver(
        "ventas_del_mes",
        "Ventas del período",
        `Se vendió ${colones(a)}. Contra el período anterior: ` +
          `${variacion(a, b) === null ? "no hay con qué comparar" : `${variacion(a, b)} %`}. ` +
          `Contra el mismo período del año pasado: ` +
          `${variacion(a, c) === null ? "no hay datos de ese período" : `${variacion(a, c)} %`}.`,
        {
          total: a,
          anterior: b,
          anioAnterior: c,
          variacionAnterior: variacion(a, b),
          variacionAnioAnterior: variacion(a, c),
          porLinea: ahora,
        },
        [
          "Los ingresos salen de los cargos por su fecha, que es la definición del diccionario del 12.",
          "Un período sin datos devuelve «no hay con qué comparar», no un 0 %.",
        ],
        PANTALLA.reportes
      );
    },
  },
  {
    codigo: "clientes_nuevos_y_retencion",
    titulo: "Clientes nuevos y retención",
    paraQue: "Cuántos clientes nuevos llegaron y cuántos de los anteriores volvieron",
    modulo: "12",
    permiso: "reportes.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const nuevos = await clientesNuevos(db, ctx.tenantId, per);
      const ret = await retencion(db, ctx.tenantId, per);
      // `retencion` devuelve su propia forma con la base del cálculo:
      // sin la cantidad de clientes del período anterior, un 100 % sobre
      // dos clientes se lee igual que uno sobre doscientos.
      const pct = ret.porcentaje === null ? null : Math.round(ret.porcentaje * 100);
      return envolver(
        "clientes_nuevos_y_retencion",
        "Clientes nuevos y retención",
        `Llegaron ${nuevos} cliente(s) nuevo(s). ` +
          (pct === null
            ? "No hubo clientes en el período anterior, así que no hay retención que medir."
            : `Volvió el ${pct} % de los ${ret.base} que habían venido en el período anterior.`),
        { nuevos, retención: ret, retencionPct: pct },
        [
          "«Nuevo» es su primera visita en la clínica, no su primera visita del período.",
          "La retención excluye a los nuevos: no se puede retener a quien todavía no estaba.",
        ],
        PANTALLA.reportes
      );
    },
  },
  {
    codigo: "cargos_fugados",
    titulo: "Cargos sin cobrar",
    paraQue: "Qué se hizo y no se cobró: plata que se escapó",
    modulo: "12",
    permiso: "reportes.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await cargosFugados(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "cargos_fugados",
        "Cargos sin cobrar",
        r.total === 0
          ? "No quedaron cargos sin cobrar en el período."
          : `Quedaron ${colones(r.total)} en cargos hechos y no cobrados.`,
        r,
        ["Son cargos de cuentas que se cerraron sin cobrarse o que siguen abiertas."],
        PANTALLA.cargosFugados
      );
    },
  },
  {
    codigo: "por_cobrar",
    titulo: "Lo que le deben a la clínica",
    paraQue: "Cuánto deben los clientes y desde cuándo",
    modulo: "10a",
    permiso: "finanzas.ver",
    ejecutar: async (db, ctx) => {
      const r = await porCobrar(db, ctx.tenantId);
      return envolver(
        "por_cobrar",
        "Cuentas por cobrar",
        r.total === 0
          ? "Nadie le debe a la clínica."
          : `${colones(r.total)} por cobrar, repartidos en ${r.documentos} cliente(s).`,
        r,
        ["Es un saldo de hoy, no del período: una deuda no se imputa a un mes."],
        PANTALLA.finanzasPorCobrar
      );
    },
  },

  // --- 13b: la estacionalidad -----------------------------------------
  {
    codigo: "ventas_contra_estacionalidad",
    titulo: "Las ventas contra su propia estacionalidad",
    paraQue: "Si un mes malo es malo de verdad o es normal para la época",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx, p) => {
      const r = await ventasContraEstacionalidad(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "ventas_contra_estacionalidad",
        "Ventas contra la estacionalidad",
        r.lectura,
        r,
        [
          "El índice estacional sale de la historia de ESTA clínica, no de un promedio de la industria.",
          "Con menos de 24 meses de historia no hay índice y la respuesta lo dice.",
        ],
        PANTALLA.ventasEstacionalidad
      );
    },
  },
  {
    codigo: "pronostico_de_ventas",
    titulo: "Cuánto se va a vender",
    paraQue: "La proyección de los próximos meses con su rango",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const minMeses = await politicaNumero(db, ctx.tenantId, "estacionalidad.min_meses");
      const pr = await calcularPronostico(db, ctx.tenantId, "total", "", per, {
        paso: "mes",
        pasos: 3,
        minMeses,
      });
      const primero = pr.puntos[0];
      return envolver(
        "pronostico_de_ventas",
        "Pronóstico de ventas",
        pr.datosInsuficientes
          ? `No se puede pronosticar: ${pr.datosInsuficientes}`
          : `Para ${primero?.periodo}: ${colones(primero?.p50 ?? 0)}, con un rango de ` +
            `${colones(primero?.p10 ?? 0)} a ${colones(primero?.p90 ?? 0)}.`,
        pr,
        [
          "Ningún pronóstico viaja sin su rango: el número del medio solo, sin la banda, se lee como una promesa.",
          `Método elegido por backtesting: ${pr.metodo}.`,
        ],
        PANTALLA.ventasProyeccion
      );
    },
  },
  {
    codigo: "tendencia_por_linea",
    titulo: "Qué líneas crecen de verdad",
    paraQue: "Distinguir crecimiento real de un buen mes aislado",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx) => {
      const r = await tendenciaPorLinea(db, ctx.tenantId);
      // «Crece de verdad» = la pendiente es positiva Y significativa. Sin
      // el segundo requisito, cualquier ruido es una tendencia.
      const crecen = r.filter((x) => x.significativa && (x.pendienteRelativa ?? 0) > 0);
      return envolver(
        "tendencia_por_linea",
        "Tendencia por línea",
        crecen.length === 0
          ? "Ninguna línea tiene una tendencia de crecimiento sostenida con los datos que hay."
          : `Crecen de verdad: ${crecen.map((x) => x.linea).join(", ")}.`,
        r,
        [
          "La tendencia se mide sobre la serie DESESTACIONALIZADA: sin eso, todas las líneas «crecen» en diciembre.",
        ],
        PANTALLA.ventasTendencia
      );
    },
  },
  {
    codigo: "capacidad_por_franja",
    titulo: "Días y horas de más y de menos demanda",
    paraQue: "Qué franjas están llenas y cuáles vacías, para mover la oferta",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx, p) => {
      const r = await capacidadPorFranja(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "capacidad_por_franja",
        "Capacidad por franja",
        r.lectura,
        r.franjas,
        r.horarioConfigurado
          ? ["La capacidad sale del horario de la clínica y sus salas activas."]
          : [
              "La clínica no tiene horario configurado: la ocupación se calcula sobre las horas con citas, no sobre la capacidad real.",
            ],
        PANTALLA.ventasDiaHora
      );
    },
  },
  {
    codigo: "compra_estacional",
    titulo: "Qué comprar para la temporada",
    paraQue: "Qué productos suben en qué época y cuánto",
    modulo: "13b",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      // El mes objetivo es "YYYY-MM": por omisión, el mes QUE VIENE,
      // que es el que se compra.
      const hoy = new Date();
      const siguiente = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1));
      // LA FECHA COMPLETA, NO «YYYY-MM»: `compraEstacional` la usa como
      // date en su consulta, y con el mes solo Postgres rechaza el
      // parámetro. Lo encontró el verificador corriendo las 29.
      const mes = p.periodo ? `${p.periodo.desde.slice(0, 7)}-01` : siguiente.toISOString().slice(0, 10);
      const r = await compraEstacional(db, ctx.tenantId, mes);
      return envolver(
        "compra_estacional",
        "Compra estacional",
        r.length === 0
          ? "No hay productos con un patrón estacional medido y suficiente historia."
          : `Para ${mes.slice(0, 7)}: ${r
              .slice(0, 5)
              .map(
                (x) =>
                  `${x.producto} (${x.indiceDelMes > 1 ? "+" : ""}${Math.round((x.indiceDelMes - 1) * 100)} %, ` +
                  `faltan ${x.faltante} ${x.unidad})`
              )
              .join(", ")}.`,
        r,
        [
          "Solo entran los productos con suficiente historia y suficiente monto: un patrón sobre tres ventas no es un patrón.",
        ],
        PANTALLA.ventasEstacional
      );
    },
  },
  {
    codigo: "calendario_de_picos",
    titulo: "Calendario de picos y valles",
    paraQue: "Qué semanas del año son las fuertes y las flojas",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx) => {
      const r = await calendarioDePicos(db, ctx.tenantId);
      return envolver(
        "calendario_de_picos",
        "Calendario de picos",
        r.length === 0
          ? "Todavía no hay suficiente historia para marcar picos y valles."
          : `${r.filter((x) => x.clase === "pico").length} pico(s) y ` +
            `${r.filter((x) => x.clase === "valle").length} valle(s) identificados en el año.`,
        r,
        ["Los picos se miden contra el promedio de la propia clínica."],
        PANTALLA.ventasCalendario
      );
    },
  },
  {
    codigo: "diagnostico_de_ventas",
    titulo: "Qué explica el mes",
    paraQue: "La brecha del mes con sus causas: huecos de agenda, preventivos, presupuestos sin convertir",
    modulo: "13b",
    permiso: "ventas.analisis_ver",
    ejecutar: async (db, ctx, p) => {
      const r = await diagnosticoDeVentas(db, ctx.tenantId, periodoDe(p));
      // El diagnóstico del 13b es un paquete de seis piezas, cada una con
      // su propia lectura. La de arriba es la de la estacionalidad, que es
      // la que contesta «¿es normal para la época?».
      return envolver(
        "diagnostico_de_ventas",
        "Diagnóstico de ventas",
        r.contraEstacionalidad.lectura,
        r,
        [
          r.proyeccion.lectura,
          r.capacidad.lectura,
          `Calculado el ${r.calculadoEn.slice(0, 10)}.`,
        ],
        PANTALLA.ventasEstacionalidad
      );
    },
  },

  // --- 13: la línea de negocio ----------------------------------------
  {
    codigo: "descomposicion_de_linea",
    titulo: "Clientes × frecuencia × ticket",
    paraQue: "Qué palanca falla cuando una línea baja: clientes, frecuencia o ticket",
    modulo: "13",
    permiso: "analisis.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const linea = p.linea ?? "consulta";
      const r = await descomposicion(db, ctx.tenantId, linea, per, periodoAnterior(per));
      return envolver(
        "descomposicion_de_linea",
        `Descomposición de ${linea}`,
        r.lectura,
        r,
        [
          "Ingresos = clientes × frecuencia × ticket. La descomposición dice cuál de los tres cambió.",
        ],
        PANTALLA.reportesAnalisis
      );
    },
  },
  {
    codigo: "penetracion",
    titulo: "Clientes de una línea que no usan otra",
    paraQue: "A quién ofrecerle la línea que todavía no usa",
    modulo: "13",
    permiso: "crm.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const linea = p.linea ?? "grooming";
      const r = await oportunidadesDePenetracion(db, ctx.tenantId, linea, per);
      return envolver(
        "penetracion",
        `Penetración desde ${linea}`,
        r.length === 0
          ? `No hay clientes de ${linea} sin usar otras líneas, o no hay suficientes datos.`
          : `${r.length} cliente(s) de ${linea} nunca usaron otra línea.`,
        r,
        [
          "Es una oportunidad medida sobre el propio historial, no una lista comprada.",
          "Cualquier contacto pasa por el consentimiento del cliente.",
        ],
        PANTALLA.crm
      );
    },
  },
  {
    codigo: "preventivos_vencidos",
    titulo: "Preventivos vencidos",
    paraQue: "Qué vacunas y desparasitaciones están vencidas y de quién",
    modulo: "13",
    permiso: "expediente.ver",
    ejecutar: async (db, ctx) => {
      const r = await preventivosVencidos(db, ctx.tenantId);
      return envolver(
        "preventivos_vencidos",
        "Preventivos vencidos",
        r.length === 0 ? "No hay preventivos vencidos." : `${r.length} preventivo(s) vencidos.`,
        r,
        ["Solo cuenta a pacientes activos: los dados de baja no entran."],
        PANTALLA.agenda
      );
    },
  },
  {
    codigo: "controles_no_agendados",
    titulo: "Controles recomendados sin agendar",
    paraQue: "Qué controles se indicaron en la consulta y nadie agendó",
    modulo: "13",
    permiso: "expediente.ver",
    ejecutar: async (db, ctx) => {
      const r = await controlesNoAgendados(db, ctx.tenantId);
      return envolver(
        "controles_no_agendados",
        "Controles sin agendar",
        r.length === 0
          ? "Todos los controles recomendados tienen cita."
          : `${r.length} control(es) recomendados no tienen cita.`,
        r,
        ["Sale de lo que el médico indicó al cerrar la atención."],
        PANTALLA.agenda
      );
    },
  },

  // --- 14 y 15a: los clientes -----------------------------------------
  {
    codigo: "clientes_en_riesgo",
    titulo: "Clientes que no vuelven",
    paraQue: "Quiénes dejaron de venir, desde cuándo y cuál era su ritmo",
    modulo: "14",
    permiso: "crm.ver",
    ejecutar: async (db, ctx) => {
      const r = await clientesEnRiesgo(db, ctx.tenantId, 50);
      return envolver(
        "clientes_en_riesgo",
        "Clientes en riesgo",
        r.length === 0
          ? "Ningún cliente está fuera de su ritmo habitual."
          : `${r.length} cliente(s) llevan más tiempo sin venir que su propio intervalo habitual.`,
        r,
        [
          "El riesgo se mide contra el intervalo habitual DE CADA CLIENTE: quien viene cada seis meses no está en riesgo a los tres.",
        ],
        PANTALLA.crm
      );
    },
  },
  {
    codigo: "oportunidades",
    titulo: "Oportunidades abiertas",
    paraQue: "Las oportunidades que el CRM detectó y su valor estimado",
    modulo: "14",
    permiso: "crm.ver",
    ejecutar: async (db, ctx) => {
      const r = await listarOportunidades(db, ctx.tenantId, { soloPrincipales: true, limite: 50 });
      const valor = r.reduce((s, o) => s + (o.valorEstimado ?? 0), 0);
      return envolver(
        "oportunidades",
        "Oportunidades abiertas",
        r.length === 0
          ? "No hay oportunidades abiertas."
          : `${r.length} oportunidad(es) abiertas, por ${colones(valor)} de valor estimado.`,
        r,
        [
          "El valor estimado usa el precio vigente del servicio o producto, no una promesa de venta.",
          "Una oportunidad por cliente: la de mayor valor, para no contactarlo cinco veces.",
        ],
        PANTALLA.crm
      );
    },
  },
  {
    codigo: "nps",
    titulo: "NPS y satisfacción",
    paraQue: "Qué tan recomendable es la clínica según sus clientes",
    modulo: "15a",
    permiso: "fidelizacion.ver_tablero",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const r = await reporteNps(db, ctx.tenantId, per);
      return envolver(
        "nps",
        "NPS",
        r.nps === null
          ? "Todavía no hay respuestas de la encuesta en el período: sin respuestas no hay NPS."
          : `NPS ${r.nps} sobre ${r.respuestas} respuesta(s): ${r.promotores} promotor(es), ` +
            `${r.neutrales} neutral(es) y ${r.detractores} detractor(es).`,
        r,
        [
          "El NPS es el porcentaje de promotores menos el de detractores, no el promedio de los puntajes.",
          "Con pocas respuestas el número se mueve mucho: la cantidad va al lado del número.",
        ],
        PANTALLA.fidelizacion
      );
    },
  },
  {
    codigo: "voz_del_cliente",
    titulo: "De qué se quejan los clientes",
    paraQue: "Los comentarios por tema, con los críticos y los vencidos",
    modulo: "15a",
    permiso: "voz_cliente.ver",
    ejecutar: async (db, ctx) => {
      // UN MÉDICO NO VE LOS COMENTARIOS SOBRE SÍ MISMO, y el filtro se
      // aplica acá igual que en la pantalla: quien puede configurar la
      // fidelización los ve todos, el resto no se ve a sí mismo.
      const r = await bandejaDeVoz(db, ctx.tenantId, {
        ocultarSobreMedico: ctx.permisos.has("fidelizacion.configurar") ? null : ctx.personaId,
        limite: 50,
      });
      const criticos = r.filter((c) => c.iaCritico).length;
      const vencidos = r.filter((c) => c.vencido).length;
      return envolver(
        "voz_del_cliente",
        "Voz del cliente",
        r.length === 0
          ? "No hay comentarios abiertos."
          : `${r.length} comentario(s) abiertos, ${criticos} crítico(s) y ${vencidos} fuera de plazo.`,
        r,
        [
          "Un médico no ve los comentarios sobre sí mismo: los revisa otra persona.",
          "El tema que propuso la IA está marcado como propuesta hasta que alguien lo confirma.",
        ],
        PANTALLA.fidelizacionVoz
      );
    },
  },
  {
    codigo: "tablero_fidelizacion",
    titulo: "Tablero de retención",
    paraQue: "Cómo van los programas de retención y qué ingreso trajeron",
    modulo: "15a",
    permiso: "fidelizacion.ver_tablero",
    ejecutar: async (db, ctx, p) => {
      const r = await tablero(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "tablero_fidelizacion",
        "Tablero de retención",
        `${r.metricas.length} métrica(s) de retención en el período.`,
        r,
        r.metricas.filter((m) => m.salvedad).map((m) => `${m.nombre}: ${m.salvedad}`),
        PANTALLA.fidelizacionTablero
      );
    },
  },
  {
    codigo: "margen_de_campanas",
    titulo: "Qué generó cada campaña",
    paraQue: "La venta atribuida de una campaña contra lo que costó",
    modulo: "10b",
    permiso: "crm.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await margenDeCampanas(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "margen_de_campanas",
        "Margen de las campañas",
        r.length === 0
          ? "No se enviaron campañas en el período."
          : `${r.length} campaña(s): ${r
              .slice(0, 3)
              .map((c) => `${c.nombre} ${colones(c.resultado)}`)
              .join(", ")}.`,
        r,
        r[0] ? [r[0].salvedad] : [],
        PANTALLA.rentabilidad
      );
    },
  },
  {
    codigo: "rentabilidad_por_cliente",
    titulo: "Mejores clientes por margen",
    paraQue: "Quiénes dejan más margen, no solo quiénes gastan más",
    modulo: "10b",
    permiso: "finanzas.rentabilidad.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await rentabilidadPorCliente(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "rentabilidad_por_cliente",
        "Rentabilidad por cliente",
        r.length === 0
          ? "Ningún cliente con ventas en el período."
          : `El que más margen deja es ${r[0].nombre}, con ${colones(r[0].margen)} en el período y ` +
            `${colones(r[0].margenAcumulado)} en toda su historia.`,
        r,
        ["El margen acumulado es de toda la historia del cliente, no del período."],
        PANTALLA.rentabilidad
      );
    },
  },

  // --- 06: el inventario ----------------------------------------------
  {
    codigo: "abc_de_inventario",
    titulo: "ABC por valor y por margen",
    paraQue: "Qué pocos productos explican la plata, y cuáles tienen capital dormido",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await abc(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "abc_de_inventario",
        "ABC de inventario",
        r.lectura,
        r.filas,
        [
          "Dos clasificaciones: por margen y por valor en stock. Un producto A de valor y C de margen es el peor caso.",
          "Los cortes son los clásicos: A hasta el 80 % acumulado, B hasta el 95 %.",
        ],
        PANTALLA.inventario
      );
    },
  },
  {
    codigo: "rotacion",
    titulo: "Rotación y días de cobertura",
    paraQue: "Cuánto dura lo que hay en bodega al ritmo de venta",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await rotacion(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "rotacion",
        "Rotación y cobertura",
        r.lectura,
        r.filas,
        [
          "El denominador es el stock de HOY: el sistema no guarda el valor del inventario día por día, así que el promedio del período no es reconstruible.",
          "La rotación está anualizada para que sea comparable entre períodos.",
        ],
        PANTALLA.inventario
      );
    },
  },
  {
    codigo: "stock_muerto",
    titulo: "Productos parados y capital inmovilizado",
    paraQue: "Qué está dormido en la bodega y cuánta plata es",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const dias = p.dias ?? (await politicaNumero(db, ctx.tenantId, "asesor.stock_muerto_dias"));
      const r = await stockMuerto(db, ctx.tenantId, dias);
      return envolver(
        "stock_muerto",
        "Stock muerto",
        r.lectura,
        r.filas,
        [
          `«Parado» es sin ninguna salida en ${dias} días. Un producto que nunca salió cuenta, y es el peor caso.`,
          "El capital inmovilizado está valorado al costo de sus lotes, no al precio de venta.",
        ],
        PANTALLA.inventario
      );
    },
  },
  {
    codigo: "quiebres",
    titulo: "Quiebres y ventas perdidas",
    paraQue: "Qué productos estuvieron sin stock y cuánto se habría vendido",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await quiebres(db, ctx.tenantId, periodoDe(p));
      return envolver("quiebres", "Quiebres de stock", r.lectura, r.filas, [r.metodo], PANTALLA.inventario);
    },
  },
  {
    codigo: "sugerencias_de_compra",
    titulo: "Qué pedir y cuánto",
    paraQue: "Los mínimos y máximos sugeridos, y qué hay que pedir hoy",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await sugerenciasDeCompra(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "sugerencias_de_compra",
        "Sugerencias de compra",
        r.lectura,
        r.filas.filter((f) => f.pedirAhora > 0),
        [
          `Mínimo = consumo diario × (plazo de entrega + ${r.diasSeguridad} días de seguridad).`,
          "El plazo de entrega se MIDE en las órdenes de compra de cada proveedor. Donde no hay órdenes recibidas, la fila lo dice.",
        ],
        PANTALLA.inventario
      );
    },
  },
  {
    codigo: "vencimientos",
    titulo: "Qué se vence",
    paraQue: "Los lotes que se vencen y los envases abiertos pasados de fecha",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const a = await alertasDeInventario(db);
      const dias = p.dias ?? 60;
      const lista = dias <= 30 ? a.porVencer30 : dias <= 60 ? a.porVencer60 : a.porVencer90;
      return envolver(
        "vencimientos",
        "Vencimientos",
        lista.length === 0
          ? `No hay lotes que se venzan en los próximos ${dias} días.`
          : `${lista.length} lote(s) se vencen en los próximos ${dias} días.` +
            (a.envasesAbiertosVencidos.length > 0
              ? ` Y hay ${a.envasesAbiertosVencidos.length} envase(s) abiertos pasados de su fecha de apertura.`
              : ""),
        { porVencer: lista, envasesAbiertos: a.envasesAbiertosVencidos, vencidos: a.lotesVencidosConExistencia },
        [
          "El vencimiento efectivo es el menor entre el del lote y el de su apertura: un frasco abierto vence antes.",
        ],
        PANTALLA.inventario
      );
    },
  },
  {
    codigo: "mermas",
    titulo: "Lo que se perdió",
    paraQue: "Mermas, vencimientos y ajustes negativos del período",
    modulo: "06",
    permiso: "inventario.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await mermas(db, ctx.tenantId, periodoDe(p));
      return envolver("mermas", "Mermas", r.lectura, r.filas, [], PANTALLA.inventario);
    },
  },

  // --- 10b: finanzas más allá de la rentabilidad -----------------------
  {
    codigo: "estado_de_resultados",
    titulo: "Estado de resultados por línea",
    paraQue: "Cuánto ganó la clínica y cada línea en el período",
    modulo: "10b",
    permiso: "finanzas.resultados.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await estadoDeResultados(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "estado_de_resultados",
        "Estado de resultados",
        `Ingresos ${colones(r.totales.ingresos)}, margen ${colones(r.totales.margen)} y resultado ` +
          `operativo ${colones(r.totales.resultadoOperativo)}.`,
        r,
        r.salvedades,
        PANTALLA.resultados
      );
    },
  },
  {
    codigo: "flujo_de_caja",
    titulo: "Flujo de caja proyectado",
    paraQue: "Qué semana no alcanza la plata",
    modulo: "10b",
    permiso: "finanzas.resultados.ver",
    ejecutar: async (db, ctx) => {
      const r = await proyeccionDeFlujo(db, ctx.tenantId, {});
      return envolver("flujo_de_caja", "Flujo de caja", r.lectura, r.semanas, r.supuestos, PANTALLA.flujo);
    },
  },
  {
    codigo: "presupuesto",
    titulo: "Presupuesto contra real",
    paraQue: "Cómo va la clínica contra la meta del año",
    modulo: "10b",
    permiso: "finanzas.resultados.ver",
    ejecutar: async (db, ctx, p) => {
      const anio = p.anio ?? Number(new Date().toISOString().slice(0, 4));
      const r = await seguimiento(db, ctx.tenantId, anio);
      const rojos = r.resumenPorMes.filter((m) => m.semaforo === "rojo").length;
      return envolver(
        "presupuesto",
        "Presupuesto contra real",
        r.presupuestoId === null
          ? `No hay presupuesto vigente para ${anio}.`
          : `${rojos} mes(es) en rojo contra el presupuesto «${r.presupuestoNombre}».`,
        r,
        r.salvedades,
        PANTALLA.presupuesto
      );
    },
  },
  {
    codigo: "iva_del_periodo",
    titulo: "IVA del período",
    paraQue: "El IVA de ventas, el acreditable y la diferencia estimada",
    modulo: "10b",
    permiso: "finanzas.resultados.ver",
    ejecutar: async (db, ctx, p) => {
      const r = await resumenIva(db, ctx.tenantId, periodoDe(p));
      return envolver(
        "iva_del_periodo",
        "IVA del período",
        `IVA de ventas ${colones(r.ventas.impuestoNeto)}, acreditable ${colones(r.compras.acreditable)}, ` +
          `diferencia estimada ${colones(r.diferenciaEstimada)}.`,
        r,
        r.advertencias,
        PANTALLA.iva
      );
    },
  },

  // --- 10b: el simulador ----------------------------------------------
  {
    codigo: "simulador",
    titulo: "Simulador de escenarios",
    paraQue: "Qué pasaría con el resultado si cambia un precio, un costo o un volumen",
    modulo: "10b",
    permiso: "finanzas.simulador.usar",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const modelo = await construirBase(db, ctx.tenantId, { periodo: per });
      const palancas = p.palancas ?? [];
      const e = simular(modelo, palancas);
      const t = tornado(modelo);
      return envolver(
        "simulador",
        "Escenario simulado",
        palancas.length === 0
          ? `Sin palancas, el escenario es la base: resultado operativo ${colones(e.base.resultadoOperativo)}.`
          : `El resultado operativo pasa de ${colones(e.base.resultadoOperativo)} a ` +
            `${colones(e.escenario.resultadoOperativo)} (${e.diferencia.resultadoOperativo >= 0 ? "+" : ""}` +
            `${colones(e.diferencia.resultadoOperativo)}).`,
        { escenario: e, tornado: t, palancas, base: { periodo: per, modo: modelo.modo } },
        [...e.supuestos, ...e.advertencias, e.capacidad.mensaje],
        PANTALLA.simulador
      );
    },
  },
  {
    codigo: "pregunta_inversa",
    titulo: "Cuánto hace falta para cubrir un costo",
    paraQue: "Cuántas unidades más de algo hacen falta para pagar un costo fijo nuevo",
    modulo: "10b",
    permiso: "finanzas.simulador.usar",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const modelo = await construirBase(db, ctx.tenantId, { periodo: per });
      // Sin ítem elegido se usa el de más volumen: es el que la clínica
      // puede mover de verdad, y la respuesta dice cuál se usó.
      const clave =
        p.claveItem ??
        [...modelo.items].sort((a, b) => b.volumen - a.volumen)[0]?.clave ??
        "";
      const r = volumenNecesario(modelo, {
        clave,
        costoFijoNuevo: p.costoFijoNuevo ?? 1000000,
      });
      return envolver(
        "pregunta_inversa",
        "Cuánto hace falta",
        r.lectura,
        r,
        [
          "Se resuelve con el margen unitario del ítem y se redondea hacia arriba.",
          ...(r.capacidad ? [r.capacidad] : []),
        ],
        PANTALLA.simulador
      );
    },
  },
  // --- Del 15b: los paquetes prepagados ------------------------------
  //
  // POR QUÉ ENTRAN AL ASESOR: el pasivo de los paquetes es la cifra que
  // una clínica con paquetes mira mal con más frecuencia —lo cobrado se
  // lee como ganancia— y la tasa de consumo es la que decide si el
  // paquete sirvió. Las dos salen de `finanzas/paquetesPrepagados.ts`,
  // el mismo módulo que la pantalla: el asesor no recalcula nada.
  {
    codigo: "pasivo_de_paquetes",
    titulo: "Cuánto debe la clínica en paquetes",
    paraQue:
      "Cuánto cobró la clínica por paquetes que todavía no entregó: lo que les debe a los clientes",
    modulo: "15b",
    permiso: "finanzas.resultados.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const pas = await pasivoDePaquetes(db, ctx.tenantId);
      const ing = await ingresoDePaquetes(db, ctx.tenantId, per);
      return envolver(
        "pasivo_de_paquetes",
        "Paquetes por consumir",
        `Al ${pas.aFecha} la clínica cobró ${Math.round(pas.cobrado)} en ${pas.paquetes} paquetes ` +
          `vivos, ya reconoció ${Math.round(pas.reconocido)} como ingreso y DEBE ` +
          `${Math.round(pas.pasivo)} en servicios pagados y no entregados. ${ing.lectura}`,
        { pasivo: pas, ingreso: ing },
        pas.salvedades,
        PANTALLA.fidelizacionPaquetes
      );
    },
  },
  {
    codigo: "rentabilidad_de_paquetes",
    titulo: "Qué paquete conviene y cuál no se usa",
    paraQue:
      "El margen de cada paquete y su tasa de consumo: cuál deja plata y cuál el cliente no usa",
    modulo: "15b",
    permiso: "finanzas.rentabilidad.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const r = await rentabilidadDePaquetes(db, ctx.tenantId, per);
      const peor = [...r].sort((a, b) => (a.tasaConsumoPct ?? 100) - (b.tasaConsumoPct ?? 100))[0];
      return envolver(
        "rentabilidad_de_paquetes",
        "Rentabilidad por paquete",
        r.length === 0
          ? "Todavía no hay paquetes vendidos en el período."
          : `Se vendieron ${r.reduce((a, x) => a + x.vendidos, 0)} paquetes. ` +
            (peor && peor.tasaConsumoPct !== null
              ? `El de menos consumo es «${peor.plantilla}», con ${Math.round(
                  peor.tasaConsumoPct
                )} % usado: deja margen hoy y significa que ese cliente pagó y no volvió.`
              : ""),
        r,
        [
          "El margen de hoy baja cuando se usen las sesiones que faltan: por eso va el costo " +
            "comprometido al lado.",
          ...(r[0]?.salvedad ? [r[0].salvedad] : []),
        ],
        PANTALLA.fidelizacionPaquetes
      );
    },
  },
  // --- El arqueo de la caja (16b) ------------------------------------
  //
  // POR QUÉ ES **DIFERENCIAS** Y NO «CUÁNTO TENDRÍA QUE HABER EN CAJA».
  //
  // La §Verificación del 16b pide la pregunta «lo que debería haber en
  // caja». Ese número ya está en la pantalla de la caja del día, en su
  // propia columna, y nunca se precarga en el campo de lo contado: la
  // regla del arqueo es ésa —«el esperado se muestra igual, no es un
  // examen sorpresa, pero en otra columna»—.
  //
  // Repetirlo acá no agregaría nada. La pregunta de gestión de verdad es
  // otra: CUÁNTO SE DESCUADRA LA CAJA, en qué medio y con qué
  // frecuencia, que es lo que no se ve mirando un cierre por vez. Así
  // que esta herramienta junta las sesiones YA CERRADAS del período.
  //
  // OJO, Y QUEDA REPORTADO: `ventas/caja.ts` dice en su cabecera que «si
  // la pantalla mostrara el esperado en el momento de contar, nadie va a
  // contar», y la pantalla lo muestra. La regla que el código cumple es
  // la del frontend —no precargarlo—; las dos cabeceras dicen cosas
  // distintas y una de las dos hay que corregir. No es de este alcance.
  {
    codigo: "diferencias_de_arqueo",
    titulo: "Diferencias de caja en los cierres del período",
    paraQue:
      "Cuánto se descuadró la caja en los cierres del período, por medio de pago y por persona",
    modulo: "16b",
    permiso: "caja.ver",
    ejecutar: async (db, ctx, p) => {
      const per = periodoDe(p);
      const r = await db.query<{
        medio: string;
        moneda: string;
        cierres: number;
        con_diferencia: number;
        suma: string;
        peor: string;
      }>(
        `SELECT l.medio, l.moneda,
                count(*)::int AS cierres,
                count(*) FILTER (WHERE l.diferencia <> 0)::int AS con_diferencia,
                COALESCE(sum(l.diferencia), 0)::text AS suma,
                COALESCE(max(abs(l.diferencia)), 0)::text AS peor
           FROM vta_arqueo_lineas l
           JOIN vta_sesiones_caja s ON s.id = l.sesion_id
          WHERE l.tenant_id = $1
            AND s.estado = 'cerrada'
            AND s.cerrada_en >= $2::date
            AND s.cerrada_en < ($3::date + 1)
          GROUP BY l.medio, l.moneda
          ORDER BY sum(abs(l.diferencia)) DESC`,
        [ctx.tenantId, per.desde, per.hasta]
      );
      const conDif = r.rows.reduce((a, x) => a + x.con_diferencia, 0);
      const cierres = r.rows.reduce((a, x) => a + x.cierres, 0);
      const neto = r.rows.reduce((a, x) => a + Number(x.suma), 0);
      return envolver(
        "diferencias_de_arqueo",
        "Diferencias de los cierres de caja",
        cierres === 0
          ? "No hay cierres de caja en el período, así que no hay diferencias que mirar."
          : `De ${cierres} línea(s) de arqueo cerradas en el período, ${conDif} tuvieron ` +
            `diferencia, con un neto de ${colones(neto)}.` +
            (conDif === 0 ? " La caja cuadró en todos los cierres." : ""),
        r.rows,
        [
          "Las sesiones ABIERTAS no entran: su esperado no se muestra antes de contar, porque " +
            "entonces nadie contaría y el arqueo no detectaría nada.",
          "El neto puede ser chico y esconder faltantes y sobrantes que se compensan: por eso " +
            "va también la peor diferencia de cada medio.",
        ],
        PANTALLA.caja
      );
    },
  },
  // --- Del 16c: la lectura integral del negocio ----------------------
  //
  // Las dos preguntas que la dueña hace de verdad y que el asesor no
  // podia contestar. Son DETERMINISTAS: las calcula el motor y el
  // modelo solo redacta, igual que el resto.
  {
    codigo: "salud_del_negocio",
    titulo: "Salud del negocio",
    paraQue:
      "Como esta la clínica de verdad: retención, frecuencia, venta por cliente, perdidos y mezcla",
    modulo: "16c",
    permiso: "reportes.ver",
    ejecutar: async (db, ctx) => {
      const s = await saludDelNegocio(db, ctx.tenantId, { zonaHoraria: ctx.zonaHoraria });
      const u = s.periodos[s.periodos.length - 1];
      const filas = s.periodos.map((m) => ({
        periodo: m.periodo.etiqueta + (m.periodo.completo ? "" : ` (${m.periodo.meses} meses)`),
        venta: Math.round(m.ventaNeta),
        clientes: m.clientesActivos,
        nuevos: m.clientesNuevos,
        retencion: m.retencionPct === null ? null : `${m.retencionPct} %`,
        visitas_por_cliente: m.visitasPorCliente,
        venta_por_cliente: m.ventaPorCliente,
      }));
      return envolver(
        "salud_del_negocio",
        "Salud del negocio",
        `En los últimos 12 meses: ${u.clientesActivos} cliente(s) activos, ` +
          `${u.clientesNuevos} nuevos, retención ${u.retencionPct ?? "sin medir"} %, ` +
          `${u.visitasPorCliente ?? "?"} visita(s) por cliente y ${colones(u.ventaPorCliente ?? 0)} ` +
          `de venta por cliente. ${u.unaSolaVisitaPct ?? 0} % vino una sola vez. ` +
          `${s.perdidos.cantidad} cliente(s) sin actividad en ${s.perdidos.umbralMeses} meses.`,
        filas,
        s.salvedades,
        PANTALLA.saludDelNegocio
      );
    },
  },
  {
    codigo: "potencial_de_crecimiento",
    titulo: "Potencial de crecimiento",
    paraQue: "cuánto más podría vender la clínica, palanca por palanca y con sus supuestos",
    modulo: "16c",
    permiso: "reportes.ver",
    ejecutar: async (db, ctx) => {
      const p = await potencialDeCrecimiento(db, ctx.tenantId, { zonaHoraria: ctx.zonaHoraria });
      const filas = p.palancas.map((x) => ({
        palanca: x.nombre,
        supuesto: `${x.supuesto.bajo} a ${x.supuesto.alto}`,
        impacto_bajo: x.montoBajo,
        impacto_alto: x.montoAlto,
        pct_bajo: `${x.pctBajo} %`,
        que_hacer: x.queHacer,
      }));
      return envolver(
        "potencial_de_crecimiento",
        "Potencial de crecimiento",
        `Sobre ${colones(p.ventaBase)} de los últimos 12 meses: ` +
          `realista ${p.realista.pct} % (${colones(p.realista.monto)}) en ${p.realista.horizonte}, ` +
          `maduro ${p.maduro.pct} % (${colones(p.maduro.monto)}) en ${p.maduro.horizonte}. ` +
          "El total NO es la suma de las palancas: se combinan y se aplica el factor de traslape " +
          `${p.factorTraslape}.`,
        filas,
        [...p.limites, ...(p.avisoDeCapacidad ? [p.avisoDeCapacidad] : [])],
        PANTALLA.saludDelNegocio
      );
    },
  },
  {
    codigo: "clientes_perdidos",
    titulo: "Clientes perdidos",
    paraQue: "Quienes dejaron de venir y cuanto facturaban",
    modulo: "16c",
    permiso: "crm.ver",
    ejecutar: async (db, ctx) => {
      const lista = await listaDeClientesPerdidos(db, ctx.tenantId, 12, fechaHoyEnZona(ctx.zonaHoraria));
      const valor = lista.reduce((a, f) => a + Number(f.venta_historica ?? 0), 0);
      return envolver(
        "clientes_perdidos",
        "Clientes sin actividad en 12 meses",
        lista.length === 0
          ? "Ningun cliente lleva 12 meses sin venir."
          : `${lista.length} cliente(s) sin actividad en 12 meses. Entre todos facturaron ` +
            `${colones(valor)} en su historia con la clínica.`,
        lista,
        [
          "«Sin actividad» es sin atención y sin venta. Un gato sano que viene una vez al año " +
            "aparece aca sin estar perdido: la lista se mira, no se manda sola.",
        ],
        PANTALLA.saludDelNegocio
      );
    },
  },
];

// ---------------------------------------------------------------------
// COMPARTE Y GANA (17b, §6)
//
// «¿Cómo va Comparte y gana este mes?» se contesta con los MISMOS
// números que la pantalla del reto, por `resumenDelReto`. El modelo no
// cuenta nada: recibe el resultado y lo redacta.
// ---------------------------------------------------------------------
const DEL_17B: Herramienta[] = [
  {
    codigo: "comparte_y_gana",
    titulo: "Cómo va Comparte y gana",
    paraQue:
      "Cómo van los retos de Comparte y gana del período: participantes, compartidos " +
      "verificados, visitas a los enlaces, premios emitidos y canjeados, y cupo",
    modulo: "17b",
    permiso: "app_cliente.retos",
    ejecutar: async (db, ctx, p) => {
      const hoy = fechaHoyEnZona(p.zonaHoraria);
      const vigentes = await retosVigentes(db, ctx.tenantId, hoy);
      if (vigentes.length === 0) {
        return envolver(
          "comparte_y_gana",
          "Comparte y gana",
          "No hay ningún reto activo en este momento.",
          { retos: [] },
          ["Un reto en borrador o fuera de su vigencia no se cuenta: nadie lo ve."],
          PANTALLA.appCliente
        );
      }
      const datos = [];
      for (const r of vigentes) {
        datos.push({ nombre: r.nombre, meta: r.meta, premio: r.premioEtiqueta,
          ...(await resumenDelReto(db, ctx.tenantId, r, hoy)) });
      }
      const frases = datos.map(
        (d) =>
          `«${d.nombre}»: ${d.participantes} participantes, ${d.verificados} compartidos ` +
          `verificados y ${d.visitas} visitas a los enlaces. Se emitieron ` +
          `${d.premiosEmitidos} premios y se canjearon ${d.premiosCanjeados}` +
          (d.cupoRestante === null ? "." : `; quedan ${d.cupoRestante} de cupo.`) +
          (d.metaImposible ? ` ATENCIÓN: ${d.metaImposible}` : "")
      );
      return envolver(
        "comparte_y_gana",
        "Comparte y gana",
        frases.join(" "),
        { retos: datos },
        [
          "Un compartido cuenta solo cuando otra persona abre el enlace desde Instagram o WhatsApp.",
          "«Clientes nuevos» son los del período con su primera cita o compra en 30 días: el visitante del enlace es anónimo y no se le puede atribuir uno por uno.",
        ],
        PANTALLA.appCliente
      );
    },
  },
];

export const HERRAMIENTAS: Herramienta[] = [...DEL_10B, ...OTRAS, ...DEL_17B];

export function herramienta(codigo: string): Herramienta | undefined {
  return HERRAMIENTAS.find((h) => h.codigo === codigo);
}

/** Las que esta persona puede usar. El catálogo que se le ofrece al modelo. */
export function herramientasPara(permisos: Set<string>): Herramienta[] {
  return HERRAMIENTAS.filter((h) => permisos.has(h.permiso));
}

export class HerramientaNoPermitida extends Error {
  constructor(public readonly permiso: string) {
    super(`Hace falta el permiso «${permiso}».`);
  }
}

/**
 * Ejecuta una herramienta con auditoría.
 *
 * EL PERMISO SE CHEQUEA ACÁ, antes de llamar a la función. Es el único
 * punto por el que el asesor llega a los datos, así que es el único
 * lugar donde hay que acordarse.
 */
export async function ejecutarHerramienta(
  db: PoolClient,
  ctx: ContextoAsesor,
  codigo: string,
  parametros: ParametrosHerramienta,
  mensajeId: string | null
): Promise<ResultadoHerramienta> {
  const h = herramienta(codigo);
  if (!h) throw new Error(`No existe la herramienta «${codigo}».`);
  if (!ctx.permisos.has(h.permiso)) throw new HerramientaNoPermitida(h.permiso);

  const inicio = Date.now();
  let error: string | null = null;
  let resultado: ResultadoHerramienta | null = null;
  try {
    resultado = await h.ejecutar(db, ctx, parametros);
    return resultado;
  } catch (err) {
    error = (err as Error).message;
    throw err;
  } finally {
    if (mensajeId) {
      const filas = Array.isArray(resultado?.datos) ? resultado!.datos.length : null;
      await db.query(
        `INSERT INTO agente_llamadas
           (tenant_id, mensaje_id, herramienta, parametros, filas, ms, error)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7)`,
        [
          ctx.tenantId,
          mensajeId,
          codigo,
          JSON.stringify(parametros),
          filas,
          Date.now() - inicio,
          error,
        ]
      );
    }
  }
}
