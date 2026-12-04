import { PoolClient } from "pg";
import { registrarBorrador, publicadas, marcarVisto } from "./publicaciones";

// ---------------------------------------------------------------------
// LOS RESULTADOS DE LABORATORIO EN LA APP — fase 2, punto 5.
//
// ---------------------------------------------------------------------
// LA MITAD YA ESTABA CONSTRUIDA, Y NO SE REHACE
// ---------------------------------------------------------------------
//
// El prompt 07e dejó `exp_lab_interpretaciones` con
// `explicacion_cliente` —la explicación en lenguaje simple que el
// médico revisa— y un endpoint que se la manda por correo. Incluso su
// comentario dice: «Hasta que exista la app del cliente del 17, esto es
// el canal».
//
// Así que acá NO se genera nada nuevo: lo que la app muestra es ESA
// explicación, la que el médico ya revisó. Lo único que se agrega es la
// fila de `app_cli_publicaciones` que dice que además se ve en la app.
//
// POR QUÉ NO SE REUSA `explicacion_publicada_en` COMO ESTADO. Son dos
// hechos distintos: esa columna dice que el correo salió, y un correo no
// se desenvía. «Retirar de la app» tiene que poder ser cierto sin
// mentir sobre el correo.
//
// ---------------------------------------------------------------------
// SIN COMENTARIO DEL MÉDICO, NO HAY PUBLICACIÓN
// ---------------------------------------------------------------------
//
// El punto 5 lo pide y acá se impone: `prepararResultado` se niega si la
// interpretación no tiene `explicacion_cliente`. Un hemograma con
// catorce valores y ninguna frase que los explique no es información
// para un dueño: es una fuente de miedo.
// ---------------------------------------------------------------------

export interface ValorDeResultado {
  analito: string;
  valor: string | null;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  /** 'alto' | 'bajo' | null, tal como lo calculó el laboratorio. */
  bandera: string | null;
  /** Qué tan fuera de rango está, para pintar «algo alto» vs «fuera de rango». */
  estado: "normal" | "algo_alto" | "algo_bajo" | "fuera_de_rango" | "sin_rango";
  /** Comparado con el análisis anterior del mismo analito. */
  tendencia: "sube" | "baja" | "igual" | null;
}

export interface ResultadoDelCliente {
  interpretacionId: string;
  estudioId: string;
  pacienteId: string;
  tipoEstudio: string;
  fecha: string | null;
  laboratorio: string | null;
  comentario: string;
  valores: ValorDeResultado[];
  vistoEn: string | null;
  publicadoEn: string | null;
  /** El PDF original, si lo hay. */
  archivoId: string | null;
}

/**
 * Cuán fuera de rango está un valor.
 *
 * «Algo alto» hasta un 20 % por encima del máximo; de ahí, «fuera de
 * rango». El 20 % no sale de ninguna guía clínica y no pretende salir:
 * es un corte de PRESENTACIÓN, para que un 1 % por encima no se pinte
 * igual que el triple. La bandera clínica —la que el laboratorio
 * calculó— se devuelve aparte y sin tocar.
 */
export function estadoDelValor(
  valor: number | null,
  refMin: number | null,
  refMax: number | null
): ValorDeResultado["estado"] {
  if (valor === null || (refMin === null && refMax === null)) return "sin_rango";
  if (refMax !== null && valor > refMax) {
    return valor > refMax * 1.2 ? "fuera_de_rango" : "algo_alto";
  }
  if (refMin !== null && valor < refMin) {
    return refMin > 0 && valor < refMin * 0.8 ? "fuera_de_rango" : "algo_bajo";
  }
  return "normal";
}

/**
 * Prepara un resultado para la app, en borrador.
 *
 * Se llama desde el expediente, cuando el médico publica la explicación
 * al cliente. Devuelve el motivo cuando no se puede, para que la
 * pantalla lo diga en vez de fallar en silencio.
 */
export async function prepararResultado(
  db: PoolClient,
  tenantId: string,
  interpretacionId: string
): Promise<{ ok: boolean; error?: string }> {
  const r = await db.query<{
    paciente_id: string;
    propietario_id: string | null;
    explicacion_cliente: string | null;
  }>(
    `SELECT li.paciente_id, pa.propietario_id, li.explicacion_cliente
       FROM exp_lab_interpretaciones li
       JOIN pacientes pa ON pa.id = li.paciente_id
      WHERE li.id = $1 AND li.tenant_id = $2`,
    [interpretacionId, tenantId]
  );
  const f = r.rows[0];
  if (!f) return { ok: false, error: "Esa interpretación no existe." };
  if (!f.explicacion_cliente || f.explicacion_cliente.trim() === "") {
    return {
      ok: false,
      error:
        "Primero escriba la explicación para el dueño. Un resultado sin comentario no se publica.",
    };
  }
  await registrarBorrador(db, {
    tenantId,
    tipo: "resultado",
    referenciaId: interpretacionId,
    pacienteId: f.paciente_id,
    propietarioId: f.propietario_id,
  });
  return { ok: true };
}

interface FilaValor {
  estudio_id: string;
  analito: string | null;
  valor: string | null;
  valor_texto: string | null;
  unidad: string | null;
  ref_min: string | null;
  ref_max: string | null;
  bandera: string | null;
  orden: number;
}

/**
 * Los resultados publicados de un cliente.
 *
 * La tendencia se calcula contra el análisis ANTERIOR del mismo analito
 * y del mismo paciente, mire o no ese análisis publicado: la tendencia
 * es un hecho clínico, y esconderla porque el estudio anterior no se
 * publicó en la app daría una flecha equivocada.
 */
export async function resultadosDelCliente(
  db: PoolClient,
  propietarioId: string,
  pacienteId?: string
): Promise<ResultadoDelCliente[]> {
  const pubs = await publicadas(db, propietarioId, { tipo: "resultado", pacienteId });
  if (pubs.length === 0) return [];

  const cabeceras = await db.query<{
    id: string;
    estudio_id: string;
    paciente_id: string;
    explicacion_cliente: string;
    tipo_estudio: string;
    laboratorio: string | null;
    fecha: string | null;
    archivo_id: string | null;
  }>(
    `SELECT li.id, li.estudio_id, li.paciente_id, li.explicacion_cliente,
            e.tipo_estudio, e.laboratorio,
            COALESCE(e.fecha_resultado, e.fecha_muestra, e.fecha_solicitud)::text AS fecha,
            (SELECT a.id FROM archivos a WHERE a.estudio_lab_id = e.id ORDER BY a.creado_en LIMIT 1)
              AS archivo_id
       FROM exp_lab_interpretaciones li
       JOIN exp_estudios_lab e ON e.id = li.estudio_id
      WHERE li.id = ANY($1::uuid[])`,
    [pubs.map((p) => p.referenciaId)]
  );

  const estudioIds = cabeceras.rows.map((c) => c.estudio_id);
  const valores = estudioIds.length
    ? await db.query<FilaValor>(
        `SELECT r.estudio_id,
                COALESCE(an.nombre, r.analito_texto) AS analito,
                r.valor::text, r.valor_texto, r.unidad,
                r.ref_min::text, r.ref_max::text, r.bandera, r.orden
           FROM exp_lab_resultados r
           LEFT JOIN exp_analitos an ON an.id = r.analito_id
          WHERE r.estudio_id = ANY($1::uuid[])
          ORDER BY r.orden`,
        [estudioIds]
      )
    : { rows: [] as FilaValor[] };

  // EL ANTERIOR DE CADA ANALITO, para la tendencia. Una sola consulta
  // para todos: con una por valor, un hemograma de veinte analitos
  // haría veinte viajes a la base.
  const anteriores = new Map<string, number>();
  if (pacienteId && estudioIds.length) {
    const prev = await db.query<{ analito: string; valor: string | null }>(
      `SELECT DISTINCT ON (COALESCE(an.nombre, r.analito_texto))
              COALESCE(an.nombre, r.analito_texto) AS analito, r.valor::text
         FROM exp_lab_resultados r
         JOIN exp_estudios_lab e ON e.id = r.estudio_id
         LEFT JOIN exp_analitos an ON an.id = r.analito_id
        WHERE e.paciente_id = $1 AND NOT (e.id = ANY($2::uuid[]))
        ORDER BY COALESCE(an.nombre, r.analito_texto),
                 COALESCE(e.fecha_resultado, e.fecha_muestra, e.fecha_solicitud) DESC`,
      [pacienteId, estudioIds]
    );
    for (const p of prev.rows) {
      if (p.valor !== null) anteriores.set(p.analito, Number(p.valor));
    }
  }

  const porEstudio = new Map<string, ValorDeResultado[]>();
  for (const v of valores.rows) {
    const numero = v.valor === null ? null : Number(v.valor);
    const refMin = v.ref_min === null ? null : Number(v.ref_min);
    const refMax = v.ref_max === null ? null : Number(v.ref_max);
    const anterior = v.analito ? anteriores.get(v.analito) : undefined;
    let tendencia: ValorDeResultado["tendencia"] = null;
    if (numero !== null && anterior !== undefined) {
      // 2 % de margen: un cambio por debajo de eso es ruido de medición
      // y dibujar una flecha ahí es decir algo que no pasó.
      const dif = numero - anterior;
      const margen = Math.abs(anterior) * 0.02;
      tendencia = dif > margen ? "sube" : dif < -margen ? "baja" : "igual";
    }
    const lista = porEstudio.get(v.estudio_id) ?? [];
    lista.push({
      analito: v.analito ?? "—",
      valor: v.valor ?? v.valor_texto,
      unidad: v.unidad,
      refMin,
      refMax,
      bandera: v.bandera,
      estado: estadoDelValor(numero, refMin, refMax),
      tendencia,
    });
    porEstudio.set(v.estudio_id, lista);
  }

  const porId = new Map(cabeceras.rows.map((c) => [c.id, c]));
  return pubs
    .map((p) => {
      const c = porId.get(p.referenciaId);
      if (!c) return null;
      return {
        interpretacionId: c.id,
        estudioId: c.estudio_id,
        pacienteId: c.paciente_id,
        tipoEstudio: c.tipo_estudio,
        fecha: c.fecha,
        laboratorio: c.laboratorio,
        comentario: c.explicacion_cliente,
        valores: porEstudio.get(c.estudio_id) ?? [],
        vistoEn: p.vistoEn,
        publicadoEn: p.publicadoEn,
        archivoId: c.archivo_id,
      };
    })
    .filter((x): x is ResultadoDelCliente => x !== null)
    // EL ÚLTIMO ANÁLISIS, ARRIBA — por la fecha del ESTUDIO y no por
    // cuándo la clínica lo publicó. `publicadas` viene ordenada por
    // `publicado_en`, y publicar dos resultados juntos —lo normal al
    // revisar un paciente— les da el mismo instante: el orden entre
    // ellos quedaba a criterio del planificador, y en la pantalla se
    // veía el hemograma del año pasado encima del de esta semana.
    .sort((a, b) => {
      const fa = a.fecha ?? a.publicadoEn ?? "";
      const fb = b.fecha ?? b.publicadoEn ?? "";
      if (fa !== fb) return fa < fb ? 1 : -1;
      // Empate de fecha: el publicado más tarde primero, y si también
      // empata, el id, para que dos corridas den la misma lista.
      const pa = a.publicadoEn ?? "";
      const pb = b.publicadoEn ?? "";
      if (pa !== pb) return pa < pb ? 1 : -1;
      return a.interpretacionId < b.interpretacionId ? 1 : -1;
    });
}

export interface PuntoDeEvolucion {
  fecha: string;
  valor: number;
}

export interface EvolucionDeAnalito {
  analito: string;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  puntos: PuntoDeEvolucion[];
  /** Lo que el médico escribió sobre el último. */
  queSignifica: string | null;
}

/**
 * La evolución de un analito (pantalla 11).
 *
 * SOLO CON DOS O MÁS PUNTOS, como pide el punto 5: un gráfico de un
 * punto no es una evolución, es un punto.
 *
 * Y solo de ESTUDIOS PUBLICADOS: la pantalla la abre el cliente, y
 * mostrarle el valor de un estudio que el médico no publicó sería
 * publicarlo por la puerta de atrás.
 */
export async function evolucionDeAnalito(
  db: PoolClient,
  propietarioId: string,
  pacienteId: string,
  analito: string
): Promise<EvolucionDeAnalito | null> {
  const pubs = await publicadas(db, propietarioId, { tipo: "resultado", pacienteId });
  if (pubs.length === 0) return null;

  const r = await db.query<{
    fecha: string | null;
    valor: string | null;
    unidad: string | null;
    ref_min: string | null;
    ref_max: string | null;
    comentario: string | null;
  }>(
    `SELECT COALESCE(e.fecha_resultado, e.fecha_muestra, e.fecha_solicitud)::text AS fecha,
            res.valor::text, res.unidad, res.ref_min::text, res.ref_max::text,
            li.explicacion_cliente AS comentario
       FROM exp_lab_interpretaciones li
       JOIN exp_estudios_lab e ON e.id = li.estudio_id
       JOIN exp_lab_resultados res ON res.estudio_id = e.id
       LEFT JOIN exp_analitos an ON an.id = res.analito_id
      WHERE li.id = ANY($1::uuid[])
        AND e.paciente_id = $2
        AND lower(COALESCE(an.nombre, res.analito_texto)) = lower($3)
        AND res.valor IS NOT NULL
      ORDER BY COALESCE(e.fecha_resultado, e.fecha_muestra, e.fecha_solicitud)`,
    [pubs.map((p) => p.referenciaId), pacienteId, analito]
  );
  if (r.rows.length < 2) return null;

  const ultimo = r.rows[r.rows.length - 1];
  return {
    analito,
    unidad: ultimo.unidad,
    refMin: ultimo.ref_min === null ? null : Number(ultimo.ref_min),
    refMax: ultimo.ref_max === null ? null : Number(ultimo.ref_max),
    puntos: r.rows
      .filter((f) => f.fecha !== null && f.valor !== null)
      .map((f) => ({ fecha: f.fecha!, valor: Number(f.valor) })),
    queSignifica: ultimo.comentario,
  };
}

export async function marcarResultadoVisto(
  db: PoolClient,
  propietarioId: string,
  interpretacionId: string
): Promise<void> {
  await marcarVisto(db, propietarioId, "resultado", interpretacionId);
}
