import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DocumentoCompartido, apiCliente, descargarAutenticado } from "../apiCliente";
import { AvisoDeError, IconoFlecha, IconoInfo, Pantalla, fechaCorta } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 7 · DOCUMENTOS COMPARTIDOS
//
// LA FRASE DEL PIE ES DEL DISEÑO Y NO ES DECORACIÓN: «Aquí solo aparece
// lo que la doctora decide compartir. Las notas internas del expediente
// no se muestran.» Es la que contesta la pregunta que un cliente se
// hace al ver esta pantalla —«¿y lo demás dónde está?»— y la que evita
// que crea que está viendo su expediente entero.
//
// LOS FILTROS SALEN DE LOS DOCUMENTOS QUE HAY, no de una lista fija. El
// diseño dibuja «Todos · Guías · Informes · Estudios» porque esos son
// los tipos de ESE ejemplo; una clínica con otros tipos vería pestañas
// vacías.
// ---------------------------------------------------------------------

function extensionDe(nombre: string): string {
  const punto = nombre.lastIndexOf(".");
  if (punto === -1) return "DOC";
  return nombre.slice(punto + 1).toUpperCase().slice(0, 4);
}

export function Documentos() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [documentos, setDocumentos] = useState<DocumentoCompartido[] | null>(null);
  const [filtro, setFiltro] = useState<string>("todos");
  const [error, setError] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .documentos(marca.slug, id)
      .then((r) => {
        if (vivo) setDocumentos(r.documentos);
      })
      .catch((err) => {
        if (vivo) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los documentos.");
        }
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  async function abrir(d: DocumentoCompartido) {
    setAbriendo(d.id);
    setError(null);
    try {
      const r = await descargarAutenticado(
        marca.slug,
        `/api/app-cliente/mi/documentos/${d.id}/archivo`
      );
      if (!r) {
        setError("No se pudo abrir el documento.");
        return;
      }
      // Se abre en una pestaña nueva: un PDF dentro de la app ocuparía
      // la pantalla entera y el visor del teléfono es mejor que
      // cualquiera que podamos dibujar.
      window.open(r.url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(r.url), 60_000);
      // Se marca visto al ABRIRLO —el backend lo hace al servir el
      // archivo—, así que la lista se refresca para apagar el «Nuevo».
      const refrescado = await apiCliente.documentos(marca.slug, id);
      setDocumentos(refrescado.documentos);
    } catch {
      setError("No se pudo abrir el documento.");
    } finally {
      setAbriendo(null);
    }
  }

  const tipos = [...new Set((documentos ?? []).map((d) => d.tipo).filter(Boolean))] as string[];
  const visibles = (documentos ?? []).filter((d) => filtro === "todos" || d.tipo === filtro);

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

        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[24px] font-bold">Documentos</h1>
          <span className="text-[14px] text-text-muted">Compartidos por la clínica</span>
        </div>

        {tipos.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {["todos", ...tipos].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFiltro(t)}
                className="min-h-11 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold"
                style={
                  filtro === t
                    ? {
                        background: "rgb(var(--color-primary))",
                        color: "rgb(var(--color-sobre-primary))",
                      }
                    : { background: "rgb(var(--color-surface))", color: "rgb(var(--color-text-muted))" }
                }
              >
                {t === "todos" ? "Todos" : t}
              </button>
            ))}
          </div>
        )}

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {documentos && visibles.length === 0 && (
          <div className="rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed text-text-tenue-fuerte">
            Todavía no hay documentos compartidos para esta mascota.
          </div>
        )}

        <div className="flex flex-col gap-3">
          {visibles.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => void abrir(d)}
              disabled={abriendo !== null}
              className="flex flex-col gap-2 rounded-[18px] bg-surface p-4 text-left disabled:opacity-60"
            >
              <div className="flex items-start gap-3">
                <span
                  className="mt-0.5 shrink-0 rounded-[8px] px-2 py-1 text-[10px] font-bold"
                  style={{
                    background: "rgb(var(--estado-neutro-fondo))",
                    color: "rgb(var(--estado-neutro-texto))",
                  }}
                >
                  {extensionDe(d.nombre)}
                </span>
                <div className="flex flex-1 flex-col gap-1">
                  <div className="flex items-start gap-2">
                    <span className="text-[15px] font-semibold leading-snug">{d.nombre}</span>
                    {d.vistoEn === null && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style={{
                          background: "rgb(var(--color-accent))",
                          color: "#FFFFFF",
                        }}
                      >
                        NUEVO
                      </span>
                    )}
                  </div>
                  <span className="text-[13px] text-text-muted">
                    {[fechaCorta(d.fecha), d.tipo, d.deVetlineAi ? "Preparado con Vetline Ai" : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </div>
              {d.descripcion && (
                <p className="m-0 text-[14px] italic leading-relaxed text-text-tenue-fuerte">
                  «{d.descripcion}»
                </p>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-start gap-2.5 pt-1 text-[12px] leading-relaxed text-text-muted">
          <IconoInfo tamano={14} className="mt-0.5 shrink-0" />
          Acá solo aparece lo que la clínica decide compartir. Las notas internas del expediente no
          se muestran.
        </div>
      </div>
    </Pantalla>
  );
}
