import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA LÍNEA DE TIEMPO DE INTERACCIONES — prompt 03, secciones 1 a 3.
//
// `registrarInteraccion` es el punto único. Lo llaman los puntos únicos
// que cada módulo ya tiene —`crearCita`, el cierre de atención, la
// emisión de comprobantes, los cobros, `emitirNotificacion`— y SIEMPRE
// dentro de la misma transacción que el registro de origen. Por eso
// recibe el mismo `db` que el origen y no abre su propia conexión: si la
// cita se va atrás, su evento también. No puede existir un evento sin su
// origen ni un origen sin su evento.
//
// NUNCA COPIA EL CONTENIDO DEL ORIGEN. Guarda el tipo, cuándo pasó y
// dónde está el registro que lo cuenta. `resumen` es cómo se NOMBRA el
// evento en una lista ("Cita del 12 de marzo"), no el contenido: si
// alguien corrige la nota médica, el evento no queda diciendo la versión
// vieja porque nunca la tuvo.
//
// FALLAR ACÁ NO PUEDE TUMBAR EL ORIGEN. Una cita que no se agenda porque
// su evento de CRM falló sería el CRM rompiendo la clínica. Así que el
// registro atrapa su propio error y lo deja en el log; lo único que
// nunca se traga es un error de programación en los argumentos, que se
// ve en desarrollo.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

export type TipoInteraccion =
  | "cliente_registrado"
  /* Anexo 07-03, B3: qué cliente lo trajo. */
  | "cliente_referido"
  /* Dos fichas duplicadas pasaron a ser una (anexo 07-03, B1). */
  | "cliente_unificado"
  /* La receta de la consulta, revisada con IA (punto 11 de la cola). */
  | "receta_validada"
  /* Los seis del 15b. Van juntos en la migración 193: esta unión y
     `crm_tipos_evento` son el mismo dato en dos lugares, y el 109 ya
     mostró lo que pasa cuando uno se adelanta al otro. */
  | "paquete_vendido"
  | "paquete_consumido"
  | "paquete_vencido"
  | "paquete_cancelado"
  | "beneficio_otorgado"
  | "beneficio_aplicado"
  /* Presupuestos (prompt 08b, A1). */
  | "presupuesto_emitido"
  | "presupuesto_respondido"
  | "mascota_registrada"
  | "cita_agendada"
  | "cita_confirmada"
  | "cita_reprogramada"
  | "cita_cancelada"
  | "cita_no_presentada"
  | "cita_completada"
  | "llegada"
  | "atencion_cerrada"
  | "vacuna_aplicada"
  | "desparasitacion"
  | "receta_emitida"
  | "estudio_laboratorio"
  // La carga de una imagen o un documento al expediente (revisión del
  // 2026-11-27). EL CÓDIGO YA ESTABA EN `crm_tipos_evento` y faltaba
  // acá: el catálogo de la base y esta unión son dos listas del mismo
  // concepto, y esta se había quedado atrás.
  | "documento_adjunto"
  | "grooming"
  | "consentimiento_firmado"
  /* Cobranza amable (prompt 10a, §4): le recordamos el saldo. */
  | "recordatorio_saldo"
  | "caso_abierto"
  | "caso_cerrado"
  | "comprobante_emitido"
  | "comprobante_aceptado"
  | "comprobante_rechazado"
  | "cobro"
  | "anticipo"
  | "abono"
  | "encargo_creado"
  | "encargo_recibido"
  | "encargo_entregado"
  | "mensaje_enviado"
  | "mensaje_respondido"
  | "consentimiento_cambiado"
  | "nota_manual"
  // El CRM completo (prompt 14). Los nueve códigos están también en
  // `crm_tipos_evento`, y eso es una duplicación conocida: esta unión no
  // se puede derivar de la base en tiempo de compilación.
  //
  // Lo que cierra el agujero no es un comentario: es la sección 10 de
  // `verificar_crm_14.ts`, que exige que los nueve estén en
  // `crm_tipos_evento`. Se agregó junto con estos tipos, después de que
  // «documento_adjunto» ya hubiera quedado atrás una vez.
  //
  // CORRECCIÓN DEL 2026-11-30: este comentario decía
  // «verificar_tipos_interaccion.ts», un archivo QUE NO EXISTE. Lo
  // encontré buscándolo para correrlo. El chequeo sí existe —está en el
  // verificador del 14— pero un comentario que nombra un archivo
  // inexistente hace perder el tiempo a quien lo busca, y es el mismo
  // defecto que «los nombres deben describir lo real».
  //
  // LO QUE SIGUE FALTANDO, y queda dicho: ese chequeo mira solo los
  // NUEVE del 14. Un tipo agregado después a esta unión y no al catálogo
  // de la base no lo detecta nadie.
  | "oportunidad_detectada"
  | "oportunidad_contactada"
  | "oportunidad_convertida"
  | "oportunidad_descartada"
  | "campana_enviada"
  | "tarea_creada"
  | "tarea_cerrada"
  | "llamada_registrada"
  | "visita_registrada"
  // La mascota cambió de dueño (secciones 5 y 6 del prompt de las colas
  // de la migración). Su fila de `crm_tipos_evento` la pone la migración
  // 236, en el mismo cambio: esta unión y ese catálogo son el mismo dato
  // en dos lugares, y ya hubo dos tipos que quedaron en uno solo.
  | "dueno_cambiado"
  // Controlados (prompt 19 §11). Sus filas de `crm_tipos_evento` las
  // pone la migración 251, en el mismo cambio.
  | "controlado_administrado"
  | "controlado_dispensado"
  // El cliente contestó «¿cómo sigue?» desde su app (fase 2 de la app
  // del cliente). Su fila de `crm_tipos_evento` la pone la migración
  // 239, en el mismo cambio y por el mismo motivo que la de arriba.
  | "seguimiento_respondido"
  // El cliente tocó una promoción en su app (prompt 17). Se registra
  // UNA VEZ por banner —`registrarInteraccion` deduplica por tipo y
  // origen—, así que la ficha dice «Tocó la promoción X» y no la
  // repite cada vez que vuelve a entrar. Su fila de
  // `crm_tipos_evento` la pone la migración 251, en el mismo cambio y
  // por el mismo motivo que las dos de arriba.
  | "banner_tocado"
  // Comparte y gana (prompt 17b). Ganar y canjear son dos hechos
  // distintos y pueden estar en meses distintos: una sola línea
  // taparía uno de los dos. Sus filas de `crm_tipos_evento` las pone
  // la migración 253, en el mismo cambio.
  | "premio_ganado"
  | "premio_canjeado"
  /* La limpieza dental (punto 27). Va junto con su fila de
     `crm_tipos_evento` en la migración 314: esta unión y esa tabla son
     el mismo dato en dos lugares, y la 109 ya mostró lo que pasa cuando
     uno se adelanta al otro. */
  | "limpieza_dental";

export interface SolicitudInteraccion {
  tenantId: string;
  tipo: TipoInteraccion;
  propietarioId?: string | null;
  pacienteId?: string | null;
  /** Cuándo PASÓ. Por defecto, ahora. La reconstrucción manda la real. */
  ocurridoEn?: Date | string;
  origenTabla: string;
  origenId?: string | null;
  personaId?: string | null;
  resumen?: string | null;
  canal?: string | null;
  finalidad?: string | null;
  nota?: string | null;
}

/**
 * Registra un evento en la línea de tiempo.
 *
 * Devuelve el id del evento, o `null` si ya existía (mismo tipo y mismo
 * origen) o si no se pudo registrar. Quien llama no necesita el id para
 * nada: el evento es un efecto, no el resultado de su operación.
 */
export async function registrarInteraccion(
  db: EjecutorSql,
  s: SolicitudInteraccion
): Promise<string | null> {
  // Un evento tiene que ser de alguien. Si el llamador no sabe de quién
  // —un cobro sin cliente, una venta de mostrador anónima—, no hay línea
  // de tiempo donde ponerlo y no se registra nada. No es un error: es
  // una venta sin cliente.
  if (!s.propietarioId && !s.pacienteId) return null;

  // Si vino el paciente y no el cliente, el cliente se deduce: la
  // mascota siempre tiene dueño, y la línea de tiempo del cliente tiene
  // que mostrar lo que le pasó a sus mascotas.
  let propietarioId = s.propietarioId ?? null;
  if (!propietarioId && s.pacienteId) {
    try {
      const p = await db.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM pacientes WHERE id = $1`,
        [s.pacienteId]
      );
      propietarioId = p.rows[0]?.propietario_id ?? null;
    } catch {
      /* sin dueño resuelto, el evento igual sirve para la mascota */
    }
  }

  try {
    const r = await db.query<{ id: string }>(
      `INSERT INTO crm_interacciones
         (tenant_id, propietario_id, paciente_id, tipo, ocurrido_en, origen_tabla, origen_id,
          persona_id, resumen, canal, finalidad, nota)
       VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz, now()),$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (tipo, origen_tabla, origen_id) WHERE origen_id IS NOT NULL
         DO NOTHING
       RETURNING id`,
      [
        s.tenantId,
        propietarioId,
        s.pacienteId ?? null,
        s.tipo,
        s.ocurridoEn ?? null,
        s.origenTabla,
        s.origenId ?? null,
        s.personaId ?? null,
        s.resumen ?? null,
        s.canal ?? null,
        s.finalidad ?? null,
        s.nota ?? null,
      ]
    );
    return r.rows[0]?.id ?? null;
  } catch (err) {
    // El CRM no tumba la operación que lo llamó.
    console.error(
      `[crm] no se pudo registrar la interacción ${s.tipo} de ${s.origenTabla}:`,
      (err as Error).message
    );
    return null;
  }
}

// ---------------------------------------------------------------------
// LECTURA
//
// EL DETALLE CLÍNICO SOLO LO VE QUIEN PUEDE. El tipo, la fecha y el
// enlace los ve todo el personal —la recepción necesita saber que hubo
// una visita para atender el teléfono—, pero el resumen y la nota de un
// evento marcado como clínico se reemplazan por una leyenda cuando quien
// mira no es médico. No se oculta el evento: ocultarlo le haría creer a
// la recepción que ese día no pasó nada.
// ---------------------------------------------------------------------

export interface FiltrosLinea {
  propietarioId?: string;
  pacienteId?: string;
  tipos?: string[];
  modulo?: string;
  desde?: string;
  hasta?: string;
  limite?: number;
}

export interface EventoLinea {
  id: string;
  tipo: string;
  etiqueta: string;
  modulo: string;
  clinico: boolean;
  ocurrido_en: string;
  origen_tabla: string;
  origen_id: string | null;
  /** Si el registro de origen todavía existe. */
  origen_existe: boolean;
  resumen: string | null;
  canal: string | null;
  finalidad: string | null;
  nota: string | null;
  persona_nombre: string | null;
  paciente_id: string | null;
  paciente_nombre: string | null;
  propietario_id: string | null;
}

/**
 * LA LÍNEA DE TIEMPO DEL QUE SOBREVIVIÓ MUESTRA LA DE LOS DOS
 * (anexo 07-03, B1).
 *
 * `crm_interacciones` prohíbe UPDATE con un trigger: las filas del
 * absorbido no se pueden repuntar al sobreviviente, y eso es a
 * propósito —son la prueba de lo que pasó—. Entonces la unión se hace
 * en la LECTURA: se piden los eventos de todos los ids de la cadena.
 *
 * Sin esto, unificar dos fichas le borraría al cliente la mitad de su
 * historia de la pantalla, que es exactamente lo contrario de lo que la
 * fusión promete.
 */
async function idsDeLaCadena(
  db: PoolClient,
  tabla: "propietarios" | "pacientes",
  id: string
): Promise<string[]> {
  const r = await db.query<{ id: string }>(
    `WITH RECURSIVE absorbidos AS (
       SELECT id FROM ${tabla} WHERE id = $1
       UNION
       SELECT t.id FROM ${tabla} t JOIN absorbidos a ON t.unificado_hacia_id = a.id
     )
     SELECT id FROM absorbidos`,
    [id]
  );
  return r.rows.map((f) => f.id);
}

export async function lineaDeInteracciones(
  db: PoolClient,
  filtros: FiltrosLinea,
  puedeVerClinico: boolean
): Promise<EventoLinea[]> {
  const cond: string[] = [];
  const val: unknown[] = [];
  const agregar = (sql: string, v: unknown) => {
    val.push(v);
    cond.push(sql.replace("$?", `$${val.length}`));
  };

  // Los eventos de las fichas absorbidas, además de los propios.
  if (filtros.propietarioId) {
    const ids = await idsDeLaCadena(db, "propietarios", filtros.propietarioId);
    agregar("i.propietario_id = ANY($?::uuid[])", ids);
  }
  if (filtros.pacienteId) {
    const ids = await idsDeLaCadena(db, "pacientes", filtros.pacienteId);
    agregar("i.paciente_id = ANY($?::uuid[])", ids);
  }
  if (filtros.tipos && filtros.tipos.length > 0) agregar("i.tipo = ANY($?)", filtros.tipos);
  if (filtros.modulo) agregar("t.modulo = $?", filtros.modulo);
  if (filtros.desde) agregar("i.ocurrido_en >= $?::date", filtros.desde);
  if (filtros.hasta) agregar("i.ocurrido_en < ($?::date + interval '1 day')", filtros.hasta);

  const limite = Math.min(filtros.limite ?? 200, 500);

  const r = await db.query<EventoLinea>(
    `SELECT i.id, i.tipo, t.etiqueta, t.modulo, t.clinico, i.ocurrido_en,
            i.origen_tabla, i.origen_id,
            i.resumen, i.canal, i.finalidad, i.nota,
            p.nombre AS persona_nombre,
            i.paciente_id, pa.nombre AS paciente_nombre, i.propietario_id
       FROM crm_interacciones i
       JOIN crm_tipos_evento t ON t.codigo = i.tipo
       LEFT JOIN personas p ON p.id = i.persona_id
       LEFT JOIN pacientes pa ON pa.id = i.paciente_id
      ${cond.length > 0 ? `WHERE ${cond.join(" AND ")}` : ""}
      ORDER BY i.ocurrido_en DESC, i.creado_en DESC
      LIMIT ${limite}`,
    val
  );

  // ¿Sigue existiendo el origen? Se pregunta por tabla, en lote: una
  // consulta por evento serían doscientas consultas para una pantalla.
  const porTabla = new Map<string, string[]>();
  for (const e of r.rows) {
    if (!e.origen_id) continue;
    if (!TABLAS_DE_ORIGEN.has(e.origen_tabla)) continue;
    const lista = porTabla.get(e.origen_tabla) ?? [];
    lista.push(e.origen_id);
    porTabla.set(e.origen_tabla, lista);
  }
  const vivos = new Set<string>();
  for (const [tabla, ids] of porTabla) {
    const q = await db.query<{ id: string }>(
      `SELECT id FROM ${tabla} WHERE id = ANY($1)`,
      [ids]
    );
    for (const f of q.rows) vivos.add(`${tabla}:${f.id}`);
  }

  return r.rows.map((e) => ({
    ...e,
    origen_existe: !e.origen_id || vivos.has(`${e.origen_tabla}:${e.origen_id}`),
    resumen:
      e.clinico && !puedeVerClinico
        ? "Detalle clínico: lo ve el personal médico"
        : e.resumen,
    nota: e.clinico && !puedeVerClinico ? null : e.nota,
  }));
}

/**
 * Las tablas que un evento puede referenciar.
 *
 * Es una lista blanca porque `origen_tabla` se interpola en el SQL para
 * preguntar si el registro vive. Sin la lista, un valor raro en esa
 * columna sería una inyección; con la lista, lo peor que pasa es que un
 * origen desconocido se reporte como "no se puede verificar".
 */
const TABLAS_DE_ORIGEN = new Set([
  "propietarios",
  "archivos",
  "exp_atencion_items",
  "pacientes",
  "citas",
  "atenciones",
  "cuidados_preventivos",
  "recetas",
  "casos",
  "exp_estudios_lab",
  "exp_grooming",
  "exp_consentimientos",
  "fact_comprobantes",
  "vta_cobros",
  "vta_anticipos",
  "vta_abonos",
  "vta_encargos",
  "crm_mensajes",
  "crm_respuestas",
  "crm_consentimiento_historial",
]);

/** Una nota que escribe la recepción. Es el único evento que no tiene otro origen. */
export async function agregarNota(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId?: string;
    pacienteId?: string;
    texto: string;
    personaId: string;
  }
): Promise<string> {
  if (!datos.texto?.trim()) {
    throw new Error("Una nota sin texto no dice nada: escribí qué pasó.");
  }
  const r = await db.query<{ id: string }>(
    `INSERT INTO crm_interacciones
       (tenant_id, propietario_id, paciente_id, tipo, ocurrido_en, origen_tabla, persona_id,
        resumen, nota)
     VALUES ($1,$2,$3,'nota_manual',now(),'crm_interacciones',$4,$5,$6)
     RETURNING id`,
    [
      tenantId,
      datos.propietarioId ?? null,
      datos.pacienteId ?? null,
      datos.personaId,
      datos.texto.trim().slice(0, 120),
      datos.texto.trim(),
    ]
  );
  return r.rows[0].id;
}

export async function tiposDeEvento(
  db: PoolClient
): Promise<Array<{ codigo: string; etiqueta: string; modulo: string; clinico: boolean }>> {
  const r = await db.query<{
    codigo: string;
    etiqueta: string;
    modulo: string;
    clinico: boolean;
  }>(`SELECT codigo, etiqueta, modulo, clinico FROM crm_tipos_evento ORDER BY orden, etiqueta`);
  return r.rows;
}
