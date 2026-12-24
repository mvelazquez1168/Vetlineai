import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import {
  BloqueoDeLinea,
  Cargo,
  MotivoDescuento,
  VistaPreviaDeLinea,
  formatearMonto,
  ventasApi,
} from "../../lib/ventasApi";
import { ApiError } from "../../lib/api";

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
//
// =====================================================================
// EL DEFECTO DEL 2026-12-24, Y LAS TRES COSAS QUE LO CAUSABAN
// =====================================================================
//
// Medicavet reportó que, con el permiso de precio recién dado a
// recepción, **«Guardar» no guardaba** cuando el precio nuevo era menor
// al del catálogo. No era una cosa, eran tres:
//
// 1. **EL MOTIVO NO SE PODÍA ELEGIR.** El selector de motivo vivía
//    dentro de `{puedeDescontar && …}`, y recepción no tiene
//    `caja.descuento`. Entonces: bajar el precio creaba una rebaja, la
//    rebaja exigía motivo, y el motivo no estaba en la pantalla. El
//    único aviso era un toast pidiendo algo que no existía.
//
//    Ahora el motivo aparece **siempre que haya rebaja**, venga de donde
//    venga. Quien tiene permiso para cambiar el precio tiene permiso
//    para la rebaja que eso implica; lo que sigue separado es el campo
//    de descuento escrito a mano, que es otro acto.
//
// 2. **LA REFERENCIA ERA LA EQUIVOCADA.** El modal comparaba el precio
//    nuevo contra `cargo.precio_unitario` —el de la línea— y el servidor
//    contra el del CATÁLOGO. Con una línea ya rebajada los dos números
//    no coinciden, así que la vista previa decía «no hay rebaja»
//    mientras el servidor calculaba una. Ahora el cálculo lo hace el
//    servidor, con la MISMA función que después guarda.
//
// 3. **UN FRENO NO OFRECÍA SALIDA.** Si el descuento pasaba el tope, el
//    guardado fallaba con un texto y ahí terminaba todo. Ahora el tope
//    llega con sus números y la pantalla ofrece **pedir la aprobación**,
//    que es lo que esa persona necesita hacer.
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
  const [previa, setPrevia] = useState<VistaPreviaDeLinea | null>(null);
  /**
   * El freno que impide guardar.
   *
   * Sale de la vista previa mientras se escribe, y del 409 del guardado
   * si algo cambió entremedio. Vive en un estado y no en un toast
   * porque un toast se va solo y esto hay que poder leerlo mientras se
   * decide qué hacer.
   */
  const [bloqueo, setBloqueo] = useState<BloqueoDeLinea | null>(null);
  const [pidiendoAprobacion, setPidiendoAprobacion] = useState(false);
  const [aprobacionPedida, setAprobacionPedida] = useState(false);

  useEffect(() => {
    ventasApi
      .motivosDescuento()
      .then((r) => setMotivos(r.motivos))
      .catch(() => setMotivos([]));
  }, []);

  const n = (v: string) => Number(v.replace(",", ".")) || 0;

  // LA VISTA PREVIA LA CALCULA EL SERVIDOR, con la misma función que
  // guarda. El respiro de 300 ms es para no preguntar en cada tecla.
  useEffect(() => {
    const t = setTimeout(() => {
      ventasApi
        .vistaPreviaCargo(cuentaId, cargo.id, {
          cantidad: n(cantidad),
          precioUnitario: puedeEditarPrecio ? n(precio) : undefined,
          descuento: n(descuento),
          motivoDescuentoId: motivoId || null,
        })
        .then((r) => {
          setPrevia(r);
          setBloqueo(r.bloqueo);
        })
        .catch(() => {
          // Que falle la vista previa NO bloquea el guardado: el
          // servidor vuelve a decidir al guardar. Lo que se pierde es
          // el aviso temprano, no el control.
          setPrevia(null);
        });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cantidad, precio, descuento, motivoId]);

  const precioQueQueda = previa ? previa.precioQueQueda : n(precio);
  const rebajaPorPrecio = previa?.rebajaPorPrecio ?? 0;
  const descuentoQueQueda = previa ? previa.descuentoTotal : n(descuento);
  const neto = previa ? previa.neto : Math.max(0, n(cantidad) * n(precio) - n(descuento));
  const hayRebaja = descuentoQueQueda > 0;
  const bajoElPrecio = rebajaPorPrecio > 0;

  const guardar = async () => {
    if (!(n(cantidad) > 0)) {
      toast.error("La cantidad tiene que ser mayor que cero.");
      return;
    }
    if (hayRebaja && !motivoId) {
      setBloqueo({
        tipo: "falta_motivo",
        mensaje:
          "Una rebaja lleva su motivo: de ahí sale el código que el comprobante electrónico exige.",
      });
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
      // EL 409 DEL TOPE TRAE SUS NÚMEROS: se muestra como freno con
      // salida, no como un error que deja a la persona sin nada que
      // hacer.
      const cuerpo =
        e instanceof ApiError && e.data && typeof e.data === "object"
          ? (e.data as { bloqueo?: BloqueoDeLinea })
          : null;
      if (cuerpo?.bloqueo) setBloqueo(cuerpo.bloqueo);
      else toast.error(e instanceof Error ? e.message : "No se pudo guardar la línea.");
    } finally {
      setOcupado(false);
    }
  };

  const pedirAprobacion = async () => {
    if (!bloqueo || bloqueo.tipo !== "sobre_el_tope") return;
    setPidiendoAprobacion(true);
    try {
      await ventasApi.solicitarAprobacion({
        tipo: "descuento",
        referenciaId: cargo.id,
        monto: descuentoQueQueda,
        motivo:
          `Rebaja de ${formatearMonto(descuentoQueQueda)} en «${cargo.descripcion}» ` +
          `(${bloqueo.pctPedido.toFixed(1)} %, el tope es ${bloqueo.topePct} %).`,
      });
      setAprobacionPedida(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo pedir la aprobación.");
    } finally {
      setPidiendoAprobacion(false);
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
          <div>
            <Input
              label="Precio unitario"
              name="precioLinea"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
            />
            {/* EL PRECIO DE CATÁLOGO, A LA VISTA. Es la referencia contra
                la que el servidor decide si hay rebaja, y hasta hoy no se
                mostraba en ninguna parte: quien cobraba no tenía forma de
                saber desde qué número estaba bajando. */}
            {previa && (
              <p className="mt-1 text-xs text-text-muted">
                Precio del catálogo: {formatearMonto(previa.precioLista)}
              </p>
            )}
          </div>
        ) : (
          <div className="text-sm text-text-muted">
            <p className="font-semibold text-text-primary">Precio unitario</p>
            <p>
              {formatearMonto(cargo.precio_unitario)} · no tiene permiso para cambiarlo. Puede
              aplicar un descuento con su motivo.
            </p>
          </div>
        )}

        {/* EL DESCUENTO ESCRITO A MANO sigue siendo otro acto, con su
            propio permiso. Bajar el precio no pasa por acá. */}
        {puedeDescontar && (
          <Input
            label="Descuento (monto)"
            name="descuentoLinea"
            value={descuento}
            onChange={(e) => setDescuento(e.target.value)}
          />
        )}

        {/* EL MOTIVO APARECE SIEMPRE QUE HAYA REBAJA, tenga o no la
            persona el permiso de descontar: si el precio bajó, el
            comprobante necesita el código igual, y sin este campo no
            había forma de dárselo. Era el defecto del 24/12. */}
        {(puedeDescontar || hayRebaja) && (
          <Select
            label={hayRebaja ? "Motivo de la rebaja (obligatorio)" : "Motivo de la rebaja"}
            name="motivoLinea"
            value={motivoId}
            onChange={(e) => setMotivoId(e.target.value)}
            options={[
              { value: "", label: hayRebaja ? "Elija el motivo…" : "Sin rebaja" },
              ...motivos.map((m) => ({ value: m.id, label: m.etiqueta })),
            ]}
          />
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

      {bajoElPrecio && previa && (
        <p className="mt-3 rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
          El precio quedó por debajo del de catálogo ({formatearMonto(previa.precioLista)}), así que{" "}
          <strong>la línea se guarda al precio de catálogo y la diferencia como descuento</strong>,
          con su motivo y su código. El comprobante va a decir «
          {formatearMonto(previa.precioLista)} menos {formatearMonto(rebajaPorPrecio)}» en vez de un
          precio más bajo sin explicación: el cliente ve cuánto le rebajaron y la clínica puede
          medir lo que regaló.
        </p>
      )}

      {/* EL FRENO, CON SU SALIDA. Nunca se queda en «no se pudo». */}
      {bloqueo && (
        <div className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm">
          <p className="font-semibold text-danger">No se puede guardar todavía</p>
          <p className="mt-1 text-text-primary">{bloqueo.mensaje}</p>
          {bloqueo.tipo === "falta_motivo" && (
            <p className="mt-1 text-text-muted">
              Elija el motivo de la rebaja acá arriba y vuelva a guardar.
            </p>
          )}
          {bloqueo.tipo === "sobre_el_tope" &&
            (aprobacionPedida ? (
              <p className="mt-2 text-text-primary">
                <strong>Aprobación pedida.</strong> Queda en Caja → Aprobaciones. Cuando alguien con
                permiso la apruebe, vuelva a entrar a esta línea y guarde.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pidiendoAprobacion}
                  onClick={() => void pedirAprobacion()}
                >
                  {pidiendoAprobacion ? "Pidiendo…" : "Pedir la aprobación"}
                </Button>
                <span className="text-xs text-text-muted">
                  Pedido {bloqueo.pctPedido.toFixed(1)} % · tope {bloqueo.topePct} %
                </span>
              </div>
            ))}
        </div>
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
