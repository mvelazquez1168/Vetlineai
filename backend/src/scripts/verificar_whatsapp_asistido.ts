// EL CANAL DE WHATSAPP ASISTIDO — prompt 20 (punto 12 de la cola).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_whatsapp_asistido.ts
//
// SIN --transpile-only.
//
// ESTE VERIFICADOR NO ENTRA TODAVÍA EN `antes-del-despliegue`, y es a
// propósito: la rama `vetline-clinic/20-whatsapp-asistido` no se une ni
// se despliega hasta después del arranque del 16 de diciembre. Se corre
// a mano, y al unir la rama se agrega a la cadena.
//
// LO QUE TIENE QUE SOSTENER —son las pruebas que pide el prompt—:
//
//   · un aviso con canal asistido CREA UN ENVÍO Y NO MANDA NADA;
//   · el enlace `wa.me` se arma con el teléfono normalizado y el texto
//     codificado (acentos, saltos de línea, signos);
//   · `puedeEnviar()` se verifica al crear Y AL ABRIR: un consentimiento
//     retirado en el medio bloquea el envío;
//   · dos personas no pueden abrir el mismo envío;
//   · «No se envió» lo devuelve a pendiente;
//   · el vencimiento por tipo y el tope diario;
//   · un número equivocado va a Calidad de datos;
//   · los avisos que salen por correo siguen saliendo por correo;
//   · aislamiento entre clínicas.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  abrirEnvio,
  bandejaDelDia,
  configuracionDeTipo,
  crearEnvioAsistido,
  devolverAPendiente,
  editarTexto,
  enlaceWhatsApp,
  guardarConfiguracionDeTipo,
  marcarEnviado,
  metricasDeEnvios,
  omitirEnvio,
  registrarResultado,
  resolverTextoDePlantilla,
  telefonoE164,
  textoDeWhatsApp,
  vencerLosQueYaNoSirven,
  EnvioNoCreado,
  EnvioNoDisponible,
} from "../crm/whatsappAsistido";
import { registrarConsentimiento } from "../crm/consentimientos";
import { emitirNotificacion } from "../notificaciones";
import { listarEnvios } from "../envios/registro";

const PREFIJO = "probe-wa";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  const t = `${PREFIJO}%`;
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [t]
  );
  const s = await pool.query<{ id: string }>(
    `SELECT suscripcion_id AS id FROM tenants WHERE nombre LIKE $1 AND suscripcion_id IS NOT NULL`,
    [t]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [t]);
  if (s.rows.length > 0) {
    await pool.query(`DELETE FROM suscripciones WHERE id = ANY($1::uuid[])`, [
      s.rows.map((x) => x.id),
    ]);
  }
}

/** Una clínica de prueba con su cliente y su mascota. */
async function clinicaDePrueba(sufijo: string) {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["crm", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  // SIN FECHA DE CORTE NI PILOTO: el freno del arranque apaga TODOS los
  // envíos, y con él puesto esta prueba no probaría el canal.
  // Y CON EL CANAL ENCENDIDO, A PROPÓSITO. Desde la migración 248 el
  // canal nace apagado en toda clínica (punto 22: la unión no cambia el
  // canal de ningún aviso). Esta clínica de prueba existe para probar
  // el canal, así que lo enciende; el apagado se prueba aparte, en la
  // sección 14, apagándolo y mirando qué deja de pasar.
  await pool.query(
    `INSERT INTO configuracion_notificaciones (tenant_id, whatsapp_numero, whatsapp_asistido_activo)
     VALUES ($1,'2222-3333',true)
     ON CONFLICT (tenant_id) DO UPDATE
       SET whatsapp_numero = '2222-3333', whatsapp_asistido_activo = true`,
    [tenantId]
  );

  const ids = await conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Recepción de prueba',$2,false,NULL,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-recepcion@probe.test`]
      )
    ).rows[0].id;
    const otra = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Otra recepción',$2,false,NULL,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-otra@probe.test`]
      )
    ).rows[0].id;
    // UNA ADMINISTRADORA, que no estaba y hace falta: los avisos
    // internos de la campana van a quien administra la clínica, y sin
    // nadie con `es_admin_clinica` no hay a quién avisarle. Una clínica
    // sin administrador tampoco existe en la realidad.
    const admin = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica,
                               colegiatura, password_hash)
         VALUES ($1,'Administradora de prueba',$2,false,true,NULL,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-admin@probe.test`]
      )
    ).rows[0].id;
    const dueno = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Wenceslao Zubizarreta','8812-3456',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-cliente@probe.test`]
      )
    ).rows[0].id;
    const paciente = (
      await db.query<{ id: string }>(
        // `numero_expediente` es un ENTERO en esta base, no un texto:
        // el número del expediente se cuenta, no se escribe.
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nube','felino',$3) RETURNING id`,
        [tenantId, dueno, sufijo === "uno" ? 9901 : 9902]
      )
    ).rows[0].id;
    // EL CONSENTIMIENTO DE WHATSAPP, que es lo que `puedeEnviar` mira.
    await registrarConsentimiento(db, tenantId, {
      propietarioId: dueno,
      canal: "whatsapp",
      finalidad: "salud",
      otorgado: true,
      fuente: "recepcion",
    });
    return { persona, otra, admin, dueno, paciente };
  });

  return { tenantId, ...ids };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_whatsapp_asistido");
  await limpiar();

  try {
    // ===============================================================
    console.log("\n1. LOS TELÉFONOS, como vienen de verdad");
    // ===============================================================
    const casos: Array<[string | null, string | null, string]> = [
      ["8812-3456", "50688123456", "un número local con guion"],
      ["(506) 8812 3456", "50688123456", "con el código entre paréntesis"],
      ["+506 8812-3456", "50688123456", "con el «+» y el código"],
      ["88123456", "50688123456", "ocho dígitos pelados"],
      ["8812 3456 / 2222 1111", "50688123456", "DOS números en un campo: el primero"],
      ["2222", null, "cuatro dígitos NO son un teléfono"],
      [null, null, "sin teléfono"],
      ["", null, "vacío"],
    ];
    for (const [crudo, esperado, que] of casos) {
      const r = telefonoE164(crudo, "CR");
      assert(r === esperado, `${que} → ${esperado ?? "null"}`, r);
    }
    assert(
      telefonoE164("55 1234 5678", "MX") === "525512345678",
      "y el código sale del país de la clínica, no de una constante",
      telefonoE164("55 1234 5678", "MX")
    );

    // ===============================================================
    console.log("\n2. EL ENLACE, con el texto codificado");
    // ===============================================================
    const texto = "Hola María, ¿cómo sigue Nube?\nLa cita es el 12/12 a las 10:30 — Clínica & Co.";
    const enlace = enlaceWhatsApp("50688123456", texto);
    assert(enlace.startsWith("https://wa.me/50688123456?text="), "el enlace es el de wa.me");
    assert(
      !enlace.includes("&") || enlace.indexOf("&") > enlace.indexOf("?text="),
      "el «&» del texto NO corta el parámetro: va codificado",
      enlace.slice(0, 90)
    );
    assert(
      decodeURIComponent(enlace.split("?text=")[1]) === texto,
      "y el texto vuelve exactamente igual: acentos, saltos de línea y signos"
    );

    // ===============================================================
    console.log("\n3. LAS PLANTILLAS");
    // ===============================================================
    const llena = resolverTextoDePlantilla("Hola {{cliente}}, {{mascota}} el {{fecha}}", {
      cliente: "María",
      mascota: "Nube",
      fecha: "12 de diciembre",
    });
    assert(
      llena.ok && llena.texto === "Hola María, Nube el 12 de diciembre",
      "la plantilla se rellena con los datos"
    );

    // EL CAMBIO DEL 15/12. Esto antes devolvía el texto con el hueco a la
    // vista —«falta {{servicio}}»— con el argumento de que recepción lo
    // arregla antes de mandarlo. Vale para la bandeja asistida, donde hay
    // alguien mirando, y NO vale para un envío automático, que es el otro
    // llamador de la misma función: ahí sale roto y nadie se entera.
    // Decisión de Miguel: no se manda, y queda el motivo.
    const falta = resolverTextoDePlantilla("Hola {{cliente}}, falta {{servicio}}", {
      cliente: "María",
    });
    assert(!falta.ok, "una plantilla con una variable sin dato NO devuelve texto");
    assert(
      !falta.ok && falta.faltan.includes("servicio"),
      "y dice cuál faltó, que es lo que se guarda y lo que ve la clínica",
      falta
    );
    assert(
      !falta.ok && falta.motivo.includes("servicio"),
      "el motivo nombra la variable: «No enviado: falta la variable X»",
      !falta.ok ? falta.motivo : ""
    );
    // UNA VARIABLE QUE NO EXISTE es otra cosa: no es un dato que faltó,
    // es una plantilla mal escrita, y se arregla editándola.
    const inventada = resolverTextoDePlantilla("Hola {{cliente}}, {{inventada}}", {
      cliente: "María",
    });
    assert(
      !inventada.ok && inventada.desconocidas.includes("inventada"),
      "y una variable que no existe se distingue de un dato que faltó",
      inventada
    );

    const a = await clinicaDePrueba("uno");

    await conAlcanceTenant(
      a.tenantId,
      async (db) => {
        const armado = await textoDeWhatsApp(db, a.tenantId, {
          plantilla: null,
          tipo: "recordatorio_cita",
          propietarioId: a.dueno,
          pacienteId: a.paciente,
          asunto: "Recordatorio",
          contenido: "…",
          fecha: "12 de diciembre",
          hora: "10:30",
        });
        assert(
          // EL NOMBRE DE PILA SÍ, EL APELLIDO NO: «Hola Wenceslao» es
          // como se escribe en WhatsApp; «Hola Wenceslao Zubizarreta»
          // no lo escribe nadie.
          armado.ok &&
            armado.texto.includes("Wenceslao") &&
            !armado.texto.includes("Zubizarreta") &&
            armado.texto.includes("Nube"),
          "el mensaje usa el NOMBRE DE PILA del cliente y el de la mascota",
          armado
        );
        assert(
          armado.ok && armado.texto.includes(`${PREFIJO}-uno`),
          "y firma con el nombre de la clínica",
          armado
        );

        // ===========================================================
        console.log("\n4. UN AVISO CON CANAL ASISTIDO NO MANDA NADA");
        // ===========================================================
        await guardarConfiguracionDeTipo(db, a.tenantId, {
          tipo: "vacunacion_proxima",
          canal: "whatsapp_asistido",
          prioridad: 30,
          venceEnHoras: 72,
        });
        // El cliente prefiere WhatsApp: es lo que hace que el aviso
        // resuelva a ese canal.
        //
        // Y CON LA FRANJA ABIERTA TODO EL DÍA, que no es un adorno del
        // fixture: `puedeEnviar` reprograma lo que cae fuera de la
        // franja de la clínica —08:00 a 20:00 por omisión— y devuelve
        // «fuera_de_horario». Sin esto, este verificador PASA DE DÍA Y
        // FALLA DE NOCHE: el aviso queda «encolada» y nunca llega al
        // canal asistido. Se descubrió corriéndolo a las 2 de la
        // mañana, al unir la rama.
        await db.query(
          `INSERT INTO crm_preferencias_contacto
             (tenant_id, propietario_id, canal_preferido, hora_desde, hora_hasta)
           VALUES ($1,$2,'whatsapp','00:00','23:59')
           ON CONFLICT (propietario_id) DO UPDATE
             SET canal_preferido = 'whatsapp', hora_desde = '00:00', hora_hasta = '23:59'`,
          [a.tenantId, a.dueno]
        );

        const antesCorreos = await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM correos_enviados WHERE tenant_id = $1`,
          [a.tenantId]
        );
        const notificacionId = await emitirNotificacion(db, {
          tenantId: a.tenantId,
          tipo: "vacunacion_proxima",
          destinatarioTipo: "propietario",
          destinatarioId: a.dueno,
          pacienteId: a.paciente,
          asunto: "A Nube le toca la vacuna",
          contenido: "Triple felina, el 12 de diciembre.",
          // LA FORMA REAL DE `DatosPlantilla["vacunacion_proxima"]`, que es
          // `{ nombrePaciente, vacuna, fechaProxima }`. Antes acá decía
          // `fecha` y `mascota`, nombres que ningún emisor usa: el `as
          // never` del final los dejaba pasar y la prueba corría con datos
          // que la realidad no produce.
          datosCorreo: {
            nombrePaciente: "Nube",
            vacuna: "triple felina",
            fechaProxima: "12 de diciembre",
          },
        } as never);
        const notificacion = await db.query<{ estado: string; canal: string }>(
          `SELECT estado, canal FROM notificaciones WHERE id = $1`,
          [notificacionId]
        );
        assert(
          notificacion.rows[0].estado === "asistida" &&
            notificacion.rows[0].canal === "whatsapp_asistido",
          "el aviso queda «asistida» y con su canal, no «enviada»",
          notificacion.rows[0]
        );
        const despuesCorreos = await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM correos_enviados WHERE tenant_id = $1`,
          [a.tenantId]
        );
        assert(
          antesCorreos.rows[0].n === despuesCorreos.rows[0].n,
          "y NO se mandó ningún correo: el canal asistido no envía nada"
        );

        const bandeja = await bandejaDelDia(db, a.tenantId);
        assert(
          bandeja.filas.length === 1 && bandeja.filas[0].estado === "pendiente",
          "quedó UN envío pendiente en la bandeja",
          bandeja.filas.map((f) => f.estado)
        );
        assert(
          bandeja.filas[0].telefonoE164 === "50688123456",
          "con el teléfono normalizado",
          bandeja.filas[0].telefonoE164
        );
        // LA REGRESIÓN DEL 15/12, con el caso tal cual lo encontró este
        // verificador: `emitirNotificacion` no le pasaba a la plantilla
        // ni la fecha ni el servicio, y con la regla nueva —una plantilla
        // sin resolver no se envía— TODO aviso de vacuna quedaba
        // `frenada`. El canal entero se apagaba en silencio.
        assert(
          bandeja.filas[0].texto.includes("triple felina") &&
            bandeja.filas[0].texto.includes("12 de diciembre"),
          "y el texto trae la vacuna y la fecha que venían en los datos del aviso",
          bandeja.filas[0].texto
        );
        assert(
          !bandeja.filas[0].texto.includes("{{"),
          "sin ninguna variable sin resolver",
          bandeja.filas[0].texto
        );
        assert(
          bandeja.porTipo.length === 1 && bandeja.porTipo[0].cuantos === 1,
          "y el contador por tipo que la pantalla muestra"
        );

        const envioId = bandeja.filas[0].id;

        // ===========================================================
        console.log("\n5. DOS PERSONAS NO DESPACHAN EL MISMO MENSAJE");
        // ===========================================================
        const abierto = await abrirEnvio(db, a.tenantId, {
          envioId,
          personaId: a.persona,
        });
        assert(
          abierto.enlace.includes("wa.me/50688123456"),
          "abrirlo devuelve el enlace de WhatsApp",
          abierto.enlace.slice(0, 40)
        );
        try {
          await abrirEnvio(db, a.tenantId, { envioId, personaId: a.otra });
          assert(false, "otra persona NO tendría que poder abrirlo");
        } catch (e) {
          assert(
            e instanceof EnvioNoDisponible &&
              e.motivo === "tomado" &&
              e.message.includes("Recepción de prueba"),
            "otra persona no puede abrirlo, y se le dice quién lo tiene",
            e instanceof Error ? e.message : e
          );
        }
        // EL MISMO SÍ: cerró la pestaña y vuelve.
        const otraVez = await abrirEnvio(db, a.tenantId, { envioId, personaId: a.persona });
        assert(!!otraVez.enlace, "pero quien lo abrió puede volver a abrirlo");

        // ===========================================================
        console.log("\n6. EDITAR, MARCAR, CORREGIR Y EL RESULTADO");
        // ===========================================================
        await editarTexto(db, a.tenantId, { envioId, texto: "Texto corregido a mano." });
        const conEditado = await bandejaDelDia(db, a.tenantId);
        assert(
          conEditado.filas[0].texto === "Texto corregido a mano." && conEditado.filas[0].editado,
          "el texto editado queda, y la pantalla puede decir que se editó"
        );

        await marcarEnviado(db, a.tenantId, { envioId, personaId: a.persona });
        const trasEnviar = await db.query<{ estado: string; n_estado: string }>(
          `SELECT e.estado, n.estado AS n_estado
             FROM wa_envios e JOIN notificaciones n ON n.id = e.notificacion_id
            WHERE e.id = $1`,
          [envioId]
        );
        assert(
          trasEnviar.rows[0].estado === "enviado" && trasEnviar.rows[0].n_estado === "enviada",
          "marcarlo enviado también cierra el aviso: una sola verdad sobre el mismo aviso",
          trasEnviar.rows[0]
        );
        const evento = await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM crm_interacciones
            WHERE tenant_id = $1 AND tipo = 'mensaje_enviado'`,
          [a.tenantId]
        );
        assert(evento.rows[0].n === "1", "y queda en la línea de tiempo del cliente");

        await devolverAPendiente(db, a.tenantId, envioId);
        const devuelto = await db.query<{ estado: string; enviado_en: string | null }>(
          `SELECT estado, enviado_en::text FROM wa_envios WHERE id = $1`,
          [envioId]
        );
        assert(
          devuelto.rows[0].estado === "pendiente" && devuelto.rows[0].enviado_en === null,
          "«No se envió» lo devuelve a pendiente y borra la hora de envío",
          devuelto.rows[0]
        );

        await marcarEnviado(db, a.tenantId, { envioId, personaId: a.persona });
        await registrarResultado(db, a.tenantId, {
          envioId,
          resultado: "agendo",
          personaId: a.persona,
        });
        const conResultado = await db.query<{ resultado: string }>(
          `SELECT resultado FROM wa_envios WHERE id = $1`,
          [envioId]
        );
        assert(
          conResultado.rows[0].resultado === "agendo",
          "el resultado de la conversación queda registrado",
          conResultado.rows[0]
        );

        // ===========================================================
        console.log("\n7. EL CONSENTIMIENTO SE VUELVE A PREGUNTAR AL ABRIR");
        // ===========================================================
        const segundo = await crearEnvioAsistido(db, a.tenantId, {
          propietarioId: a.dueno,
          pacienteId: a.paciente,
          tipo: "vacunacion_proxima",
          texto: "Un mensaje cualquiera",
        });
        // EL CLIENTE RETIRA EL CONSENTIMIENTO entre que se creó y que
        // recepción lo despacha. Es el caso que el prompt pide probar.
        await registrarConsentimiento(db, a.tenantId, {
          propietarioId: a.dueno,
          canal: "whatsapp",
          finalidad: "salud",
          otorgado: false,
          fuente: "recepcion",
        });
        try {
          await abrirEnvio(db, a.tenantId, { envioId: segundo.id, personaId: a.persona });
          assert(false, "con el consentimiento retirado NO tendría que abrirse");
        } catch (e) {
          assert(
            e instanceof EnvioNoDisponible && e.motivo === "bloqueado",
            "un consentimiento retirado en el medio bloquea el envío al abrirlo",
            e instanceof Error ? e.message : e
          );
        }
        const bloqueado = await db.query<{ estado: string; nota: string | null }>(
          `SELECT estado, nota_omision AS nota FROM wa_envios WHERE id = $1`,
          [segundo.id]
        );
        assert(
          bloqueado.rows[0].estado === "omitido" && !!bloqueado.rows[0].nota,
          "y el envío queda omitido con el motivo escrito",
          bloqueado.rows[0]
        );
        // Se devuelve el consentimiento para lo que sigue.
        await registrarConsentimiento(db, a.tenantId, {
          propietarioId: a.dueno,
          canal: "whatsapp",
          finalidad: "salud",
          otorgado: true,
          fuente: "recepcion",
        });

        // ===========================================================
        console.log("\n8. EL TOPE DIARIO Y EL VENCIMIENTO");
        // ===========================================================
        await guardarConfiguracionDeTipo(db, a.tenantId, {
          tipo: "recompra",
          canal: "whatsapp_asistido",
          topeDiario: 1,
          venceEnHoras: 48,
        });
        await crearEnvioAsistido(db, a.tenantId, {
          propietarioId: a.dueno,
          tipo: "recompra",
          texto: "El primero del día",
        });
        try {
          await crearEnvioAsistido(db, a.tenantId, {
            propietarioId: a.dueno,
            tipo: "recompra",
            texto: "El segundo, que no entra",
          });
          assert(false, "el segundo tendría que chocar con el tope");
        } catch (e) {
          assert(
            e instanceof EnvioNoCreado && e.motivo === "tope_diario",
            "el tope diario por tipo frena el segundo envío",
            e instanceof Error ? e.message : e
          );
        }

        // EL VENCIMIENTO: un envío de un tipo que vence en 1 hora,
        // creado hace dos, tiene que quedar vencido y NO ofrecerse.
        await guardarConfiguracionDeTipo(db, a.tenantId, {
          tipo: "confirmacion_cita",
          canal: "whatsapp_asistido",
          venceEnHoras: 1,
        });
        const viejo = await crearEnvioAsistido(db, a.tenantId, {
          propietarioId: a.dueno,
          tipo: "confirmacion_cita",
          texto: "La cita era hoy a las 9",
          ahora: new Date(Date.now() - 2 * 3600_000),
        });
        const r = await vencerLosQueYaNoSirven(db, a.tenantId);
        assert(r.vencidos >= 1, "lo que ya no sirve mandar queda vencido", r);
        const bandejaSinVencidos = await bandejaDelDia(db, a.tenantId);
        assert(
          !bandejaSinVencidos.filas.some((f) => f.id === viejo.id),
          "y no se le ofrece a recepción"
        );

        // ===========================================================
        console.log("\n9. UN NÚMERO EQUIVOCADO VA A CALIDAD DE DATOS");
        // ===========================================================
        const paraOmitir = await crearEnvioAsistido(db, a.tenantId, {
          propietarioId: a.dueno,
          tipo: "vacunacion_proxima",
          texto: "Otro mensaje",
        });
        await omitirEnvio(db, a.tenantId, {
          envioId: paraOmitir.id,
          motivo: "numero_equivocado",
          personaId: a.persona,
        });
        const cola = await db.query<{ n: string; detalle: string }>(
          `SELECT count(*)::text AS n, max(detalle) AS detalle FROM mig_pendientes
            WHERE tenant_id = $1 AND cola = 'telefono_invalido' AND estado = 'pendiente'`,
          [a.tenantId]
        );
        assert(
          cola.rows[0].n === "1" && cola.rows[0].detalle.includes("8812-3456"),
          "el cliente con el número malo aparece en Calidad de datos, con el número",
          cola.rows[0].detalle
        );

        // ===========================================================
        console.log("\n10. SIN TELÉFONO, EL AVISO CAE AL CORREO");
        // ===========================================================
        const sinTelefono = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,'Cliente Sin Teléfono', NULL, $2) RETURNING id`,
            [a.tenantId, `${PREFIJO}-sin-telefono@probe.test`]
          )
        ).rows[0].id;
        try {
          await crearEnvioAsistido(db, a.tenantId, {
            propietarioId: sinTelefono,
            tipo: "vacunacion_proxima",
            texto: "No debería crearse",
          });
          assert(false, "sin teléfono no tendría que crearse el envío");
        } catch (e) {
          assert(
            e instanceof EnvioNoCreado && e.motivo === "sin_telefono",
            "sin teléfono NO se crea el envío: el aviso cae al correo",
            e instanceof Error ? e.message : e
          );
        }

        // ===========================================================
        console.log("\n11. LO QUE SALE POR CORREO SIGUE SALIENDO POR CORREO");
        // ===========================================================
        const cfgCorreo = await configuracionDeTipo(db, a.tenantId, "cumpleanos");
        assert(
          cfgCorreo.canal === "correo",
          "los tipos promocionales siguen en correo por omisión",
          cfgCorreo.canal
        );

        // ===========================================================
        console.log("\n12. LAS MÉTRICAS");
        // ===========================================================
        // EL DIA DE LA CLINICA, NO EL DE UTC. Tercera vez del mismo
        // defecto en un dia: el verificador preguntaba por el dia de
        // UTC y `metricasDeEnvios` cuenta con el de la clinica. Entre
        // las 18:00 de Costa Rica y la medianoche de Greenwich son dos
        // fechas distintas, y las metricas salian todas en cero. Es lo
        // mismo que cerro D-015 en «comparte y gana».
        const hoy = (
          await db.query<{ d: string }>(
            `SELECT (now() AT TIME ZONE COALESCE(
                      (SELECT zona_horaria FROM tenants WHERE id = $1),
                      'America/Costa_Rica'))::date::text AS d`,
            [a.tenantId]
          )
        ).rows[0].d;
        const m = await metricasDeEnvios(db, a.tenantId, { desde: hoy, hasta: hoy });
        assert(
          m.porTipo.some((x) => x.tipo === "vacunacion_proxima" && x.enviados >= 1),
          "las métricas cuentan los enviados por tipo",
          m.porTipo
        );
        assert(
          m.porMotivoDeOmision.some((x) => x.motivo === "numero_equivocado"),
          "y los omitidos por su motivo",
          m.porMotivoDeOmision
        );
        assert(
          m.porResultado.some((x) => x.resultado === "agendo"),
          "y los resultados de las conversaciones"
        );
        assert(
          m.porPersona.some((x) => x.persona === "Recepción de prueba"),
          "y la carga de cada persona de recepción",
          m.porPersona
        );
      },
      a.persona
    );

    // ===============================================================
    console.log("\n13. AISLAMIENTO ENTRE CLÍNICAS");
    // ===============================================================
    const b = await clinicaDePrueba("dos");
    await conAlcanceTenant(b.tenantId, async (db) => {
      const suya = await bandejaDelDia(db, b.tenantId);
      assert(
        suya.filas.length === 0,
        "la otra clínica no ve ni un envío de la primera",
        suya.filas.length
      );
      // Y NO LO PUEDE TOCAR POR ID: la RLS lo esconde, así que el UPDATE
      // no encuentra la fila.
      const envioAjeno = (
        await pool.query<{ id: string }>(
          `SELECT id FROM wa_envios WHERE tenant_id = $1 LIMIT 1`,
          [a.tenantId]
        )
      ).rows[0]?.id;
      if (envioAjeno) {
        try {
          await abrirEnvio(db, b.tenantId, { envioId: envioAjeno, personaId: b.persona });
          assert(false, "no tendría que poder abrir un envío de otra clínica");
        } catch (e) {
          assert(
            e instanceof EnvioNoDisponible && e.motivo === "no_existe",
            "un envío de otra clínica no existe para esta",
            e instanceof Error ? e.message : e
          );
        }
      }
    });
    // ===============================================================
    console.log("\n14. EL INTERRUPTOR DE LA CLÍNICA: APAGADO, NO SALE NADA");
    // ===============================================================
    //
    // La condición del punto 22 de la cola: el canal se unió a la
    // integración APAGADO en todas las clínicas, y unirlo no cambia el
    // canal de ningún aviso. Acá se apaga y se mira qué deja de pasar.
    await conAlcanceTenant(a.tenantId, async (db) => {
      await db.query(
        `UPDATE configuracion_notificaciones SET whatsapp_asistido_activo = false
          WHERE tenant_id = $1`,
        [a.tenantId]
      );

      // 1. Lo configurado NO se pierde, y lo efectivo dice la verdad.
      const cfgApagado = await configuracionDeTipo(db, a.tenantId, "vacunacion_proxima");
      assert(
        cfgApagado.canal === "whatsapp_asistido",
        "apagado, lo CONFIGURADO sigue siendo WhatsApp: encender no es volver a configurar",
        cfgApagado.canal
      );
      assert(
        cfgApagado.canalEfectivo === "correo",
        "y lo EFECTIVO es correo: es lo único que mira quien emite",
        cfgApagado.canalEfectivo
      );

      // 2. La guarda de `crearEnvioAsistido`, vista fallar.
      try {
        await crearEnvioAsistido(db, a.tenantId, {
          propietarioId: a.dueno,
          pacienteId: a.paciente,
          tipo: "vacunacion_proxima",
          texto: "No tendría que crearse.",
        });
        assert(false, "con el canal apagado NO se tendría que poder crear un envío");
      } catch (e) {
        assert(
          e instanceof EnvioNoCreado && e.motivo === "canal_apagado",
          "crearEnvioAsistido se niega con el motivo «canal_apagado», no con otro",
          e instanceof EnvioNoCreado ? e.motivo : e
        );
      }

      // 3. Y el camino real: el aviso del cliente que PREFIERE WhatsApp
      //    vuelve al camino de antes de la unión, sin tocar `wa_envios`.
      const antesEnvios = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM wa_envios WHERE tenant_id = $1`,
        [a.tenantId]
      );
      const idApagado = await emitirNotificacion(db, {
        tenantId: a.tenantId,
        tipo: "vacunacion_proxima",
        destinatarioTipo: "propietario",
        destinatarioId: a.dueno,
        pacienteId: a.paciente,
        asunto: "A Nube le toca la vacuna",
        contenido: "Triple felina, el 12 de diciembre.",
        datosCorreo: { nombre: "Wenceslao", mascota: "Nube", vacuna: "triple felina", fecha: "12/12" },
      } as never);
      const despuesEnvios = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM wa_envios WHERE tenant_id = $1`,
        [a.tenantId]
      );
      assert(
        antesEnvios.rows[0].n === despuesEnvios.rows[0].n,
        "con el canal apagado, emitir un aviso NO crea ningún envío en wa_envios",
        { antes: antesEnvios.rows[0].n, despues: despuesEnvios.rows[0].n }
      );
      const estadoApagado = await db.query<{ estado: string; canal: string }>(
        `SELECT estado, canal FROM notificaciones WHERE id = $1`,
        [idApagado]
      );
      assert(
        estadoApagado.rows[0]?.estado !== "asistida",
        "y el aviso no queda «asistida»: nadie lo va a despachar a mano",
        estadoApagado.rows[0]
      );

      // 4. La bandeja lo dice, en vez de parecer un día tranquilo.
      const bandejaApagada = await bandejaDelDia(db, a.tenantId);
      assert(
        bandejaApagada.canalActivo === false,
        "la bandeja informa que el canal está apagado: un vacío sin motivo se lee como «hoy no hay nada»"
      );

      // 5. Y encenderlo devuelve el canal, con lo sembrado intacto.
      await db.query(
        `UPDATE configuracion_notificaciones SET whatsapp_asistido_activo = true
          WHERE tenant_id = $1`,
        [a.tenantId]
      );
      const cfgEncendido = await configuracionDeTipo(db, a.tenantId, "vacunacion_proxima");
      assert(
        cfgEncendido.canalEfectivo === "whatsapp_asistido",
        "encendido, el canal efectivo vuelve a ser WhatsApp sin reconfigurar nada",
        cfgEncendido.canalEfectivo
      );
      const bandejaEncendida = await bandejaDelDia(db, a.tenantId);
      assert(bandejaEncendida.canalActivo === true, "y la bandeja vuelve a decir que está encendido");
    });

    // ===============================================================
    console.log("\n15. EN ESTA BASE, NINGUNA CLÍNICA DE VERDAD LO TIENE ENCENDIDO");
    // ===============================================================
    //
    // La condición es «apagado en todas las clínicas hasta que Miguel lo
    // encienda». Esta aserción es la que avisa si una migración, una
    // semilla o un guion lo enciende por su cuenta.
    const encendidas = await pool.query<{ nombre: string }>(
      `SELECT t.nombre
         FROM configuracion_notificaciones c JOIN tenants t ON t.id = c.tenant_id
        WHERE c.whatsapp_asistido_activo
          AND t.nombre NOT LIKE $1`,
      [`${PREFIJO}%`]
    );
    assert(
      encendidas.rowCount === 0,
      "ninguna clínica de esta base tiene el canal encendido",
      encendidas.rows.map((f) => f.nombre)
    );

    // ===============================================================
    console.log("\n16. UNA PLANTILLA QUE NO SE RESUELVE NO SALE (punto 20, 15/12)");
    // ===============================================================
    //
    // El camino entero: el aviso queda `frenada`, figura en «Envíos a
    // clientes» con su propio estado —no como «fallido»—, y a la SEGUNDA
    // seguida del mismo tipo por la misma variable suena la campana.
    const c = await clinicaDePrueba("frenado");
    await conAlcanceTenant(c.tenantId, async (db) => {
      await db.query(
        `INSERT INTO crm_preferencias_contacto
           (tenant_id, propietario_id, canal_preferido, hora_desde, hora_hasta)
         VALUES ($1,$2,'whatsapp','00:00','23:59')
         ON CONFLICT (propietario_id) DO UPDATE
           SET canal_preferido = 'whatsapp', hora_desde = '00:00', hora_hasta = '23:59'`,
        [c.tenantId, c.dueno]
      );
      // UNA PLANTILLA PROPIA QUE PIDE ALGO QUE ESTE AVISO NO TRAE. No es
      // un invento: es lo que pasa si la clínica edita la plantilla de
      // cumpleaños y le agrega «{{servicio}}», que el cumpleaños no tiene.
      await guardarConfiguracionDeTipo(db, c.tenantId, {
        tipo: "cumpleanos",
        canal: "whatsapp_asistido",
        prioridad: 50,
        venceEnHoras: 24,
        plantilla: "Hola {{cliente}}, ¡feliz cumpleaños a {{mascota}}! Le regalamos un {{servicio}}.",
      });

      const emitirCumple = () =>
        emitirNotificacion(db, {
          tenantId: c.tenantId,
          tipo: "cumpleanos",
          destinatarioTipo: "propietario",
          destinatarioId: c.dueno,
          pacienteId: c.paciente,
          asunto: "¡Feliz cumpleaños!",
          contenido: "Nube cumple años hoy.",
          datosCorreo: { nombrePaciente: "Nube" },
        } as never);

      const primera = await emitirCumple();
      const estado1 = await db.query<{
        estado: string;
        error: string | null;
        plantilla_variable_faltante: string | null;
      }>(
        `SELECT estado, error, plantilla_variable_faltante FROM notificaciones WHERE id = $1`,
        [primera]
      );
      assert(
        estado1.rows[0].estado === "frenada",
        "el aviso queda «frenada», ni «enviada» ni «fallida»",
        estado1.rows[0].estado
      );
      assert(
        estado1.rows[0].plantilla_variable_faltante === "servicio",
        "y guarda CUÁL variable faltó, para poder agrupar sin leer el texto del motivo",
        estado1.rows[0].plantilla_variable_faltante
      );
      assert(
        (estado1.rows[0].error ?? "").includes("servicio"),
        "el motivo nombra la variable",
        estado1.rows[0].error
      );

      const sinBandeja = await bandejaDelDia(db, c.tenantId);
      assert(
        sinBandeja.filas.length === 0,
        "no se creó envío en la bandeja: un mensaje frenado no se intentó, no falló",
        sinBandeja.filas.length
      );

      // POR `listarEnvios`, QUE ES LO QUE LA PANTALLA LEE, no por la
      // tabla. Mi primera versión preguntaba directo a `crm_mensajes` y
      // eso probaba que la fila existe, no que «Envíos a clientes» la
      // muestra — y son cosas distintas: el registro arma sus filas de
      // `correos_enviados`, de `notificaciones` y de `wa_envios`, y toma
      // `crm_mensajes` solo PEGADO a un correo.
      const enPantalla = await listarEnvios(db, c.tenantId, {});
      const frenadas = enPantalla.envios.filter((f) => f.estado === "frenada");
      assert(
        frenadas.length === 1,
        "figura UNA sola vez en «Envíos a clientes», no dos",
        enPantalla.envios.map((f) => `${f.tipo}:${f.estado}`)
      );
      assert(
        (frenadas[0]?.error ?? "").includes("servicio"),
        "y con su motivo a la vista, que nombra la variable",
        frenadas[0]?.error
      );

      // LA PRIMERA NO AVISA, porque puede ser del dato y no de la
      // plantilla. La segunda sí.
      const avisosTrasUna = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'plantilla_sin_resolver'`,
        [c.tenantId]
      );
      assert(
        avisosTrasUna.rows[0].n === "0",
        "con UNA sola frenada no suena la campana: puede ser el dato de ese cliente"
      );

      await emitirCumple();
      const avisos = await db.query<{ asunto: string; contenido: string; leida: boolean }>(
        `SELECT asunto, contenido, leida FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'plantilla_sin_resolver'`,
        [c.tenantId]
      );
      assert(
        avisos.rowCount === 1,
        "a la SEGUNDA seguida del mismo tipo y la misma variable, suena una vez",
        avisos.rowCount
      );
      assert(
        (avisos.rows[0]?.contenido ?? "").includes("[cumpleanos/servicio]"),
        "y el aviso dice qué plantilla y qué variable, para no repetirse",
        avisos.rows[0]?.contenido
      );

      // LA TERCERA NO VUELVE A SONAR mientras el aviso siga sin leer.
      await emitirCumple();
      const avisos3 = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'plantilla_sin_resolver'`,
        [c.tenantId]
      );
      assert(
        avisos3.rows[0].n === "1",
        "y la tercera NO suena otra vez: un aviso repetido veinte veces es ruido",
        avisos3.rows[0].n
      );

      // Y AL ARREGLAR LA PLANTILLA, el aviso vuelve a salir.
      await guardarConfiguracionDeTipo(db, c.tenantId, {
        tipo: "cumpleanos",
        canal: "whatsapp_asistido",
        prioridad: 50,
        venceEnHoras: 24,
        plantilla: "Hola {{cliente}}, ¡feliz cumpleaños a {{mascota}}! — {{clinica}}",
      });
      const arreglada = await emitirCumple();
      const estadoOk = await db.query<{ estado: string }>(
        `SELECT estado FROM notificaciones WHERE id = $1`,
        [arreglada]
      );
      assert(
        estadoOk.rows[0].estado === "asistida",
        "corregida la plantilla, el aviso vuelve a salir sin tocar nada más",
        estadoOk.rows[0].estado
      );
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
