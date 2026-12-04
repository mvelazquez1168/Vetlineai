import { PoolClient } from "pg";
import { calcularEdadEfectiva } from "../edadPaciente";
import { alergiasDePaciente, problemasDePaciente } from "./clinico";
import { encabezadoDeExpediente } from "./resumen";

// ---------------------------------------------------------------------
// LO QUE EL CASO DE VETLINE AI RECIBE DEL EXPEDIENTE
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El momento en que el médico más necesita a Vetline Ai es cuando
// todavía no hay caso: tiene enfrente un paciente difícil. Si para
// abrirlo tiene que salir del expediente, entrar a Vetline Ai y volver
// a escribir especie, raza, edad, peso, antecedentes y medicación, no
// lo va a hacer.
//
// Esto arma ese texto una vez, leyendo lo que el expediente ya tiene.
//
// ---------------------------------------------------------------------
// LO QUE **NO** VIAJA: NADA DEL DUEÑO
// ---------------------------------------------------------------------
//
// Ni nombre, ni teléfono, ni correo, ni cédula, ni dirección. El caso es
// clínico y el agente no necesita saber de quién es la mascota para
// razonar sobre ella; mandarlo sería entregar datos personales a un
// modelo sin ninguna razón clínica.
//
// Y NO SE CONFÍA EN «ME ACORDÉ DE NO PONERLO»: el verificador tiene una
// aserción que busca el nombre, el teléfono y el correo del dueño en el
// texto armado, con un cliente de prueba cuyos datos son reconocibles.
// Es la única forma de que siga siendo cierto dentro de tres cambios.
// ---------------------------------------------------------------------

export interface ContextoParaElCaso {
  /** El texto listo, para el motivo del caso o el primer mensaje. */
  texto: string;
  /** Las partes, para que la pantalla pueda mostrarlas separadas. */
  partes: Array<{ titulo: string; contenido: string }>;
  /** Si hay una atención abierta, su id: el caso queda ligado a ella. */
  atencionAbiertaId: string | null;
}

/**
 * El contexto clínico de un paciente, para abrir un caso.
 *
 * Reusa `encabezadoDeExpediente` —que ya trae alertas, problemas,
 * alergias y medicación activa con sus reglas— en vez de repetir sus
 * consultas. Lo único que agrega son los datos del paciente y los
 * últimos resultados de laboratorio con su rango.
 */
export async function contextoParaElCaso(
  db: PoolClient,
  pacienteId: string
): Promise<ContextoParaElCaso> {
  const encabezado = await encabezadoDeExpediente(db, pacienteId);
  const p = encabezado.paciente as Record<string, unknown>;

  const partes: Array<{ titulo: string; contenido: string }> = [];

  // --- 1. EL PACIENTE ------------------------------------------------
  //
  // LA EDAD SALE DEL PUNTO ÚNICO (`calcularEdadEfectiva`). Ya hubo cinco
  // cálculos distintos de edad en este repo y un paciente que cumplía
  // años salía con un año menos en uno de ellos.
  const anios = calcularEdadEfectiva(
    (p.fecha_nacimiento as string | null) ?? null,
    (p.edad_anios as number | null) ?? null
  );
  const datos = [
    p.especie ? `especie: ${p.especie}` : null,
    p.raza ? `raza: ${p.raza}` : null,
    p.sexo ? `sexo: ${p.sexo}` : null,
    p.estado_reproductivo ? `estado reproductivo: ${p.estado_reproductivo}` : null,
    anios === null ? null : `edad: ${Math.round(anios)} año(s)`,
  ].filter(Boolean);

  // EL PESO ES EL DE LA ÚLTIMA ATENCIÓN, con su fecha: un peso sin fecha
  // no sirve para calcular una dosis.
  const peso = await db.query<{ peso: string; cuando: string }>(
    `SELECT a.peso::text AS peso, a.creado_en::date::text AS cuando
       FROM atenciones a
      WHERE a.paciente_id = $1 AND a.peso IS NOT NULL
      ORDER BY a.creado_en DESC LIMIT 1`,
    [pacienteId]
  );
  if (peso.rows[0]) {
    datos.push(`peso: ${peso.rows[0].peso} kg (medido el ${peso.rows[0].cuando})`);
  }
  if (datos.length > 0) partes.push({ titulo: "Paciente", contenido: datos.join(", ") });

  // --- 2. ANTECEDENTES Y PATOLOGÍAS PERMANENTES ----------------------
  const problemas = await problemasDePaciente(db, pacienteId);
  const permanentes = problemas.filter((x) => x.estado === "cronico");
  const activos = problemas.filter((x) => x.estado === "activo");
  if (permanentes.length > 0) {
    partes.push({
      titulo: "Patologías permanentes",
      contenido: permanentes.map((x) => x.descripcion).join("; "),
    });
  }
  if (activos.length > 0) {
    partes.push({
      titulo: "Problemas activos",
      contenido: activos.map((x) => x.descripcion).join("; "),
    });
  }

  // --- 3. ALERGIAS ---------------------------------------------------
  const alergias = await alergiasDePaciente(db, pacienteId);
  if (alergias.length > 0) {
    partes.push({
      titulo: "Alergias",
      contenido: alergias
        .map((a) => `${a.sustancia}${a.severidad ? ` (${a.severidad})` : ""}`)
        .join("; "),
    });
  }

  // --- 4. LA ATENCIÓN EN CURSO, SI LA HAY ----------------------------
  const atencion = await db.query<{
    id: string;
    motivo_consulta: string | null;
    anamnesis: string | null;
    examen_general: string | null;
    evaluacion: string | null;
  }>(
    `SELECT id, motivo_consulta, anamnesis, examen_general, evaluacion
       FROM atenciones
      WHERE paciente_id = $1 AND estado <> 'cerrada'
      ORDER BY creado_en DESC LIMIT 1`,
    [pacienteId]
  );
  const abierta = atencion.rows[0] ?? null;
  if (abierta) {
    const hallazgos = [
      abierta.motivo_consulta ? `motivo: ${abierta.motivo_consulta}` : null,
      abierta.anamnesis ? `anamnesis: ${abierta.anamnesis}` : null,
      abierta.examen_general ? `examen: ${abierta.examen_general}` : null,
      abierta.evaluacion ? `evaluación: ${abierta.evaluacion}` : null,
    ].filter(Boolean);
    if (hallazgos.length > 0) {
      partes.push({ titulo: "Atención en curso", contenido: hallazgos.join("\n") });
    }
  }

  // --- 5. MEDICACIÓN ACTUAL ------------------------------------------
  if (encabezado.medicacionActiva.length > 0) {
    partes.push({
      titulo: "Medicación actual",
      contenido: encabezado.medicacionActiva
        .map((m) =>
          [m.medicamento, m.dosis, m.frecuencia].filter(Boolean).join(" ")
        )
        .join("; "),
    });
  }

  // --- 6. LOS ÚLTIMOS RESULTADOS DE LABORATORIO, CON SU RANGO --------
  //
  // CON EL RANGO Y NO SOLO EL VALOR: «creatinina 2,4» no dice nada sin
  // saber que el rango de la especie es 0,5 a 1,8. El rango está en la
  // fila del resultado porque lo trae el laboratorio.
  const lab = await db.query<{
    estudio: string;
    cuando: string;
    analito: string;
    valor: string | null;
    unidad: string | null;
    ref_min: string | null;
    ref_max: string | null;
    bandera: string | null;
  }>(
    `SELECT e.tipo_estudio AS estudio, e.fecha_resultado::date::text AS cuando,
            COALESCE(an.nombre, r.analito_texto) AS analito,
            COALESCE(r.valor::text, r.valor_texto) AS valor, r.unidad,
            r.ref_min::text AS ref_min, r.ref_max::text AS ref_max,
            r.bandera
       FROM exp_estudios_lab e
       JOIN exp_lab_resultados r ON r.estudio_id = e.id
       -- LA TABLA SE LLAMA «exp_analitos». Acá decía «lab_analitos»,
       -- que NO EXISTE: la consulta fallaba con «relation does not
       -- exist» y con ella toda la apertura del caso. El defecto venía
       -- del commit del 3 de diciembre, donde este módulo se escribió
       -- sin llegar a correrlo, y lo encontró el verificador la primera
       -- vez que lo ejecutó de verdad.
       LEFT JOIN exp_analitos an ON an.id = r.analito_id
      WHERE e.paciente_id = $1 AND e.fecha_resultado IS NOT NULL
        AND e.fecha_resultado = (
          SELECT max(e2.fecha_resultado) FROM exp_estudios_lab e2
           WHERE e2.paciente_id = $1 AND e2.fecha_resultado IS NOT NULL
        )
      -- POR EL ORDEN DE LA PLANILLA, que es como el médico lo lee, y
      -- lo anormal primero. «r.analito» no existe como columna: era
      -- otro nombre inventado del mismo commit sin correr.
      ORDER BY r.bandera NULLS LAST, r.orden NULLS LAST, analito`,
    [pacienteId]
  );
  if (lab.rows.length > 0) {
    const lineas = lab.rows.map((r) => {
      const rango =
        r.ref_min !== null && r.ref_max !== null ? ` [ref. ${r.ref_min}–${r.ref_max}]` : "";
      const fuera = r.bandera && r.bandera !== "normal" ? ` ← ${r.bandera}` : "";
      return `${r.analito}: ${r.valor ?? "—"}${r.unidad ? ` ${r.unidad}` : ""}${rango}${fuera}`;
    });
    partes.push({
      titulo: `Laboratorio del ${lab.rows[0].cuando} (${lab.rows[0].estudio})`,
      contenido: lineas.join("\n"),
    });
  }

  return {
    texto: partes.map((x) => `${x.titulo}: ${x.contenido}`).join("\n"),
    partes,
    atencionAbiertaId: abierta?.id ?? null,
  };
}
