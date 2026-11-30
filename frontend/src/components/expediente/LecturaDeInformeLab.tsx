import { useState } from "react";
import { Button, Input, Modal, useToast } from "../ui";
import { Badge } from "../ui/Badge";
import { expedienteApi, LecturaDeInforme } from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// LEER UN INFORME Y REVISAR LOS VALORES — prompt 07e, §1.
//
// Dos pasos, y el segundo es el que importa: **nada se guarda hasta que
// el médico confirma**. La lectura propone; el médico corrige y acepta.
// Un decimal mal leído en un laboratorio no es un error cosmético.
//
// POR ESO LA PANTALLA MUESTRA TRES COSAS y no solo los valores:
//
//   · lo que se leyó, EDITABLE, con el rango que traía el informe;
//   · lo que NO se reconoció, con el motivo. Un informe del que entraron
//     doce de veinte analitos y no dice cuáles faltaron es peor que uno
//     que no se leyó: el médico cree que están todos;
//   · los avisos —un valor repetido, un informe recortado—.
//
// EL PDF ESCANEADO no se manda al modelo: se avisa que hay que capturar
// a mano. El archivo queda adjunto igual.
// ---------------------------------------------------------------------

export interface LecturaDeInformeLabProps {
  abierto: boolean;
  estudioId: string;
  onCerrar: () => void;
  /** Al confirmar: los valores quedan cargados en el estudio. */
  onCargado: () => void;
}

interface FilaEditable {
  codigo: string;
  nombre: string;
  unidad: string | null;
  valor: string;
  refMin: string;
  refMax: string;
  /** Si el médico la quita de la carga. */
  incluir: boolean;
  /** Si el rango lo trajo el informe o no lo trajo nadie. */
  rangoDelInforme: boolean;
}

export function LecturaDeInformeLab({
  abierto,
  estudioId,
  onCerrar,
  onCargado,
}: LecturaDeInformeLabProps) {
  const toast = useToast();
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [lectura, setLectura] = useState<LecturaDeInforme | null>(null);
  const [filas, setFilas] = useState<FilaEditable[]>([]);

  const leer = async (archivo: File) => {
    setLeyendo(true);
    try {
      const r = await expedienteApi.leerInforme(estudioId, archivo);
      setLectura(r);
      setFilas(
        r.reconocidos.map((f) => ({
          codigo: f.codigo,
          nombre: f.nombre,
          unidad: f.unidad,
          valor: String(f.valor),
          refMin: f.referencia?.minimo !== null && f.referencia?.minimo !== undefined
            ? String(f.referencia.minimo)
            : "",
          refMax: f.referencia?.maximo !== null && f.referencia?.maximo !== undefined
            ? String(f.referencia.maximo)
            : "",
          incluir: true,
          rangoDelInforme: f.referencia !== null,
        }))
      );
      if (r.origen === "pdf_sin_texto") {
        toast.aviso("El informe no tiene texto que leer: capture los valores a mano.");
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLeyendo(false);
    }
  };

  const confirmar = async () => {
    const aCargar = filas.filter((f) => f.incluir && f.valor.trim() !== "");
    if (aCargar.length === 0) {
      toast.aviso("No hay ningún valor que cargar.");
      return;
    }
    setGuardando(true);
    try {
      await expedienteApi.cargarResultados(estudioId, {
        resultados: aCargar.map((f) => ({
          codigo: f.codigo,
          // `analito` es obligatorio en el backend: es el nombre que se
          // guarda cuando el código no resuelve a nada del catálogo.
          analito: f.nombre,
          valor: Number(f.valor.replace(",", ".")),
          unidad: f.unidad,
          // VACÍO ES NULL, NO CERO. Un cero como mínimo vuelve normal
          // cualquier valor; como máximo, vuelve alterado a todos.
          refMin: f.refMin.trim() === "" ? null : Number(f.refMin.replace(",", ".")),
          refMax: f.refMax.trim() === "" ? null : Number(f.refMax.replace(",", ".")),
        })),
      });
      toast.exito(`Se cargaron ${aCargar.length} resultado(s).`);
      setLectura(null);
      setFilas([]);
      onCargado();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  const cambiar = (i: number, campo: keyof FilaEditable, valor: string | boolean) =>
    setFilas((f) => f.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title="Leer el informe del laboratorio"
      description="Se leen los valores del informe y usted los revisa. Nada se guarda hasta que confirme."
      hayCambios={filas.length > 0}
    >
      {!lectura ? (
        <div className="space-y-3">
          <p className="text-sm text-text-primary">
            Suba el informe en <strong>PDF</strong> o <strong>CSV</strong>. Del PDF se leen también
            los rangos de referencia que el laboratorio imprime al lado de cada valor.
          </p>
          <input
            type="file"
            accept=".pdf,.csv,application/pdf,text/csv"
            disabled={leyendo}
            onChange={(e) => {
              const a = e.target.files?.[0];
              if (a) leer(a);
            }}
            className="block w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
          {leyendo && <p className="text-sm text-text-muted">Leyendo el informe…</p>}
          <p className="text-xs text-text-muted">
            Si el informe es un escaneo o una foto, no tiene texto que leer y los valores hay que
            capturarlos a mano. El archivo se adjunta igual.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {lectura.avisos.length > 0 && (
            <div className="rounded-lg border border-warning/40 bg-warning/5 p-3">
              <ul className="list-disc pl-5 text-sm text-text-primary">
                {lectura.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {filas.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">
                Valores leídos · revíselos
              </p>
              <div className="space-y-2">
                {filas.map((f, i) => (
                  <div
                    key={f.codigo}
                    className="grid grid-cols-[auto_1fr_5rem_5rem_5rem] items-end gap-2 rounded-lg border border-black/5 p-2"
                  >
                    <input
                      type="checkbox"
                      checked={f.incluir}
                      aria-label={`Cargar ${f.nombre}`}
                      onChange={(e) => cambiar(i, "incluir", e.target.checked)}
                      className="mb-2"
                    />
                    <div>
                      <p className="text-sm font-medium text-text-primary">{f.nombre}</p>
                      <p className="text-xs text-text-muted">
                        {f.codigo}
                        {f.unidad ? ` · ${f.unidad}` : ""}
                        {!f.rangoDelInforme && " · el informe no traía rango"}
                      </p>
                    </div>
                    <Input
                      label="Valor"
                      value={f.valor}
                      onChange={(e) => cambiar(i, "valor", e.target.value)}
                    />
                    <Input
                      label="Ref. mín."
                      value={f.refMin}
                      onChange={(e) => cambiar(i, "refMin", e.target.value)}
                    />
                    <Input
                      label="Ref. máx."
                      value={f.refMax}
                      onChange={(e) => cambiar(i, "refMax", e.target.value)}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {lectura.noReconocidos.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">
                No se cargaron · {lectura.noReconocidos.length}
              </p>
              <div className="space-y-1">
                {lectura.noReconocidos.map((n, i) => (
                  <div key={i} className="flex items-start gap-2 text-sm">
                    <Badge variant="neutral">{n.valor || "—"}</Badge>
                    <div>
                      <span className="font-medium text-text-primary">{n.etiqueta}</span>
                      <span className="block text-xs text-text-muted">{n.motivo}</span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-text-muted">
                Estos hay que capturarlos a mano si hacen falta. Si alguno debería estar en el
                catálogo de analitos, agréguelo en Administración › Catálogos.
              </p>
            </div>
          )}

          {filas.length === 0 && lectura.noReconocidos.length === 0 && (
            <p className="text-sm text-text-muted">
              No se pudo leer ningún valor del informe. Capture los valores a mano.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLectura(null)}>
              Subir otro informe
            </Button>
            <Button onClick={confirmar} disabled={guardando || filas.length === 0}>
              {guardando ? "Cargando…" : "Confirmar los valores"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
