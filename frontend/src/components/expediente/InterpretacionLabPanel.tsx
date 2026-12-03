import { useEffect, useState } from "react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useToast } from "../ui";
import { expedienteApi, InterpretacionLab } from "../../lib/expedienteApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";
import { TextoMarkdown } from "../ui/TextoMarkdown";

// ---------------------------------------------------------------------
// ANALIZAR UN ESTUDIO CON IA — prompt 07e, §2.
//
// ES APOYO AL MÉDICO, y la pantalla lo dice de tres formas que no son un
// cartel:
//
//   1. NACE «SIN REVISAR» y se muestra marcada como generada por IA.
//   2. SOLO LO REVISADO se puede agregar a la evaluación de la atención
//      o publicarle al dueño. Los botones no existen antes de eso.
//   3. SE DICE QUÉ NO SE INTERPRETÓ Y POR QUÉ. Lo que no está en el
//      catálogo no va al modelo —no hay con qué compararlo ni nombre
//      estable que mostrarle—, y un análisis que calla la mitad del
//      informe sin avisar es peor que ninguno.
//
// LOS CUALITATIVOS Y LOS DE TEXTO SÍ VAN (§6 de los ajustes del
// 2026-11-30). Hasta ese día este comentario decía lo contrario, y era
// el defecto: un cultivo con su antibiograma y su Gram es un informe
// entero, y el panel respondía que no había nada que interpretar.
// Viajan como lo que son, sin número y sin rango inventado: lo que
// nadie midió no se compara con nada.
//
// SI NO HAY NADA QUE INTERPRETAR, se dice, y no se cobró la llamada.
// ---------------------------------------------------------------------

export interface InterpretacionLabPanelProps {
  estudioId: string;
  /** Para «Agregar a la evaluación», si hay una atención abierta. */
  onAgregarALaEvaluacion?: (texto: string) => void;
}

export function InterpretacionLabPanel({
  estudioId,
  onAgregarALaEvaluacion,
}: InterpretacionLabPanelProps) {
  const toast = useToast();
  const { esMedico } = useAuth();
  const { zonaHoraria } = useAuth();
  const [lista, setLista] = useState<InterpretacionLab[]>([]);
  const [cargando, setCargando] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");
  const [sinNadaQueInterpretar, setSinNadaQueInterpretar] = useState<{
    motivo: string;
    noInterpretados: Array<{ etiqueta: string; valor: string; motivo: string }>;
  } | null>(null);

  const cargar = () => {
    setCargando(true);
    expedienteApi
      .interpretaciones(estudioId)
      .then((r) => setLista(r.interpretaciones))
      .catch(() => setLista([]))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, [estudioId]);

  // Solo el rol médico pide, revisa y publica (07e, «Permisos»).
  if (!esMedico) return null;

  const analizar = async () => {
    setGenerando(true);
    setSinNadaQueInterpretar(null);
    try {
      const r = await expedienteApi.interpretarEstudio(estudioId);
      if (!r.interpretacion) {
        setSinNadaQueInterpretar({
          motivo: r.motivo ?? "No hay valores que interpretar.",
          noInterpretados: r.noInterpretados ?? [],
        });
        return;
      }
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGenerando(false);
    }
  };

  const guardarRevision = async (id: string) => {
    try {
      await expedienteApi.revisarInterpretacion(id, borrador);
      toast.exito("Interpretación revisada.");
      setEditando(null);
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const generarExplicacion = async (id: string) => {
    try {
      await expedienteApi.explicacionCliente(id);
      toast.exito("Explicación generada. Léala antes de publicarla.");
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const publicar = async (id: string) => {
    try {
      await expedienteApi.publicarExplicacion(id);
      toast.exito("Se le publicó al dueño.");
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-black/5 bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-text-primary">Interpretar con IA</p>
          <p className="text-xs text-text-muted">
            Apoyo al médico: considera la especie, la raza, la edad, la medicación activa, los
            estudios anteriores y los resultados descriptivos —un cultivo, una citología—, no solo
            los números. Nace sin revisar.
          </p>
        </div>
        <Button variant="secondary" onClick={analizar} disabled={generando}>
          {generando
            ? "Interpretando…"
            : lista.length > 0
              ? "Volver a interpretar"
              : "Interpretar con IA"}
        </Button>
      </div>

      {sinNadaQueInterpretar && (
        <div className="mt-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
          <p className="text-sm text-text-primary">{sinNadaQueInterpretar.motivo}</p>
          {sinNadaQueInterpretar.noInterpretados.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-text-muted">
              {sinNadaQueInterpretar.noInterpretados.map((n, i) => (
                <li key={i}>
                  <strong>{n.etiqueta}</strong> ({n.valor}): {n.motivo}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-text-muted">No se consumió crédito.</p>
        </div>
      )}

      {cargando && <p className="mt-3 text-sm text-text-muted">Cargando…</p>}

      {!cargando && lista.length === 0 && !sinNadaQueInterpretar && (
        <p className="mt-3 text-sm text-text-muted">
          Este estudio todavía no se interpretó.
        </p>
      )}

      <div className="mt-3 space-y-4">
        {lista.map((i) => {
          const revisada = !!i.revisada_en;
          const texto = i.texto_revisado ?? i.texto;
          return (
            <div key={i.id} className="rounded-lg border border-black/10 bg-surface p-3">
              <div className="flex flex-wrap items-center gap-2">
                {revisada ? (
                  <Badge variant="success">
                    Revisada por {i.revisada_por_nombre ?? "—"}
                  </Badge>
                ) : (
                  <Badge variant="warning" title="Generada por IA y sin revisar: no se puede citar ni publicar">
                    Sin revisar · generada por IA
                  </Badge>
                )}
                <span className="text-xs text-text-muted">
                  {formatearFechaCorta(i.pedida_en, zonaHoraria)} · {i.modelo} ·{" "}
                  {i.tokens_entrada + i.tokens_salida} tokens
                </span>
              </div>

              {i.no_interpretados.length > 0 && (
                <div className="mt-2 rounded border border-black/5 bg-background p-2">
                  <p className="text-xs font-semibold text-text-primary">
                    No se interpretaron {i.no_interpretados.length} resultado(s)
                  </p>
                  <ul className="mt-1 list-disc pl-5 text-xs text-text-muted">
                    {i.no_interpretados.map((n, j) => (
                      <li key={j}>
                        <strong>{n.etiqueta}</strong> ({n.valor}): {n.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {editando === i.id ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    className="w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
                    rows={14}
                    value={borrador}
                    onChange={(e) => setBorrador(e.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" onClick={() => setEditando(null)}>
                      Cancelar
                    </Button>
                    <Button onClick={() => guardarRevision(i.id)} disabled={!borrador.trim()}>
                      Guardar y marcar revisada
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {/* También la escribe la IA: mismo renderizador. */}
                  <div className="mt-2 text-sm text-text-primary">
                    <TextoMarkdown>{texto}</TextoMarkdown>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditando(i.id);
                        setBorrador(texto);
                      }}
                    >
                      {revisada ? "Editar" : "Revisar y editar"}
                    </Button>

                    {/* SOLO LO REVISADO SALE DEL EXPEDIENTE. Antes de
                        revisar, estos botones no existen: no es que
                        estén deshabilitados, es que la acción no
                        corresponde. */}
                    {revisada && onAgregarALaEvaluacion && (
                      <Button variant="ghost" onClick={() => onAgregarALaEvaluacion(texto)}>
                        Agregar a la evaluación
                      </Button>
                    )}
                    {revisada && !i.explicacion_cliente && (
                      <Button variant="ghost" onClick={() => generarExplicacion(i.id)}>
                        Explicación para el dueño
                      </Button>
                    )}
                  </div>

                  {i.explicacion_cliente && (
                    <div className="mt-3 rounded-lg border border-info/30 bg-info/5 p-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-text-muted">
                        Explicación para el dueño
                        {i.explicacion_publicada_en
                          ? ` · publicada el ${formatearFechaCorta(i.explicacion_publicada_en, zonaHoraria)}`
                          : " · sin publicar"}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-text-primary">
                        {i.explicacion_cliente}
                      </p>
                      {!i.explicacion_publicada_en && (
                        <div className="mt-2 flex justify-end gap-2">
                          <Button variant="ghost" onClick={() => generarExplicacion(i.id)}>
                            Generar de nuevo
                          </Button>
                          <Button onClick={() => publicar(i.id)}>Publicársela al dueño</Button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
