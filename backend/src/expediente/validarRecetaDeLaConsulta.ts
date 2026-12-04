import { PoolClient } from "pg";
import { contextoParaElCaso } from "./contextoParaElCaso";
import { recetasAnteriores, verReceta } from "./receta";
import { HERRAMIENTAS_AGENTE } from "../herramientasAgente";
import { requerirAnthropic } from "../anthropic";
import { registrarExitoAnthropic, registrarResultadoAnthropic } from "../proveedorIaEstado";
import { config } from "../config";
import { registrarUsoApi } from "../tarifas";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// VALIDAR CON IA LA RECETA DE LA CONSULTA — punto 11 de la cola
//
// ---------------------------------------------------------------------
// LO QUE FALTABA, Y POR QUÉ ERA JUSTO AL REVÉS
// ---------------------------------------------------------------------
//
// La validación con IA de Vetline Ai (`POST /recetas/:id/validar`) exige
// que la receta cuelgue de un **caso** y que el agente de ese caso tenga
// su manual operativo cargado. Las recetas de la consulta cuelgan de la
// **atención**, así que no se podían validar.
//
// Y es al revés de lo que conviene: las recetas sin caso son las de la
// visita de rutina —las rápidas, las que se escriben con el paciente
// enfrente y sin razonamiento clínico de por medio— y son exactamente
// las que más les sirve una segunda lectura. El comentario del 422 en
// `recetas.routes.ts` ya decía esto y anotaba la salida: «una validación
// de dosis solo necesita peso + especie + fármaco, no razonamiento de
// especialidad». Esto es eso.
//
// ---------------------------------------------------------------------
// LO QUE SE REUSA, QUE ES CASI TODO
// ---------------------------------------------------------------------
//
//   · la **misma herramienta** `validar_receta` de `HERRAMIENTAS_AGENTE`
//     —no una nueva—, con su esquema de alertas y su `tool_choice`. El
//     orden del array es parte del contrato del caché de los cuatro
//     caminos y no se toca;
//   · el **mismo guardado**: `recetas.validacion_ia` + `validado_en`,
//     que es la columna que la pantalla ya lee;
//   · el **mismo contexto clínico** que `contextoParaElCaso` arma para
//     abrir un caso desde el expediente (punto 7): paciente, patologías
//     permanentes, problemas activos, alergias, atención en curso,
//     medicación actual y el último laboratorio con sus rangos. Eso es,
//     campo por campo, la lista que pide este prompt — así que se usa,
//     no se reescribe;
//   · el **mismo motor de crédito**: `verificarAntesDeGenerar` antes y
//     `registrarUsoApi` después, con `agenteId: null`, el camino que el
//     dictado de la consulta ya abrió.
//
// Lo único propio es **de dónde sale el marco**: sin caso no hay agente
// ni manual, así que el system prompt es un marco clínico general.
//
// ---------------------------------------------------------------------
// UN CONJUNTO EXPLÍCITO DE CAMPOS, NO EL EXPEDIENTE ENTERO
// ---------------------------------------------------------------------
//
// El prompt lo pide y la razón es doble: un expediente completo mandado
// sin filtrar lleva datos del dueño —nombre, teléfono, cédula— a un
// modelo sin ninguna razón clínica, y además diluye lo que importa. El
// contexto se arma de las partes que `contextoParaElCaso` devuelve, que
// son una lista cerrada, más las recetas anteriores y la receta
// propuesta. Nada más.
// ---------------------------------------------------------------------

/**
 * El modelo.
 *
 * Se declara acá por lo mismo que en `recetas.routes.ts`,
 * `casos.routes.ts` y `workspace.routes.ts`, donde ya está repetido a
 * propósito: es solo el identificador del modelo, y el precio se
 * resuelve en `tarifas_modelo`. Queda anotado que son cuatro copias del
 * mismo string y que el día que haya que cambiarlo hay que cambiar las
 * cuatro — eso es el defecto que ya existía, no uno nuevo de este
 * trabajo, y moverlo a un punto único toca tres rutas que este prompt
 * no pide tocar.
 */
const MODELO_CLAUDE = "claude-sonnet-4-6";

/** El marco con el que se valida cuando no hay agente ni manual. */
export const MARCO_CLINICO_GENERAL = [
  "Sos un revisor de seguridad clínica veterinaria. Tu tarea es revisar una receta propuesta por el",
  "médico tratante para un paciente, con el expediente clínico que se te entrega, y señalar riesgos.",
  "",
  "ESTA REVISIÓN ES EXCLUSIVAMENTE ADVISORIA. Nunca aprueba, rechaza ni bloquea la receta: el médico",
  "es el único responsable de la prescripción y decide con la información que le des.",
  "",
  "Qué revisar, en este orden:",
  "",
  "1. DOSIS. Si la dosis por kilo o la dosis total queda fuera del rango habitual para la especie y",
  "   el peso indicados. El peso viene con su fecha: si es viejo, decilo.",
  "2. INTERACCIONES entre los medicamentos de la receta y con la medicación que el paciente ya tiene",
  "   activa.",
  "3. DUPLICIDAD TERAPÉUTICA: dos medicamentos de la misma familia o con el mismo efecto, en esta",
  "   receta o contra las recetas recientes del paciente.",
  "4. CONTRAINDICACIONES por condición registrada —patologías permanentes, problemas activos— y por",
  "   resultados de laboratorio, en particular función renal y hepática fuera de rango.",
  "5. ALERGIAS registradas, por sustancia y por grupo.",
  "6. ESPECIE, EDAD y ESTADO REPRODUCTIVO: lo contraindicado en gatos, en cachorros, en gestación.",
  "",
  "Reglas:",
  "",
  "· No inventes contraindicaciones sin fundamento. Si no hay riesgos relevantes con la información",
  "  disponible, devolvé `alertas` vacío: es un resultado válido y esperado.",
  "· En `fuente` escribí **de dónde sale** la alerta con el dato concreto del expediente que la",
  "  motivó («creatinina 3,1 mg/dL [ref. 0,5–1,8]», «alergia registrada a penicilina»), no una",
  "  etiqueta genérica.",
  "· No tenés documentos de farmacoterapia cargados: razoná con conocimiento clínico general y decilo",
  "  en el resumen si una alerta depende de una referencia que no podés citar.",
  "· Si faltan los datos mínimos para cualquier revisión (especie o peso), devolvé",
  "  `estado_validacion: 'informacion_insuficiente'` y explicá qué falta.",
].join("\n");

export interface AlertaDeValidacion {
  categoria: string;
  medicamento_afectado: string;
  descripcion: string;
  nivel: "alta" | "media";
  /** De dónde sale: el dato del expediente que la motivó. */
  fuente: string;
  /**
   * Quién la revisó, cuándo y con qué nota.
   *
   * NO viene del modelo: la agrega el médico desde la pantalla. El
   * esquema de la herramienta no la tiene —y no se le agrega, porque ese
   * esquema es parte del contrato del caché de los cuatro caminos—, así
   * que vive solo en lo guardado.
   */
  revisada?: {
    por: string | null;
    nombre: string | null;
    en: string;
    nota: string | null;
  } | null;
}

export interface ResultadoValidacion {
  meta: { estado_validacion: "completada" | "informacion_insuficiente" };
  alertas: AlertaDeValidacion[];
  resumen_validacion: string;
}

export interface UsoDelModelo {
  modelo: string;
  tokensEntrada: number;
  tokensSalida: number;
  tokensCacheEscritura: number;
  tokensCacheLectura: number;
}

export interface ContextoDeValidacion {
  /** El texto que viaja al modelo, armado de partes cerradas. */
  texto: string;
  /** Las partes, para que la pantalla pueda decir qué se mandó. */
  partes: Array<{ titulo: string; contenido: string }>;
  /** Las líneas de la receta, con su dosis calculada. */
  lineas: string[];
}

export function validacionInsuficiente(resumen: string): ResultadoValidacion {
  return {
    meta: { estado_validacion: "informacion_insuficiente" },
    alertas: [],
    resumen_validacion: resumen,
  };
}

// ---------------------------------------------------------------------
// EL CONTEXTO
// ---------------------------------------------------------------------

/**
 * Arma el contexto de la validación: expediente + recetas recientes +
 * la receta propuesta.
 *
 * `contextoParaElCaso` ya trae las siete partes clínicas con sus
 * reglas; acá se le suman las dos que esta validación necesita y que
 * abrir un caso no.
 */
export async function contextoDeValidacion(
  db: PoolClient,
  datos: { pacienteId: string; atencionId: string; lineas: string[] }
): Promise<ContextoDeValidacion> {
  const clinico = await contextoParaElCaso(db, datos.pacienteId);
  const partes = [...clinico.partes];

  // LAS RECETAS RECIENTES, de la consulta Y de Vetline Ai: las dos salen
  // de la misma tabla `recetas`, así que `recetasAnteriores` ya las trae
  // juntas. Se excluye la de esta atención —que es la que se está
  // validando— para que no se compare contra sí misma.
  const anteriores = await recetasAnteriores(db, datos.pacienteId, datos.atencionId);
  if (anteriores.length > 0) {
    partes.push({
      titulo: "Recetas recientes del paciente",
      contenido: anteriores
        .slice(0, 10)
        .map((r) => `${r.fecha.slice(0, 10)}: ${r.resumen}`)
        .join("\n"),
    });
  }

  partes.push({
    titulo: "Receta propuesta (la que hay que revisar)",
    contenido: datos.lineas.join("\n"),
  });

  return {
    texto: partes.map((x) => `${x.titulo}:\n${x.contenido}`).join("\n\n"),
    partes,
    lineas: datos.lineas,
  };
}

/**
 * Lo que hay que validar de una atención: el paciente, la receta y sus
 * líneas con la dosis ya calculada.
 *
 * Las líneas salen de `verReceta`, que es el punto único que calcula la
 * dosis por peso **y su explicación** («12,5 mg/kg × 18 kg = 225 mg»).
 * Recalcularla acá daría un número que la pantalla no muestra, y el
 * modelo tiene que revisar exactamente lo que el médico ve.
 */
export async function loQueHayQueValidar(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<{
  recetaId: string | null;
  pacienteId: string | null;
  especie: string | null;
  lineas: string[];
  pesoKg: number | null;
  pesoFecha: string | null;
  pesoViejo: boolean;
}> {
  const atencion = await db.query<{ paciente_id: string; especie: string | null }>(
    `SELECT a.paciente_id, p.especie
       FROM atenciones a JOIN pacientes p ON p.id = a.paciente_id
      WHERE a.id = $1`,
    [atencionId]
  );
  const pacienteId = atencion.rows[0]?.paciente_id ?? null;
  const especie = atencion.rows[0]?.especie ?? null;

  const receta = await verReceta(db, tenantId, atencionId);
  if (!receta) {
    return { recetaId: null, pacienteId, especie, lineas: [], pesoKg: null, pesoFecha: null, pesoViejo: false };
  }

  const lineas = receta.lineas.map((l) => {
    const dosis =
      l.explicacionDosis ??
      (l.dosisCantidad != null
        ? `dosis: ${l.dosisCantidad}${l.dosisUnidad ? ` ${l.dosisUnidad}` : ""}${l.dosisPorKg ? "/kg" : ""}`
        : null);
    const duracion =
      l.duracionCantidad != null
        ? `por ${l.duracionCantidad} ${l.duracionUnidad ?? "dias"}`
        : null;
    const partes = [
      l.nombre,
      dosis,
      l.frecuenciaCodigo ? `frecuencia ${l.frecuenciaCodigo}` : null,
      duracion,
      l.viaCodigo ? `vía ${l.viaCodigo}` : null,
      l.indicaciones ? `indicaciones: ${l.indicaciones}` : null,
    ].filter(Boolean);
    return `- ${partes.join(", ")}`;
  });

  return {
    recetaId: receta.id,
    pacienteId,
    especie,
    lineas,
    pesoKg: receta.pesoKg,
    pesoFecha: receta.pesoFecha,
    pesoViejo: receta.pesoViejo,
  };
}

/**
 * Qué falta para poder validar, o `null` si no falta nada.
 *
 * Esto corre **antes** de llamar al modelo, y por eso existe: sin peso o
 * sin especie no hay validación de dosis posible, y preguntarle al
 * modelo para que conteste «me falta el peso» es gastar crédito en una
 * respuesta que ya sabemos.
 */
export function queFaltaParaValidar(datos: {
  especie: string | null;
  pesoKg: number | null;
  lineas: string[];
}): string | null {
  const falta: string[] = [];
  if (!datos.especie) falta.push("la especie del paciente");
  if (datos.pesoKg === null) falta.push("el peso del paciente");
  if (datos.lineas.length === 0) falta.push("al menos una línea en la receta");
  if (falta.length === 0) return null;
  return `Para validar hace falta ${falta.join(", ")}. Complete eso y vuelva a intentar.`;
}

// ---------------------------------------------------------------------
// EL VALIDADOR, INTERCAMBIABLE
// ---------------------------------------------------------------------
//
// Mismo patrón que la transcripción del dictado, el proveedor de pagos y
// el de identificación: una interfaz, el real y el simulado, y un
// selector por configuración que se anuncia al arrancar.
//
// EL SIMULADO NO DEVUELVE UN TEXTO FIJO. Deriva sus alertas del contexto
// real —la alergia que está registrada, el analito fuera de rango, el
// medicamento repetido—, porque lo que hay que poder recorrer sin
// credenciales es TODO el resto del camino: la compuerta de crédito, el
// guardado, el consumo, la pantalla agrupada por gravedad. Un texto fijo
// pasaría la prueba sin probar nada.
// ---------------------------------------------------------------------

export interface ValidadorDeReceta {
  readonly nombre: string;
  validar(ctx: ContextoDeValidacion): Promise<{ validacion: ResultadoValidacion; uso: UsoDelModelo }>;
}

export class ValidadorClaude implements ValidadorDeReceta {
  readonly nombre = "claude";

  async validar(ctx: ContextoDeValidacion) {
    const anthropic = requerirAnthropic();
    let response;
    try {
      response = await anthropic.messages.create({
        model: MODELO_CLAUDE,
        max_tokens: 4096,
        system: [{ type: "text", text: MARCO_CLINICO_GENERAL }],
        messages: [
          {
            role: "user",
            content:
              "Revisá la receta propuesta con el expediente de este paciente, usando la tool " +
              `validar_receta:\n\n${ctx.texto}`,
          },
        ],
        tools: HERRAMIENTAS_AGENTE,
        tool_choice: { type: "tool", name: "validar_receta" },
      });
      await registrarExitoAnthropic();
    } catch (err) {
      await registrarResultadoAnthropic(err);
      throw err;
    }

    const bloque = response.content.find(
      (b: { type: string; name?: string }) => b.type === "tool_use" && b.name === "validar_receta"
    ) as { input?: ResultadoValidacion } | undefined;
    if (!bloque?.input) {
      throw new Error("La respuesta del modelo no incluyó la validación esperada.");
    }
    return {
      validacion: bloque.input,
      uso: {
        modelo: MODELO_CLAUDE,
        tokensEntrada: response.usage.input_tokens,
        tokensSalida: response.usage.output_tokens,
        tokensCacheEscritura: response.usage.cache_creation_input_tokens ?? 0,
        tokensCacheLectura: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
}

/** Lo que el simulado busca en el contexto, dicho una vez. */
const ANALITOS_RENAL_HEPATICO = ["creatinina", "bun", "urea", "alt", "ast", "fosfatasa"];

export class ValidadorSimulado implements ValidadorDeReceta {
  readonly nombre = "simulado";

  async validar(ctx: ContextoDeValidacion) {
    const alertas: AlertaDeValidacion[] = [];
    const sinTildes = (t: string) =>
      t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

    const parte = (titulo: string) =>
      ctx.partes.find((p) => sinTildes(p.titulo).startsWith(sinTildes(titulo)))?.contenido ?? "";

    const lineas = ctx.lineas.map(sinTildes);

    // 1. ALERGIA REGISTRADA: la sustancia está en el expediente y
    //    aparece en una línea de la receta.
    for (const trozo of parte("Alergias").split(";")) {
      const sustancia = sinTildes(trozo.replace(/\(.*?\)/g, "")).trim();
      if (sustancia.length < 4) continue;
      const linea = lineas.find((l) => l.includes(sustancia));
      if (linea) {
        alertas.push({
          categoria: "alergia_registrada",
          medicamento_afectado: sustancia,
          descripcion:
            `El expediente registra alergia a «${sustancia}» y la receta incluye ese principio. ` +
            "Revise la indicación o elija una alternativa de otro grupo.",
          nivel: "alta",
          fuente: `Alergias del expediente: ${parte("Alergias").trim()}`,
        });
      }
    }

    // 2. LABORATORIO FUERA DE RANGO en función renal o hepática.
    const laboratorio = ctx.partes.find((p) => sinTildes(p.titulo).startsWith("laboratorio"));
    if (laboratorio) {
      for (const fila of laboratorio.contenido.split("\n")) {
        const fuera = /←/.test(fila);
        const cual = ANALITOS_RENAL_HEPATICO.find((a) => sinTildes(fila).includes(a));
        if (fuera && cual) {
          alertas.push({
            categoria: "incompatibilidad_enfermedad_existente",
            medicamento_afectado: ctx.lineas.length === 1 ? ctx.lineas[0].replace(/^- /, "") : "la receta",
            descripcion:
              `«${fila.trim()}» está fuera de rango. Antes de indicar un medicamento de eliminación ` +
              "renal o hepática, revise la dosis y el intervalo.",
            nivel: "alta",
            fuente: `${laboratorio.titulo}: ${fila.trim()}`,
          });
        }
      }
    }

    // 3. DUPLICIDAD dentro de la misma receta: el mismo nombre dos veces.
    const nombres = ctx.lineas.map((l) => sinTildes(l).replace(/^- /, "").split(",")[0].trim());
    for (const n of new Set(nombres)) {
      if (n && nombres.filter((x) => x === n).length > 1) {
        alertas.push({
          categoria: "duplicidad_terapeutica",
          medicamento_afectado: n,
          descripcion: `«${n}» aparece más de una vez en esta receta.`,
          nivel: "media",
          fuente: "Las líneas de la receta propuesta",
        });
      }
    }

    // 4. MEDICACIÓN ACTIVA que se repite en la receta.
    for (const trozo of parte("Medicación actual").split(";")) {
      const activo = sinTildes(trozo).split(" ")[0].trim();
      if (activo.length < 4) continue;
      if (lineas.some((l) => l.includes(activo))) {
        alertas.push({
          categoria: "duplicidad_terapeutica",
          medicamento_afectado: activo,
          descripcion:
            `El paciente ya tiene «${activo}» como medicación activa y la receta lo vuelve a indicar.`,
          nivel: "media",
          fuente: `Medicación actual: ${parte("Medicación actual").trim()}`,
        });
      }
    }

    return {
      validacion: {
        meta: { estado_validacion: "completada" as const },
        alertas,
        resumen_validacion:
          alertas.length === 0
            ? "No se identificaron riesgos relevantes con la información disponible."
            : `Se identificaron ${alertas.length} observación(es): ` +
              `${alertas.filter((a) => a.nivel === "alta").length} crítica(s) y ` +
              `${alertas.filter((a) => a.nivel === "media").length} de precaución.`,
      },
      // EL SIMULADO NO CONSUME: cero tokens, y la tarifa de cero no cobra
      // nada. Lo que sí queda es la fila en `uso_api`, que es lo que
      // permite verificar que el camino del consumo se recorre.
      uso: {
        modelo: "simulado",
        tokensEntrada: 0,
        tokensSalida: 0,
        tokensCacheEscritura: 0,
        tokensCacheLectura: 0,
      },
    };
  }
}

/**
 * El validador activo, por configuración.
 *
 * `simulado` por omisión cuando no hay credencial de Anthropic: así un
 * ambiente recién levantado recorre el camino completo sin una clave.
 */
export function validadorActivo(): ValidadorDeReceta {
  if (config.validacionRecetaProveedor === "simulado") return new ValidadorSimulado();
  if (config.validacionRecetaProveedor === "claude") return new ValidadorClaude();
  return config.anthropicApiKey ? new ValidadorClaude() : new ValidadorSimulado();
}

export function anunciarValidadorDeReceta(): void {
  const v = validadorActivo();
  console.log(
    `[receta] Validación con IA de la receta de la consulta: ${v.nombre.toUpperCase()}.` +
      (v.nombre === "simulado"
        ? " Las observaciones se derivan del expediente, sin llamar a ningún modelo."
        : "")
  );
}

// ---------------------------------------------------------------------
// EL CAMINO COMPLETO, EN TRES PASOS Y DOS TRANSACCIONES
// ---------------------------------------------------------------------
//
// Es el mismo reparto que el chat, el Dashboard y el informe, y existe
// por el defecto de `idle in transaction` medido en septiembre: la
// llamada al modelo NO puede pasar con la transacción de la solicitud
// abierta. Así que:
//
//   1. `prepararValidacion` — todo lo que es LECTURA, dentro de la
//      transacción de la solicitud;
//   2. el modelo, con la transacción ya cerrada;
//   3. `guardarValidacionYConsumo` — una transacción corta donde el
//      resultado y el consumo van juntos o no va ninguno. Si se
//      registrara el consumo aparte y fallara, quedaría una receta
//      validada y no cobrada (o al revés).
// ---------------------------------------------------------------------

export interface PreparacionDeValidacion {
  recetaId: string;
  pacienteId: string;
  /** Lo que falta, si falta. Con esto NO se llama al modelo. */
  falta: string | null;
  contexto: ContextoDeValidacion | null;
}

export async function prepararValidacion(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<PreparacionDeValidacion | null> {
  const datos = await loQueHayQueValidar(db, tenantId, atencionId);
  if (!datos.pacienteId) return null;
  if (!datos.recetaId) {
    return {
      recetaId: "",
      pacienteId: datos.pacienteId,
      falta: queFaltaParaValidar({ ...datos, lineas: [] }),
      contexto: null,
    };
  }

  const falta = queFaltaParaValidar(datos);
  if (falta) {
    return { recetaId: datos.recetaId, pacienteId: datos.pacienteId, falta, contexto: null };
  }

  const contexto = await contextoDeValidacion(db, {
    pacienteId: datos.pacienteId,
    atencionId,
    lineas: datos.lineas,
  });
  return { recetaId: datos.recetaId, pacienteId: datos.pacienteId, falta: null, contexto };
}

/** Guarda la validación en la receta. Es la columna que ya existe. */
export async function guardarValidacion(
  db: PoolClient,
  recetaId: string,
  validacion: ResultadoValidacion
): Promise<void> {
  // EL ESTADO DE LA RECETA NO SE TOCA, a diferencia del camino del caso
  // —que la pasa a 'validada'—. Acá la validación es opcional y no es un
  // paso del flujo: una receta de la consulta se emite igual sin
  // validar, y moverle el estado haría que «validada» signifique dos
  // cosas distintas según de dónde venga la receta.
  await db.query(
    `UPDATE recetas SET validacion_ia = $1, validado_en = now() WHERE id = $2`,
    [JSON.stringify(validacion), recetaId]
  );
}


/**
 * El consumo de IA de esta validación.
 *
 * `agenteId: null` y `casoId: null`: esto no cuelga de un agente de
 * Vetline Ai ni de un caso. Es el mismo camino que abrió el dictado de
 * la consulta (prompt 07d), y por eso `uso_api.caso_id` es nulable.
 */
export async function registrarConsumoDeValidacion(
  db: PoolClient,
  datos: { tenantId: string; personaId: string | null; uso: UsoDelModelo }
): Promise<void> {
  await registrarUsoApi(db, {
    tenantId: datos.tenantId,
    casoId: null,
    medicoAgenteId: null,
    personaId: datos.personaId,
    modelo: datos.uso.modelo,
    tokensEntrada: datos.uso.tokensEntrada,
    tokensSalida: datos.uso.tokensSalida,
    tokensCacheEscritura: datos.uso.tokensCacheEscritura,
    tokensCacheLectura: datos.uso.tokensCacheLectura,
    tipoConsumo: "clinico",
    disparadoPor: "usuario",
  });
}

/**
 * Marca una observación como revisada, con nota opcional.
 *
 * SE GUARDA DENTRO DE LA MISMA VALIDACIÓN y no en una tabla aparte: una
 * observación no existe fuera de la validación que la produjo, y volver
 * a validar la reemplaza entera —las revisiones de la anterior dejan de
 * tener sentido porque las alertas pueden ser otras—. Eso último es
 * deliberado y está dicho en el manual.
 */
export async function marcarObservacionRevisada(
  db: PoolClient,
  datos: {
    recetaId: string;
    indice: number;
    nota: string | null;
    personaId: string | null;
    nombre: string | null;
  }
): Promise<ResultadoValidacion | null> {
  const r = await db.query<{ validacion_ia: ResultadoValidacion | null }>(
    `SELECT validacion_ia FROM recetas WHERE id = $1`,
    [datos.recetaId]
  );
  const validacion = r.rows[0]?.validacion_ia ?? null;
  if (!validacion || !validacion.alertas[datos.indice]) return null;

  validacion.alertas[datos.indice] = {
    ...validacion.alertas[datos.indice],
    revisada: {
      por: datos.personaId,
      nombre: datos.nombre,
      en: new Date().toISOString(),
      nota: datos.nota,
    },
  } as AlertaDeValidacion;

  await db.query(`UPDATE recetas SET validacion_ia = $1 WHERE id = $2`, [
    JSON.stringify(validacion),
    datos.recetaId,
  ]);
  return validacion;
}

/**
 * El evento en la línea de tiempo del paciente: quién validó, cuándo y
 * el resumen.
 *
 * Pasa por `registrarInteraccion` —el punto único de la línea de
 * tiempo— y no por un INSERT propio: ese módulo deduce el dueño desde
 * el paciente, no duplica eventos del mismo origen y conoce la tabla.
 */
export async function registrarValidacionEnLineaDeTiempo(
  db: PoolClient,
  datos: {
    tenantId: string;
    pacienteId: string;
    recetaId: string;
    personaId: string | null;
    resumen: string;
  }
): Promise<void> {
  await registrarInteraccion(db, {
    tenantId: datos.tenantId,
    tipo: "receta_validada",
    pacienteId: datos.pacienteId,
    origenTabla: "recetas",
    // EL ORIGEN ES LA RECETA, y `registrarInteraccion` no repite un
    // evento del mismo tipo y origen: validar dos veces la misma receta
    // deja UN evento, el primero. Es lo correcto para la línea de
    // tiempo —lo que importa es que se revisó— y el resumen vigente se
    // lee de `recetas.validacion_ia`, que sí se sobreescribe.
    origenId: datos.recetaId,
    personaId: datos.personaId,
    resumen: datos.resumen,
  });
}
