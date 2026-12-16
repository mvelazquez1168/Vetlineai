import { Pool, PoolClient } from "pg";
import { politicaNumero } from "../clinica/politicas";
import {
  EL_EXPEDIENTE_NO_MENCIONA_FALLECIMIENTO,
  POLITICA_DIAS_REVISION,
  POLITICA_DIAS_REVISION_DESPARASITACION,
  RECORDATORIO_PASA_LA_REVISION,
  VINO_EN_LOS_ULTIMOS_12_MESES,
  EL_ATRASO_NO_PASA_DE_UN_ANIO,
} from "./revisionPreventivos";
import { hoyEnLaClinica } from "../fecha";
import {
  comoSeDiceLaDesparasitacion,
  comoSeDiceLaVacuna,
} from "./nombreDelPreventivo";
// LA UNICA DEFINICION DE INGRESO (D-022). Ver el comentario en la
// subconsulta del gasto historico.
import { INGRESO_CARGO } from "../finanzas/costos";
import { emitirNotificacion } from "../notificaciones";
import { nombreDePila } from "../nombreDePila";

// ---------------------------------------------------------------------
// LOS RECORDATORIOS DE PREVENTIVOS: UN CORREO POR DUEÑO, EN TANDAS
//
// ---------------------------------------------------------------------
// EL NÚMERO QUE OBLIGÓ A ESCRIBIR ESTO
// ---------------------------------------------------------------------
//
// Con la definición única de «vencido» ya aplicada (migración 234),
// Medicavet tiene 1 634 preventivos pendientes en 504 pacientes. El job
// mandaba **un correo por preventivo**: 1 569 correos el primer día a
// 429 dueños, 3,7 por persona.
//
// Eso no es un recordatorio, es una avalancha. Y el 16 de diciembre esa
// avalancha saldría desde un dominio nuevo hacia cientos de personas que
// nunca recibieron nada nuestro: el resultado previsible es la carpeta
// de no deseados y el teléfono de la clínica sonando.
//
// ---------------------------------------------------------------------
// LAS CUATRO REGLAS
// ---------------------------------------------------------------------
//
// 1. **Tope de antigüedad** (`recordatorios.antiguedad_maxima_meses`,
//    18 por omisión). Un preventivo vencido hace más de eso no genera
//    correo: no es una vacuna atrasada, es un cliente que se fue, y lo
//    que corresponde es una llamada —`clientesPorRecuperar()`—, no un
//    correo automático que diga «su perro debe la rabia» del 2024.
//
// 2. **Un correo por dueño.** Todas sus mascotas y todo lo pendiente de
//    cada una, en un mensaje.
//
// 3. **Tandas por día** (`recordatorios.duenos_por_dia`, 50). Con 429
//    dueños, la primera ronda tarda nueve días.
//
// 4. **Enlace de baja en todos.** Lo pone el punto único de envío; acá
//    no hace falta hacer nada para que esté, y `construirCorreo` se
//    niega a armar el correo si falta.
//
// ---------------------------------------------------------------------
// EL ORDEN DE LA COLA, Y EL ERROR QUE CASI QUEDÓ ADENTRO
// ---------------------------------------------------------------------
//
// **Primero la fecha más cercana a hoy.** La vacuna que vence mañana no
// puede esperar nueve días detrás de una atrasada de hace diecisiete
// meses. Por eso el orden es `max(fecha_proxima_recomendada) DESC` y no
// ascendente, que es lo que uno escribe por reflejo cuando piensa
// «primero lo más urgente».
//
// Y EL ANTIRREPETIDO ES POR DUEÑO, NO POR APLICACIÓN
// (`recordatorios.dias_entre_resumenes`, 30 días). Con el antirrepetido
// de 7 días por aplicación que el job tenía, **la primera ronda no
// habría terminado nunca**: los dueños de la tanda del día 1 volvían a
// ser elegibles el día 8, con la cola todavía a medias, y volvían a
// entrar ADELANTE —son los que menos atrasados están, y el orden los
// pone primero—. La cola habría girado sobre los mismos cincuenta.
//
// `notificacion_preventivos` guarda igual qué aplicación entró en qué
// resumen: eso es lo que permite explicarle a la recepción por qué un
// cliente ya recibió el aviso de esa vacuna.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

// ---------------------------------------------------------------------
// QUÉ ES UN CLIENTE ACTIVO, UNA SOLA VEZ
// ---------------------------------------------------------------------
//
// EL CASO QUE LO PIDIÓ (3 de diciembre de 2026): Andrés Vidal Ortega
// debe un preventivo desde mayo de 2025 —diecinueve meses— y por eso
// quedaba fuera del recordatorio y dentro de «Por recuperar». Pero su
// última atención es del 29 de septiembre de 2026 y su última compra
// del 26 de noviembre. **Viene a la clínica.** No es un cliente a
// recuperar: es un cliente activo con una vacuna atrasada, y lo que le
// corresponde es su recordatorio.
//
// DE DÓNDE SALE «ACTIVO», y son tres cosas porque una sola se
// equivocaría:
//
//   · una ATENCIÓN —vino al consultorio—;
//   · una VENTA —compró algo, aunque no haya consulta—. Es la que
//     rescata a quien pasa por el mostrador a comprar alimento;
//   · una CITA COMPLETADA, para la clínica que agenda y atiende sin
//     abrir atención.
//
// LAS FECHAS SON LAS REALES, NO LAS DE LA IMPORTACIÓN. Se comprobó
// antes de escribir esto: en Medicavet las cuentas importadas van de
// 2020-02-09 a 2026-11-30 en `abierta_en`, no todas con la fecha del
// día en que se cargaron. Si hubieran traído la fecha de carga, **todo
// cliente con ventas importadas habría parecido activo** y este
// criterio no habría servido para nada.
//
// EL PLAZO ES EL MISMO TOPE, no un número nuevo. Lo dice el hallazgo 6:
// «Por recuperar» queda para quienes no vienen «desde hace más del
// tope». Dos números para la misma frontera serían dos respuestas a la
// pregunta de quién se fue.
//
// SE USA EN LOS DOS LADOS, Y ES LO QUE LOS HACE COMPLEMENTARIOS:
//
//   · en `colaDeResumenes`, un cliente activo **queda exento del tope
//     de antigüedad**: su preventivo viejo sí genera recordatorio;
//   · en `clientesPorRecuperar`, un cliente activo **no aparece**.
//
// Sin la primera mitad, Andrés quedaría afuera de las dos listas —sin
// recordatorio y sin llamada—, que es peor que como estaba.
//
// Espera el alias `pr` para `propietarios`, `$2` para la fecha de hoy y
// `$3` para los meses del tope.
// ---------------------------------------------------------------------
export const CLIENTE_CON_ACTIVIDAD_RECIENTE = `(
  EXISTS (
    SELECT 1 FROM atenciones a
      JOIN pacientes pa_act ON pa_act.id = a.paciente_id
     WHERE pa_act.propietario_id = pr.id
       AND a.creado_en >= $2::date - ($3::int || ' months')::interval
  )
  OR EXISTS (
    SELECT 1 FROM vta_cuentas cu
     WHERE cu.propietario_id = pr.id AND cu.estado <> 'anulada'
       -- «cerrada_en» cuando se cobró; «abierta_en» para la cuenta que
       -- quedó abierta. Las importadas traen las dos con la fecha real
       -- de la venta en el sistema anterior.
       AND COALESCE(cu.cerrada_en, cu.abierta_en) >= $2::date - ($3::int || ' months')::interval
  )
  OR EXISTS (
    SELECT 1 FROM citas ci
      JOIN pacientes pa_cit ON pa_cit.id = ci.paciente_id
     WHERE pa_cit.propietario_id = pr.id
       -- SOLO LAS COMPLETADAS. Una cita programada a futuro no dice que
       -- el cliente vino, y una cancelada o un «no_show» dicen lo
       -- contrario.
       AND ci.estado = 'completada'
       AND ci.fecha >= $2::date - ($3::int || ' months')::interval
  )
)`;

export const POLITICA_ANTIGUEDAD = "recordatorios.antiguedad_maxima_meses";
export const POLITICA_DUENOS_POR_DIA = "recordatorios.duenos_por_dia";
export const POLITICA_DIAS_ENTRE = "recordatorios.dias_entre_resumenes";

export interface PendienteDePaciente {
  cuidadoId: string;
  pacienteId: string;
  paciente: string;
  tipo: "vacunacion" | "desparasitacion" | "limpieza_dental";
  /** La frase lista para el correo. */
  frase: string;
  fecha: string;
  vencido: boolean;
}

export interface DuenoConPendientes {
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  /** NULL = nunca se le escribió: el correo presenta el sistema. */
  primerAvisoEn: string | null;
  mascotas: Array<{ pacienteId: string; nombre: string; pendientes: PendienteDePaciente[] }>;
  /** La fecha más cercana a hoy de todo lo que debe. Ordena la cola. */
  fechaMasCercana: string;
}

/**
 * Cómo se le dice al dueño qué le falta.
 *
 * LA FRASE SE ARMA ACÁ Y NO EN LA PLANTILLA. Quien sabe que en
 * desparasitación la serie es el subtipo y no la marca es este módulo;
 * una plantilla que reconstruya la frase a partir de `tipo`, `vacuna` y
 * `subtipo` sería el segundo lugar donde vive esa regla, y el día que
 * cambie cambiaría en uno solo.
 */
function frasePendiente(f: {
  tipo: string;
  vacuna: string | null;
  subtipo: string | null;
  fecha: string;
  /** La fecha de la aplicación anterior. La limpieza dental la nombra. */
  fechaAplicacion: string | null;
  vencido: boolean;
}): string {
  // LA LIMPIEZA DENTAL SE DICE DISTINTO, Y ES UN PEDIDO EXPLÍCITO.
  //
  // Miguel, 16/12: «el texto del recordatorio invita a agendar: que diga
  // cuándo fue la última limpieza, que ya toca la siguiente y cómo
  // agendarla». El «cómo agendarla» ya lo pone la plantilla —el teléfono
  // de la clínica va en el cuerpo del correo—; lo que falta es lo otro
  // dos, y las dos cosas necesitan la fecha de la ANTERIOR, que las
  // vacunas no nombran.
  //
  // POR QUÉ NO ALCANZA CON «pendiente desde»: una limpieza dental no es
  // una dosis que se venció, es un procedimiento que toca repetir. «La
  // limpieza dental, pendiente desde el 3 de mayo» suena a deuda; «la
  // última fue el 3 de mayo del año pasado y ya toca la siguiente» es
  // una invitación, que es lo que genera la venta.
  if (f.tipo === "limpieza_dental") {
    const ultima = f.fechaAplicacion ? `la última fue el ${formatoFecha(f.fechaAplicacion)}` : null;
    if (f.vencido) {
      return ultima
        ? `la limpieza dental: ${ultima} y ya toca la siguiente`
        : `la limpieza dental, que ya toca`;
    }
    return ultima
      ? `la limpieza dental: ${ultima}, y la siguiente toca el ${formatoFecha(f.fecha)}`
      : `la limpieza dental, que toca el ${formatoFecha(f.fecha)}`;
  }

  // EL NOMBRE SALE LIMPIO, Y DE UN SOLO LADO. Acá decía
  // `la vacuna ${f.vacuna.toLowerCase()}` y el nombre guardado es el del
  // PRODUCTO DEL INVENTARIO de Digital Vet, con su código adelante y la
  // palabra «VACUNA» adentro: el correo del lunes iba a decir «la vacuna
  // vacuna rabia» y «la vacuna 1040 vacuna tos bordetella».
  const que =
    f.tipo === "vacunacion"
      ? comoSeDiceLaVacuna(f.vacuna)
      : comoSeDiceLaDesparasitacion(f.subtipo);
  const cuando = formatoFecha(f.fecha);
  // NO SE DICE «hace N meses». Decirle a alguien que su mascota debe algo
  // desde hace catorce meses es un reproche, y el dueño que recibió el
  // historial de una migración puede no haber sabido nunca que había una
  // fecha. La fecha sola informa lo mismo sin acusar.
  return f.vencido ? `${que}, pendiente desde el ${cuando}` : `${que}, recomendada para el ${cuando}`;
}

function formatoFecha(fecha: string): string {
  return new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${fecha}T12:00:00Z`));
}

/**
 * La cola completa de dueños a los que les toca un resumen, ordenada.
 *
 * SIN LÍMITE a propósito: quien manda corta la tanda, y quien informa
 * necesita el largo de la cola para poder decir «en nueve días». Dos
 * funciones distintas para lo mismo darían dos respuestas distintas.
 */
/**
 * ¿Tiene algún dato de contacto?
 *
 * Sin ninguno no se gasta un lugar de la tanda: esos clientes se ven en
 * la pantalla de la clínica, no en un correo que no existe. Dejó de ser
 * un `WHERE` el 15/12 para poder CONTARLOS: ver el `CASE` de la consulta.
 */
export const TIENE_ALGUN_CONTACTO = `(pr.email IS NOT NULL OR pr.telefono IS NOT NULL)`;

/**
 * ¿Ya le llegó un resumen en los últimos `$4` días?
 *
 * EL ANTIRREPETIDO, POR DUEÑO. Ver el encabezado: por aplicación
 * la primera ronda no terminaba.
 *
 * Y SOLO CUENTA LO QUE DE VERDAD LE LLEGÓ AL CLIENTE.
 *
 * DEFECTO REAL, MEDIDO EN PRODUCCIÓN EL 13 DE DICIEMBRE. La
 * pantalla «Lo que se enviaría» mostraba **0 mensajes y 0
 * mascotas** en Medicavet con los dos avisos encendidos a 7
 * días. Las 15 dosis de la ventana pasaban el contacto, la
 * revisión y el estado de la mascota, y caían a cero justo acá.
 *
 * El porqué: el job corrió nueve noches, del 4 al 12, con
 * CORREOS_APAGADOS=1. emitirNotificacion escribe la fila
 * IGUAL cuando el envío queda bloqueado —a propósito, para que
 * la clínica pueda ver que había algo para avisar y por qué no
 * salió—, así que quedaron **252 notificaciones en estado
 * fallida, las 252 sin ningún correo asociado**. Nadie recibió
 * nada, y el antirrepetido las contaba como «ya recibió».
 *
 * El arranque del lunes habría salido con la lista vacía y la
 * clínica habría creído que no había nada que avisar.
 *
 * QUÉ CUENTA Y QUÉ NO, y la distinción no es cosmética:
 *
 *   · enviada y asistida cuentan: llegaron. La segunda es el
 *     WhatsApp que alguien de la clínica mandó a mano;
 *   · encolada TAMBIÉN cuenta: está esperando la franja
 *     horaria y va a salir. Si no contara, el job de mañana
 *     crearía un segundo resumen para el mismo dueño y recibiría
 *     dos;
 *   · fallida, simulada y vencida NO cuentan: ninguna
 *     llegó a nadie. Bloquear el aviso de la semana que viene
 *     por un mensaje que nunca existió deja al cliente sin
 *     avisos dos semanas.
 *
 * Es la misma regla que el tope de frecuencia de
 * topeDeFrecuencia.ts, escrita allá el 11 de diciembre y no
 * traída acá: dos lugares que contaban lo mismo de dos maneras.
 */
export const YA_RECIBIO_AVISO = `EXISTS (
  SELECT 1 FROM notificaciones n
   WHERE n.tenant_id = pv.tenant_id
     AND n.tipo = 'resumen_preventivos'
     AND n.destinatario_tipo = 'propietario'
     AND n.destinatario_id = pr.id
     AND n.estado IN ('enviada', 'asistida', 'encolada')
     AND n.creado_en >= now() - ($4::int || ' days')::interval
)`;

/**
 * Los motivos por los que una dosis que SI estaba en la ventana no sale.
 *
 * Son los cuatro que Miguel nombro el 15/12, en las palabras que la
 * pantalla muestra. Viven aca y no en el frente porque el que los
 * produce es el «CASE» de la consulta: dos listas de etiquetas, una en
 * cada punta, es la forma de que un dia no coincidan.
 */
export const MOTIVOS_DE_EXCLUSION: Record<string, string> = {
  ya_avisado: "Ya recibio un aviso en los ultimos dias",
  quitado_por_la_clinica: "La clinica lo quito de la lista",
  espera_revision: "Espera la revision de la clinica",
  sin_contacto: "Sin correo ni telefono",
};

export interface ExcluidoDelResumen {
  motivo: string;
  /** La frase que ve la clinica. */
  etiqueta: string;
  /** Cuantas dosis cayeron por este motivo. */
  dosis: number;
  mascotas: number;
  duenos: number;
}

/**
 * LAS FILAS CANDIDATAS, con su motivo de exclusion si lo tienen.
 *
 * Es la consulta unica del resumen. La usan DOS cosas y por eso se
 * extrajo el 15/12: la cola que arma los mensajes --que se queda con
 * las filas sin motivo-- y la lista de excluidos de «Lo que se
 * enviaria» --que se queda con las otras--. Antes la consulta vivia
 * adentro de «colaDeResumenes» y los filtros estaban en el WHERE, asi
 * que el excluido no existia y la pantalla mostraba un cero que no se
 * podia explicar.
 */
async function candidatosDelResumen(
  db: EjecutorSql,
  tenantId: string,
  hoy: string
) {
  const meses = await politicaNumero(db as PoolClient, tenantId, POLITICA_ANTIGUEDAD);
  const diasEntre = await politicaNumero(db as PoolClient, tenantId, POLITICA_DIAS_ENTRE);
  const corteRevision = await politicaNumero(db as PoolClient, tenantId, POLITICA_DIAS_REVISION);
  // EL SEGUNDO CORTE, el de desparasitaciones. La compuerta elige cual
  // usar segun el tipo de la fila; aca solo se leen los dos. Sin esto,
  // una desparasitacion vencida hace 45 dias se daria por aceptada con
  // los 90 dias de las vacunas y saldria sin que nadie la mirara.
  const corteDesparasitacion = await politicaNumero(
    db as PoolClient,
    tenantId,
    POLITICA_DIAS_REVISION_DESPARASITACION
  );

  const r = await db.query<{
    cuidado_id: string;
    paciente_id: string;
    paciente: string;
    propietario_id: string;
    cliente: string;
    email: string | null;
    telefono: string | null;
    primer_aviso_en: string | null;
    tipo: string;
    vacuna: string | null;
    subtipo: string | null;
    fecha: string;
    /** La de la aplicación anterior: la limpieza dental la nombra. */
    fecha_aplicacion: string | null;
    vencido: boolean;
    motivo_exclusion: string | null;
  }>(
    // ---------------------------------------------------------------
    // TRES FILTROS SON AHORA UNA COLUMNA, NO UN `WHERE` — 15/12
    // ---------------------------------------------------------------
    //
    // Pedido de Miguel: «que "Lo que se enviaría" muestre a los excluidos
    // con su motivo y la cantidad». Con los filtros en el `WHERE`, el que
    // quedaba afuera no existía: la pantalla mostraba 0 y no tenía con
    // qué explicar el 0 —y un cero mudo, el día del arranque, se lee como
    // «no hay nada que avisar»—.
    //
    // POR QUÉ UNA COLUMNA Y NO UNA SEGUNDA CONSULTA: una consulta aparte
    // que repita los mismos criterios son dos lugares que dicen lo mismo
    // y que un día van a decir cosas distintas. Acá la cola y la lista de
    // excluidos salen de la MISMA fila: la cola se queda con
    // `motivo_exclusion IS NULL` y la pantalla ve las dos cosas.
    //
    // QUÉ PASÓ A COLUMNA Y QUÉ NO. Solo los tres que Miguel nombró, que
    // son los que sacan a alguien que **sí estaba en la ventana**:
    // contacto, revisión de la clínica y antirrepetido. El interruptor
    // por tipo, la ventana de días, el tope de antigüedad, el
    // fallecimiento y «vino en tres años» siguen en el `WHERE` porque no
    // excluyen a nadie: definen de quién estamos hablando. Mostrar «no
    // sale porque su vacuna vence en marzo» sería ruido.
    `SELECT pv.id AS cuidado_id, pv.paciente_id, pa.nombre AS paciente,
            pr.id AS propietario_id, pr.nombre AS cliente, pr.email, pr.telefono,
            pr.primer_aviso_en::text AS primer_aviso_en,
            pv.tipo, pv.vacuna, pv.subtipo_desparasitacion AS subtipo,
            pv.fecha_proxima_recomendada::text AS fecha,
            pv.fecha_aplicacion::text AS fecha_aplicacion,
            (pv.fecha_proxima_recomendada < $2::date) AS vencido,
            -- EL ORDEN DEL «CASE« ES EL ORDEN DEL MOTIVO QUE SE MUESTRA.
            -- Una dosis puede caer por dos razones a la vez; se dice la
            -- primera, y van de la que menos depende de la clínica a la
            -- que más: si ya le escribimos ayer, eso es lo que hay que
            -- contestar, no que además falta revisarla.
            CASE
              WHEN NOT ${TIENE_ALGUN_CONTACTO} THEN 'sin_contacto'
              WHEN ${YA_RECIBIO_AVISO} THEN 'ya_avisado'
              WHEN COALESCE(rev.estado, '') = 'eliminada' THEN 'quitado_por_la_clinica'
              WHEN NOT ${RECORDATORIO_PASA_LA_REVISION} THEN 'espera_revision'
              ELSE NULL
            END AS motivo_exclusion
       -- POR LA DEFINICIÓN ÚNICA. La vista ya deja solo la última
       -- aplicación de cada serie, y solo de pacientes activos.
       FROM preventivos_vigentes pv
       JOIN pacientes pa ON pa.id = pv.paciente_id
       JOIN propietarios pr ON pr.id = pa.propietario_id
       LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = pv.tenant_id
       -- LO QUE LA CLÍNICA DECIDIÓ SOBRE CADA VENCIMIENTO (migración 285).
       LEFT JOIN preventivos_revision rev
              ON rev.cuidado_id = pv.id AND rev.tenant_id = pv.tenant_id
      WHERE pv.tenant_id = $1
        -- EL INTERRUPTOR POR TIPO, que ya existía: una clínica puede
        -- querer avisar de vacunas y no de desparasitaciones.
        AND CASE pv.tipo
              WHEN 'vacunacion' THEN COALESCE(cn.vacunacion_activo, true)
              WHEN 'desparasitacion' THEN COALESCE(cn.desparasitacion_activo, true)
              -- El tercer tipo, desde la migración 313. Sin esta línea el
              -- «ELSE false» lo dejaba afuera en silencio.
              WHEN 'limpieza_dental' THEN COALESCE(cn.limpieza_dental_activo, true)
              ELSE false
            END
        -- LA VENTANA DE AVISO, con el umbral que ya tenía cada tipo.
        AND pv.fecha_proxima_recomendada <= $2::date + CASE pv.tipo
              WHEN 'vacunacion' THEN COALESCE(cn.dias_aviso_vacunacion, 7)
              -- QUINCE DÍAS PARA LA LIMPIEZA: hay que agendarla, a veces
              -- con ayuno previo, y el dueño necesita elegir el día.
              WHEN 'limpieza_dental' THEN COALESCE(cn.dias_aviso_limpieza_dental, 15)
              ELSE COALESCE(cn.dias_aviso_desparasitacion, 7)
            END
        -- EL TOPE DE ANTIGÜEDAD, CON SU EXCEPCIÓN.
        --
        -- El tope existe para no escribirle a quien se fue. A quien
        -- sigue viniendo hay que escribirle, aunque lo que deba sea de
        -- hace dos años: es el caso de Andrés Vidal Ortega, que estaba
        -- quedando fuera de las dos listas. Ver la constante
        -- «CLIENTE_CON_ACTIVIDAD_RECIENTE» de este archivo.
        AND (
          pv.fecha_proxima_recomendada >= $2::date - ($3::int || ' months')::interval
          OR ${CLIENTE_CON_ACTIVIDAD_RECIENTE}
        )
        -- SIN CONTACTO, LA REVISIÓN DE LA CLÍNICA Y EL ANTIRREPETIDO
        -- YA NO ESTÁN ACÁ: son la columna «motivo_exclusion« de arriba, y
        -- se aplican en la consulta de afuera. El texto que explicaba cada
        -- uno se mudó con ellos, no se borró.
        --
        -- Lo que sigue en este «WHERE« es lo que define la ventana.
        -- (La explicación de la revisión, que era larga y vale la pena,
        -- quedó en «revisionPreventivos.ts«, al lado de la expresión.)
        --
        -- Es la mitad que importa de la pantalla de «Vacunas por
        -- vencer»: lo que alguien sacó de la lista no genera correo, y
        -- lo que lleva vencido más que el corte no genera correo hasta
        -- que alguien lo acepte. Con 925 vacunas por vencer en
        -- Medicavet, de las cuales 618 son de hace más de un año, esta
        -- línea es la diferencia entre avisar y escribirle a media
        -- clínica por mascotas que ya no están.
        --
        -- La expresión vive en revisionPreventivos.ts porque la
        -- comparten la lista, los contadores y esto.
        -- LAS DOS GUARDAS DEL ARRANQUE. Ver revisionPreventivos.ts: el
        -- estado de la mascota no alcanza porque Digital Vet marca
        -- fallecidas solo 10 de 1 480.
        AND ${EL_EXPEDIENTE_NO_MENCIONA_FALLECIMIENTO}
        -- LA VISITA, A 12 MESES (antes tres años), y EL ATRASO QUE NO
        -- PASA DE UN AÑO. Decisión de Miguel del 16/12. Las dos
        -- expresiones viven en revisionPreventivos.ts, al lado de la
        -- revisión, porque las comparten el envío, «Lo que se enviaría» y
        -- los contadores de la pantalla.
        --
        -- VAN EN EL «WHERE« Y NO EN «motivo_exclusion« a propósito: no
        -- sacan a nadie que estuviera en la ventana, definen la ventana.
        -- «No sale porque la mascota no viene hace dos años» en la lista
        -- de excluidos sería la lista entera del historial importado.
        AND ${VINO_EN_LOS_ULTIMOS_12_MESES}
        AND ${EL_ATRASO_NO_PASA_DE_UN_ANIO}
      ORDER BY pr.id, pv.fecha_proxima_recomendada DESC`,
    [tenantId, hoy, meses, diasEntre, corteRevision, corteDesparasitacion]
  );
  return r.rows;
}

/**
 * LOS QUE ESTABAN EN LA VENTANA Y NO SALEN, con su motivo.
 *
 * Aprobado por Miguel el 15/12: «que "Lo que se enviaria" muestre a los
 * excluidos con su motivo y la cantidad». El dia del arranque de
 * Medicavet la pantalla mostro 0 mensajes y 0 mascotas, y el cero era
 * CORRECTO --47 por antirrepetido, 20 quitados, 12 esperando revision, 1
 * sin contacto-- pero la pantalla no tenia con que decirlo. Un cero mudo
 * se lee como «no hay nada que avisar», que es lo contrario de lo que
 * pasaba.
 *
 * Sale de la MISMA consulta que la cola, asi que no puede contradecirla:
 * lo que la cola descarta es exactamente lo que esto cuenta.
 */
export async function excluidosDelResumen(
  db: EjecutorSql,
  tenantId: string,
  opciones?: { hoy?: string }
): Promise<ExcluidoDelResumen[]> {
  const hoy = opciones?.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const filas = await candidatosDelResumen(db, tenantId, hoy);

  // SE CUENTAN LAS TRES COSAS porque las tres se preguntan: cuantas
  // dosis, cuantas mascotas y cuantos duenos. Una mascota con dos
  // vacunas quitadas es UNA mascota, no dos, y decir «2 mascotas» seria
  // un numero que no coincide con la lista de al lado.
  const porMotivo = new Map<
    string,
    { dosis: number; mascotas: Set<string>; duenos: Set<string> }
  >();
  for (const f of filas) {
    if (f.motivo_exclusion === null) continue;
    let acc = porMotivo.get(f.motivo_exclusion);
    if (!acc) {
      acc = { dosis: 0, mascotas: new Set(), duenos: new Set() };
      porMotivo.set(f.motivo_exclusion, acc);
    }
    acc.dosis += 1;
    acc.mascotas.add(f.paciente_id);
    acc.duenos.add(f.propietario_id);
  }

  return [...porMotivo.entries()]
    .map(([motivo, a]) => ({
      motivo,
      // UN MOTIVO QUE NO ESTE EN LA TABLA SE MUESTRA IGUAL, con su clave.
      // Es lo que pasaria si manana se agrega un cuarto caso al CASE y se
      // olvida la etiqueta: mejor una clave fea en pantalla que una fila
      // que desaparece.
      etiqueta: MOTIVOS_DE_EXCLUSION[motivo] ?? motivo,
      dosis: a.dosis,
      mascotas: a.mascotas.size,
      duenos: a.duenos.size,
    }))
    .sort((x, y) => y.dosis - x.dosis);
}

export async function colaDeResumenes(
  db: EjecutorSql,
  tenantId: string,
  opciones?: { hoy?: string }
): Promise<DuenoConPendientes[]> {
  const hoy = opciones?.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const r = { rows: await candidatosDelResumen(db, tenantId, hoy) };

  const porDueno = new Map<string, DuenoConPendientes>();
  for (const f of r.rows) {
    // LA COLA SE QUEDA CON LO QUE NO TIENE MOTIVO DE EXCLUSION.
    //
    // Los tres filtros que antes estaban en el WHERE ahora son la columna
    // «motivo_exclusion», y se aplican aca. El resultado de esta funcion
    // es EXACTAMENTE el mismo que antes --la conjuncion de los mismos
    // tres predicados--, y asi la lista de excluidos sale de la misma
    // consulta en vez de una copia que un dia diga otra cosa.
    //
    // ESTA LINEA ES LA QUE NO PUEDE FALTAR. Sin ella, el job de las 10:00
    // le escribiria a todos los que la clinica quito, a los que esperan
    // revision y a los que ya recibieron aviso ayer.
    if (f.motivo_exclusion !== null) continue;

    let d = porDueno.get(f.propietario_id);
    if (!d) {
      d = {
        propietarioId: f.propietario_id,
        cliente: f.cliente,
        email: f.email,
        telefono: f.telefono,
        primerAvisoEn: f.primer_aviso_en,
        mascotas: [],
        fechaMasCercana: f.fecha,
      };
      porDueno.set(f.propietario_id, d);
    }
    if (f.fecha > d.fechaMasCercana) d.fechaMasCercana = f.fecha;

    let m = d.mascotas.find((x) => x.pacienteId === f.paciente_id);
    if (!m) {
      m = { pacienteId: f.paciente_id, nombre: f.paciente, pendientes: [] };
      d.mascotas.push(m);
    }
    const frase = frasePendiente({
      tipo: f.tipo,
      vacuna: f.vacuna,
      subtipo: f.subtipo,
      fecha: f.fecha,
      fechaAplicacion: f.fecha_aplicacion,
      vencido: f.vencido,
    });

    // LA MISMA DOSIS NO SE DICE DOS VECES.
    //
    // Reporte de Fiorela del 14 de diciembre sobre el mensaje de Vitto:
    // «la vacuna anual (múltiple+tos+rabia), pendiente desde el 20 de
    // septiembre de 2026» aparecía **dos veces seguidas** en el mismo
    // correo.
    //
    // No era un caso suelto. Medido en producción ese día, en Medicavet:
    //
    //     grupos de preventivos vigentes repetidos .... 265
    //     filas de más .............................. 270
    //     mascotas afectadas ........................ 233
    //
    // La importación de Digital Vet dejó la misma aplicación cargada dos
    // y hasta cuatro veces: misma mascota, misma serie de vacuna, misma
    // fecha de próxima dosis. `preventivos_vigentes` las devuelve todas
    // --son filas distintas, ninguna cubre a la otra porque la
    // contención pide `fecha_aplicacion >`-- y el mensaje las listaba una
    // por una.
    //
    // SE DEDUPLICA POR LA FRASE, no por el id ni por la serie. La frase
    // es exactamente lo que el dueño lee: si dos pendientes producen el
    // mismo texto, decirlo dos veces no le agrega ni un dato. Y al revés,
    // dos pendientes que se leen distinto son dos cosas distintas aunque
    // compartan serie --«pendiente desde el 20 de septiembre» y
    // «recomendada para el 18 de diciembre» son dos avisos--.
    //
    // ESTO NO ARREGLA LOS DATOS, y a propósito: las 270 filas de más
    // siguen ahí, visibles en la ficha, y limpiarlas es borrar registros
    // clínicos reales de Medicavet. Lo que se arregla es que el cliente
    // no reciba un correo que se repite. La limpieza va aparte, contada y
    // aprobada.
    if (m.pendientes.some((p) => p.frase === frase)) continue;

    m.pendientes.push({
      cuidadoId: f.cuidado_id,
      pacienteId: f.paciente_id,
      paciente: f.paciente,
      // EL TIPO REAL, NO «lo que no es vacuna es desparasitación».
      //
      // Acá decía `f.tipo === "vacunacion" ? "vacunacion" : "desparasitacion"`,
      // que con dos tipos era verdad y con tres dejó de serlo en silencio:
      // la limpieza dental entraba en la cola etiquetada como
      // desparasitación. No rompía el correo —la frase se arma antes, con
      // el tipo correcto— pero cualquiera que filtre por tipo, como la
      // pantalla de «Lo que se enviaría», vería la categoría equivocada.
      // Lo encontró el verificador del punto 27.
      tipo: f.tipo as PendienteDePaciente["tipo"],
      frase,
      fecha: f.fecha,
      vencido: f.vencido,
    });
  }

  // LA FECHA MÁS CERCANA A HOY PRIMERO. Ver el encabezado.
  return [...porDueno.values()].sort((a, b) =>
    a.fechaMasCercana < b.fechaMasCercana ? 1 : a.fechaMasCercana > b.fechaMasCercana ? -1 : 0
  );
}

export interface ResultadoDeLaTanda {
  /** Cuántos dueños tenía la cola antes de cortar la tanda. */
  enCola: number;
  /** Cuántos entraron en la tanda de hoy. */
  enviados: number;
  /** De esos, cuántos recibían su primer correo. */
  primerContacto: number;
  /** El tamaño de tanda que se usó. */
  porDia: number;
  /** Cuántos días tardaría la cola completa a este ritmo. */
  diasParaTerminar: number;
}

/**
 * Manda la tanda de hoy.
 *
 * NO DECIDE SI EL CORREO SALE. Eso es de `emitirNotificacion`, que
 * consulta el modo de arranque —la marca de migración, la fecha de
 * corte, el modo piloto— y el consentimiento, y que deja el registro
 * igual cuando el envío queda bloqueado. Acá solo se decide A QUIÉN le
 * toca hoy y QUÉ dice el mensaje.
 *
 * Por eso esto se puede correr con los correos apagados y los números
 * salen iguales: lo que no sale es el correo.
 */
/**
 * EL ASUNTO, EL RESUMEN Y LOS DATOS DE LA PLANTILLA — en un solo lugar.
 *
 * Lo llaman el envío de verdad y la vista previa del lunes. Si cada uno
 * armara el suyo, la vista previa mostraría un mensaje y saldría otro —y
 * entonces no serviría para aprobar nada, que es para lo único que se
 * pidió.
 *
 * `esPrimerContacto` sale de `primerAvisoEn`: NULL quiere decir que a
 * este cliente nunca se le escribió, y el correo entonces se presenta
 * antes de pedirle nada.
 */
export function textoDelResumen(
  d: DuenoConPendientes,
  clinica: { nombreClinica: string; telefonoClinica: string | null }
): {
  asunto: string;
  contenido: string;
  datosCorreo: {
    nombreCliente: string;
    nombreClinica: string;
    telefonoClinica: string | null;
    esPrimerContacto: boolean;
    mascotas: Array<{ nombre: string; pendientes: string[] }>;
  };
} {
  return {
    asunto:
      d.mascotas.length > 1
        ? "Cuidados pendientes de sus mascotas"
        : `Cuidados pendientes de ${d.mascotas[0]?.nombre ?? ""}`.trim(),
    contenido: d.mascotas
      .map((m) => `${m.nombre}: ${m.pendientes.map((x) => x.frase).join("; ")}.`)
      .join(" "),
    datosCorreo: {
      nombreCliente: primerNombre(d.cliente),
      nombreClinica: clinica.nombreClinica,
      telefonoClinica: clinica.telefonoClinica,
      esPrimerContacto: d.primerAvisoEn === null,
      mascotas: d.mascotas.map((m) => ({
        nombre: m.nombre,
        pendientes: m.pendientes.map((x) => x.frase),
      })),
    },
  };
}

/**
 * El nombre y el teléfono con los que firma la clínica.
 *
 * Lo necesitan el envío y la vista previa, y es la misma consulta.
 */
export async function firmaDeLaClinica(
  db: EjecutorSql,
  tenantId: string
): Promise<{ nombreClinica: string; telefonoClinica: string | null }> {
  const r = await db.query<{ nombre: string; telefono: string | null }>(
    `SELECT nombre, telefono FROM tenants WHERE id = $1`,
    [tenantId]
  );
  return {
    nombreClinica: r.rows[0]?.nombre ?? "Su veterinaria",
    telefonoClinica: r.rows[0]?.telefono ?? null,
  };
}

export async function enviarTandaDeResumenes(
  db: EjecutorSql,
  tenantId: string,
  opciones?: { hoy?: string; limite?: number }
): Promise<ResultadoDeLaTanda> {
  const cola = await colaDeResumenes(db, tenantId, { hoy: opciones?.hoy });
  const porDia =
    opciones?.limite ??
    (await politicaNumero(db as PoolClient, tenantId, POLITICA_DUENOS_POR_DIA));
  const tanda = cola.slice(0, porDia);

  const { nombreClinica, telefonoClinica } = await firmaDeLaClinica(db, tenantId);

  let primerContacto = 0;
  for (const d of tanda) {
    const esPrimerContacto = d.primerAvisoEn === null;
    if (esPrimerContacto) primerContacto++;

    const notificacionId = await emitirNotificacion(db, {
      automatico: true,
      tenantId,
      tipo: "resumen_preventivos",
      destinatarioTipo: "propietario",
      destinatarioId: d.propietarioId,
      // EL PACIENTE DE LA PRIMERA MASCOTA, y no ninguno: el modo piloto
      // decide por paciente —«¿lo atendió la doctora del piloto?»— y un
      // aviso sin paciente no se puede atribuir, así que lo frena. Con
      // varias mascotas, la del primer pendiente es la que manda.
      pacienteId: d.mascotas[0]?.pacienteId ?? null,
      ...textoDelResumen(d, { nombreClinica, telefonoClinica }),
    });

    // QUÉ ENTRÓ EN ESTE RESUMEN. Se escribe SIEMPRE, también cuando el
    // envío quedó bloqueado: lo que la clínica necesita saber es por qué
    // preventivo ya hubo un intento, y un intento bloqueado también
    // cuenta —si no, el mismo cliente volvería a entrar en la tanda de
    // mañana con el mismo bloqueo—.
    for (const m of d.mascotas) {
      for (const p of m.pendientes) {
        await db.query(
          `INSERT INTO notificacion_preventivos
             (tenant_id, notificacion_id, cuidado_preventivo_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (notificacion_id, cuidado_preventivo_id) DO NOTHING`,
          [tenantId, notificacionId, p.cuidadoId]
        );
      }
    }
  }

  return {
    enCola: cola.length,
    enviados: tanda.length,
    primerContacto,
    porDia,
    diasParaTerminar: porDia > 0 ? Math.ceil(cola.length / porDia) : 0,
  };
}

/**
 * El primer nombre, para el saludo.
 *
 * «Hola María Fernanda Rodríguez Alpízar,» suena a carta del banco.
 */
// EL NOMBRE DEL SALUDO VIVE EN `nombreDePila.ts`, no aca.
//
// Esta funcion cortaba por espacios y devolvia el nombre tal como esta
// en la base: «Hola TATIANA», porque la migracion de Digital Vet trae
// los nombres en mayusculas. Era una de siete copias de la misma linea.
function primerNombre(nombre: string): string {
  return nombreDePila(nombre) || nombre;
}

export interface ClientePorRecuperar {
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  mascotas: number;
  pendientes: number;
  /** La fecha más reciente de lo que debe: cuánto hace que se fue. */
  masReciente: string;
  /**
   * La última vez que este cliente dio señales de vida: una atención,
   * una venta o una cita completada.
   *
   * SE LLAMA «ACTIVIDAD» Y NO «VISITA» porque es lo que mide. La
   * columna anterior se llamaba `ultimaVisita` y solo miraba
   * atenciones: un cliente que pasó a comprar alimento el mes pasado
   * salía con «sin registro».
   */
  ultimaActividad: string | null;
  /**
   * En qué quedó la última llamada, si alguien ya llamó — hallazgo 6.
   *
   * Sale de `crm_tareas` con `origen = 'por_recuperar'` (ver
   * `crm/seguimientoPorRecuperar.ts`). `null` es «nadie llamó todavía»,
   * que es distinto de «llamamos y no contesta» y la pantalla lo
   * distingue.
   */
  seguimiento: { resultado: string; cuando: string; quien: string | null } | null;
  /**
   * Lo que gasto en toda su historia, con la unica definicion de ingreso
   * del sistema (ver la subconsulta). Sirve para decidir a quien llamar
   * primero: recuperar a un cliente de dos millones no cuesta lo mismo
   * que recuperar a uno de doce mil.
   */
  gastado: number;
  /**
   * QUIÉN TIENE LA LLAMADA ABIERTA, o `null` si no la tiene nadie.
   *
   * Es distinto del seguimiento: el seguimiento es en qué quedó una
   * llamada que YA se hizo; esto es una llamada repartida y todavía sin
   * hacer.
   *
   * Lo encontré mirando la pantalla después de repartir cuatro llamadas:
   * el aviso decía «4 llamadas asignadas» y las cuatro filas seguían
   * diciendo «sin llamar». Repartir sirve para que dos personas no
   * llamen al mismo cliente, y eso no se cumple si la lista no dice que
   * la llamada ya tiene dueño.
   */
  asignadaA: string | null;
}

/** Una página de la lista, con cuántos hay en total. */
export interface PaginaPorRecuperar {
  filas: ClientePorRecuperar[];
  total: number;
  pagina: number;
  porPagina: number;
  /**
   * LAS ESPECIES QUE EXISTEN, para que el filtro ofrezca lo que hay.
   *
   * `pacientes.especie` es texto libre y los datos vienen migrados: hay
   * «Canino», «canino», «Perro» y «CANINO» en la misma base. Una lista
   * fija de tres opciones escrita en la pantalla sería la cuarta copia
   * del mismo dato, y encima filtraría de menos —el que escribió
   * «Perro» no entraría en «canino»—.
   *
   * Así que la lista sale de la base. Si mañana aparece una especie
   * nueva, el filtro la ofrece sin que nadie toque código.
   */
  especiesDisponibles: string[];
}

/**
 * LOS CLIENTES QUE EL CORREO AUTOMÁTICO YA NO ALCANZA.
 *
 * Todo lo que deben venció hace más que el tope de antigüedad. No
 * reciben recordatorio —escribirle a alguien por una vacuna de hace dos
 * años no es un recordatorio— y aparecen acá para que alguien los
 * llame, que es lo que puede funcionar.
 *
 * LA CONDICIÓN ES «TODO», no «algo»: un cliente con una vacuna de hace
 * dos años y otra de hace tres meses SÍ recibe el resumen, y entonces no
 * es un cliente a recuperar, es un cliente al que se le está escribiendo.
 * Aparecer en las dos listas haría que la clínica lo llame y le escriba
 * por lo mismo.
 *
 * Y TAMPOCO ENTRA QUIEN SIGUE VINIENDO. Un cliente con una atención, una
 * venta o una cita completada dentro del tope no es un cliente a
 * recuperar por más vieja que sea su vacuna: es un cliente activo con
 * algo atrasado, y ya recibe su recordatorio (ver
 * `CLIENTE_CON_ACTIVIDAD_RECIENTE`). Era el caso de Andrés Vidal Ortega,
 * que aparecía en esta lista con su última visita en septiembre de 2026.
 */
/**
 * CUANDO VINO POR ULTIMA VEZ, en una sola expresion.
 *
 * Es lo mas reciente entre una atencion, una cuenta de caja no anulada y
 * una cita completada. Vive en una constante porque la leen DOS lugares
 * de la misma consulta —la columna que se muestra y el filtro de rango
 * del punto 22— y dos copias serian dos definiciones de «ultima
 * actividad» a tres lineas de distancia.
 *
 * Es tambien la razon por la que la columna dejo de llamarse
 * `ultimaVisita`: un cliente que paso a comprar alimento el mes pasado
 * salia con «sin registro».
 */
/**
 * LO QUE EL CLIENTE GASTO EN TODA SU HISTORIA.
 *
 * Usa INGRESO_CARGO de finanzas/costos.ts, que es la unica definicion de
 * ingreso del sistema desde D-022, y no una suma parecida escrita aca.
 * La diferencia no es cosmetica: esa expresion suma el valor reconocido
 * de los consumos de paquetes prepagados. Sin ese LEFT JOIN, un cliente
 * que pago un paquete de diez banios y consumio ocho apareceria gastando
 * menos de lo que gasto, y la lista lo pondria en la categoria
 * equivocada.
 *
 * Era el octavo consumidor de esa definicion; ayer se unificaron siete.
 */
const GASTO_HISTORICO = `
  (SELECT COALESCE(sum(${INGRESO_CARGO}), 0)
     FROM vta_cargos c
     JOIN vta_cuentas cu2 ON cu2.id = c.cuenta_id
     LEFT JOIN fid_paquete_consumos pc ON pc.cargo_id = c.id
    WHERE cu2.propietario_id = pr.id
      AND cu2.estado <> 'anulada'
      AND c.anulado_en IS NULL)`;

const ULTIMA_ACTIVIDAD = `
  greatest(
    (SELECT max(a.creado_en)::date
       FROM atenciones a JOIN pacientes p2 ON p2.id = a.paciente_id
      WHERE p2.propietario_id = pr.id),
    (SELECT max(COALESCE(cu.cerrada_en, cu.abierta_en))::date
       FROM vta_cuentas cu
      WHERE cu.propietario_id = pr.id AND cu.estado <> 'anulada'),
    (SELECT max(ci.fecha)
       FROM citas ci JOIN pacientes p3 ON p3.id = ci.paciente_id
      WHERE p3.propietario_id = pr.id AND ci.estado = 'completada')
  )`;

export async function clientesPorRecuperar(
  db: EjecutorSql,
  tenantId: string,
  opciones?: {
    hoy?: string;
    /** Nombre o teléfono. Vacío trae todo. */
    texto?: string;
    pagina?: number;
    /** 25 en la pantalla; la exportación pide todo con un número grande. */
    porPagina?: number;
    /**
     * LOS CUATRO FILTROS DEL PUNTO 22 (cola C).
     *
     * Para qué sirven, que es lo que decide cuáles son: la clínica no
     * llama a 234 personas, llama a las que vale la pena llamar. Y «vale
     * la pena» se decide con estas cuatro cosas:
     *
     *   · la ESPECIE, porque la campaña de vacunación felina no le habla
     *     a los perros;
     *   · cuánto hace que no viene (`actividadDesde`/`actividadHasta`),
     *     porque el que se fue hace cuatro meses y el que se fue hace
     *     cuatro años no son el mismo problema;
     *   · cuánto GASTÓ en total, porque recuperar a un cliente de dos
     *     millones no cuesta lo mismo que recuperar a uno de doce mil;
     *   · cuántos PENDIENTES tiene, porque tres vacunas atrasadas es una
     *     conversación distinta de una.
     */
    especies?: string[];
    /** Última actividad DESDE esta fecha (los que volvieron más tarde). */
    actividadDesde?: string | null;
    /** Última actividad HASTA esta fecha (los que no vuelven desde antes). */
    actividadHasta?: string | null;
    gastoMinimo?: number | null;
    pendientesMinimo?: number | null;
  }
): Promise<PaginaPorRecuperar> {
  const hoy = opciones?.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const meses = await politicaNumero(db as PoolClient, tenantId, POLITICA_ANTIGUEDAD);
  const texto = (opciones?.texto ?? "").trim();
  const pagina = Math.max(1, Math.floor(opciones?.pagina ?? 1));
  const porPagina = Math.max(1, Math.min(5000, Math.floor(opciones?.porPagina ?? 25)));

  const r = await db.query<{
    propietario_id: string;
    cliente: string;
    email: string | null;
    telefono: string | null;
    mascotas: string;
    pendientes: string;
    mas_reciente: string;
    ultima_actividad: string | null;
    seg_resultado: string | null;
    seg_cuando: string | null;
    seg_quien: string | null;
    asignada_a: string | null;
    gastado: string | null;
    total: string;
  }>(
    `SELECT pr.id AS propietario_id, pr.nombre AS cliente, pr.email, pr.telefono,
            count(DISTINCT pv.paciente_id)::text AS mascotas,
            count(*)::text AS pendientes,
            max(pv.fecha_proxima_recomendada)::text AS mas_reciente,
            -- LA MISMA DEFINICIÓN QUE EL CRITERIO, no solo las
            -- atenciones. Si la columna mostrara una cosa y el filtro
            -- usara otra, la pantalla diría «sin registro» de un cliente
            -- excluido por tener una compra.
            ${ULTIMA_ACTIVIDAD}::text AS ultima_actividad,
            -- EL SEGUIMIENTO DE LA LLAMADA, de «crm_tareas». Es una
            -- subconsulta y no un JOIN porque la lista está agrupada por
            -- cliente: un JOIN multiplicaría las filas de preventivos
            -- por las tareas y los conteos de arriba saldrían mal.
            (SELECT t.resultado FROM crm_tareas t
              WHERE t.tenant_id = pr.tenant_id AND t.propietario_id = pr.id
                AND t.origen = 'por_recuperar'
              ORDER BY t.creado_en DESC LIMIT 1) AS seg_resultado,
            (SELECT COALESCE(t.cerrada_en, t.creado_en)::date::text FROM crm_tareas t
              WHERE t.tenant_id = pr.tenant_id AND t.propietario_id = pr.id
                AND t.origen = 'por_recuperar'
              ORDER BY t.creado_en DESC LIMIT 1) AS seg_cuando,
            (SELECT per.nombre FROM crm_tareas t
               LEFT JOIN personas per ON per.id = t.responsable_id
              WHERE t.tenant_id = pr.tenant_id AND t.propietario_id = pr.id
                AND t.origen = 'por_recuperar'
              ORDER BY t.creado_en DESC LIMIT 1) AS seg_quien,
            -- QUIÉN TIENE LA LLAMADA ABIERTA. Mira solo las SIN CERRAR,
            -- que es lo que distingue «alguien la va a hacer» de
            -- «alguien ya la hizo».
            (SELECT COALESCE(per.nombre, 'alguien del equipo') FROM crm_tareas t
               LEFT JOIN personas per ON per.id = t.responsable_id
              WHERE t.tenant_id = pr.tenant_id AND t.propietario_id = pr.id
                AND t.origen = 'por_recuperar'
                AND t.cerrada_en IS NULL
              ORDER BY t.creado_en DESC LIMIT 1) AS asignada_a,
            -- EL GASTO HISTORICO del cliente (punto 22), con la UNICA
            -- definicion de ingreso del sistema.
            --
            -- Usa INGRESO_CARGO de finanzas/costos.ts, que es la que
            -- quedo despues de D-022, y no una suma parecida escrita
            -- aca. La diferencia no es cosmetica: esa expresion suma
            -- fid_paquete_consumos.valor_reconocido, que es el valor
            -- de lo que se consume de un paquete prepagado. Sin ese
            -- LEFT JOIN, un cliente que pago un paquete de diez banos y
            -- consumio ocho apareceria gastando menos de lo que gasto, y
            -- la lista de recuperacion lo pondria en la categoria
            -- equivocada.
            --
            -- Era el octavo consumidor de esa definicion; ayer se
            -- unificaron siete.
            ${GASTO_HISTORICO}::text AS gastado,
            -- EL TOTAL VIAJA CON LAS FILAS. Contar aparte obligaría a
            -- repetir el HAVING y el filtro de actividad reciente en una
            -- segunda consulta, y el día que uno cambie, la pantalla
            -- diría «234 clientes» mostrando otra cantidad.
            count(*) OVER ()::text AS total
       FROM preventivos_vigentes pv
       JOIN pacientes pa ON pa.id = pv.paciente_id
       JOIN propietarios pr ON pr.id = pa.propietario_id
      WHERE pv.tenant_id = $1
        AND pv.fecha_proxima_recomendada <= $2::date
        -- FUERA LOS QUE SIGUEN VINIENDO. Va en el WHERE y no en el
        -- HAVING porque no depende del agrupado: es del cliente.
        AND NOT ${CLIENTE_CON_ACTIVIDAD_RECIENTE}
        -- LA BÚSQUEDA, por nombre o teléfono. Con 234 clientes, buscar
        -- al que acaba de llamar es más rápido que paginar hasta él.
        AND ($4 = ''
             OR inmutable_unaccent(lower(pr.nombre)) LIKE '%' || inmutable_unaccent(lower($4)) || '%'
             OR COALESCE(pr.telefono, '') LIKE '%' || $4 || '%')
        -- LA ESPECIE ES DE ALGUNA DE SUS MASCOTAS, no de todas: un
        -- cliente con un perro y un gato entra en la campana felina
        -- porque tiene un gato. Exigir que TODAS sean de la especie
        -- dejaria afuera a los clientes de varias mascotas, que son los
        -- que mas vale recuperar.
        AND ($7::text[] IS NULL OR EXISTS (
              SELECT 1 FROM pacientes pe
               WHERE pe.propietario_id = pr.id
                 AND lower(COALESCE(pe.especie, '')) = ANY($7::text[])))
      GROUP BY pr.id, pr.nombre, pr.email, pr.telefono, pr.tenant_id
      -- «TODO lo que debe es más viejo que el tope»: se compara el MÁS
      -- RECIENTE de sus pendientes contra el tope. Si el más reciente ya
      -- está fuera, todos lo están.
     HAVING max(pv.fecha_proxima_recomendada) < $2::date - ($3::int || ' months')::interval
        -- LOS TRES QUE DEPENDEN DEL AGRUPADO van en el HAVING: el conteo
        -- de pendientes se calcula sobre el grupo, y el gasto y la
        -- ultima actividad son expresiones del cliente que no se pueden
        -- nombrar por su alias en el WHERE.
        AND ($8::int IS NULL OR count(*) >= $8::int)
        AND ($9::numeric IS NULL OR ${GASTO_HISTORICO} >= $9::numeric)
        -- EL RANGO DE ULTIMA ACTIVIDAD. Un cliente SIN NINGUNA actividad
        -- registrada no entra en ningun rango: no se sabe cuando vino, y
        -- meterlo en «se fue hace mas de un anio» seria inventarlo. El
        -- greatest da NULL ahi, y una comparacion con NULL es falsa,
        -- asi que queda afuera por si misma.
        AND ($10::date IS NULL OR ${ULTIMA_ACTIVIDAD} >= $10::date)
        AND ($11::date IS NULL OR ${ULTIMA_ACTIVIDAD} <= $11::date)
      ORDER BY max(pv.fecha_proxima_recomendada) DESC
      LIMIT $5 OFFSET $6`,
    [
      tenantId,
      hoy,
      meses,
      texto,
      porPagina,
      (pagina - 1) * porPagina,
      opciones?.especies && opciones.especies.length > 0
        ? opciones.especies.map((e) => e.toLowerCase())
        : null,
      opciones?.pendientesMinimo ?? null,
      opciones?.gastoMinimo ?? null,
      opciones?.actividadDesde ?? null,
      opciones?.actividadHasta ?? null,
    ]
  );

  // LAS ESPECIES QUE HAY, en minúsculas y sin repetir.
  //
  // NO LAS FILTRA LA SELECCIÓN ACTUAL a propósito: si elegir «felino»
  // dejara el selector con «felino» como única opción, no habría forma
  // de volver a «canino» sin recargar.
  const espec = await db.query(
    `SELECT DISTINCT lower(especie) AS especie
       FROM pacientes
      WHERE tenant_id = $1
        AND estado = 'activo'
        AND COALESCE(especie, '') <> ''
      ORDER BY 1`,
    [tenantId]
  );

  return {
    filas: r.rows.map((f) => ({
      propietarioId: f.propietario_id,
      cliente: f.cliente,
      email: f.email,
      telefono: f.telefono,
      mascotas: Number(f.mascotas),
      pendientes: Number(f.pendientes),
      masReciente: f.mas_reciente,
      ultimaActividad: f.ultima_actividad,
      gastado: Number(f.gastado ?? 0),
      asignadaA: f.asignada_a,
      seguimiento: f.seg_resultado
        ? {
            resultado: f.seg_resultado,
            cuando: f.seg_cuando ?? "",
            quien: f.seg_quien,
          }
        : null,
    })),
    // SIN FILAS NO HAY VENTANA, así que el total es cero: `count(*)
    // OVER ()` no devuelve nada cuando el conjunto está vacío.
    total: Number(r.rows[0]?.total ?? 0),
    pagina,
    porPagina,
    especiesDisponibles: espec.rows.map((f) => f.especie),
  };
}
