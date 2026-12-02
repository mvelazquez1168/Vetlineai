import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

// ---------------------------------------------------------------------
// DÓNDE ESTÁ PARADA LA PERSONA — 16b, §1.
//
// El asesor necesita saber sobre qué está la pantalla: la ruta, la
// pestaña, la sección, el período que la pantalla tiene puesto y lo que
// está seleccionado. Con eso elige qué datos traer y, sobre todo,
// contesta con LAS MISMAS CIFRAS que la persona está mirando. Un asesor
// que contesta con otro período queda contradiciendo a la pantalla, y el
// que pierde es el asesor.
//
// ---------------------------------------------------------------------
// POR QUÉ UN REGISTRO DE MÓDULO Y NO UN CONTEXTO DE REACT
// ---------------------------------------------------------------------
//
// El panel del asesor NO es hijo de las pantallas: vive en
// `PaletaComandos`, montado en `main.tsx` al lado del árbol de rutas.
// Para que un contexto de React llegara a los dos habría que envolver
// `main.tsx` y, cada vez que una pantalla cambiara su período, se
// volvería a dibujar el panel —que casi siempre está cerrado—.
//
// Es la misma razón por la que abrir el chat y abrir el asesor son
// eventos de la ventana y no un estado compartido: el que publica no
// conoce al que lee, y el que lee no tiene por qué estar montado.
//
// LO QUE SE GUARDA ES LO QUE LA PANTALLA MONTADA DECLARÓ, y se borra al
// desmontarse. No hay dos pantallas montadas a la vez, así que no hay
// ambigüedad; y si alguna se olvidara de limpiar, el panel compara la
// ruta con la actual antes de usar el contexto.
// ---------------------------------------------------------------------

export interface ContextoPantalla {
  /** La ruta del frontend. La pone el gancho, no la pantalla. */
  ruta?: string | null;
  /** El nombre de la pestana TAL COMO LO VE LA PERSONA: «Tendencia». */
  pestana?: string | null;
  /** La clave del `?tab=`: `tendencia`. Es la que se compara. */
  pestanaClave?: string | null;
  seccion?: string | null;
  /** El período que la pantalla tiene puesto. */
  desde?: string | null;
  hasta?: string | null;
  /** Lo que está seleccionado: un producto, un servicio, un cliente. */
  entidad?: { tipo: string; id: string } | null;
  /** Para la ficha del §8: «Finanzas › Rentabilidad · Matriz · nov 2026». */
  titulo?: string | null;
}

let actual: ContextoPantalla | null = null;

export function publicarContextoDePantalla(c: ContextoPantalla | null): void {
  actual = c;
}

export function contextoDePantalla(): ContextoPantalla | null {
  return actual;
}

/**
 * La pantalla declara dónde está, mientras esté montada.
 *
 * Las dependencias son los valores, no el objeto: `{...}` es nuevo en
 * cada render y un `useEffect` que dependa del objeto se dispararía
 * siempre.
 */
export function useContextoDePantalla(c: ContextoPantalla): void {
  const { ruta, pestana, pestanaClave, seccion, desde, hasta, titulo } = c;
  const tipo = c.entidad?.tipo ?? null;
  const id = c.entidad?.id ?? null;
  useEffect(() => {
    publicarContextoDePantalla({
      ruta,
      pestana,
      pestanaClave,
      seccion,
      desde,
      hasta,
      titulo,
      entidad: tipo && id ? { tipo, id } : null,
    });
    return () => publicarContextoDePantalla(null);
  }, [ruta, pestana, pestanaClave, seccion, desde, hasta, titulo, tipo, id]);
}

/**
 * La versión corta para una pantalla con pestañas, que son casi todas
 * las de gestión.
 *
 * Lee la pestaña activa de la URL —donde la guarda `Tabs`— y arma las
 * tres cosas de una vez: la clave para comparar, el nombre para mostrar
 * y el título completo. Existe para que las ocho pantallas no copien la
 * misma lógica ocho veces y se separen.
 *
 * LAS PESTAÑAS SE PASAN, no se adivinan: es la MISMA lista que dibuja
 * las pestañas, así que el nombre que ve la persona en la ficha del
 * asesor es exactamente el que está leyendo arriba del contenido.
 */
export function useContextoDeTabs(d: {
  /** «Reportes › Ventas y estacionalidad». */
  nombre: string;
  pestanas: ReadonlyArray<{ clave: string; etiqueta: string }>;
  /** La que se muestra cuando la URL no trae `?tab=`. */
  porDefecto?: string;
  /** El período que la pantalla tiene puesto, si lo tiene. */
  desde?: string | null;
  hasta?: string | null;
}): void {
  const [parametros] = useSearchParams();
  const ubicacion = useLocation();
  const clave = parametros.get("tab") ?? d.porDefecto ?? d.pestanas[0]?.clave ?? null;
  const etiqueta = d.pestanas.find((p) => p.clave === clave)?.etiqueta ?? null;
  useContextoDePantalla({
    ruta: ubicacion.pathname,
    pestana: etiqueta,
    pestanaClave: clave,
    desde: d.desde ?? null,
    hasta: d.hasta ?? null,
    titulo: etiqueta ? `${d.nombre} › ${etiqueta}` : d.nombre,
  });
}

/**
 * Cómo se lee el contexto en la ficha del panel (§8).
 *
 * «Finanzas › Rentabilidad · Matriz · 1 nov – 30 nov». Si la pantalla
 * declaró su propio título, gana el suyo.
 */
export function rotuloDelContexto(c: ContextoPantalla | null): string | null {
  if (!c) return null;
  if (c.titulo) return c.titulo;
  const partes = [c.pestana, c.seccion].filter(Boolean) as string[];
  if (c.desde && c.hasta) partes.push(`${c.desde} – ${c.hasta}`);
  // NUNCA LA RUTA CRUDA (urgente del 2026-12-01, punto 1). El aviso
  // decia «Sobre: /reportes/ventas-estacionalidad»: una direccion no le
  // dice nada a nadie, y encima sin la pestana daba a entender que el
  // asesor no sabia donde estaba la persona. Sin un nombre legible, no
  // hay ficha: la pantalla que quiera la ficha publica su titulo.
  return partes.length > 0 ? partes.join(" · ") : null;
}
