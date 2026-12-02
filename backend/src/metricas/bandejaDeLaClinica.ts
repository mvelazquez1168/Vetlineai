import { PoolClient } from "pg";
import { listarPresupuestos } from "../ventas/presupuestos";
import { cuentasAbiertasAtrasadas } from "../ventas/cuentas";
import { resumen as resumenOportunidades } from "../crm/oportunidades";
import { Periodo } from "./diccionario";
import { matrizDeAfinidad } from "./analisis";
import { PANTALLA } from "../pantallas";

// ---------------------------------------------------------------------
// LA BANDEJA DEL DÍA DE LA CLÍNICA Y EL HALLAZGO DESTACADO
// Revisión de la tarde del 2026-11-30, §4.
//
// Son las dos piezas del tablero del diseño (paso 19) que no existían en
// Reportes › Clínica, y las dos tienen la misma regla:
//
//   TODO SALE DEL MÓDULO DUEÑO. Ninguna de estas cuentas se escribe acá
//   por su cuenta. El §4 lo pide explícito —«sin duplicar datos: todo
//   sale de los módulos dueños y del diccionario de métricas»— y el
//   motivo se vio hoy mismo en el §3: el CRM tenía su propia definición
//   de «precio vigente» y estaba mal, así que todas las oportunidades
//   valían cero.
//
// ---------------------------------------------------------------------
// POR QUÉ UNA BANDEJA EN EL TABLERO SI YA EXISTE LA DEL CRM
// ---------------------------------------------------------------------
//
// La del CRM (`crm/tareas.ts::bandejaDelDia`) es de UNA PERSONA: sus
// oportunidades, sus tareas, lo que le toca hoy. Esta es de LA CLÍNICA:
// lo que está pendiente en los cinco módulos, sin dueño. Son dos
// preguntas distintas —«qué hago yo hoy» y «qué tiene abierto la
// clínica»— y responderlas con la misma lista dejaría a la dirección
// mirando la bandeja de recepción.
//
// Cada ítem lleva SU ENLACE. Un pendiente sin adónde ir es un reproche.
// ---------------------------------------------------------------------

export interface PendienteDeLaClinica {
  clave: string;
  titulo: string;
  detalle: string;
  cuantos: number;
  /** Adónde se va a resolverlo. */
  enlace: string;
  /** La pregunta que abre el asesor con el contexto puesto. */
  pregunta?: string;
}

export async function bandejaDeLaClinica(
  db: PoolClient,
  tenantId: string
): Promise<PendienteDeLaClinica[]> {
  const salida: PendienteDeLaClinica[] = [];

  // 1. CLIENTES A CONTACTAR — del resumen del CRM, que ya sabe cuántas
  //    oportunidades hay abiertas y cuánto valen.
  const crm = await resumenOportunidades(db, tenantId);
  if (crm.abiertas > 0) {
    salida.push({
      clave: "oportunidades",
      titulo: `Contactar a ${crm.abiertas} cliente(s)`,
      detalle:
        crm.sinEstimar > 0
          ? `${crm.abiertas - crm.sinEstimar} con valor estimado; ${crm.sinEstimar} sin precio cargado.`
          : "Oportunidades abiertas del CRM.",
      cuantos: crm.abiertas,
      enlace: PANTALLA.crmOportunidades,
      pregunta: "clientes_que_no_vuelven",
    });
  }

  // 2. ATENCIONES SIN CERRAR. La definición de «sin cerrar» es del
  //    expediente: `estado <> 'cerrada'`. Se cuentan solo las de días
  //    anteriores: una atención abierta de hoy es una consulta en curso,
  //    no un pendiente.
  const sinCerrar = await db.query<{ n: number; quien: string | null; desde: string | null }>(
    `SELECT count(*)::int AS n,
            (SELECT p.nombre FROM atenciones a2 LEFT JOIN personas p ON p.id = a2.medico_id
              WHERE a2.tenant_id = $1 AND a2.estado <> 'cerrada'
                AND a2.creado_en::date < CURRENT_DATE
              ORDER BY a2.creado_en LIMIT 1) AS quien,
            (SELECT min(a3.creado_en)::date::text FROM atenciones a3
              WHERE a3.tenant_id = $1 AND a3.estado <> 'cerrada'
                AND a3.creado_en::date < CURRENT_DATE) AS desde
       FROM atenciones a
      WHERE a.tenant_id = $1 AND a.estado <> 'cerrada' AND a.creado_en::date < CURRENT_DATE`,
    [tenantId]
  );
  if (sinCerrar.rows[0].n > 0) {
    const f = sinCerrar.rows[0];
    salida.push({
      clave: "atenciones_sin_cerrar",
      titulo: `${f.n} atención(es) sin cerrar`,
      detalle:
        `${f.quien ? `${f.quien} · ` : ""}la más vieja del ${f.desde}. ` +
        `Mientras no se cierran, su cuenta no entra a caja y el inventario no se descarga.`,
      cuantos: f.n,
      enlace: PANTALLA.pacientes,
    });
  }

  // 3. PRESUPUESTOS POR VENCER — con el filtro del módulo de ventas, que
  //    ya define qué es «por vencer» (lo convertible que se cae en 5
  //    días). Repetir el rango acá daría dos listas distintas.
  const presupuestos = await listarPresupuestos(db, { porVencer: true });
  if (presupuestos.length > 0) {
    const primero = presupuestos[0] as Record<string, unknown>;
    salida.push({
      clave: "presupuestos",
      titulo: `${presupuestos.length} presupuesto(s) por vencer`,
      detalle:
        `El más cercano: #${String(primero.numero ?? "")}` +
        (primero.cliente ? ` de ${String(primero.cliente)}` : "") +
        (primero.vence_el ? `, vence el ${String(primero.vence_el).slice(0, 10)}` : "") +
        ". Un presupuesto aceptado es la venta más barata de cerrar.",
      cuantos: presupuestos.length,
      enlace: PANTALLA.presupuestosDeVenta,
    });
  }

  // 3 bis. CUENTAS ABIERTAS ATRASADAS (§4 del paquete de la noche del
  //    2026-11-30). Es la venta que ya se entregó y nadie cobró, que es
  //    peor que una oportunidad sin contactar: el servicio ya costó.
  const atrasadas = await cuentasAbiertasAtrasadas(db, tenantId);
  if (atrasadas.cuentas.length > 0) {
    const plata = atrasadas.cuentas.reduce((t, c) => t + c.total, 0);
    const vieja = atrasadas.cuentas[0];
    salida.push({
      clave: "cuentas_atrasadas",
      titulo: `${atrasadas.cuentas.length} cuenta(s) abierta(s) hace más de ${atrasadas.dias} día(s)`,
      detalle:
        `Suman ₡${Math.round(plata).toLocaleString("es-CR")} sin cobrar. La más vieja es la #${vieja.numero}` +
        (vieja.cliente ? ` de ${vieja.cliente}` : "") +
        `, abierta hace ${vieja.dias} día(s). El umbral se cambia en Administración › Clínica › ` +
        `Políticas.`,
      cuantos: atrasadas.cuentas.length,
      enlace: PANTALLA.caja,
    });
  }

  // 4. ÓRDENES DE COMPRA EN CAMINO.
  const ordenes = await db.query<{ n: number; numero: number | null; proveedor: string | null }>(
    `SELECT count(*)::int AS n,
            min(o.numero) AS numero,
            (SELECT pr.nombre FROM inv_ordenes_compra o2
               LEFT JOIN inv_proveedores pr ON pr.id = o2.proveedor_id
              WHERE o2.tenant_id = $1 AND o2.estado IN ('aprobada', 'enviada', 'recibida_parcial')
              ORDER BY o2.creado_en LIMIT 1) AS proveedor
       FROM inv_ordenes_compra o
      WHERE o.tenant_id = $1 AND o.estado IN ('aprobada', 'enviada', 'recibida_parcial')`,
    [tenantId]
  );
  if (ordenes.rows[0].n > 0) {
    const f = ordenes.rows[0];
    salida.push({
      clave: "ordenes",
      titulo: `${f.n} orden(es) de compra en camino`,
      detalle:
        `La más vieja: OC-${String(f.numero ?? "").padStart(4, "0")}` +
        (f.proveedor ? ` a ${f.proveedor}` : "") +
        ". Lo que está en camino no cuenta como existencia hasta recibirlo.",
      cuantos: f.n,
      enlace: PANTALLA.inventarioCompras,
    });
  }

  // 5. CAMPAÑAS POR APROBAR.
  const campanas = await db.query<{ n: number; nombre: string | null }>(
    `SELECT count(*)::int AS n,
            (SELECT c2.nombre FROM crm_campanas c2
              WHERE c2.tenant_id = $1 AND c2.estado = 'borrador'
              ORDER BY c2.creado_en LIMIT 1) AS nombre
       FROM crm_campanas c WHERE c.tenant_id = $1 AND c.estado = 'borrador'`,
    [tenantId]
  );
  if (campanas.rows[0].n > 0) {
    salida.push({
      clave: "campanas",
      titulo: `${campanas.rows[0].n} campaña(s) por aprobar`,
      detalle:
        `${campanas.rows[0].nombre ?? ""}. Una campaña aprobada ya no se edita: la aprobación es ` +
        `donde alguien se hace responsable del texto que sale.`,
      cuantos: campanas.rows[0].n,
      enlace: PANTALLA.crmCampanas,
    });
  }

  return salida;
}

// ---------------------------------------------------------------------
// EL HALLAZGO DE AFINIDAD DESTACADO
// ---------------------------------------------------------------------
//
// El 13 calcula la matriz completa de afinidad entre líneas. El tablero
// muestra UNO: el par más fuerte con muestra suficiente, con su «lift»,
// su n y la salvedad de que correlación no implica causa.
//
// NO SE RECALCULA NADA ACÁ: se pide la matriz al 13 y se elige. Si el
// criterio de afinidad cambia, cambia en un lugar.

export interface HallazgoDeAfinidad {
  origen: string;
  destino: string;
  /** Qué proporción de los clientes de `origen` también usa `destino`. */
  proporcion: number;
  lift: number;
  muestra: number;
  lectura: string;
}

/** El n mínimo para destacar un hallazgo. Debajo de esto no se muestra. */
const MUESTRA_MINIMA = 30;

export async function hallazgoDeAfinidad(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<HallazgoDeAfinidad | null> {
  const matriz = await matrizDeAfinidad(db, tenantId, p);
  // SOLO LAS CELDAS CON EVIDENCIA. El 13 ya decide eso: una celda sin
  // muestra suficiente llega con `lift` en `null` y su `evidencia` en
  // «insuficiente». Volver a decidirlo acá con otro umbral daría dos
  // criterios de «esto se puede afirmar».
  const candidatos = matriz.celdas
    .filter(
      (c) =>
        c.lift !== null &&
        c.adhesion !== null &&
        c.lift > 1 &&
        c.nOrigen >= MUESTRA_MINIMA &&
        c.evidencia !== "insuficiente"
    )
    .sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0));
  const mejor = candidatos[0];
  if (!mejor) return null;

  return {
    origen: mejor.origen,
    destino: mejor.destino,
    proporcion: mejor.adhesion!,
    lift: mejor.lift!,
    muestra: mejor.nOrigen,
    // LA FRASE LA ESCRIBE EL 13, no este archivo: `celda.lectura` ya
    // dice la cifra con sus palabras. Acá solo se suma la salvedad que
    // el §4 pide explícita, que es del tablero y no de la celda.
    lectura:
      `${mejor.lectura} Muestra: ${mejor.nOrigen} clientes. Correlación no implica causa: ` +
      `puede ser el mismo tipo de cliente y no el efecto de una línea sobre la otra.`,
  };
}
