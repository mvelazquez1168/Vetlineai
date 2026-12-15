import { plural } from "../../lib/plural";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Input,
  Modal,
  Select,
  Table,
  TableColumn,
  useToast,
  PageHeader,
} from "../../components/ui";
import {
  Bodega,
  LineaOrdenDetalle,
  LineaSugerida,
  OrdenListada,
  formatearCantidad,
  formatearMonto,
  inventarioApi,
} from "../../lib/inventarioApi";
import { ResumenDeLineas } from "../../components/inventario/ResumenDeLineas";
import { BuscadorDeCompra } from "../../components/inventario/BuscadorDeCompra";
import { useDialogos } from "../../hooks/useDialogos";

// ---------------------------------------------------------------------
// Compras: la orden sugerida, las órdenes con sus estados y la
// recepción.
//
// La sugerida muestra SU EXPLICACIÓN línea por línea. Es la diferencia
// entre una pantalla que propone números y una que se puede aprobar:
// nadie firma una orden de compra porque un sistema dijo "pedí 3".
//
// La recepción se captura en la PRESENTACIÓN DE COMPRA (cajas) y el
// backend la convierte; lo que se compara contra lo pedido es la unidad
// base, que es donde las dos cantidades son comparables.
// ---------------------------------------------------------------------

const ESTADOS: Record<string, { etiqueta: string; variante: "success" | "warning" | "info" | "neutral" | "error" }> = {
  sugerida: { etiqueta: "Sugerida", variante: "neutral" },
  aprobada: { etiqueta: "Aprobada", variante: "info" },
  enviada: { etiqueta: "Enviada al proveedor", variante: "info" },
  recibida_parcial: { etiqueta: "Recibida parcial", variante: "warning" },
  recibida: { etiqueta: "Recibida", variante: "success" },
  cancelada: { etiqueta: "Cancelada", variante: "error" },
};

export function Compras() {
  // NUNCA SE PIERDEN DATOS AL SALIR (guia §4.7). El `ref` va en el
  // contenedor del formulario; lo marcado con `data-sin-guardar="no"`
  // —filtros y buscadores— no cuenta como cambio.
  const { ref: refSucio, hayCambios: hayCambiosSinGuardar } = useFormularioSucio();
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({
    hayCambios: hayCambiosSinGuardar,
  });

  const toast = useToast();
  const { confirmar, dialogos } = useDialogos();
  const [proveedores, setProveedores] = useState<Array<Record<string, string>>>([]);
  const [bodegas, setBodegas] = useState<Bodega[]>([]);
  const [ordenes, setOrdenes] = useState<OrdenListada[]>([]);
  const [proveedorId, setProveedorId] = useState("");
  const [bodegaId, setBodegaId] = useState("");
  const [sugerida, setSugerida] = useState<LineaSugerida[] | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const [ordenAbierta, setOrdenAbierta] = useState<{
    orden: OrdenListada;
    lineas: LineaOrdenDetalle[];
  } | null>(null);
  const [recepcion, setRecepcion] = useState<Record<string, { cantidad: string; lote: string; vencimiento: string; costo: string }>>({});
  const [factura, setFactura] = useState("");

  // LA COMPRA DE URGENCIA. Un solo paso: no se arma una orden para
  // después recibirla.
  const [compraDirecta, setCompraDirecta] = useState<{
    documento: string;
    fecha: string;
    lineas: Array<{
      /**
       * UNA CLAVE PROPIA, que no es el indice.
       *
       * La linea nueva entra ARRIBA (pedido del 14/12: «el ultimo
       * producto agregado queda primero»), asi que todos los indices se
       * corren. Con `key` por indice, React tira y rehace cada fila: se
       * pierde el foco que acabamos de poner y, si alguien estaba
       * escribiendo, lo que habia escrito.
       */
      clave: number;
      productoId: string;
      presentacionId: string;
      nombre: string;
      cantidad: string;
      costo: string;
      lote: string;
      vencimiento: string;
    }>;
  } | null>(null);

  /**
   * El contador de claves de linea.
   *
   * `useRef` y no `useState`: cambiarlo no tiene que redibujar nada, y
   * dos productos agregados en el mismo tick no pueden recibir la misma
   * clave --que es lo que pasaria leyendo `lineas.length`--.
   */
  const proximaClave = useRef(1);
  /** La linea recien agregada, para resaltarla un momento. */
  const [lineaNueva, setLineaNueva] = useState<number | null>(null);

  // LA EDICIÓN DE LA ORDEN. `lineas` es la orden entera: lo que no
  // quede acá, se borró.
  const [editando, setEditando] = useState<{
    orden: OrdenListada;
    motivo: string;
    lineas: Array<{
      id?: string;
      /** Ver `clave` en la compra directa: la linea nueva entra arriba. */
      clave: number;
      productoId: string;
      presentacionId: string;
      nombre: string;
      cantidad: string;
      sugeria: string | null;
      costo: string;
    }>;
  } | null>(null);

  const [cancelando, setCancelando] = useState<{ orden: OrdenListada; motivo: string } | null>(null);
  const [historial, setHistorial] = useState<{
    orden: OrdenListada;
    filas: Array<{ accion: string; motivo: string | null; persona: string | null; cuando: string }>;
  } | null>(null);

  const recargar = () =>
    inventarioApi.ordenes().then((r) => setOrdenes(r.ordenes)).catch(() => setOrdenes([]));

  useEffect(() => {
    inventarioApi.proveedores().then((r) => setProveedores(r.proveedores)).catch(() => setProveedores([]));
    inventarioApi
      .bodegas()
      .then((r) => {
        setBodegas(r.bodegas);
        const def = r.bodegas.find((b) => b.es_default) ?? r.bodegas[0];
        if (def) setBodegaId(def.id);
      })
      .catch(() => setBodegas([]));
    recargar();
  }, []);

  const pedirSugerida = async () => {
    setOcupado(true);
    try {
      const r = await inventarioApi.ordenSugerida(proveedorId);
      setSugerida(r.lineas);
      if (r.lineas.length === 0) {
        toast.aviso("Con el consumo y la existencia de hoy, a ese proveedor no hay que pedirle nada.");
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const crearDesdeSugerida = async () => {
    if (!sugerida || sugerida.length === 0) return;
    setOcupado(true);
    try {
      const r = await inventarioApi.crearOrden({
        proveedorId,
        bodegaId,
        estado: "sugerida",
        lineas: sugerida.map((l) => ({
          productoId: l.productoId,
          presentacionId: l.presentacionId,
          cantidadPedida: l.cantidadPedida,
          costoUnitario: l.costoUnitario,
          explicacion: l.explicacion,
        })),
      });
      toast.exito(`Orden ${r.numero} creada.`);
      setSugerida(null);
      await recargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const abrirOrden = async (id: string) => {
    try {
      const d = await inventarioApi.orden(id);
      setOrdenAbierta(d);
      setFactura(d.orden.factura_proveedor ?? "");
      const inicial: typeof recepcion = {};
      for (const l of d.lineas) {
        const faltanBase = Number(l.cantidad_pedida) * Number(l.factor) - Number(l.cantidad_recibida_base);
        inicial[l.id] = {
          cantidad: faltanBase > 0 ? String(faltanBase / Number(l.factor)) : "0",
          lote: "",
          vencimiento: "",
          costo: String(Number(l.costo_unitario) || ""),
        };
      }
      setRecepcion(inicial);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const cambiarEstado = async (id: string, estado: string) => {
    setOcupado(true);
    try {
      await inventarioApi.cambiarEstadoOrden(id, estado);
      toast.exito(
        estado === "enviada"
          ? "Orden marcada como enviada. En desarrollo no sale ningún correo real."
          : "Orden actualizada."
      );
      await recargar();
      if (ordenAbierta?.orden.id === id) await abrirOrden(id);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const recibir = async () => {
    if (!ordenAbierta) return;
    const lineas = Object.entries(recepcion)
      .filter(([, v]) => Number(v.cantidad.replace(",", ".")) > 0 && v.lote.trim())
      .map(([lineaId, v]) => ({
        lineaId,
        cantidadRecibida: v.cantidad.replace(",", "."),
        lote: { numero: v.lote.trim(), vencimiento: v.vencimiento || null },
        costoUnitario: v.costo ? v.costo.replace(",", ".") : undefined,
      }));
    if (lineas.length === 0) {
      toast.aviso("Para recibir hace falta al menos una línea con cantidad y número de lote.");
      return;
    }
    setOcupado(true);
    try {
      const r = await inventarioApi.recibirOrden(ordenAbierta.orden.id, {
        lineas,
        facturaProveedor: factura.trim() || undefined,
      });
      const faltan = r.diferencias.filter((d) => Number(d.faltanBase) > 0);
      toast.exito(
        r.estado === "recibida"
          ? "Orden recibida completa."
          : `Recepción parcial. Falta recibir ${plural(faltan.length, "línea", "líneas")}.`
      );
      await recargar();
      await abrirOrden(ordenAbierta.orden.id);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const guardarCompraDirecta = async () => {
    if (!compraDirecta) return;
    const lineas = compraDirecta.lineas.filter((l) => Number(l.cantidad) > 0);
    if (lineas.length === 0) {
      toast.error("Agregue al menos un producto con cantidad.");
      return;
    }

    // -----------------------------------------------------------------
    // AVISO DE VENCIMIENTO, ANTES DE REGISTRAR
    // -----------------------------------------------------------------
    //
    // Una fecha de vencimiento ya pasada casi siempre es un año mal
    // tecleado --2025 por 2026--, y entra al inventario como un lote
    // vencido que despues aparece en las alertas sin que nadie entienda
    // por que. Se avisa y se deja seguir: puede ser real, un saldo que el
    // proveedor liquido barato.
    //
    // LO QUE NO SE PUEDE HACER HOY, y por eso no se hizo: el pedido decia
    // «si el PRODUCTO MANEJA VENCIMIENTO y queda vacio». `inv_productos`
    // no tiene ninguna columna que diga si lo maneja --se verifico con el
    // esquema, no de memoria--, asi que no hay forma de distinguir el
    // alimento del antibiotico. Avisar «falta el vencimiento» en todas
    // las lineas seria ruido en la mayoria. Queda como pregunta para
    // Miguel en el BACKLOG, sin inventarle un campo al producto.
    const vencidas = lineas.filter(
      (l) => l.vencimiento !== "" && l.vencimiento < compraDirecta.fecha
    );
    if (vencidas.length > 0) {
      const sigue = await confirmar({
        titulo: `${plural(
          vencidas.length,
          "Un producto entra",
          "Varios productos entran"
        )} ya vencido`,
        detalle:
          `${plural(vencidas.length, "Entra", "Entran")} con fecha de vencimiento ANTERIOR a la ` +
          `del documento: ` +
          vencidas.map((l) => `${l.nombre} (vence ${l.vencimiento})`).join("; ") +
          `. Puede ser correcto —mercadería de liquidación— pero conviene mirarlo antes.`,
        etiquetaConfirmar: "Registrar la compra igual",
        peligro: true,
      });
      if (!sigue) return;
    }

    setOcupado(true);
    try {
      const r = await inventarioApi.compraDirecta({
        proveedorId,
        bodegaId,
        documento: compraDirecta.documento,
        fecha: compraDirecta.fecha,
        lineas: lineas.map((l) => ({
          productoId: l.productoId,
          presentacionId: l.presentacionId,
          cantidad: Number(l.cantidad),
          costoUnitario: Number(l.costo || 0),
          lote: { numero: l.lote || null, vencimiento: l.vencimiento || null },
        })),
      });
      toast.exito(
        `Compra n.º ${r.numero} registrada. Entró al inventario` +
          (r.cuentaPorPagarId ? " y quedó en Por pagar." : ".")
      );
      setCompraDirecta(null);
      recargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const abrirEdicion = async (o: OrdenListada) => {
    setOcupado(true);
    try {
      const d = await inventarioApi.orden(o.id);
      setEditando({
        orden: o,
        motivo: "",
        lineas: d.lineas.map((l) => ({
          id: l.id,
          // Las lineas que ya existen tambien reciben su clave: el `key`
          // tiene que ser uno solo para todas, o React mezcla las dos
          // familias al agregar una nueva arriba.
          clave: proximaClave.current++,
          productoId: l.producto_id,
          presentacionId: l.presentacion_id,
          nombre: l.producto,
          cantidad: String(l.cantidad_pedida),
          sugeria: l.cantidad_sugerida != null ? String(l.cantidad_sugerida) : null,
          costo: String(l.costo_unitario ?? 0),
        })),
      });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const guardarEdicion = async () => {
    if (!editando) return;
    setOcupado(true);
    try {
      const r = await inventarioApi.editarLineasDeOrden(editando.orden.id, {
        lineas: editando.lineas.map((l) => ({
          id: l.id,
          productoId: l.productoId,
          presentacionId: l.presentacionId,
          cantidad: Number(l.cantidad),
          costoUnitario: Number(l.costo || 0),
        })),
        motivo: editando.motivo || null,
      });
      toast.exito(
        r.volvioAAprobacion
          ? "Guardada. Como ya estaba enviada, vuelve a aprobación."
          : "Orden guardada."
      );
      setEditando(null);
      recargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const columnas: TableColumn<OrdenListada>[] = [
    {
      key: "numero",
      header: "Orden",
      render: (o) => (
        <button type="button" className="text-left hover:underline" onClick={() => abrirOrden(o.id)}>
          <span className="font-medium text-primary">#{o.numero}</span>
          <span className="block text-xs text-text-muted">{plural(o.lineas, "línea", "líneas")}</span>
        </button>
      ),
    },
    { key: "proveedor", header: "Proveedor", render: (o) => o.proveedor },
    { key: "bodega", header: "Entra a", render: (o) => o.bodega },
    {
      key: "estado",
      header: "Estado",
      render: (o) => (
        <Badge variant={ESTADOS[o.estado]?.variante ?? "neutral"} dot>
          {ESTADOS[o.estado]?.etiqueta ?? o.estado}
        </Badge>
      ),
    },
    {
      key: "factura",
      header: "Factura del proveedor",
      render: (o) => <span className="text-sm">{o.factura_proveedor ?? "—"}</span>,
    },
    {
      key: "acciones",
      header: "",
      render: (o) => (
        <div className="flex flex-wrap gap-2">
          {o.estado === "sugerida" && (
            <Button variant="secondary" disabled={ocupado} onClick={() => cambiarEstado(o.id, "aprobada")}>
              Aprobar
            </Button>
          )}
          {o.estado === "aprobada" && (
            <Button variant="secondary" disabled={ocupado} onClick={() => cambiarEstado(o.id, "enviada")}>
              Enviar
            </Button>
          )}
          {["aprobada", "enviada", "recibida_parcial"].includes(o.estado) && (
            <Button disabled={ocupado} onClick={() => abrirOrden(o.id)}>
              Recibir
            </Button>
          )}
          {/* EDITAR SEGÚN EL ESTADO. Una recibida no se edita: lo que
              llegó distinto se arregla en la recepción, que es donde se
              mira contra la mercadería. */}
          {["sugerida", "aprobada", "enviada"].includes(o.estado) && (
            <Button variant="ghost" disabled={ocupado} onClick={() => abrirEdicion(o)}>
              {o.estado === "enviada" ? "Modificar la enviada" : "Editar"}
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              try {
                const r = await inventarioApi.duplicarOrden(o.id);
                toast.exito(`Se creó la orden n.º ${r.numero} con ${r.lineas} línea(s).`);
                recargar();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setOcupado(false);
              }
            }}
          >
            Duplicar
          </Button>
          {!["recibida", "recibida_parcial", "cancelada"].includes(o.estado) && (
            <Button
              variant="ghost"
              disabled={ocupado}
              onClick={() => setCancelando({ orden: o, motivo: "" })}
            >
              Cancelar
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={ocupado}
            onClick={async () => {
              const h = await inventarioApi.historialDeOrden(o.id);
              setHistorial({ orden: o, filas: h.historial });
            }}
          >
            Historial
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div ref={refSucio as React.RefObject<HTMLDivElement>}>
      {dialogoSalida}
      <PageHeader
        titulo="Compras"
        icono="caja"
        modulo="inventario"
        accion={
          <Button
            onClick={() =>
              setCompraDirecta({
                documento: "",
                fecha: new Date().toLocaleDateString("en-CA"),
                lineas: [],
              })
            }
          >
            Registrar una compra ya hecha
          </Button>
        }
      />

      <Card className="mt-6">
        <CardTitle>Orden sugerida</CardTitle>
        <CardDescription>
          Calculada con el consumo real de los últimos 90 días, el tiempo de entrega del proveedor,
          los días de seguridad y el punto de reorden. Cada línea dice de dónde salió su cantidad.
        </CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Select
            label="Proveedor"
            value={proveedorId}
            onChange={(e) => {
              setProveedorId(e.target.value);
              setSugerida(null);
            }}
            options={[
              { value: "", label: "Elija un proveedor" },
              ...proveedores.map((p) => ({
                value: p.id,
                label: p.nombre,
                detalle: p.numero_identificacion ?? null,
                claves: [p.numero_identificacion],
              })),
            ]}
          />
          <Select
            label="Entra a la bodega"
            value={bodegaId}
            onChange={(e) => setBodegaId(e.target.value)}
            options={bodegas.map((b) => ({ value: b.id, label: b.nombre }))}
          />
          <div className="flex items-end">
            <Button className="w-full" disabled={ocupado || !proveedorId} onClick={pedirSugerida}>
              Calcular
            </Button>
          </div>
        </div>

        {sugerida && sugerida.length > 0 && (
          <div className="mt-4">
            <ul className="space-y-2">
              {sugerida.map((l) => (
                <li key={l.presentacionId} className="rounded-xl border border-black/5 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">{l.productoNombre}</span>
                    <span className="font-semibold">
                      {l.cantidadPedida} × {l.presentacionNombre}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-text-muted">{l.explicacion}</p>
                </li>
              ))}
            </ul>
            <Button className="mt-3" disabled={ocupado || !bodegaId} onClick={crearDesdeSugerida}>
              Crear la orden con estas líneas
            </Button>
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle>Órdenes</CardTitle>
        <div className="mt-3">
          <Table
            columns={columnas}
            data={ordenes}
            rowKey={(o) => o.id}
            emptyMessage="Todavía no hay órdenes de compra."
          />
        </div>
      </Card>

      {/* ------------------------------------------------ Recepción */}
      <Modal
        open={!!ordenAbierta}
        onClose={() => setOrdenAbierta(null)}
        title={ordenAbierta ? `Recibir la orden #${ordenAbierta.orden.numero}` : ""}
        description="Se captura en la presentación de compra. Lo que se compara contra lo pedido es la unidad base."
        ancho="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOrdenAbierta(null)}>
              Cerrar
            </Button>
            <Button disabled={ocupado} onClick={recibir}>
              Registrar la recepción
            </Button>
          </div>
        }
      >
        {ordenAbierta && (
          <div className="space-y-3">
            <Input
              label="Número de la factura del proveedor"
              value={factura}
              onChange={(e) => setFactura(e.target.value)}
              placeholder="FAC-00123"
            />
            {ordenAbierta.lineas.map((l) => {
              const pedidoBase = Number(l.cantidad_pedida) * Number(l.factor);
              const recibidoBase = Number(l.cantidad_recibida_base);
              const faltan = pedidoBase - recibidoBase;
              const v = recepcion[l.id] ?? { cantidad: "", lote: "", vencimiento: "", costo: "" };
              return (
                <div key={l.id} className="rounded-xl border border-black/5 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">{l.producto}</span>
                    <span className="text-sm text-text-muted">
                      pedido {formatearCantidad(l.cantidad_pedida)} × {l.presentacion} ={" "}
                      {formatearCantidad(pedidoBase)} {l.unidad_base}
                      {recibidoBase > 0 &&
                        ` · recibido ${formatearCantidad(recibidoBase)} · ${
                          faltan > 0 ? `faltan ${formatearCantidad(faltan)}` : "completo"
                        }`}
                    </span>
                  </div>
                  {l.explicacion && (
                    <p className="mt-1 text-xs text-text-muted">{l.explicacion}</p>
                  )}
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    <Input
                      label={`Cantidad (${l.presentacion})`}
                      value={v.cantidad}
                      onChange={(e) =>
                        setRecepcion((r) => ({ ...r, [l.id]: { ...v, cantidad: e.target.value } }))
                      }
                    />
                    <Input
                      label="Lote"
                      value={v.lote}
                      onChange={(e) =>
                        setRecepcion((r) => ({ ...r, [l.id]: { ...v, lote: e.target.value } }))
                      }
                      placeholder="L-2026-11"
                    />
                    <div>
                      <label className="text-sm font-semibold text-text-primary">Vencimiento</label>
                      <input
                        type="date"
                        className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                        value={v.vencimiento}
                        onChange={(e) =>
                          setRecepcion((r) => ({ ...r, [l.id]: { ...v, vencimiento: e.target.value } }))
                        }
                      />
                    </div>
                    <Input
                      label={`Costo por ${l.unidad_base}`}
                      value={v.costo}
                      onChange={(e) =>
                        setRecepcion((r) => ({ ...r, [l.id]: { ...v, costo: e.target.value } }))
                      }
                    />
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    Si el proveedor bonificó unidades, ponga acá el costo REAL por unidad base
                    (lo pagado entre lo recibido): es lo que hace que el margen salga bien.
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      {/* ------------------------------- Compra directa (de urgencia) */}
      <Modal
        open={compraDirecta !== null}
        onClose={() => setCompraDirecta(null)}
        title="Registrar una compra ya hecha"
        description="Para la compra de urgencia con tiquete de papel: sin orden previa y sin comprobante electrónico. Entra al inventario y queda en Por pagar, en un solo paso."
        ancho="xl"
        hayCambios={Boolean(compraDirecta?.documento)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCompraDirecta(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={guardarCompraDirecta} disabled={ocupado}>
              Registrar la compra
            </Button>
          </div>
        }
      >
        {compraDirecta && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                name="compra-proveedor"
                label="¿A quién se le compró?"
                value={proveedorId}
                onChange={(e) => setProveedorId(e.target.value)}
                /* LA PRIMERA OPCIÓN TIENE QUE SER VACÍA. Sin ella, el
                   navegador muestra el primer proveedor de la lista
                   aunque nadie lo haya elegido: la pantalla decía «AGE
                   AGRO» y al registrar contestaba «hay que decir a quién
                   se le compró». Lo que se ve y lo que el formulario
                   tiene eran dos cosas distintas. */
                options={[
                  { value: "", label: "Elija un proveedor" },
                  ...proveedores.map((p) => ({
                value: p.id,
                label: p.nombre,
                detalle: p.numero_identificacion ?? null,
                claves: [p.numero_identificacion],
              })),
                ]}
              />
              <Select
                name="compra-bodega"
                label="¿A qué bodega entra?"
                value={bodegaId}
                onChange={(e) => setBodegaId(e.target.value)}
                options={bodegas.map((b) => ({ value: b.id, label: b.nombre }))}
              />
              <Input
                name="compra-documento"
                label="Número del tiquete o la factura"
                value={compraDirecta.documento}
                onChange={(e) => setCompraDirecta({ ...compraDirecta, documento: e.target.value })}
                placeholder="TIQ-0098"
              />
              <Input
                name="compra-fecha"
                label="Fecha del documento"
                type="date"
                value={compraDirecta.fecha}
                onChange={(e) => setCompraDirecta({ ...compraDirecta, fecha: e.target.value })}
              />
            </div>

            {/* EL TOTAL, ARRIBA. Pedido del 14/12: «sin bajar». Con
                quince lineas, el total al pie queda fuera de la vista y
                hay que hacer scroll para saber cuanto se esta
                registrando -- justo cuando se va a apretar el boton. */}
            <ResumenDeLineas lineas={compraDirecta.lineas} />

            <BuscadorDeCompra
              etiqueta="Agregar un producto"
              onElegir={(prod) => {
                const clave = proximaClave.current++;
                setCompraDirecta((c) =>
                  c === null
                    ? c
                    : {
                        ...c,
                        // ARRIBA, NO ABAJO. Con el tiquete en la mano se
                        // cargan diez o quince productos: el que acaba de
                        // entrar es el unico que importa, y al final de la
                        // lista queda fuera de la pantalla.
                        lineas: [
                          {
                            clave,
                            productoId: prod.productoId,
                            presentacionId: prod.presentacionId,
                            nombre: `${prod.nombre} · ${prod.presentacion}`,
                            cantidad: "1",
                            costo: String(prod.ultimoCosto ?? ""),
                            lote: "",
                            // VACIO, NUNCA LA FECHA DE HOY. Una fecha de
                            // vencimiento puesta de oficio es un dato
                            // inventado que despues nadie distingue de uno
                            // real.
                            vencimiento: "",
                          },
                          ...c.lineas,
                        ],
                      }
                );
                setLineaNueva(clave);
                // EL CURSOR VA A CANTIDAD. Es el unico campo que hay que
                // escribir si o si: el costo viene del ultimo conocido.
                // El `setTimeout` espera a que React dibuje la fila nueva:
                // sin eso, el input todavia no existe cuando lo buscamos.
                window.setTimeout(() => {
                  const campo = document.querySelector<HTMLInputElement>(
                    `[name="linea-${clave}-cantidad"]`
                  );
                  campo?.focus();
                  campo?.select();
                }, 0);
              }}
            />

            {compraDirecta.lineas.length === 0 ? (
              <p className="text-sm text-text-muted">
                Busque arriba el producto que compró. Si no está en el catálogo, créelo primero.
              </p>
            ) : (
              compraDirecta.lineas.map((l) => (
                <div
                  key={l.clave}
                  className={`rounded-xl border p-3 transition-colors duration-700 ${
                    // RESALTADA UN MOMENTO. El resaltado se apaga solo al
                    // agregar la siguiente: sin eso, con quince lineas
                    // todas iguales, no se ve cual acaba de entrar.
                    lineaNueva === l.clave
                      ? "border-primary bg-primary/5"
                      : "border-black/5"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-text-primary">{l.nombre}</p>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setCompraDirecta((c) =>
                          c === null
                            ? c
                            : { ...c, lineas: c.lineas.filter((x) => x.clave !== l.clave) }
                        )
                      }
                    >
                      Quitar
                    </Button>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    {([
                      ["cantidad", "Cantidad", "number"],
                      ["costo", "Costo por unidad", "number"],
                      ["lote", "Lote", "text"],
                      ["vencimiento", "Vence", "date"],
                    ] as const).map(([campo, etiqueta, tipo]) => (
                      <Input
                        key={campo}
                        // EL NOMBRE LLEVA LA CLAVE DE LA LINEA, no su
                        // posicion: con el indice, el foco despues de
                        // agregar caia en la fila equivocada en cuanto
                        // hubiera mas de una.
                        name={`linea-${l.clave}-${campo}`}
                        label={etiqueta}
                        type={tipo}
                        value={l[campo]}
                        // ENTER VUELVE AL BUSCADOR, para seguir cargando
                        // el tiquete sin tocar el mouse. Tab ya recorre
                        // cantidad → costo → lote → vence por el orden del
                        // DOM, que es el mismo de la grilla.
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            document
                              .querySelector<HTMLInputElement>('[name="buscar-producto-compra"]')
                              ?.focus();
                          }
                        }}
                        onChange={(e) =>
                          setCompraDirecta((c) =>
                            c === null
                              ? c
                              : {
                                  ...c,
                                  lineas: c.lineas.map((x) =>
                                    x.clave === l.clave ? { ...x, [campo]: e.target.value } : x
                                  ),
                                }
                          )
                        }
                      />
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    Sin número de lote se usa el del documento, para poder rastrearlo después.
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      {/* ------------------------------------------ Editar la orden */}
      <Modal
        open={editando !== null}
        onClose={() => setEditando(null)}
        title={editando ? `Orden n.º ${editando.orden.numero}` : ""}
        description={
          editando?.orden.estado === "enviada"
            ? "Esta orden ya se envió al proveedor: el cambio pide motivo, queda en el historial y la orden vuelve a aprobación."
            : "Suba o baje cantidades, quite líneas o agregue productos que el sistema no sugirió."
        }
        ancho="xl"
        hayCambios={editando !== null}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditando(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={guardarEdicion} disabled={ocupado}>
              Guardar la orden
            </Button>
          </div>
        }
      >
        {editando && (
          <div className="space-y-3">
            {editando.orden.estado === "enviada" && (
              <Input
                name="motivo-modificacion"
                label="¿Por qué se modifica?"
                value={editando.motivo}
                onChange={(e) => setEditando({ ...editando, motivo: e.target.value })}
                placeholder="El proveedor ofreció descuento por volumen."
              />
            )}

            {/* MISMO CRITERIO QUE LA COMPRA DIRECTA: el total arriba, la
                linea nueva primero y el cursor en la cantidad. El pedido
                del 14/12 dice «lo mismo en ordenes de compra, toma
                fisica, presupuestos y traslados», y la cuenta la hace
                `ResumenDeLineas` para las cinco: cinco copias del mismo
                total son cinco oportunidades de que una sume distinto. */}
            <ResumenDeLineas lineas={editando.lineas} />

            <BuscadorDeCompra
              etiqueta="Agregar un producto a la orden"
              onElegir={(prod) => {
                const clave = proximaClave.current++;
                setEditando((o) =>
                  o === null
                    ? o
                    : {
                        ...o,
                        lineas: [
                          {
                            clave,
                            productoId: prod.productoId,
                            presentacionId: prod.presentacionId,
                            nombre: `${prod.nombre} · ${prod.presentacion}`,
                            cantidad: "1",
                            sugeria: null,
                            costo: String(prod.ultimoCosto ?? ""),
                          },
                          ...o.lineas,
                        ],
                      }
                );
                setLineaNueva(clave);
                window.setTimeout(() => {
                  const campo = document.querySelector<HTMLInputElement>(
                    `[name="orden-${clave}-cantidad"]`
                  );
                  campo?.focus();
                  campo?.select();
                }, 0);
              }}
            />

            {editando.lineas.map((l, i) => (
              <div
                key={l.clave}
                className={`rounded-xl border p-3 transition-colors duration-700 ${
                  lineaNueva === l.clave ? "border-primary bg-primary/5" : "border-black/5"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-text-primary">{l.nombre}</p>
                  <div className="flex items-center gap-2">
                    {/* LO QUE EL SISTEMA SUGERÍA, al lado de lo que se
                        pidió. Sin esto, editar una sugerencia borra la
                        referencia y nadie puede juzgar el cambio. */}
                    {l.sugeria !== null && Number(l.sugeria) !== Number(l.cantidad) && (
                      <Badge variant="info">sugería {formatearCantidad(l.sugeria)}</Badge>
                    )}
                    {l.id && (
                      <Select
                        name={`mover-${i}`}
                        label=""
                        value=""
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          setOcupado(true);
                          try {
                            const r = await inventarioApi.moverLineaDeProveedor(l.id!, e.target.value);
                            toast.exito(
                              r.creada
                                ? `La línea pasó a la orden nueva n.º ${r.numeroDestino}.`
                                : `La línea pasó a la orden n.º ${r.numeroDestino}.`
                            );
                            setEditando(null);
                            recargar();
                          } catch (err) {
                            toast.error((err as Error).message);
                          } finally {
                            setOcupado(false);
                          }
                        }}
                        options={[
                          { value: "", label: "Pasar a otro proveedor…" },
                          ...proveedores
                            .filter((p) => p.nombre !== editando.orden.proveedor)
                            .map((p) => ({
                              value: p.id,
                              label: p.nombre,
                              detalle: p.numero_identificacion ?? null,
                              claves: [p.numero_identificacion],
                            })),
                        ]}
                      />
                    )}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setEditando((o) =>
                          o === null
                            ? o
                            : { ...o, lineas: o.lineas.filter((x) => x.clave !== l.clave) }
                        )
                      }
                    >
                      Quitar
                    </Button>
                  </div>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Input
                    // El nombre lleva la CLAVE y no la posicion: con la
                    // linea nueva arriba, el indice ya no identifica nada.
                    name={`orden-${l.clave}-cantidad`}
                    label="Cantidad a pedir"
                    type="number"
                    value={l.cantidad}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        document
                          .querySelector<HTMLInputElement>('[name="buscar-producto-compra"]')
                          ?.focus();
                      }
                    }}
                    onChange={(e) =>
                      setEditando((o) =>
                        o === null
                          ? o
                          : {
                              ...o,
                              lineas: o.lineas.map((x) =>
                                x.clave === l.clave ? { ...x, cantidad: e.target.value } : x
                              ),
                            }
                      )
                    }
                  />
                  <Input
                    name={`orden-${l.clave}-costo`}
                    label="Costo esperado"
                    type="number"
                    value={l.costo}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        document
                          .querySelector<HTMLInputElement>('[name="buscar-producto-compra"]')
                          ?.focus();
                      }
                    }}
                    onChange={(e) =>
                      setEditando((o) =>
                        o === null
                          ? o
                          : {
                              ...o,
                              lineas: o.lineas.map((x) =>
                                x.clave === l.clave ? { ...x, costo: e.target.value } : x
                              ),
                            }
                      )
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* ------------------------------------------ Cancelar con motivo */}
      <Modal
        open={cancelando !== null}
        onClose={() => setCancelando(null)}
        title={cancelando ? `Cancelar la orden n.º ${cancelando.orden.numero}` : ""}
        description="La orden no se borra: queda cancelada con su motivo, para que dentro de tres meses se pueda saber qué pasó."
        hayCambios={Boolean(cancelando?.motivo)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelando(null)} disabled={ocupado}>
              No cancelar
            </Button>
            <Button
              variant="danger"
              disabled={ocupado}
              onClick={async () => {
                if (!cancelando) return;
                setOcupado(true);
                try {
                  await inventarioApi.cancelarOrden(cancelando.orden.id, cancelando.motivo);
                  toast.exito("Orden cancelada.");
                  setCancelando(null);
                  recargar();
                } catch (err) {
                  toast.error((err as Error).message);
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Cancelar la orden
            </Button>
          </div>
        }
      >
        {cancelando && (
          <Input
            name="motivo-cancelacion"
            label="¿Por qué se cancela?"
            value={cancelando.motivo}
            onChange={(e) => setCancelando({ ...cancelando, motivo: e.target.value })}
            placeholder="El proveedor no tiene existencias."
          />
        )}
      </Modal>

      {/* ------------------------------------------------- Historial */}
      <Modal
        open={historial !== null}
        onClose={() => setHistorial(null)}
        title={historial ? `Historial de la orden n.º ${historial.orden.numero}` : ""}
        description="Quién la creó, la editó, la aprobó, la envió o la canceló."
        tipo="consulta"
        ancho="lg"
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setHistorial(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        {historial && (
          <ul className="divide-y divide-black/5">
            {historial.filas.length === 0 && (
              <li className="py-2 text-sm text-text-muted">Todavía no hay nada anotado.</li>
            )}
            {historial.filas.map((h, i) => (
              <li key={i} className="py-2">
                <p className="text-sm font-medium text-text-primary">
                  {ACCION[h.accion] ?? h.accion}
                  {h.persona ? ` · ${h.persona}` : ""}
                </p>
                <p className="text-xs text-text-muted">
                  {new Date(h.cuando).toLocaleString("es-CR", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  {h.motivo ? ` · ${h.motivo}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Modal>
      {dialogos}
    </div>
  );
}

/** Cómo se lee cada acción del historial. */
const ACCION: Record<string, string> = {
  creada: "Creada",
  editada: "Editada",
  aprobada: "Aprobada",
  enviada: "Enviada al proveedor",
  recibida: "Recibida",
  cancelada: "Cancelada",
  proveedor_cambiado: "Una línea pasó a otro proveedor",
  factura_ligada: "Se le ligó la factura",
};
