import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { normalizar, soloDigitos } from "./digitalVetMaestros";

// ---------------------------------------------------------------------
// EL TIPO DE IDENTIFICACIÓN DE LOS PROVEEDORES, Y LOS QUE ESTÁN DOS VECES
//
//   node dist/operacion/tipoIdentificacionProveedores.js \
//     --slug medicavet [--aplicar]
//
// Sin `--aplicar` no escribe nada: da el informe y se va.
//
// ---------------------------------------------------------------------
// POR QUÉ FALTABA
// ---------------------------------------------------------------------
//
// El importador de proveedores del 8 de diciembre **no escribió** el
// tipo, y fue a propósito: `inv_proveedores.tipo_identificacion` es
// `varchar(2)` —espera el código de Hacienda, el mismo vocabulario de
// las tablas `fact_`— y mi primera versión escribía la palabra
// «juridica», que reventó con «value too long for type character
// varying(2)». Los 40 proveedores que ya existían tenían la columna
// vacía, así que no había convención establecida y poner un código del
// que no estaba seguro habría sido inventar una.
//
// Ahora el código se deduce del formato del número, que en Costa Rica lo
// determina sin ambigüedad:
//
//   01  física     9 dígitos
//   02  jurídica   10 dígitos que empiezan con 3
//   03  DIMEX      11 o 12 dígitos
//   04  NITE       10 dígitos que NO empiezan con 3
//
// Lo que no encaja en ninguno de los cuatro **no se escribe**: se
// reporta. Un código equivocado en la cédula de un proveedor hace que
// Hacienda rechace la factura de compra en enero, y un rechazo es más
// caro que un campo vacío.
//
// ---------------------------------------------------------------------
// Y LOS DUPLICADOS, QUE NO SE UNIFICAN ACÁ
// ---------------------------------------------------------------------
//
// Miguel pidió revisar si «CORIVET S.A» y «CR CORIVET S.A» son el mismo,
// y pidió explícitamente **no unificarlos**. Así que esto los lista y
// nada más: compara por identificación en dígitos —que es el criterio
// que no se puede discutir— y además por nombre normalizado quitando los
// sufijos de sociedad, que es el que encontró este par.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

/**
 * El código de Hacienda del tipo de identificación, deducido del formato.
 *
 * Devuelve `null` cuando el número no encaja en ninguno de los cuatro:
 * ahí no se adivina.
 */
export function codigoDeIdentificacionCR(digitos: string | null): string | null {
  if (!digitos) return null;
  if (digitos.length === 9) return "01";
  if (digitos.length === 10) return digitos.startsWith("3") ? "02" : "04";
  if (digitos.length === 11 || digitos.length === 12) return "03";
  return null;
}

const ETIQUETA: Record<string, string> = {
  "01": "física",
  "02": "jurídica",
  "03": "DIMEX",
  "04": "NITE",
};

/**
 * El nombre sin lo que distingue a una sociedad de otra forma de
 * escribir la misma. «CORIVET S.A» y «CR CORIVET S.A» NO quedan iguales
 * con esto —el «CR» de adelante los separa— y está bien: el objetivo no
 * es decidir, es juntar los candidatos para que Miguel decida.
 */
function nucleoDelNombre(nombre: string): string {
  return normalizar(nombre)
    .replace(/\b(s\.?\s?a\.?|sa|srl|s\.?r\.?l\.?|ltda|limitada|sociedad anonima)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

interface Proveedor {
  id: string;
  nombre: string;
  numero_identificacion: string | null;
  tipo_identificacion: string | null;
}

async function main(): Promise<void> {
  const slug = argumento("slug") ?? "medicavet";
  const aplicar = argumento("aplicar") !== null;

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`,
    [slug]
  );
  if (t.rowCount === 0) {
    console.error(`No existe la clínica «${slug}».`);
    process.exit(1);
  }
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})\n`);

  await conAlcanceTenant(t.rows[0].id, async (db) => {
    const r = await db.query<Proveedor>(
      `SELECT id, nombre, numero_identificacion, tipo_identificacion
         FROM inv_proveedores ORDER BY nombre`
    );
    console.log(`Proveedores: ${r.rowCount}`);

    const porEscribir: Array<{ id: string; nombre: string; codigo: string; numero: string }> = [];
    const sinNumero: string[] = [];
    const noEncaja: Array<{ nombre: string; numero: string }> = [];
    const yaTenia: string[] = [];

    for (const p of r.rows) {
      const digitos = soloDigitos(p.numero_identificacion);
      if (!digitos) {
        sinNumero.push(p.nombre);
        continue;
      }
      const codigo = codigoDeIdentificacionCR(digitos);
      if (!codigo) {
        noEncaja.push({ nombre: p.nombre, numero: p.numero_identificacion ?? "" });
        continue;
      }
      if (p.tipo_identificacion === codigo) {
        yaTenia.push(p.nombre);
        continue;
      }
      porEscribir.push({ id: p.id, nombre: p.nombre, codigo, numero: digitos });
    }

    console.log(`\nPOR ESCRIBIR: ${porEscribir.length}`);
    for (const c of ["01", "02", "03", "04"]) {
      const n = porEscribir.filter((x) => x.codigo === c).length;
      if (n > 0) console.log(`   ${c} ${ETIQUETA[c].padEnd(10)} ${n}`);
    }
    console.log(`YA lo tenían bien: ${yaTenia.length}`);
    console.log(`SIN número de identificación: ${sinNumero.length}`);
    for (const n of sinNumero) console.log(`   ${n}`);
    if (noEncaja.length > 0) {
      console.log(`\nEL NÚMERO NO ENCAJA EN NINGÚN FORMATO — no se escribe nada: ${noEncaja.length}`);
      for (const x of noEncaja) {
        console.log(`   ${x.nombre.padEnd(34)} «${x.numero}» (${soloDigitos(x.numero)?.length ?? 0} dígitos)`);
      }
    }

    // -----------------------------------------------------------------
    // LOS QUE PODRÍAN ESTAR DOS VECES. No se unifican: se listan.
    // -----------------------------------------------------------------
    console.log(`\n--- POSIBLES DUPLICADOS (no se unifica nada) ---`);

    const porCedula = new Map<string, Proveedor[]>();
    const porNucleo = new Map<string, Proveedor[]>();
    for (const p of r.rows) {
      const d = soloDigitos(p.numero_identificacion);
      if (d) porCedula.set(d, [...(porCedula.get(d) ?? []), p]);
      const n = nucleoDelNombre(p.nombre);
      if (n) porNucleo.set(n, [...(porNucleo.get(n) ?? []), p]);
    }

    let pares = 0;
    for (const [d, lista] of porCedula) {
      if (lista.length < 2) continue;
      pares += 1;
      console.log(`   MISMA IDENTIFICACIÓN «${d}»: ${lista.map((x) => x.nombre).join("  |  ")}`);
    }
    for (const [n, lista] of porNucleo) {
      if (lista.length < 2) continue;
      // Si ya salieron por identificación, no se repiten.
      const cedulas = new Set(lista.map((x) => soloDigitos(x.numero_identificacion) ?? ""));
      if (cedulas.size === 1 && [...cedulas][0] !== "") continue;
      pares += 1;
      console.log(
        `   MISMO NOMBRE «${n}»: ${lista
          .map((x) => `${x.nombre} [${x.numero_identificacion ?? "sin cédula"}]`)
          .join("  |  ")}`
      );
    }

    // EL PAR QUE MIGUEL NOMBRÓ, buscado por su nombre y no por la regla,
    // para poder contestar su pregunta con el dato y no con un «no
    // apareció».
    const corivet = r.rows.filter((p) => normalizar(p.nombre).includes("corivet"));
    if (corivet.length > 0) {
      console.log(`\n   CORIVET, lo que hay:`);
      for (const p of corivet) {
        const d = soloDigitos(p.numero_identificacion);
        console.log(
          `      «${p.nombre}»  cédula «${p.numero_identificacion ?? "(vacía)"}»  ` +
            `dígitos «${d ?? "(ninguno)"}»  núcleo «${nucleoDelNombre(p.nombre)}»`
        );
      }
      const digitos = new Set(corivet.map((p) => soloDigitos(p.numero_identificacion) ?? ""));
      console.log(
        `      VEREDICTO POR DÍGITOS: ${
          digitos.size === 1 && [...digitos][0] !== ""
            ? "la MISMA identificación — son el mismo proveedor"
            : digitos.has("")
              ? "no se puede decidir: al menos uno no tiene identificación"
              : "identificaciones DISTINTAS — por este criterio NO son el mismo"
        }`
      );
    }
    if (pares === 0) console.log(`   ningún par por identificación ni por nombre.`);

    if (!aplicar) {
      console.log(`\nNada se escribió. Para aplicarlo: --aplicar`);
      return;
    }

    let hechos = 0;
    for (const c of porEscribir) {
      await db.query(`UPDATE inv_proveedores SET tipo_identificacion = $2 WHERE id = $1`, [
        c.id,
        c.codigo,
      ]);
      hechos += 1;
    }
    console.log(`\nESCRITOS: ${hechos}`);

    const despues = await db.query<{ tipo: string | null; n: number }>(
      `SELECT tipo_identificacion AS tipo, count(*)::int AS n
         FROM inv_proveedores GROUP BY 1 ORDER BY n DESC`
    );
    console.log(`Cómo quedó:`);
    for (const f of despues.rows) {
      console.log(
        `   ${(f.tipo ?? "(vacío)").padEnd(8)} ${String(f.n).padStart(4)}  ${
          f.tipo ? ETIQUETA[f.tipo] ?? "¿?" : ""
        }`
      );
    }
  });

  await pool.end();
}

void main();
