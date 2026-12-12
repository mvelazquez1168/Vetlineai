import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA ÚNICA PUERTA ENTRE EL EXPEDIENTE Y LA APP — fase 2.
//
// «El cliente solo ve lo que el médico decidió publicar. Nada sale del
// expediente a la app por defecto.»
//
// Ese principio no se sostiene con disciplina: se sostiene con UNA
// consulta. Toda lectura de la app que venga del expediente pasa por
// `publicadas()`, y nada más. Si mañana alguien agrega un endpoint que
// lea `archivos` directo, el verificador lo encuentra porque la pieza no
// va a tener fila publicada y la prueba de «un borrador no llega a la
// app» va a seguir pasando mientras ESE endpoint no exista.
//
// ---------------------------------------------------------------------
// TRES ESTADOS, Y EL TERCERO NO SOBRA
// ---------------------------------------------------------------------
//
//   · `borrador`  — existe y el médico no lo publicó. Trabajo a medias;
//   · `publicado` — el cliente lo ve;
//   · `retenido`  — «no publicar hasta conversarlo con el dueño». Es una
//     DECISIÓN, no trabajo a medias, y por eso no es un borrador: el
//     panel de la clínica tiene que poder distinguir «me falta
//     escribirlo» de «lo escribí y elegí darlo en persona».
// ---------------------------------------------------------------------

export type TipoPublicable = "informe" | "documento" | "resultado";
export type EstadoPublicacion = "borrador" | "publicado" | "retenido";

export interface Publicacion {
  id: string;
  tipo: TipoPublicable;
  referenciaId: string;
  pacienteId: string;
  propietarioId: string | null;
  estado: EstadoPublicacion;
  publicadoEn: string | null;
  publicadoPor: string | null;
  publicadoNombre: string | null;
  retiradoEn: string | null;
  notaInterna: string | null;
  vistoEn: string | null;
  /** De que atencion es, cuando la pieza es un informe de visita. */
  atencionId: string | null;
}

/**
 * Crea o actualiza la fila de una pieza, sin cambiarle el estado.
 *
 * La llaman los puntos del expediente que GENERAN algo publicable (el
 * cierre de una atención, compartir un documento, revisar un
 * laboratorio). Deja la pieza en `borrador`: aparece en el panel de la
 * clínica como pendiente y **no** en la app.
 *
 * Es idempotente: volver a generar el borrador de un informe que ya se
 * publicó no lo despublica. Eso sería una sorpresa desagradable.
 */
export async function registrarBorrador(
  db: PoolClient,
  datos: {
    tenantId: string;
    tipo: TipoPublicable;
    referenciaId: string;
    pacienteId: string;
    propietarioId: string | null;
  }
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO app_cli_publicaciones
       (tenant_id, tipo, referencia_id, paciente_id, propietario_id, estado)
     VALUES ($1, $2, $3, $4, $5, 'borrador')
     ON CONFLICT (tenant_id, tipo, referencia_id) DO UPDATE
       SET propietario_id = EXCLUDED.propietario_id,
           actualizado_en = now()
     RETURNING id`,
    [datos.tenantId, datos.tipo, datos.referenciaId, datos.pacienteId, datos.propietarioId]
  );
  return r.rows[0].id;
}

export type ResultadoCambio =
  | { ok: true; publicacion: Publicacion }
  | { ok: false; error: string };

/**
 * Publica una pieza: a partir de acá el cliente la ve.
 *
 * `retirado_en` se LIMPIA al publicar de nuevo. Es lo contrario de lo
 * que hace `publicado_en`, que se conserva: lo que importa recordar es
 * desde cuándo el cliente pudo verlo la primera vez.
 */
export async function publicar(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPublicable,
  referenciaId: string,
  personaId: string | null
): Promise<ResultadoCambio> {
  const r = await db.query(
    `UPDATE app_cli_publicaciones
        SET estado = 'publicado',
            publicado_en = COALESCE(publicado_en, now()),
            publicado_por = $4,
            retirado_en = NULL,
            retirado_por = NULL,
            actualizado_en = now()
      WHERE tenant_id = $1 AND tipo = $2 AND referencia_id = $3
      RETURNING id`,
    [tenantId, tipo, referenciaId, personaId]
  );
  if (r.rows.length === 0) {
    return { ok: false, error: "Esa pieza no existe o no es de esta clínica." };
  }
  const p = await verPublicacion(db, tenantId, tipo, referenciaId);
  return p ? { ok: true, publicacion: p } : { ok: false, error: "No se pudo leer la publicación." };
}

/**
 * Retira una pieza publicada: el cliente deja de verla.
 *
 * Vuelve a `borrador` y NO a `retenido`: retener es la decisión de no
 * publicar algo todavía, y esto es haber publicado y haberse
 * arrepentido. Son dos cosas y el panel las muestra distinto.
 *
 * LO QUE YA SE MANDÓ POR CORREO NO SE DESENVÍA, y la pantalla lo dice.
 */
export async function retirar(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPublicable,
  referenciaId: string,
  personaId: string | null,
  motivo?: string | null
): Promise<ResultadoCambio> {
  const r = await db.query(
    `UPDATE app_cli_publicaciones
        SET estado = 'borrador',
            retirado_en = now(),
            retirado_por = $4,
            nota_interna = COALESCE($5, nota_interna),
            actualizado_en = now()
      WHERE tenant_id = $1 AND tipo = $2 AND referencia_id = $3
      RETURNING id`,
    [tenantId, tipo, referenciaId, personaId, motivo ?? null]
  );
  if (r.rows.length === 0) {
    return { ok: false, error: "Esa pieza no existe o no es de esta clínica." };
  }
  const p = await verPublicacion(db, tenantId, tipo, referenciaId);
  return p ? { ok: true, publicacion: p } : { ok: false, error: "No se pudo leer la publicación." };
}

/**
 * Retiene una pieza: «no publicar hasta conversarlo con el dueño».
 *
 * El motivo se guarda y lo lee la clínica, NUNCA el cliente: la app no
 * muestra nada de una pieza retenida, ni siquiera que existe.
 */
export async function retener(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPublicable,
  referenciaId: string,
  personaId: string | null,
  motivo?: string | null
): Promise<ResultadoCambio> {
  const r = await db.query(
    `UPDATE app_cli_publicaciones
        SET estado = 'retenido',
            nota_interna = COALESCE($5, nota_interna),
            retirado_en = CASE WHEN estado = 'publicado' THEN now() ELSE retirado_en END,
            retirado_por = CASE WHEN estado = 'publicado' THEN $4 ELSE retirado_por END,
            actualizado_en = now()
      WHERE tenant_id = $1 AND tipo = $2 AND referencia_id = $3
      RETURNING id`,
    [tenantId, tipo, referenciaId, personaId, motivo ?? null]
  );
  if (r.rows.length === 0) {
    return { ok: false, error: "Esa pieza no existe o no es de esta clínica." };
  }
  const p = await verPublicacion(db, tenantId, tipo, referenciaId);
  return p ? { ok: true, publicacion: p } : { ok: false, error: "No se pudo leer la publicación." };
}

function aPublicacion(f: Record<string, unknown>): Publicacion {
  return {
    id: String(f.id),
    tipo: f.tipo as TipoPublicable,
    referenciaId: String(f.referencia_id),
    pacienteId: String(f.paciente_id),
    propietarioId: (f.propietario_id as string) ?? null,
    estado: f.estado as EstadoPublicacion,
    publicadoEn: (f.publicado_en as string) ?? null,
    publicadoPor: (f.publicado_por as string) ?? null,
    publicadoNombre: (f.publicado_nombre as string) ?? null,
    retiradoEn: (f.retirado_en as string) ?? null,
    notaInterna: (f.nota_interna as string) ?? null,
    vistoEn: (f.visto_en as string) ?? null,
    atencionId: (f.atencion_id as string) ?? null,
  };
}

const COLUMNAS = `p.id, p.tipo, p.referencia_id, p.paciente_id, p.propietario_id, p.estado,
                  p.publicado_en::text, p.publicado_por, per.nombre AS publicado_nombre,
                  p.retirado_en::text, p.nota_interna, p.visto_en::text,
                  -- DE QUE ATENCION ES, cuando la pieza es un informe.
                  --
                  -- Sin esto, la linea de tiempo no puede decir en cada
                  -- visita si su informe esta publicado: referencia_id
                  -- apunta al informe, no a la atencion, y preguntarlo
                  -- visita por visita serian 43 llamadas en el
                  -- expediente de un paciente con historia.
                  inf.atencion_id AS atencion_id`;

export async function verPublicacion(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPublicable,
  referenciaId: string
): Promise<Publicacion | null> {
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_cli_publicaciones p
       LEFT JOIN personas per ON per.id = p.publicado_por
       LEFT JOIN app_cli_informes inf
              ON p.tipo = 'informe' AND inf.id = p.referencia_id
      WHERE p.tenant_id = $1 AND p.tipo = $2 AND p.referencia_id = $3`,
    [tenantId, tipo, referenciaId]
  );
  return r.rows[0] ? aPublicacion(r.rows[0]) : null;
}

/**
 * LO QUE EL CLIENTE PUEDE VER. La consulta que define la fase 2.
 *
 * Dos filtros, y los dos son obligatorios:
 *
 *   · `estado = 'publicado'` — un borrador o un retenido no existen para
 *     la app;
 *   · `propietario_id = $2` — la RLS aísla por CLÍNICA, no por cliente.
 *     Sin esto, un cliente vería los informes de su vecino.
 */
export async function publicadas(
  db: PoolClient,
  propietarioId: string,
  filtro: { tipo?: TipoPublicable; pacienteId?: string } = {}
): Promise<Publicacion[]> {
  const condiciones = [`p.estado = 'publicado'`, `p.propietario_id = $1`];
  const params: unknown[] = [propietarioId];
  if (filtro.tipo) {
    params.push(filtro.tipo);
    condiciones.push(`p.tipo = $${params.length}`);
  }
  if (filtro.pacienteId) {
    params.push(filtro.pacienteId);
    condiciones.push(`p.paciente_id = $${params.length}`);
  }
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_cli_publicaciones p
       LEFT JOIN personas per ON per.id = p.publicado_por
       LEFT JOIN app_cli_informes inf
              ON p.tipo = 'informe' AND inf.id = p.referencia_id
      WHERE ${condiciones.join(" AND ")}
      ORDER BY p.publicado_en DESC`,
    params
  );
  return r.rows.map(aPublicacion);
}

/**
 * ¿Puede ESTE cliente ver ESTA pieza?
 *
 * Una línea, y existe aparte para que ninguna ruta la escriba por su
 * cuenta: es la comprobación que, si falta, deja a un cliente abrir el
 * informe de otro cambiando un id en la URL.
 */
export async function clientePuedeVer(
  db: PoolClient,
  propietarioId: string,
  tipo: TipoPublicable,
  referenciaId: string
): Promise<Publicacion | null> {
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_cli_publicaciones p
       LEFT JOIN personas per ON per.id = p.publicado_por
       LEFT JOIN app_cli_informes inf
              ON p.tipo = 'informe' AND inf.id = p.referencia_id
      WHERE p.propietario_id = $1 AND p.tipo = $2 AND p.referencia_id = $3
        AND p.estado = 'publicado'`,
    [propietarioId, tipo, referenciaId]
  );
  return r.rows[0] ? aPublicacion(r.rows[0]) : null;
}

/**
 * Marca que el cliente lo abrió. Es lo que apaga el «Nuevo».
 *
 * Solo la primera vez: `COALESCE` conserva cuándo lo vio por primera
 * vez, que es el dato que la clínica necesita («¿leyó el informe?»).
 */
export async function marcarVisto(
  db: PoolClient,
  propietarioId: string,
  tipo: TipoPublicable,
  referenciaId: string
): Promise<void> {
  await db.query(
    `UPDATE app_cli_publicaciones
        SET visto_en = COALESCE(visto_en, now())
      WHERE propietario_id = $1 AND tipo = $2 AND referencia_id = $3 AND estado = 'publicado'`,
    [propietarioId, tipo, referenciaId]
  );
}

/**
 * El panel «Para la app del cliente» de una mascota: todo, en cualquier
 * estado.
 *
 * Esto es del lado de la CLÍNICA y por eso no filtra por estado ni por
 * propietario: el médico tiene que ver lo publicado, lo retenido y lo
 * que le falta publicar, que es la lista de cosas por hacer.
 */
export async function panelDeLaClinica(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<Publicacion[]> {
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_cli_publicaciones p
       LEFT JOIN personas per ON per.id = p.publicado_por
       LEFT JOIN app_cli_informes inf
              ON p.tipo = 'informe' AND inf.id = p.referencia_id
      WHERE p.tenant_id = $1 AND p.paciente_id = $2
      ORDER BY p.creado_en DESC`,
    [tenantId, pacienteId]
  );
  return r.rows.map(aPublicacion);
}
