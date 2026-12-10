// LOS REPORTES BÁSICOS DICEN LA VERDAD — cola C, punto 28.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_reportes_basicos.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// CÓMO SE VERIFICA UN REPORTE
// ---------------------------------------------------------------------
//
// El prompt lo pide así y es la única forma que sirve: **el total del
// reporte contra una consulta independiente sobre los mismos datos**.
// Comparar el reporte consigo mismo no prueba nada, y fijar el número
// esperado a mano solo prueba que alguien lo escribió bien una vez.
//
// Acá la independencia es real: los datos se siembran con montos
// conocidos (₡10 000 + ₡5 000 + ₡3 000), así que la suma esperada se
// conoce **sin consultar la base**, y además se compara contra un
// `SELECT sum(...)` escrito aparte.
//
// ---------------------------------------------------------------------
// Y LAS TRAMPAS PROPIAS DE ESTOS TRES
// ---------------------------------------------------------------------
//
//   · el ticket promedio del período NO es el promedio de los promedios;
//   · «vacunas aplicadas» cuenta TODAS las aplicaciones, no las
//     vigentes: si leyera `preventivos_vigentes`, un reporte de
//     noviembre mostraría menos vacunas de las que se pusieron;
//   · «preventivos vencidos» sí lee la vista, que es la única definición
//     de qué cuenta, y solo pacientes activos;
//   · una venta ANULADA no entra en las ventas.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { PERMISO, REPORTES_BASICOS, reporteBasico } from "../reportes/basicos";
import { ZONA_POR_OMISION, fechaHoyEnZona } from "../fecha";
import { olvidarPoliticas } from "../clinica/politicas";
import { aExcel, aPdf } from "../exportacion/tabla";

const PREFIJO = "probe-reportes";
/**
 * EL DÍA DE LA CLÍNICA, no el de UTC.
 *
 * `new Date().toISOString()` da la fecha en UTC, que en Costa Rica cambia
 * a las 18:00: después de esa hora las aserciones de «vencido hace 40
 * días» daban 41. Es el mismo D-010/D-011 que ya se corrigió en el
 * código; un verificador con la fecha en UTC lo reintroduce.
 */
const HOY = fechaHoyEnZona(ZONA_POR_OMISION);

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
  exigirEntornoDeDesarrollo("verificar_reportes_basicos");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado, password_hash)
       VALUES ($1,'Reportes de prueba',$2,false,true,'activo','sin-login')
       RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      let seq = 0;
      const propietarioId = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,'Cliente de prueba','88887777') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const pacienteId = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
           VALUES ($1,$2,9100,'Mascota de prueba','canino','activo') RETURNING id`,
          [tenantId, propietarioId]
        )
      ).rows[0].id;

      /** Una venta cobrada en un día, con su cargo. */
      const venta = async (dia: string, monto: number, anulada = false) => {
        seq += 1;
        const cuentaId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, propietario_id, numero, estado, abierta_en, cerrada_en)
             VALUES ($1,$2,$3,$4,$5::timestamptz,$5::timestamptz) RETURNING id`,
            [
              tenantId,
              propietarioId,
              9100 + seq,
              anulada ? "anulada" : "cobrada",
              `${dia}T15:00:00Z`,
            ]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
              linea_negocio, creado_en)
           VALUES ($1,$2,'manual','Consulta',1,$3,'consulta',$4::timestamptz)`,
          [tenantId, cuentaId, monto, `${dia}T15:00:00Z`]
        );
      };

      // ============================================================
      console.log("\n=== 1. Ventas por período: el total contra una suma aparte ===");
      await venta("2026-11-03", 10000);
      await venta("2026-11-03", 5000);
      await venta("2026-11-20", 3000);
      // Una anulada de ₡90 000: NO tiene que entrar.
      await venta("2026-11-21", 90000, true);

      const r1 = await reporteBasico(db, tenantId, "ventas-por-periodo", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
        agrupar: "dia",
      });
      const sumaDelReporte = r1.filas.reduce((a, f) => a + Number(f.ingresos), 0);

      // LA CONSULTA INDEPENDIENTE. Escrita acá, sin las constantes del
      // reporte: si las compartiera, las dos tendrían el mismo error.
      const aparte = await db.query<{ suma: string; cuentas: string }>(
        `SELECT COALESCE(sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento,0)), 0)::text
                  AS suma,
                count(DISTINCT c.cuenta_id)::text AS cuentas
           FROM vta_cargos c
           JOIN vta_cuentas cu ON cu.id = c.cuenta_id
          WHERE c.tenant_id = $1
            AND c.anulado_en IS NULL
            AND cu.estado <> 'anulada'
            AND (c.creado_en AT TIME ZONE 'America/Costa_Rica')::date
                BETWEEN '2026-11-01' AND '2026-11-30'`,
        [tenantId]
      );
      assert(
        sumaDelReporte === Number(aparte.rows[0].suma),
        "EL TOTAL DEL REPORTE ES EL DE LA CONSULTA INDEPENDIENTE",
        { reporte: sumaDelReporte, aparte: aparte.rows[0].suma }
      );
      assert(
        sumaDelReporte === 18000,
        "y son los ₡18 000 sembrados: la anulada de ₡90 000 NO entra",
        sumaDelReporte
      );
      assert(
        r1.filas.length === 2,
        "dos días con venta, no cuatro: agrupa de verdad",
        r1.filas.map((f) => f.periodo)
      );
      const dia3 = r1.filas.find((f) => f.periodo === "2026-11-03");
      assert(
        Number(dia3?.cuentas) === 2 && Number(dia3?.ingresos) === 15000,
        "el día con dos ventas suma las dos y cuenta dos cuentas",
        dia3
      );
      assert(
        Number(dia3?.ticket) === 7500,
        "y su ticket es 15 000 / 2",
        dia3?.ticket
      );
      // EL PROMEDIO DEL PERÍODO NO ES EL PROMEDIO DE LOS PROMEDIOS.
      // Los tickets por día son 7 500 y 3 000: su promedio es 5 250, y
      // el ticket del período es 18 000 / 3 = 6 000.
      const ticketTotal = r1.totales?.find((t) => t.etiqueta === "Ticket promedio");
      assert(
        Number(ticketTotal?.valor) === 6000,
        "EL TICKET DEL PERÍODO SE CALCULA SOBRE LOS TOTALES (6 000), no promediando los días (5 250)",
        ticketTotal?.valor
      );

      console.log("\n=== 2. Agrupar por mes junta lo que por día separa ===");
      const porMes = await reporteBasico(db, tenantId, "ventas-por-periodo", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
        agrupar: "mes",
      });
      assert(
        porMes.filas.length === 1 && Number(porMes.filas[0].ingresos) === 18000,
        "una sola fila con el total del mes",
        porMes.filas
      );

      // ============================================================
      console.log("\n=== 3. Vacunas aplicadas: TODAS, no solo las vigentes ===");
      // Dos rabias: la vieja y la nueva. `preventivos_vigentes` deja
      // UNA —la que ninguna posterior cubre—; el reporte de aplicadas
      // tiene que contar las DOS.
      for (const [fecha, proxima] of [
        ["2025-11-01", "2026-11-01"],
        ["2026-11-05", "2027-11-05"],
      ]) {
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, vacuna, origen_sistema,
              fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
           VALUES ($1,$2,'vacunacion','Rabia','verificador',$3::date,$4::date,$5)`,
          [tenantId, pacienteId, fecha, proxima, personaId]
        );
      }
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, subtipo_desparasitacion, origen_sistema,
            fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
         VALUES ($1,$2,'desparasitacion','interna','verificador',
                 '2026-11-10'::date,'2027-02-10'::date,$3)`,
        [tenantId, pacienteId, personaId]
      );

      const aplicadas = await reporteBasico(db, tenantId, "preventivos-aplicados", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      assert(
        aplicadas.filas.length === 2,
        "noviembre tiene 2 aplicaciones (una vacuna y una desparasitación)",
        aplicadas.filas.map((f) => `${f.fecha} ${f.que}`)
      );
      const vigentes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes
          WHERE tenant_id = $1 AND tipo = 'vacunacion'`,
        [tenantId]
      );
      assert(
        Number(vigentes.rows[0].n) === 1,
        "y la vista de vigentes deja UNA rabia: son dos preguntas distintas",
        vigentes.rows[0].n
      );
      const soloVacunas = await reporteBasico(db, tenantId, "preventivos-aplicados", {
        desde: "2025-01-01",
        hasta: "2026-12-31",
        tipo: "vacunacion",
      });
      assert(
        soloVacunas.filas.length === 2 && soloVacunas.filas.every((f) => f.tipo === "Vacuna"),
        "el filtro por tipo trae las DOS rabias y ninguna desparasitación",
        soloVacunas.filas.map((f) => f.tipo)
      );
      assert(
        soloVacunas.filas[0].quien === "Reportes de prueba",
        "y dice quién la registró",
        soloVacunas.filas[0].quien
      );

      // ============================================================
      console.log("\n=== 4. Preventivos vencidos y por vencer ===");

      // UNO VENCIDO DE VERDAD Y UNO POR VENCER.
      //
      // Sin esto la comparación daba 0 contra 0, que es la aserción vacua
      // que pasa igual con el reporte roto. Las fechas son relativas a
      // HOY para que el caso exista cualquier día que corra, y van en
      // otro paciente para no pisar las rabias del bloque anterior.
      const atrasado = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
           VALUES ($1,$2,9200,'Mascota con vacunas atrasadas','felino','activo') RETURNING id`,
          [tenantId, propietarioId]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, vacuna, origen_sistema,
            fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
         VALUES
           ($1,$2,'vacunacion','Triple felina','verificador',
            $3::date - 405, $3::date - 40, $4),
           ($1,$2,'vacunacion','Leucemia felina','verificador',
            $3::date - 345, $3::date + 20, $4)`,
        [tenantId, atrasado, HOY, personaId]
      );

      const pendientes = await reporteBasico(db, tenantId, "preventivos-pendientes", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      // La rabia vigente vence en 2027 (lejos) y la desparasitación en
      // febrero de 2027. Con el tope de 60 días, hoy (diciembre) la
      // desparasitación todavía no entra; la rabia tampoco.
      const esperadas = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes
          WHERE tenant_id = $1
            AND fecha_proxima_recomendada IS NOT NULL
            AND fecha_proxima_recomendada <= $2::date + 60`,
        [tenantId, HOY]
      );
      assert(
        pendientes.filas.length === Number(esperadas.rows[0].n),
        "trae exactamente los que la vista dice que están vencidos o por vencer en 60 días",
        { reporte: pendientes.filas.length, aparte: esperadas.rows[0].n }
      );
      assert(
        pendientes.filas.length === 2,
        "Y NO SON CERO: hay uno vencido y uno por vencer sembrados a propósito",
        pendientes.filas.map((f) => `${f.estado} ${f.que} ${f.dias}d`)
      );
      const vencido = pendientes.filas.find((f) => f.estado === "Vencido");
      const porVencer = pendientes.filas.find((f) => f.estado === "Por vencer");
      assert(
        Number(vencido?.dias) === -40,
        "el vencido dice −40 días, y el SIGNO es lo que lo distingue del otro",
        vencido?.dias
      );
      assert(
        Number(porVencer?.dias) === 20,
        "y el que toca en 20 días lo dice en positivo",
        porVencer?.dias
      );
      assert(
        vencido?.telefono === "88887777",
        "con el teléfono del cliente, que es para lo que se abre este reporte",
        vencido?.telefono
      );
      assert(
        pendientes.filas[0].estado === "Vencido",
        "y el vencido va primero: la lista está ordenada por cuándo tocaba",
        pendientes.filas.map((f) => f.vence)
      );
      assert(
        pendientes.totales?.find((t) => t.etiqueta === "Vencidos")?.valor === "1" &&
          pendientes.totales?.find((t) => t.etiqueta === "Por vencer en 60 días")?.valor === "1",
        "los totales separan vencidos de por vencer",
        pendientes.totales
      );
      assert(
        pendientes.nota?.includes("no usa el rango de fechas") === true,
        "Y LO DICE: es la foto de hoy, no del período, así que el selector no está roto",
        pendientes.nota?.slice(0, 40)
      );

      // Un paciente dado de baja NO aparece: la vista ya lo filtra, y
      // esta aserción es la que avisaría si alguien la cambiara.
      await db.query(`UPDATE pacientes SET estado = 'fallecido' WHERE id = $1`, [atrasado]);
      const sinBaja = await reporteBasico(db, tenantId, "preventivos-pendientes", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      assert(
        sinBaja.filas.length === 0,
        "DAR DE BAJA AL PACIENTE lo saca de los pendientes: de 2 filas a 0",
        sinBaja.filas.length
      );
      await db.query(`UPDATE pacientes SET estado = 'activo' WHERE id = $1`, [atrasado]);

      // ============================================================
      console.log("\n=== 4b. Clientes que no regresan (★ 14) ===");
      // ============================================================
      //
      // LA DEFINICIÓN LA FIJÓ MIGUEL y tiene tres condiciones. Un
      // reporte así no se verifica comprobando que trae a alguien: se
      // verifica comprobando que **deja afuera** a los tres que no
      // deben entrar. Si solo se afirma «trae al que dejó de venir», un
      // reporte que trae a todo el fichero también pasa.
      //
      // Se siembran cuatro clientes:
      //
      //   A — dos visitas, la última hace 2 años, mascota activa  → ENTRA
      //   B — UNA sola visita, hace 2 años, mascota activa        → no
      //   C — dos visitas, la última hace 2 años, mascota FALLECIDA → no
      //   D — dos visitas, una de ellas el mes pasado             → no
      const hace = (dias: number) => `(now() - interval '${dias} days')`;
      const clienteCon = async (
        nombre: string,
        estadoMascota: string,
        visitas: number[]
      ): Promise<string> => {
        const prop = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono)
             VALUES ($1,$2,'60109999') RETURNING id`,
            [tenantId, nombre]
          )
        ).rows[0].id;
        seq += 1;
        const pac = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
             VALUES ($1,$2,$3,$4,'canino',$5) RETURNING id`,
            [tenantId, prop, 9300 + seq, `${nombre} mascota`, estadoMascota]
          )
        ).rows[0].id;
        // Cada visita es una CUENTA no anulada: alcanza para contar como
        // visita y no exige abrir una atención con su médico.
        for (const dias of visitas) {
          seq += 1;
          await db.query(
            `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, estado, abierta_en)
             VALUES ($1,$2,$3,'cobrada',${hace(dias)})`,
            [tenantId, 9300 + seq, prop]
          );
        }
        return pac;
      };

      await clienteCon("Perdido Ana", "activo", [730, 800]);
      await clienteCon("Una sola vez Beto", "activo", [730]);
      const mascotaDeCarla = await clienteCon("Mascota muerta Carla", "activo", [730, 800]);
      await db.query(`UPDATE pacientes SET estado = 'fallecido' WHERE id = $1`, [mascotaDeCarla]);
      await clienteCon("Sigue viniendo Dora", "activo", [730, 30]);

      const noRegresan = await reporteBasico(db, tenantId, "clientes-que-no-regresan", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      const nombres = noRegresan.filas.map((f) => String(f.cliente));
      assert(
        nombres.includes("Perdido Ana"),
        "ENTRA quien tenía dos visitas, mascota activa y no viene hace dos años",
        nombres
      );
      assert(
        !nombres.includes("Una sola vez Beto"),
        "NO entra quien vino una sola vez: nunca fue un cliente habitual"
      );
      assert(
        !nombres.includes("Mascota muerta Carla"),
        "NO entra quien no tiene ninguna mascota activa: no hay a quién traer"
      );
      assert(
        !nombres.includes("Sigue viniendo Dora"),
        "NO entra quien vino el mes pasado, aunque tenga una visita vieja"
      );
      const ana = noRegresan.filas.find((f) => f.cliente === "Perdido Ana");
      assert(
        Number(ana?.visitas) === 2,
        "y dice cuántas visitas tenía en su historia",
        ana?.visitas
      );
      assert(
        Number(ana?.meses_sin_venir) === 24,
        "los meses sin venir son meses de calendario, no días entre 30",
        ana?.meses_sin_venir
      );
      assert(
        ana?.telefono === "60109999",
        "con el teléfono, que es para lo que se abre esta lista",
        ana?.telefono
      );

      // LA POLÍTICA MANDA DE VERDAD. Con el corte en 36 meses, quien no
      // viene hace 24 deja de aparecer. Sin esta aserción, «configurable
      // en Políticas» sería una frase: el reporte podría tener el 12
      // escrito y nadie se enteraría.
      await db.query(
        `INSERT INTO tenant_politicas (tenant_id, clave, valor)
         VALUES ($1,'retencion.meses_sin_volver','36')
         ON CONFLICT (tenant_id, clave) WHERE rol IS NULL
         DO UPDATE SET valor = EXCLUDED.valor`,
        [tenantId]
      );
      olvidarPoliticas(tenantId);
      const con36 = await reporteBasico(db, tenantId, "clientes-que-no-regresan", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      assert(
        !con36.filas.some((f) => f.cliente === "Perdido Ana"),
        "CON EL CORTE EN 36 MESES, el de 24 meses ya no aparece: la política manda",
        con36.filas.length
      );
      assert(
        con36.nota?.includes("36 meses") === true,
        "y la nota del reporte dice el número de la clínica, no uno fijo",
        con36.nota?.slice(0, 80)
      );
      await db.query(
        `DELETE FROM tenant_politicas WHERE tenant_id = $1 AND clave = 'retencion.meses_sin_volver'`,
        [tenantId]
      );
      olvidarPoliticas(tenantId);

      // ============================================================
      console.log("\n=== 5. Cada reporte declara su permiso, y se exporta ===");
      // EL PERMISO TIENE QUE EXISTIR EN EL CATÁLOGO, no solo estar
      // escrito.
      //
      // La versión anterior de esta aserción miraba que el valor fuera
      // una cadena no vacía, y pasó con `ventas.reportes_ver`, que no
      // existe: un permiso inventado no se lo puede dar nadie, así que
      // el reporte no aparecía en el catálogo para NINGUNA persona y la
      // ruta habría respondido 403 para siempre. Lo encontró el
      // navegador. Comparar contra `permisos.codigo` es mirar la
      // propiedad; mirar que la cadena no esté vacía era mirar el
      // literal.
      const catalogo = new Set(
        (
          await db.query<{ codigo: string }>(`SELECT codigo FROM permisos`)
        ).rows.map((f) => f.codigo)
      );
      for (const cual of REPORTES_BASICOS) {
        assert(
          catalogo.has(PERMISO[cual]),
          `«${cual}» pide un permiso QUE EXISTE en el catálogo (${PERMISO[cual]})`
        );
      }
      const paraExportar = await reporteBasico(db, tenantId, "ventas-por-periodo", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
        agrupar: "dia",
      });
      const tabla = {
        titulo: paraExportar.titulo,
        subtitulo: "Del 2026-11-01 al 2026-11-30",
        columnas: paraExportar.columnas,
        filas: paraExportar.filas,
        aviso: paraExportar.nota,
      };
      // CADA FILA CON UNA IDENTIDAD PROPIA Y ÚNICA.
      //
      // La pantalla usaba la fila entera como clave de React y dos filas
      // idénticas —que en un reporte existen: dos aplicaciones del mismo
      // producto al mismo paciente con la misma fecha próxima— chocaban,
      // con el riesgo de que una se dejara de dibujar. Lo encontró la
      // consola del navegador. Esta aserción es la que avisa si alguien
      // saca `_fila`.
      const conRepetidas = await reporteBasico(db, tenantId, "preventivos-aplicados", {
        desde: "2026-11-01",
        hasta: "2026-11-30",
      });
      const identidades = conRepetidas.filas.map((f) => f._fila);
      assert(
        identidades.every((x) => typeof x === "string" && x !== "") &&
          new Set(identidades).size === identidades.length,
        "cada fila del reporte trae una identidad propia y única (`_fila`)",
        identidades
      );
      assert(
        !paraExportar.columnas.some((c) => c.clave === "_fila"),
        "y esa identidad NO es una columna: no se ve en la tabla ni en los archivos",
        paraExportar.columnas.map((c) => c.clave)
      );

      const excel = aExcel(tabla, {});
      const pdf = await aPdf(tabla, {});
      assert(excel.length > 1000, "el Excel sale y tiene cuerpo", excel.length);
      assert(
        pdf.length > 1000 && pdf.subarray(0, 4).toString() === "%PDF",
        "y el PDF es un PDF de verdad",
        { bytes: pdf.length, cabecera: pdf.subarray(0, 4).toString() }
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
