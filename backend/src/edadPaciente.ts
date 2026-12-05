// prompt_code_paciente_nacimiento_estado.md, Parte B1 — edad y fecha de
// nacimiento no conviven como datos independientes: cuando hay fecha de
// nacimiento, la edad SIEMPRE se deriva de ella (nunca se lee edad_anios
// aparte); cuando no la hay, se sigue usando edad_anios tal cual. Un único
// punto de cálculo para que el agente, la ficha del paciente, la receta y
// el informe nunca muestren números distintos entre sí.
export function calcularEdadEfectiva(
  fechaNacimiento: Date | string | null,
  edadAnios: number | string | null
): number | null {
  if (fechaNacimiento) {
    const fecha = fechaNacimiento instanceof Date ? fechaNacimiento : new Date(fechaNacimiento);
    const diasVividos = (Date.now() - fecha.getTime()) / (1000 * 60 * 60 * 24);
    return Math.round((diasVividos / 365.25) * 10) / 10;
  }
  return edadAnios === null || edadAnios === undefined ? null : Number(edadAnios);
}

/**
 * La edad COMO SE LEE, no como se calcula.
 *
 * `calcularEdadEfectiva` devuelve 5.3, y el diseño de la app muestra
 * «5 años». Convertir un decimal en una frase es una decisión —¿5,3 años
 * o 5 años y 4 meses?— y vive acá, al lado del cálculo, porque la app
 * del cliente, la ficha y el carné tienen que decir lo mismo.
 *
 * MENOS DE UN AÑO SE DICE EN MESES. «0,6 años» no es una edad que nadie
 * use para un cachorro; «7 meses», sí. Y por debajo del mes, en días:
 * es la diferencia entre un recién nacido y un animal de tres semanas, y
 * para una mascota de esa edad esa diferencia importa.
 */
export function edadLegible(edadAnios: number | null): string | null {
  if (edadAnios === null || !Number.isFinite(edadAnios) || edadAnios < 0) return null;

  const dias = Math.round(edadAnios * 365.25);
  if (dias < 31) return `${dias} ${dias === 1 ? "día" : "días"}`;

  const meses = Math.floor(edadAnios * 12);
  if (meses < 12) return `${meses} ${meses === 1 ? "mes" : "meses"}`;

  const anios = Math.floor(edadAnios);
  const mesesRestantes = Math.round((edadAnios - anios) * 12);
  // Hasta los dos años se agregan los meses: entre «1 año» y «1 año y
  // 11 meses» hay un animal distinto. De ahí en adelante sobran.
  if (anios < 2 && mesesRestantes > 0) {
    return `${anios} año y ${mesesRestantes} ${mesesRestantes === 1 ? "mes" : "meses"}`;
  }
  return `${anios} ${anios === 1 ? "año" : "años"}`;
}

// vetline-clinic-01, punto 3.1 — la operación inversa, y vive acá por lo
// mismo que la de arriba: si el cálculo de ida y el de vuelta estuvieran
// en archivos distintos, nada garantizaría que sean consistentes entre
// sí (guardar "4 años" y que la ficha después muestre 3.9).
//
// Existe porque la edad ya no se guarda como número: cuando el tutor solo
// sabe la edad aproximada, se deriva una fecha de nacimiento y se marca
// `pacientes.fecha_nacimiento_estimada = true`. Así hay UNA sola
// representación de la edad en la base, y la bandera dice si es exacta.
//
// Se usa 365.25 (el mismo divisor que `calcularEdadEfectiva`) para que el
// viaje de ida y vuelta devuelva el mismo número: guardar 4 años y leer
// la edad efectiva da 4, no 3.9.
export function fechaNacimientoDesdeEdad(edadAnios: number): string {
  const dias = edadAnios * 365.25;
  const fecha = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
  // YYYY-MM-DD en UTC: la columna es DATE (sin hora ni zona), así que
  // el día exacto no depende de la zona de nadie. Un día de corrimiento
  // sobre una edad declarada "aproximada" no significa nada, y usar la
  // zona de la clínica acá daría la falsa impresión de que sí.
  return fecha.toISOString().slice(0, 10);
}
