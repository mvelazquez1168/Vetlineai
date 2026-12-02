// Verificador: POTENCIAL DE CRECIMIENTO — prompt 16c, §2.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_potencial.ts
//
// SIN `--transpile-only`.
//
// Lo que pide el prompt: «fórmulas por palanca, combinación con
// traslape, supuestos editados que recalculan, comportamiento sin
// referentes y advertencia de capacidad».
//
// LA ASERCIÓN MÁS IMPORTANTE ES QUE **EL TOTAL NO ES LA SUMA**. Es el
// error clásico de este cálculo y el que más daño hace: seis palancas
// de 10 % «dan» 60 % si alguien las suma, y un dueño que planifica con
// ese 60 % toma decisiones de contratación con un número inventado.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarSupuesto, potencialDeCrecimiento, supuestosDe } from "../metricas/potencial";
import { SaludDelNegocio } from "../metricas/saludNegocio";

const PREFIJO = "probe-potencial";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const casi = (a: number, b: number, tol = 0.15) => Math.abs(a - b) <= tol;

async function limpiar() {
  await pool.query(`DELETE FROM referentes_sector WHERE fuente LIKE $1`, [`${PREFIJO}%`]);
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/**
 * Una salud del negocio ARMADA A MANO, con números redondos.
 *
 * El potencial se calcula SOBRE la salud, así que para probar sus
 * fórmulas no hace falta sembrar facturas: hace falta una salud
 * conocida. Separarlas es lo que permite que cada aserción diga una
 * sola cosa —si falla, falla la fórmula del potencial y no la de la
 * salud, que tiene su propio verificador—.
 */
function saludDePrueba(): SaludDelNegocio {
  const periodo = {
    etiqueta: "Últimos 12 meses",
    desde: "2025-01-01",
    hasta: "2025-12-31",
    completo: true,
    meses: 12,
  };
  return {
    periodos: [
      {
        periodo,
        ventaNeta: 10_000_000,
        ventaDeContado: 0,
        clientesActivos: 100,
        clientesNuevos: 20,
        retencionPct: 50,
        retencionBase: 100,
        facturasPorCliente: 3,
        visitasPorCliente: 3,
        ventaPorCliente: 100_000,
        unaSolaVisitaPct: 20,
        concentracionPct: 50,
      },
    ],
    mezcla: [
      { linea: "consulta", monto: 2_000_000, porcentaje: 20 },
      { linea: "vacunacion", monto: 1_000_000, porcentaje: 10 },
      { linea: "laboratorio", monto: 1_000_000, porcentaje: 10 },
      { linea: "pet_shop", monto: 1_000_000, porcentaje: 10 },
      { linea: "grooming", monto: 1_000_000, porcentaje: 10 },
      { linea: "cirugia", monto: 4_000_000, porcentaje: 40 },
    ],
    sinCategoriaPct: 0,
    cohortes: [],
    perdidos: { cantidad: 50, ventaAnualPromedio: 80_000, umbralMeses: 12 },
    cumplimientoPreventivo: { aTiempo: 30, vencidasSinAplicar: 70, porcentaje: 30 },
    tendencia: { ventaUltimos12: 10_000_000, pico3Anios: 12_000_000, variacionContraPicoPct: -16.7 },
    salvedades: [],
    calculadoEn: new Date().toISOString(),
  };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_potencial");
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
      const salud = saludDePrueba();
      const p = await potencialDeCrecimiento(db, tenantId, { salud, hoy: "2025-12-31" });
      const palanca = (clave: string) => p.palancas.find((x) => x.clave === clave)!;

      console.log("\n1. La fórmula de cada palanca");
      // RETENCIÓN: +8 puntos × 100 clientes × ₡100 000 / 100 = ₡800 000.
      assert(
        palanca("retencion").montoBajo === 800_000,
        "retención: 8 puntos × 100 clientes × ₡100 000 / 100 = ₡800 000",
        palanca("retencion").montoBajo
      );
      assert(
        palanca("retencion").montoAlto === 1_200_000,
        "y 12 puntos dan ₡1 200 000",
        palanca("retencion").montoAlto
      );
      // PERDIDOS: 5 % × 50 clientes × ₡80 000 = ₡200 000.
      assert(
        palanca("recuperar_perdidos").montoBajo === 200_000,
        "perdidos: 5 % × 50 × ₡80 000 = ₡200 000",
        palanca("recuperar_perdidos").montoBajo
      );
      // PREVENTIVO: 20 % × (consulta + vacunación + laboratorio = ₡4 M).
      assert(
        palanca("preventivo").montoBajo === 800_000,
        "preventivo: 20 % de los ₡4 000 000 de las líneas preventivas",
        palanca("preventivo").montoBajo
      );
      // RECOMPRA: 10 % × (pet shop + grooming = ₡2 M).
      assert(
        palanca("recompra").montoBajo === 200_000,
        "recompra: 10 % de los ₡2 000 000 de las recurrentes",
        palanca("recompra").montoBajo
      );
      // CAMPAÑAS: 1 % de la venta total.
      assert(
        palanca("campanas").montoBajo === 100_000,
        "campañas: 1 % de ₡10 000 000",
        palanca("campanas").montoBajo
      );
      // PAQUETES, sin historia: 10 % de 100 clientes × un cuarto de la
      // venta por cliente = 10 × ₡25 000 = ₡250 000.
      assert(
        palanca("paquetes").montoBajo === 250_000,
        "paquetes sin historia: 10 clientes × ₡25 000",
        palanca("paquetes").montoBajo
      );
      assert(
        Boolean(palanca("paquetes").faltaDato),
        "y se dice que el gasto por inscrito es un supuesto"
      );

      console.log("\n2. EL TOTAL NO ES LA SUMA");
      const sumaBajo = p.palancas.reduce((a, x) => a + x.pctBajo, 0);
      // 8 + 2 + 8 + 2,5 + 2 + 1 = 23,5 % sumados.
      assert(casi(sumaBajo, 23.5), "las palancas suman 23,5 % en el escenario bajo", sumaBajo);
      // Combinadas: 1 − ∏(1 − p) = 21,3 %, por 0,7 = 14,9 %.
      assert(
        p.realista.pct < sumaBajo,
        "pero el total combinado es MENOR que la suma",
        `${p.realista.pct} < ${sumaBajo}`
      );
      // 1 − (0,92 × 0,98 × 0,92 × 0,975 × 0,98 × 0,99) = 21,55 %, por 0,7.
      assert(casi(p.realista.pct, 15.1, 0.2), "y vale 15,1 %", p.realista.pct);
      assert(
        p.realista.monto === Math.round((10_000_000 * p.realista.pct) / 100),
        "el monto realista es ese porcentaje de la venta base",
        p.realista.monto
      );
      assert(
        p.maduro.pct > p.realista.pct,
        "el escenario maduro es mayor que el realista",
        `${p.maduro.pct} > ${p.realista.pct}`
      );
      assert(
        p.realista.horizonte === "12 a 18 meses" && p.maduro.horizonte === "2 a 3 años",
        "y cada uno dice su plazo"
      );
      assert(
        p.limites.some((l) => l.includes("NO es la suma")),
        "y la respuesta lo dice, no lo deja implícito"
      );

      console.log("\n3. Sin referente del sector no se inventa un techo");
      assert(p.referenteRetencion === null, "no hay referente cargado");
      assert(
        p.limites.some((l) => l.includes("referente del sector")),
        "y se dice que la comparación es contra la propia historia"
      );

      console.log("\n4. Con referente, la retención no lo supera");
      await pool.query(
        `INSERT INTO referentes_sector (clave, valor, fuente, anio)
         VALUES ('retencion', 55, $1, 2026)`,
        [`${PREFIJO}: estudio de prueba`]
      );
      const conReferente = await potencialDeCrecimiento(db, tenantId, {
        salud,
        hoy: "2025-12-31",
      });
      // La retención actual es 50 % y el referente 55: el alto (+12)
      // queda topado en 5 puntos.
      assert(
        conReferente.palancas.find((x) => x.clave === "retencion")!.montoAlto === 500_000,
        "con referente de 55 %, los 12 puntos se topan en 5",
        conReferente.palancas.find((x) => x.clave === "retencion")!.montoAlto
      );
      assert(
        conReferente.referenteRetencion?.fuente.startsWith(PREFIJO) === true,
        "y el referente viaja con su fuente"
      );

      console.log("\n5. Un supuesto editado recalcula");
      await guardarSupuesto(db, tenantId, (await personaDePrueba(db, tenantId)), {
        palanca: "campanas",
        bajo: 5,
        alto: 5,
        nota: "Prueba: la clínica cree que sus campañas rinden más.",
      });
      const editado = await potencialDeCrecimiento(db, tenantId, { salud, hoy: "2025-12-31" });
      assert(
        editado.palancas.find((x) => x.clave === "campanas")!.montoBajo === 500_000,
        "campañas al 5 % da ₡500 000",
        editado.palancas.find((x) => x.clave === "campanas")!.montoBajo
      );
      assert(
        editado.palancas.find((x) => x.clave === "campanas")!.supuesto.propio,
        "y queda marcado como supuesto propio de la clínica"
      );
      const mapa = await supuestosDe(db, tenantId);
      assert(mapa.get("campanas")?.bajo === 5, "el supuesto guardado es el que se lee", mapa.get("campanas")?.bajo);

      console.log("\n6. El factor de traslape se puede cambiar");
      await guardarSupuesto(db, tenantId, (await personaDePrueba(db, tenantId)), {
        palanca: "traslape",
        bajo: 1,
        alto: 1,
        nota: "Prueba: sin descuento por traslape.",
      });
      const sinTraslape = await potencialDeCrecimiento(db, tenantId, { salud, hoy: "2025-12-31" });
      assert(sinTraslape.factorTraslape === 1, "el factor cambió a 1", sinTraslape.factorTraslape);
      assert(
        sinTraslape.realista.pct > editado.realista.pct,
        "y sin descuento el total sube",
        `${sinTraslape.realista.pct} > ${editado.realista.pct}`
      );
      // Incluso sin traslape, sigue sin ser la suma: 1 − ∏(1 − p).
      const suma2 = sinTraslape.palancas.reduce((a, x) => a + x.pctBajo, 0);
      assert(
        sinTraslape.realista.pct < suma2,
        "y AUN ASÍ es menor que la suma, porque las palancas se combinan",
        `${sinTraslape.realista.pct} < ${suma2}`
      );

      console.log("\n7. Lo que falta se dice");
      const saludVacia = saludDePrueba();
      saludVacia.perdidos = { cantidad: 0, ventaAnualPromedio: 0, umbralMeses: 12 };
      saludVacia.mezcla = [];
      const pobre = await potencialDeCrecimiento(db, tenantId, {
        salud: saludVacia,
        hoy: "2025-12-31",
      });
      assert(
        pobre.palancas.find((x) => x.clave === "recuperar_perdidos")!.montoBajo === 0,
        "sin perdidos, la palanca vale cero"
      );
      assert(
        pobre.limites.some((l) => l.includes("No hay clientes perdidos")),
        "y se dice por qué",
        pobre.limites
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

/** Una persona para firmar el cambio de supuesto. */
async function personaDePrueba(
  db: Parameters<typeof guardarSupuesto>[0],
  tenantId: string
): Promise<string> {
  const ya = await db.query<{ id: string }>(
    `SELECT id FROM personas WHERE tenant_id = $1 LIMIT 1`,
    [tenantId]
  );
  if (ya.rowCount) return ya.rows[0].id;
  const r = await db.query<{ id: string }>(
    `INSERT INTO personas (tenant_id, nombre, email, es_admin_clinica, es_medico, password_hash)
     VALUES ($1,'QA del potencial',$2,true,false,'x') RETURNING id`,
    [tenantId, `${PREFIJO}-persona@probe.test`]
  );
  return r.rows[0].id;
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  process.exit(1);
});
