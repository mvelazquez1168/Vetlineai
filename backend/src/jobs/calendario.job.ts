import cron from "node-cron";
import { pool } from "../db";
import { corridaDeCalendario, renovarCanales } from "../calendario/sincronizar";
import { proveedorCalendarioActivo } from "../calendario/proveedorCalendarioActivo";
import { urlDeAvisosCalendario } from "../calendario/rutaDeAvisos";

// ---------------------------------------------------------------------
// El trabajo que mantiene los calendarios al día (prompt 05, §4).
//
// Hace tres cosas por corrida, en este orden y no en otro:
//
//   1. **vacía la cola de salida** — lo que las citas dejaron encolado;
//   2. **trae los cambios entrantes** de las conexiones que lo necesitan;
//   3. **reconcilia** las que llevan más de seis horas sin reconciliar.
//
// EL ORDEN IMPORTA: si se reconciliara antes de vaciar la cola, la
// reconciliación vería «falta el evento de esta cita» para cada cita
// recién creada que todavía está en la cola, y encolaría un duplicado.
//
// EN DESARROLLO ESTE JOB ES EL ÚNICO MECANISMO ENTRANTE. Los avisos push
// de Google no pueden alcanzar `localhost`, así que no hay nada que
// empuje: la corrida periódica hace ese papel. En producción, con el
// canal abierto, los avisos llegan en segundos y esta corrida queda como
// red de seguridad. Está dicho en el manual porque es la única
// diferencia visible de comportamiento entre los dos ambientes.
//
// Usa el pool ADMIN porque recorre todos los tenants a propósito, igual
// que `notificaciones.job.ts`; cada escritura va por `conAlcanceTenant`
// y nunca pierde la red de RLS.
// ---------------------------------------------------------------------

/**
 * Cada cuánto corre.
 *
 * Dos minutos y no uno: cada corrida puede implicar una llamada de red
 * por conexión conectada, y una clínica con ocho médicos conectados son
 * ocho llamadas. Con dos minutos, un cambio hecho en el calendario del
 * médico está en Vetline antes de que termine de guardar el siguiente.
 */
const CADA = "*/2 * * * *";

/** La renovación de canales es diaria: Google los caduca en días, no en minutos. */
const CADA_DIA = "17 4 * * *";

let corriendo = false;

export async function corridaDelCalendario(): Promise<void> {
  // UN SOLO PASE A LA VEZ. Dos corridas en paralelo tomarían filas
  // distintas de la cola (el `SKIP LOCKED` lo garantiza), pero la
  // sincronización entrante de la misma conexión sí se pisaría: las dos
  // leerían el mismo `sync_token` y la segunda lo retrocedería.
  if (corriendo) return;
  corriendo = true;
  try {
    const r = await corridaDeCalendario(pool);
    if (
      r.enviados + r.conError + r.entrantesAplicados + r.entrantesRechazados + r.bloquesGuardados >
      0
    ) {
      console.log(
        `[calendario] enviados=${r.enviados} conError=${r.conError} entrantes=${r.entrantesAplicados} rechazados=${r.entrantesRechazados} bloques=${r.bloquesGuardados}`
      );
    }
  } catch (e) {
    console.error("[calendario] la corrida falló:", e instanceof Error ? e.message : e);
  } finally {
    corriendo = false;
  }
}

export function iniciarJobCalendario(): void {
  const proveedor = proveedorCalendarioActivo();

  cron.schedule(CADA, () => {
    void corridaDelCalendario();
  });

  cron.schedule(CADA_DIA, () => {
    void renovar("renovación diaria");
  });

  console.log(
    `[calendario] job iniciado (cada 2 minutos). Proveedor: ${proveedor.nombre.toUpperCase()}.`
  );

  // ------------------------------------------------------------------
  // LOS CANALES SE ABREN AL ARRANCAR, NO SOLO A LAS 4:17.
  //
  // Antes la única apertura era la renovación diaria. Eso significaba
  // que al desplegar —o al reiniciar el contenedor— las conexiones ya
  // existentes se quedaban sin canal hasta la madrugada siguiente, y
  // entretanto los avisos no llegaban: la agenda se actualizaba con los
  // dos minutos de la corrida y nadie podía distinguirlo de «los avisos
  // no funcionan».
  //
  // EL RETRASO NO ES DECORATIVO. Google **valida la dirección en el
  // acto**: al recibir el `watch` manda un POST de sincronización, y si
  // nadie contesta, el canal no queda abierto. Este código corre dentro
  // del callback de `app.listen`, así que el servidor ya escucha; el
  // margen es para que el proxy de adelante también esté sirviendo esa
  // ruta cuando el contenedor acaba de levantar.
  // ------------------------------------------------------------------
  if (urlDeAvisosCalendario()) {
    setTimeout(() => void renovar("arranque"), 15_000).unref();
  }
}

/**
 * Abre o renueva los canales de aviso, y **dice por qué** cuando no se
 * puede.
 *
 * El motivo importa: si Google rechaza la dirección por falta de
 * verificación del dominio, eso no se arregla desde el código y hay que
 * verlo en el registro. Antes el error se descartaba en silencio.
 */
async function renovar(cuando: string): Promise<void> {
  const url = urlDeAvisosCalendario();
  if (!url) {
    // En desarrollo es lo esperado y no es una falla: sin una URL
    // pública con HTTPS, Google no tiene a dónde llamar.
    console.log(
      `[calendario] ${cuando}: sin BACKEND_URL_PUBLICA con https, no hay avisos push. ` +
        "La corrida de 2 minutos es el único mecanismo entrante."
    );
    return;
  }
  try {
    const r = await renovarCanales(pool, url);
    console.log(
      `[calendario] ${cuando}: ${r.abiertos} canal(es) de avisos abiertos sobre ${url}` +
        (r.fallidos > 0 ? `, ${r.fallidos} con error: ${r.motivos.join(" | ")}` : "")
    );
  } catch (e) {
    console.error(
      `[calendario] ${cuando}: no se pudieron renovar los canales:`,
      e instanceof Error ? e.message : e
    );
  }
}
