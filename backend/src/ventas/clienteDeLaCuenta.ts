import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// A QUÉ PROPIETARIO PERTENECE UNA CUENTA QUE SOLO TRAE UN NOMBRE
// Decisión de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// `vta_cuentas` guardaba el cliente dos veces: `propietario_id` —el
// enlace real— y `cliente_nombre` —texto suelto—. Medido en producción
// antes de tocar nada: 24 336 cuentas con nombre y sin enlace.
//
// La regla para cerrar esa brecha es **una sola**, y vive acá porque la
// usan TRES cosas que si cada una tuviera la suya darían resultados
// distintos sobre los mismos datos:
//
//   · el relleno de lo que ya está cargado (`enlazar_cuentas_por_nombre`);
//   · la importación diaria de Digital Vet (`ventasDiarias.ts`), para que
//     lo que Fiorela cargue mañana no repita el problema;
//   · la migración de ventas (`etapa2Ventas.ts`), por lo mismo.
//
// ---------------------------------------------------------------------
// EXACTA Y ÚNICA, Y NADA MÁS QUE ESO
// ---------------------------------------------------------------------
//
// «Solo con coincidencia EXACTA Y ÚNICA del nombre normalizado.» Son dos
// condiciones y las dos son indispensables:
//
//   · EXACTA, porque esto escribe sobre registros de venta reales. Un
//     parecido —trigramas, Levenshtein— sirve para SUGERIRLE algo a una
//     persona, no para decidir solo. El buscador tolerante existe y es
//     bueno; acá no se usa a propósito.
//   · ÚNICA, porque dos «María Rodríguez» en la misma clínica son dos
//     personas distintas, y adjudicarle la venta a la primera que
//     aparezca es inventar un dato que después nadie puede distinguir de
//     uno verdadero. Con dos candidatos, no se enlaza: queda para que
//     alguien lo mire.
//
// ---------------------------------------------------------------------
// QUÉ SE NORMALIZA, Y POR QUÉ ESTÁ ESCRITO DOS VECES
// ---------------------------------------------------------------------
//
// Acentos, mayúsculas, puntuación y los espacios de más: Digital Vet
// exporta «MARIA  JOSE», «  Maria Jose» y «Maria Jose.» para la misma
// persona. Lo que NO se toca: los apellidos no se quitan ni se reordenan,
// porque eso ya no sería el mismo nombre.
//
// La regla existe en dos formas porque hace falta en dos lados:
//
//   · `normalizarNombre` (TypeScript, en `migracion/lectores.ts`) para la
//     migración masiva, que arma un mapa en memoria de miles de nombres
//     y no puede ir a la base por cada fila;
//   · `NOMBRE_NORMALIZADO` (SQL) para el cruce de a uno, que es el de la
//     importación diaria y el del relleno.
//
// SON LA MISMA REGLA ESCRITA PARA DOS MOTORES, no dos reglas. Lo que hace
// que no diverjan no es este comentario: `verificar_enlace_de_cuentas.ts`
// pasa la misma lista de nombres reales por las dos y exige que den
// exactamente lo mismo.
//
// (Antes de alinearlas, el SQL no quitaba la puntuación y la de
// TypeScript sí: «Maria Jose.» cruzaba en la migración y no cruzaba en la
// importación diaria. Mismos datos, dos respuestas.)
// ---------------------------------------------------------------------

/**
 * El nombre normalizado, en SQL, para los dos lados de la comparación.
 *
 * Espejo exacto de `normalizarNombre` de `migracion/lectores.ts`:
 * sin acentos, en minúsculas, sin puntuación y sin espacios de más.
 */
export const NOMBRE_NORMALIZADO = (expr: string) =>
  `btrim(regexp_replace(` +
  `regexp_replace(lower(inmutable_unaccent(${expr})), '[^a-z0-9 ]', ' ', 'g'),` +
  ` '\\s+', ' ', 'g'))`;

export interface EnlacePorNombre {
  propietarioId: string | null;
  /**
   * Por qué no se enlazó, cuando no se enlazó. Es lo que el informe de la
   * corrida cuenta, y lo que hace que un cero no sea mudo.
   */
  motivo?: "sin_nombre" | "sin_candidato" | "varios_candidatos";
  /** Cuántos propietarios coinciden. Sirve para el informe. */
  candidatos: number;
}

/**
 * El propietario de un nombre, solo si es exacto y único.
 *
 * NO LANZA NI ADIVINA. Devuelve `null` con su motivo, que es lo que el
 * importador necesita para seguir adelante —una venta sin enlazar se
 * carga igual, con su `cliente_nombre`: perder la venta sería peor que
 * perder el enlace—.
 */
export async function propietarioPorNombreExactoYUnico(
  db: PoolClient,
  tenantId: string,
  nombre: string | null | undefined
): Promise<EnlacePorNombre> {
  const limpio = (nombre ?? "").trim();
  if (!limpio) return { propietarioId: null, motivo: "sin_nombre", candidatos: 0 };

  const r = await db.query<{ id: string }>(
    `SELECT id FROM propietarios
      WHERE tenant_id = $1
        AND ${NOMBRE_NORMALIZADO("nombre")} = ${NOMBRE_NORMALIZADO("$2")}
        -- UN CLIENTE UNIFICADO NO ES CANDIDATO: su ficha ya apunta a
        -- otra, y enlazar la venta al absorbido la dejaría colgada de
        -- una ficha que las búsquedas no muestran.
        AND unificado_hacia_id IS NULL
      LIMIT 3`,
    [tenantId, limpio]
  );

  if (r.rows.length === 0) {
    return { propietarioId: null, motivo: "sin_candidato", candidatos: 0 };
  }
  if (r.rows.length > 1) {
    return { propietarioId: null, motivo: "varios_candidatos", candidatos: r.rows.length };
  }
  return { propietarioId: r.rows[0].id, candidatos: 1 };
}
