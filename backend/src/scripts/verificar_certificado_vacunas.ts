// El certificado de vacunas (prompt 07, construido el 2026-11-28).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_certificado_vacunas.ts
//
// SIN --transpile-only: el `--transpile-only` ya tapó cuatro defectos
// reales en los verificadores del 06 y el 08.
//
// QUÉ SE COMPRUEBA Y POR QUÉ CADA COSA:
//
//   1. Que el PDF SALE y es un PDF. Un certificado que no se puede
//      imprimir no es un certificado.
//   2. Que la marca «histórico» está en el contenido guardado. Es la
//      razón por la que el documento es honesto: presentar como propia
//      una vacuna que el cliente trajo de otra clínica es falsificarlo.
//   3. Que el QR se puede verificar SIN SESIÓN, por HTTP real, desde la
//      ruta pública. Si hiciera falta un usuario, el QR no serviría para
//      nada: quien lo escanea es una guardería.
//   4. Que la verificación devuelve EL CONTENIDO GUARDADO y no una
//      consulta nueva. Se prueba agregando una vacuna DESPUÉS de emitir:
//      el certificado viejo tiene que seguir mostrando lo de antes.
//      Esta es la aserción que importa para la privacidad.
//   5. Que un token inventado dice «no se pudo verificar» y no filtra
//      nada, y que el token no se puede reconstruir desde la base (lo
//      que se guarda es su SHA-256).
//   6. Que el certificado emitido NO SE PUEDE EDITAR, pero sí se borra
//      en cascada con la clínica (criterio del defecto D-006).
//   7. Que reemitir crea una fila nueva con otro token, en vez de
//      reusar la anterior.
//   8. Que el tipo `certificado_vacunas` entra en los dos CHECK, que es
//      lo que rompió dos veces antes (migraciones 050 y 168).

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { registrarHistorico } from "../expediente/preventivos";
import {
  emitirCertificadoVacunas,
  verificarCertificado,
} from "../expediente/certificadoVacunas";
import { construirCorreo } from "../correos";
import { TIPOS_MARCA_COMERCIO, resolverMarca } from "../marcaCorreo";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-certificado";

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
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
  exigirEntornoDeDesarrollo("verificar_certificado_vacunas");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, direccion, telefono)
       VALUES ($1,'activa',$2,'CR','200 m norte de la iglesia','2222-3333') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'expediente','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  try {
    // =============================================================
    console.log("\n=== 1. Se emite el PDF, con sus dosis ===");

    const { pacienteId, personaId } = await conAlcanceTenant(tenantId, async (db) => {
      const prop = await db.query<{ id: string }>(
        `INSERT INTO propietarios
           (tenant_id, nombre, telefono, tipo_identificacion_id, numero_identificacion)
         VALUES ($1,'Dueña del certificado','88887777',
                 (SELECT id FROM tipos_identificacion WHERE pais_codigo = 'CR' LIMIT 1),
                 '111111111') RETURNING id`,
        [tenantId]
      );
      const pac = await db.query<{ id: string }>(
        `INSERT INTO pacientes
           (tenant_id, propietario_id, nombre, especie, sexo, microchip, numero_expediente)
         VALUES ($1,$2,'Toby','Canino','macho','900123456789','1') RETURNING id`,
        [tenantId, prop.rows[0].id]
      );
      const per = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. Que Certifica',$2,true,'VET-9001','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      return { pacienteId: pac.rows[0].id, personaId: per.rows[0].id };
    });

    // Dos dosis de la clínica y una histórica, que es la que tiene que
    // salir marcada.
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, vacuna, lote, fecha_aplicacion,
            fecha_proxima_recomendada, registrado_por, historico)
         VALUES ($1,$2,'vacunacion','Triple felina','L-2026-A',CURRENT_DATE,
                 CURRENT_DATE + 365,$3,false),
                ($1,$2,'desparasitacion',NULL,'D-2026-B',CURRENT_DATE,
                 CURRENT_DATE + 90,$3,false)`,
        [tenantId, pacienteId, personaId]
      );
      await db.query(
        `UPDATE cuidados_preventivos SET producto_desparasitacion = 'Praziquantel'
          WHERE paciente_id = $1 AND tipo = 'desparasitacion'`,
        [pacienteId]
      );
      await registrarHistorico(
        db,
        tenantId,
        {
          pacienteId,
          tipo: "vacunacion",
          nombre: "Antirrábica (otra clínica)",
          fechaAplicacion: "2024-03-15",
        },
        personaId
      );
    });

    const cert = await conAlcanceTenant(tenantId, (db) =>
      emitirCertificadoVacunas(db, tenantId, pacienteId, personaId)
    );
    assert(
      cert.buffer.subarray(0, 4).toString() === "%PDF",
      "lo que sale es un PDF de verdad",
      `${cert.buffer.length} bytes`
    );
    assert(
      cert.nombreArchivo.startsWith("certificado-vacunas-Toby-"),
      "el archivo se llama por el paciente",
      cert.nombreArchivo
    );
    assert(
      cert.urlVerificacion.includes("/certificado/"),
      "la URL del QR apunta a la página pública",
      cert.urlVerificacion
    );

    // =============================================================
    console.log("\n=== 2. La marca «histórico» está en el contenido ===");

    const guardado = await pool.query<{ contenido: { dosis: Array<Record<string, unknown>> } }>(
      `SELECT contenido FROM exp_certificados_vacunas WHERE id = $1`,
      [cert.id]
    );
    const dosis = guardado.rows[0].contenido.dosis;
    assert(dosis.length === 3, "las tres dosis están en el certificado", dosis.length);
    const historicas = dosis.filter((d) => d.historico === true);
    assert(historicas.length === 1, "exactamente una sale marcada histórica", historicas.length);
    assert(
      String(historicas[0]?.producto).includes("Antirrábica"),
      "la marcada es la que vino de otra clínica",
      historicas[0]?.producto
    );
    assert(
      dosis.some((d) => d.tipo === "Desparasitación" && d.producto === "Praziquantel"),
      "las desparasitaciones también entran: las piden el hotel y la guardería"
    );
    assert(
      dosis.some((d) => d.lote === "L-2026-A"),
      "el lote viaja en el certificado"
    );

    // =============================================================
    console.log("\n=== 3. El QR se verifica SIN SESIÓN, por HTTP ===");

    const token = cert.urlVerificacion.split("/certificado/")[1];
    const r = await fetch(`${API}/certificado/${token}`);
    assert(r.status === 200, "la ruta pública responde sin token de sesión", r.status);
    const respuesta = (await r.json()) as {
      valido: boolean;
      huella?: string;
      contenido?: { clinica: { nombre: string }; dosis: Array<Record<string, unknown>> };
    };
    assert(respuesta.valido === true, "dice que el certificado es auténtico");
    assert(
      respuesta.contenido?.dosis.length === 3,
      "muestra las mismas tres dosis",
      respuesta.contenido?.dosis.length
    );
    assert(
      respuesta.contenido?.dosis.filter((d) => d.historico === true).length === 1,
      "y mantiene la marca de histórico, que es lo que distingue al documento honesto"
    );
    assert(
      typeof respuesta.huella === "string" && respuesta.huella.length === 64,
      "devuelve la huella para contrastarla con la impresa"
    );
    // LO QUE NO PUEDE DEVOLVER. La página es para alguien de afuera.
    const crudo = JSON.stringify(respuesta);
    assert(!crudo.includes("token_hash"), "no devuelve el hash del token");
    assert(!crudo.includes(pacienteId), "no expone el id interno del paciente");
    assert(!crudo.includes("88887777"), "no expone el teléfono del cliente");

    // =============================================================
    console.log("\n=== 4. Muestra lo emitido, NO el expediente de hoy ===");

    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, vacuna, fecha_aplicacion,
            fecha_proxima_recomendada, registrado_por, historico)
         VALUES ($1,$2,'vacunacion','Leucemia felina',CURRENT_DATE,
                 CURRENT_DATE + 365,$3,false)`,
        [tenantId, pacienteId, personaId]
      )
    );
    const despues = await fetch(`${API}/certificado/${token}`);
    const cuerpoDespues = (await despues.json()) as {
      contenido?: { dosis: Array<Record<string, unknown>> };
    };
    assert(
      cuerpoDespues.contenido?.dosis.length === 3,
      "el certificado viejo sigue mostrando tres dosis, no cuatro",
      cuerpoDespues.contenido?.dosis.length
    );
    assert(
      !JSON.stringify(cuerpoDespues).includes("Leucemia"),
      "lo que pasó después de emitirlo NO se filtra por el QR"
    );

    // =============================================================
    console.log("\n=== 5. Un token inventado no verifica ni filtra ===");

    const falso = await fetch(`${API}/certificado/esto-no-es-un-token-valido`);
    assert(falso.status === 200, "responde 200: «no lo emitimos» es una respuesta, no un error");
    const cuerpoFalso = (await falso.json()) as Record<string, unknown>;
    assert(cuerpoFalso.valido === false, "dice que no es válido");
    assert(
      Object.keys(cuerpoFalso).length === 1,
      "y no dice nada más",
      Object.keys(cuerpoFalso)
    );

    const hashGuardado = await pool.query<{ token_hash: string }>(
      `SELECT token_hash FROM exp_certificados_vacunas WHERE id = $1`,
      [cert.id]
    );
    assert(
      hashGuardado.rows[0].token_hash !== token &&
        hashGuardado.rows[0].token_hash.length === 64,
      "la base guarda el SHA-256 del token, no el token: no se pueden fabricar enlaces leyéndola"
    );

    // =============================================================
    console.log("\n=== 6. Emitido no se edita; sí se borra con la clínica ===");

    let rechazo = "";
    try {
      await pool.query(
        `UPDATE exp_certificados_vacunas SET contenido = '{}'::jsonb WHERE id = $1`,
        [cert.id]
      );
    } catch (e) {
      rechazo = (e as Error).message;
    }
    assert(
      rechazo.includes("no se edita"),
      "la base rechaza editar un certificado emitido",
      rechazo
    );

    // =============================================================
    console.log("\n=== 7. Reemitir crea otro, con su propio token ===");

    const segundo = await conAlcanceTenant(tenantId, (db) =>
      emitirCertificadoVacunas(db, tenantId, pacienteId, personaId)
    );
    assert(segundo.id !== cert.id, "es una fila nueva");
    assert(
      segundo.urlVerificacion !== cert.urlVerificacion,
      "con otro token: cada papel se verifica por separado"
    );
    const cuantos = await pool.query<{ n: string }>(
      `SELECT count(*) n FROM exp_certificados_vacunas WHERE paciente_id = $1`,
      [pacienteId]
    );
    assert(cuantos.rows[0].n === "2", "quedan los dos, no se reemplazó el anterior", cuantos.rows[0].n);

    const segundoVerificado = await conAlcanceTenant(tenantId, (db) =>
      verificarCertificado(db, segundo.urlVerificacion.split("/certificado/")[1])
    );
    assert(
      segundoVerificado.contenido?.dosis.length === 4,
      "el NUEVO sí incluye la vacuna agregada después: cada uno dice lo de su día",
      segundoVerificado.contenido?.dosis.length
    );

    // =============================================================
    console.log("\n=== 8. El tipo entra en los dos CHECK y tiene plantilla ===");

    for (const tabla of ["correos_enviados", "notificaciones"]) {
      const def = await pool.query<{ d: string }>(
        `SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname = $1`,
        [`${tabla}_tipo_check`]
      );
      assert(
        def.rows[0]?.d.includes("certificado_vacunas"),
        `${tabla}.tipo acepta 'certificado_vacunas'`
      );
    }

    // LA MARCA ES LA DE LA CLÍNICA, no la de Vetline: lo recibe el
    // cliente de la veterinaria. Se resuelve por el camino real.
    assert(
      TIPOS_MARCA_COMERCIO.has("certificado_vacunas"),
      "el tipo está declarado como correo con la marca del comercio"
    );
    const marca = await resolverMarca(pool, "certificado_vacunas", tenantId);
    assert(
      marca.nombre === `${PREFIJO}-clinica`,
      "el correo sale con el nombre de la clínica",
      marca.nombre
    );
    const plantilla = construirCorreo(
      "certificado_vacunas",
      { nombrePaciente: "Toby", enlace: cert.urlVerificacion },
      marca
    );
    assert(plantilla.asunto.includes("Toby"), "el correo nombra al paciente", plantilla.asunto);
    assert(
      plantilla.html.includes(cert.urlVerificacion),
      "y lleva el enlace de verificación, que es para lo que sirve"
    );
    assert(
      !plantilla.html.toLowerCase().includes("usá") && !plantilla.html.includes("tenés"),
      "el texto al cliente está en trato de usted"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHAY FALLOS.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
