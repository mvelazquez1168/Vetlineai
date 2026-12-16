import { PoolClient } from "pg";
import { hoyEnLaClinica } from "../fecha";
import { politicaNumero } from "../clinica/politicas";
import { registrarHistorico } from "../expediente/preventivos";

// ---------------------------------------------------------------------
// LA REVISIÓN DE LA CLÍNICA, ANTES DE QUE SALGA UN CORREO
// ---------------------------------------------------------------------
//
// Medicavet enciende los recordatorios de vacunas el 16 de diciembre con
// **925 vacunas por vencer**, y el desglose medido en producción dice de
// dónde salen: 26 vencen en los próximos 30 días, 55 vencieron hace
// menos de 90, 226 hace entre 91 y 365, y **618 hace más de un año**.
//
// Esas 618 son seis años de historia importada de Digital Vet. Adentro
// hay mascotas que murieron, clientes que se mudaron, vacunas puestas en
// otra clínica y filas duplicadas por la importación. Nadie puede
// separarlas desde la base: lo sabe la clínica, mirando. Esto es la
// pantalla donde lo dice.
//
// ---------------------------------------------------------------------
// LA REGLA DEL CORTE, Y POR QUÉ NO SE REVISA TODO
// ---------------------------------------------------------------------
//
// Pedir que alguien confirme una por una las 925 es la forma más segura
// de que no se revise ninguna. Así que:
//
//   · hasta el corte —90 días por omisión, configurable en Políticas—
//     **se da por aceptado** y el recordatorio sale;
//   · más viejo que el corte queda **por revisar** y no sale nada hasta
//     que alguien lo acepte.
//
// Con el corte en 90 días, en Medicavet eso es 81 que salen solas y 844
// que esperan una decisión.
//
// ---------------------------------------------------------------------
// UNA SOLA DEFINICIÓN, EN LA BASE
// ---------------------------------------------------------------------
//
// El estado de revisión lo calcula `preventivo_estado_revision` (migración
// 285), y lo leen las tres cosas que tienen que coincidir: la lista, los
// contadores de arriba y la compuerta del recordatorio. Si cada una lo
// armara, la pantalla diría «se le va a escribir» y el job no
// escribiría —o, peor, al revés—.
// ---------------------------------------------------------------------

export const POLITICA_DIAS_REVISION = "recordatorios.dias_para_revision";
export const POLITICA_DIAS_REVISION_DESPARASITACION =
  "recordatorios.dias_para_revision_desparasitacion";

/** Los dos preventivos que la clínica revisa antes de avisar. */
export type TipoRevisable = "vacunacion" | "desparasitacion";

/**
 * EL TRAMO DE CADA TIPO, ESCRITO UNA VEZ.
 *
 * `haciaAdelante` es cuántos días antes del vencimiento entra en la
 * lista; `haciaAtras` es hasta cuándo se sigue mirando lo vencido, y
 * `null` quiere decir «sin límite».
 *
 * Las vacunas miran hacia atrás sin límite a propósito: una vacuna
 * vencida en 2021 sigue siendo una vacuna que falta, y por eso existe
 * el corte de revisión. Una desparasitación de 2021 no le sirve a
 * nadie —el producto se repite cada mes o cada tres—, así que el tramo
 * se corta a 60 días, que es lo que pidió Miguel el 10 de diciembre.
 *
 * Los dos números viven acá y no en la consulta porque los usan las
 * filas, los contadores y la tarjeta de Inicio. Escritos tres veces, el
 * día que cambie uno la pantalla diría «18» mostrando otra cosa.
 */
export const TRAMO_POR_TIPO: Record<
  TipoRevisable,
  { haciaAdelante: number; haciaAtras: number | null; politicaDeCorte: string }
> = {
  vacunacion: {
    haciaAdelante: 30,
    haciaAtras: null,
    politicaDeCorte: POLITICA_DIAS_REVISION,
  },
  desparasitacion: {
    haciaAdelante: 15,
    haciaAtras: 60,
    politicaDeCorte: POLITICA_DIAS_REVISION_DESPARASITACION,
  },
};

/** El tipo pedido, o vacunas si llega cualquier otra cosa. */
export function tipoRevisable(valor: unknown): TipoRevisable {
  return valor === "desparasitacion" ? "desparasitacion" : "vacunacion";
}

/** Lo que se puede decidir sobre un vencimiento. */
export type EstadoDeRevision =
  | "aceptada"
  | "aceptada_por_omision"
  | "por_revisar"
  | "eliminada";

export const MOTIVOS_DE_ELIMINACION = [
  "ya_vacunado_en_otro_lugar",
  "fallecido",
  "ya_no_es_cliente",
  "no_aplica",
  "duplicado",
] as const;
export type MotivoDeEliminacion = (typeof MOTIVOS_DE_ELIMINACION)[number];

/**
 * LA COMPUERTA DEL RECORDATORIO, como expresión SQL.
 *
 * Se exporta para que `resumenPreventivos.ts` la pegue en su consulta en
 * vez de escribir una parecida. Espera que la consulta tenga:
 *
 *   · `pv` — una fila de `preventivos_vigentes`;
 *   · `rev` — el `LEFT JOIN preventivos_revision` por `cuidado_id`;
 *   · `$2` = la fecha de hoy en la clínica, `$5` = el corte en días.
 *
 * SOLO FRENA LAS VACUNAS, y hay que decir por qué: la pantalla de
 * revisión es la de «Vacunas por vencer». Si esto frenara también las
 * desparasitaciones, toda desparasitación vencida hace más de 90 días
 * quedaría «por revisar» **sin ninguna pantalla donde aceptarla**, y los
 * recordatorios de desparasitación se apagarían en silencio. Lo
 * eliminado a mano sí frena siempre: si alguien dijo «esta mascota
 * falleció», eso vale para todo.
 */
/**
 * LA COMPUERTA DEL ENVÍO.
 *
 * `$5` es el corte de vacunas y `$6` el de desparasitaciones: cada tipo
 * se juzga con el suyo. Con un solo corte, una desparasitación vencida
 * hace 45 días se daría por aceptada usando los 90 días de las vacunas
 * y saldría sin que nadie la mirara — lo contrario de para qué existe
 * la revisión.
 */
// ---------------------------------------------------------------------
// LAS DOS GUARDAS DEL ARRANQUE — pedidas por Miguel el 13 de diciembre
// ---------------------------------------------------------------------
//
// POR QUE EXISTEN. Digital Vet marca como fallecidas solo **10** de sus
// 1 480 mascotas: las otras 530 vienen con el estado en «NA». Medido en
// produccion despues de la carga del 14 de diciembre, Vetline tiene 74
// mascotas que no estan activas — y eso tampoco alcanza.
//
// Un recordatorio de vacuna al dueno de una mascota muerta es el peor
// error posible de este arranque, y no se puede evitar con el estado
// solo. Asi que se miran dos senales mas:
//
//   1. **LO QUE DICE EL EXPEDIENTE.** Si alguna atencion menciona un
//      fallecimiento o una eutanasia, no sale aviso. Son 24 mascotas en
//      Medicavet, y ninguna de ellas tiene hoy el estado «fallecido»:
//      exactamente las que el estado no cubre.
//
//      Se buscan las dos palabras y sus variantes en los siete campos de
//      texto de la atencion. Es una heuristica y por eso NO cambia el
//      estado de la mascota: solo frena el aviso. Marcar la ficha a
//      partir de una palabra suelta seria decidir que un animal murio
//      porque alguien escribio «riesgo de fallecimiento».
//
//   2. **TRES ANOS SIN VENIR.** Una mascota que no pasa por la clinica
//      desde hace tres anos puede haber muerto, mudado o cambiado de
//      veterinario, y en los tres casos el recordatorio sobra. Son 748
//      de 1 520 en Medicavet: casi la mitad, y es el precio de arrancar
//      con seis anos de historia importada.
//
// LAS DOS ESPERAN EL ALIAS `pa` para `pacientes`.
// ---------------------------------------------------------------------

/** Las palabras que delatan un fallecimiento en el texto del expediente. */
export const PALABRAS_DE_FALLECIMIENTO = "(fallec|eutanas|euthanas|muri[oó]|defunci)";

export const EL_EXPEDIENTE_NO_MENCIONA_FALLECIMIENTO = `NOT EXISTS (
  SELECT 1 FROM atenciones a_fall
   WHERE a_fall.paciente_id = pa.id
     AND concat_ws(' ', a_fall.motivo_consulta, a_fall.anamnesis, a_fall.examen_general,
                   a_fall.evaluacion, a_fall.plan_tratamiento, a_fall.indicaciones_cliente,
                   a_fall.nota_medica)
         ~* '${PALABRAS_DE_FALLECIMIENTO}'
)`;

/**
 * «Vino a la clinica» ES LO MISMO ACA QUE EN «POR RECUPERAR».
 *
 * La primera version de esto miraba SOLO las atenciones, y eso creaba una
 * segunda definicion de «vino»: el sistema ya tenia
 * `CLIENTE_CON_ACTIVIDAD_RECIENTE` —atencion, venta o cita completada— y
 * mirar nada mas las atenciones dejaba afuera al cliente que pasa por el
 * mostrador a comprar alimento. Lo encontro el arnes: fabian tiene una
 * venta, hector una cita, y los dos quedaban bloqueados.
 *
 * Es el patron de «una sola fuente, no copias que divergen», y acá la
 * copia vivio diez minutos.
 *
 * LA VENTA ES DEL DUENO, no de la mascota: Digital Vet no liga la venta a
 * un animal. Asi que una compra del dueno cuenta para todas sus mascotas
 * —que es lo correcto: el dueno vino, y lo que se decide es si se le
 * escribe a el—.
 */
/**
 * LA VENTANA DE VISITA, EN UN SOLO LUGAR — 12 MESES.
 *
 * Decisión de Miguel del 16 de diciembre: «solo mascotas con alguna
 * visita en los últimos 12 meses». Antes eran tres años, y tres años es
 * casi no filtrar: con el historial importado de Digital Vet, una
 * mascota que no pisa la clínica desde 2024 seguía generando correo.
 *
 * ESTÁ ACÁ Y NO EN CADA CONSULTA porque la comparten el envío, «Lo que
 * se enviaría» y los contadores de la pantalla: tres números que tienen
 * que coincidir o la clínica deja de creerle a la pantalla.
 */
export const MESES_DE_VISITA_PARA_AVISAR = 12;

export const VINO_EN_LOS_ULTIMOS_12_MESES = `(
  EXISTS (
    SELECT 1 FROM atenciones a_vino
     WHERE a_vino.paciente_id = pa.id
       AND a_vino.creado_en >= now() - interval '${MESES_DE_VISITA_PARA_AVISAR} months'
  )
  OR EXISTS (
    SELECT 1 FROM citas ci_vino
     WHERE ci_vino.paciente_id = pa.id AND ci_vino.estado = 'completada'
       AND ci_vino.fecha >= (now() - interval '${MESES_DE_VISITA_PARA_AVISAR} months')::date
  )
  OR EXISTS (
    SELECT 1 FROM vta_cuentas cu_vino
     WHERE cu_vino.propietario_id = pa.propietario_id
       AND cu_vino.estado <> 'anulada'
       AND COALESCE(cu_vino.cerrada_en, cu_vino.abierta_en)
           >= now() - interval '${MESES_DE_VISITA_PARA_AVISAR} months'
  )
)`;

/**
 * NINGÚN TEXTO DICE «PENDIENTE DESDE» UNA FECHA DE HACE MÁS DE UN AÑO.
 *
 * La otra mitad de la decisión del 16/12. No alcanza con que la mascota
 * haya venido: una mascota que vino el mes pasado puede deber una vacuna
 * desde 2024, y el correo diría «pendiente desde el 14 de marzo de
 * 2024». Eso no es un recordatorio, es un reproche por algo que el dueño
 * puede no haber sabido nunca —el historial lo trajo una migración—.
 *
 * ES UN PISO SOBRE LA FECHA DEL VENCIMIENTO, no sobre la visita, y por
 * eso es una regla aparte: lo que silencia es **esa dosis**, no a la
 * mascota. Si la misma mascota debe además una desparasitación de hace
 * dos meses, esa sí sale.
 *
 * NO REEMPLAZA AL TOPE DE ANTIGÜEDAD (`recordatorios.antiguedad_maxima_meses`,
 * 18 por omisión): el tope admite excepción para el cliente que sigue
 * viniendo, y esto no la admite, porque lo que decide no es a quién se le
 * escribe sino qué frase se imprime. Una clínica que baje el tope a 6
 * meses sigue cortando antes que este piso.
 *
 * Espera el alias `pv` y `$2` para la fecha de hoy en la zona de la
 * clínica.
 */
export const MESES_MAXIMOS_DE_ATRASO_EN_EL_TEXTO = 12;

export const EL_ATRASO_NO_PASA_DE_UN_ANIO = `(
  pv.fecha_proxima_recomendada
    >= $2::date - interval '${MESES_MAXIMOS_DE_ATRASO_EN_EL_TEXTO} months'
)`;

export const RECORDATORIO_PASA_LA_REVISION = `(
  COALESCE(rev.estado, '') <> 'eliminada'
  AND (
    -- LOS DOS TIPOS QUE SE REVISAN. Decia solo vacunacion, asi que
      -- una desparasitación pasaba sin pasar por la revisión; desde que
      -- Fiorela también las mira, «quitar» tiene que quitarla del envío
      -- igual que a una vacuna.
      pv.tipo NOT IN ('vacunacion', 'desparasitacion')
    OR preventivo_estado_revision(
         rev.estado,
         pv.fecha_proxima_recomendada,
         $2::date,
         CASE WHEN pv.tipo = 'desparasitacion' THEN $6::int ELSE $5::int END
       ) IN ('aceptada', 'aceptada_por_omision')
  )
)`;

export interface FilaDeVacunaPorVencer {
  cuidadoId: string;
  pacienteId: string;
  paciente: string;
  especie: string | null;
  propietarioId: string;
  cliente: string;
  telefono: string | null;
  email: string | null;
  /** `vacunacion` o `desparasitacion`: la pantalla lo dice en la fila. */
  tipo: string;
  /** El nombre de la vacuna o del producto, según el tipo. */
  vacuna: string | null;
  /** La fecha en que correspondía. */
  fecha: string;
  /** Positivo si ya pasó; negativo si todavía no vence. */
  diasVencida: number;
  /** El último día en que el cliente vino, por atención o por compra. */
  ultimaVisita: string | null;
  clienteVinoEn12Meses: boolean;
  estadoRevision: EstadoDeRevision;
  motivo: MotivoDeEliminacion | null;
  revisadoPor: string | null;
  revisadoEn: string | null;
}

export interface Contadores {
  aceptadas: number;
  porRevisar: number;
  eliminadas: number;
  /**
   * Cuantos PACIENTES hay detras de esas filas.
   *
   * Miguel comparo «18 aplicaciones, 14 pacientes» del informe con el
   * «8 + 8 + 0 = 16» de la pantalla y no cuadraban. No cuadraban porque
   * son dos preguntas distintas: la pantalla cuenta FILAS —cada
   * vencimiento— y el informe contaba lo mismo con otro criterio de
   * «ultima aplicacion». La pantalla es la que manda, y ahora dice
   * ademas cuantos pacientes son, que es lo que la hacia parecer
   * incompleta.
   */
  pacientes: number;
  /** El corte vigente, para poder explicarlo en la pantalla. */
  diasCorte: number;
}

export interface FiltrosDeLaLista {
  /** Qué se está revisando. Por omisión, vacunas: es lo que había. */
  tipo?: TipoRevisable;
  /** `proximas` | `1_90` | `91_365` | `mas_1_ano` */
  antiguedad?: string;
  estado?: EstadoDeRevision;
  especie?: string;
  /** Solo los clientes que vinieron en los últimos 12 meses. */
  vinoEn12Meses?: boolean;
  pagina?: number;
  porPagina?: number;
}

/** Los meses que cuentan como «vino hace poco», igual que en el CRM. */
const MESES_DE_ACTIVIDAD = 12;

/**
 * La última vez que el cliente vino, con el mismo criterio de «visita»
 * que la ficha del cliente: una atención cerrada o una compra no
 * anulada. No se cuenta la cita programada, que no dice que vino.
 */
const ULTIMA_VISITA = `(
  SELECT max(d) FROM (
    SELECT max(a.cerrada_en::date) AS d
      FROM atenciones a
      JOIN pacientes pa2 ON pa2.id = a.paciente_id
     WHERE pa2.propietario_id = pr.id AND a.estado = 'cerrada'
    UNION ALL
    SELECT max(COALESCE(cu.cerrada_en, cu.abierta_en)::date)
      FROM vta_cuentas cu
     WHERE cu.propietario_id = pr.id AND cu.estado <> 'anulada'
  ) v(d)
)`;

/**
 * La lista con revisión, de un tipo de preventivo.
 *
 * Se sigue llamando así porque es el nombre con el que entró y lo
 * importan tres archivos; lo que cambió es que ahora recibe el tipo.
 * Renombrarla sería tocar cuatro archivos para no cambiar nada.
 */
export async function listaDeVacunasPorVencer(
  db: PoolClient,
  tenantId: string,
  filtros: FiltrosDeLaLista = {}
): Promise<{ filas: FilaDeVacunaPorVencer[]; total: number; contadores: Contadores }> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const tipo = filtros.tipo ?? "vacunacion";
  const tramo = TRAMO_POR_TIPO[tipo];
  const corte = await politicaNumero(db, tenantId, tramo.politicaDeCorte);
  const pagina = Math.max(1, filtros.pagina ?? 1);
  const porPagina = Math.min(200, Math.max(1, filtros.porPagina ?? 50));

  const DESDE = `
    FROM preventivos_vigentes pv
    JOIN pacientes pa ON pa.id = pv.paciente_id
    JOIN propietarios pr ON pr.id = pa.propietario_id
    LEFT JOIN preventivos_revision rev
           ON rev.cuidado_id = pv.id AND rev.tenant_id = pv.tenant_id
    LEFT JOIN personas per ON per.id = rev.revisado_por`;

  // QUIÉNES ENTRAN EN LA LISTA, y es la misma condición para las filas y
  // para los contadores. Si fueran dos, el día que una cambie la
  // pantalla diría «844 por revisar» mostrando otra cosa: es el defecto
  // que Miguel ya encontró en «Estudios por asignar», 2 456 arriba y 0
  // en la lista.
  const QUIENES = `
   WHERE pv.tenant_id = $1
     AND pv.tipo = '${tipo}'
     AND pv.fecha_proxima_recomendada IS NOT NULL
     -- EL TRAMO DEL TIPO, de TRAMO_POR_TIPO. Para vacunas son los
     -- mismos 30 días de la tarjeta de Inicio y de Pacientes, sin
     -- límite hacia atrás; para desparasitaciones, 15 adelante y 60
     -- atrás. Si acá fuera otra ventana, el número de la tarjeta y el
     -- de la lista no coincidirían, que es exactamente lo que esta
     -- pantalla viene a explicar.
     AND pv.fecha_proxima_recomendada <= $2::date + ${tramo.haciaAdelante}
     ${tramo.haciaAtras === null ? "" : `AND pv.fecha_proxima_recomendada >= $2::date - ${tramo.haciaAtras}`}`;

  const contados = await db.query<{
    aceptadas: number;
    por_revisar: number;
    eliminadas: number;
    pacientes: number;
  }>(
    `SELECT
       count(*) FILTER (WHERE preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int)
                              IN ('aceptada', 'aceptada_por_omision'))::int AS aceptadas,
       count(*) FILTER (WHERE preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int)
                              = 'por_revisar')::int AS por_revisar,
       count(*) FILTER (WHERE rev.estado = 'eliminada')::int AS eliminadas,
       count(DISTINCT pv.paciente_id)::int AS pacientes
     ${DESDE}${QUIENES}`,
    [tenantId, hoy, corte]
  );

  const valores: unknown[] = [tenantId, hoy, corte];
  const condiciones: string[] = [];
  const agregar = (sql: string, valor: unknown) => {
    valores.push(valor);
    condiciones.push(sql.replace("$?", `$${valores.length}`));
  };

  if (filtros.estado) {
    agregar(
      `preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int) = $?`,
      filtros.estado
    );
  }
  if (filtros.especie) agregar(`lower(pa.especie) = lower($?)`, filtros.especie);
  if (filtros.antiguedad) {
    // Los cuatro grupos que pidió Miguel, con los días vencida.
    const rangos: Record<string, string> = {
      proximas: `($2::date - pv.fecha_proxima_recomendada) < 1`,
      "1_90": `($2::date - pv.fecha_proxima_recomendada) BETWEEN 1 AND 90`,
      "91_365": `($2::date - pv.fecha_proxima_recomendada) BETWEEN 91 AND 365`,
      mas_1_ano: `($2::date - pv.fecha_proxima_recomendada) > 365`,
    };
    const r = rangos[filtros.antiguedad];
    if (r) condiciones.push(r);
  }
  if (filtros.vinoEn12Meses) {
    // Los 12 meses son una constante del código, no un filtro del
    // usuario: va interpolada y no como parámetro, igual que en el CRM.
    condiciones.push(
      `${ULTIMA_VISITA} >= $2::date - '${MESES_DE_ACTIVIDAD} months'::interval`
    );
  }

  const donde = condiciones.length > 0 ? ` AND ${condiciones.join(" AND ")}` : "";

  const r = await db.query(
    `SELECT pv.id AS cuidado_id, pv.paciente_id, pa.nombre AS paciente, pa.especie,
            pr.id AS propietario_id, pr.nombre AS cliente, pr.telefono, pr.email,
            pv.tipo,
            -- EL NOMBRE SEGÚN EL TIPO, resuelto en la base: una
            -- desparasitacion no tiene columna vacuna, tiene producto. Sin
            -- esto la lista de desparasitaciones mostraría la columna
            -- vacía en las 18 filas.
            COALESCE(
              NULLIF(btrim(COALESCE(pv.vacuna, '')), ''),
              NULLIF(btrim(COALESCE(pv.producto_desparasitacion, '')), '')
            ) AS vacuna,
            pv.fecha_proxima_recomendada::text AS fecha,
            ($2::date - pv.fecha_proxima_recomendada)::int AS dias_vencida,
            ${ULTIMA_VISITA}::text AS ultima_visita,
            (${ULTIMA_VISITA} >= $2::date - '${MESES_DE_ACTIVIDAD} months'::interval) AS vino_en_12,
            preventivo_estado_revision(rev.estado, pv.fecha_proxima_recomendada, $2::date, $3::int) AS estado_revision,
            rev.motivo,
            per.nombre AS revisado_por,
            rev.revisado_en::text AS revisado_en,
            count(*) OVER ()::int AS total
     ${DESDE}${QUIENES}${donde}
     ORDER BY pv.fecha_proxima_recomendada ASC, pa.nombre
     LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
    valores
  );

  return {
    filas: r.rows.map((f: Record<string, unknown>) => ({
      cuidadoId: String(f.cuidado_id),
      pacienteId: String(f.paciente_id),
      paciente: String(f.paciente),
      especie: (f.especie as string) ?? null,
      propietarioId: String(f.propietario_id),
      cliente: String(f.cliente),
      telefono: (f.telefono as string) ?? null,
      email: (f.email as string) ?? null,
      tipo: String(f.tipo),
      vacuna: (f.vacuna as string) ?? null,
      fecha: String(f.fecha),
      diasVencida: Number(f.dias_vencida),
      ultimaVisita: (f.ultima_visita as string) ?? null,
      clienteVinoEn12Meses: Boolean(f.vino_en_12),
      estadoRevision: f.estado_revision as EstadoDeRevision,
      motivo: (f.motivo as MotivoDeEliminacion) ?? null,
      revisadoPor: (f.revisado_por as string) ?? null,
      revisadoEn: (f.revisado_en as string) ?? null,
    })),
    total: r.rows.length > 0 ? Number(r.rows[0].total) : 0,
    contadores: {
      aceptadas: contados.rows[0].aceptadas,
      porRevisar: contados.rows[0].por_revisar,
      eliminadas: contados.rows[0].eliminadas,
      pacientes: contados.rows[0].pacientes,
      diasCorte: corte,
    },
  };
}

/**
 * Aceptar o eliminar, de uno o de varios.
 *
 * ACEPTAR BORRA LA FILA en vez de escribir `estado = 'aceptada'` cuando
 * la regla ya la aceptaba sola. Si no, la tabla se llenaría de filas que
 * no dicen nada —«acepto lo que ya estaba aceptado»— y el contador de
 * «eliminadas» del día que alguien cambie el corte quedaría mintiendo.
 * Cuando el corte la dejaría «por revisar», la fila SÍ se escribe: ahí la
 * aceptación es una decisión.
 */
export async function revisar(
  db: PoolClient,
  tenantId: string,
  datos: {
    cuidadoIds: string[];
    accion: "aceptar" | "eliminar";
    motivo?: MotivoDeEliminacion;
    motivoFecha?: string | null;
    nota?: string | null;
  },
  personaId: string
): Promise<{ revisadas: number }> {
  if (datos.cuidadoIds.length === 0) return { revisadas: 0 };
  if (datos.accion === "eliminar" && !datos.motivo) {
    throw new Error("Sacar un preventivo de la lista pide decir por qué.");
  }
  if (datos.accion === "eliminar" && !MOTIVOS_DE_ELIMINACION.includes(datos.motivo!)) {
    throw new Error(`Motivo desconocido: ${datos.motivo}`);
  }

  if (datos.accion === "eliminar") {
    const r = await db.query(
      `INSERT INTO preventivos_revision
         (tenant_id, cuidado_id, estado, motivo, motivo_fecha, nota, revisado_por)
       SELECT $1, pv.id, 'eliminada', $3, $4::date, $5, $6
         FROM preventivos_vigentes pv
        WHERE pv.tenant_id = $1 AND pv.id = ANY($2::uuid[])
       ON CONFLICT (tenant_id, cuidado_id) DO UPDATE
         SET estado = 'eliminada', motivo = EXCLUDED.motivo,
             motivo_fecha = EXCLUDED.motivo_fecha, nota = EXCLUDED.nota,
             revisado_por = EXCLUDED.revisado_por, revisado_en = now()`,
      [
        tenantId,
        datos.cuidadoIds,
        datos.motivo,
        datos.motivoFecha ?? null,
        datos.nota ?? null,
        personaId,
      ]
    );
    return { revisadas: r.rowCount ?? 0 };
  }

  const hoy = await hoyEnLaClinica(db, tenantId);
  // LOS DOS CORTES, Y LA FILA ELIGE EL SUYO.
  //
  // Esto era un solo número, el de vacunas. Con los dos tipos en la
  // misma lista, aceptar una desparasitación vencida hace 45 días
  // borraba la fila —45 ≤ 90— y la dejaba «por revisar» otra vez, porque
  // su corte son 30. La aceptación no se pegaba y Fiorela la vería
  // volver a la lista sin entender por qué.
  const corte = await politicaNumero(db, tenantId, POLITICA_DIAS_REVISION);
  const corteDesparasitacion = await politicaNumero(
    db,
    tenantId,
    POLITICA_DIAS_REVISION_DESPARASITACION
  );
  const CORTE_DE_LA_FILA = `CASE WHEN pv.tipo = 'desparasitacion' THEN $5::int ELSE $4::int END`;
  // Las que la regla ya aceptaba: alcanza con borrar lo que hubiera.
  await db.query(
    `DELETE FROM preventivos_revision rev
      USING preventivos_vigentes pv
      WHERE rev.tenant_id = $1 AND rev.cuidado_id = pv.id
        AND pv.id = ANY($2::uuid[])
        AND ($3::date - pv.fecha_proxima_recomendada) <= ${CORTE_DE_LA_FILA}`,
    [tenantId, datos.cuidadoIds, hoy, corte, corteDesparasitacion]
  );
  const r = await db.query(
    `INSERT INTO preventivos_revision (tenant_id, cuidado_id, estado, revisado_por)
     SELECT $1, pv.id, 'aceptada', $6
       FROM preventivos_vigentes pv
      WHERE pv.tenant_id = $1 AND pv.id = ANY($2::uuid[])
        AND ($3::date - pv.fecha_proxima_recomendada) > ${CORTE_DE_LA_FILA}
     ON CONFLICT (tenant_id, cuidado_id) DO UPDATE
       SET estado = 'aceptada', motivo = NULL, motivo_fecha = NULL,
           revisado_por = EXCLUDED.revisado_por, revisado_en = now()`,
    [tenantId, datos.cuidadoIds, hoy, corte, corteDesparasitacion, personaId]
  );
  return { revisadas: (r.rowCount ?? 0) + datos.cuidadoIds.length };
}

/**
 * «Se la pusimos y no quedó registrada»: registra la aplicación y cierra
 * el vencimiento.
 *
 * No escribe ninguna revisión, y eso es a propósito: al aparecer una
 * aplicación nueva, `preventivos_vigentes` pasa a mostrarla y la fila
 * vieja —con su revisión, si tenía— sale de la lista sola. Ver el
 * encabezado de la migración 285.
 */
export async function registrarAplicada(
  db: PoolClient,
  tenantId: string,
  datos: { cuidadoId: string; fechaAplicacion?: string; lote?: string | null },
  personaId: string
): Promise<{ id: string; proxima: string }> {
  const previo = await db.query<{
    paciente_id: string;
    tipo: string;
    vacuna: string | null;
    producto_desparasitacion: string | null;
    producto_id: string | null;
  }>(
    `SELECT paciente_id, tipo, vacuna, producto_desparasitacion, producto_id
       FROM cuidados_preventivos
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, datos.cuidadoId]
  );
  if (previo.rows.length === 0) {
    throw new Error("No encontré ese preventivo en el expediente.");
  }
  const p = previo.rows[0];
  const hoy = await hoyEnLaClinica(db, tenantId);
  // POR EL MISMO CAMINO QUE EL REGISTRO HISTÓRICO, que ya calcula la
  // próxima fecha con el protocolo del producto o de la especie. Escribir
  // acá un `INSERT` propio sería la segunda forma de registrar una
  // vacuna, con otra próxima fecha.
  // EL TIPO SALE DE LA FILA, NO ES SIEMPRE «vacunacion».
  //
  // Estaba fijo, y mientras la lista era solo de vacunas daba igual.
  // Desde que Fiorela también revisa desparasitaciones, dejarlo fijo
  // significaría que apretar «Ya se la pusimos» en una desparasitación
  // escribe una VACUNA en el expediente del paciente, con el nombre
  // vacío. Un dato clínico inventado, y de los que no se notan hasta
  // que alguien lee la cartilla.
  const esDesparasitacion = p.tipo === "desparasitacion";
  return registrarHistorico(
    db,
    tenantId,
    {
      pacienteId: p.paciente_id,
      tipo: esDesparasitacion ? "desparasitacion" : "vacunacion",
      nombre: esDesparasitacion
        ? (p.producto_desparasitacion ?? "Desparasitación")
        : (p.vacuna ?? "Vacuna"),
      productoId: p.producto_id,
      fechaAplicacion: datos.fechaAplicacion ?? hoy,
      lote: datos.lote ?? null,
      lugar: "en la clínica",
    },
    personaId
  );
}
