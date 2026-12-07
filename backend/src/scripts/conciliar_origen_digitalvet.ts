// CONCILIACIÓN — LADO ORIGEN: los archivos de Digital Vet.
//
//   docker cp C:/AI-VET/importaciones backend:/tmp/origen
//   docker compose exec backend npx ts-node \
//     src/scripts/conciliar_origen_digitalvet.ts
//
//   ORIGEN=/tmp/origen   (por omisión)
//
// LOS ARCHIVOS NO ENTRAN AL REPOSITORIO: son datos reales de clientes de
// Medicavet. Viven en `C:\AI-VET\importaciones\` y se copian al
// contenedor para leerlos. Este guion solo imprime CANTIDADES y SUMAS:
// ningún nombre, correo ni teléfono sale por acá.
//
// POR QUÉ UN PARSEADOR DE HTML Y NO UNA BIBLIOTECA DE EXCEL: los `.xls`
// que exporta Digital Vet **no son binarios de Excel**. Son tablas HTML
// con extensión .xls —`<tr>` y `<td>`—, que es lo que un ASP.NET
// escupe cuando dice «exportar a Excel». Los `.xlsx` sí son zips de
// verdad y se leen aparte.
//
// LO QUE ESTE GUION AFIRMA ES LA LÍNEA BASE DE LA CONCILIACIÓN: contra
// estos números se compara lo que quedó en producción
// (`conciliar_destino_medicavet.ts`).

import { readFileSync, readdirSync, existsSync } from "fs";
import { join } from "path";
import { unzipSync, strFromU8 } from "fflate";
// LA MISMA FUNCIÓN QUE USA EL IMPORTADOR, no una copia: si la
// conciliación contara los teléfonos con otra regla que la importación,
// mediría una diferencia que no existe. Fue exactamente lo que pasó
// (ver abajo).
import { normalizarTelefono } from "../migracion/lectores";

const ORIGEN = process.env.ORIGEN ?? "/tmp/origen";

/** Las filas de una «hoja» que en realidad es HTML. */
function filasDeHtml(ruta: string): string[][] {
  const texto = readFileSync(ruta, "utf8");
  const filas: string[][] = [];
  for (const tr of texto.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
    const celdas = [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      m[1]
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .trim()
    );
    if (celdas.length > 0) filas.push(celdas);
  }
  return filas;
}

/**
 * Las filas de un .xlsx de verdad (un zip con XML adentro).
 *
 * DEVUELVE UN MAPA POR LETRA DE COLUMNA, no un arreglo: este export
 * empieza en la columna **B** y deja celdas vacías sin escribir, así que
 * indexar por posición corre las columnas y hace leer el teléfono donde
 * está el nombre. Se descubrió midiendo: el correo daba 25 en vez de
 * 1 303.
 */
function filasDeXlsx(ruta: string): Array<Record<string, string>> {
  const zip = unzipSync(new Uint8Array(readFileSync(ruta)));
  const compartidos: string[] = [];
  const ss = zip["xl/sharedStrings.xml"];
  if (ss) {
    for (const si of strFromU8(ss).match(/<si>[\s\S]*?<\/si>/g) ?? []) {
      compartidos.push(
        [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join("")
      );
    }
  }
  const nombreHoja = Object.keys(zip).find((n) => n.startsWith("xl/worksheets/sheet"));
  if (!nombreHoja) return [];
  const hoja = strFromU8(zip[nombreHoja]);
  const filas: Array<Record<string, string>> = [];
  for (const row of hoja.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const porColumna: Record<string, string> = {};
    for (const c of row.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const [, col, attr, cont] = c;
      const v = cont.match(/<v>([\s\S]*?)<\/v>/);
      if (v && attr.includes('t="s"')) {
        porColumna[col] = compartidos[Number(v[1])] ?? "";
      } else if (v) {
        porColumna[col] = v[1];
      } else {
        porColumna[col] = cont.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
      }
    }
    filas.push(porColumna);
  }
  return filas;
}

function numero(x: string | undefined): number {
  const n = Number((x ?? "0").replace(/,/g, "").replace(/\u00a0/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function archivos(carpeta: string, extension: string): string[] {
  const d = join(ORIGEN, carpeta);
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .filter((f) => f.toLowerCase().endsWith(extension))
    .sort()
    .map((f) => join(d, f));
}

function main() {
  if (!existsSync(ORIGEN)) {
    console.error(
      `No encontré ${ORIGEN}. Hay que copiar los archivos de Digital Vet al contenedor:\n` +
        `  docker cp C:/AI-VET/importaciones <contenedor>:/tmp/origen`
    );
    process.exit(1);
  }

  const salida: Record<string, unknown> = {};

  // --- CLIENTES ------------------------------------------------------
  //
  // LA FUENTE ES EL .xlsx Y NO EL .xls: `Clientes.xls` trae solo las 463
  // filas de «VEL ALFA S.A HISTORICO», y `Clientes.xlsx` trae las 2 942
  // de toda la clínica. Confundirlos hace que el destino parezca tener
  // 2 477 clientes inventados.
  const rutaClientes = join(ORIGEN, "Clientes.xlsx");
  if (existsSync(rutaClientes)) {
    const filas = filasDeXlsx(rutaClientes);
    // EL EXPORT ESTÁ PAGINADO y repite su cabecera cada tantas filas:
    // las que tienen «Id» en la primera columna no son clientes.
    // B=Id, C=No. Expediente, D=Identificación, E=Nombre, F=Tel Dom.,
    // G=Tel Cel., H=Email, I=Tipo Cliente, J=Tipo Referencia.
    const datos = filas.filter((f) => f.B && f.B !== "Id" && f.B !== "Tipo");
    const identificaciones = new Map<string, number>();
    let conEmail = 0;
    let conTelefono = 0;
    let celdasQueNoEranTelefono = 0;
    let conCeldaDeTelefonoNoVacia = 0;
    for (const f of datos) {
      const ident = (f.D ?? "").trim();
      if (ident) identificaciones.set(ident, (identificaciones.get(ident) ?? 0) + 1);
      if ((f.H ?? "").includes("@")) conEmail++;

      // «CON TELÉFONO» ES «CON UN TELÉFONO QUE SE PUEDE USAR», no «con
      // la celda llena».
      //
      // DEFECTO DE ESTE GUION, corregido el 5 de diciembre: contaba
      // `f.F.trim() || f.G.trim()`, o sea celdas no vacías, y afirmó que
      // el origen traía 2 942 teléfonos cuando los normalizables son
      // 1 273. De ahí salió el «hallazgo 5: se perdieron 1 518
      // teléfonos», que no existía: 1 566 de esas celdas traen valores
      // de uno a cinco dígitos —505 de ellas, literalmente «20»— y la
      // importación hizo bien en descartarlas.
      const dom = normalizarTelefono(f.F ?? "");
      const cel = normalizarTelefono(f.G ?? "");
      if ((f.F ?? "").trim() || (f.G ?? "").trim()) conCeldaDeTelefonoNoVacia++;
      if (dom.e164 || cel.e164) conTelefono++;
      if (dom.noEraUnTelefono) celdasQueNoEranTelefono++;
      if (cel.noEraUnTelefono) celdasQueNoEranTelefono++;
    }
    const repetidas = [...identificaciones.values()].filter((n) => n > 1);
    salida.clientes = {
      filas: filas.length,
      clientes: datos.length,
      cabecerasRepetidas: filas.length - datos.length,
      conIdentificacion: [...identificaciones.values()].reduce((a, b) => a + b, 0),
      identificacionesDistintas: identificaciones.size,
      identificacionesRepetidas: repetidas.length,
      filasConIdentificacionRepetida: repetidas.reduce((a, b) => a + b, 0),
      conEmail,
      conTelefono,
      conCeldaDeTelefonoNoVacia,
      celdasQueNoEranTelefono,
    };
  }

  // --- PACIENTES -----------------------------------------------------
  const rutaPacientes = join(ORIGEN, "pacientes.xls");
  if (existsSync(rutaPacientes)) {
    const filas = filasDeHtml(rutaPacientes).slice(1);
    const porEspecie: Record<string, number> = {};
    let conNacimiento = 0;
    const expedientes = new Set<string>();
    for (const f of filas) {
      porEspecie[f[3] ?? "?"] = (porEspecie[f[3] ?? "?"] ?? 0) + 1;
      if (/^\d\d\/\d\d\/\d{4}$/.test(f[5] ?? "")) conNacimiento++;
      if ((f[0] ?? "").trim()) expedientes.add(f[0].trim());
    }
    salida.pacientes = {
      filas: filas.length,
      porEspecie,
      conNacimiento,
      expedientesDistintos: expedientes.size,
    };
  }

  // --- CONSULTAS -----------------------------------------------------
  const expedientesDeConsultas = new Set<string>();
  const consultasPorAnio: Record<string, number> = {};
  let conLaboratorio = 0;
  for (const ruta of archivos("digitalvet-expedientes", ".xls")) {
    const filas = filasDeHtml(ruta).slice(1);
    const anio = ruta.match(/(\d{4})/)?.[1] ?? "?";
    consultasPorAnio[anio] = filas.length;
    for (const f of filas) {
      if ((f[3] ?? "").trim()) expedientesDeConsultas.add(f[3].trim());
      if ((f[10] ?? "").trim()) conLaboratorio++;
    }
  }
  salida.consultas = {
    porAnio: consultasPorAnio,
    total: Object.values(consultasPorAnio).reduce((a, b) => a + b, 0),
    expedientesDistintos: expedientesDeConsultas.size,
    conExamenesDeLaboratorio: conLaboratorio,
  };

  // Las mascotas de las que hablan las consultas y que NO están en el
  // archivo de pacientes: el origen no trae su especie, su raza ni su
  // sexo, y por eso en Vetline aparecen sin esos datos.
  const expedientesDePacientes = new Set<string>(
    existsSync(rutaPacientes)
      ? filasDeHtml(rutaPacientes)
          .slice(1)
          .map((f) => (f[0] ?? "").trim())
          .filter(Boolean)
      : []
  );
  salida.expedientesSoloEnConsultas = [...expedientesDeConsultas].filter(
    (e) => !expedientesDePacientes.has(e)
  ).length;

  // --- VENTAS --------------------------------------------------------
  //
  // EL SUBTOTAL DE UNA LÍNEA ES `montocobrado × cantidad`, y
  // `montocobrado` es UNITARIO: se comprobó con las filas de cantidad
  // mayor que uno (12 123,89 × 2 + IVA 3 152,21 = 27 400, que es
  // `montototal`).
  const ventasPorAnio: Record<
    string,
    { lineas: number; sinDescuento: number; descuento: number; conIva: number }
  > = {};
  const documentos = new Set<string>();
  const documentosSinAnio = new Set<string>();
  const numerosDeFactura = new Set<string>();
  const vistas = new Map<string, number>();
  let repetidasExactas = 0;
  for (const ruta of archivos("digitalvet-ventas", ".xls")) {
    for (const f of filasDeHtml(ruta).slice(1)) {
      if (f.length < 17) continue;
      const fecha = f[2] ?? "";
      if (!/^\d\d\/\d\d\/\d{4}$/.test(fecha)) continue;
      const anio = fecha.slice(6, 10);
      const cantidad = numero(f[8]) || 1;
      const base = numero(f[11]) * cantidad;
      const acum = (ventasPorAnio[anio] ??= {
        lineas: 0,
        sinDescuento: 0,
        descuento: 0,
        conIva: 0,
      });
      acum.lineas++;
      acum.sinDescuento += base;
      acum.descuento += numero(f[13]);
      acum.conIva += numero(f[15]);
      documentos.add(`${f[0]}|${f[1]}|${anio}`);
      documentosSinAnio.add(`${f[0]}|${f[1]}`);
      numerosDeFactura.add(f[1]);
      const clave = `${f[0]}|${f[1]}|${f[7]}|${f[8]}|${f[11]}`;
      vistas.set(clave, (vistas.get(clave) ?? 0) + 1);
      if (vistas.get(clave) === 2) repetidasExactas++;
    }
  }
  salida.ventas = {
    porAnio: Object.fromEntries(
      Object.entries(ventasPorAnio)
        .sort()
        .map(([a, v]) => [
          a,
          {
            lineas: v.lineas,
            sinDescuento: Number(v.sinDescuento.toFixed(2)),
            descuento: Number(v.descuento.toFixed(2)),
            conIva: Number(v.conIva.toFixed(2)),
          },
        ])
    ),
    lineas: Object.values(ventasPorAnio).reduce((a, v) => a + v.lineas, 0),
    documentosPorTipoNumeroYAnio: documentos.size,
    documentosPorTipoYNumero: documentosSinAnio.size,
    numerosDeFacturaDistintos: numerosDeFactura.size,
    filasExactamenteRepetidas: repetidasExactas,
  };

  // --- VACUNAS Y DESPARASITACIONES -----------------------------------
  //
  // DIGITAL VET NO TIENE UN REGISTRO DE VACUNAS. Lo que hay son LÍNEAS
  // DE VENTA cuyo artículo las nombra, y texto libre dentro de las
  // consultas. Es de ahí de donde salieron los preventivos importados, y
  // es contra esto —y no contra un registro— que se puede conciliar.
  const vacunas: Record<string, number> = {};
  const desparasitaciones: Record<string, number> = {};
  for (const ruta of archivos("digitalvet-ventas", ".xls")) {
    for (const f of filasDeHtml(ruta).slice(1)) {
      if (f.length < 9) continue;
      const fecha = f[2] ?? "";
      if (!/^\d\d\/\d\d\/\d{4}$/.test(fecha)) continue;
      const anio = fecha.slice(6, 10);
      const item = (f[7] ?? "").toUpperCase();
      if (item.includes("VACUN")) vacunas[anio] = (vacunas[anio] ?? 0) + 1;
      if (item.includes("DESPARASIT")) {
        desparasitaciones[anio] = (desparasitaciones[anio] ?? 0) + 1;
      }
    }
  }
  salida.preventivosEnLineasDeVenta = {
    vacunasPorAnio: vacunas,
    vacunas: Object.values(vacunas).reduce((a, b) => a + b, 0),
    desparasitacionesPorAnio: desparasitaciones,
    desparasitaciones: Object.values(desparasitaciones).reduce((a, b) => a + b, 0),
  };

  console.log(JSON.stringify(salida, null, 2));
}

main();
