import { hoyEnLaClinica } from "./fecha";
import { Pool, PoolClient } from "pg";
import { anotarCorreoDeNotificacion } from "./crm/mensajeria";
import { puedeEnviar } from "./crm/consentimientos";
import { DatosPlantilla, LLEVA_ENLACE_DE_BAJA, TipoCorreo, enviarCorreoTransaccional } from "./correos";
import { enlaceDeBaja } from "./recordatorios/bajaDeAvisos";
import { AdjuntoEmail } from "./email";

// ---------------------------------------------------------------------
// prompt_code_notificaciones_pendientes.md — punto único de emisión.
// Antes cada disparador de notificaciones.job.ts repetía el mismo par de
// pasos (insertar en `notificaciones`, mandar el correo) por su cuenta.
// Ahora vive acá, para que también lo usen los flujos que responden a un
// hecho (citas.routes.ts, casos.routes.ts) sin que cada uno arme su
// propio envío — es la misma disciplina que ya se aplicó para el envío
// en sí (prompt_code_notificaciones.md).
//
// Tipado sobre Pool | PoolClient (mismo patrón que correos.ts y
// suspensionBloqueo.ts) porque se llama tanto desde el job diario (pool
// crudo, sin request activo) como desde handlers de ruta (req.db!, ya
// dentro de una transacción).
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

// El envío en sí — separado de emitirNotificacion() porque
// procesarRecordatoriosCita necesita su propio INSERT con
// ON CONFLICT ... DO NOTHING (dedup por índice único, no por ventana de
// tiempo como el resto) antes de llegar a este paso.
export async function enviarNotificacionPorCorreo<T extends TipoCorreo>(
  db: EjecutorSql,
  tenantId: string,
  notificacionId: string,
  destinatarioTipo: "propietario" | "medico",
  destinatarioId: string,
  tipo: T,
  datos: DatosPlantilla[T],
  adjuntos?: AdjuntoEmail[],
  /**
   * De qué paciente es el aviso, cuando hay uno.
   *
   * Viaja hasta `correos_enviados` para que el registro de envíos pueda
   * decir «a Marta, por Nube» sin resolverlo por la dirección de correo.
   */
  pacienteId?: string | null
): Promise<void> {
  try {
    const tabla = destinatarioTipo === "propietario" ? "propietarios" : "personas";
    const destinatario = await db.query(`SELECT email FROM ${tabla} WHERE id = $1`, [destinatarioId]);
    const email = destinatario.rows[0]?.email;
    if (!email) {
      await db.query(`UPDATE notificaciones SET estado = 'fallida', error = $2 WHERE id = $1`, [
        notificacionId,
        "El destinatario no tiene correo electrónico cargado.",
      ]);
      return;
    }

    // ---------------------------------------------------------------
    // EL ENLACE DE BAJA SE ARMA ACÁ, Y EN NINGÚN OTRO LADO
    // ---------------------------------------------------------------
    //
    // Es el único punto del sistema que sabe las dos cosas a la vez:
    // QUÉ tipo de correo es y A QUÉ DUEÑO va. `enviarCorreoTransaccional`
    // solo recibe una dirección de correo, y la plantilla no recibe ni
    // eso.
    //
    // Por eso la guarda vive del otro lado: `construirCorreo` se NIEGA a
    // armar un recordatorio sin enlace. Si mañana alguien manda uno de
    // estos tipos por otro camino, no sale sin enlace: falla.
    //
    // Solo para el dueño. Un aviso al MÉDICO de la clínica —su agenda de
    // mañana, un seguimiento pendiente— no lleva enlace de baja: es
    // parte de su trabajo, no una suscripción.
    const enlaceBaja =
      destinatarioTipo === "propietario" && LLEVA_ENLACE_DE_BAJA.has(tipo)
        ? await enlaceDeBaja(db, tenantId, destinatarioId)
        : null;

    const { correoEnviadoId, resultado } = await enviarCorreoTransaccional(
      db,
      tenantId,
      email,
      tipo,
      datos,
      adjuntos,
      enlaceBaja,
      // DE QUIÉN ES ESTE CORREO (punto 25). Es el camino por el que sale
      // la mayor parte de lo que recibe un cliente, y es el único que
      // sabe las tres cosas: el dueño, su mascota y que esto lo disparó
      // el sistema. Sin esto, el registro de envíos tendría que
      // adivinar el cliente por la dirección de correo.
      {
        propietarioId: destinatarioTipo === "propietario" ? destinatarioId : null,
        pacienteId: pacienteId ?? null,
      }
    );
    if (resultado === "no_configurado") return; // Resend no configurado: se mantiene 'simulada'.
    // `simulado` ES UN ESTADO PROPIO, no un fallo (punto 18). El correo
    // se armó bien y no salió porque el ambiente lo frena —local sin
    // `ENVIOS_REALES=1`, o `CORREOS_APAGADOS=1` en el arranque—.
    // Llamarlo «fallida» diría que algo se rompió, y llamarlo «enviada»
    // diría que el cliente lo recibió: `notificaciones` ya tiene
    // «simulada» para exactamente esto.
    const estadoNotificacion =
      resultado === "enviado" ? "enviada" : resultado === "simulado" ? "simulada" : "fallida";
    // `enviada_en` solo cuando salió de verdad: en una fallida queda en
    // NULL, que es la verdad. La rama de WhatsApp la escribe igual —ahí
    // se descubrió que la columna no existía (migración 148)—.
    // LOS DOS `$2` LLEVAN EL MISMO CAST A PROPÓSITO, y la razón es un
    // defecto real: `estado` es `varchar` y la comparación del CASE
    // contra un literal deducía `text`, así que Postgres rechazaba la
    // consulta entera con `42P08 inconsistent types deduced for
    // parameter $2`. Y el momento en que lo hacía era el peor posible:
    // el correo YA había salido, así que la transacción abortaba
    // después del envío y se perdía tanto el `estado = 'enviada'` como
    // la fila de `correos_enviados` que el mismo bloque acababa de
    // escribir. Desde el 2026-11-27 hasta acá, ninguna notificación que
    // despachara un correo de verdad quedaba registrada como enviada.
    // Lo encontró el verificador de la fase 2 de la app del cliente.
    await db.query(
      // LOS DOS `::varchar` NO SOBRAN. Sin ellos, Postgres deduce
      // `character varying` por el SET y `text` por la comparación del
      // CASE, y rechaza la consulta entera con
      // «42P08 inconsistent types deduced for parameter $2».
      //
      // Estaba así desde el 27 de noviembre (commit c9832d2) y el
      // síntoma era el peor posible: el correo SALE y después esta
      // actualización falla, con lo que la transacción se va atrás y el
      // aviso queda sin registro de haberse enviado — o se reintenta y
      // el cliente recibe el mismo correo otra vez. Lo encontró el
      // verificador de controlados al mandar el aviso de un arqueo.
      `UPDATE notificaciones
          SET estado = $2::varchar, correo_enviado_id = $3,
              enviada_en = CASE WHEN $2::varchar = 'enviada' THEN now() ELSE enviada_en END
        WHERE id = $1`,
      [notificacionId, estadoNotificacion, correoEnviadoId]
    );

    // ---------------------------------------------------------------
    // LA PRIMERA VEZ QUE LE ESCRIBIMOS A ESTE CLIENTE
    // ---------------------------------------------------------------
    //
    // Se marca SOLO SI EL CORREO SALIÓ. Un envío fallido no gastó el
    // primer contacto: el próximo correo tiene que seguir presentando
    // el sistema, porque el cliente todavía no recibió nada.
    //
    // `COALESCE` en el WHERE y no un UPDATE a secas: la fecha es la del
    // PRIMER aviso y no la del último, y sobrescribirla convertiría la
    // columna en «último aviso», que es otro dato y ya tiene dónde
    // vivir (`notificaciones.enviada_en`).
    if (resultado === "enviado" && destinatarioTipo === "propietario") {
      await db.query(
        `UPDATE propietarios SET primer_aviso_en = now()
          WHERE id = $1 AND primer_aviso_en IS NULL`,
        [destinatarioId]
      );
    }
  } catch (err) {
    console.error(`[notificaciones] Fallo inesperado al procesar el envío de la notificación ${notificacionId}`, err);
    await db.query(`UPDATE notificaciones SET estado = 'fallida', error = $2 WHERE id = $1`, [
      notificacionId,
      err instanceof Error ? err.message : String(err),
    ]);
  }
}

export interface EmitirNotificacionParams<T extends TipoCorreo> {
  tenantId: string;
  tipo: T;
  destinatarioTipo: "propietario" | "medico";
  destinatarioId: string;
  asunto: string;
  contenido: string;
  datosCorreo: DatosPlantilla[T];
  casoId?: string | null;
  pacienteId?: string | null;
  citaId?: string | null;
  cuidadoPreventivoId?: string | null;
  /**
   * Lo que viaja con el correo. Va acá y no en `datosCorreo` por lo
   * mismo que en `enviarCorreoTransaccional`: la plantilla dice qué se
   * escribe y esto qué se acompaña. Lo necesita la receta (prompt 07c),
   * que sin su PDF es un correo que no sirve para nada.
   */
  adjuntos?: AdjuntoEmail[];
  /**
   * CUANDO ESTE ENVIO ES EL REINTENTO DE OTRO (cierre de D-009).
   *
   * Lo pasa `despacharEncoladas` al reemitir un aviso que habia quedado
   * esperando la franja horaria. Sirve para dos cosas: dejar el enlace
   * con la fila vieja, y arrastrar el contador de reintentos para que un
   * aviso no gire en el vacio si la franja nunca abre.
   */
  reintentoDe?: string;
  reintentos?: number;
  /**
   * ESTE AVISO LO DECIDIÓ EL SISTEMA, NO UNA PERSONA.
   *
   * Lo único que cambia es el TOPE DE FRECUENCIA de `puedeEnviar` —un
   * mensaje por semana por cliente—, que solo se aplica a lo automático.
   * Ver `SolicitudEnvio.automatico` en `crm/consentimientos.ts` para por
   * qué el valor por omisión es «no».
   *
   * Lo ponen los jobs y la cola de encolados. No lo pone la receta que
   * el médico manda por correo ni el certificado que pide el dueño: eso
   * tiene que salir aunque el cliente ya haya recibido algo el martes.
   */
  automatico?: boolean;
}

// Inserta la notificación (registro interno — campanita, historial) y
// dispara el envío real. Devuelve el id de la notificación creada.
/**
 * El freno del MODO DE ARRANQUE: fecha de corte y modo piloto.
 *
 * Devuelve el motivo por el que este aviso no sale, o `null` si puede
 * salir. Vive acá, al lado del punto único de envío, y no en el job:
 * los avisos no salen solo desde el job —la confirmación de una cita
 * sale al agendarla, el informe al cerrar la atención— y un freno que
 * solo está en el job no frena nada de eso.
 */
async function frenoDelArranque<T extends TipoCorreo>(
  db: EjecutorSql,
  params: EmitirNotificacionParams<T>
): Promise<string | null> {
  // --- La migración en curso (prompt 21 §1) -----------------------
  //
  // Es el freno MÁS FUERTE y por eso va primero: mientras se están
  // cargando miles de clientes reales con sus mascotas, los trabajos
  // nocturnos tendrían de golpe cumpleaños que saludar, vacunas
  // vencidas que recordar y clientes «nuevos» a los que dar la
  // bienvenida. Nada de eso puede salir.
  //
  // No alcanza con apagar los avisos uno por uno: la marca es una sola
  // cosa que se levanta a mano, con una confirmación que dice a cuántos
  // clientes podría escribirles.
  const marca = await db.query<{ migracion_en_curso: boolean }>(
    `SELECT migracion_en_curso FROM tenants WHERE id = $1`,
    [params.tenantId]
  );
  if (marca.rows[0]?.migracion_en_curso) {
    return "Migración en curso: los envíos de esta clínica están apagados hasta que la dirección los active.";
  }

  const cfg = await db.query<{ envios_desde: string | null; piloto_medicos: string[] }>(
    `SELECT envios_desde, piloto_medicos FROM configuracion_notificaciones WHERE tenant_id = $1`,
    [params.tenantId]
  );
  const fila = cfg.rows[0];
  if (!fila) return null;

  // Lo que sigue --corte de fecha y modo piloto-- es sobre el CLIENTE.
  // Un aviso interno al equipo no se frena por el piloto de diciembre.
  if (params.destinatarioTipo !== "propietario") return null;

  // --- La fecha de corte ------------------------------------------
  //
  // Se compara contra HOY y no contra la fecha del evento: lo que se
  // está decidiendo es «esta clínica ya encendió los envíos», y eso es
  // una fecha de activación. El evento viejo que no debe salir se filtra
  // por su propio lado —el job solo mira lo que vence de acá en
  // adelante—; esto es el cinturón: aunque algo viejo llegue hasta acá,
  // no sale.
  if (fila.envios_desde) {
    // EL DÍA DE LA CLÍNICA, no el de UTC. Lo marcó el verificador
    // `dia-de-la-clinica` apenas lo escribí: con el día de UTC, una
    // clínica de Costa Rica que encienda los envíos «hoy» no podría
    // mandar nada hasta las 6 de la tarde, porque para el servidor
    // todavía sería ayer.
    const hoy = await hoyEnLaClinica(db, params.tenantId);
    const desde = new Date(fila.envios_desde).toISOString().slice(0, 10);
    if (hoy < desde) {
      return `Los envíos de esta clínica están programados para empezar el ${desde}.`;
    }
  }

  // --- El modo piloto ---------------------------------------------
  const piloto = fila.piloto_medicos ?? [];
  if (piloto.length === 0) return null;

  // Sin paciente no hay forma de saber de qué médico es el aviso. En
  // modo piloto eso se frena: dejar pasar lo que no se puede atribuir
  // es, justamente, lo que el piloto viene a evitar.
  if (!params.pacienteId) {
    return "Modo piloto: el aviso no está asociado a un paciente, así que no se puede saber si es de los médicos del piloto.";
  }

  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM (
         SELECT a.medico_id FROM atenciones a
          WHERE a.tenant_id = $1 AND a.paciente_id = $2
          UNION
         SELECT c.medico_id FROM citas c
          WHERE c.tenant_id = $1 AND c.paciente_id = $2
       ) AS suyos
      WHERE suyos.medico_id = ANY($3::uuid[])`,
    [params.tenantId, params.pacienteId, piloto]
  );
  if (Number(r.rows[0]?.n ?? 0) === 0) {
    return "Modo piloto: este paciente no fue atendido ni agendado con los médicos del piloto.";
  }
  return null;
}

export async function emitirNotificacion<T extends TipoCorreo>(
  db: EjecutorSql,
  params: EmitirNotificacionParams<T>
): Promise<string> {
  // EL PUNTO ÚNICO ANTES DE ENVIAR (prompt 03, sección 5).
  //
  // Solo para el cliente final: un aviso a un MÉDICO de la clínica no
  // es un mensaje de marketing ni necesita su consentimiento — es parte
  // de su trabajo, y la agenda del día siguiente tiene que llegarle a
  // las 20:30 si así está configurada.
  //
  // El registro interno (la campanita, el historial) se escribe IGUAL
  // cuando el envío queda bloqueado: la clínica tiene que poder ver que
  // había algo para avisar y por qué no salió. Lo que no sale es el
  // correo.
  //
  // EL CANAL YA NO ESTÁ FIJO EN CORREO (anexo 07-03, B4). Lo resuelve
  // `puedeEnviar` recorriendo los canales consentidos, empezando por el
  // preferido del cliente. Hasta acá, la preferencia que la clínica
  // cargaba en la ficha no influía en NADA: todas las notificaciones
  // del sistema —citas, recetas, preventivos, informes— salían por
  // correo igual.
  let bloqueo: string | null = null;
  let canalElegido: "correo" | "whatsapp" = "correo";
  let canalAlternativo = false;

  // EL MODO DE ARRANQUE (prompt 23 §2). Se consulta ANTES que el
  // consentimiento porque es un freno de la clínica entera, no de este
  // cliente: si la clínica todavía no encendió los envíos, no tiene
  // sentido ir a preguntar si este dueño los autorizó.
  //
  // Las dos reglas y por qué existen:
  //
  //   · **la fecha de corte** protege el arranque de un historial
  //     importado. La migración del 21b trae años de vacunas y
  //     desparasitaciones; sin este corte, el primer job diario le
  //     escribiría a cientos de clientes sobre cosas que ya pasaron;
  //   · **el modo piloto** limita los envíos a los pacientes de ciertos
  //     médicos. Del 9 al 13 de diciembre, solo la doctora del piloto.
  //
  // Igual que el consentimiento, esto NO impide registrar el aviso: la
  // clínica tiene que poder ver que había algo para avisar y por qué no
  // salió. Lo que no sale es el correo.
  // SE CONSULTA PARA CUALQUIER DESTINATARIO, no solo para el dueño: la
  // marca de migración apaga TODO envío, y un aviso a un médico de la
  // clínica también es un envío. El corte de fecha y el piloto solo
  // tienen sentido para el cliente, y la función lo distingue adentro.
  if (bloqueo === null) {
    const freno = await frenoDelArranque(db, params);
    if (freno) bloqueo = freno;
  }

  if (params.destinatarioTipo === "propietario" && bloqueo === null) {
    const veredicto = await puedeEnviar(db, {
      tenantId: params.tenantId,
      propietarioId: params.destinatarioId,
      pacienteId: params.pacienteId ?? null,
      finalidad: "salud",
      tipo: params.tipo,
      automatico: params.automatico === true,
    });
    if (!veredicto.puede) {
      bloqueo = veredicto.explicacion ?? veredicto.motivo ?? "sin motivo";
    } else {
      // NUNCA ES `push` ACÁ: `ordenDeCanales` solo prueba WhatsApp y
      // correo, y este llamado no pide canal. La comprobación está
      // escrita igual porque es lo que hace que el compilador
      // garantice la invariante en vez de que la garantice un
      // comentario.
      if (veredicto.canal !== "push") canalElegido = veredicto.canal;
      canalAlternativo = veredicto.canalAlternativo === true;
    }
  }

  // EL CANAL QUE DE VERDAD SE VA A USAR (prompt 10a).
  //
  // DEFECTO QUE ESTO CIERRA: esta columna existe desde el 03 con un
  // CHECK de un solo valor ('correo') y el INSERT no la escribía nunca.
  // Desde que el anexo 07-03 despacha por WhatsApp, **todo aviso enviado
  // por WhatsApp quedó registrado como «correo»**: la columna decía algo
  // que no era cierto. La migración 153 extiende el CHECK y acá se
  // escribe lo que se va a usar.
  const insertado = await db.query(
    `INSERT INTO notificaciones
       (tenant_id, tipo, destinatario_tipo, destinatario_id, caso_id, paciente_id, cita_id, cuidado_preventivo_id, asunto, contenido, canal)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      params.tenantId,
      params.tipo,
      params.destinatarioTipo,
      params.destinatarioId,
      params.casoId ?? null,
      params.pacienteId ?? null,
      params.citaId ?? null,
      params.cuidadoPreventivoId ?? null,
      params.asunto,
      params.contenido,
      canalElegido,
    ]
  );
  const notificacionId = insertado.rows[0].id as string;

  if (bloqueo) {
    // ---------------------------------------------------------------
    // LA FRANJA HORARIA NO ES UN FALLO: ES UN «TODAVIA NO»
    // ---------------------------------------------------------------
    //
    // Cierre de D-009, con la decision de Miguel del 2026-11-30. Hasta
    // hoy TODO bloqueo dejaba la fila en «fallida» y nadie la volvia a
    // mirar: un `recordatorio_cita` disparado a las 20:30 se perdia, y
    // el motivo decia «se manda a las 08:00» SIN QUE NADA LO MANDARA.
    //
    // Los otros bloqueos —el cliente no consintio, el tope del mes, un
    // duplicado— SI son definitivos: no cambian por esperar unas horas,
    // y reintentarlos seria insistirle a alguien que dijo que no.
    const esPorLaFranja = /franja|horario/i.test(bloqueo);
    if (esPorLaFranja && (params.reintentos ?? 0) <= 2) {
      const { proximaAperturaDeLaFranja } = await import("./notificacionesEncoladas");
      const cuando = await proximaAperturaDeLaFranja(db as PoolClient, params.tenantId);
      await db.query(
        `UPDATE notificaciones
            SET estado = 'encolada', error = $2, reintentar_en = $3,
                reintentos = $4, datos_correo = $5::jsonb
          WHERE id = $1`,
        [
          notificacionId,
          `Encolado: ${bloqueo}`,
          cuando,
          params.reintentos ?? 0,
          JSON.stringify(params.datosCorreo ?? {}),
        ]
      );
      console.log(
        `[notificaciones] ${params.tipo} encolado para ${cuando.toISOString()}: ${bloqueo}`
      );
      return notificacionId;
    }

    // «FRENADA», NO «FALLIDA». Es el punto 2 de la cola del 16/12, y lo
    // que lo motivó se puede contar: en Medicavet había **296
    // notificaciones en rojo como «fallida»** y 294 de ellas no habían
    // fallado — decían «No se envió: los envíos de esta clínica están
    // apagados», que es una decisión del sistema, no un error.
    //
    // Las otras 2 sí eran fallos de verdad, y esa es exactamente la razón
    // por la que importa: con 294 falsos en rojo, los 2 reales no los ve
    // nadie.
    //
    // Un freno NO SE REINTENTA y no hay nada que arreglar; un fallo sí.
    // Pintarlos iguales es pedirle a la clínica que adivine cuál es cuál.
    await db.query(`UPDATE notificaciones SET estado = 'frenada', error = $2 WHERE id = $1`, [
      notificacionId,
      `No se envió: ${bloqueo}`,
    ]);
    await anotarCorreoDeNotificacion(db as PoolClient, params.tenantId, {
      propietarioId: params.destinatarioId,
      pacienteId: params.pacienteId ?? null,
      tipo: params.tipo,
      // «frenado» y no «bloqueado»: los dos existen en el registro de
      // envíos y significan cosas distintas. «bloqueado» es del canal
      // —el cliente pidió la baja—; «frenado» es «el sistema decidió no
      // mandarlo ahora».
      estado: "frenado",
      motivo: bloqueo,
    });
    console.log(`[notificaciones] ${params.tipo} no salió: ${bloqueo}`);
    return notificacionId;
  }

  await despacharNotificacion(db, notificacionId, {
    tenantId: params.tenantId,
    tipo: params.tipo,
    destinatarioTipo: params.destinatarioTipo,
    destinatarioId: params.destinatarioId,
    pacienteId: params.pacienteId ?? null,
    asunto: params.asunto,
    contenido: params.contenido,
    datosCorreo: params.datosCorreo,
    adjuntos: params.adjuntos,
    canal: canalElegido,
    canalAlternativo,
  });

  return notificacionId;
}

/**
 * EL DESPACHO, POR EL CANAL DEL VEREDICTO.
 *
 * WhatsApp va por `crm/mensajeria.ts`, que es el único que tiene
 * proveedor (simulado en desarrollo, con el setter que se niega a usar
 * uno real sin ENVIOS_REALES=1). El correo sigue por donde siempre, con
 * su plantilla y su marca de clínica: el mensaje de WhatsApp es texto,
 * no tiene plantilla HTML, y por eso NO se puede mandar lo mismo por los
 * dos lados.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ESTO ES UNA FUNCIÓN APARTE (cierre de D-009)
 * ---------------------------------------------------------------------
 *
 * Porque la cola de avisos encolados tiene que mandar una fila QUE YA
 * EXISTE, sin insertar otra.
 *
 * El primer intento fue reemitir llamando otra vez a
 * `emitirNotificacion`, y lo frenó la base:
 * `idx_notificaciones_recordatorio_unico` garantiza UNA sola
 * notificación de `recordatorio_cita` por cita, y el reintento habría
 * sido la segunda. El índice tiene razón —«una sola notificación de
 * recordatorio por cita, nunca duplicada»— así que lo que estaba mal era
 * el reintento.
 *
 * Con el despacho acá, la fila encolada CAMBIA DE ESTADO en vez de
 * duplicarse: «el recordatorio de esta cita» sigue siendo una cosa, y la
 * garantía de la base sigue en pie.
 */
export async function despacharNotificacion(
  db: EjecutorSql,
  notificacionId: string,
  datos: {
    tenantId: string;
    tipo: TipoCorreo;
    destinatarioTipo: "propietario" | "medico";
    destinatarioId: string;
    pacienteId: string | null;
    asunto: string;
    contenido: string;
    datosCorreo: unknown;
    adjuntos?: unknown;
    canal: "correo" | "whatsapp";
    canalAlternativo: boolean;
  }
): Promise<void> {
  if (datos.canal === "whatsapp") {
    // ---------------------------------------------------------------
    // WHATSAPP ASISTIDO (prompt 20): SIN API NO SE ENVÍA, SE ENCARGA
    // ---------------------------------------------------------------
    //
    // La clínica usa WhatsApp Business —la aplicación, sin API—, así que
    // cuando el aviso resuelve a WhatsApp y el tipo está configurado
    // para el canal asistido, esto **no manda nada**: crea un envío
    // pendiente en la bandeja de recepción, con el mismo registro en
    // `notificaciones` y después de haber pasado por `puedeEnviar()`.
    //
    // EL RESPALDO: si el cliente no tiene un teléfono que sirva, el
    // aviso **cae al correo** en vez de perderse. Eso es lo que hace que
    // encender este canal no deje a nadie sin avisar.
    const {
      configuracionDeTipo,
      crearEnvioAsistido,
      datosDePlantillaDelAviso,
      EnvioNoCreado,
      textoDeWhatsApp,
    } = await import("./crm/whatsappAsistido");
    const cfg = await configuracionDeTipo(db as PoolClient, datos.tenantId, datos.tipo);
    // `canalEfectivo` Y NO `canal`: mientras el interruptor de la
    // clínica está apagado, el efectivo es «correo» para todos los
    // tipos y este bloque no se toca (punto 22 de la cola del 03/12).
    if (cfg.canalEfectivo === "whatsapp_asistido" || cfg.canalEfectivo === "ambos") {
      // ---------------------------------------------------------------
      // UNA PLANTILLA QUE NO SE RESUELVE NO SALE — punto 20, 15/12
      // ---------------------------------------------------------------
      //
      // La regla la decide `resolverPlantilla` y es una sola para los
      // avisos, las oportunidades y la fidelizacion. Antes el hueco
      // quedaba a la vista: «la vacuna de {{servicio}} el {{fecha}}».
      //
      // SE RESUELVE ANTES DE CREAR EL ENVIO, no adentro del try del
      // envio: un mensaje frenado no es un envio que fallo, es un envio
      // que no se intento, y mezclarlos haria que el reintento del tope
      // diario lo tratara como suyo.
      // LA FECHA, LA HORA Y EL SERVICIO SALEN DE `datosCorreo`, que ya
      // viene tipado por tipo. Sin esto, diez de las doce plantillas se
      // frenarían siempre: ver el comentario de `datosDePlantillaDelAviso`.
      const delAviso = datosDePlantillaDelAviso(
        datos.tipo,
        datos.datosCorreo as unknown as Record<string, unknown>
      );
      const resuelto = await textoDeWhatsApp(db as PoolClient, datos.tenantId, {
        plantilla: cfg.plantilla,
        tipo: datos.tipo,
        propietarioId: datos.destinatarioId,
        pacienteId: datos.pacienteId,
        asunto: datos.asunto,
        contenido: datos.contenido,
        fecha: delAviso.fecha,
        hora: delAviso.hora,
        servicio: delAviso.servicio,
      });
      if (!resuelto.ok) {
        await db.query(
          `UPDATE notificaciones
              SET estado = 'frenada', error = $2, plantilla_variable_faltante = $3
            WHERE id = $1`,
          [notificacionId, resuelto.motivo, resuelto.faltan[0] ?? null]
        );
        // QUEDA EN «Envios a clientes» con su motivo, no en silencio.
        await anotarCorreoDeNotificacion(db as PoolClient, datos.tenantId, {
          propietarioId: datos.destinatarioId,
          pacienteId: datos.pacienteId ?? null,
          tipo: datos.tipo,
          estado: "frenado",
          motivo: resuelto.motivo,
        });
        // Y SI ES LA SEGUNDA SEGUIDA DEL MISMO TIPO POR LA MISMA
        // VARIABLE, al administrador por la campana: una plantilla rota
        // deja de avisar a TODOS los clientes de ese tipo, y nadie entra
        // a mirar la lista de envios todos los dias.
        const { avisarSiLaPlantillaFallaDosVeces } = await import("./mensajes/avisoDePlantilla");
        await avisarSiLaPlantillaFallaDosVeces(db as PoolClient, datos.tenantId, {
          tipo: datos.tipo,
          variable: resuelto.faltan[0] ?? null,
          motivo: resuelto.motivo,
        });
        console.log(`[notificaciones] ${datos.tipo} FRENADO: ${resuelto.motivo}`);
        return;
      }

      let creado = false;
      try {
        await crearEnvioAsistido(db as PoolClient, datos.tenantId, {
          notificacionId,
          propietarioId: datos.destinatarioId,
          pacienteId: datos.pacienteId,
          tipo: datos.tipo,
          texto: resuelto.texto,
          configuracion: cfg,
        });
        creado = true;
      } catch (err) {
        if (!(err instanceof EnvioNoCreado)) throw err;
        if (err.motivo === "tope_diario") {
          // EL TOPE NO PIERDE EL AVISO: queda encolado para mañana, y la
          // cola de encolados ya sabe reintentar y descartar lo que dejó
          // de tener sentido (cierre de D-009).
          const manana = new Date();
          manana.setDate(manana.getDate() + 1);
          manana.setHours(8, 0, 0, 0);
          await db.query(
            `UPDATE notificaciones SET estado = 'encolada', error = $2, reintentar_en = $3,
                    datos_correo = $4::jsonb
              WHERE id = $1`,
            [
              notificacionId,
              `Encolado: ${err.message}`,
              manana,
              JSON.stringify(datos.datosCorreo ?? {}),
            ]
          );
          return;
        }
        // SIN TELÉFONO: al correo, y dicho en el registro.
        console.log(`[notificaciones] ${datos.tipo}: sin teléfono de WhatsApp, sale por correo.`);
        await db.query(`UPDATE notificaciones SET canal = 'correo' WHERE id = $1`, [
          notificacionId,
        ]);
      }
      if (creado) {
        await db.query(
          `UPDATE notificaciones SET estado = 'asistida', canal = 'whatsapp_asistido'
            WHERE id = $1`,
          [notificacionId]
        );
        // `ambos` manda TAMBIÉN el correo. No es el valor por omisión
        // justamente porque duplica; quien lo elige quiere las dos cosas.
        if (cfg.canalEfectivo !== "ambos") return;
      }
    } else {
      // El tipo está configurado en «correo» pero el cliente prefiere
      // WhatsApp y hay proveedor: el camino de siempre, por la
      // mensajería del CRM.
    const { enviarMensaje } = await import("./crm/mensajeria");
    await enviarMensaje(db as PoolClient, datos.tenantId, {
      propietarioId: datos.destinatarioId,
      pacienteId: datos.pacienteId,
      canal: "whatsapp",
      finalidad: "salud",
      tipo: datos.tipo,
      texto: `${datos.asunto}\n\n${datos.contenido}`,
    });
    await db.query(
      `UPDATE notificaciones SET estado = 'enviada', enviada_en = now() WHERE id = $1`,
      [notificacionId]
    );
    if (datos.canalAlternativo) {
      console.log(
        `[notificaciones] ${datos.tipo} salió por WhatsApp y no por el canal preferido del cliente.`
      );
    }
    await tambienPorPush(db, datos);
    return;
    }
  }

  await enviarNotificacionPorCorreo(
    db,
    datos.tenantId,
    notificacionId,
    datos.destinatarioTipo,
    datos.destinatarioId,
    datos.tipo,
    datos.datosCorreo as never,
    datos.adjuntos as never,
    datos.pacienteId ?? null
  );

  // El correo, anotado en el registro del CRM: es sobre esa tabla que se
  // cuentan el tope y la ventana de duplicados.
  if (datos.destinatarioTipo === "propietario") {
    const envio = await db.query<{ estado: string; correo_enviado_id: string | null }>(
      `SELECT estado, correo_enviado_id FROM notificaciones WHERE id = $1`,
      [notificacionId]
    );
    await anotarCorreoDeNotificacion(db as PoolClient, datos.tenantId, {
      propietarioId: datos.destinatarioId,
      pacienteId: datos.pacienteId,
      tipo: datos.tipo,
      estado: envio.rows[0]?.estado === "fallida" ? "fallido" : "enviado",
      correoEnviadoId: envio.rows[0]?.correo_enviado_id ?? null,
    });
  }

  await tambienPorPush(db, datos);
}

/**
 * Y TAMBIÉN AL TELÉFONO, si el cliente lo pidió — fase 4, punto 2.
 *
 * ES UN ENVÍO ADICIONAL, no una alternativa: el aviso ya salió por su
 * canal. Un push que reemplazara al correo dejaría al cliente sin el
 * aviso el día que cambie de teléfono, y nadie se enteraría.
 *
 * PASA POR `puedeEnviar` IGUAL, pidiendo el canal `push`: así el
 * mismo consentimiento, la misma franja horaria, el mismo tope de
 * promociones y el mismo bloqueo de las clínicas de demostración
 * valen acá sin reimplementar ninguno.
 *
 * NUNCA TUMBA EL AVISO. Si el push falla, el correo ya salió: lo que
 * se pierde es la campanita, no la información.
 */
async function tambienPorPush(
  db: EjecutorSql,
  datos: {
    tenantId: string;
    tipo: TipoCorreo;
    destinatarioTipo: "propietario" | "medico";
    destinatarioId: string;
    pacienteId: string | null;
    asunto: string;
    contenido: string;
  }
): Promise<void> {
  if (datos.destinatarioTipo !== "propietario") return;
  try {
    const { puedeEnviar } = await import("./crm/consentimientos");
    const v = await puedeEnviar(db, {
      tenantId: datos.tenantId,
      propietarioId: datos.destinatarioId,
      finalidad: finalidadDe(datos.tipo),
      tipo: datos.tipo,
      canal: "push",
    });
    if (!v.puede) return;

    const { enviarPush } = await import("./appCliente/push");
    await enviarPush(db as PoolClient, datos.tenantId, datos.destinatarioId, {
      titulo: datos.asunto,
      // EL CUERPO, RECORTADO: un push no es un correo. Android lo
      // corta igual; recortarlo acá evita mandar cuatro párrafos por
      // la red para que el teléfono muestre dos líneas.
      cuerpo: datos.contenido.replace(/\s+/g, " ").slice(0, 160),
      url: "/avisos",
    });
  } catch (err) {
    console.error(`[push] el aviso ${datos.tipo} no se pudo empujar:`, (err as Error).message);
  }
}

/**
 * Salud o promociones, para el permiso del push.
 *
 * Es el MISMO mapa que ya usa el resto: `GRUPO_DEL_AVISO` dice a qué
 * interruptor responde cada tipo, y los que no están ahí son avisos
 * que la clínica le debe al cliente, o sea salud.
 */
function finalidadDe(tipo: string): "salud" | "promociones" {
  return tipo.startsWith("aviso_reto") || tipo.startsWith("promocion")
    ? "promociones"
    : "salud";
}

// Lee el toggle de un aviso para un tenant — configuracion_notificaciones
// puede no tener fila todavía (tenant nunca la tocó), de ahí el
// COALESCE con el default "activo" que ya usa notificaciones.job.ts.
// Columna restringida a una lista fija (nunca viene de un request) para
// no interpolar nombres de columna arbitrarios en el SQL.
export type ColumnaAvisoActivo =
  | "recordatorio_cita_activo"
  | "desparasitacion_activo"
  | "seguimiento_faltante_activo"
  | "vacunacion_activo"
  | "seguimiento_posterior_activo"
  | "agenda_dia_siguiente_activo"
  | "confirmacion_cita_activo"
  | "cancelacion_cita_activo"
  | "informe_disponible_activo"
  | "cumpleanos_activo"
  // Los tres recordatorios COMERCIALES del 14. Vienen apagados, y por
  // eso `avisoActivo` necesita el valor por omisión (ver abajo).
  | "recompra_activo"
  | "preventivo_por_vencer_activo"
  | "control_no_agendado_activo";

/**
 * Si el aviso está encendido para esta clínica.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ EL VALOR POR OMISIÓN ES UN PARÁMETRO (prompt 14, §4)
 * ---------------------------------------------------------------------
 *
 * Una clínica que todavía no tiene fila en `configuracion_notificaciones`
 * no configuró nada, y para un recordatorio de cita eso significa «sí»:
 * es lo que el cliente espera y es lo que Vetline Ai viene haciendo.
 *
 * Para un mensaje COMERCIAL significa lo contrario. Los tres
 * recordatorios del CRM —recompra, preventivo por vencer, control sin
 * agendar— son promociones, y una clínica sin fila empezaría a mandarlas
 * sin haberlo pedido. Las columnas nacen en `false` en la base, pero el
 * `COALESCE(..., true)` de esta función las habría encendido igual para
 * toda clínica sin fila: el defecto no estaba en la migración, estaba
 * acá.
 */
export async function avisoActivo(
  db: EjecutorSql,
  tenantId: string,
  columna: ColumnaAvisoActivo,
  porOmision = true
): Promise<boolean> {
  const result = await db.query(
    `SELECT COALESCE((SELECT ${columna} FROM configuracion_notificaciones WHERE tenant_id = $1), $2) AS activo`,
    [tenantId, porOmision]
  );
  return result.rows[0].activo;
}
