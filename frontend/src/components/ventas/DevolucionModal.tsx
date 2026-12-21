import { useEffect, useState } from "react";
import { Badge, Button, Modal, Select, useToast } from "../ui";
import { formatearMonto, ventasApi } from "../../lib/ventasApi";

// ---------------------------------------------------------------------
// PEDIR UNA DEVOLUCIÓN DESDE LA CAJA — pantallas de caja, 3/3
// ---------------------------------------------------------------------
//
// LO QUE FALTABA, y es la mitad que no se veía: desde `f95f994` el
// administrador puede APROBAR una devolución en un paso, y la pantalla de
// Aprobaciones existe. Pero **nadie podía pedirla**:
// `ventasApi.solicitarAprobacion` no la llamaba ninguna pantalla. Una
// bandeja de aprobaciones a la que nada llega está vacía por
// construcción.
//
// ---------------------------------------------------------------------
// SE DEVUELVE UNA LÍNEA, NO UNA VENTA
// ---------------------------------------------------------------------
//
// El cliente devuelve el shampoo y se queda con la consulta. Devolver la
// venta entera obligaría a anularla y volver a cobrar el resto, que es
// justo lo que nadie hace a las seis de la tarde con gente esperando.
//
// ---------------------------------------------------------------------
// PIDE, NO APLICA
// ---------------------------------------------------------------------
//
// Esto crea una SOLICITUD. Quien la aprueba es un administrador, y recién
// ahí el producto vuelve a su lote y el cargo queda anulado. Si quien
// pide es administrador, el backend ya resuelve en un paso --y deja
// escrito que fue el mismo--, así que acá no hay dos botones distintos:
// hay uno, y el permiso decide qué pasa después.
//
// EL MOTIVO ES OBLIGATORIO Y DE UNA LISTA. Con texto libre, la mitad
// diría «devuelto» y la otra «el cliente lo trajo», y no se podría contar
// cuántas devoluciones fueron por un producto en mal estado --que es la
// única pregunta que la clínica le va a hacer a esta lista--.
// ---------------------------------------------------------------------

const MOTIVOS = [
  { value: "no_lo_necesitaba", label: "El cliente ya no lo necesitaba" },
  { value: "producto_danado", label: "El producto venía dañado o vencido" },
  { value: "equivocado", label: "Se despachó un producto equivocado" },
  { value: "indicacion_medica", label: "Cambió la indicación médica" },
  { value: "otro", label: "Otro" },
];

export function DevolucionModal({
  cobroId,
  abierto,
  alCerrar,
  alPedir,
}: {
  cobroId: string | null;
  abierto: boolean;
  alCerrar: () => void;
  alPedir: () => void;
}) {
  const toast = useToast();
  const [lineas, setLineas] = useState<
    Array<{
      id: string;
      descripcion: string;
      cantidad: string;
      precio_unitario: string;
      salio_del_inventario: boolean;
    }>
  >([]);
  const [elegida, setElegida] = useState("");
  const [motivo, setMotivo] = useState(MOTIVOS[0].value);
  const [detalle, setDetalle] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!abierto || !cobroId) return;
    setElegida("");
    setDetalle("");
    // LAS LÍNEAS SE PIDEN AL TIQUETE, que es la fuente única de «qué
    // dice esta venta». Una segunda consulta propia podría mostrar
    // líneas que el tiquete no muestra.
    ventasApi
      .tiquete(cobroId)
      .then((r) => {
        // SOLO LO QUE SALIÓ DEL INVENTARIO. Un servicio ya prestado no
        // se devuelve: se anula. Ofrecerlo acá terminaría en una
        // solicitud que el backend rechaza, y quien la pidió no sabría
        // por qué.
        const devolvibles = (r.lineas ?? []).filter((l) => l.salio_del_inventario);
        setLineas(devolvibles);
        if (devolvibles.length === 1) setElegida(devolvibles[0].id);
      })
      .catch((e: Error) => toast.error(e.message));
  }, [abierto, cobroId, toast]);

  const pedir = async () => {
    if (!elegida) return;
    setOcupado(true);
    try {
      await ventasApi.solicitarAprobacion({
        tipo: "devolucion",
        referenciaId: elegida,
        motivo:
          MOTIVOS.find((m) => m.value === motivo)!.label +
          (detalle.trim() ? ` — ${detalle.trim()}` : ""),
      });
      toast.exito(
        "Devolución solicitada. Un administrador la aprueba y ahí el producto vuelve a su lote."
      );
      alPedir();
      alCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal open={abierto} onClose={alCerrar} title="Devolver un producto de esta venta" ancho="md">
      {lineas.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Esta venta no tiene líneas que se puedan devolver. Solo se devuelven productos que
          salieron del inventario: un servicio ya prestado se anula, no se devuelve.
        </p>
      ) : (
        <>
          <p className="text-sm text-text-secondary">
            Se devuelve <strong>una línea</strong>, no la venta entera: el cliente puede devolver el
            producto y quedarse con la consulta.
          </p>

          <div className="mt-4 space-y-2">
            {lineas.map((l) => (
              <label
                key={l.id}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${
                  elegida === l.id ? "border-primary bg-primary/5" : "border-black/10"
                }`}
              >
                <input
                  type="radio"
                  className="mt-1"
                  name="linea-a-devolver"
                  checked={elegida === l.id}
                  onChange={() => setElegida(l.id)}
                />
                <span>
                  <span className="font-medium text-text-primary">{l.descripcion}</span>
                  <span className="block text-xs text-text-muted">
                    {l.cantidad} × {formatearMonto(l.precio_unitario)}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="mt-4">
            <Select
              label="Motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              options={MOTIVOS}
            />
          </div>
          {motivo === "otro" && (
            <textarea
              className="mt-2 w-full rounded-lg border border-black/10 p-2 text-sm"
              rows={2}
              placeholder="¿Qué pasó?"
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)}
            />
          )}

          {/* QUÉ VA A PASAR, ANTES DE APRETAR. Una devolución mueve stock
              y plata: quien la pide tiene que saber que no se aplica
              sola. */}
          <p className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-secondary">
            Esto <strong>pide</strong> la devolución. Al aprobarla, el producto vuelve{" "}
            <strong>a su mismo lote</strong> y el cargo queda anulado. Si usted es administrador, se
            aprueba en el mismo paso y queda escrito que fue usted.
          </p>

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={alCerrar} disabled={ocupado}>
              Cancelar
            </Button>
            <Button
              onClick={pedir}
              disabled={ocupado || !elegida || (motivo === "otro" && !detalle.trim())}
            >
              {ocupado ? "Pidiendo…" : "Pedir la devolución"}
            </Button>
          </div>
        </>
      )}

      {lineas.length > 0 && (
        <p className="mt-3 text-xs text-text-muted">
          <Badge variant="neutral">Nota</Badge> Las devoluciones aprobadas y rechazadas quedan en
          Ventas → Anulaciones, devoluciones y descuentos.
        </p>
      )}
    </Modal>
  );
}
