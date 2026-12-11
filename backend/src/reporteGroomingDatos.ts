import { PoolClient } from "pg";
import { ZONA_POR_OMISION } from "./fecha";
import { PALABRAS_GROOMING } from "./operacion/clasificarServiciosDemo";

// ---------------------------------------------------------------------
// EL REPORTE DE GROOMING — pedido de Miguel del 10 de diciembre
// ---------------------------------------------------------------------
//
// DÓNDE VIVE EL GROOMING EN MEDICAVET. Medido contra la base de
// producción el 10 de diciembre, antes de escribir una línea:
//
//     exp_grooming (el registro clínico del baño) ....... 0 filas
//     citas con tipo de grooming ....................... 0
//     servicios del catálogo con línea «grooming» ....... 0
//     servicios con el CABYS de aseo (8612900000300) .... 0
//     cargos de venta con línea de negocio puesta ....... 0 de 48 977
//     servicios cuyo NOMBRE es grooming ................ 16 de 197
//
// O sea: el grooming de Medicavet existe **solo como venta importada de
// Digital Vet**, y lo único que lo identifica es el nombre del servicio
// («GROOMING COMPLETO», «CORTE DE UÑAS PERRO GRANDE», «PELUQUERIA
// CANINA PAULINA»). La importación no trae línea de negocio ni CABYS.
//
// POR QUÉ NO SE CLASIFICA EL CATÁLOGO Y SE TERMINA. Porque ya está
// decidido que no: `clasificarServiciosDemo.ts` lo dice desde el 7 de
// diciembre —«esto no se le corre a Medicavet sin que alguien de la
// clínica revise la clasificación servicio por servicio»— y el guion
// aborta si el slug no es de demostración. Una línea de negocio mal
// puesta en una clínica real le ensucia los reportes de verdad.
//
// ASÍ QUE EL REPORTE RECONOCE EL GROOMING POR TRES CRITERIOS, EN ORDEN,
// Y DICE CUÁL USÓ:
//
//   1. la línea de negocio del servicio, si está puesta — es la fuente
//      que manda, la misma que usan Finanzas y los análisis por línea;
//   2. el CABYS del aseo de mascotas (8612900000300), que es el código
//      oficial y paga 13% en vez de 4%;
//   3. el nombre, con LAS MISMAS PALABRAS del clasificador. No una copia
//      de la lista: la lista importada. Si mañana alguien agrega
//      «deslanado» allá, este reporte lo reconoce sin tocarlo.
//
// Y la pantalla muestra cuántas filas entraron por el nombre y no por la
// línea, con el camino para arreglarlo. Un reporte que acierta por el
// nombre y no lo dice es un reporte que un día deja de acertar en
// silencio.
//
// LA FECHA ES LA DE LA VENTA, EN LA ZONA DE LA CLÍNICA: cuándo se cerró
// la cuenta, y si está abierta, cuándo se abrió. `AT TIME ZONE` y no
// `::date` a secas, que es D-010: el servidor está en UTC y en Costa
// Rica el día cambia a las 18:00.
// ---------------------------------------------------------------------

export interface FilaGrooming {
  cargoId: string;
  /** El día de la venta, como texto `YYYY-MM-DD`. Nunca como `Date`. */
  fecha: string;
  pacienteId: string | null;
  pacienteNombre: string | null;
  numeroExpediente: number | null;
  especie: string | null;
  raza: string | null;
  propietarioId: string | null;
  propietarioNombre: string | null;
  servicio: string;
  /** Quién lo hizo, si el cargo lo registra. Lo importado no lo trae. */
  realizadoPorId: string | null;
  realizadoPorNombre: string | null;
  monto: string;
  /** `cobrada` o `abierta`: el estado de la cuenta donde está el cargo. */
  estadoPago: string;
  cuentaNumero: number | null;
  /** Por qué se reconoció como grooming: `linea`, `cabys` o `nombre`. */
  reconocidoPor: string;
}

export interface DatosReporteGrooming {
  filas: FilaGrooming[];
  total: number;
  montoTotal: string;
  ticketPromedio: string;
  porServicio: Array<{ servicio: string; cantidad: number; monto: string }>;
  porQuienLoHizo: Array<{ nombre: string; cantidad: number; monto: string }>;
  porEstadoPago: Array<{ estado: string; cantidad: number; monto: string }>;
  /**
   * Cuántas filas entraron SOLO por el nombre del servicio. Si es más de
   * cero, la clínica tiene servicios de grooming sin su línea de negocio
   * marcada y el reporte lo dice en pantalla.
   */
  reconocidasPorNombre: number;
  /** Quiénes hicieron grooming en el rango, para el filtro de la pantalla. */
  quienes: Array<{ id: string; nombre: string }>;
}

/**
 * El monto de un cargo: lo que ya usan los análisis por línea de negocio
 * (`metricas/analisis.ts`). No se recalcula de otra forma acá.
 */
// EL PARÉNTESIS DE AFUERA NO ES DECORACIÓN. Sin él, `${MONTO}::text`
// se expande a `… - COALESCE(cg.descuento, 0)::text` y el cast se come
// solo el último operando: Postgres responde «operator does not exist:
// numeric - text». Lo encontró el verificador antes de que esto saliera
// de local.
const MONTO = `((cg.cantidad * cg.precio_unitario) - COALESCE(cg.descuento, 0))`;

/** El nombre que identifica el servicio: el del catálogo, o el del cargo. */
const NOMBRE_DEL_SERVICIO = `COALESCE(NULLIF(btrim(s.nombre), ''), cg.descripcion)`;

/**
 * La condición de grooming, armada UNA vez desde las palabras del
 * clasificador. `inmutable_unaccent` + `lower` es el mismo par que usa
 * la búsqueda tolerante (migración 090), así que «BAÑO» y «bano»
 * coinciden igual que en el buscador.
 */
function condicionDeGrooming(desdeParametro: number): { sql: string; params: string[] } {
  const params: string[] = [];
  const likes = PALABRAS_GROOMING.map((palabra) => {
    params.push(`%${palabra}%`);
    return `lower(inmutable_unaccent(${NOMBRE_DEL_SERVICIO})) LIKE $${desdeParametro + params.length - 1}`;
  });
  const sql = `(
    s.linea_negocio = 'grooming'
    OR s.codigo_cabys = '8612900000300'
    OR (
      COALESCE(s.linea_negocio, '') IN ('', 'consulta')
      AND (${likes.join(" OR ")})
    )
  )`;
  return { sql, params };
}

/** Por qué entró esta fila. El orden es el mismo que la condición. */
const RECONOCIDO_POR = `CASE
  WHEN s.linea_negocio = 'grooming' THEN 'linea'
  WHEN s.codigo_cabys = '8612900000300' THEN 'cabys'
  ELSE 'nombre'
END`;

export async function obtenerDatosReporteGrooming(
  db: PoolClient,
  rango: { desde: string; hasta: string },
  opciones?: { realizadoPor?: string; zona?: string | null }
): Promise<DatosReporteGrooming> {
  const zonaClinica = opciones?.zona ?? ZONA_POR_OMISION;
  const params: unknown[] = [rango.desde, rango.hasta, zonaClinica];

  // EL DÍA DE LA VENTA, una sola vez: lo usan el filtro, la columna y el
  // orden. Escrito tres veces, el día que cambie uno el reporte
  // ordenaría por una fecha y mostraría otra (ya pasó en el reporte de
  // atenciones).
  const DIA = `(COALESCE(cu.cerrada_en, cu.abierta_en) AT TIME ZONE $3)::date`;

  const grooming = condicionDeGrooming(params.length + 1);
  params.push(...grooming.params);

  let filtroQuien = "";
  if (opciones?.realizadoPor) {
    params.push(opciones.realizadoPor);
    filtroQuien = `AND cg.realizado_por = $${params.length}`;
  }

  const r = await db.query<Record<string, unknown>>(
    `SELECT cg.id AS cargo_id,
            ${DIA}::text AS fecha,
            pa.id AS paciente_id,
            pa.nombre AS paciente_nombre,
            pa.numero_expediente,
            pa.especie,
            raza_visible(pa.raza_id, pa.raza) AS raza,
            -- EL CLIENTE: el dueño del paciente, y si el cargo no tiene
            -- paciente —mostrador—, el de la cuenta. Es el mismo
            -- COALESCE de metricas/analisis.ts.
            COALESCE(pa.propietario_id, cu.propietario_id) AS propietario_id,
            COALESCE(pr_pac.nombre, pr_cu.nombre, cu.cliente_nombre) AS propietario_nombre,
            ${NOMBRE_DEL_SERVICIO} AS servicio,
            cg.realizado_por AS realizado_por_id,
            -- NULLIF PORQUE LA FUNCIÓN DEVUELVE CADENA VACÍA, NO NULL,
            -- cuando no hay persona: sin esto el agrupado por quién lo
            -- hizo mostraba una fila con el nombre en blanco. Lo
            -- encontró el verificador.
            NULLIF(btrim(persona_nombre_con_titulo(q.titulo, q.nombre)), '')
              AS realizado_por_nombre,
            ${MONTO}::text AS monto,
            cu.estado AS estado_pago,
            cu.numero AS cuenta_numero,
            ${RECONOCIDO_POR} AS reconocido_por
       FROM vta_cargos cg
       JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
       LEFT JOIN inv_servicios s ON s.id = cg.servicio_id
       LEFT JOIN pacientes pa ON pa.id = cg.paciente_id
       LEFT JOIN propietarios pr_pac ON pr_pac.id = pa.propietario_id
       LEFT JOIN propietarios pr_cu ON pr_cu.id = cu.propietario_id
       LEFT JOIN personas q ON q.id = cg.realizado_por
      WHERE cg.anulado_en IS NULL
        -- UNA CUENTA ANULADA NO ES UN INGRESO, y tampoco es un grooming
        -- hecho: es una venta que se deshizo.
        AND cu.estado <> 'anulada'
        AND ${DIA} BETWEEN $1::date AND $2::date
        AND ${grooming.sql}
        ${filtroQuien}
      ORDER BY ${DIA} DESC, cu.numero DESC NULLS LAST, ${NOMBRE_DEL_SERVICIO}`,
    params
  );

  const filas: FilaGrooming[] = r.rows.map((f) => ({
    cargoId: String(f.cargo_id),
    fecha: String(f.fecha),
    pacienteId: (f.paciente_id as string) ?? null,
    pacienteNombre: (f.paciente_nombre as string) ?? null,
    numeroExpediente: (f.numero_expediente as number) ?? null,
    especie: (f.especie as string) ?? null,
    raza: (f.raza as string) ?? null,
    propietarioId: (f.propietario_id as string) ?? null,
    propietarioNombre: (f.propietario_nombre as string) ?? null,
    servicio: String(f.servicio ?? "—"),
    realizadoPorId: (f.realizado_por_id as string) ?? null,
    realizadoPorNombre: (f.realizado_por_nombre as string) ?? null,
    monto: String(f.monto ?? "0"),
    estadoPago: String(f.estado_pago),
    cuentaNumero: (f.cuenta_numero as number) ?? null,
    reconocidoPor: String(f.reconocido_por),
  }));

  // LOS TOTALES SE ARMAN DE LAS MISMAS FILAS, no con otra consulta. Dos
  // consultas para la tabla y para el total son dos formas de contestar
  // la misma pregunta, y el día que una excluya algo que la otra no, la
  // suma no cuadra con la lista y nadie sabe cuál está mal.
  const sumar = (de: FilaGrooming[]): number => de.reduce((a, f) => a + Number(f.monto), 0);
  const agrupar = <T>(
    clave: (f: FilaGrooming) => string | null,
    arma: (k: string, de: FilaGrooming[]) => T
  ): T[] => {
    const mapa = new Map<string, FilaGrooming[]>();
    for (const f of filas) {
      const k = clave(f);
      if (k === null) continue;
      const lista = mapa.get(k);
      if (lista) lista.push(f);
      else mapa.set(k, [f]);
    }
    return [...mapa.entries()]
      .map(([k, de]) => arma(k, de))
      .sort((a, b) => Number((b as { monto: string }).monto) - Number((a as { monto: string }).monto));
  };

  const montoTotal = sumar(filas);
  const quienes = new Map<string, string>();
  for (const f of filas) {
    if (f.realizadoPorId) quienes.set(f.realizadoPorId, f.realizadoPorNombre ?? "sin nombre");
  }

  return {
    filas,
    total: filas.length,
    montoTotal: String(montoTotal),
    // EL TICKET PROMEDIO ES POR CUENTA, NO POR LÍNEA. Un grooming
    // completo más el corte de uñas es UN ticket de dos líneas; dividir
    // por líneas lo haría ver la mitad de lo que la clínica cobra.
    ticketPromedio: (() => {
      const cuentas = new Set(filas.map((f) => f.cuentaNumero ?? f.cargoId));
      return cuentas.size === 0 ? "0" : String(Math.round(montoTotal / cuentas.size));
    })(),
    porServicio: agrupar(
      (f) => f.servicio,
      (servicio, de) => ({ servicio, cantidad: de.length, monto: String(sumar(de)) })
    ),
    porQuienLoHizo: agrupar(
      (f) => f.realizadoPorNombre ?? (f.realizadoPorId ? "sin nombre" : null),
      (nombre, de) => ({ nombre, cantidad: de.length, monto: String(sumar(de)) })
    ),
    porEstadoPago: agrupar(
      (f) => f.estadoPago,
      (estado, de) => ({ estado, cantidad: de.length, monto: String(sumar(de)) })
    ),
    reconocidasPorNombre: filas.filter((f) => f.reconocidoPor === "nombre").length,
    quienes: [...quienes.entries()].map(([id, nombre]) => ({ id, nombre })),
  };
}
