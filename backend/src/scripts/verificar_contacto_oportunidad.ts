/**
 * CONTACTAR UNA OPORTUNIDAD, Y EL VALOR QUE SE RECALCULA — §2 y §3 del
 * paquete de la noche del 2026-11-30.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_contacto_oportunidad.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * 1. «CONTACTAR» NUNCA ES UN CALLEJÓN SIN SALIDA. Lo que había: un modal
 *    que decía «este caso se trabaja llamando» con «Enviar» apagado.
 *    Ahora cada tipo tiene su mensaje y los siete están sembrados, así
 *    que la prueba central es que `mensajeSugerido` devuelva algo para
 *    una oportunidad de control sin agendar.
 *
 * 2. SE MANDA LO QUE SE VE. El defecto que nadie había reportado: el
 *    modal dejaba editar y `contactarPorCorreo` ignoraba lo editado. Se
 *    manda un texto propio y se lee la notificación guardada.
 *
 * 3. UNA FILA SIN `datos` TAMBIÉN SE PUEDE CONTACTAR. Son 2 de las 19
 *    abiertas de la base de demostración: con la plantilla a medida no
 *    se podía armar el correo, y con la configurable sí, porque las
 *    variables salen del cliente y del paciente.
 *
 * 4. EL CONSENTIMIENTO SIGUE MANDANDO. Un cliente que no consintió
 *    promociones no recibe nada, aunque el texto esté perfecto.
 *
 * 5. EL VALOR DE LO ABIERTO SE RECALCULA (§3): una oportunidad detectada
 *    cuando el servicio no tenía precio deja de valer ₡0 cuando el
 *    precio aparece. Y un cero sin procedencia es `null`, no cero.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  contactarPorCorreo,
  guardarPlantillaDeOportunidad,
  mensajeSugerido,
  plantillaDeOportunidad,
  plantillasDeOportunidad,
  resolverVariables,
} from "../crm/accionesOportunidad";
import { recalcularValoresAbiertos } from "../crm/valorOportunidad";
import { registrarConsentimiento } from "../crm/consentimientos";

const PREFIJO = "probe-contacto";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_contacto_oportunidad");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["crm", "ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const persona = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Recepción',$2,'x',false,NULL,'activo') RETURNING id`,
        [tenantId, `${PREFIJO}-recepcion@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Marcela Ureña','88881111',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-cliente@probe.test`]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza,
                                numero_expediente)
         VALUES ($1,$2,'Pelusa','Felino','Siamés',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;

    // La franja abierta y el consentimiento: esta prueba no es del
    // horario ni del canal, y sin esto el resultado dependería de la hora
    // a la que se corra.
    const { guardarPoliticas } = await import("../crm/consentimientos");
    await conAlcanceTenant(tenantId, (db) =>
      guardarPoliticas(db, tenantId, {
        horaDesde: "00:00",
        horaHasta: "23:59",
        topePromocionesMes: 8,
        ventanaDuplicadoHoras: 1,
      })
    );

    // =================================================================
    console.log("\n=== 1. Los siete tipos tienen mensaje, incluido el del reporte ===");
    const plantillas = await conAlcanceTenant(tenantId, (db) =>
      plantillasDeOportunidad(db, tenantId)
    );
    assert(
      plantillas.length >= 7,
      "la clínica ve las siete plantillas de la plataforma sin configurar nada",
      plantillas.map((p) => p.origen)
    );
    assert(
      plantillas.every((p) => !p.propia),
      "y todas dicen que todavía son las de Vetline, no propias",
      plantillas.filter((p) => p.propia).map((p) => p.origen)
    );
    const dePlataforma = await conAlcanceTenant(tenantId, (db) =>
      plantillaDeOportunidad(db, tenantId, "control_no_agendado")
    );
    assert(
      dePlataforma !== null && dePlataforma.cuerpo.includes("{{mascota}}"),
      "la de «control sin agendar» existe y trae sus variables",
      dePlataforma?.asunto
    );

    // =================================================================
    console.log("\n=== 2. Las variables se resuelven, y lo que sobra se borra ===");
    const resuelto = resolverVariables(
      "Hola {{cliente}}, a {{mascota}} le toca el {{fecha}} en {{clinica}}. {{inventada}}",
      { cliente: "Marcela", mascota: "Pelusa", clinica: "Veterinaria Probe", fecha: "04/09/2026" }
    );
    assert(
      resuelto === "Hola Marcela, a Pelusa le toca el 04/09/2026 en Veterinaria Probe.",
      "las cuatro variables se resuelven y la inventada SE BORRA: «{{inventada}}» en un correo al cliente es peor que una frase corta",
      resuelto
    );

    // =================================================================
    console.log("\n=== 3. Una oportunidad SIN `datos` también se puede contactar ===");
    //
    // Es el caso real de la base de demostración: 2 de las 19 abiertas de
    // control sin agendar tienen `datos` en NULL, y con la plantilla a
    // medida el modal no podía armar nada.
    const sinDatos = (
      await pool.query<{ id: string }>(
        `INSERT INTO crm_oportunidades
           (tenant_id, origen, propietario_id, paciente_id, titulo, detalle, estado,
            fecha_limite, clave_dedupe)
         VALUES ($1,'control_no_agendado',$2,$3,'Control de Pelusa','Sin datos del hecho',
                 'detectada', CURRENT_DATE + 7, $4)
         RETURNING id`,
        [tenantId, cliente, paciente, `probe:sin-datos:${paciente}`]
      )
    ).rows[0].id;

    const mensaje = await conAlcanceTenant(tenantId, (db) =>
      mensajeSugerido(db, tenantId, sinDatos)
    );
    assert(
      mensaje !== null && mensaje.cuerpo.includes("Pelusa") && mensaje.cuerpo.includes("Marcela"),
      "SE ARMA EL MENSAJE SIN EL HECHO: las variables salen del cliente y del paciente, no de `datos`",
      mensaje?.cuerpo?.slice(0, 90)
    );
    assert(
      !(mensaje?.cuerpo ?? "").includes("{{"),
      "y no queda ninguna variable cruda",
      mensaje?.cuerpo
    );

    // =================================================================
    console.log("\n=== 4. Sin consentimiento no sale nada ===");
    const sinConsentir = await conAlcanceTenant(tenantId, (db) =>
      contactarPorCorreo(db, tenantId, { oportunidadId: sinDatos, personaId: persona })
    );
    assert(
      sinConsentir.enviado === false,
      "un cliente que no consintió promociones NO recibe el correo, por bueno que sea el texto",
      sinConsentir.motivo?.slice(0, 80)
    );

    await conAlcanceTenant(tenantId, (db) =>
      registrarConsentimiento(db, tenantId, {
        propietarioId: cliente,
        canal: "correo",
        finalidad: "promociones",
        otorgado: true,
        fuente: "recepcion",
      })
    );

    // =================================================================
    console.log("\n=== 5. SE MANDA LO QUE SE VE ===");
    const propio = {
      asunto: "Pelusa necesita su control",
      cuerpo: "Hola Marcela, la llamo para coordinar el control de Pelusa. Escrito a mano.",
    };
    const enviado = await conAlcanceTenant(tenantId, (db) =>
      contactarPorCorreo(db, tenantId, {
        oportunidadId: sinDatos,
        asunto: propio.asunto,
        mensaje: propio.cuerpo,
        personaId: persona,
      })
    );
    assert(enviado.enviado === true, "con consentimiento, sale", enviado.motivo);
    assert(
      enviado.asunto === propio.asunto,
      "y el asunto es EL QUE SE ESCRIBIÓ, no el de la plantilla",
      enviado.asunto
    );

    const guardada = await pool.query<{ asunto: string; contenido: string; tipo: string }>(
      `SELECT asunto, contenido, tipo FROM notificaciones
        WHERE tenant_id = $1 AND destinatario_id = $2 ORDER BY creado_en DESC LIMIT 1`,
      [tenantId, cliente]
    );
    assert(
      guardada.rows[0]?.contenido === propio.cuerpo,
      "EL CUERPO GUARDADO ES EL EDITADO: antes el modal dejaba editar y salía la plantilla igual",
      guardada.rows[0]?.contenido?.slice(0, 80)
    );
    assert(
      guardada.rows[0]?.tipo === "oportunidad_contacto",
      "con su tipo propio, el que envuelve el cuerpo escrito por la clínica",
      guardada.rows[0]?.tipo
    );

    const estado = await pool.query<{ estado: string }>(
      `SELECT estado FROM crm_oportunidades WHERE id = $1`,
      [sinDatos]
    );
    assert(
      estado.rows[0].estado === "contactada",
      "y la oportunidad queda contactada, sin que nadie la marque a mano",
      estado.rows[0].estado
    );

    // =================================================================
    console.log("\n=== 6. La clínica escribe su propio mensaje ===");
    await conAlcanceTenant(tenantId, (db) =>
      guardarPlantillaDeOportunidad(db, tenantId, persona, {
        origen: "control_no_agendado",
        asunto: "El control de {{mascota}} en {{clinica}}",
        cuerpo: "Buenas, {{cliente}}. A {{mascota}} le toca su control. ¿Le damos un espacio?",
      })
    );
    const propia = await conAlcanceTenant(tenantId, (db) =>
      plantillaDeOportunidad(db, tenantId, "control_no_agendado")
    );
    assert(
      propia?.propia === true && propia.asunto.includes("{{clinica}}"),
      "la de la clínica gana sobre la de la plataforma",
      propia?.asunto
    );
    const conPropia = await conAlcanceTenant(tenantId, (db) =>
      mensajeSugerido(db, tenantId, sinDatos)
    );
    assert(
      (conPropia?.cuerpo ?? "").startsWith("Buenas, Marcela Ureña."),
      "y el mensaje sugerido pasa a ser el suyo, con las variables resueltas",
      conPropia?.cuerpo?.slice(0, 60)
    );
    await conAlcanceTenant(tenantId, (db) =>
      guardarPlantillaDeOportunidad(db, tenantId, persona, {
        origen: "control_no_agendado",
        asunto: "Otro asunto",
        cuerpo: "Otro cuerpo, para probar que guardar dos veces no duplica la fila.",
      })
    );
    const cuantas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_plantillas_oportunidad
        WHERE tenant_id = $1 AND origen = 'control_no_agendado'`,
      [tenantId]
    );
    assert(
      cuantas.rows[0].n === "1",
      "guardar de nuevo actualiza la suya, no crea una segunda",
      cuantas.rows[0].n
    );

    // =================================================================
    console.log("\n=== 7. §3: el valor de lo abierto se recalcula ===");
    //
    // La fila nace con el ₡0 pegado de las viejas —valor sin
    // procedencia—, y no hay servicio de consulta con precio. Después se
    // crea el servicio y el recálculo tiene que encontrarlo.
    await pool.query(
      `UPDATE crm_oportunidades SET valor_estimado = 0, valor_origen = NULL WHERE id = $1`,
      [sinDatos]
    );
    const antes = await conAlcanceTenant(tenantId, (db) =>
      recalcularValoresAbiertos(db, tenantId)
    );
    assert(
      antes.sinEstimar > 0,
      "sin un servicio de consulta con precio, el valor queda SIN ESTIMAR y se dice por qué",
      antes.lectura
    );
    const valorSinServicio = await pool.query<{ v: string | null }>(
      `SELECT valor_estimado::text AS v FROM crm_oportunidades WHERE id = $1`,
      [sinDatos]
    );
    assert(
      valorSinServicio.rows[0].v === null,
      "Y QUEDA EN NULL, NO EN CERO: un cero afirma que vale cero colones",
      valorSinServicio.rows[0].v
    );

    await pool.query(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio,
                                  codigo_cabys, codigo_tarifa_iva, activo, es_consulta_de_control)
       VALUES ($1,'CONS','Consulta de control','consulta',18000,'8511100000000','08',true,true)`,
      [tenantId]
    );
    const despues = await conAlcanceTenant(tenantId, (db) =>
      recalcularValoresAbiertos(db, tenantId)
    );
    const valorFinal = await pool.query<{ v: string | null; o: string | null }>(
      `SELECT valor_estimado::text AS v, valor_origen AS o FROM crm_oportunidades WHERE id = $1`,
      [sinDatos]
    );
    assert(
      Number(valorFinal.rows[0].v) === 18000 && valorFinal.rows[0].o === "servicio_de_control",
      "con el servicio cargado, la oportunidad ABIERTA pasa a valer 18 000 y dice de dónde salió",
      { valor: valorFinal.rows[0].v, origen: valorFinal.rows[0].o, lectura: despues.lectura }
    );
    assert(
      despues.cambiadas === 1,
      "y el recálculo dice cuántas cambió, para que «Detectar ahora» lo pueda informar",
      despues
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
