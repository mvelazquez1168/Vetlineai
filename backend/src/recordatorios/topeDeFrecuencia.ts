import { Pool, PoolClient } from "pg";
import { politicaNumero } from "../clinica/politicas";

// EL MISMO TIPO QUE `crm/consentimientos.ts`, porque el tope se consulta
// desde ahí y desde los jobs: unos traen cliente de transacción y otros
// el pool a secas.
type EjecutorSql = Pool | PoolClient;

// ---------------------------------------------------------------------
// UN MENSAJE POR CLIENTE POR SEMANA — pedido para el lunes 14
// ---------------------------------------------------------------------
//
// EL DEFECTO QUE CIERRA, medido el 11 de diciembre en
// `fidelizacion/motor.ts:159-174`: el único corte de frecuencia que
// existía miraba las campañas del CRM **y solo cuando la finalidad era
// `promociones`**. Como la bienvenida y la recuperación están marcadas
// `salud`, pasaban por encima. Un cliente podía recibir el recordatorio
// de la vacuna y la recuperación el mismo día.
//
// Acá el tope es UNO SOLO y mira TODOS los envíos automáticos:
// recordatorios de salud, fidelización, campañas y WhatsApp asistido.
//
// LA PRIORIDAD ES DE SALUD, y por eso este módulo vive en
// `recordatorios/` y no en `fidelizacion/`: quien pregunta primero es
// el envío de salud, que además agrupa todas las dosis del cliente en
// un solo mensaje. Lo de fidelización pregunta después y se encuentra
// con que la semana ya está ocupada — que es exactamente lo pedido:
// «si un cliente tiene recordatorio de vacuna y bienvenida la misma
// semana, sale el de vacuna y la bienvenida se pospone».
//
// SE POSPONE, NO SE PIERDE. El que no entra esta semana sigue en la
// cola y entra la que viene; la vista previa lo muestra aparte para
// que nadie crea que el sistema lo ignoró.
// ---------------------------------------------------------------------

/** La política configurable, con su valor por omisión. */
export const POLITICA_TOPE_DIAS = "envios.dias_entre_mensajes_por_cliente";

/** Una semana. Es lo que pidió Miguel y lo que la clínica entiende. */
const DIAS_POR_OMISION = 7;

export interface TopeSemanal {
  activo: boolean;
  diasEntreMensajes: number;
}

export async function topeSemanal(db: EjecutorSql, tenantId: string): Promise<TopeSemanal> {
  // POR EL MECANISMO DE POLITICAS QUE YA EXISTE, no por una tabla
  // propia. `politicaNumero` mira el valor de la clinica, el de la
  // columna anterior y el del catalogo, en ese orden; una consulta
  // directa se saltaria los tres niveles.
  //
  // Si la politica todavia no esta sembrada, `politica()` lanza. Eso es
  // correcto en el resto del sistema —una politica que no existe es un
  // error de siembra— pero acá no puede tumbar un envio: sin tope
  // configurado, el comportamiento seguro es el de siempre, que es el
  // que ya tenia la clinica antes de que esto existiera.
  let dias = DIAS_POR_OMISION;
  try {
    dias = await politicaNumero(db as PoolClient, tenantId, POLITICA_TOPE_DIAS);
  } catch {
    dias = DIAS_POR_OMISION;
  }
  // CERO APAGA EL TOPE, y eso tiene que poder decirse: una clínica
  // chica que manda tres mensajes por mes no necesita el freno, y
  // obligarla a tenerlo la dejaría sin avisar.
  return {
    activo: Number.isFinite(dias) && dias > 0,
    diasEntreMensajes: Number.isFinite(dias) && dias > 0 ? dias : 0,
  };
}

export interface UltimoEnvio {
  cuando: string;
  diasDesde: number;
  origen: string | null;
}

/**
 * El último mensaje automático que recibió este cliente, venga de donde
 * venga.
 *
 * MIRA LAS TRES FUENTES, porque el cliente recibe de las tres y a él no
 * le importa cuál tabla lo generó: `correos_enviados` (recordatorios,
 * fidelización y transaccionales), `notificaciones` (los avisos del
 * sistema) y `wa_envios` (el WhatsApp asistido, que también es un
 * mensaje que llega).
 *
 * NO CUENTA LO FRENADO NI LO SIMULADO: si el correo no salió, el
 * cliente no recibió nada, y bloquear el de la semana que viene por un
 * mensaje que nunca existió sería dejarlo sin avisos dos semanas.
 */
export async function ultimoEnvioAlCliente(
  db: EjecutorSql,
  tenantId: string,
  propietarioId: string
): Promise<UltimoEnvio | null> {
  const r = await db.query<{ cuando: string; dias: string; origen: string | null }>(
    `WITH todos AS (
       -- CADA TABLA CON SU COLUMNA REAL, y no son las mismas: esto lo
       -- encontro el verificador. correos_enviados marca el resultado
       -- en resultado y la fecha en enviado_en; notificaciones
       -- usa estado y guarda al dueno en destinatario_id con
       -- destinatario_tipo, no en una columna propietario_id.
       SELECT ce.enviado_en AS cuando, ce.tipo AS origen
         FROM correos_enviados ce
        WHERE ce.tenant_id = $1 AND ce.propietario_id = $2
          -- SOLO LO QUE SALIO. 'simulado', 'frenado' y 'fallido' no
          -- llegaron a nadie, y con CORREOS_APAGADOS=1 —como esta
          -- Medicavet hoy— TODO queda simulado: si contaran, el tope
          -- frenaria la primera semana entera por correos que nunca se
          -- mandaron.
          AND ce.resultado = 'enviado' AND ce.enviado_en IS NOT NULL
       UNION ALL
       SELECT COALESCE(n.enviada_en, n.creado_en), n.tipo
         FROM notificaciones n
        WHERE n.tenant_id = $1
          AND n.destinatario_tipo = 'propietario' AND n.destinatario_id = $2
          -- 'asistida' TAMBIEN CUENTA: es el WhatsApp que alguien de la
          -- clinica mando a mano. Al cliente le llego igual.
          AND n.estado IN ('enviada', 'asistida')
       UNION ALL
       SELECT w.enviado_en, 'whatsapp'
         FROM wa_envios w
        WHERE w.tenant_id = $1 AND w.propietario_id = $2
          AND w.estado = 'enviado' AND w.enviado_en IS NOT NULL
     )
     SELECT cuando::text AS cuando,
            EXTRACT(day FROM now() - cuando)::int::text AS dias,
            origen
       FROM todos
      WHERE cuando IS NOT NULL
      ORDER BY cuando DESC
      LIMIT 1`,
    [tenantId, propietarioId]
  );
  if (r.rows.length === 0) return null;
  return {
    cuando: r.rows[0].cuando,
    diasDesde: Number(r.rows[0].dias),
    origen: r.rows[0].origen,
  };
}

export interface VeredictoDelTope {
  puede: boolean;
  motivo: string | null;
}

/**
 * ¿Se le puede mandar un mensaje automático a este cliente hoy?
 *
 * `finalidad` NO cambia el tope —ése es el defecto que esto cierra—,
 * pero sí el ORDEN en que se pregunta: el envío de salud corre primero
 * en el día, así que cuando la fidelización pregunta, la semana ya
 * está ocupada por lo importante.
 */
export async function puedeMandarHoy(
  db: EjecutorSql,
  tenantId: string,
  propietarioId: string
): Promise<VeredictoDelTope> {
  const tope = await topeSemanal(db, tenantId);
  if (!tope.activo) return { puede: true, motivo: null };
  const ultimo = await ultimoEnvioAlCliente(db, tenantId, propietarioId);
  if (ultimo === null) return { puede: true, motivo: null };
  if (ultimo.diasDesde >= tope.diasEntreMensajes) return { puede: true, motivo: null };
  return {
    puede: false,
    motivo:
      `Ya recibió un mensaje hace ${ultimo.diasDesde} día(s) y el tope de esta clínica es ` +
      `uno cada ${tope.diasEntreMensajes}. Se pospone, no se pierde.`,
  };
}
