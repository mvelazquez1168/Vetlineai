import { readFileSync } from "fs";
import { pool } from "../db";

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
}

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

/**
 * Un CSV con campos entrecomillados y comas adentro.
 *
 * NO se usa una biblioteca: el archivo es de una sola forma conocida y
 * una dependencia nueva en la imagen de producción por esto no se paga.
 * Lo que sí se respeta es la comilla doble escapada («""»), que aparece
 * en los nombres de marca.
 */
function partirLinea(linea: string): string[] {
  const campos: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (dentro && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else {
        dentro = !dentro;
      }
    } else if (ch === "," && !dentro) {
      campos.push(actual);
      actual = "";
    } else {
      actual += ch;
    }
  }
  campos.push(actual);
  return campos;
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

/** Para la tercera pasada: sin tildes, sin mayúsculas, sin ruido. */
function normalizar(texto: string): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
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
    });
  }
  return filas;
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
    } else if (f.id_dv && porCodigo.has(f.id_dv)) {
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
  console.log(`\nCOSTOS ESCRITOS: ${escritos}. No se tocaron existencias ni precios.`);
  await pool.end();
}

void main();
