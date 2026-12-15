import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { escribirEstudioImportado } from "./escribirEstudio";
import { tipoDeEstudio } from "./etapa2Clinico";
import { edadLegible } from "../edadPaciente";

// ---------------------------------------------------------------------
// ESTUDIOS DE LABORATORIO POR ASIGNAR — punto 16 de la cola
//
// ---------------------------------------------------------------------
// QUÉ SON ESTAS FILAS
// ---------------------------------------------------------------------
//
// La clínica vendió un hemograma. El reporte de Digital Vet dice de qué
// CLIENTE fue la venta, no de cuál de sus tres mascotas era la muestra.
// Cuando el cliente tenía una sola, la carga lo resolvió sola; cuando
// tenía tres, la fila quedó esperando a que una persona elija.
//
// Medido en producción el 4 de diciembre: **2 456 en Medicavet** y
// **2 600 en la clínica de demostración**. Es, de lejos, la cola más
// grande de la migración.
//
// ---------------------------------------------------------------------
// ES EL MISMO FLUJO QUE LAS VACUNAS, Y NO POR COMODIDAD
// ---------------------------------------------------------------------
//
// La pregunta que hay que contestar es idéntica —«¿de cuál mascota de
// este cliente es esto?»— y la respuesta se da igual: los botones con
// las mascotas del cliente, «Crear mascota» cuando no tiene ninguna,
// «No aplica» con motivo, el filtro de 18 meses y el cierre en bloque de
// las más viejas. Una pantalla que preguntara lo mismo de otra forma
// obligaría a aprender dos veces lo mismo.
//
// LO QUE SÍ ES DISTINTO: el estudio se escribe en `exp_estudios_lab` y
// no en `cuidados_preventivos`, no tiene fecha de vencimiento —un
// hemograma no «vence»— y por lo tanto **no genera ningún recordatorio**.
// Asignar dos mil estudios viejos no le manda un solo correo a nadie.
//
// ---------------------------------------------------------------------
// NO SE PARSEA NINGUNA PROSA
// ---------------------------------------------------------------------
//
// El discriminante entre un estudio y una vacuna **es la columna
// `cola`** desde la migración 245. Antes era `detalle LIKE 'Estudio %'`,
// que es exactamente lo que se rompe cuando alguien mejora una frase.
//
// El resto sale estructurado de la venta: el cliente de
// `vta_cuentas.propietario_id`, la fecha de su cierre, el nombre del
// estudio de la descripción del cargo y las mascotas candidatas del
// `candidatos` jsonb que la carga ya dejó armado.
// ---------------------------------------------------------------------

/** Los meses que se miran por omisión. Lo viejo se cierra en bloque. */
const MESES_POR_OMISION = 18;

export class EstudioInvalido extends Error {}

export interface MascotaCandidata {
  pacienteId: string;
  nombre: string;
  especie: string | null;
  edadAnios: number | null;
  /** La edad como se lee. El navegador no la vuelve a formatear. */
  edadLegible: string | null;
}

export interface EstudioPorAsignar {
  pendienteId: string;
  /** El nombre del estudio, como lo vendió la clínica. */
  estudio: string;
  /** El tipo limpio, que es el que va a quedar en el expediente. */
  tipo: string;
  laboratorio: string | null;
  fecha: string;
  propietarioId: string;
  cliente: string;
  documento: string | null;
  porQue: string;
  candidatas: MascotaCandidata[];
}

export interface ColaDeEstudios {
  filas: EstudioPorAsignar[];
  recientes: number;
  antiguas: number;
  mesesDelFiltro: number;
  /**
   * Las filas cuyo cliente NO tiene ninguna mascota cargada.
   *
   * No se pueden resolver eligiendo —no hay entre qué elegir— y por eso
   * se cuentan aparte en vez de mostrarse con cero botones. El camino de
   * esas es crear la mascota, igual que en las vacunas.
   */
  sinMascotas: number;
  clientesSinMascotas: number;
}

/**
 * Los motivos para descartar un estudio. CONJUNTO CERRADO, igual que en
 * las vacunas: con texto libre, la mitad diría «duplicado» y la otra
 * «ya estaba», y no se podría contar ni uno.
 */
export const MOTIVOS_DESCARTE_ESTUDIO = [
  { clave: "duplicado", etiqueta: "El estudio está duplicado" },
  { clave: "no_fue_a_una_mascota", etiqueta: "La venta no fue para una mascota" },
  { clave: "muy_antiguo", etiqueta: "Es demasiado viejo para que importe" },
  { clave: "mal_clasificado", etiqueta: "El ítem no es un estudio de laboratorio" },
  { clave: "otro", etiqueta: "Otro (explicar)" },
] as const;

export type MotivoDescarteEstudio = (typeof MOTIVOS_DESCARTE_ESTUDIO)[number]["clave"];

interface FilaCruda {
  pendiente_id: string;
  estudio: string;
  fecha: string;
  propietario_id: string;
  cliente: string;
  documento: string | null;
  candidatos: Array<{ pacienteId?: string; nombre?: string }> | null;
  reciente: boolean;
}

/**
 * La cola, armada desde la venta y no desde el texto de la fila.
 *
 * `mesesDeAntiguedad` en `null` trae todas; por omisión, los últimos 18
 * meses. El conteo de recientes y antiguas se calcula SIEMPRE sobre
 * todas, porque si no, la pantalla no podría decir «y hay 2 359 más
 * viejas» mientras muestra 97.
 */
export async function estudiosPorAsignar(
  db: PoolClient,
  tenantId: string,
  opciones: { mesesDeAntiguedad?: number | null; limite?: number } = {}
): Promise<ColaDeEstudios> {
  const meses =
    opciones.mesesDeAntiguedad === undefined ? MESES_POR_OMISION : opciones.mesesDeAntiguedad;
  const limite = opciones.limite ?? 300;

  const r = await db.query<FilaCruda>(
    `WITH filas AS (
       SELECT p.id AS pendiente_id,
              p.candidatos,
              p.origen_id AS documento,
              cu.propietario_id,
              pr.nombre AS cliente,
              COALESCE(cu.cerrada_en, cu.abierta_en)::date::text AS fecha,
              cg.descripcion AS estudio
         FROM mig_pendientes p
         JOIN vta_cuentas cu ON cu.tenant_id = p.tenant_id
                            AND cu.origen_sistema = 'digital_vet'
                            AND cu.origen_id = p.origen_id
         JOIN propietarios pr ON pr.id = cu.propietario_id
         -- EL CARGO DEL ESTUDIO, uno por cuenta: es el que le da nombre.
         -- Va por LATERAL y no por un JOIN pelado porque una cuenta
         -- puede tener varias líneas y la cola no tiene que
         -- multiplicarse.
         JOIN LATERAL (
           SELECT c.descripcion
             FROM vta_cargos c
            WHERE c.cuenta_id = cu.id AND c.anulado_en IS NULL
            ORDER BY c.creado_en
            LIMIT 1
         ) cg ON true
        WHERE p.tenant_id = $1
          AND p.cola = 'estudio_por_asignar'
          AND p.estado = 'pendiente'
     )
     SELECT f.*,
            (f.fecha::date >= CURRENT_DATE - ($2::int || ' months')::interval) AS reciente
       FROM filas f
      ORDER BY f.fecha DESC NULLS LAST
      LIMIT $3`,
    [tenantId, meses ?? 1200, limite]
  );

  const todas = r.rows;
  const recientes = todas.filter((f) => f.reciente).length;
  const antiguas = todas.length - recientes;
  const elegidas = meses === null ? todas : todas.filter((f) => f.reciente);

  // LAS MASCOTAS DEL CLIENTE, EN UNA SOLA CONSULTA. Las candidatas del
  // jsonb traen nombre y especie pero no la edad, y «Asignar a Max ·
  // perro · 4 años» es lo que permite elegir sin abrir la ficha.
  //
  // Y SE LEEN DEL CLIENTE, no solo del jsonb: la fila pudo haberse
  // encolado antes de que alguien le creara otra mascota, y esa mascota
  // nueva es muchas veces justo la que faltaba.
  const propietarios = [...new Set(elegidas.map((f) => f.propietario_id))];
  const mascotas = propietarios.length
    ? await db.query<{
        id: string;
        propietario_id: string;
        nombre: string;
        especie: string | null;
        edad: number | null;
      }>(
        `SELECT id, propietario_id, nombre, especie,
                CASE
                  WHEN fecha_nacimiento IS NOT NULL
                    THEN floor(extract(epoch FROM (now() - fecha_nacimiento)) / 31557600)::int
                  ELSE edad_anios
                END AS edad
           FROM pacientes
          WHERE tenant_id = $1 AND propietario_id = ANY($2::uuid[])
            AND COALESCE(estado, 'activo') = 'activo'
          ORDER BY nombre`,
        [tenantId, propietarios]
      )
    : { rows: [] as Array<{
        id: string;
        propietario_id: string;
        nombre: string;
        especie: string | null;
        edad: number | null;
      }> };

  const porCliente = new Map<string, MascotaCandidata[]>();
  for (const m of mascotas.rows) {
    porCliente.set(m.propietario_id, [
      ...(porCliente.get(m.propietario_id) ?? []),
      {
        pacienteId: m.id,
        nombre: m.nombre,
        especie: m.especie,
        edadAnios: m.edad === null ? null : Number(m.edad),
        edadLegible: edadLegible(m.edad === null ? null : Number(m.edad)),
      },
    ]);
  }

  const filas: EstudioPorAsignar[] = elegidas.map((f) => {
    const candidatas = porCliente.get(f.propietario_id) ?? [];
    return {
      pendienteId: f.pendiente_id,
      estudio: f.estudio,
      tipo: tipoDeEstudio(f.estudio),
      laboratorio: null,
      fecha: f.fecha,
      propietarioId: f.propietario_id,
      cliente: f.cliente,
      documento: f.documento,
      porQue:
        candidatas.length === 0
          ? `${f.cliente} no tiene ninguna mascota cargada: hay que crearla para poder asignarle el estudio.`
          : `La venta es de ${f.cliente}, que tiene ${candidatas.length} mascota(s): el reporte no dice de cuál era la muestra.`,
      candidatas,
    };
  });

  const sinMascotas = filas.filter((f) => f.candidatas.length === 0);
  return {
    filas,
    recientes,
    antiguas,
    mesesDelFiltro: meses ?? 0,
    sinMascotas: sinMascotas.length,
    clientesSinMascotas: new Set(sinMascotas.map((f) => f.propietarioId)).size,
  };
}

export interface ResultadoAsignacionEstudio {
  pacienteNombre: string;
  estudio: string;
  tipo: string;
  fecha: string;
  /** La atención del mismo día a la que quedó colgado, si había una. */
  colgadoDeLaAtencion: boolean;
}

/**
 * Asigna un estudio a una mascota.
 *
 * Hace lo mismo que la asignación de una vacuna: escribe el estudio en
 * el expediente de esa mascota, deja su evento en la línea de tiempo y
 * la fila sale de la cola como resuelta con el motivo.
 *
 * NO DISPARA NINGÚN ENVÍO, y acá es todavía más claro que en las
 * vacunas: un estudio no tiene vencimiento, así que no entra en ninguna
 * vista de preventivos ni en el job de recordatorios.
 */
export async function asignarEstudio(
  db: PoolClient,
  tenantId: string,
  datos: { pendienteId: string; pacienteId: string; personaId: string | null }
): Promise<ResultadoAsignacionEstudio> {
  const cola = await estudiosPorAsignar(db, tenantId, {
    mesesDeAntiguedad: null,
    limite: 5000,
  });
  const fila = cola.filas.find((f) => f.pendienteId === datos.pendienteId);
  if (!fila) {
    throw new EstudioInvalido("Esa fila ya no está pendiente, o no es un estudio.");
  }

  // LA MASCOTA TIENE QUE SER DEL CLIENTE DE LA VENTA. Sin esto, un id
  // cualquiera en el cuerpo de la llamada escribiría un estudio en el
  // expediente de otra persona.
  const suya = await db.query<{ nombre: string }>(
    `SELECT nombre FROM pacientes
      WHERE tenant_id = $1 AND id = $2 AND propietario_id = $3`,
    [tenantId, datos.pacienteId, fila.propietarioId]
  );
  if (!suya.rows[0]) {
    throw new EstudioInvalido(
      "Esa mascota no es de este cliente: el estudio no se le puede asignar."
    );
  }
  const nombre = suya.rows[0].nombre;

  const escrito = await escribirEstudioImportado(db, tenantId, {
    pacienteId: datos.pacienteId,
    item: fila.estudio,
    fecha: fila.fecha,
    documento: fila.documento,
  });

  if (escrito.estudioId) {
    await registrarInteraccion(db, {
      tenantId,
      // EL TIPO QUE EL CATALOGO YA TIENE (`crm_tipos_evento`), no uno
      // nuevo: la union de TypeScript y ese catalogo son el mismo dato
      // en dos lugares, y el 109 mostro lo que pasa cuando uno se
      // adelanta al otro.
      tipo: "estudio_laboratorio",
      pacienteId: datos.pacienteId,
      propietarioId: fila.propietarioId,
      // LA FECHA DEL HECHO, no la de hoy: el estudio se hizo en 2024.
      ocurridoEn: fila.fecha,
      origenTabla: "exp_estudios_lab",
      origenId: escrito.estudioId,
      personaId: datos.personaId,
      resumen: escrito.tipo,
      nota: `Asignado a ${nombre} desde la cola de la migración (documento ${
        fila.documento ?? "sin número"
      }).`,
    }).catch(() => {});
  }

  await db.query(
    `UPDATE mig_pendientes
        SET estado = 'resuelto', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'`,
    [tenantId, datos.pendienteId, datos.personaId, `Asignado a ${nombre} desde la pantalla.`]
  );

  return {
    pacienteNombre: nombre,
    estudio: fila.estudio,
    tipo: escrito.tipo,
    fecha: fila.fecha,
    colgadoDeLaAtencion: escrito.atencionId !== null,
  };
}

/** Descarta un estudio, con motivo obligatorio. NO BORRA NADA. */
export async function descartarEstudio(
  db: PoolClient,
  tenantId: string,
  datos: {
    pendienteId: string;
    motivo: MotivoDescarteEstudio;
    nota?: string | null;
    personaId: string | null;
  }
): Promise<void> {
  const motivo = MOTIVOS_DESCARTE_ESTUDIO.find((m) => m.clave === datos.motivo);
  if (!motivo) throw new EstudioInvalido("Hay que elegir un motivo.");
  if (datos.motivo === "otro" && !datos.nota?.trim()) {
    throw new EstudioInvalido("Con el motivo «Otro» hace falta explicar por qué.");
  }

  const r = await db.query(
    `UPDATE mig_pendientes
        SET estado = 'descartado', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE tenant_id = $1 AND id = $2 AND estado = 'pendiente'
        AND cola = 'estudio_por_asignar'`,
    [
      tenantId,
      datos.pendienteId,
      datos.personaId,
      datos.nota?.trim() ? `${motivo.etiqueta}: ${datos.nota.trim()}` : motivo.etiqueta,
    ]
  );
  if ((r.rowCount ?? 0) === 0) {
    throw new EstudioInvalido("Esa fila ya no está pendiente.");
  }
}

/**
 * Cierra en bloque los estudios más viejos que N meses.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ESTO EXISTE, Y POR QUÉ PIDE EL NÚMERO
 * ---------------------------------------------------------------------
 *
 * Son 2 456 filas. Resolver una por una a 20 segundos cada una son
 * **trece horas** de alguien mirando ventas de 2019 para decidir si el
 * hemograma era del gato o del perro — con el expediente de esa época
 * incompleto de todas formas.
 *
 * El cierre en bloque es la salida honesta: deja dicho que no se
 * resolvieron y por qué, en vez de dejarlas pendientes para siempre
 * (que es lo mismo, pero sin decirlo).
 *
 * PIDE LOS MESES Y DEVUELVE CUÁNTAS VA A CERRAR ANTES DE CERRARLAS
 * (`ensayo`), porque es una acción de dos mil filas y no hay «deshacer»
 * de a dos mil.
 */
export async function cerrarEstudiosViejos(
  db: PoolClient,
  tenantId: string,
  datos: { mesesDeAntiguedad: number; personaId: string | null; ensayo?: boolean }
): Promise<{ cerrados: number; ensayo: boolean }> {
  const meses = Math.floor(datos.mesesDeAntiguedad);
  if (!(meses >= 6)) {
    // EL PISO ES SEIS MESES: un cierre en bloque de «lo de los últimos
    // tres meses» no es limpiar la cola, es taparla.
    throw new EstudioInvalido(
      "El cierre en bloque es para lo viejo: elija al menos 6 meses de antigüedad."
    );
  }

  const condicion = `
    FROM mig_pendientes p
    JOIN vta_cuentas cu ON cu.tenant_id = p.tenant_id
                       AND cu.origen_sistema = 'digital_vet'
                       AND cu.origen_id = p.origen_id
   WHERE p.tenant_id = $1
     AND p.cola = 'estudio_por_asignar'
     AND p.estado = 'pendiente'
     AND COALESCE(cu.cerrada_en, cu.abierta_en)::date
           < CURRENT_DATE - ($2::int || ' months')::interval`;

  if (datos.ensayo) {
    const r = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n ${condicion}`,
      [tenantId, meses]
    );
    return { cerrados: Number(r.rows[0].n), ensayo: true };
  }

  const r = await db.query(
    `UPDATE mig_pendientes
        SET estado = 'descartado', resuelto_por = $3, resuelto_en = now(),
            motivo_resolucion = $4
      WHERE id IN (SELECT p.id ${condicion})`,
    [
      tenantId,
      meses,
      datos.personaId,
      `No aplica: estudio de más de ${meses} meses, cerrado en bloque sin asignar mascota.`,
    ]
  );
  return { cerrados: r.rowCount ?? 0, ensayo: false };
}

/**
 * Cuántos estudios de este cliente están esperando mascota.
 *
 * La usa la pantalla de la ficha del cliente y el cambio de dueño, igual
 * que `cuantasAplicacionesPorAsignar`.
 */
export async function cuantosEstudiosPorAsignar(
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
        AND p.cola = 'estudio_por_asignar'
        AND p.estado = 'pendiente'
        AND cu.propietario_id = $2`,
    [tenantId, propietarioId]
  );
  return Number(r.rows[0]?.n ?? 0);
}
