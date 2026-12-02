import { PoolClient } from "pg";
import { SaludDelNegocio, saludDelNegocio } from "./saludNegocio";

// ---------------------------------------------------------------------
// POTENCIAL DE CRECIMIENTO — prompt 16c, §2.
//
// «¿Cuánto más podríamos vender?», palanca por palanca, **calculado por
// el motor y no por el modelo**. El modelo redacta; acá no hay IA.
//
// ---------------------------------------------------------------------
// LA REGLA QUE MÁS IMPORTA: EL TOTAL NO ES LA SUMA
// ---------------------------------------------------------------------
//
// Sumar las palancas es el error clásico de este cálculo, y da números
// ridículos: seis palancas de 10 % cada una «dan» 60 %. No lo dan,
// porque **se pisan**: el cliente que vuelve por el recordatorio
// preventivo es el mismo que mejora la retención y el mismo al que le
// vendés el paquete.
//
// Se combinan como `1 − ∏(1 − pᵢ)` —la probabilidad de que al menos una
// ocurra, que es lo que de verdad se está estimando— y después se
// multiplica por un **factor de traslape** configurable (0,7 por
// omisión). Con seis palancas de 10 %, eso da 46,9 % × 0,7 = 32,8 % en
// vez de 60 %.
//
// ---------------------------------------------------------------------
// DOS HORIZONTES, PORQUE UN RANGO SOLO SE LEE MAL
// ---------------------------------------------------------------------
//
// «Entre 15 % y 25 %» invita a quedarse con el 25 %. Así que el rango
// se presenta como dos escenarios con su plazo: **realista (12-18
// meses)** con el extremo bajo de cada palanca, y **maduro (2-3 años)**
// con el alto. Son la misma cuenta leída con honestidad.
// ---------------------------------------------------------------------

export type ClavePalanca =
  | "retencion"
  | "recuperar_perdidos"
  | "preventivo"
  | "paquetes"
  | "recompra"
  | "campanas";

export interface Supuesto {
  palanca: string;
  bajo: number;
  alto: number;
  nota: string;
  /** La clínica lo cambió: no es el valor de plataforma. */
  propio: boolean;
}

export interface Palanca {
  clave: ClavePalanca;
  nombre: string;
  /** Qué se hace para moverla, en una línea. */
  queHacer: string;
  supuesto: Supuesto;
  /** Cómo se calculó, con los números de esta clínica. */
  comoSeCalcula: string;
  montoBajo: number;
  montoAlto: number;
  pctBajo: number;
  pctAlto: number;
  /** Lo que hace falta para que esta palanca se pueda estimar. */
  faltaDato?: string;
}

export interface PotencialDeCrecimiento {
  ventaBase: number;
  palancas: Palanca[];
  realista: { pct: number; monto: number; horizonte: string };
  maduro: { pct: number; monto: number; horizonte: string };
  factorTraslape: number;
  /** El referente usado, si hay alguno cargado. */
  referenteRetencion: { valor: number; fuente: string; anio: number } | null;
  /** La agenda no da para crecer tanto, si es el caso. */
  avisoDeCapacidad: string | null;
  limites: string[];
  salud: SaludDelNegocio;
}

const NOMBRES: Record<ClavePalanca, { nombre: string; queHacer: string }> = {
  retencion: {
    nombre: "Retención",
    queHacer: "Que el que ya vino vuelva: recordatorios, seguimiento después de la consulta.",
  },
  recuperar_perdidos: {
    nombre: "Recuperar perdidos",
    queHacer: "Llamar o escribir a los que dejaron de venir, con un motivo concreto.",
  },
  preventivo: {
    nombre: "Cumplimiento preventivo",
    queHacer: "Avisar a tiempo de cada vacuna y desparasitación que vence.",
  },
  paquetes: {
    nombre: "Paquetes y planes",
    queHacer: "Vender el plan anual: el cliente paga por adelantado y vuelve porque ya pagó.",
  },
  recompra: {
    nombre: "Recompra",
    queHacer: "Recordar el alimento y el grooming cuando toca, antes de que lo compre en otro lado.",
  },
  campanas: {
    nombre: "Análisis y campañas",
    queHacer: "Campañas al segmento correcto, medidas contra su propia línea de base.",
  },
};

/** Las categorías que cuentan como preventivas y como recurrentes. */
const LINEAS_PREVENTIVAS = ["vacunacion", "laboratorio", "consulta"];
const LINEAS_RECURRENTES = ["pet_shop", "grooming", "hotel"];

export async function supuestosDe(db: PoolClient, tenantId: string): Promise<Map<string, Supuesto>> {
  const r = await db.query<{
    palanca: string;
    bajo: string;
    alto: string;
    nota: string;
    propio: boolean;
  }>(
    `SELECT DISTINCT ON (palanca) palanca, bajo::text, alto::text, nota,
            (tenant_id IS NOT NULL) AS propio
       FROM potencial_supuestos
      WHERE tenant_id IS NULL OR tenant_id = $1
      ORDER BY palanca, (tenant_id IS NOT NULL) DESC`,
    [tenantId]
  );
  return new Map(
    r.rows.map((f) => [
      f.palanca,
      { palanca: f.palanca, bajo: Number(f.bajo), alto: Number(f.alto), nota: f.nota, propio: f.propio },
    ])
  );
}

export async function guardarSupuesto(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { palanca: string; bajo: number; alto: number; nota?: string }
): Promise<void> {
  if (d.alto < d.bajo) throw new Error("El extremo alto no puede ser menor que el bajo.");
  const base = await db.query<{ nota: string }>(
    `SELECT nota FROM potencial_supuestos WHERE tenant_id IS NULL AND palanca = $1`,
    [d.palanca]
  );
  if (base.rowCount === 0) throw new Error(`La palanca «${d.palanca}» no existe.`);
  await db.query(
    `INSERT INTO potencial_supuestos (tenant_id, palanca, bajo, alto, nota, actualizado_por)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (tenant_id, palanca) WHERE tenant_id IS NOT NULL
     DO UPDATE SET bajo = EXCLUDED.bajo, alto = EXCLUDED.alto, nota = EXCLUDED.nota,
                   actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
    [tenantId, d.palanca, d.bajo, d.alto, d.nota ?? base.rows[0].nota, personaId]
  );
}

export async function potencialDeCrecimiento(
  db: PoolClient,
  tenantId: string,
  opciones: { zonaHoraria?: string | null; hoy?: string; salud?: SaludDelNegocio } = {}
): Promise<PotencialDeCrecimiento> {
  const salud =
    opciones.salud ??
    (await saludDelNegocio(db, tenantId, {
      zonaHoraria: opciones.zonaHoraria,
      hoy: opciones.hoy,
    }));
  const supuestos = await supuestosDe(db, tenantId);
  const ultimos12 = salud.periodos[salud.periodos.length - 1];
  const ventaBase = ultimos12.ventaNeta;

  const referente = await db.query<{ valor: string; fuente: string; anio: number }>(
    `SELECT valor::text, fuente, anio FROM referentes_sector WHERE clave = 'retencion' LIMIT 1`
  );
  const referenteRetencion =
    referente.rowCount && referente.rows[0]
      ? {
          valor: Number(referente.rows[0].valor),
          fuente: referente.rows[0].fuente,
          anio: referente.rows[0].anio,
        }
      : null;

  const porLinea = new Map(salud.mezcla.map((m) => [m.linea, m.monto]));
  const sumar = (lineas: string[]) =>
    lineas.reduce((a, l) => a + (porLinea.get(l) ?? 0), 0);

  const palancas: Palanca[] = [];
  const agregar = (
    clave: ClavePalanca,
    montos: { bajo: number; alto: number },
    comoSeCalcula: string,
    faltaDato?: string
  ) => {
    const s = supuestos.get(clave);
    if (!s) return;
    palancas.push({
      clave,
      ...NOMBRES[clave],
      supuesto: s,
      comoSeCalcula,
      montoBajo: Math.round(montos.bajo),
      montoAlto: Math.round(montos.alto),
      pctBajo: ventaBase > 0 ? Math.round((montos.bajo / ventaBase) * 1000) / 10 : 0,
      pctAlto: ventaBase > 0 ? Math.round((montos.alto / ventaBase) * 1000) / 10 : 0,
      faltaDato,
    });
  };

  // --- RETENCIÓN -----------------------------------------------------
  //
  // Puntos de mejora × clientes activos × venta por cliente. El tope es
  // el referente del sector CUANDO HAY UNO: sin referente no se limita,
  // y se dice, en vez de inventar un techo.
  const s1 = supuestos.get("retencion");
  const activos = ultimos12.clientesActivos;
  const ventaPorCliente = ultimos12.ventaPorCliente ?? 0;
  const retencionActual = ultimos12.retencionPct;
  if (s1) {
    const tope = referenteRetencion ? referenteRetencion.valor : null;
    const puntos = (p: number) => {
      if (retencionActual === null) return p;
      const objetivo = tope !== null ? Math.min(retencionActual + p, tope) : retencionActual + p;
      return Math.max(0, objetivo - retencionActual);
    };
    const porPunto = (activos * ventaPorCliente) / 100;
    agregar(
      "retencion",
      { bajo: puntos(s1.bajo) * porPunto, alto: puntos(s1.alto) * porPunto },
      retencionActual === null
        ? `Sin retención medida todavía: se estima sobre ${activos} cliente(s) activos y una venta por cliente de ₡${ventaPorCliente.toLocaleString("es-CR")}.`
        : `Retención actual ${retencionActual} %. Cada punto vale ${activos} clientes × ₡${ventaPorCliente.toLocaleString("es-CR")} / 100 = ₡${Math.round(porPunto).toLocaleString("es-CR")}.` +
          (tope !== null ? ` Tope: el referente del sector, ${tope} %.` : ""),
      retencionActual === null ? "Hace falta un año de historia para medir la retención." : undefined
    );
  }

  // --- RECUPERAR PERDIDOS --------------------------------------------
  const s2 = supuestos.get("recuperar_perdidos");
  if (s2) {
    const base = salud.perdidos.cantidad * salud.perdidos.ventaAnualPromedio;
    agregar(
      "recuperar_perdidos",
      { bajo: (base * s2.bajo) / 100, alto: (base * s2.alto) / 100 },
      `${salud.perdidos.cantidad} cliente(s) sin actividad en ${salud.perdidos.umbralMeses} meses, ` +
        `con ₡${salud.perdidos.ventaAnualPromedio.toLocaleString("es-CR")} de venta anual promedio cada uno.`,
      salud.perdidos.cantidad === 0 ? "No hay clientes perdidos que recuperar." : undefined
    );
  }

  // --- CUMPLIMIENTO PREVENTIVO ---------------------------------------
  const s3 = supuestos.get("preventivo");
  if (s3) {
    const basePreventiva = sumar(LINEAS_PREVENTIVAS);
    agregar(
      "preventivo",
      { bajo: (basePreventiva * s3.bajo) / 100, alto: (basePreventiva * s3.alto) / 100 },
      `Venta preventiva de los últimos 12 meses: ₡${basePreventiva.toLocaleString("es-CR")} ` +
        `(${LINEAS_PREVENTIVAS.join(", ")}).` +
        (salud.cumplimientoPreventivo.porcentaje !== null
          ? ` Hoy se cumple el ${salud.cumplimientoPreventivo.porcentaje} % de lo que vence.`
          : ""),
      basePreventiva === 0 ? "No hay venta en las categorías preventivas." : undefined
    );
  }

  // --- PAQUETES Y PLANES ---------------------------------------------
  //
  // SI LA CLÍNICA YA VENDE PAQUETES, se mide con SU historia en vez del
  // supuesto: el prompt lo pide y es lo correcto —un dato propio vale
  // más que un número de fábrica—.
  const s4 = supuestos.get("paquetes");
  if (s4) {
    const propios = await db.query<{ inscritos: number; gasto_extra: string }>(
      `SELECT count(DISTINCT v.propietario_id)::int AS inscritos,
              COALESCE(avg(v.precio_cobrado), 0)::text AS gasto_extra
         FROM fid_paquetes v
        WHERE v.tenant_id = $1 AND v.comprado_en > now() - interval '12 months'`,
      [tenantId]
    ).catch(() => ({ rowCount: 0, rows: [] as Array<{ inscritos: number; gasto_extra: string }> }));
    const conHistoria = (propios.rowCount ?? 0) > 0 && propios.rows[0].inscritos > 0;
    const gastoPorInscrito = conHistoria ? Number(propios.rows[0].gasto_extra) : ventaPorCliente * 0.25;
    const inscritosBajo = (activos * s4.bajo) / 100;
    const inscritosAlto = (activos * s4.alto) / 100;
    agregar(
      "paquetes",
      { bajo: inscritosBajo * gastoPorInscrito, alto: inscritosAlto * gastoPorInscrito },
      conHistoria
        ? `Medido en esta clínica: ${propios.rows[0].inscritos} inscrito(s) en 12 meses con ` +
          `₡${Math.round(gastoPorInscrito).toLocaleString("es-CR")} por paquete.`
        : `Sin historia de paquetes: se supone un gasto adicional de ₡${Math.round(gastoPorInscrito).toLocaleString("es-CR")} ` +
          "por inscrito (un cuarto de la venta anual por cliente).",
      conHistoria ? undefined : "La clínica todavía no vendió paquetes: el gasto por inscrito es un supuesto."
    );
  }

  // --- RECOMPRA -------------------------------------------------------
  const s5 = supuestos.get("recompra");
  if (s5) {
    const baseRecurrente = sumar(LINEAS_RECURRENTES);
    agregar(
      "recompra",
      { bajo: (baseRecurrente * s5.bajo) / 100, alto: (baseRecurrente * s5.alto) / 100 },
      `Venta recurrente de los últimos 12 meses: ₡${baseRecurrente.toLocaleString("es-CR")} ` +
        `(${LINEAS_RECURRENTES.join(", ")}).`,
      baseRecurrente === 0 ? "No hay venta de alimento ni de servicios recurrentes." : undefined
    );
  }

  // --- CAMPAÑAS -------------------------------------------------------
  const s6 = supuestos.get("campanas");
  if (s6) {
    agregar(
      "campanas",
      { bajo: (ventaBase * s6.bajo) / 100, alto: (ventaBase * s6.alto) / 100 },
      `Sobre la venta total de los últimos 12 meses: ₡${ventaBase.toLocaleString("es-CR")}.`
    );
  }

  // --- LA COMBINACIÓN: 1 − ∏(1 − p), por el factor de traslape --------
  const factorTraslape = supuestos.get("traslape")?.bajo ?? 0.7;
  const combinar = (pcts: number[]) => {
    const producto = pcts.reduce((a, p) => a * (1 - p / 100), 1);
    return Math.round((1 - producto) * factorTraslape * 1000) / 10;
  };
  const pctRealista = combinar(palancas.map((p) => p.pctBajo));
  const pctMaduro = combinar(palancas.map((p) => p.pctAlto));

  // --- EL LÍMITE DE CAPACIDAD ----------------------------------------
  //
  // Con la agenda llena, parte del crecimiento no cabe. Se mide la
  // ocupación de las franjas pico; si no se puede medir, SE DICE en vez
  // de suponer que hay lugar.
  let avisoDeCapacidad: string | null = null;
  try {
    const cap = await db.query<{ ocupacion: string }>(
      `SELECT COALESCE(
                round(100.0 * count(*) FILTER (WHERE c.estado NOT IN ('cancelada', 'no_asistio'))
                      / NULLIF(count(*), 0), 1), 0)::text AS ocupacion
         FROM citas c
        WHERE c.tenant_id = $1 AND c.fecha > CURRENT_DATE - interval '3 months'`,
      [tenantId]
    );
    const ocupacion = Number(cap.rows[0]?.ocupacion ?? 0);
    if (ocupacion > 85) {
      avisoDeCapacidad =
        `La agenda viene al ${ocupacion} % de ocupación en los últimos 3 meses. Parte de este ` +
        "crecimiento depende de llenar los horarios flojos o de sumar personal: no cabe en las " +
        "horas que ya están llenas.";
    }
  } catch {
    avisoDeCapacidad =
      "No se pudo medir la ocupación de la agenda, así que este cálculo no tiene en cuenta si hay " +
      "lugar para atender el crecimiento.";
  }

  const limites: string[] = [
    "Esto es una estimación con supuestos, no un pronóstico: cada palanca depende de que alguien " +
      "haga el trabajo que describe.",
    `El total NO es la suma de las palancas: se combinan y se aplica un factor de traslape de ` +
      `${factorTraslape}, porque el mismo cliente aparece en varias.`,
  ];
  if (!referenteRetencion) {
    limites.push(
      "No hay un referente del sector cargado, así que la mejora de retención se compara solo " +
        "contra la propia historia de la clínica."
    );
  }
  limites.push(...salud.salvedades);
  for (const p of palancas.filter((x) => x.faltaDato)) {
    limites.push(`${p.nombre}: ${p.faltaDato}`);
  }

  return {
    ventaBase,
    palancas,
    realista: {
      pct: pctRealista,
      monto: Math.round((ventaBase * pctRealista) / 100),
      horizonte: "12 a 18 meses",
    },
    maduro: {
      pct: pctMaduro,
      monto: Math.round((ventaBase * pctMaduro) / 100),
      horizonte: "2 a 3 años",
    },
    factorTraslape,
    referenteRetencion,
    avisoDeCapacidad,
    limites,
    salud,
  };
}
