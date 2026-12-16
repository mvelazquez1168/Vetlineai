// LIMPIEZA DE PREVENTIVOS DUPLICADOS (4f) — VERIFICADOR
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_preventivos_duplicados.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LAS ASERCIONES QUE IMPORTAN
// ---------------------------------------------------------------------
//
// No es «borra duplicados». Es:
//
//   1. que NO se lleve por delante el antirrepetido. Cuatro tablas
//      apuntan a la aplicación con `ON DELETE CASCADE`, y una de ellas
//      —`notificacion_preventivos`, 211 filas en producción— es la que
//      recuerda por qué dosis ya se le escribió al dueño. Borrarla es
//      volver a escribirle. La limpieza tiene que MOVERLA.
//   2. que la decisión de la clínica sobreviva: `preventivos_revision`
//      es lo que Fiorela aceptó o sacó de la lista.
//   3. que la fila borrada quede entera y se pueda volver a insertar.
//   4. que la carga ya no vuelva a traer una aplicación que está.
//   5. que lo vigente NO cambie: la limpieza borra copias, no dosis.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  REFERENCIAS_A_LA_APLICACION,
  gruposDeDuplicados,
  limpiarDuplicados,
  yaExisteLaAplicacion,
} from "../migracion/preventivosDuplicados";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-prev-dup";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_preventivos_duplicados");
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
       VALUES ($1,'Quien limpia',$2,'x',true,false) RETURNING id`,
      [tenantId, `${PREFIJO}-admin@probe.test`]
    )
  ).rows[0].id;
  const duenio = (
    await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, email) VALUES ($1,'Due Probe',$2) RETURNING id`,
      [tenantId, `${PREFIJO}-duenio@probe.test`]
    )
  ).rows[0].id;
  const paciente = (
    await pool.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
       VALUES ($1,$2,'Probe','perro','activo',94001) RETURNING id`,
      [tenantId, duenio]
    )
  ).rows[0].id;

  const aplicacion = async (datos: {
    tipo: string;
    fecha: string;
    vacuna?: string | null;
    subtipo?: string | null;
    lote?: string | null;
    confianza?: string;
    producto?: string | null;
  }) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, subtipo_desparasitacion, producto_desparasitacion, lote, historico,
            origen_sistema, confianza)
         VALUES ($1,$2,$3,$4::date,$4::date + 365,$5,$6,$7,$8,true,'digital_vet',$9)
         RETURNING id`,
        [
          tenantId,
          paciente,
          datos.tipo,
          datos.fecha,
          datos.vacuna ?? null,
          datos.subtipo ?? null,
          datos.producto ?? null,
          datos.lote ?? null,
          datos.confianza ?? "confirmada",
        ]
      )
    ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. LA MISMA DOSIS ESCRITA DISTINTO ES UN SOLO GRUPO");
    // ===============================================================
    // Dos redacciones del mismo combinado: si agrupara por el texto, no
    // las vería. Medicavet tiene 72 redacciones para seis vacunas.
    //
    // «polivalente» y «multiple» son la misma serie para
    // `prev_series_de_vacuna` (migración 272), y por eso las dos filas de
    // abajo cubren exactamente multiple_canina + rabia aunque no se
    // parezcan. Mi primer intento usó «antirrabica», que NO resuelve a
    // rabia —el patrón es `rabia` y «antirrabica» no la contiene—: el
    // verificador lo marcó en rojo y tenía razón.
    const pobre = await aplicacion({
      tipo: "vacunacion",
      fecha: "2026-03-10",
      vacuna: "VACUNA MULTIPLE + RABIA",
    });
    const rica = await aplicacion({
      tipo: "vacunacion",
      fecha: "2026-03-10",
      vacuna: "Vacuna polivalente y rabia anual",
      lote: "L-998",
    });

    let grupos = await conAlcanceTenant(tenantId, (db) => gruposDeDuplicados(db, tenantId));
    assert(grupos.length === 1, "dos redacciones del mismo combinado son UN grupo", grupos.length);
    assert(
      grupos[0]?.sobrevivienteId === rica,
      "y se queda la que más datos trae, no la primera ni la última",
      grupos[0]?.sobrevivienteId === pobre ? "se quedó la pobre" : "ok"
    );

    // ===============================================================
    console.log("\n2. EL ANTIRREPETIDO NO SE BORRA: SE MUEVE");
    // ===============================================================
    // Es el defecto que esto cierra. `notificacion_preventivos` cuelga de
    // la aplicación con ON DELETE CASCADE: borrar la duplicada se lleva
    // el registro de que a este dueño YA se le escribió por esta dosis, y
    // el próximo resumen se lo vuelve a mandar.
    const notif = (
      await pool.query<{ id: string }>(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, asunto, contenido, estado)
         VALUES ($1,'resumen_preventivos','propietario',$2,$3,'Probe','Probe','enviada')
         RETURNING id`,
        [tenantId, duenio, paciente]
      )
    ).rows[0].id;
    // Colgada de la que SE VA, que es el caso que importa.
    await pool.query(
      `INSERT INTO notificacion_preventivos (tenant_id, notificacion_id, cuidado_preventivo_id)
       VALUES ($1,$2,$3)`,
      [tenantId, notif, pobre]
    );
    // Y una decisión de la clínica, también sobre la que se va.
    await pool.query(
      `INSERT INTO preventivos_revision (tenant_id, cuidado_id, estado, motivo, revisado_por)
       VALUES ($1,$2,'eliminada','duplicado',$3)`,
      [tenantId, pobre, persona]
    );

    const r = await conAlcanceTenant(tenantId, (db) =>
      limpiarDuplicados(db, tenantId, { aplicar: true, personaId: persona })
    );
    assert(r.filasEliminadas === 1, "se elimina una sola fila del grupo", r.filasEliminadas);

    const queda = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE id = $1`,
      [rica]
    );
    assert(queda.rows[0].n === "1", "la que tenía más datos sigue ahí", queda.rows[0].n);

    const anti = await pool.query<{ cuidado_preventivo_id: string }>(
      `SELECT cuidado_preventivo_id FROM notificacion_preventivos WHERE notificacion_id = $1`,
      [notif]
    );
    assert(
      anti.rowCount === 1 && anti.rows[0].cuidado_preventivo_id === rica,
      "el antirrepetido NO se borró: quedó apuntando a la que sobrevive",
      anti.rowCount === 0 ? "se lo llevó el CASCADE" : anti.rows[0]?.cuidado_preventivo_id
    );

    const rev = await pool.query<{ cuidado_id: string; motivo: string }>(
      `SELECT cuidado_id, motivo FROM preventivos_revision WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      rev.rowCount === 1 && rev.rows[0].cuidado_id === rica,
      "y la decisión de la clínica tampoco: sigue, sobre la que queda",
      rev.rowCount === 0 ? "se perdió" : rev.rows[0]?.cuidado_id
    );

    // ===============================================================
    console.log("\n3. LA FILA BORRADA QUEDA ENTERA Y SE PUEDE DEVOLVER");
    // ===============================================================
    const aud = await pool.query<{
      cuidado_id: string;
      sobreviviente_id: string;
      fila: Record<string, unknown>;
      referencias: Record<string, number>;
    }>(`SELECT cuidado_id, sobreviviente_id, fila, referencias FROM preventivos_eliminados
         WHERE tenant_id = $1`, [tenantId]);
    assert(aud.rowCount === 1, "una fila de auditoría por fila eliminada", aud.rowCount);
    assert(
      aud.rows[0]?.cuidado_id === pobre && aud.rows[0]?.sobreviviente_id === rica,
      "que dice cuál se borró y cuál quedó en su lugar"
    );
    // LA FILA COMPLETA, no un resumen: si mañana resulta que no era un
    // duplicado, esto es lo único que permite devolverla.
    const campos = Object.keys(aud.rows[0]?.fila ?? {});
    const esperados = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM information_schema.columns
        WHERE table_name = 'cuidados_preventivos'`
    );
    assert(
      campos.length === Number(esperados.rows[0].n),
      "con TODAS las columnas de la tabla, no una lista escrita a mano",
      `${campos.length} de ${esperados.rows[0].n}`
    );
    assert(
      (aud.rows[0]?.fila as Record<string, unknown>)?.vacuna === "VACUNA MULTIPLE + RABIA",
      "y con el texto original de la aplicación que se fue",
      (aud.rows[0]?.fila as Record<string, unknown>)?.vacuna
    );
    assert(
      (aud.rows[0]?.referencias as Record<string, number>)?.notificacion_preventivos === 1,
      "y cuántas referencias se le movieron, por tabla",
      aud.rows[0]?.referencias
    );

    // ===============================================================
    console.log("\n4. LAS CUATRO TABLAS QUE APUNTAN ESTÁN DECLARADAS");
    // ===============================================================
    // Una tabla nueva que apunte a la aplicación y que nadie agregue a la
    // lista se perdería en silencio, que es exactamente lo que pasó con
    // la unión de clientes (10 de 50 tablas). Se compara contra el
    // esquema, no contra la memoria.
    const delEsquema = await pool.query<{ tabla: string; columna: string }>(
      `SELECT tc.table_name AS tabla, kcu.column_name AS columna
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
         JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
        WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name = 'cuidados_preventivos'
          AND ccu.column_name = 'id'`
    );
    const declaradas = new Set(REFERENCIAS_A_LA_APLICACION.map((x) => `${x.tabla}.${x.columna}`));
    const faltan = delEsquema.rows
      .map((f) => `${f.tabla}.${f.columna}`)
      .filter((x) => !declaradas.has(x));
    assert(
      faltan.length === 0,
      `las ${delEsquema.rowCount} referencias del esquema están declaradas`,
      faltan
    );

    // ===============================================================
    console.log("\n5. LA CARGA YA NO VUELVE A TRAER LO QUE ESTÁ");
    // ===============================================================
    const ya = await conAlcanceTenant(tenantId, (db) =>
      yaExisteLaAplicacion(db, tenantId, {
        pacienteId: paciente,
        tipo: "vacunacion",
        fechaAplicacion: "2026-03-10",
        // OTRA REDACCIÓN MÁS: la pregunta es por la serie, no por el texto.
        vacuna: "CANIGEN DHPPI + RABIA, REFUERZO ANUAL",
      })
    );
    assert(ya, "una redacción distinta de la misma vacuna, el mismo día, YA ESTÁ");

    const otraFecha = await conAlcanceTenant(tenantId, (db) =>
      yaExisteLaAplicacion(db, tenantId, {
        pacienteId: paciente,
        tipo: "vacunacion",
        fechaAplicacion: "2026-03-11",
        vacuna: "VACUNA MULTIPLE + RABIA",
      })
    );
    assert(!otraFecha, "pero la de otro día NO: es otra aplicación");

    const otraSerie = await conAlcanceTenant(tenantId, (db) =>
      yaExisteLaAplicacion(db, tenantId, {
        pacienteId: paciente,
        tipo: "vacunacion",
        fechaAplicacion: "2026-03-10",
        vacuna: "VACUNA TOS DE LAS PERRERAS",
      })
    );
    assert(!otraSerie, "y otra vacuna el mismo día tampoco");

    // ===============================================================
    console.log("\n6. LA DESPARASITACIÓN SIN SUBTIPO PASA A «interna»");
    // ===============================================================
    // Sin subtipo la serie es la cadena vacía: no es interna ni externa,
    // y por eso no supera a ninguna interna anterior. Es el caso de Max,
    // Dante y Camila del 11/12.
    const sinSubtipo = await aplicacion({
      tipo: "desparasitacion",
      fecha: "2026-12-11",
      producto: "ENDOGARD 10 kg",
    });
    const conSubtipo = await aplicacion({
      tipo: "desparasitacion",
      fecha: "2026-12-11",
      subtipo: "interna",
      producto: "DRONTAL PLUS 10KG",
    });
    const antes = await conAlcanceTenant(tenantId, (db) => gruposDeDuplicados(db, tenantId));
    assert(
      antes.length === 0,
      "sin subtipo NO agrupa con la interna del mismo día: son series distintas",
      antes.length
    );

    const r2 = await conAlcanceTenant(tenantId, (db) =>
      limpiarDuplicados(db, tenantId, { aplicar: true, personaId: persona })
    );
    assert(r2.subtiposCompletados === 1, "se completa el subtipo que faltaba", r2.subtiposCompletados);
    assert(
      r2.filasEliminadas === 1,
      "y recién entonces las dos son la misma: se elimina una",
      r2.filasEliminadas
    );
    const quedoDespa = await pool.query<{ id: string; subtipo_desparasitacion: string }>(
      `SELECT id, subtipo_desparasitacion FROM cuidados_preventivos
        WHERE tenant_id = $1 AND tipo = 'desparasitacion'`,
      [tenantId]
    );
    assert(
      quedoDespa.rowCount === 1 && quedoDespa.rows[0].subtipo_desparasitacion === "interna",
      "queda una sola desparasitación y con subtipo",
      quedoDespa.rows.map((f) => f.subtipo_desparasitacion)
    );
    // CUÁL DE LAS DOS QUEDA NO ESTÁ DETERMINADO, Y ES CORRECTO: después
    // de completar el subtipo las dos traen los mismos datos, así que no
    // hay una «con más datos». Lo que sí tiene que pasar es que la que
    // quede esté completa.
    //
    // LO QUE ESTO CUESTA, y va en el informe: las dos filas de Camila del
    // 11/12 nombran productos distintos (OVISTOP 2 KG y OVISTOP 5 KG), así
    // que quedarse con una pierde el nombre del otro producto. La fila
    // entera queda en `preventivos_eliminados`, que es de donde se saca si
    // alguien pregunta.
    assert(
      [sinSubtipo, conSubtipo].includes(quedoDespa.rows[0]?.id),
      "la que queda es una de las dos, y con su producto",
      quedoDespa.rows[0]?.id
    );

    // ===============================================================
    console.log("\n7. LO VIGENTE NO CAMBIA: SE BORRAN COPIAS, NO DOSIS");
    // ===============================================================
    // La prueba de que el envío del jueves no se mueve. Antes de limpiar,
    // la vista devuelve una fila POR COPIA; después, una sola — pero las
    // mismas series, el mismo día y el mismo vencimiento.
    const vig = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ serie: string; fecha_proxima_recomendada: Date }>(
        `SELECT serie, fecha_proxima_recomendada FROM preventivos_vigentes
          WHERE tenant_id = $1 ORDER BY serie`,
        [tenantId]
      )
    );
    const series = vig.rows.map((f) => f.serie).sort();
    assert(
      series.length === 2 && series.join("|") === "interna|multiple_canina+rabia",
      "quedan las dos series que el paciente tiene, una vez cada una",
      series
    );

    // ===============================================================
    console.log("\n8. EN SECO NO ESCRIBE NADA");
    // ===============================================================
    await aplicacion({ tipo: "vacunacion", fecha: "2025-01-05", vacuna: "VACUNA RABIA" });
    await aplicacion({ tipo: "vacunacion", fecha: "2025-01-05", vacuna: "refuerzo de rabia" });
    const cuantas = async () =>
      (
        await pool.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
          [tenantId]
        )
      ).rows[0].n;
    const antesDeSeco = await cuantas();
    const seco = await conAlcanceTenant(tenantId, (db) =>
      limpiarDuplicados(db, tenantId, { aplicar: false })
    );
    assert(seco.filasEliminadas === 1, "la corrida en seco dice qué eliminaría", seco.filasEliminadas);
    assert((await cuantas()) === antesDeSeco, "y no eliminó nada", await cuantas());
    assert(!seco.aplicado, "y lo declara en el resumen");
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
