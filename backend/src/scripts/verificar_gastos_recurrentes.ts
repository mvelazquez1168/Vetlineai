// EL GASTO QUE SE REPITE — Finanzas → Gastos, 18 de diciembre de 2026.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_gastos_recurrentes.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
//   1. Se puede CREAR un gasto recurrente, que es lo que no se podía: el
//      botón «Generar los recurrentes del mes» existía desde la
//      migración 151 y no había ninguna forma de llenar la lista de la
//      que generaba.
//   2. Mensual se genera todos los meses.
//   3. Anual se genera SOLO en su mes. Es el defecto que esta tanda
//      cierra: antes de la migración 322 la tabla solo sabía repetir
//      todos los meses, así que una póliza anual se habría cobrado doce
//      veces en el estado de resultados.
//   4. Trimestral se genera en su mes y cada tres, incluidos los meses
//      ANTERIORES al ancla del año siguiente --el caso del `mod`
//      negativo, que es por donde se rompe esta clase de cuenta--.
//   5. Generar dos veces el mismo mes no duplica: el botón es
//      re-apretable, porque alguien lo va a apretar dos veces.
//   6. Pausar deja de generar, y reanudar vuelve a generar.
//   7. El día 29, 30 o 31 se rechaza con su explicación: no existe en
//      febrero.
//   8. Un recurrente que YA generó gastos no se puede borrar --se
//      perdería de dónde salieron-- y uno que no generó nada sí.
//   9. `proxima_fecha` dice la verdad --y una fecha que no pasó--, y la
//      calcula la misma función que usa el generador.
//  10. Aislamiento: el recurrente de otra clínica no se ve ni se borra.
//  11. «REPETIR» AL REGISTRAR EL GASTO --defecto 4 del 20/12--: el
//      alquiler se anota una vez, desde la misma pantalla donde se
//      registra el gasto, y el gasto registrado cuenta como el de su mes
//      --o sea que «Generar los recurrentes del mes» no lo duplica--.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  recurrentes,
  guardarRecurrente,
  borrarRecurrente,
  generarPendientes,
  registrarGasto,
} from "../finanzas/gastos";

const PREFIJO = "probe-recurrentes";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(a: unknown, b: unknown, msg: string) {
  assert(JSON.stringify(a) === JSON.stringify(b), msg, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}
async function debeFallar(fn: () => Promise<unknown>, parte: string, msg: string) {
  try {
    await fn();
    assert(false, `${msg} — NO falló`);
  } catch (e) {
    const m = (e as Error).message;
    assert(m.includes(parte), msg, m.slice(0, 110));
  }
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function crearClinica(sufijo: string): Promise<{ tenantId: string; personaId: string; categoriaId: string }> {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en)
       VALUES ($1,$2,'habilitado',now())`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      // CON COLEGIATURA: el trigger `personas_colegiatura_al_volverse_medico`
      // la exige en cuanto la persona queda marcada como medica, y los roles
      // por omision la marcan. Es el mismo tropiezo del verificador de caja
      // sin facturacion.
      // `password_hash` ES NOT NULL todavia: la autenticacion pasa por
      // Keycloak desde hace meses y la columna quedo. No se usa para nada,
      // asi que va un literal que no es un hash de nada.
      `INSERT INTO personas (tenant_id, nombre, email, es_admin_clinica, colegiatura,
                             password_hash)
       VALUES ($1,'Contadora de Prueba',$2,true,$3,'sin-clave-keycloak') RETURNING id`,
      [tenantId, `conta-${sufijo}-${PREFIJO}@probe.test`, `CMV-${sufijo}-9911`]
    )
  ).rows[0].id;
  // LA CATEGORÍA LA SIEMBRA LA MIGRACIÓN 151 para cada clínica nueva; si
  // no está, se crea, porque lo que se prueba acá no es la siembra.
  const cat = await pool.query<{ id: string }>(
    `SELECT id FROM fin_categorias_gasto WHERE tenant_id = $1 ORDER BY orden LIMIT 1`,
    [tenantId]
  );
  const categoriaId = cat.rows.length
    ? cat.rows[0].id
    : (
        await pool.query<{ id: string }>(
          `INSERT INTO fin_categorias_gasto (tenant_id, nombre, orden)
           VALUES ($1,'Alquiler',1) RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
  return { tenantId, personaId, categoriaId };
}

/** Cuántos gastos hay en el mes dado que nacieron de este recurrente. */
async function generadosEn(tenantId: string, recurrenteId: string, mes: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fin_gastos
      WHERE tenant_id = $1 AND recurrente_id = $2
        AND date_trunc('month', fecha) = date_trunc('month', $3::date)`,
    [tenantId, recurrenteId, mes]
  );
  return Number(r.rows[0].n);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_gastos_recurrentes");
  await limpiar();

  const { tenantId, personaId, categoriaId } = await crearClinica("clinica");

  // -------------------------------------------------------------------
  console.log("\n=== 1. Crear un recurrente: lo que no se podía ===");
  const mensual = await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      categoriaId,
      descripcion: "Alquiler del local",
      montoEstimado: 450000,
      frecuencia: "mensual",
      diaDelMes: 5,
    })
  );
  assert(!!mensual.id, "el alquiler mensual se crea");

  const anual = await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      categoriaId,
      descripcion: "Póliza del INS",
      montoEstimado: 380000,
      frecuencia: "anual",
      mesAncla: 3, // marzo
      diaDelMes: 10,
    })
  );
  const trimestral = await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      categoriaId,
      descripcion: "Mantenimiento del equipo de rayos",
      montoEstimado: 95000,
      frecuencia: "trimestral",
      mesAncla: 2, // febrero, mayo, agosto, noviembre
      diaDelMes: 15,
    })
  );
  assert(!!anual.id && !!trimestral.id, "la póliza anual y el mantenimiento trimestral también");

  const lista = await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-01-20"));
  igual(lista.length, 3, "y los tres aparecen en la lista que la pantalla lee");

  // -------------------------------------------------------------------
  console.log("\n=== 2, 3 y 4. Cada uno se genera cuando le toca ===");
  // ENERO: solo el mensual.
  const enero = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-01-20", personaId)
  );
  igual(enero.generados, 1, "en enero se genera UNO solo: el mensual");
  igual(await generadosEn(tenantId, anual.id, "2027-01-20"), 0, "la póliza anual NO se generó en enero");
  igual(
    await generadosEn(tenantId, trimestral.id, "2027-01-20"),
    0,
    "ni el trimestral, que arranca en febrero"
  );

  // FEBRERO: el mensual y el trimestral.
  const febrero = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-02-20", personaId)
  );
  igual(febrero.generados, 2, "en febrero se generan DOS: el mensual y el trimestral");

  // MARZO: el mensual y la póliza.
  const marzo = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-03-20", personaId)
  );
  igual(marzo.generados, 2, "en marzo se generan DOS: el mensual y la póliza anual");
  igual(await generadosEn(tenantId, anual.id, "2027-03-20"), 1, "la póliza cayó en marzo, su mes");

  // EL MES ANTERIOR AL ANCLA, EL AÑO SIGUIENTE: el caso del mod negativo.
  // Ancla febrero (2) y mes enero (1): (1 - 2 + 12) % 3 = 2, no toca.
  // Y noviembre (11): (11 - 2 + 12) % 3 = 0, sí toca.
  const nov = await pool.query<{ toca: boolean }>(
    `SELECT fin_recurrente_toca_en('trimestral', 2::smallint, '2027-11-01'::date) AS toca`
  );
  assert(nov.rows[0].toca, "noviembre le toca al trimestral anclado en febrero");
  const ene = await pool.query<{ toca: boolean }>(
    `SELECT fin_recurrente_toca_en('trimestral', 2::smallint, '2027-01-01'::date) AS toca`
  );
  assert(
    !ene.rows[0].toca,
    "y enero no: el mes ANTERIOR al ancla no se cuela (el mod negativo, que es por donde se rompe)"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Apretar el botón dos veces no duplica ===");
  const otraVez = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-03-20", personaId)
  );
  igual(otraVez.generados, 0, "la segunda corrida del mismo mes genera cero");
  igual(
    await generadosEn(tenantId, mensual.id, "2027-03-20"),
    1,
    "y el alquiler de marzo sigue siendo uno solo"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 6. Pausar deja de generar; reanudar vuelve ===");
  await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      id: mensual.id,
      categoriaId,
      descripcion: "Alquiler del local",
      montoEstimado: 450000,
      frecuencia: "mensual",
      diaDelMes: 5,
      activo: false,
    })
  );
  const abril = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-04-20", personaId)
  );
  igual(abril.generados, 0, "en abril, con el alquiler pausado, no se genera nada");

  await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      id: mensual.id,
      categoriaId,
      descripcion: "Alquiler del local",
      montoEstimado: 450000,
      frecuencia: "mensual",
      diaDelMes: 5,
      activo: true,
    })
  );
  const abril2 = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-04-20", personaId)
  );
  igual(abril2.generados, 1, "reanudado, abril sí lo genera");

  // -------------------------------------------------------------------
  console.log("\n=== 7. El día que no existe en febrero ===");
  await debeFallar(
    () =>
      conAlcanceTenant(tenantId, (db) =>
        guardarRecurrente(db, tenantId, {
          categoriaId,
          descripcion: "Algo el 31",
          montoEstimado: 1000,
          diaDelMes: 31,
        })
      ),
    "1 a 28",
    "el día 31 se rechaza, y el mensaje dice por qué"
  );
  await debeFallar(
    () =>
      conAlcanceTenant(tenantId, (db) =>
        guardarRecurrente(db, tenantId, {
          categoriaId,
          descripcion: "Mes imposible",
          montoEstimado: 1000,
          frecuencia: "anual",
          mesAncla: 13,
        })
      ),
    "1 a 12",
    "y el mes 13 también"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 8. Borrar solo lo que no dejó historia ===");
  await debeFallar(
    () => conAlcanceTenant(tenantId, (db) => borrarRecurrente(db, tenantId, mensual.id)),
    "no se puede borrar",
    "el alquiler, que ya generó gastos, NO se borra: se perdería de dónde salieron"
  );
  const sinUsar = await conAlcanceTenant(tenantId, (db) =>
    guardarRecurrente(db, tenantId, {
      categoriaId,
      descripcion: "Anotado por error",
      montoEstimado: 1,
      frecuencia: "anual",
      mesAncla: 12,
    })
  );
  const borrado = await conAlcanceTenant(tenantId, (db) =>
    borrarRecurrente(db, tenantId, sinUsar.id)
  );
  assert(borrado.borrado, "y el que nunca generó nada sí se borra");

  // -------------------------------------------------------------------
  console.log("\n=== 9. «La próxima vez» y «cuántos generó», para la pantalla ===");
  const lista2 = await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-04-20"));
  const poliza = lista2.find((r) => r.id === anual.id)!;
  igual(
    String(poliza.proxima_fecha),
    "2028-03-10",
    "al 20 de abril de 2027, la próxima póliza anual es el 10 de marzo de 2028"
  );
  const alq = lista2.find((r) => r.id === mensual.id)!;
  // EL 5 DE ABRIL YA PASO al 20 de abril: la próxima es la de mayo. Es la
  // aserción que atrapa el defecto de la primera versión, que devolvía el
  // primero del mes en curso aunque fuera una fecha de hace días.
  igual(
    String(alq.proxima_fecha),
    "2027-05-05",
    "el alquiler del día 5, mirado un 20, vence el 5 del mes que viene"
  );
  assert(
    Number(alq.generados) > 0,
    "el alquiler viene con su cuenta de generados: por eso la pantalla no ofrece borrarlo",
    alq.generados
  );
  const tri = lista2.find((r) => r.id === trimestral.id)!;
  igual(
    String(tri.proxima_fecha),
    "2027-05-15",
    "y el trimestral de febrero vuelve el 15 de mayo"
  );

  // EL NUMERO DEL BOTON. En abril de 2027 ya se generó el alquiler (paso 6)
  // y ni la póliza ni el trimestral tocan: no queda nada por generar.
  igual(
    lista2.filter((r) => r.pendiente_este_mes).length,
    0,
    "el botón cuenta cero: lo de abril ya está y nada más toca en abril"
  );
  const enMayo = await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-05-02"));
  igual(
    enMayo.filter((r) => r.pendiente_este_mes).length,
    2,
    "y en mayo cuenta DOS --el alquiler y el trimestral--, no los tres activos"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 10. El recurrente de otra clínica no existe ===");
  const otra = await crearClinica("otra");
  const ajeno = await conAlcanceTenant(otra.tenantId, (db) =>
    guardarRecurrente(db, otra.tenantId, {
      categoriaId: otra.categoriaId,
      descripcion: "Alquiler de la otra clínica",
      montoEstimado: 1,
    })
  );
  const desdeAca = await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-04-20"));
  assert(
    !desdeAca.some((r) => r.id === ajeno.id),
    "desde esta clínica, el recurrente de la otra no aparece"
  );
  await debeFallar(
    () => conAlcanceTenant(tenantId, (db) => borrarRecurrente(db, tenantId, ajeno.id)),
    "no existe",
    "ni se puede borrar"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 11. «Repetir» al registrar el gasto ===");
  //
  // Antes de hoy esto eran dos tareas en dos lugares: registrar el gasto
  // y después acordarse de ir a «Gastos recurrentes» y escribirlo de
  // nuevo. Nadie lo hacía: en producción no hay ni un recurrente cargado.
  const conRepeticion = await conAlcanceTenant(tenantId, (db) =>
    registrarGasto(db, tenantId, {
      fecha: "2027-05-12",
      categoriaId,
      descripcion: "Internet de la clínica",
      monto: 32000,
      sinComprobante: true,
      personaId,
      repetir: { frecuencia: "mensual" },
    })
  );
  assert(
    !!conRepeticion.recurrenteId,
    "registrar un gasto con «Repetir» crea el recurrente en el mismo acto",
    conRepeticion.recurrenteId
  );
  const elNuevo = (
    await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-05-12"))
  ).find((r) => r.id === conRepeticion.recurrenteId);
  igual(
    [elNuevo?.descripcion, Number(elNuevo?.monto_estimado), elNuevo?.frecuencia],
    ["Internet de la clínica", 32000, "mensual"],
    "y queda con la descripción, el monto y la frecuencia del gasto"
  );
  igual(
    elNuevo?.dia_del_mes,
    12,
    "el día sale de la fecha del gasto (12 de mayo), sin preguntarlo aparte"
  );
  igual(
    elNuevo?.pendiente_este_mes,
    false,
    "y mayo NO queda pendiente: el gasto que se acaba de registrar ES el de su mes"
  );

  // LO QUE DE VERDAD IMPORTA: que el botón no lo duplique.
  const generaMayo = await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-05-01", personaId)
  );
  const deMayo = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fin_gastos
      WHERE recurrente_id = $1 AND date_trunc('month', fecha) = date '2027-05-01'`,
    [conRepeticion.recurrenteId]
  );
  igual(
    deMayo.rows[0].n,
    "1",
    "tras «Generar los recurrentes del mes» sigue habiendo UN gasto de mayo, no dos"
  );
  assert(
    generaMayo.generados >= 0,
    "y el generador corre sin error con un recurrente recién nacido",
    generaMayo.generados
  );

  // Y EN JUNIO SÍ SE GENERA: que no duplique el mes pagado no puede
  // significar que deje de repetirse.
  await conAlcanceTenant(tenantId, (db) =>
    generarPendientes(db, tenantId, "2027-06-01", personaId)
  );
  const deJunio = await pool.query<{ n: string; monto: string }>(
    `SELECT count(*)::text AS n, max(monto)::text AS monto FROM fin_gastos
      WHERE recurrente_id = $1 AND date_trunc('month', fecha) = date '2027-06-01'`,
    [conRepeticion.recurrenteId]
  );
  igual(
    [deJunio.rows[0].n, Number(deJunio.rows[0].monto)],
    ["1", 32000],
    "en junio se genera el estimado, con el monto del gasto original"
  );

  // UNA PÓLIZA ANUAL PAGADA EN MARZO SE ANCLA EN MARZO, no en enero.
  const anualDesdeGasto = await conAlcanceTenant(tenantId, (db) =>
    registrarGasto(db, tenantId, {
      fecha: "2027-03-08",
      categoriaId,
      descripcion: "Póliza de responsabilidad civil",
      monto: 210000,
      sinComprobante: true,
      personaId,
      repetir: { frecuencia: "anual" },
    })
  );
  const laPoliza = (
    await conAlcanceTenant(tenantId, (db) => recurrentes(db, tenantId, "2027-03-08"))
  ).find((r) => r.id === anualDesdeGasto.recurrenteId);
  igual(
    [laPoliza?.frecuencia, laPoliza?.mes_ancla, laPoliza?.dia_del_mes],
    ["anual", 3, 8],
    "la anual se ancla en el mes del gasto: marzo, no enero"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 12. Limpieza ===");
  await limpiar();
  const quedan = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM tenants WHERE nombre LIKE $1`,
    [`${PREFIJO}%`]
  );
  igual(quedan.rows[0].n, "0", "las clínicas de prueba se borraron");

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : "\nHAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

void main();
