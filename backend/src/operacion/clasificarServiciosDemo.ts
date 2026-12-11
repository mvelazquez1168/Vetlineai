import { pool } from "../db";

// ---------------------------------------------------------------------
// LA LÍNEA DE NEGOCIO Y EL CABYS DE LOS SERVICIOS IMPORTADOS
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/clasificarServiciosDemo.js --slug <slug> [--aplicar]
//
// Sin `--aplicar` muestra en qué línea caería cada servicio y no escribe
// nada.
//
// ---------------------------------------------------------------------
// POR QUÉ
// ---------------------------------------------------------------------
//
// Los 197 servicios de la clínica de demostración entraron por la
// importación desde Digital Vet, que no trae línea de negocio: todos
// quedaron en «consulta». Así, «2 RX IMAGENES DIAGNOSTICAS» y
// «ULTRASONIDO EMERGENCIA (FAST)» cuentan como consulta, y el reporte
// de rentabilidad por línea —que es de los primeros que mira un
// dueño— no dice nada: una sola barra con el 100%.
//
// Tampoco traen CABYS, y sin CABYS no se pueden facturar.
//
// ---------------------------------------------------------------------
// SE CLASIFICA POR EL NOMBRE, Y SE DICE
// ---------------------------------------------------------------------
//
// No hay otro dato: el nombre es todo lo que dejó la importación. Las
// reglas de abajo son palabras del nombre, sin tildes ni mayúsculas, y
// **el orden importa**: «CONSULTA+RX+PROCEDIMIENTO» es imagen, no
// consulta, porque lo que encarece ese servicio es la radiografía.
//
// Lo que no coincide con ninguna regla se queda en «consulta», que es
// donde ya estaba: no se inventa una línea para que la lista se vea
// completa. El ensayo imprime cuántos quedaron así.
//
// ESTO NO SE LE CORRE A MEDICAVET sin que alguien de la clínica revise
// la clasificación servicio por servicio. Una línea de negocio mal
// puesta en una clínica real le ensucia los reportes de verdad, y el
// guion aborta si el slug no es de demostración.
// ---------------------------------------------------------------------

const SLUGS_PERMITIDOS = ["clinica-demo-vetline", "clinica-all-pets"];

// UN SOLO CABYS PARA LOS 197, POR DECISIÓN DE MIGUEL (7/12). Es del
// catálogo oficial y es cierto para todos: «servicios veterinarios para
// animales domésticos». Clasificar el CABYS servicio por servicio no
// aporta nada en una clínica de demostración, y la tarifa sale igual de
// la fila del catálogo, nunca de este archivo.
//
// QUEDA ANOTADO: el aseo de mascotas tiene su propio código
// (8612900000300) y paga 13%, no 4%. En una clínica real con grooming
// hay que separarlo. Acá no, a propósito.
const CABYS_SERVICIOS = "8351000000000";

interface Regla {
  linea: string;
  palabras: string[];
}

// El orden ES la prioridad.
const REGLAS: Regla[] = [
  {
    linea: "imagen",
    palabras: ["rx", "radiograf", "ultrasonid", "ecograf", "endoscop", "tomograf",
               "imagenes diagnosticas", "doppler", "ecocardio"],
  },
  {
    linea: "laboratorio",
    palabras: ["hemograma", "bioquimic", "urianalisis", "uroanalisis", "orina", "copro",
               "citolog", "perfil", "laboratorio", "vetlab", "albeitar", "test ", "snap",
               "cultivo", "raspado", "koh", "elisa", "pcr", "histopat", "inmunohisto",
               "cortisol", "t4 ", "progesterona", "biopsia", "frotis", "antibiograma",
               "hemoparasit", "serolog", "gases", "electrolit"],
  },
  {
    linea: "cirugia",
    palabras: ["cirug", "quirurg", "castra", "orquiect", "ovariohister", "ovh", "esteriliz",
               "nefrect", "mastect", "extirp", "laparot", "piometra", "hernia", "amputa",
               "cesarea", "anestesia", "fistula", "sutura", "osteosintesis", "enucleac",
               "dental", "odontovet", "profilaxis", "extraccion"],
  },
  {
    linea: "hospitalizacion",
    palabras: ["hospitaliz", "internamiento", "dia de hospital", "fluidoterapia", "uci",
               "oxigeno", "observacion 24"],
  },
  {
    linea: "vacunacion",
    palabras: ["vacuna", "antirrab", "refuerzo", "desparasit", "quintuple", "sextuple",
               "octuple", "triple felina", "leucemia felina", "bordetella", "microchip"],
  },
  {
    linea: "grooming",
    palabras: ["grooming", "bano ", "bano,", "estetica", "deslanad", "corte de pelo",
               "corte de unas", "spa ", "limpieza de oidos", "unas"],
  },
  {
    linea: "hotel",
    palabras: ["hotel", "pension", "guarderia", "hospedaje"],
  },
  {
    linea: "farmacia",
    palabras: ["aplicacion de", "inyecc", "suero ", "medicament", "receta"],
  },
];

/**
 * LAS PALABRAS DEL GROOMING, EXPORTADAS, porque hay un segundo lector.
 *
 * El reporte de grooming (`reporteGroomingDatos.ts`) tiene que reconocer
 * lo mismo que este clasificador: en Medicavet los 197 servicios siguen
 * en «consulta» —este guion no se le corre a una clínica real sin que
 * alguien revise servicio por servicio— y el nombre es el único dato que
 * dejó la importación.
 *
 * Se exporta la lista en vez de copiarla allá: dos listas de palabras
 * que hoy coinciden son dos listas que un día no, y la divergencia no
 * rompe nada visible —el reporte simplemente deja de contar un servicio
 * nuevo—.
 */
export const PALABRAS_GROOMING: readonly string[] =
  REGLAS.find((r) => r.linea === "grooming")!.palabras;

/** Minúsculas y sin tildes: el catálogo importado mezcla las dos formas. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    // El rango se escribe escapado: son marcas combinantes, invisibles
    // en el editor, y un archivo donde no se ven es un archivo donde
    // cualquiera las borra sin notarlo.
    .replace(/[\u0300-\u036f]/g, "");
}

function clasificar(nombre: string): Regla | null {
  const n = normalizar(nombre);
  for (const r of REGLAS) {
    if (r.palabras.some((p) => n.includes(p))) return r;
  }
  return null;
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

export interface ResultadoServicios {
  total: number;
  conCabys: number;
  cambiaronDeLinea: number;
  porLinea: Array<{ linea: string; n: number }>;
  sinRegla: number;
}

/**
 * Le pone el CABYS a todos los servicios y la línea de negocio a los que
 * el nombre deja reconocer. Idempotente. La llama también el seed de la
 * clínica de demostración, para que volver a correrlo deje el catálogo
 * igual de clasificado.
 */
export async function clasificarServicios(
  db: Ejecutor,
  tenantId: string
): Promise<ResultadoServicios> {
  const tarifa = await db.query<{ t: string | null }>(
    `SELECT codigo_tarifa_iva_sugerido AS t FROM fact_cat_cabys WHERE codigo = $1`,
    [CABYS_SERVICIOS]
  );
  if (!tarifa.rows[0]?.t) {
    throw new Error(`El CABYS ${CABYS_SERVICIOS} no está en fact_cat_cabys.`);
  }

  const servicios = await db.query<{ id: string; nombre: string; linea_negocio: string | null }>(
    `SELECT id, nombre, linea_negocio FROM inv_servicios WHERE tenant_id = $1 ORDER BY nombre`,
    [tenantId]
  );

  const cuenta = new Map<string, number>();
  let cambiaron = 0;
  let sinRegla = 0;

  for (const s of servicios.rows) {
    const r = clasificar(s.nombre);
    const linea = r ? r.linea : s.linea_negocio ?? "consulta";
    if (!r) sinRegla++;
    cuenta.set(linea, (cuenta.get(linea) ?? 0) + 1);
    if (s.linea_negocio !== linea) cambiaron++;
    // EL CABYS VA PARA TODOS, la línea solo cuando el nombre la delata.
    await db.query(
      `UPDATE inv_servicios
          SET linea_negocio = $2, codigo_cabys = $3, codigo_tarifa_iva = $4
        WHERE id = $1`,
      [s.id, linea, CABYS_SERVICIOS, tarifa.rows[0].t]
    );
  }

  const con = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM inv_servicios
      WHERE tenant_id = $1 AND codigo_cabys IS NOT NULL AND codigo_tarifa_iva IS NOT NULL`,
    [tenantId]
  );

  return {
    total: servicios.rows.length,
    conCabys: con.rows[0].n,
    cambiaronDeLinea: cambiaron,
    sinRegla,
    porLinea: [...cuenta.entries()].sort().map(([linea, n]) => ({ linea, n })),
  };
}

// --- El comando -------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const slug = argumento("slug");
  const aplicar = argumento("aplicar") !== null;
  if (!slug || !SLUGS_PERMITIDOS.includes(slug)) {
    console.log(`ABORTA: --slug tiene que ser una clínica de demostración (${SLUGS_PERMITIDOS.join(", ")}).`);
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`, [slug]);
  if (t.rows.length !== 1) {
    console.log(`ABORTA: ${t.rows.length} clínicas con el slug «${slug}».`);
    process.exit(1);
  }
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})`);

  if (!aplicar) {
    const s = await pool.query<{ nombre: string; linea_negocio: string | null }>(
      `SELECT nombre, linea_negocio FROM inv_servicios WHERE tenant_id = $1 ORDER BY nombre`,
      [t.rows[0].id]
    );
    const cuenta = new Map<string, number>();
    let sin = 0;
    for (const x of s.rows) {
      const r = clasificar(x.nombre);
      if (!r) sin++;
      const l = r ? r.linea : x.linea_negocio ?? "consulta";
      cuenta.set(l, (cuenta.get(l) ?? 0) + 1);
    }
    console.log(`Servicios: ${s.rows.length}`);
    [...cuenta.entries()].sort().forEach(([l, n]) => console.log(`   ${l.padEnd(16)} ${n}`));
    console.log(`   (sin regla, se quedan donde están): ${sin}`);
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const r = await clasificarServicios(pool, t.rows[0].id);
  console.log(`Servicios: ${r.total}`);
  r.porLinea.forEach((x) => console.log(`   ${x.linea.padEnd(16)} ${x.n}`));
  console.log(`   (sin regla, se quedaron donde estaban): ${r.sinRegla}`);
  console.log(`Cambiaron de línea: ${r.cambiaronDeLinea}`);
  console.log(`Con CABYS y tarifa: ${r.conCabys} de ${r.total}`);
  await pool.end();
}

if (require.main === module) {
  void main();
}
