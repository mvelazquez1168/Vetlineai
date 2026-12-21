import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// CUANDO EL MISMO AVISO FALLA DOS VECES POR LA MISMA VARIABLE
// Pedido de Miguel del 15 de diciembre, punto 20.
// ---------------------------------------------------------------------
//
// «Si el mismo tipo de aviso falla dos veces seguidas por la misma
// variable, que aparezca un aviso al administrador en la campana.»
//
// ---------------------------------------------------------------------
// POR QUÉ HACE FALTA, Y NO ALCANZA CON LA LISTA DE ENVÍOS
// ---------------------------------------------------------------------
//
// Un mensaje frenado ya queda registrado en «Envíos a clientes» con su
// motivo. Pero una plantilla rota **no falla una vez: falla para todos
// los clientes de ese tipo**, todos los días, hasta que alguien la
// corrija. Y nadie entra a mirar esa lista a diario.
//
// La diferencia entre un aviso y un registro es quién tiene que ir a
// buscarlo. Un registro espera; un aviso va.
//
// ---------------------------------------------------------------------
// POR QUÉ A LA SEGUNDA Y NO A LA PRIMERA
// ---------------------------------------------------------------------
//
// Porque la primera puede ser **del dato y no de la plantilla**: un
// cliente sin nombre de mascota frena su aviso y el de nadie más. Avisar
// ahí sería mandar a corregir una plantilla que está bien.
//
// Dos seguidas del MISMO tipo por la MISMA variable ya no es un dato
// suelto: es la plantilla. Por eso se cuenta por tipo **y** por variable
// —no por tipo a secas—, y por eso la migración 299 guarda
// `plantilla_variable_faltante` en vez de dejar el motivo solo en texto:
// agrupar por una frase es agrupar por cómo está redactada.
//
// ---------------------------------------------------------------------
// UNA VEZ, NO EN CADA CORRIDA
// ---------------------------------------------------------------------
//
// El job diario puede frenar veinte avisos del mismo tipo en la misma
// corrida. Sin tope, el administrador recibiría veinte campanazos
// idénticos y dejaría de mirarlos — que es la forma de que un aviso
// útil se vuelva ruido.
//
// Así que se avisa **una vez por tipo y variable mientras el problema
// siga abierto**: si ya hay un aviso sin leer de esa misma combinación,
// no se crea otro.
// ---------------------------------------------------------------------

/** El tipo del aviso interno. Vive acá porque es de este módulo. */
export const TIPO_AVISO_PLANTILLA = "plantilla_sin_resolver";

export async function avisarSiLaPlantillaFallaDosVeces(
  db: PoolClient,
  tenantId: string,
  datos: { tipo: string; variable: string | null; motivo: string }
): Promise<{ aviso: boolean; motivo?: string }> {
  // Sin variable no se puede contar: pasa cuando la plantilla nombra algo
  // que el catálogo no conoce y no quedó registrada cuál. Se deja pasar
  // en vez de inventar una clave de agrupación.
  if (!datos.variable) return { aviso: false, motivo: "sin variable para agrupar" };

  // ¿CUÁNTAS SEGUIDAS? Se cuentan las frenadas de este tipo por esta
  // misma variable **desde el último envío que SÍ salió** de ese tipo:
  // si entremedio salió uno bien, la racha se cortó y esto vuelve a
  // empezar. Contar sin ese corte convertiría dos fallos de meses
  // distintos en «dos seguidas».
  const r = await db.query<{ seguidas: string }>(
    `WITH ultimo_ok AS (
       SELECT max(creado_en) AS cuando
         FROM notificaciones
        WHERE tenant_id = $1 AND tipo = $2 AND estado IN ('enviada', 'asistida')
     )
     SELECT count(*)::text AS seguidas
       FROM notificaciones n, ultimo_ok u
      WHERE n.tenant_id = $1 AND n.tipo = $2
        AND n.estado = 'frenada'
        AND n.plantilla_variable_faltante = $3
        AND (u.cuando IS NULL OR n.creado_en > u.cuando)`,
    [tenantId, datos.tipo, datos.variable]
  );
  const seguidas = Number(r.rows[0]?.seguidas ?? 0);
  if (seguidas < 2) return { aviso: false, motivo: `${seguidas} seguida(s), hacen falta 2` };

  // ¿YA HAY UN AVISO ABIERTO de esta misma combinación? Entonces no se
  // repite. Se mira el contenido porque es donde queda la combinación
  // concreta; el tipo del aviso es uno solo para todas.
  const ya = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM notificaciones
      WHERE tenant_id = $1 AND tipo = $2 AND NOT leida
        AND contenido LIKE $3`,
    [tenantId, TIPO_AVISO_PLANTILLA, `%[${datos.tipo}/${datos.variable}]%`]
  );
  if (Number(ya.rows[0]?.n ?? 0) > 0) {
    return { aviso: false, motivo: "ya hay un aviso sin leer de esta misma plantilla" };
  }

  // A QUIÉN LE LLEGA: a cada administrador de la clínica, uno por
  // persona. Quien corrige una plantilla de mensajes es quien administra
  // los catálogos, no el médico que atiende.
  //
  // MI PRIMERA VERSIÓN ESCRIBÍA `destinatario_tipo = 'clinica'` con
  // `destinatario_id = NULL`, inventando un destinatario que este sistema
  // no tiene: `notificaciones.destinatario_id` es NOT NULL y el CHECK de
  // `destinatario_tipo` solo admite 'propietario' y 'medico'
  // (`019_notificaciones.sql:53`). Lo encontró el verificador. El patrón
  // real para un aviso interno ya existía y es el de
  // `oportunidad_asignada` (`crm/oportunidades.ts:968`): tipo 'medico'
  // con el id de la persona.
  const admins = await db.query<{ id: string }>(
    `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica`,
    [tenantId]
  );
  // SIN ADMINISTRADOR NO SE INVENTA UNO. Queda sin aviso y se dice por
  // qué: mandárselo al primer médico que aparezca sería avisarle a quien
  // no puede arreglarlo.
  if (admins.rows.length === 0) {
    return { aviso: false, motivo: "la clínica no tiene administrador a quien avisarle" };
  }

  // La combinación va entre corchetes al final del contenido para poder
  // buscarla exacto arriba. No es bonito y es honesto: una columna nueva
  // para esto sería una columna que solo este aviso usa.
  const contenido =
    `${seguidas} avisos seguidos de tipo «${datos.tipo}» no se enviaron por la misma causa: ` +
    `${datos.motivo} Revise la plantilla en Clínica → Notificaciones. ` +
    `Mientras no se corrija, ese aviso no le llega a ningún cliente. ` +
    `[${datos.tipo}/${datos.variable}]`;
  for (const a of admins.rows) {
    await db.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido, estado, canal)
       VALUES ($1, $2, 'medico', $3, $4, $5, 'enviada', 'sistema')`,
      [
        tenantId,
        TIPO_AVISO_PLANTILLA,
        a.id,
        `Un mensaje a clientes no está saliendo: «${datos.tipo}»`,
        contenido,
      ]
    );
  }
  return { aviso: true };
}
