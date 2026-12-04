// Carga un documento legal COMO BORRADOR, leyendo el texto de su
// archivo en `docs/legal/`.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/cargar_borrador_legal.ts politica_privacidad \
//     docs/legal/borrador-politica-privacidad-2026-12-04.md 2.0
//
// ---------------------------------------------------------------------
// POR QUÉ UN GUION Y NO UN «INSERT» A MANO
// ---------------------------------------------------------------------
//
// Porque el texto tiene que ser **el mismo** que el del archivo revisable
// en el repositorio. Un `INSERT` escrito a mano en una consola crea una
// segunda versión del texto legal que nadie puede comparar con la
// primera, y el día que alguien corrija una frase en el archivo, la base
// se queda con la vieja sin que nada lo note.
//
// El archivo delimita el texto que de verdad va a la base con dos
// marcas. Todo lo que está fuera de ellas —la advertencia de que es un
// borrador, las notas de «⚠ confirmar»— es para quien lo revisa, no para
// el documento publicado.
//
// NO PUBLICA NADA. Escribe con `es_borrador = true`, así que el endpoint
// público sigue devolviendo la versión vigente. Publicarlo es una
// decisión de una persona, en la pantalla.
import { readFileSync } from "fs";
import { pool } from "../db";

const INICIO = "---8<--- INICIO DEL TEXTO ---8<---";
const FIN = "---8<--- FIN DEL TEXTO ---8<---";

const TIPOS = ["terminos_condiciones", "politica_privacidad"];

/** El salto de línea, declarado: escribirlo dentro de una plantilla de
 *  texto rompe el archivo, y ya pasó. */
const SALTO = String.fromCharCode(10);

export function textoDelArchivo(contenido: string): string {
  const i = contenido.indexOf(INICIO);
  const f = contenido.indexOf(FIN);
  if (i === -1 || f === -1 || f < i) {
    throw new Error(
      `El archivo no trae las marcas «${INICIO}» y «${FIN}». Sin ellas no se sabe qué parte es el ` +
        "documento y qué parte son las notas para quien lo revisa."
    );
  }
  const texto = contenido.slice(i + INICIO.length, f).trim();
  if (texto.length < 200) {
    throw new Error("El texto entre las marcas es demasiado corto: revise el archivo.");
  }
  return texto;
}

async function main(): Promise<void> {
  const [tipo, archivo, version] = process.argv.slice(2);
  if (!tipo || !archivo || !version) {
    console.error(
      [
        "Uso: cargar_borrador_legal.ts <tipo> <archivo> <version>",
        `  tipo: ${TIPOS.join(" | ")}`,
        "  archivo: una ruta, o «-» para leerlo de la entrada estándar",
      ].join("\n")
    );
    process.exit(1);
  }
  if (!TIPOS.includes(tipo)) {
    console.error(`Tipo inválido: ${tipo}. Los válidos son ${TIPOS.join(", ")}.`);
    process.exit(1);
  }

  // `-` SIGNIFICA ENTRADA ESTÁNDAR, y es la forma que de verdad se usa:
  // la imagen de producción no lleva `docs/` dentro, así que el archivo
  // se le pasa por una tubería desde el repositorio. Sin esto habría que
  // copiar el texto a mano dentro del contenedor, que es exactamente la
  // segunda copia que este guion existe para evitar.
  const crudo =
    archivo === "-" ? readFileSync(0, "utf8") : readFileSync(archivo, "utf8");
  const texto = textoDelArchivo(crudo);

  // ---------------------------------------------------------------
  // MODO «--sql»: imprime el INSERT y no toca ninguna base.
  //
  // Existe porque la imagen de producción NO lleva los guiones: el
  // build compila `src` sin `src/scripts`, así que `dist/scripts` no
  // existe y este archivo no se puede correr allá. Y la base de
  // producción no se alcanza desde acá sin abrir el grupo de
  // seguridad, que está prohibido.
  //
  // Entonces el camino es: este guion extrae el texto del archivo
  // —que sigue siendo la única fuente— y emite el SQL, que viaja por
  // la misma tubería de psql que todo lo demás. La alternativa era
  // copiar el texto legal a mano dentro de una consola, que es
  // justamente la segunda copia que esto evita.
  // ---------------------------------------------------------------
  if (process.env.SOLO_SQL === "1") {
    const comillado = texto.replace(/'/g, "''");
    console.log(
      [
        `INSERT INTO documentos_legales (tipo, contenido, version, activo, es_borrador)`,
        `VALUES ('${tipo}', '${comillado}', '${version}', false, true)`,
        `ON CONFLICT (tipo) WHERE es_borrador`,
        `DO UPDATE SET contenido = EXCLUDED.contenido, version = EXCLUDED.version,`,
        `              fecha_publicacion = now();`,
      ].join(SALTO)
    );
    return;
  }

  const r = await pool.query<{ id: string; version: string }>(
    `INSERT INTO documentos_legales (tipo, contenido, version, activo, es_borrador)
     VALUES ($1, $2, $3, false, true)
     ON CONFLICT (tipo) WHERE es_borrador
     DO UPDATE SET contenido = EXCLUDED.contenido, version = EXCLUDED.version,
                   fecha_publicacion = now()
     RETURNING id, version`,
    [tipo, texto, version]
  );

  const vigente = await pool.query<{ version: string }>(
    `SELECT version FROM documentos_legales WHERE tipo = $1 AND activo`,
    [tipo]
  );

  console.log(
    `Borrador de ${tipo} guardado (versión ${r.rows[0].version}, ${texto.length} caracteres).`
  );
  console.log(
    `La versión vigente sigue siendo la ${vigente.rows[0]?.version ?? "(ninguna)"}: ` +
      "el borrador NO rige."
  );
  await pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
