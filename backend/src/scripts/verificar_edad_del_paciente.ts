// ---------------------------------------------------------------------
// LA EDAD DEL PACIENTE, EN UN SOLO LUGAR — pedido de Miguel del 14/12
// ---------------------------------------------------------------------
//
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_edad_del_paciente.ts
//
// Sin `--transpile-only`.
//
// ---------------------------------------------------------------------
// EL DEFECTO
// ---------------------------------------------------------------------
//
// La ficha de Ares (N.º 2098) mostraba **«0.5 años»**. `edad_anios` es un
// decimal --la edad efectiva derivada de la fecha de nacimiento-- y siete
// pantallas, el PDF de la receta, los documentos clínicos, la
// interpretación de laboratorio y la app del cliente le pegaban la
// palabra «años» cada una por su cuenta.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ LOS CRUCES
// ---------------------------------------------------------------------
//
// Una función que convierte un número en una frase se rompe **en los
// bordes**, no en el medio: 11 meses y 29 días que se vuelven «1 año», un
// animal de 1,99 años que muestra «1 año y 12 meses», un recién nacido
// que muestra «0 semanas». Por eso la tabla de casos es casi toda bordes.
//
// Y se prueba **que nadie más la calcule**: el valor de tener una sola
// función se pierde el día que alguien escriba `${edad} años` en una
// pantalla nueva. La sección 3 recorre el código y falla si aparece.
// ---------------------------------------------------------------------

import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { edadLegible, edadLegibleDe, calcularEdadEfectiva } from "../edadPaciente";

let ok = true;
let total = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  total += 1;
  console.log(
    `[${condicion ? "OK" : "FALLA"}] ${que}${detalle === undefined ? "" : ` ${JSON.stringify(detalle)}`}`
  );
  if (!condicion) ok = false;
}

/** Los años que corresponden a N días, con el mismo divisor del módulo. */
const aniosDe = (dias: number) => dias / 365.25;

function main() {
  // =================================================================
  console.log("\n1. La regla, tramo por tramo");
  // =================================================================
  const casos: Array<[number, string, string]> = [
    // --- menos de 1 mes: SEMANAS ---
    [aniosDe(0), "menos de 1 semana", "recién nacido"],
    [aniosDe(6), "menos de 1 semana", "seis días: no se dice «0 semanas»"],
    [aniosDe(7), "1 semana", "justo una semana, en singular"],
    [aniosDe(21), "3 semanas", "el ejemplo del pedido"],
    [aniosDe(29), "4 semanas", "29 días siguen siendo semanas"],
    // --- de 1 a 11 meses: MESES ---
    [1 / 12, "1 mes", "justo un mes, en singular"],
    [6 / 12, "6 meses", "el ejemplo del pedido"],
    [0.5, "6 meses", "LO QUE MOSTRABA «0.5 años»"],
    [11 / 12, "11 meses", "once meses"],
    [aniosDe(364), "11 meses", "364 días NO son un año todavía"],
    // --- de 1 a 2 años: AÑOS Y MESES ---
    [1, "1 año", "justo un año, sin meses colgando"],
    [1 + 4 / 12, "1 año y 4 meses", "el ejemplo del pedido"],
    [1 + 1 / 12, "1 año y 1 mes", "un mes, en singular"],
    [1.99, "2 años", "NO «1 año y 12 meses»: el redondeo sube el año"],
    // --- 2 años o más: SOLO AÑOS ---
    [2, "2 años", "justo dos años"],
    [2 + 7 / 12, "2 años", "de acá en adelante los meses no se dicen"],
    [5.3, "5 años", "sin decimal"],
    [18.9, "18 años", "un animal viejo"],
  ];
  for (const [valor, esperado, porque] of casos) {
    assert(edadLegible(valor) === esperado, `${porque} -> «${esperado}»`, edadLegible(valor));
  }

  // =================================================================
  console.log("\n2. Lo que no es una edad");
  // =================================================================
  for (const malo of [null, NaN, Infinity, -1, -0.5]) {
    assert(
      edadLegible(malo as number) === null,
      `${JSON.stringify(malo)} no devuelve una frase`,
      edadLegible(malo as number)
    );
  }

  // NUNCA UN DECIMAL, dicho como regla y no caso por caso: se recorren
  // mil edades y ninguna frase puede tener un punto.
  let conPunto = 0;
  for (let d = 0; d <= 7300; d += 7) {
    const frase = edadLegible(aniosDe(d));
    if (frase !== null && /\d\.\d/.test(frase)) conPunto += 1;
  }
  assert(conPunto === 0, "ninguna de las 1 043 edades probadas tiene decimales", conPunto);

  // =================================================================
  console.log("\n3. Desde la fecha de nacimiento, que es como la guarda la base");
  // =================================================================
  //
  // `edadLegibleDe` es el atajo que usan los veinte lugares que tienen la
  // fila del paciente. Tiene que dar lo mismo que encadenar a mano.
  const hace = (dias: number) => {
    const d = new Date();
    d.setDate(d.getDate() - dias);
    return d.toISOString().slice(0, 10);
  };
  for (const dias of [10, 45, 200, 400, 800, 2000]) {
    const porLaFecha = edadLegibleDe(hace(dias), null);
    const aMano = edadLegible(calcularEdadEfectiva(hace(dias), null));
    assert(porLaFecha === aMano, `${dias} días: el atajo da lo mismo que la cadena`, porLaFecha);
  }
  // Y CUANDO NO HAY FECHA se usa `edad_anios`, que es lo que quedó de la
  // migración: 1 480 mascotas de Medicavet no tienen fecha de nacimiento.
  assert(edadLegibleDe(null, 0.5) === "6 meses", "sin fecha, se lee edad_anios", edadLegibleDe(null, 0.5));
  assert(edadLegibleDe(null, null) === null, "sin fecha y sin edad, no hay frase");

  // =================================================================
  console.log("\n4. Nadie más arma la frase");
  // =================================================================
  //
  // ES LO QUE HACE QUE ESTO SIRVA MAÑANA. La regla única no vale nada si
  // la próxima pantalla vuelve a escribir «años» a mano, y eso no lo
  // atrapa ninguna aserción de valores.
  // EL PATRON, Y POR QUE NO TERMINA EN \b.
  //
  // La primera version era `(anos|anios|a\\b)` y marcaba
  // `${Math.round(edadMin / 12)} ano(s)` de `fidelizacion/paquetes.ts`:
  // la enie no es un caracter de palabra para \\b, asi que la «a» de «ano»
  // contaba como palabra suelta. Y ese caso NO es un defecto: `edadMin`
  // es el limite EN MESES de la regla de un paquete, no la edad de una
  // mascota --«pide al menos 2 ano(s)»--, y ahi la frase legible no
  // aplica.
  //
  // Ahora la «a» sola solo cuenta cuando CIERRA el texto (`${edad}a`),
  // que era la forma real del defecto en las dos pantallas de casos.
  const SOSPECHOSO = /\${[^}]*edad[^}]*}\s*(a[\u00f1n]os\b|a["'`,)])/i;
  const PERMITIDOS = new Set(["edadPaciente.ts", "verificar_edad_del_paciente.ts"]);
  const culpables: string[] = [];

  function recorrer(dir: string) {
    for (const nombre of readdirSync(dir)) {
      if (nombre === "node_modules" || nombre === "dist") continue;
      const ruta = join(dir, nombre);
      if (statSync(ruta).isDirectory()) {
        recorrer(ruta);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(nombre) || PERMITIDOS.has(nombre)) continue;
      const texto = readFileSync(ruta, "utf8");
      for (const linea of texto.split("\n")) {
        // Los comentarios cuentan el defecto viejo a propósito: se saltean.
        const limpia = linea.trim();
        if (limpia.startsWith("//") || limpia.startsWith("*")) continue;
        if (SOSPECHOSO.test(linea)) culpables.push(`${ruta}: ${limpia.slice(0, 90)}`);
      }
    }
  }
  recorrer(join(__dirname, "..", "..", "src"));
  // EL FRONTEND, DESDE ADENTRO DEL CONTENEDOR. Está montado en
  // `/app/frontend-src`, no en `../../frontend/src`: desde el contenedor
  // del backend el repo no se ve entero. Si no está --alguien corriendo
  // esto fuera de docker-- se dice, en vez de dar por buena media
  // revisión.
  const DEL_FRONTEND = "/app/frontend-src";
  let revisoElFrontend = false;
  try {
    statSync(DEL_FRONTEND);
    recorrer(DEL_FRONTEND);
    revisoElFrontend = true;
  } catch {
    // ni modo
  }
  assert(
    revisoElFrontend,
    "el código del frontend también se revisó",
    revisoElFrontend ? undefined : `no encontré ${DEL_FRONTEND}`
  );
  assert(
    culpables.length === 0,
    "ninguna pantalla ni módulo arma la edad por su cuenta",
    culpables.length === 0 ? undefined : culpables
  );

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main();
