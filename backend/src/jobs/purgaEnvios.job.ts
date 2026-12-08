import { Pool } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { purgarEnvios } from "../envios/purga";
import { programar } from "./reloj";

// ---------------------------------------------------------------------
// LA PURGA DIARIA DE LOS ENVÍOS (punto 25, §2)
//
// Pasado el plazo de retención de cada clínica, borra el contenido de
// los mensajes viejos y conserva el registro mínimo.
//
// ---------------------------------------------------------------------
// UNA VEZ POR DÍA Y NO AL ARRANCAR
// ---------------------------------------------------------------------
//
// A diferencia de la auditoría de RLS —que es un chequeo de lectura y
// corre también al levantar el servidor—, esto BORRA. Un reinicio del
// backend no es un motivo para purgar, y en un despliegue con dos
// reinicios seguidos correría dos veces el mismo día sin que nadie lo
// pidiera.
//
// A las 03:10, que es la hora más tranquila: después del cierre de caja
// de cualquier zona horaria del continente y antes de que la clínica
// abra.
//
// ---------------------------------------------------------------------
// CADA CLÍNICA CON SU ALCANCE
// ---------------------------------------------------------------------
//
// No se purga con `pool` directo aunque sea más corto: `conAlcanceTenant`
// pone `app.tenant_id` y deja que la RLS haga de red. Un UPDATE sin
// alcance que se equivoque en el WHERE borraría contenido de otra
// clínica, y acá eso no se puede deshacer.
// ---------------------------------------------------------------------

export async function ejecutarPurgaDeEnvios(p: Pool = pool): Promise<{
  clinicas: number;
  filas: number;
}> {
  const tenants = await p.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE estado_suscripcion <> 'eliminada' ORDER BY nombre`
  );

  let filas = 0;
  let clinicas = 0;
  for (const t of tenants.rows) {
    try {
      const hecho = await conAlcanceTenant(t.id, (db) => purgarEnvios(db, t.id, null));
      if (hecho.total > 0) {
        clinicas += 1;
        filas += hecho.total;
        console.log(
          `[purgaEnvios.job] ${t.nombre}: ${hecho.total} fila(s), retención de ` +
            `${hecho.retencionMeses} mes(es).`
        );
      }
    } catch (err) {
      // Una clínica que falle no detiene a las demás: el error se
      // escribe y el job sigue. Es la misma decisión que en el job de
      // notificaciones, y por el mismo motivo —un fallo de una no es
      // razón para dejar a las otras sin purgar—.
      console.error(`[purgaEnvios.job] ${t.nombre}: no se pudo purgar`, err);
    }
  }
  if (filas > 0) {
    console.log(`[purgaEnvios.job] ${filas} fila(s) purgada(s) en ${clinicas} clínica(s).`);
  }
  return { clinicas, filas };
}

export function iniciarJobPurgaEnvios() {
  programar("10 3 * * *", () => {
    ejecutarPurgaDeEnvios(pool).catch((err) =>
      console.error("[purgaEnvios.job] Error en el job", err)
    );
  });
}
