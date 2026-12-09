import { PoolClient } from "pg";
import {
  MINIMO_RESULTADOS,
  PESO_DE_LA_MASCOTA,
  condicionIdentificacionPorDigitos,
  condicionTelefonoPorDigitos,
  condicionNombreParecido,
  fijarUmbralDeSimilitud,
  puntajeNombreParecido,
} from "./busquedaTolerante";

// ---------------------------------------------------------------------
// PUNTO ÚNICO de la búsqueda tolerante de clientes (`propietarios`).
//
// Nació dentro de `busqueda.routes.ts` (la búsqueda global del
// encabezado). Sale a su propio módulo cuando la pantalla de emisión
// del facturador necesitó exactamente la misma búsqueda para elegir al
// receptor: copiar la consulta habría dejado dos lugares donde ajustar
// el umbral, los campos por los que se busca y el orden de los
// resultados, y nada fallaría el día que divergieran.
//
// Cómo funciona, y por qué así:
//
//   * El `%` es el operador de trigramas de pg_trgm y es el que usa el
//     índice GIN de la migración 090. La expresión del WHERE es
//     IDÉNTICA a la indexada; `similarity()` aparece aparte solo para
//     ordenar. Si se usara `similarity()` en el WHERE, el índice no
//     entraría y esto haría un recorrido completo de la tabla sin
//     fallar — que es la peor clase de defecto.
//
//   * El teléfono y el número de identificación van POR PREFIJO, no por
//     similitud. En una cadena de dígitos, un trigrama parecido no
//     significa "lo mismo mal tipeado": significa otro número.
// ---------------------------------------------------------------------

// EL UMBRAL Y EL CRITERIO DE PARECIDO VIVEN EN `busquedaTolerante.ts`.
// Acá había una copia del 0.3, y otra en `busqueda.routes.ts`: dos
// lugares donde ajustar lo mismo, y nada fallaba el día que divergieran.
// Ahora los dos lo importan, y la condición de nombre también.

export interface PropietarioEncontrado {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  numero_identificacion: string | null;
  tipo_identificacion_id: string | null;
  tipo_identificacion_etiqueta: string | null;
  /** El código del catálogo de la clínica. Para CR coincide con la Nota 4 de Hacienda. */
  tipo_identificacion_codigo: string | null;
  cantidad_pacientes: number;
  /**
   * El nombre de la mascota que hizo coincidir, cuando se buscó por
   * mascota. `null` cuando la coincidencia fue por el cliente.
   *
   * La pantalla lo muestra —«dueña de Nube»— porque sin eso una
   * búsqueda por mascota devuelve una lista de nombres de personas que
   * no se parecen en nada a lo que se escribió, y parece un error.
   */
  paciente_coincide: string | null;
  puntaje: number;
}

/**
 * Busca clientes por nombre (tolerante a errores de tipeo), teléfono,
 * número de identificación o NOMBRE DE SU MASCOTA.
 *
 * Por la mascota desde el 2026-12-01: en una clínica el cliente se
 * nombra por su animal —«la dueña de Nube»— mucho más seguido que por
 * su apellido, y quien atiende el mostrador tiene el nombre del animal
 * en la boca del dueño. Se agregó acá, en la única función de búsqueda
 * de clientes, y no en la pantalla que lo necesitaba: así lo gana todo
 * el sistema y no hay dos buscadores que encuentran cosas distintas.
 *
 * `db` tiene que ser el cliente de una transacción con `app.tenant_id`
 * ya seteado: el umbral se fija como configuración LOCAL a esa
 * transacción (tercer argumento `true`), igual que `app.tenant_id`, así
 * la conexión vuelve al pool sin un umbral pegado de otra request.
 */
export async function buscarPropietariosTolerante(
  db: PoolClient,
  q: string,
  limite = 10
): Promise<PropietarioEncontrado[]> {
  const texto = q.trim();
  if (texto === "") return [];

  await fijarUmbralDeSimilitud(db);

  // DOS PASOS. El primero es el indexado y resuelve casi todo; el
  // segundo agrega la distancia de edición y recorre la tabla, y solo se
  // paga cuando el primero no encontró casi nada. El porqué, con los
  // milisegundos medidos, está en `busquedaTolerante.ts`.
  const primero = await consultar(db, texto, limite, false);
  if (primero.length >= MINIMO_RESULTADOS) return primero;
  const segundo = await consultar(db, texto, limite, true);
  return segundo.length > primero.length ? segundo : primero;
}

async function consultar(
  db: PoolClient,
  texto: string,
  limite: number,
  conDistancia: boolean
): Promise<PropietarioEncontrado[]> {
  const r = await db.query<PropietarioEncontrado>(
    `SELECT pr.id, pr.nombre, pr.telefono, pr.email, pr.numero_identificacion,
            pr.tipo_identificacion_id,
            ti.etiqueta AS tipo_identificacion_etiqueta,
            ti.codigo AS tipo_identificacion_codigo,
            (SELECT count(*) FROM pacientes pa WHERE pa.propietario_id = pr.id)::int
              AS cantidad_pacientes,
            -- LA MASCOTA QUE COINCIDIÓ, si fue por ahí. Se elige la de
            -- mejor parecido, no la primera: un cliente con cuatro
            -- animales tiene que mostrar el que se buscó.
            (SELECT pa.nombre FROM pacientes pa
              WHERE pa.propietario_id = pr.id
                AND ${condicionNombreParecido("pa.nombre", 1, texto, conDistancia)}
              ORDER BY ${puntajeNombreParecido("pa.nombre", 1)} DESC
              LIMIT 1) AS paciente_coincide,
            GREATEST(
              ${puntajeNombreParecido("pr.nombre", 1)},
              CASE WHEN ${condicionTelefonoPorDigitos("pr.telefono", 1)} THEN 0.9 ELSE 0 END,
              CASE WHEN ${condicionIdentificacionPorDigitos("pr.numero_identificacion", 1)}
                   THEN 0.9 ELSE 0 END,
              -- LA MASCOTA PESA MENOS QUE EL CLIENTE, a propósito: quien
              -- escribe «Mora» y hay una clienta Mora y un perro Mora
              -- está buscando a la clienta. El perro aparece debajo, no
              -- en lugar de ella.
              --
              -- EL PESO VIVE EN busquedaTolerante.ts y no acá: el 0.95
              -- que tenía escrito a mano empataba con el 0.95 de un
              -- cliente cuyo nombre empieza con lo buscado, y el
              -- desempate era alfabético. El porqué, con el caso medido,
              -- está en el comentario de PESO_DE_LA_MASCOTA.
              COALESCE((SELECT max(${puntajeNombreParecido("pa.nombre", 1)}) * ${PESO_DE_LA_MASCOTA}
                          FROM pacientes pa WHERE pa.propietario_id = pr.id), 0)
            ) AS puntaje
       FROM propietarios pr
       LEFT JOIN tipos_identificacion ti ON ti.id = pr.tipo_identificacion_id
      -- EL ABSORBIDO NO SE BUSCA (anexo 07-03, B1). La ficha sigue en la
      -- base porque el historial del CRM y los comprobantes emitidos la
      -- referencian, pero para la clínica ya no existe: aparecer en el
      -- buscador sería volver a crear el duplicado que se acaba de
      -- resolver.
      WHERE pr.unificado_hacia_id IS NULL
        AND (${condicionNombreParecido("pr.nombre", 1, texto, conDistancia)}
         OR ${condicionTelefonoPorDigitos("pr.telefono", 1)}
         OR ${condicionIdentificacionPorDigitos("pr.numero_identificacion", 1)}
         OR EXISTS (SELECT 1 FROM pacientes pa
                     WHERE pa.propietario_id = pr.id
                       AND ${condicionNombreParecido("pa.nombre", 1, texto, conDistancia)}))
      ORDER BY puntaje DESC, pr.nombre ASC
      LIMIT $2`,
    [texto, limite]
  );
  return r.rows;
}
