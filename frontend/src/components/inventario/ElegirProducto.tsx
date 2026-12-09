import { useEffect, useState } from "react";
import { SelectorBuscable, olvidarBusqueda } from "../ui/SelectorBuscable";
import { inventarioApi, type ProductoListado } from "../../lib/inventarioApi";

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
// ---------------------------------------------------------------------
// EL BUSCADOR LE PREGUNTA AL SERVIDOR, Y TIENE QUE HACERLO
// ---------------------------------------------------------------------
//
// La primera versión de este componente filtraba la lista que le pasaba
// la pantalla. Las seis pantallas la piden con `porPagina: 100`, y el
// backend tiene `Math.min(100, …)` escrito a mano: **el tope son 100
// productos, no es configurable**.
//
// Medicavet tiene 1 409. O sea que el buscador no encontraba el 93 % del
// catálogo, y lo hacía de la peor manera: sin error, sin aviso, con un
// «Ningún producto coincide» que se lee como «ese producto no existe».
//
// Defecto mío, del 8 de diciembre, encontrado al ir a arreglar el
// buscador de cliente de los encargos —el mismo patrón, dos capas más
// abajo—.
//
// Ahora: sin escribir nada se ven los que la pantalla ya trajo (los
// primeros por nombre, que sirven para elegir de memoria); desde dos
// letras se le pregunta al servidor, que busca sobre el catálogo
// completo. Los resultados se mezclan con lo que ya había sin repetir
// ids, porque el producto recién elegido tiene que seguir visible
// mientras se escribe.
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
  // Lo escrito vive acá y no dentro de `SelectorBuscable`: hace falta
  // para poder consultar al servidor, y además evita el remonte que se
  // llevaba la primera letra (ver el encabezado de ese componente).
  const [texto, setTexto] = useState("");
  const [delServidor, setDelServidor] = useState<ProductoListado[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);

  useEffect(() => {
    const q = texto.trim();
    if (q.length < 2) {
      setDelServidor([]);
      setErrorBusqueda(null);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    const t = setTimeout(() => {
      inventarioApi
        .productos({ q, porPagina: 100 })
        .then((r) => {
          setDelServidor(r.productos);
          setErrorBusqueda(null);
        })
        .catch((e: unknown) => {
          setDelServidor([]);
          // Un buscador que falla lo dice. Si no, «no coincide» y «no se
          // pudo buscar» se ven igual, y son cosas distintas.
          setErrorBusqueda(
            e instanceof Error && e.message ? e.message : "No se pudo buscar en el catálogo."
          );
        })
        .finally(() => setBuscando(false));
    }, 300);
    return () => clearTimeout(t);
  }, [texto]);

  // Los del servidor primero: son la respuesta a lo que se escribió.
  const vistos = new Set<string>();
  const candidatos = [...delServidor, ...productos].filter((p) => {
    if (vistos.has(p.id)) return false;
    vistos.add(p.id);
    return true;
  });

  const elegido = candidatos.find((p) => p.id === valor) ?? null;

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
                setTexto("");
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
      // Acá el CABYS sí existe —es una de las claves del producto—, así
      // que se nombra. La ayuda por omisión no lo menciona porque no es
      // verdad en los otros selectores. Ver `SelectorBuscable.ayuda`.
      ayuda="Escriba el nombre, el código o el CABYS. Muévase con las flechas y elija con Enter."
      autoFoco={autoFoco}
      recuerdo={recuerdo}
      alto="max-h-60"
      texto={texto}
      onTexto={setTexto}
      vacio={
        errorBusqueda
          ? `No se pudo buscar: ${errorBusqueda}`
          : buscando
            ? "Buscando en el catálogo…"
            : texto.trim().length < 2
              ? "Escriba dos letras para buscar en todo el catálogo."
              : "Ningún producto coincide."
      }
      opciones={candidatos.map((p) => ({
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
