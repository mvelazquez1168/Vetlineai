import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Input, Modal, Select, useToast } from "../../components/ui";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  PanelDeRetos,
  ParticipanteDelReto,
  RetoDeLaClinica,
  appClienteRetosApi,
} from "../../lib/appClienteApi";

// ---------------------------------------------------------------------
// COMPARTE Y GANA — prompt 17b, del lado de la clínica.
//
// ---------------------------------------------------------------------
// LA LISTA DE PARTICIPANTES EXISTE PARA DECIDIR A QUIÉN LLAMAR
// ---------------------------------------------------------------------
//
// Por eso viene ordenada por cercanía a la meta y no por nombre, y por
// eso el filtro que importa es «cerca de ganar»: a quien le faltan dos
// es a quien un mensaje le cambia la semana. Ordenarla alfabéticamente
// habría sido más prolijo y menos útil.
//
// ---------------------------------------------------------------------
// EL AVISO DE META IMPOSIBLE SE RECALCULA
// ---------------------------------------------------------------------
//
// Cada publicación suma una sola vez, así que una meta de 10 con cuatro
// promociones compartibles no la alcanza nadie. Y no es un error de
// quien lo creó: una promoción que vence a mitad de mes vuelve
// imposible una meta que al crearse era alcanzable. Por eso lo dice el
// servidor cada vez que se abre la pantalla, no una validación al
// guardar.
// ---------------------------------------------------------------------

const TONO: Record<string, "success" | "warning" | "neutral"> = {
  activo: "success",
  borrador: "neutral",
};

function fechaCorta(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-CR", {
    day: "numeric",
    month: "short",
  });
}

function Barra({ hecho, total }: { hecho: number; total: number }) {
  const pct = total === 0 ? 0 : Math.min(100, Math.round((hecho / total) * 100));
  return (
    <div className="h-2 w-28 overflow-hidden rounded-full bg-black/10">
      <div className="h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

const VACIO: Partial<RetoDeLaClinica> = {
  nombre: "",
  clase: "compartir",
  periodo: "mensual",
  meta: 5,
  publicaciones: "todas",
  premioTipo: "servicio",
  premioEtiqueta: "",
  topePorCliente: 1,
  diasParaCanjear: 60,
  participan: "todos",
  activo: false,
};

export function AppClienteRetos() {
  const toast = useToast();
  const [panel, setPanel] = useState<PanelDeRetos | null>(null);
  const [editando, setEditando] = useState<Partial<RetoDeLaClinica> | null>(null);
  const [detalle, setDetalle] = useState<{
    reto: RetoDeLaClinica;
    participantes: ParticipanteDelReto[];
    resumen: PanelDeRetos["retos"][number]["resumen"];
    resultadoDeAvisar: { lectura: string };
  } | null>(null);
  const [filtro, setFiltro] = useState("todos");
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setPanel(await appClienteRetosApi.panel());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar los retos.");
    }
  }, [toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function guardar() {
    if (!editando) return;
    setOcupado(true);
    try {
      if (editando.id) await appClienteRetosApi.actualizar(editando.id, editando);
      else await appClienteRetosApi.crear(editando);
      toast.exito("Reto guardado.");
      setEditando(null);
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrirDetalle(r: RetoDeLaClinica, f = filtro) {
    try {
      const d = await appClienteRetosApi.participantes(r.id, f);
      setDetalle(d);
      setFiltro(f);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar.");
    }
  }

  if (!panel) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-primary">Comparte y gana</h2>
            <p className="mt-1 text-sm text-text-muted">
              Sus clientes comparten las promociones y, al llegar a la meta del período, ganan un
              premio. Solo cuentan Instagram y WhatsApp.
            </p>
          </div>
          <Button onClick={() => setEditando({ ...VACIO })}>Nuevo reto</Button>
        </div>

        {/* INSTAGRAM, SI NO SE PUEDE, DICE POR QUÉ. Un reto de «siga a la
            clínica» que no funciona y no explica nada es peor que no
            ofrecerlo. */}
        {panel.instagram.porQueNoSePuede && (
          <div className="mt-3 rounded-xl bg-black/5 p-3 text-sm">
            <span className="font-semibold">El reto de seguir en Instagram está apagado.</span>{" "}
            {panel.instagram.porQueNoSePuede}
          </div>
        )}

        {panel.retos.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">Todavía no creó ningún reto.</p>
        ) : (
          <div className="mt-4 space-y-2">
            {panel.retos.map((r) => (
              <div key={r.id} className="rounded-xl border border-black/5 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{r.nombre}</span>
                      <Badge variant={TONO[r.activo ? "activo" : "borrador"]}>
                        {r.activo ? "Activo" : "Borrador"}
                      </Badge>
                      {r.clase === "seguir_instagram" && <Badge variant="info">Instagram</Badge>}
                    </div>
                    <span className="text-xs text-text-muted">
                      Comparta {r.meta} · {r.premioEtiqueta} · se reinicia el{" "}
                      {fechaCorta(r.resumen.seReinicia)}
                      {r.resumen.cupoRestante !== null &&
                        ` · quedan ${r.resumen.cupoRestante} premios`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => void abrirDetalle(r)}>
                      Ver participantes
                    </Button>
                    {/* SOLO SI HAY PATROCINADOR. Un «reporte para el
                        patrocinador» en un reto que la clínica paga de su
                        bolsillo es un botón que no lleva a nadie. */}
                    {r.premioPatrocinioId && (
                      <Button
                        variant="ghost"
                        onClick={async () => {
                          try {
                            const blob = await appClienteRetosApi.reportePatrocinador(r.id);
                            guardarComoArchivo(blob, "patrocinio.pdf");
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "No se pudo armar."
                            );
                          }
                        }}
                      >
                        Reporte del patrocinador
                      </Button>
                    )}
                    <Button variant="secondary" onClick={() => setEditando({ ...r })}>
                      Editar
                    </Button>
                  </div>
                </div>

                {r.resumen.metaImposible && (
                  <div className="mt-2 rounded-lg bg-warning/10 p-2 text-xs">
                    {r.resumen.metaImposible}
                  </div>
                )}

                <div className="mt-2 flex flex-wrap gap-4 text-xs text-text-muted">
                  <span>{r.resumen.participantes} participantes</span>
                  <span>{r.resumen.verificados} compartidos verificados</span>
                  <span>{r.resumen.visitas} visitas a los enlaces</span>
                  <span>
                    {r.resumen.premiosEmitidos} premios emitidos · {r.resumen.premiosCanjeados}{" "}
                    canjeados
                  </span>
                  <span>{r.resumen.clientesNuevos} clientes nuevos del período</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* --- EL EDITOR --- */}
      <Modal
        open={editando !== null}
        onClose={() => setEditando(null)}
        title={editando?.id ? "Editar el reto" : "Nuevo reto"}
      >
        {editando && (
          <div className="space-y-4">
            <Input
              label="Nombre"
              value={editando.nombre ?? ""}
              maxLength={80}
              placeholder="Reto de diciembre"
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="text-xs font-semibold">Se reinicia</label>
                <Select
                  value={editando.periodo ?? "mensual"}
                  options={[
                    { value: "semanal", label: "Cada semana" },
                    { value: "mensual", label: "Cada mes" },
                    { value: "trimestral", label: "Cada trimestre" },
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, periodo: e.target.value as never })
                  }
                />
              </div>
              <Input
                label="Desde"
                type="date"
                value={editando.desde?.slice(0, 10) ?? ""}
                onChange={(e) => setEditando({ ...editando, desde: e.target.value })}
              />
              <Input
                label="Hasta (opcional)"
                type="date"
                value={editando.hasta?.slice(0, 10) ?? ""}
                onChange={(e) => setEditando({ ...editando, hasta: e.target.value || null })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Meta (compartidos)"
                type="number"
                min={1}
                value={String(editando.meta ?? 5)}
                onChange={(e) => setEditando({ ...editando, meta: Number(e.target.value) })}
              />
              <Input
                label="Cupo de premios por período"
                type="number"
                min={1}
                value={editando.cupoPeriodo === null ? "" : String(editando.cupoPeriodo ?? "")}
                placeholder="Sin tope"
                onChange={(e) =>
                  setEditando({
                    ...editando,
                    cupoPeriodo: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
              <Input
                label="Días para canjear"
                type="number"
                min={1}
                value={String(editando.diasParaCanjear ?? 60)}
                onChange={(e) =>
                  setEditando({ ...editando, diasParaCanjear: Number(e.target.value) })
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">El premio</label>
                <Select
                  value={editando.premioTipo ?? "servicio"}
                  options={[
                    { value: "servicio", label: "Un servicio gratis" },
                    { value: "producto", label: "Un producto del inventario" },
                    { value: "descuento", label: "Un descuento" },
                    { value: "credito", label: "Crédito en colones" },
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, premioTipo: e.target.value as never })
                  }
                />
              </div>
              <Input
                label="Cómo se llama el premio"
                value={editando.premioEtiqueta ?? ""}
                maxLength={60}
                placeholder="Un baño y corte gratis"
                onChange={(e) => setEditando({ ...editando, premioEtiqueta: e.target.value })}
              />
            </div>

            {editando.premioTipo === "servicio" && (
              <div>
                <label className="text-xs font-semibold">Qué servicio se regala</label>
                <Select
                  value={editando.premioServicioId ?? ""}
                  options={[
                    { value: "", label: "Elija uno…" },
                    ...panel.servicios.map((s) => ({ value: s.id, label: s.nombre })),
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, premioServicioId: e.target.value || null })
                  }
                />
              </div>
            )}
            {editando.premioTipo === "producto" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold">Qué producto</label>
                  <Select
                    value={editando.premioProductoId ?? ""}
                    options={[
                      { value: "", label: "Elija uno…" },
                      ...panel.productos.map((p) => ({ value: p.id, label: p.nombre })),
                    ]}
                    onChange={(e) =>
                      setEditando({ ...editando, premioProductoId: e.target.value || null })
                    }
                  />
                </div>
                <Input
                  label="Unidades"
                  type="number"
                  min={1}
                  value={String(editando.premioUnidades ?? 1)}
                  onChange={(e) =>
                    setEditando({ ...editando, premioUnidades: Number(e.target.value) })
                  }
                />
                <div className="sm:col-span-3">
                  <label className="text-xs font-semibold">
                    ¿Lo aporta un patrocinador? (opcional)
                  </label>
                  <Select
                    value={editando.premioPatrocinioId ?? ""}
                    options={[
                      { value: "", label: "No: lo pone la clínica (gasto de mercadeo)" },
                      ...panel.patrocinios.map((p) => ({
                        value: p.id,
                        label: `${p.proveedor} · ${p.producto} · quedan ${
                          p.unidadesAportadas - p.unidadesUsadas
                        }`,
                      })),
                    ]}
                    onChange={(e) =>
                      setEditando({ ...editando, premioPatrocinioId: e.target.value || null })
                    }
                  />
                </div>
              </div>
            )}
            {editando.premioTipo === "descuento" && (
              <Input
                label="Porcentaje"
                type="number"
                min={1}
                max={100}
                value={String(editando.premioPorcentaje ?? "")}
                onChange={(e) =>
                  setEditando({ ...editando, premioPorcentaje: Number(e.target.value) })
                }
              />
            )}
            {editando.premioTipo === "credito" && (
              <Input
                label="Monto en colones"
                type="number"
                min={1}
                value={String(editando.premioMonto ?? "")}
                onChange={(e) => setEditando({ ...editando, premioMonto: Number(e.target.value) })}
              />
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">Qué publicaciones cuentan</label>
                <Select
                  value={editando.publicaciones ?? "todas"}
                  options={[
                    { value: "todas", label: "Todas las compartibles" },
                    { value: "lista", label: "Solo las que yo elija" },
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, publicaciones: e.target.value as never })
                  }
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Quién participa</label>
                <Select
                  value={editando.participan ?? "todos"}
                  options={[
                    { value: "todos", label: "Todos los clientes con la app" },
                    { value: "segmento", label: "Un segmento del CRM" },
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, participan: e.target.value as never })
                  }
                />
              </div>
            </div>

            {editando.publicaciones === "lista" && (
              <div className="rounded-xl border border-black/5 p-3">
                <span className="text-xs font-semibold">Las que suman</span>
                <div className="mt-2 flex flex-col gap-1">
                  {panel.compartibles.map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={(editando.banners ?? []).includes(b.id)}
                        onChange={(e) => {
                          const ya = editando.banners ?? [];
                          setEditando({
                            ...editando,
                            banners: e.target.checked
                              ? [...ya, b.id]
                              : ya.filter((x) => x !== b.id),
                          });
                        }}
                      />
                      {b.titulo}
                    </label>
                  ))}
                  {panel.compartibles.length === 0 && (
                    <span className="text-xs text-text-muted">
                      No hay ninguna promoción compartible. Márquelas como compartibles arriba, en
                      Promociones.
                    </span>
                  )}
                </div>
              </div>
            )}

            {editando.participan === "segmento" && (
              <div>
                <label className="text-xs font-semibold">Qué segmento</label>
                <Select
                  value={editando.segmentoId ?? ""}
                  options={[
                    { value: "", label: "Elija uno…" },
                    ...panel.segmentos.map((s) => ({ value: s.id, label: s.nombre })),
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, segmentoId: e.target.value || null })
                  }
                />
              </div>
            )}

            <div>
              <label className="text-xs font-semibold">Reglamento (lo ve el cliente)</label>
              <textarea
                value={editando.reglamentoTexto ?? ""}
                rows={3}
                onChange={(e) => setEditando({ ...editando, reglamentoTexto: e.target.value })}
                className="mt-1 w-full rounded-xl border border-black/10 p-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editando.activo === true}
                onChange={(e) => setEditando({ ...editando, activo: e.target.checked })}
              />
              Activo (mientras esté sin marcar, nadie lo ve)
            </label>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditando(null)}>
                Cancelar
              </Button>
              <Button disabled={ocupado} onClick={() => void guardar()}>
                Guardar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* --- LOS PARTICIPANTES --- */}
      <Modal open={detalle !== null} onClose={() => setDetalle(null)} title={detalle?.reto.nombre ?? "Participantes"}>
        {detalle && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-4 text-sm">
              <span>
                <strong>{detalle.resumen.premiosEmitidos}</strong> premios emitidos
              </span>
              <span>
                <strong>{detalle.resumen.premiosCanjeados}</strong> canjeados
              </span>
              {detalle.resumen.cupoRestante !== null && (
                <span>
                  <strong>{detalle.resumen.cupoRestante}</strong> de cupo
                </span>
              )}
            </div>
            {/* LA BARRA DEL CUPO, que el prompt pide con esas palabras.
                Dos tramos sobre el mismo riel: lo canjeado adentro de lo
                emitido, porque un premio canjeado TAMBIÉN está emitido y
                dibujarlos uno al lado del otro sumaría más que el cupo. */}
            {detalle.resumen.cupoRestante !== null && detalle.reto.cupoPeriodo !== null && (
              <div className="flex flex-col gap-1">
                <div className="relative h-3 w-full overflow-hidden rounded-full bg-black/10">
                  <div
                    className="absolute inset-y-0 left-0 bg-primary/40"
                    style={{
                      width: `${Math.min(
                        100,
                        (detalle.resumen.premiosEmitidos / detalle.reto.cupoPeriodo) * 100
                      )}%`,
                    }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-primary"
                    style={{
                      width: `${Math.min(
                        100,
                        (detalle.resumen.premiosCanjeados / detalle.reto.cupoPeriodo) * 100
                      )}%`,
                    }}
                  />
                </div>
                <span className="text-xs text-text-muted">
                  {detalle.resumen.premiosCanjeados} canjeados de{" "}
                  {detalle.resumen.premiosEmitidos} emitidos, sobre un cupo de{" "}
                  {detalle.reto.cupoPeriodo}
                </span>
              </div>
            )}
            <p className="text-sm text-text-muted">{detalle.resultadoDeAvisar.lectura}</p>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={filtro}
                options={[
                  { value: "todos", label: "Todos" },
                  { value: "cerca", label: "Cerca de ganar" },
                  { value: "ganaron", label: "Ganaron" },
                  { value: "sin_avance", label: "Sin avance" },
                ]}
                onChange={(e) => void abrirDetalle(detalle.reto, e.target.value)}
              />
              <Button
                onClick={async () => {
                  try {
                    const r = await appClienteRetosApi.crearIniciativa(
                      detalle.reto.id,
                      filtro === "todos" ? "cerca" : filtro
                    );
                    toast.exito(
                      r.yaExistia
                        ? "Ya había una iniciativa igual en curso."
                        : `Iniciativa creada con ${r.clientes} cliente(s).`
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "No se pudo crear.");
                  }
                }}
              >
                Crear iniciativa
              </Button>
            </div>

            {detalle.participantes.length === 0 ? (
              <p className="text-sm text-text-muted">Nadie todavía.</p>
            ) : (
              <div className="max-h-[320px] overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-text-muted">
                    <tr>
                      <th className="py-1">Cliente</th>
                      <th className="py-1">Progreso</th>
                      <th className="py-1">Esperando</th>
                      <th className="py-1">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.participantes.map((p) => (
                      <tr key={p.propietarioId} className="border-t border-black/5">
                        <td className="py-1.5">
                          <NombreDeCliente propietarioId={p.propietarioId} nombre={p.nombre} />
                        </td>
                        <td className="py-1.5">
                          <div className="flex items-center gap-2">
                            <Barra hecho={p.verificados} total={detalle.reto.meta} />
                            <span className="text-xs">
                              {p.verificados}/{detalle.reto.meta}
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5">{p.esperando || "—"}</td>
                        <td className="py-1.5">
                          {p.gano ? (
                            <Badge variant="success">Ganó</Badge>
                          ) : (
                            <span className="text-xs text-text-muted">Le faltan {p.faltan}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
