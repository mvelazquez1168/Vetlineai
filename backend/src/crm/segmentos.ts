import { PoolClient } from "pg";
import { sqlNivelDeRiesgo } from "./indicadores";
import { EDAD_EFECTIVA_SQL } from "../edadPaciente";
// LA MISMA VENTANA DE VISITA QUE LOS RECORDATORIOS, no una propia: si el
// segmento dijera «vino en 12 meses» con otro criterio que el envío,
// Fiorela vería en la campaña clientes a los que el recordatorio no
// escribe, y al revés.
import { VINO_EN_LOS_ULTIMOS_12_MESES } from "../recordatorios/revisionPreventivos";

// ---------------------------------------------------------------------
// SEGMENTOS DINÁMICOS — prompt 14, §2.
//
// UN SEGMENTO ES UNA REGLA, NUNCA UNA LISTA. «Perros senior sin chequeo
// en 12 meses» tiene que significar lo mismo dentro de seis meses, con
// otros perros. Lo que se guarda es el árbol de condiciones; la lista se
// evalúa cada vez que alguien pregunta.
//
// Lo que SÍ se congela es la foto de a quién se le mandó una campaña, y
// eso vive en `crm_campana_destinatarios`. Las dos cosas hacen falta: la
// regla para volver a usarla, la foto para poder medir.
//
// ---------------------------------------------------------------------
// UNA SOLA DEFINICIÓN, PARA TODO
// ---------------------------------------------------------------------
//
// El mismo segmento alimenta las campañas, los filtros guardados, los
// dashboards y —cuando llegue— el agente del 16b. Por eso el motor
// compila a SQL y devuelve ids de cliente: si cada consumidor filtrara
// por su cuenta, «clientes de grooming sin alimento» daría cuatro
// números distintos.
//
// ---------------------------------------------------------------------
// EL CLIENTE ES EL CANÓNICO
// ---------------------------------------------------------------------
//
// `propietarios.unificado_hacia_id` encadena los duplicados fusionados
// (anexo B1), y acá se resuelve la cadena entera igual que en el 13. Sin
// esto, un cliente unificado aparecería dos veces en el segmento y
// recibiría el mensaje dos veces — que es justo lo que la unificación
// vino a evitar.
// ---------------------------------------------------------------------

/** Una condición simple. El `campo` decide qué más lleva. */
export type Condicion =
  /** Especie de alguna de sus mascotas. */
  | { campo: "especie"; valores: string[] }
  /** Raza, por coincidencia parcial sin acentos. */
  | { campo: "raza"; valores: string[] }
  /** Etapa de vida de alguna mascota: cachorro, adulto, senior. */
  | { campo: "etapa_vida"; valores: Array<"cachorro" | "adulto" | "senior"> }
  /** Días desde la última visita. */
  | { campo: "dias_sin_visita"; op: "mayor" | "menor"; valor: number }
  /** Cuántas visitas tuvo en total. */
  | { campo: "visitas"; op: "mayor" | "menor"; valor: number }
  /** Gasto acumulado en una línea de negocio. */
  | { campo: "gasto_linea"; linea: string; op: "mayor" | "menor"; valor: number }
  /** Usa o no usa una línea. Es la lista del 13, como regla. */
  | { campo: "usa_linea"; linea: string; op: "si" | "no" }
  /** Tiene preventivos vencidos. */
  | { campo: "preventivos_vencidos"; op: "mayor"; valor: number }
  /**
   * LIMPIEZA DENTAL, en tres grupos — pedido de Miguel del 16/12.
   *
   * Es la base de una campaña con descuento que Fiorela va a armar, así
   * que va como CONDICIÓN DEL MOTOR y no como una consulta suelta: un
   * segmento guardado es lo que una campaña puede tomar como público, y
   * una lista aparte no lo es.
   *
   *   · `toca`         — la última limpieza fue hace más de 11 meses.
   *                      Once y no doce: el aviso sale 15 días antes del
   *                      vencimiento, así que a los once meses ya es
   *                      momento de ofrecerla.
   *   · `sin_asignar`  — el cliente compró una limpieza que todavía no
   *                      está en ninguna mascota (la cola de 78 y los 18
   *                      sin mascota activa).
   *   · `nunca`        — perros y gatos de 3 años o más, activos, sin
   *                      ninguna limpieza registrada y con visita en los
   *                      últimos 12 meses.
   */
  | { campo: "limpieza_dental"; grupo: "toca" | "sin_asignar" | "nunca" }
  /**
   * NINGUNA DE SUS MASCOTAS SE VACUNO EN LOS ULTIMOS N MESES.
   *
   * Es distinto de `preventivos_vencidos`, y la diferencia es la que
   * hace falta: ese campo cuenta lo que YA VENCIO segun la fecha
   * recomendada, y no ve al paciente que nunca tuvo una vacuna
   * registrada --no tiene nada que vencer-- ni al que tiene la fecha
   * recomendada en blanco.
   *
   * Esta mira hacia atras: «quien no vacuna desde hace un ano», que es
   * la pregunta de una campana de recuperacion.
   *
   * SOLO CLIENTES CON AL MENOS UNA MASCOTA ACTIVA. Sin eso, un cliente
   * sin mascotas cumple siempre --nunca vacuno nada-- y la campana le
   * escribiria a gente que no tiene a quien llevar.
   */
  | { campo: "sin_vacunas_desde"; meses: number }
  /** Consintió (o no) una finalidad. */
  | { campo: "consentimiento"; finalidad: "salud" | "promociones"; op: "si" | "no" }
  /** Canal preferido declarado. */
  | { campo: "canal_preferido"; valores: Array<"whatsapp" | "correo"> }
  /** Cómo nos conoció. */
  | { campo: "fuente_referencia"; valores: string[] }
  /** Tiene saldo pendiente. */
  | { campo: "saldo"; op: "mayor" | "menor"; valor: number }
  /**
   * Una lista concreta de clientes.
   *
   * La agregó el 16b: cuando un diagnóstico devuelve «estos 48 clientes
   * no vuelven», esa lista tiene que poder convertirse en un segmento
   * para que la campaña del 14 la use sin inventar un camino nuevo.
   *
   * ES LA ÚNICA REGLA QUE NO SE PUEDE RECALCULAR: las demás describen una
   * condición y se vuelven a resolver cada vez; ésta es una foto. Por eso
   * el segmento que la usa se llama con la fecha en el nombre, y por eso
   * los ids pasan igual que todo lo demás, como parámetro.
   */
  | { campo: "en_lista"; ids: string[] }
  /**
   * Cuándo entró a la clínica. Las dos puntas son opcionales.
   *
   * Lo agregaron los filtros del fichero de clientes (ajustes del
   * 2026-11-30, §5) y no una campaña, pero vive acá por la razón de
   * siempre: si el fichero filtrara por su cuenta, «clientes que
   * entraron este año» daría un número en el fichero y otro en la
   * campaña armada sobre lo mismo.
   */
  | { campo: "fecha_ingreso"; desde?: string | null; hasta?: string | null }
  /** Cuántas mascotas vivas tiene. */
  | { campo: "cantidad_mascotas"; op: "mayor" | "menor" | "igual"; valor: number }
  /**
   * Nivel de riesgo de abandono — EL INDICADOR DEL 14, no otro.
   *
   * La cuenta no se repite acá: sale de `sqlNivelDeRiesgo` en
   * `indicadores.ts`, que es la misma que usa la ficha del cliente y la
   * bandeja del día.
   */
  | { campo: "riesgo_abandono"; niveles: Array<"alto" | "medio" | "bajo" | "sin_historial"> }
  /**
   * Texto libre sobre los datos de contacto.
   *
   * Es la búsqueda que el fichero de clientes ya tenía. Entró al motor
   * para que «lo que estoy viendo» y «el segmento que guardo» sean la
   * MISMA regla: antes el texto se aplicaba afuera y un segmento
   * guardado desde la pantalla perdía la búsqueda sin avisar.
   */
  | { campo: "texto"; valor: string }
  /**
   * El avance en un reto de Comparte y gana (17b, §5c).
   *
   * UNA SOLA CONDICIÓN CON SEIS ESTADOS, y no seis campos: los seis
   * segmentos que el prompt pide miran lo mismo —el progreso de un
   * cliente en un período— desde ángulos distintos. Seis campos
   * habrían sido seis consultas casi iguales y seis lugares donde
   * arreglar el día que cambie cómo se cuenta un compartido.
   *
   * `retoId` opcional: sin él, cualquier reto vigente.
   */
  | {
      campo: "reto";
      estado:
        | "cerca_de_la_meta"
        | "pocos_premios"
        | "cierra_pronto"
        | "se_detuvo"
        | "sin_avance"
        | "sin_verificar";
      retoId?: string | null;
      /** El umbral: faltan N, quedan M premios, D días, X días quieto. */
      valor?: number;
    };

/** Un grupo: todas (Y) o alguna (O). Se pueden anidar. */
export type Regla =
  | { todas: Regla[] }
  | { alguna: Regla[] }
  | { no: Regla }
  | Condicion;

export interface ResultadoSegmento {
  /** Los ids canónicos que cumplen. */
  clientes: string[];
  /** Cuántos cumplen. */
  total: number;
}

/**
 * LA RESOLUCIÓN DEL CLIENTE CANÓNICO.
 *
 * Es la misma CTE del 13, con el mismo arreglo: se filtra por el
 * TERMINAL de la cadena —el único que no apunta a nadie— y no por
 * `max(destino)`, que era no determinista con una fusión encadenada.
 */
const CANONICO = `
  WITH RECURSIVE canonico(id, destino) AS (
    SELECT p.id, COALESCE(p.unificado_hacia_id, p.id)
      FROM propietarios p WHERE p.tenant_id = $1
    UNION
    SELECT c.id, COALESCE(p.unificado_hacia_id, p.id)
      FROM canonico c
      JOIN propietarios p ON p.id = c.destino
     WHERE p.unificado_hacia_id IS NOT NULL
  ),
  final AS (
    SELECT c.id, c.destino
      FROM canonico c
      JOIN propietarios terminal ON terminal.id = c.destino
     WHERE terminal.unificado_hacia_id IS NULL
  ),
  -- El universo: los clientes SOBREVIVIENTES. Un absorbido no es un
  -- cliente, es un alias.
  base AS (
    SELECT p.id
      FROM propietarios p
     WHERE p.tenant_id = $1 AND p.unificado_hacia_id IS NULL
  )
`;

/**
 * El compilador. Devuelve el `WHERE` y los parámetros.
 *
 * LOS PARÁMETROS VAN SIEMPRE SEPARADOS DEL SQL, incluso los números:
 * las reglas las escribe un usuario en una pantalla, y una regla con un
 * texto pegado al SQL sería una inyección con forma de filtro.
 *
 * `$1` es el tenant y está reservado; los de la regla empiezan en `$2`.
 */
function compilar(
  regla: Regla,
  args: unknown[]
): string {
  const p = (valor: unknown) => {
    args.push(valor);
    return `$${args.length}`;
  };

  if ("todas" in regla) {
    if (regla.todas.length === 0) return "true";
    return `(${regla.todas.map((r) => compilar(r, args)).join(" AND ")})`;
  }
  if ("alguna" in regla) {
    if (regla.alguna.length === 0) return "true";
    return `(${regla.alguna.map((r) => compilar(r, args)).join(" OR ")})`;
  }
  if ("no" in regla) {
    return `(NOT ${compilar(regla.no, args)})`;
  }

  // Las mascotas de un cliente: SIEMPRE excluyendo las de baja. Un
  // segmento que incluya la mascota fallecida de alguien es un mensaje
  // que no se puede mandar, y el prompt lo pone como exclusión que
  // «nunca genera oportunidad ni mensaje».
  const MASCOTAS_VIVAS = `
    SELECT 1 FROM pacientes pa
     WHERE pa.propietario_id = base.id
       AND pa.tenant_id = $1
       AND COALESCE(pa.estado, 'activo') = 'activo'`;

  switch (regla.campo) {
    case "especie":
      return `EXISTS (${MASCOTAS_VIVAS} AND pa.especie = ANY(${p(regla.valores)}))`;

    case "raza":
      // Coincidencia parcial sin acentos: el usuario escribe «labrador»
      // y la ficha dice «Labrador Retriever».
      // LA RAZA SALE DEL CATÁLOGO (revisión del 2026-11-30, §4).
      //
      // DEFECTO REAL: esta regla miraba `pa.raza` —la columna de texto
      // vieja—, que desde que el alta usa el catálogo llega vacía. Un
      // segmento «labradores» devolvía CERO clientes y parecía que la
      // clínica no tuviera ninguno. El `COALESCE` con la subconsulta al
      // catálogo mantiene las fichas viejas, que todavía tienen texto.
      return `EXISTS (${MASCOTAS_VIVAS} AND EXISTS (
                SELECT 1 FROM unnest(${p(regla.valores)}::text[]) AS buscada
                 WHERE inmutable_unaccent(lower(
                         COALESCE((SELECT rz.nombre FROM razas rz WHERE rz.id = pa.raza_id), pa.raza)
                       )) LIKE '%' || inmutable_unaccent(lower(buscada)) || '%'
              ))`;

    case "etapa_vida":
      // LA ETAPA SALE DE LA EDAD, y la edad de `fecha_nacimiento` o de
      // `edad_anios`. Los cortes son los del expediente: hasta 1 año
      // cachorro, de 1 a 7 adulto, de 7 en adelante senior. Sin edad
      // cargada, la mascota NO entra: no se adivina.
      return `EXISTS (${MASCOTAS_VIVAS} AND (
                CASE
                  WHEN pa.fecha_nacimiento IS NOT NULL
                    THEN CASE
                      WHEN pa.fecha_nacimiento > CURRENT_DATE - interval '1 year' THEN 'cachorro'
                      WHEN pa.fecha_nacimiento > CURRENT_DATE - interval '7 years' THEN 'adulto'
                      ELSE 'senior' END
                  WHEN pa.edad_anios IS NOT NULL
                    THEN CASE
                      WHEN pa.edad_anios < 1 THEN 'cachorro'
                      WHEN pa.edad_anios < 7 THEN 'adulto'
                      ELSE 'senior' END
                  ELSE NULL
                END
              ) = ANY(${p(regla.valores)}))`;

    case "dias_sin_visita": {
      // La última visita: la atención cerrada más reciente de cualquiera
      // de sus mascotas. Es la misma definición que usa la ficha del
      // cliente del 12.
      const ultima = `(
        SELECT max(a.cerrada_en)::date
          FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
         WHERE pa.propietario_id = base.id AND a.tenant_id = $1 AND a.estado = 'cerrada'
      )`;
      // SIN VISITAS NO CUMPLE «más de N días», y sí cumple «menos de N»
      // solo si se interpreta que nunca vino… que no es lo que nadie
      // quiere decir. Así que sin visitas queda afuera de las dos, y la
      // regla `visitas` existe para preguntarlo explícitamente.
      return regla.op === "mayor"
        ? `(${ultima} IS NOT NULL AND ${ultima} < CURRENT_DATE - (${p(regla.valor)}::int || ' days')::interval)`
        : `(${ultima} IS NOT NULL AND ${ultima} >= CURRENT_DATE - (${p(regla.valor)}::int || ' days')::interval)`;
    }

    case "visitas": {
      const cuenta = `(
        SELECT count(*) FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
         WHERE pa.propietario_id = base.id AND a.tenant_id = $1 AND a.estado = 'cerrada'
      )`;
      return `${cuenta} ${regla.op === "mayor" ? ">" : "<"} ${p(regla.valor)}`;
    }

    case "gasto_linea": {
      // De `analisis_uso_linea`, que es la base del 13: ya tiene el
      // cliente canónico resuelto y el monto sin IVA. Recalcularlo desde
      // `vta_cargos` sería un segundo «cuánto gastó este cliente en
      // grooming».
      const gasto = `(
        SELECT COALESCE(sum(u.monto), 0) FROM analisis_uso_linea u
         WHERE u.tenant_id = $1 AND u.cliente_id = base.id AND u.linea = ${p(regla.linea)}
      )`;
      return `${gasto} ${regla.op === "mayor" ? ">" : "<"} ${p(regla.valor)}`;
    }

    case "usa_linea": {
      const usa = `EXISTS (
        SELECT 1 FROM analisis_uso_linea u
         WHERE u.tenant_id = $1 AND u.cliente_id = base.id AND u.linea = ${p(regla.linea)}
      )`;
      return regla.op === "si" ? usa : `NOT ${usa}`;
    }

    case "preventivos_vencidos": {
      // POR LA DEFINICIÓN ÚNICA (`preventivos_vigentes`, migración 234):
      // la última de cada serie, de pacientes activos. La regla estaba
      // acá escrita a mano y agrupaba las desparasitaciones por marca.
      const vencidos = `(
        SELECT count(*) FROM preventivos_vigentes cp
          JOIN pacientes pa ON pa.id = cp.paciente_id
         WHERE cp.tenant_id = $1 AND pa.propietario_id = base.id
           AND cp.fecha_proxima_recomendada IS NOT NULL
           AND cp.fecha_proxima_recomendada < CURRENT_DATE
      )`;
      return `${vencidos} > ${p(regla.valor)}`;
    }

    case "limpieza_dental": {
      if (regla.grupo === "toca") {
        // POR LA DEFINICIÓN ÚNICA: `preventivos_vigentes` ya deja la
        // última de cada serie y solo de pacientes activos.
        return `EXISTS (
          SELECT 1 FROM preventivos_vigentes cp
            JOIN pacientes pa ON pa.id = cp.paciente_id
           WHERE cp.tenant_id = $1 AND pa.propietario_id = base.id
             AND cp.tipo = 'limpieza_dental'
             AND cp.fecha_aplicacion < CURRENT_DATE - interval '11 months'
        )`;
      }
      if (regla.grupo === "sin_asignar") {
        // EL CLIENTE COMPRÓ UNA Y NO ESTÁ EN NINGUNA MASCOTA. Se lee de
        // los cargos y de `mig_items_aplicacion`, que es donde se decide
        // qué ítem es una limpieza: el mismo lugar que usa la asignación.
        return `(
          EXISTS (
            SELECT 1 FROM vta_cargos cg
              JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
             WHERE cg.tenant_id = $1 AND cg.anulado_en IS NULL
               AND cu.estado <> 'anulada' AND cu.propietario_id = base.id
               AND EXISTS (SELECT 1 FROM mig_items_aplicacion mi
                            WHERE mi.tenant_id = $1 AND mi.item_origen = cg.descripcion
                              AND mi.tipo = 'limpieza_dental')
          )
          AND NOT EXISTS (
            SELECT 1 FROM cuidados_preventivos cp
              JOIN pacientes pa ON pa.id = cp.paciente_id
             WHERE cp.tenant_id = $1 AND pa.propietario_id = base.id
               AND cp.tipo = 'limpieza_dental'
          )
        )`;
      }
      // «nunca»: tiene al menos una mascota que CALIFICA, no que el
      // cliente califique. Un cliente con un cachorro y un perro de seis
      // años entra por el de seis.
      return `EXISTS (
        SELECT 1 FROM pacientes pa
         WHERE pa.tenant_id = $1 AND pa.propietario_id = base.id
           AND pa.estado = 'activo'
           AND lower(pa.especie) IN ('canino','felino','perro','gato')
           AND ${EDAD_EFECTIVA_SQL} >= 3
           AND NOT EXISTS (SELECT 1 FROM cuidados_preventivos cp
                            WHERE cp.paciente_id = pa.id AND cp.tipo = 'limpieza_dental')
           AND ${VINO_EN_LOS_ULTIMOS_12_MESES}
      )`;
    }

    case "sin_vacunas_desde": {
      // DESDE `preventivos_vigentes` y no desde `cuidados_preventivos`:
      // es la definicion unica (migracion 234) y de paso descarta las
      // aplicaciones de pacientes dados de baja.
      //
      // La ventana se cuenta hacia atras desde el dia de la clinica. El
      // parametro va separado del SQL como todos: la regla la escribe
      // alguien en una pantalla.
      const meses = p(String(regla.meses));
      return `(
        EXISTS (
          SELECT 1 FROM pacientes pa
           WHERE pa.tenant_id = $1 AND pa.propietario_id = base.id
             AND pa.estado = 'activo'
        )
        AND NOT EXISTS (
          SELECT 1 FROM preventivos_vigentes cp
            JOIN pacientes pa ON pa.id = cp.paciente_id
           WHERE cp.tenant_id = $1 AND pa.propietario_id = base.id
             AND cp.tipo = 'vacunacion'
             AND cp.fecha_aplicacion > CURRENT_DATE - (${meses} || ' months')::interval
        )
      )`;
    }

    case "consentimiento": {
      const tiene = `EXISTS (
        SELECT 1 FROM crm_consentimientos c
         WHERE c.tenant_id = $1 AND c.propietario_id = base.id
           AND c.finalidad = ${p(regla.finalidad)} AND c.otorgado
      )`;
      return regla.op === "si" ? tiene : `NOT ${tiene}`;
    }

    case "canal_preferido":
      return `EXISTS (
        SELECT 1 FROM crm_preferencias_contacto pc
         WHERE pc.propietario_id = base.id AND pc.canal_preferido = ANY(${p(regla.valores)})
      )`;

    case "fuente_referencia":
      return `EXISTS (
        SELECT 1 FROM propietarios pp
          JOIN crm_fuentes_referencia fr ON fr.id = pp.fuente_referencia_id
         WHERE pp.id = base.id AND fr.clave = ANY(${p(regla.valores)})
      )`;

    case "en_lista":
      // Una lista vacía no es «todos»: es «ninguno». Sin este `false`
      // explícito, `= ANY('{}')` daría falso igual, pero el día que
      // alguien «optimice» el ANY esto se convertiría en un segmento de
      // toda la clínica.
      return regla.ids.length === 0 ? "false" : `base.id = ANY(${p(regla.ids)}::uuid[])`;

    case "fecha_ingreso": {
      const partes: string[] = [];
      if (regla.desde) partes.push(`p_ing.creado_en >= ${p(regla.desde)}::date`);
      // HASTA INCLUYE EL DÍA: `creado_en` es un instante, y «hasta el
      // 30» con un `<=` a medianoche deja afuera a todo el que entró
      // ese día. Es el error que hace que un rango de un solo día
      // devuelva cero.
      if (regla.hasta)
        partes.push(`p_ing.creado_en < (${p(regla.hasta)}::date + interval '1 day')`);
      if (partes.length === 0) return "true";
      return `EXISTS (SELECT 1 FROM propietarios p_ing
                       WHERE p_ing.id = base.id AND ${partes.join(" AND ")})`;
    }

    case "cantidad_mascotas": {
      const cuantas = `(
        SELECT count(*)::int FROM pacientes pa
         WHERE pa.propietario_id = base.id AND pa.tenant_id = $1
           AND COALESCE(pa.estado, 'activo') = 'activo'
      )`;
      const op = regla.op === "mayor" ? ">" : regla.op === "menor" ? "<" : "=";
      return `${cuantas} ${op} ${p(regla.valor)}`;
    }

    case "riesgo_abandono":
      if (regla.niveles.length === 0) return "true";
      return `${sqlNivelDeRiesgo("$1", "base.id")} = ANY(${p(regla.niveles)}::text[])`;

    case "texto": {
      const t = regla.valor.trim();
      if (t.length === 0) return "true";
      // Sin acentos, como la búsqueda tolerante del resto del sistema:
      // quien escribe «Nunez» tiene que encontrar a «Núñez».
      const v = p(t);
      return `EXISTS (
        SELECT 1 FROM propietarios p_txt
         WHERE p_txt.id = base.id
           AND (inmutable_unaccent(lower(p_txt.nombre)) LIKE '%' || inmutable_unaccent(lower(${v})) || '%'
             OR p_txt.telefono ILIKE '%' || ${v} || '%'
             OR p_txt.email ILIKE '%' || ${v} || '%'
             OR p_txt.numero_identificacion ILIKE '%' || ${v} || '%')
      )`;
    }

    case "saldo": {
      // El saldo de la cuenta corriente: lo cobrado menos lo pagado. Se
      // lee de las cuentas abiertas con cargos sin cobrar.
      const saldo = `(
        SELECT COALESCE(sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)), 0)
          FROM vta_cuentas cu JOIN vta_cargos c ON c.cuenta_id = cu.id
         WHERE cu.tenant_id = $1 AND cu.propietario_id = base.id
           AND cu.estado <> 'cobrada' AND c.anulado_en IS NULL
      )`;
      return `${saldo} ${regla.op === "mayor" ? ">" : "<"} ${p(regla.valor)}`;
    }

    case "reto": {
      // EL PROGRESO SE CUENTA ACÁ Y NO SE LLAMA A `retos.ts`: un segmento
      // es UNA consulta, y tiene que poder evaluarse para tres mil
      // clientes de una vez. Lo que se comparte con el motor del reto son
      // las tablas y las reglas, no el código.
      const reto = regla.retoId ? p(regla.retoId) : null;
      const deEseReto = reto ? `AND r.id = ${reto}::uuid` : "";

      // El período vigente de cada reto, con el mismo criterio que
      // `inicioDelPeriodo`: semana desde el lunes, mes y trimestre
      // naturales.
      const PERIODO = `
        CASE r.periodo
          WHEN 'semanal' THEN date_trunc('week',    current_date)::date
          WHEN 'mensual' THEN date_trunc('month',   current_date)::date
          ELSE                date_trunc('quarter', current_date)::date
        END`;

      const VIGENTES = `
        FROM app_retos r
        WHERE r.tenant_id = $1 AND r.activo
          AND r.desde <= current_date
          AND (r.hasta IS NULL OR r.hasta >= current_date)
          ${deEseReto}`;

      const VERIFICADOS = `(
        SELECT count(*) FROM app_compartidos c
         WHERE c.tenant_id = $1 AND c.reto_id = r.id
           AND c.propietario_id = base.id
           AND c.periodo_inicio = ${PERIODO} AND c.estado = 'verificado')`;

      const GANO = `EXISTS (
        SELECT 1 FROM app_premios pr
         WHERE pr.tenant_id = $1 AND pr.reto_id = r.id
           AND pr.propietario_id = base.id AND pr.periodo_inicio = ${PERIODO})`;

      const CUPO = `(
        SELECT r.cupo_periodo - count(*) FROM app_premios pr
         WHERE pr.tenant_id = $1 AND pr.reto_id = r.id
           AND pr.periodo_inicio = ${PERIODO})`;

      const CIERRE = `(
        CASE r.periodo
          WHEN 'semanal' THEN ${PERIODO} + interval '7 days'
          WHEN 'mensual' THEN ${PERIODO} + interval '1 month'
          ELSE                ${PERIODO} + interval '3 months'
        END)::date`;

      switch (regla.estado) {
        case "cerca_de_la_meta": {
          const n = p(regla.valor ?? 3);
          return `EXISTS (SELECT 1 ${VIGENTES}
            AND ${VERIFICADOS} > 0
            AND r.meta - ${VERIFICADOS} BETWEEN 1 AND ${n}
            AND NOT ${GANO})`;
        }
        case "pocos_premios": {
          const m = p(regla.valor ?? 5);
          return `EXISTS (SELECT 1 ${VIGENTES}
            AND r.cupo_periodo IS NOT NULL AND ${CUPO} BETWEEN 1 AND ${m}
            AND ${VERIFICADOS} > 0 AND ${VERIFICADOS} < r.meta
            AND NOT ${GANO})`;
        }
        case "cierra_pronto": {
          const d = p(regla.valor ?? 5);
          return `EXISTS (SELECT 1 ${VIGENTES}
            AND ${CIERRE} - current_date <= ${d}
            AND ${VERIFICADOS} > 0 AND NOT ${GANO})`;
        }
        case "se_detuvo": {
          const x = p(regla.valor ?? 10);
          return `EXISTS (SELECT 1 ${VIGENTES}
            AND ${VERIFICADOS} > 0 AND NOT ${GANO}
            AND NOT EXISTS (
              SELECT 1 FROM app_compartidos c2
               WHERE c2.tenant_id = $1 AND c2.reto_id = r.id
                 AND c2.propietario_id = base.id
                 AND c2.estado = 'verificado'
                 AND c2.verificado_en > now() - (${x} || ' days')::interval))`;
        }
        case "sin_avance":
          // PARTICIPA Y NO HIZO NADA. «Participa» es tener la app: sin
          // una sesión nunca abrió nada, y eso no es haberse detenido,
          // es no haberse enterado.
          return `EXISTS (SELECT 1 ${VIGENTES} AND ${VERIFICADOS} = 0)
            AND EXISTS (SELECT 1 FROM app_cli_sesiones se
                         WHERE se.tenant_id = $1 AND se.propietario_id = base.id)`;
        case "sin_verificar":
          // Compartió y sus enlaces no recibieron ninguna visita.
          return `EXISTS (
            SELECT 1 FROM app_compartidos c
             WHERE c.tenant_id = $1 AND c.propietario_id = base.id
               AND c.estado = 'esperando'
               ${regla.retoId ? `AND c.reto_id = ${reto}::uuid` : ""})`;
      }
      return "true";
    }
  }
}

/**
 * EL PREDICADO COMPILADO, para que otra pantalla arme su propio SELECT.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ SE EXPONE ESTO Y NO SOLO `listar()`
 * ---------------------------------------------------------------------
 *
 * El fichero de clientes (ajustes del 2026-11-30, §5) muestra otras
 * columnas que la pantalla de segmentos —la identificación, por
 * ejemplo— y además pagina. Si para reusar el motor tuviera que
 * conformarse con las columnas de `listar()`, el camino cómodo sería
 * escribir su propio `WHERE`, y ahí nacería la segunda definición de
 * «clientes en riesgo alto».
 *
 * Lo que se comparte es la CONDICIÓN; la proyección es de cada pantalla.
 * `cte` ya trae el universo `base` con el cliente canónico resuelto, así
 * que el llamador escribe `FROM base JOIN propietarios …`.
 *
 * `$1` es el tenant y viene puesto en `args`.
 */
export interface PredicadoSegmento {
  /** El `WITH …` que define `base`. Va al principio de la consulta. */
  cte: string;
  /** La condición, para el `WHERE`. */
  donde: string;
  /** Los parámetros, con el tenant ya en `$1`. */
  args: unknown[];
}

export function predicado(tenantId: string, regla: Regla): PredicadoSegmento {
  const args: unknown[] = [tenantId];
  const donde = compilar(regla, args);
  return { cte: CANONICO, donde, args };
}

/**
 * Evalúa un segmento y devuelve los clientes que cumplen.
 *
 * `limite` acota la lista para la pantalla; `total` es el conteo real
 * sin acotar, porque «340 clientes, mostrando 50» es distinto de «50».
 */
export async function evaluar(
  db: PoolClient,
  tenantId: string,
  regla: Regla,
  limite?: number
): Promise<ResultadoSegmento> {
  const args: unknown[] = [tenantId];
  const donde = compilar(regla, args);

  const total = await db.query<{ n: number }>(
    `${CANONICO} SELECT count(*)::int AS n FROM base WHERE ${donde}`,
    args
  );

  const lista = await db.query<{ id: string }>(
    `${CANONICO} SELECT base.id FROM base WHERE ${donde}
      ORDER BY base.id ${limite ? `LIMIT ${Math.max(1, Math.min(5000, limite))}` : ""}`,
    args
  );

  return { clientes: lista.rows.map((f) => f.id), total: total.rows[0].n };
}

export interface FilaSegmento {
  propietarioId: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  mascotas: number;
  ultimaVisita: string | null;
  gastoTotal: number;
}

/**
 * La lista con los datos que la pantalla muestra.
 *
 * PAGINADA Y BUSCABLE desde el hallazgo 7: la pantalla mostraba «los 100
 * de mayor gasto» de un segmento de 248 clientes y **no había forma de
 * ver el resto**. Un segmento que no se puede recorrer entero no sirve
 * para repartir llamadas, que es para lo que se abre.
 *
 * `texto` filtra por nombre, teléfono o correo. No usa el motor de
 * reglas —que tiene una condición `texto`— a propósito: esto es la
 * búsqueda DENTRO de lo que ya estoy viendo, no una regla del segmento.
 * Guardar el segmento no se lleva este filtro.
 */
export async function listar(
  db: PoolClient,
  tenantId: string,
  regla: Regla,
  limite = 200,
  opciones: { pagina?: number; texto?: string } = {}
): Promise<{ filas: FilaSegmento[]; total: number; pagina: number; porPagina: number }> {
  const args: unknown[] = [tenantId];
  const donde = compilar(regla, args);
  const porPagina = Math.max(1, Math.min(5000, limite));
  const pagina = Math.max(1, Math.floor(opciones.pagina ?? 1));
  const texto = (opciones.texto ?? "").trim();
  args.push(texto);
  const paramTexto = args.length;
  const r = await db.query<{
    id: string;
    nombre: string;
    telefono: string | null;
    email: string | null;
    mascotas: number;
    ultima: string | null;
    gasto: string;
    total: string;
  }>(
    `${CANONICO}
     SELECT p.id, p.nombre, p.telefono, p.email,
            (SELECT count(*)::int FROM pacientes pa
              WHERE pa.propietario_id = p.id AND COALESCE(pa.estado,'activo') = 'activo') AS mascotas,
            (SELECT max(a.cerrada_en)::date::text FROM atenciones a
               JOIN pacientes pa ON pa.id = a.paciente_id
              WHERE pa.propietario_id = p.id AND a.estado = 'cerrada') AS ultima,
            (SELECT COALESCE(sum(u.monto), 0)::numeric(14,2)::text FROM analisis_uso_linea u
              WHERE u.tenant_id = $1 AND u.cliente_id = p.id) AS gasto,
            -- EL TOTAL VIAJA CON LA PÁGINA, por el mismo motivo que en
            -- «Por recuperar»: contar aparte obligaría a repetir la
            -- regla compilada en una segunda consulta.
            count(*) OVER ()::text AS total
       FROM base JOIN propietarios p ON p.id = base.id
      WHERE ${donde}
        AND ($${paramTexto} = ''
             OR inmutable_unaccent(lower(p.nombre))
                LIKE '%' || inmutable_unaccent(lower($${paramTexto})) || '%'
             OR COALESCE(p.telefono, '') LIKE '%' || $${paramTexto} || '%'
             OR lower(COALESCE(p.email, '')) LIKE '%' || lower($${paramTexto}) || '%')
      ORDER BY (SELECT COALESCE(sum(u.monto), 0) FROM analisis_uso_linea u
                 WHERE u.tenant_id = $1 AND u.cliente_id = p.id) DESC, p.nombre
      LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
    args
  );
  return {
    filas: r.rows.map((f) => ({
      propietarioId: f.id,
      nombre: f.nombre,
      telefono: f.telefono,
      email: f.email,
      mascotas: f.mascotas,
      ultimaVisita: f.ultima,
      gastoTotal: Number(f.gasto),
    })),
    total: Number(r.rows[0]?.total ?? 0),
    pagina,
    porPagina,
  };
}

// ---------------------------------------------------------------------
// LOS SEGMENTOS GUARDADOS
// ---------------------------------------------------------------------

export interface Segmento {
  id: string;
  nombre: string;
  descripcion: string | null;
  reglas: Regla;
  deFabrica: boolean;
  creadoEn: string;
}

export async function segmentosDe(db: PoolClient, tenantId: string): Promise<Segmento[]> {
  const r = await db.query<{
    id: string;
    nombre: string;
    descripcion: string | null;
    reglas: Regla;
    de_fabrica: boolean;
    creado_en: Date;
  }>(
    `SELECT id, nombre, descripcion, reglas, de_fabrica, creado_en
       FROM crm_segmentos WHERE tenant_id = $1 ORDER BY de_fabrica DESC, nombre`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    descripcion: f.descripcion,
    reglas: f.reglas,
    deFabrica: f.de_fabrica,
    creadoEn: f.creado_en.toISOString(),
  }));
}

export async function guardarSegmento(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: { id?: string | null; nombre: string; descripcion?: string | null; reglas: Regla }
): Promise<string> {
  const nombre = datos.nombre.trim();
  if (nombre.length < 3) throw new Error("El segmento necesita un nombre de al menos 3 letras.");
  // Se valida compilando: una regla con un campo que no existe tiene que
  // fallar ACÁ, al guardar, y no la primera vez que alguien arma una
  // campaña sobre ella.
  compilar(datos.reglas, [tenantId]);

  if (datos.id) {
    // AL EDITAR, DEJA DE SER DE FÁBRICA. Si la clínica cambió «12 meses»
    // por «18», el segmento es suyo: mantenerlo marcado como de fábrica
    // haría creer que es el que el sistema recomienda.
    const r = await db.query<{ id: string }>(
      `UPDATE crm_segmentos
          SET nombre = $3, descripcion = $4, reglas = $5::jsonb,
              de_fabrica = false, actualizado_en = now()
        WHERE id = $2 AND tenant_id = $1 RETURNING id`,
      [tenantId, datos.id, nombre, datos.descripcion ?? null, JSON.stringify(datos.reglas)]
    );
    if (r.rows.length === 0) throw new Error("Ese segmento no existe en esta clínica.");
    return datos.id;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO crm_segmentos (tenant_id, nombre, descripcion, reglas, creado_por)
     VALUES ($1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (tenant_id, nombre) DO UPDATE
       SET descripcion = $3, reglas = $4::jsonb, de_fabrica = false, actualizado_en = now()
     RETURNING id`,
    [tenantId, nombre, datos.descripcion ?? null, JSON.stringify(datos.reglas), personaId]
  );
  return r.rows[0].id;
}

export async function borrarSegmento(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<void> {
  const r = await db.query(`DELETE FROM crm_segmentos WHERE id = $1 AND tenant_id = $2`, [
    id,
    tenantId,
  ]);
  if (r.rowCount === 0) throw new Error("Ese segmento no existe en esta clínica.");
}

// ---------------------------------------------------------------------
// LOS CUATRO SUGERIDOS DE FÁBRICA (§2)
// ---------------------------------------------------------------------

/**
 * Los sugeridos del prompt, con su regla escrita.
 *
 * Se siembran por clínica y no como filas de plataforma, por una razón:
 * son EDITABLES. Un segmento de plataforma que la clínica quiere ajustar
 * obligaría a copiarlo primero, y el mecanismo de copia al primer
 * cambio ya existe para catálogos — pero un segmento no es un catálogo:
 * no hay nada que heredar después de la primera vez.
 */
export const SUGERIDOS: Array<{ nombre: string; descripcion: string; reglas: Regla }> = [
  {
    nombre: "Perros senior sin chequeo en 12 meses",
    descripcion:
      "Perros de siete años o más cuyo dueño no trae a nadie hace un año. Es el grupo donde un chequeo encuentra algo.",
    reglas: {
      todas: [
        { campo: "especie", valores: ["Canino", "Perro"] },
        { campo: "etapa_vida", valores: ["senior"] },
        { campo: "dias_sin_visita", op: "mayor", valor: 365 },
      ],
    },
  },
  {
    nombre: "Gatos con vacuna vencida",
    descripcion: "Gatos con al menos un preventivo vencido.",
    reglas: {
      todas: [
        { campo: "especie", valores: ["Felino", "Gato"] },
        { campo: "preventivos_vencidos", op: "mayor", valor: 0 },
      ],
    },
  },
  {
    nombre: "Clientes de grooming sin compra de alimento",
    descripcion:
      "Usan grooming y nunca compraron en la tienda. Es la lista de afinidad del módulo de análisis, como segmento.",
    reglas: {
      todas: [
        { campo: "usa_linea", linea: "grooming", op: "si" },
        { campo: "usa_linea", linea: "pet_shop", op: "no" },
      ],
    },
  },
  {
    nombre: "Clientes que se espaciaron",
    descripcion:
      "Sin visita en nueve meses, con al menos tres visitas antes: venían seguido y dejaron de venir.",
    reglas: {
      todas: [
        { campo: "dias_sin_visita", op: "mayor", valor: 270 },
        { campo: "visitas", op: "mayor", valor: 2 },
      ],
    },
  },
];

export async function sembrarSugeridos(
  db: PoolClient,
  tenantId: string
): Promise<number> {
  let n = 0;
  for (const s of SUGERIDOS) {
    const r = await db.query(
      `INSERT INTO crm_segmentos (tenant_id, nombre, descripcion, reglas, de_fabrica)
       VALUES ($1, $2, $3, $4::jsonb, true)
       ON CONFLICT (tenant_id, nombre) DO NOTHING`,
      [tenantId, s.nombre, s.descripcion, JSON.stringify(s.reglas)]
    );
    n += r.rowCount ?? 0;
  }
  return n;
}

// =====================================================================
// EL SEGMENTO «LIMPIEZA DENTAL», FILA POR MASCOTA — Miguel, 16/12
// =====================================================================
//
// POR QUÉ HAY UNA FUNCIÓN APARTE Y NO ALCANZA CON `listar()`. El motor de
// segmentos devuelve CLIENTES: una fila por dueño, con su teléfono y su
// gasto. Es lo correcto para repartir llamadas y es lo que una campaña
// necesita como público.
//
// Pero lo que Miguel pidió ver antes de decidir el descuento es otra
// cosa: «cliente, mascota, especie, edad, fecha de la última limpieza,
// última visita, correo y teléfono, y si ya recibe un recordatorio
// mañana». Eso es una fila POR MASCOTA, y la mascota no existe en
// `FilaSegmento`.
//
// Así que la condición del motor y esto son las dos mitades de lo mismo:
// **la condición decide quién entra** —y es la que la campaña va a usar—
// y **esto muestra por qué entró**. Comparten criterio porque los tres
// grupos se definen una sola vez, acá.
// =====================================================================

export type GrupoLimpieza = "toca" | "sin_asignar" | "nunca";

export const GRUPOS_DE_LIMPIEZA: Array<{
  grupo: GrupoLimpieza;
  etiqueta: string;
  descripcion: string;
}> = [
  {
    grupo: "toca",
    etiqueta: "A · Toca limpieza",
    descripcion: "Mascotas cuya última limpieza fue hace más de 11 meses.",
  },
  {
    grupo: "sin_asignar",
    etiqueta: "B · Limpieza sin asignar",
    descripcion:
      "Clientes que compraron una limpieza que todavía no está en ninguna mascota: " +
      "los de la cola por asignar y los que no tienen mascota activa.",
  },
  {
    grupo: "nunca",
    etiqueta: "C · Nunca se hizo limpieza",
    descripcion:
      "Perros y gatos de 3 años o más, activos, sin ninguna limpieza registrada " +
      "y con alguna visita en los últimos 12 meses.",
  },
];

export interface FilaLimpieza {
  grupo: GrupoLimpieza;
  etiqueta: string;
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  /** NULL en el grupo B: la limpieza no tiene mascota todavía. */
  pacienteId: string | null;
  mascota: string | null;
  especie: string | null;
  /** Años con un decimal, por `EDAD_EFECTIVA_SQL`. */
  edad: number | null;
  ultimaLimpieza: string | null;
  ultimaVisita: string | null;
  /** Si mañana le sale un recordatorio de limpieza por el automático. */
  recibeAvisoManana: boolean;
}

/** La última visita de la mascota. Espera el alias `pa`. */
const ULTIMA_VISITA_SQL = `(
  SELECT max(a.creado_en)::date::text FROM atenciones a WHERE a.paciente_id = pa.id
)`;

/**
 * QUÉ MASCOTAS TIENEN DE VERDAD UN AVISO DE LIMPIEZA MAÑANA.
 *
 * SE LE PREGUNTA A LA COLA REAL, no a la ventana de fechas. La primera
 * versión de esto era una condición SQL —«su próxima cae dentro de los
 * 15 días»— y **mentía**: decía 63 cuando la cola de mañana tenía 1. La
 * ventana es solo el primero de seis filtros; después vienen la visita en
 * 12 meses, el atraso que no pasa de un año, la revisión de la clínica,
 * el contacto y el antirrepetido de 30 días.
 *
 * Una columna que dice «sí recibe aviso» cuando no lo recibe hace que
 * Fiorela saque de la campaña justo a quien había que llamar. Así que acá
 * se llama a `colaDeResumenes`, que es la misma función que el trabajo de
 * las 10:00 va a correr, y se usa su resultado.
 */
async function pacientesConAvisoManana(
  db: PoolClient,
  tenantId: string
): Promise<Set<string>> {
  // El import va adentro para no crear un ciclo: `resumenPreventivos`
  // importa de `revisionPreventivos`, y este módulo también.
  const { colaDeResumenes } = await import("../recordatorios/resumenPreventivos");
  const hoy = await db.query<{ d: string }>(
    `SELECT (now() AT TIME ZONE COALESCE(
        (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'
     ))::date + 1 AS d`,
    [tenantId]
  );
  const manana = new Date(hoy.rows[0].d).toISOString().slice(0, 10);
  const cola = await colaDeResumenes(db, tenantId, { hoy: manana });
  const ids = new Set<string>();
  for (const d of cola) {
    for (const m of d.mascotas) {
      if (m.pendientes.some((p) => p.tipo === "limpieza_dental")) ids.add(m.pacienteId);
    }
  }
  return ids;
}

/** Las filas de los tres grupos, listas para la pantalla y para el Excel. */
export async function filasDeLimpiezaDental(
  db: PoolClient,
  tenantId: string,
  grupos: GrupoLimpieza[] = ["toca", "sin_asignar", "nunca"]
): Promise<FilaLimpieza[]> {
  const filas: FilaLimpieza[] = [];
  const etiquetaDe = (g: GrupoLimpieza) =>
    GRUPOS_DE_LIMPIEZA.find((x) => x.grupo === g)!.etiqueta;
  const conAviso = await pacientesConAvisoManana(db, tenantId);

  if (grupos.includes("toca")) {
    const r = await db.query(
      `SELECT pr.id AS propietario_id, pr.nombre AS cliente, pr.email, pr.telefono,
              pa.id AS paciente_id, pa.nombre AS mascota, pa.especie,
              ${EDAD_EFECTIVA_SQL} AS edad,
              cp.fecha_aplicacion::text AS ultima_limpieza,
              ${ULTIMA_VISITA_SQL} AS ultima_visita,
              false AS aviso
         FROM preventivos_vigentes cp
         JOIN pacientes pa ON pa.id = cp.paciente_id
         JOIN propietarios pr ON pr.id = pa.propietario_id
        WHERE cp.tenant_id = $1 AND cp.tipo = 'limpieza_dental'
          AND cp.fecha_aplicacion < CURRENT_DATE - interval '11 months'
        ORDER BY cp.fecha_aplicacion`,
      [tenantId]
    );
    for (const f of r.rows) {
      filas.push(aFilaDeLimpieza("toca", etiquetaDe("toca"), f, conAviso));
    }
  }

  if (grupos.includes("sin_asignar")) {
    // SIN MASCOTA: la fila es del CLIENTE y `mascota` queda vacía. Es el
    // dato real —no se sabe de quién es la limpieza— y rellenarlo con la
    // primera mascota sería inventar justo lo que la cola existe para
    // preguntar.
    const r = await db.query(
      `SELECT pr.id AS propietario_id, pr.nombre AS cliente, pr.email, pr.telefono,
              NULL::uuid AS paciente_id, NULL::varchar AS mascota, NULL::varchar AS especie,
              NULL::numeric AS edad,
              max(COALESCE(cu.cerrada_en, cu.abierta_en))::date::text AS ultima_limpieza,
              (SELECT max(a.creado_en)::date::text FROM atenciones a
                 JOIN pacientes p2 ON p2.id = a.paciente_id
                WHERE p2.propietario_id = pr.id) AS ultima_visita,
              false AS aviso
         FROM vta_cargos cg
         JOIN vta_cuentas cu ON cu.id = cg.cuenta_id
         JOIN propietarios pr ON pr.id = cu.propietario_id
        WHERE cg.tenant_id = $1 AND cg.anulado_en IS NULL AND cu.estado <> 'anulada'
          AND EXISTS (SELECT 1 FROM mig_items_aplicacion mi
                       WHERE mi.tenant_id = $1 AND mi.item_origen = cg.descripcion
                         AND mi.tipo = 'limpieza_dental')
          AND NOT EXISTS (SELECT 1 FROM cuidados_preventivos cp
                            JOIN pacientes p3 ON p3.id = cp.paciente_id
                           WHERE cp.tenant_id = $1 AND p3.propietario_id = pr.id
                             AND cp.tipo = 'limpieza_dental')
        GROUP BY pr.id, pr.nombre, pr.email, pr.telefono
        ORDER BY 9 DESC NULLS LAST`,
      [tenantId]
    );
    for (const f of r.rows) {
      filas.push(aFilaDeLimpieza("sin_asignar", etiquetaDe("sin_asignar"), f, conAviso));
    }
  }

  if (grupos.includes("nunca")) {
    const r = await db.query(
      `SELECT pr.id AS propietario_id, pr.nombre AS cliente, pr.email, pr.telefono,
              pa.id AS paciente_id, pa.nombre AS mascota, pa.especie,
              ${EDAD_EFECTIVA_SQL} AS edad,
              NULL::text AS ultima_limpieza,
              ${ULTIMA_VISITA_SQL} AS ultima_visita,
              false AS aviso
         FROM pacientes pa
         JOIN propietarios pr ON pr.id = pa.propietario_id
        WHERE pa.tenant_id = $1 AND pa.estado = 'activo'
          AND lower(pa.especie) IN ('canino','felino','perro','gato')
          AND ${EDAD_EFECTIVA_SQL} >= 3
          AND NOT EXISTS (SELECT 1 FROM cuidados_preventivos cp
                           WHERE cp.paciente_id = pa.id AND cp.tipo = 'limpieza_dental')
          AND ${VINO_EN_LOS_ULTIMOS_12_MESES}
        ORDER BY ${EDAD_EFECTIVA_SQL} DESC`,
      [tenantId]
    );
    for (const f of r.rows) {
      filas.push(aFilaDeLimpieza("nunca", etiquetaDe("nunca"), f, conAviso));
    }
  }

  return filas;
}

function aFilaDeLimpieza(
  grupo: GrupoLimpieza,
  etiqueta: string,
  f: Record<string, unknown>,
  conAviso: Set<string>
): FilaLimpieza {
  return {
    grupo,
    etiqueta,
    propietarioId: String(f.propietario_id),
    cliente: String(f.cliente),
    email: (f.email as string) ?? null,
    telefono: (f.telefono as string) ?? null,
    pacienteId: (f.paciente_id as string) ?? null,
    mascota: (f.mascota as string) ?? null,
    especie: (f.especie as string) ?? null,
    edad: f.edad === null || f.edad === undefined ? null : Number(f.edad),
    ultimaLimpieza: (f.ultima_limpieza as string) ?? null,
    ultimaVisita: (f.ultima_visita as string) ?? null,
    // DE LA COLA REAL. Sin mascota —el grupo B— no hay a quién avisarle.
    recibeAvisoManana: f.paciente_id ? conAviso.has(String(f.paciente_id)) : false,
  };
}
