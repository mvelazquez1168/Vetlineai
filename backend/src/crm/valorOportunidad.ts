import { PoolClient } from "pg";
import { precioVigente } from "../inventario/precios";

// ---------------------------------------------------------------------
// CUÁNTO VALE UNA OPORTUNIDAD — revisión de la tarde del 2026-11-30, §3.
//
// ---------------------------------------------------------------------
// DOS DEFECTOS, Y EL SEGUNDO ES EL GRANDE
// ---------------------------------------------------------------------
//
// 1. «SIN ESTIMAR» SE GUARDABA COMO CERO. Los detectores escribían
//    `valorEstimado: 0` cuando no encontraban precio, y la pantalla
//    mostraba «55 oportunidades abiertas por ₡0». Un cero que significa
//    «no sé» es la forma más barata de que nadie mire un total.
//
// 2. EL CRM TENÍA SU PROPIA DEFINICIÓN DE «PRECIO VIGENTE», Y ESTABA
//    MAL. `oportunidades.ts` llevaba un fragmento SQL llamado
//    `PRECIO_VIGENTE` que miraba SOLO las listas de precio:
//
//        SELECT lp.precio FROM inv_lista_precio_items lp … LIMIT 1
//
//    El punto único —`precioVigente()` en `inventario/precios.ts`—
//    hace otra cosa: la lista REEMPLAZA al precio base, y sin lista
//    aplicable devuelve EL BASE. O sea que en una clínica que no usa
//    listas de precio —la mayoría—, el fragmento del CRM devolvía NULL
//    para absolutamente todo y todas las oportunidades valían cero.
//
//    No era «falta cargar precios»: los precios estaban en
//    `inv_presentaciones.precio_venta` y el CRM no los miraba.
//
// Así que el valor se resuelve acá, en TypeScript, llamando al punto
// único. Son N consultas en vez de una, y está bien: esto corre en el
// job de detección, no en una pantalla, y un número correcto que tarda
// dos segundos más le gana a uno rápido y equivocado.
//
// ---------------------------------------------------------------------
// QUÉ SERVICIO ES «LA CONSULTA DE CONTROL»
// ---------------------------------------------------------------------
//
// Un «control sin agendar» vale lo que la clínica cobra por una
// consulta de control, y el sistema no tenía forma de saber cuál de los
// servicios del catálogo es esa.
//
// Antes de pedirle a la clínica que lo configure —un campo más que nadie
// llena—, se resuelve por lo que la clínica YA HIZO: el servicio de la
// línea «consulta» que más veces cobró en los últimos doce meses. Es un
// dato que existe, se actualiza solo y no hay que mantener.
//
// `inv_servicios.es_consulta_de_control` es el escape para cuando eso no
// alcanza (dos consultas parecidas), y nace apagado para todos.
// ---------------------------------------------------------------------

export type OrigenDelValor =
  | "lista_precio"
  | "precio_base"
  | "presupuesto"
  | "servicio_de_control";

export interface ValorEstimado {
  /** `null` = no se sabe. NO es cero. */
  valor: number | null;
  origen: OrigenDelValor | null;
  /** Qué falta cargar, cuando no se sabe. Va a Calidad de datos. */
  falta: string | null;
}

const SIN_ESTIMAR = (falta: string): ValorEstimado => ({
  valor: null,
  origen: null,
  falta,
});

/**
 * El precio de un producto, por su presentación de venta.
 *
 * Se usa la presentación marcada para venta con el factor más chico —la
 * unidad suelta antes que la caja—, porque una oportunidad de recompra
 * o de vacuna es «una dosis», no «una caja».
 */
async function precioDeProducto(
  db: PoolClient,
  productoId: string
): Promise<ValorEstimado> {
  const pres = await db.query<{ id: string }>(
    `SELECT id FROM inv_presentaciones
      WHERE producto_id = $1 AND activo AND para_venta
      ORDER BY factor ASC LIMIT 1`,
    [productoId]
  );
  if (pres.rows.length === 0) {
    return SIN_ESTIMAR("El producto no tiene ninguna presentación marcada para venta.");
  }
  const tasado = await precioVigente(db, { presentacionId: pres.rows[0].id });
  if (!(tasado.precio > 0)) {
    return SIN_ESTIMAR("La presentación no tiene precio de venta cargado.");
  }
  return {
    valor: tasado.precio,
    origen: tasado.origen === "lista" ? "lista_precio" : "precio_base",
    falta: null,
  };
}

/** El servicio que la clínica usa como consulta de control. */
export async function servicioDeControl(
  db: PoolClient,
  tenantId: string
): Promise<{ id: string; nombre: string } | null> {
  const marcado = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_servicios
      WHERE tenant_id = $1 AND activo AND es_consulta_de_control LIMIT 1`,
    [tenantId]
  );
  if (marcado.rows.length > 0) return marcado.rows[0];

  // EL MÁS COBRADO DEL ÚLTIMO AÑO. Se cuenta sobre `vta_cargos`, que es
  // lo que de verdad se cobró, y no sobre las citas: una cita agendada y
  // no atendida no dice cuánto vale nada.
  const usado = await db.query<{ id: string; nombre: string }>(
    `SELECT s.id, s.nombre
       FROM inv_servicios s
       JOIN vta_cargos c ON c.servicio_id = s.id
      WHERE s.tenant_id = $1 AND s.activo AND s.linea_negocio = 'consulta'
        AND c.anulado_en IS NULL
        AND c.creado_en >= CURRENT_DATE - interval '12 months'
      GROUP BY s.id, s.nombre
      ORDER BY count(*) DESC, s.nombre
      LIMIT 1`,
    [tenantId]
  );
  if (usado.rows.length > 0) return usado.rows[0];

  // Y si nunca se cobró una consulta, cualquiera activa de esa línea:
  // una clínica nueva todavía no tiene historia.
  const cualquiera = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_servicios
      WHERE tenant_id = $1 AND activo AND linea_negocio = 'consulta'
      ORDER BY nombre LIMIT 1`,
    [tenantId]
  );
  return cualquiera.rows[0] ?? null;
}

export interface HechoDeLaOportunidad {
  origen: string;
  /** El producto del hecho, cuando lo hay. */
  productoId?: string | null;
  /** El total del presupuesto, cuando el hecho es un presupuesto. */
  totalPresupuesto?: number | null;
}

/**
 * Cuánto vale esta oportunidad, con su procedencia.
 *
 * UN SOLO LUGAR para los ocho orígenes: con la cuenta repartida por
 * detector, cada uno elegía su propia manera de no saber —cero, null, el
 * monto del presupuesto— y la pantalla no podía explicar ningún número.
 */
export async function valorDeLaOportunidad(
  db: PoolClient,
  tenantId: string,
  hecho: HechoDeLaOportunidad
): Promise<ValorEstimado> {
  switch (hecho.origen) {
    case "presupuesto_sin_convertir":
      // El presupuesto YA dice cuánto vale: es el único caso donde el
      // número no se estima, se lee.
      return hecho.totalPresupuesto && hecho.totalPresupuesto > 0
        ? { valor: hecho.totalPresupuesto, origen: "presupuesto", falta: null }
        : SIN_ESTIMAR("El presupuesto no tiene líneas con monto.");

    case "preventivo_vencido":
    case "preventivo_por_vencer":
    case "recompra":
    case "inventario_por_vencer":
      if (!hecho.productoId) {
        return SIN_ESTIMAR(
          "El preventivo está cargado como texto libre, sin producto del catálogo: " +
            "sin producto no hay precio."
        );
      }
      return precioDeProducto(db, hecho.productoId);

    case "control_no_agendado":
    case "cambio_etapa_vida":
    case "capacidad_ociosa": {
      // Las tres valen una consulta: el control recomendado, el chequeo
      // de la etapa nueva y el hueco que se podría llenar.
      const servicio = await servicioDeControl(db, tenantId);
      if (!servicio) {
        return SIN_ESTIMAR(
          "No hay ningún servicio activo de la línea «consulta» en el catálogo."
        );
      }
      const tasado = await precioVigente(db, { servicioId: servicio.id });
      if (!(tasado.precio > 0)) {
        return SIN_ESTIMAR(`El servicio «${servicio.nombre}» no tiene precio cargado.`);
      }
      return { valor: tasado.precio, origen: "servicio_de_control", falta: null };
    }

    default:
      return SIN_ESTIMAR("Este tipo de oportunidad todavía no sabe calcular su valor.");
  }
}

export interface FaltaDePrecio {
  origen: string;
  cuantas: number;
  falta: string;
}

/**
 * LO QUE NO SE PUDO ESTIMAR, agrupado — para Calidad de datos.
 *
 * El §3 lo pide explícito: «solo queda sin estimar si de verdad no hay
 * precio, y entonces se lista en Calidad de datos». Una oportunidad sin
 * valor no es un problema del CRM: es un precio que falta en el
 * catálogo, y el lugar de eso es la pantalla de lo que está incompleto.
 */
export async function oportunidadesSinEstimar(
  db: PoolClient,
  tenantId: string
): Promise<FaltaDePrecio[]> {
  const r = await db.query<{ origen: string; cuantas: number }>(
    `SELECT origen, count(*)::int AS cuantas
       FROM crm_oportunidades
      WHERE tenant_id = $1
        AND estado IN ('detectada', 'contactada')
        AND valor_estimado IS NULL
      GROUP BY origen ORDER BY count(*) DESC`,
    [tenantId]
  );
  // El «qué falta» se recalcula por origen, una vez cada uno: guardarlo
  // por fila sería texto duplicado que envejece.
  const salida: FaltaDePrecio[] = [];
  for (const f of r.rows) {
    const v = await valorDeLaOportunidad(db, tenantId, { origen: f.origen });
    salida.push({
      origen: f.origen,
      cuantas: f.cuantas,
      falta: v.falta ?? "Falta el precio del ítem correspondiente.",
    });
  }
  return salida;
}

// ---------------------------------------------------------------------
// RECALCULAR LO ABIERTO — §3 del paquete de la noche del 2026-11-30.
// ---------------------------------------------------------------------
//
// «Las oportunidades abiertas recalculan su valor estimado al detectar
// (y al cambiar el precio del servicio); "Detectar ahora" lo hace al
// momento.»
//
// POR QUÉ HACÍA FALTA. La detección protege a las abiertas con un
// `ON CONFLICT ... DO NOTHING` —y debe hacerlo: una oportunidad asignada
// a alguien no se puede reescribir—, así que una fila detectada antes de
// que el precio existiera se quedaba con su valor viejo para siempre.
// Eso es lo que Miguel seguía viendo en ₡0.
//
// QUÉ RECALCULA, Y QUÉ NO. Los tres orígenes cuyo valor NO depende de
// datos de la fila: el control sin agendar, el cambio de etapa de vida y
// la capacidad ociosa valen «una consulta», y eso sale del catálogo de
// servicios. Los demás —preventivo, recompra, inventario— valen el
// precio de UN PRODUCTO, y el producto vive en el hecho que los detectó:
// `crm_oportunidades.datos` guarda el NOMBRE del producto, no su
// identificador, así que acá no se puede recuperar. Esos se actualizan
// en la detección, que sí tiene el identificador a mano.
//
// Se dice en vez de disimularlo: un recálculo que diga «todo» y arregle
// la mitad es peor que uno que diga qué arregla.
export const ORIGENES_QUE_VALEN_UNA_CONSULTA = [
  "control_no_agendado",
  "cambio_etapa_vida",
  "capacidad_ociosa",
] as const;

export interface ResultadoRecalculo {
  revisadas: number;
  cambiadas: number;
  /** Lo que quedó sin estimar, con su motivo. */
  sinEstimar: number;
  lectura: string;
}

export async function recalcularValoresAbiertos(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoRecalculo> {
  const filas = await db.query<{ id: string; origen: string; valor_estimado: string | null }>(
    `SELECT id, origen, valor_estimado::text
       FROM crm_oportunidades
      WHERE tenant_id = $1
        AND estado IN ('detectada', 'contactada')
        AND origen = ANY($2::text[])`,
    [tenantId, [...ORIGENES_QUE_VALEN_UNA_CONSULTA]]
  );
  if (filas.rows.length === 0) {
    return { revisadas: 0, cambiadas: 0, sinEstimar: 0, lectura: "No hay nada que recalcular." };
  }

  // EL VALOR SE CALCULA UNA VEZ para todas: las tres clases valen lo
  // mismo —una consulta—, y preguntarle el precio al catálogo una vez
  // por fila serían cien consultas para un solo número.
  const valor = await valorDeLaOportunidad(db, tenantId, {
    origen: "control_no_agendado",
  });

  let cambiadas = 0;
  for (const f of filas.rows) {
    const antes = f.valor_estimado === null ? null : Number(f.valor_estimado);
    if (antes === valor.valor) continue;
    await db.query(
      `UPDATE crm_oportunidades
          SET valor_estimado = $2::numeric, valor_origen = $3
        WHERE id = $1`,
      [f.id, valor.valor, valor.origen]
    );
    cambiadas += 1;
  }

  return {
    revisadas: filas.rows.length,
    cambiadas,
    sinEstimar: valor.valor === null ? filas.rows.length : 0,
    lectura:
      valor.valor === null
        ? `${filas.rows.length} oportunidad(es) de consulta quedan sin estimar: ${valor.falta}`
        : `${cambiadas} de ${filas.rows.length} oportunidad(es) de consulta pasaron a valer ` +
          `${Math.round(valor.valor).toLocaleString("es-CR")} (${valor.origen}).`,
  };
}
