// ---------------------------------------------------------------------
// LO COMPARTIDO POR LOS IMPORTADORES DE DIGITAL VET
// ---------------------------------------------------------------------
//
// Dos archivos del mismo export se cruzan entre sí: el maestro de
// proveedores trae el nombre del proveedor, y el archivo de costos trae
// ese mismo nombre en su columna `proveedor` para ligar cada producto.
//
// Si cada importador normalizara el nombre a su manera, el cruce
// fallaría justo en los casos con tilde o con «S.A» —que son casi todos
// los proveedores— y el síntoma sería «no encontré el proveedor» sin
// ninguna pista de por qué. Una sola función, usada por los dos.
// ---------------------------------------------------------------------

/** «ND» es como Digital Vet escribe «sin dato». No es un valor. */
export function sinDato(bruto: string | null | undefined): string | null {
  const v = (bruto ?? "").replace(/"/g, "").trim();
  if (v === "" || v.toUpperCase() === "ND" || v === "-") return null;
  return v;
}

/**
 * Un CSV con campos entrecomillados y comas adentro.
 *
 * NO se usa una biblioteca: los archivos son de una forma conocida y una
 * dependencia nueva en la imagen de producción por esto no se paga. Lo
 * que sí se respeta es la comilla doble escapada («""»), que aparece en
 * los nombres de marca y de razón social.
 */
export function partirLinea(linea: string): string[] {
  const campos: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (dentro && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else {
        dentro = !dentro;
      }
    } else if (ch === "," && !dentro) {
      campos.push(actual);
      actual = "";
    } else {
      actual += ch;
    }
  }
  campos.push(actual);
  return campos;
}

/**
 * El nombre, listo para comparar: sin tildes, sin mayúsculas, sin
 * puntuación y sin dobles espacios.
 *
 * «REPAGRO S.A», «Repagro S.A.» y «repagro sa» son el mismo proveedor, y
 * así aparecen escritos en los dos archivos.
 */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Solo los dígitos de una cédula.
 *
 * El mismo proveedor viene escrito «3-101282463» y «3-101-067666»: con
 * guiones en distintos lugares. Comparar el texto crudo crearía dos
 * proveedores para una sola empresa.
 */
export function soloDigitos(bruto: string | null | undefined): string | null {
  const d = (bruto ?? "").replace(/\D+/g, "");
  return d === "" ? null : d;
}

/**
 * Qué clase de cédula es, por su forma. En Costa Rica el primer dígito
 * lo dice: 3 es jurídica, 1 y 2 son físicas, 5 es DIMEX.
 *
 * NO se adivina nada que el número no diga: si no coincide con ninguna
 * forma conocida, devuelve nulo y la columna queda vacía.
 */
export function tipoDeIdentificacion(digitos: string | null): string | null {
  if (!digitos) return null;
  if (digitos.length >= 10 && digitos.startsWith("3")) return "juridica";
  if (digitos.length === 9 && /^[12]/.test(digitos)) return "fisica";
  if (digitos.length === 12) return "dimex";
  return null;
}

export interface ArchivoLeido {
  cabecera: string[];
  filas: Array<Record<string, string>>;
}

/** Lee un CSV de Digital Vet: quita el BOM y devuelve filas por nombre. */
export function leerCsv(texto: string): ArchivoLeido {
  // Los archivos salen de Windows y traen BOM: sin quitarlo, la primera
  // columna se llamaría «﻿id_dv» y no se encontraría nunca.
  const limpio = texto.replace(/^﻿/, "");
  const lineas = limpio.split(/\r?\n/).filter((l) => l.trim() !== "");
  const cabecera = partirLinea(lineas[0]).map((c) => c.replace(/"/g, "").trim());
  const filas = lineas.slice(1).map((l) => {
    const c = partirLinea(l).map((x) => x.replace(/^"|"$/g, ""));
    const fila: Record<string, string> = {};
    cabecera.forEach((nombre, i) => {
      fila[nombre] = c[i] ?? "";
    });
    return fila;
  });
  return { cabecera, filas };
}
