import { PoolClient } from "pg";
import { hoyEnLaClinica } from "../fecha";
import { DIAS_DE_SALIDA, horaDeSalidaDe } from "../jobs/notificaciones.job";
import { politicaNumero } from "../clinica/politicas";
import { puedeEnviar } from "../crm/consentimientos";
import {
  POLITICA_DUENOS_POR_DIA,
  colaDeResumenes,
  excluidosDelResumen,
  firmaDeLaClinica,
  textoDelResumen,
} from "./resumenPreventivos";
import { construirCorreo } from "../correos";
import { resolverMarca } from "../marcaCorreo";
import { enviarEmail } from "../email";
import { topeSemanal } from "./topeDeFrecuencia";

// ---------------------------------------------------------------------
// LA VISTA PREVIA DEL ENVÍO — pedido para el lunes 14
// ---------------------------------------------------------------------
//
// «La lista exacta de lo que se enviaría, de vacunas y de
// desparasitaciones», antes de encender nada.
//
// DOS FUNCIONES PRESTADAS, CERO CRITERIOS PROPIOS:
//
//   · `colaDeResumenes` arma QUIÉNES entran. Es la misma cola que usa el
//     envío real: los interruptores por tipo, la ventana de aviso, el
//     tope de antigüedad con su excepción y el agrupado por dueño salen
//     de ahí, no de acá.
//   · `puedeEnviar` decide SI SALE Y POR DÓNDE. Es el punto único por el
//     que pasa todo envío, y es quien aplica el consentimiento, el dato
//     de contacto, la franja horaria y —lo nuevo— el tope de un mensaje
//     por semana por cliente.
//
// Una vista previa que calcula por su cuenta es una vista previa que
// puede decir una cosa y mandar otra, y entonces no sirve para aprobar
// nada — que es justamente para lo que se pidió. Por eso acá no hay ni
// una regla: hay dos llamadas y el armado de la tabla.
//
// LO QUE SÍ AGREGA ES EL ORDEN DEL DÍA: en qué tanda caería cada
// cliente con el tope de dueños por día, y —lo que hasta hoy era un
// silencio— **qué mensajes se posponen por el tope de frecuencia**. El
// cliente simplemente no recibía nada y nadie sabía por qué.
// ---------------------------------------------------------------------

export type CanalDeEnvio = "correo" | "whatsapp" | "push";

/** Qué le pasa a este cliente mañana a la mañana. */
export type SuerteDelMensaje =
  /** Sale. */
  | "sale"
  /** Sale, pero más tarde: cayó fuera de la franja horaria. */
  | "sale_mas_tarde"
  /** Se pospone para la semana que viene por el tope de frecuencia. */
  | "pospuesto"
  /** No sale: sin consentimiento, sin contacto, duplicado. */
  | "no_sale";

export interface FilaDeVistaPrevia {
  propietarioId: string;
  cliente: string;
  email: string | null;
  telefono: string | null;
  suerte: SuerteDelMensaje;
  /** El canal que resolvió `puedeEnviar`. */
  canal: CanalDeEnvio;
  /** El dato de contacto al que iría, tal como lo devolvió el punto único. */
  destino: string | null;
  /**
   * Por qué le pasa lo que le pasa, en la frase que escribe el punto
   * único de envío. No se reescribe acá: la clínica tiene que leer el
   * mismo motivo que va a quedar en el registro.
   */
  porQue: string;
  /** El motivo técnico, para agrupar y para el verificador. */
  motivo: string | null;
  /** Cuántas dosis le entran a este cliente en UN solo mensaje. */
  dosis: number;
  mascotas: Array<{
    nombre: string;
    pendientes: Array<{ tipo: string; frase: string; fecha: string; vencido: boolean }>;
  }>;
  /** La fecha más cercana: la que ordena la cola. */
  fechaMasCercana: string;
  tramo: "vencido" | "vence_pronto";
  /** En qué tanda caería, con el tope de dueños por día. 0 = no sale. */
  tanda: number;
}

export interface VistaPreviaDelEnvio {
  hoy: string;
  filas: FilaDeVistaPrevia[];
  resumen: {
    /** Los que salen mañana, contando los reprogramados por la franja. */
    mensajes: number;
    mascotas: number;
    dosis: number;
    porCanal: Array<{ canal: CanalDeEnvio; n: number }>;
    pospuestos: number;
    /**
     * Los que no salen, con el porqué y cuántos.
     *
     * DESDE EL 15/12 TRAE LAS DOS CLASES DE EXCLUIDO, y antes solo una:
     *
     *   · los que `puedeEnviar` rechaza —sin consentimiento, duplicado—,
     *     que ya estaban porque llegan hasta acá;
     *   · los que la cola descarta antes —antirrepetido, quitados por la
     *     clínica, esperando revisión, sin contacto—, que NO estaban:
     *     salían del `WHERE` y por lo tanto no existían. El día del
     *     arranque la pantalla mostró 0 sin poder decir por qué.
     */
    fuera: Array<{ motivo: string; n: number }>;
  };
  /** El tope por día que está configurado, para que la pantalla lo diga. */
  duenosPorDia: number;
  /** El tope de frecuencia vigente, para que la pantalla lo diga. */
  tope: { activo: boolean; diasEntreMensajes: number };
  /**
   * LOS INTERRUPTORES DE CLÍNICA › NOTIFICACIONES que esta cola obedece.
   *
   * POR QUÉ VAN EN LA VISTA PREVIA. Si «vacunación» está apagado, la
   * lista sale sin una sola vacuna y la pantalla no tiene cómo
   * explicarlo: parece que no hay nada pendiente. La ausencia por
   * configuración y la ausencia por falta de datos se ven iguales, y son
   * cosas distintas —una se arregla con un clic—.
   *
   * SALEN DE LA MISMA TABLA QUE CONSULTA `colaDeResumenes`
   * (`configuracion_notificaciones`), no de una segunda lectura en el
   * navegador: lo que la pantalla muestra es lo que la cola obedeció.
   */
  /**
   * DE QUÉ TANDA ESTAMOS HABLANDO — pedido de Miguel del 16/12.
   *
   * La pantalla mostraba siempre «hoy» y no decía si el envío de hoy YA
   * SALIÓ. El 16 de diciembre eso costó una decisión tomada sobre un dato
   * viejo: se aprobaron 18 avisos que habían salido cincuenta minutos
   * antes. Fiorela tiene que poder mirar **el próximo envío** antes de
   * que ocurra, y saber cuándo fue el último.
   */
  tanda: {
    /** La fecha que esta vista está calculando. */
    fecha: string;
    /** Si esa fecha es hoy en la zona de la clínica. */
    esHoy: boolean;
    /** Cuántos correos de recordatorio salieron hoy. 0 = todavía no. */
    enviadosHoy: number;
    /** El último, en hora de la clínica. NULL si hoy no salió ninguno. */
    ultimoEnvioHoy: string | null;
    /** La fecha del próximo envío automático (lunes a viernes). */
    proximoEnvio: string;
    /** La hora a la que sale, de la misma constante que el trabajo. */
    horaDeSalida: number;
  };
  interruptores: {
    vacunacionActivo: boolean;
    diasAvisoVacunacion: number;
    desparasitacionActivo: boolean;
    diasAvisoDesparasitacion: number;
    /**
     * El tercer tipo, desde la migración 313.
     *
     * FALTABA ACÁ Y NO EN LA COLA: el envío ya lo respetaba —está
     * encendido en Medicavet y los 18 recordatorios de limpieza de mañana
     * salen— pero «Qué está encendido» mostraba solo dos insignias, así
     * que la pantalla decía MENOS de lo que el sistema hace. Lo preguntó
     * Miguel el 16/12 justamente porque no lo veía.
     */
    limpiezaDentalActivo: boolean;
    diasAvisoLimpiezaDental: number;
  };
}

export async function vistaPreviaDelEnvio(
  db: PoolClient,
  tenantId: string,
  opciones?: { hoy?: string }
): Promise<VistaPreviaDelEnvio> {
  const hoy = opciones?.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const cola = await colaDeResumenes(db, tenantId, { hoy });
  // LOS QUE LA COLA DESCARTA, con su motivo. Misma consulta que la cola:
  // lo que una descarta es exactamente lo que la otra cuenta.
  const descartadosPorLaCola = await excluidosDelResumen(db, tenantId, { hoy });
  const duenosPorDia = await politicaNumero(db, tenantId, POLITICA_DUENOS_POR_DIA);
  const tope = await topeSemanal(db, tenantId);

  const cn = await db.query<{
    vacunacion_activo: boolean;
    dias_aviso_vacunacion: number;
    desparasitacion_activo: boolean;
    dias_aviso_desparasitacion: number;
    limpieza_dental_activo: boolean;
    dias_aviso_limpieza_dental: number;
  }>(
    `SELECT COALESCE(vacunacion_activo, true) AS vacunacion_activo,
            COALESCE(dias_aviso_vacunacion, 7) AS dias_aviso_vacunacion,
            COALESCE(desparasitacion_activo, true) AS desparasitacion_activo,
            COALESCE(dias_aviso_desparasitacion, 7) AS dias_aviso_desparasitacion,
            COALESCE(limpieza_dental_activo, true) AS limpieza_dental_activo,
            COALESCE(dias_aviso_limpieza_dental, 15) AS dias_aviso_limpieza_dental
       FROM configuracion_notificaciones WHERE tenant_id = $1`,
    [tenantId]
  );
  // SIN FILA, TODO ENCENDIDO: es el mismo COALESCE que hace la cola. Una
  // clínica que nunca abrió la pantalla de notificaciones recibe los
  // avisos, no se queda sin ellos.
  const interruptores = {
    vacunacionActivo: cn.rows[0]?.vacunacion_activo ?? true,
    diasAvisoVacunacion: Number(cn.rows[0]?.dias_aviso_vacunacion ?? 7),
    desparasitacionActivo: cn.rows[0]?.desparasitacion_activo ?? true,
    diasAvisoDesparasitacion: Number(cn.rows[0]?.dias_aviso_desparasitacion ?? 7),
    limpiezaDentalActivo: cn.rows[0]?.limpieza_dental_activo ?? true,
    diasAvisoLimpiezaDental: Number(cn.rows[0]?.dias_aviso_limpieza_dental ?? 15),
  };

  // LA TANDA: qué día es este, si el de hoy ya salió y cuándo es el
  // próximo. Todo en la zona de la clínica, no en la del servidor.
  const hoyDeVerdad = await hoyEnLaClinica(db, tenantId);
  const enviados = await db.query<{ n: string; ultimo: string | null }>(
    `SELECT count(*)::text AS n,
            to_char(max(enviado_en AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'
            )), 'HH24:MI') AS ultimo
       FROM correos_enviados
      WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'
        AND (enviado_en AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'
            ))::date = $2::date`,
    [tenantId, hoyDeVerdad]
  );

  // EL PRÓXIMO ENVÍO. Si hoy es día hábil y la hora todavía no pasó, es
  // hoy; si no, el siguiente día hábil. Los días y la hora salen de
  // `notificaciones.job`, que es de donde el trabajo los toma.
  const ahora = await db.query<{ h: number; dow: number }>(
    `SELECT EXTRACT(HOUR FROM (now() AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica')))::int AS h,
            EXTRACT(DOW FROM (now() AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica')))::int AS dow`,
    [tenantId]
  );
  // LA HORA LA DICE LA CLÍNICA (punto 8 del 16/12), y sale de la misma
  // función que usa el trabajo. Antes era la constante del código: si
  // alguien cambiaba la política, esta pantalla seguía prometiendo las
  // 10:00 y el correo salía a otra hora.
  const horaDeSalida = await horaDeSalidaDe(tenantId);
  const esHabil = (dow: number) => DIAS_DE_SALIDA.includes(dow);
  let proximo = new Date(`${hoyDeVerdad}T12:00:00Z`);
  let dow = ahora.rows[0].dow;
  const hoyTodaviaSirve = esHabil(dow) && ahora.rows[0].h < horaDeSalida;
  if (!hoyTodaviaSirve) {
    do {
      proximo.setUTCDate(proximo.getUTCDate() + 1);
      dow = proximo.getUTCDay();
    } while (!esHabil(dow));
  }

  const fuera = new Map<string, number>();
  const filas: FilaDeVistaPrevia[] = [];
  let enTanda = 0;
  let tanda = 1;

  for (const d of cola) {
    // EL MISMO PUNTO ÚNICO QUE EL ENVÍO, con `automatico: true` porque
    // esto es exactamente lo que va a correr el job de mañana. Sin esa
    // marca, la vista previa no vería el tope de frecuencia y diría que
    // sale un mensaje que no va a salir.
    const v = await puedeEnviar(db, {
      tenantId,
      propietarioId: d.propietarioId,
      pacienteId: d.mascotas[0]?.pacienteId ?? null,
      finalidad: "salud",
      tipo: "resumen_preventivos",
      automatico: true,
    });

    // LA FRANJA HORARIA NO ES UNA EXCLUSIÓN, y acá importa más que en
    // ningún lado: la pantalla se abre a cualquier hora, también a las
    // once de la noche. Si se contara como «no sale», la vista previa de
    // la madrugada diría que mañana no sale nada.
    const suerte: SuerteDelMensaje = v.puede
      ? "sale"
      : v.motivo === "fuera_de_horario"
        ? "sale_mas_tarde"
        : v.motivo === "tope_de_frecuencia"
          ? "pospuesto"
          : "no_sale";

    const saleMañana = suerte === "sale" || suerte === "sale_mas_tarde";
    if (!saleMañana) {
      const clave = v.motivo ?? "sin motivo";
      fuera.set(clave, (fuera.get(clave) ?? 0) + 1);
    }

    // LA TANDA SE CUENTA SOLO CON LO QUE DE VERDAD SALE. Un pospuesto no
    // ocupa un lugar del día: si lo contara, la tanda se llenaría con
    // mensajes que no se mandan y la clínica creería que el tope diario
    // está al límite cuando no lo está.
    if (saleMañana) {
      if (enTanda >= duenosPorDia) {
        tanda += 1;
        enTanda = 0;
      }
      enTanda += 1;
    }

    filas.push({
      propietarioId: d.propietarioId,
      cliente: d.cliente,
      email: d.email,
      telefono: d.telefono,
      suerte,
      canal: v.canal,
      destino: v.destino ?? null,
      porQue: v.puede
        ? `Sale por ${v.canal}${v.canalAlternativo ? " (no es su canal preferido)" : ""}.`
        : (v.explicacion ?? v.motivo ?? "No se puede enviar."),
      motivo: v.puede ? null : (v.motivo ?? null),
      dosis: d.mascotas.reduce((a, m) => a + m.pendientes.length, 0),
      mascotas: d.mascotas.map((m) => ({
        nombre: m.nombre,
        pendientes: m.pendientes.map((p) => ({
          tipo: p.tipo,
          frase: p.frase,
          fecha: p.fecha,
          vencido: p.vencido,
        })),
      })),
      fechaMasCercana: d.fechaMasCercana,
      tramo: d.mascotas.some((m) => m.pendientes.some((p) => p.vencido))
        ? "vencido"
        : "vence_pronto",
      tanda: saleMañana ? tanda : 0,
    });
  }

  const salen = filas.filter((f) => f.suerte === "sale" || f.suerte === "sale_mas_tarde");
  const porCanal = new Map<CanalDeEnvio, number>();
  for (const f of salen) porCanal.set(f.canal, (porCanal.get(f.canal) ?? 0) + 1);

  return {
    hoy,
    tanda: {
      fecha: hoy,
      esHoy: hoy === hoyDeVerdad,
      enviadosHoy: Number(enviados.rows[0].n),
      ultimoEnvioHoy: enviados.rows[0].ultimo,
      proximoEnvio: proximo.toISOString().slice(0, 10),
      horaDeSalida,
    },
    filas,
    duenosPorDia,
    tope,
    interruptores,
    resumen: {
      mensajes: salen.length,
      mascotas: salen.reduce((a, f) => a + f.mascotas.length, 0),
      dosis: salen.reduce((a, f) => a + f.dosis, 0),
      porCanal: [...porCanal.entries()].map(([canal, n]) => ({ canal, n })),
      pospuestos: filas.filter((f) => f.suerte === "pospuesto").length,
      // LOS DOS ORIGENES, EN UNA SOLA LISTA. La pantalla pregunta «¿y
      // los demás?», no «¿los demás de cuál de los dos filtros?».
      //
      // Los de la cola van PRIMERO porque son los numerosos: el día del
      // arranque eran 47 + 20 + 12 + 1 contra 0 de `puedeEnviar`.
      fuera: [
        ...descartadosPorLaCola.map((x) => ({ motivo: x.etiqueta, n: x.dosis })),
        ...[...fuera.entries()].map(([motivo, n]) => ({ motivo, n })),
      ],
    },
  };
}

// ---------------------------------------------------------------------
// EL MENSAJE, CON LAS VARIABLES PUESTAS — pedido para el lunes 14
// ---------------------------------------------------------------------
//
// «Vista previa de los mensajes con variables.» No una plantilla con
// `{{nombre}}` adentro: el correo tal como lo va a abrir el cliente, con
// su nombre, sus mascotas y sus dosis.
//
// SE ARMA CON LAS MISMAS DOS FUNCIONES QUE EL ENVÍO —`textoDelResumen`
// para los datos y `construirCorreo` para la plantilla— y con la marca
// que resuelve `resolverMarca`, que es la que decide si el encabezado
// lleva el logo de la clínica o el nombre en texto. Nada de esto se
// reescribe acá; si se reescribiera, la clínica aprobaría un correo y
// saldría otro.
//
// EL ENLACE DE BAJA VA DE MENTIRA, Y ES LO ÚNICO QUE NO ES REAL. El de
// verdad es un token de un solo uso de ESE cliente: ponerlo en una
// pantalla de la clínica es dejar que alguien de la clínica, probando,
// dé de baja a un cliente que no pidió nada. `construirCorreo` se niega
// a armar un recordatorio sin enlace, así que se le pasa uno que no
// lleva a ningún lado y la pantalla lo dice.
// ---------------------------------------------------------------------

/** Lo que se le pasa a `construirCorreo` en lugar del token real. */
export const ENLACE_DE_BAJA_DE_MUESTRA = "#enlace-de-baja-de-cada-cliente";

export interface MensajeDeEjemplo {
  propietarioId: string;
  cliente: string;
  destino: string | null;
  canal: CanalDeEnvio;
  asunto: string;
  /** El correo entero, listo para mirar. */
  html: string;
  /** La versión en texto plano, que es la que recibe quien no ve HTML. */
  texto: string;
  /** El resumen de una línea que queda en el registro de envíos. */
  contenido: string;
  suerte: SuerteDelMensaje;
  porQue: string;
}

export async function mensajeDeEjemplo(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  opciones?: { hoy?: string }
): Promise<MensajeDeEjemplo | null> {
  const hoy = opciones?.hoy ?? (await hoyEnLaClinica(db, tenantId));
  const cola = await colaDeResumenes(db, tenantId, { hoy });
  const d = cola.find((x) => x.propietarioId === propietarioId);
  if (!d) return null;

  const firma = await firmaDeLaClinica(db, tenantId);
  const { asunto, contenido, datosCorreo } = textoDelResumen(d, firma);
  const marca = await resolverMarca(db, "resumen_preventivos", tenantId);
  const armado = construirCorreo("resumen_preventivos", datosCorreo, marca, {
    enlaceBaja: ENLACE_DE_BAJA_DE_MUESTRA,
  });

  const v = await puedeEnviar(db, {
    tenantId,
    propietarioId,
    pacienteId: d.mascotas[0]?.pacienteId ?? null,
    finalidad: "salud",
    tipo: "resumen_preventivos",
    automatico: true,
  });

  return {
    propietarioId,
    cliente: d.cliente,
    destino: v.destino ?? null,
    canal: v.canal,
    asunto: armado.asunto,
    html: armado.html,
    texto: armado.texto,
    contenido,
    suerte: v.puede
      ? "sale"
      : v.motivo === "fuera_de_horario"
        ? "sale_mas_tarde"
        : v.motivo === "tope_de_frecuencia"
          ? "pospuesto"
          : "no_sale",
    porQue: v.puede
      ? `Sale por ${v.canal}.`
      : (v.explicacion ?? v.motivo ?? "No se puede enviar."),
  };
}

// ---------------------------------------------------------------------
// EL CORREO DE PRUEBA — pedido para el lunes 14
// ---------------------------------------------------------------------
//
// «Envío de prueba a vamzz2026@gmail.com»: el mismo correo que va a
// recibir el cliente, pero a una casilla nuestra, para mirarlo en un
// cliente de correo de verdad antes de encender nada.
//
// LA PUERTA LA PONE ESTA FUNCIÓN, y hay que decir por qué: el camino
// normal —`enviarNotificacionPorCorreo`— pasa por
// `veredictoDeDemostracion`, que en la clínica de demostración bloquea
// todo lo que no sea el código de acceso de la app. Acá se manda directo
// con `enviarEmail`, así que ese control NO corre, y dejar la decisión
// «sin control» sería la forma más fácil de mandarle un recordatorio de
// prueba a un cliente real de Medicavet.
//
// POR ESO SOLO SE ACEPTAN DOS DESTINOS:
//
//   · una dirección de `app_cli_correos_prueba` —la lista de casillas
//     nuestras, donde está vamzz2026@gmail.com—;
//   · el correo de la propia clínica (`tenants.email`), que es de quien
//     trabaja adentro, no de un cliente.
//
// Cualquier otra cosa se rechaza con el motivo escrito. No es una
// validación defensiva de más: es la única que hay en este camino.
//
// QUEDA REGISTRADO EN `correos_enviados` COMO LO QUE ES, con el tipo
// real del aviso y el motivo diciendo que fue una prueba. Un envío que
// no deja rastro es un envío que mañana nadie puede explicar.
// ---------------------------------------------------------------------

export interface ResultadoDePrueba {
  enviado: boolean;
  simulado: boolean;
  destino: string;
  asunto: string;
  /** Por qué no se mandó, cuando no se mandó. */
  motivo: string | null;
}

export async function enviarPruebaDelResumen(
  db: PoolClient,
  tenantId: string,
  datos: { propietarioId: string; a: string; hoy?: string }
): Promise<ResultadoDePrueba> {
  const destino = datos.a.trim().toLowerCase();

  const permitido = await db.query<{ de_la_lista: boolean; de_la_clinica: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM app_cli_correos_prueba WHERE email = $2) AS de_la_lista,
            EXISTS (SELECT 1 FROM tenants WHERE id = $1 AND lower(btrim(email)) = $2)
              AS de_la_clinica`,
    [tenantId, destino]
  );
  const { de_la_lista: deLaLista, de_la_clinica: deLaClinica } = permitido.rows[0];
  if (!deLaLista && !deLaClinica) {
    return {
      enviado: false,
      simulado: false,
      destino,
      asunto: "",
      motivo:
        "La prueba solo puede salir a una casilla nuestra (la lista de correos de prueba) o al " +
        "correo de la clínica. A cualquier otra dirección no se manda: sería mandarle un " +
        "recordatorio de prueba a una persona que no lo pidió.",
    };
  }

  const m = await mensajeDeEjemplo(db, tenantId, datos.propietarioId, { hoy: datos.hoy });
  if (!m) {
    return {
      enviado: false,
      simulado: false,
      destino,
      asunto: "",
      motivo: "Ese cliente no está en la cola de hoy, así que no hay mensaje que mandar.",
    };
  }

  const marca = await resolverMarca(db, "resumen_preventivos", tenantId);
  let simulado = false;
  let error: string | null = null;
  try {
    const r = await enviarEmail(destino, `[PRUEBA] ${m.asunto}`, m.texto, m.html, {
      nombreRemitente: marca.esComercio ? marca.nombre : null,
      replyTo: marca.replyTo,
      // LA BANDERA QUE CORRESPONDE A CADA DESTINO, y son dos campos
      // distintos a propósito: la casilla de prueba es nuestra, el correo
      // de la clínica es del personal. Reusar una para la otra haría que
      // un nombre dijera algo que el código no hace.
      aLaListaDePrueba: deLaLista,
      alPersonal: !deLaLista && deLaClinica,
    });
    simulado = r.simulado;
  } catch (err) {
    error = err instanceof Error ? err.message : "Error inesperado al mandar la prueba.";
  }

  await db.query(
    `INSERT INTO correos_enviados (tenant_id, destinatario, tipo, resultado, error)
     VALUES ($1, $2, 'resumen_preventivos', $3, $4)`,
    [
      tenantId,
      destino,
      error ? "fallido" : simulado ? "simulado" : "enviado",
      error ??
        `Prueba del recordatorio con los datos de ${m.cliente}, pedida desde la vista previa.`,
    ]
  );

  return {
    enviado: error === null,
    simulado,
    destino,
    asunto: `[PRUEBA] ${m.asunto}`,
    motivo: error,
  };
}
