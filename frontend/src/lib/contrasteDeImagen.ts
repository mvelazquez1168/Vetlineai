// ---------------------------------------------------------------------
// ¿SE LEE EL TÍTULO SOBRE ESTA IMAGEN? — prompt 17, §2.
//
// La tarjeta de una promoción lleva la etiqueta y el título ENCIMA del
// diseño, como el recorrido de referencia. Con la plantilla de color de
// la clínica eso siempre se lee, porque el color lo elegimos nosotros.
// Con una foto subida, no: una playa al mediodía se lleva puesto el
// texto blanco y nadie se entera hasta que un cliente abre la app.
//
// Acá se mide de verdad, no se adivina: se baja la imagen a un canvas,
// se promedia la luminancia de la zona donde va el texto y se calcula
// el contraste de la WCAG contra el blanco. El aviso dice el número,
// porque «puede que no se lea» no le sirve a nadie para decidir.
//
// NO BLOQUEA. Es un aviso: la clínica puede tener una razón —una foto
// oscura con un detalle claro arriba— y el dueño del diseño es ella.
// ---------------------------------------------------------------------

/** Lo mínimo que la WCAG pide para texto grande. */
export const CONTRASTE_MINIMO = 3;

/** Luminancia relativa de la WCAG, de un canal de 0 a 255. */
function canal(v: number): number {
  const x = v / 255;
  return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/**
 * Contraste del texto BLANCO contra la zona de la imagen donde va el
 * texto: la mitad inferior izquierda, que es donde la tarjeta lo pone.
 *
 * Devuelve `null` si no se pudo medir (un formato que el navegador no
 * abre, un canvas bloqueado). No se inventa un número: sin medida no
 * hay aviso.
 */
export async function contrasteDelTitulo(archivo: File): Promise<number | null> {
  try {
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise<HTMLImageElement>((listo, falla) => {
        const i = new Image();
        i.onload = () => listo(i);
        i.onerror = () => falla(new Error("no se pudo abrir la imagen"));
        i.src = url;
      });

      // Se mide en chico: 120 px de ancho alcanzan para un promedio y
      // no hacen esperar a nadie con una foto de 4000 px.
      const ancho = 120;
      const alto = Math.max(1, Math.round((img.height / img.width) * ancho));
      const lienzo = document.createElement("canvas");
      lienzo.width = ancho;
      lienzo.height = alto;
      const ctx = lienzo.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, ancho, alto);

      // La zona del texto: 70 % del ancho desde la izquierda, la mitad
      // de abajo. Es donde la tarjeta dibuja la etiqueta y el título.
      const x0 = 0;
      const x1 = Math.round(ancho * 0.7);
      const y0 = Math.round(alto * 0.4);
      const datos = ctx.getImageData(x0, y0, x1 - x0, alto - y0).data;

      let suma = 0;
      let n = 0;
      for (let i = 0; i < datos.length; i += 4) {
        suma +=
          0.2126 * canal(datos[i]) + 0.7152 * canal(datos[i + 1]) + 0.0722 * canal(datos[i + 2]);
        n++;
      }
      if (n === 0) return null;
      const luminancia = suma / n;
      // Contra el blanco, cuya luminancia es 1.
      return (1 + 0.05) / (luminancia + 0.05);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
