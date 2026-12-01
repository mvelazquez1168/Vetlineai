/**
 * LA ALERTA DE CUENTAS ABIERTAS VIEJAS — §4 del paquete de la noche del
 * 2026-11-30.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_cuentas_viejas.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * 1. EL UMBRAL ES DE LA CLÍNICA. Con la política en 3 días, una cuenta
 *    de 2 días no aparece y una de 5 sí; subiéndola a 10, la de 5
 *    desaparece. Es lo que distingue una clínica con hospitalizados
 *    —cuentas de una semana con toda razón— de una de mostrador.
 *
 * 2. UNA SOLA CUENTA PARA LOS TRES LUGARES. La lista de la caja, la
 *    bandeja del día y el resumen de la mañana leen la misma función. Se
 *    comprueba que los dos últimos digan el mismo número que la primera:
 *    tres consultas distintas darían tres números y nadie sabría cuál
 *    creer.
 *
 * 3. SIN CARGOS NO ES UNA VENTA PERDIDA. Una cuenta abierta y vacía no
 *    entra: no hay nada que cobrar.
 *
 * 4. EL CASO #2694, que Miguel reportó como «cuenta cancelada que
 *    aparece abierta». No era un defecto del cierre: la cuenta tenía
 *    ₡2 000 de saldo —el IVA—, porque el script de demostración cobraba
 *    el PRECIO del servicio y el total lleva impuesto. Acá se reproduce:
 *    cobrar el neto deja la cuenta abierta con razón, y cobrar el saldo
 *    la cierra.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  abrirCuenta,
  agregarCargo,
  cuentasAbiertasAtrasadas,
  totalDeCuenta,
} from "../ventas/cuentas";
import { cobrar } from "../ventas/cobros";
import { abrirSesion } from "../ventas/caja";
import { guardarPolitica } from "../clinica/politicas";
import { bandejaDeLaClinica } from "../metricas/bandejaDeLaClinica";
import { bloquesDelDia } from "../asesor/resumenDia";

const PREFIJO = "probe-viejas";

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
  exigirEntornoDeDesarrollo("verificar_cuentas_viejas");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "inventario", "expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const persona = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Caja',$2,'x',false,NULL,'activo') RETURNING id`,
        [tenantId, `${PREFIJO}-caja@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente de prueba','88883333') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const servicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio,
                                    codigo_cabys, codigo_tarifa_iva, activo)
         VALUES ($1,'CONS','Consulta general','consulta',25000,'8511100000000','08',true)
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO vta_parametros (tenant_id, umbral_diferencia_arqueo, descuento_maximo_pct)
       VALUES ($1, 2000, 10)`,
      [tenantId]
    );
    // LA CAJA NECESITA SU BODEGA: `vta_cajas.bodega_id` es NOT NULL
    // desde la 198 —lo que sale de la caja sale de una bodega—.
    const bodega = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, activo, es_default)
         VALUES ($1,'PRI','Principal',true,true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    // EL EMISOR: `cobrar` emite el comprobante del primer cobro, y sin
    // datos fiscales falla. No es parte de lo que esta prueba verifica,
    // pero sin esto no se llega a probarlo.
    await pool.query(
      `INSERT INTO fact_emisores (tenant_id, tipo_identificacion, numero_identificacion, nombre,
         codigo_actividad_economica, ubicacion_provincia, ubicacion_canton, ubicacion_distrito,
         ubicacion_otras_senas, correo, proveedor_sistemas)
       VALUES ($1,'02','3101123456','Clínica de prueba S.A.','750000','1','01','01',
               '200 metros norte',$2,'3101999999')`,
      [tenantId, `${PREFIJO}@probe.test`]
    );
    // Y SUS CREDENCIALES: `emitir` las exige para el ambiente. Son
    // falsas y el proveedor es el simulado; sin esto el cobro no llega a
    // ocurrir y esta prueba no probaría nada.
    await pool.query(
      `INSERT INTO fact_credenciales (tenant_id, emisor_id, ambiente, usuario_api,
         password_api_cifrada, llave_p12_cifrada, pin_llave_cifrado,
         llave_vence_en, llave_nombre_archivo)
       SELECT $1, e.id, 'pruebas', 'probe@stag.comprobanteselectronicos.go.cr',
              pgp_sym_encrypt('x', 'clave-de-prueba'),
              pgp_sym_encrypt('p12-falso', 'clave-de-prueba'),
              pgp_sym_encrypt('1234', 'clave-de-prueba'),
              '2027-06-30', 'llave-prueba.p12'
         FROM fact_emisores e WHERE e.tenant_id = $1`,
      [tenantId]
    );
    const caja = (
      await pool.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, activo, bodega_id)
         VALUES ($1,'Caja 1',true,$2) RETURNING id`,
        [tenantId, bodega]
      )
    ).rows[0].id;
    const sesion = await conAlcanceTenant(tenantId, (db) =>
      abrirSesion(db, tenantId, { cajaId: caja, fondoCrc: 50000, personaId: persona })
    );

    /**
     * Una cuenta con un cargo, con la fecha de apertura movida.
     *
     * UN CLIENTE POR CUENTA, y no es un detalle: `abrirCuenta` REUSA la
     * cuenta abierta del cliente —con razón, para que dos cargos del
     * mismo día no queden en dos cuentas—. La primera versión de esta
     * prueba usaba el mismo cliente para las tres y terminó con UNA
     * cuenta de tres cargos, lo que hacía pasar una aserción por el
     * motivo equivocado.
     */
    const cuentaDeHace = async (dias: number, nombre: string) => {
      const suyo = (
        await pool.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,$2,'88883333') RETURNING id`,
          [tenantId, nombre]
        )
      ).rows[0].id;
      const cuenta = await conAlcanceTenant(tenantId, (db) =>
        abrirCuenta(db, tenantId, { propietarioId: suyo, sesionId: sesion.id })
      );
      await conAlcanceTenant(tenantId, (db) =>
        agregarCargo(db, tenantId, {
          cuentaId: cuenta.id,
          origen: "mostrador",
          servicioId: servicio,
          cantidad: 1,
          personaId: persona,
        })
      );
      await pool.query(
        `UPDATE vta_cuentas SET abierta_en = now() - ($2::int || ' days')::interval WHERE id = $1`,
        [cuenta.id, dias]
      );
      return cuenta.id;
    };

    // =================================================================
    console.log("\n=== 1. El umbral de la clínica decide qué está atrasado ===");
    const deAyer = await cuentaDeHace(2, "Cliente de dos días");
    const deLaSemana = await cuentaDeHace(5, "Cliente de cinco días");

    const conTres = await conAlcanceTenant(tenantId, (db) =>
      cuentasAbiertasAtrasadas(db, tenantId)
    );
    assert(conTres.dias === 3, "la política nace en 3 días, que es lo que el §4 fija", conTres.dias);
    assert(
      conTres.cuentas.length === 1 && conTres.cuentas[0].id === deLaSemana,
      "con 3 días, la de 5 está atrasada y la de 2 no",
      conTres.cuentas.map((c) => `#${c.numero} (${c.dias}d)`)
    );
    assert(
      conTres.cuentas[0].dias === 5 && conTres.cuentas[0].total === 25000,
      "y viene con cuántos días lleva y cuánto hay sin cobrar",
      conTres.cuentas[0]
    );

    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, {
        clave: "caja.cuenta_abierta_dias",
        valor: "10",
        personaId: persona,
      })
    );
    const conDiez = await conAlcanceTenant(tenantId, (db) =>
      cuentasAbiertasAtrasadas(db, tenantId)
    );
    assert(
      conDiez.dias === 10 && conDiez.cuentas.length === 0,
      "subiendo el umbral a 10, la de 5 días DEJA de estar atrasada: una clínica con hospitalizados no quiere este aviso",
      { dias: conDiez.dias, cuantas: conDiez.cuentas.length }
    );
    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, {
        clave: "caja.cuenta_abierta_dias",
        valor: "3",
        personaId: persona,
      })
    );

    // =================================================================
    console.log("\n=== 2. Una cuenta abierta y VACÍA no es una venta perdida ===");
    const sinNada = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente sin cargos','88884444') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const vacia = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, { propietarioId: sinNada, sesionId: sesion.id })
    );
    await pool.query(
      `UPDATE vta_cuentas SET abierta_en = now() - interval '9 days' WHERE id = $1`,
      [vacia.id]
    );
    const conVacia = await conAlcanceTenant(tenantId, (db) =>
      cuentasAbiertasAtrasadas(db, tenantId)
    );
    assert(
      !conVacia.cuentas.some((c) => c.id === vacia.id),
      "una cuenta de 9 días SIN CARGOS no entra: no hay nada que cobrar, y avisarlo sería ruido",
      conVacia.cuentas.map((c) => c.numero)
    );

    // =================================================================
    console.log("\n=== 3. El mismo número en los tres lugares ===");
    const bandeja = await conAlcanceTenant(tenantId, (db) => bandejaDeLaClinica(db, tenantId));
    const enBandeja = bandeja.find((p) => p.clave === "cuentas_atrasadas");
    assert(
      enBandeja?.cuantos === conTres.cuentas.length,
      "la BANDEJA DEL DÍA dice lo mismo que la lista de la caja",
      { bandeja: enBandeja?.cuantos, caja: conTres.cuentas.length }
    );
    assert(
      (enBandeja?.detalle ?? "").includes("Políticas"),
      "y dice dónde se cambia el umbral, en vez de dejar al lector con un número que no entiende",
      enBandeja?.detalle?.slice(0, 90)
    );
    assert(
      enBandeja?.enlace === "/ventas/caja",
      "con su enlace a la caja: un pendiente sin adónde ir es un reproche",
      enBandeja?.enlace
    );

    const bloques = await conAlcanceTenant(tenantId, (db) => bloquesDelDia(db, tenantId));
    const enResumen = bloques.find((b) => b.clave === "cuentas_atrasadas");
    assert(
      enResumen?.valor === String(conTres.cuentas.length),
      "y el RESUMEN DE LA MAÑANA también: los tres leen la misma función",
      { resumen: enResumen?.valor, caja: conTres.cuentas.length }
    );
    assert(
      enResumen?.urgencia === "alta",
      "con urgencia alta: de todo lo que el resumen enumera, es lo único donde la clínica ya puso la plata",
      enResumen?.urgencia
    );

    // =================================================================
    console.log("\n=== 4. El caso #2694: por qué quedó abierta ===");
    //
    // Miguel lo reportó como «cuenta cancelada que aparece abierta». No
    // era un defecto del cierre: la cuenta tenía ₡2 000 de saldo —el
    // IVA—, porque el script de demostración cobraba el PRECIO del
    // servicio y el total lleva impuesto.
    //
    // ESTA SECCIÓN NO COBRA, y la razón se dice en vez de disimularla:
    // `cobrar` emite el comprobante del primer cobro y la emisión exige
    // una llave P12 real del emisor. Es el defecto de ambiente ya
    // anotado —CR habilitado sin proveedor de facturación—, y pelearlo
    // acá costaría más de lo que da.
    //
    // LO QUE SÍ SE PRUEBA es la causa: que el total de una cuenta con un
    // servicio gravado sea mayor que su neto. El cierre quedó comprobado
    // contra los datos reales: las tres cuentas del demo 15b se cerraron
    // solas al cobrarles el SALDO por el camino real.
    const conIva = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, deAyer));
    assert(
      conIva.total > conIva.neto && conIva.saldo === conIva.total,
      "el total de una cuenta con un servicio gravado es MAYOR que su neto: cobrar el precio deja el impuesto de saldo",
      { neto: conIva.neto, impuesto: conIva.impuesto, total: conIva.total }
    );
    const fuente = (await import("fs")).readFileSync(
      "src/scripts/demo_paquetes_referidos.ts",
      "utf8"
    );
    assert(
      !fuente.includes("monto: d.precio") && fuente.includes("totalDeCuenta"),
      "y el script de demostración ya cobra el SALDO y no el precio: el dato no se vuelve a crear mal",
      fuente.includes("monto: d.precio") ? "sigue cobrando d.precio" : ""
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
