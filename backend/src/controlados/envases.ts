import { PoolClient } from "pg";
import { registrarMovimiento } from "../inventario/movimientos";
import {
  aUnidadBase,
  aUnidadDeControl,
  escribirAsiento,
  exigirColegiatura,
  productoControlado,
  ProductoControlado,
} from "./libro";

// ---------------------------------------------------------------------
// LOS FRASCOS ABIERTOS (§6 del prompt 19)
//
// Un frasco de ketamina de 10 mL a 50 mg/mL son 500 mg de sustancia.
// Se abre una vez y se usa en cinco pacientes a lo largo de la semana;
// lo que sobra se desecha delante de un testigo.
//
// LA CONTABILIDAD, QUE ES LA DECISIÓN DE FONDO DE ESTE ARCHIVO:
//
//   · **abrir un frasco NO escribe en el libro.** La sustancia sigue
//     entera en la clínica: lo único que cambió es que el vidrio está
//     destapado. Si la apertura escribiera una salida, el saldo diría
//     que no hay ketamina mientras el frasco está sobre la mesa;
//   · **cada administración sí**: esos 72 mg se fueron al paciente, y
//     salen del libro y del stock;
//   · **el sobrante se va con el desecho**, no con el cierre: cerrar es
//     el acto administrativo, desechar es el que mueve la sustancia.
//
// Así, por cada frasco: 500 mg entraron, y la suma de administraciones
// más desecho da 500 mg. Nada se cuenta dos veces y nada se pierde.
//
// LA SALIDA DE STOCK VA SIEMPRE POR `registrarMovimiento`, que es el
// único camino del inventario y el que escribe el asiento del libro en
// la misma transacción. Este módulo no inserta en `inv_lotes` ni en
// `ctl_libro` por su cuenta.
// ---------------------------------------------------------------------

export class EnvaseNoDisponible extends Error {
  constructor(
    mensaje: string,
    readonly motivo:
      | "no_controlado"
      | "no_existe"
      | "cerrado"
      | "sin_contenido"
      | "sin_testigo"
      | "sin_concentracion"
  ) {
    super(mensaje);
  }
}

export interface EnvaseAbierto {
  id: string;
  codigo: string;
  productoId: string;
  producto: string;
  loteId: string;
  lote: string;
  contenidoInicial: number;
  contenidoRestante: number;
  unidad: string;
  abiertoEn: string;
  abiertoPorNombre: string | null;
  venceEn: string | null;
  /** Pasó el plazo de uso configurado o el vencimiento del lote. */
  vencido: boolean;
  /** Tiene un desecho esperando testigo: no se puede cerrar todavía. */
  desechoPendiente: boolean;
}

/** Los días que un frasco abierto sigue sirviendo, según la clínica. */
async function diasDeApertura(db: PoolClient, tenantId: string): Promise<number> {
  const r = await db.query<{ dias: number }>(
    `SELECT dias_envase_abierto AS dias FROM ctl_configuracion WHERE tenant_id = $1`,
    [tenantId]
  );
  // 28 días es el valor por omisión de `ctl_configuracion`. Se repite
  // acá porque una clínica sin configuración no puede quedarse sin
  // plazo: sin plazo, un frasco abierto no vence nunca.
  return r.rows[0]?.dias ?? 28;
}

/**
 * Abre un frasco. **No mueve stock ni escribe en el libro.**
 *
 * El contenido se calcula del factor de la presentación —cuántas
 * unidades base trae el frasco— y de la concentración del producto. Sin
 * concentración, cuando el libro se lleva en otra unidad que el
 * inventario, **se niega**: inventar el factor daría cantidades falsas
 * en el libro de una autoridad.
 */
export async function abrirEnvase(
  db: PoolClient,
  tenantId: string,
  datos: {
    productoId: string;
    loteId: string;
    presentacionId?: string | null;
    /** En unidad de control, si quien abre lo sabe mejor que el catálogo. */
    contenidoInicial?: number | null;
    personaId: string;
    codigo?: string | null;
  }
): Promise<{ id: string; codigo: string; contenido: number; unidad: string; venceEn: string }> {
  const p = await productoControlado(db, datos.productoId);
  if (!p) {
    throw new EnvaseNoDisponible(
      "Ese producto no tiene sustancia controlada: los frascos abiertos se llevan solo para los controlados.",
      "no_controlado"
    );
  }
  await exigirColegiatura(db, datos.personaId, "abrir un frasco de");

  let contenido = datos.contenidoInicial ?? null;
  if (contenido === null && datos.presentacionId) {
    const pres = await db.query<{ factor: string }>(
      `SELECT factor FROM inv_presentaciones WHERE id = $1 AND producto_id = $2`,
      [datos.presentacionId, datos.productoId]
    );
    if (pres.rows[0]) contenido = aUnidadDeControl(p, Number(pres.rows[0].factor));
  }
  if (contenido === null || !(contenido > 0)) {
    throw new EnvaseNoDisponible(
      `No se sabe cuánto trae el frasco de ${p.nombre}. Hay que elegir su presentación o escribir el contenido en ${p.unidadControl}.`,
      "sin_contenido"
    );
  }
  if (p.unidadControl !== p.unidadBase && !p.sustanciaPorUnidadBase) {
    throw new EnvaseNoDisponible(
      `${p.nombre} se inventaría en ${p.unidadBase} y su libro se lleva en ${p.unidadControl}, y falta cuánta sustancia hay por ${p.unidadBase}. Hay que cargarlo en la ficha del producto antes de abrir un frasco.`,
      "sin_concentracion"
    );
  }

  const dias = await diasDeApertura(db, tenantId);
  const r = await db.query<{ id: string; codigo: string; vence_en: string }>(
    `INSERT INTO ctl_envases
       (tenant_id, producto_id, lote_id, codigo, contenido_inicial, contenido_restante,
        abierto_por, vence_en)
     VALUES ($1,$2,$3,
       /* EL CÓDIGO LO PONE LA BASE SI NADIE LO DA: «el frasco 3» es como
          se nombra en voz alta, y contarlos acá evita que dos personas
          abran el «3» a la vez. */
       COALESCE($4, (SELECT 'F' || (count(*) + 1)::text FROM ctl_envases
                      WHERE tenant_id = $1 AND lote_id = $3)),
       $5, $5, $6,
       /* El menor de los dos: el plazo de apertura y el vencimiento del
          lote. Un frasco abierto no sobrevive a su propio lote. */
       LEAST(
         (CURRENT_DATE + ($7 || ' days')::interval)::date,
         COALESCE((SELECT l.vencimiento_efectivo FROM inv_lotes l WHERE l.id = $3),
                  (CURRENT_DATE + ($7 || ' days')::interval)::date)
       ))
     RETURNING id, codigo, vence_en::text`,
    [tenantId, datos.productoId, datos.loteId, datos.codigo ?? null, contenido, datos.personaId, dias]
  );
  return {
    id: r.rows[0].id,
    codigo: r.rows[0].codigo,
    contenido,
    unidad: p.unidadControl,
    venceEn: r.rows[0].vence_en,
  };
}

/** Los frascos abiertos de la clínica, con lo que les queda. */
export async function envasesAbiertos(
  db: PoolClient,
  tenantId: string,
  productoId?: string
): Promise<EnvaseAbierto[]> {
  const r = await db.query<{
    id: string;
    codigo: string;
    producto_id: string;
    producto: string;
    lote_id: string;
    lote: string;
    contenido_inicial: string;
    contenido_restante: string;
    unidad: string;
    abierto_en: string;
    abierto_por_nombre: string | null;
    vence_en: string | null;
    vencido: boolean;
    desecho_pendiente: boolean;
  }>(
    `SELECT e.id, e.codigo, e.producto_id, p.nombre AS producto,
            e.lote_id, l.numero AS lote,
            e.contenido_inicial::text, e.contenido_restante::text,
            COALESCE(p.unidad_control, p.unidad_base) AS unidad,
            e.abierto_en::text, per.nombre AS abierto_por_nombre,
            e.vence_en::text,
            (e.vence_en IS NOT NULL AND e.vence_en < CURRENT_DATE) AS vencido,
            EXISTS (SELECT 1 FROM ctl_desechos_pendientes d
                     WHERE d.envase_id = e.id AND d.estado = 'pendiente') AS desecho_pendiente
       FROM ctl_envases e
       JOIN inv_productos p ON p.id = e.producto_id
       JOIN inv_lotes l ON l.id = e.lote_id
       LEFT JOIN personas per ON per.id = e.abierto_por
      WHERE e.tenant_id = $1 AND e.estado = 'abierto'
        AND ($2::uuid IS NULL OR e.producto_id = $2::uuid)
      ORDER BY e.vence_en NULLS LAST, e.abierto_en`,
    [tenantId, productoId ?? null]
  );
  return r.rows.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    productoId: f.producto_id,
    producto: f.producto,
    loteId: f.lote_id,
    lote: f.lote,
    contenidoInicial: Number(f.contenido_inicial),
    contenidoRestante: Number(f.contenido_restante),
    unidad: f.unidad,
    abiertoEn: f.abierto_en,
    abiertoPorNombre: f.abierto_por_nombre,
    venceEn: f.vence_en,
    vencido: f.vencido,
    desechoPendiente: f.desecho_pendiente,
  }));
}

async function leerEnvase(
  db: PoolClient,
  tenantId: string,
  envaseId: string
): Promise<{
  id: string;
  producto_id: string;
  lote_id: string;
  codigo: string;
  restante: number;
  estado: string;
  p: ProductoControlado;
}> {
  const r = await db.query<{
    id: string;
    producto_id: string;
    lote_id: string;
    codigo: string;
    contenido_restante: string;
    estado: string;
  }>(
    `SELECT id, producto_id, lote_id, codigo, contenido_restante::text, estado
       FROM ctl_envases WHERE id = $1 AND tenant_id = $2
       /* SERIALIZA dos administraciones del mismo frasco: sin esto, dos
          médicos leerían el mismo resto y los dos lo encontrarían
          suficiente. */
       FOR UPDATE`,
    [envaseId, tenantId]
  );
  const f = r.rows[0];
  if (!f) throw new EnvaseNoDisponible("Ese frasco no existe.", "no_existe");
  if (f.estado !== "abierto") {
    throw new EnvaseNoDisponible(`El frasco ${f.codigo} ya está cerrado.`, "cerrado");
  }
  const p = await productoControlado(db, f.producto_id);
  if (!p) {
    throw new EnvaseNoDisponible(
      "El producto de ese frasco ya no tiene sustancia controlada.",
      "no_controlado"
    );
  }
  return { ...f, restante: Number(f.contenido_restante), p };
}

/**
 * Administra una dosis desde un frasco abierto.
 *
 * Descuenta del frasco Y del stock, y deja el asiento de
 * `administracion` en el libro —todo en la transacción que recibe—.
 */
export async function administrarDesdeEnvase(
  db: PoolClient,
  tenantId: string,
  datos: {
    envaseId: string;
    /** En unidad de control: los mg o mL que recibió el paciente. */
    dosis: number;
    via?: string | null;
    atencionId?: string | null;
    pacienteId?: string | null;
    personaId: string;
    bodegaId: string;
  }
): Promise<{ restante: number; unidad: string; movimientoId: string }> {
  const e = await leerEnvase(db, tenantId, datos.envaseId);
  await exigirColegiatura(db, datos.personaId, "administrar");
  if (!(datos.dosis > 0)) {
    throw new EnvaseNoDisponible("La dosis tiene que ser mayor que cero.", "sin_contenido");
  }
  if (datos.dosis > e.restante) {
    throw new EnvaseNoDisponible(
      `Al frasco ${e.codigo} le quedan ${e.restante} ${e.p.unidadControl} y la dosis es de ${datos.dosis}. Si hizo falta otro frasco, hay que abrirlo y registrar las dos dosis.`,
      "sin_contenido"
    );
  }

  const movs = await registrarMovimiento(db, tenantId, {
    tipo: "atencion",
    productoId: e.producto_id,
    bodegaId: datos.bodegaId,
    loteId: e.lote_id,
    cantidadBase: aUnidadBase(e.p, datos.dosis),
    pacienteId: datos.pacienteId ?? undefined,
    atencionId: datos.atencionId ?? undefined,
    personaId: datos.personaId,
    motivoDetalle: datos.via
      ? `Administrado por vía ${datos.via} desde el frasco ${e.codigo}`
      : `Administrado desde el frasco ${e.codigo}`,
    controlados: { envaseId: e.id },
  });

  const r = await db.query<{ contenido_restante: string }>(
    `UPDATE ctl_envases SET contenido_restante = contenido_restante - $2
      WHERE id = $1 RETURNING contenido_restante::text`,
    [e.id, datos.dosis]
  );
  return {
    restante: Number(r.rows[0].contenido_restante),
    unidad: e.p.unidadControl,
    movimientoId: movs[0]?.id ?? "",
  };
}

/**
 * Cierra un frasco y desecha lo que sobra.
 *
 * **SIN TESTIGO NO SE DESECHA.** Queda una solicitud en
 * `ctl_desechos_pendientes`, el frasco sigue abierto y la alerta lo
 * muestra. Es a propósito: mientras nadie vio tirar el sobrante, esa
 * sustancia sigue estando, y el libro tiene que decir que está. Un
 * desecho anotado sin testigo sería un saldo que baja porque alguien lo
 * escribió solo, que es justo lo que un libro de control existe para
 * impedir.
 *
 * Un frasco vacío se cierra sin testigo: no hay nada que desechar.
 */
export async function cerrarEnvase(
  db: PoolClient,
  tenantId: string,
  datos: {
    envaseId: string;
    personaId: string;
    testigoId?: string | null;
    motivo?: string | null;
    bodegaId: string;
    documento?: string | null;
  }
): Promise<
  | { cerrado: true; desechado: number; unidad: string }
  | { cerrado: false; desechoPendienteId: string; cantidad: number; unidad: string }
> {
  const e = await leerEnvase(db, tenantId, datos.envaseId);

  if (e.restante <= 0) {
    await db.query(
      `UPDATE ctl_envases SET estado = 'cerrado', cerrado_en = now(), cerrado_por = $2
        WHERE id = $1`,
      [e.id, datos.personaId]
    );
    return { cerrado: true, desechado: 0, unidad: e.p.unidadControl };
  }

  if (!datos.testigoId) {
    const pend = await db.query<{ id: string }>(
      `INSERT INTO ctl_desechos_pendientes
         (tenant_id, producto_id, lote_id, envase_id, cantidad, unidad, motivo, solicitado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [
        tenantId,
        e.producto_id,
        e.lote_id,
        e.id,
        e.restante,
        e.p.unidadControl,
        datos.motivo ?? `Sobrante del frasco ${e.codigo}`,
        datos.personaId,
      ]
    );
    return {
      cerrado: false,
      desechoPendienteId: pend.rows[0].id,
      cantidad: e.restante,
      unidad: e.p.unidadControl,
    };
  }

  if (datos.testigoId === datos.personaId) {
    throw new EnvaseNoDisponible(
      "El testigo tiene que ser otra persona: nadie puede atestiguar su propio desecho.",
      "sin_testigo"
    );
  }

  await desecharSobrante(db, tenantId, {
    productoId: e.producto_id,
    loteId: e.lote_id,
    envaseId: e.id,
    cantidadControl: e.restante,
    personaId: datos.personaId,
    testigoId: datos.testigoId,
    motivo: datos.motivo ?? `Sobrante del frasco ${e.codigo}`,
    bodegaId: datos.bodegaId,
    documento: datos.documento ?? null,
    producto: e.p,
  });

  await db.query(
    `UPDATE ctl_envases SET estado = 'cerrado', cerrado_en = now(), cerrado_por = $2,
            contenido_restante = 0
      WHERE id = $1`,
    [e.id, datos.personaId]
  );
  return { cerrado: true, desechado: e.restante, unidad: e.p.unidadControl };
}

/** El desecho, por el único camino: una merma de inventario con testigo. */
async function desecharSobrante(
  db: PoolClient,
  tenantId: string,
  datos: {
    productoId: string;
    loteId: string;
    envaseId: string | null;
    cantidadControl: number;
    personaId: string;
    testigoId: string;
    motivo: string;
    bodegaId: string;
    documento: string | null;
    producto: ProductoControlado;
  }
): Promise<void> {
  await registrarMovimiento(db, tenantId, {
    tipo: "merma",
    productoId: datos.productoId,
    bodegaId: datos.bodegaId,
    loteId: datos.loteId,
    cantidadBase: aUnidadBase(datos.producto, datos.cantidadControl),
    personaId: datos.personaId,
    motivoDetalle: datos.motivo,
    controlados: {
      envaseId: datos.envaseId,
      testigoId: datos.testigoId,
      documento: datos.documento,
    },
  });
}

export interface DesechoPendiente {
  id: string;
  producto: string;
  productoId: string;
  lote: string | null;
  envaseId: string | null;
  envaseCodigo: string | null;
  cantidad: number;
  unidad: string;
  motivo: string;
  solicitadoPor: string;
  solicitadoPorNombre: string | null;
  solicitadoEn: string;
}

export async function desechosPendientes(
  db: PoolClient,
  tenantId: string
): Promise<DesechoPendiente[]> {
  const r = await db.query<{
    id: string;
    producto: string;
    producto_id: string;
    lote: string | null;
    envase_id: string | null;
    envase_codigo: string | null;
    cantidad: string;
    unidad: string;
    motivo: string;
    solicitado_por: string;
    solicitado_por_nombre: string | null;
    solicitado_en: string;
  }>(
    `SELECT d.id, p.nombre AS producto, d.producto_id, l.numero AS lote,
            d.envase_id, e.codigo AS envase_codigo,
            d.cantidad::text, d.unidad, d.motivo,
            d.solicitado_por, per.nombre AS solicitado_por_nombre,
            d.solicitado_en::text
       FROM ctl_desechos_pendientes d
       JOIN inv_productos p ON p.id = d.producto_id
       LEFT JOIN inv_lotes l ON l.id = d.lote_id
       LEFT JOIN ctl_envases e ON e.id = d.envase_id
       LEFT JOIN personas per ON per.id = d.solicitado_por
      WHERE d.tenant_id = $1 AND d.estado = 'pendiente'
      ORDER BY d.solicitado_en`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    producto: f.producto,
    productoId: f.producto_id,
    lote: f.lote,
    envaseId: f.envase_id,
    envaseCodigo: f.envase_codigo,
    cantidad: Number(f.cantidad),
    unidad: f.unidad,
    motivo: f.motivo,
    solicitadoPor: f.solicitado_por,
    solicitadoPorNombre: f.solicitado_por_nombre,
    solicitadoEn: f.solicitado_en,
  }));
}

/**
 * El testigo confirma: ahí sí sale del libro.
 *
 * Quien confirma **no puede ser quien pidió** el desecho. Es la razón
 * de ser del testigo, y se comprueba en la base de datos y no en la
 * pantalla.
 */
export async function confirmarDesecho(
  db: PoolClient,
  tenantId: string,
  datos: { desechoId: string; testigoId: string; bodegaId: string }
): Promise<{ cantidad: number; unidad: string; producto: string }> {
  const r = await db.query<{
    producto_id: string;
    lote_id: string | null;
    envase_id: string | null;
    cantidad: string;
    unidad: string;
    motivo: string;
    solicitado_por: string;
    producto: string;
  }>(
    `SELECT d.producto_id, d.lote_id, d.envase_id, d.cantidad::text, d.unidad, d.motivo,
            d.solicitado_por, p.nombre AS producto
       FROM ctl_desechos_pendientes d
       JOIN inv_productos p ON p.id = d.producto_id
      WHERE d.id = $1 AND d.tenant_id = $2 AND d.estado = 'pendiente'
      FOR UPDATE OF d`,
    [datos.desechoId, tenantId]
  );
  const d = r.rows[0];
  if (!d) {
    throw new EnvaseNoDisponible(
      "Ese desecho ya no está pendiente: alguien lo confirmó o lo rechazó.",
      "no_existe"
    );
  }
  if (d.solicitado_por === datos.testigoId) {
    throw new EnvaseNoDisponible(
      "No puede ser testigo de su propio desecho: lo confirma otra persona con el permiso de testigo.",
      "sin_testigo"
    );
  }
  const p = await productoControlado(db, d.producto_id);
  if (!p) {
    throw new EnvaseNoDisponible(
      "El producto de ese desecho ya no tiene sustancia controlada.",
      "no_controlado"
    );
  }

  if (d.lote_id) {
    await desecharSobrante(db, tenantId, {
      productoId: d.producto_id,
      loteId: d.lote_id,
      envaseId: d.envase_id,
      cantidadControl: Number(d.cantidad),
      personaId: d.solicitado_por,
      testigoId: datos.testigoId,
      motivo: d.motivo,
      bodegaId: datos.bodegaId,
      documento: null,
      producto: p,
    });
  } else {
    // SIN LOTE no hay stock del que descontar —es un sobrante que ya no
    // está en ningún lote—, pero el libro igual lo tiene que decir.
    await escribirAsiento(db, {
      tenantId,
      productoId: d.producto_id,
      envaseId: d.envase_id,
      tipo: "desecho",
      cantidad: -Number(d.cantidad),
      unidad: d.unidad,
      responsableId: d.solicitado_por,
      testigoId: datos.testigoId,
      motivo: d.motivo,
    });
  }

  await db.query(
    `UPDATE ctl_desechos_pendientes
        SET estado = 'confirmado', resuelto_por = $2, resuelto_en = now()
      WHERE id = $1`,
    [datos.desechoId, datos.testigoId]
  );
  if (d.envase_id) {
    await db.query(
      `UPDATE ctl_envases
          SET estado = 'cerrado', cerrado_en = now(), cerrado_por = $2, contenido_restante = 0
        WHERE id = $1 AND estado = 'abierto'`,
      [d.envase_id, datos.testigoId]
    );
  }
  return { cantidad: Number(d.cantidad), unidad: d.unidad, producto: d.producto };
}

/** El testigo se niega: el sobrante sigue estando y el frasco abierto. */
export async function rechazarDesecho(
  db: PoolClient,
  tenantId: string,
  datos: { desechoId: string; personaId: string; motivo?: string | null }
): Promise<void> {
  const r = await db.query(
    `UPDATE ctl_desechos_pendientes
        SET estado = 'rechazado', resuelto_por = $3, resuelto_en = now(),
            motivo = motivo || coalesce(' — rechazado: ' || $4, ' — rechazado')
      WHERE id = $1 AND tenant_id = $2 AND estado = 'pendiente'`,
    [datos.desechoId, tenantId, datos.personaId, datos.motivo ?? null]
  );
  if (r.rowCount === 0) {
    throw new EnvaseNoDisponible("Ese desecho ya no está pendiente.", "no_existe");
  }
}
