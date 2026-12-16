import { PoolClient } from "pg";
import { calcularEdadEfectiva, edadLegible } from "../edadPaciente";
import { registrarInteraccion } from "../crm/interacciones";
import { vencimientoDe } from "./etapa2";
import { resolverPendiente } from "./estado";
import { quitarMarcaDePrecio } from "../facturacion/listaParaEmitir";

// ---------------------------------------------------------------------
// VACUNAS Y DESPARASITACIONES POR ASIGNAR, RESOLUBLES EN PANTALLA
// — sección 1 del prompt de las colas, para el piloto del 9
//
// ---------------------------------------------------------------------
// LO QUE LA COLA MOSTRABA
// ---------------------------------------------------------------------
//
// `JSON.stringify(f.candidatos)` y ningún control para asignar. La
// clínica veía esto:
//
//     [{"nombre":"Lilo","especie":"","pacienteId":"b8d43931-…"}, …]
//
// y nada que apretar. Era la única cola grande que no se podía trabajar.
//
// ---------------------------------------------------------------------
// LO QUE HAY DE VERDAD EN ESA COLA, MEDIDO ANTES DE ESCRIBIR ESTO
// ---------------------------------------------------------------------
//
// 2 755 filas pendientes en Medicavet, y **no son lo que el prompt
// suponía**:
//
//   · **2 456 son ESTUDIOS de laboratorio** cuya muestra no se pudo
//     ligar a una mascota. No son vacunas ni desparasitaciones.
//   · **299 son aplicaciones** —vacunas y desparasitaciones—, y son las
//     que este módulo resuelve. De esas, 97 son de los últimos 18 meses
//     y 202 más antiguas.
//
// DESDE EL PUNTO 16, LOS ESTUDIOS NO ESTÁN MÁS ACÁ. Tienen su cola
// (`estudio_por_asignar`, migración 245) y su propio flujo, igual a este;
// los resuelve `estudiosPorAsignar.ts`. Mientras compartían cola, este
// módulo los distinguía leyendo el texto del detalle —`LIKE 'Estudio
// %'`— y el número de la cola nunca cuadraba con lo que la pantalla
// mostraba: «2 755 pendientes» y 97 filas para resolver.
//
// ---------------------------------------------------------------------
// NO SE PARSEA NINGUNA PROSA
// ---------------------------------------------------------------------
//
// Y es deliberado, porque el defecto de «Lilith» —el buscador precargado
// con el nombre de la mascota— salió justamente de leer un texto escrito
// para una persona.
//
// Las 299 filas tienen `origen_id`, que es el número de documento de
// Digital Vet, y **las 299 se unen a su `vta_cuentas`** (comprobado:
// 299 de 299). De ahí sale todo estructurado:
//
//   · el CLIENTE, de `vta_cuentas.propietario_id`;
//   · la FECHA, de `vta_cuentas.cerrada_en`;
//   · el PRODUCTO, de la descripción del cargo;
//   · el TIPO y el SUBTIPO, de `mig_items_aplicacion`, que es la tabla
//     que la clínica ya validó en la etapa 2;
//   · las MASCOTAS CANDIDATAS, de `mig_pendientes.candidatos`, que ya
//     viene estructurado.
//
// Del `detalle` en prosa no se lee nada.
// ---------------------------------------------------------------------

/**
 * LOS TIPOS QUE ESTA COLA RESUELVE, EN UN SOLO LUGAR.
 *
 * Estaba escrito a mano en los cuatro sitios donde la consulta filtra por
 * `mig_items_aplicacion.tipo`, y el 16 de diciembre eso costó exactamente
 * lo que cuesta siempre: al agregar la limpieza dental (migración 313)
 * había que acordarse de los cuatro, y el que se olvidara no iba a fallar
 * —iba a mostrar la cola con menos filas de las que hay—.
 *
 * `estudio` NO está acá a propósito: tiene su propia cola desde el punto
 * 16 (`estudio_por_asignar`, migración 245).
 */
export const TIPOS_QUE_RESUELVE_LA_COLA = ["vacunacion", "desparasitacion", "limpieza_dental"];

/** Para interpolar en SQL: `'vacunacion','desparasitacion',…`. */
const TIPOS_SQL = TIPOS_QUE_RESUELVE_LA_COLA.map((t) => `'${t}'`).join(", ");

export interface MascotaCandidata {
  pacienteId: string;
  nombre: string;
  especie: string | null;
  /** Años, o `null` si la ficha no tiene edad ni fecha de nacimiento. */
  edadAnios: number | null;
  /** La edad como se lee. El navegador no la vuelve a formatear. */
  edadLegible: string | null;
}

export interface AplicacionPorAsignar {
  pendienteId: string;
  tipo: "vacunacion" | "desparasitacion";
  /** Interna o externa, en desparasitación. */
  subtipo: string | null;
  producto: string;
  fecha: string;
  propietarioId: string;
  cliente: string;
  /** El número de documento del sistema anterior. */
  documento: string | null;
  /** Por qué no se asignó sola, en lenguaje de pantalla. */
  porQue: string;
  candidatas: MascotaCandidata[];
}

export interface ColaDeAplicaciones {
  filas: AplicacionPorAsignar[];
  /** De los últimos N meses. */
  recientes: number;
  /** Más antiguas que eso. */
  antiguas: number;
  /** Los meses que se usaron para partir la cuenta. */
  mesesDelFiltro: number;
}

/**
 * Los motivos para descartar una aplicación.
 *
 * CONJUNTO CERRADO, como el del cambio de dueño y por lo mismo: con
 * texto libre, la mitad diría «duplicada» y la otra «ya estaba», y no se
 * podría contar ni uno. Los cuatro son los del prompt.
 */
export const MOTIVOS_DESCARTE_APLICACION = [
  { clave: "duplicada", etiqueta: "La aplicación está duplicada" },
  { clave: "no_fue_a_una_mascota", etiqueta: "La venta no fue para una mascota" },
  { clave: "mal_clasificado", etiqueta: "El producto está mal clasificado" },
  { clave: "otro", etiqueta: "Otro (explicar)" },
] as const;

export type MotivoDescarteAplicacion = (typeof MOTIVOS_DESCARTE_APLICACION)[number]["clave"];

export class AsignacionInvalida extends Error {}

/** El filtro por omisión: lo que alimenta recordatorios. */
export const MESES_POR_OMISION = 18;

/**
 * La cola de aplicaciones, de la más reciente a la más antigua.
 *
 * `mesesDeAntiguedad = null` trae todas; un número trae solo las de ese
 * período. Por omisión, 18 meses: son las que alimentan recordatorios, y
 * resolver una de 2020 no cambia nada que el cliente vaya a recibir.
 */
export async function aplicacionesPorAsignar(
  db: PoolClient,
  tenantId: string,
  opciones: { mesesDeAntiguedad?: number | null; limite?: number } = {}
): Promise<ColaDeAplicaciones> {
  const meses =
    opciones.mesesDeAntiguedad === undefined ? MESES_POR_OMISION : opciones.mesesDeAntiguedad;
  const limite = Math.min(Math.max(opciones.limite ?? 300, 1), 1000);

  const r = await db.query<{
    pendiente_id: string;
    documento: string | null;
    candidatos: MascotaCandidata[] | null;
    producto: string | null;
    fecha: string | null;
    propietario_id: string | null;
    cliente: string | null;
    tipo: string | null;
    subtipo: string | null;
    reciente: boolean;
  }>(
    `WITH filas AS (
       SELECT p.id AS pendiente_id, p.origen_id AS documento, p.candidatos,
              cu.propietario_id, pr.nombre AS cliente,
              COALESCE(cu.cerrada_en, cu.abierta_en)::date::text AS fecha,
              -- EL PRODUCTO: la descripción del cargo de esa venta que
              -- ESTÁ CLASIFICADO como aplicación. Una venta puede traer
              -- varias líneas —alimento, consulta, vacuna— y la que
              -- importa es la de la vacuna.
              (SELECT cg.descripcion FROM vta_cargos cg
                WHERE cg.cuenta_id = cu.id AND cg.anulado_en IS NULL
                  AND EXISTS (
                    SELECT 1 FROM mig_items_aplicacion mi
                     WHERE mi.tenant_id = p.tenant_id
                       AND mi.item_origen = cg.descripcion
                       AND mi.tipo IN (${TIPOS_SQL})
                  )
                ORDER BY cg.creado_en LIMIT 1) AS producto
         FROM mig_pendientes p
         JOIN vta_cuentas cu ON cu.tenant_id = p.tenant_id
                            AND cu.origen_sistema = 'digital_vet'
                            AND cu.origen_id = p.origen_id
         LEFT JOIN propietarios pr ON pr.id = cu.propietario_id
        WHERE p.tenant_id = $1
          -- LA COLA ES EL DISCRIMINANTE (migración 245): acá solo hay
          -- vacunas y desparasitaciones.
          AND p.cola = 'aplicacion_por_asignar'
          AND p.estado = 'pendiente'
          -- SOLO LAS QUE TIENEN A QUIEN ASIGNARSE. Lo que separa una
          -- aplicacion de un estudio es el JOIN de abajo con
          -- «mig_items_aplicacion»; esto de aca es otra cosa: sin
          -- ninguna mascota candidata no hay botón que ofrecer, y ese
          -- caso es la seccion 2 (el cliente no tiene ninguna mascota).
          -- Medido en produccion: de las 299 aplicaciones de Medicavet,
          -- las 299 traen candidatos, asi que esto hoy no descarta
          -- ninguna. Se deja porque el dia que descarte una, la fila
          -- descartada no tendria nada que mostrar.
          AND p.candidatos <> '[]'::jsonb
     )
     SELECT f.*, mi.tipo, mi.subtipo,
            (f.fecha::date >= CURRENT_DATE - ($2::int || ' months')::interval) AS reciente
       FROM filas f
       LEFT JOIN mig_items_aplicacion mi
              ON mi.tenant_id = $1 AND mi.item_origen = f.producto
      WHERE mi.tipo IN (${TIPOS_SQL})
      ORDER BY f.fecha DESC NULLS LAST
      LIMIT $3`,
    [tenantId, meses ?? 1200, limite]
  );

  const todas = r.rows.filter((f) => f.propietario_id && f.producto && f.fecha && f.tipo);
  const recientes = todas.filter((f) => f.reciente).length;
  const antiguas = todas.length - recientes;

  const elegidas = meses === null ? todas : todas.filter((f) => f.reciente);

  // LAS EDADES, EN UNA SOLA CONSULTA. Las candidatas vienen del jsonb de
  // la fila con nombre y especie, pero sin edad, y «Asignar a Max · perro
  // · 4 años» es lo que permite elegir sin abrir la ficha.
  const idsDeMascotas = [
    ...new Set(elegidas.flatMap((f) => (f.candidatos ?? []).map((c) => c.pacienteId))),
  ];
  const edades = new Map<string, number | null>();
  if (idsDeMascotas.length > 0) {
    const e = await db.query<{
      id: string;
      fecha_nacimiento: string | null;
      edad_anios: number | null;
    }>(
      `SELECT id, fecha_nacimiento::text, edad_anios FROM pacientes
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, idsDeMascotas]
    );
    for (const f of e.rows) {
      edades.set(f.id, calcularEdadEfectiva(f.fecha_nacimiento, f.edad_anios));
    }
  }

  return {
    filas: elegidas.map((f) => {
      const candidatas = (f.candidatos ?? []).map((c) => ({
        pacienteId: c.pacienteId,
        nombre: c.nombre,
        especie: c.especie || null,
        edadAnios: edades.get(c.pacienteId) ?? null,
        edadLegible: edadLegible(edades.get(c.pacienteId) ?? null),
      }));
      return {
        pendienteId: f.pendiente_id,
        tipo: f.tipo === "vacunacion" ? ("vacunacion" as const) : ("desparasitacion" as const),
        subtipo: f.subtipo,
        producto: f.producto!,
        fecha: f.fecha!,
        propietarioId: f.propietario_id!,
        cliente: f.cliente ?? "(cliente sin nombre)",
        documento: f.documento,
        // EL MOTIVO, ARMADO CON LOS DATOS Y NO COPIADO DE LA PROSA.
        porQue:
          `La venta no dice a cuál mascota se le aplicó, y ${f.cliente ?? "el cliente"} tiene ` +
          `${candidatas.length} ${candidatas.length === 1 ? "mascota" : "mascotas"}. ` +
          `Es la última de su tipo para este cliente, así que es la que fija el próximo vencimiento.`,
        candidatas,
      };
    }),
    recientes,
    antiguas,
    mesesDelFiltro: meses ?? 0,
  };
}

/**
 * Escribe UNA aplicación en el expediente de una mascota.
 *
 * Existe porque la sección 2 —el cliente que no tenía ninguna mascota—
 * **no pasa por `mig_pendientes`**. Eso se midió contra producción y es
 * el hallazgo que obligó a partir esta función: de las 299 aplicaciones
 * pendientes de Medicavet, las 299 tienen candidatas, porque la etapa 2
 * solo encola lo ambiguo. Las ventas de un cliente sin mascotas no son
 * ambiguas: no tienen a quién asignarse y nunca llegaron a ninguna cola.
 * Son justo las que el prompt dice que «no aparecen en ninguna cola».
 *
 * Si esto fuera una copia del INSERT de `asignarAplicacion`, los dos
 * caminos divergirían el día que cambie el `origen_id` o el cálculo del
 * vencimiento, y la divergencia no rompería nada visible.
 */
async function escribirAplicacion(
  db: PoolClient,
  tenantId: string,
  d: {
    pacienteId: string;
    propietarioId: string;
    tipo: "vacunacion" | "desparasitacion";
    subtipo: string | null;
    producto: string;
    fecha: string;
    documento: string | null;
    personaId: string | null;
  }
): Promise<{ cuidadoId: string | null; proxima: string }> {
  const subtipo = d.subtipo === "interna" || d.subtipo === "externa" ? d.subtipo : undefined;
  const proxima = vencimientoDe(d.tipo, subtipo, d.fecha);

  // EL MISMO `origen_id` QUE USA LA MIGRACIÓN, para que una reejecución
  // del guion no vuelva a escribir esta aplicación: el `ON CONFLICT` de
  // la migración la reconoce.
  const origenId = `pantalla|${d.documento ?? d.fecha}|${d.producto}`.slice(0, 60);

  const escrita = await db.query<{ id: string }>(
    `INSERT INTO cuidados_preventivos
       (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
        vacuna, subtipo_desparasitacion, producto_desparasitacion, historico,
        origen_sistema, origen_id, importado_en, origen_dato, confianza, creado_en,
        registrado_por)
     VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true,
             'digital_vet',$9,now(),'venta','confirmada',$4::date::timestamptz,$10)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      tenantId,
      d.pacienteId,
      d.tipo,
      d.fecha,
      proxima,
      d.tipo === "vacunacion" ? d.producto.slice(0, 100) : null,
      d.tipo === "desparasitacion" ? d.subtipo : null,
      d.tipo === "desparasitacion" ? d.producto.slice(0, 100) : null,
      origenId,
      d.personaId,
    ]
  );

  if (escrita.rows[0]) {
    await registrarInteraccion(db, {
      tenantId,
      tipo: d.tipo === "vacunacion" ? "vacuna_aplicada" : "desparasitacion",
      pacienteId: d.pacienteId,
      propietarioId: d.propietarioId,
      // LA FECHA DEL HECHO, no la de hoy: la vacuna se puso en 2025.
      ocurridoEn: d.fecha,
      origenTabla: "cuidados_preventivos",
      origenId: escrita.rows[0].id,
      personaId: d.personaId,
      resumen: d.producto,
      nota: `Asignada desde la cola de la migración (documento ${d.documento ?? "sin número"}).`,
    });
  }

  return { cuidadoId: escrita.rows[0]?.id ?? null, proxima };
}

/**
 * Las aplicaciones de las VENTAS de un cliente que no están en ninguna
 * cola, escritas en la mascota que se acaba de crear — sección 2.
 *
 * SOLO SE LLAMA CUANDO EL CLIENTE NO TENÍA NINGUNA MASCOTA. Si tenía una
 * y se le crea otra, barrer todas sus ventas le pondría a la mascota
 * nueva vacunas que son de la vieja: ahí el camino correcto es la cola,
 * fila por fila, que es la sección 1.
 */
async function asignarVentasSinMascota(
  db: PoolClient,
  tenantId: string,
  d: { propietarioId: string; pacienteId: string; personaId: string | null }
): Promise<number> {
  const r = await db.query<{
    producto: string;
    fecha: string;
    documento: string | null;
    tipo: string;
    subtipo: string | null;
  }>(
    `SELECT cg.descripcion AS producto,
            COALESCE(cu.cerrada_en, cu.abierta_en)::date::text AS fecha,
            cu.origen_id AS documento, mi.tipo, mi.subtipo
       FROM vta_cargos cg
       JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
       JOIN mig_items_aplicacion mi ON mi.tenant_id = cg.tenant_id
                                   AND mi.item_origen = cg.descripcion
      WHERE cg.tenant_id = $1
        AND cu.propietario_id = $2
        AND cg.anulado_en IS NULL
        AND mi.tipo IN (${TIPOS_SQL})
      ORDER BY COALESCE(cu.cerrada_en, cu.abierta_en)`,
    [tenantId, d.propietarioId]
  );

  let escritas = 0;
  for (const f of r.rows) {
    const salida = await escribirAplicacion(db, tenantId, {
      pacienteId: d.pacienteId,
      propietarioId: d.propietarioId,
      tipo: f.tipo === "vacunacion" ? "vacunacion" : "desparasitacion",
      subtipo: f.subtipo,
      producto: f.producto,
      fecha: f.fecha,
      documento: f.documento,
      personaId: d.personaId,
    });
    if (salida.cuidadoId) escritas += 1;
  }
  return escritas;
}

/**
 * Cuántas aplicaciones de este cliente están esperando mascota.
 *
 * La usa el cambio de dueño: cuando una mascota pasa a un cliente que
 * tiene vacunas sin asignar, la pantalla lo dice y ofrece ir a
 * resolverlas (sección 4). Devuelve un número y nada más: decidir a cuál
 * mascota va cada una es el trabajo de la cola.
 */
export async function cuantasAplicacionesPorAsignar(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<number> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM mig_pendientes p
       JOIN vta_cuentas cu ON cu.tenant_id = p.tenant_id
                          AND cu.origen_sistema = 'digital_vet'
                          AND cu.origen_id = p.origen_id
      WHERE p.tenant_id = $1
        AND p.cola = 'aplicacion_por_asignar'
        AND p.estado = 'pendiente'
        AND cu.propietario_id = $2`,
    [tenantId, propietarioId]
  );
  return Number(r.rows[0]?.n ?? 0);
}

export interface ResultadoAsignacion {
  pacienteNombre: string;
  producto: string;
  fecha: string;
  proximaRecomendada: string;
}

/**
 * Asigna una aplicación a una mascota, en una sola operación.
 *
 * Hace las cuatro cosas que pide el prompt y nada más:
 *
 *   1. escribe la aplicación en el expediente de esa mascota
 *      (`cuidados_preventivos`), con su origen de migración;
 *   2. deja su evento en la línea de tiempo;
 *   3. la fila sale de la cola como resuelta, con el motivo;
 *   4. **no dispara ningún envío.**
 *
 * SOBRE «RECALCULAR LO VIGENTE»: no hay nada que recalcular.
 * `preventivos_vigentes` es una vista —la definición única de la
 * migración 234— y se evalúa en cada lectura: con la aplicación escrita,
 * la mascota ya aparece con su próximo vencimiento sin que nadie corra
 * nada. Queda dicho porque el prompt lo pide como un paso y es
 * importante que nadie busque el job que no existe.
 *
 * Y NO DISPARA ENVÍOS porque escribir en `cuidados_preventivos` no manda
 * nada: los recordatorios los decide el job diario leyendo la vista, con
 * su tope de antigüedad, su tanda y el freno del modo de arranque. Una
 * aplicación de 2024 que se asigne hoy no genera correo, y una reciente
 * entra en la cola de recordatorios como cualquier otra.
 */
export async function asignarAplicacion(
  db: PoolClient,
  tenantId: string,
  datos: { pendienteId: string; pacienteId: string; personaId: string | null }
): Promise<ResultadoAsignacion> {
  const cola = await aplicacionesPorAsignar(db, tenantId, { mesesDeAntiguedad: null, limite: 1000 });
  const fila = cola.filas.find((f) => f.pendienteId === datos.pendienteId);
  if (!fila) {
    throw new AsignacionInvalida("Esa fila ya no está pendiente, o no es una aplicación.");
  }

  // LA MASCOTA TIENE QUE SER DEL CLIENTE DE LA VENTA. Sin esto, un id
  // cualquiera en el cuerpo de la llamada escribiría una vacuna en el
  // expediente de otra persona.
  const candidata = fila.candidatas.find((c) => c.pacienteId === datos.pacienteId);
  if (!candidata) {
    const suya = await db.query<{ nombre: string }>(
      `SELECT nombre FROM pacientes
        WHERE tenant_id = $1 AND id = $2 AND propietario_id = $3`,
      [tenantId, datos.pacienteId, fila.propietarioId]
    );
    if (!suya.rows[0]) {
      throw new AsignacionInvalida(
        "Esa mascota no es de este cliente: la aplicación no se le puede asignar."
      );
    }
  }

  const nombre =
    candidata?.nombre ??
    (
      await db.query<{ nombre: string }>(`SELECT nombre FROM pacientes WHERE id = $1`, [
        datos.pacienteId,
      ])
    ).rows[0].nombre;

  // EL SUBTIPO ESTRECHADO AL TIPO QUE `vencimientoDe` ACEPTA. En la base
  // es un varchar y acá son dos valores: interna (3 meses) o externa (1
  // mes). Cualquier otra cosa va como `undefined`, que es lo que
  // `vencimientoDe` trata como «no se sabe».
  const subtipo =
    fila.subtipo === "interna" || fila.subtipo === "externa" ? fila.subtipo : undefined;
  const proxima = vencimientoDe(fila.tipo, subtipo, fila.fecha);

  await escribirAplicacion(db, tenantId, {
    pacienteId: datos.pacienteId,
    propietarioId: fila.propietarioId,
    tipo: fila.tipo,
    subtipo: fila.subtipo,
    producto: fila.producto,
    fecha: fila.fecha,
    documento: fila.documento,
    personaId: datos.personaId,
  });

  await db.query(
    `UPDATE mig_pendientes
        SET estado = 'resuelto', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'`,
    [
      tenantId,
      datos.pendienteId,
      datos.personaId,
      `Asignada a ${nombre} desde la pantalla.`,
    ]
  );

  return {
    pacienteNombre: nombre,
    producto: fila.producto,
    fecha: fila.fecha,
    proximaRecomendada: proxima,
  };
}

/**
 * Descarta una aplicación, con motivo obligatorio.
 *
 * NO BORRA NADA. La fila queda en «no aplica» con su motivo visible: la
 * venta sigue registrada y alguien puede revisar por qué se descartó.
 */
export async function descartarAplicacion(
  db: PoolClient,
  tenantId: string,
  datos: {
    pendienteId: string;
    motivo: MotivoDescarteAplicacion;
    nota?: string | null;
    personaId: string | null;
  }
): Promise<void> {
  const motivo = MOTIVOS_DESCARTE_APLICACION.find((m) => m.clave === datos.motivo);
  if (!motivo) throw new AsignacionInvalida("Hay que elegir un motivo.");
  if (datos.motivo === "otro" && !datos.nota?.trim()) {
    throw new AsignacionInvalida("Con el motivo «Otro» hace falta explicar por qué.");
  }

  const r = await db.query(
    `UPDATE mig_pendientes
        SET estado = 'descartado', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'`,
    [
      tenantId,
      datos.pendienteId,
      datos.personaId,
      datos.nota?.trim() ? `${motivo.etiqueta}: ${datos.nota.trim()}` : motivo.etiqueta,
    ]
  );
  if ((r.rowCount ?? 0) === 0) {
    throw new AsignacionInvalida("Esa fila ya no está pendiente.");
  }
}

// ---------------------------------------------------------------------
// SECCIÓN 2 — CLIENTES CON APLICACIONES Y SIN NINGUNA MASCOTA
// ---------------------------------------------------------------------
//
// La migración las contó y las dejó fuera de la cola, con razón: una
// fila que ofrece elegir entre cero mascotas no se puede resolver. Pero
// tampoco desaparecieron: la venta está, y el día que el cliente traiga
// a su mascota hay que poder darle su historial.
//
// Esta lista es ese día. Crear la mascota y asignarle sus aplicaciones
// es un solo paso.
// ---------------------------------------------------------------------

export interface ClienteSinMascota {
  propietarioId: string;
  cliente: string;
  telefono: string | null;
  email: string | null;
  aplicaciones: number;
  /** La más reciente, que es la que fijaría el próximo vencimiento. */
  masReciente: string;
  productos: string[];
}

export async function clientesConAplicacionesYSinMascota(
  db: PoolClient,
  tenantId: string,
  opciones: { mesesDeAntiguedad?: number | null } = {}
): Promise<ClienteSinMascota[]> {
  const meses =
    opciones.mesesDeAntiguedad === undefined ? MESES_POR_OMISION : opciones.mesesDeAntiguedad;

  const r = await db.query<{
    propietario_id: string;
    cliente: string;
    telefono: string | null;
    email: string | null;
    aplicaciones: string;
    mas_reciente: string;
    productos: string[];
  }>(
    `SELECT pr.id AS propietario_id, pr.nombre AS cliente, pr.telefono, pr.email,
            count(*)::text AS aplicaciones,
            max(COALESCE(cu.cerrada_en, cu.abierta_en))::date::text AS mas_reciente,
            (array_agg(DISTINCT cg.descripcion))[1:5] AS productos
       FROM vta_cargos cg
       JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
       JOIN propietarios pr ON pr.id = cu.propietario_id
       JOIN mig_items_aplicacion mi ON mi.tenant_id = cg.tenant_id
                                   AND mi.item_origen = cg.descripcion
      WHERE cg.tenant_id = $1
        AND cg.anulado_en IS NULL
        AND mi.tipo IN (${TIPOS_SQL})
        -- SIN NINGUNA MASCOTA. Es la condición entera: con una sola, la
        -- aplicación ya tendría a quién asignarse y la fila estaría en la
        -- cola de arriba.
        AND NOT EXISTS (SELECT 1 FROM pacientes pa WHERE pa.propietario_id = pr.id)
        AND ($2::int IS NULL
             OR COALESCE(cu.cerrada_en, cu.abierta_en)
                >= CURRENT_DATE - ($2::int || ' months')::interval)
      GROUP BY pr.id, pr.nombre, pr.telefono, pr.email
      ORDER BY max(COALESCE(cu.cerrada_en, cu.abierta_en)) DESC`,
    [tenantId, meses]
  );

  return r.rows.map((f) => ({
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    telefono: f.telefono,
    email: f.email,
    aplicaciones: Number(f.aplicaciones),
    masReciente: f.mas_reciente,
    productos: f.productos ?? [],
  }));
}

/**
 * Crea la mascota en ese cliente y le asigna sus aplicaciones.
 *
 * Es el camino de la sección 2 y también el «Crear mascota» de la
 * sección 1: cuando ninguna de las candidatas es la correcta, la mascota
 * nace y la aplicación se le asigna en el mismo paso.
 *
 * UNA SOLA TRANSACCIÓN, la de quien llama. Si la asignación falla, la
 * mascota tampoco se crea: media operación dejaría una mascota vacía que
 * nadie pidió.
 */
export async function crearMascotaYAsignar(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    nombre: string;
    especie: string;
    sexo?: string | null;
    razaId?: string | null;
    /** Las filas de la cola que se le asignan. Puede ir vacío. */
    pendientes: string[];
    /**
     * Las filas de la cola de ESTUDIOS que se le asignan (punto 16).
     *
     * Van por acá y no por una función propia porque crear la mascota es
     * lo mismo en los dos casos —el número de expediente, el evento en
     * la línea de tiempo, el barrido de las ventas de un cliente que no
     * tenía ninguna—, y dos copias de eso se separarían el día que el
     * número de expediente cambie de forma.
     */
    estudios?: string[];
    personaId: string | null;
  }
): Promise<{ pacienteId: string; asignadas: number; estudiosAsignados: number }> {
  if (!datos.nombre.trim()) throw new AsignacionInvalida("Falta el nombre de la mascota.");
  if (!datos.especie.trim()) throw new AsignacionInvalida("Falta la especie.");

  const duenoOk = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM propietarios WHERE tenant_id = $1 AND id = $2`,
    [tenantId, datos.propietarioId]
  );
  if (duenoOk.rows[0].n === "0") throw new AsignacionInvalida("Ese cliente no existe.");

  // ¿TENÍA ALGUNA MASCOTA? Se pregunta antes de crearla, y de la
  // respuesta depende si se le barren las aplicaciones de sus ventas.
  const tenia =
    (
      await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pacientes
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, datos.propietarioId]
      )
    ).rows[0].n !== "0";

  const { asignarNumeroExpedientePaciente } = await import("../expediente");
  const numero = await asignarNumeroExpedientePaciente(db, tenantId);

  const creada = await db.query<{ id: string }>(
    `INSERT INTO pacientes
       (tenant_id, propietario_id, nombre, especie, sexo, raza_id, numero_expediente)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      tenantId,
      datos.propietarioId,
      datos.nombre.trim(),
      datos.especie.trim(),
      datos.sexo || null,
      datos.razaId || null,
      numero,
    ]
  );
  const pacienteId = creada.rows[0].id;

  await registrarInteraccion(db, {
    tenantId,
    tipo: "mascota_registrada",
    pacienteId,
    propietarioId: datos.propietarioId,
    origenTabla: "pacientes",
    origenId: pacienteId,
    personaId: datos.personaId,
    resumen: `${datos.nombre.trim()} se creó al resolver la cola de la migración`,
  });

  let asignadas = 0;
  for (const pendienteId of datos.pendientes) {
    await asignarAplicacion(db, tenantId, {
      pendienteId,
      pacienteId,
      personaId: datos.personaId,
    });
    asignadas += 1;
  }

  // SECCIÓN 2. Si el cliente no tenía ninguna mascota, sus aplicaciones
  // no están en ninguna cola —se midió: la etapa 2 solo encola lo
  // ambiguo— y hay que leerlas de sus ventas. `tenia` se calculó ANTES
  // del INSERT de arriba, porque después el conteo ya cuenta la mascota
  // que acabamos de crear y el barrido nunca se haría.
  if (!tenia) {
    asignadas += await asignarVentasSinMascota(db, tenantId, {
      propietarioId: datos.propietarioId,
      pacienteId,
      personaId: datos.personaId,
    });
  }

  // LOS ESTUDIOS DE LA OTRA COLA, si se marcaron. El import es diferido
  // para no atar este módulo al de estudios en tiempo de carga: son dos
  // colas independientes y solo se cruzan en este paso.
  let estudiosAsignados = 0;
  if (datos.estudios?.length) {
    const { asignarEstudio } = await import("./estudiosPorAsignar");
    for (const pendienteId of datos.estudios) {
      await asignarEstudio(db, tenantId, {
        pendienteId,
        pacienteId,
        personaId: datos.personaId,
      });
      estudiosAsignados += 1;
    }
  }

  return { pacienteId, asignadas, estudiosAsignados };
}

/**
 * Marca una fila de cualquier cola como resuelta a mano, con su motivo.
 *
 * Es el «Marcar como resuelto» de la sección 3. Vive acá y no en
 * `estado.ts` porque lo que agrega es el MOTIVO, que es la mitad del
 * pedido: el botón decía «Ya está resuelto» —que se lee como un estado— y
 * no dejaba rastro de quién lo apretó ni por qué.
 */
export async function marcarResueltoAMano(
  db: PoolClient,
  tenantId: string,
  datos: {
    pendienteId: string;
    estado: "resuelto" | "descartado";
    nota?: string | null;
    personaId: string | null;
  }
): Promise<void> {
  const ok = await resolverPendiente(
    db,
    tenantId,
    datos.pendienteId,
    datos.personaId ?? "",
    datos.estado
  );
  if (!ok) throw new AsignacionInvalida("Esa fila ya no está pendiente.");

  // SI LA FILA ERA DE «PRECIOS POR REVISAR», la marca del servicio se
  // va con ella. El hecho es uno —«este precio ya se revisó»— y estaba
  // escrito en dos lugares: resolver solo la cola dejaba la lista de
  // verificación de facturación contando precios que nadie iba a volver
  // a mirar. Ver `confirmarPreciosRevisados`.
  const dela = await db.query<{ cola: string; destino_id: string | null }>(
    `SELECT cola, destino_id FROM mig_pendientes WHERE tenant_id = $1 AND id = $2`,
    [tenantId, datos.pendienteId]
  );
  if (dela.rows[0]?.cola === "precio_por_revisar" && dela.rows[0].destino_id) {
    await quitarMarcaDePrecio(db, tenantId, dela.rows[0].destino_id);
  }

  if (datos.nota?.trim()) {
    await db.query(
      `UPDATE mig_pendientes SET motivo_resolucion = $3 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, datos.pendienteId, datos.nota.trim()]
    );
  }
}
