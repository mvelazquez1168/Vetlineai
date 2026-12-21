import { useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { SelectorBuscable } from "../ui/SelectorBuscable";
import { facturacionCrApi } from "../../lib/facturacionCrApi";
import { inventarioApi } from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// LA FACTURA DE PROVEEDOR QUE LLEGA EN PAPEL — punto 6 de la cola del 16/12
// ---------------------------------------------------------------------
//
// El backend está desde la migración 312 y el punto 7 del 16/12
// (`POST /facturacion/recibidos/digitado`), y **no tenía pantalla**: por
// la §12 de la guía, una función a la que no se llega no existe.
//
// POR QUÉ ESTO EXISTE: no todo proveedor manda el XML. Medicavet recibe
// facturas en papel, y sin digitarlas ese gasto no existe para Vetline
// aunque la clínica lo haya pagado. La digitada va a la MISMA tabla que
// las del XML, con `digitado = true`, sin clave y sin XML, así que entra
// al gasto y al inventario por el mismo camino.
//
// ---------------------------------------------------------------------
// CON SU DETALLE — defecto 3 del 20/12
// ---------------------------------------------------------------------
//
// Hasta el 20/12 esto pedía un **monto suelto**: total e IVA tecleados a
// mano y nada de qué se compró. Con eso:
//
//   · el inventario no se movía nunca --y ese es el motivo principal para
//     registrar una compra: la existencia y el costo--;
//   · el IVA era el que alguien sacó en una calculadora.
//
// Ahora se digitan las líneas, y **el total y el IVA se calculan de
// ellas**: los dos campos de totales son de solo lectura a propósito. Dos
// fuentes para el mismo número es el defecto de siempre.
//
// LO QUE SIGUE SIN SER: una digitada **no es un comprobante
// electrónico**. No tiene clave, no se le inventa una, y su IVA no es
// acreditable hasta que llegue el XML del proveedor y los dos se
// concilien. La pantalla lo dice antes de guardar, no después.
// ---------------------------------------------------------------------

/** Los que una clínica recibe de un proveedor. No está el 10 (REP). */
const TIPOS = [
  // SIN NINGUNO MARCADO POR OMISIÓN (pedido de Miguel del 20/12). Venía
  // con «01 — Factura electrónica» puesto, y una tiquete de régimen
  // simplificado se guardaba como factura electrónica sin que nadie
  // tocara el campo: el valor por omisión era una respuesta que nadie dio.
  { value: "", label: "Elija el tipo de documento" },
  { value: "01", label: "01 — Factura electrónica" },
  { value: "04", label: "04 — Tiquete electrónico" },
  { value: "08", label: "08 — Factura de compra (régimen simplificado)" },
  { value: "09", label: "09 — Factura de exportación" },
];

/** Las tarifas que una clínica de verdad recibe de un proveedor. */
const TARIFAS = [
  { value: "08", label: "13 % (general)" },
  { value: "10", label: "Exenta" },
  { value: "01", label: "0 %" },
  { value: "04", label: "4 %" },
  { value: "03", label: "2 %" },
  { value: "02", label: "1 %" },
];

const PORCENTAJE: Record<string, number> = {
  "01": 0,
  "02": 1,
  "03": 2,
  "04": 4,
  "08": 13,
  "10": 0,
};

interface Linea {
  tipo: "producto" | "servicio" | "otro";
  descripcion: string;
  cantidad: string;
  precioUnitario: string;
  codigoTarifaIva: string;
  /** El producto del catálogo, cuando quien digita ya lo eligió. */
  productoId: string | null;
  presentacionId: string | null;
}

const LINEA_NUEVA: Linea = {
  tipo: "producto",
  descripcion: "",
  cantidad: "1",
  precioUnitario: "",
  codigoTarifaIva: "08",
  productoId: null,
  presentacionId: null,
};

const colones = (n: number) =>
  n.toLocaleString("es-CR", { style: "currency", currency: "CRC", maximumFractionDigits: 2 });

export function DigitarFacturaModal({
  abierto,
  alCerrar,
  alGuardar,
}: {
  abierto: boolean;
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const toast = useToast();
  const [cedula, setCedula] = useState("");
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState("");
  const [consecutivo, setConsecutivo] = useState("");
  const [fecha, setFecha] = useState("");
  const [moneda, setMoneda] = useState("CRC");
  const [lineas, setLineas] = useState<Linea[]>([{ ...LINEA_NUEVA }]);
  const [guardando, setGuardando] = useState(false);
  /** Resultados del buscador de productos, por línea. */
  const [buscando, setBuscando] = useState<number | null>(null);
  const [opciones, setOpciones] = useState<
    Array<{ productoId: string; presentacionId: string; nombre: string; presentacion: string }>
  >([]);

  const limpiar = () => {
    setCedula("");
    setNombre("");
    setTipo("");
    setConsecutivo("");
    setFecha("");
    setMoneda("CRC");
    setLineas([{ ...LINEA_NUEVA }]);
  };

  const cambiar = (i: number, cambios: Partial<Linea>) =>
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambios } : l)));

  // EL TOTAL Y EL IVA SALEN DE LAS LÍNEAS, acá y en el servidor. El
  // servidor vuelve a sumarlos: esto es para que se vea mientras se
  // escribe, no es la fuente.
  const base = lineas.reduce(
    (t, l) => t + (Number(l.cantidad) || 0) * (Number(l.precioUnitario) || 0),
    0
  );
  const iva = lineas.reduce(
    (t, l) =>
      t +
      ((Number(l.cantidad) || 0) *
        (Number(l.precioUnitario) || 0) *
        (PORCENTAJE[l.codigoTarifaIva] ?? 0)) /
        100,
    0
  );

  const lineasCompletas = lineas.filter(
    (l) => l.descripcion.trim() !== "" && Number(l.cantidad) > 0 && l.precioUnitario !== ""
  );

  // LAS TRES PATAS DE LA CONCILIACIÓN van marcadas en la pantalla:
  // cédula del proveedor, consecutivo y total. Son las que después
  // permiten reconocer el XML cuando llegue; sin ellas la factura queda
  // digitada para siempre y alguien va a cargar el XML aparte, con el
  // gasto duplicado.
  const faltaParaConciliar = !cedula.trim() || !consecutivo.trim() || base <= 0;

  const buscarProducto = async (i: number, q: string) => {
    setBuscando(i);
    if (q.trim().length < 2) {
      setOpciones([]);
      return;
    }
    try {
      const r = await inventarioApi.productosParaComprar(q.trim());
      setOpciones(r.productos);
    } catch {
      // Sin catálogo la línea se escribe igual: el producto se vincula
      // después, al registrar la compra en inventario.
      setOpciones([]);
    }
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await facturacionCrApi.digitarRecibido({
        emisorIdentificacion: cedula.trim(),
        emisorNombre: nombre.trim(),
        tipoComprobante: tipo || null,
        consecutivo: consecutivo.trim() || null,
        fechaEmision: fecha,
        moneda,
        lineas: lineasCompletas.map((l) => ({
          tipo: l.tipo,
          descripcion: l.descripcion.trim(),
          cantidad: Number(l.cantidad),
          precioUnitario: Number(l.precioUnitario),
          codigoTarifaIva: l.codigoTarifaIva,
          productoId: l.productoId,
          presentacionId: l.presentacionId,
        })),
      });
      toast.exito(
        r.yaEstaba
          ? "Esa factura ya estaba digitada: no se creó una segunda."
          : "Factura digitada. Ya cuenta como gasto y se puede registrar en inventario."
      );
      limpiar();
      alGuardar();
      alCerrar();
    } catch (e) {
      // El backend dice QUÉ falta y por qué hace falta: se muestra tal
      // cual en vez de un «error al guardar».
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={alCerrar}
      title="Digitar una factura de proveedor"
      ancho="xl"
    >
      <p className="text-sm text-text-secondary">
        Para las facturas que llegan en papel, sin XML. Entra al gasto y al inventario por el mismo
        camino que las electrónicas.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Input
          label="Cédula del proveedor"
          value={cedula}
          onChange={(e) => setCedula(e.target.value)}
          placeholder="3101123456"
          required
        />
        <Input
          label="Nombre del proveedor"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Distribuidora Veterinaria S.A."
          required
        />
        <Select
          label="Tipo de documento"
          value={tipo}
          onChange={(e) => setTipo(e.target.value)}
          options={TIPOS}
        />
        <Input
          label="Número de la factura"
          value={consecutivo}
          onChange={(e) => setConsecutivo(e.target.value)}
          placeholder="El que trae el papel"
        />
        <Input
          label="Fecha de emisión"
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          required
        />
        <Select
          label="Moneda"
          value={moneda}
          onChange={(e) => setMoneda(e.target.value)}
          options={[
            { value: "CRC", label: "Colones" },
            { value: "USD", label: "Dólares" },
          ]}
        />
      </div>

      {/* ------------------------------------------------ El detalle */}
      <h3 className="mt-5 text-sm font-semibold text-text-primary">Qué trae la factura</h3>
      <p className="mt-1 text-xs text-text-muted">
        Una línea por renglón del papel. <strong>Producto</strong> es lo que entra al inventario y
        actualiza el costo; un servicio o un «otro» es gasto y nada más.
      </p>

      <div className="mt-3 space-y-3">
        {lineas.map((l, i) => {
          const neto = (Number(l.cantidad) || 0) * (Number(l.precioUnitario) || 0);
          return (
            <div key={i} className="rounded-xl border border-black/10 bg-surface-soft p-3">
              <div className="grid gap-2 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <Select
                    label="Tipo"
                    value={l.tipo}
                    onChange={(e) =>
                      cambiar(i, {
                        tipo: e.target.value as Linea["tipo"],
                        // Un servicio no se vincula a un producto: si la
                        // línea cambia de tipo, el vínculo se suelta en vez
                        // de quedar escondido.
                        ...(e.target.value === "producto"
                          ? {}
                          : { productoId: null, presentacionId: null }),
                      })
                    }
                    options={[
                      { value: "producto", label: "Producto" },
                      { value: "servicio", label: "Servicio" },
                      { value: "otro", label: "Otro" },
                    ]}
                  />
                </div>
                <div className="sm:col-span-9">
                  <Input
                    label="Descripción"
                    value={l.descripcion}
                    onChange={(e) => cambiar(i, { descripcion: e.target.value })}
                    placeholder="Como viene en la factura"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="Cantidad"
                    type="number"
                    step="0.001"
                    value={l.cantidad}
                    onChange={(e) => cambiar(i, { cantidad: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="Precio unitario"
                    type="number"
                    step="0.01"
                    value={l.precioUnitario}
                    onChange={(e) => cambiar(i, { precioUnitario: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select
                    label="IVA"
                    value={l.codigoTarifaIva}
                    onChange={(e) => cambiar(i, { codigoTarifaIva: e.target.value })}
                    options={TARIFAS}
                  />
                </div>
                <div className="flex items-end justify-between gap-2 sm:col-span-3">
                  <div>
                    <span className="block text-xs text-text-muted">Línea</span>
                    <span className="text-sm font-semibold">{colones(neto)}</span>
                  </div>
                  {lineas.length > 1 && (
                    <Button
                      variant="ghost"
                      onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}
                    >
                      Quitar
                    </Button>
                  )}
                </div>
              </div>

              {/* EL VÍNCULO CON EL CATÁLOGO, opcional acá. Si se deja sin
                  elegir, se resuelve al registrar la compra en inventario:
                  lo que no se hace es adivinar por nombre parecido. */}
              {l.tipo === "producto" && (
                <div className="mt-2">
                  {l.productoId ? (
                    <p className="text-xs text-text-secondary">
                      Ligado al catálogo.{" "}
                      <button
                        type="button"
                        className="underline"
                        onClick={() => cambiar(i, { productoId: null, presentacionId: null })}
                      >
                        Soltar
                      </button>
                    </p>
                  ) : (
                    <SelectorBuscable
                      etiqueta="Producto del catálogo (opcional)"
                      placeholder="escriba el nombre del producto…"
                      autoFoco={false}
                      vacio={
                        buscando === i && opciones.length === 0
                          ? "Sin resultados. Se puede dejar sin ligar: se resuelve al registrar la compra."
                          : undefined
                      }
                      opciones={opciones.map((o) => ({
                        id: `${o.productoId}|${o.presentacionId}`,
                        nombre: o.nombre,
                        detalle: o.presentacion,
                      }))}
                      onTexto={(q) => void buscarProducto(i, q)}
                      onElegir={(o) => {
                        const [productoId, presentacionId] = String(o.id).split("|");
                        const elegido = opciones.find((x) => x.productoId === productoId);
                        cambiar(i, {
                          productoId,
                          presentacionId,
                          descripcion: l.descripcion.trim() || elegido?.nombre || l.descripcion,
                        });
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Button variant="secondary" className="mt-3" onClick={() => setLineas((ls) => [...ls, { ...LINEA_NUEVA }])}>
        Agregar otra línea
      </Button>

      {/* LOS TOTALES NO SE DIGITAN: salen de las líneas. */}
      <div className="mt-4 rounded-xl border border-black/10 bg-surface p-3 text-sm">
        <div className="flex justify-between">
          <span className="text-text-secondary">Subtotal</span>
          <span>{colones(base)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-text-secondary">IVA</span>
          <span>{colones(iva)}</span>
        </div>
        <div className="mt-1 flex justify-between border-t border-black/10 pt-1 font-semibold">
          <span>Total de la factura</span>
          <span>{colones(base + iva)}</span>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          El total y el IVA se calculan de las líneas. Si no cuadran con el papel, lo que está mal es
          una línea.
        </p>
      </div>

      {/* LO QUE ESTO NO ES, DICHO ANTES DE GUARDAR. Una digitada no tiene
          comprobante electrónico: decirlo después sería dejar que alguien
          la dé por acreditable un mes entero. */}
      <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-secondary">
        Una factura digitada <strong>no es un comprobante electrónico</strong>: no tiene clave y su
        IVA no es acreditable hasta que llegue el XML del proveedor. Cuando lo cargue, el sistema la
        reconoce por la cédula, el número y el total, y le ofrece unirlos en vez de crear una
        segunda.
        {faltaParaConciliar && (
          <p className="mt-2 font-semibold text-warning">
            Sin cédula, número y total no se va a poder reconocer el XML cuando llegue.
          </p>
        )}
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={alCerrar} disabled={guardando}>
          Cancelar
        </Button>
        <Button
          onClick={guardar}
          disabled={
            guardando || !cedula.trim() || !nombre.trim() || !fecha || lineasCompletas.length === 0
          }
        >
          {guardando ? "Guardando…" : "Digitar la factura"}
        </Button>
      </div>
    </Modal>
  );
}
