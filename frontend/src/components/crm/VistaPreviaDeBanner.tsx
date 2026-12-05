import { useState } from "react";
import {
  ANCHO_EN_LA_APP,
  BannerDibujable,
  TarjetaDeBannerAEscala,
  TarjetaDeBannerVisual,
} from "../../cliente/TarjetaDeBannerVisual";
import { Modal } from "../ui";

// ---------------------------------------------------------------------
// LA PROMOCIÓN COMO LA VA A VER EL CLIENTE, EN EL PANEL DE LA CLÍNICA.
//
// Envuelve `TarjetaDeBannerVisual` —el componente DE LA APP, no una
// copia— y le agrega lo único que acá hace falta: tocarla la abre
// grande, y si el contraste del título sobre la foto no alcanza, la
// miniatura lo dice.
//
// ---------------------------------------------------------------------
// LA PROPORCIÓN ES LA DE LA APP, NO 3:1
// ---------------------------------------------------------------------
//
// El pedido decía «360 × 120, la misma proporción 3:1». Esos dos datos
// no pueden ser ciertos a la vez con el componente de la app: la tarjeta
// es una banda de 390 × 150 con la etiqueta y el título encima, y DEBAJO
// una fila con el texto corto y el botón. Son unos 390 × 222, o sea
// 1,76:1. El 3:1 es la proporción que el editor pide para la IMAGEN que
// se sube, no la de la tarjeta.
//
// Entre cumplir la medida y mostrar lo que el cliente realmente ve, vale
// lo segundo: una miniatura de 3:1 con el texto corto y el botón encima
// de la foto sería exactamente la «reproducción aparte» que el pedido
// prohíbe, y le mostraría a la clínica una tarjeta que la app no dibuja.
// Así que la miniatura mide 360 de ancho y el alto que le toca.
// ---------------------------------------------------------------------

export const ANCHO_MINIATURA = 360;

export function VistaPreviaDeBanner({
  b,
  ancho = ANCHO_MINIATURA,
  contraste,
  contrasteMinimo,
  ampliable = true,
}: {
  b: BannerDibujable;
  ancho?: number;
  /** El contraste medido del título sobre la imagen. `null` = no medido. */
  contraste?: number | null;
  contrasteMinimo?: number;
  ampliable?: boolean;
}) {
  const [grande, setGrande] = useState(false);
  const flojo =
    contraste !== null &&
    contraste !== undefined &&
    contrasteMinimo !== undefined &&
    contraste < contrasteMinimo;

  const miniatura = (
    <div className="relative">
      <TarjetaDeBannerAEscala b={b} ancho={ancho} />
      {/* EL AVISO DE CONTRASTE, TAMBIÉN EN LA MINIATURA. Es donde la
          clínica está mirando la foto: decírselo solo en el formulario
          de más abajo obliga a relacionar dos cosas que están lejos. */}
      {flojo && (
        // `bg-warning` es el MISMO tono que ya usa el aviso del
        // formulario, dos párrafos más abajo. Dos amarillos distintos
        // para la misma advertencia serían dos advertencias.
        <span className="absolute bottom-1 left-1 rounded-md bg-warning px-2 py-1 text-[11px] font-bold text-white">
          El título no se lee sobre la foto
        </span>
      )}
    </div>
  );

  if (!ampliable) return miniatura;

  return (
    <>
      <button
        type="button"
        onClick={() => setGrande(true)}
        aria-label={`Ver la promoción «${b.titulo}» en tamaño real`}
        className="block rounded-[18px] text-left"
      >
        {miniatura}
      </button>

      <Modal
        open={grande}
        onClose={() => setGrande(false)}
        title="Así la ve el cliente"
        tipo="consulta"
      >
        <div className="flex justify-center">
          <div style={{ width: ANCHO_EN_LA_APP }}>
            {/* A TAMAÑO REAL: 390 px, que es el ancho con el que la app
                la dibuja en un teléfono. Sin escalar. */}
            <TarjetaDeBannerVisual b={b} compacta />
          </div>
        </div>
        {flojo && (
          <p className="mt-3 text-center text-sm text-text-muted">
            El título no alcanza el contraste mínimo sobre esta foto ({contraste?.toFixed(1)}:1).
            Pruebe con una imagen más oscura o quite la imagen.
          </p>
        )}
      </Modal>
    </>
  );
}
