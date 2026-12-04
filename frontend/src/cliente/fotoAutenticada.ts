import { tokenGuardado, urlDeApi } from "./apiCliente";

// ---------------------------------------------------------------------
// LA FOTO DE UNA MASCOTA SE PIDE CON LA SESIÓN, Y UN `<img src>` NO
// MANDA CABECERAS.
//
// Ese es todo el problema. Las dos salidas eran:
//
//   1. aceptar el token como parámetro en la URL de la foto. Funciona y
//      es una línea, pero mete un token de 30 días en el historial del
//      navegador, en el `Referer` de cualquier recurso de esa página y
//      en el registro de cualquier proxy del camino. Para la foto de un
//      perro no vale la pena;
//   2. bajar la imagen con `fetch` autenticado y dárselas a `<img>` como
//      un objeto local. Es lo que hace este módulo.
//
// EL COSTO ES CERO EN LA PRÁCTICA, y conviene decir por qué: el endpoint
// responde con `Cache-Control: private, max-age=86400`, así que la
// segunda vez `fetch` sirve de la caché del navegador sin tocar la red.
// Y acá arriba hay además una caché en memoria por URL, para que abrir
// Inicio y después la ficha de la misma mascota no haga dos pedidos.
//
// LAS URLS LOCALES NO SE REVOCAN AL DESMONTAR. `URL.revokeObjectURL` en
// la limpieza del efecto parecía lo correcto y rompía el caso normal:
// volver de la ficha a Inicio desmonta una tarjeta y monta otra con la
// MISMA url cacheada, y revocarla dejaba la imagen roto en la segunda.
// Se revocan al cerrar sesión, que es cuando dejan de servir.
// ---------------------------------------------------------------------

const enMemoria = new Map<string, string>();
const enVuelo = new Map<string, Promise<string | null>>();

export async function fotoLocal(slug: string, ruta: string): Promise<string | null> {
  const yaEsta = enMemoria.get(ruta);
  if (yaEsta) return yaEsta;

  // Dos tarjetas con la misma foto montándose a la vez no hacen dos
  // pedidos: la segunda espera el de la primera.
  const enCurso = enVuelo.get(ruta);
  if (enCurso) return enCurso;

  const promesa = (async () => {
    const token = tokenGuardado(slug);
    if (!token) return null;
    try {
      const r = await fetch(urlDeApi(ruta), { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return null;
      const url = URL.createObjectURL(await r.blob());
      enMemoria.set(ruta, url);
      return url;
    } catch {
      // Sin conexión no hay foto; la tarjeta cae al círculo con la
      // huella, que es lo que el diseño muestra cuando no hay foto.
      return null;
    } finally {
      enVuelo.delete(ruta);
    }
  })();

  enVuelo.set(ruta, promesa);
  return promesa;
}

/** Al cerrar sesión no queda ninguna imagen en memoria. */
export function olvidarFotos(): void {
  for (const url of enMemoria.values()) URL.revokeObjectURL(url);
  enMemoria.clear();
}
