import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Tono } from "./apiCliente";
import { fotoLocal } from "./fotoAutenticada";

// ---------------------------------------------------------------------
// LAS PIEZAS DE LA APP DEL CLIENTE.
//
// NO se reusan los componentes de `components/ui` de la app de la
// clínica, y es una decisión: esos están hechos para un escritorio con
// un menú lateral —`Button` mide 44 px de alto pero con el radio, la
// sombra y la tipografía del sistema de gestión—, y el diseño de esta
// app tiene sus propias medidas (botones de 52/54 px, radios de 14 y 18,
// chips de 999). Reusarlos habría significado pelearse con cada uno para
// que se vea como el recorrido, y el resultado no habría sido ninguno de
// los dos diseños.
//
// Lo que SÍ se comparte es lo que importa: los tokens de color (mismos
// nombres en `cliente.css`), el tema de la clínica calculado por el
// backend, y los íconos, que son los mismos trazos del recorrido.
// ---------------------------------------------------------------------

// =====================================================================
// LOS ÍCONOS
//
// Copiados del recorrido, trazo por trazo (`stroke-width`, `linecap` y
// `linejoin` incluidos): son los que el diseño dibuja, no los de
// `lucide-react`. `currentColor` en todos, para que hereden el color del
// contenedor y no haya que pasárselo.
// =====================================================================

type PropsIcono = { tamano?: number; className?: string };

export function IconoHuella({ tamano = 22, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="7" cy="8" r="1.8" />
      <circle cx="12" cy="6" r="1.8" />
      <circle cx="17" cy="8" r="1.8" />
      <path d="M8 15.5c0-2.5 1.8-4.5 4-4.5s4 2 4 4.5c0 1.6-1.3 2.5-2.6 2.5-.6 0-1-.3-1.4-.3s-.8.3-1.4.3C9.3 18 8 17.1 8 15.5z" />
    </svg>
  );
}

export function IconoHuellaRellena({ tamano = 28, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <circle cx="6" cy="9" r="2" />
      <circle cx="10" cy="5.5" r="2" />
      <circle cx="14" cy="5.5" r="2" />
      <circle cx="18" cy="9" r="2" />
      <path d="M12 11c-3 0-5.5 3.2-5.5 5.6 0 1.7 1.3 2.6 2.7 2.6 1 0 1.8-.5 2.8-.5s1.8.5 2.8.5c1.4 0 2.7-.9 2.7-2.6C17.5 14.2 15 11 12 11z" />
    </svg>
  );
}

export function IconoCasa({ tamano = 22, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
    </svg>
  );
}

export function IconoCalendario({ tamano = 22, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

export function IconoPersona({ tamano = 22, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

export function IconoFlecha({ tamano = 20, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function IconoVolver({ tamano = 20, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

export function IconoCamara({ tamano = 16, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

export function IconoInfo({ tamano = 20, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}

export function IconoJeringa({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m18 2 4 4M17 7l3-3M19 9 8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5" />
      <path d="m9 11 4 4M5 19l-3 3" />
    </svg>
  );
}

export function IconoReloj({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

// Los cuatro que faltaban para que cada seccion tenga el suyo:
// desparasitacion, visitas, documentos y resultados. Mismo trazo de 2
// sobre 24 que los demas, para que no se note cual se dibujo despues.

export function IconoEscudo({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 3 5 6v5.5c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function IconoEstetoscopio({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M5 3v5a4 4 0 0 0 8 0V3" />
      <path d="M5 3H3.5M13 3h1.5" />
      <path d="M9 12v2a5 5 0 0 0 10 0v-1" />
      <circle cx="19" cy="10" r="2.2" />
    </svg>
  );
}

export function IconoDocumento({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

export function IconoFrasco({ tamano = 18, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M10 3h4M10.5 3v6.2L5.4 18a2 2 0 0 0 1.7 3h9.8a2 2 0 0 0 1.7-3l-5.1-8.8V3" />
      <path d="M7.6 14.5h8.8" />
    </svg>
  );
}

export function IconoCheck({ tamano = 14, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

// =====================================================================
// EL CHIP DE ESTADO
// =====================================================================

const ESTILO_POR_TONO: Record<Tono, { fondo: string; texto: string }> = {
  ok: { fondo: "var(--estado-ok-fondo)", texto: "var(--estado-ok-texto)" },
  aviso: { fondo: "var(--estado-aviso-fondo)", texto: "var(--estado-aviso-texto)" },
  alerta: { fondo: "var(--estado-alerta-fondo)", texto: "var(--estado-alerta-texto)" },
  neutro: { fondo: "var(--estado-neutro-fondo)", texto: "var(--estado-neutro-texto)" },
};

/**
 * El chip redondeado del diseño: 12 px, peso 700, radio 999.
 *
 * `white-space: nowrap` es del recorrido y no es cosmético: «Vence en
 * 12 días» partido en dos líneas descoloca la fila entera.
 */
export function ChipEstado({ tono, children }: { tono: Tono; children: React.ReactNode }) {
  const e = ESTILO_POR_TONO[tono];
  return (
    <span
      className="whitespace-nowrap rounded-full px-[10px] py-[6px] text-[12px] font-bold"
      style={{ background: `rgb(${e.fondo})`, color: `rgb(${e.texto})` }}
    >
      {children}
    </span>
  );
}

// =====================================================================
// LA TARJETA Y EL SEPARADOR
// =====================================================================

export function Tarjeta({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  // SOMBRA SUAVE, no borde. Sobre un fondo con el tono de la marca una
  // tarjeta blanca sin relieve se lee como un recuadro pegado; con la
  // sombra se despega y la pantalla deja de parecer plana. Es tenue a
  // propósito: en un teléfono al sol, una sombra fuerte se ve sucia.
  return (
    <div
      className={`rounded-[18px] bg-surface p-4 ${className}`}
      style={{ boxShadow: "0 1px 2px rgb(18 48 47 / 0.04), 0 4px 12px rgb(18 48 47 / 0.06)" }}
    >
      {children}
    </div>
  );
}

export function Separador() {
  return <div className="h-px" style={{ background: "rgb(var(--color-separador))" }} />;
}

// =====================================================================
// LA FOTO DE LA MASCOTA
//
// Sin foto, el diseño muestra un círculo con un degradado y la huella
// —no un hueco gris—. El degradado se elige por el nombre, así que la
// misma mascota siempre tiene el mismo: dos mascotas sin foto se
// distinguen igual.
// =====================================================================

const DEGRADADOS = [
  "linear-gradient(135deg, #E9CFA4, #C99A5B)",
  "linear-gradient(135deg, #C9CFDA, #8E97A8)",
  "linear-gradient(135deg, #CDE3DC, #86B1A4)",
  "linear-gradient(135deg, #E6CFCF, #BE9494)",
];

function degradadoDe(nombre: string): string {
  let n = 0;
  for (let i = 0; i < nombre.length; i++) n = (n + nombre.charCodeAt(i)) % 997;
  return DEGRADADOS[n % DEGRADADOS.length];
}

/**
 * La foto, resuelta acá y no por quien la dibuja.
 *
 * Recibe la RUTA que devolvió la API (`/api/app-cliente/mi/...`), no una
 * URL lista: la foto se sirve con sesión y un `<img src>` no manda
 * cabeceras, así que hay que bajarla con `fetch` autenticado. Que eso
 * viva en este componente —y no en Inicio y en la ficha por separado—
 * es lo que evita que una de las dos pantallas se olvide y muestre la
 * imagen roto. Ver `fotoAutenticada.ts`.
 */
export function FotoDeMascota({
  nombre,
  ruta,
  slug,
  lado,
}: {
  nombre: string;
  ruta: string | null;
  slug: string;
  lado: number;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!ruta) {
      setUrl(null);
      return;
    }
    let vivo = true;
    void fotoLocal(slug, ruta).then((u) => {
      if (vivo) setUrl(u);
    });
    return () => {
      vivo = false;
    };
  }, [ruta, slug]);

  return (
    <div
      role="img"
      aria-label={`Foto de ${nombre}`}
      className="flex shrink-0 items-center justify-center overflow-hidden bg-cover bg-center"
      style={{
        width: lado,
        height: lado,
        borderRadius: lado / 2,
        background: url ? `#E8EFED url(${url}) center/cover no-repeat` : degradadoDe(nombre),
      }}
    >
      {!url && <IconoHuellaRellena tamano={Math.round(lado / 2)} className="text-white/90" />}
    </div>
  );
}

// =====================================================================
// LA BARRA INFERIOR DE CUATRO PESTAÑAS
//
// Las CUATRO van, aunque dos sean de otra fase: el diseño las define
// como la navegación de la app y una barra de dos pestañas que mañana
// tiene cuatro cambia el lugar de las que ya estaban.
//
// Las cuatro funcionan desde la fase 3. «Citas» estuvo apagada y
// visiblemente apagada durante las fases 1 y 2 —sin enlace, al 45 %—
// en vez de llevar a un «próximamente», que habría sido el contenido
// de relleno que el prompt de la fase 1 prohibía.
// =====================================================================

/**
 * La barra inferior, con la marca de la clínica.
 *
 * TRES COSAS LA HACEN DE LA CLÍNICA y no de Vetline: el borde
 * superior en el color de la marca, la píldora que marca la pestaña
 * activa y el ícono y el texto activos en `text-primary` —que no es
 * el primario: es el primario oscurecido hasta leerse sobre blanco,
 * calculado por `tema.ts`—.
 *
 * LA PÍLDORA NO ES DECORACIÓN. Con solo el color, una clínica cuyo
 * primario se parezca al gris del texto inactivo no tendría forma de
 * mostrar en qué pestaña está. La píldora se ve siempre, sea cual sea
 * el color.
 */
export function BarraInferior({ slug }: { slug: string }) {
  const base = `/c/${slug}`;

  const pestanas: Array<{ a: string; fin?: boolean; icono: React.ReactNode; texto: string }> = [
    { a: `${base}/inicio`, fin: true, icono: <IconoCasa />, texto: "Inicio" },
    { a: `${base}/mascotas`, icono: <IconoHuella />, texto: "Mascotas" },
    { a: `${base}/citas`, icono: <IconoCalendario />, texto: "Citas" },
    { a: `${base}/cuenta`, icono: <IconoPersona />, texto: "Cuenta" },
  ];

  return (
    <nav
      aria-label="Navegación"
      className="pie-seguro grid shrink-0 grid-cols-4 bg-surface px-2 pt-2"
      style={{ borderTop: "2px solid rgb(var(--color-primary))" }}
    >
      {pestanas.map((p) => (
        <NavLink key={p.a} to={p.a} end={p.fin} className="no-underline">
          {({ isActive }) => (
            <span
              className={[
                "flex flex-col items-center gap-1 rounded-[12px] py-1.5 text-[12px]",
                isActive ? "font-bold text-primary" : "font-semibold text-text-muted",
              ].join(" ")}
              style={
                isActive
                  ? { background: "rgb(var(--color-primary) / 0.12)" }
                  : undefined
              }
            >
              {p.icono}
              {p.texto}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
// =====================================================================
// EL MARCO DE UNA PANTALLA
// =====================================================================

/**
 * La columna de 430 px con la barra inferior abajo.
 *
 * `100dvh` y no `100vh`: en un teléfono, `vh` incluye la barra del
 * navegador que aparece y desaparece al hacer scroll, y con `100vh` la
 * barra inferior queda tapada justo cuando hace falta.
 */
export function Pantalla({
  slug,
  children,
  conBarra = true,
  conCinta = true,
  titulo,
  bajada,
  volverA,
  volver,
  derecha,
  icono,
  enCabecera,
  montado = false,
}: {
  slug: string;
  children: React.ReactNode;
  conBarra?: boolean;
  /** `false` en las pantallas que ponen su propia cinta (Inicio). */
  conCinta?: boolean;
  /** Con título, la cinta pasa a ser el ENCABEZADO de color de 140 px. */
  titulo?: string;
  bajada?: string | null;
  volverA?: string;
  /** Volver sin cambiar de ruta. Ver `EncabezadoDePantalla`. */
  volver?: () => void;
  derecha?: React.ReactNode;
  /** El ícono de la sección, en su círculo, al lado del título. */
  icono?: React.ReactNode;
  /** Lo que se monta sobre la franja (la foto de la mascota). */
  enCabecera?: React.ReactNode;
  /**
   * Sube el contenido 36 px DENTRO de la franja de color.
   *
   * ES OPCIONAL Y POR OMISIÓN NO, aunque se vea bonito: lo que sube no
   * es «la primera tarjeta» sino los primeros 36 px de lo que haya, y
   * en Citas eso era el rótulo «Próximas», que quedaba tapado por el
   * color. Lo usa la ficha de la mascota, que sí tiene algo pensado
   * para montarse ahí: su foto.
   */
  montado?: boolean;
}) {
  return (
    // `h-[100dvh]` Y NO `min-h-`. Con `min-h-` el contenedor crece con
    // el contenido, `main` nunca llega a desbordar y la barra inferior
    // —que es `shrink-0`, al final de la columna— se va al final del
    // DOCUMENTO: en Inicio quedaba cortada 47 px por debajo del borde
    // de la pantalla, y en Citas había que bajar dos pantallazos para
    // verla. Con el alto fijo, `main` es el único que desplaza y la
    // barra queda pegada abajo, que es lo que el diseño pide.
    <div className="col-telefono flex h-[100dvh] flex-col">
      {/* CON TÍTULO, EL ENCABEZADO DE COLOR; sin él, la cinta fina.
          Las dos salen del mismo degradado de la marca. Inicio pone la
          suya, alta y con el saludo, y por eso puede apagar las dos. */}
      {titulo ? (
        <EncabezadoDePantalla
          titulo={titulo}
          bajada={bajada}
          volverA={volverA}
          volver={volver}
          derecha={derecha}
          icono={icono}
        >
          {enCabecera}
        </EncabezadoDePantalla>
      ) : (
        conCinta && <div className="cinta-marca cinta-marca-fina" aria-hidden="true" />
      )}
      <main
        className={`min-h-0 flex-1 overflow-y-auto${
          titulo ? (montado ? " bajo-la-cabecera" : " pt-3.5") : ""
        }`}
      >
        {children}
      </main>
      {/* LA BARRA INFERIOR TAMBIÉN EN LAS INTERNAS. Sin ella, desde una
          pantalla de adentro la única salida era el botón de volver, y
          se perdía dónde se estaba parado. */}
      {conBarra && <BarraInferior slug={slug} />}
    </div>
  );
}

// =====================================================================
// EL ÍCONO DE UNA SECCIÓN
//
// Un círculo con el tono suave de la marca y el ícono adentro. Es lo
// que hace que una lista de seis secciones se lea de un vistazo en vez
// de como seis renglones de texto.
//
// El color sale del tema: `primary-suave` de fondo y `primary-texto`
// —que `tema.ts` calcula para que se lea sobre fondos claros, no el
// primario a secas— para el trazo.
// =====================================================================

export function IconoDeSeccion({
  children,
  tamano = 44,
}: {
  children: React.ReactNode;
  tamano?: number;
}) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: tamano,
        height: tamano,
        background: "rgb(var(--color-primary-suave))",
        color: "rgb(var(--color-primary-texto))",
      }}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

// =====================================================================
// EL ENCABEZADO DE COLOR DE UNA PANTALLA INTERNA
//
// Franja de 140 px con el degradado de la marca, el botón de volver y
// el título. Antes las internas tenían 6 px de color y después blanco:
// la app no se sentía de ninguna clínica en particular, que era el
// pedido.
//
// El título va en `sobre-primary`, que `tema.ts` elige entre blanco y
// casi negro según cuál se lea sobre el primario de esa clínica. Por
// eso funciona igual con una marca clara y con una oscura sin escribir
// un solo color acá.
// =====================================================================

export function EncabezadoDePantalla({
  titulo,
  bajada,
  volverA,
  volver,
  derecha,
  icono,
  children,
}: {
  titulo: string;
  bajada?: string | null;
  volverA?: string;
  /** Cuando volver no es ir a otra ruta sino soltar un estado de esta
      misma pantalla (la evolución de un analito, en Resultados). */
  volver?: () => void;
  /** Una acción a la derecha del título. */
  derecha?: React.ReactNode;
  /** El ícono de la sección. Va en el círculo de tono suave, que sobre
      el degradado de la marca se lee como una pastilla clara. */
  icono?: React.ReactNode;
  /** Lo que se monta sobre la franja: la foto de la mascota, por ejemplo. */
  children?: React.ReactNode;
}) {
  return (
    <div className="cinta-marca cabecera-marca relative flex flex-col">
      <div className="tope-seguro flex items-start gap-3 px-4">
        <BotonVolver a={volverA} alVolver={volver} />
        {/* EL ÍCONO VA PEGADO AL BOTÓN DE VOLVER, no del otro lado: las
            pantallas que ya tienen una acción a la derecha —Citas, con
            «Pedir cita»— quedaban con dos pastillas peleándose el borde
            en 390 px. Acá siempre se lee igual: volver, sección,
            título. */}
        {icono && <IconoDeSeccion tamano={40}>{icono}</IconoDeSeccion>}
        <div className="min-w-0 flex-1 pt-1.5">
          <h1
            className="truncate text-[20px] font-extrabold leading-tight"
            style={{ color: "rgb(var(--color-sobre-primary))" }}
          >
            {titulo}
          </h1>
          {bajada && (
            <p
              className="mt-0.5 truncate text-[13px] font-medium"
              style={{ color: "rgb(var(--color-sobre-primary) / 0.85)" }}
            >
              {bajada}
            </p>
          )}
        </div>
        {derecha}
      </div>
      {children}
    </div>
  );
}

/** El botón de volver del diseño: círculo blanco de 44 px. */
export function BotonVolver({ a, alVolver }: { a?: string; alVolver?: () => void }) {
  const navegar = useNavigate();
  return (
    <button
      type="button"
      aria-label="Volver"
      onClick={() => (alVolver ? alVolver() : a ? navegar(a) : navegar(-1))}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-text-primary"
    >
      <IconoVolver />
    </button>
  );
}

// =====================================================================
// EL BOTÓN PRINCIPAL
// =====================================================================

export function BotonPrincipal({
  children,
  onClick,
  type = "button",
  deshabilitado,
  cargando,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  deshabilitado?: boolean;
  cargando?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={deshabilitado || cargando}
      className="flex h-[54px] w-full items-center justify-center rounded-[14px] bg-primary text-[16px] font-bold text-sobre-primary disabled:opacity-50"
    >
      {cargando ? "Un momento…" : children}
    </button>
  );
}

// =====================================================================
// AVISOS
// =====================================================================

/** La tarjeta blanca con el ícono de información, del pie de la pantalla 1. */
export function AvisoInformativo({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-[14px] bg-surface px-4 py-3.5">
      <IconoInfo className="mt-px shrink-0 text-primary" />
      <span className="text-[13px] leading-relaxed text-text-tenue-fuerte">{children}</span>
    </div>
  );
}

export function AvisoDeError({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-[14px] px-4 py-3 text-[14px] font-semibold"
      style={{
        background: "rgb(var(--estado-alerta-fondo))",
        color: "rgb(var(--estado-alerta-texto))",
      }}
    >
      {children}
    </div>
  );
}

/**
 * «Sin conexión: datos de la última vez» — punto 7 del prompt, literal.
 *
 * Lleva CUÁNDO, y no solo que no hay conexión: «datos de la última vez»
 * sin decir de cuándo no le sirve a nadie para decidir si confiar en lo
 * que está leyendo.
 */
export function AvisoSinConexion({ cuando }: { cuando: string }) {
  return (
    <div
      className="flex items-center gap-2 rounded-[14px] px-4 py-2.5 text-[13px] font-semibold"
      style={{
        background: "rgb(var(--estado-neutro-fondo))",
        color: "rgb(var(--estado-neutro-texto))",
      }}
    >
      <IconoInfo tamano={16} />
      Sin conexión: datos de la última vez ({fechaYHoraCorta(cuando)}).
    </div>
  );
}

// =====================================================================
// FECHAS
//
// Las fechas de la API son `YYYY-MM-DD` (sin hora ni zona) y se formatean
// SIN pasar por `new Date(iso)`: `new Date("2026-12-04")` se interpreta
// como medianoche UTC y en América se corre un día. Es el mismo defecto
// que ya costó una corrección en los avisos de vacuna.
// =====================================================================

const MESES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "set",
  "oct",
  "nov",
  "dic",
];

/**
 * Un número de laboratorio, como lo leería una persona.
 *
 * DOS COSAS QUE ESTABAN MAL EN LA PANTALLA 10, y las dos se veían: el
 * valor llega como el `numeric` de Postgres pasado a texto, así que
 * arrastra la escala de la columna —«6.9000 M/µL», «312.0000 K/µL»— y
 * trae punto decimal, cuando el resto de la app usa coma («3,2 ml»,
 * «32,4 kg»). Los ceros de relleno le dan una precisión que el
 * laboratorio no midió.
 *
 * Lo que NO es un número se devuelve tal cual: un resultado puede ser
 * «Positivo» o «No se detecta», y eso no se formatea.
 */
export function numeroCorto(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  const n = typeof valor === "number" ? valor : Number(String(valor).trim());
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat("es-CR", { maximumFractionDigits: 4 }).format(n);
}

export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}`;
}

/** Para el aviso de sin conexión, que sí tiene hora porque es un instante. */
export function fechaYHoraCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** «Canino · Golden Retriever · Macho», sin separadores huérfanos. */
export function descripcionDe(partes: Array<string | null | undefined>): string {
  return partes.filter((p) => p && String(p).trim() !== "").join(" · ");
}

/** El sexo con mayúscula inicial, como en el diseño. */
export function conMayuscula(texto: string | null | undefined): string | null {
  if (!texto) return null;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** La campanita de Inicio. El punto sale de `notificaciones`, no de un contador propio. */
export function IconoCampana({ tamano = 22, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

/** El de compartir del sistema: tres puntos unidos. */
export function IconoCompartir({ tamano = 16, className }: PropsIcono) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}
