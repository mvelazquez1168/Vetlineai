// ---------------------------------------------------------------------
// EL RECORTE CUADRADO DE LA FOTO, EN EL TELÉFONO.
//
// ---------------------------------------------------------------------
// POR QUÉ ACÁ Y NO EN EL SERVIDOR
// ---------------------------------------------------------------------
//
// Porque en el servidor no hay con qué. El relevamiento de la fase 0 lo
// comprobó: `@napi-rs/canvas` figura en `package.json` como binario de
// plataforma y **ningún archivo lo importa**. Agregar una biblioteca de
// imágenes al backend para recortar una foto de perfil es una
// dependencia nativa más en la imagen de producción, con su superficie
// de actualizaciones, por algo que el navegador ya sabe hacer.
//
// Y hay una segunda razón, más práctica: una foto de un teléfono moderno
// pesa 3 a 5 MB y mide 4000 px de lado. El tope del punto 5 es 5 MB,
// así que media galería no entraría. Reducir antes de subir no es una
// optimización: es lo que hace que la función se pueda usar.
//
// ---------------------------------------------------------------------
// «RECORTADA EN CÍRCULO» SE GUARDA CUADRADA
// ---------------------------------------------------------------------
//
// El punto 5 dice «recortada en círculo». Lo que se guarda es un
// CUADRADO centrado, y el círculo lo hace el CSS (`border-radius`) en
// las tres pantallas que la muestran.
//
// Es a propósito: un PNG con las esquinas transparentes se ve mal sobre
// cualquier fondo que no sea el de la app —el carné en PDF, por ejemplo,
// tiene fondo blanco— y pesa el triple que un JPEG. El cuadrado centrado
// recorta exactamente lo mismo que vería el círculo, y sirve en los dos
// lados.
// ---------------------------------------------------------------------

/** 0.82: por debajo se nota el bloque en la cara de un animal oscuro. */
const CALIDAD = 0.82;

export async function recortarEnCirculo(archivo: File, lado: number): Promise<Blob> {
  const bitmap = await cargar(archivo);

  // EL CUADRADO CENTRADO. Se toma el lado menor y se centra: es lo que
  // hace cualquier app de fotos y es lo que el cliente espera al ver la
  // vista previa redonda.
  const corte = Math.min(bitmap.width, bitmap.height);
  const x = (bitmap.width - corte) / 2;
  const y = (bitmap.height - corte) / 2;
  // Nunca se agranda: una foto de 200 px no mejora estirada a 640.
  const destino = Math.min(lado, corte);

  const lienzo = document.createElement("canvas");
  lienzo.width = destino;
  lienzo.height = destino;
  const ctx = lienzo.getContext("2d");
  if (!ctx) throw new Error("Este navegador no puede recortar la foto.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, x, y, corte, corte, 0, 0, destino, destino);
  if ("close" in bitmap && typeof bitmap.close === "function") bitmap.close();

  const blob = await new Promise<Blob | null>((resolver) =>
    lienzo.toBlob(resolver, "image/jpeg", CALIDAD)
  );
  if (!blob) throw new Error("No se pudo preparar la foto.");
  return blob;
}

/**
 * La imagen, con `createImageBitmap` cuando existe.
 *
 * `createImageBitmap` respeta la ORIENTACIÓN EXIF, y eso importa: una
 * foto tomada en vertical con un iPhone llega con los píxeles en
 * horizontal y una etiqueta que dice «rotala 90°». Dibujarla en un
 * canvas sin mirar esa etiqueta la deja acostada — es el defecto clásico
 * de las fotos de perfil.
 *
 * El respaldo con `<img>` sí la deja acostada en los navegadores
 * viejos. Se acepta: el navegador que no tiene `createImageBitmap` con
 * `imageOrientation` es anterior a 2019, y la alternativa sería leer el
 * EXIF a mano.
 */
async function cargar(archivo: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(archivo, { imageOrientation: "from-image" });
    } catch {
      /* al respaldo */
    }
  }
  const url = URL.createObjectURL(archivo);
  try {
    return await new Promise<HTMLImageElement>((ok, falla) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => falla(new Error("No se pudo leer la imagen."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
