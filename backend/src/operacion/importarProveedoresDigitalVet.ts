import { readFileSync } from "fs";
import { pool } from "../db";
import { leerCsv, normalizar, sinDato, soloDigitos } from "./digitalVetMaestros";

// ---------------------------------------------------------------------
// EL MAESTRO DE PROVEEDORES DE DIGITAL VET
//
//   node dist/operacion/importarProveedoresDigitalVet.js \
//     --archivo <ruta.csv> --slug medicavet [--aplicar]
//
// Sin `--aplicar` no escribe nada: da el informe y se va.
//
// Corre ANTES del importador de costos: ese liga cada producto con su
// proveedor por nombre, y para ligarlo el proveedor tiene que existir.
//
// ---------------------------------------------------------------------
// CÓMO SE RECONOCE UN PROVEEDOR QUE YA ESTÁ
// ---------------------------------------------------------------------
//
//   1. Por la **identificación**, comparando solo los dígitos. En el
//      archivo la misma clase de cédula viene escrita de dos maneras
//      —«3-101282463» y «3-101-067666»—, así que comparar el texto
//      crudo crearía dos proveedores para una sola empresa.
//   2. Si no hay identificación, por el **nombre normalizado**.
//
// Nunca se crea uno que ya exista, y lo que ya está se completa: si el
// proveedor estaba sin teléfono y el archivo lo trae, se llena; lo que
// el archivo no trae no borra lo que había.
//
// ---------------------------------------------------------------------
// «ND» NO ES UN NOMBRE
// ---------------------------------------------------------------------
//
// Digital Vet escribe «ND» donde no hay dato, y la primera fila del
// archivo tiene `nombre = ND` y sin identificación: es un proveedor sin
// ningún dato. **No se crea**, se reporta. Un proveedor llamado «ND» en
// el catálogo es peor que un proveedor que falta: aparece en los
// selectores y alguien lo elige.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

interface ProveedorEnBase {
  id: string;
  nombre: string;
  numero_identificacion: string | null;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
  contacto_email: string | null;
}

async function main(): Promise<void> {
  const ruta = argumento("archivo");
  const slug = argumento("slug") ?? "medicavet";
  const aplicar = argumento("aplicar") !== null;

  if (!ruta) {
    console.error("Falta --archivo <ruta al CSV>.");
    process.exit(1);
  }

  const { cabecera, filas } = leerCsv(readFileSync(ruta, "utf8"));
  for (const obligatoria of ["id_dv", "nombre", "identificacion"]) {
    if (!cabecera.includes(obligatoria)) {
      console.error(`El archivo no trae la columna «${obligatoria}». Trae: ${cabecera.join(", ")}`);
      process.exit(1);
    }
  }

  console.log(`Archivo: ${ruta}`);
  console.log(`Proveedores leídos: ${filas.length}`);

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`,
    [slug]
  );
  if (t.rowCount === 0) {
    console.error(`No existe la clínica «${slug}».`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})\n`);

  const existentes = await pool.query<ProveedorEnBase>(
    `SELECT id, nombre, numero_identificacion, contacto_nombre, contacto_telefono, contacto_email
       FROM inv_proveedores WHERE tenant_id = $1`,
    [tenantId]
  );
  console.log(`Proveedores que ya hay en el catálogo: ${existentes.rowCount}`);

  const porCedula = new Map<string, ProveedorEnBase>();
  const porNombre = new Map<string, ProveedorEnBase>();
  for (const p of existentes.rows) {
    const d = soloDigitos(p.numero_identificacion);
    if (d) porCedula.set(d, p);
    porNombre.set(normalizar(p.nombre), p);
  }

  const aCrear: Array<Record<string, string | null>> = [];
  const aActualizar: Array<{ p: ProveedorEnBase; campos: Record<string, string>; como: string }> = [];
  const sinNombre: Array<Record<string, string>> = [];
  const sinIdentificacion: string[] = [];

  for (const f of filas) {
    // El nombre comercial; si no hay, la razón social. Si no hay
    // ninguno de los dos, no hay proveedor que crear.
    const nombre = sinDato(f.nombre) ?? sinDato(f.razon_social);
    if (!nombre) {
      sinNombre.push(f);
      continue;
    }
    const digitos = soloDigitos(sinDato(f.identificacion));
    if (!digitos) sinIdentificacion.push(nombre);

    const campos = {
      contacto_nombre: sinDato(f.contacto),
      // El celular primero: es el que contesta. El de trabajo queda si
      // no hay celular.
      contacto_telefono: sinDato(f.tel_celular) ?? sinDato(f.tel_trabajo),
      contacto_email: sinDato(f.email),
      numero_identificacion: sinDato(f.identificacion),
    };

    const ya = (digitos && porCedula.get(digitos)) || porNombre.get(normalizar(nombre));
    if (ya) {
      // SOLO SE COMPLETA LO QUE FALTA. Lo que el archivo no trae no
      // borra lo que alguien cargó a mano.
      const cambios: Record<string, string> = {};
      if (!ya.contacto_nombre && campos.contacto_nombre) cambios.contacto_nombre = campos.contacto_nombre;
      if (!ya.contacto_telefono && campos.contacto_telefono) cambios.contacto_telefono = campos.contacto_telefono;
      if (!ya.contacto_email && campos.contacto_email) cambios.contacto_email = campos.contacto_email;
      if (!ya.numero_identificacion && campos.numero_identificacion) {
        cambios.numero_identificacion = campos.numero_identificacion;
      }
      if (Object.keys(cambios).length > 0) {
        aActualizar.push({
          p: ya,
          campos: cambios,
          como: digitos && porCedula.has(digitos) ? "identificación" : "nombre",
        });
      }
      continue;
    }

    aCrear.push({ nombre, ...campos });
  }

  console.log(`\nPOR CREAR: ${aCrear.length}`);
  console.log(`POR ACTUALIZAR (se completa lo que faltaba): ${aActualizar.length}`);
  console.log(`   de esos, reconocidos por identificación: ${aActualizar.filter((x) => x.como === "identificación").length}`);
  console.log(`   reconocidos por nombre: ${aActualizar.filter((x) => x.como === "nombre").length}`);
  console.log(`SIN IDENTIFICACIÓN en el archivo: ${sinIdentificacion.length}`);
  console.log(`FILAS SIN NOMBRE, que NO se crean: ${sinNombre.length}`);
  for (const f of sinNombre) {
    console.log(`   id_dv ${f.id_dv} · nombre «${f.nombre}» · razón social «${f.razon_social}»`);
  }
  if (sinIdentificacion.length > 0) {
    console.log(`\n--- LOS ${sinIdentificacion.length} SIN IDENTIFICACIÓN ---`);
    for (const n of sinIdentificacion) console.log(`   ${n}`);
  }

  if (!aplicar) {
    console.log(`\nNada se escribió. Para aplicarlo: --aplicar`);
    await pool.end();
    return;
  }

  let creados = 0;
  for (const p of aCrear) {
    await pool.query(
      // EL TIPO DE IDENTIFICACION NO SE ESCRIBE, Y ES A PROPOSITO.
      //
      // `inv_proveedores.tipo_identificacion` es varchar(2): espera el
      // codigo de Hacienda («01» fisica, «02» juridica, «03» DIMEX), el
      // mismo vocabulario de las tablas fact_. Mi primera version
      // escribia la palabra «juridica» y reventaba con «value too long
      // for type character varying(2)».
      //
      // Lo correcto habria sido el codigo, pero los 40 proveedores que
      // ya existen tienen la columna VACIA: no hay convencion
      // establecida en esta tabla, y poner un codigo del que no estoy
      // seguro seria inventar una. El tipo se deduce del numero cuando
      // haga falta, y el numero si se guarda.
      `INSERT INTO inv_proveedores
         (tenant_id, nombre, numero_identificacion,
          contacto_nombre, contacto_telefono, contacto_email, activo)
       VALUES ($1,$2,$3,$4,$5,$6,true)`,
      [
        tenantId,
        p.nombre,
        p.numero_identificacion,
        p.contacto_nombre,
        p.contacto_telefono,
        p.contacto_email,
      ]
    );
    creados++;
  }

  let actualizados = 0;
  for (const { p, campos } of aActualizar) {
    const claves = Object.keys(campos);
    const sets = claves.map((c, i) => `${c} = $${i + 2}`).join(", ");
    await pool.query(`UPDATE inv_proveedores SET ${sets} WHERE id = $1`, [
      p.id,
      ...claves.map((c) => campos[c]),
    ]);
    actualizados++;
  }

  console.log(`\nCREADOS: ${creados} · ACTUALIZADOS: ${actualizados}`);
  await pool.end();
}

void main();
