import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { aExcel, aPdf, nombreDeArchivo, TablaExportable } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import { fechaHoyEnZona } from "../fecha";
import { Periodo } from "../metricas/diccionario";
import {
  CriterioReparto,
  configuracionDelReparto,
  detalleDeLaLinea,
  estadoDeResultados,
  guardarReparto,
} from "../finanzas/resultados";
import {
  atenderErosion,
  erosion,
  impactoDeDescuentos,
  margenDeCampanas,
  margenDeItems,
  matriz,
  pareto,
  puntoDeEquilibrio,
  rentabilidadPor,
  paretoDeClientes,
  rentabilidadPorCliente,
  itemsSinCosto,
  variacion,
  Agrupador,
} from "../finanzas/rentabilidad";
import { costoDeServicios, costosPorMinuto, guardarCostoMinuto, CostoMinutoError } from "../finanzas/costos";
import { detalleIva, resumenIva } from "../finanzas/iva";
import { posicionDerivada, proyeccionDeFlujo } from "../finanzas/flujoCaja";
import {
  crearPresupuesto,
  fijarVigente,
  generarDesdeElAnioAnterior,
  leerCsvDePresupuesto,
  lineasDelPresupuesto,
  presupuestos,
  PresupuestoInvalido,
  reemplazarLineas,
  seguimiento,
} from "../finanzas/presupuesto";
import {
  borrarEscenario,
  construirBase,
  escenarios,
  guardarEscenario,
  Palanca,
  precioNecesario,
  simular,
  tornado,
  volumenNecesario,
} from "../finanzas/simulador";
import { ClaveDiagnostico, DIAGNOSTICOS, diagnostico, diagnosticosDe } from "../finanzas/diagnosticos";

// ---------------------------------------------------------------------
// RESULTADOS, RENTABILIDAD, FLUJO, PRESUPUESTO, IVA Y SIMULADOR
// (prompt 10b).
//
// ROUTER APARTE DEL `finanzasRouter` DEL 10a, Y A PROPÓSITO: el 10a
// entero está detrás de `finanzas.ver` —lo que la clínica debe y lo que
// le deben—, y esto está detrás de cuatro permisos distintos, uno por
// pantalla. Montarlo adentro del otro obligaría a tener `finanzas.ver`
// para ver un margen, que es otra pregunta y otra decisión de la
// clínica.
//
// CADA RUTA DECLARA SU PERMISO. Y la de rentabilidad exige DOS:
// `finanzas.rentabilidad.ver` y `catalogo.ver_costos`, porque un margen
// es un costo mirado desde otro ángulo, y quien no puede ver costos no
// los puede ver por acá.
// ---------------------------------------------------------------------

export const resultadosRouter = Router();
resultadosRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
resultadosRouter.use(requiereModulo("finanzas"));

const verResultados = exigirPermiso("finanzas.resultados.ver");
const verRentabilidad = [exigirPermiso("finanzas.rentabilidad.ver"), exigirPermiso("catalogo.ver_costos")];
const editarPresupuesto = exigirPermiso("finanzas.presupuesto.editar");
const usarSimulador = exigirPermiso("finanzas.simulador.usar");

function fallo(res: Response, err: unknown, donde: string) {
  if (err instanceof PresupuestoInvalido || err instanceof CostoMinutoError) {
    return res.status(409).json({ error: err.message });
  }
  const e = err as { code?: string; message?: string };
  if (e.code === "23514") {
    return res.status(409).json({ error: e.message ?? "La operación rompe una regla de dinero." });
  }
  if (e.code === "23505") {
    return res.status(409).json({ error: "Ya existe un registro con esos datos." });
  }
  console.error(donde, err);
  res.status(500).json({ error: "Error inesperado en resultados." });
}

/**
 * El período de la consulta. POR OMISIÓN, EL MES EN CURSO en la zona de
 * la clínica: un estado de resultados «de hoy» no dice nada, y uno «del
 * mes» es la pregunta que la dueña hace.
 */
function periodoDe(req: { query: Record<string, unknown>; auth?: { zonaHoraria?: string | null } }): Periodo {
  const hoy = fechaHoyEnZona(req.auth?.zonaHoraria);
  const desde = (req.query.desde as string) || hoy.slice(0, 7) + "-01";
  const hasta = (req.query.hasta as string) || hoy;
  return { desde, hasta };
}

// =====================================================================
// §1 — ESTADO DE RESULTADOS
// =====================================================================

resultadosRouter.get("/estado", verResultados, async (req, res) => {
  try {
    const p = periodoDe(req);
    // `reparto` llega como texto en la URL: hay que distinguir «no lo
    // pidió» (usa la configuración de la clínica) de «lo apagó».
    const reparto =
      req.query.reparto === undefined ? undefined : String(req.query.reparto) === "true";
    res.json(await estadoDeResultados(req.db!, req.auth!.tenantId!, p, { reparto }));
  } catch (err) {
    fallo(res, err, "GET /resultados/estado");
  }
});

resultadosRouter.get("/estado/detalle", verResultados, async (req, res) => {
  try {
    const p = periodoDe(req);
    const linea = String(req.query.linea ?? "");
    const que = req.query.que === "gastos" ? "gastos" : "ingresos";
    if (!linea) return res.status(400).json({ error: "Falta la línea." });
    res.json({ filas: await detalleDeLaLinea(req.db!, req.auth!.tenantId!, p, linea, que) });
  } catch (err) {
    fallo(res, err, "GET /resultados/estado/detalle");
  }
});

resultadosRouter.get("/reparto", verResultados, async (req, res) => {
  try {
    res.json(await configuracionDelReparto(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "GET /resultados/reparto");
  }
});

resultadosRouter.post("/reparto", verResultados, exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const criterio = req.body?.criterio as CriterioReparto;
    if (!["por_ingresos", "por_horas", "por_metros"].includes(criterio)) {
      return res.status(400).json({ error: "Ese criterio de reparto no existe." });
    }
    await guardarReparto(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      criterio,
      activo: Boolean(req.body?.activo),
      metros: Array.isArray(req.body?.metros) ? req.body.metros : [],
    });
    res.json(await configuracionDelReparto(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "POST /resultados/reparto");
  }
});

resultadosRouter.get("/estado.:formato", verResultados, async (req, res) => {
  try {
    const p = periodoDe(req);
    const reparto =
      req.query.reparto === undefined ? undefined : String(req.query.reparto) === "true";
    const e = await estadoDeResultados(req.db!, req.auth!.tenantId!, p, { reparto });
    const tabla: TablaExportable = {
      titulo: "Estado de resultados de gestión",
      subtitulo:
        `Del ${p.desde} al ${p.hasta}. ` +
        (e.reparto.activo ? `Reparto de gastos generales ${e.reparto.criterio}.` : "Sin reparto de gastos generales."),
      columnas: [
        { clave: "nombre", titulo: "Línea" },
        { clave: "ingresos", titulo: "Ingresos", tipo: "dinero" },
        { clave: "costoDirecto", titulo: "Costo directo", tipo: "dinero" },
        { clave: "margen", titulo: "Margen de contribución", tipo: "dinero" },
        { clave: "margenPct", titulo: "Margen %", tipo: "numero" },
        { clave: "gastosDirectos", titulo: "Gastos directos", tipo: "dinero" },
        { clave: "resultadoAntesDelReparto", titulo: "Resultado antes del reparto", tipo: "dinero" },
        { clave: "generalesRepartidos", titulo: "Generales repartidos", tipo: "dinero" },
        { clave: "resultadoOperativo", titulo: "Resultado operativo", tipo: "dinero" },
      ],
      filas: e.lineas as unknown as Array<Record<string, unknown>>,
      // LAS SALVEDADES VIAJAN EN EL ARCHIVO. Un estado de resultados de
      // gestión exportado a Excel y mandado por correo pierde la pantalla
      // que lo explicaba, y entonces parece un estado financiero.
      aviso: e.salvedades.join(" "),
    };
    await enviarTabla(req, res, tabla, "estado-de-resultados");
  } catch (err) {
    fallo(res, err, "GET /resultados/estado.:formato");
  }
});

// =====================================================================
// §2 — RENTABILIDAD
// =====================================================================

resultadosRouter.get("/rentabilidad", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    const agrupador = (["linea", "especialidad", "medico"] as Agrupador[]).includes(
      req.query.por as Agrupador
    )
      ? (req.query.por as Agrupador)
      : "linea";
    res.json({
      periodo: p,
      agrupador,
      filas: await rentabilidadPor(req.db!, req.auth!.tenantId!, p, agrupador),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad");
  }
});

resultadosRouter.get("/rentabilidad/items", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    const m = await margenDeItems(req.db!, req.auth!.tenantId!, p);
    const clasificacion = matriz(m.items);
    res.json({
      periodo: p,
      ...m,
      // La matriz se calcula UNA vez y el Pareto recibe esa misma
      // clasificacion: asi la fila «Consulta general» no puede salir
      // Estrella arriba y Enigma abajo en la misma pantalla.
      // EL CRITERIO LO ELIGE QUIEN MIRA, no la funcion. «¿Quien me deja
      // mas margen?» y «¿quien me trae mas plata?» son dos preguntas, y
      // hasta el 14/12 solo se podia hacer la primera.
      pareto: pareto(
        m.items,
        clasificacion,
        req.query.criterio === "ingresos" ? "ingresos" : "margen"
      ),
      matriz: clasificacion,
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/items");
  }
});

resultadosRouter.get("/rentabilidad/sin-costo", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({ periodo: p, items: await itemsSinCosto(req.db!, req.auth!.tenantId!, p) });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/sin-costo");
  }
});

resultadosRouter.get("/rentabilidad/erosion", ...verRentabilidad, async (req, res) => {
  try {
    res.json(await erosion(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/erosion");
  }
});

resultadosRouter.post("/rentabilidad/erosion/atender", ...verRentabilidad, async (req, res) => {
  try {
    const { productoId, costoVisto, decision, nota } = req.body ?? {};
    if (!productoId || !Number.isFinite(Number(costoVisto))) {
      return res.status(400).json({ error: "Falta el producto o el costo que se vio." });
    }
    if (!["no_mover_precio", "precio_ajustado", "revisar_despues"].includes(decision)) {
      return res.status(400).json({ error: "Esa decisión no existe." });
    }
    await atenderErosion(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      productoId,
      costoVisto: Number(costoVisto),
      decision,
      nota,
    });
    res.json(await erosion(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "POST /resultados/rentabilidad/erosion/atender");
  }
});

resultadosRouter.get("/rentabilidad/descuentos", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({
      periodo: p,
      descuentos: await impactoDeDescuentos(req.db!, req.auth!.tenantId!, p),
      campanas: await margenDeCampanas(req.db!, req.auth!.tenantId!, p),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/descuentos");
  }
});

resultadosRouter.get("/rentabilidad/variacion", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({ periodo: p, filas: await variacion(req.db!, req.auth!.tenantId!, p) });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/variacion");
  }
});

resultadosRouter.get("/rentabilidad/equilibrio", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json(await puntoDeEquilibrio(req.db!, req.auth!.tenantId!, p));
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/equilibrio");
  }
});

// LA PESTAÑA DE CLIENTES (punto 13 de la cola del 14/12).
//
// Detras de `verRentabilidad` --o sea finanzas.rentabilidad.ver MAS
// catalogo.ver_costos--, los mismos que el resto de la pantalla y no
// `reportes.ver`: muestra cuanto gasta cada cliente, que es igual de
// sensible que el costo de un servicio. Lo pide asi el propio punto, y el
// permiso ya existia.
resultadosRouter.get("/rentabilidad/pareto-clientes", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({
      periodo: p,
      ...(await paretoDeClientes(
        req.db!,
        req.auth!.tenantId!,
        p,
        req.query.criterio === "margen" ? "margen" : "ingresos"
      )),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/pareto-clientes");
  }
});

resultadosRouter.get("/rentabilidad/clientes", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({
      periodo: p,
      clientes: await rentabilidadPorCliente(req.db!, req.auth!.tenantId!, p),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/clientes");
  }
});

resultadosRouter.get("/rentabilidad/servicios", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json({
      servicios: await costoDeServicios(req.db!, req.auth!.tenantId!, p.hasta),
      costosPorMinuto: await costosPorMinuto(req.db!, req.auth!.tenantId!, p.hasta),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad/servicios");
  }
});

resultadosRouter.post(
  "/rentabilidad/costo-minuto",
  ...verRentabilidad,
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      await guardarCostoMinuto(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        ambito: req.body?.ambito,
        clave: String(req.body?.clave ?? ""),
        costoMinuto: Number(req.body?.costoMinuto),
        vigenteDesde: String(req.body?.vigenteDesde ?? fechaHoyEnZona(req.auth!.zonaHoraria)),
        nota: req.body?.nota ?? null,
      });
      res.json({
        costosPorMinuto: await costosPorMinuto(
          req.db!,
          req.auth!.tenantId!,
          fechaHoyEnZona(req.auth!.zonaHoraria)
        ),
      });
    } catch (err) {
      fallo(res, err, "POST /resultados/rentabilidad/costo-minuto");
    }
  }
);

resultadosRouter.get("/rentabilidad.:formato", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    const m = await margenDeItems(req.db!, req.auth!.tenantId!, p);
    const tabla: TablaExportable = {
      titulo: "Margen por producto y servicio",
      subtitulo: `Del ${p.desde} al ${p.hasta}.`,
      columnas: [
        { clave: "nombre", titulo: "Ítem" },
        { clave: "tipo", titulo: "Tipo" },
        { clave: "linea", titulo: "Línea" },
        { clave: "volumen", titulo: "Volumen", tipo: "numero" },
        { clave: "precioPromedio", titulo: "Precio promedio", tipo: "dinero" },
        { clave: "costoUnitario", titulo: "Costo unitario", tipo: "dinero" },
        { clave: "margenUnitario", titulo: "Margen unitario", tipo: "dinero" },
        { clave: "margen", titulo: "Margen total", tipo: "dinero" },
        { clave: "margenPct", titulo: "Margen %", tipo: "numero" },
        { clave: "sinCosto", titulo: "Sin costo" },
      ],
      filas: m.items as unknown as Array<Record<string, unknown>>,
      aviso:
        `${m.sinCosto} ítem(s) no tienen costo cargado y NO se muestran con 100 % de margen. ` +
        m.avisoDelTiempo,
    };
    await enviarTabla(req, res, tabla, "rentabilidad");
  } catch (err) {
    fallo(res, err, "GET /resultados/rentabilidad.:formato");
  }
});

// =====================================================================
// §3 — FLUJO DE CAJA PROYECTADO
// =====================================================================

resultadosRouter.get("/flujo", verResultados, async (req, res) => {
  try {
    const saldo = req.query.saldoInicial;
    res.json(
      await proyeccionDeFlujo(req.db!, req.auth!.tenantId!, {
        semanas: req.query.semanas ? Number(req.query.semanas) : undefined,
        saldoInicial: saldo === undefined || saldo === "" ? null : Number(saldo),
        desde: (req.query.desde as string) || fechaHoyEnZona(req.auth!.zonaHoraria),
      })
    );
  } catch (err) {
    fallo(res, err, "GET /resultados/flujo");
  }
});

resultadosRouter.get("/flujo/posicion", verResultados, async (req, res) => {
  try {
    res.json(await posicionDerivada(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "GET /resultados/flujo/posicion");
  }
});

// =====================================================================
// §4 — PRESUPUESTO
// =====================================================================

resultadosRouter.get("/presupuestos", verResultados, async (req, res) => {
  try {
    res.json({
      presupuestos: await presupuestos(
        req.db!,
        req.auth!.tenantId!,
        req.query.anio ? Number(req.query.anio) : undefined
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/presupuestos");
  }
});

resultadosRouter.get("/presupuestos/:id/lineas", verResultados, async (req, res) => {
  try {
    res.json({
      lineas: await lineasDelPresupuesto(req.db!, req.auth!.tenantId!, req.params.id),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/presupuestos/:id/lineas");
  }
});

resultadosRouter.post("/presupuestos", editarPresupuesto, async (req, res) => {
  try {
    const r = await crearPresupuesto(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      anio: Number(req.body?.anio),
      nombre: String(req.body?.nombre ?? ""),
      nota: req.body?.nota ?? null,
      vigente: Boolean(req.body?.vigente),
      lineas: Array.isArray(req.body?.lineas) ? req.body.lineas : undefined,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /resultados/presupuestos");
  }
});

resultadosRouter.post("/presupuestos/:id/lineas", editarPresupuesto, async (req, res) => {
  try {
    const lineas = Array.isArray(req.body?.lineas) ? req.body.lineas : [];
    res.json(await reemplazarLineas(req.db!, req.auth!.tenantId!, req.params.id, lineas));
  } catch (err) {
    fallo(res, err, "POST /resultados/presupuestos/:id/lineas");
  }
});

resultadosRouter.post("/presupuestos/:id/vigente", editarPresupuesto, async (req, res) => {
  try {
    await fijarVigente(req.db!, req.auth!.tenantId!, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /resultados/presupuestos/:id/vigente");
  }
});

resultadosRouter.post("/presupuestos/desde-anio-anterior", editarPresupuesto, async (req, res) => {
  try {
    res.json(
      await generarDesdeElAnioAnterior(req.db!, req.auth!.tenantId!, {
        anio: Number(req.body?.anio),
        ajustePct: Number(req.body?.ajustePct ?? 0),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /resultados/presupuestos/desde-anio-anterior");
  }
});

resultadosRouter.post("/presupuestos/leer-csv", editarPresupuesto, async (req, res) => {
  try {
    const codigos = (
      await req.db!.query<{ codigo: string }>(`SELECT codigo FROM lineas_negocio`)
    ).rows.map((f) => f.codigo);
    res.json(leerCsvDePresupuesto(String(req.body?.texto ?? ""), codigos));
  } catch (err) {
    fallo(res, err, "POST /resultados/presupuestos/leer-csv");
  }
});

resultadosRouter.get("/presupuestos/seguimiento", verResultados, async (req, res) => {
  try {
    const anio = Number(req.query.anio) || Number(fechaHoyEnZona(req.auth!.zonaHoraria).slice(0, 4));
    res.json(
      await seguimiento(
        req.db!,
        req.auth!.tenantId!,
        anio,
        (req.query.presupuestoId as string) || null
      )
    );
  } catch (err) {
    fallo(res, err, "GET /resultados/presupuestos/seguimiento");
  }
});

// =====================================================================
// §5 — IVA
// =====================================================================

resultadosRouter.get("/iva", verResultados, async (req, res) => {
  try {
    res.json(await resumenIva(req.db!, req.auth!.tenantId!, periodoDe(req)));
  } catch (err) {
    fallo(res, err, "GET /resultados/iva");
  }
});

resultadosRouter.get("/iva.:formato", verResultados, async (req, res) => {
  try {
    const p = periodoDe(req);
    const resumen = await resumenIva(req.db!, req.auth!.tenantId!, p);
    const tabla: TablaExportable = {
      titulo: "IVA del período — resumen informativo",
      subtitulo: `Del ${p.desde} al ${p.hasta}. No es la declaración.`,
      columnas: [
        { clave: "origen", titulo: "Origen" },
        { clave: "fecha", titulo: "Fecha", tipo: "fecha" },
        { clave: "tipo", titulo: "Tipo" },
        { clave: "consecutivo", titulo: "Consecutivo" },
        { clave: "contraparte", titulo: "Cliente o proveedor" },
        { clave: "base", titulo: "Base gravada", tipo: "dinero" },
        { clave: "impuesto", titulo: "IVA", tipo: "dinero" },
        { clave: "estado", titulo: "Estado" },
      ],
      filas: (await detalleIva(req.db!, req.auth!.tenantId!, p)) as unknown as Array<
        Record<string, unknown>
      >,
      aviso: [...resumen.advertencias, resumen.fuenteOficial].join(" "),
    };
    await enviarTabla(req, res, tabla, "iva-del-periodo");
  } catch (err) {
    fallo(res, err, "GET /resultados/iva.:formato");
  }
});

// =====================================================================
// §6 — DIAGNÓSTICOS (los que el 16b llama como herramientas)
// =====================================================================

resultadosRouter.get("/diagnosticos", ...verRentabilidad, async (req, res) => {
  try {
    const p = periodoDe(req);
    const grupo = req.query.grupo === "no_rentables" ? "no_rentables" : "rentabilidad";
    res.json({
      periodo: p,
      catalogo: DIAGNOSTICOS,
      diagnosticos: await diagnosticosDe(req.db!, req.auth!.tenantId!, p, grupo),
    });
  } catch (err) {
    fallo(res, err, "GET /resultados/diagnósticos");
  }
});

resultadosRouter.get("/diagnosticos/:clave", ...verRentabilidad, async (req, res) => {
  try {
    const clave = req.params.clave as ClaveDiagnostico;
    if (!DIAGNOSTICOS.some((d) => d.clave === clave)) {
      return res.status(404).json({ error: "Ese diagnóstico no existe." });
    }
    res.json(await diagnostico(req.db!, req.auth!.tenantId!, periodoDe(req), clave));
  } catch (err) {
    fallo(res, err, "GET /resultados/diagnósticos/:clave");
  }
});

// =====================================================================
// §7 — SIMULADOR
// =====================================================================

resultadosRouter.get("/simulador/base", usarSimulador, async (req, res) => {
  try {
    res.json(
      await construirBase(req.db!, req.auth!.tenantId!, {
        periodo: periodoDe(req),
        modo: req.query.modo === "promedio" ? "promedio" : "mes",
        mesesPromediados: req.query.meses ? Number(req.query.meses) : 1,
        estacionalizarMes: req.query.mesObjetivo ? Number(req.query.mesObjetivo) : null,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /resultados/simulador/base");
  }
});

/**
 * Correr un escenario.
 *
 * LA BASE SE RECALCULA EN EL SERVIDOR, no se recibe del navegador: una
 * base que llega por el cuerpo de la petición es una base que se puede
 * editar, y entonces el escenario deja de ser reproducible.
 */
resultadosRouter.post("/simulador/correr", usarSimulador, async (req, res) => {
  try {
    const modelo = await construirBase(req.db!, req.auth!.tenantId!, {
      periodo: {
        desde: String(req.body?.periodo?.desde ?? periodoDe(req).desde),
        hasta: String(req.body?.periodo?.hasta ?? periodoDe(req).hasta),
      },
      modo: req.body?.modo === "promedio" ? "promedio" : "mes",
      mesesPromediados: Number(req.body?.mesesPromediados ?? 1),
      estacionalizarMes: req.body?.mesObjetivo ? Number(req.body.mesObjetivo) : null,
    });
    const palancas = (Array.isArray(req.body?.palancas) ? req.body.palancas : []) as Palanca[];
    res.json({
      modelo: { periodo: modelo.periodo, modo: modelo.modo, advertencias: modelo.advertencias },
      escenario: simular(modelo, palancas, {
        aplicarArrastre: Boolean(req.body?.aplicarArrastre),
      }),
      tornado: tornado(modelo, Number(req.body?.deltaTornado ?? 10)),
    });
  } catch (err) {
    fallo(res, err, "POST /resultados/simulador/correr");
  }
});

resultadosRouter.post("/simulador/inversa", usarSimulador, async (req, res) => {
  try {
    const modelo = await construirBase(req.db!, req.auth!.tenantId!, {
      periodo: periodoDe(req),
      modo: req.body?.modo === "promedio" ? "promedio" : "mes",
      mesesPromediados: Number(req.body?.mesesPromediados ?? 1),
    });
    if (req.body?.pregunta === "precio") {
      return res.json(
        precioNecesario(modelo, {
          alcance: req.body?.alcance ?? { todo: true },
          resultadoObjetivo: Number(req.body?.resultadoObjetivo ?? 0),
        })
      );
    }
    res.json(
      volumenNecesario(modelo, {
        clave: String(req.body?.clave ?? ""),
        costoFijoNuevo: Number(req.body?.costoFijoNuevo ?? 0),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /resultados/simulador/inversa");
  }
});

resultadosRouter.get("/simulador/escenarios", usarSimulador, async (req, res) => {
  try {
    res.json({ escenarios: await escenarios(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /resultados/simulador/escenarios");
  }
});

resultadosRouter.post("/simulador/escenarios", usarSimulador, async (req, res) => {
  try {
    res.status(201).json(
      await guardarEscenario(req.db!, req.auth!.tenantId!, req.auth!.userId, {
        nombre: String(req.body?.nombre ?? ""),
        base: req.body?.base ?? {},
        palancas: Array.isArray(req.body?.palancas) ? req.body.palancas : [],
        supuestos: req.body?.supuestos ?? {},
        resultado: req.body?.resultado ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /resultados/simulador/escenarios");
  }
});

resultadosRouter.delete("/simulador/escenarios/:id", usarSimulador, async (req, res) => {
  try {
    await borrarEscenario(req.db!, req.auth!.tenantId!, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "DELETE /resultados/simulador/escenarios/:id");
  }
});

// =====================================================================
// La exportación, en un solo lugar: Excel y PDF con la marca de la
// clínica y el aviso impreso adentro del archivo.
// =====================================================================

async function enviarTabla(
  req: Parameters<typeof marcaYAutor>[0] & { params: Record<string, string> },
  res: Response,
  tabla: TablaExportable,
  nombre: string
): Promise<void> {
  const formato = req.params.formato === "pdf" ? "pdf" : "xlsx";
  const opciones = await marcaYAutor(req);
  if (formato === "pdf") {
    const pdf = await aPdf(tabla, opciones);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo(nombre, "pdf", req.auth?.zonaHoraria)}"`
    );
    res.send(pdf);
    return;
  }
  const xlsx = aExcel(tabla, opciones);
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${nombreDeArchivo(nombre, "xlsx", req.auth?.zonaHoraria)}"`
  );
  res.send(xlsx);
}
