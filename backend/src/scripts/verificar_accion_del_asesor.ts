/**
 * EL BOTÓN DE ACCIÓN DEL ASESOR: UNA SOLA VEZ — defectos del
 * 2026-11-30.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_accion_del_asesor.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PASÓ
 * ---------------------------------------------------------------------
 *
 * Miguel apretó el botón de acción de una respuesta del asesor y no
 * pasó nada visible —el resultado se agregaba como un turno nuevo al
 * final de la conversación, fuera de la vista—. Apretó tres veces y
 * quedaron TRES iniciativas idénticas: misma pregunta, misma campaña,
 * 23 clientes. Y tres campañas en borrador.
 *
 * La pantalla se arregló aparte («Creando…», la confirmación debajo del
 * botón, «Ejecutada ✓»). Esto prueba la otra mitad, la que importa
 * cuando hay dos pestañas o un doble clic rápido: que el BACKEND no
 * duplique.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA
 * ---------------------------------------------------------------------
 *
 * 1. LA MISMA ACCIÓN SOBRE LA MISMA RESPUESTA, TRES VECES, deja una
 *    iniciativa, una campaña y un segmento. Las dos repeticiones
 *    devuelven la que ya existe y lo dicen (`yaEstaba`).
 * 2. LA CONFIRMACIÓN NO SE SALTEA el duplicado: una acción igual desde
 *    OTRA respuesta no se bloquea —puede ser deliberado— pero pregunta,
 *    y solo crea cuando se insiste con `forzar`.
 * 3. EL VENCIMIENTO SE CUENTA EN EL DÍA DE LA CLÍNICA (D-010): creada
 *    hoy con horizonte de 30 días vence hoy + 30 en el reloj de la
 *    clínica, no del servidor.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ejecutarAccion } from "../asesor/acciones";
import { fechaHoyEnZona } from "../fecha";

const PREFIJO = "probe-accion";
const CR = "America/Costa_Rica";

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
  exigirEntornoDeDesarrollo("verificar_accion_del_asesor");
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
         VALUES ($1,'Dirección',$2,'x',false,NULL,'activo') RETURNING id`,
        [tenantId, `${PREFIJO}-direccion@probe.test`]
      )
    ).rows[0].id;
    const clientes: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      clientes.push(
        (
          await pool.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [tenantId, `Cliente ${i + 1}`, `8888000${i}`, `${PREFIJO}-c${i}@probe.test`]
          )
        ).rows[0].id
      );
    }

    // LAS DOS RESPUESTAS DEL ASESOR, DE VERDAD: `iniciativas.mensaje_id`
    // tiene FK a `agente_mensajes`, asi que no se puede inventar un
    // identificador. Y esta bien que la tenga: una iniciativa cuelga de
    // la respuesta que la propuso.
    const conversacion = (
      await pool.query<{ id: string }>(
        `INSERT INTO agente_conversaciones (tenant_id, persona_id, titulo, ruta)
         VALUES ($1,$2,'Prueba del asesor','/admin/iniciativas') RETURNING id`,
        [tenantId, persona]
      )
    ).rows[0].id;
    const mensajeDe = async (texto: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO agente_mensajes (tenant_id, conversacion_id, rol, texto,
                                        tokens_entrada, tokens_salida)
           VALUES ($1,$2,'asesor',$3,0,0) RETURNING id`,
          [tenantId, conversacion, texto]
        )
      ).rows[0].id;
    const respuestaUno = await mensajeDe("Hay 3 clientes en riesgo de irse.");
    const respuestaDos = await mensajeDe("Los mismos 3 clientes, preguntado de otra forma.");

    const ctx = {
      tenantId,
      personaId: persona,
      permisos: new Set<string>(["asesor.ejecutar"]),
      zonaHoraria: CR,
      entidad: null,
    };
    const lista = clientes.map((id) => ({ propietarioId: id }));
    const peticion = {
      accion: "campana_borrador" as const,
      confirmado: true,
      mensajeId: respuestaUno,
      titulo: "Clientes en riesgo de irse",
      diagnostico: "clientes_en_riesgo",
      lista,
      metrica: "venta_atribuida",
      horizonteDias: 30 as const,
    };

    // =================================================================
    console.log("\n=== 1. Tres clics, una sola campaña ===");
    const primera = await conAlcanceTenant(
      tenantId,
      (db) => ejecutarAccion(db, ctx, peticion),
      persona
    );
    assert(
      primera.ejecutada && !primera.yaEstaba,
      "la primera vez se ejecuta y crea",
      primera.descripcion.slice(0, 70)
    );
    assert(
      primera.clientes === 3 && !!primera.venceEn,
      "y devuelve cuántos clientes quedaron y cuándo se mide: es lo que la pantalla muestra",
      { clientes: primera.clientes, venceEn: primera.venceEn }
    );

    const segunda = await conAlcanceTenant(
      tenantId,
      (db) => ejecutarAccion(db, ctx, peticion),
      persona
    );
    const tercera = await conAlcanceTenant(
      tenantId,
      (db) => ejecutarAccion(db, ctx, peticion),
      persona
    );
    assert(
      segunda.yaEstaba === true && tercera.yaEstaba === true,
      "la segunda y la tercera dicen «ya estaba», no felicitan por algo que no pasó",
      { segunda: segunda.yaEstaba, tercera: tercera.yaEstaba }
    );
    assert(
      segunda.iniciativaId === primera.iniciativaId &&
        tercera.iniciativaId === primera.iniciativaId,
      "y devuelven LA MISMA iniciativa",
      { primera: primera.iniciativaId, segunda: segunda.iniciativaId }
    );

    const cuantas = await pool.query<{ ini: string; camp: string; seg: string }>(
      `SELECT (SELECT count(*)::text FROM iniciativas WHERE tenant_id = $1) AS ini,
              (SELECT count(*)::text FROM crm_campanas WHERE tenant_id = $1) AS camp,
              (SELECT count(*)::text FROM crm_segmentos WHERE tenant_id = $1) AS seg`,
      [tenantId]
    );
    assert(
      cuantas.rows[0].ini === "1" && cuantas.rows[0].camp === "1" && cuantas.rows[0].seg === "1",
      "UNA iniciativa, UNA campaña y UN segmento: tres clics ya no dejan tres de cada cosa",
      cuantas.rows[0]
    );

    // =================================================================
    console.log("\n=== 2. Una igual desde otra respuesta: pregunta, no bloquea ===");
    const otraRespuesta = {
      ...peticion,
      mensajeId: respuestaDos,
    };
    const pregunta = await conAlcanceTenant(
      tenantId,
      (db) => ejecutarAccion(db, ctx, otraRespuesta),
      persona
    );
    assert(
      pregunta.requiereConfirmacion === true && pregunta.ejecutada === false,
      "con una iniciativa igual EN CURSO, no crea: pregunta",
      pregunta.descripcion.slice(0, 80)
    );
    assert(
      /Ya hay una iniciativa igual en curso/.test(pregunta.descripcion),
      "y la pregunta dice desde cuándo y con cuántos clientes",
      pregunta.descripcion
    );
    // LA FECHA, LEGIBLE Y EN LA HORA DE LA CLÍNICA. Decía «desde el
    // 2026-12-01» a las 21:00 de Costa Rica del día 30: la forma en que
    // la base la guarda, y encima el día de UTC.
    assert(
      /desde el \d{2} [a-z]{3} \d{4}/.test(pregunta.descripcion) &&
        !/\d{4}-\d{2}-\d{2}/.test(pregunta.descripcion),
      "con la fecha escrita para leer —«30 nov 2026»— y en el día de la clínica, no en el de UTC",
      pregunta.descripcion
    );
    const sinCambios = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM iniciativas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      sinCambios.rows[0].n === "1",
      "preguntar no crea nada: sigue habiendo una",
      sinCambios.rows[0].n
    );

    const forzada = await conAlcanceTenant(
      tenantId,
      (db) => ejecutarAccion(db, ctx, { ...otraRespuesta, forzar: true }),
      persona
    );
    assert(
      forzada.ejecutada && !forzada.yaEstaba,
      "y con «crear otra de todos modos» sí se crea: repetirle una campaña a los mismos clientes puede ser deliberado",
      forzada.descripcion.slice(0, 60)
    );
    const dosAhora = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM iniciativas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(dosAhora.rows[0].n === "2", "ahora hay dos, porque alguien lo decidió", dosAhora.rows[0].n);

    // =================================================================
    console.log("\n=== 3. El vencimiento se cuenta en el día de la clínica ===");
    const hoyCr = fechaHoyEnZona(CR);
    const esperado = new Date(`${hoyCr}T00:00:00Z`);
    esperado.setUTCDate(esperado.getUTCDate() + 30);
    const esperadoIso = esperado.toISOString().slice(0, 10);
    assert(
      primera.venceEn === esperadoIso,
      "creada hoy con horizonte de 30 días vence hoy + 30 EN EL RELOJ DE LA CLÍNICA (D-010)",
      { venceEn: primera.venceEn, esperado: esperadoIso, hoyEnLaClinica: hoyCr }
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
