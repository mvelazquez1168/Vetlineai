// «NO SON LA MISMA PERSONA» Y EL CRITERIO ESTRICTO — cola C, punto 18.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_no_son_el_mismo.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA
// ---------------------------------------------------------------------
//
// Las dos cosas del punto, y las dos con datos armados a propósito para
// que la regla se vea:
//
//   1. **El descarte se guarda y saca el par de la lista**, en la misma
//      tabla que el catálogo de servicios (`inv_duplicados_descartados`
//      con `tipo = 'propietario'` / `'paciente'`).
//   2. **El criterio estricto veta pares.** Dos clientes con nombres
//      casi iguales y CÉDULAS DISTINTAS no se proponen: una cédula
//      identifica a una persona. Es la regla que más ruido saca.
//
// Y una tercera que es la razón de que la tabla guarde PARES: en un
// grupo de tres pacientes, descartar una pareja deja al resto del grupo
// proponiéndose. Si guardara grupos, habría que descartar los tres o
// ninguno.
//
// NO prueba la fusión: eso ya lo cubre `verificar_anexo_07_03.ts`.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  clientesDuplicadosDeLaClinica,
  descartarPar,
  pacientesParecidos,
  UMBRAL_NOMBRE_PARA_FUSION,
} from "../crm/duplicados";

const PREFIJO = "probe-nosonelmismo";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_no_son_el_mismo");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  const tipoId = (
    await pool.query<{ id: string }>(
      `SELECT id FROM tipos_identificacion WHERE pais_codigo = 'CR' ORDER BY orden NULLS LAST LIMIT 1`
    )
  ).rows[0]?.id ?? null;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      /** Un cliente, con lo que haga falta para la regla. */
      const cliente = async (
        nombre: string,
        telefono: string | null,
        cedula: string | null
      ): Promise<string> =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios
               (tenant_id, nombre, telefono, tipo_identificacion_id, numero_identificacion)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [tenantId, nombre, telefono, cedula ? tipoId : null, cedula]
          )
        ).rows[0].id;

      // ============================================================
      console.log("\n=== 1. El criterio estricto: cédulas distintas vetan el par ===");
      //
      // Dos nombres casi iguales —similitud por encima del umbral— y dos
      // cédulas distintas. En Costa Rica esto es cotidiano: dos señoras
      // con el mismo nombre y un apellido parecido.
      const patriciaA = await cliente("Patricia Zuniga Mora", "88880001", "102340001");
      const patriciaB = await cliente("Patricia Zuniga Mata", "88880002", "102340002");

      // Y dos fichas de la MISMA persona: mismo nombre, y a una le falta
      // la cédula porque la cargó la recepción apurada.
      const carlosA = await cliente("Carlos Jimenez Rojas", "88880003", "102340003");
      const carlosB = await cliente("Carlos Jimenez Rojas", null, null);

      const pares1 = await clientesDuplicadosDeLaClinica(db);
      const clave = (a: string, b: string) => [a, b].sort().join("|");
      const claves1 = new Set(pares1.map((p) => clave(p.a.id, p.b.id)));

      assert(
        !claves1.has(clave(patriciaA, patriciaB)),
        "DOS CÉDULAS DISTINTAS NO SE PROPONEN, por más que los nombres se parezcan",
        [...claves1]
      );
      assert(
        claves1.has(clave(carlosA, carlosB)),
        "pero el mismo nombre con una ficha SIN datos propios sí se propone: es el duplicado real",
        [...claves1]
      );
      assert(
        UMBRAL_NOMBRE_PARA_FUSION > 0.82,
        "y el umbral del nombre para fusionar es más alto que el de las mascotas del mismo dueño",
        UMBRAL_NOMBRE_PARA_FUSION
      );

      // ============================================================
      console.log("\n=== 2. «No son la misma persona» saca el par de la lista ===");
      const n = await descartarPar(db, tenantId, "propietario", [carlosA, carlosB], null, "prueba");
      assert(n === 1, "se guarda UNA fila por pareja", n);

      const guardado = await db.query<{ tipo: string; motivo: string }>(
        `SELECT tipo, motivo FROM inv_duplicados_descartados
          WHERE menor = least($1::uuid,$2::uuid) AND mayor = greatest($1::uuid,$2::uuid)`,
        [carlosA, carlosB]
      );
      assert(
        guardado.rows[0]?.tipo === "propietario",
        "EN LA MISMA TABLA QUE EL CATÁLOGO, con tipo 'propietario'",
        guardado.rows[0]
      );

      const pares2 = await clientesDuplicadosDeLaClinica(db);
      assert(
        !new Set(pares2.map((p) => clave(p.a.id, p.b.id))).has(clave(carlosA, carlosB)),
        "y el par YA NO SE PROPONE",
        pares2.map((p) => `${p.a.nombre}/${p.b.nombre}`)
      );

      const repetido = await descartarPar(db, tenantId, "propietario", [carlosA, carlosB], null);
      assert(
        repetido === 0,
        "descartarlo dos veces no duplica la fila: la unicidad está en la base",
        repetido
      );

      // ============================================================
      console.log("\n=== 3. En un grupo de tres, se descarta UNA pareja ===");
      const dueno = await cliente("Dueno De Tres", "88880004", "102340004");
      // EL NÚMERO DE EXPEDIENTE LO PONE LA PANTALLA, no una secuencia:
      // `pacientes.numero_expediente` es NOT NULL y no tiene default, así
      // que insertando a mano hay que llevar la cuenta.
      let expediente = 0;
      const mascota = async (nombre: string): Promise<string> => {
        expediente += 1;
        return (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
             VALUES ($1,$2,$3,'canino','activo',$4) RETURNING id`,
            [tenantId, dueno, nombre, expediente]
          )
        ).rows[0].id;
      };
      // TRES CON EL MISMO NOMBRE. Mi primera version uso «Luna», «Luna»
      // y «Lunita» creyendo que se encadenaban, y no: «lunita» no
      // contiene «luna» —son l-u-n-i— y su similitud es 0,67, debajo
      // del 0,82 de las mascotas. El dato de la prueba estaba mal, no
      // el codigo.
      const luna1 = await mascota("Luna");
      const luna2 = await mascota("Luna");
      const luna3 = await mascota("Luna");

      const g1 = await pacientesParecidos(db, { propietarioId: dueno });
      assert(
        g1.length === 1 && g1[0].grupo.length === 3,
        "los tres con el mismo nombre salen en un grupo",
        g1.map((g) => g.grupo.map((x) => x.nombre))
      );

      // UNA SOLA ARISTA NO PARTE EL GRUPO, y hay que decirlo porque es
      // contraintuitivo: con tres nombres iguales hay tres parejas, y
      // sacar una deja a las otras dos uniendo a los tres igual. Quien
      // quiera separar a UNO tiene que descartar sus dos parejas.
      await descartarPar(db, tenantId, "paciente", [luna1, luna3], null, "una sola arista");
      const g2 = await pacientesParecidos(db, { propietarioId: dueno });
      assert(
        g2.length === 1 && g2[0].grupo.length === 3,
        "descartar UNA pareja de tres iguales NO parte el grupo: las otras dos siguen uniendo",
        g2.map((g) => g.grupo.map((x) => x.nombre))
      );

      // Y AHORA SI: descartadas las DOS parejas del tercero, queda afuera.
      await descartarPar(db, tenantId, "paciente", [luna2, luna3], null, "la otra arista");
      const g3 = await pacientesParecidos(db, { propietarioId: dueno });
      const quedan = g3.flatMap((g) => g.grupo.map((x) => x.id));
      assert(
        g3.length === 1 && g3[0].grupo.length === 2,
        "descartadas las dos parejas del tercero, el grupo baja a dos y NO desaparece entero",
        g3.map((g) => g.grupo.length)
      );
      assert(
        quedan.includes(luna1) && quedan.includes(luna2) && !quedan.includes(luna3),
        "y los dos que quedan son los que no se descartaron entre si",
        { luna1, luna2, luna3, quedan }
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLAS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
