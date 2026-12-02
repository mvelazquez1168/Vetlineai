import cron from "node-cron";
import { pool } from "../db";
import { config } from "../config";
import { corridaDeCalendario, renovarCanales } from "../calendario/sincronizar";
import { proveedorCalendarioActivo } from "../calendario/proveedorCalendarioActivo";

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
    void (async () => {
      try {
        // La URL que Google va a llamar. Tiene que ser HTTPS y de un
        // dominio verificado; `abrirCanal` devuelve `null` cuando no lo
        // es, así que en desarrollo esto no hace nada y no falla.
        const url = `${config.backendUrlPublica ?? ""}/api/calendario/avisos`;
        const n = await renovarCanales(pool, url);
        if (n > 0) console.log(`[calendario] ${n} canales de avisos renovados.`);
      } catch (e) {
        console.error(
          "[calendario] no se pudieron renovar los canales:",
          e instanceof Error ? e.message : e
        );
      }
    })();
  });

  console.log(
    `[calendario] job iniciado (cada 2 minutos). Proveedor: ${proveedor.nombre.toUpperCase()}.`
  );
}
