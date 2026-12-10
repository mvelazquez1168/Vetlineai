import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  KpiCard,
  LoadingState,
  MenuExportar,
  PageHeader,
  Select,
  Table,
  TiraIndicadores,
  useToast,
} from "../../components/ui";
import { SelectorPeriodo, Periodo, construirPeriodo } from "../../components/ui/SelectorPeriodo";
import { guardarComoArchivo } from "../../lib/descargas";
import { fechaHoyEnZona } from "../../lib/formatFecha";
import { colones } from "../../lib/colones";
import { useAuth } from "../../hooks/useAuth";
import { ReporteBasico as Datos, reportesApi } from "../../lib/reportesApi";

// ---------------------------------------------------------------------
// LA PANTALLA DE UN REPORTE BÁSICO — cola C, punto 28.
//
// UNA sola pantalla para los tres reportes nuevos, igual que
// `ReportesVentas` para los cinco de caja, y por el mismo motivo: el
// título, las columnas y su tipo **los declara el backend**, al lado de
// la consulta que los produce.
//
// Ese archivo lo aprendió a la mala: la pantalla derivaba las columnas
// de las claves de la primera fila y adivinaba qué era dinero con una
// expresión regular sobre el nombre, mientras la exportación tenía su
// propia lista. Dos listas que dejaron de coincidir.
// ---------------------------------------------------------------------

/**
 * LOS FILTROS PROPIOS DE CADA REPORTE.
 *
 * Van acá y no en el backend porque son de la pantalla; lo que el
 * backend valida es el VALOR (`agrupar` solo acepta día, semana o mes,
 * y nunca se interpola lo que llegue por la URL).
 */
const FILTROS: Record<string, "agrupar" | "tipoPreventivo" | "ninguno"> = {
  "ventas-por-periodo": "agrupar",
  "preventivos-aplicados": "tipoPreventivo",
  "preventivos-pendientes": "ninguno",
  "clientes-que-no-regresan": "ninguno",
};

/** Los que NO dependen del período: la foto es de hoy. */
const SIN_PERIODO = new Set(["preventivos-pendientes", "clientes-que-no-regresan"]);

export function ReporteBasicoPantalla() {
  const { cual = "" } = useParams();
  const toast = useToast();
  const { zonaHoraria } = useAuth();
  const [periodo, setPeriodo] = useState<Periodo>(() =>
    // SIN COMPARAR CON EL PERÍODO ANTERIOR: un reporte operativo se lee
    // para actuar hoy. La comparación es de los dashboards, que es otra
    // pregunta.
    construirPeriodo("mes", fechaHoyEnZona(zonaHoraria ?? undefined), false)
  );
  const [agrupar, setAgrupar] = useState("dia");
  const [tipo, setTipo] = useState("");
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);

  const opciones = useMemo(
    () => ({ desde: periodo.desde, hasta: periodo.hasta, agrupar, tipo: tipo || undefined }),
    [periodo.desde, periodo.hasta, agrupar, tipo]
  );

  useEffect(() => {
    if (!cual) return;
    setCargando(true);
    setError(null);
    reportesApi
      .basico(cual, opciones)
      .then(setDatos)
      .catch((e) => {
        // EL FALLO DE LA CARGA SE DICE, no se deja una tabla vacía: una
        // tabla sin filas y un reporte que no cargó son dos cosas
        // distintas y lo que hay que hacer es distinto.
        setError(e instanceof Error ? e.message : "No se pudo cargar el reporte.");
        setDatos(null);
      })
      .finally(() => setCargando(false));
  }, [cual, opciones]);

  const exportar = async (formato: "excel" | "pdf") => {
    setExportando(true);
    try {
      const { blob, filename } = await reportesApi.exportar(cual, opciones, formato);
      // EL NOMBRE PUEDE VENIR EN NULO —lo saca de la cabecera
      // `Content-Disposition`, que un proxy puede comerse—, y entonces
      // se arma acá con el reporte y el formato. Un archivo llamado
      // «null» es un archivo que nadie vuelve a encontrar.
      guardarComoArchivo(blob, filename ?? `${cual}.${formato === "excel" ? "xlsx" : "pdf"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo exportar.");
    } finally {
      setExportando(false);
    }
  };

  const filtro = FILTROS[cual] ?? "ninguno";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        titulo={datos?.titulo ?? "Reporte"}
        subtitulo={
          SIN_PERIODO.has(cual)
            ? "La foto de hoy: este reporte no depende del período."
            : `Del ${periodo.desde} al ${periodo.hasta}`
        }
        icono="reportes"
        modulo="pacientes"
        indicadores={
          datos?.totales && datos.totales.length > 0 ? (
            <TiraIndicadores>
              {datos.totales.map((t) => (
                <KpiCard
                  key={t.etiqueta}
                  titulo={t.etiqueta}
                  // EL DINERO SE FORMATEA COMO DINERO. El backend manda
                  // el número; cómo se escribe un colón lo decide un
                  // solo lugar (`lib/colones.ts`).
                  valor={
                    t.valor.includes(".") ? colones(Number(t.valor)) : t.valor
                  }
                  icono="reportes"
                  modulo="pacientes"
                  variacionPorcentaje={null}
                  detalle={t.detalle}
                />
              ))}
            </TiraIndicadores>
          ) : null
        }
      />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            {/* EL RANGO, CON LOS ATAJOS DEL MARCO. No se oculta en los
                reportes que no lo usan: se deshabilita y se dice por
                qué, porque un selector que desaparece parece un error de
                la pantalla. */}
            {!SIN_PERIODO.has(cual) && (
              <SelectorPeriodo valor={periodo} onCambio={setPeriodo} />
            )}
            {filtro === "agrupar" && (
              <Select
                name="agrupar-reporte"
                label="Agrupar por"
                value={agrupar}
                onChange={(e) => setAgrupar(e.target.value)}
                options={[
                  { value: "dia", label: "Día" },
                  { value: "semana", label: "Semana" },
                  { value: "mes", label: "Mes" },
                ]}
              />
            )}
            {filtro === "tipoPreventivo" && (
              <Select
                name="tipo-preventivo"
                label="Tipo"
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
                options={[
                  { value: "", label: "Vacunas y desparasitaciones" },
                  { value: "vacunacion", label: "Solo vacunas" },
                  { value: "desparasitacion", label: "Solo desparasitaciones" },
                ]}
              />
            )}
          </div>
          <MenuExportar
            onExportar={exportar}
            deshabilitado={exportando || !datos || datos.filas.length === 0}
          />
        </div>

        {datos?.nota && (
          <CardDescription className="mt-3">{datos.nota}</CardDescription>
        )}

        {cargando ? (
          <div className="mt-3">
            <LoadingState forma="lineas" cantidad={6} etiqueta="Armando el reporte…" />
          </div>
        ) : error ? (
          <p role="alert" className="mt-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">
            {error}
          </p>
        ) : !datos || datos.filas.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              titulo="Nada en este período"
              texto="Pruebe con un rango más amplio, o quite los filtros."
            />
          </div>
        ) : (
          <div className="mt-3">
            <Table<Record<string, string | number | null>>
              columns={datos.columnas.map((c) => ({
                key: c.clave,
                header: c.titulo,
                render: (f) => {
                  const v = f[c.clave];
                  if (v === null || v === undefined || v === "") return "—";
                  if (c.tipo === "dinero") return colones(Number(v));
                  return String(v);
                },
              }))}
              data={datos.filas}
              // LA CLAVE ES `_fila`, que el backend le pone a cada fila.
              //
              // Acá decía `JSON.stringify(f)` con el argumento de que la
              // fila entera era «lo único estable». No lo es: dos filas
              // idénticas —dos Bravecto del mismo paciente con la misma
              // fecha próxima— dan la misma clave, y React avisa que
              // puede omitir o duplicar una de las dos. En un reporte,
              // una fila omitida es un número equivocado.
              rowKey={(f) => String(f._fila)}
              emptyMessage="Nada en este período."
            />
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>¿Buscaba otro reporte?</CardTitle>
        <CardDescription>
          En <a className="underline" href="/reportes?tab=catalogo">Reportes › Catálogo</a> están
          todos, agrupados por área y con un buscador.
        </CardDescription>
      </Card>
    </div>
  );
}
