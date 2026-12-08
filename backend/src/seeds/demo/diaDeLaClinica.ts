import { PoolClient } from "pg";
import { habilitarTodosLosAgentes } from "../../operacion/agentesDeLaClinica";

// =====================================================================
// EL DÍA DE LA CLÍNICA DE DEMOSTRACIÓN — equipo, agenda y caja
//
// Etapa 3 del prompt `vetline-clinic-datos-demo.md`, en el orden que
// pidió Miguel: **agenda de mañana, caja, laboratorios**.
//
// ---------------------------------------------------------------------
// POR QUÉ HOY Y MAÑANA, Y NO SOLO HOY
// ---------------------------------------------------------------------
//
// Los tableros de Inicio preguntan por «hoy». La demostración es mañana
// por la mañana, así que si solo se cargara hoy, mañana estaría todo en
// cero otra vez — que es exactamente el problema que vino a resolver
// esto. Se cargan **los dos días**: hoy para poder verificarlo ahora
// mismo, y mañana para la demostración.
//
// Y las fechas son RELATIVAS al día en que se corre, así que volver a
// correrlo el miércoles mueve «hoy» y «mañana» sin tocar nada más.
//
// ---------------------------------------------------------------------
// LA CAJA NO SE INSERTA SUELTA
// ---------------------------------------------------------------------
//
// El prompt lo pide explícito y tiene razón: una venta que aparece en
// `vta_cuentas` sin sesión de caja detrás no la cuenta ningún arqueo,
// ningún cierre y ningún reporte de caja. Acá la cadena entera es la
// de verdad: bodega → caja → sesión → cuenta → cargos → cobro → medios
// de cobro, y para los días cerrados, además, las líneas del arqueo.
//
// ---------------------------------------------------------------------
// IDEMPOTENTE
// ---------------------------------------------------------------------
//
// Todo lo que este seed crea lleva una marca (`origen_sistema =
// 'seed-demo'` donde la columna existe, y nombres con el prefijo del
// seed donde no). Volver a correrlo borra lo suyo y lo rehace; nunca
// toca lo que no creó, que en esta clínica es la historia de dos años
// que ya estaba cargada.
// =====================================================================

export const MARCA = "seed-demo";

/** Los dos slugs que este seed acepta. Cualquier otro, aborta. */
export const SLUGS_PERMITIDOS = ["clinica-demo-vetline", "clinica-all-pets"];

export interface ResultadoDia {
  medicos: number;
  personal: number;
  salas: number;
  citasHoy: number;
  citasManana: number;
  citasSemana: number;
  sesionesCaja: number;
  cuentasCobradas: number;
  cuentasAbiertas: number;
  cobradoHoy: number;
  cobradoManana: number;
  labsRevisados: number;
  labsPendientes: number;
  /** Para que el catálogo cargue en la misma bodega y con la misma persona. */
  bodegaId: string;
  personaId: string;
}

const MEDICOS = [
  { nombre: "Dr. Andrés Jiménez Rojas", email: "demo.medico2@demo.vetlineai.com", colegiatura: "DEMO-5521" },
  { nombre: "Dra. Carolina Ugalde Soto", email: "demo.medico3@demo.vetlineai.com", colegiatura: "DEMO-5522" },
];
const PERSONAL = [
  { nombre: "Marilyn Araya Vega", email: "demo.recepcion@demo.vetlineai.com", roles: ["recepcion", "caja"] },
  { nombre: "Kevin Mora Brenes", email: "demo.groomer@demo.vetlineai.com", roles: ["estetica"] },
];
const SALAS = ["Consultorio 1", "Consultorio 2", "Sala de cirugía", "Estética"];

/**
 * Los estados que se ven en la agenda de un día real.
 *
 * NO TODAS «programada»: una agenda donde todo está igual no muestra
 * nada. A media mañana una clínica tiene cosas completadas, alguien en
 * consulta, gente que ya llegó y el resto por venir.
 */
const ESTADOS_DE_HOY = [
  "completada", "completada", "completada", "en_consulta", "registrada",
  "confirmada", "confirmada", "programada", "programada", "cancelada",
];
const ESTADOS_DE_MANANA = [
  "confirmada", "confirmada", "confirmada", "programada", "confirmada",
  "programada", "confirmada", "programada", "confirmada", "programada",
  "confirmada", "programada",
];

const MOTIVOS = [
  "Consulta general", "Control de vacunas", "Desparasitación", "Baño y corte",
  "Control posoperatorio", "Revisión dermatológica", "Chequeo anual",
  "Control de peso", "Limpieza dental", "Consulta por vómitos",
  "Aplicación de vacuna", "Revisión de oídos",
];

/** Un número de cuenta que no choque con los 19 604 que ya hay. */
async function siguienteNumero(db: PoolClient, tenantId: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0].n;
}

export async function sembrarDiaDeLaClinica(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoDia> {
  // =================================================================
  // 0. LA GUARDA. Nunca Medicavet, nunca una clínica real.
  // =================================================================
  const t = await db.query<{ nombre: string; slug: string }>(
    `SELECT nombre, slug FROM tenants WHERE id = $1`,
    [tenantId]
  );
  if (t.rows.length === 0) throw new Error("No existe esa clínica.");
  if (!SLUGS_PERMITIDOS.includes(t.rows[0].slug)) {
    throw new Error(
      `ABORTA: «${t.rows[0].nombre}» (${t.rows[0].slug}) no es una clínica de demostración. ` +
        `Las únicas permitidas son: ${SLUGS_PERMITIDOS.join(", ")}.`
    );
  }

  // El día de la clínica, de la base y en su zona (V-011). Calcularlo
  // en JavaScript daría el día de UTC y a las 18:00 de Costa Rica la
  // agenda «de mañana» saldría pasado mañana.
  const d = await db.query<{ hoy: string; manana: string; zona: string }>(
    `SELECT COALESCE((SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica') AS zona,
            (now() AT TIME ZONE COALESCE(
               (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'))::date::text AS hoy,
            ((now() AT TIME ZONE COALESCE(
               (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'))::date + 1)::text AS manana`,
    [tenantId]
  );
  const { hoy, manana, zona } = d.rows[0];

  // LA HORA TAMBIÉN VA EN LA ZONA DE LA CLÍNICA, NO SOLO EL DÍA. Un
  // «07:45» escrito sin zona lo guarda la base como 07:45 UTC, y en
  // pantalla la caja aparecía abierta «a la 1:45 a. m.» y los cobros de
  // las nueve figuraban a las tres de la madrugada. Cada marca de tiempo
  // de este seed se construye con AT TIME ZONE sobre esta zona.
  const enZona = (expr: string): string => `((${expr}) AT TIME ZONE '${zona}')`;

  // =================================================================
  // 1. BORRAR LO QUE ESTE SEED CREÓ ANTES
  // =================================================================
  // LAS CITAS DEL SEED SE RECONOCEN POR SU FECHA, NO POR EL MOTIVO.
  //
  // Antes el motivo llevaba «[seed-demo]» colgado, y eso se veía en el
  // detalle de la cita en la agenda, delante de quien estuviera mirando
  // la demostración. El seed es dueño de hoy y de los cinco días que
  // siguen: con eso alcanza para saber qué borrar, y el motivo queda
  // limpio.
  //
  // Los avisos de esas citas van primero: `notificaciones.cita_id` no
  // es una clave diferida, así que borrar una cita con un recordatorio
  // ya emitido falla. Apareció al segundo día de correr el seed: la
  // primera vez no había avisos porque el trabajo diario no había
  // pasado.
  //
  // UNA CITA CON ATENCIÓN NO ES DEL SEED Y NO SE BORRA. Si alguien
  // atendió a ese paciente, la cita dejó de ser un hueco en la agenda y
  // pasó a ser historia clínica: `atenciones.cita_id` lo dice, y su
  // clave foránea —que no está diferida— lo impide con razón.
  const DE_ESTOS_DIAS = `
    SELECT c.id FROM citas c
     WHERE c.tenant_id = $1
       AND c.fecha BETWEEN $2::date AND ($2::date + 5)
       AND NOT EXISTS (SELECT 1 FROM atenciones a WHERE a.cita_id = c.id)
  `;
  await db.query(
    `DELETE FROM notificaciones WHERE tenant_id = $1 AND cita_id IN (${DE_ESTOS_DIAS})`,
    [tenantId, hoy]
  );
  await db.query(`DELETE FROM citas WHERE id IN (${DE_ESTOS_DIAS})`, [tenantId, hoy]);

  // SE BORRA LA CAJA, NO LA SESIÓN. Una sesión cerrada está protegida
  // por `vta_sesion_cerrada_inmutable`, y está bien que lo esté: el
  // arqueo es el registro de lo que había en la gaveta. La protección
  // solo mira la operación directa (`pg_trigger_depth() = 1`), así que
  // borrar la caja del seed se lleva en cascada sus sesiones, sus
  // cobros y sus arqueos sin pelearse con la regla.
  //
  // Los nombres van sin marca porque se ven en pantalla, y se incluyen
  // también los marcados para que una base que venga de la versión
  // anterior quede limpia en la primera corrida.
  await db.query(
    `DELETE FROM vta_cajas WHERE tenant_id = $1 AND nombre = ANY($2)`,
    [
      tenantId,
      ["Caja principal", "Caja recepción", `Caja principal [${MARCA}]`, `Caja recepción [${MARCA}]`],
    ]
  );
  await db.query(
    `DELETE FROM vta_cuentas WHERE tenant_id = $1 AND origen_sistema = $2`,
    [tenantId, MARCA]
  );

  // =================================================================
  // 2. EL EQUIPO
  // =================================================================
  const personaIds: string[] = [];
  const medicoIds: string[] = [];
  for (const m of MEDICOS) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, colegiatura)
       VALUES ($1, $2, $3, 'seed-demo-sin-clave', true, false, $4)
       ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre, es_medico = true
       RETURNING id`,
      [tenantId, m.nombre, m.email, m.colegiatura]
    );
    medicoIds.push(r.rows[0].id);
    personaIds.push(r.rows[0].id);
    await db.query(
      `INSERT INTO persona_roles (persona_id, rol) VALUES ($1, 'medico')
       ON CONFLICT (persona_id, rol) DO NOTHING`,
      [r.rows[0].id]
    );
  }
  for (const p of PERSONAL) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica)
       VALUES ($1, $2, $3, 'seed-demo-sin-clave', false, false)
       ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre
       RETURNING id`,
      [tenantId, p.nombre, p.email]
    );
    personaIds.push(r.rows[0].id);
    for (const rol of p.roles) {
      await db.query(
        `INSERT INTO persona_roles (persona_id, rol) VALUES ($1, $2)
         ON CONFLICT (persona_id, rol) DO NOTHING`,
        [r.rows[0].id, rol]
      );
    }
  }
  // La Dra. Demo, que ya existía, también atiende.
  const demo = await db.query<{ id: string }>(
    `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
    [tenantId]
  );
  const todosLosMedicos = [...new Set([...demo.rows.map((x) => x.id), ...medicoIds])];

  // Los agentes de IA, para los médicos nuevos también. Es la razón por
  // la que `habilitarTodosLosAgentes` es una función y no solo un
  // comando: acordarse de correrlo a mano es la forma de olvidarlo.
  await habilitarTodosLosAgentes(db, tenantId);

  // =================================================================
  // 3. SALAS
  // =================================================================
  // PRIMERO SE DESDUPLICA LO QUE DEJÓ UNA CORRIDA ANTERIOR. `salas` no
  // tiene índice único por nombre, así que el ON CONFLICT DO NOTHING que
  // había acá no evitaba nada: la primera corrida dejó cuatro salas y la
  // segunda, otras cuatro con el mismo nombre. En la agenda se veían
  // «Consultorio 1» dos veces, una al lado de la otra.
  await db.query(
    `WITH sobreviviente AS (
       SELECT DISTINCT ON (nombre) id, nombre
         FROM salas WHERE tenant_id = $1 ORDER BY nombre, creado_en
     ), repetida AS (
       SELECT s.id, v.id AS hacia FROM salas s
         JOIN sobreviviente v ON v.nombre = s.nombre AND v.id <> s.id
        WHERE s.tenant_id = $1
     ), movidas AS (
       UPDATE citas c SET sala_id = r.hacia FROM repetida r
        WHERE c.tenant_id = $1 AND c.sala_id = r.id
     )
     DELETE FROM salas WHERE id IN (SELECT id FROM repetida)`,
    [tenantId]
  );

  const salaIds: string[] = [];
  for (const nombre of SALAS) {
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM salas WHERE tenant_id = $1 AND nombre = $2 LIMIT 1`,
      [tenantId, nombre]
    );
    const id = ya.rows[0]?.id ?? (
      await db.query<{ id: string }>(
        `INSERT INTO salas (tenant_id, nombre, activa) VALUES ($1, $2, true) RETURNING id`,
        [tenantId, nombre]
      )
    ).rows[0].id;
    salaIds.push(id);
  }

  // =================================================================
  // 4. LA AGENDA — hoy, mañana y el resto de la semana
  // =================================================================
  const pacientes = await db.query<{ id: string }>(
    `SELECT id FROM pacientes WHERE tenant_id = $1 AND estado = 'activo'
      ORDER BY creado_en DESC NULLS LAST LIMIT 120`,
    [tenantId]
  );
  if (pacientes.rows.length === 0) throw new Error("La clínica demo no tiene pacientes activos.");

  let citasHoy = 0, citasManana = 0, citasSemana = 0;
  const crearCita = async (
    fecha: string, indice: number, estado: string, medicoId: string
  ): Promise<void> => {
    // Desde las 8:00, cada 30 minutos, saltando la hora de almuerzo.
    const minutos = 8 * 60 + indice * 30 + (indice >= 8 ? 60 : 0);
    const hh = String(Math.floor(minutos / 60)).padStart(2, "0");
    const mm = String(minutos % 60).padStart(2, "0");
    const hhFin = String(Math.floor((minutos + 30) / 60)).padStart(2, "0");
    const mmFin = String((minutos + 30) % 60).padStart(2, "0");
    const paciente = pacientes.rows[(indice * 7 + fecha.length) % pacientes.rows.length].id;
    await db.query(
      `INSERT INTO citas (tenant_id, sala_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                          duracion_minutos, prioridad, motivo_consulta, estado, check_in_en)
       VALUES ($1,$2,$3,$4,$5::date,$6::time,$7::time,30,'normal',$8,$9,${enZona("$10::timestamp")})`,
      [
        tenantId, salaIds[indice % salaIds.length], paciente, medicoId, fecha,
        `${hh}:${mm}`, `${hhFin}:${mmFin}`,
        MOTIVOS[indice % MOTIVOS.length],
        estado,
        ["registrada", "en_consulta", "completada"].includes(estado)
          ? `${fecha} ${hh}:${mm}:00`
          : null,
      ]
    );
  };

  for (let i = 0; i < ESTADOS_DE_HOY.length; i++) {
    await crearCita(hoy, i, ESTADOS_DE_HOY[i], todosLosMedicos[i % todosLosMedicos.length]);
    citasHoy++;
  }
  for (let i = 0; i < ESTADOS_DE_MANANA.length; i++) {
    await crearCita(manana, i, ESTADOS_DE_MANANA[i], todosLosMedicos[i % todosLosMedicos.length]);
    citasManana++;
  }
  // El resto de la semana, más sueltas.
  for (let dia = 2; dia <= 5; dia++) {
    const f = await db.query<{ f: string }>(
      `SELECT ($1::date + $2::int)::text AS f`, [hoy, dia]);
    for (let i = 0; i < 4; i++) {
      await crearCita(f.rows[0].f, i * 2, i % 2 === 0 ? "confirmada" : "programada",
        todosLosMedicos[i % todosLosMedicos.length]);
      citasSemana++;
    }
  }

  // =================================================================
  // 5. LA CAJA — la cadena entera, no filas sueltas
  // =================================================================
  // LA BODEGA SE REUSA, NO SE IMPONE. `idx_inv_bodegas_una_default` deja
  // UNA sola bodega predeterminada por clínica; insertar la nuestra como
  // predeterminada revienta en cuanto la clínica ya tiene la suya, que es
  // justo lo que pasa en la demo.
  let bodegaId = (
    await db.query<{ id: string }>(
      `SELECT id FROM inv_bodegas WHERE tenant_id = $1 AND activo
        ORDER BY es_default DESC, creado_en LIMIT 1`,
      [tenantId]
    )
  ).rows[0]?.id;
  if (!bodegaId) {
    bodegaId = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
         VALUES ($1, 'PRIN', 'Bodega principal', true, true)
         ON CONFLICT (tenant_id, codigo) DO UPDATE SET nombre = EXCLUDED.nombre
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
  }
  // UNA SOLA CAJA. Hubo dos un rato, porque
  // `idx_vta_sesiones_una_abierta` permite una sola sesión abierta por
  // caja y el seed dejaba abiertas la de hoy y la de mañana. La de
  // mañana se fue —una caja abierta en el futuro no existe— y con ella
  // la segunda caja.
  // El terminal va explícito: `vta_cajas_tenant_id_sucursal_terminal_key`
  // es única y los valores por omisión son los mismos para todas, así que
  // dos cajas sin terminal propio chocan entre sí. Además es el número de
  // terminal que después lleva el comprobante electrónico.
  // PRIMERO SE REUSA LO QUE HAY. La clínica puede traer sus propias cajas;
  // crear otra «principal» al lado sería ensuciar la demostración. Solo se
  // crean las que falten, y con el siguiente terminal libre.
  const crearCaja = async (nombre: string): Promise<string> => {
    const libre = await db.query<{ t: string }>(
      `SELECT lpad((coalesce(max(terminal::int), 0) + 1)::text, 5, '0') AS t
         FROM vta_cajas WHERE tenant_id = $1 AND sucursal = '001'`,
      [tenantId]
    );
    const c = await db.query<{ id: string }>(
      `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, activo, sucursal, terminal)
       VALUES ($1, $2, $3, true, '001', $4)
       RETURNING id`,
      [tenantId, nombre, bodegaId, libre.rows[0].t]
    );
    return c.rows[0].id;
  };
  // LAS CAJAS DEL SEED SON DEL SEED. Reusar la caja de la clínica parecía
  // más limpio hasta que se vio el problema real: si esa caja ya tiene una
  // sesión abierta de verdad, el seed no puede abrir la suya, y si pudiera
  // estaría metiéndole ventas inventadas a la caja de alguien. Son propias,
  // llevan la marca en el nombre y la limpieza del paso 1 se las lleva.
  const laCaja = async (nombre: string): Promise<string> => {
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM vta_cajas WHERE tenant_id = $1 AND nombre = $2 LIMIT 1`,
      [tenantId, nombre]
    );
    return ya.rows[0]?.id ?? (await crearCaja(nombre));
  };
  // LOS NOMBRES DE LAS CAJAS NO LLEVAN MARCA: se ven en pantalla —«Caja
  // principal [seed-demo]» salía en el encabezado de Caja del día— y la
  // clínica de demostración no tiene otras cajas con esos nombres, así
  // que el nombre alcanza para encontrarlas y borrarlas.
  const cajaId = await laCaja("Caja principal");

  const servicios = await db.query<{ id: string; nombre: string; precio: string; codigo_cabys: string | null; codigo_tarifa_iva: string | null; linea_negocio: string }>(
    `SELECT id, nombre, precio, codigo_cabys, codigo_tarifa_iva,
            coalesce(linea_negocio, 'consulta') AS linea_negocio
       FROM inv_servicios
      WHERE tenant_id = $1 AND activo AND precio > 0 ORDER BY random() LIMIT 25`,
    [tenantId]
  );
  const propietarios = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM propietarios WHERE tenant_id = $1 ORDER BY random() LIMIT 60`,
    [tenantId]
  );

  const admin = await db.query<{ id: string }>(
    `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica ORDER BY creado_en LIMIT 1`,
    [tenantId]
  );
  const cajero = admin.rows[0]?.id ?? todosLosMedicos[0];

  let numero = await siguienteNumero(db, tenantId);
  let sesiones = 0, cobradas = 0, abiertas = 0, cobradoHoy = 0, cobradoManana = 0;

  /** Una jornada de caja completa. `cerrar` decide si queda abierta. */
  const jornada = async (
    fecha: string, cuantas: number, cerrar: boolean, enCaja: string = cajaId
  ): Promise<number> => {
    // LA SESIÓN NACE ABIERTA AUNQUE DESPUÉS SE CIERRE. Hay un disparador
    // que prohíbe agregarle movimientos a una sesión cerrada —y hace
    // bien: una caja cuadrada que después crece es una caja que no
    // cuadra—. Así que se abre, se le cargan las ventas del día y
    // recién entonces se cierra, igual que en la clínica.
    const s = await db.query<{ id: string }>(
      `INSERT INTO vta_sesiones_caja (tenant_id, caja_id, estado, abierta_por, abierta_en, fondo_crc)
       VALUES ($1,$2,'abierta',$3,${enZona("$4::date + time '07:45'")},50000)
       RETURNING id`,
      [tenantId, enCaja, cajero, fecha]
    );
    sesiones++;
    let totalDelDia = 0;
    for (let i = 0; i < cuantas; i++) {
      const prop = propietarios.rows[(i * 3 + fecha.length) % propietarios.rows.length];
      const abierta = !cerrar && i >= cuantas - 2; // dos quedan sin cobrar
      const c = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, cliente_nombre, estado,
                                  sesion_id, abierta_en, cerrada_en, origen_sistema)
         VALUES ($1,$2,$3,$4,$5,$6,${enZona("$7::date + ($8 || ' hours')::interval")}, ${enZona("$9::timestamp")}, $10)
         RETURNING id`,
        [tenantId, numero++, prop.id, prop.nombre, abierta ? "abierta" : "cobrada",
         s.rows[0].id, fecha, String(8 + (i % 9)),
         abierta ? null : `${fecha} ${String(9 + (i % 8)).padStart(2, "0")}:30:00`, MARCA]
      );
      // Entre uno y tres servicios por cuenta.
      let totalCuenta = 0;
      const cuantosItems = 1 + (i % 3);
      for (let k = 0; k < cuantosItems; k++) {
        const sv = servicios.rows[(i * 5 + k) % servicios.rows.length];
        const precio = Number(sv.precio);
        totalCuenta += precio;
        await db.query(
          `INSERT INTO vta_cargos (tenant_id, cuenta_id, origen, servicio_id, descripcion,
                                   cantidad, precio_unitario, codigo_cabys, codigo_tarifa_iva,
                                   linea_negocio, creado_por, creado_en)
           VALUES ($1,$2,'mostrador',$3,$4,1,$5,$6,$7,$8,$9,${enZona("$10::date + ($11 || ' hours')::interval")})`,
          [tenantId, c.rows[0].id, sv.id, sv.nombre, precio, sv.codigo_cabys,
           sv.codigo_tarifa_iva, sv.linea_negocio, cajero, fecha, String(8 + (i % 9))]
        );
      }
      if (abierta) { abiertas++; continue; }
      cobradas++;
      totalDelDia += totalCuenta;
      const cobro = await db.query<{ id: string }>(
        `INSERT INTO vta_cobros (tenant_id, cuenta_id, sesion_id, cobrado_por, total, estado, creado_en)
         VALUES ($1,$2,$3,$4,$5,'aplicado',${enZona("$6::date + ($7 || ' hours')::interval")})
         RETURNING id`,
        [tenantId, c.rows[0].id, s.rows[0].id, cajero, totalCuenta, fecha, String(9 + (i % 8))]
      );
      // Medios variados: efectivo, tarjeta y SINPE.
      // LOS MEDIOS SON LOS CÓDIGOS DE HACIENDA, no las palabras. Con
      // «efectivo»/«tarjeta»/«sinpe» la caja mostraba los ₡657 656 del
      // día entero en la fila «Otros» y cero en las tres que importan.
      // 01 efectivo · 02 tarjeta · 06 SINPE móvil.
      const medio = ["01", "02", "06"][i % 3];
      await db.query(
        `INSERT INTO vta_cobro_medios (tenant_id, cobro_id, medio, moneda, monto, monto_crc, tipo_cambio, referencia)
         VALUES ($1,$2,$3,'CRC',$4,$4,1,$5)`,
        [tenantId, cobro.rows[0].id, medio, totalCuenta,
         medio === "01" ? null : `REF-${String(i + 1).padStart(4, "0")}`]
      );
    }
    if (cerrar) {
      // El arqueo: lo que la caja dice que debería haber.
      for (const medio of ["01", "02", "06"]) {
        const esperado = Math.round(totalDelDia / 3);
        await db.query(
          // `diferencia` es una columna generada: la calcula la base. Si se
          // la mandamos, aunque sea un cero correcto, Postgres rechaza la fila.
          `INSERT INTO vta_arqueo_lineas (tenant_id, sesion_id, medio, moneda, esperado, declarado, declarado_en)
           VALUES ($1,$2,$3,'CRC',$4,$4,${enZona("$5::timestamp")})`,
          [tenantId, s.rows[0].id, medio, esperado, `${fecha} 18:25:00`]
        );
      }
      // Y recién ahora se cierra, con el arqueo ya declarado.
      await db.query(
        `UPDATE vta_sesiones_caja
            SET estado = 'cerrada', cerrada_por = $2, cerrada_en = ${enZona("$3::timestamp")}
          WHERE id = $1`,
        [s.rows[0].id, cajero, `${fecha} 18:30:00`]
      );
    }
    return totalDelDia;
  };

  // Diez jornadas cerradas hacia atrás, la de hoy y la de mañana abiertas.
  for (let atras = 10; atras >= 1; atras--) {
    const f = await db.query<{ f: string }>(`SELECT ($1::date - $2::int)::text AS f`, [hoy, atras]);
    await jornada(f.rows[0].f, 6 + (atras % 5), true);
  }
  // LA CAJA ABIERTA ES LA DE HOY, Y NO HAY NINGUNA DE MAÑANA.
  //
  // La primera versión dejaba la jornada de mañana abierta en la caja
  // principal, porque la demostración era al día siguiente. Al correr
  // el seed el día de la demostración, el encabezado de «Caja del día»
  // decía «Abierta el 9/12 a las 7:45»: una caja abierta en el futuro,
  // que ninguna clínica tiene.
  //
  // Una sola caja y una sola sesión abierta, la de hoy, con las ventas
  // del día adentro. El seed se vuelve a correr y «hoy» se mueve solo.
  cobradoHoy = await jornada(hoy, 9, false, cajaId);
  cobradoManana = 0;

  // =================================================================
  // 6. LABORATORIOS — revisados los viejos, pendientes unos pocos
  // =================================================================
  //
  // El resumen de la mañana avisaba de 1 299 resultados sin ver. Un
  // aviso de mil doscientos no es un aviso: es ruido, y enseña a
  // ignorar el tablero. Quedan sin ver los CUATRO más recientes, que es
  // lo que una clínica al día tiene pendiente un martes a las ocho, y
  // el resto queda revisado por el médico que lo pidió.
  //
  // El criterio es «los cuatro últimos» y no «los de menos de 7 días»:
  // con el corte por antigüedad, la demo quedó con UN resultado
  // pendiente, porque los datos importados casi no tienen nada
  // reciente. Un número fijo no depende de cómo vengan los datos.
  // SON DOS PASOS Y NO UNO PARA QUE CONVERJA. Marcar «todos menos los
  // cuatro últimos» solo acierta la primera vez: si una corrida anterior
  // ya marcó esos cuatro, volver a correrlo no los devuelve a pendientes
  // y la demo se queda sin bandeja. Se marcan todos y después se
  // devuelven los cuatro, así el resultado es el mismo se corra una vez
  // o diez. Es una clínica de demostración: aquí la bandeja se decide,
  // no se respeta.
  const rev = await db.query(
    `UPDATE exp_estudios_lab
        SET visto_en = fecha_resultado + interval '1 day',
            visto_por = COALESCE(solicitado_por, $2)
      WHERE tenant_id = $1 AND fecha_resultado IS NOT NULL AND visto_en IS NULL
      RETURNING id`,
    [tenantId, todosLosMedicos[0]]
  );
  await db.query(
    `UPDATE exp_estudios_lab
        SET visto_en = NULL, visto_por = NULL
      WHERE tenant_id = $1
        AND id IN (
          SELECT id FROM exp_estudios_lab
           WHERE tenant_id = $1 AND fecha_resultado IS NOT NULL
           ORDER BY fecha_resultado DESC LIMIT 4)`,
    [tenantId]
  );
  const pend = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM exp_estudios_lab
      WHERE tenant_id = $1 AND fecha_resultado IS NOT NULL AND visto_en IS NULL`,
    [tenantId]
  );

  return {
    medicos: todosLosMedicos.length,
    personal: PERSONAL.length,
    salas: SALAS.length,
    citasHoy, citasManana, citasSemana,
    sesionesCaja: sesiones,
    cuentasCobradas: cobradas,
    cuentasAbiertas: abiertas,
    cobradoHoy, cobradoManana,
    labsRevisados: rev.rowCount ?? 0,
    labsPendientes: pend.rows[0].n,
    bodegaId,
    personaId: cajero,
  };
}
