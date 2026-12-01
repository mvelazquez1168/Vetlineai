import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// ---------------------------------------------------------------------
// AL CAMBIAR DE PANTALLA, SE EMPIEZA DE ARRIBA.
//
// DEFECTO DEL 2026-12-01, y el síntoma que lo encontró fue el tiquete de
// caja: Miguel cobró, el sistema navegó a `/ventas/tiquete/:id` y «la
// página no se desplaza y parece en blanco». El tiquete estaba ahí —más
// arriba—, y lo que se veía era el final de una pantalla corta con el
// desplazamiento heredado de la cuenta, que era larga.
//
// NO ES DEL TIQUETE. En una aplicación de una sola página el navegador
// no cambia de documento, así que nadie reinicia el desplazamiento: era
// así en TODAS las navegaciones. Una pantalla corta a la que se llega
// desde una larga aparecía vacía, y la persona no tiene por qué saber
// que la solución es subir con la rueda del mouse.
//
// Por eso se arregla acá, una vez, y no con un `scrollIntoView` en la
// pantalla del tiquete: el tiquete fue el caso que se vio, no el único.
//
// NO TOCA EL DESPLAZAMIENTO DENTRO DE UNA MISMA PANTALLA: depende del
// `pathname`, así que abrir un panel, cambiar una pestaña o pasar de
// página en una tabla —que no cambian la ruta— no mueven nada. Lo
// contrario sería peor que el defecto: un listado que vuelve arriba cada
// vez que se filtra.
//
// `instant` y no `smooth`: una pantalla nueva no «viaja» hacia arriba,
// ya está arriba. La animación en un cambio de ruta se ve como un salto.
// ---------------------------------------------------------------------

export function VolverArriba() {
  const { pathname } = useLocation();

  useEffect(() => {
    // El marco desplaza el `window` en escritorio; en el móvil, el
    // contenedor principal. Se mueven los dos: el que no corresponda ya
    // está en cero y no pasa nada.
    window.scrollTo({ top: 0, behavior: "instant" });
    document.getElementById("contenido-principal")?.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}
