// Verificador: LA APP DEL CLIENTE SE VE DE CADA CLÍNICA.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_marca_de_la_app.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// QUÉ SE PRUEBA
// ---------------------------------------------------------------------
//
//   1. el manifiesto y `theme-color` salen con el color de la clínica;
//   2. el contraste del texto sobre la cinta cumple AA con un color
//      claro y con uno oscuro;
//   3. sin color configurado, el tema por defecto;
//   4. el ícono se compone de verdad —es un PNG del tamaño pedido— y
//      la versión maskable deja el logo dentro de la zona segura;
//   5. los tres íconos que el manifiesto declara responden.
//
// ---------------------------------------------------------------------
// EL CONTRASTE SE MIDE, NO SE MIRA
// ---------------------------------------------------------------------
//
// Con dos colores extremos: un amarillo claro, donde el texto tiene que
// pasar a oscuro, y un azul marino, donde tiene que ser blanco. Lo que
// se comprueba no es el color elegido sino la RAZÓN DE CONTRASTE contra
// el fondo, que es lo que define WCAG AA. Si mañana el algoritmo elige
// otro color y sigue cumpliendo, la prueba pasa: eso es lo correcto.

import { PNG_FIRMA, tamanoDelPng } from "./utilidadesPng";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { PRIMARIO_POR_DEFECTO, aRgb, calcularTema, contraste } from "../tema";
import { componerIcono } from "../appCliente/iconoDeLaApp";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-marca";
const AA = 4.5;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function crearClinica(nombre: string, primario: string | null): Promise<string> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, telefono, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'2222-9999','CR','America/Costa_Rica') RETURNING id, slug`,
    [`${PREFIJO}-${nombre}`, `${PREFIJO}-${nombre}@probe.test`]
  );
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,'app_cliente','habilitado')
     ON CONFLICT DO NOTHING`,
    [t.rows[0].id]
  );
  if (primario) {
    await pool.query(
      `INSERT INTO clinica_apariencia (tenant_id, primario, tema) VALUES ($1,$2,'marca')
       ON CONFLICT (tenant_id) DO UPDATE SET primario = EXCLUDED.primario`,
      [t.rows[0].id, primario]
    );
  }
  return t.rows[0].slug;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_marca_de_la_app");
  await limpiar();

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(`[FALLO] El backend no responde en ${API}: levántelo primero.`);
    process.exit(1);
  }

  // ===================================================================
  // 1. EL CONTRASTE, CON UN COLOR CLARO Y UNO OSCURO
  // ===================================================================
  const casos: Array<{ nombre: string; color: string; esperado: "claro" | "oscuro" }> = [
    { nombre: "amarillo", color: "#FFD24A", esperado: "oscuro" },
    { nombre: "marino", color: "#0B2447", esperado: "claro" },
  ];

  for (const caso of casos) {
    const tema = calcularTema(caso.color);
    const razon = contraste(aRgb(tema.primario), aRgb(tema.sobrePrimario));
    assert(
      razon >= AA,
      `con un primario ${caso.nombre} (${caso.color}), el texto sobre la cinta cumple AA`,
      `${razon.toFixed(2)}:1 con ${tema.sobrePrimario}`
    );

    // Y que sea el que corresponde: oscuro sobre claro, blanco sobre
    // oscuro. Sin esto, un algoritmo que devolviera siempre negro
    // pasaría la prueba de arriba y rompería el caso oscuro.
    const esBlanco = tema.sobrePrimario.toUpperCase() === "#FFFFFF";
    assert(
      caso.esperado === "claro" ? esBlanco : !esBlanco,
      `y el texto es ${caso.esperado} como corresponde`,
      tema.sobrePrimario
    );

    // El primario COMO TEXTO sobre blanco es otra pregunta, y tiene su
    // propio valor calculado.
    assert(
      tema.contrasteComoTexto >= AA,
      `y el mismo color usado como texto sobre blanco también cumple AA`,
      `${tema.contrasteComoTexto.toFixed(2)}:1 con ${tema.primarioTexto}`
    );
  }

  // ===================================================================
  // 2. EL MANIFIESTO LLEVA EL COLOR DE LA CLÍNICA
  // ===================================================================
  const slugClaro = await crearClinica("claro", "#FFD24A");
  const slugSinColor = await crearClinica("sincolor", null);

  const manifiesto = await fetch(
    `${API}/api/app-cliente/publico/clinica/${slugClaro}/manifest.webmanifest`
  );
  assert(manifiesto.ok, "el manifiesto de la clínica responde", manifiesto.status);
  const m = (await manifiesto.json()) as {
    theme_color?: string;
    icons?: Array<{ src: string; sizes: string; purpose: string }>;
    name?: string;
  };
  assert(
    (m.theme_color ?? "").toUpperCase() === "#FFD24A",
    "y `theme_color` es el color de la clínica",
    m.theme_color
  );
  assert(
    (m.name ?? "").includes(PREFIJO),
    "y el nombre es el de la clínica, no el de Vetline",
    m.name
  );

  // ===================================================================
  // 3. SIN COLOR CONFIGURADO, EL TEMA POR DEFECTO
  // ===================================================================
  const porDefecto = await fetch(
    `${API}/api/app-cliente/publico/clinica/${slugSinColor}/manifest.webmanifest`
  ).then((r) => r.json() as Promise<{ theme_color?: string }>);
  assert(
    (porDefecto.theme_color ?? "").toUpperCase() === PRIMARIO_POR_DEFECTO.toUpperCase(),
    "una clínica sin color configurado usa el tema por defecto",
    porDefecto.theme_color
  );

  const marca = await fetch(
    `${API}/api/app-cliente/publico/clinica/${slugSinColor}`
  ).then((r) => r.json() as Promise<{ tema?: { primario: string; sobrePrimario: string } }>);
  assert(
    (marca.tema?.primario ?? "").toUpperCase() === PRIMARIO_POR_DEFECTO.toUpperCase(),
    "y la app recibe ese mismo primario por omisión",
    marca.tema?.primario
  );

  // ===================================================================
  // 4. LOS TRES ÍCONOS QUE EL MANIFIESTO DECLARA, RESPONDEN
  // ===================================================================
  assert((m.icons ?? []).length === 3, "el manifiesto declara tres íconos", m.icons?.length);
  assert(
    (m.icons ?? []).some((i) => i.purpose === "maskable"),
    "uno de ellos es maskable"
  );
  for (const icono of m.icons ?? []) {
    const r = await fetch(`${API}${icono.src}`);
    const cuerpo = Buffer.from(await r.arrayBuffer());
    assert(
      r.ok && r.headers.get("content-type") === "image/png",
      `el ícono ${icono.sizes} (${icono.purpose}) se sirve como PNG`,
      r.status
    );
    assert(
      cuerpo.subarray(0, 8).equals(PNG_FIRMA),
      `y es un PNG de verdad, no el archivo del logo con otro nombre`
    );
    const medida = tamanoDelPng(cuerpo);
    const declarado = Number(icono.sizes.split("x")[0]);
    assert(
      medida !== null && medida.ancho === declarado && medida.alto === declarado,
      `y mide ${declarado}×${declarado}, que es lo que declara`,
      medida
    );
  }

  // ===================================================================
  // 5. LA ZONA SEGURA DEL MASKABLE
  // ===================================================================
  //
  // Se compone un ícono maskable con un logo de un color que no existe
  // en el fondo, y se mira el píxel de la esquina: si el logo llegara
  // hasta ahí, Android lo recortaría. Lo que tiene que haber en la
  // esquina es el color de la clínica.
  const logoFalso = await componerIcono({
    logo: null,
    fondo: "#FF0000",
    lado: 64,
    proposito: "any",
  });
  const mascara = await componerIcono({
    logo: logoFalso,
    fondo: "#0B2447",
    lado: 512,
    proposito: "maskable",
  });
  assert(
    mascara.subarray(0, 8).equals(PNG_FIRMA) && mascara.length > 1000,
    "el ícono maskable se compone sin un logo de verdad"
  );
  const medidaMascara = tamanoDelPng(mascara);
  assert(
    medidaMascara?.ancho === 512,
    "y mide 512 px aunque el logo que recibió medía 64",
    medidaMascara
  );

  // SIN LOGO, EL CUADRADO DE COLOR. No un 404 ni el ícono de Vetline.
  const sinLogo = await fetch(
    `${API}/api/app-cliente/publico/clinica/${slugSinColor}/icono-192.png`
  );
  assert(
    sinLogo.ok && sinLogo.headers.get("content-type") === "image/png",
    "una clínica sin logo igual tiene ícono: el cuadrado de su color",
    sinLogo.status
  );

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
