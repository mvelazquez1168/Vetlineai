import { PoolClient } from "pg";
import { banderaCualitativa, banderaDe, normalizarEspecie } from "./laboratorio";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE ANALITOS, LOS SINÓNIMOS Y LA ANALÍTICA POR ANALITO —
// ajustes de laboratorio del 2026-11-30 (§3, §4 y §7).
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO
// ---------------------------------------------------------------------
//
// `laboratorio.ts` es el estudio: pedirlo, cargarle resultados, marcarlo
// visto. Lo de acá es la otra mitad, la que mira el CATÁLOGO y la
// HISTORIA de cada analito:
//
//   · el catálogo que la lectura usa para reconocer, ahora con los tres
//     tipos de resultado y con los analitos propios de la clínica;
//   · los sinónimos, que es lo que hace que la segunda lectura del mismo
//     laboratorio reconozca lo que la primera no;
//   · la serie de cada analito, para la vista «Analítica».
//
// Ponerlo en `laboratorio.ts` habría dejado un archivo de mil líneas con
// dos temas distintos adentro.
// ---------------------------------------------------------------------

export type TipoResultado = "numerico" | "cualitativo" | "texto";

export interface AnalitoDeCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  tipoResultado: TipoResultado;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  opciones: string[] | null;
  valorNormal: string | null;
  grupo: string | null;
  /** `true` cuando lo agregó esta clínica, no la plataforma. */
  propio: boolean;
  /** Los textos que ya se asociaron a este analito en esta clínica. */
  sinonimos: string[];
}

/** Para comparar nombres de informe: sin tildes, sin mayúsculas, sin ruido. */
export function normalizarTexto(x: string): string {
  return x
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * El catálogo que ve esta clínica, para la especie de este paciente.
 *
 * LA PRECEDENCIA ES: lo de la clínica sobre lo de la plataforma, y la
 * fila de la especie sobre la general. Es la misma regla que usa
 * `cargarResultados` al guardar; si acá fuera otra, la pantalla
 * mostraría un rango y la base guardaría otro.
 */
export async function catalogoDeAnalitos(
  db: PoolClient,
  tenantId: string,
  especieCruda?: string | null
): Promise<AnalitoDeCatalogo[]> {
  const especie = normalizarEspecie(especieCruda);
  const r = await db.query<{
    id: string;
    codigo: string;
    nombre: string;
    tipo_resultado: TipoResultado;
    unidad: string | null;
    ref_min: string | null;
    ref_max: string | null;
    opciones: string[] | null;
    valor_normal: string | null;
    grupo: string | null;
    propio: boolean;
    sinonimos: string[] | null;
  }>(
    `SELECT DISTINCT ON (a.codigo)
            a.id, a.codigo, a.nombre, a.tipo_resultado, a.unidad,
            a.ref_min::text, a.ref_max::text, a.opciones, a.valor_normal, a.grupo,
            (a.tenant_id IS NOT NULL) AS propio,
            (SELECT array_agg(s.texto) FROM exp_analito_sinonimos s
              WHERE s.analito_id = a.id) AS sinonimos
       FROM exp_analitos a
      WHERE a.activo
        AND (a.tenant_id = $1 OR a.tenant_id IS NULL)
        AND ($2 = '' OR a.especie = $2 OR a.especie IS NULL)
      ORDER BY a.codigo, a.tenant_id NULLS LAST, a.especie NULLS LAST`,
    [tenantId, especie]
  );
  return r.rows.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    tipoResultado: f.tipo_resultado,
    unidad: f.unidad,
    refMin: f.ref_min === null ? null : Number(f.ref_min),
    refMax: f.ref_max === null ? null : Number(f.ref_max),
    opciones: f.opciones,
    valorNormal: f.valor_normal,
    grupo: f.grupo,
    propio: f.propio,
    sinonimos: f.sinonimos ?? [],
  }));
}

export class CatalogoInvalido extends Error {}

/**
 * Agregar un analito al catálogo de la clínica, desde el modal.
 *
 * ES DEL §4: la lectura trae «cultivo para hongos», no está en el
 * catálogo, y hasta ahora eso era un callejón sin salida —se avisaba «No
 * se cargaron · 3» y «Confirmar los valores» quedaba deshabilitado—.
 * Ahora se agrega ahí mismo y el valor se carga en esa misma fila.
 *
 * VA AL CATÁLOGO DE LA CLÍNICA, no al de la plataforma: lo propuso un
 * informe de un laboratorio concreto, y no hay nadie revisando que el
 * nombre sea el que el resto del mundo usa.
 */
export async function agregarAnalito(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  d: {
    codigo?: string | null;
    nombre: string;
    tipoResultado: TipoResultado;
    unidad?: string | null;
    refMin?: number | null;
    refMax?: number | null;
    opciones?: string[] | null;
    valorNormal?: string | null;
    grupo?: string | null;
    especie?: string | null;
  }
): Promise<AnalitoDeCatalogo> {
  const nombre = d.nombre.trim();
  if (nombre.length < 2) throw new CatalogoInvalido("El nombre del analito no puede quedar vacío.");
  if (d.tipoResultado === "cualitativo") {
    const op = (d.opciones ?? []).map((x) => x.trim()).filter(Boolean);
    if (op.length < 2) {
      throw new CatalogoInvalido(
        "Un resultado cualitativo necesita al menos dos opciones: por ejemplo, negativo y positivo."
      );
    }
  }

  // EL CÓDIGO ES LA CLAVE DE LAS SERIES, así que si no lo escribieron se
  // deriva del nombre. Sin código, el resultado quedaría fuera de toda
  // tendencia —que es el defecto que el §7 viene a cerrar—.
  const codigo = (d.codigo?.trim() || normalizarTexto(nombre).replace(/[^a-z0-9]+/g, "_"))
    .toUpperCase()
    .slice(0, 24);

  const ya = await db.query<{ id: string }>(
    `SELECT id FROM exp_analitos
      WHERE codigo = $1 AND (tenant_id = $2 OR tenant_id IS NULL) AND activo LIMIT 1`,
    [codigo, tenantId]
  );
  if (ya.rows.length > 0) {
    throw new CatalogoInvalido(
      `Ya existe un analito con el código «${codigo}». Asócielo en vez de crear otro: así las ` +
        `mediciones viejas y las nuevas quedan en la misma serie.`
    );
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO exp_analitos
       (tenant_id, codigo, nombre, tipo_resultado, unidad, ref_min, ref_max, opciones,
        valor_normal, grupo, especie, orden, activo, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,500,true,$12)
     RETURNING id`,
    [
      tenantId,
      codigo,
      nombre,
      d.tipoResultado,
      d.tipoResultado === "numerico" ? (d.unidad?.trim() || null) : null,
      d.tipoResultado === "numerico" ? (d.refMin ?? null) : null,
      d.tipoResultado === "numerico" ? (d.refMax ?? null) : null,
      d.tipoResultado === "cualitativo"
        ? (d.opciones ?? []).map((x) => x.trim()).filter(Boolean)
        : null,
      d.tipoResultado === "cualitativo" ? (d.valorNormal?.trim() || null) : null,
      d.grupo?.trim() || "otros",
      // SIN ESPECIE = PARA TODAS. El médico que agrega un analito desde
      // un informe no está decidiendo rangos por especie; si hace falta,
      // se edita después en el catálogo.
      d.especie?.trim() || null,
      personaId,
    ]
  );
  const creado = (await catalogoDeAnalitos(db, tenantId)).find((a) => a.id === r.rows[0].id);
  if (!creado) throw new CatalogoInvalido("El analito se creó pero no se pudo leer de vuelta.");
  return creado;
}

/**
 * «Asociar a un analito existente»: el texto del informe queda aprendido.
 *
 * SIN ESTO LA ACCIÓN NO SIRVE DE NADA: al próximo informe del mismo
 * laboratorio habría que volver a asociarlo a mano, y a la tercera nadie
 * lo hace.
 */
export async function asociarSinonimo(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  d: { analitoId: string; texto: string }
): Promise<{ texto: string }> {
  const texto = normalizarTexto(d.texto);
  if (texto.length < 2) throw new CatalogoInvalido("El texto a asociar no puede quedar vacío.");
  const existe = await db.query<{ id: string }>(
    `SELECT id FROM exp_analitos WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
    [d.analitoId, tenantId]
  );
  if (existe.rows.length === 0) throw new CatalogoInvalido("Ese analito no existe.");
  await db.query(
    `INSERT INTO exp_analito_sinonimos (tenant_id, analito_id, texto, creado_por)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (tenant_id, texto) DO UPDATE SET analito_id = EXCLUDED.analito_id`,
    [tenantId, d.analitoId, texto, personaId]
  );
  return { texto };
}

// =====================================================================
// LA ANALÍTICA POR ANALITO (§7)
// =====================================================================

export interface PuntoDeSerie {
  fecha: string;
  valor: number | null;
  valorTexto: string | null;
  bandera: string | null;
  estudioId: string;
  tipoEstudio: string;
}

export interface SerieDeAnalito {
  codigo: string;
  nombre: string;
  grupo: string | null;
  tipoResultado: TipoResultado;
  unidad: string | null;
  refMin: number | null;
  refMax: number | null;
  /** El último valor medido, ya sea número o texto. */
  ultimo: PuntoDeSerie | null;
  /** El anterior, para la variación. */
  anterior: PuntoDeSerie | null;
  /** NORMAL / ALTERADO / SIN REF. */
  estado: "normal" | "alterado" | "sin_referencia";
  /**
   * El cambio contra la medición anterior, en porcentaje.
   *
   * `null` cuando no hay dos mediciones numéricas. Los cualitativos no
   * tienen variación porcentual: cambiaron o no.
   */
  variacionPct: number | null;
  /**
   * ¿El cambio ALEJA el valor del rango?
   *
   * Es la regla del §7 y es la parte que se suele hacer mal: subir no es
   * malo y bajar no es bueno. Una creatinina que baja de 3,0 a 2,0 con
   * rango 0,5-1,5 sigue estando alta y MEJORÓ; la misma bajando de 1,0 a
   * 0,3 empeoró. Lo que se mira es la distancia al rango, no el signo.
   */
  empeora: boolean;
  mediciones: number;
  puntos: PuntoDeSerie[];
}

/** Cuánto se aleja un valor del rango. Cero si está dentro. */
function distanciaAlRango(
  valor: number,
  refMin: number | null,
  refMax: number | null
): number {
  if (refMax !== null && valor > refMax) return valor - refMax;
  if (refMin !== null && valor < refMin) return refMin - valor;
  return 0;
}

/**
 * Todos los analitos de este paciente con su serie, en UNA llamada.
 *
 * ANTES ERAN DOS PASOS: `analitosConHistoria` traía los nombres y después
 * la pantalla pedía `tendenciaDeAnalito` de cada uno al tocar un botón.
 * Para una tabla de cuarenta analitos eso son cuarenta llamadas, y por
 * eso la pantalla mostraba botones en vez de una tabla.
 *
 * LAS SERIES SE ARMAN POR CÓDIGO DE CATÁLOGO, nunca por el nombre que
 * vino en el informe: dos informes que escriben «Creatinina» y «CREAT»
 * son el mismo analito, y dos que escriben «Glucosa» para cosas
 * distintas no lo son. Lo que no tiene código queda fuera de la
 * analítica y sigue visible en el detalle de su estudio, que es donde
 * está completo.
 */
export async function seriesDelPaciente(
  db: PoolClient,
  tenantId: string,
  pacienteId: string
): Promise<{ series: SerieDeAnalito[]; grupos: string[]; alterados: number }> {
  const p = await db.query<{ especie: string | null }>(
    `SELECT especie FROM pacientes WHERE id = $1`,
    [pacienteId]
  );
  const especie = normalizarEspecie(p.rows[0]?.especie);

  const r = await db.query<{
    codigo: string;
    nombre: string;
    grupo: string | null;
    tipo_resultado: TipoResultado;
    unidad: string | null;
    ref_min: string | null;
    ref_max: string | null;
    fecha: string;
    valor: string | null;
    valor_texto: string | null;
    bandera: string | null;
    estudio_id: string;
    tipo_estudio: string;
  }>(
    // EL RANGO SALE DEL CATÁLOGO DE LA ESPECIE, no del que quedó escrito
    // en el resultado: el del resultado es el que declaró ESE informe, y
    // la serie se lee contra una sola banda. Cuando el catálogo no tiene
    // rango para la especie, se cae al general.
    `SELECT a.codigo, a.nombre, a.grupo, a.tipo_resultado,
            COALESCE(a.unidad, res.unidad) AS unidad,
            COALESCE(a.ref_min, res.ref_min)::text AS ref_min,
            COALESCE(a.ref_max, res.ref_max)::text AS ref_max,
            -- EL DÍA, EN LA ZONA DE LA CLÍNICA, Y NO EL TIMESTAMP CRUDO.
            --
            -- Defecto del 14 de diciembre, Medicavet, Safari en Mac: la
            -- pestaña de Laboratorio quedaba en «Esta parte no se pudo
            -- mostrar» con «date value is not finite in DateTimeFormat
            -- format()» al cargar resultados sobre un estudio importado.
            --
            -- La conversion a texto de un timestamptz produce «2026-12-14
            -- 18:51:50.615836+00»: con ESPACIO en vez de T y con el
            -- desfase SIN minutos. Safari no lo parsea --ninguna de las
            -- dos cosas es ISO-- y el formateador del navegador lanzaba
            -- adentro del render, llevandose la pestaña entera.
            --
            -- La serie dibuja el DIA, no la hora, asi que lo que hacia
            -- falta devolver siempre fue una fecha de calendario. Con la
            -- zona de la clinica y no la de la sesion: un resultado de
            -- las 18:51 de Costa Rica es del 14, no del 15 en UTC
            -- (misma regla que D-010 y el resto del sistema). Es ademas
            -- lo que labInterpretacion.ts ya hacia.
            (COALESCE(e.fecha_resultado, e.fecha_solicitud)
               AT TIME ZONE COALESCE(tz.zona_horaria, 'America/Costa_Rica')
            )::date::text AS fecha,
            res.valor::text, res.valor_texto, res.bandera,
            e.id AS estudio_id, e.tipo_estudio
       FROM exp_lab_resultados res
       JOIN exp_estudios_lab e ON e.id = res.estudio_id
       JOIN exp_analitos a ON a.id = res.analito_id
       JOIN tenants tz ON tz.id = e.tenant_id
      WHERE e.paciente_id = $1
        AND e.tenant_id = $2
        AND (a.especie = $3 OR a.especie IS NULL)
        AND (res.valor IS NOT NULL OR res.valor_texto IS NOT NULL)
      ORDER BY a.grupo, a.orden, a.nombre, fecha`,
    [pacienteId, tenantId, especie]
  );

  const porCodigo = new Map<string, SerieDeAnalito>();
  for (const f of r.rows) {
    const punto: PuntoDeSerie = {
      fecha: f.fecha,
      valor: f.valor === null ? null : Number(f.valor),
      valorTexto: f.valor_texto,
      bandera: f.bandera,
      estudioId: f.estudio_id,
      tipoEstudio: f.tipo_estudio,
    };
    const ya = porCodigo.get(f.codigo);
    if (ya) {
      ya.puntos.push(punto);
      continue;
    }
    porCodigo.set(f.codigo, {
      codigo: f.codigo,
      nombre: f.nombre,
      grupo: f.grupo,
      tipoResultado: f.tipo_resultado,
      unidad: f.unidad,
      refMin: f.ref_min === null ? null : Number(f.ref_min),
      refMax: f.ref_max === null ? null : Number(f.ref_max),
      ultimo: null,
      anterior: null,
      estado: "sin_referencia",
      variacionPct: null,
      empeora: false,
      mediciones: 0,
      puntos: [punto],
    });
  }

  const series = [...porCodigo.values()].map((serie) => {
    const puntos = serie.puntos;
    const ultimo = puntos[puntos.length - 1] ?? null;
    const anterior = puntos.length > 1 ? puntos[puntos.length - 2] : null;

    let estado: SerieDeAnalito["estado"] = "sin_referencia";
    if (ultimo) {
      if (ultimo.valor !== null && (serie.refMin !== null || serie.refMax !== null)) {
        estado = banderaDe(ultimo.valor, serie.refMin, serie.refMax) === "normal"
          ? "normal"
          : "alterado";
      } else if (ultimo.bandera === "alterado" || ultimo.bandera === "normal") {
        estado = ultimo.bandera === "normal" ? "normal" : "alterado";
      }
    }

    let variacionPct: number | null = null;
    let empeora = false;
    if (ultimo?.valor !== null && ultimo?.valor !== undefined && anterior?.valor != null) {
      if (anterior.valor !== 0) {
        variacionPct =
          Math.round(((ultimo.valor - anterior.valor) / Math.abs(anterior.valor)) * 1000) / 10;
      }
      // SE MARCA SOLO SI SE ALEJA DEL RANGO. Ver la nota de `empeora`.
      const antes = distanciaAlRango(anterior.valor, serie.refMin, serie.refMax);
      const ahora = distanciaAlRango(ultimo.valor, serie.refMin, serie.refMax);
      empeora = ahora > antes;
    }

    return { ...serie, ultimo, anterior, estado, variacionPct, empeora, mediciones: puntos.length };
  });

  const grupos = [...new Set(series.map((s) => s.grupo ?? "otros"))].sort();
  return {
    series,
    grupos,
    alterados: series.filter((s) => s.estado === "alterado").length,
  };
}
