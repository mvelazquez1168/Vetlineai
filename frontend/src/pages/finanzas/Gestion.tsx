import { useEffect, useMemo, useState } from "react";
import { TablaClientesPareto } from "../../components/finanzas/TablaClientesPareto";
import { fechaHoyEnZona } from "../../lib/formatFecha";
import { estacionalidadApi } from "../../lib/estacionalidadApi";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  ControlSegmentado,
  EmptyState,
  Input,
  KpiCard,
  REJILLA_DE_TARJETAS,
  LoadingState,
  MenuExportar,
  Modal,
  PageHeader,
  Select,
  Table,
  Tabs,
  useToast,
} from "../../components/ui";
import { ChartBarras } from "../../components/ui/charts";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import { guardarComoArchivo } from "../../lib/descargas";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { ETIQUETA_LINEA_NEGOCIO, LineaNegocio, colorDeMetrica } from "../../lib/paletaDatos";
import { colorDeCuadrante } from "../../lib/coloresDeCuadrante";
import { TablaPareto } from "../../components/finanzas/TablaPareto";
import { MatrizVolumenMargen } from "../../components/finanzas/MatrizVolumenMargen";
import { PastillaCuadrante } from "../../components/ui/PastillaCuadrante";
import {
  AlertaErosion,
  ClienteRentable,
  ConfigReparto,
  CostoDelServicio,
  CostoMinuto,
  CriterioReparto,
  Cuadrante,
  Diagnostico,
  EscenarioGuardado,
  EstadoDeResultados,
  FilaRentabilidad,
  ImpactoDescuentos,
  ItemSinCosto,
  LineaPresupuesto,
  MargenDeCampana,
  ModeloBase,
  Palanca,
  Presupuesto,
  ProyeccionDeFlujo,
  PuntoDeEquilibrio,
  RespuestaCorrida,
  RespuestaItems,
  RespuestaInversa,
  ResumenIva,
  Seguimiento,
  Variacion,
  resultadosApi,
} from "../../lib/resultadosApi";
import { etiquetaDeLinea } from "../../lib/paletaDatos";

// ---------------------------------------------------------------------
// FINANZAS › RESULTADOS, RENTABILIDAD Y SIMULADOR — prompt 10b.
//
// Seis pestañas, y cada una contesta una pregunta de la dueña:
//
//   Resultados   ¿cuánto gané, y con cuál línea?
//   Rentabilidad ¿qué me deja margen y qué no?
//   Flujo        ¿cuánta plata voy a tener?
//   Presupuesto  ¿cómo voy contra lo que me propuse?
//   IVA          ¿qué le mando al contador?
//   Simulador    ¿qué pasaría si…?
//
// ---------------------------------------------------------------------
// LAS CUATRO COSAS QUE ESTA PANTALLA TIENE QUE HACER BIEN
// ---------------------------------------------------------------------
//
//   1. NUNCA MOSTRAR 100 % DE MARGEN POR FALTA DE COSTO. Donde el costo
//      no está cargado, la celda dice «sin costo» y hay un aviso arriba
//      con cuántos son y un botón que lleva a completarlos. Es la regla
//      de la guía §8.3 y es el defecto real de los productos importados
//      de Digital Vet.
//   2. SEPARAR LO MEDIDO DE LO SUPUESTO. El reparto de gastos generales,
//      el costo por minuto, la venta proyectada y el arrastre del 13 son
//      supuestos, y van marcados **a la vista**, no detrás de un ícono
//      de información: una advertencia que hay que buscar no advierte.
//   3. DECIR «NO SE SABE» EN VEZ DE CERO. Un margen sin ingresos, un
//      resultado operativo sin reparto y los entregados de una campaña
//      viajan como `null` y se muestran como «—», con su motivo al lado.
//   4. LLEVAR A SU DETALLE. Todo número de la tabla de resultados abre
//      la lista de comprobantes, movimientos o gastos que lo componen.
// ---------------------------------------------------------------------

const PESTANAS = [
  { clave: "resultados", etiqueta: "Resultados" },
  { clave: "rentabilidad", etiqueta: "Rentabilidad" },
  { clave: "flujo", etiqueta: "Flujo de caja" },
  { clave: "presupuesto", etiqueta: "Presupuesto" },
  { clave: "iva", etiqueta: "IVA del período" },
  { clave: "simulador", etiqueta: "Simulador" },
];

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

/** Un número que puede no saberse. Nunca cero por «no sé». */
const oGuion = (n: number | null | undefined, formato: (v: number) => string = colones) =>
  n === null || n === undefined ? "—" : formato(n);

const pct = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${n.toFixed(1)} %`;

const etiquetaLinea = (l: string | null) =>
  l === null
    ? "Toda la clínica"
    : etiquetaDeLinea(l);

const hoyISO = () => fechaHoyEnZona(undefined);
const primeroDelMes = () => `${hoyISO().slice(0, 7)}-01`;

const COLOR_SEMAFORO: Record<string, "success" | "warning" | "error" | "neutral"> = {
  verde: "success",
  ambar: "warning",
  rojo: "error",
  sin_meta: "neutral",
};

// LOS NOMBRES DE LOS CUADRANTES YA NO SE ESCRIBEN ACÁ (pedido de Miguel
// del 2026-11-30): vienen con los datos, en `matriz.cuadrantes`, con su
// nombre clásico de la ingeniería de menú, su explicación y la acción
// sugerida. Esta pantalla tenía su propia copia de los cuatro y el
// asesor leía la del backend: dos listas que podían separarse.

/**
 * Las salvedades, a la vista.
 *
 * NO ES UN ÍCONO DE INFORMACIÓN: es un bloque de texto arriba de los
 * números. Un supuesto que hay que descubrir tocando algo es un supuesto
 * que nadie lee, y varios de estos cambian el sentido de la cifra.
 */
function Salvedades({ titulo, items }: { titulo?: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-lg border border-black/5 bg-background/60 p-3 text-sm text-text-muted">
      {titulo && <p className="mb-1 font-medium text-text">{titulo}</p>}
      <ul className="list-disc space-y-1 pl-5">
        {items.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
  );
}

/** El parametro de la URL que guarda la seccion de Rentabilidad. */
const SECCION_RENTABILIDAD = "ver";

export function Gestion() {
  const { puede } = useAuth();
  const [desde, setDesde] = useState(primeroDelMes);
  const [hasta, setHasta] = useState(hoyISO);

  // NUNCA SE PIERDEN DATOS AL SALIR (guía §4.7). El `ref` va en el
  // contenedor de los formularios; el período es un filtro y está
  // marcado como tal.
  const { ref: refSucio, hayCambios } = useFormularioSucio();
  const { dialogo } = useCambiosSinGuardar({ hayCambios });

  const periodo = { desde, hasta };

  // EL ASESOR SABE DÓNDE ESTÁ (16b, §1). Lo que más importa acá es el
  // PERÍODO: si el asesor contesta con otras fechas que las que la
  // pantalla tiene puestas, queda contradiciendo a la pantalla, y el que
  // pierde es el asesor.
  useContextoDeTabs({
    nombre: "Finanzas › Resultados y rentabilidad",
    pestanas: PESTANAS,
    porDefecto: "resultados",
    desde,
    hasta,
  });

  return (
    <div ref={refSucio as React.RefObject<HTMLDivElement>} className="space-y-6">
      {dialogo}
      <PageHeader
        titulo="Resultados y rentabilidad"
        subtitulo="Cuánto gana la clínica, qué le deja margen, cuánta plata va a tener y qué pasaría si cambia algo."
        icono="reportes"
        modulo="caja"
      />

      <div
        className="flex flex-wrap items-end gap-3 rounded-lg border border-black/5 bg-surface p-3"
        data-sin-guardar="no"
      >
        <Input
          label="Desde"
          type="date"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
        <Input label="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        <p className="text-sm text-text-muted">
          Las cifras son de gestión: no reemplazan los estados financieros del contador.
        </p>
      </div>

      <Tabs pestanas={PESTANAS}>
        {(activa) => (
          <div className="pt-4">
            {activa === "resultados" && <PanelResultados periodo={periodo} />}
            {activa === "rentabilidad" && <PanelRentabilidad periodo={periodo} />}
            {activa === "flujo" && <PanelFlujo />}
            {activa === "presupuesto" && (
              <PanelPresupuesto puedeEditar={puede("finanzas.presupuesto.editar")} />
            )}
            {activa === "iva" && <PanelIva periodo={periodo} />}
            {activa === "simulador" && <PanelSimulador periodo={periodo} />}
          </div>
        )}
      </Tabs>
    </div>
  );
}

// =====================================================================
// §1 — ESTADO DE RESULTADOS
// =====================================================================

function PanelResultados({ periodo }: { periodo: { desde: string; hasta: string } }) {
  const toast = useToast();
  const { puede } = useAuth();
  const [estado, setEstado] = useState<EstadoDeResultados | null>(null);
  const [reparto, setReparto] = useState<boolean | undefined>(undefined);
  const [cargando, setCargando] = useState(true);
  const [config, setConfig] = useState<ConfigReparto | null>(null);
  const [abrirConfig, setAbrirConfig] = useState(false);
  const [detalle, setDetalle] = useState<{ linea: string; que: "ingresos" | "gastos" } | null>(null);
  // EL MONTO DE DESCUENTOS DEL PERIODO, para la tarjeta de «Ingresos»
  // (decision de Miguel, 15/12). Es el mismo endpoint que usa la pestana
  // de Rentabilidad: el dato se pide dos veces porque las dos pestanas se
  // montan por separado, y copiar el calculo seria peor.
  const [descuentosDelPeriodo, setDescuentosDelPeriodo] = useState<number | null>(null);
  const [parametros, setParametros] = useSearchParams();

  useEffect(() => {
    // SIN TOAST SI FALLA: es un dato secundario de una tarjeta. Si no
    // llega, la tarjeta se queda con el rotulo y sin el monto, que es
    // exactamente lo que hay que mostrar cuando no se sabe.
    setDescuentosDelPeriodo(null);
    resultadosApi
      .descuentos(periodo.desde, periodo.hasta)
      .then((r) => setDescuentosDelPeriodo(r.descuentos.total))
      .catch(() => setDescuentosDelPeriodo(null));
  }, [periodo.desde, periodo.hasta]);

  useEffect(() => {
    setCargando(true);
    resultadosApi
      .estado(periodo.desde, periodo.hasta, reparto)
      .then(setEstado)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  }, [periodo.desde, periodo.hasta, reparto]);

  useEffect(() => {
    resultadosApi.reparto().then(setConfig).catch(() => setConfig(null));
  }, []);

  if (cargando && !estado) return <LoadingState forma="tabla" />;
  if (!estado) return <EmptyState titulo="No se pudo cargar el estado de resultados." />;

  const t = estado.totales;
  const exportar = async (formato: "xlsx" | "pdf") => {
    const { blob, filename } = await resultadosApi.exportarEstado(
      periodo.desde,
      periodo.hasta,
      estado.reparto.activo,
      formato
    );
    guardarComoArchivo(blob, filename ?? `estado-de-resultados.${formato}`);
  };

  return (
    <div className="space-y-4">
      {/* EL ROTULO ES NUEVO (16b, seccion 3): la fila de indicadores no
          tenia titulo, y el icono «Que significa?» necesita de que cosa
          es. De paso, la pantalla dice que esta mirando. */}
      <div className="flex items-center gap-1">
        <p className="text-sm font-semibold text-text-primary">Estado de resultados del período</p>
        <QueSignifica clave="resultados.estado" que="el estado de resultados" />
      </div>
      <div className={REJILLA_DE_TARJETAS}>
        {/*
          QUÉ MIDE «INGRESOS», ESCRITO EN LA TARJETA (decisión de Miguel,
          15/12). Vino de una pregunta real: los ingresos del 1 al 15 de
          diciembre daban ₡4 947 535 y no había forma de saber desde la
          pantalla si eso era antes o después de descuentos, con o sin IVA,
          cobrado o facturado.

          Es lo que `INGRESO_CARGO` calcula (`finanzas/costos.ts:209`):
          cantidad × precio − descuento + lo reconocido del paquete. O sea
          facturado, sin IVA y neto de descuentos, las tres cosas.

          SE DESCARTARON LAS TRES LÍNEAS —«brutos − descuentos = netos»—
          porque el bruto no es un número que la clínica use para nada:
          agregaría una fila para explicar una resta que ya está hecha. En
          su lugar, el rótulo dice qué es y el monto de descuentos del
          período va como dato secundario, con la tarjeta llevando a
          «Erosión y descuentos», que es donde se abre por motivo y por
          persona.
        */}
        <KpiCard
          titulo="Ingresos"
          valor={colones(t.ingresos)}
          metrica="ingresos"
          detalle={
            "Facturado, sin IVA, neto de descuentos" +
            // EL MONTO SOLO CUANDO YA LLEGO. Esta tarjeta y los descuentos
            // se piden por separado; poner «0 en descuentos» mientras la
            // segunda consulta viaja seria afirmar que no hubo ninguno.
            (descuentosDelPeriodo === null
              ? ""
              : ` · ${colones(descuentosDelPeriodo)} en descuentos`)
          }
          // EL ENLACE A «IMPACTO DE LOS DESCUENTOS», que vive en la otra
          // pestana. Se navega por la URL porque asi es como `Tabs` y la
          // seccion de Rentabilidad guardan donde esta parado quien mira:
          // el periodo elegido viaja en los mismos parametros y no se
          // pierde.
          alClic={
            descuentosDelPeriodo === null
              ? undefined
              : () => {
                  const siguientes = new URLSearchParams(parametros);
                  siguientes.set("tab", "rentabilidad");
                  siguientes.set(SECCION_RENTABILIDAD, "erosion");
                  setParametros(siguientes, { replace: true });
                }
          }
        />
        <KpiCard titulo="Costo directo" valor={colones(t.costoDirecto)} metrica="gastos" />
        <KpiCard
          titulo="Margen de contribución"
          valor={colones(t.margen)}
          detalle={t.margenPct === null ? "sin ingresos en el período" : `${t.margenPct} % de los ingresos`}
          metrica="margen"
        />
        <KpiCard
          titulo="Resultado operativo"
          valor={colones(t.resultadoOperativo)}
          detalle={`después de ${colones(t.gastosDirectos + t.gastosGenerales)} de gastos`}
          metrica="resultado_operativo"
          valorEstado={t.resultadoOperativo < 0 ? "error" : undefined}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ControlSegmentado
          etiqueta="Ver"
          opciones={[
            { valor: "sin", etiqueta: "Sin repartir gastos generales" },
            { valor: "con", etiqueta: "Repartiendo gastos generales" },
          ]}
          valor={estado.reparto.activo ? "con" : "sin"}
          onCambio={(v) => setReparto(v === "con")}
        />
        <QueSignifica clave="resultados.gastos_generales" que="el reparto de gastos generales" />
        <div className="flex items-center gap-2">
          {puede("clinica.configurar") && (
            <Button variant="secondary" onClick={() => setAbrirConfig(true)}>
              Criterio del reparto
            </Button>
          )}
          <MenuExportar
            onExportar={(f) =>
              exportar(f === "pdf" ? "pdf" : "xlsx").catch((e) => toast.error((e as Error).message))
            }
          />
        </div>
      </div>

      <Salvedades items={[estado.reparto.explicacion, ...estado.salvedades]} />
      {estado.reparto.faltante && (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-text">
          <strong>El criterio elegido no se pudo aplicar entero:</strong> {estado.reparto.faltante}.
          Se repartió por ingresos para no dejar líneas sin su parte de los gastos generales.
        </div>
      )}

      <Table
        columns={[
          { key: "nombre", header: "Línea de negocio", render: (f) => String(f.nombre ?? "") },
          {
            key: "ingresos",
            header: "Ingresos",
            render: (f) => (
              <button
                type="button"
                className="text-primary underline"
                onClick={() => setDetalle({ linea: f.linea, que: "ingresos" })}
              >
                {colones(f.ingresos)}
              </button>
            ),
          },
          { key: "costoDirecto", header: "Costo directo", render: (f) => colones(f.costoDirecto) },
          {
            key: "margen",
            header: "Margen de contribución",
            render: (f) => (
              <span>
                {colones(f.margen)}{" "}
                <span className="text-xs text-text-muted">({pct(f.margenPct)})</span>
                {f.sinCosto > 0 && (
                  <>
                    {" "}
                    <Badge variant="warning">{f.sinCosto} sin costo</Badge>
                  </>
                )}
              </span>
            ),
          },
          {
            key: "gastosDirectos",
            header: "Gastos directos",
            render: (f) =>
              f.gastosDirectos > 0 ? (
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => setDetalle({ linea: f.linea, que: "gastos" })}
                >
                  {colones(f.gastosDirectos)}
                </button>
              ) : (
                colones(0)
              ),
          },
          {
            key: "generalesRepartidos",
            header: "Generales repartidos",
            render: (f) =>
              f.generalesRepartidos === null ? (
                <span className="text-text-muted">— (reparto apagado)</span>
              ) : (
                <span>
                  {colones(f.generalesRepartidos)}{" "}
                  <span className="text-xs text-text-muted">({pct(f.pesoDelReparto)})</span>
                </span>
              ),
          },
          {
            key: "resultadoOperativo",
            header: "Resultado operativo",
            render: (f) =>
              f.resultadoOperativo === null ? (
                <span className="text-text-muted">
                  {colones(f.resultadoAntesDelReparto)}{" "}
                  <span className="text-xs">antes del reparto</span>
                </span>
              ) : (
                <span className={f.resultadoOperativo < 0 ? "text-error" : ""}>
                  {colones(f.resultadoOperativo)}
                </span>
              ),
          },
        ]}
        data={estado.lineas}
        rowKey={(f) => f.linea}
        emptyMessage="No hubo ventas en el período."
      />

      <div className={REJILLA_DE_TARJETAS}>
        <Card>
          <CardTitle>Contra el período anterior</CardTitle>
          <Comparacion actual={t} contra={estado.comparacion.anterior} />
        </Card>
        <Card>
          <CardTitle>Contra el mismo período del año anterior</CardTitle>
          <Comparacion actual={t} contra={estado.comparacion.anioAnterior} />
        </Card>
      </div>

      {detalle && (
        <ModalDetalle
          periodo={periodo}
          linea={detalle.linea}
          que={detalle.que}
          onClose={() => setDetalle(null)}
        />
      )}
      {abrirConfig && config && (
        <ModalReparto
          config={config}
          lineas={estado.lineas.map((l) => l.linea)}
          onClose={() => setAbrirConfig(false)}
          onGuardado={(c) => {
            setConfig(c);
            setReparto(c.activo);
            setAbrirConfig(false);
          }}
        />
      )}
    </div>
  );
}

function Comparacion({
  actual,
  contra,
}: {
  actual: EstadoDeResultados["totales"];
  contra: { ingresos: number; margen: number; resultadoOperativo: number } | null;
}) {
  if (contra === null) {
    return (
      <CardDescription>
        No hay datos de ese período, así que no hay con qué comparar. No se muestra un cero: un cero
        diría que la clínica no vendió nada.
      </CardDescription>
    );
  }
  const fila = (etiqueta: string, ahora: number, antes: number) => {
    const dif = ahora - antes;
    const relativo = antes === 0 ? null : (dif / Math.abs(antes)) * 100;
    return (
      <div key={etiqueta} className="flex items-baseline justify-between gap-3 py-1">
        <span className="text-sm text-text-muted">{etiqueta}</span>
        <span className="text-sm">
          {colones(antes)} → <strong>{colones(ahora)}</strong>{" "}
          <span className={dif >= 0 ? "text-success" : "text-error"}>
            ({dif >= 0 ? "+" : ""}
            {relativo === null ? colones(dif) : `${relativo.toFixed(1)} %`})
          </span>
        </span>
      </div>
    );
  };
  return (
    <div className="divide-y divide-black/5">
      {fila("Ingresos", actual.ingresos, contra.ingresos)}
      {fila("Margen", actual.margen, contra.margen)}
      {fila("Resultado operativo", actual.resultadoOperativo, contra.resultadoOperativo)}
    </div>
  );
}

function ModalDetalle({
  periodo,
  linea,
  que,
  onClose,
}: {
  periodo: { desde: string; hasta: string };
  linea: string;
  que: "ingresos" | "gastos";
  onClose: () => void;
}) {
  const toast = useToast();
  const [filas, setFilas] = useState<Array<Record<string, unknown>> | null>(null);
  useEffect(() => {
    resultadosApi
      .detalleDeLinea(periodo.desde, periodo.hasta, linea, que)
      .then((r) => setFilas(r.filas as unknown as Array<Record<string, unknown>>))
      .catch((e) => toast.error((e as Error).message));
  }, [periodo.desde, periodo.hasta, linea, que]);

  return (
    <Modal
      open
      onClose={onClose}
      title={`${que === "ingresos" ? "Ingresos" : "Gastos"} de ${etiquetaLinea(linea)}`}
      ancho="xl"
    >
      {filas === null ? (
        <LoadingState forma="tabla" />
      ) : (
        <Table
          columns={[
            { key: "fecha", header: "Fecha", render: (f) => String(f.fecha ?? "") },
            { key: "concepto", header: "Concepto", render: (f) => String(f.concepto ?? "") },
            {
              key: "cliente",
              header: que === "ingresos" ? "Cliente" : "Proveedor",
              render: (f: Record<string, unknown>) => String(f.cliente ?? ""),
            },
            ...(que === "ingresos"
              ? [
                  {
                    key: "cantidad",
                    header: "Cantidad",
                    render: (f: Record<string, unknown>) => String(f.cantidad ?? ""),
                  },
                  {
                    key: "ingreso",
                    header: "Ingreso",
                    render: (f: Record<string, unknown>) => colones(Number(f.ingreso)),
                  },
                  {
                    key: "costo",
                    header: "Costo",
                    render: (f: Record<string, unknown>) => colones(Number(f.costo)),
                  },
                ]
              : [
                  {
                    key: "gasto",
                    header: "Monto",
                    render: (f: Record<string, unknown>) => colones(Number(f.gasto)),
                  },
                ]),
          ]}
          data={filas}
          rowKey={(f) => JSON.stringify(f)}
          emptyMessage="Sin movimientos en el período."
        />
      )}
    </Modal>
  );
}

function ModalReparto({
  config,
  lineas,
  onClose,
  onGuardado,
}: {
  config: ConfigReparto;
  lineas: string[];
  onClose: () => void;
  onGuardado: (c: ConfigReparto) => void;
}) {
  const toast = useToast();
  const [criterio, setCriterio] = useState<CriterioReparto>(config.criterio);
  const [activo, setActivo] = useState(config.activo);
  const [metros, setMetros] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const x of config.metros) m[x.linea] = String(x.metros);
    return m;
  });
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setGuardando(true);
    try {
      const c = await resultadosApi.guardarReparto({
        criterio,
        activo,
        metros: Object.entries(metros)
          .filter(([, v]) => v !== "" && Number.isFinite(Number(v)))
          .map(([linea, v]) => ({ linea, metros: Number(v) })),
      });
      toast.exito("Criterio de reparto guardado.");
      onGuardado(c);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Criterio del reparto de gastos generales">
      <div className="space-y-4">
        <p className="text-sm text-text-muted">
          El alquiler, la luz y la contabilidad no son de ninguna línea. Repartirlos cambia cuál
          línea <strong>parece</strong> rentable y no cambia ni un colón de ningún margen de
          contribución. Las tres formas son defendibles y ninguna es la verdad.
        </p>
        <Select
          label="Criterio"
          value={criterio}
          onChange={(e) => setCriterio(e.target.value as CriterioReparto)}
          options={[
            { value: "por_ingresos", label: "Por ingresos de cada línea" },
            { value: "por_horas", label: "Por horas de agenda de cada línea" },
            { value: "por_metros", label: "Por metros cuadrados de cada línea" },
          ]}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
          Mostrar el reparto por omisión en el estado de resultados
        </label>
        {criterio === "por_metros" && (
          <div className="space-y-2">
            <p className="text-sm text-text-muted">
              Los metros de cada línea. Una línea con ingresos y sin metros le carga su parte del
              alquiler a las demás, y la pantalla lo avisa.
            </p>
            {lineas.map((l) => (
              <Input
                key={l}
                label={etiquetaLinea(l)}
                type="number"
                min="0"
                value={metros[l] ?? ""}
                onChange={(e) => setMetros({ ...metros, [l]: e.target.value })}
              />
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            Guardar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// =====================================================================
// §2 — RENTABILIDAD
// =====================================================================

function PanelRentabilidad({ periodo }: { periodo: { desde: string; hasta: string } }) {
  const toast = useToast();
  // LA SECCION VIVE EN LA URL, igual que la pestana (`Tabs` usa
  // `?tab=`). Era `useState` y eso dejaba la seccion fuera del alcance de
  // cualquier enlace: la tarjeta de «Ingresos» tenia que poder mandar a
  // «Erosion y descuentos», y con estado local lo unico que se podia
  // hacer era abrir la pestana y que la persona buscara la seccion.
  // De paso queda compartible y sobrevive a recargar.
  const [parametros, setParametros] = useSearchParams();
  const seccion = parametros.get(SECCION_RENTABILIDAD) ?? "resumen";
  const setSeccion = (valor: string) => {
    const siguientes = new URLSearchParams(parametros);
    siguientes.set(SECCION_RENTABILIDAD, valor);
    // `replace` por lo mismo que en `Tabs`: el boton de atras tiene que
    // salir del modulo, no recorrer las secciones una por una.
    setParametros(siguientes, { replace: true });
  };
  const [por, setPor] = useState<"linea" | "especialidad" | "medico">("linea");
  const [filas, setFilas] = useState<FilaRentabilidad[] | null>(null);
  const [items, setItems] = useState<RespuestaItems | null>(null);
  /**
   * POR MARGEN O POR INGRESOS, y lo elige quien mira.
   *
   * Hasta el 14/12 el Pareto contestaba solo «¿quién me deja más
   * margen?». «¿Quién me trae más plata?» es la otra mitad de la
   * pregunta, y no se podía hacer. El criterio viaja al backend porque es
   * el que ordena, clasifica en A/B/C y arma la lectura: resolverlo acá
   * sería recalcular lo mismo con otro código.
   */
  const [criterioPareto, setCriterioPareto] = useState<"margen" | "ingresos">("margen");
  const [erosion, setErosion] = useState<{ alertas: AlertaErosion[]; margenMinimo: number } | null>(null);
  const [descuentos, setDescuentos] = useState<{
    descuentos: ImpactoDescuentos;
    campanas: MargenDeCampana[];
  } | null>(null);
  const [variacion, setVariacion] = useState<Variacion[] | null>(null);
  const [equilibrio, setEquilibrio] = useState<PuntoDeEquilibrio | null>(null);
  const [clientes, setClientes] = useState<ClienteRentable[] | null>(null);
  const [sinCosto, setSinCosto] = useState<ItemSinCosto[] | null>(null);
  const [servicios, setServicios] = useState<{
    servicios: CostoDelServicio[];
    costosPorMinuto: CostoMinuto[];
  } | null>(null);
  const [cuadrante, setCuadrante] = useState<Cuadrante | null>(null);

  const fallo = (e: unknown) => toast.error((e as Error).message);

  useEffect(() => {
    resultadosApi.rentabilidad(periodo.desde, periodo.hasta, por).then((r) => setFilas(r.filas)).catch(fallo);
  }, [periodo.desde, periodo.hasta, por]);

  useEffect(() => {
    resultadosApi.items(periodo.desde, periodo.hasta, criterioPareto).then(setItems).catch(fallo);
    resultadosApi.sinCosto(periodo.desde, periodo.hasta).then((r) => setSinCosto(r.items)).catch(fallo);
    resultadosApi.erosion().then(setErosion).catch(fallo);
    resultadosApi.descuentos(periodo.desde, periodo.hasta).then(setDescuentos).catch(fallo);
    resultadosApi.variacion(periodo.desde, periodo.hasta).then((r) => setVariacion(r.filas)).catch(fallo);
    resultadosApi.equilibrio(periodo.desde, periodo.hasta).then(setEquilibrio).catch(fallo);
    resultadosApi.clientes(periodo.desde, periodo.hasta).then((r) => setClientes(r.clientes)).catch(fallo);
    resultadosApi.servicios(periodo.desde, periodo.hasta).then(setServicios).catch(fallo);
  }, [periodo.desde, periodo.hasta, criterioPareto]);

  const exportar = async (formato: "xlsx" | "pdf") => {
    const { blob, filename } = await resultadosApi.exportarRentabilidad(
      periodo.desde,
      periodo.hasta,
      formato
    );
    guardarComoArchivo(blob, filename ?? `rentabilidad.${formato}`);
  };

  return (
    <div className="space-y-4">
      {items && items.sinCosto > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
          <span>
            <strong>{items.sinCosto} ítem(s) vendidos no tienen costo cargado.</strong> No se
            muestran con 100 % de margen: su margen es desconocido hasta que alguien cargue el costo.
          </span>
          <Button variant="secondary" onClick={() => setSeccion("sin_costo")}>
            Ver cuáles son
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ControlSegmentado
          etiqueta="Ver"
          opciones={[
            { valor: "resumen", etiqueta: "Resumen" },
            { valor: "items", etiqueta: "Productos y servicios" },
            { valor: "erosion", etiqueta: "Erosión y descuentos" },
            { valor: "clientes", etiqueta: "Clientes y equilibrio" },
            { valor: "sin_costo", etiqueta: "Sin costo" },
          ]}
          valor={seccion}
          onCambio={setSeccion}
        />
        <MenuExportar onExportar={(f) => exportar(f === "pdf" ? "pdf" : "xlsx").catch(fallo)} />
      </div>

      {seccion === "resumen" && (
        <div className="space-y-4">
          <ControlSegmentado
            etiqueta="Ver"
            opciones={[
              { valor: "linea", etiqueta: "Por línea" },
              { valor: "especialidad", etiqueta: "Por especialidad" },
              { valor: "medico", etiqueta: "Por médico" },
            ]}
            valor={por}
            onCambio={(v) => setPor(v as "linea" | "especialidad" | "medico")}
          />
          {filas === null ? (
            <LoadingState forma="tabla" />
          ) : (
            <Table
              columns={[
                { key: "nombre", header: "Nombre", render: (f) => String(f.nombre ?? "") },
                { key: "ingresos", header: "Ingresos", render: (f) => colones(f.ingresos) },
                { key: "costoDirecto", header: "Costo directo", render: (f) => colones(f.costoDirecto) },
                { key: "margen", header: "Margen", render: (f) => colones(f.margen) },
                { key: "margenPct", header: "Margen %", render: (f) => pct(f.margenPct) },
                {
                  key: "participacionPct",
                  header: "Participación en el margen",
                  render: (f) => pct(f.participacionPct),
                },
                {
                  key: "variacionPct",
                  header: "Contra el período anterior",
                  render: (f) =>
                    f.margenAnterior === null ? (
                      <span className="text-text-muted">— (no existía)</span>
                    ) : (
                      <span className={(f.variacionPct ?? 0) >= 0 ? "text-success" : "text-error"}>
                        {pct(f.variacionPct)}
                      </span>
                    ),
                },
              ]}
              data={filas}
              rowKey={(f) => f.clave}
              emptyMessage="No hubo ventas en el período."
            />
          )}
          {variacion && variacion.length > 0 && (
            <Card>
              <CardTitle>
                Por qué cambió el margen{" "}
                <QueSignifica clave="rentabilidad.mezcla" que="la descomposición del margen" />
              </CardTitle>
              <CardDescription>
                La descomposición está ordenada: primero el volumen al margen unitario viejo, después
                el margen unitario al volumen nuevo, y la mezcla es el resto. Otro orden da otros
                tres números que suman lo mismo.
              </CardDescription>
              <Table
                columns={[
                  { key: "nombre", header: "Línea", render: (f) => String(f.nombre ?? "") },
                  { key: "diferencia", header: "Cambio del margen", render: (f) => colones(f.diferencia) },
                  { key: "porVolumen", header: "Por volumen", render: (f) => colones(f.porVolumen) },
                  { key: "porPrecio", header: "Por margen unitario", render: (f) => colones(f.porPrecio) },
                  { key: "porMezcla", header: "Por mezcla", render: (f) => colones(f.porMezcla) },
                  { key: "lectura", header: "Lectura", render: (f) => String(f.lectura ?? "") },
                ]}
                data={variacion}
                rowKey={(f) => f.linea}
                emptyMessage="Sin período anterior con el que comparar."
              />
            </Card>
          )}
        </div>
      )}

      {seccion === "items" && items && (
        <div className="space-y-4">
          <Card>
            <CardTitle>
              Pareto del {items.pareto.criterio === "ingresos" ? "ingreso" : "margen"}
            </CardTitle>
            <CardDescription>
              La tabla trae <strong>todos</strong> los ítems del período, no los primeros quince:
              el 80 % se resalta en vez de recortarse, y los que están en cero o en negativo van al
              final en vez de desaparecer. El gráfico queda como complemento.
            </CardDescription>

            {/* LA TABLA ES LA VISTA PRINCIPAL, el gráfico el complemento.
                Hasta el 14/12 era al revés: quince barras sobre una lista
                que el backend ya había cortado en el 80 %, calculada solo
                por margen y sin los ítems de margen cero o negativo. De
                412 ítems se veían 15, por un criterio que no se podía
                cambiar. La tabla no es un complemento del gráfico: es lo
                que faltaba. */}
            <TablaPareto
              filas={items.pareto.items}
              lectura={items.pareto.lectura}
              criterio={items.pareto.criterio}
              alCambiarCriterio={setCriterioPareto}
              nombresDeCuadrante={Object.fromEntries(
                items.matriz.cuadrantes.map((c) => [c.clave, c.nombre])
              )}
            />
            {/* EL GRÁFICO, COMO COMPLEMENTO CHICO. Cada barra lleva el
                color de su cuadrante, así que se ve de una vez si el 80 %
                lo sostienen estrellas o caballos de batalla --que es una
                clínica con un problema de precio, no de volumen--. */}
            <div className="mt-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
                Los primeros 15, en gráfico
              </p>
              <ChartBarras
                alto={200}
                datos={items.pareto.items.slice(0, 15).map((i) => ({
                  etiqueta: i.nombre,
                  valor: items.pareto.criterio === "ingresos" ? i.ingresos : i.margen,
                  color: colorDeCuadrante(i.cuadrante ?? "")?.hex ?? colorDeMetrica("margen"),
                }))}
                /* LA CURVA ACUMULADA Y LA MARCA DEL 80 % (punto 10 del
                   16/12). Quince barras ordenadas de mayor a menor no son
                   un Pareto: les falta lo único que un Pareto contesta,
                   que es cuántos ítems hacen el 80 %. El porcentaje sale
                   del backend --el mismo `acumuladoPct` que muestra la
                   tabla de arriba-- y no se vuelve a sumar acá: serían
                   dos números que un día no coinciden, y se ven uno al
                   lado del otro. */
                acumuladoPct={items.pareto.items.slice(0, 15).map((i) => i.acumuladoPct)}
                formatearValor={colones}
                mensajeVacio="No hay nada positivo en el período."
              />
            </div>
          </Card>

          <Card>
            <CardTitle>
                Matriz de volumen y margen{" "}
                <QueSignifica clave="rentabilidad.matriz" que="la matriz de volumen y margen" />
              </CardTitle>
            <CardDescription>
              Los cortes son las medianas del catálogo: volumen {items.matriz.cortes.volumen} y
              margen unitario {colones(items.matriz.cortes.margenUnitario)}. Toque un cuadrante para
              ver sus ítems.
              {items.matriz.sinClasificar > 0 &&
                ` ${items.matriz.sinClasificar} ítem(s) no se clasifican porque no tienen costo cargado.`}
            </CardDescription>
            {/* CADA CUADRANTE CON SU NOMBRE, SU EXPLICACIÓN Y SU ACCIÓN.
                El nombre solo —«Enigma»— no dice nada a quien no conoce
                la técnica, y la clasificación sin acción es una
                etiqueta: lo que el cuadro tiene que contestar es qué
                hacer con lo que cayó ahí. */}
            {/* EL COLOR SALE DE `coloresDeCuadrante`, NO DE ACA.
                El mismo cuadrante se pinta igual en los cuatro lugares
                donde aparece --esta matriz, la tabla de abajo, la ficha
                del item y las respuestas del asesor-- y para eso el mapa
                tiene que ser uno solo. El borde izquierdo acompaña al
                tinte a proposito: el color por si solo deja afuera a
                quien no distingue verde de rojo. */}
            <MatrizVolumenMargen
              cuadrantes={items.matriz.cuadrantes}
              conteo={items.matriz.conteo}
              elegido={cuadrante}
              alElegir={setCuadrante}
            />
            {cuadrante && (
              <>
                {/* Qué cuadrante se está mirando, con su color. Sin
                    esto, al bajar a la tabla se pierde cuál de las
                    cuatro tarjetas quedó apretada. */}
                <p className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
                  Ítems de
                  <PastillaCuadrante
                    clave={cuadrante}
                    nombre={items.matriz.cuadrantes.find((c) => c.clave === cuadrante)?.nombre}
                  />
                </p>
              <Table
                columns={[
                  { key: "nombre", header: "Ítem", render: (f) => String(f.nombre ?? "") },
                  { key: "tipo", header: "Tipo", render: (f) => String(f.tipo ?? "") },
                  { key: "volumen", header: "Volumen", render: (f) => String(f.volumen ?? "") },
                  {
                    key: "margenUnitario",
                    header: "Margen unitario",
                    render: (f) => oGuion(f.margenUnitario),
                  },
                  { key: "margen", header: "Margen total", render: (f) => colones(f.margen) },
                ]}
                data={items.matriz.items.filter((i) => i.cuadrante === cuadrante && !i.sinCosto)}
                rowKey={(f) => `${f.tipo}-${f.id ?? f.nombre}`}
                emptyMessage="Ningún ítem en este cuadrante."
              />
              </>
            )}
          </Card>

          <Salvedades items={[items.avisoDelTiempo]} />

          {/* LA RENTABILIDAD POR ÍTEM, CON EL MISMO COMPONENTE (punto 12
              de la cola del 14/12). Antes era una tabla distinta, con sus
              propias columnas y su propio orden, para el mismo tipo de
              pregunta: «dos tablas que se ven y funcionan distinto para
              el mismo tipo de pregunta son dos pantallas que hay que
              aprender por separado».
              
              Lo que la diferencia de la de arriba es lo que agrega: el
              precio promedio, el costo unitario, el margen unitario y el
              costo real con tiempo. El orden, las clases y el cuadrante
              son los mismos, que es el punto. */}
          <Card>
            <CardTitle>Rentabilidad por ítem</CardTitle>
            <CardDescription>
              Las mismas filas que el Pareto, con el detalle de precio y costo. El «costo real con
              tiempo» suma personal y sala, que son un supuesto de la clínica y no un gasto
              asentado.
            </CardDescription>
            <TablaPareto
              filas={items.pareto.items}
              lectura={items.pareto.lectura}
              criterio={items.pareto.criterio}
              alCambiarCriterio={setCriterioPareto}
              nombresDeCuadrante={Object.fromEntries(
                items.matriz.cuadrantes.map((c) => [c.clave, c.nombre])
              )}
              columnasExtra={[
                {
                  key: "linea",
                  header: "Línea",
                  render: (f) => etiquetaLinea(f.linea),
                },
                {
                  key: "precioPromedio",
                  header: "Precio promedio",
                  render: (f) => colones(f.precioPromedio),
                },
                {
                  key: "costoUnitario",
                  header: "Costo unitario",
                  render: (f) =>
                    f.sinCosto ? (
                      <span className="text-text-muted">—</span>
                    ) : (
                      oGuion(f.costoUnitario)
                    ),
                },
                {
                  key: "margenUnitario",
                  header: "Margen unitario",
                  render: (f) =>
                    f.sinCosto ? (
                      <span className="text-text-muted">—</span>
                    ) : (
                      oGuion(f.margenUnitario)
                    ),
                },
                {
                  key: "costoRealDelServicio",
                  header: "Costo real con tiempo",
                  // SIN TEXTOS LARGOS ADENTRO: «incompleto» es una
                  // pastilla, no un párrafo que explique qué falta. El
                  // aviso general está arriba de la tabla.
                  render: (f) =>
                    f.costoRealDelServicio === null ? (
                      <span className="text-text-muted">—</span>
                    ) : (
                      <span>
                        {colones(f.costoRealDelServicio)}
                        {f.faltantesDelCosto.length > 0 && (
                          <Badge variant="warning" className="ml-1.5">
                            incompleto
                          </Badge>
                        )}
                      </span>
                    ),
                },
              ]}
            />
          </Card>
          {/* EL PARETO DE CLIENTES (punto 11 del 16/12). El cálculo
              estaba desde la cola del 14/12 y ninguna pantalla lo
              llamaba. Va en esta pestaña y no en una propia porque es la
              tercera cara de la misma pregunta --quién sostiene el
              resultado-- después de los ítems y la rentabilidad por
              ítem. */}
          <TablaClientesPareto periodo={periodo} />

          {servicios && servicios.costosPorMinuto.length === 0 && (
            <Salvedades
              items={[
                "No hay costo por minuto cargado para ningún rol ni sala, así que el «costo real con tiempo» solo tiene los insumos. Cárguelo en la configuración de la clínica para que el costo del servicio esté completo.",
              ]}
            />
          )}
        </div>
      )}

      {seccion === "erosion" && (
        <div className="space-y-4">
          <Card>
            <CardTitle>Erosión de margen</CardTitle>
            <CardDescription>
              Cuando el costo de un producto sube en una compra y el precio no se ajusta, el margen
              se come la diferencia sin que nadie lo decida.
              {erosion && ` El margen mínimo que fijó la clínica es ${erosion.margenMinimo} %.`}
            </CardDescription>
            {erosion === null ? (
              <LoadingState forma="tabla" />
            ) : (
              <Table
                columns={[
                  { key: "nombre", header: "Ítem", render: (f) => String(f.nombre ?? "") },
                  {
                    key: "tipo",
                    header: "Alerta",
                    render: (f) => (
                      <Badge variant={f.tipo === "bajo_minimo" ? "error" : "warning"}>
                        {f.tipo === "bajo_minimo" ? "Bajo el mínimo" : "El costo subió"}
                      </Badge>
                    ),
                  },
                  { key: "costoActual", header: "Costo", render: (f) => colones(f.costoActual) },
                  { key: "precio", header: "Precio", render: (f) => colones(f.precio) },
                  { key: "margenPct", header: "Margen %", render: (f) => pct(f.margenPct) },
                  { key: "mensaje", header: "Qué pasó", render: (f) => String(f.mensaje ?? "") },
                ]}
                data={erosion.alertas}
                rowKey={(f) => `${f.tipo}-${f.productoId ?? f.servicioId}`}
                emptyMessage="Ninguna alerta: ningún costo subió sin que el precio se moviera."
              />
            )}
          </Card>

          {descuentos && (
            <>
              <Card>
                <CardTitle>Impacto de los descuentos</CardTitle>
                <CardDescription>{descuentos.descuentos.lectura}</CardDescription>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Table
                    columns={[
                      { key: "motivo", header: "Motivo", render: (f) => String(f.motivo ?? "") },
                      { key: "monto", header: "Margen entregado", render: (f) => colones(f.monto) },
                      { key: "cargos", header: "Cargos", render: (f) => String(f.cargos ?? "") },
                      { key: "autorizados", header: "Con autorización", render: (f) => String(f.autorizados ?? "") },
                    ]}
                    data={descuentos.descuentos.porMotivo}
                    rowKey={(f) => f.motivo}
                    emptyMessage="No se dieron descuentos."
                  />
                  <Table
                    columns={[
                      { key: "persona", header: "Quién lo aplicó", render: (f) => String(f.persona ?? "") },
                      { key: "monto", header: "Margen entregado", render: (f) => colones(f.monto) },
                      { key: "cargos", header: "Cargos", render: (f) => String(f.cargos ?? "") },
                    ]}
                    data={descuentos.descuentos.porPersona}
                    rowKey={(f) => f.persona}
                    emptyMessage="No se dieron descuentos."
                  />
                </div>
              </Card>
              <Card>
                <CardTitle>Margen de las campañas</CardTitle>
                <Table
                  columns={[
                    { key: "nombre", header: "Campaña", render: (f) => String(f.nombre ?? "") },
                    { key: "ventaAtribuida", header: "Venta atribuida", render: (f) => colones(f.ventaAtribuida) },
                    { key: "margenEstimado", header: "Margen estimado", render: (f) => colones(f.margenEstimado) },
                    { key: "costoMensajes", header: "Costo de los mensajes", render: (f) => colones(f.costoMensajes) },
                    {
                      key: "resultado",
                      header: "Resultado",
                      render: (f) => (
                        <span className={f.resultado < 0 ? "text-error" : "text-success"}>
                          {colones(f.resultado)}
                        </span>
                      ),
                    },
                  ]}
                  data={descuentos.campanas}
                  rowKey={(f) => f.campanaId}
                  emptyMessage="No se enviaron campañas en el período."
                />
                {descuentos.campanas[0] && <Salvedades items={[descuentos.campanas[0].salvedad]} />}
              </Card>
            </>
          )}
        </div>
      )}

      {seccion === "clientes" && (
        <div className="space-y-4">
          {equilibrio && (
            <Card>
              <CardTitle>
                Punto de equilibrio{" "}
                <QueSignifica clave="rentabilidad.equilibrio" que="el punto de equilibrio" />
              </CardTitle>
              <div className={REJILLA_DE_TARJETAS}>
                <KpiCard titulo="Costos fijos del período" valor={colones(equilibrio.costosFijos)} metrica="gastos" />
                <KpiCard
                  titulo="Hay que facturar"
                  valor={oGuion(equilibrio.facturacionNecesaria)}
                  detalle={`con un margen del ${pct(equilibrio.margenPct)}`}
                  metrica="ingresos"
                />
                <KpiCard
                  titulo="Cubierto"
                  valor={pct(equilibrio.cubiertoPct)}
                  detalle={`se facturó ${colones(equilibrio.facturacionReal)}`}
                  metrica="margen"
                  valorEstado={(equilibrio.cubiertoPct ?? 0) < 100 ? "aviso" : "exito"}
                />
              </div>
              <Salvedades titulo="Supuestos" items={equilibrio.supuestos} />
              <Table
                columns={[
                  { key: "linea", header: "Línea", render: (f) => etiquetaLinea(f.linea) },
                  { key: "margenPct", header: "Margen %", render: (f) => pct(f.margenPct) },
                  {
                    key: "facturacionNecesaria",
                    header: "Necesita facturar",
                    render: (f) => oGuion(f.facturacionNecesaria),
                  },
                  { key: "facturacionReal", header: "Facturó", render: (f) => colones(f.facturacionReal) },
                ]}
                data={equilibrio.porLinea}
                rowKey={(f) => f.linea}
                emptyMessage="Sin líneas con ventas."
              />
            </Card>
          )}
          <Card>
            <CardTitle>Rentabilidad por cliente</CardTitle>
            <CardDescription>
              El margen acumulado de toda su historia es el que alimenta el valor de vida del CRM.
            </CardDescription>
            {clientes === null ? (
              <LoadingState forma="tabla" />
            ) : (
              <Table
                columns={[
                  { key: "nombre", header: "Cliente", render: (f) => String(f.nombre ?? "") },
                  { key: "visitas", header: "Cuentas del período", render: (f) => String(f.visitas ?? "") },
                  { key: "ingresos", header: "Ingresos", render: (f) => colones(f.ingresos) },
                  { key: "margen", header: "Margen del período", render: (f) => colones(f.margen) },
                  { key: "margenPct", header: "Margen %", render: (f) => pct(f.margenPct) },
                  { key: "margenAcumulado", header: "Margen acumulado", render: (f) => colones(f.margenAcumulado) },
                ]}
                data={clientes}
                rowKey={(f) => f.propietarioId}
                emptyMessage="Ningún cliente con ventas en el período."
              />
            )}
          </Card>
        </div>
      )}

      {seccion === "sin_costo" && (
        <Card>
          <CardTitle>
                Ítems vendidos sin costo cargado{" "}
                <QueSignifica clave="rentabilidad.sin_costo" que="los ítems sin costo" />
              </CardTitle>
          <CardDescription>
            Mientras falte el costo, su margen es desconocido. Un producto se arregla en su ficha del
            inventario; un servicio, cargándole la receta de insumos.
          </CardDescription>
          {sinCosto === null ? (
            <LoadingState forma="tabla" />
          ) : (
            <Table
              columns={[
                { key: "nombre", header: "Ítem", render: (f) => String(f.nombre ?? "") },
                { key: "tipo", header: "Tipo", render: (f) => String(f.tipo ?? "") },
                { key: "linea", header: "Línea", render: (f) => etiquetaLinea(f.linea) },
                { key: "vendidos", header: "Vendidos", render: (f) => String(f.vendidos ?? "") },
                { key: "ingresos", header: "Ingreso", render: (f) => colones(f.ingresos) },
                { key: "motivo", header: "Qué falta", render: (f) => String(f.motivo ?? "") },
              ]}
              data={sinCosto}
              rowKey={(f) => `${f.tipo}-${f.id}`}
              emptyMessage="Todos los ítems vendidos tienen costo cargado."
            />
          )}
        </Card>
      )}
    </div>
  );
}

// =====================================================================
// §3 — FLUJO DE CAJA
// =====================================================================

function PanelFlujo() {
  const toast = useToast();
  const [semanas, setSemanas] = useState(8);
  const [saldoTexto, setSaldoTexto] = useState("");
  const [flujo, setFlujo] = useState<ProyeccionDeFlujo | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [posicion, setPosicion] = useState<{
    total: number;
    componentes: Array<{ concepto: string; monto: number }>;
  } | null>(null);

  const cargar = (saldo: number | null) => {
    resultadosApi
      .flujo({ semanas, saldoInicial: saldo })
      .then(setFlujo)
      .catch((e) => toast.error((e as Error).message));
  };

  useEffect(() => {
    cargar(saldoTexto === "" ? null : Number(saldoTexto));
    resultadosApi.posicion().then(setPosicion).catch(() => setPosicion(null));
  }, [semanas]);

  if (!flujo) return <LoadingState forma="tabla" />;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <p className="text-sm font-semibold text-text-primary">Flujo de caja proyectado</p>
        <QueSignifica clave="flujo.proyeccion" que="el flujo de caja proyectado" />
      </div>
      <div className="flex flex-wrap items-end gap-3" data-sin-guardar="no">
        <Select
          label="Semanas a proyectar"
          value={String(semanas)}
          onChange={(e) => setSemanas(Number(e.target.value))}
          options={[4, 6, 8, 10, 13].map((n) => ({ value: String(n), label: `${n} semanas` }))}
        />
        <Input
          label="Saldo de caja y bancos hoy"
          type="number"
          value={saldoTexto}
          placeholder={String(Math.round(flujo.saldoInicial))}
          onChange={(e) => setSaldoTexto(e.target.value)}
        />
        <Button
          variant="secondary"
          onClick={() => cargar(saldoTexto === "" ? null : Number(saldoTexto))}
        >
          Recalcular
        </Button>
      </div>

      <div
        className={`rounded-lg border p-3 text-sm ${
          flujo.primeraAlerta ? "border-error/30 bg-error/5" : "border-success/30 bg-success/5"
        }`}
      >
        <strong>{flujo.lectura}</strong>
      </div>

      <Salvedades titulo="Lo que hay que saber de esta proyección" items={flujo.supuestos} />

      {posicion && flujo.origenDelSaldo === "derivado" && (
        <Card>
          <CardTitle>De dónde salió el saldo inicial</CardTitle>
          <div className="divide-y divide-black/5">
            {posicion.componentes.map((c) => (
              <div key={c.concepto} className="flex justify-between py-1 text-sm">
                <span className="text-text-muted">{c.concepto}</span>
                <span>{colones(c.monto)}</span>
              </div>
            ))}
            <div className="flex justify-between py-1 text-sm font-medium">
              <span>Posición derivada</span>
              <span>{colones(posicion.total)}</span>
            </div>
          </div>
        </Card>
      )}

      <Table
        columns={[
          { key: "etiqueta", header: "Semana", render: (f) => String(f.etiqueta ?? "") },
          { key: "saldoInicial", header: "Saldo inicial", render: (f) => colones(f.saldoInicial) },
          {
            key: "entradasComprometidas",
            header: "Entradas comprometidas",
            render: (f) => colones(f.entradasComprometidas),
          },
          {
            key: "entradasEstimadas",
            header: "Entradas estimadas",
            render: (f) => <span className="italic">{colones(f.entradasEstimadas)}</span>,
          },
          {
            key: "salidasComprometidas",
            header: "Salidas comprometidas",
            render: (f) => colones(f.salidasComprometidas),
          },
          {
            key: "salidasEstimadas",
            header: "Salidas estimadas",
            render: (f) => <span className="italic">{colones(f.salidasEstimadas)}</span>,
          },
          {
            key: "saldoFinal",
            header: "Saldo final",
            render: (f) => (
              <span className={f.alerta ? "font-semibold text-error" : ""}>
                {colones(f.saldoFinal)}
                {f.alerta && " ⚠"}
              </span>
            ),
          },
          {
            key: "detalle",
            header: "",
            render: (f) => (
              <button
                type="button"
                className="text-primary underline"
                onClick={() => setAbierta(abierta === f.semana ? null : f.semana)}
              >
                {abierta === f.semana ? "Cerrar" : "Ver qué la compone"}
              </button>
            ),
          },
        ]}
        data={flujo.semanas}
        rowKey={(f) => f.semana}
        emptyMessage="Sin semanas que proyectar."
      />

      {abierta && (
        <Card>
          <CardTitle>Qué compone la semana del {abierta}</CardTitle>
          <Table
            columns={[
              { key: "concepto", header: "Concepto", render: (f) => String(f.concepto ?? "") },
              {
                key: "tipo",
                header: "Tipo",
                render: (d) => (d.tipo === "entrada" ? "Entrada" : "Salida"),
              },
              {
                key: "naturaleza",
                header: "Naturaleza",
                render: (d) => (
                  <Badge variant={d.naturaleza === "comprometido" ? "info" : "neutral"}>
                    {d.naturaleza === "comprometido" ? "Comprometido" : "Estimado"}
                  </Badge>
                ),
              },
              { key: "monto", header: "Monto", render: (d) => colones(d.monto) },
              { key: "origen", header: "De dónde sale", render: (f) => String(f.origen ?? "") },
            ]}
            data={flujo.semanas.find((s) => s.semana === abierta)?.detalle ?? []}
            rowKey={(d) => `${d.concepto}-${d.monto}`}
            emptyMessage="Esa semana no tiene movimientos previstos."
          />
        </Card>
      )}
    </div>
  );
}

// =====================================================================
// §4 — PRESUPUESTO
// =====================================================================

function PanelPresupuesto({ puedeEditar }: { puedeEditar: boolean }) {
  const toast = useToast();
  const anioActual = Number(hoyISO().slice(0, 4));
  const [anio, setAnio] = useState(anioActual);
  const [lista, setLista] = useState<Presupuesto[] | null>(null);
  const [seg, setSeg] = useState<Seguimiento | null>(null);
  const [abrirCarga, setAbrirCarga] = useState(false);

  const cargar = () => {
    resultadosApi.presupuestos().then((r) => setLista(r.presupuestos)).catch(() => setLista([]));
    resultadosApi
      .seguimiento(anio)
      .then(setSeg)
      .catch((e) => toast.error((e as Error).message));
  };

  useEffect(cargar, [anio]);

  if (!seg) return <LoadingState forma="tabla" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Select
          label="Año"
          value={String(anio)}
          onChange={(e) => setAnio(Number(e.target.value))}
          options={[anioActual + 1, anioActual, anioActual - 1, anioActual - 2].map((a) => ({
            value: String(a),
            label: String(a),
          }))}
        />
        {puedeEditar && <Button onClick={() => setAbrirCarga(true)}>Cargar un presupuesto</Button>}
      </div>

      <Salvedades items={seg.salvedades} />
      <div className="flex items-center gap-1">
        <p className="text-sm font-semibold text-text-primary">Avance contra el presupuesto</p>
        <QueSignifica clave="presupuesto.avance" que="el presupuesto y su avance" />
      </div>
      <p className="text-sm text-text-muted">
        El semáforo: en ingresos, verde desde el {Math.round(seg.cortes.ingresoAmbar * 100)} % de la
        meta y rojo debajo del {Math.round(seg.cortes.ingresoRojo * 100)} %. En gastos al revés:
        ámbar desde el {Math.round(seg.cortes.gastoAmbar * 100)} % y rojo desde el{" "}
        {Math.round(seg.cortes.gastoRojo * 100)} %. El color de un mes es el peor de los dos.
      </p>

      <Table
        columns={[
          { key: "mes", header: "Mes", render: (f) => MESES[f.mes - 1] },
          {
            key: "ingresoPresupuestado",
            header: "Ingreso meta",
            render: (f) => colones(f.ingresoPresupuestado),
          },
          { key: "ingresoReal", header: "Ingreso real", render: (f) => colones(f.ingresoReal) },
          { key: "gastoPresupuestado", header: "Gasto meta", render: (f) => colones(f.gastoPresupuestado) },
          { key: "gastoReal", header: "Gasto real", render: (f) => colones(f.gastoReal) },
          {
            key: "semaforo",
            header: "Cómo va",
            render: (f) => (
              <Badge variant={COLOR_SEMAFORO[f.semaforo]}>
                {f.semaforo === "sin_meta" ? "Sin meta cargada" : f.semaforo}
              </Badge>
            ),
          },
        ]}
        data={seg.resumenPorMes}
        rowKey={(f) => String(f.mes)}
        emptyMessage="Sin datos del año."
      />

      <Card>
        <CardTitle>Detalle por línea</CardTitle>
        <Table
          columns={[
            { key: "mes", header: "Mes", render: (f) => MESES[f.mes - 1] },
            { key: "nombre", header: "Línea", render: (f) => String(f.nombre ?? "") },
            { key: "tipo", header: "Tipo", render: (f) => String(f.tipo ?? "") },
            { key: "presupuesto", header: "Meta", render: (f) => colones(f.presupuesto) },
            { key: "real", header: "Real", render: (f) => colones(f.real) },
            {
              key: "diferencia",
              header: "Diferencia",
              render: (f) => (
                <span>
                  {colones(f.diferencia)}{" "}
                  <span className="text-xs text-text-muted">({pct(f.diferenciaPct)})</span>
                </span>
              ),
            },
            {
              key: "semaforo",
              header: "",
              render: (f) => (
                <Badge variant={COLOR_SEMAFORO[f.semaforo]}>
                  {f.semaforo === "sin_meta" ? "sin meta" : f.semaforo}
                </Badge>
              ),
            },
          ]}
          data={seg.filas}
          rowKey={(f) => `${f.mes}-${f.linea}-${f.tipo}`}
          emptyMessage="Sin filas."
        />
      </Card>

      {lista && lista.length > 0 && (
        <Card>
          <CardTitle>Versiones guardadas</CardTitle>
          <CardDescription>
            Solo una está vigente por año. Las anteriores no se borran: comparar el real contra un
            presupuesto que se bajó a mitad de año esconde justamente lo que había que ver.
          </CardDescription>
          <Table
            columns={[
              { key: "anio", header: "Año", render: (f) => String(f.anio ?? "") },
              { key: "nombre", header: "Versión", render: (f) => String(f.nombre ?? "") },
              {
                key: "vigente",
                header: "",
                render: (f) =>
                  f.vigente ? (
                    <Badge variant="success">Vigente</Badge>
                  ) : puedeEditar ? (
                    <button
                      type="button"
                      className="text-primary underline"
                      onClick={() =>
                        resultadosApi
                          .fijarVigente(f.id)
                          .then(cargar)
                          .catch((e) => toast.error((e as Error).message))
                      }
                    >
                      Dejarla vigente
                    </button>
                  ) : null,
              },
              { key: "totalIngresos", header: "Ingresos meta", render: (f) => colones(f.totalIngresos) },
              { key: "totalGastos", header: "Gastos meta", render: (f) => colones(f.totalGastos) },
              { key: "lineas", header: "Filas", render: (f) => String(f.lineas ?? "") },
            ]}
            data={lista}
            rowKey={(f) => f.id}
            emptyMessage="Sin presupuestos cargados."
          />
        </Card>
      )}

      {abrirCarga && (
        <ModalPresupuesto
          anio={anio}
          onClose={() => setAbrirCarga(false)}
          onGuardado={() => {
            setAbrirCarga(false);
            cargar();
          }}
        />
      )}
    </div>
  );
}

function ModalPresupuesto({
  anio,
  onClose,
  onGuardado,
}: {
  anio: number;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [nombre, setNombre] = useState("Original");
  const [ajuste, setAjuste] = useState("10");
  const [csv, setCsv] = useState("");
  const [metaAnual, setMetaAnual] = useState("");
  const [lineas, setLineas] = useState<LineaPresupuesto[]>([]);
  const [errores, setErrores] = useState<Array<{ fila: number; texto: string; motivo: string }>>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const leer = async () => {
    try {
      const r = await resultadosApi.leerCsv(csv);
      setLineas(r.lineas);
      setErrores(r.errores);
      setAviso(
        r.errores.length > 0
          ? `Se leyeron ${r.lineas.length} fila(s) y ${r.errores.length} tienen problemas. Corríjalas antes de guardar: guardar las que se pudieron deja un presupuesto a medias que parece completo.`
          : `Se leyeron ${r.lineas.length} fila(s), todas bien.`
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const generar = async () => {
    try {
      const r = await resultadosApi.desdeAnioAnterior(anio, Number(ajuste));
      setLineas(r.lineas);
      setErrores([]);
      setAviso(r.aviso);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /**
   * REPARTIR UNA META ANUAL POR ESTACIÓN — prompt 13b, §6:
   * «una meta anual se reparte por mes según los índices, en lugar de
   * dividirla entre 12».
   *
   * EL DEFECTO QUE ESTO CIERRA, de la matriz del 2026-11-30: la función
   * y el endpoint existían desde el 13b
   * (`estacionalidadApi.presupuesto`) y NINGUNA pantalla los llamaba.
   * Quien tenía una meta anual solo podía dividirla entre doce a mano, y
   * un presupuesto así da doce meses en rojo o en verde por la estación
   * y no por la gestión: enero siempre incumple, diciembre siempre
   * sobra, y el seguimiento no sirve para decidir nada.
   */
  const repartirMeta = async () => {
    const meta = Number(metaAnual);
    if (!Number.isFinite(meta) || meta <= 0) {
      toast.error("Escriba la meta anual de ingresos.");
      return;
    }
    try {
      const r = await estacionalidadApi.presupuesto(meta, anio);
      // El reparto viene por mes; el presupuesto del 10b lleva línea y
      // tipo. Entra como INGRESO de «general»: una meta anual es de toda
      // la clínica, y repartirla por línea sería inventar una meta por
      // línea que nadie fijó.
      setLineas(
        r.meses.map((m) => ({
          // `mes` viene como «2027-03»: el presupuesto del 10b quiere el
          // número del mes.
          mes: Number(m.mes.slice(5, 7)),
          linea: "general",
          tipo: "ingreso" as const,
          monto: m.meta,
        }))
      );
      setErrores([]);
      setAviso(r.lectura);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const guardar = async () => {
    if (errores.length > 0) {
      toast.error("Hay filas con problemas: corríjalas antes de guardar.");
      return;
    }
    setGuardando(true);
    try {
      await resultadosApi.crearPresupuesto({ anio, nombre, vigente: true, lineas });
      toast.exito("Presupuesto guardado y dejado vigente.");
      onGuardado();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Cargar el presupuesto de ${anio}`} ancho="xl">
      <div className="space-y-4">
        <Input label="Nombre de la versión" value={nombre} onChange={(e) => setNombre(e.target.value)} />

        <Card>
          <CardTitle>Generarlo desde el año anterior</CardTitle>
          <CardDescription>
            Parte del real de {anio - 1}, mes por mes y línea por línea, con un porcentaje de ajuste.
            No se divide un total en doce: la clínica no vende lo mismo en enero que en diciembre.
          </CardDescription>
          <div className="flex items-end gap-3">
            <Input
              label="Ajuste (%)"
              type="number"
              value={ajuste}
              onChange={(e) => setAjuste(e.target.value)}
            />
            <Button variant="secondary" onClick={generar}>
              Generar
            </Button>
          </div>
        </Card>

        <Card>
          <CardTitle>O repartir una meta anual por la estación</CardTitle>
          <CardDescription>
            Si la dirección ya fijó cuánto quiere facturar en el año, acá se reparte mes por mes con
            los índices estacionales de la clínica —no dividido entre doce—. Dividir entre doce hace
            que enero siempre incumpla y diciembre siempre sobre: el seguimiento mediría la estación
            y no la gestión.
          </CardDescription>
          <div className="flex items-end gap-3">
            <Input
              label="Meta anual de ingresos (₡)"
              type="number"
              value={metaAnual}
              onChange={(e) => setMetaAnual(e.target.value)}
            />
            <Button variant="secondary" onClick={repartirMeta}>
              Repartir
            </Button>
          </div>
        </Card>

        <Card>
          <CardTitle>O pegarlo desde Excel</CardTitle>
          <CardDescription>
            Cuatro columnas: mes (1 a 12), línea (el código, o «general» para toda la clínica), tipo
            («ingreso» o «gasto») y monto. En Excel, «Guardar como CSV» y pegue acá. Sirven la coma y
            el punto y coma.
          </CardDescription>
          <textarea
            className="h-32 w-full rounded-lg border border-black/10 p-2 font-mono text-xs"
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={"mes;linea;tipo;monto\n1;consulta;ingreso;1200000\n1;general;gasto;800000"}
          />
          <Button variant="secondary" onClick={leer}>
            Leer lo pegado
          </Button>
        </Card>

        {aviso && <Salvedades items={[aviso]} />}
        {errores.length > 0 && (
          <Table
            columns={[
              { key: "fila", header: "Fila", render: (f) => String(f.fila ?? "") },
              { key: "texto", header: "Lo que dice", render: (f) => String(f.texto ?? "") },
              { key: "motivo", header: "Qué está mal", render: (f) => String(f.motivo ?? "") },
            ]}
            data={errores}
            rowKey={(f) => String(f.fila)}
            emptyMessage=""
          />
        )}
        {lineas.length > 0 && (
          <p className="text-sm text-text-muted">
            Se van a guardar {lineas.length} fila(s) y esta versión queda vigente.
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando || lineas.length === 0}>
            Guardar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// =====================================================================
// §5 — IVA
// =====================================================================

function PanelIva({ periodo }: { periodo: { desde: string; hasta: string } }) {
  const toast = useToast();
  const [iva, setIva] = useState<ResumenIva | null>(null);

  useEffect(() => {
    resultadosApi
      .iva(periodo.desde, periodo.hasta)
      .then(setIva)
      .catch((e) => toast.error((e as Error).message));
  }, [periodo.desde, periodo.hasta]);

  if (!iva) return <LoadingState forma="tabla" />;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
        <strong>Este resumen no es la declaración.</strong> La declaración la presenta el contador en
        el sistema de Hacienda, y es él quien decide qué es acreditable.
      </div>

      {/*
        EL CERO QUE NO ES CERO. Medicavet reporto «el IVA del periodo sale
        en cero» teniendo ventas cargadas a diario. Es cierto, y es
        correcto: sus ventas vinieron de Digital Vet y la facturacion
        electronica no esta encendida, asi que no hay comprobantes de
        donde sacar el impuesto. Lo que faltaba era decirlo arriba y no
        enterrado entre las salvedades, porque un ₡0 sin explicacion se
        lee como «no se vendio nada».
      */}
      {iva.sinComprobantes && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <strong>El IVA da cero porque no hay comprobantes, no porque no haya ventas.</strong>{" "}
          En el período hay{" "}
          <strong>{iva.sinComprobantes.cuentas.toLocaleString("es-CR")} venta(s)</strong> cobrada(s)
          por <strong>{colones(iva.sinComprobantes.montoVendido)}</strong>, y ninguna factura
          electrónica emitida.{" "}
          {iva.sinComprobantes.cargosConTarifa === 0
            ? `Ninguno de los ${iva.sinComprobantes.cargos.toLocaleString("es-CR")} renglones cobrados trae tarifa de IVA, así que el impuesto no se puede reconstruir desde la venta sin suponer una tarifa que nadie declaró.`
            : `${iva.sinComprobantes.cargosConTarifa.toLocaleString("es-CR")} de ${iva.sinComprobantes.cargos.toLocaleString("es-CR")} renglones traen tarifa; el resto no.`}{" "}
          Este resumen vuelve a tener sentido cuando la facturación electrónica esté encendida.
        </div>
      )}

      <div className="flex items-center gap-1">
        <p className="text-sm font-semibold text-text-primary">IVA del período</p>
        <QueSignifica clave="iva.periodo" que="el IVA del período" />
      </div>
      <div className={REJILLA_DE_TARJETAS}>
        <KpiCard titulo="IVA de ventas" valor={colones(iva.ventas.impuestoNeto)} metrica="ingresos" />
        <KpiCard
          titulo="Notas de crédito"
          valor={colones(iva.ventas.impuestoNotasCredito)}
          detalle="restadas del IVA de ventas"
          metrica="gastos"
        />
        {/* EL IVA DEVUELTO, SOLO SI LO HUBO. No se resta del IVA de
            ventas: la clínica lo declara igual y lo recupera ante
            Hacienda, así que mostrarlo restado haría declarar de menos. */}
        {iva.ventas.ivaDevueltoPorTarjeta > 0 && (
          <KpiCard
            titulo="IVA devuelto por tarjeta"
            valor={colones(iva.ventas.ivaDevueltoPorTarjeta)}
            detalle="no se cobró al cliente; se recupera ante Hacienda"
            metrica="ingresos"
          />
        )}
        <KpiCard
          titulo="IVA acreditable de compras"
          valor={colones(iva.compras.acreditable)}
          detalle={`${iva.compras.comprobantes} comprobante(s) recibidos`}
          metrica="gastos"
        />
        <KpiCard
          titulo="Diferencia estimada"
          valor={colones(iva.diferenciaEstimada)}
          metrica="saldo"
          valorEstado={iva.diferenciaEstimada > 0 ? "aviso" : "exito"}
        />
      </div>

      <div className="flex justify-end">
        <MenuExportar
          onExportar={(f) =>
            resultadosApi
              .exportarIva(periodo.desde, periodo.hasta, f === "pdf" ? "pdf" : "xlsx")
              .then(({ blob, filename }) =>
                guardarComoArchivo(blob, filename ?? `iva-del-período.${f}`)
              )
              .catch((e) => toast.error((e as Error).message))
          }
        />
      </div>

      <Table
        columns={[
          { key: "nombre", header: "Tarifa", render: (f) => String(f.nombre ?? "") },
          { key: "tarifaPct", header: "%", render: (f) => `${f.tarifaPct} %` },
          { key: "base", header: "Base imponible", render: (f) => colones(f.base) },
          { key: "impuesto", header: "IVA", render: (f) => colones(f.impuesto) },
          { key: "comprobantes", header: "Comprobantes", render: (f) => String(f.comprobantes ?? "") },
        ]}
        data={iva.ventas.porTarifa}
        rowKey={(f) => f.codigoTarifa}
        emptyMessage="No se emitieron comprobantes en el período."
      />

      <Salvedades titulo="Lo que este resumen no hace" items={iva.advertencias} />
      <p className="text-xs text-text-muted">{iva.fuenteOficial}</p>
    </div>
  );
}

// =====================================================================
// §7 — SIMULADOR
// =====================================================================

function PanelSimulador({ periodo }: { periodo: { desde: string; hasta: string } }) {
  const toast = useToast();
  const [base, setBase] = useState<ModeloBase | null>(null);
  const [palancas, setPalancas] = useState<Palanca[]>([]);
  const [arrastre, setArrastre] = useState(false);
  const [corrida, setCorrida] = useState<RespuestaCorrida | null>(null);
  const [guardados, setGuardados] = useState<EscenarioGuardado[]>([]);
  const [nombre, setNombre] = useState("");
  const [inversa, setInversa] = useState<RespuestaInversa | null>(null);
  const [costoNuevo, setCostoNuevo] = useState("1000000");
  const [itemInversa, setItemInversa] = useState("");
  const [diagnosticos, setDiagnosticos] = useState<Diagnostico[] | null>(null);

  useEffect(() => {
    resultadosApi
      .base(periodo.desde, periodo.hasta, {})
      .then((m) => {
        setBase(m);
        if (m.items[0]) setItemInversa(m.items[0].clave);
      })
      .catch((e) => toast.error((e as Error).message));
    resultadosApi.escenarios().then((r) => setGuardados(r.escenarios)).catch(() => setGuardados([]));
    resultadosApi
      .diagnosticos(periodo.desde, periodo.hasta, "no_rentables")
      .then((r) => setDiagnosticos(r.diagnosticos))
      .catch(() => setDiagnosticos(null));
  }, [periodo.desde, periodo.hasta]);

  const lineas = useMemo(
    () => [...new Set((base?.items ?? []).map((i) => i.linea))],
    [base]
  );

  const correr = async () => {
    try {
      const r = await resultadosApi.correr({
        periodo,
        palancas,
        aplicarArrastre: arrastre,
      });
      setCorrida(r);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const preguntar = async () => {
    try {
      setInversa(
        await resultadosApi.inversa({
          pregunta: "volumen",
          clave: itemInversa,
          costoFijoNuevo: Number(costoNuevo),
        })
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (!base) return <LoadingState forma="tabla" />;

  return (
    <div className="space-y-4">
      <Salvedades
        titulo="Cómo leer un escenario"
        items={[
          "La base es lo que pasó en el período elegido. Las palancas se aplican en un orden fijo: mezcla, volumen, precio, costo variable, costos fijos y arrastre.",
          "Cambiar el precio NO baja el volumen por sí solo: la elasticidad no está medida. Si espera vender menos, agréguelo con la palanca de volumen y el supuesto queda escrito.",
          ...base.advertencias,
        ]}
      />

      <div className={REJILLA_DE_TARJETAS}>
        <KpiCard titulo="Ingresos de la base" valor={colones(base.items.reduce((s, i) => s + i.volumen * i.precio, 0))} metrica="ingresos" />
        <KpiCard titulo="Costos fijos" valor={colones(base.costosFijos)} metrica="gastos" />
        <KpiCard titulo="Ítems en la base" valor={String(base.items.length)} metrica="consumo" />
        <KpiCard
          titulo="Minutos de agenda disponibles"
          valor={String(base.capacidad.minutosDisponibles)}
          detalle={`se usaron ${base.capacidad.minutosUsados}`}
          metrica="ocupacion"
        />
      </div>

      <Card>
        <CardTitle>
          Palancas{" "}
          <QueSignifica clave="simulador.escenario" que="el simulador de escenarios" />
        </CardTitle>
        <CardDescription>
          Se combinan. Cada una dice sobre qué actúa: toda la clínica, una línea o un ítem.
        </CardDescription>
        <div className="space-y-2">
          {palancas.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-black/5 p-2">
              <span className="text-sm">{describirPalanca(p, base)}</span>
              <button
                type="button"
                className="text-sm text-error underline"
                onClick={() => setPalancas(palancas.filter((_, j) => j !== i))}
              >
                Quitar
              </button>
            </div>
          ))}
          {palancas.length === 0 && (
            <p className="text-sm text-text-muted">
              Sin palancas, el escenario devuelve exactamente la base. Agregue una.
            </p>
          )}
        </div>
        <AgregarPalanca
          lineas={lineas}
          items={base.items}
          onAgregar={(p) => setPalancas([...palancas, p])}
        />
        {base.arrastre.length > 0 && (
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={arrastre} onChange={(e) => setArrastre(e.target.checked)} />
            Aplicar el arrastre medido entre líneas ({base.arrastre.length} medido(s) en el análisis
            del 13). Es un supuesto y se puede apagar.
          </label>
        )}
        <div className="mt-3 flex justify-end">
          <Button onClick={correr}>Correr el escenario</Button>
        </div>
      </Card>

      {corrida && (
        <>
          <div className={REJILLA_DE_TARJETAS}>
            <KpiCard
              titulo="Resultado de la base"
              valor={colones(corrida.escenario.base.resultadoOperativo)}
              metrica="resultado_operativo"
            />
            <KpiCard
              titulo="Resultado del escenario"
              valor={colones(corrida.escenario.escenario.resultadoOperativo)}
              metrica="resultado_operativo"
              valorEstado={corrida.escenario.diferencia.resultadoOperativo >= 0 ? "exito" : "error"}
            />
            <KpiCard
              titulo="Diferencia"
              valor={colones(corrida.escenario.diferencia.resultadoOperativo)}
              detalle={`margen ${colones(corrida.escenario.diferencia.margen)}`}
              metrica="margen"
            />
          </div>

          <Card>
            <CardTitle>Antes y después</CardTitle>
            <Table
              columns={[
                { key: "concepto", header: "Concepto", render: (f) => String(f.concepto ?? "") },
                { key: "antes", header: "Base", render: (f) => colones(Number(f.antes)) },
                { key: "despues", header: "Escenario", render: (f) => colones(Number(f.despues)) },
              ]}
              data={[
                {
                  concepto: "Ingresos",
                  antes: corrida.escenario.base.ingresos,
                  despues: corrida.escenario.escenario.ingresos,
                },
                {
                  concepto: "Costo variable",
                  antes: corrida.escenario.base.costoVariable,
                  despues: corrida.escenario.escenario.costoVariable,
                },
                {
                  concepto: "Margen de contribución",
                  antes: corrida.escenario.base.margen,
                  despues: corrida.escenario.escenario.margen,
                },
                {
                  concepto: "Costos fijos",
                  antes: corrida.escenario.base.costosFijos,
                  despues: corrida.escenario.escenario.costosFijos,
                },
                {
                  concepto: "Resultado operativo",
                  antes: corrida.escenario.base.resultadoOperativo,
                  despues: corrida.escenario.escenario.resultadoOperativo,
                },
              ]}
              rowKey={(f) => String(f.concepto)}
              emptyMessage=""
            />
          </Card>

          <Card>
            <CardTitle>Cascada del resultado</CardTitle>
            <ChartBarras
              datos={corrida.escenario.cascada.map((c) => ({
                etiqueta: c.concepto,
                valor: c.monto,
                color: colorDeMetrica(c.monto >= 0 ? "margen" : "gastos"),
              }))}
              formatearValor={colones}
            />
          </Card>

          <Card>
            <CardTitle>Sensibilidad</CardTitle>
            <CardDescription>{corrida.tornado.lectura}</CardDescription>
            <ChartBarras
              datos={corrida.tornado.barras.map((b) => ({
                etiqueta: b.palanca,
                valor: b.amplitud,
                color: colorDeMetrica("margen"),
              }))}
              formatearValor={colones}
            />
          </Card>

          <div
            className={`rounded-lg border p-3 text-sm ${
              corrida.escenario.capacidad.alcanza
                ? "border-success/30 bg-success/5"
                : "border-warning/30 bg-warning/5"
            }`}
          >
            {corrida.escenario.capacidad.mensaje}
          </div>

          <Card>
            <CardTitle>Punto de equilibrio del escenario</CardTitle>
            <p className="text-sm">
              Con el margen del {pct(corrida.escenario.puntoDeEquilibrio.margenPct)} hay que facturar{" "}
              <strong>{oGuion(corrida.escenario.puntoDeEquilibrio.facturacionNecesaria)}</strong> para
              cubrir los costos fijos.
            </p>
          </Card>

          <Salvedades
            titulo="Supuestos de este escenario"
            items={[...corrida.escenario.supuestos, ...corrida.escenario.advertencias]}
          />

          <Card>
            <CardTitle>Guardar para comparar</CardTitle>
            <div className="flex flex-wrap items-end gap-3">
              <Input
                label="Nombre del escenario"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
              />
              <Button
                variant="secondary"
                onClick={() =>
                  resultadosApi
                    .guardarEscenario({
                      nombre,
                      base: { periodo },
                      palancas,
                      supuestos: corrida.escenario.supuestos,
                      resultado: corrida.escenario.escenario,
                    })
                    .then(() => {
                      toast.exito("Escenario guardado.");
                      setNombre("");
                      return resultadosApi.escenarios().then((r) => setGuardados(r.escenarios));
                    })
                    .catch((e) => toast.error((e as Error).message))
                }
                disabled={nombre.trim() === ""}
              >
                Guardar
              </Button>
            </div>
          </Card>
        </>
      )}

      <Card>
        <CardTitle>Pregunta inversa</CardTitle>
        <CardDescription>
          «¿Cuántas consultas más necesito para pagar un médico nuevo?». Se resuelve con el margen
          unitario del ítem, y se redondea hacia arriba: media consulta no existe.
        </CardDescription>
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Ítem"
            value={itemInversa}
            onChange={(e) => setItemInversa(e.target.value)}
            options={base.items.map((i) => ({ value: i.clave, label: i.nombre }))}
          />
          <Input
            label="Costo fijo nuevo"
            type="number"
            value={costoNuevo}
            onChange={(e) => setCostoNuevo(e.target.value)}
          />
          <Button variant="secondary" onClick={preguntar}>
            Calcular
          </Button>
        </div>
        {inversa && (
          <div className="mt-3 space-y-1 text-sm">
            <p className="font-medium">{inversa.pregunta}</p>
            <p>{inversa.lectura}</p>
            {inversa.capacidad && <p className="text-text-muted">{inversa.capacidad}</p>}
          </div>
        )}
      </Card>

      {guardados.length > 0 && (
        <Card>
          <CardTitle>Escenarios guardados</CardTitle>
          <Table
            columns={[
              { key: "nombre", header: "Nombre", render: (f) => String(f.nombre ?? "") },
              { key: "creadoEn", header: "Guardado", render: (f) => f.creadoEn.slice(0, 10) },
              {
                key: "palancas",
                header: "Palancas",
                render: (f) => `${f.palancas.length}`,
              },
              {
                key: "acciones",
                header: "",
                render: (f) => (
                  <button
                    type="button"
                    className="text-primary underline"
                    onClick={() => {
                      setPalancas(f.palancas);
                      setCorrida(null);
                    }}
                  >
                    Cargar sus palancas
                  </button>
                ),
              },
            ]}
            data={guardados}
            rowKey={(f) => f.id}
            emptyMessage=""
          />
        </Card>
      )}

      {diagnosticos && (
        <Card>
          <CardTitle>Lo que no es rentable</CardTitle>
          <CardDescription>
            Los mismos diagnósticos que el asesor de gestión usa para responder.
          </CardDescription>
          <div className="space-y-3">
            {diagnosticos.map((d) => (
              <div key={d.clave} className="rounded-lg border border-black/5 p-3">
                <p className="text-sm font-medium text-text">{d.titulo}</p>
                <p className="text-sm">{d.lectura}</p>
                <ul className="mt-1 list-disc pl-5 text-xs text-text-muted">
                  {d.supuestos.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function describirPalanca(p: Palanca, base: ModeloBase): string {
  const alcance = (a: unknown) => {
    const x = a as { todo?: true; linea?: string; clave?: string };
    if (x.todo) return "toda la clínica";
    if (x.linea) return etiquetaLinea(x.linea);
    return base.items.find((i) => i.clave === x.clave)?.nombre ?? x.clave ?? "";
  };
  if (p.tipo === "volumen") return `Volumen de ${alcance(p.alcance)}: ${p.pct > 0 ? "+" : ""}${p.pct} %`;
  if (p.tipo === "precio") return `Precio de ${alcance(p.alcance)}: ${p.pct > 0 ? "+" : ""}${p.pct} %`;
  if (p.tipo === "costo_variable")
    return `Costo variable de ${alcance(p.alcance)}: ${p.pct > 0 ? "+" : ""}${p.pct} %`;
  if (p.tipo === "costo_fijo")
    return `Costo fijo «${p.nombre}»: ${p.monto > 0 ? "+" : ""}${colones(p.monto)}`;
  if (p.tipo === "capacidad") return `Capacidad: ${p.minutosExtra} minutos más de agenda`;
  return `Mezcla: mover el ${p.pct} % del volumen de ${
    base.items.find((i) => i.clave === p.de)?.nombre ?? p.de
  } a ${base.items.find((i) => i.clave === p.a)?.nombre ?? p.a}`;
}

function AgregarPalanca({
  lineas,
  items,
  onAgregar,
}: {
  lineas: string[];
  items: ModeloBase["items"];
  onAgregar: (p: Palanca) => void;
}) {
  const [tipo, setTipo] = useState<Palanca["tipo"]>("volumen");
  const [sobre, setSobre] = useState("todo");
  const [valor, setValor] = useState("10");
  const [destino, setDestino] = useState(items[0]?.clave ?? "");

  const alcanceDe = () => {
    if (sobre === "todo") return { todo: true as const };
    if (sobre.startsWith("linea:")) return { linea: sobre.slice(6) };
    return { clave: sobre.slice(5) };
  };

  const agregar = () => {
    const n = Number(valor);
    if (!Number.isFinite(n)) return;
    if (tipo === "costo_fijo") {
      onAgregar({ tipo: "costo_fijo", nombre: "costo fijo nuevo", monto: n });
    } else if (tipo === "capacidad") {
      onAgregar({ tipo: "capacidad", minutosExtra: n });
    } else if (tipo === "mezcla") {
      onAgregar({ tipo: "mezcla", de: sobre.replace(/^item:/, ""), a: destino, pct: n });
    } else {
      onAgregar({ tipo, alcance: alcanceDe(), pct: n } as Palanca);
    }
  };

  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-black/10 p-3">
      <Select
        label="Palanca"
        value={tipo}
        onChange={(e) => setTipo(e.target.value as Palanca["tipo"])}
        options={[
          { value: "volumen", label: "Volumen" },
          { value: "precio", label: "Precio" },
          { value: "costo_variable", label: "Costo de un insumo" },
          { value: "costo_fijo", label: "Costo fijo nuevo o eliminado" },
          { value: "capacidad", label: "Capacidad (minutos de agenda)" },
          { value: "mezcla", label: "Mezcla (mover volumen de un ítem a otro)" },
        ]}
      />
      {tipo !== "costo_fijo" && tipo !== "capacidad" && (
        <Select
          label={tipo === "mezcla" ? "Mover de" : "Sobre"}
          value={sobre}
          onChange={(e) => setSobre(e.target.value)}
          options={[
            ...(tipo === "mezcla" ? [] : [{ value: "todo", label: "Toda la clínica" }]),
            ...(tipo === "mezcla"
              ? []
              : lineas.map((l) => ({ value: `linea:${l}`, label: etiquetaLinea(l) }))),
            ...items.map((i) => ({ value: `item:${i.clave}`, label: i.nombre })),
          ]}
        />
      )}
      {tipo === "mezcla" && (
        <Select
          label="Mover a"
          value={destino}
          onChange={(e) => setDestino(e.target.value)}
          options={items.map((i) => ({ value: i.clave, label: i.nombre }))}
        />
      )}
      <Input
        label={
          tipo === "costo_fijo"
            ? "Monto (negativo si se elimina)"
            : tipo === "capacidad"
              ? "Minutos"
              : "Porcentaje"
        }
        type="number"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
      />
      <Button variant="secondary" onClick={agregar}>
        Agregar
      </Button>
    </div>
  );
}
