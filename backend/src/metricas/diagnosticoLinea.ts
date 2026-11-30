import { PoolClient } from "pg";
import { Periodo, periodoAnterior } from "./diccionario";
import { matrizDeAfinidad } from "./analisis";

// ---------------------------------------------------------------------
// DIAGNÓSTICO DE INGRESOS POR LÍNEA — prompt 13, §5.
//
// Explica POR QUÉ cambió el ingreso de una línea, no cuánto cambió. Es
// la diferencia entre un dashboard y un diagnóstico: «grooming cayó
// 18 %» no dice qué hacer; «cayó porque vinieron 12 clientes menos, no
// porque gasten menos» sí.
//
// ES DETERMINISTA. No lo escribe un modelo: son cuatro consultas y una
// resta. El asesor del 16 lo llama como herramienta y recibe EXACTAMENTE
// lo que muestra la pantalla —contrato C2 de los pilares: los
// diagnósticos viven en el módulo dueño del dato, y nadie construye una
// versión paralela—.
//
// ---------------------------------------------------------------------
// LA DESCOMPOSICIÓN, Y POR QUÉ ESTOS TRES FACTORES
//
// Ingreso = clientes × frecuencia × ticket. Los tres se mueven, y la
// palanca para arreglar cada uno es distinta:
//
//   · menos CLIENTES → es un problema de captación o de retención;
//   · menos FRECUENCIA → los mismos clientes vienen menos: recordatorios,
//     preventivos vencidos;
//   · menos TICKET → vienen igual pero gastan menos: precio, mezcla de
//     servicios, descuentos.
//
// La descomposición es de EFECTOS SUCESIVOS (no simultáneos): se cambia
// un factor a la vez dejando los otros en el valor del período anterior.
// El residuo —la interacción entre los tres— se devuelve aparte en vez
// de repartirlo, porque repartirlo sería inventar a quién atribuírselo.
// ---------------------------------------------------------------------

export interface Descomposicion {
  /** El ingreso de la línea en cada período. */
  actual: number;
  anterior: number;
  cambio: number;
  /** Los factores, en cada período. */
  clientesActual: number;
  clientesAnterior: number;
  frecuenciaActual: number;
  frecuenciaAnterior: number;
  ticketActual: number;
  ticketAnterior: number;
  /** Cuánto del cambio explica cada factor. */
  porClientes: number;
  porFrecuencia: number;
  porTicket: number;
  /** La interacción. No se reparte: se muestra. */
  residuo: number;
  /** Qué palanca explica más del cambio. */
  palanca: "clientes" | "frecuencia" | "ticket" | "ninguna";
  lectura: string;
}

async function factores(
  db: PoolClient,
  tenantId: string,
  linea: string,
  p: Periodo
): Promise<{ ingreso: number; clientes: number; visitas: number }> {
  const r = await db.query<{ ingreso: string; clientes: string; visitas: string }>(
    `SELECT COALESCE(sum(monto), 0)::numeric(14,2)::text AS ingreso,
            count(DISTINCT cliente_id)::text AS clientes,
            count(DISTINCT (cliente_id, dia))::text AS visitas
       FROM analisis_uso_linea
      WHERE tenant_id = $1 AND linea = $4 AND dia BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta, linea]
  );
  return {
    ingreso: Number(r.rows[0].ingreso),
    clientes: Number(r.rows[0].clientes),
    visitas: Number(r.rows[0].visitas),
  };
}

export async function descomposicion(
  db: PoolClient,
  tenantId: string,
  linea: string,
  p: Periodo,
  contra: Periodo
): Promise<Descomposicion> {
  const a = await factores(db, tenantId, linea, p);
  const b = await factores(db, tenantId, linea, contra);

  const frec = (f: typeof a) => (f.clientes === 0 ? 0 : f.visitas / f.clientes);
  const tick = (f: typeof a) => (f.visitas === 0 ? 0 : f.ingreso / f.visitas);

  const c1 = b.clientes;
  const f1 = frec(b);
  const t1 = tick(b);
  const c2 = a.clientes;
  const f2 = frec(a);
  const t2 = tick(a);

  // Efectos sucesivos: un factor a la vez, desde el período anterior.
  const porClientes = (c2 - c1) * f1 * t1;
  const porFrecuencia = c2 * (f2 - f1) * t1;
  const porTicket = c2 * f2 * (t2 - t1);
  const cambio = a.ingreso - b.ingreso;
  const residuo = cambio - (porClientes + porFrecuencia + porTicket);

  // SIN PERÍODO ANTERIOR NO HAY DESCOMPOSICIÓN QUE HACER, y decir que
  // «subió el ticket» sería mentir con aritmética correcta.
  //
  // El defecto, encontrado por el verificador: con `c1 = 0` los dos
  // primeros términos se anulan —`(c2−0)·0·0` y `c2·(f2−0)·0`— y TODO el
  // cambio aterriza en el ticket. El número está bien y la conclusión es
  // falsa: la línea no subió de precio, la línea no existía.
  //
  // Lo mismo al revés: una línea que dejó de venderse no «bajó el
  // ticket», desapareció.
  const aparecio = c1 === 0 && c2 > 0;
  const desaparecio = c2 === 0 && c1 > 0;

  const pesos: Array<["clientes" | "frecuencia" | "ticket", number]> = [
    ["clientes", Math.abs(porClientes)],
    ["frecuencia", Math.abs(porFrecuencia)],
    ["ticket", Math.abs(porTicket)],
  ];
  pesos.sort((x, y) => y[1] - x[1]);
  const palanca: Descomposicion["palanca"] =
    Math.abs(cambio) < 1
      ? "ninguna"
      : aparecio || desaparecio
        ? // La palanca ES la cantidad de clientes: de ninguno a todos, o
          // al revés. Es la única lectura honesta de este caso.
          "clientes"
        : pesos[0][0];

  const colones = (n: number) =>
    new Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC", maximumFractionDigits: 0 })
      .format(n);
  const nombre = {
    clientes: "la cantidad de clientes",
    frecuencia: "cuántas veces vino cada cliente",
    ticket: "cuánto gastó cada vez",
    ninguna: "nada en particular",
  }[palanca];

  return {
    actual: a.ingreso,
    anterior: b.ingreso,
    cambio,
    clientesActual: c2,
    clientesAnterior: c1,
    frecuenciaActual: f2,
    frecuenciaAnterior: f1,
    ticketActual: t2,
    ticketAnterior: t1,
    porClientes,
    porFrecuencia,
    porTicket,
    residuo,
    palanca,
    lectura:
      palanca === "ninguna"
        ? "El ingreso de esta línea no cambió de forma apreciable entre los dos períodos."
        : aparecio
          ? `Esta línea no tuvo clientes en el período anterior y ahora facturó ` +
            `${colones(a.ingreso)} con ${c2} cliente(s). No hay nada que descomponer: la línea ` +
            `apareció.`
          : desaparecio
            ? `Esta línea facturaba ${colones(b.ingreso)} con ${c1} cliente(s) y ahora no tuvo ` +
              `ninguno. No hay nada que descomponer: la línea dejó de venderse.`
            : `El ingreso ${cambio >= 0 ? "subió" : "bajó"} ${colones(Math.abs(cambio))}, y lo ` +
              `que más lo explica es ${nombre}: ` +
              `clientes ${c1} → ${c2}, ` +
              `visitas por cliente ${f1.toFixed(2)} → ${f2.toFixed(2)}, ` +
              `gasto por visita ${colones(t1)} → ${colones(t2)}.`,
  };
}

// ---------------------------------------------------------------------
// LAS OTRAS TRES PIEZAS DEL DIAGNÓSTICO
// ---------------------------------------------------------------------

export interface OportunidadPenetracion {
  destino: string;
  clientesSinUsar: number;
  adhesionActual: number | null;
  lift: number | null;
  /** Cuánto valdría llevar a esos clientes a la adhesión de los que sí. */
  potencialEstimado: number | null;
  lectura: string;
}

/**
 * Las oportunidades de penetración más grandes desde una línea.
 *
 * REUSA LA AFINIDAD (§2) en vez de recalcularla: es exactamente la misma
 * pregunta y dos versiones darían dos respuestas. Lo que agrega es el
 * MONTO: un porcentaje no prioriza, un monto sí.
 *
 * EL POTENCIAL ES UNA ESTIMACIÓN Y LO DICE: «si esos clientes compraran
 * como los que ya compran». No es plata que exista.
 */
export async function oportunidadesDePenetracion(
  db: PoolClient,
  tenantId: string,
  linea: string,
  p: Periodo
): Promise<OportunidadPenetracion[]> {
  const m = await matrizDeAfinidad(db, tenantId, p);
  const desdeLaLinea = m.celdas.filter((c) => c.origen === linea);

  const salida: OportunidadPenetracion[] = [];
  for (const c of desdeLaLinea) {
    const sinUsar = c.nOrigen - c.nAmbas;
    if (c.adhesion === null) {
      salida.push({
        destino: c.destino,
        clientesSinUsar: sinUsar,
        adhesionActual: null,
        lift: null,
        potencialEstimado: null,
        lectura: c.lectura,
      });
      continue;
    }

    // El gasto promedio en el destino, de los que SÍ lo usan. Es la
    // referencia para estimar el potencial.
    const g = await db.query<{ promedio: string }>(
      `SELECT COALESCE(avg(total), 0)::numeric(14,2)::text AS promedio
         FROM (
           SELECT cliente_id, sum(monto) AS total
             FROM analisis_uso_linea
            WHERE tenant_id = $1 AND linea = $4 AND dia BETWEEN $2::date AND $3::date
            GROUP BY cliente_id
         ) x`,
      [tenantId, p.desde, p.hasta, c.destino]
    );
    const promedio = Number(g.rows[0].promedio);

    salida.push({
      destino: c.destino,
      clientesSinUsar: sinUsar,
      adhesionActual: c.adhesion,
      lift: c.lift,
      potencialEstimado: sinUsar * promedio,
      lectura:
        `${sinUsar} de los ${c.nOrigen} clientes de esta línea nunca usaron ${c.destino} en el ` +
        `período. Si gastaran como los que sí lo usan (${new Intl.NumberFormat("es-CR", {
          style: "currency",
          currency: "CRC",
          maximumFractionDigits: 0,
        }).format(promedio)} cada uno), serían ${new Intl.NumberFormat("es-CR", {
          style: "currency",
          currency: "CRC",
          maximumFractionDigits: 0,
        }).format(sinUsar * promedio)}. Es una estimación, no plata que exista.`,
    });
  }

  return salida
    .sort((a, b) => (b.potencialEstimado ?? -1) - (a.potencialEstimado ?? -1))
    .slice(0, 5);
}

export interface PreventivoVencido {
  pacienteId: string;
  paciente: string;
  clienteId: string | null;
  cliente: string | null;
  tipo: string;
  vacuna: string | null;
  vencioEl: string;
  diasVencido: number;
  /** El precio vigente del servicio, si se puede saber. */
  montoEstimado: number | null;
}

/**
 * Los preventivos vencidos, con su monto estimado.
 *
 * EL MONTO SALE DEL PRECIO VIGENTE del servicio o producto que se usó la
 * última vez, no de un promedio histórico: lo que la clínica cobraría
 * hoy es lo que decide si vale la pena llamar.
 *
 * SE EXCLUYEN LOS PACIENTES NO ACTIVOS. Un paciente fallecido no tiene
 * la vacuna vencida: no tiene vacuna.
 */
export async function preventivosVencidos(
  db: PoolClient,
  tenantId: string
): Promise<PreventivoVencido[]> {
  const r = await db.query<{
    paciente_id: string;
    paciente: string;
    cliente_id: string | null;
    cliente: string | null;
    tipo: string;
    vacuna: string | null;
    vencio_el: string;
    dias: number;
    monto: string | null;
  }>(
    `SELECT pa.id AS paciente_id, pa.nombre AS paciente,
            pr.id AS cliente_id, pr.nombre AS cliente,
            cp.tipo, COALESCE(cp.vacuna, cp.producto_desparasitacion) AS vacuna,
            cp.fecha_proxima_recomendada::text AS vencio_el,
            (CURRENT_DATE - cp.fecha_proxima_recomendada)::int AS dias,
            -- EL PRECIO VIGENTE del producto que se usó, por su
            -- presentación. «inv_lista_precio_items» tiene el precio por
            -- PRESENTACIÓN y no por producto, así que se pasa por
            -- «inv_presentaciones»; y se toma el de la lista VIGENTE,
            -- no el más reciente cargado: una lista futura ya cargada no
            -- es lo que la clínica cobra hoy.
            (SELECT lp.precio::text
               FROM inv_lista_precio_items lp
               JOIN inv_listas_precio l ON l.id = lp.lista_id
               JOIN inv_presentaciones pres ON pres.id = lp.presentacion_id
              WHERE pres.producto_id = cp.producto_id
                AND l.activo
                AND l.vigente_desde <= CURRENT_DATE
                AND (l.vigente_hasta IS NULL OR l.vigente_hasta >= CURRENT_DATE)
              ORDER BY l.vigente_desde DESC LIMIT 1) AS monto
       FROM cuidados_preventivos cp
       JOIN pacientes pa ON pa.id = cp.paciente_id
       LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
      WHERE cp.tenant_id = $1
        AND cp.fecha_proxima_recomendada < CURRENT_DATE
        AND pa.estado = 'activo'
        -- Solo el ÚLTIMO de cada tipo por paciente: si se aplicó de
        -- nuevo, el anterior ya no está vencido, está reemplazado.
        AND cp.fecha_aplicacion = (
          SELECT max(c2.fecha_aplicacion) FROM cuidados_preventivos c2
           WHERE c2.paciente_id = cp.paciente_id AND c2.tipo = cp.tipo
        )
      ORDER BY dias DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    clienteId: f.cliente_id,
    cliente: f.cliente,
    tipo: f.tipo,
    vacuna: f.vacuna,
    vencioEl: f.vencio_el,
    diasVencido: f.dias,
    montoEstimado: f.monto !== null ? Number(f.monto) : null,
  }));
}

export interface ControlNoAgendado {
  pacienteId: string;
  paciente: string;
  clienteId: string | null;
  cliente: string | null;
  propuestoPara: string;
  motivo: string | null;
  medico: string | null;
}

/**
 * Los controles que el médico propuso y el cliente no agendó.
 *
 * ES LA BRECHA MÁS CARA de una clínica: el médico ya convenció al dueño
 * de que hace falta volver, y nadie agendó la cita. No hay que vender
 * nada, hay que llamar.
 *
 * «No agendado» = no existe una cita del paciente, no cancelada, en una
 * ventana de ±15 días alrededor de la fecha propuesta. La ventana existe
 * porque nadie agenda el día exacto.
 */
export async function controlesNoAgendados(
  db: PoolClient,
  tenantId: string
): Promise<ControlNoAgendado[]> {
  const r = await db.query<{
    paciente_id: string;
    paciente: string;
    cliente_id: string | null;
    cliente: string | null;
    propuesto: string;
    motivo: string | null;
    medico: string | null;
  }>(
    `SELECT pa.id AS paciente_id, pa.nombre AS paciente,
            pr.id AS cliente_id, pr.nombre AS cliente,
            a.control_fecha::text AS propuesto,
            a.control_motivo AS motivo,
            m.nombre AS medico
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
       LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
       LEFT JOIN personas m ON m.id = a.medico_id
      WHERE a.tenant_id = $1
        AND a.control_fecha IS NOT NULL
        AND pa.estado = 'activo'
        AND NOT EXISTS (
          SELECT 1 FROM citas c
           WHERE c.paciente_id = a.paciente_id
             AND c.estado NOT IN ('cancelada', 'no_show')
             AND c.fecha BETWEEN a.control_fecha - 15 AND a.control_fecha + 15
        )
      ORDER BY a.control_fecha`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    clienteId: f.cliente_id,
    cliente: f.cliente,
    propuestoPara: f.propuesto,
    motivo: f.motivo,
    medico: f.medico,
  }));
}

// ---------------------------------------------------------------------
// EL DIAGNÓSTICO COMPLETO, como lo llama el 16
// ---------------------------------------------------------------------

export interface DiagnosticoDeLinea {
  linea: string;
  periodo: Periodo;
  contra: Periodo;
  descomposicion: Descomposicion;
  penetracion: OportunidadPenetracion[];
  preventivosVencidos: PreventivoVencido[];
  preventivosMonto: number;
  controlesNoAgendados: ControlNoAgendado[];
  calculadoEn: string;
}

/**
 * El diagnóstico de una línea, entero.
 *
 * ES LA FUNCIÓN QUE EL 16 LLAMA COMO HERRAMIENTA, y devuelve lo mismo
 * que la pantalla: si la pantalla llamara a otra cosa, el asesor y la
 * clínica estarían viendo números distintos.
 */
export async function diagnosticoDeLinea(
  db: PoolClient,
  tenantId: string,
  linea: string,
  p: Periodo,
  contra?: Periodo
): Promise<DiagnosticoDeLinea> {
  const comparar = contra ?? periodoAnterior(p);
  const [desc, pen, prev, ctrl] = [
    await descomposicion(db, tenantId, linea, p, comparar),
    await oportunidadesDePenetracion(db, tenantId, linea, p),
    await preventivosVencidos(db, tenantId),
    await controlesNoAgendados(db, tenantId),
  ];
  return {
    linea,
    periodo: p,
    contra: comparar,
    descomposicion: desc,
    penetracion: pen,
    preventivosVencidos: prev,
    preventivosMonto: prev.reduce((a, b) => a + (b.montoEstimado ?? 0), 0),
    controlesNoAgendados: ctrl,
    calculadoEn: new Date().toISOString(),
  };
}
