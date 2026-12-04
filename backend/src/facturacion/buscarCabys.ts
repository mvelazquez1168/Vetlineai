import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------
// BUSCAR EN EL CATÁLOGO CABYS — punto 9 de la cola del 2026-12-03
//
// ---------------------------------------------------------------------
// POR QUÉ ESTO SALIÓ DE LA RUTA
// ---------------------------------------------------------------------
//
// La búsqueda vivía dentro de `GET /facturacion/cabys`, detrás de
// `requiereModulo("facturacion")`, y la usaba un solo lugar: la emisión
// manual de comprobantes. Ahora la necesitan tres más —el editor de
// servicios, el de productos y la cola «Servicios sin CABYS» de Calidad
// de datos—, y **dos de ellos corren con el módulo de facturación
// apagado**: Medicavet lo tiene deshabilitado y tiene 197 servicios sin
// clasificar.
//
// Clasificar un servicio es parte del catálogo, no de emitir un
// comprobante. Así que la consulta vive acá, en un solo lugar, y la usan
// las dos rutas que la montan: la de facturación (como siempre) y la de
// la clínica (sin módulo). Copiarla habría sido tener dos búsquedas que
// ordenan distinto, y la que se usa desde Inventario sería la peor.
//
// ---------------------------------------------------------------------
// VARIAS PALABRAS, EN CUALQUIER ORDEN, Y TODAS
// ---------------------------------------------------------------------
//
// Lo que había era un `ILIKE '%texto%'` con el texto entero, así que
// las palabras tenían que estar PEGADAS Y EN ORDEN. Medido contra el
// catálogo real cargado (20 506 códigos activos del BCCR):
//
//   consulta                    antes   ahora
//   «radiografia»                 77      77
//   «dental radiografia»           0       1   ← «Radiografía dental»
//   «ultrasonido abdomen»          0       1
//   «abdomen ultrasonido»          0       1   ← el mismo, al revés
//
// Quien busca escribe dos palabras de lo que se acuerda, en el orden que
// se le ocurre. Cada palabra se exige por separado: la fila tiene que
// contener **todas**, en cualquier orden.
//
// LO QUE ESTO **NO** ARREGLA, y hay que decirlo porque es lo que la
// clínica va a notar: el catálogo del BCCR tiene su propio vocabulario.
// «castracion» y «desparasitacion» dan **cero** con cualquier búsqueda,
// porque esas palabras no aparecen en ninguna de las 20 506
// descripciones. Lo que existe es «Servicios veterinarios para animales
// domésticos» (8351000000000, tarifa 04) y sus dos hermanos, y ahí va la
// mayoría de lo que hace una clínica. Por eso, cuando la búsqueda vuelve
// vacía, la pantalla lo dice en vez de dejar a la persona probando
// sinónimos.
//
// SIN TILDES NI MAYÚSCULAS, con `inmutable_unaccent` —la misma función
// que usa la búsqueda de pacientes—, porque nadie escribe
// «radiografía» con tilde en un buscador.
//
// ---------------------------------------------------------------------
// EL CÓDIGO PEGADO DE 13 DÍGITOS
// ---------------------------------------------------------------------
//
// Es el otro camino real: alguien tiene el código en un papel o en el
// sistema viejo y lo pega. Si existe, se devuelve esa fila (y con ella
// la tarifa sugerida). Si NO existe, se dice: `codigoInexistente`. No se
// bloquea el guardado —el catálogo del BCCR se actualiza una vez al año
// y un código nuevo puede ser legítimo— pero el aviso aparece, porque un
// código inventado hace que Hacienda rechace el comprobante o, peor, lo
// acepte con la clasificación equivocada.
// ---------------------------------------------------------------------

export interface FilaCabys {
  codigo: string;
  descripcion: string;
  codigoTarifaIvaSugerido: string | null;
}

export interface BusquedaCabys {
  resultados: FilaCabys[];
  /** `true` cuando el catálogo no está cargado en este servidor. */
  catalogoVacio: boolean;
  aviso?: string;
  /** `true` solo cuando se buscó un código completo y no está. */
  codigoInexistente?: boolean;
  /**
   * Los tres códigos de servicios veterinarios del catálogo, SOLO cuando
   * la búsqueda no encontró nada.
   *
   * No son una lista escrita a mano: salen del catálogo (ver
   * `serviciosVeterinariosDelCatalogo`). Van en la respuesta porque el
   * caso de «cero resultados» es muy frecuente con el vocabulario de una
   * clínica —«castración», «desparasitación»— y dejar a la persona
   * probando sinónimos es como no tener buscador.
   */
  sugeridosVeterinaria?: FilaCabys[];
}

/** Menos de esto no se busca: con dos letras vendrían miles de filas. */
export const MINIMO_PARA_BUSCAR = 3;

/** Lo que trae un código CABYS, por definición de Hacienda. */
export const DIGITOS_CABYS = 13;

export const CUANTOS_RESULTADOS = 30;

export const AVISO_CATALOGO_VACIO =
  "El catálogo CABYS no está cargado en este servidor. Lo carga `npm run cargar-catalogos-fe` " +
  "desde la planilla del Banco Central; mientras tanto el código hay que escribirlo a mano " +
  "(13 dígitos).";

/** ¿Es un código CABYS completo, o el comienzo de uno? */
export function pareceCodigo(texto: string): boolean {
  return /^\d+$/.test(texto);
}

/**
 * Busca en `fact_cat_cabys` por código o por palabras de la descripción.
 *
 * Devuelve lista vacía con aviso cuando el catálogo no está cargado. NO
 * lanza ni inventa resultados: inventar un código CABYS es peor que no
 * tenerlo.
 */
export async function buscarCabys(
  db: Pool | PoolClient,
  consulta: string
): Promise<BusquedaCabys> {
  const q = consulta.trim();

  const hay = await db.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM fact_cat_cabys WHERE activo = true"
  );
  if (hay.rows[0].n === "0") {
    return { resultados: [], catalogoVacio: true, aviso: AVISO_CATALOGO_VACIO };
  }

  if (q.length < MINIMO_PARA_BUSCAR) return { resultados: [], catalogoVacio: false };

  // POR CÓDIGO. Un texto de solo dígitos no es una descripción: nadie
  // busca «8351» esperando una palabra. Se resuelve por prefijo, que
  // sirve igual para el código completo y para su comienzo.
  if (pareceCodigo(q)) {
    const r = await db.query<{
      codigo: string;
      descripcion: string;
      codigo_tarifa_iva_sugerido: string | null;
    }>(
      `SELECT codigo, descripcion, codigo_tarifa_iva_sugerido
         FROM fact_cat_cabys
        WHERE activo = true AND codigo LIKE $1 || '%'
        ORDER BY codigo
        LIMIT $2`,
      [q, CUANTOS_RESULTADOS]
    );
    return {
      resultados: r.rows.map(aFila),
      catalogoVacio: false,
      // Solo se afirma la ausencia cuando se pidió el código ENTERO.
      // Con un prefijo, «no hay» significa «todavía no», no «no existe».
      codigoInexistente: q.length === DIGITOS_CABYS && r.rows.length === 0,
      ...(r.rows.length === 0
        ? { sugeridosVeterinaria: await serviciosVeterinariosDelCatalogo(db) }
        : {}),
    };
  }

  // POR DESCRIPCIÓN, TODAS LAS PALABRAS. Una condición por palabra, con
  // su propio parámetro: así la fila tiene que contener todas, en
  // cualquier orden.
  const palabras = q.split(/\s+/).filter((p) => p.length > 0);
  const condiciones = palabras
    .map((_, i) => `inmutable_unaccent(descripcion) ILIKE '%' || inmutable_unaccent($${i + 1}) || '%'`)
    .join(" AND ");

  const r = await db.query<{
    codigo: string;
    descripcion: string;
    codigo_tarifa_iva_sugerido: string | null;
  }>(
    `SELECT codigo, descripcion, codigo_tarifa_iva_sugerido
       FROM fact_cat_cabys
      WHERE activo = true AND ${condiciones}
      -- La más corta primero: con «radiografia» hay 77 filas, y la
      -- primera tiene que ser «Radiografía» y no «Radiografía de
      -- pecho». Medido: ordenando por largo, las cinco primeras son
      -- «Radiografía», «Radiografía dental», «Radiografía de codo»,
      -- «Radiografía de mano» y «Radiografía de pecho».
      ORDER BY length(descripcion), descripcion
      LIMIT $${palabras.length + 1}`,
    [...palabras, CUANTOS_RESULTADOS]
  );
  const resultados = r.rows.map(aFila);
  return {
    resultados,
    catalogoVacio: false,
    ...(resultados.length === 0
      ? { sugeridosVeterinaria: await serviciosVeterinariosDelCatalogo(db) }
      : {}),
  };
}

/**
 * Los servicios veterinarios tal como los clasifica el BCCR.
 *
 * Son tres —animales domésticos, ganado y «n.c.p.»— y se leen del
 * catálogo, no de una lista escrita acá: si el BCCR los cambia, esto
 * cambia con él. El prefijo `835` es la subcategoría de servicios
 * veterinarios de la clasificación; la condición de la descripción
 * está además para que un día que ese prefijo tenga otra cosa no
 * aparezca acá como «servicio veterinario».
 */
export async function serviciosVeterinariosDelCatalogo(
  db: Pool | PoolClient
): Promise<FilaCabys[]> {
  const r = await db.query<{
    codigo: string;
    descripcion: string;
    codigo_tarifa_iva_sugerido: string | null;
  }>(
    `SELECT codigo, descripcion, codigo_tarifa_iva_sugerido
       FROM fact_cat_cabys
      WHERE activo = true
        AND codigo LIKE '835%'
        AND inmutable_unaccent(descripcion) ILIKE inmutable_unaccent('Servicios veterinarios%')
      ORDER BY codigo`
  );
  return r.rows.map(aFila);
}

function aFila(f: {
  codigo: string;
  descripcion: string;
  codigo_tarifa_iva_sugerido: string | null;
}): FilaCabys {
  return {
    codigo: f.codigo,
    descripcion: f.descripcion,
    codigoTarifaIvaSugerido: f.codigo_tarifa_iva_sugerido,
  };
}

/**
 * ¿Este código existe en el catálogo? Para el campo donde se pega uno.
 *
 * Devuelve la fila o `null`. Con el catálogo sin cargar devuelve
 * `desconocido`, que NO es lo mismo que «no existe»: en ese servidor no
 * se puede saber, y decir «no existe» sería mentir.
 */
export async function verificarCodigoCabys(
  db: Pool | PoolClient,
  codigo: string
): Promise<{ fila: FilaCabys | null; desconocido: boolean }> {
  const hay = await db.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM fact_cat_cabys WHERE activo = true"
  );
  if (hay.rows[0].n === "0") return { fila: null, desconocido: true };

  const r = await db.query<{
    codigo: string;
    descripcion: string;
    codigo_tarifa_iva_sugerido: string | null;
  }>(
    `SELECT codigo, descripcion, codigo_tarifa_iva_sugerido
       FROM fact_cat_cabys WHERE activo = true AND codigo = $1`,
    [codigo.trim()]
  );
  return { fila: r.rows[0] ? aFila(r.rows[0]) : null, desconocido: false };
}
