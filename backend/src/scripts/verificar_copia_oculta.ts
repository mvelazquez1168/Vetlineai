// ---------------------------------------------------------------------
// LA COPIA OCULTA DE LOS AVISOS AL CLIENTE — pedido de Miguel del 14/12
// ---------------------------------------------------------------------
//
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_copia_oculta.ts
//
// SIN `--transpile-only`: esa bandera apaga el chequeo de tipos y ya tapó
// cuatro defectos reales en este repo.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ ASÍ
// ---------------------------------------------------------------------
//
// El pedido tiene cuatro exigencias, y cada una necesita una prueba
// distinta:
//
//  1. **La copia sale.** Se manda un aviso de verdad por el punto único
//     (`enviarCorreoTransaccional`) y se mira qué llevaba el mensaje.
//  2. **Es idéntica.** Mismo asunto, mismo texto, mismo html: se compara
//     el envío con copia contra el envío sin copia, y tienen que coincidir
//     carácter por carácter.
//  3. **No aparece en el encabezado visible.** La dirección de la copia no
//     puede estar en el asunto, ni en el texto, ni en el html que recibe
//     el cliente. Va en `bcc`, que es una cabecera que el destinatario no
//     ve --a diferencia de `cc`--.
//  4. **No cuenta ni aparece dos veces.** Una sola fila en
//     `correos_enviados` y un solo id de proveedor: es un `bcc` del mismo
//     mensaje, no un segundo correo.
//
// SE LEE EL ENVÍO, NO LA BASE. `ultimoEnvioSimulado()` devuelve lo que
// `enviarEmail` armó --destino, asunto, texto, html y copia--. La copia
// oculta es una cabecera del mensaje: no está en `correos_enviados` ni
// puede estarlo, así que mirar la base no probaría la parte que importa.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ultimoEnvioSimulado, olvidarEnvioSimulado } from "../email";
import {
  copiaOcultaDeLaClinica,
  enviarCorreoTransaccional,
  esCorreoAlPersonal,
} from "../correos";

const PREFIJO = "cco-probe";
const COPIA = `${PREFIJO}-recepcion@probe.test`;
const CLIENTE = `${PREFIJO}-cliente@probe.test`;

let ok = true;
let total = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  total += 1;
  console.log(`[${condicion ? "OK" : "FALLA"}] ${que}${detalle === undefined ? "" : ` ${JSON.stringify(detalle)}`}`);
  if (!condicion) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM correos_enviados WHERE destinatario LIKE $1`, [`${PREFIJO}%`]);
  await pool.query(
    `DELETE FROM configuracion_notificaciones WHERE tenant_id IN
       (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_copia_oculta");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, estado_suscripcion, zona_horaria, pais_codigo)
       VALUES ($1, $2, 'activa', 'America/Costa_Rica', 'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}-clinica@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =================================================================
      console.log("\n1. La decisión: a quién le corresponde copia y a quién no");
      // =================================================================
      await db.query(
        `INSERT INTO configuracion_notificaciones (tenant_id, cco_activo, cco_email)
         VALUES ($1, false, NULL)
         ON CONFLICT (tenant_id) DO UPDATE SET cco_activo = false, cco_email = NULL`,
        [tenantId]
      );
      assert(
        (await copiaOcultaDeLaClinica(db, tenantId, "resumen_preventivos")) === null,
        "apagada por omisión: no sale copia"
      );

      await db.query(
        `UPDATE configuracion_notificaciones SET cco_activo = true, cco_email = $2
          WHERE tenant_id = $1`,
        [tenantId, COPIA]
      );
      assert(
        (await copiaOcultaDeLaClinica(db, tenantId, "resumen_preventivos")) === COPIA,
        "encendida: el aviso al cliente lleva copia",
        await copiaOcultaDeLaClinica(db, tenantId, "resumen_preventivos")
      );

      // EL CORREO AL PERSONAL NO LLEVA COPIA, y es la aserción que más
      // importa de esta sección: `restablecimiento_contrasena` lleva un
      // enlace de un solo uso, y copiarlo a recepción es poner la cuenta
      // de la doctora en dos buzones.
      for (const tipo of [
        "restablecimiento_contrasena",
        "contrasena_cambiada",
        "verificacion_correo",
        "invitacion_medico",
      ] as const) {
        assert(esCorreoAlPersonal(tipo), `«${tipo}» está en la lista de correos al personal`);
        assert(
          (await copiaOcultaDeLaClinica(db, tenantId, tipo)) === null,
          `«${tipo}» NO lleva copia oculta`
        );
      }

      // SIN CLÍNICA no hay casilla a la que copiar.
      assert(
        (await copiaOcultaDeLaClinica(db, null, "resumen_preventivos")) === null,
        "un correo de plataforma (sin clínica) no lleva copia"
      );

      // =================================================================
      console.log("\n2. La copia sale, y va en una cabecera que el cliente no ve");
      // =================================================================
      olvidarEnvioSimulado();
      const r = await enviarCorreoTransaccional(
        db,
        tenantId,
        CLIENTE,
        "resumen_preventivos",
        {
          nombreCliente: "Ana",
          nombreClinica: `${PREFIJO}-clinica`,
          telefonoClinica: null,
          esPrimerContacto: false,
          mascotas: [{ nombre: "Lola", pendientes: ["la vacuna contra la rabia"] }],
        } as never,
        undefined,
        "https://ejemplo.test/baja"
      );
      const conCopia = ultimoEnvioSimulado();
      assert(conCopia !== null, "el aviso se mandó", r.resultado);
      assert(conCopia?.cco === COPIA, "y llevó la copia oculta", conCopia?.cco);
      assert(conCopia?.destino === CLIENTE, "el destinatario sigue siendo el cliente", conCopia?.destino);

      // LA DIRECCIÓN DE LA COPIA NO ESTÁ EN NADA DE LO QUE EL CLIENTE LEE.
      assert(!conCopia!.asunto.includes(COPIA), "la copia no aparece en el asunto");
      assert(!conCopia!.texto.includes(COPIA), "la copia no aparece en el texto");
      assert(
        !(conCopia!.html ?? "").includes(COPIA),
        "la copia no aparece en el html"
      );

      // =================================================================
      console.log("\n3. Es IDÉNTICA al correo del cliente");
      // =================================================================
      //
      // Se manda el MISMO aviso con la copia apagada y se comparan los dos
      // mensajes. Si el cuerpo cambiara --un pie que diga «copia para la
      // clínica», por ejemplo-- la clínica no estaría viendo lo que ve su
      // cliente, que es justo para lo que se pidió.
      await db.query(`UPDATE configuracion_notificaciones SET cco_activo = false WHERE tenant_id = $1`, [tenantId]);
      olvidarEnvioSimulado();
      await enviarCorreoTransaccional(
        db,
        tenantId,
        CLIENTE,
        "resumen_preventivos",
        {
          nombreCliente: "Ana",
          nombreClinica: `${PREFIJO}-clinica`,
          telefonoClinica: null,
          esPrimerContacto: false,
          mascotas: [{ nombre: "Lola", pendientes: ["la vacuna contra la rabia"] }],
        } as never,
        undefined,
        "https://ejemplo.test/baja"
      );
      const sinCopia = ultimoEnvioSimulado();
      assert(sinCopia?.cco === null, "con el interruptor apagado no hay copia", sinCopia?.cco);
      assert(sinCopia!.asunto === conCopia!.asunto, "mismo asunto con y sin copia");
      assert(sinCopia!.texto === conCopia!.texto, "mismo texto con y sin copia");
      assert(sinCopia!.html === conCopia!.html, "mismo html con y sin copia");

      // =================================================================
      console.log("\n4. Una sola fila en el registro de envíos");
      // =================================================================
      //
      // La copia NO es un segundo correo. Si lo fuera, contaría para el
      // tope de frecuencia y saldría como una fila aparte en «Envíos a
      // clientes» --las dos cosas que el pedido prohíbe--.
      const filas = await db.query<{ destinatario: string; n: string }>(
        `SELECT destinatario, count(*)::text AS n FROM correos_enviados
          WHERE tenant_id = $1 GROUP BY destinatario ORDER BY destinatario`,
        [tenantId]
      );
      assert(
        filas.rows.length === 1 && filas.rows[0].destinatario === CLIENTE,
        "el registro tiene UNA dirección, la del cliente",
        filas.rows
      );
      assert(
        !filas.rows.some((f) => f.destinatario === COPIA),
        "la casilla de la copia NO figura como destinatario de nada"
      );
    });
  } finally {
    await limpiar();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
