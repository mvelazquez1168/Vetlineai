import { normalizarTexto } from "../crm/duplicados";
import { PANTALLA, normalizarRuta } from "../pantallas";

// ---------------------------------------------------------------------
// LAS EXPLICACIONES DE CADA SECCIÓN — prompt 16b, §2.
//
// POR QUÉ EXISTE, con el caso que lo pidió: estando en Finanzas ›
// Rentabilidad, frente a la matriz de volumen y margen, la pregunta
// «¿puede explicarme la interpretación de la matriz?» recibía un error
// en rojo. Justo ahí —una persona mirando un concepto que no conoce— es
// cuando el asesor más sirve. La dirección de una clínica no es experta
// en finanzas.
//
// ---------------------------------------------------------------------
// ES CONTENIDO ESCRITO, NO GENERADO. Y VIVE EN EL REPOSITORIO.
// ---------------------------------------------------------------------
//
// El prompt deja elegir entre el repositorio y la base. Va en el
// repositorio por tres razones concretas:
//
//   1. **Describe NUESTRAS pantallas.** Una clínica puede agregar sus
//      propias preguntas —por eso `agente_preguntas` está en la base—,
//      pero no puede tener su propia explicación de la matriz de
//      volumen y margen: la matriz es la misma para todas.
//   2. **Cambia con la pantalla que explica.** Si alguien renombra un
//      cuadrante o mueve una sección, el texto que la explica tiene que
//      cambiar en el mismo commit y revisarse en el mismo diff. Con el
//      texto en la base, la explicación queda vieja sin que nada falle.
//   3. **No hay migración para corregir una coma.**
//
// Cada explicación dice QUÉ ES, CÓMO SE LEE, QUÉ DECISIONES PERMITE y da
// UN EJEMPLO, y declara los diagnósticos que traen los valores de hoy:
// la respuesta del asesor es la explicación escrita + los números de
// esta clínica, calculados por el mismo diagnóstico que dibuja la
// pantalla. El modelo no inventa ninguno.
//
// ---------------------------------------------------------------------
// UNA EXPLICACIÓN CONTESTA AUNQUE NO HAYA DATOS
// ---------------------------------------------------------------------
//
// Es la diferencia con una pregunta de diagnóstico. «¿Qué servicios no
// son rentables?» sin datos no se puede contestar y el asesor lo dice.
// «¿Qué significa la matriz?» sin datos SÍ se contesta: el concepto
// existe igual, y una clínica que recién arranca es justo la que más
// necesita que alguien le explique qué va a ver.
// ---------------------------------------------------------------------

export interface Explicacion {
  /** Estable: lo usan el ícono «¿Qué significa?» y el banco de evaluación. */
  clave: string;
  /** Dónde está esta sección. Sale del catálogo de pantallas. */
  pantalla: string;
  titulo: string;
  queEs: string;
  comoSeLee: string;
  queDecisiones: string;
  ejemplo: string;
  /** El concepto que esta sección enseña, si tiene uno. */
  termino?: string;
  /** Los diagnósticos que traen los valores de hoy, en orden. */
  diagnosticos: string[];
  /** Hasta tres códigos del catálogo de preguntas, para seguir. */
  siguientes: string[];
  /**
   * El permiso que hace falta para EXPLICAR la sección. Sin él, el
   * ícono no se muestra.
   *
   * ES EL PERMISO DE LA PANTALLA, Y NO SIEMPRE EL DEL DIAGNÓSTICO, a
   * propósito: la voz del cliente se ve con `fidelizacion.ver_tablero`
   * y sus comentarios piden `voz_cliente.ver`. Quien ve el tablero
   * tiene que poder preguntar qué significa lo que está mirando; lo que
   * no puede es ver los comentarios. En ese caso la respuesta llega con
   * la explicación y sin cifras, y lo dice.
   */
  permiso?: string;
}

export const EXPLICACIONES: Explicacion[] = [
  // =====================================================================
  // INICIO — la primera pantalla del día
  // =====================================================================
  //
  // Es la pantalla que más gente abre y la última en tener explicación
  // escrita: hasta el 2026-12-02, «¿Qué estoy viendo aquí?» contestaba
  // «Todavía no tengo escrita la explicación de /inicio».
  //
  // LO QUE SE VE ACÁ DEPENDE DEL ROL Y DE LOS MÓDULOS ENCENDIDOS, y por
  // eso cada sección declara su permiso: en una clínica que todavía no
  // usa caja, «Cobrado hoy» no existe y en su lugar hay «Pacientes
  // activos». El filtro por permiso hace que el recorrido de la
  // pantalla sea el de QUIEN PREGUNTA, no el de un Inicio imaginario.
  {
    clave: "inicio.citas_de_hoy",
    pantalla: PANTALLA.inicio,
    titulo: "Citas de hoy",
    queEs:
      "Cuántas citas hay agendadas para hoy en la clínica, y cuántas de esas todavía no están " +
      "confirmadas. Es lo que hay en la agenda, no lo que ya se atendió.",
    comoSeLee:
      "El número grande son todas las citas del día. Abajo dice cuántas quedan sin confirmar, o " +
      "«Todas confirmadas». Una cita sin confirmar es la que más riesgo tiene de no presentarse.",
    queDecisiones:
      "Si quedan varias sin confirmar y el día está lleno, conviene confirmarlas antes de abrir. " +
      "Si el día está flojo, es el momento de ofrecer los controles que nadie agendó.",
    ejemplo:
      "«12 · 3 sin confirmar» quiere decir que la agenda de hoy puede terminar siendo de nueve.",
    termino: "cita por confirmar",
    diagnosticos: [],
    siguientes: ["agenda_controles_sin_agendar", "dias_y_horas_demanda"],
    permiso: "agenda.ver",
  },
  {
    clave: "inicio.sala_de_espera",
    pantalla: PANTALLA.inicio,
    titulo: "En sala de espera",
    queEs:
      "Cuántas personas llegaron y todavía no entraron a consulta. Se cuenta desde que alguien " +
      "marca la llegada en la agenda.",
    comoSeLee:
      "Es un número que tiene que bajar durante la mañana. Si sube y se queda arriba, está " +
      "entrando más gente de la que el consultorio puede atender a ese ritmo.",
    queDecisiones:
      "Sirve en el momento, no al cierre: con tres esperando y una consulta larga en curso, es " +
      "cuando se decide si entra alguien más o si se avisa de la demora.",
    ejemplo:
      "«3 · Llegaron y todavía no entran a consulta», con una sola persona atendiendo, son " +
      "cuarenta minutos de espera para el último.",
    termino: "llegada",
    diagnosticos: [],
    siguientes: ["inicio_lo_mas_urgente"],
    permiso: "agenda.ver",
  },
  {
    clave: "inicio.cobrado_hoy",
    pantalla: PANTALLA.inicio,
    titulo: "Cobrado hoy",
    queEs:
      "Lo que entró por caja hoy, con cuántos cobros fueron y cuántas cuentas quedan abiertas. " +
      "Aparece solo con el módulo de caja encendido; si no, en su lugar va «Pacientes activos».",
    comoSeLee:
      "Es lo COBRADO, no lo facturado ni lo vendido: una cuenta abierta que todavía no se pagó " +
      "no está en este número. Por eso puede quedar por debajo del trabajo del día. Si la caja " +
      "no está abierta, la tarjeta ofrece abrirla.",
    queDecisiones:
      "Comparado con las cuentas abiertas dice cuánto del día quedó sin cobrar. Si la diferencia " +
      "es grande todos los días, el problema está en el momento del cobro, no en el precio.",
    ejemplo:
      "«₡180 000 · 14 cobros · 5 cuentas abiertas» son cinco clientes que ya se atendieron y " +
      "todavía no pagaron.",
    termino: "cuenta abierta",
    diagnosticos: [],
    siguientes: ["caja_sin_cobrar_hoy", "caja_cuanto_deben"],
    permiso: "caja.ver",
  },
  {
    clave: "inicio.pacientes_activos",
    pantalla: PANTALLA.inicio,
    titulo: "Pacientes activos",
    queEs:
      "Cuántos pacientes están activos en la clínica. Ocupa el lugar de «Cobrado hoy» cuando el " +
      "módulo de caja está apagado.",
    comoSeLee:
      "No cuenta a los dados de baja —fallecidos, transferidos, extraviados—, así que es más " +
      "chico que la cantidad de fichas del expediente, y tiene que serlo.",
    queDecisiones:
      "Es la base de cualquier campaña de preventivos: es a cuánta gente se le puede escribir.",
    ejemplo: "1 308 pacientes activos sobre 1 400 fichas significan 92 bajas registradas.",
    termino: "paciente activo",
    diagnosticos: [],
    siguientes: ["pacientes_preventivos_vencidos", "pacientes_dejaron_de_venir"],
    permiso: "cliente.ver",
  },
  {
    clave: "inicio.vacunas_por_vencer",
    pantalla: PANTALLA.inicio,
    titulo: "Vacunas por vencer",
    queEs:
      "Cuántas vacunas están vencidas o vencen dentro de los próximos treinta días, contando " +
      "solo pacientes activos.",
    comoSeLee:
      "No es una lista de pendientes del día: es el tamaño de una oportunidad que se enfría. Una " +
      "vacuna vencida hace seis meses cuesta mucho más de recuperar que una que vence la semana " +
      "que viene.",
    queDecisiones:
      "Es la materia prima de una campaña de preventivos. Si el número crece mes a mes, los " +
      "recordatorios no están saliendo o no están llegando.",
    ejemplo:
      "«34 · Vencidas o que vencen en 30 días» son treinta y cuatro consultas que ya tienen " +
      "motivo y que hoy no están en la agenda.",
    termino: "preventivo vencido",
    diagnosticos: ["preventivos_vencidos"],
    siguientes: ["agenda_a_quien_vacunar", "pacientes_preventivos_vencidos"],
    permiso: "expediente.ver",
  },
  {
    clave: "inicio.en_la_clinica",
    pantalla: PANTALLA.inicio,
    titulo: "En la clínica ahora",
    queEs:
      "Los pacientes que están físicamente en la clínica en este momento: los que tienen la " +
      "llegada marcada y todavía no la salida, con cuánto tiempo llevan adentro.",
    comoSeLee:
      "El tiempo se cuenta desde la LLEGADA, no desde que entró a consulta. Un paciente en " +
      "observación aparece acá todo el día, y eso es correcto: está en la clínica. Es lo único " +
      "de esta pantalla que cambia minuto a minuto.",
    queDecisiones:
      "Es lo que permite contestar «¿y Toby?» sin ir a preguntar. Y al cerrar, es la lista de a " +
      "quién le falta la salida.",
    ejemplo:
      "Un paciente con «2 h 40» que se fue hace rato no es una espera: es una salida sin marcar.",
    termino: "estancia",
    diagnosticos: [],
    siguientes: ["inicio_lo_mas_urgente"],
    permiso: "expediente.ver",
  },
  {
    clave: "inicio.resumen_manana",
    pantalla: PANTALLA.inicio,
    titulo: "El resumen de la mañana",
    queEs:
      "Lo que el sistema encontró durante la noche: cargos sin cobrar, stock crítico, clientes " +
      "que no vuelven. Los bloques los arman diagnósticos escritos en código; el párrafo de " +
      "arriba lo redacta la IA CON ESOS MISMOS NÚMEROS y no puede agregar ninguno.",
    comoSeLee:
      "Cada bloque trae su cifra y un botón para preguntarle al asesor por ese tema. Si no " +
      "aparece nada, es que ningún diagnóstico encontró algo, no que no haya nada que hacer: " +
      "los diagnósticos miran lo que el sistema puede medir.",
    queDecisiones:
      "Es la lista de lo que conviene resolver antes de que arranque el día, y cada bloque lleva " +
      "a la pantalla donde se arregla.",
    ejemplo:
      "«₡84 000 en cargos sin cobrar» es trabajo que ya se hizo y que todavía no se pagó.",
    termino: "cargo sin cobrar",
    diagnosticos: [],
    siguientes: ["inicio_lo_mas_urgente", "inicio_como_va_hoy"],
    permiso: "asesor.usar",
  },
  {
    clave: "inicio.para_resolver",
    pantalla: PANTALLA.inicio,
    titulo: "Para resolver",
    queEs:
      "Lo que está esperando a una persona: aprobaciones de caja pendientes, ajustes de " +
      "inventario por aprobar y casos clínicos abiertos.",
    comoSeLee:
      "Cada línea es una cosa concreta con un lugar donde se arregla, no un indicador. La " +
      "tarjeta no aparece cuando no hay nada de las tres, así que verla ya significa que hay " +
      "algo que hacer.",
    queDecisiones:
      "Las aprobaciones primero: son descuentos o anulaciones que alguien está esperando para " +
      "poder cobrar, y cada minuto ahí es un cliente parado en el mostrador.",
    ejemplo:
      "«2 aprobaciones de caja pendientes» son dos cobros detenidos esperando a quien autoriza.",
    termino: "aprobación de caja",
    diagnosticos: [],
    siguientes: ["inicio_lo_mas_urgente"],
  },
  {
    clave: "inicio.inventario",
    pantalla: PANTALLA.inicio,
    titulo: "Inventario",
    queEs:
      "Dos avisos: cuántos productos están por debajo de su mínimo y cuántos lotes vencen en " +
      "sesenta días o menos. Aparece solo con el módulo de inventario encendido.",
    comoSeLee:
      "«Bajo el mínimo» compara la existencia contra el mínimo cargado en cada producto: si un " +
      "producto no tiene mínimo, no puede aparecer acá. «Vence en 60 días» es plata que se va a " +
      "tirar si no se usa o no se vende antes.",
    queDecisiones:
      "Lo que está bajo el mínimo arma la orden de compra; lo que está por vencer decide qué se " +
      "ofrece primero esta semana.",
    ejemplo:
      "Un antibiótico con diez cajas que vencen en tres semanas es una promoción que conviene " +
      "hacer ahora y no en tres semanas.",
    termino: "mínimo de un producto",
    diagnosticos: [],
    siguientes: ["que_pedir", "que_se_vence"],
    permiso: "inventario.ver",
  },
  {
    clave: "inicio.como_va_la_clinica",
    pantalla: PANTALLA.inicio,
    titulo: "Cómo va la clínica",
    queEs:
      "La puerta al dashboard de gestión: ingresos, ticket promedio, ocupación y cargos sin " +
      "cobrar, cada uno con su detalle.",
    comoSeLee:
      "Acá no hay números a propósito. Los de gestión tienen período y detalle, y repetir ocho " +
      "tarjetas en Inicio daría dos lugares que un día dicen distinto.",
    queDecisiones:
      "Es por dónde se entra a revisar el mes cuando algo del resumen de la mañana no cuadra.",
    ejemplo:
      "Si «Cobrado hoy» viene flojo toda la semana, el dashboard dice si cayó el ticket o " +
      "cayeron las visitas, que se arreglan de forma distinta.",
    diagnosticos: [],
    siguientes: ["inicio_mes_contra_anio", "ventas_mes_contra_anio"],
    permiso: "reportes.ver",
  },
  {
    clave: "inicio.lo_tuyo_este_mes",
    pantalla: PANTALLA.inicio,
    titulo: "Lo tuyo este mes",
    queEs:
      "La puerta al dashboard del médico: sus atenciones, su facturación atribuida, sus " +
      "seguimientos pendientes y los controles que recomendó y nadie agendó. Solo la ve quien " +
      "atiende.",
    comoSeLee:
      "Es del médico que entró, no de la clínica: dos médicos ven números distintos en la misma " +
      "pantalla, y eso es lo correcto.",
    queDecisiones:
      "Los controles recomendados sin agendar son el punto accionable: ya hay una indicación " +
      "clínica y solo falta la llamada.",
    ejemplo:
      "«6 controles recomendados sin agendar» son seis consultas con motivo que todavía no " +
      "están en la agenda.",
    termino: "facturación atribuida",
    diagnosticos: [],
    siguientes: ["agenda_controles_sin_agendar"],
  },
  {
    clave: "inicio.su_trabajo_clinico",
    pantalla: PANTALLA.inicio,
    titulo: "Su trabajo clínico",
    queEs:
      "La entrada al área de trabajo: los agentes de IA asignados al médico y sus casos " +
      "clínicos abiertos.",
    comoSeLee:
      "Es la parte de Vetline Ai, la asistencia clínica, distinta de la gestión de la clínica " +
      "que ocupa el resto de esta pantalla.",
    queDecisiones:
      "Es por donde se sigue un caso abierto o se consulta a un agente sobre un paciente.",
    ejemplo:
      "Un caso abierto hace tres semanas sin actividad es un paciente del que no se supo más.",
    diagnosticos: [],
    siguientes: ["inicio_lo_mas_urgente"],
  },
  {
    clave: "inicio.apariencia",
    pantalla: PANTALLA.inicio,
    titulo: "Apariencia de la clínica",
    queEs:
      "La entrada a la configuración del color, el logo y el tema con los que TODO el personal " +
      "ve el sistema. Solo la ve quien administra la clínica.",
    comoSeLee:
      "No es una preferencia personal: lo que se elija acá lo ven todos, y el logo también sale " +
      "en los correos a los clientes y en los documentos que se imprimen.",
    queDecisiones:
      "Es lo primero que conviene dejar listo al arrancar: un recordatorio con el logo de la " +
      "clínica se lee como de la clínica.",
    ejemplo:
      "Cambiar el color primario repinta el menú, los botones y los correos al dueño de la " +
      "mascota.",
    diagnosticos: [],
    siguientes: [],
  },

  // =====================================================================
  // AGENDA — las tres pantallas del día
  // =====================================================================
  //
  // La Agenda no tiene pestañas: son seis rutas hermanas
  // (`/agenda/calendario`, `/agenda/centro-comando`, …) y cada una es
  // una pantalla. Se explican las tres que se usan todos los días;
  // Horarios, Analíticas y Notificaciones quedan anotadas en el informe
  // como pendientes de escribir.
  {
    clave: "agenda.calendario",
    pantalla: PANTALLA.agendaCalendario,
    titulo: "El calendario",
    queEs:
      "La agenda propiamente dicha, en vista de día, semana o mes, con una columna por médico. " +
      "Arriba, las citas de hoy y cuántas personas hay en sala de espera.",
    comoSeLee:
      "Cada bloque es una cita, y su color dice en qué estado está: agendada, confirmada, " +
      "llegó, en consulta, completada, no se presentó. El alto del bloque es la duración que " +
      "trae el tipo de cita, no una estimación.",
    queDecisiones:
      "Es donde se ve si el día entra: dos bloques pegados sin respiro entre consultas son la " +
      "razón por la que a las once ya se está media hora atrasado.",
    ejemplo:
      "Un martes con la mañana llena y la tarde vacía es el día para ofrecer los controles " +
      "pendientes, no para contratar a alguien más.",
    termino: "estado de la cita",
    diagnosticos: [],
    siguientes: ["dias_y_horas_demanda", "agenda_controles_sin_agendar"],
    permiso: "agenda.ver",
  },
  {
    clave: "agenda.centro_de_comando",
    pantalla: PANTALLA.agendaCentroComando,
    titulo: "Centro de comando diario",
    queEs:
      "Cómo viene UN día, de un vistazo: el total de citas, cuántas están en sala de espera, en " +
      "progreso y completadas, cuántas no se presentaron o se cancelaron, y la duración " +
      "promedio de la atención.",
    comoSeLee:
      "Es de la fecha que está arriba, que por omisión es hoy pero se puede cambiar: sirve " +
      "igual para mirar el día en curso que para revisar el lunes pasado. La duración promedio " +
      "sale de las atenciones realmente cerradas; con pocas, se mueve mucho.",
    queDecisiones:
      "Los no-shows son el número que más plata mueve: cada uno es un espacio que estuvo " +
      "reservado y no produjo nada, y casi siempre se corrige confirmando el día antes.",
    ejemplo:
      "Cuatro no-shows sobre veinte citas son un 20 % de la agenda perdido; con un promedio de " +
      "₡25 000 por consulta, son ₡100 000 de ese día.",
    termino: "no-show",
    diagnosticos: [],
    siguientes: ["dias_y_horas_demanda", "inicio_lo_mas_urgente"],
    permiso: "agenda.ver",
  },
  {
    clave: "agenda.lista_de_espera",
    pantalla: PANTALLA.agendaListaEspera,
    titulo: "Lista de espera",
    queEs:
      "Quién quiere venir y todavía no tiene hora. No es la sala de espera: son pedidos sin " +
      "cita, anotados para llamar cuando se libere un espacio.",
    comoSeLee:
      "Cada línea trae al cliente, el motivo, la urgencia y desde cuándo está esperando. Una " +
      "lista larga con la agenda llena es demanda que no entra; una lista larga con la agenda " +
      "vacía es que nadie está llamando.",
    queDecisiones:
      "Cuando se cancela una cita, esta es la lista de a quién llamar primero. Y si crece mes a " +
      "mes, es el argumento más honesto para abrir otro horario.",
    ejemplo:
      "Seis personas esperando un espacio de peluquería son una tarde de sábado que se paga sola.",
    termino: "lista de espera",
    diagnosticos: [],
    siguientes: ["dias_y_horas_demanda", "abrir_sabados"],
    permiso: "agenda.ver",
  },

  // =====================================================================
  // PACIENTES — el fichero y la ficha
  // =====================================================================
  {
    clave: "pacientes.fichero",
    pantalla: PANTALLA.pacientes,
    titulo: "El fichero de pacientes",
    queEs:
      "Todos los pacientes de la clínica, con su número de expediente, su especie y su " +
      "propietario. Se busca por nombre del paciente, número de expediente o nombre del dueño.",
    comoSeLee:
      "Las dos tarjetas de arriba son del fichero entero, no de lo que está filtrado: los " +
      "pacientes activos no cuentan a los fallecidos ni a los dados de baja, y las vacunas por " +
      "vencer son las vencidas más las que vencen en treinta días.",
    queDecisiones:
      "«Solo las fichas por completar» es el filtro que más rinde: son las que nacieron de un " +
      "alta rápida —desde una cita o desde una importación— y a las que les falta especie, " +
      "raza, sexo, estado reproductivo o edad. Sin esos datos, el expediente no puede avisar " +
      "nada ni el agente clínico puede ayudar.",
    ejemplo:
      "966 fichas por completar después de una importación son 966 pacientes a los que hoy no " +
      "se les puede calcular una dosis por peso ni mandarles un recordatorio con sentido.",
    termino: "ficha por completar",
    diagnosticos: [],
    siguientes: ["pacientes_preventivos_vencidos", "pacientes_dejaron_de_venir"],
    permiso: "cliente.ver",
  },
  {
    clave: "paciente.encabezado",
    pantalla: PANTALLA.pacienteFicha,
    titulo: "El encabezado del paciente",
    queEs:
      "La identidad del paciente que no se puede perder de vista mientras se trabaja: nombre, " +
      "número de expediente, especie, raza, sexo, estado reproductivo y edad, más las " +
      "insignias que avisan algo.",
    comoSeLee:
      "Las insignias son lo importante. «Ficha por completar» dice qué dato falta al pasar el " +
      "mouse. «Antes N.º …» es el número que el paciente tenía en el sistema anterior, para la " +
      "clínica que lo va a seguir buscando por ese número durante meses. Si el paciente está " +
      "dado de baja, lo dice con el motivo y la fecha.",
    queDecisiones:
      "La edad y el estado reproductivo son los que cambian la conducta clínica, y por eso " +
      "están arriba y no escondidos en los datos.",
    ejemplo:
      "Un paquete vigente anunciado acá evita cobrar dos veces una consulta que el cliente ya " +
      "pagó por adelantado.",
    termino: "número de expediente",
    diagnosticos: [],
    siguientes: ["pacientes_preventivos_vencidos"],
    permiso: "expediente.ver",
  },
  {
    clave: "paciente.expediente",
    pantalla: PANTALLA.pacienteFicha,
    titulo: "El expediente, por pestañas",
    queEs:
      "La historia clínica completa, separada por tipo: Resumen, Atención actual, Línea de " +
      "tiempo, Visitas, Vacunas, Desparasitaciones, Laboratorio, Imágenes y documentos, " +
      "Prescripciones, Grooming, Casos de Vetline Ai y Consentimientos.",
    comoSeLee:
      "La Línea de tiempo es la que muestra TODO junto y en orden; las demás son la misma " +
      "historia filtrada por tipo. Lo que se escribe en «Atención actual» entra a la historia " +
      "recién cuando la atención se cierra.",
    queDecisiones:
      "Para ponerse al día con un paciente que hace rato no se ve, la Línea de tiempo; para " +
      "decidir si toca una vacuna, la pestaña de Vacunas, que trae el vencimiento calculado.",
    ejemplo:
      "Una alergia registrada en el Resumen es lo que hace que una prescripción avise antes de " +
      "emitirse.",
    termino: "línea de tiempo",
    diagnosticos: [],
    siguientes: ["pacientes_controles_pendientes"],
    permiso: "expediente.ver",
  },

  // =====================================================================
  // FINANZAS › RESULTADOS
  // =====================================================================
  {
    clave: "resultados.estado",
    pantalla: PANTALLA.resultados,
    titulo: "Estado de resultados de gestión",
    queEs:
      "Lo que entró, lo que costó directamente atender esa demanda y lo que quedó, en el período " +
      "que usted eligió. Es de gestión: sirve para decidir, y no reemplaza los estados " +
      "financieros que prepara su contador.",
    comoSeLee:
      "De arriba hacia abajo. Los ingresos son lo facturado sin impuestos. El costo directo es lo " +
      "que se consumió para atender: medicamentos, material, el producto vendido. La diferencia " +
      "es el margen de contribución, que es lo que queda para pagar lo que hay que pagar todos " +
      "los meses. Abajo, los gastos generales y el resultado operativo.",
    queDecisiones:
      "Si el margen de contribución no alcanza para cubrir los gastos fijos, el problema no es " +
      "gastar menos en insumos: es precio o es volumen. Si alcanza y sobra poco, se mira la " +
      "lista de gastos generales.",
    ejemplo:
      "Con ₡4 000 000 de ingresos y ₡1 200 000 de costo directo, el margen de contribución es de " +
      "₡2 800 000: el 70 % de cada colón facturado queda disponible antes de los gastos fijos.",
    termino: "margen de contribución",
    diagnosticos: ["estado_de_resultados"],
    siguientes: ["margen_por_linea", "punto_de_equilibrio", "descuentos_dados"],
    permiso: "finanzas.resultados.ver",
  },
  {
    clave: "resultados.gastos_generales",
    pantalla: PANTALLA.resultados,
    titulo: "Reparto de gastos generales",
    queEs:
      "El alquiler, la luz y los sueldos no son de una línea de negocio en particular: se usan " +
      "para todo. Para poder decir «cuánto deja peluquería» hay que repartirlos, y este bloque " +
      "muestra con qué criterio se repartieron.",
    comoSeLee:
      "El reparto es un SUPUESTO, no una medición, y por eso va separado del margen de " +
      "contribución, que sí está medido. Cambiar el criterio cambia el resultado por línea sin " +
      "que la clínica haya ganado ni perdido un colón.",
    queDecisiones:
      "Sirve para comparar líneas entre sí, no para afirmar que una línea «pierde plata». Una " +
      "línea con margen de contribución positivo aporta, aun cuando el reparto la deje en " +
      "negativo: si se cierra, los gastos generales siguen ahí y los paga el resto.",
    ejemplo:
      "Si el reparto es por ingresos y consulta factura el 60 %, consulta carga el 60 % del " +
      "alquiler. Repartiendo por horas de uso de los consultorios, el número cambia.",
    termino: "gastos generales",
    diagnosticos: ["estado_de_resultados"],
    siguientes: ["margen_por_linea", "punto_de_equilibrio"],
    permiso: "finanzas.resultados.ver",
  },

  // =====================================================================
  // FINANZAS › RENTABILIDAD
  // =====================================================================
  {
    clave: "rentabilidad.matriz",
    pantalla: PANTALLA.rentabilidad,
    titulo: "Matriz de volumen y margen",
    queEs:
      "Clasifica cada producto y servicio en cuatro grupos, cruzando cuánto se vende con cuánto " +
      "deja por unidad. Son los nombres clásicos de la ingeniería de menú, que se usan en " +
      "restaurantes desde los años ochenta: estrella, caballo de batalla, enigma y perro.",
    comoSeLee:
      "Los cortes son las MEDIANAS del catálogo, no promedios: la mitad de los ítems queda de " +
      "cada lado por construcción. Un solo ítem de volumen enorme correría el promedio y " +
      "mandaría a todo el catálogo al cuadrante de poco volumen. «Mucho» y «poco» son, " +
      "entonces, respecto de su propio catálogo y no de otra clínica.",
    queDecisiones:
      "Lo primero que conviene revisar son los caballos de batalla: se venden mucho, así que una " +
      "mejora chica de precio o de costo rinde mucho por la cantidad. Las estrellas se cuidan " +
      "—disponibilidad, y no descontarlas—. Los enigmas se promueven: si se vendieran más serían " +
      "estrellas. De los perros se decide si se mantienen en catálogo y en inventario.",
    ejemplo:
      "Un ítem que se vende 40 veces al mes y deja ₡300 por unidad es un caballo de batalla: " +
      "₡50 más de precio por unidad son ₡2 000 al mes sin vender una sola unidad más.",
    termino: "ingeniería de menú",
    diagnosticos: ["cuadrantes"],
    siguientes: ["no_rentables", "subir_precio", "perdieron_margen"],
    permiso: "finanzas.rentabilidad.ver",
  },
  {
    clave: "rentabilidad.mezcla",
    pantalla: PANTALLA.rentabilidad,
    titulo: "Por qué cambió el margen",
    queEs:
      "Separa el cambio del margen en tres causas: cambió el PRECIO, cambió el VOLUMEN o cambió " +
      "la MEZCLA —se vendió lo mismo en total, pero más de lo que deja poco y menos de lo que " +
      "deja mucho—.",
    comoSeLee:
      "Las tres cifras suman la variación total. La de mezcla es la que se pasa por alto: el " +
      "margen puede caer sin que nadie haya cambiado un precio ni vendido menos.",
    queDecisiones:
      "Si manda el precio, se revisa la política de descuentos y la lista de precios. Si manda el " +
      "volumen, es un tema de demanda y de agenda. Si manda la mezcla, se revisa qué se está " +
      "recomendando en consulta y qué se está promoviendo.",
    ejemplo:
      "El margen bajó ₡300 000: ₡50 000 por precio, ₡30 000 por volumen y ₡220 000 por mezcla. " +
      "No hay que tocar precios: hay que mirar qué se dejó de vender.",
    termino: "efecto mezcla",
    diagnosticos: ["mezcla"],
    siguientes: ["descuentos_dados", "margen_por_linea", "lineas_que_crecen"],
    permiso: "finanzas.rentabilidad.ver",
  },
  {
    clave: "rentabilidad.sin_costo",
    pantalla: PANTALLA.rentabilidad,
    titulo: "Ítems sin costo cargado",
    queEs:
      "Los productos y servicios de los que el sistema no sabe cuánto cuestan. No se calculan con " +
      "costo cero: quedan aparte y marcados.",
    comoSeLee:
      "Cada ítem de esta lista es un margen que no se puede afirmar. Si se calcularan con costo " +
      "cero, la pantalla mostraría 100 % de margen y eso es peor que no mostrar nada: se decide " +
      "con una cifra inventada.",
    queDecisiones:
      "Cargar el costo de los de más volumen primero. Mientras falten, la matriz y el margen por " +
      "línea están calculados sobre el resto, y la pantalla dice sobre cuántos.",
    ejemplo:
      "Con 40 ítems sin costo, de los cuales 3 están entre los diez más vendidos, esos 3 valen " +
      "más que los otros 37 juntos.",
    diagnosticos: ["sin_costo_cargado"],
    siguientes: ["no_rentables", "costo_de_un_servicio"],
    permiso: "finanzas.rentabilidad.ver",
  },
  {
    clave: "rentabilidad.equilibrio",
    pantalla: PANTALLA.rentabilidad,
    titulo: "Punto de equilibrio",
    queEs:
      "Cuánto hay que facturar en el mes para no perder plata: el monto en el que lo que queda " +
      "después de los costos directos alcanza exactamente para pagar los gastos fijos.",
    comoSeLee:
      "Se calcula con el margen de contribución promedio del período. Si el margen promedio es " +
      "del 70 %, cada colón facturado aporta 70 céntimos a cubrir los fijos. El punto de " +
      "equilibrio es entonces los gastos fijos divididos por 0,70.",
    queDecisiones:
      "Es el número con el que se mira el mes a mitad de camino: si se va a la mitad del punto de " +
      "equilibrio el día 20, falta más de lo que parece. También es el número con el que se " +
      "decide si entra un gasto fijo nuevo.",
    ejemplo:
      "Con ₡2 000 000 de gastos fijos y 70 % de margen, el punto de equilibrio es ₡2 857 143. " +
      "Un médico nuevo de ₡700 000 al mes lo sube a ₡3 857 143.",
    termino: "punto de equilibrio",
    diagnosticos: ["punto_de_equilibrio"],
    siguientes: ["medico_nuevo", "abrir_sabados", "margen_por_linea"],
    permiso: "finanzas.rentabilidad.ver",
  },

  // =====================================================================
  // FINANZAS › FLUJO, PRESUPUESTO, IVA Y SIMULADOR
  // =====================================================================
  {
    clave: "flujo.proyeccion",
    pantalla: PANTALLA.flujo,
    titulo: "Flujo de caja proyectado",
    queEs:
      "Cuánta plata va a haber, semana por semana, con lo que ya está comprometido: lo que está " +
      "por cobrar, lo que hay que pagar y lo que se espera vender.",
    comoSeLee:
      "No es el resultado del mes: una clínica puede tener un mes rentable y quedarse sin " +
      "efectivo en la tercera semana. Lo que importa es el punto más bajo de la curva, no el " +
      "final.",
    queDecisiones:
      "Cuándo pagarle a un proveedor, cuándo comprar en cantidad y cuándo apurar una cobranza.",
    ejemplo:
      "Si la semana del 15 queda en ₡120 000 y el alquiler se paga el 17, conviene adelantar la " +
      "cobranza de dos cuentas antes que postergar el alquiler.",
    termino: "flujo de caja",
    diagnosticos: ["flujo_de_caja", "por_cobrar"],
    siguientes: ["mejores_clientes", "punto_de_equilibrio"],
    permiso: "finanzas.resultados.ver",
  },
  {
    clave: "presupuesto.avance",
    pantalla: PANTALLA.presupuesto,
    titulo: "Presupuesto y avance",
    queEs: "Lo que la clínica se propuso para el año y cómo va contra eso, mes por mes.",
    comoSeLee:
      "Verde no es «vamos bien»: es «vamos como lo planeamos». Un presupuesto flojo se cumple " +
      "fácil. Conviene mirarlo junto con el mismo mes del año pasado.",
    queDecisiones:
      "Dónde corregir con tiempo. Un desvío del 5 % en enero es un ajuste; el mismo desvío " +
      "descubierto en noviembre ya es el año.",
    ejemplo:
      "Si al cierre de junio va el 42 % de lo presupuestado para el año, falta más de la mitad en " +
      "menos de la mitad del tiempo.",
    diagnosticos: ["presupuesto"],
    siguientes: ["cuanto_voy_a_vender", "lineas_que_crecen"],
    permiso: "finanzas.resultados.ver",
  },
  {
    clave: "iva.periodo",
    pantalla: PANTALLA.iva,
    titulo: "IVA del período",
    queEs:
      "El impuesto cobrado en las ventas, el acreditable de las compras y la diferencia estimada. " +
      "Es un resumen para conversar con el contador, no una declaración.",
    comoSeLee:
      "La diferencia es una ESTIMACIÓN: depende de la proporcionalidad y del tratamiento de cada " +
      "compra, que los decide el contador. Las notas de crédito restan del impuesto cobrado.",
    queDecisiones:
      "Cuánta plata hay que tener separada para la declaración, y si hay compras sin su " +
      "comprobante electrónico —esas no acreditan—.",
    ejemplo:
      "Con ₡520 000 cobrados y ₡180 000 acreditables, la estimación es ₡340 000 a pagar.",
    diagnosticos: ["iva_del_periodo"],
    siguientes: ["descuentos_dados"],
    permiso: "finanzas.resultados.ver",
  },
  {
    clave: "simulador.escenario",
    pantalla: PANTALLA.simulador,
    titulo: "Simulador de escenarios",
    queEs:
      "Qué pasaría con el resultado si algo cambia: un precio, un volumen, un costo de proveedor, " +
      "un gasto fijo nuevo. Se mueven las palancas y se compara contra la base.",
    comoSeLee:
      "La base son los datos reales del período elegido. El escenario es ESA base con las " +
      "palancas aplicadas, y nada más: supone que todo lo demás se queda igual. Es su valor y su " +
      "límite.",
    queDecisiones:
      "Si una decisión alcanza. Subir un 5 % el precio de las vacunas puede dar menos de lo que " +
      "se espera, y verlo antes de hacerlo vale más que corregirlo después.",
    ejemplo:
      "Subir un 5 % el precio de las vacunas suma ₡180 000 al resultado del mes si no se pierde " +
      "ninguna venta; perdiendo una de cada diez, suma ₡40 000.",
    diagnosticos: ["simulador"],
    siguientes: ["subir_precio", "proveedor_sube", "medico_nuevo"],
    permiso: "finanzas.simulador.usar",
  },

  // =====================================================================
  // VENTAS Y ESTACIONALIDAD
  // =====================================================================
  {
    clave: "ventas.estacionalidad",
    pantalla: PANTALLA.ventasEstacional,
    titulo: "Índice estacional",
    queEs:
      "Cuánto se vende en cada mes comparado con el mes promedio del año, en la historia de esta " +
      "clínica. Un índice de 1,20 quiere decir que ese mes se vende un 20 % más que un mes " +
      "promedio.",
    comoSeLee:
      "No es una comparación contra el mes anterior: es contra el patrón del año. Sirve para " +
      "saber si un mes flojo es un problema o es la época. Hace falta más de un año de historia " +
      "para que el índice signifique algo, y la pantalla dice con cuánta historia se calculó.",
    queDecisiones:
      "Cuándo comprar antiparasitario, cuándo hacer campañas y cuándo no asustarse. También " +
      "cuándo tomar vacaciones.",
    ejemplo:
      "Con un índice de 0,80 en setiembre, vender un 15 % menos que en agosto es mejor de lo " +
      "esperado, no peor.",
    termino: "índice estacional",
    diagnosticos: ["ventas_contra_estacionalidad"],
    siguientes: ["por_que_bajaron_ventas", "productos_de_epoca", "cuanto_comprar_estacional"],
    permiso: "reportes.ver",
  },
  {
    clave: "ventas.proyeccion",
    pantalla: PANTALLA.ventasProyeccion,
    titulo: "Proyección con rango",
    queEs:
      "Cuánto se espera vender el mes que viene, con un rango. El rango no es un adorno: es la " +
      "parte honesta de la proyección.",
    comoSeLee:
      "El número del medio es el más probable; los extremos son el escenario flojo y el bueno. " +
      "Un rango ancho significa que la historia es corta o irregular: la proyección es más una " +
      "orientación que un pronóstico.",
    queDecisiones:
      "Cuánto comprar y cuánto comprometerse. Se planifica con el extremo bajo y se celebra con " +
      "el alto; al revés es como se queda una clínica sin efectivo.",
    ejemplo:
      "Una proyección de ₡4 200 000 con rango de ₡3 600 000 a ₡4 800 000 no autoriza un gasto " +
      "fijo nuevo de ₡500 000.",
    diagnosticos: ["pronostico_de_ventas"],
    siguientes: ["cuanto_voy_a_vender", "lineas_que_crecen", "cuanto_comprar_estacional"],
    permiso: "reportes.ver",
  },
  // LAS DOS DE LA PESTAÑA TENDENCIA, que faltaban.
  //
  // Es la pestaña donde Miguel preguntó «explicame en lenguaje sencillo
  // no tecnico la informacion de la pantalla» y el asesor no contestó
  // nada. Una de las razones era ésta: la pestaña no tenía ninguna
  // sección explicada, así que no había nada que recorrer.
  {
    clave: "ventas.desestacionalizado",
    pantalla: PANTALLA.ventasTendencia,
    titulo: "Lo observado y lo desestacionalizado",
    queEs:
      "Dos líneas sobre el mismo gráfico: lo que se vendió de verdad cada mes, y lo mismo pero " +
      "sacándole el efecto de la época del año. La segunda línea es la que muestra si la clínica " +
      "está creciendo.",
    comoSeLee:
      "La línea observada sube y baja con la temporada: diciembre arriba, setiembre abajo, todos " +
      "los años. La desestacionalizada le quita esa parte dividiéndola por el índice del mes, así " +
      "que si sube es porque hubo más demanda de la que la época explica. Hace falta más de un año " +
      "de historia para que tenga sentido.",
    queDecisiones:
      "Si la clínica está creciendo o solo está pasando por un buen mes. Un mes récord con la " +
      "línea desestacionalizada plana es la temporada, no una mejora.",
    ejemplo:
      "Diciembre vendió un 25 % más que noviembre y el índice de diciembre es 1,25: " +
      "desestacionalizado, vendió lo mismo. No hubo crecimiento, hubo diciembre.",
    termino: "índice estacional",
    diagnosticos: ["ventas_contra_estacionalidad"],
    siguientes: ["por_que_bajaron_ventas", "lineas_que_crecen", "cuanto_voy_a_vender"],
    permiso: "reportes.ver",
  },
  {
    clave: "ventas.crece_cae",
    pantalla: PANTALLA.ventasTendencia,
    titulo: "Qué crece y qué cae, por línea",
    queEs:
      "La tendencia de cada línea de negocio por separado: cuáles vienen creciendo de verdad, " +
      "cuáles están planas y cuáles caen.",
    comoSeLee:
      "Lo que importa es la DIRECCIÓN sostenida, no el último mes. Una línea chica que crece dos " +
      "meses seguidos puede ser ruido; la misma creciendo seis meses es un cambio real. La " +
      "pantalla separa «creció de verdad» de «tuvo un buen mes».",
    queDecisiones:
      "Dónde poner la capacidad y el mercadeo. Una línea que crece sostenido y tiene agenda libre " +
      "es la que conviene empujar; una que cae sostenido se revisa antes de que se note en el " +
      "resultado.",
    ejemplo:
      "Si peluquería crece un 4 % mensual desde junio y consulta está plana, la agenda de los " +
      "sábados rinde más puesta en peluquería.",
    diagnosticos: ["tendencia_por_linea"],
    siguientes: ["lineas_que_crecen", "margen_por_linea", "dias_y_horas_demanda"],
    permiso: "reportes.ver",
  },
  {
    clave: "ventas.dia_hora",
    pantalla: PANTALLA.ventasDiaHora,
    titulo: "Día y hora de la demanda",
    queEs: "En qué días y a qué horas llega la gente, y cuánta capacidad de agenda queda libre.",
    comoSeLee:
      "Las franjas llenas y las vacías importan más que el total. Una clínica puede estar al " +
      "límite el sábado a las 10 y vacía el martes a las 15 con el mismo personal pagado.",
    queDecisiones:
      "Horarios del personal, turnos, y a qué franja mandar a los controles que se pueden " +
      "agendar con flexibilidad.",
    ejemplo:
      "Si el martes de 14 a 17 queda el 70 % libre, los controles de rutina se ofrecen ahí antes " +
      "que el sábado.",
    diagnosticos: ["capacidad_por_franja"],
    siguientes: ["dias_y_horas_demanda", "abrir_sabados"],
    permiso: "reportes.ver",
  },

  // =====================================================================
  // ANÁLISIS
  // =====================================================================
  // =====================================================================
  // ANALISIS > SALUD DEL NEGOCIO (16c)
  // =====================================================================
  {
    clave: "analisis.salud",
    pantalla: PANTALLA.saludDelNegocio,
    titulo: "Salud del negocio",
    queEs:
      "La lectura de fondo de la clínica, año por año: cuántos clientes vinieron, cuántos eran " +
      "nuevos, cuántos volvieron, cuánto gasta cada uno y de qué vive la venta. No es «cuánto " +
      "vendí este mes»: es si el negocio está creciendo o solo facturando.",
    comoSeLee:
      "De izquierda a derecha y de arriba hacia abajo. Lo que más dice no es la venta sino la " +
      "RETENCIÓN y las VISITAS POR CLIENTE: una clínica puede facturar igual todos los años " +
      "mientras pierde clientes y los que quedan vienen menos, y eso solo se ve en esas dos " +
      "columnas. Los años incompletos llevan su cantidad de meses al lado y no se comparan con " +
      "uno entero.",
    queDecisiones:
      "Dónde está el problema: si es captación —pocos nuevos—, retención —no vuelven—, " +
      "frecuencia —vienen menos veces— o precio —gastan menos por visita—. Son cuatro problemas " +
      "distintos con cuatro soluciones distintas, y la tabla dice cual es.",
    ejemplo:
      "Venta estable tres años, retención que baja de 61 % a 52 % y visitas por cliente de 6,4 a " +
      "3,9: la clínica no esta creciendo, esta reemplazando clientes que se van con clientes " +
      "nuevos que cuestan mas de conseguir.",
    termino: "retencion",
    diagnosticos: ["salud_del_negocio"],
    siguientes: ["clientes_que_no_vuelven", "nuevos_y_regresaron", "a_quien_campana"],
    permiso: "reportes.ver",
  },
  {
    clave: "analisis.potencial",
    pantalla: PANTALLA.saludDelNegocio,
    titulo: "Potencial de crecimiento",
    queEs:
      "cuánto más podría vender la clínica, palanca por palanca, con los números de su propia " +
      "historia y un supuesto a la vista en cada una.",
    comoSeLee:
      "**EL TOTAL NO ES LA SUMA DE LAS PALANCAS.** Se pisan entre si: el cliente que vuelve por " +
      "el recordatorio preventivo es el mismo que mejora la retención y el mismo al que se le " +
      "vende el paquete. Por eso se combinan y se multiplican por un factor de traslape. Y hay " +
      "dos escenarios: realista a 12-18 meses con el extremo bajo de cada palanca, y maduro a " +
      "2-3 años con el alto.",
    queDecisiones:
      "Por donde empezar. La palanca con el número mas grande no siempre es la primera: " +
      "conviene la que ya tiene el dato cargado y el trabajo claro. Cada supuesto se puede " +
      "cambiar, y el cálculo se rehace.",
    ejemplo:
      "Seis palancas de 10 % cada una NO dan 60 %: combinadas dan 46,9 %, y con el factor de " +
      "traslape de 0,7 quedan en 32,8 %.",
    termino: "potencial de crecimiento",
    diagnosticos: ["potencial_de_crecimiento"],
    siguientes: ["clientes_que_no_vuelven", "a_quien_campana", "punto_de_equilibrio"],
    permiso: "reportes.ver",
  },
  {
    clave: "analisis.afinidad",
    pantalla: PANTALLA.reportesAnalisis,
    titulo: "Afinidad entre productos y servicios",
    queEs: "Qué se vende junto con qué, más seguido de lo que pasaría por casualidad.",
    comoSeLee:
      "Que dos cosas aparezcan juntas no quiere decir que una cause la otra: casi todo aparece " +
      "junto con la consulta, porque la consulta está en todas las visitas. Lo que vale es el " +
      "par que se repite ENTRE SÍ más de lo esperado.",
    queDecisiones:
      "Qué recomendar en consulta y qué armar como paquete. Un par fuerte es un paquete que la " +
      "gente ya está comprando por separado.",
    ejemplo:
      "Si el 60 % de las castraciones lleva analgesia y el promedio de la clínica es 25 %, ese " +
      "par es real y conviene tenerlo siempre en stock.",
    diagnosticos: ["penetracion"],
    siguientes: ["penetracion_entre_lineas", "a_quien_campana"],
    permiso: "reportes.ver",
  },

  // =====================================================================
  // CRM
  // =====================================================================
  {
    clave: "crm.bandeja",
    pantalla: PANTALLA.crmHoy,
    titulo: "La bandeja del día",
    queEs:
      "Lo que hay que hacer hoy con los clientes: preventivos vencidos, controles que no quedaron " +
      "agendados, seguimientos prometidos y oportunidades abiertas.",
    comoSeLee:
      "Es una lista de trabajo, no un informe: cada fila tiene un destinatario y una acción. " +
      "Está ordenada por urgencia, y lo urgente es lo que se vence, no lo que vale más.",
    queDecisiones:
      "A quién llamar hoy. Es la diferencia entre un recordatorio que sale a tiempo y un paciente " +
      "que vuelve en seis meses con un problema.",
    ejemplo:
      "Un preventivo vencido hace 20 días todavía se recupera con una llamada; vencido hace 6 " +
      "meses, ya es un cliente perdido.",
    diagnosticos: ["preventivos_vencidos", "controles_no_agendados"],
    siguientes: ["clientes_que_no_vuelven", "a_quien_campana"],
    permiso: "crm.ver",
  },
  {
    clave: "crm.retencion",
    pantalla: PANTALLA.reportes,
    titulo: "Retención y clientes nuevos",
    queEs:
      "Cuántos clientes nuevos llegaron, cuántos de los que ya estaban volvieron, y cuántos se " +
      "dejaron de ver.",
    comoSeLee:
      "Los dos números van juntos: una clínica puede sumar clientes nuevos todos los meses y " +
      "estar perdiendo plata, porque conseguir uno nuevo cuesta varias veces más que hacer " +
      "volver a uno que ya confía. «Volvió» es respecto de su propio intervalo de visita: un " +
      "gato sano viene una vez al año y eso no es fuga.",
    queDecisiones:
      "Si la plata de mercadeo va a buscar gente nueva o a recuperar a los que ya vinieron. Casi " +
      "siempre lo segundo rinde más.",
    ejemplo:
      "Con 25 nuevos y 18 que se dejaron de ver, el crecimiento real del mes son 7 clientes y no " +
      "25.",
    termino: "retención",
    diagnosticos: ["clientes_nuevos_y_retencion", "clientes_en_riesgo"],
    siguientes: ["clientes_que_no_vuelven", "nuevos_y_regresaron", "a_quien_campana"],
    permiso: "crm.ver",
  },

  // =====================================================================
  // FIDELIZACIÓN
  // =====================================================================
  {
    clave: "fidelizacion.nps",
    pantalla: PANTALLA.fidelizacionTablero,
    titulo: "NPS",
    queEs:
      "De 0 a 10, qué tan probable es que un cliente recomiende la clínica. Los que ponen 9 o 10 " +
      "son promotores, los de 7 y 8 no cuentan, y de 0 a 6 son detractores. El NPS es el " +
      "porcentaje de promotores menos el de detractores.",
    comoSeLee:
      "Va de −100 a 100 y no es un porcentaje de satisfacción: un 50 es muy bueno. Con pocas " +
      "respuestas se mueve mucho, así que la cantidad de respuestas importa tanto como el " +
      "número. Y los 7 y 8 no se cuentan a propósito: quien está conforme pero no entusiasmado " +
      "no recomienda ni critica.",
    queDecisiones:
      "Qué arreglar, mirando lo que escribieron los detractores. El número solo dice si hay un " +
      "problema; el motivo está en los comentarios.",
    ejemplo:
      "Con 40 respuestas, 24 promotores y 6 detractores: 60 % − 15 % = 45 de NPS.",
    termino: "NPS",
    diagnosticos: ["nps"],
    siguientes: ["nps_y_detractores", "clientes_que_no_vuelven"],
    permiso: "fidelizacion.ver_tablero",
  },
  {
    clave: "fidelizacion.voz",
    pantalla: PANTALLA.fidelizacionVoz,
    titulo: "Voz del cliente",
    queEs:
      "Lo que los clientes escribieron, agrupado por tema: espera, precio, trato, resultado, " +
      "instalaciones.",
    comoSeLee:
      "Los temas se agrupan por lo que dice el texto, no por una encuesta de opciones fijas, así " +
      "que un comentario puede caer en dos. Lo que vale es el tema que se repite, no el " +
      "comentario más fuerte: un cliente muy enojado se nota más y pesa menos que seis que " +
      "mencionaron la espera.",
    queDecisiones:
      "Qué cambiar en la operación. Un tema que aparece en el 30 % de los comentarios es un " +
      "problema de proceso, no de una persona.",
    ejemplo:
      "Si la espera aparece en 12 de 40 comentarios y el precio en 3, el problema a resolver es " +
      "la espera.",
    diagnosticos: ["voz_del_cliente"],
    siguientes: ["nps_y_detractores", "clientes_que_no_vuelven"],
    permiso: "fidelizacion.ver_tablero",
  },
  {
    clave: "fidelizacion.paquetes",
    pantalla: PANTALLA.fidelizacionPaquetes,
    titulo: "Paquetes prepagados: pasivo y consumo",
    queEs:
      "Lo que la clínica ya cobró y todavía DEBE en sesiones: es plata que entró pero que " +
      "corresponde a un servicio que no se prestó.",
    comoSeLee:
      "El pasivo no es ganancia. Un paquete con muchas sesiones sin usar es una obligación " +
      "pendiente, y además es un cliente que no está viniendo. El consumo dice qué paquetes se " +
      "usan y cuáles se venden y se olvidan.",
    queDecisiones:
      "A quién recordarle que le quedan sesiones —eso trae al cliente y libera el pasivo— y qué " +
      "paquete rediseñar.",
    ejemplo:
      "Con ₡1 800 000 de pasivo y un paquete de baños al 30 % de consumo, hay clientes que " +
      "pagaron y no están viniendo.",
    termino: "pasivo por servicios no prestados",
    diagnosticos: ["pasivo_de_paquetes", "rentabilidad_de_paquetes"],
    siguientes: ["paquetes_pasivo_y_consumo", "clientes_que_no_vuelven"],
    permiso: "fidelizacion.ver_tablero",
  },

  // =====================================================================
  // CAJA
  // =====================================================================
  {
    clave: "caja.arqueo",
    pantalla: PANTALLA.caja,
    titulo: "El arqueo de la caja",
    queEs:
      "La comparación entre lo que el sistema calcula que tiene que haber en la caja y lo que la " +
      "persona contó. La diferencia es el dato.",
    comoSeLee:
      "El esperado se ve en la pantalla de la caja, en su propia columna, y NUNCA se precarga en " +
      "el campo de lo contado: si se precargara, el cajero confirmaría el número del sistema sin " +
      "contar y el arqueo dejaría de detectar nada. Acá el asesor habla de las cajas ya " +
      "cerradas, que es donde la diferencia ya existe y se puede mirar en conjunto.",
    queDecisiones:
      "Una diferencia que se repite en el mismo turno o con la misma persona es un problema de " +
      "proceso: vueltos sin registrar, un medio de pago mal elegido, un cobro que no se cargó.",
    ejemplo:
      "Tres cierres del mes con faltante de entre ₡1 000 y ₡3 000, todos del mismo turno, se " +
      "revisan como procedimiento y no como un hecho aislado.",
    termino: "arqueo",
    diagnosticos: ["diferencias_de_arqueo"],
    siguientes: ["descuentos_dados"],
    permiso: "caja.ver",
  },
  {
    clave: "caja.por_cobrar",
    pantalla: PANTALLA.finanzasPorCobrar,
    titulo: "Lo que está por cobrar",
    queEs: "Las cuentas con saldo pendiente, por cliente y por antigüedad.",
    comoSeLee:
      "La antigüedad importa más que el monto: una cuenta de 90 días se cobra mucho peor que una " +
      "de 30 por el mismo monto.",
    queDecisiones:
      "A quién llamar primero, y si conviene seguir dando crédito a un cliente que ya tiene " +
      "saldo viejo.",
    ejemplo:
      "₡800 000 por cobrar con ₡500 000 a más de 60 días es un problema de cobranza, no de " +
      "ventas.",
    diagnosticos: ["por_cobrar"],
    siguientes: ["mejores_clientes"],
    permiso: "finanzas.ver",
  },

  // =====================================================================
  // INVENTARIO
  // =====================================================================
  {
    clave: "inventario.rotacion",
    pantalla: PANTALLA.inventario,
    titulo: "Rotación y capital inmovilizado",
    queEs:
      "Cuántas veces al año se vende y se repone cada producto, y cuánta plata está quieta en el " +
      "estante.",
    comoSeLee:
      "Rotación alta con poco stock es eficiencia; rotación baja con mucho stock es plata " +
      "dormida. Los productos parados son el caso extremo: no rotaron nada en el período.",
    queDecisiones:
      "Qué dejar de comprar, qué liquidar y qué comprar en menos cantidad y más seguido.",
    ejemplo:
      "₡1 200 000 inmovilizados en productos que rotan menos de una vez al año son ₡1 200 000 " +
      "que no están disponibles para lo que sí se vende.",
    termino: "rotación de inventario",
    diagnosticos: ["rotacion", "stock_muerto"],
    siguientes: ["productos_parados", "que_pedir", "que_se_vence"],
    permiso: "inventario.ver",
  },
  {
    clave: "inventario.abc",
    pantalla: PANTALLA.inventario,
    titulo: "Clasificación ABC",
    queEs:
      "Ordena el inventario por lo que representa en plata: unos pocos productos explican la " +
      "mayor parte del movimiento (A), un grupo intermedio (B) y una cola larga de poco peso (C).",
    comoSeLee:
      "No es una nota: es dónde conviene poner atención. Los A se controlan uno por uno; los C se " +
      "controlan por regla, porque mirarlos de a uno cuesta más de lo que valen.",
    queDecisiones:
      "Dónde nunca puede faltar stock, qué se cuenta seguido en los conteos y qué se puede pedir " +
      "una vez por trimestre.",
    ejemplo:
      "Si 18 productos son el 70 % del movimiento, el control de inventario son esos 18.",
    termino: "clasificación ABC",
    diagnosticos: ["abc_de_inventario"],
    siguientes: ["que_pedir", "productos_parados"],
    permiso: "inventario.ver",
  },

  // =====================================================================
  // DASHBOARDS
  // =====================================================================
  {
    clave: "dashboard.clinica",
    pantalla: PANTALLA.reportes,
    titulo: "Tablero de la clínica",
    queEs: "Los indicadores del período en una pantalla: ventas, atenciones, ticket promedio y margen.",
    comoSeLee:
      "Cada tarjeta compara contra el período anterior. Una flecha hacia arriba en ventas con una " +
      "hacia abajo en margen es una señal: se vendió más de lo que deja menos.",
    queDecisiones:
      "Por dónde empezar a mirar. El tablero no explica nada: dice dónde hay que entrar.",
    ejemplo:
      "Ventas +8 % con ticket promedio −3 % quiere decir que vinieron más clientes, no que se " +
      "gastó más por visita.",
    termino: "ticket promedio",
    diagnosticos: ["ventas_del_mes"],
    siguientes: ["ventas_mes_contra_anio", "por_que_bajaron_ventas", "lineas_que_crecen"],
    permiso: "reportes.ver",
  },
];

// =====================================================================
// EL GLOSARIO — §4, las preguntas conceptuales libres
// =====================================================================

/**
 * Los conceptos de gestión que el asesor puede explicar con sus
 * palabras.
 *
 * NO ES DECORACIÓN: la §4 pide que el modelo pueda explicar un concepto
 * aunque la pregunta no sea una del catálogo, y la regla del prompt es
 * que las CIFRAS solo salen del sistema. Así que el concepto viene de
 * acá —escrito— y, cuando la sección que lo usa tiene un diagnóstico, la
 * respuesta llega con los números de esta clínica.
 *
 * `sinonimos` existe porque la gente no pregunta con el nombre del
 * libro: «cuánto tengo que vender para no perder» es el punto de
 * equilibrio.
 */
export interface TerminoGlosario {
  termino: string;
  explicacion: string;
  sinonimos: string[];
  /** La sección donde se ve, si hay una. */
  explicacionDe?: string;
}

export const GLOSARIO: TerminoGlosario[] = [
  {
    termino: "margen de contribución",
    explicacion:
      "Lo que queda de una venta después de pagar lo que esa venta consumió. Es lo que hay " +
      "disponible para cubrir los gastos que se pagan todos los meses.",
    sinonimos: ["margen bruto", "cuanto me queda", "contribucion"],
    explicacionDe: "resultados.estado",
  },
  {
    termino: "punto de equilibrio",
    explicacion:
      "Cuánto hay que facturar en el mes para no ganar ni perder: el monto en el que el margen " +
      "alcanza justo para pagar los gastos fijos.",
    sinonimos: ["cuanto tengo que vender para no perder", "break even", "equilibrio"],
    explicacionDe: "rentabilidad.equilibrio",
  },
  {
    termino: "rotación de inventario",
    explicacion:
      "Cuántas veces al año se vende y se repone un producto. Alta es eficiencia; baja es plata " +
      "quieta en el estante.",
    sinonimos: ["rotacion", "cuanto rota", "giro de inventario"],
    explicacionDe: "inventario.rotacion",
  },
  {
    termino: "índice estacional",
    explicacion:
      "Cuánto se vende en un mes comparado con el mes promedio del año en esta clínica. 1,20 es " +
      "un 20 % más que un mes promedio.",
    sinonimos: ["estacionalidad", "temporada", "epoca del año"],
    explicacionDe: "ventas.estacionalidad",
  },
  {
    termino: "NPS",
    explicacion:
      "El porcentaje de clientes que recomendarían la clínica menos el de los que no. Va de −100 " +
      "a 100; un 50 es muy bueno.",
    sinonimos: ["net promoter", "recomendacion", "promotores y detractores"],
    explicacionDe: "fidelizacion.nps",
  },
  {
    termino: "retención",
    explicacion:
      "La proporción de clientes que vuelven. Hacer volver a uno que ya confía cuesta varias " +
      "veces menos que conseguir uno nuevo.",
    sinonimos: ["cuántos vuelven", "fuga de clientes", "clientes que no vuelven"],
    explicacionDe: "crm.retencion",
  },
  {
    termino: "ticket promedio",
    explicacion:
      "Cuánto gasta en promedio un cliente por visita: las ventas divididas por la cantidad de " +
      "visitas.",
    sinonimos: ["gasto por visita", "venta promedio", "ticket"],
    explicacionDe: "dashboard.clinica",
  },
  {
    termino: "efecto mezcla",
    explicacion:
      "El margen cambia porque cambió QUÉ se vendió, aunque el total vendido y los precios sean " +
      "los mismos.",
    sinonimos: ["mezcla", "por que cambio el margen", "mix"],
    explicacionDe: "rentabilidad.mezcla",
  },
  {
    termino: "ingeniería de menú",
    explicacion:
      "Clasificar lo que se vende cruzando volumen con margen, en cuatro grupos: estrella, " +
      "caballo de batalla, enigma y perro.",
    sinonimos: ["matriz de volumen y margen", "cuadrantes", "estrella caballo enigma perro", "matriz"],
    explicacionDe: "rentabilidad.matriz",
  },
  {
    termino: "clasificación ABC",
    explicacion:
      "Ordenar el inventario por el peso en plata de cada producto: los A son pocos y explican " +
      "casi todo, los C son muchos y pesan poco.",
    sinonimos: ["abc", "pareto", "80 20"],
    explicacionDe: "inventario.abc",
  },
  {
    termino: "potencial de crecimiento",
    explicacion:
      "cuánto más podría vender la clínica si mueve ciertas palancas. Es una estimacion con " +
      "supuestos, y el total no es la suma de las palancas porque se pisan entre si.",
    sinonimos: ["cuanto puedo crecer", "cuánto más podría vender", "potencial"],
    explicacionDe: "analisis.potencial",
  },
  {
    termino: "flujo de caja",
    explicacion:
      "La plata que entra y sale en el tiempo. Es distinto del resultado: se puede tener un mes " +
      "rentable y quedarse sin efectivo a mitad de mes.",
    sinonimos: ["caja proyectada", "cuanta plata voy a tener", "liquidez"],
    explicacionDe: "flujo.proyeccion",
  },
  {
    termino: "pasivo por servicios no prestados",
    explicacion:
      "Lo cobrado por adelantado que todavía se debe en servicios: paquetes y anticipos. Entró " +
      "como plata, pero no es ganancia hasta que el servicio se presta.",
    sinonimos: ["pasivo de paquetes", "sesiones sin usar", "anticipos"],
    explicacionDe: "fidelizacion.paquetes",
  },
  {
    termino: "gastos generales",
    explicacion:
      "Los que no son de una línea en particular: alquiler, luz, sueldos administrativos. Para " +
      "comparar líneas hay que repartirlos, y el reparto es un supuesto.",
    sinonimos: ["gastos fijos", "indirectos", "reparto de gastos"],
    explicacionDe: "resultados.gastos_generales",
  },
  {
    termino: "arqueo",
    explicacion:
      "Contar la caja y comparar contra lo que el sistema calcula. La diferencia es el dato; el " +
      "esperado no se muestra antes de contar.",
    sinonimos: ["cuadre de caja", "cierre de caja", "faltante"],
    explicacionDe: "caja.arqueo",
  },
];

// =====================================================================
// BUSCAR
// =====================================================================

const POR_CLAVE = new Map(EXPLICACIONES.map((e) => [e.clave, e]));

export function explicacion(clave: string): Explicacion | null {
  return POR_CLAVE.get(clave) ?? null;
}

/** Las de una pantalla, para el ícono «¿Qué significa?» y para el panel. */
export function explicacionesDePantalla(ruta: string): Explicacion[] {
  // CON EL ID AFUERA: la ficha de un paciente llega como
  // `/pacientes/7f2a…` y el catálogo la tiene como `/pacientes/:id`.
  const limpia = normalizarRuta(ruta);
  return EXPLICACIONES.filter((e) => normalizarRuta(e.pantalla) === limpia);
}

/** La pestaña que una pantalla del catálogo declara, o `null`. */
function pestanaDe(pantalla: string): string | null {
  const m = pantalla.match(/[?&]tab=([^&]+)/);
  return m ? m[1] : null;
}

/**
 * Las secciones de UNA PESTAÑA, en el orden en que se escribieron.
 *
 * Es lo que contesta «explicame esta pantalla»: en Reportes › Ventas la
 * pestaña Tendencia explica dos cosas y la pestaña Estacionalidad otra,
 * y mezclarlas sería contestar sobre algo que la persona no está
 * mirando.
 *
 * SIN PESTAÑA SE DEVUELVEN LAS DE LA RUTA. Es el caso de las pantallas
 * de una sola vista —la caja del día, el catálogo— y también el de
 * quien abre el panel antes de tocar ninguna pestaña: lo que se ve es
 * la primera, y la primera es la primera de la lista.
 */
export function explicacionesDeLaPestana(ruta: string, pestana?: string | null): Explicacion[] {
  const deLaRuta = explicacionesDePantalla(ruta);
  if (!pestana) {
    // Las que no declaran pestaña, y si todas la declaran, las de la
    // primera: nunca se devuelve una lista vacía habiendo secciones.
    const sinPestana = deLaRuta.filter((e) => pestanaDe(e.pantalla) === null);
    if (sinPestana.length > 0) return sinPestana;
    const primera = deLaRuta.length > 0 ? pestanaDe(deLaRuta[0].pantalla) : null;
    return deLaRuta.filter((e) => pestanaDe(e.pantalla) === primera);
  }
  const deLaPestana = deLaRuta.filter((e) => pestanaDe(e.pantalla) === pestana);
  // UNA PESTAÑA SIN SECCIONES PROPIAS cae a las de la ruta: es mejor
  // explicar la pantalla de al lado que no explicar nada.
  return deLaPestana.length > 0 ? deLaPestana : deLaRuta;
}

/**
 * Normalizar para comparar es UNA SOLA FUNCIÓN en todo el backend.
 *
 * Es la de la detección de duplicados del CRM —se llamaba
 * `normalizarNombre` y se renombró a `normalizarTexto` para poder
 * reusarla sin mentir—. Copiarla acá habría dejado dos normalizadores
 * que coinciden hoy y se separan mañana, que es el defecto que no rompe
 * nada visible.
 */
export { normalizarTexto };

/** Las palabras que no distinguen nada: no aportan al parecido. */
const VACIAS = new Set([
  "el", "la", "los", "las", "un", "una", "de", "del", "que", "y", "o", "en", "a", "al", "por",
  "para", "con", "se", "su", "sus", "mi", "mis", "me", "lo", "es", "son", "como", "cual", "cuales",
  "cuanto", "cuanta", "cuantos", "cuantas", "donde", "puede", "puedes", "podes", "explicame",
  "explicar", "significa", "esta", "este", "esto", "hay", "tengo", "mas", "menos", "sobre",
]);

/**
 * Cuánto se parecen dos frases, de 0 a 1.
 *
 * ES POR PALABRAS Y NO POR DISTANCIA DE EDICIÓN, y eso es deliberado: la
 * distancia de edición de `crm/duplicados.ts` sirve para nombres —«Luna»
 * y «Luna Pérez»—, donde el largo es parecido y el error es de tipeo. En
 * dos oraciones, el largo domina y «¿qué significa la matriz?» contra
 * «¿qué productos no son rentables?» daría un parecido alto por tener
 * las mismas letras.
 *
 * Se mide cuánto de la pregunta escrita está contenido en la candidata,
 * sacando las palabras que no distinguen nada.
 */
export function parecidoDeFrases(escrita: string, candidata: string): number {
  const palabras = (s: string) =>
    normalizarTexto(s)
      .split(" ")
      .filter((p) => p.length > 2 && !VACIAS.has(p));
  const a = palabras(escrita);
  const b = new Set(palabras(candidata));
  if (a.length === 0 || b.size === 0) return 0;
  const comunes = a.filter((p) => b.has(p)).length;
  return comunes / a.length;
}

/**
 * El término del glosario que alguien está preguntando, o `null`.
 *
 * Primero el nombre exacto y sus sinónimos —una coincidencia de nombre
 * no necesita umbral— y después por parecido de palabras.
 */
export function terminoPreguntado(texto: string): TerminoGlosario | null {
  const t = normalizarTexto(texto);
  for (const g of GLOSARIO) {
    const nombres = [g.termino, ...g.sinonimos].map((n) => normalizarTexto(n));
    if (nombres.some((n) => t.includes(n))) return g;
  }
  let mejor: { g: TerminoGlosario; p: number } | null = null;
  for (const g of GLOSARIO) {
    const p = Math.max(...[g.termino, ...g.sinonimos].map((n) => parecidoDeFrases(texto, n)));
    if (p >= 0.6 && (!mejor || p > mejor.p)) mejor = { g, p };
  }
  return mejor?.g ?? null;
}

/**
 * ¿La pregunta pide una EXPLICACIÓN, o pide datos?
 *
 * «¿Qué significa la matriz?» y «¿qué productos no son rentables?» se
 * contestan de formas distintas, y la diferencia está en el verbo. Sin
 * esto, una explicación se le adelantaría a la pregunta de diagnóstico
 * que alguien quería hacer.
 *
 * SE RECONOCE LA ESCRITURA REAL, no la del manual. `normalizarTexto`
 * saca las tildes —«explicame», «informacion», «tecnico» entran igual—
 * y acá se aceptan además las abreviaturas que la gente escribe de
 * verdad: «q significa», «q es». El defecto del 2026-12-01 en el
 * navegador se escribió sin una sola tilde.
 */
export function pideExplicacion(texto: string): boolean {
  const t = normalizarTexto(texto);
  return (
    /\bq(ue)? (es|son|significa|significan|quiere decir)\b/.test(t) ||
    /\bcomo se (lee|leen|interpreta|interpretan|calcula|calculan)\b/.test(t) ||
    /\b(explic|interpretacion|no entiendo|para que sirve|que mide|que mido)/.test(t) ||
    /\ben (lenguaje|palabras|terminos) (sencillo|simple|sencillas|simples|llano|comun|basico)/.test(t) ||
    /\b(resumi|resume|resumeme|traduci|traduceme)/.test(t) ||
    /\bque estoy (viendo|mirando)\b/.test(t)
  );
}

/**
 * ¿La pregunta es sobre LA PANTALLA ENTERA, sin nombrar una sección?
 *
 * EL CASO DEL DEFECTO: «explicame en lenguaje sencillo no tecnico la
 * informacion de la pantalla», en Reportes › Ventas › Tendencia. Pide
 * una explicación —el verbo está— pero no nombra ninguna sección, así
 * que la búsqueda por nombre no encontraba nada y la pregunta se iba al
 * modelo, que tampoco podía elegir una de las 30 preguntas de datos.
 *
 * Lo que esa persona quiere es que le expliquen **lo que tiene
 * enfrente**: la pestaña activa, sección por sección.
 */
export function esSobreLaPantalla(texto: string): boolean {
  const t = normalizarTexto(texto);
  return (
    /\b(esta|la|esa) pantalla\b/.test(t) ||
    /\bque estoy (viendo|mirando)\b/.test(t) ||
    /\blo que (estoy|esta|veo) /.test(t) ||
    /\b(informacion|datos|numeros|graficos?|cifras) (de|en) (la |esta )?(pantalla|vista|pagina|pestana)\b/.test(t) ||
    /\b(esto|aca|aqui|esta vista|esta pestana|esta seccion)\b/.test(t) ||
    /\ben (lenguaje|palabras|terminos) (sencillo|simple|sencillas|simples|llano|comun|basico)/.test(t)
  );
}

/**
 * La explicación que alguien está preguntando, o `null`.
 *
 * El contexto de la pantalla pesa: parada en la matriz, «¿qué significa
 * esto?» es la matriz y no otra cosa.
 */
export function explicacionPreguntada(
  texto: string,
  rutaActual?: string | null
): Explicacion | null {
  if (!pideExplicacion(texto)) return null;
  const candidatas = EXPLICACIONES.map((e) => ({
    e,
    // El título y el término del glosario, que es como la gente la nombra.
    p: Math.max(
      parecidoDeFrases(texto, e.titulo),
      e.termino ? parecidoDeFrases(texto, e.termino) : 0
    ),
    deEstaPantalla: rutaActual ? e.pantalla.split("?")[0] === rutaActual.split("?")[0] : false,
  }));
  const conNombre = candidatas.filter((c) => c.p >= 0.5);
  if (conNombre.length > 0) {
    conNombre.sort((x, y) => y.p - x.p || Number(y.deEstaPantalla) - Number(x.deEstaPantalla));
    return conNombre[0].e;
  }
  // SIN NOMBRE, PERO CON PANTALLA: «¿qué significa esto?» con una sola
  // sección explicada en la pantalla no tiene ambigüedad. Con varias,
  // no se adivina: la pregunta vuelve sin explicación y el panel ofrece
  // las de la pantalla para elegir.
  const deLaPantalla = candidatas.filter((c) => c.deEstaPantalla);
  return deLaPantalla.length === 1 ? deLaPantalla[0].e : null;
}
