import { readFileSync } from "fs";
import { pool } from "../db";
import { normalizar, partirLinea, sinDato } from "./digitalVetMaestros";

// ---------------------------------------------------------------------
// LOS COSTOS DE MEDICAVET, DESDE MANTENIMIENTOS → INSUMOS DE DIGITAL VET
//
//   node dist/operacion/importarCostosDigitalVet.js \
//     --archivo <ruta.csv> --slug medicavet [--aplicar]
//
// Sin `--aplicar` no escribe nada: da el informe y se va.
//
// ---------------------------------------------------------------------
// QUÉ TOCA Y QUÉ NO
// ---------------------------------------------------------------------
//
// **Solo el costo.** No toca existencias, no toca precios de venta, no
// crea productos y no desactiva nada. El archivo trae `existencia`,
// `precio_venta` y `precio_venta_ivi`, y se ignoran a propósito: el
// inventario de Medicavet es una fase posterior y los precios ya están
// cargados desde las ventas.
//
// ---------------------------------------------------------------------
// COSTO 0 ES «SIN COSTO», NO ES COSTO CERO
// ---------------------------------------------------------------------
//
// Lo advirtió Miguel y es la diferencia entre un dato y una mentira: un
// insumo con costo 0 en Digital Vet es un insumo que nadie costeó. Si se
// guardara como cero, su margen saldría del 100 % y el producto
// aparecería como el más rentable de la clínica.
//
// ---------------------------------------------------------------------
// CÓMO SE ASOCIA, EN TRES PASADAS
// ---------------------------------------------------------------------
//
// El catálogo de Medicavet se armó desde las ventas importadas, y sus
// códigos son una mezcla medida: 769 de 4 dígitos, 198 de 3, y 315 de
// 11 a 13 (códigos de barras). El archivo trae las dos cosas —`codigo`
// es el código de barras e `id_dv` el id interno— así que se prueban las
// dos antes de caer al nombre:
//
//   1. `codigo` del archivo  = `inv_productos.codigo`
//   2. `id_dv` del archivo   = `inv_productos.codigo`
//   3. nombre normalizado    (sin tildes, sin mayúsculas, sin dobles
//                             espacios, sin signos)
//
// Cada pasada se informa aparte: si la mayoría entra por el nombre, el
// cruce es frágil y hay que saberlo antes de confiar en los márgenes.
//
// Un producto ya asociado no se vuelve a tomar en una pasada posterior,
// y dos filas del archivo que apunten al mismo producto se reportan en
// vez de pisarse en silencio.
// ---------------------------------------------------------------------

interface FilaInsumo {
  linea: number;
  id_dv: string;
  codigo: string;
  descripcion: string;
  costo: number | null;
  moneda: string;
  unidad: string;
  /** El NOMBRE del proveedor, para ligarlo. «ND» es sin dato. */
  proveedor: string | null;
}

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

/**
 * «7,382.67» → 7382.67. La coma es de miles y el punto decimal.
 *
 * Devuelve `null` para el vacío y para el **cero**: ver el encabezado.
 */
function montoDigitalVet(bruto: string): number | null {
  const limpio = (bruto ?? "").replace(/"/g, "").replace(/,/g, "").trim();
  if (limpio === "") return null;
  const n = Number(limpio);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function leerArchivo(ruta: string): FilaInsumo[] {
  // El archivo sale de Windows y trae BOM: sin quitarlo, la primera
  // columna se llamaría «﻿id_dv» y no se encontraría nunca.
  const texto = readFileSync(ruta, "utf8").replace(/^﻿/, "");
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== "");
  const cabecera = partirLinea(lineas[0]).map((c) => c.replace(/"/g, "").trim());
  const indice = (nombre: string) => {
    const i = cabecera.indexOf(nombre);
    if (i === -1) throw new Error(`El archivo no trae la columna «${nombre}». Trae: ${cabecera.join(", ")}`);
    return i;
  };
  const iId = indice("id_dv");
  const iCod = indice("codigo");
  const iDes = indice("descripcion");
  const iCos = indice("costo");
  const iMon = indice("moneda");
  const iUni = indice("unidad");
  const iProv = indice("proveedor");

  const filas: FilaInsumo[] = [];
  for (let n = 1; n < lineas.length; n++) {
    const c = partirLinea(lineas[n]).map((x) => x.replace(/^"|"$/g, ""));
    filas.push({
      linea: n + 1,
      id_dv: (c[iId] ?? "").trim(),
      codigo: (c[iCod] ?? "").trim(),
      descripcion: (c[iDes] ?? "").trim(),
      costo: montoDigitalVet(c[iCos] ?? ""),
      moneda: (c[iMon] ?? "").trim(),
      unidad: (c[iUni] ?? "").trim(),
      proveedor: sinDato(c[iProv] ?? ""),
    });
  }
  return filas;
}

/**
 * Dos nombres que hablan del mismo producto.
 *
 * No es similitud fina: alcanza con que uno contenga al otro o que
 * compartan la primera palabra significativa. Sirve para DESCARTAR una
 * coincidencia de codigo que es casualidad, no para encontrar nada.
 */
function seParecen(a: string, b: string): boolean {
  const x = normalizar(a);
  const y = normalizar(b);
  if (x === "" || y === "") return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const primera = (t: string) => t.split(" ").find((w) => w.length >= 4) ?? "";
  const pa = primera(x);
  const pb = primera(y);
  return pa !== "" && pa === pb;
}

interface ProductoDelCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  costo_referencia: string | null;
}

async function main(): Promise<void> {
  const ruta = argumento("archivo");
  const slug = argumento("slug") ?? "medicavet";
  const aplicar = argumento("aplicar") !== null;

  if (!ruta) {
    console.error("Falta --archivo <ruta al CSV>.");
    process.exit(1);
  }

  const filas = leerArchivo(ruta);
  console.log(`Archivo: ${ruta}`);
  console.log(`Insumos leídos: ${filas.length}`);
  const sinCostoEnOrigen = filas.filter((f) => f.costo === null);
  console.log(`   de ellos, SIN costo en Digital Vet (vacío o cero): ${sinCostoEnOrigen.length}`);

  const monedas = [...new Set(filas.map((f) => f.moneda))];
  const unidades = [...new Set(filas.map((f) => f.unidad))];
  console.log(`   monedas en el archivo: ${monedas.join(", ")}`);
  console.log(`   unidades en el archivo: ${unidades.slice(0, 8).join(", ")}${unidades.length > 8 ? "…" : ""}`);
  // UNA MONEDA QUE NO SEA COLONES CAMBIA EL NÚMERO. Si apareciera, se
  // avisa y no se adivina el tipo de cambio.
  const otraMoneda = filas.filter((f) => f.costo !== null && !/colon/i.test(f.moneda));
  if (otraMoneda.length > 0) {
    console.log(`   ATENCIÓN: ${otraMoneda.length} insumo(s) con costo en otra moneda. No se importan.`);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`,
    [slug]
  );
  if (t.rowCount === 0) {
    console.error(`No existe la clínica «${slug}».`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`\nClínica: ${t.rows[0].nombre} (${slug})`);

  const cat = await pool.query<ProductoDelCatalogo>(
    `SELECT id, codigo, nombre, costo_referencia::text AS costo_referencia
       FROM inv_productos WHERE tenant_id = $1 AND activo`,
    [tenantId]
  );
  console.log(`Productos en el catálogo: ${cat.rowCount}`);

  const porCodigo = new Map<string, ProductoDelCatalogo>();
  const porNombre = new Map<string, ProductoDelCatalogo>();
  for (const p of cat.rows) {
    if (p.codigo) porCodigo.set(p.codigo.trim(), p);
    const n = normalizar(p.nombre);
    // Dos productos con el mismo nombre normalizado: el nombre deja de
    // servir de llave para los dos. Se marca con `null` para no elegir
    // uno al azar.
    porNombre.set(n, porNombre.has(n) ? (null as unknown as ProductoDelCatalogo) : p);
  }

  // LOS PROVEEDORES, para ligar cada producto con el suyo. El archivo
  // trae el NOMBRE del proveedor, no su id, asi que el cruce es por
  // nombre normalizado -- la misma funcion que usa el importador de
  // proveedores, para que lo que ese creo, este lo encuentre.
  const provs = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_proveedores WHERE tenant_id = $1 AND activo`,
    [tenantId]
  );
  const provPorNombre = new Map<string, string>();
  for (const pv of provs.rows) provPorNombre.set(normalizar(pv.nombre), pv.id);
  console.log(`Proveedores en el catalogo: ${provs.rowCount}`);

  const asignados = new Map<string, { fila: FilaInsumo; pasada: string }>();
  const noEncontrados: FilaInsumo[] = [];
  const choques: Array<{ fila: FilaInsumo; producto: ProductoDelCatalogo; yaDe: FilaInsumo }> = [];
  const conteo = { codigo: 0, id_dv: 0, nombre: 0 };

  for (const f of filas) {
    if (f.costo === null) continue; // sin costo en origen: no hay nada que importar
    if (!/colon/i.test(f.moneda)) continue;

    let p: ProductoDelCatalogo | undefined;
    let pasada = "";
    if (f.codigo && porCodigo.has(f.codigo)) {
      p = porCodigo.get(f.codigo);
      pasada = "codigo";
    } else if (f.id_dv && porCodigo.has(f.id_dv) && seParecen(porCodigo.get(f.id_dv)!.nombre, f.descripcion)) {
      // EL id_dv SOLO VALE SI EL NOMBRE ACOMPANA. Es un numero de 3 o 4
      // digitos y choca con codigos reales que significan otra cosa: en
      // la corrida en seco, «MELOXIVET INYECTABLE 20 ML» cayo sobre
      // «BOLSITA EARTH RATED UNIDAD» por esta via. Un costo puesto en el
      // producto equivocado no se nota nunca, y envenena el margen de
      // los dos.
      p = porCodigo.get(f.id_dv);
      pasada = "id_dv";
    } else {
      const n = normalizar(f.descripcion);
      const porN = porNombre.get(n);
      if (porN) {
        p = porN;
        pasada = "nombre";
      }
    }

    if (!p) {
      noEncontrados.push(f);
      continue;
    }
    const previo = asignados.get(p.id);
    if (previo) {
      choques.push({ fila: f, producto: p, yaDe: previo.fila });
      continue;
    }
    asignados.set(p.id, { fila: f, pasada });
    conteo[pasada as keyof typeof conteo]++;
  }

  console.log(`\nASOCIADOS: ${asignados.size}`);
  console.log(`   por código de barras: ${conteo.codigo}`);
  console.log(`   por id de Digital Vet: ${conteo.id_dv}`);
  console.log(`   por nombre normalizado: ${conteo.nombre}`);
  console.log(`NO ENCONTRADOS: ${noEncontrados.length}`);
  console.log(`FILAS QUE APUNTAN A UN PRODUCTO YA TOMADO: ${choques.length}`);

  // Cuántos cambian de verdad
  let iguales = 0;
  const distintos: Array<{ p: ProductoDelCatalogo; antes: string | null; ahora: number }> = [];
  for (const [idProducto, { fila }] of asignados) {
    const p = cat.rows.find((x) => x.id === idProducto)!;
    const antes = p.costo_referencia === null ? null : Number(p.costo_referencia);
    if (antes !== null && Math.abs(antes - fila.costo!) < 0.005) iguales++;
    else distintos.push({ p, antes: p.costo_referencia, ahora: fila.costo! });
  }
  console.log(`   de los asociados, con el MISMO costo que ya tenían: ${iguales}`);
  console.log(`   con costo distinto (o sin costo antes): ${distintos.length}`);

  // EL PROVEEDOR DE CADA PRODUCTO ASOCIADO
  const aLigar = new Map<string, string>();
  const provNoEncontrados = new Map<string, number>();
  let sinProveedorEnArchivo = 0;
  for (const [idProducto, { fila }] of asignados) {
    if (!fila.proveedor) {
      sinProveedorEnArchivo++;
      continue;
    }
    const idProv = provPorNombre.get(normalizar(fila.proveedor));
    if (!idProv) {
      provNoEncontrados.set(fila.proveedor, (provNoEncontrados.get(fila.proveedor) ?? 0) + 1);
      continue;
    }
    aLigar.set(idProducto, idProv);
  }
  console.log("");
  console.log(`PRODUCTOS A LIGAR CON SU PROVEEDOR: ${aLigar.size}`);
  console.log(`   sin proveedor en el archivo (ND): ${sinProveedorEnArchivo}`);
  console.log(`   con un proveedor que NO esta en el catalogo: ${[...provNoEncontrados.values()].reduce((a, b) => a + b, 0)}`);
  if (provNoEncontrados.size > 0) {
    console.log("");
    console.log("--- PROVEEDORES DEL ARCHIVO DE COSTOS QUE NO ESTAN EN EL CATALOGO ---");
    console.log("    (corra primero el importador de proveedores)");
    for (const [nombre, cuantos] of [...provNoEncontrados].sort((a, b) => b[1] - a[1])) {
      console.log(`   ${String(cuantos).padStart(4)} producto(s) - ${nombre}`);
    }
  }
  const quedanSinCosto = cat.rowCount! - asignados.size;
  console.log(`\nPRODUCTOS DEL CATÁLOGO QUE QUEDAN SIN COSTO: ${quedanSinCosto} de ${cat.rowCount}`);

  if (noEncontrados.length > 0) {
    console.log(`\n--- LOS ${noEncontrados.length} QUE NO SE ENCONTRARON ---`);
    for (const f of noEncontrados) {
      console.log(`   linea ${f.linea} · id_dv ${f.id_dv} · cod ${f.codigo} · ${f.descripcion}`);
    }
  }
  if (choques.length > 0) {
    console.log(`\n--- FILAS QUE CHOCAN (el producto ya lo tomó otra fila) ---`);
    for (const c of choques) {
      console.log(
        `   «${c.fila.descripcion}» (linea ${c.fila.linea}) apunta a «${c.producto.nombre}», que ya tomó «${c.yaDe.descripcion}»`
      );
    }
  }

  if (!aplicar) {
    console.log(`\nNada se escribió. Para aplicarlo: --aplicar`);
    await pool.end();
    return;
  }

  let escritos = 0;
  for (const [idProducto, { fila }] of asignados) {
    const r = await pool.query(
      `UPDATE inv_productos
          SET costo_referencia = $2,
              costo_referencia_en = now(),
              costo_referencia_origen = 'digital_vet'
        WHERE id = $1 AND tenant_id = $3
          AND (costo_referencia IS DISTINCT FROM $2::numeric)`,
      [idProducto, fila.costo, tenantId]
    );
    escritos += r.rowCount ?? 0;
  }
  // EL PROVEEDOR SOLO SE PONE SI NO HABIA UNO. Si alguien ya eligio el
  // proveedor preferido de un producto en la pantalla, el archivo no lo
  // pisa: la decision de una persona vale mas que un maestro importado.
  let ligados = 0;
  for (const [idProducto, idProv] of aLigar) {
    const r = await pool.query(
      `UPDATE inv_productos SET proveedor_preferido_id = $2
        WHERE id = $1 AND tenant_id = $3 AND proveedor_preferido_id IS NULL`,
      [idProducto, idProv, tenantId]
    );
    ligados += r.rowCount ?? 0;
  }

  console.log(`\nCOSTOS ESCRITOS: ${escritos}. No se tocaron existencias ni precios.`);
  console.log(`PRODUCTOS LIGADOS A SU PROVEEDOR: ${ligados} (solo los que no tenian uno).`);
  await pool.end();
}

void main();
