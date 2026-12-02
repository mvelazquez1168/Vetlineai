import { useEffect } from "react";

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
  pestana?: string | null;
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
  const { ruta, pestana, seccion, desde, hasta, titulo } = c;
  const tipo = c.entidad?.tipo ?? null;
  const id = c.entidad?.id ?? null;
  useEffect(() => {
    publicarContextoDePantalla({
      ruta,
      pestana,
      seccion,
      desde,
      hasta,
      titulo,
      entidad: tipo && id ? { tipo, id } : null,
    });
    return () => publicarContextoDePantalla(null);
  }, [ruta, pestana, seccion, desde, hasta, titulo, tipo, id]);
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
  return partes.length > 0 ? partes.join(" · ") : (c.ruta ?? null);
}
