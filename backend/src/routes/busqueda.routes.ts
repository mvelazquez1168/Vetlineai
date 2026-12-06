import { Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { soloPersonalDeLaClinica } from "../permisos";
import {
  MINIMO_RESULTADOS,
  condicionNombreParecido,
  fijarUmbralDeSimilitud,
  puntajeNombreParecido,
} from "../busquedaTolerante";
import { buscarPropietariosTolerante } from "../busquedaPropietarios";

// ---------------------------------------------------------------------
// Búsqueda global — lo que alimenta la paleta de comandos (Ctrl/Cmd+K).
//
// Tolerante a errores de tipeo y a acentos: la base está en la migración
// 090 (pg_trgm + unaccent + el envoltorio inmutable que permite
// indexarlo). Acá va la consulta.
//
// RESPETA TENANT Y PERMISOS COMO CUALQUIER OTRA RUTA: pasa por
// `withTenantClient`, así que corre sobre `tenantPool` con
// `app.tenant_id` puesto y RLS aplicada. Una clínica no puede ver
// resultados de otra ni forzando el parámetro, porque el filtro no es un
// WHERE que se pueda omitir: es la política de la tabla.
//
// Las PANTALLAS no se buscan acá. Son un catálogo fijo del frontend, no
// dependen del tenant y no tiene sentido pagar un viaje de red para
// filtrar diez strings — ver `frontend/src/lib/comandos.ts`.
// ---------------------------------------------------------------------
export const busquedaRouter = Router();

busquedaRouter.use(authenticate, withTenantClient);

busquedaRouter.use(soloPersonalDeLaClinica());

// Umbral calibrado contra casos reales (ver la migración 090): la
// ventana entre el peor positivo (Toby/Tobi = 0.429) y el mejor negativo
// (Lucas/Luna = 0.222) es donde tiene que caer. Se fija por transacción
// en vez de confiar en el default del servidor, que nadie versiona.
// El umbral vive en `busquedaTolerante.ts`: acá había una copia.

// 6 de cada tipo. La paleta muestra resultados mientras alguien tipea:
// más de eso no entra en pantalla sin scroll, y quien busca algo que no
// está en los primeros 6 necesita escribir más, no ver más.
const LIMITE_POR_TIPO = 6;

// Menos de 2 caracteres no se busca POR TEXTO: con una letra sola, la
// similitud de trigramas devuelve casi cualquier cosa y el viaje a la
// base no aporta.
//
// PERO un dígito solo SÍ se busca. Lo encontró la verificación: con el
// mínimo en 2 a secas, los expedientes del 1 al 9 eran inalcanzables
// desde la paleta — y toda clínica que recién arranca tiene exactamente
// esos. Una consulta numérica no pasa por similitud en ningún caso (va
// por igualdad exacta y por prefijo), así que no tiene el problema que
// el mínimo venía a evitar.
const MINIMO_CARACTERES_TEXTO = 2;
const SOLO_DIGITOS = /^\d+$/;

function buscaDemasiadoCorto(q: string): boolean {
  if (SOLO_DIGITOS.test(q)) return q.length < 1;
  return q.length < MINIMO_CARACTERES_TEXTO;
}

busquedaRouter.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  if (q.length === 0 || buscaDemasiadoCorto(q)) {
    return res.json({ pacientes: [], propietarios: [], consulta: q });
  }

  try {
    // Local a la transacción (tercer argumento en true), igual que
    // `app.tenant_id`: al terminar se va con ella y la conexión vuelve
    // al pool sin un umbral pegado de otra request.
    await fijarUmbralDeSimilitud(req.db!);

    // El `%` es el operador de trigramas y es el que usa el índice GIN;
    // la expresión es IDÉNTICA a la indexada. `similarity()` aparte solo
    // para ordenar: si se usara en el WHERE en vez del `%`, el índice no
    // entraría y esto haría un recorrido completo sin fallar.
    //
    // El número de expediente y el microchip van por prefijo, no por
    // similitud: en una cadena de dígitos un trigrama parecido no
    // significa "lo mismo mal tipeado".
    // LOS PACIENTES, EN DOS PASOS. El primero es indexado; el segundo
    // agrega la distancia de edición y solo corre si el primero trajo
    // casi nada. Los milisegundos medidos están en
    // `busquedaTolerante.ts`.
    //
    // El número de expediente y el microchip van por prefijo, no por
    // similitud: en una cadena de dígitos un trigrama parecido no
    // significa «lo mismo mal tipeado».
    const buscarPacientes = (conDistancia: boolean) =>
      req.db!.query(
        `SELECT p.id, p.nombre, p.numero_expediente, p.especie, p.microchip, p.estado,
                raza_visible(p.raza_id, p.raza) AS raza,
                foto_url_paciente(p.id, p.foto_clave, p.foto_actualizada_en) AS foto_url,
                prop.nombre AS propietario_nombre,
                GREATEST(
                  ${puntajeNombreParecido("p.nombre", 1)},
                  CASE WHEN p.numero_expediente::text = $1 THEN 1.0 ELSE 0 END,
                  -- EL NÚMERO VIEJO LLEVA AL EXPEDIENTE VIVO (anexo
                  -- 07-03, B1). La clínica lo tiene anotado en el carnet
                  -- de vacunas y en el papel del laboratorio; después de
                  -- unificar tiene que seguir encontrando algo, y ese
                  -- algo es el expediente que sobrevivió.
                  CASE WHEN $1 = ANY(p.numero_expediente_alias) THEN 1.0 ELSE 0 END,
                  CASE WHEN lower(p.microchip) LIKE lower($1) || '%' THEN 0.9 ELSE 0 END
                ) AS puntaje
         FROM pacientes p
         JOIN propietarios prop ON prop.id = p.propietario_id
         WHERE p.unificado_hacia_id IS NULL
           AND (${condicionNombreParecido("p.nombre", 1, q, conDistancia)}
            OR p.numero_expediente::text = $1
            OR $1 = ANY(p.numero_expediente_alias)
            OR lower(p.microchip) LIKE lower($1) || '%')
         ORDER BY puntaje DESC, p.nombre ASC
         LIMIT ${LIMITE_POR_TIPO}`,
        [q]
      );

    let pacientes = await buscarPacientes(false);
    if (pacientes.rows.length < MINIMO_RESULTADOS) {
      const ancha = await buscarPacientes(true);
      if (ancha.rows.length > pacientes.rows.length) pacientes = ancha;
    }

    // LOS CLIENTES, POR EL PUNTO ÚNICO. Acá había una CUARTA copia de la
    // búsqueda de clientes —con su propio `similarity()` y su propio
    // WHERE—, al lado de la de `busquedaPropietarios.ts`, que hace lo
    // mismo y además encuentra por el nombre de la mascota. Dos
    // buscadores de clientes que encuentran cosas distintas es el
    // defecto que este trabajo vino a cerrar, no uno a conservar.
    const propietarios = await buscarPropietariosTolerante(req.db!, q, LIMITE_POR_TIPO);

    res.json({
      pacientes: pacientes.rows,
      propietarios,
      consulta: q,
    });
  } catch (err) {
    console.error("GET /busqueda", err);
    res.status(500).json({ error: "Error al buscar." });
  }
});
