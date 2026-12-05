import { PoolClient } from "pg";
import { registrarMovimiento } from "../inventario/movimientos";
import { aUnidadDeControl, productoControlado } from "./libro";

// ---------------------------------------------------------------------
// LA ENTREGA AL CLIENTE (§7 del prompt 19)
//
// Lo que el médico recetó para la casa y alguien le entrega al dueño en
// caja o en farmacia. Es un acto distinto de recetar —lo hace otra
// persona, con otro permiso (`controlados.dispensar`), y a veces otro
// día— y por eso tiene su propia marca en la línea de la receta y su
// propio asiento en el libro.
//
// «RECETADO Y NO ENTREGADO» ES LA LISTA QUE FALTABA: una receta con
// controlados que nadie entregó es o un cliente que se fue sin su
// medicina, o una entrega que se hizo y no se anotó. Las dos cosas hay
// que poder verlas.
//
// EL DESCARGO VA POR `registrarMovimiento`, como todo: el asiento de
// `dispensa` lo escribe el enganche del libro, en la misma transacción.
// ---------------------------------------------------------------------

export class DispensaNoValida extends Error {
  constructor(
    mensaje: string,
    readonly motivo: "no_existe" | "ya_entregado" | "no_controlado" | "sin_formulario"
  ) {
    super(mensaje);
  }
}

export interface LineaPorEntregar {
  recetaItemId: string;
  recetaId: string;
  atencionId: string | null;
  emitidaEn: string;
  pacienteId: string | null;
  paciente: string | null;
  propietarioId: string | null;
  propietario: string | null;
  medico: string | null;
  productoId: string;
  producto: string;
  sustancia: string;
  presentacionId: string | null;
  presentacion: string | null;
  cantidadDispensada: number | null;
  formularioOficial: string | null;
  /** Días desde que se emitió: lo viejo primero es lo que se revisa. */
  diasDesdeLaReceta: number;
}

/**
 * Lo recetado de un controlado que todavía nadie entregó.
 *
 * Solo líneas con presentación del inventario: un controlado se receta
 * desde el inventario —es la regla del §7— y una línea de texto libre
 * no tiene producto que entregar ni libro que descargar.
 */
export async function recetadoNoEntregado(
  db: PoolClient,
  tenantId: string,
  opciones: { propietarioId?: string; dias?: number } = {}
): Promise<LineaPorEntregar[]> {
  const r = await db.query<{
    receta_item_id: string;
    receta_id: string;
    atencion_id: string | null;
    emitida_en: string;
    paciente_id: string | null;
    paciente: string | null;
    propietario_id: string | null;
    propietario: string | null;
    medico: string | null;
    producto_id: string;
    producto: string;
    sustancia: string;
    presentacion_id: string | null;
    presentacion: string | null;
    cantidad_dispensada: string | null;
    formulario_oficial: string | null;
    dias: string;
  }>(
    `SELECT ri.id AS receta_item_id, r.id AS receta_id, r.atencion_id,
            r.creado_en::text AS emitida_en,
            r.paciente_id, pac.nombre AS paciente,
            pac.propietario_id, prop.nombre AS propietario,
            med.nombre AS medico,
            p.id AS producto_id, p.nombre AS producto, sus.nombre AS sustancia,
            ri.presentacion_id, pr.nombre AS presentacion,
            ri.cantidad_dispensada::text,
            ri.formulario_oficial,
            (CURRENT_DATE - r.creado_en::date)::text AS dias
       FROM receta_items ri
       JOIN recetas r ON r.id = ri.receta_id
       JOIN inv_presentaciones pr ON pr.id = ri.presentacion_id
       JOIN inv_productos p ON p.id = pr.producto_id
       JOIN ctl_sustancias sus ON sus.id = p.sustancia_controlada_id
       LEFT JOIN pacientes pac ON pac.id = r.paciente_id
       LEFT JOIN propietarios prop ON prop.id = pac.propietario_id
       LEFT JOIN personas med ON med.id = r.medico_id
      WHERE r.tenant_id = $1
        AND ri.dispensado_en IS NULL
        /* Una receta en borrador todavía no es una receta. */
        AND r.estado <> 'borrador'
        AND ($2::uuid IS NULL OR pac.propietario_id = $2::uuid)
        AND r.creado_en >= now() - ($3::int || ' days')::interval
      ORDER BY r.creado_en`,
    [tenantId, opciones.propietarioId ?? null, opciones.dias ?? 90]
  );
  return r.rows.map((f) => ({
    recetaItemId: f.receta_item_id,
    recetaId: f.receta_id,
    atencionId: f.atencion_id,
    emitidaEn: f.emitida_en,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    propietarioId: f.propietario_id,
    propietario: f.propietario,
    medico: f.medico,
    productoId: f.producto_id,
    producto: f.producto,
    sustancia: f.sustancia,
    presentacionId: f.presentacion_id,
    presentacion: f.presentacion,
    cantidadDispensada: f.cantidad_dispensada === null ? null : Number(f.cantidad_dispensada),
    formularioOficial: f.formulario_oficial,
    diasDesdeLaReceta: Number(f.dias),
  }));
}

/**
 * Entrega una línea de receta controlada y descarga el libro.
 *
 * EL FORMULARIO OFICIAL SE EXIGE ACÁ TAMBIÉN, y no solo al recetar: la
 * entrega es el acto que la autoridad cruza con su formulario, y una
 * receta vieja —de antes de que la clínica encendiera la exigencia—
 * puede no tenerlo. Si la línea ya lo trae, se usa el de la línea.
 */
export async function dispensar(
  db: PoolClient,
  tenantId: string,
  datos: {
    recetaItemId: string;
    personaId: string;
    bodegaId: string;
    /** Si la receta no lo tenía. */
    formularioOficial?: string | null;
    /** Cuántas presentaciones se entregan. Por omisión, lo recetado o una. */
    cantidad?: number | null;
  }
): Promise<{ producto: string; cantidad: number; unidad: string; formularioOficial: string | null }> {
  const r = await db.query<{
    presentacion_id: string | null;
    producto_id: string | null;
    cantidad_dispensada: string | null;
    formulario_oficial: string | null;
    dispensado_en: string | null;
    paciente_id: string | null;
    propietario_id: string | null;
    factor: string | null;
  }>(
    `SELECT ri.presentacion_id, pr.producto_id, ri.cantidad_dispensada::text,
            ri.formulario_oficial, ri.dispensado_en::text,
            r.paciente_id, pac.propietario_id, pr.factor::text
       FROM receta_items ri
       JOIN recetas r ON r.id = ri.receta_id
       LEFT JOIN inv_presentaciones pr ON pr.id = ri.presentacion_id
       LEFT JOIN pacientes pac ON pac.id = r.paciente_id
      WHERE ri.id = $1 AND r.tenant_id = $2
      FOR UPDATE OF ri`,
    [datos.recetaItemId, tenantId]
  );
  const f = r.rows[0];
  if (!f) throw new DispensaNoValida("Esa línea de receta no existe.", "no_existe");
  if (f.dispensado_en) {
    throw new DispensaNoValida(
      "Esa línea ya se entregó. Si hubo un error, se corrige con un ajuste del libro.",
      "ya_entregado"
    );
  }
  if (!f.producto_id || !f.presentacion_id) {
    throw new DispensaNoValida(
      "Esa línea no es de un producto del inventario, así que no hay nada que descargar del libro.",
      "no_controlado"
    );
  }

  const p = await productoControlado(db, f.producto_id);
  if (!p) {
    throw new DispensaNoValida(
      "Ese producto no tiene sustancia controlada: su entrega se registra con la venta normal.",
      "no_controlado"
    );
  }

  const exige = await db.query<{ exige: boolean }>(
    `SELECT COALESCE(requiere_formulario_oficial, true) AS exige
       FROM ctl_configuracion WHERE tenant_id = $1`,
    [tenantId]
  );
  const formulario = ((f.formulario_oficial ?? datos.formularioOficial) ?? "").trim() || null;
  if (exige.rows[0]?.exige !== false && !formulario) {
    throw new DispensaNoValida(
      `Para entregar ${p.nombre} hace falta el número del formulario oficial.`,
      "sin_formulario"
    );
  }

  // Lo que se entrega: lo que el médico puso en la línea, y si no, una
  // presentación. Nunca cero: entregar cero no es entregar.
  const presentaciones =
    datos.cantidad ?? (Number(f.cantidad_dispensada ?? 1) || 1);

  await registrarMovimiento(db, tenantId, {
    tipo: "venta",
    productoId: f.producto_id,
    bodegaId: datos.bodegaId,
    presentacionId: f.presentacion_id,
    cantidadPresentacion: presentaciones,
    pacienteId: f.paciente_id ?? undefined,
    personaId: datos.personaId,
    motivoDetalle: "Entrega de receta de medicamento controlado",
    controlados: {
      propietarioId: f.propietario_id,
      formularioOficial: formulario,
      documento: formulario ? `Formulario ${formulario}` : null,
    },
  });

  await db.query(
    `UPDATE receta_items
        SET dispensado_en = now(), dispensado_por = $2,
            formulario_oficial = COALESCE(formulario_oficial, $3)
      WHERE id = $1`,
    [datos.recetaItemId, datos.personaId, formulario]
  );

  return {
    producto: p.nombre,
    // La MISMA función que usa el asiento del libro: una sola cuenta,
    // y este número es solo para el mensaje de vuelta.
    cantidad: aUnidadDeControl(p, Number(f.factor ?? 1) * presentaciones),
    unidad: p.unidadControl,
    formularioOficial: formulario,
  };
}
