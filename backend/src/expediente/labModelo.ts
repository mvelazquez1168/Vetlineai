import { PoolClient } from "pg";
import { requerirAnthropic } from "../anthropic";
import {
  registrarUsoApi,
  verificarAntesDeGenerar,
  mensajeRechazoGeneracion,
} from "../tarifas";
import { MODELO_LECTURA } from "./labLectura";

// ---------------------------------------------------------------------
// LA LLAMADA AL MODELO PARA EL LABORATORIO — prompt 07e.
//
// EL NOMBRE SE QUEDÓ CORTO, Y SE DEJA ASÍ A PROPÓSITO. Desde la fase 2
// de la app del cliente, esto lo usa también el informe de la visita en
// lenguaje simple: la compuerta de crédito y el registro de consumo son
// los mismos, y copiarlos en otro archivo es justo lo que el comentario
// de abajo dice que no hay que hacer.
//
// Lo correcto habría sido renombrarlo a `modeloDelExpediente.ts` —el
// nombre tiene que describir lo que hace—. NO SE HIZO porque hay otra
// rama trabajando sobre `recetas` y la validación con IA al mismo
// tiempo, y un renombre de archivo convierte una unión trivial en una
// pelea. Queda anotado en el informe de la fase 2, sección «Cambios en
// código compartido», para hacerlo después de unir.
//
// Vive aparte de las reglas (`labLectura.ts`, `labInterpretacion.ts`)
// por el mismo motivo por el que NutriSmart separa `ia/cliente.ts` de
// `ia/prompts.ts`: ajustar una instrucción no debería obligar a tocar el
// manejo de errores ni el medidor de consumo. Y al revés — lo valioso
// acá es que la compuerta de crédito y el registro de uso estén en UN
// lugar, no repetidos en cada endpoint.
//
// LA COMPUERTA ES LA QUE YA EXISTE: `verificarAntesDeGenerar` antes de
// llamar y `registrarUsoApi` después. No hay un medidor propio del
// laboratorio. El consumo se atribuye al médico y a la clínica como
// cualquier otro.
//
// TIPO DE CONSUMO «clinico», no «operativo»: interpretar un laboratorio
// de un paciente es trabajo clínico sobre un expediente, no ayuda del
// sistema. La diferencia la cobra distinto, así que no es cosmética.
// ---------------------------------------------------------------------

export class SinCreditoParaIa extends Error {
  constructor(
    mensaje: string,
    readonly motivo: string
  ) {
    super(mensaje);
    this.name = "SinCreditoParaIa";
  }
}

export interface SalidaModelo {
  texto: string;
  entrada: number;
  salida: number;
  modelo: string;
}

/**
 * Llama al modelo con la compuerta de crédito y el registro de uso.
 *
 * Lo usan el laboratorio (lectura, interpretación y explicación al
 * cliente) y el informe de la visita de la app del cliente.
 */
export async function llamarModeloLab(
  db: PoolClient,
  datos: {
    tenantId: string;
    personaId: string | null;
    /**
     * Para qué fue. No cambia la tarifa —la tarifa es del modelo— pero
     * queda en el log, que es la única forma de medir después cuánto
     * costó cada cosa por separado.
     */
    funcion:
      | "lectura_labs"
      | "interpretacion_labs"
      | "explicacion_cliente_labs"
      | "informe_para_el_cliente";
    maxTokens?: number;
  },
  prompt: string
): Promise<SalidaModelo> {
  // `agenteId: null` por lo mismo que el dictado: esto no es un agente
  // de Vetline Ai, es un servicio del módulo de expediente. Con null se
  // saltean los dos chequeos de agente y corren todos los demás
  // —suscripción, ventana de purga, saldo y colchón—, que son los que
  // protegen el crédito.
  const previa = await verificarAntesDeGenerar(db, {
    tenantId: datos.tenantId,
    agenteId: null,
    tipoOperacion: "laboratorio",
    disparadoPor: "usuario",
  });
  if (!previa.permitido) {
    const motivo = previa.motivo ?? "sin_saldo";
    throw new SinCreditoParaIa(mensajeRechazoGeneracion(motivo), motivo);
  }

  const anthropic = requerirAnthropic();
  const respuesta = await anthropic.messages.create({
    model: MODELO_LECTURA,
    max_tokens: datos.maxTokens ?? 1200,
    messages: [{ role: "user", content: prompt }],
  });

  const texto = respuesta.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
  const entrada = respuesta.usage?.input_tokens ?? 0;
  const salida = respuesta.usage?.output_tokens ?? 0;

  await registrarUsoApi(db, {
    tenantId: datos.tenantId,
    // No sale de un caso de Vetline Ai: sale de un estudio de
    // laboratorio de Vetline Clinic. `caso_id` es nullable desde el
    // dictado (07d), que fue el primero en este caso.
    casoId: null,
    medicoAgenteId: null,
    personaId: datos.personaId,
    modelo: MODELO_LECTURA,
    tokensEntrada: entrada,
    tokensSalida: salida,
    tokensCacheEscritura: 0,
    tokensCacheLectura: 0,
    tipoConsumo: "clinico",
    disparadoPor: "usuario",
  });

  return { texto, entrada, salida, modelo: MODELO_LECTURA };
}
