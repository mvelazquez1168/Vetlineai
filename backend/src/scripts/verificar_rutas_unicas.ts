// Ninguna URL se registra dos veces con el mismo método.
//
//   docker compose exec backend npx ts-node src/scripts/verificar_rutas_unicas.ts
//
// POR QUÉ EXISTE. El bloque A del expediente dejó un
// `POST /api/expediente/atenciones/:id/cerrar` que solo FIRMABA la
// atención. Al llegar el bloque B se agregó otro con la misma URL, que
// hace el cierre completo —los cargos a la caja, el inventario, los
// preventivos—. Express atiende la PRIMERA que coincide, así que la
// pantalla nueva firmaba la atención y los cargos se quedaban afuera: la
// atención quedaba cerrada con `cuenta_id` en NULL y la plata de esa
// consulta no existía en ninguna parte.
//
// Ningún verificador podía verlo: todos llaman a las funciones, no a las
// URL. Este recorre el árbol de routers de Express —la misma estructura
// que usa para decidir a quién le toca cada pedido— y falla si encuentra
// un método y una ruta repetidos.
//
// NO mira el código fuente con una expresión regular: mira el árbol
// ARMADO. Es la diferencia entre adivinar y preguntarle a Express.
//
// ---------------------------------------------------------------------
// Y LA OTRA FORMA DE CHOCAR: UNA RUTA LITERAL TAPADA POR UNA CON
// PARÁMETRO — agregado el 1 de enero de 2027.
// ---------------------------------------------------------------------
//
// `GET /expediente/atenciones/incompletas` se registraba en la línea
// 2069 y `GET /expediente/atenciones/:id` en la 1438. Las dos URL son
// distintas, así que el chequeo de duplicadas no veía nada; pero
// Express resuelve por ORDEN DE REGISTRO, y «incompletas» entraba como
// valor de `:id`. En producción, «Clínica › Consultas por completar»
// mostraba un error de uuid inválido sobre una lista vacía.
//
// El archivo tenía escrito, encima de la ruta tapada, que iba ANTES de
// `/atenciones/:id`. Un comentario correcto no evitó nada: estaba en el
// lugar equivocado y nadie lo comprobaba. Por eso ahora esto lo mira el
// verificador, que lee el ORDEN y no la intención.
import { app } from "../index";

interface Capa {
  name?: string;
  route?: {
    path: string | string[];
    methods: Record<string, boolean>;
  };
  handle?: { stack?: Capa[] };
  regexp?: RegExp;
  keys?: Array<{ name: string }>;
}

/**
 * De la expresión regular con la que Express monta un router, se
 * reconstruye el prefijo legible (`/api/expediente`).
 *
 * Express no guarda el `path` con el que se montó un router: guarda su
 * regexp compilada. Deshacerla es fiero pero es el único camino sin
 * reescribir cómo se montan 25 routers, y lo que importa —detectar dos
 * rutas iguales— no depende de que el prefijo quede perfecto: depende de
 * que la MISMA regexp produzca el MISMO prefijo, y eso sí se cumple.
 */
function prefijoDe(capa: Capa): string {
  if (!capa.regexp) return "";
  const fuente = capa.regexp.source;
  if (fuente === "^\\/?(?=\\/|$)") return "";
  const limpio = fuente
    .replace(/^\^/, "")
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
    .replace(/\$$/, "")
    .replace(/\\\//g, "/")
    .replace(/\(\?:\(\[\^\\\/]\+\?\)\)/g, ":param");
  return limpio;
}

interface RutaRegistrada {
  metodo: string;
  ruta: string;
}

function recorrer(capas: Capa[], prefijo: string, salida: RutaRegistrada[]): void {
  for (const capa of capas) {
    if (capa.route) {
      const rutas = Array.isArray(capa.route.path) ? capa.route.path : [capa.route.path];
      for (const r of rutas) {
        for (const metodo of Object.keys(capa.route.methods)) {
          if (metodo === "_all") continue;
          salida.push({ metodo: metodo.toUpperCase(), ruta: `${prefijo}${r}` });
        }
      }
    } else if (capa.handle?.stack) {
      recorrer(capa.handle.stack, prefijo + prefijoDe(capa), salida);
    }
  }
}

/**
 * ¿La ruta `a` —registrada antes— se traga a la ruta `b`?
 *
 * Sí cuando tienen la misma cantidad de segmentos y cada segmento de
 * `a` o es idéntico al de `b`, o es un parámetro (`:id`) o un comodín.
 * Se exige además que haya AL MENOS UN segmento donde `a` tiene
 * parámetro y `b` tiene literal: sin eso serían la misma ruta, que es
 * el otro defecto y ya lo mira el chequeo de duplicadas.
 */
export function tapa(a: string, b: string): boolean {
  const sa = a.split("/");
  const sb = b.split("/");
  if (sa.length !== sb.length) return false;
  let hayParametroSobreLiteral = false;
  for (let i = 0; i < sa.length; i++) {
    const pa = sa[i];
    const pb = sb[i];
    const aEsComodin = pa.startsWith(":") || pa === "*";
    const bEsComodin = pb.startsWith(":") || pb === "*";
    if (aEsComodin) {
      // Un parámetro se come cualquier segmento. Si el de `b` también
      // es parámetro, no hay nada tapado: es la misma forma.
      if (!bEsComodin) hayParametroSobreLiteral = true;
      continue;
    }
    if (pa !== pb) return false;
  }
  return hayParametroSobreLiteral;
}

function main(): void {
  const pila = (app as unknown as { _router?: { stack: Capa[] }; router?: { stack: Capa[] } });
  const stack = pila._router?.stack ?? pila.router?.stack;
  if (!stack) {
    console.error(
      "FALLO: no se pudo leer el árbol de rutas de Express. Si cambió la versión, acá hay que actualizar cómo se lee."
    );
    process.exit(1);
  }

  const rutas: RutaRegistrada[] = [];
  recorrer(stack, "", rutas);

  console.log(`${rutas.length} ruta(s) registradas.`);

  const vistas = new Map<string, number>();
  for (const r of rutas) {
    const clave = `${r.metodo} ${r.ruta}`;
    vistas.set(clave, (vistas.get(clave) ?? 0) + 1);
  }

  const duplicadas = [...vistas.entries()].filter(([, n]) => n > 1);

  // LAS TAPADAS. Se recorre EN EL ORDEN DE REGISTRO, que es el orden en
  // que Express decide, y por cada ruta se mira si alguna anterior del
  // mismo método ya se la habría comido.
  const tapadas: Array<{ metodo: string; tapada: string; porCulpaDe: string }> = [];
  for (let j = 0; j < rutas.length; j++) {
    for (let i = 0; i < j; i++) {
      if (rutas[i].metodo !== rutas[j].metodo) continue;
      if (tapa(rutas[i].ruta, rutas[j].ruta)) {
        tapadas.push({
          metodo: rutas[j].metodo,
          tapada: rutas[j].ruta,
          porCulpaDe: rutas[i].ruta,
        });
        break;
      }
    }
  }

  if (duplicadas.length === 0 && tapadas.length === 0) {
    console.log("\n[OK] ninguna URL está registrada dos veces con el mismo método.");
    console.log("[OK] ninguna ruta literal queda tapada por una con parámetro anterior.");
    console.log("\nTODO OK");
    process.exit(0);
  }

  if (tapadas.length > 0) {
    console.error("\n[FALLO] hay rutas que nunca se van a atender:\n");
    for (const t of tapadas) {
      console.error(`  ${t.metodo} ${t.tapada}`);
      console.error(`        la atiende antes  ${t.metodo} ${t.porCulpaDe}`);
    }
    console.error(
      "\nExpress resuelve POR ORDEN DE REGISTRO. El segmento literal entra como valor del\n" +
        "parámetro —«incompletas» como `:id`— y el error sale lejos, al leerlo como uuid.\n" +
        "Se arregla registrando la ruta literal ANTES que la del parámetro.\n"
    );
  }

  if (duplicadas.length === 0) process.exit(1);

  console.error("\n[FALLO] hay rutas registradas más de una vez:\n");
  for (const [clave, n] of duplicadas) {
    console.error(`  ${n}×  ${clave}`);
  }
  console.error(
    "\nExpress atiende SOLO LA PRIMERA. La segunda es código muerto, y si hacen cosas\n" +
      "distintas —como el cierre de una atención que firma y el que además manda los\n" +
      "cargos a la caja— la que se ejecuta no es la que alguien quiso llamar.\n"
  );
  process.exit(1);
}

main();
