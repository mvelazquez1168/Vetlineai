import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { esFichaDePaso, fichaDePaso } from "./fichaDePaso";

// ---------------------------------------------------------------------
// CAMBIAR DE DUEÑO, DEJAR SIN DUEÑO, Y DESHACERLO
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTO CIERRA
// ---------------------------------------------------------------------
//
// El único lugar del sistema que cambiaba el dueño de una mascota era la
// cola «Pacientes por asignar dueño» de la migración, **con un solo clic
// y sin confirmación**. En Medicavet esa cola tiene 964 filas: un error
// de dedo mandaba la mascota a otro cliente, y no había forma de volver
// atrás. Y para el caso normal —la mascota pasa a otro miembro de la
// familia— no había ninguna pantalla.
//
// ---------------------------------------------------------------------
// UNA SOLA FUNCIÓN PARA LOS TRES CAMINOS
// ---------------------------------------------------------------------
//
// `cambiarDueno` la usan la ficha del paciente, «Dejar sin dueño» y la
// cola de la migración. No es prolijidad: es lo que hace que los tres
// dejen el mismo registro y que el «Deshacer» sirva para los tres. La
// cola tenía su propio UPDATE y por eso sus asignaciones no se podían
// revertir.
//
// ---------------------------------------------------------------------
// LO QUE NO SE MUEVE, Y POR QUÉ
// ---------------------------------------------------------------------
//
// Las ventas, los comprobantes y los paquetes ya consumidos **se quedan
// con el cliente anterior**. Son de quien pagó: mover una factura
// emitida a otro cliente sería reescribir un documento legal, y mover
// una venta cambiaría el histórico de compras de dos personas a la vez.
//
// Lo PENDIENTE —un paquete vigente de esta mascota, los avisos que
// todavía no salieron— sí se puede mover, y es una decisión de quien
// hace el cambio: cuando la mascota pasó de verdad a otro dueño, el
// paquete de baños que le queda es del dueño nuevo; cuando se corrige un
// error de asignación, nunca fue del otro.
// ---------------------------------------------------------------------

export const MOTIVOS_CAMBIO_DUENO = [
  { clave: "error_asignacion", etiqueta: "Se había asignado mal" },
  { clave: "cambio_de_dueno", etiqueta: "La mascota cambió de dueño" },
  { clave: "sin_identificar", etiqueta: "No se sabe quién es el dueño" },
  { clave: "otro", etiqueta: "Otro (explicar)" },
] as const;

export type MotivoCambioDueno = (typeof MOTIVOS_CAMBIO_DUENO)[number]["clave"];

export class CambioDeDuenoInvalido extends Error {}

// ---------------------------------------------------------------------
// LO QUE LA CONFIRMACIÓN MUESTRA — sección 6 del prompt
// ---------------------------------------------------------------------
//
// «¿Asignar a TOÑO al cliente Juan José Méndez Campos (cédula
// 1-2345-6789, 2 mascotas: Rocky, Luna; última visita: marzo 2026)?»
//
// Los cinco datos están elegidos para RECONOCER a una persona, que es
// la pregunta real: el nombre no alcanza —hay tres Juan Méndez— y el id
// no le dice nada a nadie. La identificación y el teléfono identifican;
// las mascotas y la última visita son lo que hace decir «ah sí, es él».
// ---------------------------------------------------------------------

export interface ClienteParaConfirmar {
  id: string;
  nombre: string;
  identificacion: string | null;
  telefono: string | null;
  email: string | null;
  mascotas: string[];
  ultimaVisita: string | null;
  /** Es la ficha de paso de la migración, no un cliente real. */
  esFichaDePaso: boolean;
}

export async function clienteParaConfirmar(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<ClienteParaConfirmar | null> {
  const r = await db.query<{
    id: string;
    nombre: string;
    identificacion: string | null;
    telefono: string | null;
    email: string | null;
    mascotas: string[] | null;
    ultima_visita: string | null;
  }>(
    `SELECT pr.id, pr.nombre,
            NULLIF(concat_ws(' ', ti.etiqueta, pr.numero_identificacion), '') AS identificacion,
            pr.telefono, pr.email,
            (SELECT array_agg(pa.nombre ORDER BY pa.nombre)
               FROM pacientes pa
              WHERE pa.propietario_id = pr.id AND COALESCE(pa.estado, 'activo') = 'activo'
            ) AS mascotas,
            (SELECT max(a.creado_en)::date::text
               FROM atenciones a
               JOIN pacientes p2 ON p2.id = a.paciente_id
              WHERE p2.propietario_id = pr.id) AS ultima_visita
       FROM propietarios pr
       LEFT JOIN tipos_identificacion ti ON ti.id = pr.tipo_identificacion_id
      WHERE pr.tenant_id = $1 AND pr.id = $2`,
    [tenantId, propietarioId]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id,
    nombre: f.nombre,
    identificacion: f.identificacion,
    telefono: f.telefono,
    email: f.email,
    mascotas: f.mascotas ?? [],
    ultimaVisita: f.ultima_visita,
    esFichaDePaso: await esFichaDePaso(db, tenantId, propietarioId),
  };
}

export interface PendienteQueSeMueve {
  que: string;
  detalle: string;
}

/**
 * Lo que se le puede ofrecer mover al dueño nuevo.
 *
 * SOLO LO QUE TODAVÍA NO PASÓ. Un paquete vigente con saldo, un aviso
 * que quedó esperando la franja horaria. Nada de lo ya cobrado o ya
 * enviado.
 */
export async function pendientesQueSeMueven(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<PendienteQueSeMueve[]> {
  const salida: PendienteQueSeMueve[] = [];

  const paquetes = await db.query<{ nombre: string; vence_en: string }>(
    `SELECT pl.nombre, p.vence_en::text AS vence_en
       FROM fid_paquetes p
       JOIN fid_paquete_plantillas pl ON pl.id = p.plantilla_id
      WHERE p.tenant_id = $1 AND p.paciente_id = $2 AND p.estado = 'vigente'`,
    [tenantId, pacienteId]
  );
  for (const p of paquetes.rows) {
    salida.push({ que: "paquete", detalle: `${p.nombre} (vence el ${p.vence_en})` });
  }

  const avisos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM notificaciones
      WHERE tenant_id = $1 AND paciente_id = $2 AND estado = 'encolada'`,
    [tenantId, pacienteId]
  );
  if (avisos.rows[0].n !== "0") {
    salida.push({
      que: "avisos",
      detalle: `${avisos.rows[0].n} aviso(s) que todavía no salieron`,
    });
  }

  return salida;
}

export interface ResultadoCambioDueno {
  cambioId: string;
  pacienteNombre: string;
  anterior: { id: string; nombre: string };
  nuevo: { id: string; nombre: string };
  movidos: PendienteQueSeMueve[];
}

/**
 * Cambia el dueño de una mascota.
 *
 * `propietarioNuevoId = null` significa **dejarla sin dueño**: vuelve a
 * la ficha de paso de la migración y a la cola «Pacientes por asignar
 * dueño». Es un caso de verdad —se asignó mal y todavía no se sabe quién
 * es— y no un borrado: la mascota, su número de expediente y toda su
 * historia siguen donde están.
 *
 * Corre dentro de la transacción de quien llama: el UPDATE del paciente,
 * el registro del cambio, el evento de la línea de tiempo y la fila de
 * la cola pasan juntos o no pasan.
 */
export async function cambiarDueno(
  db: PoolClient,
  tenantId: string,
  datos: {
    pacienteId: string;
    /** `null` = dejar sin dueño. */
    propietarioNuevoId: string | null;
    motivo: MotivoCambioDueno;
    nota?: string | null;
    personaId: string | null;
    /** Mover el paquete vigente y los avisos encolados al dueño nuevo. */
    moverPendientes?: boolean;
    /** La fila de la cola que este cambio resuelve, si vino de ahí. */
    pendienteId?: string | null;
  }
): Promise<ResultadoCambioDueno> {
  if (!MOTIVOS_CAMBIO_DUENO.some((m) => m.clave === datos.motivo)) {
    throw new CambioDeDuenoInvalido("Hay que elegir un motivo del cambio.");
  }
  if (datos.motivo === "otro" && !datos.nota?.trim()) {
    throw new CambioDeDuenoInvalido("Con el motivo «Otro» hace falta explicar por qué.");
  }

  const pac = await db.query<{ nombre: string; propietario_id: string; dueno: string }>(
    `SELECT pa.nombre, pa.propietario_id, pr.nombre AS dueno
       FROM pacientes pa
       JOIN propietarios pr ON pr.id = pa.propietario_id
      WHERE pa.tenant_id = $1 AND pa.id = $2`,
    [tenantId, datos.pacienteId]
  );
  if (!pac.rows[0]) throw new CambioDeDuenoInvalido("Esa mascota no existe.");
  const anteriorId = pac.rows[0].propietario_id;

  // EL DESTINO. Sin dueño nuevo, la ficha de paso —creada acá si la
  // clínica todavía no la tenía—.
  const nuevoId = datos.propietarioNuevoId ?? (await fichaDePaso(db, tenantId));

  if (nuevoId === anteriorId) {
    throw new CambioDeDuenoInvalido(
      `${pac.rows[0].nombre} ya es de ${pac.rows[0].dueno}: no hay nada que cambiar.`
    );
  }

  const nuevo = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE tenant_id = $1 AND id = $2`,
    [tenantId, nuevoId]
  );
  if (!nuevo.rows[0]) throw new CambioDeDuenoInvalido("Ese cliente no existe.");

  await db.query(`UPDATE pacientes SET propietario_id = $3 WHERE tenant_id = $1 AND id = $2`, [
    tenantId,
    datos.pacienteId,
    nuevoId,
  ]);

  // LO PENDIENTE, SI SE PIDIÓ. Se calcula ANTES de moverlo para poder
  // decir en el informe qué se movió: después del UPDATE la consulta
  // devolvería lo mismo, pero ya con el dueño nuevo, y no se podría
  // distinguir lo movido de lo que ya era de él.
  const paraMover = datos.moverPendientes
    ? await pendientesQueSeMueven(db, tenantId, datos.pacienteId)
    : [];
  if (datos.moverPendientes) {
    await db.query(
      `UPDATE fid_paquetes SET propietario_id = $3
        WHERE tenant_id = $1 AND paciente_id = $2 AND estado = 'vigente'`,
      [tenantId, datos.pacienteId, nuevoId]
    );
    await db.query(
      `UPDATE notificaciones SET destinatario_id = $3
        WHERE tenant_id = $1 AND paciente_id = $2 AND estado = 'encolada'
          AND destinatario_tipo = 'propietario'`,
      [tenantId, datos.pacienteId, nuevoId]
    );
  }

  const cambio = await db.query<{ id: string }>(
    `INSERT INTO paciente_cambios_dueno
       (tenant_id, paciente_id, propietario_anterior_id, propietario_nuevo_id,
        motivo, nota, pendiente_id, persona_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      tenantId,
      datos.pacienteId,
      anteriorId,
      nuevoId,
      datos.motivo,
      datos.nota?.trim() || null,
      datos.pendienteId ?? null,
      datos.personaId,
    ]
  );
  const cambioId = cambio.rows[0].id;

  await registrarEventoDelCambio(db, tenantId, {
    cambioId,
    pacienteId: datos.pacienteId,
    propietarioId: nuevoId,
    personaId: datos.personaId,
    de: pac.rows[0].dueno,
    a: nuevo.rows[0].nombre,
    motivo: datos.motivo,
    nota: datos.nota?.trim() || null,
  });

  // SI QUEDÓ SIN DUEÑO, VUELVE A LA COLA. La mascota tiene que volver a
  // aparecer donde se resuelve, porque es justamente lo que falta.
  if (datos.propietarioNuevoId === null) {
    await volverALaColaDeSinDueno(db, tenantId, datos.pacienteId, pac.rows[0].nombre);
  }

  return {
    cambioId,
    pacienteNombre: pac.rows[0].nombre,
    anterior: { id: anteriorId, nombre: pac.rows[0].dueno },
    nuevo: { id: nuevoId, nombre: nuevo.rows[0].nombre },
    movidos: paraMover,
  };
}

/**
 * El evento de la línea de tiempo del paciente.
 *
 * EL TEXTO VA EN `resumen` Y EL MOTIVO EN `nota`, que es de donde los
 * lee `lineaDeTiempo`. No se copia nada del origen: el nombre de los
 * dos clientes sí se congela acá a propósito —si mañana el cliente se
 * renombra, lo que pasó ese día fue el cambio al nombre que tenía—.
 */
async function registrarEventoDelCambio(
  db: PoolClient,
  tenantId: string,
  d: {
    cambioId: string;
    pacienteId: string;
    propietarioId: string;
    personaId: string | null;
    de: string;
    a: string;
    motivo: MotivoCambioDueno;
    nota: string | null;
  }
): Promise<void> {
  const etiqueta =
    MOTIVOS_CAMBIO_DUENO.find((m) => m.clave === d.motivo)?.etiqueta ?? d.motivo;
  await registrarInteraccion(db, {
    tenantId,
    tipo: "dueno_cambiado",
    pacienteId: d.pacienteId,
    propietarioId: d.propietarioId,
    origenTabla: "paciente_cambios_dueno",
    origenId: d.cambioId,
    personaId: d.personaId,
    resumen: `Pasó de ${d.de} a ${d.a}`,
    nota: d.nota ? `${etiqueta}: ${d.nota}` : etiqueta,
  });
}

/**
 * Devuelve la mascota a la cola «Pacientes por asignar dueño».
 *
 * Si ya tenía una fila, la reabre; si no, la crea. No se crea una
 * segunda: la cola es «qué falta», y la misma mascota faltando dos veces
 * sería trabajo duplicado para quien la resuelva.
 */
async function volverALaColaDeSinDueno(
  db: PoolClient,
  tenantId: string,
  pacienteId: string,
  pacienteNombre: string
): Promise<void> {
  const ya = await db.query<{ id: string }>(
    `SELECT id FROM mig_pendientes
      WHERE tenant_id = $1 AND cola = 'paciente_sin_dueno' AND destino_id = $2
      ORDER BY creado_en DESC LIMIT 1`,
    [tenantId, pacienteId]
  );
  if (ya.rows[0]) {
    await db.query(
      `UPDATE mig_pendientes
          SET estado = 'pendiente', resuelto_por = NULL, resuelto_en = NULL
        WHERE id = $1`,
      [ya.rows[0].id]
    );
    return;
  }
  await db.query(
    `INSERT INTO mig_pendientes (tenant_id, cola, entidad, destino_id, detalle, candidatos, estado)
     VALUES ($1, 'paciente_sin_dueno', 'paciente', $2, $3, '[]'::jsonb, 'pendiente')`,
    [
      tenantId,
      pacienteId,
      `«${pacienteNombre}» quedó sin dueño desde la ficha del paciente: hay que asignarle el suyo.`,
    ]
  );
}

// ---------------------------------------------------------------------
// EL NOMBRE QUE TRAÍA EL EXPEDIENTE
// ---------------------------------------------------------------------
//
// VIVE ACÁ Y NO EN LA RUTA. Estaba dentro de `pacientes.routes.ts`, y
// por eso el verificador no podía llamarla: una función que no se
// puede probar sola es una función que se prueba por casualidad, y el
// defecto de «Lilith» lo encontró Miguel en la pantalla, no una
// aserción.

/**
 * El nombre de dueño que traía el expediente del sistema anterior.
 *
 * Es lo que precarga el buscador (sección 6): la migración ya sabe que
 * el expediente decía «juan jose mendez campos» y no se pudo unir, y
 * hacer que la recepción lo vuelva a tipear es pedirle que adivine un
 * dato que el sistema tiene escrito.
 *
 * Sale del `detalle` de la fila de la cola, que es donde la migración lo
 * dejó. No hay una columna para esto: agregarla habría significado
 * recorrer la migración entera para llenarla, y el dato ya está.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE ESTO CORRIGE (reportado el 4 de diciembre)
 * ---------------------------------------------------------------------
 *
 * La primera versión tomaba **el primer texto entre comillas angulares**
 * del detalle. Pero la migración escribe la MASCOTA PRIMERO:
 *
 *     «Lilith»: el dueño «sergio mora montenegro» no coincide con un
 *     solo cliente. Está cargada con una ficha de paso.
 *
 * Así que «¿De quién es Lilith?» buscaba «Lilith», no encontraba a nadie
 * —ningún cliente se llama como la mascota— y lo único que quedaba era
 * «Crear cliente nuevo». La precarga, que existe para ahorrar trabajo,
 * estaba estorbando.
 *
 * ---------------------------------------------------------------------
 * LOS CINCO FORMATOS QUE LA MIGRACIÓN ESCRIBE DE VERDAD
 * ---------------------------------------------------------------------
 *
 * Se leyeron de producción antes de tocar el código, con su conteo en
 * Medicavet:
 *
 *   A. `«Luna» no trae nombre de dueño en Digital Vet. …`
 *      → no hay nombre de dueño. (`etapa1.ts`)
 *   B. `«Coco»: el dueño «sergio mora montenegro» no coincide con un
 *      solo cliente. …` → 16 filas. **El dueño es el SEGUNDO texto
 *      entre comillas.** (`etapa1.ts`)
 *   C. `«Cocoa» no estaba en el reporte de pacientes: se creó desde su
 *      expediente. Le falta la especie, la raza y el sexo[, y el
 *      dueño].` → 782 filas. No hay nombre de dueño; ojo que termina
 *      con la palabra «dueño» sin nombre detrás. (`etapa2Carga.ts`)
 *   D. `La consulta del 2020-03-02 no trae nombre de mascota y su
 *      expediente «000811» no está entre los pacientes importados. No
 *      se cargó.` → 168 filas. Lo que va entre comillas es un NÚMERO DE
 *      EXPEDIENTE, no un nombre. (`etapa2Carga.ts`)
 *   E. `«Lilith» quedó sin dueño desde la ficha del paciente: …` → las
 *      que vuelven a la cola por «Dejar sin dueño». Sin nombre de dueño.
 *      (`pacientes/duenoDelPaciente.ts`)
 *
 * De los cinco, **solo el B tiene nombre de dueño**. En los otros cuatro
 * lo correcto es dejar el buscador vacío: una precarga equivocada es peor
 * que ninguna, porque hace buscar dos veces.
 *
 * ---------------------------------------------------------------------
 * LA REGLA, Y SU CINTURÓN
 * ---------------------------------------------------------------------
 *
 * Se toma el texto entre comillas que viene **después de la palabra
 * “dueño”**, y nada más. Y además se compara contra el nombre de la
 * propia mascota: si coincide, se descarta. Lo segundo es redundante con
 * lo primero —y por eso mismo vale la pena—: es lo que impide que un
 * formato nuevo vuelva a poner el nombre de la mascota en el buscador.
 */
export async function nombreDeDuenoDelExpediente(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<string | null> {
  const r = await db.query<{ detalle: string; mascota: string | null }>(
    `SELECT p.detalle, pa.nombre AS mascota
       FROM mig_pendientes p
       LEFT JOIN pacientes pa ON pa.id = p.destino_id
      WHERE p.tenant_id = $1 AND p.cola = 'paciente_sin_dueno' AND p.destino_id = $2
      ORDER BY p.creado_en DESC LIMIT 1`,
    [tenantId, pacienteId]
  );
  const fila = r.rows[0];
  if (!fila?.detalle) return null;

  // «dueño «X»» o «dueña «X»». Exige las comillas angulares PEGADAS a la
  // palabra: así «…no trae nombre de dueño en Digital Vet» y «…y el
  // dueño.» no enganchan nada, que es lo correcto para esos formatos.
  const m = fila.detalle.match(/due[ñn][oa]\s+«([^»]{2,80})»/i);
  if (!m) return null;
  const candidato = m[1].trim();
  if (!candidato) return null;

  // EL CINTURÓN: nunca el nombre de la propia mascota.
  //
  // `localeCompare` con `sensitivity: "base"` y no un barrido de
  // combinantes: ignora tildes y mayúsculas sin meter un rango de
  // caracteres invisibles en el código, que es lo que había acá y nadie
  // podía leer.
  const mismoNombre = (a: string, b: string) =>
    a.trim().localeCompare(b.trim(), "es", { sensitivity: "base" }) === 0;
  if (fila.mascota && mismoNombre(candidato, fila.mascota)) return null;

  return candidato;
}

// ---------------------------------------------------------------------
// DESHACER
// ---------------------------------------------------------------------

/** Cuántos días se puede deshacer un cambio. Lo pide el prompt. */
export const DIAS_PARA_DESHACER = 7;

export interface CambioDeshacible {
  id: string;
  pacienteId: string;
  pacienteNombre: string;
  anteriorNombre: string | null;
  nuevoNombre: string;
  motivo: string;
  cuando: string;
  quien: string | null;
}

/**
 * Los cambios de los últimos 7 días que todavía se pueden deshacer.
 *
 * Por paciente, el ÚLTIMO nada más. Deshacer uno del medio dejaría a la
 * mascota con un dueño que ninguno de los dos cambios eligió.
 */
export async function cambiosDeshacibles(
  db: PoolClient,
  tenantId: string,
  pacienteIds?: string[]
): Promise<CambioDeshacible[]> {
  const r = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    anterior: string | null;
    nuevo: string;
    motivo: string;
    cuando: string;
    quien: string | null;
  }>(
    `SELECT DISTINCT ON (c.paciente_id)
            c.id, c.paciente_id, pa.nombre AS paciente,
            ant.nombre AS anterior, nue.nombre AS nuevo,
            c.motivo, c.creado_en::text AS cuando, per.nombre AS quien
       FROM paciente_cambios_dueno c
       JOIN pacientes pa ON pa.id = c.paciente_id
       LEFT JOIN propietarios ant ON ant.id = c.propietario_anterior_id
       JOIN propietarios nue ON nue.id = c.propietario_nuevo_id
       LEFT JOIN personas per ON per.id = c.persona_id
      WHERE c.tenant_id = $1
        AND c.deshecho_en IS NULL
        AND c.creado_en >= now() - ($2::int || ' days')::interval
        AND ($3::uuid[] IS NULL OR c.paciente_id = ANY($3::uuid[]))
      ORDER BY c.paciente_id, c.creado_en DESC`,
    [tenantId, DIAS_PARA_DESHACER, pacienteIds && pacienteIds.length > 0 ? pacienteIds : null]
  );
  return r.rows.map((f) => ({
    id: f.id,
    pacienteId: f.paciente_id,
    pacienteNombre: f.paciente,
    anteriorNombre: f.anterior,
    nuevoNombre: f.nuevo,
    motivo: MOTIVOS_CAMBIO_DUENO.find((m) => m.clave === f.motivo)?.etiqueta ?? f.motivo,
    cuando: f.cuando,
    quien: f.quien,
  }));
}

/**
 * Deshace un cambio: la mascota vuelve al dueño que tenía.
 *
 * Y SI EL CAMBIO VINO DE LA COLA, la fila vuelve a pendiente. Es la
 * mitad que faltaba: devolver la mascota y dejar la fila marcada como
 * resuelta habría escondido el trabajo que volvió a aparecer.
 *
 * NO BORRA EL CAMBIO. Queda con `deshecho_en`: que alguien asignó mal y
 * lo corrigió es parte de la historia, y borrarlo dejaría la línea de
 * tiempo contando un cambio que ya no se puede explicar.
 */
export async function deshacerCambioDeDueno(
  db: PoolClient,
  tenantId: string,
  cambioId: string,
  personaId: string | null
): Promise<{ pacienteNombre: string; volvioA: string }> {
  const r = await db.query<{
    paciente_id: string;
    paciente: string;
    anterior_id: string | null;
    anterior: string | null;
    pendiente_id: string | null;
  }>(
    `SELECT c.paciente_id, pa.nombre AS paciente,
            c.propietario_anterior_id AS anterior_id, ant.nombre AS anterior,
            c.pendiente_id
       FROM paciente_cambios_dueno c
       JOIN pacientes pa ON pa.id = c.paciente_id
       LEFT JOIN propietarios ant ON ant.id = c.propietario_anterior_id
      WHERE c.tenant_id = $1 AND c.id = $2
        AND c.deshecho_en IS NULL
        AND c.creado_en >= now() - ($3::int || ' days')::interval`,
    [tenantId, cambioId, DIAS_PARA_DESHACER]
  );
  const f = r.rows[0];
  if (!f) {
    throw new CambioDeDuenoInvalido(
      `Ese cambio ya se deshizo o tiene más de ${DIAS_PARA_DESHACER} días. ` +
        "Se puede corregir con «Cambiar de dueño», que deja su propio registro."
    );
  }
  if (!f.anterior_id) {
    throw new CambioDeDuenoInvalido(
      "Ese cambio no guardó a quién pertenecía antes, así que no se puede deshacer solo."
    );
  }

  await db.query(`UPDATE pacientes SET propietario_id = $3 WHERE tenant_id = $1 AND id = $2`, [
    tenantId,
    f.paciente_id,
    f.anterior_id,
  ]);
  await db.query(
    `UPDATE paciente_cambios_dueno
        SET deshecho_en = now(), deshecho_por = $3
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, cambioId, personaId]
  );

  if (f.pendiente_id) {
    await db.query(
      `UPDATE mig_pendientes
          SET estado = 'pendiente', resuelto_por = NULL, resuelto_en = NULL
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, f.pendiente_id]
    );
  }

  await registrarInteraccion(db, {
    tenantId,
    tipo: "dueno_cambiado",
    pacienteId: f.paciente_id,
    propietarioId: f.anterior_id,
    origenTabla: "paciente_cambios_dueno",
    // El id del evento de deshacer NO puede ser el del cambio: el
    // `ON CONFLICT (tipo, origen_tabla, origen_id)` de
    // `registrarInteraccion` lo descartaría como duplicado y el deshacer
    // no quedaría en la línea de tiempo.
    origenId: null,
    personaId,
    resumen: `Se deshizo el cambio de dueño: volvió a ${f.anterior}`,
    nota: "Alguien deshizo la asignación desde la pantalla.",
  });

  return { pacienteNombre: f.paciente, volvioA: f.anterior ?? "su dueño anterior" };
}
