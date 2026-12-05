import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { InformeDeVisita, RecetaDelCliente, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  IconoCalendario,
  IconoFlecha,
  IconoInfo,
  Pantalla,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 6 · INFORME DE LA VISITA
//
// Tres bloques con su título en versalitas, y el tercero —«LLAME A LA
// CLÍNICA SI…»— con el acento: es el único bloque de toda la app que
// puede evitar que alguien espere de más.
//
// LO QUE NO ESTÁ, Y ESTÁ EN EL DISEÑO: «Descargar factura de la
// visita». Es de la fase 4 y el prompt lo dice por su nombre («no va en
// esta fase»). No se dibuja un botón que no hace nada.
//
// AL PIE, QUIÉN LO REVISÓ. No es un detalle de cortesía: el borrador lo
// escribe un modelo, y lo que convierte eso en un informe de la clínica
// es que una persona lo leyó y lo publicó. Decir su nombre es decir la
// verdad de quién responde por el texto.
// ---------------------------------------------------------------------

function Bloque({
  titulo,
  texto,
  acento,
}: {
  titulo: string;
  texto: string;
  acento?: boolean;
}) {
  if (!texto.trim()) return null;
  // Las viñetas del diseño salen de las líneas del texto: el médico
  // escribe un renglón por señal y acá se dibuja la lista. Sin esto, el
  // bloque más importante sería un párrafo corrido.
  const lineas = texto
    .split("\n")
    .map((l) => l.replace(/^[-·•*]\s*/, "").trim())
    .filter((l) => l !== "");
  const esLista = lineas.length > 1;
  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
      <h2
        className="m-0 text-[11px] font-bold tracking-wide"
        style={{
          color: acento ? "rgb(var(--color-accent-oscuro))" : "rgb(var(--color-text-muted))",
        }}
      >
        {titulo}
      </h2>
      {esLista ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {lineas.map((l, i) => (
            <li key={i} className="flex gap-2.5 text-[15px] leading-relaxed">
              <span
                className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  background: acento
                    ? "rgb(var(--color-accent))"
                    : "rgb(var(--color-primary))",
                }}
              />
              {l}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[15px] leading-relaxed">{lineas[0]}</p>
      )}
    </div>
  );
}

export function Informe() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [informe, setInforme] = useState<InformeDeVisita | null>(null);
  const [recetas, setRecetas] = useState<RecetaDelCliente[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [bajandoFactura, setBajandoFactura] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .informe(marca.slug, id)
      .then((r) => {
        if (!vivo) return;
        setInforme(r.informe);
        setRecetas(r.recetas);
      })
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar el informe.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  if (error) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-4 px-5 pb-6">
          <AvisoDeError>{error}</AvisoDeError>
        </div>
      </Pantalla>
    );
  }
  if (!informe) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro px-5 pb-6 text-[14px] text-text-muted">Un momento…</div>
      </Pantalla>
    );
  }

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-6">
        <Link
          to={`/c/${marca.slug}/mascotas/${informe.pacienteId}`}
          aria-label="Volver"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text-primary no-underline"
        >
          <IconoFlecha className="rotate-180" />
        </Link>

        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[24px] font-bold">Visita de {informe.paciente}</h1>
          <span className="text-[14px] text-text-muted">
            {fechaCorta(informe.fecha)}
            {informe.revisadoPor ? ` · ${informe.revisadoPor}` : ""}
          </span>
        </div>

        <Bloque titulo="QUÉ ENCONTRAMOS" texto={informe.queEncontramos} />
        <Bloque titulo="QUÉ VAMOS A HACER" texto={informe.queHacemos} />

        {recetas.length > 0 && (
          <Link
            to={`/c/${marca.slug}/mascotas/${informe.pacienteId}/receta`}
            className="flex min-h-11 items-center justify-between rounded-[14px] bg-surface px-4 text-[15px] font-bold text-primary no-underline"
          >
            Ver la receta y sus horarios
            <IconoFlecha tamano={18} />
          </Link>
        )}

        <Bloque titulo="LLAME A LA CLÍNICA SI…" texto={informe.cuandoLlamar} acento />

        {(informe.proximoControl.trim() !== "" || informe.controlFecha) && (
          <div className="flex items-start gap-3.5 rounded-[18px] bg-surface p-4">
            <IconoCalendario className="mt-0.5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold">Próximo control</span>
              {informe.proximoControl.trim() !== "" && (
                <span className="text-[14px] leading-relaxed text-text-tenue-fuerte">
                  {informe.proximoControl}
                </span>
              )}
              {/* LA CITA, SOLO SI EXISTE. El diseño la muestra como «Ya
                  está agendado»; decir eso sin cita sería mentirle al
                  cliente sobre algo que después nadie va a atender. */}
              {informe.controlFecha && (
                <span className="text-[13px] font-semibold text-primary">
                  {fechaCorta(informe.controlFecha)} · ya está agendado
                </span>
              )}
            </div>
          </div>
        )}

        {/* LA FACTURA DE LA VISITA (fase 4, punto 1).

            SOLO SI HAY UNA. El backend devuelve `null` cuando la visita
            no se cobró, cuando la clínica no emite comprobantes o
            cuando se cobró en dos cuentas: ahí el cliente las ve todas
            en «Paquetes y pagos», con su fecha, y no se le entrega un
            documento que podría ser el equivocado. */}
        {informe.comprobanteId && (
          <button
            type="button"
            disabled={bajandoFactura}
            onClick={() => {
              setBajandoFactura(true);
              void apiCliente
                .comprobante(marca.slug, informe.comprobanteId!)
                .then((r) => {
                  if (r) window.open(r.url, "_blank", "noopener");
                })
                .catch(() => undefined)
                .finally(() => setBajandoFactura(false));
            }}
            className="min-h-[46px] w-full rounded-[14px] border-2 border-primary bg-transparent text-[15px] font-bold text-primary disabled:opacity-60"
          >
            {bajandoFactura ? "Abriendo…" : "Descargar la factura de la visita"}
          </button>
        )}

        <div className="flex items-center justify-center gap-2 pt-1 text-[12px] text-text-muted">
          <IconoInfo tamano={14} />
          {informe.revisadoPor
            ? `Resumen revisado y publicado por ${informe.revisadoPor}`
            : "Resumen revisado y publicado por la clínica"}
        </div>
      </div>
    </Pantalla>
  );
}
