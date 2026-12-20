// LA MARCHA BLANCA, EN PRODUCCIÓN — 20 de diciembre de 2026.
//
//   scp despliegue/marcha-blanca-produccion.js ubuntu@…:/tmp/
//   ssh … 'docker cp /tmp/marcha-blanca-produccion.js ubuntu-backend-1:/tmp/ && \
//           docker exec -e CLAVE_MARCHA_BLANCA=… ubuntu-backend-1 \
//             node /tmp/marcha-blanca-produccion.js'
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO EXISTE SIENDO JAVASCRIPT
// ---------------------------------------------------------------------
//
// Los tres guiones de la marcha blanca están en `backend/src/scripts/` y
// son TypeScript. **En producción no se pueden correr**: la imagen se
// construye con `tsconfig.build.json`, que EXCLUYE `src/scripts`, y no
// lleva `ts-node`. Por eso el despliegue corre `node dist/migrate.js` y
// no el `.ts`.
//
// Así que este archivo hace el mismo trabajo en JavaScript plano,
// **reusando el `dist` de la propia aplicación**: el pool, el módulo de
// invitaciones y el de clínica de demostración son los mismos que usa el
// servidor. Lo único que vive acá es el SQL de la copia, que es idéntico
// al del guion de TypeScript.
//
// NO ES UNA COPIA DE LA LÓGICA: es la misma lógica con otro envoltorio.
// La alternativa --meter `src/scripts` en la imagen-- hace la imagen más
// grande y mete los guiones de prueba en producción.
//
// ---------------------------------------------------------------------
// LAS REGLAS, OTRA VEZ, PORQUE ACÁ SÍ HAY DATOS REALES
// ---------------------------------------------------------------------
//
//   1. De Medicavet solo se LEE.
//   2. El bloqueo de envíos se comprueba ANTES de copiar el primer
//      cliente, y si no está puesto se aborta la transacción entera.
//   3. Nada del expediente, nada de ventas. Se cuenta al final.

const MEDICAVET = "0a1815b7-9b00-47f3-89b9-e8dc5e649f85";
const SLUG = "medicavet-pruebas";
const NOMBRE = "Medicavet Pruebas";
const STOCK_MINIMO = 1000;
const API = "http://localhost:4000/api";

const { pool } = require("/app/dist/db");
const { conAlcanceTenant } = require("/app/dist/alcanceTenant");
const { crearInvitacion } = require("/app/dist/invitaciones");
const { veredictoDeDemostracion } = require("/app/dist/clinicaDemostracion");
const { puedeEnviar } = require("/app/dist/crm/consentimientos");

const USUARIOS = [
  {
    correo: "recepcion.pruebas@vetlineai.com",
    nombre: "Recepcion Marcha Blanca",
    roles: ["admin_clinica"],
    colegiatura: undefined,
  },
  {
    correo: "medica.pruebas@vetlineai.com",
    nombre: "Medica Marcha Blanca",
    roles: ["medico"],
    colegiatura: "MV-MARCHA-BLANCA",
  },
];

let fallos = 0;
function assert(cond, msg, detalle) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle === undefined ? "" : detalle);
  if (!cond) fallos += 1;
}

async function crearClinica() {
  const emisor = (
    await pool.query(
      `SELECT tipo_identificacion, numero_identificacion, nombre, nombre_comercial,
              codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
              ubicacion_distrito, ubicacion_otras_senas, correo, telefono_numero
         FROM fact_emisores WHERE tenant_id = $1 LIMIT 1`,
      [MEDICAVET]
    )
  ).rows[0];
  // MEDICAVET NO TIENE EMISOR FISCAL, y eso es un dato, no un error.
  //
  // Medido en producción el 20/12: `fact_emisores` está VACÍA para las
  // tres clínicas, `tenants.numero_identificacion` es NULL para
  // Medicavet y no hay ningún perfil de facturación a nombre de VEL
  // ALFA. Es coherente --la facturación electrónica está apagada y se
  // trabaja al final-- pero significa que **la cédula jurídica de VEL
  // ALFA S.A. no existe en el sistema**.
  //
  // El prompt pide que el tiquete la muestre. No se inventa un número
  // de cédula: la clínica se crea igual, el tiquete sale con el nombre,
  // y queda dicho en el informe que falta ese dato.
  if (!emisor) {
    console.log(
      "AVISO: Medicavet no tiene emisor fiscal. La clínica se crea SIN emisor y el " +
        "tiquete va a salir sin la cédula jurídica de VEL ALFA. Hace falta que Miguel " +
        "la dé para cargarla."
    );
  } else {
    console.log(
      `Emisor de Medicavet: ${emisor.nombre} ` +
        `(${emisor.tipo_identificacion}-${emisor.numero_identificacion})`
    );
  }

  const c = await pool.connect();
  let tenantId = "";
  try {
    await c.query("BEGIN");

    const vieja = await c.query(`SELECT id FROM tenants WHERE slug = $1`, [SLUG]);
    if (vieja.rows.length) {
      if (vieja.rows[0].id === MEDICAVET) throw new Error("El slug apunta a Medicavet. Abortado.");
      await c.query(`DELETE FROM tenants WHERE id = $1`, [vieja.rows[0].id]);
      console.log(`Clínica anterior borrada: ${vieja.rows[0].id}`);
    }

    tenantId = (
      await c.query(
        `INSERT INTO tenants (nombre, slug, estado_suscripcion, email, pais_codigo,
                              zona_horaria, es_demostracion, telefono, ciudad)
         VALUES ($1,$2,'activa',$3,'CR','America/Costa_Rica',true,$4,'San José')
         RETURNING id`,
        [NOMBRE, SLUG, "marcha-blanca@vetlineai.com", emisor ? emisor.telefono_numero : null]
      )
    ).rows[0].id;
    console.log(`Clínica creada: ${tenantId}`);

    const bloqueo = await c.query(`SELECT es_demostracion FROM tenants WHERE id = $1`, [tenantId]);
    if (bloqueo.rows[0] && bloqueo.rows[0].es_demostracion !== true) {
      throw new Error("La clínica NO quedó marcada como interna. No se copia nadie. Abortado.");
    }
    console.log("Bloqueo de envíos comprobado ANTES de copiar: es_demostracion = true");

    for (const [modulo, estado] of [
      ["ventas", "habilitado"],
      ["inventario", "habilitado"],
      ["expediente", "habilitado"],
      ["facturacion", "deshabilitado"],
      ["crm", "deshabilitado"],
      ["app_cliente", "deshabilitado"],
    ]) {
      await c.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en, deshabilitado_en)
         VALUES ($1,$2,$3::text,
                 CASE WHEN $3::text = 'habilitado' THEN now() END,
                 CASE WHEN $3::text = 'deshabilitado' THEN now() END)
         ON CONFLICT (tenant_id, modulo) DO UPDATE SET estado = EXCLUDED.estado`,
        [tenantId, modulo, estado]
      );
    }

    // EL EMISOR, SOLO SI HAY DE DÓNDE COPIARLO.
    if (emisor) {

    await c.query(
        `INSERT INTO fact_emisores (tenant_id, tipo_identificacion, numero_identificacion, nombre,
                                    nombre_comercial, codigo_actividad_economica,
                                    ubicacion_provincia, ubicacion_canton, ubicacion_distrito,
                                    ubicacion_otras_senas, correo, telefono_numero,
                                    proveedor_sistemas, ambiente_activo, sucursal, terminal)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$3,'pruebas','001','00001')`,
        [
          tenantId,
          emisor.tipo_identificacion,
          emisor.numero_identificacion,
          emisor.nombre,
          `${emisor.nombre_comercial || "Medicavet"} (pruebas)`,
          emisor.codigo_actividad_economica,
          emisor.ubicacion_provincia,
          emisor.ubicacion_canton,
          emisor.ubicacion_distrito,
          emisor.ubicacion_otras_senas,
          "marcha-blanca@vetlineai.com",
          emisor.telefono_numero,
        ]
      );
    }

    const bodegaId = (
      await c.query(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'PRIN','Bodega principal',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, terminal, sucursal, imprime_tiquete)
       VALUES ($1,'Caja de recepción',$2,'00001','001',true)`,
      [tenantId, bodegaId]
    );

    await c.query(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, principio_activo, concentracion,
                                  categoria, linea_negocio, codigo_cabys, codigo_tarifa_iva,
                                  unidad_base, requiere_receta, requiere_refrigeracion, activo)
       SELECT $1, p.codigo, p.nombre, p.principio_activo, p.concentracion,
              p.categoria, p.linea_negocio, p.codigo_cabys, p.codigo_tarifa_iva,
              p.unidad_base, p.requiere_receta, p.requiere_refrigeracion, true
         FROM inv_productos p
        WHERE p.tenant_id = $2 AND p.activo`,
      [tenantId, MEDICAVET]
    );

    await c.query(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, codigo_barras,
                                       nombre, factor, unidad_medida, precio_venta,
                                       para_compra, para_venta, para_consumo, activo)
       SELECT $1, nuevo.id, pr.codigo_interno, pr.codigo_barras, pr.nombre, pr.factor,
              pr.unidad_medida, pr.precio_venta, pr.para_compra, pr.para_venta,
              pr.para_consumo, true
         FROM inv_presentaciones pr
         JOIN inv_productos viejo ON viejo.id = pr.producto_id
         JOIN inv_productos nuevo ON nuevo.tenant_id = $1 AND nuevo.codigo = viejo.codigo
        WHERE pr.tenant_id = $2 AND pr.activo AND viejo.activo`,
      [tenantId, MEDICAVET]
    );

    await c.query(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, especialidad,
                                  codigo_cabys, codigo_tarifa_iva, precio, duracion_min,
                                  descripcion, unidad_medida, es_servicio_medico, activo)
       SELECT $1, s.codigo, s.nombre, s.linea_negocio, s.especialidad, s.codigo_cabys,
              s.codigo_tarifa_iva, s.precio, s.duracion_min, s.descripcion, s.unidad_medida,
              s.es_servicio_medico, true
         FROM inv_servicios s
        WHERE s.tenant_id = $2 AND s.activo AND s.reemplazado_por_id IS NULL`,
      [tenantId, MEDICAVET]
    );

    await c.query(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                              costo_unitario, cantidad)
       SELECT $1, nuevo.id, $3, 'MB-2026', '2029-12-31', 0,
              GREATEST($4::numeric,
                COALESCE((
                  SELECT sum(g.cantidad) FROM vta_cargos g
                    JOIN inv_presentaciones pv ON pv.id = g.presentacion_id
                   WHERE g.tenant_id = $2 AND pv.producto_id = viejo.id
                     AND g.anulado_en IS NULL
                     AND g.creado_en > now() - interval '90 days'
                ), 0) + $4::numeric)
         FROM inv_productos nuevo
         JOIN inv_productos viejo ON viejo.tenant_id = $2 AND viejo.codigo = nuevo.codigo
        WHERE nuevo.tenant_id = $1`,
      [tenantId, MEDICAVET, bodegaId, STOCK_MINIMO]
    );

    await c.query(
      `INSERT INTO propietarios (tenant_id, nombre, telefono, email, direccion,
                                 tipo_identificacion_id, numero_identificacion,
                                 origen_sistema, origen_id, activo)
       SELECT $1, p.nombre, p.telefono, p.email, p.direccion,
              p.tipo_identificacion_id, p.numero_identificacion,
              'marcha_blanca', p.id::text, true
         FROM propietarios p
        WHERE p.tenant_id = $2 AND p.activo AND p.unificado_hacia_id IS NULL`,
      [tenantId, MEDICAVET]
    );
    await c.query(
      `INSERT INTO propietarios (tenant_id, nombre, origen_sistema, activo)
       VALUES ($1,'Cliente contado','marcha_blanca',true)`,
      [tenantId]
    );

    await c.query(
      `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza, sexo,
                              fecha_nacimiento, numero_expediente, estado)
       SELECT $1, np.id, pa.nombre, pa.especie, pa.raza, pa.sexo, pa.fecha_nacimiento,
              pa.numero_expediente, 'activo'
         FROM pacientes pa
         JOIN propietarios vp ON vp.id = pa.propietario_id
         JOIN propietarios np ON np.tenant_id = $1 AND np.origen_id = vp.id::text
        WHERE pa.tenant_id = $2 AND pa.estado = 'activo' AND pa.unificado_hacia_id IS NULL`,
      [tenantId, MEDICAVET]
    );

    const paq = await c.query(
      `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, version, vigente, nombre,
                                           descripcion, categoria, precio, descuento_pct,
                                           vigencia_dias, codigo_cabys, codigo_tarifa_iva,
                                           linea_negocio, activa)
       SELECT $1, pl.codigo, pl.version, pl.vigente, pl.nombre, pl.descripcion, pl.categoria,
              pl.precio, pl.descuento_pct, pl.vigencia_dias, pl.codigo_cabys,
              pl.codigo_tarifa_iva, pl.linea_negocio, true
         FROM fid_paquete_plantillas pl
        WHERE pl.tenant_id = $2 AND pl.activa`,
      [tenantId, MEDICAVET]
    );
    if ((paq.rowCount || 0) === 0) {
      console.log("Medicavet no tiene paquetes: se crean dos de ejemplo marcados [prueba].");
      for (const [codigo, nombre, precio, etiqueta, cantidad, valor] of [
        ["MB-VAC-CACHORRO", "Plan de vacunación de cachorro [prueba]", 45000, "Dosis de vacuna", 3, 15000],
        ["MB-GROOM-6", "Seis baños con descuento [prueba]", 60000, "Baño completo", 6, 10000],
      ]) {
        const id = (
          await c.query(
            `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, nombre, precio, vigente,
                                                 vigencia_dias, linea_negocio, activa)
             VALUES ($1,$2,$3,$4,true,365,'consulta',true) RETURNING id`,
            [tenantId, codigo, nombre, precio]
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO fid_paquete_componentes (tenant_id, plantilla_id, orden, etiqueta,
                                                cantidad, valor_referencia)
           VALUES ($1,$2,1,$3,$4,$5)`,
          [tenantId, id, etiqueta, cantidad, valor]
        );
      }
    }

    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  return tenantId;
}

async function contar(tenantId) {
  return conAlcanceTenant(tenantId, async (db) => {
    const n = async (sql) => Number((await db.query(sql, [tenantId])).rows[0].n);
    return {
      productos: await n(`SELECT count(*)::text AS n FROM inv_productos WHERE tenant_id = $1`),
      presentaciones: await n(
        `SELECT count(*)::text AS n FROM inv_presentaciones WHERE tenant_id = $1`
      ),
      servicios: await n(`SELECT count(*)::text AS n FROM inv_servicios WHERE tenant_id = $1`),
      clientes: await n(`SELECT count(*)::text AS n FROM propietarios WHERE tenant_id = $1`),
      mascotas: await n(`SELECT count(*)::text AS n FROM pacientes WHERE tenant_id = $1`),
      paquetes: await n(
        `SELECT count(*)::text AS n FROM fid_paquete_plantillas WHERE tenant_id = $1`
      ),
      unidades: await n(
        `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes WHERE tenant_id = $1`
      ),
      atenciones: await n(`SELECT count(*)::text AS n FROM atenciones WHERE tenant_id = $1`),
      preventivos: await n(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`
      ),
      ventas: await n(`SELECT count(*)::text AS n FROM vta_cuentas WHERE tenant_id = $1`),
    };
  });
}

async function crearUsuarios(tenantId) {
  const clave = process.env.CLAVE_MARCHA_BLANCA;
  if (!clave) throw new Error("Falta CLAVE_MARCHA_BLANCA en el entorno.");
  const invitadoPor =
    (
      await pool.query(
        `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
        [tenantId]
      )
    ).rows[0]?.id ?? null;

  for (const u of USUARIOS) {
    const ya = await pool.query(`SELECT id FROM personas WHERE tenant_id = $1 AND email = $2`, [
      tenantId,
      u.correo,
    ]);
    if (ya.rows.length) {
      console.log(`YA EXISTE  ${u.correo} — no se toca.`);
      continue;
    }
    const inv = await crearInvitacion(pool, tenantId, NOMBRE, invitadoPor, u.correo, u.nombre, u.roles);
    if (!inv.ok) throw new Error(`no se pudo invitar a ${u.correo}: ${inv.motivo}`);
    const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: u.nombre, colegiatura: u.colegiatura, password: clave }),
    });
    const cuerpo = await alta.json();
    if (!cuerpo.access_token) throw new Error(`${u.correo} sin token: ${JSON.stringify(cuerpo)}`);
    console.log(`CREADO     ${u.correo} (${u.roles.join(", ")})`);
  }
}

async function verificar(tenantId) {
  console.log("\n=== EL BLOQUEO DE ENVÍOS, FORZADO ===");
  for (const tipo of ["recordatorio_cita", "campana", "desparasitacion_proxima"]) {
    const v = await veredictoDeDemostracion(pool, tenantId, tipo, "cliente.real@gmail.com");
    assert(v.bloquear === true, `correo "${tipo}" a una dirección real: bloqueado`);
  }
  const plataforma = await veredictoDeDemostracion(pool, null, "alta", "soporte@vetlineai.com");
  assert(plataforma.bloquear === false, "un correo de la plataforma sigue saliendo");

  const cliente = (
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `SELECT id FROM propietarios WHERE tenant_id = $1 AND telefono IS NOT NULL LIMIT 1`,
        [tenantId]
      )
    )
  ).rows[0];
  if (!cliente) {
    assert(false, "hay un cliente con teléfono para probar el freno del canal de mensajes");
  } else {
    const v = await conAlcanceTenant(tenantId, (db) =>
      puedeEnviar(db, {
        tenantId,
        propietarioId: cliente.id,
        finalidad: "promociones",
        tipo: "campana",
        automatico: true,
      })
    );
    assert(v.puede === false, "la campaña por WhatsApp no sale");
    assert(v.motivo === "clinica_interna", "y el motivo es clinica_interna", v.motivo);
  }

  const aClientes = await conAlcanceTenant(tenantId, (db) =>
    db.query(
      `SELECT count(*)::text AS n FROM correos_enviados ce
        WHERE ce.tenant_id = $1
          AND lower(ce.destinatario) IN (
            SELECT lower(p.email) FROM propietarios p
             WHERE p.tenant_id = $1 AND p.email IS NOT NULL)`,
      [tenantId]
    )
  );
  assert(aClientes.rows[0].n === "0", "ni un correo salió a la dirección de un cliente");
}

async function main() {
  const tenantId = await crearClinica();
  const c = await contar(tenantId);
  console.log("\n--- LO QUE QUEDÓ ---");
  console.table([c]);
  assert(c.atenciones === 0, "ninguna atención copiada");
  assert(c.preventivos === 0, "ningún preventivo copiado");
  assert(c.ventas === 0, "ninguna venta copiada");

  await verificar(tenantId);
  console.log("\n=== USUARIOS ===");
  await crearUsuarios(tenantId);

  console.log(`\nTENANT=${tenantId}`);
  console.log(fallos === 0 ? "TODO BIEN" : `HAY ${fallos} FALLO(S)`);
  await pool.end();
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
