import { ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Icono, NombreIcono } from "./Icono";
import { colorDeModulo } from "../../lib/coloresDeGrupo";

// ---------------------------------------------------------------------
// EL ENCABEZADO DE PANTALLA — prompt 01c, sección 3.
//
// Dos variantes, y la diferencia no es estética:
//
//   * COMPLETA, para listados y dashboards: una franja del color
//     primario con el título y UNA acción principal, y debajo la tira de
//     indicadores superpuesta al borde de la franja.
//   * COMPACTA, para trabajo largo —el expediente, la atención, la
//     emisión de comprobantes, los formularios—: una franja baja que al
//     hacer scroll queda como una barra delgada. En una pantalla donde
//     se escribe durante veinte minutos, una franja alta es espacio
//     robado.
//
// EL ÍCONO LLEVA EL COLOR DEL MÓDULO (ajuste 1 del prompt). La franja NO:
// teñir la tarjeta completa de siete colores distintos hace que el
// sistema parezca siete sistemas.
//
// UNA SOLA ACCIÓN PRINCIPAL. Es una regla, no una sugerencia: el
// relevamiento encontró nueve botones en fila en Inventario. Las demás
// van como secundarias, con borde translúcido.
// ---------------------------------------------------------------------

export interface PageHeaderProps {
  titulo: string;
  subtitulo?: string;
  /** El ícono del módulo. Lleva su color. */
  icono?: NombreIcono;
  /** `caja`, `inventario`, `agenda`… decide el color del ícono. */
  modulo?: string;
  /** La acción principal. Una sola, en botón sólido. */
  accion?: ReactNode;
  /** Las secundarias, con borde translúcido. */
  secundarias?: ReactNode;
  /** Enlace al padre DENTRO de la página, en una pantalla hija. */
  padre?: { a: string; etiqueta: string };
  /** Contexto de la variante compacta: paciente, propietario, estado. */
  contexto?: ReactNode;
  /** Los indicadores, superpuestos al borde inferior. Solo en completa. */
  indicadores?: ReactNode;
  /**
   * Reemplaza el cuadrado del ícono. Para la ficha de un paciente, que
   * muestra su foto y no unas huellas genéricas.
   *
   * NO ES UN `iconoUrl`: es un nodo, porque quien lo pasa ya sabe qué
   * dibujar cuando no hay foto, y esa decisión no tiene por qué
   * repetirse acá.
   */
  avatar?: ReactNode;
  variante?: "completa" | "compacta";
}

// EL MAPA DE MÓDULO A COLOR SE MUDÓ A `lib/coloresDeGrupo.ts`, sin
// cambiarle ni una entrada. Vivía acá y el 10 de diciembre apareció un
// segundo lector —los grupos de Reportes—; dos copias del mismo mapa son
// dos respuestas a «de qué color es Caja» que un día no coinciden.

export function PageHeader({
  titulo,
  subtitulo,
  icono,
  modulo,
  accion,
  secundarias,
  padre,
  contexto,
  indicadores,
  avatar,
  variante = "completa",
}: PageHeaderProps) {
  const colorIcono = (modulo ? colorDeModulo(modulo) : null) ?? "text-primary";
  const franja = useRef<HTMLDivElement>(null);

  // LA FRANJA PUBLICA SU ALTURA REAL, en `--alto-franja-pegada`.
  //
  // Hace falta porque algo más tiene que pegarse DEBAJO de ella —hoy la
  // barra de pestañas del expediente— y la altura no es una constante:
  // la franja tiene dos líneas de contexto, los botones envuelven en
  // una tablet y el nombre de un paciente largo puede sumar una línea.
  // Fijar «top: 64px» a mano funciona en la pantalla donde se probó y
  // deja un hueco o una superposición en todas las demás.
  //
  // Se mide con `ResizeObserver` para que seguir el cambio no cueste un
  // `resize` en cada scroll, y se devuelve a 0 al desmontar: si la
  // variable quedara puesta, la próxima pantalla sin franja dejaría un
  // hueco del alto de la franja anterior.
  useEffect(() => {
    if (variante !== "compacta") return;
    const caja = franja.current;
    if (!caja) return;
    const raiz = document.documentElement;
    const medir = (): void => {
      raiz.style.setProperty("--alto-franja-pegada", `${Math.round(caja.offsetHeight)}px`);
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(caja);
    return () => {
      observador.disconnect();
      raiz.style.setProperty("--alto-franja-pegada", "0px");
    };
  }, [variante]);

  if (variante === "compacta") {
    return (
      <div
        ref={franja}
        className="franja-pegada -mx-4 mb-4 border-b border-black/5 bg-surface px-4 py-3 shadow-suave sm:-mx-6 sm:px-6"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {avatar ??
            (icono && (
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary-suave">
                <Icono nombre={icono} tamano={20} className={colorIcono} />
              </span>
            ))}
          <div className="min-w-0 flex-1">
            {padre && (
              <Link
                to={padre.a}
                className="text-xs text-text-muted hover:text-primary"
              >
                ← {padre.etiqueta}
              </Link>
            )}
            <h1 className="truncate text-lg font-bold text-text-primary">{titulo}</h1>
            {contexto && <div className="text-sm text-text-muted">{contexto}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {secundarias}
            {accion}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={indicadores ? "mb-4" : "mb-6"}>
      <div className="-mx-4 bg-primary px-4 pb-6 pt-5 text-sobre-primary sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          {avatar ??
            (icono && (
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-sobre-primary">
                <Icono nombre={icono} tamano={24} className={colorIcono} />
              </span>
            ))}
          <div className="min-w-0 flex-1">
            {padre && (
              <Link
                to={padre.a}
                className="text-xs text-sobre-primary/70 hover:text-sobre-primary"
              >
                ← {padre.etiqueta}
              </Link>
            )}
            <h1 className="text-xl font-bold sm:text-2xl">{titulo}</h1>
            {subtitulo && (
              <p className="mt-0.5 text-sm text-sobre-primary/75">{subtitulo}</p>
            )}
            {contexto && <div className="mt-1 text-sm text-sobre-primary/75">{contexto}</div>}
          </div>
          {/* SOBRE LA FRANJA, LOS BOTONES SE INVIERTEN. Un botón
              `bg-primary` sobre una franja `bg-primary` es un botón
              invisible, y eso es exactamente lo que pasaba con
              «Cobrar» en Caja. Se resuelve acá y no en cada pantalla
              —con variantes nuevas en cada llamada— porque la regla es
              del encabezado: el principal va blanco con el texto del
              color de la clínica, y los secundarios con borde
              translúcido. Es lo que pide la sección 3 del prompt. */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2 [&_button]:border [&_button]:border-sobre-primary/40 [&_button]:bg-transparent [&_button]:text-sobre-primary [&_button:hover]:bg-sobre-primary/15">
              {secundarias}
            </div>
            <div className="[&_button]:bg-sobre-primary [&_button]:text-primary [&_button:hover]:bg-sobre-primary/85">
              {accion}
            </div>
          </div>
        </div>
      </div>

      {/* Los indicadores, superpuestos al borde inferior de la franja.
          El margen negativo es lo que produce ese efecto; sin él
          quedarían como una fila más y la franja no los contendría. */}
      {indicadores && <div className="-mt-4 px-0">{indicadores}</div>}
    </div>
  );
}

/**
 * La tira de indicadores. Vive acá y no en cada pantalla porque la
 * cuadrícula y el espaciado son del patrón, no de la pantalla: con cada
 * una eligiendo su grilla, dos listados contiguos se veían distintos.
 */
export function TiraIndicadores({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
  );
}
