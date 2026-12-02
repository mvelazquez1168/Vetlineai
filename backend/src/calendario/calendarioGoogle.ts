import { config } from "../config";
import {
  CambiosDelCalendario,
  CanalDeAvisos,
  ConexionDeCalendario,
  ErrorDeCalendario,
  EventoAEscribir,
  EventoExterno,
  ProveedorCalendario,
  huellaDelEvento,
} from "./proveedorCalendario";

// ---------------------------------------------------------------------
// GOOGLE CALENDAR, de verdad (prompt 05, §3 y §4).
//
// Con `fetch` contra la API REST y nada más: **no se suma la biblioteca
// `googleapis`**. Son tres endpoints y el flujo OAuth; la biblioteca
// pesa decenas de megabytes, arrastra su propio sistema de autenticación
// y ya tenemos el patrón de hablar HTTP a mano con Hacienda y con
// Tilopay. Una dependencia menos es una dependencia menos que actualizar
// por un CVE.
//
// LOS PERMISOS QUE SE PIDEN SON LOS MÍNIMOS:
//
//   · `calendar.events` — crear, mover y borrar eventos en el calendario
//     que el médico elija, y leer los eventos para la disponibilidad. Es
//     el permiso que hace el trabajo.
//   · `calendar.calendarlist.readonly` — la lista de calendarios de la
//     cuenta, nada más, para que el médico elija uno.
//   · `openid email` — saber qué cuenta se conectó, para mostrarla.
//
// NO se pide `calendar` completo (que incluye crear y borrar
// calendarios), ni `calendar.settings`, ni acceso a Gmail o Contactos.
// Los dos primeros son permisos SENSIBLES: Google exige verificar la
// aplicación antes de que una cuenta fuera del proyecto pueda otorgarlos.
// Los pasos están en el informe del 05.
//
// NADA DE ESTO CORRE DENTRO DE UNA TRANSACCIÓN: las llamadas salen desde
// el job de la cola y desde las rutas de conexión, nunca desde la
// transacción de una cita. Ver `encolarCalendario` en `agenda/citas.ts`.
// ---------------------------------------------------------------------

const AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOCAR = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";

const PERMISOS = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "openid",
  "email",
].join(" ");

/** La propiedad privada con la que marcamos nuestros eventos. */
const MARCA_CITA = "vetlineCitaId";

function credenciales(): { id: string; secreto: string } {
  if (!config.googleClientId || !config.googleClientSecret) {
    throw new ErrorDeCalendario(
      "Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET. Sin esas credenciales nadie puede conectar su Google Calendar; el resto del sistema funciona igual.",
      false
    );
  }
  return { id: config.googleClientId, secreto: config.googleClientSecret };
}

/**
 * Una llamada a la API, con el error traducido a algo accionable.
 *
 * Los tres casos que se distinguen y por qué:
 *   · **401/403 con `invalid_grant`**: el médico revocó el acceso desde
 *     su cuenta de Google. No es reintentable: hay que pedirle que
 *     reconecte, y eso tiene que llegar a la pantalla.
 *   · **410 Gone**: el token de sincronización caducó. No es un error:
 *     hay que recargar la ventana completa.
 *   · **429 y 5xx**: reintentable.
 */
async function llamar(
  conexion: ConexionDeCalendario,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown; query?: Record<string, string | undefined> } = {}
): Promise<{ estado: number; datos: any }> {
  if (!conexion.tokenAcceso) {
    throw new ErrorDeCalendario("La conexión no tiene token de acceso.", false, true);
  }
  const url = new URL(`${API}${ruta}`);
  for (const [k, v] of Object.entries(opciones.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, v);
  }
  let r: Response;
  try {
    r = await fetch(url, {
      method: opciones.metodo ?? "GET",
      headers: {
        Authorization: `Bearer ${conexion.tokenAcceso}`,
        ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
      },
      body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    // Red caída o timeout: SIEMPRE reintentable. Es el caso que el §4
    // nombra: «si Google no responde, la cita en Vetline queda igual».
    throw new ErrorDeCalendario(
      `No se pudo hablar con Google Calendar: ${e instanceof Error ? e.message : String(e)}`,
      true
    );
  }
  const texto = await r.text();
  const datos = texto ? (() => { try { return JSON.parse(texto); } catch { return { texto }; } })() : null;
  if (r.status === 410) return { estado: 410, datos };
  // 409 es «ese id ya existe». Lo devuelve `crearEvento` con el id
  // propuesto, y significa que el evento ya está: no es una falla.
  if (r.status === 409) return { estado: 409, datos };
  if (r.status === 401 || r.status === 403) {
    const motivo = datos?.error?.errors?.[0]?.reason ?? datos?.error ?? "";
    const perdido = String(motivo).includes("invalid") || r.status === 401;
    throw new ErrorDeCalendario(
      `Google rechazó la llamada (${r.status}): ${JSON.stringify(datos?.error ?? datos).slice(0, 300)}`,
      !perdido,
      perdido
    );
  }
  if (r.status === 429 || r.status >= 500) {
    throw new ErrorDeCalendario(`Google respondió ${r.status}. Se reintenta.`, true);
  }
  if (!r.ok && r.status !== 404) {
    throw new ErrorDeCalendario(
      `Google respondió ${r.status}: ${JSON.stringify(datos?.error ?? datos).slice(0, 300)}`,
      false
    );
  }
  return { estado: r.status, datos };
}

function cuerpoDelEvento(evento: EventoAEscribir): Record<string, unknown> {
  return {
    // EL ID LO PONEMOS NOSOTROS, derivado de la cita. Es la clave de
    // idempotencia: si el envío se corta después de crear el evento, el
    // reintento recibe un 409 en vez de crear un segundo evento.
    id: evento.idPropuesto,
    summary: evento.titulo,
    description: evento.descripcion,
    start: { dateTime: evento.desde.toISOString() },
    end: { dateTime: evento.hasta.toISOString() },
    source: { title: "Vetline", url: evento.enlace },
    // La marca que permite reconocer el evento como nuestro cuando
    // vuelve en un cambio entrante. Es privada: no se ve en el evento.
    extendedProperties: { private: { [MARCA_CITA]: evento.citaId } },
    // NO se invita al cliente ni al médico: las invitaciones mandan
    // correos desde Google, y los avisos al cliente los manda Vetline
    // con su plantilla y su consentimiento. Dos sistemas avisando lo
    // mismo es un cliente recibiendo dos correos distintos.
    attendees: [],
    reminders: { useDefault: true },
  };
}

function aEventoExterno(e: any): EventoExterno {
  const citaId = e?.extendedProperties?.private?.[MARCA_CITA] ?? null;
  const desde = e?.start?.dateTime ?? e?.start?.date ?? null;
  const hasta = e?.end?.dateTime ?? e?.end?.date ?? null;
  return {
    eventoId: String(e?.id ?? ""),
    citaId,
    titulo: e?.summary ?? null,
    desde: desde ? new Date(desde) : null,
    hasta: hasta ? new Date(hasta) : null,
    todoElDia: Boolean(e?.start?.date),
    transparente: e?.transparency === "transparent",
    cancelado: e?.status === "cancelled",
  };
}

export const calendarioGoogle: ProveedorCalendario = {
  nombre: "google",

  disponible() {
    if (!config.googleClientId || !config.googleClientSecret) {
      return { ok: false, falta: "GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET" };
    }
    return { ok: true };
  },

  urlDeAutorizacion(estado, urlRetorno) {
    const { id } = credenciales();
    const u = new URL(AUTORIZAR);
    u.searchParams.set("client_id", id);
    u.searchParams.set("redirect_uri", urlRetorno);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", PERMISOS);
    // `offline` para recibir el token de refresco, y `consent` para que
    // lo vuelva a dar si el médico ya había autorizado: sin refresco, la
    // sincronización muere a la hora y nadie sabe por qué.
    u.searchParams.set("access_type", "offline");
    u.searchParams.set("prompt", "consent");
    u.searchParams.set("include_granted_scopes", "true");
    u.searchParams.set("state", estado);
    return u.toString();
  },

  async canjearCodigo(codigo, urlRetorno) {
    const { id, secreto } = credenciales();
    const r = await fetch(TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: codigo,
        client_id: id,
        client_secret: secreto,
        redirect_uri: urlRetorno,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const datos: any = await r.json().catch(() => null);
    if (!r.ok) {
      throw new ErrorDeCalendario(
        `Google no aceptó el código: ${JSON.stringify(datos).slice(0, 300)}`,
        false
      );
    }
    // El correo sale del `id_token`, que viene firmado por Google. Se lee
    // el payload SIN verificar la firma a propósito: no se usa para
    // autenticar a nadie —la sesión ya está— sino para mostrar en la
    // pantalla qué cuenta se conectó. Usarlo para autenticar sin
    // verificar la firma sí sería un agujero.
    let cuenta: string | null = null;
    if (typeof datos?.id_token === "string") {
      const payload = datos.id_token.split(".")[1];
      if (payload) {
        try {
          cuenta = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).email ?? null;
        } catch {
          cuenta = null;
        }
      }
    }
    return {
      tokenAcceso: String(datos.access_token),
      tokenRefresco: datos.refresh_token ? String(datos.refresh_token) : null,
      expiraEn: datos.expires_in ? new Date(Date.now() + Number(datos.expires_in) * 1000) : null,
      cuenta,
    };
  },

  async refrescar(tokenRefresco) {
    const { id, secreto } = credenciales();
    const r = await fetch(TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: tokenRefresco,
        client_id: id,
        client_secret: secreto,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const datos: any = await r.json().catch(() => null);
    if (!r.ok) {
      // `invalid_grant` acá significa que el médico revocó el acceso
      // desde su cuenta de Google. Hay que pedirle reconectar, no
      // reintentar para siempre.
      const perdido = datos?.error === "invalid_grant";
      throw new ErrorDeCalendario(
        perdido
          ? "Google ya no acepta el permiso: la persona revocó el acceso desde su cuenta. Hay que volver a conectar."
          : `Google no renovó el token: ${JSON.stringify(datos).slice(0, 200)}`,
        !perdido,
        perdido
      );
    }
    return {
      tokenAcceso: String(datos.access_token),
      expiraEn: datos.expires_in ? new Date(Date.now() + Number(datos.expires_in) * 1000) : null,
    };
  },

  async revocar(conexion) {
    const token = conexion.tokenRefresco ?? conexion.tokenAcceso;
    if (!token) return;
    // Si Google no contesta, NO se frena la desconexión: los tokens se
    // borran igual. Dejar la conexión viva porque la revocación falló
    // sería lo contrario de lo que pidió la persona.
    await fetch(REVOCAR, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  },

  async listarCalendarios(conexion) {
    const { datos } = await llamar(conexion, "/users/me/calendarList", {
      query: { minAccessRole: "writer", maxResults: "100" },
    });
    return (datos?.items ?? []).map((c: any) => ({
      id: String(c.id),
      nombre: String(c.summaryOverride ?? c.summary ?? c.id),
      principal: Boolean(c.primary),
    }));
  },

  async crearEvento(conexion, evento) {
    const cal = encodeURIComponent(conexion.calendarioId ?? "primary");
    const { estado, datos } = await llamar(conexion, `/calendars/${cal}/events`, {
      metodo: "POST",
      cuerpo: cuerpoDelEvento(evento),
    });
    if (estado === 409) {
      // «Ya existe» ES el resultado buscado: el evento está, con el id
      // que le corresponde. Se actualiza para dejarlo al día y se
      // devuelve el mismo id.
      await this.actualizarEvento(conexion, evento.idPropuesto, evento);
      return { eventoId: evento.idPropuesto, huella: huellaDelEvento(evento) };
    }
    if (!datos?.id) {
      throw new ErrorDeCalendario("Google no devolvió el id del evento creado.", true);
    }
    return { eventoId: String(datos.id), huella: huellaDelEvento(evento) };
  },

  async actualizarEvento(conexion, eventoId, evento) {
    const cal = encodeURIComponent(conexion.calendarioId ?? "primary");
    const { estado } = await llamar(
      conexion,
      `/calendars/${cal}/events/${encodeURIComponent(eventoId)}`,
      { metodo: "PUT", cuerpo: cuerpoDelEvento(evento) }
    );
    if (estado === 404) {
      throw new ErrorDeCalendario(`El evento ${eventoId} ya no existe en el calendario.`, false);
    }
    return { huella: huellaDelEvento(evento) };
  },

  async borrarEvento(conexion, eventoId) {
    const cal = encodeURIComponent(conexion.calendarioId ?? "primary");
    const { estado } = await llamar(
      conexion,
      `/calendars/${cal}/events/${encodeURIComponent(eventoId)}`,
      { metodo: "DELETE" }
    );
    // 404 y 410 no son fallas: el evento ya no está, que es el objetivo.
    if (estado !== 200 && estado !== 204 && estado !== 404 && estado !== 410) {
      throw new ErrorDeCalendario(`Google respondió ${estado} al borrar el evento.`, true);
    }
  },

  async cambios(conexion, ventana): Promise<CambiosDelCalendario> {
    const cal = encodeURIComponent(conexion.calendarioId ?? "primary");
    const incremental = !ventana.completo && conexion.syncToken;
    const { estado, datos } = await llamar(conexion, `/calendars/${cal}/events`, {
      query: incremental
        ? { syncToken: conexion.syncToken!, showDeleted: "true", maxResults: "250" }
        : {
            timeMin: ventana.desde.toISOString(),
            timeMax: ventana.hasta.toISOString(),
            singleEvents: "true",
            showDeleted: "true",
            maxResults: "250",
          },
    });
    if (estado === 410) {
      // El token caducó. Quien llama tiene que pedir la ventana
      // completa; devolver «sin cambios» sería perder todo lo que pasó.
      return { eventos: [], syncToken: null, versionVista: null, reiniciar: true };
    }
    return {
      eventos: (datos?.items ?? []).map(aEventoExterno),
      syncToken: datos?.nextSyncToken ?? conexion.syncToken,
      versionVista: null,
      reiniciar: false,
    };
  },

  async abrirCanal(conexion, urlCallback): Promise<CanalDeAvisos | null> {
    // Google exige que la URL sea HTTPS y de un dominio verificado. En
    // desarrollo no lo es, así que no se intenta: se devuelve `null` y
    // la reconciliación periódica hace el trabajo. Esto está escrito en
    // el manual y en el informe, porque es la diferencia visible entre
    // desarrollo y producción.
    if (!urlCallback.startsWith("https://")) return null;
    const canalId = `vetline-${conexion.id}-${Date.now()}`;
    const cal = encodeURIComponent(conexion.calendarioId ?? "primary");
    const { datos } = await llamar(conexion, `/calendars/${cal}/events/watch`, {
      metodo: "POST",
      cuerpo: { id: canalId, type: "web_hook", address: urlCallback },
    });
    if (!datos?.resourceId) return null;
    return {
      canalId,
      recurso: String(datos.resourceId),
      expira: new Date(Number(datos.expiration ?? Date.now() + 7 * 86400_000)),
    };
  },

  async cerrarCanal(conexion) {
    if (!conexion.canalId || !conexion.tokenAcceso) return;
    await fetch("https://www.googleapis.com/calendar/v3/channels/stop", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${conexion.tokenAcceso}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: conexion.canalId, resourceId: conexion.canalRecurso }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  },
};
