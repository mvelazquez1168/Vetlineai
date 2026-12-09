// Verificador: LA APP DEL CLIENTE, FASE 2 — después de la visita.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_app_cliente_fase2.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LAS SEIS COSAS QUE EL PUNTO 8 DEL PROMPT PIDE PROBAR
// ---------------------------------------------------------------------
//
//   1. nada en borrador o retenido llega a la API del cliente;
//   2. retirar lo oculta;
//   3. ninguna nota interna sale;
//   4. «Peor» crea la tarea urgente;
//   5. los recordatorios de dosis respetan el consentimiento y el
//      bloqueo de las clínicas de demostración;
//   6. un cliente no ve recetas ni resultados de otro.
//
// ---------------------------------------------------------------------
// POR QUÉ EL LADO DEL CLIENTE ES POR HTTP Y EL DE LA CLÍNICA NO
// ---------------------------------------------------------------------
//
// Las seis afirmaciones son sobre LO QUE EL CLIENTE PUEDE VER, y eso se
// prueba con una URL y un token: cambiar un id, pedir algo que está en
// borrador, buscar la nota interna en el texto de la respuesta. Llamando
// a los módulos por dentro se saltearía justo la capa que decide.
//
// El lado de la clínica —publicar, retirar, retener— se ejerce llamando
// a `appCliente/publicaciones.ts`, y no por su ruta, porque esa ruta
// está detrás de Keycloak: para empujarla haría falta un usuario real
// del realm con su contraseña, que es lo que hace
// `verificar_roles_por_http.ts`. Acá eso no agregaría nada: lo que se
// está probando no es quién puede publicar, es qué ve el cliente DESPUÉS
// de que alguien publicó. El estado que la ruta escribe es el mismo que
// escribe el módulo, porque la ruta llama al módulo.
//
// ---------------------------------------------------------------------
// LOS DATOS SE ARMAN ACÁ Y SE BORRAN ACÁ
// ---------------------------------------------------------------------
//
// Dos clínicas (una normal y una de demostración) con dos clientes en la
// primera, porque la mitad de las aserciones son sobre lo que NO se
// puede ver. Reusar la clínica de demostración de verdad haría que el
// verificador dependa de lo que alguien más dejó en ella.

import { createHash } from "crypto";
import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { almacenamientoPrivado } from "../almacenamiento";
import { publicar, retener, retirar, TipoPublicable } from "../appCliente/publicaciones";
import { prepararDocumento } from "../appCliente/documentos";
import { prepararResultado } from "../appCliente/resultados";
import { recordarDosisDeHoy } from "../jobs/appCliente.job";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-appcli2";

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
  texto: string;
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
  return { estado: r.status, cuerpo, texto };
}

function listaDe(r: Respuesta, campo: string): unknown[] {
  const c = r.cuerpo as Record<string, unknown> | null;
  const v = c ? c[campo] : null;
  return Array.isArray(v) ? v : [];
}

// ---------------------------------------------------------------------
// EL ESCENARIO
// ---------------------------------------------------------------------

interface Clinica {
  tenantId: string;
  slug: string;
  medicoId: string;
}

/** Todo lo que una visita deja detrás, para poder publicarlo y mirarlo. */
interface Visita {
  atencionId: string;
  informeId: string;
  recetaId: string;
  horarioId: string;
  archivoId: string;
  interpretacionIds: string[];
  seguimientoId: string;
}

async function limpiar() {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const fila of t.rows) {
    // Los archivos del almacenamiento no se van con el tenant: son
    // bytes en un disco (o en un bucket) y nadie los borra en cascada.
    const archivos = await pool.query<{ url: string }>(
      `SELECT ar.url FROM archivos ar
         JOIN pacientes pa ON pa.id = ar.paciente_id
        WHERE pa.tenant_id = $1`,
      [fila.id]
    );
    for (const a of archivos.rows) {
      await almacenamientoPrivado
        .eliminar(a.url.replace(/^\/uploads\//, ""))
        .catch(() => undefined);
    }
  }
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function crearClinica(sufijo: string, demostracion: boolean): Promise<Clinica> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, telefono, pais_codigo, zona_horaria,
                          es_demostracion)
     VALUES ($1,'activa',$2,'2222-3333','CR','America/Costa_Rica',$3)
     RETURNING id, slug`,
    [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`, demostracion]
  );
  const tenantId = t.rows[0].id;
  for (const m of ["expediente", "app_cliente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  // LA FRANJA HORARIA, ABIERTA DE PAR EN PAR. `puedeEnviar` frena los
  // envíos fuera de 08:00–20:00, y este verificador tiene que dar el
  // mismo resultado a las tres de la mañana: si la franja quedara en su
  // valor por defecto, la aserción «al cliente que no dijo nada SÍ le
  // sale» fallaría por la hora y no por el código.
  await pool.query(
    `INSERT INTO crm_politicas (tenant_id, hora_desde, hora_hasta)
     VALUES ($1, '00:00', '23:59')
     ON CONFLICT (tenant_id) DO UPDATE SET hora_desde = '00:00', hora_hasta = '23:59'`,
    [tenantId]
  );
  const p = await pool.query<{ id: string }>(
    `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico,
                           colegiatura, estado)
     VALUES ($1, 'Dra. Probe', $2, 'n/a', false, true, 'MV-PROBE', 'activo')
     RETURNING id`,
    [tenantId, `${PREFIJO}-medica-${sufijo}@probe.test`]
  );
  return { tenantId, slug: t.rows[0].slug, medicoId: p.rows[0].id };
}

async function crearCliente(tenantId: string, nombre: string, email: string): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO propietarios (tenant_id, nombre, email, telefono) VALUES ($1,$2,$3,'8888-8888')
     RETURNING id`,
    [tenantId, nombre, email]
  );
  return r.rows[0].id;
}

async function crearMascota(
  tenantId: string,
  propietarioId: string,
  nombre: string
): Promise<string> {
  const numero = (
    await pool.query<{ n: number }>(
      `UPDATE tenants SET paciente_expediente_ultimo_numero =
         COALESCE(paciente_expediente_ultimo_numero, 0) + 1
       WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
      [tenantId]
    )
  ).rows[0].n;
  const p = await pool.query<{ id: string }>(
    `INSERT INTO pacientes
       (tenant_id, propietario_id, nombre, especie, raza, sexo, fecha_nacimiento,
        numero_expediente, estado)
     VALUES ($1,$2,$3,'Canino','Mestizo','macho', current_date - interval '4 years',
             $4,'activo')
     RETURNING id`,
    [tenantId, propietarioId, nombre, numero]
  );
  return p.rows[0].id;
}

/**
 * Una visita cerrada con TODO lo que la fase 2 publica, en borrador.
 *
 * Todo nace en borrador a propósito: el primer bloque de aserciones es
 * que nada de esto llega al cliente antes de que alguien lo publique, y
 * ese es el estado en el que `cerrarAtencion` lo deja de verdad.
 */
async function sembrarVisita(
  clinica: Clinica,
  propietarioId: string,
  pacienteId: string,
  paciente: string
): Promise<Visita> {
  const atencion = await pool.query<{ id: string }>(
    // `origen_sistema` y no una cita: el CHECK `atencion_tiene_cita_o_origen`
    // (migración 231) exige uno de los dos, y este verificador no tiene
    // una cita en la agenda. Marcarla como traída de afuera es, además,
    // lo verdadero.
    `INSERT INTO atenciones
       (tenant_id, paciente_id, medico_id, estado, tipo_consulta, motivo_consulta,
        evaluacion, creado_en, cerrada_en, control_fecha, origen_sistema, origen_id)
     VALUES ($1,$2,$3,'cerrada','consulta','Se rasca la oreja.',
             'Otitis externa derecha.', now() - interval '2 days',
             now() - interval '2 days', current_date + 7, 'probe', $4)
     RETURNING id`,
    [clinica.tenantId, pacienteId, clinica.medicoId, `visita-${pacienteId.slice(0, 8)}`]
  );
  const atencionId = atencion.rows[0].id;

  const informe = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_informes
       (tenant_id, atencion_id, paciente_id, que_encontramos, que_hacemos, cuando_llamar,
        proximo_control, generado_con_ia, revisado_por, revisado_nombre)
     VALUES ($1,$2,$3,$4,'Gotas diez días.','Si el oído sangra.','Control en una semana.',
             false,$5,'Dra. Probe')
     RETURNING id`,
    [
      clinica.tenantId,
      atencionId,
      pacienteId,
      `${paciente} tiene una inflamación leve en el oído derecho.`,
      clinica.medicoId,
    ]
  );
  const informeId = informe.rows[0].id;
  await pool.query(
    `INSERT INTO app_cli_publicaciones
       (tenant_id, tipo, referencia_id, paciente_id, propietario_id, estado)
     VALUES ($1,'informe',$2,$3,$4,'borrador')
     ON CONFLICT (tenant_id, tipo, referencia_id) DO NOTHING`,
    [clinica.tenantId, informeId, pacienteId, propietarioId]
  );

  // LA RECETA, con el recordatorio ENCENDIDO: el bloque de los
  // recordatorios de dosis necesita que el job tenga algo que mandar.
  const receta = await pool.query<{ id: string }>(
    `INSERT INTO recetas
       (tenant_id, paciente_id, medico_id, atencion_id, estado, emitido_en, firmada_en,
        firmada_por, instrucciones_propietario, recordar_dosis)
     VALUES ($1,$2,$3,$4,'emitida', current_date - 2, current_date - 2, $3,
             'Con comida.', true)
     RETURNING id`,
    [clinica.tenantId, pacienteId, clinica.medicoId, atencionId]
  );
  const recetaId = receta.rows[0].id;
  const item = await pool.query<{ id: string }>(
    `INSERT INTO receta_items
       (receta_id, medicamento_id, nombre_impreso, dosis, via_administracion, frecuencia,
        duracion_cantidad, duracion_unidad, orden, texto_libre)
     VALUES ($1, NULL, 'Meloxicam 1,5 mg/ml', '3 ml', 'oral', 'cada 24 horas', 7, 'dias', 0,
             'Meloxicam 1,5 mg/ml')
     RETURNING id`,
    [recetaId]
  );
  const horario = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_dosis_horarios (tenant_id, receta_item_id, hora, orden)
     VALUES ($1,$2,'09:00',0) RETURNING id`,
    [clinica.tenantId, item.rows[0].id]
  );

  // EL DOCUMENTO. Los bytes se guardan de verdad: una de las aserciones
  // es que el cliente PUEDE bajar el suyo, y sin el archivo detrás la
  // ruta devolvería 404 por una razón que no es la que se mide.
  const claveDelArchivo = `pacientes/${clinica.tenantId}/${pacienteId}/probe-guia.txt`;
  const contenido = Buffer.from("CUIDADOS EN CASA\n\nLimpie el oído con una gasa.\n", "utf8");
  await almacenamientoPrivado.guardar(claveDelArchivo, contenido, "text/plain; charset=utf-8");
  const archivo = await pool.query<{ id: string }>(
    `INSERT INTO archivos
       (paciente_id, atencion_id, nombre_archivo, tipo, url, tipo_documento, descripcion,
        fecha_documento, es_externo, subido_por_persona_id, tamano_bytes)
     VALUES ($1,$2,'Cuidados en casa.txt','text/plain',$3,'Guía','Guía de limpieza.',
             current_date - 2, false, $4, $5)
     RETURNING id`,
    [pacienteId, atencionId, `/uploads/${claveDelArchivo}`, clinica.medicoId, contenido.length]
  );
  const archivoId = archivo.rows[0].id;
  await conAlcanceTenant(clinica.tenantId, (db) =>
    prepararDocumento(db, clinica.tenantId, archivoId)
  );

  // DOS ANÁLISIS, para que la evolución tenga dos puntos.
  const interpretacionIds: string[] = [];
  for (const e of [
    { dias: 400, alt: 95 },
    { dias: 3, alt: 108 },
  ]) {
    const estudio = await pool.query<{ id: string }>(
      `INSERT INTO exp_estudios_lab
         (tenant_id, paciente_id, tipo_estudio, estado, es_externo, laboratorio,
          fecha_solicitud, fecha_resultado, solicitado_por)
       VALUES ($1,$2,'Hemograma y química','resultado_recibido',false,'Laboratorio',
               current_date - $3::int, current_date - $3::int, $4)
       RETURNING id`,
      [clinica.tenantId, pacienteId, e.dias, clinica.medicoId]
    );
    await pool.query(
      `INSERT INTO exp_lab_resultados
         (tenant_id, estudio_id, analito_texto, valor, unidad, ref_min, ref_max, bandera, orden)
       VALUES ($1,$2,'ALT (hígado)',$3,'U/L',10,100,$4,0)`,
      [clinica.tenantId, estudio.rows[0].id, e.alt, e.alt > 100 ? "alto" : null]
    );
    const interp = await pool.query<{ id: string }>(
      `INSERT INTO exp_lab_interpretaciones
         (tenant_id, estudio_id, paciente_id, pedida_por, modelo, prompt_usado, texto,
          revisada_en, revisada_por, explicacion_cliente)
       VALUES ($1,$2,$3,$4,'siembra','(verificador)','ALT en el límite superior.',
               now(), $4, 'Todo está dentro de lo normal para su edad.')
       RETURNING id`,
      [clinica.tenantId, estudio.rows[0].id, pacienteId, clinica.medicoId]
    );
    interpretacionIds.push(interp.rows[0].id);
    await conAlcanceTenant(clinica.tenantId, (db) =>
      prepararResultado(db, clinica.tenantId, interp.rows[0].id)
    );
  }

  // EL SEGUIMIENTO, ya avisado y sin contestar.
  const seg = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_seguimientos
       (tenant_id, atencion_id, paciente_id, propietario_id, pedir_en, avisado_en)
     VALUES ($1,$2,$3,$4, current_date - 1, now())
     RETURNING id`,
    [clinica.tenantId, atencionId, pacienteId, propietarioId]
  );

  return {
    atencionId,
    informeId,
    recetaId,
    horarioId: horario.rows[0].id,
    archivoId,
    interpretacionIds,
    seguimientoId: seg.rows[0].id,
  };
}

function conLaClinica<T>(clinica: Clinica, fn: (db: PoolClient) => Promise<T>): Promise<T> {
  return conAlcanceTenant(clinica.tenantId, fn);
}

async function entrar(clinica: Clinica, email: string): Promise<string | null> {
  // Igual que en la fase 1: el código se pide por HTTP para que el
  // camino real se ejercite, y después se pisa el hash con uno conocido
  // desde la base. El código no se guarda —se guarda su SHA-256— y no
  // hay ninguna puerta trasera que lo devuelva.
  await pedir(`/api/app-cliente/publico/clinica/${clinica.slug}/codigo`, { cuerpo: { email } });
  await pool.query(
    `UPDATE app_cli_codigos SET codigo_hash = $3, intentos = 0, bloqueado_en = NULL
      WHERE id = (SELECT id FROM app_cli_codigos
                   WHERE tenant_id = $1 AND email = $2
                   ORDER BY creado_en DESC LIMIT 1)`,
    [
      clinica.tenantId,
      email.toLowerCase(),
      createHash("sha256").update("123456", "utf8").digest("hex"),
    ]
  );
  const r = await pedir(`/api/app-cliente/publico/clinica/${clinica.slug}/entrar`, {
    cuerpo: { email, codigo: "123456" },
  });
  return (r.cuerpo as { token?: string } | null)?.token ?? null;
}

// ---------------------------------------------------------------------

async function main() {
  exigirEntornoDeDesarrollo("verificar_app_cliente_fase2");
  await limpiar();

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(
      `[FALLO] El backend no responde en ${API}. Este verificador llama por HTTP: levántelo primero.`
    );
    process.exit(1);
  }

  const clinica = await crearClinica("a", false);
  const demo = await crearClinica("demo", true);

  const emailAna = `${PREFIJO}-ana@probe.test`;
  const emailBeto = `${PREFIJO}-beto@probe.test`;
  const emailCarla = `${PREFIJO}-carla@probe.test`;

  const ana = await crearCliente(clinica.tenantId, "Ana Probe", emailAna);
  const beto = await crearCliente(clinica.tenantId, "Beto Probe", emailBeto);
  const carla = await crearCliente(demo.tenantId, "Carla Probe", emailCarla);

  const toby = await crearMascota(clinica.tenantId, ana, "Toby");
  const kira = await crearMascota(clinica.tenantId, beto, "Kira");
  const nube = await crearMascota(demo.tenantId, carla, "Nube");

  const visitaDeToby = await sembrarVisita(clinica, ana, toby, "Toby");
  const visitaDeKira = await sembrarVisita(clinica, beto, kira, "Kira");
  const visitaDeNube = await sembrarVisita(demo, carla, nube, "Nube");

  const tokenAna = await entrar(clinica, emailAna);
  const tokenBeto = await entrar(clinica, emailBeto);
  assert(tokenAna !== null && tokenBeto !== null, "los dos clientes entran a la app");
  if (!tokenAna || !tokenBeto) {
    console.log("Sin sesión no se puede seguir.");
    await limpiar();
    process.exit(1);
  }

  const ALT = encodeURIComponent("ALT (hígado)");

  // ===================================================================
  console.log("\n=== 1. Nada en borrador llega a la API del cliente ===");
  // ===================================================================

  const visitasEnBorrador = await pedir(`/api/app-cliente/mi/mascotas/${toby}/visitas`, {
    token: tokenAna,
  });
  assert(
    listaDe(visitasEnBorrador, "visitas").length === 0,
    "la visita con su informe en borrador NO aparece en la lista de visitas",
    listaDe(visitasEnBorrador, "visitas").length
  );

  const informeEnBorrador = await pedir(`/api/app-cliente/mi/informes/${visitaDeToby.informeId}`, {
    token: tokenAna,
  });
  assert(
    informeEnBorrador.estado === 404,
    "y pedir el informe por su id directo devuelve 404",
    informeEnBorrador.estado
  );

  const docsEnBorrador = await pedir(`/api/app-cliente/mi/mascotas/${toby}/documentos`, {
    token: tokenAna,
  });
  assert(listaDe(docsEnBorrador, "documentos").length === 0, "el documento en borrador NO aparece");
  const archivoEnBorrador = await pedir(
    `/api/app-cliente/mi/documentos/${visitaDeToby.archivoId}/archivo`,
    { token: tokenAna }
  );
  assert(
    archivoEnBorrador.estado === 404,
    "y bajarlo por su id devuelve 404",
    archivoEnBorrador.estado
  );

  const resEnBorrador = await pedir(`/api/app-cliente/mi/mascotas/${toby}/resultados`, {
    token: tokenAna,
  });
  assert(
    listaDe(resEnBorrador, "resultados").length === 0,
    "los resultados en borrador NO aparecen"
  );
  const evoEnBorrador = await pedir(
    `/api/app-cliente/mi/mascotas/${toby}/evolucion?analito=${ALT}`,
    { token: tokenAna }
  );
  assert(
    evoEnBorrador.estado === 404,
    "y la evolución tampoco se arma con resultados sin publicar",
    evoEnBorrador.estado
  );

  // LA RECETA NO ES UNA PIEZA PUBLICABLE y se cuela igual por la misma
  // puerta: `recetasDelCliente` exige que el informe de SU atención esté
  // publicado. Sin eso, el cliente leería el tratamiento antes de que el
  // médico terminara de revisar lo que le va a contar.
  const recetaEnBorrador = await pedir(`/api/app-cliente/mi/mascotas/${toby}/recetas`, {
    token: tokenAna,
  });
  assert(
    listaDe(recetaEnBorrador, "recetas").length === 0,
    "la receta NO se ve mientras el informe de su visita está en borrador"
  );
  const dosisEnBorrador = await pedir(`/api/app-cliente/mi/dosis-de-hoy`, { token: tokenAna });
  assert(listaDe(dosisEnBorrador, "dosis").length === 0, "y no hay ninguna dosis para hoy");

  const inicioEnBorrador = await pedir(`/api/app-cliente/mi/inicio`, { token: tokenAna });
  assert(
    listaDe(inicioEnBorrador, "loProximo").length === 0,
    "Inicio no anuncia nada: «lo próximo» está vacío"
  );

  // ===================================================================
  console.log("\n=== 2. Publicado sí se ve ===");
  // ===================================================================

  await conLaClinica(clinica, async (db) => {
    await publicar(db, clinica.tenantId, "informe", visitaDeToby.informeId, clinica.medicoId);
    await publicar(db, clinica.tenantId, "documento", visitaDeToby.archivoId, clinica.medicoId);
    for (const i of visitaDeToby.interpretacionIds) {
      await publicar(db, clinica.tenantId, "resultado", i, clinica.medicoId);
    }
    // Lo de Kira también, para que las aserciones de aislamiento del
    // bloque 7 midan el filtro por cliente y no el filtro por
    // publicación: si lo de Kira estuviera en borrador, Ana no lo vería
    // por la razón equivocada.
    await publicar(db, clinica.tenantId, "informe", visitaDeKira.informeId, clinica.medicoId);
    await publicar(db, clinica.tenantId, "documento", visitaDeKira.archivoId, clinica.medicoId);
    for (const i of visitaDeKira.interpretacionIds) {
      await publicar(db, clinica.tenantId, "resultado", i, clinica.medicoId);
    }
  });

  const visitas = await pedir(`/api/app-cliente/mi/mascotas/${toby}/visitas`, { token: tokenAna });
  assert(listaDe(visitas, "visitas").length === 1, "publicado el informe, la visita aparece");
  const informe = await pedir(`/api/app-cliente/mi/informes/${visitaDeToby.informeId}`, {
    token: tokenAna,
  });
  assert(informe.estado === 200, "y el informe se puede abrir", informe.estado);

  // «YA ESTÁ AGENDADO» SOLO SI LO ESTÁ. El informe trae `controlFecha`
  // y la pantalla la muestra con esa frase: si saliera de la fecha que
  // el médico RECOMENDÓ —que es lo que primero hizo— le estaría
  // diciendo al cliente que lo esperan un día en que nadie lo espera.
  assert(
    (informe.cuerpo as { informe?: { controlFecha?: string | null } })?.informe?.controlFecha ===
      null,
    "sin cita en la agenda, el informe NO dice que el control esté agendado",
    (informe.cuerpo as { informe?: { controlFecha?: string | null } })?.informe?.controlFecha
  );
  await pool.query(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, estado, motivo_consulta)
     VALUES ($1,$2,$3, current_date + 7, '09:00','09:30',30,'programada','Control de oído')`,
    [clinica.tenantId, toby, clinica.medicoId]
  );
  const conCita = await pedir(`/api/app-cliente/mi/informes/${visitaDeToby.informeId}`, {
    token: tokenAna,
  });
  assert(
    (conCita.cuerpo as { informe?: { controlFecha?: string | null } })?.informe?.controlFecha !==
      null,
    "y con la cita puesta en la agenda, sí la muestra"
  );

  const docs = await pedir(`/api/app-cliente/mi/mascotas/${toby}/documentos`, { token: tokenAna });
  assert(listaDe(docs, "documentos").length === 1, "el documento publicado aparece");
  const archivo = await pedir(`/api/app-cliente/mi/documentos/${visitaDeToby.archivoId}/archivo`, {
    token: tokenAna,
  });
  assert(archivo.estado === 200, "y se puede bajar", archivo.estado);

  const resultados = await pedir(`/api/app-cliente/mi/mascotas/${toby}/resultados`, {
    token: tokenAna,
  });
  assert(
    listaDe(resultados, "resultados").length === 2,
    "los dos resultados publicados aparecen",
    listaDe(resultados, "resultados").length
  );
  // EL ÚLTIMO ANÁLISIS, ARRIBA. Los dos se publicaron en la misma
  // instrucción, así que tienen el mismo `publicado_en`: sin un orden
  // por la fecha del estudio, cuál sale primero lo decide el
  // planificador. Se veía en la pantalla, con el hemograma del año
  // pasado encima del de esta semana.
  const fechas = (resultados.cuerpo as { resultados: Array<{ fecha: string }> }).resultados.map(
    (r) => r.fecha
  );
  assert(
    fechas.length === 2 && fechas[0] > fechas[1],
    "y el más reciente va primero, por la fecha del estudio",
    fechas.join(" | ")
  );

  const evolucion = await pedir(`/api/app-cliente/mi/mascotas/${toby}/evolucion?analito=${ALT}`, {
    token: tokenAna,
  });
  assert(evolucion.estado === 200, "y la evolución tiene sus dos puntos", evolucion.estado);

  const recetas = await pedir(`/api/app-cliente/mi/mascotas/${toby}/recetas`, { token: tokenAna });
  assert(listaDe(recetas, "recetas").length === 1, "con el informe publicado, la receta se ve");
  const dosis = await pedir(`/api/app-cliente/mi/dosis-de-hoy`, { token: tokenAna });
  assert(listaDe(dosis, "dosis").length === 1, "y la dosis de hoy está en la lista");

  // ===================================================================
  console.log("\n=== 3. Retener oculta, y retirar también ===");
  // ===================================================================

  const NOTA = "OJO: hay que corregir el párrafo de la dosis antes de mostrarlo.";
  await conLaClinica(clinica, (db) =>
    retener(db, clinica.tenantId, "documento", visitaDeToby.archivoId, clinica.medicoId, NOTA)
  );
  const docsRetenido = await pedir(`/api/app-cliente/mi/mascotas/${toby}/documentos`, {
    token: tokenAna,
  });
  assert(
    listaDe(docsRetenido, "documentos").length === 0,
    "retenido, el documento deja de verse"
  );
  const archivoRetenido = await pedir(
    `/api/app-cliente/mi/documentos/${visitaDeToby.archivoId}/archivo`,
    { token: tokenAna }
  );
  assert(archivoRetenido.estado === 404, "y tampoco se puede bajar", archivoRetenido.estado);

  await conLaClinica(clinica, (db) =>
    retirar(db, clinica.tenantId, "informe", visitaDeToby.informeId, clinica.medicoId)
  );
  const visitasRetirado = await pedir(`/api/app-cliente/mi/mascotas/${toby}/visitas`, {
    token: tokenAna,
  });
  assert(
    listaDe(visitasRetirado, "visitas").length === 0,
    "retirado el informe, la visita desaparece de la lista"
  );
  const informeRetirado = await pedir(`/api/app-cliente/mi/informes/${visitaDeToby.informeId}`, {
    token: tokenAna,
  });
  assert(
    informeRetirado.estado === 404,
    "y el enlace directo que el cliente ya tenía deja de servir",
    informeRetirado.estado
  );
  // Y SE ARRASTRA LO QUE DEPENDÍA DE ÉL: la receta se veía porque el
  // informe estaba publicado, así que retirarlo la vuelve a esconder.
  const recetaRetirada = await pedir(`/api/app-cliente/mi/mascotas/${toby}/recetas`, {
    token: tokenAna,
  });
  assert(
    listaDe(recetaRetirada, "recetas").length === 0,
    "y la receta de esa visita vuelve a esconderse con él"
  );

  // Se republican los dos para los bloques que siguen.
  await conLaClinica(clinica, async (db) => {
    await publicar(db, clinica.tenantId, "informe", visitaDeToby.informeId, clinica.medicoId);
    await publicar(db, clinica.tenantId, "documento", visitaDeToby.archivoId, clinica.medicoId);
  });
  const vueltas = await pedir(`/api/app-cliente/mi/mascotas/${toby}/visitas`, { token: tokenAna });
  assert(listaDe(vueltas, "visitas").length === 1, "republicado, vuelve a verse");

  // ===================================================================
  console.log("\n=== 4. Ninguna nota interna sale ===");
  // ===================================================================

  // La nota del documento siguió guardada cuando se lo republicó: es un
  // apunte de la clínica sobre esa pieza, no un estado.
  const notaGuardada = await pool.query<{ nota_interna: string | null }>(
    `SELECT nota_interna FROM app_cli_publicaciones
      WHERE tenant_id = $1 AND tipo = 'documento' AND referencia_id = $2`,
    [clinica.tenantId, visitaDeToby.archivoId]
  );
  assert(
    notaGuardada.rows[0]?.nota_interna === NOTA,
    "la nota interna sigue guardada del lado de la clínica"
  );
  // Y a las otras dos piezas se les pone una, para mirar las tres.
  for (const [tipo, ref] of [
    ["informe", visitaDeToby.informeId],
    ["resultado", visitaDeToby.interpretacionIds[0]],
  ] as Array<[TipoPublicable, string]>) {
    await pool.query(
      `UPDATE app_cli_publicaciones SET nota_interna = $3
        WHERE tenant_id = $1 AND tipo = $2 AND referencia_id = $4`,
      [clinica.tenantId, tipo, NOTA, ref]
    );
  }

  const CUERPOS = [
    `/api/app-cliente/mi/inicio`,
    `/api/app-cliente/mi/mascotas/${toby}`,
    `/api/app-cliente/mi/mascotas/${toby}/visitas`,
    `/api/app-cliente/mi/informes/${visitaDeToby.informeId}`,
    `/api/app-cliente/mi/mascotas/${toby}/documentos`,
    `/api/app-cliente/mi/mascotas/${toby}/resultados`,
    `/api/app-cliente/mi/mascotas/${toby}/recetas`,
    `/api/app-cliente/mi/dosis-de-hoy`,
    `/api/app-cliente/mi/seguimientos`,
  ];
  for (const ruta of CUERPOS) {
    const r = await pedir(ruta, { token: tokenAna });
    assert(
      !r.texto.includes("OJO") && !r.texto.includes("notaInterna"),
      `la nota interna no viaja en ${ruta.replace("/api/app-cliente/mi", "")}`
    );
  }
  // Y tampoco el texto clínico que no es para el cliente: la evaluación
  // del médico está en la misma atención de la que sale el informe.
  const conInforme = await pedir(`/api/app-cliente/mi/informes/${visitaDeToby.informeId}`, {
    token: tokenAna,
  });
  assert(
    !conInforme.texto.includes("Otitis externa derecha"),
    "ni la evaluación clínica de la atención, que viaja en la misma fila"
  );

  // ===================================================================
  console.log("\n=== 5. «Peor» crea la tarea urgente ===");
  // ===================================================================

  const peor = await pedir(
    `/api/app-cliente/mi/seguimientos/${visitaDeToby.seguimientoId}/responder`,
    { token: tokenAna, cuerpo: { respuesta: "peor", nota: "Sigue sacudiendo la cabeza." } }
  );
  assert(peor.estado === 200, "el cliente contesta «peor»", peor.estado);
  assert(
    (peor.cuerpo as { esUrgente?: boolean })?.esUrgente === true,
    "y la respuesta dice que es urgente"
  );
  assert(
    (peor.cuerpo as { telefonoClinica?: string })?.telefonoClinica === "2222-3333",
    "con el teléfono de la clínica para que la app lo muestre"
  );

  const tarea = await pool.query<{
    titulo: string;
    detalle: string;
    estado: string;
    responsable_id: string | null;
  }>(
    `SELECT t.titulo, t.detalle, t.estado, t.responsable_id
       FROM crm_tareas t
       JOIN app_cli_seguimientos s ON s.tarea_id = t.id
      WHERE s.id = $1`,
    [visitaDeToby.seguimientoId]
  );
  assert(tarea.rows.length === 1, "y queda UNA tarea en la bandeja de la clínica");
  assert(
    tarea.rows[0]?.titulo === "URGENTE: Toby está peor",
    "con el nombre de la mascota en el título",
    tarea.rows[0]?.titulo
  );
  assert(
    tarea.rows[0]?.detalle.includes("Sigue sacudiendo la cabeza."),
    "y lo que el cliente escribió en el detalle"
  );
  assert(tarea.rows[0]?.responsable_id === clinica.medicoId, "asignada a la médica que atendió");
  assert(tarea.rows[0]?.estado === "abierta", "y abierta", tarea.rows[0]?.estado);

  const interaccion = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_interacciones
      WHERE tipo = 'seguimiento_respondido' AND origen_id = $1`,
    [visitaDeToby.seguimientoId]
  );
  assert(
    interaccion.rows[0].n === "1",
    "y el hecho queda en la línea de tiempo del paciente",
    interaccion.rows[0].n
  );

  const otraVez = await pedir(
    `/api/app-cliente/mi/seguimientos/${visitaDeToby.seguimientoId}/responder`,
    { token: tokenAna, cuerpo: { respuesta: "peor" } }
  );
  assert(otraVez.estado === 409, "contestar dos veces no abre una segunda tarea", otraVez.estado);

  // «MEJOR» NO ABRE NADA. Es la mitad que importa de esta regla: si
  // cualquier respuesta creara una tarea, la bandeja se llenaría de
  // avisos de mascotas que están bien.
  const mejor = await pedir(
    `/api/app-cliente/mi/seguimientos/${visitaDeKira.seguimientoId}/responder`,
    { token: tokenBeto, cuerpo: { respuesta: "mejor" } }
  );
  assert(mejor.estado === 200, "otro cliente contesta «mejor»", mejor.estado);
  assert((mejor.cuerpo as { esUrgente?: boolean })?.esUrgente === false, "y eso NO es urgente");
  const sinTarea = await pool.query<{ tarea_id: string | null }>(
    `SELECT tarea_id FROM app_cli_seguimientos WHERE id = $1`,
    [visitaDeKira.seguimientoId]
  );
  assert(sinTarea.rows[0]?.tarea_id === null, "no se abrió ninguna tarea por un «mejor»");

  // ===================================================================
  console.log("\n=== 6. Los recordatorios de dosis: consentimiento y demostración ===");
  // ===================================================================

  // LOS CUATRO CONSENTIMIENTOS, ESCRITOS UNO POR UNO, y por qué:
  //
  //   · sin fila, un aviso de SALUD sale igual —es el que la clínica le
  //     debe al cliente— y eso vale para los DOS canales;
  //   · y el orden por omisión de los canales es `whatsapp` primero.
  //
  // La primera versión de este bloque le apagaba a Beto solo el correo y
  // daba por hecho que no recibía nada: el aviso le salía por WhatsApp,
  // que nadie había prohibido. No era un defecto del código —es el
  // despacho por canal alternativo del anexo 07-03 funcionando— era la
  // prueba midiendo otra cosa. Declararlos los dos deja la prueba
  // diciendo lo que dice que mide.
  const consentir = (propietarioId: string, canal: string, otorgado: boolean, tenantId: string) =>
    pool.query(
      // EL `ON CONFLICT` LLEVA `grupo` DESDE LA MIGRACIÓN 240, que le
      // agregó esa columna al índice único de `crm_consentimientos`
      // para los cuatro interruptores de «Mi cuenta». Acá el grupo es
      // nulo —es el consentimiento de toda la finalidad— y el índice
      // es `NULLS NOT DISTINCT`, así que sigue habiendo una sola fila.
      `INSERT INTO crm_consentimientos
         (tenant_id, propietario_id, canal, finalidad, grupo, otorgado)
       VALUES ($1,$2,$3,'salud',NULL,$4)
       ON CONFLICT (propietario_id, canal, finalidad, grupo)
         DO UPDATE SET otorgado = EXCLUDED.otorgado`,
      [tenantId, propietarioId, canal, otorgado]
    );
  // Ana quiere los avisos, y por correo.
  await consentir(ana, "correo", true, clinica.tenantId);
  await consentir(ana, "whatsapp", false, clinica.tenantId);
  // Beto no quiere ninguno, por ningún canal.
  await consentir(beto, "correo", false, clinica.tenantId);
  await consentir(beto, "whatsapp", false, clinica.tenantId);
  // Carla los quiere —y los tendría— si su clínica no fuera de
  // demostración. Es lo que hace que la última aserción mida el bloqueo
  // de demostración y no el consentimiento.
  await consentir(carla, "correo", true, demo.tenantId);
  await consentir(carla, "whatsapp", false, demo.tenantId);
  // El informe de Nube, en la clínica de demostración, también se
  // publica: sin eso su receta no se vería y el job no tendría nada que
  // mandarle, y la aserción del bloqueo de demostración pasaría por la
  // razón equivocada.
  await conLaClinica(demo, (db) =>
    publicar(db, demo.tenantId, "informe", visitaDeNube.informeId, demo.medicoId)
  );
  await pool.query(`DELETE FROM correos_enviados WHERE tenant_id = ANY($1::uuid[])`, [
    [clinica.tenantId, demo.tenantId],
  ]);
  await pool.query(`DELETE FROM notificaciones WHERE tenant_id = ANY($1::uuid[])`, [
    [clinica.tenantId, demo.tenantId],
  ]);

  // EL JOB DE VERDAD, pero SOLO sobre estas dos clínicas: sin el filtro
  // recorrería todas las que tienen el módulo encendido y dejaría
  // avisos en el registro de clínicas reales cada vez que alguien corre
  // la cadena previa al despliegue.
  const mandados =
    (await recordarDosisDeHoy(clinica.tenantId)) + (await recordarDosisDeHoy(demo.tenantId));
  console.log(`    (el job procesó ${mandados} clientes en las dos clínicas de la prueba)`);

  const correoDeAna = await pool.query<{ resultado: string; error: string | null }>(
    `SELECT resultado, error FROM correos_enviados
      WHERE tenant_id = $1 AND destinatario = $2 AND tipo = 'recordatorio_dosis'`,
    [clinica.tenantId, emailAna]
  );
  // `simulado` TAMBIÉN ES «SALIÓ». Desde la migración 247, un correo
  // que no se manda de verdad porque `CORREOS_APAGADOS` está puesto se
  // registra `simulado` en vez de mentir con `enviado`. Lo que esta
  // aserción prueba es que el consentimiento no lo frenó, y eso vale
  // con cualquiera de los dos.
  assert(
    correoDeAna.rows.length === 1 &&
      ["enviado", "simulado"].includes(correoDeAna.rows[0].resultado),
    "al cliente que no dijo nada, el recordatorio de dosis SÍ le sale",
    correoDeAna.rows.map((f) => `${f.resultado} ${f.error ?? ""}`).join(" | ") || "ninguno"
  );

  const avisoABeto = await pool.query<{ estado: string; error: string | null }>(
    `SELECT estado, error FROM notificaciones
      WHERE tenant_id = $1 AND destinatario_id = $2 AND tipo = 'recordatorio_dosis'`,
    [clinica.tenantId, beto]
  );
  assert(
    avisoABeto.rows.length === 1 && avisoABeto.rows[0].estado === "fallida",
    "al que dijo que no, el aviso queda registrado y NO sale",
    avisoABeto.rows.map((f) => f.estado).join(",") || "ninguno"
  );
  assert(
    (avisoABeto.rows[0]?.error ?? "").includes("no autorizó"),
    "con el motivo escrito: el consentimiento",
    avisoABeto.rows[0]?.error
  );
  const correoABeto = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM correos_enviados
      WHERE tenant_id = $1 AND destinatario = $2 AND resultado = 'enviado'`,
    [clinica.tenantId, emailBeto]
  );
  assert(correoABeto.rows[0].n === "0", "y ningún correo salió hacia él");

  const correoACarla = await pool.query<{ resultado: string; error: string | null }>(
    `SELECT resultado, error FROM correos_enviados
      WHERE tenant_id = $1 AND destinatario = $2`,
    [demo.tenantId, emailCarla]
  );
  // «FRENADO», NO «FALLIDO» (migración 282): el sistema decidió no
  // mandarlo, y eso no es una falla de entrega. La tercera aserción que
  // fijaba el literal viejo — las encontró la cadena entera, una por
  // corrida, que es el costo de no correrla antes de cambiar un campo
  // compartido.
  assert(
    correoACarla.rows.length === 1 && correoACarla.rows[0].resultado === "frenado",
    "en una clínica de DEMOSTRACIÓN el recordatorio nunca sale, y queda «frenado»",
    correoACarla.rows.map((f) => f.resultado).join(",") || "ninguno"
  );
  assert(
    (correoACarla.rows[0]?.error ?? "").toLowerCase().includes("demostración"),
    "y el motivo registrado es la clínica de demostración, no el consentimiento",
    correoACarla.rows[0]?.error
  );

  // ===================================================================
  console.log("\n=== 7. Un cliente no ve recetas ni resultados de otro ===");
  // ===================================================================

  const AJENAS: Array<[string, string]> = [
    ["las visitas", `/api/app-cliente/mi/mascotas/${kira}/visitas`],
    ["los documentos", `/api/app-cliente/mi/mascotas/${kira}/documentos`],
    ["los resultados", `/api/app-cliente/mi/mascotas/${kira}/resultados`],
    ["las recetas", `/api/app-cliente/mi/mascotas/${kira}/recetas`],
    ["la evolución", `/api/app-cliente/mi/mascotas/${kira}/evolucion?analito=${ALT}`],
    ["el informe por su id", `/api/app-cliente/mi/informes/${visitaDeKira.informeId}`],
    ["el archivo por su id", `/api/app-cliente/mi/documentos/${visitaDeKira.archivoId}/archivo`],
  ];
  for (const [que, ruta] of AJENAS) {
    const r = await pedir(ruta, { token: tokenAna });
    assert(r.estado === 404, `Ana no puede leer ${que} de la mascota de Beto`, r.estado);
  }

  // LAS ESCRITURAS TAMBIÉN, que es la mitad que se olvida: no alcanza
  // con no poder VER la dosis de otro si se la puede marcar como dada.
  const marcarAjena = await pedir(`/api/app-cliente/mi/dosis/${visitaDeKira.horarioId}/marcar`, {
    token: tokenAna,
    cuerpo: { dada: true },
  });
  assert(marcarAjena.estado === 404, "ni marcar la dosis de otro", marcarAjena.estado);
  const moverAjena = await pedir(`/api/app-cliente/mi/dosis/${visitaDeKira.horarioId}/hora`, {
    token: tokenAna,
    metodo: "PUT",
    cuerpo: { hora: "07:00" },
  });
  assert(moverAjena.estado === 400, "ni cambiarle la hora", moverAjena.estado);
  const recordatorioAjeno = await pedir(
    `/api/app-cliente/mi/recetas/${visitaDeKira.recetaId}/recordatorio`,
    { token: tokenAna, metodo: "PUT", cuerpo: { activo: false } }
  );
  assert(
    recordatorioAjeno.estado === 404,
    "ni apagarle el recordatorio de su receta",
    recordatorioAjeno.estado
  );
  // 409 Y NO 404 porque Beto ya lo contestó arriba, y `responder` mira
  // primero si el seguimiento es de quien llama: para Ana no existe, así
  // que el mensaje es el de «no encontramos esa pregunta». Lo que se
  // mide es que NO se registró su respuesta.
  const seguimientoAjeno = await pedir(
    `/api/app-cliente/mi/seguimientos/${visitaDeKira.seguimientoId}/responder`,
    { token: tokenAna, cuerpo: { respuesta: "peor" } }
  );
  assert(
    seguimientoAjeno.estado === 409,
    "ni contestar el seguimiento de otro",
    seguimientoAjeno.estado
  );
  const respuestaDeKira = await pool.query<{ respuesta: string | null }>(
    `SELECT respuesta FROM app_cli_seguimientos WHERE id = $1`,
    [visitaDeKira.seguimientoId]
  );
  assert(
    respuestaDeKira.rows[0]?.respuesta === "mejor",
    "y la respuesta que había sigue siendo la de su dueño",
    respuestaDeKira.rows[0]?.respuesta
  );

  // `POST /resultados/:id/visto` devuelve 200 siempre —no tiene nada que
  // informar— así que lo que hay que mirar es si MARCÓ algo.
  await pedir(`/api/app-cliente/mi/resultados/${visitaDeKira.interpretacionIds[0]}/visto`, {
    token: tokenAna,
    cuerpo: {},
  });
  const vistoAjeno = await pool.query<{ visto_en: string | null }>(
    `SELECT visto_en::text FROM app_cli_publicaciones
      WHERE tenant_id = $1 AND tipo = 'resultado' AND referencia_id = $2`,
    [clinica.tenantId, visitaDeKira.interpretacionIds[0]]
  );
  assert(
    vistoAjeno.rows[0]?.visto_en === null,
    "y «marcar como visto» sobre el resultado de otro no marca nada",
    vistoAjeno.rows[0]?.visto_en
  );

  // Y LO SUYO SIGUE FUNCIONANDO, para que ninguna de las aserciones de
  // arriba se pueda pasar rompiendo el endpoint entero.
  const marcarPropia = await pedir(`/api/app-cliente/mi/dosis/${visitaDeToby.horarioId}/marcar`, {
    token: tokenAna,
    cuerpo: { dada: true },
  });
  assert(marcarPropia.estado === 200, "Ana sí marca SU dosis", marcarPropia.estado);
  const tomada = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_cli_dosis_tomas WHERE horario_id = $1`,
    [visitaDeToby.horarioId]
  );
  assert(tomada.rows[0].n === "1", "y queda registrada una sola vez");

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
