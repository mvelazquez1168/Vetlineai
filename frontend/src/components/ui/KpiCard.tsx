import { useState } from "react";
import { Sparkline } from "./charts";
import { Icono, NombreIcono } from "./Icono";
import { colorDeMetrica } from "../../lib/paletaDatos";

// ---------------------------------------------------------------------
// KpiCard — valor, variación contra el período anterior, y sparkline.
//
// DECISIÓN DE COLOR, que es la parte que se suele hacer mal: el color de
// la variación NO sale del signo. Que una cifra suba es bueno en
// ingresos y malo en inasistencias o en cuentas por cobrar. Por eso
// `sentido` dice qué significa subir para ESTE indicador, y el verde o
// el rojo salen de ahí. Un dashboard que pinta de verde toda flecha
// hacia arriba le miente a quien lo lee.
//
// `sentido: "neutro"` existe para los indicadores donde subir no es ni
// bueno ni malo (cantidad de atenciones, por ejemplo): la flecha se
// muestra, el color no.
//
// La tarjeta ENTERA es el blanco de clic cuando hay drill-down, no un
// enlace adentro: es lo que hace que el gesto sea el mismo en los cuatro
// niveles de dashboard.
//
// TODO LLEVA COLOR — regla nueva del 2026-11-28 (guía rectora §4.7).
// Hasta hoy el comentario de este archivo decía que teñir siete tarjetas
// de siete colores hace que el sistema parezca siete sistemas, y por eso
// solo se teñía el ícono y únicamente cuando la pantalla pasaba `modulo`
// o `estado`. En la ficha del propietario, que no pasa ninguno de los
// dos, las cinco tarjetas quedaban en blanco y negro.
//
// La regla ahora es la contraria y viene con su propia disciplina, que
// es lo que evita el arcoíris:
//
//   · el color sale de la MÉTRICA, de `COLOR_METRICA` — el MISMO mapa
//     que usan las gráficas. Dinero es el color de dinero en la tarjeta
//     y en el gráfico de al lado;
//   · el fondo de la tarjeta es un lavado del 5 % de ese color, y el
//     chip del ícono queda en `surface` con un ARO del color. El número
//     y el título siguen en `text-primary` y `text-muted`: lo que se
//     tiñe es el AMBIENTE, no el texto;
//   · el 5 % y el aro no son de gusto: son lo que pasó la medición de
//     `scripts/verificar-paleta-datos.mjs`. La idea original —teñir
//     también el chip del ícono— se descartó porque NO CUMPLE con
//     ningún alfa: `datos-10` está a 3.39:1 de blanco, así que un ícono
//     de ese color sobre un lavado del mismo color nunca llega a 3:1.
//     El script deja los tres números medidos escritos;
//   · un ESTADO gana sobre la métrica. Un saldo vencido es rojo aunque
//     la métrica sea dinero.
//
// LAS CIFRAS QUE PIDEN ATENCIÓN se tiñen aparte, con `valorEstado`: un
// saldo pendiente mayor que cero va en ámbar, lo vencido en rojo, una
// mejora en verde, y «nunca» o cero en neutro. Es el número lo que se
// tiñe, no la tarjeta: teñir la tarjeta entera de rojo por un saldo de
// ₡500 grita más fuerte de lo que el dato merece.
// ---------------------------------------------------------------------

export interface KpiCardProps {
  titulo: string;
  /** Ya formateado por quien llama (moneda, porcentaje, unidades). */
  valor: string;
  /**
   * Variación relativa contra el período anterior, en porcentaje.
   * `null` cuando no hay período anterior con el que comparar — se
   * muestra "sin comparación", no un 0% que parecería "no cambió".
   */
  variacionPorcentaje?: number | null;
  /** Qué significa que este indicador suba. */
  sentido?: "subir_es_bueno" | "subir_es_malo" | "neutro";
  /** Serie corta para el sparkline. Con menos de 2 puntos no se dibuja. */
  tendencia?: number[];
  /** Texto chico debajo: el período comparado, la muestra, una salvedad. */
  detalle?: string;
  /** Drill-down. Si viene, toda la tarjeta es clickeable. */
  alClic?: () => void;
  className?: string;
  /**
   * El ícono, con fondo suave (prompt 01c, sección 4). El color sale del
   * MÓDULO o del ESTADO: el ícono es lo único que se tiñe, la tarjeta
   * completa no. Teñir siete tarjetas de siete colores hace que el
   * sistema parezca siete sistemas.
   */
  icono?: NombreIcono;
  modulo?: string;
  /**
   * La métrica que esta tarjeta mide: «ingresos», «saldo», «visitas»,
   * «temperatura». De acá sale el color, desde `COLOR_METRICA` —el mismo
   * mapa de las gráficas—, así que la tarjeta y el gráfico de la misma
   * cosa son del mismo color sin que la pantalla los coordine.
   *
   * Si la métrica no está en el mapa, la tarjeta queda con el primario
   * del tema. No se inventa un color: uno inventado parecería significar
   * algo.
   */
  metrica?: string;
  /** Un estado gana sobre la métrica: un indicador en rojo es un rojo. */
  estado?: "exito" | "aviso" | "error" | "info";
  /**
   * El color del NÚMERO, cuando el número pide atención por sí mismo:
   * un saldo pendiente en ámbar, lo vencido en rojo, una mejora en
   * verde. `neutro` es para «nunca» y para el cero, que no son una
   * alarma —son la ausencia de una.
   */
  valorEstado?: "normal" | "aviso" | "error" | "exito" | "neutro";
  /**
   * El estado vacío DENTRO de la tarjeta: «Todavía no compró nada».
   * Lleva su ícono suave y, cuando hay algo que hacer, su acción. Si
   * viene, reemplaza al valor: un «₡0» y un «todavía no compró nada»
   * son la misma cosa dicha dos veces, y la primera se lee como un dato
   * medido.
   */
  vacio?: { texto: string; icono?: NombreIcono };
  /** La acción opcional de la tarjeta: «Pedir», «Revisar», «Ver lotes». */
  accion?: { etiqueta: string; alClic: () => void };
  /**
   * LA DEFINICIÓN DEL NÚMERO, en lenguaje simple (prompt 12, §1).
   *
   * Sale del diccionario de métricas del backend, no se escribe en la
   * pantalla: si se escribiera acá, la tarjeta diría una cosa y el
   * cálculo haría otra el día que el cálculo cambie. El ícono de
   * información existe porque «₡1 250 000 de ingresos» no significa
   * nada sin saber si incluye el IVA y si resta las notas de crédito.
   */
  info?: { descripcion: string; formula: string; excluye?: string; imputacion?: string };
}

// Tres clases por color, no una: `fondo` es el chip del ícono, `lavado`
// es el ambiente de la tarjeta entera —mucho más tenue, porque cubre
// mucha más superficie— y `texto` es el ícono.
const COLOR_ICONO_MODULO: Record<string, { texto: string; fondo: string; lavado: string }> = {
  caja: { texto: "text-modulo-caja", fondo: "bg-modulo-caja/10", lavado: "bg-modulo-caja/[0.06]" },
  ventas: { texto: "text-modulo-caja", fondo: "bg-modulo-caja/10", lavado: "bg-modulo-caja/[0.06]" },
  inventario: { texto: "text-modulo-inventario", fondo: "bg-modulo-inventario/10", lavado: "bg-modulo-inventario/[0.06]" },
  agenda: { texto: "text-modulo-agenda", fondo: "bg-modulo-agenda/10", lavado: "bg-modulo-agenda/[0.06]" },
  facturacion: { texto: "text-modulo-facturacion", fondo: "bg-modulo-facturacion/10", lavado: "bg-modulo-facturacion/[0.06]" },
  pacientes: { texto: "text-modulo-pacientes", fondo: "bg-modulo-pacientes/10", lavado: "bg-modulo-pacientes/[0.06]" },
  ia: { texto: "text-modulo-ia", fondo: "bg-modulo-ia/10", lavado: "bg-modulo-ia/[0.06]" },
  admin: { texto: "text-modulo-admin", fondo: "bg-modulo-admin/10", lavado: "bg-modulo-admin/[0.06]" },
};

const COLOR_ICONO_ESTADO: Record<string, { texto: string; fondo: string; lavado: string }> = {
  exito: { texto: "text-success", fondo: "bg-success/10", lavado: "bg-success/[0.07]" },
  aviso: { texto: "text-warning", fondo: "bg-warning/15", lavado: "bg-warning/[0.08]" },
  error: { texto: "text-error", fondo: "bg-error/10", lavado: "bg-error/[0.07]" },
  info: { texto: "text-info", fondo: "bg-info/10", lavado: "bg-info/[0.07]" },
};

/**
 * Hex a `rgb(... / alfa)`. Hace falta porque el color de la métrica es
 * un hex del mapa y no una clase de Tailwind: no se puede escribir
 * `bg-[algo]/6` con un valor que sale de una variable en tiempo de
 * ejecución. Es el mismo criterio que toman los charts con `fill`.
 */
/**
 * El lavado de la tarjeta. 5 % y no 6: con 6 el peor caso de texto
 * quedaba en 4.45:1, debajo del 4.5 que pide AA. Medido, no elegido.
 */
const ALFA_LAVADO_TARJETA = 0.05;

function conAlfa(hex: string, alfa: number): string {
  const limpio = hex.replace("#", "");
  const n = parseInt(limpio.length === 3 ? limpio.replace(/./g, "$&$&") : limpio, 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alfa})`;
}

/**
 * De dónde sale el color de la tarjeta, por orden de precedencia:
 * estado, métrica, módulo, y el primario del tema como última opción.
 *
 * El estado va primero porque es lo urgente: un saldo vencido es rojo
 * aunque la métrica sea dinero.
 */
function ambiente(
  estado: KpiCardProps["estado"],
  metrica: string | undefined,
  modulo: string | undefined
): { claseFondoTarjeta: string; estiloTarjeta?: React.CSSProperties; claseIcono: string; claseFondoIcono: string; estiloFondoIcono?: React.CSSProperties } {
  if (estado && COLOR_ICONO_ESTADO[estado]) {
    const e = COLOR_ICONO_ESTADO[estado];
    return {
      claseFondoTarjeta: e.lavado,
      claseIcono: e.texto,
      claseFondoIcono: e.fondo,
    };
  }
  const hex = metrica ? colorDeMetrica(metrica) : undefined;
  if (hex) {
    return {
      claseFondoTarjeta: "",
      estiloTarjeta: { backgroundColor: conAlfa(hex, ALFA_LAVADO_TARJETA) },
      claseIcono: "",
      claseFondoIcono: "bg-surface",
      // El aro, y no un relleno: ver la nota del encabezado. Con el chip
      // en `surface` el ícono conserva los 3:1 que la paleta garantiza.
      estiloFondoIcono: {
        color: hex,
        boxShadow: `inset 0 0 0 1.5px ${conAlfa(hex, 0.45)}`,
      },
    };
  }
  if (modulo && COLOR_ICONO_MODULO[modulo]) {
    const m = COLOR_ICONO_MODULO[modulo];
    return {
      claseFondoTarjeta: m.lavado,
      claseIcono: m.texto,
      claseFondoIcono: m.fondo,
    };
  }
  return {
    claseFondoTarjeta: "bg-surface",
    claseIcono: "text-primary",
    claseFondoIcono: "bg-primary-suave",
  };
}

/** El color del número cuando el número pide atención. */
const COLOR_VALOR: Record<NonNullable<KpiCardProps["valorEstado"]>, string> = {
  normal: "text-text-primary",
  aviso: "text-warning",
  error: "text-error",
  exito: "text-success",
  neutro: "text-text-muted",
};

function colorVariacion(
  variacion: number,
  sentido: NonNullable<KpiCardProps["sentido"]>
): string {
  if (sentido === "neutro" || variacion === 0) return "text-text-muted";
  const esBueno = sentido === "subir_es_bueno" ? variacion > 0 : variacion < 0;
  return esBueno ? "text-success" : "text-error";
}

export function KpiCard({
  titulo,
  valor,
  variacionPorcentaje = null,
  sentido = "subir_es_bueno",
  tendencia,
  detalle,
  alClic,
  className = "",
  icono,
  modulo,
  metrica,
  estado,
  valorEstado = "normal",
  vacio,
  accion,
  info,
}: KpiCardProps) {
  const [infoAbierta, setInfoAbierta] = useState(false);
  const clickeable = typeof alClic === "function";
  const Contenedor = clickeable ? "button" : "div";
  const color = ambiente(estado, metrica, modulo);

  return (
    <Contenedor
      {...(clickeable ? { type: "button" as const, onClick: alClic } : {})}
      style={color.estiloTarjeta}
      className={[
        "rounded-2xl border border-black/5 p-6 text-left shadow-sm",
        color.claseFondoTarjeta,
        clickeable
          ? "transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          : "",
        className,
      ].join(" ")}
    >
      <div className="flex items-start gap-3">
        {icono && (
          <span
            style={color.estiloFondoIcono}
            className={[
              "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl",
              color.claseFondoIcono,
            ].join(" ")}
          >
            {/* Con color de métrica el ícono hereda el `color` del
                contenedor (va en el estilo en línea); con módulo o
                estado lo lleva su clase. `currentColor` cubre los dos. */}
            <Icono nombre={icono} tamano={20} className={color.claseIcono} />
          </span>
        )}
        {/* EL RÓTULO SE AJUSTA, NO SE SALE (revisión del 2026-11-30,
            §2). Lo que estaba mal: este `<p>` vivía en un `flex` sin
            `min-w-0`, y un elemento flex no se encoge por debajo de su
            contenido salvo que se lo permita. Con «GASTO ACUMULADO» en
            mayúsculas, `tracking-wide` y una tarjeta angosta —las cinco
            de la ficha del propietario en una fila—, el texto se salía
            de la tarjeta.

            Tres cosas lo arreglan, y las tres hacen falta:
              · `min-w-0` deja que el elemento se encoja;
              · `break-words` parte una palabra larga antes que
                desbordar;
              · `leading-tight` hace que dos líneas quepan donde antes
                había una, así que el rótulo largo se acomoda en vez de
                recortarse.

            NO se reduce el tamaño de la letra: 12 píxeles en mayúsculas
            ya es el mínimo legible, y achicarlo más haría ilegible lo
            que se quería arreglar. */}
        <p className="min-w-0 flex-1 break-words text-xs font-bold uppercase leading-tight tracking-wide text-text-muted">
          {titulo}
        </p>
        {info && (
          // `span` con rol de botón, por lo mismo que la acción de abajo:
          // cuando la tarjeta entera ya es un botón, un botón adentro es
          // HTML inválido.
          <span
            role="button"
            tabIndex={0}
            aria-label={`Qué significa ${titulo}`}
            onClick={(e) => {
              e.stopPropagation();
              setInfoAbierta((a) => !a);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                setInfoAbierta((a) => !a);
              }
            }}
            // `flex-shrink-0`: con el rótulo largo ocupando dos líneas,
            // el ícono de información no se deja encoger —si se encoge,
            // deja de ser clickeable—. Y `ml-auto` ya no hace falta
            // porque el rótulo toma el espacio con `flex-1`.
            className="flex-shrink-0 cursor-pointer text-text-muted hover:text-primary"
          >
            <Icono nombre="info" tamano={16} />
          </span>
        )}
      </div>

      {info && infoAbierta && (
        <div className="mt-2 rounded-lg bg-background p-3 text-xs text-text-secondary">
          <p>{info.descripcion}</p>
          <p className="mt-1 font-mono text-[11px] text-text-muted">{info.formula}</p>
          {info.excluye && (
            <p className="mt-1">
              <span className="font-semibold">No cuenta:</span> {info.excluye}
            </p>
          )}
          {info.imputacion && (
            <p className="mt-1">
              <span className="font-semibold">Se imputa a:</span> {info.imputacion}
            </p>
          )}
        </div>
      )}

      {vacio ? (
        // EL ESTADO VACÍO NO ES UN CERO. «₡0 de gasto acumulado» se lee
        // como una medición; «todavía no compró nada» dice lo que pasa.
        <div className="mt-3 flex items-center gap-2">
          <Icono nombre={vacio.icono ?? "info"} tamano={20} className="text-text-muted/60" />
          <p className="text-sm text-text-muted">{vacio.texto}</p>
        </div>
      ) : (
        <div className="mt-2 flex items-end justify-between gap-4">
          <p className={["text-2xl font-bold", COLOR_VALOR[valorEstado]].join(" ")}>{valor}</p>
          {tendencia && tendencia.length >= 2 && (
            <Sparkline valores={tendencia} className="w-24 flex-shrink-0" />
          )}
        </div>
      )}

      {/* Sin periodo anterior NO se dibuja una linea que lo diga: cuatro
          tarjetas repitiendo "sin periodo anterior para comparar" ocupan
          una franja entera para no decir nada, y entrenan a la vista a
          saltearse justo el renglon donde un dia va a haber un -38%. */}
      {variacionPorcentaje !== null && (
        <div className="mt-2 flex items-center gap-1.5 text-sm">
          <>
            <span className={colorVariacion(variacionPorcentaje, sentido)}>
              <Icono
                nombre={variacionPorcentaje >= 0 ? "tendencia-sube" : "tendencia-baja"}
                tamano={16}
              />
            </span>
            <span className={colorVariacion(variacionPorcentaje, sentido)}>
              {variacionPorcentaje > 0 ? "+" : ""}
              {variacionPorcentaje.toFixed(1)}%
            </span>
            <span className="text-text-muted">vs. período anterior</span>
          </>
        </div>
      )}

      {detalle && <p className="mt-1 text-xs text-text-muted">{detalle}</p>}

      {accion && (
        // Un `span` con rol de botón y no un `<button>`: cuando la
        // tarjeta entera ya es un botón, un botón adentro es HTML
        // inválido y el navegador lo desarma donde menos conviene.
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            accion.alClic();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              accion.alClic();
            }
          }}
          className="mt-3 inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary hover:text-primary-hover"
        >
          {accion.etiqueta} →
        </span>
      )}
    </Contenedor>
  );
}
