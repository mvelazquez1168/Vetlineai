import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  EvolucionDeAnalito,
  ResultadoDelCliente,
  ValorDeResultado,
  apiCliente,
  descargarAutenticado,
} from "../apiCliente";
import {
  AvisoDeError,
  IconoFlecha,
  IconoInfo,
  Pantalla,
  fechaCorta,
  numeroCorto,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLAS 10 Y 11 · RESULTADOS Y EVOLUCIÓN
//
// ---------------------------------------------------------------------
// EL COMENTARIO DE LA DOCTORA VA PRIMERO, Y NO ES UN ADORNO
// ---------------------------------------------------------------------
//
// El diseño lo pone arriba de la tabla, y el backend se niega a
// publicar un resultado sin él. El motivo es el mismo: catorce valores
// con flechas rojas y ninguna frase que los explique no es información
// para un dueño, es una fuente de miedo. La tabla tiene sentido DESPUÉS
// de que alguien dijo «está todo bien para su edad».
//
// ---------------------------------------------------------------------
// EL GRÁFICO ES UN SVG DE VEINTE LÍNEAS, NO UNA BIBLIOTECA
// ---------------------------------------------------------------------
//
// `recharts` está en el frontend de la clínica y pesa 180 KB. Meterlo en
// el bundle de la app del cliente —que hoy entero pesa 47 KB— para
// dibujar cuatro puntos contra una banda sería multiplicar por cuatro lo
// que el cliente descarga. El gráfico del diseño es una línea, unos
// puntos y un rectángulo: eso es SVG a mano.
// ---------------------------------------------------------------------

const ETIQUETA_ESTADO: Record<ValorDeResultado["estado"], string> = {
  normal: "Normal",
  algo_alto: "Algo alto",
  algo_bajo: "Algo bajo",
  fuera_de_rango: "Fuera de rango",
  sin_rango: "—",
};

const TONO_ESTADO: Record<ValorDeResultado["estado"], string> = {
  normal: "ok",
  algo_alto: "aviso",
  algo_bajo: "aviso",
  fuera_de_rango: "alerta",
  sin_rango: "neutro",
};

function FlechaTendencia({ t }: { t: ValorDeResultado["tendencia"] }) {
  if (!t || t === "igual") return null;
  return (
    <span className="text-[12px] font-semibold text-text-muted">
      {t === "sube" ? "↑ subiendo" : "↓ bajando"}
    </span>
  );
}

function Fila({
  v,
  alVerEvolucion,
}: {
  v: ValorDeResultado;
  alVerEvolucion: (analito: string) => void;
}) {
  const tono = TONO_ESTADO[v.estado];
  return (
    <button
      type="button"
      onClick={() => alVerEvolucion(v.analito)}
      className="flex min-h-11 items-center justify-between gap-3 py-2 text-left"
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{v.analito}</span>
        <span className="flex items-center gap-2 text-[12px] text-text-muted">
          {v.refMin !== null && v.refMax !== null
            ? `Normal: ${numeroCorto(v.refMin)} – ${numeroCorto(v.refMax)}`
            : "Sin rango de referencia"}
          <FlechaTendencia t={v.tendencia} />
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-[16px] font-bold">
          {numeroCorto(v.valor)}
          {v.unidad ? <span className="text-[12px] font-normal"> {v.unidad}</span> : null}
        </span>
        <span
          className="whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={{
            background: `rgb(var(--estado-${tono}-fondo))`,
            color: `rgb(var(--estado-${tono}-texto))`,
          }}
        >
          {ETIQUETA_ESTADO[v.estado]}
        </span>
      </div>
    </button>
  );
}

/** El gráfico de la pantalla 11: la banda normal y la línea de valores. */
function Grafico({ e }: { e: EvolucionDeAnalito }) {
  const ancho = 320;
  const alto = 140;
  const margen = { arriba: 10, abajo: 24, izq: 8, der: 8 };
  const valores = e.puntos.map((p) => p.valor);
  const candidatos = [...valores, e.refMin, e.refMax].filter(
    (v): v is number => v !== null && Number.isFinite(v)
  );
  const min = Math.min(...candidatos);
  const max = Math.max(...candidatos);
  // Un 10 % de aire arriba y abajo: sin eso, el punto más alto queda
  // pegado al borde y no se ve que está por encima del rango.
  const aire = (max - min || 1) * 0.1;
  const y0 = min - aire;
  const y1 = max + aire;
  const aY = (v: number) =>
    margen.arriba + (alto - margen.arriba - margen.abajo) * (1 - (v - y0) / (y1 - y0));
  const aX = (i: number) =>
    margen.izq +
    ((ancho - margen.izq - margen.der) * i) / Math.max(1, e.puntos.length - 1);

  return (
    <svg
      viewBox={`0 0 ${ancho} ${alto}`}
      className="w-full"
      role="img"
      aria-label={`Evolución de ${e.analito}`}
    >
      {e.refMin !== null && e.refMax !== null && (
        <rect
          x={0}
          y={aY(e.refMax)}
          width={ancho}
          height={Math.max(1, aY(e.refMin) - aY(e.refMax))}
          fill="rgb(var(--estado-ok-fondo))"
        />
      )}
      <polyline
        points={e.puntos.map((p, i) => `${aX(i)},${aY(p.valor)}`).join(" ")}
        fill="none"
        stroke="rgb(var(--color-primary))"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {e.puntos.map((p, i) => {
        const ultimo = i === e.puntos.length - 1;
        return (
          <circle
            key={p.fecha}
            cx={aX(i)}
            cy={aY(p.valor)}
            r={ultimo ? 6 : 4}
            fill={ultimo ? "rgb(var(--color-accent))" : "rgb(var(--color-primary))"}
            stroke="#FFFFFF"
            strokeWidth={2}
          />
        );
      })}
    </svg>
  );
}

export function Resultados() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [resultados, setResultados] = useState<ResultadoDelCliente[] | null>(null);
  const [evolucion, setEvolucion] = useState<EvolucionDeAnalito | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .resultados(marca.slug, id)
      .then((r) => {
        if (!vivo) return;
        setResultados(r.resultados);
        // SE MARCAN VISTOS AL ABRIR LA LISTA, y no al tocar cada uno: a
        // diferencia de un informe, el resultado se lee de un vistazo
        // en esta misma pantalla. No hay un «adentro» al que entrar.
        for (const x of r.resultados.filter((y) => y.vistoEn === null)) {
          void apiCliente.marcarResultadoVisto(marca.slug, x.interpretacionId).catch(() => {});
        }
      })
      .catch((err) => {
        if (vivo) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los resultados.");
        }
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  async function verEvolucion(analito: string) {
    setAviso(null);
    try {
      const r = await apiCliente.evolucion(marca.slug, id, analito);
      setEvolucion(r.evolucion);
    } catch (err) {
      // 404 acá no es un error: es que todavía no hay dos análisis. Se
      // dice con el texto del servidor y no se pinta en rojo.
      setAviso(err instanceof Error ? err.message : "No se pudo cargar la evolución.");
    }
  }

  async function verPdf(archivoId: string) {
    const r = await descargarAutenticado(
      marca.slug,
      `/api/app-cliente/mi/documentos/${archivoId}/archivo`
    );
    if (!r) {
      setError("El informe completo no está disponible.");
      return;
    }
    window.open(r.url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(r.url), 60_000);
  }

  // PANTALLA 11 · EVOLUCIÓN
  if (evolucion) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-6">
          <button
            type="button"
            aria-label="Volver"
            onClick={() => setEvolucion(null)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text-primary"
          >
            <IconoFlecha className="rotate-180" />
          </button>
          <div className="flex flex-col gap-1">
            <h1 className="m-0 text-[24px] font-bold">{evolucion.analito}</h1>
            <span className="text-[14px] text-text-muted">
              {evolucion.puntos.length} análisis
              {evolucion.unidad ? ` · ${evolucion.unidad}` : ""}
              {evolucion.refMin !== null && evolucion.refMax !== null
                ? ` · rango normal ${numeroCorto(evolucion.refMin)} – ${numeroCorto(evolucion.refMax)}`
                : ""}
            </span>
          </div>

          <div className="rounded-[18px] bg-surface p-4">
            <Grafico e={evolucion} />
          </div>

          {evolucion.queSignifica && (
            <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
              <h2 className="m-0 text-[11px] font-bold tracking-wide text-text-muted">
                QUÉ SIGNIFICA
              </h2>
              <p className="m-0 whitespace-pre-wrap text-[15px] leading-relaxed">
                {evolucion.queSignifica}
              </p>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
            {[...evolucion.puntos].reverse().map((p) => (
              <div key={p.fecha} className="flex items-center justify-between text-[14px]">
                <span className="text-text-muted">{fechaCorta(p.fecha)}</span>
                <span className="font-bold">{numeroCorto(p.valor)}</span>
              </div>
            ))}
          </div>
        </div>
      </Pantalla>
    );
  }

  // PANTALLA 10 · RESULTADOS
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
        <h1 className="m-0 text-[24px] font-bold">Resultados</h1>

        {error && <AvisoDeError>{error}</AvisoDeError>}
        {aviso && (
          <div
            className="rounded-[14px] px-4 py-3 text-[14px]"
            style={{
              background: "rgb(var(--estado-neutro-fondo))",
              color: "rgb(var(--estado-neutro-texto))",
            }}
          >
            {aviso}
          </div>
        )}

        {resultados && resultados.length === 0 && (
          <div className="rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed text-text-tenue-fuerte">
            Todavía no hay resultados publicados para esta mascota.
          </div>
        )}

        {(resultados ?? []).map((r) => (
          <div key={r.interpretacionId} className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-[17px] font-bold">{r.tipoEstudio}</span>
              <span className="text-[13px] text-text-muted">
                {[fechaCorta(r.fecha), r.laboratorio].filter(Boolean).join(" · ")}
              </span>
            </div>

            <div
              className="flex flex-col gap-1.5 rounded-[14px] p-3"
              style={{ background: "rgb(var(--color-primary-suave))" }}
            >
              <span className="text-[11px] font-bold tracking-wide text-primary">
                COMENTARIO DE LA CLÍNICA
              </span>
              <p className="m-0 whitespace-pre-wrap text-[14px] leading-relaxed">{r.comentario}</p>
            </div>

            <div className="flex flex-col">
              {r.valores.map((v, i) => (
                <div key={`${v.analito}-${i}`}>
                  {i > 0 && (
                    <div className="h-px" style={{ background: "rgb(var(--color-separador))" }} />
                  )}
                  <Fila v={v} alVerEvolucion={verEvolucion} />
                </div>
              ))}
            </div>

            {r.archivoId && (
              <button
                type="button"
                onClick={() => void verPdf(r.archivoId!)}
                className="flex min-h-11 items-center justify-between text-[14px] font-bold text-primary"
              >
                Ver informe completo (PDF)
                <IconoFlecha tamano={18} />
              </button>
            )}
          </div>
        ))}

        <div className="flex items-start gap-2.5 pt-1 text-[12px] leading-relaxed text-text-muted">
          <IconoInfo tamano={14} className="mt-0.5 shrink-0" />
          Un resultado se publica cuando la clínica lo revisa y le agrega su comentario. Toque un
          valor para ver cómo cambió.
        </div>
      </div>
    </Pantalla>
  );
}
