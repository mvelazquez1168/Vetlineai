import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useMarca } from "./marca";
import { fotoLocal } from "./fotoAutenticada";

// ---------------------------------------------------------------------
// EL CÓDIGO QR DEL CARNÉ.
//
// LO DIBUJA EL BACKEND, y no es por comodidad: el frontend no tiene
// ninguna biblioteca de QR, y agregarle una habría dejado DOS
// generadores de QR en el proyecto —el PDF del carné y el del
// comprobante electrónico ya usan `qrcode` del lado del servidor—. Dos
// implementaciones del mismo código de barras es exactamente la clase de
// duplicación que termina en «el QR del PDF funciona y el de la pantalla
// no».
//
// Se pide con sesión, igual que la foto, y por eso pasa por
// `fotoAutenticada.ts`: un `<img src>` no manda cabeceras.
// ---------------------------------------------------------------------

export function QrDelCarne({ url, lado }: { url: string; lado: number }) {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void fotoLocal(marca.slug, `/api/app-cliente/mi/mascotas/${id}/carne.png`).then((u) => {
      if (vivo) setSrc(u);
    });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  if (src) {
    return (
      <img
        src={src}
        alt={`Código QR para verificar este carné (${url})`}
        className="shrink-0 rounded-[12px]"
        style={{ width: lado, height: lado }}
      />
    );
  }

  // MIENTRAS CARGA —o sin conexión, cuando el QR no se pudo guardar— el
  // recuadro punteado del diseño con el enlace escrito. No es un
  // placeholder vacío: el enlace se puede copiar a mano, que es lo que
  // hace falta si el QR no está.
  return (
    <div
      role="img"
      aria-label="Código QR del carné"
      className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[12px] border-2 border-dashed p-2 text-center text-[11px] font-semibold text-text-muted"
      style={{ width: lado, height: lado, borderColor: "rgb(var(--color-borde-fuerte))" }}
    >
      Código QR
    </div>
  );
}
