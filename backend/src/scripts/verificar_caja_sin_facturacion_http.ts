// LA CAJA SIN FACTURACIÓN, POR LA RUTA QUE USA LA PANTALLA — 18/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_caja_sin_facturacion_http.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR, SI YA HABÍA UNO EN 16/16
// ---------------------------------------------------------------------
//
// `verificar_caja_sin_facturacion.ts` da 16/16 y el cobro de ₡1 356 de la
// Clínica Demo falló igual, en el navegador, con «La facturación
// electrónica está bloqueada para esta clínica y no se emitió nada:
// Arranque de diciembre de 2026…».
//
// Las dos razones por las que no lo vio, y las dos son del mismo tipo:
//
//   1. PROBABA UN SOLO ESCENARIO DE LOS TRES. Apagaba el envío con
//      `apagarEnvio()` --el interruptor-- y comprobaba que la venta se
//      cerrara con documento interno. El bloqueo de la plataforma lo
//      probaba para afirmar lo contrario: que «el cobro TIENE que
//      fallar». Esa era la regla vieja. Y el tercer caso --el módulo de
//      facturación apagado, que es el de la Clínica Demo desde el 3/12--
//      no se probaba en ninguna parte.
//
//   2. LLAMABA A LA FUNCIÓN, NO A LA RUTA. `cobrar()` directo, con el
//      tenant puesto a mano. La pantalla hace
//      `POST /api/ventas/cuentas/:id/cobrar` con un token, y entre una
//      cosa y la otra hay guardas de módulo, de permiso y de tenant que
//      la función sola no ejerce.
//
// Así que este verificador hace lo contrario de aquel: **un usuario real
// con su token, la ruta real, y los tres escenarios**.
//
// NO TOCA NINGÚN USUARIO EXISTENTE: crea el suyo por el camino de la
// invitación y lo borra al terminar, en Keycloak y en la base.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";
import { conAlcanceTenant } from "../alcanceTenant";
import { bloquearEmision, liberarEmision, apagarEnvio } from "../facturacion/bloqueoEmision";

const PREFIJO = "probe-caja-http";
const API = "http://localhost:4000/api";
const CLAVE = "ProbeCajaHttp-2026!";
const CORREO = `${PREFIJO}@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(obtenido: unknown, esperado: unknown, msg: string) {
  const mismo = JSON.stringify(obtenido) === JSON.stringify(esperado);
  assert(mismo, msg, mismo ? `= ${JSON.stringify(obtenido)}` : { obtenido, esperado });
}

async function llamar(
  token: string,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown } = {}
): Promise<{ estado: number; datos: Record<string, unknown> }> {
  const resp = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    ...(opciones.cuerpo ? { body: JSON.stringify(opciones.cuerpo) } : {}),
  });
  const texto = await resp.text();
  let datos: Record<string, unknown> = {};
  try {
    datos = texto ? (JSON.parse(texto) as Record<string, unknown>) : {};
  } catch {
    datos = { crudo: texto.slice(0, 200) };
  }
  return { estado: resp.status, datos };
}

async function limpiar() {
  const id = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (id) await eliminarUsuarioKeycloak(id);
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_caja_sin_facturacion_http");
  await limpiar();

  console.log("=== 0. Una clínica con ventas e inventario, y SIN facturación ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa','probe@caja.test','CR') RETURNING id`,
      [`${PREFIJO}-clinica`]
    )
  ).rows[0].id;

  // LOS MÓDULOS, COMO EN LA CLÍNICA DEMO: ventas e inventario sí,
  // facturación NO. Es la condición exacta del defecto.
  for (const [modulo, estado] of [
    ["ventas", "habilitado"],
    ["inventario", "habilitado"],
    ["expediente", "habilitado"],
    ["facturacion", "deshabilitado"],
  ]) {
    await pool.query(
      // EL CAST EXPLÍCITO, y no es adorno: con `$3` usado en el VALUES y
      // en dos CASE, Postgres no puede deducir el tipo y responde
      // «inconsistent types deduced for parameter $3». Es el mismo
      // tropiezo del 6 de agosto con los estados de agente.
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado,
                                   habilitado_en, deshabilitado_en)
       VALUES ($1,$2,$3::text,
               CASE WHEN $3::text = 'habilitado' THEN now() END,
               CASE WHEN $3::text = 'deshabilitado' THEN now() END)`,
      [tenantId, modulo, estado]
    );
  }

  const invitadoPor = (
    await pool.query<{ id: string }>(
      // CON COLEGIATURA aunque sea administradora: el trigger
      // `personas_colegiatura_al_volverse_medico` la exige en cuanto la
      // persona queda marcada como médica, y los roles por omisión la
      // marcan. Es más barato darle el dato que pelearse con el trigger.
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica,
                             colegiatura)
       VALUES ($1,'Dueña probe',$2,'x',true,'VET-PROBE-CAJA') RETURNING id`,
      [tenantId, `${PREFIJO}-duena@probe.test`]
    )
  ).rows[0].id;

  const inv = await crearInvitacion(
    pool,
    tenantId,
    `${PREFIJO} clínica`,
    invitadoPor,
    CORREO,
    "Cajera probe",
    ["admin_clinica"]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
  const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nombre: "Cajera probe", password: CLAVE }),
  });
  const cuerpoAlta = (await alta.json()) as { access_token?: string; error?: string };
  assert(alta.status === 201, "la cajera completa su alta por la invitación", cuerpoAlta.error ?? "");
  const token = cuerpoAlta.access_token!;
  if (!token) throw new Error("sin token");

  // Inventario mínimo para que la venta descuente algo de verdad.
  const bodega = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
       VALUES ($1,'PRI','Principal',true) RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const producto = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                  codigo_cabys, codigo_tarifa_iva)
       VALUES ($1,'P-1','Shampoo probe','pet_shop','unidad','3564012000000','08') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const presentacion = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, precio_venta, para_venta)
       VALUES ($1,$2,'U1','Unidad',1,'Unid',1356,true) RETURNING id`,
      [tenantId, producto]
    )
  ).rows[0].id;
  const { registrarMovimiento } = await import("../inventario/movimientos");
  await conAlcanceTenant(tenantId, (db) =>
    registrarMovimiento(db, tenantId, {
      tipo: "inventario_inicial",
      productoId: producto,
      bodegaId: bodega,
      cantidadBase: 10,
      lote: { numero: "L-1", vencimiento: "2029-12-31", costoUnitario: 500 },
    })
  );

  const caja = (
    await pool.query<{ id: string }>(
      `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id) VALUES ($1,'Caja probe',$2) RETURNING id`,
      [tenantId, bodega]
    )
  ).rows[0].id;

  // -------------------------------------------------------------------
  console.log("\n=== 1. LA PANTALLA PREGUNTA, Y LA RESPUESTA LLEGA ===");
  //
  // El endpoint vive en el router de VENTAS a propósito: el de
  // facturación está detrás de `requiereModulo("facturacion")` y con el
  // módulo apagado responde 403, que es justo el caso que hay que cubrir.
  const comoDoc = await llamar(token, "/ventas/como-se-documenta");
  igual(comoDoc.estado, 200, "GET /ventas/como-se-documenta responde, con el módulo apagado");
  igual(
    comoDoc.datos.documento,
    "interno",
    "y dice que la venta se documenta internamente"
  );
  assert(
    comoDoc.datos.pideDatosFiscales === false,
    "y que NO hay que pedir datos fiscales: es lo que apaga el formulario de factura",
    comoDoc.datos.pideDatosFiscales
  );
  assert(
    String(comoDoc.datos.porque ?? "").includes("módulo"),
    "con el motivo en palabras, para que la caja lo muestre",
    comoDoc.datos.porque
  );

  // Y la prueba de que el router de facturación no sirve para esto:
  const porElOtroCamino = await llamar(token, "/facturacion/ubicacion");
  assert(
    porElOtroCamino.estado === 403 || porElOtroCamino.estado === 404,
    "y el router de facturación RECHAZA con el módulo apagado: por eso la lista de provincias salía vacía",
    porElOtroCamino.estado
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. EL COBRO SE COMPLETA, POR LA RUTA REAL ===");
  const sesion = await llamar(token, "/ventas/sesiones", {
    metodo: "POST",
    cuerpo: { cajaId: caja, fondoCrc: 10000 },
  });
  assert(sesion.estado === 201 || sesion.estado === 200, "se abre la caja del día", sesion.estado);

  const cuenta = await llamar(token, "/ventas/cuentas", { metodo: "POST", cuerpo: {} });
  const cuentaId = String(
    (cuenta.datos.cuenta as Record<string, unknown>)?.id ?? cuenta.datos.id ?? ""
  );
  assert(!!cuentaId, "se abre una cuenta", cuenta.estado);

  const cargo = await llamar(token, `/ventas/cuentas/${cuentaId}/cargos`, {
    metodo: "POST",
    cuerpo: { presentacionId: presentacion, cantidad: 1, origen: "mostrador" },
  });
  assert(
    cargo.estado === 201 || cargo.estado === 200,
    "se carga el producto",
    cargo.estado === 201 || cargo.estado === 200 ? "" : cargo.datos
  );

  // EL TOTAL LO DICE LA CUENTA, no una constante del verificador: el IVA
  // lo pone la tarifa del ítem, y escribir ₡1 356 a mano hizo fallar el
  // cobro por ₡176,28 --el 13%--. Un verificador que fija el número que
  // debería calcular prueba su propia aritmética, no la del sistema.
  const totalCuenta = Number(
    ((cargo.datos.totales ?? {}) as Record<string, unknown>).total ?? 0
  );
  console.log("   total de la cuenta:", totalCuenta, JSON.stringify(cargo.datos.totales));
  assert(totalCuenta > 0, "la cuenta tiene su total con impuesto", totalCuenta);
  const sesionId = String(
    (sesion.datos.sesion as Record<string, unknown>)?.id ?? sesion.datos.id ?? ""
  );
  const cuerpoCobro = {
    sesionId,
    medios: [{ medio: "01", monto: totalCuenta, moneda: "CRC" }],
  };
  console.log("   cuerpo del cobro:", JSON.stringify(cuerpoCobro));
  const cobro = await llamar(token, `/ventas/cuentas/${cuentaId}/cobrar`, {
    metodo: "POST",
    cuerpo: cuerpoCobro,
  });
  assert(
    cobro.estado === 200 || cobro.estado === 201,
    "EL COBRO SE COMPLETA con el módulo de facturación apagado",
    cobro.estado === 200 || cobro.estado === 201 ? "" : cobro.datos
  );
  assert(
    !JSON.stringify(cobro.datos).includes("bloqueada"),
    "y no devuelve «La facturación electrónica está bloqueada…»",
    cobro.datos.error ?? ""
  );

  const doc = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_documentos_internos WHERE tenant_id = $1`,
    [tenantId]
  );
  igual(doc.rows[0].n, "1", "quedó UN documento interno con su numeración");

  const movido = await pool.query<{ cobros: string; movimientos: string }>(
    `SELECT (SELECT count(*)::text FROM vta_cobros WHERE tenant_id = $1 AND estado = 'aplicado') AS cobros,
            (SELECT count(*)::text FROM inv_movimientos
              WHERE tenant_id = $1 AND tipo = 'venta') AS movimientos`,
    [tenantId]
  );
  igual(
    [movido.rows[0].cobros, movido.rows[0].movimientos],
    ["1", "1"],
    "la venta se registró y el inventario se descontó"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. LOS OTROS DOS ESCENARIOS, POR LA MISMA RUTA ===");
  //
  // Con el módulo ENCENDIDO: el bloqueo de la plataforma y el
  // interruptor de la clínica tienen que dar el mismo resultado para
  // quien cobra. Era la regla vieja la que los distinguía.
  await pool.query(
    `UPDATE tenant_modulos SET estado = 'habilitado', habilitado_en = now()
      WHERE tenant_id = $1 AND modulo = 'facturacion'`,
    [tenantId]
  );
  const persona = (
    await pool.query<{ id: string }>(`SELECT id FROM personas WHERE email = $1`, [CORREO])
  ).rows[0].id;

  for (const [titulo, poner] of [
    [
      "un bloqueo de la plataforma (el de arranque de la Clínica Demo)",
      async () =>
        conAlcanceTenant(tenantId, (db) =>
          bloquearEmision(db, tenantId, "Arranque de diciembre de 2026: la clínica factura en Digital Vet.", persona)
        ),
    ],
    [
      "el interruptor «Enviar comprobantes a Hacienda» apagado",
      async () => conAlcanceTenant(tenantId, (db) => apagarEnvio(db, tenantId, persona)),
    ],
  ] as Array<[string, () => Promise<unknown>]>) {
    await conAlcanceTenant(tenantId, (db) => liberarEmision(db, tenantId));
    await poner();

    const r = await llamar(token, "/ventas/como-se-documenta");
    igual(r.datos.documento, "interno", `con ${titulo}: documento interno`);

    const c2 = await llamar(token, "/ventas/cuentas", { metodo: "POST", cuerpo: {} });
    const id2 = String((c2.datos.cuenta as Record<string, unknown>)?.id ?? c2.datos.id ?? "");
    await llamar(token, `/ventas/cuentas/${id2}/cargos`, {
      metodo: "POST",
      cuerpo: { presentacionId: presentacion, cantidad: 1, origen: "mostrador" },
    });
    const cobro2 = await llamar(token, `/ventas/cuentas/${id2}/cobrar`, {
      metodo: "POST",
      cuerpo: {
        sesionId,
        medios: [{ medio: "01", monto: totalCuenta, moneda: "CRC" }],
      },
    });
    assert(
      cobro2.estado === 200 || cobro2.estado === 201,
      `y el cobro se completa igual con ${titulo}`,
      cobro2.estado === 200 || cobro2.estado === 201 ? "" : cobro2.datos
    );
  }

  const docs = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_documentos_internos WHERE tenant_id = $1`,
    [tenantId]
  );
  igual(docs.rows[0].n, "3", "los tres escenarios dejaron su documento interno, numerados");

  // -------------------------------------------------------------------
  console.log("\n=== 4. Limpieza ===");
  await limpiar();
  const quedo = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM tenants WHERE id = $1`,
    [tenantId]
  );
  assert(quedo.rows[0].c === "0", "la clínica de prueba se borró");

  console.log(ok ? `\nTODO OK (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
  if (!ok) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("MURIÓ:", e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
