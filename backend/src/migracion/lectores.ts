import crypto from "crypto";
import fs from "fs";
import { abrirLibro, celdasDeFila, filasDeHoja } from "../facturacion/xlsx";

// ---------------------------------------------------------------------
// LEER LOS ARCHIVOS DE DIGITAL VET (prompts 21 y 21b).
//
// Dos formatos distintos y ninguno es lo que su extensión dice:
//
//   · los `.xls` de los reportes **son tablas HTML** de una grilla
//     ASP.NET (`MainContent_grid_datos`), con los acentos como
//     entidades (`&#243;`). Abrirlos con Excel los arruina: convierte
//     las identificaciones con ceros a la izquierda en números y las
//     fechas a su formato local;
//   · los `.xlsx` de las exportaciones SÍ son Excel, y para esos ya hay
//     un lector propio en `facturacion/xlsx.ts` —el que carga el CABYS—
//     que se reusa tal cual en vez de copiarlo.
//
// NO SE SUMA NINGUNA LIBRERÍA. El HTML de la grilla tiene una forma
// fija y conocida; un analizador de HTML completo para leer `<td>` de
// una tabla generada por una herramienta es más superficie de la que
// hace falta.
// ---------------------------------------------------------------------

/** Una fila leída: el encabezado como clave, el texto de la celda como valor. */
export type FilaLeida = Record<string, string>;

/**
 * Decodifica las entidades que trae la grilla.
 *
 * Son numéricas (`&#243;` = ó) y las cinco nombradas de siempre. Si
 * quedara una sin decodificar, el nombre del cliente aparecería con
 * basura en la ficha, así que se decodifica todo lo numérico de forma
 * genérica en vez de ir poniendo una entidad por vez.
 */
export function decodificarEntidades(texto: string): string {
  return texto
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    // `&amp;` AL FINAL, siempre: si se desescapara primero, un
    // `&amp;#243;` del origen se convertiría en `&#243;` y la pasada
    // siguiente lo tomaría por una ó que nunca estuvo escrita.
    .replace(/&amp;/g, "&");
}

/** El texto de una celda, sin etiquetas, sin entidades y sin espacios de más. */
function textoDeCelda(html: string): string {
  return decodificarEntidades(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Las filas de una tabla HTML exportada por la grilla.
 *
 * LA FILA DE ENCABEZADOS SE REPITE EN CADA PÁGINA —la grilla la imprime
 * una vez por página— y hay que descartar las repeticiones, no solo la
 * primera. Sin eso, `Clientes.xlsx` metía decenas de clientes llamados
 * «Nombre» con identificación «Identificación».
 */
export function leerTablaHtml(ruta: string, queEs: string): FilaLeida[] {
  let crudo: string;
  try {
    crudo = fs.readFileSync(ruta, "utf8");
  } catch (e) {
    throw new Error(
      `No se pudo leer ${queEs} en ${ruta}: ${e instanceof Error ? e.message : String(e)}`
    );
  }

  const filasHtml = [...crudo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  if (filasHtml.length === 0) {
    throw new Error(
      `${queEs} no tiene ninguna fila <tr>. ¿Es de verdad la exportación de la grilla? ` +
        `Estos archivos dicen .xls pero son HTML.`
    );
  }

  const celdas = (filaHtml: string): string[] =>
    [...filaHtml.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => textoDeCelda(m[1]));

  const encabezados = celdas(filasHtml[0]);
  const esEncabezado = (valores: string[]): boolean =>
    valores.length === encabezados.length &&
    valores.every((v, i) => v.toLowerCase() === encabezados[i].toLowerCase());

  const salida: FilaLeida[] = [];
  for (const filaHtml of filasHtml.slice(1)) {
    const valores = celdas(filaHtml);
    if (valores.length === 0) continue;
    if (esEncabezado(valores)) continue; // la repetición de cada página
    if (valores.every((v) => v === "")) continue;
    const fila: FilaLeida = {};
    encabezados.forEach((h, i) => {
      if (h !== "") fila[h] = valores[i] ?? "";
    });
    salida.push(fila);
  }
  return salida;
}

/**
 * Las filas de una hoja de un `.xlsx` de verdad.
 *
 * Reusa el lector del CABYS. La primera fila es el encabezado; se
 * devuelve lo mismo que `leerTablaHtml` para que quien carga no tenga
 * que saber de qué formato vino el archivo.
 */
export function leerHojaXlsx(ruta: string, nombreHoja: string, queEs: string): FilaLeida[] {
  const libro = abrirLibro(ruta, queEs);
  const indice = libro.nombresDeHoja.findIndex(
    (n) => n.toLowerCase() === nombreHoja.toLowerCase()
  );
  if (indice === -1) {
    throw new Error(
      `${queEs} no tiene la hoja «${nombreHoja}». Tiene: ${libro.nombresDeHoja.join(", ")}.`
    );
  }

  const filas = filasDeHoja(libro.xmlDeHoja(indice));
  if (filas.length === 0) return [];

  // Las columnas vienen con su letra (A, B, C…), así que el encabezado
  // se usa para traducir letra -> nombre de columna.
  const primera = celdasDeFila(filas[0], libro.textos);
  const porLetra = new Map<string, string>();
  for (const [letra, valor] of Object.entries(primera)) {
    if (valor.trim() !== "") porLetra.set(letra, valor.trim());
  }

  const salida: FilaLeida[] = [];
  for (const filaXml of filas.slice(1)) {
    const celdas = celdasDeFila(filaXml, libro.textos);
    const fila: FilaLeida = {};
    let vacia = true;
    for (const [letra, nombre] of porLetra) {
      const v = (celdas[letra] ?? "").trim();
      fila[nombre] = v;
      if (v !== "") vacia = false;
    }
    if (!vacia) salida.push(fila);
  }
  return salida;
}

// ---------------------------------------------------------------------
// NORMALIZADORES
//
// Cada uno devuelve también QUÉ NO PUDO hacer, en vez de devolver un
// valor limpio y callarse: lo que no se pudo normalizar es justamente
// lo que la clínica tiene que revisar, y si se pierde acá no aparece en
// ninguna cola.
// ---------------------------------------------------------------------

export interface Telefono {
  e164: string | null;
  /**
   * Por qué no se pudo, si no se pudo **y vale la pena mirarlo**.
   *
   * `null` también cuando el valor NO ERA UN TELÉFONO: ver abajo.
   */
  problema: string | null;
  /**
   * El valor traía algo, pero no era un teléfono: un residuo del export.
   *
   * Se distingue de `problema` porque son dos cosas distintas para la
   * clínica: un teléfono mal escrito **se corrige llamando al cliente**;
   * un «20» en la columna del teléfono no se corrige, se ignora.
   */
  noEraUnTelefono: boolean;
}

/**
 * Un teléfono de Costa Rica a E.164.
 *
 * Ocho dígitos → `+506########`. Si ya viene con el código de país, se
 * respeta. Cualquier otra cosa se devuelve con su problema: un número
 * de siete dígitos puede ser un fijo viejo y no se inventa el octavo.
 *
 * ---------------------------------------------------------------------
 * «NO SE ENTENDIÓ» Y «NO ERA UN TELÉFONO» SON DOS COSAS DISTINTAS
 * ---------------------------------------------------------------------
 *
 * Medido en la conciliación de Medicavet (punto 29): de los 100 casos
 * que fueron a la cola «Teléfonos que no se entendieron», **99 tienen
 * cuatro, cinco o seis dígitos** —y en el export de clientes aparecen
 * 505 celdas con el valor «20» en la columna del teléfono—. Eso no es un
 * teléfono mal escrito: es un residuo del export de Digital Vet, un
 * contador o un código que cayó en esa columna.
 *
 * La diferencia importa porque la cola existe para que **alguien llame
 * al cliente y corrija el número**. Con residuos adentro, la cola deja
 * de ser una lista de trabajo y se convierte en ruido que nadie mira.
 *
 * EL CORTE ESTÁ EN SIETE DÍGITOS, y no es arbitrario: Costa Rica pasó a
 * ocho dígitos en 2008, y los fijos viejos de siete siguen apareciendo
 * en fichas antiguas. Siete dígitos SÍ es un teléfono —al que le falta
 * uno— y por eso sigue yendo a la cola. Seis o menos, no.
 */
export function normalizarTelefono(crudo: string): Telefono {
  const limpio = (crudo ?? "").replace(/[^\d+]/g, "");
  if (limpio === "") return { e164: null, problema: null, noEraUnTelefono: false };
  if (/^\+506\d{8}$/.test(limpio)) return { e164: limpio, problema: null, noEraUnTelefono: false };
  if (/^506\d{8}$/.test(limpio)) {
    return { e164: `+${limpio}`, problema: null, noEraUnTelefono: false };
  }
  if (/^\d{8}$/.test(limpio)) {
    return { e164: `+506${limpio}`, problema: null, noEraUnTelefono: false };
  }
  if (/^\+\d{10,15}$/.test(limpio)) {
    return { e164: limpio, problema: null, noEraUnTelefono: false };
  }
  // Seis dígitos o menos, sin código de país: no es un teléfono.
  const soloDigitos = limpio.replace(/\D/g, "");
  if (!limpio.startsWith("+") && soloDigitos.length <= 6) {
    return { e164: null, problema: null, noEraUnTelefono: true };
  }
  return {
    e164: null,
    problema: `«${crudo}» no es un teléfono de ocho dígitos ni trae código de país.`,
    noEraUnTelefono: false,
  };
}

export interface Identificacion {
  numero: string | null;
  /** `01` física, `02` jurídica, `03` DIMEX, `04` NITE — los de Hacienda. */
  tipo: "01" | "02" | "03" | "04" | null;
  porRevisar: boolean;
  problema: string | null;
}

/**
 * La identificación, con su tipo deducido del largo.
 *
 * LOS LARGOS SON LOS DE COSTA RICA: 9 física, 10 jurídica, 11 o 12
 * DIMEX/NITE. Cualquier otro largo **se carga igual** y se marca «por
 * revisar»: dejar afuera a un cliente porque su cédula tiene ocho
 * dígitos sería perder al cliente, no arreglar el dato.
 */
export function normalizarIdentificacion(crudo: string): Identificacion {
  const digitos = (crudo ?? "").replace(/\D/g, "");
  if (digitos === "") return { numero: null, tipo: null, porRevisar: false, problema: null };
  if (digitos.length === 9) return { numero: digitos, tipo: "01", porRevisar: false, problema: null };
  if (digitos.length === 10) return { numero: digitos, tipo: "02", porRevisar: false, problema: null };
  if (digitos.length === 11 || digitos.length === 12) {
    // DIMEX y NITE comparten largo y Digital Vet no distingue: se
    // asume DIMEX, que es el caso común en una clínica, y se marca.
    return {
      numero: digitos,
      tipo: "03",
      porRevisar: true,
      problema: `${digitos.length} dígitos: puede ser DIMEX o NITE, hay que confirmarlo.`,
    };
  }
  return {
    numero: digitos,
    tipo: null,
    porRevisar: true,
    problema: `${digitos.length} dígitos: no coincide con ningún tipo de identificación.`,
  };
}

/**
 * El nombre, para comparar.
 *
 * Sin tildes, sin mayúsculas, con un solo espacio. Es la clave con la
 * que los pacientes encuentran a su dueño, porque el reporte de
 * pacientes **no trae el id del cliente**: solo el nombre escrito a
 * mano.
 */
export function normalizarNombre(texto: string): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * El nombre SIN el tratamiento de adelante, ya normalizado.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE CIERRA
 * ---------------------------------------------------------------------
 *
 * La importación de consultas liga cada una con su médico comparando el
 * nombre del archivo contra `personas.nombre`, normalizado. Funcionaba
 * porque las dos puntas traían el título: el archivo de Digital Vet dice
 * «Dra. Ana Lopez» y la persona se llamaba «Dra. Ana Lopez».
 *
 * La migración 269 **sacó el «Dr./Dra.» del campo nombre** —el título es
 * un dato y ahora vive en `personas.titulo`—, así que la persona pasó a
 * llamarse «Ana Lopez» y la comparación dejó de coincidir. Resultado: la
 * consulta se carga igual pero **sin médico**, con el nombre como texto.
 *
 * Lo encontró la cadena de verificadores: `medicosSinMapear` pasó de uno
 * a dos, y las atenciones con el nombre suelto de uno a seis. Para
 * Medicavet eso es exactamente el caso: sus médicos tienen el título en
 * el nombre del export.
 *
 * ---------------------------------------------------------------------
 * SE QUITA DE LAS DOS PUNTAS
 * ---------------------------------------------------------------------
 *
 * No alcanza con agregarlo al nombre de la persona: el archivo puede
 * traerlo o no, y de la segunda forma tampoco coincidiría. Quitándolo de
 * los dos lados, las cuatro combinaciones funcionan.
 *
 * SOLO AL PRINCIPIO. «Dr» dentro de un nombre no es un tratamiento, y un
 * apellido como «Drago» no tiene por qué perder sus letras.
 */
export function nombreSinTratamiento(texto: string): string {
  return normalizarNombre(texto).replace(/^(dra|dr|doctora|doctor|lic|licda|md|mv|mvz)\s+/, "");
}

/**
 * Una fecha en día/mes/año a `YYYY-MM-DD`.
 *
 * Devuelve `null` si no se entiende, y **nunca adivina**: una fecha de
 * nacimiento equivocada cambia la edad del paciente y con ella las
 * alertas por edad.
 */
export function normalizarFecha(crudo: string): string | null {
  const t = (crudo ?? "").trim();
  if (t === "" || /^(nd|n\/d|no registra)$/i.test(t)) return null;

  // EL NÚMERO DE SERIE DE EXCEL, que es como vienen las fechas del
  // archivo de ventas de Medicavet: «43837», no «14/01/2020».
  //
  // SIN ESTO SE PERDÍAN LAS 49 005 LÍNEAS EN SILENCIO. `normalizarLinea`
  // descarta la fila que no tiene fecha, así que el guion habría leído
  // el archivo entero, no habría fallado, y habría informado cero
  // ventas cargadas. Es el peor modo de fallar que tiene una migración:
  // el que parece que funcionó.
  //
  // La época es el 30 de diciembre de 1899 y no el 1 de enero de 1900,
  // y la diferencia no es un error de dedo: Excel arrastra desde Lotus
  // 1-2-3 la creencia de que 1900 fue bisiesto, y ese día de más
  // desplaza toda la cuenta. Restar dos días desde el 1 de enero es lo
  // que lo compensa.
  //
  // El rango 20 000–60 000 cubre de 1954 a 2064. Fuera de eso, un
  // número suelto en una columna de fecha es más probablemente otra
  // cosa, y adivinar sería peor que no entenderlo.
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const serie = Number(t);
    if (serie >= 20000 && serie <= 60000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serie) * 86400000);
      return d.toISOString().slice(0, 10);
    }
    return null;
  }

  const m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (!m) {
    // Algunas exportaciones ya vienen en ISO.
    const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  }
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const anio = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  if (anio < 1900 || anio > 2100) return null;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** «NO REGISTRA», «ND» y demás formas de decir que está vacío. */
export function vacioSiNoAporta(crudo: string): string | null {
  const t = (crudo ?? "").trim();
  if (t === "") return null;
  if (/^(nd|n\/d|n\.d\.|no registra|no aplica|na|n\/a|-{1,3}|\.)$/i.test(t)) return null;
  return t;
}


/**
 * Lee un archivo de la migración SIN confiar en su extensión.
 *
 * En la misma carpeta conviven las dos cosas: `Clientes.xls` es una
 * tabla HTML con nombre de Excel —así la exporta la grilla de Digital
 * Vet— y `Clientes.xlsx` es un Excel de verdad. Elegir por la extensión
 * falla con el primero; elegir por el contenido no falla con ninguno.
 *
 * SE MIRAN LOS DOS PRIMEROS BYTES: un .xlsx es un zip y empieza con
 * «PK». Un HTML, no.
 *
 * Lo descubrió el primer ensayo contra los archivos reales: la etapa 1
 * leía `Clientes.xlsx` como HTML y abortaba con «no tiene ninguna fila
 * <tr>», que es verdad y no explica nada.
 */
export function leerPlanilla(ruta: string, hoja: string, queEs: string): FilaLeida[] {
  const cabecera = fs.readFileSync(ruta).subarray(0, 2);
  const esZip = cabecera[0] === 0x50 && cabecera[1] === 0x4b;
  return esZip ? leerHojaXlsx(ruta, hoja, queEs) : leerTablaHtml(ruta, queEs);
}


/**
 * Una clave de origen que entra en `varchar(60)` y sigue siendo la
 * misma en la corrida siguiente.
 *
 * Las claves compuestas —documento, ítem normalizado y número de
 * aplicación— se pasan de sesenta caracteres con nombres de producto
 * reales, y `origen_id` es varchar(60) en las cinco tablas que reciben
 * historial. Cortar por la mitad haría que dos ítems distintos del
 * mismo documento compartieran clave y la reejecución los tomara por el
 * mismo.
 *
 * Cuando no entra, se conserva el principio —que es lo que una persona
 * reconoce— y el resto se reemplaza por el hash del texto COMPLETO.
 * Determinista: la segunda corrida calcula lo mismo.
 */
export function claveDeOrigen(...partes: Array<string | number>): string {
  const texto = partes.map((p) => String(p)).join("|");
  if (texto.length <= 60) return texto;
  const huella = crypto.createHash("sha1").update(texto).digest("hex").slice(0, 12);
  return `${texto.slice(0, 47)}~${huella}`;
}
