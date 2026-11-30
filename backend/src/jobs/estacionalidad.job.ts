import cron from "node-cron";
import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { Periodo, recalcularSerie } from "../estacionalidad/serie";
import {
  mesesExcluidos,
  minimos,
  recalcularEstacionalidad,
  seriesAModelar,
} from "../estacionalidad/indices";
import { recalcularPronosticos } from "../estacionalidad/diagnosticos";
import { anotarReales } from "../estacionalidad/pronostico";
import { sembrarEventosPlataforma } from "../estacionalidad/eventos";

// ---------------------------------------------------------------------
// EL TRABAJO NOCTURNO DE LA ESTACIONALIDAD — prompt 13b, §9.
//
// «Cálculos pesados en el trabajo nocturno, guardados en tablas; las
// pantallas leen de ahí.»
//
// POR QUÉ DE NOCHE Y NO AL ABRIR LA PANTALLA: la descomposición, el
// backtesting de cuatro métodos con búsqueda de parámetros en rejilla y
// los pronósticos de cada serie son, juntos, miles de ajustes. Con ocho
// años de historia y cientos de productos eso no entra en una carga de
// pantalla, y tampoco hace falta: un índice estacional no cambia entre
// las nueve y las diez de la mañana.
//
// A LAS 3:30, media hora después del job del análisis (13). No es un
// detalle de cortesía: los dos recorren todos los cargos de todas las
// clínicas, y solaparlos duplicaría el pico de base de datos sin que
// nadie espere el resultado antes.
//
// CADA CLÍNICA EN SU TRANSACCIÓN, y un error en una no detiene a las
// demás. Igual que el job del 13, y por el mismo motivo: «el job falló»
// sin decir en cuál obliga a revisarlas todas.
//
// EL ORDEN IMPORTA, y es el único orden que funciona:
//
//   1. la SERIE, porque todo lo demás la lee;
//   2. los EVENTOS del rango, porque el índice por día de la semana
//      excluye los feriados que cierran y el efecto de eventos los
//      necesita;
//   3. los ATÍPICOS CONFIRMADOS, porque los índices los excluyen;
//   4. los ÍNDICES y la DESCOMPOSICIÓN por serie;
//   5. los PRONÓSTICOS, que usan los índices;
//   6. lo REAL de los meses ya vencidos, para medir el error de verdad.
// ---------------------------------------------------------------------

export interface ResultadoEstacionalidad {
  clinica: string;
  meses: number;
  series: number;
  conIndices: number;
  pronosticos: number;
  sinDatos: number;
  eventosSembrados: number;
  realesAnotados: number;
}

/** Todo el cálculo de una clínica. Reusado por el job y por el botón. */
export async function recalcularTodoDe(
  db: PoolClient,
  tenantId: string,
  nombre: string
): Promise<ResultadoEstacionalidad> {
  // 1. La serie.
  const estado = await recalcularSerie(db, tenantId);

  if (!estado.primerDia || !estado.ultimoDia) {
    return {
      clinica: nombre,
      meses: 0,
      series: 0,
      conIndices: 0,
      pronosticos: 0,
      sinDatos: 0,
      eventosSembrados: 0,
      realesAnotados: 0,
    };
  }

  // 2. Los eventos: desde el primer año con ventas hasta el próximo, que
  // es el que la proyección va a necesitar.
  const anioDesde = Number(estado.primerDia.slice(0, 4));
  const anioHasta = new Date().getUTCFullYear() + 1;
  const eventosSembrados = await sembrarEventosPlataforma(db, "CR", anioDesde, anioHasta);

  const p: Periodo = { desde: estado.primerDia, hasta: estado.ultimoDia };
  const min = await minimos(db, tenantId);

  // 3. Lo que la dirección confirmó excluir.
  const excluidos = await mesesExcluidos(db, tenantId);

  // 4. Las series que vale la pena modelar, y sus índices.
  const series = await seriesAModelar(db, tenantId, p, min.montoProducto);
  let conIndices = 0;
  for (const s of series) {
    const r = await recalcularEstacionalidad(db, tenantId, s.alcance, s.clave, p, min, excluidos);
    if (r.suficiente) conIndices++;
  }

  // 5. Los pronósticos. Solo del total y de las líneas: por producto
  // serían cientos de backtestings y la §9 pide que esto termine en
  // minutos. El inventario usa `compraEstacional`, que proyecta
  // unidades con el índice de la línea y es barato.
  const paraPronostico = series.filter((s) => s.alcance === "total" || s.alcance === "linea");
  const pron = await recalcularPronosticos(db, tenantId, p, min, excluidos, paraPronostico);

  // 6. Lo real de lo ya vencido.
  const realesAnotados = await anotarReales(db, tenantId);

  return {
    clinica: nombre,
    meses: estado.meses,
    series: series.length,
    conIndices,
    pronosticos: pron.calculadas,
    sinDatos: pron.sinDatos,
    eventosSembrados,
    realesAnotados,
  };
}

export async function recalcularEstacionalidadDeTodas(): Promise<{
  resultados: ResultadoEstacionalidad[];
  fallaron: string[];
}> {
  const r = await pool.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE COALESCE(s.estado, 'activa') NOT IN ('finalizada', 'ventana_purga')
      ORDER BY t.nombre`
  );

  const resultados: ResultadoEstacionalidad[] = [];
  const fallaron: string[] = [];
  for (const t of r.rows) {
    try {
      resultados.push(await conAlcanceTenant(t.id, (db) => recalcularTodoDe(db, t.id, t.nombre)));
    } catch (err) {
      fallaron.push(t.nombre);
      console.error(
        `[estacionalidad] no se pudo recalcular «${t.nombre}»:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  return { resultados, fallaron };
}

export function iniciarJobEstacionalidad(): void {
  cron.schedule("30 3 * * *", () => {
    void recalcularEstacionalidadDeTodas().then(({ resultados, fallaron }) => {
      const conHistoria = resultados.filter((x) => x.conIndices > 0).length;
      console.log(
        `[estacionalidad] ${resultados.length} clínica(s) recalculada(s), ` +
          `${conHistoria} con historia suficiente para índices` +
          (fallaron.length > 0 ? `; fallaron: ${fallaron.join(", ")}` : "")
      );
    });
  });
}
