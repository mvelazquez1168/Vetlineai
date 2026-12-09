import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// UNA BÚSQUEDA QUE FALLA NO PUEDE VERSE COMO «NO HAY NADA»
//   node scripts/verificar_busqueda_no_se_traga_el_error.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// QUÉ DEFECTO IMPIDE
// ---------------------------------------------------------------------
//
// Medido en producción el 9 de diciembre: en Medicavet, escribir
// «michael» en Caja → Encargos → Nuevo encargo no devolvía nada, aunque
// hay ocho clientes que se llaman así. La búsqueda del servidor estaba
// bien —probada directamente, 8 resultados—; lo que fallaba era el
// permiso: el endpoint vivía detrás del módulo de facturación, que está
// apagado hasta que Hacienda arranque en enero, y devolvía 403.
//
// El 403 no se veía porque las cinco pantallas que pedían un cliente
// terminaban su promesa así:
//
//     .catch(() => setClientes([]))
//
// Esa línea convierte **cualquier** falla —permiso, red, 500, token
// vencido— en «no hay nadie con ese nombre». El defecto vivió semanas
// porque desde la pantalla no se podía distinguir de un dato ausente, y
// quien lo usaba concluía que el cliente no estaba en el sistema.
//
// La regla: el `catch` de una búsqueda puede vaciar la lista, pero
// también tiene que **guardar el error en algún lado**. Si el cuerpo del
// catch solo vacía, es este defecto otra vez.
//
// ---------------------------------------------------------------------
// QUÉ SE PERMITE
// ---------------------------------------------------------------------
//
//   · `useBuscarClientes`, que ya devuelve `error`.
//   · Un catch que llame a `setError`, `setErrorX`, `toast`, `avisar`,
//     `console.error` o cualquier cosa además de vaciar.
//   · Cargas que NO son búsquedas (listas fijas, catálogos del arranque):
//     el verificador solo mira las llamadas cuyo nombre empieza con
//     `buscar`.
// ---------------------------------------------------------------------

const RAIZ = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

const problemas = [];

for (const ruta of archivos(RAIZ)) {
  const texto = readFileSync(ruta, "utf8");
  // El hook compartido ES la solución: no se audita a sí mismo.
  if (ruta.endsWith("useBuscarClientes.ts")) continue;

  // Una llamada `.buscarAlgo(...)` seguida, dentro de las 6 líneas
  // siguientes, de un `.catch` cuyo cuerpo solo vacía una lista.
  const lineas = texto.split("\n");
  for (let i = 0; i < lineas.length; i++) {
    if (!/\.\s*buscar[A-Z]\w*\(/.test(lineas[i])) continue;
    // LA VENTANA NO PUEDE SER UN NÚMERO FIJO DE LÍNEAS. Un `.then` que
    // filtra y mapea ocupa doce, y el `.catch` quedaba fuera: el
    // verificador acusaba a un archivo que sí lo tenía.
    //
    // Se lee la CADENA DE PROMESAS completa: sus líneas de continuación
    // están todas indentadas igual o más que el `.buscarAlgo(`, así que
    // la cadena termina en la primera línea con menos sangría.
    const sangria = lineas[i].search(/\S/);
    let hasta = i + 1;
    while (hasta < lineas.length) {
      const l = lineas[hasta];
      if (l.trim() !== "" && l.search(/\S/) < sangria) break;
      hasta++;
    }
    const ventana = lineas.slice(i, hasta).join("\n");

    // Forma 1: `.catch(() => setX([]))`.
    // Forma 2: `.catch(() => vivo && setX([]))` — la misma con la
    //   variable de cancelación en medio.
    const traga = ventana.match(
      /\.catch\(\s*\(\s*\)\s*=>\s*(?:\w+\s*&&\s*)?set\w+\(\s*\[\s*\]\s*\)\s*\)/
    );
    if (traga) {
      problemas.push({ ruta, n: i + 1, linea: lineas[i].trim(), catch: traga[0] });
      continue;
    }

    // Forma 3: NINGÚN `.catch`. Es peor que tragárselo: la promesa queda
    //   rechazada sin atender, la lista vacía, y en la consola aparece un
    //   «Unhandled rejection» que nadie mira. Pasaba en la lista de
    //   espera, el modal de cita nueva y el asistente de «Nuevo caso».
    if (!/\.catch\(/.test(ventana)) {
      problemas.push({
        ruta,
        n: i + 1,
        linea: lineas[i].trim(),
        catch: "sin ningún .catch",
      });
    }
  }
}

if (problemas.length > 0) {
  console.error("\nBÚSQUEDAS QUE SE TRAGAN EL ERROR:\n");
  for (const p of problemas) {
    console.error(`   ${p.ruta.replace(RAIZ, "src")}:${p.n}`);
    console.error(`      ${p.linea.slice(0, 100)}`);
    console.error(`      ${p.catch}`);
  }
  console.error(
    "\nUn `catch` que solo vacía la lista convierte un 403, un 500 o una\n" +
      "red caída en «no hay nadie con ese nombre». Guarde el error y\n" +
      "muéstrelo: para clientes ya está `useBuscarClientes`, que lo\n" +
      "devuelve hecho.\n"
  );
  process.exit(1);
}

console.log("búsquedas: ninguna se traga el error");
