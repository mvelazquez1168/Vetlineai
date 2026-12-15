import { PoolClient } from "pg";
import { Periodo } from "./diccionario";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO } from "../finanzas/lineaDelCargo";

// ---------------------------------------------------------------------
// ANÁLISIS Y CORRELACIONES — prompt 13.
//
// Los dashboards del 12 dicen CUÁNTO vende cada línea. Esto responde
// CÓMO SE RELACIONAN: ¿los clientes de grooming compran productos?,
// ¿después de una consulta el cliente gasta más en farmacia?
//
// ---------------------------------------------------------------------
// LA REGLA QUE MANDA SOBRE TODO LO DEMÁS
//
// Una sola clínica tiene pocos datos. **Un número sin su tamaño de
// muestra, o una correlación presentada como causa, es peor que no
// mostrar nada**, porque alguien va a tomar una decisión con él.
//
// Eso no es un cartel en la pantalla: es cómo está escrito este archivo.
//
//   · todo resultado viaja con su `n` y su intervalo de confianza;
//   · por debajo del mínimo configurable NO SE DEVUELVE EL NÚMERO. Se
//     devuelve `datosInsuficientes` con cuánto falta. Si el número
//     viajara y la pantalla decidiera si mostrarlo, alguna pantalla lo
//     mostraría;
//   · la fuerza de la evidencia se dice en palabras, con el criterio
//     escrito acá y no en la cabeza de quien lee;
//   · nada de esto lo calcula un modelo de IA. Son consultas y
//     aritmética, reproducibles, con su método guardado.
//
// NINGÚN CÁLCULO DE INGRESOS SE REESCRIBE. La base lee `vta_cargos` con
// las mismas exclusiones que el diccionario del 12 —anulados fuera, sin
// IVA— y de ahí no se sale. Lo que no está en el diccionario se agrega
// al diccionario, no acá.
// ---------------------------------------------------------------------

/** El mínimo para mostrar un número, con su origen. */
export interface MinimosAnalisis {
  clientes: number;
  semanas: number;
  /** `politica` si la clínica lo configuró; `omision` si es el default. */
  origen: "politica" | "omision";
}

/**
 * Los mínimos de la clínica.
 *
 * SALEN DEL CATÁLOGO DE POLÍTICAS del 04 (`politicas` declara el default
 * y `tenant_politicas` el valor elegido). No hay un default escrito acá:
 * si estuviera, el día que alguien cambie el del catálogo habría dos
 * verdades. Lo único que este código asume es que la política existe
 * —la crea la migración 182—, y si no existiera devuelve el valor más
 * conservador del prompt antes que ninguno.
 */
export async function minimos(db: PoolClient, tenantId: string): Promise<MinimosAnalisis> {
  const r = await db.query<{ clave: string; valor: string; propio: boolean }>(
    `SELECT p.clave,
            COALESCE(tp.valor, p.valor_por_omision) AS valor,
            tp.valor IS NOT NULL AS propio
       FROM politicas p
       LEFT JOIN tenant_politicas tp
              ON tp.clave = p.clave AND tp.tenant_id = $1
      WHERE p.clave IN ('analisis.min_clientes', 'analisis.min_semanas')`,
    [tenantId]
  );
  const porClave = new Map(r.rows.map((f) => [f.clave, f]));
  const clientes = Number(porClave.get("analisis.min_clientes")?.valor ?? 30);
  const semanas = Number(porClave.get("analisis.min_semanas")?.valor ?? 12);
  return {
    clientes: Number.isFinite(clientes) ? clientes : 30,
    semanas: Number.isFinite(semanas) ? semanas : 12,
    origen: r.rows.some((f) => f.propio) ? "politica" : "omision",
  };
}

// ---------------------------------------------------------------------
// §1 — LA BASE: USO DE LÍNEAS POR CLIENTE
// ---------------------------------------------------------------------

/**
 * Recalcula la base de uso por cliente, línea y día.
 *
 * SE MATERIALIZA porque la afinidad cruza cada par de líneas contra cada
 * cliente —con 10 líneas son 90 pares— y porque el prompt pide que cada
 * resultado muestre su fecha de cálculo, que una vista no puede tener.
 *
 * EL CLIENTE ES EL CANÓNICO. La cadena de `unificado_hacia_id` se
 * resuelve con un CTE recursivo: una fusión puede encadenarse (A→B→C) y
 * seguir un solo salto dejaría a A contando aparte de C.
 *
 * LAS VENTAS SIN CLIENTE no entran y se cuentan aparte. Un análisis que
 * ignora en silencio el mostrador anónimo informa de menos sin avisar.
 */
export async function recalcularBase(
  db: PoolClient,
  tenantId: string
): Promise<{ clientes: number; cargos: number; anonimos: number; anonimosMonto: number }> {
  await db.query(`DELETE FROM analisis_uso_linea WHERE tenant_id = $1`, [tenantId]);

  await db.query(
    // LA CADENA SE SIGUE HASTA EL FINAL, Y EL FINAL ES EL QUE NO
    // APUNTA A NADIE.
    //
    // La primera versión de esto resolvía la cadena con
    // `max(destino::text)` por cliente, y era un defecto NO
    // DETERMINISTA: con una fusión encadenada (2→1→0) el cliente 2
    // tiene dos destinos en la recursión —el 1 y el 0— y `max` elige
    // el UUID textualmente mayor, que puede ser cualquiera de los dos.
    // La misma base daba 58 o 59 clientes según qué UUID hubiera
    // salido del `gen_random_uuid()`. Lo encontró el verificador,
    // fallando una corrida y pasando la siguiente.
    //
    // Ahora se filtra por el terminal: el único de la cadena que no
    // apunta a nadie. Hay exactamente uno, así que no hay nada que
    // elegir.
    `WITH RECURSIVE canonico(id, destino) AS (
       SELECT p.id, COALESCE(p.unificado_hacia_id, p.id)
         FROM propietarios p WHERE p.tenant_id = $1
       UNION
       SELECT c.id, COALESCE(p.unificado_hacia_id, p.id)
         FROM canonico c
         JOIN propietarios p ON p.id = c.destino
        WHERE p.unificado_hacia_id IS NOT NULL
     ),
     final AS (
       SELECT c.id, c.destino
         FROM canonico c
         JOIN propietarios terminal ON terminal.id = c.destino
        WHERE terminal.unificado_hacia_id IS NULL
     ),
     cargos AS (
       SELECT
         -- El cliente del cargo: el dueño del paciente, y si no hay
         -- paciente —mostrador—, el de la cuenta.
         COALESCE(pac.propietario_id, cu.propietario_id) AS cliente_bruto,
         ${LINEA_DEL_CARGO} AS linea,
         c.creado_en::date AS dia,
         (c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0) AS monto
         FROM vta_cargos c
         LEFT JOIN pacientes pac ON pac.id = c.paciente_id
         LEFT JOIN vta_cuentas cu ON cu.id = c.cuenta_id
         ${JOIN_LINEA_DEL_CARGO}
        WHERE c.tenant_id = $1
          -- LAS MISMAS EXCLUSIONES DEL DICCIONARIO: lo anulado no es un
          -- ingreso, y acá tampoco es un uso de la línea.
          AND c.anulado_en IS NULL
     )
     INSERT INTO analisis_uso_linea (tenant_id, cliente_id, linea, dia, monto, cargos)
     SELECT $1, f.destino, g.linea, g.dia, sum(g.monto), count(*)
       FROM cargos g
       JOIN final f ON f.id = g.cliente_bruto
      WHERE g.cliente_bruto IS NOT NULL
      GROUP BY f.destino, g.linea, g.dia`,
    [tenantId]
  );

  const anonimos = await db.query<{ n: string; monto: string }>(
    `SELECT count(*)::text AS n,
            COALESCE(sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)), 0)
              ::numeric(14,2)::text AS monto
       FROM vta_cargos c
       LEFT JOIN pacientes pac ON pac.id = c.paciente_id
       LEFT JOIN vta_cuentas cu ON cu.id = c.cuenta_id
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
        AND COALESCE(pac.propietario_id, cu.propietario_id) IS NULL`,
    [tenantId]
  );

  const resumen = await db.query<{
    clientes: string;
    cargos: string;
    hasta: string | null;
  }>(
    `SELECT count(DISTINCT cliente_id)::text AS clientes,
            COALESCE(sum(cargos), 0)::text AS cargos,
            max(dia)::text AS hasta
       FROM analisis_uso_linea WHERE tenant_id = $1`,
    [tenantId]
  );

  await db.query(
    `INSERT INTO analisis_calculos
       (tenant_id, calculado_en, hasta_dia, clientes, cargos, anonimos_cargos, anonimos_monto)
     VALUES ($1, now(), $2::date, $3, $4, $5, $6)
     ON CONFLICT (tenant_id) DO UPDATE
       SET calculado_en = now(), hasta_dia = EXCLUDED.hasta_dia,
           clientes = EXCLUDED.clientes, cargos = EXCLUDED.cargos,
           anonimos_cargos = EXCLUDED.anonimos_cargos,
           anonimos_monto = EXCLUDED.anonimos_monto`,
    [
      tenantId,
      resumen.rows[0].hasta,
      Number(resumen.rows[0].clientes),
      Number(resumen.rows[0].cargos),
      Number(anonimos.rows[0].n),
      Number(anonimos.rows[0].monto),
    ]
  );

  return {
    clientes: Number(resumen.rows[0].clientes),
    cargos: Number(resumen.rows[0].cargos),
    anonimos: Number(anonimos.rows[0].n),
    anonimosMonto: Number(anonimos.rows[0].monto),
  };
}

/** Cuándo se calculó y qué quedó afuera. */
export async function estadoDelCalculo(
  db: PoolClient,
  tenantId: string
): Promise<{
  calculadoEn: string | null;
  hastaDia: string | null;
  clientes: number;
  cargos: number;
  anonimosCargos: number;
  anonimosMonto: number;
} | null> {
  const r = await db.query<{
    calculado_en: string;
    hasta_dia: string | null;
    clientes: number;
    cargos: number;
    anonimos_cargos: number;
    anonimos_monto: string;
  }>(
    `SELECT calculado_en::text, hasta_dia::text, clientes, cargos,
            anonimos_cargos, anonimos_monto::text
       FROM analisis_calculos WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    calculadoEn: f.calculado_en,
    hastaDia: f.hasta_dia,
    clientes: f.clientes,
    cargos: f.cargos,
    anonimosCargos: f.anonimos_cargos,
    anonimosMonto: Number(f.anonimos_monto),
  };
}

// ---------------------------------------------------------------------
// ESTADÍSTICA, EN UN SOLO LUGAR
// ---------------------------------------------------------------------

/**
 * Intervalo de Wilson para una proporción.
 *
 * WILSON Y NO LA NORMAL SIMPLE (`p ± 1.96·√(p(1-p)/n)`), que es la que
 * sale en los tutoriales: con n chico o con p cerca de 0 o de 1 —los dos
 * casos de una clínica sola— la normal devuelve intervalos que se salen
 * de [0,1] y afirma cosas como «entre -8 % y 23 %». Wilson no se sale, y
 * con n grande da lo mismo.
 */
export function wilson(exitos: number, n: number, z = 1.96): { bajo: number; alto: number } {
  if (n === 0) return { bajo: 0, alto: 0 };
  const p = exitos / n;
  const d = 1 + (z * z) / n;
  const centro = (p + (z * z) / (2 * n)) / d;
  const margen = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return {
    bajo: Math.max(0, centro - margen),
    alto: Math.min(1, centro + margen),
  };
}

export type FuerzaEvidencia = "insuficiente" | "debil" | "moderada" | "fuerte";

/**
 * La fuerza de la evidencia, en palabras.
 *
 * EL CRITERIO, escrito acá y no en la cabeza de quien lee:
 *
 *   · `insuficiente`: n por debajo del mínimo de la clínica. No se dice
 *     nada más, porque no hay nada que decir;
 *   · `fuerte`: el intervalo NO contiene el valor nulo y es angosto
 *     —menos de 10 puntos de ancho—. Las dos cosas: un intervalo que no
 *     cruza el nulo pero va de 2 % a 60 % no es evidencia fuerte de
 *     nada;
 *   · `moderada`: no contiene el nulo, pero es ancho;
 *   · `debil`: contiene el valor nulo. Podría no haber ninguna
 *     diferencia.
 *
 * `nulo` es el valor que significa «no pasa nada»: 1 para un lift, 0
 * para una diferencia de gasto.
 */
export function fuerza(
  n: number,
  minimo: number,
  ic: { bajo: number; alto: number },
  nulo: number,
  anchoAngosto: number
): FuerzaEvidencia {
  if (n < minimo) return "insuficiente";
  const contieneNulo = ic.bajo <= nulo && ic.alto >= nulo;
  if (contieneNulo) return "debil";
  return ic.alto - ic.bajo <= anchoAngosto ? "fuerte" : "moderada";
}

// ---------------------------------------------------------------------
// §2 — AFINIDAD POR CLIENTE
// ---------------------------------------------------------------------

export interface CeldaAfinidad {
  origen: string;
  destino: string;
  /** Clientes que usaron el origen en el período. */
  nOrigen: number;
  /** De esos, cuántos usaron también el destino. */
  nAmbas: number;
  /** nAmbas / nOrigen. `null` si no hay muestra suficiente. */
  adhesion: number | null;
  /** Adhesión ÷ base. 1 = «igual que cualquiera». `null` si no hay muestra. */
  lift: number | null;
  /** Qué porcentaje de TODOS los clientes activos usó el destino. */
  base: number;
  ic: { bajo: number; alto: number } | null;
  evidencia: FuerzaEvidencia;
  /** Qué falta para poder mostrarlo, cuando no se puede. */
  datosInsuficientes: { faltan: number; minimo: number } | null;
  /** La misma cifra, en una frase. */
  lectura: string;
}

export interface MatrizAfinidad {
  lineas: string[];
  celdas: CeldaAfinidad[];
  /** Clientes con al menos un cargo en el período. */
  clientesActivos: number;
  minimos: MinimosAnalisis;
  calculo: Awaited<ReturnType<typeof estadoDelCalculo>>;
}

/**
 * La matriz de afinidad entre líneas.
 *
 * ASIMÉTRICA A PROPÓSITO: «de los de grooming, cuántos compran
 * productos» no es «de los que compran productos, cuántos se hacen
 * grooming». Con 8 líneas eso son 56 celdas y las dos direcciones se
 * muestran, porque la decisión que habilitan es distinta.
 *
 * EL LIFT ES LO QUE IMPORTA, no la adhesión. Que el 40 % de los clientes
 * de grooming compre productos no dice nada por sí solo: si el 40 % de
 * TODOS los clientes compra productos, grooming no arrastra nada. El
 * lift es ese cociente, y 1 significa «igual que cualquiera».
 */
export async function matrizDeAfinidad(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<MatrizAfinidad> {
  const min = await minimos(db, tenantId);
  const calculo = await estadoDelCalculo(db, tenantId);

  // Los clientes por línea, en el período. Una sola consulta: traer los
  // pares cliente/línea y cruzarlos en memoria es más simple que 56
  // consultas, y el conjunto es chico (un cliente usa pocas líneas).
  const r = await db.query<{ cliente_id: string; linea: string }>(
    `SELECT DISTINCT cliente_id, linea
       FROM analisis_uso_linea
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );

  const porLinea = new Map<string, Set<string>>();
  const clientes = new Set<string>();
  for (const f of r.rows) {
    clientes.add(f.cliente_id);
    const s = porLinea.get(f.linea) ?? new Set<string>();
    s.add(f.cliente_id);
    porLinea.set(f.linea, s);
  }

  const lineas = [...porLinea.keys()].sort();
  const clientesActivos = clientes.size;
  const celdas: CeldaAfinidad[] = [];

  for (const origen of lineas) {
    const deOrigen = porLinea.get(origen)!;
    for (const destino of lineas) {
      if (origen === destino) continue;
      const deDestino = porLinea.get(destino)!;
      const nOrigen = deOrigen.size;
      let nAmbas = 0;
      for (const c of deOrigen) if (deDestino.has(c)) nAmbas++;

      const base = clientesActivos > 0 ? deDestino.size / clientesActivos : 0;

      if (nOrigen < min.clientes) {
        celdas.push({
          origen,
          destino,
          nOrigen,
          nAmbas,
          adhesion: null,
          lift: null,
          base,
          ic: null,
          evidencia: "insuficiente",
          datosInsuficientes: { faltan: min.clientes - nOrigen, minimo: min.clientes },
          lectura:
            `Datos insuficientes: ${nOrigen} cliente(s) usaron ${etiqueta(origen)} en el período ` +
            `y hacen falta ${min.clientes}. Con menos, cualquier porcentaje parece una tendencia.`,
        });
        continue;
      }

      const adhesion = nAmbas / nOrigen;
      const ic = wilson(nAmbas, nOrigen);
      // El lift y su intervalo: se divide el intervalo de la adhesión
      // por la base, que es un número conocido y no una estimación con
      // su propio error. Es una aproximación, y está dicho en el método.
      const lift = base > 0 ? adhesion / base : 0;
      const icLift = base > 0 ? { bajo: ic.bajo / base, alto: ic.alto / base } : { bajo: 0, alto: 0 };

      celdas.push({
        origen,
        destino,
        nOrigen,
        nAmbas,
        adhesion,
        lift,
        base,
        ic,
        // Nulo = 1 para el lift; «angosto» = menos de 0,5 de ancho.
        evidencia: fuerza(nOrigen, min.clientes, icLift, 1, 0.5),
        datosInsuficientes: null,
        lectura:
          `De cada 10 clientes de ${etiqueta(origen)}, ${(adhesion * 10).toFixed(1)} usaron ` +
          `${etiqueta(destino)} en el período. Entre todos los clientes, usan ` +
          `${etiqueta(destino)} ${(base * 10).toFixed(1)} de cada 10.`,
      });
    }
  }

  return { lineas, celdas, clientesActivos, minimos: min, calculo };
}

/** La etiqueta legible de una línea de negocio. */
function etiqueta(linea: string): string {
  const mapa: Record<string, string> = {
    consulta: "consulta",
    cirugia: "cirugía",
    hospitalizacion: "hospitalización",
    laboratorio: "laboratorio",
    imagen: "imagen",
    farmacia: "farmacia",
    pet_shop: "pet shop",
    grooming: "grooming",
    hotel: "hotel",
    vacunacion: "vacunación",
    sin_linea: "sin línea asignada",
  };
  return mapa[linea] ?? linea;
}

/**
 * El drill-down de una celda: los clientes de A que SÍ y los que NUNCA
 * usaron B.
 *
 * LA SEGUNDA LISTA ES LA QUE SIRVE: «el 40 % de los clientes de grooming
 * nunca compró productos: esta es la lista». Lleva lo que hace falta
 * para actuar —última visita, gasto, mascotas y por dónde se le puede
 * escribir—, porque una lista de nombres no es una acción.
 */
export async function clientesDeLaCelda(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  origen: string,
  destino: string,
  cuales: "usaron" | "nunca"
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `WITH deOrigen AS (
       SELECT DISTINCT cliente_id FROM analisis_uso_linea
        WHERE tenant_id = $1 AND linea = $4 AND dia BETWEEN $2::date AND $3::date
     ),
     deDestino AS (
       SELECT DISTINCT cliente_id FROM analisis_uso_linea
        WHERE tenant_id = $1 AND linea = $5 AND dia BETWEEN $2::date AND $3::date
     )
     SELECT pr.id, pr.nombre, pr.telefono, pr.email,
            (SELECT max(dia)::text FROM analisis_uso_linea u
              WHERE u.tenant_id = $1 AND u.cliente_id = pr.id) AS ultima_visita,
            (SELECT COALESCE(sum(monto), 0)::numeric(14,2)::text FROM analisis_uso_linea u
              WHERE u.tenant_id = $1 AND u.cliente_id = pr.id
                AND u.dia BETWEEN $2::date AND $3::date) AS gasto_periodo,
            (SELECT count(*)::int FROM pacientes pa
              WHERE pa.propietario_id = pr.id AND pa.estado = 'activo') AS mascotas
       FROM deOrigen o
       JOIN propietarios pr ON pr.id = o.cliente_id
      WHERE ${cuales === "nunca" ? "NOT EXISTS" : "EXISTS"}
            (SELECT 1 FROM deDestino d WHERE d.cliente_id = o.cliente_id)
      ORDER BY pr.nombre`,
    [tenantId, p.desde, p.hasta, origen, destino]
  );
  return r.rows;
}
