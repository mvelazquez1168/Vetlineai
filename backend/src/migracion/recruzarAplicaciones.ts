import { PoolClient } from "pg";
import { hoyEnLaClinica } from "../fecha";
import { clasificarItem, normalizarItem, vencimientoDe } from "./etapa2";
import { claveDeOrigen, normalizarNombre } from "./lectores";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// VOLVER A CRUZAR LAS APLICACIONES, DESDE LA BASE
//
// ---------------------------------------------------------------------
// POR QUÉ DESDE LA BASE Y NO DESDE LOS ARCHIVOS
// ---------------------------------------------------------------------
//
// El cruce original vive en `etapa2Ventas.ts` y lee las planillas de
// Digital Vet. Esas planillas **se borraron del servidor** al terminar
// la carga, como pedía la aprobación, así que repetir el cruce con el
// guion original significaría volver a subir datos personales a
// producción.
//
// No hace falta: las 48 851 líneas de venta **están en la base** —son
// `vta_cargos` de cuentas con `origen_sistema`— con su fecha, su
// descripción y su cliente. Todo lo que el cruce necesita está
// adentro, así que esto trabaja sobre lo que ya se cargó.
//
// Y tiene una ventaja sobre repetir la carga: no escribe ninguna venta,
// ningún cliente y ninguna cuenta. Lo único que puede crear son
// preventivos que faltan, y lo hace con la misma clave de origen que
// usó la carga, así que no duplica nada de lo que ya está.
//
// ---------------------------------------------------------------------
// LA CASCADA, DE LA MÁS SEGURA A LA MENOS SEGURA
// ---------------------------------------------------------------------
//
// Cada regla se prueba en orden y la primera que deja UNA sola mascota
// gana. El informe dice cuántas resolvió cada una, que es lo que
// permite discutir si alguna es demasiado floja:
//
//   1. **Única mascota del cliente.** Si el cliente tiene una sola, no
//      hay nada que decidir.
//   2. **Única mascota de la especie de la vacuna.** Una vacuna felina
//      no se le pone a un perro.
//   3. **Consulta el mismo día o en los 3 días previos.** Si en esa
//      ventana hubo consulta de una sola de sus mascotas, la aplicación
//      es de esa visita.
//   4. **El nombre de la mascota en el texto.** En la descripción de la
//      línea de venta o en la nota de la consulta de esos días.
//   5. **La serie previa.** Si esa misma vacuna ya se le había puesto a
//      una sola de sus mascotas, la de ahora es la siguiente de esa
//      serie.
//
// LO QUE NO SE RESUELVE QUEDA EN LA COLA, de lo más reciente a lo más
// antiguo: una vacuna de hace seis años no cambia ninguna decisión de
// mañana, y una de hace dos meses sí.
// ---------------------------------------------------------------------

export type Regla =
  | "unica_mascota"
  | "unica_de_la_especie"
  | "consulta_cercana"
  | "nombre_en_el_texto"
  | "serie_previa";

export const REGLAS_EN_ORDEN: Regla[] = [
  "unica_mascota",
  "unica_de_la_especie",
  "consulta_cercana",
  "nombre_en_el_texto",
  "serie_previa",
];

export const ETIQUETA_REGLA: Record<Regla, string> = {
  unica_mascota: "el cliente tiene una sola mascota",
  unica_de_la_especie: "una sola mascota de la especie de la vacuna",
  consulta_cercana: "consulta de esa mascota el mismo día o 3 días antes",
  nombre_en_el_texto: "el nombre de la mascota en la venta o en la consulta",
  serie_previa: "la serie previa de esa vacuna en una sola mascota",
};

export interface DiagnosticoAplicaciones {
  /** Desde cuándo se miró. */
  desde: string;
  total: number;
  yaAsignadas: number;
  porAsignarConMascotas: number;
  deClientesSinMascota: number;
  /** Cuántas resolvió cada regla, en el orden en que se probaron. */
  porRegla: Record<Regla, number>;
  /** Las que siguen sin resolverse. */
  sinResolver: number;
  /** Clientes sin ninguna mascota que tienen aplicaciones en la ventana. */
  clientesSinMascota: number;
}

interface Aplicacion {
  cargoId: string;
  /**
   * El número de documento del sistema anterior.
   *
   * ES LO QUE ARMA LA CLAVE DE ORIGEN, y tiene que ser EXACTAMENTE la
   * misma que usó la carga del 21b: `claveDeOrigen(documento || fecha,
   * ítem normalizado, i)`. Si no coincide, el `ON CONFLICT` no engancha
   * y cada corrida crearía otra vez los mismos preventivos.
   *
   * No es teórico: el primer ensayo contra producción dijo «ya estaban
   * asignadas: 0» con 683 preventivos ya cargados en esa ventana. Yo
   * estaba usando el id del cargo, que la carga no conocía. Aplicarlo
   * así habría duplicado 508 aplicaciones.
   */
  documento: string;
  fecha: string;
  descripcion: string;
  propietarioId: string | null;
  tipo: "vacunacion" | "desparasitacion";
  subtipo: "interna" | "externa" | undefined;
  aplicaciones: number;
}

interface Mascota {
  id: string;
  nombre: string;
  especie: string;
}

/** ¿De qué especie es esta vacuna, si el nombre lo dice? */
function especieDeLaVacuna(descripcion: string): string | null {
  const t = descripcion.toLowerCase();
  if (/\b(felin|gato|gatos|trivalente felina|leucemia felina)\b/.test(t)) return "felino";
  if (/\b(canin|perro|perros|s[eé]xtuple|quintuple|qu[ií]ntuple|tos de las perreras)\b/.test(t)) {
    return "canino";
  }
  return null;
}

/** Las líneas de venta importadas que son una aplicación. */
async function aplicacionesImportadas(
  db: PoolClient,
  tenantId: string,
  desde: string
): Promise<Aplicacion[]> {
  const r = await db.query<{
    id: string;
    fecha: string;
    descripcion: string;
    propietario_id: string | null;
    documento: string;
  }>(
    `SELECT g.id, to_char(COALESCE(c.cerrada_en, c.abierta_en), 'YYYY-MM-DD') AS fecha,
            COALESCE(g.descripcion, '') AS descripcion, c.propietario_id,
            COALESCE(c.origen_id, '') AS documento
       FROM vta_cargos g
       JOIN vta_cuentas c ON c.id = g.cuenta_id
      WHERE c.tenant_id = $1 AND c.origen_sistema IS NOT NULL
        AND COALESCE(c.cerrada_en, c.abierta_en) >= $2::date
      ORDER BY COALESCE(c.cerrada_en, c.abierta_en) DESC`,
    [tenantId, desde]
  );

  const salida: Aplicacion[] = [];
  for (const f of r.rows) {
    const regla = clasificarItem(normalizarItem(f.descripcion));
    if (!regla || (regla.tipo !== "vacunacion" && regla.tipo !== "desparasitacion")) continue;
    salida.push({
      cargoId: f.id,
      documento: f.documento,
      fecha: f.fecha,
      descripcion: f.descripcion,
      propietarioId: f.propietario_id,
      tipo: regla.tipo,
      subtipo: regla.subtipo,
      aplicaciones: regla.aplicaciones ?? 1,
    });
  }
  return salida;
}

/**
 * El cruce en cascada. Devuelve qué mascota le tocó a cada aplicación y
 * por qué regla, o `null` si ninguna la resolvió.
 */
export async function recruzar(
  db: PoolClient,
  tenantId: string,
  opciones: { meses?: number; aplicar?: boolean; hoy?: string } = {}
): Promise<DiagnosticoAplicaciones> {
  const meses = opciones.meses ?? 18;
  const hoy = opciones.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - meses);
  const desde = d.toISOString().slice(0, 10);

  const apps = await aplicacionesImportadas(db, tenantId, desde);

  // Las mascotas de cada cliente.
  const mascotas = await db.query<{
    id: string;
    propietario_id: string;
    nombre: string;
    especie: string;
  }>(
    `SELECT id, propietario_id, nombre, COALESCE(especie, '') AS especie
       FROM pacientes WHERE tenant_id = $1 AND propietario_id IS NOT NULL`,
    [tenantId]
  );
  const porDueno = new Map<string, Mascota[]>();
  for (const m of mascotas.rows) {
    porDueno.set(m.propietario_id, [
      ...(porDueno.get(m.propietario_id) ?? []),
      { id: m.id, nombre: m.nombre, especie: m.especie },
    ]);
  }

  // Las consultas importadas, por paciente y fecha.
  const consultas = await db.query<{
    paciente_id: string;
    fecha: string;
    texto: string;
  }>(
    `SELECT a.paciente_id, to_char(a.creado_en, 'YYYY-MM-DD') AS fecha,
            COALESCE(a.nota_medica, '') || ' ' || COALESCE(a.motivo_consulta, '') AS texto
       FROM atenciones a
      WHERE a.tenant_id = $1 AND a.paciente_id IS NOT NULL
        AND a.creado_en >= ($2::date - interval '5 days')`,
    [tenantId, desde]
  );
  const consultaPorPaciente = new Map<string, Array<{ fecha: string; texto: string }>>();
  for (const c of consultas.rows) {
    consultaPorPaciente.set(c.paciente_id, [
      ...(consultaPorPaciente.get(c.paciente_id) ?? []),
      { fecha: c.fecha, texto: c.texto },
    ]);
  }

  // Lo ya aplicado, para la regla de la serie previa.
  const previos = await db.query<{ paciente_id: string; etiqueta: string }>(
    `SELECT paciente_id,
            lower(COALESCE(vacuna, producto_desparasitacion, '')) AS etiqueta
       FROM cuidados_preventivos
      WHERE tenant_id = $1 AND paciente_id IS NOT NULL`,
    [tenantId]
  );
  const seriePorPaciente = new Map<string, Set<string>>();
  for (const p of previos.rows) {
    if (!p.etiqueta) continue;
    const s = seriePorPaciente.get(p.paciente_id) ?? new Set<string>();
    s.add(p.etiqueta);
    seriePorPaciente.set(p.paciente_id, s);
  }

  const porRegla: Record<Regla, number> = {
    unica_mascota: 0,
    unica_de_la_especie: 0,
    consulta_cercana: 0,
    nombre_en_el_texto: 0,
    serie_previa: 0,
  };
  let yaAsignadas = 0;
  let sinResolver = 0;
  let deClientesSinMascota = 0;
  const clientesSinMascota = new Set<string>();

  // ¿Esta aplicación ya está cargada? La clave es la de la carga.
  const yaCargadas = await db.query<{ origen_id: string }>(
    `SELECT origen_id FROM cuidados_preventivos
      WHERE tenant_id = $1 AND origen_sistema IS NOT NULL AND origen_id IS NOT NULL`,
    [tenantId]
  );
  const claves = new Set(yaCargadas.rows.map((x) => x.origen_id));

  for (const a of apps) {
    const suyas = a.propietarioId ? porDueno.get(a.propietarioId) ?? [] : [];

    // ¿Ya está cargada? Entonces no hay nada que cruzar.
    const clave0 = claveDeOrigen(a.documento || a.fecha, normalizarItem(a.descripcion), 0);
    if (claves.has(clave0)) {
      yaAsignadas += 1;
      continue;
    }

    if (suyas.length === 0) {
      deClientesSinMascota += 1;
      if (a.propietarioId) clientesSinMascota.add(a.propietarioId);
      continue;
    }

    const elegida = elegirMascota(a, suyas, consultaPorPaciente, seriePorPaciente);
    if (!elegida) {
      sinResolver += 1;
      continue;
    }
    porRegla[elegida.regla] += 1;

    if (!opciones.aplicar) continue;

    for (let i = 0; i < a.aplicaciones; i += 1) {
      const origenId = claveDeOrigen(a.documento || a.fecha, normalizarItem(a.descripcion), i);
      if (claves.has(origenId)) continue;
      claves.add(origenId);
      const proxima = vencimientoDe(a.tipo, a.subtipo, a.fecha);
      const r = await db.query<{ id: string }>(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, producto_desparasitacion, subtipo_desparasitacion, historico,
            origen_sistema, origen_id, importado_en, origen_dato, confianza, creado_en)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true,'digital_vet',$9,now(),'venta',$10,
                 $4::date::timestamptz)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          tenantId,
          elegida.mascota.id,
          // EL TIPO ES EL DE LA TABLA: su CHECK admite 'vacunacion' y
          // 'desparasitacion', no 'vacuna'. Es el mismo valor que
          // escribe la carga del 21b.
          a.tipo,
          a.fecha,
          proxima,
          a.tipo === "vacunacion" ? a.descripcion.slice(0, 120) : null,
          a.tipo === "desparasitacion" ? a.descripcion.slice(0, 120) : null,
          a.tipo === "desparasitacion" ? a.subtipo ?? null : null,
          origenId,
          // LA CONFIANZA ES LA DE LA TABLA ('confirmada' o 'probable'),
          // y acá es PROBABLE a propósito: estas no venían asignadas,
          // las dedujo la cascada. La regla que la resolvió queda
          // escrita en la nota del evento, que es donde alguien la va
          // a leer.
          "probable",
        ]
      );
      const nuevo = r.rows[0]?.id;
      if (!nuevo) continue;
      // EL EVENTO, por el mismo punto que usa la interfaz: sin él, la
      // fila está y la pestaña del paciente dice «nada registrado».
      await registrarInteraccion(db, {
        tenantId,
        tipo: a.tipo === "vacunacion" ? "vacuna_aplicada" : "desparasitacion",
        pacienteId: elegida.mascota.id,
        ocurridoEn: a.fecha,
        origenTabla: "cuidados_preventivos",
        origenId: nuevo,
        resumen: a.descripcion.slice(0, 120),
        personaId: null,
        nota: `Importado del sistema anterior · ${ETIQUETA_REGLA[elegida.regla]}.`,
      });
    }
  }

  return {
    desde,
    total: apps.length,
    yaAsignadas,
    porAsignarConMascotas:
      apps.length - yaAsignadas - deClientesSinMascota,
    deClientesSinMascota,
    porRegla,
    sinResolver,
    clientesSinMascota: clientesSinMascota.size,
  };
}

/** La cascada, en orden. La primera regla que deja UNA gana. */
function elegirMascota(
  a: Aplicacion,
  suyas: Mascota[],
  consultaPorPaciente: Map<string, Array<{ fecha: string; texto: string }>>,
  seriePorPaciente: Map<string, Set<string>>
): { mascota: Mascota; regla: Regla } | null {
  // 1. UNA SOLA MASCOTA.
  if (suyas.length === 1) return { mascota: suyas[0], regla: "unica_mascota" };

  // 2. UNA SOLA DE LA ESPECIE DE LA VACUNA.
  const especie = especieDeLaVacuna(a.descripcion);
  if (especie) {
    const deEsa = suyas.filter((m) => normalizarNombre(m.especie) === especie);
    if (deEsa.length === 1) return { mascota: deEsa[0], regla: "unica_de_la_especie" };
  }

  // 3. CONSULTA EL MISMO DÍA O EN LOS 3 DÍAS PREVIOS.
  const ventana = diasPrevios(a.fecha, 3);
  const conConsulta = suyas.filter((m) =>
    (consultaPorPaciente.get(m.id) ?? []).some((c) => ventana.includes(c.fecha))
  );
  if (conConsulta.length === 1) return { mascota: conConsulta[0], regla: "consulta_cercana" };

  // 4. EL NOMBRE DE LA MASCOTA EN EL TEXTO.
  //
  // Se exige que el nombre tenga al menos tres letras: «No» o «Ki»
  // aparecen dentro de cualquier palabra y asignarían al azar.
  const enTexto = suyas.filter((m) => {
    const n = normalizarNombre(m.nombre);
    if (n.length < 3) return false;
    const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`, "i");
    if (re.test(normalizarNombre(a.descripcion))) return true;
    return (consultaPorPaciente.get(m.id) ?? []).some(
      (c) => ventana.includes(c.fecha) && re.test(normalizarNombre(c.texto))
    );
  });
  if (enTexto.length === 1) return { mascota: enTexto[0], regla: "nombre_en_el_texto" };

  // 5. LA SERIE PREVIA DE ESA MISMA VACUNA.
  const etiqueta = a.descripcion.toLowerCase().slice(0, 120);
  const conSerie = suyas.filter((m) => {
    const s = seriePorPaciente.get(m.id);
    if (!s) return false;
    for (const previa of s) {
      if (previa && (previa.includes(etiqueta) || etiqueta.includes(previa))) return true;
    }
    return false;
  });
  if (conSerie.length === 1) return { mascota: conSerie[0], regla: "serie_previa" };

  return null;
}

function diasPrevios(fecha: string, cuantos: number): string[] {
  const salida: string[] = [];
  for (let i = 0; i <= cuantos; i += 1) {
    const d = new Date(`${fecha}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    salida.push(d.toISOString().slice(0, 10));
  }
  return salida;
}
