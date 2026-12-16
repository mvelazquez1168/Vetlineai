// UNIR DOS FICHAS DE CLIENTE: QUE NO QUEDE NADA ATRÁS.
// Aprobado por Miguel el 15/12 a las 20:51.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_union_de_clientes.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LA ASERCIÓN QUE IMPORTA
// ---------------------------------------------------------------------
//
// No es «la unión funciona»: es **que no se olvide una tabla**. El
// defecto que esto cierra se midió el 15/12 contra el esquema real: 50
// tablas apuntan al propietario y la unión movía 10. El crédito y la
// fidelización —dos de las que Miguel nombró— quedaban colgando de una
// ficha que ninguna búsqueda muestra.
//
// Por eso la sección 1 no prueba un caso: compara la lista del código
// contra `information_schema` y exige que **toda** tabla con
// `propietario_id` esté declarada en una de las tres listas. Una tabla
// nueva que nadie clasifique hace fallar esto, que es lo único que impide
// que vuelva a quedarse corta.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  deshacerUnificacion,
  MOVER_CLIENTE,
  MOVER_SI_NO_CHOCA,
  NO_SE_MUEVEN_DEL_CLIENTE,
  unificarClientes,
} from "../crm/unificar";
import { descartarPar, gruposDeClientesDuplicados } from "../crm/duplicados";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-union-clientes";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_union_de_clientes");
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
       VALUES ($1,'Quien une',$2,'x',true,false) RETURNING id`,
      [tenantId, `${PREFIJO}-admin@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. NINGUNA TABLA QUEDA SIN CLASIFICAR");
    // ===============================================================
    const delEsquema = await pool.query<{ tabla: string; columna: string }>(
      `SELECT table_name AS tabla, column_name AS columna
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name IN ('propietario_id', 'receptor_propietario_id',
                              'referido_por_propietario_id')
        ORDER BY 1`
    );
    const clasificadas = new Set<string>([
      ...MOVER_CLIENTE.map((m) => m.tabla),
      ...MOVER_SI_NO_CHOCA.map((m) => m.tabla),
      ...Object.keys(NO_SE_MUEVEN_DEL_CLIENTE),
    ]);
    const sinClasificar = [
      ...new Set(delEsquema.rows.map((f) => f.tabla).filter((t) => !clasificadas.has(t))),
    ];
    assert(
      sinClasificar.length === 0,
      `las ${new Set(delEsquema.rows.map((f) => f.tabla)).size} tablas que apuntan al cliente están clasificadas`,
      sinClasificar
    );
    // Y AL REVÉS: una tabla declarada que ya no existe es una lista que
    // envejeció. Mover una tabla borrada revienta la unión entera.
    const existentes = new Set(delEsquema.rows.map((f) => f.tabla));
    const fantasmas = [...clasificadas].filter((t) => !existentes.has(t));
    assert(
      fantasmas.length === 0,
      "y ninguna lista nombra una tabla que ya no existe",
      fantasmas
    );

    // LAS QUE SE MUEVEN CON UN UPDATE A SECAS NO PUEDEN TENER UNA CLAVE
    // ÚNICA **NI PRIMARIA** SOBRE EL PROPIETARIO.
    //
    // «NI PRIMARIA» LO APRENDI ACA: esta sección preguntaba solo por
    // restricciones UNIQUE, y una clave primaria no lo es. Con eso
    // adentro aparecieron dos tablas mal clasificadas que habrían
    // reventado la unión el día que las dos fichas tuvieran fila
    // (`crm_campana_destinatarios`, `app_cli_aviso_asistente`).
    //
    // LAS QUE SE MUEVEN CON UN UPDATE A SECAS NO PUEDEN TENER UNA CLAVE
    // ÚNICA SOBRE EL PROPIETARIO: si la tuvieran, la unión reventaría el
    // día que las dos fichas tengan fila. Es la comprobación que decidió
    // en qué lista va cada una.
    const conUnica = await pool.query<{ tabla: string }>(
      `SELECT DISTINCT tc.table_name AS tabla
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage k
           ON k.constraint_name = tc.constraint_name
        WHERE tc.constraint_type IN ('UNIQUE', 'PRIMARY KEY') AND tc.table_schema = 'public'
          AND k.column_name = 'propietario_id'`
    );
    const unicas = new Set(conUnica.rows.map((f) => f.tabla));
    const malClasificadas = MOVER_CLIENTE.filter((m) => unicas.has(m.tabla)).map((m) => m.tabla);
    assert(
      malClasificadas.length === 0,
      "ninguna de las que se mueven a secas tiene clave única ni primaria sobre propietario_id",
      malClasificadas
    );

    // ===============================================================
    console.log("\n2. AL UNIR, TODO PASA A LA FICHA QUE QUEDA");
    // ===============================================================
    const queda = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Soledad Pizarro Alfaro','88880000') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    // LA ABSORBIDA TIENE EL CORREO QUE A LA OTRA LE FALTA: es el caso de
    // «los datos de contacto que la ficha que queda no tenga se completan
    // con los de las otras».
    const absorbida = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, email, direccion)
         VALUES ($1,'SOLEDAD  PIZARRO ALFARO','sole@probe.test','Barrio Escalante')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // Una venta, un paquete de fidelización y una oportunidad: tres cosas
    // que antes del 15/12 quedaban colgando.
    const cuenta = (
      await pool.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, estado)
         VALUES ($1, 9001, $2, 'cobrada') RETURNING id`,
        [tenantId, absorbida]
      )
    ).rows[0].id;
    await pool.query(
      // `clave_dedupe` es NOT NULL: es como el CRM evita detectar la
      // misma oportunidad dos veces.
      `INSERT INTO crm_oportunidades
         (tenant_id, propietario_id, origen, estado, titulo, clave_dedupe)
       VALUES ($1,$2,'recompra','detectada','Probe',$3)`,
      [tenantId, absorbida, `probe-union-${absorbida}`]
    );

    const r = await conAlcanceTenant(tenantId, (db) =>
      unificarClientes(db, tenantId, {
        sobrevivienteId: queda,
        absorbidoId: absorbida,
        personaId: persona,
      })
    );
    assert(!!r, "la unión se completa", r ? "sí" : "no");

    const dondeQuedo = await pool.query<{ propietario_id: string }>(
      `SELECT propietario_id FROM vta_cuentas WHERE id = $1`,
      [cuenta]
    );
    assert(
      dondeQuedo.rows[0].propietario_id === queda,
      "la venta quedó en la ficha que sobrevive",
      dondeQuedo.rows[0].propietario_id === absorbida ? "quedó en la absorbida" : "ok"
    );
    const oportunidad = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_oportunidades WHERE propietario_id = $1`,
      [queda]
    );
    assert(
      oportunidad.rows[0].n === "1",
      "y la oportunidad también: era una de las 25 que se quedaban atrás",
      oportunidad.rows[0].n
    );

    // ===============================================================
    console.log("\n3. EL CONTACTO QUE FALTABA SE COMPLETA");
    // ===============================================================
    const ficha = await pool.query<{
      telefono: string | null;
      email: string | null;
      direccion: string | null;
    }>(`SELECT telefono, email, direccion FROM propietarios WHERE id = $1`, [queda]);
    assert(
      ficha.rows[0].telefono === "88880000",
      "el teléfono que ya tenía NO se pisa",
      ficha.rows[0].telefono
    );
    assert(
      ficha.rows[0].email === "sole@probe.test",
      "y el correo que le faltaba se completa con el de la absorbida",
      ficha.rows[0].email
    );

    // ===============================================================
    console.log("\n4. LA ABSORBIDA NO SE BORRA: QUEDA MARCADA");
    // ===============================================================
    const marca = await pool.query<{ unificado_hacia_id: string | null; unificado_en: Date | null }>(
      `SELECT unificado_hacia_id, unificado_en FROM propietarios WHERE id = $1`,
      [absorbida]
    );
    assert(
      marca.rows[0].unificado_hacia_id === queda && marca.rows[0].unificado_en !== null,
      "la ficha absorbida sigue existiendo y apunta a la que quedó",
      marca.rows[0]
    );

    // ===============================================================
    console.log("\n5. QUEDA REGISTRADO QUÉ SE MOVIÓ Y DESDE DÓNDE");
    // ===============================================================
    // LA COLUMNA SE LLAMA `detalle`, no `movido`: mi primera versión
    // adivinó el nombre y el verificador se rompió. El `movido` va
    // adentro del jsonb.
    const aud = await pool.query<{
      detalle: { movido?: Record<string, number>; rellenado?: Record<string, unknown> };
      sobreviviente_nombre: string;
      absorbido_nombre: string;
    }>(
      `SELECT detalle, sobreviviente_nombre, absorbido_nombre FROM crm_unificaciones
        WHERE tenant_id = $1 AND absorbido_id = $2`,
      [tenantId, absorbida]
    );
    assert(aud.rowCount === 1, "una fila de auditoría por unión", aud.rowCount);
    const movido = aud.rows[0]?.detalle?.movido ?? {};
    assert(
      Object.keys(movido).some((k) => k.startsWith("vta_cuentas")),
      "que dice qué tablas se movieron y cuántas filas de cada una",
      movido
    );
    assert(
      !!aud.rows[0]?.detalle?.rellenado &&
        (aud.rows[0].detalle.rellenado as Record<string, unknown>).email === "sole@probe.test",
      "y qué datos de contacto se completaron, para poder deshacerlo",
      aud.rows[0]?.detalle?.rellenado
    );
    assert(
      !!aud.rows[0]?.absorbido_nombre && !!aud.rows[0]?.sobreviviente_nombre,
      "con el nombre de las dos fichas, que es desde dónde vino cada cosa",
      [aud.rows[0]?.sobreviviente_nombre, aud.rows[0]?.absorbido_nombre]
    );

    // ===============================================================
    console.log("\n6. LOS GRUPOS: TRES FICHAS SON UN GRUPO, NO TRES PARES");
    // ===============================================================
    // En Medicavet hay un nombre con 17 fichas: en pares son 136 filas de
    // pantalla para una sola decisión. Y la cadena importa: A y B
    // comparten teléfono, B y C comparten correo, los tres son uno.
    const uno = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Ramon Castro Vega','+50688881111') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const dos = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Otro Nombre Distinto','88881111',$2) RETURNING id`,
        [tenantId, "ramon@probe.test"]
      )
    ).rows[0].id;
    const tres = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, email)
         VALUES ($1,'Tercero Sin Relacion',$2) RETURNING id`,
        [tenantId, "ramon@probe.test"]
      )
    ).rows[0].id;

    const { grupos, enEspera } = await conAlcanceTenant(tenantId, (db) =>
      gruposDeClientesDuplicados(db, { limite: 50 })
    );
    const elGrupo = grupos.find((g) => g.fichas.some((f) => f.id === uno));
    assert(
      elGrupo?.fichas.length === 3,
      "tres fichas encadenadas por teléfono y correo son UN grupo de tres",
      elGrupo?.fichas.length
    );
    // EL +506 NO PUEDE SER LA DIFERENCIA. Es el mismo teléfono escrito de
    // dos formas, y así están cargados en Medicavet.
    assert(
      !!elGrupo?.fichas.some((f) => f.id === dos),
      "el teléfono con +506 y sin +506 es el mismo teléfono",
      elGrupo?.fichas.map((f) => f.telefono)
    );
    assert(
      elGrupo?.sugeridaId !== undefined && elGrupo.fichas.some((f) => f.id === elGrupo.sugeridaId),
      "y el grupo propone cuál queda, sin unir nada",
      elGrupo?.sugeridaId
    );

    // ===============================================================
    console.log("\n7. LA QUE ESPERA CONFIRMACIÓN NO SE PROPONE, PERO SE DICE");
    // ===============================================================
    // Miguel sacó a ANDREA QUIROS MENDEZ de la propuesta hasta que
    // Fiorela confirme si es una persona o el genérico de Digital Vet.
    // Apartarla en silencio sería peor: quien mire la lista creería que
    // no queda nada por revisar.
    for (let i = 0; i < 2; i += 1) {
      await pool.query(
        `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'ANDREA QUIROS MENDEZ')`,
        [tenantId]
      );
    }
    const conAndrea = await conAlcanceTenant(tenantId, (db) =>
      gruposDeClientesDuplicados(db, { limite: 50 })
    );
    assert(
      !conAndrea.grupos.some((g) => g.clave === "andrea quiros mendez"),
      "no aparece entre los grupos para unir"
    );
    assert(
      conAndrea.enEspera.some((e) => e.nombre.toUpperCase().includes("ANDREA")),
      "pero sí en «en espera», con el motivo escrito",
      conAndrea.enEspera.map((e) => e.nombre)
    );

    // ===============================================================
    console.log("\n8. «NO SON LA MISMA PERSONA» GANA SOBRE LAS CUATRO SEÑALES");
    // ===============================================================
    // El papá y el hijo comparten nombre y teléfono. Si alguien ya dijo
    // que no son el mismo, el sistema no puede volver a juntarlos de
    // rebote por otra señal.
    const papa = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Jimenez Padre Hijo','22223333') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const hijo = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Jimenez Padre Hijo','22223333') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const antesDeDescartar = await conAlcanceTenant(tenantId, (db) =>
      gruposDeClientesDuplicados(db, { limite: 50 })
    );
    assert(
      antesDeDescartar.grupos.some((g) => g.fichas.some((f) => f.id === papa)),
      "antes de descartarlos, los propone"
    );
    await conAlcanceTenant(tenantId, (db) =>
      descartarPar(db, tenantId, "propietario", [papa, hijo], persona, "es el papá y el hijo")
    );
    const despues = await conAlcanceTenant(tenantId, (db) =>
      gruposDeClientesDuplicados(db, { limite: 50 })
    );
    assert(
      !despues.grupos.some((g) => g.fichas.some((f) => f.id === papa)),
      "y después de «no son la misma persona», no vuelve a proponerlos"
    );

    // ===============================================================
    console.log("\n9. DESHACER DEVUELVE LAS FILAS, NO SOLO LA FICHA");
    // ===============================================================
    // Es lo que faltaba para que «reversa» signifique algo: la auditoría
    // guardaba CUÁNTAS filas se movieron, y con un conteo no hay reversa
    // posible —después de unir, las ventas que vinieron de la absorbida
    // son indistinguibles de las que el sobreviviente ya tenía—.
    const quedaB = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Reversa Probe','70000001') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const absorbidaB = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Reversa Probe','70000001',$2) RETURNING id`,
        [tenantId, "reversa@probe.test"]
      )
    ).rows[0].id;
    const ventaB = (
      await pool.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, estado)
         VALUES ($1, 9002, $2, 'cobrada') RETURNING id`,
        [tenantId, absorbidaB]
      )
    ).rows[0].id;

    const hecha = await conAlcanceTenant(tenantId, (db) =>
      unificarClientes(db, tenantId, {
        sobrevivienteId: quedaB,
        absorbidoId: absorbidaB,
        personaId: persona,
      })
    );
    assert(!!hecha.unificacionId, "la unión devuelve por dónde se deshace", hecha.unificacionId);

    const filasGuardadas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_unificacion_filas WHERE unificacion_id = $1`,
      [hecha.unificacionId]
    );
    assert(
      Number(filasGuardadas.rows[0].n) >= 1,
      "y queda anotada CADA fila que movió, no solo cuántas",
      filasGuardadas.rows[0].n
    );

    const reversa = await conAlcanceTenant(tenantId, (db) =>
      deshacerUnificacion(db, tenantId, hecha.unificacionId!, persona)
    );
    const volvio = await pool.query<{ propietario_id: string }>(
      `SELECT propietario_id FROM vta_cuentas WHERE id = $1`,
      [ventaB]
    );
    assert(
      volvio.rows[0].propietario_id === absorbidaB,
      "la venta volvió a la ficha de la que vino",
      volvio.rows[0].propietario_id === quedaB ? "se quedó en la sobreviviente" : "ok"
    );
    const correoB = await pool.query<{ email: string | null }>(
      `SELECT email FROM propietarios WHERE id = $1`,
      [quedaB]
    );
    assert(
      correoB.rows[0].email === null,
      "y el correo que se había completado automáticamente se devolvió a vacío",
      correoB.rows[0].email
    );
    assert(
      reversa.camposRestaurados.includes("email"),
      "y la reversa dice qué campos restauró",
      reversa.camposRestaurados
    );
    const vuelveAExistir = await pool.query<{ unificado_hacia_id: string | null }>(
      `SELECT unificado_hacia_id FROM propietarios WHERE id = $1`,
      [absorbidaB]
    );
    assert(
      vuelveAExistir.rows[0].unificado_hacia_id === null,
      "la ficha absorbida vuelve a aparecer en las búsquedas"
    );
    // LA AUDITORÍA NO SE REESCRIBE NI PARA DECIR QUE SE DESHIZO: la fila
    // de la unión es solo de inserción (disparador de la migración 126),
    // así que deshacer escribe AL LADO. Mi primera versión le agregaba dos
    // columnas a `crm_unificaciones` y el verificador lo rechazó con el
    // mensaje del disparador, que tenía razón.
    const sigueEntera = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_unificaciones WHERE id = $1`,
      [hecha.unificacionId]
    );
    assert(sigueEntera.rows[0].n === "1", "la fila de la unión sigue, sin tocar");
    const marcada = await pool.query<{ deshecha_en: Date | null; devueltas: unknown }>(
      `SELECT deshecha_en, devueltas FROM crm_unificaciones_deshechas WHERE unificacion_id = $1`,
      [hecha.unificacionId]
    );
    assert(
      marcada.rowCount === 1 && marcada.rows[0].deshecha_en !== null,
      "y la reversa queda anotada en su propia fila, con qué devolvió",
      marcada.rows[0]?.devueltas
    );
    let dosVeces = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        deshacerUnificacion(db, tenantId, hecha.unificacionId!, persona)
      );
    } catch (e) {
      dosVeces = (e as Error).message;
    }
    assert(
      dosVeces.includes("ya se había deshecho"),
      "deshacer dos veces lo dice en castellano, no revienta",
      dosVeces
    );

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
