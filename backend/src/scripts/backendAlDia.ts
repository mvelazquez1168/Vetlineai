import { readdirSync, statSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// ¿EL BACKEND QUE RESPONDE ESTÁ CORRIENDO EL CÓDIGO DE AHORA?
//
// POR QUÉ EXISTE, y es un defecto de ambiente que costó caro tres veces:
// en Windows con Docker, los eventos del sistema de archivos del host no
// siempre cruzan el montaje, así que `ts-node-dev` no se entera de que
// un archivo cambió y el servidor sigue sirviendo la versión anterior.
//
// El 2026-12-01 eso terminó en un defecto reportado desde el navegador:
// el panel del asesor recibía un cuerpo sin un campo que el código nuevo
// sí manda, y se quedaba mudo. Dos horas de diagnóstico para una causa
// que no estaba en el código.
//
// EL WATCHER YA ESTÁ ARREGLADO —`--poll` en el script `dev`—, pero un
// arreglo que depende de que nadie vuelva a romperlo no es una garantía.
// Esto es la garantía: cualquier prueba que hable por HTTP con el
// backend puede preguntar primero si el proceso es más nuevo que el
// código, y **decirlo** en vez de entregar un resultado falso.
// ---------------------------------------------------------------------

const RAIZ = join(__dirname, "..");

/** El archivo `.ts` modificado más recientemente, sin los compilados. */
function masNuevo(dir: string): { ruta: string; ms: number } {
  let mejor = { ruta: "", ms: 0 };
  for (const entrada of readdirSync(dir)) {
    if (entrada === "node_modules" || entrada === "dist") continue;
    const ruta = join(dir, entrada);
    const st = statSync(ruta);
    if (st.isDirectory()) {
      const hijo = masNuevo(ruta);
      if (hijo.ms > mejor.ms) mejor = hijo;
    } else if (entrada.endsWith(".ts") && st.mtimeMs > mejor.ms) {
      mejor = { ruta, ms: st.mtimeMs };
    }
  }
  return mejor;
}

export interface EstadoDelBackend {
  alDia: boolean;
  arrancadoEn: string | null;
  archivoMasNuevo: string;
  mensaje: string;
}

export async function estadoDelBackend(
  api = "http://localhost:4000/api"
): Promise<EstadoDelBackend> {
  const nuevo = masNuevo(RAIZ);
  const relativo = nuevo.ruta.slice(RAIZ.length + 1).replace(/\\/g, "/");
  let arrancadoEn: string | null = null;
  try {
    const r = await fetch(`${api}/health`);
    arrancadoEn = ((await r.json()) as { arrancadoEn?: string }).arrancadoEn ?? null;
  } catch {
    return {
      alDia: false,
      arrancadoEn: null,
      archivoMasNuevo: relativo,
      mensaje: "El backend no responde en " + api,
    };
  }
  if (!arrancadoEn) {
    return {
      alDia: false,
      arrancadoEn: null,
      archivoMasNuevo: relativo,
      mensaje:
        "El backend no dice desde cuándo corre. Es un backend anterior a este chequeo: " +
        "reinicielo con `docker compose restart backend`.",
    };
  }
  // MEDIO MINUTO DE GRACIA: entre que el archivo se guarda y que el
  // proceso termina de levantar pasan unos segundos, y compararlos al
  // milisegundo daría una falsa alarma en cada reinicio.
  const alDia = new Date(arrancadoEn).getTime() + 30_000 >= nuevo.ms;
  return {
    alDia,
    arrancadoEn,
    archivoMasNuevo: relativo,
    mensaje: alDia
      ? `El backend corre código de ${arrancadoEn}.`
      : `EL BACKEND ESTÁ VIEJO: arrancó el ${arrancadoEn} y ${relativo} cambió después ` +
        `(${new Date(nuevo.ms).toISOString()}).\n` +
        "Reinicielo con `docker compose restart backend` y repita la prueba.",
  };
}

/** Corta la prueba si el backend no corre el código de ahora. */
export async function exigirBackendAlDia(api?: string): Promise<void> {
  const e = await estadoDelBackend(api);
  if (!e.alDia) {
    console.error(`\n[FALLO] ${e.mensaje}\n`);
    process.exit(1);
  }
  console.log(`[OK] ${e.mensaje}`);
}
