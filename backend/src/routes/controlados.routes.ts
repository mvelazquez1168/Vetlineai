import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import type { TipoAsiento } from "../controlados/libro";
import {
  productoControlado,
  saldosDelLibro,
  verificarIntegridad,
  verLibro,
} from "../controlados/libro";
import {
  abrirEnvase,
  administrarDesdeEnvase,
  cerrarEnvase,
  confirmarDesecho,
  desechosPendientes,
  envasesAbiertos,
  EnvaseNoDisponible,
  rechazarDesecho,
} from "../controlados/envases";
import {
  abrirArqueo,
  ArqueoNoValido,
  cerrarArqueo,
  contarLinea,
  estadoDelArqueo,
  historialDeArqueos,
  verArqueo,
} from "../controlados/arqueos";
import {
  configuracionDeControlados,
  crearSustancia,
  guardarConfiguracionDeControlados,
  guardarSustancia,
  sustanciasDeLaClinica,
  SustanciaNoValida,
  verificarSustancia,
} from "../controlados/sustancias";
import { alertasDeControlados } from "../controlados/alertas";
import { dispensar, DispensaNoValida, recetadoNoEntregado } from "../controlados/dispensa";
import { libroPdf, libroExcel } from "../controlados/reporte";

// ---------------------------------------------------------------------
// LA API DE MEDICAMENTOS CONTROLADOS (prompt 19)
//
// Bajo `requiereModulo('inventario')`: lo que se controla son productos
// del inventario, y una clínica sin inventario no tiene armario que
// arquear. Medicavet lo tiene apagado en diciembre, así que para ella
// todo esto contesta 403 con su motivo —que es lo que se quiere— hasta
// que encienda el módulo con la toma física.
//
// CADA RUTA CON SU PERMISO, de los nueve del §3. Son nueve y no uno
// porque las capacidades son distintas de verdad: recibir no es
// administrar, atestiguar no es ajustar, y el regente que firma no es
// quien dispensa.
// ---------------------------------------------------------------------

/** Los seis tipos de asiento, para validar el filtro del libro. */
const TIPOS_DEL_LIBRO: string[] = [
  "entrada",
  "administracion",
  "dispensa",
  "desecho",
  "ajuste",
  "arqueo",
];

export const controladosRouter = Router();

controladosRouter.use(authenticate, withTenantClient);
controladosRouter.use(soloPersonalDeLaClinica());
controladosRouter.use(requiereModulo("inventario"));

function fallo(res: Response, err: unknown, donde: string) {
  if (err instanceof EnvaseNoDisponible || err instanceof ArqueoNoValido) {
    // 409 y no 400: el pedido está bien escrito; es el estado el que no
    // deja —el frasco ya se cerró, el arqueo ya se cerró, falta el
    // testigo—. La pantalla recarga con eso.
    return res.status(409).json({ error: err.message, motivo: err.motivo });
  }
  if (err instanceof DispensaNoValida) {
    return res.status(err.motivo === "no_existe" ? 404 : 409).json({
      error: err.message,
      motivo: err.motivo,
    });
  }
  if (err instanceof SustanciaNoValida) {
    return res.status(err.motivo === "no_existe" ? 404 : 409).json({
      error: err.message,
      motivo: err.motivo,
    });
  }
  console.error(`[controlados] ${donde}:`, err);
  res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
}

/** La bodega de resguardo, o la de siempre si la clínica no la fijó. */
async function bodegaDeResguardo(
  db: Parameters<typeof configuracionDeControlados>[0],
  tenantId: string
): Promise<string> {
  const cfg = await configuracionDeControlados(db, tenantId);
  if (cfg.bodegaResguardoId) return cfg.bodegaResguardoId;
  const b = await db.query<{ id: string }>(
    `SELECT id FROM inv_bodegas WHERE es_default AND activo LIMIT 1`
  );
  if (!b.rows[0]) {
    throw new Error(
      "La clínica no tiene bodega de resguardo ni bodega por omisión: hay que configurar una antes de mover controlados."
    );
  }
  return b.rows[0].id;
}

// --- El catálogo de sustancias ---------------------------------------

controladosRouter.get("/sustancias", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    res.json({
      sustancias: await sustanciasDeLaClinica(req.db!, req.auth!.tenantId!, {
        incluirInactivas: req.query.todas === "1",
      }),
      // LA ADVERTENCIA VIAJA CON LOS DATOS, no la escribe la pantalla:
      // así dice lo mismo en la pantalla, en el PDF y en cualquier
      // consumidor que venga después.
      advertencia:
        "La lista de fábrica no está verificada con la autoridad ni con el Colegio. Antes de usarla, la clínica tiene que confirmarla contra la norma vigente.",
    });
  } catch (err) {
    fallo(res, err, "GET /sustancias");
  }
});

controladosRouter.post("/sustancias", exigirPermiso("controlados.configurar"), async (req, res) => {
  try {
    const b = req.body ?? {};
    if (!b.nombre?.trim()) return res.status(400).json({ error: "Falta el nombre." });
    if (b.clase !== "psicotropico" && b.clase !== "estupefaciente") {
      return res.status(400).json({ error: "La clase es «psicotropico» o «estupefaciente»." });
    }
    res.status(201).json(
      await crearSustancia(req.db!, req.auth!.tenantId!, {
        nombre: b.nombre,
        clase: b.clase,
        lista: b.lista ?? null,
        maximoPorReceta: b.maximoPorReceta ?? null,
        notas: b.notas ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /sustancias");
  }
});

controladosRouter.put(
  "/sustancias/:id",
  exigirPermiso("controlados.configurar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (b.nombre !== undefined && !String(b.nombre).trim()) {
        return res.status(400).json({ error: "El nombre no puede quedar vacío." });
      }
      if (b.clase !== undefined && b.clase !== "psicotropico" && b.clase !== "estupefaciente") {
        return res.status(400).json({ error: "La clase es «psicotropico» o «estupefaciente»." });
      }
      await guardarSustancia(req.db!, req.auth!.tenantId!, { id: req.params.id, ...b });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "PUT /sustancias/:id");
    }
  }
);

controladosRouter.post(
  "/sustancias/:id/verificar",
  exigirPermiso("controlados.configurar"),
  async (req, res) => {
    try {
      await verificarSustancia(req.db!, req.auth!.tenantId!, {
        id: req.params.id,
        personaId: req.auth!.userId,
        verificada: req.body?.verificada !== false,
        norma: req.body?.norma ?? null,
        notas: req.body?.notas ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /sustancias/:id/verificar");
    }
  }
);

// --- La configuración ------------------------------------------------

controladosRouter.get(
  "/configuracion",
  exigirPermiso("controlados.ver_libro"),
  async (req, res) => {
    try {
      res.json(await configuracionDeControlados(req.db!, req.auth!.tenantId!));
    } catch (err) {
      fallo(res, err, "GET /configuracion");
    }
  }
);

controladosRouter.put(
  "/configuracion",
  exigirPermiso("controlados.configurar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      await guardarConfiguracionDeControlados(req.db!, req.auth!.tenantId!, {
        requiereFormularioOficial: b.requiereFormularioOficial,
        frecuenciaArqueoDias:
          b.frecuenciaArqueoDias === undefined ? undefined : Number(b.frecuenciaArqueoDias),
        diasEnvaseAbierto:
          b.diasEnvaseAbierto === undefined ? undefined : Number(b.diasEnvaseAbierto),
        bodegaResguardoId: b.bodegaResguardoId ?? null,
        responsableId: b.responsableId ?? null,
      });
      res.json(await configuracionDeControlados(req.db!, req.auth!.tenantId!));
    } catch (err) {
      fallo(res, err, "PUT /configuracion");
    }
  }
);

// --- El libro --------------------------------------------------------

controladosRouter.get("/libro", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    const filtros = {
      desde: req.query.desde ? String(req.query.desde) : undefined,
      hasta: req.query.hasta ? String(req.query.hasta) : undefined,
      productoId: req.query.productoId ? String(req.query.productoId) : undefined,
      loteId: req.query.loteId ? String(req.query.loteId) : undefined,
      // El tipo es uno de los seis del libro: lo que venga de afuera se
      // comprueba contra la lista en vez de confiar en el texto.
      tipo: TIPOS_DEL_LIBRO.includes(String(req.query.tipo)) 
        ? (String(req.query.tipo) as TipoAsiento)
        : undefined,
      responsableId: req.query.responsableId ? String(req.query.responsableId) : undefined,
    };
    res.json({
      asientos: await verLibro(req.db!, req.auth!.tenantId!, filtros),
      saldos: await saldosDelLibro(req.db!, req.auth!.tenantId!, filtros.productoId),
      integridad: await verificarIntegridad(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "GET /libro");
  }
});

controladosRouter.get("/libro.pdf", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    const pdf = await libroPdf(req.db!, req.auth!.tenantId!, {
      desde: req.query.desde ? String(req.query.desde) : undefined,
      hasta: req.query.hasta ? String(req.query.hasta) : undefined,
      productoId: req.query.productoId ? String(req.query.productoId) : undefined,
      zonaHoraria: req.auth!.zonaHoraria,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="libro-controlados.pdf"`);
    res.end(pdf);
  } catch (err) {
    fallo(res, err, "GET /libro.pdf");
  }
});

controladosRouter.get("/libro.xlsx", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    const libro = await libroExcel(req.db!, req.auth!.tenantId!, {
      desde: req.query.desde ? String(req.query.desde) : undefined,
      hasta: req.query.hasta ? String(req.query.hasta) : undefined,
      productoId: req.query.productoId ? String(req.query.productoId) : undefined,
      zonaHoraria: req.auth!.zonaHoraria,
    });
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="libro-controlados.xlsx"`);
    res.end(libro);
  } catch (err) {
    fallo(res, err, "GET /libro.xlsx");
  }
});

// --- Los frascos abiertos --------------------------------------------

controladosRouter.get("/envases", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    res.json({
      envases: await envasesAbiertos(
        req.db!,
        req.auth!.tenantId!,
        req.query.productoId ? String(req.query.productoId) : undefined
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /envases");
  }
});

controladosRouter.post("/envases", exigirPermiso("controlados.administrar"), async (req, res) => {
  try {
    const b = req.body ?? {};
    if (!b.productoId || !b.loteId) {
      return res.status(400).json({ error: "Hace falta el producto y el lote del frasco." });
    }
    res.status(201).json(
      await abrirEnvase(req.db!, req.auth!.tenantId!, {
        productoId: b.productoId,
        loteId: b.loteId,
        presentacionId: b.presentacionId ?? null,
        contenidoInicial: b.contenidoInicial === undefined ? null : Number(b.contenidoInicial),
        personaId: req.auth!.userId,
        codigo: b.codigo ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /envases");
  }
});

controladosRouter.post(
  "/envases/:id/administrar",
  exigirPermiso("controlados.administrar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (!(Number(b.dosis) > 0)) {
        return res.status(400).json({ error: "Falta la dosis administrada." });
      }
      res.json(
        await administrarDesdeEnvase(req.db!, req.auth!.tenantId!, {
          envaseId: req.params.id,
          dosis: Number(b.dosis),
          via: b.via ?? null,
          atencionId: b.atencionId ?? null,
          pacienteId: b.pacienteId ?? null,
          personaId: req.auth!.userId,
          bodegaId: b.bodegaId ?? (await bodegaDeResguardo(req.db!, req.auth!.tenantId!)),
        })
      );
    } catch (err) {
      fallo(res, err, "POST /envases/:id/administrar");
    }
  }
);

controladosRouter.post(
  "/envases/:id/cerrar",
  exigirPermiso("controlados.administrar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      res.json(
        await cerrarEnvase(req.db!, req.auth!.tenantId!, {
          envaseId: req.params.id,
          personaId: req.auth!.userId,
          testigoId: b.testigoId ?? null,
          motivo: b.motivo ?? null,
          documento: b.documento ?? null,
          bodegaId: b.bodegaId ?? (await bodegaDeResguardo(req.db!, req.auth!.tenantId!)),
        })
      );
    } catch (err) {
      fallo(res, err, "POST /envases/:id/cerrar");
    }
  }
);

// --- Los desechos que esperan testigo --------------------------------

controladosRouter.get("/desechos", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    res.json({ desechos: await desechosPendientes(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /desechos");
  }
});

controladosRouter.post(
  "/desechos/:id/confirmar",
  exigirPermiso("controlados.testigo"),
  async (req, res) => {
    try {
      res.json(
        await confirmarDesecho(req.db!, req.auth!.tenantId!, {
          desechoId: req.params.id,
          testigoId: req.auth!.userId,
          bodegaId:
            req.body?.bodegaId ?? (await bodegaDeResguardo(req.db!, req.auth!.tenantId!)),
        })
      );
    } catch (err) {
      fallo(res, err, "POST /desechos/:id/confirmar");
    }
  }
);

controladosRouter.post(
  "/desechos/:id/rechazar",
  exigirPermiso("controlados.testigo"),
  async (req, res) => {
    try {
      await rechazarDesecho(req.db!, req.auth!.tenantId!, {
        desechoId: req.params.id,
        personaId: req.auth!.userId,
        motivo: req.body?.motivo ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /desechos/:id/rechazar");
    }
  }
);

// --- Los arqueos -----------------------------------------------------

controladosRouter.get("/arqueos", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    res.json({
      arqueos: await historialDeArqueos(req.db!, req.auth!.tenantId!),
      estado: await estadoDelArqueo(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "GET /arqueos");
  }
});

controladosRouter.post("/arqueos", exigirPermiso("controlados.arquear"), async (req, res) => {
  try {
    res.status(201).json(
      await abrirArqueo(req.db!, req.auth!.tenantId!, {
        personaId: req.auth!.userId,
        bodegaId: req.body?.bodegaId ?? null,
        observaciones: req.body?.observaciones ?? null,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /arqueos");
  }
});

controladosRouter.get("/arqueos/:id", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    const a = await verArqueo(req.db!, req.auth!.tenantId!, req.params.id);
    if (!a) return res.status(404).json({ error: "Ese arqueo no existe." });
    res.json(a);
  } catch (err) {
    fallo(res, err, "GET /arqueos/:id");
  }
});

controladosRouter.put(
  "/arqueos/:id/lineas/:lineaId",
  exigirPermiso("controlados.arquear"),
  async (req, res) => {
    try {
      if (req.body?.contado === undefined || req.body?.contado === null) {
        return res.status(400).json({ error: "Falta lo contado." });
      }
      res.json(
        await contarLinea(req.db!, req.auth!.tenantId!, {
          arqueoId: req.params.id,
          lineaId: req.params.lineaId,
          contado: Number(req.body.contado),
          justificacion: req.body?.justificacion ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "PUT /arqueos/:id/lineas/:lineaId");
    }
  }
);

controladosRouter.post(
  "/arqueos/:id/cerrar",
  // CERRAR CON DIFERENCIA ESCRIBE UN AJUSTE, así que exige el permiso de
  // ajustar y no solo el de arquear: corregir el libro es la capacidad
  // más delicada de todas.
  exigirPermiso("controlados.ajustar"),
  async (req, res) => {
    try {
      if (!req.body?.testigoId) {
        return res.status(400).json({ error: "Un arqueo se cierra con testigo." });
      }
      res.json(
        await cerrarArqueo(req.db!, req.auth!.tenantId!, {
          arqueoId: req.params.id,
          personaId: req.auth!.userId,
          testigoId: String(req.body.testigoId),
          observaciones: req.body?.observaciones ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "POST /arqueos/:id/cerrar");
    }
  }
);

// --- Las alertas -----------------------------------------------------

controladosRouter.get("/alertas", exigirPermiso("controlados.ver_libro"), async (req, res) => {
  try {
    res.json({
      alertas: await alertasDeControlados(req.db!, req.auth!.tenantId!, {
        diasDelPeriodo: req.query.dias ? Number(req.query.dias) : undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /alertas");
  }
});

// --- La entrega al cliente (§7) --------------------------------------

controladosRouter.get(
  "/por-entregar",
  exigirPermiso("controlados.dispensar"),
  async (req, res) => {
    try {
      res.json({
        lineas: await recetadoNoEntregado(req.db!, req.auth!.tenantId!, {
          propietarioId: req.query.propietarioId
            ? String(req.query.propietarioId)
            : undefined,
          dias: req.query.dias ? Number(req.query.dias) : undefined,
        }),
      });
    } catch (err) {
      fallo(res, err, "GET /por-entregar");
    }
  }
);

controladosRouter.post(
  "/por-entregar/:recetaItemId",
  exigirPermiso("controlados.dispensar"),
  async (req, res) => {
    try {
      res.json(
        await dispensar(req.db!, req.auth!.tenantId!, {
          recetaItemId: req.params.recetaItemId,
          personaId: req.auth!.userId,
          bodegaId:
            req.body?.bodegaId ?? (await bodegaDeResguardo(req.db!, req.auth!.tenantId!)),
          formularioOficial: req.body?.formularioOficial ?? null,
          cantidad: req.body?.cantidad === undefined ? null : Number(req.body.cantidad),
        })
      );
    } catch (err) {
      fallo(res, err, "POST /por-entregar/:recetaItemId");
    }
  }
);

// --- ¿Este producto es controlado? -----------------------------------
//
// Lo pregunta la receta, la caja y la atención para saber si tienen que
// pedir formulario oficial, lote y envase. Una sola respuesta para
// todos.
controladosRouter.get(
  "/productos/:id",
  exigirPermiso("controlados.ver_libro"),
  async (req, res) => {
    try {
      const p = await productoControlado(req.db!, req.params.id);
      res.json({ controlado: p !== null, producto: p });
    } catch (err) {
      fallo(res, err, "GET /productos/:id");
    }
  }
);
