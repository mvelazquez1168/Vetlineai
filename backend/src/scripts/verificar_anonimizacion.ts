// Verificador: ANONIMIZACIÓN DE LAS EXPORTACIONES — prompt 21c.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_anonimizacion.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// LA ÚNICA PRUEBA QUE IMPORTA ES LA ÚLTIMA
// ---------------------------------------------------------------------
//
// Todo lo que se prueba acá —que el mapeo sea consistente, que las
// cédulas tengan el largo correcto, que los montos cuadren— es cómo se
// intentó anonimizar. Lo que decide si salió es la verificación final:
// buscar los datos del origen en la salida.
//
// Y esa verificación se prueba INYECTANDO un dato real a propósito,
// para ver que falla. Una guarda que nunca se vio fallar es una guarda
// que no se sabe si funciona.
import {
  aTablaHtml,
  anonimizarTexto,
  buscarFugas,
  correoFicticio,
  cuadrarMontos,
  direccionFicticia,
  identificacionFicticia,
  nombreFicticio,
  telefonoFicticio,
} from "../migracion/anonimizar";
import { FilaLeida, normalizarIdentificacion, normalizarTelefono } from "../migracion/lectores";

const SEMILLA = "prueba-21c";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

function main(): void {
  // ===================================================================
  console.log("\n=== 1. El mapeo es consistente ===");
  // ===================================================================
  const a1 = nombreFicticio(SEMILLA, "María José Rodríguez");
  const a2 = nombreFicticio(SEMILLA, "María José Rodríguez");
  assert(a1 === a2, "el mismo nombre da siempre el mismo ficticio", a1);
  assert(
    nombreFicticio(SEMILLA, "Juan Pérez") !== a1,
    "y dos nombres distintos dan ficticios distintos"
  );
  assert(
    nombreFicticio("otra-semilla", "María José Rodríguez") !== a1,
    "con otra semilla, otro resultado: dos corridas distintas no se pueden cruzar"
  );
  assert(
    !a1.toLowerCase().includes("rodr") && !a1.toLowerCase().includes("mar"),
    "y el ficticio no conserva nada del original",
    a1
  );

  // ===================================================================
  console.log("\n=== 2. Las identificaciones siguen siendo válidas ===");
  // ===================================================================
  for (const [original, queEs] of [
    ["108880999", "cédula física (9)"],
    ["3101123456", "cédula jurídica (10)"],
    ["155812345678", "DIMEX (12)"],
  ] as const) {
    const ficticia = identificacionFicticia(SEMILLA, original);
    assert(
      ficticia.length === original.length,
      `${queEs}: el ficticio conserva el largo, que es lo que define el tipo`,
      `${original.length} -> ${ficticia.length}`
    );
    assert(ficticia !== original, `${queEs}: y NO es el original`);
    assert(
      normalizarIdentificacion(ficticia).tipo === normalizarIdentificacion(original).tipo,
      `${queEs}: la migración lo clasifica igual, así que no cae en la cola de revisión`
    );
    // La prueba que atrapa el atajo fácil: cambiar un dígito deja ocho
    // que siguen siendo de una persona real.
    let iguales = 0;
    for (let i = 0; i < original.length; i += 1) if (original[i] === ficticia[i]) iguales += 1;
    assert(
      iguales < original.length - 2,
      `${queEs}: NO se cambió un dígito y listo — coinciden ${iguales} de ${original.length}`,
      iguales
    );
  }
  assert(
    identificacionFicticia(SEMILLA, "3101123456").startsWith("3"),
    "una jurídica sigue empezando en 3"
  );

  // ===================================================================
  console.log("\n=== 3. Los teléfonos ===");
  // ===================================================================
  const tel = telefonoFicticio(SEMILLA, "8888-1234");
  assert(/^[678]\d{7}$/.test(tel), "ocho dígitos con prefijo de celular de Costa Rica", tel);
  assert(
    normalizarTelefono(tel).e164 !== null,
    "y la migración lo normaliza sin problema: no cae en la cola de teléfonos inválidos",
    normalizarTelefono(tel).e164
  );
  assert(tel !== "88881234", "y no es el original");

  assert(correoFicticio(7) === "cliente.7@demo.vetlineai.com", "el correo es del dominio de demo");
  assert(
    direccionFicticia("San José", "Escazú") === "San José, Escazú, Dirección de demostración",
    "la dirección conserva provincia y cantón y pierde el detalle que identifica una casa",
    direccionFicticia("San José", "Escazú")
  );

  // ===================================================================
  console.log("\n=== 4. El texto libre, que es lo que más se olvida ===");
  // ===================================================================
  const reemplazos = new Map([
    ["María José Rodríguez", "Ana Rojas Mora"],
    ["Rodríguez", "Rojas"],
  ]);
  const original =
    "La señora María José Rodríguez llamó al 8888-1234. Rodríguez pide control. " +
    "Escribir a maria@ejemplo.com. Toby sigue con otitis.";
  const limpio = anonimizarTexto(original, reemplazos, SEMILLA);

  assert(!limpio.includes("María José Rodríguez"), "el nombre completo se reemplaza", limpio);
  assert(!limpio.includes("Rodríguez"), "y el apellido suelto también, que es como aparece de verdad");
  assert(!limpio.includes("8888-1234"), "el teléfono escrito en la nota se reemplaza");
  assert(!limpio.includes("maria@ejemplo.com"), "y el correo también");
  assert(
    limpio.includes("Toby sigue con otitis"),
    "PERO LO CLÍNICO NO SE TOCA: es todo el valor de la demo",
    limpio
  );

  const sinConocidos = anonimizarTexto("Llamar al 7123-4567 de la hermana.", new Map(), SEMILLA);
  assert(
    !sinConocidos.includes("7123-4567"),
    "un teléfono que NO está en la lista también se reemplaza: puede ser el de un familiar",
    sinConocidos
  );

  // ===================================================================
  console.log("\n=== 5. Los montos cuadran después del factor ===");
  // ===================================================================
  const m = cuadrarMontos(
    { cantidad: 3, precioUnitario: 15000, descuentoUnitario: 1000, tasaIva: 0.13 },
    1.15
  );
  assert(m.precioUnitario === 17250, "el precio se multiplica por el factor", m.precioUnitario);
  assert(
    m.ventaNeta === (m.precioUnitario - m.descuentoUnitario) * 3,
    "LA LÍNEA SIGUE CUADRANDO: neta = (precio − descuento) × cantidad",
    m
  );
  assert(
    m.total === m.ventaNeta + m.iva,
    "y total = neta + IVA, sin los colones de diferencia que daría multiplicar cada columna aparte",
    m
  );
  assert(m.iva === Math.round(m.ventaNeta * 0.13), "el IVA se recalcula sobre la neta nueva", m.iva);

  const sinIva = cuadrarMontos(
    { cantidad: 1, precioUnitario: 10000, descuentoUnitario: 0, tasaIva: 0 },
    1.15
  );
  assert(sinIva.iva === 0 && sinIva.total === 11500, "y una línea exenta sigue exenta", sinIva);

  // ===================================================================
  console.log("\n=== 6. LA VERIFICACIÓN FINAL, vista fallar ===");
  // ===================================================================
  const sensibles = new Map([
    ["María José Rodríguez", "nombre"],
    ["108880999", "identificación"],
  ]);

  const limpia: Array<{ archivo: string; filas: FilaLeida[] }> = [
    {
      archivo: "Clientes.xls",
      filas: [{ Nombre: "Ana Rojas Mora", Identificación: "411223344" }],
    },
  ];
  assert(
    buscarFugas(limpia, sensibles).length === 0,
    "una salida limpia no reporta nada"
  );

  const sucia: Array<{ archivo: string; filas: FilaLeida[] }> = [
    {
      archivo: "Clientes.xls",
      filas: [
        { Nombre: "Ana Rojas Mora", Identificación: "411223344" },
        { Nombre: "María José Rodríguez", Identificación: "411223345" },
      ],
    },
    {
      archivo: "expedientes.xlsx",
      filas: [{ Notas: "Se le dijo a la cédula 108880999 que volviera." }],
    },
  ];
  const fugas = buscarFugas(sucia, sensibles);
  assert(
    fugas.length === 2,
    "INYECTANDO UN DATO REAL, la verificación lo encuentra en los dos archivos",
    fugas.map((f) => `${f.archivo}/${f.columna}/${f.clase}`)
  );
  assert(
    fugas.every((f) => !JSON.stringify(f).includes("María") && !JSON.stringify(f).includes("1088")),
    "y NO imprime el dato: el informe de una fuga no puede ser otra fuga",
    fugas
  );

  // ===================================================================
  console.log("\n=== 7. La salida se vuelve a leer ===");
  // ===================================================================
  const html = aTablaHtml(
    ["Id", "Nombre", "Identificación"],
    [{ Id: "1", Nombre: "Ana Rojas & Mora", Identificación: "411223344" }]
  );
  assert(
    html.includes("Ana Rojas &amp; Mora"),
    "el ampersand se escapa: si no, el archivo deja de ser HTML válido",
    html.slice(html.indexOf("Ana") - 5, html.indexOf("Ana") + 30)
  );
  assert(
    html.includes('<table id="MainContent_grid_datos">'),
    "y la tabla lleva el id que la grilla de Digital Vet pone, para que se parezca al original"
  );

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

main();
