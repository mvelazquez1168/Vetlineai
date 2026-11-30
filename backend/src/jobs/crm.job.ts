import cron from "node-cron";
import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { detectar, listarOportunidades, marcarContactada } from "../crm/oportunidades";
import { sembrarSugeridos } from "../crm/segmentos";
import { avisoActivo, emitirNotificacion } from "../notificaciones";
import { puedeEnviar } from "../crm/consentimientos";
import type { TipoCorreo } from "../correos";
import { moduloHabilitado } from "../tenantModulos";

// ---------------------------------------------------------------------
// EL TRABAJO NOCTURNO DEL CRM — prompt 14, §3 y §4.
//
// Dos cosas, en este orden:
//
//   1. DETECTAR oportunidades. Idempotente: correrlo dos veces no
//      duplica nada.
//   2. MANDAR los tres recordatorios comerciales que la clínica haya
//      ENCENDIDO, cada uno por `emitirNotificacion` y por lo tanto por
//      `puedeEnviar()`.
//
// A LAS 4 DE LA MAÑANA, después del análisis (3:00) y de la
// estacionalidad (3:30). La detección lee `analisis_uso_linea`, que el
// job del 13 acaba de recalcular: al revés, el CRM trabajaría sobre la
// base de ayer.
//
// ---------------------------------------------------------------------
// LOS RECORDATORIOS SALEN APAGADOS Y NO SE ENCIENDEN SOLOS
// ---------------------------------------------------------------------
//
// Son mensajes comerciales. `avisoActivo(..., false)` los lee con valor
// por omisión FALSE: una clínica que nunca tocó la pantalla de
// notificaciones no manda ninguno. Los avisos clínicos de Vetline Ai
// siguen exactamente igual, con su `true` de siempre.
//
// ---------------------------------------------------------------------
// UN MENSAJE POR CLIENTE Y POR NOCHE, EL DE MAYOR VALOR
// ---------------------------------------------------------------------
//
// El envío recorre `listarOportunidades({soloPrincipales: true})`, que es
// el mismo criterio de la bandeja y de la ficha. Sin eso, un cliente con
// tres preventivos vencidos recibiría tres WhatsApp la misma madrugada.
// ---------------------------------------------------------------------

const TIPO_POR_ORIGEN: Record<
  string,
  { aviso: Parameters<typeof avisoActivo>[2]; tipo: TipoCorreo } | undefined
> = {
  recompra: { aviso: "recompra_activo", tipo: "recompra_sugerida" },
  preventivo_por_vencer: {
    aviso: "preventivo_por_vencer_activo",
    tipo: "preventivo_por_vencer",
  },
  control_no_agendado: {
    aviso: "control_no_agendado_activo",
    tipo: "control_no_agendado",
  },
};

/**
 * Los datos del correo, desde `crm_oportunidades.datos`.
 *
 * SE VALIDA LO QUE HACE FALTA Y SE SALTEA LO QUE NO LLEGÓ. Una
 * oportunidad vieja —detectada antes de la migración 186— no tiene
 * `datos`, y armar el correo con «undefined» en el nombre de la mascota
 * es peor que no mandarlo.
 */
function datosDelCorreo(
  tipo: TipoCorreo,
  datos: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!datos) return null;
  const texto = (k: string) => (typeof datos[k] === "string" ? (datos[k] as string) : null);
  if (tipo === "recompra_sugerida") {
    const n = texto("nombrePaciente");
    const p = texto("producto");
    const f = texto("seAcaba");
    return n && p && f ? { nombrePaciente: n, producto: p, seAcaba: f } : null;
  }
  if (tipo === "preventivo_por_vencer") {
    const n = texto("nombrePaciente");
    const q = texto("que");
    const v = texto("vence");
    return n && q && v ? { nombrePaciente: n, que: q, vence: v } : null;
  }
  if (tipo === "control_no_agendado") {
    const n = texto("nombrePaciente");
    const pr = texto("propuesto");
    return n && pr ? { nombrePaciente: n, propuesto: pr, motivo: texto("motivo") } : null;
  }
  return null;
}

export interface ResultadoCrm {
  clinica: string;
  segmentos: number;
  detectadas: number;
  yaExistian: number;
  vencidas: number;
  convertidas: number;
  avisados: number;
  bloqueados: number;
  apagados: number;
}

export async function correrCrmDe(
  db: PoolClient,
  tenantId: string,
  nombre: string
): Promise<ResultadoCrm> {
  const segmentos = await sembrarSugeridos(db, tenantId);
  const d = await detectar(db, tenantId);

  // Los recordatorios: solo de las oportunidades principales, y solo de
  // los orígenes que tienen aviso definido y encendido.
  const principales = await listarOportunidades(db, tenantId, {
    estados: ["detectada"],
    soloPrincipales: true,
    limite: 500,
  });

  let avisados = 0;
  let bloqueados = 0;
  let apagados = 0;
  let sinDatos = 0;

  for (const o of principales) {
    const cfg = TIPO_POR_ORIGEN[o.origen];
    if (!cfg) continue;
    // EL VALOR POR OMISIÓN ES FALSE: ver el encabezado.
    if (!(await avisoActivo(db, tenantId, cfg.aviso, false))) {
      apagados++;
      continue;
    }
    const datosCorreo = datosDelCorreo(cfg.tipo, o.datos);
    if (!datosCorreo) {
      sinDatos++;
      continue;
    }

    // SE PREGUNTA ANTES PARA PODER CONTAR.
    //
    // `emitirNotificacion` devuelve el id del registro interno, no si el
    // envío salió: el registro se escribe IGUAL cuando está bloqueado,
    // porque la clínica tiene que poder ver que había algo para avisar y
    // por qué no salió. Así que para distinguir «avisado» de
    // «bloqueado» hay que preguntarle a `puedeEnviar` acá. Es la misma
    // función que `emitirNotificacion` usa adentro, así que las dos
    // respuestas coinciden.
    const veredicto = await puedeEnviar(db, {
      tenantId,
      propietarioId: o.propietarioId,
      pacienteId: o.pacienteId,
      finalidad: "promociones",
      tipo: cfg.tipo,
    });

    await emitirNotificacion(db, {
      tenantId,
      tipo: cfg.tipo,
      destinatarioTipo: "propietario",
      destinatarioId: o.propietarioId,
      pacienteId: o.pacienteId ?? undefined,
      asunto: o.titulo,
      contenido: `${o.titulo}. ${o.detalle ?? ""}`.trim(),
      // El tipo del parámetro depende del tipo de correo y acá llega
      // como un objeto validado campo por campo arriba.
      datosCorreo: datosCorreo as never,
    }).catch(() => undefined);

    if (veredicto.puede) {
      avisados++;
      await marcarContactada(db, tenantId, o.id, null, "Aviso automático del CRM").catch(
        () => undefined
      );
    } else {
      bloqueados++;
    }
  }
  if (sinDatos > 0) {
    console.log(
      `[crm] ${sinDatos} oportunidad(es) sin datos para armar el mensaje: son anteriores a la ` +
        `migración 186 y se avisan en la próxima detección.`
    );
  }

  return {
    clinica: nombre,
    segmentos,
    detectadas: d.detectadas,
    yaExistian: d.yaExistian,
    vencidas: d.vencidas,
    convertidas: d.convertidas,
    avisados,
    bloqueados,
    apagados,
  };
}

export async function correrCrmDeTodas(): Promise<{
  resultados: ResultadoCrm[];
  fallaron: string[];
  sinModulo: number;
}> {
  const r = await pool.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE COALESCE(s.estado, 'activa') NOT IN ('finalizada', 'ventana_purga')
      ORDER BY t.nombre`
  );

  const resultados: ResultadoCrm[] = [];
  const fallaron: string[] = [];
  let sinModulo = 0;

  for (const t of r.rows) {
    try {
      // UNA CLÍNICA QUE SOLO TIENE VETLINE AI NO VE NADA DEL CRM, y
      // tampoco se le detectan oportunidades: generarlas para una
      // clínica que no puede verlas es trabajo que nadie va a mirar.
      const tiene = await conAlcanceTenant(t.id, (db) =>
        moduloHabilitado(db, t.id, "crm")
      );
      if (!tiene) {
        sinModulo++;
        continue;
      }
      resultados.push(await conAlcanceTenant(t.id, (db) => correrCrmDe(db, t.id, t.nombre)));
    } catch (err) {
      fallaron.push(t.nombre);
      console.error(
        `[crm] no se pudo correr «${t.nombre}»:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { resultados, fallaron, sinModulo };
}

export function iniciarJobCrm(): void {
  cron.schedule("0 4 * * *", () => {
    void correrCrmDeTodas().then(({ resultados, fallaron, sinModulo }) => {
      const detectadas = resultados.reduce((a, x) => a + x.detectadas, 0);
      const avisados = resultados.reduce((a, x) => a + x.avisados, 0);
      console.log(
        `[crm] ${resultados.length} clínica(s) con CRM: ${detectadas} oportunidad(es) nueva(s), ` +
          `${avisados} aviso(s) comercial(es) enviado(s); ${sinModulo} sin el módulo` +
          (fallaron.length > 0 ? `; fallaron: ${fallaron.join(", ")}` : "")
      );
    });
  });
}
