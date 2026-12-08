import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { moduloHabilitado } from "../tenantModulos";
import { medirVencidas } from "../asesor/iniciativas";
import { resumenDelDia } from "../asesor/resumenDia";
import { programar } from "./reloj";

// ---------------------------------------------------------------------
// EL TRABAJO DE LA MAÑANA DEL ASESOR — prompt 16b, §4 y §5.
//
// A LAS 6:00, y el orden de los dos pasos importa:
//
//   1. **medir las iniciativas que vencieron** —con la misma función que
//      midió su punto de partida—;
//   2. **generar el resumen del día**, que incluye el resultado de lo
//      que se acaba de medir.
//
// Al revés, el resumen de hoy diría «3 iniciativas van a vencer» y el de
// mañana informaría lo que ya se podía informar hoy.
//
// ---------------------------------------------------------------------
// A LAS 6:00, Y NO A LAS 4:30
// ---------------------------------------------------------------------
//
// Los jobs del CRM (4:00) y de fidelización (4:30) tienen que haber
// terminado: el resumen cuenta tareas y oportunidades que ellos crean.
// Y a las 6:00 todavía nadie abrió la clínica, así que el resumen está
// listo cuando la dirección entra.
//
// SE SALTEA LAS CLÍNICAS SIN EL MÓDULO y las que están en ventana de
// purga: generarle el resumen de la mañana a una clínica que se está
// yendo es gastarle crédito a nadie.
// ---------------------------------------------------------------------

export interface ResultadoAsesor {
  clinica: string;
  iniciativasMedidas: number;
  bloques: number;
  conTexto: boolean;
}

export async function correrAsesorDeTodas(): Promise<{
  resultados: ResultadoAsesor[];
  fallaron: string[];
  sinModulo: number;
}> {
  const r = await pool.query<{ id: string; nombre: string; zona_horaria: string | null }>(
    `SELECT t.id, t.nombre, t.zona_horaria
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE COALESCE(s.estado, 'activa') NOT IN ('finalizada', 'ventana_purga')
      ORDER BY t.nombre`
  );

  const resultados: ResultadoAsesor[] = [];
  const fallaron: string[] = [];
  let sinModulo = 0;

  for (const t of r.rows) {
    try {
      const tiene = await conAlcanceTenant(t.id, (db) => moduloHabilitado(db, t.id, "finanzas"));
      if (!tiene) {
        sinModulo++;
        continue;
      }
      const medidas = await conAlcanceTenant(t.id, (db) => medirVencidas(db, t.id));
      const resumen = await conAlcanceTenant(t.id, (db) =>
        resumenDelDia(db, t.id, { zonaHoraria: t.zona_horaria, regenerar: true })
      );
      resultados.push({
        clinica: t.nombre,
        iniciativasMedidas: medidas.length,
        bloques: resumen.bloques.length,
        conTexto: resumen.texto !== null,
      });
    } catch (err) {
      fallaron.push(t.nombre);
      console.error(
        `[asesor] no se pudo correr «${t.nombre}»:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { resultados, fallaron, sinModulo };
}

export function iniciarJobAsesor(): void {
  programar("0 6 * * *", () => {
    void correrAsesorDeTodas().then(({ resultados, fallaron, sinModulo }) => {
      const medidas = resultados.reduce((a, x) => a + x.iniciativasMedidas, 0);
      console.log(
        `[asesor] ${resultados.length} clínica(s): ${medidas} iniciativa(s) medida(s), ` +
          `${resultados.filter((x) => x.conTexto).length} resumen(es) redactados; ` +
          `${sinModulo} sin el módulo` +
          (fallaron.length > 0 ? `; fallaron: ${fallaron.join(", ")}` : "")
      );
    });
  });
}
