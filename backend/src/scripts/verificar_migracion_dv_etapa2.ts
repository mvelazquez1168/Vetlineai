// Verificador: MIGRACIÓN DESDE DIGITAL VET, ETAPA 2 — prompt 21b.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_migracion_dv_etapa2.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// SOLO CON ARCHIVOS SINTÉTICOS
// ---------------------------------------------------------------------
//
// Los datos reales de Medicavet no entran a esta máquina. Las tablas de
// prueba se arman a mano con los casos que importan, que son los que el
// cruce puede resolver mal:
//
//   · un cliente con UNA mascota (la venta alcanza);
//   · un cliente con DOS mascotas y una consulta que lo desempata;
//   · un cliente con DOS mascotas y NADA que lo desempate (a la cola);
//   · una consulta que dice «pendiente: vacuna rabia», que NO es una
//     aplicación;
//   · un vencimiento ya pasado, que no puede generar un aviso.
//
// LA PRUEBA MÁS IMPORTANTE es la del «pendiente»: cargar una vacuna
// que no se aplicó deja a una mascota sin proteger con el sistema
// diciendo que está al día.
import fs from "fs";
import os from "os";
import path from "path";
import { pool } from "../db";
import { hoyEnLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { clasificarItem, mencionesDelTexto, normalizarItem, vencimientoDe } from "../migracion/etapa2";
import { correrEtapa2, informeEtapa2 } from "../migracion/etapa2Guion";
import {
  TABLAS_BORRADO_MANUAL_EN_PURGA,
  TABLAS_BORRADO_MANUAL_SIN_TENANT_ID,
} from "../tablasTenant";

const PREFIJO = "probe-etapa2";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Las ventas, como tabla HTML con extensión .xls (lo que exporta la grilla). */
function ventasDePrueba(): string {
  const enc =
    "<tr><th>Documento</th><th>Fecha</th><th>Cliente Id</th><th>Cliente</th><th>Item</th>" +
    "<th>Cantidad</th><th>Precio</th><th>IVA</th></tr>";
  return `<html><body><table>
${enc}
<tr><td>F-001</td><td>10/03/2024</td><td>5001</td><td>Ana Solano</td><td>1035 VACUNA MULTIPLE</td><td>1</td><td>18000</td><td>0</td></tr>
<tr><td>F-002</td><td>12/03/2024</td><td>5002</td><td>Beto Mora</td><td>1036 VACUNA RABIA</td><td>1</td><td>12000</td><td>0</td></tr>
<tr><td>F-003</td><td>15/03/2024</td><td>5003</td><td>Clara Ruiz</td><td>BRAVECTO 20-40 KG</td><td>1</td><td>25000</td><td>0</td></tr>
<tr><td>F-004</td><td>20/03/2024</td><td>5001</td><td>Ana Solano</td><td>CONSULTA GENERAL</td><td>1</td><td>15000</td><td>1950</td></tr>
<tr><td>F-005</td><td>22/03/2024</td><td></td><td></td><td>CONSULTA GENERAL</td><td>1</td><td>15000</td><td>1950</td></tr>
<tr><td>F-006</td><td>05/01/2020</td><td>5003</td><td>Clara Ruiz</td><td>1035 VACUNA MULTIPLE</td><td>1</td><td>14000</td><td>0</td></tr>
<tr><td>F-007</td><td>02/04/2024</td><td>5003</td><td>Clara Ruiz</td><td>Albeitar Hemograma Completo</td><td>1</td><td>22000</td><td>0</td></tr>
</table></body></html>`;
}

/**
 * Las consultas, con LAS COLUMNAS REALES del reporte de Medicavet:
 * `Cliente` y `Mascota` por nombre, además del `No. expediente`, y el
 * médico en la columna `Usuario`.
 */
function expedientesDePrueba(): string {
  const enc =
    "<tr><th>Id</th><th>Cliente</th><th>Mascota</th><th>No. expediente</th><th>Fecha</th>" +
    "<th>Motivo de consulta</th><th>Diagnóstico presuntivo</th><th>Plan de tratamiento</th>" +
    "<th>Seguimiento</th><th>Exámenes de laboratorio</th><th>Patología permanente</th>" +
    "<th>Usuario</th></tr>";
  const fila = (
    id: string,
    cliente: string,
    mascota: string,
    exp: string,
    fecha: string,
    motivo: string,
    diag: string,
    plan: string,
    lab: string,
    patologia: string,
    usuario: string
  ) =>
    `<tr><td>${id}</td><td>${cliente}</td><td>${mascota}</td><td>${exp}</td><td>${fecha}</td>` +
    `<td>${motivo}</td><td>${diag}</td><td>${plan}</td><td></td><td>${lab}</td>` +
    `<td>${patologia}</td><td>${usuario}</td></tr>`;

  return `<html><body><table>
${enc}
${fila("C-1", "Ana Solano", "Toby", "901", "10/03/2024", "Vacunacion anual", "Sano", "Se aplica vacuna multiple", "", "", "Dra. Ana Lopez")}
${fila("C-2", "Ana Solano", "Luna", "903", "25/03/2024", "Control", "Sano", "Todo bien", "", "", "Dr. Fantasma")}
${fila("C-3", "Ana Solano", "Toby", "901", "18/03/2024", "Revision", "Sano", "Pendiente: vacuna rabia el proximo mes", "", "", "Dra. Ana Lopez")}
${fila("C-4", "Clara Ruiz", "Mía", "904", "01/02/2024", "Control", "Sano", "Se desparasito con Drontal", "", "Displasia de cadera", "Dra. Ana Lopez")}
${fila("C-5", "Ana Solano", "Pelusa", "999", "03/04/2024", "Control", "Sano", "Sin novedad", "", "", "Dra. Ana Lopez")}
${fila("C-6", "Clara Ruiz", "Mía", "904", "02/04/2024", "Decaimiento", "Anemia leve", "Amoxipets 250 mg: 1/2 tab cada 12 horas por 7 dias", "Hemograma: anemia leve, sin leucocitosis", "", "Dra. Ana Lopez")}
</table></body></html>`;
}

async function limpiar(): Promise<void> {
  const ids = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of ids.rows) {
    for (const tabla of TABLAS_BORRADO_MANUAL_EN_PURGA) {
      await pool.query(`DELETE FROM ${tabla} WHERE tenant_id = $1`, [id]);
    }
    for (const { sql } of TABLAS_BORRADO_MANUAL_SIN_TENANT_ID) {
      await pool.query(sql, [id]);
    }
  }
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_migracion_dv_etapa2");
  await limpiar();

  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mig-dv2-"));
  fs.writeFileSync(path.join(carpeta, "ventas-prueba.xls"), ventasDePrueba(), "utf8");
  fs.writeFileSync(path.join(carpeta, "expedientes-prueba.xls"), expedientesDePrueba(), "utf8");

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n=== 1. Las reglas, sin tocar la base ===");
    // =================================================================
    assert(
      clasificarItem("1035 VACUNA MULTIPLE")?.tipo === "vacunacion",
      "«1035 VACUNA MULTIPLE» es una vacuna"
    );
    assert(
      clasificarItem("VACUNA ANUAL CANINA (MULTIPLE + RABIA)")?.aplicaciones === 2,
      "y «VACUNA ANUAL CANINA (MULTIPLE + RABIA)» son DOS aplicaciones, no una",
      clasificarItem("VACUNA ANUAL CANINA (MULTIPLE + RABIA)")?.aplicaciones
    );
    assert(
      clasificarItem("BRAVECTO 20-40 KG")?.subtipo === "externa",
      "Bravecto es desparasitación EXTERNA"
    );
    assert(
      clasificarItem("DRONTAL PLUS")?.subtipo === "interna",
      "y Drontal, interna"
    );
    assert(clasificarItem("CONSULTA GENERAL") === null, "una consulta no es ninguna de las dos");
    assert(
      normalizarItem("1035 VACUNA MULTIPLE") === normalizarItem("VACUNA MULTIPLE"),
      "el número de código no cambia de qué ítem se habla",
      normalizarItem("1035 VACUNA MULTIPLE")
    );

    // --- La regla que más importa ------------------------------------
    assert(
      mencionesDelTexto("Se aplica vacuna multiple").length === 1,
      "«Se aplica vacuna multiple» ES una aplicación"
    );
    assert(
      mencionesDelTexto("Pendiente: vacuna rabia el proximo mes").length === 0,
      "«PENDIENTE: vacuna rabia» NO ES UNA APLICACIÓN. Cargarla dejaría a una mascota sin " +
        "proteger con el sistema diciendo que está al día"
    );
    assert(
      mencionesDelTexto("Se recomienda refuerzo en un mes").length === 0,
      "ni «se recomienda refuerzo en un mes»"
    );
    assert(
      mencionesDelTexto("Se aplica vacuna multiple. Pendiente rabia").length === 1,
      "y en «Se aplica multiple. Pendiente rabia» cuenta UNA: se mira frase por frase",
      mencionesDelTexto("Se aplica vacuna multiple. Pendiente rabia").length
    );

    assert(
      vencimientoDe("vacunacion", undefined, "2024-03-10") === "2025-03-10",
      "la vacuna vence en un año"
    );
    assert(
      vencimientoDe("desparasitacion", "externa", "2024-03-15") === "2024-04-15",
      "la desparasitación externa, en un mes"
    );
    assert(
      vencimientoDe("desparasitacion", "interna", "2024-03-15") === "2024-06-15",
      "la interna, en tres meses"
    );

    // =================================================================
    console.log("\n=== 2. Los clientes y las mascotas de la etapa 1 ===");
    // =================================================================
    const ids = await conAlcanceTenant(tenantId, async (db) => {
      const cliente = async (origen: string, nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, origen_sistema, origen_id, importado_en)
             VALUES ($1,$2,'digital_vet',$3,now()) RETURNING id`,
            [tenantId, nombre, origen]
          )
        ).rows[0].id;
      const mascota = async (duenoId: string, nombre: string, exp: string, num: number) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado,
                                    numero_expediente, origen_sistema, origen_id, importado_en)
             VALUES ($1,$2,$3,'perro','activo',$4,'digital_vet',$5,now()) RETURNING id`,
            [tenantId, duenoId, nombre, num, exp]
          )
        ).rows[0].id;

      // Ana: DOS mascotas. La consulta del mismo día desempata.
      const ana = await cliente("5001", "Ana Solano");
      const toby = await mascota(ana, "Toby", "901", 901);
      const luna = await mascota(ana, "Luna", "903", 903);
      // Beto: DOS mascotas y ninguna consulta que lo desempate → cola.
      const beto = await cliente("5002", "Beto Mora");
      await mascota(beto, "Rocky", "902", 902);
      await mascota(beto, "Nala", "905", 905);
      // Clara: UNA mascota. La venta alcanza.
      const clara = await cliente("5003", "Clara Ruiz");
      const mia = await mascota(clara, "Mía", "904", 904);

      // El médico que SÍ existe en Vetline.
      await db.query(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura, estado)
         VALUES ($1,'Dra. Ana Lopez',$2,'probe',true,'CMV-9001','activo')`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      return { ana, toby, luna, beto, clara, mia };
    });

    // LA CONSULTA C-5 apunta al expediente 999, que no existe entre los
    // pacientes importados: prueba que una consulta huérfana se reporta
    // en vez de romper la corrida.

    // =================================================================
    console.log("\n=== 3. El ensayo no escribe nada ===");
    // =================================================================
    const contar = async (tabla: string): Promise<number> =>
      Number(
        (
          await pool.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM ${tabla} WHERE tenant_id = $1`,
            [tenantId]
          )
        ).rows[0].n
      );

    const antesAtenciones = await contar("atenciones");
    const antesCuentas = await contar("vta_cuentas");

    const ensayo = await conAlcanceTenant(tenantId, (db) =>
      correrEtapa2(db, { carpeta, tenantId, modo: "ensayo" })
    );
    assert(
      (await contar("atenciones")) === antesAtenciones &&
        (await contar("vta_cuentas")) === antesCuentas,
      "EL ENSAYO NO ESCRIBE NI UNA FILA"
    );
    assert(
      ensayo.resumen.consultas.leidas === 6 && ensayo.resumen.ventas.lineasLeidas === 7,
      "y aun así lee todo: 6 consultas y 7 líneas de venta",
      { consultas: ensayo.resumen.consultas.leidas, ventas: ensayo.resumen.ventas.lineasLeidas }
    );

    // =================================================================
    console.log("\n=== 4. La aplicación ===");
    // =================================================================
    const r = (
      await conAlcanceTenant(tenantId, (db) =>
        correrEtapa2(db, { carpeta, tenantId, modo: "aplicado" })
      )
    ).resumen;

    // LA C-5 apunta al expediente 999, que no existe. Ya no se descarta:
    // su mascota se crea desde el propio expediente, que es lo que pide
    // la aprobación de la carga real —el reporte de pacientes trae 526
    // y los expedientes mencionan 1 275—.
    assert(
      r.consultas.creadas === 6,
      "se cargaron las 6 consultas: la del expediente que faltaba también, creando su mascota",
      r.consultas.creadas
    );
    assert(
      r.consultas.pacientesCreados === 1,
      "y se creó UNA mascota que no estaba en el reporte de pacientes",
      r.consultas.pacientesCreados
    );
    const creada = await pool.query<{
      nombre: string;
      especie: string | null;
      faltantes: string[];
      exp: string | null;
      dueno: string;
    }>(
      `SELECT pa.nombre, pa.especie, pa.expediente_anterior AS exp, pr.nombre AS dueno,
              pacientes_datos_basicos_faltantes(pa.especie, NULL, pa.raza_id, pa.sexo,
                pa.estado_reproductivo, pa.fecha_nacimiento, pa.edad_anios) AS faltantes
         FROM pacientes pa JOIN propietarios pr ON pr.id = pa.propietario_id
        WHERE pa.tenant_id = $1 AND pa.origen_id = '999'`,
      [tenantId]
    );
    assert(
      creada.rows[0]?.especie === "",
      "SIN ESPECIE: no se adivina «perro» porque la mayoría lo sea. Nace con la ficha incompleta",
      creada.rows[0]?.especie
    );
    assert(
      creada.rows[0]?.dueno === "Ana Solano",
      "y colgada de su dueño real cuando el nombre de la consulta lo identifica",
      creada.rows[0]?.dueno
    );
    assert(
      (creada.rows[0]?.faltantes ?? []).includes("especie"),
      "y el sistema la cuenta como ficha por completar: la cadena vacía NO aparenta ser un dato",
      creada.rows[0]?.faltantes
    );
    const avisoCreada = await pool.query<{ detalle: string }>(
      `SELECT detalle FROM mig_pendientes
        WHERE tenant_id = $1 AND origen_id = '999' AND cola = 'paciente_sin_dueno'`,
      [tenantId]
    );
    assert(
      (avisoCreada.rows[0]?.detalle ?? "").includes("no estaba en el reporte de pacientes"),
      "con su fila en la cola, diciendo qué le falta",
      avisoCreada.rows[0]?.detalle?.slice(0, 80)
    );
    assert(
      r.consultas.medicosSinMapear.includes("Dr. Fantasma"),
      "y el médico que no tiene usuario en Vetline se reporta",
      r.consultas.medicosSinMapear
    );
    const conNombre = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM atenciones
        WHERE tenant_id = $1 AND medico_nombre_origen IS NOT NULL`,
      [tenantId]
    );
    assert(
      conNombre.rows[0].n === "1",
      "su consulta se cargó igual, con el nombre tal como venía: el dato existe y perderlo sería peor",
      conNombre.rows[0].n
    );

    const soloLectura = await pool.query<{ estado: string; creado: string }>(
      `SELECT estado, creado_en::date::text AS creado FROM atenciones
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' ORDER BY creado_en LIMIT 1`,
      [tenantId]
    );
    assert(
      soloLectura.rows[0]?.estado === "cerrada",
      "las atenciones importadas quedan CERRADAS: son de solo lectura"
    );
    assert(
      soloLectura.rows[0]?.creado === "2024-02-01",
      "y con su FECHA REAL, no la de hoy: es lo que ordena la línea de tiempo y alimenta la estacionalidad",
      soloLectura.rows[0]?.creado
    );

    // --- Las ventas --------------------------------------------------
    assert(r.ventas.creadas === 7, "siete documentos de venta cargados", r.ventas.creadas);
    assert(r.ventas.sinCliente === 1, "uno sin cliente: la venta de mostrador se carga igual", r.ventas.sinCliente);
    const cuentas = await pool.query<{ sesion: string | null; estado: string; cerrada: string }>(
      `SELECT sesion_id::text AS sesion, estado, cerrada_en::date::text AS cerrada
         FROM vta_cuentas WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    assert(
      cuentas.rows.every((c) => c.sesion === null && c.estado === "cobrada"),
      "TODAS cobradas y SIN sesión de caja: una venta de 2024 no pertenece al arqueo de hoy"
    );
    const movimientos = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM inv_movimientos WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      movimientos.rows[0].n === "0",
      "y NO movieron inventario: ni un movimiento",
      movimientos.rows[0].n
    );
    const comprobantes = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_comprobantes WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(comprobantes.rows[0].n === "0", "ni emitieron comprobantes");

    assert(
      Math.round(r.ventas.porMes["2024-03"] ?? 0) === 85000,
      "el total de marzo de 2024 es el que suman las líneas: 18000+12000+25000+15000+15000",
      r.ventas.porMes["2024-03"]
    );

    // =================================================================
    console.log("\n=== 5. EL CRUCE, que es lo que puede salir mal ===");
    // =================================================================
    const aplicaciones = await pool.query<{
      paciente: string;
      tipo: string;
      fecha: string;
      confianza: string;
      origen_dato: string;
    }>(
      `SELECT pa.nombre AS paciente, cp.tipo, cp.fecha_aplicacion::text AS fecha,
              cp.confianza, cp.origen_dato
         FROM cuidados_preventivos cp JOIN pacientes pa ON pa.id = cp.paciente_id
        WHERE cp.tenant_id = $1 AND cp.origen_sistema = 'digital_vet'
        ORDER BY cp.fecha_aplicacion`,
      [tenantId]
    );
    const dice = (p: string, f: string) =>
      aplicaciones.rows.find((a) => a.paciente === p && a.fecha === f);

    assert(
      dice("Toby", "2024-03-10")?.origen_dato === "ambos",
      "ANA TIENE DOS MASCOTAS y la consulta del mismo día desempata: la vacuna es de Toby",
      aplicaciones.rows.map((a) => `${a.paciente} ${a.fecha} ${a.origen_dato}`)
    );
    assert(
      !dice("Luna", "2024-03-10"),
      "y NO se le cargó también a Luna: una venta es una aplicación, no dos"
    );
    assert(
      dice("Mía", "2024-03-15")?.confianza === "confirmada" &&
        dice("Mía", "2024-03-15")?.origen_dato === "venta",
      "CLARA TIENE UNA SOLA MASCOTA: la venta alcanza, sin consulta que la respalde"
    );
    assert(
      r.aplicaciones.porAsignar === 1,
      "BETO TIENE DOS MASCOTAS Y NADA QUE DESEMPATE: va a la cola, no se adivina",
      r.aplicaciones.porAsignar
    );
    const cola = await pool.query<{ detalle: string; candidatos: unknown[] }>(
      `SELECT detalle, candidatos FROM mig_pendientes
        WHERE tenant_id = $1 AND cola = 'aplicacion_por_asignar'`,
      [tenantId]
    );
    assert(
      (cola.rows[0]?.candidatos as Array<{ nombre: string }>)?.length === 2,
      "con las DOS candidatas, para que alguien elija sin tener que buscarlas",
      (cola.rows[0]?.candidatos as Array<{ nombre: string }>)?.map((c) => c.nombre)
    );

    assert(
      !aplicaciones.rows.some((a) => a.fecha === "2024-03-18"),
      "LA CONSULTA QUE DICE «PENDIENTE: VACUNA RABIA» NO GENERÓ NINGUNA APLICACIÓN"
    );

    // --- Solo expediente, sin venta ----------------------------------
    const soloExpediente = dice("Mía", "2024-02-01");
    assert(
      soloExpediente?.confianza === "probable" && soloExpediente?.origen_dato === "expediente",
      "la desparasitación que solo menciona el expediente queda PROBABLE, para confirmar en la próxima visita",
      soloExpediente
    );

    // =================================================================
    console.log("\n=== 6. Un vencimiento pasado no avisa ===");
    // =================================================================
    const vieja = await pool.query<{ proxima: string }>(
      `SELECT fecha_proxima_recomendada::text AS proxima FROM cuidados_preventivos
        WHERE tenant_id = $1 AND fecha_aplicacion = '2020-01-05'`,
      [tenantId]
    );
    assert(
      vieja.rows[0]?.proxima === "2021-01-05",
      "la vacuna de 2020 tiene su vencimiento en 2021",
      vieja.rows[0]?.proxima
    );
    const hoy = await hoyEnLaClinica(pool, tenantId);
    const avisables = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cuidados_preventivos
        WHERE tenant_id = $1 AND fecha_proxima_recomendada >= $2::date`,
      [tenantId, hoy]
    );
    assert(
      avisables.rows[0].n === "0",
      "y NINGUNA de las importadas vence a futuro, así que el job no tiene a quién escribirle",
      avisables.rows[0].n
    );

    // =================================================================
    console.log("\n=== 7. La reejecución no duplica ===");
    // =================================================================
    const atencionesTras = await contar("atenciones");
    const cuentasTras = await contar("vta_cuentas");
    const cuidadosTras = await contar("cuidados_preventivos");
    const segunda = (
      await conAlcanceTenant(tenantId, (db) =>
        correrEtapa2(db, { carpeta, tenantId, modo: "aplicado" })
      )
    ).resumen;
    assert(
      (await contar("atenciones")) === atencionesTras &&
        (await contar("vta_cuentas")) === cuentasTras &&
        (await contar("cuidados_preventivos")) === cuidadosTras,
      "CORRERLO DOS VECES NO DUPLICA NADA",
      {
        atenciones: await contar("atenciones"),
        cuentas: await contar("vta_cuentas"),
        cuidados: await contar("cuidados_preventivos"),
      }
    );
    assert(
      segunda.consultas.yaEstaban === 6 && segunda.ventas.yaEstaban === 7,
      "y lo dice: 6 consultas y 7 ventas que ya estaban",
      { consultas: segunda.consultas.yaEstaban, ventas: segunda.ventas.yaEstaban }
    );

    // =================================================================
    console.log("\n=== 8. Los ítems quedan para que la clínica los valide ===");
    // =================================================================
    const items = await pool.query<{ item_origen: string; tipo: string; validado_en: Date | null }>(
      `SELECT item_origen, tipo, validado_en FROM mig_items_aplicacion
        WHERE tenant_id = $1 ORDER BY item_origen`,
      [tenantId]
    );
    assert(
      items.rows.length === 5,
      "los cinco ítems distintos quedaron en la tabla de clasificación",
      items.rows.map((i) => `${i.item_origen}=${i.tipo}`)
    );
    assert(
      r.senales.some((s) => s.includes("Ningún ítem fue validado")),
      "y el informe avisa que nadie los validó todavía"
    );

    // La clínica corrige una: la segunda corrida NO la pisa.
    await pool.query(
      `UPDATE mig_items_aplicacion
          SET tipo = 'otro', validado_en = now()
        WHERE tenant_id = $1 AND item_origen = 'BRAVECTO 20-40 KG'`,
      [tenantId]
    );
    await conAlcanceTenant(tenantId, (db) =>
      correrEtapa2(db, { carpeta, tenantId, modo: "aplicado" })
    );
    const tras = await pool.query<{ tipo: string }>(
      `SELECT tipo FROM mig_items_aplicacion WHERE tenant_id = $1 AND item_origen = 'BRAVECTO 20-40 KG'`,
      [tenantId]
    );
    assert(
      tras.rows[0]?.tipo === "otro",
      "LA CLASIFICACIÓN DE LA CLÍNICA MANDA: la segunda corrida no deshace su revisión",
      tras.rows[0]?.tipo
    );

    // =================================================================
    console.log("\n=== 9. Estudios, recetas y patologías ===");
    // =================================================================
    const estudios = await pool.query<{
      tipo: string;
      lab: string | null;
      obs: string;
      confianza: string;
      atencion: string | null;
    }>(
      `SELECT tipo_estudio AS tipo, laboratorio AS lab, observaciones AS obs,
              confianza, atencion_id::text AS atencion
         FROM exp_estudios_lab WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    assert(estudios.rows.length === 1, "el estudio de la venta se importó", estudios.rows.length);
    assert(
      estudios.rows[0]?.tipo === "Hemograma Completo",
      "con el laboratorio FUERA del tipo: «Albeitar Hemograma Completo» es un hemograma",
      estudios.rows[0]?.tipo
    );
    assert(estudios.rows[0]?.lab === "Albeitar", "y el laboratorio en su campo", estudios.rows[0]?.lab);
    assert(
      estudios.rows[0]?.obs.includes("sin valores") &&
        estudios.rows[0]?.obs.includes("anemia leve"),
      "LA OBSERVACIÓN DICE QUE NO HAY VALORES y trae la conclusión del médico",
      estudios.rows[0]?.obs
    );
    assert(
      estudios.rows[0]?.confianza === "confirmada",
      "y queda confirmado porque venta y expediente coinciden en el día"
    );
    assert(estudios.rows[0]?.atencion !== null, "colgado de la atención de ese día");

    const resultados = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM exp_lab_resultados r
         JOIN exp_estudios_lab e ON e.id = r.estudio_id
        WHERE e.tenant_id = $1 AND e.origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    assert(
      resultados.rows[0].n === "0",
      "NO SE INVENTÓ NI UN VALOR: cero filas de resultados. Un número inventado en un " +
        "expediente se lee como medido, y la gráfica del analito lo trataría como un punto real",
      resultados.rows[0].n
    );

    // --- Las recetas -------------------------------------------------
    const recetas = await pool.query<{ estado: string; n_items: string; nombre: string }>(
      `SELECT r.estado, count(i.id)::text AS n_items, min(i.nombre_impreso) AS nombre
         FROM recetas r LEFT JOIN receta_items i ON i.receta_id = r.id
        WHERE r.tenant_id = $1 AND r.origen_sistema = 'digital_vet'
        GROUP BY r.id, r.estado`,
      [tenantId]
    );
    assert(recetas.rows.length === 1, "la receta estructurada se extrajo", recetas.rows.length);
    assert(
      recetas.rows[0]?.estado === "historica",
      "EN ESTADO `historica`: nunca activa, nunca genera un recordatorio de dosis",
      recetas.rows[0]?.estado
    );
    assert(
      recetas.rows[0]?.nombre?.includes("Amoxipets"),
      "con el medicamento y su concentración",
      recetas.rows[0]?.nombre
    );
    assert(
      r.recetas.textoGuardado === 6 && r.recetas.estructuradas === 1,
      "seis planes de tratamiento guardados tal cual, y UNO solo estructurado: " +
        "una receta a medias estructurada es peor que ninguna",
      { texto: r.recetas.textoGuardado, estructuradas: r.recetas.estructuradas }
    );
    const planEnLaAtencion = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM atenciones
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'
          AND plan_tratamiento ILIKE '%Amoxipets%'`,
      [tenantId]
    );
    assert(
      planEnLaAtencion.rows[0].n === "1",
      "y el plan COMPLETO sigue en la atención, tal como lo escribió el médico"
    );

    // --- Las patologías ----------------------------------------------
    const problemas = await pool.query<{ descripcion: string }>(
      `SELECT descripcion FROM exp_problemas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      problemas.rows.some((x) => x.descripcion.includes("Displasia")),
      "la patología permanente llegó a la lista de problemas del expediente",
      problemas.rows.map((x) => x.descripcion)
    );
    assert(
      problemas.rows.every((x) => x.descripcion.includes("por confirmar")),
      "MARCADA PARA CONFIRMAR: una condición de 2024 puede haberse resuelto, y una alerta que " +
        "nadie confirmó mostrada igual que una verificada enseña a no leer las alertas"
    );

    // =================================================================
    console.log("\n=== 10. El informe ===");
    // =================================================================
    const informe = informeEtapa2(r, "aplicado");
    assert(
      !informe.includes("Ana Solano") && !informe.includes("Toby") && !informe.includes("Mía"),
      "EL INFORME NO TIENE DATOS PERSONALES: ni clientes ni mascotas"
    );
    assert(
      informe.includes("Dr. Fantasma"),
      "pero SÍ el médico sin usuario: es personal de la clínica y es lo que hay que resolver"
    );
    assert(
      informe.includes("no movieron inventario") && informe.includes("nunca quedan activas"),
      "y dice qué NO hizo, que es lo que alguien va a querer confirmar"
    );
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

void main();
