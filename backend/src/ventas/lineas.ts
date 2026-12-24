import { PoolClient } from "pg";
import { SolicitudCargo, agregarCargo } from "./cuentas";
import { devolverCargo } from "./aprobaciones";
import { DescuentoSobreElTope, validarDescuento } from "./descuentos";
import { precioVigente } from "../inventario/precios";

// ---------------------------------------------------------------------
// EDITAR Y QUITAR UNA LÍNEA DE LA CUENTA — ajustes del 2026-11-30, §6.
// ---------------------------------------------------------------------
//
// EL HALLAZGO DEL RELEVAMIENTO, que es lo que le da forma a todo esto:
// `agregarCargo` acepta `precioUnitario` **desde siempre y sin ningún
// control**. La pantalla de cobro nunca lo mandaba, así que nadie lo
// notó, pero el endpoint estaba abierto. Mientras tanto, el DESCUENTO
// tiene tres niveles de tope, motivo de catálogo, código de Hacienda y
// autorizador verificado (`ventas/descuentos.ts`).
//
// O sea: el camino controlado para cobrar menos que la lista estaba
// vigilado, y el camino de al lado —escribir otro precio— no.
//
// POR ESO, ACÁ, BAJAR EL PRECIO ES UN DESCUENTO. Si el precio nuevo es
// menor al que da la lista vigente, la diferencia pasa por
// `validarDescuento` igual que un descuento escrito a mano: mismo tope,
// mismo motivo, mismo código de Hacienda. Sin esto el tope sería
// decorativo —alcanzaría con escribir el precio ya rebajado— y el
// comprobante perdería el código que Hacienda pide para la rebaja.
//
// Subir el precio no regala nada, así que no pasa por el descuento; pero
// sigue pidiendo el permiso, porque cobrar distinto del catálogo es una
// decisión de la clínica y no del mostrador.
//
// ---------------------------------------------------------------------
// LA CANTIDAD DE UNA LÍNEA QUE YA MOVIÓ STOCK NO SE «EDITA»
// ---------------------------------------------------------------------
//
// Un cargo con `movimiento_id` ya sacó producto del estante. Cambiarle
// el número a mano dejaría el kardex diciendo una cosa y la cuenta otra,
// y el que revisa el arqueo no tendría forma de saber cuál de las dos es
// la verdad.
//
// Así que esa edición se hace como lo que de verdad es: se DEVUELVE la
// línea al lote del que salió —`devolverCargo`, el mismo camino que una
// anulación en caja y que quitar una línea de la atención— y se agrega
// una nueva con la cantidad corregida, todo en la transacción de la
// solicitud. El kardex queda con la verdad: salieron 3, volvieron 3,
// salieron 2.
// ---------------------------------------------------------------------

export interface EdicionDeLinea {
  cuentaId: string;
  cargoId: string;
  personaId?: string;
  cantidad?: number;
  precioUnitario?: number;
  descuento?: number;
  motivoDescuentoId?: string | null;
  descuentoCodigo?: string | null;
  descuentoAutorizadoPor?: string | null;
  /** El detalle que sale impreso en el comprobante. */
  descripcion?: string;
  /** Lo resuelve la ruta con el permiso `caja.precio_editar`. */
  puedeEditarPrecio: boolean;
  /**
   * EL DESCUENTO YA SE AUTORIZÓ EN OTRO DOCUMENTO (revisión de la tarde
   * del 2026-11-30, §5).
   *
   * Lo usa el beneficio de un referido: lo autorizó EL PROGRAMA cuando
   * el referido calificó, no el cajero. Es el mismo criterio que
   * `agregarCargo.descuentoYaAprobado` para un presupuesto aceptado —el
   * tope no se vuelve a mirar porque la decisión de cobrar menos ya se
   * tomó— y por el mismo motivo: sin esto, un programa de referidos del
   * 20 % chocaría con el tope del 10 % y el beneficio sería imposible de
   * aplicar.
   *
   * NO ES UNA PUERTA DE ESCAPE: el código del descuento sigue siendo
   * obligatorio, y el motivo también.
   */
  yaAprobado?: boolean;
}

export interface LineaEditada {
  /** El id después de la edición: cambia si hubo que reemplazar la línea. */
  cargoId: string;
  reemplazada: boolean;
  /** Qué se le dice al usuario, cuando hay algo que decirle. */
  aviso?: string;
}

/** Los datos de la línea que hacen falta para editarla. */
interface LineaActual {
  cuenta_id: string;
  cuenta_estado: string;
  presentacion_id: string | null;
  servicio_id: string | null;
  descripcion: string;
  cantidad: string;
  precio_unitario: string;
  descuento: string;
  movimiento_id: string | null;
  lista_precio_id: string | null;
  origen: string;
  origen_id: string | null;
  paciente_id: string | null;
  anulado_en: Date | null;
  de_un_paquete: boolean;
}

async function lineaParaEditar(
  db: PoolClient,
  cuentaId: string,
  cargoId: string
): Promise<LineaActual> {
  const r = await db.query<LineaActual>(
    `SELECT c.cuenta_id, cu.estado AS cuenta_estado, c.presentacion_id, c.servicio_id,
            c.descripcion, c.cantidad::text, c.precio_unitario::text, c.descuento::text,
            c.movimiento_id, c.lista_precio_id, c.origen, c.origen_id, c.paciente_id,
            c.anulado_en,
            -- UNA LÍNEA QUE UN PAQUETE YA TOCÓ NO SE EDITA EN LA CAJA.
            -- El pasivo del paquete se calculó sobre el valor reconocido
            -- de ese consumo y el cargo quedó en cero; cambiarle el
            -- precio desde acá dejaría el pasivo diciendo otra cosa.
            (EXISTS (SELECT 1 FROM fid_paquete_consumos pc WHERE pc.cargo_id = c.id)
             OR EXISTS (SELECT 1 FROM fid_paquetes pq WHERE pq.cargo_id = c.id)
             OR EXISTS (SELECT 1 FROM fid_beneficios b WHERE b.cargo_id = c.id)) AS de_un_paquete
       FROM vta_cargos c JOIN vta_cuentas cu ON cu.id = c.cuenta_id
      WHERE c.id = $1 AND c.cuenta_id = $2`,
    [cargoId, cuentaId]
  );
  if (r.rows.length === 0) throw new Error("Esa línea no está en esta cuenta.");
  const l = r.rows[0];
  if (l.anulado_en) throw new Error("Esa línea ya fue quitada de la cuenta.");
  if (l.cuenta_estado !== "abierta") {
    throw new Error(
      `La cuenta está «${l.cuenta_estado}»: una línea ya cobrada no se edita. Se anula el cobro.`
    );
  }
  if (l.de_un_paquete) {
    throw new Error(
      "Esa línea la cubre un paquete prepagado. Para cambiarla, deshaga el consumo desde el " +
        "panel de paquetes: editada acá, el saldo del paquete quedaría mintiendo."
    );
  }
  return l;
}

/**
 * LO QUE SE VA A GUARDAR, CALCULADO UNA SOLA VEZ.
 *
 * Lo usan `editarLinea` —que después lo escribe— y `vistaPreviaDeLinea`
 * —que solo lo muestra—. Si fueran dos cuentas, la pantalla podría
 * prometer un número y la caja guardar otro, que es exactamente el
 * defecto del 24/12: el modal comparaba el precio nuevo contra el de la
 * LÍNEA y el servidor contra el del CATÁLOGO, así que la vista previa
 * decía «no hay rebaja» y el servidor pedía un motivo.
 */
interface CalculoDeLinea {
  l: LineaActual;
  /** El precio del catálogo o de la lista vigente: la referencia real. */
  deLaLista: number;
  cantidad: number;
  /** El precio con el que queda la línea. Nunca por debajo del de lista. */
  precio: number;
  /** Lo que se bajó del precio, convertido en descuento. */
  rebajaPorPrecio: number;
  /** El descuento escrito a mano, sin la rebaja. */
  descuentoPedido: number;
  /** El descuento que se guarda: el escrito más la rebaja. */
  descuento: number;
  bruto: number;
}

async function calcularLinea(db: PoolClient, e: EdicionDeLinea): Promise<CalculoDeLinea> {
  const l = await lineaParaEditar(db, e.cuentaId, e.cargoId);

  const cantidad = e.cantidad ?? Number(l.cantidad);
  if (!(cantidad > 0)) throw new Error("La cantidad tiene que ser mayor que cero.");

  // -----------------------------------------------------------------
  // EL PRECIO
  // -----------------------------------------------------------------
  const tasable = l.presentacion_id
    ? { presentacionId: l.presentacion_id }
    : l.servicio_id
      ? { servicioId: l.servicio_id }
      : null;
  // Para un cargo manual no hay lista que consultar: su precio es el que
  // alguien escribió, y el precio de referencia es el que ya tenía.
  const deLaLista = tasable
    ? (await precioVigente(db, tasable, { listaId: l.lista_precio_id })).precio
    : Number(l.precio_unitario);

  let precio = Number(l.precio_unitario);
  let rebajaPorPrecio = 0;
  if (e.precioUnitario !== undefined && e.precioUnitario !== precio) {
    if (!e.puedeEditarPrecio) {
      throw new Error(
        "No tiene permiso para cambiar el precio de una línea. Puede aplicar un descuento con su " +
          "motivo, que es el camino con tope y autorización."
      );
    }
    if (e.precioUnitario < 0) throw new Error("Un precio no puede ser negativo.");
    if (e.precioUnitario < deLaLista) {
      // LA REBAJA SE GUARDA COMO DESCUENTO, Y LA LÍNEA QUEDA AL PRECIO
      // DE LA LISTA.
      //
      // Es la consecuencia práctica de «bajar el precio es un descuento
      // con otro nombre», y se nota en el comprobante: en vez de una
      // línea a 14 000 sin explicación, sale la de 15 000 con su rebaja
      // de 1 000 y el código que Hacienda pide. El cliente ve cuánto le
      // descontaron y la clínica puede medir lo que regaló.
      //
      // Guardar el precio bajo habría sido más simple y habría dejado el
      // tope de descuento sin nada que limitar.
      precio = deLaLista;
      rebajaPorPrecio = (deLaLista - e.precioUnitario) * cantidad;
    } else {
      // Subirlo no regala nada: se guarda como el precio que es.
      precio = e.precioUnitario;
    }
  }

  // -----------------------------------------------------------------
  // EL DESCUENTO, con la rebaja de precio sumada
  // -----------------------------------------------------------------
  const bruto = precio * cantidad;
  const descuentoPedido = e.descuento !== undefined ? e.descuento : Number(l.descuento);
  if (descuentoPedido < 0) throw new Error("Un descuento no puede ser negativo.");
  // EL DESCUENTO GUARDADO ES EL PEDIDO MÁS LA REBAJA DE PRECIO: son la
  // misma cosa y van a la misma columna. Dos columnas para «cuánto se le
  // bajó» serían dos números que un día no suman igual.
  const descuento = descuentoPedido + rebajaPorPrecio;
  if (descuento > bruto) throw new Error("El descuento no puede superar el valor de la línea.");

  return { l, deLaLista, cantidad, precio, rebajaPorPrecio, descuentoPedido, descuento, bruto };
}

export async function editarLinea(
  db: PoolClient,
  tenantId: string,
  e: EdicionDeLinea
): Promise<LineaEditada> {
  const { l, deLaLista, cantidad, precio, rebajaPorPrecio, descuento, bruto } =
    await calcularLinea(db, e);

  let codigoDescuento: string | null = null;
  let codigoDescuentoOtro: string | null = null;
  let naturaleza: string | null = null;
  let motivoId: string | null = e.motivoDescuentoId ?? null;

  const aControlar = descuento;
  if (aControlar > 0 && e.yaAprobado) {
    // YA AUTORIZADO EN OTRO DOCUMENTO: se exige el motivo —el
    // comprobante lo necesita igual— y no se vuelve a mirar el tope.
    if (!motivoId) {
      throw new Error(
        "Un descuento ya aprobado igual lleva su motivo: el comprobante electrónico lo exige."
      );
    }
    const m = await db.query<{
      codigo_hacienda: string;
      codigo_hacienda_otro: string | null;
      etiqueta: string;
    }>(
      `SELECT codigo_hacienda, codigo_hacienda_otro, etiqueta
         FROM vta_motivos_descuento WHERE id = $1 AND activo`,
      [motivoId]
    );
    if (m.rows.length === 0) {
      throw new Error("Ese motivo de descuento no existe o está desactivado.");
    }
    codigoDescuento = m.rows[0].codigo_hacienda;
    codigoDescuentoOtro = m.rows[0].codigo_hacienda_otro;
    naturaleza = m.rows[0].etiqueta;
  } else if (aControlar > 0) {
    const chequeo = await validarDescuento(db, tenantId, {
      // EL BRUTO DE REFERENCIA ES EL DE LA LISTA, no el precio ya
      // rebajado: si fuera el rebajado, el porcentaje del tope se
      // mediría contra el número que la rebaja acaba de bajar, y el tope
      // no limitaría nada.
      bruto: deLaLista * cantidad,
      descuento: aControlar,
      presentacionId: l.presentacion_id,
      servicioId: l.servicio_id,
      personaId: e.personaId,
      motivoId: e.motivoDescuentoId,
      codigoHacienda: e.descuentoCodigo,
      autorizadoPor: e.descuentoAutorizadoPor,
    });
    codigoDescuento = chequeo.codigoHacienda;
    codigoDescuentoOtro = chequeo.codigoHaciendaOtro;
    naturaleza = chequeo.etiqueta;
    motivoId = chequeo.motivoId;
  }

  // -----------------------------------------------------------------
  // LA CANTIDAD, cuando la línea ya movió stock
  // -----------------------------------------------------------------
  if (e.cantidad !== undefined && e.cantidad !== Number(l.cantidad) && l.movimiento_id) {
    await devolverCargo(
      db,
      tenantId,
      e.cargoId,
      `Corrección de la cantidad en caja: de ${Number(l.cantidad)} a ${cantidad}`
    );
    const nuevo = await agregarCargo(db, tenantId, {
      cuentaId: e.cuentaId,
      origen: l.origen as SolicitudCargo["origen"],
      origenId: l.origen_id ?? undefined,
      presentacionId: l.presentacion_id ?? undefined,
      servicioId: l.servicio_id ?? undefined,
      descripcion: e.descripcion ?? l.descripcion,
      pacienteId: l.paciente_id ?? undefined,
      cantidad,
      precioUnitario: e.precioUnitario !== undefined ? precio : undefined,
      descuento: descuento > 0 ? descuento : undefined,
      motivoDescuentoId: motivoId,
      descuentoCodigo: codigoDescuento ?? undefined,
      descuentoAutorizadoPor: e.descuentoAutorizadoPor ?? undefined,
      // EL DESCUENTO YA SE CONTROLÓ ARRIBA, contra el bruto de la lista.
      // Volver a validarlo acá lo mediría contra el precio nuevo, que es
      // el error que el comentario de `bruto` explica.
      descuentoYaAprobado: aControlar > 0,
      personaId: e.personaId,
      listaPrecioId: l.lista_precio_id,
    });
    await db.query(
      `UPDATE vta_cargos SET editado_en = now(), editado_por = $2, editado_antes = $3::jsonb
        WHERE id = $1`,
      [
        nuevo.id,
        e.personaId ?? null,
        JSON.stringify({
          reemplazaA: e.cargoId,
          cantidad: Number(l.cantidad),
          precioUnitario: Number(l.precio_unitario),
          descuento: Number(l.descuento),
          descripcion: l.descripcion,
        }),
      ]
    );
    return {
      cargoId: nuevo.id,
      reemplazada: true,
      aviso:
        `La línea movía inventario, así que se devolvió al lote y se volvió a cargar con ` +
        `${cantidad}. El kardex queda con la verdad, no con el número final.`,
    };
  }

  // -----------------------------------------------------------------
  // EL CASO SIMPLE: un UPDATE, con su rastro
  // -----------------------------------------------------------------
  await db.query(
    `UPDATE vta_cargos
        -- LOS CASTS NO SON DECORACION: el cuarto parametro se usa como
        -- monto y como comparacion, y sin el cast Postgres deduce «integer» de un
        -- lado y «numeric» del otro y rechaza la consulta entera.
        SET cantidad = $2::numeric, precio_unitario = $3::numeric, descuento = $4::numeric,
            descripcion = $5,
            descuento_codigo = CASE WHEN $4::numeric > 0 THEN $6 ELSE NULL END,
            descuento_codigo_otro = CASE WHEN $4::numeric > 0 THEN $7 ELSE NULL END,
            descuento_naturaleza = CASE WHEN $4::numeric > 0 THEN $8 ELSE NULL END,
            motivo_descuento_id = CASE WHEN $4::numeric > 0 THEN $9::uuid ELSE NULL END,
            descuento_autorizado_por = CASE WHEN $4::numeric > 0 THEN $10::uuid ELSE NULL END,
            editado_en = now(), editado_por = $11, editado_antes = $12::jsonb
      WHERE id = $1`,
    [
      e.cargoId,
      cantidad,
      precio,
      descuento,
      (e.descripcion ?? l.descripcion).slice(0, 200),
      codigoDescuento,
      codigoDescuentoOtro,
      naturaleza,
      motivoId,
      e.descuentoAutorizadoPor ?? null,
      e.personaId ?? null,
      JSON.stringify({
        cantidad: Number(l.cantidad),
        precioUnitario: Number(l.precio_unitario),
        descuento: Number(l.descuento),
        descripcion: l.descripcion,
      }),
    ]
  );

  return {
    cargoId: e.cargoId,
    reemplazada: false,
    aviso:
      rebajaPorPrecio > 0
        ? "La línea quedó al precio de la lista con la diferencia registrada como DESCUENTO, con " +
          "su motivo y su código. Así el comprobante dice cuánto se le rebajó, en vez de mostrar " +
          "un precio más bajo sin explicación."
        : undefined,
  };
}

/**
 * QUÉ IMPIDE GUARDAR ESTA LÍNEA, cuando algo lo impide.
 *
 * No es un texto suelto: la pantalla necesita SABER QUÉ CLASE de freno
 * es para poder ofrecer la salida. Con un `string` solo podía mostrar el
 * error y dejar a quien cobra sin nada que hacer, que es el defecto que
 * Medicavet reportó el 24/12.
 */
export type BloqueoDeLinea =
  | {
      /** Falta el motivo de la rebaja. Se resuelve en el mismo modal. */
      tipo: "falta_motivo";
      mensaje: string;
    }
  | {
      /** Pasa el tope de descuento. Se resuelve pidiendo aprobación. */
      tipo: "sobre_el_tope";
      mensaje: string;
      topePct: number;
      pctPedido: number;
      /** `clinica`, `rol`, `producto`, `servicio` o `motivo`. */
      origen: string;
      /** Lo que se está rebajando, para la solicitud de aprobación. */
      monto: number;
    }
  | {
      /** Cualquier otra regla: se muestra tal cual la dice el dominio. */
      tipo: "otro";
      mensaje: string;
    };

export interface VistaPreviaDeLinea {
  /** El precio del catálogo o de la lista vigente. */
  precioLista: number;
  /** Con qué precio queda la línea: nunca por debajo del de lista. */
  precioQueQueda: number;
  /** Cuánto de la rebaja de precio se guarda como descuento. */
  rebajaPorPrecio: number;
  /** El descuento escrito a mano. */
  descuentoPedido: number;
  /** El descuento total que se guardaría. */
  descuentoTotal: number;
  bruto: number;
  neto: number;
  /** Si hay rebaja, el motivo es obligatorio. */
  exigeMotivo: boolean;
  bloqueo: BloqueoDeLinea | null;
}

/**
 * Lo que pasaría si se guardara, SIN GUARDAR NADA.
 *
 * Existe por el defecto del 2026-12-24: el modal calculaba la rebaja
 * contra el precio de la LÍNEA y el servidor contra el del CATÁLOGO. Con
 * recepción —que recién tiene `caja.precio_editar`— eso se volvió
 * visible: bajar el precio no guardaba y la pantalla no decía por qué.
 *
 * Ahora la pantalla pregunta y muestra EXACTAMENTE lo que la caja va a
 * hacer, porque es la misma función la que lo calcula.
 */
export async function vistaPreviaDeLinea(
  db: PoolClient,
  tenantId: string,
  e: EdicionDeLinea
): Promise<VistaPreviaDeLinea> {
  const c = await calcularLinea(db, e);
  const base: Omit<VistaPreviaDeLinea, "bloqueo"> = {
    precioLista: c.deLaLista,
    precioQueQueda: c.precio,
    rebajaPorPrecio: c.rebajaPorPrecio,
    descuentoPedido: c.descuentoPedido,
    descuentoTotal: c.descuento,
    bruto: c.bruto,
    neto: Math.max(0, c.bruto - c.descuento),
    exigeMotivo: c.descuento > 0,
  };
  if (c.descuento <= 0) return { ...base, bloqueo: null };
  if (e.yaAprobado) {
    return {
      ...base,
      bloqueo: e.motivoDescuentoId
        ? null
        : {
            tipo: "falta_motivo",
            mensaje:
              "Un descuento ya aprobado igual lleva su motivo: el comprobante electrónico lo exige.",
          },
    };
  }

  // SE LLAMA A LA MISMA VALIDACIÓN QUE AL GUARDAR, y se traduce lo que
  // lanza. `validarDescuento` solo lee, así que preguntarle no cambia
  // nada; y preguntarle a ELLA —en vez de reproducir sus reglas acá— es
  // lo que garantiza que la pantalla no prometa algo que el guardado
  // después rechace.
  try {
    await validarDescuento(db, tenantId, {
      bruto: c.deLaLista * c.cantidad,
      descuento: c.descuento,
      presentacionId: c.l.presentacion_id,
      servicioId: c.l.servicio_id,
      personaId: e.personaId,
      motivoId: e.motivoDescuentoId,
      codigoHacienda: e.descuentoCodigo,
      autorizadoPor: e.descuentoAutorizadoPor,
    });
    return { ...base, bloqueo: null };
  } catch (err) {
    if (err instanceof DescuentoSobreElTope) {
      return {
        ...base,
        bloqueo: {
          tipo: "sobre_el_tope",
          mensaje: err.message,
          topePct: err.topePct,
          pctPedido: err.pctPedido,
          origen: err.origen,
          monto: c.descuento,
        },
      };
    }
    const mensaje = err instanceof Error ? err.message : "No se puede guardar la línea.";
    // El motivo faltante se distingue porque tiene arreglo en el mismo
    // modal: la pantalla muestra el selector y no un error sin salida.
    return {
      ...base,
      bloqueo: {
        tipo: !e.motivoDescuentoId ? "falta_motivo" : "otro",
        mensaje,
      },
    };
  }
}

/**
 * Quitar una línea de la cuenta.
 *
 * NO BORRA: anula y devuelve el producto a su lote, por `devolverCargo`,
 * que es el mismo camino que una anulación en caja y que quitar una
 * línea de la atención. Tres formas de deshacer un cargo serían tres que
 * un día no coinciden.
 */
export async function quitarLinea(
  db: PoolClient,
  tenantId: string,
  datos: { cuentaId: string; cargoId: string; motivo?: string }
): Promise<Record<string, unknown>> {
  await lineaParaEditar(db, datos.cuentaId, datos.cargoId);
  return devolverCargo(
    db,
    tenantId,
    datos.cargoId,
    datos.motivo?.trim() || "Quitada de la cuenta en caja antes de cobrar"
  );
}
