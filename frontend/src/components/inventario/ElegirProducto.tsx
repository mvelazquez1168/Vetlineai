import { SelectorBuscable, olvidarBusqueda } from "../ui/SelectorBuscable";
import type { ProductoListado } from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// ELEGIR UN PRODUCTO, CON BUSCADOR, EN CUALQUIER FORMULARIO
// ---------------------------------------------------------------------
//
// Medido el 8 de diciembre: **seis** formularios de inventario elegían
// el producto con una lista desplegable sin buscador —Movimientos, Toma
// física, Kárdex, Listas de precio, Controlados y Venta de mostrador—.
// Con el catálogo real de Medicavet, 1 409 productos, eso significa
// recorrer la lista con la rueda del ratón para registrar una entrada.
//
// Es el mismo defecto que ya se arregló en la atención y en el
// laboratorio. La diferencia es que allá se arregló pantalla por
// pantalla: acá va UN componente, porque el que agregue el formulario
// número siete no va a repetir el patrón de memoria.
//
// ---------------------------------------------------------------------
// ELEGIDO Y SIN ELEGIR SON DOS DIBUJOS DISTINTOS
// ---------------------------------------------------------------------
//
// Sin elegir: el buscador abierto, que filtra mientras se escribe.
// Elegido: una línea compacta con el nombre y «Cambiar», para que el
// formulario no quede con una lista de cuarenta líneas abierta debajo de
// un producto ya elegido. Es el patrón que estrenó `ModalLaboratorio`.
//
// POR QUÉ NO ES UN `<Select>` CON BÚSQUEDA: porque el nativo no la
// tiene, y el `datalist` no permite mostrar la existencia ni la segunda
// línea. Lo que hace útil a este buscador es justamente eso: ver cuánto
// hay antes de elegir.
// ---------------------------------------------------------------------

/** Lo que encuentra a un producto además de su nombre. */
function clavesDe(p: ProductoListado & { codigo_cabys?: string | null }): Array<string | null | undefined> {
  return [p.codigo, p.codigo_cabys, p.categoria];
}

export function ElegirProducto({
  productos,
  valor,
  onElegir,
  etiqueta = "Producto",
  /**
   * Con qué nombre recordar lo escrito entre remontes. Ver el encabezado
   * de `SelectorBuscable`: sin esto, un remonte del árbol se lleva la
   * primera letra tecleada y nadie se da cuenta.
   */
  recuerdo,
  autoFoco = false,
  conExistencia = true,
  deshabilitado = false,
}: {
  productos: Array<ProductoListado & { codigo_cabys?: string | null }>;
  /** El id elegido, o cadena vacía. */
  valor: string;
  onElegir: (id: string) => void;
  etiqueta?: string;
  recuerdo?: string;
  autoFoco?: boolean;
  /** En Kárdex o Listas de precio la existencia no aporta nada. */
  conExistencia?: boolean;
  deshabilitado?: boolean;
}) {
  const elegido = productos.find((p) => p.id === valor) ?? null;

  if (elegido) {
    return (
      <div>
        <span className="mb-1 block text-sm font-semibold text-text-primary">{etiqueta}</span>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/10 px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-text-primary">
              {elegido.nombre}
            </span>
            <span className="block text-xs text-text-muted">
              {elegido.codigo}
              {conExistencia
                ? ` · ${Number(elegido.existencia).toLocaleString("es-CR")} ${elegido.unidad_base}`
                : ""}
            </span>
          </span>
          {!deshabilitado && (
            <button
              type="button"
              className="shrink-0 text-xs font-semibold text-accent hover:underline"
              onClick={() => {
                onElegir("");
                if (recuerdo) olvidarBusqueda(recuerdo);
              }}
            >
              Cambiar
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <SelectorBuscable
      etiqueta={etiqueta}
      placeholder="nombre, código o CABYS…"
      autoFoco={autoFoco}
      recuerdo={recuerdo}
      alto="max-h-60"
      vacio="Ningún producto coincide."
      opciones={productos.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        detalle: conExistencia
          ? `${p.codigo} · ${Number(p.existencia).toLocaleString("es-CR")} ${p.unidad_base}`
          : p.codigo,
        claves: clavesDe(p),
        // SIN EXISTENCIA SE AVISA, PERO NO SE DESHABILITA: una entrada de
        // compra es justamente para lo que no hay, y un ajuste puede
        // necesitar tocar algo en cero.
        nota: conExistencia && Number(p.existencia) <= 0 ? "sin existencia" : null,
      }))}
      onElegir={(o) => {
        onElegir(o.id);
        if (recuerdo) olvidarBusqueda(recuerdo);
      }}
    />
  );
}
