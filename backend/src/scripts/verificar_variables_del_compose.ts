// Verificador: TODA VARIABLE QUE CAMBIA EL COMPORTAMIENTO EN PRODUCCIÓN
// TIENE QUE ESTAR EN EL COMPOSE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_variables_del_compose.ts
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El 3 de diciembre de 2026, producción mandó correos REALES a dos
// personas de verdad —un aviso de eliminación de datos y un fin de
// prueba— con los envíos supuestamente apagados.
//
// Los envíos estaban apagados: `CORREOS_APAGADOS=1` estaba escrito en
// `/home/ubuntu/.env.prod`. Lo que faltaba es que `docker compose` solo
// le pasa al contenedor las variables que figuran en el bloque
// `environment:` del servicio, y esas dos no figuraban. Dentro del
// contenedor valían cadena vacía.
//
// No fue un error de criterio ni de código: fue una variable escrita en
// el lugar equivocado, invisible para cualquier revisión. Eso es lo que
// este verificador hace visible.
//
// ---------------------------------------------------------------------
// QUÉ COMPARA
// ---------------------------------------------------------------------
//
// Las variables que el backend LEE (`process.env.X` en `src/`) contra
// las que el compose de producción DECLARA en el servicio `backend`.
// Lo que falta se reporta. Lo que no tiene que estar va en la lista de
// excepciones de abajo, cada una con su motivo escrito: una excepción
// sin motivo es la misma invisibilidad otra vez.
import fs from "fs";
import path from "path";

const RAIZ = path.resolve(__dirname, "../..");
// En desarrollo el repo está montado en `/app` (solo `backend/`), así
// que el compose de producción llega por un montaje de solo lectura;
// fuera del contenedor está un nivel más arriba. Se prueban los dos.
const CANDIDATOS = [
  path.resolve(RAIZ, "docker-compose.prod.yml"),
  path.resolve(RAIZ, "../docker-compose.prod.yml"),
];
const COMPOSE = CANDIDATOS.find((c) => fs.existsSync(c)) ?? CANDIDATOS[0];

/**
 * Variables que el backend lee y que NO van en el compose de producción.
 *
 * Cada una con el motivo. El que agregue una fila acá está diciendo
 * «en producción esto vale lo que valga por omisión, y está bien».
 */
const NO_VAN_EN_PRODUCCION: Record<string, string> = {
  // --- Solo para correr guiones y verificadores a mano ---
  CONSERVAR: "Bandera de los verificadores para no borrar sus datos de prueba.",
  REPETICIONES: "Parámetro de un guion de medición.",
  VUELTAS: "Parámetro de un guion de medición.",
  SOLO_RUTAS: "Bandera del verificador de rutas sin sesión.",
  BASE_API:
    "Ídem, para `probar_acceso_del_personal_produccion.ts` (punto 18). Se pasa a mano cuando " +
    "ese guion se corre apuntando a producción; el servidor no la necesita.",
  TENANT:
    "A qué clínica le siembra los datos de demostración del canal de WhatsApp " +
    "(`sembrar_whatsapp_demostracion.ts`, por omisión «demo»). Se pasa a mano al correr el " +
    "guion; la imagen de producción no lleva `src/scripts`.",
  CLINICA:
    "A qué clínica mira `conciliar_destino_medicavet.ts` (punto 28), por nombre y por omisión " +
    "«medicavet». Es un guion de conciliación que se corre a mano y SOLO LEE; la imagen de " +
    "producción no lleva `src/scripts`.",
  ORIGEN:
    "La carpeta donde están los archivos exportados de Digital Vet para " +
    "`conciliar_origen_digitalvet.ts` (punto 28). Son datos de la clínica que nunca entran al " +
    "repo ni al servidor: el guion se corre en la máquina de desarrollo.",
  SOLO_SQL:
    "Bandera de `cargar_borrador_legal.ts`: le dice que imprima el INSERT en vez de "    +
    "escribir en la base. El guion se corre a mano y la imagen de producción no lleva "    +
    "`src/scripts`, así que esta variable no tiene nada que hacer en el servidor.",

  // --- Solo tienen sentido en desarrollo ---
  ENVIOS_REALES:
    "Enciende el envío real EN LOCAL. En producción el envío real es el comportamiento por omisión; " +
    "lo que se declara acá es el apagado (CORREOS_APAGADOS).",
  AYUDA_DIR: "Ruta del manual en el árbol de desarrollo; en la imagen va en su lugar fijo.",
  MANUAL_DIR:
    "Ídem para el manual de usuario completo. En producción el guion de despliegue lo copia a "    +
    "`backend/docs-manual` y la imagen lo sirve desde `/app/docs-manual`, que es el valor por "   +
    "omisión; la variable existe solo para moverlo en un árbol de desarrollo.",

  // --- Modelo viejo de cobro, ya fuera de producción ---
  STRIPE_SECRET_KEY: "Stripe ya no corre en producción (ver el comentario del compose).",
  STRIPE_PUBLISHABLE_KEY: "Ídem.",
  STRIPE_WEBHOOK_SECRET: "Ídem.",

  // --- Tienen un valor por omisión que es el correcto en producción ---
  PAGOS_SIMULACION_DELAY_MS: "Solo lo usa el proveedor simulado, que no corre en producción.",
  PAGOS_SIMULACION_DELAY_CALLBACK_MS: "Ídem.",
  MODELO_ASESOR: "El modelo por omisión es el que se quiere; se declara solo para probar otro.",
  MODELO_ASESOR_LIVIANO: "Ídem.",
  MODELO_AYUDA: "Ídem.",
  API_URL: "Alias histórico; el que se usa es CORS_ORIGIN/FRONTEND_URL.",
  BASE_URL: "Ídem.",
  API_PUBLIC_URL: "Ídem.",
  // BACKEND_URL_PUBLICA ya NO es una excepción: estaba acá como «alias
  // histórico» y era falso. Es la variable que enciende los avisos push
  // de Google —sin ella `abrirCanal` devuelve null y el calendario se
  // sincroniza solo cada 2 minutos—, así que ahora se declara en el
  // compose y la revisa el barrido como cualquier otra.
  IDENTIDAD_URL: "Solo con el proveedor real de identificación, que todavía no se usa.",
  DEEPGRAM_API_KEY: "Transcripción con proveedor real; hoy producción usa el simulado.",
  KEYCLOAK_JWKS_HOST: "Se deduce de KEYCLOAK_ADMIN_URL, que sí está.",
  FE_CR_DIR_ESQUEMAS: "Ruta dentro de la imagen, fija.",
  FE_CR_ARCHIVO_CABYS: "Ídem.",
  FE_CR_ARCHIVO_UBICACION: "Ídem.",

  // --- Las lee un guion que se corre a mano, no el servidor ---
  MEDICAVET_EMAIL:
    "Solo la lee `operacion/arranqueMedicavet.ts`, que se corre a mano con " +
    "`docker compose run` y recibe el ambiente de la línea de comandos.",
  MEDICAVET_REPLY_TO: "Ídem.",
};

let ok = true;

function archivosTs(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    if (fs.statSync(p).isDirectory()) archivosTs(p, acc);
    else if (e.endsWith(".ts")) acc.push(p);
  }
  return acc;
}

function main(): void {
  if (!fs.existsSync(COMPOSE)) {
    console.log(`[FALLO] No encontré ${COMPOSE}.`);
    process.exit(1);
  }

  const leidas = new Set<string>();
  for (const archivo of archivosTs(path.join(RAIZ, "src"))) {
    // ESTE MISMO ARCHIVO NO CUENTA: su documentación escribe
    // `process.env.X` como ejemplo, y el barrido lo tomaba por una
    // variable llamada «X».
    if (archivo.endsWith("verificar_variables_del_compose.ts")) continue;
    const texto = fs.readFileSync(archivo, "utf8");
    for (const m of texto.matchAll(/process\.env\.([A-Z_0-9]+)/g)) {
      leidas.add(m[1]);
    }
  }

  // El bloque `environment:` del servicio `backend`, que es hasta el
  // próximo renglón con dos espacios de sangría (el siguiente servicio
  // o la próxima clave del mismo nivel).
  const compose = fs.readFileSync(COMPOSE, "utf8");
  const desde = compose.indexOf("  backend:");
  const hasta = compose.indexOf("\n  frontend:", desde);
  const bloqueBackend = compose.slice(desde, hasta === -1 ? undefined : hasta);

  const declaradas = new Set<string>();
  for (const m of bloqueBackend.matchAll(/^\s{6}([A-Z_0-9]+):/gm)) {
    declaradas.add(m[1]);
  }

  console.log(`Variables que lee el backend: ${leidas.size}`);
  console.log(`Variables que declara el compose para el backend: ${declaradas.size}`);
  console.log("");

  const faltan: string[] = [];
  for (const v of [...leidas].sort()) {
    if (declaradas.has(v)) continue;
    if (v in NO_VAN_EN_PRODUCCION) continue;
    if (v === "NODE_ENV" || v === "PORT") continue; // los pone la imagen
    faltan.push(v);
  }

  if (faltan.length > 0) {
    ok = false;
    console.log("[FALLO] El backend lee estas variables y el compose de producción no las pasa:");
    for (const v of faltan) console.log(`  · ${v}`);
    console.log("");
    console.log("Si alguna NO tiene que ir, agréguela a NO_VAN_EN_PRODUCCION con su motivo.");
    console.log("Lo que no se puede es dejarla afuera en silencio: así se mandaron correos");
    console.log("reales con los envíos «apagados» el 3 de diciembre.");
  } else {
    console.log("[OK] Todas las variables que el backend lee llegan al contenedor,");
    console.log("     o están declaradas como ausentes a propósito con su motivo.");
  }

  // Y al revés: una excepción que ya no corresponde porque la variable
  // SÍ se declaró. No es grave, pero una lista de excepciones con cosas
  // que ya no son excepciones deja de leerse.
  const sobran = Object.keys(NO_VAN_EN_PRODUCCION).filter((v) => declaradas.has(v));
  if (sobran.length > 0) {
    console.log("");
    console.log("[AVISO] Estas están en la lista de excepciones y además en el compose:");
    for (const v of sobran) console.log(`  · ${v}`);
    console.log("Sáquelas de la lista: ya no son excepciones.");
  }

  // -------------------------------------------------------------------
  // Y EL COMPOSE QUE SE REVISA TIENE QUE SER EL QUE CORRE
  // -------------------------------------------------------------------
  //
  // SIN ESTA ASERCIÓN, TODO LO DE ARRIBA PUEDE SER FALSO. Este
  // verificador lee `docker-compose.prod.yml` del repositorio, y hasta
  // el 4 de diciembre de 2026 ese archivo **no se subía al servidor**:
  // el guion de despliegue solo le parcheaba las etiquetas de imagen al
  // compose que ya estaba allá.
  //
  // El resultado medido: el compose del repositorio declaraba
  // `CALENDARIO_PROVEEDOR`, `FE_CR_CLAVE_CIFRADO` y los cuatro
  // proveedores intercambiables —agregados el 3 de diciembre para
  // arreglar el defecto de `CORREOS_APAGADOS`— y en producción esas
  // cinco variables nunca existieron. Este verificador decía «TODO
  // BIEN» mientras pasaba eso, porque estaba leyendo el archivo
  // equivocado.
  //
  // No se puede comprobar el servidor desde acá —no hay credenciales ni
  // tiene que haberlas—, así que se comprueba lo que sí se puede: que
  // el guion de despliegue COPIE este archivo. Mientras lo haga, el
  // repositorio es el que corre y lo de arriba significa algo.
  // El guion llega por el mismo montaje de solo lectura que el compose,
  // y fuera del contenedor esta un nivel mas arriba: se prueban los dos,
  // igual que con el compose.
  const GUION = [
    path.resolve(RAIZ, "despliegue/desplegar.sh"),
    path.resolve(RAIZ, "../despliegue/desplegar.sh"),
  ].find((c) => fs.existsSync(c));
  if (!GUION) {
    console.log("");
    console.log("[FALLO] No encontre despliegue/desplegar.sh.");
    console.log("Sin el no se puede comprobar que el compose que reviso sea el que corre.");
    ok = false;
  }
  const guion = GUION ? fs.readFileSync(GUION, "utf8") : "";
  const sube = /scp[^\n]*docker-compose\.prod\.yml[^\n]*SERVIDOR/.test(guion);
  console.log("");
  console.log(
    `[${sube ? "OK" : "FALLO"}] el guion de despliegue sube este compose al servidor`
  );
  if (!sube) {
    ok = false;
    console.log("");
    console.log("Sin eso, este verificador revisa un archivo que no es el que corre:");
    console.log("fue exactamente la forma del defecto del 2026-12-04, con cinco variables");
    console.log("declaradas en el repositorio y ausentes en producción.");
  }
  // Y que no haya quedado el `sed` viejo, que con `${IMAGE_TAG:-…}` no
  // coincide: dejarlo desplegaría la imagen del valor por omisión sin
  // avisar.
  const parchea = /sed -i[^\n]*vetplatform-/.test(guion);
  console.log(
    `[${parchea ? "FALLO" : "OK"}] y no parchea las etiquetas con sed: van por IMAGE_TAG`
  );
  if (parchea) ok = false;

  console.log("");
  console.log(ok ? "TODO BIEN" : "HAY FALLOS");
  if (!ok) process.exit(1);
}

main();
