// =====================================================================
// VERIFICADOR DEL MANUAL DE USUARIO PUBLICADO
//
//   docker compose exec backend npm run manual
//
// SIN --transpile-only. Entra en la cadena de antes de desplegar.
//
// ---------------------------------------------------------------------
// LAS CUATRO COSAS QUE PUEDEN SALIR MAL, Y LAS CUATRO SE PRUEBAN
// ---------------------------------------------------------------------
//
// 1. **Que no llegue.** Un archivo que está en el repositorio y no en
//    lo que corre, no existe. Ya pasó con el compose, con las planillas
//    de CABYS y con `docs/ayuda/`; este es el cuarto del mismo patrón.
// 2. **Que lo lea cualquiera.** La prueba del pedido es literal: sin
//    sesión, 401, y la dirección copiada no abre nada.
// 3. **Que el botón lleve a un capítulo que no existe.** La tabla de
//    `manual/capitulos.ts` nombra capítulos por su id; si el manual se
//    regenera con otros ids, los enlaces caen en el vacío y la página
//    se ve igual de bien. Acá se comprueba contra el HTML de verdad.
// 4. **Que la tabla nombre pantallas que ya no existen.** Lo mismo al
//    revés: una ruta que cambió de lugar deja su fila mintiendo.
// =====================================================================
import fs from "fs";
import { pool } from "../db";
import path from "path";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { carpetaDelManual, manualPublicado, olvidarManual } from "../manual/manual";
import {
  CAPITULO_POR_AYUDA,
  CAPITULO_POR_RUTA,
  capituloDeLaAyuda,
  capituloDeLaRuta,
} from "../manual/capitulos";

const API = process.env.BASE_API ?? "http://localhost:4000";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown): void {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_manual");

  // =================================================================
  console.log("\n1. EL ARCHIVO LLEGA A LO QUE CORRE");
  // =================================================================
  olvidarManual();
  const m = manualPublicado();
  assert(m !== null, `el manual está en ${carpetaDelManual()}`, m ? `${m.bytes} bytes` : "no está");
  if (!m) {
    console.log("\nSin el archivo no se puede probar lo demás.");
    process.exit(1);
  }
  assert(m.bytes > 1_000_000, "y es el manual entero, no un resto", `${Math.round(m.bytes / 1024 / 1024)} MB`);
  const html = m.html.toString("utf8");
  assert(
    html.includes("<title>Vetline Clinic · Manual de usuario</title>"),
    "con su título, o sea que es el archivo que se cree"
  );
  assert(/^[0-9a-f]{16}$/.test(m.version), "y su versión es el hash del contenido", m.version);
  // LA SEGUNDA LECTURA SALE DE MEMORIA. Trece megabytes leídos del
  // disco en cada apertura serían trece megabytes por persona y por vez.
  assert(manualPublicado() === m, "la segunda vez sale de memoria: no se vuelve a leer el disco");

  // EL GUION DE DESPLIEGUE LO COPIA, SIEMPRE. Sin esta línea el manual
  // queda en el repositorio y no en la imagen, y `GET /api/manual`
  // contesta 503 en producción mientras en desarrollo anda perfecto.
  // Los dos caminos, como hace `verificar_guion_de_despliegue`: dentro
  // del contenedor el repositorio cuelga de `/app`, y fuera está un
  // nivel más arriba.
  const RAIZ = path.resolve(__dirname, "../..");
  const guionEn = [
    path.resolve(RAIZ, "despliegue/desplegar.sh"),
    path.resolve(RAIZ, "../despliegue/desplegar.sh"),
  ].find((c) => fs.existsSync(c));
  if (!guionEn) {
    assert(false, "no se encontró despliegue/desplegar.sh");
  } else {
    const guion = fs.readFileSync(guionEn, "utf8");
    assert(
      guion.includes("backend/docs-manual") &&
        guion.includes("manual-de-usuario-vetline-clinic.html"),
      "el guion de despliegue copia el manual al contexto del build"
    );
  }
  const dockerfile = path.resolve(RAIZ, "Dockerfile.prod");
  assert(
    fs.existsSync(dockerfile) && fs.readFileSync(dockerfile, "utf8").includes("COPY docs-manual"),
    "y la imagen de producción lo trae adentro"
  );

  // =================================================================
  console.log("\n2. SIN SESIÓN NO SE ABRE");
  // =================================================================
  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    assert(false, `el backend no responde en ${API}: levántelo primero`);
  } else {
    const sinSesion = await fetch(`${API}/api/manual`);
    assert(sinSesion.status === 401, "GET /api/manual sin sesión responde 401", sinSesion.status);
    const cuerpo = await sinSesion.text();
    assert(
      !cuerpo.includes("Manual de usuario de Vetline Clinic"),
      "y no se le escapa ni un pedazo del manual en el cuerpo del error"
    );
    const conBasura = await fetch(`${API}/api/manual`, {
      headers: { Authorization: "Bearer no-es-un-token" },
    });
    assert(conBasura.status === 401, "y con un token inventado tampoco", conBasura.status);
    const capitulo = await fetch(`${API}/api/manual/capitulo?ruta=/ventas`);
    assert(capitulo.status === 401, "la consulta del capítulo también pide sesión", capitulo.status);
  }

  // =================================================================
  console.log("\n3. CADA CAPÍTULO DE LA TABLA EXISTE EN EL MANUAL");
  // =================================================================
  //
  // El ancla se busca como `id="<capitulo>"`, que es lo que usa el
  // navegador al abrir `…#inventario`.
  const faltantes: string[] = [];
  const declarados = new Set<string>([
    ...Object.values(CAPITULO_POR_RUTA),
    ...CAPITULO_POR_AYUDA.map(([, c]) => c),
  ]);
  for (const c of declarados) {
    if (!html.includes(`id="${c}"`)) faltantes.push(c);
  }
  assert(
    faltantes.length === 0,
    `los ${declarados.size} capítulos nombrados en la tabla existen en el manual`,
    faltantes
  );

  // =================================================================
  console.log("\n4. CADA PANTALLA DE LA TABLA EXISTE EN LA APLICACIÓN");
  // =================================================================
  //
  // Se compara contra `App.tsx`, que es el árbol de rutas de verdad.
  // No contra el menú: hay pantallas a las que se llega sin pasar por
  // él.
  // `/app/frontend-src` es el montaje de solo lectura que ya usa
  // `verificar_pantallas_prometidas`: el contenedor del backend no
  // tiene el frontend salvo por ahí.
  const FRONT = "/app/frontend-src";
  if (!fs.existsSync(path.join(FRONT, "App.tsx"))) {
    assert(false, `no existe ${FRONT}/App.tsx: esta sección no se corrió`);
    console.log("-".repeat(70));
    console.log("HAY FALLOS");
    process.exit(1);
  }
  const app = fs.readFileSync(path.join(FRONT, "App.tsx"), "utf8");
  const sinPantalla: string[] = [];
  for (const ruta of Object.keys(CAPITULO_POR_RUTA)) {
    // El primer tramo alcanza: `App.tsx` anida las rutas hijas, así que
    // `/inventario/compras` aparece como `path="compras"` adentro de su
    // padre y buscar la ruta entera no la encontraría nunca.
    const tramo = ruta.replace(/^\//, "").replace(/\/$/, "").split("/")[0];
    if (!app.includes(`"${tramo}`) && !app.includes(`/${tramo}`)) sinPantalla.push(ruta);
  }
  assert(
    sinPantalla.length === 0,
    `las ${Object.keys(CAPITULO_POR_RUTA).length} pantallas de la tabla están en App.tsx`,
    sinPantalla
  );

  // =================================================================
  console.log("\n5. EL PREFIJO MÁS LARGO GANA");
  // =================================================================
  //
  // Es la regla que hace que la tabla no tenga que listar cada ruta con
  // id ni cada pestaña. Si se rompe, los enlaces siguen funcionando
  // —caen en el capítulo del padre— y nadie se entera.
  assert(capituloDeLaRuta("/inventario") === "inventario", "«/inventario» va a inventario");
  assert(
    capituloDeLaRuta("/inventario/compras") === "compras",
    "«/inventario/compras» va a COMPRAS y no a inventario",
    capituloDeLaRuta("/inventario/compras")
  );
  assert(
    capituloDeLaRuta("/inventario/compras/nueva") === "compras",
    "y una subpantalla suya que la tabla no lista, también"
  );
  assert(
    capituloDeLaRuta("/finanzas/gestion?tab=rentabilidad") === "resultados",
    "la pestaña no cambia el capítulo: se descarta la consulta"
  );
  assert(
    capituloDeLaRuta("/pacientes/9f3c0000-0000-0000-0000-000000000000") === "expediente",
    "la ficha de un paciente va al EXPEDIENTE, no al fichero",
    capituloDeLaRuta("/pacientes/9f3c0000-0000-0000-0000-000000000000")
  );
  assert(capituloDeLaRuta("/pacientes") === "pacientes", "y el fichero sigue yendo al fichero");
  assert(capituloDeLaRuta("/no-existe") === null, "una pantalla sin capítulo devuelve null, no la portada");
  assert(capituloDeLaRuta(null) === null, "y sin ruta, tampoco inventa");

  assert(
    capituloDeLaAyuda("atencion-receta.md") === "receta",
    "«atencion-receta» va a RECETA y no a expediente por el prefijo corto",
    capituloDeLaAyuda("atencion-receta.md")
  );
  assert(
    capituloDeLaAyuda("atencion-cierre.md") === "expediente",
    "y «atencion-cierre», que no tiene uno propio, cae en expediente"
  );
  assert(capituloDeLaAyuda("inventario-movimientos.md") === "inventario", "las familias por prefijo funcionan");
  assert(capituloDeLaAyuda("no-existe.md") === null, "una página sin capítulo devuelve null");

  // =================================================================
  console.log("\n6. LAS PÁGINAS DE LA AYUDA TIENEN A DÓNDE IR");
  // =================================================================
  //
  // LA TOLERANCIA DE «HASTA DOS HUÉRFANAS» TAPÓ UN OLVIDO MÍO.
  //
  // Decía `huerfanas.length <= 2`, y el 9 de diciembre escribí
  // `catalogo-de-reportes.md` sin ubicarla en ningún capítulo: la
  // aserción pasó porque había margen. Un margen que absorbe el error
  // que la aserción existe para encontrar no es una tolerancia, es un
  // agujero — y es la segunda vez que esta misma cuenta deja pasar
  // páginas sin capítulo.
  //
  // Ahora la lista de las que PUEDEN no tener capítulo es explícita. Si
  // mañana hace falta otra, hay que nombrarla acá, que es justamente el
  // momento de preguntarse si no debería tener uno.
  const SIN_CAPITULO_A_PROPOSITO = new Set<string>([
    // El glosario no es un tema: es el diccionario al que apuntan los
    // demás.
    "glosario.md",
    // Y el manual completo tampoco: es el libro que contiene a los
    // capítulos, no uno de ellos. La apareció la aserción al dejar de
    // tolerar huérfanas, que es para lo que se la apretó.
    "manual-de-usuario.md",
  ]);
  const dirAyuda = process.env.AYUDA_DIR ?? "/app/docs-ayuda";
  const paginas = fs
    .readdirSync(dirAyuda)
    .filter((f) => f.endsWith(".md") && f !== "README.md");
  const huerfanas = paginas.filter(
    (f) => capituloDeLaAyuda(f) === null && !SIN_CAPITULO_A_PROPOSITO.has(f)
  );
  assert(
    huerfanas.length === 0,
    `las ${paginas.length} páginas de la ayuda llevan a un capítulo, salvo las declaradas`,
    huerfanas
  );

  // =================================================================
  console.log("\n7. CON SESIÓN SÍ, Y LA SEGUNDA VEZ NO VUELVE A BAJAR");
  // =================================================================
  //
  // Con una clínica desechable, por HTTP de verdad. Es la otra mitad
  // de la sección 2: comprobar el 401 sin comprobar el 200 dejaría
  // pasar un manual que no se abre para nadie.
  const sufijo = Date.now();
  const email = `verif.manual.${sufijo}@vetlineai-test.com`;
  const tipoId = await pool.query<{ id: string }>(
    `SELECT id FROM tipos_identificacion
      WHERE pais_codigo = 'CR' AND aplica_persona_fisica = true LIMIT 1`
  );
  const agente = await pool.query<{ id: string }>(
    `SELECT id FROM agentes WHERE nombre = 'Medicina General / Triage'`
  );
  const reg = await fetch(`${API}/api/registro-publico`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      paisCodigo: "CR",
      nombreComercial: `Clinica Manual Test ${sufijo}`,
      tipoPersona: "fisica",
      tipoIdentificacionId: tipoId.rows[0].id,
      numeroIdentificacion: `1-${sufijo}-6060`,
      nombreFiscal: `Clinica Manual Test ${sufijo}`,
      nombreTitular: "Dra. Manual Registrante",
      email,
      telefono: "88886060",
      password: "ClaveTest123!",
      esMedico: true,
      colegiatura: `COL-MAN-${sufijo}`,
      agenteId: agente.rows[0].id,
    }),
  });
  const datosReg = (await reg.json()) as { access_token?: string };
  assert(reg.status === 201 && !!datosReg.access_token, "la clínica desechable se registró", reg.status);
  if (datosReg.access_token) {
    const conSesion = { Authorization: `Bearer ${datosReg.access_token}` };
    const r = await fetch(`${API}/api/manual`, { headers: conSesion });
    assert(r.status === 200, "con sesión, GET /api/manual devuelve 200", r.status);
    assert(
      (r.headers.get("content-type") ?? "").startsWith("text/html"),
      "y llega como HTML, para abrirse en una pestaña",
      r.headers.get("content-type")
    );
    const etag = r.headers.get("etag");
    assert(etag === `"${m.version}"`, "con el ETag de la versión del archivo", etag);
    const bajado = await r.arrayBuffer();
    assert(bajado.byteLength === m.bytes, "y entero, no cortado", bajado.byteLength);

    // LA CACHÉ POR VERSIÓN. Sin esto son trece megabytes por apertura.
    const otraVez = await fetch(`${API}/api/manual`, {
      headers: { ...conSesion, "If-None-Match": etag ?? "" },
    });
    assert(otraVez.status === 304, "la segunda vez contesta 304: no se vuelve a bajar", otraVez.status);

    const cap = await fetch(`${API}/api/manual/capitulo?ruta=/inventario/compras`, {
      headers: conSesion,
    });
    const datosCap = (await cap.json()) as { capitulo: string | null; publicado: boolean };
    assert(
      cap.status === 200 && datosCap.capitulo === "compras" && datosCap.publicado,
      "y la consulta del capítulo contesta con sesión",
      datosCap
    );
  }
  await pool.query(`DELETE FROM tenants WHERE nombre = $1`, [`Clinica Manual Test ${sufijo}`]);
  await pool.end();

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
