// =====================================================================
// EL MANUAL DE USUARIO, SERVIDO DESDE EL BACKEND
// =====================================================================
//
// `docs/manual/manual-de-usuario-vetline-clinic.html` es **un solo
// archivo de 13 MB**: el manual entero con sus capturas y sus fuentes
// adentro, sin pedirle nada a la red. Eso lo hace cómodo de abrir y
// pesado de servir, y esas dos cosas gobiernan este módulo.
//
// ---------------------------------------------------------------------
// POR QUÉ NO ESTÁ EN LA CARPETA PÚBLICA DEL FRONTEND
// ---------------------------------------------------------------------
//
// Porque ahí lo lee cualquiera. El manual cuenta cómo está armada la
// clínica por dentro —qué permiso hace falta para cada cosa, cómo se
// anula un comprobante, dónde se ven los controlados—, con capturas de
// pantallas reales. No es un secreto, pero tampoco es material para
// quien todavía no entró.
//
// Puesto en `frontend/public/` sería una dirección sin sesión, y la
// prueba del pedido —«sin sesión, 401, y la dirección copiada no abre
// nada»— sería imposible de cumplir.
//
// ---------------------------------------------------------------------
// LA CACHÉ: POR VERSIÓN, NO POR TIEMPO
// ---------------------------------------------------------------------
//
// El archivo solo cambia cuando se despliega uno nuevo, así que la
// versión es **el hash de su contenido**. Con eso:
//
//   · el navegador recibe un `ETag` y en las visitas siguientes manda
//     `If-None-Match`, que contesta 304 sin mover los 13 MB;
//   · el proceso lo lee del disco UNA VEZ y lo guarda en memoria, en
//     vez de leer trece megabytes en cada apertura.
//
// No se usa `max-age` largo: con un año de caché, el día que alguien
// despliegue un manual corregido el que ya lo abrió seguiría viendo el
// viejo sin forma de enterarse. `must-revalidate` cuesta una consulta
// barata y nunca miente.
// =====================================================================
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

/**
 * De dónde se lee.
 *
 * `docs/manual/` vive en la raíz del repositorio y el contexto de la
 * imagen del backend es `backend/`, así que el guion de despliegue lo
 * copia a `backend/docs-manual` antes de construir —el mismo camino
 * que ya hacía `docs-ayuda`—. En desarrollo esa ruta es un montaje.
 */
export function carpetaDelManual(): string {
  return process.env.MANUAL_DIR ?? "/app/docs-manual";
}

const ARCHIVO = "manual-de-usuario-vetline-clinic.html";

export interface ManualPublicado {
  html: Buffer;
  /** El hash del contenido: cambia solo cuando cambia el manual. */
  version: string;
  bytes: number;
}

let enMemoria: ManualPublicado | null = null;

/**
 * El manual, listo para mandar.
 *
 * Devuelve `null` cuando el archivo no está. **No es una excepción:**
 * un despliegue sin manual tiene que contestar «todavía no está
 * publicado» y seguir funcionando, no caerse.
 */
export function manualPublicado(): ManualPublicado | null {
  if (enMemoria) return enMemoria;
  const ruta = path.join(carpetaDelManual(), ARCHIVO);
  let html: Buffer;
  try {
    html = fs.readFileSync(ruta);
  } catch {
    return null;
  }
  enMemoria = {
    html,
    version: createHash("sha256").update(html).digest("hex").slice(0, 16),
    bytes: html.length,
  };
  return enMemoria;
}

/** Para las pruebas, y para cuando se reemplace el archivo sin reiniciar. */
export function olvidarManual(): void {
  enMemoria = null;
}
