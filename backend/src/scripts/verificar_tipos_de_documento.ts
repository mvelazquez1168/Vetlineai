// UNA CLÍNICA SIN TIPOS DE DOCUMENTO NO PUEDE SUBIR NADA.
// Urgente del 15/12: en Medicavet, «Agregar un documento» salía sin un
// solo tipo y el botón «Subir» deshabilitado, sin una palabra.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_tipos_de_documento.ts
//
// SIN --transpile-only.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  TIPOS_DE_DOCUMENTO_POR_OMISION,
  asegurarTiposDeDocumento,
  tiposDeDocumento,
} from "../expediente/documentos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { readFileSync } from "fs";

const PREFIJO = "probe-tipos-doc";

/** Las fuentes del frente, montadas en el contenedor del backend. */
function leerDelFrente(ruta: string): string {
  return readFileSync(`/app/frontend-src/${ruta}`, "utf8");
}

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_tipos_de_documento");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  // UNA CLÍNICA RECIÉN CREADA, que es el caso de Medicavet: nació después
  // de la migración 167 y por eso no recibió el catálogo.
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica-nueva`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. UNA CLÍNICA NUEVA NACE SIN TIPOS");
    // ===============================================================
    const antes = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM exp_tipos_documento WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      antes.rows[0].n === "0",
      "la clínica recién creada no tiene ningún tipo: es el defecto, reproducido",
      antes.rows[0].n
    );

    // ===============================================================
    console.log("\n2. LEER EL CATÁLOGO SE LO DA");
    // ===============================================================
    const leidos = await conAlcanceTenant(tenantId, (db) => tiposDeDocumento(db, tenantId));
    assert(
      leidos.length === TIPOS_DE_DOCUMENTO_POR_OMISION.length,
      `al leerlo recibe los ${TIPOS_DE_DOCUMENTO_POR_OMISION.length} tipos`,
      leidos.length
    );
    assert(
      leidos.some((t) => t.codigo === "radiografia" && !t.administrativo) &&
        leidos.some((t) => t.codigo === "historial_previo" && t.administrativo),
      "con su marca de administrativo, que es la que decide quién puede subir"
    );
    // LO QUE LA PANTALLA NECESITA PARA RECEPCIÓN: al menos uno
    // administrativo, o la recepción no puede subir nada.
    assert(
      leidos.filter((t) => t.administrativo).length >= 3,
      "y al menos tres administrativos, que son los de recepción",
      leidos.filter((t) => t.administrativo).map((t) => t.codigo)
    );

    // ===============================================================
    console.log("\n3. ES IDEMPOTENTE: LEER DOS VECES NO DUPLICA");
    // ===============================================================
    const segunda = await conAlcanceTenant(tenantId, (db) =>
      asegurarTiposDeDocumento(db, tenantId)
    );
    assert(segunda === 0, "la segunda lectura no inserta nada", segunda);
    const cuantos = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM exp_tipos_documento WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      cuantos.rows[0].n === String(TIPOS_DE_DOCUMENTO_POR_OMISION.length),
      "y siguen siendo siete, no catorce",
      cuantos.rows[0].n
    );

    // ===============================================================
    console.log("\n4. NO LE DESHACE LA DECISIÓN A LA CLÍNICA");
    // ===============================================================
    //
    // Una clínica que desactivó seis de los siete a propósito NO los
    // recibe de vuelta cada vez que alguien abre la pantalla. Por eso la
    // condición mira si tiene ALGUNA fila, no si tiene alguna activa.
    await pool.query(
      `UPDATE exp_tipos_documento SET activo = false
        WHERE tenant_id = $1 AND codigo <> 'radiografia'`,
      [tenantId]
    );
    const trasDesactivar = await conAlcanceTenant(tenantId, (db) =>
      tiposDeDocumento(db, tenantId)
    );
    assert(
      trasDesactivar.length === 1 && trasDesactivar[0].codigo === "radiografia",
      "con seis desactivados, devuelve UNO: no los revive",
      trasDesactivar.map((t) => t.codigo)
    );

    // ===============================================================
    console.log("\n5. EL MODAL NUNCA SE QUEDA MUDO");
    // ===============================================================
    const pantalla = leerDelFrente("components/expediente/DocumentosDelPaciente.tsx");
    // UN 500 NO ES UNA LISTA VACÍA: `fetch` no lanza con un 500, así que
    // sin este chequeo el error del servidor se veía igual que «no hay
    // tipos», y son dos problemas que se arreglan distinto.
    assert(
      pantalla.includes("if (!r.ok) throw new Error(String(r.status))"),
      "la carga distingue un error del servidor de una lista vacía"
    );
    assert(
      pantalla.includes('estadoTipos === "error"') &&
        pantalla.includes("No se pudieron cargar los tipos de documento."),
      "si la llamada falla, el modal lo dice"
    );
    assert(
      pantalla.includes("Esta clínica todavía no tiene tipos de documento."),
      "si el catálogo viene vacío, el modal lo dice"
    );
    assert(
      pantalla.includes("No hay ningún tipo que usted pueda subir."),
      "y distingue «la clínica no tiene» de «usted no puede subir ninguno»"
    );
    assert(
      pantalla.includes('estadoTipos === "cargando"'),
      "y mientras carga lo dice también, en vez de mostrar un selector vacío"
    );

    // ===============================================================
    console.log("\n6. LA MIGRACIÓN 305 ARREGLA LAS CLÍNICAS QUE YA EXISTEN");
    // ===============================================================
    //
    // El arreglo de código cubre a quien abre la pantalla. La migración
    // cubre a quien todavía no la abrió — que es por qué hacen falta las
    // dos. Esto comprueba que la migración ya corrió en esta base.
    const sinTipos = await pool.query<{ nombre: string }>(
      `SELECT t.nombre FROM tenants t
        WHERE NOT EXISTS (SELECT 1 FROM exp_tipos_documento td WHERE td.tenant_id = t.id)
          AND t.nombre NOT LIKE $1`,
      [`${PREFIJO}%`]
    );
    assert(
      sinTipos.rowCount === 0,
      "ninguna clínica de esta base quedó sin tipos de documento",
      sinTipos.rows.map((f) => f.nombre)
    );
  } catch (e) {
    // Un error es un fallo, no una salida limpia. Ver el mismo comentario
    // en `verificar_cierre_de_atencion.ts`.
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
