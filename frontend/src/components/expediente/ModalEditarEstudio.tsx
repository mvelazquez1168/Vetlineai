import { useEffect, useState } from "react";
import { Badge, Button, Input, Modal, Select, useToast } from "../ui";
import { atencionApi, expedienteApi, type EstudioLab } from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// CORREGIR UN ESTUDIO YA CARGADO
// ---------------------------------------------------------------------
//
// Caso real: dos ultrasonidos de Mikka (expediente 2168) quedaron
// cargados como «Hemograma», y uno con el laboratorio escrito
// «Ibeitar» en lugar de «Albeitar». No había ninguna forma de
// arreglarlo desde la pantalla.
//
// El modal muestra los mismos campos con los que se cargó, más dos
// cosas que el de carga no tiene: la historia de las correcciones y la
// anulación con motivo.
//
// EL CAMBIO DE TIPO MUEVE EL ESTUDIO DE PESTAÑA. Un ultrasonido no es
// un laboratorio: no tiene analitos ni rangos. Al guardar, si el tipo
// pasó a ser de imágenes, se avisa en una sola frase a dónde fue el
// registro — porque si no, quien corrige cree que lo perdió.
// ---------------------------------------------------------------------

const ESTUDIOS_SUGERIDOS = [
  "Hemograma",
  "Química sanguínea",
  "Urianálisis",
  "Coprológico",
  "Citología",
  "Raspado cutáneo",
  "Ultrasonido abdominal",
  "Radiografía",
  "Ecocardiograma",
];

function fechaCorta(valor: string): string {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleString("es-CR");
}

export function ModalEditarEstudio({
  estudio,
  onCerrar,
  onGuardado,
}: {
  estudio: EstudioLab | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [tipoEstudio, setTipoEstudio] = useState("");
  const [categoria, setCategoria] = useState<"" | "laboratorio" | "imagen">("");
  const [fechaMuestra, setFechaMuestra] = useState("");
  const [esExterno, setEsExterno] = useState(false);
  const [laboratorio, setLaboratorio] = useState("");
  const [solicitadoPor, setSolicitadoPor] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [medicos, setMedicos] = useState<Array<{ id: string; nombre: string }>>([]);
  const [nuevos, setNuevos] = useState<File[]>([]);
  const [quitados, setQuitados] = useState<string[]>([]);
  const [historia, setHistoria] = useState<
    Array<{
      campo: string;
      etiqueta: string;
      valor_antes: string | null;
      valor_despues: string | null;
      cambiado_en: string;
      quien: string | null;
    }>
  >([]);
  const [verHistoria, setVerHistoria] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  // Los campos se cargan del estudio cada vez que se abre, y no una
  // sola vez: el mismo modal sirve para el siguiente estudio sin que
  // queden los valores del anterior.
  useEffect(() => {
    if (!estudio) return;
    setTipoEstudio(estudio.tipo_estudio);
    setCategoria(estudio.categoria_elegida ?? "");
    setFechaMuestra(estudio.fecha_muestra ?? "");
    setEsExterno(estudio.es_externo);
    setLaboratorio(estudio.laboratorio ?? "");
    setSolicitadoPor(estudio.solicitado_por ?? "");
    setObservaciones(estudio.observaciones ?? "");
    setNuevos([]);
    setQuitados([]);
    setVerHistoria(false);
    setAnulando(false);
    setMotivo("");
    // POR `expedienteApi` Y NO POR `adminApi`: GET /admin/medicos es
    // solo para administradores, y acá el caso normal es que corrija el
    // médico que cargó el estudio. Con la ruta de administración el
    // desplegable le salía vacío y la consola mostraba un 403.
    expedienteApi
      .medicosDeLaClinica()
      .then((r) => setMedicos(r.medicos))
      .catch(() => setMedicos([]));
    if (estudio.cambios > 0) {
      expedienteApi
        .cambiosDelEstudio(estudio.id)
        .then((r) => setHistoria(r.cambios))
        .catch(() => setHistoria([]));
    } else {
      setHistoria([]);
    }
  }, [estudio]);

  if (!estudio) return null;

  const guardar = async () => {
    setOcupado(true);
    try {
      const r = await expedienteApi.editarEstudio(estudio.id, {
        tipoEstudio,
        // La cadena vacía de la pantalla es el `null` de la base: «que lo
        // decida el nombre».
        categoria: categoria === "" ? null : categoria,
        fechaMuestra: fechaMuestra || null,
        esExterno,
        laboratorio: esExterno ? laboratorio : null,
        solicitadoPor: solicitadoPor || null,
        observaciones,
      });

      // Los archivos van después de los campos y de a uno: una foto que
      // falla no se lleva puesta la corrección, que ya quedó guardada.
      let fallados = 0;
      for (const id of quitados) {
        try {
          await expedienteApi.quitarAdjuntoDelEstudio(estudio.id, id);
        } catch {
          fallados++;
        }
      }
      for (const archivo of nuevos) {
        try {
          await atencionApi.adjuntarAlEstudio(estudio.id, archivo);
        } catch {
          fallados++;
        }
      }

      if (fallados > 0) {
        toast.error(
          `La corrección quedó guardada, pero ${fallados} archivo(s) no se pudieron cambiar. Intentelo de nuevo.`
        );
      } else if (r.cambioDePestana && r.esImagenAhora) {
        toast.exito(
          "Corregido. Por ser un estudio de imágenes, ahora está en «Imágenes y documentos» y ya no cuenta como laboratorio por revisar."
        );
      } else if (r.cambioDePestana) {
        toast.exito("Corregido. Ahora figura como laboratorio y aparece en esta pestaña.");
      } else if (r.cambios.length === 0 && nuevos.length === 0 && quitados.length === 0) {
        toast.exito("No había nada que cambiar.");
      } else {
        toast.exito(`Corregido: ${r.cambios.map((c) => c.etiqueta.toLowerCase()).join(", ")}.`);
      }
      onGuardado();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const anular = async () => {
    setOcupado(true);
    try {
      await expedienteApi.anularEstudio(estudio.id, motivo);
      toast.exito("El estudio quedó anulado, con su motivo. No se borró del expediente.");
      onGuardado();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const adjuntosVivos = estudio.adjuntos.filter((a) => !quitados.includes(a.id));

  return (
    <Modal
      open={!!estudio}
      onClose={onCerrar}
      title={anulando ? "Anular el estudio" : "Corregir el estudio"}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCerrar} disabled={ocupado}>
            Cancelar
          </Button>
          {anulando ? (
            <Button variant="danger" onClick={() => void anular()} disabled={ocupado || !motivo.trim()}>
              {ocupado ? "Anulando…" : "Anular el estudio"}
            </Button>
          ) : (
            <Button onClick={() => void guardar()} disabled={ocupado || !tipoEstudio.trim()}>
              {ocupado ? "Guardando…" : "Guardar la corrección"}
            </Button>
          )}
        </div>
      }
    >
      {anulando ? (
        <div className="space-y-3">
          <p className="text-sm text-text-muted">
            El estudio no se borra: queda anulado con su motivo y deja de contar como pendiente de
            revisar. Es historia clínica, y un hueco en la historia no se puede explicar después.
          </p>
          <Input
            label="Por qué se anula"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Cargado en el paciente equivocado, duplicado…"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <Input
            label="Tipo de estudio"
            value={tipoEstudio}
            onChange={(e) => setTipoEstudio(e.target.value)}
            list="estudios-sugeridos-edicion"
          />
          <datalist id="estudios-sugeridos-edicion">
            {ESTUDIOS_SUGERIDOS.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
          {/* DÓNDE VA EL ESTUDIO — migración 290.
              Hasta hoy la pestaña la decidía SIEMPRE el nombre, con un
              listado de palabras («ultrasonid», «radiograf», «rx»…) que
              además estaba ESCRITO DOS VECES: en la función de la base y
              acá, en un regex de esta misma pantalla. Dos copias de la
              misma regla que un día iban a decir cosas distintas.
              Ahora la pantalla no deduce nada: muestra lo que decidió el
              servidor y deja elegir cuando el nombre no alcanza. */}
          <Select
            label="Dónde va el estudio"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value as "" | "laboratorio" | "imagen")}
            options={[
              { value: "", label: "Lo decide el nombre del estudio" },
              { value: "laboratorio", label: "Laboratorio" },
              { value: "imagen", label: "Imágenes y documentos" },
            ]}
          />
          <p className="rounded-lg bg-info/10 p-2 text-xs text-text-muted">
            {categoria === "imagen"
              ? "Va a «Imágenes y documentos», con sus archivos, y deja de contar como laboratorio por revisar."
              : categoria === "laboratorio"
                ? "Se queda en Laboratorio aunque el nombre hable de una imagen."
                : tipoEstudio.trim() === estudio.tipo_estudio.trim()
                  ? `Hoy está en ${estudio.es_imagen ? "«Imágenes y documentos»" : "Laboratorio"}, por su nombre.`
                  : "La pestaña la decide el nombre nuevo: al guardar te decimos dónde quedó."}
          </p>

          <Input
            label="Fecha de la muestra"
            type="date"
            value={fechaMuestra}
            onChange={(e) => setFechaMuestra(e.target.value)}
          />

          <label className="flex items-center gap-2 text-sm text-text-muted">
            <input
              type="checkbox"
              checked={esExterno}
              onChange={(e) => setEsExterno(e.target.checked)}
              className="h-4 w-4 rounded border-black/20"
            />
            Lo hizo un laboratorio externo
          </label>
          {esExterno && (
            <Input
              label="Laboratorio"
              value={laboratorio}
              onChange={(e) => setLaboratorio(e.target.value)}
              placeholder="Cuál"
            />
          )}

          {/* `Select` Y NO UN `<select>` A MANO: así hereda la regla del
              buscador —con más de diez médicos se busca escribiendo— y
              la del dato vacío que no aparenta estar elegido. */}
          <Select
            label="Médico que lo pidió"
            value={solicitadoPor}
            onChange={(e) => setSolicitadoPor(e.target.value)}
            options={[
              { value: "", label: "Sin médico asignado" },
              ...medicos.map((m) => ({ value: m.id, label: m.nombre })),
            ]}
          />

          <Input
            label="Observaciones"
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
          />

          <div>
            <span className="mb-1 block text-sm font-semibold text-text-primary">
              Archivos adjuntos
            </span>
            {adjuntosVivos.length === 0 ? (
              <p className="text-xs text-text-muted">Sin archivos.</p>
            ) : (
              <ul className="space-y-1">
                {adjuntosVivos.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-black/10 px-2 py-1"
                  >
                    <span className="truncate text-xs text-text-primary">{a.nombre_archivo}</span>
                    <button
                      type="button"
                      className="shrink-0 text-xs font-semibold text-error hover:underline"
                      onClick={() => setQuitados((q) => [...q, a.id])}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {quitados.length > 0 && (
              <p className="mt-1 text-xs text-text-muted">
                {quitados.length} archivo(s) se van a quitar al guardar. El archivo se desprende del
                estudio; no se borra del expediente.
              </p>
            )}
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(e) => setNuevos(Array.from(e.target.files ?? []))}
              className="mt-2 block w-full text-sm text-text-muted file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-sobre-primary"
            />
            {nuevos.length > 0 && (
              <p className="mt-1 text-xs text-text-muted">
                {nuevos.length === 1 ? nuevos[0].name : `${nuevos.length} archivos por agregar`}
              </p>
            )}
          </div>

          {/* LA HISTORIA DE LAS CORRECCIONES. Se ofrece solo si hay
              alguna: un botón que abre una lista vacía enseña a no
              apretarlo. */}
          {estudio.cambios > 0 && (
            <div className="rounded-lg border border-black/10 p-2">
              <button
                type="button"
                className="text-xs font-semibold text-accent hover:underline"
                onClick={() => setVerHistoria((v) => !v)}
              >
                {verHistoria ? "Ocultar" : `Ver las ${estudio.cambios} correcciones`}
              </button>
              {verHistoria && (
                <ul className="mt-2 space-y-1">
                  {historia.map((c, i) => (
                    <li key={i} className="text-xs text-text-muted">
                      <Badge variant="neutral">{c.etiqueta}</Badge>{" "}
                      {c.campo === "anulado" ? (
                        <>anulado: {c.valor_despues}</>
                      ) : c.campo === "adjunto" ? (
                        <>
                          {c.valor_despues
                            ? `se agregó «${c.valor_despues}»`
                            : `se quitó «${c.valor_antes}»`}
                        </>
                      ) : (
                        <>
                          de «{c.valor_antes ?? "sin dato"}» a «{c.valor_despues ?? "sin dato"}»
                        </>
                      )}
                      {" · "}
                      {c.quien ?? "alguien"} el {fechaCorta(c.cambiado_en)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            type="button"
            className="text-xs font-semibold text-error hover:underline"
            onClick={() => setAnulando(true)}
          >
            Anular este estudio (se cargó por error)
          </button>
        </div>
      )}
    </Modal>
  );
}
