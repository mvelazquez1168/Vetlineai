// LA FACTURA DE PROVEEDOR QUE SE DIGITA A MANO, Y SU CONCILIACIÓN.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_comprobante_digitado.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LAS TRES ASERCIONES QUE IMPORTAN
// ---------------------------------------------------------------------
//
//   1. **Un digitado entra sin clave y sin XML.** Era lo que la tabla no
//      dejaba: las dos columnas eran NOT NULL (migración 312).
//   2. **Digitar dos veces la misma factura no crea dos gastos.** Es el
//      error que de verdad va a pasar: alguien digita, se va, vuelve y
//      digita otra vez. Dos filas = la clínica paga una y declara dos.
//   3. **Cuando llega el XML, se UNE con la digitada**, no se crea una
//      segunda. Y la fila deja de ser digitada pero conserva sus líneas:
//      las escribió una persona y el inventario ya se movió con ellas.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  registrarComprobanteDigitado,
  digitadaQueConcilia,
  conciliarDigitadaConXml,
  listarRecibidos,
} from "../facturacion/recibidos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-digitado";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * Un XML mínimo con lo que la conciliación mira.
 *
 * LA CLAVE TIENE QUE TENER 50 CARACTERES EXACTOS. La primera que escribí
 * tenía 49 y el verificador la rechazó con el mismo mensaje que le daría a
 * un XML de verdad mal formado: la validación hace su trabajo, y el
 * fixture estaba mal.
 */
const CLAVE = "50615122600310177172000200001010000009999123456780";
function xmlDe(clave: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<FacturaElectronica>
<Clave>${clave}</Clave>
<NumeroConsecutivo>00100001010000000777</NumeroConsecutivo>
<Emisor><Nombre>DISTRIBUIDORA PROBE</Nombre>
<Identificacion><Tipo>02</Tipo><Numero>3101999888</Numero></Identificacion></Emisor>
<ResumenFactura><TotalComprobante>125000.00000</TotalComprobante></ResumenFactura>
</FacturaElectronica>`;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_comprobante_digitado");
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
       VALUES ($1,'Quien digita',$2,'x',true,false) RETURNING id`,
      [tenantId, `${PREFIJO}-admin@probe.test`]
    )
  ).rows[0].id;
  const emisor = (
    await pool.query<{ id: string }>(
      // `proveedor_sistemas` es NOT NULL: es la cédula de quien provee el
      // sistema de facturación, y el XSD la exige en cada comprobante.
      `INSERT INTO fact_emisores
         (tenant_id, tipo_identificacion, numero_identificacion, nombre,
          codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
          ubicacion_distrito, ubicacion_otras_senas, correo, proveedor_sistemas)
       VALUES ($1,'02','3101771720','PROBE S.A.','7500.0','1','01','01','Probe',$2,'3101771720')
       RETURNING id`,
      [tenantId, `${PREFIJO}-emisor@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. UN DIGITADO ENTRA SIN CLAVE Y SIN XML");
    // ===============================================================
    const datos = {
      emisorIdentificacion: "3-101-999888",
      emisorNombre: "DISTRIBUIDORA PROBE",
      tipoComprobante: "01",
      consecutivo: "00100001010000000777",
      fechaEmision: "2026-12-10T10:00:00-06:00",
      totalComprobante: 125000,
      totalImpuesto: 14380.53,
    };
    const uno = await conAlcanceTenant(tenantId, (db) =>
      registrarComprobanteDigitado(db, tenantId, emisor, datos)
    );
    assert(!!uno.id && !uno.yaEstaba, "se registra", uno.id);
    const fila = await pool.query<{
      clave: string | null;
      xml_recibido: Buffer | null;
      digitado: boolean;
      validacion_ok: boolean;
    }>(`SELECT clave, xml_recibido, digitado, validacion_ok FROM fact_recibidos WHERE id = $1`, [
      uno.id,
    ]);
    assert(fila.rows[0].clave === null, "sin clave, y NO con una inventada", fila.rows[0].clave);
    assert(fila.rows[0].xml_recibido === null, "y sin XML");
    assert(fila.rows[0].digitado === true, "marcada como digitada");
    // `validacion_ok` en true: no hay XML que validar, y dejarlo en false
    // diría que el documento está mal.
    assert(
      fila.rows[0].validacion_ok === true,
      "y NO marcada como inválida: no hay esquema contra el cual validarla"
    );

    // ===============================================================
    console.log("\n2. DIGITAR DOS VECES NO CREA DOS GASTOS");
    // ===============================================================
    // Es el error que de verdad va a pasar: alguien digita, se va, vuelve
    // y digita otra vez. Dos filas = la clínica paga una y declara dos.
    const dos = await conAlcanceTenant(tenantId, (db) =>
      registrarComprobanteDigitado(db, tenantId, emisor, datos)
    );
    assert(dos.yaEstaba, "la segunda vez dice que ya estaba");
    assert(dos.id === uno.id, "y devuelve la misma fila, no una nueva", [uno.id, dos.id]);
    const cuantas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_recibidos WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(cuantas.rows[0].n === "1", "hay UNA sola fila", cuantas.rows[0].n);

    // Y DOS DIGITADAS DISTINTAS SÍ ENTRAN. Es lo que el índice único
    // parcial tiene que permitir: las dos tienen clave nula.
    const otra = await conAlcanceTenant(tenantId, (db) =>
      registrarComprobanteDigitado(db, tenantId, emisor, {
        ...datos,
        consecutivo: "00100001010000000888",
        totalComprobante: 99000,
      })
    );
    assert(!otra.yaEstaba && otra.id !== uno.id, "otra factura distinta sí entra", otra.id);

    // ===============================================================
    console.log("\n3. CUANDO LLEGA EL XML, SE UNE CON LA DIGITADA");
    // ===============================================================
    const encontrada = await conAlcanceTenant(tenantId, (db) =>
      digitadaQueConcilia(db, tenantId, {
        // El XML la trae SIN guiones y quien digitó la escribió CON
        // guiones: si se comparara el texto, no cruzaría nunca.
        emisorIdentificacion: "3101999888",
        consecutivo: "00100001010000000777",
        total: "125000",
      })
    );
    assert(encontrada === uno.id, "la encuentra por proveedor, número y monto", encontrada);

    const conciliada = await conAlcanceTenant(tenantId, (db) =>
      conciliarDigitadaConXml(db, tenantId, uno.id, xmlDe(CLAVE), persona)
    );
    assert(conciliada.conciliada, "se concilia");
    const despues = await pool.query<{
      clave: string | null;
      digitado: boolean;
      conciliado_en: Date | null;
      xml_recibido: Buffer | null;
    }>(
      `SELECT clave, digitado, conciliado_en, xml_recibido FROM fact_recibidos WHERE id = $1`,
      [uno.id]
    );
    assert(despues.rows[0].clave === CLAVE, "le entra la clave del XML", despues.rows[0].clave);
    assert(despues.rows[0].digitado === false, "y deja de ser digitada");
    assert(despues.rows[0].conciliado_en !== null, "con la fecha en que se concilió");
    assert(despues.rows[0].xml_recibido !== null, "y con el XML guardado");

    const sigueUna = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_recibidos WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(sigueUna.rows[0].n === "2", "NO se creó una segunda fila", sigueUna.rows[0].n);

    // Y NO SE CONCILIA DOS VECES.
    const otraVez = await conAlcanceTenant(tenantId, (db) =>
      conciliarDigitadaConXml(db, tenantId, uno.id, xmlDe(CLAVE), persona)
    );
    assert(!otraVez.conciliada, "conciliar dos veces no hace nada");

    // ===============================================================
    console.log("\n4. SIN PROVEEDOR NO SE GUARDA, Y SE DICE POR QUÉ");
    // ===============================================================
    let mensaje = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        registrarComprobanteDigitado(db, tenantId, emisor, {
          ...datos,
          emisorIdentificacion: "   ",
        })
      );
    } catch (e) {
      mensaje = (e as Error).message;
    }
    assert(
      mensaje.includes("proveedor"),
      "sin identificación del proveedor no entra, y el mensaje dice para qué hace falta",
      mensaje
    );

    // ===============================================================
    console.log("\n5. LA BANDEJA DISTINGUE UNA DIGITADA DE UNA CON XML");
    // ===============================================================
    //
    // Punto 6 de la cola del 16/12: la pantalla. Y esto es lo que la
    // pantalla necesita del backend para poder decirlo.
    //
    // NO ES COSMÉTICO, y por eso tiene su aserción: una digitada **no
    // tiene comprobante electrónico**, así que su IVA no es acreditable
    // hasta que llegue el XML. Mostrarla igual que una con XML deja que
    // alguien la dé por acreditable un mes entero. Hasta hoy
    // `listarRecibidos` no devolvía el dato: la bandeja no podía
    // distinguirlas ni queriendo.
    // `listarRecibidos` pasa a listar POR CLINICA (migracion 326): una
    // clinica sin emisor electronico tambien tiene facturas de proveedor.
    const bandeja = await conAlcanceTenant(tenantId, (db) => listarRecibidos(db, tenantId));
    const digitadas = bandeja.filter((r) => r.digitado);
    assert(
      digitadas.length > 0,
      "el listado devuelve `digitado`, que es lo que la bandeja marca en la fila",
      { total: bandeja.length, digitadas: digitadas.length }
    );
    assert(
      digitadas.every((r) => !r.clave || r.clave === ""),
      "y una digitada no trae clave: no se le inventa una de 50 caracteres",
      digitadas.map((r) => r.clave)
    );
    // LA CONCILIADA SE DISTINGUE DE LAS DOS: ya tiene su XML, así que su
    // IVA sí es acreditable, y la bandeja no puede seguir diciendo «sin
    // XML» después de haberlos unido.
    const conciliadas = bandeja.filter((r) => r.conciliadoEn !== null);
    assert(
      conciliadas.length > 0 && conciliadas.every((r) => !r.digitado),
      "la que ya se concilió deja de estar marcada como digitada y trae su fecha de unión",
      conciliadas.map((r) => ({ digitado: r.digitado, conciliadoEn: r.conciliadoEn }))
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
