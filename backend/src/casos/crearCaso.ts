import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { asignarNumeroExpediente } from "../expediente";
import { vincularCasoACita } from "../agenda/citas";

// ---------------------------------------------------------------------
// CREAR UN CASO DE VETLINE AI — EL PUNTO ÚNICO
//
// ---------------------------------------------------------------------
// POR QUÉ SALIÓ DE LA RUTA
// ---------------------------------------------------------------------
//
// Todo esto vivía dentro de `POST /api/casos`, el wizard de «Nuevo
// caso». El #79 pide abrir un caso **desde el expediente**, y el prompt
// es explícito: «no dupliques la creación de casos».
//
// Y no es una preferencia de estilo. Lo que hay acá son **seis
// comprobaciones** que ninguna copia iba a repetir completas:
//
//   1. la suscripción no está en ventana de purga ni finalizada;
//   2. el agente está habilitado **para la clínica** (`tenant_agentes`);
//   3. el médico tiene acceso a **ese** agente (`medico_agente`);
//   4. el número de expediente se asigna en la MISMA transacción, así
//      que un fallo posterior no consume el número;
//   5. el caso queda en la línea de tiempo del paciente;
//   6. el vínculo con la cita pasa por su punto único, que no pisa un
//      vínculo ajeno.
//
// Una segunda creación «parecida» habría quedado sin el 2, sin el 4 o
// sin el 5, y nada habría fallado hasta que alguien contara los casos.
// ---------------------------------------------------------------------

export class CasoNoPermitido extends Error {
  constructor(
    mensaje: string,
    /** El código HTTP que le corresponde: 402 sin suscripción, 403 sin acceso. */
    readonly estado: 402 | 403 | 404,
    readonly motivo?: string
  ) {
    super(mensaje);
  }
}

export interface CasoCreado {
  id: string;
  motivo: string;
  estado: string;
  severidad: string;
  confianza_diagnostica: unknown;
  creado_en: string;
  paciente_id: string;
  numero_expediente: unknown;
  paciente_nombre: string;
  especie: string;
  raza: string | null;
  citaVinculada?: boolean;
}

/**
 * Crea un caso de Vetline Ai, con todas sus comprobaciones.
 *
 * Corre dentro de la transacción de quien llama: el número de
 * expediente, el caso, su evento en la línea de tiempo y el vínculo con
 * la cita pasan juntos o no pasan.
 */
export async function crearCasoDeVetlineAi(
  db: PoolClient,
  datos: {
    tenantId: string;
    /** El médico que lo abre. Es quien tiene que tener el agente asignado. */
    personaId: string;
    pacienteId: string;
    agenteId: string;
    motivo: string;
    /** La cita de hoy que el wizard eligió, si eligió una. */
    citaId?: string | null;
    /**
     * La atención en curso desde la que se abrió, si vino de ahí
     * (#79). Es lo que permite que la conclusión del caso vuelva a esa
     * consulta y no solo al expediente.
     */
    atencionId?: string | null;
  }
): Promise<CasoCreado> {
  if (!datos.motivo.trim()) {
    throw new CasoNoPermitido("Falta el motivo de consulta.", 403);
  }

  // 1. LA SUSCRIPCIÓN. Durante la ventana de purga —o ya finalizada— no
  // se crean casos nuevos, aunque los existentes se siguen consultando y
  // exportando.
  const suscripcion = await db.query<{ estado: string }>(
    `SELECT s.estado FROM tenants t JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE t.id = $1`,
    [datos.tenantId]
  );
  const estado = suscripcion.rows[0]?.estado;
  if (estado === "ventana_purga" || estado === "finalizada") {
    throw new CasoNoPermitido(
      "No se pueden crear casos nuevos — tu clínica está en período de cierre o sin suscripción activa.",
      402,
      "fuera_de_ventana"
    );
  }

  // 2. EL AGENTE, PARA LA CLÍNICA. `medico_agente.habilitado` por sí
  // solo no dice si la clínica sigue teniendo el agente contratado.
  const deLaClinica = await db.query<{ estado: string }>(
    `SELECT estado FROM tenant_agentes WHERE tenant_id = $1 AND agente_id = $2`,
    [datos.tenantId, datos.agenteId]
  );
  if (deLaClinica.rows[0]?.estado !== "habilitado") {
    throw new CasoNoPermitido("Este agente no está habilitado para tu clínica.", 403);
  }

  // 3. EL AGENTE, PARA ESTE MÉDICO.
  const delMedico = await db.query<{ id: string }>(
    `SELECT id FROM medico_agente
      WHERE persona_id = $1 AND agente_id = $2 AND habilitado = true`,
    [datos.personaId, datos.agenteId]
  );
  if (delMedico.rows.length === 0) {
    throw new CasoNoPermitido("No tiene acceso a este agente.", 403);
  }

  const paciente = await db.query<{ nombre: string; especie: string; raza: string | null }>(
    `SELECT p.nombre, p.especie, r.nombre AS raza
       FROM pacientes p LEFT JOIN razas r ON r.id = p.raza_id
      WHERE p.id = $1`,
    [datos.pacienteId]
  );
  if (paciente.rows.length === 0) {
    throw new CasoNoPermitido("Paciente no encontrado.", 404);
  }

  // 4. EL NÚMERO, EN LA MISMA TRANSACCIÓN.
  const numeroExpediente = await asignarNumeroExpediente(db, datos.tenantId);

  const creado = await db.query<CasoCreado>(
    `INSERT INTO casos
       (tenant_id, paciente_id, agente_id, medico_id, medico_agente_id, motivo,
        estado, severidad, numero_expediente, atencion_id)
     VALUES ($1,$2,$3,$4,$5,$6,'triage','estable',$7,$8)
     RETURNING id, motivo, estado, severidad, confianza_diagnostica, creado_en,
               paciente_id, numero_expediente`,
    [
      datos.tenantId,
      datos.pacienteId,
      datos.agenteId,
      datos.personaId,
      delMedico.rows[0].id,
      datos.motivo.trim(),
      numeroExpediente,
      datos.atencionId ?? null,
    ]
  );
  const caso = creado.rows[0];

  // 5. LA LÍNEA DE TIEMPO DEL PACIENTE (prompt 03). El detalle es
  // clínico y lo ve quien puede; el evento lo ve todo el personal.
  await registrarInteraccion(db, {
    tenantId: datos.tenantId,
    tipo: "caso_abierto",
    pacienteId: caso.paciente_id,
    ocurridoEn: caso.creado_en,
    origenTabla: "casos",
    origenId: caso.id,
    personaId: datos.personaId,
    resumen: caso.motivo?.slice(0, 120) ?? null,
  });

  // 6. LA CITA, POR SU PUNTO ÚNICO. Nunca falla la creación del caso si
  // el vínculo no prende: se informa y listo.
  let citaVinculada: boolean | undefined;
  if (datos.citaId) {
    const r = await vincularCasoACita(db, datos.citaId, caso.id);
    citaVinculada = r.vinculada;
  }

  return {
    ...caso,
    paciente_nombre: paciente.rows[0].nombre,
    especie: paciente.rows[0].especie,
    raza: paciente.rows[0].raza,
    ...(citaVinculada !== undefined ? { citaVinculada } : {}),
  };
}
