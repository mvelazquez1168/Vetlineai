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
  comoSpan = false,
  etiqueta,
}: {
  /** La clave de la explicación, del catálogo del backend. */
  clave: string;
  /** Qué sección es, para el lector de pantalla: «la matriz». */
  que: string;
  tamano?: 14 | 16 | 20;
  /**
   * Dibujarse como `span` con rol de botón, en vez de `button`.
   *
   * Hace falta adentro de una tarjeta de indicador que YA ES un botón
   * —las cinco de Inicio lo son, porque la tarjeta entera navega—: un
   * `button` dentro de otro `button` es HTML inválido y el navegador lo
   * saca del contenedor al dibujarlo, así que el ícono aparece en otro
   * lado. Es la misma solución que ya usa `KpiCard` para su acción.
   */
  comoSpan?: boolean;
  /**
   * Texto visible al lado del icono.
   *
   * EL ICONO SOLO ALCANZA CUANDO ESTA PEGADO A LO QUE EXPLICA: adentro de
   * una tarjeta con titulo, el «?» se entiende sin leer nada. Pero cuando
   * queda suelto en una fila de botones --el encabezado del paciente, que
   * es donde aparecio el defecto del 14/12-- no dice nada: el unico rotulo
   * es el `title`, que hay que descubrir pasando el mouse por encima y que
   * en pantalla tactil no existe. Y dos «?» seguidos no se distinguen
   * entre si de ninguna manera.
   *
   * Con etiqueta se dibuja como un boton chico con texto. Sin etiqueta,
   * como el icono discreto de siempre.
   */
  etiqueta?: string;
}) {
  const { puede } = useAuth();
  if (!puede("asesor.usar")) return null;
  // DISCRETO, como pide el §3: el mismo gris de los rótulos, y el
  // color solo al pasar por encima.
  const clases =
    "rounded-full p-0.5 text-text-muted transition-colors hover:bg-primary/10 hover:text-primary";
  const rotulo = `¿Qué significa ${que}?`;
  const abrir = () => abrirAsesor({ explicacion: clave });
  if (etiqueta) {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-surface px-2.5 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:border-primary/40 hover:text-primary"
        title={rotulo}
        aria-label={rotulo}
        onClick={abrir}
      >
        <Icono nombre="que-significa" tamano={tamano} />
        {etiqueta}
      </button>
    );
  }
  if (comoSpan) {
    return (
      <span
        role="button"
        tabIndex={0}
        className={`${clases} cursor-pointer`}
        title={rotulo}
        aria-label={rotulo}
        onClick={(e) => {
          // LA TARJETA NO NAVEGA al tocar el ícono: quien pregunta qué
          // significa algo no está pidiendo irse de la pantalla.
          e.stopPropagation();
          abrir();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            abrir();
          }
        }}
      >
        <Icono nombre="que-significa" tamano={tamano} />
      </span>
    );
  }
  return (
    <button
      type="button"
      className={clases}
      title={rotulo}
      aria-label={rotulo}
      onClick={abrir}
    >
      <Icono nombre="que-significa" tamano={tamano} />
    </button>
  );
}
