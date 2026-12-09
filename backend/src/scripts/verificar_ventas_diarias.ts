// Verificador: IMPORTACIÓN DIARIA DE VENTAS — prompt 22.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_ventas_diarias.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// CON EL FORMATO REAL, QUE NO ES EL DEL CONSOLIDADO
// ---------------------------------------------------------------------
//
// El reporte diario de Digital Vet («Ventas detallado con precio
// costo», GEN-399) escribe `nofactura`, `item` y `montounitario`; el
// archivo consolidado del 21b escribe «No. documento», «Ítem» y
// «Precio unitario». Las tablas de prueba de acá usan los nombres del
// diario, que es el que la clínica va a subir todos los días.
//
// LO QUE MÁS IMPORTA es el solapamiento: subir el mismo día dos veces,
// o un rango que pisa al anterior, no puede duplicar una sola venta.
// Es lo que va a pasar de verdad: alguien sube el martes, duda, y
// vuelve a subir el lunes al martes.
import { pool } from "../db";
import { hoyEnLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  aplicar,
  deshacer,
  diasSinImportar,
  esNotaDeCredito,
  historial,
  normalizarLineaDiaria,
  previsualizar,
} from "../migracion/ventasDiarias";
import { leerTablaHtml } from "../migracion/lectores";
import {
  TABLAS_BORRADO_MANUAL_EN_PURGA,
  TABLAS_BORRADO_MANUAL_SIN_TENANT_ID,
} from "../tablasTenant";
import fs from "fs";
import os from "os";
import path from "path";

const PREFIJO = "probe-diarias";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** El reporte diario, con LOS NOMBRES DE COLUMNA REALES. */
function reporte(filas: Array<[string, string, string, string, string, string, string]>): string {
  const enc =
    "<tr><th>Tipo Documento</th><th>nofactura</th><th>Fecha</th><th>Cliente</th>" +
    "<th>item</th><th>Cantidad</th><th>montounitario</th><th>iv</th><th>montototal</th></tr>";
  const cuerpo = filas
    .map(
      ([tipo, doc, fecha, cliente, item, cant, precio]) =>
        `<tr><td>${tipo}</td><td>${doc}</td><td>${fecha}</td><td>${cliente}</td>` +
        `<td>${item}</td><td>${cant}</td><td>${precio}</td><td>0</td>` +
        `<td>${Number(cant) * Number(precio)}</td></tr>`
    )
    .join("\n");
  return `<html><body><table>\n${enc}\n${cuerpo}\n</table></body></html>`;
}

function escribir(carpeta: string, nombre: string, html: string): string {
  const ruta = path.join(carpeta, nombre);
  fs.writeFileSync(ruta, html, "utf8");
  return ruta;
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
  exigirEntornoDeDesarrollo("verificar_ventas_diarias");
  await limpiar();

  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "diarias-"));
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  const personaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, estado)
       VALUES ($1,'Recepcion',$2,'probe',false,true,'activo') RETURNING id`,
      [tenantId, `${PREFIJO}-recepcion@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n=== 1. Las reglas ===");
    // =================================================================
    assert(esNotaDeCredito("Nota de credito") , "«Nota de credito» es una nota de crédito");
    assert(esNotaDeCredito("NOTA DE CRÉDITO"), "con tilde y en mayúsculas, también");
    assert(!esNotaDeCredito("Factura"), "y una factura no");
    assert(
      !esNotaDeCredito("Tiquete electronico"),
      "SE MIRA EL TIPO Y NO EL SIGNO: Digital Vet emite la nota con montos positivos"
    );

    const unaFila = leerTablaHtml(
      escribir(carpeta, "uno.xls", reporte([["Factura", "F-1", "02/12/2026", "Ana", "CONSULTA", "1", "15000"]])),
      "prueba"
    );
    const l = normalizarLineaDiaria(unaFila[0]);
    assert(
      l?.documento === "F-1" && l?.fecha === "2026-12-02" && l?.precio === 15000,
      "las columnas del reporte DIARIO (`nofactura`, `item`, `montounitario`) se leen",
      l
    );

    // =================================================================
    console.log("\n=== 2. El cliente, ligado o no ===");
    // =================================================================
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Ana Solano','88880001')`,
        [tenantId]
      );
      await db.query(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Beto Mora','88880002'),
                                                                        ($1,'Beto Mora','88880003')`,
        [tenantId]
      );
    });

    const dia = escribir(
      carpeta,
      "dia.xls",
      reporte([
        ["Factura", "F-100", "02/12/2026", "Ana Solano", "CONSULTA GENERAL", "1", "15000"],
        ["Factura", "F-100", "02/12/2026", "Ana Solano", "VACUNA MULTIPLE", "1", "18000"],
        ["Factura", "F-101", "02/12/2026", "Beto Mora", "CONSULTA GENERAL", "1", "15000"],
        ["Tiquete", "T-200", "02/12/2026", "", "ALIMENTO 2KG", "1", "9000"],
      ])
    );

    const previa = await conAlcanceTenant(tenantId, (db) =>
      previsualizar(db, tenantId, "dia.xls", leerTablaHtml(dia, "dia"))
    );
    assert(previa.desde === "2026-12-02" && previa.hasta === "2026-12-02",
      "EL RANGO SALE DEL ARCHIVO, no se le pregunta a nadie: Digital Vet exporta lo último que generó",
      `${previa.desde}..${previa.hasta}`);
    assert(previa.documentosNuevos === 3, "tres documentos nuevos", previa.documentosNuevos);
    assert(previa.clientesLigados === 1, "uno ligado: Ana, que es única", previa.clientesLigados);
    assert(
      previa.clientesSinLigar === 2,
      "y dos sin ligar: Beto está dos veces y el tiquete no trae cliente",
      previa.clientesSinLigar
    );
    assert(
      previa.totalArchivo === 57000,
      "el total del archivo es la suma de las líneas",
      previa.totalArchivo
    );

    const antes = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(antes.rows[0].n === "0", "LA VISTA PREVIA NO ESCRIBIÓ NADA");

    // =================================================================
    console.log("\n=== 3. Aplicar ===");
    // =================================================================
    const r1 = await conAlcanceTenant(tenantId, (db) =>
      aplicar(db, tenantId, personaId, "dia.xls", leerTablaHtml(dia, "dia"))
    );
    assert(r1.documentosCreados === 3, "tres cuentas creadas", r1.documentosCreados);

    const cuentas = await pool.query<{ estado: string; sesion: string | null; prop: string | null }>(
      `SELECT estado, sesion_id::text AS sesion, propietario_id::text AS prop
         FROM vta_cuentas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      cuentas.rows.every((c) => c.estado === "cobrada" && c.sesion === null),
      "TODAS cobradas y sin sesión de caja: no entran al arqueo de hoy"
    );
    assert(
      cuentas.rows.filter((c) => c.prop !== null).length === 1,
      "una con cliente y dos sin: la venta se importa igual aunque no se pueda ligar",
      cuentas.rows.filter((c) => c.prop !== null).length
    );
    const movimientos = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM inv_movimientos WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(movimientos.rows[0].n === "0", "sin movimiento de inventario");
    const comprobantes = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_comprobantes WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(comprobantes.rows[0].n === "0", "sin comprobante electrónico");

    // =================================================================
    console.log("\n=== 4. EL SOLAPAMIENTO, que es lo que va a pasar ===");
    // =================================================================
    //
    // Alguien sube el martes, duda, y vuelve a subir del lunes al
    // martes. No puede duplicarse una sola venta.
    const rango = escribir(
      carpeta,
      "rango.xls",
      reporte([
        ["Factura", "F-099", "01/12/2026", "Ana Solano", "CONSULTA GENERAL", "1", "15000"],
        ["Factura", "F-100", "02/12/2026", "Ana Solano", "CONSULTA GENERAL", "1", "15000"],
        ["Factura", "F-100", "02/12/2026", "Ana Solano", "VACUNA MULTIPLE", "1", "18000"],
        ["Factura", "F-101", "02/12/2026", "Beto Mora", "CONSULTA GENERAL", "1", "15000"],
        ["Tiquete", "T-200", "02/12/2026", "", "ALIMENTO 2KG", "1", "9000"],
      ])
    );
    const previa2 = await conAlcanceTenant(tenantId, (db) =>
      previsualizar(db, tenantId, "rango.xls", leerTablaHtml(rango, "rango"))
    );
    assert(
      previa2.documentosNuevos === 1 && previa2.documentosRepetidos === 3,
      "la vista previa lo dice ANTES: uno nuevo, tres que ya estaban",
      { nuevos: previa2.documentosNuevos, repetidos: previa2.documentosRepetidos }
    );

    const r2 = await conAlcanceTenant(tenantId, (db) =>
      aplicar(db, tenantId, personaId, "rango.xls", leerTablaHtml(rango, "rango"))
    );
    assert(r2.documentosCreados === 1, "y aplicar crea UNA sola", r2.documentosCreados);
    const totalCuentas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(totalCuentas.rows[0].n === "4", "cuatro cuentas en total, ni una de más", totalCuentas.rows[0].n);

    // =================================================================
    console.log("\n=== 5. La nota de crédito anula ===");
    // =================================================================
    const nota = escribir(
      carpeta,
      "nota.xls",
      reporte([["Nota de credito", "F-101", "03/12/2026", "Beto Mora", "CONSULTA GENERAL", "1", "15000"]])
    );
    const r3 = await conAlcanceTenant(tenantId, (db) =>
      aplicar(db, tenantId, personaId, "nota.xls", leerTablaHtml(nota, "nota"))
    );
    assert(r3.documentosAnulados === 1, "la nota de crédito anula el documento", r3.documentosAnulados);
    const anulada = await pool.query<{ estado: string }>(
      // La cuenta se identifica por tipo + año + número, no por el
      // número solo: dos documentos con el mismo número en años o tipos
      // distintos son documentos distintos (punto 29 C).
      `SELECT estado FROM vta_cuentas WHERE tenant_id = $1 AND origen_id LIKE '%|2026|F-101'`,
      [tenantId]
    );
    assert(anulada.rows[0]?.estado === "anulada", "y la cuenta queda anulada, no borrada");

    // =================================================================
    console.log("\n=== 6. Deshacer ===");
    // =================================================================
    const lista = await conAlcanceTenant(tenantId, (db) => historial(db, tenantId));
    assert(lista.length === 3, "el historial tiene las tres subidas", lista.length);
    const laDelRango = lista.find((i) => i.archivo === "rango.xls");
    const r4 = await conAlcanceTenant(tenantId, (db) =>
      deshacer(db, tenantId, laDelRango!.id, personaId, "me equivoque de archivo")
    );
    assert(r4.borradas === 1, "deshacer borra SOLO lo que esa subida creó", r4.borradas);
    const quedan = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      quedan.rows[0].n === "3",
      "las tres de la primera subida siguen: no se barrió «el día»",
      quedan.rows[0].n
    );
    const motivo = await pool.query<{ estado: string; motivo: string }>(
      `SELECT estado, deshecha_motivo AS motivo FROM mig_importaciones_diarias WHERE id = $1`,
      [laDelRango!.id]
    );
    assert(
      motivo.rows[0]?.estado === "deshecha" && motivo.rows[0]?.motivo.includes("equivoque"),
      "con su motivo escrito, que alguien va a leer"
    );

    // =================================================================
    console.log("\n=== 7. El día que falta ===");
    // =================================================================
    // SE ABRE UN HUECO A PROPÓSITO: una subida de hace dos semanas deja
    // sin cubrir todos los días hábiles del medio. Sin esta subida, el
    // rango empieza el 1 de diciembre y no falta nada — la prueba
    // pasaría por el motivo equivocado.
    const vieja = escribir(
      carpeta,
      "vieja.xls",
      reporte([["Factura", "F-050", "18/11/2026", "Ana Solano", "CONSULTA GENERAL", "1", "15000"]])
    );
    await conAlcanceTenant(tenantId, (db) =>
      aplicar(db, tenantId, personaId, "vieja.xls", leerTablaHtml(vieja, "vieja"))
    );

    const faltan = await conAlcanceTenant(tenantId, (db) => diasSinImportar(db, tenantId, 30));
    assert(
      faltan.length > 0,
      "entre la primera importación y ayer hay días hábiles sin importar, y se listan",
      faltan.slice(0, 5)
    );
    assert(
      faltan.includes("2026-11-19"),
      "el día hábil siguiente a la subida vieja está en la lista",
      faltan.slice(0, 5)
    );
    assert(
      !faltan.includes("2026-12-02"),
      "y el que SÍ se importó no aparece",
      faltan.includes("2026-12-02")
    );
    const hoy = await hoyEnLaClinica(pool, tenantId);
    assert(
      !faltan.includes(hoy),
      "HOY NO CUENTA: el día todavía no terminó, y un aviso siempre encendido es uno que nadie mira"
    );
    // LOS DOMINGOS SÍ CUENTAN, y es un cambio deliberado del 8 de
    // diciembre.
    //
    // Esta asercion exigia que NUNCA aparecieran. El dia que la
    // recepcionista de Medicavet tuvo que subir del 1 al 6 de diciembre,
    // el 6 era domingo y la pantalla no lo pedia: un dia con ventas que
    // el sistema decia que no hacia falta.
    //
    // Medicavet abre los siete dias. Un dia de la semana no es un dato
    // sobre si la clinica trabajo: lo que lo dice es su horario.
    //
    // PENDIENTE, y no se construye a las 5 de la mañana: la regla buena
    // es «un dia que la clinica no abre no puede faltar», leida de
    // `clinica_horario`. Mientras no este, falta todo dia sin importar,
    // que se equivoca del lado seguro --pedir un dia de mas es molesto;
    // no pedir un dia con ventas es perder la venta--.
    assert(
      faltan.some((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0),
      "los domingos TAMBIEN se piden: Medicavet abre los siete dias",
      faltan.filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0)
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
