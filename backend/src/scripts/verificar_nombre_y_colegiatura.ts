import { pool } from "../db";

// ---------------------------------------------------------------------
// EL NOMBRE POR PARTES (269) Y LA COLEGIATURA POR TRANSICIÓN (270)
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_nombre_y_colegiatura.ts
//
// SIN `--transpile-only`: ese modo apaga el chequeo de tipos y ya tapó
// cuatro defectos reales en esta serie.
// ---------------------------------------------------------------------

let ok = 0;
let mal = 0;
function afirmar(que: string, condicion: boolean, detalle = ""): void {
  if (condicion) {
    ok++;
    console.log(`   OK   ${que}`);
  } else {
    mal++;
    console.log(`   MAL  ${que}${detalle ? " — " + detalle : ""}`);
  }
}

async function partes(nombre: string) {
  const r = await pool.query<{
    nombre_pila: string | null;
    primer_apellido: string | null;
    segundo_apellido: string | null;
  }>(`SELECT * FROM persona_partes_del_nombre($1)`, [nombre]);
  return r.rows[0];
}

async function main(): Promise<void> {
  console.log("1. La regla de 4 / 3 / 2 / 1 palabras");
  const reglas: Array<[string, string, string | null, string | null]> = [
    ["Melany Velásquez Chaves", "Melany", "Velásquez", "Chaves"],
    ["Ana María Peña Soto", "Ana María", "Peña", "Soto"],
    ["Kevin Mora", "Kevin", "Mora", null],
    ["Cher", "Cher", null, null],
  ];
  for (const [entrada, pila, uno, dos] of reglas) {
    const p = await partes(entrada);
    afirmar(
      `«${entrada}» → ${pila} / ${uno ?? "—"} / ${dos ?? "—"}`,
      p.nombre_pila === pila && p.primer_apellido === uno && p.segundo_apellido === dos,
      JSON.stringify(p)
    );
  }

  console.log("\n2. El título sale del nombre y NO se infiere de nada");
  for (const [entrada, esperado] of [
    ["Dra. Melany Velásquez Chaves", "Dra."],
    ["Dra Isabel Salas", "Dra."],
    ["Dr.Roger Flores Mora", "Dr."],
    ["Melany Velásquez Chaves", null],
    ["Draco Malfoy Black", null], // empieza con «dra» y NO es un título
  ] as Array<[string, string | null]>) {
    const r = await pool.query<{ t: string | null }>(
      `SELECT persona_titulo_del_nombre($1) AS t`,
      [entrada]
    );
    afirmar(`«${entrada}» → ${esperado ?? "sin título"}`, r.rows[0].t === esperado, String(r.rows[0].t));
  }

  console.log("\n3. El título NO queda dentro de las partes");
  const conTitulo = await partes("Dra. Melany Velásquez Chaves");
  afirmar("el nombre de pila es «Melany», no «Dra. Melany»", conTitulo.nombre_pila === "Melany");

  console.log("\n4. Las partículas van con el apellido que les sigue");
  const particulas: Array<[string, string, string | null]> = [
    ["Juan Carlos de la Cruz Mora", "de la Cruz", "Mora"],
    ["María de los Ángeles Peña Soto", "Peña", "Soto"],
    ["Ana van der Berg Mora", "van der Berg", "Mora"],
  ];
  for (const [entrada, uno, dos] of particulas) {
    const p = await partes(entrada);
    afirmar(
      `«${entrada}» → 1er «${uno}»`,
      p.primer_apellido === uno && p.segundo_apellido === dos,
      JSON.stringify(p)
    );
  }

  console.log("\n5. TILDES Y EÑES SE CONSERVAN TAL CUAL (pedido de Miguel)");
  // La partición NO normaliza: no hay `unaccent` en ninguna parte de
  // `persona_partes_del_nombre`. Esta sección existe para que, si
  // alguien lo agrega alguna vez «para comparar mejor», falle acá.
  const conTildes: Array<[string, string]> = [
    ["Melany Velásquez Chaves", "Velásquez"],
    ["Ana Peña Núñez", "Peña"],
    ["José Güell Muñoz", "Güell"],
    ["Óscar Jiménez Ñanduti", "Jiménez"],
    ["Begoña Zubizarreta Etxebarría", "Zubizarreta"],
  ];
  for (const [entrada, apellido] of conTildes) {
    const p = await partes(entrada);
    afirmar(`«${entrada}» conserva «${apellido}»`, p.primer_apellido === apellido, String(p.primer_apellido));
  }
  const enes = await partes("Iñaki Núñez Araújo");
  afirmar("«Iñaki» no pierde la eñe", enes.nombre_pila === "Iñaki", String(enes.nombre_pila));
  afirmar("«Araújo» no pierde la tilde", enes.segundo_apellido === "Araújo", String(enes.segundo_apellido));

  console.log("\n6. El tratamiento es título + PRIMER apellido, nunca el último");
  const tratos: Array<[string, string]> = [
    ["Dra. Melany Velásquez Chaves", "Dra. Velásquez"],
    ["Dra. Carolina Ugalde Soto", "Dra. Ugalde"],
    ["Kevin Mora Brenes", "Mora"],
    ["Cher", "Cher"],
  ];
  for (const [entrada, esperado] of tratos) {
    const p = await partes(entrada);
    const r = await pool.query<{ tr: string | null }>(
      `SELECT persona_tratamiento_sugerido(persona_titulo_del_nombre($1), $2, $3) AS tr`,
      [entrada, p.nombre_pila, p.primer_apellido]
    );
    afirmar(`«${entrada}» → «${esperado}»`, r.rows[0].tr === esperado, String(r.rows[0].tr));
  }

  console.log("\n7. Las personas de la base quedaron partidas");
  const sinPartir = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM personas WHERE nombre_pila IS NULL AND btrim(nombre) <> ''`
  );
  afirmar("ninguna persona quedó sin partir", sinPartir.rows[0].n === 0, `${sinPartir.rows[0].n} sin partir`);

  const conTituloDentro = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM personas WHERE persona_titulo_del_nombre(nombre) IS NOT NULL`
  );
  afirmar(
    "ningún `nombre` conserva el título adentro",
    conTituloDentro.rows[0].n === 0,
    `${conTituloDentro.rows[0].n} con título en el nombre`
  );

  const sinTrato = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM personas
      WHERE (tratamiento IS NULL OR btrim(tratamiento) = '') AND btrim(nombre) <> ''`
  );
  afirmar("todas tienen tratamiento", sinTrato.rows[0].n === 0, `${sinTrato.rows[0].n} sin tratamiento`);

  console.log("\n8. D-023 · la colegiatura se exige en la transición, no en cada UPDATE");
  afirmar(
    "el CHECK sobre la fila ya no existe",
    (
      await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_constraint
          WHERE conrelid = 'personas'::regclass AND conname = 'colegiatura_medico_obligatoria'`
      )
    ).rows[0].n === 0
  );

  const medicoSin = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM personas
      WHERE es_medico AND (colegiatura IS NULL OR btrim(colegiatura) = '') LIMIT 1`
  );
  if (medicoSin.rowCount) {
    const id = medicoSin.rows[0].id;
    await pool.query("SAVEPOINT antes_de_editar").catch(() => undefined);
    let pudo = false;
    try {
      await pool.query(`UPDATE personas SET chat_aviso_sonoro = chat_aviso_sonoro WHERE id = $1`, [id]);
      pudo = true;
    } catch {
      pudo = false;
    }
    afirmar(`se puede editar la ficha de ${medicoSin.rows[0].nombre} (sin colegiatura)`, pudo);
  } else {
    console.log("   (no hay médicos sin colegiatura en esta base: el caso se probó con los de dev)");
  }

  const unTenant = await pool.query<{ tenant_id: string }>(`SELECT tenant_id FROM personas LIMIT 1`);
  let rechazado = false;
  let mensaje = "";
  try {
    await pool.query(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, estado)
       VALUES ($1, 'Verificador Sin Colegiatura', $2, 'x', true, false, 'activo')`,
      [unTenant.rows[0].tenant_id, `verif.coleg.${Date.now()}@probe.test`]
    );
  } catch (err) {
    rechazado = true;
    mensaje = (err as Error).message;
  }
  afirmar("crear un médico sin colegiatura se rechaza", rechazado);
  afirmar(
    "y el mensaje habla de la colegiatura",
    /colegiatura/i.test(mensaje),
    mensaje.slice(0, 80)
  );

  console.log(`\n${ok} de ${ok + mal}`);
  await pool.end();
  process.exit(mal === 0 ? 0 : 1);
}

void main();
