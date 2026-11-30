import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { Cargo, MotivoDescuento, formatearMonto, ventasApi } from "../../lib/ventasApi";

// ---------------------------------------------------------------------
// EDITAR UNA LÍNEA DE LA CUENTA — ajustes del 2026-11-30, §6.
//
// ---------------------------------------------------------------------
// POR QUÉ EN UN MODAL Y NO EN LA FILA
// ---------------------------------------------------------------------
//
// Porque editar una línea no es escribir un número: es elegir cantidad,
// a veces precio, a veces un descuento CON SU MOTIVO, y a veces el
// detalle que sale impreso en el comprobante. Eso no entra en una fila
// de tabla sin volverla ilegible justo en la pantalla que más se usa.
//
// ---------------------------------------------------------------------
// EL CAMPO DE PRECIO SE ESCONDE SIN PERMISO, Y ESO NO ES LA DEFENSA
// ---------------------------------------------------------------------
//
// Esconderlo es cortesía. Lo que de verdad lo impide es el backend, que
// resuelve `caja.precio_editar` por su cuenta. Y hay una regla más, que
// este formulario dice en voz alta porque es una sorpresa si no se
// avisa: UN PRECIO POR DEBAJO DEL DE LA LISTA SE REGISTRA COMO
// DESCUENTO —con su tope, su motivo y su código de Hacienda—, porque
// bajar el precio es un descuento con otro nombre.
// ---------------------------------------------------------------------

export interface EditorDeLineaProps {
  cuentaId: string;
  cargo: Cargo;
  puedeEditarPrecio: boolean;
  puedeDescontar: boolean;
  onCerrar: () => void;
  onGuardado: (aviso?: string) => void;
}

export function EditorDeLinea({
  cuentaId,
  cargo,
  puedeEditarPrecio,
  puedeDescontar,
  onCerrar,
  onGuardado,
}: EditorDeLineaProps) {
  const toast = useToast();
  const [cantidad, setCantidad] = useState(String(Number(cargo.cantidad)));
  const [precio, setPrecio] = useState(String(Number(cargo.precio_unitario)));
  const [descuento, setDescuento] = useState(String(Number(cargo.descuento)));
  const [motivoId, setMotivoId] = useState("");
  const [descripcion, setDescripcion] = useState(cargo.descripcion);
  const [motivos, setMotivos] = useState<MotivoDescuento[]>([]);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    ventasApi
      .motivosDescuento()
      .then((r) => setMotivos(r.motivos))
      .catch(() => setMotivos([]));
  }, []);

  const n = (v: string) => Number(v.replace(",", ".")) || 0;
  const bajoElPrecio = n(precio) < Number(cargo.precio_unitario);
  // LA VISTA PREVIA MUESTRA LO QUE SE VA A GUARDAR, no lo que se
  // escribió: cuando el precio baja, la línea queda al precio de antes y
  // la diferencia va a la columna de descuento. Si la vista previa
  // mostrara el precio escrito, el total coincidiría pero la línea del
  // comprobante sería otra, y eso se descubre recién al imprimir.
  const precioQueQueda = bajoElPrecio ? Number(cargo.precio_unitario) : n(precio);
  const rebajaPorPrecio = bajoElPrecio
    ? (Number(cargo.precio_unitario) - n(precio)) * n(cantidad)
    : 0;
  const descuentoQueQueda = n(descuento) + rebajaPorPrecio;
  const bruto = n(cantidad) * precioQueQueda;
  const neto = Math.max(0, bruto - descuentoQueQueda);
  const hayRebaja = descuentoQueQueda > 0;

  const guardar = async () => {
    if (!(n(cantidad) > 0)) {
      toast.error("La cantidad tiene que ser mayor que cero.");
      return;
    }
    if (hayRebaja && !motivoId) {
      toast.error(
        "Una rebaja lleva su motivo: de ahí sale el código que el comprobante electrónico exige."
      );
      return;
    }
    setOcupado(true);
    try {
      const r = await ventasApi.editarCargo(cuentaId, cargo.id, {
        cantidad: n(cantidad),
        // El precio solo viaja si se puede editar: mandarlo igual
        // haría que el backend lo compare y, con el mismo valor, no
        // cambia nada — pero mandar lo que no se puede tocar es la
        // clase de cosa que un día deja de ser inofensiva.
        precioUnitario: puedeEditarPrecio ? n(precio) : undefined,
        descuento: n(descuento),
        motivoDescuentoId: motivoId || null,
        descripcion: descripcion.trim() || cargo.descripcion,
      });
      onGuardado(r.aviso);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la línea.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title="Editar la línea" ancho="lg">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Cantidad"
          name="cantidadLinea"
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value)}
        />
        {puedeEditarPrecio ? (
          <Input
            label="Precio unitario"
            name="precioLinea"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
          />
        ) : (
          <div>
            <p className="text-sm font-semibold text-text-primary">Precio unitario</p>
            <p className="mt-2 text-sm text-text-muted">
              {formatearMonto(cargo.precio_unitario)} · no tiene permiso para cambiarlo. Puede
              aplicar un descuento con su motivo.
            </p>
          </div>
        )}
        {puedeDescontar && (
          <>
            <Input
              label="Descuento (monto)"
              name="descuentoLinea"
              value={descuento}
              onChange={(e) => setDescuento(e.target.value)}
            />
            <Select
              label="Motivo de la rebaja"
              name="motivoLinea"
              value={motivoId}
              onChange={(e) => setMotivoId(e.target.value)}
              options={[
                { value: "", label: hayRebaja ? "Elija el motivo…" : "Sin rebaja" },
                ...motivos.map((m) => ({ value: m.id, label: m.etiqueta })),
              ]}
            />
          </>
        )}
      </div>

      <div className="mt-3">
        <Input
          label="Detalle que sale en el comprobante"
          name="detalleLinea"
          value={descripcion}
          maxLength={200}
          onChange={(e) => setDescripcion(e.target.value)}
        />
      </div>

      {bajoElPrecio && (
        <p className="mt-3 rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
          El precio quedó por debajo del que tenía la línea, así que{" "}
          <strong>la línea se guarda al precio anterior y la diferencia como descuento</strong>, con
          su tope y su código. El comprobante va a decir «{formatearMonto(precioQueQueda)} menos{" "}
          {formatearMonto(rebajaPorPrecio)}» en vez de un precio más bajo sin explicación: el
          cliente ve cuánto le rebajaron y la clínica puede medir lo que regaló.
        </p>
      )}

      <div className="mt-4 flex items-center justify-between border-t border-black/5 pt-3">
        <div className="text-sm">
          <p className="text-text-muted">
            {n(cantidad)} × {formatearMonto(precioQueQueda)}
            {descuentoQueQueda > 0 ? ` − ${formatearMonto(descuentoQueQueda)}` : ""}
          </p>
          <p className="text-lg font-bold text-primary">{formatearMonto(neto)}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button disabled={ocupado} onClick={() => void guardar()}>
            {ocupado ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
