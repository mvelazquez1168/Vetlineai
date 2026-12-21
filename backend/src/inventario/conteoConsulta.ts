import { PoolClient } from "pg";
import { CriterioGrupo } from "./conteos";

// ---------------------------------------------------------------------
// LA TOMA FÍSICA SE PUEDE RECORRER — 21 de diciembre de 2026
// ---------------------------------------------------------------------
//
// EL PROBLEMA, con el número medido: Medicavet tiene **1 409 productos** y
// la pantalla del conteo los listaba todos, sin buscador y sin filtros.
// Con la caja en la mano, nadie recorre 1 409 filas para encontrar una.
//
// EL FILTRADO VA EN LA BASE Y NO EN EL NAVEGADOR, y no es por velocidad:
// el avance —«contadas 120 de 1 409»— tiene que contar TODAS las líneas
// del conteo, no las que la pantalla haya cargado. Con el filtro en el
// navegador, el avance mentiría en cuanto hubiera un tope de filas.
//
// Va en un archivo aparte de `conteos.ts` porque eso es el dominio del
// conteo —abrir, anotar, cerrar, pedir el ajuste— y esto es la consulta
// que la pantalla necesita para poder trabajar.
// ---------------------------------------------------------------------

export interface FiltrosDeConteo {
  /** Nombre, código interno o código de barras, en la misma caja. */
  q?: string;
  lineaNegocio?: string;
  categoria?: string;
  /** `sin_contar` · `con_diferencia` · `mios` · `todos`. */
  estado?: string;
  /** Quién está mirando, para «contados por mí». */
  personaId?: string | null;
  limite?: number;
  /**
   * `true` cuando se están revisando las diferencias antes de pedir el
   * ajuste: ahí el número del sistema SÍ se muestra, aunque la clínica
   * cuente a ciegas.
   */
  revisando?: boolean;
}

export interface LineasDeConteo {
  lineas: Array<Record<string, unknown>>;
  avance: { contadas: number; total: number; conDiferencia: number; mias: number };
  /** `true` cuando se está escondiendo el número del sistema. */
  aCiegas: boolean;
  mostradas: number;
  encontradas: number;
  tope: number;
}

/**
 * Las líneas de un conteo, filtradas, con su avance.
 *
 * EL CONTEO A CIEGAS SE RESUELVE ACÁ, no escondiendo una columna en la
 * pantalla: si el número viaja en la respuesta, está a un clic derecho de
 * distancia y el conteo a ciegas deja de serlo. Con la política
 * encendida y mientras se cuenta, `cantidad_sistema` sale **nula**.
 */
export async function lineasDelConteo(
  db: PoolClient,
  tenantId: string,
  conteoId: string,
  filtros: FiltrosDeConteo = {}
): Promise<LineasDeConteo> {
  const { politicaBooleana } = await import("../clinica/politicas");
  const aCiegas = await politicaBooleana(db, tenantId, "inventario.conteo_a_ciegas").catch(
    () => false
  );
  const esconder = aCiegas && !filtros.revisando;

  const condiciones: string[] = ["cl.conteo_id = $1"];
  const valores: unknown[] = [conteoId];

  const q = (filtros.q ?? "").trim();
  if (q !== "") {
    valores.push(`%${q}%`);
    const i = valores.length;
    // NOMBRE, CÓDIGO Y CÓDIGO DE BARRAS EN LA MISMA CAJA: quien tiene el
    // producto en la mano usa el que puede leer. Pedirle que elija antes
    // «por qué campo busca» es pedirle que piense como la base.
    condiciones.push(
      `(p.nombre ILIKE $${i} OR p.codigo ILIKE $${i}
        OR EXISTS (SELECT 1 FROM inv_presentaciones pb
                    WHERE pb.producto_id = p.id
                      AND (pb.codigo_barras ILIKE $${i} OR pb.codigo_interno ILIKE $${i})))`
    );
  }
  if (filtros.lineaNegocio) {
    valores.push(filtros.lineaNegocio);
    condiciones.push(`p.linea_negocio = $${valores.length}`);
  }
  if (filtros.categoria) {
    valores.push(filtros.categoria);
    condiciones.push(`btrim(COALESCE(p.categoria, '')) = $${valores.length}`);
  }
  if (filtros.estado === "sin_contar") {
    condiciones.push("cl.cantidad_contada_base IS NULL");
  } else if (filtros.estado === "con_diferencia") {
    condiciones.push(
      "cl.cantidad_contada_base IS NOT NULL AND cl.cantidad_contada_base <> cl.cantidad_sistema"
    );
  } else if (filtros.estado === "mios") {
    valores.push(filtros.personaId ?? null);
    condiciones.push(`cl.contado_por = $${valores.length}`);
  }

  const tope = Math.min(Math.max(filtros.limite ?? 300, 1), 2000);
  valores.push(tope);

  const columnaSistema = esconder ? "NULL::numeric" : "cl.cantidad_sistema";
  const r = await db.query(
    `SELECT cl.id, cl.producto_id, cl.lote_id, cl.presentacion_id,
            cl.cantidad_contada_presentacion, cl.cantidad_contada_base,
            ${columnaSistema} AS cantidad_sistema,
            cl.contado_por, cl.contado_en::text AS contado_en,
            per.nombre AS contado_por_nombre,
            p.nombre AS producto, p.codigo, p.unidad_base, p.linea_negocio,
            NULLIF(btrim(COALESCE(p.categoria, '')), '') AS categoria,
            l.numero AS lote,
            count(*) OVER () AS encontradas
       FROM inv_conteo_lineas cl
       JOIN inv_productos p ON p.id = cl.producto_id
       LEFT JOIN inv_lotes l ON l.id = cl.lote_id
       LEFT JOIN personas per ON per.id = cl.contado_por
      WHERE ${condiciones.join(" AND ")}
      ORDER BY p.nombre, l.numero NULLS FIRST
      LIMIT $${valores.length}`,
    valores
  );

  // EL AVANCE ES DE TODO EL CONTEO, no de lo filtrado: contesta «cuánto
  // me falta», y lo que falta no depende de lo que se esté mirando.
  const a = await db.query<{
    total: string;
    contadas: string;
    con_diferencia: string;
    mias: string;
  }>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE cantidad_contada_base IS NOT NULL)::text AS contadas,
            count(*) FILTER (WHERE cantidad_contada_base IS NOT NULL
                               AND cantidad_contada_base <> cantidad_sistema)::text
              AS con_diferencia,
            count(*) FILTER (WHERE contado_por = $2)::text AS mias
       FROM inv_conteo_lineas WHERE conteo_id = $1`,
    [conteoId, filtros.personaId ?? null]
  );

  return {
    lineas: r.rows,
    avance: {
      total: Number(a.rows[0].total),
      contadas: Number(a.rows[0].contadas),
      conDiferencia: Number(a.rows[0].con_diferencia),
      mias: Number(a.rows[0].mias),
    },
    aCiegas: esconder,
    mostradas: r.rows.length,
    encontradas: Number((r.rows[0] as { encontradas?: string } | undefined)?.encontradas ?? 0),
    tope,
  };
}

export interface GrupoParaContar {
  criterio: CriterioGrupo;
  valor: string;
  etiqueta: string;
  productos: number;
}

/**
 * LOS GRUPOS QUE SE PUEDEN CONTAR, con cuántos productos tiene cada uno.
 *
 * Es lo que llena la lista de «Contar un grupo». Antes el valor del grupo
 * se **escribía a mano**, y quien cuenta no tiene por qué saber que la
 * línea se llama `pet_shop` ni adivinar cómo se tecleó una categoría.
 *
 * Y dice CUÁNTOS hay, que es la mitad de la decisión: «Farmacia (992)» le
 * avisa a la persona que eso no se cuenta en una tarde.
 */
export async function gruposParaContar(
  db: PoolClient,
  tenantId: string,
  bodegaId?: string
): Promise<GrupoParaContar[]> {
  // SOLO LO QUE TIENE LOTE EN ESA BODEGA, si se eligió una: ofrecer un
  // grupo de productos que nunca estuvieron ahí es ofrecer contar
  // estantes vacíos.
  const porBodega = bodegaId
    ? "AND EXISTS (SELECT 1 FROM inv_lotes lo WHERE lo.producto_id = p.id AND lo.bodega_id = $2)"
    : "";
  const args: unknown[] = bodegaId ? [tenantId, bodegaId] : [tenantId];

  const lineas = await db.query<{ valor: string; productos: string }>(
    `SELECT p.linea_negocio AS valor, count(*)::text AS productos
       FROM inv_productos p
      WHERE p.tenant_id = $1 AND p.activo AND p.linea_negocio IS NOT NULL
        ${porBodega}
      GROUP BY 1 ORDER BY 2 DESC`,
    args
  );
  const categorias = await db.query<{ valor: string; productos: string }>(
    `SELECT btrim(p.categoria) AS valor, count(*)::text AS productos
       FROM inv_productos p
      WHERE p.tenant_id = $1 AND p.activo
        AND NULLIF(btrim(COALESCE(p.categoria, '')), '') IS NOT NULL
        ${porBodega}
      GROUP BY 1 ORDER BY 2 DESC`,
    args
  );
  const controlados = await db.query<{ productos: string }>(
    `SELECT count(*)::text AS productos
       FROM inv_productos p
      WHERE p.tenant_id = $1 AND p.activo AND p.sustancia_controlada_id IS NOT NULL
        ${porBodega}`,
    args
  );

  const salida: GrupoParaContar[] = [];
  for (const f of lineas.rows) {
    salida.push({
      criterio: "linea_negocio",
      valor: f.valor,
      etiqueta: `Línea: ${etiquetaDeLinea(f.valor)}`,
      productos: Number(f.productos),
    });
  }
  for (const f of categorias.rows) {
    salida.push({
      criterio: "categoria",
      valor: f.valor,
      etiqueta: `Categoría: ${f.valor}`,
      productos: Number(f.productos),
    });
  }
  if (Number(controlados.rows[0]?.productos ?? 0) > 0) {
    salida.push({
      criterio: "controlados",
      valor: "si",
      etiqueta: "Medicamentos controlados",
      productos: Number(controlados.rows[0].productos),
    });
  }
  return salida;
}

/** `pet_shop` no es un nombre que nadie quiera leer en una pantalla. */
function etiquetaDeLinea(valor: string): string {
  const nombres: Record<string, string> = {
    farmacia: "Farmacia",
    pet_shop: "Pet shop",
    consulta: "Consulta",
    grooming: "Grooming",
    laboratorio: "Laboratorio",
    hospitalizacion: "Hospitalización",
  };
  return nombres[valor] ?? valor.replace(/_/g, " ");
}
