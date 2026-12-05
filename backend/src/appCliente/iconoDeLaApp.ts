import { createCanvas, loadImage } from "@napi-rs/canvas";

// ---------------------------------------------------------------------
// EL ÍCONO DE LA APP, CON EL LOGO DE LA CLÍNICA SOBRE SU COLOR.
//
// ---------------------------------------------------------------------
// QUÉ CAMBIA RESPECTO DE SERVIR EL LOGO TAL CUAL
// ---------------------------------------------------------------------
//
// Hasta la fase 4, `/icono.png` devolvía el archivo del logo sin tocar.
// Tres problemas, los tres visibles en la pantalla de inicio de un
// teléfono:
//
//   1. un logo con fondo transparente quedaba sobre el gris del
//      lanzador, y uno con fondo blanco quedaba como un rectángulo
//      blanco entre íconos de colores;
//   2. un logo apaisado —que es lo normal— se estiraba o se recortaba,
//      porque el ícono es cuadrado;
//   3. no se podía declarar `maskable`, así que en Android el sistema
//      le recortaba las esquinas al logo. El manifiesto lo decía con
//      todas las letras: «hasta que haya una imagen cuadrada de verdad,
//      es más honesto no prometer que sirve de máscara».
//
// Componer resuelve los tres: el lienzo es cuadrado y del color de la
// clínica, y el logo entra COMPLETO, centrado y a escala.
//
// ---------------------------------------------------------------------
// `any` Y `maskable` NO SON LA MISMA IMAGEN
// ---------------------------------------------------------------------
//
// Android recorta un ícono `maskable` a un círculo —o a un
// «squircle», según el fabricante— y solo garantiza el 80 % central.
// Por eso la versión maskable deja el logo dentro del 60 % del lado: lo
// que se pierda al recortar es color de fondo, nunca una letra. La
// versión `any` lo deja más grande, porque ahí nadie recorta.
//
// ---------------------------------------------------------------------
// `@napi-rs/canvas` YA ESTABA, SIN QUE NADIE LO USARA
// ---------------------------------------------------------------------
//
// El relevamiento de la fase 0 lo anotó: figuraba en `package.json` como
// binario de plataforma y ningún archivo lo importaba. Acá se usa de
// verdad, y por eso el paquete pasa a ser una dependencia declarada en
// vez de llegar de arrastre: depender de algo que nadie declaró es
// depender de que nadie limpie.
// ---------------------------------------------------------------------

export type Proposito = "any" | "maskable";

/** Cuánto del lado ocupa el logo, por propósito. Ver el encabezado. */
const OCUPACION: Record<Proposito, number> = {
  any: 0.76,
  maskable: 0.6,
};

export interface IconoPedido {
  /** El PNG del logo de la clínica. `null` si no tiene. */
  logo: Buffer | null;
  /** El color de la marca, `#RRGGBB`. */
  fondo: string;
  lado: number;
  proposito: Proposito;
}

/**
 * Compone el ícono y devuelve el PNG.
 *
 * SIN LOGO DEVUELVE EL CUADRADO DE COLOR, no un error ni el ícono de
 * Vetline: una clínica sin logo igual tiene su color, y un cuadrado de
 * su color en la pantalla de inicio es suyo. El ícono de Vetline en el
 * teléfono de un cliente sería la marca equivocada.
 */
export async function componerIcono(p: IconoPedido): Promise<Buffer> {
  const lienzo = createCanvas(p.lado, p.lado);
  const ctx = lienzo.getContext("2d");

  ctx.fillStyle = p.fondo;
  ctx.fillRect(0, 0, p.lado, p.lado);

  if (p.logo) {
    try {
      const imagen = await loadImage(p.logo);
      const caja = p.lado * OCUPACION[p.proposito];

      // UNA TARJETA BLANCA REDONDEADA DEBAJO DEL LOGO.
      //
      // La primera versión ponía el logo directo sobre el color, y con
      // el logo real de la clínica de demostración —que trae fondo
      // blanco opaco— el resultado era un cuadrado blanco pegado dentro
      // de un cuadrado celeste: parecía un error de recorte.
      //
      // La tarjeta lo vuelve deliberado, y además resuelve el caso
      // contrario: un logo oscuro con fondo transparente sobre un color
      // de marca oscuro sería ilegible. Sobre blanco, siempre se ve.
      const lado = caja * 1.04;
      const x = (p.lado - lado) / 2;
      const y = (p.lado - lado) / 2;
      const radio = lado * 0.18;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.moveTo(x + radio, y);
      ctx.arcTo(x + lado, y, x + lado, y + lado, radio);
      ctx.arcTo(x + lado, y + lado, x, y + lado, radio);
      ctx.arcTo(x, y + lado, x, y, radio);
      ctx.arcTo(x, y, x + lado, y, radio);
      ctx.closePath();
      ctx.fill();

      // SE CONTIENE, NO SE RECORTA: el factor es el menor de los dos,
      // así que el logo entra entero y sobra blanco a los lados. Un
      // `cover` recortaría el nombre de la clínica, que es justo lo que
      // el ícono tiene que decir.
      const util = caja * 0.86;
      const escala = Math.min(util / imagen.width, util / imagen.height);
      const ancho = imagen.width * escala;
      const alto = imagen.height * escala;
      ctx.drawImage(imagen, (p.lado - ancho) / 2, (p.lado - alto) / 2, ancho, alto);
    } catch (err) {
      // UN LOGO QUE NO SE PUEDE LEER NO ROMPE EL ÍCONO. Queda el
      // cuadrado de color, que es peor que el logo y muchísimo mejor
      // que un 500 en la ruta que el manifiesto declara.
      console.error("[app-cliente] el logo no se pudo dibujar:", (err as Error).message);
    }
  }
  return lienzo.toBuffer("image/png");
}

/** Los tamaños que Android e iPhone buscan. 180 es el de `apple-touch-icon`. */
export const TAMANOS = [180, 192, 512] as const;

export function tamanoValido(valor: unknown): number | null {
  const n = Number(valor);
  return (TAMANOS as readonly number[]).includes(n) ? n : null;
}
