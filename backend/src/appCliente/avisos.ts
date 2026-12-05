import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL CENTRO DE AVISOS — fase 4, punto 2 (pantalla 16).
//
// ---------------------------------------------------------------------
// NO HAY TABLA DE AVISOS DE LA APP
// ---------------------------------------------------------------------
//
// `notificaciones` ya es el registro de todo lo que la clínica le avisó
// a cada cliente, con su tipo, su fecha, su paciente y su `leida`. El
// centro de avisos es ESA tabla, recortada a un cliente y agrupada por
// fecha.
//
// Una tabla propia habría sido el segundo lugar donde vive lo mismo, y
// el día que un aviso se marque leído en uno y no en el otro nadie
// sabría cuál creer. Además, el punto naranja de la campana saldría de
// un conteo y el correo de otro.
//
// ---------------------------------------------------------------------
// LO QUE NO SALIÓ, TAMPOCO SE MUESTRA
// ---------------------------------------------------------------------
//
// Un aviso bloqueado por consentimiento o por la franja horaria queda
// en `notificaciones` con estado **`fallida`** y el motivo en `error`.
// La clínica necesita verlo para entender por qué no salió; al CLIENTE
// no se le muestra, porque él no recibió nada y verlo en su lista le
// diría que la clínica le escribió cuando no lo hizo. Lo mismo con
// `encolada` (todavía no salió) y `vencida` (ya no sale).
//
// NO EXISTE UN ESTADO `bloqueada`: este comentario decía que sí, y era
// falso. El CHECK de `notificaciones.estado` admite `simulada`,
// `enviada`, `fallida`, `encolada`, `vencida` y `asistida`, y el
// bloqueo por consentimiento escribe `fallida` (ver
// `notificaciones.ts`). Lo encontró el verificador de la fase 4 al
// intentar insertar el estado que el comentario inventaba.
//
// `simulada` SÍ SE MUESTRA. Es lo que escribe una clínica de
// demostración, o el ambiente con los correos apagados: el correo no
// salió, pero el aviso dentro de la app ES la entrega, y esconderlo
// dejaría la pantalla 16 vacía justo en la clínica que existe para
// mostrarla.
// ---------------------------------------------------------------------

export type GrupoDeFecha = "hoy" | "semana" | "antes";

export interface AvisoDelCliente {
  id: string;
  tipo: string;
  titulo: string;
  detalle: string | null;
  pacienteId: string | null;
  paciente: string | null;
  fecha: string;
  leida: boolean;
  grupo: GrupoDeFecha;
  /** A dónde lleva el toque, dentro de la app. `null` si a ningún lado. */
  destino: string | null;
}

/**
 * A dónde lleva cada tipo de aviso.
 *
 * ES UN MAPA Y NO UN `switch` DISPERSO porque la pantalla no debería
 * saber de tipos de aviso: recibe el destino ya resuelto. Lo que no
 * está acá no lleva a ningún lado, y eso también es una respuesta —el
 * aviso de que el período de prueba terminó no tiene pantalla en la app
 * del cliente—.
 */
const DESTINO: Record<string, (a: { pacienteId: string | null }) => string | null> = {
  recordatorio_dosis: () => "/recetas",
  recordatorio_cita: () => "/citas",
  confirmacion_cita: () => "/citas",
  cita_confirmada_app: () => "/citas",
  cita_rechazada_app: () => "/citas",
  cita_otra_hora: () => "/citas",
  cita_cancelada_o_reprogramada: () => "/citas",
  solicitud_vencida: () => "/citas",
  vacunacion_proxima: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}` : null),
  desparasitacion_proxima: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}` : null),
  preventivo_por_vencer: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}` : null),
  resumen_preventivos: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}` : null),
  // LOS CÓDIGOS SON LOS DEL CHECK DE `notificaciones.tipo`, no los que
  // uno supondría. Acá decían `informe_publicado`,
  // `resultado_publicado`, `documento_publicado`, `seguimiento_dia_3` y
  // `aviso_reto`: CINCO claves que no existen, así que esos cinco avisos
  // no llevaban a ninguna parte y el toque no hacía nada. Un mapa con
  // claves inventadas no da error: simplemente nunca coincide. Lo
  // encontró la siembra de la demo al intentar escribir uno de esos
  // tipos y chocar con el CHECK.
  informe_disponible: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}/visitas` : null),
  resultado_laboratorio: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}/resultados` : null),
  documento_compartido: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}/documentos` : null),
  seguimiento_app: () => "/seguimiento",
  seguimiento_posterior_consulta: () => "/seguimiento",
  certificado_vacunas: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}/carne` : null),
  receta_emitida: (a) => (a.pacienteId ? `/mascotas/${a.pacienteId}/receta` : null),
  comprobante_electronico: () => "/paquetes-y-pagos",
  paquete_por_vencer: () => "/paquetes-y-pagos",
  paquete_agotado: () => "/paquetes-y-pagos",
  paquete_saldo_bajo: () => "/paquetes-y-pagos",
  paquete_sesion_programada: () => "/citas",
  cita_solicitada: () => "/citas",
  referido_premiado: () => "/invitar",
};

/**
 * «Hoy», «esta semana» o «antes», con el DÍA DE LA CLÍNICA.
 *
 * `dia` lo calcula la base convirtiendo `creado_en` a la zona del
 * tenant, y NO se recorta de la marca UTC. Recortarla era el defecto
 * que esto cierra: un aviso de las 20:55 en Costa Rica es 02:55 UTC del
 * día siguiente, así que la pantalla lo mostraba bajo «Esta semana» el
 * mismo rato en que llegó. Se vio en la demo, con el aviso recién
 * sembrado cayendo fuera de «Hoy».
 */
function grupoDe(dia: string, hoy: string): GrupoDeFecha {
  if (dia === hoy) return "hoy";
  const hace7 = new Date(`${hoy}T12:00:00Z`);
  hace7.setUTCDate(hace7.getUTCDate() - 7);
  return dia >= hace7.toISOString().slice(0, 10) ? "semana" : "antes";
}

export async function avisosDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  hoy: string,
  limite = 60
): Promise<{ avisos: AvisoDelCliente[]; sinLeer: number }> {
  const r = await db.query<{
    id: string;
    tipo: string;
    asunto: string;
    contenido: string;
    paciente_id: string | null;
    paciente: string | null;
    creado_en: string;
    dia: string;
    leida: boolean;
  }>(
    `SELECT n.id, n.tipo, n.asunto, n.contenido, n.paciente_id,
            pa.nombre AS paciente, n.creado_en::text, n.leida,
            (n.creado_en AT TIME ZONE COALESCE(t.zona_horaria, 'America/Costa_Rica'))::date::text
              AS dia
       FROM notificaciones n
       JOIN tenants t ON t.id = n.tenant_id
       LEFT JOIN pacientes pa ON pa.id = n.paciente_id
      WHERE n.tenant_id = $1
        AND n.destinatario_tipo = 'propietario'
        AND n.destinatario_id = $2
        -- SOLO LO QUE LE LLEGÓ. Ver el comentario del encabezado.
        AND n.estado IN ('enviada', 'simulada')
      ORDER BY n.creado_en DESC
      LIMIT $3`,
    [tenantId, propietarioId, limite]
  );

  const avisos = r.rows.map((f) => {
    const destino = DESTINO[f.tipo]?.({ pacienteId: f.paciente_id }) ?? null;
    return {
      id: f.id,
      tipo: f.tipo,
      titulo: f.asunto,
      // EL CONTENIDO DEL CORREO, RECORTADO A UNA LÍNEA. El correo tiene
      // saludo, cuerpo y despedida; la lista necesita el renglón que
      // dice de qué se trata.
      detalle: f.contenido ? f.contenido.replace(/\s+/g, " ").trim().slice(0, 120) : null,
      pacienteId: f.paciente_id,
      paciente: f.paciente,
      fecha: f.creado_en,
      leida: f.leida === true,
      grupo: grupoDe(f.dia, hoy),
      destino,
    };
  });

  return { avisos, sinLeer: avisos.filter((a) => !a.leida).length };
}

/** Cuántos no leídos: es el punto naranja de la campana en Inicio. */
export async function sinLeer(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<number> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM notificaciones
      WHERE tenant_id = $1 AND destinatario_tipo = 'propietario'
        AND destinatario_id = $2 AND estado IN ('enviada','simulada') AND NOT leida`,
    [tenantId, propietarioId]
  );
  return Number(r.rows[0]?.n ?? 0);
}

/**
 * Marcar como leído.
 *
 * `avisoId` nulo marca TODOS los del cliente: es el «marcar todo como
 * leído» de la pantalla. Y el `destinatario_id` está en el WHERE
 * siempre: sin eso, un identificador de otro cliente marcaría su aviso.
 */
export async function marcarLeido(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  avisoId: string | null
): Promise<number> {
  const r = await db.query(
    `UPDATE notificaciones
        SET leida = true, leida_en = now()
      WHERE tenant_id = $1 AND destinatario_tipo = 'propietario'
        AND destinatario_id = $2 AND NOT leida
        AND ($3::uuid IS NULL OR id = $3)`,
    [tenantId, propietarioId, avisoId]
  );
  return r.rowCount ?? 0;
}
