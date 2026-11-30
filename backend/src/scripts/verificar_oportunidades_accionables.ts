/**
 * LAS OPORTUNIDADES SE PUEDEN TRABAJAR — revisión de la tarde del
 * 2026-11-30, §3.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_oportunidades_accionables.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * LO QUE PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * 1. EL VALOR SALE DEL PRECIO DE VERDAD. El defecto de fondo: el CRM
 *    tenía su propia definición de «precio vigente» que miraba SOLO las
 *    listas de precio, y el punto único (`inventario/precios.ts`) usa
 *    la lista si aplica y EL PRECIO BASE si no. En una clínica sin
 *    listas —la mayoría— el CRM devolvía NULL para todo y TODAS las
 *    oportunidades valían cero. La aserción central crea un producto con
 *    precio base y NINGUNA lista, y exige que la oportunidad valga ese
 *    precio.
 *
 * 2. «SIN ESTIMAR» NO ES CERO. Un producto sin precio deja la
 *    oportunidad en `null`, el total no la cuenta, y el resumen dice
 *    cuántas quedaron así.
 *
 * 3. CADA RESULTADO DE LLAMADA DEJA LA OPORTUNIDAD DONDE DEBE. Son
 *    cinco, y tres de ellos NO la cierran: es la diferencia entre un CRM
 *    que se puede trabajar y uno que borra la lista.
 *
 * 4. LAS ACCIONES EN BLOQUE no tocan lo cerrado y lo DICEN.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { detectar, listarOportunidades, resumen } from "../crm/oportunidades";
import { oportunidadesSinEstimar, servicioDeControl } from "../crm/valorOportunidad";
import {
  asignarVarias,
  descartarVarias,
  llamadasDe,
  registrarLlamada,
  segmentoDesdeOportunidades,
} from "../crm/accionesOportunidad";
import { evaluar } from "../crm/segmentos";

const PREFIJO = "probe-oport";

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
  exigirEntornoDeDesarrollo("verificar_oportunidades_accionables");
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
    const persona = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica,
                               es_medico, estado)
         VALUES ($1,'Recepción',$2,'x',true,false,'activo') RETURNING id`,
        [tenantId, `${PREFIJO}-recepcion@probe.test`]
      )
    ).rows[0].id;
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Doctora',$2,'x',true,'VET-OP','activo') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;

    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Cliente con preventivo','88881111',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-cliente@probe.test`]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Rocco','Canino',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;

    // =================================================================
    // EL PRODUCTO CON PRECIO BASE Y SIN NINGUNA LISTA DE PRECIO.
    //
    // Es la clínica típica, y es exactamente el caso donde el fragmento
    // SQL viejo del CRM devolvía NULL.
    // =================================================================
    const producto = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                    codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'VAC-1','Vacuna triple','farmacia','dosis','3564012000000','08')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, precio_venta, para_venta)
       VALUES ($1,$2,'D1','Dosis',1,'Unid',12500,true)`,
      [tenantId, producto]
    );

    // El preventivo vencido, que genera la oportunidad.
    await pool.query(
      `INSERT INTO cuidados_preventivos (tenant_id, paciente_id, tipo, vacuna, producto_id,
                                         fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
       VALUES ($1,$2,'vacunacion','Triple felina',$3,
               CURRENT_DATE - interval '12 months', CURRENT_DATE - interval '10 days', $4)`,
      [tenantId, paciente, producto, medico]
    );

    // Un segundo cliente con un preventivo EN TEXTO LIBRE, sin producto:
    // es el que tiene que quedar «sin estimar».
    const cliente2 = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente sin precio','88882222') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente2 = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nube','Felino',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente2]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO cuidados_preventivos (tenant_id, paciente_id, tipo, vacuna, producto_id,
                                         fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
       VALUES ($1,$2,'vacunacion','Rabia (cargada a mano)',NULL,
               CURRENT_DATE - interval '12 months', CURRENT_DATE - interval '5 days', $3)`,
      [tenantId, paciente2, medico]
    );

    // =================================================================
    console.log("\n=== 1. EL VALOR SALE DEL PRECIO BASE, sin lista de precio ===");
    const det = await conAlcanceTenant(tenantId, (db) => detectar(db, tenantId));
    assert(det.detectadas >= 2, "se detectaron las dos oportunidades", det);

    const lista = await conAlcanceTenant(tenantId, (db) =>
      listarOportunidades(db, tenantId, { limite: 50 })
    );
    const conPrecio = lista.find((o) => o.propietarioId === cliente);
    assert(
      conPrecio?.valorEstimado === 12500,
      "LA OPORTUNIDAD VALE EL PRECIO BASE DEL PRODUCTO (12 500), no cero: es el defecto de fondo",
      { valor: conPrecio?.valorEstimado, origen: conPrecio?.valorOrigen }
    );
    assert(
      conPrecio?.valorOrigen === "precio_base",
      "y dice de dónde salió el número, para poder discutirlo",
      conPrecio?.valorOrigen
    );

    // =================================================================
    console.log("\n=== 2. «Sin estimar» es NULL, y se cuenta ===");
    const sinPrecio = lista.find((o) => o.propietarioId === cliente2);
    assert(
      sinPrecio?.valorEstimado === null,
      "el preventivo sin producto del catálogo queda en NULL, no en cero",
      sinPrecio?.valorEstimado
    );
    const res = await conAlcanceTenant(tenantId, (db) => resumen(db, tenantId));
    assert(
      res.valorAbierto === 12500 && res.sinEstimar === 1,
      "el total suma SOLO lo que sabe, y dice cuántas no sabe",
      { valorAbierto: res.valorAbierto, sinEstimar: res.sinEstimar, abiertas: res.abiertas }
    );
    assert(
      res.lectura.includes("no se pueden valorar") && res.lectura.includes("Calidad de datos"),
      "y la frase de arriba lo explica, con dónde arreglarlo",
      res.lectura
    );
    const faltan = await conAlcanceTenant(tenantId, (db) =>
      oportunidadesSinEstimar(db, tenantId)
    );
    assert(
      faltan.length === 1 && faltan[0].cuantas === 1 && faltan[0].falta.includes("texto libre"),
      "Calidad de datos recibe el qué y el por qué, agrupado por tipo",
      faltan
    );

    // =================================================================
    console.log("\n=== 3. El servicio de control, sin configurar nada ===");
    const servicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio,
                                    codigo_cabys, codigo_tarifa_iva, activo)
         VALUES ($1,'CONS-1','Consulta general','consulta',18000,'8511100000000','08',true)
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const elegido = await conAlcanceTenant(tenantId, (db) => servicioDeControl(db, tenantId));
    assert(
      elegido?.id === servicio,
      "con un solo servicio de consulta, ese es el que vale para un control",
      elegido?.nombre
    );

    // =================================================================
    console.log("\n=== 4. Los cinco resultados de una llamada ===");
    const opId = conPrecio!.id;

    const noContesta = await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: opId,
        resultado: "no_contesta",
        personaId: persona,
      })
    );
    assert(
      noContesta.estado === "detectada",
      "«no contesta» NO cierra la oportunidad: queda el intento y sigue abierta",
      noContesta
    );
    await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: opId,
        resultado: "no_contesta",
        personaId: persona,
      })
    );
    const dosIntentos = await conAlcanceTenant(tenantId, (db) => llamadasDe(db, opId));
    assert(
      dosIntentos.length === 2,
      "y los intentos SE ACUMULAN: «ya lo llamé dos veces» es lo que evita la tercera",
      dosIntentos.length
    );

    const equivocado = await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: opId,
        resultado: "numero_equivocado",
        personaId: persona,
      })
    );
    assert(
      equivocado.estado === "detectada" && equivocado.lectura.includes("teléfono"),
      "«número equivocado» tampoco la cierra: el dato malo es el teléfono, no el trabajo",
      equivocado
    );

    const contesto = await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: opId,
        resultado: "contesto",
        nota: "Vuelve el lunes",
        personaId: persona,
      })
    );
    assert(
      contesto.estado === "contactada",
      "«contestó» la deja contactada, y abierta: hablar no es cerrar",
      contesto
    );

    const op2Id = sinPrecio!.id;
    const noLeInteresa = await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: op2Id,
        resultado: "no_le_interesa",
        nota: "Se cambió de veterinaria",
        personaId: persona,
      })
    );
    assert(
      noLeInteresa.estado === "descartada",
      "«no le interesa» SÍ la descarta: un no del cliente se respeta",
      noLeInteresa
    );
    const motivo = await pool.query<{ motivo_descarte: string }>(
      `SELECT motivo_descarte FROM crm_oportunidades WHERE id = $1`,
      [op2Id]
    );
    assert(
      motivo.rows[0].motivo_descarte.includes("Se cambió de veterinaria"),
      "y la nota queda en el motivo, no se pierde",
      motivo.rows[0].motivo_descarte
    );
    await conAlcanceTenant(tenantId, (db) =>
      registrarLlamada(db, tenantId, {
        oportunidadId: op2Id,
        resultado: "contesto",
        personaId: persona,
      })
    )
      .then(() => assert(false, "una oportunidad descartada NO acepta llamadas nuevas"))
      .catch((err) =>
        assert(
          (err as Error).message.includes("descartada"),
          "una oportunidad descartada NO acepta llamadas nuevas",
          (err as Error).message
        )
      );

    // =================================================================
    console.log("\n=== 5. Las acciones en bloque ===");
    // Se vuelve a detectar para tener varias abiertas.
    await conAlcanceTenant(tenantId, (db) => detectar(db, tenantId));
    const abiertas = await conAlcanceTenant(tenantId, (db) =>
      listarOportunidades(db, tenantId, { estados: ["detectada", "contactada"], limite: 50 })
    );
    const ids = abiertas.map((o) => o.id);
    const cerrada = op2Id;

    const asignadas = await conAlcanceTenant(tenantId, (db) =>
      asignarVarias(db, tenantId, [...ids, cerrada], persona)
    );
    assert(
      asignadas.tocadas === ids.length && asignadas.salteadas === 1,
      "asignar en bloque NO toca las cerradas",
      asignadas
    );
    assert(
      asignadas.avisos.length === 1 && asignadas.avisos[0].includes("cerradas"),
      "y LO DICE: una acción que toca 2 de 3 sin avisar deja a alguien creyendo que tocó 3",
      asignadas.avisos
    );

    const seg = await conAlcanceTenant(tenantId, (db) =>
      segmentoDesdeOportunidades(db, tenantId, ids, {
        nombre: "Los de la bandeja",
        personaId: persona,
      })
    );
    assert(seg.clientes >= 1, "los clientes quedan como segmento", seg);
    const guardado = await pool.query<{ nombre: string; reglas: { todas: unknown[] } }>(
      `SELECT nombre, reglas FROM crm_segmentos WHERE id = $1`,
      [seg.segmentoId]
    );
    assert(
      /\(\d{4}-\d{2}-\d{2}\)$/.test(guardado.rows[0].nombre),
      "EL NOMBRE LLEVA LA FECHA: es una foto, no una regla que se recalcula",
      guardado.rows[0].nombre
    );
    const evaluado = await conAlcanceTenant(tenantId, (db) =>
      evaluar(db, tenantId, guardado.rows[0].reglas as never)
    );
    assert(
      evaluado.total === seg.clientes,
      "y el segmento evaluado devuelve exactamente esos clientes",
      { evaluado: evaluado.total, esperado: seg.clientes }
    );

    const descartadas = await conAlcanceTenant(tenantId, (db) =>
      descartarVarias(db, tenantId, ids, "Prueba en bloque", persona)
    );
    assert(
      descartadas.tocadas === ids.length,
      "descartar en bloque cierra todas las abiertas",
      descartadas
    );
    await conAlcanceTenant(tenantId, (db) =>
      descartarVarias(db, tenantId, ids, "", persona)
    )
      .then(() => assert(false, "descartar en bloque SIN motivo se rechaza"))
      .catch((err) =>
        assert(
          (err as Error).message.includes("motivo"),
          "descartar en bloque SIN motivo se rechaza",
          (err as Error).message
        )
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
