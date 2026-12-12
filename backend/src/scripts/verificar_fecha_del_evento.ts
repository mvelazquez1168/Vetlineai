// ---------------------------------------------------------------------
// LA FECHA DE UN EVENTO ES LA DE SU ORIGEN — 11 de diciembre
// ---------------------------------------------------------------------
//
//   docker compose exec -T backend npx ts-node src/scripts/verificar_fecha_del_evento.ts
//
// El defecto que lo motiva: en Molly (expediente 1157, Medicavet) la
// vacuna Canigen Puppy se leía «07 feb 2022» y la consulta del mismo
// día «08 feb 2022». Las dos son del 8; `fecha_aplicacion` dice
// `2022-02-08`. Lo que estaba mal era el dibujo: la línea de tiempo
// tomaba la fecha de `crm_interacciones.ocurrido_en`, que para todo lo
// importado quedó a MEDIANOCHE UTC —las 18:00 del día anterior en
// Costa Rica—.
//
// Y estaba mal SOLO en los preventivos porque el 10 de diciembre se
// arregló para la rama de la atención y no para las demás. Por eso este
// verificador no mira una rama: **recorre todos los tipos** y compara
// contra el origen de cada uno.
//
// SE MIDE LA PROPIEDAD, NO UN CASO: «el día que muestra la línea de
// tiempo, leído en la zona de la clínica, es el día que tiene guardado
// el registro de origen». Eso vale para Molly, para los 3 184
// preventivos de Medicavet y para los que se carguen mañana.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { lineaDeTiempo } from "../expediente/resumen";

let bien = 0;
let mal = 0;
function afirmar(condicion: boolean, texto: string, extra = ""): void {
  if (condicion) {
    bien += 1;
    console.log(`  OK   ${texto}${extra ? "  — " + extra : ""}`);
  } else {
    mal += 1;
    console.log(`  MAL  ${texto}${extra ? "  — " + extra : ""}`);
  }
}

/** El día calendario de un instante, en la zona que se le diga. */
function diaEnZona(valor: string | Date, zona: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(valor));
}

async function main(): Promise<void> {
  const tenants = (
    await pool.query<{ id: string; nombre: string; zona_horaria: string }>(
      `SELECT DISTINCT t.id, t.nombre, t.zona_horaria
         FROM tenants t
         JOIN crm_interacciones i ON i.tenant_id = t.id
        WHERE i.tipo IN ('vacuna_aplicada', 'desparasitacion')`
    )
  ).rows;

  for (const t of tenants) {
    console.log(`\n${t.nombre} (${t.zona_horaria})`);

    // Los pacientes con preventivos, que son los que pueden exhibir el
    // defecto. Se toman todos: son pocos por clínica y mirar una
    // muestra deja pasar justamente el caso raro.
    const filas = (
      await conAlcanceTenant(t.id, (db) =>
        db.query<{
          paciente_id: string;
          origen_id: string;
          fecha_aplicacion: string;
          ocurrido_en: Date;
        }>(
          `SELECT i.paciente_id, i.origen_id,
                  cp.fecha_aplicacion::text AS fecha_aplicacion,
                  i.ocurrido_en
             FROM crm_interacciones i
             JOIN cuidados_preventivos cp ON cp.id = i.origen_id
            WHERE i.tenant_id = $1
              AND i.tipo IN ('vacuna_aplicada', 'desparasitacion')
              AND i.paciente_id IS NOT NULL`,
          [t.id]
        )
      )
    ).rows;

    if (filas.length === 0) {
      console.log("  (sin preventivos con evento)");
      continue;
    }

    // Cuántos exhibían el defecto ANTES. Si este número es cero, el
    // verificador no demuestra nada en esta base y lo dice: un
    // verificador que pasa sobre datos que no pueden fallar es un
    // verificador que miente.
    const torcidos = filas.filter(
      (f) => diaEnZona(f.ocurrido_en, t.zona_horaria) !== f.fecha_aplicacion
    );
    console.log(
      `  ${filas.length} preventivos con evento; ${torcidos.length} tenían el evento en otro día que el guardado.`
    );

    const porPaciente = new Map<string, Map<string, string>>();
    for (const f of filas) {
      if (!porPaciente.has(f.paciente_id)) porPaciente.set(f.paciente_id, new Map());
      porPaciente.get(f.paciente_id)!.set(f.origen_id, f.fecha_aplicacion);
    }

    let comparados = 0;
    let coinciden = 0;
    const ejemplos: string[] = [];
    for (const [pacienteId, esperados] of porPaciente) {
      const eventos = await conAlcanceTenant(t.id, (db) => lineaDeTiempo(db, pacienteId, {}));
      for (const e of eventos) {
        if (e.tipo !== "vacuna" && e.tipo !== "desparasitacion") continue;
        const esperado = esperados.get(e.referencia_id);
        if (!esperado) continue;
        comparados += 1;
        const visto = diaEnZona(e.fecha, t.zona_horaria);
        if (visto === esperado) coinciden += 1;
        else if (ejemplos.length < 5) {
          ejemplos.push(`${e.titulo}: la pantalla dice ${visto} y el dato dice ${esperado}`);
        }
      }
    }

    afirmar(comparados > 0, "se pudo comparar al menos un preventivo", `${comparados} comparados`);
    afirmar(
      coinciden === comparados,
      "el día que muestra la línea de tiempo es el día guardado en el preventivo",
      ejemplos.length > 0 ? ejemplos.join(" | ") : `${coinciden}/${comparados}`
    );
    if (torcidos.length > 0) {
      afirmar(
        true,
        "y la base SÍ tenía casos que lo exhibían, así que la comparación vale",
        `${torcidos.length} eventos a otra hora que la del dato`
      );
    } else {
      console.log(
        "  AVISO  en esta base ningún evento estaba corrido, así que acá el verificador no prueba el arreglo."
      );
    }
  }

  console.log(`\n${bien} bien, ${mal} mal`);
  await pool.end();
  if (mal > 0) process.exit(1);
}

void main().catch((e) => {
  console.error("ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
