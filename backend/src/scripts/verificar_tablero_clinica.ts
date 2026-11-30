/**
 * EL TABLERO DE LA CLÍNICA, COMPLETO — revisión de la tarde del
 * 2026-11-30, §4.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_tablero_clinica.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * El §4 pide completar Reportes › Clínica contra el tablero del diseño
 * (paso 19) «sin duplicar datos: todo sale de los módulos dueños». Las
 * aserciones están escritas para que una segunda implementación —la
 * tentación obvia, porque escribir la consulta acá es más rápido que
 * buscar al dueño— falle:
 *
 *   · «OC EN CAMINO» SALE DEL INVENTARIO. Se crea un producto bajo el
 *     mínimo con una orden aprobada y se exige que el tablero lo cuente
 *     como «con orden en camino». Si alguien lo recalcula en el tablero
 *     con otros estados de orden, el número se separa.
 *   · SESENTA DÍAS Y NO TREINTA: un lote que vence en 45 días tiene que
 *     contarse. El tablero usaba la lista de 30 y el diseño pide 60.
 *   · LA BANDEJA CUENTA LO QUE LOS DUEÑOS CUENTAN: una atención sin
 *     cerrar de ayer sí, una de hoy NO —una atención abierta hoy es una
 *     consulta en curso, no un pendiente—.
 *   · EL HALLAZGO DE AFINIDAD NO APARECE SIN MUESTRA. Un hallazgo con
 *     n = 2 es ruido con forma de conclusión.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { dashboardClinica } from "../metricas/dashboards";
import { bandejaDeLaClinica, hallazgoDeAfinidad } from "../metricas/bandejaDeLaClinica";
import { alertasDeInventario } from "../inventario/consultas";
import { registrarMovimiento } from "../inventario/movimientos";

const PREFIJO = "probe-tablero";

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
  exigirEntornoDeDesarrollo("verificar_tablero_clinica");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["crm", "expediente", "inventario", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Doctora Tablero',$2,'x',true,'VET-TAB','activo') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    const bodega = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'FARM','Farmacia',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const proveedor = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_proveedores (tenant_id, nombre) VALUES ($1,'Distribuidora X')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // =================================================================
    // DOS PRODUCTOS BAJO EL MÍNIMO: uno con orden en camino y otro sin
    // pedir. Es la distinción que el diseño muestra con «OC en camino».
    // =================================================================
    const conOrden = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                    minimo, codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'P-OC','Carprofeno 75 mg','farmacia','tableta',20,'3564012000000','08')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const sinPedir = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                    minimo, codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'P-SP','Vacuna DHPP + L4','farmacia','dosis',15,'3564012000000','08')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    for (const [prod, cuantos, vence] of [
      [conOrden, 8, "2029-01-31"],
      // EL LOTE QUE VENCE EN 45 DÍAS: entra en los 60 del diseño y NO en
      // los 30 que el tablero usaba.
      [sinPedir, 11, null],
    ] as Array<[string, number, string | null]>) {
      await conAlcanceTenant(tenantId, (db) =>
        registrarMovimiento(db, tenantId, {
          tipo: "inventario_inicial",
          productoId: prod,
          bodegaId: bodega,
          cantidadBase: cuantos,
          lote: {
            numero: `L-${prod.slice(0, 4)}`,
            vencimiento: vence ?? undefined,
            costoUnitario: 100,
          },
        })
      );
    }
    const aVencer = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                    codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'P-V45','Antiparasitario','farmacia','dosis','3564012000000','08')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await conAlcanceTenant(tenantId, (db) =>
      registrarMovimiento(db, tenantId, {
        tipo: "inventario_inicial",
        productoId: aVencer,
        bodegaId: bodega,
        cantidadBase: 40,
        lote: { numero: "L-V45", costoUnitario: 50 },
      })
    );
    await pool.query(
      `UPDATE inv_lotes SET vencimiento = CURRENT_DATE + 45
        WHERE tenant_id = $1 AND numero = 'L-V45'`,
      [tenantId]
    );

    // La orden de compra APROBADA del primero.
    const orden = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_ordenes_compra (tenant_id, numero, proveedor_id, bodega_id, estado,
                                         creado_por)
         VALUES ($1, 91, $2, $3, 'aprobada', $4) RETURNING id`,
        [tenantId, proveedor, bodega, medico]
      )
    ).rows[0].id;
    // La linea de la orden necesita su PRESENTACION: una orden se pide
    // en cajas o en frascos, no en unidades base.
    const presOrden = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                         unidad_medida, precio_venta, para_venta)
         VALUES ($1,$2,'T1','Tableta',1,'Unid',900,true) RETURNING id`,
        [tenantId, conOrden]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO inv_orden_compra_lineas (tenant_id, orden_id, producto_id, presentacion_id,
                                            cantidad_pedida, cantidad_recibida_base,
                                            costo_unitario)
       VALUES ($1,$2,$3,$4,150,0,90)`,
      [tenantId, orden, conOrden, presOrden]
    );

    // =================================================================
    console.log("\n=== 1. «OC en camino» sale del inventario, no del tablero ===");
    const alertas = await conAlcanceTenant(tenantId, (db) => alertasDeInventario(db));
    const fila = alertas.bajoMinimo.find((p) => p.id === conOrden);
    assert(
      Number(fila?.en_camino ?? 0) === 150,
      "el módulo de inventario dice cuánto viene en camino del producto bajo el mínimo",
      fila?.en_camino
    );
    const filaSinPedir = alertas.bajoMinimo.find((p) => p.id === sinPedir);
    assert(
      Number(filaSinPedir?.en_camino ?? 0) === 0,
      "y el que nadie pidió queda en cero: son dos alertas distintas",
      filaSinPedir?.en_camino
    );

    // =================================================================
    console.log("\n=== 2. El tablero: 60 días y «con orden en camino» ===");
    const hoy = (await pool.query<{ d: string }>(`SELECT CURRENT_DATE::text AS d`)).rows[0].d;
    const tablero = await conAlcanceTenant(tenantId, (db) =>
      dashboardClinica(
        db,
        tenantId,
        { desde: hoy, hasta: hoy },
        { verCostos: true }
      )
    );
    assert(
      tablero.inventarioCritico.bajoMinimo === 2 &&
        tablero.inventarioCritico.conOrdenEnCamino === 1,
      "dos bajo el mínimo y UNO con orden en camino: el otro todavía hay que pedirlo",
      tablero.inventarioCritico
    );
    assert(
      tablero.inventarioCritico.porVencer === 1,
      "EL LOTE QUE VENCE EN 45 DÍAS SE CUENTA: son 60 días, no 30",
      tablero.inventarioCritico.porVencer
    );
    assert(
      tablero.inventarioCritico.primeros.some(
        (x) => x.producto === "Carprofeno 75 mg" && x.enCamino === 150
      ),
      "y los primeros vienen CON NOMBRE: un número sin nombre obliga a abrir otra pantalla",
      tablero.inventarioCritico.primeros
    );

    // =================================================================
    console.log("\n=== 3. Atenciones por día, con hoy marcado por el BACKEND ===");
    assert(
      tablero.atencionesPorDia.length === 30,
      "la serie trae los últimos 30 días, con los ceros incluidos",
      tablero.atencionesPorDia.length
    );
    const marcados = tablero.atencionesPorDia.filter((d) => d.esHoy);
    assert(
      marcados.length === 1 && marcados[0].fecha === hoy,
      "EXACTAMENTE UN DÍA marcado como hoy, y es el de la zona de la clínica",
      marcados
    );

    // =================================================================
    console.log("\n=== 4. La bandeja: una atención de ayer sí, una de hoy no ===");
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente del tablero','88887777') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Toby','Canino',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;
    const crearAtencion = async (diasAtras: number) => {
      const cita = (
        await pool.query<{ id: string }>(
          `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                              duracion_minutos, motivo_consulta, estado)
           VALUES ($1,$2,$3, CURRENT_DATE - $4::int, '09:00','09:30',30,'Control','completada')
           RETURNING id`,
          [tenantId, paciente, medico, diasAtras]
        )
      ).rows[0].id;
      await pool.query(
        `INSERT INTO atenciones (tenant_id, cita_id, paciente_id, medico_id, estado, creado_en)
         VALUES ($1,$2,$3,$4,'borrador', now() - ($5::int || ' days')::interval)`,
        [tenantId, cita, paciente, medico, diasAtras]
      );
    };
    await crearAtencion(0);
    const soloDeHoy = await conAlcanceTenant(tenantId, (db) =>
      bandejaDeLaClinica(db, tenantId)
    );
    assert(
      !soloDeHoy.some((x) => x.clave === "atenciones_sin_cerrar"),
      "una atención abierta HOY no es un pendiente: es una consulta en curso",
      soloDeHoy.map((x) => x.clave)
    );

    await crearAtencion(2);
    const conPendiente = await conAlcanceTenant(tenantId, (db) =>
      bandejaDeLaClinica(db, tenantId)
    );
    const item = conPendiente.find((x) => x.clave === "atenciones_sin_cerrar");
    assert(
      item?.cuantos === 1,
      "la de hace dos días SÍ, y es una sola",
      item
    );
    assert(
      !!item?.enlace,
      "y lleva su enlace: un pendiente sin adónde ir es un reproche",
      item?.enlace
    );

    // La orden en camino también aparece en la bandeja.
    const ordenEnBandeja = conPendiente.find((x) => x.clave === "ordenes");
    assert(
      ordenEnBandeja?.cuantos === 1 && ordenEnBandeja.detalle.includes("OC-0091"),
      "la orden aprobada aparece como «en camino», con su número",
      ordenEnBandeja?.detalle
    );

    // =================================================================
    console.log("\n=== 5. El hallazgo de afinidad no aparece sin muestra ===");
    const sinMuestra = await conAlcanceTenant(tenantId, (db) =>
      hallazgoDeAfinidad(db, tenantId, { desde: "2020-01-01", hasta: hoy })
    );
    assert(
      sinMuestra === null,
      "con esta clínica de prueba no hay afinidad que afirmar, y devuelve null en vez de un ruido",
      sinMuestra
    );
    assert(
      tablero.afinidad === null,
      "así que el tablero no trae el bloque: un hallazgo con n = 2 es ruido con forma de conclusión"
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
