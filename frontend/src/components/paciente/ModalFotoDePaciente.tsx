import { useEffect, useRef, useState } from "react";
import { Button, Modal, useToast } from "../ui";
import { recortarEnCirculo } from "../../cliente/recorteDeFoto";
import { pacientesApi } from "../../lib/pacientesApi";
import { olvidarFoto } from "../../lib/fotoProtegida";

// ---------------------------------------------------------------------
// LA FOTO DEL PACIENTE, DESDE LA CLÍNICA
// ---------------------------------------------------------------------
//
// Hasta ahora la foto solo podía entrar por la app del cliente. La
// clínica la veía —cuando el cliente la había subido— y no podía hacer
// nada: ni ponerle una a un paciente que llega en brazos, ni corregir
// una que quedó mal. Medido en producción: de 3 265 pacientes, **uno**
// tenía foto.
//
// ---------------------------------------------------------------------
// EL MISMO RECORTE QUE LA APP, LITERALMENTE LA MISMA FUNCIÓN
// ---------------------------------------------------------------------
//
// `recortarEnCirculo` vive en `cliente/recorteDeFoto.ts` y es la que usa
// el teléfono. No se copia acá: se importa. Si fueran dos funciones, un
// día la app guardaría 640 px y la web 512, o una respetaría la
// orientación EXIF y la otra dejaría las fotos de iPhone acostadas.
//
// Es la misma foto en los dos lados —un objeto, una columna—, así que
// tiene que entrar igual por las dos puertas.
//
// ---------------------------------------------------------------------
// LA VISTA PREVIA ES EL RECORTE, NO LA FOTO ELEGIDA
// ---------------------------------------------------------------------
//
// Lo que se muestra antes de guardar es el cuadrado ya recortado, el
// mismo que se va a subir. Mostrar la foto original y recortarla al
// guardar es cómo se termina con una cabeza cortada en el avatar sin que
// nadie lo haya visto venir.
// ---------------------------------------------------------------------

/** El mismo lado que usa la app (`LADO_DE_LA_FOTO` en Mascota.tsx). */
const LADO = 640;

/** El mismo tope que impone el servidor. */
const TOPE_MB = 5;

const FORMATOS = "image/jpeg,image/png,image/webp";

export function ModalFotoDePaciente({
  abierto,
  pacienteId,
  nombre,
  fotoUrl,
  onCerrar,
  onCambiada,
}: {
  abierto: boolean;
  pacienteId: string;
  nombre?: string | null;
  /** La que está guardada hoy, para saber si se puede quitar. */
  fotoUrl?: string | null;
  onCerrar: () => void;
  /** La ficha tiene que recargar: la URL cambia con la foto. */
  onCambiada: () => void;
}) {
  const toast = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const [recorte, setRecorte] = useState<Blob | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState(false);

  // Al abrir se limpia: el mismo modal sirve para el siguiente paciente
  // y no puede quedar la foto elegida del anterior.
  useEffect(() => {
    if (!abierto) return;
    setRecorte(null);
    setVistaPrevia(null);
    setConfirmandoQuitar(false);
  }, [abierto]);

  // La URL de objeto de la vista previa se libera: es una sola, no
  // decenas de avatares, y acá sí se sabe cuándo deja de usarse.
  useEffect(() => {
    return () => {
      if (vistaPrevia) URL.revokeObjectURL(vistaPrevia);
    };
  }, [vistaPrevia]);

  const elegir = async (archivo: File) => {
    // EL TIPO SE COMPRUEBA ACÁ TAMBIÉN. El `accept` del input es una
    // sugerencia: en el diálogo de archivos se puede elegir «todos los
    // archivos» y mandar un PDF.
    if (!FORMATOS.split(",").includes(archivo.type)) {
      toast.error("La foto tiene que ser una imagen JPG, PNG o WEBP.");
      return;
    }
    setOcupado(true);
    try {
      const cuadrada = await recortarEnCirculo(archivo, LADO);
      if (cuadrada.size > TOPE_MB * 1024 * 1024) {
        // Sería raro —el recorte reduce— pero el mensaje tiene que
        // existir: una imagen enorme y muy ruidosa puede no bajar.
        toast.error(`La foto pesa más de ${TOPE_MB} MB incluso recortada. Pruebe con otra.`);
        return;
      }
      if (vistaPrevia) URL.revokeObjectURL(vistaPrevia);
      setRecorte(cuadrada);
      setVistaPrevia(URL.createObjectURL(cuadrada));
    } catch (err) {
      toast.error((err as Error).message || "No se pudo preparar la foto.");
    } finally {
      setOcupado(false);
    }
  };

  const guardar = async () => {
    if (!recorte) return;
    setOcupado(true);
    try {
      await pacientesApi.guardarFoto(pacienteId, recorte);
      // LA CACHÉ DE `fotoProtegida` SE OLVIDA. Está indexada por URL, y
      // la URL vieja seguiría devolviendo la imagen vieja desde memoria
      // hasta recargar la página entera.
      olvidarFoto(fotoUrl);
      toast.exito("Foto guardada. El dueño también la ve en la app.");
      onCambiada();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async () => {
    setOcupado(true);
    try {
      await pacientesApi.quitarFoto(pacienteId);
      olvidarFoto(fotoUrl);
      toast.exito("Foto quitada.");
      onCambiada();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={fotoUrl ? `Foto de ${nombre ?? "la mascota"}` : `Agregar la foto de ${nombre ?? "la mascota"}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {fotoUrl && !confirmandoQuitar && (
              <Button variant="ghost" onClick={() => setConfirmandoQuitar(true)} disabled={ocupado}>
                Quitar la foto
              </Button>
            )}
            {confirmandoQuitar && (
              <Button variant="danger" onClick={() => void quitar()} disabled={ocupado}>
                {ocupado ? "Quitando…" : "Sí, quitarla"}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCerrar} disabled={ocupado}>
              Cerrar
            </Button>
            <Button onClick={() => void guardar()} disabled={ocupado || !recorte}>
              {ocupado ? "Guardando…" : "Guardar la foto"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {confirmandoQuitar && (
          <p className="rounded-lg bg-error/10 p-2 text-sm text-text-muted">
            Se quita la foto del expediente y el dueño deja de verla en la app. Puede volver a subir
            otra cuando quiera.
          </p>
        )}

        <div className="flex items-center gap-4">
          {/* El círculo es el mismo con el que la ve el cliente en su
              app: lo hace el CSS sobre un cuadrado, no el archivo. */}
          <div className="h-28 w-28 flex-shrink-0 overflow-hidden rounded-full border border-black/10 bg-primary-suave">
            {vistaPrevia ? (
              <img src={vistaPrevia} alt="Vista previa" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-text-muted">
                sin foto nueva
              </div>
            )}
          </div>
          <div className="text-sm text-text-muted">
            <p className="font-semibold text-text-primary">
              {vistaPrevia ? "Así va a quedar" : "Elija una foto"}
            </p>
            <p className="mt-1">
              Se recorta en cuadrado desde el centro y se reduce a {LADO} px. JPG, PNG o WEBP, hasta{" "}
              {TOPE_MB} MB.
            </p>
            <Button
              variant="secondary"
              className="mt-2"
              onClick={() => entrada.current?.click()}
              disabled={ocupado}
            >
              {vistaPrevia ? "Elegir otra" : "Elegir una foto"}
            </Button>
          </div>
        </div>

        <input
          ref={entrada}
          type="file"
          accept={FORMATOS}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            // El valor se limpia para que elegir el MISMO archivo otra
            // vez vuelva a disparar el `change`.
            e.target.value = "";
            if (f) void elegir(f);
          }}
        />

        <p className="text-xs text-text-muted">
          Es la misma foto que ve el dueño en la app del cliente: si la cambia acá, la ve allá, y al
          revés.
        </p>
      </div>
    </Modal>
  );
}
