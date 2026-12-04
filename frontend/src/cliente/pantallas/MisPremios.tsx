import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PremioDelCliente, apiCliente } from "../apiCliente";
import { AvisoDeError, AvisoInformativo, BotonVolver, Pantalla } from "../componentes";
import { fotoLocal } from "../fotoAutenticada";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 20 · MIS PREMIOS — prompt 17b.
//
// ---------------------------------------------------------------------
// EL QR LO DIBUJA EL SERVIDOR
// ---------------------------------------------------------------------
//
// Como el del carné, y por lo mismo: el frontend no tiene biblioteca de
// QR y agregarle una dejaría dos generadores en el proyecto. Se pide
// con la sesión —por eso pasa por `fotoAutenticada`, igual que las
// fotos— y lleva exactamente el código que se ve debajo, para que
// escanearlo y dictarlo por teléfono sean el mismo camino.
//
// ---------------------------------------------------------------------
// UN PREMIO VENCIDO NO DESAPARECE
// ---------------------------------------------------------------------
//
// Queda en «Anteriores» con su estado. Esconderlo haría que el cliente
// crea que nunca lo ganó, y lo que pasó es que se le pasó la fecha:
// son cosas distintas y la segunda se puede conversar en el mostrador.
// ---------------------------------------------------------------------

function fechaLarga(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const MESES = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
  ];
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function Qr({ slug, premioId, codigo }: { slug: string; premioId: string; codigo: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void fotoLocal(slug, `/api/app-cliente/mi/premios/${premioId}/qr.png`).then((u) => {
      if (vivo) setSrc(u);
    });
    return () => {
      vivo = false;
    };
  }, [slug, premioId]);

  if (!src) {
    return (
      <div className="flex h-[168px] w-[168px] items-center justify-center rounded-[14px] border-2 border-dashed border-black/20 text-[13px] font-semibold text-text-tenue-fuerte">
        Código QR
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`Código QR del premio ${codigo}`}
      className="h-[168px] w-[168px] rounded-[14px]"
    />
  );
}

function PremioGrande({ p, slug }: { p: PremioDelCliente; slug: string }) {
  const navegar = useNavigate();
  return (
    <div className="flex flex-col overflow-hidden rounded-[20px] bg-surface">
      <div className="flex flex-col gap-1 bg-primary p-4 text-sobre-primary">
        <span className="text-[11px] font-bold uppercase tracking-wide opacity-85">
          Ganado en {p.retoNombre}
        </span>
        <span className="text-[20px] font-extrabold leading-tight">{p.premioEtiqueta}</span>
        <span className="text-[13px] font-semibold opacity-90">
          Vence el {fechaLarga(p.venceEn)}
        </span>
      </div>
      <div className="flex flex-col items-center gap-3 p-[18px]">
        <Qr slug={slug} premioId={p.id} codigo={p.codigo} />
        <span className="text-[18px] font-extrabold tracking-[2px]">{p.codigo}</span>
        <span className="text-center text-[13px] leading-relaxed text-text-tenue-fuerte">
          Muéstrelo en la recepción al pagar, o úselo al pedir la cita.
        </span>
        {/* SOLO SI EL PREMIO ES UN SERVICIO. Un crédito o un producto no
            se piden por agenda, y un botón «Pedir cita» en un premio de
            cuatro latas manda al cliente a una pantalla donde no tiene
            nada que hacer. */}
        {p.tipo === "servicio" && (
          <button
            type="button"
            onClick={() =>
              navegar(
                `/c/${slug}/pedir-cita${p.servicioId ? `?servicio=${p.servicioId}` : ""}`
              )
            }
            className="min-h-[50px] w-full rounded-[14px] bg-primary text-[15px] font-bold text-sobre-primary"
          >
            Pedir la cita
          </button>
        )}
      </div>
    </div>
  );
}

const ETIQUETA: Record<string, string> = {
  emitido: "Disponible",
  canjeado: "Canjeado",
  vencido: "Vencido",
};

export function MisPremios() {
  const marca = useMarca();
  const [premios, setPremios] = useState<PremioDelCliente[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .premios(marca.slug)
      .then((r) => vivo && setPremios(r.premios))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudieron cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  const disponibles = (premios ?? []).filter((p) => p.estado === "emitido");
  const anteriores = (premios ?? []).filter((p) => p.estado !== "emitido");
  const [elGrande, ...otrosDisponibles] = disponibles;

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/comparte-y-gana`} />
          <h1 className="m-0 text-[20px] font-bold leading-tight">Mis premios</h1>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {premios?.length === 0 && (
          <AvisoInformativo>
            Todavía no ganó ningún premio. En «Comparte y gana» puede ver cuánto le falta.
          </AvisoInformativo>
        )}

        {elGrande && <PremioGrande p={elGrande} slug={marca.slug} />}

        {(otrosDisponibles.length > 0 || anteriores.length > 0) && (
          <div className="flex flex-col rounded-[18px] bg-surface px-4">
            <span className="pb-0.5 pt-3 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              {otrosDisponibles.length > 0 ? "Otros premios" : "Anteriores"}
            </span>
            {[...otrosDisponibles, ...anteriores].map((p, i, todos) => (
              <div
                key={p.id}
                className={`flex min-h-[54px] items-center justify-between gap-2 py-2 ${
                  i < todos.length - 1 ? "border-b border-black/5" : ""
                }`}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[15px] font-semibold">{p.premioEtiqueta}</span>
                  <span className="text-[13px] text-text-tenue-fuerte">
                    {p.estado === "canjeado" && p.canjeadoEn
                      ? `Canjeado el ${fechaLarga(p.canjeadoEn.slice(0, 10))}`
                      : p.estado === "vencido"
                        ? `Venció el ${fechaLarga(p.venceEn)}`
                        : `Vence el ${fechaLarga(p.venceEn)} · ${p.codigo}`}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${
                    p.estado === "vencido"
                      ? "bg-black/5 text-text-tenue-fuerte"
                      : "bg-exito-suave text-exito-fuerte"
                  }`}
                >
                  {ETIQUETA[p.estado] ?? p.estado}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Pantalla>
  );
}
