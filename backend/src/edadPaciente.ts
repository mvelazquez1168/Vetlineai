// prompt_code_paciente_nacimiento_estado.md, Parte B1 — edad y fecha de
// nacimiento no conviven como datos independientes: cuando hay fecha de
// nacimiento, la edad SIEMPRE se deriva de ella (nunca se lee edad_anios
// aparte); cuando no la hay, se sigue usando edad_anios tal cual. Un único
// punto de cálculo para que el agente, la ficha del paciente, la receta y
// el informe nunca muestren números distintos entre sí.
/**
 * LA MISMA REGLA, EN SQL. Vive acá, pegada a la de TypeScript, porque
 * son el mismo criterio y separarlas es cómo se termina con dos edades
 * distintas para el mismo animal.
 *
 * Igual que `calcularEdadEfectiva`: si hay fecha de nacimiento MANDA
 * ella, y solo si no la hay se usa `edad_anios`, que es la que alguien
 * tecleó alguna vez y no envejece sola.
 *
 * Espera el alias `pa` para `pacientes`. Devuelve años con decimal, o
 * NULL si la ficha no tiene ninguno de los dos datos.
 */
export const EDAD_EFECTIVA_SQL = `(
  CASE
    WHEN pa.fecha_nacimiento IS NOT NULL
      THEN round((CURRENT_DATE - pa.fecha_nacimiento)::numeric / 365.25, 1)
    ELSE pa.edad_anios::numeric
  END
)`;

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
 * `calcularEdadEfectiva` devuelve 5.3 y la ficha mostraba «0.5 años»
 * para un cachorro de seis meses. Convertir un decimal en una frase es
 * una decisión --¿5,3 años o 5 años y 4 meses?-- y vive acá, al lado del
 * cálculo, porque la ficha, el encabezado, las listas, el PDF, la receta,
 * los mensajes y la app del cliente tienen que decir lo mismo.
 *
 * ---------------------------------------------------------------------
 * LA REGLA, TAL CUAL LA FIJÓ MIGUEL EL 14 DE DICIEMBRE
 * ---------------------------------------------------------------------
 *
 *   menos de 1 mes ...... en semanas      «3 semanas»
 *   de 1 a 11 meses ..... en meses        «6 meses»
 *   de 1 a 2 años ....... años y meses    «1 año y 4 meses»
 *   2 años o más ........ en años         «5 años»
 *
 * **NUNCA DECIMALES.** Era el defecto: Ares (N.º 2098) mostraba «0.5
 * años», que no es una edad que nadie use para un cachorro.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ SEMANAS Y NO DÍAS
 * ---------------------------------------------------------------------
 *
 * Antes decía días («23 días»). Lo cambió Miguel a semanas, y tiene
 * sentido: la clínica habla en semanas de un cachorro --el calendario de
 * vacunas se cuenta así-- y «3 semanas» se entiende de un vistazo mejor
 * que «21 días». Por debajo de una semana se dice **«menos de 1 semana»**
 * en vez de «0 semanas», que es lo que daría el redondeo y no significa
 * nada.
 *
 * ---------------------------------------------------------------------
 * LOS CRUCES, QUE SON DONDE SE ROMPEN ESTAS FUNCIONES
 * ---------------------------------------------------------------------
 *
 * · **Justo 1 mes** cae en meses, no en semanas: «1 mes».
 * · **11 meses y 29 días** sigue en meses --11-- y no salta a «1 año»:
 *   el tramo de meses se calcula con `Math.floor`, no redondeando.
 * · **Justo 1 año** es «1 año», sin meses colgando.
 * · **1 año y 12 meses** no existe: cuando el redondeo de los meses da
 *   12, se suma un año y los meses quedan en cero. Sin esto, un animal de
 *   1,99 años habría mostrado «1 año y 12 meses».
 * · **Justo 2 años** es «2 años», y de ahí en adelante los meses no se
 *   dicen más.
 */
export function edadLegible(edadAnios: number | null): string | null {
  if (edadAnios === null || !Number.isFinite(edadAnios) || edadAnios < 0) return null;

  const dias = Math.round(edadAnios * 365.25);

  // MENOS DE UN MES: en semanas.
  const MESES_EN_ANIOS = 1 / 12;
  if (edadAnios < MESES_EN_ANIOS) {
    const semanas = Math.floor(dias / 7);
    if (semanas < 1) return "menos de 1 semana";
    return `${semanas} ${semanas === 1 ? "semana" : "semanas"}`;
  }

  // DE 1 A 11 MESES: en meses. `floor` y no `round`, para que 11 meses y
  // 29 días sigan siendo 11 meses y no se conviertan en un año.
  const mesesTotales = Math.floor(edadAnios * 12);
  if (mesesTotales < 12) {
    return `${mesesTotales} ${mesesTotales === 1 ? "mes" : "meses"}`;
  }

  // DE 1 A 2 AÑOS: años y meses. Entre «1 año» y «1 año y 11 meses» hay
  // un animal distinto.
  let anios = Math.floor(edadAnios);
  let meses = Math.round((edadAnios - anios) * 12);
  // El redondeo puede dar 12: eso es un año más, no «1 año y 12 meses».
  if (meses >= 12) {
    anios += 1;
    meses = 0;
  }
  if (anios < 2 && meses > 0) {
    return `${anios} ${anios === 1 ? "año" : "años"} y ${meses} ${meses === 1 ? "mes" : "meses"}`;
  }

  // 2 AÑOS O MÁS: en años, sin meses.
  return `${anios} ${anios === 1 ? "año" : "años"}`;
}

/**
 * La edad legible a partir de lo que guarda `pacientes`.
 *
 * Es el atajo que usan los veinte lugares que tienen la fila del paciente
 * y quieren la frase: encadenar `edadLegible(calcularEdadEfectiva(...))`
 * a mano en cada uno es la copia que un día se escribe distinta.
 */
export function edadLegibleDe(
  fechaNacimiento: Date | string | null,
  edadAnios: number | string | null
): string | null {
  return edadLegible(calcularEdadEfectiva(fechaNacimiento, edadAnios));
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
