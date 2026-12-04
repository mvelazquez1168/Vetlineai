import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";
import { hoyEnLaClinica } from "../fecha";
import { anotarCompartido } from "./retos";
import { Banner, Ubicacion, leCorresponde, verBanner } from "./banners";

// ---------------------------------------------------------------------
// VISTAS, CLICS Y CONVERSIÓN — prompt 17, puntos 4 y 5.
//
// ---------------------------------------------------------------------
// TODO SE CUENTA LEYENDO LA TABLA DE EVENTOS
// ---------------------------------------------------------------------
//
// No hay contadores guardados en `app_banners`. Un `vistas` que alguien
// olvide incrementar —o que se incremente dos veces— es un número que
// miente, y nadie va a notarlo hasta que la clínica tome una decisión
// con él. Contar filas es exacto.
//
// ---------------------------------------------------------------------
// UN EVENTO DE UN BANNER QUE EL CLIENTE NO PODÍA VER SE RECHAZA
// ---------------------------------------------------------------------
//
// No por desconfianza del cliente: porque la app es un programa que
// corre en un teléfono ajeno y un error suyo —o una recarga a destiempo
// mientras cambia la segmentación— metería ruido en la única métrica
// que la clínica va a mirar para decidir en qué gastar.
// ---------------------------------------------------------------------

export type TipoEvento = "vista" | "clic" | "contenido_abierto" | "compartido" | "visita_enlace";

export type ResultadoEvento =
  | { ok: true; duplicado?: boolean }
  | { ok: false; error: string };

export async function registrar(
  db: PoolClient,
  tenantId: string,
  datos: {
    bannerId: string;
    propietarioId: string;
    tipo: TipoEvento;
    ubicacion?: Ubicacion | null;
    sesionId?: string | null;
    esPrueba?: boolean;
    /**
     * La huella del dispositivo del cliente, calculada con la MISMA
     * función que la del visitante anónimo. Solo se usa en `compartido`
     * y sirve para una cosa: que la visita que el propio cliente le haga
     * a su enlace no cuente como que trajo a alguien (17b, §3).
     */
    huellaCliente?: string | null;
  }
): Promise<ResultadoEvento> {
  if (datos.tipo === "visita_enlace") {
    // Esa la registra la redirección pública, no la app: viene de
    // alguien que todavía no es cliente.
    return { ok: false, error: "Ese evento no se registra desde la app." };
  }

  const b = await verBanner(db, tenantId, datos.bannerId);
  if (!b) return { ok: false, error: "No encontramos ese banner." };

  // ¿PODÍA VERLO? Tres preguntas: ¿está vivo?, ¿está en esa ubicación?,
  // ¿es para él?
  if (b.estado !== "activo") {
    return { ok: false, error: "Ese banner no está activo." };
  }
  if (datos.ubicacion === "inicio" && !b.enInicio) {
    return { ok: false, error: "Ese banner no se muestra en Inicio." };
  }
  if (datos.ubicacion === "promociones" && !b.enPromociones) {
    return { ok: false, error: "Ese banner no se muestra en Promociones." };
  }
  if (!(await leCorresponde(db, tenantId, datos.propietarioId, b))) {
    return { ok: false, error: "Ese banner no es para este cliente." };
  }
  if (datos.tipo === "compartido" && !b.compartible) {
    // EL PROMPT LO PIDE POR SU NOMBRE. Y además: un `compartido` de un
    // banner no compartible contaminaría el reto del 17b, que premia
    // justamente por compartir.
    return { ok: false, error: "Ese banner no se puede compartir." };
  }

  if (datos.tipo === "vista") {
    // UNA POR CLIENTE, BANNER Y SESIÓN. Lo impone el índice único; acá
    // se usa `ON CONFLICT DO NOTHING` para que pasar tres veces por el
    // carrusel no sea un error, solo una vista que no se suma.
    const r = await db.query(
      `INSERT INTO app_banner_eventos
         (tenant_id, banner_id, propietario_id, tipo, ubicacion, sesion_id, es_prueba)
       VALUES ($1,$2,$3,'vista',$4,$5,$6)
       ON CONFLICT (banner_id, propietario_id, sesion_id) WHERE tipo = 'vista'
         DO NOTHING`,
      [
        tenantId,
        datos.bannerId,
        datos.propietarioId,
        datos.ubicacion ?? null,
        datos.sesionId ?? null,
        datos.esPrueba === true,
      ]
    );
    return { ok: true, duplicado: (r.rowCount ?? 0) === 0 };
  }

  // ¿ES EL PRIMER CLIC DE ESTE CLIENTE EN ESTE BANNER? Se pregunta
  // ANTES de insertar, porque después ya no se puede distinguir.
  const esElPrimerClic =
    datos.tipo === "clic" &&
    datos.esPrueba !== true &&
    (
      await db.query(
        `SELECT 1 FROM app_banner_eventos
          WHERE banner_id = $1 AND propietario_id = $2 AND tipo = 'clic'
            AND NOT es_prueba LIMIT 1`,
        [datos.bannerId, datos.propietarioId]
      )
    ).rows.length === 0;

  const insertado = await db.query<{ id: string }>(
    `INSERT INTO app_banner_eventos
       (tenant_id, banner_id, propietario_id, tipo, ubicacion, sesion_id, es_prueba)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id`,
    [
      tenantId,
      datos.bannerId,
      datos.propietarioId,
      datos.tipo,
      datos.ubicacion ?? null,
      datos.sesionId ?? null,
      datos.esPrueba === true,
    ]
  );

  // Y EN LA FICHA DEL CLIENTE. El prompt (§4) pide que quien abra la
  // ficha desde la lista de «quiénes» vea ahí el evento. La línea de
  // tiempo del CRM es la que ya existe: no se inventa una segunda.
  //
  // UNA SOLA LÍNEA POR CLIENTE Y BANNER. La deduplicación de
  // `registrarInteraccion` no alcanza acá: su índice único es por
  // (tipo, tabla, origen) y NO incluye al cliente, así que si el
  // origen fuera el banner, el segundo cliente que lo tocara no
  // dejaría línea en su ficha. El origen es el PRIMER clic de este
  // cliente —una fila real, suya— y la pregunta de arriba es la que
  // garantiza que haya una sola.
  //
  // Las pruebas de «Ver como cliente» no entran: no son algo que el
  // cliente hizo.
  // EL COMPARTIDO ENTRA AL RETO (17b). Se anota en `esperando`: todavía
  // no suma, porque tocar el botón no prueba que se publicó nada.
  //
  // NO ROMPE EL EVENTO SI FALLA. El cliente compartió; que el reto no
  // haya podido anotarlo es un problema nuestro, no suyo, y perder el
  // registro del compartido sería peor.
  if (datos.tipo === "compartido" && datos.esPrueba !== true) {
    try {
      await anotarCompartido(db, tenantId, {
        propietarioId: datos.propietarioId,
        bannerId: datos.bannerId,
        hoy: await hoyEnLaClinica(db, tenantId),
        huellaCliente: datos.huellaCliente ?? null,
      });
    } catch (err) {
      console.error("[retos] no se pudo anotar el compartido:", (err as Error).message);
    }
  }

  if (esElPrimerClic) {
    await registrarInteraccion(db, {
      tenantId,
      tipo: "banner_tocado",
      propietarioId: datos.propietarioId,
      origenTabla: "app_banner_eventos",
      origenId: insertado.rows[0].id,
      resumen: `Tocó la promoción «${b.titulo}» en la app`,
    });
  }
  return { ok: true };
}

/**
 * La visita al enlace personal. La registra la redirección pública.
 *
 * `compartidorId` ES EL DUEÑO DEL ENLACE, no quien lo abre. Quien lo
 * abre es un desconocido y así tiene que seguir: de él solo queda la
 * huella anónima. Sin esta columna no se puede comprobar «un
 * compartido cuenta cuando alguien abre SU enlace», que es la regla
 * entera del 17b: se sabría que el banner recibió visitas, no de
 * cuál de los treinta clientes que lo compartieron.
 *
 * Devuelve el id del evento para que el 17b pueda guardarlo como
 * evidencia de la verificación.
 */
export async function registrarVisita(
  db: PoolClient,
  tenantId: string,
  datos: {
    bannerId: string;
    origen: string;
    visitante: string;
    compartidorId?: string | null;
  }
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO app_banner_eventos
       (tenant_id, banner_id, tipo, origen, visitante, compartidor_id)
     VALUES ($1,$2,'visita_enlace',$3,$4,$5)
     RETURNING id`,
    [tenantId, datos.bannerId, datos.origen, datos.visitante, datos.compartidorId ?? null]
  );
  return r.rows[0].id;
}

// ---------------------------------------------------------------------
// LAS MÉTRICAS
// ---------------------------------------------------------------------

export interface MetricasDeBanner {
  vistas: number;
  clientesQueVieron: number;
  clics: number;
  clientesQueTocaron: number;
  /** Clientes que tocaron ÷ clientes que vieron. `null` si nadie vio. */
  tasaDeClic: number | null;
  compartidos: number;
  visitasAlEnlace: number;
  convirtieron: number;
  montoVendido: number;
  /** `false` cuando el banner no dice qué cuenta como conversión. */
  mideConversion: boolean;
  porDia: Array<{ dia: string; vistas: number; clics: number }>;
}

/**
 * Qué cuenta como que el banner funcionó.
 *
 * LA VENTANA SE CUENTA DESDE EL CLIC DE CADA CLIENTE, no desde que el
 * banner empezó. Si fuera desde el inicio, un banner de treinta días
 * con ventana de siete contaría solo a los que tocaron la primera
 * semana, y el resto saldría como fracaso.
 *
 * Y LO VENDIDO SE CALCULA COMO EN `campanas.medir`: cuentas cobradas,
 * por su `cerrada_en`, y el importe es
 * `(cantidad × precio_unitario) − descuento` de las líneas no anuladas.
 * No hay una columna `total` en `vta_cargos`, y usar el precio sin
 * restar el descuento diría que el banner vendió más de lo que la
 * clínica cobró.
 */
async function conversion(
  db: PoolClient,
  b: Banner
): Promise<{ convirtieron: number; monto: number }> {
  if (!b.conversionServicioId) return { convirtieron: 0, monto: 0 };
  const r = await db.query<{ clientes: string; monto: string }>(
    `WITH tocaron AS (
       SELECT e.propietario_id, min(e.creado_en) AS primer_clic
         FROM app_banner_eventos e
        WHERE e.banner_id = $1 AND e.tipo = 'clic' AND NOT e.es_prueba
        GROUP BY e.propietario_id
     )
     SELECT count(DISTINCT t.propietario_id)::text AS clientes,
            COALESCE(sum((g.cantidad * g.precio_unitario) - COALESCE(g.descuento, 0)), 0)
              ::numeric(14,2)::text AS monto
       FROM tocaron t
       JOIN vta_cuentas c ON c.propietario_id = t.propietario_id AND c.estado = 'cobrada'
       JOIN vta_cargos g ON g.cuenta_id = c.id AND g.servicio_id = $2
                        AND g.anulado_en IS NULL
      WHERE c.cerrada_en >= t.primer_clic
        AND c.cerrada_en < t.primer_clic + ($3 || ' days')::interval`,
    [b.id, b.conversionServicioId, String(b.conversionDias)]
  );
  return {
    convirtieron: Number(r.rows[0]?.clientes ?? 0),
    monto: Number(r.rows[0]?.monto ?? 0),
  };
}

export async function metricas(
  db: PoolClient,
  tenantId: string,
  b: Banner
): Promise<MetricasDeBanner> {
  const r = await db.query<{
    vistas: string;
    vieron: string;
    clics: string;
    tocaron: string;
    compartidos: string;
    visitas: string;
  }>(
    // LOS DE PRUEBA NO CUENTAN, y el filtro va en el `FILTER` de cada
    // conteo y no en un `WHERE` de arriba: `visita_enlace` no tiene
    // cliente y un `WHERE propietario_id IS NOT NULL` se las comería.
    `SELECT
       count(*) FILTER (WHERE tipo = 'vista' AND NOT es_prueba)::text AS vistas,
       count(DISTINCT propietario_id) FILTER (WHERE tipo = 'vista' AND NOT es_prueba)::text AS vieron,
       count(*) FILTER (WHERE tipo = 'clic' AND NOT es_prueba)::text AS clics,
       count(DISTINCT propietario_id) FILTER (WHERE tipo = 'clic' AND NOT es_prueba)::text AS tocaron,
       count(*) FILTER (WHERE tipo = 'compartido' AND NOT es_prueba)::text AS compartidos,
       count(*) FILTER (WHERE tipo = 'visita_enlace')::text AS visitas
     FROM app_banner_eventos WHERE banner_id = $1 AND tenant_id = $2`,
    [b.id, tenantId]
  );
  const f = r.rows[0];
  const vieron = Number(f.vieron);
  const tocaron = Number(f.tocaron);

  const dias = await db.query<{ dia: string; vistas: string; clics: string }>(
    `SELECT creado_en::date::text AS dia,
            count(*) FILTER (WHERE tipo = 'vista')::text AS vistas,
            count(*) FILTER (WHERE tipo = 'clic')::text AS clics
       FROM app_banner_eventos
      WHERE banner_id = $1 AND tenant_id = $2 AND NOT es_prueba
        AND tipo IN ('vista', 'clic')
      GROUP BY 1 ORDER BY 1`,
    [b.id, tenantId]
  );

  const c = await conversion(db, b);
  return {
    vistas: Number(f.vistas),
    clientesQueVieron: vieron,
    clics: Number(f.clics),
    clientesQueTocaron: tocaron,
    // SIN VISTAS NO HAY TASA, y se devuelve `null` en vez de 0: cero
    // por ciento dice «nadie tocó» y la verdad es «nadie lo vio
    // todavía». Son dos cosas distintas y la pantalla las muestra
    // distinto.
    tasaDeClic: vieron === 0 ? null : tocaron / vieron,
    compartidos: Number(f.compartidos),
    visitasAlEnlace: Number(f.visitas),
    convirtieron: c.convirtieron,
    montoVendido: c.monto,
    mideConversion: b.conversionServicioId !== null,
    porDia: dias.rows.map((d) => ({
      dia: d.dia,
      vistas: Number(d.vistas),
      clics: Number(d.clics),
    })),
  };
}

// ---------------------------------------------------------------------
// QUIÉNES
// ---------------------------------------------------------------------

export type FiltroDeQuienes = "todos" | "sin_convertir" | "convirtieron";

export interface ClienteQueToco {
  propietarioId: string;
  nombre: string;
  primerClic: string;
  clics: number;
  abrioContenido: boolean;
  compartio: boolean;
  convirtio: boolean;
  monto: number;
}

export async function quienesTocaron(
  db: PoolClient,
  tenantId: string,
  b: Banner,
  filtro: FiltroDeQuienes = "todos"
): Promise<ClienteQueToco[]> {
  const r = await db.query<{
    propietario_id: string;
    nombre: string;
    primer_clic: string;
    clics: string;
    abrio: boolean;
    compartio: boolean;
    monto: string | null;
  }>(
    `WITH tocaron AS (
       SELECT e.propietario_id,
              min(e.creado_en) AS primer_clic,
              count(*) FILTER (WHERE e.tipo = 'clic') AS clics,
              bool_or(e.tipo = 'contenido_abierto') AS abrio,
              bool_or(e.tipo = 'compartido') AS compartio
         FROM app_banner_eventos e
        WHERE e.banner_id = $1 AND e.tenant_id = $2 AND NOT e.es_prueba
          AND e.tipo IN ('clic', 'contenido_abierto', 'compartido')
        GROUP BY e.propietario_id
       HAVING count(*) FILTER (WHERE e.tipo = 'clic') > 0
     )
     SELECT t.propietario_id, p.nombre, t.primer_clic::text, t.clics::text,
            t.abrio, t.compartio,
            (SELECT sum((g.cantidad * g.precio_unitario) - COALESCE(g.descuento, 0))
               FROM vta_cuentas c
               JOIN vta_cargos g ON g.cuenta_id = c.id AND g.anulado_en IS NULL
              WHERE c.propietario_id = t.propietario_id AND c.estado = 'cobrada'
                AND $3::uuid IS NOT NULL AND g.servicio_id = $3
                AND c.cerrada_en >= t.primer_clic
                AND c.cerrada_en < t.primer_clic + ($4 || ' days')::interval
            )::text AS monto
       FROM tocaron t
       JOIN propietarios p ON p.id = t.propietario_id
      ORDER BY t.primer_clic DESC`,
    [b.id, tenantId, b.conversionServicioId, String(b.conversionDias)]
  );

  const todos = r.rows.map((f) => ({
    propietarioId: f.propietario_id,
    nombre: f.nombre,
    primerClic: f.primer_clic,
    clics: Number(f.clics),
    abrioContenido: f.abrio === true,
    compartio: f.compartio === true,
    convirtio: f.monto !== null && Number(f.monto) > 0,
    monto: Number(f.monto ?? 0),
  }));

  if (filtro === "convirtieron") return todos.filter((c) => c.convirtio);
  if (filtro === "sin_convertir") return todos.filter((c) => !c.convirtio);
  return todos;
}
