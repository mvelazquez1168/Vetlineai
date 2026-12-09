// ---------------------------------------------------------------------
// Guardar un blob como archivo, en un solo lugar.
//
// Este bloque —crear el object URL, un <a> invisible, clickearlo,
// sacarlo del DOM y revocar el URL— estaba copiado en cinco pantallas
// (el .docx del informe, el PDF del reporte de atenciones, la
// exportación de la clínica, el PDF/XML del comprobante y el dashboard).
// Cinco copias del mismo gesto es cinco lugares donde arreglar el día
// que un navegador cambie de criterio, y ya estaban divergiendo en el
// tiempo de revocación.
//
// EL `revokeObjectURL` NO ES OPCIONAL y tampoco puede ser inmediato: el
// navegador necesita el URL vivo mientras arranca la descarga, y si no
// se revoca nunca, el blob queda en memoria hasta que se recarga la
// página. Treinta segundos alcanza para las dos cosas.
// ---------------------------------------------------------------------

export function guardarComoArchivo(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// ---------------------------------------------------------------------
// DESCARGAR UN ARCHIVO DE LA API, CON LA SESIÓN
// ---------------------------------------------------------------------
//
// DEFECTO QUE ESTO CIERRA, medido en producción el 8 de diciembre:
// Inventario → Toma física → «Descargar la planilla» era un
// `<a href="/api/inventario/conteos/<id>/planilla.xlsx">`. Un enlace
// directo **no manda la cabecera Authorization**, así que el navegador
// abría la API en una pestaña y mostraba:
//
//     {"error":"No autenticado. Falta el token."}
//
// No es un problema de permisos: es que el token no viaja en un enlace.
// Y el síntoma es peor que un error, porque deja al usuario mirando un
// JSON en una pestaña sin saber qué hizo mal.
//
// ---------------------------------------------------------------------
// EL NOMBRE SALE DE LA RESPUESTA, NO DE LA PANTALLA
// ---------------------------------------------------------------------
//
// El backend ya manda `Content-Disposition: filename="…"`, y
// `apiFetchFile` lo lee. Ese nombre es el bueno: lo arma quien conoce el
// contenido —el grupo del conteo, el rango de fechas del reporte— y no
// la pantalla que apretó el botón. El `nombreSiFalta` es solo el
// respaldo para cuando el backend no lo manda.
// ---------------------------------------------------------------------

/**
 * Pide un archivo a la API con la sesión y lo guarda.
 *
 * `ruta` es la del backend, con o sin el prefijo `/api`.
 */
export async function descargarConSesion(ruta: string, nombreSiFalta: string): Promise<void> {
  const { apiFetchFile } = await import("./api");
  const { blob, filename } = await apiFetchFile(ruta.replace(/^\/api/, ""));
  guardarComoArchivo(blob, filename ?? nombreSiFalta);
}
