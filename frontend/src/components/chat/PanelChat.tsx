import { useCallback, useEffect, useState } from "react";
import { Badge, Button, EmptyState, Input, LoadingState, useToast } from "../ui";
import { Icono } from "../ui/Icono";
import { HiloChat } from "./HiloChat";
import {
  AbrirChatDetalle,
  ContextoTipo,
  ConversacionDeChat,
  PersonaDeChat,
  chatApi,
} from "../../lib/chatApi";

// ---------------------------------------------------------------------
// LA BANDEJA DEL CHAT — prompt 18, §3.
//
// PORTADA de `BandejaMensajes.tsx` de NutriSmart: lista a la izquierda,
// hilo a la derecha, y `onCambio` memorizado con `useCallback` —en
// NutriSmart, pasarlo como función nueva en cada render re-ejecutaba el
// efecto de carga del hilo en bucle; ese es el defecto 2 de los tres que
// arreglaron—.
//
// SIRVE PARA LOS DOS LUGARES que pide el prompt: el panel lateral que no
// saca al usuario de su pantalla (`modo="panel"`) y la pantalla completa
// de `/chat` (`modo="pantalla"`). Es el mismo componente porque es la
// misma bandeja: dos copias divergirían, y la del panel —la que se usa
// veinte veces por día— sería la que se queda atrás.
//
// NO LLEVA EL HOOK DE CAMBIOS SIN GUARDAR, y figura por nombre en la
// lista de excepciones de `verificar_cambios_sin_guardar.mjs`: un
// mensaje a medio escribir no es un dato de la clínica, y preguntar
// «¿descarta lo que escribió?» cada vez que alguien navega con media
// frase en el cuadro sería un aviso que la gente aprende a ignorar —y
// entonces no protege nada—.
//
// (Escribir ese nombre en un comentario alcanzaba para que el
// verificador diera el archivo por cubierto. Eso era un defecto DEL
// VERIFICADOR y se corrigió el mismo día: ahora exige la llamada.)
// ---------------------------------------------------------------------

export function PanelChat({
  modo,
  inicial,
  onCerrar,
}: {
  modo: "panel" | "pantalla";
  /** Lo que pidió quien abrió el chat: con quién, y qué va adjunto. */
  inicial?: AbrirChatDetalle | null;
  onCerrar?: () => void;
}) {
  const toast = useToast();
  const [conversaciones, setConversaciones] = useState<ConversacionDeChat[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [buscar, setBuscar] = useState("");
  const [personas, setPersonas] = useState<PersonaDeChat[]>([]);
  const [creandoGrupo, setCreandoGrupo] = useState(false);
  const [nombreGrupo, setNombreGrupo] = useState("");
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [contexto, setContexto] = useState<{ tipo: ContextoTipo; id: string } | null>(null);
  const [textoInicial, setTextoInicial] = useState<string | undefined>(undefined);

  // MEMORIZADO: ver el encabezado. Sin esto, el hilo se recarga solo.
  const recargar = useCallback(() => {
    chatApi
      .conversaciones()
      .then((r) => setConversaciones(r.conversaciones))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setCargando(true);
    Promise.all([chatApi.conversaciones(), chatApi.personas(), chatApi.canal()])
      .then(([c, p]) => {
        setConversaciones(c.conversaciones);
        setPersonas(p.personas);
        // El canal se crea/sincroniza al abrir el chat: así una persona
        // nueva entra sin que nadie haga nada.
        return chatApi.conversaciones().then((r) => setConversaciones(r.conversaciones));
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo abrir el chat."))
      .finally(() => setCargando(false));
  }, [toast]);

  // Lo que pidió el botón «enviar mensaje sobre esto».
  useEffect(() => {
    if (!inicial) return;
    setContexto(
      inicial.contextoTipo && inicial.contextoId
        ? { tipo: inicial.contextoTipo, id: inicial.contextoId }
        : null
    );
    setTextoInicial(inicial.texto);
    if (inicial.conversacionId) {
      setAbierta(inicial.conversacionId);
      return;
    }
    if (inicial.personaId) {
      chatApi
        .abrirDirecta(inicial.personaId)
        .then((r) => {
          setAbierta(r.id);
          recargar();
        })
        .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo abrir el chat."));
    }
  }, [inicial, recargar, toast]);

  const visibles = conversaciones.filter((c) =>
    buscar.trim() === "" ? true : c.titulo.toLowerCase().includes(buscar.trim().toLowerCase())
  );
  const personasVisibles = personas.filter((p) =>
    buscar.trim() === "" ? false : p.nombre.toLowerCase().includes(buscar.trim().toLowerCase())
  );
  const laAbierta = conversaciones.find((c) => c.id === abierta) ?? null;

  const lista = (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Input
            label="Buscar"
            name="buscarChat"
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="Una conversación o una persona"
          />
        </div>
        <Button variant="secondary" size="sm" onClick={() => setCreandoGrupo((v) => !v)}>
          Nuevo grupo
        </Button>
      </div>

      {creandoGrupo && (
        <div className="rounded-lg bg-background p-3">
          <Input
            label="Nombre del grupo"
            name="nombreGrupo"
            value={nombreGrupo}
            onChange={(e) => setNombreGrupo(e.target.value)}
            placeholder="Cirugía del jueves"
          />
          <div className="mt-2 flex flex-wrap gap-1">
            {personas.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  setElegidos((prev) =>
                    prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                  )
                }
                className={[
                  "rounded-full px-2 py-1 text-xs",
                  elegidos.includes(p.id)
                    ? "bg-primary text-sobre-primary"
                    : "border border-black/10 hover:bg-black/5",
                ].join(" ")}
              >
                {p.nombre}
              </button>
            ))}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCreandoGrupo(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={nombreGrupo.trim().length < 2 || elegidos.length === 0}
              onClick={() =>
                chatApi
                  .crearGrupo(nombreGrupo, elegidos)
                  .then((r) => {
                    setCreandoGrupo(false);
                    setNombreGrupo("");
                    setElegidos([]);
                    setAbierta(r.id);
                    recargar();
                  })
                  .catch((e) =>
                    toast.error(e instanceof Error ? e.message : "No se pudo crear el grupo.")
                  )
              }
            >
              Crear
            </Button>
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {cargando ? (
          <LoadingState />
        ) : visibles.length === 0 && personasVisibles.length === 0 ? (
          <EmptyState
            titulo="Nada que mostrar"
            texto="Busque a una persona de la clínica para empezar una conversación."
          />
        ) : (
          <ul className="flex flex-col">
            {visibles.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setAbierta(c.id)}
                  className={[
                    "flex w-full items-start gap-2 border-b border-black/5 px-2 py-3 text-left hover:bg-black/5",
                    abierta === c.id ? "bg-black/5" : "",
                  ].join(" ")}
                >
                  <Icono
                    nombre={c.tipo === "directa" ? "propietario" : "personas"}
                    className="mt-0.5 h-4 w-4 text-text-muted"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-semibold text-text-primary">{c.titulo}</span>
                      {c.noLeidos > 0 && (
                        <Badge variant={c.mencionPendiente ? "warning" : "info"}>
                          {c.noLeidos}
                        </Badge>
                      )}
                      {c.silenciada && <span className="text-xs text-text-muted">silenciada</span>}
                    </span>
                    <span className="block truncate text-xs text-text-muted">
                      {c.ultimoAutor ? `${c.ultimoAutor}: ` : ""}
                      {c.ultimoContenido ?? "Sin mensajes"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {personasVisibles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() =>
                    chatApi
                      .abrirDirecta(p.id)
                      .then((r) => {
                        setAbierta(r.id);
                        setBuscar("");
                        recargar();
                      })
                      .catch((e) =>
                        toast.error(e instanceof Error ? e.message : "No se pudo abrir.")
                      )
                  }
                  className="flex w-full items-center gap-2 border-b border-black/5 px-2 py-3 text-left hover:bg-black/5"
                >
                  <Icono nombre="agregar" className="h-4 w-4 text-primary" />
                  <span className="text-sm text-text-primary">
                    Escribirle a {p.nombre}
                    {p.roles.length > 0 && (
                      <span className="text-xs text-text-muted"> · {p.roles.join(", ")}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  if (modo === "pantalla") {
    return (
      <div className="grid min-h-0 gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="min-h-0">{lista}</div>
        <div className="min-h-0 rounded-xl border border-black/5 bg-surface">
          {laAbierta ? (
            <HiloChat
              conversacion={laAbierta}
              contextoInicial={contexto}
              textoInicial={textoInicial}
              onCambio={recargar}
              alto="pantalla"
            />
          ) : (
            <EmptyState
              titulo="Elija una conversación"
              texto="A la izquierda están las suyas, con las no leídas primero."
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-black/5 px-4 py-3">
        <p className="font-bold text-primary">Chat del equipo</p>
        <div className="flex items-center gap-2">
          {laAbierta && (
            <Button variant="secondary" size="sm" onClick={() => setAbierta(null)}>
              Volver
            </Button>
          )}
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar el chat"
            className="text-text-muted hover:text-error"
          >
            ✕
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-3 py-3">
        {laAbierta ? (
          <HiloChat
            conversacion={laAbierta}
            contextoInicial={contexto}
            textoInicial={textoInicial}
            onCambio={recargar}
          />
        ) : (
          lista
        )}
      </div>
    </div>
  );
}
