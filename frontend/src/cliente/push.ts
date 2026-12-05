import { apiCliente } from "./apiCliente";

// ---------------------------------------------------------------------
// EL PUSH, DEL LADO DEL NAVEGADOR — fase 4, punto 2.
//
// ---------------------------------------------------------------------
// EN iPHONE SOLO FUNCIONA CON LA APP INSTALADA
// ---------------------------------------------------------------------
//
// Safari expone `Notification` y `PushManager` únicamente cuando la
// página corre como app instalada en la pantalla de inicio. En el
// navegador normal `window.Notification` no existe, y por eso el estado
// `no_soportado` no es un error: es la respuesta correcta, y la pantalla
// la convierte en la instrucción de instalar la app.
//
// ---------------------------------------------------------------------
// LA BAJA ES DEL ENDPOINT, NO DEL CLIENTE
// ---------------------------------------------------------------------
//
// Al cerrar sesión se da de baja ESTE dispositivo y no todos: el mismo
// cliente puede tener la app en el teléfono y en la tableta, y cerrar
// sesión en uno no es querer quedarse sin avisos en el otro.
// ---------------------------------------------------------------------

export type EstadoDelPush = "no_soportado" | "sin_pedir" | "rechazado" | "activo";

export function estadoDelPush(): EstadoDelPush {
  if (typeof window === "undefined") return "no_soportado";
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "no_soportado";
  }
  if (Notification.permission === "granted") return "activo";
  if (Notification.permission === "denied") return "rechazado";
  return "sin_pedir";
}

/**
 * De la clave VAPID en base64url a los bytes que pide el navegador.
 *
 * `ArrayBuffer` Y NO `Uint8Array` COMO TIPO DE SALIDA: con `lib.dom`
 * reciente, `Uint8Array<ArrayBufferLike>` no encaja en `BufferSource`
 * porque podría estar respaldado por un `SharedArrayBuffer`. Devolver
 * el `.buffer` —que acá es siempre un `ArrayBuffer` recién creado—
 * evita el casteo y dice la verdad.
 */
function aBytes(base64url: string): ArrayBuffer {
  const relleno = "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + relleno).replace(/-/g, "+").replace(/_/g, "/");
  const crudo = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(crudo.length));
  for (let i = 0; i < crudo.length; i += 1) bytes[i] = crudo.charCodeAt(i);
  return bytes.buffer as ArrayBuffer;
}

function clavesDe(s: PushSubscription): { p256dh: string; auth: string } | null {
  const json = s.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!p256dh || !auth) return null;
  return { p256dh, auth };
}

export async function pedirPush(
  slug: string
): Promise<{ estado: EstadoDelPush; error?: string }> {
  if (estadoDelPush() === "no_soportado") return { estado: "no_soportado" };

  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") {
    return {
      estado: permiso === "denied" ? "rechazado" : "sin_pedir",
      error: permiso === "denied" ? undefined : "No se activaron los avisos.",
    };
  }

  try {
    const registro = await navigator.serviceWorker.ready;
    const { clave } = await apiCliente.clavePush(slug);

    // SI YA HABÍA UNA SUSCRIPCIÓN SE REUSA. Pedir otra con la misma
    // clave devuelve la misma, pero si la clave cambió el navegador
    // tira: en ese caso hay que soltar la vieja primero.
    let suscripcion = await registro.pushManager.getSubscription();
    if (!suscripcion) {
      suscripcion = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: aBytes(clave),
      });
    }

    const claves = clavesDe(suscripcion);
    if (!claves) return { estado: "activo", error: "El navegador no entregó las claves." };

    await apiCliente.registrarPush(slug, { endpoint: suscripcion.endpoint, ...claves });
    return { estado: "activo" };
  } catch (err) {
    return {
      estado: "activo",
      error: err instanceof Error ? err.message : "No se pudo registrar el dispositivo.",
    };
  }
}

/** Al cerrar sesión. Nunca tira: cerrar sesión no puede fallar por esto. */
export async function olvidarPush(slug: string): Promise<void> {
  try {
    if (!("serviceWorker" in navigator)) return;
    const registro = await navigator.serviceWorker.getRegistration();
    const suscripcion = await registro?.pushManager.getSubscription();
    if (!suscripcion) return;
    await apiCliente.darDeBajaPush(slug, suscripcion.endpoint).catch(() => undefined);
    await suscripcion.unsubscribe().catch(() => undefined);
  } catch {
    // Nada que hacer: el dispositivo se apaga solo a los tres fallos.
  }
}
