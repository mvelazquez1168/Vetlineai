// ---------------------------------------------------------------------
// LA LÍNEA DE UN CARGO: UNA SOLA REGLA — verificador del 15/12
// ---------------------------------------------------------------------
//
// Dos cosas:
//
//  1. que la regla funcione —un cargo de un servicio de Grooming cuente
//     como Grooming, venga de donde venga—;
//  2. que sea UNA, y que ninguna consulta de análisis haya quedado
//     leyendo la columna por su cuenta. Esto último es un chequeo de
//     código, y es el que de verdad protege: la regla puede estar bien y
//     que una pantalla siga mostrando otra cosa.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { abrirCuenta, agregarCargo } from "../ventas/cuentas";
import { porLineaDeNegocio } from "../metricas/diccionario";
import {
  ETIQUETA_SIN_LINEA,
  JOIN_LINEA_DEL_CARGO,
  LINEA_DEL_CARGO,
  SIN_LINEA,
  lineaDelCargo,
  nombreDeLinea,
} from "../finanzas/lineaDelCargo";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-linea-cargo";
let ok = 0;
let fallos = 0;

function assert(cond: boolean, msg: string, detalle?: unknown) {
  if (cond) {
    ok += 1;
    console.log(`[OK] ${msg}`, detalle === undefined ? "" : detalle);
  } else {
    fallos += 1;
    console.error(`[FALLA] ${msg}`, detalle === undefined ? "" : detalle);
  }
}

function igual(obtenido: unknown, esperado: unknown, msg: string) {
  assert(JSON.stringify(obtenido) === JSON.stringify(esperado), msg, `= ${JSON.stringify(obtenido)}`);
}

// =====================================================================
// 1. LA REGLA ES UNA SOLA: nadie lee la columna por su cuenta
// =====================================================================
//
// Las consultas de análisis tienen que pasar por `LINEA_DEL_CARGO`. Las
// que leen `c.linea_negocio` directo están exceptuadas por nombre, con su
// motivo, y la lista es corta a propósito: si crece, alguien volvió a
// hacer lo que esto viene a impedir.
const PUEDEN_LEER_LA_COLUMNA: Record<string, string> = {
  "ventas/cuentas.ts":
    "la lee para el COMPROBANTE: la actividad económica declarada a Hacienda es la del " +
    "momento de la venta y no se reinterpreta.",
  "finanzas/lineaDelCargo.ts": "es donde vive la regla.",
  "clinica/comisiones.ts":
    "la comisión se liquidó con la línea de ese momento; recalcularla cambiaría lo ya pagado.",
  "finanzas/costos.ts": "la expone como columna del detalle, no agrupa por ella.",
};

function archivosTs(dir: string, acum: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const ruta = join(dir, n);
    if (statSync(ruta).isDirectory()) {
      if (n === "node_modules" || n === "migrations") continue;
      archivosTs(ruta, acum);
    } else if (n.endsWith(".ts")) acum.push(ruta);
  }
  return acum;
}

function revisarQueNadieLaLeaSolo() {
  console.log("\n=== 1. La regla es UNA: nadie lee c.linea_negocio por su cuenta ===");
  const raiz = join(__dirname, "..");
  const culpables: Array<{ archivo: string; linea: number; texto: string }> = [];

  for (const ruta of archivosTs(raiz)) {
    const relativo = ruta.slice(raiz.length + 1).replace(/\\/g, "/");
    if (relativo.startsWith("scripts/")) continue;
    if (PUEDEN_LEER_LA_COLUMNA[relativo]) continue;
    // Se parte con \r?\n: en Windows el archivo viene con CRLF y el punto
    // no coincide con el retorno de carro (lección del 15/12, ver
    // `verificar_dialogos_del_sistema.ts`).
    readFileSync(ruta, "utf8")
      .split(/\r?\n/)
      .forEach((l, i) => {
        const sinComentario = l.replace(/\/\/.*$/, "");
        if (/\bc\.linea_negocio\b/.test(sinComentario)) {
          culpables.push({ archivo: relativo, linea: i + 1, texto: l.trim().slice(0, 80) });
        }
      });
  }

  assert(
    culpables.length === 0,
    "ninguna consulta de análisis lee la columna en vez de aplicar la regla",
    culpables.length > 0 ? culpables : ""
  );

  // QUIEN USA LA EXPRESION TIENE QUE TRAER SUS JOINS, Y SE MIRA POR
  // CONSULTA, NO POR ARCHIVO.
  //
  // Me paso dos veces construyendo esto. La primera: puse la expresion en
  // cinco consultas y me olvide los joins en cuatro. No lo atrapa tsc
  // --es una cadena-- sino un error de SQL en tiempo de ejecucion:
  // «missing FROM-clause entry for table serv_ln».
  //
  // La segunda: escribi este chequeo POR ARCHIVO y dejo pasar
  // `rentabilidad.ts`, que usa los joins en una consulta y no en otra. Por
  // eso ahora se parte el archivo en sus plantillas --cada cadena entre
  // comillas invertidas es una consulta-- y se mira cada una por separado.
  const sinJoins: string[] = [];
  for (const ruta of archivosTs(raiz)) {
    const relativo = ruta.slice(raiz.length + 1).split("\\").join("/");
    if (relativo.startsWith("scripts/") || relativo === "finanzas/lineaDelCargo.ts") continue;
    const texto = readFileSync(ruta, "utf8");
    // Las posiciones impares son el INTERIOR de una plantilla.
    texto.split("`").forEach((trozo, i) => {
      if (i % 2 === 0) return;
      if (trozo.includes("${LINEA_DEL_CARGO}") && !trozo.includes("${JOIN_LINEA_DEL_CARGO}")) {
        const primera = trozo.trim().split(/\r?\n/)[0].slice(0, 60);
        sinJoins.push(`${relativo}: ${primera}`);
      }
    });
  }
  assert(
    sinJoins.length === 0,
    "cada consulta que usa la expresión con los alias por omisión trae sus joins",
    sinJoins.length > 0 ? sinJoins : ""
  );

  // Y LAS EXCEPCIONES SIGUEN SIENDO CIERTAS: si una deja de leer la
  // columna, sobra en la lista y hay que sacarla, porque una exclusión de
  // más tapa lo que venga después.
  for (const [archivo, motivo] of Object.entries(PUEDEN_LEER_LA_COLUMNA)) {
    if (archivo === "finanzas/lineaDelCargo.ts") continue;
    const texto = readFileSync(join(raiz, archivo), "utf8");
    assert(
      /\bc\.linea_negocio\b/.test(texto),
      `la excepción «${archivo}» todavía la lee, así que su motivo sigue vigente`,
      motivo.slice(0, 60)
    );
  }
}

// =====================================================================
// 2. LA EXPRESIÓN DICE LO QUE DICE
// =====================================================================
function revisarLaExpresion() {
  console.log("\n=== 2. La expresión deriva del servicio y del producto ===");
  assert(/serv_ln\.linea_negocio/.test(LINEA_DEL_CARGO), "mira la línea del SERVICIO");
  assert(/prod_ln\.linea_negocio/.test(LINEA_DEL_CARGO), "y la del PRODUCTO");
  assert(
    LINEA_DEL_CARGO.indexOf("serv_ln") < LINEA_DEL_CARGO.indexOf("prod_ln"),
    "el servicio primero: es lo que describe la prestación"
  );
  assert(
    new RegExp(`'${SIN_LINEA}'`).test(LINEA_DEL_CARGO),
    "y cae en «sin línea» cuando no hay ninguno de los dos, en vez de NULL"
  );
  assert(
    !/c\.linea_negocio/.test(LINEA_DEL_CARGO),
    "NO usa la columna guardada: si la usara, lo importado seguiría sin clasificar"
  );
  igual(
    lineaDelCargo("s", "pr"),
    "COALESCE(s.linea_negocio, pr.linea_negocio, 'sin_linea')",
    "y con otros alias es la MISMA expresión, no otra regla"
  );
  igual(nombreDeLinea(SIN_LINEA, new Map()), ETIQUETA_SIN_LINEA, "«Sin clasificar» es la etiqueta");
  igual(nombreDeLinea(null, new Map()), ETIQUETA_SIN_LINEA, "y un nulo también");
  igual(
    nombreDeLinea("grooming", new Map([["grooming", "Grooming"]])),
    "Grooming",
    "una línea del catálogo se muestra con su nombre"
  );
  // La etiqueta del frontend tiene que decir lo mismo: había NUEVE copias
  // y no coincidían.
  const paleta = readFileSync("/app/frontend-src/lib/paletaDatos.ts", "utf8");
  assert(
    new RegExp(`ETIQUETA_SIN_LINEA = "${ETIQUETA_SIN_LINEA}"`).test(paleta),
    "y el frontend usa EXACTAMENTE la misma etiqueta"
  );
  const viejas = [...paleta.matchAll(/"Sin línea asignada"/g)].length;
  assert(viejas === 0, "no quedó ninguna de las etiquetas viejas en la paleta", viejas);
}

// =====================================================================
// 3. CONTRA LA BASE: un cargo importado cuenta en su línea
// =====================================================================
async function revisarContraLaBase() {
  console.log("\n=== 3. Un cargo importado cuenta en la línea de su servicio ===");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, slug, estado_suscripcion)
       VALUES ($1, $1, 'activa') RETURNING id`,
      [`${PREFIJO}-clinica`]
    )
  ).rows[0].id;

  // Dos servicios con línea distinta y uno SIN línea.
  let n = 0;
  const servicio = async (nombre: string, linea: string | null) => {
    n += 1;
    return (
      await pool.query<{ id: string }>(
        // CON CABYS: `agregarCargo` lo exige porque Hacienda lo pide en
        // cada linea del comprobante. No es parte de lo que se verifica
        // aca, pero sin el no se puede crear un cargo.
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys)
         VALUES ($1,$2,$3,10000,$4,true,'8512100000000') RETURNING id`,
        [tenantId, `PRB-${n}`, nombre, linea]
      )
    ).rows[0].id;
  };

  const corte = await servicio("Corte sanitario", "grooming");
  const consulta = await servicio("Consulta general", "consulta");

  // UN SERVICIO NO PUEDE EXISTIR SIN LINEA: las dos columnas del catalogo
  // son NOT NULL (migracion 095, lineas 155 y 460). Eso es lo que hace que
  // la regla clasifique casi todo: el unico cargo que puede quedar sin
  // clasificar es el de TEXTO LIBRE, sin servicio ni producto detras.
  // Si manana alguien aflojara esos NOT NULL, esto lo avisa.
  for (const tabla of ["inv_servicios", "inv_productos"]) {
    const r = await pool.query<{ nulos: boolean }>(
      `SELECT is_nullable = 'YES' AS nulos FROM information_schema.columns
        WHERE table_name = $1 AND column_name = 'linea_negocio'`,
      [tabla]
    );
    assert(r.rows[0]?.nulos === false, `${tabla}.linea_negocio sigue siendo obligatoria`);
  }

  // UNA CUENTA IMPORTADA, como las de Digital Vet: sin sesión de caja y
  // con `linea_negocio` en NULO en sus cargos, que es el caso real.
  const cuenta = await conAlcanceTenant(tenantId, (db) => abrirCuenta(db, tenantId, {}));
  for (const [servicioId, cantidad] of [
    [corte, 3],
    [consulta, 2],
  ] as Array<[string, number]>) {
    await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, { cuentaId: cuenta.id, origen: "manual", servicioId, cantidad })
    );
  }
  // EL CARGO DE TEXTO LIBRE: sin servicio ni producto. Es el unico caso
  // que la regla no puede clasificar, y el que tiene que VERSE.
  await conAlcanceTenant(tenantId, (db) =>
    agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "manual",
      descripcion: "Trabajo especial convenido con el cliente",
      cantidad: 1,
      precioUnitario: 10000,
      codigoCabys: "8512100000000",
    })
  );
  // Se borra la columna A MANO para reproducir lo importado: el
  // importador no la escribe, y la regla tiene que funcionar igual.
  const borrados = await pool.query(
    `UPDATE vta_cargos SET linea_negocio = NULL WHERE tenant_id = $1`,
    [tenantId]
  );
  assert(
    (borrados.rowCount ?? 0) === 3,
    "los tres cargos quedan SIN la columna, como los importados",
    borrados.rowCount
  );

  const hoy = new Date().toISOString().slice(0, 10);
  const porLinea = await conAlcanceTenant(tenantId, (db) =>
    porLineaDeNegocio(db, tenantId, { desde: "2020-01-01", hasta: hoy })
  );
  const mapa = new Map(porLinea.map((f) => [f.linea, f.ingresos]));

  assert(mapa.get("grooming") === 30000, "el corte cuenta en Grooming", mapa.get("grooming"));
  assert(mapa.get("consulta") === 20000, "la consulta en Consulta", mapa.get("consulta"));

  // LO QUE MIGUEL PIDIÓ EXPLÍCITO: visible, con su monto, no oculto.
  assert(
    mapa.has(SIN_LINEA),
    "el cargo sin servicio clasificado APARECE, no se esconde",
    [...mapa.keys()]
  );
  assert(mapa.get(SIN_LINEA) === 10000, "y con su monto", mapa.get(SIN_LINEA));

  // Y LAS LÍNEAS SUMAN EL TOTAL. Es la consecuencia de no esconder nada:
  // si «Sin clasificar» se ocultara, las líneas sumarían menos que el
  // ingreso y nadie sabría por qué.
  const suma = [...mapa.values()].reduce((a, v) => a + v, 0);
  igual(suma, 60000, "las líneas suman el ingreso total del período");

  // RECLASIFICAR EL SERVICIO RECLASIFICA SU HISTORIA. Es la consecuencia
  // de derivar en vez de copiar, y está declarada en el módulo: se
  // afirma para que nadie la descubra en producción.
  await pool.query(`UPDATE inv_servicios SET linea_negocio = 'pet_shop' WHERE id = $1`, [corte]);
  const despues = new Map(
    (
      await conAlcanceTenant(tenantId, (db) =>
        porLineaDeNegocio(db, tenantId, { desde: "2020-01-01", hasta: hoy })
      )
    ).map((f) => [f.linea, f.ingresos])
  );
  assert(
    despues.get("pet_shop") === 30000 && !despues.has("grooming"),
    "mover el servicio de línea mueve su historia (consecuencia declarada de derivar)",
    [...despues.keys()]
  );

  await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_linea_del_cargo");
  assert(JOIN_LINEA_DEL_CARGO.includes("inv_servicios"), "los joins traen el servicio");
  revisarQueNadieLaLeaSolo();
  revisarLaExpresion();
  await revisarContraLaBase();
  console.log(`\n${ok}/${ok + fallos} aserciones.`);
  await pool.end();
  if (fallos > 0) process.exit(1);
}

main().catch((e) => {
  console.error("ERROR:", e);
  process.exit(1);
});
