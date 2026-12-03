import { PageHeader } from "../../components/ui";
import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/Badge";
import { KpiCard } from "../../components/ui/KpiCard";
import { NombreIcono } from "../../components/ui/Icono";
import { Card } from "../../components/ui/Card";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Cita, CentroComando as CentroComandoData, agendaApi, citasApi, etiquetaEstadoCita } from "../../lib/agendaApi";
import { CitaDetallePanel } from "./CitaDetallePanel";
import { QueSignifica } from "../../components/asesor/QueSignifica";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// La métrica y el ícono van acá junto a la etiqueta, y no en el JSX, por
// lo mismo que el color de las líneas de negocio vive en un mapa: son
// tres cosas de la misma métrica y se cambian juntas.
const METRICAS: {
  key: keyof CentroComandoData["conteos"];
  label: string;
  metrica: string;
  icono: NombreIcono;
}[] = [
  { key: "total", label: "Total de hoy", metrica: "citas", icono: "cita" },
  { key: "enSalaEspera", label: "En sala de espera", metrica: "citas", icono: "hora" },
  { key: "enProgreso", label: "En progreso", metrica: "atenciones", icono: "clinico" },
  { key: "completadas", label: "Completadas", metrica: "utilidad", icono: "check" },
  {
    key: "noShowsCanceladas",
    label: "No-shows / Canceladas",
    metrica: "ausencias",
    icono: "aviso",
  },
];

// Barra de progreso factual: citas de hoy / capacidad configurada del
// médico. Sin ícono ni texto de IA — el prompt fue explícito en que esto
// NO debe leerse como una predicción, solo la cuenta real vs. el tope.
function colorCarga(porcentaje: number): string {
  if (porcentaje >= 100) return "bg-error";
  if (porcentaje >= 75) return "bg-warning";
  return "bg-accent";
}

export function CentroComando() {
  const [fecha, setFecha] = useState(hoyISO());
  const [datos, setDatos] = useState<CentroComandoData | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [citaSeleccionada, setCitaSeleccionada] = useState<Cita | null>(null);

  const cargar = () => {
    setCargando(true);
    setError(null);
    agendaApi
      .centroComando(fecha)
      .then(setDatos)
      .catch((err) => setError(err instanceof Error ? err.message : "No pudimos cargar el centro de comando."))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, [fecha]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrirCitaCompleta = async (citaParcial: { id: string }) => {
    try {
      const { citas } = await citasApi.listar({ desde: fecha, hasta: fecha });
      const completa = citas.find((c) => c.id === citaParcial.id);
      if (completa) setCitaSeleccionada(completa);
    } catch {
      // silencioso — el timeline sigue siendo usable sin el detalle
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        titulo="Centro de comando diario"
        secundarias={<QueSignifica clave="agenda.centro_de_comando" que="el centro de comando" />}
        icono="panel"
        modulo="agenda"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className="rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
        />
      </div>

      {error && <p className="text-sm text-error">{error}</p>}
      {cargando && !datos && <p className="text-sm text-text-muted">Cargando…</p>}

      {datos && (
        <>
          {/* El componente común (guía §4.7). La métrica y el ícono de
              cada contador salen de METRICAS, arriba: son seis tarjetas
              una al lado de la otra y el color es lo que deja distinguir
              «en progreso» de «no-shows» sin leer las seis etiquetas. */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {METRICAS.map((m) => (
              <KpiCard
                key={m.key}
                titulo={m.label}
                metrica={m.metrica}
                icono={m.icono}
                valor={String(datos.conteos[m.key])}
                valorEstado={
                  datos.conteos[m.key] === 0
                    ? "neutro"
                    : m.key === "noShowsCanceladas"
                      ? "aviso"
                      : "normal"
                }
              />
            ))}
            <KpiCard
              titulo="Duración promedio"
              metrica="atenciones"
              icono="hora"
              valor={
                datos.duracionPromedioMinutos !== null
                  ? `${datos.duracionPromedioMinutos}m`
                  : "—"
              }
              valorEstado={datos.duracionPromedioMinutos === null ? "neutro" : "normal"}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
            <Card>
              <p className="text-sm font-bold text-primary">Flujo Clínico de Hoy</p>
              <div className="mt-4 flex flex-col gap-3">
                {datos.flujoClinico.length === 0 && (
                  <p className="text-sm text-text-muted">No hay citas programadas para esta fecha.</p>
                )}
                {datos.flujoClinico.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => abrirCitaCompleta(c)}
                    className="flex items-center gap-4 rounded-xl border border-black/5 p-3 text-left hover:bg-background/60"
                  >
                    <span className="w-14 shrink-0 text-sm font-bold text-primary">{c.hora_inicio.slice(0, 5)}</span>
                    <span className="flex-1">
                      <span className="block text-sm font-semibold text-text-primary">
                        {c.paciente_nombre} <span className="font-normal text-text-muted">({c.propietario_nombre})</span>
                      </span>
                      <span className="block text-xs text-text-muted">
                        {c.medico_nombre} · {c.motivo_consulta || "Sin motivo especificado"}
                      </span>
                    </span>
                    <Badge variant="info">{etiquetaEstadoCita(c.estado)}</Badge>
                  </button>
                ))}
              </div>
            </Card>

            <div className="flex flex-col gap-6">
              <Card>
                <p className="text-sm font-bold text-primary">Cola de Próximos</p>
                <div className="mt-3 flex flex-col gap-2">
                  {datos.colaProximos.length === 0 && <p className="text-xs text-text-muted">Sin próximas citas.</p>}
                  {datos.colaProximos.map((c) => (
                    <div key={c.id} className="rounded-lg bg-background px-3 py-2 text-sm">
                      <span className="font-semibold text-primary">{c.hora_inicio.slice(0, 5)}</span>{" "}
                      <span className="text-text-primary">{c.paciente_nombre}</span>
                      <p className="text-xs text-text-muted">{c.medico_nombre}</p>
                    </div>
                  ))}
                </div>
              </Card>

              {datos.alertasNoShow.length > 0 && (
                <Card className="border-error/30 bg-error/5">
                  <p className="text-sm font-bold text-error">Alertas de No-show</p>
                  <div className="mt-3 flex flex-col gap-2">
                    {datos.alertasNoShow.map((a) => (
                      <div key={a.id} className="text-sm text-text-primary">
                        {a.hora_inicio.slice(0, 5)} — {a.paciente_nombre} con {a.medico_nombre}
                        <p className="text-xs text-text-muted">Pasó su horario sin registrar check-in.</p>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          </div>

          <Card>
            <p className="text-sm font-bold text-primary">Carga de Trabajo Médicos</p>
            <p className="mt-1 text-xs text-text-muted">Citas agendadas hoy sobre la capacidad diaria configurada.</p>
            <div className="mt-4 flex flex-col gap-4">
              {datos.cargaTrabajo.map((c) => (
                <div key={c.medicoId}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-text-primary">{c.medicoNombre}</span>
                    <span className="text-text-muted">
                      {c.citasHoy}/{c.capacidadMaxima} ({c.porcentaje}%)
                    </span>
                  </div>
                  <ProgressBar value={c.porcentaje} className="mt-1.5" colorClassName={colorCarga(c.porcentaje)} />
                </div>
              ))}
              {datos.cargaTrabajo.length === 0 && <p className="text-xs text-text-muted">Sin médicos activos configurados.</p>}
            </div>
          </Card>
        </>
      )}

      <CitaDetallePanel
        cita={citaSeleccionada}
        onClose={() => setCitaSeleccionada(null)}
        onEditar={() => {}}
        permitirEditar={false}
        onActualizada={(cita) => {
          setCitaSeleccionada(cita);
          cargar();
        }}
      />
    </div>
  );
}
