// Prompt 13 — análisis y correlaciones. Parte 1: base y afinidad.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_analisis_13.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LOS EFECTOS SEMBRADOS
//
// El prompt es explícito: «los verificadores primero tienen que fallar
// contra el defecto que dicen detectar». Un verificador de estadística
// que corre sobre datos reales no prueba nada —no se sabe qué debería
// dar—, así que se siembra una clínica descartable con efectos
// CONOCIDOS y se comprueba que el código los recupere:
//
//   · un ARRASTRE REAL: los clientes de grooming compran productos con
//     un lift cercano a 1,5;
//   · un PAR SIN RELACIÓN: dos líneas cuyos clientes se eligen
//     independientemente, que no tiene que marcarse;
//   · el MÍNIMO: una línea con pocos clientes tiene que dar «datos
//     insuficientes» y NO un número.
//
// Y una que no es de estadística pero es del prompt:
//
//   · un cliente UNIFICADO por el anexo B1 cuenta UNA sola vez.
//
// La clínica se borra al final.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  clientesDeLaCelda,
  estadoDelCalculo,
  matrizDeAfinidad,
  minimos,
  recalcularBase,
  wilson,
  fuerza,
} from "../metricas/analisis";

const PREFIJO = "probe-analisis";
const PERIODO = { desde: "2026-01-01", hasta: "2026-12-31" };

/** El consecutivo de cuenta del fixture. Ver la nota en `cargar`. */
let numeroDeCuenta = 90000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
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
  exigirEntornoDeDesarrollo("verificar_analisis_13");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "inventario"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    // =============================================================
    console.log("\n=== La estadística, antes de tocar la base ===");

    // Wilson, contra valores conocidos. 8 de 10 con z=1.96 da
    // aproximadamente [0.49, 0.94]: lo que importa es que NO se salga de
    // [0,1], que es lo que hace la normal simple con n chico.
    const w = wilson(8, 10);
    assert(
      w.bajo > 0.4 && w.bajo < 0.6 && w.alto > 0.9 && w.alto <= 1,
      "Wilson con 8 de 10 da un intervalo dentro de [0,1]",
      w
    );
    const extremo = wilson(10, 10);
    assert(
      extremo.bajo >= 0 && extremo.alto <= 1,
      "y con 10 de 10 tampoco se sale: el límite superior es 1, no 1.0+",
      extremo
    );
    assert(wilson(0, 0).bajo === 0, "con n=0 no divide por cero");

    // La fuerza de la evidencia, con su criterio.
    assert(
      fuerza(10, 30, { bajo: 1.2, alto: 1.4 }, 1, 0.5) === "insuficiente",
      "n por debajo del mínimo es «insuficiente», aunque el intervalo sea angosto"
    );
    assert(
      fuerza(50, 30, { bajo: 0.8, alto: 1.4 }, 1, 0.5) === "debil",
      "un intervalo que contiene el nulo es «debil»: podría no haber nada"
    );
    assert(
      fuerza(50, 30, { bajo: 1.1, alto: 2.4 }, 1, 0.5) === "moderada",
      "no contiene el nulo pero es ancho: «moderada»"
    );
    assert(
      fuerza(50, 30, { bajo: 1.3, alto: 1.6 }, 1, 0.5) === "fuerte",
      "no contiene el nulo y es angosto: «fuerte»"
    );

    // =============================================================
    console.log("\n=== Los efectos sembrados ===");

    const min = await conAlcanceTenant(tenantId, (db) => minimos(db, tenantId));
    assert(min.clientes === 30, "el mínimo de clientes sale de la política", min);

    // 60 clientes: por encima del mínimo de 30, así que grooming y
    // consulta van a dar número; la línea «hotel» se deja con 5 para
    // probar «datos insuficientes».
    const N = 60;
    const datos = await conAlcanceTenant(tenantId, async (db) => {
      const medico = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. del Análisis',$2,true,'VET-AN','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      const clientes: string[] = [];
      const pacientes: string[] = [];
      for (let i = 0; i < N; i++) {
        const pr = await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,$2,$3) RETURNING id`,
          [tenantId, `Cliente ${String(i).padStart(2, "0")}`, `8800${String(i).padStart(4, "0")}`]
        );
        clientes.push(pr.rows[0].id);
        const pa = await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,$3,'Canino',$4) RETURNING id`,
          [tenantId, pr.rows[0].id, `Mascota ${i}`, i + 1]
        );
        pacientes.push(pa.rows[0].id);
      }
      return { medicoId: medico.rows[0].id, clientes, pacientes };
    });

    /**
     * Carga un cargo de una línea para un cliente, en una fecha.
     *
     * Va directo a `vta_cargos` con una cuenta mínima: lo que se está
     * probando es el análisis, no el flujo de caja, y armar una venta
     * completa por cada uno de los 300 cargos haría la prueba lenta sin
     * probar nada más.
     */
    const cargar = async (
      db: import("pg").PoolClient,
      pacienteIdx: number,
      linea: string,
      dia: string,
      monto: number
    ) => {
      // `numero` es NOT NULL: lo asigna un trigger en el flujo real, y
      // acá el fixture lleva su propio consecutivo. No se usa el del
      // sistema a propósito: lo que se prueba es el análisis, y pedirle
      // un número de cuenta al mecanismo real por cada uno de los 300
      // cargos mezclaría dos cosas.
      const cuenta = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
         VALUES ($1,$2,'abierta',$3::date,$4) RETURNING id`,
        [tenantId, datos.clientes[pacienteIdx], dia, siguienteNumero()]
      );
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, paciente_id, cantidad,
            precio_unitario, linea_negocio, creado_por, creado_en)
         VALUES ($1,$2,'manual',$3,$4,1,$5,$6,$7,$8::date)`,
        [
          tenantId,
          cuenta.rows[0].id,
          `${linea} de prueba`,
          datos.pacientes[pacienteIdx],
          monto,
          linea,
          datos.medicoId,
          dia,
        ]
      );
    };

    await conAlcanceTenant(tenantId, async (db) => {
      // CONSULTA: todos. Es la línea base, como en una clínica real.
      for (let i = 0; i < N; i++) await cargar(db, i, "consulta", "2026-03-10", 20000);

      // ---------------------------------------------------------------
      // EL EFECTO SEMBRADO: LIFT 1,5 EN GROOMING → PET SHOP
      //
      // La aritmética, escrita porque la primera versión de este fixture
      // la tenía mal y daba lift 1,0 —un efecto NULO— mientras el
      // comentario decía 1,5. El verificador pasaba igual, porque las
      // aserciones calculan el lift de lo que hay en la base en vez de
      // compararlo contra un número esperado. Pasaba y no probaba nada.
      //
      //   · GROOMING: los clientes 0..29.
      //   · PET SHOP: 20 clientes, y 15 de ellos son de grooming
      //     (0..14), más 5 que no lo son (30..34).
      //
      //   adhesión = 15/30 = 0,50
      //   base     = 20/60 = 0,333…
      //   lift     = 0,50 / 0,333… = 1,5
      // ---------------------------------------------------------------
      for (let i = 0; i < 30; i++) await cargar(db, i, "grooming", "2026-05-12", 15000);
      for (let i = 0; i < 15; i++) await cargar(db, i, "pet_shop", "2026-04-05", 8000);
      for (let i = 30; i < 35; i++) await cargar(db, i, "pet_shop", "2026-04-06", 8000);

      // ---------------------------------------------------------------
      // EL PAR SIN RELACIÓN: laboratorio → imagen.
      //
      // 30 clientes de laboratorio (los pares 0,2,4…58) y 30 de imagen
      // (los múltiplos de 2 desplazados: 1,3,5…59). NINGUNO comparte,
      // así que la adhesión es 0 y el lift 0: lo contrario de un
      // arrastre. Tiene que quedar con evidencia que NO sea «fuerte» en
      // favor de un efecto positivo.
      // ---------------------------------------------------------------
      for (let i = 0; i < 60; i += 2) await cargar(db, i, "laboratorio", "2026-08-03", 12000);
      for (let i = 1; i < 60; i += 2) await cargar(db, i, "imagen", "2026-08-04", 25000);

      // HOTEL: solo 5 clientes. Por debajo del mínimo a propósito.
      for (let i = 0; i < 5; i++) await cargar(db, i, "hotel", "2026-06-01", 30000);

      // UN CARGO ANULADO, que no tiene que contar en ninguna parte.
      const cuenta = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
         VALUES ($1,$2,'abierta','2026-07-01'::date,$3) RETURNING id`,
        [tenantId, datos.clientes[0], siguienteNumero()]
      );
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, paciente_id, cantidad,
            precio_unitario, linea_negocio, creado_por, creado_en, anulado_en)
         VALUES ($1,$2,'manual','cirugía anulada',$3,1,900000,'cirugia',$4,'2026-07-01'::date, now())`,
        [tenantId, cuenta.rows[0].id, datos.pacientes[0], datos.medicoId]
      );

      // UNA VENTA ANÓNIMA: sin paciente y sin cliente en la cuenta.
      const anon = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
         VALUES ($1,NULL,'abierta','2026-07-02'::date,$2) RETURNING id`,
        [tenantId, siguienteNumero()]
      );
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, cantidad,
            precio_unitario, linea_negocio, creado_por, creado_en)
         VALUES ($1,$2,'manual','venta de mostrador',1,5000,'pet_shop',$3,'2026-07-02'::date)`,
        [tenantId, anon.rows[0].id, datos.medicoId]
      );
    });

    const base = await conAlcanceTenant(tenantId, (db) => recalcularBase(db, tenantId));
    assert(base.clientes === N, `la base tiene los ${N} clientes`, base.clientes);
    assert(
      base.anonimos === 1 && base.anonimosMonto === 5000,
      "la venta anónima se cuenta aparte, con su monto: no se ignora en silencio",
      { cargos: base.anonimos, monto: base.anonimosMonto }
    );

    const estado = await conAlcanceTenant(tenantId, (db) => estadoDelCalculo(db, tenantId));
    assert(!!estado?.calculadoEn, "queda la fecha de cálculo, que es lo que la pantalla muestra");

    const anuladoEnLaBase = await pool.query<{ n: string }>(
      `SELECT count(*) n FROM analisis_uso_linea
        WHERE tenant_id = $1 AND linea = 'cirugia'`,
      [tenantId]
    );
    assert(
      anuladoEnLaBase.rows[0].n === "0",
      "el cargo ANULADO no entró: las mismas exclusiones del diccionario",
      anuladoEnLaBase.rows[0].n
    );

    // =============================================================
    console.log("\n=== 1. El arrastre sembrado se recupera ===");

    const m = await conAlcanceTenant(tenantId, (db) =>
      matrizDeAfinidad(db, tenantId, PERIODO)
    );
    const groomingPetShop = m.celdas.find(
      (c) => c.origen === "grooming" && c.destino === "pet_shop"
    );
    assert(!!groomingPetShop, "la celda grooming → pet shop existe");
    assert(
      groomingPetShop?.nOrigen === 30,
      "con los 30 clientes de grooming sembrados",
      groomingPetShop?.nOrigen
    );
    assert(
      groomingPetShop?.nAmbas === 15,
      "de los cuales 15 compraron en pet shop",
      groomingPetShop?.nAmbas
    );
    assert(
      Math.abs((groomingPetShop?.adhesion ?? 0) - 0.5) < 0.001,
      "la adhesión es 15/30 = 0,50",
      groomingPetShop?.adhesion
    );
    assert(
      Math.abs((groomingPetShop?.base ?? 0) - 20 / 60) < 0.001,
      "la base es 20 de 60 clientes activos = 0,333",
      groomingPetShop?.base
    );
    // LA ASERCIÓN QUE IMPORTA: contra el 1,5 SEMBRADO, no contra lo que
    // el código haya calculado. Comparar el lift con «adhesión ÷ base»
    // sería comparar el código consigo mismo.
    assert(
      groomingPetShop?.lift !== null &&
        Math.abs((groomingPetShop!.lift as number) - 1.5) < 0.01,
      "EL LIFT SEMBRADO SE RECUPERA: 1,5",
      groomingPetShop?.lift
    );
    assert(
      (groomingPetShop?.ic?.bajo ?? 0) > 0.3 && (groomingPetShop?.ic?.alto ?? 1) < 0.7,
      "y el intervalo de la adhesión rodea al 0,50",
      groomingPetShop?.ic
    );

    // =============================================================
    console.log("\n=== 1b. El par sin relación NO se marca ===");

    const labImagen = m.celdas.find(
      (c) => c.origen === "laboratorio" && c.destino === "imagen"
    );
    assert(labImagen?.nOrigen === 30, "laboratorio tiene sus 30 clientes", labImagen?.nOrigen);
    assert(
      labImagen?.nAmbas === 0,
      "y ninguno usó imagen: el par se sembró sin relación",
      labImagen?.nAmbas
    );
    assert(
      labImagen?.lift === 0,
      "el lift es 0, no 1: están por DEBAJO de lo esperable por azar",
      labImagen?.lift
    );
    assert(
      labImagen?.evidencia !== "fuerte" ||
        (labImagen?.ic?.alto ?? 1) < (labImagen?.base ?? 0),
      "y no se presenta como evidencia fuerte de un arrastre positivo",
      { evidencia: labImagen?.evidencia, ic: labImagen?.ic, base: labImagen?.base }
    );

    // =============================================================
    console.log("\n=== 2. El mínimo: sin muestra no hay número ===");

    const hotelAlgo = m.celdas.find((c) => c.origen === "hotel");
    assert(!!hotelAlgo, "hay celdas con hotel como origen");
    assert(
      hotelAlgo?.adhesion === null && hotelAlgo?.lift === null,
      "con 5 clientes NO se devuelve el número: ni adhesión ni lift",
      { adhesion: hotelAlgo?.adhesion, lift: hotelAlgo?.lift }
    );
    assert(
      hotelAlgo?.evidencia === "insuficiente",
      "la evidencia es «insuficiente»",
      hotelAlgo?.evidencia
    );
    assert(
      hotelAlgo?.datosInsuficientes?.faltan === 25,
      "y se dice cuántos clientes faltan: 30 − 5",
      hotelAlgo?.datosInsuficientes
    );
    assert(
      (hotelAlgo?.lectura ?? "").includes("Datos insuficientes"),
      "la lectura en lenguaje simple lo dice también",
      hotelAlgo?.lectura
    );

    // =============================================================
    console.log("\n=== 3. La asimetría es real ===");

    const petShopGrooming = m.celdas.find(
      (c) => c.origen === "pet_shop" && c.destino === "grooming"
    );
    assert(
      petShopGrooming?.nOrigen === 20,
      "pet shop → grooming parte de los 20 de pet shop, no de los 30 de grooming",
      petShopGrooming?.nOrigen
    );
    assert(
      petShopGrooming?.adhesion === null,
      "y con 20 clientes queda por debajo del mínimo: la dirección importa",
      petShopGrooming?.adhesion
    );

    // =============================================================
    console.log("\n=== 4. El drill-down suma lo que dice la celda ===");

    const usaron = await conAlcanceTenant(tenantId, (db) =>
      clientesDeLaCelda(db, tenantId, PERIODO, "grooming", "pet_shop", "usaron")
    );
    const nunca = await conAlcanceTenant(tenantId, (db) =>
      clientesDeLaCelda(db, tenantId, PERIODO, "grooming", "pet_shop", "nunca")
    );
    assert(
      usaron.length === groomingPetShop?.nAmbas,
      "la lista de «sí usaron» tiene exactamente los de la celda",
      { lista: usaron.length, celda: groomingPetShop?.nAmbas }
    );
    assert(
      usaron.length + nunca.length === groomingPetShop?.nOrigen,
      "y las dos listas suman el total de la celda: no se pierde ni se duplica nadie",
      { usaron: usaron.length, nunca: nunca.length, total: groomingPetShop?.nOrigen }
    );
    assert(
      nunca.every((c) => typeof c.ultima_visita === "string" || c.ultima_visita === null),
      "la lista para actuar trae la última visita de cada cliente"
    );

    // =============================================================
    console.log("\n=== 5. Un cliente unificado cuenta una sola vez ===");

    // Se fusiona el cliente 1 hacia el 0: los dos usaron consulta, y
    // después de la fusión tienen que contar como UNO.
    const antes = await conAlcanceTenant(tenantId, (db) =>
      matrizDeAfinidad(db, tenantId, PERIODO)
    );
    await pool.query(
      `UPDATE propietarios SET unificado_hacia_id = $2, unificado_en = now()
        WHERE id = $1`,
      [datos.clientes[1], datos.clientes[0]]
    );
    await conAlcanceTenant(tenantId, (db) => recalcularBase(db, tenantId));
    const despues = await conAlcanceTenant(tenantId, (db) =>
      matrizDeAfinidad(db, tenantId, PERIODO)
    );
    assert(
      despues.clientesActivos === antes.clientesActivos - 1,
      "al unificar dos clientes, los activos bajan en uno",
      { antes: antes.clientesActivos, despues: despues.clientesActivos }
    );

    const consultaGrooming = despues.celdas.find(
      (c) => c.origen === "consulta" && c.destino === "grooming"
    );
    assert(
      consultaGrooming?.nOrigen === N - 1,
      "y la celda cuenta al cliente unificado una sola vez",
      consultaGrooming?.nOrigen
    );

    // Y la cadena encadenada: 2 → 1 → 0 tiene que resolver a 0.
    await pool.query(
      `UPDATE propietarios SET unificado_hacia_id = $2, unificado_en = now()
        WHERE id = $1`,
      [datos.clientes[2], datos.clientes[1]]
    );
    await conAlcanceTenant(tenantId, (db) => recalcularBase(db, tenantId));
    const enCadena = await conAlcanceTenant(tenantId, (db) =>
      matrizDeAfinidad(db, tenantId, PERIODO)
    );
    assert(
      enCadena.clientesActivos === antes.clientesActivos - 2,
      "una cadena de fusiones (2→1→0) resuelve hasta el final: tres clientes son uno",
      { antes: antes.clientesActivos, enCadena: enCadena.clientesActivos }
    );
    const quedanLosTres = await pool.query<{ n: string }>(
      `SELECT count(DISTINCT cliente_id) n FROM analisis_uso_linea
        WHERE tenant_id = $1 AND cliente_id = ANY($2::uuid[])`,
      [tenantId, [datos.clientes[0], datos.clientes[1], datos.clientes[2]]]
    );
    assert(
      quedanLosTres.rows[0].n === "1",
      "en la base solo queda el canónico de los tres",
      quedanLosTres.rows[0].n
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHAY FALLOS.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
