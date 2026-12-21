// Prompt 10b — resultados, rentabilidad, flujo, presupuesto, IVA y simulador.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_resultados_10b.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo, y en el 06
// y el 08 eso escondió cuatro defectos reales.
//
// ---------------------------------------------------------------------
// LO QUE SE SIEMBRA, Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
// Una clínica descartable con números REDONDOS Y CALCULABLES A MANO, que
// es la única forma de probar un módulo de plata: si el fixture tuviera
// ruido, una aserción sobre el margen no podría decir «tiene que ser
// exactamente ₡X».
//
//   · ALIMENTO: se compra a ₡1 000 y se vende a ₡1 500. Margen 500.
//   · VACUNA: se compra a ₡2 000 y se vende a ₡5 000. Margen 3 000.
//   · PRODUCTO IMPORTADO con costo CERO: tiene que salir «sin costo» y
//     NUNCA con 100 % de margen. Es el caso real de Digital Vet.
//   · CASTRACIÓN: servicio de ₡60 000, 60 minutos, con receta de
//     insumos (2 vacunas de insumo = ₡4 000) y comisión del médico.
//   · una COMPRA POSTERIOR MÁS CARA del alimento sin tocar el precio:
//     tiene que disparar la alerta de erosión.
//   · GASTOS: unos de una línea y otros generales, para el reparto.
//   · COMPROBANTES: una factura y una nota de crédito, para el IVA.
//   · CUENTAS POR PAGAR y un GASTO RECURRENTE, para el flujo.
//
// Y las ocho aserciones que el prompt pide explícitamente, más las que
// aparecieron construyendo.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import { readFileSync } from "fs";
import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { margen, porLineaDeNegocio } from "../metricas/diccionario";
import { lista } from "../metricas/listas";
import {
  configuracionDelReparto,
  detalleDeLaLinea,
  estadoDeResultados,
  guardarReparto,
  mismoPeriodoAnioAnterior,
} from "../finanzas/resultados";
import {
  congelarCostoDeCargo,
  costoDeServicios,
  costosPorMinuto,
  guardarCostoMinuto,
} from "../finanzas/costos";
import {
  erosion,
  impactoDeDescuentos,
  itemsSinCosto,
  margenDeItems,
  matriz,
  pareto,
  puntoDeEquilibrio,
  rentabilidadPor,
  rentabilidadPorCliente,
  variacion,
} from "../finanzas/rentabilidad";
import { resumenIva } from "../finanzas/iva";
import { CTE_COSTO_RECETA, ultimoCostoConocido } from "../finanzas/costos";
import { proyeccionDeFlujo } from "../finanzas/flujoCaja";
import {
  crearPresupuesto,
  leerCsvDePresupuesto,
  seguimiento,
  semaforoDe,
} from "../finanzas/presupuesto";
import {
  construirBase,
  guardarEscenario,
  escenarios,
  simular,
  tornado,
  volumenNecesario,
  precioNecesario,
} from "../finanzas/simulador";
import { diagnostico, diagnosticosDe } from "../finanzas/diagnosticos";

const PREFIJO = "probe-resultados";

// EL PERÍODO ES FIJO Y NO RELATIVO A HOY, por el mismo motivo que en el
// 13b: con «este mes» una aserción que pasa en noviembre falla en
// diciembre sin que nadie toque el código.
const MES = { desde: "2025-06-01", hasta: "2025-06-30" };
const MES_ANTERIOR = { desde: "2025-05-01", hasta: "2025-05-31" };

let numeroDeCuenta = 810000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Igualdad de dinero: dos colones de tolerancia por el redondeo. */
function casi(a: number, b: number, tol = 2): boolean {
  return Math.abs(a - b) <= tol;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Fixture {
  tenantId: string;
  medicoId: string;
  clienteId: string;
  pacienteId: string;
  bodegaId: string;
  alimento: { productoId: string; presentacionId: string; loteId: string };
  vacuna: { productoId: string; presentacionId: string; loteId: string };
  importado: { productoId: string; presentacionId: string; loteId: string };
  castracionId: string;
  consultaId: string;
  motivoDescuentoId: string;
}

async function sembrar(tenantId: string): Promise<Fixture> {
  return conAlcanceTenant(tenantId, async (db) => {
    const medico = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. de los Resultados',$2,true,'VET-10B','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Doña Rentable','70000001')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Rocky','Canino',1) RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;
    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre) VALUES ($1,'PRI','Principal') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const producto = async (
      codigo: string,
      nombre: string,
      linea: string,
      precio: number
    ): Promise<{ productoId: string; presentacionId: string }> => {
      const p = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_productos (tenant_id, codigo, nombre, categoria, linea_negocio, unidad_base)
           VALUES ($1,$2,$3,'medicamento',$4,'unidad') RETURNING id`,
          [tenantId, codigo, nombre, linea]
        )
      ).rows[0].id;
      const pre = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
              precio_venta, para_venta, para_compra)
           VALUES ($1,$2,$4,'Unidad',1,'Unid',$3,true,true) RETURNING id`,
          [tenantId, p, precio, `${codigo}-U`]
        )
      ).rows[0].id;
      return { productoId: p, presentacionId: pre };
    };

    const alimento = await producto("ALI", "Alimento medicado", "pet_shop", 1500);
    const vacuna = await producto("VAC", "Vacuna polivalente", "vacunacion", 5000);
    const importado = await producto("IMP", "Producto importado sin costo", "farmacia", 9000);

    // Las compras: la del alimento a ₡1 000 y la de la vacuna a ₡2 000.
    //
    // CADA MOVIMIENTO SALE DE UN LOTE O ENTRA A UNO —lo impone un trigger
    // del 06—, así que cada compra crea su lote. No es ruido del
    // fixture: es la regla de stock de la base, y un verificador que la
    // esquivara probaría un inventario que no existe.
    const comprar = async (productoId: string, costo: number, fecha: string): Promise<string> => {
      const lote = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_lotes
             (tenant_id, producto_id, bodega_id, numero, costo_unitario, cantidad)
           VALUES ($1,$2,$3,$4,$5,0) RETURNING id`,
          [tenantId, productoId, bodega, `L-${fecha}-${costo}`, costo]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO inv_movimientos
           (tenant_id, tipo, producto_id, bodega_id, lote_id, cantidad_base, costo_unitario, creado_en)
         VALUES ($1,'compra',$2,$3,$4,100,$5,$6::timestamptz)`,
        [tenantId, productoId, bodega, lote, costo, fecha]
      );
      return lote;
    };
    const loteAlimento = await comprar(alimento.productoId, 1000, "2025-05-02");
    const loteVacuna = await comprar(vacuna.productoId, 2000, "2025-05-02");
    // EL PRODUCTO IMPORTADO SE COMPRA A CERO: es el caso de Digital Vet.
    const loteImportado = await comprar(importado.productoId, 0, "2025-05-02");
    // LA SEGUNDA COMPRA DEL ALIMENTO, MÁS CARA Y SIN TOCAR EL PRECIO:
    // es la que tiene que disparar la alerta de erosión.
    await comprar(alimento.productoId, 1300, "2025-06-20");

    const servicio = async (
      codigo: string,
      nombre: string,
      linea: string,
      precio: number,
      duracion: number
    ): Promise<string> =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min)
           VALUES ($1,$2,$3,$4,'medicina_general',$5,$6) RETURNING id`,
          [tenantId, codigo, nombre, linea, precio, duracion]
        )
      ).rows[0].id;

    // UN MOTIVO DE DESCUENTO REAL: la base exige que todo descuento
    // traiga su código de Hacienda, y el impacto por motivo necesita la
    // etiqueta que la clínica usa.
    const motivo = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_motivos_descuento (tenant_id, etiqueta, codigo_hacienda, exige_autorizacion)
         VALUES ($1,'Cliente frecuente','06',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const castracion = await servicio("CAS", "Castración", "cirugia", 60000, 60);
    const consulta = await servicio("CON", "Consulta general", "consulta", 20000, 30);
    // LA RECETA DE INSUMOS DE LA CASTRACIÓN: dos vacunas de insumo, a
    // ₡2 000 cada una. Son ₡4 000 de costo que ANTES DEL 10b no entraban
    // en el margen de la cirugía.
    await db.query(
      `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
       VALUES ($1,$2,$3,2)`,
      [tenantId, castracion, vacuna.presentacionId]
    );

    return {
      tenantId,
      medicoId: medico,
      clienteId: cliente,
      pacienteId: paciente,
      bodegaId: bodega,
      alimento: { ...alimento, loteId: loteAlimento },
      vacuna: { ...vacuna, loteId: loteVacuna },
      importado: { ...importado, loteId: loteImportado },
      castracionId: castracion,
      consultaId: consulta,
      motivoDescuentoId: motivo,
    };
  });
}

/** Un cargo de producto, con su movimiento de inventario y su costo. */
async function venderProducto(
  db: PoolClient,
  f: Fixture,
  d: {
    presentacionId: string;
    productoId: string;
    loteId: string;
    costo: number;
    precio: number;
    cantidad: number;
    linea: string;
    fecha: string;
    descuento?: number;
  }
): Promise<string> {
  const cuenta = (
    await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
       VALUES ($1,$2,'cobrada',$3::date,$4) RETURNING id`,
      [f.tenantId, f.clienteId, d.fecha, siguienteNumero()]
    )
  ).rows[0].id;
  const mov = (
    await db.query<{ id: string }>(
      `INSERT INTO inv_movimientos
         (tenant_id, tipo, producto_id, bodega_id, lote_id, cantidad_base, costo_unitario,
          presentacion_id, cantidad_presentacion, creado_en)
       VALUES ($1,'venta',$2,$3,$8,$4,$5,$6,$4,$7::date) RETURNING id`,
      [f.tenantId, d.productoId, f.bodegaId, d.cantidad, d.costo, d.presentacionId, d.fecha, d.loteId]
    )
  ).rows[0].id;
  const cargo = await db.query<{ id: string }>(
    `INSERT INTO vta_cargos
       (tenant_id, cuenta_id, origen, presentacion_id, descripcion, paciente_id, cantidad,
        precio_unitario, descuento, descuento_codigo, descuento_naturaleza, motivo_descuento_id,
        descuento_autorizado_por, linea_negocio, movimiento_id, creado_por, realizado_por, creado_en)
     VALUES ($1,$2,'mostrador',$3,$4,$5,$6,$7,$8,
             CASE WHEN $8::numeric > 0 THEN '06' END,
             CASE WHEN $8::numeric > 0 THEN 'monto' END,
             CASE WHEN $8::numeric > 0 THEN $13::uuid END,
             CASE WHEN $8::numeric > 0 THEN $11::uuid END,
             $9,$10,$11,$11,$12::date) RETURNING id`,
    [
      f.tenantId,
      cuenta,
      d.presentacionId,
      "Venta de producto",
      f.pacienteId,
      d.cantidad,
      d.precio,
      d.descuento ?? 0,
      d.linea,
      mov,
      f.medicoId,
      d.fecha,
      f.motivoDescuentoId,
    ]
  );
  // EL COSTO SE CONGELA, igual que en una venta real (migración 327). Los
  // reportes ya no recalculan el costo contra el catálogo: leen el que
  // quedó guardado al vender, así que un cargo escrito a mano sin
  // congelarlo se vería como «sin costo».
  await congelarCostoDeCargo(db, f.tenantId, cargo.rows[0].id);
  return cargo.rows[0].id;
}

/** Un cargo de servicio. El costo sale de la receta, no del cargo. */
async function venderServicio(
  db: PoolClient,
  f: Fixture,
  d: { servicioId: string; precio: number; cantidad: number; linea: string; fecha: string }
): Promise<string> {
  const cuenta = (
    await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
       VALUES ($1,$2,'cobrada',$3::date,$4) RETURNING id`,
      [f.tenantId, f.clienteId, d.fecha, siguienteNumero()]
    )
  ).rows[0].id;
  const cargo = await db.query<{ id: string }>(
    `INSERT INTO vta_cargos
       (tenant_id, cuenta_id, origen, servicio_id, descripcion, paciente_id, cantidad,
        precio_unitario, linea_negocio, creado_por, realizado_por, creado_en)
     VALUES ($1,$2,'atencion',$3,$4,$5,$6,$7,$8,$9,$9,$10::date) RETURNING id`,
    [
      f.tenantId,
      cuenta,
      d.servicioId,
      "Servicio",
      f.pacienteId,
      d.cantidad,
      d.precio,
      d.linea,
      f.medicoId,
      d.fecha,
    ]
  );
  // Mismo motivo que en el de producto: el costo de la receta se congela
  // al vender, no se recalcula en el reporte.
  await congelarCostoDeCargo(db, f.tenantId, cargo.rows[0].id);
  return cargo.rows[0].id;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_resultados_10b");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  const vecina = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-vecina`, `${PREFIJO}-vecina@probe.test`]
    )
  ).rows[0].id;
  for (const t of [tenantId, vecina]) {
    for (const modulo of ["expediente", "ventas", "inventario", "finanzas", "facturacion"]) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
         VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
        [t, modulo]
      );
    }
  }

  try {
    const f = await sembrar(tenantId);

    // =================================================================
    console.log("\n=== 1. Las ventas del mes, con números redondos ===");

    await conAlcanceTenant(tenantId, async (db) => {
      // 10 alimentos: ingreso 15 000, costo 10 000, margen 5 000.
      await venderProducto(db, f, {
        ...f.alimento,
        costo: 1000,
        precio: 1500,
        cantidad: 10,
        linea: "pet_shop",
        fecha: "2025-06-05",
      });
      // 4 vacunas: ingreso 20 000, costo 8 000, margen 12 000.
      await venderProducto(db, f, {
        ...f.vacuna,
        costo: 2000,
        precio: 5000,
        cantidad: 4,
        linea: "vacunacion",
        fecha: "2025-06-06",
      });
      // 1 importado sin costo: ingreso 9 000, costo 0. NO es 100 % de margen.
      await venderProducto(db, f, {
        ...f.importado,
        costo: 0,
        precio: 9000,
        cantidad: 1,
        linea: "farmacia",
        fecha: "2025-06-07",
      });
      // 2 castraciones: ingreso 120 000, costo de receta 2 × 4 000 = 8 000.
      await venderServicio(db, f, {
        servicioId: f.castracionId,
        precio: 60000,
        cantidad: 2,
        linea: "cirugia",
        fecha: "2025-06-10",
      });
      // 5 consultas sin receta: ingreso 100 000 y SIN COSTO cargado.
      await venderServicio(db, f, {
        servicioId: f.consultaId,
        precio: 20000,
        cantidad: 5,
        linea: "consulta",
        fecha: "2025-06-11",
      });
      // Un alimento con descuento, para el impacto de los descuentos.
      const cargoConDescuento = await venderProducto(db, f, {
        ...f.alimento,
        costo: 1000,
        precio: 1500,
        cantidad: 2,
        linea: "pet_shop",
        fecha: "2025-06-12",
        descuento: 600,
      });
      void cargoConDescuento;

      // EL MES ANTERIOR, para la comparación y la variación: la mitad de
      // alimento y el mismo precio.
      await venderProducto(db, f, {
        ...f.alimento,
        costo: 1000,
        precio: 1500,
        cantidad: 5,
        linea: "pet_shop",
        fecha: "2025-05-15",
      });
    });

    const linea = await conAlcanceTenant(tenantId, (db) => porLineaDeNegocio(db, tenantId, MES));
    const petShop = linea.find((l) => l.linea === "pet_shop");
    assert(
      petShop !== undefined && casi(petShop.ingresos, 17400) && casi(petShop.costo, 12000),
      "pet shop: ingreso 17 400 (12 unidades menos ₡600 de descuento) y costo 12 000",
      petShop
    );
    const cirugia = linea.find((l) => l.linea === "cirugia");
    assert(
      cirugia !== undefined && casi(cirugia.costo, 8000),
      "LA CIRUGÍA TIENE COSTO: ₡8 000 de la receta de insumos, que antes del 10b no se sumaba",
      cirugia
    );
    assert(
      cirugia !== undefined && casi(cirugia.margen, 112000),
      "y su margen es 120 000 − 8 000 = 112 000, no 120 000",
      cirugia?.margen
    );

    // =================================================================
    console.log("\n=== 2. El ítem sin costo NO es 100 % de margen ===");

    const items = await conAlcanceTenant(tenantId, (db) => margenDeItems(db, tenantId, MES));
    const imp = items.items.find((i) => i.nombre === "Producto importado sin costo");
    assert(imp !== undefined && imp.sinCosto === true, "el producto importado sale marcado «sin costo»", imp?.sinCosto);
    assert(
      imp !== undefined && imp.margenPct === 100 && imp.sinCosto,
      "su margen aritmético es 100 % y por eso viaja con la marca: la pantalla muestra la marca, no el 100 %",
      { pct: imp?.margenPct, sinCosto: imp?.sinCosto }
    );
    const sinCosto = await conAlcanceTenant(tenantId, (db) => itemsSinCosto(db, tenantId, MES));
    assert(
      sinCosto.length === 2 &&
        sinCosto.some((i) => i.motivo.includes("costo de compra")) &&
        sinCosto.some((i) => i.motivo.includes("receta")),
      "la lista de «sin costo» tiene los dos casos y distingue el motivo: producto sin costo y servicio sin receta",
      sinCosto.map((i) => `${i.nombre}: ${i.motivo}`)
    );
    assert(
      items.sinCosto === 2,
      "y la pantalla sabe cuántos son, que es lo que la guía §8.3 pide decir",
      items.sinCosto
    );

    // =================================================================
    console.log("\n=== 3. La suma del estado de resultados = el margen del 12 ===");

    await conAlcanceTenant(tenantId, async (db) => {
      const cat = (
        await db.query<{ id: string }>(
          `INSERT INTO fin_categorias_gasto (tenant_id, codigo, nombre) VALUES ($1,'alq','Alquiler')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      // 100 000 de alquiler: GENERAL, de ninguna línea.
      await db.query(
        `INSERT INTO fin_gastos (tenant_id, fecha, categoria_id, descripcion, monto, estado)
         VALUES ($1,'2025-06-03',$2,'Alquiler del local',100000,'real')`,
        [tenantId, cat]
      );
      // 20 000 de gasto DIRECTO de cirugía.
      await db.query(
        `INSERT INTO fin_gastos (tenant_id, fecha, categoria_id, descripcion, monto, linea_negocio, estado)
         VALUES ($1,'2025-06-04',$2,'Esterilización de instrumental',20000,'cirugia','real')`,
        [tenantId, cat]
      );
    });

    const estado = await conAlcanceTenant(tenantId, (db) =>
      estadoDeResultados(db, tenantId, MES, { reparto: false })
    );
    const margenDel12 = await conAlcanceTenant(tenantId, (db) => margen(db, tenantId, MES));
    assert(
      casi(estado.totales.margen, margenDel12.total),
      "LA SUMA DE LOS MÁRGENES POR LÍNEA ES EL MARGEN DE CONTRIBUCIÓN DEL DICCIONARIO DEL 12",
      { estado: estado.totales.margen, diccionario: margenDel12.total }
    );
    assert(
      casi(
        estado.totales.resultadoOperativo,
        estado.totales.margen - estado.totales.gastosDirectos - estado.totales.gastosGenerales
      ),
      "y el resultado operativo es margen − gastos directos − gastos generales",
      estado.totales
    );
    assert(
      casi(estado.totales.gastosGenerales, 100000) && casi(estado.totales.gastosDirectos, 20000),
      "el alquiler es general y el instrumental es directo de cirugía",
      { generales: estado.totales.gastosGenerales, directos: estado.totales.gastosDirectos }
    );
    assert(
      estado.salvedades.some((s) => s.includes("gestión")) &&
        estado.salvedades.some((s) => s.includes("no tienen costo cargado")),
      "el estado viaja con sus salvedades: que es de gestión y que hay cargos sin costo",
      estado.salvedades.length
    );

    // La lista del drill-down reproduce el número de la tarjeta.
    const listaMargen = lista("margen");
    const filasMargen = await conAlcanceTenant(tenantId, (db) =>
      listaMargen.filas(db, tenantId, MES)
    );
    const sumaLista = filasMargen.reduce((s, fila) => s + Number(fila.monto), 0);
    assert(
      casi(sumaLista, margenDel12.total),
      "la LISTA del margen suma exactamente el número de la tarjeta (regla del 12)",
      { lista: Math.round(sumaLista), tarjeta: margenDel12.total }
    );

    const detalle = await conAlcanceTenant(tenantId, (db) =>
      detalleDeLaLinea(db, tenantId, MES, "cirugia", "ingresos")
    );
    assert(detalle.length === 1 && casi(detalle[0].ingreso ?? 0, 120000), "el drill-down de cirugía lleva a su cargo", detalle[0]?.ingreso);

    // =================================================================
    console.log("\n=== 4. Cambiar el criterio de reparto NO mueve ningún margen ===");

    const margenesSinReparto = new Map(estado.lineas.map((l) => [l.linea, l.margen]));
    const porCriterio: Record<string, { margenes: Map<string, number>; resultados: Map<string, number | null> }> = {};
    for (const criterio of ["por_ingresos", "por_horas", "por_metros"] as const) {
      await conAlcanceTenant(tenantId, (db) =>
        guardarReparto(db, tenantId, f.medicoId, {
          criterio,
          activo: true,
          metros: [
            { linea: "cirugia", metros: 20 },
            { linea: "pet_shop", metros: 10 },
            { linea: "consulta", metros: 15 },
            { linea: "vacunacion", metros: 5 },
            { linea: "farmacia", metros: 5 },
          ],
        })
      );
      const e = await conAlcanceTenant(tenantId, (db) => estadoDeResultados(db, tenantId, MES));
      porCriterio[criterio] = {
        margenes: new Map(e.lineas.map((l) => [l.linea, l.margen])),
        resultados: new Map(e.lineas.map((l) => [l.linea, l.resultadoOperativo])),
      };
      assert(
        e.reparto.activo && e.reparto.criterio === criterio,
        `el reparto ${criterio} queda activo y declarado en la respuesta`,
        e.reparto.criterio
      );
      assert(
        [...e.lineas].every((l) => casi(l.margen, margenesSinReparto.get(l.linea) ?? -1)),
        `con el criterio ${criterio}, NINGÚN margen de contribución cambió`,
        [...e.lineas].map((l) => `${l.linea}:${l.margen}`)
      );
      const repartido = e.lineas.reduce((s, l) => s + (l.generalesRepartidos ?? 0), 0);
      assert(
        casi(repartido, e.totales.gastosGenerales),
        `y el reparto ${criterio} distribuye los 100 000 completos, sin perder ni inventar`,
        repartido
      );
    }
    assert(
      [...porCriterio.por_ingresos.resultados.entries()].some(
        ([l, v]) => !casi(v ?? 0, porCriterio.por_metros.resultados.get(l) ?? 0, 1)
      ),
      "el RESULTADO después del reparto sí cambia entre criterios: es lo que la pantalla advierte",
      {
        ingresos: [...porCriterio.por_ingresos.resultados.entries()],
        metros: [...porCriterio.por_metros.resultados.entries()],
      }
    );
    const cfg = await conAlcanceTenant(tenantId, (db) => configuracionDelReparto(db, tenantId));
    assert(cfg.criterio === "por_metros" && cfg.activo, "la configuración del reparto quedó guardada", cfg.criterio);

    // El año anterior no tiene datos: la comparación dice `null`, no cero.
    assert(
      estado.comparacion.anioAnterior === null,
      "sin datos del año anterior la comparación es null y no un cero que diría «vendimos cero»",
      estado.comparacion.anioAnterior
    );
    assert(
      mismoPeriodoAnioAnterior(MES).desde === "2024-06-01",
      "el mismo período del año anterior se calcula día por día",
      mismoPeriodoAnioAnterior(MES)
    );

    // =================================================================
    console.log("\n=== 5. El costo real del servicio: insumos + tiempo ===");

    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(`INSERT INTO salas (tenant_id, nombre, tipo) VALUES ($1,'Quirófano','quirofano')`, [
        tenantId,
      ]);
      await guardarCostoMinuto(db, tenantId, f.medicoId, {
        ambito: "rol",
        clave: "medico",
        costoMinuto: 100,
        vigenteDesde: "2025-01-01",
      });
      const sala = (
        await db.query<{ id: string }>(`SELECT id FROM salas WHERE tenant_id = $1`, [tenantId])
      ).rows[0].id;
      await guardarCostoMinuto(db, tenantId, f.medicoId, {
        ambito: "sala",
        clave: sala,
        costoMinuto: 50,
        vigenteDesde: "2025-01-01",
      });
    });

    const costos = await conAlcanceTenant(tenantId, (db) =>
      costoDeServicios(db, tenantId, MES.hasta)
    );
    const cas = costos.find((c) => c.servicio === "Castración");
    assert(
      cas !== undefined && casi(cas.insumos, 4000) && casi(cas.tiempoPersonal, 6000) && casi(cas.tiempoSala, 3000),
      "castración: ₡4 000 de insumos + 60 min × ₡100 de médico + 60 min × ₡50 de sala",
      cas
    );
    assert(cas !== undefined && casi(cas.total, 13000), "y su costo real es ₡13 000", cas?.total);
    const con = costos.find((c) => c.servicio === "Consulta general");
    assert(
      con !== undefined && con.faltantes.some((x) => x.includes("receta")),
      "la consulta dice qué le falta: no tiene receta de insumos cargada",
      con?.faltantes
    );
    const cpm = await conAlcanceTenant(tenantId, (db) => costosPorMinuto(db, tenantId, MES.hasta));
    assert(cpm.length === 2, "los dos costos por minuto quedaron guardados con su etiqueta", cpm.map((c) => `${c.etiqueta}:${c.costoMinuto}`));
    let rechazo = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await guardarCostoMinuto(db, tenantId, f.medicoId, {
          ambito: "rol",
          clave: "rol_que_no_existe",
          costoMinuto: 10,
          vigenteDesde: "2025-01-01",
        });
      } catch (err) {
        rechazo = (err as Error).message;
      }
    });
    assert(rechazo.includes("No existe el rol"), "un rol inventado se rechaza con su motivo", rechazo);

    // =================================================================
    console.log("\n=== 6. Erosión de margen ===");

    const ero = await conAlcanceTenant(tenantId, (db) => erosion(db, tenantId));
    const alertaAlimento = ero.alertas.find((a) => a.nombre === "Alimento medicado");
    assert(
      alertaAlimento !== undefined && alertaAlimento.tipo === "costo_subio",
      "LA COMPRA MÁS CARA SIN AJUSTE DE PRECIO DISPARA LA ALERTA",
      alertaAlimento?.mensaje
    );
    assert(
      alertaAlimento !== undefined && casi(alertaAlimento.subidaPct ?? 0, 30, 0.1),
      "y dice cuánto subió: de ₡1 000 a ₡1 300 es 30 %",
      alertaAlimento?.subidaPct
    );
    const bajoMinimo = ero.alertas.filter((a) => a.tipo === "bajo_minimo");
    assert(
      bajoMinimo.length === 0,
      `con un margen mínimo del ${ero.margenMinimo} %, la castración (78 %) no entra: su margen está bien`,
      bajoMinimo.map((a) => a.nombre)
    );

    // Un servicio caro de hacer y barato de vender: ese sí tiene que entrar.
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio, duracion_min)
         VALUES ($1,'BAR','Baño barato','grooming',5000,60)`,
        [tenantId]
      );
      const id = (
        await db.query<{ id: string }>(`SELECT id FROM inv_servicios WHERE codigo = 'BAR' AND tenant_id = $1`, [
          tenantId,
        ])
      ).rows[0].id;
      await db.query(
        `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
         VALUES ($1,$2,$3,1)`,
        [tenantId, id, f.vacuna.presentacionId]
      );
    });
    const ero2 = await conAlcanceTenant(tenantId, (db) => erosion(db, tenantId));
    const bajo = ero2.alertas.find((a) => a.nombre === "Baño barato");
    assert(
      bajo !== undefined && bajo.tipo === "bajo_minimo" && (bajo.margenPct ?? 0) < 0,
      "un servicio que cuesta más de lo que cobra entra con margen NEGATIVO",
      { margen: bajo?.margenPct, mensaje: bajo?.mensaje }
    );

    // =================================================================
    console.log("\n=== 7. Pareto, matriz, descuentos y variación ===");

    const par = pareto(items.items);
    // EL PARETO YA NO CORTA EN EL 80 %: devuelve TODO, clasificado.
    //
    // La asercion vieja pedia que cortara --«el Pareto corta cuando el
    // acumulado llega al 80 %»-- y eso era el defecto, no la garantia: de
    // 412 items se veian los del 80 % y el resto del catalogo no se veia
    // nunca. Quien corta ahora es la pantalla, que puede mostrar el resto.
    assert(
      par.items.length === items.items.length,
      "el Pareto devuelve TODOS los items, no solo los del 80 %",
      `${par.items.length} de ${items.items.length}`
    );
    assert(
      par.cuantos >= 1 && par.cuantos <= items.items.length,
      "y dice cuantos forman ese 80 %, que es el dato que la lectura usa",
      par.lectura
    );
    // LOS DE MARGEN CERO O NEGATIVO VAN AL FINAL, NO SE DESCARTAN. Antes
    // se filtraban antes de ordenar: los que mas urge mirar no aparecian.
    const enCero = items.items.filter((i) => i.margen <= 0).length;
    assert(
      par.enCero === enCero,
      "los de margen cero o negativo estan en la lista, contados aparte",
      `${par.enCero} en cero o negativo`
    );
    assert(
      par.items.slice(-par.enCero || par.items.length).every((f) => f.margen <= 0) ||
        par.enCero === 0,
      "y van al FINAL, despues de los que aportan"
    );
    // LA CLASE A INCLUYE AL QUE CRUZA EL 80 %, no empieza en B. El item
    // que completa el ochenta es parte del ochenta; clasificarlo al reves
    // deja fuera de la clase A justo al que lo completa.
    const claseA = par.items.filter((f) => f.clase === "A");
    assert(
      claseA.length === par.cuantos &&
        (claseA.length === 0 || claseA[claseA.length - 1].acumuladoPct >= 80),
      "la clase A llega hasta cruzar el 80 %, incluyendo al item que lo cruza",
      claseA.map((f) => `${f.nombre}:${f.acumuladoPct}%`)
    );

    // POR INGRESOS TAMBIEN, que es la otra mitad de la pregunta y hasta
    // el 14/12 no se podia hacer.
    const porIngresos = pareto(items.items, undefined, "ingresos");
    assert(
      porIngresos.criterio === "ingresos" &&
        porIngresos.items.length === items.items.length,
      "el Pareto tambien se calcula por INGRESOS, no solo por margen",
      porIngresos.lectura
    );
    assert(
      porIngresos.items.every(
        (f, i) => i === 0 || f.ingresos <= porIngresos.items[i - 1].ingresos || f.ingresos <= 0
      ),
      "y ordenado por ingresos de mayor a menor, no por margen"
    );
    // EL ORDEN CAMBIA DE VERDAD con el criterio: si los dos devolvieran lo
    // mismo, el selector seria decorativo.
    const mismoOrden =
      par.items.length > 1 &&
      par.items.every((f, i) => f.nombre === porIngresos.items[i].nombre);
    assert(
      !mismoOrden || par.items.length <= 1,
      "y los dos criterios NO dan el mismo orden: el selector hace algo",
      mismoOrden ? "ambos dan el mismo orden" : "ordenes distintos"
    );
    const mat = matriz(items.items);
    assert(
      mat.sinClasificar === 2,
      "los dos ítems sin costo NO se clasifican en ningún cuadrante: se cuentan aparte",
      mat.sinClasificar
    );
    assert(
      mat.items.filter((i) => !i.sinCosto).length === 3,
      "y los tres con costo sí quedan clasificados",
      mat.items.filter((i) => !i.sinCosto).map((i) => `${i.nombre}:${i.cuadrante}`)
    );
    // LOS NOMBRES CLÁSICOS DE LA INGENIERÍA DE MENÚ, con su acción
    // (pedido de Miguel del 2026-11-30). Viajan CON los datos: la
    // pantalla tenía su propia copia de los cuatro nombres y el asesor
    // leía otra lista, así que podían decir cosas distintas.
    assert(
      mat.cuadrantes.map((c) => c.nombre).join(" · ") ===
        "Estrella · Caballo de batalla · Enigma · Perro",
      "LA MATRIZ VIAJA CON SUS CUATRO NOMBRES: Estrella, Caballo de batalla, Enigma y Perro",
      mat.cuadrantes.map((c) => c.nombre)
    );
    assert(
      mat.cuadrantes.every((c) => c.explicacion.length > 10 && c.accion.length > 10),
      "y cada uno con su explicación y su ACCIÓN: un cuadrante sin qué hacer es una etiqueta",
      mat.cuadrantes.map((c) => `${c.nombre}: ${c.accion.slice(0, 30)}…`)
    );
    // -----------------------------------------------------------------
    // UN COLOR POR CUADRANTE — punto 4 de la cola del 14 de diciembre
    // -----------------------------------------------------------------
    //
    // El color vive en el frontend (`lib/coloresDeCuadrante.ts`) porque
    // son clases de Tailwind, pero LAS CLAVES son del backend. Si alguien
    // agrega un quinto cuadrante acá y no pasa por el mapa, ese cuadrante
    // sale sin color: no falla, no avisa, no se ve.
    //
    // La comprobación cruzada vive en ESTE verificador y no en el del
    // frontend por una razón de ambiente, no de diseño: el contenedor del
    // frontend no monta `backend/`, y el del backend sí ve los dos
    // árboles (`/app/frontend-src`). Intentarlo del otro lado revienta
    // con ENOENT.
    //
    // La primera versión del mapa escribió la cuarta clave como
    // `ni_volumen_ni_margen`, que no existe --es `a_revisar`--, y el
    // cuadrante entero se habría dibujado sin color. Lo atrapó esto.
    const mapaDeColores = readFileSync(
      "/app/frontend-src/lib/coloresDeCuadrante.ts",
      "utf8"
    );
    for (const c of mat.cuadrantes) {
      assert(
        new RegExp(`^  ${c.clave}: ` + "{$", "m").test(mapaDeColores),
        `el cuadrante «${c.nombre}» (${c.clave}) tiene color en el mapa del frontend`,
        c.clave
      );
    }
    const clavesDelMapa = [...mapaDeColores.matchAll(/^  ([a-z_]+): \{$/gm)].map(
      (m) => m[1]
    );
    assert(
      clavesDelMapa.length === mat.cuadrantes.length,
      "y el mapa NO tiene colores de más: tantos como cuadrantes hay",
      { mapa: clavesDelMapa, backend: mat.cuadrantes.map((c) => c.clave) }
    );

    // -----------------------------------------------------------------
    // LA MATRIZ SE DIBUJA EN 2 x 2, Y CADA CUADRANTE EN SU CELDA
    // -----------------------------------------------------------------
    //
    // Pedido de Miguel del 15/12. Hasta hoy los cuatro cuadrantes se
    // dibujaban con `REJILLA_DE_TARJETAS` --`auto-fit` de 240px--, o sea
    // cuatro tarjetas en fila, o en dos, o en una, SEGUN EL ANCHO DE LA
    // VENTANA. Eso es una lista: en una matriz la POSICION es el dato, y
    // «se vende mucho y deja poco» tiene que leerse de que esta arriba a
    // la izquierda sin leer la etiqueta.
    //
    // Se afirma la DISPOSICION y no el aspecto, porque es lo que importa
    // y lo unico que un verificador puede sostener sin un navegador: que
    // las dos filas existan, que sean dos y dos, y que cada cuadrante
    // caiga donde la tecnica lo pone.
    const matrizTsx = readFileSync(
      "/app/frontend-src/components/finanzas/MatrizVolumenMargen.tsx",
      "utf8"
    );
    const filas = [...matrizTsx.matchAll(/^  \["([a-z_]+)", "([a-z_]+)"\],$/gm)].map((m) => [
      m[1],
      m[2],
    ]);
    assert(filas.length === 2, "la matriz declara DOS filas, no una lista", filas);
    assert(
      filas.every((f) => f.length === 2),
      "y dos columnas en cada fila",
      filas
    );
    // ARRIBA A LA DERECHA, LO MEJOR. Es la convencion de la ingenieria de
    // menu: el margen crece hacia la derecha y el volumen hacia arriba.
    assert(filas[0]?.[1] === "estrella", "Estrella va arriba a la derecha", filas[0]);
    assert(
      filas[0]?.[0] === "volumen_sin_margen",
      "Caballo de batalla --mucho volumen, poco margen-- arriba a la izquierda",
      filas[0]
    );
    assert(
      filas[1]?.[1] === "margen_sin_volumen",
      "Enigma --buen margen, poco volumen-- abajo a la derecha",
      filas[1]
    );
    assert(filas[1]?.[0] === "a_revisar", "Perro abajo a la izquierda", filas[1]);

    // Los cuatro, una sola vez cada uno: un cuadrante repetido dejaria
    // otro sin dibujar y el 2 x 2 mentiria.
    const enLaMatriz = filas.flat().sort();
    assert(
      JSON.stringify(enLaMatriz) === JSON.stringify([...mat.cuadrantes.map((c) => c.clave)].sort()),
      "y estan los cuatro del backend, una sola vez cada uno",
      enLaMatriz
    );

    // LOS DOS EJES ESTAN ROTULADOS. Sin rotulos, el 2 x 2 es un adorno:
    // quien no conoce la tecnica no sabe que el eje de abajo es margen.
    assert(
      /Menos margen/.test(matrizTsx) && /M\u00e1s margen/.test(matrizTsx),
      "el eje horizontal dice que mide (margen)"
    );
    assert(
      /volumen/i.test(matrizTsx) && /writingMode/.test(matrizTsx),
      "y el vertical tambien, escrito en vertical para no robarle ancho a las celdas"
    );

    // Y LA PANTALLA YA NO LA DIBUJA COMO LISTA.
    const gestionTsx = readFileSync("/app/frontend-src/pages/finanzas/Gestion.tsx", "utf8");
    assert(
      /<MatrizVolumenMargen/.test(gestionTsx),
      "Finanzas usa el componente de la matriz"
    );
    assert(
      !/REJILLA_DE_TARJETAS[^]{0,400}items\.matriz\.cuadrantes\.map/.test(gestionTsx),
      "y ya no dibuja los cuadrantes con la rejilla de tarjetas"
    );

    // -----------------------------------------------------------------
    // EL PARETO Y LA MATRIZ CLASIFICAN IGUAL
    // -----------------------------------------------------------------
    //
    // La tabla del Pareto muestra el cuadrante de cada fila. Si lo
    // calculara aparte, «Consulta general» podría salir Estrella en la
    // matriz y Enigma tres centímetros más abajo, en la misma pantalla y
    // sin que nada falle. Por eso `pareto()` RECIBE la clasificación.
    const parConCuadrante = pareto(items.items, mat);
    const porNombre = new Map(mat.items.map((i) => [i.nombre, i]));
    assert(
      parConCuadrante.items.every((f) => {
        const enMatriz = porNombre.get(f.nombre);
        if (!enMatriz) return false;
        return f.cuadrante === (enMatriz.sinCosto ? null : enMatriz.cuadrante);
      }),
      "cada fila del Pareto trae EL MISMO cuadrante que la matriz, ítem por ítem",
      parConCuadrante.items.map((f) => `${f.nombre}:${f.cuadrante}`)
    );
    assert(
      par.items.every((f) => f.cuadrante === null),
      "y sin clasificación el cuadrante es null, no un cuadrante inventado",
      par.items.map((f) => f.cuadrante)
    );

    const caballo = mat.cuadrantes.find((c) => c.clave === "volumen_sin_margen");
    assert(
      caballo?.nombre === "Caballo de batalla" && /precio o costo/i.test(caballo?.accion ?? ""),
      "«volumen sin margen» es el caballo de batalla, y su acción es revisar precio o costo",
      caballo
    );

    const desc = await conAlcanceTenant(tenantId, (db) => impactoDeDescuentos(db, tenantId, MES));
    assert(casi(desc.total, 600), "el descuento del mes son ₡600", desc.total);
    // SE COMPARA CONTRA EL NOMBRE QUE LA BASE TIENE, no contra «Dra.».
    //
    // La aserción pedía que el nombre agrupado contuviera «Dra.», y desde
    // la migración 269 el título NO vive adentro de `personas.nombre`:
    // vive en `personas.titulo`, a propósito, para que ninguna pantalla
    // tenga que quitárselo con una expresión regular. El fixture inserta
    // «Dra. de los Resultados» y la base guarda, bien, «de los
    // Resultados».
    //
    // Lo que importa es la propiedad --que el descuento quede agrupado
    // bajo LA PERSONA QUE LO APLICÓ-- y eso se comprueba contra el id,
    // no contra una cadena que el modelo ya no promete.
    const quienDescontó = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ nombre: string }>(`SELECT nombre FROM personas WHERE id = $1`, [f.medicoId])
    );
    assert(
      desc.porPersona.length === 1 &&
        desc.porPersona[0].persona === quienDescontó.rows[0].nombre,
      "y se agrupa por la persona que lo aplicó",
      { agrupado: desc.porPersona, enLaBase: quienDescontó.rows[0].nombre }
    );
    assert(
      desc.lectura.includes("margen"),
      "la lectura dice que el descuento sale del margen, no del precio",
      desc.lectura
    );

    const vari = await conAlcanceTenant(tenantId, (db) => variacion(db, tenantId, MES, MES_ANTERIOR));
    const vps = vari.find((v) => v.linea === "pet_shop");
    assert(
      vps !== undefined && casi(vps.porVolumen + vps.porPrecio + vps.porMezcla, vps.diferencia, 1),
      "la descomposición cierra exacta: volumen + precio + mezcla = la diferencia",
      vps
    );
    assert(
      vps !== undefined && vps.porVolumen > 0,
      "pet shop vendió 12 unidades contra 5: la parte de volumen es positiva",
      vps?.porVolumen
    );

    // =================================================================
    console.log("\n=== 8. Punto de equilibrio y rentabilidad por cliente ===");

    const eq = await conAlcanceTenant(tenantId, (db) => puntoDeEquilibrio(db, tenantId, MES));
    assert(casi(eq.costosFijos, 120000), "los costos fijos del mes son los 120 000 de gasto", eq.costosFijos);
    assert(
      eq.facturacionNecesaria !== null &&
        casi(eq.facturacionNecesaria, eq.costosFijos / ((eq.margenPct ?? 0) / 100), 50),
      "la facturación necesaria es costos fijos ÷ margen porcentual",
      { necesaria: eq.facturacionNecesaria, margenPct: eq.margenPct }
    );
    assert(
      eq.supuestos.some((s) => s.includes("fijo de variable")),
      "y declara el supuesto fuerte: `fin_gastos` no distingue fijo de variable",
      eq.supuestos.length
    );

    const clientes = await conAlcanceTenant(tenantId, (db) =>
      rentabilidadPorCliente(db, tenantId, MES)
    );
    assert(
      clientes.length === 1 && casi(clientes[0].margen, margenDel12.total),
      "con un solo cliente, su margen es todo el margen de la clínica",
      { cliente: clientes[0]?.margen, total: margenDel12.total }
    );
    assert(
      clientes[0] !== undefined && clientes[0].margenAcumulado > clientes[0].margen,
      "y el acumulado de toda su historia es mayor que el del mes (compró en mayo también)",
      { mes: clientes[0]?.margen, acumulado: clientes[0]?.margenAcumulado }
    );

    const porMedico = await conAlcanceTenant(tenantId, (db) =>
      rentabilidadPor(db, tenantId, MES, "medico")
    );
    assert(
      porMedico.length === 1 && porMedico[0].participacionPct === 100,
      "con una sola médica, su participación en el margen es el 100 %",
      porMedico[0]?.participacionPct
    );

    // =================================================================
    console.log("\n=== 9. IVA del período ===");

    await conAlcanceTenant(tenantId, async (db) => {
      const emisor = (
        await db.query<{ id: string }>(
          `INSERT INTO fact_emisores
             (tenant_id, nombre, tipo_identificacion, numero_identificacion, codigo_actividad_economica,
              ubicacion_provincia, ubicacion_canton, ubicacion_distrito, ubicacion_otras_senas, correo,
              proveedor_sistemas)
           VALUES ($1,'Clínica de prueba','01','111111111','862001','1','01','01','Local','a@b.cr',
                   '310000000000')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      // LA CLAVE Y EL CONSECUTIVO TIENEN FORMATO IMPUESTO POR LA BASE
      // (50 y 20 dígitos): el fixture los respeta en vez de aflojar el
      // CHECK, porque ese CHECK es lo que impide mandarle basura a
      // Hacienda.
      let n = 0;
      const comprobante = async (tipo: string, total: number, impuesto: number, fecha: string) => {
        n += 1;
        await db.query(
          `INSERT INTO fact_comprobantes
             (tenant_id, emisor_id, tipo_comprobante, sucursal, terminal, condicion_venta,
              clave, consecutivo, fecha_emision, moneda,
              total_venta, total_venta_neta, total_gravado, total_impuesto, total_comprobante, estado)
           VALUES ($1,$2,$3,'001','00001','01',$4,$5,$6::date,'CRC',$7,$7,$7,$8,$9,'aceptado')`,
          [
            tenantId,
            emisor,
            tipo,
            String(n).padStart(50, "5"),
            String(n).padStart(20, "7"),
            fecha,
            total,
            impuesto,
            total + impuesto,
          ]
        );
      };
      // Factura por 100 000 + 13 000 de IVA, y una nota de crédito por
      // 10 000 + 1 300: el IVA neto son 11 700.
      await comprobante("01", 100000, 13000, "2025-06-15");
      await comprobante("03", 10000, 1300, "2025-06-20");
    });

    const iva = await conAlcanceTenant(tenantId, (db) => resumenIva(db, tenantId, MES));
    assert(
      casi(iva.ventas.impuestoFacturado, 13000) && casi(iva.ventas.impuestoNotasCredito, 1300),
      "el IVA facturado y el de las notas de crédito salen separados",
      iva.ventas
    );
    assert(
      casi(iva.ventas.impuestoNeto, 11700),
      "EL IVA DE VENTAS ES LA SUMA DE LOS COMPROBANTES MENOS LAS NOTAS DE CRÉDITO",
      iva.ventas.impuestoNeto
    );
    assert(
      iva.advertencias.some((a) => a.includes("NO es la declaración")) &&
        iva.advertencias.some((a) => a.includes("proporcionalidad")) &&
        iva.advertencias.some((a) => a.includes("formulario 150")),
      "y viaja con sus tres advertencias: no es la declaración, no aplica proporcionalidad, y el formulario vigente es el 150",
      iva.advertencias.length
    );
    assert(
      iva.fuenteOficial.includes("150") && /no se pudo/i.test(iva.fuenteOficial),
      "la fuente oficial dice qué se confirmó y qué no",
      iva.fuenteOficial
    );
    assert(
      iva.sinComprobantes === null,
      "y con comprobantes de verdad NO aparece la explicación del cero: no hay nada que explicar",
      iva.sinComprobantes
    );

    // EL CERO QUE NO ES CERO (reporte de Medicavet: «el IVA del período
    // sale en cero»). Mayo tiene ventas cobradas y NINGÚN comprobante
    // electrónico, que es exactamente la situación de Medicavet: 21 381
    // cuentas cargadas desde Digital Vet y cero facturas emitidas.
    //
    // Lo que se comprueba NO es que el IVA deje de ser cero --no puede
    // dejar de serlo sin inventar una tarifa que nadie declaró-- sino que
    // el resumen DIGA POR QUÉ, con los números de las ventas que quedaron
    // sin comprobante.
    const ivaSinFacturas = await conAlcanceTenant(tenantId, (db) =>
      resumenIva(db, tenantId, MES_ANTERIOR)
    );
    assert(
      casi(ivaSinFacturas.ventas.impuestoNeto, 0),
      "en un mes sin comprobantes el IVA sigue dando cero: eso es correcto",
      ivaSinFacturas.ventas.impuestoNeto
    );
    assert(
      ivaSinFacturas.sinComprobantes !== null &&
        ivaSinFacturas.sinComprobantes.cuentas > 0 &&
        ivaSinFacturas.sinComprobantes.montoVendido > 0,
      "PERO EL RESUMEN DICE QUE HAY VENTAS: cuántas y por cuánto, en vez de un ₡0 mudo",
      ivaSinFacturas.sinComprobantes
    );
    assert(
      ivaSinFacturas.advertencias[0]?.includes("NO PORQUE NO HAYA VENTAS"),
      "y la explicación va PRIMERA, no enterrada entre las salvedades",
      ivaSinFacturas.advertencias[0]?.slice(0, 90)
    );
    assert(
      /no se puede reconstruir|renglones traen tarifa/.test(ivaSinFacturas.advertencias[0] ?? ""),
      "y dice si el impuesto se puede reconstruir desde la venta o no, en vez de calcular uno inventado",
      ivaSinFacturas.advertencias[0]?.slice(-160)
    );

    // =================================================================
    // =================================================================
    console.log("\n=== 9b. La receta de insumos y su costo, en la pantalla ===");
    // =================================================================
    //
    // Pedido de Medicavet: la receta de insumos tiene que mostrar el costo
    // de cada linea y, abajo, el costo total, el precio y el margen.
    //
    // LA PROPIEDAD QUE SE FIJA ACA no es el numero sino que sea EL MISMO:
    // el detalle del servicio y el costo que calcula Finanzas tienen que
    // dar lo mismo, porque desde esta tanda los dos salen de
    // `ultimoCostoConocido`. Si cada uno tuviera su formula, la suma de
    // la tabla no cuadraria con el total de abajo y nadie podria explicar
    // la diferencia.
    const lineas = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ costo_linea: string | null; costo_unidad_base: string | null }>(
        `SELECT (si.cantidad * pr.factor * cu.costo)::numeric(14,4)::text AS costo_linea,
                cu.costo::text AS costo_unidad_base
           FROM inv_servicio_insumos si
           JOIN inv_presentaciones pr ON pr.id = si.presentacion_id
           ${ultimoCostoConocido("pr.producto_id", "si.tenant_id")}
          WHERE si.servicio_id = $1`,
        [f.castracionId]
      )
    );
    const sumaDeLasLineas = lineas.rows.reduce((a, l) => a + Number(l.costo_linea ?? 0), 0);
    assert(
      casi(sumaDeLasLineas, 4000),
      "la receta de la castracion cuesta ₡4 000: dos vacunas a ₡2 000",
      { lineas: lineas.rows, suma: sumaDeLasLineas }
    );

    const costoSegunFinanzas = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ costo: string; incompleto: boolean }>(
        `WITH ${CTE_COSTO_RECETA}
         SELECT costo::text, incompleto FROM costo_receta WHERE servicio_id = $2`,
        [tenantId, f.castracionId]
      )
    );
    assert(
      casi(Number(costoSegunFinanzas.rows[0].costo), sumaDeLasLineas),
      "LA SUMA DE LA TABLA Y EL TOTAL DE FINANZAS SON EL MISMO NUMERO: una sola definicion de costo",
      { pantalla: sumaDeLasLineas, finanzas: costoSegunFinanzas.rows[0].costo }
    );
    assert(
      costoSegunFinanzas.rows[0].incompleto === false,
      "y la receta NO esta incompleta: sus insumos tienen costo conocido",
      costoSegunFinanzas.rows[0].incompleto
    );

    // UN INSUMO SIN COSTO NO VALE CERO: se marca como faltante.
    const recetaIncompleta = await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
         VALUES ($1,$2,$3,1)`,
        [tenantId, f.castracionId, f.importado.presentacionId]
      );
      const r = await db.query<{ costo: string; incompleto: boolean }>(
        `WITH ${CTE_COSTO_RECETA}
         SELECT costo::text, incompleto FROM costo_receta WHERE servicio_id = $2`,
        [tenantId, f.castracionId]
      );
      return r.rows[0];
    });
    assert(
      recetaIncompleta.incompleto === true,
      "con un insumo sin costo, la receta queda marcada INCOMPLETA: el total esta por debajo del real",
      recetaIncompleta
    );
    assert(
      casi(Number(recetaIncompleta.costo), 4000),
      "y el total no sube: lo que no se sabe no se inventa en cero ni en otra cosa",
      recetaIncompleta.costo
    );
    // Se saca, para no ensuciar lo que midan las secciones de abajo.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `DELETE FROM inv_servicio_insumos
          WHERE tenant_id = $1 AND servicio_id = $2 AND presentacion_id = $3`,
        [tenantId, f.castracionId, f.importado.presentacionId]
      )
    );

    console.log("\n=== 10. Flujo de caja proyectado ===");

    await conAlcanceTenant(tenantId, async (db) => {
      const prov = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_proveedores (tenant_id, nombre) VALUES ($1,'Proveedor') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO fin_cuentas_pagar
           (tenant_id, proveedor_id, documento, fecha, vencimiento, monto, exigible)
         VALUES ($1,$2,'F-1','2025-06-01','2025-06-18',300000,300000)`,
        [tenantId, prov]
      );
      const cat = (
        await db.query<{ id: string }>(`SELECT id FROM fin_categorias_gasto WHERE tenant_id = $1`, [
          tenantId,
        ])
      ).rows[0].id;
      await db.query(
        `INSERT INTO fin_gastos_recurrentes
           (tenant_id, categoria_id, descripcion, monto_estimado, dia_del_mes, activo)
         VALUES ($1,$2,'Planilla',800000,15,true)`,
        [tenantId, cat]
      );
    });

    const flujo = await conAlcanceTenant(tenantId, (db) =>
      proyeccionDeFlujo(db, tenantId, { semanas: 4, desde: "2025-06-02", saldoInicial: 1000000 })
    );
    assert(flujo.semanas.length === 4, "la proyección trae las cuatro semanas pedidas", flujo.semanas.length);
    assert(flujo.origenDelSaldo === "escrito", "y usa el saldo que escribió la clínica", flujo.origenDelSaldo);
    const semanaDelPago = flujo.semanas.find((s) => s.semana === "2025-06-16");
    assert(
      semanaDelPago !== undefined && casi(semanaDelPago.salidasComprometidas, 300000),
      "la cuenta por pagar del 18 cae en la semana del 16",
      semanaDelPago?.salidasComprometidas
    );
    // El 15 de junio de 2025 fue DOMINGO, así que la planilla cae en la
    // semana del 9 y no en la del 16. Es exactamente lo que la pantalla
    // tiene que mostrar: la pregunta del flujo es «¿qué semana?», y una
    // semana de más o de menos cambia la respuesta.
    const semanaDeLaPlanilla = flujo.semanas.find((s) => s.semana === "2025-06-09");
    assert(
      semanaDeLaPlanilla !== undefined &&
        semanaDeLaPlanilla.detalle.some(
          (d) => d.concepto === "Planilla" && d.origen.includes("día 15")
        ),
      "la planilla del día 15 cae en la semana del 9 —el 15 fue domingo— con su origen explicado",
      semanaDeLaPlanilla?.detalle.map((d) => `${d.concepto} (${d.naturaleza})`)
    );
    assert(
      flujo.primeraAlerta === "2025-06-09",
      "con ₡1 000 000 de saldo, la primera semana que baja del mínimo es la de la planilla",
      flujo.lectura
    );
    assert(
      flujo.semanas.every(
        (s) => casi(s.saldoFinal, s.saldoInicial + s.entradasComprometidas + s.entradasEstimadas - s.salidasComprometidas - s.salidasEstimadas, 1)
      ),
      "cada semana cierra: inicial + entradas − salidas = final",
      flujo.semanas.map((s) => s.saldoFinal)
    );
    assert(
      flujo.semanas.every((s) => s.entradasEstimadas === 0 || s.detalle.some((d) => d.naturaleza === "estimado")),
      "lo estimado va marcado como estimado, en su propia columna",
      true
    );
    const flujoDerivado = await conAlcanceTenant(tenantId, (db) =>
      proyeccionDeFlujo(db, tenantId, { semanas: 4, desde: "2025-06-02" })
    );
    assert(
      flujoDerivado.origenDelSaldo === "derivado" &&
        flujoDerivado.supuestos.some((s) => s.includes("DERIVADO")),
      "sin saldo escrito lo deriva y LO DICE: el sistema no guarda el saldo del banco",
      flujoDerivado.supuestos[0]
    );

    // =================================================================
    console.log("\n=== 11. Presupuesto contra real ===");

    assert(semaforoDe("ingreso", 100, 100) === "verde", "ingreso en la meta: verde");
    assert(semaforoDe("ingreso", 100, 90) === "ambar", "ingreso al 90 % de la meta: ámbar");
    assert(semaforoDe("ingreso", 100, 80) === "rojo", "ingreso al 80 %: rojo");
    assert(semaforoDe("gasto", 100, 120) === "rojo", "gasto 20 % arriba de la meta: rojo");
    assert(semaforoDe("gasto", 100, 80) === "verde", "gasto debajo de la meta: verde");
    assert(semaforoDe("ingreso", 0, 500) === "sin_meta", "sin meta cargada NO es meta cumplida");

    const csv = leerCsvDePresupuesto(
      [
        "mes;linea;tipo;monto",
        "6;pet_shop;ingreso;₡20.000",
        "6;general;gasto;100000",
        "6;cirugia;ingreso;100.000,50",
        "13;pet_shop;ingreso;1000",
        "6;linea_inventada;ingreso;1000",
        "6;pet_shop;otracosa;1000",
      ].join("\n"),
      ["pet_shop", "cirugia", "consulta"]
    );
    assert(csv.lineas.length === 3, "el CSV con punto y coma lee las tres filas buenas", csv.lineas.length);
    assert(
      casi(csv.lineas[0].monto, 20000) && casi(csv.lineas[2].monto, 100000.5),
      "y entiende el formato de Excel en español: ₡20.000 y 100.000,50",
      csv.lineas.map((l) => l.monto)
    );
    assert(csv.lineas[1].linea === null, "«general» es toda la clínica, no una línea", csv.lineas[1]);
    assert(
      csv.errores.length === 3 &&
        csv.errores.some((e) => e.motivo.includes("mes")) &&
        csv.errores.some((e) => e.motivo.includes("no existe")) &&
        csv.errores.some((e) => e.motivo.includes("ingreso")),
      "y los tres errores vienen con su número de fila y su motivo",
      csv.errores
    );

    await conAlcanceTenant(tenantId, (db) =>
      crearPresupuesto(db, tenantId, f.medicoId, {
        anio: 2025,
        nombre: "Original",
        vigente: true,
        lineas: [
          { mes: 6, linea: "pet_shop", tipo: "ingreso", monto: 20000 },
          { mes: 6, linea: "cirugia", tipo: "ingreso", monto: 100000 },
          { mes: 6, linea: null, tipo: "gasto", monto: 80000 },
        ],
      })
    );
    const seg = await conAlcanceTenant(tenantId, (db) => seguimiento(db, tenantId, 2025));
    const ps = seg.filas.find((x) => x.mes === 6 && x.linea === "pet_shop" && x.tipo === "ingreso");
    assert(
      ps !== undefined && casi(ps.presupuesto, 20000) && casi(ps.real, 17400),
      "pet shop de junio: meta 20 000, real 17 400",
      ps
    );
    assert(ps !== undefined && ps.semaforo === "ambar", "17 400 sobre 20 000 es el 87 %: ámbar", ps?.semaforo);
    const cir = seg.filas.find((x) => x.mes === 6 && x.linea === "cirugia" && x.tipo === "ingreso");
    assert(cir !== undefined && cir.semaforo === "verde", "cirugía superó la meta: verde", cir?.semaforo);
    const junio = seg.resumenPorMes.find((m) => m.mes === 6);
    assert(
      junio !== undefined && junio.semaforo === "rojo",
      "el color del mes es el PEOR de los dos: el gasto real (120 000) superó la meta (80 000) un 50 %",
      junio
    );

    // Dos versiones y una sola vigente: lo garantiza la base.
    await conAlcanceTenant(tenantId, (db) =>
      crearPresupuesto(db, tenantId, f.medicoId, { anio: 2025, nombre: "Revisado", vigente: true })
    );
    const vigentes = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fin_presupuestos WHERE tenant_id = $1 AND anio = 2025 AND vigente`,
      [tenantId]
    );
    assert(vigentes.rows[0].n === "1", "con dos versiones del mismo año, solo una queda vigente", vigentes.rows[0].n);

    // =================================================================
    console.log("\n=== 12. El simulador ===");

    const modelo = await conAlcanceTenant(tenantId, (db) =>
      construirBase(db, tenantId, { periodo: MES })
    );
    assert(modelo.items.length === 5, "la base del mes tiene los cinco ítems vendidos", modelo.items.length);
    assert(casi(modelo.costosFijos, 120000), "y sus costos fijos son los gastos del mes", modelo.costosFijos);

    const sinPalancas = simular(modelo, []);
    assert(
      casi(sinPalancas.escenario.ingresos, sinPalancas.base.ingresos) &&
        casi(sinPalancas.escenario.margen, sinPalancas.base.margen) &&
        casi(sinPalancas.escenario.resultadoOperativo, sinPalancas.base.resultadoOperativo),
      "EL SIMULADOR SIN PALANCAS DEVUELVE EXACTAMENTE LA BASE",
      { base: sinPalancas.base.resultadoOperativo, escenario: sinPalancas.escenario.resultadoOperativo }
    );
    assert(
      casi(sinPalancas.base.margen, margenDel12.total, 5),
      "y la base del simulador coincide con el margen del diccionario del 12",
      { simulador: sinPalancas.base.margen, diccionario: margenDel12.total }
    );

    // LA PALANCA DEL PROMPT: castraciones −10 %.
    const castracion = modelo.items.find((i) => i.nombre === "Castración")!;
    const margenDeCastraciones = castracion.volumen * (castracion.precio - castracion.costoVariableUnitario);
    const menos10 = simular(modelo, [
      { tipo: "volumen", alcance: { clave: castracion.clave }, pct: -10 },
    ]);
    assert(
      casi(menos10.diferencia.resultadoOperativo, -margenDeCastraciones * 0.1, 1),
      "CON «CASTRACIONES −10 %», EL RESULTADO BAJA EXACTAMENTE EL 10 % DEL MARGEN DE ESAS CASTRACIONES",
      {
        esperado: -Math.round(margenDeCastraciones * 0.1),
        obtenido: menos10.diferencia.resultadoOperativo,
      }
    );

    // EL PUNTO DE EQUILIBRIO, PUESTO COMO VOLUMEN, DA CERO.
    const equilibrio = sinPalancas.puntoDeEquilibrio.facturacionNecesaria!;
    const factor = equilibrio / sinPalancas.base.ingresos;
    const enEquilibrio = simular(modelo, [
      { tipo: "volumen", alcance: { todo: true }, pct: (factor - 1) * 100 },
    ]);
    // LA TOLERANCIA ES RELATIVA Y TIENE MOTIVO: el simulador redondea el
    // volumen a dos decimales, y medio centésimo de una castración de
    // ₡60 000 son ₡300. Pedir cero exacto obligaría a guardar volúmenes
    // con doce decimales para que el verificador pase, que es dejar que
    // la prueba dicte el diseño.
    const margenDeError = sinPalancas.base.ingresos * 0.005;
    assert(
      Math.abs(enEquilibrio.escenario.resultadoOperativo) < margenDeError,
      "EL PUNTO DE EQUILIBRIO PUESTO COMO VOLUMEN DA UN RESULTADO OPERATIVO DE CERO (±0,5 % por el redondeo del volumen)",
      {
        necesaria: Math.round(equilibrio),
        resultado: enEquilibrio.escenario.resultadoOperativo,
        tolerancia: Math.round(margenDeError),
      }
    );

    // El precio no mueve el volumen, y el supuesto se declara.
    const masPrecio = simular(modelo, [{ tipo: "precio", alcance: { todo: true }, pct: 10 }]);
    assert(
      casi(masPrecio.escenario.ingresos, sinPalancas.base.ingresos * 1.1, 5),
      "+10 % de precio sube el ingreso un 10 %: el simulador no supone que se vende menos",
      masPrecio.escenario.ingresos
    );
    assert(
      masPrecio.supuestos.some((s) => s.includes("elasticidad")),
      "y lo dice: la elasticidad no está medida",
      masPrecio.supuestos
    );

    // Subirle el costo a un ítem sin costo no hace nada, y avisa.
    const costoDelImportado = simular(modelo, [
      {
        tipo: "costo_variable",
        alcance: { clave: modelo.items.find((i) => i.sinCosto)!.clave },
        pct: 50,
      },
    ]);
    assert(
      casi(costoDelImportado.diferencia.margen, 0) &&
        costoDelImportado.advertencias.some((a) => a.includes("no tiene costo cargado")),
      "subirle el costo a un ítem SIN COSTO no cambia nada, y el escenario lo advierte en vez de mentir",
      costoDelImportado.advertencias
    );

    // La capacidad: duplicar el volumen contra la agenda.
    assert(
      sinPalancas.capacidad.minutosNecesarios === 2 * 60 + 5 * 30,
      "los minutos necesarios de la base son 2 castraciones de 60 y 5 consultas de 30",
      sinPalancas.capacidad.minutosNecesarios
    );
    // UNA CLÍNICA NUEVA NACE CON HORARIO SEMBRADO —lo hace el 04—, así
    // que la capacidad del mes existe y el volumen de la base entra
    // cómodo. Lo que hay que probar es el aviso cuando NO entra.
    assert(
      sinPalancas.capacidad.minutosDisponibles > 0 && sinPalancas.capacidad.alcanza,
      "el volumen de la base entra en la agenda del mes",
      sinPalancas.capacidad
    );
    const explota = simular(modelo, [{ tipo: "volumen", alcance: { todo: true }, pct: 10000 }]);
    assert(
      !explota.capacidad.alcanza &&
        explota.capacidad.faltan > 0 &&
        explota.capacidad.mensaje.includes("hora(s)-sala"),
      "cien veces el volumen NO entra, y el aviso dice cuántas horas-sala faltan, no «no se puede»",
      explota.capacidad.mensaje
    );
    const conSalaExtra = simular(modelo, [
      { tipo: "volumen", alcance: { todo: true }, pct: 10000 },
      { tipo: "capacidad", minutosExtra: explota.capacidad.faltan },
    ]);
    assert(
      conSalaExtra.capacidad.alcanza,
      "y agregando exactamente esos minutos con la palanca de capacidad, el escenario se cumple",
      conSalaExtra.capacidad.faltan
    );

    // Mezcla: mover volumen de consulta a castración.
    const consultaItem = modelo.items.find((i) => i.nombre === "Consulta general")!;
    const mezcla = simular(modelo, [
      { tipo: "mezcla", de: consultaItem.clave, a: castracion.clave, pct: 20 },
    ]);
    assert(
      mezcla.diferencia.margen > 0 && mezcla.supuestos.some((s) => s.includes("uno por uno")),
      "mover consultas a castraciones sube el margen, y el supuesto fuerte queda escrito",
      { diferencia: mezcla.diferencia.margen }
    );

    // El tornado: ordenado por amplitud y determinista.
    const t1 = tornado(modelo);
    const t2 = tornado(modelo);
    assert(
      JSON.stringify(t1) === JSON.stringify(t2),
      "el tornado es determinista: dos corridas dan el mismo resultado",
      t1.barras.length
    );
    assert(
      t1.barras.every((b, i) => i === 0 || b.amplitud <= t1.barras[i - 1].amplitud),
      "y sus barras vienen ordenadas de mayor a menor",
      t1.barras.map((b) => `${b.palanca}:${Math.round(b.amplitud)}`)
    );

    // La pregunta inversa del prompt.
    const inversa = volumenNecesario(modelo, {
      clave: consultaItem.clave,
      costoFijoNuevo: 1000000,
    });
    assert(
      inversa.valorNecesario === Math.ceil(1000000 / (consultaItem.precio - consultaItem.costoVariableUnitario)),
      "«¿cuántas consultas para pagar un médico nuevo?» se resuelve en forma cerrada y redondea hacia arriba",
      { necesarias: inversa.valorNecesario, lectura: inversa.lectura }
    );
    const inversaImposible = volumenNecesario(modelo, {
      clave: modelo.items.find((i) => i.precio - i.costoVariableUnitario <= 0)?.clave ?? "no_existe",
      costoFijoNuevo: 1000,
    });
    assert(
      inversaImposible.valorNecesario === null,
      "y si el ítem no deja margen —o no existe— devuelve null con su explicación, no un número",
      inversaImposible.lectura
    );
    const precio = precioNecesario(modelo, { alcance: { todo: true }, resultadoObjetivo: 200000 });
    assert(
      precio.valorNecesario !== null &&
        casi(
          simular(modelo, [{ tipo: "precio", alcance: { todo: true }, pct: precio.valorNecesario }])
            .escenario.resultadoOperativo,
          200000,
          500
        ),
      "el precio que la pregunta inversa calcula, puesto como palanca, llega al resultado pedido",
      precio.valorNecesario
    );

    // Escenarios guardados.
    await conAlcanceTenant(tenantId, (db) =>
      guardarEscenario(db, tenantId, f.medicoId, {
        nombre: "Alimento +8 %, vacunas +5 %",
        base: { periodo: MES },
        palancas: [
          { tipo: "costo_variable", alcance: { linea: "pet_shop" }, pct: 8 },
          { tipo: "precio", alcance: { linea: "vacunacion" }, pct: 5 },
        ],
        supuestos: {},
        resultado: { resultadoOperativo: 1 },
      })
    );
    const guardados = await conAlcanceTenant(tenantId, (db) => escenarios(db, tenantId));
    assert(
      guardados.length === 1 && guardados[0].palancas.length === 2,
      "el escenario queda guardado con sus palancas, para poder compararlo",
      guardados[0]?.nombre
    );

    // =================================================================
    console.log("\n=== 13. Los diagnósticos del 16b ===");

    const diags = await conAlcanceTenant(tenantId, (db) =>
      diagnosticosDe(db, tenantId, MES, "no_rentables")
    );
    assert(diags.length === 3, "el grupo «no rentables» trae sus tres diagnósticos", diags.length);
    assert(
      diags.every((d) => d.lectura.length > 0 && d.supuestos.length > 0 && d.pantalla.length > 0),
      "cada uno trae su lectura, sus supuestos y la pantalla a la que lleva",
      diags.map((d) => d.clave)
    );
    const dsin = diags.find((d) => d.clave === "sin_costo_cargado")!;
    assert(
      dsin.datos.length === 2 && dsin.lectura.includes("más alto"),
      "el de «sin costo» dice que el margen aparece más alto de lo que es",
      dsin.lectura
    );
    const dmargen = await conAlcanceTenant(tenantId, (db) =>
      diagnostico(db, tenantId, MES, "margen_por_linea")
    );
    assert(
      dmargen.datos.length === linea.length,
      "y el de margen por línea devuelve LO MISMO que la pantalla, no un cálculo propio",
      { diagnostico: dmargen.datos.length, pantalla: linea.length }
    );

    // =================================================================
    console.log("\n=== 14. Aislamiento entre clínicas ===");

    const deLaVecina = await conAlcanceTenant(vecina, (db) =>
      porLineaDeNegocio(db, vecina, MES)
    );
    assert(deLaVecina.length === 0, "la vecina no ve ni una línea de la clínica de prueba", deLaVecina.length);
    const estadoVecina = await conAlcanceTenant(vecina, (db) =>
      estadoDeResultados(db, vecina, MES, { reparto: true })
    );
    assert(
      estadoVecina.totales.ingresos === 0 && estadoVecina.lineas.length === 0,
      "y su estado de resultados está vacío, no en cero por casualidad",
      estadoVecina.totales
    );
    const presuVecina = await conAlcanceTenant(vecina, (db) => seguimiento(db, vecina, 2025));
    assert(
      presuVecina.presupuestoId === null && presuVecina.salvedades.some((s) => s.includes("vigente")),
      "la vecina no ve el presupuesto de la otra clínica y la pantalla lo dice",
      presuVecina.presupuestoId
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
