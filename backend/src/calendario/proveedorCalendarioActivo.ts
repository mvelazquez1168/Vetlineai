import { config } from "../config";
import { calendarioGoogle } from "./calendarioGoogle";
import { calendarioSimulado } from "./calendarioSimulado";
import { ProveedorCalendario } from "./proveedorCalendario";

// ---------------------------------------------------------------------
// LA PUERTA ÚNICA por donde se obtiene el proveedor de calendario.
//
// Mismo reparto que `facturacion/proveedorActivo.ts`: vive aparte de la
// interfaz para que la interfaz no importe a las implementaciones.
//
// EL DEFAULT ES EL SIMULADO, y no por comodidad: con el real por
// omisión, un ambiente de desarrollo mal configurado escribiría eventos
// en el calendario personal de un médico real. Para usar Google hay que
// pedirlo con CALENDARIO_PROVEEDOR=google.
// ---------------------------------------------------------------------

export function proveedorCalendarioActivo(): ProveedorCalendario {
  return config.calendarioProveedor === "google" ? calendarioGoogle : calendarioSimulado;
}

/**
 * Para el log de arranque: con qué calendario está corriendo.
 *
 * Se dice una vez y fuerte. Un sistema que cree estar simulando y está
 * escribiendo en el Google Calendar de alguien es un problema que se
 * descubre cuando el médico ve el evento.
 */
export function anunciarProveedorCalendario(): void {
  const p = proveedorCalendarioActivo();
  if (p === calendarioSimulado) {
    console.log(
      "[calendario] Proveedor: SIMULADO. Ningún evento sale hacia Google. La sincronización entrante se prueba con `cal_simulado_eventos`."
    );
    return;
  }
  const d = p.disponible();
  if (d.ok) {
    console.warn(
      "[calendario] Proveedor: GOOGLE CALENDAR (CALENDARIO_PROVEEDOR=google). Los eventos se escriben en los calendarios reales de las personas conectadas."
    );
  } else {
    console.error(
      `[calendario] Proveedor: GOOGLE CALENDAR pedido, pero falta ${d.falta}. Nadie va a poder conectar su calendario; el resto del sistema funciona igual.`
    );
  }
}
