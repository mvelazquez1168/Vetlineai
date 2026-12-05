import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------
// NINGÚN CORREO SALE DE UNA CLÍNICA DE DEMOSTRACIÓN — prompt 21c,
// construido en la fase 1 de la app del cliente.
//
// ---------------------------------------------------------------------
// LO QUE FALTABA
// ---------------------------------------------------------------------
//
// El 21c pedía «correos apagados para esa clínica de forma permanente:
// ningún aviso, recordatorio ni campaña puede salir a direcciones
// @demo.vetlineai.com ni a ninguna otra». El relevamiento de la fase 0
// encontró que eso NO existía: `tenants.es_demostracion` (migración
// 164) la miraban **solo los seis guiones de siembra**, como guarda para
// no escribir datos inventados en una clínica real. Ninguna ruta de
// envío la consultaba.
//
// Lo que sí había era de AMBIENTE —`CORREOS_APAGADOS`,
// `CORREOS_SOLO_A`—, que apaga el servidor entero y no distingue
// clínicas. Sirve para el arranque de producción; no sirve para esto.
//
// Y el riesgo es concreto: la Clínica Demo Vetline está cargada con los
// datos ANONIMIZADOS de Medicavet. Las direcciones son
// `cliente.<n>@demo.vetlineai.com` —ese dominio no existe, así que
// rebotarían— pero el texto libre de los expedientes se reemplazó con
// `correo@demo.vetlineai.com` y nada garantiza que una dirección real no
// haya sobrevivido en una ficha que el anonimizador no cubrió. Un
// recordatorio de vacuna firmado por una clínica que no existe, a una
// persona real, no se puede desenviar.
//
// ---------------------------------------------------------------------
// POR QUÉ `es_demostracion` Y NO EL DOMINIO DEL DESTINATARIO
// ---------------------------------------------------------------------
//
// Filtrar `@demo.vetlineai.com` habría dejado pasar exactamente el caso
// peligroso: la dirección que NO quedó anonimizada. La pregunta correcta
// no es «¿a dónde va este correo?» sino «¿esta clínica es de verdad?», y
// eso lo sabe la clínica, no el destinatario.
//
// ---------------------------------------------------------------------
// LA ÚNICA EXCEPCIÓN
// ---------------------------------------------------------------------
//
// El código de acceso de la app del cliente, y solo a las direcciones de
// `app_cli_correos_prueba`. Sin esa excepción la app no se puede probar
// —el código ES la llave— y con ella, lo único que puede llegar a una
// casilla nuestra es un número de seis dígitos.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

/** Los tipos de correo que la lista de prueba puede desbloquear. */
export const TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA = new Set(["codigo_acceso_app"]);

export async function esClinicaDeDemostracion(
  db: EjecutorSql,
  tenantId: string
): Promise<boolean> {
  const r = await db.query<{ es_demostracion: boolean }>(
    `SELECT es_demostracion FROM tenants WHERE id = $1`,
    [tenantId]
  );
  // SIN FILA, NO SE BLOQUEA: un tenantId que no resuelve es otro
  // problema (y `resolverMarca` ya falla por su cuenta), no una clínica
  // de demostración. Bloquear acá escondería ese problema.
  return r.rows[0]?.es_demostracion === true;
}

export async function esDireccionDePrueba(db: EjecutorSql, email: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM app_cli_correos_prueba WHERE email = lower(btrim($1))`,
    [email]
  );
  return r.rows.length > 0;
}

export interface VeredictoDemostracion {
  bloquear: boolean;
  /** El motivo, tal como queda en `correos_enviados.error`. */
  motivo: string | null;
}

/**
 * ¿Sale este correo, siendo la clínica de demostración?
 *
 * Devuelve el veredicto y su motivo en vez de un booleano pelado: ese
 * motivo es lo que queda escrito en `correos_enviados`, y un registro
 * que dice «fallido» sin decir por qué es un registro que no sirve para
 * nada seis meses después.
 */
export async function veredictoDeDemostracion(
  db: EjecutorSql,
  tenantId: string | null,
  tipo: string,
  destinatario: string
): Promise<VeredictoDemostracion> {
  // Sin clínica no hay clínica de demostración: son los correos de la
  // plataforma (alta, soporte, saldo del proveedor).
  if (!tenantId) return { bloquear: false, motivo: null };
  if (!(await esClinicaDeDemostracion(db, tenantId))) return { bloquear: false, motivo: null };

  if (TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA.has(tipo)) {
    if (await esDireccionDePrueba(db, destinatario)) return { bloquear: false, motivo: null };
    return {
      bloquear: true,
      motivo:
        `Clínica de demostración: "${tipo}" solo puede salir a una dirección de la lista de ` +
        `prueba (app_cli_correos_prueba), y esta no está.`,
    };
  }

  return {
    bloquear: true,
    motivo:
      "Clínica de demostración: ningún aviso, recordatorio ni campaña sale de esta clínica " +
      "(prompt 21c). Sus datos son anonimizados y la clínica no existe.",
  };
}
