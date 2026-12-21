// EL XML DE VETLINE, CONTRA UNA FACTURA REAL QUE HACIENDA ACEPTÓ.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_factura_contra_digitalvet.ts
//
// SIN --transpile-only. No toca la base: `armarXml` y `calcularComprobante`
// son funciones puras.
//
// ---------------------------------------------------------------------
// QUÉ SE COMPARA Y POR QUÉ ESTO VALE MÁS QUE EL XSD
// ---------------------------------------------------------------------
//
// El validador de esquema ya dice si el XML está bien formado. Lo que no
// dice es si **este emisor** le va a gustar a Hacienda: la factura 2377
// de Medicavet, emitida por Digital Vet el 11/12/2026, está ACEPTADA, y
// eso la convierte en la única referencia con prueba de qué pasa hoy.
//
// Se genera la misma factura desde Vetline —mismo emisor, mismo receptor,
// las mismas dos líneas— y se compara campo por campo.
//
// LO QUE NO PUEDE COINCIDIR, y por eso se excluye:
//
//   · `Clave` y `NumeroConsecutivo` — llevan el consecutivo de Digital
//     Vet y su código de seguridad al azar;
//   · `FechaEmision` — es la de aquel día;
//   · `ProveedorSistemas` — es la cédula de Grupo Argus, el proveedor de
//     Digital Vet. La nuestra es otra, y tiene que serlo;
//   · la firma.
//
// LOS MONTOS SE COMPARAN POR VALOR, NO POR TEXTO. Digital Vet escribe
// `28318.584` y Vetline `28318.58400`: es el mismo número y las dos
// formas son válidas para el XSD (hasta 5 decimales). Comparar el texto
// marcaría en rojo una diferencia que no existe.
import fs from "fs";
import path from "path";
import { armarXml, type EmisorXml } from "../facturacion/xml";
import { calcularComprobante } from "../facturacion/calculo";
import { baseSinIva, deMonto } from "../facturacion/decimal";
import type { DocumentoVenta } from "../facturacion/tipos";

const REFERENCIA = path.resolve(
  __dirname,
  "../../datos-locales/digitalvet/factura-muestra/factura-2377.xml"
);

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** El valor de un elemento, por su nombre. Sin biblioteca: es un XML plano. */
function valor(xml: string, etiqueta: string, desde = 0): string | null {
  const i = xml.indexOf(`<${etiqueta}>`, desde);
  if (i < 0) return null;
  const j = xml.indexOf(`</${etiqueta}>`, i);
  if (j < 0) return null;
  return xml.slice(i + etiqueta.length + 2, j);
}

/** Todos los bloques `<etiqueta>…</etiqueta>`. */
function bloques(xml: string, etiqueta: string): string[] {
  const salida: string[] = [];
  let desde = 0;
  for (;;) {
    const i = xml.indexOf(`<${etiqueta}>`, desde);
    if (i < 0) break;
    const j = xml.indexOf(`</${etiqueta}>`, i);
    if (j < 0) break;
    salida.push(xml.slice(i, j + etiqueta.length + 3));
    desde = j + 1;
  }
  return salida;
}

/** Dos montos son el mismo si son el mismo número. */
function mismoMonto(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  return Number(a) === Number(b);
}

// ---------------------------------------------------------------------
// EL EMISOR, tal como está configurado en Digital Vet
// ---------------------------------------------------------------------
const EMISOR: EmisorXml = {
  nombre: "VEL ALFA S.A",
  tipoIdentificacion: "02",
  numeroIdentificacion: "3101771720",
  nombreComercial: "VEL ALFA S.A",
  // SEIS CARACTERES CON UN PUNTO ADENTRO. Es el caso que la base
  // rechazaba hasta la migración 308.
  codigoActividadEconomica: "7500.0",
  ubicacionProvincia: "3",
  ubicacionCanton: "03",
  ubicacionDistrito: "01",
  ubicacionOtrasSenas: "Tres Rios Plaza Altamira Local 8",
  telefonoCodigoPais: "506",
  telefonoNumero: "47023220",
  correo: "medicavetcr@gmail.com",
  // La nuestra, no la de Grupo Argus. Es uno de los campos excluidos.
  proveedorSistemas: "3101771720",
};

function main() {
  if (!fs.existsSync(REFERENCIA)) {
    console.log(
      `[FALLO] no está la factura de referencia en ${REFERENCIA}.\n` +
        `        Vive en datos-locales/, que no va al repositorio: hay que bajarla de nuevo.`
    );
    process.exit(1);
  }
  const dv = fs.readFileSync(REFERENCIA, "utf8");

  // -----------------------------------------------------------------
  console.log("\n1. ₡32 000 CON IVA ADENTRO DAN 28318.584");
  // -----------------------------------------------------------------
  // Es el número que trae la factura aceptada. Si Vetline diera otro, el
  // total impreso y el declarado no cuadrarían.
  const base32 = baseSinIva(32000, 13);
  assert(
    Number(deMonto(base32)) === 28318.584,
    "el precio de mostrador pasado a base imponible da lo mismo que Digital Vet",
    deMonto(base32)
  );
  const base16 = baseSinIva(16000, 13);
  assert(
    Number(deMonto(base16)) === 14159.292,
    "y la segunda línea también (₡16 000 → 14159.292)",
    deMonto(base16)
  );

  // -----------------------------------------------------------------
  console.log("\n2. LA MISMA FACTURA, GENERADA POR VETLINE");
  // -----------------------------------------------------------------
  const documento: DocumentoVenta = {
    tipoComprobante: "01",
    codigoActividad: "7500.0",
    condicionVenta: "01",
    plazoCreditoDias: 1,
    receptor: {
      nombre: "MIGUEL FRANCISCO VELASQUEZ ABARCA",
      identificacion: { tipo: "01", numero: "302980902" },
      correo: "vamzz@hotmail.com",
    },
    lineas: [
      {
        codigoCabys: "2331100000100",
        codigoComercial: { tipo: "04", codigo: "954" },
        cantidad: 1,
        unidadMedida: "Unid",
        detalle: "1ST CHOICE DOG HYPO 11 KG",
        precioUnitario: deMonto(base32),
        // SIN `tarifa`: el 13 % sale del CODIGO. `calcularComprobante`
        // resuelve el porcentaje con `TARIFAS_IVA` del catalogo en codigo
        // (Nota 8.1), y pasarlo a mano seria tener el 13 en dos lugares.
        impuestos: [{ codigo: "01", codigoTarifaIva: "08" }],
      },
      {
        codigoCabys: "2331100000200",
        codigoComercial: { tipo: "04", codigo: "1460" },
        cantidad: 1,
        unidadMedida: "Unid",
        detalle: "Oprurix Biomont 16 mg",
        precioUnitario: deMonto(base16),
        // SIN `tarifa`: el 13 % sale del CODIGO. `calcularComprobante`
        // resuelve el porcentaje con `TARIFAS_IVA` del catalogo en codigo
        // (Nota 8.1), y pasarlo a mano seria tener el 13 en dos lugares.
        impuestos: [{ codigo: "01", codigoTarifaIva: "08" }],
      },
    ],
    mediosPago: [{ codigo: "02" }],
  };

  const calculo = calcularComprobante(documento);
  const mio = armarXml({
    clave: valor(dv, "Clave")!,
    consecutivo: valor(dv, "NumeroConsecutivo")!,
    tipoComprobante: "01",
    fechaEmision: new Date("2026-12-11T17:23:16-06:00"),
    emisor: EMISOR,
    documento,
    calculo,
  });

  // -----------------------------------------------------------------
  console.log("\n3. EL EMISOR, CAMPO POR CAMPO");
  // -----------------------------------------------------------------
  for (const campo of [
    "CodigoActividadEmisor",
    "CondicionVenta",
    "PlazoCredito",
  ]) {
    assert(valor(mio, campo) === valor(dv, campo), `${campo} coincide`, [
      valor(mio, campo),
      valor(dv, campo),
    ]);
  }
  const emisorMio = bloques(mio, "Emisor")[0] ?? "";
  const emisorDv = bloques(dv, "Emisor")[0] ?? "";
  for (const campo of [
    "Nombre",
    "NombreComercial",
    "Provincia",
    "Canton",
    "Distrito",
    "OtrasSenas",
    "CodigoPais",
    "NumTelefono",
    "CorreoElectronico",
  ]) {
    assert(
      valor(emisorMio, campo) === valor(emisorDv, campo),
      `Emisor/${campo} coincide`,
      [valor(emisorMio, campo), valor(emisorDv, campo)]
    );
  }

  // -----------------------------------------------------------------
  console.log("\n4. EL RECEPTOR");
  // -----------------------------------------------------------------
  const recMio = bloques(mio, "Receptor")[0] ?? "";
  const recDv = bloques(dv, "Receptor")[0] ?? "";
  for (const campo of ["Nombre", "Tipo", "Numero", "CorreoElectronico"]) {
    assert(valor(recMio, campo) === valor(recDv, campo), `Receptor/${campo} coincide`, [
      valor(recMio, campo),
      valor(recDv, campo),
    ]);
  }
  // LA UBICACIÓN DEL RECEPTOR, SOLO SI ES REAL. Digital Vet manda
  // «Provincia 1, Cantón 01, Distrito 01, OtrasSenas: no tiene», que es
  // una dirección inventada para llenar el campo. El XSD la tiene como
  // opcional, así que Vetline no la manda cuando no la sabe: escribir
  // «no tiene» en la dirección de un cliente es declararle a Hacienda un
  // dato falso.
  assert(
    valor(recMio, "Ubicacion") === null,
    "y sin Ubicación inventada: Digital Vet mandaba «no tiene» y acá no va",
    valor(recDv, "OtrasSenas")
  );

  // -----------------------------------------------------------------
  console.log("\n5. LAS DOS LÍNEAS");
  // -----------------------------------------------------------------
  const lineasMias = bloques(mio, "LineaDetalle");
  const lineasDv = bloques(dv, "LineaDetalle");
  assert(lineasMias.length === lineasDv.length, "misma cantidad de líneas", [
    lineasMias.length,
    lineasDv.length,
  ]);
  for (let i = 0; i < lineasDv.length; i += 1) {
    const a = lineasMias[i] ?? "";
    const b = lineasDv[i];
    for (const campo of ["NumeroLinea", "CodigoCABYS", "UnidadMedida", "Detalle"]) {
      assert(valor(a, campo) === valor(b, campo), `línea ${i + 1}: ${campo}`, [
        valor(a, campo),
        valor(b, campo),
      ]);
    }
    // LA CANTIDAD ES UN NÚMERO, no un texto: Digital Vet escribe «1» y
    // Vetline «1.00000». Mi primera versión la comparaba como texto y la
    // marcaba en rojo.
    assert(mismoMonto(valor(a, "Cantidad"), valor(b, "Cantidad")), `línea ${i + 1}: Cantidad`, [
      valor(a, "Cantidad"),
      valor(b, "Cantidad"),
    ]);
    // El código comercial tipo 04 es el Id de Digital Vet: es lo que
    // permite reconocer el producto entre los dos sistemas.
    const ccA = bloques(a, "CodigoComercial")[0] ?? "";
    const ccB = bloques(b, "CodigoComercial")[0] ?? "";
    assert(
      valor(ccA, "Tipo") === valor(ccB, "Tipo") && valor(ccA, "Codigo") === valor(ccB, "Codigo"),
      `línea ${i + 1}: código comercial tipo 04 con el Id de Digital Vet`,
      [valor(ccA, "Codigo"), valor(ccB, "Codigo")]
    );
    for (const campo of [
      "PrecioUnitario",
      "MontoTotal",
      "SubTotal",
      "BaseImponible",
      "ImpuestoNeto",
      "MontoTotalLinea",
    ]) {
      assert(mismoMonto(valor(a, campo), valor(b, campo)), `línea ${i + 1}: ${campo}`, [
        valor(a, campo),
        valor(b, campo),
      ]);
    }
    const impA = bloques(a, "Impuesto")[0] ?? "";
    const impB = bloques(b, "Impuesto")[0] ?? "";
    assert(
      valor(impA, "Codigo") === valor(impB, "Codigo") &&
        valor(impA, "CodigoTarifaIVA") === valor(impB, "CodigoTarifaIVA") &&
        Number(valor(impA, "Tarifa")) === Number(valor(impB, "Tarifa")) &&
        mismoMonto(valor(impA, "Monto"), valor(impB, "Monto")),
      `línea ${i + 1}: impuesto 01 / tarifa 08 / 13 % y su monto`,
      [valor(impA, "CodigoTarifaIVA"), valor(impA, "Monto"), valor(impB, "Monto")]
    );
  }

  // -----------------------------------------------------------------
  console.log("\n6. EL RESUMEN Y EL TOTAL IMPRESO");
  // -----------------------------------------------------------------
  const resMio = bloques(mio, "ResumenFactura")[0] ?? "";
  const resDv = bloques(dv, "ResumenFactura")[0] ?? "";
  // LA MONEDA ES UN CÓDIGO, no un monto: `Number("CRC")` es NaN y NaN no
  // es igual a NaN, así que compararla con `mismoMonto` la marcaba en
  // rojo con los dos valores iguales al lado. Fue mi error y lo encontró
  // esta misma corrida.
  assert(valor(resMio, "CodigoMoneda") === valor(resDv, "CodigoMoneda"), "Resumen/CodigoMoneda", [
    valor(resMio, "CodigoMoneda"),
    valor(resDv, "CodigoMoneda"),
  ]);
  for (const campo of [
    "TipoCambio",
    "TotalMercanciasGravadas",
    "TotalGravado",
    "TotalVenta",
    "TotalVentaNeta",
    "TotalImpuesto",
    "TotalComprobante",
  ]) {
    assert(mismoMonto(valor(resMio, campo), valor(resDv, campo)), `Resumen/${campo}`, [
      valor(resMio, campo),
      valor(resDv, campo),
    ]);
  }

  // LOS TOTALES EN CERO: DIFERENCIA DE FORMA, DECLARADA.
  //
  // Digital Vet los escribe con «0» y Vetline los OMITE. El XSD los
  // declara `minOccurs="0"` en los cinco casos
  // (`FacturaElectronica_V4.4.xsd`), así que omitir un cero es válido y
  // no es motivo de rechazo. Se deja asentado acá en vez de «corregirlo»:
  // el día que Hacienda cambie de criterio, esta aserción dice dónde
  // mirar.
  for (const campo of [
    "TotalServGravados",
    "TotalExento",
    "TotalDescuentos",
    "TotalOtrosCargos",
  ]) {
    const mio2 = valor(resMio, campo);
    const dv2 = valor(resDv, campo);
    assert(
      mio2 === null ? Number(dv2) === 0 : mismoMonto(mio2, dv2),
      `Resumen/${campo}: o coincide, o Vetline lo omite y en Digital Vet vale 0`,
      [mio2, dv2]
    );
  }
  const mpMio = bloques(resMio, "MedioPago")[0] ?? "";
  const mpDv = bloques(resDv, "MedioPago")[0] ?? "";
  assert(
    valor(mpMio, "TipoMedioPago") === valor(mpDv, "TipoMedioPago"),
    "el medio de pago es el mismo (02, tarjeta)",
    [valor(mpMio, "TipoMedioPago"), valor(mpDv, "TipoMedioPago")]
  );
  // `TotalMedioPago` TAMBIÉN es `minOccurs="0"`. Vetline lo omite cuando
  // hay un solo medio de pago --no hay nada que repartir, el total del
  // comprobante ya lo dice-- y Digital Vet lo escribe igual. Con dos o
  // más medios sí hace falta, y ahí el motor lo escribe.
  const totalMp = valor(mpMio, "TotalMedioPago");
  assert(
    totalMp === null || mismoMonto(totalMp, valor(mpDv, "TotalMedioPago")),
    "y su monto: o coincide, o se omite porque hay un solo medio de pago",
    [totalMp, valor(mpDv, "TotalMedioPago")]
  );
  // EL TOTAL CUADRA CON EL PAPEL: 47999.99988 redondeado al colón da
  // 48 000, que es lo que dice el PDF y lo que pagó el cliente.
  assert(
    Math.round(Number(valor(resMio, "TotalComprobante"))) === 48000,
    "y redondeado al colón da los ₡48 000 impresos en el tiquete",
    valor(resMio, "TotalComprobante")
  );

  // -----------------------------------------------------------------
  console.log("\n7. EL DESGLOSE DEL IMPUESTO");
  // -----------------------------------------------------------------
  const desMio = bloques(resMio, "TotalDesgloseImpuesto")[0] ?? "";
  const desDv = bloques(resDv, "TotalDesgloseImpuesto")[0] ?? "";
  assert(
    valor(desMio, "Codigo") === valor(desDv, "Codigo") &&
      valor(desMio, "CodigoTarifaIVA") === valor(desDv, "CodigoTarifaIVA") &&
      mismoMonto(valor(desMio, "TotalMontoImpuesto"), valor(desDv, "TotalMontoImpuesto")),
    "el desglose por tarifa coincide",
    [valor(desMio, "CodigoTarifaIVA"), valor(desMio, "TotalMontoImpuesto")]
  );

  console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main();
