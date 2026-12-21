// EL PARETO DE CLIENTES — punto 11 del 16/12 (el 13).
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_pareto_de_clientes.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR NO EXISTÍA, Y POR QUÉ IMPORTA
// ---------------------------------------------------------------------
//
// `paretoDeClientes` se entregó con la cola del 14/12 y **nada lo
// llamaba**: ni una pantalla ni una aserción. Un cálculo sin consumidor y
// sin prueba es un cálculo del que nadie puede decir si está bien. Esta
// noche se le hizo la pantalla; esto es la otra mitad.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE PODER VER FALLAR
// ---------------------------------------------------------------------
//
//   1. **El orden y las clases.** De mayor a menor por el criterio
//      pedido, con la clase A cerrando en el 80 % acumulado.
//   2. **«Visitas» son días con compra, no cuentas.** Dos cuentas del
//      mismo día son una visita; contarlas como dos infla el ticket
//      promedio a la mitad de lo que es y la clínica decide con eso.
//   3. **El criterio cambia el orden.** Si ordenar por margen diera lo
//      mismo que por ingresos, el selector sería decorativo.
//   4. **El riesgo sale del CRM, no de un criterio propio.** Un cliente
//      «en riesgo» acá y «al día» en el CRM sería imposible de decidir.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { paretoDeClientes } from "../finanzas/rentabilidad";

const PREFIJO = "probe-pareto-cli";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

let numero = 880000;
const siguienteNumero = () => ++numero;

async function main() {
  exigirEntornoDeDesarrollo("verificar_pareto_de_clientes");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const cajero = (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
           VALUES ($1,'Cajera',$2,'x',true,false) RETURNING id`,
          [tenantId, `${PREFIJO}-c@probe.test`]
        )
      ).rows[0].id;

      const crearCliente = async (nombre: string): Promise<string> =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,$2,'70000000')
             RETURNING id`,
            [tenantId, nombre]
          )
        ).rows[0].id;

      /**
       * EL COSTO ENTRA POR EL COSTO DE REFERENCIA DEL PRODUCTO.
       *
       * `vta_cargos` NO tiene columna de costo --lo comprobé cuando el
       * verificador murió con «column costo_unitario does not exist»--: el
       * costo sale de `COSTO_DIRECTO`, que usa el movimiento de inventario
       * y, cuando no hay, el `costo_referencia` del producto del cargo.
       * Esta prueba usa esa segunda rama, que además es la que Medicavet
       * usa de verdad: entró con 48 868 cargos importados y CERO
       * movimientos de inventario.
       */
      const crearProducto = async (nombre: string, costoReferencia: number): Promise<string> => {
        const producto = (
          await db.query<{ id: string }>(
            `INSERT INTO inv_productos
               (tenant_id, codigo, nombre, linea_negocio, unidad_base, costo_referencia)
             VALUES ($1,$2,$3,'farmacia','Unid',$4) RETURNING id`,
            [tenantId, `P-${nombre.slice(-6)}`, nombre, costoReferencia]
          )
        ).rows[0].id;
        return (
          await db.query<{ id: string }>(
            `INSERT INTO inv_presentaciones
               (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida, para_venta)
             VALUES ($1,$2,$3,'Unidad',1,'Unid',true) RETURNING id`,
            [tenantId, producto, `PR-${nombre.slice(-6)}`]
          )
        ).rows[0].id;
      };

      /** Una venta de un cliente en un día, con su presentación. */
      const vender = async (
        propietarioId: string,
        fecha: string,
        precio: number,
        presentacionId: string
      ) => {
        const cuenta = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, cerrada_en, numero)
             VALUES ($1,$2,'cobrada',$3::date,$3::date,$4) RETURNING id`,
            [tenantId, propietarioId, fecha, siguienteNumero()]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
              presentacion_id, creado_por, creado_en, linea_negocio)
           VALUES ($1,$2,'mostrador','Producto',1,$3,$4,$5,$6::date,'farmacia')`,
          [tenantId, cuenta, precio, presentacionId, cajero, fecha]
        );
      };

      const grande = await crearCliente("AAA Cliente Grande");
      const mediano = await crearCliente("BBB Cliente Mediano");
      const chico = await crearCliente("CCC Cliente Chico");

      const hoy = new Date();
      const dia = (atras: number) =>
        new Date(hoy.getTime() - atras * 86400000).toISOString().slice(0, 10);

      // DOS PRODUCTOS CON COSTOS MUY DISTINTOS: es lo que hace que el
      // orden por margen no sea el mismo que por ingresos.
      // 190 000 DE COSTO SOBRE UN PRECIO DE 400 000 y de 100 000: es el
      // caso real que el selector existe para mostrar --el cliente que
      // más factura comprando cosas caras de margen fino--. Con un costo
      // de 90 000 el grande ganaba también por margen y la aserción no
      // probaba nada.
      const caro = await crearProducto("Insumo caro", 190000);
      const barato = await crearProducto("Insumo barato", 5000);

      // EL GRANDE: dos ventas EL MISMO DÍA. Es la trampa que mide la
      // aserción de «visitas»: son dos cuentas y UNA sola visita.
      await vender(grande, dia(10), 400000, caro);
      await vender(grande, dia(10), 100000, caro);
      // Y otra en otro día, para que tenga dos visitas en total.
      await vender(grande, dia(5), 100000, caro);

      // EL MEDIANO: factura menos que el grande pero deja MÁS margen,
      // porque lo suyo casi no cuesta.
      await vender(mediano, dia(8), 300000, barato);

      await vender(chico, dia(3), 20000, barato);

      const periodo = { desde: dia(30), hasta: dia(0) };

      // =============================================================
      console.log("\n1. ORDEN, CLASES Y ACUMULADO");
      // =============================================================
      const porIngresos = await paretoDeClientes(db, tenantId, periodo, "ingresos");
      assert(
        porIngresos.clientes.map((c) => c.nombre)[0] === "AAA Cliente Grande",
        "por ingresos, el primero es el que más factura",
        porIngresos.clientes.map((c) => `${c.nombre}:${c.ingresos}`)
      );
      assert(
        porIngresos.clientes.every(
          (c, i, arr) => i === 0 || arr[i - 1].acumuladoPct <= c.acumuladoPct
        ),
        "el acumulado nunca baja: es una suma corrida",
        porIngresos.clientes.map((c) => c.acumuladoPct)
      );
      const ultimoA = [...porIngresos.clientes].filter((c) => c.clase === "A").pop();
      assert(
        !!ultimoA && ultimoA.acumuladoPct >= 80,
        "la clase A cierra en el 80 % acumulado, no antes",
        ultimoA?.acumuladoPct
      );
      assert(
        porIngresos.clientes.filter((c) => c.clase === "A").length === porIngresos.cuantos,
        "y «cuántos clientes hacen el 80 %» es exactamente la cantidad de clase A",
        { claseA: porIngresos.clientes.filter((c) => c.clase === "A").length, cuantos: porIngresos.cuantos }
      );

      // =============================================================
      console.log("\n2. VISITAS SON DÍAS CON COMPRA, NO CUENTAS");
      // =============================================================
      //
      // LA ASERCIÓN QUE MÁS IMPORTA DE LA TABLA: el grande tiene TRES
      // cuentas en DOS días. Contar cuentas daría 3 visitas y partiría el
      // ticket promedio casi a la mitad, y con ese número la clínica
      // decide a quién llamar.
      const elGrande = porIngresos.clientes.find((c) => c.propietarioId === grande)!;
      assert(
        elGrande.visitas === 2,
        "tres cuentas en dos días son DOS visitas: dos cuentas del mismo día son una sola",
        { visitas: elGrande.visitas }
      );
      assert(
        elGrande.ticketPromedio === Math.round((elGrande.ingresos / 2) * 100) / 100,
        "y el ticket promedio se divide por visitas, no por cuentas",
        { ingresos: elGrande.ingresos, ticket: elGrande.ticketPromedio }
      );

      // =============================================================
      console.log("\n3. EL CRITERIO CAMBIA EL ORDEN DE VERDAD");
      // =============================================================
      const porMargen = await paretoDeClientes(db, tenantId, periodo, "margen");
      assert(
        porMargen.clientes[0].propietarioId === mediano,
        "por margen gana el mediano: factura menos y deja más, que es la otra mitad de la pregunta",
        porMargen.clientes.map((c) => `${c.nombre}:${c.margen}`)
      );
      assert(
        porMargen.clientes[0].propietarioId !== porIngresos.clientes[0].propietarioId,
        "y el selector no es decorativo: los dos criterios dan primeros distintos"
      );

      // =============================================================
      console.log("\n4. EL RIESGO ES EL DEL CRM, NO UNO PROPIO");
      // =============================================================
      //
      // Con tres ventas recientes nadie está en riesgo: el criterio pide
      // tres visitas Y que haya pasado más del triple del intervalo
      // propio. Lo que se comprueba es que el campo exista y diga que no,
      // en vez de inventar un «hace mucho que no viene» acá.
      assert(
        porIngresos.clientes.every((c) => c.enRiesgo === false),
        "ningún cliente con ventas de esta semana figura en riesgo",
        porIngresos.clientes.map((c) => `${c.nombre}:${c.enRiesgo}`)
      );
      assert(
        porIngresos.enRiesgoDelOchenta === 0,
        "y la alerta del 80 % en riesgo es cero, que es lo que corresponde",
        porIngresos.enRiesgoDelOchenta
      );
      assert(
        porIngresos.clientes.every((c) => c.diasSinVenir !== null && c.diasSinVenir >= 0),
        "cada cliente trae hace cuántos días no viene, que es lo que la pantalla muestra",
        porIngresos.clientes.map((c) => c.diasSinVenir)
      );
    });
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
