// Verificador: LO IMPORTADO SE VE EN LA FICHA, Y SE CRUZA BIEN.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_preventivos_importados.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LOS DOS DEFECTOS QUE CUBRE
// ---------------------------------------------------------------------
//
//   1. **Lo importado no se veía.** 3 064 preventivos cargados y cero
//      eventos en la línea de tiempo: las pestañas Vacunas y
//      Desparasitaciones del paciente decían «Nada registrado de este
//      tipo» con los datos adentro de la base.
//   2. **Las aplicaciones sin mascota.** 2 755 quedaron por asignar
//      porque el cliente tenía varias mascotas y el cruce original solo
//      sabía dos reglas.
//
// LA CLÍNICA DE ESTA PRUEBA SE ARMA A MANO, con un caso por regla de la
// cascada. No alcanza con «la cascada resolvió muchas»: hay que saber
// QUÉ regla resolvió cada una, porque son de confianza distinta y el
// informe las reporta por separado.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  contarEventosFaltantes,
  registrarEventosDeLoImportado,
} from "../migracion/eventosDeLoImportado";
import { recruzar } from "../migracion/recruzarAplicaciones";
import { claveDeOrigen } from "../migracion/lectores";
import { normalizarItem } from "../migracion/etapa2";
import { lineaDeTiempo } from "../expediente/resumen";

const PREFIJO = "probe-preventivos-imp";
/** El día fijo de la prueba: con «hoy» real, las fechas se salen de la ventana. */
const HOY = "2026-12-01";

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

async function main() {
  exigirEntornoDeDesarrollo("verificar_preventivos_importados");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // -------------------------------------------------------------
      // La clínica de prueba, con un caso por regla
      // -------------------------------------------------------------
      const cliente = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,$2) RETURNING id`,
            [tenantId, nombre]
          )
        ).rows[0].id;
      let expediente = 0;
      const mascota = async (duenoId: string, nombre: string, especie: string) => {
        expediente += 1;
        return (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [tenantId, duenoId, nombre, especie, String(900000 + expediente)]
          )
        ).rows[0].id;
      };
      /** Una venta importada con una línea. */
      const venta = async (duenoId: string, fecha: string, descripcion: string, n: number) => {
        const c = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, numero, propietario_id, estado, abierta_en, cerrada_en,
                origen_sistema, origen_id)
             VALUES ($1,$2,$3,'cobrada',$4::date,$4::date,'digital_vet',$5) RETURNING id`,
            [tenantId, 900000 + n, duenoId, fecha, `probe-doc-${n}`]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario)
           VALUES ($1,$2,'mostrador',$3,1,1000)`,
          [tenantId, c, descripcion]
        );
      };

      // CASO 1 — una sola mascota.
      const c1 = await cliente(`${PREFIJO} Uno`);
      const m1 = await mascota(c1, "Solo", "canino");
      await venta(c1, "2026-11-02", "VACUNA MULTIPLE", 1);

      // CASO 2 — dos mascotas, una sola de la especie de la vacuna.
      const c2 = await cliente(`${PREFIJO} Dos`);
      const perro2 = await mascota(c2, "Rocco", "canino");
      await mascota(c2, "Misu", "felino");
      await venta(c2, "2026-11-03", "VACUNA TRIVALENTE FELINA", 2);

      // CASO 3 — dos del mismo tipo; una tuvo consulta dos días antes.
      const c3 = await cliente(`${PREFIJO} Tres`);
      const conConsulta = await mascota(c3, "Nube", "canino");
      await mascota(c3, "Trueno", "canino");
      await db.query(
        `INSERT INTO atenciones (tenant_id, paciente_id, estado, creado_en, nota_medica,
                                 origen_sistema, origen_id)
         VALUES ($1,$2,'cerrada','2026-11-08','control anual','digital_vet','probe-at-3')`,
        [tenantId, conConsulta]
      );
      await venta(c3, "2026-11-10", "VACUNA ANUAL", 3);

      // CASO 4 — dos del mismo tipo; el nombre está en la descripción.
      const c4 = await cliente(`${PREFIJO} Cuatro`);
      const nombrada = await mascota(c4, "Pelusa", "canino");
      await mascota(c4, "Bruno", "canino");
      await venta(c4, "2026-11-12", "VACUNA MULTIPLE PELUSA", 4);

      // CASO 5 — dos del mismo tipo; una ya tiene esa serie.
      const c5 = await cliente(`${PREFIJO} Cinco`);
      const conSerie = await mascota(c5, "Luna", "canino");
      await mascota(c5, "Sol", "canino");
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, historico, origen_sistema, origen_id)
         VALUES ($1,$2,'vacunacion','2025-11-20','2026-11-20','vacuna contra la tos',true,
                 'digital_vet','probe-cp-5')`,
        [tenantId, conSerie]
      );
      await venta(c5, "2026-11-15", "VACUNA CONTRA LA TOS", 5);

      // CASO 6 — dos del mismo tipo y nada que las distinga.
      const c6 = await cliente(`${PREFIJO} Seis`);
      await mascota(c6, "Kira", "canino");
      await mascota(c6, "Toby", "canino");
      await venta(c6, "2026-11-18", "VACUNA MULTIPLE", 6);

      // CASO 7 — cliente SIN ninguna mascota.
      const c7 = await cliente(`${PREFIJO} Siete`);
      await venta(c7, "2026-11-20", "VACUNA MULTIPLE", 7);

      // =============================================================
      console.log("\n1. El ensayo en vacío no escribe nada");
      // =============================================================
      const antes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      const ensayo = await recruzar(db, tenantId, { meses: 18, hoy: HOY });
      const despuesDelEnsayo = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      assert(
        antes.rows[0].n === despuesDelEnsayo.rows[0].n,
        "el ensayo no escribió ni una fila",
        { antes: antes.rows[0].n, despues: despuesDelEnsayo.rows[0].n }
      );
      assert(ensayo.total === 7, "encontró las 7 aplicaciones de la ventana", ensayo.total);
      assert(
        ensayo.deClientesSinMascota === 1 && ensayo.clientesSinMascota === 1,
        "y vio al cliente sin ninguna mascota",
        { aplicaciones: ensayo.deClientesSinMascota, clientes: ensayo.clientesSinMascota }
      );

      // =============================================================
      console.log("\n2. La cascada: cada regla resuelve SU caso");
      // =============================================================
      assert(ensayo.porRegla.unica_mascota === 1, "1 · una sola mascota", ensayo.porRegla);
      assert(
        ensayo.porRegla.unica_de_la_especie === 1,
        "2 · una sola de la especie de la vacuna",
        ensayo.porRegla
      );
      assert(
        ensayo.porRegla.consulta_cercana === 1,
        "3 · consulta el mismo día o 3 días antes",
        ensayo.porRegla
      );
      assert(
        ensayo.porRegla.nombre_en_el_texto === 1,
        "4 · el nombre de la mascota en el texto",
        ensayo.porRegla
      );
      assert(ensayo.porRegla.serie_previa === 1, "5 · la serie previa", ensayo.porRegla);
      assert(
        ensayo.sinResolver === 1,
        "y la que no se puede distinguir NO se asigna al azar: queda en la cola",
        ensayo.sinResolver
      );

      // =============================================================
      console.log("\n3. Aplicado: se escribe, y el paciente lo ve");
      // =============================================================
      const aplicado = await recruzar(db, tenantId, { meses: 18, hoy: HOY, aplicar: true });
      const cargados = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE tenant_id = $1 AND origen_id LIKE 'probe-cp-%' = false`,
        [tenantId]
      );
      assert(Number(cargados.rows[0].n) >= 5, "quedaron cargados", cargados.rows[0].n);

      const deSolo = await lineaDeTiempo(db, m1, { tipo: "vacuna" });
      assert(deSolo.length === 1, "la pestaña Vacunas de «Solo» muestra la suya", deSolo.length);
      const dePerro2 = await lineaDeTiempo(db, perro2, { tipo: "vacuna" });
      assert(
        dePerro2.length === 0,
        "y la vacuna felina NO se le puso al perro",
        dePerro2.length
      );

      // =============================================================
      console.log("\n3 bis. La clave de origen es LA MISMA que usó la carga");
      // =============================================================
      //
      // POR QUÉ ESTA ASERCIÓN EXISTE: el primer ensayo contra producción
      // dijo «ya estaban asignadas: 0» con 683 preventivos ya cargados
      // en esa ventana. El recruce estaba armando la clave con el id
      // del cargo y la carga la había armado con el número de documento
      // del sistema anterior, así que el `ON CONFLICT` no enganchaba:
      // aplicarlo habría duplicado 508 aplicaciones.
      //
      // Se simula exactamente eso: un preventivo cargado por el 21b, con
      // SU clave, y una venta que lo representa. El recruce tiene que
      // reconocerlo como ya asignado y no tocarlo.
      const cYa = await cliente(`${PREFIJO} Ocho`);
      const mYa = await mascota(cYa, "Repetida", "canino");
      await venta(cYa, "2026-11-25", "VACUNA MULTIPLE", 8);
      // La medida de referencia: con la venta cargada y SIN el
      // preventivo, esta no cuenta como ya asignada.
      const base = (await recruzar(db, tenantId, { meses: 18, hoy: HOY })).yaAsignadas;
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, historico, origen_sistema, origen_id)
         VALUES ($1,$2,'vacunacion','2026-11-25','2027-11-25','VACUNA MULTIPLE',true,
                 'digital_vet',$3)`,
        [tenantId, mYa, claveDeOrigen("probe-doc-8", normalizarItem("VACUNA MULTIPLE"), 0)]
      );
      const conRepetida = await recruzar(db, tenantId, { meses: 18, hoy: HOY });
      assert(
        conRepetida.yaAsignadas === base + 1,
        "el recruce reconoce la que ya cargó el 21b por su clave de origen",
        { antes: base, despues: conRepetida.yaAsignadas }
      );
      const antesDeLaRepetida = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      await recruzar(db, tenantId, { meses: 18, hoy: HOY, aplicar: true });
      const despuesDeLaRepetida = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      assert(
        antesDeLaRepetida.rows[0].n === despuesDeLaRepetida.rows[0].n,
        "y aplicando no la vuelve a crear",
        { antes: antesDeLaRepetida.rows[0].n, despues: despuesDeLaRepetida.rows[0].n }
      );

      // =============================================================
      console.log("\n4. Correrlo dos veces no duplica");
      // =============================================================
      const antesDeRepetir = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      await recruzar(db, tenantId, { meses: 18, hoy: HOY, aplicar: true });
      const despuesDeRepetir = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      );
      assert(
        antesDeRepetir.rows[0].n === despuesDeRepetir.rows[0].n,
        "la segunda corrida no agregó nada",
        { antes: antesDeRepetir.rows[0].n, despues: despuesDeRepetir.rows[0].n }
      );
      const eventos = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_interacciones
          WHERE tenant_id = $1 AND tipo IN ('vacuna_aplicada','desparasitacion')`,
        [tenantId]
      );
      assert(
        Number(eventos.rows[0].n) === Number(aplicado.porRegla.unica_mascota) +
          aplicado.porRegla.unica_de_la_especie +
          aplicado.porRegla.consulta_cercana +
          aplicado.porRegla.nombre_en_el_texto +
          aplicado.porRegla.serie_previa,
        "hay un evento por aplicación asignada, ni uno más",
        eventos.rows[0].n
      );

      // =============================================================
      console.log("\n5. El relleno de eventos de lo ya cargado");
      // =============================================================
      // El preventivo del caso 5 se cargó A MANO en esta prueba, sin su
      // evento: es exactamente la situación de los 3 064 de Medicavet.
      const faltan = await contarEventosFaltantes(db, tenantId);
      const vacunas = faltan.porTipo.find((x) => x.tipo === "vacuna_aplicada")!;
      assert(
        vacunas.creados >= 1,
        "el ensayo encuentra el preventivo sin evento",
        vacunas
      );
      const relleno = await registrarEventosDeLoImportado(db, tenantId);
      const vacunasR = relleno.porTipo.find((x) => x.tipo === "vacuna_aplicada")!;
      assert(vacunasR.creados >= 1, "y el relleno lo registra", vacunasR);
      const deLuna = await lineaDeTiempo(db, conSerie, { tipo: "vacuna" });
      assert(
        deLuna.length === 2,
        "«Luna» pasa a mostrar sus dos vacunas: la vieja y la nueva",
        deLuna.length
      );
      const segunda = await registrarEventosDeLoImportado(db, tenantId);
      assert(
        segunda.porTipo.every((x) => x.creados === 0),
        "y volver a rellenar no crea ninguno",
        segunda.porTipo.map((x) => `${x.tipo}:${x.creados}`)
      );
    });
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
