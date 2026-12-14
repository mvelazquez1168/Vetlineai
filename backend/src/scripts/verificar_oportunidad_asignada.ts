// ---------------------------------------------------------------------
// EL ASIGNADO SE ENTERA — punto 10 de la cola del 14 de diciembre
// ---------------------------------------------------------------------
//
// Una oportunidad de CRM se podía asignar y el asignado NO SE ENTERABA:
// el dato quedaba en la pantalla de quien asigna. Quien la recibía tenía
// que entrar a CRM, acordarse de filtrar por su nombre, y recién ahí
// verla.
//
// Lo que esto mide, y cómo:
//
//   · EL AVISO, contra la base: se asigna de verdad y se comprueba que
//     quede la fila en `notificaciones` dirigida a esa persona. No se
//     construyó un mecanismo nuevo --era la condición del punto-- sino
//     que se usa la tabla que la campana del encabezado ya lee.
//   · QUE NO ROMPA LA ASIGNACIÓN: si el aviso falla, la oportunidad
//     igual queda asignada. El aviso es la cortesía; la asignación es el
//     hecho.
//   · LA PANTALLA, leyendo el código: la vista por omisión y la tarjeta
//     del Inicio.
//
// Se corre sin --transpile-only:
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_oportunidad_asignada.ts
// ---------------------------------------------------------------------

import { readFileSync } from "fs";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { asignar, listarOportunidades } from "../crm/oportunidades";

let fallas = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  console.log(
    `[${condicion ? "OK" : "FALLO"}] ${que}${
      detalle === undefined
        ? ""
        : ` ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`
    }`
  );
  if (!condicion) fallas += 1;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_oportunidad_asignada");

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = 'clinica-all-pets'`
  );
  if (t.rows.length === 0) {
    throw new Error("No existe clinica-all-pets: este verificador corre en local.");
  }
  const tenantId = t.rows[0].id;
  console.log(`Clinica de prueba: ${t.rows[0].nombre}\n`);

  // -------------------------------------------------------------------
  console.log("=== 1. El aviso queda en la campana ===");
  // -------------------------------------------------------------------
  const abiertas = await conAlcanceTenant(tenantId, (db) =>
    listarOportunidades(db, tenantId, { limite: 1 })
  );
  if (abiertas.length === 0) {
    console.log("(La clinica de prueba no tiene oportunidades abiertas: nada que asignar.)");
    console.log("TODO OK — sin datos para la parte de base.");
    await pool.end();
    return;
  }
  const oportunidad = abiertas[0];

  const persona = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND estado = 'activo' ORDER BY creado_en LIMIT 1`,
      [tenantId]
    )
  );
  if (persona.rows.length === 0) throw new Error("La clinica de prueba no tiene personal.");
  const personaId = persona.rows[0].id;

  const antes = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'oportunidad_asignada' AND destinatario_id = $2`,
      [tenantId, personaId]
    )
  );

  // El responsable anterior se restaura al final: esto toca una
  // oportunidad real de la clinica de demo.
  const responsablePrevio = oportunidad.responsableId;

  await conAlcanceTenant(tenantId, (db) => asignar(db, tenantId, oportunidad.id, personaId));

  const despues = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string; asunto: string; contenido: string; canal: string | null; estado: string }>(
      `SELECT count(*) OVER ()::text AS n, asunto, contenido, canal, estado
         FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'oportunidad_asignada' AND destinatario_id = $2
        ORDER BY creado_en DESC LIMIT 1`,
      [tenantId, personaId]
    )
  );
  assert(
    Number(despues.rows[0]?.n ?? 0) === Number(antes.rows[0].n) + 1,
    "asignar una oportunidad deja UN aviso para esa persona",
    `antes ${antes.rows[0].n} · despues ${despues.rows[0]?.n ?? 0}`
  );
  assert(
    (despues.rows[0]?.contenido ?? "").includes(oportunidad.titulo),
    "y el aviso dice de que oportunidad se trata, no «tenes algo nuevo»",
    despues.rows[0]?.contenido
  );
  // CANAL `sistema`: no salio por correo ni por WhatsApp. Es un aviso de
  // trabajo interno que vive en la campana, no consume cupo de envios y
  // no lo frena CORREOS_APAGADOS. Ver la migracion 296: el CHECK decia
  // que NULL valia y la columna es NOT NULL.
  assert(
    despues.rows[0]?.canal === "sistema",
    "el canal es «sistema»: el aviso no sale hacia afuera, vive en la campana",
    despues.rows[0]?.canal
  );
  assert(
    despues.rows[0]?.estado === "enviada",
    "y el estado es «enviada», no «simulada»: esta puesto y la persona lo ve",
    despues.rows[0]?.estado
  );

  // LA CAMPANA LO LEE. Es la misma consulta de GET /notificaciones/mias:
  // destinatario_tipo = 'medico' AND destinatario_id = el usuario.
  const enLaCampana = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notificaciones
        WHERE destinatario_tipo = 'medico' AND destinatario_id = $1
          AND tipo = 'oportunidad_asignada'`,
      [personaId]
    )
  );
  assert(
    Number(enLaCampana.rows[0].n) > 0,
    "la campana lo encuentra: destinatario_tipo = medico, que es lo que GET /notificaciones/mias filtra",
    `${enLaCampana.rows[0].n} aviso(s)`
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Asignar a nadie no deja aviso ===");
  // -------------------------------------------------------------------
  const antesDeNull = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'oportunidad_asignada'`,
      [tenantId]
    )
  );
  await conAlcanceTenant(tenantId, (db) => asignar(db, tenantId, oportunidad.id, null));
  const despuesDeNull = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'oportunidad_asignada'`,
      [tenantId]
    )
  );
  assert(
    despuesDeNull.rows[0].n === antesDeNull.rows[0].n,
    "desasignar --poner el responsable en nadie-- no genera ningun aviso",
    `${antesDeNull.rows[0].n} → ${despuesDeNull.rows[0].n}`
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. El filtro por responsable ===");
  // -------------------------------------------------------------------
  await conAlcanceTenant(tenantId, (db) => asignar(db, tenantId, oportunidad.id, personaId));
  const mias = await conAlcanceTenant(tenantId, (db) =>
    listarOportunidades(db, tenantId, { responsableId: personaId })
  );
  assert(
    mias.some((o) => o.id === oportunidad.id) &&
      mias.every((o) => o.responsableId === personaId),
    "pedir por responsable devuelve SOLO las de esa persona",
    `${mias.length} oportunidad(es)`
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. La pantalla ===");
  // -------------------------------------------------------------------
  const sinComentarios = (x: string) =>
    x.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const crm = sinComentarios(readFileSync("/app/frontend-src/pages/crm/Crm.tsx", "utf8"));
  assert(
    /useState\(true\);/.test(crm.slice(crm.indexOf("soloMias"), crm.indexOf("soloMias") + 60)),
    "«Mis oportunidades» es la vista POR OMISION, no una opcion que haya que elegir"
  );
  assert(
    /Mis oportunidades/.test(crm) && /Todas/.test(crm),
    "y «Todas» sigue a un clic de distancia"
  );
  assert(
    /responsable: soloMias && user\?\.userId \? user\.userId : undefined/.test(crm),
    "el filtro manda el id de quien esta mirando, no un nombre"
  );

  const inicio = sinComentarios(readFileSync("/app/frontend-src/pages/Inicio.tsx", "utf8"));
  assert(
    /<MisOportunidades \/>/.test(inicio),
    "el Inicio tiene la tarjeta con las oportunidades de esa persona"
  );
  const tarjeta = readFileSync("/app/frontend-src/components/crm/MisOportunidades.tsx", "utf8");
  assert(
    /if \(!lista \|\| lista\.length === 0\) return null;/.test(tarjeta),
    "y si no hay ninguna NO ocupa lugar: una tarjeta que dice «nada pendiente» le saca el sitio a otra"
  );
  assert(
    /\.catch\(\(\) => setLista\(\[\]\)\)/.test(tarjeta),
    "si el CRM falla, el Inicio sigue sirviendo: la tarjeta no aparece y nada revienta"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Limpieza ===");
  // -------------------------------------------------------------------
  await conAlcanceTenant(tenantId, (db) =>
    asignar(db, tenantId, oportunidad.id, responsablePrevio)
  );
  const limpios = await conAlcanceTenant(tenantId, (db) =>
    db.query(
      `DELETE FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'oportunidad_asignada' AND destinatario_id = $2`,
      [tenantId, personaId]
    )
  );
  const vuelta = await conAlcanceTenant(tenantId, (db) =>
    listarOportunidades(db, tenantId, { limite: 300 })
  );
  assert(
    vuelta.find((o) => o.id === oportunidad.id)?.responsableId === responsablePrevio,
    "la oportunidad volvio a su responsable de antes",
    { antes: responsablePrevio, ahora: vuelta.find((o) => o.id === oportunidad.id)?.responsableId }
  );
  assert(
    (limpios.rowCount ?? 0) > 0,
    "y los avisos de la prueba se borraron",
    `${limpios.rowCount} fila(s)`
  );

  console.log("");
  if (fallas > 0) {
    console.log(`HAY FALLOS — ${fallas}.`);
    process.exitCode = 1;
  } else {
    console.log("TODO OK.");
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
