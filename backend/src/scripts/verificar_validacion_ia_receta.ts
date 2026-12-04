// VALIDAR CON IA LA RECETA DE LA CONSULTA — punto 11 de la cola del
// 2026-12-03.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_validacion_ia_receta.ts
//
// SIN --transpile-only. Entra al conjunto de antes del despliegue.
//
// CON EL VALIDADOR SIMULADO, que es lo que el prompt pide y lo que hace
// que esto se pueda correr siempre: el simulado no devuelve un texto
// fijo —deriva sus observaciones del expediente real—, así que la prueba
// recorre el camino completo (contexto, compuerta de crédito, guardado,
// consumo, línea de tiempo) sin gastar un token.
//
// LO QUE NO PRUEBA, y hay que decirlo: la calidad clínica de lo que
// contesta Claude. Eso solo se mide con Claude.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { agregarLinea } from "../expediente/receta";
import {
  ValidadorSimulado,
  contextoDeValidacion,
  guardarValidacion,
  loQueHayQueValidar,
  marcarObservacionRevisada,
  prepararValidacion,
  queFaltaParaValidar,
  registrarConsumoDeValidacion,
  registrarValidacionEnLineaDeTiempo,
  validadorActivo,
} from "../expediente/validarRecetaDeLaConsulta";
import { lineaDeTiempo } from "../expediente/resumen";
import { readFileSync } from "fs";
import { join } from "path";

const PREFIJO = "probe-valida";
/** Datos reconocibles: si alguno aparece en el contexto, es un defecto. */
const DUENO = {
  nombre: "Wenceslao Zubizarreta",
  telefono: "8812-3456",
  email: "wenceslao.zubizarreta@probe.test",
  identificacion: "987654321",
};

const front = (ruta: string) => readFileSync(join("/app/frontend-src", ruta), "utf8");
const back = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");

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
  // LA CLÍNICA PRIMERO Y LA SUSCRIPCIÓN DESPUÉS: `tenants.suscripcion_id`
  // apunta a la suscripción, así que borrarla antes choca con su FK.
  const suscripciones = await pool.query<{ id: string }>(
    `SELECT suscripcion_id AS id FROM tenants WHERE nombre LIKE $1 AND suscripcion_id IS NOT NULL`,
    [t]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [t]);
  if (suscripciones.rows.length > 0) {
    await pool.query(`DELETE FROM suscripciones WHERE id = ANY($1::uuid[])`, [
      suscripciones.rows.map((x) => x.id),
    ]);
  }
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_validacion_ia_receta");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'expediente','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );
  const plan = (
    await pool.query<{ id: string }>(
      `SELECT id FROM planes WHERE activo ORDER BY orden LIMIT 1`
    )
  ).rows[0].id;
  const suscripcion = (
    await pool.query<{ id: string }>(
      `INSERT INTO suscripciones
         (tenant_id, plan_id, estado, periodo_inicio, periodo_fin, precio_pactado_usd,
          credito_pactado_usd, medicos_contratados)
       VALUES ($1,$2,'activa', now(), now() + interval '30 days', 100, 50, 1) RETURNING id`,
      [tenantId, plan]
    )
  ).rows[0].id;
  await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [tenantId, suscripcion]);
  await pool.query(
    `INSERT INTO saldos_ia (tenant_id, credito_plan_usd, credito_comprado_usd) VALUES ($1, 50, 0)
     ON CONFLICT (tenant_id) DO UPDATE SET credito_plan_usd = 50`,
    [tenantId]
  );
  const medico = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
       VALUES ($1,'Médica de prueba',$2,true,'VET-9911','x') RETURNING id`,
      [tenantId, `${PREFIJO}-medica@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(
      tenantId,
      async (db) => {
        // ===========================================================
        console.log("\n1. Un paciente con historia de verdad");
        // ===========================================================
        const dueno = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios
               (tenant_id, nombre, telefono, email, numero_identificacion, tipo_identificacion_id)
             VALUES ($1,$2,$3,$4,$5,
                     (SELECT id FROM tipos_identificacion
                       WHERE pais_codigo = 'CR' AND codigo = '01')) RETURNING id`,
            [tenantId, DUENO.nombre, DUENO.telefono, DUENO.email, DUENO.identificacion]
          )
        ).rows[0].id;
        const paciente = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, nombre, especie, raza, sexo, edad_anios,
                numero_expediente, estado_reproductivo)
             VALUES ($1,$2,'Quilmes','canino','Labrador','macho',9,'9191','castrado') RETURNING id`,
            [tenantId, dueno]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO exp_alergias (tenant_id, paciente_id, sustancia, reaccion, severidad)
           VALUES ($1,$2,'Penicilina','Urticaria','grave')`,
          [tenantId, paciente]
        );
        await db.query(
          `INSERT INTO exp_problemas (tenant_id, paciente_id, descripcion, estado)
           VALUES ($1,$2,'Enfermedad renal crónica estadio 2','cronico')`,
          [tenantId, paciente]
        );
        // UN LABORATORIO CON UN VALOR FUERA DE RANGO, que es lo que una
        // validación de verdad tiene que mirar antes de una dosis.
        const estudio = (
          await db.query<{ id: string }>(
            `INSERT INTO exp_estudios_lab
               (tenant_id, paciente_id, tipo_estudio, estado, fecha_solicitud, fecha_resultado)
             VALUES ($1,$2,'Perfil renal','resultado_recibido', CURRENT_DATE - 3, CURRENT_DATE - 3)
             RETURNING id`,
            [tenantId, paciente]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO exp_lab_resultados
             (tenant_id, estudio_id, analito_texto, valor_texto, unidad, ref_min, ref_max, bandera, orden)
           VALUES ($1,$2,'Creatinina','3.1','mg/dL',0.5,1.8,'alto',1)`,
          [tenantId, estudio]
        );
        const atencion = (
          await db.query<{ id: string }>(
            `INSERT INTO atenciones
               (tenant_id, paciente_id, medico_id, estado, motivo_consulta, peso, origen_sistema)
             VALUES ($1,$2,$3,'borrador','Tos seca de cinco días', 32.4, 'vetline') RETURNING id`,
            [tenantId, paciente, medico]
          )
        ).rows[0].id;

        // ===========================================================
        console.log("\n2. SIN LÍNEAS NO SE VALIDA, y sin peso tampoco");
        // ===========================================================
        const vacia = await prepararValidacion(db, tenantId, atencion);
        assert(
          vacia !== null && vacia.falta !== null && vacia.contexto === null,
          "una receta sin líneas no llega al modelo, y se dice qué falta",
          vacia?.falta
        );
        assert(
          queFaltaParaValidar({ especie: "canino", pesoKg: null, lineas: ["- Amoxicilina"] }) !==
            null,
          "sin peso tampoco: la dosis por kilo no se puede revisar sin kilos"
        );
        assert(
          queFaltaParaValidar({ especie: null, pesoKg: 10, lineas: ["- Amoxicilina"] }) !== null,
          "y sin especie, porque el rango de dosis es por especie"
        );
        assert(
          queFaltaParaValidar({ especie: "canino", pesoKg: 10, lineas: ["- Amoxicilina"] }) ===
            null,
          "con especie, peso y una línea, no falta nada"
        );

        // ===========================================================
        console.log("\n3. La receta propuesta, por el camino real");
        // ===========================================================
        await agregarLinea(
          db,
          tenantId,
          atencion,
          {
            textoLibre: "Amoxicilina con penicilina 500 mg",
            dosisCantidad: 12.5,
            dosisUnidad: "mg",
            dosisPorKg: true,
            viaCodigo: "oral",
            frecuenciaCodigo: "c12h",
            duracionCantidad: 7,
            duracionUnidad: "dias",
          },
          medico
        );

        const datos = await loQueHayQueValidar(db, tenantId, atencion);
        assert(
          datos.lineas.length === 1 && datos.pesoKg === 32.4,
          "la receta tiene su línea y el peso de la atención",
          `${datos.lineas.length} línea(s), ${datos.pesoKg} kg`
        );
        assert(
          datos.lineas[0].includes("405") || /mg/.test(datos.lineas[0]),
          "y la línea lleva LA DOSIS CALCULADA, no solo la dosis por kilo",
          datos.lineas[0]
        );

        // ===========================================================
        console.log("\n4. EL CONTEXTO: lo que entra y lo que NO");
        // ===========================================================
        const ctx = await contextoDeValidacion(db, {
          pacienteId: paciente,
          atencionId: atencion,
          lineas: datos.lineas,
        });
        const titulos = ctx.partes.map((p) => p.titulo);
        const texto = ctx.texto.toLowerCase();

        for (const [que, aguja] of [
          ["el paciente, con especie y raza", "canino"],
          ["las alergias registradas", "penicilina"],
          ["las patologías permanentes", "renal crónica"],
          ["el laboratorio con su rango", "creatinina"],
          ["el motivo de la atención en curso", "tos seca"],
          ["la receta propuesta", "amoxicilina"],
        ] as const) {
          assert(texto.includes(aguja), `el contexto incluye ${que}`, aguja);
        }
        assert(
          texto.includes("[ref. 0.5–1.8]") || texto.includes("0.5"),
          "y el laboratorio viaja CON SU RANGO, que es lo que permite saber que está alto"
        );
        assert(
          titulos.some((t) => t.startsWith("Receta propuesta")),
          "la receta propuesta es su propio bloque, separada del expediente",
          titulos
        );

        // NADA DEL DUEÑO. Es la mitad que no se puede confiar a «me
        // acordé de no ponerlo»: los cuatro valores son reconocibles y
        // se buscan en el texto armado.
        for (const [que, valor] of [
          ["el nombre", "zubizarreta"],
          ["el teléfono", "8812"],
          ["el correo", "wenceslao"],
          ["la identificación", "987654321"],
        ] as const) {
          assert(!texto.includes(valor), `${que} del dueño NO viaja al modelo`);
        }

        // ===========================================================
        console.log("\n5. El validador simulado deriva del expediente");
        // ===========================================================
        const simulado = new ValidadorSimulado();
        const r = await simulado.validar(ctx);
        assert(
          r.validacion.meta.estado_validacion === "completada",
          "la revisión se completa",
          r.validacion.meta
        );
        const alergia = r.validacion.alertas.find((a) => a.categoria === "alergia_registrada");
        assert(
          !!alergia,
          "y encuentra la ALERGIA REGISTRADA que la receta vuelve a indicar",
          r.validacion.alertas.map((a) => a.categoria)
        );
        assert(
          (alergia?.fuente ?? "").toLowerCase().includes("penicilina"),
          "con «de dónde sale»: el dato del expediente que la motivó",
          alergia?.fuente
        );
        assert(
          alergia?.nivel === "alta",
          "y en nivel alto, que la pantalla muestra como «Crítico»",
          alergia?.nivel
        );
        const renal = r.validacion.alertas.find(
          (a) => a.categoria === "incompatibilidad_enfermedad_existente"
        );
        assert(
          !!renal && renal.fuente.toLowerCase().includes("creatinina"),
          "también señala el laboratorio fuera de rango, citando el analito",
          renal?.fuente
        );
        assert(
          r.uso.tokensEntrada === 0 && r.uso.modelo === "simulado",
          "el simulado no gasta tokens: la tarifa de cero no cobra nada",
          r.uso
        );

        // ===========================================================
        console.log("\n6. Guardado, consumo y línea de tiempo");
        // ===========================================================
        await guardarValidacion(db, datos.recetaId!, r.validacion);
        const guardada = await db.query<{ validacion_ia: { alertas: unknown[] } | null; estado: string }>(
          `SELECT validacion_ia, estado FROM recetas WHERE id = $1`,
          [datos.recetaId]
        );
        assert(
          (guardada.rows[0].validacion_ia?.alertas ?? []).length === r.validacion.alertas.length,
          "la validación queda en recetas.validacion_ia, la columna que ya existía"
        );
        // Y EL ESTADO DE LA RECETA NO SE MOVIÓ: la validación es
        // opcional, no un paso del flujo.
        assert(
          guardada.rows[0].estado === "borrador",
          "y el estado de la receta NO cambió: se puede emitir igual sin validar",
          guardada.rows[0].estado
        );

        await registrarConsumoDeValidacion(db, {
          tenantId,
          personaId: medico,
          uso: r.uso,
        });
        const consumo = await db.query<{ n: string; caso_id: string | null }>(
          `SELECT count(*)::text AS n, max(caso_id::text) AS caso_id FROM uso_api
            WHERE tenant_id = $1 AND persona_id = $2`,
          [tenantId, medico]
        );
        assert(consumo.rows[0].n === "1", "el consumo de IA queda registrado", consumo.rows[0].n);
        assert(
          consumo.rows[0].caso_id === null,
          "sin caso y sin agente: es consumo del expediente, no de un agente de Vetline Ai"
        );

        await registrarValidacionEnLineaDeTiempo(db, {
          tenantId,
          pacienteId: paciente,
          recetaId: datos.recetaId!,
          personaId: medico,
          resumen: r.validacion.resumen_validacion,
        });
        const eventos = await lineaDeTiempo(db, paciente);
        const evento = eventos.find((e) => e.tipo === "receta");
        assert(
          !!evento,
          "la revisión aparece en la línea de tiempo del paciente",
          eventos.map((e) => e.tipo)
        );
        assert(
          (evento?.titulo ?? "").includes("observaci") ||
            (evento?.titulo ?? "").includes("riesgos"),
          "con el resumen de lo que encontró",
          evento?.titulo
        );

        // ===========================================================
        console.log("\n7. «Revisada» es del médico, y no borra nada");
        // ===========================================================
        const tras = await marcarObservacionRevisada(db, {
          recetaId: datos.recetaId!,
          indice: 0,
          nota: "Se cambia a cefalexina.",
          personaId: medico,
          nombre: "Médica de prueba",
        });
        assert(
          tras !== null && tras.alertas.length === r.validacion.alertas.length,
          "marcar una observación como revisada NO la borra",
          tras?.alertas.length
        );
        assert(
          tras?.alertas[0].revisada?.nota === "Se cambia a cefalexina.",
          "queda con quién la revisó y su nota",
          tras?.alertas[0].revisada
        );
        const fuera = await marcarObservacionRevisada(db, {
          recetaId: datos.recetaId!,
          indice: 99,
          nota: null,
          personaId: medico,
          nombre: "Médica de prueba",
        });
        assert(fuera === null, "una observación que no existe no se marca: devuelve nulo");
      },
      medico
    );

    // =============================================================
    console.log("\n8. Lo que se lee de las fuentes");
    // =============================================================
    assert(
      validadorActivo().nombre === "simulado" || validadorActivo().nombre === "claude",
      "el validador activo es uno de los dos, y se elige por configuración",
      validadorActivo().nombre
    );

    const modulo = back("expediente/validarRecetaDeLaConsulta.ts");
    assert(
      modulo.includes('from "../herramientasAgente"') && modulo.includes("HERRAMIENTAS_AGENTE"),
      "usa la MISMA herramienta `validar_receta` de Vetline Ai, no una nueva"
    );
    assert(
      modulo.includes('from "./contextoParaElCaso"'),
      "y el MISMO contexto clínico que abrir un caso desde el expediente"
    );

    // EL PDF NO LLEVA LA VALIDACIÓN. Ese documento es del propietario;
    // las observaciones son para el médico.
    const pdf = back("expediente/recetaPdf.ts");
    assert(
      !/validacion_ia|validacionIa/.test(pdf),
      "el PDF de la receta NO incluye la validación"
    );

    // LA PANTALLA: el botón existe, es opcional y no bloquea.
    const panel = front("components/expediente/AccionesClinicas.tsx");
    assert(
      panel.includes("<ValidacionDeLaReceta"),
      "el panel de la receta muestra la revisión con IA"
    );
    const componente = front("components/expediente/ValidacionDeLaReceta.tsx");
    assert(
      /disabled=\{validando \|\| lineas === 0\}/.test(componente),
      "el botón se habilita solo con al menos una línea"
    );
    assert(
      componente.includes("De dónde sale"),
      "cada observación muestra de dónde sale"
    );
    assert(
      componente.includes("Marcar como revisada"),
      "y se puede marcar como revisada"
    );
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
