// Verificador: SALUD DEL NEGOCIO — prompt 16c.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_salud_negocio.ts
//
// SIN `--transpile-only`: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// POR QUÉ UNA HISTORIA SINTÉTICA Y NO LA CLÍNICA DE DEMOSTRACIÓN
// ---------------------------------------------------------------------
//
// Lo pide el prompt: «un historial sintético con valores conocidos […] y
// las cifras deben coincidir exactamente». La razón es que estas
// métricas no se pueden revisar a ojo: con 2 700 comprobantes, una
// retención del 70 % puede ser correcta o puede ser un error de un mes
// en el corte, y no hay forma de saberlo mirando.
//
// Acá la clínica se arma a mano, cliente por cliente, con una historia
// que da números que YO SÉ de antemano. Si la fórmula cambia, el número
// deja de coincidir.
//
// LA HISTORIA (tres años, 2023-2025):
//
//   ANA    factura en 2023, 2024 y 2025 — la fiel
//   BRUNO  factura en 2023 y 2024, no vuelve en 2025 — se pierde
//   CARLA  factura en 2024 y 2025 — entra en 2024
//   DIEGO  factura UNA sola vez, en 2025 — el de una sola visita
//   ELENA  factura en 2023 — y no vuelve nunca
//   contado: una venta sin cliente en 2025
// ---------------------------------------------------------------------
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  listaDeClientesPerdidos,
  listaDeUnaSolaVisita,
  periodosDeSalud,
  saludDelNegocio,
} from "../metricas/saludNegocio";

const PREFIJO = "probe-salud";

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

let secuencia = 0;

/** Una factura aceptada, con su cliente y su monto sin impuestos. */
async function facturar(
  db: Parameters<typeof saludDelNegocio>[0],
  tenantId: string,
  emisorId: string,
  d: { fecha: string; clienteId: string | null; neto: number; nota?: boolean }
) {
  secuencia += 1;
  await db.query(
    `INSERT INTO fact_comprobantes
       (tenant_id, emisor_id, tipo_comprobante, estado, fecha_emision, receptor_propietario_id,
        total_comprobante, total_impuesto, moneda, clave, consecutivo, sucursal, terminal,
        condicion_venta)
     VALUES ($1, $2, $3, 'aceptado', $4::date, $5, $6, 0, 'CRC', $7, $8, '001', '00001', '01')`,
    [
      tenantId,
      emisorId,
      d.nota ? "03" : "01",
      d.fecha,
      d.clienteId,
      d.neto,
      // La clave es de 50 digitos y el consecutivo de 20: lo exige un
      // CHECK, porque son los formatos de Hacienda.
      String(Date.now()).padStart(25, "9") + String(secuencia).padStart(25, "0"),
      String(secuencia).padStart(20, "0"),
    ]
  );
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_salud_negocio");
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
      const cliente = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [tenantId, nombre, `8000${Math.floor(Math.random() * 9000)}`, `${nombre}@probe.test`]
          )
        ).rows[0].id;

      // El emisor, que es obligatorio en un comprobante.
      const emisorId = (
        await db.query<{ id: string }>(
          `INSERT INTO fact_emisores
             (tenant_id, tipo_identificacion, numero_identificacion, nombre,
              codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
              ubicacion_distrito, ubicacion_otras_senas, correo, proveedor_sistemas)
           VALUES ($1,'01','111111111','QA Salud','862001','1','01','01','Local de prueba del verificador',
                   'qa@probe.test','Vetline') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const ana = await cliente("Ana");
      const bruno = await cliente("Bruno");
      const carla = await cliente("Carla");
      const diego = await cliente("Diego");
      const elena = await cliente("Elena");

      // 2023: Ana, Bruno, Elena.
      await facturar(db, tenantId, emisorId, { fecha: "2023-03-10", clienteId: ana, neto: 100_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2023-09-10", clienteId: ana, neto: 100_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2023-04-01", clienteId: bruno, neto: 50_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2023-05-01", clienteId: elena, neto: 30_000 });
      // 2024: Ana, Bruno, Carla.
      await facturar(db, tenantId, emisorId, { fecha: "2024-03-10", clienteId: ana, neto: 200_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2024-04-01", clienteId: bruno, neto: 60_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2024-06-01", clienteId: carla, neto: 40_000 });
      // 2025: Ana, Carla, Diego y una venta de contado.
      await facturar(db, tenantId, emisorId, { fecha: "2025-03-10", clienteId: ana, neto: 300_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2025-07-10", clienteId: ana, neto: 100_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2025-06-01", clienteId: carla, neto: 80_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2025-08-01", clienteId: diego, neto: 20_000 });
      await facturar(db, tenantId, emisorId, { fecha: "2025-09-01", clienteId: null, neto: 10_000 });

      // LA MISMA ACTIVIDAD, como cuentas de venta: `clientesConActividad`
      // mira atenciones y cuentas, no comprobantes. Sin esto la clínica
      // tendría facturas y cero clientes activos, que es justo la clase
      // de incoherencia que este verificador busca.
      const cuenta = async (fecha: string, propietarioId: string | null) =>
        db.query(
          `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, estado, abierta_en)
           VALUES ($1,
                   (SELECT COALESCE(max(numero), 0) + 1 FROM vta_cuentas WHERE tenant_id = $1),
                   $2, 'cobrada', $3::timestamptz)`,
          [tenantId, propietarioId, `${fecha}T12:00:00Z`]
        );
      for (const [fecha, quien] of [
        ["2023-03-10", ana],
        ["2023-09-10", ana],
        ["2023-04-01", bruno],
        ["2023-05-01", elena],
        ["2024-03-10", ana],
        ["2024-04-01", bruno],
        ["2024-06-01", carla],
        ["2025-03-10", ana],
        ["2025-07-10", ana],
        ["2025-06-01", carla],
        ["2025-08-01", diego],
      ] as const) {
        await cuenta(fecha, quien);
      }

      // -----------------------------------------------------------------
      // El cálculo se pide con `hoy` fijo: 2025-12-31. Con «hoy» real,
      // una aserción que pasa hoy falla en enero.
      // -----------------------------------------------------------------
      //
      // Y CON EL MÍNIMO DE RETENCIÓN EN 1: esta clínica tiene TRES
      // clientes inventados, y con el valor de fábrica (10) la
      // retención sale «sin medir», que es lo correcto en producción y
      // deja sin probar la aritmética. Las dos mitades se verifican: la
      // cuenta acá, y la negativa en la sección 3 bis, con otra
      // llamada y el valor de fábrica.
      const salud = await saludDelNegocio(db, tenantId, {
        zonaHoraria: "America/Costa_Rica",
        anios: 3,
        hoy: "2025-12-31",
        minimoRetencion: 1,
      });
      const por = (etiqueta: string) =>
        salud.periodos.find((p) => p.periodo.etiqueta === etiqueta)!;

      console.log("\n1. La venta de cada año");
      assert(por("2023").ventaNeta === 280_000, "2023 vendió ₡280 000", por("2023").ventaNeta);
      assert(por("2024").ventaNeta === 300_000, "2024 vendió ₡300 000", por("2024").ventaNeta);
      assert(
        por("2025").ventaNeta === 510_000,
        "2025 vendió ₡510 000, contado incluido",
        por("2025").ventaNeta
      );
      assert(
        por("2025").ventaDeContado === 10_000,
        "de los cuales ₡10 000 son de contado sin cliente",
        por("2025").ventaDeContado
      );

      console.log("\n2. Los clientes");
      assert(por("2023").clientesActivos === 3, "2023 tuvo 3 activos", por("2023").clientesActivos);
      assert(por("2024").clientesActivos === 3, "2024 tuvo 3 activos", por("2024").clientesActivos);
      assert(por("2025").clientesActivos === 3, "2025 tuvo 3 activos", por("2025").clientesActivos);
      assert(por("2024").clientesNuevos === 1, "en 2024 entró uno nuevo (Carla)", por("2024").clientesNuevos);
      assert(por("2025").clientesNuevos === 1, "en 2025 entró uno nuevo (Diego)", por("2025").clientesNuevos);

      console.log("\n3. La retención, que es la métrica guía");
      // De los 3 de 2023 (Ana, Bruno, Elena), en 2024 siguen Ana y
      // Bruno: 2 de 3 = 66,7 %.
      assert(por("2024").retencionPct === 66.7, "2024 retuvo 2 de 3 = 66,7 %", por("2024").retencionPct);
      // De los 3 de 2024 (Ana, Bruno, Carla), en 2025 siguen Ana y
      // Carla: 2 de 3 = 66,7 %.
      assert(por("2025").retencionPct === 66.7, "2025 retuvo 2 de 3 = 66,7 %", por("2025").retencionPct);
      assert(por("2025").retencionBase === 3, "y la base se informa", por("2025").retencionBase);

      console.log("\n3 bis. Con pocos clientes en el año base NO se mide");
      // POR QUÉ, con el caso que lo pidió: probando «¿Cómo está
      // realmente el negocio?» el 2026-12-02, la lectura afirmaba que
      // en 2023 y 2024 la retención había sido del 100 %. Era cierto en
      // aritmética y falso como afirmación: la clínica tenía dos
      // clientes en el año base y los dos volvieron.
      const conMinimoReal = await saludDelNegocio(db, tenantId, {
        zonaHoraria: "America/Costa_Rica",
        anios: 3,
        hoy: "2025-12-31",
      });
      const real2025 = conMinimoReal.periodos.find((p) => p.periodo.etiqueta === "2025")!;
      assert(
        real2025.retencionPct === null,
        "con 3 clientes en el año base, la retención no se mide",
        real2025.retencionPct
      );
      assert(
        real2025.retencionBase === 3,
        "pero la base se informa igual, para que se entienda por qué",
        real2025.retencionBase
      );
      assert(
        conMinimoReal.salvedades.some((x) => x.includes("Pocos datos para medir retención")),
        "y la salvedad lo dice con todas las letras",
        conMinimoReal.salvedades.filter((x) => x.includes("retención"))
      );

      console.log("\n4. Lo que divide por cliente excluye el contado");
      // 2025: con cliente son ₡500 000 entre 3 clientes.
      assert(
        por("2025").ventaPorCliente === 166_667,
        "venta por cliente de 2025 = ₡500 000 / 3",
        por("2025").ventaPorCliente
      );
      assert(
        por("2025").facturasPorCliente === 1.3,
        "facturas por cliente de 2025 = 4 / 3",
        por("2025").facturasPorCliente
      );

      console.log("\n5. Una sola visita y concentración");
      // En 2025 facturaron Ana (2), Carla (1) y Diego (1): dos de tres
      // tienen una sola factura.
      assert(
        por("2025").unaSolaVisitaPct === 66.7,
        "2025: 2 de 3 clientes con una sola factura",
        por("2025").unaSolaVisitaPct
      );
      // El 20 % de 3 clientes es 1 (se redondea hacia arriba): Ana, con
      // ₡400 000 de ₡500 000 = 80 %.
      assert(
        por("2025").concentracionPct === 80,
        "el 20 % que más compra hace el 80 % de la venta",
        por("2025").concentracionPct
      );

      console.log("\n6. Los perdidos y su drill-down");
      // Con corte al 2025-12-31 y umbral de 12 meses, Bruno y Elena no
      // tienen actividad desde 2024-04 y 2023-05.
      assert(
        salud.perdidos.cantidad === 2,
        "Bruno y Elena están perdidos",
        salud.perdidos.cantidad
      );
      const lista = await listaDeClientesPerdidos(db, tenantId, 12, "2025-12-31");
      assert(lista.length === 2, "y la lista trae los dos", lista.length);
      assert(
        lista.every((f) => Number(f.venta_historica) > 0),
        "cada uno con su venta histórica"
      );
      const unaSola = await listaDeUnaSolaVisita(db, tenantId, {
        desde: "2025-01-01",
        hasta: "2025-12-31",
      });
      assert(unaSola.length === 2, "la lista de una sola visita trae dos", unaSola.length);

      console.log("\n7. Las cohortes");
      const c2023 = salud.cohortes.find((c) => c.anio === 2023)!;
      assert(c2023.clientes === 3, "la cohorte 2023 son 3 clientes", c2023.clientes);
      assert(
        c2023.siguenPorAnio.find((x) => x.anio === 2024)?.pct === 66.7,
        "de los que entraron en 2023, el 66,7 % siguió en 2024",
        c2023.siguenPorAnio
      );
      assert(
        c2023.siguenPorAnio.find((x) => x.anio === 2025)?.pct === 33.3,
        "y solo Ana (33,3 %) seguía en 2025",
        c2023.siguenPorAnio
      );

      console.log("\n8. Lo que se dice en vez de esconderse");
      assert(
        salud.salvedades.some((s) => s.includes("contado")),
        "el contado sin cliente se informa",
        salud.salvedades
      );
      assert(
        salud.periodos.every((p) => p.periodo.completo),
        "con corte al 31 de diciembre, los tres años están completos"
      );
      // Y el año en curso se mide en meses CORRIDOS, no en el número
      // del mes: el 2 de diciembre el año va por 11,1 meses.
      const enCurso = periodosDeSalud("2026-12-02", 1)[0];
      assert(
        enCurso.meses === 11.1 && !enCurso.completo,
        "un año en curso dice cuántos meses lleva de verdad",
        enCurso.meses
      );

      console.log("\n9. La tendencia");
      assert(
        salud.tendencia.pico3Anios === 510_000,
        "el pico de los últimos tres años es 2025",
        salud.tendencia.pico3Anios
      );
    });
  } finally {
    await limpiar();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  process.exit(1);
});
