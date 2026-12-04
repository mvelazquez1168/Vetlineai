import { PoolClient } from "pg";
// `labModelo` se llama así por el laboratorio, que fue su primer uso;
// desde acá lo usa también el informe del cliente. Ver su encabezado:
// el renombre quedó pendiente a propósito, para no chocar con la rama
// que trabaja sobre la receta.
import { llamarModeloLab } from "../expediente/labModelo";
import { registrarBorrador } from "./publicaciones";

// ---------------------------------------------------------------------
// EL INFORME DE LA VISITA EN LENGUAJE SIMPLE — fase 2, punto 1.
//
// ---------------------------------------------------------------------
// EL BORRADOR NO SE GENERA AL CERRAR LA ATENCIÓN
// ---------------------------------------------------------------------
//
// Parece lo natural —«al cerrar una atención, se genera un borrador»— y
// sería un defecto. Cerrar una atención es una transacción que ya hace
// mucho: descarga insumos, arma la cuenta, firma la receta, registra
// cinco interacciones del CRM. Meterle adentro una llamada al modelo de
// diez a treinta segundos deja esa transacción abierta y quieta todo ese
// tiempo, que es exactamente la alerta de `idle in transaction` que ya
// costó un rediseño (ver `alcanceTenant.ts`).
//
// Entonces el cierre crea la FILA VACÍA —y con ella la pieza aparece en
// el panel «Para la app del cliente» como pendiente, que es lo que el
// médico tiene que ver— y el borrador se pide aparte, con un botón, en
// su propia solicitud: leer, cerrar la transacción, llamar al modelo,
// escribir en una transacción corta.
//
// ---------------------------------------------------------------------
// CUATRO BLOQUES, Y EL MODELO DEVUELVE JSON
// ---------------------------------------------------------------------
//
// Pedirle prosa y después partirla por títulos es cómo se llega a que un
// informe no tenga «Llame a la clínica si…» porque el modelo escribió
// «Cuándo llamarnos». Con JSON, o están los cuatro campos o la respuesta
// no se puede interpretar y se dice.
// ---------------------------------------------------------------------

export interface InformeDeLaVisita {
  id: string;
  atencionId: string;
  pacienteId: string;
  queEncontramos: string;
  queHacemos: string;
  cuandoLlamar: string;
  proximoControl: string;
  generadoConIa: boolean;
  revisadoNombre: string | null;
  actualizadoEn: string;
}

function aInforme(f: Record<string, unknown>): InformeDeLaVisita {
  return {
    id: String(f.id),
    atencionId: String(f.atencion_id),
    pacienteId: String(f.paciente_id),
    queEncontramos: String(f.que_encontramos ?? ""),
    queHacemos: String(f.que_hacemos ?? ""),
    cuandoLlamar: String(f.cuando_llamar ?? ""),
    proximoControl: String(f.proximo_control ?? ""),
    generadoConIa: f.generado_con_ia === true,
    revisadoNombre: (f.revisado_nombre as string) ?? null,
    actualizadoEn: String(f.actualizado_en),
  };
}

const COLUMNAS = `id, atencion_id, paciente_id, que_encontramos, que_hacemos, cuando_llamar,
                  proximo_control, generado_con_ia, revisado_nombre, actualizado_en::text`;

/**
 * Crea la fila vacía del informe y su publicación en borrador.
 *
 * La llama el cierre de la atención, en su misma transacción. Es
 * idempotente: cerrar dos veces no crea dos informes ni despublica el
 * que ya estaba publicado.
 */
export async function asegurarInforme(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<string | null> {
  const a = await db.query<{ paciente_id: string; propietario_id: string | null }>(
    `SELECT a.paciente_id, p.propietario_id
       FROM atenciones a JOIN pacientes p ON p.id = a.paciente_id
      WHERE a.id = $1 AND a.tenant_id = $2`,
    [atencionId, tenantId]
  );
  const fila = a.rows[0];
  if (!fila) return null;

  const r = await db.query<{ id: string }>(
    `INSERT INTO app_cli_informes (tenant_id, atencion_id, paciente_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (atencion_id) DO UPDATE SET actualizado_en = app_cli_informes.actualizado_en
     RETURNING id`,
    [tenantId, atencionId, fila.paciente_id]
  );
  const informeId = r.rows[0].id;
  await registrarBorrador(db, {
    tenantId,
    tipo: "informe",
    referenciaId: informeId,
    pacienteId: fila.paciente_id,
    propietarioId: fila.propietario_id,
  });
  return informeId;
}

export async function verInforme(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<InformeDeLaVisita | null> {
  const r = await db.query(
    `SELECT ${COLUMNAS} FROM app_cli_informes WHERE tenant_id = $1 AND atencion_id = $2`,
    [tenantId, atencionId]
  );
  return r.rows[0] ? aInforme(r.rows[0]) : null;
}

export async function verInformePorId(
  db: PoolClient,
  informeId: string
): Promise<InformeDeLaVisita | null> {
  const r = await db.query(`SELECT ${COLUMNAS} FROM app_cli_informes WHERE id = $1`, [informeId]);
  return r.rows[0] ? aInforme(r.rows[0]) : null;
}

export interface TextoDelInforme {
  queEncontramos: string;
  queHacemos: string;
  cuandoLlamar: string;
  proximoControl: string;
}

/**
 * Guarda lo que el médico escribió o corrigió.
 *
 * `revisado_por` se escribe SIEMPRE que alguien guarda, aunque el texto
 * venga del modelo sin un solo cambio: lo que la app muestra es
 * «Resumen revisado y publicado por la Dra. …», y eso solo es verdad si
 * una persona lo abrió y lo dejó pasar. Guardar ES revisar.
 */
export async function guardarInforme(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  texto: TextoDelInforme,
  persona: { id: string | null; nombre: string | null },
  generadoConIa?: boolean
): Promise<InformeDeLaVisita | null> {
  await db.query(
    `UPDATE app_cli_informes
        SET que_encontramos = $3, que_hacemos = $4, cuando_llamar = $5, proximo_control = $6,
            revisado_por = $7, revisado_nombre = $8,
            generado_con_ia = COALESCE($9, generado_con_ia),
            actualizado_en = now()
      WHERE tenant_id = $1 AND atencion_id = $2`,
    [
      tenantId,
      atencionId,
      texto.queEncontramos.trim(),
      texto.queHacemos.trim(),
      texto.cuandoLlamar.trim(),
      texto.proximoControl.trim(),
      persona.id,
      persona.nombre,
      generadoConIa ?? null,
    ]
  );
  return verInforme(db, tenantId, atencionId);
}

/** Un informe vacío no se publica: sería mandarle una hoja en blanco. */
export function estaCompleto(i: TextoDelInforme): boolean {
  return i.queEncontramos.trim() !== "" && i.queHacemos.trim() !== "";
}

// =====================================================================
// EL BORRADOR CON IA
// =====================================================================

interface DatosDeLaVisita {
  paciente: string;
  especie: string | null;
  motivo: string | null;
  anamnesis: string | null;
  examen: string | null;
  evaluacion: string | null;
  plan: string | null;
  indicaciones: string | null;
  diagnosticos: string[];
  medicamentos: string[];
  controlFecha: string | null;
  controlMotivo: string | null;
  telefonoClinica: string | null;
}

export async function datosDeLaVisita(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<DatosDeLaVisita | null> {
  const r = await db.query<{
    paciente: string;
    especie: string | null;
    motivo_consulta: string | null;
    anamnesis: string | null;
    examen_general: string | null;
    evaluacion: string | null;
    plan_tratamiento: string | null;
    indicaciones_cliente: string | null;
    control_fecha: string | null;
    control_motivo: string | null;
    telefono: string | null;
  }>(
    `SELECT pa.nombre AS paciente, pa.especie,
            a.motivo_consulta, a.anamnesis, a.examen_general, a.evaluacion,
            a.plan_tratamiento, a.indicaciones_cliente,
            a.control_fecha::text, a.control_motivo, t.telefono
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
       JOIN tenants t ON t.id = a.tenant_id
      WHERE a.id = $1 AND a.tenant_id = $2`,
    [atencionId, tenantId]
  );
  const f = r.rows[0];
  if (!f) return null;

  const dx = await db.query<{ nombre: string }>(
    `SELECT COALESCE(d.descripcion, '') AS nombre
       FROM exp_diagnosticos d WHERE d.atencion_id = $1 ORDER BY d.creado_en`,
    [atencionId]
  );

  const meds = await db.query<{ nombre: string }>(
    `SELECT COALESCE(ri.nombre_impreso, m.nombre, ri.texto_libre, '') AS nombre
       FROM recetas r
       JOIN receta_items ri ON ri.receta_id = r.id
       LEFT JOIN medicamentos m ON m.id = ri.medicamento_id
      WHERE r.atencion_id = $1 AND r.estado = 'emitida'
      ORDER BY ri.orden`,
    [atencionId]
  );

  return {
    paciente: f.paciente,
    especie: f.especie,
    motivo: f.motivo_consulta,
    anamnesis: f.anamnesis,
    examen: f.examen_general,
    evaluacion: f.evaluacion,
    plan: f.plan_tratamiento,
    indicaciones: f.indicaciones_cliente,
    diagnosticos: dx.rows.map((d) => d.nombre).filter((x) => x.trim() !== ""),
    medicamentos: meds.rows.map((m) => m.nombre).filter((x) => x.trim() !== ""),
    controlFecha: f.control_fecha,
    controlMotivo: f.control_motivo,
    telefonoClinica: f.telefono,
  };
}

/**
 * La instrucción al modelo.
 *
 * TRES COSAS QUE ESTÁN ACÁ A PROPÓSITO:
 *
 *   1. **«usted», nunca «vos» ni «tú».** Todo el producto habla de
 *      usted y un informe que tutee al cliente se nota;
 *   2. **no inventar.** El modelo traduce lo que el médico escribió; si
 *      un bloque no tiene de dónde salir, va vacío. Un «cuándo llamar»
 *      inventado por un modelo es exactamente el peor lugar para
 *      inventar;
 *   3. **no diagnosticar ni pronosticar.** El modelo reescribe, no
 *      opina. «Es probable que mejore en tres días» no lo dijo el
 *      médico.
 */
export function promptDelInforme(d: DatosDeLaVisita): string {
  const campo = (etiqueta: string, valor: string | null | undefined) =>
    valor && valor.trim() !== "" ? `${etiqueta}: ${valor.trim()}\n` : "";

  return [
    "Sos el asistente de redacción de una clínica veterinaria. Tu tarea es TRADUCIR lo que el",
    "médico escribió en el expediente a un resumen que el dueño de la mascota pueda entender.",
    "",
    "REGLAS, en orden de importancia:",
    "1. NO INVENTES NADA. Solo reformulás lo que está abajo. Si un bloque no tiene de dónde",
    "   salir, devolvelo como cadena vacía. Es preferible un bloque vacío que uno inventado.",
    "2. NO diagnostiques, no pronostiques y no agregues recomendaciones que el médico no escribió.",
    "3. Escribí EN ESPAÑOL y tratando al dueño de USTED. Nunca «vos» ni «tú».",
    "4. Sin tecnicismos. Si tenés que usar uno porque no hay otra palabra, explicalo entre",
    "   paréntesis la primera vez.",
    "5. Frases cortas. Nada de «se procedió a».",
    "",
    "Devolvé SOLO un objeto JSON con estas cuatro claves y nada más —sin ```, sin explicación:",
    '{"queEncontramos":"...","queHacemos":"...","cuandoLlamar":"...","proximoControl":"..."}',
    "",
    "  · queEncontramos: qué le pasa a la mascota, en una o dos frases.",
    "  · queHacemos: el tratamiento y qué tiene que hacer el dueño en casa.",
    "  · cuandoLlamar: las señales concretas por las que tiene que llamar a la clínica.",
    "    Si el médico no escribió ninguna, dejalo vacío.",
    "  · proximoControl: cuándo hay que volver. Si no hay control indicado, dejalo vacío.",
    "",
    "LA VISITA:",
    "",
    campo("Mascota", `${d.paciente}${d.especie ? ` (${d.especie})` : ""}`),
    campo("Motivo de la consulta", d.motivo),
    campo("Lo que contó el dueño", d.anamnesis),
    campo("Examen", d.examen),
    campo("Evaluación del médico", d.evaluacion),
    campo("Diagnósticos", d.diagnosticos.join("; ")),
    campo("Plan de tratamiento", d.plan),
    campo("Indicaciones que el médico escribió para el cliente", d.indicaciones),
    campo("Medicamentos recetados", d.medicamentos.join("; ")),
    campo("Control indicado", [d.controlFecha, d.controlMotivo].filter(Boolean).join(" — ")),
  ].join("\n");
}

export class RespuestaIlegible extends Error {
  constructor() {
    super(
      "El modelo no devolvió un informe interpretable. Escriba el resumen a mano o vuelva a intentarlo."
    );
    this.name = "RespuestaIlegible";
  }
}

/**
 * Interpreta la respuesta del modelo.
 *
 * Tolera que venga envuelta en ``` —pasa— pero NO tolera que falte una
 * clave: si el modelo devolvió otra cosa, se dice y el médico escribe a
 * mano. Rellenar los huecos con texto nuestro sería poner palabras en
 * boca de la clínica.
 */
export function interpretarRespuesta(texto: string): TextoDelInforme {
  const limpio = texto
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  let crudo: unknown;
  try {
    crudo = JSON.parse(limpio);
  } catch {
    throw new RespuestaIlegible();
  }
  if (!crudo || typeof crudo !== "object") throw new RespuestaIlegible();
  const o = crudo as Record<string, unknown>;
  const leer = (k: string): string => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  const salida = {
    queEncontramos: leer("queEncontramos"),
    queHacemos: leer("queHacemos"),
    cuandoLlamar: leer("cuandoLlamar"),
    proximoControl: leer("proximoControl"),
  };
  // Los dos primeros son los que hacen que el informe sirva de algo.
  if (salida.queEncontramos === "" && salida.queHacemos === "") throw new RespuestaIlegible();
  return salida;
}

/**
 * Pide el borrador al modelo.
 *
 * NO ESCRIBE NADA: devuelve el texto y quien la llama decide. Es lo que
 * permite que la ruta cierre su transacción antes de llamar —la llamada
 * tarda— y la abra de nuevo, corta, para guardar.
 */
export async function pedirBorradorAlModelo(
  db: PoolClient,
  datos: { tenantId: string; personaId: string | null; atencionId: string }
): Promise<TextoDelInforme> {
  const visita = await datosDeLaVisita(db, datos.tenantId, datos.atencionId);
  if (!visita) throw new Error("Esa atención no existe en esta clínica.");
  const salida = await llamarModeloLab(
    db,
    {
      tenantId: datos.tenantId,
      personaId: datos.personaId,
      funcion: "informe_para_el_cliente",
      maxTokens: 900,
    },
    promptDelInforme(visita)
  );
  return interpretarRespuesta(salida.texto);
}
