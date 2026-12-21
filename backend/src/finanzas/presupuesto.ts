import { PoolClient } from "pg";
import { tipoCambioDelDia } from "./cuentasPagar";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO, lineaDelCargo, ETIQUETA_SIN_LINEA } from "./lineaDelCargo";

// ---------------------------------------------------------------------
// PRESUPUESTO CONTRA REAL — prompt 10b, §4.
//
// EL PRESUPUESTO ES UNA DECISIÓN, NO UN DATO. Es lo único de este módulo
// que la clínica escribe: todo lo demás se deriva de lo que ya pasó. Por
// eso tiene versiones —«el original» y «el revisado»—, solo una vigente,
// y las viejas no se borran: comparar el real contra un presupuesto que
// se bajó a mitad de año esconde exactamente lo que había que ver.
//
// EL SEMÁFORO NO ES DECORACIÓN. Un ingreso 10 % abajo de la meta y un
// gasto 10 % arriba son la misma mala noticia, y por eso el color se
// calcula distinto según el tipo: en ingresos, menos es peor; en gastos,
// más es peor. Los cortes están escritos como constantes y la pantalla
// los muestra, porque un color sin su regla es una opinión.
// ---------------------------------------------------------------------

/** Ingresos: debajo del 95 % de la meta es ámbar; del 85 %, rojo. */
const INGRESO_AMBAR = 0.95;
const INGRESO_ROJO = 0.85;
/** Gastos: arriba del 105 % es ámbar; del 115 %, rojo. */
const GASTO_AMBAR = 1.05;
const GASTO_ROJO = 1.15;

export type Semaforo = "verde" | "ambar" | "rojo" | "sin_meta";

export interface Presupuesto {
  id: string;
  anio: number;
  nombre: string;
  vigente: boolean;
  nota: string | null;
  creadoEn: string;
  lineas: number;
  totalIngresos: number;
  totalGastos: number;
}

export class PresupuestoInvalido extends Error {}

export async function presupuestos(
  db: PoolClient,
  tenantId: string,
  anio?: number
): Promise<Presupuesto[]> {
  const r = await db.query<{
    id: string;
    anio: number;
    nombre: string;
    vigente: boolean;
    nota: string | null;
    creado_en: string;
    lineas: number;
    ingresos: string;
    gastos: string;
  }>(
    `SELECT p.id, p.anio, p.nombre, p.vigente, p.nota, p.creado_en::text,
            count(l.id)::int AS lineas,
            COALESCE(sum(l.monto) FILTER (WHERE l.tipo = 'ingreso'), 0)::numeric(14,2)::text AS ingresos,
            COALESCE(sum(l.monto) FILTER (WHERE l.tipo = 'gasto'), 0)::numeric(14,2)::text AS gastos
       FROM fin_presupuestos p
       LEFT JOIN fin_presupuesto_lineas l ON l.presupuesto_id = p.id
      WHERE p.tenant_id = $1 AND ($2::int IS NULL OR p.anio = $2::int)
      GROUP BY p.id
      ORDER BY p.anio DESC, p.vigente DESC, p.creado_en DESC`,
    [tenantId, anio ?? null]
  );
  return r.rows.map((f) => ({
    id: f.id,
    anio: f.anio,
    nombre: f.nombre,
    vigente: f.vigente,
    nota: f.nota,
    creadoEn: f.creado_en,
    lineas: f.lineas,
    totalIngresos: Number(f.ingresos),
    totalGastos: Number(f.gastos),
  }));
}

export interface LineaPresupuesto {
  mes: number;
  linea: string | null;
  tipo: "ingreso" | "gasto";
  monto: number;
}

export async function crearPresupuesto(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { anio: number; nombre: string; nota?: string | null; vigente?: boolean; lineas?: LineaPresupuesto[] }
): Promise<{ id: string }> {
  if (!d.nombre?.trim()) throw new PresupuestoInvalido("El presupuesto necesita un nombre.");
  if (!Number.isInteger(d.anio) || d.anio < 2020 || d.anio > 2100) {
    throw new PresupuestoInvalido("El año del presupuesto no es válido.");
  }
  const r = await db.query<{ id: string }>(
    `INSERT INTO fin_presupuestos (tenant_id, anio, nombre, nota, creado_por)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (tenant_id, anio, nombre) DO UPDATE SET nota = EXCLUDED.nota
     RETURNING id`,
    [tenantId, d.anio, d.nombre.trim(), d.nota ?? null, personaId]
  );
  const id = r.rows[0].id;
  if (d.lineas) await reemplazarLineas(db, tenantId, id, d.lineas);
  if (d.vigente) await fijarVigente(db, tenantId, id);
  return { id };
}

/**
 * Deja una sola versión vigente por año.
 *
 * EL ÍNDICE PARCIAL DE LA MIGRACIÓN ES EL QUE MANDA; este `UPDATE`
 * previo existe para que la operación no falle con un error de índice
 * que nadie sabría leer. La garantía está en la base, no acá.
 */
export async function fijarVigente(
  db: PoolClient,
  tenantId: string,
  presupuestoId: string
): Promise<void> {
  const p = await db.query<{ anio: number }>(
    `SELECT anio FROM fin_presupuestos WHERE id = $1 AND tenant_id = $2`,
    [presupuestoId, tenantId]
  );
  if (p.rowCount === 0) throw new PresupuestoInvalido("No existe ese presupuesto.");
  await db.query(
    `UPDATE fin_presupuestos SET vigente = false
      WHERE tenant_id = $1 AND anio = $2 AND id <> $3`,
    [tenantId, p.rows[0].anio, presupuestoId]
  );
  await db.query(`UPDATE fin_presupuestos SET vigente = true WHERE id = $1`, [presupuestoId]);
}

export async function reemplazarLineas(
  db: PoolClient,
  tenantId: string,
  presupuestoId: string,
  lineas: LineaPresupuesto[]
): Promise<{ guardadas: number }> {
  const codigos = new Set(
    (await db.query<{ codigo: string }>(`SELECT codigo FROM lineas_negocio`)).rows.map((f) => f.codigo)
  );
  for (const l of lineas) {
    if (!Number.isInteger(l.mes) || l.mes < 1 || l.mes > 12) {
      throw new PresupuestoInvalido(`El mes «${l.mes}» no existe.`);
    }
    if (l.tipo !== "ingreso" && l.tipo !== "gasto") {
      throw new PresupuestoInvalido(`El tipo «${l.tipo}» no es «ingreso» ni «gasto».`);
    }
    if (l.linea !== null && !codigos.has(l.linea)) {
      throw new PresupuestoInvalido(`La línea de negocio «${l.linea}» no existe.`);
    }
    if (!Number.isFinite(l.monto) || l.monto < 0) {
      throw new PresupuestoInvalido("Un monto del presupuesto no puede ser negativo.");
    }
  }
  await db.query(`DELETE FROM fin_presupuesto_lineas WHERE presupuesto_id = $1`, [presupuestoId]);
  for (const l of lineas) {
    await db.query(
      `INSERT INTO fin_presupuesto_lineas (tenant_id, presupuesto_id, mes, linea_negocio, tipo, monto)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tenantId, presupuestoId, l.mes, l.linea, l.tipo, l.monto]
    );
  }
  return { guardadas: lineas.length };
}

export async function lineasDelPresupuesto(
  db: PoolClient,
  tenantId: string,
  presupuestoId: string
): Promise<LineaPresupuesto[]> {
  const r = await db.query<{ mes: number; linea_negocio: string | null; tipo: "ingreso" | "gasto"; monto: string }>(
    `SELECT mes, linea_negocio, tipo, monto::text FROM fin_presupuesto_lineas
      WHERE presupuesto_id = $1 AND tenant_id = $2
      ORDER BY mes, tipo, linea_negocio NULLS FIRST`,
    [presupuestoId, tenantId]
  );
  return r.rows.map((f) => ({
    mes: f.mes,
    linea: f.linea_negocio,
    tipo: f.tipo,
    monto: Number(f.monto),
  }));
}

// =====================================================================
// GENERAR DESDE EL AÑO ANTERIOR (§4)
// =====================================================================

/**
 * El presupuesto del año que viene, a partir de lo que pasó este año,
 * con un porcentaje de ajuste.
 *
 * SE PARTE DEL REAL, MES POR MES Y LÍNEA POR LÍNEA, y no del total
 * dividido en doce: la clínica no vende lo mismo en enero que en
 * diciembre, y un presupuesto plano marca en rojo todos los eneros y en
 * verde todos los diciembres. La estacionalidad ya está en el real.
 *
 * UN MES SIN DATOS QUEDA EN CERO Y SE AVISA. Rellenarlo con el promedio
 * inventaría una meta para un mes que la clínica no trabajó.
 */
export async function generarDesdeElAnioAnterior(
  db: PoolClient,
  tenantId: string,
  d: { anio: number; ajustePct: number }
): Promise<{ lineas: LineaPresupuesto[]; mesesSinDatos: number[]; aviso: string }> {
  const factor = 1 + d.ajustePct / 100;
  const base = d.anio - 1;
  const tc = await tipoCambioDelDia(db, tenantId, "USD");

  const ingresos = await db.query<{ mes: number; linea: string | null; total: string }>(
    `SELECT EXTRACT(MONTH FROM c.creado_en)::int AS mes,
            ${LINEA_DEL_CARGO} AS linea,
            sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0))
              ::numeric(14,2)::text AS total
       FROM vta_cargos c
       ${JOIN_LINEA_DEL_CARGO}
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND EXTRACT(YEAR FROM c.creado_en)::int = $2
      GROUP BY 1, 2`,
    [tenantId, base]
  );
  const gastos = await db.query<{ mes: number; linea: string | null; total: string }>(
    `SELECT EXTRACT(MONTH FROM g.fecha)::int AS mes,
            g.linea_negocio AS linea,
            sum(g.monto * CASE WHEN g.moneda = 'USD' THEN $3::numeric ELSE 1 END)
              ::numeric(14,2)::text AS total
       FROM fin_gastos g
      WHERE g.tenant_id = $1 AND g.estado = 'real'
        AND EXTRACT(YEAR FROM g.fecha)::int = $2
      GROUP BY 1, 2`,
    [tenantId, base, tc]
  );

  const lineas: LineaPresupuesto[] = [];
  for (const f of ingresos.rows) {
    lineas.push({
      mes: f.mes,
      linea: f.linea,
      tipo: "ingreso",
      monto: Math.round(Number(f.total) * factor * 100) / 100,
    });
  }
  for (const f of gastos.rows) {
    lineas.push({
      mes: f.mes,
      linea: f.linea,
      tipo: "gasto",
      monto: Math.round(Number(f.total) * factor * 100) / 100,
    });
  }
  const conDatos = new Set(lineas.map((l) => l.mes));
  const mesesSinDatos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => !conDatos.has(m));
  return {
    lineas,
    mesesSinDatos,
    aviso:
      `Generado desde ${base} con un ajuste del ${d.ajustePct} %. ` +
      (mesesSinDatos.length > 0
        ? `${mesesSinDatos.length} mes(es) de ${base} no tienen datos y quedaron en cero: ` +
          `complételos a mano, porque un cero es una meta de cero.`
        : "Los doce meses tienen datos."),
  };
}

// =====================================================================
// CARGAR DESDE EXCEL (§4)
// =====================================================================

export interface ResultadoImportacion {
  lineas: LineaPresupuesto[];
  errores: Array<{ fila: number; texto: string; motivo: string }>;
}

/**
 * Lee el presupuesto de un texto separado por comas o punto y coma, que
 * es lo que sale de «guardar como CSV» en Excel.
 *
 * NO SE LEE UN .XLSX BINARIO, y es una decisión: agregar una biblioteca
 * de Excel al backend para leer cuatro columnas es cargar un formato
 * entero —con sus macros y sus hojas— para un trámite que el propio
 * Excel resuelve con «Guardar como CSV». La pantalla lo explica en una
 * línea y trae la plantilla.
 *
 * SE ACEPTAN LOS DOS SEPARADORES porque el Excel en español usa punto y
 * coma, y el usuario no tiene por qué saber eso.
 *
 * NADA SE GUARDA SI ALGO FALLA: devuelve las filas buenas y los errores
 * con su número de fila, y quien importa decide. Importar «las que se
 * pudieron» deja un presupuesto a medias que parece completo.
 */
export function leerCsvDePresupuesto(
  texto: string,
  codigosValidos: string[]
): ResultadoImportacion {
  const lineas: LineaPresupuesto[] = [];
  const errores: ResultadoImportacion["errores"] = [];
  const filas = texto.split(/\r?\n/).filter((f) => f.trim().length > 0);
  const validos = new Set(codigosValidos);

  filas.forEach((fila, i) => {
    const sep = fila.includes(";") ? ";" : ",";
    const campos = fila.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    // El encabezado se saltea si la primera celda no es un número.
    if (i === 0 && !/^\d+$/.test(campos[0])) return;
    if (campos.length < 4) {
      errores.push({ fila: i + 1, texto: fila, motivo: "la fila no tiene cuatro columnas" });
      return;
    }
    const [mesTxt, lineaTxt, tipoTxt, montoTxt] = campos;
    const mes = Number(mesTxt);
    if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
      errores.push({ fila: i + 1, texto: fila, motivo: `«${mesTxt}» no es un mes del 1 al 12` });
      return;
    }
    const linea = lineaTxt === "" || lineaTxt.toLowerCase() === "general" ? null : lineaTxt;
    if (linea !== null && !validos.has(linea)) {
      errores.push({
        fila: i + 1,
        texto: fila,
        motivo: `la línea «${linea}» no existe (use el código, o «general» para toda la clínica)`,
      });
      return;
    }
    const tipo = tipoTxt.toLowerCase();
    if (tipo !== "ingreso" && tipo !== "gasto") {
      errores.push({ fila: i + 1, texto: fila, motivo: `«${tipoTxt}» no es «ingreso» ni «gasto»` });
      return;
    }
    // Se limpian separadores de miles y el símbolo de colones: el número
    // que Excel escribe es «₡1.234.567,89», y rechazarlo por eso sería
    // pedirle al usuario que pelee con el formato.
    const monto = Number(
      montoTxt
        .replace(/[₡$\s]/g, "")
        .replace(/\.(?=\d{3}(\D|$))/g, "")
        .replace(",", ".")
    );
    if (!Number.isFinite(monto) || monto < 0) {
      errores.push({ fila: i + 1, texto: fila, motivo: `«${montoTxt}» no es un monto válido` });
      return;
    }
    lineas.push({ mes, linea, tipo: tipo as "ingreso" | "gasto", monto });
  });

  return { lineas, errores };
}

// =====================================================================
// SEGUIMIENTO: PRESUPUESTO, REAL Y DIFERENCIA (§4)
// =====================================================================

export interface FilaSeguimiento {
  mes: number;
  linea: string | null;
  nombre: string;
  tipo: "ingreso" | "gasto";
  presupuesto: number;
  real: number;
  diferencia: number;
  diferenciaPct: number | null;
  semaforo: Semaforo;
}

export interface Seguimiento {
  anio: number;
  presupuestoId: string | null;
  presupuestoNombre: string | null;
  filas: FilaSeguimiento[];
  resumenPorMes: Array<{
    mes: number;
    ingresoPresupuestado: number;
    ingresoReal: number;
    gastoPresupuestado: number;
    gastoReal: number;
    semaforo: Semaforo;
  }>;
  cortes: { ingresoAmbar: number; ingresoRojo: number; gastoAmbar: number; gastoRojo: number };
  salvedades: string[];
}

export function semaforoDe(
  tipo: "ingreso" | "gasto",
  presupuesto: number,
  real: number
): Semaforo {
  if (presupuesto <= 0) return "sin_meta";
  const r = real / presupuesto;
  if (tipo === "ingreso") {
    if (r < INGRESO_ROJO) return "rojo";
    if (r < INGRESO_AMBAR) return "ambar";
    return "verde";
  }
  if (r > GASTO_ROJO) return "rojo";
  if (r > GASTO_AMBAR) return "ambar";
  return "verde";
}

export async function seguimiento(
  db: PoolClient,
  tenantId: string,
  anio: number,
  presupuestoId?: string | null
): Promise<Seguimiento> {
  const p = await db.query<{ id: string; nombre: string }>(
    presupuestoId
      ? `SELECT id, nombre FROM fin_presupuestos WHERE id = $2 AND tenant_id = $1`
      : `SELECT id, nombre FROM fin_presupuestos WHERE tenant_id = $1 AND anio = $2::int AND vigente`,
    presupuestoId ? [tenantId, presupuestoId] : [tenantId, anio]
  );
  const meta = new Map<string, number>();
  let id: string | null = null;
  let nombre: string | null = null;
  if (p.rowCount && p.rows[0]) {
    id = p.rows[0].id;
    nombre = p.rows[0].nombre;
    for (const l of await lineasDelPresupuesto(db, tenantId, id)) {
      meta.set(`${l.mes}|${l.linea ?? ""}|${l.tipo}`, l.monto);
    }
  }

  const tc = await tipoCambioDelDia(db, tenantId, "USD");
  const realIngresos = await db.query<{ mes: number; linea: string | null; total: string }>(
    `SELECT EXTRACT(MONTH FROM c.creado_en)::int AS mes, ${LINEA_DEL_CARGO} AS linea,
            sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0))
              ::numeric(14,2)::text AS total
       FROM vta_cargos c
       ${JOIN_LINEA_DEL_CARGO}
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND EXTRACT(YEAR FROM c.creado_en)::int = $2
      GROUP BY 1, 2`,
    [tenantId, anio]
  );
  const realGastos = await db.query<{ mes: number; linea: string | null; total: string }>(
    `SELECT EXTRACT(MONTH FROM g.fecha)::int AS mes, g.linea_negocio AS linea,
            sum(g.monto * CASE WHEN g.moneda = 'USD' THEN $3::numeric ELSE 1 END)
              ::numeric(14,2)::text AS total
       FROM fin_gastos g
      WHERE g.tenant_id = $1 AND g.estado = 'real'
        AND EXTRACT(YEAR FROM g.fecha)::int = $2
      GROUP BY 1, 2`,
    [tenantId, anio, tc]
  );
  const real = new Map<string, number>();
  for (const f of realIngresos.rows) {
    real.set(`${f.mes}|${f.linea ?? ""}|ingreso`, Number(f.total));
  }
  for (const f of realGastos.rows) {
    real.set(`${f.mes}|${f.linea ?? ""}|gasto`, Number(f.total));
  }

  const nombres = new Map(
    (
      await db.query<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM lineas_negocio`)
    ).rows.map((f) => [f.codigo, f.nombre])
  );

  const claves = new Set([...meta.keys(), ...real.keys()]);
  const filas: FilaSeguimiento[] = [...claves]
    .map((clave) => {
      const [mesTxt, lineaTxt, tipo] = clave.split("|");
      const presupuesto = meta.get(clave) ?? 0;
      const valor = real.get(clave) ?? 0;
      return {
        mes: Number(mesTxt),
        linea: lineaTxt === "" ? null : lineaTxt,
        nombre: lineaTxt === "" ? "Toda la clínica" : (nombres.get(lineaTxt) ?? lineaTxt),
        tipo: tipo as "ingreso" | "gasto",
        presupuesto,
        real: valor,
        diferencia: Math.round((valor - presupuesto) * 100) / 100,
        diferenciaPct:
          presupuesto > 0 ? Math.round(((valor - presupuesto) / presupuesto) * 1000) / 10 : null,
        semaforo: semaforoDe(tipo as "ingreso" | "gasto", presupuesto, valor),
      };
    })
    .sort((a, b) => a.mes - b.mes || a.tipo.localeCompare(b.tipo) || a.nombre.localeCompare(b.nombre));

  const resumenPorMes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((mes) => {
    const delMes = filas.filter((f) => f.mes === mes);
    const ip = suma(delMes.filter((f) => f.tipo === "ingreso").map((f) => f.presupuesto));
    const ir = suma(delMes.filter((f) => f.tipo === "ingreso").map((f) => f.real));
    const gp = suma(delMes.filter((f) => f.tipo === "gasto").map((f) => f.presupuesto));
    const gr = suma(delMes.filter((f) => f.tipo === "gasto").map((f) => f.real));
    // EL COLOR DEL MES ES EL PEOR DE LOS DOS, no el promedio: un mes que
    // vendió la meta y gastó el doble no es un mes verde.
    const si = semaforoDe("ingreso", ip, ir);
    const sg = semaforoDe("gasto", gp, gr);
    const orden: Semaforo[] = ["rojo", "ambar", "verde", "sin_meta"];
    const peor = orden.find((o) => si === o || sg === o) ?? "sin_meta";
    return {
      mes,
      ingresoPresupuestado: ip,
      ingresoReal: ir,
      gastoPresupuestado: gp,
      gastoReal: gr,
      semaforo: peor,
    };
  });

  const salvedades = [
    "El real de los ingresos sale de los cargos del período (la misma definición del margen), no de " +
      "los comprobantes: es lo comparable con una meta por línea de negocio.",
    "Un mes sin meta cargada aparece como «sin meta», no como meta cumplida.",
  ];
  if (id === null) {
    salvedades.push(
      `No hay ningún presupuesto vigente para ${anio}: la columna de la meta está en cero y el ` +
        `semáforo no puede decir nada.`
    );
  }

  return {
    anio,
    presupuestoId: id,
    presupuestoNombre: nombre,
    filas,
    resumenPorMes,
    cortes: {
      ingresoAmbar: INGRESO_AMBAR,
      ingresoRojo: INGRESO_ROJO,
      gastoAmbar: GASTO_AMBAR,
      gastoRojo: GASTO_ROJO,
    },
    salvedades,
  };
}

function suma(xs: number[]): number {
  return Math.round(xs.reduce((s, v) => s + v, 0) * 100) / 100;
}

/** Para el 16b y la pantalla: las desviaciones que valen una pregunta. */
export async function desviacionesRelevantes(
  db: PoolClient,
  tenantId: string,
  anio: number,
  mes?: number
): Promise<FilaSeguimiento[]> {
  // Se reusa `seguimiento` entero en vez de consultar el real otra vez:
  // una segunda consulta sería una segunda definición del mismo número.
  const s = await seguimiento(db, tenantId, anio);
  return s.filas
    .filter((f) => (mes ? f.mes === mes : true))
    .filter((f) => f.semaforo === "rojo" || f.semaforo === "ambar")
    .sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia));
}
