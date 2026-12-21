// LA TOMA FÍSICA SE PUEDE RECORRER — 21 de diciembre de 2026
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_toma_fisica.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE REPRODUCE
// ---------------------------------------------------------------------
//
// Medicavet tiene **1 409 productos** (medido en producción) y la
// pantalla del conteo los listaba todos, sin buscador y sin filtros. Con
// la caja en la mano, nadie recorre 1 409 filas para encontrar una: por
// eso la toma física no se hacía.
//
// Lo que este verificador exige:
//
//   1. el buscador encuentra por nombre, por código y por código de
//      barras --los tres en la misma caja--;
//   2. los filtros: sin contar, con diferencia y contados por mí;
//   3. el avance cuenta TODAS las líneas, no las filtradas: es la
//      respuesta a «cuánto me falta»;
//   4. los grupos para contar salen con cuántos productos tiene cada uno,
//      y la categoría NO se escribe a mano;
//   5. el conteo a ciegas esconde el número del sistema **en el
//      servidor**, y lo muestra al revisar las diferencias;
//   6. la planilla respeta los filtros;
//   7. quién contó cada línea queda guardado;
//   8. CONTAR NO ES APROBAR (2026-12-21): quien contó no puede cerrar la
//      toma ni aprobar el ajuste que salió de ella, y quien cerró sí
//      puede aprobarlo --una clínica con una sola administradora tiene
//      que poder terminar su inventario--.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { abrirConteo, anotarConteo, cerrarConteo } from "../inventario/conteos";
import { aprobarAjuste } from "../inventario/ajustes";
import { gruposParaContar, lineasDelConteo } from "../inventario/conteoConsulta";
import { filasDelConteo } from "../inventario/planillaDeConteo";
import { guardarPolitica, olvidarPoliticas } from "../clinica/politicas";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-toma-fisica";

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

async function limpiar(): Promise<void> {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`ALTER TABLE inv_movimientos DISABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_movimientos WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE inv_movimientos ENABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_conteo_lineas WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_conteos WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_lotes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_toma_fisica");
  await limpiar();

  // -------------------------------------------------------------------
  console.log("=== 0. Una clínica con productos de dos líneas y una categoría ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
       VALUES ($1,'probe-toma@probe.test','CR','activa') RETURNING id`,
      [`${PREFIJO} clinica`]
    )
  ).rows[0].id;
  for (const modulo of ["inventario", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')`,
      [tenantId, modulo]
    );
  }

  const e = await conAlcanceTenant(tenantId, async (db) => {
    const persona = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1,'Quien cuenta',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    );
    const otra = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1,'La otra persona',$2,'activo',false,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-otra@probe.test`]
    );
    // QUIEN SUPERVISA Y NO CONTÓ. Hace falta una tercera: las otras dos
    // anotan líneas, y la regla del 2026-12-21 es que quien contó no
    // cierra. Sin ella no habría nadie capaz de cerrar el conteo, que es
    // justamente lo que hay que poder distinguir de un fallo.
    const supervisora = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1,'Quien supervisa',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-supervisora@probe.test`]
    );
    const bodega = await db.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
       VALUES ($1,'BOD1','Bodega',true,true) RETURNING id`,
      [tenantId]
    );
    const productos: Array<{ id: string; presentacion: string }> = [];
    // Tres de farmacia (una con categoría) y dos de pet shop, con lote y
    // existencia, para que el conteo tenga algo que congelar.
    const semillas = [
      { codigo: "P-AMOXI", nombre: "Amoxicilina 500 mg", linea: "farmacia", cat: "Antibióticos", barras: "7501111111111" },
      { codigo: "P-MELOX", nombre: "Meloxicam 1,5 mg/ml", linea: "farmacia", cat: null, barras: "7502222222222" },
      { codigo: "P-SUERO", nombre: "Suero fisiológico", linea: "farmacia", cat: null, barras: null },
      { codigo: "P-COLLAR", nombre: "Collar antipulgas", linea: "pet_shop", cat: null, barras: "7503333333333" },
      { codigo: "P-JUGUETE", nombre: "Pelota de goma", linea: "pet_shop", cat: null, barras: null },
    ];
    for (const s of semillas) {
      const p = await db.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo,
                                    categoria)
         VALUES ($1,$2,$3,$4,'unidad',true,$5) RETURNING id`,
        [tenantId, s.codigo, s.nombre, s.linea, s.cat]
      );
      const pres = await db.query<{ id: string }>(
        `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                         unidad_medida, para_compra, para_venta, activo,
                                         codigo_barras)
         VALUES ($1,$2,$3,'Unidad',1,'Unid',true,true,true,$4) RETURNING id`,
        [tenantId, p.rows[0].id, `PR-${s.codigo}`, s.barras]
      );
      await db.query(
        `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, cantidad, costo_unitario)
         VALUES ($1,$2,$3,$4,10,100)`,
        [tenantId, p.rows[0].id, bodega.rows[0].id, `L-${s.codigo}`]
      );
      productos.push({ id: p.rows[0].id, presentacion: pres.rows[0].id });
    }
    return {
      personaId: persona.rows[0].id,
      otraPersona: otra.rows[0].id,
      supervisora: supervisora.rows[0].id,
      bodegaId: bodega.rows[0].id,
      productos,
    };
  });

  // -------------------------------------------------------------------
  console.log("\n=== 1. Los grupos para contar salen con cuántos tiene cada uno ===");
  const grupos = await conAlcanceTenant(tenantId, (db) =>
    gruposParaContar(db, tenantId, e.bodegaId)
  );
  const porLinea = grupos.filter((g) => g.criterio === "linea_negocio");
  igual(
    porLinea.map((g) => [g.etiqueta, g.productos]),
    [
      ["Línea: Farmacia", 3],
      ["Línea: Pet shop", 2],
    ],
    "las líneas vienen con su etiqueta legible y su conteo --no «pet_shop» pelado--"
  );
  const porCategoria = grupos.filter((g) => g.criterio === "categoria");
  igual(
    porCategoria.map((g) => [g.etiqueta, g.productos]),
    [["Categoría: Antibióticos", 1]],
    "y la categoría se OFRECE, en vez de tener que escribirla tal como está en el producto"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Un conteo total, y el avance sobre TODAS las líneas ===");
  const conteo = await conAlcanceTenant(tenantId, (db) =>
    abrirConteo(db, tenantId, {
      bodegaId: e.bodegaId,
      tipo: "total",
      creadoPor: e.personaId,
    })
  );
  igual(conteo.lineas, 5, "el conteo congela las cinco líneas");

  const alPrincipio = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { personaId: e.personaId })
  );
  igual(
    [alPrincipio.avance.total, alPrincipio.avance.contadas],
    [5, 0],
    "el avance arranca en 0 de 5"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. El buscador: nombre, código y código de barras ===");
  const porNombre = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { q: "amoxi", personaId: e.personaId })
  );
  igual(
    porNombre.lineas.map((l) => l.producto),
    ["Amoxicilina 500 mg"],
    "busca por nombre, sin importar mayúsculas"
  );
  const porCodigo = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { q: "P-COLLAR", personaId: e.personaId })
  );
  igual(
    porCodigo.lineas.map((l) => l.producto),
    ["Collar antipulgas"],
    "y por código interno del producto"
  );
  const porBarras = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { q: "7502222222222", personaId: e.personaId })
  );
  igual(
    porBarras.lineas.map((l) => l.producto),
    ["Meloxicam 1,5 mg/ml"],
    "y por código de barras: quien tiene la caja en la mano usa el que puede leer"
  );
  igual(
    porBarras.avance.total,
    5,
    "y el avance sigue diciendo 5: cuenta todo el conteo, no lo filtrado"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Contar, y que quede quién contó ===");
  const lineaAmoxi = porNombre.lineas[0] as { id: string };
  await conAlcanceTenant(tenantId, (db) =>
    anotarConteo(db, conteo.id, lineaAmoxi.id, { cantidad: 7, personaId: e.personaId })
  );
  const trasContar = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { q: "amoxi", personaId: e.personaId })
  );
  const anotada = trasContar.lineas[0] as {
    cantidad_contada_base: string;
    contado_por_nombre: string | null;
    contado_en: string | null;
  };
  igual(Number(anotada.cantidad_contada_base), 7, "lo contado queda guardado");
  igual(anotada.contado_por_nombre, "Quien cuenta", "con el nombre de quién lo contó");
  assert(anotada.contado_en !== null, "y con la hora", anotada.contado_en);
  igual(
    [trasContar.avance.contadas, trasContar.avance.mias, trasContar.avance.conDiferencia],
    [1, 1, 1],
    "el avance: 1 contada, 1 mía, 1 con diferencia (7 contra 10)"
  );

  // Otra persona cuenta otra línea: «contados por mí» no la cuenta.
  const lineaCollar = (
    await conAlcanceTenant(tenantId, (db) =>
      lineasDelConteo(db, tenantId, conteo.id, { q: "collar", personaId: e.personaId })
    )
  ).lineas[0] as { id: string };
  await conAlcanceTenant(tenantId, (db) =>
    anotarConteo(db, conteo.id, lineaCollar.id, { cantidad: 10, personaId: e.otraPersona })
  );
  const conDosPersonas = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { personaId: e.personaId })
  );
  igual(
    [conDosPersonas.avance.contadas, conDosPersonas.avance.mias],
    [2, 1],
    "dos contadas en total, pero «mías» sigue en 1: es de quien mira"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Los filtros de estado ===");
  const sinContar = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { estado: "sin_contar", personaId: e.personaId })
  );
  igual(sinContar.lineas.length, 3, "«solo sin contar» deja las tres que faltan");
  const conDiferencia = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { estado: "con_diferencia", personaId: e.personaId })
  );
  igual(
    conDiferencia.lineas.map((l) => l.producto),
    ["Amoxicilina 500 mg"],
    "«solo con diferencia» deja la que no cuadra --el collar contó 10 de 10--"
  );
  const mios = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { estado: "mios", personaId: e.personaId })
  );
  igual(
    mios.lineas.map((l) => l.producto),
    ["Amoxicilina 500 mg"],
    "«contados por mí» deja solo lo que contó quien mira"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 6. Contar por partes: un grupo a la vez ===");
  const soloFarmacia = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, {
      lineaNegocio: "farmacia",
      personaId: e.personaId,
    })
  );
  igual(soloFarmacia.lineas.length, 3, "filtrando por línea de farmacia quedan tres");
  const soloCategoria = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, {
      categoria: "Antibióticos",
      personaId: e.personaId,
    })
  );
  igual(
    soloCategoria.lineas.map((l) => l.producto),
    ["Amoxicilina 500 mg"],
    "y por categoría, una"
  );

  // Y el conteo POR GRUPO abre solo esas líneas.
  const conteoDeGrupo = await conAlcanceTenant(tenantId, (db) =>
    abrirConteo(db, tenantId, {
      bodegaId: e.bodegaId,
      tipo: "grupo",
      grupoCriterio: "linea_negocio",
      grupoValor: "pet_shop",
      creadoPor: e.personaId,
    })
  );
  igual(
    conteoDeGrupo.lineas,
    2,
    "un conteo de grupo abre SOLO los productos de ese grupo: lo demás no se toca"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 7. El conteo a ciegas esconde el sistema EN EL SERVIDOR ===");
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "inventario.conteo_a_ciegas", valor: "true" })
  );
  olvidarPoliticas(tenantId);

  const aCiegas = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { personaId: e.personaId })
  );
  assert(aCiegas.aCiegas, "la respuesta avisa que se está contando a ciegas");
  igual(
    aCiegas.lineas.every((l) => l.cantidad_sistema === null),
    true,
    "y NINGUNA línea trae el número del sistema: no viaja, así que no se puede espiar"
  );

  const revisando = await conAlcanceTenant(tenantId, (db) =>
    lineasDelConteo(db, tenantId, conteo.id, { personaId: e.personaId, revisando: true })
  );
  igual(
    revisando.lineas.every((l) => l.cantidad_sistema !== null),
    true,
    "al revisar las diferencias sí viaja: es el momento de compararlos"
  );
  assert(!revisando.aCiegas, "y la respuesta lo dice");

  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "inventario.conteo_a_ciegas", valor: "false" })
  );
  olvidarPoliticas(tenantId);

  // -------------------------------------------------------------------
  console.log("\n=== 8. La planilla respeta los filtros ===");
  const planillaEntera = await conAlcanceTenant(tenantId, (db) =>
    filasDelConteo(db, tenantId, conteo.id)
  );
  igual(planillaEntera.length, 5, "sin filtros, la planilla trae las cinco líneas");
  const planillaFiltrada = await conAlcanceTenant(tenantId, (db) =>
    filasDelConteo(db, tenantId, conteo.id, { lineaNegocio: "farmacia", estado: "sin_contar" })
  );
  igual(
    planillaFiltrada.length,
    2,
    "con «farmacia» y «sin contar», dos: es lo que se ve en pantalla"
  );

  // -------------------------------------------------------------------
  // CONTAR NO ES APROBAR -- decisión del 2026-12-21.
  //
  // Hasta acá contaron dos personas: `personaId` (amoxicilina) y
  // `otraPersona` (collar). `supervisora` no tocó ninguna línea.
  // -------------------------------------------------------------------
  console.log("\n=== 9. Quien contó no cierra ni aprueba ===");

  // LAS PUERTAS DE LAS RUTAS, leídas del archivo.
  //
  // La regla de arriba vive en el dominio y se prueba llamándolo. Lo que
  // esto cuida es lo otro: que las rutas sigan exigiendo el permiso que
  // les toca. Es donde más fácil se pierde un control --se reordena un
  // handler y el `exigirPermiso` se queda afuera-- y es invisible desde
  // el dominio.
  const rutas = readFileSync(
    join(__dirname, "..", "routes", "inventario.routes.ts"),
    "utf8"
  );
  /** El permiso exigido cerca de la marca de la ruta, en el mismo bloque. */
  const exigeCerca = (marca: string, permiso: string): boolean => {
    const i = rutas.indexOf(marca);
    return i >= 0 && rutas.slice(i, i + 220).includes('exigirPermiso("' + permiso + '")');
  };
  const puertas: Array<[string, string, string]> = [
    ['inventarioRouter.post("/conteos",', "inventario.contar", "abrir un conteo"],
    ['"/conteos/:id/lineas/:lineaId",', "inventario.contar", "anotar lo contado"],
    ['inventarioRouter.post("/conteos/:id/planilla",', "inventario.contar", "cargar la planilla llena"],
    ['"/conteos/:id/cerrar",', "inventario.conteo_cerrar", "cerrar la toma"],
  ];
  for (const [marca, permiso, que] of puertas) {
    assert(exigeCerca(marca, permiso), `la ruta de ${que} exige ${permiso}`);
  }

  const cerrarComo = async (quien: string): Promise<string | null> => {
    try {
      await conAlcanceTenant(tenantId, (db) => cerrarConteo(db, tenantId, conteo.id, quien));
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };

  const rechazoDeQuienConto = await cerrarComo(e.personaId);
  assert(
    rechazoDeQuienConto !== null && /contó 1 línea/.test(rechazoDeQuienConto),
    "quien contó no puede cerrar su propia toma, y el mensaje dice cuántas líneas contó",
    rechazoDeQuienConto
  );
  assert(
    rechazoDeQuienConto !== null && /otra persona/.test(rechazoDeQuienConto),
    "y dice qué hacer: que la cierre otra persona con ese permiso"
  );

  const trasElIntento = await pool.query<{ estado: string }>(
    `SELECT estado FROM inv_conteos WHERE id = $1`,
    [conteo.id]
  );
  igual(
    trasElIntento.rows[0].estado,
    "abierto",
    "el conteo sigue abierto: el rechazo no dejó nada a medias"
  );

  const rechazoDeLaOtra = await cerrarComo(e.otraPersona);
  assert(
    rechazoDeLaOtra !== null,
    "la otra persona que contó tampoco puede cerrarlo",
    rechazoDeLaOtra
  );

  // EL UMBRAL EN CERO ANTES DE CERRAR, para que el ajuste quede
  // PENDIENTE y se pueda probar el segundo control. Con el umbral por
  // omisión la diferencia de esta toma (3 unidades a 100) se aplica
  // sola, y la rama de la aprobación no se ejecutaría nunca: un
  // verificador que no entra a la rama no verifica la rama.
  await pool.query(
    `INSERT INTO inv_parametros (tenant_id, umbral_aprobacion_ajuste) VALUES ($1, 0)
     ON CONFLICT (tenant_id) DO UPDATE SET umbral_aprobacion_ajuste = 0`,
    [tenantId]
  );

  const cierreBueno = await cerrarComo(e.supervisora);
  igual(cierreBueno, null, "quien no contó sí cierra la toma");
  const yaCerrado = await pool.query<{ estado: string }>(
    `SELECT estado FROM inv_conteos WHERE id = $1`,
    [conteo.id]
  );
  igual(yaCerrado.rows[0].estado, "cerrado", "y el conteo queda cerrado");

  // EL SEGUNDO ACTO: aprobar el ajuste que salió del cierre.
  const delConteo = await pool.query<{ id: string; solicitado_por: string; estado: string }>(
    `SELECT id, solicitado_por, estado FROM inv_ajustes WHERE conteo_id = $1`,
    [conteo.id]
  );
  assert(delConteo.rows.length > 0, "el cierre dejó al menos un ajuste con su conteo de origen");
  igual(
    delConteo.rows.every((a) => a.solicitado_por === e.supervisora),
    true,
    "el ajuste quedó pedido por quien cerró, no por quien contó"
  );

  const aprobarComo = async (ajusteId: string, quien: string): Promise<string | null> => {
    try {
      await conAlcanceTenant(tenantId, (db) => aprobarAjuste(db, tenantId, ajusteId, quien));
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };

  const pendiente = delConteo.rows.find((a) => a.estado === "pendiente");
  if (pendiente) {
    const rechazo = await aprobarComo(pendiente.id, e.personaId);
    assert(
      rechazo !== null && /toma física/.test(rechazo),
      "quien contó tampoco aprueba el ajuste que salió de esa toma",
      rechazo
    );
    const buena = await aprobarComo(pendiente.id, e.supervisora);
    igual(
      buena,
      null,
      "y quien cerró SÍ lo aprueba: con una sola administradora, lo contrario deja el inventario sin terminar nunca"
    );
  } else {
    // Bajo el umbral el ajuste se aplica en el acto, sin pasar por
    // `aprobarAjuste`. Entonces lo que hay que comprobar es eso.
    igual(
      delConteo.rows.every((a) => a.estado === "aplicado"),
      true,
      "el ajuste estaba bajo el umbral y se aplicó en el acto, sin aprobación"
    );
  }

  // -------------------------------------------------------------------
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await limpiar();
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
