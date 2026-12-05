import { PoolClient } from "pg";
import { calcularEdadEfectiva, edadLegible } from "../edadPaciente";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import {
  EstadoPreventivo,
  estadoDePreventivo,
  etiquetaDeEstado,
  pideAtencion,
  tonoDeEstado,
  umbralesDeLaClinica,
} from "../expediente/estadoPreventivo";

// ---------------------------------------------------------------------
// LO QUE LA APP DEL CLIENTE PUEDE LEER — fase 1, puntos 4 y 5.
//
// ---------------------------------------------------------------------
// EL CONJUNTO DE CAMPOS PERMITIDOS ES EL DISEÑO DE ESTE ARCHIVO
// ---------------------------------------------------------------------
//
// El prompt lo pide así: «lo que la app muestra sale de un conjunto
// explícito de campos permitidos, no del registro completo». Acá eso no
// es una lista escrita al lado del código: es la forma del código.
//
// Ninguna consulta de este archivo hace `SELECT *`, y ningún objeto que
// se devuelve se arma con `{...fila}`. Cada campo se nombra dos veces
// —en el `SELECT` y en el objeto— y esa redundancia es el punto: para
// que un dato nuevo llegue a la app, alguien tiene que escribirlo en los
// dos lados a propósito.
//
// QUÉ QUEDA AFUERA, Y NO POR OLVIDO. `pacientes` tiene hoy `microchip`,
// `color`, `alergias`, `alerta_manejo`, `numero_expediente`,
// `estado_reproductivo`, `habitat`, `partos` y las columnas de la
// migración de Digital Vet (`origen_sistema`, `origen_id`, `confianza`).
// Ninguna está acá. El prompt enumeró lo que la ficha muestra —«foto,
// nombre, especie, raza, sexo, edad y último peso con su fecha»— y esa
// enumeración es el límite, no una sugerencia:
//
//   · `alerta_manejo` («agresivo, requiere bozal») es una nota del
//     equipo sobre cómo manejar al animal. Leerla en la app del tutor
//     es, en el mejor caso, una conversación que la clínica no eligió
//     tener por escrito;
//   · `alergias` y las notas clínicas son diagnóstico;
//   · `numero_expediente` y los identificadores de origen son internos:
//     el prompt pide explícitamente no exponer ningún identificador
//     interno.
//
// `CAMPOS_DE_LA_MASCOTA` de abajo es el contrato que el verificador
// comprueba contra la respuesta real. No es documentación: si la
// respuesta trae un campo que no está en esa lista, el verificador
// falla y el despliegue se detiene.
// ---------------------------------------------------------------------

/**
 * Las claves EXACTAS que puede traer una mascota en la respuesta de la
 * app. El verificador compara `Object.keys()` contra esto.
 */
export const CAMPOS_DE_LA_MASCOTA = [
  "id",
  "nombre",
  "especie",
  "raza",
  "sexo",
  "edad",
  "fotoUrl",
  "pesoKg",
  "pesoFecha",
  "estado",
  "resumenPreventivo",
  // FASE 2. La dosis de hoy en la tarjeta de Inicio (punto 6).
  "dosisPendientesHoy",
] as const;

/** Las claves que agrega la ficha completa (pantalla 4). */
export const CAMPOS_EXTRA_DE_LA_FICHA = [
  "vacunas",
  "desparasitaciones",
  "tieneCarne",
  // FASE 2: las tres secciones que en la fase 1 no se dibujaban.
  // Son CUENTAS y no listas: la ficha dice «4 documentos · 1 nuevo» y
  // el detalle se pide al entrar. Traer las tres listas enteras en la
  // ficha serían tres consultas más en la pantalla que más se abre.
  "visitas",
  "documentos",
  "resultados",
] as const;

/** Las claves de una línea de vacuna o desparasitación. */
export const CAMPOS_DEL_PREVENTIVO = [
  "serie",
  "etiqueta",
  "ultimaAplicacion",
  "proxima",
  "estado",
  "etiquetaEstado",
  "tono",
  "historico",
] as const;

export interface LineaPreventiva {
  serie: string;
  etiqueta: string;
  ultimaAplicacion: string;
  proxima: string | null;
  estado: EstadoPreventivo;
  etiquetaEstado: string;
  tono: "ok" | "aviso" | "alerta" | "neutro";
  /** La aplicó otra clínica y el cliente la declaró. Se dice, no se esconde. */
  historico: boolean;
}

export interface MascotaDeLaApp {
  id: string;
  nombre: string;
  especie: string | null;
  raza: string | null;
  sexo: string | null;
  edad: string | null;
  fotoUrl: string | null;
  pesoKg: number | null;
  pesoFecha: string | null;
  estado: string;
  /** Lo próximo que necesita atención, o «Todo al día». */
  resumenPreventivo: { texto: string; tono: "ok" | "aviso" | "alerta" | "neutro" };
  /** Cuántas dosis le quedan por dar hoy. 0 = ninguna o ninguna receta. */
  dosisPendientesHoy: number;
}

export interface ContadorDeSeccion {
  total: number;
  nuevos: number;
}

export interface FichaDeLaApp extends MascotaDeLaApp {
  vacunas: LineaPreventiva[];
  desparasitaciones: LineaPreventiva[];
  tieneCarne: boolean;
  visitas: ContadorDeSeccion;
  documentos: ContadorDeSeccion;
  resultados: ContadorDeSeccion;
}

// ---------------------------------------------------------------------
// LAS ETIQUETAS DE UNA SERIE
// ---------------------------------------------------------------------
//
// En vacunación la serie ES el nombre de la vacuna, tal como la cargó la
// clínica. En desparasitación la serie es el SUBTIPO —interna o
// externa—, no el producto: así lo define `preventivos_vigentes`, y el
// motivo está escrito en su migración (el producto es una marca que
// cambia en cada visita; lo que define cuándo toca la siguiente es si es
// interna o externa).
//
// Al cliente «interna» suelto no le dice nada, así que se escribe
// completo.
const ETIQUETA_SUBTIPO: Record<string, string> = {
  interna: "Desparasitación interna",
  externa: "Desparasitación externa",
};

function etiquetaDeSerie(
  tipo: string,
  vacuna: string | null,
  subtipo: string | null,
  serie: string
): string {
  if (tipo === "vacunacion") {
    const nombre = (vacuna ?? "").trim();
    if (nombre) return nombre.charAt(0).toUpperCase() + nombre.slice(1);
    return "Vacuna";
  }
  const clave = (subtipo ?? "").trim().toLowerCase();
  return ETIQUETA_SUBTIPO[clave] ?? (serie ? `Desparasitación ${serie}` : "Desparasitación");
}

interface FilaPreventiva {
  tipo: string;
  serie: string;
  vacuna: string | null;
  subtipo_desparasitacion: string | null;
  fecha_aplicacion: string;
  fecha_proxima_recomendada: string | null;
  historico: boolean;
}

/**
 * Los preventivos vigentes de un conjunto de mascotas.
 *
 * LEE DE `preventivos_vigentes` Y DE NADA MÁS. La vista ya resuelve la
 * única pregunta difícil —qué aplicación cuenta— y la resuelve igual
 * para la ficha de la clínica, el CRM, los tableros y esta app. Volver a
 * `cuidados_preventivos` por un camino propio sería el quinto criterio
 * de «vencido», que es exactamente el defecto que la migración 234
 * cerró (la ficha de Maylo mostraba 49 avisos de vencido; con la vista,
 * 9).
 */
async function preventivosDe(
  db: PoolClient,
  pacienteIds: string[]
): Promise<Map<string, FilaPreventiva[]>> {
  const salida = new Map<string, FilaPreventiva[]>();
  if (pacienteIds.length === 0) return salida;
  const r = await db.query<FilaPreventiva & { paciente_id: string }>(
    `SELECT paciente_id, tipo, serie, vacuna, subtipo_desparasitacion,
            fecha_aplicacion::text AS fecha_aplicacion,
            fecha_proxima_recomendada::text AS fecha_proxima_recomendada,
            COALESCE(historico, false) AS historico
       FROM preventivos_vigentes
      WHERE paciente_id = ANY($1::uuid[])
      ORDER BY tipo, serie`,
    [pacienteIds]
  );
  for (const f of r.rows) {
    const lista = salida.get(f.paciente_id) ?? [];
    lista.push(f);
    salida.set(f.paciente_id, lista);
  }
  return salida;
}

function aLinea(
  f: FilaPreventiva,
  hoy: string,
  umbrales: { vacunacion: number; desparasitacion: number }
): LineaPreventiva {
  const tipo = f.tipo === "vacunacion" ? "vacunacion" : "desparasitacion";
  const { estado, dias } = estadoDePreventivo(tipo, f.fecha_proxima_recomendada, hoy, umbrales);
  return {
    serie: f.serie,
    etiqueta: etiquetaDeSerie(f.tipo, f.vacuna, f.subtipo_desparasitacion, f.serie),
    ultimaAplicacion: f.fecha_aplicacion,
    proxima: f.fecha_proxima_recomendada,
    estado,
    etiquetaEstado: etiquetaDeEstado(estado, dias),
    tono: tonoDeEstado(estado),
    historico: f.historico,
  };
}

/**
 * El renglón de la tarjeta de Inicio: lo próximo que necesita atención.
 *
 * Elige UNO, no una lista: la tarjeta del diseño tiene un renglón. El
 * criterio es el más urgente —primero lo vencido hace más tiempo, y
 * entre lo que está por vencer, lo que vence antes—. Si no hay nada,
 * «Todo al día», que es el texto exacto del diseño.
 *
 * `sin_fecha` NO cuenta como pendiente ni como al día: una aplicación
 * sin fecha de próxima no se puede reclamar (la migración del historial
 * de Digital Vet dejó muchas así). Si todo lo que hay es sin fecha, la
 * tarjeta queda neutra y no promete nada.
 */
function resumenDe(lineas: LineaPreventiva[]): MascotaDeLaApp["resumenPreventivo"] {
  const pendientes = lineas.filter((l) => pideAtencion(l.estado));
  if (pendientes.length > 0) {
    const peor = [...pendientes].sort((a, b) => {
      if (a.estado !== b.estado) return a.estado === "vencida" ? -1 : 1;
      return (a.proxima ?? "").localeCompare(b.proxima ?? "");
    })[0];
    return { texto: `${peor.etiqueta}: ${peor.etiquetaEstado.toLowerCase()}`, tono: peor.tono };
  }
  if (lineas.some((l) => l.estado === "al_dia")) {
    return { texto: "Todo al día", tono: "ok" };
  }
  // Ninguna aplicación con fecha: no se dice «todo al día» porque no se
  // sabe. Es la misma honestidad que `sin_fecha` en estadoPreventivo.ts.
  return { texto: "Sin vacunas registradas", tono: "neutro" };
}

function urlFoto(pacienteId: string, actualizada: string | null): string | null {
  if (!actualizada) return null;
  // La marca de tiempo en la URL no es decorativa: sin ella, cambiar la
  // foto no se vería hasta que el navegador soltara la anterior. Es el
  // mismo motivo por el que los assets del frontend llevan huella.
  return `/api/app-cliente/mi/mascotas/${pacienteId}/foto?v=${Date.parse(actualizada)}`;
}

interface FilaPaciente {
  id: string;
  nombre: string;
  especie: string | null;
  raza: string | null;
  sexo: string | null;
  fecha_nacimiento: string | null;
  edad_anios: string | null;
  estado: string;
  foto_actualizada_en: string | null;
  peso: string | null;
  peso_fecha: string | null;
}

/**
 * Las mascotas de ESTE cliente.
 *
 * `propietario_id = $2` es el filtro que importa, y está escrito
 * explícitamente además de la RLS: la RLS aísla por CLÍNICA, no por
 * cliente. Sin este `WHERE`, un cliente vería las mascotas de su vecino
 * y nada se quejaría.
 *
 * El `SELECT` nombra las columnas una por una por la razón del
 * encabezado de este archivo.
 */
async function pacientesDelCliente(
  db: PoolClient,
  propietarioId: string,
  soloActivos: boolean
): Promise<FilaPaciente[]> {
  const r = await db.query<FilaPaciente>(
    `SELECT pa.id,
            pa.nombre,
            pa.especie,
            pa.raza,
            pa.sexo,
            pa.fecha_nacimiento::text AS fecha_nacimiento,
            pa.edad_anios::text       AS edad_anios,
            pa.estado,
            pa.foto_actualizada_en::text AS foto_actualizada_en,
            -- EL ÚLTIMO PESO Y SU FECHA. El peso vive en las atenciones,
            -- no en el paciente, y expediente/resumen.ts ya lo leía
            -- así; lo que no devolvía era la FECHA, que es lo que el
            -- diseño muestra («32,4 kg · pesado el 28 nov»).
            (SELECT a.peso::text FROM atenciones a
              WHERE a.paciente_id = pa.id AND a.peso IS NOT NULL
              ORDER BY a.creado_en DESC LIMIT 1) AS peso,
            (SELECT a.creado_en::date::text FROM atenciones a
              WHERE a.paciente_id = pa.id AND a.peso IS NOT NULL
              ORDER BY a.creado_en DESC LIMIT 1) AS peso_fecha
       FROM pacientes pa
      WHERE pa.propietario_id = $1
        ${soloActivos ? "AND pa.estado = 'activo'" : ""}
      ORDER BY pa.estado <> 'activo', pa.nombre`,
    [propietarioId]
  );
  return r.rows;
}

function aMascota(
  f: FilaPaciente,
  lineas: LineaPreventiva[],
  dosisPendientesHoy = 0
): MascotaDeLaApp {
  return {
    id: f.id,
    nombre: f.nombre,
    especie: f.especie,
    raza: f.raza,
    sexo: f.sexo,
    edad: edadLegible(calcularEdadEfectiva(f.fecha_nacimiento, f.edad_anios)),
    fotoUrl: urlFoto(f.id, f.foto_actualizada_en),
    pesoKg: f.peso === null ? null : Number(f.peso),
    pesoFecha: f.peso_fecha,
    estado: f.estado,
    resumenPreventivo: resumenDe(lineas),
    dosisPendientesHoy,
  };
}

/**
 * Una entrada del bloque «Lo próximo» de Inicio (fase 2, punto 6).
 *
 * Es lo NUEVO que el médico publicó y el cliente todavía no abrió. No
 * es una lista de todo: un bloque que acumula veinte entradas deja de
 * mirarse, y lo que este bloque tiene que lograr es que el informe de
 * ayer se lea.
 */
export interface Novedad {
  tipo: "informe" | "documento" | "resultado";
  referenciaId: string;
  pacienteId: string;
  pacienteNombre: string;
  titulo: string;
  detalle: string | null;
  publicadoEn: string | null;
}

export interface Inicio {
  cliente: { nombre: string };
  clinica: { nombre: string; telefono: string | null };
  mascotas: MascotaDeLaApp[];
  /** Fallecidas o inactivas: NO van en Inicio, van aparte (punto 4). */
  mascotasInactivas: MascotaDeLaApp[];
  /** FASE 2: lo publicado que todavía no abrió. */
  loProximo: Novedad[];
  /** FASE 2: cuántas dosis quedan por dar hoy, en todas sus mascotas. */
  dosisPendientesHoy: number;
}

export async function inicio(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<Inicio> {
  const cli = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE id = $1`,
    [propietarioId]
  );
  const clinica = await db.query<{ nombre: string; telefono: string | null }>(
    `SELECT nombre, telefono FROM tenants WHERE id = $1`,
    [tenantId]
  );

  const zona = await zonaDeLaClinica(db, tenantId);
  const hoy = fechaHoyEnZona(zona);
  const umbrales = await umbralesDeLaClinica(db, tenantId);

  const filas = await pacientesDelCliente(db, propietarioId, false);
  const porPaciente = await preventivosDe(
    db,
    filas.map((f) => f.id)
  );

  // FASE 2 · LAS DOSIS DE HOY, por mascota. Una sola consulta para
  // todas: con una por mascota, un cliente con cuatro perros haría
  // cuatro viajes a la base para pintar una pantalla.
  const { dosisDeHoy } = await import("./dosis");
  const dosis = await dosisDeHoy(db, propietarioId, hoy);
  const pendientesPorMascota = new Map<string, number>();
  for (const d of dosis) {
    if (d.dada) continue;
    pendientesPorMascota.set(d.pacienteId, (pendientesPorMascota.get(d.pacienteId) ?? 0) + 1);
  }

  const armar = (f: FilaPaciente) =>
    aMascota(
      f,
      (porPaciente.get(f.id) ?? []).map((p) => aLinea(p, hoy, umbrales)),
      pendientesPorMascota.get(f.id) ?? 0
    );

  return {
    cliente: { nombre: cli.rows[0]?.nombre ?? "" },
    clinica: {
      nombre: clinica.rows[0]?.nombre ?? "",
      telefono: clinica.rows[0]?.telefono ?? null,
    },
    mascotas: filas.filter((f) => f.estado === "activo").map(armar),
    mascotasInactivas: filas.filter((f) => f.estado !== "activo").map(armar),
    loProximo: await novedades(db, propietarioId),
    dosisPendientesHoy: dosis.filter((d) => !d.dada).length,
  };
}

/**
 * «Lo próximo»: lo publicado que el cliente todavía no abrió.
 *
 * SOLO LO NO VISTO, y como máximo cinco. El bloque del diseño tiene
 * lugar para una o dos tarjetas; con veinte entradas acumuladas deja de
 * mirarse, y lo que tiene que lograr es que el informe de ayer se lea.
 * Lo ya leído sigue estando en la ficha de cada mascota.
 */
async function novedades(db: PoolClient, propietarioId: string): Promise<Novedad[]> {
  const r = await db.query<{
    tipo: string;
    referencia_id: string;
    paciente_id: string;
    paciente: string;
    publicado_en: string | null;
    titulo: string | null;
    detalle: string | null;
  }>(
    `SELECT p.tipo, p.referencia_id, p.paciente_id, pa.nombre AS paciente,
            p.publicado_en::text,
            CASE p.tipo
              WHEN 'informe'   THEN 'Informe de la visita'
              WHEN 'documento' THEN (SELECT ar.nombre_archivo FROM archivos ar
                                      WHERE ar.id = p.referencia_id)
              ELSE (SELECT e.tipo_estudio FROM exp_lab_interpretaciones li
                      JOIN exp_estudios_lab e ON e.id = li.estudio_id
                     WHERE li.id = p.referencia_id)
            END AS titulo,
            CASE p.tipo
              WHEN 'informe' THEN (SELECT per.nombre FROM app_cli_informes i
                                     JOIN atenciones a ON a.id = i.atencion_id
                                     LEFT JOIN personas per ON per.id = a.medico_id
                                    WHERE i.id = p.referencia_id)
              ELSE NULL
            END AS detalle
       FROM app_cli_publicaciones p
       JOIN pacientes pa ON pa.id = p.paciente_id
      WHERE p.propietario_id = $1 AND p.estado = 'publicado' AND p.visto_en IS NULL
      ORDER BY p.publicado_en DESC
      LIMIT 5`,
    [propietarioId]
  );
  return r.rows.map((f) => ({
    tipo: f.tipo as Novedad["tipo"],
    referenciaId: f.referencia_id,
    pacienteId: f.paciente_id,
    pacienteNombre: f.paciente,
    titulo: f.titulo ?? "Novedad",
    detalle: f.detalle,
    publicadoEn: f.publicado_en,
  }));
}

/**
 * La ficha de una mascota (pantalla 4).
 *
 * Devuelve `null` si la mascota no es de este cliente, Y ESO ES TODO LO
 * QUE DEVUELVE: no distingue «no existe» de «es de otro». Decir «esa
 * mascota existe pero no es suya» confirmaría la existencia de un
 * identificador que el cliente no tendría por qué conocer, y el punto 8
 * del prompt pide exactamente que cambiar identificadores en la URL no
 * sirva de nada.
 */
export async function fichaDeMascota(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  pacienteId: string
): Promise<FichaDeLaApp | null> {
  const r = await db.query<FilaPaciente>(
    `SELECT pa.id, pa.nombre, pa.especie, pa.raza, pa.sexo,
            pa.fecha_nacimiento::text AS fecha_nacimiento,
            pa.edad_anios::text       AS edad_anios,
            pa.estado,
            pa.foto_actualizada_en::text AS foto_actualizada_en,
            (SELECT a.peso::text FROM atenciones a
              WHERE a.paciente_id = pa.id AND a.peso IS NOT NULL
              ORDER BY a.creado_en DESC LIMIT 1) AS peso,
            (SELECT a.creado_en::date::text FROM atenciones a
              WHERE a.paciente_id = pa.id AND a.peso IS NOT NULL
              ORDER BY a.creado_en DESC LIMIT 1) AS peso_fecha
       FROM pacientes pa
      WHERE pa.id = $1 AND pa.propietario_id = $2`,
    [pacienteId, propietarioId]
  );
  const f = r.rows[0];
  if (!f) return null;

  const zona = await zonaDeLaClinica(db, tenantId);
  const hoy = fechaHoyEnZona(zona);
  const umbrales = await umbralesDeLaClinica(db, tenantId);
  const lineas = (await preventivosDe(db, [f.id])).get(f.id) ?? [];
  const todas = lineas.map((p) => aLinea(p, hoy, umbrales));

  // «Ver carné» solo tiene sentido si hay alguna vacuna que poner en el
  // carné. Con cero, el enlace llevaría a un papel vacío.
  const vacunas = todas.filter((l) => lineas.find((p) => p.serie === l.serie)?.tipo === "vacunacion");
  const desparasitaciones = todas.filter(
    (l) => lineas.find((p) => p.serie === l.serie)?.tipo !== "vacunacion"
  );

  // FASE 2 · LAS TRES SECCIONES, como cuentas. Una sola consulta sobre
  // `app_cli_publicaciones`, que es la única puerta: si mañana alguien
  // agrega un tipo, aparece acá sin tocar nada.
  const secciones = await db.query<{ tipo: string; total: number; nuevos: number }>(
    `SELECT tipo, count(*)::int AS total,
            count(*) FILTER (WHERE visto_en IS NULL)::int AS nuevos
       FROM app_cli_publicaciones
      WHERE propietario_id = $1 AND paciente_id = $2 AND estado = 'publicado'
      GROUP BY tipo`,
    [propietarioId, pacienteId]
  );
  const contar = (tipo: string): ContadorDeSeccion => {
    const fila = secciones.rows.find((x) => x.tipo === tipo);
    return { total: fila?.total ?? 0, nuevos: fila?.nuevos ?? 0 };
  };

  const dosisPendientes = (await (await import("./dosis")).dosisDeHoy(db, propietarioId, hoy))
    .filter((d) => d.pacienteId === pacienteId && !d.dada).length;

  return {
    ...aMascota(f, todas, dosisPendientes),
    vacunas,
    desparasitaciones,
    tieneCarne: vacunas.length > 0,
    visitas: contar("informe"),
    documentos: contar("documento"),
    resultados: contar("resultado"),
  };
}

/**
 * ¿Es esta mascota de este cliente?
 *
 * Lo usan la subida de la foto y el carné. Es una consulta de una línea
 * y existe aparte para que ninguna de las dos la escriba por su cuenta:
 * es la comprobación que, si falta, deja a un cliente operar sobre la
 * mascota de otro.
 */
export async function mascotaEsDelCliente(
  db: PoolClient,
  propietarioId: string,
  pacienteId: string
): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM pacientes WHERE id = $1 AND propietario_id = $2`,
    [pacienteId, propietarioId]
  );
  return r.rows.length > 0;
}
