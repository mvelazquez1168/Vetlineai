import { Pool, PoolClient } from "pg";
import { Canal, registrarConsentimiento } from "../crm/consentimientos";
import { crearToken, enlacePublico } from "../publico/tokens";

// ---------------------------------------------------------------------
// «DEJAR DE RECIBIR ESTOS AVISOS» — el enlace y lo que hace
//
// ---------------------------------------------------------------------
// LO QUE NO EXISTÍA
// ---------------------------------------------------------------------
//
// Hasta el 4 de diciembre de 2026, **ningún correo del sistema tenía
// enlace de baja**. Se buscó en todo el repositorio antes de escribir
// esto: `crm_palabras_baja` es para cuando el cliente escribe «baja» por
// WhatsApp, y para el correo no había nada.
//
// Eso era aceptable mientras los únicos destinatarios eran clientes que
// habían estado en la clínica esa semana. Deja de serlo el 16 de
// diciembre, cuando se le escribe de golpe a cientos de personas cuyos
// datos vinieron de una migración y que nunca dijeron sí.
//
// ---------------------------------------------------------------------
// LA BAJA ES DE LOS AVISOS AUTOMÁTICOS, NO DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// Se escribe un consentimiento NEGADO en **los dos canales** —correo y
// WhatsApp— y en las dos finalidades —salud y promociones—. No se borra
// nada, no se desactiva al cliente, no se tocan sus mascotas.
//
// LOS DOS CANALES, Y NO SOLO EL CORREO. Es un defecto que este arnés
// encontró con la primera versión, que negaba únicamente el correo: el
// orden de canales de `puedeEnviar` empieza por WhatsApp, así que el
// mismo aviso salía igual **por WhatsApp**. Quien aprieta «dejar de
// recibir estos avisos» no está pidiendo cambiar de canal.
//
// Y AL REACTIVAR SE DEVUELVE SOLO LA SALUD. Las promociones quedan
// negadas: eran opt-in —sin fila no sale nada— y después de un «no»
// explícito, volver a habilitarlas sería inventar un sí que el cliente
// no dio. Si las quiere de vuelta, la recepción lo marca en su ficha.
//
// LAS TRES COSAS QUE SIGUEN LLEGANDO, y son a propósito:
//
//   · el comprobante electrónico, que es un documento legal y no pasa
//     por `puedeEnviar()`;
//   · la receta, el resultado de laboratorio y el certificado, que el
//     cliente pidió y está esperando —ninguno está en
//     `LLEVA_ENLACE_DE_BAJA`, justamente porque no se puede dar de baja
//     a nadie de lo que pidió—;
//   · lo que la clínica mande a mano.
//
// Lo que se corta es el aviso automático: su vacuna, su control, su
// cumpleaños, la promoción.
//
// ---------------------------------------------------------------------
// SE PUEDE DESHACER, Y DESDE EL MISMO ENLACE
// ---------------------------------------------------------------------
//
// Es la razón por la que el token de baja no es de un solo uso (ver
// `publico/tokens.ts`). Quien hizo clic sin querer no tiene que llamar a
// la clínica para que alguien lo reactive a mano: vuelve al enlace y
// aprieta el otro botón.
//
// ---------------------------------------------------------------------
// UN TOKEN POR CORREO, Y POR QUÉ NO SE REUSA
// ---------------------------------------------------------------------
//
// `pub_tokens` guarda el HASH del token, no el token. Eso es correcto —si
// la base se filtra, los enlaces no sirven— y tiene una consecuencia: el
// token en claro existe en el momento de crearlo y nunca más, así que no
// hay forma de volver a armar el enlace de un correo anterior.
//
// Por eso cada correo lleva su propio token. Son 429 filas en la primera
// ronda de Medicavet y unas pocas por día después: el costo es
// despreciable al lado de poder guardar solo el hash.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

/** Todo lo que la baja apaga: los dos canales por las dos finalidades. */
const CANALES: Canal[] = ["correo", "whatsapp"];
const FINALIDADES: Array<"salud" | "promociones"> = ["salud", "promociones"];

/**
 * El enlace para que este dueño deje de recibir avisos.
 *
 * Devuelve `null` si no se pudo crear —y no lanza— porque el llamador es
 * el envío de un correo: que no se pueda armar el enlace de baja no
 * puede impedir que salga el recordatorio de la cita de mañana. El
 * registro queda en el log y la plantilla, si el tipo lo exige, es la que
 * se niega.
 */
export async function enlaceDeBaja(
  db: EjecutorSql,
  tenantId: string,
  propietarioId: string
): Promise<string | null> {
  try {
    const { token } = await crearToken(db, tenantId, {
      tipo: "baja_avisos",
      propietarioId,
    });
    return enlacePublico("baja_avisos", token);
  } catch (err) {
    console.error(
      `[baja-avisos] No se pudo crear el enlace de baja del cliente ${propietarioId}`,
      err
    );
    return null;
  }
}

export interface EstadoDeAvisos {
  /** `true` = hoy recibe avisos automáticos. */
  recibe: boolean;
  nombreCliente: string | null;
}

/**
 * Si este dueño recibe avisos hoy.
 *
 * LA AUSENCIA DE FILA ES «SÍ», igual que en `puedeEnviar()` para la
 * finalidad de salud: el cliente de una veterinaria recibe el aviso de la
 * vacuna de su perro por ser cliente. La baja es una fila en `false`.
 *
 * SE MIRAN LOS DOS CANALES, y la respuesta es «sí» si **alguno** sigue
 * abierto. No es lo mismo que preguntar por el correo: una clínica puede
 * haber apagado el WhatsApp de este cliente desde su ficha, y en ese caso
 * los avisos le siguen llegando por correo —así que la página no puede
 * decirle que no recibe nada—.
 *
 * Alcanza con mirar `salud`: es la finalidad de los recordatorios, y es
 * la que la reactivación devuelve.
 */
export async function estadoDeAvisos(
  db: EjecutorSql,
  propietarioId: string
): Promise<EstadoDeAvisos> {
  const r = await db.query<{ nombre: string | null; negados: string[] }>(
    `SELECT p.nombre,
            COALESCE(
              array_agg(c.canal) FILTER (WHERE c.otorgado = false),
              ARRAY[]::varchar[]
            ) AS negados
       FROM propietarios p
       LEFT JOIN crm_consentimientos c
              ON c.propietario_id = p.id AND c.finalidad = 'salud'
      WHERE p.id = $1
      GROUP BY p.nombre`,
    [propietarioId]
  );
  if (r.rows.length === 0) return { recibe: true, nombreCliente: null };
  const negados = new Set(r.rows[0].negados ?? []);
  return {
    recibe: CANALES.some((c) => !negados.has(c)),
    nombreCliente: r.rows[0].nombre,
  };
}

/**
 * Da de baja (o vuelve a dar de alta) los avisos automáticos.
 *
 * Pasa por `registrarConsentimiento`, que es el punto único: escribe la
 * fila, el historial y la interacción en la línea de tiempo del cliente.
 * La fuente es `respuesta_cliente` porque es literalmente eso —el
 * cliente respondió—, y así la recepción ve en la ficha quién lo decidió
 * y no cree que alguien del equipo lo marcó.
 */
export async function cambiarRecepcionDeAvisos(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  recibir: boolean
): Promise<void> {
  for (const canal of CANALES) {
    for (const finalidad of FINALIDADES) {
      // AL REACTIVAR, SOLO LA SALUD. Ver el encabezado: las promociones
      // eran opt-in y un «no» explícito no se deshace solo.
      if (recibir && finalidad === "promociones") continue;
      await registrarConsentimiento(db, tenantId, {
        propietarioId,
        canal,
        finalidad,
        otorgado: recibir,
        fuente: "respuesta_cliente",
        nota: recibir
          ? "El cliente volvió a activar los avisos desde el enlace del mensaje."
          : "El cliente pidió dejar de recibir avisos automáticos desde el enlace del mensaje.",
      });
    }
  }
}
