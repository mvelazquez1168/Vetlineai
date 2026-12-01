// Siembra de DEMOSTRACIÓN para la vista «Analítica» del laboratorio
// (ajustes de laboratorio del 2026-11-30, cierre del prompt).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sembrar_demo_laboratorio.ts <tenantId>
//
// LO QUE EL PROMPT PIDE VER: «un paciente con al menos 4 estudios en 2
// años, con valores numéricos dentro y fuera de rango y algún
// cualitativo». Son seis, y cada uno existe por algo:
//
//   −24 meses  química + hemograma, todo normal: el punto de partida.
//   −18 meses  la creatinina empieza a subir: dentro de rango todavía.
//   −12 meses  creatinina y BUN FUERA de rango, y —el mismo día— una
//              citología de piel con cultivo positivo, Gram y KOH: el
//              estudio sin un solo número.
//    −6 meses  mejoran con tratamiento, el cultivo da negativo: así la
//              columna «Variación» tiene un caso que ACERCA al rango y
//              no se pinta de rojo aunque el número baje.
//    −1 mes    vuelve a empeorar la creatinina: el caso que SÍ se pinta.
//
// Con eso, la pantalla muestra de una sola vez: serie larga, banda de
// referencia por especie, un analito que empeora, uno que mejora, una
// línea de tiempo de un cualitativo y un texto libre sin gráfica.
//
// RE-CORRIBLE: el paciente se busca por su nombre antes de crearlo, y
// si ya tiene estudios sembrados no se agregan otros. Las fechas se
// escriben hacia atrás a propósito —`solicitarEstudio` fecha en el día
// de hoy, que es lo correcto en la clínica— y acá hace falta historia.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { cargarResultados, solicitarEstudio } from "../expediente/laboratorio";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { hoyEnLaClinica } from "../fecha";

const NOMBRE = "Nube";

/** Cada estudio con su antigüedad en meses, su tipo y sus resultados. */
const HISTORIA: Array<{
  mesesAtras: number;
  tipo: string;
  laboratorio?: string;
  resultados: Parameters<typeof cargarResultados>[3];
  nota: string;
}> = [
  {
    mesesAtras: 24,
    tipo: "Química sanguínea",
    nota: "punto de partida, todo normal",
    resultados: [
      { codigo: "CREA", analito: "Creatinina", valor: 1.0 },
      { codigo: "BUN", analito: "BUN", valor: 18 },
      { codigo: "ALT", analito: "ALT", valor: 48 },
      { codigo: "HTO", analito: "Hematocrito", valor: 48 },
    ],
  },
  {
    mesesAtras: 18,
    tipo: "Química sanguínea",
    nota: "la creatinina sube, todavía dentro de rango",
    resultados: [
      { codigo: "CREA", analito: "Creatinina", valor: 1.4 },
      { codigo: "BUN", analito: "BUN", valor: 24 },
      { codigo: "ALT", analito: "ALT", valor: 52 },
      { codigo: "HTO", analito: "Hematocrito", valor: 45 },
    ],
  },
  {
    mesesAtras: 12,
    tipo: "Química sanguínea",
    laboratorio: "Laboratorio Veterinario Central",
    nota: "creatinina y BUN fuera de rango",
    resultados: [
      { codigo: "CREA", analito: "Creatinina", valor: 2.8 },
      { codigo: "BUN", analito: "BUN", valor: 46 },
      { codigo: "ALT", analito: "ALT", valor: 61 },
      { codigo: "HTO", analito: "Hematocrito", valor: 37 },
    ],
  },
  {
    mesesAtras: 12,
    tipo: "Citología de piel",
    nota: "el estudio descriptivo: cultivo positivo, Gram y KOH",
    resultados: [
      { codigo: "CULT_HONGOS", analito: "Cultivo para hongos", valorTexto: "positivo" },
      {
        codigo: "GRAM",
        analito: "Tinción de Gram",
        valorTexto: "Cocos gram positivos en cúmulos, abundantes. Sin levaduras.",
      },
      { codigo: "KOH", analito: "KOH / raspado cutáneo", valorTexto: "negativo" },
    ],
  },
  {
    mesesAtras: 6,
    tipo: "Química sanguínea",
    nota: "mejora con tratamiento y el cultivo da negativo",
    resultados: [
      { codigo: "CREA", analito: "Creatinina", valor: 1.9 },
      { codigo: "BUN", analito: "BUN", valor: 31 },
      { codigo: "ALT", analito: "ALT", valor: 50 },
      { codigo: "HTO", analito: "Hematocrito", valor: 42 },
      { codigo: "CULT_HONGOS", analito: "Cultivo para hongos", valorTexto: "negativo" },
    ],
  },
  {
    mesesAtras: 1,
    tipo: "Química sanguínea",
    nota: "vuelve a empeorar: el caso que la columna Variación pinta en rojo",
    resultados: [
      { codigo: "CREA", analito: "Creatinina", valor: 2.4 },
      { codigo: "BUN", analito: "BUN", valor: 39 },
      { codigo: "ALT", analito: "ALT", valor: 55 },
      { codigo: "HTO", analito: "Hematocrito", valor: 40 },
      { codigo: "DIROFILARIA", analito: "Dirofilaria (antígeno)", valorTexto: "negativo" },
    ],
  },
];

async function main() {
  exigirEntornoDeDesarrollo("sembrar_demo_laboratorio");

  const tenantId = process.argv[2];
  if (!tenantId) {
    console.error("Uso: … sembrar_demo_laboratorio.ts <tenantId>");
    process.exit(1);
  }
  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rows.length === 0) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(1);
  }
  console.log(`Clínica: ${t.rows[0].nombre}`);

  const medico = (
    await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
      [tenantId]
    )
  ).rows[0];
  const cliente = (
    await pool.query<{ id: string }>(
      `SELECT id FROM propietarios WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
      [tenantId]
    )
  ).rows[0];
  if (!cliente) {
    console.error("Esta clínica no tiene ningún cliente: sembrá primero el expediente.");
    process.exit(1);
  }

  // El paciente. Se busca por nombre para poder correr el script de nuevo.
  let pacienteId = (
    await pool.query<{ id: string }>(
      `SELECT id FROM pacientes WHERE tenant_id = $1 AND nombre = $2 LIMIT 1`,
      [tenantId, NOMBRE]
    )
  ).rows[0]?.id;

  if (!pacienteId) {
    pacienteId = (
      await pool.query<{ id: string }>(
        // El peso NO es una columna del paciente: vive en las
        // mediciones de la atencion, y el encabezado del expediente
        // toma la ultima. Sembrarlo aca seria inventar un segundo lugar
        // donde vive el peso.
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza, sexo,
                                estado_reproductivo, fecha_nacimiento, numero_expediente)
         VALUES ($1,$2,$3,'Canino','Labrador Retriever','hembra','castrado',
                 (CURRENT_DATE - INTERVAL '9 years')::date,
                 (SELECT COALESCE(max(numero_expediente),0) + 1 FROM pacientes WHERE tenant_id = $1))
         RETURNING id`,
        [tenantId, cliente.id, NOMBRE]
      )
    ).rows[0].id;
    console.log(`Paciente ${NOMBRE} creado (labradora de 9 años).`);
  } else {
    console.log(`Paciente ${NOMBRE} ya existía.`);
  }

  const yaHay = Number(
    (
      await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM exp_estudios_lab WHERE paciente_id = $1`,
        [pacienteId]
      )
    ).rows[0].n
  );
  if (yaHay > 0) {
    console.log(`${NOMBRE} ya tiene ${yaHay} estudio(s): no se agrega nada.`);
    await pool.end();
    return;
  }

  // HOY ES EL DÍA DE LA CLÍNICA, no el del servidor (D-010): un estudio
  // sembrado a las 19:00 de Costa Rica no puede quedar fechado mañana.
  const hoy = await hoyEnLaClinica(pool, tenantId);

  for (const paso of HISTORIA) {
    // La fecha se calcula UNA VEZ y sirve para las tres cosas: la muestra,
    // la solicitud y el resultado. Restar meses lo hace Postgres, que es
    // el que sabe que el 31 de marzo menos un mes es el 28 de febrero.
    const fecha = (
      await pool.query<{ f: string }>(
        `SELECT (($1::date) - ($2 || ' months')::interval)::date::text AS f`,
        [hoy, String(paso.mesesAtras)]
      )
    ).rows[0].f;

    await conAlcanceTenant(tenantId, async (db) => {
      const e = await solicitarEstudio(db, tenantId, {
        pacienteId: pacienteId!,
        tipoEstudio: paso.tipo,
        esExterno: !!paso.laboratorio,
        laboratorio: paso.laboratorio,
        personaId: medico?.id,
        conResultado: true,
        fechaMuestra: fecha,
      });
      await cargarResultados(db, tenantId, e.id, paso.resultados);

      // LAS FECHAS, HACIA ATRÁS. `solicitarEstudio` fecha la solicitud y
      // el resultado en el día de hoy, que es lo correcto cuando la
      // clínica carga un informe; acá se necesita la historia de dos
      // años que la vista Analítica tiene que graficar.
      await db.query(
        `UPDATE exp_estudios_lab
            SET fecha_solicitud = $2::date, fecha_resultado = $2::date
          WHERE id = $1`,
        [e.id, fecha]
      );
    });
    console.log(`${fecha} (−${paso.mesesAtras} meses) · ${paso.tipo} — ${paso.nota}`);
  }

  console.log(
    `\nListo: ${HISTORIA.length} estudios en 2 años para ${NOMBRE}. ` +
      "Expediente › Laboratorio › Analítica."
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
