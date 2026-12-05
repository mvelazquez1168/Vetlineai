import { useEffect, useState } from "react";
import { Invitacion, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonVolver,
  ChipEstado,
  Pantalla,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 18 · INVITE A UN AMIGO — fase 4, punto 3.
//
// ---------------------------------------------------------------------
// LO QUE SE PROMETE LO DICE EL PROGRAMA, NO ESTA PANTALLA
// ---------------------------------------------------------------------
//
// «₡10 000 a favor» o «20 % de descuento» llegan ya escritos desde el
// backend, que los arma con `textoDeBeneficio` del programa de
// referidos. Escribirlos acá sería prometer en la app algo que la caja
// no tiene por qué cumplir el día que la clínica cambie el programa.
//
// ---------------------------------------------------------------------
// UN INVITADO RECHAZADO NO APARECE
// ---------------------------------------------------------------------
//
// Ver `appCliente/invitar.ts`. No es un descuido: alguien que ya era
// cliente de la clínica no cuenta como referido, y mostrarlo como
// «rechazado» pondría al cliente a reclamar un beneficio que el
// programa nunca le prometió.
// ---------------------------------------------------------------------

const TONO: Record<Invitacion["invitados"][number]["estado"], "ok" | "aviso" | "neutro"> = {
  invitado: "neutro",
  registrado: "neutro",
  primera_visita: "aviso",
  beneficio: "ok",
};

export function Invitar() {
  const marca = useMarca();
  const [datos, setDatos] = useState<Invitacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .invitacion(marca.slug)
      .then((r) => vivo && setDatos(r))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  const texto =
    datos?.textoParaCompartir ??
    (datos
      ? `Le recomiendo ${marca.nombre} para su mascota. Con mi código ${datos.codigo ?? ""} ` +
        `usted recibe ${datos.ganaElInvitado ?? "un beneficio"} en su primera visita: ${datos.enlace ?? ""}`
      : "");

  const copiar = () => {
    if (!datos?.enlace) return;
    void navigator.clipboard
      .writeText(datos.enlace)
      .then(() => {
        setCopiado(true);
        window.setTimeout(() => setCopiado(false), 2500);
      })
      .catch(() => setError("No se pudo copiar el enlace."));
  };

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/cuenta`} />
          <h1 className="m-0 text-[20px] font-bold leading-tight">Invite a un amigo</h1>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {datos?.activo === false && (
          <AvisoInformativo>
            Esta clínica no tiene programa de referidos por ahora.
          </AvisoInformativo>
        )}

        {datos?.activo && (
          <>
            {/* EL CÓDIGO, GRANDE. Es lo que el cliente dicta por teléfono
                cuando compartir el enlace no es opción. */}
            <div className="flex flex-col items-center gap-2 rounded-[18px] bg-surface p-5">
              <span className="text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
                Su código
              </span>
              <span className="text-[28px] font-bold leading-none tracking-wide text-primary">
                {datos.codigo}
              </span>
            </div>

            <div className="flex flex-col gap-2.5 rounded-[18px] bg-surface p-4">
              <span className="text-[15px] font-bold">Cómo funciona</span>
              <span className="text-[14px] leading-snug">
                Su amigo recibe <strong>{datos.ganaElInvitado}</strong> cuando venga por primera
                vez con su código.
              </span>
              <span className="text-[14px] leading-snug">
                Usted recibe <strong>{datos.ganaQuienInvita}</strong> cuando él termine esa
                primera visita.
              </span>
              {datos.quedanEsteAno !== null && (
                <span className="text-[13px] text-text-tenue-fuerte">
                  {datos.quedanEsteAno > 0
                    ? `Le quedan ${datos.quedanEsteAno} beneficios por recibir este año.`
                    : "Ya alcanzó el máximo de beneficios de este año."}
                </span>
              )}
            </div>

            <a
              href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[50px] w-full items-center justify-center rounded-[14px] bg-primary text-[15px] font-bold text-sobre-primary no-underline"
            >
              Compartir por WhatsApp
            </a>

            <button
              type="button"
              onClick={copiar}
              className="min-h-[46px] w-full rounded-[14px] border-2 border-primary bg-transparent text-[15px] font-bold text-primary"
            >
              {copiado ? "Enlace copiado" : "Copiar el enlace"}
            </button>

            <h2 className="m-0 mt-1 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              Sus invitados
            </h2>

            {datos.invitados.length === 0 && (
              <AvisoInformativo>
                Todavía no invitó a nadie. Comparta su enlace y acá va a ver cómo le va a cada uno.
              </AvisoInformativo>
            )}

            {datos.invitados.length > 0 && (
              <div className="flex flex-col rounded-[18px] bg-surface px-4">
                {datos.invitados.map((i, pos, todos) => (
                  <div
                    key={`${i.nombre}-${i.registradoEn}`}
                    className={`flex min-h-[54px] items-center justify-between gap-2 py-2.5 ${
                      pos < todos.length - 1 ? "border-b border-black/5" : ""
                    }`}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      {/* SIN `truncate`: un nombre cortado («Marcela
                          Jim…») es exactamente el dato que el cliente
                          vino a buscar. Que envuelva. */}
                      <span className="text-[15px] font-semibold leading-snug">{i.nombre}</span>
                      <span className="text-[13px] text-text-tenue-fuerte">
                        {fechaCorta(i.registradoEn)}
                      </span>
                    </div>
                    <ChipEstado tono={TONO[i.estado]}>{i.etiqueta}</ChipEstado>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Pantalla>
  );
}
