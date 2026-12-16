// LA EVALUACIÓN SE GUARDA, Y LA ATENCIÓN CIERRA — incidente del 16/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_guardado_de_evaluacion.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// EL INCIDENTE, CON LO QUE SE MIDIÓ EN PRODUCCIÓN
// ---------------------------------------------------------------------
//
// Paris (expediente 2140), 16 de diciembre: Gabriela, Fiorela y Miguel
// tenían la atención abierta a la vez y ninguno podía cerrarla. El modal
// decía «Falta la evaluación» aunque habían escrito ahí.
//
// En la base: `anamnesis` 386 caracteres, `plan_tratamiento` 54,
// `motivo_consulta` 11 — y **`evaluacion` y `nota_medica` vacías**.
// `version = 7`: siete guardados exitosos, y después **ninguno durante
// 19 minutos** con el latido vivo y alguien escribiendo.
//
// El autoguardado no estaba roto: SE DETUVO. Y se detuvo porque dos
// sesiones guardaron sobre la misma atención: la segunda recibe un 409
// de concurrencia optimista y a partir de ahí **nada de lo que se
// escriba se sube nunca**, porque el número de versión que manda ya no
// coincide y cada reintento vuelve a fallar igual.
//
// ---------------------------------------------------------------------
// LO QUE ESTE VERIFICADOR DEMUESTRA
// ---------------------------------------------------------------------
//
//   1. Escribir en Evaluación y volver a leer devuelve el texto. Es lo
//      que Miguel pidió: escribir, recargar, que siga ahí.
//   2. Con la evaluación escrita, el cierre PASA.
//   3. **DOS SESIONES DE LA MISMA PERSONA no se bloquean entre sí.** Es
//      el caso real —la misma persona en dos pestañas, o una recarga en
//      vuelo mientras se guarda— y bloquearlo es puro daño: no hay dos
//      médicos discrepando, hay uno solo al que no se le guarda nada.
//   4. **DOS PERSONAS DISTINTAS sí dan conflicto**, que es para lo que la
//      concurrencia optimista existe, y el conflicto **no deja la
//      atención trabada**: después de resolverlo se vuelve a guardar.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  abrirAtencion,
  guardarSoap,
  cerrarAtencion,
  resumenDelCierre,
  ConflictoDeVersionError,
} from "../expediente/atencion";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-evaluacion";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_guardado_de_evaluacion");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  const medico = async (nombre: string) =>
    (
      await pool.query<{ id: string }>(
        // La colegiatura es obligatoria para un médico desde el CHECK de
        // la migración que la puso: sin ella el INSERT no entra.
        `INSERT INTO personas
           (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, colegiatura)
         VALUES ($1,$2,$3,'x',true,false,$4) RETURNING id`,
        [tenantId, nombre, `${nombre}@probe.test`, `CMV-${nombre}`]
      )
    ).rows[0].id;

  try {
    const dra = await medico("dra");
    const dro = await medico("dro");

    await conAlcanceTenant(tenantId, async (db) => {
      const dueno = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
           VALUES ($1,'Dueño Probe',$2,'8888-0000') RETURNING id`,
          [tenantId, `${PREFIJO}-dueno@probe.test`]
        )
      ).rows[0].id;
      const paciente = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,'Paris','canino',92140) RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;

      // =============================================================
      console.log("\n1. ESCRIBIR EN EVALUACIÓN Y VOLVER A LEERLA");
      // =============================================================
      const at = await abrirAtencion(db, tenantId, { pacienteId: paciente, medicoId: dra });
      const v1 = await guardarSoap(db, at.id, { anamnesis: "Vómito desde ayer." }, undefined, dra);
      const v2 = await guardarSoap(
        db,
        at.id,
        { evaluacion: "Gastritis aguda. Buen estado general." },
        v1.version,
        dra
      );
      const leida = await db.query<{ evaluacion: string; anamnesis: string }>(
        `SELECT evaluacion, anamnesis FROM atenciones WHERE id = $1`,
        [at.id]
      );
      assert(
        leida.rows[0].evaluacion === "Gastritis aguda. Buen estado general.",
        "la evaluación queda escrita, con su texto exacto",
        leida.rows[0].evaluacion
      );
      assert(leida.rows[0].anamnesis === "Vómito desde ayer.", "y la anamnesis no se pisó");

      // =============================================================
      console.log("\n2. CON LA EVALUACIÓN ESCRITA, EL CIERRE PASA");
      // =============================================================
      const resumen = await resumenDelCierre(db, at.id, { esMedico: true });
      const faltaEvaluacion = resumen.impedimentos.some((i) =>
        i.texto.includes("Falta la evaluación")
      );
      assert(!faltaEvaluacion, "el resumen de cierre ya NO dice «Falta la evaluación»", {
        impedimentos: resumen.impedimentos.map((i) => i.texto),
      });

      // =============================================================
      console.log("\n3. LA MISMA PERSONA EN DOS PESTAÑAS NO SE BLOQUEA");
      // =============================================================
      // ES EL CASO DEL INCIDENTE. Dos pestañas de la misma persona, o una
      // recarga en vuelo mientras se guarda: las dos mandan la versión
      // que cada una cree tener, y una de las dos va atrasada.
      const viejaDeLaMismaPersona = v1.version; // la pestaña que no se enteró
      let seGuardo = false;
      try {
        await guardarSoap(
          db,
          at.id,
          { evaluacion: "Gastritis aguda. Se indica dieta blanda." },
          viejaDeLaMismaPersona,
          dra
        );
        seGuardo = true;
      } catch (e) {
        seGuardo = !(e instanceof ConflictoDeVersionError);
      }
      assert(
        seGuardo,
        "con la versión atrasada PERO la misma persona, el guardado entra igual"
      );
      const tras = await db.query<{ evaluacion: string }>(
        `SELECT evaluacion FROM atenciones WHERE id = $1`,
        [at.id]
      );
      assert(
        tras.rows[0].evaluacion === "Gastritis aguda. Se indica dieta blanda.",
        "y lo que escribió quedó guardado, no descartado",
        tras.rows[0].evaluacion
      );

      // =============================================================
      console.log("\n4. DOS PERSONAS DISTINTAS SÍ DAN CONFLICTO");
      // =============================================================
      const actual = await db.query<{ version: number }>(
        `SELECT version FROM atenciones WHERE id = $1`,
        [at.id]
      );
      let hubo: ConflictoDeVersionError | null = null;
      try {
        await guardarSoap(db, at.id, { evaluacion: "Otra cosa." }, v1.version, dro);
      } catch (e) {
        hubo = e instanceof ConflictoDeVersionError ? e : null;
      }
      assert(!!hubo, "otro médico con la versión atrasada sí recibe el conflicto");
      assert(
        hubo?.versionActual === actual.rows[0].version,
        "y el conflicto trae la versión real del servidor, para poder reintentar",
        [hubo?.versionActual, actual.rows[0].version]
      );
      // Y NO QUEDA TRABADA: con la versión que el conflicto devolvió, el
      // otro médico guarda. Era lo que fallaba: la pantalla no se
      // quedaba con ese número y reintentaba con el viejo para siempre.
      const despuesDelConflicto = await guardarSoap(
        db,
        at.id,
        { nota_medica: "Lo revisé yo también." },
        hubo!.versionActual,
        dro
      );
      assert(
        despuesDelConflicto.version > actual.rows[0].version,
        "después de resolver el conflicto, el guardado vuelve a funcionar",
        despuesDelConflicto.version
      );

      // =============================================================
      console.log("\n5. Y LA ATENCIÓN CIERRA");
      // =============================================================
      const cerrada = await cerrarAtencion(db, tenantId, at.id, { personaId: dra });
      assert(!!cerrada, "la atención se cierra");
      const estado = await db.query<{ estado: string }>(
        `SELECT estado FROM atenciones WHERE id = $1`,
        [at.id]
      );
      assert(estado.rows[0].estado === "cerrada", "y queda cerrada", estado.rows[0].estado);
    });
  } catch (e) {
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
