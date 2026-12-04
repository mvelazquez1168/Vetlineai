import { PoolClient } from "pg";
import { randomBytes } from "crypto";

// ---------------------------------------------------------------------
// INSTAGRAM — prompt 17b, §3b.
//
// Dos cosas, y las dos cuelgan de lo mismo: saber QUÉ cuenta de
// Instagram es de QUÉ cliente.
//
//   1. el reto «Siga a @clinica», que se cumple cuando Meta responde
//      que esa cuenta sigue al negocio;
//   2. las menciones en historias, que cuentan como compartido
//      verificado en los retos del §3.
//
// ---------------------------------------------------------------------
// EL VÍNCULO NO SE PIDE ESCRIBIENDO EL USUARIO
// ---------------------------------------------------------------------
//
// Si la app le pidiera al cliente «escriba su usuario de Instagram»,
// cualquiera escribiría el de otro. El vínculo viaja al revés: la app
// abre `ig.me/m/<clinica>?ref=<referencia>` con una referencia única y
// de un solo uso; cuando el cliente MANDA el mensaje, Meta nos avisa por
// webhook con su IGSID y esa referencia. Recién ahí sabemos que la
// cuenta es suya, porque fue ella la que escribió.
//
// Y una cuenta no se liga a dos clientes: lo impone el índice único de
// `app_instagram_cuentas`, no una comprobación que alguien pueda saltear.
//
// ---------------------------------------------------------------------
// SIN REVISIÓN DE META, APAGADO Y DICHO
// ---------------------------------------------------------------------
//
// Los permisos que esto necesita (`instagram_business_manage_messages`,
// `instagram_business_basic` y la suscripción a los webhooks de mensajes
// y menciones) requieren revisión de Meta por aplicación. Mientras
// `revision_aprobada` sea falso, el reto de seguir y la verificación por
// mención quedan apagados y la pantalla dice por qué. No se simula una
// aprobación que no existe.
//
// ---------------------------------------------------------------------
// FACEBOOK NO SE VERIFICA NI SE PREMIA
// ---------------------------------------------------------------------
//
// No es una decisión de producto que se pueda revisar: Meta no ofrece
// ninguna forma de saber qué persona sigue una página de Facebook, y
// premiar el compartido en el perfil personal está prohibido por sus
// términos. Está escrito acá y en la ayuda.
// ---------------------------------------------------------------------

export interface ConfigInstagram {
  conectada: boolean;
  igBusinessId: string | null;
  usuario: string | null;
  revisionAprobada: boolean;
  conectadoEn: string | null;
  /** Por qué el reto de seguir no está disponible, si no lo está. */
  porQueNoSePuede: string | null;
}

const SIN_REVISION =
  "La aplicación de Meta todavía no tiene la revisión aprobada, así que Instagram no " +
  "nos deja consultar quién sigue a la clínica. El reto de seguir y la verificación por " +
  "mención quedan apagados hasta que Meta la apruebe.";

const SIN_CONECTAR =
  "Todavía no conectó la cuenta profesional de Instagram de la clínica.";

export async function configuracion(
  db: PoolClient,
  tenantId: string
): Promise<ConfigInstagram> {
  const r = await db.query<{
    ig_business_id: string | null;
    usuario: string | null;
    revision_aprobada: boolean;
    conectado_en: string | null;
  }>(
    `SELECT ig_business_id, usuario, revision_aprobada, conectado_en::text
       FROM app_instagram_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  const conectada = Boolean(f?.ig_business_id);
  const revisionAprobada = f?.revision_aprobada === true;
  return {
    conectada,
    igBusinessId: f?.ig_business_id ?? null,
    usuario: f?.usuario ?? null,
    revisionAprobada,
    conectadoEn: f?.conectado_en ?? null,
    porQueNoSePuede: !conectada ? SIN_CONECTAR : !revisionAprobada ? SIN_REVISION : null,
  };
}

export async function guardarConfiguracion(
  db: PoolClient,
  tenantId: string,
  d: {
    igBusinessId?: string | null;
    usuario?: string | null;
    token?: string | null;
    revisionAprobada?: boolean;
  }
): Promise<ConfigInstagram> {
  await db.query(
    `INSERT INTO app_instagram_config
       (tenant_id, ig_business_id, usuario, token, revision_aprobada, conectado_en)
     VALUES ($1,$2::varchar,$3::varchar,$4::text,$5::boolean,
             CASE WHEN $2::varchar IS NULL THEN NULL ELSE now() END)
     ON CONFLICT (tenant_id) DO UPDATE SET
       ig_business_id = EXCLUDED.ig_business_id,
       usuario = EXCLUDED.usuario,
       token = COALESCE(EXCLUDED.token, app_instagram_config.token),
       revision_aprobada = EXCLUDED.revision_aprobada,
       conectado_en = COALESCE(app_instagram_config.conectado_en, EXCLUDED.conectado_en),
       actualizado_en = now()`,
    [
      tenantId,
      d.igBusinessId ?? null,
      d.usuario ?? null,
      d.token ?? null,
      d.revisionAprobada === true,
    ]
  );
  return configuracion(db, tenantId);
}

// ---------------------------------------------------------------------
// EL ENLACE QUE EL CLIENTE TOCA
// ---------------------------------------------------------------------

export interface EnlaceDeVerificacion {
  disponible: boolean;
  enlace: string | null;
  referencia: string | null;
  motivo: string | null;
}

/**
 * Prepara (o reutiliza) la referencia del cliente y arma el enlace
 * `ig.me`.
 *
 * LA REFERENCIA NO SE REGENERA en cada toque: si el cliente abre
 * Instagram, se arrepiente y vuelve mañana, el enlace viejo que quedó en
 * su pantalla tiene que seguir funcionando.
 */
export async function enlaceDeVerificacion(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<EnlaceDeVerificacion> {
  const cfg = await configuracion(db, tenantId);
  if (cfg.porQueNoSePuede) {
    return { disponible: false, enlace: null, referencia: null, motivo: cfg.porQueNoSePuede };
  }

  const ya = await db.query<{ referencia: string }>(
    `SELECT referencia FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND propietario_id = $2`,
    [tenantId, propietarioId]
  );
  let referencia = ya.rows[0]?.referencia ?? null;
  if (!referencia) {
    referencia = `vl_${randomBytes(12).toString("hex")}`;
    await db.query(
      `INSERT INTO app_instagram_cuentas (tenant_id, propietario_id, igsid, referencia)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, propietario_id) DO NOTHING`,
      // IGSID todavía no se sabe: se escribe cuando llega el webhook. La
      // fila existe antes para poder guardar la referencia, que es lo
      // único que se necesita ahora.
      [tenantId, propietarioId, `pendiente:${referencia}`, referencia]
    );
  }
  return {
    disponible: true,
    enlace: `https://ig.me/m/${cfg.usuario ?? ""}?ref=${referencia}`,
    referencia,
    motivo: null,
  };
}

// ---------------------------------------------------------------------
// LA API DE META
// ---------------------------------------------------------------------

export interface PerfilDeInstagram {
  igsid: string;
  usuario: string | null;
  sigueAlNegocio: boolean;
}

export interface ApiDeMeta {
  /** `GET /{igsid}?fields=name,username,is_user_follow_business` */
  perfil(igsid: string, token: string): Promise<PerfilDeInstagram | null>;
  /** `POST /{ig_id}/messages` */
  responder(igsid: string, token: string, texto: string): Promise<void>;
}

/**
 * La implementación simulada, que es la que corre hoy.
 *
 * NO ES UN ATAJO PARA LAS PRUEBAS: es lo único que se puede correr
 * mientras Meta no apruebe la revisión de la aplicación. Cuando la
 * apruebe, se escribe `ApiDeMetaReal` contra `graph.facebook.com` y se
 * cambia una línea en el enganche; nada más de este archivo se entera.
 *
 * Responde por convención sobre el IGSID para que las pruebas puedan
 * pedir los dos casos sin inventar un panel de control: el que termina
 * en `9` no sigue a la clínica.
 */
export const metaSimulada: ApiDeMeta = {
  async perfil(igsid: string): Promise<PerfilDeInstagram> {
    return {
      igsid,
      usuario: `@sim_${igsid.slice(-6)}`,
      sigueAlNegocio: !igsid.endsWith("9"),
    };
  },
  async responder(igsid: string, _token: string, texto: string): Promise<void> {
    console.log(`[instagram:SIMULADO] -> ${igsid}: ${texto}`);
  },
};

let api: ApiDeMeta = metaSimulada;

/** Para las pruebas: cambiar la API sin tocar a quien la usa. */
export function usarApiDeMeta(nueva: ApiDeMeta): void {
  api = nueva;
}

// ---------------------------------------------------------------------
// LOS WEBHOOKS
// ---------------------------------------------------------------------

export interface ResultadoVinculo {
  ok: boolean;
  error?: string;
  propietarioId?: string;
  sigue?: boolean;
}

/**
 * Llegó un mensaje con `referral.ref`: se liga la cuenta y se consulta
 * si sigue al negocio.
 *
 * UNA CUENTA NO SE LIGA A DOS CLIENTES. El índice único lo impide y acá
 * se contesta con un mensaje entendible en vez de un error de base.
 */
export async function vincularPorReferencia(
  db: PoolClient,
  tenantId: string,
  datos: { igsid: string; referencia: string }
): Promise<ResultadoVinculo> {
  const cfg = await db.query<{ token: string | null; revision_aprobada: boolean }>(
    `SELECT token, revision_aprobada FROM app_instagram_config WHERE tenant_id = $1`,
    [tenantId]
  );
  if (!cfg.rows[0]?.revision_aprobada) {
    return { ok: false, error: SIN_REVISION };
  }

  const fila = await db.query<{ id: string; propietario_id: string }>(
    `SELECT id, propietario_id FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND referencia = $2`,
    [tenantId, datos.referencia]
  );
  if (!fila.rows[0]) return { ok: false, error: "Esa referencia no es de nadie." };

  const deOtro = await db.query<{ propietario_id: string }>(
    `SELECT propietario_id FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND igsid = $2 AND propietario_id <> $3`,
    [tenantId, datos.igsid, fila.rows[0].propietario_id]
  );
  if (deOtro.rows.length > 0) {
    return {
      ok: false,
      error: "Esa cuenta de Instagram ya está ligada a otro cliente de la clínica.",
    };
  }

  const perfil = await api.perfil(datos.igsid, cfg.rows[0].token ?? "");
  if (!perfil) return { ok: false, error: "Instagram no devolvió el perfil." };

  await db.query(
    `UPDATE app_instagram_cuentas
        SET igsid = $3, usuario = $4, sigue = $5, vinculado_en = now(), verificado_en = now()
      WHERE id = $1 AND tenant_id = $2`,
    [fila.rows[0].id, tenantId, datos.igsid, perfil.usuario, perfil.sigueAlNegocio]
  );

  if (!perfil.sigueAlNegocio) {
    await api.responder(
      datos.igsid,
      cfg.rows[0].token ?? "",
      "Síganos y vuelva a tocar Verificar en la app."
    );
  }

  return { ok: true, propietarioId: fila.rows[0].propietario_id, sigue: perfil.sigueAlNegocio };
}

/** ¿Esta cuenta sigue a la clínica, ahora? Se vuelve a preguntar. */
export async function sigueAhora(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<boolean | null> {
  const r = await db.query<{ igsid: string }>(
    `SELECT igsid FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND propietario_id = $2 AND vinculado_en IS NOT NULL`,
    [tenantId, propietarioId]
  );
  if (!r.rows[0]) return null;
  const cfg = await db.query<{ token: string | null }>(
    `SELECT token FROM app_instagram_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const perfil = await api.perfil(r.rows[0].igsid, cfg.rows[0]?.token ?? "");
  if (!perfil) return null;
  await db.query(
    `UPDATE app_instagram_cuentas SET sigue = $3, verificado_en = now()
      WHERE tenant_id = $1 AND propietario_id = $2`,
    [tenantId, propietarioId, perfil.sigueAlNegocio]
  );
  return perfil.sigueAlNegocio;
}

export interface ResultadoMencion {
  ok: boolean;
  error?: string;
  propietarioId?: string;
}

/**
 * Una mención en una historia.
 *
 * NO SE GUARDA EL CONTENIDO: solo quién, cuándo y el identificador. Lo
 * exige Meta y lo dice la ayuda, y por eso esta función no recibe ni la
 * imagen ni el texto de la historia.
 */
export async function registrarMencion(
  db: PoolClient,
  tenantId: string,
  datos: { igsid: string; mencionId: string }
): Promise<ResultadoMencion> {
  const cfg = await db.query<{ revision_aprobada: boolean }>(
    `SELECT revision_aprobada FROM app_instagram_config WHERE tenant_id = $1`,
    [tenantId]
  );
  if (!cfg.rows[0]?.revision_aprobada) return { ok: false, error: SIN_REVISION };

  const cuenta = await db.query<{ propietario_id: string }>(
    `SELECT propietario_id FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND igsid = $2 AND vinculado_en IS NOT NULL`,
    [tenantId, datos.igsid]
  );
  const propietarioId = cuenta.rows[0]?.propietario_id ?? null;

  const r = await db.query(
    `INSERT INTO app_instagram_menciones (tenant_id, propietario_id, igsid, mencion_id)
     VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, mencion_id) DO NOTHING`,
    [tenantId, propietarioId, datos.igsid, datos.mencionId]
  );
  if ((r.rowCount ?? 0) === 0) {
    return { ok: false, error: "Esa mención ya estaba registrada." };
  }
  if (!propietarioId) {
    // Una mención de alguien que no es cliente de la app: se guarda
    // igual —es una mención de la clínica— pero no premia a nadie.
    return { ok: true };
  }
  return { ok: true, propietarioId };
}

export interface CuentaDelCliente {
  vinculada: boolean;
  usuario: string | null;
  sigue: boolean | null;
  verificadoEn: string | null;
}

export async function cuentaDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<CuentaDelCliente> {
  const r = await db.query<{
    usuario: string | null;
    sigue: boolean | null;
    verificado_en: string | null;
    vinculado_en: string | null;
  }>(
    `SELECT usuario, sigue, verificado_en::text, vinculado_en::text
       FROM app_instagram_cuentas WHERE tenant_id = $1 AND propietario_id = $2`,
    [tenantId, propietarioId]
  );
  const f = r.rows[0];
  return {
    vinculada: Boolean(f?.vinculado_en),
    usuario: f?.usuario ?? null,
    sigue: f?.sigue ?? null,
    verificadoEn: f?.verificado_en ?? null,
  };
}

/**
 * El IGSID del cliente, para guardarlo como evidencia del premio.
 *
 * APARTE DE `cuentaDe` A PROPÓSITO: eso es lo que la app recibe, y el
 * identificador interno de Instagram no tiene por qué viajar al
 * teléfono. Esto lo usa el servidor para escribir la evidencia.
 */
export async function igsidDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<string | null> {
  const r = await db.query<{ igsid: string }>(
    `SELECT igsid FROM app_instagram_cuentas
      WHERE tenant_id = $1 AND propietario_id = $2 AND vinculado_en IS NOT NULL`,
    [tenantId, propietarioId]
  );
  return r.rows[0]?.igsid ?? null;
}
