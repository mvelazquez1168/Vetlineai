import type { Express } from "express";
import { RUTA_AVISOS_CALENDARIO } from "./calendario/rutaDeAvisos";

// ---------------------------------------------------------------------
// QUE NINGÚN ROUTER PRIVADO QUEDE SIN `authenticate` — defecto del
// 2026-11-27, punto 7.
//
// El commit 75ca2a9, adelgazando `citas.routes.ts`, borró dos líneas:
// `citasRouter.use(authenticate, withTenantClient)` y
// `citasRouter.use(soloPersonalDeLaClinica())`. Resultado: la agenda
// entera caída —sin `req.db`, toda llamada moría con «Cannot read
// properties of undefined (reading 'query')»— y además abierta, sin
// sesión. Nadie lo vio hasta que apareció el TypeError en un log.
//
// Dos líneas, un módulo completo. Esto lo comprueba al arrancar.
//
// CÓMO: Express guarda los middlewares de cada router en `stack`, y
// cada capa tiene el nombre de la función. No hay forma de preguntarle
// «¿esto autentica?», pero sí «¿pasa por una función llamada
// authenticate?», que es exactamente lo que se olvidó.
//
// EN DESARROLLO CORTA EL ARRANQUE. Un aviso en el log es lo que ya
// teníamos —el TypeError estaba ahí— y nadie lo leyó. En producción
// avisa y sigue: dejar la clínica sin backend por esto sería peor que
// el problema.
// ---------------------------------------------------------------------

/**
 * Routers montados a propósito SIN `authenticate` global.
 *
 * Cada uno autentica por ruta o es público de verdad. La lista se
 * escribe a mano: agregar algo acá tiene que ser una decisión, no un
 * efecto de haber olvidado una línea.
 */
const SIN_AUTENTICACION_GLOBAL = new Set([
  "/api/auth",
  "/api/health",
  "/api/registro-publico",
  "/api/invitaciones",
  "/api/verificar-correo",
  "/api/restablecer-contrasena",
  "/api/legal",
  "/api/paises",
  "/api/planes",
  "/api/firma",
  // La verificación del QR del certificado de vacunas: la abre quien
  // RECIBE el papel —una guardería, un hotel de mascotas—, que no tiene
  // cuenta. Solo lee, solo con el token, y solo el contenido que el
  // papel ya mostraba. Ver certificadoPublico.routes.ts.
  "/api/certificado",
  // Las páginas públicas por token del 15a: la encuesta, el seguimiento
  // del día 3, la calificación de la visita y la sugerencia. Las abre el
  // CLIENTE de la clínica, que no tiene cuenta en Vetline. El tenant se
  // resuelve desde el token y lo que se expone es el nombre de la
  // clínica y el de la mascota. Ver respuestaPublica.routes.ts.
  "/api/respuesta",
  // «Dejar de recibir estos avisos»: el enlace del pie de todo
  // recordatorio. La abre el CLIENTE de la clínica, que no tiene cuenta.
  // Expone el nombre de la clínica, el primer nombre del cliente y si
  // hoy recibe avisos; la baja la hace un POST y nunca el GET, porque
  // los antivirus de correo abren los enlaces por su cuenta. Ver
  // bajaAvisosPublica.routes.ts.
  "/api/baja-avisos",
  // La página del enlace de referido del 15b: la abre alguien que
  // todavía NO es cliente, así que no puede tener cuenta. El tenant se
  // resuelve desde el código y expone MENOS que las páginas por token
  // —un código como LAURA-4821 es adivinable—: el nombre de pila de
  // quien refiere, el beneficio y los datos de la clínica. No escribe
  // nada. Ver referidoPublico.routes.ts.
  "/api/referido",
  // El aviso push del calendario externo (prompt 05, §4): lo llaman los
  // servidores de Google cuando algo cambia en el calendario de un
  // médico, y esa llamada NO trae sesión nuestra —no hay token ni
  // tenant—. Lo que lo hace seguro es que no lee NADA del cuerpo del
  // aviso: resuelve el canal por su id y dispara una sincronización que
  // sí consulta al proveedor con nuestros tokens. Un aviso falso no
  // puede hacer más que provocar una sincronización de más. Ver
  // `avisosCalendarioRouter` en calendario.routes.ts.
  RUTA_AVISOS_CALENDARIO,
  "/api/webhooks",
  // LA MITAD PÚBLICA DE LA APP DEL CLIENTE (fase 1): la marca de la
  // clínica, el manifiesto de la PWA, el ícono, el pedido y la
  // validación del código, y la página del QR del carné. Todo eso es lo
  // que pasa ANTES de tener sesión, así que exigirla sería un círculo.
  //
  // Lo que la hace segura: el nombre y la marca de la clínica solo salen
  // si esa clínica tiene la app encendida —si no, responde lo mismo que
  // para un slug inventado, así que no es un directorio de clínicas—;
  // el código se manda por correo y nunca se devuelve; y la página del
  // QR muestra el carné guardado, sin ningún dato de contacto ni
  // identificador interno.
  //
  // La OTRA mitad (`/api/app-cliente/mi`) NO está acá: pasa por
  // `autenticarCliente`, que esta guarda reconoce.
  "/api/app-cliente/publico",
  // Autentican por ruta, no por router.
  "/api/citas",
  "/api/farmacos-equivalencias",
  "/api/reportes",
]);

interface CapaExpress {
  name?: string;
  regexp?: RegExp;
  handle?: { stack?: CapaExpress[] };
  route?: { path?: string; methods?: Record<string, boolean>; stack?: CapaExpress[] };
}

export interface RutaRegistrada {
  metodo: string;
  ruta: string;
}

/**
 * TODAS las rutas que Express tiene registradas, con su método.
 *
 * Es la única forma de saber qué superficie existe de verdad: una lista
 * escrita a mano envejece en la primera ruta nueva, y la ruta nueva es
 * justamente la que nadie revisó. Lo usa
 * `verificar_rutas_sin_sesion.ts`, que las llama sin sesión y exige un
 * 401.
 */
export function rutasRegistradas(app: Express): RutaRegistrada[] {
  const raiz = (app as unknown as { _router?: { stack?: CapaExpress[] } })._router;
  const encontradas: RutaRegistrada[] = [];

  const recorrer = (capas: CapaExpress[], prefijo: string) => {
    for (const capa of capas) {
      if (capa.route?.path) {
        for (const [metodo, activo] of Object.entries(capa.route.methods ?? {})) {
          if (!activo) continue;
          encontradas.push({
            metodo: metodo.toUpperCase(),
            ruta: unir(prefijo, capa.route.path),
          });
        }
        continue;
      }
      if (capa.handle?.stack) {
        const propio = capa.regexp ? rutaDeLaCapa(capa.regexp) : null;
        recorrer(capa.handle.stack, propio ? unir(prefijo, propio) : prefijo);
      }
    }
  };

  recorrer(raiz?.stack ?? [], "");
  return encontradas;
}

function unir(a: string, b: string): string {
  const junto = `${a}${b}`.replace(/\/{2,}/g, "/");
  return junto.length > 1 && junto.endsWith("/") ? junto.slice(0, -1) : junto;
}

/**
 * Los nombres que, vistos en el `stack`, significan «acá se autentica».
 *
 * `autenticarCliente` SE AGREGA A LA LISTA y no como una excepción en
 * `SIN_AUTENTICACION_GLOBAL`, y la diferencia es la que esta guarda
 * existe para marcar: una excepción diría «este router puede quedar
 * abierto», y seguiría diciéndolo el día que alguien borre la línea que
 * lo autentica —que es exactamente el defecto del 2026-11-27—. En la
 * lista, el router de la app del cliente tiene que demostrar que
 * autentica, igual que los otros sesenta; lo único que cambia es con
 * qué.
 */
const AUTENTICA = new Set([
  "authenticate",
  "autenticar",
  "authenticatePlatform",
  // La app del cliente (PWA, fase 1). Autentica con una sesión propia
  // del backend, no con Keycloak — ver appCliente/autenticarCliente.ts.
  "autenticarCliente",
]);

function autenticaEnAlgunLado(capa: CapaExpress): boolean {
  if (capa.name && AUTENTICA.has(capa.name)) return true;
  for (const hija of capa.handle?.stack ?? []) {
    if (autenticaEnAlgunLado(hija)) return true;
  }
  return false;
}

/**
 * Comprueba los routers montados y devuelve los que quedaron abiertos.
 *
 * Devuelve la lista en vez de tirar el error para que la pueda usar
 * también un verificador, sin levantar el servidor.
 */
export function routersSinAutenticacion(app: Express): string[] {
  // `_router` no está en los tipos de Express 4 pero es donde vive el
  // árbol de capas. Es lectura, y el precio de no tenerlo es este
  // defecto.
  const raiz = (app as unknown as { _router?: { stack?: CapaExpress[] } })._router;
  const abiertos: string[] = [];

  for (const capa of raiz?.stack ?? []) {
    if (!capa.handle?.stack || !capa.regexp) continue;
    const ruta = rutaDeLaCapa(capa.regexp);
    if (!ruta || !ruta.startsWith("/api/")) continue;
    if (SIN_AUTENTICACION_GLOBAL.has(ruta)) continue;
    if (!capa.handle.stack.some(autenticaEnAlgunLado)) abiertos.push(ruta);
  }
  return abiertos;
}

/**
 * De la expresión regular que Express arma para `app.use("/api/x", r)`
 * se recupera el camino. Es feo y es la única vía: Express no guarda el
 * string original.
 */
function rutaDeLaCapa(re: RegExp): string | null {
  const m = /^\^\\\/(.+?)\\\/\?/.exec(re.source);
  if (!m) return null;
  return "/" + m[1].replace(/\\\//g, "/");
}

export function exigirAutenticacionEnRouters(app: Express): void {
  const abiertos = routersSinAutenticacion(app);
  if (abiertos.length === 0) return;

  const mensaje =
    `[guardaDeRutas] Estos routers no pasan por authenticate: ${abiertos.join(", ")}. ` +
    `O les falta el \`use(authenticate, withTenantClient)\`, o son públicos a propósito y ` +
    `van declarados en SIN_AUTENTICACION_GLOBAL (backend/src/guardaDeRutas.ts).`;

  if (process.env.NODE_ENV === "production") {
    console.error(mensaje);
    return;
  }
  throw new Error(mensaje);
}
