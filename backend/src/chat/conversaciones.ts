import { PoolClient } from "pg";
import { mensajeDelSistema } from "./mensajes";

// ---------------------------------------------------------------------
// LAS CONVERSACIONES DEL CHAT INTERNO — prompt 18, §1.
//
// PORTADO de `routes/mensajeria.ts` de NutriSmart, con lo que cambia:
// allá la conversación era un PAR FIJO (paciente–profesional) y acá es
// una lista de participantes, así que el «¿es mía?» no se contesta
// comparando una columna sino preguntándole a `chat_participantes`.
//
// ---------------------------------------------------------------------
// LA REGLA DE PRIVACIDAD, QUE SE ADOPTA TAL CUAL
// ---------------------------------------------------------------------
//
// «La conversación pertenece a quien está en ella. Un administrador ve
// todos los pacientes, pero NO los hilos de sus compañeros: leer la
// conversación de otro no es supervisión, es abrir el correo ajeno.»
//
// Acá eso significa que **toda** función de este módulo y del de
// mensajes filtra por `chat_participantes.persona_id`, y NINGUNA mira el
// rol. No hay un camino de administrador. La auditoría formal —que sí
// podría necesitar leer— queda fuera de este prompt, declarada como
// pendiente, y cuando exista tendrá que ser un camino aparte y
// registrado, no un `if (esAdmin)` acá.
// ---------------------------------------------------------------------

export class ChatInvalido extends Error {}

export interface ConversacionEnLista {
  id: string;
  tipo: "directa" | "grupo" | "canal";
  /** Lo que se muestra: el nombre del grupo, o el de la otra persona. */
  titulo: string;
  ultimoMensajeEn: string | null;
  ultimoContenido: string | null;
  ultimoAutor: string | null;
  noLeidos: number;
  silenciada: boolean;
  mencionPendiente: boolean;
  /** Tiene un «Avisar al médico» sin leer (migración 211). */
  avisoPendiente: boolean;
  participantes: number;
}

/** La clave de una directa: los dos ids ordenados. Ver la migración. */
export function claveDirecta(a: string, b: string): string {
  return [a, b].sort().join(":");
}

/**
 * ¿Esta persona está en esta conversación? Es la única autorización.
 *
 * Devuelve la fila del participante, o `null`. Quien llama decide si eso
 * es un 404 o un 403; el chat contesta **404** a propósito, igual que
 * NutriSmart: un 403 confirmaría que la conversación existe.
 */
export async function participacion(
  db: PoolClient,
  tenantId: string,
  conversacionId: string,
  personaId: string
): Promise<{ id: string; noLeidos: number; silenciada: boolean } | null> {
  const r = await db.query<{ id: string; no_leidos: number; silenciada: boolean }>(
    `SELECT p.id, p.no_leidos, p.silenciada
       FROM chat_participantes p
       JOIN chat_conversaciones c ON c.id = p.conversacion_id
      WHERE p.conversacion_id = $1 AND p.persona_id = $2 AND p.tenant_id = $3
        AND p.salio_en IS NULL AND c.activa`,
    [conversacionId, personaId, tenantId]
  );
  if (r.rowCount === 0) return null;
  const f = r.rows[0];
  return { id: f.id, noLeidos: Number(f.no_leidos), silenciada: f.silenciada };
}

/**
 * El canal de la clínica: existe uno y todo el personal activo está
 * dentro.
 *
 * SE SINCRONIZA AL ABRIRLO y no con un trigger en `personas`: así una
 * persona nueva entra al canal la primera vez que alguien lo usa, sin
 * que dar de alta a alguien dependa de que el chat funcione. El que sale
 * de la clínica se marca con `salio_en` y sus mensajes quedan.
 */
export async function canalDeLaClinica(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<string> {
  const existe = await db.query<{ id: string }>(
    `SELECT id FROM chat_conversaciones WHERE tenant_id = $1 AND tipo = 'canal'`,
    [tenantId]
  );
  const id =
    (existe.rowCount ?? 0) > 0
      ? existe.rows[0].id
      : (
          await db.query<{ id: string }>(
            `INSERT INTO chat_conversaciones (tenant_id, tipo, nombre, creada_por)
             VALUES ($1,'canal','General',$2)
             ON CONFLICT (tenant_id) WHERE tipo = 'canal'
               DO UPDATE SET activa = true
             RETURNING id`,
            [tenantId, personaId]
          )
        ).rows[0].id;

  // Los que faltan entran; los que ya no están se marcan.
  await db.query(
    `INSERT INTO chat_participantes (tenant_id, conversacion_id, persona_id, agregado_por)
     SELECT $1, $2, pe.id, $3
       FROM personas pe
      WHERE pe.tenant_id = $1 AND pe.estado = 'activo'
     ON CONFLICT (conversacion_id, persona_id) DO UPDATE SET salio_en = NULL`,
    [tenantId, id, personaId]
  );
  await db.query(
    `UPDATE chat_participantes p
        SET salio_en = now()
      WHERE p.conversacion_id = $1 AND p.salio_en IS NULL
        AND EXISTS (
          SELECT 1 FROM personas pe
           WHERE pe.id = p.persona_id AND pe.estado <> 'activo'
        )`,
    [id]
  );
  return id;
}

/**
 * Abre —o encuentra— la conversación directa con otra persona.
 *
 * `ON CONFLICT … DO UPDATE` de una columna a sí misma para que el
 * `RETURNING` devuelva la fila también cuando ya existía: con `DO
 * NOTHING` no devuelve nada y haría falta un segundo SELECT. Es el mismo
 * truco de NutriSmart, por el mismo motivo.
 */
export async function abrirDirecta(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  otraPersonaId: string
): Promise<string> {
  if (personaId === otraPersonaId) {
    throw new ChatInvalido("No se puede abrir una conversación con usted mismo.");
  }
  const otra = await db.query<{ id: string; estado: string }>(
    `SELECT id, estado FROM personas WHERE id = $1 AND tenant_id = $2`,
    [otraPersonaId, tenantId]
  );
  if (otra.rowCount === 0) throw new ChatInvalido("Esa persona no trabaja en esta clínica.");
  if (otra.rows[0].estado !== "activo") {
    throw new ChatInvalido("Esa persona ya no está activa en la clínica.");
  }

  const clave = claveDirecta(personaId, otraPersonaId);
  const conv = await db.query<{ id: string }>(
    `INSERT INTO chat_conversaciones (tenant_id, tipo, clave_directa, creada_por)
     VALUES ($1,'directa',$2,$3)
     ON CONFLICT (tenant_id, clave_directa) WHERE clave_directa IS NOT NULL
       DO UPDATE SET activa = true
     RETURNING id`,
    [tenantId, clave, personaId]
  );
  const id = conv.rows[0].id;
  for (const p of [personaId, otraPersonaId]) {
    await db.query(
      `INSERT INTO chat_participantes (tenant_id, conversacion_id, persona_id, agregado_por)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (conversacion_id, persona_id) DO UPDATE SET salio_en = NULL`,
      [tenantId, id, p, personaId]
    );
  }
  return id;
}

/** Un grupo con nombre. Cualquiera del personal lo puede crear (§1). */
export async function crearGrupo(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { nombre: string; participantes: string[] }
): Promise<string> {
  const nombre = (d.nombre ?? "").trim();
  if (nombre.length < 2) throw new ChatInvalido("El grupo necesita un nombre.");

  // EL CREADOR SIEMPRE ESTÁ DENTRO, aunque no se incluya en la lista:
  // un grupo creado por alguien que no lo ve es un grupo que nadie
  // administra.
  const ids = Array.from(new Set([personaId, ...d.participantes]));
  const validos = await db.query<{ id: string }>(
    `SELECT id FROM personas WHERE tenant_id = $1 AND estado = 'activo' AND id = ANY($2::uuid[])`,
    [tenantId, ids]
  );
  if ((validos.rowCount ?? 0) < 2) {
    throw new ChatInvalido("Un grupo necesita al menos dos personas de la clínica.");
  }

  const conv = await db.query<{ id: string }>(
    `INSERT INTO chat_conversaciones (tenant_id, tipo, nombre, creada_por)
     VALUES ($1,'grupo',$2,$3) RETURNING id`,
    [tenantId, nombre, personaId]
  );
  const id = conv.rows[0].id;
  for (const f of validos.rows) {
    await db.query(
      `INSERT INTO chat_participantes (tenant_id, conversacion_id, persona_id, agregado_por)
       VALUES ($1,$2,$3,$4) ON CONFLICT (conversacion_id, persona_id) DO NOTHING`,
      [tenantId, id, f.id, personaId]
    );
  }
  return id;
}

/** Agrega o saca gente de un grupo. Solo quien está dentro. */
/**
 * Cómo se la nombra en un aviso del hilo: con su título.
 *
 * No es `personas.nombre` a secas: desde la 269 el «Dra.» vive en
 * `titulo`, y un aviso que diga «Carla agregó a Salas» no se parece a
 * cómo la clínica la llama.
 */
async function nombreParaAviso(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<string> {
  const r = await db.query<{ n: string }>(
    `SELECT persona_nombre_con_titulo(titulo, nombre) AS n
       FROM personas WHERE id = $1 AND tenant_id = $2`,
    [personaId, tenantId]
  );
  return r.rows[0]?.n ?? "alguien del equipo";
}

export async function cambiarParticipantes(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { conversacionId: string; agregar?: string[]; quitar?: string[] }
): Promise<{ agregados: number; quitados: number; sali: boolean }> {
  const mia = await participacion(db, tenantId, d.conversacionId, personaId);
  if (!mia) throw new ChatInvalido("No se encontró la conversación.");

  const tipo = await db.query<{ tipo: string }>(
    `SELECT tipo FROM chat_conversaciones WHERE id = $1`,
    [d.conversacionId]
  );
  if (tipo.rows[0]?.tipo !== "grupo") {
    throw new ChatInvalido(
      tipo.rows[0]?.tipo === "canal"
        ? "El canal de la clínica lo arma el sistema con todo el personal activo."
        : "Una conversación directa es entre dos personas: para sumar a alguien, cree un grupo."
    );
  }

  // EL GRUPO NO PUEDE QUEDAR VACÍO.
  //
  // Sacar a todos deja un hilo con mensajes que nadie puede abrir: la
  // RLS pide ser participante, así que ni quien lo armó lo vuelve a ver.
  // No es un hilo cerrado, es un hilo perdido.
  const dentro = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM chat_participantes
      WHERE conversacion_id = $1 AND tenant_id = $2 AND salio_en IS NULL`,
    [d.conversacionId, tenantId]
  );
  const quitarDeVerdad = (d.quitar ?? []).length;
  if (quitarDeVerdad > 0 && Number(dentro.rows[0].n) - quitarDeVerdad < 1) {
    throw new ChatInvalido(
      "El grupo quedaría sin nadie, y entonces ni quien lo armó podría volver a abrirlo. " +
        "Dejá al menos una persona."
    );
  }

  const quien = await nombreParaAviso(db, tenantId, personaId);

  let agregados = 0;
  for (const id of d.agregar ?? []) {
    const r = await db.query(
      // EL `WHERE` DEL `DO UPDATE` ES LO QUE HACE QUE `rowCount` DIGA LA
      // VERDAD.
      //
      // Lo encontró el verificador: sin él, agregar a quien YA ESTABA
      // devolvía 1 —el UPDATE se ejecuta igual, aunque deje la fila
      // idéntica— y el hilo recibía un segundo «agregó a Dora» por algo
      // que no pasó. Con la condición, el conflicto sin cambio real no
      // devuelve fila y `rowCount` es 0.
      //
      // Y la condición es la correcta: solo hay algo que hacer si la
      // persona se había ido.
      `INSERT INTO chat_participantes (tenant_id, conversacion_id, persona_id, agregado_por)
       SELECT $1,$2,pe.id,$4 FROM personas pe
        WHERE pe.id = $3 AND pe.tenant_id = $1 AND pe.estado = 'activo'
       ON CONFLICT (conversacion_id, persona_id) DO UPDATE
         SET salio_en = NULL, agregado_por = EXCLUDED.agregado_por
         WHERE chat_participantes.salio_en IS NOT NULL`,
      [tenantId, d.conversacionId, id, personaId]
    );
    const sumados = r.rowCount ?? 0;
    agregados += sumados;
    // EL AVISO VA SOLO SI DE VERDAD ENTRÓ. Agregar a quien ya estaba no
    // cambia nada, y un «agregó a Ana» por algo que no pasó es peor que
    // no avisar.
    if (sumados > 0) {
      await mensajeDelSistema(db, tenantId, {
        conversacionId: d.conversacionId,
        autorId: personaId,
        contenido: `${quien} agregó a ${await nombreParaAviso(db, tenantId, id)}.`,
      });
    }
  }

  let quitados = 0;
  let sali = false;
  for (const id of d.quitar ?? []) {
    const r = await db.query(
      `UPDATE chat_participantes SET salio_en = now()
        WHERE conversacion_id = $1 AND persona_id = $2 AND tenant_id = $3 AND salio_en IS NULL`,
      [d.conversacionId, id, tenantId]
    );
    const salieron = r.rowCount ?? 0;
    quitados += salieron;
    if (salieron > 0) {
      // SALIR UNO MISMO SE DICE DISTINTO que sacar a otro, porque es
      // otra cosa. «Carla salió del grupo» y «Carla sacó a Carla» no
      // significan lo mismo para quien lo lee mañana.
      const propio = id === personaId;
      if (propio) sali = true;
      await mensajeDelSistema(db, tenantId, {
        conversacionId: d.conversacionId,
        autorId: personaId,
        contenido: propio
          ? `${quien} salió del grupo.`
          : `${quien} sacó a ${await nombreParaAviso(db, tenantId, id)}.`,
      });
    }
  }
  return { agregados, quitados, sali };
}

/**
 * La bandeja: las conversaciones de esta persona, las no leídas primero.
 *
 * EL ÚLTIMO MENSAJE LLEGA POR LATERAL y no por subconsulta correlacionada
 * —se resuelve una vez por hilo y no una por columna—, igual que en
 * NutriSmart.
 */
export async function conversacionesDe(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<ConversacionEnLista[]> {
  const r = await db.query<{
    id: string;
    tipo: "directa" | "grupo" | "canal";
    nombre: string | null;
    otra_persona: string | null;
    ultimo_mensaje_en: string | null;
    ultimo_contenido: string | null;
    ultimo_autor: string | null;
    no_leidos: number;
    silenciada: boolean;
    mencion_pendiente: boolean;
    aviso_pendiente: boolean;
    participantes: number;
  }>(
    `SELECT c.id, c.tipo, c.nombre,
            -- El título de una directa es el nombre de LA OTRA persona.
            (SELECT pe.nombre
               FROM chat_participantes op
               JOIN personas pe ON pe.id = op.persona_id
              WHERE op.conversacion_id = c.id AND op.persona_id <> $2
              LIMIT 1) AS otra_persona,
            to_char(c.ultimo_mensaje_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
              AS ultimo_mensaje_en,
            m.contenido AS ultimo_contenido,
            -- EL AUTOR VA EN NULO CUANDO EL ÚLTIMO ES UN AVISO DEL
            -- SISTEMA. Lo vi en el navegador: la bandeja decía «QA del
            -- navegador: QA del navegador agregó a Dra. Ugalde». El
            -- aviso ya nombra a quien lo hizo, así que el prefijo lo
            -- repite, y un texto duplicado se lee como una pantalla
            -- rota.
            CASE WHEN m.tipo = 'sistema' THEN NULL ELSE m.autor END AS ultimo_autor,
            p.no_leidos, p.silenciada, p.mencion_pendiente, p.aviso_pendiente,
            (SELECT count(*)::int FROM chat_participantes x
              WHERE x.conversacion_id = c.id AND x.salio_en IS NULL) AS participantes
       FROM chat_participantes p
       JOIN chat_conversaciones c ON c.id = p.conversacion_id
       LEFT JOIN LATERAL (
         SELECT CASE WHEN mm.eliminado_en IS NOT NULL THEN 'Mensaje eliminado'
                     ELSE mm.contenido END AS contenido,
                mm.tipo,
                -- CON SU TÍTULO, igual que en el hilo (migración 275).
                persona_nombre_con_titulo(pe.titulo, pe.nombre) AS autor
           FROM chat_mensajes mm
           JOIN personas pe ON pe.id = mm.autor_id
          WHERE mm.conversacion_id = c.id
          ORDER BY mm.creado_en DESC
          LIMIT 1
       ) m ON true
      WHERE p.tenant_id = $1 AND p.persona_id = $2 AND p.salio_en IS NULL AND c.activa
      ORDER BY (p.no_leidos > 0) DESC, c.ultimo_mensaje_en DESC NULLS LAST, c.creado_en DESC`,
    [tenantId, personaId]
  );

  return r.rows.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    titulo: f.tipo === "directa" ? (f.otra_persona ?? "Conversación") : (f.nombre ?? "Grupo"),
    ultimoMensajeEn: f.ultimo_mensaje_en,
    ultimoContenido: f.ultimo_contenido,
    ultimoAutor: f.ultimo_autor,
    noLeidos: Number(f.no_leidos),
    silenciada: f.silenciada,
    mencionPendiente: f.mencion_pendiente,
    avisoPendiente: f.aviso_pendiente,
    participantes: Number(f.participantes),
  }));
}

/**
 * El contador del ícono de la barra superior.
 *
 * LAS SILENCIADAS NO SUMAN, **salvo que tengan una mención pendiente**:
 * es exactamente lo que pide el §2 —«las menciones notifican aunque haya
 * silenciado la conversación»— y es el motivo por el que `silenciada` y
 * `mencion_pendiente` son dos columnas y no una.
 */
export async function noLeidosDe(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<{
  total: number;
  conversaciones: number;
  menciones: number;
  /** Conversaciones con un aviso de «Avisar al médico» sin leer. */
  avisos: number;
  /**
   * Hace cuántos minutos espera el aviso más viejo sin leer.
   *
   * ES LO QUE HACE POSIBLE INSISTIR A LOS 15 MINUTOS sin que el servidor
   * tenga que recordar a quién ya le insistió: el navegador pregunta
   * cada veinte segundos, ve el número y decide. Null cuando no hay
   * ninguno.
   */
  avisoEsperandoMinutos: number | null;
  /**
   * LO MISMO, CONVERSACIÓN POR CONVERSACIÓN. Es lo que hace posible el
   * aviso sonoro (pedido del 2026-11-30) sin que el navegador tenga que
   * pedir la lista entera de conversaciones cada veinte segundos.
   *
   * El número agregado no alcanza para decidir si suena: «subió de 2 a
   * 3» no dice en cuál conversación subió, y la regla es justamente eso
   * —no suena la que el usuario tiene abierta en la pantalla, porque la
   * está leyendo—. Con el detalle, cada subida se atribuye a su
   * conversación y se decide una por una.
   *
   * Son pocas filas: las conversaciones de una persona en una clínica.
   */
  detalle: Array<{
    conversacionId: string;
    noLeidos: number;
    /** Hay una mención a esta persona sin leer. */
    mencion: boolean;
    /** Hay un «Avisar al médico» sin leer. */
    aviso: boolean;
    /** La conversación está silenciada por esta persona. */
    silenciada: boolean;
  }>;
}> {
  const r = await db.query<{
    total: string;
    conversaciones: string;
    menciones: string;
    avisos: string;
    espera: string | null;
  }>(
    `SELECT COALESCE(sum(CASE WHEN NOT p.silenciada OR p.mencion_pendiente OR p.aviso_pendiente
                              THEN p.no_leidos ELSE 0 END), 0)::text AS total,
            count(*) FILTER (WHERE p.no_leidos > 0
                               AND (NOT p.silenciada OR p.mencion_pendiente
                                    OR p.aviso_pendiente))::text
              AS conversaciones,
            count(*) FILTER (WHERE p.mencion_pendiente)::text AS menciones,
            -- EL AVISO ATRAVIESA EL SILENCIO, igual que la mención: una
            -- conversación silenciada sigue sumando si la caja avisó que
            -- el cliente está esperando.
            count(*) FILTER (WHERE p.aviso_pendiente)::text AS avisos,
            floor(EXTRACT(EPOCH FROM (now() - min(p.aviso_desde)
              FILTER (WHERE p.aviso_pendiente))) / 60)::text AS espera
       FROM chat_participantes p
       JOIN chat_conversaciones c ON c.id = p.conversacion_id
      WHERE p.tenant_id = $1 AND p.persona_id = $2 AND p.salio_en IS NULL AND c.activa`,
    [tenantId, personaId]
  );
  const f = r.rows[0];

  // SOLO LAS QUE TIENEN ALGO SIN LEER: la lista existe para decidir si
  // suena, y una conversación en cero no dispara nada.
  const det = await db.query<{
    conversacion_id: string;
    no_leidos: number;
    mencion_pendiente: boolean;
    aviso_pendiente: boolean;
    silenciada: boolean;
  }>(
    `SELECT p.conversacion_id, p.no_leidos, p.mencion_pendiente, p.aviso_pendiente, p.silenciada
       FROM chat_participantes p
       JOIN chat_conversaciones c ON c.id = p.conversacion_id
      WHERE p.tenant_id = $1 AND p.persona_id = $2 AND p.salio_en IS NULL AND c.activa
        AND (p.no_leidos > 0 OR p.mencion_pendiente OR p.aviso_pendiente)`,
    [tenantId, personaId]
  );

  return {
    total: Number(f.total),
    conversaciones: Number(f.conversaciones),
    menciones: Number(f.menciones),
    avisos: Number(f.avisos),
    avisoEsperandoMinutos: f.espera === null ? null : Number(f.espera),
    detalle: det.rows.map((d) => ({
      conversacionId: d.conversacion_id,
      noLeidos: Number(d.no_leidos),
      mencion: d.mencion_pendiente,
      aviso: d.aviso_pendiente,
      silenciada: d.silenciada,
    })),
  };
}

export async function silenciar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  conversacionId: string,
  silenciada: boolean
): Promise<void> {
  const mia = await participacion(db, tenantId, conversacionId, personaId);
  if (!mia) throw new ChatInvalido("No se encontró la conversación.");
  await db.query(`UPDATE chat_participantes SET silenciada = $3 WHERE id = $1 AND tenant_id = $2`, [
    mia.id,
    tenantId,
    silenciada,
  ]);
}

/** Con quién se puede hablar: el personal activo, menos uno mismo. */
export async function personasParaChat(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<Array<{ id: string; nombre: string; tratamiento: string; roles: string[] }>> {
  const r = await db.query<{
    id: string;
    nombre: string;
    tratamiento: string;
    roles: string[];
  }>(
    // DOS NOMBRES, PORQUE SON DOS COSAS (migración 275):
    //
    //   · `nombre` es «Dra. Melany Velásquez Chaves», para ELEGIR en una
    //     lista donde hay otra Velásquez;
    //   · `tratamiento` es «Dra. Velásquez», que es cómo se le HABLA, y
    //     es lo que el botón «Mencionar» escribe en el mensaje.
    //
    // Antes esta lista devolvía `pe.nombre` pelado, que desde la 269 ya
    // no trae el título.
    `SELECT pe.id,
            persona_nombre_con_titulo(pe.titulo, pe.nombre) AS nombre,
            COALESCE(
              pe.tratamiento,
              persona_tratamiento_sugerido(pe.titulo, pe.nombre_pila, pe.primer_apellido),
              pe.nombre
            ) AS tratamiento,
            COALESCE(array_agg(pr.rol) FILTER (WHERE pr.rol IS NOT NULL), '{}') AS roles
       FROM personas pe
       LEFT JOIN persona_roles pr ON pr.persona_id = pe.id
      WHERE pe.tenant_id = $1 AND pe.estado = 'activo' AND pe.id <> $2
      GROUP BY pe.id, pe.titulo, pe.nombre, pe.tratamiento, pe.nombre_pila, pe.primer_apellido
      ORDER BY pe.nombre`,
    [tenantId, personaId]
  );
  return r.rows;
}

export async function detalleDeConversacion(
  db: PoolClient,
  tenantId: string,
  conversacionId: string,
  personaId: string
): Promise<{
  id: string;
  tipo: string;
  titulo: string;
  silenciada: boolean;
  participantes: Array<{
    id: string;
    nombre: string;
    /** Cómo se le habla: lo que escribe «Mencionar». */
    tratamiento: string;
    /**
     * CUÁL DE LOS PARTICIPANTES ES QUIEN PREGUNTA.
     *
     * Lo necesita la pantalla para que el botón diga «Salir del grupo» y
     * no «Sacar»: son dos decisiones distintas y la etiqueta tiene que
     * decir cuál se está tomando. El frontend no lo puede deducir —no
     * conoce su propio `persona_id`—, y el backend sí.
     */
    esUsted: boolean;
    ultimoLeidoEn: string | null;
  }>;
} | null> {
  const mia = await participacion(db, tenantId, conversacionId, personaId);
  if (!mia) return null;
  const c = await db.query<{ tipo: string; nombre: string | null }>(
    `SELECT tipo, nombre FROM chat_conversaciones WHERE id = $1 AND tenant_id = $2`,
    [conversacionId, tenantId]
  );
  const participantes = await db.query<{
    id: string;
    nombre: string;
    tratamiento: string;
    ultimo_leido_en: string | null;
  }>(
    // CON SU TÍTULO Y CON SU TRATAMIENTO, por lo mismo que la lista de
    // personas: el título vive en su propia columna desde la 269, y el
    // tratamiento es lo que «Mencionar» escribe en el mensaje.
    `SELECT pe.id,
            persona_nombre_con_titulo(pe.titulo, pe.nombre) AS nombre,
            COALESCE(
              pe.tratamiento,
              persona_tratamiento_sugerido(pe.titulo, pe.nombre_pila, pe.primer_apellido),
              pe.nombre
            ) AS tratamiento,
            to_char(p.ultimo_leido_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
              AS ultimo_leido_en
       FROM chat_participantes p
       JOIN personas pe ON pe.id = p.persona_id
      WHERE p.conversacion_id = $1 AND p.salio_en IS NULL
      ORDER BY pe.nombre`,
    [conversacionId]
  );
  const otra = participantes.rows.find((p) => p.id !== personaId);
  return {
    id: conversacionId,
    tipo: c.rows[0].tipo,
    titulo:
      c.rows[0].tipo === "directa" ? (otra?.nombre ?? "Conversación") : (c.rows[0].nombre ?? ""),
    silenciada: mia.silenciada,
    participantes: participantes.rows.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      tratamiento: p.tratamiento,
      esUsted: p.id === personaId,
      ultimoLeidoEn: p.ultimo_leido_en,
    })),
  };
}
