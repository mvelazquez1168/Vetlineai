import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "../../components/ui";
import {
  TokenPublico,
  respuestaPublicaApi,
} from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// LAS PÁGINAS PÚBLICAS POR TOKEN — prompt 15a, §8, §8b y §8c.
//
// UN SOLO COMPONENTE PARA LAS CUATRO. La encuesta, el seguimiento del
// día 3, la calificación de la visita y la sugerencia comparten todo lo
// que importa: no hay sesión, se abre desde un enlace, lleva la marca
// de la clínica y tiene que funcionar en un celular con una mano.
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA TIENE QUE HACER BIEN
// ---------------------------------------------------------------------
//
//   1. SER CORTA. El cliente está en la fila del supermercado. Una
//      pregunta obligatoria, lo demás opcional, y un botón.
//   2. LLEVAR LA MARCA DE LA CLÍNICA, no la de Vetline. Quien recibe el
//      mensaje no sabe qué es Vetline: lo que conoce es su veterinaria.
//   3. DECIR QUÉ PASÓ CUANDO EL ENLACE NO SIRVE, sin culpar al cliente.
//      «Este enlace ya venció» y no «error 400».
//   4. NO MOSTRAR NADA DEL EXPEDIENTE. El nombre de la mascota y nada
//      más: el enlace puede estar reenviado en un grupo de WhatsApp.
//
// SIN SESIÓN Y SIN MENÚ: esta pantalla va fuera del AppShell, como la
// firma a distancia. Un menú de navegación en una página pública sería
// una invitación a tocar cosas que no existen.
// ---------------------------------------------------------------------

export function RespuestaPublica() {
  const { tipo = "encuesta", token = "" } = useParams();
  const [estado, setEstado] = useState<TokenPublico | null>(null);
  const [cargando, setCargando] = useState(true);
  const [gracias, setGracias] = useState<string | null>(null);
  const [enlaceResenas, setEnlaceResenas] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Las respuestas
  const [puntaje, setPuntaje] = useState<number | null>(null);
  const [estrellas, setEstrellas] = useState<number | null>(null);
  const [comentario, setComentario] = useState("");
  const [sugerencia, setSugerencia] = useState("");
  const [aspectos, setAspectos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    respuestaPublicaApi
      .abrir(tipo, token)
      .then(setEstado)
      .catch(() => setEstado({ valido: false, mensaje: "No se pudo abrir el enlace." }))
      .finally(() => setCargando(false));
  }, [tipo, token]);

  if (cargando) {
    return (
      <Marco>
        <p className="text-center text-sm text-text-muted">Un momento…</p>
      </Marco>
    );
  }

  if (!estado?.valido) {
    return (
      <Marco>
        <p className="text-center text-sm text-text-primary">
          {estado?.mensaje ?? "Este enlace no es válido."}
        </p>
      </Marco>
    );
  }

  const clinica = estado.clinica?.nombre ?? "su veterinaria";
  const mascota = estado.mascota ?? "su mascota";

  if (gracias) {
    return (
      <Marco clinica={estado.clinica}>
        <p className="text-center text-base font-semibold text-text-primary">{gracias}</p>
        {enlaceResenas ? (
          <div className="mt-5 text-center">
            <p className="text-sm text-text-muted">
              Si quiere, puede dejarnos una reseña. Nos ayuda mucho.
            </p>
            <a
              href={enlaceResenas}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"
            >
              Dejar una reseña
            </a>
          </div>
        ) : null}
      </Marco>
    );
  }

  if (estado.yaRespondido && tipo !== "sugerencia") {
    return (
      <Marco clinica={estado.clinica}>
        <p className="text-center text-sm text-text-primary">
          Esta respuesta ya se registró. Gracias de nuevo.
        </p>
      </Marco>
    );
  }

  // -------------------------------------------------------------------
  // EL SEGUIMIENTO DEL DÍA 3: tres botones y nada más.
  //
  // «Peor» abre el campo de comentario, porque es el caso en que lo que
  // el dueño escriba le sirve al médico. En los otros dos es opcional.
  // -------------------------------------------------------------------
  if (tipo === "seguimiento") {
    return (
      <Marco clinica={estado.clinica}>
        <h1 className="text-center text-lg font-semibold text-text-primary">
          ¿Cómo sigue {mascota}?
        </h1>
        <p className="mt-2 text-center text-sm text-text-muted">
          Un toque y listo. Es de {clinica}.
        </p>
        <div className="mt-6 grid gap-3">
          {(["bien", "igual", "peor"] as const).map((como) => (
            <Button
              key={como}
              variant={como === "peor" ? "secondary" : "primary"}
              disabled={enviando}
              onClick={async () => {
                setEnviando(true);
                setError(null);
                try {
                  const r = await respuestaPublicaApi.seguimiento(token, {
                    como,
                    comentario: comentario || undefined,
                  });
                  setGracias(r.gracias);
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setEnviando(false);
                }
              }}
            >
              {como === "bien" ? "Está bien" : como === "igual" ? "Igual que antes" : "Está peor"}
            </Button>
          ))}
        </div>
        <label className="mt-5 block text-sm">
          <span className="text-text-muted">Si quiere contarnos algo (opcional)</span>
          <textarea
            rows={3}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
        </label>
        {error ? <p className="mt-3 text-center text-sm text-error">{error}</p> : null}
      </Marco>
    );
  }

  // -------------------------------------------------------------------
  // LA SUGERENCIA ESPONTÁNEA
  // -------------------------------------------------------------------
  if (tipo === "sugerencia") {
    return (
      <Marco clinica={estado.clinica}>
        <h1 className="text-center text-lg font-semibold text-text-primary">
          ¿Algo que podamos mejorar?
        </h1>
        <p className="mt-2 text-center text-sm text-text-muted">
          Lo leemos todo. Si pide respuesta, alguien de {clinica} le contesta.
        </p>
        <textarea
          rows={5}
          autoFocus
          value={sugerencia}
          onChange={(e) => setSugerencia(e.target.value)}
          placeholder="Lo que quiera contarnos"
          className="mt-4 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
        />
        <label className="mt-3 flex items-center gap-2 text-sm text-text-muted">
          <input
            type="checkbox"
            checked={aspectos.__respuesta === true}
            onChange={(e) => setAspectos({ ...aspectos, __respuesta: e.target.checked })}
          />
          Quiero que me contesten
        </label>
        {error ? <p className="mt-3 text-sm text-error">{error}</p> : null}
        <div className="mt-5">
          <Button
            disabled={enviando || sugerencia.trim().length < 3}
            onClick={async () => {
              setEnviando(true);
              setError(null);
              try {
                const r = await respuestaPublicaApi.sugerencia(token, {
                  texto: sugerencia,
                  quiereRespuesta: aspectos.__respuesta === true,
                });
                setGracias(r.gracias);
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setEnviando(false);
              }
            }}
          >
            Enviar
          </Button>
        </div>
      </Marco>
    );
  }

  // -------------------------------------------------------------------
  // LA ENCUESTA Y/O LA CALIFICACIÓN, EN UNA SOLA PANTALLA
  //
  // `conNps` dice si además del «cómo le fue» corresponde el «nos
  // recomendaría». Cuando corresponden las dos, van juntas: dos
  // pantallas serían dos oportunidades de que el cliente abandone.
  // -------------------------------------------------------------------
  const conNps = estado.datos?.conNps === true || estado.tipo === "nps";
  const listaAspectos = estado.datos?.aspectos ?? [];
  const servicio = estado.datos?.servicio;
  const puedeEnviar = conNps ? puntaje !== null : estrellas !== null;

  return (
    <Marco clinica={estado.clinica}>
      <h1 className="text-center text-lg font-semibold text-text-primary">
        ¿Cómo le fue con {mascota}?
      </h1>
      <p className="mt-1 text-center text-sm text-text-muted">
        {servicio ? `${servicio} en ${clinica}.` : clinica}
      </p>

      {/* LAS ESTRELLAS: la calificación de la visita. */}
      <div className="mt-6">
        <p className="text-sm font-semibold text-text-primary">La visita, de 1 a 5</p>
        <div className="mt-2 flex justify-between gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} de 5`}
              onClick={() => setEstrellas(n)}
              className={[
                "h-12 flex-1 rounded-lg border text-lg font-semibold",
                estrellas !== null && n <= estrellas
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-black/10 bg-background text-text-muted",
              ].join(" ")}
            >
              ★
            </button>
          ))}
        </div>
      </div>

      {/* LOS ASPECTOS, DE UN TOQUE. Solo aparecen si la clínica los
          configuró, y son opcionales. */}
      {listaAspectos.length > 0 ? (
        <div className="mt-5">
          <p className="text-sm text-text-muted">¿Algo que destacar? (opcional)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {listaAspectos.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAspectos({ ...aspectos, [a]: !aspectos[a] })}
                className={[
                  "rounded-full border px-3 py-1.5 text-sm",
                  aspectos[a]
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-black/10 bg-background text-text-muted",
                ].join(" ")}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* EL NPS: la única pregunta obligatoria cuando corresponde. */}
      {conNps ? (
        <div className="mt-6">
          <p className="text-sm font-semibold text-text-primary">
            Del 0 al 10, ¿qué tan probable es que recomiende {clinica} a un amigo o familiar?
          </p>
          <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-11">
            {Array.from({ length: 11 }, (_, i) => i).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPuntaje(n)}
                className={[
                  "h-11 rounded-lg border text-sm font-semibold",
                  puntaje === n
                    ? "border-primary bg-primary text-white"
                    : "border-black/10 bg-background text-text-primary",
                ].join(" ")}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <label className="mt-5 block text-sm">
        <span className="text-text-muted">¿Algo que podamos mejorar? (opcional)</span>
        <textarea
          rows={3}
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
        />
      </label>

      {error ? <p className="mt-3 text-center text-sm text-error">{error}</p> : null}

      <div className="mt-5">
        <Button
          disabled={enviando || !puedeEnviar}
          onClick={async () => {
            setEnviando(true);
            setError(null);
            try {
              const r = await respuestaPublicaApi.encuesta(token, {
                puntaje: puntaje ?? undefined,
                estrellas: estrellas ?? undefined,
                comentario: comentario || undefined,
                aspectos: Object.keys(aspectos).length > 0 ? aspectos : undefined,
              });
              setGracias(r.gracias);
              setEnlaceResenas(r.enlaceResenas);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setEnviando(false);
            }
          }}
        >
          {enviando ? "Enviando…" : "Enviar"}
        </Button>
        {!puedeEnviar ? (
          <p className="mt-2 text-center text-xs text-text-muted">
            {conNps ? "Falta el número del 0 al 10." : "Falta la cantidad de estrellas."}
          </p>
        ) : null}
      </div>
    </Marco>
  );
}

/**
 * El marco con la marca de la clínica.
 *
 * SIN AppShell y sin menú: es una página pública. El logo y el nombre
 * son de la CLÍNICA, no de Vetline — quien abre el enlace conoce a su
 * veterinaria y no sabe qué es Vetline.
 */
function Marco({
  clinica,
  children,
}: {
  clinica?: { nombre: string; logoUrl: string | null };
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border border-black/5 bg-surface p-6 shadow-sm">
        {clinica ? (
          <div className="mb-5 flex flex-col items-center gap-2">
            {clinica.logoUrl ? (
              <img
                src={clinica.logoUrl}
                alt={clinica.nombre}
                className="max-h-14 max-w-[70%] object-contain"
              />
            ) : null}
            <p className="text-sm font-semibold text-text-primary">{clinica.nombre}</p>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
