import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { puedeEnviar } from "../crm/consentimientos";
import { crearTarea } from "../crm/tareas";
import { ConfiguracionPrograma, TipoPrograma, parametros, programa } from "./programas";

// ---------------------------------------------------------------------
// EL MOTOR DE LOS PROGRAMAS — prompt 15a, §1 a §6.
//
// Inscribe, avanza paso a paso, corta cuando corresponde y liga la
// conversión al registro que la resolvió.
//
// ---------------------------------------------------------------------
// LAS CINCO EXCLUSIONES, APLICADAS EN UN SOLO LUGAR
// ---------------------------------------------------------------------
//
// 1. mascota fallecida o dada de baja;
// 2. mascota internada (en la clínica ahora);
// 3. cliente sin consentimiento para esa finalidad;
// 4. cliente en PERÍODO DE DUELO: no recibe nada promocional por
//    ninguna de sus mascotas;
// 5. el motivo ya está CUBIERTO por una oportunidad o campaña del 14.
//
// Las cinco viven en `motivoDeExclusion()` y se evalúan antes de cada
// paso, no solo al inscribir. Es la diferencia que importa: entre
// inscribir y el paso 3 pasan 25 días, y en 25 días puede morir una
// mascota.
//
// ---------------------------------------------------------------------
// EL DUELO ES DEL CLIENTE, NO DE LA MASCOTA
// ---------------------------------------------------------------------
//
// Si se le murió un perro, no se le manda una promoción por el gato. Lo
// que sí le llega son los mensajes de SERVICIO del gato: su vacuna, su
// cita, su comprobante. La distinción es por finalidad, y es la que
// separa acompañar de vender.
// ---------------------------------------------------------------------

export type MotivoExclusion =
  | "mascota_de_baja"
  | "mascota_internada"
  | "sin_consentimiento"
  | "en_duelo"
  | "cubierto_por_oportunidad"
  | "cubierto_por_campana"
  | "sin_contacto"
  | "tope_promociones"
  /* EL TOPE DE UN MENSAJE POR SEMANA POR CLIENTE, que cuenta TODOS los
     envíos automáticos y no solo los promocionales. Es el que cierra el
     defecto de este módulo: la bienvenida y la recuperación están
     marcadas `salud`, así que el corte por campaña de más abajo —que
     solo mira `promociones`— las dejaba pasar por encima del
     recordatorio de la vacuna. Ahora las dos preguntas van al mismo
     punto único, `puedeEnviar`, que lo aplica. */
  | "tope_de_frecuencia"
  | "fuera_de_horario"
  | "duplicado";

export interface Exclusion {
  motivo: MotivoExclusion;
  explicacion: string;
  /** La oportunidad o campaña que ya cubrió el motivo. */
  oportunidadId?: string;
  campanaId?: string;
}

/**
 * ¿Se le puede escribir a este cliente por este programa, ahora?
 *
 * Devuelve `null` cuando sí. El orden de los chequeos es el orden en que
 * importan: primero lo que hace que el mensaje sea INAPROPIADO (la
 * mascota murió, el cliente está de duelo), después lo que lo hace
 * REDUNDANTE (ya lo contactó una oportunidad), y al final lo que lo hace
 * IMPOSIBLE (sin consentimiento, sin contacto).
 *
 * Primero lo inapropiado porque es el error que no se puede deshacer con
 * una disculpa.
 */
export async function motivoDeExclusion(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    pacienteId?: string | null;
    tipo: TipoPrograma;
    /** Si el mensaje es promocional o de servicio. */
    finalidad: "salud" | "promociones";
    /** El origen de oportunidad equivalente, si lo hay. */
    origenEquivalente?: string | null;
  }
): Promise<Exclusion | null> {
  const p = await parametros(db, tenantId);

  // 1. La mascota.
  if (datos.pacienteId) {
    const pa = await db.query<{ estado: string; nombre: string; internada: boolean }>(
      `SELECT COALESCE(pa.estado, 'activo') AS estado, pa.nombre,
              EXISTS (
                SELECT 1 FROM atenciones a
                 WHERE a.paciente_id = pa.id AND a.tenant_id = $1
                   AND a.ingreso_en IS NOT NULL AND a.salida_en IS NULL
              ) AS internada
         FROM pacientes pa WHERE pa.id = $2`,
      [tenantId, datos.pacienteId]
    );
    const f = pa.rows[0];
    if (!f) {
      return { motivo: "mascota_de_baja", explicacion: "Esa mascota ya no está en el expediente." };
    }
    if (f.estado !== "activo") {
      return {
        motivo: "mascota_de_baja",
        explicacion: `${f.nombre} está dada de baja: no sale ningún mensaje sobre ella.`,
      };
    }
    if (f.internada) {
      return {
        motivo: "mascota_internada",
        explicacion: `${f.nombre} está internada. La clínica ya habla con el dueño todos los días.`,
      };
    }
  }

  // 2. EL DUELO. Solo frena lo promocional.
  if (datos.finalidad === "promociones" && p.dueloDias > 0) {
    const duelo = await db.query<{ cuando: Date; nombre: string }>(
      `SELECT pa.baja_en AS cuando, pa.nombre
         FROM pacientes pa
        WHERE pa.propietario_id = $2 AND pa.tenant_id = $1
          AND pa.estado = 'fallecido' AND pa.baja_en IS NOT NULL
          AND pa.baja_en > now() - ($3::int || ' days')::interval
        ORDER BY pa.baja_en DESC LIMIT 1`,
      [tenantId, datos.propietarioId, p.dueloDias]
    );
    if (duelo.rows.length > 0) {
      const dias = Math.floor(
        (Date.now() - new Date(duelo.rows[0].cuando).getTime()) / 86400000
      );
      return {
        motivo: "en_duelo",
        explicacion:
          `A este cliente se le murió ${duelo.rows[0].nombre} hace ${dias} día(s). ` +
          `Durante ${p.dueloDias} días no recibe nada promocional. Los avisos de servicio de ` +
          `sus otras mascotas sí le llegan.`,
      };
    }
  }

  // 3. YA LO CUBRIÓ EL 14.
  if (datos.origenEquivalente) {
    const op = await db.query<{ id: string; titulo: string }>(
      `SELECT id, titulo FROM crm_oportunidades
        WHERE tenant_id = $1 AND propietario_id = $2
          AND origen = $3 AND estado IN ('detectada', 'contactada')
        LIMIT 1`,
      [tenantId, datos.propietarioId, datos.origenEquivalente]
    );
    if (op.rows.length > 0) {
      return {
        motivo: "cubierto_por_oportunidad",
        explicacion: `Ya hay una oportunidad abierta por lo mismo: «${op.rows[0].titulo}».`,
        oportunidadId: op.rows[0].id,
      };
    }
  }

  const campana = await db.query<{ id: string; nombre: string }>(
    `SELECT c.id, c.nombre
       FROM crm_campana_destinatarios d
       JOIN crm_campanas c ON c.id = d.campana_id
      WHERE d.tenant_id = $1 AND d.propietario_id = $2
        AND d.grupo = 'envio' AND d.enviado_en > now() - interval '7 days'
      LIMIT 1`,
    [tenantId, datos.propietarioId]
  );
  if (campana.rows.length > 0 && datos.finalidad === "promociones") {
    return {
      motivo: "cubierto_por_campana",
      explicacion: `Recibió la campaña «${campana.rows[0].nombre}» esta semana.`,
      campanaId: campana.rows[0].id,
    };
  }

  // 4. Y al final, el punto único de siempre.
  const v = await puedeEnviar(db, {
    tenantId,
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId,
    finalidad: datos.finalidad,
    tipo: `fid_${datos.tipo}`,
    // UN PROGRAMA DE FIDELIZACION ES AUTOMATICO POR DEFINICION: nadie
    // aprieta un boton para mandar la bienvenida del paso 3. Esto es lo
    // que hace que el tope de un mensaje por semana lo alcance, que es
    // el pedido del lunes 14: «si un cliente tiene recordatorio de
    // vacuna y bienvenida la misma semana, sale el de vacuna y la
    // bienvenida se pospone».
    automatico: true,
  });
  // LA FRANJA HORARIA NO EXCLUYE A NADIE DE UN PROGRAMA.
  //
  // DEFECTO REAL, MEDIDO EN PRODUCCIÓN EL 12 DE DICIEMBRE. El job de
  // fidelización corre a las 04:30 de Costa Rica (`iniciarJobFidelizacion`)
  // y la franja de mensajes de la clínica es de 08:00 a 20:00. Resultado:
  // `puedeEnviar` contestaba «fuera_de_horario» para TODOS, y eso acá se
  // trataba como una exclusión. Medido sobre los 40 primeros clientes en
  // riesgo de Medicavet: **40 de 40** quedaban afuera por la hora.
  //
  // O sea que ningún cliente entró nunca en recuperación, bienvenida ni
  // aniversario, estuvieran los programas encendidos o no, y el número
  // que lo delataba era un cero que parecía «no hay candidatos».
  //
  // POR QUÉ NO EXCLUYE: inscribir a alguien en un programa no es
  // mandarle un mensaje. El mensaje sale después, por
  // `emitirNotificacion`, que vuelve a preguntar `puedeEnviar` y —cuando
  // el problema es la hora— lo REPROGRAMA para las 08:00 en vez de
  // descartarlo. La franja ya está respetada ahí, una vez, en el único
  // lugar que manda mensajes.
  //
  // Lo que sí sigue excluyendo es todo lo demás: sin consentimiento, sin
  // contacto, mascota de baja, duplicado y el tope de frecuencia.
  if (!v.puede && v.motivo !== "fuera_de_horario") {
    return {
      motivo: (v.motivo ?? "sin_consentimiento") as MotivoExclusion,
      explicacion: v.explicacion ?? "No se le puede escribir.",
    };
  }

  return null;
}

// ---------------------------------------------------------------------
// INSCRIBIR
// ---------------------------------------------------------------------

export interface Inscripcion {
  id: string;
  tipo: TipoPrograma;
  propietarioId: string;
  pacienteId: string | null;
  pasoActual: number;
  estado: "activa" | "completada" | "cortada" | "convertida";
  motivoCorte: string | null;
  proximoPasoEn: string | null;
  inscritaEn: string;
}

/**
 * Inscribe a un cliente, si no hay motivo para no hacerlo.
 *
 * ES IDEMPOTENTE por `clave_dedupe`, con el mismo mecanismo del 14: el
 * índice único es PARCIAL sobre las activas, así que el job corrido dos
 * veces no inscribe dos veces y el año que viene el mismo aniversario
 * sí vuelve a inscribir.
 *
 * DEVUELVE `null` CON SU MOTIVO cuando no inscribe, y el motivo se
 * guarda: es lo que permite contestar «¿por qué este cliente no recibió
 * el mensaje?».
 */
export async function inscribir(
  db: PoolClient,
  tenantId: string,
  datos: {
    tipo: TipoPrograma;
    propietarioId: string;
    pacienteId?: string | null;
    claveDedupe: string;
    finalidad: "salud" | "promociones";
    origenEquivalente?: string | null;
  }
): Promise<{ inscripcion: Inscripcion | null; exclusion: Exclusion | null }> {
  const prog = await programa(db, tenantId, datos.tipo);
  if (!prog.activo) {
    return {
      inscripcion: null,
      exclusion: {
        motivo: "sin_consentimiento",
        explicacion: "El programa está apagado en esta clínica.",
      },
    };
  }

  const exclusion = await motivoDeExclusion(db, tenantId, {
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId,
    tipo: datos.tipo,
    finalidad: datos.finalidad,
    origenEquivalente: datos.origenEquivalente,
  });
  if (exclusion) return { inscripcion: null, exclusion };

  const pasos = (prog.configuracion.pasos ?? []).filter((x) => x.activo);
  if (pasos.length === 0) {
    return {
      inscripcion: null,
      exclusion: {
        motivo: "sin_consentimiento",
        explicacion: "El programa no tiene ningún paso activo.",
      },
    };
  }

  const r = await db.query<{ id: string; inscrita_en: Date }>(
    `INSERT INTO fid_inscripciones
       (tenant_id, programa_id, tipo, propietario_id, paciente_id, clave_dedupe,
        proximo_paso_en, cubierto_por_oportunidad, cubierto_por_campana)
     VALUES ($1,$2,$3,$4,$5,$6, CURRENT_DATE + ($7::int || ' days')::interval, NULL, NULL)
     ON CONFLICT (tenant_id, clave_dedupe) WHERE estado = 'activa' DO NOTHING
     RETURNING id, inscrita_en`,
    [
      tenantId,
      prog.id,
      datos.tipo,
      datos.propietarioId,
      datos.pacienteId ?? null,
      datos.claveDedupe.slice(0, 160),
      pasos[0].dia,
    ]
  );
  if (r.rows.length === 0) {
    return {
      inscripcion: null,
      exclusion: { motivo: "duplicado", explicacion: "Ya está inscrito en este programa." },
    };
  }

  // Los pasos, programados de una vez. Se guardan todos al inscribir
  // —no se van creando— para que la pantalla pueda mostrar la secuencia
  // completa y en qué paso está, que es lo que el prompt pide de la
  // bandeja del día.
  for (const [i, paso] of pasos.entries()) {
    await db.query(
      `INSERT INTO fid_pasos_ejecutados
         (tenant_id, inscripcion_id, paso, programada_para)
       VALUES ($1,$2,$3, CURRENT_DATE + ($4::int || ' days')::interval)
       ON CONFLICT (inscripcion_id, paso) DO NOTHING`,
      [tenantId, r.rows[0].id, i + 1, paso.dia]
    );
  }

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId ?? undefined,
    tipo: "nota_manual",
    origenTabla: "fid_inscripciones",
    origenId: r.rows[0].id,
    resumen: `Entró al programa «${datos.tipo}»`,
  }).catch(() => undefined);

  return {
    inscripcion: {
      id: r.rows[0].id,
      tipo: datos.tipo,
      propietarioId: datos.propietarioId,
      pacienteId: datos.pacienteId ?? null,
      pasoActual: 0,
      estado: "activa",
      motivoCorte: null,
      proximoPasoEn: null,
      inscritaEn: r.rows[0].inscrita_en.toISOString(),
    },
    exclusion: null,
  };
}

// ---------------------------------------------------------------------
// CORTAR
// ---------------------------------------------------------------------

/**
 * Corta las inscripciones activas de un cliente.
 *
 * LOS MOTIVOS DE CORTE SON DATOS, no texto libre: la bandeja y el
 * tablero cuentan por motivo, y «no le interesa» tiene una consecuencia
 * distinta de «agendó» —el primero bloquea 12 meses—.
 */
export async function cortar(
  db: PoolClient,
  tenantId: string,
  filtro: { propietarioId?: string; pacienteId?: string; inscripcionId?: string; tipo?: TipoPrograma },
  motivo: string
): Promise<number> {
  const cond: string[] = ["tenant_id = $1", "estado = 'activa'"];
  const args: unknown[] = [tenantId, motivo];
  if (filtro.inscripcionId) {
    args.push(filtro.inscripcionId);
    cond.push(`id = $${args.length}`);
  }
  if (filtro.propietarioId) {
    args.push(filtro.propietarioId);
    cond.push(`propietario_id = $${args.length}`);
  }
  if (filtro.pacienteId) {
    args.push(filtro.pacienteId);
    cond.push(`paciente_id = $${args.length}`);
  }
  if (filtro.tipo) {
    args.push(filtro.tipo);
    cond.push(`tipo = $${args.length}`);
  }
  const r = await db.query(
    `UPDATE fid_inscripciones
        SET estado = 'cortada', motivo_corte = $2, cerrada_en = now(), proximo_paso_en = NULL
      WHERE ${cond.join(" AND ")}`,
    args
  );
  return r.rowCount ?? 0;
}

// ---------------------------------------------------------------------
// AVANZAR: EL PASO DEL DÍA
// ---------------------------------------------------------------------

export interface ResultadoPaso {
  inscripcionId: string;
  paso: number;
  resultado: "enviado" | "omitido" | "tarea";
  motivo?: string;
}

/**
 * Ejecuta los pasos que vencen hoy.
 *
 * REEVALÚA LAS EXCLUSIONES EN CADA PASO. Entre el paso 1 y el paso 3
 * pasan 25 días, y en 25 días puede morir una mascota, el cliente puede
 * pedir la baja o puede entrar una campaña por lo mismo. Chequear solo
 * al inscribir sería chequear una vez y mandar tres mensajes.
 *
 * EL PASO OMITIDO SE GUARDA CON SU MOTIVO y la inscripción se corta: si
 * el paso 2 no se puede mandar porque la mascota murió, el paso 3
 * tampoco.
 */
export async function ejecutarPasosDelDia(
  db: PoolClient,
  tenantId: string,
  enviar: (ctx: {
    inscripcionId: string;
    tipo: TipoPrograma;
    propietarioId: string;
    pacienteId: string | null;
    paso: number;
    config: ConfiguracionPrograma;
  }) => Promise<{ resultado: "enviado" | "tarea"; notificacionId?: string; tareaId?: string }>
): Promise<ResultadoPaso[]> {
  const pendientes = await db.query<{
    paso_id: string;
    inscripcion_id: string;
    paso: number;
    tipo: TipoPrograma;
    propietario_id: string;
    paciente_id: string | null;
  }>(
    `SELECT pe.id AS paso_id, pe.inscripcion_id, pe.paso,
            i.tipo, i.propietario_id, i.paciente_id
       FROM fid_pasos_ejecutados pe
       JOIN fid_inscripciones i ON i.id = pe.inscripcion_id
      WHERE pe.tenant_id = $1
        AND pe.resultado = 'pendiente'
        AND pe.programada_para <= CURRENT_DATE
        AND i.estado = 'activa'
      ORDER BY pe.programada_para, pe.paso`,
    [tenantId]
  );

  const out: ResultadoPaso[] = [];

  for (const p of pendientes.rows) {
    const prog = await programa(db, tenantId, p.tipo);
    if (!prog.activo) {
      await marcarPaso(db, p.paso_id, "omitido", "programa_apagado");
      await cortar(db, tenantId, { inscripcionId: p.inscripcion_id }, "programa_apagado");
      out.push({
        inscripcionId: p.inscripcion_id,
        paso: p.paso,
        resultado: "omitido",
        motivo: "programa_apagado",
      });
      continue;
    }

    const pasos = (prog.configuracion.pasos ?? []).filter((x) => x.activo);
    const config = pasos[p.paso - 1];
    if (!config) {
      // El paso se apagó entre la inscripción y hoy.
      await marcarPaso(db, p.paso_id, "omitido", "paso_apagado");
      out.push({
        inscripcionId: p.inscripcion_id,
        paso: p.paso,
        resultado: "omitido",
        motivo: "paso_apagado",
      });
      continue;
    }

    // LA FINALIDAD DEPENDE DEL PASO, no del programa. El paso 1 de la
    // recuperación es de SERVICIO —le dice que su mascota tiene una
    // vacuna pendiente— y el paso 2 es PROMOCIONAL. Tratarlos igual
    // haría que el primero chocara con el tope de promociones.
    const finalidad: "salud" | "promociones" =
      p.tipo === "recuperacion" && p.paso === 1
        ? "salud"
        : p.tipo === "bienvenida"
          ? "salud"
          : p.tipo === "nps"
            ? "salud"
            : "promociones";

    const exclusion = await motivoDeExclusion(db, tenantId, {
      propietarioId: p.propietario_id,
      pacienteId: p.paciente_id,
      tipo: p.tipo,
      finalidad,
    });
    if (exclusion) {
      await marcarPaso(db, p.paso_id, "omitido", exclusion.motivo);
      // LAS EXCLUSIONES DEFINITIVAS CORTAN; las temporales, no. Una
      // mascota de baja no vuelve; el tope del mes se renueva.
      const definitiva =
        exclusion.motivo === "mascota_de_baja" ||
        exclusion.motivo === "sin_consentimiento" ||
        exclusion.motivo === "sin_contacto";
      if (definitiva) {
        await cortar(db, tenantId, { inscripcionId: p.inscripcion_id }, exclusion.motivo);
      }
      out.push({
        inscripcionId: p.inscripcion_id,
        paso: p.paso,
        resultado: "omitido",
        motivo: exclusion.motivo,
      });
      continue;
    }

    const r = await enviar({
      inscripcionId: p.inscripcion_id,
      tipo: p.tipo,
      propietarioId: p.propietario_id,
      pacienteId: p.paciente_id,
      paso: p.paso,
      config: prog.configuracion,
    });

    await marcarPaso(db, p.paso_id, r.resultado, null, r.notificacionId, r.tareaId);
    await db.query(
      `UPDATE fid_inscripciones
          SET paso_actual = $2,
              proximo_paso_en = (
                SELECT min(programada_para) FROM fid_pasos_ejecutados
                 WHERE inscripcion_id = $1 AND resultado = 'pendiente'
              ),
              estado = CASE
                WHEN NOT EXISTS (
                  SELECT 1 FROM fid_pasos_ejecutados
                   WHERE inscripcion_id = $1 AND resultado = 'pendiente'
                ) THEN 'completada' ELSE estado END,
              cerrada_en = CASE
                WHEN NOT EXISTS (
                  SELECT 1 FROM fid_pasos_ejecutados
                   WHERE inscripcion_id = $1 AND resultado = 'pendiente'
                ) THEN now() ELSE cerrada_en END
        WHERE id = $1`,
      [p.inscripcion_id, p.paso]
    );

    out.push({ inscripcionId: p.inscripcion_id, paso: p.paso, resultado: r.resultado });
  }

  return out;
}

async function marcarPaso(
  db: PoolClient,
  pasoId: string,
  resultado: "enviado" | "omitido" | "tarea",
  motivo: string | null,
  notificacionId?: string,
  tareaId?: string
): Promise<void> {
  await db.query(
    `UPDATE fid_pasos_ejecutados
        SET resultado = $2, motivo_omision = $3, ejecutada_en = now(),
            notificacion_id = $4, tarea_id = $5
      WHERE id = $1`,
    [pasoId, resultado, motivo, notificacionId ?? null, tareaId ?? null]
  );
}

// ---------------------------------------------------------------------
// LA ATRIBUCIÓN (§1)
// ---------------------------------------------------------------------

/**
 * Liga la cita o la venta que trajo de vuelta al cliente.
 *
 * MISMA LÓGICA DE VENTANA QUE EL 14, y por los mismos motivos: la
 * ventana arranca en la inscripción y la atribución queda LIGADA al
 * registro, no inferida de una coincidencia de fechas.
 *
 * Y la conversión CORTA la secuencia: el cliente volvió, no hay nada que
 * seguir recordándole.
 */
export async function conciliarConversiones(
  db: PoolClient,
  tenantId: string,
  ventanaDias = 60
): Promise<number> {
  const porCita = await db.query(
    `UPDATE fid_inscripciones i
        SET estado = 'convertida', cerrada_en = now(), proximo_paso_en = NULL,
            convertida_cita_id = c.id
       FROM citas c
       JOIN pacientes pa ON pa.id = c.paciente_id
      WHERE i.tenant_id = $1
        AND i.estado = 'activa'
        AND pa.propietario_id = i.propietario_id
        AND c.tenant_id = $1
        AND c.estado NOT IN ('cancelada', 'no_show')
        AND c.creado_en >= i.inscrita_en
        AND c.creado_en <= i.inscrita_en + ($2::int || ' days')::interval`,
    [tenantId, ventanaDias]
  );

  const porVenta = await db.query(
    `UPDATE fid_inscripciones i
        SET estado = 'convertida', cerrada_en = now(), proximo_paso_en = NULL,
            convertida_cuenta_id = v.id, monto_atribuido = v.total
       FROM (
         SELECT cu.id, cu.propietario_id, cu.cerrada_en,
                sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)) AS total
           FROM vta_cuentas cu
           JOIN vta_cargos c ON c.cuenta_id = cu.id AND c.anulado_en IS NULL
          WHERE cu.tenant_id = $1 AND cu.estado = 'cobrada'
          GROUP BY cu.id, cu.propietario_id, cu.cerrada_en
       ) v
      WHERE i.tenant_id = $1
        AND i.estado = 'activa'
        AND i.convertida_cita_id IS NULL
        AND v.propietario_id = i.propietario_id
        AND v.cerrada_en >= i.inscrita_en
        AND v.cerrada_en <= i.inscrita_en + ($2::int || ' days')::interval`,
    [tenantId, ventanaDias]
  );

  // Los pasos pendientes de lo convertido se marcan omitidos con su
  // motivo: si no, quedarían «pendientes» para siempre y la pantalla
  // mostraría trabajo que nadie tiene que hacer.
  await db.query(
    `UPDATE fid_pasos_ejecutados pe
        SET resultado = 'omitido', motivo_omision = 'convertida', ejecutada_en = now()
      WHERE pe.tenant_id = $1 AND pe.resultado = 'pendiente'
        AND EXISTS (
          SELECT 1 FROM fid_inscripciones i
           WHERE i.id = pe.inscripcion_id AND i.estado <> 'activa'
        )`,
    [tenantId]
  );

  return (porCita.rowCount ?? 0) + (porVenta.rowCount ?? 0);
}

// ---------------------------------------------------------------------
// EL PROTOCOLO DE FALLECIMIENTO (§6)
// ---------------------------------------------------------------------

export interface ResultadoFallecimiento {
  /** Citas futuras canceladas. Ver la nota en el paso 1. */
  citasCanceladas: number;
  oportunidadesDescartadas: number;
  inscripcionesCortadas: number;
  campanasExcluidas: number;
  condolenciaProgramada: boolean;
}

/**
 * Todo lo que pasa cuando muere una mascota, EN LA MISMA TRANSACCIÓN.
 *
 * El prompt lo pide así y la razón es concreta: si la cancelación de
 * avisos fallara después de haber dado de baja a la mascota, el job de
 * la noche le mandaría el recordatorio de la vacuna al dueño. En una
 * transacción, o pasa todo o no pasa nada.
 *
 * LO QUE HACE, EN ORDEN:
 *
 *  1. cancela las notificaciones PENDIENTES de esa mascota;
 *  2. descarta sus oportunidades abiertas con motivo «fallecimiento»;
 *  3. corta sus inscripciones en programas;
 *  4. la excluye de las campañas en curso;
 *  5. programa la condolencia, SI la clínica la activó.
 *
 * NO MANDA NADA POR SÍ MISMO. La condolencia es opcional, con texto
 * aprobado de antemano, y sale al día siguiente.
 */
export async function protocoloDeFallecimiento(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<ResultadoFallecimiento> {
  const pa = await db.query<{ propietario_id: string | null; nombre: string }>(
    `SELECT propietario_id, nombre FROM pacientes WHERE id = $1 AND tenant_id = $2`,
    [pacienteId, tenantId]
  );
  if (pa.rows.length === 0) throw new Error("Esa mascota no existe en esta clínica.");
  const propietarioId = pa.rows[0].propietario_id;

  // ---------------------------------------------------------------
  // 1. LAS CITAS FUTURAS, Y POR QUÉ NO «LAS NOTIFICACIONES
  //    PENDIENTES».
  //
  // El prompt pide cancelar «las notificaciones pendientes de esa
  // mascota (recordatorios, cumpleaños, preventivos, seguimientos)». Lo
  // busqué en el esquema y NO HAY COLA DE NOTIFICACIONES:
  // `notificaciones.estado` admite 'simulada', 'enviada' y 'fallida', y
  // nada más. Las notificaciones se EMITEN en el momento, no se
  // programan — el job nocturno las genera cada noche mirando el estado
  // del paciente.
  //
  // O sea que los cuatro avisos que el prompt nombra ya dejan de salir
  // solos: el job los filtra por `pacientes.estado`, que es el arreglo
  // que quedó del trabajo de nacimiento y estado del paciente. No hay
  // nada que cancelar ahí, y cancelar algo que no existe habría sido un
  // UPDATE que afecta cero filas y un informe que dice que canceló.
  //
  // Lo que SÍ queda pendiente de verdad es una CITA FUTURA: si no se
  // cancela, la clínica se queda esperando a una mascota que murió y el
  // hueco de agenda no se libera. Eso es lo que se cancela acá.
  const citas = await db.query(
    `UPDATE citas
        SET estado = 'cancelada',
            motivo_cancelacion = 'La mascota falleció.'
      WHERE tenant_id = $1 AND paciente_id = $2
        AND estado NOT IN ('cancelada', 'completada', 'no_show')
        AND fecha >= CURRENT_DATE`,
    [tenantId, pacienteId]
  );

  // 2. Las oportunidades.
  const op = await db.query(
    `UPDATE crm_oportunidades
        SET estado = 'descartada', motivo_descarte = 'La mascota falleció.', cerrada_en = now()
      WHERE tenant_id = $1 AND paciente_id = $2
        AND estado IN ('detectada', 'contactada')`,
    [tenantId, pacienteId]
  );

  // 3. Las inscripciones.
  const cortadas = await cortar(db, tenantId, { pacienteId }, "fallecimiento");

  // 4. Las campañas en curso: el cliente queda excluido de lo que
  // todavía no se envió.
  let campanas = 0;
  if (propietarioId) {
    const c = await db.query(
      `UPDATE crm_campana_destinatarios d
          SET grupo = 'excluido', motivo = 'mascota_de_baja'
        WHERE d.tenant_id = $1 AND d.propietario_id = $2
          AND d.enviado_en IS NULL AND d.grupo = 'envio'`,
      [tenantId, propietarioId]
    );
    campanas = c.rowCount ?? 0;
  }

  // 5. La condolencia, si está activa.
  let condolencia = false;
  if (propietarioId) {
    const prog = await programa(db, tenantId, "fallecimiento");
    const cond = prog.configuracion.condolencia;
    if (prog.activo && cond?.activa) {
      const r = await db.query<{ id: string }>(
        `INSERT INTO fid_inscripciones
           (tenant_id, programa_id, tipo, propietario_id, paciente_id, clave_dedupe,
            proximo_paso_en)
         VALUES ($1,$2,'fallecimiento',$3,$4,$5,
                 CURRENT_DATE + ($6::int || ' days')::interval)
         ON CONFLICT (tenant_id, clave_dedupe) WHERE estado = 'activa' DO NOTHING
         RETURNING id`,
        [
          tenantId,
          prog.id,
          propietarioId,
          pacienteId,
          `condolencia:${pacienteId}`,
          cond.diaSiguiente,
        ]
      );
      if (r.rows.length > 0) {
        condolencia = true;
        await db.query(
          `INSERT INTO fid_pasos_ejecutados (tenant_id, inscripcion_id, paso, programada_para)
           VALUES ($1,$2,1, CURRENT_DATE + ($3::int || ' days')::interval)`,
          [tenantId, r.rows[0].id, cond.diaSiguiente]
        );
        if (cond.tarjeta) {
          await crearTarea(db, tenantId, null, {
            propietarioId,
            pacienteId,
            titulo: `Enviar tarjeta firmada por ${pa.rows[0].nombre}`,
            detalle: "La clínica activó la tarjeta física en el protocolo de fallecimiento.",
            origen: "fidelizacion",
          }).catch(() => undefined);
        }
      }
    }
  }

  if (propietarioId) {
    await registrarInteraccion(db, {
      tenantId,
      propietarioId,
      pacienteId,
      tipo: "nota_manual",
      origenTabla: "fid_inscripciones",
      resumen: `Protocolo de fallecimiento de ${pa.rows[0].nombre}`,
      nota:
        `Se cancelaron ${citas.rowCount ?? 0} cita(s) futura(s), se descartaron ` +
        `${op.rowCount ?? 0} oportunidad(es), se cortaron ${cortadas} inscripción(es) y ` +
        `quedó excluida de ${campanas} campaña(s) en curso.`,
    }).catch(() => undefined);
  }

  return {
    citasCanceladas: citas.rowCount ?? 0,
    oportunidadesDescartadas: op.rowCount ?? 0,
    inscripcionesCortadas: cortadas,
    campanasExcluidas: campanas,
    condolenciaProgramada: condolencia,
  };
}

/**
 * Lo que se canceló, para avisarlo al REACTIVAR una mascota.
 *
 * NO SE REPROGRAMA SOLO, y el prompt es explícito: se le dice al usuario
 * qué se canceló para que decida. Reprogramar automáticamente avisos que
 * alguien canceló por un fallecimiento —aunque haya sido un error— es
 * arriesgarse a mandarle el recordatorio de la vacuna al dueño de una
 * mascota que sí murió.
 */
export async function queSeCancelo(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<{ avisos: number; oportunidades: number; inscripciones: number; lectura: string }> {
  const r = await db.query<{ avisos: number; oportunidades: number; inscripciones: number }>(
    `SELECT
       (SELECT count(*)::int FROM citas
         WHERE tenant_id = $1 AND paciente_id = $2 AND estado = 'cancelada'
           AND motivo_cancelacion LIKE '%falleci%') AS avisos,
       (SELECT count(*)::int FROM crm_oportunidades
         WHERE tenant_id = $1 AND paciente_id = $2 AND estado = 'descartada'
           AND motivo_descarte LIKE '%falleci%') AS oportunidades,
       (SELECT count(*)::int FROM fid_inscripciones
         WHERE tenant_id = $1 AND paciente_id = $2 AND motivo_corte = 'fallecimiento') AS inscripciones`,
    [tenantId, pacienteId]
  );
  const f = r.rows[0];
  return {
    avisos: f.avisos,
    oportunidades: f.oportunidades,
    inscripciones: f.inscripciones,
    lectura:
      f.avisos + f.oportunidades + f.inscripciones === 0
        ? "No había nada pendiente que cancelar."
        : `Al dar de baja se cancelaron ${f.avisos} cita(s), ${f.oportunidades} ` +
          `oportunidad(es) y ${f.inscripciones} programa(s). ` +
          `NO se reprograman solos: revise qué corresponde volver a poner.`,
  };
}

export async function inscripcionesDe(
  db: PoolClient,
  tenantId: string,
  filtros: { propietarioId?: string; estado?: string; tipo?: TipoPrograma; limite?: number } = {}
): Promise<Array<Inscripcion & { cliente: string; paciente: string | null; pasos: number; pasosHechos: number }>> {
  const args: unknown[] = [tenantId];
  let extra = "";
  if (filtros.propietarioId) {
    args.push(filtros.propietarioId);
    extra += ` AND i.propietario_id = $${args.length}`;
  }
  if (filtros.estado) {
    args.push(filtros.estado);
    extra += ` AND i.estado = $${args.length}`;
  }
  if (filtros.tipo) {
    args.push(filtros.tipo);
    extra += ` AND i.tipo = $${args.length}`;
  }

  const r = await db.query<{
    id: string;
    tipo: TipoPrograma;
    propietario_id: string;
    cliente: string;
    paciente_id: string | null;
    paciente: string | null;
    paso_actual: number;
    estado: Inscripcion["estado"];
    motivo_corte: string | null;
    proximo_paso_en: string | null;
    inscrita_en: Date;
    pasos: number;
    pasos_hechos: number;
  }>(
    `SELECT i.id, i.tipo, i.propietario_id, p.nombre AS cliente,
            i.paciente_id, pa.nombre AS paciente,
            i.paso_actual, i.estado, i.motivo_corte, i.proximo_paso_en::text,
            i.inscrita_en,
            (SELECT count(*)::int FROM fid_pasos_ejecutados pe WHERE pe.inscripcion_id = i.id) AS pasos,
            (SELECT count(*)::int FROM fid_pasos_ejecutados pe
              WHERE pe.inscripcion_id = i.id AND pe.resultado <> 'pendiente') AS pasos_hechos
       FROM fid_inscripciones i
       JOIN propietarios p ON p.id = i.propietario_id
       LEFT JOIN pacientes pa ON pa.id = i.paciente_id
      WHERE i.tenant_id = $1${extra}
      ORDER BY i.inscrita_en DESC
      LIMIT ${Math.max(1, Math.min(500, filtros.limite ?? 200))}`,
    args
  );

  return r.rows.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    pasoActual: f.paso_actual,
    estado: f.estado,
    motivoCorte: f.motivo_corte,
    proximoPasoEn: f.proximo_paso_en,
    inscritaEn: f.inscrita_en.toISOString(),
    pasos: f.pasos,
    pasosHechos: f.pasos_hechos,
  }));
}
