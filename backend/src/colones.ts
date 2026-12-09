// ---------------------------------------------------------------------
// UN MONTO EN COLONES, ESCRITO DE UNA SOLA FORMA
// ---------------------------------------------------------------------
//
// Encontrado el 9 de diciembre, buscando dónde estaba el formateador
// para el PDF de la consulta: **no estaba en ningún lado, estaba en seis
// lados**. Seis copias privadas de la misma función, cada una en su
// archivo:
//
//   `appCliente/reportePatrocinador.ts`, `asesor/herramientas.ts`,
//   `asesor/iniciativas.ts`, `asesor/resumenDia.ts`,
//   `crm/campanas.ts` y `crm/indicadores.ts`.
//
// Hoy las seis dan el mismo texto —todas redondean a colón entero—, y
// eso es justamente lo que hace que la divergencia no se note: el día
// que una pase a dos decimales, el informe del patrocinador y el del
// asesor dirán montos distintos del mismo número y nadie va a sospechar
// del formateador.
//
// Esta es la única, y la usa lo nuevo. **Las seis copias siguen en su
// lugar**: unificarlas toca el asesor y el CRM, que es un cambio aparte
// con su propia corrida de verificadores, y va anotado en la bitácora
// del 9 de diciembre para hacerlo como lo que es y no de contrabando
// dentro de otra tarea.
//
// NO LLEVA DECIMALES a propósito: en Costa Rica nadie dice «mil
// doscientos colones con cincuenta céntimos». El céntimo existe en la
// factura electrónica —y ahí el formateador es otro, con dos decimales,
// porque Hacienda lo exige— pero no en lo que una persona lee.
// ---------------------------------------------------------------------

/** «₡1 250». Redondea a colón entero. */
export function colones(valor: number | string | null | undefined): string {
  const n = Number(valor ?? 0);
  if (!Number.isFinite(n)) return "₡0";
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}
