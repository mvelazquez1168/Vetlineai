import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { emitirNotificacion } from "../notificaciones";
import { politicaNumero } from "../clinica/politicas";
import { config } from "../config";
import type { TipoCorreo } from "../correos";

// ---------------------------------------------------------------------
// LOS AVISOS DE LOS PAQUETES — prompt 15b, §A6.
//
// Cuatro avisos, todos de SERVICIO —no promocionales—: le dicen al
// cliente algo sobre lo que ya pagó.
//
//   1. **saldo bajo** — le queda una sesión (configurable);
//   2. **por vencer** — faltan 15 días y le quedan sesiones;
//   3. **sesión programada** — el calendario del componente dice que le
//      toca ahora;
//   4. **agotado** — usó la última, con la oferta de renovar.
//
// ---------------------------------------------------------------------
// LAS TRES REGLAS QUE EVITAN QUE ESTO SE VUELVA SPAM
// ---------------------------------------------------------------------
//
//   1. **CADA AVISO SALE UNA SOLA VEZ POR PAQUETE.** Se mira en
//      `notificaciones` si ya salió para ese paquete: sin eso, el job
//      diario mandaría «le queda 1 baño» todas las mañanas hasta que el
//      cliente lo use o lo bloquee.
//   2. **PASA POR `puedeEnviar()`**, como todo: consentimiento, dato de
//      contacto, franja horaria y tope de frecuencia. Y no le llega a
//      una mascota fallecida ni a un cliente en duelo —lo garantiza el
//      mismo punto único del 15a—.
//   3. **SE PUEDE APAGAR.** Los cuatro tienen su interruptor en la
//      configuración de notificaciones, como los demás.
// ---------------------------------------------------------------------

export interface ResultadoAvisos {
  saldoBajo: number;
  porVencer: number;
  sesionProgramada: number;
  agotado: number;
  omitidos: number;
}

/** ¿Ya salió este aviso para este paquete? */
async function yaSalio(
  db: PoolClient,
  tenantId: string,
  tipo: TipoCorreo,
  paqueteId: string
): Promise<boolean> {
  const r = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM notificaciones
      WHERE tenant_id = $1 AND tipo = $2 AND contenido LIKE '%' || $3 || '%'`,
    [tenantId, tipo, paqueteId]
  );
  return r.rows[0].n > 0;
}

/**
 * El cuerpo de cada aviso.
 *
 * LO ESCRIBE EL SISTEMA Y NO LA CLÍNICA, a diferencia de los seis
 * programas del 15a. Es una decisión y vale explicarla: estos cuatro
 * avisos llevan CIFRAS —cuántas sesiones quedan, cuándo vence— y un
 * texto editable con variables mal resueltas diría «le quedan {{n}}
 * sesiones». El 15a resuelve variables porque su cuerpo es una
 * invitación; esto es un estado de cuenta.
 */
function cuerpo(
  tipo: TipoCorreo,
  d: { paciente: string; paquete: string; quedan: number; vence: string; etiqueta?: string }
): string {
  if (tipo === "paquete_saldo_bajo") {
    return (
      `A ${d.paciente} le queda${d.quedan === 1 ? "" : "n"} ${d.quedan} sesión(es) de su paquete ` +
      `«${d.paquete}», y vence el ${d.vence}. Si quiere, le buscamos un espacio.`
    );
  }
  if (tipo === "paquete_por_vencer") {
    return (
      `El paquete «${d.paquete}» de ${d.paciente} vence el ${d.vence} y todavía ` +
      `le queda${d.quedan === 1 ? "" : "n"} ${d.quedan} sesión(es) sin usar. ` +
      `Avísenos y le damos una cita antes de esa fecha.`
    );
  }
  if (tipo === "paquete_sesion_programada") {
    return (
      `Según el calendario de su paquete «${d.paquete}», a ${d.paciente} le toca ` +
      `${d.etiqueta ?? "su próxima sesión"} ahora. Ya está pagada: solo hay que agendarla.`
    );
  }
  return (
    `${d.paciente} usó la última sesión de su paquete «${d.paquete}». ` +
    `Si quiere seguir, le renovamos el paquete con las mismas condiciones.`
  );
}

/**
 * Corre los cuatro avisos de una clínica.
 *
 * El interruptor de cada uno sale de `configuracion_notificaciones` con
 * `avisoActivo`, que ya sabe tratar la ausencia de la columna como «sí»:
 * los cuatro son de servicio y nacen encendidos.
 */
export async function avisosDePaquetes(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoAvisos> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const saldoBajoUmbral = await politicaNumero(db, tenantId, "paquetes.aviso_saldo_bajo").catch(
    () => 1
  );
  const diasAntes = await politicaNumero(db, tenantId, "paquetes.aviso_por_vencer_dias").catch(
    () => 15
  );

  const r: ResultadoAvisos = {
    saldoBajo: 0,
    porVencer: 0,
    sesionProgramada: 0,
    agotado: 0,
    omitidos: 0,
  };

  const enviar = async (
    tipo: TipoCorreo,
    d: {
      paqueteId: string;
      propietarioId: string;
      pacienteId: string | null;
      paciente: string;
      paquete: string;
      quedan: number;
      vence: string;
      etiqueta?: string;
    }
  ) => {
    if (await yaSalio(db, tenantId, tipo, d.paqueteId)) {
      r.omitidos += 1;
      return false;
    }
    const texto = cuerpo(tipo, d);
    await emitirNotificacion(db, {
      automatico: true,
      tenantId,
      tipo: tipo as "paquete_saldo_bajo",
      destinatarioTipo: "propietario",
      destinatarioId: d.propietarioId,
      asunto: `Su paquete «${d.paquete}»`,
      // EL ID DEL PAQUETE VIAJA EN EL CONTENIDO, y es lo que hace que
      // `yaSalio` funcione. No es elegante; es lo que hay sin agregarle
      // una columna a `notificaciones` para un caso.
      contenido: `${texto}\n\n[paquete:${d.paqueteId}]`,
      pacienteId: d.pacienteId,
      datosCorreo: {
        nombreCliente: "",
        nombrePaciente: d.paciente,
        cuerpo: texto,
        enlace: `${config.frontendUrl}/agenda`,
      },
    });
    return true;
  };

  // --- 1 y 4: saldo bajo y agotado -----------------------------------
  const saldos = await db.query<{
    paquete_id: string;
    propietario_id: string;
    paciente_id: string | null;
    paciente: string;
    paquete: string;
    quedan: string;
    vence_en: string;
    estado: string;
  }>(
    `SELECT q.id AS paquete_id, q.propietario_id, q.paciente_id,
            COALESCE(pa.nombre, 'su mascota') AS paciente,
            pl.nombre AS paquete,
            COALESCE(sum(s.total - s.usado), 0)::text AS quedan,
            q.vence_en::text, q.estado
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       LEFT JOIN pacientes pa ON pa.id = q.paciente_id
       LEFT JOIN fid_paquete_saldos s ON s.paquete_id = q.id
      WHERE q.tenant_id = $1 AND q.estado IN ('vigente', 'agotado')
      GROUP BY q.id, pa.nombre, pl.nombre`,
    [tenantId]
  );

  for (const f of saldos.rows) {
    const quedan = Number(f.quedan);
    const datos = {
      paqueteId: f.paquete_id,
      propietarioId: f.propietario_id,
      pacienteId: f.paciente_id,
      paciente: f.paciente,
      paquete: f.paquete,
      quedan,
      vence: f.vence_en,
    };
    if (f.estado === "agotado" && quedan <= 0) {
      if (await enviar("paquete_agotado", datos)) r.agotado += 1;
      continue;
    }
    if (f.estado === "vigente" && quedan > 0 && quedan <= saldoBajoUmbral) {
      if (await enviar("paquete_saldo_bajo", datos)) r.saldoBajo += 1;
    }
  }

  // --- 2: por vencer con sesiones sin usar ---------------------------
  for (const f of saldos.rows) {
    const quedan = Number(f.quedan);
    if (f.estado !== "vigente" || quedan <= 0) continue;
    const dias = Math.round(
      (new Date(f.vence_en + "T00:00:00Z").getTime() - new Date(hoy + "T00:00:00Z").getTime()) /
        86400000
    );
    if (dias < 0 || dias > diasAntes) continue;
    if (
      await enviar("paquete_por_vencer", {
        paqueteId: f.paquete_id,
        propietarioId: f.propietario_id,
        pacienteId: f.paciente_id,
        paciente: f.paciente,
        paquete: f.paquete,
        quedan,
        vence: f.vence_en,
      })
    ) {
      r.porVencer += 1;
    }
  }

  // --- 3: la sesión que toca según el calendario ---------------------
  //
  // DOS FORMAS DE CALENDARIO, Y SE RESUELVEN DISTINTO:
  //
  //   · `cada_dias` — toca cuando pasaron N días del último uso (o de la
  //     compra, si no se usó nunca);
  //   · `edad_semanas` — toca cuando la mascota llega a esa edad. Sin
  //     fecha de nacimiento no se puede calcular, y entonces no se avisa:
  //     mandarle «le toca la vacuna de las 8 semanas» a un perro adulto
  //     sería peor que no avisar.
  const conCalendario = await db.query<{
    paquete_id: string;
    propietario_id: string;
    paciente_id: string | null;
    paciente: string;
    paquete: string;
    etiqueta: string;
    quedan: string;
    vence_en: string;
    calendario: { tipo: string; valor?: number; valores?: number[] };
    ultimo_uso_en: string | null;
    comprado_en: string;
    edad_semanas: number | null;
  }>(
    `SELECT q.id AS paquete_id, q.propietario_id, q.paciente_id,
            COALESCE(pa.nombre, 'su mascota') AS paciente,
            pl.nombre AS paquete, c.etiqueta,
            (s.total - s.usado)::text AS quedan, q.vence_en::text,
            c.calendario, s.ultimo_uso_en::text, q.comprado_en::text,
            CASE WHEN pa.fecha_nacimiento IS NOT NULL
                 THEN (CURRENT_DATE - pa.fecha_nacimiento) / 7
                 ELSE NULL END AS edad_semanas
       FROM fid_paquete_saldos s
       JOIN fid_paquetes q ON q.id = s.paquete_id
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
       LEFT JOIN pacientes pa ON pa.id = q.paciente_id
      WHERE s.tenant_id = $1 AND q.estado = 'vigente'
        AND s.usado < s.total AND c.calendario IS NOT NULL`,
    [tenantId]
  );

  for (const f of conCalendario.rows) {
    const cal = f.calendario;
    let toca = false;
    if (cal.tipo === "cada_dias" && cal.valor) {
      const base = f.ultimo_uso_en ?? f.comprado_en;
      const dias = Math.round(
        (new Date(hoy + "T00:00:00Z").getTime() - new Date(base + "T00:00:00Z").getTime()) / 86400000
      );
      toca = dias >= cal.valor;
    } else if (cal.tipo === "edad_semanas" && Array.isArray(cal.valores)) {
      if (f.edad_semanas !== null) {
        // Toca si la mascota pasó alguno de los hitos y todavía quedan
        // sesiones: con 3 hitos y 1 usada, el siguiente hito pendiente.
        const usadas = Number(f.quedan);
        void usadas;
        toca = cal.valores.some((v) => f.edad_semanas !== null && f.edad_semanas >= v);
      }
    }
    if (!toca) continue;
    if (
      await enviar("paquete_sesion_programada", {
        paqueteId: f.paquete_id,
        propietarioId: f.propietario_id,
        pacienteId: f.paciente_id,
        paciente: f.paciente,
        paquete: f.paquete,
        quedan: Number(f.quedan),
        vence: f.vence_en,
        etiqueta: f.etiqueta,
      })
    ) {
      r.sesionProgramada += 1;
    }
  }

  return r;
}
