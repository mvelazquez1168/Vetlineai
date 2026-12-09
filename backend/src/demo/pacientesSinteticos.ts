import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LOS CLIENTES Y PACIENTES DE LA DEMOSTRACIÓN, INVENTADOS DE CERO
// ---------------------------------------------------------------------
//
// Punto 29 de la cola: la clínica de demostración se poblaba con los
// 1 308 pacientes del archivo de Digital Vet, anonimizados. Anonimizar
// bien es difícil y nunca se termina de demostrar: el nombre de la
// mascota se cambia, pero quedan la raza, la fecha de nacimiento, la
// secuencia de visitas y el teléfono normalizado, y un vecino que vio
// la demo puede reconocer a su perro. La única forma de no tener ese
// problema es **no tener el dato**.
//
// Así que la demostración se genera. Nada de acá viene de un archivo de
// una clínica real.
//
// TRES REGLAS QUE EL GENERADOR CUMPLE SIEMPRE, y que el verificador
// comprueba:
//
//  1. DETERMINISTA. La misma semilla da siempre los mismos datos. Sin
//     esto el guion no es re-corrible: una segunda corrida duplicaría
//     todo, y además no se podría afirmar nada en un verificador.
//  2. EL TELÉFONO NO LE PUEDE SONAR A NADIE. Se usa el rango 6010xxxx,
//     que es el mismo que ya usa la demostración de «Por recuperar», y
//     se documenta acá como reservado.
//  3. EL CORREO NO PUEDE LLEGAR. Todos van a `@demo.vetlineai.com`, un
//     subdominio sin MX. Es lo que hace imposible el accidente que más
//     importa: un aviso de la demostración llegándole a una persona.
// ---------------------------------------------------------------------

/**
 * LA MARCA DE ORIGEN DE LO GENERADO.
 *
 * Es lo que hace reversible la siembra: lo generado se reconoce y se
 * puede volver a borrar sin tocar nada más. `origen_id` lleva el número
 * de la persona dentro de la corrida, y por eso la siembra es
 * re-corrible: lo que ya está no se vuelve a crear.
 */
export const ORIGEN_SINTETICO = "demo_sintetico";

/** El prefijo del rango de teléfonos reservado para la demostración. */
export const TELEFONO_DEMO = "6010";

/** El dominio sin MX al que van todos los correos de la demostración. */
export const DOMINIO_DEMO = "demo.vetlineai.com";

// Nombres frecuentes en Costa Rica. Son combinaciones armadas acá, no
// personas: la gracia de componer nombre + dos apellidos de listas
// separadas es que ninguna combinación sale de ningún registro.
const NOMBRES = [
  "Ana", "Carlos", "María", "José", "Laura", "Diego", "Sofía", "Andrés",
  "Gabriela", "Luis", "Marcela", "Javier", "Daniela", "Rodrigo", "Patricia",
  "Esteban", "Carolina", "Mauricio", "Natalia", "Alberto", "Verónica",
  "Fernando", "Alejandra", "Óscar", "Priscilla", "Randall", "Jéssica",
  "Allan", "Karla", "Eduardo", "Silvia", "Jorge", "Mónica", "Roberto",
  "Adriana", "Guillermo", "Lorena", "Henry", "Yendry", "Mario",
];

const APELLIDOS = [
  "Rodríguez", "González", "Jiménez", "Vargas", "Mora", "Chaves", "Solano",
  "Hernández", "Rojas", "Araya", "Castro", "Sánchez", "Alvarado", "Ramírez",
  "Fernández", "Gómez", "Quesada", "Núñez", "Villalobos", "Cordero",
  "Céspedes", "Montero", "Zúñiga", "Aguilar", "Brenes", "Calderón",
  "Delgado", "Espinoza", "Guzmán", "Herrera",
];

// Nombres de mascota, no de persona: una lista aparte a propósito.
const MASCOTAS = [
  "Rocky", "Luna", "Max", "Nala", "Simba", "Coco", "Kira", "Thor", "Mia",
  "Zeus", "Lola", "Toby", "Maya", "Bruno", "Chispa", "Canela", "Pelusa",
  "Negrita", "Manchas", "Pancho", "Duque", "Sasha", "Oliver", "Milo",
  "Pepita", "Bongo", "Tito", "Frida", "Galleta", "Mocha", "Pinto",
  "Rayo", "Salem", "Tigre", "Valentina", "Wasabi", "Yoda", "Zoe",
  "Benito", "Cleo", "Dante", "Emma", "Fiona", "Gordo", "Hugo", "Ñaña",
  // La lista se amplió porque con 46 nombres para mil pacientes salían
  // veintidós homónimos de cada uno, y eso hace dos cosas malas: el
  // listado se ve generado, y el detector de duplicados se llena de
  // pares que no son duplicados.
  "Amber", "Bruna", "Cacao", "Chanel", "Copito", "Churro", "Dalia",
  "Donut", "Elmo", "Fido", "Gala", "Groot", "Inti", "Jazz", "Kiwi",
  "Lilo", "Loki", "Lucky", "Mango", "Michi", "Nieve", "Odín", "Olaf",
  "Pepe", "Pimienta", "Princesa", "Quico", "Ron", "Rufo", "Sol",
  "Taco", "Tofu", "Trufa", "Uma", "Vito", "Wally", "Yaki", "Zuri",
  "Bolita", "Capitán", "Chocolate", "Duna", "Estrella", "Firulais",
  "Gigi", "Horus", "Iris", "Juno", "Kali", "Lila", "Momo", "Nube",
  "Osa", "Pelé", "Rita", "Sombra", "Tango", "Tormenta", "Violeta",
];

/**
 * Especie con las razas que de verdad se ven acá, y `cuanto` = cuánto
 * pesa esa especie en la mezcla de una clínica tica.
 *
 * NO HAY PESO DEL PACIENTE acá: `pacientes` no tiene columna de peso, y
 * está bien que no la tenga —el peso es de la atención, no de la ficha,
 * porque cambia—. Generar uno obligaría a inventar también una atención,
 * que es lo que hace `demo:historial`. Queda anotado en el informe: los
 * pacientes generados **no tienen peso** hasta que se les genere una
 * atención, así que la dosis por kilo de la receta no se puede
 * demostrar sobre ellos.
 */
const ESPECIES: Array<{
  especie: string;
  razas: string[];
  cuanto: number;
}> = [
  {
    especie: "canino",
    cuanto: 62,
    razas: [
      "Criollo", "Labrador Retriever", "Schnauzer Miniatura", "Chihuahua",
      "Poodle", "Pastor Alemán", "Golden Retriever", "Pug", "Shih Tzu",
      "Beagle", "Bulldog Francés", "Rottweiler", "Dachshund", "Border Collie",
      "Yorkshire Terrier", "Cocker Spaniel", "Pitbull", "Husky Siberiano",
    ],
  },
  {
    especie: "felino",
    cuanto: 31,
    razas: ["Criollo", "Siamés", "Persa", "Angora", "Maine Coon", "Bengalí"],
  },
  { especie: "conejo", cuanto: 3, razas: ["Criollo", "Belier", "Angora"] },
  { especie: "ave", cuanto: 3, razas: ["Periquito", "Lora", "Canario"] },
  { especie: "roedor", cuanto: 1, razas: ["Hámster", "Cuyo"] },
];

/**
 * UN NÚMERO ESTABLE A PARTIR DE UN TEXTO.
 *
 * No es criptografía: es para elegir siempre el mismo elemento de una
 * lista para la misma semilla. `Math.random()` acá sería un error —no un
 * atajo— porque rompería la re-corribilidad y la verificación.
 *
 * LOS ÚLTIMOS CUATRO PASOS NO SON ADORNO. Con solo FNV-1a, las semillas
 * parecidas —y las de acá se diferencian en un sufijo de dos letras—
 * comparten los bits bajos, así que `% 2` daba SIEMPRE lo mismo: los
 * 1 007 pacientes generados salieron «hembra». Se vio en la primera
 * pantalla del listado. La mezcla final (el avalanche de murmur3)
 * reparte los bits bajos, que son justamente los que usa el módulo.
 */
function dado(semilla: string): number {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) {
    h ^= semilla.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return Math.abs(h);
}

function deLaLista<T>(lista: T[], semilla: string): T {
  return lista[dado(semilla) % lista.length];
}

/** Entre `desde` y `hasta`, inclusive, estable para la misma semilla. */
function entre(desde: number, hasta: number, semilla: string): number {
  return desde + (dado(semilla) % (hasta - desde + 1));
}

export interface ClienteSintetico {
  /** El número dentro de la corrida: es el `origen_id`. */
  n: number;
  nombre: string;
  telefono: string;
  email: string;
  identificacion: string;
  pacientes: PacienteSintetico[];
}

export interface PacienteSintetico {
  nombre: string;
  especie: string;
  raza: string;
  sexo: "macho" | "hembra";
  nacimiento: string;
  estado: "activo" | "fallecido" | "extraviado";
  /**
   * Hace cuántos días se le aplicó el último preventivo, y a cuántos
   * días del de hoy toca el próximo. Negativo = ya venció.
   */
  preventivos: Array<{ tipo: "vacunacion" | "desparasitacion"; que: string; haceDias: number; proximoEnDias: number }>;
}

/**
 * LA VACUNA DEPENDE DE LA ESPECIE.
 *
 * Una lista sola le ponía «Tos de las perreras» a un gato Angora. Para
 * cualquiera que mire la demostración siendo veterinario, eso la
 * descalifica en un segundo: es exactamente el tipo de detalle por el
 * que un dato generado se nota.
 */
const VACUNAS: Record<string, string[]> = {
  canino: ["Rabia", "Polivalente canina", "Leptospirosis", "Tos de las perreras"],
  felino: ["Rabia", "Triple felina", "Leucemia felina"],
};

const DESPARASITANTES: Record<string, string[]> = {
  canino: ["Bravecto", "Nexgard", "Drontal", "Simparica"],
  felino: ["Bravecto", "Milbemax", "Drontal"],
};

/**
 * QUÉ PACIENTES Y QUÉ CLIENTES TIENE LA DEMOSTRACIÓN.
 *
 * Devuelve la lista completa sin escribir nada: así el guion puede
 * contarla, mostrarla y recién entonces escribirla, y el verificador
 * puede afirmar sobre ella sin tocar la base.
 *
 * ACÁ NO SE LEE NINGÚN RELOJ. Las fechas de los preventivos salen en
 * DÍAS RELATIVOS (`haceDias`, `proximoEnDias`) y quien escribe las
 * resuelve contra el día de la clínica (`hoyEnLaClinica`). Un
 * `new Date()` adentro sería el D-010 otra vez, y además haría que la
 * misma semilla diera datos distintos según la hora.
 */
export function clientesSinteticos(semilla: string, cuantos: number): ClienteSintetico[] {
  const salida: ClienteSintetico[] = [];
  for (let n = 1; n <= cuantos; n++) {
    const s = `${semilla}:${n}`;
    // EL SEGUNDO APELLIDO NO PUEDE SER EL PRIMERO. Salía «Eduardo
    // Vargas Vargas», que existe pero se ve generado; y la ficha de
    // duplicados lo levanta como sospechoso sin motivo.
    const apellido1 = deLaLista(APELLIDOS, `${s}:a1`);
    const i2 = dado(`${s}:a2`) % (APELLIDOS.length - 1);
    const apellido2 = APELLIDOS.filter((x) => x !== apellido1)[i2];
    const nombre = [deLaLista(NOMBRES, `${s}:n`), apellido1, apellido2].join(" ");

    // CUÁNTAS MASCOTAS TIENE. La mayoría una, bastantes dos, pocas tres
    // o cuatro: es la forma real de una cartera de clientes, y con ella
    // la ficha del cliente y «cambiar de dueño» se pueden mirar.
    const cuantasMascotas = [1, 1, 1, 1, 2, 2, 2, 3, 3, 4][dado(`${s}:cuantas`) % 10];
    const pacientes: PacienteSintetico[] = [];
    for (let m = 1; m <= cuantasMascotas; m++) {
      const sm = `${s}:m${m}`;
      // La especie se elige con el peso de `cuanto`, para que la demo
      // tenga la mezcla de una clínica de verdad y no cinco especies en
      // partes iguales.
      const total = ESPECIES.reduce((a, e) => a + e.cuanto, 0);
      let tirada = dado(`${sm}:esp`) % total;
      let esp = ESPECIES[0];
      for (const e of ESPECIES) {
        if (tirada < e.cuanto) {
          esp = e;
          break;
        }
        tirada -= e.cuanto;
      }

      // EL ESTADO: casi todos activos. Unos pocos fallecidos y algún
      // extraviado, que es lo que permite ver en la demostración que a
      // un paciente dado de baja no le salen avisos.
      const d = dado(`${sm}:estado`) % 100;
      const estado = d < 94 ? "activo" : d < 98 ? "fallecido" : "extraviado";

      const preventivos: PacienteSintetico["preventivos"] = [];
      if (esp.especie === "canino" || esp.especie === "felino") {
        // CUÁNTOS QUEDAN EN LA LISTA DE LLAMADAS: ENTRE EL 10% Y EL 35%.
        //
        // La primera versión dejaba 865 de 1 007 pacientes vencidos o
        // por vencer. Eso no es una demostración: es una clínica
        // abandonada, y la pantalla de «a quién hay que llamar» deja de
        // significar algo cuando la respuesta es «a todos».
        //
        // El número no es una impresión: el verificador mide la
        // proporción contra este rango. Si alguien cambia estas
        // probabilidades, se entera ahí.
        const atraso = dado(`${sm}:atraso`) % 100;
        const proximoEnDias =
          atraso < 78 ? entre(70, 330, `${sm}:p1`) // al día
          : atraso < 92 ? entre(1, 60, `${sm}:p2`) // por vencer
          : -entre(1, 400, `${sm}:p3`); // vencido
        preventivos.push({
          tipo: "vacunacion",
          que: deLaLista(VACUNAS[esp.especie], `${sm}:vac`),
          haceDias: 365 - proximoEnDias,
          proximoEnDias,
        });
        // LA DESPARASITACIÓN ES DE TRES MESES, así que «le toca pronto»
        // es lo normal y no una alarma: va mayormente en el futuro, con
        // un 15% atrasada.
        if (dado(`${sm}:desp`) % 3 === 0) {
          const pd =
            dado(`${sm}:dpatraso`) % 100 < 15
              ? -entre(1, 90, `${sm}:pd1`)
              : entre(40, 200, `${sm}:pd2`);
          preventivos.push({
            tipo: "desparasitacion",
            que: deLaLista(DESPARASITANTES[esp.especie], `${sm}:dp`),
            haceDias: 90 + Math.abs(pd),
            proximoEnDias: pd,
          });
        }
      }

      pacientes.push({
        nombre: deLaLista(MASCOTAS, `${sm}:nom`),
        especie: esp.especie,
        raza: deLaLista(esp.razas, `${sm}:raza`),
        sexo: dado(`${sm}:sexo`) % 2 === 0 ? "macho" : "hembra",
        nacimiento: `${entre(2012, 2026, `${sm}:anio`)}-${String(entre(1, 12, `${sm}:mes`)).padStart(2, "0")}-${String(entre(1, 28, `${sm}:dia`)).padStart(2, "0")}`,
        estado,
        preventivos,
      });
    }

    salida.push({
      n,
      nombre,
      // 6010 0001 … : el rango reservado. Ocho dígitos como un número
      // tico de verdad, para que los buscadores y la normalización se
      // puedan probar con algo de la forma correcta.
      telefono: `${TELEFONO_DEMO}${String(n).padStart(4, "0")}`,
      email: `cliente${n}@${DOMINIO_DEMO}`,
      // Nueve dígitos, el largo de una cédula física tica, empezando en
      // 9 —que no existe como provincia— para que ninguna coincida con
      // una cédula real.
      identificacion: `9${String(n).padStart(8, "0")}`,
      pacientes,
    });
  }
  return salida;
}

/** Cuántos pacientes son, sin escribir nada. Para el informe del guion. */
export function cuantosPacientes(clientes: ClienteSintetico[]): number {
  return clientes.reduce((a, c) => a + c.pacientes.length, 0);
}

/**
 * LA GUARDA, QUE NO ES UNA CONVENCIÓN DE NOMBRES.
 *
 * `tenants.es_demostracion` es una columna, y es la misma guarda que ya
 * usa `historial_demostracion.ts`. Un nombre de clínica lo cambia
 * cualquiera desde la pantalla de configuración; una columna no se
 * cambia sin querer.
 *
 * Devuelve el nombre de la clínica para poder imprimirlo: quien corre
 * esto tiene que ver CONTRA QUÉ lo está corriendo antes de que escriba.
 */
export async function exigirClinicaDeDemostracion(
  db: PoolClient,
  tenantId: string
): Promise<string> {
  const r = await db.query<{ nombre: string; es_demostracion: boolean }>(
    `SELECT nombre, es_demostracion FROM tenants WHERE id = $1`,
    [tenantId]
  );
  if (r.rows.length === 0) throw new Error(`No existe la clínica ${tenantId}.`);
  if (!r.rows[0].es_demostracion) {
    throw new Error(
      `«${r.rows[0].nombre}» NO está marcada como clínica de demostración ` +
        `(tenants.es_demostracion = false). No se escribe ni se borra nada.`
    );
  }
  return r.rows[0].nombre;
}
