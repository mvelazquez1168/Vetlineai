import { PoolClient } from "pg";
import { FilaLeida, decodificarEntidades, normalizarFecha, normalizarNombre, normalizarTelefono, vacioSiNoAporta } from "./lectores";
// LA MISMA CLAVE QUE LA MIGRACIÓN, importada y no copiada: si la
// importación diaria agrupara distinto, una venta de diciembre podría
// caer en una cuenta de 2025.
import { MOTIVO_DEL_DESCUENTO_IMPORTADO, claveDelDocumento } from "./etapa2Ventas";
import { indiceDePresentaciones, presentacionDeLaLinea } from "./catalogoProductos";

/**
 * Con qué buscar el documento que una nota de crédito anula.
 *
 * La nota comparte **número y año** con el documento original, pero su
 * tipo es otro, así que el tipo tiene que quedar fuera de la búsqueda.
 */
function patronDeAnulacion(l: { documento: string; fecha: string }): string {
  return `%|${l.fecha.slice(0, 4)}|${l.documento}`;
}
import { hoyEnLaClinica, zonaDeLaClinica } from "../fecha";

import { propietarioPorNombreExactoYUnico } from "../ventas/clienteDeLaCuenta";
// ---------------------------------------------------------------------
// IMPORTACIÓN DIARIA DE VENTAS DESDE DIGITAL VET — prompt 22.
//
// Durante diciembre, Medicavet cobra y factura en Digital Vet. Cada día
// alguien de recepción exporta el reporte «Ventas detallado con precio
// costo» y lo sube acá.
//
// ---------------------------------------------------------------------
// ES LA MISMA VENTA IMPORTADA DEL 21b, Y ESO ES LO IMPORTANTE
// ---------------------------------------------------------------------
//
// No hay un modelo nuevo ni una tabla nueva de ventas. La venta del
// martes entra igual que la de 2021: `vta_cuentas` con su origen, sin
// sesión de caja, sin movimiento de inventario y sin comprobante. Así,
// el CRM, la estacionalidad y los reportes no tienen que saber de dónde
// vino cada venta, y el día que la clínica deje de usar Digital Vet no
// hay nada que migrar otra vez.
//
// ---------------------------------------------------------------------
// LAS COLUMNAS DEL REPORTE DIARIO NO SON LAS DEL CONSOLIDADO
// ---------------------------------------------------------------------
//
// El archivo consolidado (21b) dice «No. documento», «Ítem» y «Precio
// unitario». El reporte diario dice `nofactura`, `item` y
// `montounitario`. Es el mismo dato con otro nombre, y por eso la
// búsqueda de columna acepta las dos formas en vez de tener dos
// lectores.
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

export interface LineaDiaria {
  tipoDocumento: string;
  documento: string;
  fecha: string;
  clienteNombre: string | null;
  identificacion: string | null;
  item: string;
  cantidad: number;
  precio: number;
  iva: number;
  /** Lo rebajado en esta línea, ya multiplicado por la cantidad. */
  descuento: number;
  total: number;
  /** Una nota de crédito anula el documento al que se refiere. */
  esNotaDeCredito: boolean;
}

/**
 * Una nota de crédito anula; una factura o un tiquete suman.
 *
 * SE MIRA EL TIPO DE DOCUMENTO Y NO EL SIGNO DEL MONTO. Digital Vet
 * emite la nota con montos positivos y el tipo «Nota de crédito»; mirar
 * el signo daría que es una venta más.
 */
export function esNotaDeCredito(tipo: string): boolean {
  return /nota\s*de?\s*cr[eé]dito|^nc$|devoluci[oó]n/i.test(tipo ?? "");
}

export function normalizarLineaDiaria(fila: FilaLeida): LineaDiaria | null {
  const fecha = normalizarFecha(col(fila, "Fecha", "fecha"));
  const item = vacioSiNoAporta(col(fila, "item", "Ítem", "Item", "Detalle", "Descripción"));
  if (!fecha || !item) return null;

  const documento = (
    col(fila, "nofactura", "No. documento", "No. Factura", "documento", "Documento") || ""
  ).trim();
  if (documento === "") return null;

  const tipo = col(fila, "Tipo Documento", "tipodocumento", "Tipo");
  const cantidad = numero(col(fila, "Cantidad", "cantidad")) || 1;
  const precio = numero(col(fila, "montounitario", "Precio unitario", "precio"));

  return {
    tipoDocumento: tipo,
    documento,
    fecha,
    clienteNombre: vacioSiNoAporta(col(fila, "Cliente", "cliente")),
    identificacion:
      vacioSiNoAporta(col(fila, "Identificación", "Identificacion", "cedula", "Cédula")) ?? null,
    item,
    cantidad,
    precio,
    iva: numero(col(fila, "iv", "IVA", "iva")),
    // El de línea ya viene multiplicado por la cantidad; el unitario no.
    descuento:
      numero(col(fila, "descuentolinea", "Descuento línea", "Descuento linea")) ||
      numero(col(fila, "descuentounitario", "Descuento unitario")) * cantidad,
    total: numero(col(fila, "montototal", "Total con IVA", "montocobrado")) || cantidad * precio,
    esNotaDeCredito: esNotaDeCredito(tipo),
  };
}

// =====================================================================
// LA VISTA PREVIA
// =====================================================================

export interface VistaPrevia {
  archivo: string;
  desde: string;
  hasta: string;
  lineas: number;
  documentosNuevos: number;
  documentosRepetidos: number;
  clientesLigados: number;
  clientesSinLigar: number;
  notasDeCredito: number;
  totalArchivo: number;
  /** Qué clientes no se pudieron ligar, para que alguien los resuelva. */
  sinLigar: Array<{ nombre: string; documentos: number; total: number }>;
  problemas: string[];
}

interface Resuelto {
  lineas: LineaDiaria[];
  porDocumento: Map<string, LineaDiaria[]>;
  clientePorDocumento: Map<string, string | null>;
}

/**
 * Liga cada documento a su cliente.
 *
 * POR IDENTIFICACIÓN PRIMERO, que es el único dato que no cambia. Si el
 * reporte no la trae —el diario no la trae—, por nombre normalizado, y
 * solo cuando ese nombre corresponde a UN cliente. Dos clientes con el
 * mismo nombre no se desempatan solos.
 */
async function resolver(
  db: PoolClient,
  tenantId: string,
  lineas: LineaDiaria[]
): Promise<Resuelto> {
  const clientes = await db.query<{
    id: string;
    nombre: string;
    numero_identificacion: string | null;
    telefono: string | null;
  }>(
    `SELECT id, nombre, numero_identificacion, telefono FROM propietarios
      WHERE tenant_id = $1 AND unificado_hacia_id IS NULL`,
    [tenantId]
  );
  const porIdentificacion = new Map(
    clientes.rows
      .filter((c) => c.numero_identificacion)
      .map((c) => [c.numero_identificacion as string, c.id])
  );
  const porNombre = new Map<string, string[]>();
  for (const c of clientes.rows) {
    const n = normalizarNombre(c.nombre);
    porNombre.set(n, [...(porNombre.get(n) ?? []), c.id]);
  }

  // Agrupadas por tipo + año + número, no por número: ver
  // `claveDelDocumento`. Las claves de este mapa son las que terminan
  // en `vta_cuentas.origen_id`.
  const porDocumento = new Map<string, LineaDiaria[]>();
  for (const l of lineas) {
    const clave = claveDelDocumento(l);
    porDocumento.set(clave, [...(porDocumento.get(clave) ?? []), l]);
  }

  const clientePorDocumento = new Map<string, string | null>();
  for (const [clave, suyas] of porDocumento) {
    const primera = suyas[0];
    let id: string | null = null;
    if (primera.identificacion) {
      id = porIdentificacion.get(primera.identificacion.replace(/\D/g, "")) ?? null;
    }
    if (!id && primera.clienteNombre) {
      const posibles = porNombre.get(normalizarNombre(primera.clienteNombre)) ?? [];
      if (posibles.length === 1) id = posibles[0];
    }
    clientePorDocumento.set(clave, id);
  }

  return { lineas, porDocumento, clientePorDocumento };
}

export async function previsualizar(
  db: PoolClient,
  tenantId: string,
  archivo: string,
  filas: FilaLeida[]
): Promise<VistaPrevia> {
  const problemas: string[] = [];
  const lineas = filas
    .map(normalizarLineaDiaria)
    .filter((l): l is LineaDiaria => l !== null);

  if (lineas.length === 0) {
    problemas.push(
      "El archivo no trae ninguna línea con fecha, documento e ítem. ¿Es el reporte «Ventas " +
        "detallado con precio costo»? Digital Vet exporta el resultado del último «Generar», no " +
        "lo que está en pantalla."
    );
    return {
      archivo,
      desde: "",
      hasta: "",
      lineas: 0,
      documentosNuevos: 0,
      documentosRepetidos: 0,
      clientesLigados: 0,
      clientesSinLigar: 0,
      notasDeCredito: 0,
      totalArchivo: 0,
      sinLigar: [],
      problemas,
    };
  }

  const fechas = lineas.map((l) => l.fecha).sort();
  const { porDocumento, clientePorDocumento } = await resolver(db, tenantId, lineas);

  const yaEstan = await db.query<{ origen_id: string }>(
    `SELECT origen_id FROM vta_cuentas
      WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = ANY($2::text[])`,
    [tenantId, [...porDocumento.keys()]]
  );
  const repetidos = new Set(yaEstan.rows.map((r) => r.origen_id));

  const sinLigar = new Map<string, { documentos: number; total: number }>();
  let ligados = 0;
  let notas = 0;
  let total = 0;

  for (const [clave, suyas] of porDocumento) {
    const esNota = suyas.some((l) => l.esNotaDeCredito);
    if (esNota) notas += 1;
    const monto = suyas.reduce((a, l) => a + l.total, 0);
    total += esNota ? -monto : monto;

    if (repetidos.has(clave)) continue;
    if (clientePorDocumento.get(clave)) {
      ligados += 1;
    } else {
      const nombre = suyas[0].clienteNombre ?? "(sin cliente en el archivo)";
      const ya = sinLigar.get(nombre) ?? { documentos: 0, total: 0 };
      sinLigar.set(nombre, { documentos: ya.documentos + 1, total: ya.total + monto });
    }
  }

  const nuevos = [...porDocumento.keys()].filter((d) => !repetidos.has(d)).length;
  if (nuevos === 0) {
    problemas.push(
      "Todos los documentos de este archivo ya estaban importados. Subirlo otra vez no cambia " +
        "nada, y eso es lo esperado: la importación no duplica."
    );
  }

  return {
    archivo,
    desde: fechas[0],
    hasta: fechas[fechas.length - 1],
    lineas: lineas.length,
    documentosNuevos: nuevos,
    documentosRepetidos: repetidos.size,
    clientesLigados: ligados,
    clientesSinLigar: [...sinLigar.values()].reduce((a, s) => a + s.documentos, 0),
    notasDeCredito: notas,
    totalArchivo: Math.round(total),
    sinLigar: [...sinLigar.entries()]
      .map(([nombre, s]) => ({ nombre, documentos: s.documentos, total: Math.round(s.total) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 50),
    problemas,
  };
}

// =====================================================================
// APLICAR
// =====================================================================

export interface ResultadoImportacion {
  importacionId: string;
  documentosCreados: number;
  documentosAnulados: number;
  ligadosAUnaAtencion: number;
  totalImportado: number;
}

export async function aplicar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  archivo: string,
  filas: FilaLeida[]
): Promise<ResultadoImportacion> {
  const previa = await previsualizar(db, tenantId, archivo, filas);
  if (previa.lineas === 0) {
    throw new Error(previa.problemas[0] ?? "El archivo no trae ninguna línea que se pueda leer.");
  }

  const lineas = filas
    .map(normalizarLineaDiaria)
    .filter((l): l is LineaDiaria => l !== null);
  const { porDocumento, clientePorDocumento } = await resolver(db, tenantId, lineas);

  const importacion = await db.query<{ id: string }>(
    `INSERT INTO mig_importaciones_diarias
       (tenant_id, archivo, desde, hasta, lineas, documentos_nuevos, documentos_repetidos,
        clientes_ligados, clientes_sin_ligar, total_archivo, notas_credito, subida_por)
     VALUES ($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      tenantId,
      archivo,
      previa.desde,
      previa.hasta,
      previa.lineas,
      previa.documentosNuevos,
      previa.documentosRepetidos,
      previa.clientesLigados,
      previa.clientesSinLigar,
      previa.totalArchivo,
      previa.notasDeCredito,
      personaId,
    ]
  );
  const importacionId = importacion.rows[0].id;

  const servicios = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_servicios WHERE tenant_id = $1`,
    [tenantId]
  );
  const servicioPorNombre = new Map(
    servicios.rows.map((s) => [normalizarNombre(s.nombre), s.id])
  );
  // EL INDICE DE PRESENTACIONES, una vez por importacion y no por linea:
  // son 1 409 productos y cientos de lineas por dia.
  const indicePresentaciones = await indiceDePresentaciones(db);

  let creados = 0;
  let anulados = 0;
  let ligadosAtencion = 0;
  let totalImportado = 0;

  for (const [clave, suyas] of porDocumento) {
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM vta_cuentas
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [tenantId, clave]
    );

    // UNA NOTA DE CRÉDITO ANULA, no crea. Si el documento que anula ya
    // está, se marca anulado; si no está, se registra igual —el
    // documento original puede importarse después— y se anula cuando
    // llegue.
    //
    // Y NO SE BUSCA POR SU PROPIA CLAVE: la nota trae el **mismo
    // número** que la factura que anula pero con otro tipo, así que su
    // clave nunca va a coincidir con la de aquella. Se busca por año y
    // número, que es lo que las une. (Con la clave vieja —solo el
    // número— esto funcionaba de casualidad; acá queda dicho.)
    if (suyas.some((l) => l.esNotaDeCredito)) {
      const anulada = await db.query(
        `UPDATE vta_cuentas SET estado = 'anulada'
          WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'
            AND origen_id LIKE $2 AND estado <> 'anulada'`,
        [tenantId, patronDeAnulacion(suyas[0])]
      );
      anulados += anulada.rowCount ?? 0;
      continue;
    }

    if (ya.rows[0]) continue; // la idempotencia: ya estaba

    const primera = suyas[0];
    // EL ENLACE AL CLIENTE, CON SU RESPALDO POR NOMBRE (15/12).
    //
    // Primero el cruce por documento, que es el bueno: viene del propio
    // archivo de Digital Vet y no adivina nada. Cuando ese no encuentra
    // —y es lo que pasaba en las 4 644 cuentas de Medicavet sin enlace—,
    // se intenta por nombre EXACTO Y ÚNICO. La regla vive en
    // `ventas/clienteDeLaCuenta.ts`, la misma que usa el relleno de lo ya
    // cargado: dos reglas para el mismo cruce darían dos respuestas
    // distintas sobre los mismos datos.
    //
    // SIN ENLACE LA VENTA SE CARGA IGUAL, con su `cliente_nombre`.
    // Perder la venta sería mucho peor que perder el enlace.
    let propietarioId = clientePorDocumento.get(clave) ?? null;
    if (!propietarioId) {
      const porNombre = await propietarioPorNombreExactoYUnico(
        db,
        tenantId,
        primera.clienteNombre
      );
      propietarioId = porNombre.propietarioId;
    }

    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas
         (tenant_id, numero, propietario_id, cliente_nombre, estado, sesion_id,
          abierta_en, cerrada_en, origen_sistema, origen_id, importado_en, importacion_id)
       VALUES ($1,
               (SELECT COALESCE(max(numero), 0) + 1 FROM vta_cuentas WHERE tenant_id = $1),
               $2,$3,'cobrada',NULL,
               $4::date::timestamptz, $4::date::timestamptz, 'digital_vet', $5, now(), $6)
       RETURNING id`,
      [tenantId, propietarioId, primera.clienteNombre, primera.fecha, clave, importacionId]
    );

    for (const l of suyas) {
      await db.query(
        // Con su código de Hacienda: ver `MOTIVO_DEL_DESCUENTO_IMPORTADO`.
        //
        // Y CON SU PRESENTACIÓN, desde el 10 de diciembre. Sin ella el
        // cargo no tenía forma de llegar a `inv_productos.costo_referencia`
        // —`COSTO_DIRECTO` une por `presentacion_id`— y Finanzas mostraba
        // costo directo ₡0 y margen 100 % sobre ventas reales.
        //
        // Medido antes de escribirlo: de los 126 cargos del 1 al 10 de
        // diciembre, 50 eran servicios y **0** tenían presentación,
        // mientras 883 de los 1 409 productos del catálogo SÍ tenían su
        // costo cargado. El costo estaba; faltaba el camino.
        // EL IVA, EL CABYS Y LA LÍNEA DE NEGOCIO, DESDE EL CATÁLOGO.
        //
        // La importación los tiraba. Medido en producción el 16/12: de
        // los **49 109** cargos importados, 0 tenían tarifa de IVA, 0
        // CABYS, 0 línea de negocio y 0 paciente. Sin la tarifa, Vetline
        // no puede reportar el IVA de lo vendido —que en enero hay que
        // declarar—; sin la línea, el Pareto por línea de negocio y la
        // matriz de volumen y margen no ven ni una venta importada.
        //
        // Se derivan en el mismo INSERT, con subconsultas, y no con tres
        // viajes más a la base por línea: son 49 109 líneas y la
        // importación diaria corre todos los días.
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, servicio_id, presentacion_id, descripcion, cantidad,
            precio_unitario, descuento, descuento_codigo, descuento_naturaleza, creado_en,
            codigo_tarifa_iva, codigo_cabys, linea_negocio)
         VALUES ($1,$2,'manual',$3,$4,$5,$6,$7,$8,$9,$10,$11::date::timestamptz,
                 COALESCE(
                   (SELECT s.codigo_tarifa_iva FROM inv_servicios s WHERE s.id = $3),
                   (SELECT pr.codigo_tarifa_iva FROM inv_presentaciones p
                      JOIN inv_productos pr ON pr.id = p.producto_id WHERE p.id = $4)),
                 COALESCE(
                   (SELECT s.codigo_cabys FROM inv_servicios s WHERE s.id = $3),
                   (SELECT pr.codigo_cabys FROM inv_presentaciones p
                      JOIN inv_productos pr ON pr.id = p.producto_id WHERE p.id = $4)),
                 COALESCE(
                   (SELECT s.linea_negocio FROM inv_servicios s WHERE s.id = $3),
                   (SELECT pr.linea_negocio FROM inv_presentaciones p
                      JOIN inv_productos pr ON pr.id = p.producto_id WHERE p.id = $4)))`,
        [
          tenantId,
          cuenta.rows[0].id,
          servicioPorNombre.get(normalizarNombre(l.item)) ?? null,
          // SOLO SI NO ES UN SERVICIO: un servicio con presentación
          // sumaría su costo dos veces, por la receta y por el producto.
          servicioPorNombre.get(normalizarNombre(l.item))
            ? null
            : presentacionDeLaLinea(indicePresentaciones, l.item),
          l.item,
          l.cantidad,
          l.precio,
          l.descuento,
          l.descuento > 0 ? "99" : null,
          l.descuento > 0 ? MOTIVO_DEL_DESCUENTO_IMPORTADO : null,
          l.fecha,
        ]
      );
      totalImportado += l.total;
    }
    creados += 1;

    // LA ATENCIÓN DEL MISMO DÍA, si la hay: así el médico ve que esa
    // consulta ya se cobró, aunque se haya cobrado en el otro sistema.
    if (propietarioId) {
      const atencion = await db.query<{ id: string }>(
        `SELECT a.id FROM atenciones a
           JOIN pacientes p ON p.id = a.paciente_id
          WHERE a.tenant_id = $1 AND p.propietario_id = $2
            AND a.creado_en::date = $3::date AND a.cuenta_id IS NULL
          ORDER BY a.creado_en LIMIT 1`,
        [tenantId, propietarioId, primera.fecha]
      );
      if (atencion.rows[0]) {
        await db.query(`UPDATE atenciones SET cuenta_id = $2 WHERE id = $1`, [
          atencion.rows[0].id,
          cuenta.rows[0].id,
        ]);
        ligadosAtencion += 1;
      }
    }
  }

  await db.query(
    `UPDATE mig_importaciones_diarias SET total_importado = $2 WHERE id = $1`,
    [importacionId, Math.round(totalImportado)]
  );

  return {
    importacionId,
    documentosCreados: creados,
    documentosAnulados: anulados,
    ligadosAUnaAtencion: ligadosAtencion,
    totalImportado: Math.round(totalImportado),
  };
}

/**
 * Deshace una importación.
 *
 * BORRA EXACTAMENTE LO QUE ESA SUBIDA CREÓ, por `importacion_id`. La
 * alternativa —borrar «las ventas de ese día»— se llevaría por delante
 * una venta cargada a mano o traída en otra subida.
 *
 * No se puede deshacer si alguna de sus cuentas ya se usó para algo:
 * una venta que alimentó un paquete o que tiene un abono no es un error
 * de carga que se pueda barrer.
 */
export async function deshacer(
  db: PoolClient,
  tenantId: string,
  importacionId: string,
  personaId: string,
  motivo: string
): Promise<{ borradas: number }> {
  const cuentas = await db.query<{ id: string }>(
    `SELECT id FROM vta_cuentas WHERE tenant_id = $1 AND importacion_id = $2`,
    [tenantId, importacionId]
  );
  const ids = cuentas.rows.map((c) => c.id);
  if (ids.length === 0) {
    await db.query(
      `UPDATE mig_importaciones_diarias
          SET estado = 'deshecha', deshecha_por = $3, deshecha_en = now(), deshecha_motivo = $4
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, importacionId, personaId, motivo]
    );
    return { borradas: 0 };
  }

  const enUso = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_cobros WHERE cuenta_id = ANY($1::uuid[])`,
    [ids]
  );
  if (Number(enUso.rows[0].n) > 0) {
    throw new Error(
      "No se puede deshacer: alguna de esas ventas ya tiene un cobro registrado en Vetline. " +
        "Anúlelas una por una desde Caja."
    );
  }

  await db.query(`UPDATE atenciones SET cuenta_id = NULL WHERE cuenta_id = ANY($1::uuid[])`, [ids]);
  await db.query(`DELETE FROM vta_cargos WHERE cuenta_id = ANY($1::uuid[])`, [ids]);
  await db.query(`DELETE FROM vta_cuentas WHERE id = ANY($1::uuid[])`, [ids]);
  await db.query(
    `UPDATE mig_importaciones_diarias
        SET estado = 'deshecha', deshecha_por = $3, deshecha_en = now(), deshecha_motivo = $4
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, importacionId, personaId, motivo]
  );

  return { borradas: ids.length };
}

// =====================================================================
// EL DÍA QUE FALTA
// =====================================================================

/**
 * Los días hábiles sin importación, desde la primera subida hasta ayer.
 *
 * ES EL MODO REAL EN QUE ESTO SE ROMPE. Nadie se olvida de importar dos
 * semanas: se olvida un martes, y nadie lo nota hasta que el reporte
 * del mes no cuadra.
 *
 * HASTA AYER Y NO HASTA HOY: el día de hoy todavía no terminó, y pedir
 * las ventas de hoy a las diez de la mañana sería un aviso que siempre
 * está encendido —y por lo tanto, uno que nadie mira—.
 */
export async function diasSinImportar(
  db: PoolClient,
  tenantId: string,
  limite = 10
): Promise<string[]> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const r = await db.query<{ dia: string }>(
    // DE DÓNDE ARRANCA EL RANGO: del día siguiente al último que cubrió
    // la CARGA HISTÓRICA, no de la primera importación diaria.
    //
    // Arrancaba en `min(desde)` de las importaciones diarias, y eso dejó
    // un hueco silencioso: Medicavet cargó su historia hasta el 29 de
    // noviembre y su primera importación diaria fue el **7 de
    // diciembre**, así que el rango iba del 7 al 8 y del **1 al 6 de
    // diciembre nadie se enteraba**. Medido el 8 de diciembre: la
    // función devolvía una **lista vacía** con seis días sin importar.
    //
    // La carga histórica se reconoce porque dejó `importado_en` pero
    // NO `importacion_id`: no pasó por esta pantalla. Si una clínica
    // nunca hizo carga histórica, se cae a la primera importación
    // diaria, que es el comportamiento de antes.
    `WITH corte AS (
       SELECT max((abierta_en AT TIME ZONE $4)::date) AS historica
         FROM vta_cuentas
        WHERE tenant_id = $1 AND importado_en IS NOT NULL AND importacion_id IS NULL
     ),
     rango AS (
       SELECT COALESCE(
                (SELECT historica + 1 FROM corte),
                (SELECT min(desde) FROM mig_importaciones_diarias
                  WHERE tenant_id = $1 AND estado = 'aplicada')
              ) AS primera
     ),
     dias AS (
       SELECT generate_series((SELECT primera FROM rango), $2::date - 1, interval '1 day')::date AS dia
     )
     SELECT to_char(d.dia, 'YYYY-MM-DD') AS dia
       FROM dias d
      -- LOS DOMINGOS TAMBIÉN SE PIDEN. El filtro «isodow <= 6» los
      -- escondía, y el 6 de diciembre de 2026 —uno de los días que a
      -- Medicavet le falta— es domingo. Una clínica puede atender el
      -- domingo, y esconder un día es peor que mostrar uno que resulte
      -- no tener ventas: lo segundo se resuelve subiendo el archivo y
      -- viendo que viene vacío; lo primero no se resuelve nunca, porque
      -- nadie lo sabe.
      WHERE NOT EXISTS (
          SELECT 1 FROM mig_importaciones_diarias i
           WHERE i.tenant_id = $1 AND i.estado = 'aplicada'
             AND d.dia BETWEEN i.desde AND i.hasta
        )
      ORDER BY d.dia DESC
      LIMIT $3`,
    [tenantId, hoy, limite, await zonaDeLaClinica(db, tenantId)]
  );
  return r.rows.map((x) => x.dia);
}

export interface ImportacionDelHistorial {
  id: string;
  archivo: string;
  desde: string;
  hasta: string;
  lineas: number;
  documentosNuevos: number;
  clientesSinLigar: number;
  totalArchivo: number;
  totalImportado: number;
  estado: string;
  subidaPor: string | null;
  subidaEn: string;
}

export async function historial(
  db: PoolClient,
  tenantId: string
): Promise<ImportacionDelHistorial[]> {
  const r = await db.query<{
    id: string;
    archivo: string;
    desde: string;
    hasta: string;
    lineas: number;
    documentos_nuevos: number;
    clientes_sin_ligar: number;
    total_archivo: string;
    total_importado: string;
    estado: string;
    subida_por: string | null;
    subida_en: string;
  }>(
    `SELECT i.id, i.archivo, i.desde::text, i.hasta::text, i.lineas, i.documentos_nuevos,
            i.clientes_sin_ligar, i.total_archivo::text, i.total_importado::text, i.estado,
            p.nombre AS subida_por, i.subida_en::text
       FROM mig_importaciones_diarias i
       LEFT JOIN personas p ON p.id = i.subida_por
      WHERE i.tenant_id = $1
      ORDER BY i.subida_en DESC
      LIMIT 100`,
    [tenantId]
  );
  return r.rows.map((x) => ({
    id: x.id,
    archivo: x.archivo,
    desde: x.desde,
    hasta: x.hasta,
    lineas: x.lineas,
    documentosNuevos: x.documentos_nuevos,
    clientesSinLigar: x.clientes_sin_ligar,
    totalArchivo: Number(x.total_archivo),
    totalImportado: Number(x.total_importado),
    estado: x.estado,
    subidaPor: x.subida_por,
    subidaEn: x.subida_en,
  }));
}

/** Re-exportado para que quien lee el archivo no importe de dos lados. */
export { decodificarEntidades, normalizarTelefono };
