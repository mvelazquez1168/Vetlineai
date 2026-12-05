import { PoolClient } from "pg";
import { hoyEnLaClinica } from "../fecha";
import { escribirAsiento, saldosDelLibro } from "./libro";

// ---------------------------------------------------------------------
// LOS ARQUEOS (§8 del prompt 19)
//
// Alguien abre el armario, cuenta frasco por frasco y lo compara con lo
// que dice el libro. Lo que no cuadra se justifica y se corrige con un
// asiento de ajuste, que lleva su motivo y su responsable.
//
// POR QUÉ EL ARQUEO NO CORRIGE EL SALDO POR SÍ MISMO.
//
// El trigger de `ctl_libro` deja el asiento de tipo `arqueo` con el
// saldo SIN tocar: un arqueo es una declaración de lo que se contó, no
// un movimiento de sustancia. Lo que mueve el saldo es el `ajuste` que
// se escribe después, con `controlados.ajustar` y una justificación
// escrita. Así, en el libro se lee la historia completa: «el 5 de
// diciembre se contaron 430 mg y el libro decía 500; se ajustaron −70
// porque se cayó un frasco». Un arqueo que corrigiera solo borraría la
// mitad de esa frase.
//
// EL TESTIGO ES OBLIGATORIO para cerrar: contar sola la persona que
// administra es exactamente el control que un arqueo viene a dar.
// ---------------------------------------------------------------------

export class ArqueoNoValido extends Error {
  constructor(
    mensaje: string,
    readonly motivo:
      | "no_existe"
      | "cerrado"
      | "sin_testigo"
      | "sin_justificacion"
      | "sin_contar"
      | "testigo_igual"
  ) {
    super(mensaje);
  }
}

export interface LineaDeArqueo {
  id: string;
  productoId: string;
  producto: string;
  loteId: string | null;
  lote: string | null;
  envaseId: string | null;
  envaseCodigo: string | null;
  unidad: string;
  saldoLibro: number;
  contado: number | null;
  diferencia: number | null;
  justificacion: string | null;
  ajustado: boolean;
}

export interface Arqueo {
  id: string;
  estado: "abierto" | "cerrado" | "anulado";
  bodegaId: string | null;
  iniciadoPor: string | null;
  iniciadoPorNombre: string | null;
  iniciadoEn: string;
  testigoId: string | null;
  testigoNombre: string | null;
  cerradoEn: string | null;
  lineasConDiferencia: number;
  observaciones: string | null;
  lineas: LineaDeArqueo[];
}

/**
 * Abre un arqueo con una línea por producto, lote y frasco abierto.
 *
 * Las líneas se arman del libro y de los frascos abiertos, no del
 * inventario: lo que se arquea es la sustancia, y el frasco a medias es
 * una línea propia porque se cuenta aparte —«al frasco 2 le quedan 3,5
 * mL»—.
 */
export async function abrirArqueo(
  db: PoolClient,
  tenantId: string,
  datos: { personaId: string; bodegaId?: string | null; observaciones?: string | null }
): Promise<Arqueo> {
  const abierto = await db.query<{ id: string }>(
    `SELECT id FROM ctl_arqueos WHERE tenant_id = $1 AND estado = 'abierto' LIMIT 1`,
    [tenantId]
  );
  if (abierto.rows[0]) {
    // DOS ARQUEOS A LA VEZ NO: dos personas contando el mismo armario y
    // escribiendo dos diferencias distintas es peor que no contar.
    return (await verArqueo(db, tenantId, abierto.rows[0].id))!;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO ctl_arqueos (tenant_id, bodega_id, iniciado_por, observaciones)
     VALUES ($1,$2,$3,$4) RETURNING id`,
    [tenantId, datos.bodegaId ?? null, datos.personaId, datos.observaciones ?? null]
  );
  const arqueoId = r.rows[0].id;

  // 1. Una línea por producto y lote, con lo que dice el libro.
  const saldos = await saldosDelLibro(db, tenantId);
  for (const s of saldos) {
    await db.query(
      `INSERT INTO ctl_arqueo_lineas (arqueo_id, producto_id, lote_id, saldo_libro)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [arqueoId, s.productoId, s.loteId, s.saldo]
    );
  }

  // 2. Y una por frasco abierto, con lo que el frasco dice que le
  //    queda. No sale del libro: el libro lleva el saldo del lote, y
  //    dentro de ese lote puede haber dos frascos a medias.
  await db.query(
    `INSERT INTO ctl_arqueo_lineas (arqueo_id, producto_id, lote_id, envase_id, saldo_libro)
     SELECT $1, e.producto_id, e.lote_id, e.id, e.contenido_restante
       FROM ctl_envases e
      WHERE e.tenant_id = $2 AND e.estado = 'abierto'
     ON CONFLICT DO NOTHING`,
    [arqueoId, tenantId]
  );

  return (await verArqueo(db, tenantId, arqueoId))!;
}

export async function verArqueo(
  db: PoolClient,
  tenantId: string,
  arqueoId: string
): Promise<Arqueo | null> {
  const a = await db.query<{
    id: string;
    estado: Arqueo["estado"];
    bodega_id: string | null;
    iniciado_por: string | null;
    iniciado_por_nombre: string | null;
    iniciado_en: string;
    testigo_id: string | null;
    testigo_nombre: string | null;
    cerrado_en: string | null;
    lineas_con_diferencia: number;
    observaciones: string | null;
  }>(
    `SELECT a.id, a.estado, a.bodega_id, a.iniciado_por, per.nombre AS iniciado_por_nombre,
            a.iniciado_en::text, a.testigo_id, t.nombre AS testigo_nombre,
            a.cerrado_en::text, a.lineas_con_diferencia, a.observaciones
       FROM ctl_arqueos a
       LEFT JOIN personas per ON per.id = a.iniciado_por
       LEFT JOIN personas t ON t.id = a.testigo_id
      WHERE a.id = $1 AND a.tenant_id = $2`,
    [arqueoId, tenantId]
  );
  const f = a.rows[0];
  if (!f) return null;

  const l = await db.query<{
    id: string;
    producto_id: string;
    producto: string;
    lote_id: string | null;
    lote: string | null;
    envase_id: string | null;
    envase_codigo: string | null;
    unidad: string;
    saldo_libro: string;
    contado: string | null;
    diferencia: string | null;
    justificacion: string | null;
    ajustado: boolean;
  }>(
    `SELECT li.id, li.producto_id, p.nombre AS producto, li.lote_id, lo.numero AS lote,
            li.envase_id, e.codigo AS envase_codigo,
            COALESCE(p.unidad_control, p.unidad_base) AS unidad,
            li.saldo_libro::text, li.contado::text, li.diferencia::text,
            li.justificacion, (li.ajuste_libro_id IS NOT NULL) AS ajustado
       FROM ctl_arqueo_lineas li
       JOIN inv_productos p ON p.id = li.producto_id
       LEFT JOIN inv_lotes lo ON lo.id = li.lote_id
       LEFT JOIN ctl_envases e ON e.id = li.envase_id
      WHERE li.arqueo_id = $1
      ORDER BY p.nombre, lo.numero NULLS FIRST, e.codigo NULLS FIRST`,
    [arqueoId]
  );

  return {
    id: f.id,
    estado: f.estado,
    bodegaId: f.bodega_id,
    iniciadoPor: f.iniciado_por,
    iniciadoPorNombre: f.iniciado_por_nombre,
    iniciadoEn: f.iniciado_en,
    testigoId: f.testigo_id,
    testigoNombre: f.testigo_nombre,
    cerradoEn: f.cerrado_en,
    lineasConDiferencia: f.lineas_con_diferencia,
    observaciones: f.observaciones,
    lineas: l.rows.map((x) => ({
      id: x.id,
      productoId: x.producto_id,
      producto: x.producto,
      loteId: x.lote_id,
      lote: x.lote,
      envaseId: x.envase_id,
      envaseCodigo: x.envase_codigo,
      unidad: x.unidad,
      saldoLibro: Number(x.saldo_libro),
      contado: x.contado === null ? null : Number(x.contado),
      diferencia: x.diferencia === null ? null : Number(x.diferencia),
      justificacion: x.justificacion,
      ajustado: x.ajustado,
    })),
  };
}

/** Anota lo contado en una línea. La diferencia la calcula esta función. */
export async function contarLinea(
  db: PoolClient,
  tenantId: string,
  datos: { arqueoId: string; lineaId: string; contado: number; justificacion?: string | null }
): Promise<{ diferencia: number }> {
  const estado = await db.query<{ estado: string }>(
    `SELECT estado FROM ctl_arqueos WHERE id = $1 AND tenant_id = $2`,
    [datos.arqueoId, tenantId]
  );
  if (!estado.rows[0]) throw new ArqueoNoValido("Ese arqueo no existe.", "no_existe");
  if (estado.rows[0].estado !== "abierto") {
    throw new ArqueoNoValido(
      "El arqueo ya está cerrado: una corrección posterior se hace con un ajuste del libro.",
      "cerrado"
    );
  }

  const r = await db.query<{ diferencia: string }>(
    `UPDATE ctl_arqueo_lineas
        SET contado = $3,
            diferencia = $3 - saldo_libro,
            justificacion = COALESCE($4, justificacion)
      WHERE id = $2 AND arqueo_id = $1
      RETURNING diferencia::text`,
    [datos.arqueoId, datos.lineaId, datos.contado, datos.justificacion ?? null]
  );
  if (!r.rows[0]) throw new ArqueoNoValido("Esa línea no es de este arqueo.", "no_existe");

  await db.query(
    `UPDATE ctl_arqueos
        SET lineas_con_diferencia = (
              SELECT count(*) FROM ctl_arqueo_lineas
               WHERE arqueo_id = $1 AND diferencia IS NOT NULL AND diferencia <> 0)
      WHERE id = $1`,
    [datos.arqueoId]
  );
  return { diferencia: Number(r.rows[0].diferencia) };
}

/**
 * Cierra el arqueo: deja el asiento de arqueo de cada línea y el ajuste
 * de cada diferencia.
 *
 * Exige testigo distinto de quien contó, que **todas** las líneas estén
 * contadas, y **justificación en cada diferencia**. Un arqueo a medias
 * no dice nada, y una diferencia sin explicación es la que después nadie
 * puede responder.
 */
export async function cerrarArqueo(
  db: PoolClient,
  tenantId: string,
  datos: { arqueoId: string; personaId: string; testigoId: string; observaciones?: string | null }
): Promise<{ lineas: number; conDiferencia: number; ajustes: number }> {
  const arqueo = await verArqueo(db, tenantId, datos.arqueoId);
  if (!arqueo) throw new ArqueoNoValido("Ese arqueo no existe.", "no_existe");
  if (arqueo.estado !== "abierto") {
    throw new ArqueoNoValido("Ese arqueo ya estaba cerrado.", "cerrado");
  }
  if (!datos.testigoId) {
    throw new ArqueoNoValido(
      "Un arqueo se cierra con testigo: otra persona tiene que haber visto el conteo.",
      "sin_testigo"
    );
  }
  if (datos.testigoId === (arqueo.iniciadoPor ?? datos.personaId)) {
    throw new ArqueoNoValido(
      "El testigo tiene que ser otra persona que quien contó.",
      "testigo_igual"
    );
  }

  const sinContar = arqueo.lineas.filter((l) => l.contado === null);
  if (sinContar.length > 0) {
    throw new ArqueoNoValido(
      `Faltan ${sinContar.length} línea(s) por contar: ${sinContar
        .slice(0, 3)
        .map((l) => l.producto)
        .join(", ")}${sinContar.length > 3 ? "…" : ""}. Un arqueo a medias no sirve de arqueo.`,
      "sin_contar"
    );
  }
  const sinJustificar = arqueo.lineas.filter(
    (l) => (l.diferencia ?? 0) !== 0 && !l.justificacion?.trim()
  );
  if (sinJustificar.length > 0) {
    throw new ArqueoNoValido(
      `Hay ${sinJustificar.length} diferencia(s) sin justificar: ${sinJustificar
        .map((l) => l.producto)
        .slice(0, 3)
        .join(", ")}. Cada diferencia necesita su explicación escrita.`,
      "sin_justificacion"
    );
  }

  let ajustes = 0;
  for (const l of arqueo.lineas) {
    // 1. El asiento de arqueo: lo que se contó, sin tocar el saldo.
    await escribirAsiento(db, {
      tenantId,
      productoId: l.productoId,
      loteId: l.loteId,
      envaseId: l.envaseId,
      bodegaId: arqueo.bodegaId,
      tipo: "arqueo",
      cantidad: l.diferencia ?? 0,
      unidad: l.unidad,
      responsableId: arqueo.iniciadoPor,
      testigoId: datos.testigoId,
      motivo: `Arqueo: libro ${l.saldoLibro} ${l.unidad}, contado ${l.contado} ${l.unidad}`,
    });

    // 2. Y el ajuste, solo si hubo diferencia.
    if ((l.diferencia ?? 0) !== 0) {
      const asiento = await escribirAsiento(db, {
        tenantId,
        productoId: l.productoId,
        loteId: l.loteId,
        envaseId: l.envaseId,
        bodegaId: arqueo.bodegaId,
        tipo: "ajuste",
        cantidad: l.diferencia as number,
        unidad: l.unidad,
        responsableId: arqueo.iniciadoPor,
        testigoId: datos.testigoId,
        motivo: l.justificacion,
      });
      await db.query(`UPDATE ctl_arqueo_lineas SET ajuste_libro_id = $2 WHERE id = $1`, [
        l.id,
        asiento.id,
      ]);
      ajustes++;

      // EL FRASCO SE CORRIGE TAMBIÉN. Si se contaron 3,5 mL y el frasco
      // decía 4, el frasco queda en 3,5: lo contado es la verdad.
      if (l.envaseId) {
        await db.query(`UPDATE ctl_envases SET contenido_restante = $2 WHERE id = $1`, [
          l.envaseId,
          l.contado,
        ]);
      }
    }
  }

  await db.query(
    `UPDATE ctl_arqueos
        SET estado = 'cerrado', cerrado_en = now(), testigo_id = $2,
            observaciones = COALESCE($3, observaciones)
      WHERE id = $1`,
    [datos.arqueoId, datos.testigoId, datos.observaciones ?? null]
  );

  const conDiferencia = arqueo.lineas.filter((l) => (l.diferencia ?? 0) !== 0);
  if (conDiferencia.length > 0) {
    await avisarALaDireccion(db, tenantId, arqueo, conDiferencia, datos.testigoId);
  }

  return {
    lineas: arqueo.lineas.length,
    conDiferencia: arqueo.lineas.filter((l) => (l.diferencia ?? 0) !== 0).length,
    ajustes,
  };
}

/**
 * EL AVISO A LA DIRECCIÓN (§8), por el camino de siempre.
 *
 * `emitirNotificacion` y no un correo directo: así pasa por
 * `puedeEnviar()` —la franja horaria, el freno del arranque, la clínica
 * de demostración— y queda registrado en `notificaciones` como
 * cualquier otro aviso. Un segundo mecanismo de envío para esto sería
 * un camino sin ninguna de esas reglas.
 *
 * A QUIÉN: al responsable de controlados si la clínica lo configuró, y
 * si no a quien administra la clínica. Nunca a nadie: una diferencia que
 * no le llega a una persona no sirve de control.
 *
 * NO ROMPE EL CIERRE. El arqueo ya está cerrado y sus ajustes escritos
 * cuando esto corre; si el aviso falla —sin correo, sin destinatario—,
 * se anota y el cierre se mantiene. Perder el arqueo porque no se pudo
 * mandar un correo sería el peor intercambio posible.
 */
async function avisarALaDireccion(
  db: PoolClient,
  tenantId: string,
  arqueo: Arqueo,
  conDiferencia: LineaDeArqueo[],
  testigoId: string
): Promise<void> {
  // EL SAVEPOINT HACE CIERTO EL PÁRRAFO DE ARRIBA. Sin él, un error de
  // SQL acá aborta la transacción entera y el arqueo —ya cerrado y con
  // sus ajustes escritos— se cae con él. Se vio: una columna mal escrita
  // en la consulta de destinatarios tiró el cierre completo.
  await db.query("SAVEPOINT aviso_arqueo");
  try {
    // AL RESPONSABLE, Y SOLO A ÉL CUANDO ESTÁ CONFIGURADO.
    //
    // La primera versión mandaba al responsable Y a todos los
    // administradores: en la clínica de demostración eso fueron SEIS
    // correos por un arqueo, y se vio al sembrar los datos. Un aviso que
    // le llega a seis personas es un aviso que nadie siente suyo.
    //
    // Sin responsable configurado sí van todos los administradores: es
    // mejor que no le llegue a nadie, y la pantalla de configuración
    // pide ese dato justamente para esto.
    const destinatarios = await db.query<{ id: string }>(
      `WITH resp AS (
         SELECT responsable_id AS id FROM ctl_configuracion
          WHERE tenant_id = $1 AND responsable_id IS NOT NULL
       )
       SELECT p.id
         FROM personas p
        WHERE p.tenant_id = $1 AND p.estado = 'activo'
          AND (
            p.id = (SELECT id FROM resp)
            OR (NOT EXISTS (SELECT 1 FROM resp) AND p.es_admin_clinica)
          )`,
      [tenantId]
    );
    if (destinatarios.rows.length === 0) {
      console.warn(
        `[controlados] el arqueo ${arqueo.id} cerró con diferencias y la clínica no tiene a quién avisarle.`
      );
      return;
    }

    const { emitirNotificacion } = await import("../notificaciones");
    const testigo = await db.query<{ nombre: string }>(
      `SELECT nombre FROM personas WHERE id = $1`,
      [testigoId]
    );
    const datosCorreo = {
      // EN LA ZONA DE LA CLÍNICA (D-010): un arqueo cerrado a las 19:00
      // de Costa Rica se fecharía mañana si se leyera en UTC, y el
      // correo le diría al regente una fecha que no es la del conteo.
      cuando: await hoyEnLaClinica(db, tenantId),
      quienConto: arqueo.iniciadoPorNombre,
      testigo: testigo.rows[0]?.nombre ?? null,
      diferencias: conDiferencia.map((l) => ({
        producto: l.producto,
        lote: l.lote,
        libro: l.saldoLibro,
        contado: l.contado ?? 0,
        unidad: l.unidad,
        justificacion: l.justificacion,
      })),
    };

    for (const d of destinatarios.rows) {
      await emitirNotificacion(db, {
        tenantId,
        tipo: "arqueo_con_diferencia",
        destinatarioTipo: "medico",
        destinatarioId: d.id,
        asunto: `Arqueo de controlados con ${conDiferencia.length} diferencia(s)`,
        contenido: conDiferencia
          .map(
            (l) =>
              `${l.producto}${l.lote ? ` (lote ${l.lote})` : ""}: libro ${l.saldoLibro} ${
                l.unidad
              }, contado ${l.contado} ${l.unidad}`
          )
          .join("; "),
        datosCorreo,
      } as never);
    }
    await db.query("RELEASE SAVEPOINT aviso_arqueo");
  } catch (err) {
    await db.query("ROLLBACK TO SAVEPOINT aviso_arqueo").catch(() => {});
    console.error(`[controlados] no se pudo avisar la diferencia del arqueo ${arqueo.id}:`, err);
  }
}

export interface ArqueoEnHistorial {
  id: string;
  estado: string;
  iniciadoEn: string;
  cerradoEn: string | null;
  iniciadoPorNombre: string | null;
  testigoNombre: string | null;
  lineas: number;
  lineasConDiferencia: number;
}

export async function historialDeArqueos(
  db: PoolClient,
  tenantId: string,
  limite = 24
): Promise<ArqueoEnHistorial[]> {
  const r = await db.query<{
    id: string;
    estado: string;
    iniciado_en: string;
    cerrado_en: string | null;
    iniciado_por_nombre: string | null;
    testigo_nombre: string | null;
    lineas: string;
    lineas_con_diferencia: number;
  }>(
    `SELECT a.id, a.estado, a.iniciado_en::text, a.cerrado_en::text,
            per.nombre AS iniciado_por_nombre, t.nombre AS testigo_nombre,
            (SELECT count(*)::text FROM ctl_arqueo_lineas li WHERE li.arqueo_id = a.id) AS lineas,
            a.lineas_con_diferencia
       FROM ctl_arqueos a
       LEFT JOIN personas per ON per.id = a.iniciado_por
       LEFT JOIN personas t ON t.id = a.testigo_id
      WHERE a.tenant_id = $1
      ORDER BY a.iniciado_en DESC
      LIMIT $2`,
    [tenantId, limite]
  );
  return r.rows.map((f) => ({
    id: f.id,
    estado: f.estado,
    iniciadoEn: f.iniciado_en,
    cerradoEn: f.cerrado_en,
    iniciadoPorNombre: f.iniciado_por_nombre,
    testigoNombre: f.testigo_nombre,
    lineas: Number(f.lineas),
    lineasConDiferencia: f.lineas_con_diferencia,
  }));
}

/**
 * Cuándo toca el próximo arqueo, según la frecuencia de la clínica.
 *
 * `vencido` cuando pasó la fecha, y también cuando **nunca** se arqueó y
 * ya hay asientos en el libro: una clínica que lleva controlados y no
 * arqueó nunca está igual de atrasada que una que lo dejó pasar.
 */
export async function estadoDelArqueo(
  db: PoolClient,
  tenantId: string
): Promise<{
  frecuenciaDias: number;
  ultimoEn: string | null;
  proximoEn: string | null;
  vencido: boolean;
  diasDeAtraso: number;
}> {
  const r = await db.query<{
    frecuencia: number;
    ultimo: string | null;
    proximo: string | null;
    dias_atraso: string | null;
    hay_libro: boolean;
  }>(
    `WITH cfg AS (
       SELECT COALESCE((SELECT frecuencia_arqueo_dias FROM ctl_configuracion WHERE tenant_id = $1), 30) AS dias
     ), ult AS (
       SELECT max(cerrado_en) AS cerrado_en FROM ctl_arqueos
        WHERE tenant_id = $1 AND estado = 'cerrado'
     )
     SELECT cfg.dias AS frecuencia,
            ult.cerrado_en::text AS ultimo,
            (ult.cerrado_en::date + cfg.dias)::text AS proximo,
            GREATEST(0, CURRENT_DATE - (ult.cerrado_en::date + cfg.dias))::text AS dias_atraso,
            EXISTS (SELECT 1 FROM ctl_libro WHERE tenant_id = $1) AS hay_libro
       FROM cfg, ult`,
    [tenantId]
  );
  const f = r.rows[0];
  const nuncaPeroConLibro = f.ultimo === null && f.hay_libro;
  return {
    frecuenciaDias: f.frecuencia,
    ultimoEn: f.ultimo,
    proximoEn: f.proximo,
    vencido: nuncaPeroConLibro || Number(f.dias_atraso ?? 0) > 0,
    diasDeAtraso: Number(f.dias_atraso ?? 0),
  };
}
