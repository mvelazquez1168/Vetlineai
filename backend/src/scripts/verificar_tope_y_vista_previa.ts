// Verificador: EL TOPE DE MENSAJES POR CLIENTE Y LA VISTA PREVIA DEL ENVÍO
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_tope_y_vista_previa.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE SE CIERRA, Y QUE ESTE ARNÉS TIENE QUE PROBAR
// ---------------------------------------------------------------------
//
// Hasta el 11 de diciembre el único corte de frecuencia que existía
// estaba en `fidelizacion/motor.ts` y miraba las campañas del CRM **solo
// cuando la finalidad era `promociones`**. La bienvenida y la
// recuperación están marcadas `salud`, así que pasaban por encima: un
// cliente podía recibir el recordatorio de su vacuna y la recuperación
// el mismo día.
//
// Las aserciones que más importan, porque cubren el error exacto:
//
//   1. **Un correo de SALUD ocupa la semana.** Si solo contara los
//      promocionales, el defecto seguiría ahí y nadie lo vería.
//   2. **Lo manual no se frena.** La receta que el médico manda por
//      correo tiene que salir aunque el cliente haya recibido un aviso
//      el martes. Es el error opuesto y es peor: el médico aprieta el
//      botón y no llega nada, sin ningún error a la vista.
//   3. **Lo frenado y lo simulado NO cuentan.** Si el correo no salió,
//      el cliente no recibió nada, y bloquear el de la semana que viene
//      por un mensaje que nunca existió lo dejaría dos semanas sin
//      avisos.
//   4. **La vista previa dice lo mismo que el envío.** Es para lo único
//      que se pidió: aprobar antes de encender. Una vista previa que
//      calcula por su cuenta puede decir una cosa y mandar otra.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPolitica, olvidarPoliticas } from "../clinica/politicas";
import { puedeEnviar } from "../crm/consentimientos";
import {
  POLITICA_TOPE_DIAS,
  puedeMandarHoy,
  topeSemanal,
  ultimoEnvioAlCliente,
} from "../recordatorios/topeDeFrecuencia";
import {
  ENLACE_DE_BAJA_DE_MUESTRA,
  enviarPruebaDelResumen,
  mensajeDeEjemplo,
  vistaPreviaDelEnvio,
} from "../recordatorios/vistaPrevia";
import { motivoDeExclusion } from "../fidelizacion/motor";

const PREFIJO = "probe-tope";
const HOY = "2026-12-16"; // el día del arranque, fijo: la prueba no depende de hoy
// LAS TRES DE LA TARDE EN COSTA RICA. Hace falta fijarla: puedeEnviar
// frena fuera de la franja 08:00-20:00, y este arnés corre de
// madrugada. Sin esto, las aserciones del tope daban
// «fuera_de_horario» y parecía que el tope no funcionaba.
const EN_HORARIO = new Date("2026-12-16T15:00:00-06:00");

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  olvidarPoliticas();
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_tope_y_vista_previa");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria, telefono)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica','2222-3333') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}-clinica@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    // =================================================================
    console.log("\n1. La política existe, con su valor por omisión");
    // =================================================================
    const cat = await pool.query<{
      valor_por_omision: string;
      minimo: string;
      maximo: string;
      modulo: string;
      tipo: string;
    }>(`SELECT valor_por_omision, minimo, maximo, modulo, tipo FROM politicas WHERE clave = $1`, [
      POLITICA_TOPE_DIAS,
    ]);
    assert(
      cat.rows.length === 1,
      "la migración 289 sembró la política del tope",
      POLITICA_TOPE_DIAS
    );
    assert(
      cat.rows[0]?.valor_por_omision === "7",
      "son 7 días: uno por semana",
      cat.rows[0]?.valor_por_omision
    );
    assert(
      cat.rows[0]?.minimo === "0",
      "y el mínimo es 0, que es lo que lo apaga",
      cat.rows[0]?.minimo
    );

    const porOmision = await conAlcanceTenant(tenantId, (db) => topeSemanal(db, tenantId));
    assert(
      porOmision.activo && porOmision.diasEntreMensajes === 7,
      "una clínica sin configurar nada arranca con el tope en 7 días",
      porOmision
    );

    // =================================================================
    console.log("\n2. Los datos: cuatro clientes con su caso");
    // =================================================================
    //
    //   · ANA: recibió un correo HACE DOS DÍAS, y era de SALUD. Es la
    //     que prueba el defecto: con el tope viejo, los de salud no
    //     contaban.
    //   · BRUNO: recibió uno hace NUEVE días. Ya pasó la semana.
    //   · CARLA: su único correo quedó FRENADO. No recibió nada: le toca.
    //   · DIEGO: nunca recibió nada.
    const ids: Record<string, { dueno: string; mascota: string }> = {};
    await conAlcanceTenant(tenantId, async (db) => {
      let expediente = 980000;
      const crear = async (nombre: string) => {
        const dueno = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
             VALUES ($1,$2,$3,'8888-0000') RETURNING id`,
            [tenantId, nombre, `${nombre.toLowerCase()}-${PREFIJO}@probe.test`]
          )
        ).rows[0].id;
        const mascota = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
             VALUES ($1,$2,$3,'canino',$4) RETURNING id`,
            [tenantId, dueno, `Mascota de ${nombre}`, String(++expediente)]
          )
        ).rows[0].id;
        // UNA ATENCION RECIENTE, porque la cola exige que la mascota haya
        // venido en los ultimos tres anios (guarda del arranque, 14 de
        // diciembre). Sin esto la guarda saca a las cuatro y la seccion 7
        // mide una cola vacia.
        await db.query(
          `INSERT INTO atenciones (tenant_id, paciente_id, estado, origen_sistema, creado_en)
           VALUES ($1,$2,'cerrada','probe', now() - interval '30 days')`,
          [tenantId, mascota]
        );
        // Una vacuna que vence pasado mañana: entra en la cola del
        // resumen, que es lo que la vista previa tiene que listar.
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, historico, origen_sistema, confianza)
           VALUES ($1,$2,'vacunacion','2025-12-18'::date,'2026-12-18'::date,'RABIA',
                   true,'probe','confirmada')`,
          [tenantId, mascota]
        );
        return { dueno, mascota };
      };
      ids.ana = await crear("Ana");
      ids.bruno = await crear("Bruno");
      ids.carla = await crear("Carla");
      ids.diego = await crear("Diego");

      // LOS CORREOS YA MANDADOS. El de Ana es `resumen_preventivos`:
      // SALUD, no promoción. Ése es el punto.
      const correo = (propietarioId: string, hace: number, resultado: string) =>
        db.query(
          `INSERT INTO correos_enviados
             (tenant_id, destinatario, tipo, resultado, propietario_id, enviado_en)
           VALUES ($1,'probe@probe.test','resumen_preventivos',$3,$2,
                   now() - ($4::int || ' days')::interval)`,
          [tenantId, propietarioId, resultado, hace]
        );
      await correo(ids.ana.dueno, 2, "enviado");
      await correo(ids.bruno.dueno, 9, "enviado");
      await correo(ids.carla.dueno, 1, "frenado");
    });

    // =================================================================
    console.log("\n3. El tope mira TODAS las fuentes y no cuenta lo que no salió");
    // =================================================================
    const ultimoAna = await conAlcanceTenant(tenantId, (db) =>
      ultimoEnvioAlCliente(db, tenantId, ids.ana.dueno)
    );
    assert(
      ultimoAna !== null && ultimoAna.diasDesde === 2,
      "a Ana se le escribió hace dos días",
      ultimoAna?.diasDesde
    );
    const ultimoCarla = await conAlcanceTenant(tenantId, (db) =>
      ultimoEnvioAlCliente(db, tenantId, ids.carla.dueno)
    );
    assert(
      ultimoCarla === null,
      "a Carla NO: su correo quedó FRENADO, y un correo frenado no llegó a nadie",
      ultimoCarla
    );

    const vAna = await conAlcanceTenant(tenantId, (db) =>
      puedeMandarHoy(db, tenantId, ids.ana.dueno)
    );
    assert(!vAna.puede, "a Ana no se le manda hoy: el tope es de 7 días", vAna.motivo);
    assert(
      (vAna.motivo ?? "").includes("Se pospone, no se pierde"),
      "y el motivo dice que se pospone, no que se descarta"
    );
    for (const quien of ["bruno", "carla", "diego"] as const) {
      const v = await conAlcanceTenant(tenantId, (db) =>
        puedeMandarHoy(db, tenantId, ids[quien].dueno)
      );
      assert(v.puede, `a ${quien} sí se le puede mandar`, v.motivo);
    }

    // =================================================================
    console.log("\n4. EL DEFECTO: un correo de SALUD ocupa la semana");
    // =================================================================
    const comoAutomatico = await conAlcanceTenant(tenantId, (db) =>
      puedeEnviar(db, {
        tenantId,
        propietarioId: ids.ana.dueno,
        pacienteId: ids.ana.mascota,
        finalidad: "salud",
        tipo: "resumen_preventivos",
        automatico: true,
        ahora: EN_HORARIO,
      })
    );
    assert(
      !comoAutomatico.puede && comoAutomatico.motivo === "tope_de_frecuencia",
      "puedeEnviar frena el aviso automático de SALUD por el tope",
      comoAutomatico.motivo
    );

    // Y LA BIENVENIDA DE FIDELIZACIÓN, que es el otro lado del pedido:
    // «si un cliente tiene recordatorio de vacuna y bienvenida la misma
    // semana, sale el de vacuna y la bienvenida se pospone».
    const exclusion = await conAlcanceTenant(tenantId, (db) =>
      motivoDeExclusion(db, tenantId, {
        propietarioId: ids.ana.dueno,
        pacienteId: ids.ana.mascota,
        tipo: "bienvenida",
        finalidad: "salud",
      })
    );
    assert(
      exclusion !== null && exclusion.motivo === "tope_de_frecuencia",
      "y la bienvenida de fidelización se pospone por el mismo tope",
      exclusion?.motivo
    );

    // =================================================================
    console.log("\n5. LO MANUAL NO SE FRENA — el error opuesto");
    // =================================================================
    const comoManual = await conAlcanceTenant(tenantId, (db) =>
      puedeEnviar(db, {
        tenantId,
        propietarioId: ids.ana.dueno,
        pacienteId: ids.ana.mascota,
        finalidad: "salud",
        tipo: "receta_emitida",
        ahora: EN_HORARIO,
      })
    );
    assert(
      comoManual.puede,
      "la receta que el médico manda por correo sale igual: el tope es solo para lo automático",
      comoManual.motivo
    );

    // =================================================================
    console.log("\n6. CERO APAGA EL TOPE");
    // =================================================================
    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, { clave: POLITICA_TOPE_DIAS, valor: "0" })
    );
    olvidarPoliticas();
    const apagado = await conAlcanceTenant(tenantId, (db) => topeSemanal(db, tenantId));
    assert(!apagado.activo, "en cero, el tope queda apagado", apagado);
    const conCero = await conAlcanceTenant(tenantId, (db) =>
      puedeMandarHoy(db, tenantId, ids.ana.dueno)
    );
    assert(conCero.puede, "y entonces a Ana se le puede mandar aunque recibió anteayer");

    // Se restablece en 7 para lo que sigue.
    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, { clave: POLITICA_TOPE_DIAS, valor: "7" })
    );
    olvidarPoliticas();

    // =================================================================
    console.log("\n7. LA VISTA PREVIA DICE LO MISMO QUE EL ENVÍO");
    // =================================================================
    const vp = await conAlcanceTenant(tenantId, (db) =>
      vistaPreviaDelEnvio(db, tenantId, { hoy: HOY })
    );
    const porCliente = new Map(vp.filas.map((f) => [f.propietarioId, f]));

    assert(vp.filas.length === 4, "la vista previa lista a los cuatro clientes", vp.filas.length);
    assert(
      porCliente.get(ids.ana.dueno)?.suerte === "pospuesto",
      "Ana aparece POSPUESTA, no desaparecida",
      porCliente.get(ids.ana.dueno)?.suerte
    );
    assert(
      (porCliente.get(ids.ana.dueno)?.porQue ?? "").includes("tope"),
      "y la pantalla puede decir por qué",
      porCliente.get(ids.ana.dueno)?.porQue
    );
    assert(
      porCliente.get(ids.ana.dueno)?.tanda === 0,
      "un pospuesto NO ocupa un lugar de la tanda del día",
      porCliente.get(ids.ana.dueno)?.tanda
    );
    assert(vp.resumen.pospuestos === 1, "y el resumen lo cuenta aparte", vp.resumen.pospuestos);
    assert(
      vp.resumen.mensajes === 3,
      "quedan tres mensajes para mandar, no cuatro",
      vp.resumen.mensajes
    );
    assert(vp.resumen.dosis === 3, "y tres dosis: una por cliente que sale", vp.resumen.dosis);
    assert(
      vp.tope.activo && vp.tope.diasEntreMensajes === 7,
      "la vista previa publica el tope vigente para que la pantalla lo diga",
      vp.tope
    );

    // LA COMPROBACIÓN QUE HACE QUE ESTO SIRVA: lo que la vista previa
    // dice de cada cliente es lo que `puedeEnviar` contesta. Si alguna
    // vez divergen, esto falla antes que la clínica lo descubra.
    let coinciden = true;
    for (const f of vp.filas) {
      const v = await conAlcanceTenant(tenantId, (db) =>
        puedeEnviar(db, {
          tenantId,
          propietarioId: f.propietarioId,
          finalidad: "salud",
          tipo: "resumen_preventivos",
          automatico: true,
        })
      );
      const esperado = v.puede
        ? "sale"
        : v.motivo === "fuera_de_horario"
          ? "sale_mas_tarde"
          : v.motivo === "tope_de_frecuencia"
            ? "pospuesto"
            : "no_sale";
      if (esperado !== f.suerte) {
        coinciden = false;
        console.log(`      divergencia en ${f.cliente}: previa=${f.suerte} envío=${esperado}`);
      }
    }
    assert(
      coinciden,
      "fila por fila, la vista previa y el punto único de envío contestan lo mismo"
    );

    // =================================================================
    console.log("\n8. EL MENSAJE, con las variables puestas");
    // =================================================================
    const m = await conAlcanceTenant(tenantId, (db) =>
      mensajeDeEjemplo(db, tenantId, ids.diego.dueno, { hoy: HOY })
    );
    assert(m !== null, "el mensaje de un cliente de la cola se puede ver");
    assert((m?.html ?? "").includes("Diego"), "y lleva el nombre del cliente, no «{{nombre}}»");
    assert(
      (m?.html ?? "").includes("Mascota de Diego"),
      "y el nombre de su mascota",
      (m?.html ?? "").length
    );
    assert(
      (m?.html ?? "").includes(ENLACE_DE_BAJA_DE_MUESTRA),
      "el enlace de baja va de muestra: el real es un token de un solo uso de ESE cliente"
    );
    assert(
      (m?.asunto ?? "").includes("Mascota de Diego"),
      "el asunto es el real del envío",
      m?.asunto
    );
    const sinCola = await conAlcanceTenant(tenantId, (db) =>
      mensajeDeEjemplo(db, tenantId, ids.ana.dueno, { hoy: "2020-01-01" })
    );
    assert(sinCola === null, "y de un cliente que no está en la cola de ese día, no hay mensaje");

    // =================================================================
    console.log("\n9. EL CORREO DE PRUEBA solo va a una casilla nuestra");
    // =================================================================
    const aUnCliente = await conAlcanceTenant(tenantId, (db) =>
      enviarPruebaDelResumen(db, tenantId, {
        propietarioId: ids.diego.dueno,
        a: "cliente-real@gmail.com",
        hoy: HOY,
      })
    );
    assert(
      !aUnCliente.enviado && (aUnCliente.motivo ?? "").includes("casilla nuestra"),
      "a una dirección cualquiera NO se manda la prueba",
      aUnCliente.motivo
    );

    const aLaClinica = await conAlcanceTenant(tenantId, (db) =>
      enviarPruebaDelResumen(db, tenantId, {
        propietarioId: ids.diego.dueno,
        a: `${PREFIJO}-clinica@probe.test`,
        hoy: HOY,
      })
    );
    assert(
      aLaClinica.enviado,
      "al correo de la propia clínica sí",
      aLaClinica.motivo ?? `simulado=${aLaClinica.simulado}`
    );
    assert(
      aLaClinica.simulado,
      "y en local queda SIMULADO: sin ENVIOS_REALES=1 no se toca el proveedor"
    );
    assert(
      aLaClinica.asunto.startsWith("[PRUEBA]"),
      "el asunto dice que es una prueba, para no confundirla con un envío real",
      aLaClinica.asunto
    );
    const registrada = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM correos_enviados
        WHERE tenant_id = $1 AND tipo = 'resumen_preventivos' AND error LIKE 'Prueba del%'`,
      [tenantId]
    );
    assert(
      Number(registrada.rows[0].n) === 1,
      "y la prueba queda registrada en correos_enviados, con su motivo",
      registrada.rows[0].n
    );

    console.log(`\n${ok ? "TODO BIEN" : "HAY FALLOS"} — ${total} aserciones`);
  } finally {
    await limpiar();
    await pool.end();
  }
  if (!ok) process.exit(1);
}

void main();
