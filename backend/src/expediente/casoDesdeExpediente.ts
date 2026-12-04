import { PoolClient } from "pg";
import { contextoParaElCaso, ContextoParaElCaso } from "./contextoParaElCaso";
import { listarAccesosMedico } from "../medicoAgente";
import { mensajeRechazoGeneracion, verificarAntesDeGenerar } from "../tarifas";

// ---------------------------------------------------------------------
// ABRIR UN CASO DE VETLINE AI DESDE EL EXPEDIENTE — el #79
//
// ---------------------------------------------------------------------
// LO QUE ESTO CONTESTA, EN UNA SOLA IDA
// ---------------------------------------------------------------------
//
// El botón «Abrir caso con IA» tiene que decidir cinco cosas antes de
// mostrarse, y cada una es una consulta distinta:
//
//   1. ¿la clínica tiene Vetline Ai? (agentes habilitados);
//   2. ¿este médico tiene alguno asignado? — uno, varios o ninguno
//      cambian el botón entero;
//   3. ¿el paciente ya tiene un caso abierto? — entonces se ofrece
//      continuarlo, no abrir otro;
//   4. ¿hay crédito de IA? — se dice ANTES de crear, no después;
//   5. el contexto clínico, para que el médico no reescriba nada.
//
// Preguntarlas de a una desde la pantalla serían cinco llamadas y cinco
// estados de carga para dibujar un botón.
//
// ---------------------------------------------------------------------
// «QUE LA CLÍNICA TENGA VETLINE AI ACTIVO» — QUÉ ES, MEDIDO
// ---------------------------------------------------------------------
//
// El prompt pide mostrar esto «si la clínica tiene Vetline Ai activo».
// Relevado: **no existe un módulo `vetline_ai`** en `tenant_modulos`
// —los seis son expediente, inventario, ventas, facturación, crm y
// finanzas—. Vetline Ai no es un módulo de Vetline Clinic: es el
// producto base, y lo que lo enciende por clínica es tener **agentes
// habilitados** en `tenant_agentes`.
//
// Así que eso es lo que se pregunta. Queda escrito porque alguien va a
// buscar el módulo y no lo va a encontrar.
// ---------------------------------------------------------------------

export interface AgenteParaElCaso {
  id: string;
  nombre: string;
}

export interface OpcionesParaAbrirCaso {
  /** La clínica tiene al menos un agente habilitado. */
  vetlineAiActivo: boolean;
  /** Los agentes que ESTE médico puede usar. Puede estar vacío. */
  agentes: AgenteParaElCaso[];
  /**
   * El caso de este paciente que todavía está abierto, si hay uno.
   *
   * Se ofrece continuarlo en vez de abrir otro: dos casos abiertos del
   * mismo paciente parten la conversación en dos y ninguna de las dos
   * tiene todo.
   */
  casoAbierto: {
    id: string;
    motivo: string;
    creadoEn: string;
    agenteId: string;
    /**
     * El médico tratante del caso.
     *
     * Hace falta porque la pantalla decide a dónde lleva el clic con
     * `rutaDelCaso`, y esa decisión depende de si quien mira ES el
     * tratante. Un caso abierto por otro médico no lleva al área de
     * trabajo de quien lo está mirando.
     */
    medicoId: string | null;
  } | null;
  /** El contexto clínico que viajaría al caso. */
  contexto: ContextoParaElCaso;
  /**
   * Si se puede consumir crédito de IA, y por qué no cuando no.
   *
   * Se consulta con el MISMO punto que usan el chat, el informe y el
   * dictado (`verificarAntesDeGenerar`), no con una cuenta propia.
   */
  credito: { permitido: boolean; motivo: string | null };
}

/**
 * Todo lo que el botón «Abrir caso con IA» necesita saber.
 *
 * NO CREA NADA. Es una lectura: la creación es
 * `crearCasoDeVetlineAi`, el punto único.
 */
export async function opcionesParaAbrirCaso(
  db: PoolClient,
  datos: { tenantId: string; pacienteId: string; personaId: string }
): Promise<OpcionesParaAbrirCaso> {
  // LOS AGENTES DE LA CLÍNICA Y LOS DEL MÉDICO, en una sola consulta:
  // `listarAccesosMedico` ya devuelve los habilitados del tenant con la
  // marca de si este médico los tiene. Es la misma función que usa la
  // pantalla de asignación, así que «qué agentes tengo» no puede dar dos
  // respuestas distintas.
  const accesos = await listarAccesosMedico(db, datos.personaId, datos.tenantId);
  const agentes = accesos
    .filter((a) => a.habilitado)
    .map((a) => ({ id: a.agenteId, nombre: a.agenteNombre }));

  const abierto = await db.query<{
    id: string;
    motivo: string;
    creado_en: string;
    agente_id: string;
    medico_id: string | null;
  }>(
    // «ABIERTO» ES triage O en_curso. El CHECK de `casos.estado` admite
    // esos dos y `completado`; no hay un estado «abierto» (lo dice el
    // comentario de `POST /casos`). Un caso completado no se continúa:
    // se abre uno nuevo.
    `SELECT id, motivo, creado_en::text, agente_id, medico_id
       FROM casos
      WHERE tenant_id = $1 AND paciente_id = $2 AND estado IN ('triage', 'en_curso')
      ORDER BY creado_en DESC LIMIT 1`,
    [datos.tenantId, datos.pacienteId]
  );

  const contexto = await contextoParaElCaso(db, datos.pacienteId);

  // EL CRÉDITO, ANTES DE CREAR. Se pregunta con el agente que se va a
  // usar —el único, o el primero— porque la verificación incluye que
  // ese agente esté habilitado para la clínica. Sin agentes no hay nada
  // que verificar.
  let credito: { permitido: boolean; motivo: string | null } = { permitido: true, motivo: null };
  if (agentes.length > 0) {
    const v = await verificarAntesDeGenerar(db, {
      tenantId: datos.tenantId,
      agenteId: agentes[0].id,
      tipoOperacion: "chat",
      disparadoPor: "usuario",
    });
    credito = {
      permitido: v.permitido,
      // EL MOTIVO ES OPCIONAL EN EL TIPO y acá siempre viene cuando no
      // se permite; el `??` cubre el caso que el tipo deja abierto sin
      // inventar una explicación.
      motivo:
        v.permitido || !v.motivo
          ? v.permitido
            ? null
            : "No se puede consumir crédito de IA en este momento."
          : mensajeRechazoGeneracion(v.motivo),
    };
  }

  return {
    vetlineAiActivo: accesos.length > 0,
    agentes,
    casoAbierto: abierto.rows[0]
      ? {
          id: abierto.rows[0].id,
          motivo: abierto.rows[0].motivo,
          creadoEn: abierto.rows[0].creado_en,
          agenteId: abierto.rows[0].agente_id,
          medicoId: abierto.rows[0].medico_id,
        }
      : null,
    contexto,
    credito,
  };
}
