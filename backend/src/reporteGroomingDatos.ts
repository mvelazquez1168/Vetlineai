import { PoolClient } from "pg";
import { ZONA_POR_OMISION } from "./fecha";
import { PALABRAS_GROOMING } from "./operacion/clasificarServiciosDemo";
import { TARIFA_IVA_POR_OMISION } from "./ventas/cuentas";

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
  /**
   * CUANTOS servicios, no cuantas lineas.
   *
   * Pedido del 11 de diciembre: Digital Vet cuenta unidades y el
   * reporte contaba filas, asi que una linea de cantidad 2 valia 1.
   * Medido en Medicavet en diciembre: 22 lineas, **24 unidades**.
   */
  cantidad: number;
  /** El neto, sin IVA: cantidad x precio menos descuento. */
  monto: string;
  /** El IVA de esa linea, con la misma tarifa que usa la caja. */
  iva: string;
  /**
   * Si es corte de unas y no un grooming completo.
   *
   * Va incluido en el reporte —se cobra y es grooming— pero mostrado
   * aparte: mezclar 24 grooming completos con 9 cortes de unas da un
   * promedio que no es el de ninguno de los dos.
   */
  esCorteDeUnas: boolean;
  /** `cobrada` o `abierta`: el estado de la cuenta donde está el cargo. */
  estadoPago: string;
  cuentaNumero: number | null;
  /** Por qué se reconoció como grooming: `linea`, `cabys` o `nombre`. */
  reconocidoPor: string;
}

export interface DatosReporteGrooming {
  filas: FilaGrooming[];
  /** Servicios vendidos: la suma de las CANTIDADES, no de las filas. */
  total: number;
  /** Las filas de la tabla. Se informa aparte para que la diferencia se vea. */
  lineas: number;
  /** El neto, sin IVA. Es lo que se compara contra Digital Vet. */
  montoTotal: string;
  ivaTotal: string;
  totalConIva: string;
  /** Neto dividido por servicios vendidos. */
  promedioPorServicio: string;
  /** Neto dividido por cuentas: un grooming + un corte de unas es UN ticket. */
  ticketPromedio: string;
  /** Lo mismo, partido entre grooming completo y corte de unas. */
  porTipo: Array<{ tipo: "completo" | "unas"; cantidad: number; monto: string; iva: string }>;
  /**
   * LOS DIAS DEL RANGO SIN UNA SOLA VENTA REGISTRADA.
   *
   * Sin esto el reporte calla la unica explicacion posible de una
   * diferencia con Digital Vet: que ese dia todavia no se importo. Es
   * un hecho —no hay ventas ese dia—, no una interpretacion: puede ser
   * un dia cerrado o un dia sin importar, y el reporte lo dice asi.
   */
  diasSinVentas: string[];
  /** El ultimo dia con ventas registradas, dentro o antes del rango. */
  ultimoDiaConVentas: string | null;
  porServicio: Array<{ servicio: string; cantidad: number; monto: string; iva: string }>;
  porQuienLoHizo: Array<{ nombre: string; cantidad: number; monto: string; iva: string }>;
  porEstadoPago: Array<{ estado: string; cantidad: number; monto: string; iva: string }>;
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

// EL IVA SE CALCULA COMO EN LA CAJA, no de otra forma.
//
// Mismo join y misma tarifa por omision que `resumenDeCuenta`
// (ventas/cuentas.ts): una linea sin tarifa propia declara el 13 %,
// igual que en el comprobante. Dos maneras de calcular el IVA del
// mismo cargo son dos respuestas, y la que no cuadre va a ser siempre
// la del reporte.
const IVA = `(${MONTO} * COALESCE(ti.tarifa, 0) / 100)`;

/**
 * Si el servicio es un corte de unas y no un grooming completo.
 *
 * Se mira el nombre, que es lo unico que distingue a los dos en los
 * datos importados. «CORTE DE UNAS PERRO GRANDE» es uno; «GROOMING
 * COMPLETO PELO MEDIO» es el otro, aunque el completo incluya el corte
 * de unas adentro.
 */
const ES_CORTE_DE_UNAS = `(
  lower(inmutable_unaccent(${"COALESCE(NULLIF(btrim(s.nombre), ''), cg.descripcion)"})) LIKE '%unas%'
  AND lower(inmutable_unaccent(${"COALESCE(NULLIF(btrim(s.nombre), ''), cg.descripcion)"})) NOT LIKE '%grooming%'
)`;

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
  // EL DÍA DE LA VENTA, CON EL NÚMERO DE PARÁMETRO QUE LE TOQUE.
  //
  // DEFECTO REAL QUE ESTO CIERRA (12 de diciembre): esta expresión tenía
  // `$3` escrito a mano, así que TODA consulta que la usara estaba
  // obligada a pasar tres parámetros en ese orden exacto. La consulta
  // del último día con ventas usa solo `hasta` y la zona, pero tenía que
  // pasar `desde` igual para no mover las posiciones… y como `$1` no
  // aparecía en el texto, Postgres no podía deducir su tipo:
  //
  //     42P18  could not determine data type of parameter $1
  //
  // El reporte de grooming entero devolvía «Error al generar el reporte»
  // CON CUALQUIER RANGO desde que se agregó esa consulta. Dos días
  // caído, y en pantalla se veía como un problema del rango.
  //
  // Con el índice como argumento, cada consulta declara los parámetros
  // que de verdad usa y ninguna arrastra uno de más.
  const diaDeLaVenta = (indiceZona: number): string =>
    `(COALESCE(cu.cerrada_en, cu.abierta_en) AT TIME ZONE $${indiceZona})::date`;
  const DIA = diaDeLaVenta(3);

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
            cg.cantidad::text AS cantidad,
            ${MONTO}::text AS monto,
            ${IVA}::text AS iva,
            ${ES_CORTE_DE_UNAS} AS es_corte_de_unas,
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
       LEFT JOIN fact_cat_tarifa_iva ti
              ON ti.codigo = COALESCE(cg.codigo_tarifa_iva, '${TARIFA_IVA_POR_OMISION}')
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
    cantidad: Number(f.cantidad ?? 1),
    monto: String(f.monto ?? "0"),
    iva: String(f.iva ?? "0"),
    esCorteDeUnas: Boolean(f.es_corte_de_unas),
    estadoPago: String(f.estado_pago),
    cuentaNumero: (f.cuenta_numero as number) ?? null,
    reconocidoPor: String(f.reconocido_por),
  }));

  // LOS TOTALES SE ARMAN DE LAS MISMAS FILAS, no con otra consulta. Dos
  // consultas para la tabla y para el total son dos formas de contestar
  // la misma pregunta, y el día que una excluya algo que la otra no, la
  // suma no cuadra con la lista y nadie sabe cuál está mal.
  const sumar = (de: FilaGrooming[]): number => de.reduce((a, f) => a + Number(f.monto), 0);
  const sumarIva = (de: FilaGrooming[]): number => de.reduce((a, f) => a + Number(f.iva), 0);
  // CUANTOS SERVICIOS, NO CUANTAS FILAS. Es el defecto que Miguel
  // encontro comparando con Digital Vet: una linea de cantidad 2
  // contaba como 1.
  const contar = (de: FilaGrooming[]): number => de.reduce((a, f) => a + f.cantidad, 0);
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
  const ivaTotal = sumarIva(filas);
  const servicios = contar(filas);

  // LOS DIAS DEL RANGO SIN UNA SOLA VENTA. Es la unica explicacion
  // posible de una diferencia con Digital Vet que no sea un defecto
  // nuestro, y hasta hoy el reporte la callaba.
  const dias = await db.query<{ dia: string }>(
    `SELECT DISTINCT ${DIA}::text AS dia
       FROM vta_cuentas cu
      WHERE ${DIA} BETWEEN $1::date AND $2::date
        AND cu.estado <> 'anulada'`,
    [rango.desde, rango.hasta, zonaClinica]
  );
  const conVentas = new Set(dias.rows.map((d) => d.dia));
  const diasSinVentas: string[] = [];
  for (let d = new Date(`${rango.desde}T12:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
    const clave = d.toISOString().slice(0, 10);
    if (clave > rango.hasta) break;
    if (!conVentas.has(clave)) diasSinVentas.push(clave);
  }
  // DOS PARÁMETROS, Y LOS DOS SE USAN: `hasta` y la zona. El último día
  // con ventas no necesita el inicio del rango —es «lo último que se
  // vendió hasta esta fecha»—, y pasarlo de todas formas fue lo que
  // tumbó el reporte.
  const DIA_HASTA = diaDeLaVenta(2);
  const ultimo = await db.query<{ dia: string | null }>(
    `SELECT max(${DIA_HASTA})::text AS dia
       FROM vta_cuentas cu
      WHERE ${DIA_HASTA} <= $1::date AND cu.estado <> 'anulada'`,
    [rango.hasta, zonaClinica]
  );
  const quienes = new Map<string, string>();
  for (const f of filas) {
    if (f.realizadoPorId) quienes.set(f.realizadoPorId, f.realizadoPorNombre ?? "sin nombre");
  }

  return {
    filas,
    total: servicios,
    lineas: filas.length,
    montoTotal: String(montoTotal),
    ivaTotal: String(Math.round(ivaTotal * 100) / 100),
    totalConIva: String(Math.round((montoTotal + ivaTotal) * 100) / 100),
    promedioPorServicio: servicios === 0 ? "0" : String(Math.round(montoTotal / servicios)),
    porTipo: (["completo", "unas"] as const)
      .map((tipo) => {
        const de = filas.filter((f) => (tipo === "unas") === f.esCorteDeUnas);
        return {
          tipo,
          cantidad: contar(de),
          monto: String(sumar(de)),
          iva: String(Math.round(sumarIva(de) * 100) / 100),
        };
      })
      .filter((x) => x.cantidad > 0),
    diasSinVentas,
    ultimoDiaConVentas: ultimo.rows[0]?.dia ?? null,
    // EL TICKET PROMEDIO ES POR CUENTA, NO POR LÍNEA. Un grooming
    // completo más el corte de uñas es UN ticket de dos líneas; dividir
    // por líneas lo haría ver la mitad de lo que la clínica cobra.
    ticketPromedio: (() => {
      const cuentas = new Set(filas.map((f) => f.cuentaNumero ?? f.cargoId));
      return cuentas.size === 0 ? "0" : String(Math.round(montoTotal / cuentas.size));
    })(),
    porServicio: agrupar(
      (f) => f.servicio,
      (servicio, de) => ({
        servicio,
        cantidad: contar(de),
        monto: String(sumar(de)),
        iva: String(Math.round(sumarIva(de) * 100) / 100),
      })
    ),
    porQuienLoHizo: agrupar(
      (f) => f.realizadoPorNombre ?? (f.realizadoPorId ? "sin nombre" : null),
      (nombre, de) => ({
        nombre,
        cantidad: contar(de),
        monto: String(sumar(de)),
        iva: String(Math.round(sumarIva(de) * 100) / 100),
      })
    ),
    porEstadoPago: agrupar(
      (f) => f.estadoPago,
      (estado, de) => ({
        estado,
        cantidad: contar(de),
        monto: String(sumar(de)),
        iva: String(Math.round(sumarIva(de) * 100) / 100),
      })
    ),
    reconocidasPorNombre: filas.filter((f) => f.reconocidoPor === "nombre").length,
    quienes: [...quienes.entries()].map(([id, nombre]) => ({ id, nombre })),
  };
}
