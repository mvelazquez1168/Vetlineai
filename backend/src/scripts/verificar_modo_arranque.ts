// Verificador: EL MODO DE ARRANQUE DE UNA CLÍNICA — prompt 23, §1 y §2.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_modo_arranque.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA Y POR QUÉ IMPORTA
// ---------------------------------------------------------------------
//
// Medicavet opera en Vetline en diciembre mientras **factura en Digital
// Vet**. Un solo comprobante que se escape a Hacienda desde Vetline le
// rompe la declaración del mes: queda un documento electrónico que su
// contador no tiene.
//
// Por eso lo que se prueba acá no es «la pantalla no está»: es que
// **ningún camino conocido de emisión** pueda mandar nada. Los caminos
// son cuatro y ninguno pasa por la misma puerta:
//
//   1. `emitir()` — lo llaman el cobro de caja, la contingencia, las
//      notas de crédito y los borradores;
//   2. `intentarEnviar()` — lo llama el JOB DE LA COLA, que corre sin
//      sesión y sin pasar por ninguna ruta;
//   3. las rutas HTTP de facturación;
//   4. el módulo apagado, que esconde las pantallas.
//
// El 2 es el que convierte esto en un verificador y no en una
// formalidad: un comprobante encolado ANTES del bloqueo no puede salir
// después solo porque el job lo encontró.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  EmisionBloqueada,
  bloquearEmision,
  liberarEmision,
  motivoDeBloqueo,
} from "../facturacion/bloqueoEmision";
import { emitir, intentarEnviar } from "../facturacion/emision";
import { moduloHabilitado } from "../tenantModulos";
import { emitirNotificacion } from "../notificaciones";
import { hoyEnLaClinica } from "../fecha";
import { correoSoloA, correosApagados } from "../entorno";
import { seSimulaElEnvio } from "../email";
import { esCorreoAlPersonal } from "../correos";

const PREFIJO = "probe-arranque";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar(): Promise<void> {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_modo_arranque");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n=== 1. El bloqueo se pone, se lee y exige un motivo ===");
    // =================================================================
    assert((await motivoDeBloqueo(tenantId)) === null, "una clínica nueva no está bloqueada");

    await conAlcanceTenant(tenantId, (db) =>
      bloquearEmision(db, tenantId, "Diciembre 2026: la clínica factura en Digital Vet.")
    );
    assert(
      (await motivoDeBloqueo(tenantId))?.includes("Digital Vet") === true,
      "el bloqueo queda puesto, con su motivo legible",
      await motivoDeBloqueo(tenantId)
    );

    let sinMotivo = false;
    try {
      await conAlcanceTenant(tenantId, (db) => bloquearEmision(db, tenantId, "   "));
    } catch {
      sinMotivo = true;
    }
    assert(sinMotivo, "un bloqueo SIN MOTIVO se rechaza: nadie sabría qué levantar");

    // =================================================================
    console.log("\n=== 2. Ningún camino de emisión pasa el bloqueo ===");
    // =================================================================

    // --- Camino 1: `emitir()` ---------------------------------------
    //
    // Se llama con un documento VACÍO a propósito. Si el bloqueo no
    // estuviera primero, lo que saltaría es un error de validación del
    // documento, y entonces la aserción pasaría por el motivo
    // equivocado. Lo que tiene que saltar es `EmisionBloqueada`.
    let error1: unknown = null;
    try {
      await emitir(tenantId, {} as never);
    } catch (e) {
      error1 = e;
    }
    assert(
      error1 instanceof EmisionBloqueada,
      "`emitir()` --el cobro de caja, la contingencia, las notas y los borradores-- se frena",
      error1 instanceof Error ? error1.message.slice(0, 90) : error1
    );

    // --- Camino 2: `intentarEnviar()`, el del job de la cola ---------
    let error2: unknown = null;
    try {
      await intentarEnviar(tenantId, "00000000-0000-0000-0000-000000000000");
    } catch (e) {
      error2 = e;
    }
    assert(
      error2 instanceof EmisionBloqueada,
      "`intentarEnviar()` --el JOB DE LA COLA, que corre sin sesión-- se frena ANTES de mirar el comprobante",
      error2 instanceof Error ? error2.message.slice(0, 90) : error2
    );

    // ESTE ES EL ESCENARIO QUE IMPORTA: un comprobante que quedó en cola
    // antes del bloqueo. El job lo va a encontrar igual; lo que no puede
    // es mandarlo. Se comprueba que el freno ocurre sin siquiera leer la
    // fila —el id de arriba no existe y aun así falló por el bloqueo, no
    // por «no existe el comprobante»—.
    assert(
      error2 instanceof EmisionBloqueada &&
        !String((error2 as Error).message).includes("No existe el comprobante"),
      "y se frena por el bloqueo, no por casualidad: ni llega a buscar el comprobante"
    );

    // --- Camino 3: el módulo de facturación -------------------------
    const habilitado = await conAlcanceTenant(tenantId, (db) =>
      moduloHabilitado(db, tenantId, "facturacion")
    );
    assert(
      habilitado === false,
      "el módulo de facturación nace APAGADO: las pantallas no aparecen",
      habilitado
    );

    // =================================================================
    console.log("\n=== 3. El bloqueo se levanta a propósito ===");
    // =================================================================
    await conAlcanceTenant(tenantId, (db) => liberarEmision(db, tenantId));
    assert((await motivoDeBloqueo(tenantId)) === null, "liberar borra el bloqueo");

    let error3: unknown = null;
    try {
      await emitir(tenantId, {} as never);
    } catch (e) {
      error3 = e;
    }
    assert(
      !(error3 instanceof EmisionBloqueada),
      "y entonces `emitir()` ya no falla POR EL BLOQUEO (falla por el documento vacío, que es otra cosa)",
      error3 instanceof Error ? error3.message.slice(0, 70) : error3
    );

    // =================================================================
    console.log("\n=== 4. Los módulos del arranque ===");
    // =================================================================
    // Lo que el prompt pide encendido y apagado en diciembre. Se
    // comprueba el DERIVADO, no una bandera: «atención sin cobro» es
    // «caja apagada», y «inventario sin movimientos» es «inventario
    // apagado». Guardarlos aparte sería el mismo dato dos veces.
    for (const modulo of ["ventas", "facturacion", "inventario"] as const) {
      const m = await conAlcanceTenant(tenantId, (db) =>
        moduloHabilitado(db, tenantId, modulo)
      );
      assert(m === false, `«${modulo}» está apagado, así que nada lo usa por detrás`);
    }

    // =================================================================
    console.log("\n=== 5. Los correos del arranque ===");
    // =================================================================
    await conAlcanceTenant(tenantId, (db) =>
      db
        .query(
          `INSERT INTO configuracion_notificaciones (tenant_id, envios_desde, piloto_medicos)
           VALUES ($1, CURRENT_DATE, '{}')
           ON CONFLICT (tenant_id) DO UPDATE SET envios_desde = EXCLUDED.envios_desde`,
          [tenantId]
        )
        .then(() => undefined)
    );
    const cfg = await pool.query<{ envios_desde: string | null; piloto_medicos: string[] }>(
      `SELECT envios_desde, piloto_medicos FROM configuracion_notificaciones WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      cfg.rows[0]?.envios_desde !== null,
      "la fecha de corte de envíos se guarda: nada anterior sale, aunque el historial importado lo tenga"
    );
    assert(
      Array.isArray(cfg.rows[0]?.piloto_medicos),
      "y el modo piloto acepta una lista de médicos (vacía = sin filtro)"
    );

    // =================================================================
    console.log("\n=== 6. El freno FRENA de verdad, no solo existe la columna ===");
    // =================================================================
    //
    // Es la diferencia entre este verificador y uno decorativo. Dos
    // columnas nuevas que nadie lee son el defecto que este proyecto ya
    // encontró media docena de veces, así que acá se emite un aviso de
    // verdad y se mira si salió.
    const { medicoPiloto, otroMedico, pacienteDelPiloto, pacienteAjeno, propietarioId } =
      await conAlcanceTenant(tenantId, async (db) => {
        const persona = async (nombre: string) =>
          (
            await db.query<{ id: string }>(
              `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico,
                                     es_admin_clinica, colegiatura, estado)
               VALUES ($1,$2,$3,'x',true,false,$4,'activo') RETURNING id`,
              [tenantId, nombre, `${PREFIJO}-${nombre}@probe.test`, `CMV-${nombre}`]
            )
          ).rows[0].id;
        const medicoPiloto = await persona("piloto");
        const otroMedico = await persona("otra");
        const propietarioId = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,'Dueño del piloto','88880002',$2) RETURNING id`,
            [tenantId, `${PREFIJO}-dueno@probe.test`]
          )
        ).rows[0].id;
        const paciente = async (nombre: string, exp: number) =>
          (
            await db.query<{ id: string }>(
              `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
               VALUES ($1,$2,$3,'perro','activo',$4) RETURNING id`,
              [tenantId, propietarioId, nombre, exp]
            )
          ).rows[0].id;
        const pacienteDelPiloto = await paciente("DelPiloto", 1);
        const pacienteAjeno = await paciente("Ajeno", 2);

        // Cada paciente, con una cita de su médico. Es lo que el freno
        // mira para decidir de quién es el aviso.
        for (const [pac, med] of [
          [pacienteDelPiloto, medicoPiloto],
          [pacienteAjeno, otroMedico],
        ] as const) {
          await db.query(
            `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                                duracion_minutos, estado)
             VALUES ($1,$2,$3,CURRENT_DATE,'09:00','09:30',30,'programada')`,
            [tenantId, pac, med]
          );
        }
        return { medicoPiloto, otroMedico, pacienteDelPiloto, pacienteAjeno, propietarioId };
      });

    const avisar = async (pacienteId: string): Promise<boolean> => {
      const id = await conAlcanceTenant(tenantId, (db) =>
        emitirNotificacion(db, {
          tenantId,
          tipo: "confirmacion_cita",
          destinatarioTipo: "propietario",
          destinatarioId: propietarioId,
          pacienteId,
          asunto: "Prueba del modo de arranque",
          contenido: "Prueba del modo de arranque.",
          datosCorreo: {
            nombrePaciente: "Prueba",
            fecha: "9 de diciembre",
            hora: "09:00",
            medicoNombre: "Medica del piloto",
          },
        })
      );
      const r = await pool.query<{ estado: string; error: string | null }>(
        `SELECT estado, error FROM notificaciones WHERE id = $1`,
        [id]
      );
      const f = r.rows[0];
      // LO QUE SE MIDE ES SI EL MODO DE ARRANQUE LO FRENÓ, no si el
      // correo llegó. `encolada` es un SÍ: pasó todos los frenos y está
      // esperando la franja horaria de contacto, que es otra regla y
      // tiene su propio verificador. Confundir las dos haría que esta
      // prueba fallara a las 8 de la noche por el motivo equivocado.
      const frenadoPorElArranque =
        (f?.error ?? "").includes("Modo piloto") ||
        (f?.error ?? "").includes("programados para empezar");
      return !frenadoPorElArranque;
    };

    // --- Con la fecha de corte en el futuro, no sale nada -----------
    await pool.query(
      `UPDATE configuracion_notificaciones SET envios_desde = CURRENT_DATE + 10, piloto_medicos = '{}'
        WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(
      (await avisar(pacienteDelPiloto)) === false,
      "con la fecha de corte en el futuro, el aviso se REGISTRA pero NO sale"
    );

    // --- Con el corte cumplido y el piloto puesto -------------------
    // EL DÍA DE LA CLÍNICA, no `CURRENT_DATE`. La primera versión de
    // esta prueba usaba `CURRENT_DATE` --el día del servidor, en UTC--
    // y fallaba de madrugada: para Postgres ya era 3 de diciembre y
    // para la clínica todavía era 2, así que el corte quedaba «mañana»
    // y no salía nada.
    //
    // NO ES SOLO LA PRUEBA: quien encienda los envíos desde la pantalla
    // tiene que escribir el día de la clínica por el mismo motivo, o
    // los correos arrancan un día tarde. Queda anotado en la lista de
    // salida.
    const hoyClinica = await conAlcanceTenant(tenantId, (db) =>
      hoyEnLaClinica(db, tenantId)
    );
    await pool.query(
      `UPDATE configuracion_notificaciones
          SET envios_desde = $3::date, piloto_medicos = ARRAY[$2]::uuid[]
        WHERE tenant_id = $1`,
      [tenantId, medicoPiloto, hoyClinica]
    );
    assert(
      (await avisar(pacienteDelPiloto)) === true,
      "el paciente de la médica del piloto SÍ recibe"
    );
    assert(
      (await avisar(pacienteAjeno)) === false,
      "y el paciente de la otra médica NO: es lo que hace del piloto un piloto",
      otroMedico.slice(0, 8)
    );
    // =================================================================
    console.log("\n=== 7. El apagado de correos del ambiente ===");
    // =================================================================
    //
    // Dos interruptores distintos, y los dos tienen que FRENAR, no solo
    // existir. Se prueban cambiando el entorno del proceso y mirando la
    // decisión que toma el punto único de envío.
    const antesApagado = process.env.CORREOS_APAGADOS;
    const antesSoloA = process.env.CORREOS_SOLO_A;
    try {
      delete process.env.CORREOS_APAGADOS;
      delete process.env.CORREOS_SOLO_A;
      assert(!correosApagados(), "sin la variable puesta, los correos no estan apagados");
      assert(correoSoloA() === null, "y no hay casilla unica de prueba");

      process.env.CORREOS_APAGADOS = "1";
      assert(correosApagados(), "con CORREOS_APAGADOS=1 no sale nada hacia el proveedor");

      process.env.CORREOS_SOLO_A = "prueba@ejemplo.com";
      assert(
        correoSoloA() === "prueba@ejemplo.com",
        "y con CORREOS_SOLO_A todo va a esa casilla, nunca al cliente",
        correoSoloA()
      );

      // =============================================================
      console.log("\n=== 8. El apagado NO alcanza a los correos del personal ===");
      // =============================================================
      //
      // ES EL DEFECTO DEL 4 DE DICIEMBRE, en una aserción: con
      // `CORREOS_APAGADOS=1` puesto para el arranque de Medicavet,
      // «¿Olvidó su contraseña?» no mandó nada. El correo de
      // restablecimiento pasaba por la misma puerta que los avisos a los
      // dueños, y apagar los avisos dejó al personal sin poder entrar.
      //
      // Se prueba con el punto ÚNICO de envío y las dos clases de
      // correo, con las variables puestas como están en producción.
      assert(
        esCorreoAlPersonal("restablecimiento_contrasena") &&
          esCorreoAlPersonal("verificacion_correo") &&
          esCorreoAlPersonal("invitacion_medico") &&
          esCorreoAlPersonal("contrasena_cambiada"),
        "los cuatro correos que dan acceso al sistema estan marcados como del personal"
      );
      assert(
        !esCorreoAlPersonal("recordatorio_cita") &&
          !esCorreoAlPersonal("resumen_preventivos") &&
          !esCorreoAlPersonal("recompra_sugerida"),
        "y los avisos al cliente NO lo estan: si no, el apagado no apagaria nada"
      );

      // LA DECISION SE PRUEBA SIN MANDAR NADA: `seSimulaElEnvio` es el
      // punto unico que decide, y asi la asercion no depende de que
      // Resend este configurado ni le manda un correo a nadie.
      const antesReales = process.env.ENVIOS_REALES;
      try {
        // Como en produccion: ambiente NO local y el apagado puesto.
        process.env.ENVIOS_REALES = "1";
        assert(
          seSimulaElEnvio(false),
          "con el apagado puesto, el aviso al CLIENTE no sale: se simula"
        );
        assert(
          !seSimulaElEnvio(true),
          "y el del PERSONAL si sale, con el mismo apagado puesto"
        );

        // LA SEGUNDA EXCEPCION: el codigo de acceso de la app del
        // cliente a una direccion de la lista de prueba (union de la app
        // del cliente, 5 de diciembre). Sin esto la app no se puede
        // probar durante el arranque, porque el codigo ES la llave.
        //
        // Se prueba que la excepcion sea ESTRECHA: abre con la bandera
        // puesta y sigue cerrada sin ella. Quien decide si una direccion
        // esta en la lista es `clinicaDemostracion.ts`; aca se prueba la
        // puerta, no la lista.
        assert(
          !seSimulaElEnvio(false, true),
          "el codigo de acceso a una direccion de PRUEBA sale, con el apagado puesto"
        );
        assert(
          seSimulaElEnvio(false, false),
          "y a cualquier otra direccion sigue sin salir: la excepcion no se ensancho"
        );

        // Y el ambiente local sigue frenando TODO, tambien al personal.
        delete process.env.ENVIOS_REALES;
        assert(
          seSimulaElEnvio(true) && seSimulaElEnvio(false),
          "en un ambiente local sin ENVIOS_REALES=1 no sale nada, ni para el personal"
        );
        assert(
          seSimulaElEnvio(false, true),
          "ni el codigo de acceso a una direccion de prueba: el ambiente local manda sobre todo"
        );
      } finally {
        if (antesReales === undefined) delete process.env.ENVIOS_REALES;
        else process.env.ENVIOS_REALES = antesReales;
      }
    } finally {
      if (antesApagado === undefined) delete process.env.CORREOS_APAGADOS;
      else process.env.CORREOS_APAGADOS = antesApagado;
      if (antesSoloA === undefined) delete process.env.CORREOS_SOLO_A;
      else process.env.CORREOS_SOLO_A = antesSoloA;
    }
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

void main();
