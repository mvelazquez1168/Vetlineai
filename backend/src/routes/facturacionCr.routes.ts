import { NextFunction, Request, Response, Router } from "express";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { listaParaEmitir } from "../facturacion/listaParaEmitir";
import {
  AsignacionInvalida,
  asignarCabysAlCatalogo,
  itemsSinCabys,
} from "../facturacion/sinCabys";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { buscarCabys } from "../facturacion/buscarCabys";
import { emitir, intentarEnviar, leerEmisor } from "../facturacion/emision";
import {
  apagarEnvio,
  encenderEnvio,
  motivoDeBloqueo,
  MOTIVO_ENVIO_APAGADO,
} from "../facturacion/bloqueoEmision";
import { borrarBorrador, emitirBorrador, guardarBorrador } from "../facturacion/borradores";
import { calcularComprobante } from "../facturacion/calculo";
import { deMonto } from "../facturacion/decimal";
import { buscarPropietariosTolerante } from "../busquedaPropietarios";
import {
  EleccionReceptor,
  buscarReceptoresPosibles,
  crearPerfil,
  desligarDeCliente,
  editarPerfil,
  ligarACliente,
  listarPerfiles,
  perfilesDeCliente,
  resolverReceptor,
} from "../facturacion/perfilesFacturacion";
import { emitirNota } from "../facturacion/notas";
import { entregarComprobante, estadoLegible, pdfDeComprobante } from "../facturacion/entrega";
import { nombresArchivo } from "../facturacion/claveConsecutivo";
import {
  borrarCredenciales,
  guardarCredenciales,
  listarCredencialesPublicas,
} from "../facturacion/credenciales";
import {
  CODIGOS_DESCUENTO,
  CODIGOS_REFERENCIA,
  CONDICIONES_VENTA,
  MEDIOS_PAGO,
  TARIFAS_IVA,
  TIPOS_COMPROBANTE,
  TIPOS_IDENTIFICACION,
  UNIDADES_MEDIDA,
} from "../facturacion/catalogos";
import { DocumentoVenta } from "../facturacion/tipos";
import {
  recibirComprobante,
  emitirMensajeReceptor,
  listarRecibidos,
  guardarLineas,
  registrarComprobanteDigitado,
  digitadaQueConcilia,
  conciliarDigitadaConXml,
} from "../facturacion/recibidos";
import {
  lineasParaVincular,
  ordenesParaFactura,
  registrarCompraDesdeXml,
} from "../facturacion/compraDesdeXml";
import {
  bitacoraDeEnvios,
  escribirZip,
  xmlDelPeriodo,
} from "../facturacion/descargaMasiva";
import {
  actividadesDelEmisor,
  guardarReglaDeActividad,
  reglasDeActividad,
} from "../facturacion/actividades";

// ---------------------------------------------------------------------
// API del facturador electrónico. Todo bajo
// `requiereModulo("facturacion")`.
//
// El contrato del documento de venta —lo que caja, ventas y compras le
// mandan a `POST /comprobantes`— está documentado en
// `docs/facturacion/contrato-api.md`, para que no haya que leer este
// archivo para integrarse.
//
// Permisos: médico o administrador de la clínica para consultar y emitir;
// SOLO administrador para el emisor y las credenciales. Un médico no
// tiene por qué poder cambiar los datos fiscales de la clínica ni cargar
// su llave criptográfica.
// ---------------------------------------------------------------------
export const facturacionCrRouter = Router();

/**
 * La llave .p12 pesa unos pocos KB y el XML de un comprobante recibido,
 * decenas. 2 MB es holgado y evita que alguien suba un archivo enorme por
 * error. `memoryStorage` igual que el resto del backend.
 */
const subir = subidaEnMemoria({ limits: { fileSize: 2 * 1024 * 1024 } });

facturacionCrRouter.use(authenticate, withTenantClient);

facturacionCrRouter.use(soloPersonalDeLaClinica());

// =====================================================================
// LAS FACTURAS DE PROVEEDOR — FUERA DE LA PUERTA DEL MÓDULO
// =====================================================================
//
// ESTO VA ANTES DE `requiereModulo("facturacion")` A PROPÓSITO, y es
// el defecto 3 del 20/12: **registrar lo que uno le compra a un
// proveedor no es emitir comprobantes electrónicos.**
//
// Medicavet tiene el módulo de facturación apagado hasta enero, así que
// hasta hoy toda esta familia devolvía 403: la clínica no podía
// registrar ni una factura de proveedor, ni meter esa compra al
// inventario, ni actualizar el costo de un producto. Es el mismo motivo
// por el que `GET /clientes?q=` tuvo que salir de acá en diciembre.
//
// Lo que SÍ sigue detrás de la puerta: subir el XML, el mensaje receptor
// y la conciliación. Esos son comprobantes electrónicos de verdad y
// necesitan el emisor configurado.
//
// El permiso es `inventario.comprar` --«Recibir compras y órdenes»-- y no
// `facturacion.configurar`: quien digita la factura del proveedor es
// quien recibe la mercadería, no quien configura la llave criptográfica.

facturacionCrRouter.get(
  "/recibidos",
  exigirPermiso("inventario.ver"),
  async (req, res) => {
    try {
      res.json({ recibidos: await listarRecibidos(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      console.error("GET /facturación/recibidos", err);
      res.status(500).json({ error: "Error al listar las facturas de proveedor." });
    }
  }
);

// LA FACTURA DE PROVEEDOR QUE SE DIGITA A MANO (Miguel, 15/12 21:53),
// ahora CON SU DETALLE (defecto 3 del 20/12): sin líneas, el total y el
// IVA los tecleaba una persona y el inventario no se movía nunca.
facturacionCrRouter.post(
  "/recibidos/digitado",
  exigirPermiso("inventario.comprar"),
  async (req, res) => {
    const b = req.body ?? {};
    try {
      // EL EMISOR ES OPCIONAL. Una clínica que no emite comprobantes
      // electrónicos igual recibe facturas de sus proveedores: antes acá
      // había un 409 que la dejaba sin poder registrar nada.
      const emisor = await leerEmisor(req.db!, req.auth!.tenantId!).catch(() => null);
      const r = await registrarComprobanteDigitado(
        req.db!,
        req.auth!.tenantId!,
        emisor?.id ?? null,
        {
          emisorIdentificacion: b.emisorIdentificacion,
          emisorNombre: b.emisorNombre,
          tipoComprobante: b.tipoComprobante ?? null,
          consecutivo: b.consecutivo ?? null,
          fechaEmision: b.fechaEmision,
          moneda: b.moneda,
          lineas: Array.isArray(b.lineas) ? b.lineas : undefined,
          totalComprobante: b.totalComprobante,
          totalImpuesto: b.totalImpuesto,
        }
      );
      res.status(r.yaEstaba ? 200 : 201).json(r);
    } catch (err) {
      // El mensaje de `registrarComprobanteDigitado` dice QUÉ falta y por
      // qué hace falta, así que se muestra tal cual en vez de un 500 mudo.
      const mensaje = err instanceof Error ? err.message : "Error inesperado.";
      if (mensaje.startsWith("Una factura") || mensaje.startsWith("Cada línea") || mensaje.startsWith("La línea")) {
        return res.status(400).json({ error: mensaje });
      }
      console.error("POST /facturación/recibidos/digitado", err);
      res.status(500).json({ error: "Error al registrar la factura digitada." });
    }
  }
);

// EL DETALLE DE UNA FACTURA YA REGISTRADA, para corregirlo. Vuelve a
// calcular el total y el IVA: son derivados de las líneas, no un dato
// aparte.
facturacionCrRouter.put(
  "/recibidos/:id/lineas",
  exigirPermiso("inventario.comprar"),
  async (req, res) => {
    const b = req.body ?? {};
    if (!Array.isArray(b.lineas) || b.lineas.length === 0) {
      return res.status(400).json({ error: "Hay que mandar al menos una línea." });
    }
    try {
      const ya = await req.db!.query<{ compra_id: string | null }>(
        `SELECT compra_id FROM fact_recibidos WHERE id = $1`,
        [req.params.id]
      );
      if (ya.rows.length === 0) {
        return res.status(404).json({ error: "Esa factura no existe." });
      }
      // UNA COMPRA YA REGISTRADA NO SE REESCRIBE. Con esas líneas se movió
      // el inventario: cambiarlas dejaría el stock diciendo una cosa y la
      // factura otra.
      if (ya.rows[0].compra_id) {
        return res.status(409).json({
          error:
            "Esa factura ya entró al inventario: para cambiar el detalle hay que anular esa compra primero.",
        });
      }
      res.json(
        await guardarLineas(req.db!, req.auth!.tenantId!, req.params.id, b.lineas)
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "Error inesperado.";
      if (mensaje.startsWith("Cada línea") || mensaje.startsWith("La línea")) {
        return res.status(400).json({ error: mensaje });
      }
      console.error("PUT /facturación/recibidos/:id/lineas", err);
      res.status(500).json({ error: "Error al guardar el detalle de la factura." });
    }
  }
);

facturacionCrRouter.get(
  "/recibidos/:id/lineas",
  exigirPermiso("inventario.ver"),
  async (req, res) => {
    try {
      res.json(await lineasParaVincular(req.db!, req.params.id));
    } catch (err) {
      console.error("GET /facturación/recibidos/:id/lineas", err);
      res.status(400).json({
        error: err instanceof Error ? err.message : "Error al leer las líneas del comprobante.",
      });
    }
  }
);

// A QUÉ ORDEN SE PUEDE LIGAR ESTA FACTURA. Se consulta antes de
// registrar: si la mercadería ya entró al recibir una orden, registrar
// la factura sin ligarla la haría entrar dos veces.
facturacionCrRouter.get(
  "/recibidos/ordenes-del-proveedor/:proveedorId",
  exigirPermiso("inventario.ver"),
  async (req, res) => {
    try {
      res.json({
        ordenes: await ordenesParaFactura(req.db!, req.auth!.tenantId!, req.params.proveedorId),
      });
    } catch (err) {
      console.error("GET /facturación/recibidos/ordenes-del-proveedor/:proveedorId", err);
      res.status(400).json({
        error: err instanceof Error ? err.message : "Error al leer las órdenes del proveedor.",
      });
    }
  }
);

facturacionCrRouter.post(
  "/recibidos/:id/registrar-compra",
  exigirPermiso("inventario.comprar"),
  async (req, res) => {
    try {
      const b = req.body ?? {};
      if (!b.proveedorId || !b.bodegaId) {
        return res.status(400).json({
          error: "Hay que decir de qué proveedor es y a qué bodega entra.",
        });
      }
      res.json(
        await registrarCompraDesdeXml(req.db!, req.auth!.tenantId!, req.params.id, {
          proveedorId: b.proveedorId,
          bodegaId: b.bodegaId,
          vinculos: b.vinculos ?? [],
          ordenId: b.ordenId ?? null,
          personaId: req.auth!.userId,
        })
      );
    } catch (err) {
      console.error("POST /facturación/recibidos/:id/registrar-compra", err);
      res.status(400).json({
        error: err instanceof Error ? err.message : "Error al registrar la compra.",
      });
    }
  }
);

facturacionCrRouter.use(requiereModulo("facturacion"));

/**
 * Solo administrador de la clínica. Un médico puede consultar y emitir;
 * los datos fiscales y la llave criptográfica son de la administración.
 */
// =====================================================================
// CATÁLOGOS — lo que la pantalla de emisión manual necesita para armar
// sus selectores. Sin tenant: son catálogos de la plataforma.
// =====================================================================
facturacionCrRouter.get("/catalogos", async (_req, res) => {
  res.json({
    tiposComprobante: TIPOS_COMPROBANTE.filter((t) => t.esComprobante && t.codigo !== "08" && t.codigo !== "09").map(
      (t) => ({ codigo: t.codigo, nombre: t.nombre })
    ),
    tiposIdentificacion: TIPOS_IDENTIFICACION.map((t) => ({ codigo: t.codigo, nombre: t.nombre })),
    condicionesVenta: CONDICIONES_VENTA.filter((c) => !c.soloEnRep).map((c) => ({
      codigo: c.codigo,
      nombre: c.nombre,
      exigeDetalle: c.exigeDetalle ?? false,
    })),
    mediosPago: MEDIOS_PAGO.map((m) => ({
      codigo: m.codigo,
      nombre: m.nombre,
      exigeDetalle: m.exigeDetalle ?? false,
    })),
    // Solo las tarifas que se pueden usar al EMITIR: los transitorios
    // (05, 06, 07) son exclusivos de notas, y ofrecerlos en una factura
    // produciría un rechazo.
    tarifasIva: TARIFAS_IVA.filter((t) => !t.soloEnNotas).map((t) => ({
      codigo: t.codigo,
      nombre: t.nombre,
      tarifa: t.tarifa,
    })),
    unidadesMedida: UNIDADES_MEDIDA,
    codigosDescuento: CODIGOS_DESCUENTO.map((c) => ({
      codigo: c.codigo,
      nombre: c.nombre,
      exigeDetalle: c.exigeDetalle ?? false,
    })),
    codigosReferencia: CODIGOS_REFERENCIA.filter((c) => !c.soloEnRep).map((c) => ({
      codigo: c.codigo,
      nombre: c.nombre,
    })),
  });
});

/**
 * Búsqueda de CABYS por código o descripción, para la pantalla de
 * emisión manual.
 *
 * LA CONSULTA YA NO VIVE ACÁ: está en `facturacion/buscarCabys.ts`,
 * porque desde el punto 9 de la cola la usan tres pantallas más —el
 * editor de servicios, el de productos y la cola «Servicios sin CABYS»—
 * y **dos de ellas corren con el módulo de facturación apagado**. Esta
 * ruta queda como la puerta de la emisión manual; la de la clínica
 * (`GET /clinica/cabys`) es la misma función sin el módulo.
 */
facturacionCrRouter.get("/cabys", async (req, res) => {
  try {
    res.json(await buscarCabys(req.db!, String(req.query.q ?? "")));
  } catch (err) {
    console.error("GET /facturación/cabys", err);
    res.status(500).json({ error: "Error al buscar en el catálogo CABYS." });
  }
});

/**
 * La codificación oficial de ubicación, un nivel por vez.
 *
 * UN SOLO ENDPOINT y no cuatro: los cuatro niveles son la misma
 * pregunta ("qué hay debajo de esto") y el nivel se deduce de lo que
 * venga en la query. Con cuatro rutas habría cuatro contratos que
 * mantener sincronizados para devolver siempre `{ código, nombre }`.
 *
 * Sin `provincia` devuelve las provincias; con `provincia`, sus
 * cantones; con `provincia` y `canton`, sus distritos; con los tres,
 * sus barrios.
 */
facturacionCrRouter.get("/ubicacion", async (req, res) => {
  const provincia = String(req.query.provincia ?? "").trim();
  const canton = String(req.query.canton ?? "").trim();
  const distrito = String(req.query.distrito ?? "").trim();

  try {
    let nivel: string;
    let filas;
    if (!provincia) {
      nivel = "provincia";
      filas = await req.db!.query(
        `SELECT codigo, nombre FROM fact_cat_provincia ORDER BY codigo`
      );
    } else if (!canton) {
      nivel = "canton";
      filas = await req.db!.query(
        `SELECT codigo, nombre FROM fact_cat_canton WHERE provincia = $1 ORDER BY codigo`,
        [provincia]
      );
    } else if (!distrito) {
      nivel = "distrito";
      filas = await req.db!.query(
        `SELECT codigo, nombre FROM fact_cat_distrito
          WHERE provincia = $1 AND canton = $2 ORDER BY codigo`,
        [provincia, canton]
      );
    } else {
      nivel = "barrio";
      filas = await req.db!.query(
        `SELECT codigo, nombre FROM fact_cat_barrio
          WHERE provincia = $1 AND canton = $2 AND distrito = $3 ORDER BY nombre`,
        [provincia, canton, distrito]
      );
    }

    // `catalogoVacio` se informa igual que en /cabys: la pantalla tiene
    // que poder decir "esto no está cargado en el servidor" en vez de
    // mostrar un selector vacío que parece un error de la clínica.
    const hay = await req.db!.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM fact_cat_provincia"
    );
    res.json({
      nivel,
      resultados: filas.rows,
      catalogoVacio: hay.rows[0].n === "0",
    });
  } catch (err) {
    console.error("GET /facturación/ubicacion", err);
    res.status(500).json({ error: "Error al leer la codificación de ubicación." });
  }
});

// =====================================================================
// EMISOR Y CREDENCIALES
// =====================================================================
facturacionCrRouter.get("/emisor", async (req, res) => {
  try {
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!).catch(() => null);
    if (!emisor) return res.json({ emisor: null, credenciales: [] });
    const credenciales = await listarCredencialesPublicas(req.db!, emisor.id);
    res.json({ emisor, credenciales });
  } catch (err) {
    console.error("GET /facturación/emisor", err);
    res.status(500).json({ error: "Error al leer el emisor." });
  }
});

facturacionCrRouter.put("/emisor", exigirPermiso("facturacion.configurar"), async (req, res) => {
  const b = req.body ?? {};
  const requeridos = [
    "tipoIdentificacion",
    "numeroIdentificacion",
    "nombre",
    "codigoActividadEconomica",
    "ubicacionProvincia",
    "ubicacionCanton",
    "ubicacionDistrito",
    "ubicacionOtrasSenas",
    "correo",
  ];
  const faltan = requeridos.filter((c) => !b[c]);
  if (faltan.length > 0) {
    return res.status(400).json({
      error: `Faltan datos fiscales obligatorios: ${faltan.join(", ")}.`,
      faltan,
    });
  }

  try {
    const r = await req.db!.query(
      `INSERT INTO fact_emisores (
         tenant_id, tipo_identificacion, numero_identificacion, nombre, nombre_comercial,
         codigo_actividad_economica, registro_fiscal_8707,
         ubicacion_provincia, ubicacion_canton, ubicacion_distrito, ubicacion_barrio,
         ubicacion_otras_senas, telefono_codigo_pais, telefono_numero, correo,
         proveedor_sistemas, sucursal, terminal, ambiente_activo
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
                 COALESCE($17,'001'), COALESCE($18,'00001'), COALESCE($19,'pruebas'))
       ON CONFLICT (tenant_id) DO UPDATE SET
         tipo_identificacion = EXCLUDED.tipo_identificacion,
         numero_identificacion = EXCLUDED.numero_identificacion,
         nombre = EXCLUDED.nombre,
         nombre_comercial = EXCLUDED.nombre_comercial,
         codigo_actividad_economica = EXCLUDED.codigo_actividad_economica,
         registro_fiscal_8707 = EXCLUDED.registro_fiscal_8707,
         ubicacion_provincia = EXCLUDED.ubicacion_provincia,
         ubicacion_canton = EXCLUDED.ubicacion_canton,
         ubicacion_distrito = EXCLUDED.ubicacion_distrito,
         ubicacion_barrio = EXCLUDED.ubicacion_barrio,
         ubicacion_otras_senas = EXCLUDED.ubicacion_otras_senas,
         telefono_codigo_pais = EXCLUDED.telefono_codigo_pais,
         telefono_numero = EXCLUDED.telefono_numero,
         correo = EXCLUDED.correo,
         sucursal = EXCLUDED.sucursal,
         terminal = EXCLUDED.terminal,
         ambiente_activo = EXCLUDED.ambiente_activo,
         actualizado_en = now()
       RETURNING id`,
      [
        req.auth!.tenantId,
        b.tipoIdentificacion,
        b.numeroIdentificacion,
        b.nombre,
        b.nombreComercial ?? null,
        b.codigoActividadEconomica,
        b.registroFiscal8707 ?? null,
        b.ubicacionProvincia,
        b.ubicacionCanton,
        b.ubicacionDistrito,
        b.ubicacionBarrio ?? null,
        b.ubicacionOtrasSenas,
        b.telefonoCodigoPais ?? null,
        b.telefonoNumero ?? null,
        b.correo,
        // El proveedor de sistemas NO se recibe del cliente: es el mismo
        // para todos los emisores y lo pone el servidor desde su
        // configuración. Recibirlo dejaría que una clínica declare a otro
        // como proveedor del software.
        proveedorSistemasConfigurado(),
        b.sucursal ?? null,
        b.terminal ?? null,
        b.ambienteActivo ?? null,
      ]
    );
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
    res.json({ emisor, id: r.rows[0].id });
  } catch (err) {
    console.error("PUT /facturación/emisor", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

function proveedorSistemasConfigurado(): string {
  // Importado perezosamente para que este archivo no dependa del orden de
  // carga de config.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { config } = require("../config") as typeof import("../config");
  if (!config.feCrProveedorSistemas) {
    throw new Error(
      "FE_CR_PROVEEDOR_SISTEMAS no está configurada. Es la cédula del proveedor del sistema de facturación, obligatoria en cada comprobante (campo ProveedorSistemas del XSD v4.4)."
    );
  }
  return config.feCrProveedorSistemas;
}

facturacionCrRouter.put(
  "/emisor/credenciales",
  exigirPermiso("facturacion.configurar"),
  subir.single("llave"),
  async (req, res) => {
    const b = req.body ?? {};
    if (!["pruebas", "produccion"].includes(b.ambiente)) {
      return res.status(400).json({ error: "El ambiente tiene que ser 'pruebas' o 'produccion'." });
    }
    if (!b.usuarioApi || !b.passwordApi || !b.pinLlave) {
      return res
        .status(400)
        .json({ error: "Hacen falta el usuario y la contraseña de la API de Hacienda y el PIN de la llave." });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Hace falta el archivo de la llave criptográfica (.p12)." });
    }

    try {
      const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
      const { publica, infoCertificado } = await guardarCredenciales(req.db!, {
        tenantId: req.auth!.tenantId!,
        emisorId: emisor.id,
        ambiente: b.ambiente,
        usuarioApi: b.usuarioApi,
        passwordApi: b.passwordApi,
        llaveP12: req.file.buffer,
        pinLlave: b.pinLlave,
        llaveNombreArchivo: req.file.originalname,
      });
      // De `infoCertificado` se devuelve lo que sirve para confirmar que
      // se cargó la llave correcta. Nunca la llave ni el PIN.
      res.json({
        credencial: publica,
        certificado: {
          sujeto: infoCertificado.sujeto,
          emisor: infoCertificado.emisor,
          validoHasta: infoCertificado.validoHasta,
          bitsRsa: infoCertificado.bitsRsa,
        },
      });
    } catch (err) {
      console.error("PUT /facturación/emisor/credenciales", err);
      res.status(400).json({ error: mensajeDeError(err) });
    }
  }
);

facturacionCrRouter.delete("/emisor/credenciales/:ambiente", exigirPermiso("facturacion.configurar"), async (req, res) => {
  const ambiente = req.params.ambiente;
  if (ambiente !== "pruebas" && ambiente !== "produccion") {
    return res.status(400).json({ error: "El ambiente tiene que ser 'pruebas' o 'produccion'." });
  }
  try {
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
    const borrada = await borrarCredenciales(req.db!, emisor.id, ambiente);
    res.json({ borrada });
  } catch (err) {
    console.error("DELETE /facturacion/emisor/credenciales", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

// =====================================================================
// COMPROBANTES
// =====================================================================

/**
 * `POST /comprobantes/vista-previa` — los totales, calculados por el
 * MISMO motor que emite.
 *
 * Existe para que la pantalla no calcule por su cuenta. Un total
 * calculado en el navegador y otro en el servidor son dos
 * implementaciones de las reglas del Anexo —redondeo, base imponible,
 * descuentos, IVA por línea— y la única forma de que no difieran es que
 * haya una sola. La pantalla muestra lo que devuelve esto.
 *
 * No escribe nada y no consume consecutivo.
 */
facturacionCrRouter.post("/comprobantes/vista-previa", async (req, res) => {
  try {
    const calculo = calcularComprobante(req.body as DocumentoVenta);

    // `deMonto` en CADA monto, y no `res.json(calculo.resumen)` a secas:
    // el motor trabaja los montos como `bigint` escalado (ver
    // decimal.ts) y `JSON.stringify` no sabe serializar un BigInt —
    // tira "Do not know how to serialize a BigInt" y la pantalla
    // muestra ese texto donde iba el total. Es además la MISMA
    // conversión que se usa al guardar en la base, así que lo que ve la
    // pantalla es carácter por carácter lo que va a quedar guardado.
    const r = calculo.resumen;
    res.json({
      resumen: {
        totalGravado: deMonto(r.totalGravado),
        totalExento: deMonto(r.totalExento),
        totalExonerado: deMonto(r.totalExonerado),
        totalNoSujeto: deMonto(r.totalNoSujeto),
        totalVenta: deMonto(r.totalVenta),
        totalDescuentos: deMonto(r.totalDescuentos),
        totalVentaNeta: deMonto(r.totalVentaNeta),
        totalImpuesto: deMonto(r.totalImpuesto),
        totalOtrosCargos: deMonto(r.totalOtrosCargos),
        totalComprobante: deMonto(r.totalComprobante),
      },
      lineas: calculo.lineas.map((l) => ({
        numeroLinea: l.numeroLinea,
        subtotal: deMonto(l.subtotal),
        baseImponible: deMonto(l.baseImponible),
        impuestoNeto: deMonto(l.impuestoNeto),
        montoTotalLinea: deMonto(l.montoTotalLinea),
      })),
    });
  } catch (err) {
    // Un documento a medio llenar da error de cálculo, y eso es
    // ESPERABLE mientras alguien escribe: se responde 400 con el motivo
    // y la pantalla muestra el total en blanco, no un error rojo.
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * `GET /receptores?q=` — a nombre de quién se puede facturar.
 *
 * Busca en LAS DOS COSAS: los clientes de la clínica (`propietarios`) y
 * los perfiles de facturación (la empresa del dueño, una fundación, un
 * familiar). Antes buscaba solo entre los dueños, y eso hacía imposible
 * facturar a nombre de quien no es dueño de una mascota — que es
 * justamente el caso que la sección 3 bis del prompt 08 describe.
 *
 * La parte de clientes sigue siendo la MISMA búsqueda tolerante de la
 * búsqueda global (`busquedaPropietarios.ts`), no una copia.
 */
facturacionCrRouter.get("/receptores", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  try {
    const receptores = q
      ? await buscarReceptoresPosibles(req.db!, req.auth!.tenantId!, q, 10)
      : [];
    res.json({ receptores });
  } catch (err) {
    console.error("GET /facturación/receptores", err);
    res.status(500).json({ error: "Error al buscar a quién facturar." });
  }
});

// `GET /clientes?q=` SE ELIMINO. Vive en `GET /propietarios/buscar`,
// que no depende de ningun modulo.
//
// Estaba aca, detras de `requiereModulo("facturacion")`, y como ese
// modulo esta apagado hasta que Medicavet encienda Hacienda en enero,
// el buscador de cliente de los encargos, el cobro, la cuenta corriente
// y los paquetes devolvia 403 y se veia como «no hay nadie con ese
// nombre». De quien es la cuenta no es una pregunta de facturacion
// electronica, y por eso no podia vivir aca.

/**
 * `GET /clientes/:id/perfiles-facturación` — los perfiles de un
 * cliente, el predeterminado primero. Es lo que la caja propone cuando
 * la cuenta ya tiene dueño.
 */
facturacionCrRouter.get("/clientes/:id/perfiles-facturacion", async (req, res) => {
  try {
    res.json({ perfiles: await perfilesDeCliente(req.db!, req.params.id) });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

// =====================================================================
// PERFILES DE FACTURACIÓN (sección 3 bis del prompt 08)
// =====================================================================
facturacionCrRouter.get("/perfiles-facturacion", async (req, res) => {
  try {
    res.json({
      perfiles: await listarPerfiles(req.db!, req.auth!.tenantId!, {
        q: String(req.query.q ?? ""),
        soloActivos: req.query.soloActivos === "true",
      }),
    });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.get("/perfiles-facturacion/:id", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT * FROM fact_perfiles_facturacion WHERE id = $1`,
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "No existe ese perfil." });
    res.json({ perfil: r.rows[0] });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.post("/perfiles-facturacion", async (req, res) => {
  try {
    const r = await crearPerfil(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.put("/perfiles-facturacion/:id", async (req, res) => {
  try {
    await editarPerfil(req.db!, req.auth!.tenantId!, req.params.id, req.body ?? {});
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.post("/perfiles-facturacion/:id/clientes", async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.propietarioId) return res.status(400).json({ error: "Falta el cliente." });
    await ligarACliente(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      b.propietarioId,
      b.esPredeterminado === true
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.delete(
  "/perfiles-facturacion/:id/clientes/:propietarioId",
  async (req, res) => {
    try {
      await desligarDeCliente(req.db!, req.params.id, req.params.propietarioId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: mensajeDeError(err) });
    }
  }
);

/**
 * `POST /receptores` — registra un cliente nuevo desde la pantalla de
 * emisión, y queda guardado como cliente de la clínica.
 *
 * No crea nada aparte: inserta en `propietarios`, la misma tabla que
 * usa el expediente.
 */
facturacionCrRouter.post("/receptores", async (req, res) => {
  const b = req.body ?? {};
  if (!b.nombre || String(b.nombre).trim() === "") {
    return res.status(400).json({ error: "El cliente necesita un nombre." });
  }
  try {
    // El cliente manda el CÓDIGO de Hacienda ("01" cédula física, "02"
    // jurídica…), que es el que ya tiene en pantalla desde
    // `/catalogos`. El id de `tipos_identificacion` lo resuelve el
    // servidor: pedirle al navegador que conozca los UUID de un
    // catálogo interno sería acoplarlo a algo que no necesita saber.
    let tipoId: string | null = null;
    if (b.tipoIdentificacionCodigo) {
      const t = await req.db!.query<{ id: string }>(
        `SELECT ti.id FROM tipos_identificacion ti
           JOIN tenants te ON te.pais_codigo = ti.pais_codigo
          WHERE te.id = $1 AND ti.codigo = $2 AND ti.activo`,
        [req.auth!.tenantId, String(b.tipoIdentificacionCodigo)]
      );
      if (t.rows.length === 0) {
        return res.status(400).json({
          error: `El tipo de identificación "${b.tipoIdentificacionCodigo}" no está en el catálogo del país de la clínica.`,
        });
      }
      tipoId = t.rows[0].id;
    }

    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono, email,
                                 tipo_identificacion_id, numero_identificacion)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        req.auth!.tenantId,
        String(b.nombre).trim(),
        b.telefono ?? null,
        b.email ?? null,
        tipoId,
        b.numeroIdentificacion ?? null,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    console.error("POST /facturación/receptores", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

// =====================================================================
// BORRADORES
// =====================================================================

/** `POST /borradores` — guarda un comprobante sin emitirlo. */
facturacionCrRouter.post("/borradores", async (req, res) => {
  try {
    const r = await guardarBorrador(req.auth!.tenantId!, req.body as DocumentoVenta);
    res.status(201).json(r);
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

/** `PUT /borradores/:id` — reemplaza el contenido de un borrador. */
facturacionCrRouter.put("/borradores/:id", async (req, res) => {
  try {
    const r = await guardarBorrador(
      req.auth!.tenantId!,
      req.body as DocumentoVenta,
      req.params.id
    );
    res.json(r);
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

/** `DELETE /borradores/:id` — lo elimina. Solo si sigue siendo borrador. */
facturacionCrRouter.delete("/borradores/:id", async (req, res) => {
  try {
    await borrarBorrador(req.auth!.tenantId!, req.params.id);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

/**
 * `POST /borradores/:id/emitir` — recién acá el borrador consume su
 * consecutivo y pasa a existir para Hacienda.
 */
facturacionCrRouter.post("/borradores/:id/emitir", async (req, res) => {
  try {
    const resultado = await emitirBorrador(req.auth!.tenantId!, req.params.id);
    const entrega = await entregarComprobante(
      req.auth!.tenantId!,
      resultado.comprobanteId
    ).catch((err) => {
      console.error("POST /facturación/borradores/:id/emitir: falló la entrega", err);
      return { enviado: false, motivo: "No se pudo enviar el correo al receptor." };
    });
    res.status(201).json({ ...resultado, entrega });
  } catch (err) {
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

/**
 * `POST /comprobantes` — crea y emite desde un documento de venta.
 *
 * El cuerpo ES el documento de venta de `facturacion/tipos.ts`. Se pasa
 * tal cual al motor, que valida: esta ruta NO reimplementa las
 * validaciones del cálculo ni del XML, porque entonces habría dos reglas
 * para lo mismo y una se quedaría atrás.
 */
facturacionCrRouter.post("/comprobantes", async (req, res) => {
  const cuerpo = req.body as DocumentoVenta & { eleccionReceptor?: EleccionReceptor };
  try {
    // EL MISMO SELECTOR QUE LA CAJA. Si la pantalla manda una elección
    // (dueño, perfil guardado, existente o nuevo), la resuelve el punto
    // único; si manda el receptor armado, se usa tal cual —que es lo
    // que hacía antes— y así no se rompe ningún llamador.
    const documento: DocumentoVenta = cuerpo.eleccionReceptor
      ? await (async () => {
          const r = await resolverReceptor(
            req.db!,
            req.auth!.tenantId!,
            cuerpo.eleccionReceptor!
          );
          return {
            ...cuerpo,
            receptor: r.receptor,
            receptorPropietarioId: r.deudor?.tipo === "cliente" ? r.deudor.id : undefined,
            receptorPerfilId: r.perfilId,
          };
        })()
      : cuerpo;

    const resultado = await emitir(req.auth!.tenantId!, documento);

    // La entrega al receptor NO bloquea la respuesta ni la invalida: un
    // correo que rebota no deshace una emisión.
    let entrega: { enviado: boolean; motivo?: string } | undefined;
    if (!resultado.yaExistia && resultado.estado !== "borrador") {
      entrega = await entregarComprobante(req.auth!.tenantId!, resultado.comprobanteId).catch(
        (err) => {
          console.error("POST /facturación/comprobantes: falló la entrega por correo", err);
          return { enviado: false, motivo: "No se pudo enviar el correo al receptor." };
        }
      );
    }

    res.status(resultado.yaExistia ? 200 : 201).json({ ...resultado, entrega });
  } catch (err) {
    console.error("POST /facturación/comprobantes", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.get("/comprobantes", async (req, res) => {
  const { tipo, estado, desde, hasta, receptor } = req.query as Record<string, string | undefined>;
  const pagina = Math.max(1, Number(req.query.pagina ?? 1));
  const porPagina = Math.min(100, Math.max(1, Number(req.query.porPagina ?? 25)));

  try {
    const condiciones: string[] = ["c.tenant_id = $1"];
    const valores: unknown[] = [req.auth!.tenantId];
    const agregar = (sql: string, valor: unknown) => {
      valores.push(valor);
      condiciones.push(sql.replace("$?", `$${valores.length}`));
    };
    if (tipo) agregar("c.tipo_comprobante = $?", tipo);
    if (estado) agregar("c.estado = $?", estado);
    if (desde) agregar("c.fecha_emision >= $?", desde);
    if (hasta) agregar("c.fecha_emision < ($?::date + interval '1 day')", hasta);
    if (receptor) {
      // Por nombre o por identificación, sin que quien busca tenga que
      // saber cuál de los dos tiene a mano.
      valores.push(`%${receptor}%`);
      condiciones.push(
        `(inmutable_unaccent(c.receptor_nombre) ILIKE inmutable_unaccent($${valores.length})` +
          ` OR c.receptor_numero_identificacion ILIKE $${valores.length})`
      );
    }
    const where = condiciones.join(" AND ");

    const total = await req.db!.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_comprobantes c WHERE ${where}`,
      valores
    );

    const r = await req.db!.query(
      `SELECT c.id, c.tipo_comprobante, c.clave, c.consecutivo, c.fecha_emision, c.estado,
              c.receptor_nombre, c.receptor_numero_identificacion,
              c.moneda, c.total_comprobante, c.respuesta_ind_estado, c.respuesta_detalle
         FROM fact_comprobantes c
        WHERE ${where}
        ORDER BY c.fecha_emision DESC, c.consecutivo DESC
        LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
      valores
    );

    res.json({
      total: Number(total.rows[0].n),
      pagina,
      porPagina,
      comprobantes: r.rows.map((f) => ({
        id: f.id,
        tipoComprobante: f.tipo_comprobante,
        tipoComprobanteNombre:
          TIPOS_COMPROBANTE.find((t) => t.codigo === f.tipo_comprobante)?.nombre ?? f.tipo_comprobante,
        clave: f.clave,
        consecutivo: f.consecutivo,
        fechaEmision: f.fecha_emision,
        estado: f.estado,
        estadoLegible: estadoLegible(f.estado, f.respuesta_ind_estado),
        receptorNombre: f.receptor_nombre,
        receptorIdentificacion: f.receptor_numero_identificacion,
        moneda: f.moneda,
        totalComprobante: f.total_comprobante,
        indEstado: f.respuesta_ind_estado,
        detalle: f.respuesta_detalle,
      })),
    });
  } catch (err) {
    console.error("GET /facturación/comprobantes", err);
    res.status(500).json({ error: "Error al listar los comprobantes." });
  }
});

facturacionCrRouter.get("/comprobantes/:id", async (req, res) => {
  try {
    const c = await req.db!.query(
      `SELECT * FROM fact_comprobantes WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, req.auth!.tenantId]
    );
    const f = c.rows[0];
    if (!f) return res.status(404).json({ error: "No existe ese comprobante." });

    const lineas = await req.db!.query(
      `SELECT l.*,
              COALESCE((SELECT json_agg(json_build_object(
                 'codigoImpuesto', i.codigo_impuesto,
                 'codigoTarifaIva', i.codigo_tarifa_iva,
                 'tarifa', i.tarifa,
                 'monto', i.monto,
                 'montoExonerado', i.exoneracion_monto
               ) ORDER BY i.codigo_impuesto) FROM fact_linea_impuestos i WHERE i.linea_id = l.id), '[]') AS impuestos,
              COALESCE((SELECT json_agg(json_build_object(
                 'monto', d.monto, 'codigo', d.codigo_descuento, 'naturaleza', d.naturaleza
               )) FROM fact_linea_descuentos d WHERE d.linea_id = l.id), '[]') AS descuentos
         FROM fact_comprobante_lineas l
        WHERE l.comprobante_id = $1
        ORDER BY l.numero_linea`,
      [f.id]
    );

    const eventos = await req.db!.query(
      `SELECT tipo_evento, detalle, creado_en FROM fact_comprobante_eventos
        WHERE comprobante_id = $1 ORDER BY creado_en, id`,
      [f.id]
    );

    const referencias = await req.db!.query(
      `SELECT tipo_documento, numero, fecha_emision, codigo, razon
         FROM fact_comprobante_referencias WHERE comprobante_id = $1`,
      [f.id]
    );

    const mediosPago = await req.db!.query(
      `SELECT codigo_medio_pago, medio_pago_otro, monto
         FROM fact_comprobante_medios_pago WHERE comprobante_id = $1`,
      [f.id]
    );

    // Las notas que corrigen ESTE comprobante, para poder navegar desde
    // el original hacia ellas y no solo al revés.
    const notas = await req.db!.query(
      `SELECT id, tipo_comprobante, consecutivo, clave, estado, total_comprobante
         FROM fact_comprobantes WHERE comprobante_referencia_id = $1 ORDER BY fecha_emision`,
      [f.id]
    );

    res.json({
      comprobante: {
        ...sinColumnasPesadas(f),
        estadoLegible: estadoLegible(f.estado, f.respuesta_ind_estado),
        // Los XML se devuelven como texto solo en el detalle, que es
        // donde la pantalla los muestra. En el LISTADO no van: son 6-10 KB
        // por comprobante y nadie los lee desde una tabla.
        xmlFirmado: f.xml_firmado ? f.xml_firmado.toString("utf-8") : null,
        respuestaXml: f.respuesta_xml ? f.respuesta_xml.toString("utf-8") : null,
      },
      lineas: lineas.rows,
      eventos: eventos.rows,
      referencias: referencias.rows,
      mediosPago: mediosPago.rows,
      notas: notas.rows,
    });
  } catch (err) {
    console.error("GET /facturación/comprobantes/:id", err);
    res.status(500).json({ error: "Error al leer el comprobante." });
  }
});

/** Quita del objeto crudo las columnas binarias, que se devuelven aparte. */
function sinColumnasPesadas(fila: Record<string, unknown>): Record<string, unknown> {
  const { xml_firmado, respuesta_xml, ...resto } = fila;
  return resto;
}

facturacionCrRouter.post("/comprobantes/:id/nota-credito", async (req, res) => {
  await emitirNotaDesdeRuta(req, res, "credito");
});
facturacionCrRouter.post("/comprobantes/:id/nota-debito", async (req, res) => {
  await emitirNotaDesdeRuta(req, res, "debito");
});

async function emitirNotaDesdeRuta(req: Request, res: Response, tipo: "credito" | "debito") {
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!b.codigoReferencia) {
    return res.status(400).json({
      error:
        "Hace falta el código de referencia (Nota 9): '01' anula el documento, '02' corrige el monto, etc. No tiene valor por defecto porque el efecto contable para el receptor es distinto en cada caso.",
    });
  }
  if (!b.razon) {
    return res.status(400).json({ error: "Hace falta la razón de la nota." });
  }
  try {
    const resultado = await emitirNota(req.auth!.tenantId!, req.params.id, {
      tipo,
      codigoReferencia: String(b.codigoReferencia),
      razon: String(b.razon),
      lineas: b.lineas as never,
      claveIdempotencia: b.claveIdempotencia as string | undefined,
    });
    const entrega = await entregarComprobante(req.auth!.tenantId!, resultado.comprobanteId).catch(
      () => ({ enviado: false, motivo: "No se pudo enviar el correo al receptor." })
    );
    res.status(201).json({ ...resultado, entrega });
  } catch (err) {
    console.error(`POST /facturación/comprobantes/:id/nota-${tipo}`, err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
}

facturacionCrRouter.get("/comprobantes/:id/pdf", async (req, res) => {
  try {
    const c = await req.db!.query<{ clave: string }>(
      `SELECT clave FROM fact_comprobantes WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, req.auth!.tenantId]
    );
    if (!c.rows[0]) return res.status(404).json({ error: "No existe ese comprobante." });

    const pdf = await pdfDeComprobante(req.auth!.tenantId!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${nombresArchivo.pdf(c.rows[0].clave)}"`
    );
    res.send(pdf);
  } catch (err) {
    console.error("GET /facturación/comprobantes/:id/pdf", err);
    res.status(500).json({ error: "Error al generar el PDF." });
  }
});

facturacionCrRouter.get("/comprobantes/:id/xml", async (req, res) => {
  try {
    const c = await req.db!.query<{ clave: string; xml_firmado: Buffer | null }>(
      `SELECT clave, xml_firmado FROM fact_comprobantes WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, req.auth!.tenantId]
    );
    const f = c.rows[0];
    if (!f) return res.status(404).json({ error: "No existe ese comprobante." });
    if (!f.xml_firmado) {
      return res
        .status(409)
        .json({ error: "El comprobante todavía no está firmado: no hay XML que descargar." });
    }
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nombresArchivo.xml(f.clave)}"`);
    res.send(f.xml_firmado);
  } catch (err) {
    console.error("GET /facturación/comprobantes/:id/xml", err);
    res.status(500).json({ error: "Error al leer el XML." });
  }
});

/**
 * Reintenta el envío a Hacienda, o vuelve a mandarle el correo al
 * receptor. Dos cosas distintas y dos parámetros distintos: "reenviar" a
 * secas es ambiguo justo cuando alguien lo necesita con urgencia.
 */
facturacionCrRouter.post("/comprobantes/:id/reenviar", async (req, res) => {
  const destino = String((req.body ?? {}).destino ?? "hacienda");
  try {
    const existe = await req.db!.query(
      `SELECT 1 FROM fact_comprobantes WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, req.auth!.tenantId]
    );
    if (existe.rows.length === 0) return res.status(404).json({ error: "No existe ese comprobante." });

    if (destino === "correo") {
      const entrega = await entregarComprobante(req.auth!.tenantId!, req.params.id);
      return res.json({ destino, entrega });
    }
    if (destino !== "hacienda") {
      return res.status(400).json({ error: "El destino tiene que ser 'hacienda' o 'correo'." });
    }

    const resultado = await intentarEnviar(req.auth!.tenantId!, req.params.id);
    res.json({ destino, ...resultado });
  } catch (err) {
    console.error("POST /facturación/comprobantes/:id/reenviar", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

// =====================================================================
// COMPROBANTES RECIBIDOS DE PROVEEDORES
// =====================================================================
// ---------------------------------------------------------------------
// LAS ACTIVIDADES ECONÓMICAS DEL EMISOR — prompt 09b, B1.
//
// Un comprobante declara UNA (`CodigoActividadEmisor` del XSD v4.4 no es
// repetible). Estas rutas sirven para cargar las inscritas y decir qué
// actividad le toca a cada línea de negocio.
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// LA ENTRADA A INVENTARIO DESDE EL XML DEL PROVEEDOR — prompt 09b, B2.
// ---------------------------------------------------------------------
/**
 * El zip del período para el contador — prompt 09b, B2.
 *
 * Se escribe sobre la respuesta mientras se genera: un mes de una
 * clínica mediana son cientos de XML y armarlo entero en memoria antes
 * de responder usa esa memoria por cada descarga simultánea.
 */
facturacionCrRouter.get("/descarga-masiva", async (req, res) => {
  const desde = String(req.query.desde ?? "");
  const hasta = String(req.query.hasta ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    return res.status(400).json({ error: "Hay que decir desde y hasta, con fechas AAAA-MM-DD." });
  }
  try {
    const { emitidos, recibidos } = await xmlDelPeriodo(
      req.db!,
      req.auth!.tenantId!,
      desde,
      hasta
    );
    const todos = [...emitidos, ...recibidos];
    if (todos.length === 0) {
      // UN ZIP VACÍO SE LEE COMO UN ERROR DEL SISTEMA. Mejor decirlo.
      return res.status(404).json({
        error: `No hay comprobantes emitidos ni recibidos entre el ${desde} y el ${hasta}.`,
      });
    }
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="comprobantes-${desde}-a-${hasta}.zip"`
    );
    await escribirZip(res, todos);
  } catch (err) {
    console.error("GET /facturación/descarga-masiva", err);
    // Si el zip ya empezó a escribirse no se puede mandar un JSON de
    // error: la respuesta se corta y el navegador muestra el archivo
    // incompleto. Por eso solo se contesta cuando no se envió nada.
    if (!res.headersSent) {
      res.status(500).json({ error: "Error al armar la descarga." });
    } else {
      res.end();
    }
  }
});

facturacionCrRouter.get("/bitacora-envios", async (req, res) => {
  const desde = String(req.query.desde ?? "");
  const hasta = String(req.query.hasta ?? "");
  if (!desde || !hasta) {
    return res.status(400).json({ error: "Hay que decir desde y hasta." });
  }
  try {
    res.json({ envios: await bitacoraDeEnvios(req.db!, req.auth!.tenantId!, desde, hasta) });
  } catch (err) {
    console.error("GET /facturación/bitacora-envios", err);
    res.status(500).json({ error: "Error al leer la bitácora de envíos." });
  }
});



facturacionCrRouter.get("/actividades", async (req, res) => {
  try {
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
    if (!emisor) return res.json({ actividades: [], reglas: [] });
    res.json({
      actividades: await actividadesDelEmisor(req.db!, emisor.id),
      reglas: await reglasDeActividad(req.db!, req.auth!.tenantId!),
    });
  } catch (err) {
    console.error("GET /facturación/actividades", err);
    res.status(500).json({ error: "Error al listar las actividades económicas." });
  }
});

facturacionCrRouter.post("/actividades", async (req, res) => {
  const b = req.body ?? {};
  try {
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
    if (!emisor) return res.status(400).json({ error: "No hay un emisor configurado." });
    const codigo = String(b.codigo ?? "").trim();
    if (codigo.length !== 6) {
      // SEIS EXACTOS: lo impone el XSD, y un código de cinco hace que
      // Hacienda rechace el comprobante entero.
      return res.status(400).json({
        error: "El código de actividad económica tiene exactamente seis caracteres.",
      });
    }
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO fact_emisor_actividades
         (tenant_id, emisor_id, codigo, descripcion, es_predeterminada)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (emisor_id, codigo) DO UPDATE
         SET descripcion = EXCLUDED.descripcion, activo = true
       RETURNING id`,
      [
        req.auth!.tenantId,
        emisor.id,
        codigo,
        b.descripcion?.trim() || null,
        b.esPredeterminada === true,
      ]
    );
    // UNA SOLA PREDETERMINADA: si esta se marcó, las demás se
    // desmarcan. El índice único lo impediría, pero fallando con un
    // error de base en vez de hacer lo que el usuario pidió.
    if (b.esPredeterminada === true) {
      await req.db!.query(
        `UPDATE fact_emisor_actividades SET es_predeterminada = false
          WHERE emisor_id = $1 AND id <> $2`,
        [emisor.id, r.rows[0].id]
      );
    }
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    console.error("POST /facturación/actividades", err);
    res.status(400).json({
      error: err instanceof Error ? err.message : "Error al guardar la actividad económica.",
    });
  }
});

facturacionCrRouter.put("/actividades/regla", async (req, res) => {
  try {
    const b = req.body ?? {};
    if (!b.lineaNegocio) return res.status(400).json({ error: "Falta la línea de negocio." });
    await guardarReglaDeActividad(
      req.db!,
      req.auth!.tenantId!,
      b.lineaNegocio,
      b.actividadId || null
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("PUT /facturación/actividades/regla", err);
    res.status(400).json({
      error: err instanceof Error ? err.message : "Error al guardar la regla.",
    });
  }
});


facturacionCrRouter.post("/recibidos", subir.single("xml"), async (req, res) => {
  // Acepta el XML como archivo o como texto en el cuerpo: la pantalla
  // sube un archivo, y una integración futura va a mandar el texto.
  const xml = req.file?.buffer?.toString("utf-8") ?? (req.body ?? {}).xml;
  if (!xml || typeof xml !== "string") {
    return res.status(400).json({ error: "Hace falta el XML del comprobante del proveedor." });
  }
  try {
    const emisor = await leerEmisor(req.db!, req.auth!.tenantId!);
    const resultado = await recibirComprobante(req.db!, req.auth!.tenantId!, emisor.id, xml);
    res.status(201).json(resultado);
  } catch (err) {
    console.error("POST /facturación/recibidos", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

facturacionCrRouter.post("/recibidos/:id/mensaje", async (req, res) => {
  const b = req.body ?? {};
  if (!["1", "2", "3"].includes(String(b.mensaje))) {
    return res.status(400).json({
      error:
        "El mensaje tiene que ser '1' (aceptado), '2' (aceptado parcialmente) o '3' (rechazado). Son los tres valores del XSD MensajeReceptor, de un dígito.",
    });
  }
  try {
    const resultado = await emitirMensajeReceptor(req.auth!.tenantId!, req.params.id, {
      mensaje: String(b.mensaje) as "1" | "2" | "3",
      condicionImpuesto: b.condicionImpuesto ? String(b.condicionImpuesto) : undefined,
      detalle: b.detalle ? String(b.detalle) : undefined,
    });
    res.status(201).json(resultado);
  } catch (err) {
    console.error("POST /facturación/recibidos/:id/mensaje", err);
    res.status(400).json({ error: mensajeDeError(err) });
  }
});

/**
 * El mensaje de un error, para el cliente.
 *
 * Los errores del motor son explicativos a propósito (dicen qué campo
 * falta y por qué), así que se pasan tal cual. Lo que NO se pasa es un
 * error de Postgres crudo: un "violates foreign key constraint" no le
 * sirve a nadie en una pantalla.
 */
function mensajeDeError(err: unknown): string {
  const e = err as { message?: string; code?: string; constraint?: string };
  if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) {
    if (e.code === "23505") return "Ese comprobante ya existe (clave o consecutivo repetido).";
    if (e.code === "23503") {
      // La ubicación es, de lejos, la FK que más se viola: son tres
      // códigos que hay que combinar bien entre sí. Decir "un código"
      // a secas obligaría a adivinar cuál de los tres está mal.
      if (e.constraint?.includes("ubicacion")) {
        return (
          "Esa combinación de provincia, cantón y distrito no existe en la codificación " +
          "oficial de Hacienda. Los tres códigos tienen que corresponderse entre sí."
        );
      }
      return "Hay un código que no existe en los catálogos de Hacienda.";
    }
    if (e.code === "23514") return "Un dato no cumple el formato que exige Hacienda.";
    if (e.code === "23001") return e.message ?? "La operación no está permitida sobre este comprobante.";
    return "No se pudo completar la operación por un problema de datos.";
  }
  return e.message ?? "No se pudo completar la operación.";
}

// --- EL CABYS QUE FALTA, ASIGNABLE SIN SALIR DEL COBRO ---------------
//
// Punto 3 de caja. Devuelve lo que la clínica VENDE HOY y no se puede
// facturar, ordenado por uso de los últimos 90 días: con 197 servicios
// sin clasificar, lo alfabético hace empezar por el que nadie cobra.
facturacionCrRouter.get("/items-sin-cabys", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : null;
    res.json(await itemsSinCabys(req.db!, req.auth!.tenantId!, { busqueda: q }));
  } catch (err) {
    console.error("GET /facturación/items-sin-cabys", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
  }
});

// ESCRIBE EN EL CATÁLOGO, no en la factura: es justo la diferencia que
// pedía Medicavet. Pide el permiso del catálogo --no el de facturación--
// porque lo que cambia es el catálogo de inventario.
facturacionCrRouter.post(
  "/items-sin-cabys/asignar",
  // `inventario.configurar` NO EXISTE en el catálogo de permisos, y un
  // permiso inexistente no se lo puede dar nadie: esta ruta respondía
  // 403 a todo el mundo desde que se escribió (73f3a5e, 14/12), así que
  // asignar el CABYS sin salir del cobro no funcionaba para nadie.
  // Lo encontró `verificar_permisos_declarados.ts` el 15/12.
  //
  // El permiso correcto es el que el comentario de arriba ya decía: el
  // del CATÁLOGO, porque lo que se cambia es el catálogo de inventario.
  exigirPermiso("catalogos.editar"),
  async (req, res) => {
    try {
      const r = await asignarCabysAlCatalogo(req.db!, req.auth!.tenantId!, {
        items: (req.body?.items ?? []) as Array<{ clase: "servicio" | "producto"; id: string }>,
        codigoCabys: String(req.body?.codigoCabys ?? ""),
        codigoTarifaIva: (req.body?.codigoTarifaIva as string | null) ?? null,
        personaId: req.auth!.userId ?? null,
      });
      res.json(r);
    } catch (err) {
      if (err instanceof AsignacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      console.error("POST /facturación/items-sin-cabys/asignar", err);
      res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
    }
  }
);

// --- LA LISTA DE VERIFICACIÓN PARA EMITIR (punto 24, §3) -------------
//
// Qué falta para facturar electrónicamente, con su estado y cómo se
// resuelve. SOLO LEE: no toca Hacienda ni emite nada.
facturacionCrRouter.get("/lista-para-emitir", async (req, res) => {
  try {
    res.json(await listaParaEmitir(req.db!, req.auth!.tenantId!));
  } catch (err) {
    console.error("GET /facturación/lista-para-emitir", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
  }
});

// ---------------------------------------------------------------------
// EL INTERRUPTOR «ENVIAR COMPROBANTES A HACIENDA» (Miguel, 15/12 22:46)
// ---------------------------------------------------------------------
//
// Lo enciende y lo apaga la clínica, y además el Administrador de
// plataforma (ver `platform-admin.routes.ts`). Reusa
// `fact_emision_bloqueada`: no hay una segunda bandera.
//
// APAGARLO NO PIDE MOTIVO ESCRITO porque el motivo es el interruptor
// mismo —queda en la fila con un texto reconocible—, a diferencia del
// bloqueo de la plataforma, que sí exige decir qué hay que levantar.
facturacionCrRouter.get("/envio-a-hacienda", async (req, res) => {
  try {
    const tenantId = req.auth!.tenantId!;
    const motivo = await motivoDeBloqueo(tenantId);
    res.json({
      encendido: motivo === null,
      // Si está apagado por la clínica, la pantalla ofrece encenderlo.
      // Si el motivo es otro, lo puso la plataforma y la clínica no lo
      // puede levantar: la pantalla muestra el motivo y no el botón.
      apagadoPorLaClinica: motivo === MOTIVO_ENVIO_APAGADO,
      motivo,
    });
  } catch (err) {
    console.error("GET /facturación/envio-a-hacienda", err);
    res.status(500).json({ error: "Error al leer el interruptor de envío." });
  }
});

facturacionCrRouter.put(
  "/envio-a-hacienda",
  exigirPermiso("facturacion.configurar"),
  async (req, res) => {
    const { encendido } = req.body as { encendido?: boolean };
    if (typeof encendido !== "boolean") {
      return res.status(400).json({ error: "Falta decir si se enciende o se apaga." });
    }
    try {
      const tenantId = req.auth!.tenantId!;
      if (!encendido) {
        await apagarEnvio(req.db!, tenantId, req.auth!.userId ?? null);
        return res.json({
          encendido: false,
          aviso:
            "La caja sigue funcionando: cada venta cerrada queda con un documento interno, sin " +
            "valor fiscal. Nada se manda a Hacienda hasta que vuelvas a encenderlo, y al " +
            "encenderlo NO se manda lo anterior: el envío arranca desde la venta siguiente.",
        });
      }
      const r = await encenderEnvio(req.db!, tenantId);
      if (!r.encendido) {
        // El bloqueo lo puso la plataforma: el interruptor de la clínica
        // no lo levanta, y se dice por qué en vez de fallar en silencio.
        return res.status(409).json({
          error: `La emisión está bloqueada por la plataforma y este interruptor no la levanta: ${r.motivoQueQueda}`,
        });
      }
      res.json({ encendido: true });
    } catch (err) {
      console.error("PUT /facturación/envio-a-hacienda", err);
      res.status(500).json({ error: "Error al cambiar el interruptor de envío." });
    }
  }
);

/**
 * ¿ESTE XML ES EL DE UNA FACTURA QUE YA SE DIGITÓ?
 *
 * Se pregunta ANTES de subirlo, para que la pantalla pueda ofrecer unir en
 * vez de crear una segunda. Si se subiera primero y se preguntara después,
 * ya habría dos filas y el gasto estaría duplicado en el medio.
 */
facturacionCrRouter.post("/recibidos/concilia", async (req, res) => {
  const b = req.body ?? {};
  try {
    // SIN EXIGIR EMISOR: una clinica que no emite igual tiene digitadas
    // que conciliar el dia que el proveedor mande el XML.
    const digitadaId = await digitadaQueConcilia(req.db!, req.auth!.tenantId!, {
      emisorIdentificacion: b.emisorIdentificacion ?? null,
      consecutivo: b.consecutivo ?? null,
      total: b.total ?? null,
    });
    res.json({ digitadaId });
  } catch (err) {
    console.error("POST /facturación/recibidos/concilia", err);
    res.status(500).json({ error: "Error al buscar la factura digitada." });
  }
});

facturacionCrRouter.post(
  "/recibidos/:id/conciliar",
  exigirPermiso("facturacion.configurar"),
  subir.single("xml"),
  async (req, res) => {
    const xml = req.file?.buffer?.toString("utf-8") ?? (req.body ?? {}).xml;
    if (!xml) return res.status(400).json({ error: "Falta el XML." });
    try {
      const r = await conciliarDigitadaConXml(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        xml,
        req.auth!.userId ?? null
      );
      if (!r.conciliada) {
        return res.status(409).json({
          error:
            "Esa factura ya no está digitada o ya se concilió: no se le puede volver a poner un XML.",
        });
      }
      res.json(r);
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "Error inesperado.";
      if (mensaje.startsWith("El XML no tiene")) {
        return res.status(400).json({ error: mensaje });
      }
      console.error("POST /facturación/recibidos/:id/conciliar", err);
      res.status(500).json({ error: "Error al conciliar la factura." });
    }
  }
);
