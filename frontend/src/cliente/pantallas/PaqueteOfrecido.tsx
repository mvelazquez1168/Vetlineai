import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PaqueteOfrecido as Datos, apiCliente } from "../apiCliente";
import { AvisoDeError, BotonPrincipal, BotonVolver, Pantalla } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// EL PAQUETE QUE ANUNCIA UN BANNER — el destino «ver un paquete» que
// quedó pendiente del prompt 17.
//
// NO HAY BOTÓN DE COMPRAR. Ver el encabezado de
// `appCliente/paqueteOfrecido.ts`: la app no cobra, y un «Comprar» que
// termina en «acérquese a la clínica» es peor que no tenerlo.
// ---------------------------------------------------------------------

function colones(monto: number): string {
  return `₡${Math.round(monto).toLocaleString("es-CR")}`;
}

export function PaqueteOfrecido() {
  const marca = useMarca();
  const navegar = useNavigate();
  const { id = "" } = useParams();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .paqueteOfrecido(marca.slug, id)
      .then((r) => vivo && setDatos(r))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/promociones`} />
          <h1 className="m-0 truncate text-[20px] font-bold leading-tight">
            {datos?.nombre ?? "Paquete"}
          </h1>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {datos && (
          <>
            <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[24px] font-bold text-primary">
                  {colones(datos.precio)}
                </span>
                {datos.descuentoPct !== null && datos.descuentoPct > 0 && (
                  <span className="text-[14px] font-semibold text-text-tenue-fuerte">
                    {Math.round(datos.descuentoPct)} % menos que suelto
                  </span>
                )}
              </div>
              {datos.descripcion && (
                <p className="m-0 whitespace-pre-wrap text-[15px] leading-snug">
                  {datos.descripcion}
                </p>
              )}
              {datos.vigenciaDias !== null && (
                <span className="text-[13px] text-text-tenue-fuerte">
                  Vale por {datos.vigenciaDias} días desde que lo compra.
                </span>
              )}
            </div>

            {datos.componentes.length > 0 && (
              <div className="flex flex-col rounded-[18px] bg-surface px-4">
                <span className="pb-0.5 pt-3 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
                  Qué incluye
                </span>
                {datos.componentes.map((c, i, todos) => (
                  <div
                    key={`${c.etiqueta}-${i}`}
                    className={`flex min-h-[44px] items-center text-[15px] ${
                      i < todos.length - 1 ? "border-b border-black/5" : ""
                    }`}
                  >
                    {c.lectura}
                  </div>
                ))}
              </div>
            )}

            <p className="m-0 text-[14px] leading-snug text-text-tenue-fuerte">
              Este paquete se compra en la clínica. Si le interesa, pida una cita y lo
              conversamos ahí.
            </p>

            <BotonPrincipal onClick={() => navegar(`/c/${marca.slug}/pedir-cita`)}>
              Pedir una cita
            </BotonPrincipal>
          </>
        )}
      </div>
    </Pantalla>
  );
}
