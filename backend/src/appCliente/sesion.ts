import crypto from "crypto";
import { Pool, PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { enviarCorreoTransaccional } from "../correos";
import { direccionValida } from "../email";
import { moduloHabilitado } from "../tenantModulos";

// ---------------------------------------------------------------------
// LA SESIÓN DEL CLIENTE — fase 1, punto 2.
//
// ---------------------------------------------------------------------
// POR QUÉ NO ES KEYCLOAK (decisión de la fase 0, aprobada)
// ---------------------------------------------------------------------
//
// Los dos criterios del prompt son «el cliente nunca puede ver nada de
// otra clínica ni de otro cliente» y «nunca puede llegar a una pantalla
// de la clínica». El segundo lo resuelve esto por construcción y no por
// disciplina: **el token del cliente no lo firma Keycloak**, así que
// `verificarFirma()` lo rechaza siempre. Ningún endpoint de la clínica
// puede aceptar una sesión de cliente ni por error, y son unos sesenta
// routers donde ese error podría estar.
//
// ---------------------------------------------------------------------
// EL TOKEN ES OPACO Y SE GUARDA HASHEADO
// ---------------------------------------------------------------------
//
// 32 bytes al azar, SHA-256 en la base, igual que el token del
// certificado de vacunas y el de la firma a distancia. No es un JWT, y
// la diferencia que importa es que **«cerrar sesión» es una fila**: con
// treinta días de vigencia en un teléfono, no poder cortar una sesión
// emitida sería el problema, no un detalle.
//
// ---------------------------------------------------------------------
// LA RESPUESTA NO DICE SI EL CORREO EXISTE
// ---------------------------------------------------------------------
//
// `pedirCodigo` hace el MISMO trabajo exista o no el cliente: busca,
// escribe la fila, y responde lo mismo. Escribir la fila también para
// un correo desconocido no es desprolijidad: es lo que hace que el tope
// de «5 por hora» cubra el sondeo de direcciones. Sin esa fila, alguien
// podría probar mil correos por hora para averiguar quién es cliente de
// la clínica, que es justo lo que el punto 2 existe para evitar.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

/** Diez minutos, como pide el prompt. Viaja al correo, no se escribe ahí. */
export const MINUTOS_DE_VIGENCIA_DEL_CODIGO = 10;
/** Treinta días en el teléfono. */
export const DIAS_DE_SESION = 30;
export const MAX_CODIGOS_POR_HORA = 5;
export const MAX_INTENTOS_POR_CODIGO = 5;
export const MINUTOS_DE_ESPERA = 15;

function sha256(valor: string): string {
  return crypto.createHash("sha256").update(valor, "utf8").digest("hex");
}

/**
 * Seis dígitos de `crypto`, no de `Math.random()`.
 *
 * `randomInt` es uniforme y no predecible a partir de los anteriores.
 * Con `Math.random()`, quien vea unos cuantos códigos puede calcular el
 * estado del generador y adivinar el siguiente — y acá el siguiente
 * código es la llave de la cuenta de otra persona.
 */
function generarCodigo(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function normalizarEmail(valor: string): string {
  return valor.trim().toLowerCase();
}

// =====================================================================
// LA CLÍNICA, DESDE SU DIRECCIÓN
// =====================================================================

export interface ClinicaDeLaApp {
  tenantId: string;
  slug: string;
  nombre: string;
  telefono: string | null;
  moduloEncendido: boolean;
}

/**
 * Resuelve la clínica a partir del `<slug>` de `/c/<slug>`.
 *
 * VA CONTRA EL POOL ADMINISTRATIVO, y es obligatorio: `tenants` tiene
 * RLS, así que sin `app.tenant_id` puesto la consulta no devuelve nada
 * —comprobado contra la base—. Es el mismo arranque en dos pasos que
 * usan las cinco páginas públicas por token: primero se averigua de qué
 * clínica se trata, y recién después se abre la transacción CON esa
 * clínica puesta.
 *
 * Devuelve `null` si el slug no existe. **No distingue** «no existe» de
 * «existe pero no tiene la app»: para eso está `moduloEncendido`, y la
 * página neutra de la app dice lo mismo en los dos casos (ver el punto 1
 * del prompt).
 */
export async function clinicaPorSlug(slug: string): Promise<ClinicaDeLaApp | null> {
  const r = await pool.query<{
    id: string;
    slug: string;
    nombre: string;
    telefono: string | null;
  }>(`SELECT id, slug, nombre, telefono FROM tenants WHERE slug = $1`, [slug.toLowerCase()]);
  const f = r.rows[0];
  if (!f) return null;
  const encendido = await moduloHabilitado(pool, f.id, "app_cliente");
  return {
    tenantId: f.id,
    slug: f.slug,
    nombre: f.nombre,
    telefono: f.telefono,
    moduloEncendido: encendido,
  };
}

// =====================================================================
// PEDIR UN CÓDIGO
// =====================================================================

export type ResultadoPedirCodigo =
  | { ok: true }
  /** El tope se alcanzó. El mensaje SÍ se muestra: es sobre la dirección
   *  que la persona acaba de escribir, que ya conoce. */
  | { ok: false; espera: true; minutos: number; mensaje: string };

/**
 * Pide un código para un correo.
 *
 * Corre dentro de `conAlcanceTenant` (transacción corta, con RLS
 * puesta): el envío del correo es la parte lenta y ocurre DESPUÉS de
 * cerrar la escritura, no con la transacción abierta. Es el patrón que
 * `alcanceTenant.ts` existe para imponer.
 */
export async function pedirCodigo(
  clinica: ClinicaDeLaApp,
  emailCrudo: string,
  ip: string | null
): Promise<ResultadoPedirCodigo> {
  const email = normalizarEmail(emailCrudo);

  // La dirección se valida con el MISMO validador que el envío, para
  // que una dirección imposible no gaste un lugar del tope ni escriba
  // una fila. No revela nada: quien la escribió sabe lo que escribió.
  if (!direccionValida(email)) {
    return {
      ok: false,
      espera: true,
      minutos: 0,
      mensaje: "Ese correo no parece estar bien escrito. Revíselo e intente de nuevo.",
    };
  }

  // El tipo se declara y no se infiere: con dos `return` de formas
  // distintas, TypeScript arma una unión con propiedades opcionales y el
  // estrechamiento por `in` deja de servir.
  type Preparado = { espera: number } | { codigo: string; hayCliente: boolean };

  const preparado: Preparado = await conAlcanceTenant<Preparado>(clinica.tenantId, async (db) => {
    // 1. ¿Está en espera por intentos fallidos?
    const bloqueo = await db.query<{ falta: number }>(
      `SELECT ceil(extract(epoch FROM (bloqueado_en + ($3 || ' minutes')::interval - now())) / 60)::int AS falta
         FROM app_cli_codigos
        WHERE tenant_id = $1 AND email = $2 AND bloqueado_en IS NOT NULL
          AND bloqueado_en > now() - ($3 || ' minutes')::interval
        ORDER BY bloqueado_en DESC LIMIT 1`,
      [clinica.tenantId, email, String(MINUTOS_DE_ESPERA)]
    );
    if (bloqueo.rows.length > 0) {
      return { espera: Math.max(1, bloqueo.rows[0].falta) };
    }

    // 2. ¿Pasó el tope de la hora?
    const cuantos = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app_cli_codigos
        WHERE tenant_id = $1 AND email = $2 AND creado_en > now() - interval '1 hour'`,
      [clinica.tenantId, email]
    );
    if (cuantos.rows[0].n >= MAX_CODIGOS_POR_HORA) {
      return { espera: MINUTOS_DE_ESPERA };
    }

    // 3. El cliente, si existe. `propietario_id` queda nulo si no.
    //
    // No se mira cuántos son: con el mismo correo puede haber varias
    // fichas (familias) y eso se resuelve al validar. Acá solo hace
    // falta saber si hay alguna, para decidir si el correo sale.
    const duenos = await db.query<{ id: string }>(
      `SELECT id FROM propietarios
        WHERE tenant_id = $1 AND lower(btrim(email)) = $2
        ORDER BY creado_en`,
      [clinica.tenantId, email]
    );

    const codigo = generarCodigo();
    await db.query(
      `INSERT INTO app_cli_codigos
         (tenant_id, propietario_id, email, codigo_hash, vence_en, ip)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' minutes')::interval, $6)`,
      [
        clinica.tenantId,
        duenos.rows[0]?.id ?? null,
        email,
        sha256(codigo),
        String(MINUTOS_DE_VIGENCIA_DEL_CODIGO),
        ip,
      ]
    );

    return { codigo, hayCliente: duenos.rows.length > 0 };
  });

  if ("espera" in preparado) {
    return {
      ok: false,
      espera: true,
      minutos: preparado.espera,
      mensaje:
        `Por seguridad, hay que esperar ${preparado.espera} ` +
        `${preparado.espera === 1 ? "minuto" : "minutos"} antes de pedir otro código.`,
    };
  }

  // EL CORREO SALE FUERA DE LA TRANSACCIÓN, y solo si hay a quién
  // mandárselo. La respuesta es la misma en los dos casos: eso es lo que
  // no revela quién es cliente.
  if (preparado.hayCliente) {
    await conAlcanceTenant(clinica.tenantId, (db) =>
      enviarCorreoTransaccional(db, clinica.tenantId, email, "codigo_acceso_app", {
        codigo: preparado.codigo,
        minutos: MINUTOS_DE_VIGENCIA_DEL_CODIGO,
        nombreClinica: clinica.nombre,
      })
    );
  }

  return { ok: true };
}

// =====================================================================
// VALIDAR EL CÓDIGO Y ABRIR LA SESIÓN
// =====================================================================

export interface FichaParaElegir {
  id: string;
  nombre: string;
  mascotas: number;
}

export type ResultadoValidar =
  | { ok: true; token: string; venceEn: string; propietarioId: string; nombre: string }
  /** Varias fichas con el mismo correo: el cliente elige (punto 2). */
  | { ok: false; elegir: FichaParaElegir[] }
  | { ok: false; error: string; espera?: number };

/**
 * Valida el código y abre la sesión.
 *
 * `propietarioId` llega en la SEGUNDA llamada, cuando el correo
 * pertenece a varias fichas: la primera devuelve la lista y **no gasta
 * el código**, porque acertar el código no es el paso que falta.
 */
export async function validarCodigo(
  clinica: ClinicaDeLaApp,
  emailCrudo: string,
  codigo: string,
  opciones: { propietarioId?: string | null; agente?: string | null }
): Promise<ResultadoValidar> {
  const email = normalizarEmail(emailCrudo);
  const limpio = (codigo ?? "").replace(/\D/g, "");

  return conAlcanceTenant(clinica.tenantId, async (db) => {
    // La espera por intentos fallidos manda sobre todo lo demás.
    const bloqueo = await db.query<{ falta: number }>(
      `SELECT ceil(extract(epoch FROM (bloqueado_en + ($3 || ' minutes')::interval - now())) / 60)::int AS falta
         FROM app_cli_codigos
        WHERE tenant_id = $1 AND email = $2 AND bloqueado_en IS NOT NULL
          AND bloqueado_en > now() - ($3 || ' minutes')::interval
        ORDER BY bloqueado_en DESC LIMIT 1`,
      [clinica.tenantId, email, String(MINUTOS_DE_ESPERA)]
    );
    if (bloqueo.rows.length > 0) {
      const falta = Math.max(1, bloqueo.rows[0].falta);
      return {
        ok: false as const,
        espera: falta,
        error:
          `Se agotaron los intentos. Por seguridad, espere ${falta} ` +
          `${falta === 1 ? "minuto" : "minutos"} y pida un código nuevo.`,
      };
    }

    // EL ÚLTIMO CÓDIGO VIVO de este correo. Solo el último: pedir uno
    // nuevo invalida el anterior en la práctica, que es lo que la
    // pantalla dice al ofrecer «Reenviar código».
    const vivo = await db.query<{
      id: string;
      codigo_hash: string;
      intentos: number;
      propietario_id: string | null;
    }>(
      // `proposito = 'entrar'` NO ES DECORATIVO (fase 3, migración 244).
      // Desde que existe el cambio de correo hay dos clases de código
      // de seis dígitos en esta misma tabla, y sin este filtro el de
      // «confirme su correo nuevo» abriría sesión: le llega a una
      // dirección que TODAVÍA NO es de nadie —ese es el punto de
      // confirmarla— y cualquiera que la controle entraría a la cuenta
      // del cliente. El verificador de la fase 3 lo comprueba.
      `SELECT id, codigo_hash, intentos, propietario_id
         FROM app_cli_codigos
        WHERE tenant_id = $1 AND email = $2 AND proposito = 'entrar'
          AND usado_en IS NULL AND vence_en > now()
        ORDER BY creado_en DESC LIMIT 1`,
      [clinica.tenantId, email]
    );
    const fila = vivo.rows[0];
    if (!fila) {
      // MISMO MENSAJE para «nunca pidió código», «venció» y «ya se
      // usó»: distinguirlos le diría a quien prueba direcciones cuál de
      // ellas tiene un código en vuelo.
      return {
        ok: false as const,
        error: "Ese código no sirve o venció. Pida uno nuevo.",
      };
    }

    if (sha256(limpio) !== fila.codigo_hash) {
      const intentos = fila.intentos + 1;
      const seBloquea = intentos >= MAX_INTENTOS_POR_CODIGO;
      await db.query(
        `UPDATE app_cli_codigos
            SET intentos = $2, bloqueado_en = CASE WHEN $3 THEN now() ELSE bloqueado_en END
          WHERE id = $1`,
        [fila.id, intentos, seBloquea]
      );
      if (seBloquea) {
        return {
          ok: false as const,
          espera: MINUTOS_DE_ESPERA,
          error:
            `Se agotaron los intentos. Por seguridad, espere ${MINUTOS_DE_ESPERA} minutos y ` +
            `pida un código nuevo.`,
        };
      }
      const quedan = MAX_INTENTOS_POR_CODIGO - intentos;
      return {
        ok: false as const,
        error: `El código no coincide. Le ${quedan === 1 ? "queda" : "quedan"} ${quedan} ${quedan === 1 ? "intento" : "intentos"}.`,
      };
    }

    // CÓDIGO CORRECTO. Las fichas de este correo, ahora sí todas.
    const fichas = await db.query<{ id: string; nombre: string; mascotas: number }>(
      `SELECT p.id, p.nombre,
              (SELECT count(*)::int FROM pacientes pa
                WHERE pa.propietario_id = p.id AND pa.estado = 'activo') AS mascotas
         FROM propietarios p
        WHERE p.tenant_id = $1 AND lower(btrim(p.email)) = $2
        ORDER BY p.creado_en`,
      [clinica.tenantId, email]
    );

    if (fichas.rows.length === 0) {
      // Un código válido para un correo sin ficha solo puede pasar si la
      // ficha se borró entre el pedido y la validación. Se gasta el
      // código: ese código ya no sirve para nada.
      await db.query(`UPDATE app_cli_codigos SET usado_en = now() WHERE id = $1`, [fila.id]);
      return {
        ok: false as const,
        error: "Ese código no sirve o venció. Pida uno nuevo.",
      };
    }

    let elegida = fichas.rows[0];
    if (fichas.rows.length > 1) {
      if (!opciones.propietarioId) {
        // No se gasta el código: falta elegir, no acertar.
        return { ok: false as const, elegir: fichas.rows };
      }
      const pedida = fichas.rows.find((f) => f.id === opciones.propietarioId);
      if (!pedida) {
        // Pidió una ficha que NO es de este correo. No se dice cuál es
        // ni cuántas hay: se vuelve a ofrecer la lista legítima.
        return { ok: false as const, elegir: fichas.rows };
      }
      elegida = pedida;
    }

    const token = crypto.randomBytes(32).toString("base64url");
    await db.query(`UPDATE app_cli_codigos SET usado_en = now() WHERE id = $1`, [fila.id]);
    const sesion = await db.query<{ vence_en: string }>(
      `INSERT INTO app_cli_sesiones (tenant_id, propietario_id, token_hash, vence_en, agente)
       VALUES ($1, $2, $3, now() + ($4 || ' days')::interval, $5)
       RETURNING vence_en::text`,
      [
        clinica.tenantId,
        elegida.id,
        sha256(token),
        String(DIAS_DE_SESION),
        (opciones.agente ?? "").slice(0, 200) || null,
      ]
    );

    return {
      ok: true as const,
      token,
      venceEn: sesion.rows[0].vence_en,
      propietarioId: elegida.id,
      nombre: elegida.nombre,
    };
  });
}

// =====================================================================
// RESOLVER Y CERRAR
// =====================================================================

export interface SesionDeCliente {
  sesionId: string;
  tenantId: string;
  propietarioId: string;
}

/**
 * Resuelve una sesión a partir del token.
 *
 * Va contra el pool ADMINISTRATIVO por el mismo motivo que
 * `clinicaPorSlug`: todavía no se sabe de qué clínica es la sesión, así
 * que no hay `app.tenant_id` que poner. Lo que se devuelve es
 * exactamente eso —de qué clínica y de qué cliente—, y el middleware
 * abre la transacción con esos dos valores puestos.
 *
 * No devuelve ningún dato del cliente: resolver no es leer.
 */
export async function resolverSesion(token: string): Promise<SesionDeCliente | null> {
  if (!token || token.length < 20) return null;
  const r = await pool.query<{ id: string; tenant_id: string; propietario_id: string }>(
    `SELECT id, tenant_id, propietario_id FROM app_cli_sesiones
      WHERE token_hash = $1 AND cerrada_en IS NULL AND vence_en > now()`,
    [sha256(token)]
  );
  const f = r.rows[0];
  if (!f) return null;
  // `ultimo_uso_en` se escribe sin esperar: es una marca de actividad,
  // no un dato del que dependa la respuesta, y hacerla bloqueante
  // agregaría una escritura a cada lectura de la app.
  void pool
    .query(`UPDATE app_cli_sesiones SET ultimo_uso_en = now() WHERE id = $1`, [f.id])
    .catch((err) => console.error("app-cliente: no se pudo marcar el uso de la sesión", err));
  return { sesionId: f.id, tenantId: f.tenant_id, propietarioId: f.propietario_id };
}

export async function cerrarSesion(db: EjecutorSql, sesionId: string): Promise<void> {
  await db.query(`UPDATE app_cli_sesiones SET cerrada_en = now() WHERE id = $1`, [sesionId]);
}
