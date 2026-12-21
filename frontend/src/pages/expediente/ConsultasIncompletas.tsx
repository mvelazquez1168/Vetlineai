import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Card, PageHeader, Select, useToast } from "../../components/ui";
import { atencionApi } from "../../lib/expedienteApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// LAS CONSULTAS QUE QUEDARON A MEDIO LLENAR — D-042, 17/12
// ---------------------------------------------------------------------
//
// POR QUÉ EXISTE. Desde el 17/12 el cierre de la atención no se bloquea
// nunca: lo que falte se anota y la consulta queda marcada. Eso sirve
// solo si alguien lo puede leer, y hasta esta pantalla la marca vivía en
// una columna que ninguna vista mostraba —que es igual a no tenerla—.
//
// EL CASO QUE APURA ES EL CONTROLADO. Un asiento del libro sin lote hay
// que completarlo ANTES del arqueo; los demás faltantes —la evaluación,
// el diagnóstico— son calidad del expediente y pueden esperar al final
// del día. Por eso el filtro arranca mostrando todo pero ofrece
// «Solo las que tocan el libro», y esas van con su marca roja.
//
// NO SE EDITA DESDE ACÁ. Una atención firmada no se edita: la corrección
// es una adenda, y eso no cambia. Esta pantalla lleva a la consulta.
// ---------------------------------------------------------------------

interface Fila {
  id: string;
  numero: number | null;
  pacienteId: string;
  paciente: string;
  propietario: string | null;
  medico: string | null;
  cerradaEn: string;
  faltantes: string[];
  tocaElLibro: boolean;
}

const RANGOS = [
  { value: "7", label: "Últimos 7 días" },
  { value: "30", label: "Últimos 30 días" },
  { value: "90", label: "Últimos 90 días" },
  { value: "", label: "Todas" },
];

export default function ConsultasIncompletas() {
  const toast = useToast();
  // LA FECHA EN LA ZONA DE LA CLÍNICA, no en la del navegador (V-011).
  const { user } = useAuth();
  const [filas, setFilas] = useState<Fila[]>([]);
  const [dias, setDias] = useState("30");
  const [soloControlados, setSoloControlados] = useState(false);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    // EL «DESDE» SE CALCULA ACÁ Y VIAJA COMO FECHA, no como «30 días»:
    // el servidor no tiene por qué saber qué significa «últimos 30» para
    // esta pantalla, y así el mismo endpoint sirve a cualquier rango.
    const desde =
      dias === ""
        ? undefined
        : new Date(Date.now() - Number(dias) * 24 * 3600 * 1000).toISOString();
    atencionApi
      .incompletas({ desde, soloControlados })
      .then((r) => setFilas(r.atenciones))
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setCargando(false));
  }, [dias, soloControlados, toast]);

  const delLibro = filas.filter((f) => f.tocaElLibro).length;

  return (
    <div>
      <PageHeader
        titulo="Consultas por completar"
        subtitulo="Se cerraron con algo sin llenar. La consulta está firmada; lo que falta se corrige con una adenda."
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Select
            label="Cerradas en"
            value={dias}
            onChange={(e) => setDias(e.target.value)}
            options={RANGOS}
          />
        </div>
        <label className="mb-2 flex items-center gap-2 text-sm text-text-secondary">
          <input
            type="checkbox"
            checked={soloControlados}
            onChange={(e) => setSoloControlados(e.target.checked)}
          />
          Solo las que tocan el libro de controlados
        </label>
      </div>

      {/* LO QUE APURA, ARRIBA Y CONTADO. Sin este número hay que leer la
          tabla entera para saber si hay algo que no puede esperar. */}
      {delLibro > 0 && !soloControlados && (
        <p className="mb-3 rounded-xl border border-error/40 bg-error/10 p-3 text-sm text-text-secondary">
          <strong>{delLibro}</strong>{" "}
          {delLibro === 1 ? "consulta tiene" : "consultas tienen"} un medicamento controlado sin los
          datos que exige el libro. Eso se completa <strong>antes del próximo arqueo</strong>.
        </p>
      )}

      {cargando ? (
        <p className="text-sm text-text-muted">Buscando…</p>
      ) : filas.length === 0 ? (
        <Card>
          <p className="text-sm text-text-secondary">
            No hay consultas por completar en este rango. Es lo que se espera: la marca aparece solo
            cuando alguien cierra con algo sin llenar.
          </p>
        </Card>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead>
              <tr className="border-b border-black/10 text-left text-text-muted">
                <th className="py-2 pr-3 font-medium">Paciente</th>
                <th className="py-2 pr-3 font-medium">Cliente</th>
                <th className="py-2 pr-3 font-medium">Médico</th>
                <th className="py-2 pr-3 font-medium">Cerrada</th>
                <th className="py-2 pr-3 font-medium">Qué le falta</th>
                <th className="py-2 font-medium"> </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} className="border-b border-black/5 align-top">
                  <td className="py-2 pr-3">
                    <span className="font-medium text-text-primary">{f.paciente}</span>
                    {f.numero !== null && (
                      <span className="block text-xs text-text-muted">N.º {f.numero}</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-text-secondary">{f.propietario ?? "—"}</td>
                  <td className="py-2 pr-3 text-text-secondary">{f.medico ?? "—"}</td>
                  <td className="py-2 pr-3 whitespace-nowrap text-text-secondary">
                    {formatearFechaCorta(f.cerradaEn, user?.zonaHoraria)}
                  </td>
                  <td className="py-2 pr-3">
                    {f.tocaElLibro && (
                      <Badge variant="error">Libro de controlados</Badge>
                    )}
                    <ul className="mt-1 space-y-0.5 text-text-secondary">
                      {f.faltantes.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    <Link
                      to={`/pacientes/${f.pacienteId}`}
                      className="text-sm font-semibold text-accent hover:underline"
                    >
                      Abrir la ficha →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
