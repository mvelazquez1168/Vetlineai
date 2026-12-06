import { useEffect, useRef, useState } from "react";
import { Input, ListaFlotante } from "../ui";
import { inventarioApi } from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// BUSCAR UN PRODUCTO PARA COMPRARLO
//
// Lo necesitan la compra de urgencia y la edición de una orden: las dos
// tienen que poder agregar un producto que el sistema no sugirió, y con
// un catálogo de novecientos productos una lista desplegable no sirve
// —ya pasó en la receta de la atención, y por eso ahí también hay un
// buscador—.
//
// ---------------------------------------------------------------------
// POR QUÉ NO ES EL MISMO QUE EL DE LA ATENCIÓN
// ---------------------------------------------------------------------
//
// `expediente/BuscadorProducto` busca lo que un médico receta: filtra
// por tipo clínico, muestra la dosis y deja clasificar sobre la marcha.
// Acá hace falta otra cosa: la **presentación de compra** —no se compra
// por mililitro, se compra la caja— y el último costo, para no tener que
// buscarlo en una factura vieja.
//
// Lo que sí comparten es la forma —escribir, esperar, elegir— y eso ya
// vive en `ListaFlotante`. Repetir la caja con su debounce habría sido
// la tercera copia; repetir la consulta habría sido peor, porque
// devuelven cosas distintas y un día una se actualizaría sin la otra.
// ---------------------------------------------------------------------

const MINIMO_LETRAS = 2;
const ESPERA_MS = 300;

export interface ProductoParaComprar {
  productoId: string;
  presentacionId: string;
  nombre: string;
  presentacion: string;
  ultimoCosto: number | null;
}

export function BuscadorDeCompra({
  etiqueta = "Agregar un producto",
  onElegir,
}: {
  etiqueta?: string;
  onElegir: (p: ProductoParaComprar) => void;
}) {
  const [texto, setTexto] = useState("");
  const [opciones, setOpciones] = useState<ProductoParaComprar[]>([]);
  const [buscando, setBuscando] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contenedor = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    if (texto.trim().length < MINIMO_LETRAS) {
      setOpciones([]);
      return;
    }
    temporizador.current = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await inventarioApi.productosParaComprar(texto.trim());
        setOpciones(r.productos);
      } catch {
        // Un buscador que no encuentra no rompe el formulario: se queda
        // sin opciones y la persona sigue escribiendo.
        setOpciones([]);
      } finally {
        setBuscando(false);
      }
    }, ESPERA_MS);
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    };
  }, [texto]);

  return (
    <div className="relative" data-sin-guardar="no" ref={contenedor}>
      <Input
        name="buscar-producto-compra"
        label={etiqueta}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Nombre, código interno o código de barras"
      />
      {texto.trim().length >= MINIMO_LETRAS && (
        <ListaFlotante
          ancla={contenedor.current}
          items={opciones}
          claveDe={(o) => `${o.productoId}-${o.presentacionId}`}
          vacio={buscando ? "Buscando…" : "Ningún producto con ese nombre."}
          onCerrar={() => setTexto("")}
          onElegir={(o) => {
            onElegir(o);
            setTexto("");
            setOpciones([]);
          }}
          render={(o) => (
            <>
              <span className="font-medium text-text-primary">{o.nombre}</span>
              <span className="block text-xs text-text-muted">
                {o.presentacion}
                {o.ultimoCosto !== null
                  ? ` · último costo ₡${o.ultimoCosto.toLocaleString("es-CR")}`
                  : ""}
              </span>
            </>
          )}
        />
      )}
    </div>
  );
}
