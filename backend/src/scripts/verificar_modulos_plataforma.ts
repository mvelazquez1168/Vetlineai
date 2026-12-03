// Verificador de los MÓDULOS DESDE EL ADMINISTRADOR DE PLATAFORMA
// (ajuste del 2026-12-01).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_modulos_plataforma.ts
//
// SIN --transpile-only.
//
// LO QUE SE REVIERTE Y LO QUE NO. El prompt 01 decidió que los módulos
// solo se habilitaran por comando, para que el rol de la aplicación de
// una clínica no pudiera habilitarse módulos a sí mismo. Ahora el
// administrador de PLATAFORMA lo hace con un clic, y el motivo de
// seguridad se mantiene: es la aserción más importante de este archivo
// —un administrador de clínica recibe 403—.
//
// LO QUE ENCONTRÓ EL RELEVAMIENTO, y por eso las aserciones son las que
// son: hoy NO HAY combinaciones técnicamente inválidas. Un cargo de caja
// puede ser manual, la facturación emite sin pasar por una cuenta y
// finanzas sin ventas muestra ceros. Así que el mapa de
// `SE_ALIMENTA_DE` no bloquea: obliga a que el arrastre sea EXPLÍCITO, y
// eso lo valida el backend y no solo la pantalla.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";
import {
  cambiarModulo,
  clinicasConModulo,
  clinicasConVentasQueLeer,
  historialDeModulos,
  modulosHabilitados,
  origenDeLasVentas,
  puedeLeerVentas,
  requiereEncender,
  seAlimentanDe,
} from "../tenantModulos";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-modulos-plat";
const ADMIN_CLINICA = `${PREFIJO}-admin@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  const u = await buscarUsuarioKeycloakPorEmail(ADMIN_CLINICA).catch(() => null);
  if (u) await eliminarUsuarioKeycloak(u).catch(() => {});
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_modulos_plataforma");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n=== 1. El mapa de dependencias es coherente ===");

    assert(
      requiereEncender("facturacion").includes("ventas") &&
        requiereEncender("facturacion").includes("inventario"),
      "facturación arrastra ventas, y ventas arrastra inventario: la cascada es transitiva",
      requiereEncender("facturacion")
    );
    assert(
      seAlimentanDe("inventario").includes("ventas") &&
        seAlimentanDe("inventario").includes("facturacion"),
      "y al revés: apagar inventario alcanza a ventas Y a facturación",
      seAlimentanDe("inventario")
    );
    assert(
      requiereEncender("expediente").length === 0 && requiereEncender("inventario").length === 0,
      "el expediente y el inventario no se alimentan de nadie: son la base",
      { expediente: requiereEncender("expediente"), inventario: requiereEncender("inventario") }
    );
    assert(
      !seAlimentanDe("finanzas").includes("ventas"),
      "y el reverso no tiene ciclos: nadie se alimenta de finanzas",
      seAlimentanDe("finanzas")
    );

    // =================================================================
    console.log("\n=== 2. El arrastre se pregunta antes de hacerlo ===");

    const sinConfirmar = await cambiarModulo(pool, tenantId, "ventas", "habilitado", {
      origen: "pantalla",
    });
    assert(
      !sinConfirmar.ok && sinConfirmar.motivo === "falta_confirmar",
      "habilitar ventas con inventario apagado NO se hace de una: se pregunta",
      sinConfirmar
    );
    if (!sinConfirmar.ok && sinConfirmar.motivo === "falta_confirmar") {
      assert(
        sinConfirmar.tambienSeEncienden.includes("inventario") &&
          sinConfirmar.tambienSeEncienden.includes("expediente"),
        "y dice cuáles se encienden con él",
        sinConfirmar.tambienSeEncienden
      );
      assert(
        sinConfirmar.aviso.includes("se habilitan"),
        "con el aviso ya escrito, para que la pantalla no lo arme",
        sinConfirmar.aviso
      );
    }
    assert(
      (await modulosHabilitados(pool, tenantId)).length === 0,
      "Y NO SE CAMBIÓ NADA: preguntar no es hacer",
      await modulosHabilitados(pool, tenantId)
    );

    // =================================================================
    console.log("\n=== 3. Confirmado, enciende los tres en orden ===");

    const confirmado = await cambiarModulo(pool, tenantId, "ventas", "habilitado", {
      origen: "pantalla",
      confirmado: true,
      motivo: "contrató el paquete completo",
    });
    assert(confirmado.ok, "se habilita", confirmado);
    if (confirmado.ok) {
      const orden = confirmado.cambio.aplicados.map((a) => a.modulo);
      assert(
        orden.indexOf("ventas") === orden.length - 1,
        "VENTAS QUEDA PARA EL FINAL: así la clínica nunca tiene un módulo encendido sin de dónde leer",
        orden
      );
      assert(orden.length === 3, "y son tres los aplicados", orden);
    }
    const trasEncender = await modulosHabilitados(pool, tenantId);
    assert(
      trasEncender.includes("ventas") &&
        trasEncender.includes("inventario") &&
        trasEncender.includes("expediente"),
      "los tres quedan encendidos",
      trasEncender
    );

    // =================================================================
    console.log("\n=== 4. Apagar avisa a quiénes se lleva ===");

    await cambiarModulo(pool, tenantId, "facturacion", "habilitado", {
      origen: "pantalla",
      confirmado: true,
    });
    const apagar = await cambiarModulo(pool, tenantId, "inventario", "deshabilitado", {
      origen: "pantalla",
    });
    assert(
      !apagar.ok && apagar.motivo === "falta_confirmar",
      "apagar inventario se pregunta",
      apagar
    );
    if (!apagar.ok && apagar.motivo === "falta_confirmar") {
      assert(
        apagar.tambienSeApagan.includes("ventas") &&
          apagar.tambienSeApagan.includes("facturacion"),
        "y avisa que se apagan VENTAS y FACTURACIÓN con él",
        apagar.tambienSeApagan
      );
      assert(
        apagar.aviso.includes("Ningún dato se borra"),
        "diciendo que no se borra nada: es lo que el cliente va a preguntar",
        apagar.aviso
      );
    }

    // =================================================================
    console.log("\n=== 5. Los datos se conservan al apagar y volver ===");

    // Algo del módulo, para comprobar que sigue ahí.
    await pool.query(
      `INSERT INTO inv_bodegas (tenant_id, nombre, codigo, es_default)
       VALUES ($1,'Principal','PRIN',true)`,
      [tenantId]
    );
    await cambiarModulo(pool, tenantId, "inventario", "deshabilitado", {
      origen: "pantalla",
      confirmado: true,
      motivo: "prueba",
    });
    const apagados = await modulosHabilitados(pool, tenantId);
    assert(
      !apagados.includes("inventario") &&
        !apagados.includes("ventas") &&
        !apagados.includes("facturacion"),
      "los tres quedan apagados",
      apagados
    );
    const bodegas = await pool.query(`SELECT count(*)::int AS n FROM inv_bodegas WHERE tenant_id = $1`, [
      tenantId,
    ]);
    assert(
      bodegas.rows[0].n === 1,
      "Y EL DATO SIGUE AHÍ: apagar esconde el menú, no borra",
      bodegas.rows[0]
    );
    await cambiarModulo(pool, tenantId, "inventario", "habilitado", {
      origen: "pantalla",
      confirmado: true,
    });
    assert(
      (await modulosHabilitados(pool, tenantId)).includes("inventario"),
      "y al encenderlo otra vez vuelve a estar",
    );

    // =================================================================
    console.log("\n=== 6. Los jobs no trabajan para un módulo apagado ===");

    // Ventas quedó apagado al apagar inventario y no se volvió a
    // encender: es el estado que el job tiene que respetar.
    const conVentas = await clinicasConModulo(pool, "ventas");
    assert(
      !conVentas.some((c) => c.id === tenantId),
      "la clínica con ventas apagado NO entra en el recorrido de los jobs de ventas",
      conVentas.length
    );
    const conInventario = await clinicasConModulo(pool, "inventario");
    assert(
      conInventario.some((c) => c.id === tenantId),
      "y con inventario encendido sí entra",
      conInventario.length
    );

    // =================================================================
    console.log("\n=== 7. Cada cambio deja su rastro ===");

    const historial = await historialDeModulos(pool, tenantId);
    assert(historial.length >= 5, "hay historial de los cambios", historial.length);
    assert(
      historial.every((h) => h.origen === "pantalla"),
      "con su origen: pantalla o comando, que es lo que el §6 pide distinguir",
      [...new Set(historial.map((h) => h.origen))]
    );
    const arrastrado = historial.find((h) => h.arrastradoPor !== null);
    assert(
      arrastrado !== undefined,
      "y los arrastrados dicen por quién: dentro de un mes nadie se acuerda de por qué se apagó",
      arrastrado
    );
    assert(
      historial.some((h) => h.motivo === "contrató el paquete completo"),
      "el motivo opcional se guarda cuando se escribe"
    );

    // El comando deja el mismo rastro con otro origen.
    await cambiarModulo(pool, tenantId, "crm", "habilitado", {
      origen: "comando",
      confirmado: true,
    });
    const conComando = await historialDeModulos(pool, tenantId);
    assert(
      conComando.some((h) => h.origen === "comando"),
      "y el comando queda registrado como tal",
      conComando[0]
    );

    // =================================================================
    console.log("\n=== 8. Un administrador de CLÍNICA no puede ===");

    // Es la aserción que sostiene el motivo del prompt 01: lo que
    // cambió es QUIÉN puede, no que cualquiera pueda.
    const inv = await crearInvitacion(
      pool,
      tenantId,
      `${PREFIJO} clínica`,
      null,
      ADMIN_CLINICA,
      "Admin de la clínica",
      ["admin_clinica"]
    );
    if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
    const aceptada = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Admin de la clínica", password: "PruebaModulos123!" }),
    });
    const sesion = (await aceptada.json()) as { access_token?: string; error?: string };
    if (!sesion.access_token) throw new Error(`sin token: ${sesion.error}`);

    const intento = await fetch(
      `${API}/platform-admin/clinicas/${tenantId}/modulos/finanzas`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${sesion.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ habilitado: true, confirmado: true }),
      }
    );
    assert(
      intento.status === 403,
      "UN ADMINISTRADOR DE CLÍNICA RECIBE 403: no puede habilitarse módulos a sí mismo",
      intento.status
    );
    const sigueApagado = await modulosHabilitados(pool, tenantId);
    assert(
      !sigueApagado.includes("finanzas"),
      "y finanzas sigue apagado: el 403 no fue cosmético",
      sigueApagado
    );

    const leer = await fetch(`${API}/platform-admin/clinicas/${tenantId}/modulos`, {
      headers: { Authorization: `Bearer ${sesion.access_token}` },
    });
    assert(leer.status === 403, "tampoco puede LEER la pestaña de plataforma", leer.status);

    // =================================================================
    console.log("\n=== 9. LEER ventas no es OPERAR la caja ===");
    // =================================================================
    //
    // EL CASO QUE LO PIDIÓ (urgente del 2026-12-03): Medicavet tiene la
    // caja apagada a propósito —sigue cobrando en Digital Vet hasta
    // enero— y 19 602 ventas importadas. Con el interruptor único no
    // veía ninguno de sus reportes: ni el dashboard, ni la
    // estacionalidad, ni la salud del negocio.

    // SE APAGA LA CAJA A PROPÓSITO, que es el estado de Medicavet en
    // diciembre: cobra en el sistema anterior y usa Vetline para el
    // expediente. `confirmado` porque apagar ventas arrastra a los que
    // se alimentan de ella, y el backend exige que eso sea explícito.
    await cambiarModulo(pool, tenantId, "ventas", "deshabilitado", {
      origen: "pantalla",
      confirmado: true,
    });
    assert(
      !(await modulosHabilitados(pool, tenantId)).includes("ventas"),
      "la clínica de prueba tiene la caja apagada",
    );
    assert(
      !(await puedeLeerVentas(pool, tenantId)),
      "y sin ninguna venta, tampoco puede leer: no hay nada que leer"
    );
    assert(
      !(await clinicasConVentasQueLeer(pool)).some((c) => c.id === tenantId),
      "los jobs nocturnos tampoco la recorren"
    );

    // Y AHORA LLEGA SU HISTORIAL IMPORTADO.
    await pool.query(
      `INSERT INTO vta_cuentas (tenant_id, numero, estado, origen_sistema, origen_id)
       VALUES ($1, 999001, 'cobrada', 'digital_vet', 'probe-factura-1')`,
      [tenantId]
    );
    assert(
      await puedeLeerVentas(pool, tenantId),
      "CON VENTAS IMPORTADAS, los reportes se pueden leer aunque la caja siga apagada"
    );
    assert(
      (await clinicasConVentasQueLeer(pool)).some((c) => c.id === tenantId),
      "y los jobs nocturnos sí la recorren: sin eso la pantalla abriría vacía"
    );
    assert(
      !(await modulosHabilitados(pool, tenantId)).includes("ventas"),
      "sin haber encendido nada: la caja sigue apagada"
    );
    assert(
      !(await clinicasConModulo(pool, "ventas")).some((c) => c.id === tenantId),
      "y el recorrido por módulo sigue diciendo lo mismo que antes"
    );

    const origen = await origenDeLasVentas(pool, tenantId);
    assert(
      origen.importadas === 1 && origen.propias === 0 && origen.sistemas.includes("digital_vet"),
      "el panel de plataforma puede decir de dónde vienen esas ventas",
      origen
    );

    // Y LOS REPORTES, POR HTTP: es lo que Miguel vio roto en
    // producción, y es la mitad que no se puede comprobar llamando a
    // la función.
    const reporte = await fetch(`${API}/metricas/salud-del-negocio`, {
      headers: { Authorization: `Bearer ${sesion.access_token}` },
    });
    const cuerpoReporte = (await reporte.json().catch(() => ({}))) as { code?: string };
    assert(
      cuerpoReporte.code !== "MODULO_NO_HABILITADO" && cuerpoReporte.code !== "SIN_VENTAS_QUE_LEER",
      "la salud del negocio ya no se rechaza por el modulo de la caja",
      { status: reporte.status, code: cuerpoReporte.code }
    );

    // OPERAR SIGUE CERRADO. Es la otra mitad y es la que no se puede
    // aflojar: el equipo de la clínica no tiene que ver la caja.
    const cobrar = await fetch(`${API}/ventas/cuentas`, {
      headers: { Authorization: `Bearer ${sesion.access_token}` },
    });
    const cuerpo = (await cobrar.json().catch(() => ({}))) as { code?: string };
    assert(
      cobrar.status === 403 && cuerpo.code === "MODULO_NO_HABILITADO",
      "la caja sigue dando 403 con ventas apagado, aunque haya ventas importadas",
      { status: cobrar.status, code: cuerpo.code }
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
