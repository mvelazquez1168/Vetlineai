import { useState } from "react";
import { Button, Modal, useToast } from "../ui";
import {
  ObservacionDeValidacion,
  ValidacionDeReceta,
  // `atencionApi` y no `expedienteApi`: lo de la atención en curso vive
  // en ese objeto, y ahí quedaron las dos llamadas de la validación.
  atencionApi,
} from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// «VALIDAR CON IA» LA RECETA DE LA CONSULTA — punto 11 de la cola
//
// ---------------------------------------------------------------------
// OPCIONAL, Y ESO NO ES UN DETALLE
// ---------------------------------------------------------------------
//
// El médico lo aprieta cuando quiere. **Nunca se valida sola, nunca
// bloquea emitir ni imprimir, y el resultado no corrige nada.** Una
// validación automática que frena una receta convierte al modelo en el
// que decide, y el que decide es el médico: acá lo que se gana es una
// segunda lectura, no una aprobación.
//
// Por eso tampoco hay un estado «validada» en la receta de la consulta:
// se emite igual, con o sin revisión.
//
// ---------------------------------------------------------------------
// TRES GRAVEDADES, Y «DE DÓNDE SALE» EN CADA UNA
// ---------------------------------------------------------------------
//
// El esquema de la herramienta —el mismo que usa Vetline Ai, que no se
// toca porque es parte del contrato del caché— tiene dos niveles:
// `alta` y `media`. En pantalla se leen como **Crítico** y
// **Precaución**, y la tercera gravedad que pide el prompt
// —«información»— es el resumen: lo que el revisor dice cuando no hay
// nada que señalar.
//
// Cada observación muestra **de dónde sale** (`fuente`): el dato del
// expediente que la motivó, con su número. Sin eso, una advertencia es
// una opinión sin respaldo y el médico no la puede evaluar.
//
// ---------------------------------------------------------------------
// «REVISADA» ES DEL MÉDICO, NO DEL MODELO
// ---------------------------------------------------------------------
//
// Cada observación se puede marcar como revisada con una nota. No la
// borra ni la corrige: queda con quién la revisó y cuándo, que es lo que
// permite saber después que alguien la miró y decidió.
// ---------------------------------------------------------------------

const ETIQUETA: Record<string, { titulo: string; clase: string }> = {
  alta: {
    titulo: "Crítico",
    clase: "border-error/30 bg-error/10",
  },
  media: {
    titulo: "Precaución",
    clase: "border-warning/40 bg-warning/10",
  },
};

const CATEGORIAS: Record<string, string> = {
  interaccion_medicamentosa: "Interacción",
  contraindicacion: "Contraindicación",
  alergia_registrada: "Alergia registrada",
  duplicidad_terapeutica: "Duplicidad terapéutica",
  dosis_fuera_de_rango: "Dosis fuera de rango",
  incompatibilidad_enfermedad_existente: "Condición existente",
  advertencia_edad: "Edad",
  advertencia_peso: "Peso",
  advertencia_especie: "Especie",
  advertencia_raza: "Raza",
};

export function ValidacionDeLaReceta({
  atencionId,
  /** Cuántas líneas tiene la receta: sin ninguna, no hay qué validar. */
  lineas,
  /** Lo que ya estaba guardado, si la receta se validó antes. */
  guardada,
}: {
  atencionId: string;
  lineas: number;
  guardada?: ValidacionDeReceta | null;
}) {
  const toast = useToast();
  const [validacion, setValidacion] = useState<ValidacionDeReceta | null>(guardada ?? null);
  const [validando, setValidando] = useState(false);
  const [revisando, setRevisando] = useState<number | null>(null);
  const [nota, setNota] = useState("");
  const [verContexto, setVerContexto] = useState(false);

  const validar = async () => {
    setValidando(true);
    try {
      const r = await atencionApi.validarReceta(atencionId);
      setValidacion(r);
      if (r.meta.estado_validacion === "informacion_insuficiente") {
        toast.aviso(r.resumen_validacion);
      } else if (r.alertas.length === 0) {
        toast.exito("Revisada: no se identificaron riesgos relevantes.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo validar la receta.");
    } finally {
      setValidando(false);
    }
  };

  const marcarRevisada = async (indice: number) => {
    try {
      const r = await atencionApi.marcarObservacionRevisada(
        atencionId,
        indice,
        nota.trim() || null
      );
      setValidacion(r);
      setRevisando(null);
      setNota("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo marcar como revisada.");
    }
  };

  const criticas = (validacion?.alertas ?? []).filter((a) => a.nivel === "alta");
  const precauciones = (validacion?.alertas ?? []).filter((a) => a.nivel === "media");

  return (
    <div className="rounded-lg border border-black/10 bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-text-primary">Revisión con IA</p>
          <p className="text-xs text-text-muted">
            Una segunda lectura de la receta con el expediente del paciente. Es opcional y
            advisoria: no aprueba, no rechaza y no cambia nada de lo escrito.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={validar}
          disabled={validando || lineas === 0}
          title={lineas === 0 ? "Agregue al menos una línea a la receta" : undefined}
        >
          {validando ? "Revisando…" : validacion ? "Revisar otra vez" : "Validar con IA"}
        </Button>
      </div>

      {validacion && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-text-primary">{validacion.resumen_validacion}</p>

          {validacion.meta.estado_validacion === "completada" &&
            validacion.alertas.length === 0 && (
              <p className="rounded-lg border border-success/30 bg-success/10 p-2 text-xs text-text-primary">
                Sin observaciones. Eso no es una aprobación: es que con la información del
                expediente no se identificó ningún riesgo.
              </p>
            )}

          {[
            { nivel: "alta", lista: criticas },
            { nivel: "media", lista: precauciones },
          ].map(({ nivel, lista }) =>
            lista.length === 0 ? null : (
              <div key={nivel}>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  {ETIQUETA[nivel].titulo} ({lista.length})
                </p>
                <ul className="mt-1 space-y-2">
                  {lista.map((a) => {
                    // EL ÍNDICE REAL en el array guardado, no el de la
                    // lista filtrada: es lo que el backend recibe para
                    // marcarla, y usar el de la lista marcaría otra.
                    const indice = (validacion.alertas ?? []).indexOf(a);
                    return (
                      <li
                        key={indice}
                        className={`rounded-lg border p-2 text-xs ${ETIQUETA[nivel].clase}`}
                      >
                        <Observacion
                          alerta={a}
                          onRevisar={() => {
                            setRevisando(indice);
                            setNota("");
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )
          )}

          {/* QUÉ SE MANDÓ A REVISAR. Mismo criterio que «Qué le llega al
              agente» al abrir un caso: el médico ve lo que salió. */}
          {validacion.contexto && validacion.contexto.length > 0 && (
            <>
              <button
                type="button"
                className="text-xs font-semibold text-accent hover:underline"
                onClick={() => setVerContexto(true)}
              >
                Qué se mandó a revisar ({validacion.contexto.length} bloques)
              </button>
              <Modal
                open={verContexto}
                onClose={() => setVerContexto(false)}
                title="Qué se mandó a revisar"
              >
                <p className="text-xs text-text-muted">
                  <strong>Nada del dueño:</strong> ni nombre, ni teléfono, ni correo, ni
                  identificación. Es el expediente clínico y la receta propuesta.
                </p>
                <ul className="mt-2 space-y-2">
                  {validacion.contexto.map((p) => (
                    <li key={p.titulo}>
                      <p className="text-xs font-semibold text-text-primary">{p.titulo}</p>
                      <p className="whitespace-pre-line text-xs text-text-muted">{p.contenido}</p>
                    </li>
                  ))}
                </ul>
              </Modal>
            </>
          )}
        </div>
      )}

      <Modal
        open={revisando !== null}
        onClose={() => setRevisando(null)}
        title="Marcar como revisada"
      >
        <p className="text-sm text-text-muted">
          Queda registrado que usted la revisó, con la fecha. La observación no se borra.
        </p>
        <label className="mt-3 block text-sm">
          <span className="font-semibold text-text-primary">Nota (opcional)</span>
          <textarea
            className="mt-1 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            rows={3}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Dosis revisada con el peso de hoy; se mantiene."
          />
        </label>
        <div className="mt-3 flex gap-2">
          <Button onClick={() => revisando !== null && void marcarRevisada(revisando)}>
            Marcar como revisada
          </Button>
          <Button variant="ghost" onClick={() => setRevisando(null)}>
            Cancelar
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function Observacion({
  alerta,
  onRevisar,
}: {
  alerta: ObservacionDeValidacion;
  onRevisar: () => void;
}) {
  return (
    <>
      <p className="font-semibold text-text-primary">
        {CATEGORIAS[alerta.categoria] ?? alerta.categoria} · {alerta.medicamento_afectado}
      </p>
      <p className="mt-0.5 text-text-primary">{alerta.descripcion}</p>
      <p className="mt-1 text-text-muted">
        <strong>De dónde sale:</strong> {alerta.fuente}
      </p>
      {alerta.revisada ? (
        <p className="mt-1 text-text-muted">
          Revisada por {alerta.revisada.nombre ?? "el médico"} el{" "}
          {alerta.revisada.en.slice(0, 10)}
          {alerta.revisada.nota ? ` — «${alerta.revisada.nota}»` : ""}
        </p>
      ) : (
        <button
          type="button"
          className="mt-1 font-semibold text-accent hover:underline"
          onClick={onRevisar}
        >
          Marcar como revisada
        </button>
      )}
    </>
  );
}
