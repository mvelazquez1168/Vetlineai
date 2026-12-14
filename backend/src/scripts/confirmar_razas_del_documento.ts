import { pool } from "../db";
import {
  NOMBRE_DOCUMENTO_PREDISPOSICIONES,
  seleccionarSeccionRaza,
} from "../razaDocumento";

// ---------------------------------------------------------------------
// CONFIRMAR LAS RAZAS PENDIENTES — mide, propone, NO escribe
// ---------------------------------------------------------------------
//
//   docker exec ubuntu-backend-1 node dist/scripts/confirmar_razas_del_documento.js
//
// Punto 7 de los nueve que Miguel puso por delante de caja: «confirmar
// las 124 razas pendientes».
//
// ---------------------------------------------------------------------
// QUÉ SON LAS 124
// ---------------------------------------------------------------------
//
// Medido en producción el 14 de diciembre: el catálogo tiene 147 razas y
// `razas_alias_documento` cubre 23. Las otras 124 son las que NO tienen
// alias escrito. Eso NO quiere decir que fallen: el parser también las
// busca por nombre, y la mayoría coincide sola. El alias hace falta solo
// cuando el documento llama a la raza de otra manera.
//
// Por eso «confirmar» no es cargar 124 filas: es medir cuál de los tres
// casos le toca a cada una.
//
//   1. COINCIDE SOLA            — el documento tiene su sección con ese
//                                 nombre. No hace falta nada.
//   2. HAY UNA SECCIÓN PARECIDA — el documento la llama distinto. Se
//                                 PROPONE el alias, con el título exacto,
//                                 para que alguien lo confirme.
//   3. NO ESTÁ EN LA FUENTE     — el documento no habla de esa raza. No
//                                 se inventa contenido ni se le cuelga la
//                                 sección de otra: se reporta y queda sin
//                                 escribir, que es lo correcto.
//
// NO ESCRIBE NADA. Un alias equivocado hace que el agente lea las
// predisposiciones de OTRA raza y las presente como las del paciente,
// que es peor que no leer ninguna.
// ---------------------------------------------------------------------

/**
 * DOS ESCRITURAS DE LA MISMA ESPECIE EN LA MISMA BASE.
 *
 * `razas.especie` guarda «canina» y «felina»; `pacientes.especie` guarda
 * «Canino» y «Felino», que es lo que `TITULO_SECCION_POR_ESPECIE` espera.
 * El flujo real no se rompe --el parser recibe la especie DEL PACIENTE--
 * pero cualquier medición que parta del catálogo de razas sí, y es lo que
 * hizo fallar la primera corrida de este guion: 124 de 124 «ausentes»,
 * con el documento mostrando «## Boxer» a la vista.
 *
 * Se traduce acá y se reporta. El arreglo de fondo es una sola escritura,
 * y es otro trabajo: el de «un solo catálogo de razas».
 */
const ESPECIE_DEL_PACIENTE: Record<string, string> = {
  canina: "Canino",
  felina: "Felino",
};

/** Cuánto se parecen dos nombres, 0 a 1. Para proponer, no para decidir. */
function parecido(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.95;
  const m = x.length;
  const n = y.length;
  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)
      );
    }
  }
  return 1 - d[m][n] / Math.max(m, n);
}

/**
 * Los títulos de sección de raza del documento, por especie.
 *
 * En este documento la especie es un título de PRIMER nivel («# PERROS»)
 * y cada raza uno de SEGUNDO («## Boxer»). No es una suposición: se leyó
 * el documento real, que tiene 138 títulos.
 */
function titulosDelDocumento(contenido: string): Map<string, string[]> {
  const porEspecie = new Map<string, string[]>();
  let especieActual: string | null = null;
  const UN_NIVEL = new RegExp("^# ");
  const DOS_NIVELES = new RegExp("^## ");
  for (const linea of contenido.split(/\r?\n/)) {
    const t = linea.trim();
    if (DOS_NIVELES.test(t)) {
      if (!especieActual) continue;
      const nombre = t.replace(DOS_NIVELES, "").trim();
      const lista = porEspecie.get(especieActual) ?? [];
      lista.push(nombre);
      porEspecie.set(especieActual, lista);
      continue;
    }
    if (UN_NIVEL.test(t)) {
      const texto = t.replace(UN_NIVEL, "").toLowerCase();
      if (texto.includes("perro") || texto.includes("canin")) especieActual = "canina";
      else if (texto.includes("gato") || texto.includes("felin")) especieActual = "felina";
      else especieActual = null;
    }
  }
  return porEspecie;
}

async function main(): Promise<void> {
  const doc = await pool.query<{ id: string; contenido_texto: string | null }>(
    `SELECT id, contenido_texto FROM documentos_conocimiento
      WHERE nombre = $1 AND estado = 'activo' LIMIT 1`,
    [NOMBRE_DOCUMENTO_PREDISPOSICIONES]
  );
  if (!doc.rows[0]?.contenido_texto) {
    console.error(
      `No está el documento «${NOMBRE_DOCUMENTO_PREDISPOSICIONES}» activo. ` +
        `Sin él no se puede confirmar nada: lo que se mide es el documento, no el catálogo.`
    );
    process.exit(2);
  }
  const contenido = doc.rows[0].contenido_texto;
  const documentoId = doc.rows[0].id;

  const razas = await pool.query<{ id: string; nombre: string; especie: string }>(
    `SELECT id, nombre, especie FROM razas ORDER BY especie, nombre`
  );
  const alias = await pool.query<{ raza_id: string; titulo_seccion: string }>(
    `SELECT raza_id, titulo_seccion FROM razas_alias_documento WHERE documento_id = $1`,
    [documentoId]
  );
  const aliasPorRaza = new Map(alias.rows.map((f) => [f.raza_id, f.titulo_seccion]));
  const titulos = titulosDelDocumento(contenido);

  const conAlias: string[] = [];
  const solas: string[] = [];
  const proponer: Array<{ raza: string; especie: string; titulo: string; parecido: number }> = [];
  const ausentes: Array<{ raza: string; especie: string }> = [];

  for (const r of razas.rows) {
    if (aliasPorRaza.has(r.id)) {
      const existe = (titulos.get(r.especie) ?? []).some(
        (t) => t.toLowerCase() === (aliasPorRaza.get(r.id) ?? "").toLowerCase()
      );
      conAlias.push(
        `${r.nombre}${existe ? "" : "  [!] el título del alias ya no está en el documento"}`
      );
      continue;
    }
    const { coincidio } = seleccionarSeccionRaza(
      contenido,
      ESPECIE_DEL_PACIENTE[r.especie] ?? r.especie,
      r.nombre
    );
    if (coincidio) {
      solas.push(r.nombre);
      continue;
    }
    let mejor = { titulo: "", p: 0 };
    for (const t of titulos.get(r.especie) ?? []) {
      const p = parecido(r.nombre, t);
      if (p > mejor.p) mejor = { titulo: t, p };
    }
    if (mejor.p >= 0.7) {
      proponer.push({ raza: r.nombre, especie: r.especie, titulo: mejor.titulo, parecido: mejor.p });
    } else {
      ausentes.push({ raza: r.nombre, especie: r.especie });
    }
  }

  console.log(`Documento: ${NOMBRE_DOCUMENTO_PREDISPOSICIONES}`);
  for (const [especie, lista] of titulos) {
    console.log(`  secciones de raza en el documento (${especie}): ${lista.length}`);
  }
  console.log("");
  console.log(`Razas del catálogo ................ ${razas.rowCount}`);
  console.log(`  con alias escrito ............... ${conAlias.length}`);
  console.log(`  coinciden solas, sin alias ...... ${solas.length}`);
  console.log(`  se propone un alias ............. ${proponer.length}`);
  console.log(`  NO están en el documento ........ ${ausentes.length}`);
  console.log("");

  if (proponer.length > 0) {
    console.log("SE PROPONE UN ALIAS — el documento la llama de otra manera.");
    console.log("Revisar una por una antes de cargar: un alias equivocado le da al agente");
    console.log("las predisposiciones de OTRA raza y se las presenta como las del paciente.");
    console.log("");
    console.log("  parecido  especie  raza del catálogo            título en el documento");
    for (const p of proponer.sort((a, b) => b.parecido - a.parecido)) {
      console.log(
        `  ${p.parecido.toFixed(2)}      ${p.especie.padEnd(8)} ${p.raza.padEnd(28)} ${p.titulo}`
      );
    }
    console.log("");
  }

  if (ausentes.length > 0) {
    console.log("NO ESTÁN EN EL DOCUMENTO — no se les escribe contenido inventado.");
    console.log("Para estas razas el agente no recibe sección propia, y eso es lo correcto:");
    console.log("colgarles la sección de una raza parecida sería afirmar lo que la fuente no dice.");
    for (const a of ausentes) console.log(`  ${a.especie.padEnd(8)} ${a.raza}`);
    console.log("");
  }

  const dudosos = conAlias.filter((x) => x.includes("[!]"));
  if (dudosos.length > 0) {
    console.log("ALIAS QUE YA NO APUNTAN A NINGUNA SECCIÓN:");
    for (const d of dudosos) console.log(`  ${d}`);
    console.log("");
  }

  console.log("No se escribió nada: esto mide y propone.");
  await pool.end();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
