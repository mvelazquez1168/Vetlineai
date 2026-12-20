// LA CLÍNICA DE MARCHA BLANCA «Medicavet Pruebas» — 20 de diciembre de
// 2026, fase 1 (caja sin facturación).
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/crear_clinica_marcha_blanca.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// PARA QUÉ
// ---------------------------------------------------------------------
//
// Que Fiorela practique el cobro en la caja de Vetline con el catálogo y
// los clientes reales de Medicavet, sin tocar Medicavet y sin que salga
// un solo mensaje a un cliente de verdad.
//
// ---------------------------------------------------------------------
// LAS TRES REGLAS QUE EL GUION SE IMPONE
// ---------------------------------------------------------------------
//
//   1. **De Medicavet solo se LEE.** Ni un UPDATE, ni un INSERT, ni un
//      DELETE sobre su tenant. Lo único que se escribe es la clínica
//      nueva.
//   2. **Primero el bloqueo, después los clientes.** La clínica nace con
//      `es_demostracion = true` --que es lo que frena correo, push y
//      mensajes-- y el guion lo COMPRUEBA antes de copiar el primer
//      propietario. Si no está puesto, aborta.
//   3. **Nada del expediente.** No se copia una atención, una vacuna,
//      una receta, un estudio ni un preventivo. Tampoco ventas, cuentas,
//      envíos ni recordatorios. Las mascotas van con lo que hace falta
//      para venderles algo: nombre, especie, raza y nacimiento.
//
// Es RE-CORRIBLE: si la clínica ya existe, se borra y se vuelve a crear,
// de modo que el estado final no depende de cuántas veces se corrió.
// Como se borra por `slug`, no puede llevarse por delante otra clínica.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";

// EL ORIGEN ES MEDICAVET, y se puede apuntar a otra clinica SOLO para
// probar el guion en local, donde Medicavet no existe. En produccion se
// corre sin la variable.
const MEDICAVET = process.env.ORIGEN_TENANT ?? "0a1815b7-9b00-47f3-89b9-e8dc5e649f85";
const SLUG = "medicavet-pruebas";
const NOMBRE = "Medicavet Pruebas";

/** Cuánto stock se le pone a cada producto. */
const STOCK_MINIMO = 1000;

function log(...x: unknown[]) {
  console.log(...x);
}

async function main() {
  const resumen: Record<string, number> = {};

  // -------------------------------------------------------------------
  // 0. LA CÉDULA DEL EMISOR, LEÍDA DE MEDICAVET
  // -------------------------------------------------------------------
  //
  // El tiquete tiene que salir con la cédula jurídica de VEL ALFA S.A.,
  // que es la misma de Medicavet: se LEE de su emisor en vez de
  // escribirse acá. Un número de cédula copiado a mano en un script es
  // un número que algún día no coincide con el real.
  const emisorMedicavet = (
    await pool.query<{
      tipo_identificacion: string;
      numero_identificacion: string;
      nombre: string;
      nombre_comercial: string | null;
      codigo_actividad_economica: string;
      ubicacion_provincia: string;
      ubicacion_canton: string;
      ubicacion_distrito: string;
      ubicacion_otras_senas: string;
      correo: string;
      telefono_numero: string | null;
    }>(
      `SELECT tipo_identificacion, numero_identificacion, nombre, nombre_comercial,
              codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
              ubicacion_distrito, ubicacion_otras_senas, correo, telefono_numero
         FROM fact_emisores WHERE tenant_id = $1 LIMIT 1`,
      [MEDICAVET]
    )
  ).rows[0];
  if (!emisorMedicavet) {
    throw new Error("Medicavet no tiene emisor fiscal: no se puede copiar la cédula de VEL ALFA.");
  }
  log(
    `Emisor leído de Medicavet: ${emisorMedicavet.nombre} ` +
      `(${emisorMedicavet.tipo_identificacion}-${emisorMedicavet.numero_identificacion})`
  );

  // -------------------------------------------------------------------
  // 1. LA CLÍNICA, EN UNA TRANSACCIÓN
  // -------------------------------------------------------------------
  const cliente = await pool.connect();
  let tenantId = "";
  try {
    await cliente.query("BEGIN");

    // RE-CORRIBLE: se borra por slug, nunca por nombre parecido.
    const vieja = await cliente.query<{ id: string }>(
      `SELECT id FROM tenants WHERE slug = $1`,
      [SLUG]
    );
    if (vieja.rows.length) {
      if (vieja.rows[0].id === MEDICAVET) {
        throw new Error("El slug de la marcha blanca apunta a Medicavet. Abortado.");
      }
      await cliente.query(`DELETE FROM tenants WHERE id = $1`, [vieja.rows[0].id]);
      log(`Clínica anterior borrada: ${vieja.rows[0].id}`);
    }

    tenantId = (
      await cliente.query<{ id: string }>(
        `INSERT INTO tenants (nombre, slug, estado_suscripcion, email, pais_codigo,
                              zona_horaria, es_demostracion, telefono, ciudad)
         VALUES ($1,$2,'activa',$3,'CR','America/Costa_Rica',true,$4,'San José')
         RETURNING id`,
        [NOMBRE, SLUG, "marcha-blanca@vetlineai.com", emisorMedicavet.telefono_numero]
      )
    ).rows[0].id;
    log(`Clínica creada: ${tenantId}`);

    // -----------------------------------------------------------------
    // 2. EL BLOQUEO DE ENVÍOS, COMPROBADO ANTES DE COPIAR UN CLIENTE
    // -----------------------------------------------------------------
    //
    // No alcanza con haberlo escrito en el INSERT: se vuelve a LEER. Si
    // por lo que sea no quedó puesto, se aborta la transacción entera y
    // no se copia ni un teléfono.
    const bloqueo = await cliente.query<{ es_demostracion: boolean }>(
      `SELECT es_demostracion FROM tenants WHERE id = $1`,
      [tenantId]
    );
    if (bloqueo.rows[0]?.es_demostracion !== true) {
      throw new Error(
        "La clínica NO quedó marcada como interna. No se copia ningún cliente. Abortado."
      );
    }
    log("Bloqueo de envíos comprobado: es_demostracion = true");

    // -----------------------------------------------------------------
    // 3. MÓDULOS
    // -----------------------------------------------------------------
    //
    // Inventario y Ventas encendidos. EXPEDIENTE TAMBIÉN, y el prompt lo
    // contempla (3b): `agregarCargo` carga desde la atención y varias
    // pantallas de caja lo consultan; apagarlo deja la caja a medias. En
    // la marcha blanca no se registran atenciones: los permisos del
    // usuario de recepción no incluyen crearlas.
    //
    // Facturación, CRM y App del cliente APAGADOS.
    for (const [modulo, estado] of [
      ["ventas", "habilitado"],
      ["inventario", "habilitado"],
      ["expediente", "habilitado"],
      ["facturacion", "deshabilitado"],
      ["crm", "deshabilitado"],
      ["app_cliente", "deshabilitado"],
    ]) {
      await cliente.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en, deshabilitado_en)
         VALUES ($1,$2,$3::text,
                 CASE WHEN $3::text = 'habilitado' THEN now() END,
                 CASE WHEN $3::text = 'deshabilitado' THEN now() END)
         ON CONFLICT (tenant_id, modulo) DO UPDATE SET estado = EXCLUDED.estado`,
        [tenantId, modulo, estado]
      );
    }
    log("Módulos: ventas, inventario y expediente encendidos; facturación, CRM y app apagados.");

    // -----------------------------------------------------------------
    // 4. EL EMISOR, PARA QUE EL TIQUETE LLEVE LA CÉDULA DE VEL ALFA
    // -----------------------------------------------------------------
    //
    // Sin credenciales y sin el módulo encendido: el emisor es lo que el
    // tiquete imprime en la cabecera, no una habilitación para facturar.
    await cliente.query(
      `INSERT INTO fact_emisores (tenant_id, tipo_identificacion, numero_identificacion, nombre,
                                  nombre_comercial, codigo_actividad_economica,
                                  ubicacion_provincia, ubicacion_canton, ubicacion_distrito,
                                  ubicacion_otras_senas, correo, telefono_numero,
                                  proveedor_sistemas, ambiente_activo, sucursal, terminal)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$3,'pruebas','001','00001')`,
      [
        tenantId,
        emisorMedicavet.tipo_identificacion,
        emisorMedicavet.numero_identificacion,
        emisorMedicavet.nombre,
        `${emisorMedicavet.nombre_comercial ?? "Medicavet"} (pruebas)`,
        emisorMedicavet.codigo_actividad_economica,
        emisorMedicavet.ubicacion_provincia,
        emisorMedicavet.ubicacion_canton,
        emisorMedicavet.ubicacion_distrito,
        emisorMedicavet.ubicacion_otras_senas,
        "marcha-blanca@vetlineai.com",
        emisorMedicavet.telefono_numero,
      ]
    );

    // -----------------------------------------------------------------
    // 5. BODEGA Y CAJA
    // -----------------------------------------------------------------
    const bodegaId = (
      await cliente.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'PRIN','Bodega principal',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await cliente.query(
      `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, terminal, sucursal, imprime_tiquete)
       VALUES ($1,'Caja de recepción',$2,'00001','001',true)`,
      [tenantId, bodegaId]
    );

    // -----------------------------------------------------------------
    // 6. EL CATÁLOGO: productos con su presentación, y servicios
    // -----------------------------------------------------------------
    //
    // `INSERT ... SELECT` desde Medicavet: una sola sentencia por tabla,
    // sin traer nada al proceso. Los ids NO se conservan --son nuevos--
    // y el vínculo producto→presentación se rehace por `codigo`.
    const prod = await cliente.query(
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
    resumen.productos = prod.rowCount ?? 0;

    const pres = await cliente.query(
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
    resumen.presentaciones = pres.rowCount ?? 0;

    const serv = await cliente.query(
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
    resumen.servicios = serv.rowCount ?? 0;

    // -----------------------------------------------------------------
    // 7. EXISTENCIAS: 1000, o lo vendido en 90 días + 1000
    // -----------------------------------------------------------------
    const lotes = await cliente.query(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                              costo_unitario, cantidad)
       SELECT $1, nuevo.id, $3, 'MB-2026', '2029-12-31',
              0,
              GREATEST(
                $4::numeric,
                COALESCE((
                  SELECT sum(g.cantidad)
                    FROM vta_cargos g
                    JOIN inv_presentaciones pv ON pv.id = g.presentacion_id
                   WHERE g.tenant_id = $2 AND pv.producto_id = viejo.id
                     AND g.anulado_en IS NULL
                     AND g.creado_en > now() - interval '90 days'
                ), 0) + $4::numeric
              )
         FROM inv_productos nuevo
         JOIN inv_productos viejo ON viejo.tenant_id = $2 AND viejo.codigo = nuevo.codigo
        WHERE nuevo.tenant_id = $1`,
      [tenantId, MEDICAVET, bodegaId, STOCK_MINIMO]
    );
    resumen.lotes = lotes.rowCount ?? 0;

    // -----------------------------------------------------------------
    // 8. CLIENTES ACTIVOS, con sus datos de contacto y fiscales
    // -----------------------------------------------------------------
    //
    // Acá es donde el bloqueo de arriba deja de ser una formalidad: estos
    // son teléfonos y correos REALES.
    const props = await cliente.query(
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
    resumen.clientes = props.rowCount ?? 0;

    // «Cliente contado», para el mostrador.
    await cliente.query(
      `INSERT INTO propietarios (tenant_id, nombre, origen_sistema, activo)
       VALUES ($1,'Cliente contado','marcha_blanca',true)`,
      [tenantId]
    );

    // -----------------------------------------------------------------
    // 9. MASCOTAS ACTIVAS — nada clínico
    // -----------------------------------------------------------------
    //
    // Nombre, especie, raza y nacimiento. NO van: alergias, alerta de
    // manejo, microchip, peso, ni nada del expediente.
    const pacs = await cliente.query(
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
    resumen.mascotas = pacs.rowCount ?? 0;

    // -----------------------------------------------------------------
    // 10. PAQUETES
    // -----------------------------------------------------------------
    const paq = await cliente.query(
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
    resumen.paquetes = paq.rowCount ?? 0;

    if ((paq.rowCount ?? 0) === 0) {
      // NINGUNO DEFINIDO EN MEDICAVET: el prompt pide decirlo y crear dos
      // de ejemplo, marcados como prueba para que nadie los confunda con
      // un producto comercial de la clínica.
      log("Medicavet no tiene paquetes definidos: se crean dos de ejemplo marcados [prueba].");
      for (const [codigo, nombre, precio] of [
        ["MB-VAC-CACHORRO", "Plan de vacunación de cachorro [prueba]", 45000],
        ["MB-GROOM-6", "Seis baños con descuento [prueba]", 60000],
      ]) {
        const plantilla = (
          await cliente.query<{ id: string }>(
            `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, nombre, precio, vigente,
                                                 vigencia_dias, linea_negocio, activa)
             VALUES ($1,$2,$3,$4,true,365,'consulta',true) RETURNING id`,
            [tenantId, codigo, nombre, precio]
          )
        ).rows[0].id;
        await cliente.query(
          `INSERT INTO fid_paquete_componentes (tenant_id, plantilla_id, orden, etiqueta,
                                                cantidad, valor_referencia)
           VALUES ($1,$2,1,$3,$4,$5)`,
          [
            tenantId,
            plantilla,
            codigo === "MB-VAC-CACHORRO" ? "Dosis de vacuna" : "Baño completo",
            codigo === "MB-VAC-CACHORRO" ? 3 : 6,
            codigo === "MB-VAC-CACHORRO" ? 15000 : 10000,
          ]
        );
      }
      resumen.paquetes = 2;
    }

    await cliente.query("COMMIT");
  } catch (e) {
    await cliente.query("ROLLBACK");
    throw e;
  } finally {
    cliente.release();
  }

  // -------------------------------------------------------------------
  // 11. LO QUE QUEDÓ, CONTADO CONTRA LA BASE
  // -------------------------------------------------------------------
  //
  // No se informa lo que el script creyó escribir: se vuelve a contar.
  const contado = await conAlcanceTenant(tenantId, async (db) => {
    const uno = async (sql: string) =>
      Number((await db.query<{ n: string }>(sql, [tenantId])).rows[0].n);
    return {
      productos: await uno(`SELECT count(*)::text AS n FROM inv_productos WHERE tenant_id = $1`),
      presentaciones: await uno(
        `SELECT count(*)::text AS n FROM inv_presentaciones WHERE tenant_id = $1`
      ),
      servicios: await uno(`SELECT count(*)::text AS n FROM inv_servicios WHERE tenant_id = $1`),
      clientes: await uno(`SELECT count(*)::text AS n FROM propietarios WHERE tenant_id = $1`),
      mascotas: await uno(`SELECT count(*)::text AS n FROM pacientes WHERE tenant_id = $1`),
      paquetes: await uno(
        `SELECT count(*)::text AS n FROM fid_paquete_plantillas WHERE tenant_id = $1`
      ),
      unidadesEnStock: await uno(
        `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes WHERE tenant_id = $1`
      ),
      // NADA DEL EXPEDIENTE, contado y no supuesto.
      atenciones: await uno(`SELECT count(*)::text AS n FROM atenciones WHERE tenant_id = $1`),
      preventivos: await uno(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`
      ),
      ventas: await uno(`SELECT count(*)::text AS n FROM vta_cuentas WHERE tenant_id = $1`),
    };
  });

  log("\n--- LO QUE QUEDÓ EN LA CLÍNICA NUEVA ---");
  console.table([contado]);
  if (contado.atenciones > 0 || contado.preventivos > 0 || contado.ventas > 0) {
    throw new Error("Se coló algo del expediente o de ventas. Revisar antes de seguir.");
  }
  log(`\nTENANT=${tenantId}`);
  await pool.end();
}

void main();
