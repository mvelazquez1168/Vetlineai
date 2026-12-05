import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Input, Modal, useToast } from "../../components/ui";
import {
  ConfigDelAsistente,
  ConversacionEnBandeja,
  MensajeDeLaConversacion,
  appClienteAsistenteApi,
} from "../../lib/appClienteApi";

// ---------------------------------------------------------------------
// EL ASISTENTE — fase 4, punto 4, del lado de la clínica.
//
// ---------------------------------------------------------------------
// DOS COSAS Y NO TRES
// ---------------------------------------------------------------------
//
// El interruptor con sus límites, y la bandeja de lo que quedó sin
// revisar. No hay una tercera sección con «todas las conversaciones»:
// las de cada mascota se leen en su ficha, que es donde la doctora las
// busca, y una lista global de todo lo que los clientes preguntaron
// sería un buzón que nadie vacía.
//
// ---------------------------------------------------------------------
// LAS URGENCIAS VAN PRIMERO, SIEMPRE
// ---------------------------------------------------------------------
//
// El orden lo decide el servidor (`urgencia DESC, ultimo_en DESC`). Es
// lo que hace que la bandeja sirva: si alguien escribió «mi perro
// convulsiona» hace diez minutos, no puede estar debajo de tres
// preguntas sobre alimento de esta mañana.
// ---------------------------------------------------------------------

function horaCorta(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("es-CR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Conversacion({ id, alRevisar }: { id: string; alRevisar: () => void }) {
  const toast = useToast();
  const [datos, setDatos] = useState<{
    paciente: string;
    urgencia: boolean;
    mensajes: MensajeDeLaConversacion[];
  } | null>(null);

  useEffect(() => {
    void appClienteAsistenteApi
      .conversacion(id)
      .then(setDatos)
      .catch((err: Error) => toast.error(err.message));
  }, [id, toast]);

  if (!datos) return null;

  return (
    <div className="space-y-4">
      <div className="max-h-[50vh] space-y-3 overflow-y-auto">
        {datos.mensajes.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col gap-1 ${
              m.rol === "cliente" ? "items-start" : "items-end"
            }`}
          >
            <div
              className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
                m.rol === "cliente" ? "bg-background" : "bg-primary/10"
              }`}
            >
              {m.texto}
            </div>
            <span className="text-xs text-text-muted">
              {m.rol === "cliente" ? "El cliente" : "El asistente"} · {horaCorta(m.creadoEn)}
              {m.fotos.length > 0 &&
                ` · ${m.fotos.length} ${m.fotos.length === 1 ? "foto" : "fotos"} en la ficha`}
            </span>
          </div>
        ))}
      </div>

      {/* LAS FOTOS NO SE MUESTRAN ACÁ: están en los documentos de la
          mascota, marcadas «traídas por el cliente». Repetirlas en este
          modal sería un segundo lugar donde mirarlas, y el expediente
          dejaría de ser el único. */}

      <Button onClick={alRevisar}>Marcar como revisada</Button>
    </div>
  );
}

export function AppClienteAsistente() {
  const toast = useToast();
  const [config, setConfig] = useState<ConfigDelAsistente | null>(null);
  const [bandeja, setBandeja] = useState<ConversacionEnBandeja[]>([]);
  const [abierta, setAbierta] = useState<ConversacionEnBandeja | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    void appClienteAsistenteApi
      .configuracion()
      .then(setConfig)
      .catch((err: Error) => toast.error(err.message));
    void appClienteAsistenteApi
      .conversaciones()
      .then((r) => setBandeja(r.conversaciones))
      .catch(() => undefined);
  }, [toast]);

  useEffect(cargar, [cargar]);

  const guardar = async (cambio: Partial<ConfigDelAsistente>) => {
    setGuardando(true);
    try {
      setConfig(await appClienteAsistenteApi.guardarConfiguracion(cambio));
      toast.exito("Guardado.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  if (!config) return null;

  return (
    <div className="rounded-2xl border border-black/5 bg-surface p-6">
      <h2 className="text-lg font-bold text-primary">El asistente</h2>
      <p className="mt-1 text-sm text-text-muted">
        Orienta a sus clientes con lo que la app ya les muestra de su mascota. No diagnostica, no
        receta y no cambia dosis. Ante una señal de urgencia corta la orientación, muestra el
        teléfono de la clínica y deja una tarea para recepción.
      </p>

      <label className="mt-4 flex items-start gap-3">
        <input
          type="checkbox"
          checked={config.activo}
          disabled={guardando}
          onChange={(e) => void guardar({ activo: e.target.checked })}
          className="mt-0.5 h-4 w-4"
        />
        <span className="text-sm">
          <span className="font-semibold">Encendido para mis clientes.</span>{" "}
          <span className="text-text-muted">
            Cada conversación consume crédito de IA de la clínica. Sin crédito el asistente
            desaparece de la app y todo lo demás sigue funcionando.
          </span>
        </span>
      </label>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Input
          label="Consultas por cliente, por día"
          type="number"
          min={1}
          max={50}
          value={config.topeDiario}
          disabled={guardando}
          onChange={(e) => setConfig({ ...config, topeDiario: Number(e.target.value) })}
          onBlur={() => void guardar({ topeDiario: config.topeDiario })}
        />
        <Input
          label="Atiende desde"
          type="time"
          value={config.horaDesde}
          disabled={guardando}
          onChange={(e) => setConfig({ ...config, horaDesde: e.target.value })}
          onBlur={() => void guardar({ horaDesde: config.horaDesde })}
        />
        <Input
          label="Atiende hasta"
          type="time"
          value={config.horaHasta}
          disabled={guardando}
          onChange={(e) => setConfig({ ...config, horaHasta: e.target.value })}
          onBlur={() => void guardar({ horaHasta: config.horaHasta })}
        />
      </div>
      <p className="mt-2 text-xs text-text-muted">
        Fuera de ese horario el asistente no contesta, pero el mensaje del cliente queda guardado
        y aparece en esta bandeja. Una señal de urgencia sí responde a cualquier hora: muestra el
        teléfono de la clínica.
      </p>

      <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-text-muted">
        Sin revisar
      </h3>

      {bandeja.length === 0 ? (
        <p className="mt-2 text-sm text-text-muted">
          No hay conversaciones pendientes de revisar.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/5 text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="py-2 pr-3 font-semibold">Cliente</th>
                <th className="py-2 pr-3 font-semibold">Mascota</th>
                <th className="py-2 pr-3 font-semibold">Último mensaje</th>
                <th className="py-2 pr-3 font-semibold">Mensajes</th>
                <th className="py-2 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {bandeja.map((c) => (
                <tr key={c.id} className="border-b border-black/5 last:border-b-0">
                  <td className="py-2.5 pr-3 font-semibold">
                    {c.cliente}
                    {c.urgencia && (
                      <>
                        {" "}
                        <Badge variant="error">Urgencia</Badge>
                      </>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{c.paciente}</td>
                  <td className="py-2.5 pr-3 text-text-muted">{horaCorta(c.ultimo_en)}</td>
                  <td className="py-2.5 pr-3">{c.mensajes}</td>
                  <td className="py-2.5">
                    <div className="flex justify-end">
                      <Button variant="secondary" onClick={() => setAbierta(c)}>
                        Leerla
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={abierta !== null}
        onClose={() => setAbierta(null)}
        title={abierta ? `${abierta.cliente} · ${abierta.paciente}` : ""}
        ancho="lg"
        tipo="consulta"
      >
        {abierta && (
          <Conversacion
            id={abierta.id}
            alRevisar={() => {
              void appClienteAsistenteApi
                .marcarRevisada(abierta.id)
                .then(() => {
                  toast.exito("Marcada como revisada.");
                  setAbierta(null);
                  cargar();
                })
                .catch((err: Error) => toast.error(err.message));
            }}
          />
        )}
      </Modal>
    </div>
  );
}
