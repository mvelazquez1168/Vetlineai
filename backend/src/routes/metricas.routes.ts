import { Request, Response, Router } from "express";
import {
  listaDeClientesPerdidos,
  listaDeUnaSolaVisita,
  saludDelNegocio,
} from "../metricas/saludNegocio";
import { guardarSupuesto, potencialDeCrecimiento } from "../metricas/potencial";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica, tienePermiso } from "../permisos";
import { requiereVentasParaLeer } from "../tenantModulos";
import { aExcel, aPdf, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import { marcaDeLaClinica } from "../pdf/marcaPdf";
import { METRICAS, Periodo, definicion } from "../metricas/diccionario";
import { comparativaDeMedicos, dashboardClinica, dashboardMedico } from "../metricas/dashboards";
import { dashboardAPdf } from "../metricas/dashboardPdf";
import { LISTAS, lista } from "../metricas/listas";
import { resumenDeCliente, resumenDePaciente } from "../metricas/fichas";
import {
  clientesDeLaCelda,
  matrizDeAfinidad,
  recalcularBase,
} from "../metricas/analisis";
import {
  gastoAsociado,
  guardarArrastre,
  mapaDeCorrelacion,
} from "../metricas/analisisAvanzado";
import { diagnosticoDeLinea } from "../metricas/diagnosticoLinea";
import { consumoDeProducto, trazabilidadDeLote } from "../metricas/trazabilidad";
import { fechaHoyEnZona } from "../fecha";

// ---------------------------------------------------------------------
// DASHBOARDS Y DRILL-DOWN — prompt 12.
//
// Dos reglas de esta capa, y las dos son de permisos (§10):
//
//   1. **El margen y el costo no salen sin `catalogo.ver_costos`.** No
//      alcanza con no dibujarlos: si el número viaja en la respuesta,
//      cualquiera lo lee. Por eso el permiso se resuelve acá y se le
//      pasa al cálculo, que devuelve el bloque sin costo.
//   2. **Un médico ve lo suyo.** Pedir el dashboard de otro requiere
//      `reportes.ver`; sin él, el id que se pida se ignora y se
//      devuelve el propio. No es un 403: pedir «mi dashboard» sin
//      saber que hay que mandar el id es lo normal.
// ---------------------------------------------------------------------

export const metricasRouter = Router();
metricasRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
// Las métricas son de gestión: una clínica que solo tiene Vetline Ai no
// las ve, y su Inicio sigue siendo el de siempre.
// LEER NO ES OPERAR (urgente del 2026-12-03). Esto era
// `requiereModulo("ventas")`, el mismo interruptor que habilita COBRAR,
// y dejaba a Medicavet —19 602 ventas importadas, caja apagada a
// propósito hasta enero— sin ninguno de sus reportes. Ver
// `requiereVentasParaLeer` en `tenantModulos.ts`.
metricasRouter.use(requiereVentasParaLeer());

function periodoDe(req: Request): Periodo {
  const hoy = fechaHoyEnZona(req.auth!.zonaHoraria);
  const desde = String(req.query.desde ?? hoy);
  const hasta = String(req.query.hasta ?? hoy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    throw new Error("Las fechas van en formato AAAA-MM-DD.");
  }
  if (desde > hasta) throw new Error("La fecha de inicio es posterior a la del final.");
  return { desde, hasta };
}

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  // Los errores de dato pedido (fechas al revés, id que no existe) son
  // del que pregunta, no del servidor.
  if (/formato|posterior|no existe|no es de esta/i.test(mensaje)) {
    return res.status(400).json({ error: mensaje });
  }
  console.error(`[metricas] ${donde}:`, err);
  res.status(500).json({ error: "No se pudo calcular el indicador." });
}

/** Quién pidió el archivo. El token no trae el nombre: se lee. */
async function nombreDeQuienPide(req: Request): Promise<string> {
  const r = await req.db!.query<{ nombre: string }>(
    `SELECT nombre FROM personas WHERE id = $1`,
    [req.auth!.userId]
  );
  return r.rows[0]?.nombre ?? "—";
}

/** Deja la exportación en la auditoría (§8), sin una tabla nueva. */
async function anotarExportacion(
  req: Request,
  que: string,
  formato: string,
  detalle: Record<string, unknown>
) {
  try {
    await req.db!.query(
      `INSERT INTO bitacora_auditoria (tenant_id, persona_id, accion, entidad, detalle)
       VALUES ($1, $2, 'exportacion_reporte', $3, $4::jsonb)`,
      [req.auth!.tenantId, req.auth!.userId, que, JSON.stringify({ formato, ...detalle })]
    );
  } catch (err) {
    // Que no se pueda anotar no justifica negarle el archivo a quien
    // tiene permiso para tenerlo; queda en el log del servidor.
    console.error("[metricas] no se pudo anotar la exportación:", err);
  }
}

// ---------------------------------------------------------------------
// El diccionario, que la interfaz muestra en el ícono de información.
// ---------------------------------------------------------------------
metricasRouter.get("/diccionario", (_req, res) => {
  res.json({ metricas: METRICAS, listas: LISTAS.map((l) => ({ clave: l.clave, titulo: l.titulo })) });
});

// ---------------------------------------------------------------------
// §2 — El dashboard de la clínica
// ---------------------------------------------------------------------
metricasRouter.get("/clinica", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    const p = periodoDe(req);
    const verCostos = tienePermiso(req, "catalogo.ver_costos");
    res.json(await dashboardClinica(req.db!, req.auth!.tenantId!, p, { verCostos }));
  } catch (err) {
    fallo(res, err, "clinica");
  }
});

metricasRouter.get("/clinica/exportar", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    const p = periodoDe(req);
    const verCostos = tienePermiso(req, "catalogo.ver_costos");
    const d = await dashboardClinica(req.db!, req.auth!.tenantId!, p, { verCostos });
    const formato = String(req.query.formato ?? "pdf");
    await anotarExportacion(req, "dashboard_clinica", formato, { periodo: p });

    if (formato === "pdf") {
      const marca = await marcaDeLaClinica(req.db!, req.auth!.tenantId!);
      const pdf = await dashboardAPdf(d, marca, {
        usuario: await nombreDeQuienPide(req),
        filtros: verCostos ? undefined : "sin costos (el rol no los ve)",
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("dashboard-clinica", "pdf", req.auth!.zonaHoraria)}"`
      );
      return res.send(pdf);
    }

    // En Excel el dashboard va como la tabla de sus indicadores: una
    // planilla con un gráfico adentro necesitaría escribir XML de
    // gráficos a mano, y lo que la dueña hace con esto es pegarlo en
    // otra planilla.
    const xlsx = aExcel({
      titulo: "Dashboard de la clínica",
      subtitulo: `Del ${p.desde} al ${p.hasta}`,
      columnas: [
        { clave: "indicador", titulo: "Indicador" },
        { clave: "valor", titulo: "Valor", tipo: "numero" },
        { clave: "anterior", titulo: "Período anterior", tipo: "numero" },
        { clave: "variacion", titulo: "Variación %", tipo: "numero" },
        { clave: "detalle", titulo: "Detalle" },
      ],
      filas: d.tarjetas.map((t) => ({
        indicador: definicionSegura(t.clave),
        valor: t.valor,
        anterior: t.anterior,
        variacion: t.variacion,
        detalle: t.detalle ?? "",
      })),
    }, await marcaYAutor(req));
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo("dashboard-clinica", "xlsx", req.auth!.zonaHoraria)}"`
    );
    res.send(xlsx);
  } catch (err) {
    fallo(res, err, "clinica/exportar");
  }
});

function definicionSegura(clave: string): string {
  try {
    return definicion(clave as never).nombre;
  } catch {
    return clave;
  }
}

// ---------------------------------------------------------------------
// §3 — El dashboard del médico
// ---------------------------------------------------------------------
metricasRouter.get("/medico", async (req, res) => {
  try {
    const p = periodoDe(req);
    const pedido = req.query.medicoId ? String(req.query.medicoId) : null;
    const puedeVerOtros = tienePermiso(req, "reportes.ver");
    const medicoId = pedido && puedeVerOtros ? pedido : req.auth!.userId;
    res.json(await dashboardMedico(req.db!, req.auth!.tenantId!, medicoId, p));
  } catch (err) {
    fallo(res, err, "medico");
  }
});

metricasRouter.get("/medicos/comparativa", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    res.json({ medicos: await comparativaDeMedicos(req.db!, req.auth!.tenantId!, periodoDe(req)) });
  } catch (err) {
    fallo(res, err, "medicos/comparativa");
  }
});

// ---------------------------------------------------------------------
// §4 y §5 — Los resúmenes del cliente y del paciente
// ---------------------------------------------------------------------
// =====================================================================
// ANÁLISIS Y CORRELACIONES (prompt 13)
//
// Detrás de `analisis.ver`, que por omisión es solo del administrador:
// estos números se malinterpretan fácil, y quien los mira tiene que
// poder leer los avisos de muestra que vienen con ellos.
// =====================================================================

/** La matriz de afinidad entre líneas, con su n y su evidencia. */
metricasRouter.get("/analisis/afinidad", exigirPermiso("analisis.ver"), async (req, res) => {
  try {
    const p = periodoDe(req);
    res.json(await matrizDeAfinidad(req.db!, req.auth!.tenantId!, p));
  } catch (err) {
    console.error("GET /metricas/análisis/afinidad", err);
    res.status(500).json({ error: "No se pudo calcular la afinidad." });
  }
});

/**
 * El drill-down de una celda.
 *
 * `cuales=nunca` es la lista que sirve para actuar: los clientes de A
 * que nunca usaron B.
 */
metricasRouter.get(
  "/analisis/afinidad/:origen/:destino",
  exigirPermiso("analisis.ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req);
      const cuales = req.query.cuales === "usaron" ? "usaron" : "nunca";
      res.json({
        cuales,
        clientes: await clientesDeLaCelda(
          req.db!,
          req.auth!.tenantId!,
          p,
          req.params.origen,
          req.params.destino,
          cuales
        ),
      });
    } catch (err) {
      console.error("GET /metricas/análisis/afinidad/:origen/:destino", err);
      res.status(500).json({ error: "No se pudo listar los clientes." });
    }
  }
);

/**
 * Recalcula la base a pedido.
 *
 * El job nocturno la recalcula sola; esto existe porque quien acaba de
 * cargar las ventas del día no tiene por qué esperar a la noche para
 * ver el análisis.
 */
metricasRouter.post("/analisis/recalcular", exigirPermiso("analisis.ver"), async (req, res) => {
  try {
    res.json(await recalcularBase(req.db!, req.auth!.tenantId!));
  } catch (err) {
    console.error("POST /metricas/análisis/recalcular", err);
    res.status(500).json({ error: "No se pudo recalcular la base del análisis." });
  }
});

/**
 * La lista de una celda, exportada.
 *
 * EL PDF LLEVA EL AVISO ESTADÍSTICO (§6). `TablaExportable.aviso` ya
 * existe para esto —se usaba para el tope de filas— y es el lugar
 * correcto: un PDF que sale de la clínica y llega a una reunión sin la
 * advertencia es exactamente el papel con el que alguien decide mal.
 */
metricasRouter.get(
  "/analisis/afinidad/:origen/:destino/exportar",
  exigirPermiso("analisis.ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req);
      const cuales = req.query.cuales === "usaron" ? "usaron" : "nunca";
      const formato = req.query.formato === "pdf" ? "pdf" : "excel";
      const clientes = await clientesDeLaCelda(
        req.db!,
        req.auth!.tenantId!,
        p,
        req.params.origen,
        req.params.destino,
        cuales
      );

      const tabla = {
        titulo:
          cuales === "nunca"
            ? `Clientes de ${req.params.origen} que nunca usaron ${req.params.destino}`
            : `Clientes de ${req.params.origen} que también usaron ${req.params.destino}`,
        subtitulo: `Del ${p.desde} al ${p.hasta} · ${clientes.length} cliente(s)`,
        columnas: [
          { clave: "nombre", titulo: "Cliente", tipo: "texto" as const },
          { clave: "telefono", titulo: "Teléfono", tipo: "texto" as const },
          { clave: "email", titulo: "Correo", tipo: "texto" as const },
          { clave: "ultima_visita", titulo: "Última visita", tipo: "texto" as const },
          { clave: "gasto_periodo", titulo: "Gasto en el período", tipo: "dinero" as const },
          { clave: "mascotas", titulo: "Mascotas", tipo: "numero" as const },
        ],
        filas: clientes,
        aviso:
          "Correlación no es causa. Dos líneas pueden moverse juntas porque las dos dependen " +
          "del volumen de visitas o de la época del año. Y los clientes que usan una línea la " +
          "eligieron: no son un grupo al azar. Esta lista sirve para llamar, no para concluir.",
      };

      if (formato === "pdf") {
        const marca = await marcaDeLaClinica(req.db!, req.auth!.tenantId!);
        const pdf = await aPdf(tabla, { marca, usuario: await nombreDeQuienPide(req) });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${nombreDeArchivo("afinidad", "pdf", req.auth!.zonaHoraria)}"`
        );
        return res.send(pdf);
      }

      const xlsx = aExcel(tabla, await marcaYAutor(req));
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("afinidad", "xlsx", req.auth!.zonaHoraria)}"`
      );
      res.send(xlsx);
    } catch (err) {
      console.error("GET /metricas/análisis/afinidad/.../exportar", err);
      res.status(500).json({ error: "No se pudo exportar la lista." });
    }
  }
);

/** §3 — el gasto asociado a usar una línea, con su método a la vista. */
metricasRouter.get(
  "/analisis/gasto-posterior/:origen/:destino",
  exigirPermiso("analisis.ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req);
      const ventana = Number(req.query.ventana ?? 60);
      const valida = ventana === 30 || ventana === 60 || ventana === 90;
      if (!valida) {
        return res.status(400).json({ error: "La ventana puede ser 30, 60 o 90 días." });
      }
      const g = await gastoAsociado(
        req.db!,
        req.auth!.tenantId!,
        p,
        req.params.origen,
        req.params.destino,
        ventana as 30 | 60 | 90
      );
      // SE GUARDA SOLO SI HAY EVIDENCIA, para que el simulador del 10b y
      // el asesor del 16 lo puedan aplicar como supuesto. `guardarArrastre`
      // decide; acá no se repite el criterio.
      const guardado = await guardarArrastre(req.db!, req.auth!.tenantId!, p, g);
      res.json({ ...g, guardadoComoArrastre: guardado });
    } catch (err) {
      console.error("GET /metricas/análisis/gasto-posterior", err);
      res.status(500).json({ error: "No se pudo calcular el gasto asociado." });
    }
  }
);

/** §4 — el mapa de correlación, cruda y controlada por volumen. */
metricasRouter.get("/analisis/temporal", exigirPermiso("analisis.ver"), async (req, res) => {
  try {
    res.json(await mapaDeCorrelacion(req.db!, req.auth!.tenantId!, periodoDe(req)));
  } catch (err) {
    console.error("GET /metricas/análisis/temporal", err);
    res.status(500).json({ error: "No se pudo calcular la correlación." });
  }
});

/**
 * §5 — el diagnóstico de ingresos de una línea.
 *
 * ES LA MISMA FUNCIÓN QUE LLAMA EL ASESOR DEL 16 como herramienta: si la
 * pantalla llamara a otra cosa, el asesor y la clínica verían números
 * distintos.
 */
metricasRouter.get(
  "/analisis/diagnostico/:linea",
  exigirPermiso("analisis.ver"),
  async (req, res) => {
    try {
      res.json(
        await diagnosticoDeLinea(req.db!, req.auth!.tenantId!, req.params.linea, periodoDe(req))
      );
    } catch (err) {
      console.error("GET /metricas/análisis/diagnóstico/:linea", err);
      res.status(500).json({ error: "No se pudo calcular el diagnóstico." });
    }
  }
);

/** El arrastre guardado, para el 10b y el 16. */
metricasRouter.get("/analisis/arrastre", exigirPermiso("analisis.ver"), async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT linea_origen, linea_destino, ventana_dias, diferencia::float8 AS diferencia,
              ic_bajo::float8 AS ic_bajo, ic_alto::float8 AS ic_alto,
              n_expuestos, n_comparables, evidencia, metodo,
              periodo_desde::text, periodo_hasta::text, calculado_en::text
         FROM analisis_arrastre
        WHERE tenant_id = $1
        ORDER BY abs(diferencia) DESC`,
      [req.auth!.tenantId!]
    );
    res.json({ arrastre: r.rows });
  } catch (err) {
    console.error("GET /metricas/análisis/arrastre", err);
    res.status(500).json({ error: "No se pudo leer el arrastre medido." });
  }
});

metricasRouter.get("/cliente/:id", exigirPermiso("cliente.ver"), async (req, res) => {
  try {
    const verCostos = tienePermiso(req, "catalogo.ver_costos");
    res.json(
      await resumenDeCliente(req.db!, req.auth!.tenantId!, req.params.id, { verCostos })
    );
  } catch (err) {
    fallo(res, err, "cliente");
  }
});

metricasRouter.get("/paciente/:id", exigirPermiso("expediente.ver"), async (req, res) => {
  try {
    res.json(await resumenDePaciente(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "paciente");
  }
});

// ---------------------------------------------------------------------
// §6 — Trazabilidad
// ---------------------------------------------------------------------
metricasRouter.get("/producto/:id/consumo", exigirPermiso("inventario.ver"), async (req, res) => {
  try {
    res.json(await consumoDeProducto(req.db!, req.auth!.tenantId!, req.params.id, periodoDe(req)));
  } catch (err) {
    fallo(res, err, "producto/consumo");
  }
});

metricasRouter.get("/lote/:id/trazabilidad", exigirPermiso("inventario.ver"), async (req, res) => {
  try {
    res.json(await trazabilidadDeLote(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "lote/trazabilidad");
  }
});

// ---------------------------------------------------------------------
// §7 — El drill-down: la lista que compone cada número
//
// Una sola ruta para todas las listas. La definición vive en
// `listas.ts` junto al total que tiene que reproducir, que es lo que
// hace posible verificar que suman lo mismo.
// ---------------------------------------------------------------------
metricasRouter.get("/listas/:clave", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    const l = lista(req.params.clave);
    if (l.permiso && !(tienePermiso(req, l.permiso))) {
      return res.status(403).json({ error: "Tu rol no puede ver esta lista." });
    }
    const p = periodoDe(req);
    const filas = await l.filas(req.db!, req.auth!.tenantId!, p);
    const total = await l.total(req.db!, req.auth!.tenantId!, p);

    // La paginación es del lado del servidor pero el TOTAL es de la
    // lista entera: una página que sumara solo sus filas no coincidiría
    // con la tarjeta, que es justo lo que no puede pasar.
    const pagina = Math.max(1, Number(req.query.pagina ?? 1));
    const porPagina = Math.min(500, Math.max(10, Number(req.query.porPagina ?? 50)));
    const desde = (pagina - 1) * porPagina;

    res.json({
      clave: l.clave,
      titulo: l.titulo,
      metrica: l.metrica,
      columnas: l.columnas,
      columnaSuma: l.columnaSuma,
      sinPeriodo: !!l.sinPeriodo,
      total,
      filas: filas.slice(desde, desde + porPagina).map((f) => ({
        ...f,
        _destino: l.destino ? l.destino(f) : null,
      })),
      cantidad: filas.length,
      pagina,
      porPagina,
    });
  } catch (err) {
    fallo(res, err, "listas");
  }
});

metricasRouter.get("/listas/:clave/exportar", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    const l = lista(req.params.clave);
    if (l.permiso && !(tienePermiso(req, l.permiso))) {
      return res.status(403).json({ error: "Tu rol no puede ver esta lista." });
    }
    const p = periodoDe(req);
    const filas = await l.filas(req.db!, req.auth!.tenantId!, p);
    const formato = String(req.query.formato ?? "excel");
    await anotarExportacion(req, `lista_${l.clave}`, formato, { periodo: p, filas: filas.length });

    const tabla = {
      titulo: l.titulo,
      subtitulo: l.sinPeriodo
        ? "Saldo de hoy (el período no la afecta)"
        : `Del ${p.desde} al ${p.hasta}`,
      columnas: l.columnas.map((c) => ({ clave: c.clave, titulo: c.etiqueta, tipo: c.tipo })),
      filas,
    };

    if (formato === "pdf") {
      const marca = await marcaDeLaClinica(req.db!, req.auth!.tenantId!);
      const pdf = await aPdf(tabla, {
        marca,
        usuario: await nombreDeQuienPide(req),
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo(l.clave, "pdf", req.auth!.zonaHoraria)}"`
      );
      return res.send(pdf);
    }

    const xlsx = aExcel(tabla, await marcaYAutor(req));
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo(l.clave, "xlsx", req.auth!.zonaHoraria)}"`
    );
    res.send(xlsx);
  } catch (err) {
    fallo(res, err, "listas/exportar");
  }
});

// =====================================================================
// SALUD DEL NEGOCIO Y POTENCIAL DE CRECIMIENTO — prompt 16c
// =====================================================================
//
// Van en este router y no en uno nuevo porque son métricas: comparten
// la puerta (`reportes.ver`), el módulo y el período. Un router propio
// habría duplicado las tres cosas.

metricasRouter.get("/salud-del-negocio", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    res.json(
      await saludDelNegocio(req.db!, req.auth!.tenantId!, {
        zonaHoraria: req.auth!.zonaHoraria,
        umbralPerdidoMeses: req.query.umbral ? Number(req.query.umbral) : undefined,
      })
    );
  } catch (err) {
    fallo(res, err, "salud-del-negocio");
  }
});

metricasRouter.get("/potencial", exigirPermiso("reportes.ver"), async (req, res) => {
  try {
    res.json(
      await potencialDeCrecimiento(req.db!, req.auth!.tenantId!, {
        zonaHoraria: req.auth!.zonaHoraria,
      })
    );
  } catch (err) {
    fallo(res, err, "potencial");
  }
});

/**
 * Cambiar un supuesto y recalcular, como pide el §2.
 *
 * Pide `clinica.configurar`: un supuesto cambia el número que la
 * dirección usa para decidir, así que no lo mueve cualquiera.
 */
metricasRouter.put("/potencial/supuestos", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    await guardarSupuesto(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      palanca: String(req.body?.palanca ?? ""),
      bajo: Number(req.body?.bajo),
      alto: Number(req.body?.alto),
      nota: req.body?.nota,
    });
    res.json(
      await potencialDeCrecimiento(req.db!, req.auth!.tenantId!, {
        zonaHoraria: req.auth!.zonaHoraria,
      })
    );
  } catch (err) {
    fallo(res, err, "potencial/supuestos");
  }
});

/** Los drill-down del §1: cada número abre su lista. */
metricasRouter.get("/salud-del-negocio/perdidos", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json({
      filas: await listaDeClientesPerdidos(
        req.db!,
        req.auth!.tenantId!,
        req.query.umbral ? Number(req.query.umbral) : 12,
        fechaHoyEnZona(req.auth!.zonaHoraria)
      ),
    });
  } catch (err) {
    fallo(res, err, "salud-del-negocio/perdidos");
  }
});

metricasRouter.get("/salud-del-negocio/una-sola-visita", exigirPermiso("crm.ver"), async (req, res) => {
  try {
    res.json({ filas: await listaDeUnaSolaVisita(req.db!, req.auth!.tenantId!, periodoDe(req)) });
  } catch (err) {
    fallo(res, err, "salud-del-negocio/una-sola-visita");
  }
});
