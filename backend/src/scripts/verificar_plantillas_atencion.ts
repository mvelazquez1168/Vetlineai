// LAS PLANTILLAS DEL EXAMEN, EDITABLES POR LA CLÍNICA — D-041
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_plantillas_atencion.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE EXIGE, Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
//   1. Se crea una plantilla propia y se le asigna a un tipo de atención;
//      una atención de ese tipo nace con ESOS sistemas.
//   2. **Editar la plantilla NO cambia la atención anterior.** Es la
//      regla que protege el expediente: el examen se guarda fila por
//      fila al sembrarse, y una consulta de ayer no se reescribe porque
//      hoy la clínica cambió la lista.
//   3. Las plantillas de la plataforma no se editan ni se borran desde
//      una clínica: se duplican. Y la RLS lo impone, no solo el código.
//   4. Una plantilla que algún tipo de atención usa no se borra sin
//      reasignar: borrarla dejaría ese tipo sin examen.
//   5. Aislamiento: una clínica no ve ni escribe la plantilla de otra.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  abrirAtencion,
  asegurarExamenPorSistemas,
} from "../expediente/atencion";
import {
  asignarPlantillaAMotivo,
  borrarPlantilla,
  crearPlantilla,
  duplicarPlantilla,
  editarPlantilla,
  listarPlantillas,
  motivosConSuPlantilla,
} from "../expediente/plantillas";
import { guardar as guardarItem } from "../clinica/catalogos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-plantillas";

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
/** Corre algo que TIENE que fallar, y comprueba con qué frase. */
async function debeFallar(f: () => Promise<unknown>, trozo: string, msg: string) {
  try {
    await f();
    assert(false, msg, "no falló");
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    assert(m.includes(trozo), msg, m.slice(0, 160));
  }
}

/** Los sistemas que quedaron sembrados en una atención, en orden. */
async function sistemasDe(atencionId: string): Promise<string[]> {
  const r = await pool.query<{ sistema: string }>(
    `SELECT sistema FROM exp_examen_sistemas WHERE atencion_id = $1 ORDER BY creado_en, sistema`,
    [atencionId]
  );
  return r.rows.map((f) => f.sistema);
}

async function clinica(sufijo: string) {
  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
     VALUES ($1, $2, 'CR', 'activa') RETURNING id`,
    [`${PREFIJO} ${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
  );
  const tenantId = t.rows[0].id;
  await pool.query(
    `INSERT INTO configuracion_notificaciones
       (tenant_id, confirmacion_cita_activo, recordatorio_cita_activo)
     VALUES ($1,false,false)`,
    [tenantId]
  );
  const datos = await conAlcanceTenant(tenantId, async (db) => {
    const medico = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica,
                             colegiatura)
       VALUES ($1,'Dra. Probe',$2,'x',true,true,$3) RETURNING id`,
      // LA COLEGIATURA ES UNICA entre administradores (migracion de
      // colegiatura): dos clinicas de prueba con la misma chocaban.
      [tenantId, `${PREFIJO}-${sufijo}-medica@probe.test`, `VET-PL-${sufijo}`]
    );
    const prop = await db.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono)
       VALUES ($1,'Dueno probe','88887766') RETURNING id`,
      [tenantId]
    );
    const pac = await db.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, numero_expediente, nombre, especie)
       VALUES ($1,$2,1,'Probe','canino') RETURNING id`,
      [tenantId, prop.rows[0].id]
    );
    return { medicoId: medico.rows[0].id, pacienteId: pac.rows[0].id };
  });
  return { tenantId, ...datos };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_plantillas_atencion");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const a = await clinica("clinica");

  // -------------------------------------------------------------------
  console.log("=== 1. La clínica ve las de Vetline y todavía no tiene propias ===");
  const alPrincipio = await conAlcanceTenant(a.tenantId, (db) =>
    listarPlantillas(db, a.tenantId)
  );
  assert(
    alPrincipio.length >= 6 && alPrincipio.every((p) => p.deVetline),
    "se ven las plantillas de la plataforma y ninguna propia",
    alPrincipio.map((p) => `${p.nombre}${p.deVetline ? " (Vetline)" : ""}`)
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Crear una propia, con sus sistemas en orden ===");
  const gastro = await conAlcanceTenant(a.tenantId, (db) =>
    crearPlantilla(db, a.tenantId, {
      nombre: "Gastroenterología",
      sistemas: ["Abdomen", "Mucosas", "Hidratación", "Boca y dientes"],
    })
  );
  assert(!!gastro.id, "la plantilla propia se crea", gastro.id);

  const conRepetidos = await conAlcanceTenant(a.tenantId, (db) =>
    crearPlantilla(db, a.tenantId, {
      nombre: "Con repetidos",
      sistemas: ["Abdomen", "abdomen", "  ", "Mucosas"],
    })
  );
  const listaRepetidos = (
    await conAlcanceTenant(a.tenantId, (db) => listarPlantillas(db, a.tenantId))
  ).find((p) => p.id === conRepetidos.id);
  igual(
    listaRepetidos?.sistemas,
    ["Abdomen", "Mucosas"],
    "los repetidos y los vacíos no entran: `exp_examen_sistemas` tiene un único por sistema"
  );

  await debeFallar(
    () =>
      conAlcanceTenant(a.tenantId, (db) =>
        crearPlantilla(db, a.tenantId, { nombre: "Sin nada", sistemas: [] })
      ),
    "al menos uno",
    "una plantilla sin ningún sistema se rechaza"
  );
  await debeFallar(
    () =>
      conAlcanceTenant(a.tenantId, (db) =>
        crearPlantilla(db, a.tenantId, { nombre: "Gastroenterología", sistemas: ["Abdomen"] })
      ),
    "ya tiene una plantilla llamada",
    "y dos plantillas con el mismo nombre en la misma clínica tampoco"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. Asignarla a un tipo de atención ===");
  await conAlcanceTenant(a.tenantId, (db) =>
    guardarItem(db, a.tenantId, "motivo_consulta", { nombre: "Gastro", codigo: "gastro" })
  );
  const motivos = await conAlcanceTenant(a.tenantId, (db) =>
    motivosConSuPlantilla(db, a.tenantId)
  );
  const motivoGastro = motivos.find((m) => m.codigo === "gastro");
  assert(!!motivoGastro, "el tipo de atención «Gastro» existe en el catálogo de la clínica");
  assert(
    motivoGastro?.plantillaId !== null,
    "y nace CON una plantilla, la de consulta general (migración 321)",
    motivoGastro?.plantilla
  );

  await conAlcanceTenant(a.tenantId, (db) =>
    asignarPlantillaAMotivo(db, a.tenantId, motivoGastro!.id, gastro.id)
  );
  const trasAsignar = (
    await conAlcanceTenant(a.tenantId, (db) => motivosConSuPlantilla(db, a.tenantId))
  ).find((m) => m.codigo === "gastro");
  igual(
    trasAsignar?.plantilla,
    "Gastroenterología",
    "tras asignarla, «Gastro» usa la plantilla propia"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Una atención de ese tipo nace con ESOS sistemas ===");
  const atencion = await conAlcanceTenant(a.tenantId, (db) =>
    abrirAtencion(db, a.tenantId, {
      pacienteId: a.pacienteId,
      medicoId: a.medicoId,
      tipoConsulta: "gastro",
    })
  );
  const sembrados = await sistemasDe(atencion.id);
  igual(
    sembrados.slice().sort(),
    ["Abdomen", "Boca y dientes", "Hidratación", "Mucosas"],
    "la atención de gastro se sembró con los cuatro sistemas de la plantilla"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Editar la plantilla NO cambia la atención anterior ===");
  //
  // Es la regla que protege el expediente.
  await conAlcanceTenant(a.tenantId, (db) =>
    editarPlantilla(db, a.tenantId, gastro.id, {
      sistemas: ["Abdomen", "Mucosas", "Hidratación", "Boca y dientes", "Ganglios", "Piel"],
    })
  );
  const despuesDeEditar = await sistemasDe(atencion.id);
  igual(
    despuesDeEditar.slice().sort(),
    ["Abdomen", "Boca y dientes", "Hidratación", "Mucosas"],
    "la atención de antes conserva sus cuatro: no se le agregaron los dos nuevos"
  );
  // Y la siguiente sí los tiene.
  const atencion2 = await conAlcanceTenant(a.tenantId, (db) =>
    abrirAtencion(db, a.tenantId, {
      pacienteId: a.pacienteId,
      medicoId: a.medicoId,
      tipoConsulta: "gastro",
    })
  );
  igual(
    (await sistemasDe(atencion2.id)).length,
    6,
    "y la atención NUEVA nace con los seis de la plantilla editada"
  );

  // Una atención abierta SIN examen sembrado toma la vigente al abrirse.
  await pool.query(`DELETE FROM exp_examen_sistemas WHERE atencion_id = $1`, [atencion2.id]);
  await conAlcanceTenant(a.tenantId, (db) =>
    asegurarExamenPorSistemas(db, a.tenantId, atencion2.id)
  );
  igual(
    (await sistemasDe(atencion2.id)).length,
    6,
    "una atención abierta sin examen lo toma de la plantilla vigente"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 6. Las de Vetline se duplican, no se editan ===");
  const deVetline = alPrincipio.find((p) => p.nombre === "Consulta general");
  await debeFallar(
    () =>
      conAlcanceTenant(a.tenantId, (db) =>
        editarPlantilla(db, a.tenantId, deVetline!.id, { nombre: "Mía ahora" })
      ),
    "es una plantilla de Vetline",
    "editar una de Vetline se rechaza, y el mensaje manda a duplicar"
  );
  await debeFallar(
    () => conAlcanceTenant(a.tenantId, (db) => borrarPlantilla(db, a.tenantId, deVetline!.id)),
    "es de Vetline",
    "y borrarla también"
  );

  const copia = await conAlcanceTenant(a.tenantId, (db) =>
    duplicarPlantilla(db, a.tenantId, deVetline!.id)
  );
  const laCopia = (
    await conAlcanceTenant(a.tenantId, (db) => listarPlantillas(db, a.tenantId))
  ).find((p) => p.id === copia.id);
  igual(
    [laCopia?.nombre, laCopia?.deVetline, laCopia?.copiadaDe],
    ["Consulta general (copia)", false, "Consulta general"],
    "la copia es propia, dice de dónde salió, y la original no se tocó"
  );
  igual(
    laCopia?.sistemas.length,
    deVetline?.sistemas.length,
    "y trae los mismos sistemas que la original"
  );
  const original = (
    await conAlcanceTenant(a.tenantId, (db) => listarPlantillas(db, a.tenantId))
  ).find((p) => p.id === deVetline!.id);
  igual(original?.nombre, "Consulta general", "la de Vetline sigue llamándose igual");

  // Duplicar dos veces no falla por el nombre: numera.
  const copia2 = await conAlcanceTenant(a.tenantId, (db) =>
    duplicarPlantilla(db, a.tenantId, deVetline!.id)
  );
  const laSegunda = (
    await conAlcanceTenant(a.tenantId, (db) => listarPlantillas(db, a.tenantId))
  ).find((p) => p.id === copia2.id);
  igual(
    laSegunda?.nombre,
    "Consulta general (copia 2)",
    "duplicar de nuevo numera la copia en vez de fallar por el nombre"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 7. La RLS impone lo mismo, no solo el código ===");
  //
  // Sin esto, cualquier escritura que no pase por el módulo --un script,
  // una ruta nueva-- podría crear una plantilla de PLATAFORMA, visible
  // para todas las clínicas.
  await debeFallar(
    () =>
      conAlcanceTenant(a.tenantId, (db) =>
        db.query(
          `INSERT INTO exp_plantillas_atencion (tenant_id, tipo_consulta, nombre, sistemas)
           VALUES (NULL, 'colada', 'Colada por la RLS', ARRAY['X'])`
        )
      ),
    "row-level security",
    "un INSERT con tenant_id NULL lo frena la base"
  );
  // EL UPDATE NO FALLA: la RLS lo FILTRA. Con `USING` en la política de
  // UPDATE, la fila de plataforma no es visible para escribir, así que el
  // UPDATE corre y afecta CERO filas. Esa es la aserción correcta --lo que
  // importa es que la fila no cambie--, y la primera versión de esta
  // prueba esperaba una excepción que Postgres no tira.
  const intento = await conAlcanceTenant(a.tenantId, (db) =>
    db.query(`UPDATE exp_plantillas_atencion SET nombre = 'pisada' WHERE id = $1`, [
      deVetline!.id,
    ])
  );
  igual(
    intento.rowCount,
    0,
    "un UPDATE directo sobre una plantilla de plataforma afecta CERO filas"
  );
  const sinCambiar = await pool.query<{ nombre: string }>(
    `SELECT nombre FROM exp_plantillas_atencion WHERE id = $1`,
    [deVetline!.id]
  );
  igual(
    sinCambiar.rows[0].nombre,
    "Consulta general",
    "la plantilla de plataforma quedó intacta tras el intento de UPDATE"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 8. Borrar: solo la propia que nadie use ===");
  await debeFallar(
    () => conAlcanceTenant(a.tenantId, (db) => borrarPlantilla(db, a.tenantId, gastro.id)),
    "la usan",
    "la plantilla que usa «Gastro» no se borra, y el mensaje dice cuál la usa"
  );
  const borrada = await conAlcanceTenant(a.tenantId, (db) =>
    borrarPlantilla(db, a.tenantId, conRepetidos.id)
  );
  assert(borrada.borrada, "y la que no usa ningún tipo de atención sí se borra");

  // -------------------------------------------------------------------
  console.log("\n=== 9. Una clínica no ve ni escribe la plantilla de otra ===");
  const b = await clinica("otra");
  const desdeLaOtra = await conAlcanceTenant(b.tenantId, (db) =>
    listarPlantillas(db, b.tenantId)
  );
  assert(
    !desdeLaOtra.some((p) => p.id === gastro.id),
    "desde la otra clínica, «Gastroenterología» no aparece",
    desdeLaOtra.filter((p) => !p.deVetline).map((p) => p.nombre)
  );
  await debeFallar(
    () =>
      conAlcanceTenant(b.tenantId, (db) =>
        editarPlantilla(db, b.tenantId, gastro.id, { nombre: "Me la llevo" })
      ),
    "no existe",
    "y no la puede editar"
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
