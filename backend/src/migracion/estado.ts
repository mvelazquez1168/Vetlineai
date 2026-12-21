import { PoolClient } from "pg";
import { CambioDeDuenoInvalido, cambiarDueno } from "../pacientes/duenoDelPaciente";

// ---------------------------------------------------------------------
// LO QUE LA MIGRACIÓN LE MUESTRA A LA CLÍNICA — prompt 21 §8.
//
// El guion corre por SSH y lo ve una persona. Lo que queda después es
// esto: las colas de lo que no se pudo resolver y el interruptor que
// vuelve a encender los envíos.
//
// ---------------------------------------------------------------------
// POR QUÉ UN SOLO PERMISO, `clinica.configurar`
// ---------------------------------------------------------------------
//
// Se podría afinar —leer las colas con `crm.ver`, resolver con otro,
// encender los envíos con un tercero— y sería peor. Todo esto vive en
// Administración, lo usa la misma persona en la misma media hora, y el
// día que alguien no pueda terminar lo que empezó porque le falta el
// tercer permiso, nadie va a entender por qué.
// ---------------------------------------------------------------------

/** Las colas, en el orden en que conviene resolverlas. */
export const COLAS = [
  {
    clave: "paciente_sin_dueno",
    etiqueta: "Pacientes por asignar dueño",
    explicacion:
      "El reporte de pacientes de Digital Vet no trae el id del cliente, solo su nombre. " +
      "Estos no se pudieron unir con certeza: o el nombre coincide con más de un cliente, " +
      "o no coincide con ninguno.",
  },
  {
    clave: "posible_duplicado",
    etiqueta: "Posibles duplicados",
    explicacion:
      "Dos o más fichas que parecen la misma persona. Solo se unificaron solas las que " +
      "coinciden en identificación Y nombre: juntar a dos clientes distintos es mucho más " +
      "caro que tener dos fichas.",
  },
  {
    clave: "identificacion_por_revisar",
    etiqueta: "Identificaciones por revisar",
    explicacion:
      "El número no tiene un largo que permita saber de qué tipo es (cédula física, jurídica, " +
      "DIMEX…). La ficha se creó igual; falta completar la identificación.",
  },
  {
    clave: "telefono_invalido",
    etiqueta: "Teléfonos que no se entendieron",
    explicacion:
      "Números de menos de ocho dígitos o con caracteres raros. No se inventó el resto: " +
      "están acá con lo que traía el origen.",
  },
  {
    clave: "servicio_sin_cabys",
    etiqueta: "Servicios sin CABYS",
    explicacion:
      "Digital Vet no exporta el código CABYS. Hace falta para facturar electrónicamente.",
  },
  {
    clave: "precio_por_revisar",
    etiqueta: "Precios por revisar",
    explicacion:
      "El precio salió de dividir el acumulado del período entre las unidades vendidas: " +
      "es un promedio que puede incluir descuentos.",
  },
  {
    clave: "raza_sin_mapear",
    etiqueta: "Razas sin equivalente",
    explicacion:
      "La raza quedó escrita tal cual vino, pero no coincide con ninguna del catálogo de " +
      "Vetline, así que no alimenta las predisposiciones raciales.",
  },
  {
    clave: "conflicto_editado",
    etiqueta: "Conflictos con lo editado acá",
    explicacion:
      "El dato cambió en Digital Vet y en Vetline alguien ya lo había corregido. " +
      "No se pisó nada: hay que decidir cuál vale.",
  },
  {
    clave: "aplicacion_por_asignar",
    etiqueta: "Vacunas y desparasitaciones por asignar",
    explicacion:
      "La venta es de un cliente con varias mascotas y el reporte no dice a cuál se le aplicó. " +
      "Se resuelve eligiendo la mascota; la aplicación queda en su expediente y no dispara " +
      "ningún aviso.",
  },
  {
    // SU PROPIA COLA DESDE LA MIGRACIÓN 245 (punto 16). Estos estudios
    // vivían en la cola de las vacunas y el código los distinguía por el
    // texto del detalle: de las 2 755 filas de Medicavet, 2 456 eran
    // estudios, así que el número de la cola nunca cuadró con lo que la
    // pantalla mostraba.
    clave: "estudio_por_asignar",
    etiqueta: "Estudios de laboratorio por asignar",
    explicacion:
      "El reporte de ventas dice de qué cliente fue el estudio, no de cuál de sus mascotas era " +
      "la muestra. Se resuelve eligiendo la mascota; el estudio queda en su expediente, sin " +
      "valores —Digital Vet no los exporta— y sin disparar ningún aviso.",
  },
  {
    // TAMBIÉN DE LA 245. Estaban en «Pacientes por asignar dueño» y no
    // son eso: no hay mascota ni dueño que asignar.
    clave: "consulta_sin_cargar",
    etiqueta: "Consultas que no se pudieron cargar",
    explicacion:
      "La consulta de Digital Vet no trae el nombre de la mascota y su número de expediente no " +
      "aparece entre los pacientes importados, así que no había con qué crearla. Quedan " +
      "cerradas como «no aplica» con su motivo: lo que se conserva es el número de expediente " +
      "del sistema anterior y la fecha, que es lo que haría falta para recuperarlas.",
  },
  {
    clave: "item_sin_catalogo",
    etiqueta: "Líneas de venta sin catálogo",
    explicacion: "Lo vendido no coincide con ningún producto ni servicio del catálogo.",
  },
] as const;

export type ClaveCola = (typeof COLAS)[number]["clave"];

export interface ResumenDeCola {
  clave: string;
  etiqueta: string;
  explicacion: string;
  pendientes: number;
  resueltos: number;
  /**
   * De los pendientes, cuántos la pantalla NO puede mostrar porque no se
   * pudo saber de qué venta salieron — D-023.
   *
   * ESTÁ ACÁ PORQUE EL CONTADOR MENTÍA: decía 2 456 y la lista mostraba
   * 0, y nadie podía saber por qué desde la pantalla. Un número que
   * promete más de lo que la lista entrega es peor que no tenerlo: manda
   * a buscar un problema de la lista cuando el problema son los datos.
   *
   * `0` en las colas que no tienen documento: no es que estén resueltas,
   * es que la pregunta no aplica.
   */
  sinResolver: number;
  /** El desglose de `sinResolver`, que es lo que dice qué hacer. */
  ambiguos: number;
  sinDocumento: number;
  /** La venta existe pero no tiene cliente: no hay mascotas entre las que elegir. */
  sinCliente: number;
}

export async function colasDeMigracion(
  db: PoolClient,
  tenantId: string
): Promise<ResumenDeCola[]> {
  const r = await db.query<{ cola: string; estado: string; n: string }>(
    `SELECT cola, estado, count(*)::text AS n
       FROM mig_pendientes WHERE tenant_id = $1
      GROUP BY cola, estado`,
    [tenantId]
  );
  const cuenta = (cola: string, estado: string): number =>
    Number(r.rows.find((x) => x.cola === cola && x.estado === estado)?.n ?? 0);

  // LO QUE LA PANTALLA NO VA A PODER MOSTRAR, contado por la misma
  // consulta que arma los totales — D-023. Se cuenta sobre
  // `no_se_puede_mostrar`, que es lo que escribe
  // `mig_resolver_cuenta_de_pendientes`: no se vuelve a decidir acá qué
  // se pudo resolver, se lee la decisión que ya se tomó.
  const sr = await db.query<{ cola: string; motivo: string; n: string }>(
    `SELECT cola, no_se_puede_mostrar AS motivo, count(*)::text AS n
       FROM mig_pendientes
      WHERE tenant_id = $1 AND estado = 'pendiente' AND no_se_puede_mostrar IS NOT NULL
      GROUP BY 1, 2`,
    [tenantId]
  );
  const sinPoder = (cola: string, motivo: string): number =>
    Number(sr.rows.find((x) => x.cola === cola && x.motivo === motivo)?.n ?? 0);

  // SE DEVUELVEN TODAS, incluso las vacías: una cola en cero es una
  // respuesta («de esto no hay nada que revisar»), y esconderla obliga
  // a recordar cuáles existían.
  return COLAS.map((c) => {
    const ambiguos = sinPoder(c.clave, "ambiguo");
    const sinDocumento = sinPoder(c.clave, "sin_documento");
    const sinCliente = sinPoder(c.clave, "sin_cliente");
    return {
      clave: c.clave,
      etiqueta: c.etiqueta,
      explicacion: c.explicacion,
      pendientes: cuenta(c.clave, "pendiente"),
      resueltos: cuenta(c.clave, "resuelto") + cuenta(c.clave, "descartado"),
      sinResolver: ambiguos + sinDocumento + sinCliente,
      ambiguos,
      sinDocumento,
      sinCliente,
    };
  });
}

export interface FilaPendiente {
  id: string;
  cola: string;
  entidad: string;
  origenId: string | null;
  destinoId: string | null;
  destinoNombre: string | null;
  detalle: string;
  candidatos: unknown[];
  estado: string;
  creadoEn: string;
  /**
   * El cambio de dueño que esta fila resolvió, si todavía se puede
   * deshacer (7 días). `null` = no hay nada que deshacer.
   *
   * Viaja en la fila y no en una llamada aparte para que la pantalla no
   * tenga que cruzar dos listas: la pregunta «¿esta fila se puede
   * deshacer?» se contesta con la fila.
   */
  cambioDeshacibleId: string | null;
  /**
   * Por qué se cerró, cuando se cerró. Es OTRO dato que `detalle`, que
   * dice por qué estaba pendiente.
   */
  motivoResolucion: string | null;
  /** Quién la cerró. `null` = la cerró el sistema, no una persona. */
  resueltoPor: string | null;
  resueltoEn: string | null;
  /**
   * Las tres últimas consultas de la mascota, para reconocerla —sección
   * 4—. Vacío en las colas que no son de pacientes.
   */
  ultimasConsultas: string[];
  /**
   * Los candidatos EN PALABRAS — sección 3: «ningún JSON crudo en
   * ninguna cola».
   *
   * La pantalla mostraba `JSON.stringify(candidatos)`. El `jsonb` guarda
   * ids, que es lo correcto para la base y lo inservible para una
   * persona: de «{"vetlineId":"9f9d055d-…","origenId":"452"}» nadie
   * deduce de qué cliente se trata. El nombre se resuelve acá, contra la
   * ficha, y no se guarda en la fila: guardarlo haría que la cola
   * mostrara el nombre viejo el día que alguien corrija la ficha.
   */
  candidatosLegibles: CandidatoLegible[];
}

/**
 * Un candidato de una fila de la cola, listo para mostrarse.
 *
 * `id` es el de Vetline cuando existe, para poder enlazar la ficha.
 * `origen` es el número del sistema anterior, que es lo que la clínica
 * reconoce de sus papeles.
 */
export interface CandidatoLegible {
  id: string | null;
  texto: string;
  origen: string | null;
}

export async function pendientesDeCola(
  db: PoolClient,
  tenantId: string,
  cola: string,
  incluirResueltos = false
): Promise<FilaPendiente[]> {
  const r = await db.query<{
    id: string;
    cola: string;
    entidad: string;
    origen_id: string | null;
    destino_id: string | null;
    destino_nombre: string | null;
    detalle: string;
    candidatos: unknown[];
    estado: string;
    creado_en: string;
    cambio_deshacible_id: string | null;
    motivo_resolucion: string | null;
    resuelto_por: string | null;
    resuelto_en: string | null;
    ultimas_consultas: string[] | null;
  }>(
    `SELECT p.id, p.cola, p.entidad, p.origen_id, p.destino_id, p.detalle,
            p.candidatos, p.estado, p.creado_en::text,
            p.motivo_resolucion, p.resuelto_en::text AS resuelto_en,
            -- EL NOMBRE DE QUIEN LA CERRÓ, o NULL si la cerró el
            -- sistema. La pantalla distingue las dos cosas: «resuelto
            -- por Ana» y «resuelto automáticamente» no son lo mismo.
            quien.nombre AS resuelto_por,
            -- EL NOMBRE SE RESUELVE ACÁ y no se guarda en la fila: si se
            -- guardara, el día que alguien corrija la ficha la cola
            -- seguiría mostrando el nombre viejo.
            COALESCE(pr.nombre, pa.nombre, s.nombre) AS destino_nombre,
            -- EL «DESHACER» DE 7 DÍAS. Sale del registro del cambio y no
            -- de la fila resuelta: la fila solo sabe que se resolvió, el
            -- cambio sabe a quién pertenecía antes.
            (SELECT c.id FROM paciente_cambios_dueno c
              WHERE c.pendiente_id = p.id AND c.deshecho_en IS NULL
                AND c.creado_en >= now() - interval '7 days'
              ORDER BY c.creado_en DESC LIMIT 1) AS cambio_deshacible_id,
            -- LAS ÚLTIMAS CONSULTAS DE LA MASCOTA. Sección 4: con el
            -- nombre del dueño que traía el expediente no siempre
            -- alcanza —hay filas que no traen ninguno—, y «vino el 12 de
            -- marzo por vómitos» es lo que le permite a la clínica
            -- reconocer de quién era.
            (SELECT array_agg(x.linea ORDER BY x.cuando DESC)
               FROM (SELECT a.creado_en AS cuando,
                            a.creado_en::date::text
                              || COALESCE(' · ' || NULLIF(trim(a.motivo_consulta), ''), '')
                              AS linea
                       FROM atenciones a
                      WHERE a.tenant_id = p.tenant_id
                        AND a.paciente_id = p.destino_id
                      ORDER BY a.creado_en DESC
                      LIMIT 3) x) AS ultimas_consultas
       FROM mig_pendientes p
       LEFT JOIN propietarios pr ON pr.id = p.destino_id AND p.entidad = 'cliente'
       LEFT JOIN pacientes pa ON pa.id = p.destino_id AND p.entidad = 'paciente'
       LEFT JOIN inv_servicios s ON s.id = p.destino_id AND p.entidad = 'servicio'
       LEFT JOIN personas quien ON quien.id = p.resuelto_por
      WHERE p.tenant_id = $1 AND p.cola = $2
        AND ($3::boolean OR p.estado = 'pendiente')
      ORDER BY (p.estado = 'pendiente') DESC, p.creado_en
      LIMIT 500`,
    [tenantId, cola, incluirResueltos]
  );
  // LOS NOMBRES DE LOS CANDIDATOS, EN UNA SOLA CONSULTA. Las dos formas
  // que la migración escribe de verdad, medidas en producción:
  //
  //   · `{nombre, especie, pacienteId}` en «aplicacion_por_asignar»;
  //   · `{origenId, vetlineId}` en «posible_duplicado», que es la que no
  //     trae ningún nombre y por eso hay que ir a buscarlo.
  //
  // Las otras ocho colas no tienen candidatos (medido: 0 filas).
  const idsCandidatos = [
    ...new Set(
      r.rows.flatMap((x) =>
        (x.candidatos as Array<Record<string, unknown>>).flatMap((c) => {
          const id = c.vetlineId ?? c.pacienteId;
          return typeof id === "string" ? [id] : [];
        })
      )
    ),
  ];
  const nombres = new Map<string, string>();
  if (idsCandidatos.length > 0) {
    const n = await db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM propietarios WHERE tenant_id = $1 AND id = ANY($2::uuid[])
       UNION ALL
       SELECT id, nombre FROM pacientes WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, idsCandidatos]
    );
    for (const f of n.rows) nombres.set(f.id, f.nombre);
  }

  const enPalabras = (candidatos: unknown[]): CandidatoLegible[] =>
    (candidatos as Array<Record<string, unknown>>).map((c) => {
      const id = typeof c.vetlineId === "string" ? c.vetlineId : null;
      const pacienteId = typeof c.pacienteId === "string" ? c.pacienteId : null;
      const origen = typeof c.origenId === "string" ? c.origenId : null;
      const nombre =
        (typeof c.nombre === "string" && c.nombre) ||
        nombres.get(id ?? pacienteId ?? "") ||
        // SIN NOMBRE SE DICE QUE NO SE ENCONTRÓ, no se escribe el id. Un
        // id en pantalla es el defecto que esto viene a arreglar.
        "ficha que ya no está";
      const especie = typeof c.especie === "string" && c.especie ? ` (${c.especie})` : "";
      return { id: id ?? pacienteId, texto: `${nombre}${especie}`, origen };
    });

  return r.rows.map((x) => ({
    id: x.id,
    cola: x.cola,
    entidad: x.entidad,
    origenId: x.origen_id,
    destinoId: x.destino_id,
    destinoNombre: x.destino_nombre,
    detalle: x.detalle,
    candidatos: x.candidatos ?? [],
    estado: x.estado,
    creadoEn: x.creado_en,
    cambioDeshacibleId: x.cambio_deshacible_id,
    motivoResolucion: x.motivo_resolucion,
    resueltoPor: x.resuelto_por,
    resueltoEn: x.resuelto_en,
    ultimasConsultas: x.ultimas_consultas ?? [],
    candidatosLegibles: enPalabras(x.candidatos),
  }));
}

export async function resolverPendiente(
  db: PoolClient,
  tenantId: string,
  id: string,
  personaId: string,
  estado: "resuelto" | "descartado"
): Promise<boolean> {
  const r = await db.query(
    `UPDATE mig_pendientes
        SET estado = $4, resuelto_por = $3, resuelto_en = now()
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'`,
    [tenantId, id, personaId, estado]
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Asigna el dueño de un paciente que la migración no pudo unir.
 *
 * Es la única cola que se resuelve CON UNA ACCIÓN y no solo marcándola:
 * las demás mandan a la pantalla donde se arregla el dato. Acá el dato
 * que falta es exactamente el que la cola conoce.
 *
 * ---------------------------------------------------------------------
 * PASA POR `cambiarDueno`, Y ESO ES EL ARREGLO
 * ---------------------------------------------------------------------
 *
 * Acá había un `UPDATE pacientes SET propietario_id` propio. Funcionaba,
 * y por eso mismo las 964 asignaciones de Medicavet **no se podían
 * revertir, ni se veían en la línea de tiempo, ni dejaban quién las
 * hizo**: el único registro era que la fila pasó a «resuelto».
 *
 * Ahora la cola usa el mismo punto único que la ficha del paciente, con
 * el `pendienteId` adentro para que «Deshacer» devuelva también la fila
 * a pendiente. El motivo es `sin_identificar` porque es exactamente lo
 * que pasó: la mascota estaba en la ficha de paso y se le puso su dueño.
 */
export async function asignarDuenoDePaciente(
  db: PoolClient,
  tenantId: string,
  pendienteId: string,
  propietarioId: string,
  personaId: string
): Promise<{ ok: boolean; motivo?: string; cambioId?: string; pacienteNombre?: string }> {
  const p = await db.query<{ destino_id: string | null; cola: string }>(
    `SELECT destino_id, cola FROM mig_pendientes
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'`,
    [tenantId, pendienteId]
  );
  const fila = p.rows[0];
  if (!fila) return { ok: false, motivo: "Esa fila ya no está pendiente." };
  if (fila.cola !== "paciente_sin_dueno") {
    return { ok: false, motivo: "Esta cola no se resuelve asignando un dueño." };
  }
  if (!fila.destino_id) {
    return { ok: false, motivo: "La fila no apunta a ningún paciente." };
  }

  try {
    const r = await cambiarDueno(db, tenantId, {
      pacienteId: fila.destino_id,
      propietarioNuevoId: propietarioId,
      motivo: "sin_identificar",
      personaId,
      pendienteId,
      // NO SE MUEVE NADA PENDIENTE desde la cola: la mascota estaba en
      // la ficha de paso, que no tiene paquetes ni avisos propios. Si
      // alguna vez los tuviera, serían de la ficha de paso y no de este
      // cliente.
      moverPendientes: false,
    });
    await resolverPendiente(db, tenantId, pendienteId, personaId, "resuelto");
    return { ok: true, cambioId: r.cambioId, pacienteNombre: r.pacienteNombre };
  } catch (err) {
    if (err instanceof CambioDeDuenoInvalido) return { ok: false, motivo: err.message };
    throw err;
  }
}

// =====================================================================
// EL ESTADO DE LA MIGRACIÓN Y EL INTERRUPTOR DE LOS ENVÍOS
// =====================================================================

export interface EstadoMigracion {
  migracionEnCurso: boolean;
  activadaEn: string | null;
  liberadaEn: string | null;
  liberadaPor: string | null;
  lotes: Array<{
    id: string;
    etapa: string;
    modo: string;
    archivos: string[];
    empezadoEn: string;
    terminadoEn: string | null;
    resumen: Record<string, unknown>;
  }>;
  importados: { clientes: number; pacientes: number; servicios: number };
  /**
   * A cuántos clientes se les podría escribir si se encienden los
   * envíos. ES EL NÚMERO QUE VA EN LA CONFIRMACIÓN: «encender» suena
   * inofensivo hasta que uno ve que son 2 800 personas.
   */
  alcanzablesPorCorreo: number;
  pendientesSinResolver: number;
}

export async function estadoDeMigracion(
  db: PoolClient,
  tenantId: string
): Promise<EstadoMigracion> {
  const t = await db.query<{
    migracion_en_curso: boolean;
    migracion_activada_en: string | null;
    envios_liberados_en: string | null;
    liberada_por: string | null;
  }>(
    `SELECT t.migracion_en_curso, t.migracion_activada_en::text, t.envios_liberados_en::text,
            p.nombre AS liberada_por
       FROM tenants t LEFT JOIN personas p ON p.id = t.envios_liberados_por
      WHERE t.id = $1`,
    [tenantId]
  );

  const lotes = await db.query<{
    id: string;
    etapa: string;
    modo: string;
    archivos: string[];
    empezado_en: string;
    terminado_en: string | null;
    resumen: Record<string, unknown>;
  }>(
    `SELECT id, etapa, modo, archivos, empezado_en::text, terminado_en::text, resumen
       FROM mig_lotes WHERE tenant_id = $1 ORDER BY empezado_en DESC LIMIT 20`,
    [tenantId]
  );

  const n = async (sql: string): Promise<number> => {
    const r = await db.query<{ n: string }>(sql, [tenantId]);
    return Number(r.rows[0]?.n ?? 0);
  };

  return {
    migracionEnCurso: t.rows[0]?.migracion_en_curso ?? false,
    activadaEn: t.rows[0]?.migracion_activada_en ?? null,
    liberadaEn: t.rows[0]?.envios_liberados_en ?? null,
    liberadaPor: t.rows[0]?.liberada_por ?? null,
    lotes: lotes.rows.map((l) => ({
      id: l.id,
      etapa: l.etapa,
      modo: l.modo,
      archivos: l.archivos ?? [],
      empezadoEn: l.empezado_en,
      terminadoEn: l.terminado_en,
      resumen: l.resumen ?? {},
    })),
    importados: {
      clientes: await n(
        `SELECT count(*)::text AS n FROM propietarios WHERE tenant_id = $1 AND origen_id IS NOT NULL`
      ),
      pacientes: await n(
        `SELECT count(*)::text AS n FROM pacientes WHERE tenant_id = $1 AND origen_id IS NOT NULL`
      ),
      servicios: await n(
        `SELECT count(*)::text AS n FROM inv_servicios WHERE tenant_id = $1 AND origen_id IS NOT NULL`
      ),
    },
    alcanzablesPorCorreo: await n(
      `SELECT count(*)::text AS n FROM propietarios
        WHERE tenant_id = $1 AND unificado_hacia_id IS NULL
          AND (email IS NOT NULL AND email <> '')`
    ),
    pendientesSinResolver: await n(
      `SELECT count(*)::text AS n FROM mig_pendientes WHERE tenant_id = $1 AND estado = 'pendiente'`
    ),
  };
}

/**
 * Enciende los envíos de la clínica.
 *
 * NO LO HACE EL GUION AL TERMINAR, y es a propósito. El guion sabe que
 * cargó 2 800 clientes; no sabe si alguien ya revisó que los teléfonos
 * estén bien, ni si la clínica quiere empezar a escribirles hoy. Esto
 * lo aprieta una persona, mirando el número de a cuántos alcanza, y
 * queda su nombre.
 */
export async function liberarEnvios(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<void> {
  await db.query(
    `UPDATE tenants
        SET migracion_en_curso = false,
            envios_liberados_por = $2,
            envios_liberados_en = now()
      WHERE id = $1`,
    [tenantId, personaId]
  );
}

/** Vuelve a apagarlos. Existe porque equivocarse tiene que ser reversible. */
export async function volverAApagarEnvios(
  db: PoolClient,
  tenantId: string,
  personaId: string
): Promise<void> {
  await db.query(
    `UPDATE tenants
        SET migracion_en_curso = true,
            migracion_activada_en = now(),
            envios_liberados_por = $2,
            envios_liberados_en = NULL
      WHERE id = $1`,
    [tenantId, personaId]
  );
}
