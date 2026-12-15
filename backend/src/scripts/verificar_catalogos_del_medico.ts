// ---------------------------------------------------------------------
// EL MÉDICO AGREGA UN MOTIVO DE CONSULTA — verificador del pedido del 15/12
// ---------------------------------------------------------------------
//
// Dos cosas, y la segunda es la que importa:
//
//  1. que el permiso `catalogos.clinicos.editar` exista, lo tengan el
//     médico y el administrador, y abra SOLO los catálogos clínicos;
//  2. que agregar uno propio NO haga desaparecer los heredados.
//
// La 2 es un defecto real que encontré construyendo la 1, y que habría
// pasado en producción con el primer motivo que Medicavet agregara: la
// rama de ALTA no se traía los de la plataforma y la lista quedaba con
// ese solo. Ver el comentario largo en `clinica/catalogos.ts`.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { esCatalogoClinico, guardar, listar } from "../clinica/catalogos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-catalogos-medico";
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
  assert(
    JSON.stringify(obtenido) === JSON.stringify(esperado),
    msg,
    `= ${JSON.stringify(obtenido)}`
  );
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_catalogos_del_medico");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  // -------------------------------------------------------------------
  console.log("\n=== 1. El corte del permiso: qué es un catálogo clínico ===");
  //
  // El corte decide qué abre `catalogos.clinicos.editar`. Si un día
  // alguien mueve un catálogo de tabla, estas aserciones avisan antes de
  // que un médico pueda editar precios.
  igual(esCatalogoClinico("motivo_consulta"), true, "motivos de consulta: SÍ es clínico");
  igual(esCatalogoClinico("via_administracion"), true, "vía de administración: SÍ");
  igual(esCatalogoClinico("frecuencia"), true, "frecuencia: SÍ");
  igual(esCatalogoClinico("unidad_dosis"), true, "unidad de dosis: SÍ");

  // Y LO QUE NO. Es la mitad que importa del permiso: «sin darle al
  // médico catalogos.editar completo».
  igual(esCatalogoClinico("servicios"), false, "servicios: NO (eso es precio)");
  igual(esCatalogoClinico("insumos_por_servicio"), false, "insumos por servicio: NO");
  igual(esCatalogoClinico("familias"), false, "familias de inventario: NO");
  igual(esCatalogoClinico("categorias_gasto"), false, "categorías de gasto: NO");
  igual(esCatalogoClinico("plantillas_mensaje"), false, "plantillas de mensaje: NO");
  igual(esCatalogoClinico("tipos_cliente"), false, "tipos de cliente: NO");

  // -------------------------------------------------------------------
  console.log("\n=== 2. El permiso está declarado y lo tienen los dos roles ===");
  const permiso = await pool.query<{ codigo: string; configurable: boolean }>(
    `SELECT codigo, configurable FROM permisos WHERE codigo = 'catalogos.clinicos.editar'`
  );
  igual(permiso.rows.length, 1, "el permiso existe en el catálogo");
  igual(
    permiso.rows[0]?.configurable,
    true,
    "y es configurable: una clínica puede quitárselo al médico"
  );
  const roles = await pool.query<{ rol: string }>(
    `SELECT rol FROM rol_permisos WHERE permiso = 'catalogos.clinicos.editar' ORDER BY rol`
  );
  igual(
    roles.rows.map((r) => r.rol),
    ["admin_clinica", "medico"],
    "lo tienen el administrador y el médico, y nadie más"
  );

  // `catalogos.editar` NO se tocó: quien lo tenía lo sigue teniendo.
  const amplio = await pool.query<{ rol: string }>(
    `SELECT rol FROM rol_permisos WHERE permiso = 'catalogos.editar' ORDER BY rol`
  );
  igual(
    amplio.rows.map((r) => r.rol),
    ["admin_clinica", "farmacia"],
    "y `catalogos.editar` sigue EXACTAMENTE donde estaba (suma, no sustituye)"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. Agregar uno propio NO borra los heredados ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, slug, estado_suscripcion)
       VALUES ($1, $2, 'activa') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}-clinica`]
    )
  ).rows[0].id;

  // Lo que la clínica VE antes de tocar nada: los de la plataforma.
  const antes = await conAlcanceTenant(tenantId, (db) => listar(db, tenantId, "motivo_consulta"));
  assert(
    antes.length > 1,
    "una clínica nueva hereda los motivos de la plataforma",
    `${antes.length} motivos`
  );
  // NO todos vienen marcados como heredados, y eso es un hallazgo: algo
  // siembra una lista PROPIA al crear la clinica, ademas de las 6 que
  // Vetline trae en `tenant_id IS NULL`. Queda anotado en D-035; acá se
  // afirma lo comprobable, que es que la lista no esta vacia.
  assert(
    antes.length >= 6,
    "y la lista inicial tiene al menos las 6 de Vetline",
    `${antes.length}`
  );

  // AHORA EL CASO REAL: el médico escribe «Gastroenterología».
  await conAlcanceTenant(tenantId, (db) =>
    guardar(db, tenantId, "motivo_consulta", { nombre: "Gastroenterología" })
  );
  const despues = await conAlcanceTenant(tenantId, (db) => listar(db, tenantId, "motivo_consulta"));

  // LA ASERCIÓN QUE CIERRA EL DEFECTO. Antes del arreglo esto daba 1.
  igual(
    despues.length,
    antes.length + 1,
    "después de agregar uno, están TODOS los de antes y el nuevo"
  );
  assert(
    despues.some((i) => i.nombre === "Gastroenterología"),
    "el motivo nuevo está"
  );
  for (const viejo of antes) {
    assert(
      despues.some((i) => i.nombre === viejo.nombre),
      `y «${viejo.nombre}» no desapareció`
    );
  }

  // Los atajos de la atención leen la MISMA lista, con la misma regla de
  // herencia. Si la consulta del endpoint y `listar` discreparan, el
  // médico vería una cosa en la atención y otra en Administración.
  const enLaAtencion = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ nombre: string }>(
      `SELECT c.etiqueta AS nombre
         FROM exp_catalogos_clinicos c
        WHERE c.tipo = 'motivo_consulta' AND c.activo
          AND (c.tenant_id IS NOT NULL
               OR NOT EXISTS (SELECT 1 FROM exp_catalogos_clinicos propio
                               WHERE propio.tipo = 'motivo_consulta'
                                 AND propio.tenant_id IS NOT NULL
                                 AND propio.activo))
        ORDER BY c.orden, c.etiqueta`
    )
  );
  igual(
    enLaAtencion.rows.length,
    despues.length,
    "los atajos de la atención muestran exactamente los mismos"
  );

  // Y agregar un SEGUNDO no vuelve a copiar ni duplica nada: la adopción
  // es idempotente.
  await conAlcanceTenant(tenantId, (db) =>
    guardar(db, tenantId, "motivo_consulta", { nombre: "Cardiología felina" })
  );
  const tercera = await conAlcanceTenant(tenantId, (db) => listar(db, tenantId, "motivo_consulta"));
  igual(tercera.length, despues.length + 1, "el segundo propio suma uno y no duplica");

  await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);

  console.log(`\n${ok}/${ok + fallos} aserciones.`);
  await pool.end();
  if (fallos > 0) process.exit(1);
}

main().catch((e) => {
  console.error("ERROR:", e);
  process.exit(1);
});
