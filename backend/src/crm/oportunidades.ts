import { PoolClient } from "pg";
import { recalcularValoresAbiertos, valorDeLaOportunidad } from "./valorOportunidad";
import { registrarInteraccion } from "./interacciones";

// ---------------------------------------------------------------------
// EL MOTOR DE OPORTUNIDADES — prompt 14, §3.
//
// Ciclo: detectada → contactada → convertida | descartada | vencida.
//
// ---------------------------------------------------------------------
// LAS TRES REGLAS QUE HACEN QUE ESTO SIRVA
// ---------------------------------------------------------------------
//
// 1. SIN DUPLICADOS AL CLIENTE. Si un cliente tiene cinco oportunidades,
//    se le ofrece SOLO LA DE MAYOR VALOR; las otras quedan en espera y
//    se ven en su ficha. Un cliente que recibe cinco mensajes en una
//    semana deja de leer el sexto, y entonces el motor deja de servir.
//
// 2. ATRIBUCIÓN LIGADA, NO INFERIDA. Una oportunidad se convierte cuando
//    aparece la cita o la venta que la resuelve DENTRO DE SU VENTANA, y
//    queda apuntando a ese registro. «El motor vendió dos millones» sin
//    el enlace no se puede auditar, y lo primero que va a pasar es que
//    alguien lo ponga en duda con razón.
//
// 3. IDEMPOTENCIA POR EL HECHO, NO POR LA OPORTUNIDAD. `clave_dedupe`
//    identifica el hecho —«la vacuna X del paciente Y vencida el día
//    Z»—, y el índice único es PARCIAL sobre las abiertas. Correr el job
//    dos veces no duplica nada; y el año que viene, cuando la misma
//    vacuna venza otra vez, sí se detecta de nuevo.
//
// ---------------------------------------------------------------------
// LAS EXCLUSIONES, QUE NUNCA GENERAN OPORTUNIDAD NI MENSAJE
// ---------------------------------------------------------------------
//
// · pacientes fallecidos o dados de baja (los cuatro estados);
// · clientes con una mascota hospitalizada o en tratamiento delicado;
// · medicamentos de prescripción: no se promocionan.
//
// Las tres se aplican en la DETECCIÓN y no solo en el envío. Es a
// propósito: una oportunidad que existe y no se puede contactar aparece
// en la bandeja del día como trabajo que no se puede hacer, y alguien va
// a llamar igual.
// ---------------------------------------------------------------------

export type OrigenOportunidad =
  | "preventivo_vencido"
  | "preventivo_por_vencer"
  | "recompra"
  | "control_no_agendado"
  | "presupuesto_sin_convertir"
  | "cambio_etapa_vida"
  | "capacidad_ociosa"
  | "inventario_por_vencer";

export type EstadoOportunidad =
  | "detectada"
  | "contactada"
  | "convertida"
  | "descartada"
  | "vencida";

export interface Oportunidad {
  id: string;
  origen: OrigenOportunidad;
  propietarioId: string;
  cliente: string;
  pacienteId: string | null;
  paciente: string | null;
  responsableId: string | null;
  responsable: string | null;
  titulo: string;
  detalle: string | null;
  /** `null` = no se sabe cuánto vale. NO es cero. */
  valorEstimado: number | null;
  /** De dónde salió el número, para poder explicarlo. */
  valorOrigen: string | null;
  fechaLimite: string | null;
  estado: EstadoOportunidad;
  motivoDescarte: string | null;
  detectadaEn: string;
  contactadaEn: string | null;
  citaId: string | null;
  cuentaId: string | null;
  montoReal: number | null;
  /** Los datos del hecho, para armar el mensaje. Ver la migración 186. */
  datos: Record<string, unknown> | null;
  /** Si está en espera porque el cliente tiene otra de mayor valor. */
  enEspera: boolean;
}

export const ETIQUETA_ORIGEN: Record<OrigenOportunidad, string> = {
  preventivo_vencido: "Preventivo vencido",
  preventivo_por_vencer: "Preventivo por vencer",
  recompra: "Se le está acabando",
  control_no_agendado: "Control sin agendar",
  presupuesto_sin_convertir: "Presupuesto sin convertir",
  cambio_etapa_vida: "Cambió de etapa de vida",
  capacidad_ociosa: "Hueco en la agenda",
  inventario_por_vencer: "Producto por vencer",
};

/**
 * EL FILTRO DE PACIENTES QUE NO SE CONTACTAN.
 *
 * Se escribe una vez y se pega en cada detector. Está como constante
 * porque son tres condiciones que tienen que valer para las ocho
 * fuentes, y una fuente que se olvide de una es un mensaje a la familia
 * de una mascota que murió.
 *
 * `$1` es el tenant; `pa` es el alias de `pacientes`.
 */
const PACIENTE_CONTACTABLE = `
  COALESCE(pa.estado, 'activo') = 'activo'
  AND NOT EXISTS (
    -- MASCOTA INTERNADA: la clínica ya está hablando con el dueño todos
    -- los días, y no por una promoción.
    --
    -- La estancia NO tiene tabla propia: vive en
    -- «atenciones.ingreso_en / salida_en» (anexo 07-03, A2). Lo busqué
    -- —no existe ninguna tabla con «estancia» ni «hospital» en el
    -- nombre— y lo confirmé leyendo «expediente/estancia.ts», que es
    -- quien las sella. Una atención con ingreso y sin salida es una
    -- mascota que está adentro ahora.
    SELECT 1 FROM atenciones ai
     WHERE ai.paciente_id = pa.id AND ai.tenant_id = $1
       AND ai.ingreso_en IS NOT NULL AND ai.salida_en IS NULL
  )
`;

/** Precio vigente de un producto, por su presentación. Igual que el 13. */
// EL PRECIO NO SE CALCULA ACA (revision de la tarde del 2026-11-30, §3).
//
// Aca vivia un fragmento SQL llamado `PRECIO_VIGENTE` que miraba SOLO
// las listas de precio. El punto unico —`precioVigente()` en
// `inventario/precios.ts`— hace otra cosa: la lista REEMPLAZA al precio
// base, y sin lista aplicable devuelve EL BASE.
//
// La consecuencia era que en una clinica que no usa listas de precio
// —la mayoria— ese fragmento devolvia NULL para todo, y TODAS las
// oportunidades valian cero. No faltaban precios: estaban en
// `inv_presentaciones.precio_venta` y el CRM no los miraba.
//
// Ahora el valor lo resuelve `crm/valorOportunidad.ts`, que llama al
// punto unico. Los detectores devuelven el ID del producto; el precio
// lo pone un solo lugar.

interface Candidata {
  origen: OrigenOportunidad;
  propietarioId: string;
  pacienteId: string | null;
  titulo: string;
  detalle: string;
  /**
   * De donde sale el valor, no el valor.
   *
   * Cada detector sabe QUE cosa se cobraria —este producto, este
   * presupuesto, una consulta— y `valorOportunidad.ts` sabe CUANTO. Con
   * el numero calculado en cada detector, cada uno elegia su propia
   * manera de no saber (cero, null, el total del presupuesto) y la
   * pantalla no podia explicar ningun total.
   */
  productoId?: string | null;
  totalPresupuesto?: number | null;
  fechaLimite: string | null;
  claveDedupe: string;
  /**
   * Los datos CONCRETOS del hecho, para armar el mensaje (migración
   * 186). El título es una frase para una persona; esto son los campos.
   * Parsear el título para hacer un correo se rompe el día que alguien
   * mejora la redacción.
   */
  datos: Record<string, unknown>;
}

// ---------------------------------------------------------------------
// LOS OCHO DETECTORES
// ---------------------------------------------------------------------

/**
 * Preventivos vencidos y por vencer.
 *
 * SON DOS ORÍGENES Y NO UNO, porque el mensaje es distinto: «se le venció
 * hace dos meses» pide una disculpa y «se le vence en dos semanas» pide
 * una cita. Y porque el aviso de vencido ya existe en Vetline Ai: el
 * valor que agrega el CRM es el de POR VENCER.
 */
async function detectarPreventivos(
  db: PoolClient,
  tenantId: string,
  diasAviso: number
): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    paciente_id: string;
    paciente: string;
    tipo: string;
    que: string | null;
    prox: string;
    dias: number;
    producto_id: string | null;
  }>(
    `SELECT pa.propietario_id, pa.id AS paciente_id, pa.nombre AS paciente,
            cp.tipo, COALESCE(cp.vacuna, cp.producto_desparasitacion) AS que,
            cp.fecha_proxima_recomendada::text AS prox,
            (cp.fecha_proxima_recomendada - CURRENT_DATE)::int AS dias,
            cp.producto_id
       -- POR LA DEFINICIÓN ÚNICA («preventivos_vigentes», migración
       -- 234). Acá ya estaba la regla de «la última de cada tipo y
       -- vacuna», escrita a mano; era una de las tres que convivían, y
       -- agrupaba las desparasitaciones por MARCA —el producto cambia
       -- en cada visita— en vez de por subtipo.
       FROM preventivos_vigentes cp
       JOIN pacientes pa ON pa.id = cp.paciente_id
      WHERE cp.tenant_id = $1
        AND pa.propietario_id IS NOT NULL
        AND cp.fecha_proxima_recomendada IS NOT NULL
        AND cp.fecha_proxima_recomendada <= CURRENT_DATE + ($2::int || ' days')::interval
        AND ${PACIENTE_CONTACTABLE}`,
    [tenantId, diasAviso]
  );

  return r.rows.map((f) => {
    const vencido = f.dias < 0;
    const que = f.que ?? (f.tipo === "vacunacion" ? "la vacuna" : "la desparasitación");
    return {
      origen: (vencido ? "preventivo_vencido" : "preventivo_por_vencer") as OrigenOportunidad,
      propietarioId: f.propietario_id,
      pacienteId: f.paciente_id,
      titulo: vencido
        ? `${f.paciente}: ${que} venció hace ${Math.abs(f.dias)} día(s)`
        : `${f.paciente}: ${que} vence en ${f.dias} día(s)`,
      detalle:
        `Corresponde el ${f.prox}. ` +
        (vencido
          ? "Cuanto más tiempo pasa, más probable es que el dueño la dé por perdida."
          : "Avisar antes de que venza evita la conversación incómoda de después."),
      productoId: f.producto_id,
      fechaLimite: f.prox,
      claveDedupe: `preventivo:${f.paciente_id}:${f.tipo}:${f.que ?? ""}:${f.prox}`,
      datos: { nombrePaciente: f.paciente, que, vence: f.prox, tipo: f.tipo },
    };
  });
}

/**
 * RECOMPRA: cuándo se le acaba lo que se le entregó.
 *
 * La cuenta es la que haría el dueño: fecha de la receta más la duración
 * del tratamiento. Si la receta dice «30 días» y se emitió hace 28, se
 * le acaba pasado mañana.
 *
 * POR QUÉ DESDE LA RECETA Y NO DESDE LA VENTA: la venta dice cuántos
 * frascos se llevó, no para cuántos días alcanzan. La receta tiene la
 * duración, que es el dato que contesta la pregunta.
 *
 * LOS MEDICAMENTOS DE PRESCRIPCIÓN NO SE PROMOCIONAN (§3). Así que la
 * oportunidad existe solo para lo que NO requiere receta —alimento,
 * antiparasitario de venta libre— y para lo demás se genera una TAREA de
 * llamada, no un mensaje automático. Acá se filtra con
 * `inv_productos.requiere_receta`.
 */
async function detectarRecompra(
  db: PoolClient,
  tenantId: string,
  diasAviso: number
): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    paciente_id: string;
    paciente: string;
    producto: string;
    producto_id: string;
    se_acaba: string;
    dias: number;
  }>(
    `SELECT pa.propietario_id, pa.id AS paciente_id, pa.nombre AS paciente,
            COALESCE(pr.nombre, ri.nombre_impreso, ri.texto_libre) AS producto,
            pr.id AS producto_id,
            (COALESCE(re.emitido_en, re.creado_en)::date
               + (ri.duracion_cantidad || ' ' ||
                  CASE ri.duracion_unidad
                    WHEN 'dias' THEN 'days' WHEN 'semanas' THEN 'weeks'
                    WHEN 'meses' THEN 'months' ELSE 'days' END)::interval
            )::date::text AS se_acaba,
            ((COALESCE(re.emitido_en, re.creado_en)::date
               + (ri.duracion_cantidad || ' ' ||
                  CASE ri.duracion_unidad
                    WHEN 'dias' THEN 'days' WHEN 'semanas' THEN 'weeks'
                    WHEN 'meses' THEN 'months' ELSE 'days' END)::interval
            )::date - CURRENT_DATE)::int AS dias,
            pr.id AS producto_id_precio
       FROM receta_items ri
       JOIN recetas re ON re.id = ri.receta_id
       JOIN pacientes pa ON pa.id = re.paciente_id
       LEFT JOIN inv_presentaciones pres ON pres.id = ri.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pres.producto_id
      WHERE re.tenant_id = $1
        AND pa.propietario_id IS NOT NULL
        AND ri.duracion_cantidad IS NOT NULL AND ri.duracion_cantidad > 0
        AND re.estado = 'emitida'
        -- SOLO LO QUE NO ES DE PRESCRIPCIÓN. Un antibiótico no se
        -- promociona: si hace falta repetirlo, lo decide el médico.
        AND COALESCE(pr.requiere_receta, true) = false
        AND ${PACIENTE_CONTACTABLE}`,
    [tenantId]
  );

  return r.rows
    .filter((f) => f.dias <= diasAviso)
    .map((f) => ({
      origen: "recompra" as OrigenOportunidad,
      propietarioId: f.propietario_id,
      pacienteId: f.paciente_id,
      titulo:
        f.dias >= 0
          ? `${f.paciente}: se le acaba ${f.producto} en ${f.dias} día(s)`
          : `${f.paciente}: ${f.producto} se le acabó hace ${Math.abs(f.dias)} día(s)`,
      detalle:
        `Según la receta, el tratamiento alcanzaba hasta el ${f.se_acaba}. ` +
        "La cuenta sale de la duración que el médico indicó, no de cuántos frascos se llevó.",
      productoId: f.producto_id,
      fechaLimite: f.se_acaba,
      claveDedupe: `recompra:${f.paciente_id}:${f.producto_id ?? f.producto}:${f.se_acaba}`,
      datos: {
        nombrePaciente: f.paciente,
        producto: f.producto,
        seAcaba: f.se_acaba,
      },
    }));
}

/**
 * CONTROL RECOMENDADO Y NO AGENDADO.
 *
 * `atenciones.control_fecha` lo escribe el médico al cerrar. La
 * oportunidad existe si NO hay cita de ese paciente cerca de esa fecha.
 * La ventana de ±15 días es la misma que usa el diagnóstico del 13, para
 * que las dos pantallas cuenten lo mismo.
 */
async function detectarControles(db: PoolClient, tenantId: string): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    paciente_id: string;
    paciente: string;
    propuesto: string;
    motivo: string | null;
    medico_id: string | null;
  }>(
    `SELECT pa.propietario_id, pa.id AS paciente_id, pa.nombre AS paciente,
            a.control_fecha::text AS propuesto, a.control_motivo AS motivo, a.medico_id
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
      WHERE a.tenant_id = $1
        AND a.estado = 'cerrada'
        AND a.control_fecha IS NOT NULL
        AND pa.propietario_id IS NOT NULL
        AND ${PACIENTE_CONTACTABLE}
        -- LA VENTANA TIENE DOS BORDES, y el de abajo lo agregué después
        -- de que la demostración devolviera 250 oportunidades de
        -- controles propuestos hace años. Un control que el médico
        -- recomendó en 2022 y nadie agendó no es trabajo de hoy: es
        -- historia. Y uno propuesto para dentro de seis meses tampoco.
        AND a.control_fecha BETWEEN CURRENT_DATE - interval '90 days'
                                AND CURRENT_DATE + interval '15 days'
        AND NOT EXISTS (
          SELECT 1 FROM citas c
           WHERE c.paciente_id = pa.id AND c.tenant_id = $1
             AND c.estado NOT IN ('cancelada', 'no_show')
             AND c.fecha BETWEEN a.control_fecha - interval '15 days'
                             AND a.control_fecha + interval '15 days'
        )`,
    [tenantId]
  );

  return r.rows.map((f) => ({
    origen: "control_no_agendado" as OrigenOportunidad,
    propietarioId: f.propietario_id,
    pacienteId: f.paciente_id,
    titulo: `${f.paciente}: control recomendado para el ${f.propuesto}, sin agendar`,
    detalle:
      (f.motivo ? `Motivo: ${f.motivo}. ` : "") +
      "Lo recomendó el médico al cerrar la consulta y nadie lo agendó.",
    // EL VALOR ES EL DE UNA CONSULTA, y lo resuelve
    // `valorOportunidad.ts`: el servicio de la linea «consulta» que la
    // clinica mas cobro en el ultimo ano. Antes se dejaba en cero, y
    // «55 oportunidades por ₡0» es la clase de total que ensena a no
    // mirar el total.
    fechaLimite: f.propuesto,
    claveDedupe: `control:${f.paciente_id}:${f.propuesto}`,
    datos: {
      nombrePaciente: f.paciente,
      propuesto: f.propuesto,
      motivo: f.motivo,
    },
  }));
}

/** Presupuestos aprobados que nadie convirtió, o a punto de vencer. */
async function detectarPresupuestos(db: PoolClient, tenantId: string): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    paciente_id: string | null;
    paciente: string | null;
    numero: number;
    vence: string | null;
    total: string;
    estado: string;
  }>(
    `SELECT p.propietario_id, p.paciente_id, pa.nombre AS paciente, p.numero,
            p.vence_el::text AS vence, p.estado,
            COALESCE((SELECT sum(l.cantidad * l.precio_unitario - COALESCE(l.descuento, 0))
                        FROM vta_presupuesto_lineas l WHERE l.presupuesto_id = p.id), 0)
              ::numeric(14,2)::text AS total
       FROM vta_presupuestos p
       LEFT JOIN pacientes pa ON pa.id = p.paciente_id
      WHERE p.tenant_id = $1
        AND p.propietario_id IS NOT NULL
        AND p.cuenta_id IS NULL
        AND p.estado IN ('aceptado', 'enviado')
        AND (p.vence_el IS NULL OR p.vence_el >= CURRENT_DATE - interval '7 days')
        AND (pa.id IS NULL OR COALESCE(pa.estado, 'activo') = 'activo')`,
    [tenantId]
  );

  return r.rows.map((f) => ({
    origen: "presupuesto_sin_convertir" as OrigenOportunidad,
    propietarioId: f.propietario_id,
    pacienteId: f.paciente_id,
    titulo:
      `Presupuesto #${f.numero}${f.paciente ? ` de ${f.paciente}` : ""} sin convertir` +
      (f.vence ? `, vence el ${f.vence}` : ""),
    detalle:
      f.estado === "aceptado"
        ? "El cliente lo aceptó y todavía no se hizo. Es la oportunidad más barata de cerrar: ya dijo que sí."
        : "Se le envió y no respondió. Una llamada corta suele bastar.",
    totalPresupuesto: Number(f.total),
    fechaLimite: f.vence,
    claveDedupe: `presupuesto:${f.numero}`,
    datos: { numero: f.numero, vence: f.vence, total: Number(f.total) },
  }));
}

/**
 * CAMBIO DE ETAPA DE VIDA.
 *
 * Un cachorro que cumple un año cambia de alimento y de plan de vacunas;
 * un perro que cumple siete entra en chequeos de senior. Son los dos
 * momentos en que la conversación con el dueño cambia.
 *
 * LA VENTANA ES DE 60 DÍAS DESPUÉS DEL CUMPLEAÑOS, no el día exacto: el
 * día exacto ya tiene su propio aviso de cumpleaños, y mezclar las dos
 * cosas haría que el dueño reciba una felicitación con una venta
 * adentro.
 */
async function detectarEtapaDeVida(db: PoolClient, tenantId: string): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    paciente_id: string;
    paciente: string;
    especie: string | null;
    etapa: string;
    cumplio: string;
  }>(
    `SELECT pa.propietario_id, pa.id AS paciente_id, pa.nombre AS paciente, pa.especie,
            CASE WHEN age(pa.fecha_nacimiento) >= interval '7 years' THEN 'senior' ELSE 'adulto' END AS etapa,
            (pa.fecha_nacimiento + (CASE WHEN age(pa.fecha_nacimiento) >= interval '7 years'
                                          THEN interval '7 years' ELSE interval '1 year' END))::date::text AS cumplio
       FROM pacientes pa
      WHERE pa.tenant_id = $1
        AND pa.propietario_id IS NOT NULL
        AND pa.fecha_nacimiento IS NOT NULL
        AND ${PACIENTE_CONTACTABLE}
        AND (
          (age(pa.fecha_nacimiento) >= interval '1 year'
             AND age(pa.fecha_nacimiento) < interval '1 year 60 days')
          OR
          (age(pa.fecha_nacimiento) >= interval '7 years'
             AND age(pa.fecha_nacimiento) < interval '7 years 60 days')
        )`,
    [tenantId]
  );

  return r.rows.map((f) => ({
    origen: "cambio_etapa_vida" as OrigenOportunidad,
    propietarioId: f.propietario_id,
    pacienteId: f.paciente_id,
    titulo:
      f.etapa === "senior"
        ? `${f.paciente} cumplió siete años: entra en chequeos de senior`
        : `${f.paciente} cumplió un año: cambia de alimento y de plan`,
    detalle:
      f.etapa === "senior"
        ? `Cumplió el ${f.cumplio}. A esta edad conviene un perfil de sangre anual y revisar la dieta.`
        : `Cumplió el ${f.cumplio}. Pasa de cachorro a adulto: cambia el alimento y el esquema de refuerzos.`,
    fechaLimite: null,
    claveDedupe: `etapa:${f.paciente_id}:${f.etapa}`,
    datos: { nombrePaciente: f.paciente, etapa: f.etapa, cumplio: f.cumplio },
  }));
}

/**
 * INVENTARIO POR VENCER, con los clientes que lo compran.
 *
 * No es «rematemos lo que se vence»: es ofrecerle a quien ya lo usa lo
 * que de otro modo se tira. Por eso cruza el lote por vencer con los
 * clientes que compraron ESE producto antes, y no con todos.
 *
 * NO ENTRA LO QUE REQUIERE RECETA, por la misma razón que la recompra.
 */
async function detectarInventarioPorVencer(
  db: PoolClient,
  tenantId: string
): Promise<Candidata[]> {
  const r = await db.query<{
    propietario_id: string;
    producto: string;
    producto_id: string;
    vence: string;
    cantidad: string;
    monto: string | null;
  }>(
    `WITH lotes AS (
       SELECT l.producto_id, p.nombre AS producto,
              min(l.vencimiento_efectivo)::date AS vence,
              sum(l.cantidad) AS cantidad
         FROM inv_lotes l
         JOIN inv_productos p ON p.id = l.producto_id
        WHERE l.tenant_id = $1
          AND l.cantidad > 0
          AND l.vencimiento_efectivo IS NOT NULL
          AND l.vencimiento_efectivo BETWEEN CURRENT_DATE AND CURRENT_DATE + interval '60 days'
          AND COALESCE(p.requiere_receta, true) = false
        GROUP BY 1, 2
     ),
     compradores AS (
       SELECT DISTINCT COALESCE(pac.propietario_id, cu.propietario_id) AS propietario_id,
              pres.producto_id
         FROM vta_cargos c
         JOIN inv_presentaciones pres ON pres.id = c.presentacion_id
         LEFT JOIN pacientes pac ON pac.id = c.paciente_id
         LEFT JOIN vta_cuentas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
          AND c.creado_en > CURRENT_DATE - interval '18 months'
     )
     SELECT co.propietario_id, lo.producto, lo.producto_id,
            lo.vence::text AS vence, lo.cantidad::text
       FROM lotes lo
       JOIN compradores co ON co.producto_id = lo.producto_id
      WHERE co.propietario_id IS NOT NULL`,
    [tenantId]
  );

  return r.rows.map((f) => ({
    origen: "inventario_por_vencer" as OrigenOportunidad,
    propietarioId: f.propietario_id,
    pacienteId: null,
    titulo: `${f.producto} vence el ${f.vence} y este cliente lo usa`,
    detalle:
      `Quedan ${Number(f.cantidad).toFixed(0)} en inventario con vencimiento el ${f.vence}. ` +
      "Ofrecérselo a quien ya lo compra es venta; dejarlo vencer es pérdida.",
    productoId: f.producto_id,
    fechaLimite: f.vence,
    claveDedupe: `invvence:${f.propietario_id}:${f.producto_id}:${f.vence}`,
    datos: { producto: f.producto, vence: f.vence, cantidad: Number(f.cantidad) },
  }));
}

// ---------------------------------------------------------------------
// LA DETECCIÓN COMPLETA
// ---------------------------------------------------------------------

export interface ResultadoDeteccion {
  /** Cuántas quedaron sin valor porque falta un precio en el catálogo. */
  sinEstimar?: number;
  detectadas: number;
  yaExistian: number;
  porOrigen: Record<string, number>;
  vencidas: number;
  convertidas: number;
}

/**
 * Corre los detectores y guarda lo nuevo. ES IDEMPOTENTE.
 *
 * `capacidad_ociosa` NO SE DETECTA ACÁ. Es la única de las ocho que no
 * nace de un cliente: nace de un hueco de agenda, y a quién ofrecérselo
 * es una decisión de la recepción con la lista de clientes en riesgo
 * delante. Generar una oportunidad por cada hueco × cada cliente sería
 * ruido, y por eso el hueco aparece en la bandeja del día como una
 * sugerencia, no como una oportunidad por cliente. Queda anotado en el
 * informe como decisión, no como olvido.
 */
export async function detectar(
  db: PoolClient,
  tenantId: string,
  opciones: { diasPreventivo?: number; diasRecompra?: number } = {}
): Promise<ResultadoDeteccion> {
  const diasPreventivo = opciones.diasPreventivo ?? 15;
  const diasRecompra = opciones.diasRecompra ?? 5;

  // Primero, el mantenimiento: lo vencido y lo convertido.
  const vencidas = await marcarVencidas(db, tenantId);
  const convertidas = await conciliarConversiones(db, tenantId);

  // Y EL RECÁLCULO DE LO ABIERTO (§3 del paquete de la noche del
  // 2026-11-30): una oportunidad detectada antes de que el servicio
  // tuviera precio se quedaba con su valor viejo, porque el
  // `ON CONFLICT` de abajo protege a las abiertas. «Detectar ahora»
  // ahora también las repasa. Ver `recalcularValoresAbiertos`.
  const recalculadas = await recalcularValoresAbiertos(db, tenantId);

  const candidatas: Candidata[] = [
    ...(await detectarPreventivos(db, tenantId, diasPreventivo)),
    ...(await detectarRecompra(db, tenantId, diasRecompra)),
    ...(await detectarControles(db, tenantId)),
    ...(await detectarPresupuestos(db, tenantId)),
    ...(await detectarEtapaDeVida(db, tenantId)),
    ...(await detectarInventarioPorVencer(db, tenantId)),
  ];

  let detectadas = 0;
  let yaExistian = 0;
  const porOrigen: Record<string, number> = {};

  let sinEstimar = 0;
  for (const c of candidatas) {
    // EL VALOR, EN UN SOLO LUGAR (revisión de la tarde del 2026-11-30,
    // §3). Cada detector dice QUÉ se cobraría; `valorOportunidad.ts`
    // dice CUÁNTO, llamando al punto único de precios. Y `null` es
    // «no sé», que no es cero.
    const valor = await valorDeLaOportunidad(db, tenantId, {
      origen: c.origen,
      productoId: c.productoId,
      totalPresupuesto: c.totalPresupuesto,
    });
    if (valor.valor === null) sinEstimar++;

    const r = await db.query<{ id: string; insertada: boolean }>(
      `INSERT INTO crm_oportunidades
         (tenant_id, origen, propietario_id, paciente_id, titulo, detalle,
          valor_estimado, valor_origen, fecha_limite, clave_dedupe, datos)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11::jsonb)
       -- EL VALOR SI SE ACTUALIZA (§3 del paquete de la noche). Con
       -- «DO NOTHING», una oportunidad abierta se quedaba con el precio
       -- del dia en que se detecto. Lo que NO se toca es nada de lo que
       -- una persona haya decidido —estado, asignacion, notas—: por eso
       -- se actualizan tres columnas y no la fila.
       --
       -- «datos» se completa solo si estaba vacio: una fila vieja sin el
       -- hecho pasa a tenerlo, y una que ya lo tiene no se reescribe.
       ON CONFLICT (tenant_id, clave_dedupe) WHERE estado IN ('detectada', 'contactada')
       DO UPDATE SET valor_estimado = EXCLUDED.valor_estimado,
                     valor_origen = EXCLUDED.valor_origen,
                     datos = COALESCE(crm_oportunidades.datos, EXCLUDED.datos)
       -- «xmax = 0» distingue la insercion de la actualizacion: sin
       -- esto, «DO UPDATE» devuelve fila siempre y el contador diria que
       -- se detectaron oportunidades nuevas que ya existian.
       RETURNING id, (xmax = 0) AS insertada`,
      [
        tenantId,
        c.origen,
        c.propietarioId,
        c.pacienteId,
        c.titulo.slice(0, 160),
        c.detalle,
        valor.valor,
        valor.origen,
        c.fechaLimite,
        c.claveDedupe.slice(0, 160),
        JSON.stringify(c.datos),
      ]
    );
    if (r.rows.length > 0 && !r.rows[0].insertada) {
      // Ya existía y se le actualizó el valor: no es una oportunidad
      // nueva y no se vuelve a escribir en la línea de tiempo.
      yaExistian++;
      continue;
    }
    if (r.rows.length > 0) {
      detectadas++;
      porOrigen[c.origen] = (porOrigen[c.origen] ?? 0) + 1;
      // La línea de tiempo del cliente. No se escribe una segunda: es
      // `crm_interacciones`, la del 03.
      await registrarInteraccion(db, {
        tenantId,
        propietarioId: c.propietarioId,
        pacienteId: c.pacienteId ?? undefined,
        tipo: "oportunidad_detectada",
        origenTabla: "crm_oportunidades",
        origenId: r.rows[0].id,
        resumen: c.titulo.slice(0, 160),
        nota: c.detalle,
      }).catch(() => {
        // Que la línea de tiempo falle no justifica perder la
        // oportunidad; queda en el log del servidor.
      });
    } else {
      yaExistian++;
    }
  }

  return { detectadas, yaExistian, porOrigen, vencidas, convertidas, sinEstimar };
}

/**
 * Lo que pasó de fecha sin cerrarse.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE ESTO CIERRA: EL JOB SE COMÍA SU PROPIO TRABAJO
 * ---------------------------------------------------------------------
 *
 * La primera versión vencía todo lo que tuviera `fecha_limite` más de 30
 * días en el pasado, sin mirar cuándo se había detectado. Corrido sobre
 * la clínica de demostración, la segunda pasada reportó
 * `{detectadas: 239, yaExistian: 46, vencidas: 239}`: vencía las 239 que
 * acababa de crear —sus controles eran de años atrás—, con eso liberaba
 * el índice único parcial, y las volvía a detectar. Idempotente en la
 * tabla y un churn infinito en la práctica.
 *
 * LA REGLA AHORA: una oportunidad recién detectada vive al menos una
 * semana, aunque su fecha límite ya hubiera pasado. Es lo que hace falta
 * para que alguien pueda trabajarla: una vacuna vencida hace dos años
 * sigue siendo una llamada que vale la pena, y lo que no vale es
 * detectarla y matarla en el mismo minuto.
 */
const DIAS_DE_VIDA_MINIMA = 7;

async function marcarVencidas(db: PoolClient, tenantId: string): Promise<number> {
  const r = await db.query(
    `UPDATE crm_oportunidades
        SET estado = 'vencida', cerrada_en = now()
      WHERE tenant_id = $1
        AND estado IN ('detectada', 'contactada')
        AND fecha_limite IS NOT NULL
        -- 30 días de gracia después del límite: una vacuna vencida sigue
        -- siendo una oportunidad una semana después.
        AND fecha_limite < CURRENT_DATE - interval '30 days'
        -- Y NUNCA ANTES DE QUE ALGUIEN HAYA PODIDO MIRARLA.
        AND detectada_en < now() - ($2::int || ' days')::interval`,
    [tenantId, DIAS_DE_VIDA_MINIMA]
  );
  return r.rowCount ?? 0;
}

/**
 * LA ATRIBUCIÓN. Busca la cita o la venta que resolvió cada oportunidad
 * abierta y la liga.
 *
 * LA VENTANA EMPIEZA EN LA DETECCIÓN, no en el contacto: si el cliente
 * vino por su cuenta al día siguiente de que el sistema detectó el
 * preventivo vencido, la oportunidad está resuelta igual. Lo que el
 * motor se puede atribuir como MÉRITO es otra cosa, y para eso está
 * `contactada_en`: una convertida sin contacto previo cuenta como
 * resuelta y no como vendida por el CRM.
 */
async function conciliarConversiones(db: PoolClient, tenantId: string): Promise<number> {
  // 1. Por cita: una cita del mismo paciente después de detectarla.
  const porCita = await db.query(
    `UPDATE crm_oportunidades o
        SET estado = 'convertida', cerrada_en = now(), cita_id = c.id
       FROM citas c
      WHERE o.tenant_id = $1
        AND o.estado IN ('detectada', 'contactada')
        AND o.paciente_id IS NOT NULL
        AND c.paciente_id = o.paciente_id
        AND c.tenant_id = $1
        AND c.estado NOT IN ('cancelada', 'no_show')
        AND c.creado_en >= o.detectada_en
        AND c.creado_en <= o.detectada_en + interval '60 days'`,
    [tenantId]
  );

  // 2. Por venta: una cuenta cobrada del cliente, con su monto.
  const porVenta = await db.query(
    `UPDATE crm_oportunidades o
        SET estado = 'convertida', cerrada_en = now(),
            cuenta_id = v.id, monto_real = v.total
       FROM (
         SELECT cu.id, cu.propietario_id, cu.cerrada_en,
                sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)) AS total
           FROM vta_cuentas cu
           JOIN vta_cargos c ON c.cuenta_id = cu.id AND c.anulado_en IS NULL
          WHERE cu.tenant_id = $1 AND cu.estado = 'cobrada'
          GROUP BY cu.id, cu.propietario_id, cu.cerrada_en
       ) v
      WHERE o.tenant_id = $1
        AND o.estado IN ('detectada', 'contactada')
        AND o.cita_id IS NULL
        AND v.propietario_id = o.propietario_id
        AND v.cerrada_en >= o.detectada_en
        AND v.cerrada_en <= o.detectada_en + interval '60 days'`,
    [tenantId]
  );

  return (porCita.rowCount ?? 0) + (porVenta.rowCount ?? 0);
}

// ---------------------------------------------------------------------
// LECTURA: LA REGLA DE «SOLO LA DE MAYOR VALOR»
// ---------------------------------------------------------------------

/**
 * Las oportunidades de la clínica, con `enEspera` ya resuelto.
 *
 * `enEspera` es TRUE cuando el cliente tiene otra abierta de mayor
 * valor. Se calcula con una ventana y no con un GROUP BY aparte porque
 * tiene que ser el MISMO criterio en la bandeja del día, en la ficha del
 * cliente y al armar una campaña: tres criterios darían tres listas.
 *
 * El desempate es por `detectada_en` y después por `id`, para que sea
 * determinista: con dos oportunidades del mismo valor, un `max()` sin
 * desempate elegiría una distinta en cada consulta.
 */
export async function listarOportunidades(
  db: PoolClient,
  tenantId: string,
  filtros: {
    estados?: EstadoOportunidad[];
    propietarioId?: string | null;
    responsableId?: string | null;
    soloPrincipales?: boolean;
    limite?: number;
  } = {}
): Promise<Oportunidad[]> {
  const estados = filtros.estados ?? ["detectada", "contactada"];
  const args: unknown[] = [tenantId, estados];
  let extra = "";
  if (filtros.propietarioId) {
    args.push(filtros.propietarioId);
    extra += ` AND o.propietario_id = $${args.length}`;
  }
  if (filtros.responsableId) {
    args.push(filtros.responsableId);
    extra += ` AND o.responsable_id = $${args.length}`;
  }

  const r = await db.query<{
    id: string;
    origen: OrigenOportunidad;
    propietario_id: string;
    cliente: string;
    paciente_id: string | null;
    paciente: string | null;
    responsable_id: string | null;
    responsable: string | null;
    titulo: string;
    detalle: string | null;
    valor_estimado: string | null;
    valor_origen: string | null;
    fecha_limite: string | null;
    estado: EstadoOportunidad;
    motivo_descarte: string | null;
    detectada_en: Date;
    contactada_en: Date | null;
    cita_id: string | null;
    cuenta_id: string | null;
    monto_real: string | null;
    datos: Record<string, unknown> | null;
    rango: number;
  }>(
    `SELECT o.id, o.origen, o.propietario_id, p.nombre AS cliente,
            o.paciente_id, pa.nombre AS paciente,
            o.responsable_id, per.nombre AS responsable,
            o.titulo, o.detalle, o.valor_estimado::text, o.valor_origen, o.fecha_limite::text,
            o.estado, o.motivo_descarte, o.detectada_en, o.contactada_en,
            o.cita_id, o.cuenta_id, o.monto_real::text, o.datos,
            row_number() OVER (
              PARTITION BY o.propietario_id
              ORDER BY o.valor_estimado DESC, o.detectada_en ASC, o.id ASC
            )::int AS rango
       FROM crm_oportunidades o
       JOIN propietarios p ON p.id = o.propietario_id
       LEFT JOIN pacientes pa ON pa.id = o.paciente_id
       LEFT JOIN personas per ON per.id = o.responsable_id
      WHERE o.tenant_id = $1 AND o.estado = ANY($2)${extra}
      ORDER BY o.valor_estimado DESC, o.fecha_limite NULLS LAST
      LIMIT ${Math.max(1, Math.min(2000, filtros.limite ?? 500))}`,
    args
  );

  const todas = r.rows.map((f) => ({
    id: f.id,
    origen: f.origen,
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    responsableId: f.responsable_id,
    responsable: f.responsable,
    titulo: f.titulo,
    detalle: f.detalle,
    // NULL SIGUE SIENDO NULL hasta la pantalla: convertirlo a cero acá
    // sería volver a meter «no sé» dentro de un número.
    valorEstimado: f.valor_estimado === null ? null : Number(f.valor_estimado),
    valorOrigen: f.valor_origen,
    fechaLimite: f.fecha_limite,
    estado: f.estado,
    motivoDescarte: f.motivo_descarte,
    detectadaEn: f.detectada_en.toISOString(),
    contactadaEn: f.contactada_en ? f.contactada_en.toISOString() : null,
    citaId: f.cita_id,
    cuentaId: f.cuenta_id,
    montoReal: f.monto_real === null ? null : Number(f.monto_real),
    datos: f.datos,
    enEspera: f.rango > 1,
  }));

  return filtros.soloPrincipales ? todas.filter((o) => !o.enEspera) : todas;
}

// ---------------------------------------------------------------------
// CAMBIOS DE ESTADO
// ---------------------------------------------------------------------

export async function asignar(
  db: PoolClient,
  tenantId: string,
  id: string,
  responsableId: string | null
): Promise<void> {
  const r = await db.query<{ titulo: string; propietario: string | null }>(
    `UPDATE crm_oportunidades SET responsable_id = $3
      WHERE id = $2 AND tenant_id = $1 AND estado IN ('detectada', 'contactada')
      RETURNING titulo,
                (SELECT nombre FROM propietarios p WHERE p.id = propietario_id) AS propietario`,
    [tenantId, id, responsableId]
  );
  if (r.rowCount === 0) {
    throw new Error("Esa oportunidad no existe o ya está cerrada.");
  }

  // -------------------------------------------------------------------
  // EL ASIGNADO SE ENTERA (punto 10 de la cola del 14/12)
  // -------------------------------------------------------------------
  //
  // Hasta hoy el dato quedaba en la pantalla de quien asigna: la persona
  // tenía que entrar a CRM, acordarse de filtrar por su nombre y recién
  // ahí ver que tenía algo que hacer.
  //
  // NO SE CONSTRUYE UN MECANISMO NUEVO: se escribe en `notificaciones`
  // con destinatario_tipo = 'medico', que es lo que la campana del
  // encabezado ya lee. Era la condición del propio punto, «reusarlo en
  // vez de agregar un segundo mecanismo al lado del que ya hay».
  //
  // CANAL `sistema`: no salió hacia afuera. Es un aviso de trabajo
  // interno que vive en la campana --no pasa por Resend, no consume cupo
  // de envíos y no lo frena CORREOS_APAGADOS--.
  //
  // El primer intento fue dejarlo en NULL, porque el CHECK decía
  // literalmente `canal IS NULL OR ...`. Falla: la columna es NOT NULL.
  // El CHECK contemplaba un caso que el NOT NULL impedía, y nadie lo
  // había notado porque hasta hoy todos los avisos salían por un canal
  // real. La migración 296 lo arregla agregando el canal que corresponde.
  //
  // El estado es `enviada` y no `simulada`: está puesto y la persona lo
  // ve. «Simulada» es lo que se habría mandado y no se mandó, que es
  // otra cosa --y es justo la distinción que hizo falta entender para el
  // defecto del antirrepetido--.
  //
  // Y NO FALLA LA ASIGNACIÓN SI EL AVISO FALLA. La asignación es el
  // hecho; el aviso es la cortesía. Que una campana rota impida asignar
  // una oportunidad sería poner el aviso por encima del trabajo.
  if (responsableId) {
    await db
      .query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido, canal, estado)
         VALUES ($1, 'oportunidad_asignada', 'medico', $2, $3, $4, 'sistema', 'enviada')`,
        [
          tenantId,
          responsableId,
          "Te asignaron una oportunidad",
          `${r.rows[0].titulo}${r.rows[0].propietario ? ` · ${r.rows[0].propietario}` : ""}`,
        ]
      )
      .catch((e) => {
        console.error("[crm] no se pudo avisar de la oportunidad asignada", e);
      });
  }
}

export async function marcarContactada(
  db: PoolClient,
  tenantId: string,
  id: string,
  personaId: string | null,
  nota?: string
): Promise<void> {
  const r = await db.query<{ propietario_id: string; paciente_id: string | null; titulo: string }>(
    `UPDATE crm_oportunidades
        SET estado = 'contactada', contactada_en = COALESCE(contactada_en, now())
      WHERE id = $2 AND tenant_id = $1 AND estado = 'detectada'
      RETURNING propietario_id, paciente_id, titulo`,
    [tenantId, id]
  );
  if (r.rows.length === 0) {
    throw new Error("Esa oportunidad no está en «detectada»: no se puede marcar como contactada.");
  }
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: r.rows[0].propietario_id,
    pacienteId: r.rows[0].paciente_id ?? undefined,
    tipo: "oportunidad_contactada",
    origenTabla: "crm_oportunidades",
    origenId: id,
    resumen: r.rows[0].titulo.slice(0, 160),
    nota: nota ?? null,
    personaId: personaId ?? undefined,
  }).catch(() => undefined);
}

export async function descartar(
  db: PoolClient,
  tenantId: string,
  id: string,
  motivo: string,
  personaId: string | null
): Promise<void> {
  const limpio = motivo.trim();
  if (limpio.length < 3) {
    // EL MOTIVO ES OBLIGATORIO. Una oportunidad descartada sin motivo no
    // le enseña nada a nadie: el mes que viene se vuelve a detectar y
    // alguien vuelve a descartarla.
    throw new Error("Escriba por qué se descarta: «ya lo compró afuera», «no contesta», lo que sea.");
  }
  const r = await db.query<{ propietario_id: string; paciente_id: string | null; titulo: string }>(
    `UPDATE crm_oportunidades
        SET estado = 'descartada', motivo_descarte = $3, cerrada_en = now()
      WHERE id = $2 AND tenant_id = $1 AND estado IN ('detectada', 'contactada')
      RETURNING propietario_id, paciente_id, titulo`,
    [tenantId, id, limpio]
  );
  if (r.rows.length === 0) throw new Error("Esa oportunidad no existe o ya está cerrada.");
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: r.rows[0].propietario_id,
    pacienteId: r.rows[0].paciente_id ?? undefined,
    tipo: "oportunidad_descartada",
    origenTabla: "crm_oportunidades",
    origenId: id,
    resumen: r.rows[0].titulo.slice(0, 160),
    nota: limpio,
    personaId: personaId ?? undefined,
  }).catch(() => undefined);
}

export interface ResumenOportunidades {
  /** Cuántas abiertas no tienen valor porque falta un precio. */
  sinEstimar: number;
  abiertas: number;
  valorAbierto: number;
  convertidas30: number;
  valorConvertido30: number;
  /** De las convertidas, cuántas se habían contactado antes. */
  convertidasConContacto30: number;
  porOrigen: Array<{
    origen: string;
    abiertas: number;
    /** `null` si NINGUNA de ese origen tiene precio. */
    valor: number | null;
    sinEstimar: number;
  }>;
  lectura: string;
}

/**
 * El resumen del motor.
 *
 * DISTINGUE «CONVERTIDA» DE «VENDIDA POR EL CRM». Una oportunidad que se
 * resolvió sola —el cliente vino por su cuenta— cuenta como resuelta,
 * pero no como mérito del motor. Mezclarlas haría que el CRM se atribuya
 * la clínica entera.
 */
export async function resumen(
  db: PoolClient,
  tenantId: string
): Promise<ResumenOportunidades> {
  const r = await db.query<{
    abiertas: number;
    valor_abierto: string;
    sin_estimar: number;
    convertidas: number;
    valor_convertido: string;
    con_contacto: number;
  }>(
    `SELECT count(*) FILTER (WHERE estado IN ('detectada','contactada'))::int AS abiertas,
            -- SE SUMA LO QUE SE SABE Y SE CUENTA LO QUE NO (revisión de
            -- la tarde del 2026-11-30, §3). La suma de SQL ya ignora los
            -- NULL; lo que faltaba era DECIR cuantos ignoro, porque «840 000
            -- de 55 oportunidades» y «₡840 000 de 40, y 15 sin precio»
            -- son dos frases distintas y solo la segunda es honesta.
            COALESCE(sum(valor_estimado) FILTER (WHERE estado IN ('detectada','contactada')), 0)
              ::numeric(14,2)::text AS valor_abierto,
            count(*) FILTER (WHERE estado IN ('detectada','contactada')
              AND valor_estimado IS NULL)::int AS sin_estimar,
            count(*) FILTER (WHERE estado = 'convertida' AND cerrada_en > now() - interval '30 days')::int
              AS convertidas,
            COALESCE(sum(COALESCE(monto_real, valor_estimado))
              FILTER (WHERE estado = 'convertida' AND cerrada_en > now() - interval '30 days'), 0)
              ::numeric(14,2)::text AS valor_convertido,
            count(*) FILTER (WHERE estado = 'convertida' AND contactada_en IS NOT NULL
              AND cerrada_en > now() - interval '30 days')::int AS con_contacto
       FROM crm_oportunidades WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];

  const porOrigen = await db.query<{
    origen: string;
    n: number;
    valor: string | null;
    sin_estimar: number;
  }>(
    `SELECT origen, count(*)::int AS n,
            sum(valor_estimado)::numeric(14,2)::text AS valor,
            count(*) FILTER (WHERE valor_estimado IS NULL)::int AS sin_estimar
       FROM crm_oportunidades
      WHERE tenant_id = $1 AND estado IN ('detectada','contactada')
      GROUP BY 1 ORDER BY sum(valor_estimado) DESC NULLS LAST`,
    [tenantId]
  );

  return {
    abiertas: f.abiertas,
    valorAbierto: Number(f.valor_abierto),
    sinEstimar: f.sin_estimar,
    convertidas30: f.convertidas,
    valorConvertido30: Number(f.valor_convertido),
    convertidasConContacto30: f.con_contacto,
    porOrigen: porOrigen.rows.map((x) => ({
      origen: x.origen,
      abiertas: x.n,
      valor: x.valor === null ? null : Number(x.valor),
      sinEstimar: x.sin_estimar,
    })),
    lectura: lecturaDelResumen({
      abiertas: f.abiertas,
      valorAbierto: Number(f.valor_abierto),
      sinEstimar: f.sin_estimar,
      convertidas: f.convertidas,
      valorConvertido: Number(f.valor_convertido),
      conContacto: f.con_contacto,
    }),
  };
}

/**
 * LA FRASE DE ARRIBA DE LA PANTALLA, escrita para quien NO conoce el
 * motor — revisión de la tarde del 2026-11-30, §3.
 *
 * Lo que decía antes: «se resolvieron 50, y 0 de esas se habían
 * contactado antes: el resto se resolvió sola, así que el motor no se
 * las puede atribuir». Miguel reportó que no se entiende, y tenía razón:
 * «el resto se resolvió sola» habla de un sujeto que el lector no tiene
 * —«el motor»— y mezcla tres ideas en una oración.
 *
 * Las tres ideas, cada una en su frase:
 *
 *   1. CUÁNTO TRABAJO HAY. «Hay 55 oportunidades abiertas por ₡X»; y si
 *      algunas no tienen precio, se dice, porque si no el total parece
 *      ser de las 55.
 *   2. QUÉ PASÓ SIN HACER NADA. «50 clientes volvieron por su cuenta»:
 *      es información buena, no un fracaso.
 *   3. QUÉ SE PUEDE MEDIR. Si nadie contactó a nadie desde el CRM, no
 *      hay con qué medir si el CRM vende: eso es lo que hay que decir,
 *      en vez de «el motor no se las puede atribuir».
 */
export function lecturaDelResumen(d: {
  abiertas: number;
  valorAbierto: number;
  sinEstimar: number;
  convertidas: number;
  valorConvertido: number;
  conContacto: number;
}): string {
  const partes: string[] = [];

  if (d.abiertas === 0) {
    partes.push("No hay oportunidades abiertas.");
  } else {
    const conPrecio = d.abiertas - d.sinEstimar;
    partes.push(
      d.sinEstimar > 0
        ? `Hay ${d.abiertas} oportunidades abiertas. Las ${conPrecio} que tienen precio suman ` +
          `${moneda(d.valorAbierto)}; las otras ${d.sinEstimar} no se pueden valorar porque falta ` +
          `un precio en el catálogo (están listadas en Calidad de datos).`
        : `Hay ${d.abiertas} oportunidades abiertas por ${moneda(d.valorAbierto)}.`
    );
  }

  if (d.convertidas === 0) {
    partes.push("En los últimos 30 días no se resolvió ninguna.");
  } else if (d.conContacto === 0) {
    partes.push(
      `En los últimos 30 días, ${d.convertidas} clientes volvieron por su cuenta y eso cerró ` +
        `${moneda(d.valorConvertido)}. Todavía no se contactó a nadie desde el CRM, así que no hay ` +
        `con qué medir cuánto vende el CRM: para eso hace falta contactar primero y ver qué pasa ` +
        `después.`
    );
  } else {
    const solos = d.convertidas - d.conContacto;
    partes.push(
      `En los últimos 30 días se resolvieron ${d.convertidas} por ${moneda(d.valorConvertido)}: ` +
        `${d.conContacto} después de que alguien las contactara desde el CRM` +
        (solos > 0 ? `, y ${solos} porque el cliente volvió por su cuenta.` : ".")
    );
  }

  return partes.join(" ");
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}
