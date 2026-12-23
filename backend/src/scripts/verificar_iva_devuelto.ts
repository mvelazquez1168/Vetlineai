// DEVOLUCIÓN DEL IVA EN SERVICIOS DE SALUD PAGADOS CON TARJETA
// Ley 9635 art. 11 y Reglamento del IVA art. 39 — 23 de diciembre de 2026
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_iva_devuelto.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE EXIGE
// ---------------------------------------------------------------------
//
//   1. una línea al 4 % pagada con TARJETA documenta su IVA y no se lo
//      cobra: el total baja en ese monto y la cuenta queda saldada;
//   2. la misma línea en EFECTIVO no devuelve nada;
//   3. en pago MIXTO la devolución es proporcional a lo que puso la
//      tarjeta, y la clínica puede decidir otra cosa;
//   4. un producto al 13 % en la misma cuenta NO entra;
//   5. SINPE no devuelve por omisión, y sí cuando la clínica lo decide;
//   6. el comprobante lleva TotalIVADevuelto, **valida contra el XSD
//      oficial v4.4**, y sus medios de pago suman TotalComprobante --que
//      es lo que Hacienda valida, y lo que haría rechazar el comprobante
//      si la devolución no se restara del medio con tarjeta--;
//   7. el tiquete lo trae y el cierre de caja lo ve aparte del esperado;
//   8. reimprimir un tiquete da el mismo número aunque la política haya
//      cambiado después.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPolitica, olvidarPoliticas } from "../clinica/politicas";
import { abrirCuenta, agregarCargo, totalDeCuenta } from "../ventas/cuentas";
import { abrirSesion } from "../ventas/caja";
import { cobrar, datosDeTiquete } from "../ventas/cobros";
import { devolucionDeLaCuenta } from "../ventas/devolucionIva";
import { calcularComprobante } from "../facturacion/calculo";
import { DocumentoVenta } from "../facturacion/tipos";
import { validarContraXsd } from "../facturacion/validacionXsd";
import { EmisorXml, armarXml } from "../facturacion/xml";
import { deMonto } from "../facturacion/decimal";

const PREFIJO = "probe-iva-devuelto";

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
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

const EMISOR: EmisorXml = {
  nombre: "Clínica Veterinaria de Prueba Sociedad Anónima",
  tipoIdentificacion: "02",
  numeroIdentificacion: "3101123456",
  codigoActividadEconomica: "750000",
  ubicacionProvincia: "1",
  ubicacionCanton: "01",
  ubicacionDistrito: "01",
  ubicacionOtrasSenas: "200 metros norte de la iglesia",
  telefonoCodigoPais: "506",
  telefonoNumero: "22334455",
  correo: "facturacion@clinica-prueba.test",
  proveedorSistemas: "3101999999",
};

/** El documento del facturador, con los medios que se le pasen. */
function documento(medios: DocumentoVenta["mediosPago"]): DocumentoVenta {
  return {
    tipoComprobante: "01",
    condicionVenta: "01",
    receptor: {
      nombre: "Ana María Rodríguez Jiménez",
      identificacion: { tipo: "01", numero: "112345678" },
      correo: "ana.rodriguez@correo-prueba.test",
    },
    lineas: [
      {
        codigoCabys: "8690100000000",
        cantidad: 1,
        unidadMedida: "Sp",
        detalle: "Consulta veterinaria",
        precioUnitario: 50000,
        impuestos: [{ codigo: "01", codigoTarifaIva: "04" }],
      },
    ],
    mediosPago: medios,
  };
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_iva_devuelto");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["inventario", "ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  const persona = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico,
                             password_hash)
       VALUES ($1,'Quien cobra',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    )
  ).rows[0].id;

  /** Una cuenta con la consulta al 4 %, y opcionalmente un alimento al 13 %. */
  const armarCuenta = async (conProductoAl13: boolean): Promise<{ cuentaId: string; sesionId: string }> =>
    conAlcanceTenant(tenantId, async (db) => {
      const existente = await db.query<{ id: string }>(
        `SELECT id FROM vta_cajas WHERE tenant_id = $1 LIMIT 1`,
        [tenantId]
      );
      // La caja exige bodega: de ahí descuenta lo que vende.
      const bodegaId = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
           VALUES ($1,'BOD1','Bodega',true,true)
           ON CONFLICT (tenant_id, codigo) DO UPDATE SET nombre = EXCLUDED.nombre
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const cajaId =
        existente.rows[0]?.id ??
        (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, activo)
             VALUES ($1,'Caja',$2,true) RETURNING id`,
            [tenantId, bodegaId]
          )
        ).rows[0].id;
      // SE REUSA LA SESIÓN ABIERTA si ya hay una: una caja no admite dos,
      // y las dos cuentas de este verificador son del mismo turno.
      const abierta = await db.query<{ id: string }>(
        `SELECT id FROM vta_sesiones_caja WHERE caja_id = $1 AND estado = 'abierta'`,
        [cajaId]
      );
      const sesion = abierta.rows[0]
        ? { id: abierta.rows[0].id }
        : await abrirSesion(db, tenantId, { cajaId, personaId: persona, fondoCrc: 0 });
      const cuenta = await abrirCuenta(db, tenantId, {});
      await agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        origen: "manual",
        descripcion: "Consulta veterinaria",
        cantidad: 1,
        precioUnitario: 50000,
        codigoTarifaIva: "04",
        personaId: persona,
      });
      if (conProductoAl13) {
        await agregarCargo(db, tenantId, {
          cuentaId: cuenta.id,
          origen: "manual",
          descripcion: "Alimento",
          cantidad: 1,
          precioUnitario: 10000,
          codigoTarifaIva: "08",
          personaId: persona,
        });
      }
      return { cuentaId: cuenta.id, sesionId: sesion.id };
    });

  // ------------------------------------------------------------------
  console.log("\n=== 1. La regla, sobre una cuenta con un servicio al 4 % ===");
  const a = await armarCuenta(false);

  const totalesA = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, a.cuentaId));
  igual(
    [totalesA.neto, totalesA.impuesto, totalesA.total],
    [50000, 2000, 52000],
    "la cuenta suma ₡50 000 más ₡2 000 de IVA al 4 %"
  );

  const conTarjeta = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [{ medio: "02", montoCrc: 52000 }])
  );
  igual(conTarjeta.totalCrc, 2000, "pagando todo con tarjeta se devuelven los ₡2 000");
  igual(conTarjeta.motivo, "completa", "y el motivo lo dice");

  const conEfectivo = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [{ medio: "01", montoCrc: 52000 }])
  );
  igual(
    [conEfectivo.totalCrc, conEfectivo.motivo],
    [0, "sin_medio_electronico"],
    "en efectivo no se devuelve nada, y el motivo lo dice"
  );

  const conSinpe = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [{ medio: "06", montoCrc: 52000 }])
  );
  igual(conSinpe.totalCrc, 0, "SINPE no devuelve por omisión: la ley nombra la tarjeta");

  // ------------------------------------------------------------------
  console.log("\n=== 2. Pago mixto ===");
  const mixto = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [
      { medio: "02", montoCrc: 26000 },
      { medio: "01", montoCrc: 26000 },
    ])
  );
  igual(
    [mixto.totalCrc, mixto.motivo],
    [1000, "proporcional"],
    "mitad y mitad devuelve la mitad del IVA"
  );

  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_en_pago_mixto", valor: "ninguna" })
  );
  olvidarPoliticas(tenantId);
  const mixtoSinNada = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [
      { medio: "02", montoCrc: 26000 },
      { medio: "01", montoCrc: 26000 },
    ])
  );
  igual(
    [mixtoSinNada.totalCrc, mixtoSinNada.motivo],
    [0, "mixto_sin_devolucion"],
    "con la política en «ninguna» el pago mixto no devuelve"
  );
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_en_pago_mixto", valor: "proporcional" })
  );
  olvidarPoliticas(tenantId);

  // ------------------------------------------------------------------
  console.log("\n=== 3. Solo las líneas al 4 % ===");
  const b = await armarCuenta(true);
  const totalesB = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, b.cuentaId));
  igual(
    [totalesB.neto, totalesB.impuesto],
    [60000, 3300],
    "con el alimento al 13 % la cuenta tiene ₡3 300 de IVA (2 000 más 1 300)"
  );
  const soloEl4 = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, b.cuentaId, [{ medio: "02", montoCrc: 63300 }])
  );
  igual(soloEl4.totalCrc, 2000, "se devuelven solo los ₡2 000 del 4 %, no los ₡1 300 del alimento");

  // ------------------------------------------------------------------
  console.log("\n=== 4. Las políticas de la clínica ===");
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_sinpe", valor: "true" })
  );
  olvidarPoliticas(tenantId);
  const sinpeSi = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [{ medio: "06", montoCrc: 52000 }])
  );
  igual(sinpeSi.totalCrc, 2000, "con la política encendida, SINPE devuelve");
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_sinpe", valor: "false" })
  );

  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_tarjeta", valor: "false" })
  );
  olvidarPoliticas(tenantId);
  const apagada = await conAlcanceTenant(tenantId, (db) =>
    devolucionDeLaCuenta(db, tenantId, a.cuentaId, [{ medio: "02", montoCrc: 52000 }])
  );
  igual(
    [apagada.totalCrc, apagada.motivo],
    [0, "politica_apagada"],
    "con el régimen apagado no se devuelve nada"
  );
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_tarjeta", valor: "true" })
  );
  olvidarPoliticas(tenantId);

  // ------------------------------------------------------------------
  console.log("\n=== 5. El cobro real ===");
  const cobro = await conAlcanceTenant(tenantId, (db) =>
    cobrar(db, tenantId, {
      cuentaId: a.cuentaId,
      sesionId: a.sesionId,
      medios: [{ medio: "02", monto: 50000, referencia: "AUT-123456" }],
      personaId: persona,
    })
  );
  igual(cobro.ivaDevuelto, 2000, "el cobro registra ₡2 000 de IVA devuelto");
  igual(cobro.total, 50000, "y cobra ₡50 000, no ₡52 000");

  const trasCobrar = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, a.cuentaId));
  igual(
    [trasCobrar.cobrado, trasCobrar.ivaDevuelto, trasCobrar.saldo],
    [50000, 2000, 0],
    "LA CUENTA QUEDA SALDADA: cobrado más devuelto es el total, y el saldo es cero"
  );

  const enLaBase = await pool.query<{ iva_devuelto: string }>(
    `SELECT iva_devuelto::text FROM vta_cobros WHERE id = $1`,
    [cobro.cobroId]
  );
  igual(enLaBase.rows[0].iva_devuelto, "2000.00", "y queda guardado en la fila del cobro");

  const tiquete = await conAlcanceTenant(tenantId, (db) => datosDeTiquete(db, cobro.cobroId));
  igual(tiquete.cobro.iva_devuelto, 2000, "el tiquete lo trae para imprimirlo");
  igual(
    tiquete.desgloseIva.find((d) => d.codigo === "04")?.impuesto,
    2000,
    "y el desglose sigue mostrando el IVA del 4 % entero: se documenta igual"
  );

  // REIMPRIMIR NO RECALCULA: se cambia la política y el tiquete de ayer
  // tiene que seguir diciendo lo mismo que el papel que se entregó.
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_tarjeta", valor: "false" })
  );
  olvidarPoliticas(tenantId);
  const reimpreso = await conAlcanceTenant(tenantId, (db) => datosDeTiquete(db, cobro.cobroId));
  igual(
    reimpreso.cobro.iva_devuelto,
    2000,
    "reimprimirlo después de apagar la política da el MISMO número"
  );
  await conAlcanceTenant(tenantId, (db) =>
    guardarPolitica(db, tenantId, { clave: "iva.devolucion_tarjeta", valor: "true" })
  );
  olvidarPoliticas(tenantId);

  // ------------------------------------------------------------------
  console.log("\n=== 6. El comprobante electrónico v4.4 ===");

  const soloTarjeta = calcularComprobante(documento([{ codigo: "02" }]));
  igual(
    deMonto(soloTarjeta.resumen.totalIvaDevuelto),
    "2000.00000",
    "el resumen declara ₡2 000 en TotalIVADevuelto"
  );
  igual(
    deMonto(soloTarjeta.resumen.totalComprobante),
    "50000.00000",
    "el TotalComprobante ya viene con la devolución restada"
  );
  igual(
    deMonto(soloTarjeta.resumen.totalImpuesto),
    "2000.00000",
    "y el impuesto declarado NO baja: se documenta entero, que es el punto"
  );

  const xml = armarXml({
    clave: "50625112600310112345600100001010000000001187654321",
    consecutivo: "00100001010000000001",
    tipoComprobante: "01",
    fechaEmision: new Date("2026-12-23T21:00:00Z"),
    emisor: EMISOR,
    documento: documento([{ codigo: "02" }]),
    calculo: soloTarjeta,
  });
  assert(
    xml.includes("<TotalIVADevuelto>2000.00000</TotalIVADevuelto>"),
    "el XML lleva el elemento TotalIVADevuelto con su monto"
  );
  const validacion = await validarContraXsd(xml, "01", { sinFirmar: true });
  assert(
    validacion.valido,
    "y VALIDA contra el XSD oficial v4.4",
    validacion.valido ? validacion.esquema : validacion.errores
  );

  // EL CASO QUE HARÍA RECHAZAR EL COMPROBANTE: con dos medios, Hacienda
  // valida que sumen el total. Si la devolución no se restara de la
  // tarjeta, sumarían 52 000 contra un total de 51 000.
  const mixtoCalc = calcularComprobante(
    documento([
      { codigo: "02", monto: 26000 },
      { codigo: "01", monto: 26000 },
    ])
  );
  igual(
    deMonto(mixtoCalc.resumen.totalIvaDevuelto),
    "1000.00000",
    "en mixto 50/50 el comprobante declara ₡1 000 devueltos"
  );
  const sumaMedios = (mixtoCalc.resumen.mediosPago ?? []).reduce(
    (acc, m) => acc + Number(m.monto ?? 0),
    0
  );
  igual(
    [sumaMedios, Number(deMonto(mixtoCalc.resumen.totalComprobante))],
    [51000, 51000],
    "los medios suman EXACTAMENTE el TotalComprobante, que es lo que Hacienda valida"
  );
  igual(
    (mixtoCalc.resumen.mediosPago ?? []).map((m) => `${m.codigo}:${m.monto}`),
    ["02:25000.00000", "01:26000.00000"],
    "y la devolución se resta de la TARJETA, no del efectivo"
  );

  const xmlMixto = armarXml({
    clave: "50625112600310112345600100001010000000002187654321",
    consecutivo: "00100001010000000002",
    tipoComprobante: "01",
    fechaEmision: new Date("2026-12-23T21:00:00Z"),
    emisor: EMISOR,
    documento: documento([
      { codigo: "02", monto: 26000 },
      { codigo: "01", monto: 26000 },
    ]),
    calculo: mixtoCalc,
  });
  const validacionMixto = await validarContraXsd(xmlMixto, "01", { sinFirmar: true });
  assert(
    validacionMixto.valido,
    "el comprobante del pago mixto también valida contra el XSD",
    validacionMixto.valido ? validacionMixto.esquema : validacionMixto.errores
  );

  const rep = calcularComprobante({
    ...documento([{ codigo: "02" }]),
    tipoComprobante: "10",
  });
  igual(
    deMonto(rep.resumen.totalIvaDevuelto),
    "0.00000",
    "un recibo electrónico de pago no declara IVA devuelto: la factura ya lo declaró"
  );

  // ------------------------------------------------------------------
  console.log("\n=== 7. El cierre de caja ===");
  const delTurno = await pool.query<{ devuelto: string; esperado: string }>(
    `SELECT COALESCE(sum(co.iva_devuelto), 0)::text AS devuelto,
            COALESCE((SELECT sum(cm.monto_crc)
                        FROM vta_cobro_medios cm
                        JOIN vta_cobros c2 ON c2.id = cm.cobro_id
                       WHERE c2.sesion_id = $1), 0)::text AS esperado
       FROM vta_cobros co
      WHERE co.sesion_id = $1 AND co.estado = 'aplicado'`,
    [a.sesionId]
  );
  igual(delTurno.rows[0].devuelto, "2000.00", "el turno acumula ₡2 000 de IVA devuelto");
  igual(
    delTurno.rows[0].esperado,
    "50000.00",
    "y el esperado del arqueo son ₡50 000: el datáfono cobró lo reducido, no ₡52 000"
  );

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
