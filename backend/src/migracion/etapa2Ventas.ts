import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import {
  FilaLeida,
  claveDeOrigen,
  normalizarFecha,
  normalizarNombre,
  vacioSiNoAporta,
} from "./lectores";
import { OpcionesEtapa2, ResumenEtapa2, leerArchivo, normalizarItem, vencimientoDe } from "./etapa2";
import { ConsultaImportada, ItemClasificado } from "./etapa2Carga";
import { hoyEnLaClinica } from "../fecha";

import { propietarioPorNombreExactoYUnico } from "../ventas/clienteDeLaCuenta";
import { yaExisteLaAplicacion } from "./preventivosDuplicados";
// ---------------------------------------------------------------------
// LAS VENTAS HISTÓRICAS Y EL CRUCE QUE PRODUCE LAS APLICACIONES
// — prompt 21b, §2 y §3.
// ---------------------------------------------------------------------

function col(fila: FilaLeida, ...nombres: string[]): string {
  for (const n of nombres) {
    const clave = Object.keys(fila).find((k) => k.toLowerCase().trim() === n.toLowerCase());
    if (clave && fila[clave] !== undefined) return fila[clave];
  }
  return "";
}

function numero(crudo: string): number {
  const limpio = (crudo ?? "").replace(/[^\d,.-]/g, "").replace(/,/g, "");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : 0;
}

function archivoQueEmpiezaCon(carpeta: string, prefijo: string): string | null {
  if (!fs.existsSync(carpeta)) return null;
  const f = fs
    .readdirSync(carpeta)
    .find((x) => x.toLowerCase().startsWith(prefijo) && /\.xlsx?$/i.test(x));
  return f ? path.join(carpeta, f) : null;
}

async function anotarPendiente(
  db: PoolClient,
  o: OpcionesEtapa2,
  datos: {
    cola: string;
    entidad: string;
    origenId?: string | null;
    destinoId?: string | null;
    detalle: string;
    candidatos?: unknown[];
  }
): Promise<void> {
  if (o.modo !== "aplicado") return;
  await db.query(
    `INSERT INTO mig_pendientes
       (tenant_id, lote_id, cola, entidad, origen_id, destino_id, detalle, candidatos)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      o.tenantId,
      o.loteId,
      datos.cola,
      datos.entidad,
      datos.origenId ?? null,
      datos.destinoId ?? null,
      datos.detalle,
      JSON.stringify(datos.candidatos ?? []),
    ]
  );
}

/**
 * Qué se declara como motivo de un descuento que vino importado.
 *
 * Uno solo y compartido con la importación diaria: dos textos distintos
 * para el mismo hecho serían dos cosas que explicar en una auditoría.
 */
export const MOTIVO_DEL_DESCUENTO_IMPORTADO =
  "Descuento traído de Digital Vet; el motivo no quedó registrado en el origen";

export interface LineaDeVenta {
  documento: string;
  /** «Factura electrónica», «Tiquete electrónico». Parte de la clave. */
  tipoDocumento: string;
  fecha: string;
  clienteOrigenId: string | null;
  clienteNombre: string | null;
  item: string;
  itemNormalizado: string;
  cantidad: number;
  precio: number;
  /** Lo rebajado en esta línea, ya multiplicado por la cantidad. */
  descuento: number;
  iva: number;
}

/**
 * QUÉ IDENTIFICA UN DOCUMENTO DE DIGITAL VET.
 *
 * El número **solo** no alcanza, y esto no es teórico: en los archivos
 * de Medicavet hay **1 024 números** que aparecen con más de un tipo o
 * más de un año —la numeración de tiquetes y la de facturas arrancan
 * las dos en 1 cada año—. Con la clave vieja esos documentos cayeron en
 * la misma cuenta: 1 024 cuentas de producción tienen cargos de días
 * distintos, que es la huella de la fusión.
 *
 * El año sale de la fecha de la línea y no de la columna «Año»: el
 * reporte diario no la trae y la fecha sí.
 */
export function claveDelDocumento(l: {
  tipoDocumento?: string;
  documento: string;
  fecha: string;
  clienteNombre?: string | null;
}): string {
  const tipo = (l.tipoDocumento ?? "").trim().toLowerCase() || "sin tipo";
  const anio = l.fecha.slice(0, 4);
  // Sin número no hay documento que identificar: se agrupa por día y
  // cliente, como antes, para no juntar ventas que no tienen que ver.
  if (!l.documento) return `${tipo}|${anio}|s/n|${l.fecha}|${l.clienteNombre ?? "mostrador"}`;
  return `${tipo}|${anio}|${l.documento}`;
}

export function leerLineasDeVenta(carpeta: string): FilaLeida[] {
  const ruta = archivoQueEmpiezaCon(carpeta, "ventas");
  if (!ruta) return [];
  return leerArchivo(ruta, "Detalle", "el reporte de ventas");
}

/**
 * Una línea de venta, con los nombres de columna REALES del reporte.
 *
 * Confirmados el 2026-12-03 leyendo los encabezados del archivo de
 * Medicavet: «No. documento», «Ítem», «Precio unitario», «Total con
 * IVA»…
 *
 * LO QUE NO TRAE ES EL ID DEL CLIENTE: solo su nombre. Por eso el cruce
 * une por nombre normalizado y, cuando ese nombre corresponde a más de
 * un cliente, no elige: deja la venta sin cliente y lo reporta.
 */
export function normalizarLinea(fila: FilaLeida): LineaDeVenta | null {
  const fecha = normalizarFecha(col(fila, "Fecha", "fecha"));
  const item = vacioSiNoAporta(
    col(fila, "Ítem", "Item", "item", "Descripcion", "Descripción", "Producto")
  );
  if (!fecha || !item) return null;
  // EL DESCUENTO VIENE DE DOS MANERAS y hay que elegir una sola: el de
  // línea ya está multiplicado por la cantidad y el unitario no. Se
  // midió en los archivos reales (3 642 líneas con descuento): el
  // «Total con IVA» del archivo cuadra con `unitario × cantidad −
  // descuento de línea + IVA` en las 3 642, o sea que el descuento de
  // línea es el bueno y el total del origen ya viene neto.
  const descuentoLinea = numero(col(fila, "Descuento línea", "Descuento linea", "descuentolinea"));
  const descuentoUnitario = numero(col(fila, "Descuento unitario", "descuentounitario"));
  const cantidadLeida = numero(col(fila, "Cantidad", "cantidad")) || 1;

  return {
    documento: (
      col(fila, "No. documento", "documento", "Documento", "factura", "Factura") || ""
    ).trim(),
    tipoDocumento: (col(fila, "Tipo documento", "Tipo Documento", "tipodocumento", "Tipo") || "").trim(),
    descuento: descuentoLinea || descuentoUnitario * cantidadLeida,
    fecha,
    clienteOrigenId: (col(fila, "cliente id", "ClienteId", "id cliente") || "").trim() || null,
    clienteNombre: vacioSiNoAporta(col(fila, "Cliente", "cliente")),
    item,
    itemNormalizado: normalizarItem(item),
    cantidad: numero(col(fila, "Cantidad", "cantidad")) || 1,
    // EL PRECIO ES EL UNITARIO SIN IVA. «Monto cobrado» y «Total con
    // IVA» son de la línea entera, y multiplicarlos por la cantidad
    // daría el total al cuadrado.
    precio: numero(col(fila, "Precio unitario", "precio", "Precio")),
    iva: numero(col(fila, "IVA", "iva", "impuesto")),
  };
}

// =====================================================================
// LAS VENTAS
// =====================================================================

export async function cargarVentas(
  db: PoolClient,
  o: OpcionesEtapa2,
  lineas: LineaDeVenta[],
  resumen: ResumenEtapa2
): Promise<void> {
  const clientes = await db.query<{ id: string; origen_id: string | null; nombre: string }>(
    `SELECT id, origen_id, nombre FROM propietarios WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const porOrigen = new Map(
    clientes.rows.filter((c) => c.origen_id).map((c) => [c.origen_id as string, c.id])
  );
  const porNombre = new Map<string, string[]>();
  for (const c of clientes.rows) {
    const n = normalizarNombre(c.nombre);
    porNombre.set(n, [...(porNombre.get(n) ?? []), c.id]);
  }

  // El catálogo, para ligar lo vendido.
  const servicios = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_servicios WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const servicioPorNombre = new Map(
    servicios.rows.map((s) => [normalizarItem(s.nombre), s.id])
  );

  // Las líneas se agrupan por documento: un documento es una cuenta.
  // La clave es tipo + año + número; ver `claveDelDocumento`.
  const porDocumento = new Map<string, LineaDeVenta[]>();
  for (const l of lineas) {
    const clave = claveDelDocumento(l);
    porDocumento.set(clave, [...(porDocumento.get(clave) ?? []), l]);
  }
  resumen.ventas.documentos = porDocumento.size;

  const sinCatalogo = new Set<string>();

  for (const [clave, suyas] of porDocumento) {
    const primera = suyas[0];
    const mes = primera.fecha.slice(0, 7);
    // NETO, no bruto: si el descuento no se resta, la venta de Medicavet
    // queda inflada en lo que la clínica regaló (₡6,6 millones en seis
    // años, medidos en los archivos).
    const totalDoc = suyas.reduce((a, l) => a + l.cantidad * l.precio - l.descuento, 0);
    resumen.ventas.porMes[mes] = (resumen.ventas.porMes[mes] ?? 0) + totalDoc;

    let propietarioId: string | null = null;
    if (primera.clienteOrigenId) propietarioId = porOrigen.get(primera.clienteOrigenId) ?? null;
    if (!propietarioId && primera.clienteNombre) {
      const posibles = porNombre.get(normalizarNombre(primera.clienteNombre)) ?? [];
      if (posibles.length === 1) propietarioId = posibles[0];
    }
    if (!propietarioId) resumen.ventas.sinCliente += 1;

    if (o.modo === "ensayo") {
      resumen.ventas.creadas += 1;
      for (const l of suyas) {
        if (!servicioPorNombre.has(l.itemNormalizado)) sinCatalogo.add(l.item);
      }
      continue;
    }

    const ya = await db.query<{ id: string }>(
      `SELECT id FROM vta_cuentas
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [o.tenantId, clave]
    );
    if (ya.rows[0]) {
      resumen.ventas.yaEstaban += 1;
      continue;
    }

    // COBRADA Y SIN SESIÓN DE CAJA. Una venta de 2021 no se cobra hoy
    // ni pertenece al arqueo de nadie: `sesion_id` en nulo es lo que la
    // deja fuera del cierre del día, y `cerrada_en` con su fecha real
    // es lo que la pone en el mes que le toca para la estacionalidad.
    // EL NÚMERO SE CALCULA, no se copia del origen: `vta_cuentas.numero`
    // es un entero y los documentos de Digital Vet son «F-001». Se toma
    // el siguiente de la clínica, igual que una cuenta nueva — el
    // documento del otro sistema no se pierde: vive en `origen_id`, con
    // su tipo y su año («factura electrónica|2025|1»), que es lo que lo
    // identifica de verdad.
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas
         (tenant_id, numero, propietario_id, cliente_nombre, estado, sesion_id,
          abierta_en, cerrada_en, origen_sistema, origen_id, importado_en)
       VALUES ($1,
               (SELECT COALESCE(max(numero), 0) + 1 FROM vta_cuentas WHERE tenant_id = $1),
               $2,$3,'cobrada',NULL,
               $4::date::timestamptz, $4::date::timestamptz, 'digital_vet', $5, now())
       RETURNING id`,
      [o.tenantId, propietarioId, primera.clienteNombre, primera.fecha, clave]
    );

    for (const l of suyas) {
      const servicioId = servicioPorNombre.get(l.itemNormalizado) ?? null;
      if (!servicioId) sinCatalogo.add(l.item);
      await db.query(
        // EL DESCUENTO VA CON SU CÓDIGO, que la base exige
        // (`vta_cargos_descuento_con_naturaleza`): un descuento sin
        // motivo no se puede declarar en una factura electrónica.
        // Digital Vet NO registra por qué se descontó, así que el
        // código honesto es «99 — otros» con la naturaleza diciendo de
        // dónde vino. Inventarle «cliente frecuente» sería declararle a
        // Hacienda un motivo que nadie eligió.
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad,
            precio_unitario, descuento, descuento_codigo, descuento_naturaleza, creado_en)
         VALUES ($1,$2,'manual',$3,$4,$5,$6,$7,$8,$9,$10::date::timestamptz)`,
        [
          o.tenantId,
          cuenta.rows[0].id,
          servicioId,
          l.item,
          l.cantidad,
          l.precio,
          l.descuento,
          l.descuento > 0 ? "99" : null,
          l.descuento > 0 ? MOTIVO_DEL_DESCUENTO_IMPORTADO : null,
          l.fecha,
        ]
      );
    }
    resumen.ventas.creadas += 1;
  }

  resumen.ventas.itemsSinCatalogo = sinCatalogo.size;
  for (const item of [...sinCatalogo].slice(0, 200)) {
    await anotarPendiente(db, o, {
      cola: "item_sin_catalogo",
      entidad: "servicio",
      detalle:
        `«${item}» se vendió pero no coincide con ningún servicio del catálogo. La venta se ` +
        `cargó igual, con el nombre tal como venía.`,
    });
  }
}

// =====================================================================
// EL CRUCE: DE QUÉ MASCOTA ES CADA VACUNA
// =====================================================================

/**
 * Las tres situaciones, y por qué cada una termina donde termina.
 *
 * | Lo que hay | Qué se hace | Por qué |
 * |---|---|---|
 * | Venta Y consulta el mismo día (±1) | **Confirmada**, con la mascota de la consulta | Las dos fuentes dicen lo mismo |
 * | Solo venta, y el cliente tiene UNA mascota | **Confirmada** | No hay otra posible |
 * | Solo venta, varias mascotas | **Cola**, con las candidatas | Elegir una sería adivinar |
 * | Solo consulta, sin venta | **Probable** | Pasa de verdad —cortesía, paquete, producto del cliente— pero el texto puede estar diciendo otra cosa |
 *
 * EL ±1 DÍA no es una tolerancia caprichosa: la consulta se escribe el
 * día de la visita y la factura a veces se emite al día siguiente,
 * sobre todo cuando el cliente deja la mascota internada.
 */
export async function cruzarAplicaciones(
  db: PoolClient,
  o: OpcionesEtapa2,
  lineas: LineaDeVenta[],
  consultas: ConsultaImportada[],
  items: Map<string, ItemClasificado>,
  resumen: ResumenEtapa2
): Promise<void> {
  // EL DÍA DE LA CLÍNICA, no el del servidor (D-010). Acá decide si un
  // vencimiento «es futuro», y en Costa Rica después de las 18:00 el
  // servidor ya está en el día siguiente: un vencimiento de hoy pasaría
  // a contarse como pasado y el informe diría que hay menos avisos de
  // los que va a haber.
  const hoy = await hoyEnLaClinica(db, o.tenantId);

  // Las mascotas de cada cliente, para decidir si hay una sola posible.
  const mascotas = await db.query<{
    id: string;
    propietario_id: string;
    nombre: string;
    especie: string;
  }>(`SELECT id, propietario_id, nombre, especie FROM pacientes WHERE tenant_id = $1`, [
    o.tenantId,
  ]);
  const porDueno = new Map<string, Array<{ id: string; nombre: string; especie: string }>>();
  for (const m of mascotas.rows) {
    porDueno.set(m.propietario_id, [
      ...(porDueno.get(m.propietario_id) ?? []),
      { id: m.id, nombre: m.nombre, especie: m.especie },
    ]);
  }

  const clientes = await db.query<{ id: string; origen_id: string | null; nombre: string }>(
    `SELECT id, origen_id, nombre FROM propietarios WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const clientePorOrigen = new Map(
    clientes.rows.filter((c) => c.origen_id).map((c) => [c.origen_id as string, c.id])
  );
  const clientePorNombre = new Map<string, string[]>();
  for (const c of clientes.rows) {
    const n = normalizarNombre(c.nombre);
    clientePorNombre.set(n, [...(clientePorNombre.get(n) ?? []), c.id]);
  }

  // Las consultas con mención, indexadas por paciente y fecha, para
  // encontrar la del mismo día en una pasada.
  const consultaPorFecha = new Map<string, ConsultaImportada[]>();
  for (const c of consultas) {
    if (c.menciones.length === 0 || !c.pacienteId) continue;
    consultaPorFecha.set(c.fecha, [...(consultaPorFecha.get(c.fecha) ?? []), c]);
  }

  const diasVecinos = (fecha: string): string[] => {
    const d = new Date(`${fecha}T12:00:00Z`);
    const antes = new Date(d);
    antes.setUTCDate(antes.getUTCDate() - 1);
    const despues = new Date(d);
    despues.setUTCDate(despues.getUTCDate() + 1);
    return [antes.toISOString().slice(0, 10), fecha, despues.toISOString().slice(0, 10)];
  };

  const yaEscritas = new Set<string>();
  /** Las que no se pueden asignar porque el cliente no tiene mascotas. */
  let sinMascotaConocida = 0;
  /** Las que una aplicación posterior del mismo tipo ya dejó atrás. */
  let superadasPorUnaPosterior = 0;
  /** La última de cada (cliente, tipo): es la única que hay que revisar. */
  const ultimaPorClienteYTipo = new Map<
    string,
    {
      fecha: string;
      item: string;
      documento: string;
      clienteNombre: string | null;
      candidatos: Array<{ pacienteId: string; nombre: string; especie: string }>;
    }
  >();

  for (const l of lineas) {
    const item = items.get(l.itemNormalizado);
    if (!item || (item.tipo !== "vacunacion" && item.tipo !== "desparasitacion")) continue;

    let clienteId: string | null = l.clienteOrigenId
      ? clientePorOrigen.get(l.clienteOrigenId) ?? null
      : null;
    if (!clienteId && l.clienteNombre) {
      const posibles = clientePorNombre.get(normalizarNombre(l.clienteNombre)) ?? [];
      if (posibles.length === 1) clienteId = posibles[0];
    }

    const suyas = clienteId ? porDueno.get(clienteId) ?? [] : [];

    // ¿Hay una consulta de ese cliente, con mención del mismo tipo, en
    // la ventana de tres días?
    let pacienteId: string | null = null;
    let origenDato: "venta" | "ambos" = "venta";
    for (const dia of diasVecinos(l.fecha)) {
      const candidatas = (consultaPorFecha.get(dia) ?? []).filter(
        (c) =>
          c.menciones.some((m) => m.tipo === item.tipo) &&
          suyas.some((s) => s.id === c.pacienteId)
      );
      if (candidatas.length === 1) {
        pacienteId = candidatas[0].pacienteId;
        origenDato = "ambos";
        break;
      }
    }

    if (!pacienteId && suyas.length === 1) {
      pacienteId = suyas[0].id;
      origenDato = "venta";
    }

    if (!pacienteId) {
      // ---------------------------------------------------------------
      // DOS SITUACIONES DISTINTAS, Y SOLO UNA ES TRABAJO
      // ---------------------------------------------------------------
      //
      // El primer ensayo con los datos reales dejó 5 378 filas en esta
      // cola. Nadie va a revisar 5 378 filas, y la mayoría no se podía
      // revisar: eran de clientes SIN NINGUNA mascota cargada —el
      // reporte de pacientes trae 526 para 2 939 clientes—, así que la
      // fila ofrecía elegir entre cero candidatas.
      //
      // Una cola que no se puede trabajar no es una cola: es ruido que
      // esconde las filas que sí se pueden resolver.
      //
      //   · SIN mascotas → se cuenta y se informa junto, una sola línea.
      //     No hay nada que elegir.
      //   · CON varias → va a la cola, pero **solo la última de cada
      //     tipo por cliente**. Es lo que pide el prompt y es la que
      //     fija el próximo vencimiento; las anteriores ya están
      //     superadas por esa.
      resumen.aplicaciones.porAsignar += 1;
      if (suyas.length === 0) {
        sinMascotaConocida += 1;
        continue;
      }
      const clave = `${clienteId}|${item.tipo}`;
      const anterior = ultimaPorClienteYTipo.get(clave);
      if (!anterior || l.fecha > anterior.fecha) {
        ultimaPorClienteYTipo.set(clave, {
          fecha: l.fecha,
          item: l.item,
          documento: l.documento,
          clienteNombre: l.clienteNombre,
          candidatos: suyas.map((x) => ({
            pacienteId: x.id,
            nombre: x.nombre,
            especie: x.especie,
          })),
        });
      } else {
        superadasPorUnaPosterior += 1;
      }
      continue;
    }

    // Una línea puede valer por dos aplicaciones («MULTIPLE + RABIA»).
    for (let i = 0; i < item.aplicaciones; i += 1) {
      const origenId = claveDeOrigen(l.documento || l.fecha, l.itemNormalizado, i);
      if (yaEscritas.has(origenId)) continue;

      // ¿YA ESTÁ ESTA APLICACIÓN? (4f, 15/12)
      //
      // La deduplicación de arriba es por `origen_id`: el documento y la
      // línea de donde salió. Funciona para no cargar dos veces el mismo
      // papel, pero la misma dosis llega por dos papeles distintos —la
      // venta y el expediente, o dos líneas de la misma factura— y así se
      // escribieron 527 filas de más en Medicavet.
      //
      // Y HAY UN SEGUNDO CAMINO, que es este mismo bucle: la regla
      // «MULTIPLE + RABIA» vale por dos aplicaciones, pero las dos
      // escriben el MISMO texto en `vacuna`, así que las dos cubren las
      // mismas series y la segunda es una copia de la primera. Una sola
      // fila ya cubre las dos vacunas —`prev_series_de_vacuna` las
      // resuelve del texto—, así que acá se queda en una.
      if (
        o.modo === "aplicado" &&
        (await yaExisteLaAplicacion(db, o.tenantId, {
          pacienteId,
          tipo: item.tipo,
          fechaAplicacion: l.fecha,
          vacuna: item.tipo === "vacunacion" ? item.origen.slice(0, 100) : null,
          subtipo: item.tipo === "desparasitacion" ? item.subtipo : null,
        }))
      ) {
        resumen.aplicaciones.yaEstaban = (resumen.aplicaciones.yaEstaban ?? 0) + 1;
        continue;
      }

      yaEscritas.add(origenId);

      const proxima = vencimientoDe(
        item.tipo as "vacunacion" | "desparasitacion",
        item.subtipo ?? undefined,
        l.fecha
      );
      if (proxima > hoy) resumen.aplicaciones.vencimientosFuturos += 1;
      if (item.tipo === "vacunacion") resumen.aplicaciones.vacunas += 1;
      else resumen.aplicaciones.desparasitaciones += 1;
      resumen.aplicaciones.confirmadas += 1;

      if (o.modo !== "aplicado") continue;

      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, subtipo_desparasitacion, producto_desparasitacion, historico,
            origen_sistema, origen_id, importado_en, origen_dato, confianza, creado_en)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true,'digital_vet',$9,now(),$10,'confirmada',
                 $4::date::timestamptz)
         ON CONFLICT DO NOTHING`,
        [
          o.tenantId,
          pacienteId,
          item.tipo,
          l.fecha,
          proxima,
          // `vacuna` y `producto_desparasitacion` son varchar(100), y el
          // nombre de un producto real puede pasarse: «NEXGARD SPECTRA
          // PERROS DE 15,1 A 30 KG CAJA CON 3 TABLETAS MASTICABLES».
          // Se corta en el límite real de la columna en vez de dejar
          // que reviente la carga entera.
          item.tipo === "vacunacion" ? item.origen.slice(0, 100) : null,
          item.tipo === "desparasitacion" ? item.subtipo : null,
          item.tipo === "desparasitacion" ? item.origen.slice(0, 100) : null,
          origenId,
          origenDato,
        ]
      );
    }
  }

  // --- La cola, ya depurada ----------------------------------------
  for (const [, u] of ultimaPorClienteYTipo) {
    await anotarPendiente(db, o, {
      cola: "aplicacion_por_asignar",
      entidad: "paciente",
      origenId: u.documento || null,
      detalle:
        `«${u.item}» del ${u.fecha}${u.clienteNombre ? ` (cliente ${u.clienteNombre})` : ""}: ` +
        `no se pudo saber a cuál mascota se le aplicó. Es la ÚLTIMA de su tipo para este ` +
        `cliente, así que es la que fija el próximo vencimiento.`,
      candidatos: u.candidatos,
    });
  }

  resumen.aplicaciones.sinMascotaConocida = sinMascotaConocida;
  resumen.aplicaciones.superadasPorUnaPosterior = superadasPorUnaPosterior;

  if (sinMascotaConocida > 0) {
    resumen.senales.push(
      `${sinMascotaConocida} aplicaciones son de clientes que no tienen NINGUNA mascota ` +
        `cargada, así que no hay a quién asignárselas. No están en la cola —no habría nada ` +
        `que elegir—: aparecerán cuando esos clientes traigan a su mascota y se le abra la ` +
        `ficha. La venta sí quedó registrada.`
    );
  }
  if (superadasPorUnaPosterior > 0) {
    resumen.senales.push(
      `${superadasPorUnaPosterior} aplicaciones por asignar quedaron fuera de la cola porque ` +
        `hay otra posterior del mismo tipo para el mismo cliente: resolver la última es lo que ` +
        `fija el vencimiento, y lo anterior ya está superado.`
    );
  }

  // --- Lo que solo dice el expediente -------------------------------
  //
  // Sin venta detrás: cortesía, parte de un paquete, o producto que
  // trajo el cliente. Pasa de verdad, así que se carga; pero el texto
  // puede estar diciendo otra cosa, así que queda PROBABLE y la clínica
  // la confirma en la próxima visita.
  for (const c of consultas) {
    if (!c.pacienteId) continue;
    for (const [i, m] of c.menciones.entries()) {
      const origenId = claveDeOrigen("exp", c.origenId, m.tipo, i);
      if (yaEscritas.has(origenId)) continue;

      // Si ya hay una del mismo tipo para esa mascota ese día, viene de
      // la venta y ya está confirmada: no se duplica.
      if (o.modo === "aplicado") {
        const ya = await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM cuidados_preventivos
            WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = $3
              AND fecha_aplicacion = $4::date`,
          [o.tenantId, c.pacienteId, m.tipo, c.fecha]
        );
        if (Number(ya.rows[0].n) > 0) continue;
      }

      yaEscritas.add(origenId);
      resumen.aplicaciones.probables += 1;
      if (m.tipo === "vacunacion") resumen.aplicaciones.vacunas += 1;
      else resumen.aplicaciones.desparasitaciones += 1;

      const proxima = vencimientoDe(m.tipo, m.subtipo, c.fecha);
      if (proxima > hoy) resumen.aplicaciones.vencimientosFuturos += 1;

      if (o.modo !== "aplicado") continue;
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, subtipo_desparasitacion, historico,
            origen_sistema, origen_id, importado_en, origen_dato, confianza, creado_en)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,true,'digital_vet',$8,now(),'expediente','probable',
                 $4::date::timestamptz)
         ON CONFLICT DO NOTHING`,
        [
          o.tenantId,
          c.pacienteId,
          m.tipo,
          c.fecha,
          proxima,
          m.tipo === "vacunacion" ? m.texto.slice(0, 100) : null,
          m.tipo === "desparasitacion" ? m.subtipo ?? "interna" : null,
          origenId,
        ]
      );
    }
  }
}
