import crypto from "crypto";
import { FilaLeida } from "./lectores";

// ---------------------------------------------------------------------
// ANONIMIZAR LAS EXPORTACIONES DE DIGITAL VET — prompt 21c.
//
// La clínica de demostración tiene que mostrar historias clínicas
// creíbles, patrones de venta reales y la estacionalidad de verdad. Lo
// único que no puede tener es un solo dato de una persona real.
//
// ---------------------------------------------------------------------
// SE ANONIMIZA EN ORIGEN, NO EN LA BASE
// ---------------------------------------------------------------------
//
// El guion escribe copias de los archivos **en el mismo formato y con
// los mismos encabezados**, y después se cargan con los guiones del 21
// y el 21b sin tocarles una línea. La alternativa —cargar los datos
// reales y después borrar los nombres— significa que durante un rato
// hubo datos reales de clientes en una clínica de demostración, y
// «durante un rato» es exactamente lo que no se puede permitir.
//
// ---------------------------------------------------------------------
// EL MAPEO ES CONSISTENTE Y NO SE GUARDA
// ---------------------------------------------------------------------
//
// «María Rodríguez» tiene que dar siempre el mismo nombre ficticio, en
// los tres archivos, o se pierden las relaciones entre cliente,
// mascota, consulta y venta —y con ellas, todo lo que hace que la demo
// valga—. Eso se consigue derivando cada valor del ORIGINAL con una
// función y una semilla, no guardando una tabla: así no hay nada que
// filtrar, ni en disco ni en memoria entre corridas.
// ---------------------------------------------------------------------

/**
 * Un número pseudoaleatorio derivado del texto y la semilla.
 *
 * Determinista: el mismo texto y la misma semilla dan siempre lo
 * mismo. Es lo que hace que el mapeo sea consistente sin tener que
 * guardar una tabla de correspondencias en ningún lado.
 */
function derivar(semilla: string, texto: string, sal = ""): number {
  const h = crypto.createHash("sha256").update(`${semilla}|${sal}|${texto}`).digest();
  return h.readUInt32BE(0);
}

const NOMBRES = [
  "Ana", "Luis", "Marta", "Carlos", "Laura", "Jorge", "Silvia", "Diego", "Patricia", "Andrés",
  "Gabriela", "Rodrigo", "Verónica", "Fernando", "Carolina", "Esteban", "Natalia", "Mauricio",
  "Adriana", "Felipe", "Mariana", "Ricardo", "Daniela", "Alberto", "Lucía", "Óscar", "Paola",
  "Javier", "Rebeca", "Hernán", "Sofía", "Emilio", "Valeria", "Ignacio", "Katherine", "Alonso",
];

const APELLIDOS = [
  "Rojas", "Vargas", "Jiménez", "Castro", "Mora", "Araya", "Solano", "Chaves", "Quesada",
  "Campos", "Villalobos", "Alfaro", "Navarro", "Céspedes", "Bermúdez", "Zamora", "Herrera",
  "Sánchez", "Brenes", "Monge", "Ugalde", "Picado", "Barquero", "Fallas", "Cordero", "Elizondo",
  "Umaña", "Delgado", "Trejos", "Esquivel", "Aguilar", "Garro", "Leiva", "Obando", "Salas",
];

/**
 * Un nombre completo ficticio y verosímil, siempre el mismo para el
 * mismo original.
 *
 * `ocupados` son los nombres REALES, en su forma normalizada. Si el
 * candidato cae sobre uno, se prueba el siguiente.
 *
 * NO ES UNA PRECAUCIÓN TEÓRICA. Con treinta y seis nombres y treinta y
 * cinco apellidos hay cuarenta y cuatro mil combinaciones para once mil
 * clientes reales: la primera corrida contra los datos de Medicavet
 * generó 473 nombres ficticios que eran, por casualidad, el nombre de
 * un cliente real. La verificación final los marcó como fuga —y tenía
 * razón: el resultado era el nombre de una persona real pegado al
 * historial de otra—.
 */
export function nombreFicticio(
  semilla: string,
  original: string,
  ocupados?: Set<string>
): string {
  for (let intento = 0; intento < 50; intento += 1) {
    const sufijo = intento === 0 ? "" : `#${intento}`;
    const n = derivar(semilla, original, `nombre${sufijo}`);
    const a1 = derivar(semilla, original, `ap1${sufijo}`);
    const a2 = derivar(semilla, original, `ap2${sufijo}`);
    const candidato = `${NOMBRES[n % NOMBRES.length]} ${APELLIDOS[a1 % APELLIDOS.length]} ${
      APELLIDOS[a2 % APELLIDOS.length]
    }`;
    if (!ocupados || !ocupados.has(normalizarParaComparar(candidato))) return candidato;
  }
  // Cincuenta intentos fallidos no pasa con once mil nombres y cuarenta
  // y cuatro mil combinaciones, pero si pasara, un nombre repetido es
  // mejor que un nombre real: se desambigua con un número.
  const n = derivar(semilla, original, "nombre");
  return `${NOMBRES[n % NOMBRES.length]} ${APELLIDOS[n % APELLIDOS.length]} ${
    (derivar(semilla, original, "final") % 900) + 100
  }`;
}

/** La misma forma que usa el resto de la migración para comparar nombres. */
export function normalizarParaComparar(texto: string): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Una identificación ficticia CON FORMATO VÁLIDO del mismo tipo.
 *
 * El largo decide el tipo en Costa Rica —9 física, 10 jurídica, 11 o 12
 * DIMEX— y la migración lo usa para elegir el tipo de identificación.
 * Si el número ficticio tuviera otro largo, el dato dejaría de ser
 * creíble y además caería en la cola de «identificación por revisar»,
 * que no es lo que la demo tiene que mostrar.
 *
 * NO SE CAMBIA UN DÍGITO: se genera entero. Cambiar un dígito deja
 * ocho que siguen siendo de una persona real, y quien conozca la cédula
 * la reconoce igual.
 */
export function identificacionFicticia(
  semilla: string,
  original: string,
  ocupados?: Set<string>
): string {
  const soloDigitos = (original ?? "").replace(/\D/g, "");
  if (soloDigitos === "") return "";
  const largo = soloDigitos.length;
  for (let intento = 0; intento < 20; intento += 1) {
    const c = generarIdentificacion(semilla, original, largo, soloDigitos, intento);
    if (!ocupados || !ocupados.has(c)) return c;
  }
  return generarIdentificacion(semilla, original, largo, soloDigitos, 999);
}

function generarIdentificacion(
  semilla: string,
  original: string,
  largo: number,
  soloDigitos: string,
  intento: number
): string {
  const sufijo = intento === 0 ? "" : `#${intento}`;
  let salida = "";
  for (let i = 0; i < largo; i += 1) {
    salida += String(derivar(semilla, original, `id${i}${sufijo}`) % 10);
  }
  // La primera cifra no puede ser cero: ni una cédula física ni una
  // jurídica empiezan en cero, y un cero adelante además se pierde al
  // abrir el archivo con Excel.
  if (salida[0] === "0") salida = `${1 + (derivar(semilla, original, "id0b") % 8)}${salida.slice(1)}`;
  // Una jurídica de Costa Rica empieza en 3; conservarlo mantiene el
  // tipo reconocible.
  if (largo === 10 && soloDigitos.startsWith("3")) salida = `3${salida.slice(1)}`;
  return salida;
}

/** Un celular de Costa Rica ficticio: ocho dígitos, prefijo real. */
export function telefonoFicticio(semilla: string, original: string): string {
  const soloDigitos = (original ?? "").replace(/\D/g, "");
  if (soloDigitos === "") return "";
  const prefijos = ["6", "7", "8"]; // celulares
  const p = prefijos[derivar(semilla, original, "tel0") % prefijos.length];
  let resto = "";
  for (let i = 1; i < 8; i += 1) resto += String(derivar(semilla, original, `tel${i}`) % 10);
  return `${p}${resto}`;
}

export function correoFicticio(indice: number): string {
  return `cliente.${indice}@demo.vetlineai.com`;
}

/**
 * La dirección: se conservan provincia y cantón, se reemplaza el resto.
 *
 * La provincia y el cantón son lo que hace que la demo tenga una
 * distribución geográfica creíble —y son datos de miles de personas,
 * no de una—. El detalle («200 metros al sur de la iglesia, casa
 * verde») identifica una casa.
 */
export function direccionFicticia(provincia: string, canton: string): string {
  return [provincia, canton, "Dirección de demostración"].filter((x) => x && x.trim() !== "").join(", ");
}

// =====================================================================
// EL TEXTO LIBRE
// =====================================================================

/**
 * Reemplaza en un texto todo lo que se sepa que es un dato personal.
 *
 * ES LA PARTE QUE MÁS IMPORTA Y LA MÁS FÁCIL DE OLVIDAR. Las columnas
 * se anonimizan con una regla clara; el texto de la consulta dice «la
 * señora Rodríguez llamó al 8888-1234» y eso no lo toca ninguna regla
 * de columnas.
 *
 * Se reemplaza:
 *   · cada nombre conocido —y también su apellido suelto, que es como
 *     aparece de verdad en las notas—;
 *   · cualquier secuencia que tenga forma de teléfono o de cédula,
 *     aunque no esté en la lista: el expediente puede traer el teléfono
 *     de un familiar que no es cliente;
 *   · cualquier cosa con forma de correo.
 */
export interface Reemplazador {
  /** Una sola expresión con todos los valores conocidos. */
  conocidos: RegExp | null;
  porMinuscula: Map<string, string>;
}

/**
 * Prepara el reemplazador UNA VEZ para todo el archivo.
 *
 * La primera versión compilaba una expresión por cada valor conocido y
 * la aplicaba a cada celda de texto: ocho mil expresiones por celda,
 * por cincuenta mil celdas. No estaba mal escrita: estaba mal pensada
 * para la escala, y no terminaba nunca.
 *
 * Ahora es UNA alternancia, ordenada del valor más largo al más corto
 * —si «Rodríguez» fuera antes que «María Rodríguez», la segunda nunca
 * encontraría nada— y se recorre el texto una sola vez.
 */
export function prepararReemplazador(reemplazos: Map<string, string>): Reemplazador {
  const porMinuscula = new Map<string, string>();
  const claves: string[] = [];
  for (const [original, ficticio] of reemplazos) {
    const o = original.trim();
    if (o.length < 5) continue; // demasiado corto: daría falsos positivos
    porMinuscula.set(o.toLowerCase(), ficticio);
    claves.push(o);
  }
  if (claves.length === 0) return { conocidos: null, porMinuscula };

  claves.sort((a, b) => b.length - a.length);
  const patron = claves.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return { conocidos: new RegExp(`(${patron})`, "gi"), porMinuscula };
}

export function anonimizarTexto(
  texto: string,
  reemplazos: Map<string, string> | Reemplazador,
  semilla: string
): string {
  if (!texto) return texto;
  const r =
    reemplazos instanceof Map ? prepararReemplazador(reemplazos) : (reemplazos as Reemplazador);

  let salida = texto;
  if (r.conocidos) {
    r.conocidos.lastIndex = 0;
    salida = salida.replace(r.conocidos, (m) => r.porMinuscula.get(m.toLowerCase()) ?? m);
  }

  // Y lo que TIENE FORMA de dato personal aunque no esté en la lista.
  salida = salida.replace(/\b[\w.+-]+@[\w-]+\.[\w.]{2,}\b/g, "correo@demo.vetlineai.com");
  salida = salida.replace(/\b[6-8]\d{3}[-\s]?\d{4}\b/g, (m) => telefonoFicticio(semilla, m));
  salida = salida.replace(/\b\d-?\d{4}-?\d{4}\b/g, (m) => identificacionFicticia(semilla, m));

  return salida;
}

// =====================================================================
// LOS MONTOS
// =====================================================================

/**
 * Aplica el factor y vuelve a cuadrar la línea.
 *
 * NO SE MULTIPLICA CADA COLUMNA POR SEPARADO. Si se multiplican y se
 * redondean el precio, el descuento, el impuesto y el total por su
 * cuenta, la línea deja de cuadrar por unos colones y la validación por
 * totales del informe —que es lo que dice si la carga salió bien—
 * empieza a fallar por una razón inventada.
 *
 * Se multiplica el precio unitario y el descuento, y el resto se
 * RECALCULA a partir de ellos.
 */
export interface MontosDeLinea {
  cantidad: number;
  precioUnitario: number;
  descuentoUnitario: number;
  tasaIva: number;
}

export interface MontosCuadrados {
  precioUnitario: number;
  descuentoUnitario: number;
  descuentoLinea: number;
  ventaNeta: number;
  iva: number;
  total: number;
}

export function cuadrarMontos(m: MontosDeLinea, factor: number): MontosCuadrados {
  const precio = Math.round(m.precioUnitario * factor);
  const descuento = Math.round(m.descuentoUnitario * factor);
  const neta = Math.round((precio - descuento) * m.cantidad);
  const iva = Math.round(neta * m.tasaIva);
  return {
    precioUnitario: precio,
    descuentoUnitario: descuento,
    descuentoLinea: Math.round(descuento * m.cantidad),
    ventaNeta: neta,
    iva,
    total: neta + iva,
  };
}

// =====================================================================
// LA VERIFICACIÓN FINAL
// =====================================================================

export interface Coincidencia {
  archivo: string;
  columna: string;
  /** Qué CLASE de dato se filtró. Nunca el dato. */
  clase: string;
  veces: number;
}

/**
 * Busca en la salida cualquier dato del origen.
 *
 * ES LA ÚNICA PRUEBA QUE IMPORTA. Todo lo demás —los nombres
 * ficticios, el formato de las cédulas— es cómo se intentó; esto es si
 * salió. Si encuentra algo, el guion **no deja los archivos**: unos
 * archivos anonimizados «casi» son peores que ninguno, porque alguien
 * los va a usar creyendo que están limpios.
 *
 * NO IMPRIME EL DATO que encontró, solo su clase y dónde: el informe de
 * una fuga no puede ser otra fuga.
 */
export function buscarFugas(
  salida: Array<{ archivo: string; filas: FilaLeida[] }>,
  sensibles: Map<string, string>,
  /**
   * Los valores que ESTE guion generó.
   *
   * Hace falta porque el espacio de nombres ficticios y el de nombres
   * reales son el mismo: cualquier nombre costarricense verosímil
   * puede ser el de alguien. La generación ya evita caer sobre un
   * nombre real conocido, pero un nombre real que solo aparece dentro
   * de un texto libre no está en esa lista.
   *
   * Si la celda es EXACTAMENTE algo que nosotros escribimos, no es un
   * dato del origen que se filtró: es nuestro propio invento.
   */
  generados?: Set<string>
): Coincidencia[] {
  const fugas = new Map<string, Coincidencia>();

  // -------------------------------------------------------------------
  // QUÉ SE BUSCA, Y POR QUÉ NO SE BUSCAN APELLIDOS SUELTOS
  // -------------------------------------------------------------------
  //
  // La primera versión partía cada nombre en palabras y buscaba cada
  // una. Encontró ciento diez mil «fugas» y ninguna lo era: los
  // apellidos ficticios salen de una lista de apellidos costarricenses
  // comunes, que son exactamente los apellidos de los clientes reales.
  // «Rojas» en la salida no es el «Rojas» del origen; es el apellido
  // que acabamos de inventar.
  //
  // Un apellido suelto no identifica a nadie. Lo que identifica es el
  // NOMBRE COMPLETO, la cédula, el teléfono o el correo —que es
  // exactamente lo que el prompt pide buscar—, y esos cuatro no se
  // pueden generar por casualidad.
  //
  // Además se valida que cada valor sensible SEA de su clase: una
  // columna sucia puede tener «NO REGISTRA» en el correo, y registrar
  // eso como un correo a buscar convierte cualquier celda que diga lo
  // mismo en una fuga inventada.
  const exactos = new Map<string, string>(); // valor en minúscula -> clase
  const contenidos: Array<{ texto: string; clase: string }> = [];

  for (const [original, clase] of sensibles) {
    const o = original.trim();
    const bajo = o.toLowerCase();
    if (o.length < 6) continue;

    const digitos = o.replace(/\D/g, "");
    const esDeSuClase =
      clase === "correo"
        ? o.includes("@")
        : clase === "teléfono" || clase === "identificación"
          ? digitos.length >= 8
          : /\s/.test(o); // un nombre completo tiene al menos un espacio
    if (!esDeSuClase) continue;

    exactos.set(bajo, clase);
    // DENTRO DE UN TEXTO solo se buscan los cuatro que son inequívocos.
    if (clase === "correo" || clase === "teléfono" || clase === "identificación") {
      contenidos.push({ texto: bajo, clase });
    } else if (clase === "nombre" && o.split(/\s+/).length >= 2) {
      contenidos.push({ texto: bajo, clase });
    }
  }

  for (const { archivo, filas } of salida) {
    for (const fila of filas) {
      for (const [columna, valor] of Object.entries(fila)) {
        if (!valor) continue;
        const bajo = valor.trim().toLowerCase();

        // UNA CÉDULA NO ES UN MONTO. Un costo de nueve cifras coincide
        // por casualidad con una identificación, y marcarlo como fuga
        // esconde las de verdad. Se mira el nombre de la columna: lo
        // que vive en «Costo total» es plata.
        // Y UN NÚMERO DE EXPEDIENTE TAMPOCO ES UNA CÉDULA. Es el
        // mismo caso: un identificador interno de cuatro a nueve
        // cifras coincide por casualidad con una identificación real.
        // Esos identificadores NO se anonimizan —son lo que mantiene
        // unidos los archivos— así que marcarlos como fuga sería
        // reportar para siempre algo que no se va a corregir nunca, y
        // una alarma que siempre suena deja de ser una alarma.
        const esColumnaDePlata =
          /costo|monto|precio|total|descuento|saldo|iva|neta|expediente|^id$|documento|c[oó]digo|cantidad/i.test(
            columna
          );

        if (generados?.has(bajo)) continue;

        const claseExacta = exactos.get(bajo);
        if (claseExacta && !(esColumnaDePlata && claseExacta === "identificación")) {
          fuga(fugas, `${archivo}|${columna}|${claseExacta}`, archivo, columna, claseExacta).veces += 1;
          continue;
        }

        // El recorrido por contenido solo sobre celdas largas: una
        // celda de seis caracteres no esconde un nombre completo.
        if (bajo.length < 10) continue;
        for (const c of contenidos) {
          if (esColumnaDePlata && c.clase === "identificación") continue;
          if (!bajo.includes(c.texto)) continue;
          fuga(fugas, `${archivo}|${columna}|${c.clase}`, archivo, columna, c.clase).veces += 1;
        }
      }
    }
  }
  return [...fugas.values()];
}

function fuga(
  mapa: Map<string, Coincidencia>,
  llave: string,
  archivo: string,
  columna: string,
  clase: string
): Coincidencia {
  const ya = mapa.get(llave);
  if (ya) return ya;
  const nueva: Coincidencia = { archivo, columna, clase, veces: 0 };
  mapa.set(llave, nueva);
  return nueva;
}

// =====================================================================
// ESCRIBIR EN EL FORMATO QUE LOS LECTORES YA ACEPTAN
// =====================================================================

function escapar(s: string): string {
  return (s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Una tabla HTML con los MISMOS encabezados que el original.
 *
 * Se escribe HTML y no .xlsx aunque algunos originales sean .xlsx: los
 * lectores del 21 y el 21b eligen el formato **por el contenido**, así
 * que un HTML con la extensión que sea se lee igual. Escribir un .xlsx
 * desde cero pediría una biblioteca nueva para ganar nada.
 */
export function aTablaHtml(encabezados: string[], filas: FilaLeida[]): string {
  const enc = `<tr>${encabezados.map((h) => `<th>${escapar(h)}</th>`).join("")}</tr>`;
  const cuerpo = filas
    .map(
      (f) => `<tr>${encabezados.map((h) => `<td>${escapar(f[h] ?? "")}</td>`).join("")}</tr>`
    )
    .join("\n");
  return `<html><head><meta charset="utf-8"></head><body><table id="MainContent_grid_datos">\n${enc}\n${cuerpo}\n</table></body></html>`;
}

// ---------------------------------------------------------------------
// EL NOMBRE DE LA MASCOTA
// ---------------------------------------------------------------------
//
// Faltaba, y es el dato que quedó sin anonimizar en la clínica de
// demostración: medido el 8 de diciembre, 766 de los 787 nombres de
// mascota de la demo existen tal cual en Medicavet.
//
// UN NOMBRE DE MASCOTA NO ES UN DATO INOCENTE. «Mikka» más «9 Bebés» más
// la fecha de la consulta identifica a una clienta para cualquiera que
// conozca la clínica, y la historia clínica que cuelga de esa ficha es
// real.
//
// LA LISTA NO EVITA LOS NOMBRES QUE EXISTEN EN OTRA CLÍNICA, y es una
// decisión, no un descuido.
//
// Mi primera versión sí lo hacía, copiando el criterio de
// `nombreFicticio`. Medido contra producción: de 120 nombres, Medicavet
// tiene 47, así que quedaban **73 nombres para 1 308 pacientes** —once
// mascotas por nombre, y buscar «Carbón» en la demo devolvía dieciocho
// perros—. Una demo así no se ve como una clínica.
//
// Y el candado no servía para nada, porque **para una mascota la
// coincidencia no filtra nada**. Es distinto que para una persona: un
// nombre y dos apellidos identifican a alguien, así que un nombre
// ficticio que caiga sobre uno real pega la historia de un animal a una
// persona que existe. Una mascota llamada «Luna» no identifica a nadie:
// «Luna» es el nombre de mascota más común de Costa Rica, y lo que hacía
// identificable a la demo era que sus nombres eran los de Medicavet
// **para los mismos animales**. Rota esa correspondencia, que la demo y
// Medicavet tengan los dos una «Luna» no dice nada de ninguna de las
// dos.
//
// Lo que se conserva como garantía es lo que importa: el nombre nuevo se
// deriva del `origen_id` y **no guarda ninguna relación con el nombre
// original**, así que no se puede volver atrás.
//
// Son 300 nombres de mascota de Costa Rica de verdad, que dan unos 4,4
// pacientes por nombre — la misma distribución que tiene Medicavet (787
// nombres para 3 265 pacientes).
const NOMBRES_DE_MASCOTA = [
  "Luna", "Rocky", "Mia", "Max", "Nala", "Simba", "Coco", "Toby", "Lola", "Thor",
  "Bella", "Zeus", "Kira", "Bruno", "Maya", "Duke", "Canela", "Rex", "Pelusa", "Boby",
  "Chispa", "Negro", "Blanquita", "Manchas", "Pecas", "Tigre", "Michi", "Garfield", "Pulga", "Osito",
  "Copito", "Nieve", "Sol", "Lluvia", "Trueno", "Rayo", "Chiquita", "Gordo", "Flaco", "Pancho",
  "Lupita", "Terry", "Lassie", "Dumbo", "Pinky", "Bolita", "Peluche", "Almendra", "Mango", "Cacao",
  "Mocha", "Latte", "Galleta", "Dona", "Tofu", "Pimienta", "Sal", "Azúcar", "Miel", "Canelo",
  "Tomás", "Benito", "Chico", "Chica", "Güero", "Moro", "Pinto", "Lobo", "Oso", "Puma",
  "Linda", "Reina", "Princesa", "Duquesa", "Barón", "Conde", "Duque", "Capitán", "Sargento", "Coronel",
  "Pompón", "Tango", "Salsa", "Merengue", "Bongó", "Conga", "Samba", "Rumba", "Mambo", "Chachi",
  "Kiwi", "Piña", "Melón", "Sandía", "Cereza", "Uva", "Limón", "Naranja", "Mandarina", "Durazno",
  "Nube", "Estrella", "Cometa", "Aurora", "Alba", "Brisa", "Tormenta", "Huracán", "Tifón", "Pulguita",
  "Motas", "Rayitas", "Carbón", "Ceniza", "Humo", "Chimuelo", "Colmillo", "Patas", "Orejas", "Bigotes",
  "Milo", "Olaf", "Nemo", "Dory", "Goofy", "Pluto", "Bambi", "Tribilín", "Scooby", "Snoopy",
  "Mafalda", "Guille", "Pepe", "Lalo", "Nacho", "Chepe", "Tito", "Beto", "Gato", "Perla",
  "Ámbar", "Jade", "Ópalo", "Rubí", "Zafiro", "Coral", "Marfil", "Ébano", "Cobre", "Plata",
  "Oro", "Bronce", "Acero", "Hierro", "Diamante", "Cuarzo", "Topacio", "Esmeralda", "Turquesa", "Granate",
  "Frida", "Dalí", "Picasso", "Monet", "Mozart", "Chopin", "Bach", "Vivaldi", "Elvis", "Lennon",
  "Bowie", "Freddy", "Mick", "Janis", "Aretha", "Nina", "Billie", "Ella", "Celia", "Tito",
  "Puente", "Chayote", "Yuca", "Camote", "Ayote", "Pejibaye", "Plátano", "Guineo", "Guayaba", "Carambola",
  "Maracuyá", "Tamarindo", "Nance", "Jocote", "Anona", "Zapote", "Mamón", "Papaya", "Cas", "Cuadrado",
  "Pipa", "Pura", "Vida", "Mae", "Tuanis", "Chunche", "Güila", "Pinche", "Macho", "Macha",
  "Rubia", "Moreno", "Trigueño", "Zarco", "Chele", "Colocho", "Chino", "Chinita", "Flaquita", "Gordita",
  "Negrita", "Morena", "Pacho", "Quico", "Tencha", "Lencha", "Chenta", "Tavo", "Nando", "Vico",
  "Keko", "Memo", "Lupe", "Chata", "Chila", "Neto", "Beni", "Cuco", "Chucho", "Lucho",
  "Pepa", "Pina", "Apolo", "Atenea", "Hera", "Ares", "Hermes", "Hades", "Eros", "Iris",
  "Helios", "Selene", "Gaia", "Rea", "Dione", "Leto", "Hebe", "Ate", "Nix", "Eco",
  "Clio", "Talía", "Kuma", "Hachi", "Sora", "Yuki", "Hana", "Momo", "Sakura", "Taro",
  "Kenzo", "Ryo", "Akira", "Yoko", "Miso", "Ramen", "Sushi", "Wasabi", "Nori", "Udon",
  "Mochi", "Dango", "Nilo", "Congo", "Ganges", "Tiber", "Duero", "Ebro", "Arno", "Sena",
  "Támesis", "Volga", "Orinoco", "Paraná", "Amazonas", "Danubio", "Rin", "Loira", "Pampa", "Sierra",
  "Selva", "Cerro",
];

/**
 * Un nombre de mascota ficticio, siempre el mismo para el mismo
 * original. Determinista, igual que `nombreFicticio`.
 *
 * `clave` tiene que ser algo ESTABLE del paciente —el `origen_id`—, no
 * su nombre: con el nombre como clave, volver a correr el renombrado
 * sobre un nombre ya ficticio daría otro distinto cada vez.
 */
export function nombreDeMascotaFicticio(
  semilla: string,
  clave: string,
  /**
   * El nombre que tiene HOY. No se usa para derivar nada —el nombre
   * nuevo sale solo de `clave`—: se usa para descartar el caso en que el
   * sorteo devuelve justo el nombre que ya tenía.
   *
   * Medido en la demo: a **dos** de los 1 308 pacientes les tocaba su
   * propio nombre. Son dos de 1 308 y los dos son nombres comunes, así
   * que no identifican a nadie; pero «se cambiaron todos menos dos» es
   * una excepción que después hay que explicar cada vez, y no cambiarlos
   * no tiene ninguna ventaja.
   */
  nombreActual?: string
): string {
  const normalActual = nombreActual ? normalizarParaComparar(nombreActual) : null;
  for (let intento = 0; intento < 10; intento += 1) {
    const n = derivar(semilla, clave, intento === 0 ? "mascota" : `mascota#${intento}`);
    const candidato = NOMBRES_DE_MASCOTA[n % NOMBRES_DE_MASCOTA.length];
    if (!normalActual || normalizarParaComparar(candidato) !== normalActual) return candidato;
  }
  // Con 300 nombres, diez intentos fallidos no pasa. Si pasara, el
  // sufijo garantiza que al menos el nombre cambia.
  const n = derivar(semilla, clave, "mascota");
  return `${NOMBRES_DE_MASCOTA[n % NOMBRES_DE_MASCOTA.length]} ${
    (derivar(semilla, clave, "mascotafinal") % 90) + 10
  }`;
}
