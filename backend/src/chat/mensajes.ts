import { PoolClient } from "pg";
import { ChatInvalido, participacion } from "./conversaciones";

// ---------------------------------------------------------------------
// LOS MENSAJES DEL CHAT INTERNO — prompt 18, §2.
//
// PORTADO de `routes/mensajeria.ts` y de `HiloConversacion.tsx` de
// NutriSmart, incluidos **los tres defectos que ellos ya habían
// encontrado y arreglado**. Se portan los arreglos, no solo el código:
//
//   1. **`creado_en` viaja como TEXTO con microsegundos.** El sondeo
//      reenvía la marca del último mensaje que tiene como `desde=`. Si
//      el servidor la serializa con `toISOString()` —milisegundos— y la
//      columna guarda microsegundos, `creado_en > '…21.015Z'` sigue
//      siendo cierto para el mismo mensaje: **vuelve en cada sondeo,
//      para siempre**. Pasó en NutriSmart y el autor veía su propio
//      mensaje multiplicarse cada cinco segundos. De ahí
//      `CREADO_EN_UTC`.
//   2. **La cadena `desde` se pasa a Postgres tal cual**, sin
//      `new Date()`: un `Date` de JavaScript solo guarda milisegundos y
//      convertir acá tira los microsegundos, que es el mismo defecto
//      por otra puerta.
//   3. **El cliente deduplica por id** al mezclar. Es el cinturón: aunque
//      el servidor repita algo ya visto —un reintento, dos pestañas, una
//      carrera entre la carga inicial y el primer sondeo—, en pantalla
//      no se duplica.
//
// ---------------------------------------------------------------------
// POR QUÉ EL CHAT NO USA `emitirNotificacion`
// ---------------------------------------------------------------------
//
// El §3 pide avisos, y la tentación es mandar cada mensaje por el
// mecanismo de notificaciones que ya existe. No se hace, por dos motivos
// concretos:
//
//   · UNA FILA DE `notificaciones` POR MENSAJE DEJARÍA LA CAMPANA
//     INSERVIBLE. Una clínica chica se manda cien mensajes por día; la
//     campana es para «el informe está listo» y «mañana tiene 14 citas».
//   · `emitirNotificacion` existe para decidir si un mensaje SALE de la
//     clínica —consentimiento, canal, plantilla de correo— y además
//     manda el correo. Un mensaje de chat no sale a ningún lado.
//
// El contador del chat es su propio contador (`chat_participantes`), y la
// mención —lo único que el prompt pide que llegue aunque la conversación
// esté silenciada— se marca con `mencion_pendiente`. El aviso push de la
// PWA queda pendiente y declarado: este repositorio todavía no tiene
// infraestructura de push (no hay `pushManager` ni suscripciones).
// ---------------------------------------------------------------------

const MAX_CONTENIDO = 4000;
/** Cinco minutos para editar, como pide el §2. */
const MINUTOS_PARA_EDITAR = 5;

/**
 * La marca de tiempo con microsegundos, calificada por su tabla.
 *
 * LLEVA ALIAS OBLIGATORIO porque `personas` también tiene `creado_en`:
 * la primera versión usaba `creado_en` a secas y Postgres respondió
 * «column reference "creado_en" is ambiguous» en la consulta del hilo,
 * que une el mensaje con su autor. Lo encontró el verificador.
 */
const creadoEnUtc = (tabla: string) =>
  `to_char(${tabla}.creado_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS creado_en`;

export type ContextoTipo = "paciente" | "atencion" | "cita" | "cuenta";

/**
 * Qué permiso hace falta para ver cada clase de registro ligado.
 *
 * ES LA MISMA TABLA QUE USAN LAS PANTALLAS, y por eso el enlace del
 * mensaje no puede mostrar más que lo que la persona vería entrando por
 * la puerta normal.
 */
const PERMISO_DEL_CONTEXTO: Record<ContextoTipo, string> = {
  paciente: "expediente.ver",
  atencion: "expediente.ver",
  cita: "agenda.ver",
  cuenta: "caja.ver",
};

export interface MensajeDeChat {
  id: string;
  autorId: string;
  autor: string;
  /**
   * «persona» es lo que alguien escribió. «sistema» es un aviso del
   * hilo —«agregó a Ana», «salió del grupo»—, que se pinta como una
   * línea gris en medio y no como una burbuja.
   *
   * El autor de un aviso del sistema es QUIEN LO PROVOCÓ, no una fila
   * fantasma: saber quién agregó a quién es el dato que importa.
   */
  tipo: "persona" | "sistema";
  contenido: string;
  creadoEn: string;
  editado: boolean;
  eliminado: boolean;
  mio: boolean;
  menciones: string[];
  contexto: {
    tipo: ContextoTipo;
    id: string;
    /** `null` cuando quien lee no puede ver ese registro. */
    etiqueta: string | null;
    enlace: string | null;
  } | null;
  /**
   * EL ADJUNTO (§2): una imagen o un PDF.
   *
   * Es un `archivos` con `chat_conversacion_id`, y su RLS exige ser
   * PARTICIPANTE —migración 196—. No hace falta filtrarlo acá: si quien
   * consulta no es participante, no llegó hasta este mensaje.
   */
  adjunto: { id: string; nombre: string; tipo: string | null; tamano: number | null } | null;
}

/**
 * La etiqueta y el enlace de un contexto, CON LOS PERMISOS DE QUIEN LEE.
 *
 * Si la persona no puede ver ese registro, devuelve etiqueta y enlace en
 * `null` y la pantalla escribe «sin acceso» (§2). No se filtra ni el
 * nombre del paciente: por eso el mensaje guarda el id y no una copia
 * del texto.
 */
export async function resolverContexto(
  db: PoolClient,
  tenantId: string,
  tipo: ContextoTipo,
  id: string,
  permisos: Set<string>
): Promise<{ etiqueta: string | null; enlace: string | null }> {
  if (!permisos.has(PERMISO_DEL_CONTEXTO[tipo])) return { etiqueta: null, enlace: null };

  if (tipo === "paciente") {
    // LA ETIQUETA IDENTIFICA AL PACIENTE, no solo lo nombra (revision
    // del chat del 2026-11-30): «Cleo» a secas no alcanza en una clinica
    // con tres Cleo. Raza y numero de expediente son lo que la recepcion
    // usa para estar segura de que hablan del mismo.
    const r = await db.query<{
      nombre: string;
      raza: string | null;
      especie: string | null;
      numero_expediente: string | null;
    }>(
      `SELECT nombre, raza, especie, numero_expediente::text
         FROM pacientes WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (r.rowCount === 0) return { etiqueta: null, enlace: null };
    const f = r.rows[0];
    const partes = [f.nombre, f.raza ?? f.especie, f.numero_expediente ? `N.º ${f.numero_expediente}` : null];
    return {
      etiqueta: partes.filter((x) => x && String(x).trim() !== "").join(" · "),
      enlace: `/pacientes/${id}`,
    };
  }
  if (tipo === "atencion") {
    const r = await db.query<{ paciente: string; medico: string | null; estado: string }>(
      `SELECT pa.nombre AS paciente, pe.nombre AS medico, a.estado
         FROM atenciones a
         JOIN pacientes pa ON pa.id = a.paciente_id
         LEFT JOIN personas pe ON pe.id = a.medico_id
        WHERE a.id = $1 AND pa.tenant_id = $2`,
      [id, tenantId]
    );
    if (r.rowCount === 0) return { etiqueta: null, enlace: null };
    const f = r.rows[0];
    return {
      etiqueta: `${f.paciente} · ${f.estado === "cerrada" ? "Atención cerrada" : "Atención en curso"}${
        f.medico ? ` · ${f.medico}` : ""
      }`,
      // La atención se abre desde la ficha del paciente, que es donde
      // vive su pestaña: no hay una ruta /atenciones/:id.
      enlace: `/pacientes/${(
        await db.query<{ paciente_id: string }>(`SELECT paciente_id FROM atenciones WHERE id = $1`, [
          id,
        ])
      ).rows[0].paciente_id}`,
    };
  }
  if (tipo === "cita") {
    const r = await db.query<{ paciente: string | null; fecha: string }>(
      // `citas` NO TIENE `fecha_hora`: tiene `fecha` y `hora_inicio` por
      // separado (defecto real, revisión del 2026-11-30). La consulta
      // vieja fallaba, y como el contexto se resuelve mensaje por
      // mensaje dentro de `mensajesDe`, UN SOLO mensaje ligado a una cita
      // rompía el hilo COMPLETO —el mismo síntoma que el reporte de la
      // conversación «Recepción»: la lista mostraba el último mensaje y
      // el hilo salía vacío—.
      `SELECT pa.nombre AS paciente,
              to_char(c.fecha, 'DD/MM') || ' ' || to_char(c.hora_inicio, 'HH24:MI') AS fecha
         FROM citas c
         LEFT JOIN pacientes pa ON pa.id = c.paciente_id
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [id, tenantId]
    );
    if (r.rowCount === 0) return { etiqueta: null, enlace: null };
    return {
      etiqueta: `Cita ${r.rows[0].fecha}${r.rows[0].paciente ? ` · ${r.rows[0].paciente}` : ""}`,
      enlace: `/agenda`,
    };
  }
  const r = await db.query<{ numero: number; cliente: string | null }>(
    `SELECT u.numero, pr.nombre AS cliente
       FROM vta_cuentas u
       LEFT JOIN propietarios pr ON pr.id = u.propietario_id
      WHERE u.id = $1 AND u.tenant_id = $2`,
    [id, tenantId]
  );
  if (r.rowCount === 0) return { etiqueta: null, enlace: null };
  return {
    etiqueta: `Cuenta ${r.rows[0].numero}${r.rows[0].cliente ? ` · ${r.rows[0].cliente}` : ""}`,
    enlace: `/ventas/cobro/${id}`,
  };
}

/**
 * Los mensajes del hilo. Con `desde`, solo lo posterior: es el sondeo.
 *
 * `desde` llega como texto y se pasa a Postgres tal cual. Ver el punto 2
 * del encabezado: convertirlo a `Date` acá reintroduce el defecto del
 * mensaje que vuelve para siempre.
 */
export async function mensajesDe(
  db: PoolClient,
  tenantId: string,
  conversacionId: string,
  personaId: string,
  permisos: Set<string>,
  desde?: string | null
): Promise<MensajeDeChat[]> {
  const mia = await participacion(db, tenantId, conversacionId, personaId);
  if (!mia) throw new ChatInvalido("No se encontró la conversación.");

  if (desde && Number.isNaN(new Date(desde).getTime())) {
    throw new ChatInvalido("La marca de tiempo del sondeo no es una fecha válida.");
  }

  const r = await db.query<{
    id: string;
    autor_id: string;
    autor: string;
    tipo: "persona" | "sistema";
    contenido: string;
    creado_en: string;
    editado_en: string | null;
    eliminado_en: string | null;
    contexto_tipo: ContextoTipo | null;
    contexto_id: string | null;
    archivo_id: string | null;
    nombre_archivo: string | null;
    archivo_tipo: string | null;
    archivo_tamano: string | null;
    menciones: string[];
  }>(
    // EL AUTOR, CON SU TÍTULO. La 269 sacó el «Dra.» de `nombre` y lo
    // puso en `titulo`; leer `nombre` a secas dejó al chat llamando
    // «Salas» a quien la clínica llama «Dra. Salas». La función es la de
    // la 275, que es la única forma de pedir «el nombre como se escribe».
    `SELECT m.id, m.autor_id,
            persona_nombre_con_titulo(pe.titulo, pe.nombre) AS autor,
            m.tipo, m.contenido, ${creadoEnUtc("m")},
            m.editado_en, m.eliminado_en, m.contexto_tipo, m.contexto_id,
            ar.id AS archivo_id, ar.nombre_archivo, ar.tipo AS archivo_tipo,
            ar.tamano_bytes::text AS archivo_tamano,
            COALESCE(array_agg(x.persona_id::text) FILTER (WHERE x.persona_id IS NOT NULL), '{}')
              AS menciones
       FROM chat_mensajes m
       JOIN personas pe ON pe.id = m.autor_id
       LEFT JOIN archivos ar ON ar.id = m.archivo_id
       LEFT JOIN chat_menciones x ON x.mensaje_id = m.id
      WHERE m.conversacion_id = $1
        AND ($2::timestamptz IS NULL OR m.creado_en > $2::timestamptz)
      GROUP BY m.id, pe.titulo, pe.nombre, ar.id, ar.nombre_archivo, ar.tipo
      ORDER BY m.creado_en ASC
      LIMIT 100`,
    [conversacionId, desde && desde.trim() !== "" ? desde : null]
  );

  const salida: MensajeDeChat[] = [];
  for (const f of r.rows) {
    const contexto =
      f.contexto_tipo && f.contexto_id
        ? {
            tipo: f.contexto_tipo,
            id: f.contexto_id,
            ...(await resolverContexto(db, tenantId, f.contexto_tipo, f.contexto_id, permisos)),
          }
        : null;
    salida.push({
      id: f.id,
      autorId: f.autor_id,
      autor: f.autor,
      tipo: f.tipo,
      // El contenido de un mensaje eliminado NO se devuelve: el borrado
      // lógico sirve para no dejar un hueco, no para seguir leyéndolo.
      contenido: f.eliminado_en ? "" : f.contenido,
      creadoEn: f.creado_en,
      editado: f.editado_en !== null,
      eliminado: f.eliminado_en !== null,
      mio: f.autor_id === personaId,
      menciones: f.menciones,
      contexto,
      adjunto:
        f.archivo_id && !f.eliminado_en
          ? {
              id: f.archivo_id,
              nombre: f.nombre_archivo ?? "Adjunto",
              tipo: f.archivo_tipo,
              // NULL EN LOS ANTERIORES A LA MIGRACION 210: la pantalla
              // muestra el nombre sin el tamano en vez de inventar uno.
              tamano: f.archivo_tamano === null ? null : Number(f.archivo_tamano),
            }
          : null,
    });
  }
  return salida;
}

/**
 * Manda un mensaje.
 *
 * MENSAJE, CONTADORES Y MENCIONES EN UNA TRANSACCIÓN —la de la
 * solicitud—, por lo mismo que NutriSmart: si el mensaje entrara y el
 * contador no, la bandeja del otro diría que no tiene nada pendiente
 * teniendo un mensaje sin leer.
 *
 * LAS MENCIONES VIENEN COMO IDS, no se parsean del texto. La pantalla las
 * elige de una lista de los participantes y manda los ids; acá se validan
 * contra los participantes. Parsear «@Ana María» de texto libre es
 * adivinar dónde termina un nombre de dos palabras, y una mención que le
 * llega a la persona equivocada es peor que no tener menciones.
 */
export async function enviar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: {
    conversacionId: string;
    contenido: string;
    contextoTipo?: ContextoTipo | null;
    contextoId?: string | null;
    menciones?: string[];
    /**
     * Lo mandó «Avisar al médico»: alguien espera una respuesta ahora.
     *
     * NO SE DEDUCE DEL CONTEXTO —un mensaje sobre una atención puede ser
     * cualquier cosa—: lo declara quien lo manda, y hoy el único que lo
     * declara es `avisarAlMedicoDeLaAtencion`.
     */
    esAviso?: boolean;
    /** El id de un `archivos` ya subido a ESTA conversación. */
    archivoId?: string | null;
  }
): Promise<{ id: string; creadoEn: string }> {
  const mia = await participacion(db, tenantId, d.conversacionId, personaId);
  if (!mia) throw new ChatInvalido("No se encontró la conversación.");

  const contenido = (d.contenido ?? "").trim();
  if (contenido.length === 0 || contenido.length > MAX_CONTENIDO) {
    throw new ChatInvalido(`El mensaje tiene que tener entre 1 y ${MAX_CONTENIDO} caracteres.`);
  }

  // EL ADJUNTO TIENE QUE SER DE ESTA CONVERSACIÓN. Sin esto, alguien
  // podría pegar el id de un archivo de otro hilo del que sí es
  // participante y mostrárselo a quien no lo es: la RLS del archivo lo
  // dejaría ver, porque la pregunta que hace es «¿sos participante de la
  // conversación del archivo?», no «¿de esta?».
  if (d.archivoId) {
    const suyo = await db.query<{ id: string }>(
      `SELECT id FROM archivos WHERE id = $1 AND chat_conversacion_id = $2`,
      [d.archivoId, d.conversacionId]
    );
    if (suyo.rowCount === 0) {
      throw new ChatInvalido("Ese adjunto no es de esta conversación.");
    }
  }
  if ((d.contextoTipo && !d.contextoId) || (!d.contextoTipo && d.contextoId)) {
    throw new ChatInvalido("Un contexto ligado necesita su tipo y su id.");
  }

  const m = await db.query<{ id: string; creado_en: string }>(
    `INSERT INTO chat_mensajes
       (tenant_id, conversacion_id, autor_id, contenido, contexto_tipo, contexto_id, archivo_id,
        es_aviso)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id, ${creadoEnUtc("chat_mensajes")}`,
    [
      tenantId,
      d.conversacionId,
      personaId,
      contenido,
      d.contextoTipo ?? null,
      d.contextoId ?? null,
      d.archivoId ?? null,
      d.esAviso ?? false,
    ]
  );
  const mensajeId = m.rows[0].id;

  await db.query(
    `UPDATE chat_conversaciones SET ultimo_mensaje_en = now() WHERE id = $1 AND tenant_id = $2`,
    [d.conversacionId, tenantId]
  );

  // EL CONTADOR SUBE PARA TODOS MENOS PARA MÍ: marcar como no leído lo
  // propio no significa nada, el autor ya sabe lo que escribió.
  await db.query(
    `UPDATE chat_participantes
        SET no_leidos = no_leidos + 1
      WHERE conversacion_id = $1 AND persona_id <> $2 AND salio_en IS NULL`,
    [d.conversacionId, personaId]
  );

  // UN AVISO ES OTRA CLASE DE MENSAJE (migración 211). «Avisar al
  // médico» lo manda la caja con el cliente delante: no es «cuando
  // pueda». Se marca por participante, igual que la mención, y se
  // guarda DESDE CUÁNDO, que es lo que hace posible insistir a los 15
  // minutos. `aviso_desde` solo se escribe si estaba vacío: lo que
  // importa es cuánto lleva esperando el PRIMERO, no el último.
  if (d.esAviso) {
    await db.query(
      `UPDATE chat_participantes
          SET aviso_pendiente = true, aviso_desde = COALESCE(aviso_desde, now())
        WHERE conversacion_id = $1 AND persona_id <> $2 AND salio_en IS NULL`,
      [d.conversacionId, personaId]
    );
  }

  const mencionados = Array.from(new Set(d.menciones ?? [])).filter((x) => x !== personaId);
  if (mencionados.length > 0) {
    const validos = await db.query<{ persona_id: string }>(
      `SELECT persona_id FROM chat_participantes
        WHERE conversacion_id = $1 AND salio_en IS NULL AND persona_id = ANY($2::uuid[])`,
      [d.conversacionId, mencionados]
    );
    for (const f of validos.rows) {
      await db.query(
        `INSERT INTO chat_menciones (tenant_id, mensaje_id, persona_id)
         VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [tenantId, mensajeId, f.persona_id]
      );
      // LA MENCIÓN ATRAVIESA EL SILENCIO: es lo único que lo hace.
      await db.query(
        `UPDATE chat_participantes SET mencion_pendiente = true
          WHERE conversacion_id = $1 AND persona_id = $2`,
        [d.conversacionId, f.persona_id]
      );
    }
  }

  return { id: mensajeId, creadoEn: m.rows[0].creado_en };
}

/**
 * Abrir la conversación ES leerla: no hay botón de «marcar leído».
 *
 * Pone el contador en cero y apaga la mención pendiente. Lo de la otra
 * persona se mide con `ultimo_leido_en`, que es lo que hace el «Visto»
 * de las directas.
 */
/**
 * UN AVISO DEL HILO: quién entró, quién salió, quién sacó a quién.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ES UN MENSAJE Y NO UN AVISO APARTE
 * ---------------------------------------------------------------------
 *
 * Porque el lugar importa. «Carla agregó a Beto» tiene que quedar
 * ENTRE el mensaje de antes y el de después, para que quien lea el hilo
 * mañana entienda por qué a partir de ahí hay alguien más. Un panel de
 * actividad al costado no contesta eso.
 *
 * ---------------------------------------------------------------------
 * NO SUMA NO LEÍDOS NI SUENA
 * ---------------------------------------------------------------------
 *
 * `enviar` incrementa `no_leidos` de los demás y dispara el aviso
 * sonoro. Un aviso del sistema no hace ninguna de las dos cosas: nadie
 * tiene que dejar lo que está haciendo porque alguien entró a un grupo,
 * y una insignia roja que aparece por eso enseña a ignorar la insignia.
 *
 * Tampoco pasa por `participacion`: lo escribe el sistema a nombre de
 * quien hizo el cambio, y para entonces esa persona puede ya haberse
 * ido del grupo —es justo el caso de «salió»—.
 */
export async function mensajeDelSistema(
  db: PoolClient,
  tenantId: string,
  d: { conversacionId: string; autorId: string; contenido: string }
): Promise<void> {
  await db.query(
    // `clock_timestamp()` Y NO EL DEFAULT `now()`.
    //
    // `now()` es la marca de la TRANSACCIÓN, no del instante: dentro de
    // una misma transacción devuelve el mismo valor siempre. Agregar a
    // dos personas de una vez escribía dos avisos con el mismo
    // `creado_en`, y el hilo los ordenaba al azar: el verificador los
    // mostró con «salió» ANTES de «agregó».
    //
    // El resto de los mensajes conserva el default: cada uno llega en su
    // propia petición y ahí los dos valores coinciden.
    `INSERT INTO chat_mensajes (tenant_id, conversacion_id, autor_id, contenido, tipo, creado_en)
     VALUES ($1, $2, $3, $4, 'sistema', clock_timestamp())`,
    [tenantId, d.conversacionId, d.autorId, d.contenido.slice(0, MAX_CONTENIDO)]
  );
  // La conversación sube en la bandeja: algo pasó en ella.
  await db.query(
    `UPDATE chat_conversaciones SET ultimo_mensaje_en = now() WHERE id = $1 AND tenant_id = $2`,
    [d.conversacionId, tenantId]
  );
}

export async function marcarLeida(
  db: PoolClient,
  tenantId: string,
  conversacionId: string,
  personaId: string
): Promise<void> {
  const mia = await participacion(db, tenantId, conversacionId, personaId);
  if (!mia) throw new ChatInvalido("No se encontró la conversación.");
  await db.query(
    `UPDATE chat_participantes
        SET no_leidos = 0, mencion_pendiente = false, ultimo_leido_en = now(),
            -- EL AVISO SE APAGA AL LEER, con su reloj: si llega otro
            -- después, los 15 minutos vuelven a contar desde ese.
            aviso_pendiente = false, aviso_desde = NULL, avisado_en = NULL
      WHERE id = $1 AND tenant_id = $2`,
    [mia.id, tenantId]
  );
}

/**
 * Editar el propio mensaje, dentro de los primeros cinco minutos.
 *
 * LA VENTANA SE MIDE EN LA BASE y no con el reloj del servidor de
 * aplicación: `creado_en > now() - interval`. Así dos instancias con la
 * hora desfasada no dan ventanas distintas.
 */
export async function editar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  mensajeId: string,
  contenido: string
): Promise<void> {
  const texto = (contenido ?? "").trim();
  if (texto.length === 0 || texto.length > MAX_CONTENIDO) {
    throw new ChatInvalido(`El mensaje tiene que tener entre 1 y ${MAX_CONTENIDO} caracteres.`);
  }
  const r = await db.query(
    `UPDATE chat_mensajes
        SET contenido = $4, editado_en = now()
      WHERE id = $1 AND tenant_id = $2 AND autor_id = $3
        AND eliminado_en IS NULL
        AND creado_en > now() - interval '${MINUTOS_PARA_EDITAR} minutes'`,
    [mensajeId, tenantId, personaId, texto]
  );
  if (r.rowCount === 0) {
    throw new ChatInvalido(
      `Solo se puede corregir un mensaje propio, y dentro de los primeros ${MINUTOS_PARA_EDITAR} minutos.`
    );
  }
}

/** Borrado lógico: la burbuja queda con «Mensaje eliminado». */
export async function eliminar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  mensajeId: string
): Promise<void> {
  // UN AVISO DEL SISTEMA NO SE BORRA DESDE LA PANTALLA.
  //
  // Se chequea acá y no solo con el filtro de abajo porque el autor del
  // aviso ES la persona que lo provocó: sin este chequeo, la respuesta
  // sería «solo se puede eliminar un mensaje propio», que para un
  // mensaje que sí es suyo no explica nada.
  //
  // La base impide reescribirlo (migración 279) pero NO borrarlo: ahí el
  // trigger habría trabado la purga de la clínica, que cascadea a esta
  // tabla. Esta es la mitad de la regla que vive en la aplicación.
  const esDelSistema = await db.query<{ tipo: string }>(
    `SELECT tipo FROM chat_mensajes WHERE id = $1 AND tenant_id = $2`,
    [mensajeId, tenantId]
  );
  if (esDelSistema.rows[0]?.tipo === "sistema") {
    throw new ChatInvalido(
      "Un aviso del grupo no se borra: es el registro de quién entró o salió."
    );
  }

  const r = await db.query(
    `UPDATE chat_mensajes SET eliminado_en = now()
      WHERE id = $1 AND tenant_id = $2 AND autor_id = $3 AND eliminado_en IS NULL
        AND tipo = 'persona'`,
    [mensajeId, tenantId, personaId]
  );
  if (r.rowCount === 0) throw new ChatInvalido("Solo se puede eliminar un mensaje propio.");
}

// ---------------------------------------------------------------------
// LOS MENSAJES RÁPIDOS (§2)
// ---------------------------------------------------------------------

export async function rapidosDe(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string; texto: string; deLaPlataforma: boolean }>> {
  const r = await db.query<{ id: string; texto: string; de_plataforma: boolean }>(
    `SELECT id, texto, (tenant_id IS NULL) AS de_plataforma
       FROM chat_mensajes_rapidos
      WHERE (tenant_id IS NULL OR tenant_id = $1) AND activo
      ORDER BY orden, texto`,
    [tenantId]
  );
  return r.rows.map((f) => ({ id: f.id, texto: f.texto, deLaPlataforma: f.de_plataforma }));
}

export async function guardarRapido(
  db: PoolClient,
  tenantId: string,
  d: { id?: string | null; texto: string; activo?: boolean }
): Promise<void> {
  const texto = (d.texto ?? "").trim();
  if (texto.length < 3) throw new ChatInvalido("El mensaje rápido necesita un texto.");
  if (d.id) {
    // SOLO LOS PROPIOS: los de la plataforma no se editan, se desactivan
    // creando uno propio. Si se pudieran editar, una clínica cambiaría lo
    // que ven las demás.
    const r = await db.query(
      `UPDATE chat_mensajes_rapidos SET texto = $3, activo = COALESCE($4, activo)
        WHERE id = $1 AND tenant_id = $2`,
      [d.id, tenantId, texto, d.activo ?? null]
    );
    if (r.rowCount === 0) {
      throw new ChatInvalido(
        "Ese mensaje rápido es de Vetline: cree uno propio en vez de cambiarlo."
      );
    }
    return;
  }
  await db.query(
    `INSERT INTO chat_mensajes_rapidos (tenant_id, texto, activo)
     VALUES ($1,$2,COALESCE($3,true))
     ON CONFLICT (tenant_id, texto) WHERE tenant_id IS NOT NULL
       DO UPDATE SET activo = true`,
    [tenantId, texto, d.activo ?? null]
  );
}

// ---------------------------------------------------------------------
// EL CONTEXTO ANTES DE ESCRIBIR — revisión del chat del 2026-11-30,
// defecto 2.
//
// El botón «Enviar mensaje sobre esto» abría el panel con el texto
// «Sobre Cleo: » en el cuadro y nada más: quien lo abría tenía que
// buscar a mano a quién escribirle, y el panel no decía sobre qué
// paciente estaba hablando —si se equivocaba de conversación, el mensaje
// salía igual—.
//
// Esto devuelve las dos cosas que el panel necesita para mostrar la
// ficha del contexto arriba y proponer destinatarios:
//
//   · la etiqueta y el enlace, de `resolverContexto`, que es el MISMO
//     resolvedor que usa el hilo. Dos resolvedores darían dos etiquetas
//     para el mismo paciente;
//   · a quién mandarlo, con su motivo escrito. El motivo importa: «es
//     quien la atendió» explica la sugerencia, y una sugerencia que no
//     se explica se obedece o se ignora, pero no se evalúa.
//
// SIN ACCESO NO HAY SUGERENCIAS NI ETIQUETA: `resolverContexto` ya
// devuelve nulo cuando el permiso no alcanza, y acá se respeta.
// ---------------------------------------------------------------------

export interface SugerenciaDeDestino {
  personaId: string;
  nombre: string;
  /** Por qué se sugiere. Se muestra tal cual. */
  motivo: string;
}

export async function contextoParaEnviar(
  db: PoolClient,
  tenantId: string,
  tipo: ContextoTipo,
  id: string,
  permisos: Set<string>,
  personaId: string
): Promise<{ etiqueta: string | null; enlace: string | null; sugeridos: SugerenciaDeDestino[] }> {
  const base = await resolverContexto(db, tenantId, tipo, id, permisos);
  if (!base.etiqueta) return { ...base, sugeridos: [] };

  const sugeridos: SugerenciaDeDestino[] = [];
  const agregar = (s: SugerenciaDeDestino) => {
    if (s.personaId === personaId) return;
    if (sugeridos.some((x) => x.personaId === s.personaId)) return;
    sugeridos.push(s);
  };

  // EL MÉDICO TRATANTE, que es el destinatario de ocho de cada diez de
  // estos mensajes. Sale de la atención más reciente del paciente o del
  // médico de la cita, según de dónde se abrió.
  const tratante = await db.query<{ id: string; nombre: string }>(
    tipo === "cita"
      ? `SELECT pe.id, pe.nombre
           FROM citas c JOIN personas pe ON pe.id = c.medico_id
          WHERE c.id = $1 AND c.tenant_id = $2 AND pe.estado = 'activo'`
      : tipo === "atencion"
        ? `SELECT pe.id, pe.nombre
             FROM atenciones a JOIN personas pe ON pe.id = a.medico_id
            WHERE a.id = $1 AND pe.tenant_id = $2 AND pe.estado = 'activo'`
        : tipo === "paciente"
          ? `SELECT pe.id, pe.nombre
               FROM atenciones a
               JOIN personas pe ON pe.id = a.medico_id
              WHERE a.paciente_id = $1 AND pe.tenant_id = $2 AND pe.estado = 'activo'
              ORDER BY a.creado_en DESC LIMIT 1`
          : `SELECT pe.id, pe.nombre
               FROM vta_cuentas cu
               JOIN atenciones a ON a.id = cu.atencion_id
               JOIN personas pe ON pe.id = a.medico_id
              WHERE cu.id = $1 AND pe.tenant_id = $2 AND pe.estado = 'activo'`,
    [id, tenantId]
  );
  if (tratante.rowCount && tratante.rowCount > 0) {
    agregar({
      personaId: tratante.rows[0].id,
      nombre: tratante.rows[0].nombre,
      motivo: tipo === "cita" ? "es quien la atiende" : "es quien la atendió",
    });
  }

  // RECEPCIÓN: el otro destinatario natural —avisar que el cliente está
  // esperando, que hay que llamarlo, que falta un dato—. Se toman hasta
  // dos para no convertir la sugerencia en una lista.
  const recepcion = await db.query<{ id: string; nombre: string }>(
    `SELECT pe.id, pe.nombre
       FROM personas pe
       JOIN persona_roles pr ON pr.persona_id = pe.id AND pr.rol = 'recepcion'
      WHERE pe.tenant_id = $1 AND pe.estado = 'activo' AND pe.id <> $2
      ORDER BY pe.nombre LIMIT 2`,
    [tenantId, personaId]
  );
  for (const f of recepcion.rows) {
    agregar({ personaId: f.id, nombre: f.nombre, motivo: "está en recepción" });
  }

  return { ...base, sugeridos };
}
