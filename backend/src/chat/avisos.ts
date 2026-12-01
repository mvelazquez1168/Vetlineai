import { PoolClient } from "pg";
import { ChatInvalido, abrirDirecta } from "./conversaciones";
import { enviar } from "./mensajes";

// ---------------------------------------------------------------------
// «AVISAR AL MÉDICO» — prompt 18, §4, y el punto 10.1 del paquete de
// defectos de la tarde.
//
// La caja tiene al cliente delante y la atención sigue abierta: hay que
// avisarle al médico que cierre. Hasta ahora eso se hacía caminando.
//
// ES UN MENSAJE DE CHAT Y NO UN MECANISMO NUEVO, que es justo lo que el
// prompt pide: «si ya se construyó como notificación aparte, se
// reemplaza por esto para no tener dos mecanismos». Lo que lo hace útil
// es el CONTEXTO: el mensaje llega con el enlace a la atención, así que
// el médico no tiene que buscar de qué paciente le hablan.
//
// NO ES UN CANAL PARALELO: pasa por `abrirDirecta` y por `enviar`, los
// mismos que usa cualquier mensaje. Si mañana el chat cambia cómo cuenta
// los no leídos, esto cambia con él.
// ---------------------------------------------------------------------

export async function avisarAlMedicoDeLaAtencion(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  atencionId: string,
  texto?: string | null
): Promise<{ conversacionId: string; mensajeId: string; medico: string }> {
  const a = await db.query<{
    medico_id: string | null;
    medico: string | null;
    paciente: string;
    estado: string;
  }>(
    `SELECT a.medico_id, pe.nombre AS medico, pa.nombre AS paciente, a.estado
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
       LEFT JOIN personas pe ON pe.id = a.medico_id
      WHERE a.id = $1 AND pa.tenant_id = $2`,
    [atencionId, tenantId]
  );
  if (a.rowCount === 0) throw new ChatInvalido("No se encontró la atención.");
  const f = a.rows[0];
  if (!f.medico_id) {
    throw new ChatInvalido("Esa atención no tiene médico asignado: no hay a quién avisarle.");
  }
  if (f.medico_id === personaId) {
    throw new ChatInvalido("Esa atención es suya: no hace falta avisarse a usted mismo.");
  }

  const conversacionId = await abrirDirecta(db, tenantId, personaId, f.medico_id);
  const contenido =
    (texto ?? "").trim() ||
    `Cierre la atención de ${f.paciente}, el cliente está en caja.`;

  const mensaje = await enviar(db, tenantId, personaId, {
    conversacionId,
    contenido,
    contextoTipo: "atencion",
    contextoId: atencionId,
    // ES UN AVISO, y por eso se distingue del resto (migración 211): el
    // contador lo cuenta aparte, la campana lo muestra y, si pasan 15
    // minutos sin que el médico lo lea, se le vuelve a avisar.
    esAviso: true,
  });

  return { conversacionId, mensajeId: mensaje.id, medico: f.medico ?? "" };
}
