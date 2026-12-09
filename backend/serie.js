const { pool } = require("/app/src/db");
const textos = ['vacuna rabia','1036 vacuna rabia','vacuna de rabia','1035 vacuna multiple','vacuna multiple canina (canigen-novibac)','primer vacuna multiple','vacuna anual (multiple+tos+rabia)','vacuna anual canina (multiple + rabia)','vacuna anual canina (multiple + tos+ rabia)','vacuna anual canina (multiple + rabia) domicilio','1040 vacuna tos bordetella','vacuna bordetella (tos de perreras)','1625 vacuna de tos inyectada','1870 vacuna de tos nasal kc','vacuna anual felina (triple + leucemia + rabia)','vacuna triple felina + leucemia (feligen-novibac)','1041 vacuna triple','vacuna triple felina','vacuna canigen puppy','1037 vacuna puppy','1871 vacuna giardia','vacuna coronavirus canino','vacunación','viene a vacunas','promocion de vacuna anual','viene a vacunas pero se quedo prensada una una al subirse al carro','otiflex limpiador vacuna en 1 semana','examen de heces y luego iniciar vacunacion'];
(async () => {
  for (const t of textos) {
    const r = await pool.query("select prev_series_de_vacuna($1) s", [t]);
    console.log(("«" + t + "»").slice(0, 54).padEnd(56) + "{" + r.rows[0].s.join(", ") + "}");
  }
  await pool.end();
})().catch((e) => { console.error("FALLO " + e.message); process.exit(1); });
