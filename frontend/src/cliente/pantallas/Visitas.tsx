import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { VisitaEnLista, apiCliente } from "../apiCliente";
import { AvisoDeError, IconoFlecha, IconoInfo, Pantalla, fechaCorta } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// LA LISTA DE VISITAS.
//
// No está dibujada en el recorrido: el diseño entra directo al informe
// desde la ficha, porque su ejemplo tiene una sola visita. Con tres años
// de historia hacen falta una lista, y esta es la mínima que sirve: la
// fecha, quién atendió y la primera línea del «qué encontramos», que es
// lo que permite reconocer cuál era.
//
// SOLO LAS VISITAS CON INFORME PUBLICADO. Una visita cuyo informe el
// médico retuvo no aparece — ni siquiera como una fila sin contenido:
// eso sería decirle al cliente que hubo algo que no le quieren contar,
// que es lo contrario de lo que «retener para conversarlo» busca.
// ---------------------------------------------------------------------

export function Visitas() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [visitas, setVisitas] = useState<VisitaEnLista[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .visitas(marca.slug, id)
      .then((r) => {
        if (vivo) setVisitas(r.visitas);
      })
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudieron cargar las visitas.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-6">
        <Link
          to={`/c/${marca.slug}/mascotas/${id}`}
          aria-label="Volver"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text-primary no-underline"
        >
          <IconoFlecha className="rotate-180" />
        </Link>
        <h1 className="m-0 text-[24px] font-bold">Visitas</h1>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {visitas && visitas.length === 0 && (
          <div className="rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed text-text-tenue-fuerte">
            Todavía no hay ningún resumen de visita publicado para esta mascota.
          </div>
        )}

        <div className="flex flex-col gap-3">
          {(visitas ?? []).map((v) => (
            <Link
              key={v.informeId}
              to={`/c/${marca.slug}/informes/${v.informeId}`}
              className="flex items-start justify-between gap-3 rounded-[18px] bg-surface p-4 text-text-primary no-underline"
            >
              <div className="flex flex-1 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-semibold">{fechaCorta(v.fecha)}</span>
                  {v.nuevo && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ background: "rgb(var(--color-accent))", color: "#FFFFFF" }}
                    >
                      NUEVO
                    </span>
                  )}
                </div>
                {v.medico && <span className="text-[13px] text-text-muted">{v.medico}</span>}
                {v.queEncontramos && (
                  <span className="line-clamp-2 text-[14px] leading-relaxed text-text-tenue-fuerte">
                    {v.queEncontramos}
                  </span>
                )}
              </div>
              <IconoFlecha className="mt-1 shrink-0 text-text-muted" />
            </Link>
          ))}
        </div>

        <div className="flex items-start gap-2.5 pt-1 text-[12px] leading-relaxed text-text-muted">
          <IconoInfo tamano={14} className="mt-0.5 shrink-0" />
          Acá aparecen los resúmenes que la clínica publicó. Si falta alguno, pregúntele a la
          clínica.
        </div>
      </div>
    </Pantalla>
  );
}
