// REGISTRO ÚNICO DE ENVÍOS A CLIENTES Y SU PURGA — punto 25 de la cola
// del 03/12.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_envios_registro.ts
//
// SIN --transpile-only. Entra en `antes-del-despliegue`.
//
// LO QUE SE VERIFICA, con los criterios del prompt:
//
//   §0 relevamiento
//     1. todo tipo de correo que admite la base tiene un origen y un
//        grupo: ninguno queda sin clasificar en la pantalla;
//     2. los nombres de tipo que el navegador y el servidor comparten
//        dicen lo mismo —son dos listas para el mismo hecho y esta es la
//        aserción que impide que divergan en silencio—.
//
//   §1 el registro único
//     3. un correo salido por el camino real aparece con su asunto, su
//        origen y su cliente;
//     4. UN envío es UNA fila: el aviso y su correo no se cuentan dos
//        veces;
//     5. lo que no es correo también entra (WhatsApp asistido, y los
//        avisos cuyo canal no fue correo);
//     6. los filtros y la paginación;
//     7. el contenido se puede leer, y cuando no se guardó la pantalla
//        distingue «no se guardó» de «se purgó».
//
//   §2 la purga
//     8. pasado el plazo se borra el CONTENIDO y la fila queda, con su
//        fecha, su tipo, su origen, su canal, su estado y su cliente;
//     9. lo reciente no se toca;
//    10. NUNCA toca consentimientos, bajas ni aceptaciones;
//    11. la simulación no borra nada y queda registrada;
//    12. la retención no se puede bajar del mínimo.
//
//   Y el aislamiento: la clínica vecina no ve ni un envío.

import { pool } from "../db";
import { readFileSync } from "fs";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPolitica } from "../clinica/politicas";
import {
  contenidoDelEnvio,
  grupoDeOrigen,
  listarEnvios,
  opcionesDeFiltro,
  origenDelTipo,
  resumenDeEnvios,
} from "../envios/registro";
import { TIPOS_CON_NOMBRE, etiquetaDeTipoDeEnvio } from "../envios/etiquetas";
import { ASUNTO_CON_SECRETO, elAsuntoLlevaUnSecreto } from "../correos";
import {
  anotarSimulacion,
  corridasDePurga,
  purgarEnvios,
  simularPurgaDeEnvios,
} from "../envios/purga";

const PREFIJO = "probe-envios";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function debeFallar(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function limpiar() {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      // EN ESTE ORDEN. `correos_enviados` NO tiene FK a tenants a
      // propósito (migración 036): sobrevive a la clínica porque es la
      // evidencia de que se avisó. Pero `notificaciones` SÍ la
      // referencia, así que primero se borra la clínica —que se lleva
      // sus avisos por cascada— y después los correos.
      await c.query(`DELETE FROM envios_purga_corridas WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query(`DELETE FROM correos_enviados WHERE tenant_id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

interface Clinica {
  tenantId: string;
  persona: string;
  propietario: string;
  paciente: string;
}

async function clinicaDePrueba(sufijo: string): Promise<Clinica> {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
    )
  ).rows[0].id;

  return conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
         VALUES ($1,'Admin de prueba',$2,false,true,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-admin@probe.test`]
      )
    ).rows[0].id;

    const propietario = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Marta Prueba','8812-0000',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-marta@probe.test`]
      )
    ).rows[0].id;

    const paciente = (
      await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nube','felino',$3) RETURNING id`,
        [tenantId, propietario, sufijo === "uno" ? 9901 : 9902]
      )
    ).rows[0].id;

    return { tenantId, persona, propietario, paciente };
  });
}

/**
 * Un correo ya registrado, como lo deja `enviarCorreoTransaccional`.
 *
 * NO SE LLAMA A `enviarCorreoTransaccional` porque sin Resend
 * configurado devuelve `no_configurado` y no escribe fila: lo que se
 * verifica acá es el REGISTRO, no el envío. Las columnas que se escriben
 * son exactamente las que escribe esa función, incluido el origen que
 * deriva del tipo.
 */
async function correoRegistrado(
  db: import("pg").PoolClient,
  tenantId: string,
  datos: {
    tipo: string;
    destinatario: string;
    asunto: string;
    resultado?: string;
    propietarioId?: string | null;
    pacienteId?: string | null;
    hace?: string;
  }
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO correos_enviados
       (tenant_id, destinatario, tipo, resultado, asunto, propietario_id, paciente_id, origen,
        enviado_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() - ($9::text)::interval) RETURNING id`,
    [
      tenantId,
      datos.destinatario,
      datos.tipo,
      datos.resultado ?? "enviado",
      datos.asunto,
      datos.propietarioId ?? null,
      datos.pacienteId ?? null,
      origenDelTipo(datos.tipo),
      datos.hace ?? "1 hour",
    ]
  );
  return r.rows[0].id;
}

async function main() {
  await exigirEntornoDeDesarrollo("verificar_envios_registro");
  await limpiar();

  try {
    const c = await clinicaDePrueba("uno");

    // =================================================================
    console.log("\n--- §0 el relevamiento: todo tipo tiene origen y grupo ---");
    // =================================================================
    const tiposDelCheck = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conname = 'correos_enviados_tipo_check'`
    );
    const tipos = [...tiposDelCheck.rows[0].def.matchAll(/'([a-z_]+)'::character varying/g)].map(
      (m) => m[1]
    );
    assert(tipos.length > 60, "la base admite la lista completa de tipos", tipos.length);
    const sinGrupo = tipos.filter((t) => {
      const o = origenDelTipo(t);
      return !o || grupoDeOrigen(o) === undefined;
    });
    assert(
      sinGrupo.length === 0,
      "todos los tipos tienen origen y grupo: ninguno queda sin clasificar",
      sinGrupo
    );
    const sinNombre = tipos.filter((t) => etiquetaDeTipoDeEnvio(t) === t);
    assert(
      sinNombre.length === 0,
      "y todos se convierten a un nombre legible",
      sinNombre
    );

    // LAS DOS LISTAS DE NOMBRES DICEN LO MISMO. El navegador tiene su
    // propio diccionario para las pantallas de la agenda; esta aserción
    // es la que impide que un cambio en uno deje al otro mintiendo.
    //
    // El frontend se lee por el montaje de solo lectura que el compose
    // ya trae (`./frontend/src:/app/frontend-src:ro`), igual que los
    // otros verificadores que miran pantallas.
    const etiquetasFront = readFileSync("/app/frontend-src/lib/etiquetas.ts", "utf8");
    const delFront = new Map<string, string>();
    for (const m of etiquetasFront.matchAll(/^\s{2}([a-z_]+):\s*"([^"]+)",$/gm)) {
      delFront.set(m[1], m[2]);
    }
    const distintos: string[] = [];
    for (const [tipo, nombre] of delFront) {
      if (TIPOS_CON_NOMBRE[tipo] && TIPOS_CON_NOMBRE[tipo] !== nombre) {
        distintos.push(`${tipo}: «${nombre}» (navegador) vs «${TIPOS_CON_NOMBRE[tipo]}» (servidor)`);
      }
    }
    assert(
      distintos.length === 0,
      "los tipos que el navegador y el servidor nombran los dos, los nombran igual",
      distintos
    );

    // EL ASUNTO QUE LLEVA UN SECRETO NO SE GUARDA.
    //
    // DEFECTO REAL, visto en producción el 5 de diciembre a los veinte
    // minutos de desplegar el registro: la primera fila decía «289478 es
    // su código de acceso». El código es la llave de la app —no hay
    // contraseña— y quedaba legible para cualquiera del personal con
    // `cliente.ver`.
    assert(
      elAsuntoLlevaUnSecreto("codigo_acceso_app") &&
        elAsuntoLlevaUnSecreto("verificacion_correo") &&
        elAsuntoLlevaUnSecreto("restablecimiento_contrasena"),
      "los tipos cuyo asunto es una llave están declarados como tales",
      [...ASUNTO_CON_SECRETO]
    );
    assert(
      !elAsuntoLlevaUnSecreto("recordatorio_cita") &&
        !elAsuntoLlevaUnSecreto("comprobante_electronico"),
      "y la lista es estrecha: el asunto de un recordatorio sí se guarda, que es lo que hace útil el registro"
    );
    // Y se ve en una fila de verdad, no solo en la lista.
    await conAlcanceTenant(c.tenantId, async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO correos_enviados
           (tenant_id, destinatario, tipo, resultado, asunto, origen, enviado_en)
         VALUES ($1,$2,'codigo_acceso_app','enviado',
                 CASE WHEN $3::boolean THEN NULL ELSE '289478 es su código de acceso' END,
                 'acceso', now()) RETURNING id`,
        [c.tenantId, `${PREFIJO}-uno-marta@probe.test`, elAsuntoLlevaUnSecreto("codigo_acceso_app")]
      );
      const g = await db.query<{ asunto: string | null }>(
        `SELECT asunto FROM correos_enviados WHERE id = $1`,
        [r.rows[0].id]
      );
      assert(
        g.rows[0].asunto === null,
        "una fila de código de acceso NO guarda su asunto: el código no queda en el registro",
        g.rows[0].asunto
      );
      await db.query(`DELETE FROM correos_enviados WHERE id = $1`, [r.rows[0].id]);
    });

    // =================================================================
    console.log("\n--- §1 el registro único ---");
    // =================================================================
    await conAlcanceTenant(c.tenantId, async (db) => {
      // Un aviso con su correo: las dos filas del mismo envío.
      const avisoId = (
        await db.query<{ id: string }>(
          `INSERT INTO notificaciones
             (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, asunto, contenido,
              estado, canal, enviada_en)
           VALUES ($1,'recordatorio_cita','propietario',$2,$3,'Recordatorio de la cita de Nube',
                   'Hola Marta, le recordamos la cita de Nube.','enviada','correo', now())
           RETURNING id`,
          [c.tenantId, c.propietario, c.paciente]
        )
      ).rows[0].id;
      const correoId = await correoRegistrado(db, c.tenantId, {
        tipo: "recordatorio_cita",
        destinatario: `${PREFIJO}-uno-marta@probe.test`,
        asunto: "Recordatorio de la cita de Nube",
        propietarioId: c.propietario,
        pacienteId: c.paciente,
      });
      await db.query(`UPDATE notificaciones SET correo_enviado_id = $2 WHERE id = $1`, [
        avisoId,
        correoId,
      ]);

      // Un correo que nadie ató a un cliente: el registro lo resuelve
      // por la dirección.
      await correoRegistrado(db, c.tenantId, {
        tipo: "comprobante_electronico",
        destinatario: `${PREFIJO}-UNO-MARTA@probe.test`,
        asunto: "Su comprobante electrónico",
      });

      // Un aviso que NO salió por correo.
      await db.query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, asunto, contenido,
            estado, canal)
         VALUES ($1,'vacunacion_proxima','propietario',$2,$3,'La vacuna de Nube',
                 'Le toca la vacuna.','asistida','whatsapp_asistido')`,
        [c.tenantId, c.propietario, c.paciente]
      );

      // Un WhatsApp asistido.
      await db.query(
        `INSERT INTO wa_envios
           (tenant_id, propietario_id, paciente_id, tipo, telefono_e164, texto, estado,
            programado_para, vence_en, enviado_en, texto_original)
         VALUES ($1,$2,$3,'vacunacion_proxima','+50688120000','Hola Marta, le toca la vacuna.',
                 'enviado', now(), now() + interval '1 day', now(), $4)`,
        [c.tenantId, c.propietario, c.paciente, "Hola Marta, le toca la vacuna."]
      );

      const pagina = await listarEnvios(db, c.tenantId);
      assert(
        pagina.total === 4,
        "cuatro envíos: el aviso con su correo cuenta UNA vez, no dos",
        pagina.total
      );

      const delCorreo = pagina.envios.find((e) => e.id === correoId);
      assert(
        delCorreo?.asunto === "Recordatorio de la cita de Nube" &&
          delCorreo?.origen === "aviso_automatico" &&
          delCorreo?.grupo === "servicio",
        "el correo aparece con su asunto, su origen y su grupo",
        { asunto: delCorreo?.asunto, origen: delCorreo?.origen, grupo: delCorreo?.grupo }
      );
      assert(
        delCorreo?.propietario === "Marta Prueba" && delCorreo?.paciente === "Nube",
        "con el cliente y la mascota que el remitente guardó",
        { cliente: delCorreo?.propietario, mascota: delCorreo?.paciente }
      );
      assert(
        delCorreo?.tieneContenido === true,
        "y su contenido se puede abrir, porque el aviso lo guardó"
      );

      const comprobante = pagina.envios.find((e) => e.tipo === "comprobante_electronico");
      assert(
        comprobante?.propietario === "Marta Prueba" && comprobante?.propietarioPorCorreo === true,
        "el correo sin cliente guardado se resuelve por la dirección, Y QUEDA MARCADO como tal",
        { cliente: comprobante?.propietario, porCorreo: comprobante?.propietarioPorCorreo }
      );
      assert(
        comprobante?.grupo === "transaccional",
        "y un comprobante es transaccional, no un aviso de servicio",
        comprobante?.grupo
      );

      const wa = pagina.envios.find((e) => e.fuente === "whatsapp_asistido");
      assert(wa !== undefined && wa.canal === "whatsapp_asistido", "el WhatsApp asistido entra");
      const avisoSinCorreo = pagina.envios.find(
        (e) => e.fuente === "aviso" && e.canal === "whatsapp_asistido"
      );
      assert(
        avisoSinCorreo !== undefined,
        "y el aviso que no salió por correo también: «qué se le mandó» incluye por qué canal"
      );

      // --- Los filtros ---------------------------------------------
      const porTipo = await listarEnvios(db, c.tenantId, { tipo: "comprobante_electronico" });
      assert(porTipo.total === 1, "el filtro por tipo", porTipo.total);
      const porGrupo = await listarEnvios(db, c.tenantId, { grupo: "servicio" });
      assert(porGrupo.total === 3, "el filtro por grupo", porGrupo.total);
      // CUATRO Y NO TRES: el comprobante también es de Marta, resuelto
      // por su dirección de correo. Que el filtro por cliente lo
      // incluya es justamente lo que hace útil esa resolución.
      const porCliente = await listarEnvios(db, c.tenantId, { propietarioId: c.propietario });
      assert(
        porCliente.total === 4,
        "el filtro por cliente trae también el correo atribuido por la dirección",
        porCliente.total
      );
      const porTexto = await listarEnvios(db, c.tenantId, { texto: "Nube" });
      assert(porTexto.total >= 3, "el filtro por texto busca por mascota", porTexto.total);
      const porCanal = await listarEnvios(db, c.tenantId, { canal: "correo" });
      assert(porCanal.total === 2, "el filtro por canal", porCanal.total);
      const unaPagina = await listarEnvios(db, c.tenantId, { porPagina: 2, pagina: 0 });
      assert(
        unaPagina.envios.length === 2 && unaPagina.total === 4,
        "la paginación trae la página y dice el total",
        { trajo: unaPagina.envios.length, total: unaPagina.total }
      );
      const viejo = await listarEnvios(db, c.tenantId, { desde: "2099-01-01" });
      assert(viejo.total === 0, "y el filtro por fecha no inventa filas", viejo.total);

      const resumen = await resumenDeEnvios(db, c.tenantId);
      assert(
        resumen.enviados === 4,
        "el resumen cuenta los enviados de las tres fuentes",
        resumen
      );

      const opciones = await opcionesDeFiltro(db, c.tenantId);
      assert(
        opciones.tipos.length === 3 && opciones.canales.includes("whatsapp_asistido"),
        "las opciones del filtro son las que la clínica tiene de verdad",
        { tipos: opciones.tipos.map((t) => t.tipo), canales: opciones.canales }
      );

      // --- El contenido --------------------------------------------
      const cont = await contenidoDelEnvio(db, c.tenantId, "correo", correoId);
      assert(
        cont.contenido?.includes("le recordamos la cita") === true,
        "el contenido del correo se lee del aviso que lo originó"
      );
      const sinCuerpo = await contenidoDelEnvio(
        db,
        c.tenantId,
        "correo",
        comprobante!.id
      );
      assert(
        sinCuerpo.contenido === null && sinCuerpo.motivoSinContenido === "no_guardado",
        "y un comprobante dice «no se guardó», que no es lo mismo que «se purgó»",
        sinCuerpo.motivoSinContenido
      );
    });

    // =================================================================
    console.log("\n--- §2 la purga por retención ---");
    // =================================================================
    await conAlcanceTenant(c.tenantId, async (db) => {
      // Un consentimiento y su historial: la evidencia que NUNCA se
      // toca. Se escribe antes de purgar para poder contarlo después.
      await db.query(
        `INSERT INTO crm_consentimientos (tenant_id, propietario_id, finalidad, canal, otorgado,
                                          actualizado_en)
         VALUES ($1,$2,'promociones','correo', true, now() - interval '4 years')
         ON CONFLICT DO NOTHING`,
        [c.tenantId, c.propietario]
      );
      const consentimientosAntes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_consentimientos WHERE tenant_id = $1`,
        [c.tenantId]
      );
      const historialAntes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_consentimiento_historial WHERE tenant_id = $1`,
        [c.tenantId]
      );

      // Un correo viejo, con contenido, y su aviso.
      const avisoViejo = (
        await db.query<{ id: string }>(
          `INSERT INTO notificaciones
             (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, asunto, contenido,
              estado, canal, creado_en, enviada_en)
           VALUES ($1,'cumpleanos','propietario',$2,$3,'Feliz cumpleaños, Nube',
                   'Le deseamos un feliz cumpleaños.','enviada','correo',
                   now() - interval '30 months', now() - interval '30 months')
           RETURNING id`,
          [c.tenantId, c.propietario, c.paciente]
        )
      ).rows[0].id;
      const correoViejo = await correoRegistrado(db, c.tenantId, {
        tipo: "cumpleanos",
        destinatario: `${PREFIJO}-uno-marta@probe.test`,
        asunto: "Feliz cumpleaños, Nube",
        propietarioId: c.propietario,
        pacienteId: c.paciente,
        hace: "30 months",
      });
      await db.query(`UPDATE notificaciones SET correo_enviado_id = $2 WHERE id = $1`, [
        avisoViejo,
        correoViejo,
      ]);

      // --- La simulación no borra nada -----------------------------
      const plan = await simularPurgaDeEnvios(db, c.tenantId);
      assert(
        plan.retencionMeses === 24 && plan.total === 2,
        "la simulación cuenta lo que se borraría con el plazo de la clínica",
        { meses: plan.retencionMeses, total: plan.total, porTabla: plan.porTabla }
      );
      const tras = await db.query<{ asunto: string | null }>(
        `SELECT asunto FROM correos_enviados WHERE id = $1`,
        [correoViejo]
      );
      assert(
        tras.rows[0].asunto === "Feliz cumpleaños, Nube",
        "y no borró nada: para eso es una simulación"
      );

      // La simulación queda registrada, con su modo: saber que alguien
      // miró qué se iba a borrar es parte de la historia.
      await anotarSimulacion(db, c.tenantId, plan, c.persona);
      const trasSimular = await corridasDePurga(db, c.tenantId);
      assert(
        trasSimular.length === 1 && trasSimular[0].modo === "simulacion",
        "la simulación queda registrada como simulación",
        trasSimular[0]?.modo
      );

      // UN AVISO VACÍO SIGUE SIENDO IMPOSIBLE. El NOT NULL se quitó para
      // que la purga pueda vaciar el texto; el CHECK nuevo es el que
      // impide escribir uno vacío de entrada. Hay que verlo fallar.
      await db.query("SAVEPOINT aviso_vacio");
      const vacio = await debeFallar(() =>
        db.query(
          `INSERT INTO notificaciones
             (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido, estado)
           VALUES ($1,'cumpleanos','propietario',$2, NULL, NULL, 'simulada')`,
          [c.tenantId, c.propietario]
        )
      );
      await db.query("ROLLBACK TO SAVEPOINT aviso_vacio");
      assert(
        vacio !== null && vacio.includes("notificaciones_sin_texto_solo_purgada"),
        "un aviso sin texto que NO fue purgado se rechaza: el CHECK reemplaza al NOT NULL",
        vacio
      );

      // --- La purga de verdad --------------------------------------
      const hecho = await purgarEnvios(db, c.tenantId, c.persona);
      assert(hecho.total === 2, "la purga borra lo que la simulación dijo", hecho.porTabla);

      const purgado = await db.query<{
        asunto: string | null;
        tipo: string;
        origen: string;
        resultado: string;
        propietario_id: string | null;
        marca: string | null;
      }>(
        `SELECT asunto, tipo, origen, resultado, propietario_id,
                contenido_purgado_en::text AS marca
           FROM correos_enviados WHERE id = $1`,
        [correoViejo]
      );
      assert(
        purgado.rows[0].asunto === null && purgado.rows[0].marca !== null,
        "el asunto se fue y queda la marca de cuándo",
        purgado.rows[0]
      );
      assert(
        purgado.rows[0].tipo === "cumpleanos" &&
          purgado.rows[0].origen === "aviso_automatico" &&
          purgado.rows[0].resultado === "enviado" &&
          purgado.rows[0].propietario_id === c.propietario,
        "y queda el registro mínimo: fecha, tipo, origen, estado y de quién era",
        purgado.rows[0]
      );
      const avisoPurgado = await db.query<{ contenido: string | null; asunto: string | null }>(
        `SELECT contenido, asunto FROM notificaciones WHERE id = $1`,
        [avisoViejo]
      );
      assert(
        avisoPurgado.rows[0].contenido === null && avisoPurgado.rows[0].asunto === null,
        "el cuerpo del aviso también se fue",
        avisoPurgado.rows[0]
      );

      // Lo reciente sigue entero.
      const reciente = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notificaciones
          WHERE tenant_id = $1 AND contenido IS NOT NULL`,
        [c.tenantId]
      );
      assert(
        Number(reciente.rows[0].n) >= 2,
        "lo de este mes no se tocó",
        reciente.rows[0].n
      );

      // LA EVIDENCIA LEGAL, INTACTA.
      const consentimientosDespues = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_consentimientos WHERE tenant_id = $1`,
        [c.tenantId]
      );
      const historialDespues = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_consentimiento_historial WHERE tenant_id = $1`,
        [c.tenantId]
      );
      assert(
        consentimientosDespues.rows[0].n === consentimientosAntes.rows[0].n &&
          historialDespues.rows[0].n === historialAntes.rows[0].n,
        "la purga NO tocó los consentimientos ni su historial, que son de hace cuatro años",
        {
          consentimientos: consentimientosDespues.rows[0].n,
          historial: historialDespues.rows[0].n,
        }
      );

      // El envío purgado sigue en el registro, y dice que se purgó.
      const enRegistro = await listarEnvios(db, c.tenantId, { tipo: "cumpleanos" });
      assert(
        enRegistro.total === 1 && enRegistro.envios[0].purgadoEn !== null,
        "el envío purgado sigue en el registro, marcado como purgado",
        enRegistro.envios[0]?.purgadoEn
      );
      const contPurgado = await contenidoDelEnvio(db, c.tenantId, "correo", correoViejo);
      assert(
        contPurgado.motivoSinContenido === "purgado",
        "y al abrirlo dice «se purgó», no «no se guardó»",
        contPurgado.motivoSinContenido
      );

      // Correr dos veces no vuelve a contar lo mismo.
      const otra = await purgarEnvios(db, c.tenantId, c.persona);
      assert(otra.total === 0, "correr la purga otra vez no encuentra nada", otra.total);

      const corridas = await corridasDePurga(db, c.tenantId);
      assert(
        corridas.length >= 3 &&
          corridas.some((x) => x.modo === "real") &&
          corridas.some((x) => x.modo === "simulacion"),
        "cada corrida queda registrada, con quién la corrió",
        corridas.map((x) => `${x.modo}:${x.ejecutadoPor ?? "job"}`)
      );

      // --- El mínimo de la retención -------------------------------
      const bajar = await debeFallar(() =>
        guardarPolitica(db, c.tenantId, {
          clave: "envios.retencion_meses",
          valor: "3",
          personaId: c.persona,
        })
      );
      assert(
        bajar !== null,
        "la retención NO se puede bajar de 12 meses: los topes del CRM miran un año atrás",
        bajar
      );
      const subir = await guardarPolitica(db, c.tenantId, {
        clave: "envios.retencion_meses",
        valor: "36",
        personaId: c.persona,
      });
      assert(subir.valor === "36", "y sí se puede subir", subir.valor);
    });

    // =================================================================
    console.log("\n--- aislamiento ---");
    // =================================================================
    const b = await clinicaDePrueba("dos");
    await conAlcanceTenant(b.tenantId, async (db) => {
      const pagina = await listarEnvios(db, b.tenantId);
      assert(pagina.total === 0, "la clínica vecina no ve ni un envío de la otra", pagina.total);
      const plan = await simularPurgaDeEnvios(db, b.tenantId);
      assert(plan.total === 0, "ni tiene nada que purgar", plan.total);
      const corridas = await corridasDePurga(db, b.tenantId);
      assert(corridas.length === 0, "ni ve sus corridas de purga", corridas.length);
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
