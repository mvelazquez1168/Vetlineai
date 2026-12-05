import { useEffect, useState } from "react";
import {
  CompraDelCliente,
  PaqueteDelCliente,
  PaquetesYPagos as Datos,
  apiCliente,
} from "../apiCliente";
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
// PANTALLA 15 · PAQUETES Y PAGOS — fase 4, punto 1.
//
// ---------------------------------------------------------------------
// «CUBIERTO POR PAQUETE» SE DICE, NO SE ESCONDE
// ---------------------------------------------------------------------
//
// Una línea que salió en cero porque el paquete la cubrió aparece igual,
// con su etiqueta. Esconderla haría que la compra no cuadre con el
// tiquete que el cliente tiene en la mano, y la primera reacción de
// alguien que no ve lo que recibió es pensar que no se lo dieron.
// ---------------------------------------------------------------------

const TONO_DEL_PAQUETE: Record<PaqueteDelCliente["estado"], "ok" | "aviso" | "alerta" | "neutro"> =
  {
    vigente: "ok",
    agotado: "neutro",
    vencido: "alerta",
    congelado: "aviso",
    cancelado: "neutro",
  };

const ETIQUETA_DEL_PAQUETE: Record<PaqueteDelCliente["estado"], string> = {
  vigente: "Vigente",
  agotado: "Agotado",
  vencido: "Vencido",
  congelado: "En pausa",
  cancelado: "Cancelado",
};

function colones(monto: number): string {
  return `₡${Math.round(monto).toLocaleString("es-CR")}`;
}

function Paquete({ p }: { p: PaqueteDelCliente }) {
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[16px] font-bold leading-tight">{p.nombre}</span>
          {p.paciente && (
            <span className="text-[13px] text-text-tenue-fuerte">Para {p.paciente}</span>
          )}
        </div>
        <ChipEstado tono={TONO_DEL_PAQUETE[p.estado]}>
          {ETIQUETA_DEL_PAQUETE[p.estado]}
        </ChipEstado>
      </div>

      <div className="flex flex-col gap-2">
        {p.componentes.map((c) => {
          const porcentaje = c.total > 0 ? Math.round((c.usado / c.total) * 100) : 0;
          return (
            <div key={c.nombre} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[14px] font-semibold">{c.nombre}</span>
                <span className="shrink-0 text-[13px] font-semibold text-text-tenue-fuerte">
                  {c.lectura}
                </span>
              </div>
              {/* LA BARRA MUESTRA LO USADO, no lo que queda: es la
                  lectura que coincide con el número de al lado. */}
              <div
                className="h-[6px] w-full overflow-hidden rounded-full"
                style={{ background: "rgb(var(--color-borde))" }}
                role="presentation"
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${porcentaje}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <span className="text-[13px] text-text-tenue-fuerte">
        {p.estado === "vigente" ? "Vence el" : "Venció el"} {fechaCorta(p.venceEn)}
      </span>
    </div>
  );
}

function Compra({ c, slug }: { c: CompraDelCliente; slug: string }) {
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bajar = async () => {
    if (!c.comprobanteId) return;
    setBajando(true);
    setError(null);
    try {
      const r = await apiCliente.comprobante(slug, c.comprobanteId);
      if (!r) {
        setError("No se pudo abrir el comprobante.");
        return;
      }
      window.open(r.url, "_blank", "noopener");
    } catch {
      setError("No se pudo abrir el comprobante.");
    } finally {
      setBajando(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[15px] font-bold">{fechaCorta(c.fecha)}</span>
        <span className="text-[16px] font-bold">{colones(c.total)}</span>
      </div>

      <div className="flex flex-col gap-1">
        {c.lineas.map((l, i) => (
          <div key={i} className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 flex-1 truncate text-[14px]">
              {l.descripcion}
              {l.paciente && (
                <span className="text-text-tenue-fuerte"> · {l.paciente}</span>
              )}
            </span>
            <span className="shrink-0 text-[13px] font-semibold text-text-tenue-fuerte">
              {l.cubiertoPorPaquete ? "Cubierto por paquete" : colones(l.monto)}
            </span>
          </div>
        ))}
      </div>

      {error && <AvisoDeError>{error}</AvisoDeError>}

      {c.comprobanteId && (
        <button
          type="button"
          onClick={() => void bajar()}
          disabled={bajando}
          className="min-h-[44px] w-full rounded-[14px] border-2 border-primary bg-transparent text-[14px] font-bold text-primary disabled:opacity-60"
        >
          {bajando ? "Abriendo…" : "Ver el comprobante"}
        </button>
      )}
    </div>
  );
}

export function PaquetesYPagos() {
  const marca = useMarca();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .paquetesYPagos(marca.slug)
      .then((r) => vivo && setDatos(r))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  const vacio =
    datos !== null &&
    datos.vigentes.length === 0 &&
    datos.anteriores.length === 0 &&
    datos.compras.length === 0;

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/cuenta`} />
          <h1 className="m-0 text-[20px] font-bold leading-tight">Paquetes y pagos</h1>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {vacio && (
          <AvisoInformativo>
            Todavía no tiene paquetes ni compras registradas en la clínica.
          </AvisoInformativo>
        )}

        {datos && datos.vigentes.length > 0 && (
          <>
            <h2 className="m-0 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              Sus paquetes
            </h2>
            {datos.vigentes.map((p) => (
              <Paquete key={p.id} p={p} />
            ))}
          </>
        )}

        {datos && datos.compras.length > 0 && (
          <>
            <h2 className="m-0 mt-1 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              Sus compras
            </h2>
            {datos.compras.map((c) => (
              <Compra key={c.id} c={c} slug={marca.slug} />
            ))}
          </>
        )}

        {datos && datos.anteriores.length > 0 && (
          <>
            <h2 className="m-0 mt-1 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              Paquetes anteriores
            </h2>
            {datos.anteriores.map((p) => (
              <Paquete key={p.id} p={p} />
            ))}
          </>
        )}
      </div>
    </Pantalla>
  );
}
