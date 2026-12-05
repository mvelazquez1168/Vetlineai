// Verificador: LA APP DEL CLIENTE, FASE 4 — pagos, avisos y asistente.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_app_cliente_fase4.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LAS SEIS COSAS QUE EL PUNTO 5 DEL PROMPT PIDE PROBAR
// ---------------------------------------------------------------------
//
//   1. un cliente no ve paquetes, comprobantes ni conversaciones de
//      otro;
//   2. el contexto del asistente no incluye nada no publicado ni notas
//      internas —con un borrador y una nota interna presentes;
//   3. una señal de urgencia corta la orientación y crea la tarea;
//   4. el asistente no agenda fuera de las horas abiertas;
//   5. el push respeta el consentimiento y el bloqueo de demostración;
//   6. sin saldo de IA el asistente no responde.
//
// ---------------------------------------------------------------------
// NINGUNA PRUEBA LLAMA AL MODELO
// ---------------------------------------------------------------------
//
// Y no es por ahorrar: es que las cuatro reglas que importan —urgencia,
// franja horaria, tope diario y saldo— todas CORTAN ANTES del modelo. Si
// una prueba tuviera que llamarlo para llegar a la aserción, sería la
// señal de que la regla está en el lugar equivocado.
//
// El contexto se prueba llamando a `contextoDe` directamente, que es una
// lectura pura. Lo que se verifica es QUÉ texto se le armaría al modelo,
// que es exactamente la pregunta de privacidad.
//
// ---------------------------------------------------------------------
// EL PUSH SE PRUEBA CON UN ENVIADOR INYECTADO
// ---------------------------------------------------------------------
//
// `usarEnviador` existe para esto. Levantar un servidor de push falso
// probaría la red; lo que hay que probar son las reglas de baja y los
// dos bloqueos, y para eso alcanza con saber a qué endpoints se intentó
// mandar y con qué resultado.

import { createHash } from "crypto";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { contextoDe } from "../appCliente/asistente";
import { enviarPush, registrarDispositivo, usarEnviador } from "../appCliente/push";
import { puedeEnviar } from "../crm/consentimientos";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-appcli4";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Respuesta {
  estado: number;
  cuerpo: unknown;
}

async function pedir(
  ruta: string,
  opciones: { metodo?: string; token?: string | null; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const cabeceras: Record<string, string> = {};
  if (opciones.token) cabeceras.Authorization = `Bearer ${opciones.token}`;
  if (opciones.cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? (opciones.cuerpo !== undefined ? "POST" : "GET"),
    headers: cabeceras,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const texto = await r.text();
  let cuerpo: unknown = null;
  try {
    cuerpo = texto ? JSON.parse(texto) : null;
  } catch {
    cuerpo = null;
  }
  return { estado: r.status, cuerpo };
}

async function limpiar() {
  await pool.query(`DELETE FROM app_cli_correos_prueba WHERE email LIKE $1`, [`${PREFIJO}%`]);
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function entrar(slug: string, tenantId: string, email: string): Promise<string> {
  await pedir(`/api/app-cliente/publico/clinica/${slug}/codigo`, { cuerpo: { email } });
  await pool.query(
    `UPDATE app_cli_codigos SET codigo_hash = $3, intentos = 0, bloqueado_en = NULL
      WHERE id = (SELECT id FROM app_cli_codigos
                   WHERE tenant_id = $1 AND email = $2 AND proposito = 'entrar'
                   ORDER BY creado_en DESC LIMIT 1)`,
    [tenantId, email.toLowerCase(), createHash("sha256").update("123456", "utf8").digest("hex")]
  );
  const r = await pedir(`/api/app-cliente/publico/clinica/${slug}/entrar`, {
    cuerpo: { email, codigo: "123456" },
  });
  return (r.cuerpo as { token?: string } | null)?.token ?? "";
}

interface Escenario {
  tenantId: string;
  slug: string;
  medicoId: string;
  ana: { id: string; email: string; token: string; mascota: string };
  beto: { id: string; email: string; token: string; mascota: string };
}

async function montar(): Promise<Escenario> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, telefono, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'2222-4444','CR','America/Costa_Rica') RETURNING id, slug`,
    [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
  );
  const tenantId = t.rows[0].id;
  for (const m of ["expediente", "app_cliente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  // UNA SUSCRIPCIÓN DE VERDAD. Sin ella `verificarAntesDeGenerar`
  // no tiene qué mirar, y la prueba de «sin saldo de IA» no se
  // podría hacer: es la fila que se pone en `finalizada` para
  // apagar la IA por donde se apaga de verdad.
  const plan = await pool.query<{ id: string }>(`SELECT id FROM planes LIMIT 1`);
  if (plan.rows[0]) {
    const sus = await pool.query<{ id: string }>(
      `INSERT INTO suscripciones
         (tenant_id, plan_id, periodicidad, precio_pactado_usd, credito_pactado_usd,
          medicos_contratados, estado, periodo_inicio, periodo_fin)
       VALUES ($1,$2,'mensual',50,20,1,'activa', current_date, current_date + 30)
       RETURNING id`,
      [tenantId, plan.rows[0].id]
    );
    await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [
      tenantId,
      sus.rows[0].id,
    ]);
  }

  // LA FRANJA DE SILENCIO, ABIERTA DE PAR EN PAR PARA LA PRUEBA.
  // `crm_politicas` por omisión calla de 20:00 a 08:00, y el
  // verificador corre a cualquier hora: sin esto, la aserción de
  // «con consentimiento el push está permitido» fallaría de noche
  // por una razón que no es la que se está probando. La franja tiene
  // su propia prueba en el verificador del CRM.
  await pool.query(
    `INSERT INTO crm_politicas (tenant_id, hora_desde, hora_hasta)
     VALUES ($1,'00:00','23:59')
     ON CONFLICT (tenant_id) DO UPDATE SET hora_desde = '00:00', hora_hasta = '23:59'`,
    [tenantId]
  );

  const medico = await pool.query<{ id: string }>(
    `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura, estado)
     VALUES ($1,'Dra. Probe',$2,'n/a',true,'MV-P4','activo') RETURNING id`,
    [tenantId, `${PREFIJO}-medica@probe.test`]
  );

  const clientes: Array<{ id: string; email: string; token: string; mascota: string }> = [];
  for (const nombre of ["Ana", "Beto"]) {
    const email = `${PREFIJO}-${nombre.toLowerCase()}@probe.test`;
    const p = await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
       VALUES ($1,$2,$3,'8888-4444') RETURNING id`,
      [tenantId, nombre, email]
    );
    const numero = (
      await pool.query<{ n: number }>(
        `UPDATE tenants SET paciente_expediente_ultimo_numero =
           COALESCE(paciente_expediente_ultimo_numero,0)+1
         WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
        [tenantId]
      )
    ).rows[0].n;
    const m = await pool.query<{ id: string }>(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
       VALUES ($1,$2,$3,'Canino',$4,'activo') RETURNING id`,
      [tenantId, p.rows[0].id, `Mascota de ${nombre}`, numero]
    );
    clientes.push({
      id: p.rows[0].id,
      email,
      token: await entrar(t.rows[0].slug, tenantId, email),
      mascota: m.rows[0].id,
    });
  }

  return {
    tenantId,
    slug: t.rows[0].slug,
    medicoId: medico.rows[0].id,
    ana: clientes[0],
    beto: clientes[1],
  };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_app_cliente_fase4");
  await limpiar();

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(`[FALLO] El backend no responde en ${API}: levántelo primero.`);
    process.exit(1);
  }

  // ===================================================================
  // 0. EL ESQUEMA DE LA MIGRACIÓN 254
  // ===================================================================
  for (const tabla of [
    "app_cli_push_dispositivos",
    "app_push_claves",
    "app_cli_conversaciones",
    "app_cli_mensajes",
    "app_cli_mensaje_fotos",
    "app_cli_asistente_config",
    "app_cli_aviso_asistente",
  ]) {
    const r = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM information_schema.tables WHERE table_name = $1`,
      [tabla]
    );
    assert(r.rows[0].n === "1", `existe la tabla ${tabla}`);
  }

  // `push` ENTRÓ EN LOS TRES CHECK DE CANAL. Si falta en uno, el día que
  // `tambienPorPush` escriba ahí el INSERT revienta en producción y el
  // aviso entero se cae con él.
  for (const tabla of ["crm_consentimientos", "crm_consentimiento_historial", "notificaciones"]) {
    const r = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
        WHERE c.conrelid = $1::regclass AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%canal%'`,
      [tabla]
    );
    const acepta = r.rows.some((x) => x.def.includes("'push'"));
    assert(acepta, `${tabla} acepta el canal push`);
  }

  const e = await montar();
  assert(e.ana.token !== "" && e.beto.token !== "", "los dos clientes de prueba entran");

  // ===================================================================
  // 1. UN CLIENTE NO VE LO DE OTRO
  // ===================================================================

  // --- Un paquete de Ana, y Beto que no lo ve ------------------------
  // `compartido` Y NO `cualquier_mascota`: el CHECK de
  // `fid_paquete_plantillas.alcance` admite `cualquier_mascota` (17
  // caracteres) pero la columna es VARCHAR(16), así que ese valor NO
  // SE PUEDE GUARDAR. Defecto preexistente del esquema compartido,
  // encontrado acá; queda anotado en el informe y no se corrige en
  // esta rama porque es una migración sobre una tabla de otro módulo.
  const plantilla = await pool.query<{ id: string }>(
    `INSERT INTO fid_paquete_plantillas
       (tenant_id, codigo, nombre, precio, vigencia_dias, activa, vigente, alcance)
     VALUES ($1,'PROBE-P4','Plan de prueba',50000,180,true,true,'compartido') RETURNING id`,
    [e.tenantId]
  );
  const paqueteDeAna = await pool.query<{ id: string }>(
    `INSERT INTO fid_paquetes
       (tenant_id, plantilla_id, propietario_id, precio_cobrado, estado, comprado_en,
        vence_en, condiciones, origen)
     VALUES ($1,$2,$3,50000,'vigente', now(), current_date + 90, '{}'::jsonb, 'vetline')
     RETURNING id`,
    [e.tenantId, plantilla.rows[0].id, e.ana.id]
  );
  assert(paqueteDeAna.rows.length === 1, "Ana tiene un paquete vigente");

  const pqAna = await pedir(`/api/app-cliente/mi/paquetes-y-pagos`, { token: e.ana.token });
  const pqBeto = await pedir(`/api/app-cliente/mi/paquetes-y-pagos`, { token: e.beto.token });
  const vigAna = (pqAna.cuerpo as { vigentes?: unknown[] } | null)?.vigentes ?? [];
  const vigBeto = (pqBeto.cuerpo as { vigentes?: unknown[] } | null)?.vigentes ?? [];
  assert(vigAna.length === 1, "Ana ve su paquete", vigAna.length);
  assert(vigBeto.length === 0, "Beto NO ve el paquete de Ana", vigBeto.length);

  // --- Un comprobante que no es suyo: 404 y no 403 -------------------
  const comprobanteInventado = "00000000-0000-0000-0000-00000000c0de";
  const compAjeno = await pedir(`/api/app-cliente/mi/comprobantes/${comprobanteInventado}/pdf`, {
    token: e.beto.token,
  });
  assert(
    compAjeno.estado === 404,
    "un comprobante que no es del cliente contesta 404 (no 403: un 403 confirmaría que existe)",
    compAjeno.estado
  );

  // --- Una conversación de Ana, y Beto que no la abre ----------------
  await pool.query(
    `INSERT INTO app_cli_asistente_config (tenant_id, activo, tope_diario, hora_desde, hora_hasta)
     VALUES ($1, true, 10, '00:00', '23:59')
     ON CONFLICT (tenant_id) DO UPDATE SET activo = true, hora_desde = '00:00', hora_hasta = '23:59'`,
    [e.tenantId]
  );
  const conv = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_conversaciones (tenant_id, propietario_id, paciente_id)
     VALUES ($1,$2,$3) RETURNING id`,
    [e.tenantId, e.ana.id, e.ana.mascota]
  );
  await pool.query(
    `INSERT INTO app_cli_mensajes (tenant_id, conversacion_id, rol, texto)
     VALUES ($1,$2,'cliente','Mi perro come poco')`,
    [e.tenantId, conv.rows[0].id]
  );

  const convDeAna = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
    token: e.ana.token,
  });
  assert(
    ((convDeAna.cuerpo as { conversacion?: { mensajes?: unknown[] } } | null)?.conversacion
      ?.mensajes ?? []).length === 1,
    "Ana ve su conversación"
  );
  const convAjena = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
    token: e.beto.token,
  });
  assert(
    convAjena.estado === 404,
    "Beto NO puede abrir la conversación de la mascota de Ana",
    convAjena.estado
  );

  // Y agendar en una conversación ajena tampoco.
  const agendaAjena = await pedir(`/api/app-cliente/mi/asistente/${e.beto.mascota}/agendar`, {
    token: e.beto.token,
    cuerpo: {
      conversacionId: conv.rows[0].id,
      servicioId: comprobanteInventado,
      medicoId: e.medicoId,
      fecha: "2027-01-04",
      hora: "09:00",
    },
  });
  assert(
    agendaAjena.estado === 404,
    "Beto no puede pegar una cita en la conversación de Ana",
    agendaAjena.estado
  );

  // ===================================================================
  // 2. EL CONTEXTO DEL ASISTENTE: SOLO LO QUE EL CLIENTE YA VE
  // ===================================================================
  //
  // Se monta a propósito lo que NO tiene que aparecer: un informe en
  // BORRADOR y una nota interna de la atención. Una prueba sin esos dos
  // datos presentes pasaría con un contexto vacío y no probaría nada.

  const SECRETO_BORRADOR = "SOSPECHA-DE-LINFOMA-NO-PUBLICADA";
  const SECRETO_NOTA = "NOTA-INTERNA-EL-DUENO-NO-PAGA";
  const SECRETO_NOTA_PUB = "RETENIDO-HASTA-HABLAR-CON-EL-DUENO";

  const atencion = await pool.query<{ id: string }>(
    // `origen` ES OBLIGATORIO: el CHECK `atencion_tiene_cita_o_origen`
    // exige una cita o un origen declarado, para que ninguna atención
    // quede sin saberse de dónde salió.
    `INSERT INTO atenciones
       (tenant_id, paciente_id, medico_id, estado, origen_sistema, nota_medica, creado_en)
     VALUES ($1,$2,$3,'cerrada','verificador',$4, now()) RETURNING id`,
    [e.tenantId, e.ana.mascota, e.medicoId, SECRETO_NOTA]
  );

  const informe = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_informes
       (tenant_id, atencion_id, paciente_id, que_encontramos, que_hacemos,
        cuando_llamar, proximo_control)
     VALUES ($1,$2,$3,$4,'','','') RETURNING id`,
    [e.tenantId, atencion.rows[0].id, e.ana.mascota, SECRETO_BORRADOR]
  );
  await pool.query(
    `INSERT INTO app_cli_publicaciones
       (tenant_id, propietario_id, paciente_id, tipo, referencia_id, estado)
     VALUES ($1,$2,$3,'informe',$4,'borrador')`,
    [e.tenantId, e.ana.id, e.ana.mascota, informe.rows[0].id]
  );
  // LAS DOS NOTAS INTERNAS QUE EXISTEN, las dos presentes:
  // `atenciones.nota_medica` —lo que el médico escribió para sí— y
  // `app_cli_publicaciones.nota_interna` —por qué una pieza quedó
  // retenida—. Probar una sola dejaría la otra sin cubrir.
  // LA NOTA MÉDICA SE ESCRIBE AL CREAR LA ATENCIÓN, no después: una
  // atención cerrada es inmutable por disparador
  // (`exp_atencion_cerrada_inmutable`), y eso está bien. Lo que la
  // prueba necesita es que la nota EXISTA cuando se arma el contexto.
  await pool.query(
    `UPDATE app_cli_publicaciones SET nota_interna = $2 WHERE referencia_id = $1`,
    [informe.rows[0].id, SECRETO_NOTA_PUB]
  );

  const cliente = await pool.connect();
  try {
    await cliente.query(`SELECT set_config('app.tenant_id', $1, true)`, [e.tenantId]);
    const ctx = await contextoDe(cliente, e.tenantId, e.ana.id, e.ana.mascota);
    assert(ctx.texto.length > 0, "el contexto del asistente no sale vacío");
    assert(
      !ctx.texto.includes(SECRETO_BORRADOR),
      "el contexto NO incluye el informe en borrador",
      ctx.texto.slice(0, 120)
    );
    assert(
      !ctx.texto.includes(SECRETO_NOTA),
      "el contexto NO incluye la nota médica de la atención"
    );
    assert(
      !ctx.texto.includes(SECRETO_NOTA_PUB),
      "ni la nota interna de la publicación retenida"
    );
    assert(
      ctx.texto.includes("Mascota de Ana"),
      "pero sí incluye los datos de la mascota, que el cliente ya ve"
    );

    // Y publicado, SÍ aparece: si no, la prueba de arriba pasaría
    // porque el contexto no lee publicaciones en absoluto.
    await pool.query(
      `UPDATE app_cli_publicaciones SET estado = 'publicado', publicado_en = now()
        WHERE referencia_id = $1`,
      [informe.rows[0].id]
    );
    const ctx2 = await contextoDe(cliente, e.tenantId, e.ana.id, e.ana.mascota);
    assert(
      ctx2.texto.includes("el resumen de una visita"),
      "lo que la clínica SÍ publicó aparece en el contexto",
      ctx2.texto.slice(-160)
    );
  } finally {
    cliente.release();
  }

  // ===================================================================
  // 3. LA URGENCIA CORTA LA ORIENTACIÓN Y DEJA LA TAREA
  // ===================================================================
  const antes = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_tareas WHERE tenant_id = $1`,
    [e.tenantId]
  );
  const urgente = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
    token: e.ana.token,
    cuerpo: { texto: "Mi perro tiene convulsiones desde hace diez minutos" },
  });
  const cu = urgente.cuerpo as { urgencia?: boolean; telefono?: string | null } | null;
  assert(urgente.estado === 200, "el asistente contesta la urgencia", urgente.estado);
  assert(cu?.urgencia === true, "y la marca como urgencia");
  assert(cu?.telefono === "2222-4444", "y devuelve el teléfono de la clínica", cu?.telefono);

  const despues = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_tareas WHERE tenant_id = $1`,
    [e.tenantId]
  );
  assert(
    Number(despues.rows[0].n) === Number(antes.rows[0].n) + 1,
    "y queda una tarea para recepción",
    `${antes.rows[0].n} → ${despues.rows[0].n}`
  );
  const marcada = await pool.query<{ urgencia: boolean }>(
    `SELECT urgencia FROM app_cli_conversaciones WHERE id = $1`,
    [conv.rows[0].id]
  );
  assert(marcada.rows[0]?.urgencia === true, "y la conversación queda marcada urgente");

  // ===================================================================
  // 4. FUERA DE LA FRANJA, NO ORIENTA (pero la urgencia sí sale)
  // ===================================================================
  //
  // La franja se pone imposible —de 03:00 a 03:01— para que la hora de
  // la clínica caiga fuera sin importar cuándo corra el verificador.
  await pool.query(
    `UPDATE app_cli_asistente_config SET hora_desde = '03:00', hora_hasta = '03:01'
      WHERE tenant_id = $1`,
    [e.tenantId]
  );
  const fuera = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
    token: e.ana.token,
    cuerpo: { texto: "Una pregunta sobre el alimento que le doy" },
  });
  const cf = fuera.cuerpo as { ok?: boolean; motivo?: string } | null;
  assert(cf?.ok === false && cf?.motivo === "fuera_de_horario", "fuera de la franja no orienta", cf);
  const guardado = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_cli_mensajes m
       JOIN app_cli_conversaciones c ON c.id = m.conversacion_id
      WHERE c.tenant_id = $1 AND m.rol = 'cliente' AND m.texto LIKE '%alimento%'`,
    [e.tenantId]
  );
  assert(guardado.rows[0].n === "1", "pero el mensaje del cliente SÍ queda guardado");

  const urgenteFuera = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
    token: e.ana.token,
    cuerpo: { texto: "Se está ahogando, no puede respirar" },
  });
  const cuf = urgenteFuera.cuerpo as { urgencia?: boolean } | null;
  assert(
    cuf?.urgencia === true,
    "y una urgencia a cualquier hora sí contesta con el teléfono",
    cuf
  );

  // --- El asistente no agenda fuera de las horas abiertas ------------
  //
  // Esta clínica NO tiene configuradas reservas en línea, así que
  // `pedirCita` tiene que rechazar: no hay ninguna hora abierta, y el
  // camino del asistente es el MISMO de la fase 3.
  await pool.query(
    `UPDATE app_cli_asistente_config SET hora_desde = '00:00', hora_hasta = '23:59'
      WHERE tenant_id = $1`,
    [e.tenantId]
  );
  const sinHoras = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}/agendar`, {
    token: e.ana.token,
    cuerpo: {
      conversacionId: conv.rows[0].id,
      servicioId: comprobanteInventado,
      medicoId: e.medicoId,
      fecha: "2027-01-04",
      hora: "03:00",
    },
  });
  assert(
    sinHoras.estado === 409,
    "el asistente no puede agendar una hora que la clínica no abrió",
    sinHoras.estado
  );

  // ===================================================================
  // 5. SIN SALDO DE IA, EL ASISTENTE NO RESPONDE
  // ===================================================================
  //
  // Se apaga por donde se apaga de verdad: la suscripción. `finalizada`
  // es lo que `verificarAntesDeGenerar` mira primero.
  await pool.query(`UPDATE tenants SET estado_suscripcion = 'cancelada' WHERE id = $1`, [
    e.tenantId,
  ]);
  const sus = await pool.query<{ id: string }>(
    `SELECT suscripcion_id AS id FROM tenants WHERE id = $1`,
    [e.tenantId]
  );
  if (sus.rows[0]?.id) {
    await pool.query(`UPDATE suscripciones SET estado = 'finalizada' WHERE id = $1`, [
      sus.rows[0].id,
    ]);
    const sinSaldo = await pedir(`/api/app-cliente/mi/asistente/${e.ana.mascota}`, {
      token: e.ana.token,
      cuerpo: { texto: "Una consulta cualquiera sobre su piel" },
    });
    const cs = sinSaldo.cuerpo as { ok?: boolean; motivo?: string } | null;
    assert(
      cs?.ok === false && cs?.motivo === "sin_saldo",
      "sin saldo de IA el asistente no responde",
      cs
    );
    await pool.query(`UPDATE suscripciones SET estado = 'activa' WHERE id = $1`, [sus.rows[0].id]);
  } else {
    // SE DICE, NO SE SALTEA EN SILENCIO. Un tenant de prueba sin
    // suscripción no puede probar esta regla, y callarlo dejaría el
    // conteo de aserciones mintiendo.
    assert(false, "el tenant de prueba no tiene suscripción: no se pudo probar «sin saldo»");
  }
  await pool.query(`UPDATE tenants SET estado_suscripcion = 'activa' WHERE id = $1`, [e.tenantId]);

  // ===================================================================
  // 6. EL PUSH: CONSENTIMIENTO, DEMOSTRACIÓN Y BAJA
  // ===================================================================
  const db = await pool.connect();
  try {
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [e.tenantId]);

    await registrarDispositivo(db, e.tenantId, e.ana.id, {
      endpoint: "https://push.probe.test/ana-1",
      p256dh: "clave-publica-de-prueba",
      auth: "auth-de-prueba",
    });
    const cuantos = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_cli_push_dispositivos
        WHERE tenant_id = $1 AND propietario_id = $2 AND activo`,
      [e.tenantId, e.ana.id]
    );
    assert(cuantos.rows[0].n === "1", "el dispositivo queda registrado");

    // --- El consentimiento manda ------------------------------------
    const conPermiso = await puedeEnviar(db, {
      tenantId: e.tenantId,
      propietarioId: e.ana.id,
      finalidad: "salud",
      tipo: "recordatorio_cita",
      canal: "push",
    });
    assert(conPermiso.puede === true, "con consentimiento, el push está permitido", conPermiso);

    // `grupo` ES `citas`, que es el interruptor que un
    // `recordatorio_cita` consulta. Revocar el grupo equivocado
    // dejaría la aserción pasando por la razón errónea.
    // LA COLUMNA ES `otorgado` (booleano) Y LA LLAVE LLEVA
    // `finalidad`. No hay un `estado` de texto: el consentimiento es
    // sí o no, y el historial de cambios vive en otra tabla.
    // BORRAR E INSERTAR, Y NO `ON CONFLICT`.
    //
    // Esta prueba NO puede depender de qué índice único tiene hoy
    // `crm_consentimientos`: en la base de desarrollo compartida ese
    // índice va y viene según qué rama migró última (ver el comentario
    // de la migración 251 y la sección del informe). Un `ON CONFLICT`
    // acá haría fallar el verificador de la fase 4 por un problema que
    // no es suyo.
    await db.query(
      `DELETE FROM crm_consentimientos
        WHERE tenant_id = $1 AND propietario_id = $2 AND canal = 'push'`,
      [e.tenantId, e.ana.id]
    );
    await db.query(
      `INSERT INTO crm_consentimientos
         (tenant_id, propietario_id, canal, finalidad, grupo, otorgado)
       VALUES ($1,$2,'push','salud','citas',false)`,
      [e.tenantId, e.ana.id]
    );
    const revocado = await puedeEnviar(db, {
      tenantId: e.tenantId,
      propietarioId: e.ana.id,
      finalidad: "salud",
      tipo: "recordatorio_cita",
      canal: "push",
    });
    assert(
      revocado.puede === false,
      "revocado el consentimiento de push, no está permitido",
      revocado.motivo
    );
    await db.query(
      `UPDATE crm_consentimientos SET otorgado = true
        WHERE tenant_id = $1 AND propietario_id = $2 AND canal = 'push'`,
      [e.tenantId, e.ana.id]
    );

    // --- El envío de verdad, con el enviador inyectado --------------
    const intentos: string[] = [];
    usarEnviador(async (s) => {
      intentos.push(s.endpoint);
      return { estado: 201 };
    });
    const envio = await enviarPush(db, e.tenantId, e.ana.id, {
      titulo: "Prueba",
      cuerpo: "Cuerpo de prueba",
    });
    assert(envio.enviados === 1, "el push sale al dispositivo del cliente", envio);
    assert(intentos.length === 1, "y se intentó exactamente una vez");

    // --- 410: el navegador borró la suscripción ---------------------
    usarEnviador(async () => ({ estado: 410 }));
    const ido = await enviarPush(db, e.tenantId, e.ana.id, { titulo: "Prueba", cuerpo: "x" });
    assert(ido.dadosDeBaja === 1, "un 410 da de baja el dispositivo en el acto", ido);
    const vivos = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_cli_push_dispositivos
        WHERE tenant_id = $1 AND propietario_id = $2 AND activo`,
      [e.tenantId, e.ana.id]
    );
    assert(vivos.rows[0].n === "0", "y deja de estar activo");

    // --- La clínica de demostración --------------------------------
    await registrarDispositivo(db, e.tenantId, e.ana.id, {
      endpoint: "https://push.probe.test/ana-2",
      p256dh: "clave-publica-de-prueba",
      auth: "auth-de-prueba",
    });
    await pool.query(`UPDATE tenants SET es_demostracion = true WHERE id = $1`, [e.tenantId]);
    usarEnviador(async () => ({ estado: 201 }));
    const enDemo = await enviarPush(db, e.tenantId, e.ana.id, { titulo: "Prueba", cuerpo: "x" });
    assert(
      enDemo.enviados === 0 && (enDemo.motivo ?? "").includes("demostración"),
      "en una clínica de demostración el push NO sale",
      enDemo
    );

    // Salvo a un cliente de la lista de prueba, que es lo que permite
    // mostrar la app en una demo.
    await pool.query(
      `INSERT INTO app_cli_correos_prueba (email) VALUES ($1) ON CONFLICT DO NOTHING`,
      [e.ana.email]
    );
    const enDemoPermitido = await enviarPush(db, e.tenantId, e.ana.id, {
      titulo: "Prueba",
      cuerpo: "x",
    });
    assert(
      enDemoPermitido.enviados === 1,
      "pero sí sale al cliente de prueba de la demo",
      enDemoPermitido
    );
    await pool.query(`UPDATE tenants SET es_demostracion = false WHERE id = $1`, [e.tenantId]);
  } finally {
    usarEnviador(null);
    db.release();
  }

  // ===================================================================
  // 7. LOS AVISOS: SOLO LOS QUE SALIERON, Y SOLO LOS SUYOS
  // ===================================================================
  await pool.query(
    `INSERT INTO notificaciones
       (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, asunto, contenido, estado)
     VALUES ($1,'recordatorio_cita','propietario',$2,$3,'Su cita','Le recordamos su cita','enviada'),
            ($1,'recordatorio_cita','propietario',$2,$3,'Bloqueada','No salió','fallida'),
            ($1,'recordatorio_cita','propietario',$4,$5,'De Beto','No es de Ana','enviada')`,
    [e.tenantId, e.ana.id, e.ana.mascota, e.beto.id, e.beto.mascota]
  );
  const avisos = await pedir(`/api/app-cliente/mi/avisos`, { token: e.ana.token });
  const lista = (avisos.cuerpo as { avisos?: Array<{ titulo: string }> } | null)?.avisos ?? [];
  assert(lista.length === 1, "Ana ve un solo aviso", lista.map((x) => x.titulo));
  assert(lista[0]?.titulo === "Su cita", "el que salió de verdad");
  assert(
    !lista.some((x) => x.titulo === "Bloqueada"),
    "y NO el que no salió (estado fallida): el cliente no recibió nada"
  );
  assert(!lista.some((x) => x.titulo === "De Beto"), "ni el de otro cliente");

  const sinLeerAntes = await pedir(`/api/app-cliente/mi/avisos/sin-leer`, { token: e.ana.token });
  assert(
    (sinLeerAntes.cuerpo as { sinLeer?: number } | null)?.sinLeer === 1,
    "el punto de la campana cuenta 1"
  );
  await pedir(`/api/app-cliente/mi/avisos/leidos`, {
    token: e.ana.token,
    cuerpo: { avisoId: null },
  });
  const sinLeerDespues = await pedir(`/api/app-cliente/mi/avisos/sin-leer`, { token: e.ana.token });
  assert(
    (sinLeerDespues.cuerpo as { sinLeer?: number } | null)?.sinLeer === 0,
    "y «marcar todo» lo baja a 0"
  );

  // Marcar un aviso ajeno no hace nada: el `destinatario_id` está en el
  // WHERE, así que no hay id que sirva para tocar lo de otro.
  const deBeto = await pool.query<{ id: string }>(
    `SELECT id FROM notificaciones WHERE tenant_id = $1 AND destinatario_id = $2`,
    [e.tenantId, e.beto.id]
  );
  await pedir(`/api/app-cliente/mi/avisos/leidos`, {
    token: e.ana.token,
    cuerpo: { avisoId: deBeto.rows[0].id },
  });
  const betoSigue = await pool.query<{ leida: boolean }>(
    `SELECT leida FROM notificaciones WHERE id = $1`,
    [deBeto.rows[0].id]
  );
  assert(
    betoSigue.rows[0].leida === false,
    "y Ana no puede marcar como leído el aviso de Beto"
  );

  // ===================================================================
  // 8. INVITE A UN AMIGO
  // ===================================================================
  await pool.query(
    `INSERT INTO fid_referidos_config
       (tenant_id, activo, beneficio_refiere, beneficio_referido, dias_para_calificar,
        beneficio_vence_dias, tope_anual, rechazar_mismo_contacto)
     VALUES ($1, true, '{"tipo":"credito","monto":10000}'::jsonb,
             '{"tipo":"descuento","porcentaje":20}'::jsonb, 90, 180, 10, true)
     ON CONFLICT (tenant_id) DO UPDATE SET activo = true`,
    [e.tenantId]
  );
  const inv = await pedir(`/api/app-cliente/mi/invitar`, { token: e.ana.token });
  const ci = inv.cuerpo as {
    activo?: boolean;
    codigo?: string;
    ganaQuienInvita?: string;
    ganaElInvitado?: string;
  } | null;
  assert(ci?.activo === true, "el programa de referidos sale activo");
  assert(typeof ci?.codigo === "string" && ci.codigo.length > 3, "con el código del cliente", ci?.codigo);
  assert(
    (ci?.ganaQuienInvita ?? "").includes("10"),
    "y lo que gana quien invita, dicho por el programa",
    ci?.ganaQuienInvita
  );
  assert(
    (ci?.ganaElInvitado ?? "").includes("20"),
    "y lo que gana el invitado",
    ci?.ganaElInvitado
  );

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
