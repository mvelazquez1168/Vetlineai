import { Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import {
  MOTIVOS_DE_ELIMINACION,
  MotivoDeEliminacion,
  listaDeVacunasPorVencer,
  tipoRevisable,
  registrarAplicada,
  revisar,
} from "../recordatorios/revisionPreventivos";

// ---------------------------------------------------------------------
// LAS VACUNAS POR VENCER, Y LA REVISIÓN DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// La tarjeta «Vacunas por vencer» de Inicio y de Pacientes mostraba un
// número y llevaba al fichero de pacientes **sin filtrar**: con 925 en
// Medicavet, eso es un número que nadie puede abrir.
//
// Acá está la lista detrás de ese número y las tres decisiones que la
// clínica puede tomar sobre cada fila antes de que salga un correo. El
// detalle de por qué, en `recordatorios/revisionPreventivos.ts`.
//
// EL PERMISO ES `cliente.ver`, el mismo que el fichero de pacientes y
// que «Envíos a clientes»: quien puede ver a los clientes de la clínica
// puede ver qué les falta. Las acciones piden el mismo permiso y no uno
// propio, porque aceptar o descartar un recordatorio es trabajo de
// recepción, no una configuración.
// ---------------------------------------------------------------------
export const preventivosRouter = Router();

preventivosRouter.use(authenticate, withTenantClient);
preventivosRouter.use(soloPersonalDeLaClinica());

preventivosRouter.get("/vacunas-por-vencer", exigirPermiso("cliente.ver"), async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  try {
    const r = await listaDeVacunasPorVencer(req.db!, req.auth!.tenantId!, {
      // QUE SE ESTA REVISANDO. Sin tipo, vacunas: es lo que habia y es
      // con lo que abre la tarjeta de Inicio.
      tipo: tipoRevisable(q.tipo),
      antiguedad: q.antiguedad,
      estado: q.estado as never,
      especie: q.especie,
      // «1» y no `Boolean(q.vino)`: con `?vino=0` la cadena «0» es
      // verdadera en JavaScript y el filtro se activaría al revés.
      vinoEn12Meses: q.vino === "1" || q.vino === "true",
      pagina: q.pagina ? Number(q.pagina) : undefined,
      porPagina: q.porPagina ? Number(q.porPagina) : undefined,
    });
    res.json(r);
  } catch (e) {
    console.error("[preventivos] vacunas por vencer", e);
    res.status(500).json({ error: "No se pudo armar la lista de preventivos por vencer." });
  }
});

preventivosRouter.post("/revision", exigirPermiso("cliente.ver"), async (req, res) => {
  const b = (req.body ?? {}) as {
    cuidadoIds?: unknown;
    accion?: unknown;
    motivo?: unknown;
    motivoFecha?: unknown;
    nota?: unknown;
  };
  const ids = Array.isArray(b.cuidadoIds) ? b.cuidadoIds.map(String) : [];
  if (ids.length === 0) {
    res.status(400).json({ error: "No vino ninguna vacuna que revisar." });
    return;
  }
  if (b.accion !== "aceptar" && b.accion !== "eliminar") {
    res.status(400).json({ error: "La acción es «aceptar» o «eliminar»." });
    return;
  }
  if (
    b.accion === "eliminar" &&
    !MOTIVOS_DE_ELIMINACION.includes(b.motivo as MotivoDeEliminacion)
  ) {
    res.status(400).json({
      error: `Sacar una vacuna de la lista pide un motivo: ${MOTIVOS_DE_ELIMINACION.join(", ")}.`,
    });
    return;
  }
  try {
    const r = await revisar(
      req.db!,
      req.auth!.tenantId!,
      {
        cuidadoIds: ids,
        accion: b.accion,
        motivo: b.motivo as MotivoDeEliminacion | undefined,
        motivoFecha: typeof b.motivoFecha === "string" ? b.motivoFecha : null,
        nota: typeof b.nota === "string" ? b.nota : null,
      },
      req.auth!.userId!
    );
    res.json(r);
  } catch (e) {
    console.error("[preventivos] revisar", e);
    res.status(400).json({ error: e instanceof Error ? e.message : "No se pudo revisar." });
  }
});

/**
 * «Se la pusimos y no quedó registrada».
 *
 * Registra la aplicación por el mismo camino que el registro histórico
 * del expediente, así que cierra el vencimiento y calcula la próxima
 * fecha con el protocolo. Pide `expediente.escribir` y no `cliente.ver`:
 * esto escribe en el expediente clínico del paciente, que es otra cosa
 * que decidir si se manda un correo.
 */
preventivosRouter.post(
  "/:cuidadoId/aplicada",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    const b = (req.body ?? {}) as { fechaAplicacion?: string; lote?: string | null };
    try {
      const r = await registrarAplicada(
        req.db!,
        req.auth!.tenantId!,
        {
          cuidadoId: req.params.cuidadoId,
          fechaAplicacion: b.fechaAplicacion,
          lote: b.lote ?? null,
        },
        req.auth!.userId!
      );
      res.json(r);
    } catch (e) {
      console.error("[preventivos] aplicada", e);
      res
        .status(400)
        .json({ error: e instanceof Error ? e.message : "No se pudo registrar la aplicación." });
    }
  }
);
