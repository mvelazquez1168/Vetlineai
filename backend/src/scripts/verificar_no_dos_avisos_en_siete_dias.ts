// ---------------------------------------------------------------------
// UN CLIENTE NO RECIBE DOS RECORDATORIOS EN 7 DÍAS — 14 de diciembre
// ---------------------------------------------------------------------
//
// Pedido de Miguel: antes de tocar nada, DEMOSTRAR contra la lógica real
// que un cliente no puede recibir dos recordatorios dentro de la ventana.
// Los dos fallos del arnés del 14/12 no se corrigen hasta que esto esté
// demostrado.
//
// ---------------------------------------------------------------------
// QUÉ DEMUESTRA, Y POR QUÉ ASÍ
// ---------------------------------------------------------------------
//
// Llama a `colaDeResumenes` --la función que el job usa de verdad-- sobre
// datos escritos para la prueba, y comprueba las DOS mitades de la regla,
// que son una sola decisión mirada de los dos lados:
//
//   1. **Lo que LLEGÓ bloquea.** Con una notificación en `enviada`,
//      `asistida` o `encolada` dentro de la ventana, el cliente NO vuelve
//      a entrar. Ese es el antirrepetido.
//
//   2. **Lo que NO llegó no bloquea.** Con `fallida`, `simulada` o
//      `vencida`, el cliente SÍ entra. Son los estados de un mensaje que
//      nunca existió para el dueño, y bloquear por ellos lo deja sin
//      avisos dos semanas. Es el defecto que se midió en producción el 13
//      de diciembre: 252 notificaciones `fallida` de nueve noches con
//      CORREOS_APAGADOS dejaron la pantalla «Lo que se enviaría» en cero.
//
// LAS DOS JUNTAS SON LA PRUEBA. Demostrar solo la primera dejaría pasar
// una implementación que bloquea por todo --que no repite, pero tampoco
// avisa--; demostrar solo la segunda dejaría pasar una que no bloquea
// nunca.
//
// TODO DENTRO DE UNA TRANSACCIÓN QUE SE REVIERTE: esto corre contra la
// clínica de demostración local y no deja ni una fila.
//
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_no_dos_avisos_en_siete_dias.ts
// ---------------------------------------------------------------------

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  POLITICA_DIAS_ENTRE,
  colaDeResumenes,
} from "../recordatorios/resumenPreventivos";
import { politicaNumero } from "../clinica/politicas";

let fallas = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  console.log(
    `[${condicion ? "OK" : "FALLO"}] ${que}${
      detalle === undefined
        ? ""
        : ` ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`
    }`
  );
  if (!condicion) fallas += 1;
}

/** El día de la prueba. Fijo, para que las cuentas no dependan de cuándo corra. */
const HOY = "2026-12-14";

async function main() {
  exigirEntornoDeDesarrollo("verificar_no_dos_avisos_en_siete_dias");

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = 'clinica-all-pets'`
  );
  if (t.rows.length === 0) throw new Error("No existe clinica-all-pets.");
  const tenantId = t.rows[0].id;
  console.log(`Clinica de prueba: ${t.rows[0].nombre}\n`);

  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);

    // -----------------------------------------------------------------
    // El escenario: un dueño con una mascota y una vacuna vencida hace
    // bastante, para que pase los cortes de revisión y de antigüedad.
    // -----------------------------------------------------------------
    const dueno = await db.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
       VALUES ($1, 'Prueba Antirrepetido', 'antirrepetido@prueba.local', '88880000')
       RETURNING id`,
      [tenantId]
    );
    const duenoId = dueno.rows[0].id;

    const paciente = await db.query<{ id: string }>(
      // `numero_expediente` es NOT NULL y es un consecutivo por clinica:
      // se calcula, no se inventa. Leido del esquema tras el primer
      // intento, que fallo con el NOT NULL.
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
       VALUES ($1, $2, 'Perro de prueba', 'perro', 'activo',
               (SELECT COALESCE(max(numero_expediente), 0) + 1
                  FROM pacientes WHERE tenant_id = $1))
       RETURNING id`,
      [tenantId, duenoId]
    );
    const pacienteId = paciente.rows[0].id;

    // La vacuna: aplicada hace rato y vencida dentro de la ventana que el
    // job mira. La fecha de aplicación tiene que ser vieja para pasar el
    // corte de revisión de 90 días.
    await db.query(
      // NO HAY COLUMNA `estado`: una fila de cuidados_preventivos ES una
      // aplicacion hecha. `historico` distingue las que vienen de la
      // importacion de las que registro la clinica. Leido del esquema.
      // `cuidado_registrado_o_importado` exige que la fila tenga quien la
      // registro O de que sistema vino: una aplicacion sin origen no se
      // puede auditar. La prueba usa `origen_sistema`, que es lo que mas
      // se parece al caso real --los 1 440 importados--.
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, vacuna, fecha_aplicacion,
          fecha_proxima_recomendada, historico, origen_sistema)
       VALUES ($1, $2, 'vacunacion', 'Rabia', $3::date - 400,
               $3::date - 30, false, 'prueba_antirrepetido')`,
      [tenantId, pacienteId, HOY]
    );

    // LA MASCOTA TIENE QUE HABER VENIDO. `VINO_EN_LOS_ULTIMOS_TRES_ANIOS`
    // exige una atencion, una cita completada o una cuenta: un paciente
    // que nunca piso la clinica no recibe recordatorios, y eso es
    // deliberado --es el filtro que evita escribirle a los 1 308
    // importados que nadie volvio a ver--. Sin esta atencion, el
    // escenario no entra y la prueba no demuestra nada; la primera
    // version la olvido y la propia prueba lo dijo en vez de dar OK.
    await db.query(
      // `atencion_con_medico_o_importada`: una atencion sin medico tiene
      // que declarar de donde vino. Mismo criterio que los preventivos.
      `INSERT INTO atenciones (tenant_id, paciente_id, estado, creado_en, origen_sistema)
       VALUES ($1, $2, 'cerrada', now() - interval '60 days', 'prueba_antirrepetido')`,
      [tenantId, pacienteId]
    );

    // -----------------------------------------------------------------
    console.log("=== 1. Sin ningun aviso previo, el cliente entra ===");
    // -----------------------------------------------------------------
    const primera = await colaDeResumenes(db, tenantId, { hoy: HOY });
    const estaPrimera = primera.some((d) => d.propietarioId === duenoId);
    assert(
      estaPrimera,
      "el dueño con una vacuna vencida entra en la cola",
      `${primera.length} dueño(s) en la cola`
    );
    if (!estaPrimera) {
      // SIN ESTO NO SE PUEDE DEMOSTRAR NADA: si el escenario no entra,
      // las dos mitades siguientes pasarían «por ausencia» y la prueba
      // diría OK sin haber probado la regla. Se dice y se corta.
      console.log(
        "\nEL ESCENARIO NO ENTRA EN LA COLA: no se puede demostrar la regla.\n" +
          "Revisar los cortes de revisión y de antigüedad antes de leer el resto."
      );
      await db.query("ROLLBACK");
      console.log("HAY FALLOS — 1.");
      process.exitCode = 1;
      return;
    }

    // -----------------------------------------------------------------
    console.log("\n=== 2. LO QUE LLEGO BLOQUEA: no hay dos en 7 dias ===");
    // -----------------------------------------------------------------
    //
    // Los tres estados que significan «al dueño le llegó algo», uno por
    // uno y no solo el primero: si alguno no bloqueara, el job de mañana
    // armaría un segundo resumen para el mismo dueño.
    for (const estado of ["enviada", "asistida", "encolada"]) {
      await db.query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido,
            canal, estado, creado_en)
         VALUES ($1, 'resumen_preventivos', 'propietario', $2,
                 'Prueba', 'Prueba', 'correo', $3, now())`,
        [tenantId, duenoId, estado]
      );
      const cola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(
        !cola.some((d) => d.propietarioId === duenoId),
        `con una notificacion «${estado}» de hoy, el dueño NO vuelve a entrar`,
        `${cola.length} dueño(s) en la cola`
      );
      await db.query(
        `DELETE FROM notificaciones WHERE tenant_id = $1 AND destinatario_id = $2`,
        [tenantId, duenoId]
      );
    }

    // EL BORDE DE LA VENTANA. Con el aviso justo adentro bloquea; con el
    // aviso un día más viejo que la ventana, ya no. Es lo que convierte
    // «no recibe dos» en «no recibe dos EN 7 DIAS».
    // LA VENTANA SE LEE DE LA MISMA POLITICA QUE USA EL JOB, no de un 7
    // escrito aca: si la clinica la cambia a 10, la prueba tiene que
    // seguir midiendo la regla y no un numero viejo. Es el patron del
    // verificador que fija un literal en vez de la propiedad.
    const ventana = await politicaNumero(db, tenantId, POLITICA_DIAS_ENTRE);
    console.log(`    (la ventana configurada son ${ventana} dias)`);

    await db.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido,
          canal, estado, creado_en)
       VALUES ($1, 'resumen_preventivos', 'propietario', $2, 'Prueba', 'Prueba',
               'correo', 'enviada', now() - ($3::int || ' days')::interval + interval '1 hour')`,
      [tenantId, duenoId, ventana]
    );
    const enElBorde = await colaDeResumenes(db, tenantId, { hoy: HOY });
    assert(
      !enElBorde.some((d) => d.propietarioId === duenoId),
      `un aviso de hace ${ventana} dias menos una hora TODAVIA bloquea`,
      "el borde de adentro"
    );
    await db.query(`DELETE FROM notificaciones WHERE tenant_id = $1 AND destinatario_id = $2`, [
      tenantId,
      duenoId,
    ]);

    await db.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido,
          canal, estado, creado_en)
       VALUES ($1, 'resumen_preventivos', 'propietario', $2, 'Prueba', 'Prueba',
               'correo', 'enviada', now() - ($3::int || ' days')::interval - interval '1 hour')`,
      [tenantId, duenoId, ventana]
    );
    const fueraDeLaVentana = await colaDeResumenes(db, tenantId, { hoy: HOY });
    assert(
      fueraDeLaVentana.some((d) => d.propietarioId === duenoId),
      `y uno de hace ${ventana} dias mas una hora ya NO bloquea: la ventana termina`,
      "el borde de afuera"
    );
    await db.query(`DELETE FROM notificaciones WHERE tenant_id = $1 AND destinatario_id = $2`, [
      tenantId,
      duenoId,
    ]);

    // -----------------------------------------------------------------
    console.log("\n=== 3. LO QUE NO LLEGO NO BLOQUEA ===");
    // -----------------------------------------------------------------
    //
    // Es la otra mitad, y es la que el defecto del 13 de diciembre
    // destapó: 252 notificaciones `fallida` --nueve noches con los
    // correos apagados-- dejaban la lista en cero. Nadie había recibido
    // nada.
    for (const estado of ["fallida", "simulada", "vencida"]) {
      await db.query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido,
            canal, estado, creado_en)
         VALUES ($1, 'resumen_preventivos', 'propietario', $2,
                 'Prueba', 'Prueba', 'correo', $3, now())`,
        [tenantId, duenoId, estado]
      );
      const cola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(
        cola.some((d) => d.propietarioId === duenoId),
        `con una notificacion «${estado}», el dueño SI entra: no le llego nada`,
        `${cola.length} dueño(s) en la cola`
      );
      await db.query(
        `DELETE FROM notificaciones WHERE tenant_id = $1 AND destinatario_id = $2`,
        [tenantId, duenoId]
      );
    }

    // -----------------------------------------------------------------
    console.log("\n=== 4. El aviso de OTRO dueño no bloquea a este ===");
    // -----------------------------------------------------------------
    const otro = await db.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, email)
       VALUES ($1, 'Otro Dueño Prueba', 'otro@prueba.local') RETURNING id`,
      [tenantId]
    );
    await db.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido,
          canal, estado, creado_en)
       VALUES ($1, 'resumen_preventivos', 'propietario', $2, 'Prueba', 'Prueba',
               'correo', 'enviada', now())`,
      [tenantId, otro.rows[0].id]
    );
    const conOtro = await colaDeResumenes(db, tenantId, { hoy: HOY });
    assert(
      conOtro.some((d) => d.propietarioId === duenoId),
      "el tope es POR CLIENTE: el aviso de otro dueño no lo frena"
    );

    await db.query("ROLLBACK");
    console.log("\n(Todo revertido: la prueba no dejo ni una fila.)");
  } catch (e) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    db.release();
  }

  console.log("");
  if (fallas > 0) {
    console.log(`HAY FALLOS — ${fallas}.`);
    process.exitCode = 1;
  } else {
    console.log("DEMOSTRADO: un cliente no puede recibir dos recordatorios en la ventana.");
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
