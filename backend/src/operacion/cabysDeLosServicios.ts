import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";

// ---------------------------------------------------------------------
// EL CÓDIGO CABYS DE CADA SERVICIO — propuesta, no aplicación
// ---------------------------------------------------------------------
//
//   docker exec ubuntu-backend-1 node dist/operacion/cabysDeLosServicios.js \
//     --tenant <uuid> [--aplicar]
//
// Sin `--aplicar` imprime la propuesta servicio por servicio y no escribe
// nada. Ésa es la forma de correrlo: el pedido es **proponer para que
// Miguel revise**, y un código CABYS equivocado en una factura
// electrónica es un error que Hacienda devuelve.
//
// ---------------------------------------------------------------------
// LOS DOS CÓDIGOS, Y POR QUÉ SON DOS
// ---------------------------------------------------------------------
//
// Medido en producción el 12 de diciembre: Medicavet tiene 197 servicios
// y **3 con código** —los tres de radiografías, puestos a mano—. Los
// otros 194 están vacíos.
//
// El catálogo CABYS cargado (20 506 códigos del BCCR) tiene exactamente
// dos que describen lo que hace esta clínica:
//
//   8351000000000  Servicios veterinarios para animales domésticos
//   8612900000300  Servicios de aseo de mascotas (baño, corte de pelo y
//                  uñas, limpieza dental, entre otros)
//
// El primero ya está en uso en los tres servicios que alguien clasificó a
// mano, así que no es una elección nueva: es la que la clínica ya hizo.
//
// NO HAY UN CÓDIGO POR TIPO DE ESTUDIO. La familia 835 tiene tres
// entradas —animales domésticos, ganado, y «n.c.p.»— y nada más fino. Un
// hemograma, una consulta y una cirugía van todos al mismo código, y eso
// no es una simplificación nuestra: es lo que el catálogo tiene.
//
// ---------------------------------------------------------------------
// LA REGLA, Y DÓNDE SE PARTE
// ---------------------------------------------------------------------
//
// La línea de negocio del servicio es la que decide: `grooming` va al
// código de aseo y todo lo demás al veterinario. Es el dato que la
// clínica ya mantiene y el que usan los reportes, así que clasificar por
// él es clasificar una sola vez.
//
// LO QUE NO SE PROPONE SOLO, Y SE LISTA APARTE: los servicios cuyo
// nombre delata que son **un producto, no un servicio** —un medicamento,
// un alimento, una vacuna cobrada como ítem— porque ésos no llevan
// 8351: llevan el CABYS del producto, que depende de cada presentación.
// Proponerles el veterinario sería poner un código cómodo en una factura
// que Hacienda va a mirar.
// ---------------------------------------------------------------------

/** Servicios veterinarios para animales domésticos. */
const VETERINARIO = "8351000000000";
/** Servicios de aseo de mascotas. */
const ASEO = "8612900000300";

/**
 * Palabras que delatan un PRODUCTO facturado como servicio.
 *
 * No clasifica: **saca de la propuesta automática** y lo deja para que
 * alguien lo mire. Que sobren candidatos no cuesta nada; que falte uno
 * cuesta una factura rechazada.
 */
const SUENA_A_PRODUCTO =
  /(aliment|croqueta|concentrado|shampoo|champ(u|ú)|pipeta|collar|correa|juguete|snack|premio|suplemento|vitamina|jeringa|cat[eé]ter|vendaje|gasa)/i;

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

interface Servicio {
  id: string;
  nombre: string;
  linea_negocio: string | null;
  codigo_cabys: string | null;
  precio: string | null;
  activo: boolean;
}

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rowCount === 0) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }

  // LOS DOS CÓDIGOS TIENEN QUE EXISTIR EN EL CATÁLOGO, y se comprueba
  // antes de proponer nada: un código que no está en `fact_cat_cabys` es
  // un código que la factura no va a poder usar, y descubrirlo al
  // facturar es tarde.
  const existen = await pool.query<{ codigo: string; descripcion: string; iva: string }>(
    `SELECT codigo, descripcion, codigo_tarifa_iva_sugerido AS iva
       FROM fact_cat_cabys WHERE codigo = ANY($1::varchar[]) AND activo`,
    [[VETERINARIO, ASEO]]
  );
  if (existen.rowCount !== 2) {
    console.error(
      "Uno de los dos códigos no está en el catálogo CABYS activo. Encontrados: " +
        existen.rows.map((f) => f.codigo).join(", ")
    );
    process.exit(2);
  }
  console.log(`Clínica: ${t.rows[0].nombre}`);
  console.log(aplicar ? "Modo: APLICAR (escribe)" : "Modo: PROPUESTA (no escribe nada)");
  console.log("");
  for (const f of existen.rows) {
    console.log(`  ${f.codigo}  IVA ${f.iva}  ${f.descripcion}`);
  }

  const servicios = await conAlcanceTenant(tenantId, (db) =>
    db.query<Servicio>(
      `SELECT id, nombre, linea_negocio, codigo_cabys, precio::text AS precio, activo
         FROM inv_servicios
        WHERE tenant_id = $1 AND reemplazado_por_id IS NULL
        ORDER BY linea_negocio NULLS LAST, nombre`,
      [tenantId]
    )
  );

  const propuestos: Array<{ s: Servicio; codigo: string }> = [];
  const aRevisar: Servicio[] = [];
  const yaTienen: Servicio[] = [];

  for (const s of servicios.rows) {
    if (s.codigo_cabys && s.codigo_cabys.trim() !== "") {
      yaTienen.push(s);
      continue;
    }
    if (SUENA_A_PRODUCTO.test(s.nombre)) {
      aRevisar.push(s);
      continue;
    }
    propuestos.push({ s, codigo: s.linea_negocio === "grooming" ? ASEO : VETERINARIO });
  }

  console.log("");
  console.log(`Servicios vigentes: ${servicios.rowCount}`);
  console.log(`  ya tienen código ................. ${yaTienen.length}`);
  console.log(`  se les propone uno ............... ${propuestos.length}`);
  console.log(`  quedan para que alguien los mire . ${aRevisar.length}`);
  console.log("");

  const porCodigo = new Map<string, number>();
  for (const p of propuestos) porCodigo.set(p.codigo, (porCodigo.get(p.codigo) ?? 0) + 1);
  for (const [codigo, n] of porCodigo) console.log(`  ${n} → ${codigo}`);

  console.log("");
  console.log("LA PROPUESTA, servicio por servicio:");
  console.log("  linea      codigo propuesto  servicio");
  for (const p of propuestos) {
    console.log(
      `  ${(p.s.linea_negocio ?? "(sin)").padEnd(10)} ${p.codigo}  ${p.s.nombre}`
    );
  }

  if (aRevisar.length > 0) {
    console.log("");
    console.log("SIN PROPUESTA — el nombre suena a producto, y un producto no lleva 8351:");
    for (const s of aRevisar) {
      console.log(`  ${(s.linea_negocio ?? "(sin)").padEnd(10)} ${s.nombre}`);
    }
  }

  if (yaTienen.length > 0) {
    console.log("");
    console.log("YA TENÍAN CÓDIGO — no se tocan:");
    for (const s of yaTienen) console.log(`  ${s.codigo_cabys}  ${s.nombre}`);
  }

  if (!aplicar) {
    console.log("");
    console.log(
      "Propuesta nada más: no se escribió nada. Para aplicarla, --aplicar\n" +
        "(y conviene revisarla antes: un CABYS equivocado lo devuelve Hacienda, no el sistema)."
    );
    await pool.end();
    return;
  }

  // EL IVA VIAJA CON EL CÓDIGO. Poner el CABYS y dejar la tarifa vieja
  // es exactamente el caso que hace que la factura cuadre mal: el
  // catálogo dice qué tarifa le corresponde a cada código y es la que
  // se escribe.
  const ivaDe = new Map(existen.rows.map((f) => [f.codigo, f.iva]));
  let escritos = 0;
  await conAlcanceTenant(tenantId, async (db) => {
    for (const p of propuestos) {
      const r = await db.query(
        `UPDATE inv_servicios
            SET codigo_cabys = $2, codigo_tarifa_iva = COALESCE(codigo_tarifa_iva, $3),
                actualizado_en = now()
          WHERE id = $1 AND (codigo_cabys IS NULL OR btrim(codigo_cabys) = '')`,
        [p.s.id, p.codigo, ivaDe.get(p.codigo) ?? null]
      );
      escritos += r.rowCount ?? 0;
    }
  });
  console.log("");
  console.log(`Aplicado: ${escritos} servicio(s) con su código y su tarifa de IVA.`);
  await pool.end();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
