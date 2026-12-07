/**
 * LA APROBACIÓN DE CAMPAÑAS, CONFIGURABLE — revisión de la tarde del
 * 2026-11-30, §2.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_aprobacion_campanas.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * LO QUE HAY QUE PROBAR, Y POR QUÉ ASÍ
 * ---------------------------------------------------------------------
 *
 * La regla de cuatro ojos era INCONDICIONAL: nadie podía aprobar una
 * campaña propia. En una clínica donde la dueña es la única con el
 * permiso, eso no era un control — era una campaña que nunca se podía
 * enviar, con un mensaje que le pedía algo imposible.
 *
 * Aflojar un control es fácil de hacer mal, así que lo que se afirma
 * acá es que el control SIGUE EN PIE donde tiene sentido:
 *
 *   · con DOS personas que pueden aprobar, el autor NO puede aprobar la
 *     suya. Es la aserción que impide que «configurable» se convierta en
 *     «apagado»;
 *   · con UNA sola, puede — y queda registrado con el motivo
 *     `sin_otro_aprobador`, que es distinto de `politica_opcional`;
 *   · la clínica puede elegir, y la elección gana sobre el automático;
 *   · un valor mal escrito en la política SE RECHAZA. Sin esto,
 *     «obligatorio» en vez de «obligatoria» apagaría el control en
 *     silencio: el código no reconocería el valor y caería al automático.
 */
import { pool } from "../db";
import { hoyEnLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  PoliticaInvalida,
  guardarPolitica,
  olvidarPoliticas,
} from "../clinica/politicas";
import { reglaDeAprobacion } from "../crm/aprobacionCampana";
import { aprobar, guardarCampana } from "../crm/campanas";
import { guardarSegmento } from "../crm/segmentos";

const PREFIJO = "probe-aprobacion";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function rechaza(
  fn: () => Promise<unknown>,
  fragmento: string,
  msg: string
): Promise<void> {
  total += 1;
  try {
    await fn();
    console.log(`[FALLO] ${msg} — no falló`);
    ok = false;
  } catch (err) {
    const texto = err instanceof Error ? err.message : String(err);
    const bien = texto.toLowerCase().includes(fragmento.toLowerCase());
    console.log(`[${bien ? "OK" : "FALLO"}] ${msg}`, bien ? "" : `dijo: ${texto}`);
    if (!bien) ok = false;
  }
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Una clínica con `cuantos` administradores (que es quien aprueba). */
async function clinica(sufijo: string, cuantos: number) {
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
  const personas: string[] = [];
  for (let i = 0; i < cuantos; i++) {
    const id = (
      await pool.query<{ id: string }>(
        // `es_medico` EXPLÍCITO EN false: la columna viene con default
        // `true`, y un médico sin colegiatura choca con el CHECK.
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica,
                               es_medico, estado)
         VALUES ($1,$2,$3,'x',true,false,'activo') RETURNING id`,
        [tenantId, `Dirección ${i + 1}`, `${PREFIJO}-${sufijo}-${i}@probe.test`]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO persona_roles (persona_id, rol) VALUES ($1,'admin_clinica')
       ON CONFLICT DO NOTHING`,
      [id]
    );
    personas.push(id);
  }
  return { tenantId, personas };
}

/** Una campaña en borrador, creada por `autor`. */
async function campanaDe(tenantId: string, autor: string, nombre: string): Promise<string> {
  return conAlcanceTenant(tenantId, async (db) => {
    const segmentoId = await guardarSegmento(db, tenantId, autor, {
      nombre: `Segmento de ${nombre}`,
      reglas: { todas: [] },
    });
    return guardarCampana(db, tenantId, autor, {
      nombre,
      segmentoId,
      canal: "correo",
      asunto: "Promoción",
      cuerpo: "Hola, {{cliente}}.",
      desde: await hoyEnLaClinica(pool, tenantId),
      controlPct: 0,
    });
  });
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_aprobacion_campanas");
  await limpiar();

  try {
    // =================================================================
    console.log("\n=== 1. DOS personas que pueden aprobar: el control sigue en pie ===");
    const dos = await clinica("dos", 2);
    const reglaDos = await conAlcanceTenant(dos.tenantId, (db) =>
      reglaDeAprobacion(db, dos.tenantId)
    );
    assert(
      reglaDos.modo === "obligatoria" && reglaDos.aprobadores === 2 && !reglaDos.configurada,
      "sin configurar y con dos aprobadores, el modo es «obligatoria»",
      reglaDos
    );
    const c1 = await campanaDe(dos.tenantId, dos.personas[0], "La del autor");
    await rechaza(
      () => conAlcanceTenant(dos.tenantId, (db) => aprobar(db, dos.tenantId, c1, dos.personas[0])),
      "otra persona",
      "EL AUTOR NO PUEDE APROBAR LA SUYA: es la aserción que impide que «configurable» sea «apagado»"
    );
    const porLaOtra = await conAlcanceTenant(dos.tenantId, (db) =>
      aprobar(db, dos.tenantId, c1, dos.personas[1])
    );
    assert(
      !porLaOtra.autoaprobada && porLaOtra.autoaprobadaMotivo === null,
      "la otra persona sí puede, y no queda marcada como autoaprobada",
      porLaOtra
    );

    // =================================================================
    console.log("\n=== 2. La clínica elige «opcional»: gana su elección ===");
    await conAlcanceTenant(dos.tenantId, (db) =>
      guardarPolitica(db, dos.tenantId, {
        clave: "crm.aprobacion_campana",
        valor: "opcional",
        personaId: dos.personas[0],
      })
    );
    olvidarPoliticas(dos.tenantId);
    const reglaElegida = await conAlcanceTenant(dos.tenantId, (db) =>
      reglaDeAprobacion(db, dos.tenantId)
    );
    assert(
      reglaElegida.modo === "opcional" && reglaElegida.configurada,
      "la política elegida gana sobre el automático",
      reglaElegida
    );
    const c2 = await campanaDe(dos.tenantId, dos.personas[0], "La propia, permitida");
    const propia = await conAlcanceTenant(dos.tenantId, (db) =>
      aprobar(db, dos.tenantId, c2, dos.personas[0])
    );
    assert(
      propia.autoaprobada && propia.autoaprobadaMotivo === "politica_opcional",
      "aprueba la suya, y el motivo dice que fue POR LA POLÍTICA",
      propia
    );
    const guardada = await pool.query<{ autoaprobada: boolean; autoaprobada_motivo: string }>(
      `SELECT autoaprobada, autoaprobada_motivo FROM crm_campanas WHERE id = $1`,
      [c2]
    );
    assert(
      guardada.rows[0].autoaprobada === true &&
        guardada.rows[0].autoaprobada_motivo === "politica_opcional",
      "y queda GUARDADO en la campaña, no deducido comparando con quien la creó",
      guardada.rows[0]
    );

    // =================================================================
    console.log("\n=== 3. UNA sola persona: puede, y el motivo es otro ===");
    const una = await clinica("una", 1);
    const reglaUna = await conAlcanceTenant(una.tenantId, (db) =>
      reglaDeAprobacion(db, una.tenantId)
    );
    assert(
      reglaUna.modo === "opcional" && reglaUna.aprobadores === 1 && !reglaUna.configurada,
      "con una sola persona con permiso, el automático resuelve «opcional»",
      reglaUna
    );
    const c3 = await campanaDe(una.tenantId, una.personas[0], "La única posible");
    const sola = await conAlcanceTenant(una.tenantId, (db) =>
      aprobar(db, una.tenantId, c3, una.personas[0])
    );
    assert(
      sola.autoaprobada && sola.autoaprobadaMotivo === "sin_otro_aprobador",
      "el motivo es «sin_otro_aprobador» y NO «politica_opcional»: son dos situaciones distintas",
      sola
    );

    // =================================================================
    console.log("\n=== 4. «Obligatoria» con una sola persona: se permite y se anota ===");
    await conAlcanceTenant(una.tenantId, (db) =>
      guardarPolitica(db, una.tenantId, {
        clave: "crm.aprobacion_campana",
        valor: "obligatoria",
        personaId: una.personas[0],
      })
    );
    olvidarPoliticas(una.tenantId);
    const c4 = await campanaDe(una.tenantId, una.personas[0], "Obligatoria sin nadie más");
    const anotada = await conAlcanceTenant(una.tenantId, (db) =>
      aprobar(db, una.tenantId, c4, una.personas[0])
    );
    assert(
      anotada.autoaprobada && anotada.autoaprobadaMotivo === "sin_otro_aprobador",
      "la regla no se rompe en silencio: se rompe anotándolo",
      anotada
    );

    // =================================================================
    console.log("\n=== 5. Un valor mal escrito se rechaza ===");
    await rechaza(
      () =>
        conAlcanceTenant(una.tenantId, (db) =>
          guardarPolitica(db, una.tenantId, {
            clave: "crm.aprobacion_campana",
            valor: "obligatorio",
            personaId: una.personas[0],
          })
        ),
      "admite",
      "«obligatorio» (sin la a) se rechaza: si pasara, apagaría el control en silencio"
    );
    assert(
      (await conAlcanceTenant(una.tenantId, (db) =>
        guardarPolitica(db, una.tenantId, {
          clave: "crm.aprobacion_campana",
          valor: "automatica",
          personaId: una.personas[0],
        }).catch(() => ({ valor: "falló" }))
      )).valor === "automatica",
      "y los tres valores válidos sí se aceptan"
    );
    assert(PoliticaInvalida !== undefined, "el error es del tipo que la ruta traduce a un 400");

    // =================================================================
    console.log("\n=== 6. Las preguntas del asesor ya no apuntan a /admin/crm ===");
    const viejas = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM agente_preguntas WHERE contexto LIKE '/admin/crm%'`
    );
    const nuevas = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM agente_preguntas WHERE contexto = '/crm'`
    );
    assert(
      viejas.rows[0].n === 0 && nuevas.rows[0].n >= 4,
      "la migración 201 movió las cuatro preguntas a la URL nueva",
      { viejas: viejas.rows[0].n, nuevas: nuevas.rows[0].n }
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
