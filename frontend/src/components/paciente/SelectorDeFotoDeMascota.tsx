import { useEffect, useRef, useState } from "react";
import { Button, useToast } from "../ui";
import { recortarEnCirculo } from "../../cliente/recorteDeFoto";

// ---------------------------------------------------------------------
// ELEGIR LA FOTO DE UNA MASCOTA: UN SOLO LUGAR
// ---------------------------------------------------------------------
//
// Pedido del 11 de diciembre: que el alta de paciente también pueda
// cargar la foto, «con el mismo componente y el mismo almacenamiento
// que la foto de la ficha».
//
// Esto es ese componente. Elegir el archivo, recortarlo y mostrar la
// vista previa vivía dentro de `ModalFotoDePaciente`; se saca acá
// entero para que el alta no lo copie. Una segunda copia sería un
// segundo tamaño de recorte, un segundo tope de peso y un segundo
// criterio de qué formatos valen —y la foto es un objeto solo, en una
// columna sola—.
//
// LO QUE ESTE COMPONENTE NO HACE: subir. Devuelve el recorte y nada
// más. Lo necesitan dos flujos distintos —la ficha sube contra un
// paciente que ya existe; el alta tiene que crear el paciente primero y
// recién después subir— y meter las dos cosas acá adentro obligaría a
// que el componente supiera de cuál se trata.
//
// LA VISTA PREVIA ES EL RECORTE, NO LA FOTO ELEGIDA. Lo que se muestra
// es el cuadrado que se va a guardar. Mostrar el original y recortar al
// guardar es cómo se termina con una cabeza cortada en el avatar sin
// que nadie lo haya visto venir.
// ---------------------------------------------------------------------

/** El mismo lado que usa la app (`LADO_DE_LA_FOTO` en Mascota.tsx). */
export const LADO_DE_LA_FOTO = 640;

/** El mismo tope que impone el servidor. */
export const TOPE_MB_DE_LA_FOTO = 5;

export const FORMATOS_DE_FOTO = "image/jpeg,image/png,image/webp";

export function SelectorDeFotoDeMascota({
  vistaPrevia,
  alElegir,
  deshabilitado = false,
  ocupadoExterno = false,
  textoVacio = "Sin foto",
  ayuda,
}: {
  /** La URL de la vista previa actual, o `null`. La maneja quien lo usa. */
  vistaPrevia: string | null;
  /** El recorte listo para subir, y su URL de vista previa. */
  alElegir: (recorte: Blob, urlDeVistaPrevia: string) => void;
  deshabilitado?: boolean;
  /** Para que el botón se apague mientras quien lo usa está guardando. */
  ocupadoExterno?: boolean;
  textoVacio?: string;
  /** Una línea extra debajo de la ayuda fija. */
  ayuda?: string;
}) {
  const toast = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const [preparando, setPreparando] = useState(false);
  const ocupado = preparando || ocupadoExterno || deshabilitado;

  const elegir = async (archivo: File): Promise<void> => {
    // EL TIPO SE COMPRUEBA ACÁ TAMBIÉN. El `accept` del input es una
    // sugerencia: en el diálogo de archivos se puede elegir «todos los
    // archivos» y mandar un PDF.
    if (!FORMATOS_DE_FOTO.split(",").includes(archivo.type)) {
      toast.error("La foto tiene que ser una imagen JPG, PNG o WEBP.");
      return;
    }
    setPreparando(true);
    try {
      const cuadrada = await recortarEnCirculo(archivo, LADO_DE_LA_FOTO);
      if (cuadrada.size > TOPE_MB_DE_LA_FOTO * 1024 * 1024) {
        // Sería raro —el recorte reduce— pero el mensaje tiene que
        // existir: una imagen enorme y muy ruidosa puede no bajar.
        toast.error(
          `La foto pesa más de ${TOPE_MB_DE_LA_FOTO} MB incluso recortada. Pruebe con otra.`
        );
        return;
      }
      alElegir(cuadrada, URL.createObjectURL(cuadrada));
    } catch (err) {
      toast.error((err as Error).message || "No se pudo preparar la foto.");
    } finally {
      setPreparando(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      {/* El círculo es el mismo con el que la ve el cliente en su app:
          lo hace el CSS sobre un cuadrado, no el archivo. */}
      <div className="h-28 w-28 flex-shrink-0 overflow-hidden rounded-full border border-black/10 bg-primary-suave">
        {vistaPrevia ? (
          <img src={vistaPrevia} alt="Vista previa" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-2 text-center text-xs text-text-muted">
            {textoVacio}
          </div>
        )}
      </div>
      <div className="text-sm text-text-muted">
        <p className="font-semibold text-text-primary">
          {vistaPrevia ? "Así va a quedar" : "Elija una foto"}
        </p>
        <p className="mt-1">
          Se recorta en cuadrado desde el centro y se reduce a {LADO_DE_LA_FOTO} px. JPG, PNG o
          WEBP, hasta {TOPE_MB_DE_LA_FOTO} MB.
        </p>
        {ayuda && <p className="mt-1">{ayuda}</p>}
        <Button
          variant="secondary"
          className="mt-2"
          onClick={() => entrada.current?.click()}
          disabled={ocupado}
        >
          {preparando ? "Preparando…" : vistaPrevia ? "Elegir otra" : "Elegir una foto"}
        </Button>
      </div>

      {/* UN SOLO `input`, SIN `capture`.
          En un teléfono, el selector de archivos del sistema ya ofrece
          la cámara junto a la galería; poner `capture` fuerza la cámara
          y ESCONDE la galería, que es lo contrario de lo que se quiere
          para una foto que muchas veces ya está tomada. En una
          computadora, el mismo input abre la cámara si el sistema la
          expone. */}
      <input
        ref={entrada}
        type="file"
        accept={FORMATOS_DE_FOTO}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          // El valor se limpia para que elegir el MISMO archivo otra
          // vez vuelva a disparar el `change`.
          e.target.value = "";
          if (f) void elegir(f);
        }}
      />
    </div>
  );
}
