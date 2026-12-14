import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Input, Modal, Select, useToast } from "../../components/ui";
import {
  ConfigDeReservas,
  FranjaDeReserva,
  PanelDeReservas,
  ServicioDeReserva,
  SolicitudEnBandeja,
  appClienteReservasApi,
} from "../../lib/appClienteApi";

// ---------------------------------------------------------------------
// RESERVAS EN LÍNEA Y LA BANDEJA — fase 3, punto 4.
//
// Dos cosas en una pantalla, y en este orden: primero lo que hay que
// contestar HOY (la bandeja) y después la configuración, que se toca
// una vez y no se vuelve a mirar. Al revés, la recepcionista tendría
// que pasar por encima de siete campos cada vez que entra a confirmar
// una hora.
//
// ---------------------------------------------------------------------
// «ABRIR LA AGENDA» NO ES UN INTERRUPTOR
// ---------------------------------------------------------------------
//
// Encender las reservas no alcanza: hace falta decir QUÉ se reserva,
// CON QUIÉN y EN QUÉ FRANJAS. Sin las tres cosas la app no ofrece
// ninguna hora, y eso es deliberado —está explicado en la migración—.
// La pantalla lo dice en vez de dejar que la clínica lo descubra
// mirando una app vacía.
// ---------------------------------------------------------------------

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function Fecha({ iso }: { iso: string }) {
  const [a, m, d] = iso.split("-");
  const f = new Date(`${iso}T12:00:00Z`);
  return (
    <span>
      {DIAS[f.getUTCDay()]} {Number(d)}/{Number(m)}/{a}
    </span>
  );
}

/** Cuánto le queda a una retención, en palabras. */
function cuantoLeQueda(hasta: string): string {
  const min = Math.round((new Date(hasta).getTime() - Date.now()) / 60000);
  if (min <= 0) return "vencida";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function AppClienteReservas() {
  const toast = useToast();
  const [panel, setPanel] = useState<PanelDeReservas | null>(null);
  const [solicitudes, setSolicitudes] = useState<SolicitudEnBandeja[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aContestar, setAContestar] = useState<{
    s: SolicitudEnBandeja;
    accion: "rechazar" | "proponer";
  } | null>(null);
  const [motivo, setMotivo] = useState("");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [nuevoTipo, setNuevoTipo] = useState("");
  const [nuevaEtiqueta, setNuevaEtiqueta] = useState("");

  const cargar = useCallback(async () => {
    try {
      const [p, s] = [
        await appClienteReservasApi.panel(),
        await appClienteReservasApi.solicitudes(),
      ];
      setPanel(p);
      setSolicitudes(s.solicitudes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cargar.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function guardarConfig(cambio: Partial<ConfigDeReservas>) {
    if (!panel) return;
    setOcupado(true);
    try {
      const r = await appClienteReservasApi.guardar(cambio);
      setPanel({ ...panel, configuracion: r.configuracion });
      toast.exito("Guardado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  }

  async function contestar(id: string, accion: "confirmar" | "rechazar" | "proponer") {
    setOcupado(true);
    try {
      await appClienteReservasApi.contestar(id, accion, {
        motivo: motivo.trim() || null,
        fecha,
        hora,
        nota: motivo.trim() || null,
      });
      toast.exito(
        accion === "confirmar"
          ? "Confirmada. Le avisamos al cliente."
          : accion === "proponer"
            ? "Le propusimos la otra hora."
            : "Le avisamos que no se pudo."
      );
      setAContestar(null);
      setMotivo("");
      setFecha("");
      setHora("");
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo contestar.");
    } finally {
      setOcupado(false);
    }
  }

  async function agregarServicio() {
    if (!nuevoTipo || !nuevaEtiqueta.trim()) return;
    setOcupado(true);
    try {
      await appClienteReservasApi.agregarServicio({
        tipoCitaId: nuevoTipo,
        etiqueta: nuevaEtiqueta.trim(),
      });
      setNuevoTipo("");
      setNuevaEtiqueta("");
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo agregar.");
    } finally {
      setOcupado(false);
    }
  }

  if (!panel) return null;
  const cfg = panel.configuracion;
  const sinFranjas = panel.servicios.filter(
    (s) => s.activo && (s.franjas ?? []).length === 0
  );
  const sinMedicos = panel.servicios.filter((s) => s.activo && (s.medicos ?? []).length === 0);

  return (
    <div className="space-y-6">
      {/* --- LA BANDEJA, PRIMERO --- */}
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-primary">Citas pedidas desde la app</h2>
            <p className="mt-1 text-sm text-text-muted">
              La hora les queda guardada mientras ustedes contestan. Si nadie contesta, se suelta
              sola y al cliente se le avisa.
            </p>
          </div>
          {solicitudes.length > 0 && <Badge variant="warning">{solicitudes.length}</Badge>}
        </div>

        {solicitudes.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">No hay nada pendiente de contestar.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {solicitudes.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold">
                    {s.paciente} · {s.servicio ?? "Consulta"}
                  </span>
                  <span className="text-xs text-text-muted">
                    <Fecha iso={s.fecha} /> a las {s.hora} · {s.duracionMinutos} min
                    {s.medico ? ` · ${s.medico}` : ""} · {s.cliente}
                  </span>
                  {s.notaCliente && (
                    <span className="text-xs italic text-text-muted">«{s.notaCliente}»</span>
                  )}
                  {s.estado === "retenida" && (
                    <span className="text-xs font-semibold text-warning">
                      La hora se suelta en {cuantoLeQueda(s.retenerHasta)}
                    </span>
                  )}
                  {s.estado === "otra_hora" && (
                    <span className="text-xs text-text-muted">
                      Ya le propusieron otra hora; está esperando que conteste.
                    </span>
                  )}
                </div>
                {s.estado === "retenida" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={ocupado}
                      onClick={() => void contestar(s.id, "confirmar")}
                    >
                      Confirmar
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={ocupado}
                      onClick={() => {
                        setAContestar({ s, accion: "proponer" });
                        setFecha(s.fecha);
                        setHora(s.hora);
                      }}
                    >
                      Proponer otra hora
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={ocupado}
                      onClick={() => setAContestar({ s, accion: "rechazar" })}
                    >
                      No se puede
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* --- LA CONFIGURACIÓN --- */}
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <h2 className="text-lg font-bold text-primary">Reservas en línea</h2>
        <p className="mt-1 text-sm text-text-muted">
          Qué pueden pedir sus clientes desde la app, con quién y en qué horas.
        </p>

        <label className="mt-4 flex items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            checked={cfg.activo}
            disabled={ocupado}
            onChange={(e) => void guardarConfig({ activo: e.target.checked })}
          />
          Recibir citas desde la app
        </label>

        {cfg.activo && (sinMedicos.length > 0 || sinFranjas.length > 0) && (
          <div className="mt-3 rounded-xl bg-warning/10 p-3 text-sm">
            {/* LO QUE FALTA, DICHO ACÁ. Sin médicos o sin franjas, la
                app no ofrece ninguna hora — y la clínica no tendría
                cómo saber por qué. */}
            <strong>Todavía no se ofrece ninguna hora.</strong>
            {sinMedicos.length > 0 && (
              <div>Sin profesionales: {sinMedicos.map((s) => s.etiqueta).join(", ")}.</div>
            )}
            {sinFranjas.length > 0 && (
              <div>Sin franjas abiertas: {sinFranjas.map((s) => s.etiqueta).join(", ")}.</div>
            )}
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Select
            label="Cómo se confirman"
            value={cfg.modo}
            disabled={ocupado}
            options={[
              { value: "solicitud", label: "Las confirma recepción" },
              { value: "automatica", label: "Quedan agendadas solas" },
            ]}
            onChange={(e) =>
              void guardarConfig({ modo: e.target.value as "automatica" | "solicitud" })
            }
          />
          <Input
            label="Antelación mínima (horas)"
            type="number"
            defaultValue={cfg.antelacionMinimaHoras}
            disabled={ocupado}
            onBlur={(e) => void guardarConfig({ antelacionMinimaHoras: Number(e.target.value) })}
          />
          <Input
            label="Hasta cuántos días adelante"
            type="number"
            defaultValue={cfg.diasAFuturo}
            disabled={ocupado}
            onBlur={(e) => void guardarConfig({ diasAFuturo: Number(e.target.value) })}
          />
          <Input
            label="Pueden cancelar hasta (horas antes)"
            type="number"
            defaultValue={cfg.ventanaCancelacionHoras}
            disabled={ocupado}
            onBlur={(e) => void guardarConfig({ ventanaCancelacionHoras: Number(e.target.value) })}
          />
          <div>
            <Input
              label="Se les guarda la hora (minutos)"
              type="number"
              defaultValue={cfg.retencionMinutos}
              disabled={ocupado || cfg.modo === "automatica"}
              onBlur={(e) => void guardarConfig({ retencionMinutos: Number(e.target.value) })}
            />
            {/* EL TEXTO DICE CÓMO SE CUENTA. Sin esto, 240 minutos se lee
                como «cuatro horas de reloj», y una solicitud de las 22:00
                parecería vencer a las 02:00 — que es justamente lo que
                hacía antes del 14 de diciembre y por lo que a los clientes
                se les cancelaba sola la reserva de madrugada. */}
            <p className="mt-1 text-xs text-text-muted">
              El tiempo se cuenta <strong>en horario de atención</strong>: salta las noches, los
              días que la clínica no abre y los feriados. Una solicitud de las 10 de la noche
              empieza a contar cuando la clínica abre.
            </p>
          </div>
          <Input
            label="Citas pendientes por cliente"
            type="number"
            defaultValue={cfg.maxPendientesPorCliente}
            disabled={ocupado}
            onBlur={(e) => void guardarConfig({ maxPendientesPorCliente: Number(e.target.value) })}
          />
        </div>
      </div>

      {/* --- LOS SERVICIOS --- */}
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <h2 className="text-lg font-bold text-primary">Qué se puede pedir</h2>
        <p className="mt-1 text-sm text-text-muted">
          Sale de sus tipos de cita. El nombre de acá es el que ve el cliente, que puede ser otro.
        </p>

        <div className="mt-4 space-y-4">
          {panel.servicios
            .filter((s) => s.activo)
            .map((s) => (
              <ServicioEditable
                key={s.id}
                servicio={s}
                medicos={panel.medicos}
                ocupado={ocupado}
                alCambiar={() => void cargar()}
              />
            ))}
        </div>

        {panel.tiposDisponibles.length > 0 && (
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-black/5 pt-4">
            <Select
              label="Agregar un tipo de cita"
              value={nuevoTipo}
              options={[
                { value: "", label: "Elija uno…" },
                ...panel.tiposDisponibles.map((t) => ({
                  value: t.id,
                  label: `${t.nombre} (${t.duracion_minutos} min)`,
                })),
              ]}
              onChange={(e) => {
                setNuevoTipo(e.target.value);
                const t = panel.tiposDisponibles.find((x) => x.id === e.target.value);
                if (t && !nuevaEtiqueta) setNuevaEtiqueta(t.nombre);
              }}
            />
            <Input
              label="Cómo lo ve el cliente"
              value={nuevaEtiqueta}
              onChange={(e) => setNuevaEtiqueta(e.target.value)}
            />
            <Button disabled={ocupado || !nuevoTipo} onClick={() => void agregarServicio()}>
              Agregar
            </Button>
          </div>
        )}
      </div>

      <Modal
        open={aContestar !== null}
        onClose={() => setAContestar(null)}
        title={
          aContestar?.accion === "proponer" ? "Proponer otra hora" : "No se puede dar esa hora"
        }
      >
        {aContestar && (
          <div className="space-y-4">
            <p className="text-sm">
              {aContestar.s.paciente} · <Fecha iso={aContestar.s.fecha} /> a las {aContestar.s.hora}
            </p>
            {aContestar.accion === "proponer" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Día"
                  type="date"
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                />
                <Input
                  label="Hora"
                  type="time"
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                />
              </div>
            )}
            <Input
              label={
                aContestar.accion === "proponer"
                  ? "Algo que quiera decirle (opcional)"
                  : "Por qué no se puede (se lo mandamos tal cual)"
              }
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            <div className="flex justify-end gap-3">
              <Button variant="ghost" onClick={() => setAContestar(null)} disabled={ocupado}>
                Volver
              </Button>
              <Button
                disabled={ocupado || (aContestar.accion === "proponer" && (!fecha || !hora))}
                onClick={() => void contestar(aContestar.s.id, aContestar.accion)}
              >
                {aContestar.accion === "proponer" ? "Proponérsela" : "Avisarle"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Un servicio con sus profesionales y sus franjas. */
function ServicioEditable({
  servicio,
  medicos,
  ocupado,
  alCambiar,
}: {
  servicio: ServicioDeReserva;
  medicos: Array<{ id: string; nombre: string }>;
  ocupado: boolean;
  alCambiar: () => void;
}) {
  const toast = useToast();
  const [franjas, setFranjas] = useState<FranjaDeReserva[]>(servicio.franjas ?? []);
  const [elegidos, setElegidos] = useState<string[]>((servicio.medicos ?? []).map((m) => m.id));
  const [guardando, setGuardando] = useState(false);
  // CERRADO POR OMISIÓN, y no es una preferencia estética: cuatro
  // servicios de lunes a viernes con mañana y tarde son cuarenta
  // desplegables, y la pantalla entera —incluidas las promociones, que
  // están debajo— quedaba fuera de la vista. Se abre el que se va a
  // tocar.
  const [abierto, setAbierto] = useState(false);

  async function guardar() {
    setGuardando(true);
    try {
      await appClienteReservasApi.guardarMedicos(servicio.id, elegidos);
      await appClienteReservasApi.guardarFranjas(servicio.id, franjas);
      toast.exito("Guardado.");
      alCambiar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  async function quitar() {
    setGuardando(true);
    try {
      await appClienteReservasApi.quitarServicio(servicio.id);
      alCambiar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="rounded-xl border border-black/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-sm font-semibold">{servicio.etiqueta}</span>
          <span className="ml-2 text-xs text-text-muted">
            {servicio.tipo_cita} · {servicio.duracion_efectiva} min
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => setAbierto(!abierto)}>
            {abierto ? "Cerrar" : "Editar"}
          </Button>
          <Button variant="ghost" disabled={ocupado || guardando} onClick={() => void quitar()}>
            Quitar de la app
          </Button>
        </div>
      </div>

      {/* EL RESUMEN CUANDO ESTÁ CERRADO: lo que hay que poder leer de
          un vistazo es si el servicio está ofreciéndose o no. */}
      {!abierto && (
        <div className="mt-1 text-xs text-text-muted">
          {elegidos.length === 0 || franjas.length === 0 ? (
            <span className="font-semibold text-warning">
              {elegidos.length === 0
                ? "Sin profesionales: no se ofrece ninguna hora."
                : "Sin franjas abiertas: no se ofrece ninguna hora."}
            </span>
          ) : (
            `${elegidos.length} profesional(es) · ${franjas.length} franja(s) abiertas`
          )}
        </div>
      )}

      {abierto && (
      <>
      <div className="mt-3">
        <span className="text-xs font-semibold text-text-muted">Quiénes lo atienden</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {medicos.map((m) => (
            <label key={m.id} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={elegidos.includes(m.id)}
                onChange={(e) =>
                  setElegidos(
                    e.target.checked
                      ? [...elegidos, m.id]
                      : elegidos.filter((x) => x !== m.id)
                  )
                }
              />
              {m.nombre}
            </label>
          ))}
        </div>
      </div>

      <div className="mt-3">
        <span className="text-xs font-semibold text-text-muted">
          Franjas abiertas en la app (sin ninguna, no se ofrece ninguna hora)
        </span>
        <div className="mt-1 space-y-2">
          {franjas.map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              {/* SELECTOR-CRUDO-JUSTIFICADO: los siete dias de la semana
                  son una lista fija y ORDENADA, y la franja se arma en
                  una fila junto a dos campos de hora. */}
              <select
                value={f.diaSemana}
                onChange={(e) =>
                  setFranjas(
                    franjas.map((x, j) =>
                      j === i ? { ...x, diaSemana: Number(e.target.value) } : x
                    )
                  )
                }
                className="rounded-lg border border-black/10 bg-background px-2 py-1.5 text-sm"
              >
                {DIAS.map((d, n) => (
                  <option key={n} value={n}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                value={f.desde.slice(0, 5)}
                onChange={(e) =>
                  setFranjas(franjas.map((x, j) => (j === i ? { ...x, desde: e.target.value } : x)))
                }
                className="rounded-lg border border-black/10 bg-background px-2 py-1.5 text-sm"
              />
              <span className="text-sm text-text-muted">a</span>
              <input
                type="time"
                value={f.hasta.slice(0, 5)}
                onChange={(e) =>
                  setFranjas(franjas.map((x, j) => (j === i ? { ...x, hasta: e.target.value } : x)))
                }
                className="rounded-lg border border-black/10 bg-background px-2 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setFranjas(franjas.filter((_, j) => j !== i))}
                className="text-sm font-semibold text-error"
              >
                Quitar
              </button>
            </div>
          ))}
          <Button
            variant="secondary"
            onClick={() =>
              setFranjas([
                ...franjas,
                { medicoId: null, diaSemana: 1, desde: "08:00", hasta: "12:00" },
              ])
            }
          >
            Agregar franja
          </Button>
        </div>
      </div>

      <div className="mt-3">
        <Button disabled={ocupado || guardando} onClick={() => void guardar()}>
          Guardar este servicio
        </Button>
      </div>
      </>
      )}
    </div>
  );
}
