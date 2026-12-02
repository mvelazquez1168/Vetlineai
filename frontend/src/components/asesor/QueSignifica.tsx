import { Icono } from "../ui";
import { abrirAsesor } from "../../lib/comandos";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// EL ÍCONO «¿QUÉ SIGNIFICA?» — 16b, §3.
//
// Va en cada tarjeta, gráfico y tabla de las pantallas de gestión. Abre
// el asesor con la pregunta y el contexto ya cargados: sin escribir
// nada.
//
// POR QUÉ ES UN COMPONENTE Y NO UN BOTÓN COPIADO EN CADA PANTALLA: son
// veinticuatro secciones. Copiado, el día que cambie el ícono o el
// tamaño hay que encontrar las veinticuatro, y la que se olvide no
// rompe nada visible —queda distinta, nada más—.
//
// EL PERMISO NO SE CHEQUEA ACÁ: la explicación lo chequea en el
// backend, y la sección ya está detrás del permiso de su pantalla —si
// la persona está viendo la tarjeta, puede preguntar qué significa—. Lo
// único que se mira es `asesor.usar`: sin eso el panel no abre y un
// ícono que no hace nada es peor que ningún ícono.
// ---------------------------------------------------------------------

export function QueSignifica({
  clave,
  que,
  tamano = 16,
}: {
  /** La clave de la explicación, del catálogo del backend. */
  clave: string;
  /** Qué sección es, para el lector de pantalla: «la matriz». */
  que: string;
  tamano?: 14 | 16 | 20;
}) {
  const { puede } = useAuth();
  if (!puede("asesor.usar")) return null;
  return (
    <button
      type="button"
      // DISCRETO, como pide el §3: el mismo gris de los rótulos, y el
      // color solo al pasar por encima.
      className="rounded-full p-0.5 text-text-muted transition-colors hover:bg-primary/10 hover:text-primary"
      title={`¿Qué significa ${que}?`}
      aria-label={`¿Qué significa ${que}?`}
      onClick={() => abrirAsesor({ explicacion: clave })}
    >
      <Icono nombre="que-significa" tamano={tamano} />
    </button>
  );
}
