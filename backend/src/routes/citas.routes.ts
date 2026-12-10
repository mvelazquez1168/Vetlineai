import { Request, Response, Router } from "express";
import { reservaDeLaCita, reservarAlAgendar } from "../fidelizacion/reservaDeSesion";
import { soloPersonalDeLaClinica, tienePermiso } from "../permisos";
import { authenticate, withTenantClient } from "../middleware/auth";
import {
  CitaNoDisponible,
  CitaNoEncontrada,
  CrearCitaInput,
  TransicionInvalida,
  borrarCita,
  cambiarEstadoDeCita,
  crearCita,
  moverCita,
  vincularCasoACita,
} from "../agenda/citas";
import { huecosLibres, sePuedeCitar } from "../agenda/disponibilidad";
import { fechaHoyEnZona, horaAhoraEnZona, zonaDeLaClinica } from "../fecha";

// ---------------------------------------------------------------------
// Citas — SOLO HTTP. El dominio vive en `agenda/citas.ts`, que es el
// único punto que escribe en la tabla (prompt 05, §0): hasta este
// prompt, seis archivos escribían en `citas` y solo este tenía la tabla
// de transiciones válidas.
//
// Lo que queda acá es lo que es de HTTP y no del dominio: leer el
// cuerpo, resolver el permiso de sobrecarga, y traducir los errores del
// dominio a códigos de respuesta.
// ---------------------------------------------------------------------
export const citasRouter = Router();

// ESTO SE PERDIÓ EN EL COMMIT 75ca2a9 («05 parcial») AL ADELGAZAR EL
// ARCHIVO, y dejó la agenda entera caída: sin `withTenantClient` no hay
// `req.db`, así que toda llamada a /api/citas moría con
// «Cannot read properties of undefined (reading 'query')» —el
// TypeError del punto 7—, y sin `authenticate` además entraba sin
// sesión. Dos líneas, el módulo completo.
//
// Por eso `app.ts` ahora comprueba al arrancar que todo router con
// rutas privadas tenga su `authenticate` (ver `verificar_rutas_unicas`
// y la guarda de arranque): un olvido de dos líneas no puede volver a
// costar un módulo.
citasRouter.use(authenticate, withTenantClient);

citasRouter.use(soloPersonalDeLaClinica());


/**
 * LA SOBRECARGA EXPLÍCITA (prompt 05, §1).
 *
 * El permiso pasó de llamarse `agenda.fuera_de_horario` a
 * `agenda.sobrecarga` (migración 166) porque ya no cubre solo el
 * horario: también una sala ocupada, un equipo ocupado y un evento del
 * calendario del médico. El cuerpo sigue mandando
 * `forzarFueraDeHorario` para no romper el cliente del 04.
 */
export function autorizarFueraDeHorario(
  req: Request,
  body: CrearCitaInput
): { estado: number; cuerpo: Record<string, unknown> } | null {
  const forzar = (req.body as { forzarFueraDeHorario?: { motivo?: string } })
    .forzarFueraDeHorario;
  if (!forzar) return null;
  if (!tienePermiso(req, "agenda.sobrecarga")) {
    return {
      estado: 403,
      cuerpo: {
        error:
          "No tiene permiso para sobrecargar la agenda (citar fuera de horario, en un bloqueo o con un recurso ocupado). Pídaselo a un administrador.",
        permisoFaltante: "agenda.sobrecarga",
      },
    };
  }
  if (!forzar.motivo?.trim()) {
    return {
      estado: 400,
      cuerpo: { error: "Para sobrecargar la agenda hace falta el motivo: queda registrado." },
    };
  }
  body.fueraDeHorario = {
    autorizadoPor: req.auth!.userId,
    motivo: forzar.motivo.trim(),
  };
  return null;
}

/**
 * UNA CITA NUEVA NO SE AGENDA EN EL PASADO — punto 7 del paquete de la
 * noche del 2026-11-27.
 *
 * El defecto reportado: el modal proponía el 24/11/2026, que ya había
 * pasado. Agendar «para ayer» no es una cita, es un registro de algo que
 * ya ocurrió, y las dos cosas son legítimas pero no son la misma: una
 * cita pasada dispara recordatorios que no tienen sentido y entra en los
 * indicadores de ocupación futura.
 *
 * LA HORA ES LA DE LA CLÍNICA, no la del servidor. Es el defecto que ya
 * se corrigió en veinte sitios el 2026-11-27: con UTC, una cita de las
 * 17:00 en Costa Rica está «en el pasado» a las 23:00 UTC del mismo día.
 *
 * SE PERMITE CON LA MISMA LLAVE que sobrecargar la agenda
 * (`agenda.sobrecarga`) y por el mismo camino: `forzarFueraDeHorario`
 * con su motivo. No se inventa un permiso nuevo —es la misma clase de
 * excepción, «sé lo que hago y queda registrado»— y así el motivo
 * también queda escrito en la cita.
 */
export async function rechazarSiEstaEnElPasado(
  req: Request,
  body: CrearCitaInput
): Promise<{ estado: number; cuerpo: Record<string, unknown> } | null> {
  // Si ya viene autorizada, no hay nada que mirar: `autorizarFueraDeHorario`
  // corre antes y ya validó el permiso y el motivo.
  if (body.fueraDeHorario) return null;

  const zona = await zonaDeLaClinica(req.db!, req.auth!.tenantId!);
  const hoy = fechaHoyEnZona(zona);
  const ahora = horaAhoraEnZona(zona);
  const enElPasado =
    body.fecha < hoy || (body.fecha === hoy && body.horaInicio.slice(0, 5) < ahora.slice(0, 5));
  if (!enElPasado) return null;

  return {
    estado: 409,
    cuerpo: {
      error:
        body.fecha < hoy
          ? `Esa fecha ya pasó (hoy es ${hoy} en la clínica).`
          : `Esa hora ya pasó (en la clínica son las ${ahora.slice(0, 5)}).`,
      // La pantalla distingue este 409 de los otros por esta marca, y
      // ofrece «Registrar una cita ya ocurrida» en vez de proponer otro
      // horario: proponer horario para algo que ya pasó no ayuda.
      enElPasado: true,
      hoyEnLaClinica: hoy,
      ahoraEnLaClinica: ahora.slice(0, 5),
      puedeRegistrarla: tienePermiso(req, "agenda.sobrecarga"),
    },
  };
}

/**
 * EL 409 DE «NO SE PUEDE AGENDAR AHÍ»: no es un error del sistema, es
 * una pregunta.
 *
 * Lleva el motivo, el nivel que lo frenó, con qué choca, **los tres
 * huecos más cercanos** y si quien está mirando puede sobrecargar. Un
 * «no» sin alternativa obliga a la recepción a adivinar con el cliente
 * al teléfono.
 */
export function responderNoDisponible(req: Request, res: Response, err: CitaNoDisponible) {
  return res.status(409).json({
    error: err.message,
    fueraDeHorario: true,
    nivel: err.veredicto.nivel,
    bloquesDelDia: err.veredicto.bloquesDelDia,
    choques: err.veredicto.choques,
    huecos: err.veredicto.huecos,
    puedeForzar: tienePermiso(req, "agenda.sobrecarga"),
  });
}

// ---------------------------------------------------------------------
// GET /api/citas?desde=&hasta=&medico_id=&estado=&paciente_id=
// ---------------------------------------------------------------------
citasRouter.get("/", async (req, res) => {
  try {
    const { desde, hasta, medico_id, estado, paciente_id } = req.query as Record<string, string | undefined>;
    const condiciones: string[] = [];
    const valores: any[] = [];

    if (desde) {
      valores.push(desde);
      condiciones.push(`c.fecha >= $${valores.length}`);
    }
    if (hasta) {
      valores.push(hasta);
      condiciones.push(`c.fecha <= $${valores.length}`);
    }
    if (medico_id) {
      valores.push(medico_id);
      condiciones.push(`c.medico_id = $${valores.length}`);
    }
    if (estado) {
      valores.push(estado);
      condiciones.push(`c.estado = $${valores.length}`);
    }
    // Reporte de atenciones / wizard "Nuevo Caso" — filtro para "citas de
    // hoy de este paciente" al elegir una cita existente para vincular.
    if (paciente_id) {
      valores.push(paciente_id);
      condiciones.push(`c.paciente_id = $${valores.length}`);
    }
    // UNA CITA SOLA, POR SU ID.
    //
    // Es un filtro de esta lista y no un `/citas/:id` aparte a
    // propósito: la consulta, sus JOIN y la forma de la fila ya están
    // escritos acá, y un endpoint propio sería la segunda forma de
    // devolver una cita —con el riesgo de que un día devuelvan campos
    // distintos—.
    //
    // Lo necesita «/agenda?cita=<id>», el destino del «Ver →» de la
    // lista de inasistencias de Reportes: sin esto hay que saber el día
    // de antemano, y quien llega desde ahí no lo sabe.
    if (typeof req.query.id === "string" && req.query.id) {
      valores.push(req.query.id);
      condiciones.push(`c.id = $${valores.length}`);
    }

    // FILTRO POR EQUIPO (punto 6). El filtro por sala ya existía; este
    // es el que responde «¿cómo viene la ocupación del ultrasonido?»,
    // que es la pregunta por la que se compró el ultrasonido.
    if (typeof req.query.equipo_id === "string" && req.query.equipo_id) {
      valores.push(req.query.equipo_id);
      condiciones.push(
        `EXISTS (SELECT 1 FROM cita_equipos ce
                  WHERE ce.cita_id = c.id AND ce.equipo_id = $${valores.length})`
      );
    }

    const where = condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : "";
    const result = await req.db!.query(
      `SELECT c.*, p.nombre AS paciente_nombre, p.especie,
              -- LA FOTO DE LA MASCOTA EN LA AGENDA. La misma función
              -- que la ficha: quien ve la agenda reconoce al perro
              -- antes que al nombre.
              foto_url_paciente(p.id, p.foto_clave, p.foto_actualizada_en) AS paciente_foto_url,
              -- El id del dueño, además del nombre: el detalle de la
              -- cita necesita preguntar por dónde se le puede avisar
              -- (anexo 07-03, B4), y con el nombre no se puede.
              prop.id AS propietario_id, prop.nombre AS propietario_nombre,
              m.nombre AS medico_nombre, s.nombre AS sala_nombre,
              -- LOS EQUIPOS RESERVADOS (punto 6 del paquete de la noche
              -- del 2026-11-27). La cita los ocupaba desde que existe
              -- «cita_equipos», pero nunca los devolvía: el panel de
              -- detalle decía la sala y no decía qué equipo quedó
              -- tomado, así que la ocupación del ecógrafo solo se podía
              -- averiguar entrando a editar la cita.
              COALESCE(
                (SELECT array_agg(e.nombre ORDER BY e.nombre)
                   FROM cita_equipos ce
                   JOIN agenda_equipos e ON e.id = ce.equipo_id
                  WHERE ce.cita_id = c.id),
                ARRAY[]::text[]
              ) AS equipo_nombres,
              COALESCE(
                (SELECT array_agg(ce.equipo_id::text ORDER BY ce.equipo_id)
                   FROM cita_equipos ce WHERE ce.cita_id = c.id),
                ARRAY[]::text[]
              ) AS equipo_ids,
              -- EL TIPO DE CITA CON SU COLOR Y SU LÍNEA (prompt 05, §2).
              -- La agenda pinta por tipo de cita y el color lo elige la
              -- clínica en «Tipos de cita»; sin esto, el color se
              -- configuraba y la agenda seguía pintando por médico, que
              -- es el mismo defecto que el margen entre citas que se
              -- guardaba y nadie leía.
              tc.nombre AS tipo_cita_nombre, tc.color AS tipo_cita_color,
              tc.linea_negocio AS tipo_cita_linea
       FROM citas c
       JOIN pacientes p ON p.id = c.paciente_id
       JOIN propietarios prop ON prop.id = p.propietario_id
       JOIN personas m ON m.id = c.medico_id
       LEFT JOIN salas s ON s.id = c.sala_id
       LEFT JOIN tipos_cita tc ON tc.id = c.tipo_cita_id
       ${where}
       ORDER BY c.fecha ASC, c.hora_inicio ASC`,
      valores
    );
    res.json({ citas: result.rows });
  } catch (err) {
    console.error("GET /citas", err);
    res.status(500).json({ error: "Error al listar las citas." });
  }
});

// ---------------------------------------------------------------------
// LAS PREFERENCIAS DE LA AGENDA (prompt 05, §2): «filtros guardados por
// usuario».
//
// SON DE LA PERSONA, no de la clínica: por eso la clave de
// `agenda_preferencias` es `persona_id` y estas dos rutas no reciben
// ninguno. Que la recepción esconda a un médico de su vista no puede
// cambiarle la vista al médico.
//
// El contenido es un `jsonb` opaco a propósito —vista, agrupación, qué
// médicos, qué salas, qué tipos—: la pantalla va a sumar filtros y no
// queremos una migración por filtro. Lo que el backend garantiza es que
// sea un objeto y que no crezca sin límite.
// ---------------------------------------------------------------------
citasRouter.get("/agenda/preferencias", async (req, res) => {
  const r = await req.db!.query<{ filtros: unknown }>(
    `SELECT filtros FROM agenda_preferencias WHERE persona_id = $1`,
    [req.auth!.userId]
  );
  res.json({ filtros: r.rows[0]?.filtros ?? {} });
});

citasRouter.put("/agenda/preferencias", async (req, res) => {
  const filtros = (req.body ?? {}).filtros;
  if (typeof filtros !== "object" || filtros === null || Array.isArray(filtros)) {
    return res.status(400).json({ error: "Las preferencias tienen que ser un objeto." });
  }
  // UN TOPE. Sin él, esto es un lugar donde cualquiera con sesión puede
  // escribir lo que quiera y todo lo que quiera.
  if (JSON.stringify(filtros).length > 4000) {
    return res.status(400).json({ error: "Las preferencias son demasiado grandes." });
  }
  await req.db!.query(
    `INSERT INTO agenda_preferencias (persona_id, tenant_id, filtros)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (persona_id) DO UPDATE
       SET filtros = EXCLUDED.filtros, actualizado_en = now()`,
    [req.auth!.userId, req.auth!.tenantId, JSON.stringify(filtros)]
  );
  res.json({ filtros });
});

// ---------------------------------------------------------------------
// POST /api/citas — nunca bloquea por conflicto, solo informa.
// ---------------------------------------------------------------------
citasRouter.post("/", async (req, res) => {
  const body = req.body as CrearCitaInput;
  if (!body.pacienteId || !body.medicoId || !body.fecha || !body.horaInicio || !body.duracionMinutos) {
    return res.status(400).json({ error: "Faltan pacienteId, medicoId, fecha, horaInicio o duracionMinutos." });
  }

  const rechazo = autorizarFueraDeHorario(req, body);
  if (rechazo) return res.status(rechazo.estado).json(rechazo.cuerpo);

  // SOLO AL CREAR. Editar una cita que ya pasó es normal —marcarla como
  // no presentada, corregir el motivo—, y bloquearlo rompería el trabajo
  // del día siguiente.
  const enElPasado = await rechazarSiEstaEnElPasado(req, body);
  if (enElPasado) return res.status(enElPasado.estado).json(enElPasado.cuerpo);

  try {
    const { cita, conflictos } = await crearCita(req.db!, req.auth!.tenantId!, body);
    // LA SESION DEL PAQUETE SE RESERVA ACA (revision de la tarde del
    // 2026-11-30, §5). No falla si no hay paquete: agendar es el trabajo
    // principal y no se bloquea por un beneficio.
    const reserva = await reservarAlAgendar(
      req.db!,
      req.auth!.tenantId!,
      (cita as { id: string }).id
    ).catch(() => null);
    res.status(201).json({ cita, conflictos, reserva });
  } catch (err) {
    if (err instanceof CitaNoDisponible) return responderNoDisponible(req, res, err);
    console.error("POST /citas", err);
    res.status(500).json({ error: "Error al crear la cita." });
  }
});

// ---------------------------------------------------------------------
// PUT /api/citas/:id — reprogramar/editar, misma detección de conflictos.
// ---------------------------------------------------------------------
citasRouter.put("/:id", async (req, res) => {
  const body = req.body as CrearCitaInput;
  if (!body.pacienteId || !body.medicoId || !body.fecha || !body.horaInicio || !body.duracionMinutos) {
    return res.status(400).json({ error: "Faltan pacienteId, medicoId, fecha, horaInicio o duracionMinutos." });
  }

  const rechazo = autorizarFueraDeHorario(req, body);
  if (rechazo) return res.status(rechazo.estado).json(rechazo.cuerpo);

  try {
    const { cita, conflictos } = await moverCita(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      body,
      req.auth!.userId
    );
    res.json({ cita, conflictos });
  } catch (err) {
    if (err instanceof CitaNoDisponible) return responderNoDisponible(req, res, err);
    if (err instanceof CitaNoEncontrada) return res.status(404).json({ error: err.message });
    console.error("PUT /citas/:id", err);
    res.status(500).json({ error: "Error al editar la cita." });
  }
});

// ---------------------------------------------------------------------
// GET /api/citas/:id/paquete — si el servicio de esta cita sale de un
// paquete del cliente (15b, A4).
//
// FALTABA ESTO Y NADA MÁS. `reservaDeLaCita` estaba construida y no
// tenía un solo lector: la reserva se anunciaba al agendar, en un toast
// que se va, y después no había dónde verla. Quien atendía el teléfono
// al día siguiente no podía contestar «¿esta cita me la cubre el
// paquete?» sin entrar a la ficha del cliente.
//
// Es un endpoint aparte y no una columna del listado a propósito: son
// cuatro joins por cita, y el calendario de una semana trae ciento
// veinte. Se pide cuando alguien abre UNA cita.
// ---------------------------------------------------------------------
citasRouter.get("/:id/paquete", async (req, res) => {
  try {
    res.json({ reserva: await reservaDeLaCita(req.db!, req.params.id) });
  } catch (err) {
    console.error("GET /citas/:id/paquete", err);
    res.status(500).json({ error: "Error al consultar el paquete de la cita." });
  }
});

// ---------------------------------------------------------------------
// PATCH /api/citas/:id/estado
// ---------------------------------------------------------------------
citasRouter.patch("/:id/estado", async (req, res) => {
  const { estado: nuevoEstado, motivoCancelacion, casoId } = req.body as {
    estado?: string;
    motivoCancelacion?: string;
    casoId?: string;
  };
  if (!nuevoEstado) {
    return res.status(400).json({ error: "Falta el nuevo estado." });
  }

  try {
    const { cita } = await cambiarEstadoDeCita(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      nuevoEstado,
      { quien: req.auth!.userId, motivoCancelacion, casoId }
    );
    res.json({ cita });
  } catch (err) {
    if (err instanceof CitaNoEncontrada) return res.status(404).json({ error: err.message });
    if (err instanceof TransicionInvalida) return res.status(400).json({ error: err.message });
    console.error("PATCH /citas/:id/estado", err);
    res.status(500).json({ error: "Error al cambiar el estado de la cita." });
  }
});

// ---------------------------------------------------------------------
// PATCH /api/citas/:id/caso — vincula una cita ya agendada a un caso.
//
// Punto de entrada de la rama "elegir cita de hoy" del wizard de "Nuevo
// Caso" (PATCH /:id/estado también puede escribir caso_id vía COALESCE,
// pero exige además una transición de estado válida — acá el único
// propósito es el vínculo). Nunca pisa un vínculo existente: si la cita
// ya tiene caso_id, se rechaza en vez de reemplazarlo en silencio.
// ---------------------------------------------------------------------
citasRouter.patch("/:id/caso", async (req, res) => {
  const { casoId } = req.body as { casoId?: string };
  if (!casoId) {
    return res.status(400).json({ error: "Falta casoId." });
  }

  try {
    const r = await vincularCasoACita(req.db!, req.params.id, casoId);
    if (r.yaTeniaOtro) {
      return res.status(409).json({ error: "Esta cita ya está vinculada a otro caso." });
    }
    res.json({ cita: { id: req.params.id, caso_id: casoId } });
  } catch (err) {
    if (err instanceof CitaNoEncontrada) return res.status(404).json({ error: err.message });
    console.error("PATCH /citas/:id/caso", err);
    res.status(500).json({ error: "Error al vincular la cita al caso." });
  }
});

// ---------------------------------------------------------------------
// DELETE /api/citas/:id — solo citas que todavía no arrancaron.
//
// prompt_code_notificaciones_pendientes.md, C2 — el borrado en duro deja
// al tutor esperando un turno que ya no existe si no se avisa acá
// también. Se manda el mismo aviso de cancelación ANTES de borrar (los
// datos del paciente/propietario todavía tienen que estar disponibles).
//
// notificaciones.cita_id no tiene ON DELETE CASCADE (a propósito: una
// notificación ya enviada es historia, no debería desaparecer porque la
// cita se borró) — pero SÍ bloqueaba el DELETE con una violación de FK
// en cuanto la cita tenía alguna notificación previa (la confirmación de
// C1, como mínimo, existe siempre desde que se agenda). Se desvincula
// (cita_id = NULL) antes de borrar, no se elimina la notificación.
//
// Nota aparte, señalada al usuario y NO resuelta en este prompt: borrar
// en duro una cita destruye el historial de quién la canceló y por qué
// (motivo_cancelacion no se completa acá). Convertir este DELETE en una
// cancelación sería una decisión de diseño aparte.
// ---------------------------------------------------------------------
citasRouter.delete("/:id", async (req, res) => {
  try {
    await borrarCita(req.db!, req.auth!.tenantId!, req.params.id);
    res.status(204).send();
  } catch (err) {
    if (err instanceof CitaNoEncontrada) return res.status(404).json({ error: err.message });
    if (err instanceof TransicionInvalida) return res.status(400).json({ error: err.message });
    console.error("DELETE /citas/:id", err);
    res.status(500).json({ error: "Error al borrar la cita." });
  }
});

// ---------------------------------------------------------------------
// GET /api/citas/disponibilidad — «¿se puede citar esto?», sin escribir
// nada (punto 6 del paquete de la noche del 2026-11-27).
//
// POR QUÉ HACÍA FALTA. El modal de cita avisaba de conflictos ANTES de
// guardar, y para eso RE-DERIVABA el solapamiento en el navegador: se
// traía las citas del día y comparaba horas a mano. Funcionaba para el
// médico y la sala, y no podía funcionar para los equipos —que se
// cuentan, porque puede haber dos ecógrafos—, así que agregarles el
// chequeo ahí habría sido una tercera copia de la misma regla.
//
// Esta ruta devuelve el veredicto de `sePuedeCitar`, que es LA MISMA
// función que decide al guardar: el motivo en castellano, con qué choca
// y los huecos más cercanos. Así la pantalla deja de tener su propia
// idea de qué es un conflicto.
//
// NO ESCRIBE NADA y no bloquea nada: la agenda de esta clínica informa,
// no impide (prompt 05). Quien agenda decide.
// ---------------------------------------------------------------------
citasRouter.get("/disponibilidad", async (req, res) => {
  const { fecha, horaInicio, duracionMinutos, medicoId, salaId, tipoCitaId, equipoIds, excluirCitaId } =
    req.query as Record<string, string | undefined>;
  if (!fecha || !horaInicio || !medicoId) {
    return res.status(400).json({ error: "Faltan fecha, horaInicio y medicoId." });
  }
  try {
    const veredicto = await sePuedeCitar(req.db!, req.auth!.tenantId!, {
      fecha,
      horaInicio,
      duracionMinutos: Number(duracionMinutos ?? 30),
      medicoId,
      salaId: salaId ?? null,
      tipoCitaId: tipoCitaId ?? null,
      equipoIds: equipoIds ? equipoIds.split(",").filter(Boolean) : undefined,
      excluirCitaId: excluirCitaId ?? null,
    });
    res.json({ veredicto });
  } catch (err) {
    console.error("GET /citas/disponibilidad", err);
    res.status(500).json({ error: "Error al consultar la disponibilidad." });
  }
});

// ---------------------------------------------------------------------
// GET /api/citas/huecos — los huecos libres de un día (prompt 05, §1 y §2)
//
// La misma función que decide si una cita se puede agendar es la que los
// calcula, para que la pantalla no ofrezca un hueco que después se
// rechaza.
// ---------------------------------------------------------------------
citasRouter.get("/huecos", async (req, res) => {
  const { fecha, medicoId, duracionMinutos, salaId, tipoCitaId, equipoIds } =
    req.query as Record<string, string | undefined>;
  if (!fecha || !medicoId) {
    return res.status(400).json({ error: "Faltan fecha y medicoId." });
  }
  try {
    const huecos = await huecosLibres(req.db!, req.auth!.tenantId!, {
      fecha,
      medicoId,
      duracionMinutos: Number(duracionMinutos ?? 30),
      salaId: salaId ?? null,
      tipoCitaId: tipoCitaId ?? null,
      // LOS EQUIPOS, que faltaban (punto 6). `huecosLibres` ya los
      // aceptaba y esta ruta no los pasaba, así que «el próximo horario
      // libre» podía caer justo sobre el único ecógrafo ocupado — y el
      // hueco que se ofrecía se rechazaba al guardar. Vienen separados
      // por coma porque es un GET.
      equipoIds: equipoIds ? equipoIds.split(",").filter(Boolean) : undefined,
    });
    res.json({ huecos });
  } catch (err) {
    console.error("GET /citas/huecos", err);
    res.status(500).json({ error: "Error al calcular los huecos libres." });
  }
});
