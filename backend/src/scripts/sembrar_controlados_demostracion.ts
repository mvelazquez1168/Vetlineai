// DATOS DE DEMOSTRACIÓN DE CONTROLADOS — §12 del prompt 19.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sembrar_controlados_demostracion.ts
//
//   TENANT=demo   (por omisión: la clínica de demostración)
//
// Lo que deja, que es el ejemplo del manual:
//
//   · **ketamina** 50 mg/mL en frasco de 10 mL y **diazepam** 5 mg/mL en
//     ampolla de 2 mL, los dos ligados a su sustancia;
//   · una entrada de cada uno con su factura;
//   · un frasco de ketamina abierto y tres administraciones;
//   · un desecho del sobrante CON testigo;
//   · un arqueo cerrado con una diferencia justificada.
//
// NO ENCIENDE NADA Y NO TOCA OTRA CLÍNICA: escribe solo en el tenant que
// se le pide, y se niega si ese tenant no tiene el módulo de inventario
// —sembrar un libro de control en una clínica que no lleva inventario
// dejaría datos que nadie puede ver—.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { registrarMovimiento } from "../inventario/movimientos";
import { abrirEnvase, administrarDesdeEnvase, cerrarEnvase } from "../controlados/envases";
import { abrirArqueo, cerrarArqueo, contarLinea } from "../controlados/arqueos";
import { saldosDelLibro, verificarIntegridad } from "../controlados/libro";

async function main() {
  exigirEntornoDeDesarrollo("sembrar_controlados_demostracion");
  const cual = process.env.TENANT ?? "demo";

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants
      WHERE lower(nombre) LIKE '%' || lower($1) || '%'
      ORDER BY (es_demostracion IS TRUE) DESC, creado_en
      LIMIT 1`,
    [cual]
  );
  if (!t.rows[0]) {
    console.error(`No encontré ninguna clínica que se parezca a «${cual}».`);
    process.exit(1);
  }
  const { id: tenantId, nombre } = t.rows[0];

  const modulo = await pool.query<{ estado: string }>(
    `SELECT estado FROM tenant_modulos WHERE tenant_id = $1 AND modulo = 'inventario'`,
    [tenantId]
  );
  if (modulo.rows[0]?.estado !== "habilitado") {
    console.error(
      `«${nombre}» no tiene el módulo de inventario habilitado: un libro de control ahí no se podría ni abrir.`
    );
    process.exit(1);
  }

  console.log(`Sembrando controlados de demostración en «${nombre}».`);

  await conAlcanceTenant(tenantId, async (db) => {
    const bodega = (
      await db.query<{ id: string }>(
        `SELECT id FROM inv_bodegas WHERE es_default AND activo LIMIT 1`
      )
    ).rows[0]?.id;
    if (!bodega) throw new Error("La clínica no tiene bodega por omisión.");

    const persona = async (quien: "medico" | "testigo") => {
      const r = await db.query<{ id: string; nombre: string }>(
        `SELECT id, nombre FROM personas
          WHERE tenant_id = $1 AND estado = 'activo' AND es_medico
            AND colegiatura IS NOT NULL
          ORDER BY creado_en ${quien === "medico" ? "" : "DESC"}
          LIMIT 1`,
        [tenantId]
      );
      if (!r.rows[0]) {
        throw new Error(
          "La clínica no tiene médicos con colegiatura cargada: un controlado no se puede administrar sin eso."
        );
      }
      return r.rows[0];
    };
    const medico = await persona("medico");
    const testigo = await persona("testigo");
    if (testigo.id === medico.id) {
      console.log(
        "AVISO: la clínica tiene un solo médico colegiado, así que el desecho queda esperando testigo en vez de confirmado. Es el comportamiento correcto, no un error de la siembra."
      );
    }

    const paciente = (
      await db.query<{ id: string }>(
        `SELECT id FROM pacientes WHERE tenant_id = $1 AND estado = 'activo' LIMIT 1`,
        [tenantId]
      )
    ).rows[0]?.id;

    // --- Las dos sustancias y sus productos ------------------------
    const sembrarProducto = async (datos: {
      sustancia: string;
      clase: "psicotropico" | "estupefaciente";
      lista: string;
      maximo: number;
      codigo: string;
      nombre: string;
      unidadBase: string;
      porUnidad: number;
      factor: number;
      presentacion: string;
    }) => {
      const sustancia = (
        await db.query<{ id: string }>(
          `INSERT INTO ctl_sustancias (tenant_id, pais_codigo, nombre, clase, lista, maximo_por_receta)
           VALUES ($1,'CR',$2,$3,$4,$5)
           ON CONFLICT (tenant_id, pais_codigo, lower(nombre)) WHERE tenant_id IS NOT NULL
           DO UPDATE SET clase = $3
           RETURNING id`,
          [tenantId, datos.sustancia, datos.clase, datos.lista, datos.maximo]
        )
      ).rows[0].id;

      const producto = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_productos
             (tenant_id, codigo, nombre, unidad_base, linea_negocio,
              sustancia_controlada_id, unidad_control, sustancia_por_unidad_base)
           VALUES ($1,$2,$3,$4,'farmacia',$5,'mg',$6)
           ON CONFLICT (tenant_id, codigo) DO UPDATE
             SET sustancia_controlada_id = $5, unidad_control = 'mg',
                 sustancia_por_unidad_base = $6
           RETURNING id`,
          [tenantId, datos.codigo, datos.nombre, datos.unidadBase, sustancia, datos.porUnidad]
        )
      ).rows[0].id;

      const presentacion = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_presentaciones
             (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
              para_compra, para_venta, para_consumo)
           VALUES ($1,$2,$3,$4,$5,$6,true,true,true)
           ON CONFLICT (tenant_id, codigo_interno) DO UPDATE SET factor = $5
           RETURNING id`,
          [
            tenantId,
            producto,
            `${datos.codigo}-PRES`,
            datos.presentacion,
            datos.factor,
            datos.unidadBase,
          ]
        )
      ).rows[0].id;

      return { producto, presentacion };
    };

    const ketamina = await sembrarProducto({
      sustancia: "Ketamina",
      clase: "psicotropico",
      lista: "Lista III",
      maximo: 1000,
      codigo: "DEMO-KETA",
      nombre: "Ketamina 50 mg/mL",
      unidadBase: "mL",
      porUnidad: 50,
      factor: 10,
      presentacion: "Frasco 10 mL",
    });
    const diazepam = await sembrarProducto({
      sustancia: "Diazepam",
      clase: "psicotropico",
      lista: "Lista IV",
      maximo: 100,
      codigo: "DEMO-DIAZ",
      nombre: "Diazepam 5 mg/mL",
      unidadBase: "mL",
      porUnidad: 5,
      factor: 2,
      presentacion: "Ampolla 2 mL",
    });

    await db.query(
      `INSERT INTO ctl_configuracion (tenant_id, bodega_resguardo_id, responsable_id)
       VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id) DO UPDATE SET bodega_resguardo_id = $2, responsable_id = $3`,
      [tenantId, bodega, medico.id]
    );

    // --- Las entradas ----------------------------------------------
    for (const [cual, datos, cuantos, factura] of [
      ["ketamina", ketamina, 2, "Factura 4521"],
      ["diazepam", diazepam, 5, "Factura 4522"],
    ] as const) {
      await registrarMovimiento(db, tenantId, {
        tipo: "compra",
        productoId: datos.producto,
        bodegaId: bodega,
        presentacionId: datos.presentacion,
        cantidadPresentacion: cuantos,
        personaId: medico.id,
        lote: { numero: "L-DEMO-2028", vencimiento: "2028-06-30", costoUnitario: 1500 },
        controlados: { documento: factura },
      });
      console.log(`  entraron ${cuantos} de ${cual} con su ${factura.toLowerCase()}`);
    }

    const loteKeta = (
      await db.query<{ id: string }>(
        `SELECT id FROM inv_lotes WHERE producto_id = $1 ORDER BY creado_en DESC LIMIT 1`,
        [ketamina.producto]
      )
    ).rows[0].id;

    // --- Un frasco abierto y tres administraciones -----------------
    const envase = await abrirEnvase(db, tenantId, {
      productoId: ketamina.producto,
      loteId: loteKeta,
      presentacionId: ketamina.presentacion,
      personaId: medico.id,
    });
    console.log(`  frasco ${envase.codigo} abierto con ${envase.contenido} ${envase.unidad}`);

    for (const dosis of [72, 60, 84]) {
      const r = await administrarDesdeEnvase(db, tenantId, {
        envaseId: envase.id,
        dosis,
        via: "intravenosa",
        pacienteId: paciente ?? null,
        personaId: medico.id,
        bodegaId: bodega,
      });
      console.log(`  administrados ${dosis} ${r.unidad}; quedan ${r.restante}`);
    }

    // --- El desecho del sobrante, con testigo ----------------------
    const cierre = await cerrarEnvase(db, tenantId, {
      envaseId: envase.id,
      personaId: medico.id,
      testigoId: testigo.id === medico.id ? null : testigo.id,
      motivo: "Sobrante del frasco al terminar la jornada",
      bodegaId: bodega,
    });
    console.log(
      cierre.cerrado
        ? `  desechados ${cierre.desechado} ${cierre.unidad} con ${testigo.nombre} como testigo`
        : `  queda un desecho de ${cierre.cantidad} ${cierre.unidad} esperando testigo`
    );

    // --- Un arqueo con una diferencia justificada ------------------
    const arqueo = await abrirArqueo(db, tenantId, { personaId: medico.id });
    for (const [i, linea] of arqueo.lineas.entries()) {
      const falta = i === 0 ? 10 : 0;
      await contarLinea(db, tenantId, {
        arqueoId: arqueo.id,
        lineaId: linea.id,
        contado: linea.saldoLibro - falta,
        justificacion: falta > 0 ? "Se derramó al cargar la jeringa." : null,
      });
    }
    if (testigo.id !== medico.id) {
      const r = await cerrarArqueo(db, tenantId, {
        arqueoId: arqueo.id,
        personaId: medico.id,
        testigoId: testigo.id,
      });
      console.log(
        `  arqueo cerrado: ${r.lineas} líneas, ${r.conDiferencia} diferencia(s), ${r.ajustes} ajuste(s)`
      );
    } else {
      console.log("  el arqueo queda ABIERTO: hace falta un segundo colegiado como testigo");
    }

    const saldos = await saldosDelLibro(db, tenantId);
    const integridad = await verificarIntegridad(db, tenantId);
    console.log("\nSaldos del libro:");
    for (const s of saldos) {
      console.log(`  ${s.producto}${s.lote ? ` · lote ${s.lote}` : ""}: ${s.saldo} ${s.unidad}`);
    }
    console.log(
      integridad.integro
        ? `Libro íntegro con ${integridad.asientos} asientos.`
        : `LIBRO ROTO en ${integridad.rotoEn?.id}: ${integridad.rotoEn?.motivo}`
    );
  });

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
