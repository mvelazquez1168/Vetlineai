import { useEffect, useState } from "react";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { fechaHoyEnZona } from "../../lib/formatFecha";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  Table,
  Tabs,
  useToast,
} from "../../components/ui";
import { KpiCard } from "../../components/ui/KpiCard";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { MenuExportar } from "../../components/ui/MenuExportar";
import { ChartBarras, ChartLinea, ChartProyeccion } from "../../components/ui/charts";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  Alcance,
  CompraEstacional,
  Evento,
  FilaResumen,
  Indice,
  PicoOValle,
  RespuestaEstado,
  RespuestaIndices,
  RespuestaMapa,
  RespuestaPronostico,
  RespuestaResumen,
  RespuestaTendencia,
  estacionalidadApi,
} from "../../lib/estacionalidadApi";
import { ETIQUETA_LINEA_NEGOCIO, LineaNegocio, colorDeLinea } from "../../lib/paletaDatos";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";

// ---------------------------------------------------------------------
// REPORTES › VENTAS Y ESTACIONALIDAD — prompt 13b, §8.
//
// Seis pestañas: Resumen, Estacionalidad, Día y hora, Tendencia,
// Proyección y Calendario de picos. Detrás de `ventas.analisis_ver`
// (dirección y contador).
//
// LO QUE ESTA PANTALLA TIENE QUE HACER BIEN, Y NO ES DIBUJAR:
//
//   1. DECIR DESDE CUÁNDO HAY DATOS Y CUÁNDO SE CALCULÓ. Un índice
//      estacional sin fecha de cálculo es una opinión. Va al pie, en
//      todas las pestañas, desde un solo componente.
//   2. NO MOSTRAR UN NÚMERO SIN HISTORIA. Con menos de 24 meses no hay
//      índices, y la pantalla dice cuántos meses hay y cuántos faltan,
//      en vez de dibujar un gráfico plano que se lee como «no hay
//      estacionalidad».
//   3. DISTINGUIR LO MEDIDO DE LO ESTIMADO. Lo real va continuo, lo
//      proyectado en trazos, y la banda del rango está siempre: una
//      línea de proyección sola se lee como un dato.
//   4. DECIR QUE ESTE TOTAL NO ES EL DEL DASHBOARD. Son dos
//      definiciones —cargos por su día contra comprobantes por su fecha
//      de emisión— y la diferencia se muestra con su motivo.
// ---------------------------------------------------------------------

const MESES = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "set", "oct", "nov", "dic",
];

const MESES_LARGOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const etiquetaLinea = (l: string) =>
  ETIQUETA_LINEA_NEGOCIO[l as LineaNegocio] ?? (l === "sin_linea" ? "Sin línea" : l);

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const mesCorto = (iso: string) =>
  `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`;

const porcentaje = (n: number | null) =>
  n === null ? "—" : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)} %`;

/** El índice como se lee: 1,28 → «+28 %». */
const comoIndice = (n: number) =>
  `${n >= 1 ? "+" : ""}${Math.round((n - 1) * 100)} %`;

const COLOR_CONFIANZA: Record<string, "success" | "warning" | "neutral"> = {
  alta: "success",
  media: "warning",
  baja: "neutral",
};

/**
 * Las pestañas, UNA SOLA VEZ: las dibuja `Tabs` y las traduce el
 * contexto que recibe el asesor. Dos listas se separan.
 */
const PESTANAS = [
  { clave: "resumen", etiqueta: "Resumen" },
  { clave: "estacionalidad", etiqueta: "Estacionalidad" },
  { clave: "diahora", etiqueta: "Día y hora" },
  { clave: "tendencia", etiqueta: "Tendencia" },
  { clave: "proyeccion", etiqueta: "Proyección" },
  { clave: "picos", etiqueta: "Calendario de picos" },
];

export function VentasEstacionalidad() {
  const toast = useToast();
  const [estado, setEstado] = useState<RespuestaEstado | null>(null);
  const [recalculando, setRecalculando] = useState(false);
  const [desde, setDesde] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 12);
    return d.toISOString().slice(0, 10);
  });
  const [hasta, setHasta] = useState(() => fechaHoyEnZona(undefined));

  const cargarEstado = () => {
    estacionalidadApi
      .estado()
      .then(setEstado)
      .catch((e) => toast.error((e as Error).message));
  };

  useEffect(() => {
    cargarEstado();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // EL ASESOR SABE EN QUÉ PESTAÑA ESTÁ (urgente del 2026-12-01). Antes
  // el aviso del panel mostraba la ruta cruda y el asesor no podia saber
  // que la persona estaba mirando Tendencia.
  useContextoDeTabs({
    nombre: "Reportes › Ventas y estacionalidad",
    pestanas: PESTANAS,
    porDefecto: "resumen",
    desde,
    hasta,
  });

  return (
    <div>
      <PageHeader
        titulo="Ventas y estacionalidad"
        subtitulo="Cuánto se vende, cuándo, qué crece de verdad y cuánto se espera vender."
        accion={
          <Button
            variant="secondary"
            disabled={recalculando}
            onClick={async () => {
              setRecalculando(true);
              try {
                const r = await estacionalidadApi.recalcular();
                toast.exito(
                  `Listo: ${r.meses} mes(es) de historia, ${r.conIndices} serie(s) con índices y ` +
                    `${r.pronosticos} proyección(es).` +
                    (r.sinDatos > 0 ? ` ${r.sinDatos} sin historia suficiente.` : "")
                );
                cargarEstado();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setRecalculando(false);
              }
            }}
          >
            {recalculando ? "Recalculando…" : "Recalcular ahora"}
          </Button>
        }
      />

      {/* SIN HISTORIA SUFICIENTE, EL AVISO VA ARRIBA Y NO ESCONDIDO EN
          CADA PESTAÑA: es lo primero que explica por qué media pantalla
          está vacía. */}
      {estado && !estado.alcanza.indicesMensuales ? (
        <div className="mt-4 rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-text-primary">
          <strong>Todavía no hay estacionalidad.</strong> Hay{" "}
          {estado.estado?.meses ?? 0} mes(es) de ventas cargadas y se necesitan{" "}
          {estado.minimos.meses}: faltan {estado.alcanza.faltanMeses}. Con menos de dos años, el
          «índice de diciembre» es el diciembre que tocó. El mínimo se cambia en{" "}
          <strong>Administración › Políticas</strong>.
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-text-primary">Desde</span>
          <input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-text-primary">Hasta</span>
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
        </label>
      </div>

      <div className="mt-4">
        <Tabs pestanas={PESTANAS} porDefecto="resumen">
          {(activa) => (
            <>
              {activa === "resumen" && <Resumen desde={desde} hasta={hasta} />}
              {activa === "estacionalidad" && <Estacionalidad />}
              {activa === "diahora" && <DiaYHora desde={desde} hasta={hasta} />}
              {activa === "tendencia" && <Tendencia desde={desde} hasta={hasta} />}
              {activa === "proyeccion" && <Proyeccion />}
              {activa === "picos" && <CalendarioDePicos />}
            </>
          )}
        </Tabs>
      </div>

      <PieDelCalculo estado={estado} />
    </div>
  );
}

// ---------------------------------------------------------------------
// EL PIE, QUE VA EN TODAS LAS PESTAÑAS
// ---------------------------------------------------------------------

/**
 * Desde cuándo hay datos, cuándo se calculó y en qué se diferencia del
 * dashboard.
 *
 * Está UNA VEZ y al pie de la pantalla, no copiado en cada pestaña: lo
 * que hay que evitar es que una pestaña lo muestre y otra no, porque
 * entonces la pestaña sin fecha de cálculo parece la actualizada.
 */
function PieDelCalculo({ estado }: { estado: RespuestaEstado | null }) {
  if (!estado?.estado) return null;
  const e = estado.estado;
  return (
    <div className="mt-6 space-y-1 rounded-xl border border-black/5 bg-surface p-3 text-xs text-text-muted">
      <p>
        <strong className="text-text-primary">Datos desde</strong>{" "}
        {e.primerDia ?? "—"} hasta {e.ultimoDia ?? "—"} ({e.meses} meses, {e.cargos} cargos).
        Calculado el{" "}
        {e.calculadoEn ? new Date(e.calculadoEn).toLocaleString("es-CR") : "—"}.
      </p>
      <p>{e.lecturaDiferencia}</p>
    </div>
  );
}

function AvisoSinHistoria({ lectura }: { lectura: string }) {
  return (
    <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-text-primary">
      <strong>Datos insuficientes.</strong> {lectura}
    </div>
  );
}

// ---------------------------------------------------------------------
// 1. RESUMEN
// ---------------------------------------------------------------------

function Resumen({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const { zonaHoraria } = useAuth();
  void zonaHoraria;
  const [eje, setEje] = useState("linea");
  const [datos, setDatos] = useState<RespuestaResumen | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    estacionalidadApi
      .resumen(desde, hasta, eje)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta, eje]);

  if (cargando) return <LoadingState />;
  if (!datos) return <EmptyState titulo="No se pudo cargar el resumen." />;

  const d = datos.descomposicion;
  const ticket = datos.totales.cargos > 0 ? datos.totales.monto / datos.totales.cargos : 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard titulo="Venta del período" valor={colones(datos.totales.monto)} metrica="ingresos" />
        <KpiCard titulo="Transacciones" valor={String(datos.totales.cargos)} metrica="atenciones" />
        <KpiCard titulo="Ticket promedio" valor={colones(ticket)} metrica="ticket_promedio" />
        <KpiCard
          titulo="Contra el año anterior"
          valor={porcentaje(
            datos.filas.reduce((a, f) => a + f.anterior, 0) > 0
              ? (datos.totales.monto - datos.filas.reduce((a, f) => a + f.anterior, 0)) /
                  datos.filas.reduce((a, f) => a + f.anterior, 0)
              : null
          )}
          metrica="ingresos"
        />
      </div>

      {/* LA DESCOMPOSICIÓN: ¿viene más gente o cada uno gasta más? Es la
          pregunta que el total no contesta. */}
      <Card>
        <CardTitle>¿Por qué cambió la venta?</CardTitle>
        <CardDescription>{d.lectura}</CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Dato etiqueta="Por más o menos transacciones" valor={colones(d.porTransacciones)} />
          <Dato etiqueta="Por el ticket" valor={colones(d.porTicket)} />
          <Dato
            etiqueta="Residuo"
            valor={colones(d.residuo)}
            nota="Lo que la aritmética no atribuye a ninguno de los dos. Se muestra en vez de repartirlo."
          />
        </div>
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-text-primary">Ver por</span>
          <Select
            value={eje}
            onChange={(e) => setEje(e.target.value)}
            options={[
              { value: "linea", label: "Línea de negocio" },
              { value: "categoria", label: "Categoría de producto" },
              { value: "producto", label: "Producto" },
              { value: "servicio", label: "Servicio" },
              { value: "medico", label: "Médico" },
            ]}
          />
        </label>
        <MenuExportar
          onExportar={async (formato) => {
            try {
              const { blob, filename } = await estacionalidadApi.exportarResumen(
                desde,
                hasta,
                eje,
                formato
              );
              guardarComoArchivo(
                blob,
                filename ?? `ventas-${eje}.${formato === "excel" ? "xlsx" : "pdf"}`
              );
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        />
      </div>

      {datos.filas.length > 0 ? (
        <ChartBarras
          datos={datos.filas.slice(0, 12).map((f) => ({
            etiqueta: eje === "linea" ? etiquetaLinea(f.clave) : f.etiqueta,
            valor: f.monto,
            color: eje === "linea" ? colorDeLinea(f.clave) : undefined,
            clave: f.clave,
          }))}
          formatearValor={colones}
          alto={260}
        />
      ) : null}

      <Table<FilaResumen>
        columns={[
          {
            key: "etiqueta",
            header: "Concepto",
            render: (f) => (eje === "linea" ? etiquetaLinea(f.clave) : f.etiqueta),
          },
          { key: "monto", header: "Venta", render: (f) => colones(f.monto) },
          {
            key: "unidades",
            header: "Unidades",
            render: (f) => f.unidades.toLocaleString("es-CR"),
          },
          { key: "cargos", header: "Transacciones", render: (f) => String(f.cargos) },
          {
            key: "margen",
            header: "Margen",
            // EL MARGEN DESCONOCIDO SE DICE, no se muestra como el
            // ingreso entero: eso afirmaría que el producto no costó nada.
            render: (f) =>
              f.margen === null ? (
                <span className="text-text-muted">
                  sin costo en {f.sinCosto} cargo(s)
                </span>
              ) : (
                colones(f.margen)
              ),
          },
          { key: "anterior", header: "Año anterior", render: (f) => colones(f.anterior) },
          {
            key: "variacion",
            header: "Variación",
            render: (f) =>
              f.variacion === null ? (
                <span className="text-text-muted">sin base</span>
              ) : (
                <span
                  className={
                    f.variacion > 0 ? "text-exito" : f.variacion < 0 ? "text-error" : ""
                  }
                >
                  {porcentaje(f.variacion)}
                </span>
              ),
          },
        ]}
        data={datos.filas}
        rowKey={(f) => f.clave}
        emptyMessage="No hubo ventas en el período."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Lo que más creció</CardTitle>
          <ListaDeVariacion filas={datos.crecimientos} eje={eje} />
        </Card>
        <Card>
          <CardTitle>Lo que más cayó</CardTitle>
          <ListaDeVariacion filas={datos.caidas} eje={eje} />
        </Card>
      </div>
    </div>
  );
}

function ListaDeVariacion({ filas, eje }: { filas: FilaResumen[]; eje: string }) {
  if (filas.length === 0) {
    return <CardDescription>No hay nada con base de comparación.</CardDescription>;
  }
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {filas.map((f) => (
        <li key={f.clave} className="flex items-center justify-between gap-2">
          <span>{eje === "linea" ? etiquetaLinea(f.clave) : f.etiqueta}</span>
          <span className={(f.variacion ?? 0) > 0 ? "text-exito" : "text-error"}>
            {porcentaje(f.variacion)} · {colones(f.monto)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Dato({
  etiqueta,
  valor,
  nota,
}: {
  etiqueta: string;
  valor: string;
  nota?: string;
}) {
  return (
    <div className="rounded-lg border border-black/5 bg-background p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{etiqueta}</p>
      <p className="mt-1 text-lg font-semibold text-text-primary">{valor}</p>
      {nota ? <p className="mt-1 text-xs text-text-muted">{nota}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------
// 2. ESTACIONALIDAD
// ---------------------------------------------------------------------

function Estacionalidad() {
  const toast = useToast();
  const [alcance, setAlcance] = useState<Alcance>("total");
  const [clave, setClave] = useState("");
  const [lineas, setLineas] = useState<string[]>([]);
  const [datos, setDatos] = useState<RespuestaIndices | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    // Las líneas disponibles salen del resumen del último año: es la
    // lista que ya existe, y pedir un endpoint propio para esto sería
    // una segunda fuente de «qué líneas tiene la clínica».
    const hoy = fechaHoyEnZona(undefined);
    const hace = new Date();
    hace.setFullYear(hace.getFullYear() - 1);
    estacionalidadApi
      .resumen(hace.toISOString().slice(0, 10), hoy, "linea")
      .then((r) => setLineas(r.filas.map((f) => f.clave)))
      .catch(() => setLineas([]));
  }, []);

  useEffect(() => {
    setCargando(true);
    estacionalidadApi
      .indices(alcance, clave)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alcance, clave]);

  if (cargando) return <LoadingState />;
  if (!datos) return <EmptyState titulo="No se pudieron cargar los índices." />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-text-primary">Serie</span>
          <Select
            value={alcance === "total" ? "total" : `linea:${clave}`}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "total") {
                setAlcance("total");
                setClave("");
              } else {
                setAlcance("linea");
                setClave(v.slice("linea:".length));
              }
            }}
            options={[
              { value: "total", label: "Toda la clínica" },
              ...lineas.map((l) => ({ value: `linea:${l}`, label: etiquetaLinea(l) })),
            ]}
          />
        </label>
      </div>

      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>Cómo se lee un índice.</strong> Es un multiplicador sobre un mes normal: 1,28
        quiere decir que ese mes suele vender un 28 % más. Los doce índices promedian 1, así que
        aplicarlos no cambia el total del año: lo reparten.
      </div>

      {datos.datosInsuficientes ? (
        <AvisoSinHistoria lectura={datos.datosInsuficientes.lectura} />
      ) : (
        <>
          <Card>
            <CardTitle>
              Por mes del año{" "}
              <QueSignifica clave="ventas.estacionalidad" que="el índice estacional" />
            </CardTitle>
            <CardDescription>
              Cada mes contra un mes promedio, descontado el crecimiento de la clínica.
            </CardDescription>
            <ChartBarras
              datos={datos.mes.map((i) => ({
                etiqueta: MESES[Number(i.periodo) - 1],
                valor: i.indice,
                color: alcance === "linea" ? colorDeLinea(clave) : undefined,
                clave: i.periodo,
              }))}
              formatearValor={(v) => v.toFixed(2)}
              alto={240}
            />
            <TablaDeIndices
              indices={datos.mes}
              etiqueta={(p) => MESES_LARGOS[Number(p) - 1]}
              nombreColumna="Mes"
            />
          </Card>

          {datos.quincena.length > 0 ? (
            <Card>
              <CardTitle>Por quincena</CardTitle>
              <CardDescription>
                El efecto del pago de salarios. Se compara el promedio por día de cada quincena,
                no el total: febrero tiene 13 días en la segunda y diciembre 16.
              </CardDescription>
              <TablaDeIndices
                indices={datos.quincena}
                etiqueta={(p) => (p === "1" ? "Del 1 al 15" : "Del 16 en adelante")}
                nombreColumna="Quincena"
              />
            </Card>
          ) : null}

          {datos.diaSemana.length > 0 ? (
            <Card>
              <CardTitle>Por día de la semana</CardTitle>
              <CardDescription>
                Los feriados en que la clínica cierra quedan afuera: si no, un lunes feriado
                diría que «los lunes son flojos».
              </CardDescription>
              <TablaDeIndices
                indices={datos.diaSemana}
                etiqueta={(p) => DIAS[Number(p)]}
                nombreColumna="Día"
              />
            </Card>
          ) : null}

          {datos.evento.length > 0 ? (
            <Card>
              <CardTitle>Efecto de los eventos</CardTitle>
              <CardDescription>
                La venta de los días del evento contra los mismos días de la semana en las cuatro
                semanas anteriores y posteriores. No contra el promedio del año: eso mezclaría el
                evento con el mes.
              </CardDescription>
              <TablaDeIndices
                indices={datos.evento}
                etiqueta={(p) => p.replace(/_/g, " ")}
                nombreColumna="Evento"
              />
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

function TablaDeIndices({
  indices,
  etiqueta,
  nombreColumna,
}: {
  indices: Indice[];
  etiqueta: (periodo: string) => string;
  nombreColumna: string;
}) {
  return (
    <div className="mt-3">
      <Table<Indice>
        columns={[
          { key: "periodo", header: nombreColumna, render: (i) => etiqueta(i.periodo) },
          {
            key: "indice",
            header: "Índice",
            render: (i) => (
              <span className="font-semibold">
                {i.indice.toFixed(2)}{" "}
                <span className="font-normal text-text-muted">({comoIndice(i.indice)})</span>
              </span>
            ),
          },
          { key: "n", header: "Observaciones", render: (i) => String(i.n) },
          {
            key: "variacion",
            header: "Dispersión",
            // LA DISPERSIÓN VIAJA CON EL ÍNDICE: un diciembre que a
            // veces es 1,6 y a veces 0,9 tiene un promedio inútil, y sin
            // esta columna no habría forma de notarlo.
            render: (i) =>
              i.variacion === null ? (
                <span className="text-text-muted">—</span>
              ) : (
                `±${(i.variacion * 100).toFixed(0)} %`
              ),
          },
          {
            key: "confianza",
            header: "Confianza",
            render: (i) => <Badge variant={COLOR_CONFIANZA[i.confianza]}>{i.confianza}</Badge>,
          },
        ]}
        data={indices}
        rowKey={(i) => `${i.periodicidad}-${i.periodo}`}
        emptyMessage="Sin índices para este eje."
      />
    </div>
  );
}

// ---------------------------------------------------------------------
// 3. DÍA Y HORA
// ---------------------------------------------------------------------

function DiaYHora({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const [datos, setDatos] = useState<RespuestaMapa | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    estacionalidadApi
      .mapaDiaHora(desde, hasta)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta]);

  if (cargando) return <LoadingState />;
  if (!datos) return <EmptyState titulo="No se pudo cargar el mapa." />;

  const horas: number[] = [];
  for (let h = datos.horaDesde; h <= datos.horaHasta; h++) horas.push(h);

  const porCelda = new Map(datos.celdas.map((c) => [`${c.dow}:${c.hora}`, c]));
  const porFranja = new Map(datos.capacidad.franjas.map((f) => [`${f.dow}:${f.hora}`, f]));
  const maximo = Math.max(1, ...datos.celdas.map((c) => c.monto));

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        {datos.capacidad.lectura}
      </div>

      <Card>
        <CardTitle>
          Venta por día y hora{" "}
          <QueSignifica clave="ventas.dia_hora" que="el día y la hora de la demanda" />
        </CardTitle>
        <CardDescription>
          La intensidad es el monto vendido en esa franja. El borde marca lo que la demanda dice
          contra la capacidad: rojo saturada, ámbar ociosa, gris cerrada.
        </CardDescription>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full border-separate" style={{ borderSpacing: 2 }}>
            <thead>
              <tr>
                <th className="px-2 py-1 text-left text-xs font-semibold text-text-muted">Día</th>
                {horas.map((h) => (
                  <th key={h} className="px-1 py-1 text-xs font-semibold text-text-muted">
                    {h}h
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4, 5, 6, 0].map((dow) => (
                <tr key={dow}>
                  <th className="px-2 py-1 text-left text-xs font-semibold text-text-primary">
                    {DIAS[dow]}
                  </th>
                  {horas.map((h) => {
                    const c = porCelda.get(`${dow}:${h}`);
                    const f = porFranja.get(`${dow}:${h}`);
                    const intensidad = c ? Math.min(1, c.monto / maximo) : 0;
                    const borde =
                      f?.clase === "saturada"
                        ? "#B42318"
                        : f?.clase === "ociosa"
                          ? "#B45309"
                          : f?.clase === "cerrada"
                            ? "rgba(0,0,0,0.12)"
                            : "transparent";
                    return (
                      <td
                        key={h}
                        title={
                          f?.lectura ??
                          (c ? `${colones(c.monto)} en ${c.cargos} cargo(s)` : "Sin ventas")
                        }
                        className="h-8 w-10 rounded text-center text-[10px] text-text-primary"
                        style={{
                          backgroundColor: `rgb(30 91 255 / ${(0.06 + intensidad * 0.5).toFixed(2)})`,
                          boxShadow: `inset 0 0 0 1.5px ${borde}`,
                        }}
                      >
                        {c && c.cargos > 0 ? c.cargos : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {datos.capacidad.horarioConfigurado ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardTitle>Franjas que se saturan</CardTitle>
            <ListaDeFranjas
              franjas={datos.capacidad.franjas.filter((f) => f.clase === "saturada")}
              vacio="Ninguna franja se sale de lo típico."
            />
          </Card>
          <Card>
            <CardTitle>Franjas con capacidad ociosa</CardTitle>
            <ListaDeFranjas
              franjas={datos.capacidad.franjas.filter((f) => f.clase === "ociosa")}
              vacio="Ninguna franja abierta está por debajo de la mitad de lo típico."
            />
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function ListaDeFranjas({ franjas, vacio }: { franjas: FranjaDeLista[]; vacio: string }) {
  if (franjas.length === 0) return <CardDescription>{vacio}</CardDescription>;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {franjas.slice(0, 10).map((f) => (
        <li key={`${f.dow}:${f.hora}`}>
          <strong>
            {f.dia} {f.hora}:00
          </strong>{" "}
          — {f.demanda.toFixed(1)} cargos/día
        </li>
      ))}
    </ul>
  );
}

type FranjaDeLista = RespuestaMapa["capacidad"]["franjas"][number];

// ---------------------------------------------------------------------
// 4. TENDENCIA
// ---------------------------------------------------------------------

function Tendencia({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const [datos, setDatos] = useState<RespuestaTendencia | null>(null);
  const [cargando, setCargando] = useState(true);
  const [marcando, setMarcando] = useState<string | null>(null);

  const cargar = () => {
    setCargando(true);
    estacionalidadApi
      .tendencia("total", "", desde, hasta)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [desde, hasta]);

  if (cargando) return <LoadingState />;
  if (!datos) return <EmptyState titulo="No se pudo cargar la tendencia." />;

  const conDes = datos.serie.filter((s) => s.desestacionalizado !== null);

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>
          Lo observado y lo desestacionalizado{" "}
          <QueSignifica clave="ventas.desestacionalizado" que="el gráfico desestacionalizado" />
        </CardTitle>
        <CardDescription>
          La línea desestacionalizada es la venta de cada mes dividida por su índice: cuánto se
          habría vendido si hubiera sido un mes promedio. Es la que contesta «¿crece de verdad o
          solo tuvo un buen diciembre?».
        </CardDescription>
        {conDes.length === 0 ? (
          <AvisoSinHistoria
            lectura="Todavía no hay índices, así que no se puede desestacionalizar. Hacen falta dos años de ventas."
          />
        ) : (
          <ChartLinea
            etiquetas={datos.serie.map((s) => mesCorto(s.mes))}
            series={[
              {
                nombre: "Observado",
                valores: datos.serie.map((s) => s.observado),
              },
              {
                nombre: "Desestacionalizado",
                valores: datos.serie.map((s) => s.desestacionalizado ?? 0),
              },
            ]}
            formatearValor={colones}
            alto={280}
          />
        )}
      </Card>

      <Card>
        <CardTitle>
          Qué crece y qué cae, por línea{" "}
          <QueSignifica clave="ventas.crece_cae" que="la tendencia por línea" />
        </CardTitle>
        <CardDescription>
          La pendiente se mide sobre la serie desestacionalizada. Lo que no se distingue del ruido
          se dice así, en vez de presentarse como crecimiento.
        </CardDescription>
        <div className="mt-3">
          <Table<RespuestaTendencia["porLinea"][number]>
            columns={[
              { key: "linea", header: "Línea", render: (t) => etiquetaLinea(t.linea) },
              {
                key: "pendienteRelativa",
                header: "Por año",
                render: (t) =>
                  !t.significativa ? (
                    <span className="text-text-muted">oscila</span>
                  ) : (
                    <span className={(t.pendienteAnual ?? 0) > 0 ? "text-exito" : "text-error"}>
                      {porcentaje(t.pendienteRelativa)}
                    </span>
                  ),
              },
              {
                key: "pendienteAnual",
                header: "En colones",
                render: (t) =>
                  t.pendienteAnual === null || !t.significativa
                    ? "—"
                    : colones(t.pendienteAnual),
              },
              { key: "meses", header: "Meses", render: (t) => String(t.meses) },
              { key: "lectura", header: "Qué significa", render: (t) => t.lectura },
            ]}
            data={datos.porLinea}
            rowKey={(t) => t.linea}
            emptyMessage="Todavía no hay series desestacionalizadas por línea."
          />
        </div>
      </Card>

      {datos.quiebres.length > 0 ? (
        <Card>
          <CardTitle>Cambios de comportamiento</CardTitle>
          <ul className="mt-2 space-y-2 text-sm">
            {datos.quiebres.map((q) => (
              <li key={`${q.clase}-${q.mes}`} className="rounded-lg bg-background p-3">
                <Badge variant="warning">{q.clase === "nivel" ? "cambio de nivel" : "cambio de patrón"}</Badge>{" "}
                {q.lectura}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardTitle>Meses atípicos</CardTitle>
        <CardDescription>
          El sistema los <strong>propone</strong>; excluirlos es una decisión suya. Mientras estén
          sin excluir, cuentan como cualquier otro mes.
        </CardDescription>
        <div className="mt-3">
          <Table<RespuestaTendencia["atipicos"][number]>
            columns={[
              {
                key: "mes",
                header: "Mes",
                render: (a) => `${MESES_LARGOS[Number(a.mes.slice(5, 7)) - 1]} de ${a.mes.slice(0, 4)}`,
              },
              { key: "motivo", header: "Por qué", render: (a) => a.motivo },
              {
                key: "excluido",
                header: "Estado",
                render: (a) =>
                  a.excluido ? (
                    <Badge variant="neutral">excluido del cálculo</Badge>
                  ) : (
                    <Badge variant="warning">propuesto, todavía cuenta</Badge>
                  ),
              },
              {
                key: "accion",
                header: "",
                render: (a) => (
                  <Button
                    variant="secondary"
                    disabled={marcando === a.mes}
                    onClick={async () => {
                      setMarcando(a.mes);
                      try {
                        await estacionalidadApi.marcarAtipico(a.mes, !a.excluido);
                        toast.exito(
                          a.excluido
                            ? "El mes vuelve a contar y los índices se recalcularon."
                            : "El mes queda excluido y los índices se recalcularon."
                        );
                        cargar();
                      } catch (err) {
                        toast.error((err as Error).message);
                      } finally {
                        setMarcando(null);
                      }
                    }}
                  >
                    {a.excluido ? "Volver a incluir" : "Excluir del cálculo"}
                  </Button>
                ),
              },
            ]}
            data={datos.atipicos}
            rowKey={(a) => a.mes}
            emptyMessage="Ningún mes se aparta de lo esperado."
          />
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------
// 5. PROYECCIÓN
// ---------------------------------------------------------------------

function Proyeccion() {
  const toast = useToast();
  const [datos, setDatos] = useState<RespuestaPronostico | null>(null);
  const [cargando, setCargando] = useState(true);
  const [nuevo, setNuevo] = useState({ desde: "", factor: "", motivo: "" });
  const [guardando, setGuardando] = useState(false);

  const cargar = () => {
    setCargando(true);
    estacionalidadApi
      .pronostico("total", "", "mes")
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // LOS HOOKS VAN ANTES DE CUALQUIER RETORNO TEMPRANO. Es la regla de
  // React y ESLint la hace fallar el build; ya rompió la ficha del
  // paciente una vez por ponerlos debajo de un `if`.
  const agregarSupuesto = async () => {
    setGuardando(true);
    try {
      await estacionalidadApi.guardarSupuesto({
        alcance: "total",
        clave: "",
        desde: nuevo.desde,
        factor: Number(nuevo.factor.replace(",", ".")),
        motivo: nuevo.motivo,
      });
      toast.exito("Supuesto agregado. Recalcule para verlo en el gráfico.");
      setNuevo({ desde: "", factor: "", motivo: "" });
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  // EL SUPUESTO A MEDIO ESCRIBIR SE AVISA (guía §4.7). No es un formulario
  // largo, pero es el único campo de esta pantalla que ESCRIBE, y lo que
  // se perdería no es un filtro: es un ajuste con su motivo, que es
  // justamente lo que cuesta volver a redactar.
  const { dialogo } = useCambiosSinGuardar({
    hayCambios: nuevo.desde !== "" || nuevo.factor !== "" || nuevo.motivo !== "",
    onGuardar: agregarSupuesto,
    queSePierde: "el supuesto que está escribiendo para la proyección",
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  if (cargando) return <LoadingState />;
  if (!datos) return <EmptyState titulo="No se pudo cargar la proyección." />;

  if (datos.puntos.length === 0) {
    return (
      <AvisoSinHistoria
        lectura={
          "Todavía no hay proyección guardada. Se calcula en el trabajo nocturno, o ahora mismo " +
          "con «Recalcular ahora». Si después de recalcular sigue vacía, es porque no hay " +
          "historia suficiente para validar ningún método contra el pasado."
        }
      />
    );
  }

  // La historia real y la proyección, en un solo eje.
  const puntos = [
    ...datos.historia.map((h) => ({ etiqueta: mesCorto(h.mes), real: h.monto })),
    ...datos.puntos.map((p) => ({
      etiqueta: mesCorto(p.periodo),
      real: p.real,
      p50: p.p50,
      p10: p.p10,
      p90: p.p90,
      p025: p.p025,
      p975: p.p975,
    })),
  ];
  const primerProyectado = datos.puntos[0];

  return (
    <div className="space-y-4">
      {dialogo}
      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>Por qué no es un número exacto.</strong> Una proyección es un rango de escenarios:
        la línea de trazos es lo más probable y la franja es dónde cae la venta en 8 de cada 10
        escenarios. El rango sale de los errores que este método cometió proyectando el pasado de
        esta clínica, no de una fórmula.
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          titulo={`Lo más probable · ${mesCorto(primerProyectado.periodo)}`}
          valor={colones(primerProyectado.p50)}
          metrica="ingresos"
        />
        <KpiCard
          titulo="Rango del 80 %"
          valor={`${colones(primerProyectado.p10)} – ${colones(primerProyectado.p90)}`}
          metrica="ingresos"
        />
        <KpiCard
          titulo="Método elegido"
          valor={datos.metodo ? nombreDeMetodo(datos.metodo) : "—"}
          metrica="consumo"
        />
        <KpiCard
          titulo="Error en validación"
          valor={datos.wape === null ? "—" : `${(datos.wape * 100).toFixed(1)} %`}
          metrica="consumo"
        />
      </div>

      <Card>
        <CardTitle>
          Lo real y lo proyectado{" "}
          <QueSignifica clave="ventas.proyeccion" que="la proyección con rango" />
        </CardTitle>
        <CardDescription>
          Línea continua: lo que ya se vendió. Trazos: la proyección. La franja es el rango.
        </CardDescription>
        <ChartProyeccion
          puntos={puntos}
          metrica="ingresos"
          cortePrimerProyectado={mesCorto(primerProyectado.periodo)}
          formatearValor={colones}
          alto={320}
        />
      </Card>

      <Card>
        <CardTitle>Cuánto le ha acertado</CardTitle>
        <CardDescription>{datos.errorReal.lectura}</CardDescription>
      </Card>

      <Card>
        <CardTitle>Mes por mes</CardTitle>
        <div className="mt-3">
          <Table<RespuestaPronostico["puntos"][number]>
            columns={[
              {
                key: "periodo",
                header: "Mes",
                render: (p) =>
                  `${MESES_LARGOS[Number(p.periodo.slice(5, 7)) - 1]} ${p.periodo.slice(0, 4)}`,
              },
              { key: "p50", header: "Lo más probable", render: (p) => colones(p.p50) },
              {
                key: "p10",
                header: "Rango del 80 %",
                render: (p) => `${colones(p.p10)} – ${colones(p.p90)}`,
              },
              {
                key: "p025",
                header: "Rango del 95 %",
                render: (p) => `${colones(p.p025)} – ${colones(p.p975)}`,
              },
              {
                key: "real",
                header: "Lo que pasó",
                render: (p) =>
                  p.real === null ? (
                    <span className="text-text-muted">todavía no</span>
                  ) : (
                    <span className={p.real >= p.p10 && p.real <= p.p90 ? "text-exito" : "text-error"}>
                      {colones(p.real)}
                    </span>
                  ),
              },
            ]}
            data={datos.puntos}
            rowKey={(p) => p.periodo}
            emptyMessage="Sin proyección."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Por qué se eligió ese método</CardTitle>
        <CardDescription>
          Los cuatro candidatos se probaron contra el pasado de esta clínica moviendo el punto de
          corte. Gana el de menor error. Se guardan todos, no solo el ganador: si no, la elección
          no tendría auditoría.
        </CardDescription>
        <div className="mt-3">
          <Table<RespuestaPronostico["candidatos"][number]>
            columns={[
              { key: "metodo", header: "Método", render: (c) => nombreDeMetodo(c.metodo) },
              { key: "wape", header: "Error (WAPE)", render: (c) => `${(c.wape * 100).toFixed(1)} %` },
              {
                key: "mape",
                header: "Error (MAPE)",
                render: (c) => (c.mape === null ? "—" : `${(c.mape * 100).toFixed(1)} %`),
              },
              { key: "origenes", header: "Pruebas", render: (c) => String(c.origenes) },
              {
                key: "cobertura80",
                header: "Cobertura del rango",
                render: (c) =>
                  c.cobertura80 === null ? "—" : `${(c.cobertura80 * 100).toFixed(0)} %`,
              },
              {
                key: "elegido",
                header: "",
                render: (c) => (c.elegido ? <Badge variant="success">elegido</Badge> : null),
              },
            ]}
            data={datos.candidatos}
            rowKey={(c) => c.metodo}
            emptyMessage="Sin validación guardada."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Supuestos manuales</CardTitle>
        <CardDescription>
          Un supuesto ajusta la proyección y queda a la vista. El motivo es obligatorio: un ajuste
          sin motivo no se puede revisar seis meses después.
        </CardDescription>
        {datos.supuestos.length > 0 ? (
          <ul className="mt-3 space-y-2 text-sm">
            {datos.supuestos.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background p-3"
              >
                <span>
                  <strong>{comoIndice(s.factor)}</strong> desde {s.desde}
                  {s.hasta ? ` hasta ${s.hasta}` : ""} — {s.motivo}
                </span>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await estacionalidadApi.quitarSupuesto(s.id);
                      toast.exito("Supuesto quitado.");
                      cargar();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <CardDescription>Todavía no hay supuestos.</CardDescription>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-text-primary">Desde</span>
            <input
              type="date"
              value={nuevo.desde}
              onChange={(e) => setNuevo({ ...nuevo, desde: e.target.value })}
              className="rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-text-primary">Factor</span>
            <input
              type="number"
              step="0.01"
              placeholder="1,05"
              value={nuevo.factor}
              onChange={(e) => setNuevo({ ...nuevo, factor: e.target.value })}
              className="rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="font-semibold text-text-primary">Motivo</span>
            <input
              type="text"
              placeholder="Abrimos los sábados desde marzo"
              value={nuevo.motivo}
              onChange={(e) => setNuevo({ ...nuevo, motivo: e.target.value })}
              className="rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
          </label>
        </div>
        <div className="mt-3">
          <Button disabled={guardando} onClick={agregarSupuesto}>
            Agregar supuesto
          </Button>
        </div>
      </Card>
    </div>
  );
}

const NOMBRES_METODO: Record<string, string> = {
  estacional_ingenuo: "Estacional ingenuo",
  holt_winters_mult: "Holt-Winters multiplicativo",
  holt_winters_adit: "Holt-Winters aditivo",
  descomposicion: "Descomposición más tendencia",
};

function nombreDeMetodo(clave: string): string {
  return NOMBRES_METODO[clave] ?? clave;
}

// ---------------------------------------------------------------------
// 6. CALENDARIO DE PICOS
// ---------------------------------------------------------------------

function CalendarioDePicos() {
  const toast = useToast();
  const [picos, setPicos] = useState<PicoOValle[]>([]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [compras, setCompras] = useState<CompraEstacional[]>([]);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    Promise.all([
      estacionalidadApi.calendarioPicos(12),
      estacionalidadApi.compraEstacional(),
    ])
      .then(([cal, co]) => {
        setPicos(cal.picos);
        setEventos(cal.eventos);
        setCompras(co.productos);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (cargando) return <LoadingState />;

  const porRevisar = eventos.filter((e) => e.revisar);

  return (
    <div className="space-y-4">
      {porRevisar.length > 0 ? (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-text-primary">
          <strong>{porRevisar.length} fecha(s) por confirmar.</strong> Semana Santa se mueve y las
          vacaciones escolares las fija el Ministerio cada año: las fechas que vienen con el
          sistema son un punto de partida. Confírmelas o corríjalas en{" "}
          <strong>Administración › Calendario de eventos</strong>.
        </div>
      ) : null}

      <Card>
        <CardTitle>Próximos 12 meses</CardTitle>
        <CardDescription>
          Solo lo que tiene índice con confianza media o alta. Un pico de confianza baja es una
          coincidencia de dos años, y comprar por eso es el daño que este módulo evita.
        </CardDescription>
        <div className="mt-3">
          <Table<PicoOValle>
            columns={[
              {
                key: "mes",
                header: "Mes",
                render: (p) => `${MESES_LARGOS[p.mesDelAnio - 1]} ${p.mes.slice(0, 4)}`,
              },
              { key: "linea", header: "Línea", render: (p) => etiquetaLinea(p.linea) },
              {
                key: "clase",
                header: "",
                render: (p) => (
                  <Badge variant={p.clase === "pico" ? "success" : "warning"}>{p.clase}</Badge>
                ),
              },
              {
                key: "indice",
                header: "Contra un mes normal",
                render: (p) => comoIndice(p.indice),
              },
              { key: "accion", header: "Qué conviene hacer", render: (p) => p.accion },
            ]}
            data={picos}
            rowKey={(p) => `${p.linea}-${p.mes}`}
            emptyMessage="Todavía no hay índices con confianza suficiente para anticipar picos."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Compra estacional del próximo mes</CardTitle>
        <CardDescription>
          Productos cuya demanda esperada supera el inventario más lo ya pedido. La demanda se
          proyecta en <strong>unidades</strong>, no en dinero: el que compra pide frascos, y un
          aumento de precios no cambia cuántos hacen falta.
        </CardDescription>
        <div className="mt-3">
          <Table<CompraEstacional>
            columns={[
              { key: "producto", header: "Producto", render: (c) => c.producto },
              {
                key: "demandaProyectada",
                header: "Se esperan",
                render: (c) => `${Math.round(c.demandaProyectada)} ${c.unidad}`,
              },
              { key: "existencia", header: "Hay", render: (c) => String(Math.round(c.existencia)) },
              { key: "pedido", header: "Ya pedidas", render: (c) => String(Math.round(c.pedido)) },
              {
                key: "faltante",
                header: "Faltan",
                render: (c) => <strong>{c.faltante}</strong>,
              },
              { key: "lectura", header: "De dónde sale", render: (c) => c.lectura },
            ]}
            data={compras}
            rowKey={(c) => c.productoId}
            emptyMessage="Nada por comprar: el inventario alcanza para la demanda esperada."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Eventos de los próximos 12 meses</CardTitle>
        <div className="mt-3">
          <Table<Evento>
            columns={[
              { key: "nombre", header: "Evento", render: (e) => e.nombre },
              { key: "tipo", header: "Tipo", render: (e) => e.tipo },
              {
                key: "desde",
                header: "Cuándo",
                render: (e) => (e.desde === e.hasta ? e.desde : `${e.desde} a ${e.hasta}`),
              },
              {
                key: "cierra",
                header: "",
                render: (e) => (e.cierra ? <Badge variant="neutral">la clínica cierra</Badge> : null),
              },
              {
                key: "revisar",
                header: "",
                render: (e) =>
                  e.revisar ? <Badge variant="warning">confirmar la fecha</Badge> : null,
              },
            ]}
            data={eventos}
            rowKey={(e) => e.id}
            emptyMessage="Sin eventos en el calendario."
          />
        </div>
      </Card>
    </div>
  );
}
