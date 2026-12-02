import { PoolClient } from "pg";
import { clientesConActividad } from "../metricas/diccionario";
import { fechaHoyEnZona } from "../fecha";
import { reporteNps, reporteSatisfaccion } from "./encuestas";
import { analiticaVoz } from "./voz";
import { costoDeBeneficios } from "./costoDeBeneficios";
import type { TipoPrograma } from "./programas";

// ---------------------------------------------------------------------
// EL TABLERO DE FIDELIZACIÓN — prompt 15a, §9.
//
// Nueve métricas, y cada una con su definición escrita al lado. Las
// definiciones van acá y no en un documento aparte porque el riesgo de
// este tablero no es que los números estén mal: es que signifiquen algo
// distinto de lo que el lector cree.
//
// ---------------------------------------------------------------------
// LAS DOS QUE MÁS SE MALINTERPRETAN
// ---------------------------------------------------------------------
//
// 1. «TASA DE REGRESO CON BIENVENIDA CONTRA SIN ELLA.» La comparación
//    es tentadora y es TRAMPOSA: los clientes que recibieron la
//    bienvenida no son un grupo al azar —recibieron porque dieron
//    consentimiento, tenían correo cargado y su mascota estaba viva—.
//    Comparar los dos grupos mide eso además del efecto del programa.
//    Se muestra, porque el prompt lo pide, y se muestra CON LA
//    ADVERTENCIA. El grupo de control de una campaña del 14 es la forma
//    correcta de medirlo, y así está dicho.
//
// 2. «INGRESO ATRIBUIDO.» Es lo que facturaron los clientes cuya
//    inscripción se convirtió, dentro de la ventana. NO es lo que el
//    programa generó: una parte de esos clientes habría vuelto igual. El
//    número sirve para comparar programas entre sí, no para sumarlo a la
//    facturación como si fuera plata nueva.
// ---------------------------------------------------------------------

export interface MetricaFidelizacion {
  clave: string;
  nombre: string;
  valor: number | null;
  formato: "porcentaje" | "entero" | "dinero" | "decimal";
  /** Qué cuenta exactamente, en una frase. */
  definicion: string;
  /** La salvedad, cuando el número se malinterpreta fácil. */
  salvedad?: string;
}

export interface Tablero {
  periodo: { desde: string; hasta: string };
  metricas: MetricaFidelizacion[];
  programas: Array<{
    tipo: string;
    activas: number;
    completadas: number;
    cortadas: number;
    convertidas: number;
    ingresoAtribuido: number;
    costoBeneficios: number | null;
    lectura: string;
  }>;
  detractores: { abiertas: number; resueltas: number; vencidas: number; lectura: string };
  nps: Awaited<ReturnType<typeof reporteNps>>;
  satisfaccion: Awaited<ReturnType<typeof reporteSatisfaccion>>;
  voz: Awaited<ReturnType<typeof analiticaVoz>>;
  calculadoEn: string;
}

export async function tablero(
  db: PoolClient,
  tenantId: string,
  p: { desde: string; hasta: string }
): Promise<Tablero> {
  // -------------------------------------------------------------------
  // RETENCION ANUAL: de los clientes activos hace 12 meses, cuantos
  // siguen activos.
  //
  // LA DEFINICION DE «ACTIVO» ES UNA SOLA Y VIVE EN EL DICCIONARIO
  // (`clientesConActividad`): atencion O venta. Hasta el 2026-12-02 aca
  // habia una consulta propia que contaba **solo atenciones cerradas**,
  // con un comentario que afirmaba ser la misma del 12 y advertia que
  // «dos definiciones de cliente activo darian dos tasas de retencion».
  // No era la misma: el comentario describia la intencion.
  //
  // En la clinica de demostracion las dos daban lo mismo —ahi todas las
  // atenciones estan cerradas— asi que la divergencia no se veia. Se
  // encontro leyendo, relevando el 16c, donde la retencion pasa a ser
  // la metrica guia del potencial de crecimiento.
  const hoy = fechaHoyEnZona(null);
  const haceUnAnio = new Date(hoy);
  haceUnAnio.setUTCFullYear(haceUnAnio.getUTCFullYear() - 1);
  const haceDosAnios = new Date(hoy);
  haceDosAnios.setUTCFullYear(haceDosAnios.getUTCFullYear() - 2);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const [activosAntes, activosAhora] = await Promise.all([
    clientesConActividad(db, tenantId, { desde: iso(haceDosAnios), hasta: iso(haceUnAnio) }),
    clientesConActividad(db, tenantId, { desde: iso(haceUnAnio), hasta: hoy }),
  ]);
  let siguenActivos = 0;
  for (const id of activosAntes) if (activosAhora.has(id)) siguenActivos += 1;
  const retencionAnual = { antes: activosAntes.size, siguen: siguenActivos };

  // FRECUENCIA: visitas por cliente activo en los últimos 12 meses.
  const frec = await db.query<{ visitas: string; clientes: number }>(
    `SELECT count(*)::text AS visitas,
            count(DISTINCT pa.propietario_id)::int AS clientes
       FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
      WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
        AND a.cerrada_en > now() - interval '12 months'
        AND pa.propietario_id IS NOT NULL`,
    [tenantId]
  );

  // -------------------------------------------------------------------
  // REGRESO DE CLIENTES NUEVOS A 90 DÍAS, con y sin bienvenida.
  //
  // Ver la advertencia del encabezado: la comparación NO es causal.
  // -------------------------------------------------------------------
  const regreso = await db.query<{
    con_bienvenida: number;
    con_regreso: number;
    sin_bienvenida: number;
    sin_regreso: number;
  }>(
    `WITH primera AS (
       SELECT cu.propietario_id, min(cu.cerrada_en) AS cuando
         FROM vta_cuentas cu
        WHERE cu.tenant_id = $1 AND cu.estado = 'cobrada' AND cu.propietario_id IS NOT NULL
        GROUP BY 1
       HAVING min(cu.cerrada_en) BETWEEN now() - interval '15 months' AND now() - interval '3 months'
     ),
     con_flag AS (
       SELECT pm.propietario_id, pm.cuando,
              EXISTS (
                SELECT 1 FROM fid_inscripciones i
                 WHERE i.tenant_id = $1 AND i.propietario_id = pm.propietario_id
                   AND i.tipo = 'bienvenida'
              ) AS tuvo_bienvenida,
              EXISTS (
                SELECT 1 FROM vta_cuentas c2
                 WHERE c2.tenant_id = $1 AND c2.propietario_id = pm.propietario_id
                   AND c2.estado = 'cobrada'
                   AND c2.cerrada_en > pm.cuando
                   AND c2.cerrada_en <= pm.cuando + interval '90 days'
              ) AS volvio
         FROM primera pm
     )
     SELECT count(*) FILTER (WHERE tuvo_bienvenida)::int AS con_bienvenida,
            count(*) FILTER (WHERE tuvo_bienvenida AND volvio)::int AS con_regreso,
            count(*) FILTER (WHERE NOT tuvo_bienvenida)::int AS sin_bienvenida,
            count(*) FILTER (WHERE NOT tuvo_bienvenida AND volvio)::int AS sin_regreso
       FROM con_flag`,
    [tenantId]
  );

  // Los programas, con su ingreso atribuido.
  const progs = await db.query<{
    tipo: string;
    activas: number;
    completadas: number;
    cortadas: number;
    convertidas: number;
    ingreso: string;
  }>(
    `SELECT i.tipo,
            count(*) FILTER (WHERE i.estado = 'activa')::int AS activas,
            count(*) FILTER (WHERE i.estado = 'completada')::int AS completadas,
            count(*) FILTER (WHERE i.estado = 'cortada')::int AS cortadas,
            count(*) FILTER (WHERE i.estado = 'convertida')::int AS convertidas,
            COALESCE(sum(i.monto_atribuido) FILTER (WHERE i.estado = 'convertida'), 0)
              ::numeric(14,2)::text AS ingreso
       FROM fid_inscripciones i
      WHERE i.tenant_id = $1
        AND i.inscrita_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 1`,
    [tenantId, p.desde, p.hasta]
  );

  // Las tareas de detractores.
  const det = await db.query<{ abiertas: number; resueltas: number; vencidas: number }>(
    `SELECT count(*) FILTER (WHERE t.estado = 'abierta')::int AS abiertas,
            count(*) FILTER (WHERE t.estado = 'hecha')::int AS resueltas,
            count(*) FILTER (WHERE t.estado = 'abierta' AND t.vence < CURRENT_DATE)::int AS vencidas
       FROM crm_tareas t
      WHERE t.tenant_id = $1 AND t.origen = 'nps_detractor'
        AND t.creado_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );

  // Clientes en riesgo, en secuencia y recuperados.
  const riesgo = await db.query<{ en_secuencia: number; recuperados: number; ingreso: string }>(
    `SELECT count(*) FILTER (WHERE estado = 'activa')::int AS en_secuencia,
            count(*) FILTER (WHERE estado = 'convertida')::int AS recuperados,
            COALESCE(sum(monto_atribuido) FILTER (WHERE estado = 'convertida'), 0)
              ::numeric(14,2)::text AS ingreso
       FROM fid_inscripciones
      WHERE tenant_id = $1 AND tipo = 'recuperacion'`,
    [tenantId]
  );

  const f = retencionAnual;
  const g = frec.rows[0];
  const h = regreso.rows[0];
  const d = det.rows[0];
  const rr = riesgo.rows[0];

  const tasaCon = h.con_bienvenida > 0 ? h.con_regreso / h.con_bienvenida : null;
  const tasaSin = h.sin_bienvenida > 0 ? h.sin_regreso / h.sin_bienvenida : null;

  const metricas: MetricaFidelizacion[] = [
    {
      clave: "retencion_anual",
      nombre: "Retención anual",
      valor: f.antes > 0 ? Math.round((f.siguen / f.antes) * 100) / 100 : null,
      formato: "porcentaje",
      // EL TEXTO DICE LO QUE SE MIDE: «atención o venta», que es la
      // definición única de cliente activo. Decía «una atención» y la
      // consulta contaba solo eso; ahora cuenta las dos cosas y el
      // texto lo dice, en vez de quedar describiendo lo de antes.
      definicion:
        `De los ${f.antes} cliente(s) con una atención o una venta entre hace 24 y hace 12 meses, ` +
        `${f.siguen} volvieron a tener una en los últimos 12.`,
      salvedad:
        f.antes === 0
          ? "No hay clientes de ese período, así que no hay retención que medir."
          : undefined,
    },
    {
      clave: "frecuencia",
      nombre: "Visitas por cliente al año",
      valor:
        g.clientes > 0 ? Math.round((Number(g.visitas) / g.clientes) * 100) / 100 : null,
      formato: "decimal",
      definicion: `${g.visitas} atención(es) cerrada(s) entre ${g.clientes} cliente(s) activo(s).`,
    },
    {
      clave: "regreso_90_con",
      nombre: "Regreso a 90 días, con bienvenida",
      valor: tasaCon,
      formato: "porcentaje",
      definicion: `${h.con_regreso} de ${h.con_bienvenida} clientes nuevos con bienvenida volvieron en 90 días.`,
      salvedad:
        "NO es comparable con el grupo sin bienvenida: recibieron la bienvenida porque dieron " +
        "consentimiento y tenían correo cargado, que no es al azar. Para medir el efecto de " +
        "verdad hace falta un grupo de control, como en las campañas.",
    },
    {
      clave: "regreso_90_sin",
      nombre: "Regreso a 90 días, sin bienvenida",
      valor: tasaSin,
      formato: "porcentaje",
      definicion: `${h.sin_regreso} de ${h.sin_bienvenida} clientes nuevos sin bienvenida volvieron en 90 días.`,
      salvedad: "Ver la salvedad de la métrica anterior.",
    },
    {
      clave: "en_secuencia",
      nombre: "Clientes en secuencia de recuperación",
      valor: rr.en_secuencia,
      formato: "entero",
      definicion: "Inscripciones activas en el programa de recuperación.",
    },
    {
      clave: "recuperados",
      nombre: "Clientes recuperados",
      valor: rr.recuperados,
      formato: "entero",
      definicion:
        "Inscripciones de recuperación que terminaron con una cita o una venta dentro de la ventana.",
      salvedad:
        "Una parte de estos clientes habría vuelto igual. El número sirve para comparar " +
        "períodos, no para contarlo como venta nueva.",
    },
    {
      clave: "ingreso_recuperado",
      nombre: "Ingreso atribuido a la recuperación",
      valor: Number(rr.ingreso),
      formato: "dinero",
      definicion: "Lo que facturaron esos clientes en la cuenta que cerró su inscripción.",
      salvedad: "Atribuido, no generado: ver la salvedad de «clientes recuperados».",
    },
    {
      clave: "detractores_vencidas",
      nombre: "Tareas de detractores vencidas",
      valor: d.vencidas,
      formato: "entero",
      definicion: "Tareas abiertas por una calificación de 0 a 6 que ya pasaron su plazo.",
      salvedad:
        d.vencidas > 0
          ? "Un detractor sin llamar en 24 horas es un cliente perdido. Esto no debería ser mayor que cero."
          : undefined,
    },
  ];

  // EL COSTO DE LOS BENEFICIOS, de una sola fuente: el mismo modulo que
  // usa el reporte de referidos del 15b, para que los dos tableros no
  // den dos costos distintos de lo mismo.
  const costos = await costoDeBeneficios(db, tenantId, p);

  const nps = await reporteNps(db, tenantId, p);
  const satisfaccion = await reporteSatisfaccion(db, tenantId, p);
  const voz = await analiticaVoz(db, tenantId, p);

  metricas.push({
    clave: "nps",
    nombre: "NPS",
    valor: nps.nps,
    formato: "entero",
    definicion: nps.lectura,
    salvedad:
      nps.respuestas === 0
        ? "Sin respuestas no hay NPS. Un cero diría «mitad promotores, mitad detractores»."
        : undefined,
  });
  metricas.push({
    clave: "satisfaccion",
    nombre: "Satisfacción por visita",
    valor: satisfaccion.promedio,
    formato: "decimal",
    definicion: satisfaccion.lectura,
  });
  metricas.push({
    clave: "costo_beneficios",
    nombre: "Costo de los beneficios aplicados",
    valor: costos.costoAplicadoTotal,
    formato: "dinero",
    definicion:
      "Lo que la clínica resignó al aplicar en la caja los beneficios otorgados en el período, " +
      "de cualquier origen: programas de fidelización y referidos.",
    salvedad:
      "Cuenta lo APLICADO, no lo prometido: un beneficio que el cliente no usó no costó nada. " +
      "Y el período filtra por cuándo se otorgó, así que el costo de un período reciente puede " +
      "subir después, cuando esos clientes vuelvan.",
  });
  metricas.push({
    clave: "voz_en_plazo",
    nombre: "Comentarios atendidos en plazo",
    valor:
      voz.buzon.porcentajeEnPlazo === null ? null : voz.buzon.porcentajeEnPlazo / 100,
    formato: "porcentaje",
    definicion: voz.buzon.lectura,
  });

  return {
    periodo: p,
    metricas,
    programas: progs.rows.map((x) => ({
      tipo: x.tipo,
      activas: x.activas,
      completadas: x.completadas,
      cortadas: x.cortadas,
      convertidas: x.convertidas,
      ingresoAtribuido: Number(x.ingreso),
      // EL COSTO DE LOS BENEFICIOS, YA MEDIBLE (revision de la tarde del
      // 2026-11-30). Antes viajaba `null` con esta explicacion: «la caja
      // no los marca». Al conectarlo resulto que el problema era mas
      // atras —el beneficio del programa no existia como dato y su texto
      // ni salia en el correo—; desde la migracion 205 es una fila de
      // `fid_beneficios` ligada a la inscripcion, y lo que se suma es lo
      // APLICADO en la caja, no lo prometido.
      //
      // SIGUE SIENDO `null` CUANDO EL PROGRAMA NO OTORGA BENEFICIO: los
      // siete nacen con el beneficio apagado, y en ese caso «cero» y
      // «no corresponde» no son lo mismo.
      costoBeneficios: costos.porPrograma[x.tipo as TipoPrograma]?.costoAplicado ?? null,
      lectura:
        `${x.activas} activa(s), ${x.convertidas} convertida(s), ${x.cortadas} cortada(s). ` +
        `Ingreso atribuido: ${moneda(Number(x.ingreso))}. ` +
        (costos.porPrograma[x.tipo as TipoPrograma]?.lectura ??
          "Este programa no otorga beneficio, así que no tiene costo que medir."),
    })),
    detractores: {
      abiertas: d.abiertas,
      resueltas: d.resueltas,
      vencidas: d.vencidas,
      lectura:
        d.abiertas + d.resueltas === 0
          ? "No hubo detractores en el período."
          : `${d.resueltas} resuelta(s), ${d.abiertas} abierta(s)` +
            (d.vencidas > 0
              ? ` y ${d.vencidas} VENCIDA(S): un detractor sin llamar en 24 horas es un cliente perdido.`
              : ", ninguna vencida."),
    },
    nps,
    satisfaccion,
    voz,
    calculadoEn: new Date().toISOString(),
  };
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}
