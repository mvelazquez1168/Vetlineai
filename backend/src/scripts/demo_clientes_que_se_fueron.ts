/**
 * LOS CLIENTES QUE DEJARON DE VENIR — ajustes de la tarde del
 * 2026-11-30, §1.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/demo_clientes_que_se_fueron.ts
 *   npm run demo:se-fueron
 *
 * ---------------------------------------------------------------------
 * EL PROBLEMA, Y POR QUÉ NO SE ARREGLA EN EL GENERADOR DE HISTORIAL
 * ---------------------------------------------------------------------
 *
 * La clínica de demostración muestra **100 % de retención anual**, y eso
 * no es un número que exista en una clínica real. La causa está en
 * `historial_demostracion.ts`: cada cita elige su cliente con
 * `rnd.de(clientes)` sobre la lista COMPLETA, así que en 48 meses todos
 * los clientes aparecen en todas las ventanas. Nadie se va nunca.
 *
 * Lo obvio sería agregarle una «vida» a cada cliente en ese generador. No
 * sirve para arreglar la demostración de HOY: ese script **saltea los
 * meses ya generados y no borra nada** —las atenciones cerradas son
 * inmutables y los movimientos de inventario son de solo agregar—, así
 * que el cambio solo afectaría a los meses futuros. Y borrar y
 * regenerar no se hace: son datos, aunque sean de demostración.
 *
 * ---------------------------------------------------------------------
 * LO QUE SÍ: AGREGAR LA MITAD QUE FALTA
 * ---------------------------------------------------------------------
 *
 * La retención anual es «de los clientes que vinieron entre hace 24 y
 * hace 12 meses, cuántos volvieron en los últimos 12». Da 100 % porque
 * la demostración solo tiene clientes que volvieron. Faltan los otros:
 * los que vinieron un par de años, dejaron de venir y no volvieron.
 *
 * Así que este script los CREA, y nada más. Es aditivo:
 *
 *   · no toca ningún cliente ni ninguna atención que ya exista;
 *   · es re-corrible y se autoajusta: mide la retención real y agrega
 *     solo los que falten para llegar al objetivo. Corrido dos veces
 *     seguidas, la segunda no agrega nada;
 *   · usa su propio prefijo de nombre («Demo ex ·»), que NO coincide con
 *     el de `historial_demostracion` («Demo ·»). Importa: ese script
 *     decide si un mes ya está generado contando citas de clientes
 *     `LIKE 'Demo ·%'`, y si estos cayeran dentro del filtro le haría
 *     creer que un mes vacío ya estaba hecho.
 *
 * NO SE LES CARGA PLATA, a propósito. Agregarles cargos cambiaría los
 * ingresos de meses que los dashboards ya muestran, y lo que este script
 * viene a arreglar es la retención. La consecuencia queda escrita: su
 * valor de vida es ₡0, y eso es correcto para «un cliente que se fue»
 * solo en la medida en que la demostración no pretenda medirle gasto.
 *
 * LA GUARDA: `tenants.es_demostracion` tiene que ser `true`. Es la misma
 * de `historial_demostracion` y por el mismo motivo.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "Demo ex ·";

/**
 * El objetivo: 70 %, el medio del 60-75 % que pide el §1.
 *
 * Se apunta al medio y no al borde para que el número siga dentro del
 * rango cuando pase el tiempo: la ventana de la métrica se mueve con el
 * día de hoy, así que un 61 % de hoy puede ser un 58 % el mes que viene.
 */
const RETENCION_OBJETIVO = 0.7;

/** Los apellidos de los que se fueron. Distintos de los de la demo. */
const NOMBRES = [
  "Alvarado Picado",
  "Bermúdez Soto",
  "Calderón Vega",
  "Delgado Mora",
  "Esquivel Ruiz",
  "Fallas Quirós",
  "Gamboa Arias",
  "Herrera Zúñiga",
  "Ibarra Campos",
  "Jiménez Brenes",
  "Lizano Montero",
  "Madrigal Solís",
  "Navarro Pérez",
  "Obando Lobo",
  "Pacheco Rojas",
  "Quesada Marín",
  "Ramírez Cordero",
  "Salazar Ulloa",
  "Trejos Garita",
  "Ugalde Mena",
  "Vindas Chacón",
  "Zamora Alfaro",
  "Acuña Villalobos",
  "Blanco Segura",
  "Castro Fonseca",
  "Dinarte Araya",
  "Elizondo Pana",
  "Fuentes Carvajal",
  "Granados Sibaja",
  "Hidalgo Barrantes",
];

const MASCOTAS = [
  ["Nube", "Canino"],
  ["Tigre", "Felino"],
  ["Mango", "Canino"],
  ["Pelusa", "Felino"],
  ["Rocky", "Canino"],
  ["Lili", "Felino"],
] as const;

/** Azar reproducible: la misma semilla da los mismos clientes. */
function azar(semilla: number) {
  let s = semilla;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

async function retencion(tenantId: string): Promise<{ antes: number; siguen: number }> {
  const r = await pool.query<{ antes: number; siguen: number }>(
    `WITH antes AS (
       SELECT DISTINCT pa.propietario_id AS id
         FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
          AND a.cerrada_en::date BETWEEN CURRENT_DATE - interval '24 months'
                                     AND CURRENT_DATE - interval '12 months'
     ),
     sigue AS (
       SELECT DISTINCT pa.propietario_id AS id
         FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
        WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
          AND a.cerrada_en::date > CURRENT_DATE - interval '12 months'
     )
     SELECT (SELECT count(*) FROM antes)::int AS antes,
            (SELECT count(*) FROM antes WHERE id IN (SELECT id FROM sigue))::int AS siguen`,
    [tenantId]
  );
  return r.rows[0];
}

async function main() {
  exigirEntornoDeDesarrollo("demo_clientes_que_se_fueron");

  const pedido = process.argv[2];
  const t = await pool.query<{ id: string; nombre: string }>(
    pedido
      ? `SELECT id, nombre FROM tenants WHERE id = $1 AND es_demostracion`
      : `SELECT id, nombre FROM tenants WHERE es_demostracion ORDER BY creado_en LIMIT 1`,
    pedido ? [pedido] : []
  );
  if (t.rows.length === 0) {
    console.error(
      "No hay clínica de demostración (`tenants.es_demostracion`). Este script no escribe en una clínica real."
    );
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre}`);

  const antesDeTodo = await retencion(tenantId);
  console.log(
    `  retención actual: ${antesDeTodo.siguen}/${antesDeTodo.antes} = ` +
      `${antesDeTodo.antes > 0 ? ((antesDeTodo.siguen / antesDeTodo.antes) * 100).toFixed(1) : "—"}%`
  );

  // CUÁNTOS FALTAN. Si `siguen` son los que volvieron y queremos que
  // sean el 70 % del total de la cohorte, la cohorte tiene que llegar a
  // `siguen / 0.7`. Los que agregamos NO vuelven, así que cada uno suma
  // al denominador y no al numerador.
  const cohorteObjetivo = Math.round(antesDeTodo.siguen / RETENCION_OBJETIVO);
  const faltan = Math.max(0, cohorteObjetivo - antesDeTodo.antes);
  if (faltan === 0) {
    console.log("  ya está en el objetivo o por debajo: no se agrega nada.");
    await pool.end();
    return;
  }
  if (faltan > NOMBRES.length) {
    console.log(
      `  faltan ${faltan} y la lista de nombres tiene ${NOMBRES.length}: se agregan ${NOMBRES.length} ` +
        `y hay que correrlo otra vez tras ampliar la lista.`
    );
  }
  const aCrear = Math.min(faltan, NOMBRES.length);
  console.log(`  cohorte objetivo ${cohorteObjetivo}: se crean ${aCrear} cliente(s) que se fueron.`);

  const medico = (
    await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
      [tenantId]
    )
  ).rows[0];
  if (!medico) {
    console.error("La clínica de demostración no tiene médicos.");
    process.exit(1);
  }

  const rnd = azar(20261130);
  let creados = 0;
  let salteados = 0;
  let atenciones = 0;

  for (let i = 0; i < aCrear; i++) {
    const nombre = `${PREFIJO} ${NOMBRES[i]}`;
    const ya = await pool.query<{ id: string }>(
      `SELECT id FROM propietarios WHERE tenant_id = $1 AND nombre = $2`,
      [tenantId, nombre]
    );
    if (ya.rows.length > 0) {
      salteados++;
      continue;
    }

    await conAlcanceTenant(tenantId, async (db) => {
      const propietario = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email, creado_en)
           VALUES ($1, $2, $3, $4, now() - interval '30 months') RETURNING id`,
          [
            tenantId,
            nombre,
            `6${String(1000000 + i * 37).slice(0, 7)}`,
            `ex${i}@demostracion.test`,
          ]
        )
      ).rows[0].id;

      const [mascota, especie] = MASCOTAS[i % MASCOTAS.length];
      const paciente = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente,
                                  fecha_nacimiento, sexo, creado_en)
           VALUES ($1,$2,$3,$4,
                   (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1),
                   CURRENT_DATE - interval '6 years', $5, now() - interval '30 months')
           RETURNING id`,
          [tenantId, propietario, `${mascota} ${i + 1}`, especie, i % 2 === 0 ? "macho" : "hembra"]
        )
      ).rows[0].id;

      // CUATRO VISITAS, espaciadas unos dos meses, TODAS entre hace 24 y
      // hace 13 meses. Cuatro y no una por dos razones: con menos de
      // tres visitas el indicador de riesgo del 14 responde «sin
      // historial» —que es correcto, pero no es lo que se quiere
      // mostrar—, y un cliente que vino una sola vez no es «se fue», es
      // «pasó una vez».
      const meses = [23, 21, 19, 15].map((m) => m - Math.floor(rnd() * 2));
      for (const atras of meses) {
        const dia = 3 + Math.floor(rnd() * 24);
        const cita = (
          await db.query<{ id: string }>(
            `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                                duracion_minutos, estado, motivo_consulta, creado_en)
             VALUES ($1,$2,$3,
                     (date_trunc('month', CURRENT_DATE - ($4::int || ' months')::interval)
                        + ($5::int || ' days')::interval)::date,
                     '10:00','10:30',30,'completada','Control',
                     now() - ($4::int || ' months')::interval)
             RETURNING id`,
            [tenantId, paciente, medico.id, atras, dia]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO atenciones (tenant_id, cita_id, paciente_id, medico_id, estado,
                                   motivo_consulta, creado_en, cerrada_en)
           VALUES ($1,$2,$3,$4,'cerrada','Control',
                   now() - ($5::int || ' months')::interval,
                   now() - ($5::int || ' months')::interval)`,
          [tenantId, cita, paciente, medico.id, atras]
        );
        atenciones++;
      }
      creados++;
    });
  }

  const despues = await retencion(tenantId);
  console.log(
    `\n${creados} cliente(s) creados, ${salteados} ya existían, ${atenciones} atenciones cerradas.`
  );
  console.log(
    `  retención ahora: ${despues.siguen}/${despues.antes} = ` +
      `${despues.antes > 0 ? ((despues.siguen / despues.antes) * 100).toFixed(1) : "—"}%`
  );
  const pct = despues.antes > 0 ? despues.siguen / despues.antes : 0;
  if (pct < 0.6 || pct > 0.75) {
    console.log(
      `  AVISO: quedó fuera del 60-75 % que pide el §1. Revise si hay clientes nuevos ` +
        `en la cohorte desde la última corrida.`
    );
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
