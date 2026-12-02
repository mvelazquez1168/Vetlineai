import { useEffect, useState } from "react";
import { SaludDelNegocio } from "./SaludDelNegocio";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";
import { Link, useSearchParams } from "react-router-dom";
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
import { guardarComoArchivo } from "../../lib/descargas";
import { analisisApi, MatrizAfinidad, CeldaAfinidad } from "../../lib/analisisApi";
import { ETIQUETA_LINEA_NEGOCIO, LineaNegocio, colorDeLinea } from "../../lib/paletaDatos";
import { fechaHoyEnZona, formatearFechaCorta} from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// INTELIGENCIA › ANÁLISIS — prompt 13, §7.
//
// Cuatro pestañas: afinidad, gasto asociado, temporal e ingresos por
// línea. Detrás de `analisis.ver`.
//
// LA PANTALLA TIENE UNA SOLA OBLIGACIÓN QUE NO ES DE DISEÑO: no dejar
// que nadie se lleve un número sin su muestra. Por eso:
//
//   · el aviso de «correlación no es causa» está SIEMPRE visible, no
//     escondido en un ícono de información;
//   · cada celda sin muestra suficiente dice «datos insuficientes» y
//     cuánto falta, en el lugar donde iría el número. El backend
//     directamente no manda el número, así que no hay forma de que una
//     pantalla futura lo muestre por error;
//   · la fecha de cálculo y las ventas anónimas excluidas están a la
//     vista: un total que ignora el mostrador sin decirlo es un total
//     falso.
// ---------------------------------------------------------------------

const etiqueta = (l: string) =>
  ETIQUETA_LINEA_NEGOCIO[l as LineaNegocio] ?? (l === "sin_linea" ? "Sin línea" : l);

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

/** El color de una celda por su lift. Gris = sin muestra. */
function colorDeCelda(c: CeldaAfinidad): string {
  if (c.lift === null) return "rgb(0 0 0 / 0.04)";
  // Escala alrededor de 1: por debajo tiende a neutro, por encima se
  // llena del color de la línea destino. No se usa rojo/verde: un lift
  // bajo no es un error, es una oportunidad.
  const intensidad = Math.min(1, Math.max(0, (c.lift - 0.5) / 1.5));
  const base = colorDeLinea(c.destino);
  const alfa = 0.08 + intensidad * 0.5;
  const n = parseInt(base.replace("#", ""), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alfa.toFixed(2)})`;
}

const AVISO_ESTADISTICO =
  "Correlación no es causa. Dos líneas pueden moverse juntas porque las dos dependen del " +
  "volumen de visitas o de la época del año. Y los clientes que usan una línea la eligieron: " +
  "no son un grupo al azar.";

// Las pestañas, UNA SOLA VEZ: las dibuja `Tabs` y las traduce el
// contexto que recibe el asesor.
const PESTANAS = [
  // La primera es la del 16c: «como esta el negocio» es la pregunta que
  // alguien trae cuando entra a Analisis, y las correlaciones son el
  // detalle que se mira despues.
  { clave: "salud", etiqueta: "Salud del negocio" },
  { clave: "afinidad", etiqueta: "Afinidad" },
  { clave: "posterior", etiqueta: "Gasto asociado" },
  { clave: "temporal", etiqueta: "Temporal" },
  { clave: "linea", etiqueta: "Ingresos por línea" },
];

export function Analisis() {
  // El asesor sabe en qué pestaña está (urgente del 2026-12-01).
  useContextoDeTabs({
    nombre: "Reportes › Análisis",
    pestanas: PESTANAS,
    porDefecto: "salud",
  });
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [desde, setDesde] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 12);
    return d.toISOString().slice(0, 10);
  });
  const [hasta, setHasta] = useState(() => fechaHoyEnZona(zonaHoraria));
  const [recalculando, setRecalculando] = useState(false);

  return (
    <div>
      <PageHeader
        titulo="Análisis y correlaciones"
        subtitulo="Cómo se relacionan las líneas de negocio entre sí. Cada cifra viene con su muestra."
        accion={
          <Button
            variant="secondary"
            disabled={recalculando}
            onClick={async () => {
              setRecalculando(true);
              try {
                const r = await analisisApi.recalcular();
                toast.exito(
                  `Base recalculada: ${r.clientes} cliente(s), ${r.cargos} cargo(s).` +
                    (r.anonimos > 0
                      ? ` Quedaron afuera ${r.anonimos} venta(s) sin cliente.`
                      : "")
                );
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

      {/* EL AVISO VA ARRIBA Y SIEMPRE, no en un ícono (§6). */}
      <div className="mt-4 rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>Cómo leer esta pantalla.</strong> {AVISO_ESTADISTICO}
      </div>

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
        <Tabs
          pestanas={PESTANAS}
          porDefecto="salud"
        >
          {(activa) => (
            <>
              {activa === "salud" && <SaludDelNegocio />}
              {activa === "afinidad" && (
                <Afinidad desde={desde} hasta={hasta} zona={zonaHoraria ?? undefined} />
              )}
              {activa === "posterior" && <GastoPosterior desde={desde} hasta={hasta} />}
              {activa === "temporal" && <Temporal desde={desde} hasta={hasta} />}
              {activa === "linea" && <PorLinea desde={desde} hasta={hasta} />}
            </>
          )}
        </Tabs>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// AFINIDAD
// ---------------------------------------------------------------------

function Afinidad({
  desde,
  hasta,
  zona,
}: {
  desde: string;
  hasta: string;
  zona: string | undefined;
}) {
  const toast = useToast();
  const [m, setM] = useState<MatrizAfinidad | null>(null);
  const [cargando, setCargando] = useState(true);
  const [celda, setCelda] = useState<CeldaAfinidad | null>(null);
  const [lista, setLista] = useState<Array<Record<string, unknown>> | null>(null);
  const [cuales, setCuales] = useState<"nunca" | "usaron">("nunca");

  useEffect(() => {
    setCargando(true);
    analisisApi
      .afinidad(desde, hasta)
      .then(setM)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta]);

  useEffect(() => {
    if (!celda) {
      setLista(null);
      return;
    }
    analisisApi
      .clientesDeCelda(desde, hasta, celda.origen, celda.destino, cuales)
      .then((r) => setLista(r.clientes))
      .catch((e) => toast.error((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [celda, cuales, desde, hasta]);

  if (cargando) return <LoadingState forma="tarjetas" cantidad={2} />;
  if (!m || m.lineas.length === 0) {
    return (
      <EmptyState
        icono="reportes"
        titulo="Todavía no hay movimiento que analizar"
        texto="Cuando haya ventas cargadas con su línea de negocio, acá aparece la matriz."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard
          titulo="Clientes activos"
          metrica="clientes_nuevos"
          icono="propietario"
          valor={String(m.clientesActivos)}
          detalle="con al menos un cargo en el período"
        />
        <KpiCard
          titulo="Mínimo para mostrar"
          metrica="atenciones"
          icono="ajustes"
          valor={`${m.minimos.clientes} clientes`}
          detalle={
            m.minimos.origen === "politica"
              ? "configurado por la clínica"
              : "valor por omisión; se cambia en Políticas"
          }
        />
        <KpiCard
          titulo="Ventas sin cliente"
          metrica={m.calculo && m.calculo.anonimosCargos > 0 ? "vencido" : "utilidad"}
          icono={m.calculo && m.calculo.anonimosCargos > 0 ? "aviso" : "check"}
          estado={m.calculo && m.calculo.anonimosCargos > 0 ? "aviso" : "exito"}
          valor={String(m.calculo?.anonimosCargos ?? 0)}
          valorEstado={m.calculo && m.calculo.anonimosCargos > 0 ? "aviso" : "exito"}
          detalle={
            m.calculo && m.calculo.anonimosCargos > 0
              ? `${colones(m.calculo.anonimosMonto)} que no entran en el análisis`
              : "todas las ventas tienen cliente"
          }
        />
      </div>

      {m.calculo?.calculadoEn && (
        <p className="text-xs text-text-muted">
          Base calculada el {formatearFechaCorta(m.calculo.calculadoEn, zona)}
          {m.calculo.hastaDia ? `, con datos hasta el ${m.calculo.hastaDia}` : ""}.
        </p>
      )}

      <Card>
        <CardTitle>
          De los clientes de… ¿cuántos usaron…?{" "}
          <QueSignifica clave="analisis.afinidad" que="la afinidad entre líneas" />
        </CardTitle>
        <CardDescription>
          Cada celda es una dirección: «de grooming a pet shop» no es lo mismo que al revés. El
          color es la fuerza del arrastre (lift). Toque una celda para ver la lista.
        </CardDescription>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="p-2 text-left text-xs uppercase text-text-muted">
                  Clientes de ↓ · usaron →
                </th>
                {m.lineas.map((l) => (
                  <th key={l} className="p-2 text-left text-xs uppercase text-text-muted">
                    {etiqueta(l)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.lineas.map((origen) => (
                <tr key={origen}>
                  <th className="p-2 text-left text-sm font-semibold text-text-primary">
                    {etiqueta(origen)}
                  </th>
                  {m.lineas.map((destino) => {
                    if (origen === destino) {
                      return <td key={destino} className="p-2 text-center text-text-muted">—</td>;
                    }
                    const c = m.celdas.find(
                      (x) => x.origen === origen && x.destino === destino
                    );
                    if (!c) return <td key={destino} />;
                    return (
                      <td key={destino} className="p-1">
                        <button
                          type="button"
                          onClick={() => setCelda(c)}
                          style={{ backgroundColor: colorDeCelda(c) }}
                          className="w-full rounded-lg px-2 py-1.5 text-left transition-opacity hover:opacity-80"
                          title={c.lectura}
                        >
                          {c.adhesion === null ? (
                            <span className="text-xs text-text-muted">
                              datos insuficientes
                              <span className="block">
                                faltan {c.datosInsuficientes?.faltan}
                              </span>
                            </span>
                          ) : (
                            <>
                              <span className="text-sm font-semibold text-text-primary">
                                {(c.adhesion * 100).toFixed(0)} %
                              </span>
                              <span className="block text-xs text-text-muted">
                                lift {c.lift?.toFixed(2)} · n {c.nOrigen}
                              </span>
                            </>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {celda && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>
                {etiqueta(celda.origen)} → {etiqueta(celda.destino)}
              </CardTitle>
              <CardDescription>{celda.lectura}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={cuales}
                onChange={(e) => setCuales(e.target.value as "nunca" | "usaron")}
                options={[
                  { value: "nunca", label: `Nunca usaron ${etiqueta(celda.destino)}` },
                  { value: "usaron", label: `Sí usaron ${etiqueta(celda.destino)}` },
                ]}
              />
              {lista && lista.length > 0 && (
                <MenuExportar
                  onExportar={async (formato) => {
                    try {
                      const { blob, filename } = await analisisApi.exportarCelda(
                        desde,
                        hasta,
                        celda.origen,
                        celda.destino,
                        cuales,
                        formato
                      );
                      guardarComoArchivo(
                        blob,
                        filename ??
                          `afinidad-${celda.origen}-${celda.destino}.${formato === "excel" ? "xlsx" : "pdf"}`
                      );
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                />
              )}
            </div>
          </div>

          {celda.evidencia !== "insuficiente" && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <Badge
                variant={
                  celda.evidencia === "fuerte"
                    ? "success"
                    : celda.evidencia === "moderada"
                      ? "info"
                      : "neutral"
                }
              >
                evidencia {celda.evidencia}
              </Badge>
              {celda.ic && (
                <span className="text-text-muted">
                  intervalo {(celda.ic.bajo * 100).toFixed(0)} %–{(celda.ic.alto * 100).toFixed(0)} %
                </span>
              )}
            </div>
          )}

          <div className="mt-3">
            {!lista ? (
              <LoadingState forma="lineas" cantidad={3} />
            ) : lista.length === 0 ? (
              <p className="text-sm text-text-muted">No hay clientes en esta lista.</p>
            ) : (
              <>
                {/* LA SUMA A LA VISTA: el prompt pide que el drill-down
                    coincida con la celda, y la forma de que alguien lo
                    pueda comprobar sin leer el código es decir el
                    número. */}
                <p className="mb-2 text-xs text-text-muted">
                  {lista.length} cliente(s) de los {celda.nOrigen} de {etiqueta(celda.origen)}.
                </p>
                <Table
                  columns={[
                    {
                      key: "nombre",
                      header: "Cliente",
                      render: (f: Record<string, unknown>) => (
                        <NombreDeCliente
                          propietarioId={String(f.id)}
                          nombre={String(f.nombre)}
                        />
                      ),
                    },
                    {
                      key: "ultima_visita",
                      header: "Última visita",
                      render: (f) => String(f.ultima_visita ?? "—"),
                    },
                    {
                      key: "gasto_periodo",
                      header: "Gasto en el período",
                      render: (f) => colones(Number(f.gasto_periodo ?? 0)),
                    },
                    { key: "mascotas", header: "Mascotas", render: (f) => String(f.mascotas ?? 0) },
                    {
                      key: "contacto",
                      header: "Contacto",
                      render: (f) =>
                        [f.telefono, f.email].filter(Boolean).join(" · ") || "sin contacto",
                    },
                  ]}
                  data={lista}
                  rowKey={(f) => String(f.id)}
                  emptyMessage="No hay clientes en esta lista."
                />
                <p className="mt-2 text-xs text-text-muted">
                  Convertir esta lista en un segmento del CRM llega con el módulo 14. Por ahora se
                  exporta.
                </p>
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// GASTO ASOCIADO
// ---------------------------------------------------------------------

function GastoPosterior({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const [lineas, setLineas] = useState<string[]>([]);
  const [origen, setOrigen] = useState("");
  const [destino, setDestino] = useState("");
  const [ventana, setVentana] = useState(60);
  const [r, setR] = useState<Awaited<ReturnType<typeof analisisApi.gastoPosterior>> | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    analisisApi
      .afinidad(desde, hasta)
      .then((m) => {
        setLineas(m.lineas);
        if (m.lineas.length >= 2) {
          setOrigen((o) => o || m.lineas[0]);
          setDestino((d) => d || m.lineas[1]);
        }
      })
      .catch(() => setLineas([]));
  }, [desde, hasta]);

  const calcular = async () => {
    if (!origen || !destino || origen === destino) {
      toast.aviso("Elija dos líneas distintas.");
      return;
    }
    setCargando(true);
    try {
      setR(await analisisApi.gastoPosterior(desde, hasta, origen, destino, ventana));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>Después de usar una línea, ¿gasta más en otra?</CardTitle>
        <CardDescription>
          Se compara contra clientes <strong>parecidos</strong> que no la usaron. Es un gasto
          asociado, no un efecto: los clientes eligieron esa línea, no se les asignó al azar.
        </CardDescription>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Select
            label="Después de usar"
            value={origen}
            onChange={(e) => setOrigen(e.target.value)}
            options={lineas.map((l) => ({ value: l, label: etiqueta(l) }))}
          />
          <Select
            label="¿gasta más en?"
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            options={lineas.map((l) => ({ value: l, label: etiqueta(l) }))}
          />
          <Select
            label="En los siguientes"
            value={String(ventana)}
            onChange={(e) => setVentana(Number(e.target.value))}
            options={[
              { value: "30", label: "30 días" },
              { value: "60", label: "60 días" },
              { value: "90", label: "90 días" },
            ]}
          />
          <Button onClick={calcular} disabled={cargando}>
            {cargando ? "Calculando…" : "Calcular"}
          </Button>
        </div>
      </Card>

      {r && (
        <Card>
          {r.datosInsuficientes ? (
            <EmptyState
              icono="aviso"
              titulo="Datos insuficientes"
              texto={r.lectura}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <KpiCard
                  titulo="Usaron la línea"
                  metrica="ingresos"
                  icono="caja"
                  valor={colones(r.promedioExpuestos)}
                  detalle={`${r.nExpuestos} cliente(s)`}
                />
                <KpiCard
                  titulo="Clientes parecidos"
                  metrica="atenciones"
                  icono="propietario"
                  valor={colones(r.promedioComparables)}
                  detalle={`${r.nComparables} cliente(s)`}
                />
                <KpiCard
                  titulo="Diferencia"
                  metrica={r.diferencia >= 0 ? "utilidad" : "vencido"}
                  icono="reportes"
                  valor={colones(r.diferencia)}
                  valorEstado={r.diferencia > 0 ? "exito" : r.diferencia < 0 ? "aviso" : "neutro"}
                  detalle={
                    r.ic
                      ? `intervalo ${colones(r.ic.bajo)} a ${colones(r.ic.alto)}`
                      : "sin intervalo"
                  }
                />
              </div>
              <p className="mt-3 text-sm text-text-primary">{r.lectura}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    r.evidencia === "fuerte"
                      ? "success"
                      : r.evidencia === "moderada"
                        ? "info"
                        : "neutral"
                  }
                >
                  evidencia {r.evidencia}
                </Badge>
                {r.guardadoComoArrastre && (
                  <Badge variant="info" title="El simulador del 10b puede aplicarlo como supuesto">
                    guardado como arrastre
                  </Badge>
                )}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-primary-texto">
                  Cómo se calculó
                </summary>
                <p className="mt-2 text-xs text-text-muted">{r.metodo}</p>
              </details>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// TEMPORAL
// ---------------------------------------------------------------------

function Temporal({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const [m, setM] = useState<Awaited<ReturnType<typeof analisisApi.temporal>> | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    analisisApi
      .temporal(desde, hasta)
      .then(setM)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta]);

  if (cargando) return <LoadingState forma="tarjetas" cantidad={2} />;
  if (!m) return null;

  const insuficiente = m.celdas[0]?.datosInsuficientes ?? null;

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>¿Qué líneas se mueven juntas semana a semana?</CardTitle>
        <CardDescription>
          La columna que importa es <strong>controlada</strong>: la correlación después de quitar
          el efecto del volumen de visitas de la semana. La cruda está al lado para que se vea la
          diferencia.
        </CardDescription>

        {insuficiente ? (
          <div className="mt-3">
            <EmptyState
              icono="aviso"
              titulo="Datos insuficientes"
              texto={`Hay ${m.semanas} semana(s) con movimiento y hacen falta ${insuficiente.minimo}. Con pocas semanas, dos series cualesquiera se parecen.`}
            />
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table
              columns={[
                {
                  key: "par",
                  header: "Par de líneas",
                  render: (c: (typeof m.celdas)[number]) =>
                    `${etiqueta(c.a)} · ${etiqueta(c.b)}`,
                },
                {
                  key: "cruda",
                  header: "Sin control",
                  render: (c) => `${(c.cruda * 100).toFixed(0)} %`,
                },
                {
                  key: "controlada",
                  header: "Controlada",
                  render: (c) => (
                    <span
                      className={
                        c.destacada ? "font-bold text-text-primary" : "text-text-muted"
                      }
                    >
                      {(c.controlada * 100).toFixed(0)} %
                    </span>
                  ),
                },
                {
                  key: "destacada",
                  header: "",
                  render: (c) =>
                    c.destacada ? (
                      <Badge variant="info">se sostiene</Badge>
                    ) : (
                      <span className="text-xs text-text-muted">no se sostiene</span>
                    ),
                },
              ]}
              data={[...m.celdas].sort(
                (a, b) => Math.abs(b.controlada) - Math.abs(a.controlada)
              )}
              rowKey={(c) => `${c.a}-${c.b}`}
              emptyMessage="No hay pares que comparar."
            />
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-primary-texto">
                Cómo se calculó
              </summary>
              <p className="mt-2 text-xs text-text-muted">{m.metodo}</p>
            </details>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------
// INGRESOS POR LÍNEA
// ---------------------------------------------------------------------

function PorLinea({ desde, hasta }: { desde: string; hasta: string }) {
  const toast = useToast();
  const [lineas, setLineas] = useState<string[]>([]);
  // LA LÍNEA PUEDE VENIR EN LA URL (revisión de la tarde del 2026-11-30,
  // §4). El tablero de Reportes › Clínica tiene barras por línea y el
  // clic en una barra lleva acá, a SU diagnóstico. Con la línea en un
  // `useState` solo, el enlace caía en la primera línea alfabética y
  // había que volver a elegir la que se acababa de clickear.
  const [parametros] = useSearchParams();
  const [linea, setLinea] = useState(parametros.get("linea") ?? "");
  const [d, setD] = useState<Awaited<ReturnType<typeof analisisApi.diagnostico>> | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    analisisApi
      .afinidad(desde, hasta)
      .then((m) => {
        setLineas(m.lineas);
        // La de la URL gana, y solo si existe de verdad: un enlace viejo
        // con una línea que la clínica dejó de usar cae a la primera en
        // vez de quedarse en blanco.
        const pedida = parametros.get("linea");
        setLinea((l) => (pedida && m.lineas.includes(pedida) ? pedida : l || m.lineas[0] || ""));
      })
      .catch(() => setLineas([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta]);

  useEffect(() => {
    if (!linea) return;
    setCargando(true);
    analisisApi
      .diagnostico(desde, hasta, linea)
      .then(setD)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linea, desde, hasta]);

  return (
    <div className="space-y-4">
      <Select
        label="Línea de negocio"
        value={linea}
        onChange={(e) => setLinea(e.target.value)}
        options={lineas.map((l) => ({ value: l, label: etiqueta(l) }))}
      />

      {cargando && <LoadingState forma="tarjetas" cantidad={2} />}

      {!cargando && d && (
        <>
          <Card>
            <CardTitle>¿Por qué cambió el ingreso?</CardTitle>
            <CardDescription>
              Contra el período anterior ({d.contra.desde} a {d.contra.hasta}).
            </CardDescription>
            <p className="mt-2 text-sm text-text-primary">{d.descomposicion.lectura}</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
              <KpiCard
                titulo="Por clientes"
                metrica="clientes_nuevos"
                icono="propietario"
                valor={colones(d.descomposicion.porClientes)}
                valorEstado={d.descomposicion.palanca === "clientes" ? "aviso" : "normal"}
                detalle={`${d.descomposicion.clientesAnterior} → ${d.descomposicion.clientesActual}`}
              />
              <KpiCard
                titulo="Por frecuencia"
                metrica="citas"
                icono="cita"
                valor={colones(d.descomposicion.porFrecuencia)}
                valorEstado={d.descomposicion.palanca === "frecuencia" ? "aviso" : "normal"}
                detalle={`${d.descomposicion.frecuenciaAnterior.toFixed(2)} → ${d.descomposicion.frecuenciaActual.toFixed(2)} visitas`}
              />
              <KpiCard
                titulo="Por ticket"
                metrica="ticket_promedio"
                icono="caja"
                valor={colones(d.descomposicion.porTicket)}
                valorEstado={d.descomposicion.palanca === "ticket" ? "aviso" : "normal"}
                detalle={`${colones(d.descomposicion.ticketAnterior)} → ${colones(d.descomposicion.ticketActual)}`}
              />
              <KpiCard
                titulo="Interacción"
                metrica="utilidad"
                icono="info"
                valor={colones(d.descomposicion.residuo)}
                detalle="no se reparte entre los tres: se muestra"
              />
            </div>
          </Card>

          <Card>
            <CardTitle>Oportunidades de penetración</CardTitle>
            <CardDescription>
              Clientes de esta línea que no usan otras. El potencial es una estimación.
            </CardDescription>
            <div className="mt-3">
              <Table
                columns={[
                  {
                    key: "destino",
                    header: "Línea",
                    render: (o: (typeof d.penetracion)[number]) => etiqueta(o.destino),
                  },
                  { key: "clientesSinUsar", header: "Clientes que no la usan", render: (o) => String(o.clientesSinUsar) },
                  {
                    key: "potencial",
                    header: "Potencial estimado",
                    render: (o) =>
                      o.potencialEstimado === null
                        ? "datos insuficientes"
                        : colones(o.potencialEstimado),
                  },
                ]}
                data={d.penetracion}
                rowKey={(o) => o.destino}
                emptyMessage="Sin oportunidades que mostrar."
              />
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>Preventivos vencidos</CardTitle>
              <CardDescription>
                {d.preventivosVencidos.length} paciente(s), {colones(d.preventivosMonto)}{" "}
                estimados al precio vigente.
              </CardDescription>
              <div className="mt-3">
                <Table
                  columns={[
                    {
                      key: "paciente",
                      header: "Paciente",
                      render: (f: (typeof d.preventivosVencidos)[number]) => (
                        <Link
                          to={`/pacientes/${f.pacienteId}`}
                          className="font-medium text-primary-texto hover:underline"
                        >
                          {f.paciente}
                        </Link>
                      ),
                    },
                    { key: "tipo", header: "Qué", render: (f) => f.vacuna ?? f.tipo },
                    { key: "dias", header: "Vencido hace", render: (f) => `${f.diasVencido} días` },
                  ]}
                  data={d.preventivosVencidos.slice(0, 20)}
                  rowKey={(f) => `${f.pacienteId}-${f.tipo}`}
                  emptyMessage="Ningún preventivo vencido."
                />
              </div>
            </Card>

            <Card>
              <CardTitle>Controles no agendados</CardTitle>
              <CardDescription>
                El médico los propuso y nadie agendó la cita. {d.controlesNoAgendados.length} en
                total.
              </CardDescription>
              <div className="mt-3">
                <Table
                  columns={[
                    {
                      key: "paciente",
                      header: "Paciente",
                      render: (f: (typeof d.controlesNoAgendados)[number]) => (
                        <Link
                          to={`/pacientes/${f.pacienteId}`}
                          className="font-medium text-primary-texto hover:underline"
                        >
                          {f.paciente}
                        </Link>
                      ),
                    },
                    { key: "propuesto", header: "Propuesto para", render: (f) => f.propuestoPara },
                    { key: "motivo", header: "Motivo", render: (f) => f.motivo ?? "—" },
                  ]}
                  data={d.controlesNoAgendados.slice(0, 20)}
                  rowKey={(f) => `${f.pacienteId}-${f.propuestoPara}`}
                  emptyMessage="Ningún control pendiente de agendar."
                />
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
