// Verificador: LA BÚSQUEDA DE NOMBRES TOLERA ERRORES DE ESCRITURA.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_busqueda_tolerante.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE CUBRE
// ---------------------------------------------------------------------
//
// Hallazgo 2 de las pruebas en producción: **«Mylo» no encontraba a
// «Maylo»** en el fichero de Pacientes.
//
// Y la causa no era la que parecía. La búsqueda tolerante existe desde
// la migración 090 y «Mylo/Maylo» da 0.375, por encima del umbral: la
// paleta de comandos SÍ lo encontraba. Lo que pasaba es que había
// **tres búsquedas de nombres distintas** —la paleta, el buscador de
// clientes y los ficheros con `ILIKE '%texto%'`— y el fichero, que es
// donde se busca de verdad, era el que no toleraba nada.
//
// Por eso las aserciones no se quedan en «¿encuentra a Maylo?»: también
// comprueban que **ningún buscador quedó con su propia definición de
// parecido**.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  LARGO_PARA_DOS_ERRORES,
  MINIMO_PARA_DISTANCIA,
  MINIMO_RESULTADOS,
  condicionNombreParecido,
  fijarUmbralDeSimilitud,
  puntajeNombreParecido,
  toleranciaDeDistancia,
} from "../busquedaTolerante";
import { buscarPropietariosTolerante } from "../busquedaPropietarios";

const PREFIJO = "probe-busqueda";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Los nombres de los pacientes que la condición encuentra, en orden. */
async function buscarPacientes(
  db: Parameters<typeof fijarUmbralDeSimilitud>[0],
  tenantId: string,
  q: string
): Promise<string[]> {
  await fijarUmbralDeSimilitud(db);
  // LOS DOS PASOS, igual que las rutas: primero el indexado y, si trajo
  // casi nada, el que agrega la distancia de edición.
  const unPaso = async (conDistancia: boolean) =>
    (
      await db.query<{ nombre: string }>(
        `SELECT p.nombre
           FROM pacientes p
          WHERE p.tenant_id = $2
            AND ${condicionNombreParecido("p.nombre", 1, q, conDistancia)}
          ORDER BY ${puntajeNombreParecido("p.nombre", 1)} DESC, p.nombre ASC`,
        [q, tenantId]
      )
    ).rows.map((f) => f.nombre);

  const primero = await unPaso(false);
  if (primero.length >= MINIMO_RESULTADOS) return primero;
  const segundo = await unPaso(true);
  return segundo.length > primero.length ? segundo : primero;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_busqueda_tolerante");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. El fichero: un cliente y sus mascotas");
      // =============================================================
      const dueno = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,'Sergio Velásquez Mora','8888-7777') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const otro = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'Lucía Méndez') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const mascotas: Array<[string, string]> = [
        ["Maylo", "canino"], // el del hallazgo
        ["Luna Bella", "felino"],
        ["Tobías", "canino"],
        ["Mora", "felino"],
        ["Lucas", "canino"],
        ["Rocky", "canino"],
      ];
      let nExp = 8000;
      for (const [nombre, especie] of mascotas) {
        nExp += 1;
        await db.query(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,$3,$4,$5)`,
          [tenantId, nombre === "Lucas" ? otro : dueno, nombre, especie, String(nExp)]
        );
      }

      // =============================================================
      console.log("\n2. EL CASO DEL HALLAZGO: «Mylo» encuentra a «Maylo»");
      // =============================================================
      const mylo = await buscarPacientes(db, tenantId, "Mylo");
      assert(mylo.includes("Maylo"), "«Mylo» encuentra a «Maylo»", mylo);

      // =============================================================
      console.log("\n3. Una letra de más, de menos o cambiada, y las tildes");
      // =============================================================
      const casos: Array<[string, string, string]> = [
        ["Maylos", "Maylo", "una letra de MÁS"],
        ["Maylo", "Maylo", "escrito bien"],
        ["Mayl", "Maylo", "una letra de MENOS"],
        ["Mura", "Mora", "una letra CAMBIADA, en un nombre corto"],
        ["Tobias", "Tobías", "sin la tilde"],
        ["Tobias", "Tobías", "sin la tilde (otra vez, por el índice)"],
        ["Roky", "Rocky", "una letra de menos en el medio"],
        ["luna", "Luna Bella", "en minúsculas y solo el primer nombre"],
        ["Bella", "Luna Bella", "el segundo nombre, por subcadena"],
      ];
      for (const [q, esperado, porque] of casos) {
        const r = await buscarPacientes(db, tenantId, q);
        assert(r.includes(esperado), `«${q}» encuentra a «${esperado}» — ${porque}`, r.slice(0, 3));
      }

      // =============================================================
      console.log("\n4. Lo exacto primero");
      // =============================================================
      // «Mora» existe como mascota Y como apellido de un cliente. Quien
      // escribe el nombre completo y bien no puede verlo tercero.
      const mora = await buscarPacientes(db, tenantId, "Mora");
      assert(mora[0] === "Mora", "«Mora» pone a la mascota «Mora» primera", mora);

      const luna = await buscarPacientes(db, tenantId, "Luna Bella");
      assert(luna[0] === "Luna Bella", "el nombre completo y exacto va primero", luna);

      // =============================================================
      console.log("\n5. LA GUARDA: lo que NO tiene que encontrar");
      // =============================================================
      const lucas = await buscarPacientes(db, tenantId, "Lucas");
      assert(
        !lucas.includes("Luna Bella"),
        "«Lucas» NO trae a «Luna Bella»: a distancia 2 en 5 letras son dos nombres, no un typo",
        lucas
      );
      const rex = await buscarPacientes(db, tenantId, "Rex");
      assert(rex.length === 0, "«Rex», que no existe, no trae nada", rex);
      // Con tres letras la distancia no se usa: si se usara, «Sol»
      // traería media clínica.
      assert(
        toleranciaDeDistancia("Sol") === 0,
        "con tres letras no se tolera ninguna distancia (se busca por prefijo)"
      );
      assert(
        toleranciaDeDistancia("Maylo") === 1 && toleranciaDeDistancia("Velasquez") === 2,
        "una letra hasta cinco, dos desde seis",
        {
          maylo: toleranciaDeDistancia("Maylo"),
          velasquez: toleranciaDeDistancia("Velasquez"),
          minimo: MINIMO_PARA_DISTANCIA,
          dos: LARGO_PARA_DOS_ERRORES,
        }
      );

      // =============================================================
      console.log("\n6. El buscador de clientes, con el mismo criterio");
      // =============================================================
      const porApellido = await buscarPropietariosTolerante(db, "Velazquez");
      assert(
        porApellido.some((p) => p.nombre === "Sergio Velásquez Mora"),
        "«Velazquez» (sin tilde y con z) encuentra a «Velásquez»",
        porApellido.map((p) => p.nombre)
      );
      const porMascota = await buscarPropietariosTolerante(db, "Mylo");
      assert(
        porMascota.some((p) => p.paciente_coincide === "Maylo"),
        "y «Mylo» encuentra al dueño de «Maylo», diciendo por cuál mascota",
        porMascota.map((p) => `${p.nombre} (${p.paciente_coincide})`)
      );
      const porTelefono = await buscarPropietariosTolerante(db, "8888");
      assert(
        porTelefono.some((p) => p.nombre === "Sergio Velásquez Mora"),
        "el teléfono sigue encontrando por prefijo"
      );
    });

    // =============================================================
    console.log("\n7. Ningún buscador con su propia definición de parecido");
    // =============================================================
    const fuente = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");

    // El umbral estaba escrito DOS veces. Que no vuelva.
    const conUmbralPropio = [
      "busquedaPropietarios.ts",
      "routes/busqueda.routes.ts",
      "routes/pacientes.routes.ts",
      "routes/propietarios.routes.ts",
    ].filter((f) => /UMBRAL_SIMILITUD\s*=\s*0\.3/.test(fuente(f)));
    assert(
      conUmbralPropio.length === 0,
      "el umbral 0.3 no está copiado en ningún buscador: vive en busquedaTolerante.ts",
      conUmbralPropio
    );

    // Y los ficheros no pueden volver al ILIKE de subcadena sobre el
    // nombre, que es el defecto exacto del hallazgo.
    const pacientesTs = fuente("routes/pacientes.routes.ts");
    assert(
      !/p\.nombre ILIKE/.test(pacientesTs),
      "el fichero de Pacientes ya no busca el nombre con ILIKE de subcadena"
    );
    assert(
      /condicionNombreParecido\("p\.nombre"/.test(pacientesTs),
      "y usa la condición compartida"
    );
    const propietariosTs = fuente("routes/propietarios.routes.ts");
    assert(
      !/p\.nombre ILIKE/.test(propietariosTs),
      "el buscador de clientes del wizard, tampoco"
    );
    // ACEPTA LAS DOS FORMAS, y la segunda es mejor que la primera.
    //
    // Esta aserción pedía el literal `condicionNombreParecido("p.nombre"`
    // dentro del router. El 9 de diciembre `GET /propietarios/buscar`
    // dejó de tener SQL propio: delega en `buscarPropietariosTolerante`,
    // que es la única búsqueda de cliente del sistema y que usa esa
    // misma condición adentro.
    //
    // O sea que el literal desapareció y la intención se cumple MÁS que
    // antes. Un verificador que exige una forma de escribir en vez de la
    // propiedad que le importa bloquea justamente el arreglo que quería.
    assert(
      /condicionNombreParecido\("p\.nombre"/.test(propietariosTs) ||
        /buscarPropietariosTolerante/.test(propietariosTs),
      "y también usa la condición compartida, o delega en el buscador único que la usa"
    );

    // La expresión del WHERE tiene que ser IDÉNTICA a la del índice GIN
    // de la migración 090, o el índice no entra y nadie se enteraría.
    const migracion090 = readFileSync(
      join(__dirname, "../migrations/090_busqueda_tolerante.sql"),
      "utf8"
    );
    assert(
      migracion090.includes("gin (inmutable_unaccent(lower(nombre)) gin_trgm_ops)"),
      "el índice de la 090 indexa inmutable_unaccent(lower(nombre))"
    );
    assert(
      condicionNombreParecido("p.nombre", 1, "Maylo").includes(
        "inmutable_unaccent(lower(p.nombre)) % inmutable_unaccent(lower($1))"
      ),
      "y el PRIMER paso de la condición usa esa misma expresión, letra por letra"
    );

    // =============================================================
    console.log("\n8. El plan y el costo de los dos pasos, medidos");
    // =============================================================
    //
    // Acá fallé yo: el comentario original decía que la rama de
    // trigramas «usa el índice GIN», y el plan decía `Seq Scan`. Un `OR`
    // con la distancia de edición apaga el índice para toda la consulta.
    // Esta sección existe para que eso no vuelva a pasar sin que nada
    // falle.
    const cliente = await pool.connect();
    try {
      await cliente.query("BEGIN");
      await cliente.query(`CREATE TEMP TABLE medir_nombres (nombre text)`);
      await cliente.query(
        `INSERT INTO medir_nombres
         SELECT (ARRAY['Maylo','Luna Bella','Tobias','Mora','Rocky','Pelusa','Nube',
                       'Canela','Sergio Velasquez Mora','Lucia Mendez Rojas'])[1 + (i % 10)]
                || ' ' || i
           FROM generate_series(1, 10000) i`
      );
      await cliente.query(
        `CREATE INDEX ON medir_nombres USING gin (inmutable_unaccent(lower(nombre)) gin_trgm_ops)`
      );
      await cliente.query("ANALYZE medir_nombres");
      await cliente.query("SELECT set_config('pg_trgm.similarity_threshold', '0.3', true)");

      const plan = async (conDistancia: boolean) => {
        const r = await cliente.query<{ "QUERY PLAN": string }>(
          `EXPLAIN (ANALYZE, TIMING ON) SELECT nombre FROM medir_nombres
            WHERE ${condicionNombreParecido("nombre", 1, "Maylo", conDistancia)}`,
          ["Maylo"]
        );
        const texto = r.rows.map((f) => f["QUERY PLAN"]).join(" ");
        const ms = Number(/Execution Time: ([0-9.]+) ms/.exec(texto)?.[1] ?? "0");
        return { texto, ms };
      };

      const indexado = await plan(false);
      const tolerante = await plan(true);

      assert(
        /Bitmap Index Scan|Bitmap Heap Scan/.test(indexado.texto),
        "el PRIMER paso usa el índice de trigramas (Bitmap Scan)",
        indexado.texto.slice(0, 120)
      );
      assert(
        /Seq Scan/.test(tolerante.texto),
        "el SEGUNDO recorre la tabla, que es el precio de la distancia de edición: por eso no corre siempre"
      );
      assert(
        tolerante.ms > indexado.ms,
        "y es más caro, medido con 10 000 nombres",
        { indexado: `${indexado.ms} ms`, tolerante: `${tolerante.ms} ms` }
      );
      console.log(
        `       (medido: ${indexado.ms} ms indexado contra ${tolerante.ms} ms tolerante, 10 000 nombres)`
      );
    } finally {
      await cliente.query("ROLLBACK");
      cliente.release();
    }
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${total} aserciones. ${ok ? "TODO BIEN." : "HAY FALLOS."}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
