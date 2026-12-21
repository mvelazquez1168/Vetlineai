import { Request, Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso } from "../permisos";
import {
  agregarNota,
  lineaDeInteracciones,
  tiposDeEvento,
} from "../crm/interacciones";
import {
  Canal,
  consentimientosDe,
  guardarPoliticas,
  guardarPreferencias,
  historialDe,
  politicas,
  preferenciasDe,
  puedeEnviar,
  registrarConsentimiento,
} from "../crm/consentimientos";
import { recibirRespuesta } from "../crm/mensajeria";
import {
  clientesDuplicadosDeLaClinica,
  descartarPar,
  gruposDeClientesDuplicados,
  pacientesParecidos,
} from "../crm/duplicados";
import {
  deshacerUnificacion,
  ReversaImposible,
  unificacionesHechas,
  unificarClientes,
  unificarPacientes,
  UnificacionImposible,
} from "../crm/unificar";

// ---------------------------------------------------------------------
// API DEL CRM (prompt 03).
//
// LA LECTURA ES PARA TODO EL PERSONAL: la recepción necesita la línea de
// tiempo de un cliente para atender el teléfono, y los consentimientos
// para saber si puede escribirle. El detalle clínico de un evento se
// tapa según quién mira — eso lo decide `lineaDeInteracciones`, no esta
// ruta.
//
// LA ESCRITURA DE CONSENTIMIENTOS también es de la recepción: es quien
// atiende al cliente cuando dice "no me manden más promociones". Las
// POLÍTICAS de la clínica —el tope, la franja, la ventana— son del
// administrador: son una decisión del negocio.
// ---------------------------------------------------------------------

export const crmRouter = Router();

crmRouter.use(authenticate, withTenantClient);

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  console.error(donde, err);
  res.status(400).json({ error: mensaje });
}

crmRouter.get("/tipos-evento", async (req, res) => {
  try {
    res.json({ tipos: await tiposDeEvento(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /crm/tipos-evento");
  }
});

/**
 * La línea de tiempo de un cliente, con sus filtros.
 *
 * `puedeVerClinico` sale del rol de quien pregunta, nunca de un
 * parámetro: si el filtro viniera del navegador, cualquiera podría pedir
 * el detalle clínico agregando algo a la URL.
 */
crmRouter.get("/clientes/:id/linea", async (req, res) => {
  try {
    res.json({
      eventos: await lineaDeInteracciones(
        req.db!,
        {
          propietarioId: req.params.id,
          tipos: req.query.tipos ? String(req.query.tipos).split(",") : undefined,
          modulo: (req.query.modulo as string) || undefined,
          pacienteId: (req.query.paciente as string) || undefined,
          desde: (req.query.desde as string) || undefined,
          hasta: (req.query.hasta as string) || undefined,
        },
        !!req.auth!.esMedico
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /crm/clientes/:id/linea");
  }
});

crmRouter.get("/pacientes/:id/linea", async (req, res) => {
  try {
    res.json({
      eventos: await lineaDeInteracciones(
        req.db!,
        { pacienteId: req.params.id },
        !!req.auth!.esMedico
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /crm/pacientes/:id/linea");
  }
});

crmRouter.post("/clientes/:id/notas", async (req, res) => {
  try {
    const id = await agregarNota(req.db!, req.auth!.tenantId!, {
      propietarioId: req.params.id,
      pacienteId: req.body.pacienteId,
      texto: String(req.body.texto ?? ""),
      personaId: req.auth!.userId,
    });
    res.status(201).json({ id });
  } catch (err) {
    fallo(res, err, "POST /crm/clientes/:id/notas");
  }
});

crmRouter.get("/clientes/:id/consentimientos", async (req, res) => {
  try {
    res.json({
      consentimientos: await consentimientosDe(req.db!, req.params.id),
      historial: await historialDe(req.db!, req.params.id),
      preferencias: await preferenciasDe(req.db!, req.params.id),
      politicas: await politicas(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    fallo(res, err, "GET /crm/clientes/:id/consentimientos");
  }
});

crmRouter.put("/clientes/:id/consentimientos", async (req, res) => {
  try {
    const r = await registrarConsentimiento(req.db!, req.auth!.tenantId!, {
      propietarioId: req.params.id,
      canal: req.body.canal as Canal,
      finalidad: req.body.finalidad,
      otorgado: !!req.body.otorgado,
      // Desde la pantalla, la fuente es siempre la recepción: quien lo
      // marca es alguien de la clínica atendiendo al cliente. Las otras
      // fuentes las pone el código que corresponde (el registro, la
      // respuesta del cliente, la importación).
      fuente: "recepcion",
      personaId: req.auth!.userId,
      nota: req.body.nota,
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "PUT /crm/clientes/:id/consentimientos");
  }
});

crmRouter.put("/clientes/:id/preferencias", async (req, res) => {
  try {
    await guardarPreferencias(req.db!, req.auth!.tenantId!, req.params.id, {
      canalPreferido: req.body.canalPreferido || null,
      horaDesde: req.body.horaDesde || null,
      horaHasta: req.body.horaHasta || null,
    });
    res.json({ guardado: true });
  } catch (err) {
    fallo(res, err, "PUT /crm/clientes/:id/preferencias");
  }
});

/**
 * ¿Se le puede escribir? Es la misma pregunta que hace el código antes
 * de enviar, expuesta para que la pantalla pueda explicarlo ANTES de que
 * alguien escriba un mensaje que no va a salir.
 */
crmRouter.get("/clientes/:id/puede-enviar", async (req, res) => {
  try {
    res.json(
      await puedeEnviar(req.db!, {
        tenantId: req.auth!.tenantId!,
        propietarioId: req.params.id,
        pacienteId: (req.query.paciente as string) || null,
        canal: (req.query.canal as Canal) || undefined,
        finalidad: (req.query.finalidad as "salud" | "promociones") || "salud",
        tipo: (req.query.tipo as string) || "consulta_manual",
      })
    );
  } catch (err) {
    fallo(res, err, "GET /crm/clientes/:id/puede-enviar");
  }
});

// ---------------------------------------------------------------------
// LOS DUPLICADOS Y SU FUSIÓN — anexo 07-03, B1.
//
// MIRAR ES DE TODO EL PERSONAL; FUSIONAR ES DEL ADMINISTRADOR. La
// recepción es la que ve el duplicado («este señor ya vino, pero no me
// aparece su perro») y tiene que poder reportarlo; la fusión mueve
// historia clínica y plata de una ficha a otra y no se deshace con un
// botón, así que la confirma quien responde por la clínica.
// ---------------------------------------------------------------------
crmRouter.get("/duplicados/clientes", async (req, res) => {
  try {
    res.json({ pares: await clientesDuplicadosDeLaClinica(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /crm/duplicados/clientes");
  }
});

crmRouter.get("/duplicados/pacientes", async (req, res) => {
  try {
    res.json({
      grupos: await pacientesParecidos(req.db!, {
        propietarioId: (req.query.propietario as string) || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /crm/duplicados/pacientes");
  }
});

crmRouter.get("/unificaciones", async (req, res) => {
  try {
    res.json({ unificaciones: await unificacionesHechas(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /crm/unificaciones");
  }
});

/**
 * La fusión. Una transacción, la de la request: si algo falla a mitad de
 * camino —un conflicto de unicidad que no previmos, una FK nueva— no
 * queda media ficha movida.
 */
/**
 * «NO SON LA MISMA PERSONA» — cola C, punto 18.
 *
 * DESCARTAR ES DE QUIEN MIRA, NO DEL ADMINISTRADOR, y es a proposito:
 * la recepcion es la que sabe que el senor Jimenez del telefono 8888 es
 * el papa y el del 8889 es el hijo. Decir «estos dos no» no mueve ni un
 * dato: solo saca una sugerencia equivocada de la lista, y es deshacible
 * borrando la fila. Fusionar, que si mueve historia y plata, sigue
 * pidiendo `cliente.unificar`.
 */
crmRouter.post("/duplicados/:entidad/descartar", async (req, res) => {
  const entidad = req.params.entidad;
  if (entidad !== "clientes" && entidad !== "pacientes") {
    return res.status(404).json({ error: "Se descartan pares de clientes o de pacientes." });
  }
  const { ids, motivo } = req.body as { ids?: string[]; motivo?: string };
  if (!Array.isArray(ids) || ids.length < 2) {
    return res.status(400).json({ error: "Hacen falta al menos dos fichas." });
  }
  try {
    const n = await descartarPar(
      req.db!,
      req.auth!.tenantId!,
      entidad === "clientes" ? "propietario" : "paciente",
      ids,
      req.auth!.userId ?? null,
      motivo ?? null
    );
    res.json({ descartados: n });
  } catch (err) {
    fallo(res, err, "POST /crm/duplicados/:entidad/descartar");
  }
});

crmRouter.post("/unificar/:entidad", exigirPermiso("cliente.unificar"), async (req, res) => {
  const entidad = req.params.entidad;
  if (entidad !== "clientes" && entidad !== "pacientes") {
    return res.status(404).json({ error: "Se unifican clientes o pacientes." });
  }
  const { sobrevivienteId, absorbidoId, elegido } = req.body as {
    sobrevivienteId?: string;
    absorbidoId?: string;
    elegido?: Record<string, unknown>;
  };
  if (!sobrevivienteId || !absorbidoId) {
    return res.status(400).json({ error: "Faltan las dos fichas." });
  }
  try {
    const unificar = entidad === "clientes" ? unificarClientes : unificarPacientes;
    const resultado = await unificar(req.db!, req.auth!.tenantId!, {
      sobrevivienteId,
      absorbidoId,
      elegido,
      personaId: req.auth!.userId,
    });
    res.json(resultado);
  } catch (err) {
    // NO SE PUEDE Y HAY UN MOTIVO EN CASTELLANO: el 409 lo distingue de
    // un error nuestro, y la pantalla muestra el texto tal cual porque
    // dice qué hacer antes de reintentar (cerrar un crédito, unificar
    // primero los clientes).
    if (err instanceof UnificacionImposible) {
      return res.status(409).json({ error: err.message });
    }
    fallo(res, err, "POST /crm/unificar");
  }
});

/**
 * LOS GRUPOS, que es como se revisa de verdad — Miguel, 15/12 20:51.
 *
 * Un nombre con 17 fichas son 136 pares para una sola decisión, así que
 * «¿qué hay para limpiar en toda la clínica?» se contesta por grupos.
 *
 * CORRECCIÓN DEL 16/12: acá decía que `/duplicados/clientes` «lo usa el
 * aviso del alta». No es cierto y no lo era: el aviso del alta sale del
 * 409 de `POST /propietarios`, que llama a la función directamente. Con
 * la pantalla de grupos ya enchufada, esa ruta se quedó sin un solo
 * consumidor. Queda anotada para borrarla —no se borra en la misma
 * noche en que se cambió la pantalla.
 */
crmRouter.get("/duplicados/clientes/grupos", async (req, res) => {
  try {
    const limite = Number(req.query.limite ?? 200);
    res.json(await gruposDeClientesDuplicados(req.db!, { limite }));
  } catch (err) {
    fallo(res, err, "GET /crm/duplicados/clientes/grupos");
  }
});

/**
 * UNIR UN GRUPO ENTERO, una ficha por vez.
 *
 * El grupo se resuelve absorbiendo las demás **contra la que queda**, no
 * en cadena: si se uniera B→C y después C→A, la ficha B terminaría
 * apuntando a una ficha oculta y la reversa tendría que desarmar un
 * árbol. Todas apuntan a la sobreviviente.
 *
 * Es UNA transacción —la de la request—: si la tercera falla, no queda
 * medio grupo unido.
 */
crmRouter.post(
  "/duplicados/clientes/unir-grupo",
  exigirPermiso("cliente.unificar"),
  async (req, res) => {
    const { sobrevivienteId, absorbidosIds, elegido } = req.body as {
      sobrevivienteId?: string;
      absorbidosIds?: string[];
      elegido?: Record<string, unknown>;
    };
    if (!sobrevivienteId || !Array.isArray(absorbidosIds) || absorbidosIds.length === 0) {
      return res.status(400).json({ error: "Falta la ficha que queda o las que se absorben." });
    }
    if (absorbidosIds.includes(sobrevivienteId)) {
      return res.status(400).json({ error: "La ficha que queda no puede absorberse a sí misma." });
    }
    try {
      const hechas = [];
      for (const absorbidoId of absorbidosIds) {
        hechas.push(
          await unificarClientes(req.db!, req.auth!.tenantId!, {
            sobrevivienteId,
            absorbidoId,
            // LO ELEGIDO SE APLICA UNA SOLA VEZ, en la primera: en las
            // siguientes el valor ya está puesto y volver a escribirlo
            // guardaría en la auditoría un «antes» que ya es el «después».
            elegido: hechas.length === 0 ? elegido : undefined,
            personaId: req.auth!.userId,
          })
        );
      }
      res.json({ unidas: hechas.length, detalle: hechas });
    } catch (err) {
      if (err instanceof UnificacionImposible) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "POST /crm/duplicados/clientes/unir-grupo");
    }
  }
);

/**
 * DESHACER. Miguel lo pidió junto con la auditoría, y es la contracara de
 * que las propuestas se armen con el nombre: equivocarse va a pasar.
 */
crmRouter.post("/unificaciones/:id/deshacer", exigirPermiso("cliente.unificar"), async (req, res) => {
  try {
    const r = await deshacerUnificacion(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId ?? null
    );
    res.json(r);
  } catch (err) {
    if (err instanceof ReversaImposible) {
      return res.status(409).json({ error: err.message });
    }
    fallo(res, err, "POST /crm/unificaciones/:id/deshacer");
  }
});

crmRouter.get("/politicas", async (req, res) => {
  try {
    res.json(await politicas(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "GET /crm/politicas");
  }
});

crmRouter.put("/politicas", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    await guardarPoliticas(req.db!, req.auth!.tenantId!, req.body);
    res.json(await politicas(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "PUT /crm/politicas");
  }
});

/**
 * La entrada de respuestas del cliente.
 *
 * Hoy la usa el proveedor SIMULADO y la pantalla de prueba. Cuando
 * Converza se conecte, va a entrar por acá con su firma: el contrato
 * está en `docs/crm/contrato-mensajeria.md`, y el CRM no cambia.
 */
crmRouter.post("/respuestas", async (req, res) => {
  try {
    res.status(201).json(
      await recibirRespuesta(req.db!, req.auth!.tenantId!, {
        canal: (req.body.canal as Canal) ?? "whatsapp",
        remitente: String(req.body.remitente ?? ""),
        texto: String(req.body.texto ?? ""),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /crm/respuestas");
  }
});
