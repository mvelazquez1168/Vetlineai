import { useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { facturacionCrApi } from "../../lib/facturacionCrApi";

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
// LO QUE NO HACE, Y ES LA MITAD DEL ASUNTO: una digitada **no es un
// comprobante electrónico**. No tiene clave, no se le inventa una, y su
// IVA no es acreditable hasta que llegue el XML del proveedor y los dos
// se concilien. La pantalla lo dice antes de guardar, no después.
// ---------------------------------------------------------------------

/** Los que una clínica recibe de un proveedor. No está el 10 (REP). */
const TIPOS = [
  { value: "01", label: "01 — Factura electrónica" },
  { value: "04", label: "04 — Tiquete electrónico" },
  { value: "08", label: "08 — Factura de compra (régimen simplificado)" },
  { value: "09", label: "09 — Factura de exportación" },
];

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
  const [tipo, setTipo] = useState("01");
  const [consecutivo, setConsecutivo] = useState("");
  const [fecha, setFecha] = useState("");
  const [moneda, setMoneda] = useState("CRC");
  const [total, setTotal] = useState("");
  const [impuesto, setImpuesto] = useState("");
  const [guardando, setGuardando] = useState(false);

  const limpiar = () => {
    setCedula("");
    setNombre("");
    setTipo("01");
    setConsecutivo("");
    setFecha("");
    setMoneda("CRC");
    setTotal("");
    setImpuesto("");
  };

  // LAS TRES PATAS DE LA CONCILIACIÓN van marcadas en la pantalla:
  // cédula del proveedor, consecutivo y total. Son las que después
  // permiten reconocer el XML cuando llegue; sin ellas la factura queda
  // digitada para siempre y alguien va a cargar el XML aparte, con el
  // gasto duplicado.
  const faltaParaConciliar = !cedula.trim() || !consecutivo.trim() || !total.trim();

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await facturacionCrApi.digitarRecibido({
        emisorIdentificacion: cedula.trim(),
        emisorNombre: nombre.trim(),
        tipoComprobante: tipo,
        consecutivo: consecutivo.trim() || null,
        fechaEmision: fecha,
        moneda,
        totalComprobante: total,
        totalImpuesto: impuesto || "0",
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
      ancho="lg"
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
          label="Tipo"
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
        <Input
          label="Total de la factura"
          type="number"
          step="0.01"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
          required
        />
        <Input
          label="IVA incluido en ese total"
          type="number"
          step="0.01"
          value={impuesto}
          onChange={(e) => setImpuesto(e.target.value)}
          placeholder="0"
        />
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
          disabled={guardando || !cedula.trim() || !nombre.trim() || !fecha || !total}
        >
          {guardando ? "Guardando…" : "Digitar la factura"}
        </Button>
      </div>
    </Modal>
  );
}
