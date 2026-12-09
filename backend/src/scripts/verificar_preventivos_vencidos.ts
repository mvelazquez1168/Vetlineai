// Verificador: «VENCIDO» ES UNA SOLA DEFINICIÓN.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_preventivos_vencidos.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE CUBRE
// ---------------------------------------------------------------------
//
// La ficha de Maylo (expediente 1015, Medicavet) mostraba 49 avisos de
// «vencido», con desparasitaciones de 2021 que ya se habían vuelto a
// aplicar seis veces. Y había TRES criterios distintos en el código
// para la misma pregunta: la ficha decía 2 760 vencidos en esa clínica,
// las iniciativas 2 760 y el CRM 1 552.
//
// La vista `preventivos_vigentes` (migración 234) es la definición, y
// este verificador comprueba las dos mitades:
//
//   · que la vista haga lo que dice —con un paciente armado a mano, una
//     serie por caso—;
//   · que **nadie calcule vencidos por su cuenta**, que es lo que hace
//     que la definición siga siendo una sola el mes que viene.
//
// Y LA ASERCIÓN QUE MÁS IMPORTA: que la vista no se saltee la RLS. Una
// vista de Postgres lee las tablas de abajo con los permisos de su
// dueño salvo que se declare `security_invoker`; sin eso, una clínica
// vería los preventivos de otra. No se comprueba leyendo el catálogo:
// se comprueba con dos clínicas con datos y preguntando desde una.
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { encabezadoDeExpediente } from "../expediente/resumen";

const PREFIJO = "probe-vencidos";
const BACK = join(__dirname, "..");

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Un tenant de prueba con su cliente. */
async function clinica(nombre: string) {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${nombre}`, `${PREFIJO}-${nombre}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }
  return tenantId;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_preventivos_vencidos");
  await limpiar();

  const tenantId = await clinica("uno");
  const vecina = await clinica("vecina");

  try {
    // =================================================================
    console.log("\n1. La vista existe y NO saltea la RLS");
    // =================================================================
    const opciones = await pool.query<{ reloptions: string[] | null }>(
      `SELECT reloptions FROM pg_class WHERE relname = 'preventivos_vigentes'`
    );
    assert(opciones.rowCount === 1, "la vista `preventivos_vigentes` existe");
    assert(
      (opciones.rows[0]?.reloptions ?? []).includes("security_invoker=true"),
      "y está declarada con `security_invoker`",
      opciones.rows[0]?.reloptions
    );

    let pacienteUno = "";
    await conAlcanceTenant(tenantId, async (db) => {
      const dueno = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,'Dueño Uno') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      pacienteUno = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,'Maylito','canino','900001') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;

      let correlativoDeProbe = 0;
      /** Un preventivo histórico. */
      const preventivo = async (
        pacienteId: string,
        tipo: "vacunacion" | "desparasitacion",
        fecha: string,
        proxima: string,
        etiqueta: string,
        subtipo?: "interna" | "externa"
      ) =>
        db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, producto_desparasitacion, subtipo_desparasitacion, historico,
              origen_sistema, origen_id)
           VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true,'probe',$9)`,
          [
            tenantId,
            pacienteId,
            tipo,
            fecha,
            proxima,
            tipo === "vacunacion" ? etiqueta : null,
            tipo === "desparasitacion" ? etiqueta : null,
            tipo === "desparasitacion" ? subtipo ?? "interna" : null,
            // `origen_id` es varchar(60). Antes llevaba
            // paciente|fecha|etiqueta, y con los nombres reales de
            // Medicavet —«VACUNA ANUAL CANINA (MULTIPLE + RABIA)»— eso
            // pasa de 60 y revienta. Un correlativo alcanza: lo unico
            // que hace falta es que sea unico.
            `probe-${++correlativoDeProbe}`,
          ]
        );

      // ---------------------------------------------------------------
      // EL CASO DE MAYLO: cinco desparasitaciones internas, la última de
      // 2026. Con la definición vieja son CINCO vencidas; con la nueva,
      // una —y solo si la última ya venció—.
      // ---------------------------------------------------------------
      await preventivo(pacienteUno, "desparasitacion", "2021-03-01", "2021-06-01", "DRONTAL");
      await preventivo(pacienteUno, "desparasitacion", "2022-04-01", "2022-07-01", "SIMPARICA");
      await preventivo(pacienteUno, "desparasitacion", "2023-05-01", "2023-08-01", "BRAVECTO");
      await preventivo(pacienteUno, "desparasitacion", "2024-06-01", "2024-09-01", "DRONTAL");
      await preventivo(pacienteUno, "desparasitacion", "2026-01-01", "2026-04-01", "SIMPARICA");

      // Dos vacunas DISTINTAS: son dos series y las dos cuentan.
      await preventivo(pacienteUno, "vacunacion", "2024-02-01", "2025-02-01", "RABIA");
      await preventivo(pacienteUno, "vacunacion", "2024-02-01", "2025-02-01", "MULTIPLE");
      // Y la rabia se repuso: la de 2024 queda cumplida.
      await preventivo(pacienteUno, "vacunacion", "2025-03-01", "2026-03-01", "RABIA");

      // =============================================================
      console.log("\n2. Solo la última aplicación de cada serie");
      // =============================================================
      const todas = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE paciente_id = $1 AND fecha_proxima_recomendada < CURRENT_DATE`,
        [pacienteUno]
      );
      assert(
        Number(todas.rows[0].n) === 8,
        "la tabla tiene 8 aplicaciones con la fecha pasada (lo que se veía antes)",
        todas.rows[0].n
      );

      const vigentes = await db.query<{ tipo: string; serie: string }>(
        `SELECT tipo, serie FROM preventivos_vigentes
          WHERE paciente_id = $1 AND fecha_proxima_recomendada < CURRENT_DATE
          ORDER BY tipo, serie`,
        [pacienteUno]
      );
      assert(
        vigentes.rowCount === 3,
        "la vista deja 3: una desparasitación y dos vacunas",
        vigentes.rows
      );
      assert(
        vigentes.rows.filter((x) => x.tipo === "desparasitacion").length === 1,
        "las cinco desparasitaciones son UNA serie: la última manda"
      );
      assert(
        vigentes.rows.some((x) => x.serie === "rabia") &&
          vigentes.rows.some((x) => x.serie === "multiple_canina"),
        "y rabia y múltiple siguen contando por separado: son dos esquemas",
        vigentes.rows.map((x) => x.serie)
      );

      // LA MARCA NO PARTE LA SERIE. Las cinco desparasitaciones son de
      // tres marcas distintas; agrupando por marca habría tres vencidas
      // en vez de una, que es el mismo defecto más chico.
      const porMarca = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos cp
          WHERE cp.paciente_id = $1 AND cp.fecha_proxima_recomendada < CURRENT_DATE
            AND cp.fecha_aplicacion = (
              SELECT max(c2.fecha_aplicacion) FROM cuidados_preventivos c2
               WHERE c2.paciente_id = cp.paciente_id AND c2.tipo = cp.tipo
                 AND COALESCE(c2.producto_desparasitacion, c2.vacuna, '')
                   = COALESCE(cp.producto_desparasitacion, cp.vacuna, ''))`,
        [pacienteUno]
      );
      assert(
        Number(porMarca.rows[0].n) > vigentes.rowCount!,
        "agrupar por marca daría más vencidas: la marca no define la serie",
        { porMarca: porMarca.rows[0].n, porSerie: vigentes.rowCount }
      );

      // =============================================================
      console.log("\n2b. La serie de la vacuna es QUÉ VACUNA, no cómo se escribió");
      // =============================================================
      //
      // Migración 272. En Medicavet había 72 textos distintos para seis
      // vacunas, y una aplicación nueva con otra redacción no cerraba la
      // vieja: 1 197 vencidas de vacuna, 173 de 2021 o antes que ya se
      // habían repuesto.
      const series = async (texto: string) =>
        (await db.query<{ s: string[] }>("SELECT prev_series_de_vacuna($1) AS s", [texto])).rows[0]
          .s;

      assert(
        JSON.stringify(await series("1035 VACUNA MULTIPLE")) ===
          JSON.stringify(await series("VACUNA MULTIPLE CANINA (CANIGEN-NOVIBAC)")),
        "«1035 vacuna multiple» y «vacuna multiple canina (canigen-novibac)» son la MISMA serie",
        await series("1035 VACUNA MULTIPLE")
      );
      assert(
        JSON.stringify(await series("VACUNA ANUAL (MULTIPLE+TOS+RABIA)")) ===
          JSON.stringify(["multiple_canina", "rabia", "tos_bordetella"]),
        "una vacuna combinada cubre TRES series",
        await series("VACUNA ANUAL (MULTIPLE+TOS+RABIA)")
      );
      assert(
        (await series("VACUNACIÓN")).length === 0 &&
          (await series("viene a vacunas pero se quedó prensada una uña")).length === 0,
        "un texto que no nombra ninguna vacuna no inventa una serie",
        await series("VACUNACIÓN")
      );
      assert(
        JSON.stringify(await series("VACUNA CANIGEN PUPPY")) === JSON.stringify(["multiple_canina"]),
        "la de cachorro es una múltiple, no una serie propia: si lo fuera, nadie la cerraría nunca",
        await series("VACUNA CANIGEN PUPPY")
      );
      assert(
        (await series("VACUNA RABIA")).length === 1 &&
          (await series("vacuna de rabia"))[0] === "rabia",
        "mayúsculas, tildes y redacción no cambian la serie"
      );

      // AHORA EL CIERRE, que es el defecto que se corrige: múltiple sola
      // en 2021, y en 2025 la anual que la incluye.
      const conAnual = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
           VALUES ($1,$2,'Combinada','canino','900003','activo') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;
      await preventivo(conAnual, "vacunacion", "2021-05-01", "2022-05-01", "1035 VACUNA MULTIPLE");
      await preventivo(
        conAnual,
        "vacunacion",
        "2025-05-01",
        "2026-05-01",
        "VACUNA ANUAL CANINA (MULTIPLE + RABIA)"
      );
      const cerradas = await db.query<{ fecha_aplicacion: string; serie: string }>(
        `SELECT fecha_aplicacion::text, serie FROM preventivos_vigentes
          WHERE paciente_id = $1 ORDER BY fecha_aplicacion`,
        [conAnual]
      );
      assert(
        cerradas.rowCount === 1 && cerradas.rows[0].fecha_aplicacion === "2025-05-01",
        "la múltiple de 2021 queda CERRADA por la anual de 2025 que la incluye",
        cerradas.rows
      );

      // Y AL REVÉS NO: una rabia sola posterior no cierra una anual de
      // múltiple+rabia, porque la múltiple sigue debiéndose.
      const soloRabia = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
           VALUES ($1,$2,'MediaCubierta','canino','900004','activo') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;
      await preventivo(
        soloRabia,
        "vacunacion",
        "2021-05-01",
        "2022-05-01",
        "VACUNA ANUAL CANINA (MULTIPLE + RABIA)"
      );
      await preventivo(soloRabia, "vacunacion", "2025-05-01", "2026-05-01", "VACUNA RABIA");
      const parcial = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes WHERE paciente_id = $1`,
        [soloRabia]
      );
      assert(
        parcial.rows[0].n === "2",
        "una rabia sola NO cierra una anual de múltiple+rabia: la múltiple sigue debiéndose",
        parcial.rows[0].n
      );

      // UNA NOTA DE CONSULTA SÍ LA CIERRA LA SIGUIENTE VACUNA. El arreglo
      // vacío está contenido en cualquiera, y es lo que corresponde: no
      // se sabe qué se puso, así que la siguiente aplicación la releva.
      const conNota = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
           VALUES ($1,$2,'ConNota','canino','900005','activo') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;
      await preventivo(conNota, "vacunacion", "2021-05-01", "2022-05-01", "VACUNACIÓN");
      await preventivo(conNota, "vacunacion", "2025-05-01", "2026-05-01", "VACUNA RABIA");
      const notaCerrada = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes WHERE paciente_id = $1`,
        [conNota]
      );
      assert(
        notaCerrada.rows[0].n === "1",
        "una fila que no nombra vacuna la cierra la siguiente aplicación, sea cual sea",
        notaCerrada.rows[0].n
      );

      // =============================================================
      console.log("\n3. Un paciente dado de baja no debe nada");
      // =============================================================
      const muerto = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
           VALUES ($1,$2,'Finado','canino','900002','fallecido') RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;
      await preventivo(muerto, "vacunacion", "2024-01-01", "2025-01-01", "RABIA");
      const delMuerto = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes WHERE paciente_id = $1`,
        [muerto]
      );
      assert(
        delMuerto.rows[0].n === "0",
        "un paciente fallecido no aparece con preventivos vencidos",
        delMuerto.rows[0].n
      );
      const delMuertoEnLaTabla = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE paciente_id = $1`,
        [muerto]
      );
      assert(
        delMuertoEnLaTabla.rows[0].n === "1",
        "y SU HISTORIA SIGUE AHÍ: la vista esconde la obligación, no el dato",
        delMuertoEnLaTabla.rows[0].n
      );

      // =============================================================
      console.log("\n4. La ficha del paciente usa la definición");
      // =============================================================
      const ficha = await encabezadoDeExpediente(db, pacienteUno);
      const avisos = ficha.alertas.filter((a) => a.tipo === "preventivo");
      assert(
        avisos.length === 3,
        "el encabezado del expediente muestra 3 avisos de vencido y no 8",
        avisos.map((a) => a.texto)
      );
    });

    // =================================================================
    console.log("\n5. La vista respeta el aislamiento entre clínicas");
    // =================================================================
    await conAlcanceTenant(vecina, async (db) => {
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes`
      );
      assert(
        r.rows[0].n === "0",
        "la clínica vecina no ve NI UNO de los preventivos de la otra",
        r.rows[0].n
      );
      const directo = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos`
      );
      assert(
        directo.rows[0].n === "0",
        "y tampoco leyendo la tabla directo (la referencia de la prueba)",
        directo.rows[0].n
      );
    });

    // =================================================================
    console.log("\n6. Nadie calcula «vencido» por su cuenta");
    // =================================================================
    //
    // ESTA ES LA ASERCIÓN QUE SOSTIENE LA DEFINICIÓN ÚNICA. Lo que pasó
    // una vez vuelve a pasar: alguien necesita un conteo de vencidos, no
    // sabe que hay una vista, y escribe su propio `WHERE
    // fecha_proxima_recomendada < CURRENT_DATE` sobre la tabla.
    //
    // Se permite leer `cuidados_preventivos` para OTRAS cosas —la
    // historia del paciente, el certificado de vacunas, escribir una
    // aplicación nueva—; lo que no se permite es comparar la fecha
    // recomendada contra hoy fuera de la vista.
    const PERMITIDOS = new Set([
      // La migración ES la definición.
      "migrations/234_preventivos_vigentes.sql",
      // La carga histórica y el recruce escriben, no preguntan.
      "migracion/etapa2Ventas.ts",
      "migracion/recruzarAplicaciones.ts",
      // Este verificador compara a propósito las dos formas.
      "scripts/verificar_preventivos_vencidos.ts",
    ]);

    function archivos(dir: string, acc: string[] = []): string[] {
      for (const e of readdirSync(dir)) {
        const ruta = join(dir, e);
        if (statSync(ruta).isDirectory()) {
          if (e === "node_modules") continue;
          archivos(ruta, acc);
          continue;
        }
        if (e.endsWith(".ts") || e.endsWith(".sql")) acc.push(ruta);
      }
      return acc;
    }

    const porSuCuenta: string[] = [];
    for (const ruta of archivos(BACK)) {
      const rel = ruta.slice(BACK.length + 1).replace(/\\/g, "/");
      if (PERMITIDOS.has(rel)) continue;
      const texto = readFileSync(ruta, "utf8");
      // La comparación de la fecha recomendada contra hoy, en cualquiera
      // de sus formas: `< CURRENT_DATE`, `<= CURRENT_DATE + 30`…
      const lineas = texto.split("\n");
      for (let i = 0; i < lineas.length; i += 1) {
        if (!/fecha_proxima_recomendada\s*[<>]=?\s*CURRENT_DATE/.test(lineas[i])) continue;
        // ¿Sobre la vista o sobre la tabla? Se mira el FROM de la misma
        // consulta, hasta 25 líneas arriba.
        const contexto = lineas.slice(Math.max(0, i - 25), i + 1).join("\n");
        const ultimoFrom = contexto.lastIndexOf("FROM ");
        const desde = ultimoFrom >= 0 ? contexto.slice(ultimoFrom, ultimoFrom + 60) : "";
        if (/preventivos_vigentes/.test(desde)) continue;
        porSuCuenta.push(`${rel}:${i + 1} — ${lineas[i].trim().slice(0, 80)}`);
      }
    }
    assert(
      porSuCuenta.length === 0,
      "ningún módulo compara la fecha recomendada contra hoy fuera de la vista",
      porSuCuenta
    );
  } finally {
    await limpiar();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
