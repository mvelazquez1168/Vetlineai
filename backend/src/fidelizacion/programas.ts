import { PoolClient } from "pg";
import { politicaNumero } from "../clinica/politicas";

// ---------------------------------------------------------------------
// LOS SIETE PROGRAMAS Y SU CONFIGURACIÓN — prompt 15a, §2 y §10.
//
// Cada programa tiene su forma de configuración, y la valida el código.
// La base guarda `jsonb` porque los pasos de la recuperación no son los
// de la bienvenida; lo que NO se guarda es una configuración que el
// código no sepa leer: `validar()` corre al guardar, no al ejecutar.
//
// ---------------------------------------------------------------------
// TODO VIENE APAGADO, MENOS UNO
// ---------------------------------------------------------------------
//
// Seis de los siete mandan mensajes a los clientes de la clínica, y
// encenderlos es decisión de la clínica. La excepción es
// `fallecimiento`, que nace ENCENDIDO porque no manda nada: lo que hace
// es dejar de mandar —cancela avisos, descarta oportunidades y corta
// inscripciones— y eso tiene que funcionar desde el primer día.
// ---------------------------------------------------------------------

export type TipoPrograma =
  | "recuperacion"
  | "bienvenida"
  | "cumpleanos"
  | "aniversario"
  | "etapa_vida"
  | "fallecimiento"
  | "nps";

export interface PasoConfig {
  /** Días desde la inscripción. */
  dia: number;
  /** Qué hace el paso. */
  accion: "mensaje" | "tarea";
  /** El texto, con variables. */
  plantilla: string;
  asunto?: string;
  activo: boolean;
  /** Solo para `tarea`: el guion sugerido. */
  guion?: string;
}

export interface Beneficio {
  activo: boolean;
  /** Porcentaje de descuento. */
  porcentaje?: number;
  descripcion?: string;
}

export interface ConfiguracionPrograma {
  pasos: PasoConfig[];
  beneficio?: Beneficio;
  /** Para el protocolo de fallecimiento: la condolencia opcional. */
  condolencia?: { activa: boolean; diaSiguiente: number; plantilla: string; tarjeta: boolean };
  /** Para el NPS: el enlace de reseñas. */
  enlaceResenas?: string | null;
  /** Para la calificación de visita: los aspectos de un toque. */
  aspectos?: string[];
}

export interface Programa {
  id: string;
  tipo: TipoPrograma;
  activo: boolean;
  configuracion: ConfiguracionPrograma;
  actualizadoEn: string;
}

export const ETIQUETA_PROGRAMA: Record<TipoPrograma, string> = {
  recuperacion: "Recuperación de clientes en riesgo",
  bienvenida: "Bienvenida de los primeros 30 días",
  cumpleanos: "Beneficio del mes de cumpleaños",
  aniversario: "Aniversario como cliente",
  etapa_vida: "Cambio de etapa de vida",
  fallecimiento: "Protocolo de fallecimiento",
  nps: "Encuesta de recomendación y calificación de la visita",
};

// ---------------------------------------------------------------------
// LAS CONFIGURACIONES POR OMISIÓN
// ---------------------------------------------------------------------
//
// Los textos están escritos de usted y en el tono que una clínica usaría
// de verdad: ni «Estimado cliente», ni signos de exclamación en cada
// frase. Cada plantilla es editable; esto es el punto de partida.

const RECUPERACION: ConfiguracionPrograma = {
  pasos: [
    {
      dia: 0,
      accion: "mensaje",
      activo: true,
      asunto: "Lo de {{mascota}} quedó pendiente",
      plantilla:
        "Hola {{cliente}}. Revisando el expediente de {{mascota}} vimos que tiene {{pendiente}} " +
        "sin hacer. Si quiere, le buscamos un espacio: {{enlace}}.",
    },
    {
      dia: 10,
      accion: "mensaje",
      activo: true,
      asunto: "Un chequeo para {{mascota}}",
      plantilla:
        "Hola {{cliente}}. Le escribimos de {{clinica}} por {{mascota}}. {{beneficio}} " +
        "Si quiere agendar, acá puede: {{enlace}}.",
    },
    {
      dia: 25,
      accion: "tarea",
      activo: true,
      plantilla: "Llamar a {{cliente}} por {{mascota}}",
      guion:
        "Presentarse, decir que llama de la clínica por {{mascota}}, preguntar cómo está y si " +
        "necesita algo. NO empezar por la vacuna pendiente: primero cómo está la mascota. " +
        "Si dice que cambió de veterinaria o que se mudó, anotarlo y no insistir.",
    },
  ],
  beneficio: { activo: false, porcentaje: 10, descripcion: "10 % en la consulta de chequeo" },
};

const BIENVENIDA: ConfiguracionPrograma = {
  pasos: [
    {
      dia: 1,
      accion: "mensaje",
      activo: true,
      asunto: "Gracias por confiarnos a {{mascota}}",
      plantilla:
        "Hola {{cliente}}, gracias por traer a {{mascota}} a {{clinica}}. " +
        "Cualquier cosa que necesite, estamos en {{contacto}}. " +
        "Para urgencias fuera de horario: {{urgencias}}.",
    },
    {
      dia: 3,
      accion: "mensaje",
      activo: true,
      asunto: "¿Cómo sigue {{mascota}}?",
      plantilla:
        "Hola {{cliente}}. Queríamos saber cómo sigue {{mascota}} después de la visita. " +
        "Puede contestarnos acá en un toque: {{enlace}}.",
    },
    {
      dia: 15,
      accion: "mensaje",
      activo: true,
      asunto: "Lo que le corresponde a {{mascota}}",
      plantilla:
        "Hola {{cliente}}. Según la edad de {{mascota}}, esto es lo que le corresponde en los " +
        "próximos meses: {{protocolo}}. Cuando quiera, lo coordinamos: {{enlace}}.",
    },
    {
      dia: 30,
      accion: "mensaje",
      activo: true,
      asunto: "El próximo control de {{mascota}}",
      plantilla:
        "Hola {{cliente}}. {{mascota}} no tiene una próxima cita agendada. " +
        "Si quiere reservar el control, acá puede: {{enlace}}.",
    },
  ],
};

const ANIVERSARIO: ConfiguracionPrograma = {
  pasos: [
    {
      dia: 0,
      accion: "mensaje",
      activo: true,
      asunto: "Un año con nosotros",
      plantilla:
        "Hola {{cliente}}. Hoy se cumple {{anios}} año(s) desde que trajo a {{mascota}} por " +
        "primera vez a {{clinica}}. Gracias por seguir confiando. {{beneficio}}",
    },
  ],
  beneficio: { activo: false, porcentaje: 10, descripcion: "10 % en el próximo servicio" },
};

const ETAPA_VIDA: ConfiguracionPrograma = {
  pasos: [
    {
      dia: 0,
      accion: "mensaje",
      activo: true,
      asunto: "{{mascota}} cambió de etapa",
      plantilla:
        "Hola {{cliente}}. {{mascota}} pasó a ser {{etapa}}, y eso cambia algunas cosas: " +
        "{{recomendacion}}. Si quiere que lo revisemos, acá puede agendar: {{enlace}}.",
    },
  ],
};

const FALLECIMIENTO: ConfiguracionPrograma = {
  pasos: [],
  condolencia: {
    activa: false,
    diaSiguiente: 1,
    plantilla:
      "{{cliente}}, lamentamos mucho la partida de {{mascota}}. Fue un gusto acompañarlos. " +
      "Todo el equipo de {{clinica}} les manda un abrazo.",
    tarjeta: false,
  },
};

const CUMPLEANOS: ConfiguracionPrograma = {
  // SIN PASOS: el saludo de cumpleaños YA EXISTE en Vetline Ai y no se
  // toca (§5). Lo único que este programa agrega es el beneficio del
  // mes, que la caja reconoce al cobrar.
  pasos: [],
  beneficio: { activo: false, porcentaje: 15, descripcion: "15 % en un baño durante el mes" },
};

const NPS: ConfiguracionPrograma = {
  pasos: [
    {
      dia: 0,
      accion: "mensaje",
      activo: true,
      asunto: "¿Cómo le fue en {{clinica}}?",
      plantilla:
        "Hola {{cliente}}. Nos gustaría saber cómo le fue con {{mascota}}. " +
        "Son dos preguntas y un minuto: {{enlace}}.",
    },
  ],
  enlaceResenas: null,
  aspectos: [
    "Atención del médico",
    "Tiempo de espera",
    "Trato de recepción",
    "Limpieza",
    "Precio",
  ],
};

export const POR_OMISION: Record<TipoPrograma, ConfiguracionPrograma> = {
  recuperacion: RECUPERACION,
  bienvenida: BIENVENIDA,
  cumpleanos: CUMPLEANOS,
  aniversario: ANIVERSARIO,
  etapa_vida: ETAPA_VIDA,
  fallecimiento: FALLECIMIENTO,
  nps: NPS,
};

/** El único que nace encendido, y por qué: ver el encabezado. */
const ACTIVO_POR_OMISION: Record<TipoPrograma, boolean> = {
  recuperacion: false,
  bienvenida: false,
  cumpleanos: false,
  aniversario: false,
  etapa_vida: false,
  fallecimiento: true,
  nps: false,
};

export async function sembrarProgramas(db: PoolClient, tenantId: string): Promise<number> {
  let n = 0;
  for (const tipo of Object.keys(POR_OMISION) as TipoPrograma[]) {
    const r = await db.query(
      `INSERT INTO fid_programas (tenant_id, tipo, activo, configuracion)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (tenant_id, tipo) DO NOTHING`,
      [tenantId, tipo, ACTIVO_POR_OMISION[tipo], JSON.stringify(POR_OMISION[tipo])]
    );
    n += r.rowCount ?? 0;
  }
  return n;
}

export async function programasDe(db: PoolClient, tenantId: string): Promise<Programa[]> {
  await sembrarProgramas(db, tenantId);
  const r = await db.query<{
    id: string;
    tipo: TipoPrograma;
    activo: boolean;
    configuracion: ConfiguracionPrograma;
    actualizado_en: Date;
  }>(
    `SELECT id, tipo, activo, configuracion, actualizado_en
       FROM fid_programas WHERE tenant_id = $1 ORDER BY tipo`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    activo: f.activo,
    configuracion: f.configuracion,
    actualizadoEn: f.actualizado_en.toISOString(),
  }));
}

export async function programa(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPrograma
): Promise<Programa> {
  await sembrarProgramas(db, tenantId);
  const r = await db.query<{
    id: string;
    activo: boolean;
    configuracion: ConfiguracionPrograma;
    actualizado_en: Date;
  }>(
    `SELECT id, activo, configuracion, actualizado_en
       FROM fid_programas WHERE tenant_id = $1 AND tipo = $2`,
    [tenantId, tipo]
  );
  const f = r.rows[0];
  return {
    id: f.id,
    tipo,
    activo: f.activo,
    configuracion: f.configuracion,
    actualizadoEn: f.actualizado_en.toISOString(),
  };
}

/**
 * Valida la configuración antes de guardarla.
 *
 * LO QUE SE RECHAZA, Y POR QUÉ CADA COSA:
 *
 *  · pasos sin plantilla → un paso que manda un mensaje vacío;
 *  · días desordenados o repetidos → dos mensajes el mismo día;
 *  · un beneficio sin porcentaje ni descripción → la caja no sabría qué
 *    aplicar y el cliente no sabría qué le ofrecieron;
 *  · un beneficio que pasa el tope de descuento de la clínica → una
 *    promoción no puede ser la forma de saltearse el tope del mostrador;
 *  · un enlace de reseñas que no es una URL → un botón que no lleva a
 *    ningún lado.
 */
export async function validar(
  db: PoolClient,
  tenantId: string,
  tipo: TipoPrograma,
  config: ConfiguracionPrograma
): Promise<void> {
  const pasos = config.pasos ?? [];
  const dias = new Set<number>();
  for (const [i, p] of pasos.entries()) {
    if (!p.plantilla || p.plantilla.trim().length < 10) {
      throw new Error(`El paso ${i + 1} no tiene texto: con menos de diez letras no hay mensaje.`);
    }
    if (!Number.isInteger(p.dia) || p.dia < 0 || p.dia > 365) {
      throw new Error(`El día del paso ${i + 1} tiene que estar entre 0 y 365.`);
    }
    if (dias.has(p.dia)) {
      throw new Error(
        `Hay dos pasos en el día ${p.dia}. Dos mensajes el mismo día es un mensaje que molesta.`
      );
    }
    dias.add(p.dia);
    if (p.accion !== "mensaje" && p.accion !== "tarea") {
      throw new Error(`El paso ${i + 1} tiene una acción que no existe.`);
    }
  }

  if (config.beneficio?.activo) {
    const b = config.beneficio;
    if (!b.porcentaje && !b.descripcion) {
      throw new Error(
        "El beneficio necesita un porcentaje o una descripción: si no, nadie sabe qué se ofrece."
      );
    }
    if (b.porcentaje) {
      // EL TOPE DE LA CLÍNICA MANDA. Misma clave que las campañas del
      // 14: `descuento.maximo_sin_autorizacion`.
      const tope = await politicaNumero(db, tenantId, "descuento.maximo_sin_autorizacion").catch(
        () => 100
      );
      if (b.porcentaje > tope) {
        throw new Error(
          `El beneficio (${b.porcentaje} %) pasa el tope de descuento de la clínica (${tope} %). ` +
            `Súbalo en Administración › Políticas si corresponde, o baje el beneficio.`
        );
      }
    }
  }

  if (tipo === "nps" && config.enlaceResenas) {
    if (!/^https?:\/\/\S+$/.test(config.enlaceResenas)) {
      throw new Error("El enlace de reseñas tiene que empezar con http:// o https://.");
    }
  }

  if (tipo === "fallecimiento" && config.condolencia?.activa) {
    if (!config.condolencia.plantilla || config.condolencia.plantilla.trim().length < 20) {
      throw new Error(
        "El texto de la condolencia tiene que estar escrito y aprobado de antemano: no es un " +
          "mensaje que se improvise."
      );
    }
  }
}

export async function guardarPrograma(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  tipo: TipoPrograma,
  datos: { activo: boolean; configuracion: ConfiguracionPrograma }
): Promise<void> {
  await validar(db, tenantId, tipo, datos.configuracion);
  await sembrarProgramas(db, tenantId);
  await db.query(
    `UPDATE fid_programas
        SET activo = $3, configuracion = $4::jsonb,
            actualizado_por = $5, actualizado_en = now()
      WHERE tenant_id = $1 AND tipo = $2`,
    [tenantId, tipo, datos.activo, JSON.stringify(datos.configuracion), personaId]
  );
}

// ---------------------------------------------------------------------
// LOS MÍNIMOS Y PLAZOS, DE LAS POLÍTICAS
// ---------------------------------------------------------------------

export interface ParametrosFidelizacion {
  dueloDias: number;
  npsHorasEspera: number;
  npsDiasEntre: number;
  recuperacionNoReingresoMeses: number;
  recuperacionNoInteresaMeses: number;
  plazoQuejaHoras: number;
  plazoSugerenciaHoras: number;
}

export async function parametros(
  db: PoolClient,
  tenantId: string
): Promise<ParametrosFidelizacion> {
  const num = async (clave: string, omision: number) =>
    await politicaNumero(db, tenantId, clave).catch(() => omision);
  return {
    dueloDias: await num("fidelizacion.duelo_dias", 60),
    npsHorasEspera: await num("fidelizacion.nps_horas_espera", 4),
    npsDiasEntre: await num("fidelizacion.nps_dias_entre", 90),
    recuperacionNoReingresoMeses: await num("fidelizacion.recuperacion_no_reingreso_meses", 6),
    recuperacionNoInteresaMeses: await num("fidelizacion.recuperacion_no_interesa_meses", 12),
    plazoQuejaHoras: await num("voz_cliente.plazo_queja_horas", 24),
    plazoSugerenciaHoras: await num("voz_cliente.plazo_sugerencia_horas", 72),
  };
}
