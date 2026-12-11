// ---------------------------------------------------------------------
// UN SOLO CATÁLOGO DE RAZAS — pedido de Miguel del 10 de diciembre
//
//   node dist/operacion/unificarRazasDePacientes.js --tenant <id|nombre>
//   node dist/operacion/unificarRazasDePacientes.js --tenant <id|nombre> --aplicar
//
// Sin `--aplicar` no escribe nada: cuenta cuántas razas distintas hay,
// cuántas casan con el catálogo y por qué criterio, y lista las que no.
// ---------------------------------------------------------------------
//
// LA FUENTE ES LA DE VETLINE AI, y no es una elección de hoy: es la
// tabla `razas` que usan las predisposiciones raciales del agente, la
// misma que `raza_visible()` prefiere sobre el texto libre desde la
// migración 255. Lo que falta no es el catálogo: es que los pacientes
// importados lo señalen.
//
// NO SE INVENTAN RAZAS. Lo que no tiene equivalente se queda con su
// texto tal cual, se cuenta y se lista. `raza_visible(raza_id, raza)`
// ya muestra el texto libre cuando no hay `raza_id`, así que un paciente
// sin equivalente no pierde nada: sigue diciendo lo que decía.
//
// LOS CUATRO CRITERIOS, EN ORDEN. Cada fila dice por cuál entró, porque
// «casó» sin decir cómo no se puede revisar:
//
//   1. **exacto**: el nombre normalizado —sin tildes, sin mayúsculas,
//      sin signos— es igual al del catálogo;
//   2. **alias**: está en la tabla de sinónimos que ya existe para los
//      documentos del agente (`razas_alias_documento`). Es la misma
//      pregunta —«¿qué raza es esto que está escrito distinto?»— y
//      tener dos listas de sinónimos sería tener dos respuestas;
//   3. **mestizo**: cualquier cosa que empiece con «mestizo» va a la
//      fila «Mestizo» de su especie;
//   4. **contenido**: uno contiene al otro («YORKSHIRE» dentro de
//      «Yorkshire Terrier»). Es el criterio más flojo y por eso va
//      último, y por eso el ensayo lo lista aparte: es el que alguien
//      tiene que mirar antes de aplicar.
//
// La especie manda: una raza canina nunca casa con una felina, aunque
// el nombre se parezca.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";

/** Minúsculas, sin tildes y sin signos: «YORKSHIRE  TERRIER» y «yorkshire-terrier» son lo mismo. */
export function normalizarRaza(s: string): string {
  return s
    .normalize("NFD")
    // El rango se escribe escapado a propósito: son marcas combinantes,
    // invisibles en el editor.
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

/** La especie del paciente, como la nombra el catálogo de razas. */
const ESPECIE_DEL_CATALOGO: Record<string, string> = {
  canino: "canina",
  canina: "canina",
  perro: "canina",
  felino: "felina",
  felina: "felina",
  gato: "felina",
};

type Criterio = "exacto" | "alias" | "mestizo" | "contenido";

function argumento(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const quien = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");
  if (!quien) {
    console.error("Falta --tenant <id o nombre>");
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE id::text = $1 OR nombre = $1 OR slug = $1`,
    [quien]
  );
  if (t.rows.length === 0) {
    console.error(`No encontré la clínica «${quien}».`);
    process.exit(1);
  }
  const { id: tenantId, nombre } = t.rows[0];
  console.log(`Clínica: ${nombre}`);
  console.log(aplicar ? "Modo: APLICAR\n" : "Modo: ENSAYO (no escribe nada)\n");

  await conAlcanceTenant(tenantId, async (db) => {
    // --- el catálogo, por especie ---------------------------------
    const catalogo = (
      await db.query<{ id: string; especie: string; nombre: string }>(
        `SELECT id, especie, nombre FROM razas`
      )
    ).rows;
    console.log(`Catálogo de Vetline Ai: ${catalogo.length} razas.`);

    // --- los sinónimos que ya existen -----------------------------
    //
    // `razas_alias_documento` se hizo para encontrar la raza dentro de
    // los documentos del agente. La pregunta es la misma, así que la
    // lista es la misma: dos listas de sinónimos son dos respuestas
    // distintas a «¿qué raza es esto?».
    // NO HAY TABLA DE SINONIMOS, y conviene decir por que.
    //
    // La primera version de este guion reusaba `razas_alias_documento`
    // creyendo que guardaba sinonimos de raza. No: esa tabla liga una
    // raza a la SECCION de un documento del agente —tiene `raza_id`,
    // `documento_id`, `titulo_seccion` y `nota`, y ninguna columna de
    // alias—. Lo supuse por el nombre y me equivoque.
    //
    // Asi que quedan tres criterios: exacto, mestizo y contenido. Si
    // hiciera falta una lista de sinonimos de verdad, hay que crearla,
    // y eso es trabajo aparte con alguien de la clinica mirandola.
    const alias = new Map<string, string>();

    // --- los pacientes con raza escrita y sin ligar ----------------
    const pacientes = (
      await db.query<{ id: string; especie: string | null; raza: string }>(
        `SELECT id, especie, raza
           FROM pacientes
          WHERE tenant_id = $1
            AND raza_id IS NULL
            AND NULLIF(btrim(COALESCE(raza, '')), '') IS NOT NULL`,
        [tenantId]
      )
    ).rows;

    const distintas = new Set(pacientes.map((p) => `${p.especie ?? "?"}|${normalizarRaza(p.raza)}`));
    console.log(`\nPacientes con raza escrita y sin ligar: ${pacientes.length}`);
    console.log(`Razas distintas (especie + texto): ${distintas.size}`);

    // --- el cruce ---------------------------------------------------
    const porCriterio: Record<Criterio, number> = {
      exacto: 0,
      alias: 0,
      mestizo: 0,
      contenido: 0,
    };
    const ligar: Array<{ id: string; razaId: string }> = [];
    const porContenido = new Map<string, number>();
    const sinEquivalente = new Map<string, number>();

    for (const p of pacientes) {
      const especie = ESPECIE_DEL_CATALOGO[normalizarRaza(p.especie ?? "")];
      const texto = normalizarRaza(p.raza);
      if (!especie || !texto) {
        sinEquivalente.set(
          `${p.especie ?? "sin especie"} · ${p.raza}`,
          (sinEquivalente.get(`${p.especie ?? "sin especie"} · ${p.raza}`) ?? 0) + 1
        );
        continue;
      }
      const candidatas = catalogo.filter((r) => r.especie === especie);

      let razaId: string | undefined;
      let criterio: Criterio | undefined;

      const exacto = candidatas.find((r) => normalizarRaza(r.nombre) === texto);
      if (exacto) {
        razaId = exacto.id;
        criterio = "exacto";
      }
      if (!razaId) {
        const porAlias = alias.get(texto);
        // El alias tiene que ser de la MISMA especie: la tabla de
        // documentos no la guarda, así que se comprueba contra el
        // catálogo antes de usarlo.
        if (porAlias && candidatas.some((r) => r.id === porAlias)) {
          razaId = porAlias;
          criterio = "alias";
        }
      }
      if (!razaId && texto.startsWith("mestizo")) {
        const mestizo = candidatas.find((r) => normalizarRaza(r.nombre).startsWith("mestizo"));
        if (mestizo) {
          razaId = mestizo.id;
          criterio = "mestizo";
        }
      }
      if (!razaId) {
        // El más flojo, y el único que se lista para que alguien lo
        // mire: se exige al menos cuatro letras para que «mix» no
        // termine adentro de cualquier cosa.
        // SOLO EN UNA DIRECCION: el TEXTO contiene al nombre del
        // catalogo, nunca al reves.
        //
        // El ensayo del 11 de diciembre mostro por que. Al reves, el
        // guion proponia «Pastor Belga» → «Pastor Belga Malinois» y
        // «Exotico» → «Exotico de Pelo Corto»: AGREGAN informacion que
        // el dato no tiene. Un Pastor Belga puede ser Groenendael,
        // Tervueren, Laekenois o Malinois, y afirmar cual es inventarlo
        // en el expediente.
        //
        // En esta direccion solo se GENERALIZA —«Caniche Toy» →
        // «Caniche», «Collie de pelo largo» → «Collie»—, que es perder
        // detalle, no inventarlo. El texto original queda en la columna
        // `raza` de todos modos.
        const contenido =
          texto.length >= 4
            ? candidatas.find((r) => {
                const n = normalizarRaza(r.nombre);
                return n.length >= 4 && texto.includes(n);
              })
            : undefined;
        if (contenido) {
          razaId = contenido.id;
          criterio = "contenido";
          porContenido.set(`${p.raza}  →  ${contenido.nombre}`, (porContenido.get(`${p.raza}  →  ${contenido.nombre}`) ?? 0) + 1);
        }
      }

      if (razaId && criterio) {
        porCriterio[criterio] += 1;
        ligar.push({ id: p.id, razaId });
      } else {
        const clave = `${p.especie ?? "sin especie"} · ${p.raza}`;
        sinEquivalente.set(clave, (sinEquivalente.get(clave) ?? 0) + 1);
      }
    }

    console.log("\nCómo casó cada paciente:");
    console.log(`  exacto ..... ${porCriterio.exacto}`);
    console.log(`  sinónimo ... ${porCriterio.alias}`);
    console.log(`  mestizo .... ${porCriterio.mestizo}`);
    console.log(`  contenido .. ${porCriterio.contenido}   ← el criterio flojo, revisar`);
    console.log(`  SIN equivalente: ${pacientes.length - ligar.length} pacientes` +
      `, ${sinEquivalente.size} razas distintas`);

    if (porContenido.size > 0) {
      console.log("\nLo que casó por contenido (revisar antes de aplicar):");
      for (const [par, n] of [...porContenido.entries()].sort((a, b) => b[1] - a[1])) {
        console.log(`  ${n.toString().padStart(4)} × ${par}`);
      }
    }

    if (sinEquivalente.size > 0) {
      console.log("\nSin equivalente — SE QUEDAN COMO ESTÁN (las 30 más frecuentes):");
      for (const [raza, n] of [...sinEquivalente.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
        console.log(`  ${n.toString().padStart(4)} × ${raza}`);
      }
    }

    if (!aplicar) {
      console.log(`\nEnsayo: no se escribió nada. Con --aplicar se ligan ${ligar.length} pacientes.`);
      return;
    }

    // SE ESCRIBE `raza_id` Y NADA MÁS. La columna `raza` con el texto
    // original NO se toca: es el respaldo, y es lo que `raza_visible()`
    // muestra si alguna vez hay que deshacer esto.
    const r = await db.query(
      `UPDATE pacientes p
          SET raza_id = l.raza_id
         FROM unnest($2::uuid[], $3::uuid[]) AS l(paciente_id, raza_id)
        WHERE p.id = l.paciente_id
          AND p.tenant_id = $1
          -- Otra vez la condición: entre el ensayo y el UPDATE pudo
          -- entrar un paciente nuevo o alguien pudo elegir su raza a
          -- mano. Lo que ya tiene raza ligada no se pisa.
          AND p.raza_id IS NULL`,
      [tenantId, ligar.map((l) => l.id), ligar.map((l) => l.razaId)]
    );
    console.log(`\nLigados: ${r.rowCount ?? 0} pacientes. El texto original queda como estaba.`);
  });

  await pool.end();
}

void main().catch((e) => {
  console.error("ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
