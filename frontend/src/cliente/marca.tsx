import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { MarcaDeLaClinica, TemaCalculado, apiCliente, leerGuardado, guardar } from "./apiCliente";

// ---------------------------------------------------------------------
// LA MARCA DE LA CLÍNICA, Y LO QUE LA CONVIERTE EN UNA APP INSTALABLE.
//
// Tres cosas pasan acá, y las tres tienen que pasar antes de que el
// cliente vea la primera pantalla:
//
//   1. el color de la clínica se escribe como variables CSS. El cálculo
//      —contraste, derivados, el primario usado como texto— lo hizo el
//      backend con `tema.ts`, que es el MISMO módulo que usa la app de
//      la clínica. Acá no se calcula nada: se escribe;
//   2. el manifiesto se apunta al del backend, que lleva el nombre y el
//      color de ESA clínica. El de `vite.config.ts` dice «Vetline Ai»
//      con el azul de la plataforma: correcto para el personal,
//      equivocado para el cliente;
//   3. el título de la pestaña y el nombre de iOS pasan a ser el de la
//      clínica. En iPhone, `apple-mobile-web-app-title` es lo que queda
//      escrito debajo del ícono en la pantalla de inicio.
// ---------------------------------------------------------------------

interface ContextoMarca {
  slug: string;
  nombre: string;
  telefono: string | null;
  logoUrl: string | null;
  minutosDelCodigo: number;
}

const Contexto = createContext<ContextoMarca | null>(null);

export function useMarca(): ContextoMarca {
  const c = useContext(Contexto);
  if (!c) throw new Error("useMarca() fuera de <ProveedorDeMarca>.");
  return c;
}

/** El hex `#RRGGBB` como «R G B», que es lo que Tailwind necesita. */
function aRgb(hex: string): string {
  const limpio = hex.replace("#", "");
  const n = parseInt(limpio.length === 3 ? limpio.replace(/./g, "$&$&") : limpio, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/**
 * Escribe el tema de la clínica como variables CSS.
 *
 * EN `body.app-cliente`, NO EN `<html>`. Esto es un defecto real que
 * se encontró recién al poner la cinta de color: `cliente.css` declara
 * la paleta en `.app-cliente`, que es el `<body>`. Las propiedades
 * personalizadas se heredan, pero una declaración EN EL PROPIO
 * ELEMENTO le gana a lo heredado, sin importar la especificidad del
 * selector ni que lo de arriba sea un estilo en línea. Así que escribir
 * en `<html>` —que es lo que esto hacía— no cambiaba absolutamente
 * nada: la app del cliente se veía con el teal del diseño en TODAS las
 * clínicas, y el color configurado solo se notaba en los pocos lugares
 * que lo leen por su cuenta.
 *
 * El síntoma era el pedido de Miguel («le faltan detalles que la hagan
 * sentir propia de cada clínica»). La causa era una línea.
 */
function aplicarTema(tema: TemaCalculado): void {
  const raiz = document.body.classList.contains("app-cliente")
    ? document.body
    : document.documentElement;
  const pares: Array<[string, string]> = [
    ["--color-primary", tema.primario],
    ["--color-primary-hover", tema.primarioHover],
    ["--color-primary-suave", tema.primarioSuave],
    ["--color-primary-oscuro", tema.primarioOscuro],
    ["--color-primary-borde", tema.primarioBorde],
    ["--color-sobre-primary", tema.sobrePrimario],
    ["--color-primary-texto", tema.primarioTexto],
  ];
  for (const [nombre, valor] of pares) raiz.style.setProperty(nombre, aRgb(valor));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", tema.primario);
}

function aplicarManifiesto(slug: string, nombre: string): void {
  const anterior = document.querySelector('link[rel="manifest"]');
  if (anterior) anterior.remove();
  const enlace = document.createElement("link");
  enlace.rel = "manifest";
  enlace.href = `/api/app-cliente/publico/clinica/${encodeURIComponent(slug)}/manifest.webmanifest`;
  document.head.appendChild(enlace);

  // EL ÍCONO DE iOS. Safari no lee el manifiesto para «Agregar a
  // inicio»: toma `apple-touch-icon` del documento. Si no se reemplaza,
  // el cliente instala la app de su veterinaria con el ícono de Vetline.
  const icono = document.querySelector('link[rel="apple-touch-icon"]');
  if (icono) {
    // 180 px ES EL TAMAÑO QUE SAFARI PIDE para `apple-touch-icon`.
    // Antes apuntaba a `/icono.png`, que ahora son 512: el teléfono lo
    // reduce igual, pero bajar 512 px para mostrar 180 es tráfico que
    // el cliente paga por nada.
    icono.setAttribute(
      "href",
      `/api/app-cliente/publico/clinica/${encodeURIComponent(slug)}/icono-180.png`
    );
  }

  document.title = nombre;
  const titulo = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (titulo) titulo.setAttribute("content", nombre.slice(0, 20));
}

export type EstadoDeMarca =
  | { cargando: true }
  | { cargando: false; existe: false; sinConexion?: boolean }
  | { cargando: false; existe: true; marca: ContextoMarca };

/**
 * Resuelve la marca de la clínica a partir del slug de la URL.
 *
 * SE GUARDA EN EL TELÉFONO porque es lo primero que hace falta y es lo
 * último que cambia: sin conexión, la pantalla de entrada tiene que
 * poder decir el nombre de la clínica en vez de un error. No es un dato
 * del cliente —es el nombre y el color de un comercio—, así que
 * guardarlo no expone nada.
 */
export function useMarcaDeLaClinica(slug: string | undefined): EstadoDeMarca {
  const [estado, setEstado] = useState<EstadoDeMarca>({ cargando: true });

  useEffect(() => {
    if (!slug) {
      setEstado({ cargando: false, existe: false });
      return;
    }
    let vivo = true;

    const usar = (m: Extract<MarcaDeLaClinica, { existe: true }>) => {
      if (!vivo) return;
      aplicarTema(m.tema);
      aplicarManifiesto(m.slug, m.nombre);
      setEstado({
        cargando: false,
        existe: true,
        marca: {
          slug: m.slug,
          nombre: m.nombre,
          telefono: m.telefono,
          logoUrl: m.logoUrl,
          minutosDelCodigo: m.minutosDelCodigo,
        },
      });
    };

    // Lo guardado primero, para que la pantalla aparezca con el color de
    // la clínica y no con el teal por omisión. Es el mismo criterio que
    // el script de arranque de `index.html`: evitar el destello.
    const guardadoPrevio = leerGuardado<Extract<MarcaDeLaClinica, { existe: true }>>(slug, "marca");
    if (guardadoPrevio) usar(guardadoPrevio.datos);

    apiCliente
      .marca(slug)
      .then((m) => {
        if (!vivo) return;
        if (!m.existe) {
          setEstado({ cargando: false, existe: false });
          return;
        }
        guardar(slug, "marca", m);
        usar(m);
      })
      .catch(() => {
        // NO ES LO MISMO «esta clínica no tiene app» QUE «no pude
        // preguntar».
        //
        // Hasta acá los dos casos terminaban en la misma pantalla, y el
        // 2026-12-04 costó media hora de demo: el teléfono no alcanzaba
        // al servidor y la app decía que la clínica no tenía app. Quien
        // lo leyó fue a revisar módulos y slugs, que estaban bien.
        //
        // Sin nada guardado no se puede ni decir de qué clínica se
        // trata, así que la pantalla sigue siendo la misma; lo que
        // cambia es que ahora dice CUÁL de las dos cosas pasó.
        if (vivo && !guardadoPrevio) {
          setEstado({ cargando: false, existe: false, sinConexion: true });
        }
      });

    return () => {
      vivo = false;
    };
  }, [slug]);

  return estado;
}

export function ProveedorDeMarca({
  marca,
  children,
}: {
  marca: ContextoMarca;
  children: React.ReactNode;
}) {
  const valor = useMemo(() => marca, [marca]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
