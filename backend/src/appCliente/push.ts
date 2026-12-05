import { PoolClient } from "pg";
import {
  createECDH,
  createCipheriv,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "crypto";
import jwt from "jsonwebtoken";

// ---------------------------------------------------------------------
// NOTIFICACIONES PUSH — fase 4, punto 2.
//
// ---------------------------------------------------------------------
// SIN BIBLIOTECA NUEVA, Y NO POR DEPORTE
// ---------------------------------------------------------------------
//
// Lo normal sería `web-push`. Acá no: el `node_modules` de este
// worktree es un volumen COMPARTIDO con la otra sesión, y agregar un
// paquete le escribe en el suyo y le deja un conflicto en
// `package-lock.json`. Ya hubo un incidente parecido hoy —su backend y
// el mío compartiendo nombre en la misma red— y no vale la pena repetir
// la clase de problema por una dependencia.
//
// Lo que hace falta ya está instalado: `crypto` trae ECDH P-256, HKDF y
// AES-128-GCM, y `jsonwebtoken` firma ES256. El protocolo es RFC 8291
// (cifrado del contenido) y RFC 8292 (VAPID), y está implementado abajo
// tal cual, con los nombres de los campos de la especificación para que
// se pueda contrastar línea por línea.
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

function b64url(b: Buffer): string {
  return b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

// ---------------------------------------------------------------------
// LAS CLAVES VAPID
// ---------------------------------------------------------------------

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
 * hay error, simplemente no llega nada—.
 */
export async function clavesVapid(db: PoolClient): Promise<ClavesVapid> {
  const ya = await db.query<{ publica: string; privada: string }>(
    `SELECT publica, privada FROM app_push_claves WHERE id = 1`
  );
  if (ya.rows[0]) return ya.rows[0];

  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  // La pública, en el formato que el navegador espera: el punto sin
  // comprimir de 65 bytes, que son los últimos del DER de SPKI.
  const der = publicKey.export({ type: "spki", format: "der" });
  const publica = b64url(der.subarray(der.length - 65));
  const privada = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  await db.query(
    `INSERT INTO app_push_claves (id, publica, privada) VALUES (1, $1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [publica, privada]
  );
  const r = await db.query<{ publica: string; privada: string }>(
    `SELECT publica, privada FROM app_push_claves WHERE id = 1`
  );
  return r.rows[0];
}

/** La cabecera `Authorization: vapid …` para un servidor de push. */
function cabeceraVapid(origen: string, claves: ClavesVapid, contacto: string): string {
  const token = jwt.sign(
    {
      aud: origen,
      // DOCE HORAS. La especificación permite hasta 24; doce deja margen
      // para un reloj desfasado sin convertir el token en algo que
      // sirve todo un día si se filtra.
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
      sub: contacto,
    },
    createPrivateKey(claves.privada),
    { algorithm: "ES256" }
  );
  return `vapid t=${token}, k=${claves.publica}`;
}

// ---------------------------------------------------------------------
// EL CIFRADO DEL CONTENIDO (RFC 8291, `aes128gcm`)
// ---------------------------------------------------------------------

export function cifrar(
  texto: string,
  p256dhCliente: string,
  authCliente: string
): Buffer {
  const claveCliente = deB64url(p256dhCliente);
  const authSecret = deB64url(authCliente);

  // 1. Un par efímero por mensaje. Reutilizarlo rompería el secreto
  //    hacia adelante, que es la razón de que exista este paso.
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const clavePropia = ecdh.getPublicKey();
  const secretoCompartido = ecdh.computeSecret(claveCliente);

  const salt = randomBytes(16);

  // 2. La clave intermedia, con las dos claves públicas adentro: así el
  //    material depende de QUIÉN habla con QUIÉN y no solo del secreto.
  const infoClave = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    claveCliente,
    clavePropia,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", secretoCompartido, authSecret, infoClave, 32));

  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16)
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
  );

  // 3. El relleno: un 0x02 marca que este es el último registro.
  const cuerpo = Buffer.concat([Buffer.from(texto, "utf8"), Buffer.from([0x02])]);
  const cifrador = createCipheriv("aes-128-gcm", cek, nonce);
  const cifrado = Buffer.concat([cifrador.update(cuerpo), cifrador.final(), cifrador.getAuthTag()]);

  // 4. La cabecera va EN CLARO delante del cifrado: el navegador la
  //    necesita para derivar la misma clave.
  const tamanoRegistro = Buffer.alloc(4);
  tamanoRegistro.writeUInt32BE(4096, 0);
  return Buffer.concat([
    salt,
    tamanoRegistro,
    Buffer.from([clavePropia.length]),
    clavePropia,
    cifrado,
  ]);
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

/** Para poder probar el envío sin un servidor de push de verdad. */
export type Enviador = (
  url: string,
  cuerpo: Buffer,
  cabeceras: Record<string, string>
) => Promise<{ estado: number }>;

const porFetch: Enviador = async (url, cuerpo, cabeceras) => {
  const r = await fetch(url, { method: "POST", body: new Uint8Array(cuerpo), headers: cabeceras });
  return { estado: r.status };
};

let enviador: Enviador = porFetch;

/** Lo cambia el verificador; en producción nadie lo llama. */
export function usarEnviador(nuevo: Enviador): void {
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

  const claves = await clavesVapid(db);
  const payload = JSON.stringify({
    titulo: aviso.titulo,
    cuerpo: aviso.cuerpo,
    url: aviso.url ?? null,
  });

  let enviados = 0;
  let dadosDeBaja = 0;
  for (const d of dispositivos.rows) {
    try {
      const cuerpo = cifrar(payload, d.p256dh, d.auth);
      const origen = new URL(d.endpoint).origin;
      const { estado } = await enviador(d.endpoint, cuerpo, {
        Authorization: cabeceraVapid(origen, claves, contacto),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "Content-Length": String(cuerpo.length),
        TTL: "86400",
      });

      // 404 Y 410 SON DEFINITIVOS: el navegador borró la suscripción.
      // Se da de baja en el acto en vez de acumular fallos, porque no
      // va a volver a funcionar nunca.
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
      // Un 5xx o un 429 pueden ser pasajeros: se cuentan, y al tercero
      // seguido el dispositivo se apaga solo.
      await db.query(
        `UPDATE app_cli_push_dispositivos
            SET fallos = fallos + 1, activo = (fallos + 1) < 3
          WHERE id = $1`,
        [d.id]
      );
    } catch (err) {
      console.error(`[push] no se pudo enviar a un dispositivo: ${(err as Error).message}`);
      await db.query(
        `UPDATE app_cli_push_dispositivos
            SET fallos = fallos + 1, activo = (fallos + 1) < 3
          WHERE id = $1`,
        [d.id]
      );
    }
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

/** Sin uso fuera de las pruebas: deja el enviador real otra vez. */
export function usarEnviadorReal(): void {
  enviador = porFetch;
}
