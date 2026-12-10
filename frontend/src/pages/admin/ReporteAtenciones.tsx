import { PageHeader } from "../../components/ui";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Table, TableColumn } from "../../components/ui/Table";
import { AtencionReporte, Medico, ReporteAtenciones as ReporteAtencionesData, adminApi } from "../../lib/adminApi";
import { fechaHoyEnZona, formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";
import { guardarComoArchivo } from "../../lib/descargas";

function formatoFechaISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// El año/mes de referencia se ancla al día de HOY en la zona horaria de la
// clínica (no la del navegador/UTC) — bug real: cerca de medianoche UTC
// (6pm en Costa Rica) el mes en curso calculado en UTC ya había rodado al
// mes siguiente, mostrando el reporte de "mes en curso" vacío. La
// aritmética de Date.UTC de acá adentro es segura porque año/mes ya vienen
// anclados correctamente — nunca se vuelve a tocar la hora actual.
function primerDiaDelMes(offsetMeses: number, zonaHoraria: string | null): Date {
  const [anio, mes] = fechaHoyEnZona(zonaHoraria).split("-").map(Number);
  return new Date(Date.UTC(anio, mes - 1 + offsetMeses, 1));
}

function ultimoDiaDelMes(offsetMeses: number, zonaHoraria: string | null): Date {
  const [anio, mes] = fechaHoyEnZona(zonaHoraria).split("-").map(Number);
  return new Date(Date.UTC(anio, mes + offsetMeses, 0));
}

// ---------------------------------------------------------------------
// ACÁ HABÍA UNA COPIA DE `formatearFechaCorta`, Y DABA «Invalid Date»
// ---------------------------------------------------------------------
//
// Hacía `new Date(`${iso}T00:00:00Z`)` suponiendo que `iso` era
// «2026-12-08». Lo que llegaba era «2026-12-08T00:00:00.000Z» —la
// columna `date` de la base convertida en `Date` y serializada por el
// JSON—, así que la cadena quedaba «…000ZT00:00:00Z» y el `Date` nacía
// inválido. La pantalla mostraba literalmente «Invalid Date».
//
// Dos arreglos, y los dos hacían falta: la fecha ahora viaja como texto
// desde la base, y acá se usa el formateador COMPARTIDO, que es el que
// da «8 dic 2026» en todo el resto de la plataforma. Una copia local de
// un formato es la forma de que esta pantalla muestre «08/12/2026» y la
// de al lado «8 dic 2026» para el mismo día.
function formatearHora(hora: string | null): string {
  return hora ? hora.slice(0, 5) : "—";
}

/** Cómo se lee el estado de una atención. */
const ESTADO_LEGIBLE: Record<string, string> = {
  cerrada: "Cerrada",
  borrador: "En borrador",
  abierta: "Abierta",
};

// prompt_code_reporte_atenciones — respaldo ante el colegio de médicos
// veterinarios. La cita completada es la fila principal (tiene horario);
// los casos del rango sin cita asociada van como nota aparte, nunca
// omitidos — mismo criterio que el PDF, ver reporteAtencionesPdf.ts.
//
// prompt: vincular caso↔cita — el vínculo ahora se carga desde el wizard
// "Nuevo Caso" (CasoWorkspace.tsx), así que esta sección deja de ser el
// 100% de los casos por defecto. Columnas de la tabla principal: EXACTAS
// cinco (fecha de atención, hora de inicio, hora de fin, N.º expediente,
// N.º colegiado) — sin nombre de médico ni de paciente.
export function ReporteAtenciones() {
  const { zonaHoraria } = useAuth();
  const [desde, setDesde] = useState(formatoFechaISO(primerDiaDelMes(0, zonaHoraria)));
  const [hasta, setHasta] = useState(formatoFechaISO(ultimoDiaDelMes(0, zonaHoraria)));
  const [medicoId, setMedicoId] = useState("");
  const [medicos, setMedicos] = useState<Medico[]>([]);
  const [datos, setDatos] = useState<ReporteAtencionesData | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);

  useEffect(() => {
    adminApi.listarMedicos().then((data) => setMedicos(data.medicos));
  }, []);

  const cargar = () => {
    setCargando(true);
    setError(null);
    adminApi
      .obtenerReporteAtenciones(desde, hasta, medicoId || undefined)
      .then(setDatos)
      .catch((err) => setError(err instanceof Error ? err.message : "No pudimos generar el reporte."))
      .finally(() => setCargando(false));
  };

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta, medicoId]);

  const aplicarAtajo = (offsetMeses: number) => {
    setDesde(formatoFechaISO(primerDiaDelMes(offsetMeses, zonaHoraria)));
    setHasta(formatoFechaISO(ultimoDiaDelMes(offsetMeses, zonaHoraria)));
  };

  const descargarPdf = async () => {
    setDescargando(true);
    try {
      const { blob, filename } = await adminApi.descargarReporteAtencionesPdf(desde, hasta, medicoId || undefined);
      guardarComoArchivo(blob, filename ?? "reporte-atenciones.pdf");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos generar el PDF.");
    } finally {
      setDescargando(false);
    }
  };

  const columns: TableColumn<AtencionReporte>[] = [
    {
      key: "fecha",
      header: "Fecha de atención",
      render: (a) => formatearFechaCorta(a.fecha, zonaHoraria),
    },
    { key: "inicio", header: "Hora de inicio", render: (a) => formatearHora(a.hora_inicio) },
    { key: "fin", header: "Hora de fin", render: (a) => formatearHora(a.hora_fin) },
    {
      key: "expediente",
      header: "N.º Expediente",
      render: (a) => (a.numero_expediente != null ? a.numero_expediente : "—"),
    },
    {
      key: "paciente",
      header: "Paciente",
      render: (a) => a.paciente_nombre,
    },
    {
      // EL ESTADO VA A LA VISTA. Sin él, un borrador se lee igual que
      // una consulta firmada, y el reporte es un respaldo ante el
      // colegio: no puede dar por cerrado lo que el médico dejó a medias.
      key: "estado",
      header: "Estado",
      render: (a) => (
        <span className={a.estado === "cerrada" ? "" : "text-warning"}>
          {ESTADO_LEGIBLE[a.estado] ?? a.estado}
        </span>
      ),
    },
    {
      key: "colegiatura",
      header: "N.º Colegiado",
      render: (a) => (
        <span className={a.colegiatura ? "" : "font-semibold text-error"}>{a.colegiatura ?? "Falta colegiatura"}</span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        titulo="Reporte de atenciones"
        subtitulo="Respaldo de atenciones realizadas, listo para presentar ante el colegio de médicos veterinarios si lo solicita."
        icono="reportes"
        modulo="admin"
      />

      <div className="mt-6 flex flex-wrap items-end gap-4 rounded-2xl border border-black/5 bg-surface p-4">
        <Input label="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        <Input label="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => aplicarAtajo(0)}>
            Mes en curso
          </Button>
          <Button variant="secondary" onClick={() => aplicarAtajo(-1)}>
            Mes anterior
          </Button>
        </div>
        <Select
          label="Médico"
          value={medicoId}
          onChange={(e) => setMedicoId(e.target.value)}
          options={[{ value: "", label: "Todos los médicos" }, ...medicos.map((m) => ({ value: m.id, label: m.nombre }))]}
        />
        <Button onClick={descargarPdf} disabled={descargando || cargando} className="ml-auto">
          {descargando ? "Generando PDF…" : "Descargar PDF"}
        </Button>
      </div>

      {error && <p className="mt-4 text-sm text-error">{error}</p>}

      {cargando ? (
        <p className="mt-6 text-text-muted">Cargando…</p>
      ) : datos ? (
        <>
          <div className="mt-6">
            <Table
              columns={columns}
              data={datos.atenciones}
              rowKey={(a) => a.id}
              emptyMessage="Sin atenciones en este rango."
            />
          </div>

          <div className="mt-4 rounded-2xl border border-black/5 bg-surface p-4">
            <p className="font-semibold text-primary">
              Total de atenciones: {datos.totalAtenciones}
              {datos.porEstado.length > 1 && (
                <span className="font-normal text-text-muted">
                  {" — "}
                  {datos.porEstado
                    .map((e) => `${e.total} ${(ESTADO_LEGIBLE[e.estado] ?? e.estado).toLowerCase()}`)
                    .join(", ")}
                </span>
              )}
            </p>
            {datos.totalesPorMedico.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm text-text-muted">
                {datos.totalesPorMedico.map((t) => (
                  <li key={t.medicoNombre}>
                    {t.medicoNombre}: {t.total}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* ACÁ DECÍA «Casos del rango sin cita asociada» Y MIRABA LOS
              CASOS DE VETLINE AI, que en Medicavet están casi vacíos: el
              cuadro contestaba «no hay casos sin cita» mientras había
              atenciones. Ahora son las ATENCIONES sin cita, con su
              fecha, y salen de la misma consulta que la tabla de arriba
              —son un subconjunto—, así que no hay forma de que las dos
              se contradigan. */}
          <div className="mt-8 rounded-2xl border border-black/5 bg-surface p-4">
            <h2 className="text-sm font-bold text-text-primary">Atenciones sin cita en la agenda</h2>
            <p className="mt-1 text-sm text-text-muted">
              Pasaron, pero nadie las agendó: no tienen hora de la agenda, así que las horas de la
              tabla salen de cuándo se abrió y se cerró la atención. Están en el total y en la tabla
              de arriba; acá se listan aparte para que no se pasen por alto.
            </p>
            {datos.casosSinCita.length === 0 ? (
              <p className="mt-2 text-sm text-text-muted">
                Todas las atenciones del rango tienen su cita.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-text-primary">
                {datos.casosSinCita.map((c) => (
                  <li key={c.id}>
                    {formatearFechaCorta(c.fecha, zonaHoraria)} · {c.paciente_nombre}
                    {c.numero_expediente != null ? ` (expediente ${c.numero_expediente})` : ""} ·{" "}
                    {c.medico_nombre}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
