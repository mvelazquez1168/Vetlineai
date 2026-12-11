import { existsSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------
// LA FUENTE DE LOS PDF — defecto del 10 de diciembre
// ---------------------------------------------------------------------
//
// Reportado por Miguel: el presupuesto de Medicavet mostraba «¡» donde
// tiene que decir «₡».
//
// No era un error de codificación: las catorce familias estándar de PDF
// —Helvetica entre ellas— se codifican en **WinAnsi**, y WinAnsi no
// tiene el signo del colón (U+20A1). Cuando el texto lleva un carácter
// que la codificación no incluye, pdfkit escribe el byte que le toca y
// el lector dibuja lo que ese byte significa en WinAnsi: 0xA1, que es
// «¡».
//
// LA SOLUCIÓN ES UNA FUENTE QUE LO TENGA, y no un reemplazo del
// símbolo. Escribir «¢» o «CRC» sería cambiar lo que dice el documento
// para que entre en la fuente, que es al revés de como tiene que ser.
//
// LIBERATION SANS, Y POR TRES RAZONES:
//
//   1. tiene el ₡;
//   2. es **métricamente compatible con Helvetica/Arial**, así que los
//      anchos de columna, los cortes de línea y la maquetación de los
//      catorce PDF que ya existen no se mueven;
//   3. ya estaba instalada —viene con `pdfjs-dist`—, así que no suma
//      una dependencia. Se copió al repo para no depender de la ruta
//      interna de otro paquete, que puede cambiar al actualizarlo.
//
// SE REGISTRA CON EL NOMBRE «Helvetica». Es deliberado: los catorce
// PDF escriben `doc.font("Helvetica")` y `"Helvetica-Bold"` en decenas
// de lugares, y renombrarlos sería tocar decenas de líneas para no
// cambiar nada. Registrando la TTF bajo ese nombre, todos pasan a
// usarla con una sola llamada.
// ---------------------------------------------------------------------

/** Donde viven las fuentes, tanto en `src` como en `dist`. */
function carpetaDeFuentes(): string | null {
  for (const base of [
    join(__dirname, "..", "..", "recursos", "fuentes"),
    join(__dirname, "..", "..", "..", "recursos", "fuentes"),
    join(process.cwd(), "recursos", "fuentes"),
  ]) {
    if (existsSync(join(base, "LiberationSans-Regular.ttf"))) return base;
  }
  return null;
}

let avisado = false;

/**
 * Registra la fuente con el signo del colón en un documento.
 *
 * Es idempotente y barata: pdfkit cachea la fuente por documento.
 *
 * SI LA FUENTE NO ESTÁ, EL DOCUMENTO SALE IGUAL con la Helvetica
 * estándar. Es el mismo criterio que la marca ante la falta de logo:
 * un documento que no se emite es peor que uno con un símbolo mal.
 */
export function registrarFuentes(doc: PDFKit.PDFDocument): void {
  const base = carpetaDeFuentes();
  if (!base) {
    if (!avisado) {
      avisado = true;
      console.warn("[pdf] No encontré las fuentes; los PDF salen con Helvetica y sin el signo ₡.");
    }
    return;
  }
  try {
    doc.registerFont("Helvetica", join(base, "LiberationSans-Regular.ttf"));
    doc.registerFont("Helvetica-Bold", join(base, "LiberationSans-Bold.ttf"));
    doc.registerFont("Helvetica-Oblique", join(base, "LiberationSans-Italic.ttf"));
    doc.font("Helvetica");
  } catch (e) {
    if (!avisado) {
      avisado = true;
      console.warn("[pdf] No pude registrar las fuentes:", e instanceof Error ? e.message : e);
    }
  }
}
