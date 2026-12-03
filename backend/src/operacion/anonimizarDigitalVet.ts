import fs from "fs";
import path from "path";
import { FilaLeida, leerPlanilla, normalizarNombre } from "../migracion/lectores";
import {
  Coincidencia,
  aTablaHtml,
  anonimizarTexto,
  buscarFugas,
  correoFicticio,
  cuadrarMontos,
  direccionFicticia,
  identificacionFicticia,
  nombreFicticio,
  normalizarParaComparar,
  prepararReemplazador,
  telefonoFicticio,
} from "../migracion/anonimizar";

// ---------------------------------------------------------------------
// EL GUION DE ANONIMIZACIÓN — prompt 21c.
//
//   docker compose run --rm --no-deps \
//     -v "C:/AI-VET/importaciones:/origen:ro" \
//     -v "C:/AI-VET/importaciones/demo:/destino" \
//     backend npx ts-node src/operacion/anonimizarDigitalVet.ts \
//       --origen /origen --destino /destino --factor-montos 1.15
//
// ---------------------------------------------------------------------
// LO QUE ESTE GUION NO HACE, Y ES LO MÁS IMPORTANTE
// ---------------------------------------------------------------------
//
// · **No escribe la tabla de correspondencias en ningún lado.** Vive en
//   memoria mientras corre y se va con el proceso. Lo que la hace
//   consistente entre archivos no es una tabla guardada: es que cada
//   valor ficticio se DERIVA del original con una semilla.
// · **No deja los archivos si la verificación falla.** Unos archivos
//   «casi» anonimizados son peores que ninguno: alguien los va a usar
//   creyendo que están limpios.
// · **No imprime un solo dato personal**, ni siquiera al reportar una
//   fuga. El informe de una fuga no puede ser otra fuga.
// ---------------------------------------------------------------------

function argumento(nombre: string, porOmision = ""): string {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return porOmision;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : porOmision;
}

function col(fila: FilaLeida, ...nombres: string[]): string | null {
  for (const n of nombres) {
    const clave = Object.keys(fila).find((k) => k.toLowerCase().trim() === n.toLowerCase());
    if (clave) return clave;
  }
  return null;
}

function numero(crudo: string): number {
  const limpio = (crudo ?? "").replace(/[^\d,.-]/g, "").replace(/,/g, "");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : 0;
}

function desplazarFecha(crudo: string, meses: number): string {
  if (meses === 0) return crudo;
  // Las fechas vienen en dd/mm/aaaa o como número de serie de Excel.
  const m = (crudo ?? "").match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) {
    const d = new Date(Date.UTC(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[2]) - 1, Number(m[1])));
    d.setUTCMonth(d.getUTCMonth() + meses);
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  }
  if (/^\d{5}$/.test(crudo)) return String(Number(crudo) + Math.round(meses * 30.44));
  return crudo;
}

/**
 * Si una columna puede contener un dato personal.
 *
 * Lo que NO está acá se copia tal cual: los identificadores internos
 * (`Id`, `No. expediente`, `No. documento`, `Código`), las cantidades,
 * las fechas, la especie, la raza y todo lo clínico.
 */
function columnaConDatoPersonal(nombre: string): boolean {
  return /nombre|cliente|due|identificaci|cedula|cédula|tel|email|correo|direcci|usuario|compa/i.test(
    nombre
  );
}

interface Archivo {
  nombre: string;
  hoja: string;
  filas: FilaLeida[];
  encabezados: string[];
}

async function main(): Promise<void> {
  const origen = argumento("origen");
  const destino = argumento("destino");
  const factor = Number(argumento("factor-montos", "1.15")) || 1.15;
  const meses = Number(argumento("desplazar-meses", "0")) || 0;
  const semilla = argumento("semilla", "demo-vetline");
  const nombreClinica = argumento("clinica", "Clínica Demo Vetline");

  if (!origen || !destino) {
    console.error(
      "Faltan argumentos. Uso:\n" +
        "  npx ts-node src/operacion/anonimizarDigitalVet.ts --origen <ruta> --destino <ruta> " +
        "[--factor-montos 1.15] [--desplazar-meses 0] [--semilla demo-vetline]"
    );
    process.exit(2);
  }
  if (path.resolve(origen) === path.resolve(destino)) {
    console.error("El destino NO puede ser la misma carpeta que el origen: pisaría los datos reales.");
    process.exit(2);
  }
  if (!fs.existsSync(origen)) {
    console.error(`No existe la carpeta de origen ${origen}.`);
    process.exit(2);
  }
  fs.mkdirSync(destino, { recursive: true });

  console.log(`Origen:  ${origen}`);
  console.log(`Destino: ${destino}`);
  console.log(`Factor de montos: ${factor} · Desplazamiento: ${meses} mes(es)`);
  console.log("");

  // -------------------------------------------------------------------
  // 1. Leer todo
  // -------------------------------------------------------------------
  const candidatos: Array<{ nombre: string; hoja: string }> = [
    { nombre: "Clientes.xlsx", hoja: "Sheet1" },
    { nombre: "Clientes.xls", hoja: "Sheet1" },
    { nombre: "pacientes.xls", hoja: "Sheet1" },
    { nombre: "ventasxservicio.xls", hoja: "Sheet1" },
    { nombre: "expedientes-medicavet-digitalvet.xlsx", hoja: "Consultas" },
    { nombre: "ventas-medicavet-digitalvet.xlsx", hoja: "Detalle" },
  ];

  const archivos: Archivo[] = [];
  for (const c of candidatos) {
    const ruta = path.join(origen, c.nombre);
    if (!fs.existsSync(ruta)) continue;
    const filas = leerPlanilla(ruta, c.hoja, c.nombre);
    archivos.push({
      nombre: c.nombre,
      hoja: c.hoja,
      filas,
      encabezados: filas.length > 0 ? Object.keys(filas[0]) : [],
    });
    console.log(`  leído ${c.nombre}: ${filas.length} filas`);
  }
  if (archivos.length === 0) {
    console.error("No había ningún archivo conocido en el origen.");
    process.exit(2);
  }

  // -------------------------------------------------------------------
  // 2. El diccionario de lo sensible, EN MEMORIA Y NADA MÁS
  // -------------------------------------------------------------------
  //
  // Se arma recorriendo todos los archivos antes de escribir ninguno:
  // el texto libre de una consulta puede nombrar a un cliente que
  // aparece en otro archivo, y reemplazar archivo por archivo lo
  // dejaría pasar.
  const reemplazos = new Map<string, string>(); // original -> ficticio
  const clases = new Map<string, string>(); // original -> qué clase de dato es
  let contadorCorreos = 0;

  // LO QUE NO ES UN DATO, NO SE REGISTRA. Las columnas vienen sucias:
  // un correo que dice «NO REGISTRA», un nombre que dice «CONTADO».
  // Registrarlos como datos sensibles los convierte en reemplazos
  // absurdos y, peor, en falsos positivos de la verificación final que
  // tapan los de verdad.
  const BASURA = /^(nd|n\/d|no registra|no aplica|na|n\/a|contado|cliente|sin nombre|-+|\.)$/i;

  // TODOS LOS NOMBRES Y TODAS LAS CÉDULAS REALES, en su forma de
  // comparación, ANTES de generar el primer ficticio. Es lo que
  // permite que ningún valor inventado caiga sobre uno real.
  const nombresReales = new Set<string>();
  const cedulasReales = new Set<string>();
  for (const a of archivos) {
    const cN = col(a.filas[0] ?? {}, "Nombre", "nombrecompleto", "Cliente", "nombre dueño", "Usuario");
    const cI = col(a.filas[0] ?? {}, "Identificación", "Identificacion");
    for (const f of a.filas) {
      if (cN && f[cN]) nombresReales.add(normalizarParaComparar(f[cN]));
      if (cI && f[cI]) cedulasReales.add(f[cI].replace(/\D/g, ""));
    }
  }

  const registrar = (valor: string | null | undefined, clase: string, ficticio: () => string) => {
    const v = (valor ?? "").trim();
    if (v === "" || v.length < 4 || BASURA.test(v) || reemplazos.has(v)) return;
    reemplazos.set(v, ficticio());
    clases.set(v, clase);
  };

  for (const a of archivos) {
    const cNombre = col(a.filas[0] ?? {}, "Nombre", "nombrecompleto", "Cliente", "nombre dueño");
    const cIdent = col(a.filas[0] ?? {}, "Identificación", "Identificacion");
    const cTelCel = col(a.filas[0] ?? {}, "Tel Cel.", "telcel");
    const cTelDom = col(a.filas[0] ?? {}, "Tel Dom.", "teldom");
    const cEmail = col(a.filas[0] ?? {}, "Email", "Correo");
    const cUsuario = col(a.filas[0] ?? {}, "Usuario");

    for (const f of a.filas) {
      if (cNombre) registrar(f[cNombre], "nombre", () => nombreFicticio(semilla, f[cNombre] ?? "", nombresReales));
      if (cIdent)
        registrar(f[cIdent], "identificación", () => identificacionFicticia(semilla, f[cIdent] ?? "", cedulasReales));
      if (cTelCel) registrar(f[cTelCel], "teléfono", () => telefonoFicticio(semilla, f[cTelCel] ?? ""));
      if (cTelDom) registrar(f[cTelDom], "teléfono", () => telefonoFicticio(semilla, f[cTelDom] ?? ""));
      if (cEmail) registrar(f[cEmail], "correo", () => correoFicticio(++contadorCorreos));
      if (cUsuario) registrar(f[cUsuario], "personal", () => nombreFicticio(semilla, f[cUsuario] ?? "", nombresReales));
    }
  }

  // Los apellidos sueltos, que es como aparecen en las notas: «la
  // señora Rodríguez trajo a Toby». Se derivan del nombre completo ya
  // mapeado para que el reemplazo sea coherente.
  for (const [original, ficticio] of [...reemplazos.entries()]) {
    if (clases.get(original) !== "nombre") continue;
    const partes = original.split(/\s+/).filter((p) => p.length >= 5);
    const partesFicticias = ficticio.split(/\s+/);
    partes.forEach((p, i) => {
      if (!reemplazos.has(p)) {
        // SE REEMPLAZA pero NO se registra como dato a verificar: un
        // apellido suelto no identifica a nadie, y buscarlo en la
        // salida da ciento diez mil falsos positivos porque los
        // apellidos ficticios salen de la misma lista de apellidos
        // costarricenses comunes.
        reemplazos.set(p, partesFicticias[Math.min(i, partesFicticias.length - 1)]);
      }
    });
  }

  console.log(`\n  ${reemplazos.size} valores distintos a reemplazar.`);

  // UNA SOLA VEZ para todos los archivos: compilar la alternancia por
  // cada celda de texto era lo que hacía que el guion no terminara.
  const reemplazador = prepararReemplazador(reemplazos);

  // El mismo diccionario, indexado por la forma normalizada del valor:
  // sin tildes, en minúscula y con un solo espacio. Es lo que hace que
  // «MARIA JOSE RODRIGUEZ» y «María José  Rodríguez» sean el mismo
  // cliente.
  const porNormalizado = new Map<string, string>();
  for (const [original, ficticio] of reemplazos) {
    const n = normalizarNombre(original);
    if (n.length >= 5 && !porNormalizado.has(n)) porNormalizado.set(n, ficticio);
  }

  // -------------------------------------------------------------------
  // 3. Transformar
  // -------------------------------------------------------------------
  const salida: Array<{ archivo: string; filas: FilaLeida[] }> = [];

  for (const a of archivos) {
    const nuevas: FilaLeida[] = [];
    const cFecha = col(a.filas[0] ?? {}, "Fecha", "Fecha Ingreso", "Fecha Nacimiento");
    const cProvincia = col(a.filas[0] ?? {}, "Provincia");
    const cCanton = col(a.filas[0] ?? {}, "Cantón", "Canton");
    const cDireccion = col(a.filas[0] ?? {}, "Dirección", "Direccion");
    const cCantidad = col(a.filas[0] ?? {}, "Cantidad");
    const cPrecio = col(a.filas[0] ?? {}, "Precio unitario", "montounitario");
    const cDescU = col(a.filas[0] ?? {}, "Descuento unitario", "descuentounitario");
    const cDescL = col(a.filas[0] ?? {}, "Descuento línea", "descuentolinea");
    const cNeta = col(a.filas[0] ?? {}, "Venta neta (sin IVA)", "Sub Total");
    const cIva = col(a.filas[0] ?? {}, "IVA", "iv");
    const cTotal = col(a.filas[0] ?? {}, "Total con IVA", "montototal", "Total");
    const cCobrado = col(a.filas[0] ?? {}, "Monto cobrado", "montocobrado");
    const cCompania = col(a.filas[0] ?? {}, "Compañía");

    // Las columnas que son TEXTO CLÍNICO: no se tocan salvo por los
    // datos personales que mencionen.
    const columnasDeTexto = a.encabezados.filter((h) =>
      /motivo|detalle|anamnesis|diagn|plan|recomend|seguimiento|notas|patolog|examen|observ/i.test(h)
    );

    for (const f of a.filas) {
      const nueva: FilaLeida = { ...f };

      // a) Los valores conocidos, SOLO EN LAS COLUMNAS QUE LES TOCAN.
      //
      // POR SU FORMA NORMALIZADA, no por el texto exacto. El mismo
      // cliente aparece como «MARIA JOSE RODRIGUEZ» en el archivo de
      // clientes y como «Maria Jose  Rodriguez» en el de ventas, con
      // otra capitalización y dos espacios. Comparando el texto exacto,
      // el segundo no se reemplazaba —y la verificación final lo
      // encontró: ochenta mil nombres reales quedaban en la columna
      // Cliente del archivo de ventas—.
      //
      // REEMPLAZAR EN TODAS LAS COLUMNAS ERA UN ERROR. Una ficha tiene
      // la identificación «1383», y ese mismo texto es el `Id` de otro
      // cliente y el `No. expediente` de una mascota: la primera
      // corrida sobre los datos reales dejó ids de cliente de ocho
      // cifras y expedientes de setenta millones.
      //
      // Los identificadores internos NO son datos personales y no se
      // tocan: son lo que mantiene unidas las relaciones entre los
      // archivos, que es todo el valor de la demostración.
      for (const [h, v] of Object.entries(f)) {
        if (!v) continue;
        if (!columnaConDatoPersonal(h)) continue;
        const directo = reemplazos.get(v.trim());
        if (directo !== undefined) {
          nueva[h] = directo;
          continue;
        }
        const porForma = porNormalizado.get(normalizarNombre(v));
        if (porForma !== undefined) nueva[h] = porForma;
      }

      // b) El texto libre.
      for (const h of columnasDeTexto) {
        if (nueva[h]) nueva[h] = anonimizarTexto(nueva[h], reemplazador, semilla);
      }

      // b2) UNA COLUMNA DE TELÉFONO CONTIENE UN TELÉFONO O NADA.
      //
      // En los datos reales hay una ficha con un NOMBRE escrito en el
      // teléfono del trabajo. Es basura de carga, y además es un dato
      // personal que ninguna regla de teléfonos iba a tocar: el
      // generador no produce nada para algo sin dígitos, así que el
      // nombre pasaba entero a la salida. La verificación final lo
      // encontró —uno entre medio millón de celdas— y tenía razón.
      //
      // La demo no pierde nada: un teléfono que no es un teléfono no
      // sirve para nada.
      for (const h of a.encabezados) {
        if (!/^tel|tel\.|telefono|teléfono/i.test(h)) continue;
        const v = (nueva[h] ?? "").trim();
        if (v !== "" && !/^\+?[\d\s()-]{8,}$/.test(v)) nueva[h] = "";
      }

      // c) La dirección.
      if (cDireccion) {
        nueva[cDireccion] = direccionFicticia(
          cProvincia ? f[cProvincia] ?? "" : "",
          cCanton ? f[cCanton] ?? "" : ""
        );
      }

      // d) El nombre de la clínica.
      if (cCompania && nueva[cCompania]) nueva[cCompania] = nombreClinica;

      // e) Las fechas.
      if (meses !== 0) {
        for (const h of a.encabezados) {
          if (/fecha/i.test(h) && nueva[h]) nueva[h] = desplazarFecha(nueva[h], meses);
        }
      }

      // f) Los montos, recalculados para que la línea siga cuadrando.
      if (cPrecio && cCantidad) {
        const cantidad = numero(f[cCantidad]) || 1;
        const precioOriginal = numero(f[cPrecio]);
        const descOriginal = cDescU ? numero(f[cDescU]) : 0;
        const netaOriginal = cNeta ? numero(f[cNeta]) : (precioOriginal - descOriginal) * cantidad;
        const ivaOriginal = cIva ? numero(f[cIva]) : 0;
        const tasa = netaOriginal > 0 ? ivaOriginal / netaOriginal : 0;

        const m = cuadrarMontos(
          { cantidad, precioUnitario: precioOriginal, descuentoUnitario: descOriginal, tasaIva: tasa },
          factor
        );
        nueva[cPrecio] = String(m.precioUnitario);
        if (cDescU) nueva[cDescU] = String(m.descuentoUnitario);
        if (cDescL) nueva[cDescL] = String(m.descuentoLinea);
        if (cNeta) nueva[cNeta] = String(m.ventaNeta);
        if (cIva) nueva[cIva] = String(m.iva);
        if (cTotal) nueva[cTotal] = String(m.total);
        if (cCobrado) nueva[cCobrado] = String(m.total);
      }

      nuevas.push(nueva);
    }

    salida.push({ archivo: a.nombre, filas: nuevas });
    console.log(`  transformado ${a.nombre}: ${nuevas.length} filas`);
  }

  // -------------------------------------------------------------------
  // 4. LA VERIFICACIÓN, antes de escribir un solo archivo
  // -------------------------------------------------------------------
  console.log("\n== Verificación: buscando datos del origen en la salida ==");
  // LOS VALORES QUE ESTE GUION ESCRIBIÓ no son una fuga aunque
  // coincidan con un nombre real: el espacio de nombres verosímiles es
  // el mismo para los reales y los inventados.
  const generados = new Set<string>();
  for (const v of reemplazos.values()) generados.add(v.trim().toLowerCase());

  const fugas: Coincidencia[] = buscarFugas(salida, clases, generados);

  if (fugas.length > 0) {
    console.error("");
    console.error("SE ENCONTRARON DATOS DEL ORIGEN EN LA SALIDA. No se escribió ningún archivo.");
    console.error("");
    for (const f of fugas) {
      console.error(`  · ${f.archivo} › columna «${f.columna}» › ${f.clase} · ${f.veces} vez(ces)`);
    }
    console.error("");
    console.error("No se muestra el dato a propósito: el informe de una fuga no puede ser otra fuga.");
    process.exit(1);
  }
  console.log("  Ninguna coincidencia. Los archivos se pueden escribir.");

  // -------------------------------------------------------------------
  // 5. Escribir
  // -------------------------------------------------------------------
  console.log("");
  for (const a of archivos) {
    const nuevas = salida.find((s) => s.archivo === a.nombre)?.filas ?? [];
    const ruta = path.join(destino, a.nombre);
    fs.writeFileSync(ruta, aTablaHtml(a.encabezados, nuevas), "utf8");
    console.log(`  escrito ${ruta} (${nuevas.length} filas)`);
  }

  console.log("");
  console.log("LISTO. Ahora se cargan con los guiones del 21 y el 21b:");
  console.log(`  --carpeta ${destino} --tenant <id de la clínica de demostración>`);
  console.log("");
  console.log("La tabla de correspondencias se va con este proceso: no quedó en ningún archivo.");
}

void main();
