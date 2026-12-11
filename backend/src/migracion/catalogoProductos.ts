// =====================================================================
// EL CATÁLOGO DE PRODUCTOS DE UNA CLÍNICA QUE VIENE DE DIGITAL VET
// =====================================================================
//
// Medicavet migró con clientes, pacientes, servicios e historial, pero
// **sin un solo producto**: 0 en `inv_productos` contra 48 851 líneas de
// venta, 30 588 de ellas sin nada del catálogo detrás. Sin productos no
// hay receta de insumos, no hay kardex y no hay costo de ventas.
//
// ---------------------------------------------------------------------
// DOS FUENTES, Y EN ESTE ORDEN
// ---------------------------------------------------------------------
//
//  1. **El reporte de inventario de Digital Vet** (un CSV). Trae lo que
//     la clínica maneja hoy, incluso lo que nunca se vendió, con código,
//     código de barras, familia, CABYS, tarifa, costo, precio y
//     proveedor. Es la fuente buena y manda sobre la otra.
//  2. **Las ventas ya importadas**, solo para los códigos que se
//     vendieron y ya NO están en el inventario de hoy —descontinuados—.
//     De esos lo único que se sabe es el nombre y el último precio.
//
// Medido contra producción: el reporte liga **22 468 de las 30 588**
// líneas (73,5 %). El resto son servicios escritos como línea de venta y
// productos que la clínica dejó de traer.
//
// ---------------------------------------------------------------------
// NO ENTRA NINGUNA EXISTENCIA
// ---------------------------------------------------------------------
//
// El inventario arranca en cero y lo fija la toma física. Cargar la
// existencia que Digital Vet tenía el día del corte es escribir un
// número que en febrero nadie va a poder explicar, y que además va a
// estar mal: entre el corte y el arranque la clínica siguió vendiendo.
//
// ---------------------------------------------------------------------
// LO QUE NO SE PUEDE DEDUCIR QUEDA DICHO
// ---------------------------------------------------------------------
//
// La presentación real (si la caja trae 20 tabletas), la unidad base, si
// se fracciona, y el CABYS cuando el reporte no lo trae. Todo eso va a
// la cola «Líneas de venta sin catálogo» de Calidad de datos, que ya
// existe y ya se resuelve en pantalla.
// =====================================================================
import type { PoolClient } from "pg";

export interface FilaDelReporte {
  dvId: string;
  codigo: string;
  codigoBarras: string | null;
  nombre: string;
  linea: string;
  cabys: string | null;
  tarifa: string;
  minimo: number;
  costo: number;
  precio: number;
  proveedor: string | null;
}

export interface ResumenDelCatalogo {
  productosDelReporte: number;
  productosCreados: number;
  productosYaExistian: number;
  productosDesdeVentas: number;
  proveedoresCreados: number;
  lineasLigadasAProducto: number;
  lineasLigadasAServicio: number;
  lineasDeProductoNuevo: number;
  lineasQueSiguenSinLigar: number;
  porRevisar: number;
}

/** Un CSV con comillas dobles, que es lo que exporta Digital Vet. */
export function leerCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let campo = "";
  let fila: string[] = [];
  let enComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (enComillas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') enComillas = false;
      else campo += c;
      continue;
    }
    if (c === '"') enComillas = true;
    else if (c === ",") {
      fila.push(campo);
      campo = "";
    } else if (c === "\n") {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
    } else if (c !== "\r") campo += c;
  }
  if (campo !== "" || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas.filter((f) => f.some((x) => x.trim() !== ""));
}

export function filasDelReporte(contenidoCsv: string): FilaDelReporte[] {
  const filas = leerCsv(contenidoCsv.replace(/^﻿/, ""));
  if (filas.length === 0) return [];
  const cabecera = filas[0].map((x) => x.trim().toLowerCase());
  const col = (n: string): number => {
    const i = cabecera.indexOf(n);
    if (i < 0) {
      throw new Error(`El CSV no trae la columna "${n}". Trae: ${cabecera.join(", ")}`);
    }
    return i;
  };
  const c = {
    dvId: col("dv_id"),
    codigo: col("codigo"),
    barras: col("codigo_barras"),
    nombre: col("nombre"),
    linea: col("linea"),
    cabys: col("cabys"),
    tarifa: col("tarifa"),
    minimo: col("minimo"),
    costo: col("costo"),
    precio: col("precio"),
    proveedor: col("proveedor"),
  };
  return filas
    .slice(1)
    .map((f) => ({
      dvId: f[c.dvId].trim(),
      codigo: f[c.codigo].trim(),
      codigoBarras: f[c.barras].trim() || null,
      nombre: f[c.nombre].trim(),
      linea: f[c.linea].trim() || "farmacia",
      cabys: f[c.cabys].trim() || null,
      tarifa: f[c.tarifa].trim() || "08",
      minimo: Number(f[c.minimo] || 0),
      costo: Number(f[c.costo] || 0),
      precio: Number(f[c.precio] || 0),
      proveedor: f[c.proveedor].trim() || null,
    }))
    .filter((f) => f.codigo && f.nombre);
}

/**
 * El código que la descripción importada trae al principio.
 *
 * Las líneas de venta de Digital Vet llegaron como «216 MELOXIVET
 * INYECTABLE 20 ML»: el código primero y el nombre después. Es lo que
 * permite ligar sin adivinar por el nombre.
 */
export function codigoDeLaDescripcion(descripcion: string): string {
  return descripcion.trim().split(/\s+/)[0] ?? "";
}

export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

/**
 * EL ÍNDICE DE LO QUE YA SE PUEDE ELEGIR: de código a presentación.
 *
 * Estaba adentro de `armarCatalogo`, y el 10 de diciembre apareció un
 * segundo lector: la importación diaria de ventas, que tiene que ligar
 * cada línea a su presentación para que el cargo tenga costo.
 *
 * Se indexa por el código del producto, por el código interno y por el
 * de barras de la presentación, y por el nombre normalizado. El orden
 * importa: el primero que anota una clave gana, así que un código
 * nunca lo pisa un nombre parecido.
 */
export async function indiceDePresentaciones(
  db: PoolClient
): Promise<Map<string, string>> {
  const indice = new Map<string, string>();
  const anotar = (clave: string, presentacionId: string): void => {
    const k = clave.trim();
    if (k && !indice.has(k)) indice.set(k, presentacionId);
  };
  for (const p of (
    await db.query<{
      codigo: string;
      nombre: string;
      presentacion_id: string;
      codigo_interno: string | null;
      codigo_barras: string | null;
    }>(
      `SELECT p.codigo, p.nombre, pres.id AS presentacion_id,
              pres.codigo_interno, pres.codigo_barras
         FROM inv_productos p
         JOIN inv_presentaciones pres ON pres.producto_id = p.id AND pres.para_venta
        ORDER BY pres.factor`
    )
  ).rows) {
    anotar(p.codigo, p.presentacion_id);
    if (p.codigo_interno) anotar(p.codigo_interno, p.presentacion_id);
    if (p.codigo_barras) anotar(p.codigo_barras, p.presentacion_id);
    anotar(normalizar(p.nombre), p.presentacion_id);
  }
  return indice;
}

/**
 * La presentación de una línea de venta importada, o `null`.
 *
 * Primero por el código que la descripción trae adelante —«1854 Shampoo
 * Neutraderm 350 ml» → «1854»—, que es el dato duro; y si no, por el
 * nombre normalizado sin ese código. No se adivina más que eso: una
 * línea que no casa queda sin ligar y se ve en la cola
 * `item_sin_catalogo`, que para eso existe.
 */
export function presentacionDeLaLinea(
  indice: Map<string, string>,
  descripcion: string
): string | null {
  const codigo = codigoDeLaDescripcion(descripcion);
  const porCodigo = indice.get(codigo);
  if (porCodigo) return porCodigo;
  const sinCodigo = descripcion.trim().slice(codigo.length).trim();
  return indice.get(normalizar(sinCodigo || descripcion)) ?? null;
}

/**
 * Arma el catálogo de la clínica. **No abre ni cierra la transacción**:
 * eso es de quien llama, porque el ensayo en vacío necesita deshacerla.
 */
export async function armarCatalogo(
  db: PoolClient,
  tenantId: string,
  reporte: FilaDelReporte[],
  opciones: { escribir: boolean }
): Promise<ResumenDelCatalogo> {
  const r: ResumenDelCatalogo = {
    productosDelReporte: reporte.length,
    productosCreados: 0,
    productosYaExistian: 0,
    productosDesdeVentas: 0,
    proveedoresCreados: 0,
    lineasLigadasAProducto: 0,
    lineasLigadasAServicio: 0,
    lineasDeProductoNuevo: 0,
    lineasQueSiguenSinLigar: 0,
    porRevisar: 0,
  };

  // --- 1. Los proveedores que el reporte nombra ---------------------
  const proveedores = new Map<string, string>();
  for (const p of (
    await db.query<{ id: string; nombre: string }>(`SELECT id, nombre FROM inv_proveedores`)
  ).rows) {
    proveedores.set(p.nombre.toLowerCase(), p.id);
  }
  for (const nombre of new Set(
    reporte.map((f) => f.proveedor).filter((x): x is string => Boolean(x))
  )) {
    if (proveedores.has(nombre.toLowerCase())) continue;
    r.proveedoresCreados += 1;
    if (!opciones.escribir) continue;
    const nuevo = await db.query<{ id: string }>(
      `INSERT INTO inv_proveedores (tenant_id, nombre) VALUES ($1,$2) RETURNING id`,
      [tenantId, nombre]
    );
    proveedores.set(nombre.toLowerCase(), nuevo.rows[0].id);
  }

  // --- 2. El índice de lo que ya se puede elegir --------------------
  const yaEstan = new Set(
    (await db.query<{ codigo: string }>(`SELECT codigo FROM inv_productos`)).rows.map((x) => x.codigo)
  );
  // El mismo índice que usa la importación diaria. Era una copia acá
  // adentro hasta el 10 de diciembre.
  const indice = await indiceDePresentaciones(db);
  const anotar = (clave: string, presentacionId: string): void => {
    const k = clave.trim();
    if (k && !indice.has(k)) indice.set(k, presentacionId);
  };

  // --- 3. El catálogo del reporte, sin existencias ------------------
  for (const f of reporte) {
    if (yaEstan.has(f.codigo)) {
      r.productosYaExistian += 1;
      continue;
    }
    r.productosCreados += 1;
    if (!f.cabys) r.porRevisar += 1;

    // EL ENSAYO TAMBIEN INDEXA, y por eso esto no es un `continue`.
    //
    // La primera corrida contra producción dijo «1 483 productos
    // creados desde las ventas» y «0 líneas ligadas»: en ensayo no se
    // insertaba nada, así que el índice quedaba vacío y la etapa de las
    // ventas creía que NINGUNO de los 891 existía. Un ensayo que no
    // predice lo que va a pasar es peor que no tenerlo.
    //
    // Con el id de mentira el conteo es el mismo que al aplicar, y la
    // base no se toca.
    let presentacionId = `ensayo-${f.codigo}`;
    if (opciones.escribir) {
      const prod = await db.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, codigo_cabys,
                                    codigo_tarifa_iva, unidad_base, minimo, proveedor_preferido_id)
         VALUES ($1,$2,$3,$4,$5,$6,'unidad',$7,$8) RETURNING id`,
        [
          tenantId,
          f.codigo,
          f.nombre,
          f.linea,
          f.cabys,
          f.tarifa,
          f.minimo,
          f.proveedor ? proveedores.get(f.proveedor.toLowerCase()) ?? null : null,
        ]
      );
      // El código de barras es UNICO por clínica: si el reporte lo
      // repite —pasa, y el informe del 26/11 lo dejó anotado— se carga
      // sin él antes que perder el producto entero.
      const pres = await db.query<{ id: string }>(
        `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, codigo_barras,
                                         nombre, factor, unidad_medida, precio_venta,
                                         para_compra, para_venta, para_consumo)
         VALUES ($1,$2,$3,
                 CASE WHEN $4::text IS NOT NULL AND NOT EXISTS (
                        SELECT 1 FROM inv_presentaciones
                         WHERE tenant_id = $1 AND codigo_barras = $4::text)
                      THEN $4::text END,
                 'Unidad', 1, 'Unid', $5, true, true, true)
         RETURNING id`,
        [tenantId, prod.rows[0].id, `DV-${f.dvId}`, f.codigoBarras, f.precio]
      );
      presentacionId = pres.rows[0].id;
    }
    yaEstan.add(f.codigo);
    anotar(f.codigo, presentacionId);
    anotar(`DV-${f.dvId}`, presentacionId);
    if (f.codigoBarras) anotar(f.codigoBarras, presentacionId);
    anotar(normalizar(f.nombre), presentacionId);
  }

  // --- 4. Lo que se vendió y no está en el reporte ------------------
  const servicios = new Map<string, string>();
  for (const s of (
    await db.query<{ id: string; nombre: string }>(`SELECT id, nombre FROM inv_servicios WHERE activo`)
  ).rows) {
    const k = normalizar(s.nombre);
    if (!servicios.has(k)) servicios.set(k, s.id);
  }

  const vendidos = (
    await db.query<{ descripcion: string; lineas: string; precio: string }>(
      `SELECT descripcion,
              count(*)::text AS lineas,
              (array_agg(precio_unitario ORDER BY creado_en DESC))[1]::text AS precio
         FROM vta_cargos
        WHERE tenant_id = $1 AND presentacion_id IS NULL AND servicio_id IS NULL
        GROUP BY descripcion
        ORDER BY count(*) DESC`,
      [tenantId]
    )
  ).rows;

  for (const v of vendidos) {
    const n = Number(v.lineas);
    const codigo = codigoDeLaDescripcion(v.descripcion);
    const resto = v.descripcion.trim().slice(codigo.length).trim();
    const nombre = (resto || v.descripcion).trim();

    const presentacionId = indice.get(codigo) ?? indice.get(normalizar(nombre)) ?? null;
    if (presentacionId) {
      r.lineasLigadasAProducto += n;
      // El id de mentira del ensayo no se escribe: solo sirvió para
      // contar.
      if (opciones.escribir && !presentacionId.startsWith("ensayo-")) {
        await db.query(
          `UPDATE vta_cargos SET presentacion_id = $2
            WHERE tenant_id = $1 AND descripcion = $3
              AND presentacion_id IS NULL AND servicio_id IS NULL`,
          [tenantId, presentacionId, v.descripcion]
        );
      }
      continue;
    }

    const servicioId =
      servicios.get(normalizar(nombre)) ?? servicios.get(normalizar(v.descripcion)) ?? null;
    if (servicioId) {
      r.lineasLigadasAServicio += n;
      if (opciones.escribir) {
        await db.query(
          `UPDATE vta_cargos SET servicio_id = $2
            WHERE tenant_id = $1 AND descripcion = $3
              AND presentacion_id IS NULL AND servicio_id IS NULL`,
          [tenantId, servicioId, v.descripcion]
        );
      }
      continue;
    }

    // NI PRODUCTO NI SERVICIO CONOCIDO. Se crea el producto con lo
    // único que la venta sabe —nombre y último precio— porque si no, su
    // historial de seis años no se puede leer; y queda POR REVISAR,
    // porque le falta la presentación real, la unidad y el CABYS.
    const codigoNuevo = codigo && !yaEstan.has(codigo) ? codigo : `VTA-${normalizar(nombre).slice(0, 24)}`;
    if (yaEstan.has(codigoNuevo)) {
      r.lineasQueSiguenSinLigar += n;
      continue;
    }
    r.productosDesdeVentas += 1;
    r.porRevisar += 1;
    r.lineasDeProductoNuevo += n;
    yaEstan.add(codigoNuevo);
    if (!opciones.escribir) {
      anotar(codigoNuevo, `ensayo-${codigoNuevo}`);
      anotar(normalizar(nombre), `ensayo-${codigoNuevo}`);
      continue;
    }

    const prod = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base)
       VALUES ($1,$2,$3,'farmacia','unidad') RETURNING id`,
      [tenantId, codigoNuevo, nombre.slice(0, 200)]
    );
    const pres = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, precio_venta, para_compra, para_venta, para_consumo)
       VALUES ($1,$2,$3,'Unidad',1,'Unid',$4,true,true,true) RETURNING id`,
      [tenantId, prod.rows[0].id, codigoNuevo, Number(v.precio || 0)]
    );
    anotar(codigoNuevo, pres.rows[0].id);
    anotar(normalizar(nombre), pres.rows[0].id);
    await db.query(
      `UPDATE vta_cargos SET presentacion_id = $2
        WHERE tenant_id = $1 AND descripcion = $3
          AND presentacion_id IS NULL AND servicio_id IS NULL`,
      [tenantId, pres.rows[0].id, v.descripcion]
    );
    await db.query(
      `INSERT INTO mig_pendientes (tenant_id, cola, entidad, origen_id, destino_id, detalle)
       VALUES ($1,'item_sin_catalogo','producto',$2,$3,$4)`,
      [
        tenantId,
        codigoNuevo.slice(0, 60),
        prod.rows[0].id,
        `"${nombre}" se creó desde ${n} línea(s) de venta de Digital Vet, y no está en el ` +
          `inventario de hoy. Falta la presentación real, la unidad base y el código CABYS: ` +
          `sin CABYS no se puede facturar.`,
      ]
    );
  }

  return r;
}
