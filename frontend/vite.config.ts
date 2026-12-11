import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import type { ViteDevServer } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * EN DESARROLLO, `/c/<clinica>` TAMBIEN TIENE QUE SERVIR LA APP DEL
 * CLIENTE.
 *
 * En produccion eso lo hace nginx (`location /c/` en `nginx.conf`). El
 * servidor de Vite no sabe nada de eso: ante una ruta que no es un
 * archivo sirve `index.html`, o sea la app de la CLINICA. Sin este
 * plugin la app del cliente no se puede abrir en desarrollo, y la unica
 * forma de probarla seria construir la imagen.
 *
 * Es SOLO de desarrollo (`apply: "serve"`): no participa del build.
 */
/**
 * LA APP DEL CLIENTE NO LLEVA EL MANIFIESTO DE LA PLATAFORMA.
 *
 * `vite-plugin-pwa` inyecta `<link rel="manifest" href="/manifest.webmanifest">`
 * en TODAS las entradas del build; no tiene forma de excluir una. Ese
 * manifiesto dice «Vetline Ai», con el azul de la plataforma y
 * `start_url: "/"`: correcto para el personal y equivocado para el
 * cliente, que al instalar el ícono terminaba abriendo el sistema de
 * la clínica.
 *
 * Este plugin corre DESPUÉS (`order: "post"`) y, solo en
 * `app-cliente.html`, borra el que inyectó el otro. El de la clínica
 * ya está escrito en el HTML con `__SLUG__`.
 *
 * SE BORRA POR EXPRESIÓN REGULAR Y NO POR CADENA EXACTA: el orden de
 * los atributos que emite el plugin no es un contrato.
 */
function soloElManifiestoDeLaClinica() {
  return {
    name: "solo-el-manifiesto-de-la-clinica",
    transformIndexHtml: {
      order: "post" as const,
      handler(
        html: string,
        ctx: { path?: string; filename?: string; originalUrl?: string }
      ) {
        const cual = ctx.filename ?? ctx.path ?? "";
        if (!cual.includes("app-cliente")) return html;

        const sinElDeLaPlataforma = html.replace(
          /<link[^>]*rel="manifest"[^>]*href="\/manifest\.webmanifest"[^>]*>\s*/g,
          ""
        );

        // EN DESARROLLO, EL SLUG SALE DE LA URL PEDIDA. En producción
        // esto lo hace nginx con `sub_filter` (ver `nginx.conf`); acá no
        // hay nginx, y sin esta línea el HTML de desarrollo pediría el
        // manifiesto de una clínica llamada «__SLUG__».
        const slug = /^\/c\/([A-Za-z0-9][A-Za-z0-9-]*)/.exec(ctx.originalUrl ?? "")?.[1];
        return slug ? sinElDeLaPlataforma.split("__SLUG__").join(slug) : sinElDeLaPlataforma;
      },
    },
  };
}
function appDelClienteEnDesarrollo() {
  return {
    name: "app-del-cliente-en-desarrollo",
    apply: "serve" as const,
    // `ViteDevServer` Y NO UN TIPO A MANO. La version anterior describia
    // el servidor con un objeto inventado —`{ middlewares: { use: ... } }`—
    // y funcionaba mientras el middleware solo leyera `req.url`. Al
    // necesitar `res`, dejo de encajar con `ServerHook` y el BUILD
    // fallo: `tsc` no revisa este archivo en `vite dev`, asi que el
    // error solo aparece al construir.
    configureServer(servidor: ViteDevServer) {
      servidor.middlewares.use((req, res, next) => {
        // ESTE PROYECTO NO TIENE @types/node, asi que `IncomingMessage`
        // llega sin `url` y `ServerResponse` sin `end`. Los dos existen
        // en tiempo de ejecucion; lo que falta son las declaraciones.
        // Se acotan aca, en un solo lugar, en vez de instalar los tipos
        // de node en un paquete que corre en el navegador.
        const peticion = req as unknown as { url?: string };
        const respuesta = res as unknown as {
          setHeader: (k: string, v: string) => void;
          end: (cuerpo?: string) => void;
        };
        const ruta = (peticion.url ?? "").split("?")[0];

        // `env-config.js` SOLO EXISTE EN PRODUCCION: lo genera nginx con
        // las variables del contenedor. En desarrollo no esta, los dos
        // HTML lo piden igual y la consola de CUALQUIER pantalla muestra
        // un 404 en rojo en cada carga. No rompe nada —la app lee
        // `window.__ENV__` solo si existe y cae a lo compilado— pero un
        // error permanente en la consola es ruido que esconde a los de
        // verdad: este apareció tapando la busqueda de otro.
        if (ruta === "/env-config.js") {
          respuesta.setHeader("content-type", "application/javascript; charset=utf-8");
          respuesta.end("/* desarrollo: las variables vienen compiladas */" + String.fromCharCode(10));
          return;
        }

        if (ruta === "/c" || ruta.startsWith("/c/") || ruta.startsWith("/carne/")) {
          peticion.url = "/app-cliente.html";
        }
        next();
      });
    },
  };
}

// LA CONFIGURACION ES UNA FUNCION, y no un objeto, por una sola cosa:
// `loadEnv` lee las variables del entorno para poder elegir a donde
// manda el proxy de `/api`. `process.env` no existe en este archivo
// —no hay @types/node y el build lo rechaza—, y `loadEnv` es la forma
// que Vite ofrece para lo mismo.
export default defineConfig(({ mode }) => {
  const entorno = loadEnv(mode, ".", "VITE_");
  return {
    // LA FECHA DEL BUILD, para que la app del cliente pueda decir qué
    // versión tiene instalada. Se calcula una vez por build; en
    // desarrollo cambia en cada arranque, que es lo correcto.
    define: { __VERSION_APP__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    appDelClienteEnDesarrollo(),
    VitePWA({
      // "prompt": el usuario decide cuándo recargar (ver PwaUpdatePrompt.tsx) —
      // "autoUpdate" activaría la versión nueva sin avisar, justo lo que el
      // prompt de instalación pidió evitar.
      registerType: "prompt",
      // Este stack todavía no tiene build/imagen de producción (ver
      // docker-compose.yml, el Dockerfile del frontend solo corre `vite dev`)
      // — sin esto, el service worker y el manifiesto no se generan nunca en
      // este entorno y no hay forma de probar la instalación. localhost
      // cuenta como origen seguro, así que la instalación funciona igual sin
      // HTTPS acá. Cuando exista un pipeline de producción con HTTPS real,
      // esto deja de ser necesario para verificar (aunque no molesta dejarlo).
      devOptions: {
        enabled: true,
        type: "module",
      },
      manifest: {
        name: "Vetline Ai",
        short_name: "Vetline Ai",
        description: "Plataforma de asistencia clínica veterinaria con IA para equipos de Vetline Ai.",
        theme_color: "#1B2A4A",
        background_color: "#FAF7F2",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // EL TOPE DE PRECARGA, SUBIDO A 5 MiB — hallazgo del 2026-11-27,
        // corriendo `npm run build` de verdad por primera vez.
        //
        // El valor por omisión de workbox es 2 MiB y el bundle ya pesa
        // 2,11 MB, así que el build de producción FALLABA entero: no es
        // un aviso, workbox corta. Nadie lo había visto porque en
        // desarrollo Vite no empaqueta.
        //
        // Subir el tope es la decisión correcta hoy —un bundle de 2 MB
        // precargado es exactamente lo que hace que la segunda apertura
        // sea instantánea, que es para lo que está la PWA— pero NO es la
        // solución: lo que corresponde es partir el bundle por ruta con
        // `import()` para que el médico no descargue el facturador ni el
        // panel de plataforma. Queda anotado como deuda, con su número:
        // 2,11 MB en un solo archivo.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // LOS AVISOS PUSH, ENGANCHADOS AL WORKER GENERADO.
        //
        // `generateSW` escribe el worker entero, así que no hay un
        // archivo fuente donde poner `addEventListener("push")`.
        // `importScripts` es el enganche previsto: el worker generado
        // carga `/push-sw.js` (que vive en `public/`) y los dos
        // escuchadores quedan registrados. Pasar a `injectManifest`
        // para lo mismo obligaría a mantener a mano toda esta
        // configuración de caché.
        importScripts: ["/push-sw.js"],
        // El armazón (JS/CSS/íconos) se precarga para que la segunda
        // apertura sea instantánea. "html" quedó afuera a propósito — ver
        // el bug real de dos despliegues seguidos: index.html precacheado
        // referencia los archivos con huella de ESE build; el build
        // siguiente borra esos archivos del servidor, así que el navegador
        // que ya visitó la app queda pidiendo assets que ya no existen,
        // roto hasta que se le borren los datos del sitio a mano. index.html
        // nunca debe sacarse de una caché fija — solo de la red, con la
        // caché como respaldo para cuando no hay conexión (ver la regla de
        // navegación en runtimeCaching, abajo).
        //
        // navigateFallback: undefined es OBLIGATORIO, no cosmético.
        // vite-plugin-pwa mergea sus propios defaults con
        // Object.assign({}, defaultWorkbox, options.workbox) — y
        // defaultWorkbox.navigateFallback = "index.html" siempre, aunque
        // esta clave no aparezca acá. Con eso, workbox registra
        // NavigationRoute(createHandlerBoundToURL("index.html")) ANTES
        // que las reglas de runtimeCaching de abajo (gana el primer
        // match), buscando "index.html" DENTRO del precache — que ya no
        // existe, porque "html" salió de globPatterns a propósito. Sin
        // este override explícito, la regla NetworkFirst de navegación
        // de abajo nunca llegaría a ejecutarse. Esto NO se dedujo leyendo
        // la documentación: se encontró inspeccionando el sw.js
        // generado, que seguía trayendo esa ruta después de sacar
        // "navigateFallback" del config — no alcanzaba con omitir la
        // clave, hacía falta pisar el default explícitamente.
        navigateFallback: undefined,
        globPatterns: ["**/*.{js,css,ico,png,svg,woff2}"],
        runtimeCaching: [
          {
            // El documento principal — SIEMPRE a la red primero. Si la red
            // responde (el caso normal), esa respuesta fresca reemplaza lo
            // que hubiera en caché y es la que se sirve. La copia en caché
            // solo se usa como último recurso, sin conexión. Con esto, un
            // despliegue nuevo es visible en la próxima carga de página,
            // sin esperar ninguna expiración.
            // Y NO LAS DE LA APP DEL CLIENTE. El mismo archivo de worker
            // se registra dos veces: con alcance `/` desde la app de la
            // clínica y con alcance `/c/` desde la del cliente. El
            // navegador le da cada página al registro más específico,
            // pero el documento de `/c/…` y el de `/` NO son el mismo
            // HTML, y una sola caché de navegación los mezclaría: el
            // cliente sin conexión podría recibir el armazón del sistema
            // de la clínica. Se guardan en cachés distintas.
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" && !url.pathname.startsWith("/c/"),
            handler: "NetworkFirst",
            options: { cacheName: "html-navigation", networkTimeoutSeconds: 10 },
          },
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" && url.pathname.startsWith("/c/"),
            handler: "NetworkFirst",
            options: { cacheName: "html-navegacion-cliente", networkTimeoutSeconds: 10 },
          },
          {
            // Decisión de privacidad del prompt: las respuestas de la API
            // (expedientes, pacientes, informes, casos) NUNCA se cachean.
            // Siempre a la red; sin conexión, falla en vez de servir datos
            // clínicos viejos guardados en el teléfono.
            urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
            handler: "NetworkOnly",
          },
          {
            // Tipografías de Google Fonts: sí forman parte del "armazón" que
            // el Paso 3 pide precargar (están fuera del build de Vite porque
            // se cargan por <link> en index.html, no las agarra globPatterns).
            urlPattern: ({ url }) => url.origin === "https://fonts.googleapis.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-stylesheets" },
          },
          {
            urlPattern: ({ url }) => url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-webfonts",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
    // DESPUÉS de `VitePWA`, a propósito: entre dos plugins con
    // `order: "post"` manda el orden de este arreglo, y lo que este
    // hace es borrar lo que aquel inyecta.
    soloElManifiestoDeLaClinica(),
  ],
  // ---------------------------------------------------------------------
  // DOS ENTRADAS: la app de la clínica y la app del cliente.
  //
  // `app-cliente.html` → `src/cliente/main.tsx`, con su propio router,
  // sus propios proveedores, su propia tipografía y su propio módulo de
  // API. El encabezado de ese HTML explica por qué no es una rama de
  // rutas dentro de `index.html`; en una línea: `main.tsx` arranca
  // Keycloak y `lib/api.ts` manda el token del personal por omisión.
  //
  // nginx necesita saber de esto: `location /c/` y `location /carne/`
  // tienen que servir `app-cliente.html` en vez de `index.html` (ver
  // `frontend/nginx.conf`). En desarrollo, Vite resuelve el HTML por su
  // nombre de archivo y hay que entrar por `/app-cliente.html`.
  // ---------------------------------------------------------------------
  build: {
    // ------------------------------------------------------------------
    // HASTA DONDE TIENE QUE FUNCIONAR — incidente del 11 de diciembre
    // ------------------------------------------------------------------
    //
    // Un usuario de Medicavet en un Mac con Safari viejo no podia
    // trabajar. El objetivo por omision de Vite es «modules», que en la
    // practica es «cualquier navegador con modulos ES»: no dice nada de
    // versiones y deja pasar sintaxis que Safari 14 no entiende.
    //
    // Ahora el objetivo esta escrito. Safari 14 es de septiembre de
    // 2020, que es el piso razonable para un Mac que la clinica usa
    // todos los dias; los otros tres son los equivalentes de la misma
    // epoca. Si alguien escribe algo mas nuevo que eso, **falla la
    // construccion**, que es cuando hay que enterarse.
    //
    // LO QUE ESTO NO HACE, y conviene no creerselo: el objetivo baja la
    // SINTAXIS, no las funciones de biblioteca ni las expresiones
    // regulares. Una expresion regular con lookbehind pasa el build sin
    // una queja y explota en el navegador —que es exactamente lo que
    // paso—. Para eso esta `scripts/verificar_regex_safari.mjs`, que
    // mira el paquete ya construido.
    target: ["safari14", "chrome87", "firefox78", "edge88"],
    rollupOptions: {
      input: {
        index: "index.html",
        "app-cliente": "app-cliente.html",
      },
    },
  },
  server: {
    port: 5173,
    host: true, // necesario para exponer el server desde dentro de un contenedor Docker
    // CUALQUIER HOST, porque en desarrollo el servidor se abre tambien
    // desde fuera: un tunel con HTTPS para probar la instalacion de la
    // PWA en un telefono real llega con un Host que Vite no conoce y,
    // sin esto, contesta «Blocked request» y no se ve nada. Es el
    // servidor de DESARROLLO; en produccion sirve nginx.
    allowedHosts: true,
    // LA API, EN EL MISMO ORIGEN.
    //
    // `VITE_API_URL` apuntaba a `http://localhost:4100/api`, y eso
    // funciona mientras el navegador corra en esta maquina. Desde un
    // telefono —o desde cualquier tunel— «localhost» es el telefono,
    // asi que la app cargaba y despues no podia hablar con nadie.
    //
    // Con el proxy, la app pide `/api/...` al mismo origen del que se
    // descargo y Vite lo reenvia al backend. Deja de haber CORS, deja
    // de importar desde donde se abra, y `VITE_API_URL` vuelve a ser
    // una ruta relativa.
    proxy: {
      "/api": {
        target: entorno.VITE_DEV_API_PROXY ?? "http://localhost:4000",
        changeOrigin: true,
      },
    },
    watch: {
      // Docker Desktop en Windows, con el código montado como volumen desde
      // el host, a veces no propaga los eventos de inotify hasta chokidar
      // (el watcher de Vite), así que los cambios de archivo no se detectan
      // solos. `usePolling` fuerza a Vite a chequear el disco periódicamente
      // en vez de depender de esos eventos — un poco más de uso de CPU, pero
      // confiable en este escenario.
      usePolling: true,
      interval: 300,
    },
  },
  };
});
