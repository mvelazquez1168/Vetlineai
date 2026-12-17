import { PoolClient } from "pg";
import { registrarInteraccion } from "./interacciones";
import { registrarConsentimiento } from "./consentimientos";

// ---------------------------------------------------------------------
// UNIFICAR DOS FICHAS — anexo 07-03, B1.
//
// Una sola transacción y un solo lugar. La operación mueve historia
// clínica y plata de una ficha a otra, y hacerla a mano con cuatro
// UPDATE sueltos termina con la mitad movida y la otra mitad no.
//
// LO QUE NO HACE: borrar. El absorbido queda marcado apuntando al
// sobreviviente, por las razones que argumenta la migración 126.
//
// LAS TRES TABLAS QUE NO SE TOCAN, y por qué cada una:
//
//   * `crm_interacciones` y `crm_consentimiento_historial` prohíben
//     UPDATE con un trigger (108_base_crm.sql). Son append-only porque
//     son la prueba de lo que pasó. En vez de moverlas, las lecturas de
//     la línea de tiempo del sobreviviente UNEN los dos ids
//     (`idsUnificadosHacia`), así que la historia se ve completa sin
//     reescribir una sola fila.
//   * de `fact_comprobantes` se mueve SOLO `receptor_propietario_id`.
//     Las columnas `receptor_nombre`, `receptor_identificacion` y las
//     demás son el retrato del receptor en el momento de emitir, y
//     Hacienda ya tiene ese XML: cambiarlas acá haría que nuestra copia
//     diga algo distinto del comprobante que está afuera.
//
// EL CRÉDITO FRENA LA FUSIÓN. Si los dos clientes tienen línea de
// crédito abierta, la operación se rechaza en vez de inventar una regla
// para juntar dos saldos. Sumarlos cambiaría el límite aprobado;
// quedarse con uno perdería plata. Es una decisión del dueño de la
// clínica, no de este código.
// ---------------------------------------------------------------------

/** Las tablas que se mueven tal cual, sin conflicto posible. */
export const MOVER_CLIENTE: Array<{ tabla: string; columna: string }> = [
  { tabla: "pacientes", columna: "propietario_id" },
  { tabla: "crm_mensajes", columna: "propietario_id" },
  { tabla: "crm_respuestas", columna: "propietario_id" },
  // Solo la FK; el retrato del receptor queda como se emitió.
  { tabla: "fact_comprobantes", columna: "receptor_propietario_id" },
  { tabla: "vta_abonos", columna: "propietario_id" },
  { tabla: "vta_anticipos", columna: "propietario_id" },
  { tabla: "vta_cuentas", columna: "propietario_id" },
  { tabla: "vta_encargos", columna: "propietario_id" },
  // Los que el absorbido había referido pasan a colgar del
  // sobreviviente: si no, el referido apunta a una ficha muerta.
  { tabla: "propietarios", columna: "referido_por_propietario_id" },

  // -------------------------------------------------------------------
  // LAS 30 QUE FALTABAN — 15/12
  // -------------------------------------------------------------------
  //
  // DEFECTO REAL, medido contra el esquema: **50 tablas apuntan al
  // propietario y esta unión movía 10**. Tres más se resolvían aparte
  // (crédito, consentimientos, preferencias) y dos quedaban afuera a
  // propósito. O sea que 25 quedaban apuntando a una ficha marcada como
  // absorbida: el crédito y la fidelización entre ellas, que son
  // justamente dos de las que Miguel nombró.
  //
  // Lo que eso significaba en la práctica: unir dos fichas dejaba los
  // paquetes prepagados, los códigos de referido, las oportunidades, las
  // tareas, las llamadas, los presupuestos y la encuesta de satisfacción
  // colgando de una ficha que ninguna búsqueda muestra. No rompía nada
  // ruidosamente —por eso nadie lo vio—: simplemente la historia del
  // cliente se partía en dos.
  //
  // Estas van con un UPDATE a secas porque NO tienen ninguna restricción
  // única sobre `propietario_id`: comprobado contra
  // `information_schema`, y el verificador lo vuelve a comprobar.
  { tabla: "correos_enviados", columna: "propietario_id" },
  { tabla: "crm_llamadas", columna: "propietario_id" },
  { tabla: "crm_oportunidades", columna: "propietario_id" },
  { tabla: "crm_tareas", columna: "propietario_id" },
  { tabla: "ctl_libro", columna: "propietario_id" },
  { tabla: "exp_firmas_remotas", columna: "propietario_id" },
  { tabla: "fid_beneficios", columna: "propietario_id" },
  { tabla: "fid_inscripciones", columna: "propietario_id" },
  { tabla: "fid_paquetes", columna: "propietario_id" },
  { tabla: "fin_recordatorios_saldo", columna: "propietario_id" },
  { tabla: "nps_encuestas", columna: "propietario_id" },
  { tabla: "pub_tokens", columna: "propietario_id" },
  { tabla: "visita_calificaciones", columna: "propietario_id" },
  { tabla: "voz_cliente", columna: "propietario_id" },
  { tabla: "vta_presupuestos", columna: "propietario_id" },
  { tabla: "wa_envios", columna: "propietario_id" },
  { tabla: "app_cli_solicitudes_cita", columna: "propietario_id" },
  { tabla: "app_instagram_menciones", columna: "propietario_id" },
  { tabla: "app_premios", columna: "propietario_id" },

  // LAS 10 DE LA APP DEL CLIENTE que el verificador destapo el 15/12. Mi
  // conteo inicial decia «40 tablas» y salio de una salida truncada por
  // `tail`: son 50. Por eso la seccion 1 compara contra el esquema en vez
  // de confiar en una lista escrita a mano.
  //
  // Sus claves unicas NO incluyen `propietario_id` --son por `endpoint`,
  // `token_hash`, `atencion_id`, (tenant, tipo, referencia)-- asi que un
  // UPDATE a secas no choca. Comprobado, y el verificador lo reexige.
  { tabla: "app_banner_eventos", columna: "propietario_id" },
  { tabla: "app_cli_citas_sugeridas", columna: "propietario_id" },
  { tabla: "app_cli_codigos", columna: "propietario_id" },
  { tabla: "app_cli_conversaciones", columna: "propietario_id" },
  { tabla: "app_cli_publicaciones", columna: "propietario_id" },
  { tabla: "app_cli_push_dispositivos", columna: "propietario_id" },
  { tabla: "app_cli_seguimientos", columna: "propietario_id" },
  { tabla: "app_cli_sesiones", columna: "propietario_id" },
  { tabla: "app_reto_avisos", columna: "propietario_id" },

  // LA 51, del 16/12. La trajo la migración 313 (limpiezas dentales) y la
  // encontró este mismo verificador, no una revisión: es el aviso de que
  // una tabla nueva con `propietario_id` entra acá en el mismo cambio que
  // la crea. Sin esto, unir dos fichas dejaba la prueba de dónde salió
  // cada limpieza colgando de la ficha absorbida —y con ella la única
  // forma de deshacer la asignación automática—.
  //
  // Va con UPDATE a secas: no tiene restricción única sobre
  // `propietario_id`, solo el índice por tenant.
  { tabla: "limpiezas_dentales_asignadas", columna: "propietario_id" },
];

/**
 * LAS QUE TIENEN UNA RESTRICCIÓN ÚNICA SOBRE `propietario_id`.
 *
 * Un `UPDATE` a secas las revienta cuando las dos fichas tienen fila: la
 * clave se repetiría. Se mueve lo que no choca y lo que choca se borra,
 * porque es literalmente un duplicado de algo que el sobreviviente ya
 * tiene —el mismo reto compartido, el mismo perfil de facturación, el
 * mismo seguimiento de Instagram—.
 *
 * `clave` son las OTRAS columnas de la restricción única, las que junto a
 * `propietario_id` la forman. Están acá y no deducidas en tiempo de
 * ejecución a propósito: una restricción que cambie tiene que romper la
 * compilación o el verificador, no producir un borrado silencioso.
 */
export const MOVER_SI_NO_CHOCA: Array<{ tabla: string; clave: string[] }> = [
  { tabla: "app_compartidos", clave: ["reto_id", "banner_id", "periodo_inicio"] },
  { tabla: "app_instagram_cuentas", clave: ["tenant_id"] },
  { tabla: "app_seguimientos_instagram", clave: ["reto_id"] },
  { tabla: "fact_perfil_clientes", clave: ["perfil_id"] },
  { tabla: "fid_codigos_referido", clave: ["tenant_id", "codigo"] },
  // UNIQUE (propietario_id, terminos_id): si las dos fichas aceptaron los
  // mismos terminos, la del sobreviviente es la que vale.
  { tabla: "app_cli_aceptaciones", clave: ["terminos_id"] },
  // ESTAS DOS ESTABAN EN LA LISTA DE «SE MUEVEN A SECAS» Y NO PODIAN.
  //
  // Las encontro el verificador el 15/12 cuando `mover` paso a devolver
  // los ids: `RETURNING id` reventaba porque no tienen columna `id`, y
  // mirando por que resulto que tienen **CLAVE PRIMARIA** sobre
  // `propietario_id`. Un UPDATE a secas revienta el dia que las dos
  // fichas tengan fila: el mismo cliente invitado a la misma campaña por
  // sus dos fichas es el caso normal, no el raro.
  //
  // Mi seccion 1 no lo habia visto porque preguntaba por restricciones
  // UNIQUE y una clave primaria no lo es: ahora pregunta por las dos.
  { tabla: "crm_campana_destinatarios", clave: ["campana_id"] },
  // PK = propietario_id a secas: una fila por cliente, asi que cualquier
  // fila del absorbido choca si el sobreviviente ya tiene la suya.
  { tabla: "app_cli_aviso_asistente", clave: [] },
];

/**
 * QUE COLUMNA IDENTIFICA A LA FILA MOVIDA, cuando no es `id`.
 *
 * `crm_unificacion_filas.fila_id` guarda un uuid para poder devolver la
 * fila exacta al deshacer. Tres tablas no tienen columna `id` —su clave
 * es compuesta— asi que se guarda la columna que, junto con el
 * propietario, la identifica.
 */
export const COLUMNA_DE_LA_FILA: Record<string, string> = {
  crm_campana_destinatarios: "campana_id",
  // Una sola fila por cliente: con el propietario alcanza para encontrarla.
  app_cli_aviso_asistente: "propietario_id",
  crm_preferencias_contacto: "propietario_id",
};

/** La columna por la que se identifica una fila de esa tabla. */
export function columnaDeLaFila(tabla: string): string {
  return COLUMNA_DE_LA_FILA[tabla] ?? "id";
}

/**
 * LAS QUE NO SE MUEVEN, Y POR QUÉ CADA UNA.
 *
 * Existe para que el verificador pueda exigir que **toda** tabla con
 * `propietario_id` esté en una de las tres listas. Una tabla nueva que no
 * aparezca en ninguna hace fallar el verificador, que es lo que impide
 * que esto se vuelva a quedar corto.
 */
export const NO_SE_MUEVEN_DEL_CLIENTE: Record<string, string> = {
  crm_interacciones:
    "Un trigger prohíbe UPDATE y DELETE (108_base_crm.sql:145). La línea de " +
    "tiempo del sobreviviente une los dos ids con `idsUnificadosHacia`, así " +
    "que la historia se ve completa sin reescribir una fila.",
  crm_consentimiento_historial:
    "El mismo trigger, y el mismo motivo: un consentimiento es un hecho " +
    "fechado, no un dato editable.",
  crm_consentimientos:
    "Se resuelve con su propia regla, más abajo: GANA LA NEGATIVA. Un " +
    "UPDATE ciego podría convertir un «no» en un «sí».",
  crm_preferencias_contacto:
    "Se resuelve aparte: queda la del sobreviviente si tiene, y si no la " +
    "del absorbido. Tiene UNIQUE sobre propietario_id.",
  vta_credito_cliente:
    "Se resuelve aparte, y si los DOS tienen línea abierta la unión se " +
    "RECHAZA: juntar dos límites aprobados es una decisión del dueño de la " +
    "clínica, no de este código.",
  propietarios:
    "Es la tabla de las fichas. `referido_por_propietario_id` sí se mueve " +
    "(está en MOVER_CLIENTE); `unificado_hacia_id` es lo que esta " +
    "operación escribe.",
};

const MOVER_PACIENTE: Array<{ tabla: string; columna: string }> = [
  { tabla: "casos", columna: "paciente_id" },
  { tabla: "citas", columna: "paciente_id" },
  { tabla: "atenciones", columna: "paciente_id" },
  { tabla: "archivos", columna: "paciente_id" },
  { tabla: "recetas", columna: "paciente_id" },
  { tabla: "cuidados_preventivos", columna: "paciente_id" },
  { tabla: "exp_alergias", columna: "paciente_id" },
  { tabla: "exp_problemas", columna: "paciente_id" },
  { tabla: "exp_consentimientos", columna: "paciente_id" },
  { tabla: "exp_estudios_lab", columna: "paciente_id" },
  { tabla: "exp_grooming", columna: "paciente_id" },
  { tabla: "exp_grooming_hallazgos", columna: "paciente_id" },
  { tabla: "inv_movimientos", columna: "paciente_id" },
  { tabla: "lista_espera", columna: "paciente_id" },
  { tabla: "notificaciones", columna: "paciente_id" },
  { tabla: "vta_cargos", columna: "paciente_id" },
  { tabla: "crm_mensajes", columna: "paciente_id" },
  // Misma tabla de la 313, por su otra columna: unir dos mascotas del
  // mismo dueño tiene el mismo problema que unir dos clientes.
  { tabla: "limpiezas_dentales_asignadas", columna: "paciente_id" },
];

/** Los campos del cliente que la pantalla deja elegir uno por uno. */
export const CAMPOS_ELEGIBLES_CLIENTE = [
  "nombre",
  "telefono",
  "email",
  "direccion",
  "fuente_referencia_id",
] as const;

/** Los del paciente. */
export const CAMPOS_ELEGIBLES_PACIENTE = [
  "nombre",
  "especie",
  "raza_id",
  "sexo",
  "estado_reproductivo",
  "fecha_nacimiento",
  "edad_anios",
  "microchip",
  "color",
  "pelaje",
  "caracter",
  "habitat",
  "tipo_dieta",
  "alimentacion_detalle",
  "alergias",
  "alerta_manejo",
  "notas",
] as const;

export interface ResultadoUnificacion {
  /** La fila de auditoria, que es por donde se deshace. */
  unificacionId?: string;
  sobrevivienteId: string;
  absorbidoId: string;
  /** Cuántas filas se movieron, por tabla. Solo las que movieron algo. */
  movido: Record<string, number>;
  /** Lo que hubo que resolver, en castellano, para el informe y la UI. */
  conflictos: string[];
}

/** La fusión no se puede hacer y hay que decir por qué, no fallar feo. */
export class UnificacionImposible extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "UnificacionImposible";
  }
}

/**
 * Todos los ids que terminan en este cliente (o paciente), incluido él.
 *
 * RESUELVE LA CADENA, no un solo salto: A absorbido por B y B absorbido
 * por C tiene que devolver los tres cuando se pregunta por C. Sin la
 * recursión, la línea de tiempo de C perdería la historia de A, que es
 * justo lo que la fusión prometió conservar.
 */
export async function idsUnificadosHacia(
  db: PoolClient,
  tabla: "propietarios" | "pacientes",
  id: string
): Promise<string[]> {
  const r = await db.query<{ id: string }>(
    `WITH RECURSIVE absorbidos AS (
       SELECT id FROM ${tabla} WHERE id = $1
       UNION
       SELECT t.id FROM ${tabla} t JOIN absorbidos a ON t.unificado_hacia_id = a.id
     )
     SELECT id FROM absorbidos`,
    [id]
  );
  return r.rows.map((f) => f.id);
}

/**
 * A dónde apunta hoy una ficha absorbida.
 *
 * Devuelve el id vivo al final de la cadena, o el mismo id si no fue
 * absorbida. Lo usan las pantallas que reciben un id viejo —un enlace
 * guardado, un número de expediente anotado en un carnet— para llevar a
 * la ficha que existe en vez de mostrar una vacía.
 */
export async function fichaViva(
  db: PoolClient,
  tabla: "propietarios" | "pacientes",
  id: string
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `WITH RECURSIVE cadena AS (
       SELECT id, unificado_hacia_id FROM ${tabla} WHERE id = $1
       UNION ALL
       SELECT t.id, t.unificado_hacia_id
         FROM ${tabla} t JOIN cadena c ON t.id = c.unificado_hacia_id
     )
     SELECT id FROM cadena WHERE unificado_hacia_id IS NULL LIMIT 1`,
    [id]
  );
  return r.rows[0]?.id ?? id;
}

async function exigirFusionables(
  db: PoolClient,
  tabla: "propietarios" | "pacientes",
  sobrevivienteId: string,
  absorbidoId: string
): Promise<{ sobreviviente: Record<string, unknown>; absorbido: Record<string, unknown> }> {
  if (sobrevivienteId === absorbidoId) {
    throw new UnificacionImposible("Hay que elegir dos fichas distintas.");
  }
  const r = await db.query<Record<string, unknown>>(
    `SELECT * FROM ${tabla} WHERE id = ANY($1::uuid[])`,
    [[sobrevivienteId, absorbidoId]]
  );
  const sobreviviente = r.rows.find((f) => f.id === sobrevivienteId);
  const absorbido = r.rows.find((f) => f.id === absorbidoId);
  // La RLS ya filtró por clínica: si no aparece, o no existe o es de
  // otra clínica, y las dos cosas se contestan igual.
  if (!sobreviviente || !absorbido) {
    throw new UnificacionImposible("Una de las dos fichas no existe en esta clínica.");
  }
  if (sobreviviente.unificado_hacia_id || absorbido.unificado_hacia_id) {
    throw new UnificacionImposible(
      "Una de las dos fichas ya fue unificada antes. Abrí la ficha viva y unificá desde ahí."
    );
  }
  return { sobreviviente, absorbido };
}

/** Un UPDATE de FK que devuelve cuántas filas movió. */
/**
 * QUE FILAS SE MOVIERON, no cuantas.
 *
 * `detalle.movido` guarda un conteo, y con un conteo NO HAY REVERSA: una
 * vez unidas las dos fichas, las 180 ventas que vinieron de la absorbida
 * son indistinguibles de las que el sobreviviente ya tenia. Por eso cada
 * `mover` devuelve los ids y la union los guarda en
 * `crm_unificacion_filas` (migracion 307).
 */
export interface FilasMovidas {
  tabla: string;
  columna: string;
  ids: string[];
}

async function mover(
  db: PoolClient,
  tabla: string,
  columna: string,
  deId: string,
  aId: string,
  registro?: FilasMovidas[]
): Promise<number> {
  const cual = columnaDeLaFila(tabla);
  const r = await db.query<{ fila: string }>(
    `UPDATE ${tabla} SET ${columna} = $2 WHERE ${columna} = $1 RETURNING ${cual} AS fila`,
    [deId, aId]
  );
  if (registro && r.rowCount) {
    registro.push({ tabla, columna, ids: r.rows.map((f) => f.fila) });
  }
  return r.rowCount ?? 0;
}

/** Las filas movidas, a la auditoria. Un INSERT por tabla, no uno por fila. */
async function guardarFilasMovidas(
  db: PoolClient,
  tenantId: string,
  unificacionId: string,
  movidas: FilasMovidas[]
): Promise<void> {
  for (const m of movidas) {
    if (m.ids.length === 0) continue;
    await db.query(
      `INSERT INTO crm_unificacion_filas (tenant_id, unificacion_id, tabla, columna, fila_id)
       SELECT $1, $2, $3, $4, x FROM unnest($5::uuid[]) AS x`,
      [tenantId, unificacionId, m.tabla, m.columna, m.ids]
    );
  }
}

/** Los valores elegidos, aplicados al sobreviviente. */
async function aplicarElegidos(
  db: PoolClient,
  tabla: "propietarios" | "pacientes",
  id: string,
  permitidos: readonly string[],
  elegido: Record<string, unknown> | undefined
): Promise<Record<string, unknown>> {
  const usados: Record<string, unknown> = {};
  const sets: string[] = [];
  const valores: unknown[] = [];
  for (const campo of permitidos) {
    if (elegido && campo in elegido) {
      valores.push(elegido[campo] === "" ? null : elegido[campo]);
      sets.push(`${campo} = $${valores.length}`);
      usados[campo] = elegido[campo];
    }
  }
  if (sets.length === 0) return usados;
  valores.push(id);
  await db.query(`UPDATE ${tabla} SET ${sets.join(", ")} WHERE id = $${valores.length}`, valores);
  return usados;
}

// ---------------------------------------------------------------------
// CLIENTES
// ---------------------------------------------------------------------
export async function unificarClientes(
  db: PoolClient,
  tenantId: string,
  datos: {
    sobrevivienteId: string;
    absorbidoId: string;
    /** Campo → valor elegido. Lo que no venga, queda como está. */
    elegido?: Record<string, unknown>;
    personaId?: string;
  }
): Promise<ResultadoUnificacion> {
  const { sobrevivienteId, absorbidoId, personaId } = datos;
  const { sobreviviente, absorbido } = await exigirFusionables(
    db,
    "propietarios",
    sobrevivienteId,
    absorbidoId
  );

  const conflictos: string[] = [];
  const movido: Record<string, number> = {};
  // QUE filas se movieron, para poder deshacerlo. Ver `mover`.
  const movidas: FilasMovidas[] = [];

  // -------------------------------------------------------------------
  // 1. EL CRÉDITO, ANTES DE MOVER NADA.
  //
  // Se chequea primero para que el rechazo no deje la transacción a
  // medio camino: mover diez tablas y después abortar funciona por el
  // ROLLBACK, pero el mensaje de error llega después de un trabajo que
  // no hacía falta.
  // -------------------------------------------------------------------
  const credito = await db.query<{ propietario_id: string; limite: string; habilitado: boolean }>(
    `SELECT propietario_id, limite::text AS limite, habilitado FROM vta_credito_cliente
      WHERE propietario_id = ANY($1::uuid[])`,
    [[sobrevivienteId, absorbidoId]]
  );
  const habilitadas = credito.rows.filter((c) => c.habilitado);
  if (habilitadas.length === 2) {
    // DOS LÍMITES APROBADOS NO SE SUMAN NI SE DESCARTAN. El límite es
    // cuánto le fía la clínica a esa persona: sumar dos aprobaciones le
    // duplicaría el crédito sin que nadie lo haya autorizado, y quedarse
    // con uno podría bajárselo a la mitad. La decide el dueño.
    throw new UnificacionImposible(
      `Las dos fichas tienen línea de crédito habilitada (${habilitadas.map((c) => c.limite).join(" y ")}). Deshabilitá una de las dos antes de unificar: qué límite de crédito queda es una decisión de la clínica, no del sistema.`
    );
  }
  if (credito.rows.length === 2) {
    // Una de las dos está deshabilitada: es configuración sin usar, y la
    // columna es única por cliente, así que no puede mudarse. Se borra
    // la del absorbido, que es la ficha que deja de existir.
    const sobra = credito.rows.find((c) => !c.habilitado)!;
    await db.query(`DELETE FROM vta_credito_cliente WHERE propietario_id = $1`, [
      sobra.propietario_id === absorbidoId ? absorbidoId : sobrevivienteId,
    ]);
    if (sobra.propietario_id === sobrevivienteId) {
      movido.vta_credito_cliente = await mover(
        db,
        "vta_credito_cliente",
        "propietario_id",
        absorbidoId,
        sobrevivienteId,
        movidas
      );
    }
    conflictos.push(
      "Las dos fichas tenían línea de crédito y una estaba deshabilitada. Quedó la habilitada."
    );
  } else if (credito.rows.length === 1 && credito.rows[0].propietario_id === absorbidoId) {
    movido.vta_credito_cliente = await mover(
      db,
      "vta_credito_cliente",
      "propietario_id",
      absorbidoId,
      sobrevivienteId,
      movidas
    );
    conflictos.push(
      `La línea de crédito (límite ${credito.rows[0].limite}) pasó a la ficha que sobrevivió.`
    );
  }

  // -------------------------------------------------------------------
  // 2. LOS CONSENTIMIENTOS: GANA LA NEGATIVA.
  //
  // No es una preferencia estética. Si el cliente dijo en una de las
  // dos fichas que no quiere promociones, unificar no puede ser la
  // forma de volver a tener permiso para mandárselas. El criterio es el
  // mismo de toda la ley 8968: ante la duda, no.
  // -------------------------------------------------------------------
  const consAbsorbido = await db.query<{ canal: string; finalidad: string; otorgado: boolean }>(
    `SELECT canal, finalidad, otorgado FROM crm_consentimientos WHERE propietario_id = $1`,
    [absorbidoId]
  );
  for (const c of consAbsorbido.rows) {
    const delSobreviviente = await db.query<{ otorgado: boolean }>(
      `SELECT otorgado FROM crm_consentimientos
        WHERE propietario_id = $1 AND canal = $2 AND finalidad = $3`,
      [sobrevivienteId, c.canal, c.finalidad]
    );
    if (delSobreviviente.rows.length === 0) {
      // No hay conflicto: la fila se muda y el historial del
      // sobreviviente registra que ahora tiene este consentimiento.
      await registrarConsentimiento(db, tenantId, {
        propietarioId: sobrevivienteId,
        canal: c.canal as "correo" | "whatsapp",
        finalidad: c.finalidad as "salud" | "promociones",
        otorgado: c.otorgado,
        fuente: "unificacion",
        personaId,
        nota: `Viene de la ficha unificada de ${String(absorbido.nombre)}.`,
      });
      continue;
    }
    if (delSobreviviente.rows[0].otorgado && !c.otorgado) {
      await registrarConsentimiento(db, tenantId, {
        propietarioId: sobrevivienteId,
        canal: c.canal as "correo" | "whatsapp",
        finalidad: c.finalidad as "salud" | "promociones",
        otorgado: false,
        fuente: "unificacion",
        personaId,
        nota: `En la ficha de ${String(absorbido.nombre)} estaba en NO, y al unificar gana la negativa.`,
      });
      conflictos.push(
        `${c.finalidad} por ${c.canal}: una ficha decía que sí y la otra que no. Quedó en NO.`
      );
    }
  }
  // Las filas del absorbido se borran: `crm_consentimientos` es el
  // estado actual, no el historial. El historial —que es el que
  // prueba— no se toca nunca.
  await db.query(`DELETE FROM crm_consentimientos WHERE propietario_id = $1`, [absorbidoId]);

  // -------------------------------------------------------------------
  // 3. LAS PREFERENCIAS DE CONTACTO: la del sobreviviente, si tiene.
  //
  // La clave primaria es el propietario, así que no pueden convivir. Se
  // queda la del sobreviviente porque es la ficha que la clínica eligió
  // conservar; si no tiene ninguna, se muda la del absorbido en vez de
  // perderla.
  // -------------------------------------------------------------------
  const prefSobreviviente = await db.query(
    `SELECT 1 FROM crm_preferencias_contacto WHERE propietario_id = $1`,
    [sobrevivienteId]
  );
  if (prefSobreviviente.rows.length > 0) {
    const borradas = await db.query(
      `DELETE FROM crm_preferencias_contacto WHERE propietario_id = $1`,
      [absorbidoId]
    );
    if ((borradas.rowCount ?? 0) > 0) {
      conflictos.push("Las dos fichas tenían preferencias de contacto. Quedaron las de la que sobrevivió.");
    }
  } else {
    movido.crm_preferencias_contacto = await mover(
      db,
      "crm_preferencias_contacto",
      "propietario_id",
      absorbidoId,
      sobrevivienteId,
      movidas
    );
  }

  // -------------------------------------------------------------------
  // 4. LOS PERFILES DE FACTURACIÓN.
  //
  // UNIQUE (perfil_id, propietario_id): si los dos están enlazados al
  // mismo perfil, el enlace del absorbido se borra porque es el mismo
  // enlace. Y como solo puede haber un perfil predeterminado por
  // cliente, los que llegan del absorbido dejan de ser predeterminados
  // si el sobreviviente ya tiene uno.
  // -------------------------------------------------------------------
  await db.query(
    `DELETE FROM fact_perfil_clientes
      WHERE propietario_id = $1
        AND perfil_id IN (SELECT perfil_id FROM fact_perfil_clientes WHERE propietario_id = $2)`,
    [absorbidoId, sobrevivienteId]
  );
  const tienePredeterminado = await db.query(
    `SELECT 1 FROM fact_perfil_clientes WHERE propietario_id = $1 AND es_predeterminado`,
    [sobrevivienteId]
  );
  if (tienePredeterminado.rows.length > 0) {
    const bajados = await db.query(
      `UPDATE fact_perfil_clientes SET es_predeterminado = false
        WHERE propietario_id = $1 AND es_predeterminado`,
      [absorbidoId]
    );
    if ((bajados.rowCount ?? 0) > 0) {
      conflictos.push(
        "Las dos fichas tenían un receptor de facturación predeterminado. Quedó el de la que sobrevivió."
      );
    }
  }
  movido.fact_perfil_clientes = await mover(
    db,
    "fact_perfil_clientes",
    "propietario_id",
    absorbidoId,
    sobrevivienteId,
    movidas
  );

  // -------------------------------------------------------------------
  // 5. LA IDENTIFICACIÓN, cuando el sobreviviente no tiene.
  //
  // Es el caso normal del duplicado real: la ficha vieja tiene la cédula
  // y la nueva no, porque la cargó alguien con prisa. Sin esto, la
  // clínica unifica y se queda sin poder facturarle.
  //
  // Hay que SACARLA del absorbido antes de ponerla: el índice único
  // `propietarios_identificacion_unica` es por clínica y la fila del
  // absorbido sigue existiendo. Eso vacía un dato de una ficha muerta,
  // y la auditoría guarda cuál era.
  // -------------------------------------------------------------------
  if (!sobreviviente.numero_identificacion && absorbido.numero_identificacion) {
    await db.query(
      `UPDATE propietarios SET tipo_identificacion_id = NULL, numero_identificacion = NULL
        WHERE id = $1`,
      [absorbidoId]
    );
    await db.query(
      `UPDATE propietarios SET tipo_identificacion_id = $2, numero_identificacion = $3
        WHERE id = $1`,
      [sobrevivienteId, absorbido.tipo_identificacion_id, absorbido.numero_identificacion]
    );
    conflictos.push(
      `La identificación ${String(absorbido.numero_identificacion)} pasó a la ficha que sobrevivió, que no tenía.`
    );
  } else if (
    sobreviviente.numero_identificacion &&
    absorbido.numero_identificacion &&
    sobreviviente.numero_identificacion !== absorbido.numero_identificacion
  ) {
    // DOS IDENTIFICACIONES DISTINTAS NO SE UNIFICAN SOLAS. Puede ser un
    // error de tipeo o pueden ser dos personas distintas con el mismo
    // teléfono —una pareja, una oficina—, y acertar no es tarea del
    // sistema.
    conflictos.push(
      `Las dos fichas tienen identificaciones distintas (${String(sobreviviente.numero_identificacion)} y ${String(absorbido.número_identificacion)}). Quedó la de la ficha que sobrevivió: revisá que sean la misma persona.`
    );
  }

  // -------------------------------------------------------------------
  // 6. EL RESTO, tal cual.
  // -------------------------------------------------------------------
  for (const { tabla, columna } of MOVER_CLIENTE) {
    const n = await mover(db, tabla, columna, absorbidoId, sobrevivienteId, movidas);
    if (n > 0) movido[`${tabla}.${columna}`] = n;
  }

  // LAS DE CLAVE ÚNICA: se mueve lo que no choca y se borra lo que sí,
  // porque lo que choca es un duplicado de algo que el sobreviviente ya
  // tiene. Ver el comentario de `MOVER_SI_NO_CHOCA`.
  for (const { tabla, clave } of MOVER_SI_NO_CHOCA) {
    const iguales = clave.map((c) => `o.${c} = t.${c}`).join(" AND ");
    const movidasAca = await db.query<{ fila: string }>(
      `UPDATE ${tabla} t SET propietario_id = $2
        WHERE t.propietario_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM ${tabla} o
             WHERE o.propietario_id = $2${iguales ? ` AND ${iguales}` : ""}
          )
       RETURNING t.${columnaDeLaFila(tabla)} AS fila`,
      [absorbidoId, sobrevivienteId]
    );
    if ((movidasAca.rowCount ?? 0) > 0) {
      movido[`${tabla}.propietario_id`] = movidasAca.rowCount ?? 0;
      movidas.push({ tabla, columna: "propietario_id", ids: movidasAca.rows.map((f) => f.fila) });
    }

    // LO QUE QUEDÓ ES DUPLICADO, y se borra DESPUÉS de mover, no antes:
    // al revés se perdería la fila buena cuando el sobreviviente no
    // tenía ninguna.
    const sobrantes = await db.query(
      `DELETE FROM ${tabla} WHERE propietario_id = $1`,
      [absorbidoId]
    );
    if ((sobrantes.rowCount ?? 0) > 0) {
      movido[`${tabla}.duplicadas_borradas`] = sobrantes.rowCount ?? 0;
    }
  }

  // -------------------------------------------------------------------
  // 7. EL CONTACTO QUE FALTA SE COMPLETA, Y DESPUÉS LO ELEGIDO
  // -------------------------------------------------------------------
  //
  // «Los datos de contacto que la ficha que queda no tenga se completan
  // con los de las otras» (Miguel, 15/12). NO ESTABA: la unión movía todo
  // y dejaba la ficha superviviente tal como estaba, así que absorber una
  // ficha que tenía el correo y el teléfono que a la otra le faltaban
  // perdía los dos. El dato seguía en la base —la absorbida no se borra—
  // pero ninguna pantalla lo mostraba.
  //
  // SOLO LO QUE ESTÁ VACÍO. Nunca se pisa un dato que la ficha que queda
  // ya tiene: si las dos tienen teléfono, el de la que queda es el que
  // alguien eligió conservar, y cambiárselo sería decidir por esa
  // persona.
  //
  // VA ANTES DE `aplicarElegidos` a propósito: lo que la persona eligió
  // campo por campo en la pantalla gana sobre el relleno automático.
  // LA FICHA QUE QUEDA, TAL COMO ESTABA. Es lo unico que permite
  // devolverle sus valores si la union se deshace: el relleno y los
  // elegidos la pisan, y `elegido` guarda lo que quedo, no lo que habia.
  const antes = await db.query<{ fila: Record<string, unknown> }>(
    `SELECT to_jsonb(p) AS fila FROM propietarios p WHERE p.id = $1`,
    [sobrevivienteId]
  );

  const rellenado: Record<string, unknown> = {};
  const CONTACTO_QUE_SE_COMPLETA = ["telefono", "email", "direccion"] as const;
  const delAbsorbido = await db.query<Record<string, string | null>>(
    `SELECT ${CONTACTO_QUE_SE_COMPLETA.join(", ")} FROM propietarios WHERE id = $1`,
    [absorbidoId]
  );
  const vacio = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
  for (const campo of CONTACTO_QUE_SE_COMPLETA) {
    const valor = delAbsorbido.rows[0]?.[campo];
    if (vacio(valor)) continue;
    const puesto = await db.query(
      `UPDATE propietarios SET ${campo} = $2
        WHERE id = $1 AND (${campo} IS NULL OR btrim(${campo}) = '')`,
      [sobrevivienteId, valor]
    );
    if ((puesto.rowCount ?? 0) > 0) rellenado[campo] = valor;
  }

  const elegidos = await aplicarElegidos(
    db,
    "propietarios",
    sobrevivienteId,
    CAMPOS_ELEGIBLES_CLIENTE,
    datos.elegido
  );
  await db.query(
    `UPDATE propietarios
        SET unificado_hacia_id = $2, unificado_en = now(), unificado_por = $3
      WHERE id = $1`,
    [absorbidoId, sobrevivienteId, personaId ?? null]
  );

  await registrarInteraccion(db, {
    tenantId,
    tipo: "cliente_unificado",
    propietarioId: sobrevivienteId,
    origenTabla: "propietarios",
    origenId: absorbidoId,
    personaId,
    resumen: `Absorbió la ficha de ${String(absorbido.nombre)}`,
  });
  const auditoria = await db.query<{ id: string }>(
    `INSERT INTO crm_unificaciones
       (tenant_id, entidad, sobreviviente_id, absorbido_id, sobreviviente_nombre,
        absorbido_nombre, detalle, hecho_por)
     VALUES ($1,'cliente',$2,$3,$4,$5,$6,$7)
     RETURNING id`,
    [
      tenantId,
      sobrevivienteId,
      absorbidoId,
      String(sobreviviente.nombre),
      String(absorbido.nombre),
      // `rellenado` tambien va a la auditoria: es un cambio en la ficha
      // que queda, y sin registrarlo no habria como deshacerlo.
      JSON.stringify({
        movido,
        elegido: elegidos,
        rellenado,
        conflictos,
        antes: antes.rows[0]?.fila ?? {},
      }),
      personaId ?? null,
    ]
  );
  await guardarFilasMovidas(db, tenantId, auditoria.rows[0].id, movidas);

  return { sobrevivienteId, absorbidoId, movido, conflictos, unificacionId: auditoria.rows[0].id };
}

// ---------------------------------------------------------------------
// PACIENTES
// ---------------------------------------------------------------------
export async function unificarPacientes(
  db: PoolClient,
  tenantId: string,
  datos: {
    sobrevivienteId: string;
    absorbidoId: string;
    elegido?: Record<string, unknown>;
    personaId?: string;
  }
): Promise<ResultadoUnificacion> {
  const { sobrevivienteId, absorbidoId, personaId } = datos;
  const { sobreviviente, absorbido } = await exigirFusionables(
    db,
    "pacientes",
    sobrevivienteId,
    absorbidoId
  );

  const conflictos: string[] = [];
  const movido: Record<string, number> = {};

  // DOS DUEÑOS DISTINTOS NO SE UNIFICAN SOLOS. Puede ser el mismo perro
  // que cambió de dueño —y entonces hay dos expedientes legítimos, uno
  // por dueño— o puede ser un homónimo. Unificarlos movería la historia
  // clínica de una familia a otra, que es justo lo que no se puede
  // deshacer: primero se unifican los clientes.
  if (sobreviviente.propietario_id !== absorbido.propietario_id) {
    throw new UnificacionImposible(
      "Los dos pacientes están a nombre de clientes distintos. Si es el mismo dueño registrado dos veces, unificá primero los clientes."
    );
  }

  for (const { tabla, columna } of MOVER_PACIENTE) {
    const n = await mover(db, tabla, columna, absorbidoId, sobrevivienteId);
    if (n > 0) movido[`${tabla}.${columna}`] = n;
  }

  // EL NÚMERO DE EXPEDIENTE VIEJO, BUSCABLE. Se suman el número del
  // absorbido y los alias que el absorbido ya tenía: una fusión puede
  // encadenarse y el número del primero no se puede perder en el camino.
  const numeroAbsorbido = absorbido.numero_expediente;
  await db.query(
    `UPDATE pacientes
        SET numero_expediente_alias = (
              SELECT array_agg(DISTINCT x) FROM unnest(
                numero_expediente_alias
                || $2::text[]
                || ARRAY[$3::text]
              ) AS x WHERE x IS NOT NULL AND x <> ''
            )
      WHERE id = $1`,
    [
      sobrevivienteId,
      (absorbido.numero_expediente_alias as string[]) ?? [],
      numeroAbsorbido === null || numeroAbsorbido === undefined ? "" : String(numeroAbsorbido),
    ]
  );

  const elegidos = await aplicarElegidos(
    db,
    "pacientes",
    sobrevivienteId,
    CAMPOS_ELEGIBLES_PACIENTE,
    datos.elegido
  );
  await db.query(
    `UPDATE pacientes
        SET unificado_hacia_id = $2, unificado_en = now(), unificado_por = $3,
            -- El absorbido no vuelve a contar como paciente activo de la
            -- clínica: ni en el fichero, ni en los avisos, ni en los
            -- números del dashboard.
            estado = CASE WHEN estado = 'activo' THEN 'baja_otro' ELSE estado END,
            baja_motivo = COALESCE(baja_motivo, 'Ficha unificada'),
            baja_en = COALESCE(baja_en, now())
      WHERE id = $1`,
    [absorbidoId, sobrevivienteId, personaId ?? null]
  );
  conflictos.push(
    `El expediente ${String(numeroAbsorbido)} sigue encontrando a ${String(sobreviviente.nombre)}.`
  );

  await registrarInteraccion(db, {
    tenantId,
    tipo: "cliente_unificado",
    propietarioId: String(sobreviviente.propietario_id),
    pacienteId: sobrevivienteId,
    origenTabla: "pacientes",
    origenId: absorbidoId,
    personaId,
    resumen: `${String(sobreviviente.nombre)} absorbió el expediente de ${String(absorbido.nombre)}`,
  });
  await db.query(
    `INSERT INTO crm_unificaciones
       (tenant_id, entidad, sobreviviente_id, absorbido_id, sobreviviente_nombre,
        absorbido_nombre, detalle, hecho_por)
     VALUES ($1,'paciente',$2,$3,$4,$5,$6,$7)`,
    [
      tenantId,
      sobrevivienteId,
      absorbidoId,
      String(sobreviviente.nombre),
      String(absorbido.nombre),
      JSON.stringify({ movido, elegido: elegidos, conflictos }),
      personaId ?? null,
    ]
  );

  return { sobrevivienteId, absorbidoId, movido, conflictos };
}

/** Las fusiones hechas, para la pantalla de duplicados. */
export async function unificacionesHechas(
  db: PoolClient,
  limite = 20
): Promise<
  Array<{
    id: string;
    entidad: string;
    sobreviviente_id: string;
    sobreviviente_nombre: string;
    absorbido_nombre: string;
    hecho_en: string;
    hecho_por_nombre: string | null;
    /** NULL = la unión sigue en pie. */
    deshecha_en: string | null;
    deshecha_por_nombre: string | null;
  }>
> {
  const r = await db.query(
    `SELECT u.id, u.entidad, u.sobreviviente_id, u.sobreviviente_nombre, u.absorbido_nombre,
            u.hecho_en, p.nombre AS hecho_por_nombre,
            d.deshecha_en, q.nombre AS deshecha_por_nombre
       FROM crm_unificaciones u
       LEFT JOIN personas p ON p.id = u.hecho_por
       LEFT JOIN crm_unificaciones_deshechas d ON d.unificacion_id = u.id
       LEFT JOIN personas q ON q.id = d.deshecha_por
      ORDER BY u.hecho_en DESC
      LIMIT $1`,
    [limite]
  );
  return r.rows;
}

// ---------------------------------------------------------------------
// DESHACER UNA UNIÓN
// ---------------------------------------------------------------------
//
// Miguel lo pidió el 15/12 junto con la auditoría, y con razón: la unión
// de dos fichas es la operación menos reversible del sistema —mueve
// historia clínica y plata— y las propuestas se arman con el nombre, que
// es la señal más débil. Equivocarse va a pasar.
//
// ES UNA REVERSA DE VERDAD, no «desmarcar la ficha»: devuelve cada fila
// movida a la ficha de la que vino, usando `crm_unificacion_filas`
// (migración 307), y le devuelve al sobreviviente los valores que tenía
// antes del relleno de contacto y de la elección campo por campo.
//
// LO QUE NO VUELVE, y se dice en vez de taparlo:
//
//   · las filas de `MOVER_SI_NO_CHOCA` que se **borraron** por chocar con
//     una que el sobreviviente ya tenía. Eran duplicados de algo que
//     existe, así que la ficha no queda incompleta, pero la fila
//     específica no está.
//   · la línea de crédito deshabilitada que se borró por el mismo motivo.
//
// Las dos quedan contadas en `detalle.movido` para que quien deshaga sepa
// exactamente qué no volvió.
export class ReversaImposible extends Error {}

export async function deshacerUnificacion(
  db: PoolClient,
  tenantId: string,
  unificacionId: string,
  personaId?: string | null
): Promise<{
  devueltas: Record<string, number>;
  camposRestaurados: string[];
  noVolvieron: Record<string, number>;
}> {
  const u = await db.query<{
    entidad: string;
    sobreviviente_id: string;
    absorbido_id: string;
    detalle: {
      movido?: Record<string, number>;
      rellenado?: Record<string, unknown>;
      elegido?: Record<string, unknown>;
      antes?: Record<string, unknown>;
    };
    deshecha_en: Date | null;
  }>(
    // `deshecha_en` sale de la tabla de al lado y no de una columna
    // propia: `crm_unificaciones` es SOLO DE INSERCIÓN (migración 126).
    `SELECT u.entidad, u.sobreviviente_id, u.absorbido_id, u.detalle, d.deshecha_en
       FROM crm_unificaciones u
       LEFT JOIN crm_unificaciones_deshechas d ON d.unificacion_id = u.id
      WHERE u.tenant_id = $1 AND u.id = $2`,
    [tenantId, unificacionId]
  );
  if (u.rowCount === 0) throw new ReversaImposible("Esa unión no existe en esta clínica.");
  const fila = u.rows[0];
  if (fila.deshecha_en) {
    throw new ReversaImposible("Esa unión ya se había deshecho.");
  }
  if (fila.entidad !== "cliente") {
    throw new ReversaImposible("Por ahora solo se deshacen uniones de clientes.");
  }

  // EL ORDEN IMPORTA: si la ficha absorbida se usó como sobreviviente de
  // otra unión posterior, deshacer esta primero dejaría filas apuntando a
  // una ficha que vuelve a estar oculta.
  const encadenada = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_unificaciones u
      WHERE u.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM crm_unificaciones_deshechas d
                         WHERE d.unificacion_id = u.id)
        AND u.sobreviviente_id = $2 AND u.hecho_en > (
          SELECT hecho_en FROM crm_unificaciones WHERE id = $3)`,
    [tenantId, fila.absorbido_id, unificacionId]
  );
  if (Number(encadenada.rows[0].n) > 0) {
    throw new ReversaImposible(
      "Después de esta unión, la ficha absorbida absorbió a su vez a otra. Deshacé primero la " +
        "más reciente: si no, quedarían fichas colgando de una que vuelve a estar oculta."
    );
  }

  // 1. CADA FILA, A LA FICHA DE LA QUE VINO.
  const filas = await db.query<{ tabla: string; columna: string; fila_id: string }>(
    `SELECT tabla, columna, fila_id FROM crm_unificacion_filas
      WHERE tenant_id = $1 AND unificacion_id = $2`,
    [tenantId, unificacionId]
  );
  const devueltas: Record<string, number> = {};
  const porTabla = new Map<string, string[]>();
  for (const f of filas.rows) {
    const clave = `${f.tabla}|${f.columna}`;
    porTabla.set(clave, [...(porTabla.get(clave) ?? []), f.fila_id]);
  }
  for (const [clave, ids] of porTabla) {
    const [tabla, columna] = clave.split("|");
    const r = await db.query(
      `UPDATE ${tabla} SET ${columna} = $2
        WHERE ${columnaDeLaFila(tabla)} = ANY($1::uuid[]) AND ${columna} = $3`,
      [ids, fila.absorbido_id, fila.sobreviviente_id]
    );
    devueltas[`${tabla}.${columna}`] = r.rowCount ?? 0;
  }

  // 2. LA FICHA QUE QUEDÓ, COMO ESTABA.
  //
  // Solo los campos que esta unión tocó: el relleno de contacto y los
  // elegidos. Restaurar la fila entera pisaría cualquier edición que
  // alguien haya hecho después, que no tiene nada que ver con la unión.
  const tocados = [
    ...Object.keys(fila.detalle?.rellenado ?? {}),
    ...Object.keys(fila.detalle?.elegido ?? {}),
  ].filter((c, i, a) => a.indexOf(c) === i);
  const antes = fila.detalle?.antes ?? {};
  const camposRestaurados: string[] = [];
  for (const campo of tocados) {
    if (!(campo in antes)) continue;
    await db.query(`UPDATE propietarios SET ${campo} = $2 WHERE id = $1`, [
      fila.sobreviviente_id,
      antes[campo] ?? null,
    ]);
    camposRestaurados.push(campo);
  }

  // 3. LA FICHA ABSORBIDA VUELVE A EXISTIR.
  await db.query(
    `UPDATE propietarios SET unificado_hacia_id = NULL, unificado_en = NULL, unificado_por = NULL
      WHERE id = $1`,
    [fila.absorbido_id]
  );

  // 4. LA AUDITORÍA NO SE REESCRIBE: se escribe al lado.
  //
  // `crm_unificaciones` tiene un disparador que prohíbe UPDATE y DELETE
  // desde la 126, y está bien que lo tenga. Así que deshacer es una fila
  // nueva, y la unión original queda contando lo que pasó.
  //
  // LAS FILAS MOVIDAS TAMPOCO SE BORRAN: son la prueba de qué se devolvió
  // a dónde. Si se borraran, deshacer sería indistinguible de una unión
  // que nunca movió nada.
  const noVolvieronAhora: Record<string, number> = {};
  for (const [k, n] of Object.entries(fila.detalle?.movido ?? {})) {
    if (k.endsWith("duplicadas_borradas")) noVolvieronAhora[k] = n;
  }
  await db.query(
    `INSERT INTO crm_unificaciones_deshechas
       (tenant_id, unificacion_id, devueltas, no_volvieron, deshecha_por)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5)`,
    [
      tenantId,
      unificacionId,
      JSON.stringify(devueltas),
      JSON.stringify(noVolvieronAhora),
      personaId ?? null,
    ]
  );

  await registrarInteraccion(db, {
    tenantId,
    tipo: "cliente_unificado",
    propietarioId: fila.sobreviviente_id,
    origenTabla: "crm_unificaciones",
    origenId: unificacionId,
    personaId: personaId ?? undefined,
    resumen: "Se deshizo la unión de fichas",
  });

  return { devueltas, camposRestaurados, noVolvieron: noVolvieronAhora };
}
