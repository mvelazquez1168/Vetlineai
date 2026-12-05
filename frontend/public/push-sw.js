/*
 * LOS AVISOS PUSH, DENTRO DEL SERVICE WORKER — fase 4, punto 2.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ES UN ARCHIVO SUELTO Y NO PARTE DEL BUNDLE
 * ---------------------------------------------------------------------
 *
 * El service worker lo genera workbox en modo `generateSW`: no hay un
 * archivo fuente del worker donde escribir esto. `workbox.importScripts`
 * es el enganche previsto justamente para esto, y deja el worker
 * generado intacto. La alternativa —pasar a `injectManifest`— obligaría
 * a mantener a mano toda la configuración de caché que hoy escribe
 * workbox, y que ya costó tres hallazgos reales afinar.
 *
 * ---------------------------------------------------------------------
 * EL TOQUE ABRE LA PESTAÑA QUE YA ESTÁ ABIERTA
 * ---------------------------------------------------------------------
 *
 * Si la app ya está abierta, se la enfoca y se le avisa a dónde ir. Si
 * se abriera una ventana nueva cada vez, el cliente terminaría con
 * cuatro copias de la app y la sesión repartida entre ellas.
 */

self.addEventListener("push", (evento) => {
  let datos = {};
  try {
    datos = evento.data ? evento.data.json() : {};
  } catch (err) {
    datos = {};
  }

  // SIN TÍTULO NO SE MUESTRA NADA. El navegador exige mostrar una
  // notificación por cada push recibido (`userVisibleOnly`), pero una
  // con texto de relleno sería peor que ninguna: si el contenido no
  // llegó, el aviso igual está en el correo y en la pantalla 16.
  const titulo = typeof datos.titulo === "string" ? datos.titulo : null;
  if (!titulo) return;

  evento.waitUntil(
    self.registration.showNotification(titulo, {
      body: typeof datos.cuerpo === "string" ? datos.cuerpo : "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: typeof datos.url === "string" ? datos.url : null },
      // UN AVISO REEMPLAZA AL ANTERIOR. Tres recordatorios de dosis
      // apilados en la barra no se leen: se barren.
      tag: "vetline-aviso",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = (evento.notification.data && evento.notification.data.url) || null;

  evento.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((ventanas) => {
        for (const ventana of ventanas) {
          // CUALQUIER VENTANA DE LA APP SIRVE: el destino es una ruta
          // dentro de `/c/<clinica>/`, y la propia app sabe navegar.
          if (ventana.url.includes("/c/")) {
            ventana.postMessage({ tipo: "vetline:ir", destino });
            return ventana.focus();
          }
        }
        return self.clients.openWindow(destino || "/");
      })
  );
});
