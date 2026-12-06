// Verificador: EL RETO DE SEGUIR EN INSTAGRAM — prompt 17b, §3b.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_instagram_follow.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// CON LA API DE META SIMULADA, Y NO ES UN ATAJO
// ---------------------------------------------------------------------
//
// Los permisos que esto necesita requieren revisión de Meta por
// aplicación, y mientras no esté aprobada no hay forma de llamar a la
// API real desde ningún lado. La simulada es lo único que se puede
// correr HOY —y lo que corre en producción también, hasta que Meta
// apruebe—. Por eso `ApiDeMeta` es una interfaz: el día que se apruebe,
// se escribe la implementación real y este verificador sigue sirviendo
// para lo que importa, que es el vínculo, el tope y el premio.
//
// Lo que el prompt pide probar:
//   · vínculo por referencia;
//   · una cuenta ya ligada a otro cliente, que se rechaza;
//   · sigue y no sigue;
//   · premio una sola vez;
//   · mención en historia que cuenta como compartido verificado;
//   · reto desactivado sin revisión de Meta.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardar as guardarBanner } from "../appCliente/banners";
import { registrar } from "../appCliente/bannerEventos";
import {
  completarRetoDeSeguir,
  guardarReto,
  premiosDe,
  progresoDe,
  verReto,
  verificarPorMencion,
} from "../appCliente/retos";
import {
  cuentaDe,
  enlaceDeVerificacion,
  guardarConfiguracion,
  igsidDe,
  registrarMencion,
  sigueAhora,
  vincularPorReferencia,
} from "../appCliente/instagram";

const PREFIJO = "probe-ig";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/**
 * «Hoy» EN LA ZONA DE LA CLÍNICA, no en UTC.
 *
 * ---------------------------------------------------------------
 * ESTE ERA EL DEFECTO D-015
 * ---------------------------------------------------------------
 *
 * Decía `new Date().toISOString().slice(0, 10)`, que es la fecha
 * **UTC**, y con ella se creaba el reto (`desde`). El producto, en
 * cambio, resuelve el día con `hoyEnLaClinica`, o sea en la zona del
 * tenant.
 *
 * Entre las 00:00 y las 06:00 UTC, en Costa Rica todavía es el día
 * anterior. Entonces `hoy (clínica) < desde (UTC)`, `retosVigentes`
 * no devolvía ningún reto, `anotarCompartido` no escribía nada y
 * `progresoDe` contestaba `esperando: 0`. De ahí en adelante caía
 * todo: sin compartidos no hay meta, sin meta no hay premio, y el
 * guion reventaba al leer el premio que nunca se emitió.
 *
 * Coincide con lo medido: fallaba a las 04:0x UTC y dejó de fallar a
 * las 06:5x, cuando las dos zonas volvieron al mismo día. No era del
 * producto: era de esta función.
 *
 * No se calcula en JavaScript: se le pregunta a la base, que es
 * quien le contesta al producto.
 */
async function hoyDeLaClinica(tenantId: string): Promise<string> {
  const r = await pool.query<{ d: string }>(
    `SELECT (now() AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1),
              'America/Costa_Rica'))::date::text AS d`,
    [tenantId]
  );
  return r.rows[0].d;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_instagram_follow");
  await limpiar();

  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
    [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
  );
  const tenantId = t.rows[0].id;
  for (const m of ["expediente", "crm", "app_cliente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  const cliente = async (nombre: string) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
         VALUES ($1,$2,$3,'8888-8888') RETURNING id`,
        [tenantId, nombre, `${PREFIJO}-${nombre}@probe.test`]
      )
    ).rows[0].id;

  const ana = await cliente("ana");
  const beto = await cliente("beto");
  const hoy = await hoyDeLaClinica(tenantId);

  // ===================================================================
  console.log("\n=== 1. Sin conectar la cuenta, el reto no se ofrece ===");
  // ===================================================================

  let enlace = await conAlcanceTenant(tenantId, (db) =>
    enlaceDeVerificacion(db, tenantId, ana)
  );
  assert(enlace.disponible === false, "sin cuenta conectada no hay enlace");
  assert(
    (enlace.motivo ?? "").includes("cuenta profesional"),
    "y el motivo dice qué falta, no «no disponible»",
    enlace.motivo
  );

  // ===================================================================
  console.log("\n=== 2. Conectada pero sin la revisión de Meta, sigue apagado ===");
  // ===================================================================

  await conAlcanceTenant(tenantId, (db) =>
    guardarConfiguracion(db, tenantId, {
      igBusinessId: "17841400000000000",
      usuario: "clinicaprueba",
      token: "token-simulado",
      revisionAprobada: false,
    })
  );
  enlace = await conAlcanceTenant(tenantId, (db) => enlaceDeVerificacion(db, tenantId, ana));
  assert(enlace.disponible === false, "con la revisión pendiente, el reto queda apagado");
  assert(
    (enlace.motivo ?? "").includes("revisión"),
    "y la pantalla dice por qué: Meta todavía no la aprobó",
    enlace.motivo
  );

  const sinRevision = await conAlcanceTenant(tenantId, (db) =>
    vincularPorReferencia(db, tenantId, { igsid: "igsid-1", referencia: "lo-que-sea" })
  );
  assert(
    sinRevision.ok === false,
    "y el webhook tampoco vincula nada: no se simula una aprobación que no existe"
  );

  // ===================================================================
  console.log("\n=== 3. Con la revisión aprobada, el vínculo por referencia ===");
  // ===================================================================

  await conAlcanceTenant(tenantId, (db) =>
    guardarConfiguracion(db, tenantId, {
      igBusinessId: "17841400000000000",
      usuario: "clinicaprueba",
      revisionAprobada: true,
    })
  );
  enlace = await conAlcanceTenant(tenantId, (db) => enlaceDeVerificacion(db, tenantId, ana));
  assert(enlace.disponible === true, "ahora sí hay enlace");
  assert(
    (enlace.enlace ?? "").startsWith("https://ig.me/m/clinicaprueba?ref="),
    "con la cuenta de la clínica y la referencia del cliente",
    enlace.enlace
  );

  const mismo = await conAlcanceTenant(tenantId, (db) =>
    enlaceDeVerificacion(db, tenantId, ana)
  );
  assert(
    mismo.referencia === enlace.referencia,
    "y la referencia NO se regenera: el enlace que quedó en su pantalla sigue sirviendo",
    mismo.referencia
  );

  // El webhook: el cliente escribió, y su IGSID termina en 1 → sigue.
  const v = await conAlcanceTenant(tenantId, (db) =>
    vincularPorReferencia(db, tenantId, {
      igsid: "ig-ana-0001",
      referencia: enlace.referencia!,
    })
  );
  assert(v.ok === true && v.propietarioId === ana, "el webhook liga la cuenta a Ana", v);
  assert(v.sigue === true, "y Meta dice que sí sigue a la clínica", v.sigue);

  const cuenta = await conAlcanceTenant(tenantId, (db) => cuentaDe(db, tenantId, ana));
  assert(cuenta.vinculada === true, "la cuenta queda vinculada");
  assert(
    cuenta.usuario !== null && !("igsid" in (cuenta as object)),
    "y lo que viaja al teléfono es el usuario, no el identificador interno",
    cuenta
  );
  const elIgsid = await conAlcanceTenant(tenantId, (db) => igsidDe(db, tenantId, ana));
  assert(elIgsid === "ig-ana-0001", "el servidor sí lo tiene, para la evidencia", elIgsid);

  // ===================================================================
  console.log("\n=== 4. Una cuenta no se liga a dos clientes ===");
  // ===================================================================

  const deBeto = await conAlcanceTenant(tenantId, (db) =>
    enlaceDeVerificacion(db, tenantId, beto)
  );
  const robo = await conAlcanceTenant(tenantId, (db) =>
    vincularPorReferencia(db, tenantId, {
      igsid: "ig-ana-0001",
      referencia: deBeto.referencia!,
    })
  );
  assert(
    robo.ok === false && (robo.error ?? "").includes("otro cliente"),
    "la misma cuenta de Instagram no se puede declarar desde dos fichas",
    robo.error
  );

  // ===================================================================
  console.log("\n=== 5. Quien NO sigue recibe el mensaje, no el premio ===");
  // ===================================================================

  // El IGSID que termina en 9 no sigue: así lo resuelve la API simulada.
  const noSigue = await conAlcanceTenant(tenantId, (db) =>
    vincularPorReferencia(db, tenantId, {
      igsid: "ig-beto-0009",
      referencia: deBeto.referencia!,
    })
  );
  assert(noSigue.ok === true, "Beto vincula su cuenta");
  assert(noSigue.sigue === false, "pero no sigue a la clínica", noSigue.sigue);

  const reto = await conAlcanceTenant(tenantId, (db) =>
    guardarReto(db, tenantId, {
      nombre: "Síganos en Instagram",
      clase: "seguir_instagram",
      periodo: "mensual",
      desde: hoy,
      meta: 1,
      premioTipo: "credito",
      premioEtiqueta: "₡2 000 de crédito",
      premioMonto: 2000,
      topePorCliente: 1,
      activo: true,
    } as never)
  );
  if (!reto.ok) throw new Error(reto.error);
  const r = (await conAlcanceTenant(tenantId, (db) => verReto(db, tenantId, reto.id)))!;

  const sigueBeto = await conAlcanceTenant(tenantId, (db) => sigueAhora(db, tenantId, beto));
  assert(sigueBeto === false, "al volver a preguntar, Beto sigue sin seguir");
  const premiosBeto = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, beto));
  assert(premiosBeto.length === 0, "y no tiene premio", premiosBeto.length);

  // ===================================================================
  console.log("\n=== 6. Quien sí sigue gana, una sola vez ===");
  // ===================================================================

  const cumplio = await conAlcanceTenant(tenantId, (db) =>
    completarRetoDeSeguir(db, tenantId, ana, r, hoy, {
      igsid: "ig-ana-0001",
      usuario: "@ana",
    })
  );
  assert(cumplio.cumplido === true && cumplio.premioId !== null, "Ana gana el premio", cumplio);

  const otraVez = await conAlcanceTenant(tenantId, (db) =>
    completarRetoDeSeguir(db, tenantId, ana, r, hoy, {
      igsid: "ig-ana-0001",
      usuario: "@ana",
    })
  );
  assert(
    otraVez.premioId === null && otraVez.mensaje.includes("Ya ganó"),
    "y no lo gana dos veces: se sigue a una cuenta una vez",
    otraVez.mensaje
  );

  const evidencia = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ igsid: string; usuario: string }>(
      `SELECT igsid, usuario FROM app_seguimientos_instagram
        WHERE tenant_id = $1 AND propietario_id = $2`,
      [tenantId, ana]
    )
  );
  assert(
    evidencia.rows[0]?.igsid === "ig-ana-0001",
    "la evidencia queda guardada: quién, con qué cuenta y cuándo",
    evidencia.rows[0]
  );

  // ===================================================================
  console.log("\n=== 7. Una mención en historia verifica un compartido ===");
  // ===================================================================

  const banner = await conAlcanceTenant(tenantId, (db) =>
    guardarBanner(db, tenantId, null, {
      titulo: "Promo para compartir",
      destinoTipo: "accion",
      accion: "invitar",
      desde: new Date(Date.now() - 86400000).toISOString(),
      hasta: new Date(Date.now() + 20 * 86400000).toISOString(),
      publicado: true,
      compartible: true,
    } as never)
  );
  if (!banner.ok) throw new Error(banner.error);

  const retoCompartir = await conAlcanceTenant(tenantId, (db) =>
    guardarReto(db, tenantId, {
      nombre: "Reto de compartir",
      periodo: "mensual",
      desde: hoy,
      meta: 1,
      premioTipo: "credito",
      premioEtiqueta: "₡1 000",
      premioMonto: 1000,
      activo: true,
    } as never)
  );
  if (!retoCompartir.ok) throw new Error(retoCompartir.error);
  const rc = (await conAlcanceTenant(tenantId, (db) =>
    verReto(db, tenantId, retoCompartir.id)
  ))!;

  await conAlcanceTenant(tenantId, (db) =>
    registrar(db, tenantId, {
      bannerId: banner.id,
      propietarioId: ana,
      tipo: "compartido",
      ubicacion: "promociones",
      huellaCliente: "huella-de-ana",
    })
  );
  let p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, rc, hoy));
  assert(p.esperando === 1 && p.verificados === 0, "el compartido queda esperando", p);

  const mencion = await conAlcanceTenant(tenantId, (db) =>
    registrarMencion(db, tenantId, { igsid: "ig-ana-0001", mencionId: "m-1" })
  );
  assert(mencion.ok === true && mencion.propietarioId === ana, "la mención se atribuye a Ana");

  await conAlcanceTenant(tenantId, (db) =>
    verificarPorMencion(db, tenantId, { propietarioId: ana, hoy })
  );
  p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, rc, hoy));
  assert(p.verificados === 1, "y el compartido pasa a verificado", p.verificados);

  const via = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ via: string }>(
      `SELECT via FROM app_compartidos WHERE tenant_id = $1 AND reto_id = $2`,
      [tenantId, rc.id]
    )
  );
  assert(via.rows[0]?.via === "mencion", "queda anotado que se verificó por mención", via.rows[0]);

  const repetida = await conAlcanceTenant(tenantId, (db) =>
    registrarMencion(db, tenantId, { igsid: "ig-ana-0001", mencionId: "m-1" })
  );
  assert(repetida.ok === false, "la misma mención no se registra dos veces", repetida.error);

  // NO SE GUARDA EL CONTENIDO DE LA HISTORIA. Lo exige Meta.
  const columnas = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'app_instagram_menciones'`
  );
  const nombres = columnas.rows.map((c) => c.column_name);
  assert(
    !nombres.some((c) => /texto|contenido|imagen|media|url/.test(c)),
    "la tabla de menciones no tiene dónde guardar el contenido de la historia",
    nombres.join(", ")
  );

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
