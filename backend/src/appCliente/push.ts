import { PoolClient } from "pg";
import webpush from "web-push";
import { esClinicaDeDemostracion, esDireccionDePrueba } from "../clinicaDemostracion";

// ---------------------------------------------------------------------
// NOTIFICACIONES PUSH — fase 4, punto 2.
//
// ---------------------------------------------------------------------
// CON `web-push`, NO CON CIFRADO PROPIO
// ---------------------------------------------------------------------
//
// La primera versión implementaba RFC 8291 (cifrado del contenido) y
// RFC 8292 (VAPID) a mano con `crypto`, para no tocar el `node_modules`
// que este worktree comparte con la otra sesión. Miguel lo revirtió, y
// con razón: criptografía escrita a mano es código delicado que alguien
// tiene que mantener, y el conflicto de `package-lock` se resuelve una
// vez al unir las ramas.
//
// ---------------------------------------------------------------------
// EL PUSH NO REEMPLAZA AL CORREO: LO ACOMPAÑA
// ---------------------------------------------------------------------
//
// `ordenDeCanales` solo elige entre WhatsApp y correo, así que agregar
// `push` a la unión `Canal` NO lo mete en esa competencia. Se pide
// explícitamente, después de que el aviso salió por su canal normal.
// Es deliberado: si el push compitiera, un aviso de vacuna saldría
// SOLO al teléfono, y un teléfono que se quedó sin batería no es un
// buzón de correo.
// ---------------------------------------------------------------------

/** Lo que la app registra cuando el navegador le da permiso. */
export interface Suscripcion {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

export interface ClavesVapid {
  publica: string;
  privada: string;
}

/**
 * El par de la instalación. Se genera UNA vez y se guarda.
 *
 * NO SE REGENERA NUNCA MIENTRAS HAYA DISPOSITIVOS: la clave pública es
 * parte de la suscripción que el navegador guardó, y cambiarla deja
 * mudos todos los teléfonos ya registrados sin que nadie se entere —no
 * hay error, simplemente no llega nada—. Por eso el `ON CONFLICT DO
 * NOTHING` y la relectura: dos procesos que arranquen a la vez no
 * pueden terminar con dos pares distintos.
 */
export async function clavesVapid(db: PoolClient): Promise<ClavesVapid> {
  const ya = await db.query<{ publica: string; privada: string }>(
    `SELECT publica, privada FROM app_push_claves WHERE id = 1`
  );
  if (ya.rows[0]) return ya.rows[0];

  const generadas = webpush.generateVAPIDKeys();
  await db.query(
    `INSERT INTO app_push_claves (id, publica, privada) VALUES (1, $1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [generadas.publicKey, generadas.privateKey]
  );
  const r = await db.query<{ publica: string; privada: string }>(
    `SELECT publica, privada FROM app_push_claves WHERE id = 1`
  );
  return r.rows[0];
}

// ---------------------------------------------------------------------
// EL ENVÍO
// ---------------------------------------------------------------------

export interface ResultadoPush {
  enviados: number;
  dadosDeBaja: number;
  /** `null` cuando no había a quién mandarle. */
  motivo: string | null;
}

/**
 * Para poder probar el envío sin un servidor de push de verdad.
 *
 * El verificador necesita comprobar QUÉ se manda y a quién, y las
 * reglas de baja por 404/410. Levantar un servidor de push falso para
 * eso sería probar la red, no las reglas.
 */
export type Enviador = (
  suscripcion: webpush.PushSubscription,
  payload: string
) => Promise<{ estado: number }>;

let enviador: Enviador | null = null;

/** Lo cambia el verificador; en producción nadie lo llama. */
export function usarEnviador(nuevo: Enviador | null): void {
  enviador = nuevo;
}

export interface AvisoPush {
  titulo: string;
  cuerpo: string;
  /** A dónde lleva el toque, dentro de la app. */
  url?: string | null;
}

/**
 * Manda el aviso a todos los dispositivos vivos del cliente.
 *
 * NO COMPRUEBA CONSENTIMIENTO: eso es de `puedeEnviar`, y quien llama
 * ya pasó por ahí. Meter la comprobación también acá daría dos lugares
 * donde se decide lo mismo, y el día que cambien las reglas uno de los
 * dos se queda viejo.
 */
export async function enviarPush(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  aviso: AvisoPush,
  contacto = "mailto:soporte@vetlineai.com"
): Promise<ResultadoPush> {
  const dispositivos = await db.query<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>(
    `SELECT id, endpoint, p256dh, auth FROM app_cli_push_dispositivos
      WHERE tenant_id = $1 AND propietario_id = $2 AND activo`,
    [tenantId, propietarioId]
  );
  if (dispositivos.rows.length === 0) {
    return { enviados: 0, dadosDeBaja: 0, motivo: "el cliente no tiene ningún dispositivo" };
  }

  // LA CLÍNICA DE DEMOSTRACIÓN TAMBIÉN APAGA EL PUSH.
  //
  // `veredictoDeDemostracion` cubre los correos, y el push es el
  // mismo problema con otra tubería: la Clinica Demo Vetline está
  // cargada con datos anonimizados de una clínica real, y un aviso
  // de vacuna en el teléfono de una persona de verdad, firmado por
  // una clínica que no existe, no se puede desenviar.
  //
  // LA EXCEPCIÓN ES LA MISMA LISTA que desbloquea el código de
  // acceso: `app_cli_correos_prueba`. Sin eso la app no se puede
  // mostrar en una demo, que es exactamente para lo que existe esa
  // clínica. Se mira el correo del CLIENTE y no el del dispositivo
  // —un endpoint de push no tiene dirección— y por eso la pregunta
  // se hace una vez por envío y no una por teléfono.
  if (await esClinicaDeDemostracion(db, tenantId)) {
    const p = await db.query<{ email: string | null }>(
      `SELECT email FROM propietarios WHERE id = $1 AND tenant_id = $2`,
      [propietarioId, tenantId]
    );
    const email = p.rows[0]?.email ?? "";
    if (!email || !(await esDireccionDePrueba(db, email))) {
      return {
        enviados: 0,
        dadosDeBaja: 0,
        motivo:
          "Clínica de demostración: el push solo sale a los clientes de la lista de prueba " +
          "(app_cli_correos_prueba).",
      };
    }
  }

  const claves = await clavesVapid(db);
  webpush.setVapidDetails(contacto, claves.publica, claves.privada);

  const payload = JSON.stringify({
    titulo: aviso.titulo,
    cuerpo: aviso.cuerpo,
    url: aviso.url ?? null,
  });

  let enviados = 0;
  let dadosDeBaja = 0;
  for (const d of dispositivos.rows) {
    const suscripcion: webpush.PushSubscription = {
      endpoint: d.endpoint,
      keys: { p256dh: d.p256dh, auth: d.auth },
    };
    let estado: number;
    try {
      if (enviador) {
        estado = (await enviador(suscripcion, payload)).estado;
      } else {
        const r = await webpush.sendNotification(suscripcion, payload, { TTL: 86400 });
        estado = r.statusCode;
      }
    } catch (err) {
      // `web-push` lanza con `statusCode` cuando el servidor contestó.
      // Un error sin código es de red: ese sí es pasajero.
      estado = (err as { statusCode?: number }).statusCode ?? 0;
      if (estado === 0) {
        console.error(`[push] no se pudo enviar a un dispositivo: ${(err as Error).message}`);
      }
    }

    // 404 Y 410 SON DEFINITIVOS: el navegador borró la suscripción.
    // Se da de baja en el acto en vez de acumular fallos, porque no va
    // a volver a funcionar nunca.
    if (estado === 404 || estado === 410) {
      await db.query(`UPDATE app_cli_push_dispositivos SET activo = false WHERE id = $1`, [d.id]);
      dadosDeBaja += 1;
      continue;
    }
    if (estado >= 200 && estado < 300) {
      await db.query(
        `UPDATE app_cli_push_dispositivos SET ultimo_envio_en = now(), fallos = 0 WHERE id = $1`,
        [d.id]
      );
      enviados += 1;
      continue;
    }
    // Un 5xx, un 429 o un fallo de red pueden ser pasajeros: se
    // cuentan, y al tercero seguido el dispositivo se apaga solo.
    await db.query(
      `UPDATE app_cli_push_dispositivos
          SET fallos = fallos + 1, activo = (fallos + 1) < 3
        WHERE id = $1`,
      [d.id]
    );
  }
  return { enviados, dadosDeBaja, motivo: null };
}

export async function registrarDispositivo(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  s: Suscripcion
): Promise<void> {
  // EL ENDPOINT PUEDE CAMBIAR DE DUEÑO: un teléfono prestado, una
  // sesión cerrada y otra abierta. El `ON CONFLICT` lo reasigna en vez
  // de dejar el aviso de una persona saliendo al teléfono de otra.
  await db.query(
    `INSERT INTO app_cli_push_dispositivos
       (tenant_id, propietario_id, endpoint, p256dh, auth, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (endpoint) DO UPDATE SET
       tenant_id = EXCLUDED.tenant_id,
       propietario_id = EXCLUDED.propietario_id,
       p256dh = EXCLUDED.p256dh,
       auth = EXCLUDED.auth,
       user_agent = EXCLUDED.user_agent,
       activo = true,
       fallos = 0`,
    [tenantId, propietarioId, s.endpoint, s.p256dh, s.auth, (s.userAgent ?? "").slice(0, 300)]
  );
}

export async function darDeBaja(db: PoolClient, tenantId: string, endpoint: string): Promise<void> {
  await db.query(
    `UPDATE app_cli_push_dispositivos SET activo = false
      WHERE tenant_id = $1 AND endpoint = $2`,
    [tenantId, endpoint]
  );
}

export async function dispositivosDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<number> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_cli_push_dispositivos
      WHERE tenant_id = $1 AND propietario_id = $2 AND activo`,
    [tenantId, propietarioId]
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** La clave pública que la app necesita para suscribirse. */
export async function clavePublica(db: PoolClient): Promise<string> {
  return (await clavesVapid(db)).publica;
}
