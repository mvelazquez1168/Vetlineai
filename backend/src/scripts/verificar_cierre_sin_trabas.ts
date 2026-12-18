// EL CIERRE NUNCA SE TRABA, Y EL EXAMEN SIEMPRE ESTÁ — urgencia 17/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_cierre_sin_trabas.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// EL CASO QUE SE REPRODUCE ACÁ ES EL DE MEDICAVET, CON SUS DATOS
// ---------------------------------------------------------------------
//
// Medicavet estuvo dos días sin poder cerrar atenciones. Lo medido en
// producción el 17/12 a las 18:40, sobre la atención de Neron
// (cee42036…, tipo «gastro», abierta a las 16:24):
//
//   · `tipo_consulta: "gastro"`, `plantilla_id: null`, `sistemas: []`
//     --cero filas en `exp_examen_sistemas`: por eso la lista del examen
//     por sistemas no aparecía en la pantalla--;
//   · `evaluacion: null` y `nota_medica: null`, con cuatro líneas de
//     anamnesis escritas y el peso del día (30,2 kg);
//   · `resumen-cierre` devolvía un único impedimento: «Falta la
//     evaluación», y `cerrarAtencion` tiraba ese error sin escribir nada.
//
// Este verificador arma las dos condiciones --un tipo de consulta SIN
// plantilla y una atención sin evaluación-- y exige el comportamiento
// nuevo: el examen aparece igual, y el cierre ocurre dejando dicho qué
// faltó.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  abrirAtencion,
  asegurarExamenPorSistemas,
  atencionesIncompletas,
  cerrarAtencion,
  guardarSoap,
  resumenDelCierre,
  SISTEMAS_DE_BASE,
} from "../expediente/atencion";
import { guardar as guardarItem } from "../clinica/catalogos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-cierre-libre";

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

async function main() {
  exigirEntornoDeDesarrollo("verificar_cierre_sin_trabas");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  console.log("=== 0. Una clínica con un tipo de consulta propio y SIN plantilla ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa','probe@cierre.test','CR') RETURNING id`,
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
       VALUES ($1,'Dra. Melany Probe',$2,'x',true,true,'VET-CL') RETURNING id`,
      [tenantId, `${PREFIJO}-medica@probe.test`]
    )
  ).rows[0].id;
  const propietarioId = (
    await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono)
       VALUES ($1,'Dueno de Neron','88880000') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const neron = (
    await pool.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, numero_expediente, nombre, especie)
       VALUES ($1,$2,1,'Neron probe','canino') RETURNING id`,
      [tenantId, propietarioId]
    )
  ).rows[0].id;

  // EL TIPO DE CONSULTA TAL COMO ESTÁ EN MEDICAVET: entrada propia del
  // catálogo de la clínica y ninguna plantilla detrás. Son seis de los
  // doce tipos los que están así en producción.
  await pool.query(
    `INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden, activo)
     VALUES ($1,'motivo_consulta','gastro','Gastro',100,true)`,
    [tenantId]
  );
  const plantillaDeGastro = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM exp_plantillas_atencion
      WHERE tipo_consulta = 'gastro' AND activo`
  );
  assert(
    plantillaDeGastro.rows[0].c === "0",
    "el tipo «gastro» no tiene plantilla: es la condición exacta de Medicavet",
    plantillaDeGastro.rows[0].c
  );

  // -------------------------------------------------------------------
  console.log("\n=== 1. El examen por sistemas aparece IGUAL, sin plantilla ===");
  const cita = await pool.query<{ id: string }>(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, motivo_consulta, estado)
     VALUES ($1,$2,$3,CURRENT_DATE,'16:24','16:54',30,'Vomito y diarrea','en_consulta')
     RETURNING id`,
    [tenantId, neron, medicoId]
  );
  const atencion = await conAlcanceTenant(tenantId, (db) =>
    abrirAtencion(db, tenantId, { citaId: cita.rows[0].id, medicoId, tipoConsulta: "gastro" })
  );
  const sistemas = await pool.query<{ sistema: string; estado: string }>(
    `SELECT sistema, estado FROM exp_examen_sistemas WHERE atencion_id = $1
      ORDER BY orden NULLS LAST`,
    [atencion.id]
  );
  assert(
    sistemas.rows.length > 0,
    "la atención nace CON examen por sistemas aunque el tipo no tenga plantilla",
    sistemas.rows.length
  );
  igual(
    [...new Set(sistemas.rows.map((r) => r.estado))],
    ["no_evaluado"],
    "y todos arrancan en «no evaluado»: decir que no se miró no es decir que estaba bien"
  );
  const tipoGuardado = await pool.query<{ tipo_consulta: string }>(
    `SELECT tipo_consulta FROM atenciones WHERE id = $1`,
    [atencion.id]
  );
  assert(
    tipoGuardado.rows[0].tipo_consulta === "gastro",
    "el tipo de consulta se guarda igual: que no tenga plantilla no lo borra",
    tipoGuardado.rows[0].tipo_consulta
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Una atención YA abierta sin examen se siembra al leerla ===");
  //
  // Es el caso de Neron, Bongo, Bono y Ares: ya estaban abiertas cuando
  // llegó el arreglo. Se siembran al abrir la pantalla, sin que nadie
  // corra una migración de datos.
  await pool.query(`DELETE FROM exp_examen_sistemas WHERE atencion_id = $1`, [atencion.id]);
  const sembrados = await conAlcanceTenant(tenantId, (db) =>
    asegurarExamenPorSistemas(db, tenantId, atencion.id)
  );
  assert(
    sembrados > 0,
    "una atención en borrador sin una sola fila de examen se siembra sola",
    sembrados
  );
  const otraVez = await conAlcanceTenant(tenantId, (db) =>
    asegurarExamenPorSistemas(db, tenantId, atencion.id)
  );
  igual(otraVez, 0, "y correrlo de nuevo NO toca nada: con una fila existente se va sin escribir");
  await pool.query(
    `UPDATE exp_examen_sistemas SET estado = 'anormal', nota = 'Dolor a la palpacion'
      WHERE atencion_id = $1 AND sistema = $2`,
    [atencion.id, sistemas.rows[0].sistema]
  );
  const respetado = await conAlcanceTenant(tenantId, (db) =>
    asegurarExamenPorSistemas(db, tenantId, atencion.id)
  );
  igual(respetado, 0, "y lo que la médica ya marcó no se pisa");
  assert(
    SISTEMAS_DE_BASE.length >= 10,
    "la cascada tiene un último recurso en código: una base sin semilla igual da examen",
    SISTEMAS_DE_BASE.length
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. Falta la evaluación: AVISA, no impide ===");
  const resumen = await conAlcanceTenant(tenantId, (db) =>
    resumenDelCierre(db, atencion.id, { esMedico: true })
  );
  igual(resumen.impedimentos, [], "para una médica, NADA impide cerrar esta atención");
  assert(
    resumen.advertencias.some((a) => a.texto.includes("evaluación")),
    "pero la evaluación que falta se advierte, con el ancla del campo",
    resumen.advertencias.map((a) => a.texto)
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Y el cierre OCURRE, dejando dicho qué faltó ===");
  const cierre = await conAlcanceTenant(tenantId, (db) =>
    cerrarAtencion(db, tenantId, atencion.id, { personaId: medicoId })
  );
  assert(
    cierre.faltantes.some((x) => x.includes("sin evaluación")),
    "cerrar sin evaluación devuelve el faltante en lugar de un error",
    cierre.faltantes
  );
  assert(
    cierre.faltantes.some((x) => x.includes("sin diagnóstico")),
    "y también dice que no quedó diagnóstico",
    cierre.faltantes
  );
  const estado = await pool.query<{
    estado: string;
    incompleta: boolean;
    faltantes: string[];
    firmada_nombre: string | null;
  }>(
    `SELECT estado, cerrada_incompleta AS incompleta, faltantes_al_cerrar AS faltantes,
            firmada_nombre
       FROM atenciones WHERE id = $1`,
    [atencion.id]
  );
  igual(
    [estado.rows[0].estado, estado.rows[0].incompleta],
    ["cerrada", true],
    "la atención quedó CERRADA y marcada como incompleta, para revisarla después"
  );
  assert(
    estado.rows[0].faltantes.length === cierre.faltantes.length,
    "con la lista completa escrita en la base, no solo devuelta a la pantalla",
    estado.rows[0].faltantes
  );
  assert(
    !!estado.rows[0].firmada_nombre,
    "y firmada: cerrar incompleta no es cerrar sin firma",
    estado.rows[0].firmada_nombre
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Una atención completa NO queda marcada ===");
  const cita2 = await pool.query<{ id: string }>(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, motivo_consulta, estado)
     VALUES ($1,$2,$3,CURRENT_DATE,'17:00','17:30',30,'Control','en_consulta') RETURNING id`,
    [tenantId, neron, medicoId]
  );
  const buena = await conAlcanceTenant(tenantId, (db) =>
    abrirAtencion(db, tenantId, { citaId: cita2.rows[0].id, medicoId, tipoConsulta: "gastro" })
  );
  await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, buena.id, { evaluacion: "Gastroenteritis aguda. Mejora con dieta blanda." })
  );
  await pool.query(
    `INSERT INTO exp_diagnosticos (tenant_id, atencion_id, tipo, descripcion, creado_por)
     VALUES ($1,$2,'presuntivo','Gastroenteritis aguda',$3)`,
    [tenantId, buena.id, medicoId]
  );
  await pool.query(`UPDATE exp_examen_sistemas SET estado = 'normal' WHERE atencion_id = $1`, [
    buena.id,
  ]);
  const cierreBueno = await conAlcanceTenant(tenantId, (db) =>
    cerrarAtencion(db, tenantId, buena.id, { personaId: medicoId })
  );
  igual(cierreBueno.faltantes, [], "una atención con evaluación y diagnóstico no deja faltantes");
  const estadoBueno = await pool.query<{ incompleta: boolean }>(
    `SELECT cerrada_incompleta AS incompleta FROM atenciones WHERE id = $1`,
    [buena.id]
  );
  igual(estadoBueno.rows[0].incompleta, false, "y NO queda marcada como incompleta");

  // -------------------------------------------------------------------
  console.log("\n=== 6. UN NÚMERO MAL ESCRITO NO SE LLEVA PUESTA LA EVALUACIÓN ===");
  //
  // EL INCIDENTE DE PARIS, 16/12: «3/5» en Condición corporal hizo
  // rebotar el UPDATE entero con
  //   invalid input syntax for type smallint: "3/5"
  // y la evaluación que la médica había escrito en el MISMO lote nunca
  // llegó a la base. En la pantalla estaba; en el expediente no. Por eso
  // el cierre decía «no tiene evaluación» y parecía que el sistema
  // mentía. Hubo 14 reintentos en siete minutos, todos fallando.
  const cita3 = await pool.query<{ id: string }>(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, motivo_consulta, estado)
     VALUES ($1,$2,$3,CURRENT_DATE,'18:00','18:30',30,'Probe del lote','en_consulta') RETURNING id`,
    [tenantId, neron, medicoId]
  );
  const conNumeroMalo = await conAlcanceTenant(tenantId, (db) =>
    abrirAtencion(db, tenantId, { citaId: cita3.rows[0].id, medicoId, tipoConsulta: "gastro" })
  );
  const guardado = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, conNumeroMalo.id, {
      // EL MISMO LOTE que mandaba el autoguardado: el número roto y el
      // texto clínico juntos.
      condicion_corporal: "3/5",
      evaluacion: "Gastroenteritis aguda, responde a fluidos.",
      anamnesis: "Vomito desde ayer.",
      peso: "30,2",
    })
  );
  const comoQuedo = await pool.query<{
    evaluacion: string | null;
    anamnesis: string | null;
    condicion_corporal: number | null;
    peso: string | null;
  }>(
    `SELECT evaluacion, anamnesis, condicion_corporal, peso FROM atenciones WHERE id = $1`,
    [conNumeroMalo.id]
  );
  assert(
    (comoQuedo.rows[0].evaluacion ?? "").includes("Gastroenteritis"),
    "la EVALUACIÓN se guardó, aunque en el mismo lote venía un número ilegible",
    comoQuedo.rows[0].evaluacion
  );
  assert(
    (comoQuedo.rows[0].anamnesis ?? "").includes("Vomito"),
    "y la anamnesis también: ningún campo de texto se pierde por un número",
    comoQuedo.rows[0].anamnesis
  );
  igual(
    comoQuedo.rows[0].condicion_corporal,
    null,
    "la condición corporal quedó vacía: «3/5» no se interpreta, porque 3 de 5 no es 3 de 9"
  );
  assert(
    Number(comoQuedo.rows[0].peso) === 30.2,
    "y la coma decimal del peso sí se entiende: «30,2» entra como 30,2",
    comoQuedo.rows[0].peso
  );
  igual(
    guardado.rechazados.map((r) => r.campo),
    ["condicion_corporal"],
    "el guardado DEVUELVE qué campo no entró, para que la pantalla lo diga"
  );
  assert(
    guardado.rechazados[0].porque.includes("Condición corporal") &&
      guardado.rechazados[0].porque.includes("3/5") &&
      !guardado.rechazados[0].porque.includes("smallint"),
    "la frase nombra el campo COMO LO LLAMA LA PANTALLA y repite el valor, sin hablar de «smallint»",
    guardado.rechazados[0].porque
  );
  // Y EL RANGO SÍ APARECE cuando el número existe pero no cabe, que es
  // la otra forma de equivocarse.
  const fueraDeEscala = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, conNumeroMalo.id, { condicion_corporal: "12" })
  );
  assert(
    (fueraDeEscala.rechazados[0]?.porque ?? "").includes("1 a 9"),
    "y con un número fuera de escala la frase trae el rango",
    fueraDeEscala.rechazados[0]?.porque
  );
  const fueraDeRango = await conAlcanceTenant(tenantId, (db) =>
    guardarSoap(db, conNumeroMalo.id, { temperatura: "380", plan_tratamiento: "Fluidos" })
  );
  igual(
    fueraDeRango.rechazados.map((r) => r.campo),
    ["temperatura"],
    "y un número fuera de rango --380 °C-- tampoco entra, pero deja pasar el resto"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 7. LAS CERRADAS INCOMPLETAS SE PUEDEN ENCONTRAR (D-042) ===");
  const incompletas = await conAlcanceTenant(tenantId, (db) => atencionesIncompletas(db));
  assert(
    incompletas.some((x) => x.id === atencion.id),
    "la que se cerró sin evaluación aparece en la lista de «por completar»",
    incompletas.map((x) => x.paciente)
  );
  assert(
    !incompletas.some((x) => x.id === buena.id),
    "y la completa NO aparece"
  );
  assert(
    incompletas.every((x) => x.faltantes.length > 0),
    "cada fila trae QUÉ le falta, que es lo que se va a revisar"
  );
  const soloLibro = await conAlcanceTenant(tenantId, (db) =>
    atencionesIncompletas(db, { soloControlados: true })
  );
  igual(
    soloLibro.length,
    0,
    "el filtro del libro de controlados no devuelve nada acá: ninguna tuvo un controlado"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 8. NINGÚN MOTIVO NACE SIN PLANTILLA (prompt del 17/12) ===");
  //
  // El 12/12 Medicavet creó «gastro» desde la app, sin plantilla y sin
  // aviso. Desde la migración 321 eso no se puede: la base le pone una
  // --la de su código, o la de consulta general-- y la respuesta lo dice.
  const creado = await conAlcanceTenant(tenantId, (db) =>
    guardarItem(db, tenantId, "motivo_consulta", { nombre: "Oftalmología probe" })
  );
  assert(
    creado.plantillaPorOmision === true,
    "crear un motivo SIN indicar plantilla lo deja con la de consulta general",
    creado.plantillaNombre
  );
  assert(
    (creado.aviso ?? "").includes("consulta general"),
    "y la respuesta trae el aviso para que la pantalla lo diga",
    creado.aviso
  );
  const enLaBase = await pool.query<{ codigo: string; plantilla_id: string | null }>(
    `SELECT codigo, plantilla_id FROM exp_catalogos_clinicos WHERE id = $1`,
    [creado.id]
  );
  assert(
    enLaBase.rows[0].plantilla_id !== null,
    "la fila quedó con su plantilla_id, no en NULL",
    enLaBase.rows[0]
  );

  // Y LA ATENCIÓN DE ESE TIPO MUESTRA LOS SISTEMAS, que es para lo que
  // sirve todo esto.
  const citaOft = await pool.query<{ id: string }>(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, motivo_consulta, estado)
     VALUES ($1,$2,$3,CURRENT_DATE,'19:00','19:30',30,'Probe oftalmo','en_consulta') RETURNING id`,
    [tenantId, neron, medicoId]
  );
  const atencionOft = await conAlcanceTenant(tenantId, (db) =>
    abrirAtencion(db, tenantId, {
      citaId: citaOft.rows[0].id,
      medicoId,
      tipoConsulta: enLaBase.rows[0].codigo,
    })
  );
  const sistemasOft = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM exp_examen_sistemas WHERE atencion_id = $1`,
    [atencionOft.id]
  );
  assert(
    Number(sistemasOft.rows[0].n) > 0,
    "una atención de ese motivo nuevo nace CON examen por sistemas",
    sistemasOft.rows[0].n
  );

  // NI UN MOTIVO SUELTO EN TODA LA BASE. Es la aserción que la prueba
  // nocturna repite: si mañana alguien inserta uno sin plantilla por un
  // camino que no previmos, acá se ve.
  const sueltos = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM exp_catalogos_clinicos
      WHERE tipo = 'motivo_consulta' AND plantilla_id IS NULL`
  );
  igual(sueltos.rows[0].n, "0", "y no queda NINGÚN motivo de consulta sin plantilla en la base");

  // -------------------------------------------------------------------
  console.log("\n=== 9. Limpieza ===");
  await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
  const quedo = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM tenants WHERE id = $1`,
    [tenantId]
  );
  assert(quedo.rows[0].c === "0", "la clínica de prueba se borró");

  console.log(ok ? `\nTODO OK (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
  if (!ok) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("MURIÓ:", e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
