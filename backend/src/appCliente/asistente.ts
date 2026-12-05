import { PoolClient } from "pg";
import { config } from "../config";
import { requerirAnthropic } from "../anthropic";
import { mensajeRechazoGeneracion, registrarUsoApi, verificarAntesDeGenerar } from "../tarifas";
import { hoyEnLaClinica } from "../fecha";

// ---------------------------------------------------------------------
// EL ASISTENTE DE LA APP — fase 4, punto 4 (pantallas 21 y 22).
//
// ---------------------------------------------------------------------
// EL CONTEXTO ES LO QUE EL CLIENTE YA PUEDE VER, Y NADA MÁS
// ---------------------------------------------------------------------
//
// Esta es la regla de la que cuelga todo lo demás. El asistente no
// consulta el expediente: consulta **las mismas funciones que dibujan
// las pantallas del cliente**. `publicadas()`, `documentosDelCliente()`,
// `dosisDe()`: las que ya saben qué está publicado y qué no.
//
// No es comodidad. Si el contexto se armara con una consulta propia
// —«traeme todo lo del paciente»— alcanzaría borradores, notas internas
// y resultados retenidos, y el día que alguien agregue una tabla al
// expediente entraría sola. Preguntándole a las funciones de la app, lo
// que el cliente no puede ver tampoco llega al modelo, por construcción
// y no por una lista que hay que mantener.
//
// ---------------------------------------------------------------------
// LA URGENCIA CORTA ANTES DEL MODELO
// ---------------------------------------------------------------------
//
// La detección de señales de urgencia NO se le delega al modelo. Se
// hace sobre el texto del cliente, antes de llamar a nadie, y si salta
// el asistente no responde: muestra el teléfono. Un modelo que decide
// si algo es una emergencia es un modelo que algún día decide que no lo
// es.
//
// ---------------------------------------------------------------------
// NO DIAGNOSTICA, NO RECETA, NO CAMBIA DOSIS
// ---------------------------------------------------------------------
//
// Está en las instrucciones, sí, pero las instrucciones son una
// petición. Lo que lo sostiene de verdad es que el asistente no tiene
// ninguna herramienta para hacerlo: no puede escribir en el expediente,
// no puede tocar una receta y lo único que puede CREAR es una cita por
// el mismo camino que la pantalla 13.
// ---------------------------------------------------------------------

export interface ConfigAsistente {
  activo: boolean;
  topeDiario: number;
  horaDesde: string;
  horaHasta: string;
}

export async function configuracion(
  db: PoolClient,
  tenantId: string
): Promise<ConfigAsistente> {
  const r = await db.query<{
    activo: boolean;
    tope_diario: number;
    hora_desde: string;
    hora_hasta: string;
  }>(
    `SELECT activo, tope_diario, hora_desde::text, hora_hasta::text
       FROM app_cli_asistente_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  return {
    activo: f?.activo === true,
    topeDiario: Number(f?.tope_diario ?? 10),
    horaDesde: (f?.hora_desde ?? "07:00").slice(0, 5),
    horaHasta: (f?.hora_hasta ?? "21:00").slice(0, 5),
  };
}

export async function guardarConfiguracion(
  db: PoolClient,
  tenantId: string,
  d: Partial<ConfigAsistente>
): Promise<ConfigAsistente> {
  await db.query(
    `INSERT INTO app_cli_asistente_config (tenant_id, activo, tope_diario, hora_desde, hora_hasta)
     VALUES ($1, COALESCE($2, false), COALESCE($3, 10),
             COALESCE($4::time, '07:00'), COALESCE($5::time, '21:00'))
     ON CONFLICT (tenant_id) DO UPDATE SET
       activo = COALESCE($2, app_cli_asistente_config.activo),
       tope_diario = COALESCE($3, app_cli_asistente_config.tope_diario),
       hora_desde = COALESCE($4::time, app_cli_asistente_config.hora_desde),
       hora_hasta = COALESCE($5::time, app_cli_asistente_config.hora_hasta),
       actualizado_en = now()`,
    [
      tenantId,
      d.activo ?? null,
      d.topeDiario ?? null,
      d.horaDesde ?? null,
      d.horaHasta ?? null,
    ]
  );
  return configuracion(db, tenantId);
}

// ---------------------------------------------------------------------
// LAS SEÑALES DE URGENCIA
// ---------------------------------------------------------------------
//
// La lista es corta y concreta a propósito. Una lista larga de síntomas
// vagos («decaído», «no come») convertiría cada consulta en una
// derivación y el asistente dejaría de servir; estas son las que no
// admiten espera.
//
// SE BUSCA SIN TILDES Y EN MINÚSCULAS porque el cliente escribe desde
// un teléfono: «convulsion», «dificultad pa respirar», «SANGRA MUCHO».
// ---------------------------------------------------------------------

const SENALES: Array<{ patron: RegExp; que: string }> = [
  { patron: /convuls|ataque epilep|temblando sin parar/, que: "convulsiones" },
  {
    patron: /no (puede|logra) respirar|dificultad (para |pa )?respir|se (esta |está )?ahogando|respira con dificultad|lengua (azul|morada)/,
    que: "dificultad para respirar",
  },
  { patron: /sangr(a|ado|e) (mucho|sin parar|abundante)|hemorragia/, que: "sangrado" },
  {
    patron: /envenen|intoxic|comio veneno|comió veneno|tomo cloro|tomó cloro|chocolate|xilitol/,
    que: "posible intoxicación",
  },
  { patron: /no (se |puede )?(para|levanta|responde)|inconsciente|desmay/, que: "no responde" },
  { patron: /atropell|lo piso un carro|cayo de un|cayó de un/, que: "un golpe fuerte" },
  { patron: /no (puede |logra )?orinar|no hace pip[ií] (desde|hace)/, que: "no puede orinar" },
  { patron: /parto|no puede parir|lleva horas pujando/, que: "un parto complicado" },
  { patron: /panza (muy )?hinchada|estomago hinchado|torsion/, que: "el abdomen hinchado" },
];

function sinTildes(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export interface SenalDeUrgencia {
  hay: boolean;
  que: string | null;
}

export function detectarUrgencia(texto: string): SenalDeUrgencia {
  const limpio = sinTildes(texto);
  for (const s of SENALES) {
    if (s.patron.test(limpio)) return { hay: true, que: s.que };
  }
  return { hay: false, que: null };
}

// ---------------------------------------------------------------------
// EL CONTEXTO
// ---------------------------------------------------------------------

export interface ContextoDelPaciente {
  texto: string;
  /** Para poder comprobar en la verificación QUÉ se le mandó al modelo. */
  partes: string[];
}

/**
 * Lo que el asistente sabe de la mascota.
 *
 * Cada bloque sale de la función que ya usa la app para dibujar su
 * pantalla. Ver el encabezado: esa es la garantía de que nada no
 * publicado llega acá.
 */
/**
 * Cómo se nombra cada pieza publicada en el contexto.
 *
 * SIN EL TÍTULO DEL DOCUMENTO: `app_cli_publicaciones` no lo guarda
 * —cada tipo lo saca de su propia tabla— y traerlo obligaría a cuatro
 * joins para decirle al modelo algo que no cambia su respuesta. Lo
 * que el asistente necesita saber es QUE EXISTE un resultado de
 * laboratorio del mes pasado, no cómo se titula.
 */
const ETIQUETA_PUBLICADA: Record<string, string> = {
  informe: "el resumen de una visita",
  documento: "un documento",
  resultado: "un resultado de laboratorio",
  receta: "una receta",
};

export async function contextoDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  pacienteId: string
): Promise<ContextoDelPaciente> {
  const partes: string[] = [];

  // LA FICHA, POR LA MISMA FUNCIÓN QUE DIBUJA LA PANTALLA 7.
  //
  // No es comodidad: es la garantía del encabezado. `fichaDeMascota`
  // ya comprueba que la mascota sea de este cliente, ya resuelve los
  // preventivos por `preventivos_vigentes` —el mismo criterio de
  // «vencido» que la clínica— y ya decide qué peso y qué edad se
  // muestran. Si mañana esa pantalla deja de mostrar algo, el
  // asistente deja de verlo el mismo día, sin que nadie se acuerde
  // de venir a borrarlo de acá.
  const { fichaDeMascota } = await import("./datos");
  const ficha = await fichaDeMascota(db, tenantId, propietarioId, pacienteId);
  if (!ficha) return { texto: "", partes: [] };

  partes.push(
    `MASCOTA: ${ficha.nombre}, ${ficha.especie ?? "especie no registrada"}` +
      `${ficha.raza ? ` ${ficha.raza}` : ""}, ${ficha.sexo ?? "sexo no registrado"}, ` +
      `${ficha.edad ?? "edad no registrada"}` +
      `${ficha.pesoKg ? `, ${ficha.pesoKg} kg` : ""}.` +
      (ficha.estado !== "activo" ? ` ESTADO: ${ficha.estado}.` : "")
  );

  const preventivos = [...ficha.vacunas, ...ficha.desparasitaciones];
  if (preventivos.length > 0) {
    partes.push(
      "VACUNAS Y DESPARASITACIONES:" +
        preventivos
          .map(
            (x) =>
              `${String.fromCharCode(10)}- ${x.etiqueta}: ${x.etiquetaEstado}` +
              (x.proxima ? ` (próxima ${x.proxima})` : "") +
              (x.historico ? " [la aplicó otra clínica]" : "")
          )
          .join("")
    );
  }

  // LAS RECETAS, por la MISMA función que dibuja la pantalla 10.
  const { recetasDelCliente } = await import("./dosis");
  // EL DÍA DE LA CLÍNICA, no el del servidor. `recetasDelCliente`
  // usa esta fecha para decidir qué tratamiento sigue vigente y en
  // qué día va: con UTC, una clínica de Costa Rica adelanta el día a
  // las 18:00 y el asistente diría «día 6 de 5». Lo encontró
  // `verificar_dia_de_la_clinica`, que vigila exactamente esto.
  const hoyIso = await hoyEnLaClinica(db, tenantId);
  const recetas = await recetasDelCliente(db, propietarioId, pacienteId, hoyIso).catch(
    () => []
  );
  const lineas = recetas.filter((r) => r.vigente).flatMap((r) => r.lineas);
  if (lineas.length > 0) {
    partes.push(
      "TRATAMIENTO EN CURSO:" +
        lineas
          .map(
            (l) =>
              `${String.fromCharCode(10)}- ${l.medicamento}` +
              (l.dosis ? `, ${l.dosis}` : "") +
              (l.frecuencia ? `, ${l.frecuencia}` : "") +
              (l.dia && l.dias ? ` (día ${l.dia} de ${l.dias})` : "")
          )
          .join("")
    );
  }
  // LO PUBLICADO, POR `publicadas()`.
  //
  // DEFECTO QUE ESTO CIERRA, y lo encontró el verificador de la
  // fase 4: acá había una consulta propia a `app_cli_publicaciones`
  // pidiendo una columna `titulo` que esa tabla NO TIENE. O sea el
  // contexto del asistente reventaba justo en el punto donde este
  // archivo dice, en su encabezado, que no hay que escribir
  // consultas propias. La función que ya existía habría sido
  // correcta la primera vez.
  const { publicadas } = await import("./publicaciones");
  const pub = await publicadas(db, propietarioId, { pacienteId }).catch(() => []);
  if (pub.length > 0) {
    partes.push(
      "LO QUE LA CLÍNICA YA LE COMPARTIÓ:" +
        pub
          .slice(0, 10)
          .map(
            (x) =>
              `${String.fromCharCode(10)}- ${ETIQUETA_PUBLICADA[x.tipo] ?? x.tipo}` +
              (x.publicadoEn ? ` del ${x.publicadoEn.slice(0, 10)}` : "")
          )
          .join("")
    );
  }
  return { texto: partes.join("\n\n"), partes };
}

// ---------------------------------------------------------------------
// LA CONVERSACIÓN
// ---------------------------------------------------------------------

export interface OfertaDeHoras {
  servicioId: string;
  etiqueta: string;
  fecha: string;
  horas: Array<{ hora: string; medicoId: string }>;
}

export interface Mensaje {
  id: string;
  rol: "cliente" | "asistente";
  texto: string;
  /** Lo que el asistente ofreció en ese mensaje, si ofreció algo. */
  horasOfrecidas: OfertaDeHoras | null;
  urgencia: boolean;
  fotos: Array<{ archivoId: string }>;
  creadoEn: string;
}

export interface Conversacion {
  id: string;
  pacienteId: string;
  paciente: string;
  urgencia: boolean;
  citaId: string | null;
  mensajes: Mensaje[];
}

/**
 * La conversación en curso de esta mascota, o `null`.
 *
 * «EN CURSO» ES UNA SOLA DEFINICIÓN —el último mensaje tiene menos
 * de 24 horas— y vive acá para que la pantalla y `abrirConversacion`
 * no puedan discrepar. La ruta tenía su propia consulta, con un
 * `cerrada_en IS NULL` sobre una columna que la tabla no tiene: o
 * sea, devolvía 500. Y aun arreglando la columna, dos definiciones
 * distintas habrían dejado a la pantalla mostrando un hilo que el
 * siguiente mensaje no iba a continuar.
 *
 * NO CREA NADA. Abrir la pantalla no es escribir: una conversación
 * vacía en la ficha del paciente le diría a la clínica que el
 * cliente consultó algo cuando solamente miró.
 */
export async function conversacionAbierta(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  pacienteId: string
): Promise<string | null> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM app_cli_conversaciones
      WHERE tenant_id = $1 AND propietario_id = $2 AND paciente_id = $3
        AND ultimo_en > now() - interval '24 hours'
      ORDER BY ultimo_en DESC LIMIT 1`,
    [tenantId, propietarioId, pacienteId]
  );
  return r.rows[0]?.id ?? null;
}

export async function abrirConversacion(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  pacienteId: string
): Promise<string> {
  // UNA CONVERSACIÓN ABIERTA POR MASCOTA. Dos hilos a la vez sobre el
  // mismo perro serían dos historias que la clínica tendría que juntar
  // a mano para entender qué pasó.
  const ya = await conversacionAbierta(db, tenantId, propietarioId, pacienteId);
  if (ya) return ya;

  const r = await db.query<{ id: string }>(
    `INSERT INTO app_cli_conversaciones (tenant_id, propietario_id, paciente_id)
     VALUES ($1,$2,$3) RETURNING id`,
    [tenantId, propietarioId, pacienteId]
  );
  return r.rows[0].id;
}

export async function verConversacion(
  db: PoolClient,
  tenantId: string,
  conversacionId: string
): Promise<Conversacion | null> {
  const c = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    urgencia: boolean;
    cita_id: string | null;
  }>(
    `SELECT c.id, c.paciente_id, pa.nombre AS paciente, c.urgencia, c.cita_id
       FROM app_cli_conversaciones c JOIN pacientes pa ON pa.id = c.paciente_id
      WHERE c.id = $1 AND c.tenant_id = $2`,
    [conversacionId, tenantId]
  );
  if (!c.rows[0]) return null;

  const m = await db.query<{
    id: string;
    rol: "cliente" | "asistente";
    texto: string;
    horas_ofrecidas: Mensaje["horasOfrecidas"];
    urgencia: boolean;
    creado_en: string;
  }>(
    `SELECT id, rol, texto, horas_ofrecidas, urgencia, creado_en::text
       FROM app_cli_mensajes WHERE conversacion_id = $1 ORDER BY creado_en`,
    [conversacionId]
  );
  const fotos = await db.query<{ mensaje_id: string; archivo_id: string }>(
    `SELECT mensaje_id, archivo_id FROM app_cli_mensaje_fotos
      WHERE tenant_id = $1 AND mensaje_id = ANY($2::uuid[])`,
    [tenantId, m.rows.map((x) => x.id)]
  );

  return {
    id: c.rows[0].id,
    pacienteId: c.rows[0].paciente_id,
    paciente: c.rows[0].paciente,
    urgencia: c.rows[0].urgencia === true,
    citaId: c.rows[0].cita_id,
    mensajes: m.rows.map((x) => ({
      id: x.id,
      rol: x.rol,
      texto: x.texto,
      horasOfrecidas: x.horas_ofrecidas,
      urgencia: x.urgencia === true,
      fotos: fotos.rows.filter((f) => f.mensaje_id === x.id).map((f) => ({ archivoId: f.archivo_id })),
      creadoEn: x.creado_en,
    })),
  };
}

// ---------------------------------------------------------------------
// RESPONDER
// ---------------------------------------------------------------------

export type MotivoSinRespuesta =
  | "apagado"
  | "fuera_de_horario"
  | "tope_diario"
  | "sin_saldo"
  | "sin_modelo";

export interface Respuesta {
  ok: boolean;
  motivo?: MotivoSinRespuesta;
  mensaje: string;
  urgencia: boolean;
  /** El teléfono de la clínica, cuando hay que llamar. */
  telefono?: string | null;
  /** Cuando el asistente deriva, las horas que ofrece (pantalla 22). */
  horas?: Array<{ hora: string; medicoId: string }>;
  servicioId?: string | null;
  /** El día de esas horas, y el nombre del servicio que se ofrece. */
  fecha?: string;
  servicio?: string;
  conversacionId?: string;
}

/** Un salto de línea. Escrito así porque en un literal con comillas
 *  invertidas la secuencia de escape se confunde con el SQL de al
 *  lado más de lo que ayuda. */
const SALTO = String.fromCharCode(10);

const AVISO_URGENCIA =
  "esto no puede esperar y esta app no atiende emergencias. Llame a la clínica ahora mismo";

export async function responder(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    pacienteId: string;
    texto: string;
    fotos?: string[];
    /** Para la prueba: responde sin llamar al modelo. */
    respuestaDePrueba?: string;
  }
): Promise<Respuesta> {
  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) {
    return { ok: false, motivo: "apagado", mensaje: "El asistente no está disponible.", urgencia: false };
  }

  const hoy = await hoyEnLaClinica(db, tenantId);
  const conversacionId = await abrirConversacion(
    db,
    tenantId,
    datos.propietarioId,
    datos.pacienteId
  );

  // EL TOPE DIARIO SE CUENTA POR MENSAJES DEL CLIENTE, no por
  // conversaciones: diez conversaciones de un mensaje y una de diez
  // cuestan lo mismo.
  const hoyCuantos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM app_cli_mensajes m JOIN app_cli_conversaciones c ON c.id = m.conversacion_id
      WHERE c.tenant_id = $1 AND c.propietario_id = $2
        AND m.rol = 'cliente' AND m.creado_en::date = $3::date`,
    [tenantId, datos.propietarioId, hoy]
  );
  if (Number(hoyCuantos.rows[0]?.n ?? 0) >= cfg.topeDiario) {
    return {
      ok: false,
      motivo: "tope_diario",
      mensaje:
        `Por hoy ya conversamos bastante. Si necesita algo más, llame a la clínica o ` +
        `pida una cita desde la app.`,
      urgencia: false,
      conversacionId,
    };
  }

  const urgencia = detectarUrgencia(datos.texto);

  // EL MENSAJE DEL CLIENTE SE GUARDA SIEMPRE, incluso si después no se
  // responde: la clínica tiene que ver lo que el cliente escribió,
  // sobre todo si era una urgencia.
  const mensajeCliente = await db.query<{ id: string }>(
    `INSERT INTO app_cli_mensajes (tenant_id, conversacion_id, rol, texto, urgencia)
     VALUES ($1,$2,'cliente',$3,$4) RETURNING id`,
    [tenantId, conversacionId, datos.texto, urgencia.hay]
  );
  for (const archivoId of datos.fotos ?? []) {
    await db.query(
      `INSERT INTO app_cli_mensaje_fotos (mensaje_id, archivo_id, tenant_id)
       VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [mensajeCliente.rows[0].id, archivoId, tenantId]
    );
  }
  await db.query(`UPDATE app_cli_conversaciones SET ultimo_en = now() WHERE id = $1`, [
    conversacionId,
  ]);

  // ---------------------------------------------------------------
  // LA URGENCIA CORTA ACÁ, ANTES DEL MODELO
  // ---------------------------------------------------------------
  if (urgencia.hay) {
    const tel = await telefonoDeLaClinica(db, tenantId);
    const texto =
      `Por lo que me cuenta —${urgencia.que}—, ${AVISO_URGENCIA}` +
      (tel ? `: ${tel}.` : ".") +
      ` No espere a que mejore y no le dé ningún medicamento por su cuenta.`;
    await db.query(
      `INSERT INTO app_cli_mensajes (tenant_id, conversacion_id, rol, texto, urgencia)
       VALUES ($1,$2,'asistente',$3,true)`,
      [tenantId, conversacionId, texto]
    );
    await db.query(
      `UPDATE app_cli_conversaciones SET urgencia = true, ultimo_en = now() WHERE id = $1`,
      [conversacionId]
    );
    await crearTareaParaRecepcion(db, tenantId, {
      propietarioId: datos.propietarioId,
      pacienteId: datos.pacienteId,
      conversacionId,
      que: urgencia.que ?? "una señal de urgencia",
    });
    return { ok: true, mensaje: texto, urgencia: true, telefono: tel, conversacionId };
  }

  // ---------------------------------------------------------------
  // LA FRANJA HORARIA
  // ---------------------------------------------------------------
  //
  // VA DESPUÉS DE LA URGENCIA, NO ANTES. A las tres de la mañana el
  // asistente no orienta, pero una convulsión a las tres de la
  // mañana sigue mostrando el teléfono de la clínica: esa rama ya
  // retornó arriba. Poner la franja primero habría apagado
  // justamente la respuesta que no se puede apagar.
  //
  // El mensaje del cliente YA QUEDÓ GUARDADO, así que la clínica lo
  // ve por la mañana aunque nadie le haya contestado.
  const ahora = await horaEnLaClinica(db, tenantId);
  if (ahora < cfg.horaDesde || ahora >= cfg.horaHasta) {
    return {
      ok: false,
      motivo: "fuera_de_horario",
      mensaje:
        `El asistente atiende de ${cfg.horaDesde} a ${cfg.horaHasta}. Su mensaje quedó ` +
        `guardado y la clínica lo va a ver. Si es urgente, llame a la clínica.`,
      urgencia: false,
      conversacionId,
    };
  }

  // ---------------------------------------------------------------
  // EL SALDO DE IA
  // ---------------------------------------------------------------
  // `agenteId: null` y `tipoOperacion: "chat"`: el asistente del
  // cliente NO es un agente de Vetline Ai —no hay nada que habilitar
  // por clínica— y `tipoOperacion` no se guarda en ningún lado: solo
  // decide qué deja pasar la ventana de purga, donde únicamente el
  // informe sigue vivo. Es lo mismo que hacen el agente de ayuda y
  // el de fidelización.
  const verificacion = await verificarAntesDeGenerar(db, {
    tenantId,
    agenteId: null,
    tipoOperacion: "chat",
    disparadoPor: "usuario",
  });
  if (!verificacion.permitido) {
    return {
      ok: false,
      motivo: "sin_saldo",
      mensaje: mensajeRechazoGeneracion(verificacion.motivo!),
      urgencia: false,
      conversacionId,
    };
  }

  const contexto = await contextoDe(db, tenantId, datos.propietarioId, datos.pacienteId);
  const { serviciosReservables } = await import("./reservas");
  const reservables = await serviciosReservables(db, tenantId).catch(() => []);
  const historial = await db.query<{ rol: string; texto: string }>(
    `SELECT rol, texto FROM app_cli_mensajes
      WHERE conversacion_id = $1 ORDER BY creado_en DESC LIMIT 10`,
    [conversacionId]
  );

  let texto: string;
  if (datos.respuestaDePrueba !== undefined) {
    texto = datos.respuestaDePrueba;
  } else {
    try {
      const anthropic = requerirAnthropic();
      const r = await anthropic.messages.create({
        model: config.modeloAsesor,
        max_tokens: 500,
        system:
          INSTRUCCIONES +
          `${SALTO}${SALTO}--- SERVICIOS QUE SE PUEDEN AGENDAR ---${SALTO}` +
          (reservables.length > 0
            ? reservables.map((x) => `- ${x.etiqueta}`).join(SALTO)
            : "Ninguno: esta clínica no recibe reservas por la app. No ofrezca agendar; diga que llame.") +
          `${SALTO}${SALTO}--- EXPEDIENTE A LA VISTA ---${SALTO}` +
          contexto.texto,
        messages: historial.rows
          .reverse()
          .map((h) => ({
            role: h.rol === "cliente" ? ("user" as const) : ("assistant" as const),
            content: h.texto,
          })),
      });
      texto = r.content
        .filter((b) => b.type === "text")
        .map((b) => (b as { text: string }).text)
        .join(String.fromCharCode(10));
      await registrarUsoApi(db, {
        tenantId,
        casoId: null,
        medicoAgenteId: null,
        personaId: null,
        modelo: config.modeloAsesor,
        tokensEntrada: r.usage.input_tokens,
        tokensSalida: r.usage.output_tokens,
        tokensCacheEscritura: 0,
        tokensCacheLectura: 0,
        tipoConsumo: "clinico",
        disparadoPor: "usuario",
      });
    } catch (err) {
      console.error("[asistente] el modelo no contestó:", (err as Error).message);
      return {
        ok: false,
        motivo: "sin_modelo",
        mensaje:
          "Ahora mismo no puedo contestarle. Si es algo que no puede esperar, llame a la clínica.",
        urgencia: false,
        conversacionId,
      };
    }
  }

  // LA MARCA SE RECORTA ANTES DE GUARDAR, no solo antes de mostrar:
  // la clínica lee esta misma conversación en la ficha, y una línea
  // `AGENDAR: Consulta general` ahí sería ruido de implementación
  // metido en el expediente.
  const { limpio, servicio } = recortarMarca(texto);
  const oferta = servicio ? await horasParaDerivar(db, tenantId, servicio) : null;

  await db.query(
    `INSERT INTO app_cli_mensajes (tenant_id, conversacion_id, rol, texto, horas_ofrecidas)
     VALUES ($1,$2,'asistente',$3,$4::jsonb)`,
    [
      tenantId,
      conversacionId,
      limpio,
      oferta
        ? JSON.stringify({
            servicioId: oferta.servicioId,
            etiqueta: oferta.etiqueta,
            fecha: oferta.fecha,
            horas: oferta.horas,
          })
        : null,
    ]
  );
  await db.query(`UPDATE app_cli_conversaciones SET ultimo_en = now() WHERE id = $1`, [
    conversacionId,
  ]);

  return {
    ok: true,
    mensaje: limpio,
    urgencia: false,
    conversacionId,
    horas: oferta?.horas,
    servicioId: oferta?.servicioId ?? null,
    fecha: oferta?.fecha,
    servicio: oferta?.etiqueta,
  };
}

// ---------------------------------------------------------------------
// LA DERIVACIÓN A CITA (pantalla 22)
// ---------------------------------------------------------------------
//
// CÓMO SE SABE QUE HAY QUE AGENDAR: el modelo cierra con una línea
// `AGENDAR: <servicio>`. Se recorta antes de mostrar el mensaje y se
// busca ese servicio entre los reservables.
//
// ES UNA MARCA EN EL TEXTO Y NO UNA SEGUNDA LLAMADA de clasificación
// porque una segunda llamada duplicaría el costo de cada consulta
// para contestar algo que el modelo ya sabe mientras escribe. Y si
// un día se olvida de escribirla, no se rompe nada: el cliente ve su
// orientación y puede pedir la cita desde la pantalla 13, como
// siempre.
// ---------------------------------------------------------------------

const MARCA = /^\s*AGENDAR:\s*(.+)$/im;

export function recortarMarca(texto: string): { limpio: string; servicio: string | null } {
  const m = texto.match(MARCA);
  if (!m) return { limpio: texto.trim(), servicio: null };
  return {
    limpio: texto.replace(MARCA, "").trim(),
    servicio: m[1].trim().replace(/[.<>]/g, "").trim() || null,
  };
}

/**
 * Las horas que se le ofrecen al cliente cuando el asistente deriva.
 *
 * BUSCA EL PRIMER DÍA CON HORAS, hasta siete adelante. Ofrecer «hoy
 * no hay» y nada más obligaría al cliente a salir del asistente y
 * probar día por día en la pantalla 13, que es exactamente el paso
 * que esta pantalla viene a evitar.
 *
 * NO INVENTA DISPONIBILIDAD: llama a `horasOfrecidas` de la fase 3,
 * la misma que usa la pantalla de reservas. Si la clínica apagó las
 * reservas en línea, acá tampoco hay horas y el asistente solo dice
 * que llame.
 */
export async function horasParaDerivar(
  db: PoolClient,
  tenantId: string,
  nombreDelServicio: string | null
): Promise<{ servicioId: string; etiqueta: string; fecha: string; horas: Array<{ hora: string; medicoId: string }> } | null> {
  const { serviciosReservables, horasOfrecidas } = await import("./reservas");
  const servicios = await serviciosReservables(db, tenantId);
  if (servicios.length === 0) return null;

  // EL QUE EL MODELO NOMBRÓ, Y SI NO SE PARECE A NINGUNO, EL PRIMERO.
  // El primero de la lista es el que la clínica puso arriba, que en
  // la práctica es la consulta general: mejor ofrecer la consulta
  // que no ofrecer nada porque el modelo escribió «chequeo» y la
  // clínica le dice «consulta».
  const buscado = (nombreDelServicio ?? "").toLowerCase();
  const servicio =
    servicios.find((x) => x.etiqueta.toLowerCase() === buscado) ??
    servicios.find((x) => buscado.length > 3 && x.etiqueta.toLowerCase().includes(buscado)) ??
    servicios.find((x) => buscado.length > 3 && buscado.includes(x.etiqueta.toLowerCase())) ??
    servicios[0];

  const hoy = await hoyEnLaClinica(db, tenantId);
  for (let i = 0; i < 7; i++) {
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const fecha = d.toISOString().slice(0, 10);
    const r = await horasOfrecidas(db, tenantId, { servicioId: servicio.id, fecha });
    if (r.ok && r.horas.length > 0) {
      return {
        servicioId: servicio.id,
        etiqueta: servicio.etiqueta,
        fecha,
        // TRES HORAS, NO VEINTE: es una conversación, no una grilla.
        horas: r.horas.slice(0, 3),
      };
    }
  }
  return null;
}

/**
 * El cliente toca una hora de las que ofreció el asistente.
 *
 * PASA POR `pedirCita` DE LA FASE 3, sin atajos: ahí viven el tope de
 * pendientes, el modo automático o por solicitud, la retención y el
 * correo. Un camino propio para agendar desde el asistente sería un
 * segundo lugar donde esas reglas tendrían que mantenerse iguales.
 */
export async function agendarDesdeAsistente(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    pacienteId: string;
    conversacionId: string;
    servicioId: string;
    medicoId: string;
    fecha: string;
    hora: string;
  }
): Promise<{ ok: boolean; error?: string; modo?: string; citaId?: string }> {
  const { pedirCita } = await import("./reservas");
  const r = await pedirCita(db, tenantId, {
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId,
    servicioId: datos.servicioId,
    medicoId: datos.medicoId,
    fecha: datos.fecha,
    hora: datos.hora,
    nota: "Pedida desde el asistente de la app.",
  });
  if (!r.ok) return { ok: false, error: r.error };

  const citaId = r.modo === "automatica" ? r.citaId : null;
  if (citaId) {
    await db.query(
      `UPDATE app_cli_conversaciones SET cita_id = $2, ultimo_en = now() WHERE id = $1`,
      [datos.conversacionId, citaId]
    );
  }
  const dicho =
    r.modo === "automatica"
      ? `Listo: le quedó la cita el ${datos.fecha} a las ${datos.hora}.`
      : `Pedido enviado: la clínica le confirma la hora del ${datos.fecha} a las ${datos.hora}.`;
  await db.query(
    `INSERT INTO app_cli_mensajes (tenant_id, conversacion_id, rol, texto)
     VALUES ($1,$2,'asistente',$3)`,
    [tenantId, datos.conversacionId, dicho]
  );
  return { ok: true, modo: r.modo, citaId: citaId ?? undefined };
}

/** La hora de pared de la clínica, «HH:MM», para la franja. */
async function horaEnLaClinica(db: PoolClient, tenantId: string): Promise<string> {
  const r = await db.query<{ hhmm: string }>(
    `SELECT to_char(now() AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'),
            'HH24:MI') AS hhmm`,
    [tenantId]
  );
  return r.rows[0].hhmm;
}

const INSTRUCCIONES = `Usted es el asistente de una clínica veterinaria de Costa Rica y le habla
al DUEÑO de la mascota, no al personal.

CÓMO HABLA
- Español de Costa Rica, con trato de USTED. Nunca «vos», «podés», «revisá».
- Dos o tres párrafos cortos como mucho. Quien escribe está preocupado, no quiere leer una página.

QUÉ PUEDE HACER
- Orientar con lo que figura en el expediente a la vista.
- Decir QUÉ SEÑALES VIGILAR y cuándo llamar a la clínica. Esto casi siempre corresponde: termine
  con dos o tres señales concretas.
- Decir que algo necesita a la doctora, y ofrecer agendar.

QUÉ NO HACE, NUNCA
- No diagnostica. No dice qué enfermedad es.
- No receta ni sugiere medicamentos, ni los de humanos ni los de otra mascota.
- No cambia una dosis ni dice que se suspenda un tratamiento.
- No inventa nada que no esté en el expediente a la vista. Si no lo sabe, lo dice.

SI LA PREGUNTA NECESITA A LA DOCTORA
Dígalo en la primera frase, sin rodeos, y explique por qué en una línea. No minimice.
Y TERMINE EL MENSAJE con una última línea sola, exactamente así:
AGENDAR: <nombre del servicio, copiado tal cual de la lista de abajo>
Esa línea no se le muestra al cliente: la usa la app para ofrecerle las horas libres. Si la
consulta NO necesita a la doctora, no escriba esa línea.`;

async function telefonoDeLaClinica(db: PoolClient, tenantId: string): Promise<string | null> {
  const r = await db.query<{ telefono: string | null }>(
    `SELECT telefono FROM tenants WHERE id = $1`,
    [tenantId]
  );
  return r.rows[0]?.telefono ?? null;
}

/**
 * La tarea para recepción.
 *
 * SE CREA SIEMPRE QUE HAY URGENCIA, aunque el cliente después no llame:
 * el valor de la tarea es que alguien de la clínica sepa que un dueño
 * escribió asustado, y pueda llamarlo.
 */
async function crearTareaParaRecepcion(
  db: PoolClient,
  tenantId: string,
  datos: { propietarioId: string; pacienteId: string; conversacionId: string; que: string }
): Promise<void> {
  try {
    const { crearTarea } = await import("../crm/tareas");
    await crearTarea(db, tenantId, null, {
      titulo: `Urgencia en la app: ${datos.que}`,
      detalle:
        `Un cliente describió ${datos.que} en el asistente de la app. Se le mostró el ` +
        `teléfono de la clínica. Conviene llamarlo.`,
      propietarioId: datos.propietarioId,
      pacienteId: datos.pacienteId,
      origen: "asistente_app",
    });
  } catch (err) {
    // NO TUMBA LA RESPUESTA. El cliente ya vio el teléfono, que es lo
    // que importa; que la tarea no se haya creado es un problema
    // nuestro y se ve en el registro.
    console.error("[asistente] no se pudo crear la tarea de urgencia:", (err as Error).message);
  }
}

export async function marcarRevisada(
  db: PoolClient,
  tenantId: string,
  conversacionId: string,
  personaId: string | null
): Promise<boolean> {
  const r = await db.query(
    `UPDATE app_cli_conversaciones
        SET revisada_en = now(), revisada_por = $3
      WHERE id = $1 AND tenant_id = $2 AND revisada_en IS NULL`,
    [conversacionId, tenantId, personaId]
  );
  return (r.rowCount ?? 0) > 0;
}

export async function aceptoElAviso(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM app_cli_aviso_asistente WHERE tenant_id = $1 AND propietario_id = $2`,
    [tenantId, propietarioId]
  );
  return r.rows.length > 0;
}

export async function aceptarElAviso(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<void> {
  await db.query(
    `INSERT INTO app_cli_aviso_asistente (tenant_id, propietario_id)
     VALUES ($1,$2) ON CONFLICT (propietario_id) DO NOTHING`,
    [tenantId, propietarioId]
  );
}
