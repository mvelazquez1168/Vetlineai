import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  DosisDeHoy,
  LineaDeReceta,
  RecetaDelCliente,
  apiCliente,
} from "../apiCliente";
import {
  AvisoDeError,
  IconoCheck,
  IconoFlecha,
  Pantalla,
  Separador,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 8 · RECETA Y DOSIS
//
// Tres partes, en el orden del diseño: los medicamentos con su pauta y
// sus horarios, la lista de HOY que se marca, y el interruptor de los
// recordatorios.
//
// ---------------------------------------------------------------------
// MARCAR UNA DOSIS ES OPTIMISTA, Y SE DESHACE SOLO SI FALLA
// ---------------------------------------------------------------------
//
// El gesto tiene que responder al instante: alguien con un perro en una
// mano y el teléfono en la otra no espera medio segundo a que viaje un
// POST. Se pinta primero y, si el servidor rechaza, se vuelve atrás con
// el error a la vista. Lo contrario —esperar la respuesta— hace que la
// casilla parezca rota en una conexión lenta.
//
// «DÍA N DE M» SALE DEL SERVIDOR, no de una cuenta en la pantalla: la
// duración y la fecha de emisión están en la receta, y calcularlo acá
// sería el segundo lugar donde vive esa regla.
// ---------------------------------------------------------------------

function Pauta({ l }: { l: LineaDeReceta }) {
  const partes = [l.dosis, l.via, l.frecuencia, l.duracion].filter(
    (p) => p && String(p).trim() !== ""
  );
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[16px] font-bold">{l.medicamento}</span>
      {partes.length > 0 && (
        <span className="text-[14px] leading-relaxed text-text-tenue-fuerte">
          {partes.join(" · ")}
        </span>
      )}
      {l.indicaciones && (
        <span className="text-[14px] leading-relaxed text-text-tenue-fuerte">
          {l.indicaciones}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {l.horarios.map((h) => (
          <span
            key={h.id}
            className="rounded-full px-3 py-1 text-[13px] font-bold"
            style={{
              background: "rgb(var(--color-primary-suave))",
              color: "rgb(var(--color-primary-texto))",
            }}
          >
            {h.hora}
          </span>
        ))}
        {l.dia !== null && l.dias !== null && (
          <span className="text-[13px] text-text-muted">
            Día {l.dia} de {l.dias}
          </span>
        )}
      </div>
    </div>
  );
}

export function Receta() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [recetas, setRecetas] = useState<RecetaDelCliente[] | null>(null);
  const [dosis, setDosis] = useState<DosisDeHoy[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function cargar() {
    const [r, d] = await Promise.all([
      apiCliente.recetas(marca.slug, id),
      apiCliente.dosisDeHoy(marca.slug),
    ]);
    setRecetas(r.recetas);
    setDosis(d.dosis.filter((x) => x.pacienteId === id));
  }

  useEffect(() => {
    void cargar().catch((err) =>
      setError(err instanceof Error ? err.message : "No se pudo cargar la receta.")
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marca.slug, id]);

  async function marcar(horarioId: string, dada: boolean) {
    // Optimista: ver el encabezado.
    setDosis((previas) =>
      previas.map((d) => (d.horarioId === horarioId ? { ...d, dada } : d))
    );
    setError(null);
    try {
      await apiCliente.marcarDosis(marca.slug, horarioId, dada);
    } catch (err) {
      setDosis((previas) =>
        previas.map((d) => (d.horarioId === horarioId ? { ...d, dada: !dada } : d))
      );
      setError(err instanceof Error ? err.message : "No se pudo registrar la dosis.");
    }
  }

  async function cambiarRecordatorio(recetaId: string, activo: boolean) {
    setRecetas((previas) =>
      (previas ?? []).map((r) => (r.id === recetaId ? { ...r, recordarDosis: activo } : r))
    );
    try {
      await apiCliente.recordarDosis(marca.slug, recetaId, activo);
    } catch {
      setRecetas((previas) =>
        (previas ?? []).map((r) => (r.id === recetaId ? { ...r, recordarDosis: !activo } : r))
      );
      setError("No se pudo cambiar el recordatorio.");
    }
  }

  const vigentes = (recetas ?? []).filter((r) => r.vigente);
  const anteriores = (recetas ?? []).filter((r) => !r.vigente);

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

        <h1 className="m-0 text-[24px] font-bold">Receta y dosis</h1>
        {error && <AvisoDeError>{error}</AvisoDeError>}

        {recetas && vigentes.length === 0 && anteriores.length === 0 && (
          <div className="rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed text-text-tenue-fuerte">
            No hay ninguna receta publicada para esta mascota.
          </div>
        )}

        {vigentes.map((r) => (
          <div key={r.id} className="flex flex-col gap-3.5 rounded-[18px] bg-surface p-4">
            <span className="text-[13px] text-text-muted">
              Recetada el {fechaCorta(r.emitidaEn)}
            </span>
            {r.lineas.map((l, i) => (
              <div key={l.itemId} className="flex flex-col gap-3.5">
                {i > 0 && <Separador />}
                <Pauta l={l} />
              </div>
            ))}
            {r.instrucciones && (
              <>
                <Separador />
                <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
                  {r.instrucciones}
                </p>
              </>
            )}

            {/* EL INTERRUPTOR DE RECORDATORIOS, por receta. El diseño lo
                pone al pie de la pantalla; acá va en cada receta porque
                una mascota puede tener dos tratamientos a la vez y
                querer que le recuerden uno solo. */}
            <Separador />
            <label className="flex min-h-11 items-center justify-between gap-3">
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">Recordatorios por correo</span>
                <span className="text-[13px] text-text-muted">
                  Le avisamos cada mañana lo que hay que dar
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={r.recordarDosis}
                onClick={() => void cambiarRecordatorio(r.id, !r.recordarDosis)}
                className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
                style={{
                  background: r.recordarDosis
                    ? "rgb(var(--color-primary))"
                    : "rgb(var(--color-borde-fuerte))",
                }}
              >
                <span
                  className="absolute top-1 h-5 w-5 rounded-full bg-white transition-all"
                  style={{ left: r.recordarDosis ? 26 : 4 }}
                />
              </button>
            </label>
          </div>
        ))}

        {/* HOY */}
        {dosis.length > 0 && (
          <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
            <h2 className="m-0 text-[16px] font-bold">Hoy</h2>
            {dosis.map((d) => (
              <button
                key={d.horarioId}
                type="button"
                onClick={() => void marcar(d.horarioId, !d.dada)}
                className="flex min-h-11 items-center gap-3 text-left"
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2"
                  style={{
                    background: d.dada ? "rgb(var(--color-primary))" : "#FFFFFF",
                    borderColor: d.dada
                      ? "rgb(var(--color-primary))"
                      : "rgb(var(--color-borde-fuerte))",
                    color: "rgb(var(--color-sobre-primary))",
                  }}
                >
                  {d.dada && <IconoCheck />}
                </span>
                <span
                  className={`text-[15px] ${d.dada ? "text-text-muted line-through" : "font-semibold"}`}
                >
                  {d.medicamento} · {d.hora}
                </span>
              </button>
            ))}
          </div>
        )}

        {anteriores.length > 0 && (
          <div className="flex flex-col gap-3 pt-1">
            <h2 className="m-0 text-[16px] font-bold text-text-muted">Anteriores</h2>
            {anteriores.map((r) => (
              <div key={r.id} className="rounded-[18px] bg-surface p-4">
                <span className="text-[13px] text-text-muted">
                  {fechaCorta(r.emitidaEn)} · {r.lineas.map((l) => l.medicamento).join(", ")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Pantalla>
  );
}
