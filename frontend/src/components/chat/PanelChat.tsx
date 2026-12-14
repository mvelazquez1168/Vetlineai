import { useCallback, useEffect, useState } from "react";
import { Badge, Button, EmptyState, Input, LoadingState, useToast } from "../ui";
import { Link } from "react-router-dom";
import { Icono } from "../ui/Icono";
import { HiloChat } from "./HiloChat";
import { fijarConversacionAbierta } from "../../hooks/useChatNoLeidos";
import {
  AbrirChatDetalle,
  ContextoParaEnviar,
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

  // LO QUE ESTÁ ABIERTO NO SUENA (pedido del 2026-11-30). El sondeo de
  // los no leídos vive en un singleton de módulo y no sabe nada de esta
  // pantalla; acá se le dice qué conversación está leyendo el usuario,
  // para que el aviso sonoro no le avise de lo que tiene delante.
  //
  // Y SE LIMPIA AL DESMONTAR: si el panel se cierra con una conversación
  // abierta y nadie avisara, esa conversación quedaría muda para siempre
  // en esa pestaña.
  useEffect(() => {
    fijarConversacionAbierta(abierta);
    return () => fijarConversacionAbierta(null);
  }, [abierta]);
  const [cargando, setCargando] = useState(true);
  const [buscar, setBuscar] = useState("");
  const [personas, setPersonas] = useState<PersonaDeChat[]>([]);
  const [creandoGrupo, setCreandoGrupo] = useState(false);
  const [nombreGrupo, setNombreGrupo] = useState("");
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [contexto, setContexto] = useState<{ tipo: ContextoTipo; id: string } | null>(null);
  const [textoInicial, setTextoInicial] = useState<string | undefined>(undefined);
  // LA FICHA DEL CONTEXTO Y LOS DESTINATARIOS SUGERIDOS (revisión del
  // 2026-11-30, defecto 2).
  //
  // «Avisar al equipo» --que hasta el 14/12 se llamaba «Enviar mensaje
  // sobre esto»-- abría el panel con «Sobre Cleo: » en el
  // cuadro y nada más: el panel no decía sobre qué paciente estaba
  // hablando —si quien escribía abría la conversación equivocada, el
  // mensaje salía igual— y había que buscar a mano a quién mandarlo.
  const [fichaContexto, setFichaContexto] = useState<ContextoParaEnviar | null>(null);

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
    if (inicial.contextoTipo && inicial.contextoId) {
      chatApi
        .contexto(inicial.contextoTipo, inicial.contextoId)
        .then(setFichaContexto)
        // Si el contexto no se puede resolver, el panel sigue sirviendo
        // para escribir: lo que se pierde es la ayuda, no la función.
        .catch(() => setFichaContexto(null));
    } else {
      setFichaContexto(null);
    }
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

  // LA FICHA DEL CONTEXTO: arriba, en los dos modos, mientras el mensaje
  // no se haya mandado. Con enlace, porque la pregunta siguiente de
  // quien lo recibe suele ser «¿y qué dice la ficha?».
  const fichaDelContexto =
    contexto && fichaContexto?.etiqueta ? (
      <div className="mb-2 rounded-lg bg-primary/10 px-3 py-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Sobre</p>
        <p className="text-sm font-medium text-text-primary">
          {fichaContexto.enlace ? (
            <Link to={fichaContexto.enlace} className="underline hover:no-underline">
              {fichaContexto.etiqueta}
            </Link>
          ) : (
            fichaContexto.etiqueta
          )}
        </p>
        {!abierta && fichaContexto.sugeridos.length > 0 && (
          <div className="mt-2">
            <p className="text-xs text-text-muted">¿A quién se lo manda?</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {fichaContexto.sugeridos.map((su) => (
                <button
                  key={su.personaId}
                  type="button"
                  onClick={() =>
                    chatApi
                      .abrirDirecta(su.personaId)
                      .then((r) => {
                        setAbierta(r.id);
                        recargar();
                      })
                      .catch((e) =>
                        toast.error(e instanceof Error ? e.message : "No se pudo abrir.")
                      )
                  }
                  className="rounded-full border border-primary/30 bg-surface px-2 py-1 text-xs text-text-primary hover:bg-primary/10"
                >
                  {su.nombre}
                  {/* EL MOTIVO SE MUESTRA: una sugerencia que no se
                      explica se obedece o se ignora, pero no se evalúa. */}
                  <span className="text-text-muted"> · {su.motivo}</span>
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-text-muted">
              O busque a cualquier otra persona o grupo en la lista de abajo.
            </p>
          </div>
        )}
      </div>
    ) : null;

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
          {/* UN BOTÓN GRIS SIN EXPLICACIÓN NO ES UNA VALIDACIÓN.
              «Crear» exige un nombre de dos letras y al menos una
              persona, y cuando falta cualquiera de las dos el botón
              quedaba apagado sin decir por qué. Peor: en una clínica
              donde todavía no hay nadie más, no hay ninguna persona que
              elegir, así que el botón NUNCA se iba a encender y la
              pantalla no lo decía. */}
          {personas.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">
              Todavía no hay otras personas en la clínica para agregar. Un grupo necesita al menos
              una más; invite a alguien desde Administración › Personas.
            </p>
          ) : (
            <>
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
              {elegidos.length === 0 && (
                <p className="mt-2 text-sm text-text-muted">Elija al menos una persona.</p>
              )}
              {elegidos.length > 0 && nombreGrupo.trim().length < 2 && (
                <p className="mt-2 text-sm text-text-muted">
                  Póngale un nombre al grupo: con dos letras alcanza.
                </p>
              )}
            </>
          )}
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
                      {/* NEGRITA CUANDO HAY SIN LEER. El nombre en negrita
                          es lo que hace que la fila se encuentre de
                          reojo; el número solo obliga a leer la lista
                          entera. */}
                      <span
                        className={[
                          "truncate text-text-primary",
                          c.noLeidos > 0 ? "font-bold" : "font-medium",
                        ].join(" ")}
                      >
                        {c.titulo}
                      </span>
                      {/* EL CÍRCULO ROJO CON LA CANTIDAD, y ámbar cuando
                          lo que espera es una mención o un «Avisar al
                          médico»: son los dos que atraviesan el silencio
                          y los que hay que contestar ahora. */}
                      {c.noLeidos > 0 && (
                        <span
                          className={[
                            "inline-flex min-w-5 items-center justify-center rounded-full px-1.5",
                            "text-[11px] font-bold leading-5",
                            c.mencionPendiente || c.avisoPendiente
                              ? "bg-warning text-text-primary"
                              : "bg-error text-white",
                          ].join(" ")}
                        >
                          {c.noLeidos > 99 ? "99+" : c.noLeidos}
                        </span>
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
        <div className="min-h-0">
          {fichaDelContexto}
          {lista}
        </div>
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
      {/* LA CABECERA Y LA X LAS PONE `PanelLateral`: tenerlas acá daba
          dos cabeceras cuando el panel se movió a su propia capa. Lo que
          queda es «Volver», que es de la bandeja y no del panel. */}
      {laAbierta && (
        <div className="flex flex-shrink-0 justify-end px-3 pt-3">
          <Button variant="secondary" size="sm" onClick={() => setAbierta(null)}>
            Volver a la lista
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {fichaDelContexto}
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
