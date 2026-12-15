import { Pool, PoolClient } from "pg";
import { alergiasDePaciente } from "./expediente/clinico";
import { calcularEdadEfectiva, edadLegible } from "./edadPaciente";

// ---------------------------------------------------------------------
// Ajustes del área de trabajo, Prioridad 1 — el signalment del paciente
// (especie/raza/sexo/edad) y el motivo de consulta ya se registran al
// crear el caso, pero nunca llegaban al modelo: el agente volvía a
// pedirlos, y Breed Intelligence/análisis de signalment (que deben
// activarse apenas se conoce la raza) nunca se disparaban a tiempo.
//
// Este bloque se arma en cada llamada al modelo (chat, Dashboard e
// Informe — las tres rutas que llaman a Claude) y va como un bloque de
// `system` ADICIONAL, después del bloque cacheado (system_prompt +
// documentos), nunca dentro de él ni como mensaje de usuario simulado:
//
//   - No es texto simulado del médico: es contexto de sistema, invisible
//     en la conversación que ve el médico (no se persiste en `mensajes`).
//   - No toca el bloque cacheado: se cachea (system_prompt + documentos,
//     idéntico byte a byte entre casos) es SIEMPRE el primer elemento del
//     array `system` con su propio cache_control; este bloque va después,
//     sin cache_control, así que no invalida ni reescribe ese cache — solo
//     se reevalúa (barato) en cada llamada, que es lo que hace falta para
//     que un dato corregido a mitad de caso (ej. el médico ajusta el peso)
//     llegue en el siguiente turno.
//
// El texto real de la regla ("no volver a pedir lo que ya está acá") vive
// en agentes.system_prompt (sí forma parte del bloque cacheado, porque es
// idéntica para todos los casos de ese agente) — ver migración/UPDATE que
// la agrega a los 8 agentes con integración real.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

export async function construirBloqueContextoCaso(db: EjecutorSql, casoId: string): Promise<string> {
  const result = await db.query(
    `SELECT p.nombre, p.especie, raza_visible(p.raza_id, p.raza) AS raza, p.sexo, p.estado_reproductivo,
            p.edad_anios, p.fecha_nacimiento, p.fecha_nacimiento_estimada,
            p.alergias, p.id AS paciente_id, c.motivo
     FROM casos c
     JOIN pacientes p ON p.id = c.paciente_id
     WHERE c.id = $1`,
    [casoId]
  );
  const fila = result.rows[0];
  if (!fila) return "";

  // Solo se listan los campos que la clínica efectivamente cargó — un
  // campo ausente acá es la señal que el system prompt usa para saber
  // qué SÍ le falta preguntar.
  //
  // vetline-clinic-01, punto 3.2 — ahora sí entran sexo y estado
  // reproductivo. El sexo ya estaba en este SELECT desde siempre, pero
  // llegaba vacío en todos los casos reales: ningún endpoint escribía
  // `pacientes.sexo` (el único INSERT que lo completaba estaba en el
  // seed), así que la línea nunca se agregaba. Con la ficha del paciente
  // editable, ese dato existe y el agente lo recibe.
  //
  // `estado_reproductivo` tiene DEFAULT 'desconocido' (migración 087), así
  // que a diferencia del resto SIEMPRE tiene valor — se omite cuando es
  // 'desconocido' por el mismo criterio que los campos vacíos: decirle al
  // agente "estado reproductivo: desconocido" es ruido, y además le
  // tapa la señal de que eso es justamente lo que le falta preguntar.
  //
  // El peso sigue sin estar: vive en `atenciones` (una por visita), no en
  // el paciente, y ya llega al modelo por el bloque de atenciones
  // vinculadas de más abajo.
  const edadEfectiva = calcularEdadEfectiva(fila.fecha_nacimiento, fila.edad_anios);
  const lineas = [`- Paciente: ${fila.nombre}`, `- Especie: ${fila.especie}`];
  if (fila.raza) lineas.push(`- Raza: ${fila.raza}`);
  if (fila.sexo) lineas.push(`- Sexo: ${fila.sexo}`);
  if (fila.estado_reproductivo && fila.estado_reproductivo !== "desconocido") {
    lineas.push(`- Estado reproductivo: ${fila.estado_reproductivo}`);
  }
  if (edadEfectiva !== null) {
    // Que la edad sea estimada le importa al razonamiento clínico: un
    // umbral por edad (geriátrico, pediátrico) no se aplica igual sobre
    // una fecha de nacimiento real que sobre una edad que el tutor
    // calculó de memoria.
    const estimada = fila.fecha_nacimiento && fila.fecha_nacimiento_estimada ? " (estimada)" : "";
    // LA FRASE, NO EL DECIMAL. Al modelo le llegaba «- Edad: 0.5 años»,
    // que es el mismo defecto que la ficha mostraba en pantalla. Y acá
    // importa el doble: lo que el agente lee es lo que después repite en
    // el informe que firma el médico.
    lineas.push(`- Edad: ${edadLegible(edadEfectiva)}${estimada}`);
  }
  // LAS ALERGIAS DEL EXPEDIENTE, no solo el texto libre de la ficha.
  //
  // `pacientes.alergias` es una nota en texto libre que existe desde
  // antes. El expediente (prompt 07) agregó `exp_alergias`, que es lo
  // estructurado —fármaco o grupo, severidad, reacción— y lo que dispara
  // el aviso al prescribir. El agente leía SOLO el texto libre: una
  // alergia registrada en el expediente era invisible para él, que es la
  // peor forma de tener el dato. Se mandan las dos, y se dice de dónde
  // viene cada una.
  const alergias = await alergiasDePaciente(db, fila.paciente_id);
  if (alergias.length > 0) {
    const texto = alergias
      .map((a) => {
        // La sustancia primero y el grupo como aclaración: el grupo solo
        // no le dice al modelo a qué reaccionó este paciente.
        const que = a.medicamento_nombre ?? a.sustancia;
        const grupo = a.grupo ? ` (grupo ${a.grupo})` : "";
        return `${que}${grupo} — ${a.tipo}, ${a.severidad}${a.reaccion ? `, ${a.reaccion}` : ""}`;
      })
      .join("; ");
    lineas.push(`- Alergias del expediente: ${texto}`);
  }
  if (fila.alergias) lineas.push(`- Alergias anotadas en la ficha: ${fila.alergias}`);
  if (fila.motivo) lineas.push(`- Motivo de consulta: ${fila.motivo}`);

  const bloqueSignalment =
    "Contexto del caso — datos que la clínica ya registró. NO se los vuelvas a pedir al médico; " +
    "preguntá únicamente lo que falte de acá:\n" +
    lineas.join("\n");

  return bloqueSignalment + (await construirBloqueAtencionesVinculadas(db, casoId));
}

// ---------------------------------------------------------------------
// Atenciones vinculadas manualmente — el médico elige, desde un caso ya
// abierto, qué visitas anteriores del paciente (que no tenían caso al
// momento de registrarse) son relevantes para este caso y las asocia
// (ver PATCH /citas/:id/caso vía la pantalla "Vincular atención
// anterior"). El vínculo vive en citas.caso_id, así que estas son
// exactamente las atenciones cuya cita apunta a este caso — ni más
// (no se listan TODAS las atenciones del paciente, sería historia
// ajena al caso) ni menos (no dependen de que el vínculo se haya hecho
// al crear el caso: puede sumarse en cualquier momento).
//
// Va en el mismo bloque sin cache_control que el signalment de arriba
// — no en el bloque cacheado — porque la lista puede crecer a mitad de
// caso cada vez que el médico vincula una atención más.
// ---------------------------------------------------------------------
async function construirBloqueAtencionesVinculadas(db: EjecutorSql, casoId: string): Promise<string> {
  const result = await db.query(
    `SELECT c.fecha, per.nombre AS medico_nombre, a.nota_medica, a.peso, a.temperatura
     FROM citas c
     JOIN atenciones a ON a.cita_id = c.id
     JOIN personas per ON per.id = a.medico_id
     WHERE c.caso_id = $1
     ORDER BY c.fecha ASC`,
    [casoId]
  );
  if (result.rows.length === 0) return "";

  const bloques = result.rows.map((fila) => {
    const fecha = new Date(fila.fecha).toISOString().slice(0, 10);
    const datos = [
      fila.peso != null ? `peso ${fila.peso} kg` : null,
      fila.temperatura != null ? `temperatura ${fila.temperatura} °C` : null,
    ]
      .filter((d): d is string => d !== null)
      .join(", ");
    const encabezado = `- ${fecha} (${fila.medico_nombre})${datos ? `: ${datos}` : ""}`;
    return fila.nota_medica ? `${encabezado}\n  ${fila.nota_medica}` : encabezado;
  });

  return (
    "\n\nAtenciones anteriores vinculadas a este caso — el médico las asoció manualmente porque " +
    "las considera relevantes para razonar sobre este caso, aunque se registraron antes de que " +
    "existiera (ej. una visita de rutina que después resultó tener relación con el motivo de " +
    "consulta). Tenelas en cuenta igual que el resto del historial del caso:\n" +
    bloques.join("\n")
  );
}
