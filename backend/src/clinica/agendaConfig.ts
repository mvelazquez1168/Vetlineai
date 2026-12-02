import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// TIPOS DE CITA Y NUMERACIONES — prompt 04, §3.
//
// Dos cosas chicas que comparten un archivo porque comparten la
// pantalla: «Configuración de la agenda». Separarlas en dos módulos de
// cuarenta líneas no agrega nada.
//
// LAS NUMERACIONES SON HOY INFORMATIVAS y así lo dice la migración 144:
// cada módulo sigue calculando su consecutivo. Lo que esta pantalla
// cambia es el prefijo y los dígitos con los que se muestra.
// ---------------------------------------------------------------------

export class ConfiguracionInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ConfiguracionInvalida";
  }
}

export async function tiposDeCita(
  db: PoolClient,
  tenantId: string,
  incluirInactivos = false
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    // LOS EQUIPOS QUE EXIGE EL TIPO viajan con él (punto 6 del paquete
    // de la noche del 2026-11-27). El backend ya los leía al crear una
    // cita, pero no los devolvía nunca, así que la pantalla no tenía
    // con qué llenar el campo ni con qué marcar «requerido por el
    // tipo». Dos columnas: los ids para el motor y los nombres para la
    // gente.
    `SELECT tc.id, tc.nombre, tc.duracion_minutos, tc.color, tc.sala_id,
            tc.linea_negocio, tc.servicio_id, tc.activo, tc.orden,
            s.nombre AS sala_nombre, sv.nombre AS servicio_nombre,
            COALESCE(
              (SELECT array_agg(te.equipo_id ORDER BY e.nombre)
                 FROM tipo_cita_equipos te
                 JOIN agenda_equipos e ON e.id = te.equipo_id
                WHERE te.tipo_cita_id = tc.id AND e.activo),
              ARRAY[]::uuid[]
            ) AS equipo_ids,
            COALESCE(
              (SELECT array_agg(e.nombre ORDER BY e.nombre)
                 FROM tipo_cita_equipos te
                 JOIN agenda_equipos e ON e.id = te.equipo_id
                WHERE te.tipo_cita_id = tc.id AND e.activo),
              ARRAY[]::text[]
            ) AS equipo_nombres
       FROM tipos_cita tc
       LEFT JOIN salas s ON s.id = tc.sala_id
       LEFT JOIN inv_servicios sv ON sv.id = tc.servicio_id
      WHERE tc.tenant_id = $1 AND ($2 OR tc.activo)
      ORDER BY tc.orden, tc.nombre`,
    [tenantId, incluirInactivos]
  );
  return r.rows;
}

export async function guardarTipoDeCita(
  db: PoolClient,
  tenantId: string,
  datos: {
    id?: string;
    nombre: string;
    duracionMinutos: number;
    color?: string | null;
    salaId?: string | null;
    lineaNegocio?: string | null;
    servicioId?: string | null;
    activo?: boolean;
    orden?: number;
  }
): Promise<{ id: string }> {
  if (!datos.nombre?.trim()) {
    throw new ConfiguracionInvalida("El tipo de cita necesita un nombre.");
  }
  if (!(datos.duracionMinutos > 0)) {
    throw new ConfiguracionInvalida("La duración tiene que ser mayor que cero.");
  }
  const valores = [
    tenantId,
    datos.nombre.trim(),
    datos.duracionMinutos,
    datos.color || null,
    datos.salaId || null,
    datos.lineaNegocio || null,
    datos.servicioId || null,
    datos.activo ?? true,
    datos.orden ?? 100,
  ];
  if (datos.id) {
    const r = await db.query<{ id: string }>(
      `UPDATE tipos_cita
          SET nombre = $2, duracion_minutos = $3, color = $4, sala_id = $5,
              linea_negocio = $6, servicio_id = $7, activo = $8, orden = $9
        WHERE id = $10 AND tenant_id = $1
        RETURNING id`,
      [...valores, datos.id]
    );
    if (r.rows.length === 0) throw new ConfiguracionInvalida("Ese tipo de cita no existe.");
    return r.rows[0];
  }
  const r = await db.query<{ id: string }>(
    `INSERT INTO tipos_cita
       (tenant_id, nombre, duracion_minutos, color, sala_id, linea_negocio,
        servicio_id, activo, orden)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING id`,
    valores
  );
  return r.rows[0];
}

/**
 * Un tipo de cita no se borra: se desactiva.
 *
 * Las citas que ya se agendaron con ese tipo lo siguen mostrando, y
 * borrarlo las dejaría sin tipo (`ON DELETE SET NULL`), o sea perdiendo
 * un dato del historial para limpiar una lista.
 */
export async function desactivarTipoDeCita(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<void> {
  await db.query(`UPDATE tipos_cita SET activo = false WHERE id = $1 AND tenant_id = $2`, [
    id,
    tenantId,
  ]);
}

export async function numeraciones(
  db: PoolClient,
  tenantId: string
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT documento, prefijo, siguiente, digitos, actualizado_en
       FROM clinica_numeraciones WHERE tenant_id = $1 ORDER BY documento`,
    [tenantId]
  );
  return r.rows;
}

export async function guardarNumeracion(
  db: PoolClient,
  tenantId: string,
  datos: { documento: string; prefijo?: string | null; digitos?: number }
): Promise<void> {
  const digitos = datos.digitos ?? 5;
  if (digitos < 1 || digitos > 12) {
    throw new ConfiguracionInvalida("Los dígitos van de 1 a 12.");
  }
  // EL SIGUIENTE NÚMERO NO SE EDITA DESDE ACÁ, a propósito: bajarlo
  // genera números repetidos en documentos que ya se entregaron. La
  // pantalla lo muestra y no lo deja escribir, y acá tampoco se acepta
  // aunque venga en el cuerpo.
  const r = await db.query(
    `UPDATE clinica_numeraciones
        SET prefijo = $3, digitos = $4, actualizado_en = now()
      WHERE tenant_id = $1 AND documento = $2`,
    [tenantId, datos.documento, datos.prefijo || null, digitos]
  );
  if (r.rowCount === 0) {
    throw new ConfiguracionInvalida(`No hay una numeración de «${datos.documento}».`);
  }
}

// ---------------------------------------------------------------------
// LOS TIPOS DE CITA SIN SERVICIO, Y CÓMO LIGARLOS DE UNA
// ---------------------------------------------------------------------
//
// DEFECTO DEL 2026-12-01. La reserva de sesión al agendar —15b, A4— sale
// de `tipos_cita.servicio_id`, y el formulario de tipos nunca pidió ese
// campo: pedía nombre, duración y color. Resultado medido en la base:
// **108 tipos de cita, cero con servicio**. Ni los sembrados lo tenían,
// así que la reserva de paquetes al agendar no funcionó nunca para
// nadie.
//
// No faltaba el setter ni el backend —`guardarTipoDeCita` acepta
// `servicioId` desde que existe—: faltaba el CAMPO en la pantalla. Es el
// mismo patrón que el buscador de cliente en la caja, y por eso el
// chequeo de estado asignable no lo veía: no hay un `useState` huérfano
// que mirar cuando el formulario simplemente no tiene el campo.
//
// «LIGAR SUGERIDOS» existe por los 108: pedirle a la clínica que edite
// uno por uno seis tipos en cada una de dieciocho clínicas es pedirle
// que no lo haga. La sugerencia se calcula por NOMBRE, con la misma
// comparación tolerante que usa el resto del sistema, y **se muestra
// antes de aplicarla**: ligar «Control» con el servicio equivocado es
// cobrar de más en cada cita de control.

export interface TipoSinServicio {
  id: string;
  nombre: string;
  duracionMinutos: number;
  /** El servicio que se propone, o null si ninguno se parece. */
  sugerido: { id: string; nombre: string; precio: number; duracionMin: number | null } | null;
  /** Qué tan parecidos son los nombres, de 0 a 1. */
  parecido: number | null;
}

/**
 * Los tipos activos sin servicio, con su sugerencia.
 *
 * El umbral de 0,45 no es arbitrario: por debajo de eso «Control» empieza
 * a parecerse a «Consulta» tanto como a cualquier otra cosa, y una
 * sugerencia que hay que revisar una por una no ahorra nada. Lo que no
 * alcanza el umbral viaja con `sugerido: null` y se liga a mano.
 */
export async function tiposSinServicio(
  db: PoolClient,
  tenantId: string
): Promise<TipoSinServicio[]> {
  await db.query("SELECT set_config('pg_trgm.similarity_threshold', '0.3', true)");
  const r = await db.query<{
    id: string;
    nombre: string;
    duracion_minutos: number;
    srv_id: string | null;
    srv_nombre: string | null;
    srv_precio: string | null;
    srv_duracion: number | null;
    parecido: string | null;
  }>(
    `SELECT tc.id, tc.nombre, tc.duracion_minutos,
            s.id AS srv_id, s.nombre AS srv_nombre, s.precio::text AS srv_precio,
            s.duracion_min AS srv_duracion,
            s.parecido::text AS parecido
       FROM tipos_cita tc
       LEFT JOIN LATERAL (
         SELECT sv.id, sv.nombre, sv.precio, sv.duracion_min,
                similarity(inmutable_unaccent(lower(sv.nombre)),
                           inmutable_unaccent(lower(tc.nombre))) AS parecido
           FROM inv_servicios sv
          WHERE sv.tenant_id = tc.tenant_id AND sv.activo
            AND similarity(inmutable_unaccent(lower(sv.nombre)),
                           inmutable_unaccent(lower(tc.nombre))) >= 0.45
          ORDER BY parecido DESC
          LIMIT 1
       ) s ON true
      WHERE tc.tenant_id = $1 AND tc.activo AND tc.servicio_id IS NULL
      ORDER BY tc.orden, tc.nombre`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    duracionMinutos: f.duracion_minutos,
    sugerido:
      f.srv_id === null
        ? null
        : {
            id: f.srv_id,
            nombre: f.srv_nombre!,
            precio: Number(f.srv_precio),
            duracionMin: f.srv_duracion,
          },
    parecido: f.parecido === null ? null : Math.round(Number(f.parecido) * 100) / 100,
  }));
}

/**
 * Liga de una sola vez los tipos que tienen sugerencia.
 *
 * Recibe LA LISTA EXPLÍCITA de pares que la pantalla mostró, no un
 * «ligá todo lo que puedas»: si entre que se mostró la propuesta y se
 * aceptó alguien agregó un servicio, lo que se aplica tiene que ser lo
 * que la persona vio y no lo que el sistema recalcularía ahora.
 */
export async function ligarTiposSugeridos(
  db: PoolClient,
  tenantId: string,
  pares: Array<{ tipoId: string; servicioId: string }>
): Promise<{ ligados: number }> {
  let ligados = 0;
  for (const par of pares) {
    const r = await db.query(
      `UPDATE tipos_cita SET servicio_id = $3
        WHERE id = $2 AND tenant_id = $1
          -- SOLO SI SIGUE SIN SERVICIO: si alguien lo ligó a mano
          -- mientras se miraba la propuesta, lo suyo manda.
          AND servicio_id IS NULL`,
      [tenantId, par.tipoId, par.servicioId]
    );
    ligados += r.rowCount ?? 0;
  }
  return { ligados };
}
