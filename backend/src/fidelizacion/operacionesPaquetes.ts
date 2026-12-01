import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { registrarInteraccion } from "../crm/interacciones";
import { sumarDias } from "./paquetes";

// ---------------------------------------------------------------------
// OPERACIONES SOBRE UN PAQUETE VENDIDO — prompt 15b, §A5.
//
// Congelar, extender, transferir, cancelar y ajustar. Las cinco con
// permiso y con MOTIVO OBLIGATORIO, y las cinco dejan su asiento en
// `fid_paquete_operaciones`: nada se edita en silencio.
//
// ---------------------------------------------------------------------
// POR QUÉ EL MOTIVO ES OBLIGATORIO Y NO OPCIONAL
// ---------------------------------------------------------------------
//
// Todas estas operaciones mueven plata que el cliente ya pagó. Un
// paquete extendido tres veces sin motivo es un paquete que alguien
// regaló, y la clínica se enteraría al cerrar el año. Con el motivo,
// quien revisa puede ver «la mascota estuvo internada» y seguir.
// ---------------------------------------------------------------------

export class OperacionInvalida extends Error {}

async function asentar(
  db: PoolClient,
  tenantId: string,
  d: {
    paqueteId: string;
    tipo: "congelar" | "reactivar" | "extender" | "transferir" | "cancelar" | "ajustar" | "vencer";
    motivo: string;
    datos?: Record<string, unknown>;
    personaId?: string | null;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO fid_paquete_operaciones (tenant_id, paquete_id, tipo, motivo, datos, persona_id)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
    [tenantId, d.paqueteId, d.tipo, d.motivo, JSON.stringify(d.datos ?? {}), d.personaId ?? null]
  );
}

function exigirMotivo(motivo: string): string {
  const m = (motivo ?? "").trim();
  if (m.length < 4) {
    throw new OperacionInvalida(
      "Hace falta el motivo: es lo que permite revisar después por qué se tocó un paquete pagado."
    );
  }
  return m;
}

async function paquete(db: PoolClient, tenantId: string, id: string) {
  const r = await db.query<{
    id: string;
    estado: string;
    vence_en: string;
    congelado_desde: string | null;
    propietario_id: string;
    paciente_id: string | null;
    precio_cobrado: string;
    permite_congelar: boolean;
    permite_transferir: boolean;
    cancelacion: string;
    cancelacion_cargo_pct: string;
    al_vencer: string;
    al_vencer_pct: string | null;
    nombre: string;
  }>(
    `SELECT q.id, q.estado, q.vence_en::text, q.congelado_desde::text, q.propietario_id,
            q.paciente_id, q.precio_cobrado::text,
            pl.permite_congelar, pl.permite_transferir, pl.cancelacion,
            pl.cancelacion_cargo_pct::text, pl.al_vencer, pl.al_vencer_pct::text, pl.nombre
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
      WHERE q.id = $1 AND q.tenant_id = $2
      FOR UPDATE OF q`,
    [id, tenantId]
  );
  if (r.rowCount === 0) throw new OperacionInvalida("Ese paquete no existe.");
  return r.rows[0];
}

/**
 * Congela el paquete. La vigencia se extiende lo mismo que estuvo
 * congelado, y eso se hace al REACTIVAR: congelar no sabe cuánto va a
 * durar.
 */
export async function congelar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; motivo: string }
): Promise<{ estado: string }> {
  const motivo = exigirMotivo(d.motivo);
  const q = await paquete(db, tenantId, d.paqueteId);
  if (!q.permite_congelar) {
    throw new OperacionInvalida("Esa plantilla no permite congelar sus paquetes.");
  }
  if (q.estado !== "vigente") {
    throw new OperacionInvalida(`El paquete está «${q.estado}»: solo se congela uno vigente.`);
  }
  const hoy = await hoyEnLaClinica(db, tenantId);
  await db.query(
    `UPDATE fid_paquetes SET estado = 'congelado', congelado_desde = $2::date WHERE id = $1`,
    [d.paqueteId, hoy]
  );
  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "congelar",
    motivo,
    datos: { desde: hoy },
    personaId,
  });
  return { estado: "congelado" };
}

export async function reactivar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; motivo: string }
): Promise<{ estado: string; venceEn: string; diasExtendidos: number }> {
  const motivo = exigirMotivo(d.motivo);
  const q = await paquete(db, tenantId, d.paqueteId);
  if (q.estado !== "congelado") {
    throw new OperacionInvalida("Ese paquete no está congelado.");
  }
  const hoy = await hoyEnLaClinica(db, tenantId);
  const desde = q.congelado_desde ?? hoy;
  // LOS DÍAS CONGELADOS SE DEVUELVEN. Si el cliente no pudo usarlo
  // porque la mascota estaba internada, el tiempo no corre contra él.
  const dias = Math.max(
    0,
    Math.round(
      (new Date(hoy + "T00:00:00Z").getTime() - new Date(desde + "T00:00:00Z").getTime()) / 86400000
    )
  );
  const nuevoVence = sumarDias(q.vence_en, dias);
  await db.query(
    `UPDATE fid_paquetes SET estado = 'vigente', congelado_desde = NULL, vence_en = $2::date
      WHERE id = $1`,
    [d.paqueteId, nuevoVence]
  );
  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "reactivar",
    motivo,
    datos: { congeladoDesde: desde, dias, venceEn: nuevoVence },
    personaId,
  });
  return { estado: "vigente", venceEn: nuevoVence, diasExtendidos: dias };
}

export async function extender(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; dias: number; motivo: string }
): Promise<{ venceEn: string }> {
  const motivo = exigirMotivo(d.motivo);
  if (!Number.isInteger(d.dias) || d.dias <= 0) {
    throw new OperacionInvalida("Los días de extensión tienen que ser un número positivo.");
  }
  const q = await paquete(db, tenantId, d.paqueteId);
  if (q.estado === "cancelado") {
    throw new OperacionInvalida("Un paquete cancelado no se extiende.");
  }
  const nuevoVence = sumarDias(q.vence_en, d.dias);
  // UN PAQUETE VENCIDO QUE SE EXTIENDE VUELVE A ESTAR VIGENTE: es lo que
  // la clínica quiere decir cuando lo extiende.
  await db.query(
    `UPDATE fid_paquetes
        SET vence_en = $2::date,
            estado = CASE WHEN estado = 'vencido' THEN 'vigente' ELSE estado END
      WHERE id = $1`,
    [d.paqueteId, nuevoVence]
  );
  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "extender",
    motivo,
    datos: { dias: d.dias, venceEn: nuevoVence },
    personaId,
  });
  return { venceEn: nuevoVence };
}

/**
 * Transfiere el paquete a otra mascota o a otro cliente.
 *
 * AL OTRO CLIENTE SE LE TRANSFIERE EL PASIVO, no la plata: el paquete
 * sigue siendo el mismo con su saldo, y lo que cambia es quién puede
 * usarlo. Por eso queda asentado con los dos nombres: es el único
 * registro de que lo que se pagó una persona lo usa otra.
 */
export async function transferir(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; propietarioId?: string | null; pacienteId?: string | null; motivo: string }
): Promise<{ propietarioId: string; pacienteId: string | null }> {
  const motivo = exigirMotivo(d.motivo);
  const q = await paquete(db, tenantId, d.paqueteId);
  if (!q.permite_transferir) {
    throw new OperacionInvalida("Esa plantilla no permite transferir sus paquetes.");
  }
  if (q.estado !== "vigente" && q.estado !== "congelado") {
    throw new OperacionInvalida(`El paquete está «${q.estado}»: no se puede transferir.`);
  }
  if (!d.propietarioId && !d.pacienteId) {
    throw new OperacionInvalida("Hay que decir a quién se transfiere.");
  }

  const nuevoPropietario = d.propietarioId ?? q.propietario_id;
  let nuevoPaciente = d.pacienteId ?? q.paciente_id;

  if (d.pacienteId) {
    const pa = await db.query<{ propietario_id: string }>(
      `SELECT propietario_id FROM pacientes WHERE id = $1 AND tenant_id = $2`,
      [d.pacienteId, tenantId]
    );
    if (pa.rowCount === 0) throw new OperacionInvalida("Esa mascota no existe.");
    // LA MASCOTA Y EL CLIENTE TIENEN QUE SER COHERENTES: transferir a la
    // mascota de otro cliente sin cambiar el cliente dejaría un paquete
    // que el dueño de la mascota no puede usar.
    if (pa.rows[0].propietario_id !== nuevoPropietario) {
      throw new OperacionInvalida(
        "Esa mascota es de otro cliente. Transfiera también el cliente, o elija una mascota del mismo."
      );
    }
  }
  if (d.propietarioId && !d.pacienteId && q.paciente_id) {
    // Cambió el cliente y el paquete estaba atado a una mascota del
    // anterior: la mascota se suelta, porque ya no es de quien lo usa.
    nuevoPaciente = null;
  }

  await db.query(
    `UPDATE fid_paquetes SET propietario_id = $2, paciente_id = $3 WHERE id = $1`,
    [d.paqueteId, nuevoPropietario, nuevoPaciente]
  );
  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "transferir",
    motivo,
    datos: {
      de: { propietarioId: q.propietario_id, pacienteId: q.paciente_id },
      a: { propietarioId: nuevoPropietario, pacienteId: nuevoPaciente },
    },
    personaId,
  });
  return { propietarioId: nuevoPropietario, pacienteId: nuevoPaciente };
}

export interface Reembolso {
  valorNoConsumido: number;
  cargo: number;
  aDevolver: number;
  politica: string;
  explicacion: string;
}

/**
 * Lo que habría que devolver si se cancela. NO cancela nada.
 *
 * Se calcula aparte para poder mostrarlo ANTES de cancelar: el reembolso
 * de un paquete es la clase de número que el cliente discute en el
 * mostrador, y quien atiende tiene que poder decirlo antes de apretar.
 */
export async function calcularReembolso(
  db: PoolClient,
  tenantId: string,
  paqueteId: string
): Promise<Reembolso> {
  const q = await db.query<{
    cancelacion: string;
    cancelacion_cargo_pct: string;
    precio_cobrado: string;
  }>(
    `SELECT pl.cancelacion, pl.cancelacion_cargo_pct::text, q.precio_cobrado::text
       FROM fid_paquetes q JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
      WHERE q.id = $1 AND q.tenant_id = $2`,
    [paqueteId, tenantId]
  );
  if (q.rowCount === 0) throw new OperacionInvalida("Ese paquete no existe.");

  const s = await db.query<{ no_consumido: string }>(
    `SELECT COALESCE(sum((total - usado) * valor_referencia), 0)::text AS no_consumido
       FROM fid_paquete_saldos WHERE paquete_id = $1`,
    [paqueteId]
  );
  const noConsumido = Number(s.rows[0].no_consumido);
  const politica = q.rows[0].cancelacion;
  const pct = Number(q.rows[0].cancelacion_cargo_pct);

  if (politica === "sin_reembolso") {
    return {
      valorNoConsumido: noConsumido,
      cargo: noConsumido,
      aDevolver: 0,
      politica,
      explicacion:
        `La plantilla dice que no hay reembolso: el cliente no recupera los ` +
        `₡${Math.round(noConsumido).toLocaleString("es-CR")} que no usó.`,
    };
  }
  const cargo = politica === "completo" ? 0 : Math.round(noConsumido * (pct / 100) * 100) / 100;
  return {
    valorNoConsumido: noConsumido,
    cargo,
    aDevolver: Math.round((noConsumido - cargo) * 100) / 100,
    politica,
    explicacion:
      `Se devuelve el valor de referencia de lo que no se usó ` +
      `(₡${Math.round(noConsumido).toLocaleString("es-CR")})` +
      (cargo > 0 ? ` menos un cargo del ${pct} % (₡${Math.round(cargo).toLocaleString("es-CR")})` : "") +
      `. No se devuelve el precio completo del paquete: lo ya usado se usó.`,
  };
}

/**
 * Cancela el paquete.
 *
 * LA DEVOLUCIÓN NO SE HACE ACÁ. Esto deja el paquete cancelado, el
 * saldo congelado y el monto a devolver asentado; entregarlo —como nota
 * de crédito, como devolución en caja o como saldo a favor— es una
 * operación de plata y pasa por la caja o por la facturación, que es
 * donde está el control. Un módulo de fidelización que devuelva dinero
 * por su cuenta es un segundo camino al efectivo.
 *
 * Con `comoCredito`, sí se deja el saldo a favor: eso NO es entregar
 * dinero, es reconocer una deuda, y la caja ya sabe aplicarla.
 */
export async function cancelar(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; motivo: string; comoCredito?: boolean }
): Promise<{ reembolso: Reembolso; anticipoId: string | null }> {
  const motivo = exigirMotivo(d.motivo);
  const q = await paquete(db, tenantId, d.paqueteId);
  if (q.estado === "cancelado") throw new OperacionInvalida("Ese paquete ya está cancelado.");

  const reembolso = await calcularReembolso(db, tenantId, d.paqueteId);
  await db.query(`UPDATE fid_paquetes SET estado = 'cancelado' WHERE id = $1`, [d.paqueteId]);

  let anticipoId: string | null = null;
  if (d.comoCredito && reembolso.aDevolver > 0) {
    const a = await db.query<{ id: string }>(
      `INSERT INTO vta_anticipos (tenant_id, propietario_id, motivo, monto, estado)
       VALUES ($1,$2,$3,$4,'disponible') RETURNING id`,
      [
        tenantId,
        q.propietario_id,
        `Cancelación del paquete ${q.nombre}: ${motivo}`.slice(0, 200),
        reembolso.aDevolver,
      ]
    );
    anticipoId = a.rows[0].id;
  }

  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "cancelar",
    motivo,
    datos: { ...reembolso, comoCredito: Boolean(d.comoCredito), anticipoId },
    personaId,
  });
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: q.propietario_id,
    pacienteId: q.paciente_id,
    tipo: "paquete_cancelado",
    nota:
      `${q.nombre} cancelado: ${motivo}. ` +
      (anticipoId
        ? `Quedaron ₡${Math.round(reembolso.aDevolver).toLocaleString("es-CR")} a favor del cliente.`
        : `A devolver: ₡${Math.round(reembolso.aDevolver).toLocaleString("es-CR")}.`),
    origenTabla: "fid_paquetes",
    origenId: d.paqueteId,
    personaId,
  }).catch(() => {});

  return { reembolso, anticipoId };
}

/**
 * Ajusta el saldo de un componente a mano.
 *
 * ES EL ÚLTIMO RECURSO y por eso tiene su propio permiso: sirve para
 * arreglar un error —se cobró una sesión dos veces, el sistema estaba
 * caído y se anotó en papel— y queda como asiento con el antes y el
 * después.
 */
export async function ajustarSaldo(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { paqueteId: string; componenteId: string; usado: number; motivo: string }
): Promise<{ usado: number; total: number }> {
  const motivo = exigirMotivo(d.motivo);
  const s = await db.query<{ id: string; total: string; usado: string }>(
    `SELECT id, total::text, usado::text FROM fid_paquete_saldos
      WHERE paquete_id = $1 AND componente_id = $2 AND tenant_id = $3 FOR UPDATE`,
    [d.paqueteId, d.componenteId, tenantId]
  );
  if (s.rowCount === 0) throw new OperacionInvalida("Ese paquete no tiene ese componente.");
  const total = Number(s.rows[0].total);
  if (d.usado < 0 || d.usado > total) {
    throw new OperacionInvalida(`Lo usado tiene que estar entre 0 y ${total}.`);
  }
  await db.query(`UPDATE fid_paquete_saldos SET usado = $2 WHERE id = $1`, [s.rows[0].id, d.usado]);
  await asentar(db, tenantId, {
    paqueteId: d.paqueteId,
    tipo: "ajustar",
    motivo,
    datos: { componenteId: d.componenteId, antes: Number(s.rows[0].usado), despues: d.usado, total },
    personaId,
  });
  return { usado: d.usado, total };
}

export interface ResultadoVencimientos {
  vencidos: number;
  creditosOtorgados: number;
  montoEnCreditos: number;
}

/**
 * Vence los paquetes que llegaron a su fecha, aplicando la política de
 * cada plantilla.
 *
 * TRES POLÍTICAS, TRES CAMINOS:
 *
 *   · `se_pierde` — el paquete queda vencido y lo no usado se reconoce
 *     como ingreso por vencimiento (§A7). El cliente lo sabía: está en
 *     la pantalla y en el mensaje de la compra.
 *   · `credito` — lo no usado se convierte en saldo a favor, total o por
 *     un porcentaje. Es la política amable y la que menos reclamos trae.
 *   · `gracia` — se extiende la vigencia los días de gracia UNA vez. La
 *     segunda vez ya vence: si no, un paquete con gracia no vencería
 *     nunca y el pasivo quedaría abierto para siempre.
 */
export async function vencerLosQueCorresponden(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoVencimientos> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const r = await db.query<{
    id: string;
    propietario_id: string;
    paciente_id: string | null;
    nombre: string;
    al_vencer: string;
    al_vencer_pct: string | null;
    gracia_dias: number | null;
    no_consumido: string;
    ya_tuvo_gracia: boolean;
  }>(
    `SELECT q.id, q.propietario_id, q.paciente_id, pl.nombre, pl.al_vencer,
            pl.al_vencer_pct::text, pl.gracia_dias,
            COALESCE((SELECT sum((s.total - s.usado) * s.valor_referencia)
                        FROM fid_paquete_saldos s WHERE s.paquete_id = q.id), 0)::text AS no_consumido,
            EXISTS (SELECT 1 FROM fid_paquete_operaciones o
                     WHERE o.paquete_id = q.id AND o.tipo = 'extender'
                       AND o.motivo LIKE 'Período de gracia%') AS ya_tuvo_gracia
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
      WHERE q.tenant_id = $1 AND q.estado = 'vigente' AND q.vence_en < $2::date`,
    [tenantId, hoy]
  );

  let vencidos = 0;
  let creditos = 0;
  let monto = 0;

  for (const p of r.rows) {
    const noConsumido = Number(p.no_consumido);

    if (p.al_vencer === "gracia" && p.gracia_dias && !p.ya_tuvo_gracia) {
      const nuevo = sumarDias(hoy, p.gracia_dias);
      await db.query(`UPDATE fid_paquetes SET vence_en = $2::date WHERE id = $1`, [p.id, nuevo]);
      await asentar(db, tenantId, {
        paqueteId: p.id,
        tipo: "extender",
        motivo: `Período de gracia de la plantilla: ${p.gracia_dias} días`,
        datos: { venceEn: nuevo, automatico: true },
      });
      continue;
    }

    await db.query(`UPDATE fid_paquetes SET estado = 'vencido' WHERE id = $1`, [p.id]);
    vencidos += 1;

    if (p.al_vencer === "credito" && noConsumido > 0) {
      const pct = p.al_vencer_pct === null ? 100 : Number(p.al_vencer_pct);
      const aCredito = Math.round(noConsumido * (pct / 100) * 100) / 100;
      if (aCredito > 0) {
        await db.query(
          `INSERT INTO vta_anticipos (tenant_id, propietario_id, motivo, monto, estado)
           VALUES ($1,$2,$3,$4,'disponible')`,
          [
            tenantId,
            p.propietario_id,
            `Paquete ${p.nombre} vencido: ${pct} % de lo no usado`.slice(0, 200),
            aCredito,
          ]
        );
        creditos += 1;
        monto += aCredito;
      }
    }

    await asentar(db, tenantId, {
      paqueteId: p.id,
      tipo: "vencer",
      motivo: `Venció el ${hoy} con la política «${p.al_vencer}»`,
      datos: { noConsumido, politica: p.al_vencer },
    });
    await registrarInteraccion(db, {
      tenantId,
      propietarioId: p.propietario_id,
      pacienteId: p.paciente_id,
      tipo: "paquete_vencido",
      nota:
        `${p.nombre} venció` +
        (noConsumido > 0
          ? ` con ₡${Math.round(noConsumido).toLocaleString("es-CR")} sin usar` +
            (p.al_vencer === "credito" ? ", que quedaron a favor del cliente" : "")
          : " con todo usado"),
      origenTabla: "fid_paquetes",
      origenId: p.id,
    }).catch(() => {});
  }

  return { vencidos, creditosOtorgados: creditos, montoEnCreditos: Math.round(monto * 100) / 100 };
}

/** Los paquetes vendidos, con filtros, para la pantalla del §A4. */
export async function paquetesVendidos(
  db: PoolClient,
  tenantId: string,
  filtros: { plantillaId?: string; estado?: string; venceAntesDe?: string } = {}
): Promise<
  Array<{
    id: string;
    plantilla: string;
    cliente: string;
    paciente: string | null;
    estado: string;
    compradoEn: string;
    venceEn: string;
    precioCobrado: number;
    usado: number;
    total: number;
    pasivo: number;
  }>
> {
  const r = await db.query<{
    id: string;
    plantilla: string;
    cliente: string;
    paciente: string | null;
    estado: string;
    comprado_en: string;
    vence_en: string;
    precio_cobrado: string;
    usado: string;
    total: string;
    pasivo: string;
  }>(
    `SELECT q.id, pl.nombre AS plantilla, pr.nombre AS cliente, pa.nombre AS paciente,
            q.estado, q.comprado_en::text, q.vence_en::text, q.precio_cobrado::text,
            COALESCE(sum(s.usado), 0)::text AS usado,
            COALESCE(sum(s.total), 0)::text AS total,
            COALESCE(sum((s.total - s.usado) * s.valor_referencia), 0)::text AS pasivo
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       JOIN propietarios pr ON pr.id = q.propietario_id
       LEFT JOIN pacientes pa ON pa.id = q.paciente_id
       LEFT JOIN fid_paquete_saldos s ON s.paquete_id = q.id
      WHERE q.tenant_id = $1
        AND ($2::uuid IS NULL OR q.plantilla_id = $2::uuid)
        AND ($3::varchar IS NULL OR q.estado = $3::varchar)
        AND ($4::date IS NULL OR q.vence_en <= $4::date)
      GROUP BY q.id, pl.nombre, pr.nombre, pa.nombre
      ORDER BY q.vence_en DESC`,
    [
      tenantId,
      filtros.plantillaId ?? null,
      filtros.estado ?? null,
      filtros.venceAntesDe ?? null,
    ]
  );
  return r.rows.map((f) => ({
    id: f.id,
    plantilla: f.plantilla,
    cliente: f.cliente,
    paciente: f.paciente,
    estado: f.estado,
    compradoEn: f.comprado_en,
    venceEn: f.vence_en,
    precioCobrado: Number(f.precio_cobrado),
    usado: Number(f.usado),
    total: Number(f.total),
    pasivo: Number(f.pasivo),
  }));
}

/** Las operaciones de un paquete, para su detalle. */
/**
 * Los saldos del paquete, componente por componente.
 *
 * Existe para que la pantalla pueda CORREGIR un saldo (A5): ajustar
 * necesita saber qué componentes hay y cuántas sesiones lleva cada uno,
 * y hasta ahora eso solo se sabía por API. Una operación a la que no se
 * llega desde la pantalla no existe para la clínica (§12 de la guía).
 *
 * Trae también `permiteTransferir` y el dueño actual: son los dos datos
 * que deciden si el botón de transferir corresponde. Con eso el botón no
 * existe cuando no corresponde, en vez de existir y contestar «esa
 * plantilla no permite transferir».
 */
export async function saldosDe(
  db: PoolClient,
  tenantId: string,
  paqueteId: string
): Promise<{
  propietarioId: string;
  pacienteId: string | null;
  permiteTransferir: boolean;
  saldos: Array<{
    componenteId: string;
    etiqueta: string;
    usado: number;
    total: number;
    valorReferencia: number;
  }>;
}> {
  const q = await db.query<{
    propietario_id: string;
    paciente_id: string | null;
    permite_transferir: boolean;
  }>(
    `SELECT q.propietario_id, q.paciente_id, pl.permite_transferir
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
      WHERE q.id = $1 AND q.tenant_id = $2`,
    [paqueteId, tenantId]
  );
  if (q.rowCount === 0) throw new OperacionInvalida("Ese paquete no existe en esta clínica.");

  const r = await db.query<{
    componente_id: string;
    etiqueta: string;
    usado: string;
    total: string;
    valor_referencia: string;
  }>(
    `SELECT s.componente_id, c.etiqueta, s.usado::text, s.total::text,
            s.valor_referencia::text
       FROM fid_paquete_saldos s
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
      WHERE s.paquete_id = $1 AND s.tenant_id = $2
      ORDER BY c.etiqueta`,
    [paqueteId, tenantId]
  );
  return {
    propietarioId: q.rows[0].propietario_id,
    pacienteId: q.rows[0].paciente_id,
    permiteTransferir: q.rows[0].permite_transferir,
    saldos: r.rows.map((f) => ({
      componenteId: f.componente_id,
      etiqueta: f.etiqueta,
      usado: Number(f.usado),
      total: Number(f.total),
      valorReferencia: Number(f.valor_referencia),
    })),
  };
}

export async function operacionesDe(
  db: PoolClient,
  tenantId: string,
  paqueteId: string
): Promise<Array<{ tipo: string; motivo: string; datos: unknown; persona: string | null; fecha: string }>> {
  const r = await db.query<{
    tipo: string;
    motivo: string;
    datos: unknown;
    persona: string | null;
    fecha: string;
  }>(
    `SELECT o.tipo, o.motivo, o.datos, pe.nombre AS persona, o.creado_en::text AS fecha
       FROM fid_paquete_operaciones o
       LEFT JOIN personas pe ON pe.id = o.persona_id
      WHERE o.paquete_id = $1 AND o.tenant_id = $2
      ORDER BY o.creado_en DESC`,
    [paqueteId, tenantId]
  );
  return r.rows;
}
