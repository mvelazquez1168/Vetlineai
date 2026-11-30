import { pool } from "../db";
import { recalcularEstacionalidadDeTodas } from "../jobs/estacionalidad.job";

// ---------------------------------------------------------------------
// Corre a mano lo que el trabajo nocturno hace a las 3:30 (13b, §9).
//
//   npm run estacionalidad:recalcular
//
// Existe para no tener que esperar hasta la noche —ni abrir la pantalla
// y apretar el botón clínica por clínica— después de cargar historial.
// Es el MISMO código del job: si esto anda y el job no, el problema es
// el cron y no el cálculo.
// ---------------------------------------------------------------------
(async () => {
  const { resultados, fallaron, eventosSembrados } = await recalcularEstacionalidadDeTodas();
  console.log(`Calendario: ${eventosSembrados} evento(s) nuevo(s).`);
  for (const r of resultados) {
    console.log(
      `  ${r.clinica}: ${r.meses} mes(es), ${r.series} serie(s), ` +
        `${r.conIndices} con índices, ${r.pronosticos} proyección(es), ` +
        `${r.sinDatos} sin historia, ${r.realesAnotados} real(es) anotado(s).`
    );
  }
  if (fallaron.length > 0) console.error(`Fallaron: ${fallaron.join(", ")}`);
  await pool.end();
  if (fallaron.length > 0) process.exit(1);
})();
