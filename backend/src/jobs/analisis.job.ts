import { pool } from "../db";
import { clinicasConVentasQueLeer } from "../tenantModulos";
import { conAlcanceTenant } from "../alcanceTenant";
import { recalcularBase } from "../metricas/analisis";
import { programar } from "./reloj";

// ---------------------------------------------------------------------
// RECÁLCULO NOCTURNO DE LA BASE DEL ANÁLISIS — prompt 13, §1.
//
// «Se materializa y se recalcula de noche y a pedido.»
//
// DE NOCHE Y NO EN CADA CARGA porque la base cruza todos los cargos de
// la clínica contra la cadena de clientes unificados: es una pasada
// completa, no una consulta de pantalla. Y a pedido, porque quien acaba
// de cargar las ventas del día no tiene por qué esperar a la noche.
//
// A LAS 3 DE LA MAÑANA, hora del servidor: después del cierre de
// cualquier clínica y antes de que alguien abra la pantalla. No se usa
// la zona de cada clínica —como sí hacen los avisos al cliente— porque
// acá no hay nadie esperando el resultado a una hora puntual: lo que
// importa es que esté listo antes de la mañana.
//
// CADA CLÍNICA EN SU PROPIA TRANSACCIÓN, y un error en una no detiene a
// las demás: son clínicas distintas y el análisis de una no depende de
// la otra. El error se registra con el nombre de la clínica, porque «el
// job falló» sin decir en cuál obliga a revisarlas todas.
// ---------------------------------------------------------------------

export async function recalcularAnalisisDeTodas(): Promise<{
  clinicas: number;
  fallaron: string[];
}> {
  // Solo las clínicas que pueden usar el análisis: una suspendida o en
  // ventana de purga no necesita que le recalculemos nada.
  // SOLO LAS CLÍNICAS CON EL MÓDULO ENCENDIDO (§3 del ajuste del
  // 2026-12-01). El análisis de ventas y correlaciones es del módulo de ventas: una
  // clínica que lo tiene apagado no tiene por qué gastar tiempo de
  // servidor todas las noches en algo que no va a ver.
  //
  // El filtro de suscripción sigue siendo el mismo, dentro de
  // LAS CLÍNICAS CON VENTAS QUE LEER, no solo las que tienen la caja
  // encendida (urgente del 2026-12-03): una clínica con su historial
  // importado necesita estos cálculos igual, y es la que más los
  // necesita —tiene ocho años de ventas y ningún tablero—.
  // `clinicasConVentasQueLeer`: finalizada o en ventana de purga no
  // trabaja.
  const r = { rows: await clinicasConVentasQueLeer(pool) };

  const fallaron: string[] = [];
  for (const t of r.rows) {
    try {
      await conAlcanceTenant(t.id, (db) => recalcularBase(db, t.id));
    } catch (err) {
      fallaron.push(t.nombre);
      console.error(
        `[análisis] no se pudo recalcular la base de «${t.nombre}»:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  return { clinicas: r.rows.length - fallaron.length, fallaron };
}

export function iniciarJobAnalisis(): void {
  programar("0 3 * * *", () => {
    void recalcularAnalisisDeTodas().then(({ clinicas, fallaron }) => {
      console.log(
        `[análisis] base recalculada en ${clinicas} clínica(s)` +
          (fallaron.length > 0 ? `; fallaron: ${fallaron.join(", ")}` : "")
      );
    });
  });
}
