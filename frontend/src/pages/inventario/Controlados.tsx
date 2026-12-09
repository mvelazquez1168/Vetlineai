import { descargarConSesion } from "../../lib/descargas";
import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Tabs,
  useToast,
} from "../../components/ui";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useAuth } from "../../hooks/useAuth";
import {
  AlertaControlados,
  Arqueo,
  AsientoDelLibro,
  ConfiguracionControlados,
  controladosApi,
  DesechoPendiente,
  EnvaseAbierto,
  EstadoDelArqueo,
  IntegridadDelLibro,
  LineaPorEntregar,
  SaldoDelLibro,
  Sustancia,
} from "../../lib/controladosApi";
import { adminApi } from "../../lib/adminApi";

// ---------------------------------------------------------------------
// MEDICAMENTOS CONTROLADOS — prompt 19, la pantalla
//
// CINCO PESTAÑAS Y NO CINCO PANTALLAS: son el mismo armario mirado de
// cinco maneras, y quien arquea necesita el libro al lado. Cada una
// respeta su permiso: sin `controlados.arquear` la pestaña de arqueos se
// ve pero sus botones no están, que es más honesto que esconderla y que
// la persona crea que la clínica no arquea.
//
// LO PRIMERO QUE DICE LA PANTALLA es si el libro está íntegro y si la
// lista de sustancias está verificada. Las dos cosas son advertencias
// sobre el propio sistema, y leerlas después de usarlo medio año es
// tarde.
// ---------------------------------------------------------------------

const PESTANAS = [
  { clave: "libro", etiqueta: "Libro de control" },
  { clave: "frascos", etiqueta: "Frascos abiertos" },
  { clave: "entregar", etiqueta: "Por entregar" },
  { clave: "arqueos", etiqueta: "Arqueos" },
  { clave: "sustancias", etiqueta: "Sustancias y resguardo" },
];

const NOMBRE_DEL_TIPO: Record<string, string> = {
  entrada: "Entrada",
  administracion: "Administración",
  dispensa: "Entrega",
  desecho: "Desecho",
  ajuste: "Ajuste",
  arqueo: "Arqueo",
};

function fecha(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("es-CR", { dateStyle: "short", timeStyle: "short" });
}

function soloFecha(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("es-CR", { dateStyle: "medium" });
}

export function Controlados() {
  useContextoDeTabs({
    nombre: "Medicamentos controlados",
    pestanas: PESTANAS,
    porDefecto: "libro",
  });
  const [alertas, setAlertas] = useState<AlertaControlados[]>([]);

  useEffect(() => {
    controladosApi
      .alertas()
      .then((r) => setAlertas(r.alertas))
      .catch(() => setAlertas([]));
  }, []);

  return (
    <div>
      <PageHeader
        titulo="Medicamentos controlados"
        subtitulo="El libro de control, los frascos abiertos, los arqueos y las sustancias de la clínica."
        modulo="inventario"
      />

      {/* LAS ALERTAS ARRIBA DE TODO (§9). Son lo que hay que hacer hoy;
          el libro es para consultar. */}
      {alertas.length > 0 && (
        <div className="mt-4 space-y-2">
          {alertas.map((a, i) => (
            <div
              key={`${a.clase}-${i}`}
              className={`rounded-xl border p-3 ${
                a.gravedad === "alta"
                  ? "border-error/30 bg-error/5"
                  : "border-warning/30 bg-warning/5"
              }`}
            >
              <p className="text-sm font-semibold text-text-primary">{a.titulo}</p>
              <p className="text-xs text-text-muted">{a.queHacer}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4">
        <Tabs pestanas={PESTANAS} porDefecto="libro">
          {(activa) => (
            <>
              {activa === "libro" && <Libro />}
              {activa === "frascos" && <Frascos />}
              {activa === "entregar" && <PorEntregar />}
              {activa === "arqueos" && <Arqueos />}
              {activa === "sustancias" && <SustanciasYResguardo />}
            </>
          )}
        </Tabs>
      </div>
    </div>
  );
}

// --- El libro ---------------------------------------------------------

function Libro() {
  const [asientos, setAsientos] = useState<AsientoDelLibro[] | null>(null);
  const [saldos, setSaldos] = useState<SaldoDelLibro[]>([]);
  const [integridad, setIntegridad] = useState<IntegridadDelLibro | null>(null);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [tipo, setTipo] = useState("");

  const cargar = () => {
    controladosApi
      .libro({ desde: desde || undefined, hasta: hasta || undefined, tipo: tipo || undefined })
      .then((r) => {
        setAsientos(r.asientos);
        setSaldos(r.saldos);
        setIntegridad(r.integridad);
      })
      .catch(() => setAsientos([]));
  };

  useEffect(cargar, [desde, hasta, tipo]);

  if (asientos === null) return <LoadingState />;

  const descarga = (formato: "pdf" | "xlsx") => {
    const q = new URLSearchParams();
    if (desde) q.set("desde", desde);
    if (hasta) q.set("hasta", hasta);
    // CON LA SESION, no con window.open: el libro de controlados es un
    // documento legal y la API lo exige autenticado. Abrirlo en una
    // pestana mostraba el JSON del error.
    void descargarConSesion(
      `/api/controlados/libro.${formato}${q.toString() ? `?${q}` : ""}`,
      `libro-de-controlados.${formato}`
    );
  };

  return (
    <div className="space-y-4">
      {/* LA INTEGRIDAD, PRIMERO. El libro lleva una cadena de huellas y
          esto es lo que la lee: si alguien editó un asiento por fuera
          del sistema, acá se ve. */}
      {integridad && (
        <div
          className={`rounded-xl border p-3 ${
            integridad.integro
              ? "border-success/30 bg-success/5"
              : "border-error/30 bg-error/5"
          }`}
        >
          <p className="text-sm font-semibold text-text-primary">
            {integridad.integro
              ? `Libro íntegro · ${integridad.asientos} asiento${integridad.asientos === 1 ? "" : "s"}`
              : "El libro NO está íntegro"}
          </p>
          <p className="text-xs text-text-muted">
            {integridad.integro
              ? "Cada asiento encadena con el anterior: nadie lo editó ni le quitó una línea."
              : `${integridad.rotoEn?.motivo} Asiento del ${fecha(integridad.rotoEn?.creadoEn ?? null)}.`}
          </p>
        </div>
      )}

      {saldos.length > 0 && (
        <Card>
          <CardTitle>Saldos de hoy</CardTitle>
          <CardDescription>Lo que el libro dice que hay, por producto y lote.</CardDescription>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-text-muted">
                <tr>
                  <th className="py-1">Producto</th>
                  <th className="py-1">Lote</th>
                  <th className="py-1 text-right">Saldo</th>
                  <th className="py-1">Último movimiento</th>
                </tr>
              </thead>
              <tbody>
                {saldos.map((s) => (
                  <tr key={`${s.productoId}-${s.loteId ?? "sin"}`} className="border-t border-black/5">
                    <td className="py-1">{s.producto}</td>
                    <td className="py-1">{s.lote ?? "—"}</td>
                    <td className="py-1 text-right">
                      {s.saldo} {s.unidad}
                    </td>
                    <td className="py-1">{fecha(s.ultimoMovimiento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <Input
              name="desde"
              label="Desde"
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
            />
            <Input
              name="hasta"
              label="Hasta"
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
            <Select
              name="tipo"
              label="Movimiento"
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              options={[
                { value: "", label: "Todos" },
                ...Object.entries(NOMBRE_DEL_TIPO).map(([v, l]) => ({ value: v, label: l })),
              ]}
            />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => descarga("pdf")}>
              Descargar PDF
            </Button>
            <Button variant="secondary" onClick={() => descarga("xlsx")}>
              Descargar Excel
            </Button>
          </div>
        </div>

        {asientos.length === 0 ? (
          <EmptyState
            titulo="El libro está vacío"
            texto="Cuando entre o salga un producto con sustancia controlada, su asiento aparece acá."
          />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-text-muted">
                <tr>
                  <th className="py-1">Fecha</th>
                  <th className="py-1">Producto</th>
                  <th className="py-1">Lote</th>
                  <th className="py-1">Movimiento</th>
                  <th className="py-1 text-right">Cantidad</th>
                  <th className="py-1 text-right">Saldo</th>
                  <th className="py-1">Responsable</th>
                  <th className="py-1">Testigo</th>
                  <th className="py-1">Paciente</th>
                  <th className="py-1">Formulario</th>
                </tr>
              </thead>
              <tbody>
                {asientos.map((a) => (
                  <tr key={a.id} className="border-t border-black/5">
                    <td className="py-1 whitespace-nowrap">{fecha(a.creadoEn)}</td>
                    <td className="py-1">{a.producto}</td>
                    <td className="py-1">
                      {a.lote ?? "—"}
                      {a.envase ? ` · ${a.envase}` : ""}
                    </td>
                    <td className="py-1">{NOMBRE_DEL_TIPO[a.tipo] ?? a.tipo}</td>
                    <td className="py-1 text-right">
                      {a.cantidad > 0 ? `+${a.cantidad}` : a.cantidad} {a.unidad}
                    </td>
                    <td className="py-1 text-right">{a.saldo}</td>
                    <td className="py-1">{a.responsable ?? "—"}</td>
                    <td className="py-1">{a.testigo ?? "—"}</td>
                    <td className="py-1">{a.paciente ?? "—"}</td>
                    <td className="py-1">{a.formularioOficial ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// --- Los frascos abiertos y los desechos ------------------------------

function Frascos() {
  const toast = useToast();
  const { puede } = useAuth();
  const [envases, setEnvases] = useState<EnvaseAbierto[] | null>(null);
  const [desechos, setDesechos] = useState<DesechoPendiente[]>([]);
  const [ocupado, setOcupado] = useState(false);

  const cargar = () => {
    controladosApi
      .envases()
      .then((r) => setEnvases(r.envases))
      .catch(() => setEnvases([]));
    controladosApi
      .desechos()
      .then((r) => setDesechos(r.desechos))
      .catch(() => setDesechos([]));
  };

  useEffect(cargar, []);
  if (envases === null) return <LoadingState />;

  const accion = async (que: () => Promise<unknown>, exito: string) => {
    setOcupado(true);
    try {
      await que();
      toast.exito(exito);
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-4">
      {desechos.length > 0 && (
        <Card>
          <CardTitle>Desechos esperando testigo</CardTitle>
          <CardDescription>
            Mientras nadie confirme que vio tirar el sobrante, esa sustancia sigue contando en el
            libro. La confirma otra persona, no quien la pidió.
          </CardDescription>
          <ul className="mt-2 divide-y divide-black/5">
            {desechos.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-primary">
                    {d.producto} · {d.cantidad} {d.unidad}
                    {d.envaseCodigo ? ` · frasco ${d.envaseCodigo}` : ""}
                  </p>
                  <p className="text-xs text-text-muted">
                    {d.motivo} — lo pidió {d.solicitadoPorNombre ?? "alguien"} el{" "}
                    {soloFecha(d.solicitadoEn)}
                  </p>
                </div>
                {puede("controlados.testigo") && (
                  <div className="flex gap-2">
                    <Button
                      disabled={ocupado}
                      onClick={() =>
                        accion(
                          () => controladosApi.confirmarDesecho(d.id),
                          "Desecho confirmado: salió del libro."
                        )
                      }
                    >
                      Fui testigo
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={ocupado}
                      onClick={() =>
                        accion(() => controladosApi.rechazarDesecho(d.id), "Desecho rechazado.")
                      }
                    >
                      No lo vi
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardTitle>Frascos abiertos</CardTitle>
        <CardDescription>
          Lo que está destapado en el armario, con cuánto le queda y hasta cuándo sirve.
        </CardDescription>
        {envases.length === 0 ? (
          <EmptyState
            titulo="No hay frascos abiertos"
            texto="Un frasco se abre desde la atención, al administrar la primera dosis."
          />
        ) : (
          <ul className="mt-2 divide-y divide-black/5">
            {envases.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-primary">
                    {e.producto} · frasco {e.codigo} · lote {e.lote}
                  </p>
                  <p className="text-xs text-text-muted">
                    Le quedan {e.contenidoRestante} de {e.contenidoInicial} {e.unidad} · abierto el{" "}
                    {soloFecha(e.abiertoEn)} por {e.abiertoPorNombre ?? "alguien"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {e.vencido && <Badge variant="error">Pasó su plazo</Badge>}
                  {e.desechoPendiente && <Badge variant="warning">Desecho sin testigo</Badge>}
                  {!e.vencido && !e.desechoPendiente && e.venceEn && (
                    <Badge variant="info">Sirve hasta {soloFecha(e.venceEn)}</Badge>
                  )}
                  {puede("controlados.administrar") && !e.desechoPendiente && (
                    <Button
                      variant="secondary"
                      disabled={ocupado}
                      onClick={() =>
                        accion(async () => {
                          const r = await controladosApi.cerrarEnvase(e.id, {});
                          if (!r.cerrado) {
                            toast.exito(
                              `Quedó un desecho de ${r.cantidad} ${r.unidad} esperando testigo.`
                            );
                          }
                        }, "Frasco cerrado.")
                      }
                    >
                      Cerrar el frasco
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// --- Recetado y no entregado ------------------------------------------

function PorEntregar() {
  const toast = useToast();
  const { puede } = useAuth();
  const [lineas, setLineas] = useState<LineaPorEntregar[] | null>(null);
  const [formularios, setFormularios] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const cargar = () => {
    controladosApi
      .porEntregar()
      .then((r) => setLineas(r.lineas))
      .catch(() => setLineas([]));
  };
  useEffect(cargar, []);
  if (lineas === null) return <LoadingState />;

  return (
    <Card>
      <CardTitle>Recetado y no entregado</CardTitle>
      <CardDescription>
        Controlados que un médico recetó y que todavía nadie le entregó al cliente. O el cliente se
        fue sin su medicina, o la entrega se hizo y no se anotó.
      </CardDescription>
      {lineas.length === 0 ? (
        <EmptyState
          titulo="No hay nada por entregar"
          texto="Todo lo recetado de controlados en los últimos 90 días ya se entregó."
        />
      ) : (
        <ul className="mt-2 divide-y divide-black/5">
          {lineas.map((l) => (
            <li key={l.recetaItemId} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-primary">
                    {l.producto} — {l.sustancia}
                  </p>
                  <p className="text-xs text-text-muted">
                    {l.paciente ?? "—"} de {l.propietario ?? "—"} · recetado por{" "}
                    {l.medico ?? "—"} hace {l.diasDesdeLaReceta} día
                    {l.diasDesdeLaReceta === 1 ? "" : "s"}
                    {l.formularioOficial ? ` · formulario ${l.formularioOficial}` : ""}
                  </p>
                </div>
                {puede("controlados.dispensar") && (
                  <div className="flex items-end gap-2">
                    {!l.formularioOficial && (
                      <Input
                        name={`formulario-${l.recetaItemId}`}
                        label="Formulario oficial"
                        value={formularios[l.recetaItemId] ?? ""}
                        onChange={(e) =>
                          setFormularios({ ...formularios, [l.recetaItemId]: e.target.value })
                        }
                      />
                    )}
                    <Button
                      disabled={ocupado}
                      onClick={async () => {
                        setOcupado(true);
                        try {
                          const r = await controladosApi.entregar(l.recetaItemId, {
                            formularioOficial: formularios[l.recetaItemId] ?? null,
                          });
                          toast.exito(
                            `Entregado: ${r.producto}, ${r.cantidad} ${r.unidad} fuera del libro.`
                          );
                          cargar();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "No se pudo entregar.");
                        } finally {
                          setOcupado(false);
                        }
                      }}
                    >
                      Entregar
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// --- Los arqueos ------------------------------------------------------

function Arqueos() {
  const toast = useToast();
  const { puede } = useAuth();
  const [estado, setEstado] = useState<EstadoDelArqueo | null>(null);
  const [historial, setHistorial] = useState<
    Array<{ id: string; estado: string; iniciadoEn: string; cerradoEn: string | null; iniciadoPorNombre: string | null; testigoNombre: string | null; lineas: number; lineasConDiferencia: number }>
  >([]);
  const [abierto, setAbierto] = useState<Arqueo | null>(null);
  const [personas, setPersonas] = useState<Array<{ id: string; nombre: string }>>([]);
  const [testigoId, setTestigoId] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const cargar = () => {
    controladosApi
      .arqueos()
      .then((r) => {
        setEstado(r.estado);
        setHistorial(r.arqueos);
        const enCurso = r.arqueos.find((a) => a.estado === "abierto");
        if (enCurso) controladosApi.verArqueo(enCurso.id).then(setAbierto).catch(() => setAbierto(null));
        else setAbierto(null);
      })
      .catch(() => setEstado(null));
    // El testigo sale del personal de la clínica. `listarMedicos`
    // devuelve a todo el personal con sus roles, que es la lista que ya
    // usa la pantalla de accesos.
    adminApi
      .listarMedicos()
      .then((r) => setPersonas(r.medicos.map((m) => ({ id: m.id, nombre: m.nombre }))))
      .catch(() => setPersonas([]));
  };
  useEffect(cargar, []);

  return (
    <div className="space-y-4">
      {estado && (
        <Card>
          <CardTitle>
            {estado.vencido ? "El arqueo está atrasado" : "El arqueo está al día"}
          </CardTitle>
          <CardDescription>
            Se arquea cada {estado.frecuenciaDias} días. Último:{" "}
            {estado.ultimoEn ? soloFecha(estado.ultimoEn) : "nunca"}
            {estado.proximoEn ? ` · próximo: ${soloFecha(estado.proximoEn)}` : ""}
            {estado.vencido && estado.diasDeAtraso > 0
              ? ` · ${estado.diasDeAtraso} día(s) de atraso`
              : ""}
          </CardDescription>
          {puede("controlados.arquear") && !abierto && (
            <Button
              className="mt-2"
              disabled={ocupado}
              onClick={async () => {
                setOcupado(true);
                try {
                  setAbierto(await controladosApi.abrirArqueo());
                  toast.exito("Arqueo abierto: cuente y anote lo que encuentre.");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "No se pudo abrir el arqueo.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Empezar un arqueo
            </Button>
          )}
        </Card>
      )}

      {abierto && (
        <Card>
          <CardTitle>Arqueo en curso</CardTitle>
          <CardDescription>
            Abierto el {fecha(abierto.iniciadoEn)} por {abierto.iniciadoPorNombre ?? "alguien"}.
            Escriba lo contado en cada línea; cada diferencia necesita su justificación.
          </CardDescription>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-text-muted">
                <tr>
                  <th className="py-1">Producto</th>
                  <th className="py-1">Lote / frasco</th>
                  <th className="py-1 text-right">Libro</th>
                  <th className="py-1">Contado</th>
                  <th className="py-1 text-right">Diferencia</th>
                  <th className="py-1">Justificación</th>
                </tr>
              </thead>
              <tbody>
                {abierto.lineas.map((l) => (
                  <tr key={l.id} className="border-t border-black/5">
                    <td className="py-1">{l.producto}</td>
                    <td className="py-1">
                      {l.lote ?? "—"}
                      {l.envaseCodigo ? ` · ${l.envaseCodigo}` : ""}
                    </td>
                    <td className="py-1 text-right">
                      {l.saldoLibro} {l.unidad}
                    </td>
                    <td className="py-1">
                      <input
                        type="number"
                        step="0.0001"
                        className="w-24 rounded border border-black/10 px-2 py-1"
                        defaultValue={l.contado ?? ""}
                        disabled={!puede("controlados.arquear")}
                        onBlur={async (e) => {
                          if (e.target.value === "") return;
                          try {
                            await controladosApi.contar(abierto.id, l.id, Number(e.target.value));
                            setAbierto(await controladosApi.verArqueo(abierto.id));
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "No se pudo anotar.");
                          }
                        }}
                      />
                    </td>
                    <td
                      className={`py-1 text-right ${
                        (l.diferencia ?? 0) !== 0 ? "font-semibold text-error" : ""
                      }`}
                    >
                      {l.diferencia === null ? "—" : l.diferencia}
                    </td>
                    <td className="py-1">
                      <input
                        className="w-full rounded border border-black/10 px-2 py-1"
                        defaultValue={l.justificacion ?? ""}
                        disabled={!puede("controlados.arquear") || (l.diferencia ?? 0) === 0}
                        placeholder={(l.diferencia ?? 0) === 0 ? "" : "Por qué no cuadra"}
                        onBlur={async (e) => {
                          if (!e.target.value.trim()) return;
                          try {
                            await controladosApi.contar(
                              abierto.id,
                              l.id,
                              l.contado ?? 0,
                              e.target.value
                            );
                            setAbierto(await controladosApi.verArqueo(abierto.id));
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "No se pudo anotar.");
                          }
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {puede("controlados.ajustar") && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Select
                name="testigo"
                label="Testigo del conteo"
                value={testigoId}
                onChange={(e) => setTestigoId(e.target.value)}
                options={[
                  { value: "", label: "Elegir…" },
                  ...personas
                    .filter((p) => p.id !== abierto.iniciadoPorNombre)
                    .map((p) => ({ value: p.id, label: p.nombre })),
                ]}
              />
              <Button
                disabled={ocupado || !testigoId}
                onClick={async () => {
                  setOcupado(true);
                  try {
                    const r = await controladosApi.cerrarArqueo(abierto.id, testigoId);
                    toast.exito(
                      r.conDiferencia === 0
                        ? `Arqueo cerrado: las ${r.lineas} líneas cuadran.`
                        : `Arqueo cerrado con ${r.conDiferencia} diferencia(s) y ${r.ajustes} ajuste(s) en el libro.`
                    );
                    cargar();
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "No se pudo cerrar.");
                  } finally {
                    setOcupado(false);
                  }
                }}
              >
                Cerrar el arqueo
              </Button>
            </div>
          )}
        </Card>
      )}

      <Card>
        <CardTitle>Arqueos anteriores</CardTitle>
        {historial.length === 0 ? (
          <EmptyState titulo="Todavía no hay arqueos" texto="El primero deja su historial acá." />
        ) : (
          <ul className="mt-2 divide-y divide-black/5">
            {historial.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-sm text-text-primary">
                    {soloFecha(a.cerradoEn ?? a.iniciadoEn)} · {a.lineas} línea
                    {a.lineas === 1 ? "" : "s"}
                  </p>
                  <p className="text-xs text-text-muted">
                    Contó {a.iniciadoPorNombre ?? "—"}
                    {a.testigoNombre ? ` · testigo ${a.testigoNombre}` : ""}
                  </p>
                </div>
                {a.lineasConDiferencia > 0 ? (
                  <Badge variant="error">
                    {a.lineasConDiferencia} diferencia{a.lineasConDiferencia === 1 ? "" : "s"}
                  </Badge>
                ) : (
                  <Badge variant="success">Cuadró</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// --- Las sustancias y el resguardo ------------------------------------

function SustanciasYResguardo() {
  const toast = useToast();
  const { puede } = useAuth();
  const [sustancias, setSustancias] = useState<Sustancia[] | null>(null);
  const [advertencia, setAdvertencia] = useState("");
  const [cfg, setCfg] = useState<ConfiguracionControlados | null>(null);
  // LO GUARDADO, para saber si lo editado cambió algo. Sin esta copia no
  // hay con qué comparar: `cfg` es el borrador y el servidor es la
  // verdad, y pedirle la verdad otra vez en cada tecla sería una llamada
  // por tecla.
  const [guardado, setGuardado] = useState<ConfiguracionControlados | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // EL FORMULARIO DE UNA SUSTANCIA. `null` = cerrado; `{}` = agregando;
  // con `id` = editando una de la clínica. Los números viajan como texto
  // porque es lo que un `<input>` devuelve, y se convierten al guardar:
  // un `Number("")` es 0 y 0 por receta no es «sin tope».
  const [editando, setEditando] = useState<{
    id?: string;
    nombre?: string;
    clase?: Sustancia["clase"];
    lista?: string;
    maximoPorReceta?: string;
    notas?: string;
  } | null>(null);
  const [verificando, setVerificando] = useState<{
    sustancia: Sustancia;
    norma: string;
    notas: string;
  } | null>(null);

  // SOLO QUIEN CONFIGURA. La pestaña se ve igual para todos —esconderla
  // haría creer que la clínica no maneja controlados—, pero las tres
  // acciones son de `controlados.configurar`.
  const configurar = puede("controlados.configurar");

  // EL AVISO DE CAMBIOS SIN GUARDAR. Es la única parte de esta pantalla
  // con un formulario que se edita y se guarda después: los frascos, los
  // desechos y las líneas del arqueo guardan en el acto —al salir del
  // campo— y no dejan nada pendiente que perder.
  const hayCambios =
    cfg !== null && guardado !== null && JSON.stringify(cfg) !== JSON.stringify(guardado);
  const { dialogo } = useCambiosSinGuardar({
    hayCambios,
    queSePierde: "La configuración del resguardo de controlados que estaba editando.",
    onGuardar: async () => {
      if (cfg) {
        const r = await controladosApi.guardarConfiguracion(cfg);
        setCfg(r);
        setGuardado(r);
      }
    },
  });

  const cargar = () => {
    controladosApi
      .sustancias(true)
      .then((r) => {
        setSustancias(r.sustancias);
        setAdvertencia(r.advertencia);
      })
      .catch(() => setSustancias([]));
    controladosApi
      .configuracion()
      .then((r) => {
        setCfg(r);
        setGuardado(r);
      })
      .catch(() => setCfg(null));
  };
  useEffect(cargar, []);

  const guardarLaSustancia = async () => {
    if (!editando) return;
    const nombre = (editando.nombre ?? "").trim();
    if (!nombre) {
      toast.error("Falta el principio activo.");
      return;
    }
    const maximo = (editando.maximoPorReceta ?? "").trim();
    const datos = {
      nombre,
      clase: editando.clase ?? ("psicotropico" as const),
      lista: (editando.lista ?? "").trim() || null,
      // Vacío es «sin tope definido», que es NULL y no 0.
      maximoPorReceta: maximo === "" ? null : Number(maximo),
      notas: (editando.notas ?? "").trim() || null,
    };
    setOcupado(true);
    try {
      if (editando.id) {
        await controladosApi.guardarSustancia(editando.id, datos);
        toast.exito("Guardada.");
      } else {
        await controladosApi.crearSustancia(datos);
        toast.exito("Agregada. Queda «Sin verificar» hasta que alguien la revise.");
      }
      setEditando(null);
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  };

  const verificarLaSustancia = async () => {
    if (!verificando) return;
    if (!verificando.norma.trim()) {
      toast.error("Falta contra qué norma o documento la verificó.");
      return;
    }
    setOcupado(true);
    try {
      await controladosApi.verificarSustancia(
        verificando.sustancia.id,
        true,
        verificando.norma,
        verificando.notas
      );
      toast.exito("Verificada.");
      setVerificando(null);
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo verificar.");
    } finally {
      setOcupado(false);
    }
  };

  const quitarLaVerificacion = async () => {
    if (!verificando) return;
    setOcupado(true);
    try {
      await controladosApi.verificarSustancia(verificando.sustancia.id, false);
      toast.exito("La sustancia volvió a «Sin verificar».");
      setVerificando(null);
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo.");
    } finally {
      setOcupado(false);
    }
  };

  if (sustancias === null) return <LoadingState />;

  return (
    <div className="space-y-4">
      {dialogo}
      {/* LA ADVERTENCIA DE LA LISTA, ANTES DE LA LISTA. La semilla no la
          verificó nadie, y usarla creyendo que cumple la norma es peor
          que no tenerla. */}
      <div className="rounded-xl border border-warning/30 bg-warning/5 p-3">
        <p className="text-sm font-semibold text-text-primary">
          Esta lista hay que verificarla con la autoridad
        </p>
        <p className="text-xs text-text-muted">{advertencia}</p>
      </div>

      {cfg && (
        <Card>
          <CardTitle>Resguardo y arqueo</CardTitle>
          <CardDescription>
            Dónde se guardan bajo llave, cada cuánto se cuentan y cuánto dura un frasco abierto.
          </CardDescription>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Input
              name="frecuencia"
              label="Días entre arqueos"
              type="number"
              value={String(cfg.frecuenciaArqueoDias)}
              onChange={(e) =>
                setCfg({ ...cfg, frecuenciaArqueoDias: Number(e.target.value) })
              }
              disabled={!puede("controlados.configurar")}
            />
            <Input
              name="dias-envase"
              label="Días que sirve un frasco abierto"
              type="number"
              value={String(cfg.diasEnvaseAbierto)}
              onChange={(e) => setCfg({ ...cfg, diasEnvaseAbierto: Number(e.target.value) })}
              disabled={!puede("controlados.configurar")}
            />
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={cfg.requiereFormularioOficial}
              disabled={!puede("controlados.configurar")}
              onChange={(e) => setCfg({ ...cfg, requiereFormularioOficial: e.target.checked })}
            />
            Exigir el número del formulario oficial para recetar y entregar
          </label>
          <p className="mt-1 text-xs text-text-muted">
            En Costa Rica el reglamento lo pide. Vetline no reemplaza ese formulario: guarda su
            número para poder cruzarlo con el libro.
          </p>
          {puede("controlados.configurar") && (
            <Button
              className="mt-2"
              variant="secondary"
              disabled={ocupado}
              onClick={async () => {
                setOcupado(true);
                try {
                  const r = await controladosApi.guardarConfiguracion(cfg);
                  setCfg(r);
                  setGuardado(r);
                  toast.exito("Guardado.");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Guardar
            </Button>
          )}
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle>Sustancias controladas</CardTitle>
            <CardDescription>
              Las de la lista de {cfg?.paisCodigo ?? "su país"} y las que la clínica agregó. Un
              producto del catálogo es controlado cuando se le asigna una de estas.
            </CardDescription>
          </div>
          {configurar && (
            <Button onClick={() => setEditando({})}>Agregar sustancia</Button>
          )}
        </div>
        <ul className="mt-2 divide-y divide-black/5">
          {sustancias.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-primary">
                  {s.nombre}{" "}
                  <span className="text-xs text-text-muted">
                    ({s.clase === "psicotropico" ? "psicotrópico" : "estupefaciente"}
                    {s.lista ? ` · ${s.lista}` : ""})
                  </span>
                </p>
                <p className="text-xs text-text-muted">
                  {s.productos} producto{s.productos === 1 ? "" : "s"} del catálogo
                  {s.maximoPorReceta !== null ? ` · máximo ${s.maximoPorReceta} por receta` : ""}
                  {s.propia ? " · de la clínica" : ` · lista de ${cfg?.paisCodigo ?? "su país"}`}
                </p>
                {/* QUIÉN, CUÁNDO Y CONTRA QUÉ. Una verificación sin esas
                    tres cosas no se puede volver a revisar, así que se
                    muestran las tres y no solo la etiqueta verde. */}
                {s.verificada && (
                  <p className="text-xs text-text-muted">
                    Verificada por {s.verificadaPorNombre ?? "la clínica"}
                    {s.verificadaEn ? ` el ${soloFecha(s.verificadaEn)}` : ""}
                    {s.verificadaNorma ? ` · ${s.verificadaNorma}` : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {s.verificada ? (
                  <Badge variant="success">Verificada</Badge>
                ) : (
                  <Badge variant="warning">Sin verificar</Badge>
                )}
                {!s.activa && <Badge variant="info">No la manejan</Badge>}
                {configurar && (
                  <>
                    <Button
                      variant="ghost"
                      disabled={ocupado}
                      onClick={() =>
                        setVerificando({
                          sustancia: s,
                          norma: s.verificadaNorma ?? "",
                          notas: s.verificadaNotas ?? "",
                        })
                      }
                    >
                      {s.verificada ? "Ver verificación" : "Verificar"}
                    </Button>
                    {s.propia ? (
                      <Button
                        variant="ghost"
                        disabled={ocupado}
                        onClick={() =>
                          setEditando({
                            id: s.id,
                            nombre: s.nombre,
                            clase: s.clase,
                            lista: s.lista ?? "",
                            maximoPorReceta:
                              s.maximoPorReceta === null ? "" : String(s.maximoPorReceta),
                            notas: s.notas ?? "",
                          })
                        }
                      >
                        Editar
                      </Button>
                    ) : (
                      // Las de la lista del país no se editan: su nombre y
                      // su clase son de la norma. Duplicar abre el
                      // formulario con sus datos para que la clínica tenga
                      // una propia que sí puede cambiar.
                      <Button
                        variant="ghost"
                        disabled={ocupado}
                        onClick={() =>
                          setEditando({
                            nombre: `${s.nombre} (de la clínica)`,
                            clase: s.clase,
                            lista: s.lista ?? "",
                            notas: s.notas ?? "",
                          })
                        }
                      >
                        Duplicar
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      disabled={ocupado}
                      onClick={async () => {
                        setOcupado(true);
                        try {
                          await controladosApi.guardarSustancia(s.id, { activa: !s.activa });
                          toast.exito(s.activa ? "Desactivada." : "Activada.");
                          cargar();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "No se pudo.");
                        } finally {
                          setOcupado(false);
                        }
                      }}
                    >
                      {s.activa ? "No la manejamos" : "Sí la manejamos"}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {/* --- Agregar o editar una sustancia de la clínica ----------- */}
      <Modal
        open={editando !== null}
        onClose={() => setEditando(null)}
        title={editando?.id ? "Editar la sustancia" : "Agregar una sustancia"}
        description={
          editando?.id
            ? "Es una sustancia de la clínica: se puede cambiar entera."
            : "Para un principio activo controlado que la lista del país no trae."
        }
        ancho="lg"
        hayCambios={Boolean(editando?.nombre?.trim())}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditando(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={guardarLaSustancia} disabled={ocupado}>
              {editando?.id ? "Guardar" : "Agregar"}
            </Button>
          </div>
        }
      >
        {editando && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              name="sustancia-nombre"
              label="Principio activo"
              value={editando.nombre ?? ""}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
            />
            <Select
              name="sustancia-clase"
              label="Clase"
              value={editando.clase ?? "psicotropico"}
              onChange={(e) =>
                setEditando({
                  ...editando,
                  clase: e.target.value as Sustancia["clase"],
                })
              }
              options={[
                { value: "psicotropico", label: "Psicotrópico" },
                { value: "estupefaciente", label: "Estupefaciente" },
              ]}
            />
            <Input
              name="sustancia-lista"
              label="Lista o anexo de la norma"
              placeholder="Lista II, Anexo I…"
              value={editando.lista ?? ""}
              onChange={(e) => setEditando({ ...editando, lista: e.target.value })}
            />
            <Input
              name="sustancia-maximo"
              label="Máximo por receta (opcional)"
              type="number"
              value={editando.maximoPorReceta ?? ""}
              onChange={(e) => setEditando({ ...editando, maximoPorReceta: e.target.value })}
            />
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="text-sm text-text-primary" htmlFor="sustancia-notas">
                Notas
              </label>
              <textarea
                id="sustancia-notas"
                className="rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                rows={3}
                value={editando.notas ?? ""}
                onChange={(e) => setEditando({ ...editando, notas: e.target.value })}
              />
            </div>
            <p className="text-xs text-text-muted sm:col-span-2">
              Agregarla no la verifica: nace «Sin verificar», como las de la lista del país.
            </p>
          </div>
        )}
      </Modal>

      {/* --- Verificar contra la norma ------------------------------ */}
      <Modal
        open={verificando !== null}
        onClose={() => setVerificando(null)}
        title={`Verificar ${verificando?.sustancia.nombre ?? ""}`}
        description="Deja constancia de quién la revisó, cuándo y contra qué documento. Es de esta clínica: otra clínica del país no hereda esta verificación."
        ancho="lg"
        hayCambios={Boolean(verificando?.norma.trim())}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {verificando?.sustancia.verificada && (
              <Button variant="danger" onClick={quitarLaVerificacion} disabled={ocupado}>
                Quitar la verificación
              </Button>
            )}
            <Button variant="secondary" onClick={() => setVerificando(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={verificarLaSustancia} disabled={ocupado}>
              {verificando?.sustancia.verificada ? "Actualizar" : "Marcar verificada"}
            </Button>
          </div>
        }
      >
        {verificando && (
          <div className="flex flex-col gap-3">
            {verificando.sustancia.verificada && (
              <p className="rounded-lg bg-background px-3 py-2 text-xs text-text-muted">
                La verificó {verificando.sustancia.verificadaPorNombre ?? "la clínica"}
                {verificando.sustancia.verificadaEn
                  ? ` el ${soloFecha(verificando.sustancia.verificadaEn)}`
                  : ""}
                . Si se revisó de nuevo contra otra norma, actualícela y quedará su nombre y la
                fecha de hoy.
              </p>
            )}
            <Input
              name="verificar-norma"
              label="Contra qué norma o documento"
              placeholder="Reglamento 37111-S, Lista II"
              value={verificando.norma}
              onChange={(e) => setVerificando({ ...verificando, norma: e.target.value })}
            />
            <div className="flex flex-col gap-1">
              <label className="text-sm text-text-primary" htmlFor="verificar-notas">
                Notas de la revisión (opcional)
              </label>
              <textarea
                id="verificar-notas"
                className="rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                rows={3}
                placeholder="Consultado con la Junta de Vigilancia de Drogas el 4/12/2026."
                value={verificando.notas}
                onChange={(e) => setVerificando({ ...verificando, notas: e.target.value })}
              />
            </div>
            <p className="text-xs text-text-muted">
              Vetline no verifica nada por su cuenta: la lista de fábrica sale de la literatura
              veterinaria y es la clínica la que la confirma contra la norma vigente.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
