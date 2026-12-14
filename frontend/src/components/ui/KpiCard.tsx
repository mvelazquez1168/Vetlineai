import { ReactNode, useState } from "react";
import { Sparkline } from "./charts";
import { Icono, NombreIcono } from "./Icono";
import { colorDeMetrica, colorDeRespaldo, iconoDeMetrica } from "../../lib/paletaDatos";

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
//   · un ESTADO gana sobre la métrica. Un saldo vencido es rojo aunque
//     la métrica sea dinero.
//
// ---------------------------------------------------------------------
// LAS TARJETAS SE VEN — revisión de la tarde del 2026-11-30, §1
// ---------------------------------------------------------------------
//
// Miguel reportó que al 5 % las tarjetas NO SE DISTINGUEN (Fidelización
// › Tablero). Tenía razón, y la razón de que estuvieran al 5 % era una
// restricción REAL pero mal resuelta: el título iba en `text-muted`, y
// ese gris sobre un lavado más intenso baja de 4.5:1.
//
// Lo medido, con `scripts/verificar-paleta-datos.mjs` (sección 4):
//
//      lavado al  5 %  ->  título en text-muted  4.65:1   (pasaba)
//      lavado al 14 %  ->  título en text-muted  3.92:1   (NO pasa)
//      lavado al 14 %  ->  título en tenue-fuerte 4.77:1  (pasa)
//
// Así que la tarjeta ahora lleva TRES cosas, y las tres salen del mismo
// color:
//
//   1. el fondo al 14 % —dentro del 12-15 % pedido—;
//   2. el ícono en un CÍRCULO SÓLIDO del color, con el ícono en blanco.
//      Peor caso medido: 3.39:1 para `datos-10`, por encima del 3:1 que
//      pide WCAG 1.4.11 para objetos gráficos. Esto es lo contrario de
//      lo que decía la nota anterior, y la nota anterior no estaba
//      equivocada: lo que no cumple es el ícono DEL COLOR sobre un
//      lavado DEL MISMO COLOR. Blanco sobre el color sólido sí cumple,
//      porque es exactamente el 3:1 contra blanco que la paleta ya
//      garantiza;
//   3. una franja de 4 px arriba, que es lo que hace que una fila de
//      tarjetas se lea como una fila de cosas distintas incluso de
//      reojo.
//
// Y el texto tenue de la tarjeta pasa a `text-tenue-fuerte`, el token
// nuevo: el mismo azul grisáceo un paso más oscuro. No se cambió
// `text-muted` global porque sobre un fondo plano el tenue normal cumple
// de sobra, y oscurecerlo en todas partes borraría la jerarquía que el
// tenue existe para marcar.
//
// EL PRIMARIO DE LA CLÍNICA ES EL ÚNICO CONFIGURABLE, y por eso la
// tarjeta sin métrica ni módulo usa `text-sobre-primary` para el ícono
// —el token que el backend calcula blanco o casi negro según el
// contraste— en vez de blanco a secas: una clínica con primario amarillo
// claro tendría un ícono invisible.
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
  /**
   * El ícono «¿Qué significa?» de esta tarjeta, si la sección tiene una
   * explicación escrita en el catálogo del asesor.
   *
   * ES UNA RANURA Y NO UNA CLAVE a propósito: la pantalla escribe
   * `<QueSignifica clave="inicio.citas_de_hoy" …/>` con la clave a la
   * vista, y el verificador del asesor puede comprobar que cada
   * explicación escrita tenga su ícono en alguna pantalla. Con una
   * prop `claveExplicacion`, ese literal viviría acá adentro con una
   * variable y el chequeo no podría verlo.
   *
   * Es distinto de `info`, que explica la fórmula de la métrica sin
   * salir de la tarjeta: esto abre el asesor con los números de la
   * clínica.
   */
  explicacion?: ReactNode;
}

// Cuatro clases por color: `lavado` es el ambiente de la tarjeta al
// 14 %, `fondo` es el círculo SÓLIDO del ícono, `texto` es el ícono
// —blanco, porque va sobre el color sólido— y `franja` es el borde de
// 4 px de arriba.
//
// Las clases de Tailwind apuntan a las variables CSS, así que ningún hex
// se repite acá: el color de un módulo vive en `index.css` y nada más.
interface ClasesDeColor {
  texto: string;
  fondo: string;
  lavado: string;
  franja: string;
}

const COLOR_ICONO_MODULO: Record<string, ClasesDeColor> = {
  caja: { texto: "text-white", fondo: "bg-modulo-caja", lavado: "bg-modulo-caja/[0.14]", franja: "border-t-modulo-caja" },
  ventas: { texto: "text-white", fondo: "bg-modulo-caja", lavado: "bg-modulo-caja/[0.14]", franja: "border-t-modulo-caja" },
  inventario: { texto: "text-white", fondo: "bg-modulo-inventario", lavado: "bg-modulo-inventario/[0.14]", franja: "border-t-modulo-inventario" },
  agenda: { texto: "text-white", fondo: "bg-modulo-agenda", lavado: "bg-modulo-agenda/[0.14]", franja: "border-t-modulo-agenda" },
  facturacion: { texto: "text-white", fondo: "bg-modulo-facturacion", lavado: "bg-modulo-facturacion/[0.14]", franja: "border-t-modulo-facturacion" },
  pacientes: { texto: "text-white", fondo: "bg-modulo-pacientes", lavado: "bg-modulo-pacientes/[0.14]", franja: "border-t-modulo-pacientes" },
  ia: { texto: "text-white", fondo: "bg-modulo-ia", lavado: "bg-modulo-ia/[0.14]", franja: "border-t-modulo-ia" },
  admin: { texto: "text-white", fondo: "bg-modulo-admin", lavado: "bg-modulo-admin/[0.14]", franja: "border-t-modulo-admin" },
};

const COLOR_ICONO_ESTADO: Record<string, ClasesDeColor> = {
  exito: { texto: "text-white", fondo: "bg-success", lavado: "bg-success/[0.14]", franja: "border-t-success" },
  aviso: { texto: "text-white", fondo: "bg-warning", lavado: "bg-warning/[0.14]", franja: "border-t-warning" },
  error: { texto: "text-white", fondo: "bg-error", lavado: "bg-error/[0.14]", franja: "border-t-error" },
  info: { texto: "text-white", fondo: "bg-info", lavado: "bg-info/[0.14]", franja: "border-t-info" },
};

/**
 * Hex a `rgb(... / alfa)`. Hace falta porque el color de la métrica es
 * un hex del mapa y no una clase de Tailwind: no se puede escribir
 * `bg-[algo]/6` con un valor que sale de una variable en tiempo de
 * ejecución. Es el mismo criterio que toman los charts con `fill`.
 */
/**
 * El lavado de la tarjeta: 14 %.
 *
 * Dentro del 12-15 % que pide el §1 de la revisión de la tarde, y con el
 * título en `text-tenue-fuerte` el peor caso queda en 4.77:1 — por
 * encima del 4.5 de AA. Al 15 % también pasa (4.71:1); se eligió 14 para
 * tener margen contra el redondeo del navegador al componer el alfa.
 *
 * Si alguien lo sube, `scripts/verificar-paleta-datos.mjs` falla y dice
 * en cuánto quedó.
 */
const ALFA_LAVADO_TARJETA = 0.14;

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
interface Ambiente {
  claseFondoTarjeta: string;
  estiloTarjeta?: React.CSSProperties;
  claseIcono: string;
  claseFondoIcono: string;
  estiloFondoIcono?: React.CSSProperties;
  /** La franja de 4 px de arriba. */
  claseFranja: string;
  estiloFranja?: React.CSSProperties;
  /**
   * ¿La tarjeta está teñida?
   *
   * De esto depende el color del texto tenue: sobre un fondo teñido al
   * 14 % el tenue normal no llega a 4.5:1, y sobre `surface` sí. Un
   * booleano y no dos componentes, porque es la MISMA tarjeta con un
   * fondo distinto.
   */
  tenido: boolean;
}

function ambiente(
  estado: KpiCardProps["estado"],
  metrica: string | undefined,
  modulo: string | undefined
): Ambiente {
  const FRANJA = "border-t-4";
  if (estado && COLOR_ICONO_ESTADO[estado]) {
    const e = COLOR_ICONO_ESTADO[estado];
    return {
      claseFondoTarjeta: e.lavado,
      claseIcono: e.texto,
      claseFondoIcono: e.fondo,
      claseFranja: `${FRANJA} ${e.franja}`,
      tenido: true,
    };
  }
  // EL RESPALDO EVITA LA FILA DE UN SOLO COLOR (§1 de la revisión de la
  // noche del 2026-11-30): una métrica que no está en el catálogo ya no
  // cae en el primario del tema —con cinco así, las cinco tarjetas
  // salían del mismo azul—, sino en un color estable repartido por su
  // nombre. Ver `colorDeRespaldo`.
  const hex = metrica ? (colorDeMetrica(metrica) ?? colorDeRespaldo(metrica)) : undefined;
  if (hex) {
    return {
      claseFondoTarjeta: "",
      estiloTarjeta: { backgroundColor: conAlfa(hex, ALFA_LAVADO_TARJETA) },
      // El ícono en BLANCO sobre el círculo sólido del color: es el 3:1
      // que la paleta ya garantiza contra blanco, leído al revés.
      claseIcono: "text-white",
      claseFondoIcono: "",
      estiloFondoIcono: { backgroundColor: hex },
      claseFranja: FRANJA,
      estiloFranja: { borderTopColor: hex },
      tenido: true,
    };
  }
  if (modulo && COLOR_ICONO_MODULO[modulo]) {
    const m = COLOR_ICONO_MODULO[modulo];
    return {
      claseFondoTarjeta: m.lavado,
      claseIcono: m.texto,
      claseFondoIcono: m.fondo,
      claseFranja: `${FRANJA} ${m.franja}`,
      tenido: true,
    };
  }
  // Sin métrica, módulo ni estado: el primario DE LA CLÍNICA, que es el
  // único color configurable. El ícono va en `text-sobre-primary` —el
  // token que el backend calcula blanco o casi negro— porque un primario
  // amarillo claro con un ícono blanco no se ve.
  return {
    claseFondoTarjeta: "bg-primary/[0.14]",
    claseIcono: "text-sobre-primary",
    claseFondoIcono: "bg-primary",
    claseFranja: `${FRANJA} border-t-primary`,
    tenido: true,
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
  explicacion,
}: KpiCardProps) {
  const [infoAbierta, setInfoAbierta] = useState(false);
  const clickeable = typeof alClic === "function";
  const Contenedor = clickeable ? "button" : "div";
  const color = ambiente(estado, metrica, modulo);
  // El ícono efectivo: el que pasó la pantalla, o el de la métrica.
  const iconoDeLaTarjeta = (icono ?? (metrica ? iconoDeMetrica(metrica) : undefined)) as
    | NombreIcono
    | undefined;

  return (
    <Contenedor
      {...(clickeable ? { type: "button" as const, onClick: alClic } : {})}
      style={{ ...color.estiloTarjeta, ...color.estiloFranja }}
      className={[
        // La franja de 4 px se dibuja con el borde SUPERIOR de la
        // tarjeta, no con un hijo: un hijo de 4 px adentro de un
        // contenedor con `rounded-2xl` deja las esquinas cuadradas.
        "rounded-2xl border border-black/5 p-6 text-left shadow-sm",
        color.claseFranja,
        color.claseFondoTarjeta,
        clickeable
          ? "transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          : "",
        className,
      ].join(" ")}
    >
      <div className="flex items-start gap-3">
        {/* TODA TARJETA LLEVA SU ÍCONO (§1 de la revisión de la noche del
            2026-11-30). El círculo solo se dibujaba cuando la pantalla
            pasaba `icono`, y setenta y cuatro tarjetas del sistema no lo
            pasaban —entre ellas las del tablero de Fidelización, que es
            donde se reportó—. Ahora, si no viene, sale de la MÉTRICA:
            el mismo dato que decide el color decide el dibujo, así que
            no pueden separarse. El pasado explícito gana. */}
        {iconoDeLaTarjeta && (
          <span
            style={color.estiloFondoIcono}
            className={[
              // CÍRCULO, no un cuadrado redondeado: es lo que el §1
              // pide, y con el color sólido adentro la diferencia se
              // nota de reojo.
              "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full",
              color.claseFondoIcono,
            ].join(" ")}
          >
            {/* Con color de métrica el ícono hereda el `color` del
                contenedor (va en el estilo en línea); con módulo o
                estado lo lleva su clase. `currentColor` cubre los dos. */}
            <Icono nombre={iconoDeLaTarjeta} tamano={20} className={color.claseIcono} />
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
        <p
          className={[
            "min-w-0 flex-1 break-words text-xs font-bold uppercase leading-tight tracking-wide",
            // SOBRE UN FONDO TEÑIDO, EL TENUE OSCURO. Medido: el tenue
            // normal queda en 3.92:1 contra el peor lavado al 14 %, y
            // el oscuro en 4.77:1.
            color.tenido ? "text-text-tenue-fuerte" : "text-text-muted",
          ].join(" ")}
        >
          {titulo}
        </p>
        {explicacion}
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
            className={[
              "flex-shrink-0 cursor-pointer hover:text-primary",
              color.tenido ? "text-text-tenue-fuerte" : "text-text-muted",
            ].join(" ")}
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
          <p
            className={[
              "text-sm",
              color.tenido ? "text-text-tenue-fuerte" : "text-text-muted",
            ].join(" ")}
          >
            {vacio.texto}
          </p>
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
          tarjetas repitiendo "sin período anterior para comparar" ocupan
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
            <span className={color.tenido ? "text-text-tenue-fuerte" : "text-text-muted"}>
              vs. período anterior
            </span>
          </>
        </div>
      )}

      {detalle && (
        <p
          className={[
            "mt-1 text-xs",
            color.tenido ? "text-text-tenue-fuerte" : "text-text-muted",
          ].join(" ")}
        >
          {detalle}
        </p>
      )}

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

/**
 * LA REJILLA DE TARJETAS SE ACOMODA AL ANCHO QUE HAY, NO AL DE LA VENTANA.
 *
 * Reporte de Medicavet: «tarjetas descuadradas, el simulador con el asesor
 * abierto». Era eso exactamente. Las rejillas decian `sm:grid-cols-4`, y
 * los `sm:` / `lg:` de Tailwind miran la VENTANA. Con el asesor abierto a
 * un tercio, `AppShell` le mete `padding-right` al contenido: la ventana
 * sigue midiendo 1920 --asi que se dibujan cuatro columnas-- pero el
 * espacio real es ~1280, y cada tarjeta queda con 300 px menos de los que
 * su contenido necesita. El numero se parte en dos lineas, una tarjeta
 * crece de alto y la fila entera se ve torcida.
 *
 * EL NUMERO, MEDIDO Y NO ESTIMADO. Una tarjeta tiene `p-6` (24 px por
 * lado = 48), el bloque del icono con su `gap-3` (~32) y el valor en
 * `text-2xl` en negrita: «₡3 964 702», diez glifos, mide unos 144 px.
 * 48 + 32 + 144 = 224 px. Se fija el minimo en **240** para que entren
 * tambien los titulos de dos palabras sin cortar el valor.
 *
 * `auto-fit` + `minmax` hace que la cuenta de columnas salga del ANCHO
 * DISPONIBLE y no de un punto de corte: con el asesor abierto pasan a
 * tres, y al cerrarlo vuelven a cuatro, sin una sola linea de JavaScript
 * ni un plugin de container queries.
 */
export const REJILLA_DE_TARJETAS = "grid gap-3 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]";
