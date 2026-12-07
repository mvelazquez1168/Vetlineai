// Medición de la parte C del punto 29: la clave del documento y los
// descuentos, leyendo los archivos REALES de Digital Vet.
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/medir_ventas_importadas.ts <carpeta>
//
// No toca nada: lee los `.xls` y cuenta.
import { readdirSync } from "fs";
import { join } from "path";
import { normalizarFecha } from "../migracion/lectores";
import { leerArchivo } from "../migracion/etapa2";

const carpeta = process.argv[2] ?? "/datos/digitalvet-ventas";

function col(fila: Record<string, string>, ...nombres: string[]): string {
  for (const n of nombres) {
    const k = Object.keys(fila).find((x) => x.toLowerCase().trim() === n.toLowerCase());
    if (k && fila[k] !== undefined) return fila[k];
  }
  return "";
}
function num(c: string): number {
  const n = Number((c ?? "").replace(/[^\d,.-]/g, "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

const porNumero = new Map<string, Set<string>>();
let filasTotales = 0;
let conDescuento = 0;
let sumaDescuento = 0;

for (const archivo of readdirSync(carpeta).filter((f) => /\.xlsx?$/i.test(f)).sort()) {
  const filas = leerArchivo(join(carpeta, archivo), "Detalle", archivo) as Record<string, string>[];
  if (filas.length === 0) {
    console.log(`${archivo}: 0 filas`);
    continue;
  }
  if (filasTotales === 0) {
    console.log("COLUMNAS:", Object.keys(filas[0]).join(" | "));
  }
  const docs = new Set<string>();
  const tipoNum = new Set<string>();
  const tipoAnioNum = new Set<string>();
  const tipos = new Set<string>();
  let desc = 0;
  let sumaTotal = 0;
  let sinFecha = 0;
  for (const f of filas) {
    const fecha = normalizarFecha(col(f, "Fecha", "fecha"));
    if (!fecha) {
      sinFecha++;
      continue;
    }
    const numero = (col(f, "nofactura", "No. documento", "No. Factura", "documento") || "").trim();
    const tipo = (col(f, "Tipo Documento", "tipodocumento", "Tipo") || "").trim();
    const anio = fecha.slice(0, 4);
    if (!numero) continue;
    docs.add(numero);
    tipoNum.add(`${tipo}|${numero}`);
    tipoAnioNum.add(`${tipo}|${anio}|${numero}`);
    tipos.add(tipo);
    if (!porNumero.has(numero)) porNumero.set(numero, new Set());
    porNumero.get(numero)!.add(`${tipo}|${anio}`);
    const d = num(col(f, "descuentolinea", "Descuento línea", "Descuento linea")) ||
      num(col(f, "descuentounitario", "Descuento unitario")) * (num(col(f, "Cantidad", "cantidad")) || 1);
    if (d !== 0) {
      desc++;
      sumaDescuento += d;
    }
    sumaTotal += num(col(f, "montototal", "Total con IVA", "montocobrado", "Total"));
    filasTotales++;
  }
  conDescuento += desc;
  console.log(
    `${archivo}: ${filas.length} filas (${sinFecha} sin fecha) · ` +
      `${docs.size} números · ${tipoNum.size} tipo+número · ${tipoAnioNum.size} tipo+año+número · ` +
      `${desc} líneas con descuento · total ${Math.round(sumaTotal).toLocaleString("es-CR")} · ` +
      `tipos: ${[...tipos].join(", ")}`
  );
}

const repetidos = [...porNumero.entries()].filter(([, s]) => s.size > 1);
console.log("\n=====================================================");
console.log("filas con fecha y número:", filasTotales);
console.log("números distintos en TODOS los archivos:", porNumero.size);
console.log("números que aparecen con MÁS DE UN tipo+año:", repetidos.length);
console.log("  (cada uno de esos es una cuenta con documentos fusionados)");
console.log("líneas con descuento:", conDescuento, "· suma de descuentos:", Math.round(sumaDescuento).toLocaleString("es-CR"));
for (const [n, s] of repetidos.slice(0, 5)) console.log(`  ejemplo: número ${n} → ${[...s].join(" + ")}`);

// =====================================================================
// ¿EL «montototal» YA VIENE NETO DE DESCUENTO?
//
// De esto depende todo: si ya está descontado, lo importado cuadra en
// plata y solo falta el detalle del descuento; si no, la venta neta de
// Medicavet está inflada por la suma de los descuentos.
// =====================================================================
{
  let conDesc = 0;
  let cuadraNeto = 0;
  let cuadraBruto = 0;
  const ejemplos: string[] = [];
  for (const archivo of readdirSync(carpeta).filter((f) => /\.xlsx?$/i.test(f)).sort()) {
    for (const f of leerArchivo(join(carpeta, archivo), "Detalle", archivo) as Record<string, string>[]) {
      const d = num(col(f, "descuentolinea"));
      if (d === 0) continue;
      const cant = num(col(f, "Cantidad")) || 1;
      const unit = num(col(f, "montounitario"));
      const iva = num(col(f, "iv"));
      const total = num(col(f, "montototal"));
      const bruto = unit * cant + iva;
      const neto = unit * cant - d + iva;
      conDesc++;
      if (Math.abs(total - neto) < 1) cuadraNeto++;
      else if (Math.abs(total - bruto) < 1) cuadraBruto++;
      else if (ejemplos.length < 5)
        ejemplos.push(
          `cant ${cant} × unit ${unit} − desc ${d} + iva ${iva} = neto ${neto.toFixed(2)} / bruto ${bruto.toFixed(2)}, pero montototal dice ${total}`
        );
    }
  }
  console.log("\n### ¿montototal ya tiene el descuento restado?");
  console.log("líneas con descuento:", conDesc);
  console.log("  cuadran como NETO  (total = unit×cant − desc + iva):", cuadraNeto);
  console.log("  cuadran como BRUTO (total = unit×cant + iva):", cuadraBruto);
  console.log("  no cuadran con ninguna de las dos:", conDesc - cuadraNeto - cuadraBruto);
  for (const e of ejemplos) console.log("   ", e);
}
