// LA FICHA DEL CLIENTE DICE LO MISMO QUE FINANZAS — cola C, punto 23.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_ficha_cliente_23.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ CONTRA FINANZAS Y NO CONTRA UN NÚMERO FIJO
// ---------------------------------------------------------------------
//
// El punto pide que el margen de la ficha use «el mismo costo que
// Finanzas». Un verificador que fijara el número esperado —«tiene que
// dar 72 000»— pasaría igual el día que Finanzas cambie su definición y
// la ficha no: es justo el defecto que vino a cerrar. Así que compara
// **las dos funciones entre sí**, con los mismos datos.
//
// Las cuatro cosas:
//
//   1. El margen de la ficha es IGUAL al acumulado de Rentabilidad.
//   2. Ese margen incluye el costo de referencia del producto, el de la
//      receta del servicio y la comisión aprobada. Antes la ficha sumaba
//      solo el costo del movimiento: con los cargos importados de
//      Medicavet, que no tienen movimiento, el margen salía igual al
//      gasto.
//   3. «Visitas» cuenta DÍAS: dos cuentas el mismo día son una visita, y
//      la ficha muestra también cuántas cuentas fueron.
//   4. Un cliente que solo compra —sin ninguna atención— tiene
//      historial: antes decía «nunca tuvo una atención cerrada».
//
// Y una quinta, del defecto que encontré de paso: una venta ANULADA no
// cuenta como ingreso en ninguna de las dos.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { congelarCostoDeCargo } from "../finanzas/costos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { construirBase } from "../finanzas/simulador";
import { riesgoDeAbandono, valorDeVida } from "../crm/indicadores";
import { rentabilidadPorCliente } from "../finanzas/rentabilidad";

const PREFIJO = "probe-fichacliente";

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
  exigirEntornoDeDesarrollo("verificar_ficha_cliente_23");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm", "ventas", "inventario"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      let seq = 0;
      const cliente = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono)
             VALUES ($1,$2,$3) RETURNING id`,
            [tenantId, nombre, `8700${String(1000 + ++seq)}`]
          )
        ).rows[0].id;

      /** Una cuenta cerrada en una fecha, con un cargo de producto SIN movimiento. */
      const venta = async (opciones: {
        propietarioId: string;
        dia: string;
        monto: number;
        presentacionId?: string | null;
        anulada?: boolean;
      }) => {
        const numero = (
          await db.query<{ n: number }>(
            `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
            [tenantId]
          )
        ).rows[0].n;
        const cuentaId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, propietario_id, numero, estado, abierta_en, cerrada_en)
             VALUES ($1,$2,$3,$4,$5::timestamptz,$5::timestamptz) RETURNING id`,
            [
              tenantId,
              opciones.propietarioId,
              numero,
              opciones.anulada ? "anulada" : "cobrada",
              `${opciones.dia}T10:00:00Z`,
            ]
          )
        ).rows[0].id;
        const cargo = await db.query<{ id: string }>(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
              linea_negocio, presentacion_id, creado_en)
           VALUES ($1,$2,'manual','Venta de prueba',1,$3,'farmacia',$4,$5::timestamptz)
           RETURNING id`,
          [
            tenantId,
            cuentaId,
            opciones.monto,
            opciones.presentacionId ?? null,
            `${opciones.dia}T10:00:00Z`,
          ]
        );
        // EL COSTO SE CONGELA AL VENDER (migración 327): los reportes ya no
        // lo recalculan contra el catálogo, leen el que quedó guardado. Un
        // cargo escrito a mano sin congelarlo se vería como «sin costo».
        await congelarCostoDeCargo(db, tenantId, cargo.rows[0].id);
        return cuentaId;
      };

      // ============================================================
      console.log("\n=== 0. Un producto CON costo de referencia y SIN movimiento ===");
      //
      // Es el caso de Medicavet: 48 868 cargos importados y cero
      // movimientos de inventario. El costo tiene que salir del costo de
      // referencia del producto, que es lo que la ficha no miraba.
      const unidad = (
        await db.query<{ codigo: string }>(
          // LA TABLA ES `fact_cat_unidad_medida`, en singular, y la
          // unidad es la de Hacienda: 'Unid', no 'unidad'.
          `SELECT codigo FROM fact_cat_unidad_medida WHERE codigo = 'Unid' LIMIT 1`
        )
      ).rows[0].codigo;
      const productoId = (
        await db.query<{ id: string }>(
          // NO HAY COLUMNA `tipo`: lo que el producto tiene es
          // `linea_negocio` (con FK al catálogo) y `unidad_base`.
          `INSERT INTO inv_productos
             (tenant_id, codigo, nombre, linea_negocio, unidad_base, costo_referencia)
           VALUES ($1,'PROBE-23','Producto de prueba','farmacia',$2,600) RETURNING id`,
          [tenantId, unidad]
        )
      ).rows[0].id;
      const presentacionId = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, nombre, codigo_interno, unidad_medida, factor,
              precio_venta, para_venta)
           -- para_venta EN TRUE: una presentación que no sirve ni para
           -- vender ni para consumir la rechaza un CHECK de la 095.
           VALUES ($1,$2,'Unidad','PROBE-23-U',$3,1,1000,true) RETURNING id`,
          [tenantId, productoId, unidad]
        )
      ).rows[0].id;

      // ============================================================
      console.log("\n=== 1. El margen de la ficha es el de Rentabilidad ===");
      const ana = await cliente("Ana Compra Producto");
      await venta({ propietarioId: ana, dia: "2026-03-02", monto: 1000, presentacionId });
      await venta({ propietarioId: ana, dia: "2026-05-11", monto: 1000, presentacionId });

      const v = await valorDeVida(db, tenantId, ana);
      const rent = await rentabilidadPorCliente(
        db,
        tenantId,
        { desde: "2000-01-01", hasta: "2100-01-01" },
        200
      );
      const suFila = rent.find((x) => x.propietarioId === ana);
      assert(
        suFila !== undefined && typeof suFila === "object",
        "Rentabilidad lo trae",
        suFila?.nombre
      );
      assert(
        v.margenAcumulado === suFila?.margenAcumulado,
        "EL MARGEN DE LA FICHA ES EXACTAMENTE EL DE RENTABILIDAD",
        { ficha: v.margenAcumulado, rentabilidad: suFila?.margenAcumulado }
      );
      assert(
        v.gastoAcumulado === 2000,
        "el gasto es el de los dos cargos",
        v.gastoAcumulado
      );
      // 2 × (1000 de precio − 600 de costo de referencia) = 800.
      assert(
        v.margenAcumulado === 800,
        "y el margen usa el COSTO DE REFERENCIA del producto: sin él daría 2 000",
        v.margenAcumulado
      );
      assert(
        v.cargosConCostoEstimado === 2,
        "y la ficha declara que ese costo es una estimación, no la compra real",
        v.cargosConCostoEstimado
      );

      // ============================================================
      console.log("\n=== 2. «Visitas» son DÍAS, no cuentas de caja ===");
      const beto = await cliente("Beto Paga Dos Veces");
      // Dos cuentas el mismo día: pagó aparte la consulta y la farmacia.
      await venta({ propietarioId: beto, dia: "2026-04-01", monto: 5000 });
      await venta({ propietarioId: beto, dia: "2026-04-01", monto: 3000 });
      await venta({ propietarioId: beto, dia: "2026-09-15", monto: 4000 });

      const vb = await valorDeVida(db, tenantId, beto);
      assert(
        vb.visitas.diasConCompra === 2,
        "DOS CUENTAS EL MISMO DÍA SON UNA VISITA: el cliente vino una vez",
        vb.visitas
      );
      assert(
        vb.visitas.cuentas === 3,
        "y las cuentas de caja se dicen aparte, que es la otra cifra",
        vb.visitas
      );
      assert(
        vb.lectura.includes("2 visita(s)") && vb.lectura.includes("3 cuentas"),
        "la lectura dice las DOS, porque no coinciden",
        vb.lectura
      );
      // UN CARGO DE TEXTO LIBRE NO ES UN CARGO SIN COSTO.
      //
      // Esta aserción la escribí al revés y el verificador me corrigió:
      // esperaba el aviso de «sin costo cargado» para las ventas de Beto,
      // que no tienen presentación ni servicio. `SIN_COSTO` solo cuenta
      // al cargo que TIENE algo que costar —un producto de inventario o
      // un servicio con receta— y no lo tiene cargado. Una línea escrita
      // a mano no tiene nada que costar, así que su margen ES su
      // ingreso, y avisar ahí sería ruido en cada cobro manual.
      assert(
        !vb.lectura.includes("no tienen costo cargado") && vb.margenAcumulado === 12000,
        "un cargo de texto libre no cuenta como «sin costo»: no hay nada que costarle",
        vb.margenAcumulado
      );

      // ============================================================
      console.log("\n=== 3. El que solo compra TIENE historial ===");
      //
      // El defecto: `riesgoDeAbandono` miraba solo atenciones cerradas, y
      // el cliente que pasa a comprar alimento y nunca entra al
      // consultorio salía con «nunca tuvo una atención cerrada».
      const carla = await cliente("Carla Solo Compra");
      for (const dia of ["2026-01-10", "2026-03-10", "2026-05-10", "2026-07-10"]) {
        await venta({ propietarioId: carla, dia, monto: 7000 });
      }
      const riesgo = await riesgoDeAbandono(db, tenantId, carla);
      assert(
        riesgo.visitas === 4,
        "sus cuatro compras son cuatro visitas",
        riesgo.visitas
      );
      assert(
        riesgo.nivel !== "sin_historial",
        "Y YA NO DICE «SIN HISTORIAL»: con cuatro compras hay intervalo habitual",
        riesgo.nivel
      );
      // LA MEDIANA DE [59, 61, 61] ES 61, no 60.
      //
      // Mi primera versión esperaba 59 o 60 y el verificador me corrigió:
      // del 10 de enero al 10 de marzo hay 59 días, y de marzo a mayo y
      // de mayo a julio hay 61. La mediana —y no el promedio, porque una
      // urgencia al día siguiente de un control arruinaría el promedio—
      // es 61.
      assert(
        riesgo.intervaloHabitual === 61,
        "su intervalo habitual es la MEDIANA de los días entre compras: 61",
        riesgo.intervaloHabitual
      );

      const nadie = await cliente("Dora Nunca Vino");
      const riesgoNadie = await riesgoDeAbandono(db, tenantId, nadie);
      assert(
        riesgoNadie.nivel === "sin_historial" && riesgoNadie.diasSinVenir === null,
        "y el que de verdad nunca vino sigue sin historial",
        riesgoNadie
      );
      assert(
        !riesgoNadie.lectura.includes("atención cerrada,"),
        "con una lectura que ya no habla solo de atenciones",
        riesgoNadie.lectura
      );

      // ============================================================
      console.log("\n=== 4. Una venta ANULADA no es un ingreso en ninguna de las dos ===");
      const elena = await cliente("Elena Venta Anulada");
      await venta({ propietarioId: elena, dia: "2026-06-01", monto: 10000 });
      await venta({ propietarioId: elena, dia: "2026-06-20", monto: 90000, anulada: true });

      const ve = await valorDeVida(db, tenantId, elena);
      assert(
        ve.gastoAcumulado === 10000,
        "la ficha NO cuenta la cuenta anulada (anularla no toca el cargo)",
        ve.gastoAcumulado
      );
      const rent2 = await rentabilidadPorCliente(
        db,
        tenantId,
        { desde: "2000-01-01", hasta: "2100-01-01" },
        200
      );
      const filaElena = rent2.find((x) => x.propietarioId === elena);
      assert(
        filaElena?.ingresos === 10000,
        "y Rentabilidad tampoco: las dos usan CUENTA_NO_ANULADA",
        filaElena?.ingresos
      );
      assert(
        ve.visitas.diasConCompra === 1,
        "y la visita anulada no cuenta como visita",
        ve.visitas
      );

      // ============================================================
      console.log("\n=== 4b. D-024: el simulador y los beneficios tampoco ===");
      // ============================================================
      //
      // El 9 de diciembre se agregó `CUENTA_NO_ANULADA` y DOS consultas
      // quedaron afuera porque no tenían la cuenta a mano: el modelo del
      // simulador y el límite de los beneficios de fidelización. Quedó
      // anotado como D-024 y Miguel pidió cerrarlo esa misma noche.
      //
      // Las dos aserciones van acá —y no en el verificador de resultados,
      // que es el lugar «natural»— porque este SÍ entra en la cadena
      // previa al despliegue y ese no. Un verificador fuera de la cadena
      // no protege nada: hoy mismo descubrí que cinco llevaban tiempo en
      // rojo sin que nadie se enterara (D-020).
      const modelo = await construirBase(db, tenantId, {
        periodo: { desde: "2000-01-01", hasta: "2100-01-01" },
      });
      // `ItemBase` no guarda el ingreso: guarda volumen y precio
      // unitario promedio, que es lo que el simulador necesita para
      // mover palancas. El ingreso del período es el producto.
      const ingresoDelModelo = modelo.items.reduce((a, i) => a + i.volumen * i.precio, 0);
      // EL MODELO ES DE TODA LA CLÍNICA, no de un cliente: esperaba
      // ₡10 000 y dio ₡52 000, que es la suma de todo lo sembrado en
      // este verificador. Así que la comparación correcta es contra una
      // consulta escrita APARTE, con y sin el criterio. La diferencia
      // entre las dos tiene que ser exactamente la cuenta anulada.
      const aparte = await db.query<{ con: string; sin: string }>(
        `SELECT sum(c.cantidad * c.precio_unitario - COALESCE(c.descuento, 0))
                  ::numeric(14,2)::text AS con,
                COALESCE(sum(c.cantidad * c.precio_unitario - COALESCE(c.descuento, 0))
                  FILTER (WHERE COALESCE(cu.estado, 'cobrada') <> 'anulada'), 0)
                  ::numeric(14,2)::text AS sin
           FROM vta_cargos c
           JOIN vta_cuentas cu ON cu.id = c.cuenta_id
          WHERE c.tenant_id = $1 AND c.anulado_en IS NULL`,
        [tenantId]
      );
      const conAnuladas = Number(aparte.rows[0].con);
      const sinAnuladas = Number(aparte.rows[0].sin);
      assert(
        Math.abs(ingresoDelModelo - sinAnuladas) < 1,
        "EL SIMULADOR coincide con la suma SIN las anuladas, no con la que las incluye",
        { modelo: ingresoDelModelo, sinAnuladas, conAnuladas }
      );
      assert(
        conAnuladas - sinAnuladas === 90000,
        "y la diferencia entre las dos es exactamente la cuenta anulada: el criterio muerde",
        conAnuladas - sinAnuladas
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
