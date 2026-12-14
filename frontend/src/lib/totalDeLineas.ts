// ---------------------------------------------------------------------
// LA SUMA DE LAS LÍNEAS DE UN DOCUMENTO — punto 6 de la cola del 14/12
// ---------------------------------------------------------------------
//
// Está en un archivo propio, sin JSX, por dos motivos:
//
//  1. La usan cinco pantallas (compra directa, orden de compra, toma
//     física, presupuestos, traslados) y cinco copias del mismo total
//     son cinco oportunidades de que una sume distinto. Es la misma
//     conclusión de `coloresDeCuadrante` y de las tres tablas MIME.
//  2. Así `verificar_total_de_lineas.mjs` puede EJECUTARLA --transpila
//     este archivo con esbuild y la corre con números reales-- en vez de
//     volver a escribir la cuenta en el verificador. Un verificador que
//     reimplementa lo que verifica no verifica nada: comprueba que dos
//     copias coincidan.
// ---------------------------------------------------------------------

export interface LineaConImporte {
  /** La cantidad escrita, como texto: viene de un input. */
  cantidad: string;
  /** El costo por unidad, como texto. Opcional: la toma física no lo tiene. */
  costo?: string;
}

export interface TotalDeLineas {
  unidades: number;
  monto: number;
  /** Cuántas líneas aportaron al monto. Si es menor que el total, el monto está incompleto. */
  conCosto: number;
}

/**
 * Suma las líneas.
 *
 * LO QUE NO ES UN NÚMERO CUENTA COMO CERO Y NO ROMPE EL TOTAL. Los
 * campos vienen de un `<input type="number">`, y un valor a medio
 * escribir --«1.», «-», vacío-- es un estado normal mientras se teclea,
 * no un error. Un `NaN` propagado deja todo el total en «NaN», que es la
 * forma de que la pantalla deje de decir nada por una tecla.
 *
 * La coma decimal se acepta: en Costa Rica se teclea «1,5» tanto como
 * «1.5», y `Number("1,5")` es `NaN`.
 */
export function totalDeLineas(lineas: LineaConImporte[]): TotalDeLineas {
  let unidades = 0;
  let monto = 0;
  let conCosto = 0;
  for (const l of lineas) {
    const cantidad = aNumero(l.cantidad);
    unidades += cantidad;
    if (l.costo !== undefined && l.costo.trim() !== "") {
      const costo = aNumero(l.costo);
      monto += cantidad * costo;
      conCosto += 1;
    }
  }
  return {
    // Se redondea el TOTAL, no cada línea: redondear línea por línea
    // acumula el error, y con quince líneas la diferencia se ve.
    unidades: Math.round(unidades * 1000) / 1000,
    monto: Math.round(monto * 100) / 100,
    conCosto,
  };
}

function aNumero(texto: string): number {
  const n = Number(String(texto).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
