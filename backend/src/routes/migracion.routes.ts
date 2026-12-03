import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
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
      res.json({ ok: true });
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
