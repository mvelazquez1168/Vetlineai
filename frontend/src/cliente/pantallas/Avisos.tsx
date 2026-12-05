import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AvisoDelCliente, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonVolver,
  Pantalla,
  fechaYHoraCorta,
} from "../componentes";
import { useMarca } from "../marca";
import { estadoDelPush, pedirPush } from "../push";

// ---------------------------------------------------------------------
// PANTALLA 16 · AVISOS — fase 4, punto 2.
//
// ---------------------------------------------------------------------
// LA LISTA ES `notificaciones`, NO UNA TABLA PROPIA
// ---------------------------------------------------------------------
//
// Ver el encabezado de `appCliente/avisos.ts`. Acá solo importa una
// consecuencia: lo que el cliente marca como leído es lo mismo que la
// clínica ve como leído, porque es la misma fila.
//
// ---------------------------------------------------------------------
// EL PUSH SE PIDE ACÁ Y EN NINGÚN OTRO LADO
// ---------------------------------------------------------------------
//
// No se pide al entrar a la app. Un permiso de notificaciones que salta
// en la primera pantalla se rechaza casi siempre, y el navegador no
// vuelve a preguntar nunca: un «no» de reflejo deja al cliente sin
// avisos para siempre. Acá el cliente ya está mirando sus avisos, que
// es cuando la pregunta tiene sentido.
// ---------------------------------------------------------------------

const TITULO_DEL_GRUPO: Record<AvisoDelCliente["grupo"], string> = {
  hoy: "Hoy",
  semana: "Esta semana",
  antes: "Antes",
};

function Fila({
  a,
  slug,
  alTocar,
}: {
  a: AvisoDelCliente;
  slug: string;
  alTocar: (a: AvisoDelCliente) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => alTocar(a)}
      className="flex w-full items-start gap-3 border-b border-black/5 bg-transparent px-4 py-3 text-left last:border-b-0"
    >
      {/* EL PUNTO ES LO ÚNICO QUE DISTINGUE UN NO LEÍDO. Nada de fondo
          de color: con diez avisos sin leer la pantalla entera quedaría
          teñida y el punto dejaría de significar algo. */}
      <span
        aria-hidden="true"
        className={`mt-[7px] h-[8px] w-[8px] shrink-0 rounded-full ${
          a.leida ? "bg-transparent" : "bg-primary"
        }`}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`text-[15px] leading-snug ${a.leida ? "font-semibold" : "font-bold"}`}>
          {a.titulo}
        </span>
        {a.detalle && (
          <span className="line-clamp-2 text-[13px] leading-snug text-text-tenue-fuerte">
            {a.detalle}
          </span>
        )}
        <span className="text-[12px] text-text-tenue-fuerte">
          {fechaYHoraCorta(a.fecha)}
          {a.paciente ? ` · ${a.paciente}` : ""}
        </span>
      </div>
    </button>
  );
}

function PedirPermiso({ slug }: { slug: string }) {
  const [estado, setEstado] = useState(estadoDelPush());
  const [error, setError] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState(false);

  if (estado === "activo" || estado === "no_soportado") {
    return estado === "no_soportado" ? (
      <AvisoInformativo>
        Para recibir avisos en este teléfono, instale la app desde el menú del navegador
        («Agregar a la pantalla de inicio»). En iPhone las notificaciones solo funcionan con la
        app instalada.
      </AvisoInformativo>
    ) : null;
  }

  if (estado === "rechazado") {
    return (
      <AvisoInformativo>
        Este teléfono tiene las notificaciones bloqueadas para la app. Se activan desde los
        ajustes del navegador.
      </AvisoInformativo>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
      <span className="text-[15px] font-bold">Reciba los avisos en este teléfono</span>
      <span className="text-[13px] leading-snug text-text-tenue-fuerte">
        Los seguirá recibiendo por correo igual. Esto solo agrega el aviso en la pantalla.
      </span>
      {error && <AvisoDeError>{error}</AvisoDeError>}
      <button
        type="button"
        disabled={pidiendo}
        onClick={() => {
          setPidiendo(true);
          setError(null);
          void pedirPush(slug)
            .then((r) => {
              setEstado(r.estado);
              if (r.error) setError(r.error);
            })
            .finally(() => setPidiendo(false));
        }}
        className="min-h-[46px] w-full rounded-[14px] bg-primary text-[15px] font-bold text-sobre-primary disabled:opacity-60"
      >
        {pidiendo ? "Un momento…" : "Activar los avisos"}
      </button>
    </div>
  );
}

export function Avisos() {
  const marca = useMarca();
  const navegar = useNavigate();
  const [avisos, setAvisos] = useState<AvisoDelCliente[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .avisos(marca.slug)
      .then((r) => vivo && setAvisos(r.avisos))
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudieron cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  const tocar = (a: AvisoDelCliente) => {
    // SE MARCA LEÍDO SIN ESPERAR LA RESPUESTA y se navega. Si la llamada
    // falla, lo peor que pasa es que el punto vuelva a aparecer la
    // próxima vez: bloquear la navegación por eso sería peor.
    if (!a.leida) {
      setAvisos((previos) =>
        (previos ?? []).map((x) => (x.id === a.id ? { ...x, leida: true } : x))
      );
      void apiCliente.marcarAvisoLeido(marca.slug, a.id).catch(() => undefined);
    }
    if (a.destino) navegar(`/c/${marca.slug}${a.destino}`);
  };

  const marcarTodos = () => {
    setAvisos((previos) => (previos ?? []).map((x) => ({ ...x, leida: true })));
    void apiCliente.marcarAvisoLeido(marca.slug, null).catch(() => undefined);
  };

  const sinLeer = (avisos ?? []).filter((a) => !a.leida).length;
  const grupos: Array<AvisoDelCliente["grupo"]> = ["hoy", "semana", "antes"];

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/inicio`} />
          <h1 className="m-0 flex-1 text-[20px] font-bold leading-tight">Avisos</h1>
          {sinLeer > 0 && (
            <button
              type="button"
              onClick={marcarTodos}
              className="bg-transparent text-[13px] font-bold text-primary"
            >
              Marcar todo
            </button>
          )}
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        <PedirPermiso slug={marca.slug} />

        {avisos?.length === 0 && (
          <AvisoInformativo>
            No tiene avisos todavía. Acá van a aparecer los recordatorios de la clínica.
          </AvisoInformativo>
        )}

        {grupos.map((g) => {
          const delGrupo = (avisos ?? []).filter((a) => a.grupo === g);
          if (delGrupo.length === 0) return null;
          return (
            <div key={g} className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
                {TITULO_DEL_GRUPO[g]}
              </h2>
              <div className="flex flex-col overflow-hidden rounded-[18px] bg-surface">
                {delGrupo.map((a) => (
                  <Fila key={a.id} a={a} slug={marca.slug} alTocar={tocar} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Pantalla>
  );
}
