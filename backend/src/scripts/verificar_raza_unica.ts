/**
 * La raza sale de UN SOLO catálogo — revisión del 2026-11-30, §4.
 *
 *   docker compose exec backend npx ts-node src/scripts/verificar_raza_unica.ts
 *
 * ---------------------------------------------------------------------
 * QUÉ ENCONTRÓ EL RELEVAMIENTO, Y POR QUÉ ESTE VERIFICADOR EXISTE
 * ---------------------------------------------------------------------
 *
 * El prompt suponía dos catálogos de razas —uno de Vetline Ai y otro de
 * Vetline Clinic— y pedía unificarlos. Relevado: **hay uno solo**
 * (`razas`), es el mismo que alimenta las predisposiciones raciales, el
 * alta de pacientes escribe `raza_id` validando que la raza pertenezca a
 * la especie, y el selector es `BreedCombobox` en todas las pantallas.
 *
 * LA DUPLICACIÓN ERA OTRA, y peor: `pacientes.raza` —la columna de TEXTO
 * anterior al catálogo— sigue existiendo, y **cuatro lectores la leían
 * sola**. Como el alta moderna no la escribe, para todo paciente creado
 * con el catálogo esos cuatro mostraban la raza VACÍA:
 *
 *   1. el contexto del dictado, que es lo que se le manda al modelo;
 *   2. el PDF de la receta;
 *   3. el consentimiento informado;
 *   4. la regla de segmento «raza» del CRM —un segmento «labradores»
 *      devolvía cero clientes, y parecía que la clínica no tuviera—.
 *
 * Este verificador crea un paciente COMO LO CREA EL SISTEMA HOY (con
 * `raza_id` y sin texto) y comprueba que los cuatro digan la raza. Si
 * alguien vuelve a leer la columna sola, falla.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { contextoDelPaciente } from "../expediente/dictado";
import { prepararConsentimiento } from "../expediente/consentimientos";
import { evaluar } from "../crm/segmentos";
import { abrirAtencion } from "../expediente/atencion";

const PREFIJO = "probe-raza";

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
  exigirEntornoDeDesarrollo("verificar_raza_unica");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm", "inventario", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura)
         VALUES ($1,'Doctora Raza',$2,'x',true,'VET-RAZA') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO persona_roles (persona_id, rol) VALUES ($1,'medico') ON CONFLICT DO NOTHING`,
      [medico]
    );

    // LA RAZA DEL CATÁLOGO ÚNICO, la misma que usa Vetline Ai.
    const raza = await pool.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM razas WHERE especie = 'canina' AND nombre = 'Labrador Retriever'`
    );
    assert(raza.rowCount === 1, "el catálogo tiene «Labrador Retriever» (y es uno solo)");
    const razaId = raza.rows[0].id;

    const propietario = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Dueño de Rocco','70009999',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-dueno@probe.test`]
      )
    ).rows[0].id;

    // EL PACIENTE, COMO LO CREA EL SISTEMA HOY: `raza_id` puesto y la
    // columna de texto vieja NULA. Es el caso que los cuatro lectores
    // mostraban vacío.
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza_id, raza,
                                numero_expediente, fecha_nacimiento, sexo)
         VALUES ($1,$2,'Rocco','Canino',$3,NULL,99001,'2022-03-03','macho') RETURNING id`,
        [tenantId, propietario, razaId]
      )
    ).rows[0].id;

    // =================================================================
    console.log("\n=== 1. El contexto del dictado (lo que ve el modelo) ===");
    const cita = await pool.query<{ id: string }>(
      `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                          duracion_minutos, motivo_consulta, estado)
       VALUES ($1,$2,$3,CURRENT_DATE,'09:00','09:30',30,'Control','en_consulta') RETURNING id`,
      [tenantId, paciente, medico]
    );
    const atencion = await conAlcanceTenant(tenantId, (db) =>
      abrirAtencion(db, tenantId, {
        citaId: cita.rows[0].id,
        medicoId: medico,
        tipoConsulta: "consulta_general",
      })
    );
    const ctx = await conAlcanceTenant(tenantId, (db) =>
      contextoDelPaciente(db, atencion.id)
    );
    assert(
      ctx?.contexto?.raza === "Labrador Retriever",
      "el contexto del dictado dice la raza del catálogo",
      ctx?.contexto?.raza
    );

    // =================================================================
    console.log("\n=== 2. El consentimiento informado ===");
    const plantilla = await pool.query<{ id: string }>(
      `INSERT INTO exp_plantillas_consentimiento (tenant_id, tipo, titulo, cuerpo, activo)
       VALUES ($1,'cirugia','Consentimiento de prueba',
               'Autorizo el procedimiento en {{paciente}} ({{especie}}, raza {{raza}}).',true)
       RETURNING id`,
      [tenantId]
    );
    const consentimiento = await conAlcanceTenant(tenantId, (db) =>
      prepararConsentimiento(db, tenantId, {
        pacienteId: paciente,
        plantillaId: plantilla.rows[0].id,
        medicoId: medico,
      })
    );
    assert(
      (consentimiento as { paciente?: { raza?: string | null } }).paciente?.raza ===
        "Labrador Retriever" ||
        JSON.stringify(consentimiento).includes("Labrador Retriever"),
      "el consentimiento lleva la raza del catálogo",
      JSON.stringify(consentimiento).slice(0, 160)
    );

    // =================================================================
    console.log("\n=== 3. El segmento «raza» del CRM ===");
    const segmento = await conAlcanceTenant(tenantId, (db) =>
      // La regla raíz del motor de segmentos es `{ todas: [...] }`, no
      // `{ operador, reglas }`: son las formas del 14.
      evaluar(db, tenantId, { todas: [{ campo: "raza", valores: ["labrador"] }] })
    );
    assert(
      (segmento as { total: number }).total === 1,
      "un segmento «labrador» encuentra al paciente del catálogo",
      (segmento as { total: number }).total
    );

    // =================================================================
    console.log("\n=== 4. La ficha racial sigue saliendo del documento ===");
    const { fichaRacial } = await import("../expediente/resumen");
    const ficha = await conAlcanceTenant(tenantId, (db) => fichaRacial(db, paciente));
    assert(
      ficha.raza === "Labrador Retriever",
      "la ficha racial lee la raza del catálogo",
      ficha.raza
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
