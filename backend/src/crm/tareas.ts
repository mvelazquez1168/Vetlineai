import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { registrarInteraccion } from "./interacciones";
import { clientesEnRiesgo } from "./indicadores";
import { listarOportunidades } from "./oportunidades";

// ---------------------------------------------------------------------
// TAREAS Y BANDEJA DEL DÍA — prompt 14, §1 y §7.
//
// UNA TAREA NO ES UNA OPORTUNIDAD. Una oportunidad es plata que se puede
// vender y la detecta el sistema; una tarea es un pendiente que alguien
// escribió, o que nació de la respuesta de un cliente. Mezclarlas haría
// que «el motor vendió X» incluya «llamar al laboratorio».
//
// ---------------------------------------------------------------------
// LA BANDEJA DEL DÍA: A QUIÉN CONTACTAR HOY Y POR QUÉ
// ---------------------------------------------------------------------
//
// Cuatro bloques, ordenados por valor y urgencia: oportunidades
// asignadas, tareas que vencen, respuestas de clientes sin atender y
// clientes en riesgo alto.
//
// LA REGLA DE «SOLO LA DE MAYOR VALOR» MANDA ACÁ TAMBIÉN: la bandeja
// usa `listarOportunidades({soloPrincipales: true})`, el mismo criterio
// que la ficha del cliente. Si la bandeja mostrara todas, la recepción
// llamaría cinco veces al mismo cliente en una mañana.
// ---------------------------------------------------------------------

export type EstadoTarea = "abierta" | "hecha" | "descartada";

export interface Tarea {
  id: string;
  propietarioId: string | null;
  cliente: string | null;
  pacienteId: string | null;
  paciente: string | null;
  titulo: string;
  detalle: string | null;
  responsableId: string | null;
  responsable: string | null;
  vence: string | null;
  estado: EstadoTarea;
  resultado: string | null;
  origen: string;
  oportunidadId: string | null;
  creadaEn: string;
}

export async function crearTarea(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    propietarioId?: string | null;
    pacienteId?: string | null;
    titulo: string;
    detalle?: string | null;
    responsableId?: string | null;
    vence?: string | null;
    origen?: string;
    oportunidadId?: string | null;
  }
): Promise<string> {
  const titulo = datos.titulo.trim();
  if (titulo.length < 3) throw new Error("La tarea necesita un título.");

  const r = await db.query<{ id: string }>(
    `INSERT INTO crm_tareas
       (tenant_id, propietario_id, paciente_id, titulo, detalle, responsable_id,
        vence, origen, oportunidad_id, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10)
     RETURNING id`,
    [
      tenantId,
      datos.propietarioId ?? null,
      datos.pacienteId ?? null,
      titulo.slice(0, 160),
      datos.detalle ?? null,
      datos.responsableId ?? null,
      datos.vence ?? null,
      datos.origen ?? "manual",
      datos.oportunidadId ?? null,
      personaId,
    ]
  );

  if (datos.propietarioId) {
    await registrarInteraccion(db, {
      tenantId,
      propietarioId: datos.propietarioId,
      pacienteId: datos.pacienteId ?? undefined,
      tipo: "tarea_creada",
      origenTabla: "crm_tareas",
      origenId: r.rows[0].id,
      resumen: titulo.slice(0, 160),
      nota: datos.detalle ?? null,
      personaId: personaId ?? undefined,
    }).catch(() => undefined);
  }

  return r.rows[0].id;
}

export async function cerrarTarea(
  db: PoolClient,
  tenantId: string,
  id: string,
  estado: "hecha" | "descartada",
  resultado: string,
  personaId: string | null
): Promise<void> {
  const limpio = resultado.trim();
  if (limpio.length < 3) {
    // EL RESULTADO ES OBLIGATORIO. Una tarea cerrada sin resultado no
    // deja saber si se hizo o si se abandonó, y es el dato que la
    // bandeja del día usa al final de la jornada.
    throw new Error("Escriba qué pasó: «no contesta», «agendó para el jueves», lo que sea.");
  }
  const r = await db.query<{ propietario_id: string | null; titulo: string }>(
    `UPDATE crm_tareas
        SET estado = $3, resultado = $4, cerrada_en = now()
      WHERE id = $2 AND tenant_id = $1 AND estado = 'abierta'
      RETURNING propietario_id, titulo`,
    [tenantId, id, estado, limpio]
  );
  if (r.rows.length === 0) throw new Error("Esa tarea no existe o ya está cerrada.");

  if (r.rows[0].propietario_id) {
    await registrarInteraccion(db, {
      tenantId,
      propietarioId: r.rows[0].propietario_id,
      tipo: "tarea_cerrada",
      origenTabla: "crm_tareas",
      origenId: id,
      resumen: r.rows[0].titulo.slice(0, 160),
      nota: limpio,
      personaId: personaId ?? undefined,
    }).catch(() => undefined);
  }
}

export async function tareasDe(
  db: PoolClient,
  tenantId: string,
  filtros: {
    propietarioId?: string | null;
    responsableId?: string | null;
    estado?: EstadoTarea;
    venceHasta?: string | null;
    limite?: number;
  } = {}
): Promise<Tarea[]> {
  const args: unknown[] = [tenantId, filtros.estado ?? "abierta"];
  let extra = "";
  if (filtros.propietarioId) {
    args.push(filtros.propietarioId);
    extra += ` AND t.propietario_id = $${args.length}`;
  }
  if (filtros.responsableId) {
    args.push(filtros.responsableId);
    extra += ` AND t.responsable_id = $${args.length}`;
  }
  if (filtros.venceHasta) {
    args.push(filtros.venceHasta);
    extra += ` AND t.vence IS NOT NULL AND t.vence <= $${args.length}::date`;
  }

  const r = await db.query<{
    id: string;
    propietario_id: string | null;
    cliente: string | null;
    paciente_id: string | null;
    paciente: string | null;
    titulo: string;
    detalle: string | null;
    responsable_id: string | null;
    responsable: string | null;
    vence: string | null;
    estado: EstadoTarea;
    resultado: string | null;
    origen: string;
    oportunidad_id: string | null;
    creado_en: Date;
  }>(
    `SELECT t.id, t.propietario_id, p.nombre AS cliente, t.paciente_id, pa.nombre AS paciente,
            t.titulo, t.detalle, t.responsable_id, per.nombre AS responsable,
            t.vence::text, t.estado, t.resultado, t.origen, t.oportunidad_id, t.creado_en
       FROM crm_tareas t
       LEFT JOIN propietarios p ON p.id = t.propietario_id
       LEFT JOIN pacientes pa ON pa.id = t.paciente_id
       LEFT JOIN personas per ON per.id = t.responsable_id
      WHERE t.tenant_id = $1 AND t.estado = $2${extra}
      ORDER BY t.vence NULLS LAST, t.creado_en
      LIMIT ${Math.max(1, Math.min(500, filtros.limite ?? 200))}`,
    args
  );

  return r.rows.map((f) => ({
    id: f.id,
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    titulo: f.titulo,
    detalle: f.detalle,
    responsableId: f.responsable_id,
    responsable: f.responsable,
    vence: f.vence,
    estado: f.estado,
    resultado: f.resultado,
    origen: f.origen,
    oportunidadId: f.oportunidad_id,
    creadaEn: f.creado_en.toISOString(),
  }));
}

/**
 * Registrar una llamada o una visita.
 *
 * NO CREA UNA TAREA NI UNA OPORTUNIDAD: deja el hecho en la línea de
 * tiempo del cliente, que es donde alguien lo va a buscar. Si de la
 * llamada sale un pendiente, se crea la tarea aparte y a propósito.
 */
export async function registrarContacto(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    propietarioId: string;
    pacienteId?: string | null;
    tipo: "llamada" | "visita";
    resultado: string;
  }
): Promise<void> {
  const resultado = datos.resultado.trim();
  if (resultado.length < 3) {
    throw new Error("Escriba el resultado del contacto: es lo único que queda para el que venga después.");
  }
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: datos.propietarioId,
    pacienteId: datos.pacienteId ?? undefined,
    tipo: datos.tipo === "llamada" ? "llamada_registrada" : "visita_registrada",
    origenTabla: "crm_tareas",
    resumen: datos.tipo === "llamada" ? "Llamada" : "Visita",
    nota: resultado,
    personaId: personaId ?? undefined,
    canal: datos.tipo === "llamada" ? "telefono" : null,
  });
}

// ---------------------------------------------------------------------
// LA BANDEJA DEL DÍA (§7)
// ---------------------------------------------------------------------

export interface BandejaDelDia {
  /** Las oportunidades, ya filtradas por «solo la de mayor valor». */
  oportunidades: Awaited<ReturnType<typeof listarOportunidades>>;
  tareas: Tarea[];
  respuestasSinAtender: Array<{
    respuestaId: string;
    propietarioId: string;
    cliente: string;
    canal: string;
    texto: string;
    recibidaEn: string;
  }>;
  enRiesgo: Awaited<ReturnType<typeof clientesEnRiesgo>>;
  /** Lo hecho hoy, para el cierre del día. */
  hoy: {
    tareasCerradas: number;
    oportunidadesContactadas: number;
    oportunidadesConvertidas: number;
    pendientesParaManana: number;
  };
  lectura: string;
}

export async function bandejaDelDia(
  db: PoolClient,
  tenantId: string,
  personaId: string | null
): Promise<BandejaDelDia> {
  // LAS OPORTUNIDADES DE QUIEN MIRA, y si no tiene ninguna asignada, las
  // sin asignar. Mostrar solo las asignadas dejaría la bandeja vacía en
  // una clínica que no asigna nada, que es la mayoría al principio.
  const mias = personaId
    ? await listarOportunidades(db, tenantId, {
        responsableId: personaId,
        soloPrincipales: true,
        limite: 50,
      })
    : [];
  const oportunidades =
    mias.length > 0
      ? mias
      : (await listarOportunidades(db, tenantId, { soloPrincipales: true, limite: 50 })).filter(
          (o) => o.responsableId === null
        );

  const hoyIso = await hoyEnLaClinica(db, tenantId);
  const tareas = await tareasDe(db, tenantId, {
    responsableId: personaId,
    venceHasta: hoyIso,
    limite: 50,
  });

  // Las respuestas sin atender: las que no tienen acción registrada.
  const resp = await db.query<{
    id: string;
    propietario_id: string;
    cliente: string;
    canal: string;
    texto: string;
    creado_en: Date;
  }>(
    `SELECT r.id, r.propietario_id, p.nombre AS cliente, r.canal, r.texto, r.creado_en
       FROM crm_respuestas r
       JOIN propietarios p ON p.id = r.propietario_id
      WHERE r.tenant_id = $1
        AND r.accion IS NULL
        AND r.creado_en > now() - interval '14 days'
      ORDER BY r.creado_en DESC
      LIMIT 50`,
    [tenantId]
  );

  const enRiesgo = await clientesEnRiesgo(db, tenantId, 20);

  const hoy = await db.query<{
    cerradas: number;
    contactadas: number;
    convertidas: number;
  }>(
    `SELECT (SELECT count(*)::int FROM crm_tareas
              WHERE tenant_id = $1 AND cerrada_en::date = CURRENT_DATE) AS cerradas,
            (SELECT count(*)::int FROM crm_oportunidades
              WHERE tenant_id = $1 AND contactada_en::date = CURRENT_DATE) AS contactadas,
            (SELECT count(*)::int FROM crm_oportunidades
              WHERE tenant_id = $1 AND estado = 'convertida'
                AND cerrada_en::date = CURRENT_DATE) AS convertidas`,
    [tenantId]
  );
  const h = hoy.rows[0];

  const pendientes = oportunidades.length + tareas.length + resp.rows.length;

  return {
    oportunidades,
    tareas,
    respuestasSinAtender: resp.rows.map((f) => ({
      respuestaId: f.id,
      propietarioId: f.propietario_id,
      cliente: f.cliente,
      canal: f.canal,
      texto: f.texto,
      recibidaEn: f.creado_en.toISOString(),
    })),
    enRiesgo,
    hoy: {
      tareasCerradas: h.cerradas,
      oportunidadesContactadas: h.contactadas,
      oportunidadesConvertidas: h.convertidas,
      pendientesParaManana: pendientes,
    },
    lectura:
      pendientes === 0
        ? `Nada pendiente. Hoy se cerraron ${h.cerradas} tarea(s) y se contactaron ` +
          `${h.contactadas} oportunidad(es).`
        : `${pendientes} cosa(s) para hoy: ${oportunidades.length} oportunidad(es), ` +
          `${tareas.length} tarea(s) que vencen y ${resp.rows.length} respuesta(s) sin atender. ` +
          `Hoy ya se cerraron ${h.cerradas} tarea(s) y se convirtieron ${h.convertidas}.`,
  };
}

/** Marca una respuesta como atendida, con lo que se hizo. */
export async function atenderRespuesta(
  db: PoolClient,
  tenantId: string,
  respuestaId: string,
  accion: string
): Promise<void> {
  const limpio = accion.trim();
  if (limpio.length < 3) throw new Error("Escriba qué se hizo con la respuesta.");
  const r = await db.query(
    `UPDATE crm_respuestas SET accion = $3
      WHERE id = $2 AND tenant_id = $1 AND accion IS NULL`,
    [tenantId, respuestaId, limpio]
  );
  if (r.rowCount === 0) throw new Error("Esa respuesta no existe o ya se atendió.");
}
