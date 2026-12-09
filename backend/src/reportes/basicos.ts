import { PoolClient } from "pg";
import { zonaDeLaClinica } from "../fecha";
import {
  CARGOS_DEL_PERIODO,
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  CUENTA_NO_ANULADA,
  FROM_CARGOS_CON_COSTO,
  INGRESO_CARGO,
} from "../finanzas/costos";

// ---------------------------------------------------------------------
// LOS REPORTES BÁSICOS QUE FALTABAN — cola C, punto 28.
//
// ---------------------------------------------------------------------
// POR QUÉ SOLO TRES, SI LA LISTA TIENE DOCE CON ★
// ---------------------------------------------------------------------
//
// Porque el relevanmiento (`docs/reportes/relevamiento-reportes-basicos-2026-12-09.md`)
// encontró que **cuatro ya estaban construidos** y cinco a medias: lo
// que les faltaba era estar en un catálogo, no una consulta nueva.
// Construir de nuevo lo que ya existe habría sido agregar una segunda
// respuesta a la misma pregunta, que es el defecto que este repo pasa el
// día cerrando.
//
// Los tres que faltaban de verdad son éstos.
//
// ---------------------------------------------------------------------
// EL PATRÓN ES EL DE `ventas/reportes.ts`, Y NO ES UNA CASUALIDAD
// ---------------------------------------------------------------------
//
// La consulta y la definición de sus columnas viven juntas, y el mismo
// módulo sirve a la pantalla y a la exportación. Ese archivo lo explica
// mejor que yo: «una consulta escrita dos veces es un reporte que un día
// dice dos cosas distintas», y le pasó —la tabla mostraba el código del
// medio de pago y el archivo no—.
//
// ---------------------------------------------------------------------
// LAS FECHAS, EN LA ZONA DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// Todos los cortes por día usan `AT TIME ZONE` con la zona del tenant.
// Es la regla de V-011 y la razón es concreta: en Costa Rica el día del
// servidor cambia a las 18:00, así que un reporte «de hoy» hecho a las
// 19:00 con `CURRENT_DATE` traería las ventas de mañana.
// ---------------------------------------------------------------------

export type TipoColumna = "texto" | "numero" | "dinero" | "fecha";

export interface ColumnaDeReporte {
  clave: string;
  titulo: string;
  tipo?: TipoColumna;
}

export interface ResultadoDeReporte {
  titulo: string;
  columnas: ColumnaDeReporte[];
  filas: Array<Record<string, string | number | null>>;
  /** Los totales de arriba: lo que se lee antes de la tabla. */
  totales?: Array<{ etiqueta: string; valor: string; detalle?: string }>;
  /** Qué significa este reporte, en una frase. Se imprime en el PDF. */
  nota?: string;
}

export const REPORTES_BASICOS = [
  "ventas-por-periodo",
  "preventivos-aplicados",
  "preventivos-pendientes",
] as const;
export type ReporteBasico = (typeof REPORTES_BASICOS)[number];

/** El permiso de cada uno. Quien no lo tiene no lo ve en el catálogo. */
export const PERMISO: Record<ReporteBasico, string> = {
  // Las ventas son plata: `caja.ver` —«Ver la caja y sus movimientos»—
  // que es el permiso con el que ya se entra a los reportes de caja.
  //
  // Acá escribí `ventas.reportes_ver`, que NO EXISTE en el catálogo. Un
  // permiso inexistente no se lo puede dar nadie: el reporte no aparecía
  // en el catálogo para ninguna persona, y la ruta habría respondido 403
  // para siempre. Lo encontró la pasada por el navegador —el grupo
  // «Ventas» tenía cuatro entradas y debía tener seis—, no el
  // verificador, que solo miraba `exigirPermiso(\"…\")` y aquí el
  // permiso viaja como dato en un mapa. Esa grieta se cerró en
  // `verificar_permisos_declarados.ts`.
  "ventas-por-periodo": "caja.ver",
  // Los preventivos son del expediente y los usa la recepción para
  // llamar: `cliente.ver` es lo que ya tiene quien hace esas llamadas.
  "preventivos-aplicados": "cliente.ver",
  "preventivos-pendientes": "cliente.ver",
};

const TITULO: Record<ReporteBasico, string> = {
  "ventas-por-periodo": "Ventas por período",
  "preventivos-aplicados": "Vacunas y desparasitaciones aplicadas",
  "preventivos-pendientes": "Preventivos vencidos y por vencer",
};

/**
 * Agrupación del reporte de ventas. `date_trunc` recibe uno de estos
 * tres y nada más: no se interpola lo que llegue por la URL.
 */
export type Agrupacion = "day" | "week" | "month";
const AGRUPACION_VALIDA: Record<string, Agrupacion> = {
  dia: "day",
  semana: "week",
  mes: "month",
};
const ETIQUETA_AGRUPACION: Record<Agrupacion, string> = {
  day: "Día",
  week: "Semana",
  month: "Mes",
};

/**
 * CADA FILA LLEVA SU IDENTIDAD, puesta acá y no en la pantalla.
 *
 * Un reporte agrupado no tiene ids —ni los puede tener— así que la
 * pantalla usaba la fila entera como clave de React. Funciona hasta que
 * DOS FILAS SON IDÉNTICAS, que en un reporte pasa de verdad: dos
 * aplicaciones del mismo producto, al mismo paciente, con la misma fecha
 * próxima. Ahí React avisa «two children with the same key» y puede
 * omitir o duplicar filas, que en un reporte es decir un número
 * equivocado. Lo encontró la consola del navegador con los datos de
 * demostración.
 *
 * `_fila` no es una columna: las columnas las declara `columnas`, y
 * tanto la tabla como el Excel y el PDF recorren esa lista. Así que esto
 * no se ve en ninguna de las tres salidas.
 */
function conIdentidad(r: ResultadoDeReporte): ResultadoDeReporte {
  return { ...r, filas: r.filas.map((f, i) => ({ ...f, _fila: String(i) })) };
}

export async function reporteBasico(
  db: PoolClient,
  tenantId: string,
  cual: ReporteBasico,
  opciones: { desde: string; hasta: string; agrupar?: string; tipo?: string }
): Promise<ResultadoDeReporte> {
  return conIdentidad(await armarReporte(db, tenantId, cual, opciones));
}

async function armarReporte(
  db: PoolClient,
  tenantId: string,
  cual: ReporteBasico,
  opciones: { desde: string; hasta: string; agrupar?: string; tipo?: string }
): Promise<ResultadoDeReporte> {
  const zona = await zonaDeLaClinica(db, tenantId);

  if (cual === "ventas-por-periodo") {
    const agrupar = AGRUPACION_VALIDA[opciones.agrupar ?? "dia"] ?? "day";
    const r = await db.query<{
      periodo: string;
      cuentas: string;
      ingresos: string;
      ticket: string;
    }>(
      // LAS TRES CIFRAS QUE PIDE EL PUNTO, JUNTAS: total, cuentas y
      // ticket promedio. El ticket se calcula acá y no en la pantalla
      // porque dividir en el navegador deja dos definiciones de
      // «promedio» el día que alguien cambie el denominador.
      //
      // EL INGRESO ES `INGRESO_CARGO`, la única definición del sistema:
      // incluye lo consumido de un paquete prepagado, que es ingreso
      // reconocido aunque el cargo vaya en ₡0.
      `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
       SELECT to_char(
                date_trunc('${agrupar}', c.creado_en AT TIME ZONE $4), 'YYYY-MM-DD'
              ) AS periodo,
              count(DISTINCT c.cuenta_id)::text AS cuentas,
              sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
              (sum(${INGRESO_CARGO}) / NULLIF(count(DISTINCT c.cuenta_id), 0))
                ::numeric(14,2)::text AS ticket
         ${FROM_CARGOS_CON_COSTO}
         JOIN vta_cuentas cu ON cu.id = c.cuenta_id
        WHERE ${CARGOS_DEL_PERIODO}
          AND ${CUENTA_NO_ANULADA}
        GROUP BY 1
        ORDER BY 1 DESC`,
      [tenantId, opciones.desde, opciones.hasta, zona]
    );
    const ingresos = r.rows.reduce((a, f) => a + Number(f.ingresos), 0);
    const cuentas = r.rows.reduce((a, f) => a + Number(f.cuentas), 0);
    return {
      titulo: TITULO[cual],
      columnas: [
        { clave: "periodo", titulo: ETIQUETA_AGRUPACION[agrupar], tipo: "texto" },
        { clave: "cuentas", titulo: "Cuentas", tipo: "numero" },
        { clave: "ingresos", titulo: "Total", tipo: "dinero" },
        { clave: "ticket", titulo: "Ticket promedio", tipo: "dinero" },
      ],
      filas: r.rows,
      totales: [
        { etiqueta: "Total del período", valor: ingresos.toFixed(2) },
        { etiqueta: "Cuentas", valor: String(cuentas) },
        {
          etiqueta: "Ticket promedio",
          valor: cuentas > 0 ? (ingresos / cuentas).toFixed(2) : "0.00",
          // EL PROMEDIO DEL PERÍODO NO ES EL PROMEDIO DE LOS PROMEDIOS.
          // Se calcula sobre los totales, que es lo correcto y además lo
          // que no coincide con sumar la columna y dividir entre filas.
          detalle: "Total del período entre sus cuentas, no el promedio de los promedios",
        },
      ],
      nota:
        "Cada cuenta de caja cuenta una vez, en el día en que se registró el cargo, con la " +
        "fecha de la clínica. Una venta anulada no entra.",
    };
  }

  if (cual === "preventivos-aplicados") {
    // LAS APLICACIONES, NO LAS VIGENTES.
    //
    // Este reporte NO lee `preventivos_vigentes`: esa vista deja una
    // sola aplicación por serie —la que ninguna posterior cubre— porque
    // sirve para saber qué DEBE un paciente. Acá la pregunta es cuántas
    // se APLICARON en el período, así que se cuentan todas.
    //
    // Es la clase de confusión que haría que un reporte de «vacunas
    // aplicadas en noviembre» mostrara menos de las que se pusieron.
    const r = await db.query<{
      fecha: string;
      tipo: string;
      que: string;
      paciente: string;
      cliente: string | null;
      quien: string | null;
    }>(
      `SELECT cp.fecha_aplicacion::text AS fecha,
              CASE cp.tipo WHEN 'vacunacion' THEN 'Vacuna' ELSE 'Desparasitación' END AS tipo,
              COALESCE(cp.vacuna, cp.producto_desparasitacion, cp.subtipo_desparasitacion, '—') AS que,
              pa.nombre AS paciente,
              pr.nombre AS cliente,
              per.nombre AS quien
         FROM cuidados_preventivos cp
         JOIN pacientes pa ON pa.id = cp.paciente_id
         LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
         LEFT JOIN personas per ON per.id = cp.registrado_por
        WHERE cp.tenant_id = $1
          AND cp.fecha_aplicacion BETWEEN $2::date AND $3::date
          AND ($4 = '' OR cp.tipo = $4)
        ORDER BY cp.fecha_aplicacion DESC, pa.nombre
        LIMIT 5000`,
      [
        tenantId,
        opciones.desde,
        opciones.hasta,
        opciones.tipo === "vacunacion" || opciones.tipo === "desparasitacion"
          ? opciones.tipo
          : "",
      ]
    );
    const vacunas = r.rows.filter((f) => f.tipo === "Vacuna").length;
    return {
      titulo: TITULO[cual],
      columnas: [
        { clave: "fecha", titulo: "Fecha", tipo: "texto" },
        { clave: "tipo", titulo: "Tipo", tipo: "texto" },
        { clave: "que", titulo: "Qué se aplicó", tipo: "texto" },
        { clave: "paciente", titulo: "Paciente", tipo: "texto" },
        { clave: "cliente", titulo: "Cliente", tipo: "texto" },
        { clave: "quien", titulo: "Lo registró", tipo: "texto" },
      ],
      filas: r.rows,
      totales: [
        { etiqueta: "Aplicaciones", valor: String(r.rows.length) },
        { etiqueta: "Vacunas", valor: String(vacunas) },
        { etiqueta: "Desparasitaciones", valor: String(r.rows.length - vacunas) },
      ],
      nota:
        "Son las APLICACIONES del período, todas. No es lo mismo que «qué tiene vigente cada " +
        "paciente»: para eso está el reporte de preventivos vencidos y por vencer.",
    };
  }

  // preventivos-pendientes
  //
  // ACÁ SÍ MANDA `preventivos_vigentes`, que es la única definición de
  // «qué preventivo cuenta» (migración 272): la aplicación que ninguna
  // posterior cubre, de un paciente activo, con la serie de la vacuna
  // resuelta de verdad y no por el texto literal —Medicavet tiene 72
  // redacciones para seis vacunas—.
  //
  // El reporte NO usa el rango de fechas del marco: la pregunta es «qué
  // está vencido o por vencer HOY», no «qué venció en noviembre». Se
  // dice en la nota para que nadie crea que el selector no funciona.
  const r = await db.query<{
    estado: string;
    vence: string;
    dias: string;
    tipo: string;
    que: string;
    paciente: string;
    cliente: string | null;
    telefono: string | null;
  }>(
    `SELECT CASE WHEN pv.fecha_proxima_recomendada < (now() AT TIME ZONE $2)::date
                 THEN 'Vencido' ELSE 'Por vencer' END AS estado,
            pv.fecha_proxima_recomendada::text AS vence,
            (pv.fecha_proxima_recomendada - (now() AT TIME ZONE $2)::date)::text AS dias,
            CASE pv.tipo WHEN 'vacunacion' THEN 'Vacuna' ELSE 'Desparasitación' END AS tipo,
            COALESCE(pv.vacuna, pv.producto_desparasitacion, pv.subtipo_desparasitacion, '—') AS que,
            pa.nombre AS paciente,
            pr.nombre AS cliente,
            pr.telefono
       FROM preventivos_vigentes pv
       JOIN pacientes pa ON pa.id = pv.paciente_id
       LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
      WHERE pv.tenant_id = $1
        AND pv.fecha_proxima_recomendada IS NOT NULL
        -- VENCIDOS Y LOS DE LOS PRÓXIMOS 60 DÍAS. El tope existe para
        -- que el reporte sea una lista de llamadas y no el calendario
        -- entero del año que viene.
        AND pv.fecha_proxima_recomendada <= (now() AT TIME ZONE $2)::date + 60
      ORDER BY pv.fecha_proxima_recomendada
      LIMIT 5000`,
    [tenantId, zona]
  );
  const vencidos = r.rows.filter((f) => f.estado === "Vencido").length;
  return {
    titulo: TITULO[cual],
    columnas: [
      { clave: "estado", titulo: "Estado", tipo: "texto" },
      { clave: "vence", titulo: "Toca el", tipo: "texto" },
      { clave: "dias", titulo: "Días", tipo: "numero" },
      { clave: "tipo", titulo: "Tipo", tipo: "texto" },
      { clave: "que", titulo: "Qué", tipo: "texto" },
      { clave: "paciente", titulo: "Paciente", tipo: "texto" },
      { clave: "cliente", titulo: "Cliente", tipo: "texto" },
      { clave: "telefono", titulo: "Teléfono", tipo: "texto" },
    ],
    filas: r.rows,
    totales: [
      { etiqueta: "Vencidos", valor: String(vencidos) },
      { etiqueta: "Por vencer en 60 días", valor: String(r.rows.length - vencidos) },
    ],
    nota:
      "Es la foto de HOY, así que no usa el rango de fechas: muestra lo vencido y lo que toca " +
      "en los próximos 60 días. Usa la misma definición que los recordatorios por correo y que " +
      "«Por recuperar» del CRM, y solo pacientes activos. Un número negativo en «Días» son los " +
      "días que lleva vencido.",
  };
}
