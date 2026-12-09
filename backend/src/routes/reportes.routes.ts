import { Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso } from "../permisos";
import { aExcel, aPdf, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import {
  PERMISO,
  REPORTES_BASICOS,
  ReporteBasico,
  reporteBasico,
} from "../reportes/basicos";

export const reportesRouter = Router();

// Datos de referencia estáticos — no dependen del tenant ni requieren DB,
// solo una sesión válida (cualquier rol autenticado puede consultarlos).
const GRUPOS_TIPOS_REPORTE = [
  {
    grupo: "Para el expediente",
    tipos: ["Informe de consulta", "Reporte de seguimiento", "Informe de cierre de caso"],
  },
  {
    grupo: "Para compartir",
    tipos: ["Segunda opinión", "Informe de derivación"],
  },
  {
    grupo: "Para la Base de Conocimiento",
    tipos: ["Caso docente", "Caso para Base de Conocimiento"],
  },
];

reportesRouter.get("/tipos", authenticate, (_req, res) => {
  res.json({ grupos: GRUPOS_TIPOS_REPORTE });
});

// ---------------------------------------------------------------------
// LOS REPORTES BÁSICOS — cola C, punto 28
// ---------------------------------------------------------------------
//
// Dos rutas por reporte —la pantalla y el archivo— que llaman a la MISMA
// función. Es el patrón de los reportes de caja, y el motivo es el que
// ese archivo ya documentó: un Excel armado aparte es un archivo que no
// coincide con el reporte.
//
// EL PERMISO LO DECLARA EL REPORTE (`PERMISO` en `reportes/basicos.ts`),
// no la ruta: así el catálogo puede preguntar «¿cuáles puede ver esta
// persona?» leyendo la misma tabla que la ruta usa para dejar pasar. Una
// lista de permisos en el frontend y otra en el backend es de las cosas
// que se separan sin que nadie lo note, porque el síntoma es una
// pantalla que da 403 recién al abrirla.

function cual(valor: string): ReporteBasico | null {
  return (REPORTES_BASICOS as readonly string[]).includes(valor)
    ? (valor as ReporteBasico)
    : null;
}

/** Qué reportes básicos puede ver quien pregunta. Lo usa el catálogo. */
reportesRouter.get("/basicos", authenticate, (req, res) => {
  // `req.auth.permisos` YA ES UN SET (lo arma el middleware de
  // autenticación): envolverlo en otro Set funcionaría igual pero
  // diría que no se sabe qué es.
  const permisos = req.auth?.permisos ?? new Set<string>();
  res.json({
    reportes: REPORTES_BASICOS.filter((r) => permisos.has(PERMISO[r])),
  });
});

reportesRouter.get(
  "/basicos/:cual",
  authenticate,
  withTenantClient,
  async (req, res, next) => {
    const r = cual(req.params.cual);
    if (!r) return res.status(404).json({ error: "Ese reporte no existe." });
    // EL PERMISO SE RESUELVE POR REPORTE, con el mismo middleware que el
    // resto del sistema: no hay un chequeo a mano acá.
    return exigirPermiso(PERMISO[r])(req, res, next);
  },
  async (req, res) => {
    const desde = String(req.query.desde ?? "");
    const hasta = String(req.query.hasta ?? "");
    if (!desde || !hasta) {
      return res.status(400).json({ error: "El reporte se pide para un período: desde y hasta." });
    }
    try {
      res.json(
        await reporteBasico(req.db!, req.auth!.tenantId!, cual(req.params.cual)!, {
          desde,
          hasta,
          agrupar: req.query.agrupar ? String(req.query.agrupar) : undefined,
          tipo: req.query.tipo ? String(req.query.tipo) : undefined,
        })
      );
    } catch (err) {
      console.error(`GET /reportes/basicos/${req.params.cual}`, err);
      res.status(500).json({ error: "No se pudo armar el reporte." });
    }
  }
);

reportesRouter.get(
  "/basicos/:cual/exportar",
  authenticate,
  withTenantClient,
  async (req, res, next) => {
    const r = cual(req.params.cual);
    if (!r) return res.status(404).json({ error: "Ese reporte no existe." });
    return exigirPermiso(PERMISO[r])(req, res, next);
  },
  async (req, res) => {
    const desde = String(req.query.desde ?? "");
    const hasta = String(req.query.hasta ?? "");
    const formato = String(req.query.formato ?? "excel");
    if (!desde || !hasta) {
      return res.status(400).json({ error: "El reporte se pide para un período: desde y hasta." });
    }
    if (formato !== "excel" && formato !== "pdf") {
      return res.status(400).json({ error: "Formato: excel o pdf." });
    }
    try {
      const r = await reporteBasico(req.db!, req.auth!.tenantId!, cual(req.params.cual)!, {
        desde,
        hasta,
        agrupar: req.query.agrupar ? String(req.query.agrupar) : undefined,
        tipo: req.query.tipo ? String(req.query.tipo) : undefined,
      });
      const tabla = {
        titulo: r.titulo,
        // EL PERÍODO Y LOS TOTALES VAN EN EL ARCHIVO. Un reporte sin su
        // período es un número que nadie puede volver a reproducir; y
        // los totales de arriba, que en pantalla se ven antes de la
        // tabla, en el archivo tienen que estar o el que lo recibe suma
        // la columna a mano y le da otra cosa.
        subtitulo:
          `Del ${desde} al ${hasta}` +
          (r.totales && r.totales.length > 0
            ? ` · ${r.totales.map((t) => `${t.etiqueta}: ${t.valor}`).join(" · ")}`
            : ""),
        columnas: r.columnas,
        filas: r.filas,
        aviso: r.nota,
      };
      const nombre = nombreDeArchivo(
        r.titulo,
        formato === "excel" ? "xlsx" : "pdf",
        req.auth!.zonaHoraria
      );
      const marca = await marcaYAutor(req);
      const cuerpo = formato === "excel" ? aExcel(tabla, marca) : await aPdf(tabla, marca);
      res.setHeader(
        "Content-Type",
        formato === "excel"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "application/pdf"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
      res.send(cuerpo);
    } catch (err) {
      console.error(`GET /reportes/basicos/${req.params.cual}/exportar`, err);
      res.status(500).json({ error: "No se pudo exportar el reporte." });
    }
  }
);
