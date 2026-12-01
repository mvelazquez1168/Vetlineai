import { useEffect, useState } from "react";
import { abrirAsesor } from "../../lib/comandos";
import { fechaHoyEnZona, formatearFechaCorta} from "../../lib/formatFecha";
import { useNavigate } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  ControlSegmentado,
  KpiCard,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import { Iniciativa, alCambiarIniciativas, asesorApi, avisarIniciativasCambiaron} from "../../lib/asesorApi";

// ---------------------------------------------------------------------
// LAS INICIATIVAS — prompt 16b, §4.
//
// Una iniciativa es una recomendación del asesor que alguien ejecutó, y
// lo que la distingue de una tarea es que **nació con su medición
// puesta**: qué métrica tiene que moverse, cuánto valía al empezar y en
// cuántos días se mira.
//
// ESTA PANTALLA EXISTE PARA CONTESTAR UNA SOLA PREGUNTA: ¿sirvió? Por
// eso la columna del resultado es la más ancha y trae el texto completo
// —«₡160 000 al empezar y ₡80 000 a los 30 días. Mejoró.»— en vez de un
// número suelto que habría que interpretar.
//
// Y POR ESO SE MUESTRA LA SALVEDAD: medir una métrica no prueba que la
// acción la movió. En el mismo período pasaron otras cosas.
// ---------------------------------------------------------------------

const ETIQUETA_ACCION: Record<string, string> = {
  campana_borrador: "Campaña",
  orden_compra: "Orden de compra",
  tarea: "Tareas",
  cita: "Cita",
  iniciativa: "Iniciativa",
};

const COLOR_ESTADO: Record<string, "info" | "success" | "neutral"> = {
  en_curso: "info",
  medida: "success",
  cancelada: "neutral",
};

const colones = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

/** Un valor de métrica: en colones si es grande, tal cual si es un conteo. */
const valor = (n: number | null) =>
  n === null ? "—" : Math.abs(n) >= 1000 ? colones(n) : String(Math.round(n * 100) / 100);

export function Iniciativas() {
  const toast = useToast();
  const navegar = useNavigate();
  const { puede, zonaHoraria } = useAuth();
  const [estado, setEstado] = useState("todas");
  const [datos, setDatos] = useState<{
    iniciativas: Iniciativa[];
    historia: { porCliente: number | null; campanas: number };
  } | null>(null);
  const [cancelando, setCancelando] = useState<Iniciativa | null>(null);
  const [motivo, setMotivo] = useState("");

  const cargar = () => {
    asesorApi
      .iniciativas(estado === "todas" ? undefined : estado)
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
  };

  useEffect(cargar, [estado]);

  // SE ACTUALIZA SOLA (defecto del 2026-11-30). Al crear una iniciativa
  // desde el asesor y volver acá, no aparecía hasta recargar con F5: la
  // pantalla pedía los datos una vez y nadie le avisaba. Ahora escucha
  // el aviso que dispara el asesor al ejecutar una acción —y esta misma
  // pantalla al cancelar—, que es el mismo mecanismo de eventos que usan
  // el chat y el asesor para abrirse.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => alCambiarIniciativas(cargar), [estado]);

  if (!datos) return <LoadingState forma="tabla" />;

  const enCurso = datos.iniciativas.filter((i) => i.estado === "en_curso");
  const medidas = datos.iniciativas.filter((i) => i.estado === "medida");
  const hoy = fechaHoyEnZona(undefined);

  return (
    <div className="space-y-6">
      <PageHeader
        titulo="Iniciativas"
        subtitulo="Lo que el asesor recomendó, se ejecutó y hay que medir."
        icono="agente"
        modulo="admin"
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard titulo="En curso" valor={String(enCurso.length)} metrica="citas" />
        <KpiCard
          titulo="Vencidas sin medir"
          valor={String(enCurso.filter((i) => i.venceEn.slice(0, 10) <= hoy).length)}
          detalle="se miden solas a las 6:00"
          metrica="ausencias"
        />
        <KpiCard
          titulo="Venta atribuida por cliente contactado"
          valor={datos.historia.porCliente === null ? "—" : colones(datos.historia.porCliente)}
          detalle={
            datos.historia.porCliente === null
              ? "todavía no hay campañas medidas"
              : `de ${datos.historia.campanas} campaña(s) medidas`
          }
          metrica="facturacion_atribuida"
        />
      </div>

      <div className="rounded-lg border border-black/5 bg-background/60 p-3 text-sm text-text-muted">
        <strong className="text-text">Cómo leer esta pantalla.</strong> Cada iniciativa guarda el
        valor de su métrica al empezar y lo vuelve a medir al llegar su horizonte, con la misma
        función. Que la métrica haya mejorado <strong>no prueba</strong> que la acción la movió: en
        el mismo período pasaron otras cosas. Y lo que no se puede medir se cierra diciéndolo, no
        con un cero.
        {datos.historia.porCliente === null && (
          <>
            {" "}
            Mientras no haya campañas medidas, las estimaciones del asesor usan el supuesto de la
            política y lo dicen.
          </>
        )}
      </div>

      <ControlSegmentado
        etiqueta="Ver"
        opciones={[
          { valor: "todas", etiqueta: `Todas (${datos.iniciativas.length})` },
          { valor: "en_curso", etiqueta: `En curso (${enCurso.length})` },
          { valor: "medida", etiqueta: `Medidas (${medidas.length})` },
          { valor: "cancelada", etiqueta: "Canceladas" },
        ]}
        valor={estado}
        onCambio={setEstado}
      />

      <Table
        columns={[
          { key: "titulo", header: "Iniciativa", render: (i) => i.titulo },
          {
            key: "accion",
            header: "Qué se hizo",
            render: (i) => ETIQUETA_ACCION[i.accion] ?? i.accion,
          },
          {
            key: "lista",
            header: "Sobre",
            render: (i) => `${i.lista.length} ${i.accion === "orden_compra" ? "producto(s)" : "cliente(s)"}`,
          },
          {
            key: "metrica",
            header: "Métrica",
            render: (i) => (
              <span>
                {i.metricaNombre}
                <span className="block text-xs text-text-muted">
                  {i.comoSeLee === "baja" ? "tiene que bajar" : "tiene que subir"}
                </span>
              </span>
            ),
          },
          {
            key: "valores",
            header: "Antes → después",
            render: (i) => (
              <span>
                {valor(i.valorInicial)} → {valor(i.valorFinal)}
              </span>
            ),
          },
          {
            key: "venceEn",
            header: "Horizonte",
            render: (i) => (
              <span>
                {i.horizonteDias} días
                <span className="block text-xs text-text-muted">
                  {/* FECHAS LEGIBLES: decía «vence el 2026-12-31», que
                      es la forma en que la base la guarda, no la forma
                      en que una persona la lee. El formato es el común
                      del sistema, y se calcula en la zona de la clínica
                      (D-010). */}
                  {i.estado === "en_curso"
                    ? `vence el ${formatearFechaCorta(i.venceEn, zonaHoraria)}`
                    : i.medidoEn
                      ? `medida el ${formatearFechaCorta(i.medidoEn, zonaHoraria)}`
                      : ""}
                </span>
              </span>
            ),
          },
          {
            key: "estado",
            header: "Estado",
            render: (i) => <Badge variant={COLOR_ESTADO[i.estado]}>{i.estado.replace("_", " ")}</Badge>,
          },
          {
            key: "resultado",
            header: "Resultado",
            render: (i) =>
              i.resultado ? (
                <span className="text-sm">{i.resultado}</span>
              ) : (
                <span className="text-sm text-text-muted">
                  Todavía no se midió: se mide al llegar su horizonte.
                </span>
              ),
          },
          {
            key: "acciones",
            header: "",
            render: (i) => (
              <div className="flex gap-2">
                {i.destinoTabla === "crm_campanas" && (
                  <button
                    type="button"
                    className="text-xs text-primary underline"
                    onClick={() => navegar("/crm?tab=campanas")}
                  >
                    Ver la campaña
                  </button>
                )}
                {i.destinoTabla === "inv_ordenes_compra" && (
                  <button
                    type="button"
                    className="text-xs text-primary underline"
                    onClick={() => navegar("/inventario?tab=compras")}
                  >
                    Ver la orden
                  </button>
                )}
                {i.estado === "en_curso" && puede("iniciativas.ver") && (
                  <button
                    type="button"
                    className="text-xs text-error underline"
                    onClick={() => {
                      setCancelando(i);
                      setMotivo("");
                    }}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            ),
          },
        ]}
        data={datos.iniciativas}
        rowKey={(i) => i.id}
        emptyMessage="Las iniciativas nacen cuando ejecuta una recomendación del asesor."
      />

      {medidas.length > 0 && (
        <Card>
          <CardTitle>Lo que ya se midió</CardTitle>
          <CardDescription>
            Este historial es el que alimenta las estimaciones del asesor: cuando estima el valor de
            una campaña, usa lo que las campañas de esta clínica trajeron de verdad.
          </CardDescription>
          <ul className="mt-2 space-y-2 text-sm">
            {medidas.map((i) => (
              <li key={i.id} className="rounded-lg border border-black/5 p-2">
                <p className="font-medium text-text">{i.titulo}</p>
                <p className="text-text-muted">{i.resultado}</p>
                {i.persona && (
                  <p className="text-xs text-text-muted">
                    Lo pidió {i.persona} el {i.creadoEn.slice(0, 10)}.
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Y CÓMO LLEGAR AL ASESOR. Un estado vacío que explica de dónde
          salen las iniciativas y no da el camino deja a la persona
          buscando el asesor por el menú. */}
      {datos.iniciativas.length === 0 && (
        <div className="flex justify-center">
          <Button onClick={() => abrirAsesor({})}>Abrir el asesor</Button>
        </div>
      )}

      {cancelando && (
        <Modal open onClose={() => setCancelando(null)} title="Cancelar la iniciativa">
          <div className="space-y-3">
            <p className="text-sm text-text-muted">
              La iniciativa queda cancelada con su motivo y deja de medirse. Lo que ya se hizo —la
              campaña, la orden o las tareas— <strong>no se deshace</strong>: eso se maneja en su
              propia pantalla.
            </p>
            <Select
              label="Motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              options={[
                { value: "", label: "Elija un motivo" },
                { value: "no se ejecutó de verdad", label: "No se ejecutó de verdad" },
                { value: "cambió la prioridad", label: "Cambió la prioridad" },
                { value: "la lista estaba mal", label: "La lista estaba mal" },
                { value: "duplicada", label: "Duplicada" },
              ]}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCancelando(null)}>
                No cancelar
              </Button>
              <Button
                disabled={motivo === ""}
                onClick={() =>
                  asesorApi
                    .cancelarIniciativa(cancelando.id, motivo)
                    .then(() => {
                      toast.exito("Iniciativa cancelada.");
                      setCancelando(null);
                      cargar();
                      // TODA VISTA ABIERTA SE ACTUALIZA, no solo esta:
                      // la tarjeta de arriba, el CRM y lo que venga.
                      avisarIniciativasCambiaron();
                    })
                    .catch((e) => toast.error((e as Error).message))
                }
              >
                Cancelar la iniciativa
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
