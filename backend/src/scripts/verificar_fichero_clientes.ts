/**
 * EL FICHERO DE CLIENTES FILTRA CON EL MOTOR DE SEGMENTOS — ajustes del
 * 2026-11-30, §5.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_fichero_clientes.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * El pedido traía una condición que no es cosmética: «no dupliques el
 * CRM; estos filtros usan el mismo motor de segmentos (una sola
 * definición), y el riesgo de abandono es el indicador del 14». Un
 * verificador que solo comprobara que el filtro «devuelve menos filas»
 * pasaría igual con una segunda implementación escrita al lado — que es
 * exactamente lo que hay que impedir.
 *
 * Así que lo que se afirma es la IGUALDAD entre caminos:
 *
 *   · la lista filtrada da los MISMOS ids que `evaluar()` sobre la regla
 *     que el endpoint devuelve (si alguien reescribe el filtro a mano,
 *     las dos listas se separan y esto falla);
 *   · el nivel de riesgo de la fila es el MISMO que `riesgoDeAbandono()`
 *     calcula en TypeScript para ese cliente, nivel por nivel;
 *   · la exportación sale con los mismos filtros, y con el logo.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { evaluar, guardarSegmento, predicado, segmentosDe } from "../crm/segmentos";
import { riesgoDeAbandono, sqlNivelDeRiesgo } from "../crm/indicadores";
import {
  describirFiltros,
  filtrosDeLaConsulta,
  reglaDeLosFiltros,
} from "../routes/propietarios.routes";
import { unzipSync } from "fflate";
import { aExcel, aPdf } from "../exportacion/tabla";
import { marcaDeLaClinica } from "../marca/marcaClinica";

const PREFIJO = "probe-fichero";

/**
 * JSON con las claves ordenadas.
 *
 * `jsonb` de Postgres NO conserva el orden de las claves de un objeto
 * —las guarda ordenadas por su cuenta—, así que comparar el texto crudo
 * de ida y vuelta falla aunque la regla sea idéntica. Lo que importa es
 * que la ESTRUCTURA sea la misma, y eso es lo que esto compara.
 */
function canonico(v: unknown): string {
  const ordenar = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(ordenar);
    if (x && typeof x === "object") {
      return Object.fromEntries(
        Object.entries(x as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, val]) => [k, ordenar(val)])
      );
    }
    return x;
  };
  return JSON.stringify(ordenar(v));
}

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

interface FilaDePrueba {
  id: string;
  nombre: string;
  riesgo: string;
  mascotas: number;
}

/** La consulta del fichero, tal cual la corre el endpoint. */
async function filasDelFichero(
  tenantId: string,
  query: Record<string, unknown>
): Promise<FilaDePrueba[]> {
  const regla = reglaDeLosFiltros(filtrosDeLaConsulta(query));
  const { cte, donde, args } = predicado(tenantId, regla);
  return conAlcanceTenant(tenantId, async (db) => {
    const r = await db.query<{
      id: string;
      nombre: string;
      riesgo: string;
      cantidad_pacientes: string;
    }>(
      `${cte}
       SELECT p.id, p.nombre,
              (SELECT COUNT(*) FROM pacientes pa
                WHERE pa.propietario_id = p.id
                  AND COALESCE(pa.estado,'activo') = 'activo') AS cantidad_pacientes,
              ${sqlNivelDeRiesgo("$1", "p.id")} AS riesgo
         FROM base JOIN propietarios p ON p.id = base.id
        WHERE ${donde}
        ORDER BY p.nombre`,
      args
    );
    return r.rows.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      riesgo: f.riesgo,
      mascotas: Number(f.cantidad_pacientes),
    }));
  });
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_fichero_clientes");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura)
         VALUES ($1,'Doctora Fichero',$2,'x',true,'VET-FICH') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;

    // -----------------------------------------------------------------
    // LOS CLIENTES DE LA PRUEBA, cada uno con un rasgo que un filtro
    // tiene que encontrar y los otros descartar.
    // -----------------------------------------------------------------
    let telefono = 70001000;
    const cliente = async (
      nombre: string,
      diasDesdeIngreso: number,
      mascotas: number,
      visitasHaceDias: number[]
    ): Promise<string> => {
      telefono += 1;
      const id = (
        await pool.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email, creado_en)
           VALUES ($1,$2,$3,$4, now() - ($5::int || ' days')::interval) RETURNING id`,
          [
            tenantId,
            nombre,
            String(telefono),
            `${nombre.toLowerCase().replace(/[^a-z]/g, "")}@probe.test`,
            diasDesdeIngreso,
          ]
        )
      ).rows[0].id;

      const pacientes: string[] = [];
      for (let i = 0; i < mascotas; i++) {
        pacientes.push(
          (
            await pool.query<{ id: string }>(
              `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
               VALUES ($1,$2,$3,'Canino',
                       (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
               RETURNING id`,
              [tenantId, id, `Mascota ${nombre} ${i + 1}`]
            )
          ).rows[0].id
        );
      }

      for (const dias of visitasHaceDias) {
        const cita = (
          await pool.query<{ id: string }>(
            `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                                duracion_minutos, motivo_consulta, estado)
             VALUES ($1,$2,$3, (CURRENT_DATE - $4::int), '09:00','09:30',30,'Control','completada')
             RETURNING id`,
            [tenantId, pacientes[0], medico, dias]
          )
        ).rows[0].id;
        await pool.query(
          `INSERT INTO atenciones (tenant_id, cita_id, paciente_id, medico_id, estado,
                                   creado_en, cerrada_en)
           VALUES ($1,$2,$3,$4,'cerrada',
                   now() - ($5::int || ' days')::interval,
                   now() - ($5::int || ' days')::interval)`,
          [tenantId, cita, pacientes[0], medico, dias]
        );
      }
      return id;
    };

    // Núñez: una mascota, entró hace 400 días, viene cada ~30 y hace 120
    // que no viene → 4× su intervalo = RIESGO ALTO.
    const nunez = await cliente("Núñez Alto", 400, 1, [240, 210, 180, 150, 120]);
    // Vargas: tres mascotas, entró AYER, vino la semana pasada tras un
    // ritmo mensual → riesgo BAJO.
    const vargas = await cliente("Vargas Reciente", 1, 3, [97, 67, 37, 7]);
    // Solano: una sola visita → SIN HISTORIAL (con menos de tres no hay
    // intervalo habitual, que es la regla del 14).
    const solano = await cliente("Solano Nuevo", 30, 1, [10]);
    // Jiménez: absorbido por una unificación. No es un cliente, es un
    // alias, y no puede aparecer en el fichero.
    const jimenez = await cliente("Jiménez Absorbido", 500, 1, []);
    await pool.query(`UPDATE propietarios SET unificado_hacia_id = $2 WHERE id = $1`, [
      jimenez,
      nunez,
    ]);

    // =================================================================
    console.log("\n=== 1. El fichero sin filtros: los sobrevivientes ===");
    const todos = await filasDelFichero(tenantId, {});
    assert(todos.length === 3, "los tres clientes, sin el absorbido", todos.length);
    assert(
      !todos.some((f) => f.id === jimenez),
      "el cliente absorbido por una unificación no aparece"
    );

    // =================================================================
    console.log("\n=== 2. El riesgo de la fila ES el indicador del 14 ===");
    for (const [id, nombre, esperado] of [
      [nunez, "Núñez", "alto"],
      [vargas, "Vargas", "bajo"],
      [solano, "Solano", "sin_historial"],
    ] as Array<[string, string, string]>) {
      const enLaFila = todos.find((f) => f.id === id)!.riesgo;
      const delIndicador = await conAlcanceTenant(tenantId, (db) =>
        riesgoDeAbandono(db, tenantId, id)
      );
      assert(
        enLaFila === delIndicador.nivel && enLaFila === esperado,
        `${nombre}: la columna del fichero y riesgoDeAbandono() dicen «${esperado}»`,
        `${enLaFila} / ${delIndicador.nivel} — ${delIndicador.lectura}`
      );
    }
    const soloAlto = await filasDelFichero(tenantId, { riesgo: "alto" });
    assert(
      soloAlto.length === 1 && soloAlto[0].id === nunez,
      "el filtro «riesgo alto» devuelve solo a Núñez",
      soloAlto.map((f) => f.nombre)
    );
    const altoYSin = await filasDelFichero(tenantId, { riesgo: "alto,sin_historial" });
    assert(altoYSin.length === 2, "«alto o sin historial» devuelve dos", altoYSin.length);

    // =================================================================
    console.log("\n=== 3. Fecha de ingreso: el rango incluye su día ===");
    const ayer = (await pool.query<{ d: string }>(`SELECT (CURRENT_DATE - 1)::text AS d`)).rows[0]
      .d;
    const suDia = await filasDelFichero(tenantId, { ingresoDesde: ayer, ingresoHasta: ayer });
    assert(
      suDia.length === 1 && suDia[0].id === vargas,
      "un rango de UN SOLO DÍA encuentra a quien entró ese día (el «+1 day» del tope)",
      suDia.map((f) => f.nombre)
    );
    const viejos = await filasDelFichero(tenantId, { ingresoHasta: "2024-01-01" });
    assert(viejos.length === 0, "«hasta 2024» no devuelve a nadie de esta prueba", viejos.length);

    // =================================================================
    console.log("\n=== 4. Cantidad de mascotas ===");
    const conTres = await filasDelFichero(tenantId, { mascotasMin: 3 });
    assert(
      conTres.length === 1 && conTres[0].id === vargas,
      "«al menos 3 mascotas» devuelve solo a Vargas",
      conTres.map((f) => `${f.nombre}:${f.mascotas}`)
    );
    const hastaUna = await filasDelFichero(tenantId, { mascotasMax: 1 });
    assert(hastaUna.length === 2, "«como máximo 1 mascota» devuelve dos", hastaUna.length);

    // =================================================================
    console.log("\n=== 5. Días sin visita ===");
    const hace100 = await filasDelFichero(tenantId, { diasSinVisitaMin: 100 });
    assert(
      hace100.length === 1 && hace100[0].id === nunez,
      "«más de 100 días sin venir» devuelve solo a Núñez",
      hace100.map((f) => f.nombre)
    );

    // =================================================================
    console.log("\n=== 6. Texto: encuentra sin acentos ===");
    const porTexto = await filasDelFichero(tenantId, { q: "nunez" });
    assert(
      porTexto.length === 1 && porTexto[0].id === nunez,
      "«nunez» encuentra a «Núñez» (búsqueda sin acentos)",
      porTexto.map((f) => f.nombre)
    );

    // =================================================================
    console.log("\n=== 7. LA MISMA DEFINICIÓN: la lista = evaluar(regla) ===");
    // Es la aserción central del §5. Si alguien reimplementa el filtro
    // del fichero por su cuenta, acá se separan las dos listas.
    const query = { q: "a", mascotasMin: 1, diasSinVisitaMin: 1, riesgo: "alto,bajo" };
    const regla = reglaDeLosFiltros(filtrosDeLaConsulta(query));
    const porElFichero = await filasDelFichero(tenantId, query);
    const porElMotor = await conAlcanceTenant(tenantId, (db) => evaluar(db, tenantId, regla));
    assert(
      porElFichero.length === porElMotor.total &&
        porElFichero.every((f) => porElMotor.clientes.includes(f.id)),
      "la lista del fichero y evaluar() del CRM devuelven los mismos clientes",
      { fichero: porElFichero.length, motor: porElMotor.total }
    );
    assert(
      describirFiltros(filtrosDeLaConsulta(query)).includes("riesgo alto o bajo"),
      "la frase de los filtros dice lo que se aplicó (va impresa en el archivo)",
      describirFiltros(filtrosDeLaConsulta(query))
    );

    // =================================================================
    console.log("\n=== 8. La combinación se guarda como segmento ===");
    const guardado = await conAlcanceTenant(tenantId, async (db) => {
      const id = await guardarSegmento(db, tenantId, null, {
        nombre: "Desde el fichero de clientes",
        reglas: regla,
      });
      const lista = await segmentosDe(db, tenantId);
      return { id, enLaLista: lista.find((s) => s.id === id) };
    });
    assert(
      canonico(guardado.enLaLista?.reglas) === canonico(regla),
      "el segmento guardado tiene EXACTAMENTE la regla del fichero, sin reinterpretarla",
      canonico(guardado.enLaLista?.reglas)
    );
    const desdeElSegmento = await conAlcanceTenant(tenantId, (db) =>
      evaluar(db, tenantId, guardado.enLaLista!.reglas)
    );
    assert(
      desdeElSegmento.total === porElFichero.length,
      "y evaluado como segmento da la misma cantidad que la pantalla",
      { segmento: desdeElSegmento.total, pantalla: porElFichero.length }
    );

    // =================================================================
    console.log("\n=== 9. La exportación, con el logo y los filtros ===");
    const marca = await conAlcanceTenant(tenantId, (db) => marcaDeLaClinica(db, tenantId));
    const tabla = {
      titulo: "Clientes de la clínica",
      subtitulo: describirFiltros(filtrosDeLaConsulta(query)),
      columnas: [
        { clave: "nombre", titulo: "Cliente" },
        { clave: "mascotas", titulo: "Mascotas", tipo: "numero" as const },
        { clave: "riesgo", titulo: "Riesgo de abandono" },
      ],
      filas: porElFichero.map((f) => ({
        nombre: f.nombre,
        mascotas: f.mascotas,
        riesgo: f.riesgo,
      })),
    };
    const xlsx = aExcel(tabla, { marca, usuario: "Verificador" });
    const partes = unzipSync(new Uint8Array(xlsx));
    const hoja = Buffer.from(partes["xl/worksheets/sheet1.xml"]).toString("utf8");
    assert(
      hoja.includes("Riesgo de abandono") && hoja.includes(marca.nombre),
      "el .xlsx trae las columnas del fichero y el nombre de la clínica"
    );
    assert(
      hoja.includes("riesgo alto o bajo"),
      "y el subtítulo con los filtros aplicados: un archivo sin eso no se puede volver a mirar"
    );
    const pdf = await aPdf(tabla, { marca, usuario: "Verificador" });
    assert(pdf.length > 1000, "el PDF se genera", `${pdf.length} bytes`);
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
