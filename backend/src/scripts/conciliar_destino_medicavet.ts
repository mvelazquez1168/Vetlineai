// CONCILIACIÓN — LADO DESTINO: lo que quedó en la base de Medicavet.
//
//   docker exec <contenedor-de-produccion> node /app/... (compilado), o
//   docker compose exec backend npx ts-node \
//     src/scripts/conciliar_destino_medicavet.ts
//
//   CLINICA=medicavet   (por omisión; busca por nombre)
//
// **SOLO LECTURA.** No escribe ni corrige nada: cuenta, agrega y mide.
// Las correcciones se deciden con Miguel.
//
// NINGÚN DATO PERSONAL SALE POR ACÁ: nombres, correos y teléfonos no se
// imprimen, solo cuántos hay de cada cosa y qué dominios de correo. La
// muestra con nombres para revisar a mano se saca aparte y se guarda
// FUERA del repositorio.
//
// Se compara contra `conciliar_origen_digitalvet.ts`, que mide los
// archivos de Digital Vet.

import { pool } from "../db";

const CLINICA = process.env.CLINICA ?? "medicavet";

const salida: Record<string, unknown> = {};

async function paso(nombre: string, sql: string, params: unknown[], uno = false) {
  const t0 = Date.now();
  try {
    const r = await pool.query(sql, params);
    salida[nombre] = uno ? (r.rows[0] ?? null) : r.rows;
    console.error(`  ${nombre}: ${Date.now() - t0} ms`);
  } catch (e) {
    salida[nombre] = `(no se pudo: ${(e as Error).message.slice(0, 90)})`;
    console.error(`  ${nombre}: FALLÓ — ${(e as Error).message.slice(0, 90)}`);
  }
}

async function main() {
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%' || $1 || '%' LIMIT 1`,
    [CLINICA]
  );
  if (!t.rows[0]) {
    console.error(`No encontré ninguna clínica que se parezca a «${CLINICA}».`);
    process.exit(1);
  }
  const tid = t.rows[0].id;
  salida.clinica = t.rows[0].nombre;
  salida.medidoEn = new Date().toISOString();

  // --- 0. LO QUE LA IMPORTACIÓN LEYÓ DE VERDAD -----------------------
  //
  // ESTA ES LA LÍNEA BASE CORRECTA, y la lección más cara de la
  // conciliación del 5 de diciembre.
  //
  // El punto 28 comparó producción contra el `Clientes.xlsx` que estaba
  // ese día en la carpeta, y reportó dos hallazgos grandes: «el destino
  // tiene 970 correos de más» y «se perdieron 1 518 teléfonos».
  // **Los dos eran falsos.** El archivo de la carpeta NO era el que se
  // importó: es un export posterior y más pobre de otra pantalla de
  // Digital Vet.
  //
  // La prueba está acá: `mig_filas` guarda cada fila cruda tal como se
  // leyó, con su hash. Esas filas traen 2 273 correos y 1 360 teléfonos;
  // el archivo de hoy, 1 301 y 1 273. No se perdió nada: el archivo de
  // hoy tiene MENOS.
  //
  // Por eso la conciliación mide primero contra `mig_filas` —lo que
  // entró— y solo después contra un archivo, que puede ser cualquiera.
  await paso(
    "lo_que_se_importo",
    `SELECT count(*) FILTER (WHERE entidad = 'cliente')::int AS filas_de_cliente,
            count(*) FILTER (WHERE entidad = 'paciente')::int AS filas_de_paciente,
            count(*) FILTER (WHERE entidad = 'servicio')::int AS filas_de_servicio,
            count(*) FILTER (
              WHERE entidad = 'cliente'
                AND lower(btrim(coalesce(cruda->>'Email', cruda->>'email', ''))) ~
                    '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
            )::int AS clientes_con_correo,
            count(*) FILTER (
              WHERE entidad = 'cliente'
                AND (
                  regexp_replace(coalesce(cruda->>'Tel Cel.', cruda->>'telcel', ''), '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
                  OR regexp_replace(coalesce(cruda->>'Tel Dom.', cruda->>'teldom', ''), '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
                )
            )::int AS clientes_con_telefono
       FROM mig_filas WHERE tenant_id = $1`,
    [tid],
    true
  );

  // Y DE QUÉ ARCHIVOS SE DIJO QUE VENÍAN. Si el archivo que alguien
  // tiene hoy no está en esta lista —o está pero sus conteos no
  // coinciden con los de arriba—, es otro export y compararlo produce
  // diferencias que no existen.
  await paso(
    "lotes_de_importacion",
    `SELECT etapa, modo, archivos, empezado_en::date::text AS dia,
            resumen->'clientes'->>'leidos' AS clientes_leidos,
            resumen->'clientes'->>'conCorreo' AS con_correo,
            resumen->'clientes'->>'conCelular' AS con_celular,
            resumen->'clientes'->>'telefonosInvalidos' AS telefonos_invalidos
       FROM mig_lotes WHERE tenant_id = $1 ORDER BY empezado_en`,
    [tid]
  );

  // --- 1. CANTIDADES -------------------------------------------------

  await paso(
    "clientes",
    `SELECT count(*)::int total,
            count(*) FILTER (WHERE origen_sistema IS NOT NULL)::int importados,
            count(*) FILTER (WHERE numero_identificacion IS NOT NULL AND numero_identificacion <> '')::int con_identificacion,
            count(DISTINCT numero_identificacion)::int identificaciones_distintas,
            count(*) FILTER (WHERE email LIKE '%@%')::int con_email,
            count(*) FILTER (WHERE telefono IS NOT NULL AND telefono <> '')::int con_telefono,
            count(*) FILTER (WHERE (email IS NULL OR email NOT LIKE '%@%')
                               AND (telefono IS NULL OR telefono = ''))::int sin_contacto,
            count(*) FILTER (WHERE unificado_hacia_id IS NOT NULL)::int unificados
       FROM propietarios WHERE tenant_id = $1`,
    [tid],
    true
  );

  await paso(
    "pacientes",
    `SELECT count(*)::int total,
            count(*) FILTER (WHERE estado = 'activo')::int activos,
            count(*) FILTER (WHERE estado <> 'activo')::int no_activos,
            count(*) FILTER (WHERE especie IS NULL OR especie = '')::int sin_especie,
            count(*) FILTER (WHERE fecha_nacimiento IS NOT NULL)::int con_nacimiento,
            count(*) FILTER (WHERE fecha_nacimiento > CURRENT_DATE)::int nacimiento_futuro,
            count(DISTINCT numero_expediente)::int expedientes_distintos,
            count(*) FILTER (WHERE numero_expediente IS NULL)::int sin_expediente
       FROM pacientes WHERE tenant_id = $1`,
    [tid],
    true
  );

  await paso(
    "pacientes_por_especie",
    `SELECT COALESCE(NULLIF(especie, ''), '(sin especie)') especie, estado, count(*)::int n
       FROM pacientes WHERE tenant_id = $1 GROUP BY 1, 2 ORDER BY 3 DESC`,
    [tid]
  );

  // Los pacientes sin especie: ¿les falta solo eso, o todo?
  await paso(
    "pacientes_sin_especie_que_mas_les_falta",
    `SELECT count(*)::int sin_especie,
            count(*) FILTER (WHERE raza_id IS NULL AND (raza IS NULL OR raza = ''))::int sin_raza,
            count(*) FILTER (WHERE sexo IS NULL OR sexo = '')::int sin_sexo,
            count(*) FILTER (WHERE fecha_nacimiento IS NULL AND edad_anios IS NULL)::int sin_edad,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM atenciones a WHERE a.paciente_id = pa.id))::int con_atencion,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM cuidados_preventivos cp WHERE cp.paciente_id = pa.id))::int con_preventivo
       FROM pacientes pa
      WHERE pa.tenant_id = $1 AND (pa.especie IS NULL OR pa.especie = '')`,
    [tid],
    true
  );

  await paso(
    "servicios",
    `SELECT count(*)::int total, count(*) FILTER (WHERE activo)::int activos
       FROM inv_servicios WHERE tenant_id = $1`,
    [tid],
    true
  );

  // --- 2. VENTAS -----------------------------------------------------
  //
  // POR LA FECHA DEL CARGO Y NO POR LA DE LA CUENTA. La importación
  // guardó en cada cargo su fecha original, y en la cuenta la del
  // PRIMER documento que usó ese número —que no siempre es el mismo—.
  // Ver `ventas_documentos_colisionados`.
  await paso(
    "ventas_por_anio_del_cargo",
    `SELECT to_char(creado_en, 'YYYY') anio, count(*)::int lineas,
            round(sum(cantidad * precio_unitario - COALESCE(descuento, 0))::numeric, 2)::text monto
       FROM vta_cargos WHERE tenant_id = $1 AND anulado_en IS NULL
      GROUP BY 1 ORDER BY 1`,
    [tid]
  );

  await paso(
    "ventas_por_anio_de_la_cuenta",
    `SELECT to_char(u.abierta_en, 'YYYY') anio, count(*)::int lineas
       FROM vta_cargos c JOIN vta_cuentas u ON u.id = c.cuenta_id
      WHERE c.tenant_id = $1 AND c.anulado_en IS NULL
      GROUP BY 1 ORDER BY 1`,
    [tid]
  );

  await paso(
    "descuentos",
    `SELECT count(*)::int cargos,
            count(*) FILTER (WHERE descuento IS NOT NULL AND descuento <> 0)::int con_descuento,
            COALESCE(sum(descuento), 0)::text suma
       FROM vta_cargos WHERE tenant_id = $1`,
    [tid],
    true
  );

  // LA COLISIÓN DE DOCUMENTOS, que es el hallazgo central: una cuenta
  // cuyos cargos son de varios días —o de varios años— es una cuenta
  // que recibió las líneas de más de un documento del origen.
  await paso(
    "ventas_documentos_colisionados",
    `WITH z AS (
       SELECT cuenta_id,
              min(creado_en)::date mn, max(creado_en)::date mx,
              count(DISTINCT to_char(creado_en, 'YYYY'))::int anios,
              count(*)::int cargos
         FROM vta_cargos WHERE tenant_id = $1 GROUP BY 1
     )
     SELECT count(*)::int cuentas,
            count(*) FILTER (WHERE mx - mn > 1)::int con_cargos_de_varios_dias,
            count(*) FILTER (WHERE anios > 1)::int con_cargos_de_varios_anios,
            COALESCE(sum(cargos) FILTER (WHERE mx - mn > 1), 0)::int cargos_afectados,
            max(cargos)::int cargos_en_la_peor
       FROM z`,
    [tid],
    true
  );

  await paso(
    "cuentas",
    `SELECT count(*)::int cuentas,
            count(DISTINCT origen_id)::int documentos_distintos,
            count(*) FILTER (WHERE origen_sistema IS NOT NULL)::int importadas,
            count(*) FILTER (WHERE estado = 'abierta')::int abiertas,
            min(abierta_en)::date::text desde, max(abierta_en)::date::text hasta
       FROM vta_cuentas WHERE tenant_id = $1`,
    [tid],
    true
  );

  // --- 3. PREVENTIVOS Y EXPEDIENTE -----------------------------------

  await paso(
    "preventivos_por_tipo",
    `SELECT tipo, count(*)::int n,
            count(*) FILTER (WHERE paciente_id IS NOT NULL)::int con_paciente,
            count(*) FILTER (WHERE origen_sistema IS NOT NULL)::int importados
       FROM cuidados_preventivos WHERE tenant_id = $1 GROUP BY 1 ORDER BY 2 DESC`,
    [tid]
  );

  await paso(
    "preventivos_por_anio",
    `SELECT to_char(fecha_aplicacion, 'YYYY') anio, count(*)::int n
       FROM cuidados_preventivos
      WHERE tenant_id = $1 AND fecha_aplicacion IS NOT NULL
      GROUP BY 1 ORDER BY 1`,
    [tid]
  );

  await paso(
    "preventivos_imposibles",
    `SELECT count(*) FILTER (WHERE cp.fecha_aplicacion > CURRENT_DATE)::int futuros,
            count(*) FILTER (WHERE pa.fecha_nacimiento IS NOT NULL
                               AND cp.fecha_aplicacion < pa.fecha_nacimiento)::int antes_de_nacer,
            count(*) FILTER (WHERE cp.paciente_id IS NULL)::int sin_paciente
       FROM cuidados_preventivos cp
       LEFT JOIN pacientes pa ON pa.id = cp.paciente_id
      WHERE cp.tenant_id = $1`,
    [tid],
    true
  );

  await paso(
    "atenciones",
    `SELECT count(*)::int total,
            count(*) FILTER (WHERE origen_sistema IS NOT NULL)::int importadas
       FROM atenciones WHERE tenant_id = $1`,
    [tid],
    true
  );

  await paso(
    "atenciones_por_anio",
    `SELECT to_char(COALESCE(ingreso_en, creado_en), 'YYYY') anio, count(*)::int n
       FROM atenciones WHERE tenant_id = $1 GROUP BY 1 ORDER BY 1`,
    [tid]
  );

  await paso(
    "estudios_de_laboratorio",
    `SELECT count(*)::int n FROM exp_estudios_lab WHERE tenant_id = $1`,
    [tid],
    true
  );

  // --- 4. CONSISTENCIA INTERNA ---------------------------------------

  await paso(
    "contacto",
    `SELECT count(*) FILTER (WHERE email LIKE '%@%' AND email NOT LIKE '%_@_%._%')::int correos_invalidos,
            count(*) FILTER (WHERE telefono IS NOT NULL AND telefono <> ''
                               AND length(regexp_replace(telefono, '[^0-9]', '', 'g')) < 8)::int telefonos_cortos
       FROM propietarios WHERE tenant_id = $1`,
    [tid],
    true
  );

  await paso(
    "dominios_de_correo",
    `SELECT lower(split_part(email, '@', 2)) dominio, count(*)::int n
       FROM propietarios WHERE tenant_id = $1 AND email LIKE '%@%'
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    [tid]
  );

  await paso(
    "identificaciones_repetidas",
    `SELECT count(*)::int grupos, COALESCE(sum(n), 0)::int filas FROM (
       SELECT numero_identificacion, count(*)::int n
         FROM propietarios
        WHERE tenant_id = $1 AND numero_identificacion IS NOT NULL
          AND numero_identificacion <> '' AND unificado_hacia_id IS NULL
        GROUP BY 1 HAVING count(*) > 1
     ) t`,
    [tid],
    true
  );

  // --- 5. LO QUE IMPORTA PARA EL ARRANQUE ----------------------------
  //
  // Los dueños que entrarían a la tanda de recordatorios, y cuántos de
  // ellos arrastran algo que conviene revisar antes de encender.
  await paso(
    "arranque",
    // DESDE LA VISTA `preventivos_vigentes`, que es LA definición de qué
    // preventivo cuenta (migración 234): la última aplicación de cada
    // serie, de un paciente activo. Antes esta consulta comparaba la
    // fecha contra hoy sobre `cuidados_preventivos` y contaba
    // aplicaciones ya cubiertas por una posterior: el mismo defecto que
    // mostraba 49 avisos vencidos en la ficha de Maylo.
    `WITH duenos AS (
       SELECT DISTINCT pa.propietario_id id
         FROM preventivos_vigentes cp JOIN pacientes pa ON pa.id = cp.paciente_id
        WHERE cp.tenant_id = $1
          AND cp.fecha_proxima_recomendada <= CURRENT_DATE + 30
     )
     SELECT count(*)::int duenos,
            count(*) FILTER (WHERE pr.email IS NULL OR pr.email NOT LIKE '%_@_%._%')::int sin_correo_util,
            count(*) FILTER (WHERE pr.telefono IS NULL OR pr.telefono = '')::int sin_telefono,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pacientes px
                                            WHERE px.propietario_id = pr.id
                                              AND (px.especie IS NULL OR px.especie = '')))::int con_mascota_sin_especie,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pacientes px
                                            WHERE px.propietario_id = pr.id
                                              AND px.estado <> 'activo'))::int con_mascota_no_activa,
            count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM vta_cuentas u
                                                WHERE u.propietario_id = pr.id))::int sin_ninguna_venta
       FROM duenos d JOIN propietarios pr ON pr.id = d.id`,
    [tid],
    true
  );

  console.log(JSON.stringify(salida, null, 2));
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
