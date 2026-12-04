// Verificador: ABRIR UN CASO DE VETLINE AI DESDE EL EXPEDIENTE (#79).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_caso_desde_expediente.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LAS DOS ASERCIONES QUE NO PUEDEN FALTAR
// ---------------------------------------------------------------------
//
//   1. **El caso no lleva NADA del dueño.** El cliente de prueba se
//      llama «Wenceslao Zubizarreta», con teléfono y correo
//      reconocibles, y el verificador los busca en el texto armado. Es
//      la única forma de que siga siendo cierto dentro de tres cambios:
//      «me acordé de no ponerlo» no es una garantía.
//   2. **Un médico solo puede usar SUS agentes.** Con dos agentes
//      habilitados en la clínica y uno asignado, el médico ve uno, y
//      pedir el otro se rechaza.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { opcionesParaAbrirCaso } from "../expediente/casoDesdeExpediente";
import { CasoNoPermitido, crearCasoDeVetlineAi } from "../casos/crearCaso";

const PREFIJO = "probe-caso-exp";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const DUENO = {
  nombre: "Wenceslao Zubizarreta",
  telefono: "8812-3456",
  email: "wenceslao.zubizarreta@probe.test",
  identificacion: "1-9876-5432",
};

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  await pool.query(`DELETE FROM agentes WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_caso_desde_expediente");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,'expediente','habilitado')
     ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  // LA SUSCRIPCIÓN, porque la creación la mira. Se toma el plan que haya
  // y se la deja activa: lo que se prueba acá no es el cobro.
  const plan = await pool.query<{ id: string }>(`SELECT id FROM planes WHERE activo ORDER BY orden LIMIT 1`);
  if (plan.rows[0]) {
    const sus = await pool.query<{ id: string }>(
      // `precio_pactado_usd` es NOT NULL: la suscripción guarda el
      // precio con el que se firmó, no el del plan de hoy. Se pone 0
      // porque acá no se prueba el cobro.
      // Las cuatro columnas NOT NULL sin valor por omisión: la
      // suscripción guarda lo que se pactó, no lo que el plan dice hoy.
      // Van en cero/uno porque acá no se prueba el cobro.
      `INSERT INTO suscripciones
         (tenant_id, plan_id, estado, periodo_inicio, periodo_fin,
          precio_pactado_usd, credito_pactado_usd, medicos_contratados)
       VALUES ($1,$2,'activa', now(), now() + interval '30 days', 0, 100, 1) RETURNING id`,
      [tenantId, plan.rows[0].id]
    );
    await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [
      tenantId,
      sus.rows[0].id,
    ]);
  }

  const medico = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
       VALUES ($1,'Dra. Probe',$2,true,'CR-9999','sin-login-de-prueba') RETURNING id`,
      [tenantId, `${PREFIJO}-medica@probe.test`]
    )
  ).rows[0].id;

  // DOS AGENTES EN LA CLÍNICA, UNO PARA LA MÉDICA. Es el escenario que
  // prueba el punto 3 del prompt: «solo los suyos».
  const agentes: string[] = [];
  for (const nombre of [`${PREFIJO}-agente-mio`, `${PREFIJO}-agente-ajeno`]) {
    const a = await pool.query<{ id: string }>(
      `INSERT INTO agentes (nombre, slug, especialidad, descripcion, system_prompt, estado)
       VALUES ($1,$2,'general','de prueba','sos de prueba','activo') RETURNING id`,
      [nombre, nombre]
    );
    agentes.push(a.rows[0].id);
    await pool.query(
      `INSERT INTO tenant_agentes (tenant_id, agente_id, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, a.rows[0].id]
    );
  }
  await pool.query(
    `INSERT INTO medico_agente (persona_id, agente_id, habilitado) VALUES ($1,$2,true)`,
    [medico, agentes[0]]
  );

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. El paciente, con historia de verdad");
      // =============================================================
      const dueno = (
        await db.query<{ id: string }>(
          // EL CHECK «identificacion_ambos_o_ninguno»: el número sin su
          // tipo no se puede guardar, y es correcto —un número suelto no
          // identifica nada—.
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
             (tenant_id, propietario_id, nombre, especie, sexo, edad_anios, numero_expediente,
              estado_reproductivo)
           VALUES ($1,$2,'Quilmes','canino','macho',9,'7777','castrado') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO exp_alergias (tenant_id, paciente_id, sustancia, reaccion, severidad)
         VALUES ($1,$2,'Penicilina','Urticaria','grave')`,
        [tenantId, paciente]
      );
      const atencion = (
        await db.query<{ id: string }>(
          `INSERT INTO atenciones
             (tenant_id, paciente_id, medico_id, estado, motivo_consulta, origen_sistema)
           VALUES ($1,$2,$3,'borrador','Tos seca de cinco días','vetline') RETURNING id`,
          [tenantId, paciente, medico]
        )
      ).rows[0].id;

      // =============================================================
      console.log("\n2. Lo que el botón sabe antes de dibujarse");
      // =============================================================
      const o = await opcionesParaAbrirCaso(db, {
        tenantId,
        pacienteId: paciente,
        personaId: medico,
      });
      assert(o.vetlineAiActivo, "la clínica tiene Vetline Ai: dos agentes habilitados");
      assert(
        o.agentes.length === 1 && o.agentes[0].id === agentes[0],
        "LA MÉDICA VE SOLO SU AGENTE, aunque la clínica tenga dos",
        o.agentes.map((a) => a.nombre)
      );
      assert(o.casoAbierto === null, "y el paciente todavía no tiene ningún caso abierto");
      assert(
        o.contexto.atencionAbiertaId === atencion,
        "el contexto encontró la atención en curso",
        o.contexto.atencionAbiertaId
      );
      assert(
        o.contexto.texto.includes("Quilmes") || o.contexto.texto.includes("canino"),
        "el contexto trae los datos del paciente",
        o.contexto.partes.map((p) => p.titulo)
      );
      assert(
        o.contexto.texto.toLowerCase().includes("penicilina"),
        "y sus alergias, que es lo que no se puede olvidar"
      );

      // =============================================================
      console.log("\n3. NADA DEL DUEÑO viaja al agente");
      // =============================================================
      const texto = o.contexto.texto.toLowerCase();
      for (const [que, valor] of [
        ["el nombre", "zubizarreta"],
        ["el teléfono", "8812"],
        ["el correo", "wenceslao"],
        ["la identificación", "9876"],
      ] as const) {
        assert(!texto.includes(valor), `${que} del dueño NO está en el texto del caso`);
      }

      // =============================================================
      console.log("\n3 bis. SIN SALDO SE AVISA ANTES DE CREAR");
      // =============================================================
      // Esta clínica de prueba no tiene fila en `saldos_ia`, y la
      // verificación previa rechaza por seguridad —fail-closed—. Es
      // exactamente el caso que el prompt pide probar: que se diga
      // ANTES, no después de que el médico escriba su pregunta.
      assert(
        !o.credito.permitido && !!o.credito.motivo,
        "sin saldo de IA, el botón lo dice antes de crear el caso",
        o.credito
      );

      // Y CON CRÉDITO, deja pasar. Sin esta mitad, la aserción de arriba
      // pasaría igual con un «permitido: false» pegado para siempre.
      await pool.query(
        `INSERT INTO saldos_ia (tenant_id, credito_plan_usd, credito_comprado_usd)
         VALUES ($1, 50, 0)
         ON CONFLICT (tenant_id) DO UPDATE SET credito_plan_usd = 50`,
        [tenantId]
      );
      const conSaldo = await opcionesParaAbrirCaso(db, {
        tenantId,
        pacienteId: paciente,
        personaId: medico,
      });
      assert(
        conSaldo.credito.permitido && conSaldo.credito.motivo === null,
        "y con crédito, deja abrir el caso",
        conSaldo.credito
      );

      // =============================================================
      console.log("\n4. El caso se crea, ligado a la atención");
      // =============================================================
      const caso = await crearCasoDeVetlineAi(db, {
        tenantId,
        personaId: medico,
        pacienteId: paciente,
        agenteId: agentes[0],
        motivo: "Tos seca de cinco días",
        atencionId: atencion,
      });
      assert(!!caso.id, "el caso existe", caso.numero_expediente);
      const guardado = await db.query<{ atencion_id: string | null; estado: string }>(
        `SELECT atencion_id, estado FROM casos WHERE id = $1`,
        [caso.id]
      );
      assert(
        guardado.rows[0].atencion_id === atencion,
        "y quedó ligado a ESA atención (migración 241): sin esto, «¿de qué consulta salió?» no se puede contestar"
      );
      assert(guardado.rows[0].estado === "triage", "nace en triage, como el del wizard");

      const enLaLinea = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_interacciones
          WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'caso_abierto'`,
        [tenantId, paciente]
      );
      assert(
        enLaLinea.rows[0].n === "1",
        "y aparece en la línea de tiempo del paciente, que es por donde el expediente lo encuentra"
      );

      // =============================================================
      console.log("\n5. Sin duplicados: se ofrece continuar");
      // =============================================================
      const o2 = await opcionesParaAbrirCaso(db, {
        tenantId,
        pacienteId: paciente,
        personaId: medico,
      });
      assert(
        o2.casoAbierto?.id === caso.id,
        "ahora el botón ofrece CONTINUAR el caso abierto, no abrir otro",
        o2.casoAbierto
      );
      assert(
        o2.casoAbierto?.agenteId === agentes[0],
        "con el agente del caso, que es lo que la pantalla necesita para llegar a él"
      );

      // =============================================================
      console.log("\n6. LAS GUARDAS, vistas fallar");
      // =============================================================
      let ajeno = false;
      try {
        await crearCasoDeVetlineAi(db, {
          tenantId,
          personaId: medico,
          pacienteId: paciente,
          agenteId: agentes[1],
          motivo: "Probando con el agente que no es mío",
        });
      } catch (e) {
        ajeno = e instanceof CasoNoPermitido && e.estado === 403;
      }
      assert(ajeno, "un agente que la médica NO tiene asignado se rechaza con 403");

      // Y el agente que la clínica deshabilitó, aunque el médico lo
      // tenga: es el chequeo que una copia de la creación habría
      // perdido.
      await pool.query(
        `UPDATE tenant_agentes SET estado = 'deshabilitado'
          WHERE tenant_id = $1 AND agente_id = $2`,
        [tenantId, agentes[0]]
      );
      let deshabilitado = false;
      try {
        await crearCasoDeVetlineAi(db, {
          tenantId,
          personaId: medico,
          pacienteId: paciente,
          agenteId: agentes[0],
          motivo: "Con el agente que la clínica apagó",
        });
      } catch (e) {
        deshabilitado = e instanceof CasoNoPermitido && e.estado === 403;
      }
      assert(
        deshabilitado,
        "y un agente que la CLÍNICA deshabilitó también, aunque el médico lo tenga asignado"
      );
      await pool.query(
        `UPDATE tenant_agentes SET estado = 'habilitado'
          WHERE tenant_id = $1 AND agente_id = $2`,
        [tenantId, agentes[0]]
      );

      // =============================================================
      console.log("\n7. Un médico sin agentes: no se le ofrece nada");
      // =============================================================
      const otroMedico = (
        await pool.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
           VALUES ($1,'Dr. Sin Agentes',$2,true,'CR-8888','sin-login-de-prueba') RETURNING id`,
          [tenantId, `${PREFIJO}-sinagentes@probe.test`]
        )
      ).rows[0].id;
      const o3 = await opcionesParaAbrirCaso(db, {
        tenantId,
        pacienteId: paciente,
        personaId: otroMedico,
      });
      assert(
        o3.vetlineAiActivo && o3.agentes.length === 0,
        "la clínica tiene Vetline Ai pero este médico no tiene ninguno: la pantalla explica, no ofrece",
        o3.agentes
      );

      // =============================================================
      console.log("\n8. Una clínica sin Vetline Ai no ve nada");
      // =============================================================
      await pool.query(`UPDATE tenant_agentes SET estado = 'deshabilitado' WHERE tenant_id = $1`, [
        tenantId,
      ]);
      const o4 = await opcionesParaAbrirCaso(db, {
        tenantId,
        pacienteId: paciente,
        personaId: medico,
      });
      assert(
        !o4.vetlineAiActivo && o4.agentes.length === 0,
        "sin agentes habilitados, `vetlineAiActivo` es false y la pantalla no dibuja nada"
      );
    });

    // =============================================================
    console.log("\n9. La creación NO está duplicada");
    // =============================================================
    const rutaCasos = readFileSync(join(__dirname, "../routes/casos.routes.ts"), "utf8");
    assert(
      rutaCasos.includes("crearCasoDeVetlineAi"),
      "el wizard de «Nuevo caso» llama al punto único"
    );
    assert(
      !/INSERT INTO casos\s*\n?\s*\(tenant_id/.test(rutaCasos),
      "y ya no tiene su propio INSERT en casos",
      rutaCasos.includes("INSERT INTO casos")
    );
    const rutaExpediente = readFileSync(join(__dirname, "../routes/expediente.routes.ts"), "utf8");
    assert(
      rutaExpediente.includes("crearCasoDeVetlineAi"),
      "y el expediente llama al mismo punto, no a una creación propia"
    );

    const front = (ruta: string) => readFileSync(join("/app/frontend-src", ruta), "utf8");
    const boton = front("components/expediente/AbrirCasoConIA.tsx");
    assert(
      boton.includes("if (!esMedico || !opciones || !opciones.vetlineAiActivo) return null"),
      "el botón no se dibuja sin Vetline Ai ni para quien no es médico"
    );
    assert(
      boton.includes("Continuar el caso") && boton.includes("Abrir uno nuevo"),
      "con un caso abierto ofrece continuar, y abrir otro como segunda opción"
    );
    assert(
      boton.includes("pedir la asignación al administrador") ||
        boton.includes("asigne al menos un agente"),
      "sin agentes explica qué hacer en vez de ofrecer lo que no se puede usar"
    );
    assert(
      boton.includes("consume crédito de IA"),
      "y dice que conversar consume crédito"
    );
    for (const [donde, archivo] of [
      ["la atención en curso", "components/expediente/AtencionActual.tsx"],
      ["la pestaña de casos", "components/expediente/PestanasExpediente.tsx"],
      ["la cabecera de la ficha", "pages/pacientes/FichaPaciente.tsx"],
    ] as const) {
      assert(front(archivo).includes("<AbrirCasoConIA"), `el botón está en ${donde}`);
    }
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${total} aserciones. ${ok ? "TODO BIEN." : "HAY FALLOS."}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
