import multer from "multer";

// ---------------------------------------------------------------------
// EL NOMBRE DEL ARCHIVO QUE SUBE EL NAVEGADOR, CON SUS TILDES
// ---------------------------------------------------------------------
//
// Un formulario `multipart/form-data` manda el nombre del archivo en la
// cabecera `Content-Disposition`. Los navegadores lo escriben en UTF-8,
// pero la norma de las cabeceras HTTP (RFC 2616) dice que los bytes de
// una cabecera son latin-1, y eso es lo que hace busboy —la biblioteca
// que usa multer— salvo que uno lo corrija.
//
// Resultado: «Méndez» llega como «MÃ©ndez», «Muñoz» como «MuÃ±oz». No es
// un carácter perdido: son los dos bytes de la é leídos de a uno. Por
// eso se puede deshacer exactamente, volviendo a armar los bytes y
// leyéndolos como lo que siempre fueron.
//
// Medido en producción el 8 de diciembre: de 18 archivos subidos, los
// dos que tenían tilde estaban dañados («MÃ©ndez_Duke_0109261772.pdf»)
// y **ninguno** tenía una tilde bien escrita. El camino sano no existía.
//
// ---------------------------------------------------------------------
// UN SOLO LUGAR, NO ONCE
// ---------------------------------------------------------------------
//
// Hay once `multer({...})` repartidos por los routers. Si la corrección
// viviera en cada ruta que lee `originalname`, el que agregue la ruta
// número doce subiría nombres rotos de nuevo y nadie lo notaría hasta
// ver un PDF con «Ã©» en la lista.
//
// Por eso la corrección va en el `fileFilter` de una fábrica compartida:
// multer lo llama con el mismo objeto que después recibe la ruta, así
// que arreglarlo ahí lo arregla para todos. Quien quiera además filtrar
// por tipo pasa su propio `fileFilter` y se encadena.
// ---------------------------------------------------------------------

/**
 * Deshace el mojibake de un nombre leído como latin-1.
 *
 * Si el nombre no tiene rastro de ese daño se devuelve tal cual: aplicar
 * la vuelta a un nombre sano **lo rompería**, y hay clientes (la app del
 * cliente, por ejemplo) que ya mandan el nombre bien.
 */
export function nombreEnUtf8(nombre: string): string {
  // «Ã» y «â» son el primer byte de las secuencias UTF-8 de dos y tres
  // bytes leído como latin-1. Sin ellos no hay nada que deshacer.
  if (!/[ÃâÂ]/.test(nombre)) return nombre;
  try {
    const vuelto = Buffer.from(nombre, "latin1").toString("utf8");
    // Si la vuelta dejó el carácter de reemplazo, el nombre no era
    // mojibake: era otra cosa. Se deja como estaba.
    return vuelto.includes("\uFFFD") ? nombre : vuelto;
  } catch {
    return nombre;
  }
}

type Opciones = Parameters<typeof multer>[0];

/**
 * `multer` en memoria con el nombre del archivo ya corregido.
 * Se usa en lugar de `multer({...})` en todas las rutas que reciben
 * archivos.
 */
export function subidaEnMemoria(opciones: Omit<Opciones & object, "storage"> = {}) {
  const propio = opciones.fileFilter;
  return multer({
    ...opciones,
    storage: multer.memoryStorage(),
    fileFilter: (req, file, cb) => {
      file.originalname = nombreEnUtf8(file.originalname);
      if (propio) propio(req, file, cb);
      else cb(null, true);
    },
  });
}
