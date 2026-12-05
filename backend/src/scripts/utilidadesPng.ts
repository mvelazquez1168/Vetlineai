// ---------------------------------------------------------------------
// MIRAR UN PNG SIN DECODIFICARLO.
//
// Un verificador que quiere saber «¿esto es un PNG y cuánto mide?» no
// necesita una biblioteca de imágenes: los dos datos están en los
// primeros 24 bytes del archivo, en un formato que no cambió desde 1996.
//
// LOS OCHO PRIMEROS BYTES son la firma. Comprobarla distingue un PNG de
// verdad del archivo del logo servido con otro nombre, que es
// exactamente el defecto que esta prueba vigila.
//
// LOS SIGUIENTES son la cabecera `IHDR`, con el ancho y el alto como dos
// enteros de 32 bits big-endian.
// ---------------------------------------------------------------------

export const PNG_FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface MedidaPng {
  ancho: number;
  alto: number;
}

export function tamanoDelPng(datos: Buffer): MedidaPng | null {
  if (datos.length < 24) return null;
  if (!datos.subarray(0, 8).equals(PNG_FIRMA)) return null;
  if (datos.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return { ancho: datos.readUInt32BE(16), alto: datos.readUInt32BE(20) };
}
