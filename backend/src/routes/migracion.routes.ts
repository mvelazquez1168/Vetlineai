import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import multer from "multer";
import {
  aplicar as aplicarVentasDiarias,
  deshacer as deshacerImportacion,
  diasSinImportar,
  historial as historialImportaciones,
  previsualizar as previsualizarVentas,
} from "../migracion/ventasDiarias";
import { leerTablaHtml, leerPlanilla } from "../migracion/lectores";
import fs from "fs";
import os from "os";
import path from "path";
import {
  asignarDuenoDePaciente,
  colasDeMigracion,
  estadoDeMigracion,
  liberarEnvios,
  pendientesDeCola,
  resolverPendiente,
  volverAApagarEnvios,
} from "../migracion/estado";

// ---------------------------------------------------------------------
// LAS PANTALLAS DE LA MIGRACIÓN — prompt 21 §8.
//
// NO HAY `requiereModulo(...)` ACÁ, y es deliberado: la migración no es
// un módulo que se contrate, es el estado de una clínica que acaba de
// entrar. Una clínica con los envíos apagados tiene que poder volver a
// encenderlos aunque no tenga el CRM contratado, porque lo que está
// apagado son TODOS sus avisos, incluidos los recordatorios de cita.
// ---------------------------------------------------------------------

export const migracionRouter = Router();
migracionRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  console.error(`[migración] ${donde}:`, err);
  res.status(500).json({ error: mensaje });
}

migracionRouter.get("/estado", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.json(await estadoDeMigracion(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "estado");
  }
});

migracionRouter.get("/colas", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.json({ colas: await colasDeMigracion(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "colas");
  }
});

migracionRouter.get("/colas/:cola", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.json({
      filas: await pendientesDeCola(
        req.db!,
        req.auth!.tenantId!,
        req.params.cola,
        req.query.resueltos === "1"
      ),
    });
  } catch (err) {
    fallo(res, err, "colas/:cola");
  }
});

migracionRouter.post(
  "/pendientes/:id/resolver",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const estado = req.body?.estado === "descartado" ? "descartado" : "resuelto";
      const ok = await resolverPendiente(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.auth!.userId!,
        estado
      );
      if (!ok) return res.status(400).json({ error: "Esa fila ya no está pendiente." });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "resolver");
    }
  }
);

migracionRouter.post(
  "/pendientes/:id/asignar-dueno",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const propietarioId = String(req.body?.propietarioId ?? "");
      if (!propietarioId) return res.status(400).json({ error: "Falta el cliente." });
      const r = await asignarDuenoDePaciente(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        propietarioId,
        req.auth!.userId!
      );
      if (!r.ok) return res.status(400).json({ error: r.motivo });
      // EL ID DEL CAMBIO VIAJA DE VUELTA: es lo que la pantalla necesita
      // para ofrecer «Deshacer» en el aviso inmediato.
      res.json({ ok: true, cambioId: r.cambioId, pacienteNombre: r.pacienteNombre });
    } catch (err) {
      fallo(res, err, "asignar-dueno");
    }
  }
);

// ---------------------------------------------------------------------
// EL INTERRUPTOR.
//
// Pide `confirmado: true` en el cuerpo. No es una formalidad: la
// pantalla muestra a cuántos clientes se les podría escribir y ese
// número tiene que haberse visto antes de que esto llegue. Sin la
// confirmación explícita, un POST suelto —un reintento, un script—
// encendería los envíos de una clínica entera.
// ---------------------------------------------------------------------
migracionRouter.post("/envios/liberar", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    if (req.body?.confirmado !== true) {
      return res.status(400).json({
        error:
          "Falta la confirmación. Encender los envíos hace que la clínica empiece a escribirle " +
          "a sus clientes reales.",
      });
    }
    await liberarEnvios(req.db!, req.auth!.tenantId!, req.auth!.userId!);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "liberar");
  }
});

migracionRouter.post("/envios/apagar", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    await volverAApagarEnvios(req.db!, req.auth!.tenantId!, req.auth!.userId!);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "apagar");
  }
});


// =====================================================================
// IMPORTACIÓN DIARIA DE VENTAS — prompt 22
// =====================================================================
//
// EL ARCHIVO NO SE GUARDA. Se lee, se interpreta y se descarta: lo que
// queda en la base es la venta, no el archivo. Guardar el archivo
// significaría guardar nombres y montos de clientes en el almacén de
// adjuntos, con sus propias reglas de retención, para un dato que ya
// está en la base de forma estructurada.
//
// 8 MB es suficiente: el reporte de un día pesa unos pocos cientos de
// kilobytes, y el de un año entero menos de dos megas. Un archivo mucho
// más grande que eso es otra cosa.
const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

/**
 * Lee el archivo subido con el mismo criterio que la migración: por su
 * contenido, no por su nombre.
 *
 * `leerPlanilla` quiere una ruta, así que el archivo se escribe a un
 * temporal y se borra enseguida. Es feo y es lo correcto: la
 * alternativa era duplicar el lector para que acepte un buffer, y
 * entonces habría dos lectores que un día no leen igual.
 */
function filasDelArchivo(buffer: Buffer, nombre: string) {
  const tmp = path.join(os.tmpdir(), `importacion-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(tmp, buffer);
  try {
    return leerPlanilla(tmp, "Detalle", nombre);
  } finally {
    fs.unlinkSync(tmp);
  }
}

migracionRouter.post(
  "/ventas-diarias/previsualizar",
  exigirPermiso("caja.ver"),
  subida.single("archivo"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Falta el archivo." });
      const filas = filasDelArchivo(req.file.buffer, req.file.originalname);
      res.json(
        await previsualizarVentas(req.db!, req.auth!.tenantId!, req.file.originalname, filas)
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo leer el archivo.";
      res.status(400).json({ error: mensaje });
    }
  }
);

migracionRouter.post(
  "/ventas-diarias/aplicar",
  exigirPermiso("caja.cobrar"),
  subida.single("archivo"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Falta el archivo." });
      const filas = filasDelArchivo(req.file.buffer, req.file.originalname);
      res.json(
        await aplicarVentasDiarias(
          req.db!,
          req.auth!.tenantId!,
          req.auth!.userId!,
          req.file.originalname,
          filas
        )
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo importar.";
      res.status(400).json({ error: mensaje });
    }
  }
);

migracionRouter.get("/ventas-diarias", exigirPermiso("caja.ver"), async (req, res) => {
  try {
    res.json({
      importaciones: await historialImportaciones(req.db!, req.auth!.tenantId!),
      diasSinImportar: await diasSinImportar(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "ventas-diarias");
  }
});

migracionRouter.post(
  "/ventas-diarias/:id/deshacer",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const motivo = String(req.body?.motivo ?? "").trim();
      if (motivo.length < 5) {
        return res.status(400).json({
          error: "Escriba por qué se deshace: queda en el historial y alguien va a leerlo.",
        });
      }
      res.json(
        await deshacerImportacion(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          req.auth!.userId!,
          motivo
        )
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo deshacer.";
      res.status(400).json({ error: mensaje });
    }
  }
);
