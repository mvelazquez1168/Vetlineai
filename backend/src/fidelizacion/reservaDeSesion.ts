import { PoolClient } from "pg";
import { coberturas } from "./consumoPaquetes";

// ---------------------------------------------------------------------
// LA SESIÓN SE RESERVA AL AGENDAR — revisión de la tarde del 2026-11-30,
// §5.
//
// ---------------------------------------------------------------------
// EL HUECO QUE ESTO LLENA
// ---------------------------------------------------------------------
//
// El 15b descuenta la sesión al CERRAR la atención, y eso está bien: la
// sesión se gasta cuando el servicio se hace, no cuando se promete.
//
// Lo que faltaba es el medio. Entre agendar y atender, el cliente ya
// comprometió una sesión y nadie lo veía:
//
//   · la clínica le agendaba cinco baños contra un paquete de cinco y
//     después le agendaba un sexto, porque el saldo seguía diciendo
//     cinco;
//   · el cliente preguntaba cuántas le quedaban y la respuesta era la de
//     antes de las citas que él mismo había pedido.
//
// «Reservado» es ese medio, y el CHECK de la base —`usado + reservado <=
// total`— impide sobregirar un paquete incluso contando lo comprometido.
//
// ---------------------------------------------------------------------
// POR QUÉ LA LIBERACIÓN ES UN TRIGGER Y NO UNA LLAMADA
// ---------------------------------------------------------------------
//
// Una cita se cancela desde la agenda, desde el centro de comando, desde
// la lista de espera y desde el detalle de la cita. Poner la liberación
// en cada uno de esos cuatro lugares es garantizar que el quinto se
// olvide y deje la sesión comprometida para siempre.
//
// Así que vive en la base (migración 204), enganchada al cambio de
// estado de la cita. Este archivo NO libera nada: solo reserva y
// consume. Si alguien ve un `UPDATE` de liberación acá, es que la regla
// se duplicó.
// ---------------------------------------------------------------------

export interface ReservaDeCita {
  reservaId: string;
  paqueteId: string;
  paqueteNombre: string;
  componenteId: string;
  componenteEtiqueta: string;
  /** Lo que queda después de esta reserva. */
  disponible: number;
  reservadas: number;
  total: number;
  venceEn: string;
  /** La frase para la cita: «cubierta por el paquete Grooming». */
  lectura: string;
}

/**
 * El servicio de una cita, si lo tiene.
 *
 * Sale de `tipos_cita.servicio_id`: una cita no apunta a un servicio
 * directamente, apunta a su TIPO, y el tipo dice qué servicio es. Es el
 * único vínculo que existe, y por eso una cita sin tipo de cita no se
 * puede cubrir con un paquete — se dice en vez de adivinar.
 */
export async function servicioDeLaCita(
  db: PoolClient,
  citaId: string
): Promise<{
  servicioId: string | null;
  propietarioId: string | null;
  pacienteId: string | null;
  estado: string;
} | null> {
  const r = await db.query<{
    servicio_id: string | null;
    propietario_id: string | null;
    paciente_id: string | null;
    estado: string;
  }>(
    `SELECT tc.servicio_id, pa.propietario_id, c.paciente_id, c.estado
       FROM citas c
       LEFT JOIN tipos_cita tc ON tc.id = c.tipo_cita_id
       LEFT JOIN pacientes pa ON pa.id = c.paciente_id
      WHERE c.id = $1`,
    [citaId]
  );
  if (r.rows.length === 0) return null;
  return {
    servicioId: r.rows[0].servicio_id,
    propietarioId: r.rows[0].propietario_id,
    pacienteId: r.rows[0].paciente_id,
    estado: r.rows[0].estado,
  };
}

/**
 * Reserva una sesión para esta cita, si algún paquete la cubre.
 *
 * NO FALLA CUANDO NO HAY PAQUETE: devuelve `null`. Agendar es el trabajo
 * principal y no se bloquea por un beneficio; el 15b ya tomó esa
 * decisión para el cobro y acá vale igual.
 *
 * ES IDEMPOTENTE por `UNIQUE (cita_id)`: la pantalla de agenda puede
 * guardar dos veces, y sin eso la segunda comprometería otra sesión.
 */
export async function reservarAlAgendar(
  db: PoolClient,
  tenantId: string,
  citaId: string
): Promise<ReservaDeCita | null> {
  const cita = await servicioDeLaCita(db, citaId);
  if (!cita || !cita.servicioId || !cita.propietarioId) return null;
  // Una cita que ya se cayó no reserva nada.
  if (cita.estado === "cancelada" || cita.estado === "no_show") return null;

  const yaHay = await db.query<{ id: string }>(
    `SELECT id FROM fid_paquete_reservas WHERE cita_id = $1 AND estado = 'reservada'`,
    [citaId]
  );
  if (yaHay.rows.length > 0) return reservaDeLaCita(db, citaId);

  const posibles = await coberturas(db, tenantId, {
    propietarioId: cita.propietarioId,
    pacienteId: cita.pacienteId,
    servicioId: cita.servicioId,
  });
  // La primera SIN BLOQUEO y que venza antes: es el mismo criterio que
  // usa el cobro, y por eso sale de `coberturas` y no de una consulta
  // propia.
  const elegida = posibles.find((c) => c.bloqueo === null);
  if (!elegida) return null;

  await db.query(
    `INSERT INTO fid_paquete_reservas
       (tenant_id, paquete_id, componente_id, cita_id, cantidad)
     VALUES ($1,$2,$3,$4,1)
     ON CONFLICT (cita_id) DO NOTHING`,
    [tenantId, elegida.paqueteId, elegida.componenteId, citaId]
  );
  await db.query(
    `UPDATE fid_paquete_saldos
        SET reservado = reservado + 1
      WHERE paquete_id = $1 AND componente_id = $2`,
    [elegida.paqueteId, elegida.componenteId]
  );

  return reservaDeLaCita(db, citaId);
}

/** La reserva de una cita, para mostrarla en la agenda. */
export async function reservaDeLaCita(
  db: PoolClient,
  citaId: string
): Promise<ReservaDeCita | null> {
  const r = await db.query<{
    id: string;
    paquete_id: string;
    paquete_nombre: string;
    componente_id: string;
    etiqueta: string;
    total: string;
    usado: string;
    reservado: string;
    vence_en: string;
  }>(
    `SELECT r.id, r.paquete_id, pl.nombre AS paquete_nombre, r.componente_id, c.etiqueta,
            s.total::text, s.usado::text, s.reservado::text, q.vence_en::text
       FROM fid_paquete_reservas r
       JOIN fid_paquetes q ON q.id = r.paquete_id
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       JOIN fid_paquete_componentes c ON c.id = r.componente_id
       JOIN fid_paquete_saldos s ON s.paquete_id = r.paquete_id
                                AND s.componente_id = r.componente_id
      WHERE r.cita_id = $1 AND r.estado = 'reservada'`,
    [citaId]
  );
  if (r.rows.length === 0) return null;
  const f = r.rows[0];
  const total = Number(f.total);
  const usado = Number(f.usado);
  const reservado = Number(f.reservado);
  const disponible = total - usado - reservado;
  return {
    reservaId: f.id,
    paqueteId: f.paquete_id,
    paqueteNombre: f.paquete_nombre,
    componenteId: f.componente_id,
    componenteEtiqueta: f.etiqueta,
    disponible,
    reservadas: reservado,
    total,
    venceEn: f.vence_en,
    // LA FRASE DICE LAS TRES COSAS, que es lo que el §5 pide: cuántas
    // quedan libres, cuántas están comprometidas y de qué total.
    lectura:
      `Cubierta por el paquete «${f.paquete_nombre}» (${f.etiqueta}): quedan ${disponible} de ` +
      `${total}${reservado > 0 ? `, ${reservado} reservada(s)` : ""}.`,
  };
}

/**
 * La reserva se consumió: el servicio se hizo.
 *
 * Baja `reservado` SIN TOCAR `usado`: de eso se encarga `consumir()` del
 * 15b, que es el dueño del saldo. Si acá se subiera `usado` también, la
 * sesión se contaría dos veces.
 */
export async function consumirReservaDeCita(
  db: PoolClient,
  citaId: string
): Promise<boolean> {
  const r = await db.query<{ paquete_id: string; componente_id: string; cantidad: string }>(
    `UPDATE fid_paquete_reservas
        SET estado = 'consumida', cerrada_en = now()
      WHERE cita_id = $1 AND estado = 'reservada'
      RETURNING paquete_id, componente_id, cantidad::text`,
    [citaId]
  );
  if (r.rows.length === 0) return false;
  await db.query(
    `UPDATE fid_paquete_saldos
        SET reservado = GREATEST(0, reservado - $3::numeric)
      WHERE paquete_id = $1 AND componente_id = $2`,
    [r.rows[0].paquete_id, r.rows[0].componente_id, r.rows[0].cantidad]
  );
  return true;
}
