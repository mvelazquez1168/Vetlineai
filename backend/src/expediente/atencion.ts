import { PoolClient } from "pg";
import { politicaBooleana } from "../clinica/politicas";
import { sellarIngreso } from "./estancia";
import { fechaHoyEnZona, horaAhoraEnZona, zonaDeLaClinica } from "../fecha";
import { registrarInteraccion } from "../crm/interacciones";
import { devolverCargo } from "../ventas/aprobaciones";
import { TransicionInvalida, cambiarEstadoDeCita, crearCita } from "../agenda/citas";
import { precioVigente } from "../inventario/precios";
import { registrarMovimiento } from "../inventario/movimientos";
import { abrirCuenta, agregarCargo } from "../ventas/cuentas";
import { agregarProblema, avisosDeAlergia, cerrarYFirmarAtencion } from "./clinico";

// ---------------------------------------------------------------------
// LA ATENCIÓN QUE GENERA CARGOS — prompt 07, bloque B.
//
// Dos ideas sostienen todo este archivo:
//
// 1. MIENTRAS LA ATENCIÓN ESTÁ EN BORRADOR NO HAY PLATA. El médico elige del
//    catálogo y ve un total, pero eso vive en `exp_atencion_items`, no
//    en la cuenta de nadie. Un cargo es plata que alguien va a cobrar; y
//    mientras la consulta está en curso todavía puede cambiar todo.
//
// 2. EL CIERRE ES UNA SOLA OPERACIÓN. Los cargos, la descarga de
//    inventario, los preventivos, el control, la cita y la firma pasan
//    juntos o no pasa nada. Es una transacción, y el caso que lo prueba
//    es el que no alcanza el stock: si la vacuna no está, la atención
//    queda en borrador y la cuenta no existe, en vez de quedar una consulta
//    cobrada con una vacuna que nunca se aplicó.
//
// Nada de lo que ya tiene dueño se reimplementa acá: el dinero entra por
// `agregarCargo`, el stock por `registrarMovimiento`, el precio por
// `precioVigente`, la cita por `crearCita` y el aviso de alergia por
// `avisosDeAlergia`. Este módulo es el que los pone en orden.
// ---------------------------------------------------------------------

export interface ItemDeAtencion {
  tipo: "servicio" | "producto" | "vacuna" | "desparasitacion" | "receta";
  servicioId?: string;
  presentacionId?: string;
  loteId?: string;
  cantidad: number;
  descuento?: number;
  listaPrecioId?: string | null;
  realizadoPor?: string;
  /** Para una vacuna o desparasitación: lo que necesita el preventivo. */
  preventivo?: {
    tipo: "vacunacion" | "desparasitacion";
    nombre: string;
    subtipo?: string;
    proxima?: string | null;
  };
  /** Un ítem de receta que el cliente compra afuera no se cobra acá. */
  dispensadoAqui?: boolean;
}

export interface AtencionAbierta {
  id: string;
  citaId: string;
  pacienteId: string;
  estado: string;
  creada: boolean;
}

// ---------------------------------------------------------------------
// ABRIR
//
// ATENCIÓN SIN CITA PREVIA: el paciente que llega sin turno es la mitad
// de un día normal, y el prompt pide que el médico no haga pasos extra.
// Así que la cita se crea acá, por `crearCita` —el único punto de
// creación de citas, con su detección de conflictos y su aviso— y queda
// en `en_consulta`, que es la verdad: el paciente está adentro.
// ---------------------------------------------------------------------
export async function abrirAtencion(
  db: PoolClient,
  tenantId: string,
  datos: {
    citaId?: string;
    pacienteId?: string;
    medicoId: string;
    motivoConsulta?: string;
    tipoConsulta?: string;
    duracionMinutos?: number;
  }
): Promise<AtencionAbierta> {
  let citaId = datos.citaId;

  if (!citaId) {
    if (!datos.pacienteId) {
      throw new Error("Para abrir una atención hace falta la cita o el paciente.");
    }
    // LA FECHA Y LA HORA SON DE LA CLÍNICA, NO DE UTC (bloqueante 1.1
    // de la revisión del 2026-11-27).
    //
    // Con `toISOString()`, en Costa Rica (UTC−6) toda atención abierta
    // después de las 18:00 quedaba con la fecha del DÍA SIGUIENTE, y la
    // hora salía seis horas adelantada: la consulta de las 14:30
    // figuraba a las 20:30. La agenda del día no la mostraba y el
    // reporte de atenciones la contaba en otra fecha.
    const zona = await zonaDeLaClinica(db, tenantId);
    const cita = await crearCita(
      db,
      tenantId,
      {
        pacienteId: datos.pacienteId,
        medicoId: datos.medicoId,
        fecha: fechaHoyEnZona(zona),
        horaInicio: horaAhoraEnZona(zona),
        duracionMinutos: datos.duracionMinutos ?? 30,
        motivoConsulta: datos.motivoConsulta ?? "Atención sin cita previa",
      },
      // EL HORARIO NO APLICA ACÁ (prompt 04, §3). Esta cita no se está
      // agendando: se está registrando lo que ya está pasando. El
      // paciente que llega a las siete de la tarde con una urgencia está
      // adentro, y rechazarle la atención porque la clínica cerró a las
      // cinco sería negar un hecho.
      { omitirDisponibilidad: true }
    );
    citaId = cita.cita.id as string;
    // Sin turno pero ya adentro: el estado tiene que decir eso, y es la
    // transición que `guardarAtencion` necesita para poder completar.
    await cambiarEstadoDeCita(db, tenantId, citaId, "en_consulta", { quien: datos.medicoId });
  }

  const existente = await db.query<{ id: string; paciente_id: string; estado: string }>(
    `SELECT id, paciente_id, estado FROM atenciones WHERE cita_id = $1`,
    [citaId]
  );
  if (existente.rows.length > 0) {
    const a = existente.rows[0];
    if (datos.tipoConsulta && a.estado === "borrador") {
      await aplicarPlantilla(db, tenantId, a.id, datos.tipoConsulta);
    } else if (a.estado === "borrador") {
      await asegurarExamenPorSistemas(db, tenantId, a.id);
    }
    return {
      id: a.id,
      citaId: citaId!,
      pacienteId: a.paciente_id,
      estado: a.estado,
      creada: false,
    };
  }

  const cita = await db.query<{ paciente_id: string; motivo_consulta: string | null }>(
    `SELECT paciente_id, motivo_consulta FROM citas WHERE id = $1`,
    [citaId]
  );
  if (cita.rows.length === 0) throw new Error(`No existe la cita ${citaId}.`);

  const creada = await db.query<{ id: string }>(
    `INSERT INTO atenciones (tenant_id, cita_id, paciente_id, medico_id, tipo_consulta,
                             motivo_consulta)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [
      tenantId,
      citaId,
      cita.rows[0].paciente_id,
      datos.medicoId,
      datos.tipoConsulta ?? null,
      datos.motivoConsulta ?? cita.rows[0].motivo_consulta,
    ]
  );

  if (datos.tipoConsulta) {
    await aplicarPlantilla(db, tenantId, creada.rows[0].id, datos.tipoConsulta);
  } else {
    // SIN TIPO TAMBIÉN HAY EXAMEN. La atención que se abre desde la
    // agenda no trae tipo de consulta, y hasta hoy nacía sin examen.
    await asegurarExamenPorSistemas(db, tenantId, creada.rows[0].id);
  }

  // La hora de ingreso del paciente, del check-in de la cita si pasó por
  // recepción (anexo del 07, A2). Acá y no en la pantalla: abrir la
  // atención ES el momento, y dejarlo al cliente sería una hora de
  // llegada con el reloj de la computadora del consultorio.
  await sellarIngreso(db, creada.rows[0].id, citaId!);

  return {
    id: creada.rows[0].id,
    citaId: citaId!,
    pacienteId: cita.rows[0].paciente_id,
    estado: "borrador",
    creada: true,
  };
}

// ---------------------------------------------------------------------
// LA PLANTILLA
//
// Siembra los sistemas a examinar en 'no_evaluado' y el texto sugerido
// de las secciones vacías. NO toca lo que el médico ya escribió: una
// plantilla que borra una nota es peor que no tener plantillas.
// ---------------------------------------------------------------------
/**
 * EL EXAMEN POR SISTEMAS QUE SIEMPRE ESTÁ — urgencia del 17/12.
 *
 * LO QUE PASÓ, con el dato: Medicavet abrió la atención de Neron con el
 * tipo «gastro». Ese tipo existe en el catálogo de la clínica y **no
 * tiene plantilla** (`plantilla_id: null`, `sistemas: []`), igual que
 * «desparasitacion», «enfermedad», «herida», «certificado» y
 * «grooming»: seis de los doce tipos. Sin plantilla, `aplicarPlantilla`
 * se iba sin sembrar nada, `exp_examen_sistemas` quedaba en cero filas y
 * la pantalla dibujaba la tarjeta Objetivo **sin la lista**. En la
 * clínica de demostración sí aparecía porque ahí las atenciones se abren
 * con «consulta_general», que sí tiene plantilla.
 *
 * LA REGLA, desde hoy: el examen por sistemas aparece en TODAS las
 * atenciones, de todas las clínicas, tengan plantilla o no. Un tipo de
 * consulta puede cambiar CUÁLES son los sistemas; no puede dejar la
 * atención sin examen. Un examen que no existe no se puede marcar
 * «no evaluado», y «no evaluado» es justamente lo que el expediente
 * necesita poder decir.
 *
 * LA CASCADA: los sistemas de la plantilla del tipo → los de la
 * plantilla de consulta general (que la clínica puede editar) → los de
 * esta constante. La constante es el último recurso y existe para que
 * una base sin semilla no deje a nadie sin examen.
 */
export const SISTEMAS_DE_BASE = [
  "Apariencia general",
  "Cardiovascular",
  "Respiratorio",
  "Digestivo",
  "Urinario",
  "Reproductor",
  "Nervioso",
  "Locomotor",
  "Dermatológico",
  "Ocular",
  "Ótico",
  "Linfático",
  "Hematológico",
] as const;

/** Los sistemas a sembrar para un tipo de consulta, con su cascada. */
async function sistemasParaSembrar(db: PoolClient, tipoConsulta: string | null): Promise<string[]> {
  // PRIMERO EL VÍNCULO EXPLÍCITO (migración 321). El motivo del catálogo
  // apunta a su plantilla con una clave foránea, y la base garantiza que
  // no quede vacía. Lo de abajo --buscar por coincidencia de código-- es
  // el camino viejo, y queda para los códigos que todavía no están en
  // ningún catálogo.
  if (tipoConsulta) {
    const porVinculo = await db.query<{ sistemas: string[] }>(
      `SELECT p.sistemas
         FROM exp_catalogos_clinicos c
         JOIN exp_plantillas_atencion p ON p.id = c.plantilla_id
        WHERE c.tipo = 'motivo_consulta' AND c.codigo = $1 AND c.activo AND p.activo
        ORDER BY (c.tenant_id IS NOT NULL) DESC
        LIMIT 1`,
      [tipoConsulta]
    );
    if ((porVinculo.rows[0]?.sistemas ?? []).length > 0) return porVinculo.rows[0].sistemas;
  }

  const dePlantilla = async (tipo: string): Promise<string[]> => {
    const r = await db.query<{ sistemas: string[] }>(
      `SELECT sistemas FROM exp_plantillas_atencion
        WHERE tipo_consulta = $1 AND activo
        ORDER BY (tenant_id IS NOT NULL) DESC
        LIMIT 1`,
      [tipo]
    );
    return r.rows[0]?.sistemas ?? [];
  };
  if (tipoConsulta) {
    const propios = await dePlantilla(tipoConsulta);
    if (propios.length > 0) return propios;
  }
  const generales = await dePlantilla("consulta_general");
  if (generales.length > 0) return generales;
  return [...SISTEMAS_DE_BASE];
}

/**
 * Siembra el examen si la atención no tiene ninguno.
 *
 * NO TOCA LO QUE YA ESTÁ: con una sola fila existente se va sin hacer
 * nada. Y no toca atenciones cerradas ni importadas: una consulta de
 * 2022 que vino de Digital Vet no tuvo examen por sistemas, y fabricarle
 * trece «no evaluado» sería inventar que alguien los miró y no los
 * anotó.
 */
export async function asegurarExamenPorSistemas(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<number> {
  const a = await db.query<{ estado: string; tipo_consulta: string | null; origen: string | null }>(
    `SELECT estado, tipo_consulta, origen_sistema AS origen FROM atenciones WHERE id = $1`,
    [atencionId]
  );
  if (a.rows.length === 0) return 0;
  if (a.rows[0].estado !== "borrador" || a.rows[0].origen) return 0;

  const ya = await db.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM exp_examen_sistemas WHERE atencion_id = $1`,
    [atencionId]
  );
  if (Number(ya.rows[0].c) > 0) return 0;

  const sistemas = await sistemasParaSembrar(db, a.rows[0].tipo_consulta);
  for (const [i, sistema] of sistemas.entries()) {
    await db.query(
      `INSERT INTO exp_examen_sistemas (tenant_id, atencion_id, sistema, estado, orden)
       VALUES ($1,$2,$3,'no_evaluado',$4)
       ON CONFLICT (atencion_id, sistema) DO NOTHING`,
      [tenantId, atencionId, sistema, i]
    );
  }
  return sistemas.length;
}

export async function aplicarPlantilla(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  tipoConsulta: string
): Promise<{ plantillaId: string | null; sistemas: string[] }> {
  // La de la clínica gana sobre la de la plataforma: si una clínica
  // definió su propia consulta general, es la que vale.
  const p = await db.query<{
    id: string;
    sistemas: string[];
    motivo_sugerido: string | null;
    anamnesis_sugerida: string | null;
    plan_sugerido: string | null;
    indicaciones_sugeridas: string | null;
  }>(
    `SELECT id, sistemas, motivo_sugerido, anamnesis_sugerida, plan_sugerido,
            indicaciones_sugeridas
       FROM exp_plantillas_atencion
      WHERE tipo_consulta = $1 AND activo
      ORDER BY (tenant_id IS NOT NULL) DESC
      LIMIT 1`,
    [tipoConsulta]
  );
  // SIN PLANTILLA, EL EXAMEN IGUAL SE SIEMBRA (17/12). Antes esta línea
  // devolvía la atención sin una sola fila de examen, y así fue como la
  // consulta «gastro» de Medicavet quedó sin la lista. El tipo se guarda
  // igual --es dato del expediente-- y los sistemas salen de la cascada.
  if (p.rows.length === 0) {
    await db.query(
      `UPDATE atenciones SET tipo_consulta = $1, actualizado_en = now() WHERE id = $2`,
      [tipoConsulta, atencionId]
    );
    await asegurarExamenPorSistemas(db, tenantId, atencionId);
    const puestos = await db.query<{ sistema: string }>(
      `SELECT sistema FROM exp_examen_sistemas WHERE atencion_id = $1 ORDER BY orden NULLS LAST`,
      [atencionId]
    );
    return { plantillaId: null, sistemas: puestos.rows.map((r) => r.sistema) };
  }
  const plantilla = p.rows[0];

  await db.query(
    `UPDATE atenciones
        SET tipo_consulta = $1,
            plantilla_id = $2,
            motivo_consulta = COALESCE(NULLIF(motivo_consulta, ''), $3),
            anamnesis = COALESCE(NULLIF(anamnesis, ''), $4),
            plan_tratamiento = COALESCE(NULLIF(plan_tratamiento, ''), $5),
            indicaciones_cliente = COALESCE(NULLIF(indicaciones_cliente, ''), $6),
            actualizado_en = now()
      WHERE id = $7`,
    [
      tipoConsulta,
      plantilla.id,
      plantilla.motivo_sugerido,
      plantilla.anamnesis_sugerida,
      plantilla.plan_sugerido,
      plantilla.indicaciones_sugeridas,
      atencionId,
    ]
  );

  // EL ORDEN SE GUARDA: el array de la plantilla está ordenado de lo
  // general a lo particular, y es el orden en el que el médico examina.
  // Sin la columna, los doce sistemas comparten `creado_en` y la lista
  // se reordenaba sola entre dos cargas de la pantalla.
  for (const [i, sistema] of plantilla.sistemas.entries()) {
    await db.query(
      `INSERT INTO exp_examen_sistemas (tenant_id, atencion_id, sistema, estado, orden)
       VALUES ($1,$2,$3,'no_evaluado',$4)
       ON CONFLICT (atencion_id, sistema) DO UPDATE SET orden = EXCLUDED.orden`,
      [tenantId, atencionId, sistema, i]
    );
  }

  return { plantillaId: plantilla.id, sistemas: plantilla.sistemas };
}

// ---------------------------------------------------------------------
// EL SOAP, guardado por partes
//
// Guardado automático: la pantalla manda lo que cambió cada pocos
// segundos, así que esto tiene que ser barato y no exigir nada. Un campo
// ausente no se toca; un campo en null explícito se borra.
// ---------------------------------------------------------------------
const CAMPOS_SOAP = [
  "tipo_consulta",
  "motivo_consulta",
  "anamnesis",
  "peso",
  "temperatura",
  "frecuencia_cardiaca",
  "frecuencia_respiratoria",
  "condicion_corporal",
  "mucosas",
  "tiempo_llenado_capilar",
  "hidratacion",
  "examen_general",
  "evaluacion",
  "plan_tratamiento",
  "indicaciones_cliente",
  "control_fecha",
  "control_motivo",
  "nota_medica",
] as const;

// ---------------------------------------------------------------------
// LOS CAMPOS QUE SON NÚMERO, Y QUÉ PASA SI NO LO SON — 17/12
// ---------------------------------------------------------------------
//
// EL INCIDENTE, con la línea del registro: el 16/12, en la atención de
// Paris, alguien escribió «3/5» en Condición corporal. La columna es
// SMALLINT, así que Postgres rechazó el UPDATE con
//
//   invalid input syntax for type smallint: "3/5"
//
// y como el autoguardado manda TODOS los campos pendientes en UN SOLO
// UPDATE, se cayó el lote entero: la evaluación que la médica había
// escrito nunca llegó a la base. En la pantalla se veía; en el
// expediente no estaba. Por eso el cierre decía «no tiene evaluación» y
// quien lo leía pensaba que el sistema mentía.
//
// Peor todavía: el guardado reintentaba el mismo lote cada pocos
// segundos y volvía a fallar. Entre las 15:35 y las 15:42 hay **14
// intentos**, todos con el mismo 400, y ni un aviso en pantalla.
//
// LA REGLA NUEVA: un campo que no se puede guardar **no se lleva puesto
// a los demás**. Se aparta, se guarda todo el resto, y se devuelve cuál
// fue y por qué para que la pantalla lo diga. El texto clínico no se
// pierde nunca por un número mal escrito.
//
// EL VALOR NO SE INTERPRETA. «3/5» podría querer decir 3 de 5, y en una
// escala de 1 a 9 eso no es 3: convertirlo sería inventar un dato
// clínico. Se rechaza ese campo y se pide el número.
export interface ReglaNumerica {
  minimo: number;
  maximo: number;
  comoSeLlama: string;
  /** Cuántos decimales admite. 0 = entero. Decide qué se puede teclear. */
  decimales: number;
  /**
   * De cuántos puntos es la escala, cuando el campo SE MIDE en una.
   *
   * Solo la condición corporal la tiene hoy. Está acá para que la
   * pantalla pueda dibujar «__ / 5» al lado del campo y entender un
   * «3/5» tecleado sin tener que saber de qué campo se trata: la regla
   * ya lo dice.
   */
  escala?: number;
}

/**
 * TODOS los numéricos de `atenciones`, no solo los de Objetivo.
 *
 * SE EXPORTA Y LA PANTALLA LA PIDE (`GET /expediente/reglas-de-campos`).
 * Tener la misma tabla escrita dos veces —una acá y otra en el navegador—
 * sería el defecto de siempre: el día que alguien cambia un rango,
 * cambia uno solo y la divergencia no rompe nada visible.
 */
export const CAMPOS_NUMERICOS: Record<string, ReglaNumerica> = {
  peso: { minimo: 0, maximo: 500, comoSeLlama: "Peso (kg)", decimales: 2 },
  temperatura: { minimo: 20, maximo: 45, comoSeLlama: "Temperatura (°C)", decimales: 1 },
  frecuencia_cardiaca: { minimo: 0, maximo: 400, comoSeLlama: "FC (lpm)", decimales: 0 },
  frecuencia_respiratoria: { minimo: 0, maximo: 300, comoSeLlama: "FR (rpm)", decimales: 0 },
  // LA CONDICIÓN CORPORAL NO TIENE SU RANGO ACÁ: lo pone la clínica.
  // `reglaDeCondicionCorporal()` la arma con la escala de la política, y
  // `guardarSoap` la usa en lugar de esta. Queda la entrada --con la
  // escala de 9, que es la que el sistema validaba-- para que ningún
  // camino que lea el catálogo se quede sin regla.
  condicion_corporal: { minimo: 1, maximo: 9, comoSeLlama: "Condición corporal", decimales: 1 },
  // LOS DOS QUE NO ESTÁN EN LA PANTALLA DE HOY y sí en la tabla: el
  // dictado los puede escribir, y un día la pantalla también. La regla
  // tiene que existir ANTES de que haga falta, no después del incidente.
  dolor_escala: { minimo: 0, maximo: 10, comoSeLlama: "Dolor (0–10)", decimales: 0 },
  llenado_capilar_seg: { minimo: 0, maximo: 10, comoSeLlama: "Llenado capilar (s)", decimales: 1 },
};

/**
 * Con cuántos puntos mide la condición corporal esta clínica.
 *
 * Sale de la política `expediente.condicion_corporal_escala`. Por
 * omisión 9, que es lo que el sistema validaba antes del 20/12: una
 * clínica que no configure nada no cambia de comportamiento.
 */
export async function escalaDeCondicionCorporal(
  db: PoolClient,
  tenantId: string
): Promise<5 | 9> {
  const { politicaNumero } = await import("../clinica/politicas");
  const n = await politicaNumero(db, tenantId, "expediente.condicion_corporal_escala").catch(
    () => 9
  );
  return n === 5 ? 5 : 9;
}

/** La regla numérica de la condición corporal para una escala dada. */
export function reglaDeCondicionCorporal(escala: 5 | 9): ReglaNumerica {
  return {
    minimo: 1,
    maximo: escala,
    comoSeLlama: `Condición corporal (1–${escala})`,
    // MEDIOS PUNTOS: «2,5/5» aparecía 33 veces en los rechazos medidos.
    decimales: 1,
    escala,
  };
}

/**
 * Lee lo que escribió la médica y devuelve el número.
 *
 * ACEPTA «3/5» Y «3,5» PORQUE ES LO QUE LA GENTE ESCRIBE. Medido en la
 * bitácora del 17/12: 42 veces `3/5`, 33 `2.5/5`, 10 `4.5`.
 *
 *   · «3/5»   → 3 (y dice que venía en escala de 5)
 *   · «2,5/5» → 2,5 en escala de 5
 *   · «3,5»   → 3,5 en la escala de la clínica
 *
 * SI EL DENOMINADOR NO ES LA ESCALA DE LA CLÍNICA no se convierte: se
 * devuelve `escalaEscrita` y quien llama decide. Convertir un 3/9 a
 * escala de 5 con una regla de tres sería inventar una medición que
 * nadie hizo.
 */
export function leerCondicionCorporal(crudo: string): {
  valor: number | null;
  escalaEscrita: 5 | 9 | null;
} {
  const texto = String(crudo).trim().replace(",", ".");
  const conEscala = texto.match(/^([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+)$/);
  if (conEscala) {
    const n = Number(conEscala[1]);
    const d = Number(conEscala[2]);
    return {
      valor: Number.isFinite(n) ? n : null,
      escalaEscrita: d === 5 ? 5 : d === 9 ? 9 : null,
    };
  }
  const n = Number(texto);
  return { valor: Number.isFinite(n) ? n : null, escalaEscrita: null };
}

/** Un campo que no se guardó, y por qué. La pantalla lo muestra tal cual. */
export interface CampoRechazado {
  campo: string;
  comoSeLlama: string;
  valor: string;
  porque: string;
}

/** Lo que devuelve un guardado: la versión nueva, para el próximo. */
export interface ResultadoGuardarSoap {
  version: number;
  guardadoEn: string;
  /**
   * LO QUE NO SE PUDO GUARDAR, y es la mitad importante: vacío quiere
   * decir que entró todo. Con algo adentro, el RESTO sí se guardó.
   */
  rechazados: CampoRechazado[];
}

export class ConflictoDeVersionError extends Error {
  constructor(
    public readonly versionActual: number,
    public readonly valores: Record<string, unknown>
  ) {
    super("Otra sesión guardó cambios en esta atención mientras usted escribía.");
    this.name = "ConflictoDeVersionError";
  }
}

export async function guardarSoap(
  db: PoolClient,
  atencionId: string,
  campos: Record<string, unknown>,
  // CONCURRENCIA OPTIMISTA (anexo 07-03, A4). Opcional: los llamadores
  // que no la pasan —el dictado al aplicar un borrador, el cierre—
  // escriben como antes. La pantalla de la atención sí la pasa, que es
  // donde dos médicos pueden estar escribiendo a la vez.
  versionEsperada?: number,
  /**
   * QUIÉN ESTÁ GUARDANDO. Es lo que distingue «otra persona escribió» de
   * «mi otra pestaña escribió», y sin esa distinción el control de
   * concurrencia dejó una atención real sin poder guardarse durante 19
   * minutos (incidente del 16/12, migración 315).
   *
   * Opcional para no romper a los llamadores que no tienen persona —el
   * dictado al aplicar un borrador, el cierre—: esos tampoco pasan
   * versión, así que no llegan al control.
   */
  personaId?: string | null
): Promise<ResultadoGuardarSoap> {
  const estado = await exigirEnBorrador(db, atencionId);

  const asignaciones: string[] = [];
  const valores: unknown[] = [];
  const rechazados: CampoRechazado[] = [];

  // LA ESCALA DE LA CLÍNICA, UNA VEZ. Se resuelve el tenant desde la
  // atención en vez de pedirlo por parámetro: `guardarSoap` la llaman la
  // pantalla, el dictado y el cierre, y cambiar la firma de los tres para
  // un campo es mover el problema de lugar.
  let escalaCc: 5 | 9 = 9;
  if ("condicion_corporal" in campos) {
    const t = await db.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM atenciones WHERE id = $1`,
      [atencionId]
    );
    if (t.rows[0]) escalaCc = await escalaDeCondicionCorporal(db, t.rows[0].tenant_id);
  }

  for (const campo of CAMPOS_SOAP) {
    if (!(campo in campos)) continue;
    const crudo = campos[campo];
    const vacio = crudo === "" || crudo === null || crudo === undefined;

    // -----------------------------------------------------------------
    // LA CONDICIÓN CORPORAL TIENE SU PROPIO CAMINO
    // -----------------------------------------------------------------
    //
    // Porque su rango no es una constante --lo pone la clínica-- y porque
    // lo que se escribe puede traer su escala adentro («3/5»). Y porque
    // guarda DOS columnas: el valor y con qué escala se midió.
    if (campo === "condicion_corporal") {
      if (vacio) {
        valores.push(null);
        asignaciones.push(`condicion_corporal = $${valores.length}`);
        valores.push(null);
        asignaciones.push(`condicion_corporal_escala = $${valores.length}`);
        continue;
      }
      const regla = reglaDeCondicionCorporal(escalaCc);
      const leido = leerCondicionCorporal(String(crudo));
      if (leido.valor === null) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          porque: `${regla.comoSeLlama} tiene que ser un número; «${String(crudo)}» no lo es.`,
        });
        continue;
      }
      // «3/9» EN UNA CLÍNICA QUE MIDE EN 5 NO SE CONVIERTE. Pasar un 3/9
      // a escala de 5 con una regla de tres sería inventar una medición
      // que nadie hizo: se rechaza y se dice por qué.
      if (leido.escalaEscrita !== null && leido.escalaEscrita !== escalaCc) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          // LA FRASE NOMBRA EL CAMPO Y REPITE LO ESCRITO, como todas las
          // demás: es lo que la pantalla muestra tal cual, y el verificador
          // del 17/12 lo exige para que nadie lea «smallint».
          porque:
            `${regla.comoSeLlama}: esta clínica mide en escala de ${escalaCc} y ` +
            `«${String(crudo)}» viene en escala de ${leido.escalaEscrita}. No se convierte ` +
            `sola: escriba el valor en la escala de la clínica, o cámbiela en Configuración.`,
        });
        continue;
      }
      // MEDIOS PUNTOS SÍ, CUARTOS NO: 3,5 vale; 3,7 no es un punto de la
      // escala y guardarlo daría una precisión que la medición no tiene.
      const enMedios = Math.round(leido.valor * 2) / 2;
      if (enMedios !== leido.valor) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          porque:
            `${regla.comoSeLlama} se mide de medio punto en medio punto: 3 o 3,5, no ` +
            `«${String(crudo)}».`,
        });
        continue;
      }
      if (leido.valor < regla.minimo || leido.valor > regla.maximo) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          porque: `${regla.comoSeLlama} va de ${regla.minimo} a ${regla.maximo}; «${String(crudo)}» queda afuera.`,
        });
        continue;
      }
      valores.push(leido.valor);
      asignaciones.push(`condicion_corporal = $${valores.length}`);
      valores.push(escalaCc);
      asignaciones.push(`condicion_corporal_escala = $${valores.length}`);
      continue;
    }

    // EL FILTRO QUE FALTABA. Va acá --antes de armar el UPDATE-- y no en
    // un CHECK de la base: un CHECK también tiraría la transacción
    // entera, que es exactamente el problema que se está arreglando.
    const regla = CAMPOS_NUMERICOS[campo];
    if (regla && !vacio) {
      const n = Number(String(crudo).replace(",", "."));
      if (!Number.isFinite(n)) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          porque: `${regla.comoSeLlama} tiene que ser un número; «${String(crudo)}» no lo es.`,
        });
        continue;
      }
      if (n < regla.minimo || n > regla.maximo) {
        rechazados.push({
          campo,
          comoSeLlama: regla.comoSeLlama,
          valor: String(crudo),
          porque: `${regla.comoSeLlama} va de ${regla.minimo} a ${regla.maximo}; «${String(crudo)}» queda afuera.`,
        });
        continue;
      }
      valores.push(n);
      asignaciones.push(`${campo} = $${valores.length}`);
      continue;
    }

    valores.push(vacio ? null : crudo);
    asignaciones.push(`${campo} = $${valores.length}`);
  }
  if (asignaciones.length === 0) {
    const actual = await db.query<{ version: number; actualizado_en: Date }>(
      `SELECT version, actualizado_en FROM atenciones WHERE id = $1`,
      [atencionId]
    );
    return {
      version: actual.rows[0].version,
      guardadoEn: actual.rows[0].actualizado_en.toISOString(),
      rechazados,
    };
  }

  valores.push(atencionId);
  const iAtencion = valores.length;

  // LA VERSIÓN, CON LA EXCEPCIÓN DE LA MISMA PERSONA.
  //
  // «La versión coincide» O «el último guardado lo hizo esta misma
  // persona». La segunda mitad es la que faltaba, y es la que arregla el
  // incidente del 16/12: dos pestañas del mismo médico, o una recarga en
  // vuelo, mandaban versiones distintas y la que iba atrasada no volvía a
  // guardar nunca más.
  //
  // NO AFLOJA EL CONTROL PARA LO QUE FUE HECHO: dos personas distintas
  // siguen chocando, que es cuando de verdad hay algo que decidir.
  let condicionVersion = "";
  if (versionEsperada !== undefined) {
    valores.push(versionEsperada);
    const iVersion = valores.length;
    if (personaId) {
      valores.push(personaId);
      condicionVersion =
        ` AND (version = $${iVersion} OR version_persona = $${valores.length})`;
    } else {
      condicionVersion = ` AND version = $${iVersion}`;
    }
  }

  const r = await db.query<{ version: number; actualizado_en: Date }>(
    `UPDATE atenciones
        SET ${asignaciones.join(", ")}, version = version + 1, actualizado_en = now(),
            version_persona = ${personaId ? `$${valores.length + 1}` : "version_persona"}
      WHERE id = $${iAtencion}${condicionVersion}
      RETURNING version, actualizado_en`,
    personaId ? [...valores, personaId] : valores
  );

  if (r.rows.length === 0) {
    // CERO FILAS CON VERSIÓN ESPERADA = otra sesión escribió en el
    // medio. Se devuelven los valores del servidor para que el médico
    // elija, en vez de pisar o de perder lo que escribió.
    const actual = await db.query<Record<string, unknown>>(
      `SELECT version, ${CAMPOS_SOAP.join(", ")} FROM atenciones WHERE id = $1`,
      [atencionId]
    );
    const fila = actual.rows[0] ?? {};
    throw new ConflictoDeVersionError(Number(fila.version ?? 0), fila);
  }

  void estado;
  return {
    version: r.rows[0].version,
    guardadoEn: r.rows[0].actualizado_en.toISOString(),
    rechazados,
  };
}

export async function marcarSistema(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  sistema: string,
  estado: "normal" | "anormal" | "no_evaluado",
  nota?: string | null
): Promise<void> {
  await exigirEnBorrador(db, atencionId);
  // La nota es de lo anormal. Marcar «normal» y dejar una nota vieja
  // ahí abajo es la forma de que el examen diga dos cosas a la vez.
  const notaFinal = estado === "anormal" ? nota ?? null : null;
  await db.query(
    `INSERT INTO exp_examen_sistemas (tenant_id, atencion_id, sistema, estado, nota)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (atencion_id, sistema)
       DO UPDATE SET estado = EXCLUDED.estado, nota = EXCLUDED.nota`,
    [tenantId, atencionId, sistema, estado, notaFinal]
  );
}

// ---------------------------------------------------------------------
// LOS DIAGNÓSTICOS
//
// `aLaListaDeProblemas` es la decisión del médico de que esto no es de
// esta visita sino del paciente. El problema se crea por el punto único
// del bloque A y queda uno solo, referenciado desde el diagnóstico.
// ---------------------------------------------------------------------
export async function agregarDiagnostico(
  db: PoolClient,
  tenantId: string,
  datos: {
    atencionId: string;
    tipo: "presuntivo" | "definitivo";
    descripcion: string;
    personaId?: string;
    aLaListaDeProblemas?: boolean;
  }
): Promise<{ id: string; problemaId: string | null }> {
  const atencion = await exigirEnBorrador(db, datos.atencionId);

  let problemaId: string | null = null;
  if (datos.aLaListaDeProblemas) {
    const problema = await agregarProblema(db, tenantId, {
      pacienteId: atencion.paciente_id,
      descripcion: datos.descripcion,
      atencionOrigenId: datos.atencionId,
      personaId: datos.personaId,
    });
    problemaId = problema.id;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO exp_diagnosticos (tenant_id, atencion_id, tipo, descripcion, problema_id,
                                   creado_por)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [tenantId, datos.atencionId, datos.tipo, datos.descripcion, problemaId, datos.personaId ?? null]
  );
  return { id: r.rows[0].id, problemaId };
}

// ---------------------------------------------------------------------
// AGREGAR LO REALIZADO
//
// El precio sale de `precioVigente` —el mismo punto que usa la caja— y
// se congela acá. La descripción también: lo que el médico vio al
// agregarlo es lo que el cliente va a leer en la factura.
// ---------------------------------------------------------------------
export async function agregarItem(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  item: ItemDeAtencion,
  personaId?: string
): Promise<{ id: string; descripcion: string; precioUnitario: number; total: number }> {
  await exigirEnBorrador(db, atencionId);
  if (item.cantidad <= 0) throw new Error("La cantidad tiene que ser mayor que cero.");

  let descripcion: string;
  let precio: number;
  let listaId: string | null = null;
  let lineaNegocio: string | null = null;
  let especialidad: string | null = null;

  if (item.servicioId) {
    const s = await db.query<{
      id: string;
      nombre: string;
      precio: string;
      linea_negocio: string | null;
      especialidad: string | null;
      activo: boolean;
    }>(
      `SELECT id, nombre, precio, linea_negocio, especialidad, activo
         FROM inv_servicios WHERE id = $1`,
      [item.servicioId]
    );
    if (s.rows.length === 0) throw new Error("Ese servicio no existe en el catálogo.");
    if (!s.rows[0].activo) throw new Error(`El servicio "${s.rows[0].nombre}" está inactivo.`);
    const vigente = await precioVigente(
      db,
      { servicioId: item.servicioId },
      { listaId: item.listaPrecioId ?? undefined }
    );
    descripcion = s.rows[0].nombre;
    precio = vigente.precio;
    listaId = vigente.listaId ?? null;
    lineaNegocio = s.rows[0].linea_negocio;
    especialidad = s.rows[0].especialidad;
  } else if (item.presentacionId) {
    const p = await db.query<{
      id: string;
      nombre: string;
      precio_venta: string | null;
      producto: string;
      producto_id: string;
      linea_negocio: string | null;
    }>(
      `SELECT pr.id, pr.nombre, pr.precio_venta, p.nombre AS producto, p.id AS producto_id,
              p.linea_negocio
         FROM inv_presentaciones pr
         JOIN inv_productos p ON p.id = pr.producto_id
        WHERE pr.id = $1`,
      [item.presentacionId]
    );
    if (p.rows.length === 0) throw new Error("Esa presentación no existe en el catálogo.");
    const vigente = await precioVigente(
      db,
      { presentacionId: item.presentacionId },
      { listaId: item.listaPrecioId ?? undefined }
    );
    // Precio cero es «sin precio»: `precioBase` devuelve 0 cuando la
    // presentación no tiene `precio_venta`, y dejar un ítem en ₡0 en la
    // cuenta de un cliente es regalar el producto sin que nadie lo
    // decida.
    if (!vigente.precio) {
      throw new Error(
        `"${p.rows[0].producto} — ${p.rows[0].nombre}" no tiene precio en el catálogo, ` +
          `y sin precio no se puede dejar en la cuenta del cliente.`
      );
    }
    descripcion = `${p.rows[0].producto} — ${p.rows[0].nombre}`;
    precio = vigente.precio;
    listaId = vigente.listaId ?? null;
    lineaNegocio = p.rows[0].linea_negocio;
  } else {
    throw new Error("Un ítem de la atención sale del catálogo: un servicio o una presentación.");
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO exp_atencion_items
       (tenant_id, atencion_id, tipo, servicio_id, presentacion_id, lote_id, descripcion,
        cantidad, precio_unitario, descuento, lista_precio_id, linea_negocio, especialidad,
        realizado_por, preventivo_tipo, preventivo_nombre, preventivo_subtipo,
        preventivo_proxima, dispensado_aqui, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     RETURNING id`,
    [
      tenantId,
      atencionId,
      item.tipo,
      item.servicioId ?? null,
      item.presentacionId ?? null,
      item.loteId ?? null,
      descripcion,
      item.cantidad,
      precio,
      item.descuento ?? 0,
      listaId,
      lineaNegocio,
      especialidad,
      item.realizadoPor ?? personaId ?? null,
      item.preventivo?.tipo ?? null,
      item.preventivo?.nombre ?? null,
      item.preventivo?.subtipo ?? null,
      item.preventivo?.proxima ?? null,
      item.dispensadoAqui ?? true,
      personaId ?? null,
    ]
  );

  return {
    id: r.rows[0].id,
    descripcion,
    precioUnitario: precio,
    total: precio * item.cantidad - (item.descuento ?? 0),
  };
}

/**
 * Quita una línea de la atención.
 *
 * DEFECTO DEL 2026-11-27 (caso Kira), y es de plata y de stock: antes
 * esto era un `DELETE` a secas. Si la línea YA tenía su cargo —porque la
 * atención se cerró una vez y se volvió a abrir—, el cargo quedaba vivo
 * en la cuenta del cliente y el movimiento de inventario quedaba
 * aplicado. Resultado real en la base: una «Vacuna polivalente canina»
 * cobrada al cliente y descontada del inventario, sin ninguna línea en
 * la atención que la explicara.
 *
 * Ahora quitar la línea deshace las tres cosas en la misma transacción:
 * el cargo se ANULA (no se borra: la cuenta es historia, y un cargo que
 * desaparece sin rastro es un agujero), el movimiento de inventario se
 * revierte con su movimiento par, y recién entonces se borra la línea.
 */
export async function quitarItem(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  itemId: string
): Promise<void> {
  await exigirEnBorrador(db, atencionId);

  const item = await db.query<{ cargo_id: string | null; movimiento_id: string | null }>(
    `SELECT cargo_id, movimiento_id FROM exp_atencion_items
      WHERE id = $1 AND atencion_id = $2`,
    [itemId, atencionId]
  );
  if (item.rows.length === 0) return;
  const { cargo_id, movimiento_id } = item.rows[0];

  if (cargo_id) {
    // Anular, no borrar, y por el MISMO camino que la caja:
    // `devolverCargo` marca el cargo anulado y devuelve el producto a su
    // lote de origen. Tener dos formas de deshacer un cargo es tener dos
    // que un día no coinciden.
    await devolverCargo(
      db,
      tenantId,
      cargo_id,
      "la línea se quitó de la atención"
    );
  }

  await db.query(`DELETE FROM exp_atencion_items WHERE id = $1 AND atencion_id = $2`, [
    itemId,
    atencionId,
  ]);
}

// ---------------------------------------------------------------------
// LA RECETA, con su aviso de alergia
//
// El aviso NO es una excepción: el médico puede tener una razón para
// recetar igual (una alergia leve, una reacción que no fue alérgica).
// Lo que no puede pasar es que no se le diga. Así que esto devuelve los
// avisos y quien llama decide; la pantalla los muestra antes de
// confirmar, y el verificador comprueba que estén.
// ---------------------------------------------------------------------
export async function avisosAlRecetar(
  db: PoolClient,
  pacienteId: string,
  presentacionId: string
): Promise<Array<{ porque: string; severidad: string; detalle: string }>> {
  // EL GRUPO FARMACOLÓGICO NO ESTÁ EN EL PRODUCTO: está en el catálogo
  // de medicamentos (`medicamentos.clase`), al que el producto apunta
  // con `medicamento_id`. Un producto de inventario sin medicamento
  // ligado no tiene grupo, y entonces el aviso por grupo no puede
  // dispararse — eso es un dato que falta en el catálogo, no un criterio
  // distinto.
  const p = await db.query<{
    nombre: string;
    producto: string;
    principio_activo: string | null;
    medicamento_id: string | null;
    grupo: string | null;
  }>(
    `SELECT pr.nombre, p.nombre AS producto, p.principio_activo, p.medicamento_id,
            m.clase AS grupo
       FROM inv_presentaciones pr
       JOIN inv_productos p ON p.id = pr.producto_id
       LEFT JOIN medicamentos m ON m.id = p.medicamento_id
      WHERE pr.id = $1`,
    [presentacionId]
  );
  if (p.rows.length === 0) return [];
  const avisos = await avisosDeAlergia(db, pacienteId, {
    medicamentoId: p.rows[0].medicamento_id ?? undefined,
    nombre: p.rows[0].producto,
    principioActivo: p.rows[0].principio_activo ?? undefined,
    grupo: p.rows[0].grupo ?? undefined,
  });
  return avisos.map((a) => ({
    porque: a.porque,
    severidad: a.alergia.severidad,
    detalle: a.alergia.reaccion ?? a.alergia.nota ?? a.alergia.sustancia,
  }));
}

// ---------------------------------------------------------------------
// LA CUENTA EN VIVO
//
// El mismo cálculo que la caja: neto, descuento y total por ítem. El
// impuesto NO se calcula acá: lo pone `agregarCargo` con la tarifa del
// catálogo, y adelantarlo con una tarifa supuesta sería tener dos
// criterios de IVA. La pantalla dice que el IVA se suma al cobrar.
// ---------------------------------------------------------------------
export async function cuentaViva(
  db: PoolClient,
  atencionId: string
): Promise<{
  items: Array<{
    id: string;
    tipo: string;
    descripcion: string;
    cantidad: number;
    precio_unitario: number;
    descuento: number;
    total: number;
    cobrado: boolean;
    dispensado_aqui: boolean;
  }>;
  total: number;
  yaCobrado: number;
}> {
  const r = await db.query<{
    id: string;
    tipo: string;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    cargo_id: string | null;
    dispensado_aqui: boolean;
  }>(
    `SELECT id, tipo, descripcion, cantidad, precio_unitario, descuento, cargo_id,
            dispensado_aqui
       FROM exp_atencion_items WHERE atencion_id = $1 ORDER BY creado_en`,
    [atencionId]
  );

  const items = r.rows.map((i) => ({
    id: i.id,
    tipo: i.tipo,
    descripcion: i.descripcion,
    cantidad: Number(i.cantidad),
    precio_unitario: Number(i.precio_unitario),
    descuento: Number(i.descuento),
    total: Number(i.cantidad) * Number(i.precio_unitario) - Number(i.descuento),
    cobrado: i.cargo_id !== null,
    dispensado_aqui: i.dispensado_aqui,
  }));

  // Lo que el cliente compra afuera no entra en el total: no se lo
  // estamos vendiendo nosotros.
  const cobrables = items.filter((i) => i.dispensado_aqui);
  return {
    items,
    total: Math.round(cobrables.reduce((a, i) => a + i.total, 0) * 100) / 100,
    yaCobrado:
      Math.round(cobrables.filter((i) => i.cobrado).reduce((a, i) => a + i.total, 0) * 100) / 100,
  };
}

// ---------------------------------------------------------------------
// EL CIERRE
//
// Una sola operación coherente. El orden importa:
//
//   1. se toma el lock de la atención, para que dos pestañas abiertas no
//      cierren la misma atención dos veces;
//   2. si ya tiene cuenta, se termina acá: el cierre es idempotente y un
//      cargo no llega dos veces;
//   3. se abre o se reusa la cuenta del cliente;
//   4. cada ítem cobrable pasa por `agregarCargo`, que descarga el
//      inventario —con tipo `atencion` y vínculo al paciente— y escribe
//      el cargo. Si falta stock, `registrarMovimiento` falla y toda la
//      transacción se va atrás;
//   5. los insumos de cada servicio se descargan aparte: no se cobran,
//      pero se consumen;
//   6. los preventivos entran en `cuidados_preventivos`, que es lo que
//      el job diario lee para avisar;
//   7. el control recomendado se agenda por `crearCita`;
//   8. la cita pasa a completada y la atención queda firmada.
//
// La caja «recibe el aviso» por donde ya mira: la cuenta queda abierta y
// aparece en la pantalla de caja con su total. No hay una tabla de
// avisos nueva porque no hace falta otra cosa que una cuenta abierta.
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// EL RESUMEN DEL CIERRE — prompt 07c, seccion 6.
//
// Lo que VA A PASAR, antes de confirmar. No es un adorno: el cierre
// mueve plata y stock, agenda una cita y dispara recordatorios, y todo
// eso es irreversible desde la pantalla. Quien confirma tiene derecho a
// leer la lista antes.
//
// Se calcula con las MISMAS consultas que el cierre usa después. Si el
// resumen se armara por su cuenta, el dia que las dos cuentas se
// separen el resumen diria una cosa y el cierre haria otra, y nadie lo
// notaria hasta que la caja no cuadre.
// ---------------------------------------------------------------------

export interface ResumenDelCierre {
  cargos: Array<{ descripcion: string; cantidad: number; total: number }>;
  total: number;
  salidas: Array<{ descripcion: string; cantidad: number; lote: string | null }>;
  recordatorios: Array<{ que: string; cuando: string }>;
  control: { fecha: string; motivo: string | null } | null;
  receta: { lineas: number; dispensadas: number } | null;
  /**
   * Lo que impide cerrar. Vacio = se puede.
   *
   * ---------------------------------------------------------------
   * POR QUE DEJO DE SER UN `string[]` — 15/12
   * ---------------------------------------------------------------
   *
   * Caso real de Medicavet: Gabriela llena el Plan entero de la vacuna
   * de Toby, aprieta cerrar, y lee «Falta la evaluacion o la nota
   * medica: es lo que queda en el expediente». La frase es cierta y no
   * sirve: no dice DONDE escribirla, y en una pantalla con ocho
   * tarjetas eso es pedirle que adivine.
   *
   * Un impedimento que no se puede resolver desde donde se lee es media
   * respuesta. Ahora cada uno trae, cuando corresponde, el nombre de lo
   * que falta y el ancla del campo, para que la pantalla ofrezca un
   * enlace que lleve hasta ahi y deje el cursor adentro.
   *
   * `ancla` es el id del elemento en la pantalla. Vive en el servidor
   * porque es el servidor el que sabe QUE falta; el nombre del id lo
   * comparten los dos a traves de `ANCLAS_DE_LA_ATENCION`, que esta en
   * este mismo archivo para que renombrar el campo rompa la compilacion
   * en vez de romper el enlace en silencio.
   */
  impedimentos: Impedimento[];
  /**
   * LO QUE FALTA Y NO IMPIDE (17/12). Misma forma que el impedimento
   * --texto, dónde y ancla-- porque la pantalla ofrece el mismo enlace:
   * la diferencia es el color y la frase, no la información.
   */
  advertencias: Impedimento[];
}

export interface Impedimento {
  /** La frase que se lee. */
  texto: string;
  /** Donde esta lo que falta, en las palabras de la pantalla. */
  donde?: string;
  /** El id del campo al que lleva el enlace. */
  ancla?: string;
}

/**
 * LOS IDS DE LOS CAMPOS A LOS QUE UN IMPEDIMENTO PUEDE LLEVAR.
 *
 * Una sola lista para los dos lados: el servidor la usa para decir a
 * donde ir y la pantalla para ponerle el id al campo. Si manana alguien
 * renombra uno, el otro lado deja de compilar — que es exactamente lo
 * que no pasaba cuando el enlace era una cadena escrita a mano en cada
 * punta.
 */
export const ANCLAS_DE_LA_ATENCION = {
  evaluacion: "campo-evaluacion",
  notaMedica: "campo-nota-medica",
  examenPorSistemas: "tarjeta-examen-sistemas",
} as const;

export async function resumenDelCierre(
  db: PoolClient,
  atencionId: string,
  /**
   * QUIEN PREGUNTA. Sin esto el resumen no puede decir «esta atencion la
   * cierra un medico», que es el otro medio mensaje que faltaba: hoy una
   * persona no medica ve los mismos impedimentos clinicos que un medico
   * y se pone a llenar campos que igual no va a poder firmar.
   *
   * OPCIONAL a proposito: los verificadores y los scripts que leen el
   * resumen sin usuario detras siguen funcionando, y en ese caso no se
   * afirma nada sobre el rol.
   */
  quienPregunta?: { esMedico: boolean }
): Promise<ResumenDelCierre> {
  const a = await db.query<{
    estado: string;
    control_fecha: string | null;
    control_motivo: string | null;
    peso: string | null;
    nota_medica: string | null;
    evaluacion: string | null;
  }>(
    `SELECT estado, control_fecha::text AS control_fecha, control_motivo, peso,
            nota_medica, evaluacion
       FROM atenciones WHERE id = $1`,
    [atencionId]
  );
  if (a.rows.length === 0) throw new Error("Esa atención no existe.");

  const items = await db.query(
    `SELECT i.descripcion, i.cantidad, i.precio_unitario, i.descuento, i.tipo,
            i.presentacion_id, i.preventivo_tipo, i.preventivo_nombre,
            i.preventivo_proxima::text AS preventivo_proxima, i.dispensado_aqui,
            l.numero AS lote
       FROM exp_atencion_items i
       LEFT JOIN inv_lotes l ON l.id = i.lote_id
      WHERE i.atencion_id = $1 AND i.cargo_id IS NULL
      ORDER BY i.creado_en`,
    [atencionId]
  );

  const cargos: ResumenDelCierre["cargos"] = [];
  const salidas: ResumenDelCierre["salidas"] = [];
  const recordatorios: ResumenDelCierre["recordatorios"] = [];
  let total = 0;

  for (const x of items.rows as Record<string, unknown>[]) {
    const cantidad = Number(x.cantidad);
    const neto = cantidad * Number(x.precio_unitario) - Number(x.descuento ?? 0);
    // Lo que se compra afuera no se cobra ni sale del stock: la linea de
    // receta esta, pero no genera nada. Mostrarla entre los cargos seria
    // prometer un cobro que no va a pasar.
    if (x.dispensado_aqui === false) continue;
    cargos.push({ descripcion: x.descripcion as string, cantidad, total: neto });
    total += neto;
    if (x.presentacion_id) {
      salidas.push({
        descripcion: x.descripcion as string,
        cantidad,
        lote: (x.lote as string) ?? null,
      });
    }
    if (x.preventivo_tipo) {
      recordatorios.push({
        que: `${x.preventivo_tipo === "vacunacion" ? "Vacuna" : "Desparasitación"}: ${x.preventivo_nombre}`,
        cuando: (x.preventivo_proxima as string) ?? "sin fecha próxima",
      });
    }
  }

  const receta = await db.query<{ lineas: string; dispensadas: string }>(
    `SELECT count(*)::text AS lineas,
            count(*) FILTER (WHERE ri.dispensado_aqui)::text AS dispensadas
       FROM receta_items ri JOIN recetas r ON r.id = ri.receta_id
      WHERE r.atencion_id = $1`,
    [atencionId]
  );

  // DOS LISTAS, PORQUE SON DOS COSAS (17/12). Hasta hoy todo iba junto
  // bajo «impedimentos», y la de la evaluación era la que trabó a
  // Medicavet dos días. Ahora:
  //
  //   · IMPEDIMENTO es lo que de verdad no deja cerrar --la atención ya
  //     está cerrada, o quien mira no es médico y no puede firmar--;
  //   · ADVERTENCIA es lo que falta y cierra igual.
  //
  // La diferencia no es cosmética: decide si la pantalla pinta rojo de
  // «no se puede» o ámbar de «va a quedar así».
  const impedimentos: Impedimento[] = [];
  const advertencias: Impedimento[] = [];
  if (a.rows[0].estado !== "borrador") {
    impedimentos.push({ texto: "La atención ya está cerrada." });
  }
  // QUIEN NO ES MEDICO NO FIRMA, Y SE DICE PRIMERO. Va antes que los
  // impedimentos clinicos porque es el que cambia qué tiene sentido
  // hacer: llenar la Evaluación no le va a servir para cerrar.
  if (quienPregunta && !quienPregunta.esMedico) {
    impedimentos.push({
      texto: "Esta atención la cierra y firma un médico.",
      donde: "Puede dejar todo escrito y avisarle al médico tratante.",
    });
  }
  // LO MISMO QUE `cerrarAtencion` ANOTA COMO FALTANTE, dicho antes de
  // apretar. Ya no es una condición: es lo que va a quedar escrito en
  // `faltantes_al_cerrar` si se cierra así.
  if (!a.rows[0].nota_medica && !a.rows[0].evaluacion) {
    advertencias.push({
      texto: "Falta la evaluación: es lo que queda en el expediente, y cierra igual.",
      // EL NOMBRE DE LA TARJETA, TAL COMO DICE LA PANTALLA. Se llama
      // «Evaluación» y no «Diagnóstico»: el botón de agregar
      // diagnósticos está adentro de esa misma tarjeta, y mandar a una
      // tarjeta que no existe con ese nombre es volver a dejar a la
      // persona buscando.
      donde: "Escríbala en la tarjeta Evaluación, debajo de los diagnósticos.",
      ancla: ANCLAS_DE_LA_ATENCION.evaluacion,
    });
  }
  // Lo que el bloque B ya exigia, dicho ANTES de intentar cerrar en vez
  // de como un error despues del clic.
  const sistemasAnormalesSinDetalle = await db.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM exp_examen_sistemas
      WHERE atencion_id = $1 AND estado = 'anormal'
        AND (nota IS NULL OR btrim(nota) = '')`,
    [atencionId]
  );
  if (Number(sistemasAnormalesSinDetalle.rows[0].c) > 0) {
    advertencias.push({
      texto: `Hay ${sistemasAnormalesSinDetalle.rows[0].c} sistema(s) marcados anormales sin describir el hallazgo.`,
      donde: "Están en el examen por sistemas, marcados en rojo.",
      ancla: ANCLAS_DE_LA_ATENCION.examenPorSistemas,
    });
  }

  return {
    cargos,
    total: Math.round(total * 100) / 100,
    salidas,
    recordatorios,
    control: a.rows[0].control_fecha
      ? { fecha: a.rows[0].control_fecha, motivo: a.rows[0].control_motivo }
      : null,
    receta:
      Number(receta.rows[0].lineas) > 0
        ? { lineas: Number(receta.rows[0].lineas), dispensadas: Number(receta.rows[0].dispensadas) }
        : null,
    impedimentos,
    advertencias,
  };
}

// ---------------------------------------------------------------------
// LAS CONSULTAS QUE QUEDARON A MEDIO LLENAR — D-042, 17/12
// ---------------------------------------------------------------------
//
// Desde que el cierre dejó de trabar, lo que falta queda escrito en
// `faltantes_al_cerrar` y la atención marcada `cerrada_incompleta`. Eso
// sirve si alguien lo puede LEER: una marca en una columna que ninguna
// pantalla muestra es lo mismo que no tenerla.
//
// Importa sobre todo por los controlados: un asiento del libro sin lote
// se tiene que completar ANTES del arqueo, no descubrirse en una
// inspección.
// ---------------------------------------------------------------------

export interface AtencionIncompleta {
  id: string;
  numero: number | null;
  pacienteId: string;
  paciente: string;
  propietario: string | null;
  medico: string | null;
  cerradaEn: string;
  faltantes: string[];
  /** La que tiene un controlado sin datos va primero: es la que apura. */
  tocaElLibro: boolean;
}

export async function atencionesIncompletas(
  db: PoolClient,
  opciones: { desde?: string | null; soloControlados?: boolean } = {}
): Promise<AtencionIncompleta[]> {
  const valores: unknown[] = [];
  let filtroFecha = "";
  if (opciones.desde) {
    valores.push(opciones.desde);
    filtroFecha = ` AND a.cerrada_en >= $${valores.length}::timestamptz`;
  }
  const r = await db.query<{
    id: string;
    numero: number | null;
    paciente_id: string;
    paciente: string;
    propietario: string | null;
    medico: string | null;
    cerrada_en: Date;
    faltantes: string[];
  }>(
    `SELECT a.id, p.numero_expediente AS numero, a.paciente_id, p.nombre AS paciente,
            pr.nombre AS propietario, pe.nombre AS medico,
            a.cerrada_en, a.faltantes_al_cerrar AS faltantes
       FROM atenciones a
       JOIN pacientes p ON p.id = a.paciente_id
       LEFT JOIN propietarios pr ON pr.id = p.propietario_id
       LEFT JOIN personas pe ON pe.id = a.medico_id
      WHERE a.cerrada_incompleta${filtroFecha}
      ORDER BY a.cerrada_en DESC
      LIMIT 500`,
    valores
  );
  const filas = r.rows.map((x) => ({
    id: x.id,
    numero: x.numero,
    pacienteId: x.paciente_id,
    paciente: x.paciente,
    propietario: x.propietario,
    medico: x.medico,
    cerradaEn: x.cerrada_en.toISOString(),
    faltantes: x.faltantes,
    // EL CRITERIO SALE DEL TEXTO QUE SE GUARDÓ, no de una segunda
    // consulta al libro: lo que se escribió al cerrar es lo que había en
    // ese momento, y es lo que hay que revisar.
    tocaElLibro: x.faltantes.some((t) => t.includes("controlado")),
  }));
  return opciones.soloControlados ? filas.filter((x) => x.tocaElLibro) : filas;
}

export interface ResultadoCierre {
  cuentaId: string;
  cuentaNumero: number;
  cargos: number;
  total: number;
  movimientos: number;
  preventivos: number;
  controlCitaId: string | null;
  yaEstabaCerrada: boolean;
  /**
   * Cuántos cargos VIVOS tiene la cuenta, y cuánto falta cobrar.
   *
   * `cargos` cuenta lo que ESTE cierre creó, y para una atención que ya
   * estaba cerrada eso es cero —correcto, no creó nada—. El problema
   * era que la pantalla decidía con ese número: con cero decía «no
   * había nada que cobrar» y no ofrecía ir a caja, aunque la cuenta
   * tuviera ₡59 500 esperando. Son dos preguntas distintas y ahora son
   * dos campos.
   */
  cargosEnLaCuenta: number;
  totalPendiente: number;
  /** La receta de la atencion, firmada con ella (prompt 07c). */
  recetaFirmada: boolean;
  recetaLineas: number;
  /**
   * QUÉ QUEDÓ SIN LLENAR, y no impidió cerrar (17/12).
   *
   * Vacío quiere decir completa. Con algo adentro, la atención queda
   * marcada `cerrada_incompleta` y esto es lo que la pantalla muestra:
   * «Se cerró sin evaluación», con esas palabras.
   */
  faltantes: string[];
}

export async function cerrarAtencion(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  datos: {
    personaId: string;
    sesionId?: string;
    bodegaId?: string;
    /** Para cobrar en la cuenta que el cliente ya tiene abierta. */
    cuentaId?: string;
  }
): Promise<ResultadoCierre> {
  // Un cierre por atención, incluso con dos pestañas abiertas. El lock
  // se suelta al terminar la transacción.
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `atención:${atencionId}`,
  ]);

  const a = await db.query<{
    id: string;
    estado: string;
    cita_id: string;
    paciente_id: string;
    medico_id: string;
    cuenta_id: string | null;
    control_fecha: string | null;
    control_motivo: string | null;
    control_cita_id: string | null;
    nota_medica: string | null;
    evaluacion: string | null;
  }>(
    `SELECT id, estado, cita_id, paciente_id, medico_id, cuenta_id, control_fecha,
            control_motivo, control_cita_id, nota_medica, evaluacion
       FROM atenciones WHERE id = $1`,
    [atencionId]
  );
  if (a.rows.length === 0) throw new Error(`No existe la atención ${atencionId}.`);
  const atencion = a.rows[0];

  // LA RECETA TRANSCRITA TIENE QUE ESTAR CONFIRMADA — prompt 18, §4.
  //
  // Va ANTES de cualquier escritura del cierre, y es a propósito: si
  // estuviera después, la atención quedaría a medio cerrar —con cargos
  // ya creados— por una línea de receta sin firma. Acá todavía no se
  // escribió nada.
  //
  // YA NO BLOQUEA (17/12): QUEDA ESCRITO. Hasta hoy esto era una de las
  // tres reglas que impedían cerrar, y la experiencia de Medicavet fue
  // clara: una validación que frena a una médica con el paciente
  // adelante hace más daño que el riesgo que previene. La línea sin
  // confirmar sigue siendo un problema --nadie firmó esa receta-- y por
  // eso la atención queda marcada como incompleta con el detalle; lo que
  // cambia es que el cierre ocurre igual.
  const faltantes: string[] = [];
  if (atencion.estado !== "cerrada") {
    // Importado acá adentro y no arriba: `receta.ts` ya importa de este
    // módulo (`agregarItem`), así que un import estático cerraría el
    // ciclo. Es el mismo patrón que `firmarRecetaDeAtencion`, más abajo.
    const { lineasSinConfirmar } = await import("./receta");
    const sinConfirmar = await lineasSinConfirmar(db, atencionId);
    if (sinConfirmar.length > 0) {
      const detalle = sinConfirmar
        .map((l) => `${l.nombre} (transcrita por ${l.transcritaPorNombre ?? "alguien más"})`)
        .join("; ");
      faltantes.push(
        `Se cerró con ${sinConfirmar.length} línea(s) de receta transcrita(s) sin confirmar: ${detalle}.`
      );
    }
  }

  // EL CONTROLADO SIN DOSIS O SIN LOTE TAMPOCO TRABA (17/12), y esta es
  // la que más cuesta dejar ir: un asiento del libro sin lote no se puede
  // arquear contra el armario, y el libro es el documento que la
  // autoridad mira. Se deja ir igual, por la misma razón que las otras
  // dos, y se compensa donde corresponde: la atención queda marcada
  // incompleta con el nombre del medicamento y lo que le falta, así la
  // clínica lo completa antes del arqueo en vez de descubrirlo en una
  // inspección.
  if (atencion.estado !== "cerrada") {
    const sinDatos = await db.query<{ nombre: string; falta: string }>(
      `SELECT p.nombre,
              CASE
                WHEN ri.dosis_total IS NULL AND ri.dosis_cantidad IS NULL THEN 'la dosis'
                ELSE 'el lote o el frasco'
              END AS falta
         FROM receta_items ri
         JOIN recetas r ON r.id = ri.receta_id
         JOIN inv_presentaciones pr ON pr.id = ri.presentacion_id
         JOIN inv_productos p ON p.id = pr.producto_id
        WHERE r.atencion_id = $1
          AND p.sustancia_controlada_id IS NOT NULL
          AND (
            (ri.dosis_total IS NULL AND ri.dosis_cantidad IS NULL)
            /* Lo administrado en la clínica tiene que haber dejado su
               asiento con lote: si no hay asiento, nadie registró de
               qué frasco salió. */
            OR (ri.dispensado_aqui AND NOT EXISTS (
                  SELECT 1 FROM ctl_libro l
                   WHERE l.atencion_id = r.atencion_id
                     AND l.producto_id = p.id
                     AND l.lote_id IS NOT NULL))
          )`,
      [atencionId]
    );
    if (sinDatos.rows.length > 0) {
      const detalle = sinDatos.rows.map((r) => `${r.nombre} (falta ${r.falta})`).join("; ");
      faltantes.push(
        `Se cerró con ${sinDatos.rows.length} medicamento(s) controlado(s) sin los datos que ` +
          `exige el libro: ${detalle}.`
      );
    }
  }

  if (atencion.cuenta_id) {
    const yaCuenta = await db.query<{ numero: number }>(
      `SELECT numero FROM vta_cuentas WHERE id = $1`,
      [atencion.cuenta_id]
    );
    const total = await cuentaViva(db, atencionId);
    // LO QUE FALTA COBRAR, leído de la cuenta y no de los ítems: es lo
    // que decide si hay que mandar a alguien a caja. `cuentaViva.total`
    // es la suma de los ítems de la atención; la cuenta puede tener
    // además cargos de mostrador del mismo cliente, y puede tener
    // anulados que no cuentan.
    const enLaCuenta = await db.query<{ cuantos: string; pendiente: string }>(
      `SELECT count(*) AS cuantos,
              COALESCE(sum(g.cantidad * g.precio_unitario - COALESCE(g.descuento, 0)), 0) AS pendiente
         FROM vta_cargos g
        WHERE g.cuenta_id = $1 AND g.anulado_en IS NULL`,
      [atencion.cuenta_id]
    );
    return {
      cuentaId: atencion.cuenta_id,
      cuentaNumero: yaCuenta.rows[0]?.numero ?? 0,
      cargos: 0,
      total: total.yaCobrado,
      cargosEnLaCuenta: Number(enLaCuenta.rows[0].cuantos),
      totalPendiente: Number(enLaCuenta.rows[0].pendiente),
      movimientos: 0,
      preventivos: 0,
      controlCitaId: atencion.control_cita_id,
      yaEstabaCerrada: true,
      recetaFirmada: false,
      recetaLineas: 0,
      // LA QUE YA ESTABA CERRADA NO SE VUELVE A EVALUAR: lo que le faltó
      // quedó escrito en su momento, y recalcularlo ahora diría lo que
      // falta HOY, que no es lo mismo.
      faltantes: [],
    };
  }

  // ESTA ES LA QUE TRABÓ A MEDICAVET DOS DÍAS (17/12). La atención de
  // Neron tenía cuatro líneas de anamnesis, el peso del día y la
  // evaluación vacía, y el cierre devolvía este error y no escribía
  // nada: ni cuenta, ni preventivos, ni recordatorios. El expediente
  // quedaba abierto y el cliente esperando en el mostrador.
  //
  // Ahora se cierra y se dice qué faltó. Que el expediente quede con una
  // visita sin evaluación es un problema; que la clínica no pueda cerrar
  // la consulta es uno más grande.
  if (!atencion.nota_medica && !atencion.evaluacion) {
    faltantes.push("Se cerró sin evaluación: no quedó escrito qué se concluyó de la consulta.");
  }

  // Y LO MISMO CON EL EXAMEN Y EL DIAGNÓSTICO, que nunca trabaron pero
  // tampoco quedaban anotados. Si se va a revisar después, que se revise
  // todo junto y no solo lo que un día fue un error.
  const pendientesDelExamen = await db.query<{ anormales_sin_nota: string; sin_evaluar: string }>(
    `SELECT count(*) FILTER (WHERE estado = 'anormal'
                               AND (nota IS NULL OR btrim(nota) = ''))::text AS anormales_sin_nota,
            count(*) FILTER (WHERE estado = 'no_evaluado')::text AS sin_evaluar
       FROM exp_examen_sistemas WHERE atencion_id = $1`,
    [atencionId]
  );
  const anormalesSinNota = Number(pendientesDelExamen.rows[0].anormales_sin_nota);
  if (anormalesSinNota > 0) {
    faltantes.push(
      `Se cerró con ${anormalesSinNota} sistema(s) marcados anormales sin describir el hallazgo.`
    );
  }
  const diag = await db.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM exp_diagnosticos WHERE atencion_id = $1`,
    [atencionId]
  );
  if (Number(diag.rows[0].c) === 0) {
    faltantes.push("Se cerró sin diagnóstico.");
  }

  const paciente = await db.query<{ propietario_id: string }>(
    `SELECT propietario_id FROM pacientes WHERE id = $1`,
    [atencion.paciente_id]
  );

  const items = await db.query<{
    id: string;
    tipo: string;
    servicio_id: string | null;
    presentacion_id: string | null;
    lote_id: string | null;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    lista_precio_id: string | null;
    dispensado_aqui: boolean;
    preventivo_tipo: string | null;
    preventivo_nombre: string | null;
    preventivo_subtipo: string | null;
    preventivo_proxima: string | null;
    realizado_por: string | null;
    paquete_id: string | null;
    paquete_componente_id: string | null;
  }>(
    `SELECT id, tipo, servicio_id, presentacion_id, lote_id, descripcion, cantidad,
            precio_unitario, descuento, lista_precio_id, dispensado_aqui, preventivo_tipo,
            preventivo_nombre, preventivo_subtipo, preventivo_proxima,
            -- LO QUE EL MÉDICO DECIDIÓ SOBRE EL PAQUETE (15b §A3). La
            -- decisión se toma en la atención y el consumo pasa acá,
            -- cuando el cargo ya existe. Ver «paquetesEnAtencion.ts».
            paquete_id, paquete_componente_id,
            -- QUIÉN LO HIZO (prompt 08b, A5). El ítem ya lo tenía desde
            -- la migración 105 y el cargo no: el honorario del prompt 11
            -- se liquida sobre el cargo, así que el dato tiene que
            -- cruzar la frontera entre el expediente y la caja.
            realizado_por
       FROM exp_atencion_items
      WHERE atencion_id = $1 AND cargo_id IS NULL
      ORDER BY creado_en`,
    [atencionId]
  );

  // La cuenta: la que el cliente ya tiene abierta, o una nueva.
  let cuentaId = datos.cuentaId;
  let cuentaNumero = 0;
  if (!cuentaId) {
    const cuenta = await abrirCuenta(db, tenantId, {
      propietarioId: paciente.rows[0]?.propietario_id,
      sesionId: datos.sesionId,
    });
    cuentaId = cuenta.id;
    cuentaNumero = cuenta.numero;
  } else {
    const n = await db.query<{ numero: number }>(`SELECT numero FROM vta_cuentas WHERE id = $1`, [
      cuentaId,
    ]);
    cuentaNumero = n.rows[0]?.numero ?? 0;
  }

  let cargos = 0;
  let total = 0;
  let movimientos = 0;

  for (const item of items.rows) {
    if (!item.dispensado_aqui) continue;

    const cargo = await agregarCargo(db, tenantId, {
      cuentaId,
      origen: "atencion",
      origenId: atencionId,
      atencionId,
      servicioId: item.servicio_id ?? undefined,
      presentacionId: item.presentacion_id ?? undefined,
      loteId: item.lote_id ?? undefined,
      descripcion: item.descripcion,
      pacienteId: atencion.paciente_id,
      cantidad: Number(item.cantidad),
      // El precio congelado del ítem gana: es el que el médico vio y el
      // que el cliente escuchó. Volver a consultar el catálogo acá
      // podría cobrar otro número.
      precioUnitario: Number(item.precio_unitario),
      descuento: Number(item.descuento) > 0 ? Number(item.descuento) : undefined,
      descuentoCodigo: Number(item.descuento) > 0 ? "01" : undefined,
      descuentoNaturaleza:
        Number(item.descuento) > 0 ? "Descuento aplicado en la atención" : undefined,
      listaPrecioId: item.lista_precio_id,
      personaId: datos.personaId,
      bodegaId: datos.bodegaId,
      // El del ítem, y si no, el médico de la atención. NO quien cierra:
      // la atención la puede cerrar la recepción y el servicio lo hizo
      // el médico.
      realizadoPor: item.realizado_por ?? atencion.medico_id ?? undefined,
    });

    await db.query(
      `UPDATE exp_atencion_items SET cargo_id = $1, movimiento_id = $2 WHERE id = $3`,
      [cargo.id, cargo.movimientoId ?? null, item.id]
    );
    cargos += 1;
    total += cargo.total;
    if (cargo.movimientoId) movimientos += 1;

    // EL CONSUMO DEL PAQUETE (15b §A3), si el médico lo marcó.
    //
    // VA DESPUÉS DEL CARGO Y EN LA MISMA TRANSACCIÓN: `consumir` baja el
    // cargo a ₡0 y descuenta la sesión, y las dos cosas pasan juntas o
    // no pasan. Si el paquete venció entre que el médico lo marcó y el
    // cierre, `consumir` lo rechaza y el cierre entero falla —que es lo
    // correcto: mejor que el médico se entere ahora que el cliente
    // pague de nuevo algo que creía cubierto—.
    //
    // El `import` es dinámico porque `consumoPaquetes` importa de la
    // caja y la caja de acá: es el mismo patrón que la receta.
    if (item.paquete_id && item.paquete_componente_id) {
      const { consumir } = await import("../fidelizacion/consumoPaquetes");
      await consumir(db, tenantId, datos.personaId, {
        paqueteId: item.paquete_id,
        componenteId: item.paquete_componente_id,
        cargoId: cargo.id,
        pacienteId: atencion.paciente_id,
        atencionId,
        cantidad: Number(item.cantidad),
        servicioId: item.servicio_id ?? null,
        presentacionId: item.presentacion_id ?? null,
      });
      // LA RESERVA DE LA CITA SE CONSUME ACA (revision de la tarde del
      // 2026-11-30, §5).
      //
      // `consumir` sube `usado`; esto baja `reservado`. Las dos cosas
      // hacen falta y en este orden: si la reserva quedara viva, la
      // sesion seguiria contandose como comprometida DESPUES de usarse y
      // el saldo mostraria una menos de las que hay.
      //
      // No pasa nada si la cita no tenia reserva —la mayoria no la
      // tiene—: la funcion devuelve false y sigue.
      if (atencion.cita_id) {
        const { consumirReservaDeCita } = await import("../fidelizacion/reservaDeSesion");
        await consumirReservaDeCita(db, atencion.cita_id);
      }
    }

    // LOS INSUMOS DEL SERVICIO: se consumen y no se cobran aparte —su
    // costo está en el precio del servicio—, pero el stock tiene que
    // bajar. Es el «incluida la receta de insumos de cada servicio» del
    // prompt.
    // LA POLÍTICA DECIDE (revisión del 2026-11-30, §4). Hasta hoy la
    // descarga era incondicional: para una clínica que no cargó sus
    // insumos, eso era un movimiento de stock que nadie pidió y que le
    // dejaba existencias negativas. Por omisión sigue encendida —es lo
    // que el sistema hacía—, así que nada cambia para quien ya la usa.
    if (item.servicio_id && (await politicaBooleana(db, tenantId, "inventario.descargar_insumos_servicio"))) {
      movimientos += await descargarInsumos(db, tenantId, {
        servicioId: item.servicio_id,
        veces: Number(item.cantidad),
        atencionId,
        pacienteId: atencion.paciente_id,
        personaId: datos.personaId,
        bodegaId: datos.bodegaId,
      });
    }
  }

  // LOS PREVENTIVOS. Van a `cuidados_preventivos` porque es la tabla que
  // el job diario mira para avisar: si se guardaran en otro lado, el
  // aviso no saldría nunca.
  //
  // SE LEEN APARTE, Y ESE ES EL DEFECTO QUE ESTO CIERRA (2026-11-27,
  // caso Kira). Antes este bucle recorría `items.rows`, que trae los
  // ítems `WHERE cargo_id IS NULL` —los que falta cobrar—. En un cierre
  // que ya pasó una vez, o en un ítem que ya tenía su cargo, la lista
  // llega vacía: la vacuna se cobraba, el stock bajaba, y el registro
  // preventivo NO SE CREABA. Sin él no hay fila en la pestaña Vacunas y
  // el aviso de la próxima dosis no sale nunca. Contado en la base: de
  // 8 ítems preventivos, 4 estaban sin su registro.
  //
  // Son dos preguntas distintas y por eso son dos consultas: «qué falta
  // cobrar» y «qué se aplicó». El `NOT EXISTS` las hace idempotentes:
  // cerrar dos veces no duplica la vacuna.
  const preventivosPendientes = await db.query<{
    id: string;
    cantidad: string;
    lote_id: string | null;
    preventivo_tipo: string | null;
    preventivo_nombre: string | null;
    preventivo_subtipo: string | null;
    preventivo_proxima: string | null;
  }>(
    `SELECT i.id, i.cantidad, i.lote_id, i.preventivo_tipo, i.preventivo_nombre,
            i.preventivo_subtipo, i.preventivo_proxima::text AS preventivo_proxima
       FROM exp_atencion_items i
      WHERE i.atencion_id = $1
        AND i.preventivo_tipo IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM cuidados_preventivos cp
           WHERE cp.atencion_id = i.atencion_id
             AND cp.tipo = i.preventivo_tipo
             AND COALESCE(cp.vacuna, cp.producto_desparasitacion) IS NOT DISTINCT FROM i.preventivo_nombre
        )
      ORDER BY i.creado_en`,
    [atencionId]
  );

  let preventivos = 0;
  const idsPreventivos = new Map<string, string>();
  for (const item of preventivosPendientes.rows) {
    if (!item.preventivo_tipo) continue;
    const lote = item.lote_id
      ? await db.query<{ numero: string }>(`SELECT numero FROM inv_lotes WHERE id = $1`, [
          item.lote_id,
        ])
      : { rows: [] as Array<{ numero: string }> };
    // EL ID VUELVE, y no es cosmético: el evento de la línea de tiempo
    // se registra contra ESTA fila (ver más abajo). Antes se registraba
    // contra `exp_atencion_items`, y como la línea de tiempo lee el
    // lote y el subtipo con `cuidados_preventivos.id = origen_id`, la
    // vacuna aplicada en la consulta aparecía sin su lote.
    const preventivoInsertado = await db.query<{ id: string }>(
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
          registrado_por, vacuna, lote, subtipo_desparasitacion, producto_desparasitacion,
          atencion_id)
       VALUES ($1,$2,$3,CURRENT_DATE,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        tenantId,
        atencion.paciente_id,
        item.preventivo_tipo,
        item.preventivo_proxima,
        datos.personaId,
        item.preventivo_tipo === "vacunacion" ? item.preventivo_nombre : null,
        lote.rows[0]?.numero ?? null,
        item.preventivo_tipo === "desparasitacion" ? item.preventivo_subtipo ?? "interna" : null,
        item.preventivo_tipo === "desparasitacion" ? item.preventivo_nombre : null,
        atencionId,
      ]
    );
    idsPreventivos.set(item.id as string, preventivoInsertado.rows[0].id);
    preventivos += 1;
  }

  // EL CONTROL. Una cita programada, por `crearCita`: de ahí sale el
  // recordatorio al cliente sin inventar un tipo de aviso nuevo.
  let controlCitaId = atencion.control_cita_id;
  if (atencion.control_fecha && !controlCitaId) {
    const cita = await crearCita(
      db,
      tenantId,
      {
        pacienteId: atencion.paciente_id,
        medicoId: atencion.medico_id,
        fecha: comoFecha(atencion.control_fecha),
        horaInicio: "09:00",
        duracionMinutos: 20,
        motivoConsulta: atencion.control_motivo ?? "Control",
      },
      // CERRAR LA ATENCIÓN NO PUEDE FALLAR POR EL HORARIO. El médico
      // eligió la fecha del control; si cae en un feriado o un sábado
      // cerrado, la cita se crea igual y se ve en la agenda para
      // moverla. Lo contrario —abortar el cierre— dejaría la atención a
      // medio firmar por una fecha de control, que es el menos
      // importante de los datos que se están guardando.
      { omitirDisponibilidad: true }
    );
    controlCitaId = cita.cita.id as string;
  }

  // LA CITA Y LA FIRMA. El estado de la cita se mueve con la misma
  // máquina de estados de la agenda: completar una cita cancelada sigue
  // sin poder pasar.
  const cita = await db.query<{ estado: string }>(`SELECT estado FROM citas WHERE id = $1`, [
    atencion.cita_id,
  ]);
  if (cita.rows[0]?.estado !== "completada") {
    // POR EL PUNTO ÚNICO: la validación de la transición y el evento del
    // CRM los pone él. El mensaje de error se traduce acá porque el de
    // la agenda habla de estados y el médico está cerrando una atención.
    try {
      await cambiarEstadoDeCita(db, tenantId, atencion.cita_id, "completada");
    } catch (err) {
      if (err instanceof TransicionInvalida) {
        throw new Error(
          `La cita está en estado '${cita.rows[0]?.estado}' y desde ahí no se puede completar. ` +
            `Revisá el estado de la cita en la agenda.`
        );
      }
      throw err;
    }
  }

  // LA FIRMA la pone el punto único del bloque A: es el que exige que
  // quien firma sea médico. Acá solo se agrega lo que este bloque sabe
  // —la cuenta y la cita del control—.
  await cerrarYFirmarAtencion(db, atencionId, datos.personaId);
  await db.query(
    `UPDATE atenciones
        SET cuenta_id = $1, control_cita_id = $2,
            /* LO QUE FALTÓ, ESCRITO EN LA MISMA TRANSACCIÓN QUE EL CIERRE
               (17/12). En otra transacción podría quedar una atención
               cerrada y sin marcar si algo se cae en el medio, y la
               revisión posterior la daría por completa. */
            cerrada_incompleta = $4,
            faltantes_al_cerrar = $5,
            actualizado_en = now()
      WHERE id = $3`,
    [cuentaId, controlCitaId, atencionId, faltantes.length > 0, faltantes]
  );

  // CRM (prompt 03): los eventos de la visita, en la MISMA transaccion
  // que el cierre. El de la cita completada lo registra la agenda
  // cuando el cambio de estado pasa por su ruta; acá se registra porque
  // este cierre mueve la cita por su cuenta.
  await registrarInteraccion(db, {
    tenantId,
    tipo: "atencion_cerrada",
    pacienteId: atencion.paciente_id,
    origenTabla: "atenciones",
    origenId: atencionId,
    personaId: datos.personaId,
    resumen: (atencion.evaluacion ?? atencion.nota_medica ?? "").slice(0, 120) || null,
  });
  await registrarInteraccion(db, {
    tenantId,
    tipo: "cita_completada",
    pacienteId: atencion.paciente_id,
    origenTabla: "citas",
    origenId: atencion.cita_id,
    personaId: datos.personaId,
  });
  for (const item of items.rows) {
    if (!item.preventivo_tipo) continue;
    await registrarInteraccion(db, {
      tenantId,
      tipo: item.preventivo_tipo === "vacunacion" ? "vacuna_aplicada" : "desparasitacion",
      pacienteId: atencion.paciente_id,
      // CONTRA `cuidados_preventivos`, que es donde están el lote y el
      // subtipo que la línea de tiempo muestra. Los eventos viejos
      // apuntan a `exp_atencion_items` y se quedan como están: son
      // historia y reescribirlos no agrega nada.
      origenTabla: "cuidados_preventivos",
      origenId: idsPreventivos.get(item.id as string) ?? null,
      personaId: datos.personaId,
      resumen: item.preventivo_nombre,
    });
  }

  // LA RECETA SE FIRMA CON LA ATENCION (prompt 07c). Va DESPUES de
  // `cerrarYFirmarAtencion` y en la misma transaccion: si el cierre
  // falla, la receta no queda firmada sola.
  const { firmarRecetaDeAtencion } = await import("./receta");
  const receta = await firmarRecetaDeAtencion(db, atencionId, datos.personaId);

  // -------------------------------------------------------------------
  // LO QUE LA APP DEL CLIENTE NECESITA DE ESTE CIERRE (fase 2).
  //
  // Tres cosas, y ninguna manda nada ni habla con nadie afuera:
  //
  //   1. la FILA VACIA del informe de la visita, para que aparezca en el
  //      panel «Para la app del cliente» como pendiente de escribir. El
  //      borrador con IA NO se genera aca: una llamada al modelo de
  //      treinta segundos adentro de esta transaccion es exactamente la
  //      alerta de `idle in transaction` que ya costo un rediseño;
  //   2. el SEGUIMIENTO, si la clinica lo configuro para este tipo de
  //      atencion. Solo se programa; el aviso lo manda el job el dia que
  //      toca;
  //   3. los HORARIOS propuestos de la receta, a partir de la frecuencia
  //      de cada linea.
  //
  // SOLO SI EL MODULO ESTA ENCENDIDO. Una clinica sin la app no tiene
  // por que acumular filas de algo que nadie va a mirar.
  //
  // BEST-EFFORT, igual que el resto de lo accesorio del cierre: si algo
  // de esto falla, el cierre de la atencion no se cae. Lo que se pierde
  // es una fila que se puede volver a crear; lo que no se puede perder
  // es el cierre.
  try {
    const { moduloHabilitado } = await import("../tenantModulos");
    if (await moduloHabilitado(db, tenantId, "app_cliente")) {
      const { asegurarInforme } = await import("../appCliente/informe");
      const { programarSeguimiento } = await import("../appCliente/seguimiento");
      const { proponerHorarios } = await import("../appCliente/dosis");
      await asegurarInforme(db, tenantId, atencionId);
      await programarSeguimiento(db, tenantId, atencionId);
      if (receta.firmada) {
        // LA RECETA SE BUSCA POR LA ATENCION y no se recibe de
        // `firmarRecetaDeAtencion`. Ampliar lo que esa funcion devuelve
        // habria sido mas corto y toca un archivo que otra rama esta
        // editando al mismo tiempo (la validacion de recetas con IA):
        // una consulta de una linea cuesta menos que una union peleada.
        const rec = await db.query<{ id: string }>(
          `SELECT id FROM recetas WHERE atencion_id = $1 AND estado = 'emitida'
            ORDER BY creado_en LIMIT 1`,
          [atencionId]
        );
        if (rec.rows[0]) await proponerHorarios(db, tenantId, rec.rows[0].id);
      }
    }
  } catch (err) {
    console.error(
      "[app-cliente] no se pudo preparar el informe/seguimiento/horarios al cerrar la atencion",
      err
    );
  }

  return {
    cuentaId,
    cuentaNumero,
    cargos,
    total: Math.round(total * 100) / 100,
    // En el cierre normal, lo que acaba de entrar a la cuenta ES lo
    // pendiente: nadie cobró todavía.
    cargosEnLaCuenta: cargos,
    totalPendiente: Math.round(total * 100) / 100,
    movimientos,
    preventivos,
    controlCitaId,
    yaEstabaCerrada: false,
    recetaFirmada: receta.firmada,
    recetaLineas: receta.lineas,
    faltantes,
  };
}

// ---------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------

async function descargarInsumos(
  db: PoolClient,
  tenantId: string,
  datos: {
    servicioId: string;
    veces: number;
    atencionId: string;
    pacienteId: string;
    personaId: string;
    bodegaId?: string;
  }
): Promise<number> {
  const insumos = await db.query<{ presentacion_id: string; cantidad: string; producto_id: string }>(
    `SELECT si.presentacion_id, si.cantidad, pr.producto_id
       FROM inv_servicio_insumos si
       JOIN inv_presentaciones pr ON pr.id = si.presentacion_id
      WHERE si.servicio_id = $1`,
    [datos.servicioId]
  );
  if (insumos.rows.length === 0) return 0;

  const bodegaId = datos.bodegaId ?? (await bodegaPorDefecto(db));
  let hechos = 0;
  for (const insumo of insumos.rows) {
    const movs = await registrarMovimiento(db, tenantId, {
      tipo: "atencion",
      productoId: insumo.producto_id,
      bodegaId,
      presentacionId: insumo.presentacion_id,
      cantidadPresentacion: Number(insumo.cantidad) * datos.veces,
      pacienteId: datos.pacienteId,
      atencionId: datos.atencionId,
      personaId: datos.personaId,
      motivoDetalle: "Insumo consumido en la atención",
    });
    hechos += movs.length;
  }
  return hechos;
}

/**
 * Una columna DATE vuelve de node-postgres como `Date`, y
 * `String(date).slice(0, 10)` da "Fri Dec 11": Postgres lo rechaza.
 * Ya pasó antes con una comparación de fechas en las notificaciones, así
 * que acá va una sola función en vez de un `slice` repetido.
 */
function comoFecha(valor: unknown): string {
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
}

async function bodegaPorDefecto(db: PoolClient): Promise<string> {
  const b = await db.query<{ id: string }>(
    `SELECT id FROM inv_bodegas WHERE es_default AND activo LIMIT 1`
  );
  if (b.rows.length === 0) {
    throw new Error("No hay bodega por defecto de la que descontar los insumos.");
  }
  return b.rows[0].id;
}

async function exigirEnBorrador(
  db: PoolClient,
  atencionId: string
): Promise<{ id: string; paciente_id: string; estado: string }> {
  const r = await db.query<{ id: string; paciente_id: string; estado: string }>(
    `SELECT id, paciente_id, estado FROM atenciones WHERE id = $1`,
    [atencionId]
  );
  if (r.rows.length === 0) throw new Error(`No existe la atención ${atencionId}.`);
  if (r.rows[0].estado !== "borrador") {
    throw new Error(
      `La atención está en estado ${r.rows[0].estado} y lo que ya se firmó no se edita: ` +
        `la corrección es una adenda.`
    );
  }
  return r.rows[0];
}

/**
 * La atención EN CURSO de un paciente, si hay alguna.
 *
 * Es lo primero que la pantalla necesita saber al abrir el expediente:
 * si el paciente ya tiene una consulta empezada, el médico sigue en esa
 * y no abre una segunda. Dos atenciones en borrador del mismo paciente
 * serían dos mitades de la misma visita.
 */
export async function atencionEnCurso(
  db: PoolClient,
  pacienteId: string
): Promise<string | null> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM atenciones
      WHERE paciente_id = $1 AND estado = 'borrador'
      ORDER BY creado_en DESC LIMIT 1`,
    [pacienteId]
  );
  return r.rows[0]?.id ?? null;
}

// ---------------------------------------------------------------------
// LECTURA: la atención completa, para la pantalla
// ---------------------------------------------------------------------
export async function atencionCompleta(
  db: PoolClient,
  atencionId: string
): Promise<Record<string, unknown>> {
  const a = await db.query(
    `SELECT a.*, c.fecha AS cita_fecha, c.hora_inicio, c.estado AS cita_estado,
            p.nombre AS paciente_nombre, p.especie, p.propietario_id,
            m.nombre AS medico_nombre, cu.numero AS cuenta_numero
       FROM atenciones a
       -- LEFT JOIN: UNA ATENCIÓN IMPORTADA NO TIENE CITA (21b).
       -- Una consulta de 2022 ocurrió, pero no fue una cita de esta
       -- agenda. Con el JOIN de antes, el historial entero
       -- desaparecía de esta consulta sin que nada fallara.
       LEFT JOIN citas c ON c.id = a.cita_id
       JOIN pacientes p ON p.id = a.paciente_id
       LEFT JOIN personas m ON m.id = a.medico_id
       LEFT JOIN vta_cuentas cu ON cu.id = a.cuenta_id
      WHERE a.id = $1`,
    [atencionId]
  );
  if (a.rows.length === 0) throw new Error(`No existe la atención ${atencionId}.`);

  // LAS QUE YA ESTÁN ABIERTAS TAMBIÉN (17/12). Acá y no en una migración
  // de datos: una atención en borrador puede haberse abierto ayer con un
  // tipo sin plantilla --la de Neron, sin ir más lejos-- y lo que la
  // médica necesita es que la lista aparezca al abrir la pantalla, sin
  // que nadie corra nada. Escribir desde una lectura no es gratis y por
  // eso está acotado: solo siembra si no hay NINGUNA fila, solo en
  // borrador y nunca en una atención importada.
  await asegurarExamenPorSistemas(
    db,
    String((a.rows[0] as Record<string, unknown>).tenant_id),
    atencionId
  );

  const sistemas = await db.query(
    `SELECT sistema, estado, nota FROM exp_examen_sistemas
      WHERE atencion_id = $1
      ORDER BY orden NULLS LAST, sistema`,
    [atencionId]
  );
  const diagnosticos = await db.query(
    `SELECT d.id, d.tipo, d.descripcion, d.problema_id, p.nombre AS creado_por_nombre
       FROM exp_diagnosticos d
       LEFT JOIN personas p ON p.id = d.creado_por
      WHERE d.atencion_id = $1 ORDER BY d.creado_en`,
    [atencionId]
  );
  const cuenta = await cuentaViva(db, atencionId);

  return {
    atencion: a.rows[0],
    sistemas: sistemas.rows,
    diagnosticos: diagnosticos.rows,
    items: cuenta.items,
    total: cuenta.total,
  };
}
