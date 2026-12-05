import { PoolClient } from "pg";
import { politicaBooleana, politicaNumero } from "../clinica/politicas";
import {
  esperadoDeSesion,
  LineaDeclarada,
  LineaEsperada,
  tipoDeCambioDelDia,
} from "./caja";
import { LineaLoteDatafono, registrarLoteDatafono } from "./comisionesTarjeta";

// ---------------------------------------------------------------------
// EL ARQUEO CIEGO (punto 24, §1)
//
// Quien cuenta la caja **no ve cuánto debería haber** hasta que confirma
// su conteo. Recién entonces el sistema le muestra el esperado, la
// diferencia y le pide el motivo.
//
// POR QUÉ ESTO ES UN MÓDULO APARTE y no un `if` dentro de `cerrarSesion`:
// son DOS momentos distintos en el tiempo —contar y cerrar—, y entre uno
// y otro la persona ve un número que antes no veía. Lo que hace que el
// conteo sea una medición y no una copia es que **lo declarado queda
// sellado antes de ver el esperado**; eso necesita su propia escritura,
// su propia marca de tiempo y su propia guarda.
//
// APAGADO POR OMISIÓN (política `arqueo.ciego`). Medido el 2026-12-05:
// Medicavet tiene `ventas` habilitado, así que encender esto para todos
// cambiaría el cierre de una caja que opera hoy sin que nadie lo haya
// decidido.
// ---------------------------------------------------------------------

export class ArqueoNoDisponible extends Error {
  constructor(
    mensaje: string,
    readonly motivo:
      | "no_existe"
      | "cerrada"
      | "ya_confirmado"
      | "sin_confirmar"
      | "declarado_cambiado"
  ) {
    super(mensaje);
  }
}

export interface QueContar {
  /** Si la clínica cuenta a ciegas. */
  ciego: boolean;
  /** Ya se confirmó el conteo: desde acá el esperado se puede mostrar. */
  conteoConfirmado: boolean;
  confirmadoEn: string | null;
  /**
   * Los medios y monedas que hay que contar, SIN el esperado.
   *
   * Sale de los mismos medios que `esperadoDeSesion`, pero con el monto
   * quitado: la pantalla necesita saber QUÉ contar —efectivo en colones,
   * tarjeta, SINPE, dólares— sin saber cuánto.
   */
  aContar: Array<{ medio: string; moneda: string }>;
}

/** Qué hay que contar en esta sesión, sin decir cuánto. */
export async function queContar(
  db: PoolClient,
  tenantId: string,
  sesionId: string
): Promise<QueContar> {
  const s = await db.query<{
    estado: string;
    conteo_confirmado_en: string | null;
  }>(
    `SELECT estado, conteo_confirmado_en::text FROM vta_sesiones_caja WHERE id = $1`,
    [sesionId]
  );
  if (!s.rows[0]) throw new ArqueoNoDisponible("No existe esa sesión.", "no_existe");

  const ciego = await politicaBooleana(db, tenantId, "arqueo.ciego");
  const esperado = await esperadoDeSesion(db, sesionId);
  return {
    ciego,
    conteoConfirmado: s.rows[0].conteo_confirmado_en !== null,
    confirmadoEn: s.rows[0].conteo_confirmado_en,
    aContar: esperado.map((e) => ({ medio: e.medio, moneda: e.moneda })),
  };
}

/**
 * ¿Hay que esconderle el esperado a la pantalla?
 *
 * Sí cuando la clínica cuenta a ciegas, la sesión está abierta y el
 * conteo todavía no se confirmó. Una sesión ya cerrada muestra todo: el
 * reporte del cierre tiene que poder leerse.
 */
export async function hayQueEsconderElEsperado(
  db: PoolClient,
  tenantId: string,
  sesion: { estado: string; conteo_confirmado_en: string | Date | null }
): Promise<boolean> {
  if (sesion.estado !== "abierta") return false;
  if (sesion.conteo_confirmado_en !== null) return false;
  return politicaBooleana(db, tenantId, "arqueo.ciego");
}

export interface ComparacionDelConteo {
  lineas: Array<
    LineaEsperada & {
      declarado: number;
      diferencia: number;
      contadoPorDenominacion: boolean;
      contadoPorLote: boolean;
    }
  >;
  diferenciaTotalCrc: number;
  umbral: number;
  /** La diferencia pasa el umbral: el cierre va a pedir aprobación. */
  pasaElUmbral: boolean;
  /** Las líneas con diferencia necesitan su motivo antes de cerrar. */
  pideMotivo: boolean;
}

/**
 * Confirma el conteo y DEVUELVE la comparación.
 *
 * Es el único momento en que el esperado aparece. Lo declarado queda
 * escrito con su hora antes de que la persona lo vea, y `cerrarSesion`
 * comprueba después que no cambió.
 */
export async function confirmarConteo(
  db: PoolClient,
  tenantId: string,
  sesionId: string,
  datos: {
    lineas: LineaDeclarada[];
    denominaciones?: Array<{ moneda: string; valor: number; cantidad: number }>;
    loteDatafono?: LineaLoteDatafono[];
    personaId?: string;
  }
): Promise<ComparacionDelConteo> {
  const s = await db.query<{ estado: string; conteo_confirmado_en: string | null }>(
    `SELECT estado, conteo_confirmado_en::text FROM vta_sesiones_caja WHERE id = $1 FOR UPDATE`,
    [sesionId]
  );
  if (!s.rows[0]) throw new ArqueoNoDisponible("No existe esa sesión.", "no_existe");
  if (s.rows[0].estado !== "abierta") {
    throw new ArqueoNoDisponible("Esa sesión ya está cerrada.", "cerrada");
  }
  if (s.rows[0].conteo_confirmado_en !== null) {
    throw new ArqueoNoDisponible(
      "El conteo de esta sesión ya se confirmó. Si hay que contar otra vez, un administrador tiene que reabrirlo.",
      "ya_confirmado"
    );
  }

  const esperadas = await esperadoDeSesion(db, sesionId);

  // EL CONTEO POR DENOMINACIÓN MANDA, igual que en el cierre: contar los
  // billetes y además escribir el total serían dos fuentes del mismo
  // número.
  const porDenominacion = new Map<string, number>();
  for (const d of datos.denominaciones ?? []) {
    const valor = Number(d.valor);
    const cantidad = Number(d.cantidad);
    if (!Number.isFinite(valor) || valor <= 0) {
      throw new Error(`Una denominación de ${d.valor} no es un valor de billete o moneda.`);
    }
    if (!Number.isInteger(cantidad) || cantidad < 0) {
      throw new Error(`La cantidad de la denominación ${valor} tiene que ser un entero ≥ 0.`);
    }
    porDenominacion.set(d.moneda, (porDenominacion.get(d.moneda) ?? 0) + valor * cantidad);
  }

  const porLote = new Map<string, number>();
  if (datos.loteDatafono && datos.loteDatafono.length > 0) {
    await registrarLoteDatafono(db, tenantId, sesionId, datos.loteDatafono);
    for (const l of datos.loteDatafono) {
      const moneda = (l.moneda ?? "CRC").toUpperCase();
      porLote.set(moneda, (porLote.get(moneda) ?? 0) + Number(l.monto));
    }
  }

  const lineas = esperadas.map((e) => {
    const d = datos.lineas.find((x) => x.medio === e.medio && x.moneda === e.moneda);
    const deDenominacion = e.medio === "efectivo" ? porDenominacion.get(e.moneda) : undefined;
    const delLote = e.medio === "tarjeta" ? porLote.get(e.moneda) : undefined;
    const aparte = deDenominacion ?? delLote;
    const declarado =
      aparte !== undefined
        ? Math.round(aparte * 100) / 100
        : d
          ? Number(d.declarado)
          : 0;
    return {
      ...e,
      declarado,
      contadoPorDenominacion: deDenominacion !== undefined,
      contadoPorLote: delLote !== undefined,
      diferencia: Math.round((declarado - e.esperado) * 100) / 100,
    };
  });

  // Se escribe ANTES de devolver la comparación: en el instante en que
  // la persona ve el esperado, lo declarado ya está sellado.
  for (const l of lineas) {
    await db.query(
      `INSERT INTO vta_arqueo_lineas (tenant_id, sesion_id, medio, moneda, esperado, declarado,
                                      declarado_en)
       VALUES ($1,$2,$3,$4,$5,$6, now())
       ON CONFLICT (sesion_id, medio, moneda) DO UPDATE SET
         esperado = EXCLUDED.esperado, declarado = EXCLUDED.declarado,
         declarado_en = EXCLUDED.declarado_en`,
      [tenantId, sesionId, l.medio, l.moneda, l.esperado, l.declarado]
    );
  }
  for (const d of datos.denominaciones ?? []) {
    await db.query(
      `INSERT INTO vta_arqueo_denominaciones (tenant_id, sesion_id, moneda, valor, cantidad)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (sesion_id, moneda, valor) DO UPDATE SET cantidad = EXCLUDED.cantidad`,
      [tenantId, sesionId, d.moneda, d.valor, d.cantidad]
    );
  }
  await db.query(
    `UPDATE vta_sesiones_caja
        SET conteo_confirmado_en = now(), conteo_confirmado_por = $2
      WHERE id = $1`,
    [sesionId, datos.personaId ?? null]
  );

  const umbral = await politicaNumero(db, tenantId, "arqueo.umbral_diferencia").catch(() => 2000);
  const tc = await tipoDeCambioDelDia(db, tenantId, "USD").catch(() => 1);
  const diferenciaTotalCrc =
    Math.round(
      lineas.reduce((a, l) => a + Math.abs(l.diferencia) * (l.moneda === "USD" ? tc : 1), 0) * 100
    ) / 100;

  return {
    lineas,
    diferenciaTotalCrc,
    umbral,
    pasaElUmbral: diferenciaTotalCrc > umbral,
    pideMotivo: lineas.some((l) => l.diferencia !== 0),
  };
}

/**
 * Lo que se confirmó, para que el cierre lo use y lo compruebe.
 *
 * `null` si no hay conteo confirmado.
 */
export async function conteoConfirmado(
  db: PoolClient,
  sesionId: string
): Promise<Array<{ medio: string; moneda: string; declarado: number }> | null> {
  const s = await db.query<{ confirmado: boolean }>(
    `SELECT conteo_confirmado_en IS NOT NULL AS confirmado
       FROM vta_sesiones_caja WHERE id = $1`,
    [sesionId]
  );
  if (!s.rows[0]?.confirmado) return null;
  const r = await db.query<{ medio: string; moneda: string; declarado: string }>(
    `SELECT medio, moneda, declarado::text FROM vta_arqueo_lineas WHERE sesion_id = $1`,
    [sesionId]
  );
  return r.rows.map((f) => ({
    medio: f.medio,
    moneda: f.moneda,
    declarado: Number(f.declarado),
  }));
}

/**
 * Permite contar otra vez: borra el sello del conteo.
 *
 * Es de un administrador —el permiso lo exige la ruta— y queda en la
 * bitácora. Existe porque la alternativa, cuando alguien se equivoca al
 * contar, sería cerrar la caja con un número que sabe que está mal.
 */
export async function reabrirConteo(
  db: PoolClient,
  tenantId: string,
  sesionId: string
): Promise<void> {
  const r = await db.query(
    `UPDATE vta_sesiones_caja
        SET conteo_confirmado_en = NULL, conteo_confirmado_por = NULL
      WHERE id = $1 AND tenant_id = $2 AND estado = 'abierta'`,
    [sesionId, tenantId]
  );
  if (r.rowCount === 0) {
    throw new ArqueoNoDisponible(
      "Esa sesión no existe o ya está cerrada: un cierre no se reabre desde acá.",
      "cerrada"
    );
  }
  await db.query(`DELETE FROM vta_arqueo_lineas WHERE sesion_id = $1`, [sesionId]);
  await db.query(`DELETE FROM vta_arqueo_denominaciones WHERE sesion_id = $1`, [sesionId]);
}
