// EL CLIENTE DE LA CUENTA: UNA SOLA REGLA, Y REVERSIBLE.
// Migración 300 + decisión de Miguel del 15 de diciembre.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_enlace_de_cuentas.ts
//
// SIN --transpile-only.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { normalizarNombre } from "../migracion/lectores";
import {
  NOMBRE_NORMALIZADO,
  propietarioPorNombreExactoYUnico,
} from "../ventas/clienteDeLaCuenta";
import { enlazarCuentasPorNombre } from "../operacion/enlazarCuentasPorNombre";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { readFileSync, readdirSync } from "fs";

const PREFIJO = "probe-enlace-cuentas";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Una cuenta de prueba con su nombre suelto y sin enlace. */
async function cuentaSinEnlace(tenantId: string, nombre: string): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO vta_cuentas (tenant_id, numero, cliente_nombre, estado, origen_sistema)
     VALUES ($1, (SELECT COALESCE(max(numero),0)+1 FROM vta_cuentas WHERE tenant_id = $1),
             $2, 'cobrada', 'digital_vet')
     RETURNING id`,
    [tenantId, nombre]
  );
  return r.rows[0].id;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_enlace_de_cuentas");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. LAS DOS NORMALIZACIONES DICEN LO MISMO");
    // ===============================================================
    //
    // La regla existe en TypeScript (para la migración masiva, que arma
    // un mapa en memoria) y en SQL (para el cruce de a uno). Son la misma
    // regla escrita para dos motores, y esto es lo que lo sostiene: antes
    // de alinearlas, el SQL no quitaba la puntuación y la de TypeScript
    // sí, así que «Maria Jose.» cruzaba en una y no en la otra.
    const nombres = [
      "MARÍA JOSÉ RODRÍGUEZ",
      "  maria  jose rodriguez  ",
      "María José Rodríguez.",
      "JOSE-LUIS PEÑA",
      "Ana Mª Solís Víquez",
      "O'Brien Smith",
      "VERNY JAVIER MORALES SOTO",
    ];
    for (const n of nombres) {
      const enSql = await pool.query<{ v: string }>(
        `SELECT ${NOMBRE_NORMALIZADO("$1")} AS v`,
        [n]
      );
      assert(
        enSql.rows[0].v === normalizarNombre(n),
        `«${n.trim()}» da lo mismo en SQL y en TypeScript`,
        `sql="${enSql.rows[0].v}" ts="${normalizarNombre(n)}"`
      );
    }

    // ===============================================================
    console.log("\n2. EXACTA Y ÚNICA, NI UNA COSA NI LA OTRA SOLA");
    // ===============================================================
    const unico = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'Soledad Pizarro Alfaro')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'María Rodríguez'),($1,'MARIA RODRIGUEZ')`,
      [tenantId]
    );

    const hallado = await conAlcanceTenant(tenantId, (db) =>
      propietarioPorNombreExactoYUnico(db, tenantId, "  SOLEDAD  PIZARRO ALFARO ")
    );
    assert(
      hallado.propietarioId === unico,
      "el nombre con acentos, mayúsculas y espacios de más encuentra a su dueño",
      hallado
    );

    // DOS PERSONAS CON EL MISMO NOMBRE: no se enlaza ninguna. Adjudicarle
    // la venta a la primera sería inventar un dato.
    const ambiguo = await conAlcanceTenant(tenantId, (db) =>
      propietarioPorNombreExactoYUnico(db, tenantId, "maria rodriguez")
    );
    assert(
      ambiguo.propietarioId === null && ambiguo.motivo === "varios_candidatos",
      "con dos clientes del mismo nombre NO se enlaza, y se dice por qué",
      ambiguo
    );
    const parecido = await conAlcanceTenant(tenantId, (db) =>
      propietarioPorNombreExactoYUnico(db, tenantId, "Soledad Pizarro")
    );
    assert(
      parecido.propietarioId === null && parecido.motivo === "sin_candidato",
      "un nombre PARECIDO no alcanza: esto escribe sobre ventas reales",
      parecido
    );
    const vacio = await conAlcanceTenant(tenantId, (db) =>
      propietarioPorNombreExactoYUnico(db, tenantId, "   ")
    );
    assert(vacio.motivo === "sin_nombre", "y un nombre vacío se dice como tal", vacio);

    // UN CLIENTE UNIFICADO NO ES CANDIDATO: su ficha ya apunta a otra.
    const absorbido = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, unificado_hacia_id)
         VALUES ($1,'Tobias Vega Alvarado',$2) RETURNING id`,
        [tenantId, unico]
      )
    ).rows[0].id;
    const unificado = await conAlcanceTenant(tenantId, (db) =>
      propietarioPorNombreExactoYUnico(db, tenantId, "Tobias Vega Alvarado")
    );
    assert(
      unificado.propietarioId === null,
      "un cliente unificado hacia otro NO es candidato",
      { absorbido, unificado }
    );

    // ===============================================================
    console.log("\n3. EN SECO NO ESCRIBE NADA");
    // ===============================================================
    const c1 = await cuentaSinEnlace(tenantId, "Soledad Pizarro Alfaro");
    const c2 = await cuentaSinEnlace(tenantId, "maria rodriguez");
    const c3 = await cuentaSinEnlace(tenantId, "Nadie Que Exista");

    const seco = await conAlcanceTenant(tenantId, (db) =>
      enlazarCuentasPorNombre(db, tenantId, { escribir: false, corrida: "probe-seco" })
    );
    assert(seco.candidatas === 3, "ve las tres cuentas sin enlace", seco.candidatas);
    assert(seco.enlazadas === 1, "y enlazaría UNA: la del nombre exacto y único", seco.enlazadas);
    assert(
      seco.variosCandidatos === 1 && seco.sinCandidato === 1,
      "con el desglose de por qué no las otras dos",
      seco
    );
    const trasSeco = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas
        WHERE tenant_id = $1 AND propietario_id IS NOT NULL`,
      [tenantId]
    );
    assert(trasSeco.rows[0].n === "0", "y NO escribió nada en la base", trasSeco.rows[0].n);

    // ===============================================================
    console.log("\n4. ESCRIBIENDO: ENLAZA, AUDITA Y SE PUEDE REVERTIR");
    // ===============================================================
    const real = await conAlcanceTenant(tenantId, (db) =>
      enlazarCuentasPorNombre(db, tenantId, { escribir: true, corrida: "probe-real" })
    );
    assert(real.enlazadas === 1, "enlaza la que corresponde", real.enlazadas);
    const enlazada = await pool.query<{ propietario_id: string | null }>(
      `SELECT propietario_id FROM vta_cuentas WHERE id = $1`,
      [c1]
    );
    assert(enlazada.rows[0].propietario_id === unico, "y la deja apuntando a su dueño");
    const intactas = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas
        WHERE id = ANY($1::uuid[]) AND propietario_id IS NULL`,
      [[c2, c3]]
    );
    assert(intactas.rows[0].n === "2", "las ambiguas siguen sin tocar", intactas.rows[0].n);

    const auditoria = await pool.query<{
      cliente_nombre_original: string;
      propietario_nombre: string;
      corrida: string;
    }>(
      `SELECT cliente_nombre_original, propietario_nombre, corrida
         FROM vta_cuentas_enlace_auditoria WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(auditoria.rowCount === 1, "deja UNA fila de auditoría", auditoria.rowCount);
    assert(
      auditoria.rows[0]?.cliente_nombre_original === "Soledad Pizarro Alfaro" &&
        auditoria.rows[0]?.corrida === "probe-real",
      "con el nombre que había y la corrida, que es lo que permite revertir",
      auditoria.rows[0]
    );

    // LA REVERSIÓN, con el mismo SQL que el guion imprime.
    await pool.query(
      `UPDATE vta_cuentas c SET propietario_id = NULL
         FROM vta_cuentas_enlace_auditoria a
        WHERE a.cuenta_id = c.id AND a.corrida = 'probe-real'`
    );
    const revertida = await pool.query<{ propietario_id: string | null }>(
      `SELECT propietario_id FROM vta_cuentas WHERE id = $1`,
      [c1]
    );
    assert(
      revertida.rows[0].propietario_id === null,
      "y el SQL de reversión que el guion imprime de verdad revierte"
    );

    // ===============================================================
    console.log("\n5. SEGUNDA CORRIDA: NO DUPLICA NI REHACE");
    // ===============================================================
    await conAlcanceTenant(tenantId, (db) =>
      enlazarCuentasPorNombre(db, tenantId, { escribir: true, corrida: "probe-2a" })
    );
    const tercera = await conAlcanceTenant(tenantId, (db) =>
      enlazarCuentasPorNombre(db, tenantId, { escribir: true, corrida: "probe-3a" })
    );
    assert(
      tercera.enlazadas === 0,
      "la tercera corrida no enlaza nada: ya no hay candidatas",
      tercera.enlazadas
    );

    // ===============================================================
    console.log("\n6. LOS IMPORTADORES USAN LA MISMA REGLA");
    // ===============================================================
    //
    // Lo que Fiorela cargue mañana no puede repetir el problema. Se
    // comprueba en el código porque es una decisión de diseño —de dónde
    // sale el enlace—, no un valor que se pueda medir con una consulta.
    const diaria = readFileSync("src/migracion/ventasDiarias.ts", "utf8");
    assert(
      diaria.includes("propietarioPorNombreExactoYUnico"),
      "la importación diaria enlaza por nombre cuando el documento no alcanza"
    );
    const etapa2 = readFileSync("src/migracion/etapa2Ventas.ts", "utf8");
    assert(
      etapa2.includes("normalizarNombre") && /posibles\.length === 1/.test(etapa2),
      "y la migración de ventas ya cruzaba exacta y única, con la normalización compartida"
    );

    // ===============================================================
    console.log("\n7. NINGÚN GUION DE DEMOSTRACIÓN CREA CUENTAS SIN DUEÑO");
    // ===============================================================
    //
    // Pedido de Miguel: «que esos guiones guarden siempre el
    // propietario_id, para que la demo no vuelva a generar cuentas sin
    // enlace». Los tres que existen ya lo pasan; esto es lo que impide
    // que el cuarto no lo haga.
    // QUÉ ENTRA EN LA REVISIÓN Y QUÉ NO:
    //
    //   · SÍ los que SIEMBRAN la demostración (`seeds/demo` y los
    //     `sembrar_*`/`historial_*`), que son los que crean las cuentas
    //     que después alguien mira en la clínica de demostración;
    //   · NO los verificadores: uno que crea una cuenta sin dueño a
    //     propósito es la fixture de esta misma prueba. Incluirlos sería
    //     prohibir probar el defecto.
    //
    // Y `\b(?!_)` porque `INSERT INTO vta_cuentas_enlace_auditoria`
    // empieza igual: sin eso, la propia tabla de auditoría se denunciaba
    // a sí misma.
    const sospechosos: string[] = [];
    const siembran = (dir: string, archivo: string) =>
      dir === "src/seeds/demo" ||
      /^(sembrar_|historial_|seed)/.test(archivo) ||
      dir === "src/operacion";
    for (const dir of ["src/seeds/demo", "src/scripts", "src/operacion"]) {
      for (const archivo of readdirSync(dir)) {
        if (!archivo.endsWith(".ts") || !siembran(dir, archivo)) continue;
        const src = readFileSync(`${dir}/${archivo}`, "utf8");
        for (const m of src.matchAll(/INSERT INTO vta_cuentas\b(?!_)([\s\S]{0,220})/g)) {
          if (!m[1].includes("propietario_id")) sospechosos.push(`${dir}/${archivo}`);
        }
      }
    }
    assert(
      sospechosos.length === 0,
      "ningún guion de siembra inserta en vta_cuentas sin nombrar propietario_id",
      [...new Set(sospechosos)]
    );
  } catch (e) {
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
