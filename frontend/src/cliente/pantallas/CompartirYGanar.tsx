import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DatosDeRetos, PublicacionDelReto, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonVolver,
  ChipEstado,
  IconoCheck,
  IconoCompartir,
  IconoReloj,
  Pantalla,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 19 · COMPARTE Y GANA — prompt 17b.
//
// ---------------------------------------------------------------------
// LA BARRA NO SE CALCULA ACÁ
// ---------------------------------------------------------------------
//
// «Le faltan 3», «quedan 12 de 20», «ya compartido»: todo eso lo
// resuelve el servidor y la app lo dibuja. No es pereza: el progreso
// depende de cupos, topes, períodos y de lo que otros clientes hicieron
// hace un minuto, y una app que lo calculara con lo que tiene a mano
// mostraría un número distinto del que la clínica ve en su pantalla.
//
// ---------------------------------------------------------------------
// LO QUE NO CUENTA SE DICE ANTES, NO DESPUÉS
// ---------------------------------------------------------------------
//
// Facebook no suma —Meta prohíbe premiar el compartido en el perfil
// personal— y cada promoción suma una sola vez. Las dos cosas están
// escritas en la pantalla, arriba y abajo, porque enterarse después de
// compartir diez veces es la peor forma de enterarse.
// ---------------------------------------------------------------------

/**
 * Una publicación de la lista, con su botón de compartir.
 *
 * ---------------------------------------------------------------
 * COMPARTE ACÁ MISMO, Y POR EL CAMINO DE SIEMPRE
 * ---------------------------------------------------------------
 *
 * Antes la fila era un enlace a `/promociones` con un botón verde
 * «+1». Dos problemas, y el segundo es el grave: «+1» no dice qué
 * hace el botón —es el premio, no la acción—, y tocarlo llevaba a
 * OTRA pantalla a buscar la misma promoción para compartirla desde
 * ahí. El cliente venía del reto, con ganas de compartir, y se iba
 * con una lista.
 *
 * El camino es el mismo de `Promociones.tsx`: se pide el enlace
 * personal al servidor, se abre el menú del teléfono con
 * `navigator.share` y, donde no hay menú, se copia. El evento
 * `compartido` se registra DESPUÉS de compartir, no antes: abrir el
 * menú y cerrarlo no es compartir, y el reto premia por compartir.
 *
 * ---------------------------------------------------------------
 * SIN UBICACIÓN
 * ---------------------------------------------------------------
 *
 * `eventoDeBanner` se llama sin `ubicacion`. Esto no es el carrusel
 * de Inicio ni la lista de Promociones, y decir que sí ensuciaría
 * la métrica de esas dos pantallas con algo que pasó en una
 * tercera.
 */
function FilaParaCompartir({
  p,
  slug,
  conBorde,
  alCompartir,
  alFallar,
}: {
  p: PublicacionDelReto;
  slug: string;
  conBorde: boolean;
  alCompartir: () => void;
  alFallar: (mensaje: string) => void;
}) {
  const [compartiendo, setCompartiendo] = useState(false);

  async function compartir() {
    setCompartiendo(true);
    try {
      const d = await apiCliente.enlaceParaCompartir(slug, p.id);
      const texto = `${d.titulo}${d.texto ? ` — ${d.texto}` : ""}`;
      if (navigator.share) {
        await navigator.share({ title: d.titulo, text: texto, url: d.enlace });
      } else {
        await navigator.clipboard.writeText(`${texto}${String.fromCharCode(10)}${d.enlace}`);
        alFallar("Enlace copiado. Péguelo en WhatsApp o en Instagram.");
      }
      await apiCliente.eventoDeBanner(slug, p.id, "compartido").catch(() => undefined);
      // Y SE RECARGA: el estado de la fila lo decide el servidor
      // —«esperando la primera visita» recién ahora—, y adivinarlo
      // acá sería el primer lugar donde el progreso se calcula dos
      // veces.
      alCompartir();
    } catch (err) {
      // Cancelar el menú del teléfono tira `AbortError`, y cancelar
      // no es un error que haya que contarle a nadie.
      if ((err as { name?: string }).name !== "AbortError") {
        alFallar(err instanceof Error ? err.message : "No se pudo compartir.");
      }
    } finally {
      setCompartiendo(false);
    }
  }

  const yaEsta = p.reto.estado === "ya_sumo" || p.reto.estado === "esperando";

  return (
    <div
      className={`flex min-h-[58px] items-center gap-3 py-2 ${
        conBorde ? "border-b border-black/5" : ""
      }`}
    >
      {/* SIN IMAGEN, EL COLOR DE LA CLÍNICA. Un recuadro gris vacío
          se lee como una imagen que no cargó; el color de la marca
          se lee como lo que es, una promoción sin foto. */}
      <div
        className={`h-8 w-11 shrink-0 overflow-hidden rounded-lg ${
          p.imagenUrl ? "bg-primary/15" : "bg-primary"
        }`}
      >
        {p.imagenUrl && (
          <img src={p.imagenUrl} alt="" className="h-full w-full object-cover" />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* SIN `truncate`: «Plan preventivo an…» no le dice al cliente
            qué va a compartir. Es la tercera vez en esta app que un
            recorte se come el dato que la fila existe para mostrar. */}
        <span className="text-[14px] font-semibold leading-snug">{p.titulo}</span>
        {/* «+1 en 2 retos» ES LA LÍNEA SECUNDARIA, no un botón. Dice
            cuánto suma esta publicación; el botón dice qué hacer. */}
        <span
          className={`text-[12px] ${p.reto.estado === "ya_sumo" ? "font-semibold" : ""} ${
            p.reto.estado === "no_aplica" ? "text-text-tenue-fuerte" : ""
          }`}
          style={
            p.reto.estado === "ya_sumo"
              ? { color: "rgb(var(--estado-ok-texto))" }
              : p.reto.estado === "esperando"
                ? { color: "rgb(var(--estado-aviso-texto))" }
                : undefined
          }
        >
          {p.reto.lectura || "Se puede compartir, sin reto"}
        </span>
      </div>

      {/* YA COMPARTIDA: el ícono, y nada de botón. Volver a
          compartirla no suma otra vez —cada publicación cuenta una
          sola vez por período— y ofrecerlo sería prometer un «+1»
          que no va a llegar. */}
      {p.reto.estado === "ya_sumo" && (
        <span className="shrink-0" style={{ color: "rgb(var(--estado-ok-texto))" }}>
          <IconoCheck tamano={18} />
        </span>
      )}
      {p.reto.estado === "esperando" && (
        <span className="shrink-0" style={{ color: "rgb(var(--estado-aviso-texto))" }}>
          <IconoReloj tamano={18} />
        </span>
      )}
      {!yaEsta && (
        <button
          type="button"
          onClick={() => void compartir()}
          disabled={compartiendo}
          aria-label={`Compartir ${p.titulo}`}
          className="flex h-[36px] shrink-0 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[13px] font-bold text-sobre-primary disabled:opacity-60"
        >
          <IconoCompartir tamano={15} />
          {compartiendo ? "Un momento…" : "Compartir"}
        </button>
      )}
    </div>
  );
}

function Barra({ hecho, total, tono }: { hecho: number; total: number; tono: "claro" | "oscuro" }) {
  const pct = total === 0 ? 0 : Math.min(100, Math.round((hecho / total) * 100));
  return (
    <div
      className={`h-3 w-full overflow-hidden rounded-full ${
        tono === "oscuro" ? "bg-white/20" : "bg-primary/15"
      }`}
      role="progressbar"
      aria-valuenow={hecho}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-label={`${hecho} de ${total}`}
    >
      <div
        className={`h-3 rounded-full ${tono === "oscuro" ? "bg-white" : "bg-primary"}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** «Quedan 12 de 20», «¡Solo quedan 3!», «Agotado este mes». */
function Cupo({ restante, total }: { restante: number | null; total: number | null }) {
  if (restante === null || total === null) return null;
  const texto =
    restante <= 0
      ? "Agotado este período"
      : restante <= 3
        ? `¡Solo quedan ${restante}!`
        : `Quedan ${restante} de ${total}`;
  // URGENTE EN NARANJA, el resto sobre la tarjeta oscura. Los colores
  // salen de los tokens del tema —`--estado-aviso-*`—, no de clases
  // inventadas: la primera versión usaba `bg-aviso-suave`, que no existe
  // en esta app, y el chip salía invisible.
  if (restante <= 3) return <ChipEstado tono="aviso">{texto}</ChipEstado>;
  return (
    <span className="shrink-0 whitespace-nowrap rounded-full bg-white/20 px-2.5 py-1 text-[12px] font-bold text-white">
      {texto}
    </span>
  );
}

function fechaLarga(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}

export function CompartirYGanar() {
  const marca = useMarca();
  const [datos, setDatos] = useState<DatosDeRetos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await apiCliente.retos(marca.slug));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los retos.");
    }
  }, [marca.slug]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function verificarInstagram() {
    setVerificando(true);
    setAviso(null);
    try {
      const enlace = await apiCliente.enlaceDeInstagram(marca.slug);
      if (!enlace.disponible) {
        setAviso(enlace.motivo);
        return;
      }
      // PRIMERO SE ABRE INSTAGRAM. El vínculo llega cuando el cliente
      // manda el mensaje, así que verificar antes de que escriba
      // siempre diría que no.
      window.open(enlace.enlace ?? "", "_blank", "noopener");
      const r = await apiCliente.verificarInstagram(marca.slug);
      setAviso(r.mensaje);
      await cargar();
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "No se pudo verificar.");
    } finally {
      setVerificando(false);
    }
  }

  const retosDeCompartir = (datos?.retos ?? []).filter((r) => r.clase === "compartir");
  const retoDeSeguir = (datos?.retos ?? []).find((r) => r.clase === "seguir_instagram");

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-3 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver />
          {/* NI TRUNCADO NI EMPUJANDO AL CHIP. A 390 px el título y el
              chip no entran en una línea, y la primera versión los puso
              a pelear: con `truncate` el título salía «Comparte y ga…».
              Un título recortado es peor que un título en dos líneas. */}
          <h1 className="m-0 flex-1 text-[20px] font-bold leading-tight">Comparte y gana</h1>
          {/* EL CHIP SE ENCIENDE CUANDO HAY ALGO QUE RETIRAR.

              Estaba siempre en salmón —`estado-aviso`—, o sea con el
              color que esta app usa para «esto necesita atención»:
              una vacuna por vencer, un pago pendiente. Con cero
              premios eso le pedía atención al cliente para decirle
              que no tiene nada. Ahora: neutro cuando no hay premios,
              y del color de la clínica —destacado, no de alerta—
              cuando hay alguno sin canjear. */}
          <Link
            to={`/c/${marca.slug}/premios`}
            className={`flex h-10 shrink-0 items-center rounded-xl px-3 text-[13px] font-bold no-underline ${
              (datos?.premiosDisponibles ?? 0) > 0
                ? "bg-primary text-sobre-primary"
                : "bg-black/5 text-text-tenue-fuerte"
            }`}
          >
            Mis premios · {datos?.premiosDisponibles ?? 0}
          </Link>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}
        {aviso && <AvisoInformativo>{aviso}</AvisoInformativo>}

        {datos && retosDeCompartir.length === 0 && !retoDeSeguir && (
          <AvisoInformativo>
            Por ahora {marca.nombre} no tiene ningún reto en curso. Cuando publique uno, lo va a ver
            acá.
          </AvisoInformativo>
        )}

        {/* --- LOS RETOS DE COMPARTIR --- */}
        {retosDeCompartir.map((r, i) => (
          <div
            key={r.retoId}
            className={`flex flex-col gap-2.5 rounded-[20px] p-4 ${
              i === 0 ? "bg-primary text-sobre-primary" : "border border-black/10 bg-surface"
            }`}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex flex-col gap-0.5">
                <span
                  className="text-[11px] font-bold uppercase tracking-wide"
                  style={
                    i === 0 ? { opacity: 0.8 } : { color: "rgb(var(--estado-aviso-texto))" }
                  }
                >
                  {r.patrocinado ? "Patrocinado" : r.nombre}
                </span>
                <span className="text-[17px] font-extrabold leading-tight">
                  Comparta {r.meta} y gane {r.premioEtiqueta.toLowerCase()}
                </span>
              </div>
              {i === 0 ? (
                <Cupo restante={r.cupoRestante} total={r.cupoRestante === null ? null : r.cupoTotal} />
              ) : (
                r.cupoRestante !== null &&
                r.cupoRestante <= 3 && (
                  <ChipEstado tono="aviso">¡Solo quedan {r.cupoRestante}!</ChipEstado>
                )
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className={i === 0 ? "opacity-85" : "text-text-tenue-fuerte"}>
                  {r.verificados} de {r.meta} compartidos verificados
                </span>
                <span className="font-extrabold">
                  {r.faltan === 0 ? "¡Listo!" : `Le faltan ${r.faltan}`}
                </span>
              </div>
              <Barra hecho={r.verificados} total={r.meta} tono={i === 0 ? "oscuro" : "claro"} />
            </div>

            {r.esperando > 0 && (
              <span className={`text-[12px] ${i === 0 ? "opacity-80" : "text-text-tenue-fuerte"}`}>
                {r.esperando === 1
                  ? "1 compartido esperando la primera visita"
                  : `${r.esperando} compartidos esperando la primera visita`}
              </span>
            )}

            <span className={`text-[12px] ${i === 0 ? "opacity-75" : "text-text-tenue-fuerte"}`}>
              Se reinicia el {fechaLarga(r.seReinicia)} · Solo cuentan Instagram y WhatsApp
            </span>
          </div>
        ))}

        {/* --- EL RETO DE SEGUIR EN INSTAGRAM (§3b) --- */}
        {retoDeSeguir && (
          <div className="flex flex-col gap-2.5 rounded-[18px] bg-surface p-4">
            <span className="text-[15px] font-bold leading-tight">
              Siga a {marca.nombre} en Instagram y gane{" "}
              {retoDeSeguir.premioEtiqueta.toLowerCase()}
            </span>
            {datos?.instagram.vinculada && datos.instagram.sigue ? (
              <span
                className="flex items-center gap-1.5 text-[13px] font-bold"
                style={{ color: "rgb(var(--estado-ok-texto))" }}
              >
                <IconoCheck /> Ya la sigue
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void verificarInstagram()}
                disabled={verificando}
                className="min-h-12 rounded-2xl bg-primary px-5 text-[15px] font-bold text-sobre-primary disabled:opacity-50"
              >
                {verificando ? "Verificando…" : "Abrir Instagram y verificar"}
              </button>
            )}
          </div>
        )}

        {/* --- LAS PUBLICACIONES --- */}
        {(datos?.publicaciones.length ?? 0) > 0 && (
          <div className="flex flex-col rounded-[18px] bg-surface px-4">
            <span className="pb-0.5 pt-3 text-[13px] font-bold uppercase tracking-wide text-text-tenue-fuerte">
              Publicaciones para compartir
            </span>
            {/* CÓMO SUMA, ANTES DE LA LISTA Y NO DESPUÉS. El «+1» de
                cada fila dice cuánto suma, no CUÁNDO: sumar depende
                de que otra persona abra el enlace, y eso no se
                adivina mirando un botón. */}
            <span className="pb-2 text-[12px] leading-snug text-text-tenue-fuerte">
              Comparta por WhatsApp o Instagram; suma cuando alguien abre su enlace.
            </span>
            {(datos?.publicaciones ?? []).map((p, i, todas) => (
              <FilaParaCompartir
                key={p.id}
                p={p}
                slug={marca.slug}
                conBorde={i < todas.length - 1}
                alCompartir={() => void cargar()}
                alFallar={(m) => setAviso(m)}
              />
            ))}
          </div>
        )}
        {/* LA REGLA CORTA O EL REGLAMENTO, NO LOS DOS. La primera versión
            ponía el texto fijo y debajo el reglamento de la clínica, que
            dice casi lo mismo con otras palabras: dos párrafos seguidos
            repitiendo «Facebook no cuenta» se leen como un error. Si la
            clínica escribió su reglamento, manda el suyo. */}
        <p className="mt-2 text-center text-[12px] leading-relaxed text-text-tenue-fuerte">
          {retosDeCompartir[0]?.reglamentoTexto ??
            "Un compartido cuenta cuando otra persona abre su enlace desde Instagram o " +
              "WhatsApp. Cada promoción suma una sola vez. Los compartidos en Facebook no cuentan."}
        </p>
      </div>
    </Pantalla>
  );
}
