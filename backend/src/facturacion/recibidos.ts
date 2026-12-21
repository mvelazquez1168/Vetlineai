import { PoolClient } from "pg";
import { create } from "xmlbuilder2";
import { conAlcanceTenant } from "../alcanceTenant";
import { CONDICIONES_IMPUESTO, TIPOS_COMPROBANTE } from "./catalogos";
import { armarConsecutivo, consumirConsecutivo } from "./claveConsecutivo";
import { obtenerLlaveFirma, obtenerSecretos } from "./credenciales";
import { firmarXml } from "./firma";
import { proveedorHaciendaActivo } from "./proveedorActivo";
import { ErrorHaciendaSinRespuesta } from "./proveedorHacienda";
import { exigirXmlValido } from "./validacionXsd";
import { verificarFirma } from "./firma";
import { fechaHoraXml } from "./xml";

// ---------------------------------------------------------------------
// Comprobantes RECIBIDOS de proveedores, y el mensaje receptor con el
// que se aceptan o rechazan.
//
// Lo que esto alimenta más adelante: cuentas por pagar y el IVA
// acreditable. Por eso la `condicionImpuesto` (Nota 18) se guarda
// explícitamente — es el dato que define si el IVA de esa factura es
// crédito, crédito parcial, bien de capital, gasto o proporcionalidad.
//
// DOS cosas que este módulo NO hace, a propósito:
//   * no recibe facturas por correo automáticamente (fuera del prompt);
//   * no valida que el proveedor exista en ningún catálogo nuestro: el
//     XML viene de afuera y es la fuente.
// ---------------------------------------------------------------------

const NS_MENSAJE_RECEPTOR =
  "https://cdn.comprobanteselectronicos.go.cr/xml-schemas/v4.4/mensajeReceptor";

/**
 * Lee un dato de un XML ajeno con expresión regular y no con un parser.
 *
 * El motivo no es la comodidad: el XML llega de un tercero y puede usar
 * cualquier prefijo de namespace, venir con BOM, o traer la declaración
 * partida. Un parser estricto lo rechazaría entero por un detalle de
 * forma, y entonces no se podría ni leer la clave para decir de qué
 * comprobante se trata. El XML completo se guarda textual igual, así que
 * la fuente nunca se pierde.
 */
function leerCampo(xml: string, nombre: string): string | undefined {
  const re = new RegExp(`<(?:[\\w-]+:)?${nombre}>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`);
  return re.exec(xml)?.[1]?.trim() || undefined;
}

/** El elemento raíz, para saber qué tipo de comprobante es. */
function elementoRaiz(xml: string): string | undefined {
  // Se salta la declaración, los comentarios y el BOM.
  const sinPrologo = xml.replace(/^﻿/, "").replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  return /<(?:[\w-]+:)?([A-Za-z]\w*)[\s>]/.exec(sinPrologo)?.[1];
}

export interface ResultadoRecepcion {
  /** Si el receptor del XML es esta clínica. `null` = no se pudo leer. */
  receptorEsLaClinica?: boolean | null;
  /** Si la firma digital verifica. `null` = no se pudo comprobar. */
  firmaValida?: boolean | null;
  firmaDetalle?: string | null;
  id: string;
  clave: string;
  tipoComprobante: string | null;
  emisorNombre?: string;
  total?: string;
  validacionOk: boolean;
  validacionDetalle?: string;
  yaEstaba: boolean;
}

/**
 * Carga el XML de un comprobante de proveedor, lo valida contra el XSD
 * oficial y lo guarda.
 *
 * Un XML que NO valida se guarda igual, con `validacion_ok = false` y el
 * motivo. Descartarlo sería lo peor de los dos mundos: la clínica recibió
 * ese documento de su proveedor y tiene que poder verlo para reclamarle,
 * y además el mensaje receptor de RECHAZO es justamente la vía formal
 * para devolverlo.
 */
/**
 * La identificación del RECEPTOR del XML.
 *
 * `leerCampo` devuelve la primera aparición de un nombre de nodo, y
 * `Numero` aparece primero dentro del emisor: así que el receptor hay
 * que buscarlo dentro de su propio bloque. Sin esto, la comprobación
 * compararía la identificación del emisor contra la nuestra y daría
 * siempre que no somos el receptor.
 */
function identificacionDelReceptor(xml: string): string | null {
  const bloque = /<Receptor>([\s\S]*?)<\/Receptor>/.exec(xml);
  if (!bloque) return null;
  const numero = /<Numero>([^<]+)<\/Numero>/.exec(bloque[1]);
  return numero ? numero[1].trim() : null;
}

/** Solo los dígitos, para comparar identificaciones escritas distinto. */
function soloDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

export async function recibirComprobante(
  db: PoolClient,
  tenantId: string,
  emisorId: string,
  xml: string
): Promise<ResultadoRecepcion> {
  const clave = leerCampo(xml, "Clave");
  if (!clave || !/^[a-zA-Z0-9]{50}$/.test(clave)) {
    throw new Error(
      "El XML no tiene una clave de 50 caracteres: no parece un comprobante electrónico de Costa Rica."
    );
  }

  const raiz = elementoRaiz(xml);
  const tipo = TIPOS_COMPROBANTE.find((t) => t.elementoRaiz === raiz);

  let validacionOk = false;
  let validacionDetalle: string | undefined;
  if (!tipo) {
    validacionDetalle = `El elemento raíz "${raiz ?? "(no se pudo leer)"}" no corresponde a ningún comprobante de v4.4.`;
  } else {
    try {
      await exigirXmlValido(xml, tipo.codigo);
      validacionOk = true;
    } catch (err) {
      validacionDetalle = (err as Error).message;
    }
  }

  // -------------------------------------------------------------------
  // ¿EL RECEPTOR SOMOS NOSOTROS? (prompt 09b, B2)
  //
  // No se comprobaba. Un XML de una factura entre dos terceros se
  // cargaba igual en la bandeja de la clínica, y el mensaje receptor se
  // habría emitido por un comprobante ajeno —es decir, le habríamos
  // dicho a Hacienda que aceptamos el gasto de otro—.
  //
  // NO SE RECHAZA LA CARGA: se marca. Puede ser un XML que el proveedor
  // mandó mal, y verlo en la bandeja con el aviso es más útil que un
  // error que no deja ni mirarlo. Lo que sí se bloquea es RESPONDERLO,
  // y eso está en `emitirMensajeReceptor`.
  // -------------------------------------------------------------------
  const receptorIdentificacion = identificacionDelReceptor(xml);
  const emisorNuestro = await db.query<{ numero_identificacion: string }>(
    `SELECT numero_identificacion FROM fact_emisores WHERE id = $1`,
    [emisorId]
  );
  const nuestra = emisorNuestro.rows[0]?.numero_identificacion ?? null;
  const receptorEsLaClinica =
    receptorIdentificacion && nuestra
      ? soloDigitos(receptorIdentificacion) === soloDigitos(nuestra)
      : null;

  // -------------------------------------------------------------------
  // ¿LA FIRMA VERIFICA?
  //
  // `verificarFirma` existía desde el facturador y no se llamaba acá: un
  // XML editado a mano pasaba la validación de estructura sin problema.
  //
  // NULL cuando no se pudo comprobar —un XML sin nodo de firma— es
  // distinto de `false`: lo primero es «no sabemos» y lo segundo es «la
  // firma está mal», y en la bandeja se leen distinto.
  // -------------------------------------------------------------------
  let firmaValida: boolean | null = null;
  let firmaDetalle: string | null = null;
  try {
    const v = await verificarFirma(xml);
    firmaValida = v.valida;
    firmaDetalle = v.motivo ?? null;
  } catch (err) {
    firmaValida = null;
    firmaDetalle = `No se pudo comprobar la firma: ${err instanceof Error ? err.message : "error desconocido"}.`;
  }

  // El plazo para responder, desde la fecha de emisión del comprobante.
  const dias = await db.query<{ dias: number }>(
    `SELECT dias_para_responder_recibidos AS dias FROM fact_emisores WHERE id = $1`,
    [emisorId]
  );
  const plazoDias = dias.rows[0]?.dias ?? 8;

  const r = await db.query<{ id: string; ya: boolean }>(
    `INSERT INTO fact_recibidos (
       tenant_id, emisor_id, clave, xml_recibido, emisor_nombre, emisor_identificacion,
       tipo_comprobante, consecutivo, fecha_emision, total_comprobante, total_impuesto, moneda,
       validacion_ok, validacion_detalle,
       receptor_identificacion, receptor_es_la_clinica, firma_valida, firma_detalle,
       responder_hasta
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
               $15,$16,$17,$18,
               -- El plazo se cuenta desde la fecha de emisión del
               -- comprobante y no desde hoy: cargarlo tarde no estira
               -- el plazo.
               (COALESCE($9::timestamptz, now())::date + $19::int))
     ON CONFLICT (emisor_id, clave) DO UPDATE SET
       -- Volver a cargar el mismo comprobante NO lo duplica y NO pisa el
       -- XML original: lo único que se refresca es la validación, porque
       -- el XSD con el que se valida puede haber cambiado.
       validacion_ok = EXCLUDED.validacion_ok,
       validacion_detalle = EXCLUDED.validacion_detalle,
       receptor_identificacion = EXCLUDED.receptor_identificacion,
       receptor_es_la_clinica = EXCLUDED.receptor_es_la_clinica,
       firma_valida = EXCLUDED.firma_valida,
       firma_detalle = EXCLUDED.firma_detalle
     RETURNING id, (xmax <> 0) AS ya`,
    [
      tenantId,
      emisorId,
      clave,
      Buffer.from(xml, "utf-8"),
      leerCampo(xml, "Nombre") ?? null,
      leerCampo(xml, "Numero") ?? null,
      tipo?.codigo ?? null,
      leerCampo(xml, "NumeroConsecutivo") ?? null,
      leerCampo(xml, "FechaEmision") ?? null,
      leerCampo(xml, "TotalComprobante") ?? null,
      leerCampo(xml, "TotalImpuesto") ?? null,
      leerCampo(xml, "CodigoMoneda") ?? null,
      validacionOk,
      validacionDetalle ?? null,
      receptorIdentificacion,
      receptorEsLaClinica,
      firmaValida,
      firmaDetalle,
      plazoDias,
    ]
  );

  return {
    id: r.rows[0].id,
    clave,
    tipoComprobante: tipo?.codigo ?? null,
    emisorNombre: leerCampo(xml, "Nombre"),
    total: leerCampo(xml, "TotalComprobante"),
    validacionOk,
    validacionDetalle,
    yaEstaba: r.rows[0].ya,
    receptorEsLaClinica,
    firmaValida,
    firmaDetalle,
  };
}

/**
 * Las facturas de proveedor de la clínica.
 *
 * POR TENANT Y NO POR EMISOR: una clínica sin facturación electrónica no
 * tiene fila en `fact_emisores` --Medicavet-- y sus digitadas tienen
 * `emisor_id` nulo. Filtrar por emisor le mostraba la bandeja vacía.
 */
export async function listarRecibidos(db: PoolClient, tenantId: string) {
  const r = await db.query(
    `SELECT id, clave, tipo_comprobante, consecutivo, emisor_nombre, emisor_identificacion,
            fecha_emision, total_comprobante, total_impuesto, moneda,
            validacion_ok, validacion_detalle,
            -- Lo que la bandeja necesita para avisar (prompt 09b, B2).
            receptor_es_la_clinica, firma_valida, firma_detalle,
            responder_hasta::text,
            (responder_hasta IS NOT NULL AND mensaje_tipo IS NULL
               AND responder_hasta < CURRENT_DATE) AS plazo_vencido,
            (responder_hasta IS NOT NULL AND mensaje_tipo IS NULL
               AND responder_hasta BETWEEN CURRENT_DATE AND (CURRENT_DATE + 2)) AS plazo_por_vencer,
            compra_id, registrado_en_inventario::text,
            mensaje_tipo, mensaje_consecutivo, mensaje_condicion_impuesto,
            mensaje_ind_estado, mensaje_enviado_en, creado_en,
            -- LA FACTURA DIGITADA A MANO SE TIENE QUE PODER DISTINGUIR.
            -- Sin esto la bandeja la muestra igual que una con XML, y la
            -- diferencia no es cosmética: una digitada NO tiene
            -- comprobante electrónico, así que su IVA no es acreditable
            -- hasta que llegue el XML y se concilien.
            digitado, conciliado_en::text AS conciliado_en
       FROM fact_recibidos
      WHERE tenant_id = $1
      ORDER BY fecha_emision DESC NULLS LAST, creado_en DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    clave: f.clave,
    tipoComprobante: f.tipo_comprobante,
    tipoComprobanteNombre:
      TIPOS_COMPROBANTE.find((t) => t.codigo === f.tipo_comprobante)?.nombre ?? f.tipo_comprobante,
    consecutivo: f.consecutivo,
    emisorNombre: f.emisor_nombre,
    emisorIdentificacion: f.emisor_identificacion,
    fechaEmision: f.fecha_emision,
    totalComprobante: f.total_comprobante,
    totalImpuesto: f.total_impuesto,
    moneda: f.moneda,
    validacionOk: f.validacion_ok,
    validacionDetalle: f.validacion_detalle,
    // Lo que la bandeja necesita para avisar (prompt 09b, B2).
    receptorEsLaClinica: f.receptor_es_la_clinica,
    firmaValida: f.firma_valida,
    firmaDetalle: f.firma_detalle,
    responderHasta: f.responder_hasta,
    plazoVencido: f.plazo_vencido,
    plazoPorVencer: f.plazo_por_vencer,
    compraId: f.compra_id,
    registradoEnInventario: f.registrado_en_inventario,
    mensajeTipo: f.mensaje_tipo,
    mensajeConsecutivo: f.mensaje_consecutivo,
    mensajeCondicionImpuesto: f.mensaje_condicion_impuesto,
    mensajeIndEstado: f.mensaje_ind_estado,
    mensajeEnviadoEn: f.mensaje_enviado_en,
    creadoEn: f.creado_en,
    digitado: f.digitado === true,
    conciliadoEn: f.conciliado_en ?? null,
  }));
}

export interface SolicitudMensajeReceptor {
  /**
   * El código del XSD `MensajeReceptor`: 1 aceptado, 2 aceptado
   * parcialmente, 3 rechazado. **Un dígito**, no dos — es el único
   * catálogo de v4.4 que no usa dos.
   */
  mensaje: "1" | "2" | "3";
  /** Nota 18. Obligatorio si el comprobante tiene impuesto. */
  condicionImpuesto?: string;
  /** Hasta 160 caracteres (XSD). */
  detalle?: string;
}

/**
 * El tipo de comprobante de la NUMERACIÓN del mensaje, que no es el
 * código del mensaje.
 *
 * Nota 3: 05 confirmación de aceptación, 06 aceptación parcial, 07
 * rechazo. El campo `Mensaje` del XML, en cambio, vale 1, 2 o 3. Son dos
 * numeraciones distintas para lo mismo y confundirlas produce un
 * consecutivo de la serie equivocada.
 */
function tipoParaConsecutivo(mensaje: "1" | "2" | "3"): string {
  return mensaje === "1" ? "05" : mensaje === "2" ? "06" : "07";
}

export interface ResultadoMensajeReceptor {
  recibidoId: string;
  consecutivo: string;
  mensaje: string;
  estado: string;
  indEstado?: string;
  detalle?: string;
}

/**
 * Emite el mensaje receptor de un comprobante de proveedor: lo acepta,
 * lo acepta parcialmente o lo rechaza.
 *
 * Mismo patrón de transacciones cortas que la emisión: armar y firmar
 * fuera de transacción, enviar fuera de transacción, y escribir el
 * resultado en una transacción de milisegundos.
 */
/**
 * Por qué NO se puede responder un comprobante recibido, o `null`.
 *
 * Vive aparte de `emitirMensajeReceptor` por dos razones: la regla se
 * puede verificar sin emitir nada, y la pantalla puede deshabilitar el
 * botón con el mismo criterio con el que el backend lo rechaza —si
 * fueran dos criterios, uno de los dos quedaría viejo—.
 *
 * `false` bloquea; `null` —no se pudo leer el receptor del XML— no,
 * porque hay comprobantes sin receptor y un control que bloquea por
 * falta de dato dejaría la bandeja inservible. Lo que se bloquea es la
 * CERTEZA de que no es nuestro.
 */
export function porQueNoSePuedeResponder(datos: {
  receptorEsLaClinica: boolean | null;
  receptorIdentificacion: string | null;
  identificacionDeLaClinica: string | null;
}): string | null {
  if (datos.receptorEsLaClinica === false) {
    return (
      `El receptor de ese comprobante es ${datos.receptorIdentificacion ?? "otra identificación"} ` +
      `y el emisor de esta clínica es ${datos.identificacionDeLaClinica ?? "(sin identificación)"}. ` +
      `No se puede aceptar ni rechazar un comprobante que no es de la clínica.`
    );
  }
  return null;
}

export async function emitirMensajeReceptor(
  tenantId: string,
  recibidoId: string,
  solicitud: SolicitudMensajeReceptor
): Promise<ResultadoMensajeReceptor> {
  if (solicitud.condicionImpuesto) {
    if (!CONDICIONES_IMPUESTO.some((c) => c.codigo === solicitud.condicionImpuesto)) {
      throw new Error(
        `La condición del impuesto "${solicitud.condicionImpuesto}" no está en la Nota 18. Los valores son ${CONDICIONES_IMPUESTO.map((c) => `${c.codigo} (${c.nombre})`).join(", ")}.`
      );
    }
  }

  // --- Transacción 1: leer el recibido y consumir el consecutivo ------
  const preparado = await conAlcanceTenant(tenantId, async (db) => {
    const r = await db.query(
      `SELECT r.*, e.id AS emisor_id, e.tipo_identificacion, e.numero_identificacion,
              e.sucursal, e.terminal, e.ambiente_activo
         FROM fact_recibidos r
         JOIN fact_emisores e ON e.id = r.emisor_id
        WHERE r.id = $1`,
      [recibidoId]
    );
    const f = r.rows[0];
    if (!f) throw new Error(`No existe el comprobante recibido ${recibidoId}.`);
    if (f.mensaje_enviado_en) {
      throw new Error(
        `A ese comprobante ya se le envió un mensaje receptor (${f.mensaje_consecutivo}). Un mensaje receptor no se reemplaza.`
      );
    }

    // NO SE RESPONDE UN COMPROBANTE QUE NO ES NUESTRO (prompt 09b, B2).
    //
    // Es el control que faltaba. Emitir el mensaje receptor de una
    // factura entre dos terceros es decirle a Hacienda que aceptamos un
    // gasto ajeno: un dato falso en la declaración de IVA de la clínica,
    // con nuestra firma.
    //
    // `false` bloquea; `null` —no se pudo leer el receptor del XML— no,
    // porque hay comprobantes sin receptor (un tiquete) y un control que
    // bloquea por falta de dato dejaría la bandeja inservible. Lo que se
    // bloquea es la certeza de que NO es nuestro.
    const motivo = porQueNoSePuedeResponder({
      receptorEsLaClinica: f.receptor_es_la_clinica,
      receptorIdentificacion: f.receptor_identificacion,
      identificacionDeLaClinica: f.numero_identificacion,
    });
    if (motivo) throw new Error(motivo);

    const tipoConsecutivo = tipoParaConsecutivo(solicitud.mensaje);
    const { consecutivo } = await consumirConsecutivo(db, tenantId, {
      emisorId: f.emisor_id,
      sucursal: f.sucursal,
      terminal: f.terminal,
      tipoComprobante: tipoConsecutivo,
    });

    await db.query(
      `UPDATE fact_recibidos
          SET mensaje_tipo = $2, mensaje_consecutivo = $3,
              mensaje_condicion_impuesto = $4, mensaje_detalle = $5
        WHERE id = $1`,
      [
        recibidoId,
        solicitud.mensaje,
        consecutivo,
        solicitud.condicionImpuesto ?? null,
        solicitud.detalle?.slice(0, 160) ?? null,
      ]
    );

    return { fila: f, consecutivo };
  });

  const f = preparado.fila;

  // --- Armar el XML del mensaje. Orden exacto del XSD ----------------
  // Clave, NumeroCedulaEmisor, FechaEmisionDoc, Mensaje, DetalleMensaje?,
  // MontoTotalImpuesto?, CodigoActividad?, CondicionImpuesto?,
  // MontoTotalImpuestoAcreditar?, MontoTotalDeGastoAplicable?,
  // TotalFactura, NumeroCedulaReceptor, NumeroConsecutivoReceptor,
  // Signature.
  const ahora = new Date();
  const raiz = create({ version: "1.0", encoding: "utf-8" }).ele(
    NS_MENSAJE_RECEPTOR,
    "MensajeReceptor"
  );
  raiz.ele("Clave").txt(f.clave);
  // La cédula del EMISOR del comprobante, o sea el proveedor.
  raiz.ele("NumeroCedulaEmisor").txt(String(f.emisor_identificacion ?? ""));
  raiz.ele("FechaEmisionDoc").txt(fechaHoraXml(ahora));
  raiz.ele("Mensaje").txt(solicitud.mensaje);
  if (solicitud.detalle) raiz.ele("DetalleMensaje").txt(solicitud.detalle.slice(0, 160));
  if (f.total_impuesto) raiz.ele("MontoTotalImpuesto").txt(String(f.total_impuesto));
  if (solicitud.condicionImpuesto) raiz.ele("CondicionImpuesto").txt(solicitud.condicionImpuesto);
  raiz.ele("TotalFactura").txt(String(f.total_comprobante ?? "0.00000"));
  // La cédula del RECEPTOR, o sea la clínica.
  raiz.ele("NumeroCedulaReceptor").txt(String(f.numero_identificacion));
  raiz.ele("NumeroConsecutivoReceptor").txt(preparado.consecutivo);

  const xml = raiz.end({ prettyPrint: false });

  // El mensaje receptor se valida contra SU esquema, igual que un
  // comprobante: Hacienda lo rechaza por las mismas razones.
  await exigirXmlValido(xml, "05", { sinFirmar: true });

  const llave = await conAlcanceTenant(tenantId, (db) =>
    obtenerLlaveFirma(db, f.emisor_id, f.ambiente_activo)
  );
  const xmlFirmado = await firmarXml(xml, llave);
  await exigirXmlValido(xmlFirmado, "05");

  await conAlcanceTenant(tenantId, (db) =>
    db.query(`UPDATE fact_recibidos SET mensaje_xml_firmado = $2 WHERE id = $1`, [
      recibidoId,
      Buffer.from(xmlFirmado, "utf-8"),
    ])
  );

  // --- Enviar, fuera de transacción ----------------------------------
  const credenciales = await conAlcanceTenant(tenantId, (db) =>
    obtenerSecretos(db, f.emisor_id, f.ambiente_activo)
  );
  const proveedor = proveedorHaciendaActivo();

  try {
    // El mensaje receptor va por el MISMO recurso `/recepcion` que un
    // comprobante (Anexo 3: "Recibe el comprobante electrónico o
    // respuesta del receptor").
    await proveedor.enviar(
      {
        clave: f.clave,
        fechaEmision: fechaHoraXml(ahora),
        emisor: {
          tipoIdentificacion: f.tipo_identificacion,
          numeroIdentificacion: f.numero_identificacion,
        },
        xmlFirmado,
      },
      {
        usuarioApi: credenciales.usuarioApi,
        passwordApi: credenciales.passwordApi,
        ambiente: f.ambiente_activo,
      }
    );

    const estado = await proveedor.consultarEstado(f.clave, {
      usuarioApi: credenciales.usuarioApi,
      passwordApi: credenciales.passwordApi,
      ambiente: f.ambiente_activo,
    });

    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `UPDATE fact_recibidos
            SET mensaje_enviado_en = now(),
                mensaje_ind_estado = $2,
                mensaje_respuesta_xml = $3
          WHERE id = $1`,
        [
          recibidoId,
          estado?.indEstado ?? null,
          estado?.respuestaXml ? Buffer.from(estado.respuestaXml, "utf-8") : null,
        ]
      )
    );

    return {
      recibidoId,
      consecutivo: preparado.consecutivo,
      mensaje: solicitud.mensaje,
      estado: "enviado",
      indEstado: estado?.indEstado,
      detalle: estado?.detalle,
    };
  } catch (err) {
    if (!(err instanceof ErrorHaciendaSinRespuesta)) throw err;
    // El mensaje queda firmado y sin enviar. A diferencia de un
    // comprobante, NO se encola: un mensaje receptor tiene plazo (ocho
    // días hábiles) y lo que corresponde es que la clínica vea que quedó
    // pendiente, no que el sistema lo reintente en silencio por días.
    return {
      recibidoId,
      consecutivo: preparado.consecutivo,
      mensaje: solicitud.mensaje,
      estado: "pendiente_de_envio",
      detalle: err.message,
    };
  }
}

/** Para que el consecutivo del mensaje se pueda recomponer en un test. */
export { armarConsecutivo };

// =====================================================================
// EL COMPROBANTE QUE SE DIGITA A MANO (Miguel, 15/12 21:53)
// =====================================================================
//
// Hay facturas de proveedor que **no tienen XML y nunca lo van a tener**:
// régimen simplificado, compras en el exterior, gastos sin comprobante
// electrónico. Hasta hoy no entraban, y una factura que no entra es un
// gasto que no existe para Vetline aunque la clínica lo haya pagado.
//
// NO ES UN TERCER CAMINO, y eso lo decidió el relevamiento: se guarda en
// la MISMA tabla, con `digitado = true`, sin clave y sin XML (migración
// 312). Así `gastoDesdeComprobante` sigue funcionando sin tocarlo, y las
// líneas digitadas pueden entrar al inventario por el mismo camino que
// las del XML.
/**
 * Una línea de la factura del proveedor, tal como la digita una persona.
 *
 * `tipo` decide qué pasa después: solo un **producto** puede entrar al
 * inventario y actualizar el costo. Un servicio --el flete, la
 * calibración del equipo-- y un «otro» son gasto y nada más.
 */
export interface LineaDigitada {
  tipo: "producto" | "servicio" | "otro";
  descripcion: string;
  cantidad: number | string;
  precioUnitario: number | string;
  /** Código del catálogo de Hacienda. Por omisión la general, 13 %. */
  codigoTarifaIva?: string | null;
  /** El producto del catálogo, si quien digita ya lo eligió. */
  productoId?: string | null;
  presentacionId?: string | null;
  /** El código con el que ESE proveedor lo llama, si viene en el papel. */
  codigoProveedor?: string | null;
}

export interface ComprobanteDigitado {
  /** Cédula del proveedor, como la escribió quien digita. */
  emisorIdentificacion: string;
  emisorNombre: string;
  /** '01' factura, '04' tiquete… del catálogo de Hacienda. */
  tipoComprobante?: string | null;
  /** El número que trae el papel. Es una de las tres patas de la conciliación. */
  consecutivo?: string | null;
  fechaEmision: string;
  moneda?: string;
  /**
   * EL DETALLE. Con líneas, el total y el IVA se CALCULAN de ellas y lo
   * que venga en `totalComprobante` se ignora: dos fuentes para el mismo
   * número es el defecto de siempre.
   */
  lineas?: LineaDigitada[];
  /** Solo se usa cuando NO hay líneas: la factura de un monto suelto. */
  totalComprobante?: number | string;
  totalImpuesto?: number | string;
}

/** Lo que suman unas líneas: base, IVA y total, con la tarifa de cada una. */
export async function sumarLineas(
  db: PoolClient,
  lineas: LineaDigitada[]
): Promise<{ base: number; impuesto: number; total: number }> {
  if (lineas.length === 0) return { base: 0, impuesto: 0, total: 0 };
  // LA TARIFA SALE DE LA TABLA, no de un mapa en TypeScript: es la misma
  // `fact_cat_tarifa_iva` con la que las ventas calculan su IVA, y dos
  // copias del 13 % terminan divergiendo el día que Hacienda la cambie.
  const tarifas = await db.query<{ codigo: string; tarifa: string }>(
    `SELECT codigo, tarifa::text FROM fact_cat_tarifa_iva`
  );
  const porCodigo = new Map(tarifas.rows.map((t) => [t.codigo, Number(t.tarifa)]));
  let base = 0;
  let impuesto = 0;
  for (const l of lineas) {
    const neto = Number(l.cantidad) * Number(l.precioUnitario);
    const tarifa = porCodigo.get(l.codigoTarifaIva ?? "08") ?? 0;
    base += neto;
    impuesto += (neto * tarifa) / 100;
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { base: r2(base), impuesto: r2(impuesto), total: r2(base + impuesto) };
}

/**
 * Escribe las líneas de un recibido y RECALCULA su total y su IVA.
 *
 * Reemplaza las vigentes del mismo origen: digitar de nuevo el detalle no
 * deja dos juegos de líneas.
 */
export async function guardarLineas(
  db: PoolClient,
  tenantId: string,
  recibidoId: string,
  lineas: LineaDigitada[],
  origen: "digitado" | "xml" = "digitado"
): Promise<{ lineas: number; total: number; impuesto: number }> {
  for (const l of lineas) {
    if (!l.descripcion?.trim()) {
      throw new Error("Cada línea necesita su descripción: es lo que después se lee en el gasto.");
    }
    if (!(Number(l.cantidad) > 0)) {
      throw new Error(`La línea «${l.descripcion}» necesita una cantidad mayor que cero.`);
    }
    if (!(Number(l.precioUnitario) >= 0)) {
      throw new Error(`La línea «${l.descripcion}» necesita un precio unitario.`);
    }
  }

  // LAS DIGITADAS QUE EL XML REEMPLAZA NO SE BORRAN: ver la migración
  // 326. Con ellas se movió el inventario.
  if (origen === "xml") {
    await db.query(
      `UPDATE fact_recibidos_lineas SET vigente = false
        WHERE recibido_id = $1 AND vigente`,
      [recibidoId]
    );
  } else {
    await db.query(
      `DELETE FROM fact_recibidos_lineas
        WHERE recibido_id = $1 AND origen = 'digitado' AND vigente`,
      [recibidoId]
    );
  }

  let n = 0;
  for (const l of lineas) {
    n += 1;
    await db.query(
      `INSERT INTO fact_recibidos_lineas
         (tenant_id, recibido_id, numero_linea, tipo, descripcion, cantidad,
          precio_unitario, codigo_tarifa_iva, producto_id, presentacion_id,
          codigo_proveedor, origen)
       VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8,$9,$10,$11,$12)`,
      [
        tenantId,
        recibidoId,
        n,
        l.tipo,
        l.descripcion.trim(),
        String(l.cantidad),
        String(l.precioUnitario),
        l.codigoTarifaIva ?? "08",
        l.tipo === "producto" ? l.productoId ?? null : null,
        l.tipo === "producto" ? l.presentacionId ?? null : null,
        l.codigoProveedor ?? null,
        origen,
      ]
    );
  }

  // EL TOTAL Y EL IVA SALEN DE LAS LÍNEAS. Es el punto del defecto: antes
  // los tecleaba una persona y nadie comprobaba que cerraran.
  const suma = await sumarLineas(db, lineas);
  await db.query(
    `UPDATE fact_recibidos
        SET total_comprobante = $2::numeric, total_impuesto = $3::numeric
      WHERE id = $1`,
    [recibidoId, String(suma.total), String(suma.impuesto)]
  );
  return { lineas: n, total: suma.total, impuesto: suma.impuesto };
}

/** Las líneas vigentes de un recibido, en orden. */
export async function lineasDelRecibido(db: PoolClient, recibidoId: string) {
  const r = await db.query<{
    numero_linea: number;
    tipo: string;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    codigo_tarifa_iva: string;
    producto_id: string | null;
    presentacion_id: string | null;
    codigo_proveedor: string | null;
    origen: string;
    producto_nombre: string | null;
  }>(
    `SELECT l.numero_linea, l.tipo, l.descripcion, l.cantidad::text,
            l.precio_unitario::text, l.codigo_tarifa_iva, l.producto_id,
            l.presentacion_id, l.codigo_proveedor, l.origen,
            p.nombre AS producto_nombre
       FROM fact_recibidos_lineas l
       LEFT JOIN inv_productos p ON p.id = l.producto_id
      WHERE l.recibido_id = $1 AND l.vigente
      ORDER BY l.numero_linea`,
    [recibidoId]
  );
  return r.rows.map((l) => ({
    numeroLinea: l.numero_linea,
    tipo: l.tipo as "producto" | "servicio" | "otro",
    descripcion: l.descripcion,
    cantidad: Number(l.cantidad),
    precioUnitario: Number(l.precio_unitario),
    codigoTarifaIva: l.codigo_tarifa_iva,
    productoId: l.producto_id,
    presentacionId: l.presentacion_id,
    codigoProveedor: l.codigo_proveedor,
    origen: l.origen,
    productoNombre: l.producto_nombre,
  }));
}

/**
 * Registra una factura de proveedor **sin XML**.
 *
 * Devuelve lo mismo que `recibirComprobante` para que la pantalla no
 * tenga que distinguir dos formas de respuesta, con `clave` vacía: un
 * digitado no tiene clave y **no se le inventa una**. Una clave de 50
 * caracteres fabricada se parece demasiado a una real, y alguna vez
 * alguien la mandaría a Hacienda.
 */
export async function registrarComprobanteDigitado(
  db: PoolClient,
  tenantId: string,
  /**
   * La clínica como emisora de comprobantes electrónicos. **Puede ser
   * nulo**: Medicavet no tiene fila en `fact_emisores` --la facturación
   * electrónica está apagada-- y recibir la factura de un proveedor no
   * depende de emitir las propias (migración 326).
   */
  emisorId: string | null,
  datos: ComprobanteDigitado
): Promise<ResultadoRecepcion> {
  if (!datos.emisorIdentificacion?.trim() || !datos.emisorNombre?.trim()) {
    throw new Error(
      "Una factura digitada necesita al menos el proveedor: su nombre y su identificación. Sin eso no se puede conciliar con el XML si llega después, ni declarar el gasto."
    );
  }
  if (!datos.fechaEmision) {
    throw new Error("Una factura digitada necesita la fecha del documento.");
  }

  // ¿YA ESTABA DIGITADA? Misma terna que usa la conciliación: proveedor,
  // número y monto. Sin esto, digitar dos veces la misma factura crea dos
  // gastos y la clínica paga una y declara dos.
  // EL TOTAL SALE DE LAS LÍNEAS CUANDO LAS HAY. Lo que llegue en
  // `totalComprobante` con líneas presentes se ignora a propósito: el
  // total de una factura es la suma de lo que se compró.
  const conLineas = (datos.lineas ?? []).length > 0;
  const suma = conLineas ? await sumarLineas(db, datos.lineas!) : null;
  const total = suma ? suma.total : Number(datos.totalComprobante ?? 0);
  const impuesto = suma ? suma.impuesto : Number(datos.totalImpuesto ?? 0);
  if (!conLineas && !(total > 0)) {
    throw new Error(
      "Una factura de proveedor necesita su detalle: al menos una línea con qué se compró, cuánto y a qué precio."
    );
  }

  // ¿YA ESTABA DIGITADA? La terna es por CLÍNICA y no por emisor: una
  // clínica sin emisor electrónico tiene todas sus digitadas con
  // `emisor_id` nulo, y comparar por esa columna no distinguiría nada.
  const ya = await db.query<{ id: string }>(
    `SELECT id FROM fact_recibidos
      WHERE tenant_id = $1 AND digitado
        AND emisor_identificacion = $2
        AND COALESCE(consecutivo, '') = COALESCE($3, '')
        AND total_comprobante = $4::numeric
      LIMIT 1`,
    [
      tenantId,
      datos.emisorIdentificacion.trim(),
      datos.consecutivo?.trim() ?? null,
      String(total),
    ]
  );
  if (ya.rowCount) {
    return {
      id: ya.rows[0].id,
      clave: "",
      tipoComprobante: datos.tipoComprobante ?? null,
      emisorNombre: datos.emisorNombre,
      total: String(total),
      validacionOk: true,
      yaEstaba: true,
    };
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO fact_recibidos
       (tenant_id, emisor_id, clave, xml_recibido, digitado,
        emisor_nombre, emisor_identificacion, tipo_comprobante, consecutivo,
        fecha_emision, total_comprobante, total_impuesto, moneda,
        validacion_ok, validacion_detalle)
     VALUES ($1,$2,NULL,NULL,true,$3,$4,$5,$6,$7::timestamptz,$8::numeric,$9::numeric,$10,
             true, $11)
     RETURNING id`,
    [
      tenantId,
      emisorId,
      datos.emisorNombre.trim(),
      datos.emisorIdentificacion.trim(),
      datos.tipoComprobante ?? null,
      datos.consecutivo?.trim() ?? null,
      datos.fechaEmision,
      String(total),
      String(impuesto),
      (datos.moneda ?? "CRC").toUpperCase(),
      // `validacion_ok` en true y el motivo escrito: no hay XML que validar
      // contra el XSD, y dejarlo en false diría que el documento está mal.
      "Digitado a mano: no hay XML que validar contra el esquema de Hacienda.",
    ]
  );

  if (conLineas) {
    await guardarLineas(db, tenantId, r.rows[0].id, datos.lineas!);
  }

  return {
    id: r.rows[0].id,
    clave: "",
    tipoComprobante: datos.tipoComprobante ?? null,
    emisorNombre: datos.emisorNombre,
    total: String(total),
    validacionOk: true,
    yaEstaba: false,
  };
}

/**
 * ¿ESTE XML ES EL DE UNA FACTURA QUE YA SE DIGITÓ?
 *
 * La terna que definió Miguel: mismo proveedor, mismo número y mismo
 * monto. Las tres juntas, porque dos facturas del mismo proveedor con el
 * mismo número son la misma factura, y el monto es lo que lo confirma
 * cuando el número se tecleó mal.
 *
 * Devuelve el id de la digitada, o `null`.
 */
export async function digitadaQueConcilia(
  db: PoolClient,
  tenantId: string,
  datos: { emisorIdentificacion: string | null; consecutivo: string | null; total: string | null }
): Promise<string | null> {
  if (!datos.emisorIdentificacion || !datos.consecutivo || !datos.total) return null;
  const r = await db.query<{ id: string }>(
    // POR CLINICA Y NO POR EMISOR: las digitadas de una clinica sin
    // facturacion electronica tienen emisor_id nulo (migracion 326), asi
    // que ese filtro no encontraba ninguna y el XML creaba una segunda
    // fila, con el gasto duplicado.
    `SELECT id FROM fact_recibidos
      WHERE tenant_id = $1 AND digitado AND conciliado_en IS NULL
        -- La identificación se compara por dígitos: el XML la trae sin
        -- guiones y quien digita a veces los escribe.
        AND regexp_replace(COALESCE(emisor_identificacion,''), '\\D', '', 'g')
            = regexp_replace($2, '\\D', '', 'g')
        AND consecutivo = $3
        AND total_comprobante = $4::numeric
      LIMIT 1`,
    [tenantId, datos.emisorIdentificacion, datos.consecutivo, datos.total]
  );
  return r.rows[0]?.id ?? null;
}

/**
 * Le pone el XML y la clave a una factura que estaba digitada.
 *
 * **No crea una segunda fila**, que es el punto: la clínica ya registró
 * ese gasto, ya lo pagó y puede que ya lo haya metido al inventario. Lo
 * que llega es el papel electrónico de algo que ya existe.
 *
 * LAS LÍNEAS DEL XML MANDAN --decisión de Miguel del 20/12--. El XML es
 * el documento fiscal: si dice otra cantidad o otro precio que el papel
 * que alguien tecleó, el que vale es el XML.
 *
 * PERO LAS DIGITADAS NO SE BORRAN: con ellas se movió el inventario, y
 * borrarlas dejaría un movimiento sin la línea que lo explica. Quedan
 * marcadas `vigente = false` (migración 326), y la respuesta dice qué
 * cambió para que la pantalla lo muestre en vez de que alguien lo
 * descubra en un faltante de stock.
 */
export async function conciliarDigitadaConXml(
  db: PoolClient,
  tenantId: string,
  digitadaId: string,
  xml: string,
  personaId?: string | null
): Promise<{
  conciliada: boolean;
  clave: string | null;
  lineasDigitadas?: number;
  lineasDelXml?: number;
  diferencias?: Array<{
    descripcion: string;
    cantidadDigitada: number;
    precioDigitado: number;
  }>;
}> {
  const clave = leerCampo(xml, "Clave");
  if (!clave || !/^[a-zA-Z0-9]{50}$/.test(clave)) {
    throw new Error(
      "El XML no tiene una clave de 50 caracteres: no parece un comprobante electrónico de Costa Rica."
    );
  }
  const r = await db.query(
    `UPDATE fact_recibidos
        SET clave = $3, xml_recibido = $4, digitado = false,
            conciliado_en = now(), conciliado_por = $5
      WHERE tenant_id = $1 AND id = $2 AND digitado AND conciliado_en IS NULL`,
    [tenantId, digitadaId, clave, Buffer.from(xml, "utf8"), personaId ?? null]
  );
  if ((r.rowCount ?? 0) === 0) return { conciliada: false, clave };

  // LAS LÍNEAS DEL XML REEMPLAZAN A LAS DIGITADAS.
  const { lineasDelXml } = await import("./compraDesdeXml");
  const antes = await lineasDelRecibido(db, digitadaId);
  const delXml = lineasDelXml(xml);
  if (delXml.length > 0) {
    await guardarLineas(
      db,
      tenantId,
      digitadaId,
      delXml.map((l) => ({
        // El XML no dice si es producto o servicio: lo dice el CABYS, y
        // eso es una decisión de quien vincula. Entra como producto
        // --que es lo que una factura de proveedor trae-- y la pantalla
        // de vinculación resuelve cuál es cuál.
        tipo: "producto" as const,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precioUnitario: l.precioUnitario,
        codigoProveedor: l.codigoProveedor,
      })),
      "xml"
    );
  }
  const despues = await lineasDelRecibido(db, digitadaId);
  return {
    conciliada: true,
    clave,
    lineasDigitadas: antes.length,
    lineasDelXml: despues.length,
    // LO QUE NO COINCIDE, dicho. No se corrige solo.
    diferencias: delXml.length
      ? antes
          .filter(
            (a) =>
              !despues.some(
                (d) =>
                  d.descripcion === a.descripcion &&
                  d.cantidad === a.cantidad &&
                  d.precioUnitario === a.precioUnitario
              )
          )
          .map((a) => ({
            descripcion: a.descripcion,
            cantidadDigitada: a.cantidad,
            precioDigitado: a.precioUnitario,
          }))
      : [],
  };
}
