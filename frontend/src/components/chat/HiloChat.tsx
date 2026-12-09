import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Modal, Select, useToast } from "../ui";
import { AdjuntoDelMensaje } from "./AdjuntoDelMensaje";
import { Icono } from "../ui/Icono";
import {
  ContextoTipo,
  MAX_MENSAJE,
  MensajeDeChat,
  chatApi,
  ConversacionDeChat,
  DetalleDeConversacion,
  PersonaDeChat,
} from "../../lib/chatApi";

// ---------------------------------------------------------------------
// EL HILO ABIERTO — prompt 18, §3.
//
// PORTADO de `HiloConversacion.tsx` de NutriSmart, con sus tres arreglos
// y los comentarios que los explican, porque son defectos que no se ven
// leyendo el código nuevo:
//
//   1. **La marca del sondeo vive en una `ref`, no en el estado.** El
//      temporizador captura el valor del render en que se creó; con
//      estado leería siempre el primero.
//   2. **La mezcla deduplica por id.** Es el cinturón: aunque el
//      servidor devuelva algo ya visto —un reintento, dos pestañas, una
//      carrera entre la carga inicial y el primer sondeo—, en pantalla
//      no se duplica. Y devuelve `prev` TAL CUAL cuando no hay nada
//      nuevo: un arreglo nuevo con el mismo contenido re-renderiza la
//      lista entera cada cinco segundos sin que haya cambiado nada.
//   3. **Lo no leído va en una `ref` y no en las dependencias** del
//      efecto de carga: `marcarLeida` lo pone a cero, así que el propio
//      efecto provocaba el cambio que lo volvía a disparar. Lo que debe
//      recargar el hilo es cambiar de conversación, y nada más.
//
// LO QUE SE AGREGA sobre ese código: el contexto ligado (con «sin
// acceso» cuando el permiso no alcanza), las menciones, los mensajes
// rápidos, editar y eliminar.
//
// EL SONDEO ES EL PUNTO DE PARTIDA, no la meta: el prompt pide empezar
// así y medir. Cinco segundos sobre un `GET` que devuelve cero filas en
// el caso normal —el índice por (conversación, fecha) lo resuelve sin
// recorrer el hilo— y que NO CORRE cuando la pestaña está oculta.
// ---------------------------------------------------------------------

const SONDEO_MS = 5000;

/** Mezcla sin duplicar, por id. Ver el punto 2 del encabezado. */
function mezclar(prev: MensajeDeChat[], llegados: MensajeDeChat[]): MensajeDeChat[] {
  const vistos = new Set(prev.map((m) => m.id));
  const nuevos = llegados.filter((m) => !vistos.has(m.id));
  return nuevos.length === 0 ? prev : [...prev, ...nuevos];
}

function hora(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });
}

export function HiloChat({
  conversacion,
  contextoInicial,
  textoInicial,
  onCambio,
  alto = "panel",
}: {
  conversacion: ConversacionDeChat;
  /** Lo que queda adjunto al próximo mensaje (§2). */
  contextoInicial?: { tipo: ContextoTipo; id: string } | null;
  textoInicial?: string;
  /** Avisa a la bandeja de que hay que refrescar la lista. */
  onCambio: () => void;
  alto?: "panel" | "pantalla";
}) {
  const toast = useToast();
  const [mensajes, setMensajes] = useState<MensajeDeChat[]>([]);
  const [detalle, setDetalle] = useState<DetalleDeConversacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [texto, setTexto] = useState(textoInicial ?? "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // EL FALLO DE LA CARGA ES OTRA COSA QUE EL FALLO DE UNA ACCION
  // (revisión del chat del 2026-11-30, defecto 1).
  //
  // Los dos iban al mismo `error`, que se dibuja como una línea chica
  // abajo, y el cuerpo del hilo seguía diciendo «Todavía no hay
  // mensajes. Escriba el primero.». Con el `GET` fallando, eso es una
  // afirmación falsa sobre la conversación: el hilo de «Recepción» tenía
  // mensajes, la lista de al lado los mostraba, y la pantalla decía que
  // no había ninguno.
  //
  // «No se pudo cargar» y «no hay nada» tienen que verse distinto,
  // porque lo que hay que hacer es distinto: reintentar o escribir.
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  /** Sube de uno para volver a pedir el hilo (botón Reintentar). */
  const [intento, setIntento] = useState(0);
  const [rapidos, setRapidos] = useState<Array<{ id: string; texto: string }>>([]);
  const [mencionados, setMencionados] = useState<string[]>([]);
  // ---------------------------------------------------------------
  // LOS MIEMBROS DEL GRUPO — cola C, punto 24
  // ---------------------------------------------------------------
  //
  // El endpoint para cambiarlos existía desde el 18 y NINGUNA pantalla
  // lo llamaba: un grupo se armaba al crearlo y después no se podía
  // tocar. Por la §12 de la guía, algo a lo que no se llega no existe.
  const [abrirMiembros, setAbrirMiembros] = useState(false);
  const [aAgregar, setAAgregar] = useState("");
  const [cambiandoMiembros, setCambiandoMiembros] = useState(false);
  const [personas, setPersonas] = useState<PersonaDeChat[]>([]);
  const [contexto, setContexto] = useState(contextoInicial ?? null);
  const [editando, setEditando] = useState<string | null>(null);
  const [textoEditado, setTextoEditado] = useState("");
  const [adjunto, setAdjunto] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const archivoRef = useRef<HTMLInputElement>(null);

  const finRef = useRef<HTMLDivElement>(null);
  const ultimaMarcaRef = useRef<string | null>(null);
  const noLeidosRef = useRef(conversacion.noLeidos);
  noLeidosRef.current = conversacion.noLeidos;

  const alFinal = (suave = true) =>
    finRef.current?.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "end" });

  useEffect(() => {
    setContexto(contextoInicial ?? null);
    if (textoInicial) setTexto(textoInicial);
  }, [contextoInicial, textoInicial]);

  useEffect(() => {
    chatApi
      .rapidos()
      .then((r) => setRapidos(r.rapidos.map((x) => ({ id: x.id, texto: x.texto }))))
      .catch(() => setRapidos([]));
  }, []);

  /* ---- Carga al cambiar de hilo ---- */
  useEffect(() => {
    let cancelado = false;
    setCargando(true);
    setMensajes([]);
    setError(null);
    setErrorCarga(null);
    ultimaMarcaRef.current = null;

    Promise.all([chatApi.mensajes(conversacion.id), chatApi.detalle(conversacion.id)])
      .then(async ([m, d]) => {
        if (cancelado) return;
        setMensajes(m.mensajes);
        setDetalle(d);
        ultimaMarcaRef.current = m.mensajes[m.mensajes.length - 1]?.creadoEn ?? null;
        // Abrir el hilo ES leerlo: se marca acá y no con un botón.
        if (noLeidosRef.current > 0) {
          await chatApi.marcarLeida(conversacion.id).catch(() => undefined);
          onCambio();
        }
      })
      .catch((e: unknown) => {
        if (cancelado) return;
        // EL MOTIVO TAMBIEN SE ESCRIBE EN LA CONSOLA: el texto de
        // pantalla es para la recepcionista, y el detalle —un 500 de
        // Postgres, por ejemplo— es lo que hace falta para arreglarlo.
        console.error("No se pudieron cargar los mensajes del chat", e);
        setErrorCarga(
          e instanceof Error && e.message
            ? e.message
            : "No se pudieron cargar los mensajes."
        );
      })
      .finally(() => {
        if (!cancelado) {
          setCargando(false);
          // Sin animación en la primera carga: aparecer ya abajo es lo
          // natural; ver el hilo desplazarse solo, no.
          requestAnimationFrame(() => alFinal(false));
        }
      });

    return () => {
      cancelado = true;
    };
    // `onCambio` queda afuera a propósito: lo que debe recargar el hilo
    // es cambiar de conversación —o que la persona apriete Reintentar—.
    // Ver el punto 3 del encabezado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversacion.id, intento]);

  /* ---- Sondeo ---- */
  const sondear = useCallback(async () => {
    if (document.hidden) return;
    // SI LA CARGA FALLO, NO SE SONDEA: el sondeo pide «lo nuevo desde la
    // última marca», y sin carga inicial no hay marca. Sondear igual
    // llenaría el log de 500 cada cinco segundos sin mostrar nada.
    if (errorCarga) return;
    try {
      const r = await chatApi.mensajes(conversacion.id, ultimaMarcaRef.current);
      if (r.mensajes.length === 0) return;
      ultimaMarcaRef.current =
        r.mensajes[r.mensajes.length - 1]?.creadoEn ?? ultimaMarcaRef.current;
      setMensajes((prev) => mezclar(prev, r.mensajes));
      if (r.mensajes.some((m) => !m.mio)) {
        await chatApi.marcarLeida(conversacion.id).catch(() => undefined);
        onCambio();
      }
      requestAnimationFrame(() => alFinal());
    } catch {
      // Un sondeo fallido no se reporta: la red va y viene, y un aviso
      // cada cinco segundos sería más molesto que el fallo.
    }
  }, [conversacion.id, onCambio, errorCarga]);

  useEffect(() => {
    const id = window.setInterval(() => void sondear(), SONDEO_MS);
    return () => window.clearInterval(id);
  }, [sondear]);

  // QUIÉNES SE PUEDEN AGREGAR: el personal activo. Se pide al abrir el
  // panel y no al montar el hilo: en una conversación directa no hace
  // falta nunca.
  useEffect(() => {
    if (!abrirMiembros || personas.length > 0) return;
    chatApi
      .personas()
      .then((r) => setPersonas(r.personas))
      .catch(() => setPersonas([]));
  }, [abrirMiembros, personas.length]);

  async function cambiarMiembros(datos: { agregar?: string[]; quitar?: string[] }) {
    setCambiandoMiembros(true);
    try {
      const r = await chatApi.cambiarParticipantes(conversacion.id, datos);
      // SI SALÍ YO, EL PANEL SE CIERRA Y LA BANDEJA SE RECARGA: la
      // conversación ya no es mía y la RLS va a devolver 404 al próximo
      // sondeo. Dejarla abierta mostraría «no se pudo cargar» por algo
      // que la persona acaba de pedir a propósito.
      if (r.sali) {
        toast.exito("Salió del grupo.");
        setAbrirMiembros(false);
        onCambio();
        return;
      }
      toast.exito(
        r.agregados > 0
          ? `${r.agregados} persona(s) agregada(s). El grupo lo ve en el hilo.`
          : "Listo."
      );
      setAAgregar("");
      // El hilo se vuelve a pedir desde cero para traer el aviso nuevo.
      setIntento((n) => n + 1);
      onCambio();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar el grupo.");
    } finally {
      setCambiandoMiembros(false);
    }
  }

  /**
   * «MENCIONAR»: escribe el TRATAMIENTO, no el nombre completo.
   *
   * «@Dra. Velásquez» es cómo se le habla; «@Dra. Melany Velásquez
   * Chaves» es cómo se la nombra en una lista para distinguirla de otra
   * Velásquez, y en un mensaje queda raro. Las dos cosas vienen del
   * backend por separado a propósito (migración 275).
   *
   * Y además la deja MENCIONADA de verdad: la mención no es el texto,
   * es la fila de `chat_menciones` que hace que le suene aunque tenga la
   * conversación silenciada.
   */
  function mencionar(persona: { id: string; tratamiento: string }) {
    setTexto((t) => `${t}${t.length > 0 && !t.endsWith(" ") ? " " : ""}@${persona.tratamiento} `);
    setMencionados((previos) =>
      previos.includes(persona.id) ? previos : [...previos, persona.id]
    );
    setAbrirMiembros(false);
  }

  async function enviar(contenido?: string) {
    const cuerpo = (contenido ?? texto).trim();
    // CON ADJUNTO, EL TEXTO PUEDE SER SOLO EL NOMBRE DEL ARCHIVO: mandar
    // una foto sin escribir nada es normal, y obligar a escribir algo
    // haría que la gente mande «.» —que es lo que pasó en el chat de los
    // casos antes de que lo arregláramos—.
    const conTexto = cuerpo === "" && adjunto ? adjunto.name : cuerpo;
    if (conTexto === "" || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      // EL ADJUNTO VA PRIMERO: si falla, el mensaje no se manda y el
      // texto no se pierde. Al revés quedaría un mensaje sin su foto.
      let archivoId: string | null = null;
      if (adjunto) {
        setSubiendo(true);
        const r = await chatApi.subirAdjunto(conversacion.id, adjunto);
        archivoId = r.archivo.id;
        setSubiendo(false);
      }
      const creado = await chatApi.enviar(conversacion.id, {
        contenido: conTexto,
        contextoTipo: contexto?.tipo ?? null,
        contextoId: contexto?.id ?? null,
        menciones: mencionados,
        archivoId,
      });
      // Se pinta al momento; el sondeo lo va a devolver también y
      // `mezclar` lo reconoce por id.
      const puesto: MensajeDeChat = {
        id: creado.id,
        autorId: "",
        autor: "Usted",
        contenido: conTexto,
        // LO QUE ESCRIBE UNA PERSONA ES DE TIPO «persona». El optimista
        // tiene que declararlo igual que el real, o la burbuja propia se
        // pintaría como un aviso del sistema hasta que llegue el sondeo.
        tipo: "persona",
        creadoEn: creado.creadoEn,
        editado: false,
        eliminado: false,
        mio: true,
        menciones: mencionados,
        contexto: null,
        // El sondeo lo va a traer con su adjunto resuelto; acá se pinta
        // sin él para no inventar un nombre que el servidor no confirmó.
        adjunto: null,
      };
      setMensajes((prev) => mezclar(prev, [puesto]));
      ultimaMarcaRef.current = creado.creadoEn;
      setTexto("");
      setMencionados([]);
      setContexto(null);
      setAdjunto(null);
      if (archivoRef.current) archivoRef.current.value = "";
      onCambio();
      requestAnimationFrame(() => alFinal());
    } catch (e) {
      // EL TEXTO NO SE BORRA SI FALLA: reescribirlo sería el castigo por
      // un fallo de red que no cometió quien escribe.
      setError(e instanceof Error ? e.message : "No se pudo enviar el mensaje.");
    } finally {
      setEnviando(false);
      setSubiendo(false);
    }
  }

  // LOS DEMÁS, DE VERDAD.
  //
  // Lo que había era `p.nombre !== "Usted"`: una comparación contra un
  // literal que el backend NUNCA manda —los participantes vienen con su
  // nombre real—, así que el filtro no filtraba nada y uno aparecía en
  // su propia fila de «Mencionar», pudiendo mencionarse a sí mismo.
  //
  // Ahora la ficha dice cuál participante es quien pregunta (`esUsted`),
  // que es un dato y no una coincidencia de texto.
  const otros = (detalle?.participantes ?? []).filter((p) => !p.esUsted);

  return (
    <section
      className={[
        "flex min-h-0 flex-col",
        alto === "pantalla" ? "h-[calc(100vh-14rem)]" : "h-full",
      ].join(" ")}
    >
      {/* Cabecera */}
      <header className="flex items-center justify-between gap-2 border-b border-black/5 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-text-primary">{conversacion.titulo}</p>
          <p className="truncate text-xs text-text-muted">
            {conversacion.tipo === "canal"
              ? "Toda la clínica"
              : conversacion.tipo === "grupo"
                ? `${conversacion.participantes} personas`
                : (otros[0]?.nombre ?? "")}
          </p>
        </div>
        {/* LOS MIEMBROS, SOLO EN UN GRUPO. El canal lo arma el sistema con
            todo el personal y una directa es entre dos: en ninguno de
            los dos hay nada que administrar. */}
        {conversacion.tipo === "grupo" && (
          <Button variant="secondary" size="sm" onClick={() => setAbrirMiembros(true)}>
            Miembros
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            chatApi
              .silenciar(conversacion.id, !conversacion.silenciada)
              .then(() => {
                toast.exito(
                  conversacion.silenciada
                    ? "Vuelve a avisarle de esta conversación."
                    : "Silenciada. Las menciones le siguen llegando."
                );
                onCambio();
              })
              .catch(() => toast.error("No se pudo cambiar."))
          }
        >
          {conversacion.silenciada ? "Dejar de silenciar" : "Silenciar"}
        </Button>
      </header>

      {/* Mensajes */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {cargando ? (
          <div className="flex flex-col gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-background" />
            ))}
          </div>
        ) : errorCarga ? (
          /* NO SE PUDO CARGAR ≠ NO HAY NADA. Ver el comentario de
             `errorCarga` arriba. */
          <div
            role="alert"
            className="mx-auto my-10 max-w-sm rounded-lg bg-error/10 px-4 py-4 text-center"
          >
            <p className="text-sm font-medium text-text-primary">
              No se pudieron cargar los mensajes.
            </p>
            <p className="mt-1 text-xs text-text-muted">{errorCarga}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => setIntento((n) => n + 1)}
            >
              Reintentar
            </Button>
          </div>
        ) : mensajes.length === 0 ? (
          <p className="py-10 text-center text-sm text-text-muted">
            Todavía no hay mensajes. Escriba el primero.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {mensajes.map((m) =>
              // UN AVISO DEL HILO NO ES UNA BURBUJA. Va centrado, en
              // gris y sin autor al costado: lo que dice ya nombra a
              // quien lo hizo («Carla agregó a Beto»), y pintarlo como
              // un mensaje haría creer que alguien lo escribió.
              m.tipo === "sistema" ? (
                <li key={m.id} className="py-1 text-center">
                  <span className="rounded-full bg-background px-3 py-1 text-xs text-text-muted">
                    {m.contenido} · {hora(m.creadoEn)}
                  </span>
                </li>
              ) : (
              <li
                key={m.id}
                className={["flex flex-col", m.mio ? "items-end" : "items-start"].join(" ")}
              >
                <div
                  className={[
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                    m.mio ? "bg-primary text-sobre-primary" : "bg-background text-text-primary",
                  ].join(" ")}
                >
                  {!m.mio && conversacion.tipo !== "directa" && (
                    <p className="text-xs font-semibold opacity-80">{m.autor}</p>
                  )}

                  {m.eliminado ? (
                    <p className="italic opacity-70">Mensaje eliminado</p>
                  ) : editando === m.id ? (
                    <div className="flex flex-col gap-1">
                      <textarea
                        className="w-full rounded border border-black/10 bg-surface p-1 text-sm text-text-primary"
                        rows={2}
                        value={textoEditado}
                        onChange={(e) => setTextoEditado(e.target.value)}
                      />
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          onClick={() =>
                            chatApi
                              .editar(m.id, textoEditado)
                              .then(() => {
                                setMensajes((prev) =>
                                  prev.map((x) =>
                                    x.id === m.id
                                      ? { ...x, contenido: textoEditado, editado: true }
                                      : x
                                  )
                                );
                                setEditando(null);
                              })
                              .catch((e) =>
                                toast.error(e instanceof Error ? e.message : "No se pudo corregir.")
                              )
                          }
                        >
                          Guardar
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setEditando(null)}>
                          No
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{m.contenido}</p>
                  )}

                  {/* EL ADJUNTO. Se abre con el token de la sesión —la
                      ruta lo exige—, así que es un botón y no un
                      `<a href>`: un enlace directo daría 401. */}
                  {/* EL ADJUNTO, ABRIBLE (pedido del 2026-11-30). Lo que
                      había era un enlace que bajaba el blob y lo abría
                      en otra pestaña con `window.open`: el bloqueador de
                      ventanas emergentes lo frena y, como el clic sí
                      descargó, parece que el botón está roto. Ver
                      `AdjuntoDelMensaje`. */}
                  {m.adjunto && <AdjuntoDelMensaje adjunto={m.adjunto} mio={m.mio} />}

                  {/* EL CONTEXTO LIGADO. «Sin acceso» cuando el permiso
                      de quien lee no alcanza: el mensaje llega igual. */}
                  {m.contexto && (
                    <p className="mt-1 text-xs">
                      {m.contexto.enlace && m.contexto.etiqueta ? (
                        <Link
                          to={m.contexto.enlace}
                          className={m.mio ? "underline" : "text-primary hover:underline"}
                        >
                          <Icono nombre="paciente" className="mr-1 inline h-3 w-3" />
                          {m.contexto.etiqueta}
                        </Link>
                      ) : (
                        <span className="opacity-70">Un registro de la clínica · sin acceso</span>
                      )}
                    </p>
                  )}
                </div>

                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text-muted">
                  <span>{hora(m.creadoEn)}</span>
                  {m.editado && !m.eliminado && <span>editado</span>}
                  {m.mio && !m.eliminado && (
                    <>
                      <button
                        type="button"
                        className="hover:underline"
                        onClick={() => {
                          setEditando(m.id);
                          setTextoEditado(m.contenido);
                        }}
                      >
                        Corregir
                      </button>
                      <button
                        type="button"
                        className="hover:underline"
                        onClick={() =>
                          chatApi
                            .eliminar(m.id)
                            .then(() => {
                              setMensajes((prev) =>
                                prev.map((x) =>
                                  x.id === m.id ? { ...x, eliminado: true, contenido: "" } : x
                                )
                              );
                              onCambio();
                            })
                            .catch(() => toast.error("No se pudo eliminar."))
                        }
                      >
                        Eliminar
                      </button>
                    </>
                  )}
                </div>
              </li>
              )
            )}
          </ul>
        )}
        <div ref={finRef} />
      </div>

      {error && (
        <p role="alert" className="mx-4 mb-2 rounded-lg bg-error/15 px-3 py-2 text-xs">
          {error}
        </p>
      )}

      {/* Lo que va adjunto */}
      {contexto && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-2 text-xs">
          <span className="text-text-muted">
            Va con el enlace a {contexto.tipo === "atencion" ? "la atención" : `el ${contexto.tipo}`}.
          </span>
          <button type="button" className="hover:underline" onClick={() => setContexto(null)}>
            Quitar
          </button>
        </div>
      )}

      {/* Mensajes rápidos */}
      {rapidos.length > 0 && (
        <div className="flex flex-wrap gap-1 px-4 pb-2">
          {rapidos.map((r) => (
            <button
              key={r.id}
              type="button"
              className="rounded-full border border-black/10 px-2 py-1 text-xs text-text-primary hover:bg-black/5"
              onClick={() => void enviar(r.texto)}
            >
              {r.texto}
            </button>
          ))}
        </div>
      )}

      {/* Escribir */}
      <div className="border-t border-black/5 p-3">
        {conversacion.tipo !== "directa" && otros.length > 0 && (
          <div className="mb-1 flex flex-wrap items-center gap-1 text-xs">
            <span className="text-text-muted">Mencionar:</span>
            {/* ------------------------------------------------------------
                LA FILA DE MENCIONES USA EL TRATAMIENTO (cola C, punto 24)
                ------------------------------------------------------------
                Lo que había era `p.nombre.split(" ")[0]`: la primera
                palabra del nombre. Con el título separado del nombre
                desde la migración 269, a la doctora Dora Salas la
                nombraba **«Dra.»**, un título colgado sin nadie detrás.
                Lo vi en el árbol de accesibilidad del chat de la demo,
                con un botón que decía exactamente eso.
                Es el mismo defecto que `saludoMedico.ts` documenta y
                que la 275 resolvió en la base: el tratamiento no se
                adivina partiendo el nombre, se pide. */}
            {otros.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setMencionados((prev) =>
                    prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                  );
                  if (!texto.includes(`@${p.tratamiento}`)) {
                    setTexto((t) => `@${p.tratamiento} ${t}`.trimStart());
                  }
                }}
                className={[
                  "rounded-full px-2 py-0.5",
                  mencionados.includes(p.id)
                    ? "bg-primary text-sobre-primary"
                    : "border border-black/10 hover:bg-black/5",
                ].join(" ")}
              >
                {p.tratamiento}
              </button>
            ))}
            {mencionados.length > 0 && (
              <Badge variant="info">
                {mencionados.length === 1
                  ? "le va a llegar aunque tenga silenciada la conversación"
                  : "les va a llegar aunque la tengan silenciada"}
              </Badge>
            )}
          </div>
        )}
        {adjunto && (
          <p className="mb-1 flex items-center gap-2 text-xs text-text-muted">
            <Icono nombre="pdf" className="h-3 w-3" />
            {adjunto.name}
            <button
              type="button"
              className="hover:underline"
              onClick={() => {
                setAdjunto(null);
                if (archivoRef.current) archivoRef.current.value = "";
              }}
            >
              quitar
            </button>
          </p>
        )}
        <div className="flex items-end gap-2">
          {/* IMÁGENES Y PDF, lo que pide el §2. El `accept` es una
              comodidad: lo que decide de verdad es la validación por
              firma de bytes del backend, que no confía en la extensión
              ni en el tipo que declara el navegador. */}
          <input
            ref={archivoRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => setAdjunto(e.target.files?.[0] ?? null)}
          />
          <Button
            variant="secondary"
            onClick={() => archivoRef.current?.click()}
            disabled={subiendo}
          >
            {subiendo ? "…" : "Adjuntar"}
          </Button>
          <textarea
            rows={2}
            value={texto}
            maxLength={MAX_MENSAJE}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              // Enter envía, Mayús+Enter hace párrafo: es lo que espera
              // quien viene de cualquier otro mensajero.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviar();
              }
            }}
            placeholder="Escriba un mensaje…"
            aria-label="Mensaje"
            className="min-h-11 flex-1 resize-none rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm text-text-primary outline-none placeholder:text-text-muted focus:border-primary"
          />
          <Button
            onClick={() => void enviar()}
            disabled={enviando || (texto.trim() === "" && !adjunto)}
          >
            {enviando ? "…" : "Enviar"}
          </Button>
        </div>
        {texto.length > MAX_MENSAJE - 200 && (
          <p className="mt-1 text-right text-xs text-text-muted">
            {texto.length}/{MAX_MENSAJE}
          </p>
        )}
      </div>

      {/* ----------------------------------------------------------------
          LOS MIEMBROS DEL GRUPO — cola C, punto 24
          ----------------------------------------------------------------
          Tres cosas en un solo lugar, porque son la misma conversación:
          quiénes están, quitar a alguien (o salirse) y sumar a alguien.
          Y de paso «Mencionar», que es lo que uno quiere hacer después
          de ver la lista. */}
      <Modal
        open={abrirMiembros}
        onClose={() => setAbrirMiembros(false)}
        title="Miembros del grupo"
        ancho="lg"
      >
        <div className="space-y-4">
          <ul className="divide-y divide-black/5">
            {(detalle?.participantes ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1 text-sm text-text-primary">{p.nombre}</span>
                {/* MENCIONAR escribe el TRATAMIENTO, no el nombre
                    completo: «@Dra. Velásquez» es cómo se le habla. */}
                <Button variant="ghost" size="sm" onClick={() => mencionar(p)}>
                  Mencionar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cambiandoMiembros}
                  onClick={() => void cambiarMiembros({ quitar: [p.id] })}
                >
                  {/* SALIRSE Y SACAR A OTRO SE LLAMAN DISTINTO, porque son
                      decisiones distintas: una la toma sobre sí misma. */}
                  {p.esUsted ? "Salir del grupo" : "Sacar"}
                </Button>
              </li>
            ))}
          </ul>

          <div className="space-y-2 border-t border-black/5 pt-3">
            <Select
              name="agregar-al-grupo"
              label="Agregar a alguien"
              value={aAgregar}
              onChange={(e) => setAAgregar(e.target.value)}
              options={[
                { value: "", label: "Elija a quién" },
                // QUIEN YA ESTÁ NO SE OFRECE: agregarlo no haría nada y
                // el aviso del hilo no saldría, así que el botón
                // parecería roto.
                ...personas
                  .filter((x) => !(detalle?.participantes ?? []).some((p) => p.id === x.id))
                  .map((x) => ({ value: x.id, label: x.nombre })),
              ]}
            />
            <div className="flex justify-end">
              <Button
                disabled={cambiandoMiembros || aAgregar === ""}
                onClick={() => void cambiarMiembros({ agregar: [aAgregar] })}
              >
                {cambiandoMiembros ? "Agregando…" : "Agregar"}
              </Button>
            </div>
            <p className="text-xs text-text-muted">
              Entrar y salir queda escrito en el hilo, con quién lo hizo. Quien entra ve los
              mensajes anteriores: el grupo no tiene historia privada por persona.
            </p>
          </div>
        </div>
      </Modal>
    </section>
  );
}
