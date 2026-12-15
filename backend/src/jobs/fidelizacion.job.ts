import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { hoyEnLaClinica } from "../fecha";
import { moduloHabilitado } from "../tenantModulos";
import { emitirNotificacion } from "../notificaciones";
import { crearTarea } from "../crm/tareas";
import { clientesEnRiesgo } from "../crm/indicadores";
import {
  conciliarConversiones,
  ejecutarPasosDelDia,
  inscribir,
} from "../fidelizacion/motor";
import { parametros, programa, sembrarProgramas } from "../fidelizacion/programas";
import { pedirEncuesta } from "../fidelizacion/encuestas";
import { clasificarComentario, escalarVencidos } from "../fidelizacion/voz";
import { crearToken, enlacePublico } from "../publico/tokens";
import { avisosDePaquetes } from "../fidelizacion/avisosPaquetes";
import { vencerLosQueCorresponden } from "../fidelizacion/operacionesPaquetes";
import { calificarYOtorgar, vencerBeneficios } from "../fidelizacion/referidos";
import { vencerPremios } from "../appCliente/retos";
import {
  otorgarBeneficioDePrograma,
  textoDelBeneficioDePrograma,
} from "../fidelizacion/costoDeBeneficios";
import type { TipoCorreo } from "../correos";
import { programar } from "./reloj";
import { nombreDePila } from "../nombreDePila";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO } from "../finanzas/lineaDelCargo";

// ---------------------------------------------------------------------
// EL TRABAJO NOCTURNO DE FIDELIZACIÓN — prompt 15a.
//
// A LAS 4:30, después del CRM (4:00). El orden importa: la recuperación
// se dispara con el indicador de riesgo del 14, y el 14 recalcula a las
// 4:00. Al revés, el 15a trabajaría sobre el riesgo de ayer.
//
// ES IDEMPOTENTE, como el del 14 y por lo mismo: `clave_dedupe` con
// índice único parcial sobre las inscripciones activas. Correrlo dos
// veces no inscribe dos veces ni manda dos mensajes.
//
// ---------------------------------------------------------------------
// LO QUE HACE, EN ORDEN
// ---------------------------------------------------------------------
//
//  1. inscribe lo nuevo (riesgo alto, primera visita, aniversario);
//  2. ejecuta los pasos que vencen hoy, reevaluando las exclusiones;
//  3. liga las conversiones;
//  4. pide las encuestas de las visitas que ya esperaron sus horas;
//  5. clasifica los comentarios que llegaron sin clasificar;
//  6. escala lo que venció sin respuesta.
//
// El paso 5 y el 6 están al final a propósito: los dos pueden fallar
// —el 5 llama al modelo y puede no haber crédito— y ninguno de los dos
// debe impedir que los mensajes del día salgan.
// ---------------------------------------------------------------------

export interface ResultadoFidelizacion {
  clinica: string;
  programasSembrados: number;
  inscritosRecuperacion: number;
  inscritosBienvenida: number;
  inscritosAniversario: number;
  pasosEnviados: number;
  pasosOmitidos: number;
  tareasCreadas: number;
  convertidas: number;
  encuestasPedidas: number;
  comentariosClasificados: number;
  escalados: number;
  // Lo del 15b. Va en ESTE job y no en uno nuevo: es el mismo módulo y
  // la misma corrida nocturna, y dos jobs de fidelización serían dos
  // lugares donde mirar por qué un aviso no salió.
  paquetesVencidos: number;
  creditosPorVencimiento: number;
  avisosDePaquete: number;
  referidosPremiados: number;
  beneficiosVencidos: number;
  /** Premios de Comparte y gana que pasaron su fecha (17b). */
  premiosVencidos: number;
  /** Beneficios de programa otorgados al salir el mensaje (§9 del 15a). */
  beneficiosOtorgados: number;
}

/** El tipo de correo de cada programa. */
const CORREO_POR_PROGRAMA: Record<string, TipoCorreo> = {
  recuperacion: "recuperacion_cliente",
  bienvenida: "bienvenida_cliente",
  aniversario: "aniversario_cliente",
  etapa_vida: "cambio_etapa_vida",
  fallecimiento: "condolencia",
  nps: "encuesta_satisfaccion",
};

export async function correrFidelizacionDe(
  db: PoolClient,
  tenantId: string,
  nombre: string
): Promise<ResultadoFidelizacion> {
  const sembrados = await sembrarProgramas(db, tenantId);
  const p = await parametros(db, tenantId);

  // -------------------------------------------------------------------
  // 1a. RECUPERACIÓN: el riesgo alto del 14.
  //
  // `clientesEnRiesgo` ES LA MISMA FUNCIÓN que usa la bandeja del día,
  // con el mismo criterio —tres visitas mínimo y 3× su propio
  // intervalo—. Un cliente con «sin historial suficiente» no entra, y
  // eso viene gratis: la función ya los excluye.
  // -------------------------------------------------------------------
  let inscritosRecuperacion = 0;
  const mesDeLaClinica = (await hoyEnLaClinica(db, tenantId)).slice(0, 7);
  const progRec = await programa(db, tenantId, "recuperacion");
  if (progRec.activo) {
    const enRiesgo = await clientesEnRiesgo(db, tenantId, 200);
    for (const c of enRiesgo) {
      // EL NO REINGRESO: ni antes del plazo general, ni nunca si dijo
      // que no le interesa.
      const reciente = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM fid_inscripciones
          WHERE tenant_id = $1 AND propietario_id = $2 AND tipo = 'recuperacion'
            AND (
              (cerrada_en IS NOT NULL AND cerrada_en > now() - ($3::int || ' months')::interval)
              OR (motivo_corte IN ('no_le_interesa', 'se_mudo')
                  AND cerrada_en > now() - ($4::int || ' months')::interval)
              OR estado = 'activa'
            )`,
        [
          tenantId,
          c.propietarioId,
          p.recuperacionNoReingresoMeses,
          p.recuperacionNoInteresaMeses,
        ]
      );
      if (reciente.rows[0].n !== "0") continue;

      const r = await inscribir(db, tenantId, {
        tipo: "recuperacion",
        propietarioId: c.propietarioId,
        // EL MES DE LA CLÍNICA (D-010): con el del servidor, el último
        // día del mes después de las 18:00 de Costa Rica la clave
        // cambiaba de mes y el mismo cliente se podía volver a
        // inscribir.
        claveDedupe: `recuperacion:${c.propietarioId}:${mesDeLaClinica}`,
        finalidad: "salud",
      });
      if (r.inscripcion) inscritosRecuperacion++;
    }
  }

  // -------------------------------------------------------------------
  // 1b. BIENVENIDA: la primera visita PAGADA de un cliente nuevo.
  //
  // «PAGADA» y no «agendada»: el prompt lo pide así, y tiene sentido —
  // alguien que agendó y no vino no es un cliente nuevo todavía.
  //
  // Y EL CLIENTE ES EL CANÓNICO: uno que ya existía y se unificó NO es
  // nuevo. Por eso el filtro excluye los absorbidos y mira la primera
  // cuenta cobrada del sobreviviente.
  // -------------------------------------------------------------------
  let inscritosBienvenida = 0;
  const progBien = await programa(db, tenantId, "bienvenida");
  if (progBien.activo) {
    const nuevos = await db.query<{ propietario_id: string; paciente_id: string | null }>(
      `WITH primera AS (
         SELECT cu.propietario_id, min(cu.cerrada_en) AS cuando
           FROM vta_cuentas cu
          WHERE cu.tenant_id = $1 AND cu.estado = 'cobrada' AND cu.propietario_id IS NOT NULL
          GROUP BY 1
       )
       SELECT pr.id AS propietario_id,
              (SELECT pa.id FROM pacientes pa
                WHERE pa.propietario_id = pr.id AND COALESCE(pa.estado,'activo') = 'activo'
                ORDER BY pa.creado_en LIMIT 1) AS paciente_id
         FROM primera pm
         JOIN propietarios pr ON pr.id = pm.propietario_id
        WHERE pr.unificado_hacia_id IS NULL
          AND pm.cuando > now() - interval '2 days'`,
      [tenantId]
    );
    for (const n of nuevos.rows) {
      const r = await inscribir(db, tenantId, {
        tipo: "bienvenida",
        propietarioId: n.propietario_id,
        pacienteId: n.paciente_id,
        claveDedupe: `bienvenida:${n.propietario_id}`,
        finalidad: "salud",
      });
      if (r.inscripcion) inscritosBienvenida++;
    }
  }

  // -------------------------------------------------------------------
  // 1c. ANIVERSARIO: la fecha de la primera visita, cada año.
  // -------------------------------------------------------------------
  let inscritosAniversario = 0;
  const progAni = await programa(db, tenantId, "aniversario");
  if (progAni.activo) {
    const aniversarios = await db.query<{
      propietario_id: string;
      paciente_id: string | null;
      anios: number;
    }>(
      `WITH primera AS (
         SELECT cu.propietario_id, min(cu.cerrada_en)::date AS cuando
           FROM vta_cuentas cu
          WHERE cu.tenant_id = $1 AND cu.estado = 'cobrada' AND cu.propietario_id IS NOT NULL
          GROUP BY 1
       )
       SELECT pr.id AS propietario_id,
              (SELECT pa.id FROM pacientes pa
                WHERE pa.propietario_id = pr.id AND COALESCE(pa.estado,'activo') = 'activo'
                ORDER BY pa.creado_en LIMIT 1) AS paciente_id,
              EXTRACT(year FROM age(pm.cuando))::int AS anios
         FROM primera pm
         JOIN propietarios pr ON pr.id = pm.propietario_id
        WHERE pr.unificado_hacia_id IS NULL
          AND EXTRACT(month FROM pm.cuando) = EXTRACT(month FROM CURRENT_DATE)
          AND EXTRACT(day FROM pm.cuando) = EXTRACT(day FROM CURRENT_DATE)
          AND age(pm.cuando) >= interval '1 year'`,
      [tenantId]
    );
    for (const a of aniversarios.rows) {
      const r = await inscribir(db, tenantId, {
        tipo: "aniversario",
        propietarioId: a.propietario_id,
        pacienteId: a.paciente_id,
        claveDedupe: `aniversario:${a.propietario_id}:${new Date().getUTCFullYear()}`,
        finalidad: "promociones",
      });
      if (r.inscripcion) inscritosAniversario++;
    }
  }

  // -------------------------------------------------------------------
  // 2. LOS PASOS DEL DÍA.
  // -------------------------------------------------------------------
  let tareasCreadas = 0;
  let beneficiosOtorgados = 0;
  const pasos = await ejecutarPasosDelDia(db, tenantId, async (ctx) => {
    const pasoConfig = (ctx.config.pasos ?? []).filter((x) => x.activo)[ctx.paso - 1];
    const datosCliente = await db.query<{ cliente: string; mascota: string | null; clinica: string }>(
      `SELECT p.nombre AS cliente,
              (SELECT pa.nombre FROM pacientes pa WHERE pa.id = $3) AS mascota,
              (SELECT t.nombre FROM tenants t WHERE t.id = $1) AS clinica
         FROM propietarios p WHERE p.id = $2`,
      [tenantId, ctx.propietarioId, ctx.pacienteId]
    );
    const d = datosCliente.rows[0];

    if (pasoConfig.accion === "tarea") {
      // EL PASO 3 DE LA RECUPERACIÓN ES UNA LLAMADA, no un mensaje. Y
      // la tarea lleva el GUION: quien llama no tiene que improvisar.
      const tareaId = await crearTarea(db, tenantId, null, {
        propietarioId: ctx.propietarioId,
        pacienteId: ctx.pacienteId,
        titulo: aplicar(pasoConfig.plantilla, d),
        detalle: pasoConfig.guion ? aplicar(pasoConfig.guion, d) : null,
        vence: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
        origen: `fid_${ctx.tipo}`,
      });
      tareasCreadas++;
      return { resultado: "tarea", tareaId };
    }

    // EL ENLACE: solo los pasos que lo piden crean token. El del día 3
    // de la bienvenida lo necesita; el del día 1 no.
    let enlace = "";
    if (pasoConfig.plantilla.includes("{{enlace}}")) {
      const t = await crearToken(db, tenantId, {
        tipo: ctx.tipo === "bienvenida" && ctx.paso === 2 ? "seguimiento_dia3" : "voz",
        propietarioId: ctx.propietarioId,
        pacienteId: ctx.pacienteId,
        datos: { programa: ctx.tipo, paso: ctx.paso },
      });
      enlace = enlacePublico(
        ctx.tipo === "bienvenida" && ctx.paso === 2 ? "seguimiento_dia3" : "voz",
        t.token
      );
    }

    // EL BENEFICIO SE OTORGA AL SALIR EL MENSAJE, no al inscribir: si el
    // cliente quedo excluido —sin consentimiento, tope del mes, mascota
    // de baja— nunca recibio la promesa. Y queda REGISTRADO, para que la
    // caja pueda aplicarlo y el tablero del 15a pueda decir lo que
    // costo (§9).
    const otorgado = await otorgarBeneficioDePrograma(db, tenantId, {
      inscripcionId: ctx.inscripcionId,
      propietarioId: ctx.propietarioId,
      beneficio: ctx.config.beneficio,
    });
    const textoBeneficio = otorgado
      ? otorgado.texto
      : ctx.config.beneficio?.activo
        ? // Ya se le habia otorgado en una corrida anterior: el texto
          // sigue valiendo, el beneficio no se duplica.
          textoDelBeneficioDePrograma(ctx.config.beneficio)
        : "";
    if (otorgado) beneficiosOtorgados++;

    const cuerpo = aplicar(pasoConfig.plantilla, d, { enlace, beneficio: textoBeneficio });
    const asunto = aplicar(pasoConfig.asunto ?? cuerpo.slice(0, 60), d, {
      enlace,
      beneficio: textoBeneficio,
    });

    const notificacionId = await emitirNotificacion(db, {
      automatico: true,
      tenantId,
      tipo: CORREO_POR_PROGRAMA[ctx.tipo] ?? "bienvenida_cliente",
      destinatarioTipo: "propietario",
      destinatarioId: ctx.propietarioId,
      pacienteId: ctx.pacienteId ?? undefined,
      asunto,
      contenido: cuerpo,
      datosCorreo: {
        nombreCliente: nombreDePila(d.cliente),
        nombrePaciente: d.mascota ?? "su mascota",
        cuerpo,
        enlace: enlace || null,
      } as never,
    });

    return { resultado: "enviado", notificacionId };
  });

  // -------------------------------------------------------------------
  // 3. LAS CONVERSIONES.
  // -------------------------------------------------------------------
  const convertidas = await conciliarConversiones(db, tenantId);

  // -------------------------------------------------------------------
  // 4. LAS ENCUESTAS.
  //
  // Las visitas CERRADAS Y COBRADAS que ya esperaron sus horas. La
  // espera es una política: preguntar mientras el cliente todavía está
  // en la sala mide el momento, no la experiencia.
  // -------------------------------------------------------------------
  let encuestasPedidas = 0;
  const progNps = await programa(db, tenantId, "nps");
  if (progNps.activo) {
    const visitas = await db.query<{
      propietario_id: string;
      paciente_id: string;
      atencion_id: string;
      medico_id: string | null;
      servicio: string | null;
      linea: string | null;
    }>(
      `SELECT DISTINCT ON (a.id)
              pa.propietario_id, pa.id AS paciente_id, a.id AS atencion_id,
              a.medico_id, a.tipo_consulta AS servicio,
              -- LA REGLA UNICA. Leia la columna del cargo, que lo importado
              -- no tiene: la encuesta de una atencion vieja salia sin
              -- linea y el programa que depende de la linea no disparaba.
              (SELECT ${LINEA_DEL_CARGO} FROM vta_cargos c
                 ${JOIN_LINEA_DEL_CARGO}
                WHERE c.origen_id = a.id AND c.anulado_en IS NULL LIMIT 1) AS linea
         FROM atenciones a
         JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1
          AND a.estado = 'cerrada'
          AND pa.propietario_id IS NOT NULL
          AND a.cerrada_en < now() - ($2::int || ' hours')::interval
          AND a.cerrada_en > now() - interval '3 days'
          -- COBRADA: el prompt pide cerrada Y cobrada.
          AND EXISTS (
            SELECT 1 FROM vta_cargos c
              JOIN vta_cuentas cu ON cu.id = c.cuenta_id
             WHERE c.origen_id = a.id AND cu.estado = 'cobrada'
          )
          -- Y QUE NO SE LE HAYA PREGUNTADO YA POR ESTA VISITA.
          AND NOT EXISTS (
            SELECT 1 FROM visita_calificaciones v
             WHERE v.tenant_id = $1 AND v.atencion_id = a.id
          )`,
      [tenantId, p.npsHorasEspera]
    );

    for (const v of visitas.rows) {
      const pedido = await pedirEncuesta(db, tenantId, {
        propietarioId: v.propietario_id,
        pacienteId: v.paciente_id,
        atencionId: v.atencion_id,
        medicoId: v.medico_id,
        servicio: v.servicio,
        lineaNegocio: v.linea,
      });
      if (!pedido.enlace) continue;

      const datosCliente = await db.query<{ cliente: string; mascota: string; clinica: string }>(
        `SELECT p.nombre AS cliente, pa.nombre AS mascota,
                (SELECT t.nombre FROM tenants t WHERE t.id = $1) AS clinica
           FROM propietarios p JOIN pacientes pa ON pa.id = $3
          WHERE p.id = $2`,
        [tenantId, v.propietario_id, v.paciente_id]
      );
      const d = datosCliente.rows[0];
      const pasoNps = (progNps.configuracion.pasos ?? [])[0];
      const cuerpo = aplicar(pasoNps?.plantilla ?? "", d, { enlace: pedido.enlace });

      await emitirNotificacion(db, {
        automatico: true,
        tenantId,
        tipo: "encuesta_satisfaccion",
        destinatarioTipo: "propietario",
        destinatarioId: v.propietario_id,
        pacienteId: v.paciente_id,
        asunto: aplicar(pasoNps?.asunto ?? "¿Cómo le fue?", d),
        contenido: cuerpo,
        datosCorreo: {
          nombreCliente: nombreDePila(d.cliente),
          nombrePaciente: d.mascota,
          cuerpo,
          enlace: pedido.enlace,
        } as never,
      }).catch(() => undefined);
      encuestasPedidas++;
    }
  }

  // -------------------------------------------------------------------
  // 5. LOS COMENTARIOS SIN CLASIFICAR.
  // -------------------------------------------------------------------
  let comentariosClasificados = 0;
  const sinClasificar = await db.query<{ id: string }>(
    `SELECT id FROM voz_cliente
      WHERE tenant_id = $1 AND ia_en IS NULL
      ORDER BY creado_en LIMIT 50`,
    [tenantId]
  );
  for (const c of sinClasificar.rows) {
    try {
      await clasificarComentario(db, tenantId, c.id);
      comentariosClasificados++;
    } catch (err) {
      // SIN CRÉDITO NO SE CORTA EL JOB. El comentario queda sin
      // clasificar y se vuelve a intentar mañana; lo que no puede pasar
      // es que los mensajes del día no salgan por esto.
      console.error(
        `[fidelizacion] no se pudo clasificar ${c.id}:`,
        err instanceof Error ? err.message : err
      );
      break;
    }
  }

  // -------------------------------------------------------------------
  // 6. LO VENCIDO SIN RESPONDER.
  // -------------------------------------------------------------------
  const escalados = await escalarVencidos(db, tenantId);

  // --- LO DEL 15b, en este orden y por este motivo -------------------
  //
  //  7. VENCER los paquetes primero: el aviso de «por vencer» no tiene
  //     que salir para uno que ya venció hoy.
  //  8. LOS AVISOS después, sobre el estado ya resuelto.
  //  9. CALIFICAR los referidos: mira cobros, que no dependen de nada
  //     de arriba.
  // 10. VENCER los beneficios al final: uno que vence hoy ya tuvo su
  //     chance de aplicarse.
  const vencimientos = await vencerLosQueCorresponden(db, tenantId);
  const avisosPaq = await avisosDePaquetes(db, tenantId);
  const referidos = await calificarYOtorgar(db, tenantId);
  const beneficios = await vencerBeneficios(db, tenantId);

  // 11. Y LOS PREMIOS DE COMPARTE Y GANA (17b), con el mismo criterio
  //     que los beneficios: al final, porque uno que vence hoy ya tuvo
  //     su chance de canjearse.
  //
  //     SIN ESTO, UN PREMIO VENCIDO SEGUÍA DICIENDO «Disponible» en la
  //     app hasta que alguien intentara canjearlo en el mostrador. El
  //     canje lo rechaza igual —comprueba la fecha— pero enterarse
  //     frente al cajero es la peor forma de enterarse.
  const premios = await vencerPremios(db, tenantId, await hoyEnLaClinica(db, tenantId));

  return {
    clinica: nombre,
    programasSembrados: sembrados,
    inscritosRecuperacion,
    inscritosBienvenida,
    inscritosAniversario,
    pasosEnviados: pasos.filter((x) => x.resultado === "enviado").length,
    pasosOmitidos: pasos.filter((x) => x.resultado === "omitido").length,
    tareasCreadas,
    convertidas,
    encuestasPedidas,
    comentariosClasificados,
    escalados,
    paquetesVencidos: vencimientos.vencidos,
    creditosPorVencimiento: vencimientos.creditosOtorgados,
    avisosDePaquete:
      avisosPaq.saldoBajo + avisosPaq.porVencer + avisosPaq.sesionProgramada + avisosPaq.agotado,
    referidosPremiados: referidos.premiados,
    beneficiosVencidos: beneficios.beneficios + beneficios.creditos,
    premiosVencidos: premios,
    beneficiosOtorgados,
  };
}

/** Reemplaza las variables de una plantilla. */
function aplicar(
  texto: string,
  d: { cliente: string; mascota: string | null; clinica: string },
  extra: { enlace?: string; beneficio?: string } = {}
): string {
  return texto
    .replace(/\{\{cliente\}\}/g, d.cliente)
    .replace(/\{\{mascota\}\}/g, d.mascota ?? "su mascota")
    .replace(/\{\{clinica\}\}/g, d.clinica)
    .replace(/\{\{enlace\}\}/g, extra.enlace ?? "")
    // «{{beneficio}}» ERA UNA VARIABLE QUE NADIE RESOLVIA (defecto real,
    // revision de la tarde del 2026-11-30). Tres de las plantillas por
    // omision la traen —bienvenida, aniversario, cumpleanos— y caia en
    // el borrado de abajo, asi que la clinica configuraba «10 % en la
    // consulta de chequeo», el correo salia sin esa frase y nadie se
    // enteraba. Apagado se borra, que es lo correcto; encendido viaja.
    .replace(/\{\{beneficio\}\}/g, extra.beneficio ?? "")
    // LAS VARIABLES QUE NO SE PUEDEN RESOLVER SE BORRAN, no se dejan
    // crudas: «{{pendiente}}» en un WhatsApp al cliente es peor que una
    // frase incompleta.
    .replace(/\{\{[a-z_]+\}\}/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export async function correrFidelizacionDeTodas(): Promise<{
  resultados: ResultadoFidelizacion[];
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

  const resultados: ResultadoFidelizacion[] = [];
  const fallaron: string[] = [];
  let sinModulo = 0;

  for (const t of r.rows) {
    try {
      const tiene = await conAlcanceTenant(t.id, (db) => moduloHabilitado(db, t.id, "crm"));
      if (!tiene) {
        sinModulo++;
        continue;
      }
      resultados.push(
        await conAlcanceTenant(t.id, (db) => correrFidelizacionDe(db, t.id, t.nombre))
      );
    } catch (err) {
      fallaron.push(t.nombre);
      console.error(
        `[fidelizacion] no se pudo correr «${t.nombre}»:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { resultados, fallaron, sinModulo };
}

export function iniciarJobFidelizacion(): void {
  programar("30 4 * * *", () => {
    void correrFidelizacionDeTodas().then(({ resultados, fallaron, sinModulo }) => {
      const enviados = resultados.reduce((a, x) => a + x.pasosEnviados, 0);
      const encuestas = resultados.reduce((a, x) => a + x.encuestasPedidas, 0);
      console.log(
        `[fidelizacion] ${resultados.length} clínica(s): ${enviados} paso(s) enviado(s), ` +
          `${encuestas} encuesta(s) pedida(s); ${sinModulo} sin el módulo` +
          (fallaron.length > 0 ? `; fallaron: ${fallaron.join(", ")}` : "")
      );
    });
  });
}
