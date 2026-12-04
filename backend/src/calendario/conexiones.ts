import { Pool, PoolClient } from "pg";
import { config } from "../config";
import { ConexionDeCalendario } from "./proveedorCalendario";
import { proveedorCalendarioActivo } from "./proveedorCalendarioActivo";

// ---------------------------------------------------------------------
// LAS CONEXIONES DE CALENDARIO: guardarlas con los tokens cifrados,
// leerlas para usarlas, y NUNCA devolver un token por la API.
//
// Toda lectura y escritura de `cal_conexiones` pasa por acá, por el
// mismo motivo que `facturacion/credenciales.ts`: si cada ruta hiciera
// su propio SELECT, bastaría con que una se olvidara de excluir una
// columna para publicar el token de acceso al calendario de alguien.
//
// EL CIFRADO LO HACE POSTGRES con `pgp_sym_encrypt` (pgcrypto), no
// TypeScript, y es el mismo criterio ya argumentado en la migración 091:
// así el cifrado es el ÚNICO camino de escritura. Un script de
// mantenimiento que haga un INSERT directo no puede dejar un token en
// claro sin que falle el tipo de la columna (`BYTEA`).
// ---------------------------------------------------------------------

type Ejecutor = Pool | PoolClient;

/**
 * La clave de cifrado.
 *
 * SE REUSA `FE_CR_CLAVE_CIFRADO` y no se inventa una variable nueva.
 * Motivo: es la clave del ambiente para los secretos de las clínicas, ya
 * está documentada y ya se respalda. Una segunda variable duplicaría el
 * procedimiento de rotación y el día que alguien rote una y no la otra,
 * la mitad de los secretos quedan ilegibles sin que nada avise.
 *
 * Solo hace falta cuando hay tokens que guardar: con el proveedor
 * simulado los tokens también se cifran —el camino tiene que ser el
 * mismo que en producción, o no está probado—, así que la clave se
 * exige igual. Es un valor de desarrollo, no un secreto real.
 */
function claveCifrado(): string {
  if (!config.feCrClaveCifrado || config.feCrClaveCifrado.length < 16) {
    throw new Error(
      "FE_CR_CLAVE_CIFRADO no está configurada (o tiene menos de 16 caracteres). Es la clave que protege los tokens del calendario: sin ella nadie puede conectar su calendario."
    );
  }
  return config.feCrClaveCifrado;
}

/** Lo único de una conexión que se puede publicar por la API. */
export interface ConexionPublica {
  id: string;
  personaId: string;
  personaNombre: string;
  proveedor: string;
  cuenta: string | null;
  calendarioId: string | null;
  estado: "conectado" | "con_errores" | "desconectado";
  ultimoError: string | null;
  ultimaSyncEn: string | null;
  ultimaReconciliacionEn: string | null;
  incluirCliente: boolean;
  /** Si los avisos push están activos. En desarrollo siempre `false`. */
  avisosPush: boolean;
  /**
   * Cuándo llegó el último aviso del proveedor, o `null` si no llegó
   * ninguno.
   *
   * NO ES `ultimaSyncEn`. Esa la refresca también la corrida de cada dos
   * minutos, así que no sirve para saber si los avisos al instante
   * funcionan: se vería igual de fresca con el canal cerrado.
   */
  ultimoAvisoPushEn: string | null;
  pendientesEnCola: number;
}

const COLUMNAS_PUBLICAS = `
  c.id, c.persona_id, c.proveedor, c.cuenta, c.calendario_id, c.estado,
  c.ultimo_error, c.ultima_sync_en, c.ultima_reconciliacion_en,
  c.incluir_cliente, (c.canal_id IS NOT NULL) AS avisos_push,
  c.ultimo_aviso_push_en,
  p.nombre AS persona_nombre,
  (SELECT count(*)::int FROM cal_cola q
    WHERE q.conexion_id = c.id AND q.estado = 'pendiente') AS pendientes`;

function aPublica(f: any): ConexionPublica {
  return {
    id: f.id,
    personaId: f.persona_id,
    personaNombre: f.persona_nombre,
    proveedor: f.proveedor,
    cuenta: f.cuenta,
    calendarioId: f.calendario_id,
    estado: f.estado,
    ultimoError: f.ultimo_error,
    ultimaSyncEn: f.ultima_sync_en ? new Date(f.ultima_sync_en).toISOString() : null,
    ultimoAvisoPushEn: f.ultimo_aviso_push_en
      ? new Date(f.ultimo_aviso_push_en).toISOString()
      : null,
    ultimaReconciliacionEn: f.ultima_reconciliacion_en
      ? new Date(f.ultima_reconciliacion_en).toISOString()
      : null,
    incluirCliente: f.incluir_cliente,
    avisosPush: f.avisos_push,
    pendientesEnCola: f.pendientes ?? 0,
  };
}

/** La conexión de una persona, sin tokens. Para su propia pantalla. */
export async function conexionDe(
  db: Ejecutor,
  tenantId: string,
  personaId: string
): Promise<ConexionPublica | null> {
  const r = await db.query(
    `SELECT ${COLUMNAS_PUBLICAS}
       FROM cal_conexiones c JOIN personas p ON p.id = c.persona_id
      WHERE c.tenant_id = $1 AND c.persona_id = $2
      ORDER BY c.creado_en DESC LIMIT 1`,
    [tenantId, personaId]
  );
  return r.rows[0] ? aPublica(r.rows[0]) : null;
}

/** Todas las conexiones de la clínica, sin tokens. Para el administrador. */
export async function conexionesDeLaClinica(
  db: Ejecutor,
  tenantId: string
): Promise<ConexionPublica[]> {
  const r = await db.query(
    `SELECT ${COLUMNAS_PUBLICAS}
       FROM cal_conexiones c JOIN personas p ON p.id = c.persona_id
      WHERE c.tenant_id = $1
      ORDER BY p.nombre`,
    [tenantId]
  );
  return r.rows.map(aPublica);
}

/**
 * La conexión CON sus tokens descifrados. Para la sincronización.
 *
 * No se exporta un «leer todas con tokens»: cada uso pide la conexión
 * que va a tocar. Un listado con tokens es un listado que alguien
 * termina registrando en un log.
 */
export async function conexionConTokens(
  db: Ejecutor,
  conexionId: string
): Promise<ConexionDeCalendario | null> {
  const r = await db.query(
    `SELECT id, tenant_id, persona_id, proveedor, cuenta, calendario_id,
            pgp_sym_decrypt(token_acceso, $2) AS token_acceso,
            pgp_sym_decrypt(token_refresco, $2) AS token_refresco,
            token_expira, sync_token, version_vista::text AS version_vista,
            canal_id, canal_recurso, canal_expira, incluir_cliente
       FROM cal_conexiones WHERE id = $1`,
    [conexionId, claveCifrado()]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id,
    tenantId: f.tenant_id,
    personaId: f.persona_id,
    proveedor: f.proveedor,
    cuenta: f.cuenta,
    calendarioId: f.calendario_id,
    tokenAcceso: f.token_acceso,
    tokenRefresco: f.token_refresco,
    tokenExpira: f.token_expira,
    syncToken: f.sync_token,
    versionVista: f.version_vista ?? "0",
    canalId: f.canal_id,
    canalRecurso: f.canal_recurso,
    canalExpira: f.canal_expira,
    incluirCliente: f.incluir_cliente,
  };
}

/**
 * Guarda los tokens de una conexión recién autorizada.
 *
 * `ON CONFLICT (persona_id, proveedor)` porque reconectar no debe crear
 * una segunda conexión: la persona tendría dos calendarios recibiendo
 * las mismas citas y solo una de las dos se mantendría al día.
 */
export async function guardarConexion(
  db: Ejecutor,
  datos: {
    tenantId: string;
    personaId: string;
    proveedor: string;
    cuenta: string | null;
    tokenAcceso: string;
    tokenRefresco: string | null;
    tokenExpira: Date | null;
    calendarioId: string | null;
  }
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO cal_conexiones (
       tenant_id, persona_id, proveedor, cuenta,
       token_acceso, token_refresco, token_expira, calendario_id, estado
     ) VALUES ($1, $2, $3, $4,
       pgp_sym_encrypt($5, $9), CASE WHEN $6::text IS NULL THEN NULL ELSE pgp_sym_encrypt($6, $9) END,
       $7, $8, 'conectado')
     ON CONFLICT (persona_id, proveedor) DO UPDATE SET
       cuenta = EXCLUDED.cuenta,
       token_acceso = EXCLUDED.token_acceso,
       /* El refresco solo se reemplaza si vino uno nuevo: Google no
          siempre lo manda al reautorizar, y sobrescribirlo con NULL
          dejaría la conexión muerta a la hora. */
       token_refresco = COALESCE(EXCLUDED.token_refresco, cal_conexiones.token_refresco),
       token_expira = EXCLUDED.token_expira,
       calendario_id = COALESCE(EXCLUDED.calendario_id, cal_conexiones.calendario_id),
       estado = 'conectado', ultimo_error = NULL,
       actualizado_en = now()
     RETURNING id`,
    [
      datos.tenantId,
      datos.personaId,
      datos.proveedor,
      datos.cuenta,
      datos.tokenAcceso,
      datos.tokenRefresco,
      datos.tokenExpira,
      datos.calendarioId,
      claveCifrado(),
    ]
  );
  return r.rows[0].id;
}

/** Renueva solo el token de acceso, tras un refresco. */
export async function actualizarTokenAcceso(
  db: Ejecutor,
  conexionId: string,
  tokenAcceso: string,
  expira: Date | null
): Promise<void> {
  await db.query(
    `UPDATE cal_conexiones
        SET token_acceso = pgp_sym_encrypt($2, $4), token_expira = $3, actualizado_en = now()
      WHERE id = $1`,
    [conexionId, tokenAcceso, expira, claveCifrado()]
  );
}

/**
 * El token de acceso vigente, refrescándolo si hace falta.
 *
 * SE REFRESCA CON UN MINUTO DE MARGEN y no justo al vencer: entre que se
 * decide usarlo y que llega a Google pasa una llamada de red, y un token
 * que vence en el camino es un 401 que se registra como «acceso
 * perdido» y le pide al médico reconectar sin motivo.
 */
export async function conTokenVigente(
  db: Ejecutor,
  conexion: ConexionDeCalendario
): Promise<ConexionDeCalendario> {
  const vence = conexion.tokenExpira ? conexion.tokenExpira.getTime() : null;
  if (vence !== null && vence - Date.now() > 60_000) return conexion;
  if (!conexion.tokenRefresco) return conexion;
  const proveedor = proveedorCalendarioActivo();
  const { tokenAcceso, expiraEn } = await proveedor.refrescar(conexion.tokenRefresco);
  await actualizarTokenAcceso(db, conexion.id, tokenAcceso, expiraEn);
  return { ...conexion, tokenAcceso, tokenExpira: expiraEn };
}

/** Qué calendario de la cuenta se usa, y si el nombre del cliente va en el evento. */
export async function configurarConexion(
  db: Ejecutor,
  tenantId: string,
  personaId: string,
  datos: { calendarioId?: string; incluirCliente?: boolean }
): Promise<void> {
  await db.query(
    `UPDATE cal_conexiones
        SET calendario_id = COALESCE($3, calendario_id),
            incluir_cliente = COALESCE($4, incluir_cliente),
            actualizado_en = now()
      WHERE tenant_id = $1 AND persona_id = $2`,
    [tenantId, personaId, datos.calendarioId ?? null, datos.incluirCliente ?? null]
  );
}

/**
 * Desconecta: revoca afuera, **borra los tokens** y deja la conexión
 * marcada.
 *
 * NO SE BORRA LA FILA. Si se borrara, se iría con ella `cal_eventos` por
 * CASCADE, y entonces los eventos que ya están en el calendario del
 * médico quedarían huérfanos: nadie podría borrarlos si reconecta, y
 * aparecerían duplicados. Con la fila marcada `desconectado` y sin
 * tokens, el mapeo sigue sirviendo para limpiar.
 *
 * La revocación afuera puede fallar —Google caído— y **no frena nada**:
 * los tokens se borran igual. Dejar una conexión viva porque el
 * proveedor no contestó es lo contrario de lo que pidió la persona.
 */
export async function desconectar(
  db: Ejecutor,
  tenantId: string,
  personaId: string
): Promise<{ desconectada: boolean }> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM cal_conexiones
      WHERE tenant_id = $1 AND persona_id = $2 AND estado <> 'desconectado'`,
    [tenantId, personaId]
  );
  const fila = r.rows[0];
  if (!fila) return { desconectada: false };

  const conexion = await conexionConTokens(db, fila.id);
  if (conexion) {
    const proveedor = proveedorCalendarioActivo();
    await proveedor.cerrarCanal(conexion).catch(() => undefined);
    await proveedor.revocar(conexion).catch(() => undefined);
  }
  await db.query(
    `UPDATE cal_conexiones
        SET estado = 'desconectado',
            token_acceso = NULL, token_refresco = NULL, token_expira = NULL,
            sync_token = NULL, canal_id = NULL, canal_recurso = NULL, canal_expira = NULL,
            ultimo_error = NULL, actualizado_en = now()
      WHERE id = $1`,
    [fila.id]
  );
  // Lo que quedaba por mandar ya no tiene a dónde ir.
  await db.query(
    `UPDATE cal_cola SET estado = 'error', ultimo_error = 'La conexión se desconectó.', actualizado_en = now()
      WHERE conexion_id = $1 AND estado = 'pendiente'`,
    [fila.id]
  );
  await db.query(
    `INSERT INTO cal_bitacora (tenant_id, conexion_id, tipo, detalle)
     VALUES ($1, $2, 'desconectada', 'La persona desconectó su calendario. Tokens borrados.')`,
    [tenantId, fila.id]
  );
  return { desconectada: true };
}

/** Deja escrito un error de sincronización, visible en la pantalla. */
export async function marcarError(
  db: Ejecutor,
  conexionId: string,
  mensaje: string,
  accesoPerdido: boolean
): Promise<void> {
  await db.query(
    `UPDATE cal_conexiones
        SET estado = 'con_errores', ultimo_error = $2, actualizado_en = now(),
            /* Si se perdió el acceso, los tokens ya no sirven: se
               borran. Guardar un token que Google rechaza solo sirve
               para reintentar contra una puerta cerrada. */
            token_acceso = CASE WHEN $3 THEN NULL ELSE token_acceso END,
            token_refresco = CASE WHEN $3 THEN NULL ELSE token_refresco END
      WHERE id = $1`,
    [conexionId, mensaje.slice(0, 1000), accesoPerdido]
  );
}
