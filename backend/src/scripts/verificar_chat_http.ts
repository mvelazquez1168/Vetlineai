// EL HILO DEL CHAT, ABIERTO POR HTTP DE VERDAD — defecto 1 de la
// revisión del chat del 2026-11-30.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_chat_http.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR, HABIENDO UNO DE 46 ASERCIONES
// ---------------------------------------------------------------------
//
// `GET /mensajes` fallaba con «column reference "creado_en" is
// ambiguous» (42702, posición 67) al abrir la conversación de grupo
// «Recepción»: el hilo salía vacío aunque la lista mostrara el último
// mensaje. Y `verificar_chat_18.ts` daba 46/46.
//
// LAS DOS COSAS ERAN CIERTAS. El verificador del 18 llama a las
// funciones del dominio **en su propio proceso**: `ts-node` compila el
// archivo del disco cada vez que arranca, así que siempre prueba el
// código de HOY. El servidor, en cambio, corre lo que `ts-node-dev`
// tenga cargado, y en Windows + Docker no siempre se reinicia solo
// —está anotado en la bitácora desde el rol binario—. Resultado: el
// código estaba corregido, el servidor servía la versión vieja, y
// ninguna prueba del repositorio miraba al servidor.
//
// La posición 67 del error lo confirma. En la consulta de hoy:
//
//   SELECT m.id, m.autor_id, pe.nombre AS autor, m.contenido, to_char(m.…
//   .........................................................^ 67
//
// El carácter 67 es la `m` de `m.creado_en`. En la versión vieja ese
// mismo lugar lo ocupaba `creado_en` a secas, que es exactamente lo que
// Postgres señaló. El fuente ya estaba bien; lo que faltaba era una
// prueba que pasara por el servidor.
//
// ASÍ QUE ESTO NO PRUEBA LA FUNCIÓN: prueba el proceso que atiende. Abre
// un hilo DIRECTO y un hilo DE GRUPO con un token real, y falla si la
// respuesta no es 200 con su arreglo de mensajes.
//
// Entra al conjunto de antes del despliegue por eso mismo: es la clase
// de defecto que solo se ve del otro lado de la red.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-chathttp";
const CLAVE = "ProbeChatHttp2026!";

/** Los tres del equipo: dos que conversan y uno que no participa. */
const GENTE = ["ana", "beto", "ajeno"];
const correo = (quien: string) => `${PREFIJO}-${quien}@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  for (const quien of GENTE) {
    const id = await buscarUsuarioKeycloakPorEmail(correo(quien));
    if (id) await eliminarUsuarioKeycloak(id);
  }
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown>;
}

async function pedir(
  token: string,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = (await r.json()) as Record<string, unknown>;
  } catch {
    cuerpo = {};
  }
  return { estado: r.status, cuerpo };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_chat_http");

  // EL SERVIDOR TIENE QUE ESTAR ARRIBA, y si no está se dice en vez de
  // dar una falla que parezca del chat.
  try {
    const salud = await fetch(`${API}/health`);
    if (!salud.ok) throw new Error(`HTTP ${salud.status}`);
  } catch (err) {
    console.error(
      `No hay servidor en ${API}: ${err instanceof Error ? err.message : String(err)}\n` +
        `Esta prueba va POR LA RED a propósito. Levantá el backend y volvé a correrla.`
    );
    process.exit(1);
  }

  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "ventas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const token: Record<string, string> = {};
    const personaId: Record<string, string> = {};
    for (const quien of GENTE) {
      const inv = await crearInvitacion(
        pool,
        tenantId,
        `${PREFIJO} clínica`,
        null,
        correo(quien),
        `Prueba ${quien}`,
        ["recepcion"]
      );
      if (!inv.ok) throw new Error(`no se pudo invitar a ${quien}: ${inv.motivo}`);
      const aceptar = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: `Prueba ${quien}`, password: CLAVE }),
      });
      const cuerpo = (await aceptar.json()) as { access_token?: string; error?: string };
      if (!cuerpo.access_token) throw new Error(`sin token para ${quien}: ${cuerpo.error}`);
      token[quien] = cuerpo.access_token;
      personaId[quien] = (
        await pool.query<{ id: string }>(
          `SELECT id FROM personas WHERE tenant_id = $1 AND email = $2`,
          [tenantId, correo(quien)]
        )
      ).rows[0].id;
    }

    // =================================================================
    console.log("\n=== 1. El hilo DIRECTO, por HTTP ===");
    const directa = await pedir(token.ana, "/chat/directas", {
      metodo: "POST",
      cuerpo: { personaId: personaId.beto },
    });
    assert(directa.estado === 201, "se abre la conversación directa", directa.cuerpo);
    const idDirecta = String(directa.cuerpo.id);

    const envio = await pedir(token.ana, `/chat/conversaciones/${idDirecta}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "¿Puede ver este mensaje?" },
    });
    assert(envio.estado === 200 || envio.estado === 201, "y se manda un mensaje", envio.cuerpo);

    const hiloDirecto = await pedir(token.beto, `/chat/conversaciones/${idDirecta}/mensajes`);
    assert(
      hiloDirecto.estado === 200,
      "ABRIR EL HILO DIRECTO DEVUELVE 200: con la ambigüedad de `creado_en` esto era un 500",
      hiloDirecto.estado === 200 ? "" : hiloDirecto.cuerpo
    );
    const mensajesDirectos = (hiloDirecto.cuerpo.mensajes ?? []) as Array<{
      contenido: string;
      creadoEn: string;
    }>;
    assert(
      mensajesDirectos.length === 1 && mensajesDirectos[0].contenido === "¿Puede ver este mensaje?",
      "y trae el mensaje, no un arreglo vacío",
      mensajesDirectos.map((m) => m.contenido)
    );
    assert(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(mensajesDirectos[0]?.creadoEn ?? ""),
      "con su marca de tiempo en microsegundos, que es lo que el sondeo necesita",
      mensajesDirectos[0]?.creadoEn
    );

    // =================================================================
    console.log("\n=== 2. El hilo DE GRUPO, que es donde se vio la falla ===");
    const grupo = await pedir(token.ana, "/chat/grupos", {
      metodo: "POST",
      cuerpo: { nombre: "Recepción", participantes: [personaId.beto] },
    });
    assert(grupo.estado === 201, "se crea el grupo «Recepción»", grupo.cuerpo);
    const idGrupo = String(grupo.cuerpo.id);

    await pedir(token.ana, `/chat/conversaciones/${idGrupo}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "Recordatorio para el grupo" },
    });

    const hiloGrupo = await pedir(token.beto, `/chat/conversaciones/${idGrupo}/mensajes`);
    assert(
      hiloGrupo.estado === 200,
      "ABRIR EL HILO DE GRUPO DEVUELVE 200: es el caso exacto del reporte («Recepción», hilo vacío)",
      hiloGrupo.estado === 200 ? "" : hiloGrupo.cuerpo
    );
    assert(
      ((hiloGrupo.cuerpo.mensajes ?? []) as unknown[]).length === 1,
      "y el hilo trae su mensaje",
      hiloGrupo.cuerpo.mensajes
    );

    // EL SONDEO, que usa la misma consulta con el parámetro puesto: es
    // la rama que el `desde` activa, y vale probarla por separado porque
    // una ambigüedad puede estar solo en esa condición.
    const sondeo = await pedir(
      token.beto,
      `/chat/conversaciones/${idGrupo}/mensajes?desde=${encodeURIComponent(
        new Date(Date.now() - 60000).toISOString()
      )}`
    );
    assert(
      sondeo.estado === 200,
      "y el sondeo con `desde` también responde 200",
      sondeo.estado === 200 ? "" : sondeo.cuerpo
    );

    // =================================================================
    console.log("\n=== 3. Las otras lecturas del módulo, por si otra quedó ambigua ===");
    for (const [que, ruta] of [
      ["la lista de conversaciones", "/chat/conversaciones"],
      ["el contador de no leídos", "/chat/no-leidos"],
      ["la gente con quien se puede hablar", "/chat/personas"],
      ["los mensajes rápidos", "/chat/rapidos"],
      ["el detalle de la conversación", `/chat/conversaciones/${idGrupo}`],
    ] as Array<[string, string]>) {
      const r = await pedir(token.ana, ruta);
      assert(r.estado === 200, `${que} responde 200`, r.estado === 200 ? "" : r.cuerpo);
    }

    // =================================================================
    console.log("\n=== 4. Un mensaje LIGADO A UN REGISTRO no rompe el hilo ===");
    //
    // El contexto se resuelve MENSAJE POR MENSAJE dentro de `mensajesDe`,
    // así que una consulta mal escrita en uno solo de los cuatro tipos
    // tira el hilo COMPLETO. Fue el caso de la cita: `resolverContexto`
    // leía `citas.fecha_hora`, que no existe —la tabla tiene `fecha` y
    // `hora_inicio` por separado—. Mismo síntoma que el reporte: la lista
    // mostraba el último mensaje y el hilo salía vacío.
    const propietarioId = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueña de Cleo','88887777') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const pacienteId = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza,
                                numero_expediente)
         VALUES ($1,$2,'Cleo','Canino','Golden Retriever',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, propietarioId]
      )
    ).rows[0].id;
    const citaId = (
      await pool.query<{ id: string }>(
        `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                            duracion_minutos, estado, motivo_consulta)
         VALUES ($1,$2,$3,CURRENT_DATE,'10:00','10:30',30,'programada','Control')
         RETURNING id`,
        [tenantId, pacienteId, personaId.ana]
      )
    ).rows[0].id;
    const atencionId = (
      await pool.query<{ id: string }>(
        // `cita_id` ES NOT NULL: toda atencion nace de una cita (el
        // check-in del anexo 07-03). Por eso se crea la cita primero.
        `INSERT INTO atenciones (tenant_id, paciente_id, medico_id, cita_id, estado,
                                 motivo_consulta)
         VALUES ($1,$2,$3,$4,'borrador','Control') RETURNING id`,
        [tenantId, pacienteId, personaId.ana, citaId]
      )
    ).rows[0].id;

    for (const [tipo, idCtx] of [
      ["paciente", pacienteId],
      ["cita", citaId],
      ["atencion", atencionId],
    ] as Array<[string, string]>) {
      const r = await pedir(token.ana, `/chat/conversaciones/${idGrupo}/mensajes`, {
        metodo: "POST",
        cuerpo: { contenido: `Sobre esto (${tipo})`, contextoTipo: tipo, contextoId: idCtx },
      });
      assert(
        r.estado === 200 || r.estado === 201,
        `se manda un mensaje ligado a un ${tipo}`,
        r.estado === 200 || r.estado === 201 ? "" : r.cuerpo
      );
    }

    const conContexto = await pedir(token.beto, `/chat/conversaciones/${idGrupo}/mensajes`);
    assert(
      conContexto.estado === 200,
      "y EL HILO SIGUE ABRIENDO: con `citas.fecha_hora` esto era un 500 por un solo mensaje",
      conContexto.estado === 200 ? "" : conContexto.cuerpo
    );
    const conEtiqueta = ((conContexto.cuerpo.mensajes ?? []) as Array<{
      contexto: { tipo: string; etiqueta: string | null; enlace: string | null } | null;
    }>).filter((m) => m.contexto?.etiqueta);
    assert(
      conEtiqueta.length === 3,
      "los tres mensajes traen su ficha del contexto resuelta",
      conEtiqueta.map((m) => `${m.contexto?.tipo}: ${m.contexto?.etiqueta}`)
    );

    // =================================================================
    console.log("\n=== 5. «Sobre esto»: la ficha y a quién mandarlo ===");
    const ctx = await pedir(
      token.beto,
      `/chat/contexto?tipo=paciente&id=${encodeURIComponent(pacienteId)}`
    );
    assert(ctx.estado === 200, "el contexto del paciente responde 200", ctx.cuerpo);
    const etiqueta = String(ctx.cuerpo.etiqueta ?? "");
    assert(
      etiqueta.includes("Cleo") &&
        etiqueta.includes("Golden Retriever") &&
        etiqueta.includes("N.º"),
      "LA FICHA IDENTIFICA AL PACIENTE: nombre, raza y número de expediente, no solo «Cleo»",
      etiqueta
    );
    assert(
      ctx.cuerpo.enlace === `/pacientes/${pacienteId}`,
      "y trae el enlace a la ficha",
      ctx.cuerpo.enlace
    );
    const sugeridos = (ctx.cuerpo.sugeridos ?? []) as Array<{
      personaId: string;
      nombre: string;
      motivo: string;
    }>;
    assert(
      sugeridos.some((x) => x.personaId === personaId.ana && x.motivo.includes("atendió")),
      "SE SUGIERE AL MÉDICO TRATANTE, con su motivo escrito: la atención de Cleo la abrió Ana",
      sugeridos
    );
    assert(
      sugeridos.every((x) => x.personaId !== personaId.beto),
      "y nunca se sugiere a uno mismo",
      sugeridos.map((x) => x.nombre)
    );

    const ctxCita = await pedir(
      token.beto,
      `/chat/contexto?tipo=cita&id=${encodeURIComponent(citaId)}`
    );
    assert(
      ctxCita.estado === 200 && String(ctxCita.cuerpo.etiqueta ?? "").includes("Cleo"),
      "el contexto de una cita también resuelve, con su fecha y su paciente",
      ctxCita.cuerpo.etiqueta
    );

    const ctxMalo = await pedir(token.beto, "/chat/contexto?tipo=loquesea&id=x");
    assert(ctxMalo.estado === 400, "un tipo de contexto inventado da 400, no un 500", ctxMalo.estado);

    // =================================================================
    console.log("\n=== 6. Los no leídos: suben al recibir y bajan al abrir ===");
    const contar = async (quien: string) =>
      (await pedir(token[quien], "/chat/no-leidos")).cuerpo as {
        total: number;
        conversaciones: number;
        menciones: number;
        avisos: number;
        avisoEsperandoMinutos: number | null;
      };

    const antes = await contar("ajeno");
    const directaAjeno = await pedir(token.ana, "/chat/directas", {
      metodo: "POST",
      cuerpo: { personaId: personaId.ajeno },
    });
    const idAjeno = String(directaAjeno.cuerpo.id);
    for (const texto of ["Uno", "Dos"]) {
      await pedir(token.ana, `/chat/conversaciones/${idAjeno}/mensajes`, {
        metodo: "POST",
        cuerpo: { contenido: texto },
      });
    }
    const despues = await contar("ajeno");
    assert(
      despues.total === antes.total + 2,
      "EL CONTADOR SUBE AL RECIBIR: dos mensajes, dos no leídos",
      { antes: antes.total, despues: despues.total }
    );
    assert(
      despues.conversaciones === antes.conversaciones + 1,
      "y la conversación se cuenta una vez, no dos",
      { antes: antes.conversaciones, despues: despues.conversaciones }
    );

    // EL TOTAL DE LA BARRA ES LA SUMA DE LA LISTA. Son dos consultas
    // distintas —una agrega, la otra trae fila por fila— y si se
    // separaran, el ícono diría 5 y las conversaciones sumarían 4.
    const lista = (await pedir(token.ajeno, "/chat/conversaciones")).cuerpo as {
      conversaciones: Array<{ id: string; noLeidos: number; silenciada: boolean }>;
    };
    const suma = lista.conversaciones
      .filter((c) => !c.silenciada)
      .reduce((t, c) => t + c.noLeidos, 0);
    assert(
      suma === despues.total,
      "EL TOTAL DE LA BARRA ES LA SUMA DE LA LISTA: dos consultas distintas que tienen que coincidir",
      { barra: despues.total, suma }
    );

    await pedir(token.ajeno, `/chat/conversaciones/${idAjeno}/leer`, { metodo: "PATCH" });
    const alLeer = await contar("ajeno");
    assert(
      alLeer.total === antes.total,
      "ABRIR LA CONVERSACIÓN ES LEERLA: el contador vuelve a donde estaba",
      { antes: antes.total, alLeer: alLeer.total }
    );

    // =================================================================
    console.log("\n=== 7. Un adjunto: lo abre quien participa, y nadie más ===");
    const archivo = await (async () => {
      // EL CAMPO VA ANTES DEL ARCHIVO: `multer` arma `req.body` leyendo
      // el `multipart` en orden, y con el archivo primero la ruta no
      // sabía todavía a qué conversación pertenece.
      const forma = new FormData();
      forma.append("chatConversacionId", idDirecta);
      forma.append(
        "archivo",
        new Blob(["%PDF-1.4 prueba"], { type: "application/pdf" }),
        "indicaciones.pdf"
      );
      const r = await fetch(`${API}/archivos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token.ana}` },
        body: forma,
      });
      return { estado: r.status, cuerpo: (await r.json()) as Record<string, unknown> };
    })();
    assert(archivo.estado === 200 || archivo.estado === 201, "se sube el adjunto", archivo.cuerpo);
    const archivoId = String(
      (archivo.cuerpo.archivo as Record<string, unknown> | undefined)?.id ?? archivo.cuerpo.id
    );
    assert(
      Number(
        (archivo.cuerpo.archivo as Record<string, unknown> | undefined)?.tamano_bytes ??
          archivo.cuerpo.tamano_bytes ??
          0
      ) > 0,
      "Y QUEDA SU TAMAÑO (migración 210): es lo que deja decir «PDF · 2,4 MB» antes de abrirlo",
      (archivo.cuerpo.archivo as Record<string, unknown> | undefined)?.tamano_bytes ??
        archivo.cuerpo.tamano_bytes
    );

    await pedir(token.ana, `/chat/conversaciones/${idDirecta}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "Le dejo las indicaciones", archivoId },
    });
    const conAdjunto = await pedir(token.beto, `/chat/conversaciones/${idDirecta}/mensajes`);
    const mensajeConAdjunto = ((conAdjunto.cuerpo.mensajes ?? []) as Array<{
      adjunto: { id: string; nombre: string; tipo: string | null; tamano: number | null } | null;
    }>).find((m) => m.adjunto);
    assert(
      mensajeConAdjunto?.adjunto?.tamano !== null &&
        mensajeConAdjunto?.adjunto?.tipo === "pdf",
      "el mensaje llega con el tipo y el tamaño del adjunto, que es lo que la pantalla necesita para dibujarlo",
      mensajeConAdjunto?.adjunto
    );

    const bajaElParticipante = await fetch(`${API}/archivos/${archivoId}`, {
      headers: { Authorization: `Bearer ${token.beto}` },
    });
    assert(
      bajaElParticipante.status === 200,
      "UN PARTICIPANTE LO ABRE: la ruta pide el token y comprueba la conversación",
      bajaElParticipante.status
    );

    const bajaElAjeno = await fetch(`${API}/archivos/${archivoId}`, {
      headers: { Authorization: `Bearer ${token.ajeno}` },
    });
    assert(
      bajaElAjeno.status === 403 || bajaElAjeno.status === 404,
      "Y QUIEN NO ESTÁ EN LA CONVERSACIÓN NO: nunca un enlace público",
      bajaElAjeno.status
    );

    const sinSesion = await fetch(`${API}/archivos/${archivoId}`);
    assert(
      sinSesion.status === 401,
      "ni sin sesión: el adjunto no es una dirección que se pueda mandar por WhatsApp",
      sinSesion.status
    );

    // =================================================================
    console.log("\n=== 8. Quien no participa no entra ===");
    const ajeno = await pedir(token.ajeno, `/chat/conversaciones/${idGrupo}/mensajes`);
    assert(
      ajeno.estado === 403 || ajeno.estado === 404,
      "alguien de la clínica que no está en la conversación NO lee el hilo",
      ajeno.estado
    );

    // =================================================================
    console.log("\n=== 9. El aviso sonoro: la preferencia y el detalle ===");

    // LA PREFERENCIA ES DE LA PERSONA Y VIVE EN LA BASE. Se prueba el
    // viaje completo —guardar y volver a leer en `/auth/me`— porque es
    // justo lo que falla cuando una preferencia se guarda en el
    // `localStorage`: funciona en la computadora donde se eligió.
    const comoNace = (await pedir(token.ana, "/auth/me")).cuerpo as {
      persona?: { chat_aviso_sonoro?: string };
    };
    assert(
      comoNace.persona?.chat_aviso_sonoro === "menciones",
      "NACE EN «solo cuando me nombran»: el bip de cada mensaje se vuelve ruido",
      comoNace.persona?.chat_aviso_sonoro
    );

    const guardado = await pedir(token.ana, "/auth/mi-aviso-sonoro", {
      metodo: "PUT",
      cuerpo: { aviso: "todos" },
    });
    assert(guardado.estado === 200, "la preferencia se guarda", guardado.estado);
    const releido = (await pedir(token.ana, "/auth/me")).cuerpo as {
      persona?: { chat_aviso_sonoro?: string };
    };
    assert(
      releido.persona?.chat_aviso_sonoro === "todos",
      "y vuelve en la sesión: la misma persona la encuentra desde otra computadora",
      releido.persona?.chat_aviso_sonoro
    );

    const inventado = await pedir(token.ana, "/auth/mi-aviso-sonoro", {
      metodo: "PUT",
      cuerpo: { aviso: "a-veces" },
    });
    assert(
      inventado.estado === 400,
      "un valor inventado da 400 y no entra a la base",
      inventado.estado
    );

    // EL DETALLE POR CONVERSACIÓN. Sin esto el aviso no puede decidir:
    // «subió de 2 a 3» no dice en cuál subió, y la conversación abierta
    // en la pantalla no tiene que sonar.
    await pedir(token.ana, `/chat/conversaciones/${idGrupo}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "Un mensaje para el detalle." },
    });
    const conDetalle = (await pedir(token.beto, "/chat/no-leidos")).cuerpo as {
      total: number;
      detalle?: Array<{
        conversacionId: string;
        noLeidos: number;
        mencion: boolean;
        aviso: boolean;
        silenciada: boolean;
      }>;
    };
    assert(
      Array.isArray(conDetalle.detalle) && conDetalle.detalle.length > 0,
      "«no leídos» trae el detalle conversación por conversación",
      conDetalle.detalle?.length
    );
    const delGrupo = conDetalle.detalle?.find((d) => d.conversacionId === idGrupo);
    assert(
      delGrupo !== undefined && delGrupo.noLeidos > 0,
      "y la conversación del mensaje nuevo está ahí con su conteo",
      delGrupo
    );

    // SILENCIADA: no suma al total y el detalle lo dice.
    //
    // Se compara el total ANTES y DESPUES, no contra cero: beto tiene
    // mensajes sin leer de las secciones anteriores en otras
    // conversaciones, y exigir cero seria exigir que esta prueba corra
    // sola. Lo que importa es que el mensaje nuevo NO lo mueva.
    await pedir(token.beto, `/chat/conversaciones/${idGrupo}/leer`, { metodo: "PATCH" });
    await pedir(token.beto, `/chat/conversaciones/${idGrupo}/silenciar`, {
      metodo: "PATCH",
      cuerpo: { silenciada: true },
    });
    const totalAntesDelSilencio = (
      (await pedir(token.beto, "/chat/no-leidos")).cuerpo as { total: number }
    ).total;
    await pedir(token.ana, `/chat/conversaciones/${idGrupo}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "Otro mensaje, con la conversación silenciada." },
    });
    const silenciado = (await pedir(token.beto, "/chat/no-leidos")).cuerpo as {
      total: number;
      detalle?: Array<{ conversacionId: string; silenciada: boolean; noLeidos: number }>;
    };
    const silDetalle = silenciado.detalle?.find((d) => d.conversacionId === idGrupo);
    assert(
      silDetalle?.silenciada === true,
      "EL DETALLE DICE QUE ESTÁ SILENCIADA: es lo que el aviso necesita para callarse",
      silDetalle
    );
    assert(
      silenciado.total === totalAntesDelSilencio,
      "y un mensaje en una silenciada NO mueve el total",
      { antes: totalAntesDelSilencio, despues: silenciado.total }
    );

    // LA MENCIÓN ATRAVIESA EL SILENCIO, que es la regla que ya tenía el
    // contador y que el aviso respeta: lo urgente llega igual.
    await pedir(token.ana, `/chat/conversaciones/${idGrupo}/mensajes`, {
      metodo: "POST",
      cuerpo: { contenido: "@beto esto sí importa.", menciones: [personaId.beto] },
    });
    const conMencion = (await pedir(token.beto, "/chat/no-leidos")).cuerpo as {
      total: number;
      menciones: number;
      detalle?: Array<{ conversacionId: string; mencion: boolean; silenciada: boolean }>;
    };
    const menDetalle = conMencion.detalle?.find((d) => d.conversacionId === idGrupo);
    assert(
      menDetalle?.mencion === true && menDetalle?.silenciada === true,
      "una mención en una silenciada queda marcada como mención: por eso suena",
      menDetalle
    );
    assert(
      conMencion.total > totalAntesDelSilencio,
      "y vuelve a sumar al total, aunque la conversación esté silenciada",
      { antes: totalAntesDelSilencio, conMencion: conMencion.total }
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
