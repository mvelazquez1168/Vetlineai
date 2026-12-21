// LA CONDICIÓN CORPORAL, CON LA ESCALA DE CADA CLÍNICA — defecto 2 del
// 20/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_condicion_corporal.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE REPRODUCE
// ---------------------------------------------------------------------
//
// Medicavet mide la condición corporal de 1 a 5 y su médica escribe
// «3/5». El sistema validaba de 1 a 9 con enteros, así que ese campo se
// rechazaba --desde el 17/12 sin tumbar el resto del guardado, pero se
// rechazaba igual-- y la condición corporal NO se estaba registrando.
// Los rechazos medidos: 42 veces «3/5», 33 «2.5/5», 10 «4.5».
//
// Lo que este verificador exige:
//
//   · la clínica elige la escala (5 o 9) y la pantalla recibe esa regla;
//   · «3/5» en una clínica de 5 se guarda como 3, no se rechaza;
//   · los medios puntos entran, los cuartos no;
//   · «3/9» en una clínica de 5 NO se convierte: se rechaza y se explica;
//   · CADA VALOR CONSERVA SU ESCALA, así que cambiar la política no
//     reinterpreta hacia atrás un 3/5 como un 3/9.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  abrirAtencion,
  escalaDeCondicionCorporal,
  guardarSoap,
  leerCondicionCorporal,
  reglaDeCondicionCorporal,
} from "../expediente/atencion";
import { guardarPolitica, olvidarPoliticas } from "../clinica/politicas";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-cc-escala";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(obtenido: unknown, esperado: unknown, msg: string) {
  const mismo = JSON.stringify(obtenido) === JSON.stringify(esperado);
  assert(mismo, msg, mismo ? `= ${JSON.stringify(obtenido)}` : { obtenido, esperado });
}

/** La condición corporal guardada, con la escala con la que se escribió. */
async function comoQuedo(atencionId: string) {
  const r = await pool.query<{ cc: string | null; escala: number | null; evaluacion: string | null }>(
    `SELECT condicion_corporal::text AS cc, condicion_corporal_escala AS escala, evaluacion
       FROM atenciones WHERE id = $1`,
    [atencionId]
  );
  return r.rows[0];
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_condicion_corporal");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  // -------------------------------------------------------------------
  console.log("=== 0. La columna guarda medios puntos y no admite valor sin escala ===");
  const tipo = await pool.query<{ t: string; escala: string | null }>(
    `SELECT data_type AS t, numeric_scale::text AS escala
       FROM information_schema.columns
      WHERE table_name = 'atenciones' AND column_name = 'condicion_corporal'`
  );
  igual(
    [tipo.rows[0]?.t, tipo.rows[0]?.escala],
    ["numeric", "1"],
    "`atenciones.condicion_corporal` es numeric con un decimal: 3,5 cabe"
  );
  const laEscala = await pool.query<{ t: string }>(
    `SELECT data_type AS t FROM information_schema.columns
      WHERE table_name = 'atenciones' AND column_name = 'condicion_corporal_escala'`
  );
  assert(
    laEscala.rows.length === 1,
    "existe `condicion_corporal_escala`: la escala viaja con el valor, no con la clínica",
    laEscala.rows[0]?.t
  );
  const check = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM pg_constraint WHERE conname = 'atenciones_cc_con_escala'`
  );
  igual(check.rows[0].c, "1", "y hay un CHECK que prohíbe un valor sin su escala");

  const politica = await pool.query<{ v: string; min: string; max: string; modulo: string }>(
    `SELECT valor_por_omision AS v, minimo::text AS min, maximo::text AS max, modulo
       FROM politicas WHERE clave = 'expediente.condicion_corporal_escala'`
  );
  igual(
    [politica.rows[0]?.v, politica.rows[0]?.min, politica.rows[0]?.max, politica.rows[0]?.modulo],
    ["9", "5", "9", "expediente"],
    "la política existe, admite 5 o 9, y por omisión es 9 --lo que el sistema validaba--"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 1. Leer lo que la médica escribe ===");
  igual(
    leerCondicionCorporal("3/5"),
    { valor: 3, escalaEscrita: 5 },
    "«3/5» es 3, y dice que venía en escala de 5"
  );
  igual(
    leerCondicionCorporal("2,5/5"),
    { valor: 2.5, escalaEscrita: 5 },
    "«2,5/5» es 2,5 --la coma es coma en Costa Rica--"
  );
  igual(
    leerCondicionCorporal("4.5"),
    { valor: 4.5, escalaEscrita: null },
    "«4.5» es 4,5 en la escala de la clínica: no dice de cuál es"
  );
  igual(
    leerCondicionCorporal("3 / 9"),
    { valor: 3, escalaEscrita: 9 },
    "los espacios alrededor de la barra no importan"
  );
  igual(
    leerCondicionCorporal("buena"),
    { valor: null, escalaEscrita: null },
    "«buena» no es un número: se devuelve null y quien llama decide"
  );

  igual(
    reglaDeCondicionCorporal(5),
    { minimo: 1, maximo: 5, comoSeLlama: "Condición corporal (1–5)", decimales: 1, escala: 5 },
    "la regla de una clínica de 5 llega con su escala adentro, para que la pantalla dibuje «/ 5»"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Una clínica que mide de 1 a 5 ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa','probe@cc.test','CR') RETURNING id`,
      [`${PREFIJO}-clinica`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO configuracion_notificaciones
       (tenant_id, confirmacion_cita_activo, recordatorio_cita_activo)
     VALUES ($1,false,false)`,
    [tenantId]
  );
  const medicoId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica,
                             colegiatura)
       VALUES ($1,'Dra. Probe CC',$2,'x',true,true,'VET-CC') RETURNING id`,
      [tenantId, `${PREFIJO}-medica@probe.test`]
    )
  ).rows[0].id;
  const propietarioId = (
    await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono)
       VALUES ($1,'Dueno probe CC','88887777') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const pacienteId = (
    await pool.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, numero_expediente, nombre, especie)
       VALUES ($1,$2,1,'Paris probe','canino') RETURNING id`,
      [tenantId, propietarioId]
    )
  ).rows[0].id;

  const porOmision = await conAlcanceTenant(tenantId, (db) =>
    escalaDeCondicionCorporal(db, tenantId)
  );
  igual(porOmision, 9, "sin configurar nada, la clínica mide en 9: nadie cambia de comportamiento");

  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, {
      clave: "expediente.condicion_corporal_escala",
      valor: "5",
      personaId: medicoId,
    })
  );
  olvidarPoliticas(tenantId);
  const elegida = await conAlcanceTenant(tenantId, (db) =>
    escalaDeCondicionCorporal(db, tenantId)
  );
  igual(elegida, 5, "la clínica eligió 5 desde la pantalla de políticas y se lee 5");

  // -------------------------------------------------------------------
  console.log("\n=== 3. «3/5» se guarda, que es lo que no pasaba ===");
  const atencion = await conAlcanceTenant(tenantId, (db) =>
    abrirAtencion(db, tenantId, { pacienteId, medicoId, tipoConsulta: "consulta_general" })
  );
  const r1 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, {
      condicion_corporal: "3/5",
      evaluacion: "Paciente en buen estado general.",
    })
  );
  igual(r1.rechazados, [], "«3/5» NO se rechaza en una clínica que mide en 5");
  const q1 = await comoQuedo(atencion.id);
  igual([q1.cc, q1.escala], ["3.0", 5], "se guardó 3 con escala 5");
  assert(
    q1.evaluacion === "Paciente en buen estado general.",
    "y la evaluación escrita en el mismo lote entró igual"
  );

  const r2 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "2,5" })
  );
  igual(r2.rechazados, [], "«2,5» con coma entra: medio punto es un punto de la escala");
  igual((await comoQuedo(atencion.id)).cc, "2.5", "y queda 2,5, no 2 ni 3");

  // -------------------------------------------------------------------
  console.log("\n=== 4. Lo que NO se guarda, y por qué ===");
  const r3 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, {
      condicion_corporal: "3/9",
      anamnesis: "Vino por control de peso.",
    })
  );
  igual(
    r3.rechazados.map((x) => x.campo),
    ["condicion_corporal"],
    "«3/9» en una clínica de 5 se rechaza: convertirlo sería inventar una medición"
  );
  assert(
    (r3.rechazados[0]?.porque ?? "").includes("escala de 5"),
    "y el motivo dice en qué escala mide esta clínica, no un «fuera de rango» pelado",
    r3.rechazados[0]?.porque
  );
  const q3 = await comoQuedo(atencion.id);
  igual(q3.cc, "2.5", "el valor anterior NO se pisó con el rechazo");
  const conAnamnesis = await pool.query<{ anamnesis: string | null }>(
    `SELECT anamnesis FROM atenciones WHERE id = $1`,
    [atencion.id]
  );
  assert(
    conAnamnesis.rows[0].anamnesis === "Vino por control de peso.",
    "y la anamnesis del mismo lote se guardó: un número mal escrito no se lleva puesto el texto"
  );

  const r4 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "3,7" })
  );
  igual(
    r4.rechazados.map((x) => x.campo),
    ["condicion_corporal"],
    "«3,7» se rechaza: la escala va de medio punto en medio punto"
  );
  const r5 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "7" })
  );
  igual(
    r5.rechazados.map((x) => x.campo),
    ["condicion_corporal"],
    "«7» se rechaza en una clínica de 5: queda afuera de la escala"
  );
  assert(
    (r5.rechazados[0]?.porque ?? "").includes("1 a 5"),
    "y lo dice con el rango de ESTA clínica",
    r5.rechazados[0]?.porque
  );
  const r6 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "buena" })
  );
  igual(
    r6.rechazados.map((x) => x.campo),
    ["condicion_corporal"],
    "«buena» se rechaza: es un número, no una palabra"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Vaciar el campo es «no se midió», y borra las dos columnas ===");
  const r7 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "" })
  );
  igual(r7.rechazados, [], "vaciar el campo no es un error");
  const q7 = await comoQuedo(atencion.id);
  igual([q7.cc, q7.escala], [null, null], "y se va el valor CON su escala: el CHECK no se viola");

  // -------------------------------------------------------------------
  console.log("\n=== 6. Cambiar la política NO reinterpreta lo ya escrito ===");
  //
  // Es la razón por la que la escala se guarda por fila. Un 3 de 5 es un
  // animal en su peso; un 3 de 9 es un animal delgado.
  await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "3" })
  );
  const antes = await comoQuedo(atencion.id);
  igual([antes.cc, antes.escala], ["3.0", 5], "se escribió un 3 mientras la clínica medía en 5");

  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, {
      clave: "expediente.condicion_corporal_escala",
      valor: "9",
      personaId: medicoId,
    })
  );
  olvidarPoliticas(tenantId);
  const despues = await comoQuedo(atencion.id);
  igual(
    [despues.cc, despues.escala],
    ["3.0", 5],
    "tras pasar la clínica a 9, ese 3 SIGUE siendo un 3 de 5 en el expediente"
  );
  const ahora = await conAlcanceTenant(tenantId, (db) =>
    escalaDeCondicionCorporal(db, tenantId)
  );
  igual(ahora, 9, "y lo que se capture de ahora en más va en escala de 9");

  // Y con la clínica en 9, un 7 --que antes quedaba afuera-- entra.
  const r8 = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, atencion.id, { condicion_corporal: "7" })
  );
  igual(r8.rechazados, [], "con la clínica en 9, «7» entra sin tocar una línea de código");
  const q8 = await comoQuedo(atencion.id);
  igual([q8.cc, q8.escala], ["7.0", 9], "y queda marcado como medido en escala de 9");

  // -------------------------------------------------------------------
  console.log("\n=== 7. Las tendencias no mezclan escalas ===");
  //
  // Un 3 de 5 y un 3 de 9 en la misma línea dibujarían una recta plana
  // entre dos condiciones distintas.
  const { tendenciaDeSignos } = await import("../expediente/examen");
  await pool.query(`UPDATE atenciones SET estado = 'cerrada', cerrada_en = now() WHERE id = $1`, [
    atencion.id,
  ]);
  const vieja = (
    await pool.query<{ id: string }>(
      // `origen_sistema` porque el CHECK `atencion_tiene_cita_o_origen`
      // exige cita o procedencia: una atención vieja sin cita es, por
      // definición, una importada.
      `INSERT INTO atenciones (tenant_id, paciente_id, medico_id, estado, cerrada_en,
                               origen_sistema, condicion_corporal, condicion_corporal_escala)
       VALUES ($1,$2,$3,'cerrada', now() - interval '60 days', 'probe', 3, 5) RETURNING id`,
      [tenantId, pacienteId, medicoId]
    )
  ).rows[0].id;
  const series = await conAlcanceTenant(tenantId, (db) => tendenciaDeSignos(db, pacienteId));
  const cc = series.find((s) => s.signo === "condicion_corporal");
  assert(cc !== undefined, "hay serie de condición corporal");
  igual(cc?.unidad, "/9", "la unidad es la de la última medición, no un «/9» escrito a mano");
  igual(
    cc?.puntos.map((p) => p.valor),
    [7],
    "y el punto de escala 5 queda afuera en vez de mentir sobre la evolución"
  );
  assert(
    vieja.length > 0,
    "la atención vieja existe: el punto se excluyó por su escala, no porque falte el dato"
  );

  // -------------------------------------------------------------------
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
