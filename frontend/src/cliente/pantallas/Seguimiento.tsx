import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SeguimientoPendiente, apiCliente } from "../apiCliente";
import { AvisoDeError, BotonPrincipal, IconoInfo, Pantalla } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 9 · SEGUIMIENTO
//
// Mejor / Igual / Peor, una nota opcional, y enviar.
//
// ---------------------------------------------------------------------
// «PEOR» CAMBIA LA PANTALLA, Y ESE ES EL PUNTO
// ---------------------------------------------------------------------
//
// El diseño lo dice en su nota al pie: «Si marca "Peor", la clínica
// recibe un aviso urgente y le mostramos el teléfono para llamar ahora.
// Esta app no atiende emergencias».
//
// Eso NO puede ser un cartelito debajo del formulario que nadie lee
// antes de elegir. Acá el aviso aparece **en cuanto se toca "Peor"**,
// con el teléfono como un botón de llamar, y vuelve a aparecer después
// de enviar. Un dueño que marcó que su animal está peor tiene que
// terminar esta pantalla sabiendo que puede llamar ahora mismo.
//
// EL TEXTO DEL AVISO VIENE DEL SERVIDOR, no está escrito acá: es lo que
// la clínica tiene que poder cambiar el día que cambie su política.
// ---------------------------------------------------------------------

type Respuesta = "mejor" | "igual" | "peor";

const OPCIONES: Array<{ valor: Respuesta; etiqueta: string; tono: string }> = [
  { valor: "mejor", etiqueta: "Mejor", tono: "ok" },
  { valor: "igual", etiqueta: "Igual", tono: "neutro" },
  { valor: "peor", etiqueta: "Peor", tono: "alerta" },
];

export function Seguimiento() {
  const marca = useMarca();
  const navegar = useNavigate();
  const [pendientes, setPendientes] = useState<SeguimientoPendiente[] | null>(null);
  const [elegida, setElegida] = useState<Respuesta | null>(null);
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState<{ aviso: string | null; telefono: string | null } | null>(
    null
  );

  useEffect(() => {
    let vivo = true;
    apiCliente
      .seguimientos(marca.slug)
      .then((r) => {
        if (vivo) setPendientes(r.seguimientos);
      })
      .catch(() => {
        if (vivo) setPendientes([]);
      });
  }, [marca.slug]);

  const actual = pendientes?.[0] ?? null;

  async function enviar() {
    if (!actual || !elegida) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await apiCliente.responderSeguimiento(
        marca.slug,
        actual.id,
        elegida,
        nota.trim() || null
      );
      setEnviado({ aviso: r.aviso, telefono: r.telefonoClinica });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar su respuesta.");
    } finally {
      setEnviando(false);
    }
  }

  if (pendientes !== null && !actual && !enviado) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-3 px-6 pb-6">
          <h1 className="m-0 text-[24px] font-bold">Seguimiento</h1>
          <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
            No hay nada pendiente de contestar. Cuando pasen unos días de una visita, le vamos a
            preguntar cómo sigue su mascota.
          </p>
        </div>
      </Pantalla>
    );
  }

  if (enviado) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-4 px-6 pb-6">
          <h1 className="m-0 text-[24px] font-bold">Gracias por contarnos</h1>
          {enviado.aviso ? (
            <>
              <div
                className="flex items-start gap-3 rounded-[18px] p-4"
                style={{
                  background: "rgb(var(--estado-alerta-fondo))",
                  color: "rgb(var(--estado-alerta-texto))",
                }}
              >
                <IconoInfo className="mt-0.5 shrink-0" />
                <span className="text-[15px] font-semibold leading-relaxed">{enviado.aviso}</span>
              </div>
              {enviado.telefono && (
                <a
                  href={`tel:${enviado.telefono}`}
                  className="flex h-[54px] items-center justify-center rounded-[14px] bg-primary text-[16px] font-bold text-sobre-primary no-underline"
                >
                  Llamar al {enviado.telefono}
                </a>
              )}
            </>
          ) : (
            <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
              Se lo pasamos a la clínica. Si algo cambia, llámenos.
            </p>
          )}
          <button
            type="button"
            onClick={() => navegar(`/c/${marca.slug}/inicio`)}
            className="min-h-11 text-[15px] font-semibold text-primary"
          >
            Volver al inicio
          </button>
        </div>
      </Pantalla>
    );
  }

  if (!actual) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro px-6 pb-6 text-[14px] text-text-muted">Un momento…</div>
      </Pantalla>
    );
  }

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-4 px-6 pb-6">
        <span className="text-[11px] font-bold tracking-wide text-text-muted">
          DESPUÉS DE LA VISITA
        </span>
        <h1 className="m-0 text-[26px] font-bold leading-tight">
          ¿Cómo sigue {actual.pacienteNombre}?
        </h1>
        <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
          La clínica quiere saber cómo va con el tratamiento.
        </p>

        <div className="grid grid-cols-3 gap-3">
          {OPCIONES.map((o) => {
            const activa = elegida === o.valor;
            return (
              <button
                key={o.valor}
                type="button"
                onClick={() => setElegida(o.valor)}
                aria-pressed={activa}
                className="flex h-[72px] items-center justify-center rounded-[18px] text-[16px] font-bold"
                style={{
                  background: activa
                    ? `rgb(var(--estado-${o.tono}-fondo))`
                    : "rgb(var(--color-surface))",
                  color: activa
                    ? `rgb(var(--estado-${o.tono}-texto))`
                    : "rgb(var(--color-text-primary))",
                  boxShadow: activa
                    ? `inset 0 0 0 2px rgb(var(--estado-${o.tono}-texto))`
                    : "none",
                }}
              >
                {o.etiqueta}
              </button>
            );
          })}
        </div>

        {/* EL AVISO APARECE AL ELEGIR «PEOR», no después de enviar. Ver
            el encabezado: es la diferencia entre informar y avisar. */}
        {elegida === "peor" && (
          <div
            className="flex items-start gap-3 rounded-[18px] p-4"
            style={{
              background: "rgb(var(--estado-alerta-fondo))",
              color: "rgb(var(--estado-alerta-texto))",
            }}
          >
            <IconoInfo className="mt-0.5 shrink-0" />
            <span className="text-[14px] leading-relaxed">
              Al enviar, la clínica recibe un aviso urgente.{" "}
              <strong>Esta app no atiende emergencias</strong>: si es grave, llame ahora
              {marca.telefono ? (
                <>
                  {" "}
                  al{" "}
                  <a href={`tel:${marca.telefono}`} className="font-bold underline">
                    {marca.telefono}
                  </a>
                </>
              ) : (
                " a la clínica"
              )}
              .
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="nota" className="text-[14px] font-semibold">
            ¿Algo que quiera contarnos? (opcional)
          </label>
          <textarea
            id="nota"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={3}
            maxLength={2000}
            className="rounded-[14px] border-2 bg-surface p-3 text-[15px]"
            style={{ borderColor: "rgb(var(--color-borde-fuerte))" }}
          />
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        <BotonPrincipal cargando={enviando} deshabilitado={!elegida} onClick={() => void enviar()}>
          Enviar a la clínica
        </BotonPrincipal>
      </div>
    </Pantalla>
  );
}
