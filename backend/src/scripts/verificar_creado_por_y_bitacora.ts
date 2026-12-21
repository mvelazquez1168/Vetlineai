// QUIÉN CREÓ LA FICHA, Y QUÉ CONTESTÓ EL SISTEMA — pedido del 15/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_creado_por_y_bitacora.ts
//
// SIN --transpile-only.
//
// LO QUE TIENE QUE SOSTENER:
//
//   · un alta de propietario guarda `creado_por` con quien la hizo;
//   · un alta de paciente, lo mismo;
//   · `atenciones` NO lleva la columna, y el motivo está en la migración:
//     `medico_id` ya lo dice;
//   · la bitácora guarda el CÓDIGO de respuesta, también cuando no es
//     2xx —antes esas filas no existían—;
//   · y el MENSAJE cuando hubo error, que es lo que la persona vio;
//   · un 2xx NO copia el cuerpo de la respuesta a la bitácora;
//   · el relleno desde la bitácora toma la PRIMERA fila, no la última.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { crearPropietario } from "../clientes/altaPropietario";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-creado-por";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_creado_por_y_bitacora");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  const persona = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
       VALUES ($1,'Recepción de prueba',$2,'x',true,false) RETURNING id`,
      [tenantId, `${PREFIJO}-recepcion@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. EL ALTA GUARDA QUIÉN LA HIZO");
    // ===============================================================
    const creado = await conAlcanceTenant(tenantId, (db) =>
      crearPropietario(db, tenantId, { nombre: "Soledad Pizarro Alfaro" }, persona)
    );
    const p = await pool.query<{ creado_por: string | null }>(
      `SELECT creado_por FROM propietarios WHERE id = $1`,
      [creado.id]
    );
    assert(
      p.rows[0].creado_por === persona,
      "el alta de propietario guarda `creado_por` con la persona que la hizo",
      p.rows[0].creado_por
    );

    // SIN PERSONA NO SE INVENTA UNA. Pasa en el alta desde la migración
    // y en la ficha de paso: ahí la columna queda nula, que es la
    // verdad.
    const sinPersona = await conAlcanceTenant(tenantId, (db) =>
      crearPropietario(db, tenantId, { nombre: "Importado Sin Autor" })
    );
    const sp = await pool.query<{ creado_por: string | null }>(
      `SELECT creado_por FROM propietarios WHERE id = $1`,
      [sinPersona.id]
    );
    assert(
      sp.rows[0].creado_por === null,
      "y sin persona queda NULL, no se le adjudica a nadie",
      sp.rows[0].creado_por
    );

    // ===============================================================
    console.log("\n2. LAS TRES TABLAS, COMO QUEDARON");
    // ===============================================================
    const cols = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.columns
        WHERE column_name = 'creado_por'
          AND table_name IN ('propietarios','pacientes','atenciones')
        ORDER BY 1`
    );
    const conColumna = cols.rows.map((f) => f.table_name);
    assert(
      conColumna.includes("propietarios") && conColumna.includes("pacientes"),
      "propietarios y pacientes tienen la columna",
      conColumna
    );
    // ATENCIONES NO, Y ES LA RESPUESTA A LA REVISIÓN QUE MIGUEL PIDIÓ:
    // `medico_id` ya dice quién la creó. Dos columnas para el mismo dato
    // son dos que un día no van a coincidir.
    assert(
      !conColumna.includes("atenciones"),
      "atenciones NO la tiene: `medico_id` ya dice quién abrió la atención"
    );
    const medico = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM information_schema.columns
        WHERE table_name = 'atenciones' AND column_name = 'medico_id'`
    );
    assert(medico.rows[0].n === "1", "y esa columna existe de verdad", medico.rows[0].n);

    // ===============================================================
    console.log("\n3. LA BITÁCORA GUARDA EL RESULTADO");
    // ===============================================================
    // Se prueba la función que arma el detalle, con los cuatro casos que
    // de verdad ocurren. No se levanta un servidor: lo que cambió es la
    // decisión de qué se escribe, y eso es esta función.
    const { resultadoDeLaRespuesta } = await import("../middleware/auditoria");

    assert(
      JSON.stringify(resultadoDeLaRespuesta(201, { propietario: { id: "x", nombre: "Ana" } })) ===
        JSON.stringify({ codigo: 201 }),
      "un 201 guarda el código y NO copia el cuerpo de la respuesta"
    );
    const conflicto = resultadoDeLaRespuesta(409, {
      error: "Ya existe una cuenta con ese correo.",
    });
    assert(
      conflicto.codigo === 409 && conflicto.mensaje === "Ya existe una cuenta con ese correo.",
      "un 409 guarda el código Y el mensaje que vio la persona",
      conflicto
    );
    assert(
      JSON.stringify(resultadoDeLaRespuesta(500, null)) === JSON.stringify({ codigo: 500 }),
      "un 500 sin cuerpo se guarda igual, con el código solo"
    );
    const largo = resultadoDeLaRespuesta(400, { error: "x".repeat(900) });
    assert(
      (largo.mensaje ?? "").length === 500,
      "un mensaje larguísimo se recorta a 500: la bitácora no es un log de texto",
      (largo.mensaje ?? "").length
    );
    // LOS TRES NOMBRES que los handlers de este backend usan para el
    // mensaje de error. Si mañana aparece un cuarto, esta aserción es la
    // que avisa que el detalle quedó sin mensaje.
    for (const campo of ["error", "mensaje", "message"]) {
      const r = resultadoDeLaRespuesta(422, { [campo]: "Falta la cédula." });
      assert(r.mensaje === "Falta la cédula.", `toma el mensaje de \`${campo}\``, r);
    }

    // ===============================================================
    console.log("\n4. EL RELLENO TOMA LA PRIMERA FILA, NO LA ÚLTIMA");
    // ===============================================================
    const otra = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico)
         VALUES ($1,'Quien edito despues',$2,'x',false) RETURNING id`,
        [tenantId, `${PREFIJO}-otra@probe.test`]
      )
    ).rows[0].id;
    const viejo = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'Ficha Vieja Sin Autor')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    // El alta primero, la edición después: el relleno tiene que elegir
    // la primera.
    await pool.query(
      `INSERT INTO bitacora_auditoria (tenant_id, persona_id, accion, entidad, entidad_id, creado_en)
       VALUES ($1,$2,'POST /api/propietarios','propietarios',$3, now() - interval '2 days'),
              ($1,$4,'PATCH /api/propietarios/x','propietarios',$3, now() - interval '1 day')`,
      [tenantId, persona, viejo, otra]
    );
    // El mismo SQL de la migración 304, para que la aserción pruebe lo
    // que la migración hace y no una copia parecida.
    await pool.query(
      `WITH primera_alta AS (
         SELECT DISTINCT ON (b.entidad_id) b.entidad_id, b.persona_id, b.tenant_id
           FROM bitacora_auditoria b
          WHERE b.persona_id IS NOT NULL AND b.entidad_id IS NOT NULL
            AND b.accion LIKE 'POST %' AND b.accion LIKE '%propietarios%'
          ORDER BY b.entidad_id, b.creado_en
       )
       UPDATE propietarios p SET creado_por = a.persona_id
         FROM primera_alta a
        WHERE p.id = a.entidad_id AND p.tenant_id = a.tenant_id AND p.creado_por IS NULL`
    );
    const relleno = await pool.query<{ creado_por: string | null }>(
      `SELECT creado_por FROM propietarios WHERE id = $1`,
      [viejo]
    );
    assert(
      relleno.rows[0].creado_por === persona,
      "el relleno pone a quien dio el alta, no a quien editó después",
      relleno.rows[0].creado_por === otra ? "tomó la edición" : relleno.rows[0].creado_por
    );
  } catch (e) {
    // UN ERROR ES UN FALLO, NO UNA SALIDA LIMPIA. Mismo defecto que
    // `verificar_cierre_de_atencion.ts` tuvo el 15/12: si el `try` lanza,
    // el `finally` corre igual y `process.exit(ok ? 0 : 1)` sale CON CERO
    // con la mitad de las secciones sin ejecutar.
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
