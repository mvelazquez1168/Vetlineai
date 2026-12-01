import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, CardDescription, CardTitle, Modal, Table, useToast } from "../ui";
import { ChartTendencia, Sparkline } from "../ui/charts";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { SerieDeAnalito, expedienteApi } from "../../lib/expedienteApi";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// ANALÍTICA POR ANALITO — §7 de los ajustes de laboratorio del
// 2026-11-30.
//
// ---------------------------------------------------------------------
// QUÉ REEMPLAZA
// ---------------------------------------------------------------------
//
// Una tarjeta «Tendencias» con un botón por analito, que solo aparecía
// si ya había valores y que mostraba UNA serie a la vez. Para saber si
// la creatinina venía subiendo había que acordarse de que existía ese
// botón, apretarlo, y volver a apretarlo para mirar la urea.
//
// LA VISTA ESTUDIOS MUESTRA LO QUE TRAJO CADA INFORME; esta muestra CÓMO
// HA IDO CADA ANALITO. Son dos preguntas distintas y antes había media
// respuesta para la segunda.
//
// ---------------------------------------------------------------------
// LAS DECISIONES QUE IMPORTAN
// ---------------------------------------------------------------------
//
//   · TODO EN UNA LLAMADA. La serie de cada analito viene con los datos
//     (`/laboratorio/analitica`); antes era una llamada por botón.
//   · «VARIACIÓN» SE MARCA EN ROJO SOLO SI EL CAMBIO ALEJA EL VALOR DEL
//     RANGO. Es la parte que se suele hacer mal: una creatinina que baja
//     de 3,0 a 2,0 con rango 0,5-1,5 sigue alta y MEJORÓ. Pintar de rojo
//     toda flecha hacia arriba le miente a quien lo lee —es la misma
//     regla que `KpiCard` ya aplica con `sentido`—.
//   · EL ESTADO SE DICE EN PALABRAS además del color: NORMAL, ALTERADO,
//     SIN REF. Un color solo no se lee con un lector de pantalla y no se
//     distingue con un daltonismo.
//   · LOS CUALITATIVOS NO LLEVAN GRÁFICA. «Positivo» y «negativo» no
//     están a distancias medibles: llevan una línea de tiempo con lo que
//     dijo cada estudio.
// ---------------------------------------------------------------------

const ETIQUETA_ESTADO: Record<SerieDeAnalito["estado"], string> = {
  normal: "NORMAL",
  alterado: "ALTERADO",
  sin_referencia: "SIN REF.",
};

const COLOR_ESTADO: Record<SerieDeAnalito["estado"], "success" | "error" | "neutral"> = {
  normal: "success",
  alterado: "error",
  sin_referencia: "neutral",
};

/** «70 – 100 mg/dL», «≤ 200», «≥ 40» o «—». */
export function textoDeReferencia(s: {
  refMin: number | null;
  refMax: number | null;
  unidad: string | null;
}): string {
  const u = s.unidad ? ` ${s.unidad}` : "";
  if (s.refMin !== null && s.refMax !== null) return `${s.refMin} – ${s.refMax}${u}`;
  if (s.refMax !== null) return `≤ ${s.refMax}${u}`;
  if (s.refMin !== null) return `≥ ${s.refMin}${u}`;
  return "—";
}

/** El último valor, como se lee: número con unidad, o el texto. */
export function textoDelUltimo(s: SerieDeAnalito): string {
  if (!s.ultimo) return "—";
  if (s.ultimo.valor !== null) {
    return `${s.ultimo.valor}${s.unidad ? ` ${s.unidad}` : ""}`;
  }
  return s.ultimo.valorTexto ?? "—";
}

export function AnaliticaDeAnalitos({ pacienteId }: { pacienteId: string }) {
  const toast = useToast();
  const { zonaHoraria } = useAuth();
  const [datos, setDatos] = useState<{
    series: SerieDeAnalito[];
    grupos: string[];
    alterados: number;
  } | null>(null);
  const [grupo, setGrupo] = useState("todos");
  const [abierta, setAbierta] = useState<SerieDeAnalito | null>(null);

  useEffect(() => {
    expedienteApi
      .analitica(pacienteId)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pacienteId]);

  const visibles = useMemo(() => {
    const todas = datos?.series ?? [];
    const conGrupo = grupo === "todos" ? todas : todas.filter((s) => (s.grupo ?? "otros") === grupo);
    // LOS ALTERADOS PRIMERO: es lo que el médico vino a buscar. Después,
    // el orden del catálogo —grupo y nombre—, que es el orden en que se
    // leen los informes.
    return [...conGrupo].sort((a, b) => {
      if (a.estado !== b.estado) {
        if (a.estado === "alterado") return -1;
        if (b.estado === "alterado") return 1;
      }
      return a.nombre.localeCompare(b.nombre, "es");
    });
  }, [datos, grupo]);

  if (!datos) return null;

  if (datos.series.length === 0) {
    return (
      <Card>
        <CardTitle>Analítica</CardTitle>
        <CardDescription>
          Acá se ve cómo ha ido cada valor de laboratorio en el tiempo. Todavía no hay ningún
          resultado cargado con su analito del catálogo: cargue un informe y aparece solo.
        </CardDescription>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Analítica</CardTitle>
          <CardDescription>
            Cómo ha ido cada analito en el tiempo. La vista Estudios muestra lo que trajo cada
            informe; esta, la evolución.
          </CardDescription>
        </div>
        {/* EL AVISO DE ARRIBA, Y LLEVA AL PRIMERO. Un contador que no
            lleva a ninguna parte obliga a buscar en la tabla. */}
        {datos.alterados > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setGrupo("todos");
              const primero = visibles.find((s) => s.estado === "alterado");
              if (primero) setAbierta(primero);
            }}
          >
            {datos.alterados} analito(s) fuera de rango
          </Button>
        )}
      </div>

      {/* PESTAÑAS POR GRUPO, con scroll horizontal: en un teléfono son
          nueve y no caben. */}
      <div className="mt-3 -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {["todos", ...datos.grupos].map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGrupo(g)}
            className={[
              "whitespace-nowrap rounded-full px-3 py-1 text-xs",
              grupo === g
                ? "bg-primary text-sobre-primary"
                : "border border-black/10 text-text-secondary hover:bg-black/5",
            ].join(" ")}
          >
            {g}
          </button>
        ))}
      </div>

      <div className="mt-3">
        <Table<SerieDeAnalito>
          columns={[
            {
              key: "nombre",
              header: "Analito",
              render: (s) => (
                <button
                  type="button"
                  onClick={() => setAbierta(s)}
                  className="text-left hover:underline"
                >
                  <span className="block font-medium text-text-primary">{s.nombre}</span>
                  <span className="block text-xs text-text-muted">{s.codigo}</span>
                </button>
              ),
            },
            {
              key: "ultimo",
              header: "Último valor",
              render: (s) => <span className="whitespace-nowrap">{textoDelUltimo(s)}</span>,
            },
            {
              key: "referencia",
              header: "Referencia",
              render: (s) => (
                <span className="whitespace-nowrap text-xs text-text-muted">
                  {s.tipoResultado === "numerico" ? textoDeReferencia(s) : "—"}
                </span>
              ),
            },
            {
              key: "estado",
              header: "Estado",
              render: (s) => (
                <Badge variant={COLOR_ESTADO[s.estado]}>{ETIQUETA_ESTADO[s.estado]}</Badge>
              ),
            },
            {
              key: "variacion",
              header: "Variación",
              render: (s) =>
                s.variacionPct === null ? (
                  <span className="text-xs text-text-muted">—</span>
                ) : (
                  // ROJO SOLO SI SE ALEJA DEL RANGO. Ver la nota del
                  // encabezado: subir no es malo por sí mismo.
                  <span
                    className={[
                      "whitespace-nowrap text-sm",
                      s.empeora ? "font-semibold text-error" : "text-text-secondary",
                    ].join(" ")}
                    title={
                      s.empeora
                        ? "El cambio aleja el valor de su rango"
                        : "El cambio no aleja el valor de su rango"
                    }
                  >
                    {s.variacionPct > 0 ? "+" : ""}
                    {s.variacionPct} %
                  </span>
                ),
            },
            {
              key: "tendencia",
              header: "Tendencia",
              render: (s) => {
                const nums = s.puntos
                  .map((p) => p.valor)
                  .filter((v): v is number => v !== null);
                return nums.length >= 2 ? (
                  <Sparkline valores={nums} />
                ) : (
                  <span className="text-xs text-text-muted">
                    {s.mediciones === 1 ? "una sola medición" : "—"}
                  </span>
                );
              },
            },
            {
              key: "fecha",
              header: "Fecha",
              render: (s) => (
                <span className="whitespace-nowrap text-xs text-text-muted">
                  {s.ultimo ? formatearFechaCorta(s.ultimo.fecha, zonaHoraria) : "—"}
                </span>
              ),
            },
          ]}
          data={visibles}
          rowKey={(s) => s.codigo}
          emptyMessage="Ningún analito de este grupo tiene mediciones."
        />
      </div>

      {abierta && (
        <ModalDelAnalito serie={abierta} onCerrar={() => setAbierta(null)} />
      )}
    </Card>
  );
}

function ModalDelAnalito({
  serie,
  onCerrar,
}: {
  serie: SerieDeAnalito;
  onCerrar: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const numericos = serie.puntos.filter((p) => p.valor !== null);

  return (
    <Modal
      open
      onClose={onCerrar}
      title={serie.nombre}
      description={`${serie.codigo}${serie.unidad ? ` · ${serie.unidad}` : ""}`}
      ancho="xl"
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-5">
          {[
            ["Último valor", textoDelUltimo(serie)],
            [
              "Referencia",
              serie.tipoResultado === "numerico" ? textoDeReferencia(serie) : "no aplica",
            ],
            ["Estado", ETIQUETA_ESTADO[serie.estado]],
            [
              "Variación",
              serie.variacionPct === null ? "—" : `${serie.variacionPct > 0 ? "+" : ""}${serie.variacionPct} %`,
            ],
            ["Mediciones", String(serie.mediciones)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-background px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-text-muted">{k}</p>
              <p className="text-sm font-semibold text-text-primary">{v}</p>
            </div>
          ))}
        </div>

        {/* LOS CUALITATIVOS NO LLEVAN GRÁFICA: «positivo» y «negativo» no
            están a una distancia medible. Llevan la línea de tiempo de
            lo que dijo cada estudio, que es la pregunta real: ¿desde
            cuándo da positivo? */}
        {serie.tipoResultado !== "numerico" ? (
          <ol className="space-y-2">
            {[...serie.puntos].reverse().map((p, i) => (
              <li key={`${p.estudioId}-${i}`} className="flex items-start gap-3">
                <span className="w-24 flex-shrink-0 text-xs text-text-muted">
                  {formatearFechaCorta(p.fecha, zonaHoraria)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary">{p.valorTexto ?? "—"}</span>
                  <span className="block text-xs text-text-muted">{p.tipoEstudio}</span>
                </span>
                {p.bandera === "alterado" && <Badge variant="error">alterado</Badge>}
              </li>
            ))}
          </ol>
        ) : numericos.length >= 2 ? (
          <ChartTendencia
            metrica={serie.nombre}
            // LAS ETIQUETAS SE FORMATEAN ACÁ, en la zona de la clínica:
            // el gráfico recibe texto, no fechas, justamente para no
            // tener que saber de zonas.
            etiquetas={numericos.map((p) => formatearFechaCorta(p.fecha, zonaHoraria))}
            valores={numericos.map((p) => p.valor as number)}
            unidad={serie.unidad}
            // LA BANDA SIEMPRE ENTRA EN EL ENCUADRE: lo garantiza el
            // propio componente, que mete el rango en la escala.
            referencia={{
              min: serie.refMin,
              max: serie.refMax,
              fuente: "catálogo de la clínica, por especie",
            }}
          />
        ) : (
          <p className="text-sm text-text-muted">
            Con una sola medición no se dibuja la evolución: una línea de un punto se lee como
            «viene estable», y eso nadie lo midió.
          </p>
        )}

        <Table<(typeof serie.puntos)[number]>
          columns={[
            {
              key: "fecha",
              header: "Fecha",
              render: (p) => formatearFechaCorta(p.fecha, zonaHoraria),
            },
            {
              key: "valor",
              header: "Valor",
              render: (p) =>
                p.valor !== null ? `${p.valor}${serie.unidad ? ` ${serie.unidad}` : ""}` : (p.valorTexto ?? "—"),
            },
            {
              key: "bandera",
              header: "Estado",
              render: (p) =>
                p.bandera === null ? (
                  <span className="text-xs text-text-muted">sin referencia</span>
                ) : (
                  <Badge variant={p.bandera === "normal" ? "success" : "error"}>{p.bandera}</Badge>
                ),
            },
            { key: "estudio", header: "Estudio", render: (p) => p.tipoEstudio },
          ]}
          data={[...serie.puntos].reverse()}
          rowKey={(p) => `${p.estudioId}-${p.fecha}`}
          emptyMessage="Sin mediciones."
        />
      </div>
    </Modal>
  );
}
