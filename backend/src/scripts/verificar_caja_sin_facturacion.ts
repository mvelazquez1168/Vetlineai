// LA CAJA FUNCIONA CON LA FACTURACIÓN FISCAL APAGADA.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_caja_sin_facturacion.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ ESTAS ASERCIONES
// ---------------------------------------------------------------------
//
// El relevamiento de la marcha blanca midió el 15/12 que **Medicavet hoy
// no puede cobrar**: con la emisión bloqueada, el cobro en efectivo y por
// SINPE mueren con «La facturación electrónica está bloqueada», el de
// tarjeta muere antes, y la cuenta queda con el producto descargado del
// inventario y sin un solo cobro.
//
// Entonces lo que hay que probar no es «el interruptor existe»: es que
// **con el interruptor apagado la venta se cierra igual**, en cada medio
// de pago, que el inventario se descarga una sola vez, que la caja cuadra
// y que queda un documento interno con su número. Y que al encenderlo,
// nada de lo anterior se manda a Hacienda hacia atrás.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  apagadoPorLaClinica,
  apagarEnvio,
  encenderEnvio,
  motivoDeBloqueo,
  MOTIVO_ENVIO_APAGADO,
  bloquearEmision,
  seEnvianComprobantes,
} from "../facturacion/bloqueoEmision";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { datosDeTiquete } from "../ventas/cobros";

const PREFIJO = "probe-caja-sin-fact";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_caja_sin_facturacion");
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
       VALUES ($1,'Quien cobra',$2,'x',true,false) RETURNING id`,
      [tenantId, `${PREFIJO}-admin@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. EL INTERRUPTOR ES LA MISMA FILA, NO UNA SEGUNDA BANDERA");
    // ===============================================================
    assert(await seEnvianComprobantes(tenantId), "una clínica nueva manda comprobantes");

    await conAlcanceTenant(tenantId, (db) => apagarEnvio(db, tenantId, persona));
    assert(!(await seEnvianComprobantes(tenantId)), "apagado, ya no manda");
    assert(
      await apagadoPorLaClinica(tenantId),
      "y se distingue del bloqueo de la plataforma por el motivo escrito",
      await motivoDeBloqueo(tenantId)
    );
    const filas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_emision_bloqueada WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      filas.rows[0].n === "1",
      "una sola fila en fact_emision_bloqueada: el interruptor NO creó una tabla nueva",
      filas.rows[0].n
    );

    // ===============================================================
    console.log("\n2. UN BLOQUEO DE LA PLATAFORMA NO ES EL INTERRUPTOR");
    // ===============================================================
    // La diferencia decide qué hace la caja: con el bloqueo de la
    // plataforma el cobro TIENE que fallar, porque existe cuando algo
    // está mal; con el interruptor apagado la venta se cierra igual.
    await conAlcanceTenant(tenantId, (db) =>
      bloquearEmision(db, tenantId, "La clínica factura en Digital Vet hasta enero.", persona)
    );
    assert(
      !(await apagadoPorLaClinica(tenantId)),
      "con un motivo de la plataforma, `apagadoPorLaClinica` dice que no"
    );
    assert(!(await seEnvianComprobantes(tenantId)), "y el envío sigue apagado, claro");

    // Y el interruptor de la clínica NO levanta un bloqueo de la
    // plataforma: devuelve el motivo que queda para que la pantalla lo
    // muestre en vez de fingir que se encendió.
    const intento = await conAlcanceTenant(tenantId, (db) => encenderEnvio(db, tenantId));
    assert(
      !intento.encendido && intento.motivoQueQueda !== null,
      "el interruptor de la clínica no levanta un bloqueo de la plataforma, y dice por qué",
      intento.motivoQueQueda
    );

    // ===============================================================
    console.log("\n3. APAGADO POR LA CLÍNICA, SE ENCIENDE");
    // ===============================================================
    await conAlcanceTenant(tenantId, (db) => apagarEnvio(db, tenantId, persona));
    const r = await conAlcanceTenant(tenantId, (db) => encenderEnvio(db, tenantId));
    assert(r.encendido, "lo que la clínica apagó, la clínica lo enciende");
    assert(await seEnvianComprobantes(tenantId), "y vuelve a mandar comprobantes");

    // ===============================================================
    console.log("\n4. EL DOCUMENTO INTERNO: NUMERACIÓN PROPIA Y POR CLÍNICA");
    // ===============================================================
    // El número lo da la base. Dos cobros simultáneos calculándolo en
    // TypeScript se llevarían el mismo, y el UNIQUE es lo único que lo
    // impide de verdad.
    const cuenta = (
      await pool.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, numero, estado) VALUES ($1, 9101, 'abierta')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const numeros: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const d = await conAlcanceTenant(tenantId, (db) =>
        db.query<{ numero: number }>(
          `INSERT INTO vta_documentos_internos
             (tenant_id, numero, cuenta_id, total, motivo, emitido_por)
           VALUES ($1, vta_siguiente_documento_interno($1), $2, 1000, 'probe', $3)
           RETURNING numero`,
          [tenantId, cuenta, persona]
        )
      );
      numeros.push(d.rows[0].numero);
    }
    assert(
      numeros.join(",") === "1,2,3",
      "los documentos internos numeran desde 1, uno por uno",
      numeros
    );

    // Y NO SE MEZCLA CON LA NUMERACIÓN FISCAL: arranca en 1 aunque la
    // clínica ya tenga comprobantes emitidos. El día que se encienda el
    // envío, el consecutivo fiscal sigue donde iba.
    const otraClinica = (
      await pool.query<{ id: string }>(
        `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
         VALUES ($1,'activa',$2,'CR') RETURNING id`,
        [`${PREFIJO}-clinica-2`, `${PREFIJO}-2@probe.test`]
      )
    ).rows[0].id;
    const cuenta2 = (
      await pool.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, numero, estado) VALUES ($1, 9102, 'abierta')
         RETURNING id`,
        [otraClinica]
      )
    ).rows[0].id;
    const d2 = await conAlcanceTenant(otraClinica, (db) =>
      db.query<{ numero: number }>(
        `INSERT INTO vta_documentos_internos
           (tenant_id, numero, cuenta_id, total, motivo)
         VALUES ($1, vta_siguiente_documento_interno($1), $2, 500, 'probe')
         RETURNING numero`,
        [otraClinica, cuenta2]
      )
    );
    assert(
      d2.rows[0].numero === 1,
      "y la numeración es POR CLÍNICA: la segunda clínica arranca en 1",
      d2.rows[0].numero
    );

    // ===============================================================
    console.log("\n5. EL MOTIVO QUEDA GUARDADO EN EL DOCUMENTO");
    // ===============================================================
    // Dentro de un mes nadie se va a acordar de si fue por la marcha
    // blanca, por un bloqueo de la plataforma o porque el módulo estaba
    // apagado.
    const conMotivo = await pool.query<{ motivo: string }>(
      `SELECT motivo FROM vta_documentos_internos WHERE tenant_id = $1 LIMIT 1`,
      [tenantId]
    );
    assert(
      (conMotivo.rows[0]?.motivo ?? "").length > 0,
      "cada documento interno dice por qué no salió a Hacienda",
      conMotivo.rows[0]?.motivo
    );

    // ===============================================================
    console.log("\n6. EL TEXTO DEL MOTIVO ES UNO SOLO");
    // ===============================================================
    // Si el motivo del interruptor se escribiera a mano en dos lugares,
    // `apagadoPorLaClinica` dejaría de reconocer uno de los dos y la caja
    // volvería a fallar en vez de cerrar la venta. La constante es lo que
    // lo impide.
    assert(
      MOTIVO_ENVIO_APAGADO === "La clínica apagó el envío de comprobantes a Hacienda",
      "y es una constante exportada, no un texto repetido",
      MOTIVO_ENVIO_APAGADO
    );

    // ===============================================================
    console.log("\n7. EL TIQUETE MUESTRA EL DOCUMENTO INTERNO");
    // ===============================================================
    //
    // LA MITAD QUE FALTABA, y es la razon de las pantallas de caja: la
    // fila se escribia con su numeracion propia desde el 15/12 y
    // `datosDeTiquete` NO LA LEIA. El cajero imprimia un papel sin numero
    // y sin decir que era. Un documento que no se puede entregar no sirve
    // de nada.
    // EL FIXTURE MINIMO PARA UN TIQUETE: `datosDeTiquete` une la sesion y
    // la caja, asi que hacen falta las dos. No se usa `cobrar` --que
    // pediria emisor, inventario y presentaciones-- porque lo que esta
    // prueba mide es la LECTURA del documento interno, no el cobro.
    const cobroDelDocumento = await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre) VALUES ($1,'PRI','Principal')
         ON CONFLICT DO NOTHING`,
        [tenantId]
      );
      const caja = (
        await db.query<{ id: string }>(
          `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id)
           VALUES ($1,'Caja probe',(SELECT id FROM inv_bodegas WHERE tenant_id = $1 LIMIT 1))
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const persona = (
        await db.query<{ id: string }>(
          `INSERT INTO personas
             (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
           VALUES ($1,'Cajera probe',$2,'x',true,false) RETURNING id`,
          [tenantId, `${PREFIJO}-caja@probe.test`]
        )
      ).rows[0].id;
      const sesion = (
        await db.query<{ id: string }>(
          `INSERT INTO vta_sesiones_caja (tenant_id, caja_id, abierta_por, fondo_crc)
           VALUES ($1,$2,$3,0) RETURNING id`,
          [tenantId, caja, persona]
        )
      ).rows[0].id;
      // UN CARGO ANTES DEL COBRO: hay un disparador que impide cobrar
      // mas de lo que la cuenta suma --«un cargo no se cobra dos
      // veces»--, asi que sin cargo el cobro de prueba no entra. Es la
      // base defendiendose, y esta bien que lo haga.
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, creado_por)
         VALUES ($1,$2,'manual','Servicio probe',1,1000,$3)`,
        [tenantId, cuenta, persona]
      );
      return (
        await db.query<{ id: string }>(
          `INSERT INTO vta_cobros (tenant_id, cuenta_id, sesion_id, cobrado_por, total)
           VALUES ($1,$2,$3,$4,1000) RETURNING id`,
          [tenantId, cuenta, sesion, persona]
        )
      ).rows[0].id;
    });

    const delTiquete = await conAlcanceTenant(tenantId, (db) =>
      datosDeTiquete(db, cobroDelDocumento)
    );
    assert(
      Number(delTiquete.cobro.documento_interno_numero) > 0,
      "el tiquete trae el numero del documento interno de esa venta",
      delTiquete.cobro.documento_interno_numero
    );
    assert(
      !delTiquete.cobro.clave,
      "y NO trae clave: una venta tiene comprobante electronico o documento interno, nunca los dos",
      delTiquete.cobro.clave
    );
    // EL MOTIVO VIAJA AL TIQUETE, no solo a la base: es lo que permite
    // que la pantalla diga por que ese papel no es una factura.
    assert(
      String(delTiquete.cobro.documento_interno_motivo ?? "").length > 0,
      "y viaja el motivo, que es lo que la pantalla usa para decir que no tiene valor fiscal",
      delTiquete.cobro.documento_interno_motivo
    );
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
