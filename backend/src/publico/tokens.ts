import { randomBytes, createHash } from "node:crypto";
import { Pool, PoolClient } from "pg";
import { pool } from "../db";

// ---------------------------------------------------------------------
// PÁGINAS PÚBLICAS POR TOKEN — prompt 15a, §8.
//
// UNA SOLA INFRAESTRUCTURA para la encuesta de recomendación, la
// respuesta del día 3 de la bienvenida, la calificación de la visita y
// la sugerencia espontánea. Y lista para las que vengan: la app del
// cliente (17) y las confirmaciones.
//
// ---------------------------------------------------------------------
// LAS CUATRO REGLAS DE UN ENLACE PÚBLICO
// ---------------------------------------------------------------------
//
// 1. SE GUARDA EL HASH, NO EL TOKEN. Si la base se filtra, los enlaces
//    no sirven. El token en claro existe en el momento de crearlo y en
//    el correo, y en ningún otro lado. Es el mismo criterio que la firma
//    remota del consentimiento.
//
// 2. UN SOLO USO Y CON VENCIMIENTO. Catorce días para la encuesta: el
//    cliente que contesta un mes después contesta sobre otra visita.
//    LA EXCEPCIÓN ES `baja_avisos`, que no es una respuesta sino un
//    interruptor; el motivo está escrito al lado del tipo.
//
// 3. EL TENANT SE RESUELVE DESDE EL TOKEN. No hay sesión, así que la
//    lectura del token se hace SIN alcance y después se entra al alcance
//    de ese tenant. La política de RLS de `pub_tokens` está escrita
//    para exactamente eso: deja leer sin alcance y exige alcance para
//    escribir.
//
// 4. NO SE EXPONE MÁS QUE EL NOMBRE DE LA MASCOTA. La página pública
//    muestra el nombre de la clínica, su marca y el nombre de la
//    mascota. Nada de teléfonos, correos, direcciones ni historial: un
//    enlace que circula por WhatsApp no puede ser una ventana al
//    expediente.
//
// ---------------------------------------------------------------------
// EL LÍMITE DE INTENTOS
// ---------------------------------------------------------------------
//
// Cada apertura suma uno y al llegar al tope del tipo el enlace se
// cierra —veinte para los de respuesta, cien para la baja—. No es
// protección contra fuerza bruta —32 bytes de entropía no se tantean—:
// es protección contra un enlace que se compartió en un grupo y empieza
// a recibir visitas de gente que no es el cliente.
// ---------------------------------------------------------------------

export type TipoToken =
  | "nps"
  | "seguimiento_dia3"
  | "calificacion"
  | "voz"
  /**
   * LA PÁGINA DE BAJA DE AVISOS — los recordatorios del arranque.
   *
   * Rompe a propósito DOS de las cuatro reglas de arriba, y las dos por
   * el mismo motivo: no es una respuesta, es un interruptor.
   *
   *   · **NO ES DE UN SOLO USO.** `marcarUsado` no se llama nunca para
   *     este tipo. Quien se dio de baja por error tiene que poder
   *     volver a entrar al mismo enlace y deshacerlo; un enlace quemado
   *     lo obligaría a llamar a la clínica para que lo reactive a mano.
   *
   *   · **VIVE MUCHO MÁS.** Un recordatorio se lee la semana que viene
   *     o en marzo, y un enlace de baja vencido en un correo que sigue
   *     en la bandeja es peor que no tenerlo: la persona hace clic para
   *     que paren los avisos y le contestamos que el enlace venció.
   */
  | "baja_avisos";

const DIAS_DE_VIDA: Record<TipoToken, number> = {
  nps: 14,
  seguimiento_dia3: 7,
  calificacion: 14,
  // La sugerencia espontánea vive más: el cliente la abre cuando tiene
  // algo que decir, no cuando nosotros se lo pedimos.
  voz: 60,
  // Más de un año: cubre cualquier correo que siga en una bandeja.
  baja_avisos: 400,
};

/**
 * El tope de aperturas, por tipo.
 *
 * Veinte para los cuatro de respuesta, por lo de arriba: un enlace que
 * se compartió en un grupo se cierra.
 *
 * Para la baja, cien. El mismo enlace es el que la deshace, así que
 * alguien que dude puede entrar varias veces; y cerrarle la puerta a
 * quien pide que paren los avisos es exactamente lo que no se puede
 * hacer. El tope sigue existiendo —no es ilimitado— porque el enlace
 * identifica a una persona.
 */
const MAX_INTENTOS_POR_TIPO: Record<TipoToken, number> = {
  nps: 20,
  seguimiento_dia3: 20,
  calificacion: 20,
  voz: 20,
  baja_avisos: 100,
};

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface TokenCreado {
  id: string;
  /** El token EN CLARO. Solo existe acá y en el mensaje. */
  token: string;
  venceEn: Date;
}

export async function crearToken(
  // `Pool` TAMBIÉN, no solo `PoolClient`: el enlace de baja se crea
  // desde el job diario, que corre sin request y usa el pool crudo. Es
  // un solo INSERT y se comporta igual en los dos.
  db: Pool | PoolClient,
  tenantId: string,
  datos: {
    tipo: TipoToken;
    propietarioId: string;
    pacienteId?: string | null;
    atencionId?: string | null;
    /** Lo que la página necesita mostrar, congelado. */
    datos?: Record<string, unknown> | null;
    diasDeVida?: number;
  }
): Promise<TokenCreado> {
  const token = randomBytes(32).toString("base64url");
  const dias = datos.diasDeVida ?? DIAS_DE_VIDA[datos.tipo];
  const r = await db.query<{ id: string; vence_en: Date }>(
    `INSERT INTO pub_tokens
       (tenant_id, tipo, token_hash, propietario_id, paciente_id, atencion_id, datos, vence_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb, now() + ($8::int || ' days')::interval)
     RETURNING id, vence_en`,
    [
      tenantId,
      datos.tipo,
      hash(token),
      datos.propietarioId,
      datos.pacienteId ?? null,
      datos.atencionId ?? null,
      datos.datos ? JSON.stringify(datos.datos) : null,
      dias,
    ]
  );
  return { id: r.rows[0].id, token, venceEn: r.rows[0].vence_en };
}

export class TokenInvalido extends Error {}

export interface TokenAbierto {
  id: string;
  tenantId: string;
  tipo: TipoToken;
  propietarioId: string | null;
  pacienteId: string | null;
  atencionId: string | null;
  datos: Record<string, unknown> | null;
  usadoEn: Date | null;
  /** Lo que la página puede mostrar, y nada más. */
  clinica: { nombre: string; logoUrl: string | null };
  mascota: string | null;
}

/**
 * Abre un token y devuelve lo MÍNIMO que la página necesita.
 *
 * SE LEE CON EL POOL Y NO CON UN CLIENTE CON ALCANCE: no hay sesión y el
 * tenant es justamente lo que hay que averiguar. Es el mismo camino que
 * la verificación del certificado de vacunas.
 *
 * NO FALLA CON «usado» ni con «vencido» de forma distinta a propósito:
 * las dos cosas se informan, porque el cliente que llega a un enlace
 * vencido necesita saber que no es su culpa.
 */
export async function abrirToken(token: string): Promise<TokenAbierto> {
  const r = await pool.query<{
    id: string;
    tenant_id: string;
    tipo: TipoToken;
    propietario_id: string | null;
    paciente_id: string | null;
    atencion_id: string | null;
    datos: Record<string, unknown> | null;
    usado_en: Date | null;
    vence_en: Date;
    intentos: number;
    clinica: string;
    logo_url: string | null;
    mascota: string | null;
  }>(
    `SELECT p.id, p.tenant_id, p.tipo, p.propietario_id, p.paciente_id, p.atencion_id,
            p.datos, p.usado_en, p.vence_en, p.intentos,
            t.nombre AS clinica, t.logo_url,
            pa.nombre AS mascota
       FROM pub_tokens p
       JOIN tenants t ON t.id = p.tenant_id
       LEFT JOIN pacientes pa ON pa.id = p.paciente_id
      WHERE p.token_hash = $1`,
    [hash(token)]
  );

  if (r.rows.length === 0) {
    // MISMO MENSAJE PARA «no existe» Y PARA «mal escrito»: distinguirlos
    // le diría a quien tantea si va bien o mal.
    throw new TokenInvalido("Este enlace no es válido.");
  }
  const f = r.rows[0];

  if (f.intentos >= MAX_INTENTOS_POR_TIPO[f.tipo]) {
    throw new TokenInvalido(
      "Este enlace se cerró por demasiados intentos. Pídale otro a la clínica."
    );
  }
  await pool.query(`UPDATE pub_tokens SET intentos = intentos + 1 WHERE id = $1`, [f.id]);

  if (new Date(f.vence_en) < new Date()) {
    throw new TokenInvalido(
      "Este enlace ya venció. Si quiere contarnos cómo le fue, escríbanos directamente."
    );
  }

  return {
    id: f.id,
    tenantId: f.tenant_id,
    tipo: f.tipo,
    propietarioId: f.propietario_id,
    pacienteId: f.paciente_id,
    atencionId: f.atencion_id,
    datos: f.datos,
    usadoEn: f.usado_en,
    clinica: { nombre: f.clinica, logoUrl: f.logo_url },
    mascota: f.mascota,
  };
}

/**
 * Marca el token como usado.
 *
 * SE LLAMA DENTRO DE LA MISMA TRANSACCIÓN que guarda la respuesta. Si se
 * llamara antes, una respuesta que falla al guardarse dejaría el enlace
 * quemado sin haber registrado nada; si se llamara después y fuera de la
 * transacción, dos envíos simultáneos guardarían dos respuestas.
 */
export async function marcarUsado(db: PoolClient, tokenId: string): Promise<void> {
  const r = await db.query(
    `UPDATE pub_tokens SET usado_en = now() WHERE id = $1 AND usado_en IS NULL`,
    [tokenId]
  );
  if (r.rowCount === 0) {
    throw new TokenInvalido("Esta respuesta ya se registró. Gracias de nuevo.");
  }
}

/**
 * El enlace completo, con la URL del frontend.
 *
 * `FRONTEND_URL` es la variable propia que quedó del trabajo del 07 —no
 * `CORS_ORIGIN`, que es otra cosa—, y es la misma que usan los demás
 * correos.
 */
export function enlacePublico(tipo: TipoToken, token: string): string {
  const base = (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/+$/, "");
  const ruta =
    tipo === "nps"
      ? "encuesta"
      : tipo === "seguimiento_dia3"
        ? "seguimiento"
        : tipo === "calificacion"
          ? "calificar"
          : tipo === "baja_avisos"
            ? "avisos"
            : "sugerencia";
  return `${base}/r/${ruta}/${token}`;
}
