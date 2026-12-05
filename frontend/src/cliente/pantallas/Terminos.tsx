import { useState } from "react";
import { TerminosVigentes, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  BotonPrincipal,
  IconoCheck,
  IconoFlecha,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 2 · TÉRMINOS Y PRIVACIDAD
//
// Se muestra la primera vez y cada vez que la clínica publica una
// versión nueva. Lo que decide eso es el backend (compara la versión
// publicada con lo que este cliente aceptó): la pantalla no calcula
// nada, solo muestra y manda la aceptación.
//
// EL RESUMEN SON LÍNEAS, NO PÁRRAFOS. La clínica escribe un punto por
// línea en un solo campo; acá cada línea es un ítem con su bolita. El
// último punto —el aviso de emergencias, que el backend EXIGE que esté—
// se pinta con el acento y en negrita, como en el diseño.
// ---------------------------------------------------------------------

export function Terminos({
  terminos,
  alAceptar,
}: {
  terminos: TerminosVigentes;
  alAceptar: () => void;
}) {
  const marca = useMarca();
  const [marcado, setMarcado] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState<"terminos" | "privacidad" | null>(null);

  async function aceptar() {
    setCargando(true);
    setError(null);
    try {
      await apiCliente.aceptarTerminos(marca.slug, terminos.id);
      alAceptar();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo registrar su aceptación. Intente de nuevo."
      );
    } finally {
      setCargando(false);
    }
  }

  // EL TEXTO COMPLETO, en la misma pantalla y no en otra ruta: es un
  // texto que se lee y se vuelve, y una navegación de ida y vuelta en un
  // teléfono pierde el estado de la casilla.
  if (leyendo) {
    const titulo = leyendo === "terminos" ? "Términos de uso" : "Política de privacidad";
    const cuerpo = leyendo === "terminos" ? terminos.terminos : terminos.privacidad;
    return (
      <div className="tope-seguro col-telefono flex min-h-[100dvh] flex-col gap-4 px-5 pb-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Volver"
            onClick={() => setLeyendo(null)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface"
          >
            <IconoFlecha className="rotate-180 text-text-primary" />
          </button>
          <h1 className="m-0 text-[20px] font-bold">{titulo}</h1>
        </div>
        {/* `whitespace-pre-wrap` y no un intérprete de markdown: el texto
            lo escribe la clínica en un campo de texto, y pasarlo por un
            intérprete haría que un `#` suelto cambie el tamaño de una
            línea sin que nadie lo haya pedido. Lo que se respeta son los
            saltos de línea, que es lo que la clínica puso. */}
        <div className="whitespace-pre-wrap rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed">
          {cuerpo}
        </div>
      </div>
    );
  }

  return (
    <div className="tope-seguro col-telefono flex min-h-[100dvh] flex-col gap-4 px-5 pb-6">
      <div className="flex flex-col items-center gap-2.5 text-center">
        {marca.logoUrl ? (
          <img
            src={marca.logoUrl}
            alt={marca.nombre}
            className="max-h-[48px] max-w-[180px] object-contain"
          />
        ) : (
          <div className="text-[20px] font-extrabold tracking-tight">{marca.nombre}</div>
        )}
        <h1 className="m-0 text-[22px] font-bold">Antes de empezar</h1>
        <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
          {marca.nombre} {terminos.version > 1 ? "actualizó" : "publicó"} sus términos y su política
          de privacidad. Este es el resumen:
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
        {terminos.resumen.map((linea, i) => {
          const esEmergencias = /no atiende emergencias/i.test(linea);
          return (
            <div key={i} className="flex gap-3">
              <span
                className="mt-[7px] h-2 w-2 shrink-0 rounded"
                style={{
                  background: esEmergencias
                    ? "rgb(var(--color-accent))"
                    : "rgb(var(--color-primary))",
                }}
              />
              <span
                className={`text-[14px] leading-relaxed ${esEmergencias ? "font-semibold" : ""}`}
              >
                {linea}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setLeyendo("terminos")}
          className="flex min-h-11 items-center justify-between rounded-[14px] bg-surface px-4 text-[15px] font-semibold"
        >
          Leer los términos completos
          <IconoFlecha tamano={18} className="text-text-muted" />
        </button>
        <button
          type="button"
          onClick={() => setLeyendo("privacidad")}
          className="flex min-h-11 items-center justify-between rounded-[14px] bg-surface px-4 text-[15px] font-semibold"
        >
          Leer la política de privacidad
          <IconoFlecha tamano={18} className="text-text-muted" />
        </button>
      </div>

      <label className="mt-1 flex min-h-11 items-start gap-3 text-[14px] leading-relaxed">
        {/* La casilla es un botón real con `role=checkbox` y no un
            `<input type=checkbox>` pintado: el diseño pide un cuadrado
            de 24 px con el check blanco, y un checkbox nativo no se
            puede estilar así en iOS. El teclado y el lector de pantalla
            siguen funcionando porque es un botón con su estado. */}
        <button
          type="button"
          role="checkbox"
          aria-checked={marcado}
          onClick={() => setMarcado(!marcado)}
          className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2"
          style={{
            background: marcado ? "rgb(var(--color-primary))" : "#FFFFFF",
            borderColor: marcado ? "rgb(var(--color-primary))" : "rgb(var(--color-borde-fuerte))",
            color: "rgb(var(--color-sobre-primary))",
          }}
        >
          {marcado && <IconoCheck />}
        </button>
        <span onClick={() => setMarcado(!marcado)}>
          He leído y acepto los términos y la política de privacidad de {marca.nombre}.
        </span>
      </label>

      {error && <AvisoDeError>{error}</AvisoDeError>}

      <div className="mt-auto flex flex-col gap-2">
        <BotonPrincipal cargando={cargando} deshabilitado={!marcado} onClick={() => void aceptar()}>
          Aceptar y continuar
        </BotonPrincipal>
        <span className="text-center text-[12px] text-text-muted">
          Versión {terminos.version} · vigente desde el {fechaCorta(terminos.vigenteDesde)} ·
          Redactados por la clínica
        </span>
      </div>
    </div>
  );
}
