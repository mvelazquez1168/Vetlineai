// =====================================================================
// VERIFICADOR DE LO QUE LE QUEDABA A LA APP DEL CLIENTE (3a, 3b, 3c).
//
//   docker compose exec backend npm run app-cliente-presencia
//
// SIN --transpile-only. Entra en la cadena de antes de desplegar.
//
// ---------------------------------------------------------------------
// LO QUE PRUEBA, Y LO QUE NO
// ---------------------------------------------------------------------
//
// **3c, el nombre de la clínica en el HTML**, se prueba de verdad: se
// pide la página y se mira qué dice `apple-mobile-web-app-title`. Es lo
// que el iPhone lee para rotular el ícono, y lo que decía «Mi
// veterinaria» en todas las clínicas.
//
// **3a, la presencia visual**, NO se prueba acá: es color, alto de una
// franja y sombras, y eso se mira, no se afirma. Lo que sí se afirma es
// lo único que un verificador puede saber del tema: que el contraste
// del texto sobre el color de la clínica cumple AA, con una marca clara
// y con una oscura. Lo demás son las capturas del informe.
//
// **3b, el aviso de versión nueva, NO TIENE ASERCIÓN ACÁ, y conviene
// saber por qué.** Solo aparece cuando hay un service worker nuevo
// ESPERANDO, y fabricar esa condición pide construir y publicar dos
// versiones: no entra en una corrida. Se intentó leer el código desde
// el servidor del frontend y NO SIRVE —el plugin de desarrollo
// contesta el HTML de la app para cualquier ruta, así que la lectura
// pasaba leyendo otra cosa—, y una aserción que pasa por el motivo
// equivocado es peor que ninguna.
//
// Lo que sí respalda al 3b: `tsc` lo compila, el build lo empaqueta y
// la pasada visual muestra la app corriendo con el componente montado.
// =====================================================================
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { calcularTema } from "../tema";
import { origenDelHtml, paginaDeLaClinica, olvidarPagina } from "../appCliente/paginaDeLaClinica";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown): void {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_app_cliente_presencia");

  // =================================================================
  console.log("\n1. EL CONTRASTE, CON UNA MARCA CLARA Y UNA OSCURA");
  // =================================================================
  //
  // Es la condición del pedido: «todo sale del tema de la clínica, con
  // el contraste AA». El encabezado pone el título en `sobrePrimario`
  // sobre el primario, así que ese par es el que tiene que cumplir.
  for (const [etiqueta, color] of [
    ["oscura", "#0B6B6A"],
    ["clara", "#FFD400"],
    ["casi blanca", "#F7F7F7"],
    ["negra", "#000000"],
  ] as const) {
    const t = calcularTema(color);
    assert(
      t.contrasteDelTextoEncima >= 4.5,
      `el título del encabezado se lee sobre una marca ${etiqueta} (${color})`,
      `${t.contrasteDelTextoEncima.toFixed(2)}:1 con ${t.sobrePrimario}`
    );
    assert(
      t.primarioSuave !== t.primario,
      `y el fondo de la app no es el primario a secas con una marca ${etiqueta}`,
      t.primarioSuave
    );
  }

  // =================================================================
  console.log("\n3. EL NOMBRE DE LA CLÍNICA EN EL HTML (3c)");
  // =================================================================
  const c = await pool.query<{ nombre: string; slug: string }>(
    `SELECT t.nombre, t.slug
       FROM tenants t
       JOIN tenant_modulos m ON m.tenant_id = t.id AND m.modulo = 'app_cliente'
      WHERE m.estado = 'habilitado' AND t.slug IS NOT NULL
      LIMIT 1`
  );
  if (c.rows.length === 0) {
    assert(false, "hace falta una clínica con la app encendida para probar esto");
  } else {
    const { nombre, slug } = c.rows[0];
    olvidarPagina(slug);
    const html = await paginaDeLaClinica(slug, nombre);
    assert(html !== null, `la página de ${slug} se arma`, origenDelHtml());
    if (html) {
      assert(
        html.includes(`<meta name="apple-mobile-web-app-title" content="${nombre}" />`),
        "EL ÍCONO DEL iPHONE DICE EL NOMBRE DE LA CLÍNICA, no «Mi veterinaria»"
      );
      assert(html.includes(`<title>${nombre}</title>`), "y el título de la pestaña también");
      assert(!html.includes("Mi veterinaria"), "no queda ni rastro del rótulo genérico");
      assert(!html.includes("__SLUG__"), "y el slug quedó reemplazado, que nginx acá no pasa");

      // LA SEGUNDA VEZ SALE DE LA CACHÉ, que es lo que evita una
      // llamada de red por cada carga de la app.
      const otra = await paginaDeLaClinica(slug, nombre);
      assert(otra === html, "la segunda vez sale de la caché: misma cadena, sin pedir nada");

      // Y UN NOMBRE CON COMILLAS NO ROMPE EL ATRIBUTO.
      olvidarPagina("probe-comillas");
      const conComillas = await paginaDeLaClinica("probe-comillas", 'Vet "La Esquina" & Cía');
      assert(
        conComillas !== null && conComillas.includes("&quot;La Esquina&quot; &amp; C"),
        "un nombre con comillas y ampersand se escapa, no rompe el HTML"
      );
    }
  }

  await pool.end();
  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
