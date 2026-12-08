import cron from "node-cron";
import { ZONA_POR_OMISION } from "../fecha";

// ---------------------------------------------------------------------
// LOS TRABAJOS PROGRAMADOS CORREN EN HORA DE COSTA RICA
// ---------------------------------------------------------------------
//
// Los veintiún `cron.schedule` del sistema estaban escritos con horas
// que parecen de la clínica —«0 6 * * *», las seis de la mañana— y se
// evaluaban con el reloj del servidor, que corre en UTC. En Costa Rica
// eso son seis horas antes:
//
//   · el resumen de la mañana, pensado para las 6:00, se generaba a
//     medianoche. Se vio en la clínica de demostración: «Generado el
//     2026-12-07 00:00»;
//   · los recordatorios de cita de las 7:00 salían a la 1:00;
//   · el cierre de ciclo de las 5:00 corría a las 23:00 del día
//     anterior, que para un corte mensual es el mes equivocado.
//
// No alcanza con correr las horas seis lugares: el día que el servidor
// cambie de región, o que se agregue un horario de verano, el error
// vuelve. La hora se declara con su zona.
//
// ---------------------------------------------------------------------
// UNA SOLA ZONA PARA TODOS LOS TRABAJOS, Y POR QUÉ
// ---------------------------------------------------------------------
//
// Cada trabajo recorre TODAS las clínicas en una sola corrida, así que
// no puede dispararse en la zona de cada una: son veinte zonas y una
// sola corrida. La zona de la plataforma es la de la operación —Costa
// Rica— y es la que hace que «las seis de la mañana» signifique las
// seis de la mañana para quien mira el sistema.
//
// Lo que SÍ es por clínica es el contenido: cada trabajo resuelve su
// «hoy» con la zona del tenant dentro de `conAlcanceTenant` (V-011).
// Esto decide CUÁNDO arranca la corrida, no QUÉ día considera cada
// clínica.
//
// `TZ_TRABAJOS` permite moverlo sin tocar código el día que la operación
// no sea en Costa Rica.
// ---------------------------------------------------------------------

export const ZONA_DE_LOS_TRABAJOS = process.env.TZ_TRABAJOS?.trim() || ZONA_POR_OMISION;

/**
 * Programa un trabajo en la zona de la plataforma.
 *
 * ES LA ÚNICA PUERTA: `verificar_hora_de_la_clinica` falla si aparece un
 * `cron.schedule` fuera de este archivo. Un trabajo programado con el
 * reloj del servidor es un trabajo que corre a una hora que nadie
 * eligió.
 */
export function programar(expresion: string, tarea: () => void): void {
  cron.schedule(expresion, tarea, { timezone: ZONA_DE_LOS_TRABAJOS });
}

/** Para el log de arranque: deja dicho a qué hora van a correr. */
export function anunciarZonaDeLosTrabajos(): void {
  console.log(
    `[trabajos] Las tareas programadas corren en hora de ${ZONA_DE_LOS_TRABAJOS}. ` +
      `El contenido de cada una sigue usando la zona de cada clínica.`
  );
}
