import { Response, Router } from "express";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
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
  AsignacionInvalida,
  MOTIVOS_DESCARTE_APLICACION,
  MotivoDescarteAplicacion,
  aplicacionesPorAsignar,
  cuantasAplicacionesPorAsignar,
  asignarAplicacion,
  clientesConAplicacionesYSinMascota,
  crearMascotaYAsignar,
  descartarAplicacion,
  marcarResueltoAMano,
} from "../migracion/aplicacionesPorAsignar";
import {
  EstudioInvalido,
  MOTIVOS_DESCARTE_ESTUDIO,
  MotivoDescarteEstudio,
  asignarEstudio,
  cerrarEstudiosViejos,
  descartarEstudio,
  estudiosPorAsignar,
} from "../migracion/estudiosPorAsignar";
import {
  aceptarTarifasSugeridas,
  confirmarPreciosRevisados,
  preciosPorRevisar,
  tarifasQueNoCuadran,
} from "../facturacion/listaParaEmitir";
import {
  asignarDuenoDePaciente,
  colasDeMigracion,
  estadoDeMigracion,
  liberarEnvios,
  pendientesDeCola,
  resolverPendiente,
  volverAApagarEnvios,
} from "../migracion/estado";
import {
  ClasificacionInvalida,
  cerrarYaClasificados,
  clasificarServicios,
  serviciosSinCabys,
} from "../migracion/serviciosSinCabys";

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

// --- TARIFAS QUE NO CUADRAN CON SU CABYS (punto 24, §3) --------------
//
// Vive acá, con las otras colas de Calidad de datos, aunque NO sea de la
// migración: es el mismo trabajo —revisar lo que quedó dudoso— y la
// misma persona en la misma pantalla. Lo que la distingue es que se
// CALCULA: no hay filas de hallazgo, hay una consulta.
migracionRouter.get(
  "/tarifas-que-no-cuadran",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      res.json({ filas: await tarifasQueNoCuadran(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "tarifas-que-no-cuadran");
    }
  }
);

migracionRouter.post(
  "/tarifas-que-no-cuadran/aceptar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (ids.length === 0) {
        return res.status(400).json({ error: "Hay que elegir cuáles se aceptan." });
      }
      res.json(await aceptarTarifasSugeridas(req.db!, req.auth!.tenantId!, ids));
    } catch (err) {
      fallo(res, err, "tarifas-que-no-cuadran/aceptar");
    }
  }
);

migracionRouter.get(
  "/precios-por-revisar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      res.json({ servicios: await preciosPorRevisar(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      fallo(res, err, "precios-por-revisar");
    }
  }
);

migracionRouter.post(
  "/precios-revisados",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (ids.length === 0) {
        return res.status(400).json({ error: "Hay que elegir cuáles se confirman." });
      }
      res.json({
        confirmados: await confirmarPreciosRevisados(
          req.db!,
          req.auth!.tenantId!,
          ids,
          req.auth!.userId ?? null
        ),
      });
    } catch (err) {
      fallo(res, err, "precios-revisados");
    }
  }
);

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
      // para ofrecer «Deshacer» en el aviso inmediato. Y con él, cuántas
      // aplicaciones de ese cliente siguen esperando mascota, que es lo
      // que la sección 4 pide ofrecer «en el mismo paso».
      res.json({
        ok: true,
        cambioId: r.cambioId,
        pacienteNombre: r.pacienteNombre,
        aplicacionesPorAsignarDelCliente: await cuantasAplicacionesPorAsignar(
          req.db!,
          req.auth!.tenantId!,
          propietarioId
        ),
      });
    } catch (err) {
      fallo(res, err, "asignar-dueno");
    }
  }
);

// =====================================================================
// VACUNAS Y DESPARASITACIONES POR ASIGNAR — secciones 1 y 2 del prompt
// =====================================================================
//
// La cola se resolvía solo para «pacientes por asignar dueño». Esta era
// la otra grande y mostraba `JSON.stringify(candidatos)` sin ningún
// control. Ahora se resuelve acá mismo.
//
// EL PERMISO ES EL DEL ROUTER (`clinica.configurar`), igual que el resto
// de las colas: todo esto vive en Administración y lo hace la misma
// persona en la misma media hora.
// ---------------------------------------------------------------------

migracionRouter.get("/aplicaciones", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    // `todas=1` quita el filtro de antigüedad. Por omisión, 18 meses:
    // son las que alimentan recordatorios.
    const meses = req.query.todas === "1" ? null : undefined;
    res.json({
      ...(await aplicacionesPorAsignar(req.db!, req.auth!.tenantId!, {
        mesesDeAntiguedad: meses,
      })),
      motivos: MOTIVOS_DESCARTE_APLICACION,
    });
  } catch (err) {
    fallo(res, err, "aplicaciones");
  }
});

migracionRouter.get(
  "/clientes-sin-mascota",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const meses = req.query.todas === "1" ? null : undefined;
      res.json({
        clientes: await clientesConAplicacionesYSinMascota(req.db!, req.auth!.tenantId!, {
          mesesDeAntiguedad: meses,
        }),
      });
    } catch (err) {
      fallo(res, err, "clientes-sin-mascota");
    }
  }
);

migracionRouter.post(
  "/aplicaciones/asignar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { pendientes, pacienteId } = req.body as {
      pendientes?: string[];
      pacienteId?: string;
    };
    if (!Array.isArray(pendientes) || pendientes.length === 0) {
      return res.status(400).json({ error: "No hay ninguna aplicación marcada." });
    }
    if (!pacienteId) return res.status(400).json({ error: "Falta la mascota." });

    try {
      // EN BLOQUE EN UNA SOLA TRANSACCIÓN, que es la del request: o se
      // asignan todas las marcadas o ninguna. Media asignación dejaría
      // a la persona sin saber cuáles quedaron.
      const hechas = [];
      for (const pendienteId of pendientes) {
        hechas.push(
          await asignarAplicacion(req.db!, req.auth!.tenantId!, {
            pendienteId,
            pacienteId,
            personaId: req.auth!.userId ?? null,
          })
        );
      }
      res.json({ asignadas: hechas.length, detalle: hechas });
    } catch (err) {
      if (err instanceof AsignacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "aplicaciones/asignar");
    }
  }
);

migracionRouter.post(
  "/aplicaciones/descartar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { pendienteId, motivo, nota } = req.body as {
      pendienteId?: string;
      motivo?: string;
      nota?: string | null;
    };
    if (!pendienteId) return res.status(400).json({ error: "Falta la fila." });
    try {
      await descartarAplicacion(req.db!, req.auth!.tenantId!, {
        pendienteId,
        motivo: motivo as MotivoDescarteAplicacion,
        nota: nota ?? null,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AsignacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "aplicaciones/descartar");
    }
  }
);

migracionRouter.post(
  "/aplicaciones/crear-mascota",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { propietarioId, nombre, especie, sexo, razaId, pendientes, estudios } =
      req.body as {
        propietarioId?: string;
        nombre?: string;
        especie?: string;
        sexo?: string | null;
        razaId?: string | null;
        pendientes?: string[];
        /** Las filas de la cola de estudios, si se crea desde ahí. */
        estudios?: string[];
      };
    if (!propietarioId) return res.status(400).json({ error: "Falta el cliente." });
    try {
      // LA MISMA RUTA PARA LAS DOS COLAS (punto 16): crear la mascota es
      // lo mismo, y el cliente que no tiene ninguna suele tener
      // aplicaciones Y estudios esperando.
      res.json(
        await crearMascotaYAsignar(req.db!, req.auth!.tenantId!, {
          propietarioId,
          nombre: nombre ?? "",
          especie: especie ?? "",
          sexo: sexo ?? null,
          razaId: razaId ?? null,
          pendientes: Array.isArray(pendientes) ? pendientes : [],
          estudios: Array.isArray(estudios) ? estudios : [],
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      if (err instanceof AsignacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "aplicaciones/crear-mascota");
    }
  }
);

// =====================================================================
// ESTUDIOS DE LABORATORIO POR ASIGNAR — punto 16 de la cola
// =====================================================================
//
// LAS MISMAS CUATRO RUTAS QUE LAS APLICACIONES, con los mismos nombres:
// la cola, asignar en bloque, descartar con motivo y el cierre en bloque
// de lo viejo. La pregunta que contestan es la misma y la pantalla es la
// misma, así que la forma de la API también.
//
// EL PERMISO ES EL DEL ROUTER (`clinica.configurar`), como el resto de
// las colas.
// ---------------------------------------------------------------------

migracionRouter.get("/estudios", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const meses = req.query.todas === "1" ? null : undefined;
    res.json({
      ...(await estudiosPorAsignar(req.db!, req.auth!.tenantId!, {
        mesesDeAntiguedad: meses,
      })),
      motivos: MOTIVOS_DESCARTE_ESTUDIO,
    });
  } catch (err) {
    fallo(res, err, "estudios");
  }
});

migracionRouter.post("/estudios/asignar", exigirPermiso("clinica.configurar"), async (req, res) => {
  const { pendientes, pacienteId } = req.body as { pendientes?: string[]; pacienteId?: string };
  if (!Array.isArray(pendientes) || pendientes.length === 0) {
    return res.status(400).json({ error: "No hay ningún estudio marcado." });
  }
  if (!pacienteId) return res.status(400).json({ error: "Falta la mascota." });
  try {
    // EN BLOQUE EN UNA SOLA TRANSACCIÓN, la del request: o se asignan
    // todos los marcados o ninguno.
    const hechos = [];
    for (const pendienteId of pendientes) {
      hechos.push(
        await asignarEstudio(req.db!, req.auth!.tenantId!, {
          pendienteId,
          pacienteId,
          personaId: req.auth!.userId ?? null,
        })
      );
    }
    res.json({ asignados: hechos.length, detalle: hechos });
  } catch (err) {
    if (err instanceof EstudioInvalido) return res.status(400).json({ error: err.message });
    fallo(res, err, "estudios/asignar");
  }
});

migracionRouter.post(
  "/estudios/descartar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { pendienteId, motivo, nota } = req.body as {
      pendienteId?: string;
      motivo?: string;
      nota?: string | null;
    };
    if (!pendienteId) return res.status(400).json({ error: "Falta la fila." });
    try {
      await descartarEstudio(req.db!, req.auth!.tenantId!, {
        pendienteId,
        motivo: motivo as MotivoDescarteEstudio,
        nota: nota ?? null,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof EstudioInvalido) return res.status(400).json({ error: err.message });
      fallo(res, err, "estudios/descartar");
    }
  }
);

/**
 * El cierre en bloque de los estudios viejos.
 *
 * `ensayo: true` SOLO CUENTA y no escribe: la pantalla lo llama primero
 * para poder decir «se van a cerrar 2 359» antes de que alguien
 * confirme. Dos mil filas no tienen «deshacer».
 */
migracionRouter.post(
  "/estudios/cerrar-viejos",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { meses, ensayo } = req.body as { meses?: number; ensayo?: boolean };
    try {
      res.json(
        await cerrarEstudiosViejos(req.db!, req.auth!.tenantId!, {
          mesesDeAntiguedad: Number(meses ?? 18),
          personaId: req.auth!.userId ?? null,
          ensayo: ensayo === true,
        })
      );
    } catch (err) {
      if (err instanceof EstudioInvalido) return res.status(400).json({ error: err.message });
      fallo(res, err, "estudios/cerrar-viejos");
    }
  }
);

/**
 * «Marcar como resuelto» a mano, con su motivo — sección 3.
 *
 * REEMPLAZA a `/pendientes/:id/resolver`, que no guardaba motivo. La
 * ruta vieja se queda: hay pantallas y, sobre todo, filas ya resueltas
 * con ella, y quitarla sin necesidad es romper lo que funciona.
 */
migracionRouter.post(
  "/pendientes/:id/marcar",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const estado = req.body?.estado === "descartado" ? "descartado" : "resuelto";
    try {
      await marcarResueltoAMano(req.db!, req.auth!.tenantId!, {
        pendienteId: req.params.id,
        estado,
        nota: req.body?.nota ?? null,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AsignacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "pendientes/:id/marcar");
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
const subida = subidaEnMemoria({ limits: { fileSize: 8 * 1024 * 1024 } });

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

// --- Servicios sin CABYS, resueltos acá (punto 9 §3) ------------------
//
// LA BÚSQUEDA DE CÓDIGOS NO ESTÁ ACÁ: está en `GET /clinica/cabys`, que
// es donde vive la clasificación del catálogo y no pide el módulo de
// facturación. Esta pantalla usa esa misma búsqueda. Lo que sí es de
// acá es la cola: qué servicios faltan y cerrar sus filas.
migracionRouter.get("/servicios-sin-cabys", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    res.json(await serviciosSinCabys(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "servicios-sin-cabys");
  }
});

migracionRouter.post(
  "/servicios-sin-cabys/clasificar",
  // `clinica.configurar` como el resto de Calidad de datos, y no
  // `catalogo.editar`: esta pantalla es de la migración. Quien la abre
  // está terminando de cargar la clínica.
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    const { pendientes, codigoCabys, codigoTarifaIva } = req.body as {
      pendientes?: string[];
      codigoCabys?: string;
      codigoTarifaIva?: string | null;
    };
    if (!Array.isArray(pendientes) || pendientes.length === 0) {
      return res.status(400).json({ error: "No hay ningún servicio marcado." });
    }
    if (!codigoCabys) return res.status(400).json({ error: "Falta el código CABYS." });
    try {
      res.json(
        await clasificarServicios(req.db!, req.auth!.tenantId!, {
          pendientes,
          codigoCabys,
          codigoTarifaIva: codigoTarifaIva ?? null,
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      if (err instanceof ClasificacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "servicios-sin-cabys/clasificar");
    }
  }
);

migracionRouter.post(
  "/servicios-sin-cabys/cerrar-hechos",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      res.json({
        cerrados: await cerrarYaClasificados(
          req.db!,
          req.auth!.tenantId!,
          req.auth!.userId ?? null
        ),
      });
    } catch (err) {
      fallo(res, err, "servicios-sin-cabys/cerrar-hechos");
    }
  }
);
