import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Badge, Button, Icono, Input, PanelLateral, Table } from "./ui";
import { formatearFechaCorta } from "../lib/formatFecha";
import { useAuth } from "../hooks/useAuth";
import {
  BloqueRespuesta,
  CategoriaPregunta,
  ETIQUETA_CATEGORIA,
  Interpretacion,
  PreguntaDelCatalogo,
  RespuestaAsesor,
  ResultadoAccion,
  asesorApi,
  avisarIniciativasCambiaron,
} from "../lib/asesorApi";

// ---------------------------------------------------------------------
// EL PANEL DEL ASESOR DE GESTIÓN — prompt 16b.
//
// Hermano del `PanelAyuda` del 16a y con la misma forma, porque son dos
// preguntas distintas que la gente hace en el mismo lugar:
//
//   · la ayuda contesta **cómo se usa** el sistema;
//   · el asesor contesta **cómo va la clínica**.
//
// ---------------------------------------------------------------------
// LA FORMA PRINCIPAL DE USARLO ES PULSAR, NO ESCRIBIR (§7)
// ---------------------------------------------------------------------
//
// Las preguntas vienen del catálogo, agrupadas por categoría y con
// buscador. Una pregunta pulsada va derecho a su diagnóstico: es más
// barata, más rápida y no se puede malinterpretar. El texto libre sigue
// estando, y cuando se usa **el asesor muestra lo que entendió antes de
// ejecutar**.
//
// ---------------------------------------------------------------------
// LO QUE LA PANTALLA TIENE QUE DISTINGUIR, Y DISTINGUE
// ---------------------------------------------------------------------
//
//   1. **El hallazgo lo escribió el código** —es la lectura del
//      diagnóstico— y **el «por qué» y la «acción» los escribió la IA**.
//      Van separados y rotulados: son dos clases de afirmación.
//   2. **Las cifras del texto que no se pudieron verificar** contra los
//      datos salen marcadas. La respuesta no se esconde: se muestra con
//      su advertencia, porque borrar media frase deja algo
//      incomprensible.
//   3. **Los supuestos van a la vista**, no detrás de un ícono.
//   4. **«Ver de dónde sale»** lleva a la pantalla donde está el mismo
//      número, que es la única forma de que alguien pueda no creerle al
//      asesor y comprobarlo.
// ---------------------------------------------------------------------

const ORDEN_CATEGORIAS: CategoriaPregunta[] = [
  "ventas",
  "rentabilidad",
  "inventario",
  "clientes",
  "simulacion",
  "mercadeo",
];

interface Turno {
  pregunta: string;
  respuesta?: RespuestaAsesor;
  error?: string;
}

function Bloque({ bloque, onIr }: { bloque: BloqueRespuesta; onIr: (a: string) => void }) {
  if (bloque.tipo === "texto" || !bloque.filas || bloque.filas.length === 0) {
    return (
      <div className="rounded-lg border border-black/5 bg-background/60 p-3">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          {bloque.titulo}
        </p>
        <p className="mt-1 text-sm text-text">{bloque.valor}</p>
      </div>
    );
  }
  // Las columnas salen de la primera fila: los diagnósticos devuelven
  // filas homogéneas, y una tabla que declare sus columnas a mano se
  // desincroniza el día que el diagnóstico agrega una.
  const columnas = Object.keys(bloque.filas[0]).slice(0, 5);
  return (
    <div className="rounded-lg border border-black/5 bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          {bloque.titulo}
        </p>
        {bloque.pantalla && (
          <button
            type="button"
            className="text-xs text-primary underline"
            onClick={() => onIr(bloque.pantalla as string)}
          >
            Ver de dónde sale
          </button>
        )}
      </div>
      <div className="mt-2 overflow-x-auto">
        <Table
          columns={columnas.map((c) => ({
            key: c,
            header: c,
            render: (f: Record<string, unknown>) => {
              const v = f[c];
              if (v === null || v === undefined) return "—";
              if (typeof v === "object") return JSON.stringify(v).slice(0, 40);
              return String(v);
            },
          }))}
          data={bloque.filas.slice(0, 12)}
          rowKey={(f) => JSON.stringify(f).slice(0, 80)}
          emptyMessage="Sin filas."
        />
      </div>
      {bloque.filas.length > 12 && (
        <p className="mt-1 text-xs text-text-muted">
          Se muestran 12 de {bloque.filas.length}. La lista completa está en la pantalla.
        </p>
      )}
    </div>
  );
}

export function PanelAsesor({
  abierto,
  preguntaInicial,
  onCerrar,
}: {
  abierto: boolean;
  /**
   * El código de una pregunta del catálogo, para dejarla hecha al abrir.
   *
   * La manda el botón «Preguntarle al asesor» del resumen de la mañana:
   * sin esto, el botón abría el panel y la persona tenía que buscar la
   * misma pregunta a mano, que es exactamente lo que el resumen venía a
   * evitar.
   */
  preguntaInicial?: string | null;
  onCerrar: () => void;
}) {
  const ubicacion = useLocation();
  const navigate = useNavigate();
  // LA ZONA DE LA CLÍNICA, para fechar «se mide el …» en su reloj
  // (D-010).
  const { zonaHoraria } = useAuth();
  const [catalogo, setCatalogo] = useState<PreguntaDelCatalogo[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [texto, setTexto] = useState("");
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pensando, setPensando] = useState(false);
  const [interpretacion, setInterpretacion] = useState<Interpretacion | null>(null);
  const [conversacionId, setConversacionId] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!abierto) return;
    campo.current?.focus();
    asesorApi
      .preguntas()
      .then((r) => {
        setCatalogo(r.preguntas);
        // LA PREGUNTA QUE VINO DEL BOTÓN, ya hecha. Se dispara acá y no
        // en otro efecto porque necesita el catálogo: el código viene
        // del resumen y el TEXTO —lo que se muestra como pregunta— vive
        // en el catálogo.
        if (preguntaInicial) {
          const p = r.preguntas.find((x) => x.codigo === preguntaInicial);
          if (p) void preguntarDelCatalogo({ codigo: p.codigo, texto: p.texto, parametros: p.parametros });
        }
      })
      .catch(() => setCatalogo([]));
    // `preguntarDelCatalogo` se declara más abajo y no cambia entre
    // renders de interés; incluirla acá obligaría a envolverla en
    // `useCallback` para nada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, preguntaInicial]);

  // LAS DEL CONTEXTO PRIMERO: en Inventario, «¿qué tengo que pedir?»
  // antes que «¿cuál es mi punto de equilibrio?».
  const delContexto = useMemo(
    () => catalogo.filter((p) => p.contexto && ubicacion.pathname.startsWith(p.contexto)),
    [catalogo, ubicacion.pathname]
  );

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return catalogo;
    return catalogo.filter(
      (p) => p.texto.toLowerCase().includes(q) || ETIQUETA_CATEGORIA[p.categoria].toLowerCase().includes(q)
    );
  }, [catalogo, busqueda]);

  async function preguntarDelCatalogo(p: { codigo: string; texto: string; parametros?: Record<string, unknown> }) {
    if (pensando) return;
    setInterpretacion(null);
    setTurnos((t) => [...t, { pregunta: p.texto }]);
    setPensando(true);
    try {
      const r = await asesorApi.preguntar({
        codigo: p.codigo,
        parametros: p.parametros ?? {},
        conversacionId,
        ruta: ubicacion.pathname,
      });
      setConversacionId(r.conversacionId);
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, respuesta: r } : x)));
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo responder.";
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: mensaje } : x)));
    } finally {
      setPensando(false);
    }
  }

  /** Texto libre: PRIMERO se muestra lo que entendió. */
  async function interpretarTexto() {
    const q = texto.trim();
    if (q.length < 4 || pensando) return;
    setPensando(true);
    try {
      const r = await asesorApi.interpretar(q, ubicacion.pathname);
      setInterpretacion(r);
      if (r.codigo === null) {
        setTurnos((t) => [
          ...t,
          {
            pregunta: q,
            error:
              "Eso todavía no está entre las preguntas que puedo contestar. Queda registrado: " +
              "lo que la gente pregunta y el asesor no cubre es lo primero que se agrega.",
          },
        ]);
        setTexto("");
        setInterpretacion(null);
      }
    } catch (err) {
      setTurnos((t) => [
        ...t,
        { pregunta: q, error: err instanceof Error ? err.message : "No se pudo interpretar." },
      ]);
    } finally {
      setPensando(false);
    }
  }

  // ------------------------------------------------------------------
  // EL BOTÓN DE ACCIÓN DA RESPUESTA, Y UNA SOLA VEZ — defecto del
  // 2026-11-30.
  //
  // Lo que pasaba: al apretarlo no aparecía NADA. El resultado se
  // agregaba como un turno nuevo al final de la conversación —fuera de
  // la vista, sin aviso y sin desplazamiento—, así que Miguel apretó
  // tres veces y quedaron tres iniciativas idénticas con sus tres
  // campañas.
  //
  // Ahora el estado vive JUNTO A LA ACCIÓN que lo produjo: «Creando…»
  // mientras trabaja, la confirmación debajo del botón cuando termina, y
  // el botón en «Ejecutada ✓» sin poder volver a apretarse. El
  // duplicado, además, lo frena el backend: la misma acción sobre la
  // misma respuesta devuelve la que ya existe.
  // ------------------------------------------------------------------
  const [estadoAccion, setEstadoAccion] = useState<
    Record<string, { estado: "creando" | "hecha" | "error"; resultado?: ResultadoAccion; error?: string }>
  >({});

  const claveAccion = (turnoIdx: number, accion: string) => `${turnoIdx}:${accion}`;

  async function ejecutar(
    turno: Turno,
    turnoIdx: number,
    accion: { accion: string; etiqueta: string; lista: number },
    forzar = false
  ) {
    const r = turno.respuesta;
    if (!r) return;
    const clave = claveAccion(turnoIdx, accion.accion);
    const filas = r.bloques.find((b) => b.filas && b.filas.length > 0)?.filas ?? [];
    setEstadoAccion((e) => ({ ...e, [clave]: { estado: "creando" } }));
    try {
      const resultado = await asesorApi.accion({
        accion: accion.accion,
        confirmado: true,
        mensajeId: r.mensajeId,
        titulo: turno.pregunta,
        lista: filas,
        metrica: r.medicion?.metrica ?? null,
        horizonteDias: (r.medicion?.horizonteDias as 30 | 60 | 90) ?? 30,
        forzar,
      });
      setEstadoAccion((e) => ({
        ...e,
        [clave]: {
          // CON `requiereConfirmacion` NO QUEDA EJECUTADA: el botón
          // vuelve a estar disponible, y al lado aparece la pregunta.
          estado: resultado.requiereConfirmacion ? "error" : "hecha",
          resultado,
          error: resultado.requiereConfirmacion ? resultado.descripcion : undefined,
        },
      }));
      // TODA VISTA ABIERTA SE ACTUALIZA: Iniciativas, sus tarjetas y las
      // campañas del CRM. Sin esto había que recargar con F5 para ver la
      // iniciativa que uno acababa de crear.
      if (!resultado.requiereConfirmacion) avisarIniciativasCambiaron();
    } catch (err) {
      setEstadoAccion((e) => ({
        ...e,
        [clave]: {
          estado: "error",
          error: err instanceof Error ? err.message : "No se pudo ejecutar la acción.",
        },
      }));
    }
  }

  return (
    <PanelLateral
      abierto={abierto}
      titulo="Asesor de gestión"
      subtitulo="Cómo va su clínica, con sus propios datos."
      etiqueta="el asesor"
      ancho="medio"
      onCerrar={onCerrar}
    >
      <div className="flex h-full min-h-0 flex-col">

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {turnos.length === 0 && (
          <div className="space-y-4">
            {delContexto.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                  De esta pantalla
                </p>
                <div className="space-y-1">
                  {delContexto.map((p) => (
                    <button
                      key={p.id}
                      className="block w-full rounded-lg border border-black/5 bg-background/60 px-3 py-2 text-left text-sm text-text hover:border-primary"
                      onClick={() => preguntarDelCatalogo(p)}
                    >
                      {p.texto}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <Input
              label="Buscar una pregunta"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="margen, inventario, clientes…"
            />

            {ORDEN_CATEGORIAS.map((cat) => {
              const delGrupo = filtradas.filter((p) => p.categoria === cat);
              if (delGrupo.length === 0) return null;
              return (
                <div key={cat}>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                    {ETIQUETA_CATEGORIA[cat]}
                  </p>
                  <div className="space-y-1">
                    {delGrupo.map((p) => (
                      <button
                        key={p.id}
                        className="block w-full rounded-lg px-3 py-2 text-left text-sm text-text hover:bg-black/5"
                        onClick={() => preguntarDelCatalogo(p)}
                      >
                        {p.favorita && "★ "}
                        {p.texto}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}

            {catalogo.length === 0 && (
              <p className="text-sm text-text-muted">
                No hay preguntas disponibles para su rol. Las financieras las ve la dirección.
              </p>
            )}
          </div>
        )}

        {turnos.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="rounded-lg bg-background px-3 py-2 text-sm font-medium text-text">
              {t.pregunta}
            </p>
            {t.error && <p className="text-sm text-error">{t.error}</p>}

            {t.respuesta && (
              <div className="space-y-3">
                {/* 1. EL HALLAZGO: lo calculó el código. */}
                <div className="rounded-lg border-l-4 border-primary bg-background/60 p-3">
                  <p className="text-sm text-text">{t.respuesta.hallazgo}</p>
                </div>

                {/* 2 y 3. EL POR QUÉ Y LA ACCIÓN: los escribió la IA, y
                    la pantalla lo dice. */}
                {(t.respuesta.porQue || t.respuesta.accion) && (
                  <div className="space-y-2 rounded-lg border border-black/5 p-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                      Lectura de la IA
                    </p>
                    {t.respuesta.porQue && (
                      <p className="text-sm text-text">{t.respuesta.porQue}</p>
                    )}
                    {t.respuesta.accion && (
                      <p className="text-sm text-text">
                        <strong>Qué hacer: </strong>
                        {t.respuesta.accion}
                      </p>
                    )}
                    {t.respuesta.cifrasNoVerificadas.length > 0 && (
                      <p className="rounded bg-warning/10 p-2 text-xs text-text">
                        <strong>Ojo con estas cifras:</strong>{" "}
                        {t.respuesta.cifrasNoVerificadas.join(", ")}. No se encontraron en los datos
                        del diagnóstico, así que no las tome como medidas.
                      </p>
                    )}
                  </div>
                )}

                {/* 4. LA LISTA. */}
                {t.respuesta.bloques.map((b, j) => (
                  <Bloque
                    key={j}
                    bloque={b}
                    onIr={(a) => {
                      navigate(a);
                      onCerrar();
                    }}
                  />
                ))}

                {/* 5. LA MEDICIÓN y las acciones. */}
                {t.respuesta.acciones.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-black/5 p-3">
                    {t.respuesta.medicion && (
                      <p className="text-xs text-text-muted">
                        Si ejecuta esto, queda como iniciativa y a los{" "}
                        {t.respuesta.medicion.horizonteDias} días se mide
                        «{t.respuesta.medicion.metrica}».
                      </p>
                    )}
                    {t.respuesta.acciones.map((a) => {
                      const est = estadoAccion[claveAccion(i, a.accion)];
                      const hecha = est?.estado === "hecha";
                      const creando = est?.estado === "creando";
                      return (
                        <div key={a.accion} className="space-y-2">
                          <Button
                            size="sm"
                            variant={hecha ? "secondary" : "primary"}
                            disabled={creando || hecha}
                            onClick={() => void ejecutar(t, i, a)}
                          >
                            {hecha
                              ? "Ejecutada ✓"
                              : creando
                                ? "Creando…"
                                : `${a.etiqueta} (${a.lista})`}
                          </Button>

                          {/* LA CONFIRMACIÓN, EN LA MISMA RESPUESTA. Lo
                              que hay que leer después de apretar está
                              debajo del botón que se apretó, no en otro
                              lugar de la conversación. */}
                          {hecha && est?.resultado && (
                            <div className="rounded-lg bg-success/15 px-3 py-2 text-xs">
                              <p className="font-medium text-text-primary">
                                {est.resultado.yaEstaba
                                  ? "Ya estaba hecha: no se creó nada nuevo."
                                  : `Listo: ${est.resultado.descripcion}`}
                              </p>
                              {est.resultado.venceEn && (
                                <p className="mt-0.5 text-text-secondary">
                                  Queda como iniciativa; se mide el{" "}
                                  {formatearFechaCorta(est.resultado.venceEn, zonaHoraria)}.
                                </p>
                              )}
                              <div className="mt-1 flex flex-wrap gap-3">
                                {est.resultado.pantalla && (
                                  <Link
                                    to={est.resultado.pantalla}
                                    className="text-primary underline"
                                    onClick={onCerrar}
                                  >
                                    {est.resultado.destinoTabla === "crm_campanas"
                                      ? "Ver la campaña"
                                      : "Ver lo creado"}
                                  </Link>
                                )}
                                {est.resultado.iniciativaId && (
                                  <Link
                                    to="/admin/iniciativas"
                                    className="text-primary underline"
                                    onClick={onCerrar}
                                  >
                                    Ver la iniciativa
                                  </Link>
                                )}
                              </div>
                            </div>
                          )}

                          {/* LA PREGUNTA DE «YA HAY UNA IGUAL», con su
                              botón: no se bloquea, se pregunta. */}
                          {est?.estado === "error" && est.error && (
                            <div className="rounded-lg bg-warning/15 px-3 py-2 text-xs">
                              <p className="text-text-primary">{est.error}</p>
                              {est.resultado?.requiereConfirmacion && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void ejecutar(t, i, a, true)}
                                  >
                                    Crear otra de todos modos
                                  </Button>
                                  <Link
                                    to="/admin/iniciativas"
                                    className="self-center text-primary underline"
                                    onClick={onCerrar}
                                  >
                                    Ver la que ya existe
                                  </Link>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {t.respuesta.glosario && (
                  <p className="text-xs text-text-muted">
                    <strong>{t.respuesta.glosario.termino}:</strong>{" "}
                    {t.respuesta.glosario.explicacion}
                  </p>
                )}

                {t.respuesta.supuestos.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-xs text-text-muted">
                    {t.respuesta.supuestos.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {t.respuesta.pantallas.map((p) => (
                    <Button
                      key={p}
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        navigate(p);
                        onCerrar();
                      }}
                    >
                      Ver de dónde sale
                    </Button>
                  ))}
                  <button
                    type="button"
                    className="text-xs text-text-muted hover:underline"
                    onClick={() => asesorApi.valorar(t.respuesta!.mensajeId, 1).catch(() => {})}
                  >
                    Sirvió
                  </button>
                  <button
                    type="button"
                    className="text-xs text-text-muted hover:underline"
                    onClick={() => asesorApi.valorar(t.respuesta!.mensajeId, -1).catch(() => {})}
                  >
                    No sirvió
                  </button>
                </div>

                {t.respuesta.siguientes.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                      Y después
                    </p>
                    {t.respuesta.siguientes.map((s) => (
                      <button
                        key={s.codigo}
                        className="block w-full rounded-lg border border-black/5 px-3 py-2 text-left text-sm text-text hover:border-primary"
                        onClick={() => preguntarDelCatalogo(s)}
                      >
                        {s.texto}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {pensando && <p className="text-sm text-text-muted">Calculando…</p>}

        {/* LO QUE ENTENDIÓ, ANTES DE EJECUTAR (§7). */}
        {interpretacion?.codigo && (
          <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
            <p className="text-sm text-text">
              Entendí: <strong>{interpretacion.texto}</strong>
              {interpretacion.parametros.periodo
                ? ` (período: ${String(interpretacion.parametros.periodo).replace("_", " ")})`
                : ""}
              . ¿Es eso?
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  const i = interpretacion;
                  setInterpretacion(null);
                  setTexto("");
                  void preguntarDelCatalogo({
                    codigo: i.codigo as string,
                    texto: i.texto as string,
                    parametros: i.parametros,
                  });
                }}
              >
                Sí, dale
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setInterpretacion(null)}>
                No era eso
              </Button>
            </div>
            {interpretacion.confianza === "baja" && (
              <p className="text-xs text-text-muted">
                No estoy seguro de haber entendido: revise el período y la línea antes de seguir.
              </p>
            )}
          </div>
        )}
      </div>

      <footer className="space-y-2 border-t border-black/5 p-3">
        <div className="flex gap-2">
          <input
            ref={campo}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void interpretarTexto();
            }}
            placeholder="O escriba su pregunta…"
            className="flex-1 rounded-lg border border-black/10 px-3 py-2 text-sm"
            aria-label="Escriba su pregunta"
          />
          <Button size="sm" onClick={() => void interpretarTexto()} disabled={pensando}>
            Preguntar
          </Button>
        </div>
        <p className="text-xs text-text-muted">
          Las cifras las calcula el sistema, no la IA. La IA explica y recomienda, y cada respuesta
          dice en qué pantalla está el mismo número.
        </p>
        {turnos.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setTurnos([]);
              setConversacionId(null);
            }}
          >
            Empezar de nuevo
          </Button>
        )}
      </footer>
      </div>
    </PanelLateral>
  );
}
