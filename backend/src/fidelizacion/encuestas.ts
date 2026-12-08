import { PoolClient } from "pg";
import { crearTarea } from "../crm/tareas";
import { registrarInteraccion } from "../crm/interacciones";
import { crearToken, enlacePublico, marcarUsado } from "../publico/tokens";
import { parametros, programa } from "./programas";
import { motivoDeExclusion } from "./motor";
import { ingresarComentario } from "./voz";

// ---------------------------------------------------------------------
// LA ENCUESTA DE RECOMENDACIÓN Y LA CALIFICACIÓN DE CADA VISITA
// — prompt 15a, §7 y §8b.
//
// ---------------------------------------------------------------------
// SON DOS PREGUNTAS DISTINTAS Y NO UNA CON DOS ESCALAS
// ---------------------------------------------------------------------
//
// El NPS mide la LEALTAD a la clínica: «¿la recomendaría?», de 0 a 10,
// y como máximo cada 90 días. La calificación mide CADA VISITA: «¿cómo
// le fue?», de 1 a 5 estrellas, siempre.
//
// Mezclarlas en una tabla haría que el promedio de una contaminara a la
// otra, y mezclarlas en una pregunta haría que el cliente conteste una
// sola cosa. Lo que sí se hace, y el prompt lo pide, es presentarlas
// JUNTAS en una sola pantalla corta cuando las dos corresponden: dos
// preguntas y un minuto, no dos correos.
//
// ---------------------------------------------------------------------
// LOS TRES CASOS EN QUE NO SE PREGUNTA NADA
// ---------------------------------------------------------------------
//
//   · la visita terminó en fallecimiento;
//   · el paciente quedó internado;
//   · el cliente está en duelo.
//
// Los tres son el mismo error con tres caras: preguntarle «¿nos
// recomendaría?» a alguien cuyo animal acaba de morir o está internado.
// Se chequean acá y no en la pantalla, porque el disparo es del job.
// ---------------------------------------------------------------------

export type Clasificacion = "promotor" | "neutral" | "detractor";

export function clasificar(puntaje: number): Clasificacion {
  // Los cortes del NPS: 9-10 promotores, 7-8 neutrales, 0-6
  // detractores. Son una convención de la industria y no una decisión
  // nuestra; están escritos acá para que se vean.
  if (puntaje >= 9) return "promotor";
  if (puntaje >= 7) return "neutral";
  return "detractor";
}

export interface PedidoEncuesta {
  encuestaId: string | null;
  calificacionId: string | null;
  token: string | null;
  enlace: string | null;
  motivoOmision: string | null;
}

/**
 * Crea la encuesta y/o la calificación de una visita, con UN SOLO
 * enlace.
 *
 * ---------------------------------------------------------------------
 * UN SOLO TOKEN PARA LAS DOS COSAS
 * ---------------------------------------------------------------------
 *
 * Si corresponden las dos, se crea un token de tipo `nps` y la página
 * muestra las dos preguntas. Dos tokens serían dos enlaces, dos correos
 * y la mitad de las respuestas.
 *
 * LA CALIFICACIÓN SIEMPRE CORRESPONDE; el NPS, solo si pasaron los días
 * de la política desde la última vez que se le preguntó.
 */
export async function pedirEncuesta(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    pacienteId: string | null;
    atencionId: string | null;
    medicoId: string | null;
    servicio: string | null;
    lineaNegocio: string | null;
  }
): Promise<PedidoEncuesta> {
  const vacio: PedidoEncuesta = {
    encuestaId: null,
    calificacionId: null,
    token: null,
    enlace: null,
    motivoOmision: null,
  };

  const prog = await programa(db, tenantId, "nps");
  if (!prog.activo) {
    return { ...vacio, motivoOmision: "programa_apagado" };
  }

  // Las exclusiones: duelo, mascota de baja, internada, consentimiento.
  // La finalidad es `salud` y no `promociones`: preguntarle cómo le fue
  // es parte del servicio, no una venta. Por eso no cuenta contra el
  // tope de promociones del mes — y si contara, la clínica tendría que
  // elegir entre preguntar y ofrecer.
  const exclusion = await motivoDeExclusion(db, tenantId, {
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId,
    tipo: "nps",
    finalidad: "salud",
  });
  if (exclusion) {
    return { ...vacio, motivoOmision: exclusion.motivo };
  }

  // LA VISITA QUE TERMINÓ EN FALLECIMIENTO O EN INTERNACIÓN. El
  // chequeo de `motivoDeExclusion` cubre el estado del paciente HOY;
  // esto cubre el de la visita: una atención cuyo paciente murió ese
  // día ya está cubierta, pero una que lo dejó internado y que ya salió
  // no, y tampoco corresponde preguntar por ella al día siguiente.
  if (datos.atencionId) {
    const a = await db.query<{ internado: boolean }>(
      `SELECT (a.ingreso_en IS NOT NULL AND a.salida_en IS NULL) AS internado
         FROM atenciones a WHERE a.id = $1 AND a.tenant_id = $2`,
      [datos.atencionId, tenantId]
    );
    if (a.rows[0]?.internado) {
      return { ...vacio, motivoOmision: "paciente_internado" };
    }
  }

  const p = await parametros(db, tenantId);

  // ¿Le toca el NPS? Solo si pasaron los días de la política.
  const ultima = await db.query<{ cuando: Date }>(
    `SELECT enviada_en AS cuando FROM nps_encuestas
      WHERE tenant_id = $1 AND propietario_id = $2
      ORDER BY enviada_en DESC LIMIT 1`,
    [tenantId, datos.propietarioId]
  );
  const tocaNps =
    ultima.rows.length === 0 ||
    Date.now() - new Date(ultima.rows[0].cuando).getTime() >= p.npsDiasEntre * 86400000;

  const token = await crearToken(db, tenantId, {
    tipo: tocaNps ? "nps" : "calificacion",
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId,
    atencionId: datos.atencionId,
    datos: {
      servicio: datos.servicio,
      conNps: tocaNps,
      aspectos: prog.configuracion.aspectos ?? [],
    },
  });

  let encuestaId: string | null = null;
  if (tocaNps) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO nps_encuestas
         (tenant_id, propietario_id, paciente_id, atencion_id, medico_id, linea_negocio, token_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        tenantId,
        datos.propietarioId,
        datos.pacienteId,
        datos.atencionId,
        datos.medicoId,
        datos.lineaNegocio,
        token.id,
      ]
    );
    encuestaId = r.rows[0].id;
  }

  const cal = await db.query<{ id: string }>(
    `INSERT INTO visita_calificaciones
       (tenant_id, propietario_id, paciente_id, atencion_id, medico_id, servicio,
        linea_negocio, token_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      tenantId,
      datos.propietarioId,
      datos.pacienteId,
      datos.atencionId,
      datos.medicoId,
      datos.servicio,
      datos.lineaNegocio,
      token.id,
    ]
  );

  return {
    encuestaId,
    calificacionId: cal.rows[0].id,
    token: token.token,
    enlace: enlacePublico(tocaNps ? "nps" : "calificacion", token.token),
    motivoOmision: null,
  };
}

export interface RespuestaEncuesta {
  gracias: string;
  /** El enlace de reseñas, solo para promotores y solo si está puesto. */
  enlaceResenas: string | null;
}

/**
 * Registra la respuesta del cliente. TRANSACCIÓN ÚNICA con el token.
 *
 * ---------------------------------------------------------------------
 * EL DETRACTOR GENERA UNA TAREA CON PLAZO, SIEMPRE
 * ---------------------------------------------------------------------
 *
 * 0 a 6 es un cliente que se va a ir, y lo único que cambia eso es que
 * alguien lo llame. La tarea es para DIRECCIÓN y vence en 24 horas; si
 * vence sin resolver, escala.
 *
 * El promotor recibe la invitación a dejar una reseña SOLO si la clínica
 * configuró el enlace. Sin enlace, agradecimiento y nada más: un botón
 * que no lleva a ningún lado es peor que no tener botón.
 */
export async function responderEncuesta(
  db: PoolClient,
  tenantId: string,
  tokenId: string,
  datos: {
    puntaje?: number | null;
    estrellas?: number | null;
    comentario?: string | null;
    aspectos?: Record<string, boolean> | null;
    /** El texto del cuadro «¿algo que podamos mejorar?». */
    sugerencia?: string | null;
  }
): Promise<RespuestaEncuesta> {
  await marcarUsado(db, tokenId);

  const prog = await programa(db, tenantId, "nps");
  let clasificacion: Clasificacion | null = null;

  // --- El NPS -------------------------------------------------------
  const enc = await db.query<{
    id: string;
    propietario_id: string;
    paciente_id: string | null;
    atencion_id: string | null;
    medico_id: string | null;
  }>(
    `SELECT id, propietario_id, paciente_id, atencion_id, medico_id
       FROM nps_encuestas WHERE tenant_id = $1 AND token_id = $2 AND respondida_en IS NULL`,
    [tenantId, tokenId]
  );

  if (enc.rows.length > 0 && typeof datos.puntaje === "number") {
    const e = enc.rows[0];
    clasificacion = clasificar(datos.puntaje);
    await db.query(
      `UPDATE nps_encuestas
          SET respondida_en = now(), puntaje = $3, comentario = $4, clasificacion = $5
        WHERE id = $2 AND tenant_id = $1`,
      [tenantId, e.id, datos.puntaje, datos.comentario ?? null, clasificacion]
    );

    if (clasificacion === "detractor") {
      const tareaId = await crearTarea(db, tenantId, null, {
        propietarioId: e.propietario_id,
        pacienteId: e.paciente_id,
        titulo: `Llamar: calificó ${datos.puntaje} de 10`,
        detalle:
          (datos.comentario ? `Dijo: «${datos.comentario}». ` : "No dejó comentario. ") +
          "Plazo: 24 horas. Escuchar primero, no explicar primero.",
        // EL RESPONSABLE ES DIRECCIÓN y la tarea vence MAÑANA. No es una
        // tarea más de la bandeja: un detractor sin llamar en 24 horas
        // es un cliente perdido.
        vence: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        origen: "nps_detractor",
      });
      await db.query(`UPDATE nps_encuestas SET tarea_id = $2 WHERE id = $1`, [e.id, tareaId]);
    }

    // LA RESEÑA SE LE OFRECE A TODOS, NO SOLO A LOS PROMOTORES.
    //
    // Antes el enlace a Google salía solo con 9 o 10. Eso tiene nombre:
    // es filtrar reseñas por nota antes de pedirlas, y las plataformas
    // lo prohíben expresamente —Google lo llama «review gating»—. El
    // riesgo no es teórico: una clínica a la que le quitan el perfil de
    // Google pierde su principal fuente de clientes nuevos.
    //
    // Y además no hace falta. Quien califica con 7 y deja un comentario
    // honesto escribe una reseña creíble; un perfil con solo dieces no
    // se lo cree nadie. Lo que sí sigue pasando aparte es la llamada al
    // detractor, que es atención y no reputación.
    if (prog.configuracion.enlaceResenas) {
      await db.query(`UPDATE nps_encuestas SET resena_invitada = true WHERE id = $1`, [e.id]);
    }

    // EL COMENTARIO DEL NPS ENTRA A LA VOZ DEL CLIENTE. El prompt lo
    // pide explícitamente: «los comentarios de NPS y de calificación
    // también entran aquí». Si no, habría dos lugares donde leer lo que
    // los clientes dicen.
    if (datos.comentario && datos.comentario.trim().length > 3) {
      await ingresarComentario(db, tenantId, {
        propietarioId: e.propietario_id,
        pacienteId: e.paciente_id,
        atencionId: e.atencion_id,
        medicoId: e.medico_id,
        origen: "nps",
        texto: datos.comentario,
        quiereRespuesta: clasificacion === "detractor",
      }).catch(() => undefined);
    }

    await registrarInteraccion(db, {
      tenantId,
      propietarioId: e.propietario_id,
      pacienteId: e.paciente_id ?? undefined,
      tipo: "nota_manual",
      origenTabla: "nps_encuestas",
      origenId: e.id,
      resumen: `Respondió la encuesta: ${datos.puntaje} de 10 (${clasificacion})`,
      nota: datos.comentario ?? null,
    }).catch(() => undefined);
  }

  // --- La calificación de la visita ---------------------------------
  const cal = await db.query<{
    id: string;
    propietario_id: string;
    paciente_id: string | null;
    atencion_id: string | null;
    medico_id: string | null;
    servicio: string | null;
  }>(
    `SELECT id, propietario_id, paciente_id, atencion_id, medico_id, servicio
       FROM visita_calificaciones
      WHERE tenant_id = $1 AND token_id = $2 AND respondida_en IS NULL`,
    [tenantId, tokenId]
  );

  if (cal.rows.length > 0 && typeof datos.estrellas === "number") {
    const c = cal.rows[0];
    await db.query(
      `UPDATE visita_calificaciones
          SET respondida_en = now(), estrellas = $3, comentario = $4, aspectos = $5::jsonb
        WHERE id = $2 AND tenant_id = $1`,
      [
        tenantId,
        c.id,
        datos.estrellas,
        datos.comentario ?? null,
        datos.aspectos ? JSON.stringify(datos.aspectos) : null,
      ]
    );

    // UNA O DOS ESTRELLAS ES UNA QUEJA (§8b). Entra a la voz del
    // cliente aunque no haya escrito nada: dos estrellas sin comentario
    // sigue siendo alguien que se fue disconforme.
    if (datos.estrellas <= 2) {
      await ingresarComentario(db, tenantId, {
        propietarioId: c.propietario_id,
        pacienteId: c.paciente_id,
        atencionId: c.atencion_id,
        medicoId: c.medico_id,
        origen: "calificacion",
        texto:
          datos.comentario && datos.comentario.trim().length > 3
            ? datos.comentario
            : `Calificó la visita con ${datos.estrellas} estrella(s) y no dejó comentario.`,
        quiereRespuesta: true,
      }).catch(() => undefined);
    }
  }

  // --- La sugerencia espontánea -------------------------------------
  if (datos.sugerencia && datos.sugerencia.trim().length > 3) {
    const quien = enc.rows[0] ?? cal.rows[0];
    if (quien) {
      await ingresarComentario(db, tenantId, {
        propietarioId: quien.propietario_id,
        pacienteId: quien.paciente_id,
        atencionId: quien.atencion_id,
        medicoId: quien.medico_id,
        origen: "sugerencia",
        texto: datos.sugerencia,
        quiereRespuesta: true,
      }).catch(() => undefined);
    }
  }

  return {
    gracias:
      clasificacion === "promotor"
        ? "Gracias. Nos alegra mucho saberlo."
        : clasificacion === "detractor"
          ? "Gracias por decírnoslo. Alguien de la clínica lo va a contactar."
          : "Gracias por contestarnos.",
    // El enlace va para cualquier nota: ver el comentario de arriba
    // sobre por qué filtrar por puntaje no se hace.
    enlaceResenas: prog.configuracion.enlaceResenas ?? null,
  };
}

// ---------------------------------------------------------------------
// LOS REPORTES (§7 y §8b)
// ---------------------------------------------------------------------

export interface ReporteNps {
  respuestas: number;
  enviadas: number;
  promotores: number;
  neutrales: number;
  detractores: number;
  /** El NPS: % promotores − % detractores. */
  nps: number | null;
  tasaRespuesta: number | null;
  lectura: string;
}

/**
 * El NPS del período.
 *
 * ES UN NÚMERO DE −100 A 100 y no un promedio de puntajes. El promedio
 * de puntajes es otra cosa y se parece lo suficiente para que alguien
 * los confunda: 7 de promedio puede ser un NPS de −20.
 *
 * SIN RESPUESTAS NO HAY NPS, y devuelve `null`: cero sería «la mitad
 * promotores y la mitad detractores», que es una afirmación.
 */
export async function reporteNps(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string },
  filtros: { medicoId?: string | null; lineaNegocio?: string | null } = {}
): Promise<ReporteNps> {
  const args: unknown[] = [tenantId, p.desde, p.hasta];
  let extra = "";
  if (filtros.medicoId) {
    args.push(filtros.medicoId);
    extra += ` AND medico_id = $${args.length}`;
  }
  if (filtros.lineaNegocio) {
    args.push(filtros.lineaNegocio);
    extra += ` AND linea_negocio = $${args.length}`;
  }

  const r = await db.query<{
    enviadas: number;
    respuestas: number;
    promotores: number;
    neutrales: number;
    detractores: number;
  }>(
    `SELECT count(*)::int AS enviadas,
            count(respondida_en)::int AS respuestas,
            count(*) FILTER (WHERE clasificacion = 'promotor')::int AS promotores,
            count(*) FILTER (WHERE clasificacion = 'neutral')::int AS neutrales,
            count(*) FILTER (WHERE clasificacion = 'detractor')::int AS detractores
       FROM nps_encuestas
      WHERE tenant_id = $1 AND enviada_en::date BETWEEN $2::date AND $3::date${extra}`,
    args
  );
  const f = r.rows[0];
  const nps =
    f.respuestas > 0
      ? Math.round(((f.promotores - f.detractores) / f.respuestas) * 100)
      : null;

  return {
    enviadas: f.enviadas,
    respuestas: f.respuestas,
    promotores: f.promotores,
    neutrales: f.neutrales,
    detractores: f.detractores,
    nps,
    tasaRespuesta: f.enviadas > 0 ? Math.round((f.respuestas / f.enviadas) * 100) / 100 : null,
    lectura:
      f.respuestas === 0
        ? f.enviadas === 0
          ? "No se envió ninguna encuesta en el período."
          : `Se enviaron ${f.enviadas} y no contestó nadie. Sin respuestas no hay NPS: un cero ` +
            `diría «mitad promotores, mitad detractores», que es una afirmación.`
        : `NPS ${nps} sobre ${f.respuestas} respuesta(s) de ${f.enviadas} enviada(s) ` +
          `(${Math.round(((f.respuestas / f.enviadas) * 100))} % de respuesta): ` +
          `${f.promotores} promotor(es), ${f.neutrales} neutral(es), ${f.detractores} ` +
          `detractor(es). El NPS es el porcentaje de promotores menos el de detractores, no el ` +
          `promedio de los puntajes.`,
  };
}

export interface ReporteSatisfaccion {
  respuestas: number;
  promedio: number | null;
  porEstrellas: Record<string, number>;
  porMedico: Array<{ medico: string; respuestas: number; promedio: number }>;
  porServicio: Array<{ servicio: string; respuestas: number; promedio: number }>;
  porDia: Array<{ dia: string; respuestas: number; promedio: number }>;
  lectura: string;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export async function reporteSatisfaccion(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string }
): Promise<ReporteSatisfaccion> {
  const base = await db.query<{ respuestas: number; promedio: string | null }>(
    `SELECT count(estrellas)::int AS respuestas,
            avg(estrellas)::numeric(4,2)::text AS promedio
       FROM visita_calificaciones
      WHERE tenant_id = $1 AND respondida_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );

  const dist = await db.query<{ estrellas: number; n: number }>(
    `SELECT estrellas, count(*)::int AS n FROM visita_calificaciones
      WHERE tenant_id = $1 AND respondida_en::date BETWEEN $2::date AND $3::date
        AND estrellas IS NOT NULL
      GROUP BY 1 ORDER BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  const medico = await db.query<{ medico: string; n: number; prom: string }>(
    `SELECT COALESCE(per.nombre, 'Sin asignar') AS medico, count(*)::int AS n,
            avg(v.estrellas)::numeric(4,2)::text AS prom
       FROM visita_calificaciones v
       LEFT JOIN personas per ON per.id = v.medico_id
      WHERE v.tenant_id = $1 AND v.respondida_en::date BETWEEN $2::date AND $3::date
        AND v.estrellas IS NOT NULL
      GROUP BY 1 ORDER BY 3`,
    [tenantId, p.desde, p.hasta]
  );

  const servicio = await db.query<{ servicio: string; n: number; prom: string }>(
    `SELECT COALESCE(servicio, linea_negocio, 'Sin especificar') AS servicio,
            count(*)::int AS n, avg(estrellas)::numeric(4,2)::text AS prom
       FROM visita_calificaciones
      WHERE tenant_id = $1 AND respondida_en::date BETWEEN $2::date AND $3::date
        AND estrellas IS NOT NULL
      GROUP BY 1 ORDER BY 3`,
    [tenantId, p.desde, p.hasta]
  );

  const dia = await db.query<{ dow: number; n: number; prom: string }>(
    `SELECT EXTRACT(dow FROM respondida_en)::int AS dow, count(*)::int AS n,
            avg(estrellas)::numeric(4,2)::text AS prom
       FROM visita_calificaciones
      WHERE tenant_id = $1 AND respondida_en::date BETWEEN $2::date AND $3::date
        AND estrellas IS NOT NULL
      GROUP BY 1 ORDER BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  const promedio = base.rows[0].promedio === null ? null : Number(base.rows[0].promedio);

  return {
    respuestas: base.rows[0].respuestas,
    promedio,
    porEstrellas: Object.fromEntries(dist.rows.map((f) => [String(f.estrellas), f.n])),
    porMedico: medico.rows.map((f) => ({
      medico: f.medico,
      respuestas: f.n,
      promedio: Number(f.prom),
    })),
    porServicio: servicio.rows.map((f) => ({
      servicio: f.servicio,
      respuestas: f.n,
      promedio: Number(f.prom),
    })),
    porDia: dia.rows.map((f) => ({
      dia: DIAS[f.dow],
      respuestas: f.n,
      promedio: Number(f.prom),
    })),
    lectura:
      promedio === null
        ? "Todavía no hay calificaciones en el período."
        : `${base.rows[0].respuestas} calificación(es), promedio ${promedio.toFixed(2)} de 5. ` +
          `Esto mide CADA VISITA, no la lealtad a la clínica: para eso está el NPS, que se ` +
          `pregunta como máximo cada 90 días.`,
  };
}

/** Las respuestas, para bajar del número a la lista. */
export async function respuestasNps(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string },
  filtros: { clasificacion?: Clasificacion } = {}
): Promise<
  Array<{
    id: string;
    cliente: string;
    propietarioId: string;
    paciente: string | null;
    medico: string | null;
    puntaje: number | null;
    clasificacion: string | null;
    comentario: string | null;
    respondidaEn: string | null;
    tareaId: string | null;
    tareaEstado: string | null;
  }>
> {
  const args: unknown[] = [tenantId, p.desde, p.hasta];
  let extra = "";
  if (filtros.clasificacion) {
    args.push(filtros.clasificacion);
    extra += ` AND e.clasificacion = $${args.length}`;
  }
  const r = await db.query<{
    id: string;
    cliente: string;
    propietario_id: string;
    paciente: string | null;
    medico: string | null;
    puntaje: number | null;
    clasificacion: string | null;
    comentario: string | null;
    respondida_en: Date | null;
    tarea_id: string | null;
    tarea_estado: string | null;
  }>(
    `SELECT e.id, p.nombre AS cliente, e.propietario_id, pa.nombre AS paciente,
            per.nombre AS medico, e.puntaje, e.clasificacion, e.comentario,
            e.respondida_en, e.tarea_id, t.estado AS tarea_estado
       FROM nps_encuestas e
       JOIN propietarios p ON p.id = e.propietario_id
       LEFT JOIN pacientes pa ON pa.id = e.paciente_id
       LEFT JOIN personas per ON per.id = e.medico_id
       LEFT JOIN crm_tareas t ON t.id = e.tarea_id
      WHERE e.tenant_id = $1 AND e.enviada_en::date BETWEEN $2::date AND $3::date
        AND e.respondida_en IS NOT NULL${extra}
      ORDER BY e.respondida_en DESC
      LIMIT 500`,
    args
  );
  return r.rows.map((f) => ({
    id: f.id,
    cliente: f.cliente,
    propietarioId: f.propietario_id,
    paciente: f.paciente,
    medico: f.medico,
    puntaje: f.puntaje,
    clasificacion: f.clasificacion,
    comentario: f.comentario,
    respondidaEn: f.respondida_en ? f.respondida_en.toISOString() : null,
    tareaId: f.tarea_id,
    tareaEstado: f.tarea_estado,
  }));
}
