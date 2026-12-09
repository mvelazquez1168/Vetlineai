import { PoolClient } from "pg";
import { guardarSegmento } from "./segmentos";
import type { Regla } from "./segmentos";

// ---------------------------------------------------------------------
// QUÉ SE HACE CON LA LISTA DE «POR RECUPERAR» — cola C, punto 22
// ---------------------------------------------------------------------
//
// La lista ya se podía leer, buscar, paginar y anotar llamada por
// llamada. Lo que no se podía era **actuar sobre un conjunto**: elegir
// veinte, guardarlos como segmento, armarles una campaña y repartir las
// llamadas entre tres personas.
//
// ---------------------------------------------------------------------
// LA CAMPAÑA DE RECUPERACIÓN ES UNA DECISIÓN DEL ADMINISTRADOR
// ---------------------------------------------------------------------
//
// Y eso NO cambia la regla de que el recordatorio automático no le
// escribe a esta gente: escribirle a alguien por una vacuna de hace dos
// años no es un recordatorio. Son dos cosas distintas:
//
//   · el **recordatorio** sale solo, por un vencimiento reciente, y a
//     esta lista no le llega;
//   · la **campaña** la decide una persona, una vez, sabiendo a quién le
//     escribe y por qué.
//
// La campaña sigue respetando los consentimientos y las preferencias de
// contacto, porque eso no lo decide esta pantalla: lo decide
// `puedeEnviar()` en el momento del envío, y es el mismo camino para
// todas las campañas.
//
// ---------------------------------------------------------------------
// EL SEGMENTO ESTÁTICO NO NECESITÓ UNA TABLA NUEVA
// ---------------------------------------------------------------------
//
// `crm_segmentos` guarda REGLAS, y una de las reglas que ya existían es
// `en_lista` con una lista de ids. Así que «guardar estos veinte como
// segmento» es un segmento cuya regla es esa lista, y vive en la misma
// tabla, con el mismo evaluador y la misma pantalla que los demás.
//
// La diferencia entre los dos tipos, dicha con palabras:
//
//   · **estático**: estos veinte, y van a seguir siendo estos veinte el
//     mes que viene aunque alguno vuelva a la clínica;
//   · **dinámico**: los que cumplan estas condiciones, que el mes que
//     viene puede ser otra gente.
//
// Las dos sirven, y para cosas distintas: el estático para una campaña
// puntual que hay que poder auditar —«a estos les escribimos»—, y el
// dinámico para una lista de trabajo que se mantiene sola.
// ---------------------------------------------------------------------

export interface FiltrosDeRecuperacion {
  especies?: string[];
  actividadDesde?: string | null;
  actividadHasta?: string | null;
  gastoMinimo?: number | null;
  pendientesMinimo?: number | null;
}

/**
 * Guarda la selección como un segmento ESTÁTICO: estos clientes y no
 * otros.
 */
export async function segmentoDesdeSeleccion(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: { nombre: string; ids: string[] }
): Promise<string> {
  if (datos.ids.length === 0) {
    throw new Error("Un segmento sin clientes no serviría para nada: elegí al menos uno.");
  }
  const reglas: Regla = { campo: "en_lista", ids: datos.ids };
  return guardarSegmento(db, tenantId, personaId, {
    nombre: datos.nombre,
    descripcion:
      `Los ${datos.ids.length} clientes que se eligieron a mano en «Por recuperar». ` +
      `Es una lista fija: no cambia si alguno vuelve a la clínica.`,
    reglas,
  });
}

/**
 * Guarda los FILTROS como un segmento DINÁMICO: los que cumplan.
 *
 * Traduce los filtros de la pantalla a las reglas que `crm_segmentos`
 * ya sabe evaluar. Lo que NO se puede traducir se dice en vez de
 * guardarse a medias —un segmento que dice representar un filtro y
 * representa otro es peor que no tenerlo—.
 */
export async function segmentoDesdeFiltros(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: { nombre: string; filtros: FiltrosDeRecuperacion }
): Promise<{ id: string; sinTraducir: string[] }> {
  const partes: Regla[] = [];
  const sinTraducir: string[] = [];
  const f = datos.filtros;

  if (f.especies && f.especies.length > 0) {
    partes.push({ campo: "especie", valores: f.especies });
  }
  if (f.pendientesMinimo !== null && f.pendientesMinimo !== undefined) {
    // `preventivos_vencidos` cuenta lo mismo que la columna «pendientes»
    // de la lista: los preventivos cuya fecha recomendada ya pasó.
    partes.push({ campo: "preventivos_vencidos", op: "mayor", valor: f.pendientesMinimo - 1 });
  }
  if (f.actividadHasta) {
    // «No viene desde antes de X» se expresa como días sin visita, que
    // es la regla que el segmento tiene. Se calcula contra hoy porque
    // la regla es relativa y la pantalla pidió una fecha: el día que
    // alguien evalúe el segmento, «hace 400 días» sigue significando lo
    // mismo que significaba, y una fecha fija no.
    const dias = Math.max(
      0,
      Math.round((Date.parse(`${f.actividadHasta}T00:00:00Z`) - Date.now()) / -86400000)
    );
    partes.push({ campo: "dias_sin_visita", op: "mayor", valor: dias });
  }
  if (f.actividadDesde) {
    sinTraducir.push(
      "«última actividad desde» — el segmento guarda «hace más de N días», que es relativo a hoy, " +
        "y un límite inferior no se puede decir así sin que mañana signifique otra cosa"
    );
  }
  if (f.gastoMinimo !== null && f.gastoMinimo !== undefined) {
    sinTraducir.push(
      "«gastó al menos» — el segmento sabe filtrar gasto POR LÍNEA DE NEGOCIO " +
        "(`gasto_linea`), no el total; guardarlo como el gasto de una línea diría otra cosa"
    );
  }

  if (partes.length === 0) {
    throw new Error(
      "Con estos filtros no se puede armar un segmento dinámico. " +
        "Elegí los clientes y guardalos como segmento fijo."
    );
  }

  const reglas: Regla = partes.length === 1 ? partes[0] : { todas: partes };
  const id = await guardarSegmento(db, tenantId, personaId, {
    nombre: datos.nombre,
    descripcion:
      "Segmento dinámico armado desde los filtros de «Por recuperar»: " +
      "se vuelve a evaluar cada vez que se usa." +
      (sinTraducir.length > 0 ? ` NO incluye: ${sinTraducir.join("; ")}.` : ""),
    reglas,
  });
  return { id, sinTraducir };
}

export interface ResultadoAsignacion {
  asignadas: number;
  /** Los que ya tenían una llamada pendiente de otra persona. */
  yaAsignados: Array<{ propietarioId: string; responsable: string | null }>;
}

/**
 * REPARTE LAS LLAMADAS entre el equipo.
 *
 * Crea una tarea abierta por cliente, con responsable. Es el mismo
 * `crm_tareas` con `origen = 'por_recuperar'` donde ya se anota el
 * resultado de la llamada, así que la lista muestra «la tiene Ana» con
 * el mismo mecanismo con el que muestra «llamamos y no contesta».
 *
 * ---------------------------------------------------------------------
 * NO SE PISA UNA LLAMADA YA ASIGNADA
 * ---------------------------------------------------------------------
 *
 * Si el cliente ya tiene una tarea abierta de otra persona, se deja
 * como está y se devuelve en `yaAsignados`. Reasignar en silencio es
 * cómo dos personas terminan llamando al mismo número, que es
 * exactamente el defecto que esta lista vino a resolver.
 *
 * Una tarea YA CERRADA no estorba: ésa es una llamada que ya se hizo, y
 * volver a llamar es una decisión válida.
 */
export async function asignarLlamadas(
  db: PoolClient,
  tenantId: string,
  datos: { ids: string[]; responsableId: string; creadoPor: string | null; nota?: string | null }
): Promise<ResultadoAsignacion> {
  if (datos.ids.length === 0) throw new Error("No hay clientes elegidos.");

  const abiertas = await db.query<{ propietario_id: string; responsable: string | null }>(
    `SELECT t.propietario_id, per.nombre AS responsable
       FROM crm_tareas t
       LEFT JOIN personas per ON per.id = t.responsable_id
      WHERE t.tenant_id = $1
        AND t.origen = 'por_recuperar'
        AND t.cerrada_en IS NULL
        AND t.propietario_id = ANY($2::uuid[])`,
    [tenantId, datos.ids]
  );
  const yaTomados = new Set(abiertas.rows.map((r) => r.propietario_id));
  const porAsignar = datos.ids.filter((id) => !yaTomados.has(id));

  let asignadas = 0;
  for (const id of porAsignar) {
    const r = await db.query(
      // LA COLUMNA ES `detalle`, no `nota`: lo comprobe contra el
      // esquema real antes de escribirlo. Y `estado` no va: su default
      // es 'abierta', que es exactamente lo que una llamada recien
      // asignada es.
      `INSERT INTO crm_tareas
         (tenant_id, propietario_id, origen, titulo, detalle, responsable_id, creado_por)
       VALUES ($1, $2, 'por_recuperar', 'Llamar para recuperar', $3, $4, $5)`,
      [tenantId, id, datos.nota ?? null, datos.responsableId, datos.creadoPor]
    );
    asignadas += r.rowCount ?? 0;
  }

  return {
    asignadas,
    yaAsignados: abiertas.rows.map((r) => ({
      propietarioId: r.propietario_id,
      responsable: r.responsable,
    })),
  };
}
