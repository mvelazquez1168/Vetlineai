import { colorDeCuadrante } from "../../lib/coloresDeCuadrante";

// ---------------------------------------------------------------------
// LA ETIQUETA DE UN CUADRANTE — punto 4 de la cola del 14 de diciembre
// ---------------------------------------------------------------------
//
// Existe para que el cuadrante se vea IGUAL donde sea que aparezca. La
// alternativa era escribir las clases en cada pantalla, y entonces el
// ámbar de la matriz y el ámbar de la tabla del Pareto son dos ámbares
// que hoy coinciden.
//
// EL NOMBRE LO DA QUIEN LLAMA, y sale del backend
// (`matriz.cuadrantes[].nombre`). Acá no hay una segunda lista de
// nombres: ya pasó una vez que la pantalla tuviera su copia de los
// cuatro y el asesor leyera otra, y el usuario veía un nombre distinto
// según dónde mirara.
// ---------------------------------------------------------------------

export function PastillaCuadrante({
  clave,
  nombre,
  className,
}: {
  clave: string | null;
  /** El nombre legible, del backend. Sin él se muestra la clave. */
  nombre?: string;
  className?: string;
}) {
  if (!clave) {
    // Sin clasificar —el ítem no tiene costo cargado— se dice, no se
    // deja la celda en blanco: una celda vacía parece un error de carga.
    return <span className="text-xs text-text-muted">sin clasificar</span>;
  }
  const color = colorDeCuadrante(clave);
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${
        // Sin color conocido NO se inventa un gris: se ve que falta.
        // `colorDeCuadrante` devuelve null justamente para esto.
        color ? color.pastilla : "border border-dashed border-text-muted text-text-muted"
      } ${className ?? ""}`}
    >
      {nombre ?? clave}
    </span>
  );
}
