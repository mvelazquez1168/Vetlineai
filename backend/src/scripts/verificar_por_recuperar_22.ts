// «POR RECUPERAR»: FILTROS, SEGMENTO Y REPARTO DE LLAMADAS — cola C, punto 22.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_por_recuperar_22.ts
//
// SIN --transpile-only (tapa defectos de tipos; ya costó cuatro).
//
// ---------------------------------------------------------------------
// POR QUÉ SIEMBRA SU PROPIA CLÍNICA
// ---------------------------------------------------------------------
//
// «Por recuperar» devuelve CERO filas en la base local: para entrar hay
// que tener todo lo que se debe vencido por fuera del tope de antigüedad
// Y ninguna actividad en los últimos N meses, y la demo local no tiene a
// nadie así.
//
// Un verificador que corre contra cero filas no prueba nada: pasaría
// igual con el filtro roto. Así que arma los clientes que hacen falta
// —uno por cada regla que hay que ver, y dos que NO tienen que entrar—
// y después los borra.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA
// ---------------------------------------------------------------------
//
//   1. Quién entra en la lista y quién no (el tope de antigüedad y la
//      regla de «sigue viniendo» del 03/12).
//   2. Los cuatro filtros, cada uno con alguien que entra y alguien que
//      queda afuera, para verlos discriminar y no solo pasar.
//   3. Que una especie vacía NO filtre todo: `= ANY('{}')` no empareja
//      con nada, y es el defecto que esta rama ya tuvo dos veces.
//   4. Que el segmento FIJO guarde a los elegidos y el DINÁMICO guarde
//      el filtro, declarando lo que no pudo traducir.
//   5. Que repartir llamadas cree una tarea por cliente y NO le pise la
//      llamada a quien ya tenía una abierta.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { clientesPorRecuperar } from "../recordatorios/resumenPreventivos";
import {
  asignarLlamadas,
  segmentoDesdeFiltros,
  segmentoDesdeSeleccion,
} from "../crm/recuperacion";
import { Regla, evaluar } from "../crm/segmentos";

const PREFIJO = "probe-porrecuperar";
/** El día contra el que se evalúa todo. Fijo, para que no dependa de cuándo corra. */
const HOY = "2026-12-09";
/** El tope de antigüedad de la clínica sembrada, en meses. */
const TOPE_MESES = 12;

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

/** Los clientes de un segmento guardado, como los lee una campaña. */
async function clientesDelSegmento(
  db: Parameters<typeof evaluar>[0],
  tenantId: string,
  segmentoId: string
): Promise<string[]> {
  const r = await db.query<{ reglas: Regla }>(
    `SELECT reglas FROM crm_segmentos WHERE tenant_id = $1 AND id = $2`,
    [tenantId, segmentoId]
  );
  if (r.rows.length === 0) throw new Error("El segmento no se guardó.");
  // LA MISMA LLAMADA QUE HACE LA CAMPAÑA (`campanas.ts:161`): si esto
  // trae a los clientes, la campaña los trae.
  return (await evaluar(db, tenantId, r.rows[0].reglas, 0)).clientes;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_por_recuperar_22");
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
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  // QUIEN VA A RECIBIR LAS LLAMADAS. Una persona de la clínica, sin
  // cuenta de Keycloak: el reparto es un dato de la base, no un login.
  const personaId = (
    await pool.query<{ id: string }>(
      // `es_medico` VA EXPLÍCITO EN FALSE: su default es true, y un
      // médico sin colegiatura lo rechaza un trigger de la base
      // (`personas_colegiatura_al_volverse_medico`). Quien reparte las
      // llamadas es la recepción, así que false es además lo correcto.
      // `password_hash` ES NOT NULL por la época del login propio; hoy
      // la autenticación es de Keycloak y la columna quedó. Va un texto
      // que no es un hash de nada: esta persona no se usa para entrar.
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado, password_hash)
       VALUES ($1,'Recepcion de prueba',$2,false,true,'activo','sin-login-verificador')
       RETURNING id`,
      [tenantId, `${PREFIJO}-recepcion@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // El tope de antigüedad de esta clínica, explícito: el verificador
      // no puede depender del valor por omisión del catálogo.
      await db.query(
        `INSERT INTO tenant_politicas (tenant_id, clave, valor)
         VALUES ($1,'recordatorios.antiguedad_maxima_meses',$2)
         -- EL ÍNDICE ES PARCIAL (WHERE rol IS NULL, migración 140), así
         -- que el ON CONFLICT lo tiene que repetir: sin el predicado,
         -- Postgres no encuentra el índice y la inserción falla entera.
         ON CONFLICT (tenant_id, clave) WHERE rol IS NULL
           DO UPDATE SET valor = EXCLUDED.valor`,
        [tenantId, String(TOPE_MESES)]
      );

      /** Las vacunas, una distinta por pendiente: la vista deja una por serie. */
      const VACUNAS = ["Rabia", "Triple felina", "Leptospirosis", "Tos de las perreras"];
      let secuencia = 0;

      /**
       * UN CLIENTE QUE CALIFICA, armado pieza por pieza.
       *
       * `vencidaHaceMeses` tiene que ser más que el tope para que entre.
       * El gasto se cobra con una cuenta cerrada VIEJA a propósito: una
       * venta reciente lo saca de la lista por actividad, que es justo
       * la regla del 03/12.
       */
      const cliente = async (opciones: {
        nombre: string;
        especie: string;
        pendientes: number;
        vencidaHaceMeses: number;
        gasto: number;
        ventaHaceMeses?: number;
      }): Promise<string> => {
        secuencia += 1;
        const propietarioId = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono)
             VALUES ($1,$2,$3) RETURNING id`,
            [tenantId, opciones.nombre, `8800${String(1000 + secuencia)}`]
          )
        ).rows[0].id;
        const pacienteId = (
          await db.query<{ id: string }>(
            // EL NÚMERO DE EXPEDIENTE ES NOT NULL y no tiene secuencia
            // propia: lo asigna quien crea el paciente. Acá va la
            // secuencia del verificador, única dentro de su clínica.
            `INSERT INTO pacientes
               (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
             VALUES ($1,$2,$3,$4,$5,'activo') RETURNING id`,
            [tenantId, propietarioId, 9000 + secuencia, `Mascota ${secuencia}`, opciones.especie]
          )
        ).rows[0].id;
        for (let i = 0; i < opciones.pendientes; i += 1) {
          await db.query(
            // `registrado_por` O `origen_sistema`: la base exige uno de
            // los dos (constraint cuidado_registrado_o_importado de la
            // 231). Acá va el origen, que es la verdad: esta aplicación
            // no la registró nadie en la clínica.
            `INSERT INTO cuidados_preventivos
               (tenant_id, paciente_id, tipo, vacuna, origen_sistema,
                fecha_aplicacion, fecha_proxima_recomendada)
             VALUES ($1,$2,'vacunacion',$3,'verificador',
                     $4::date - ($5::int || ' months')::interval - interval '12 months',
                     $4::date - ($5::int || ' months')::interval)`,
            [tenantId, pacienteId, VACUNAS[i % VACUNAS.length], HOY, opciones.vencidaHaceMeses]
          );
        }
        if (opciones.gasto > 0) {
          const cuentaId = (
            await db.query<{ id: string }>(
              // `numero` es NOT NULL: lo asigna la caja al abrir la
              // cuenta. Acá va la secuencia del verificador.
              `INSERT INTO vta_cuentas
                 (tenant_id, propietario_id, numero, estado, abierta_en, cerrada_en)
               VALUES ($1,$2,$5,'cobrada',
                       $3::date - ($4::int || ' months')::interval,
                       $3::date - ($4::int || ' months')::interval)
               RETURNING id`,
              [tenantId, propietarioId, HOY, opciones.ventaHaceMeses ?? 30, 9000 + secuencia]
            )
          ).rows[0].id;
          await db.query(
            `INSERT INTO vta_cargos
               (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, linea_negocio)
             VALUES ($1,$2,'manual','Consulta de prueba',1,$3,'consulta')`,
            [tenantId, cuentaId, opciones.gasto]
          );
        }
        return propietarioId;
      };

      // ============================================================
      console.log("\n=== 0. La lista base: quién entra y quién no ===");
      const perroViejoRico = await cliente({
        nombre: "Ana Perro Viejo",
        especie: "canino",
        pendientes: 3,
        vencidaHaceMeses: 30,
        gasto: 450000,
      });
      const perroViejoPobre = await cliente({
        nombre: "Beto Perro Pobre",
        especie: "canino",
        pendientes: 1,
        vencidaHaceMeses: 20,
        gasto: 8000,
      });
      const gatoViejoRico = await cliente({
        nombre: "Carla Gato Rico",
        especie: "felino",
        pendientes: 2,
        vencidaHaceMeses: 40,
        gasto: 900000,
      });
      const gatoRecienVencido = await cliente({
        nombre: "Dora Gato Reciente",
        especie: "felino",
        pendientes: 1,
        // 14 meses: pasa el tope de 12, así que entra.
        vencidaHaceMeses: 14,
        gasto: 30000,
      });
      // NO entra: lo que debe venció hace 6 meses, menos que el tope. Ese
      // cliente recibe su recordatorio por correo, no una llamada.
      const dentroDelTope = await cliente({
        nombre: "Elena Dentro Del Tope",
        especie: "canino",
        pendientes: 2,
        vencidaHaceMeses: 6,
        gasto: 70000,
      });
      // NO entra: compró hace tres meses. Sigue viniendo.
      const sigueViniendo = await cliente({
        nombre: "Fabio Sigue Viniendo",
        especie: "canino",
        pendientes: 2,
        vencidaHaceMeses: 30,
        gasto: 120000,
        ventaHaceMeses: 3,
      });

      const todos = await clientesPorRecuperar(db, tenantId, { hoy: HOY, porPagina: 500 });
      const ids = new Set(todos.filas.map((f) => f.propietarioId));
      assert(todos.total === 4, "entran los CUATRO que deben y nadie más", todos.total);
      assert(
        ids.has(perroViejoRico) && ids.has(gatoViejoRico) && ids.has(gatoRecienVencido),
        "están los tres perfiles de gasto distinto"
      );
      assert(
        !ids.has(dentroDelTope),
        "el que venció DENTRO del tope no está: ese recibe correo, no llamada"
      );
      assert(
        !ids.has(sigueViniendo),
        "el que compró hace tres meses no está: sigue viniendo (regla del 03/12)"
      );

      // ============================================================
      console.log("\n=== 1. El gasto histórico, con la definición de Finanzas ===");
      const rico = todos.filas.find((f) => f.propietarioId === perroViejoRico);
      assert(
        rico?.gastado === 450000,
        "el gasto es el de sus cargos, calculado con INGRESO_CARGO y no con una suma aparte",
        rico?.gastado
      );

      // ============================================================
      console.log("\n=== 2. Los cuatro filtros, cada uno discriminando ===");
      const porEspecie = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        especies: ["felino"],
      });
      const idsFelino = new Set(porEspecie.filas.map((f) => f.propietarioId));
      assert(
        porEspecie.total === 2 && idsFelino.has(gatoViejoRico) && idsFelino.has(gatoRecienVencido),
        "ESPECIE: solo los de gato",
        porEspecie.total
      );

      // EL DEFECTO QUE ESTA RAMA YA TUVO DOS VECES: `= ANY('{}')` no
      // empareja con NADA, así que una lista vacía filtraría todo.
      const especieVacia = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        especies: [],
      });
      assert(
        especieVacia.total === 4,
        "ESPECIE VACÍA no filtra nada: un arreglo vacío no puede significar «ninguna»",
        especieVacia.total
      );

      const porGasto = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        gastoMinimo: 400000,
      });
      const idsGasto = new Set(porGasto.filas.map((f) => f.propietarioId));
      assert(
        porGasto.total === 2 && !idsGasto.has(perroViejoPobre),
        "GASTO MÍNIMO: deja afuera al de ocho mil colones",
        porGasto.total
      );

      const porPendientes = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        pendientesMinimo: 2,
      });
      const idsPend = new Set(porPendientes.filas.map((f) => f.propietarioId));
      assert(
        porPendientes.total === 2 && !idsPend.has(perroViejoPobre),
        "PENDIENTES MÍNIMO: deja afuera al que debe una sola",
        porPendientes.total
      );

      // EL RANGO DE ÚLTIMA ACTIVIDAD. Los cuatro tienen su última venta
      // hace 30 meses —mediados de 2024—, así que un corte en 2025 los
      // saca a todos y uno que abarca todo los trae a todos.
      const sinActividadReciente = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        actividadDesde: "2025-06-01",
      });
      assert(
        sinActividadReciente.total === 0,
        "ÚLTIMA ACTIVIDAD DESDE: ninguno tuvo actividad después de junio de 2025",
        sinActividadReciente.total
      );
      const rangoAmplio = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        porPagina: 500,
        actividadDesde: "2000-01-01",
        actividadHasta: "2100-01-01",
      });
      assert(
        rangoAmplio.total === 4,
        "y un rango que abarca todo los trae a los cuatro",
        rangoAmplio.total
      );

      // ============================================================
      console.log("\n=== 3. Las especies que ofrece el filtro salen de la base ===");
      assert(
        todos.especiesDisponibles.includes("canino") &&
          todos.especiesDisponibles.includes("felino"),
        "ofrece las que existen, no una lista escrita en la pantalla",
        todos.especiesDisponibles
      );

      // ============================================================
      console.log("\n=== 4. El segmento FIJO: estos clientes y no otros ===");
      const segFijo = await segmentoDesdeSeleccion(db, tenantId, null, {
        nombre: "Prueba fija del punto 22",
        ids: [perroViejoRico, gatoViejoRico],
      });
      const delFijo = new Set(await clientesDelSegmento(db, tenantId, segFijo));
      assert(
        delFijo.size === 2 && delFijo.has(perroViejoRico) && delFijo.has(gatoViejoRico),
        "LA CAMPAÑA SOBRE EL SEGMENTO TRAE A LOS ELEGIDOS",
        delFijo.size
      );
      assert(!delFijo.has(perroViejoPobre), "y a nadie más");

      // ============================================================
      console.log("\n=== 5. El segmento DINÁMICO: el filtro, no la lista ===");
      const segDin = await segmentoDesdeFiltros(db, tenantId, null, {
        nombre: "Prueba dinamica del punto 22",
        filtros: { especies: ["felino"] },
      });
      const delDin = new Set(await clientesDelSegmento(db, tenantId, segDin.id));
      assert(
        delDin.has(gatoViejoRico) && delDin.has(gatoRecienVencido),
        "el dinámico se evalúa al usarlo y trae a los de la especie",
        delDin.size
      );
      assert(
        segDin.sinTraducir.length === 0,
        "y con un filtro que sí se puede traducir no declara nada pendiente",
        segDin.sinTraducir
      );

      // LO QUE NO SE PUDO TRADUCIR SE DECLARA. El motor de segmentos sabe
      // filtrar gasto POR LÍNEA DE NEGOCIO, no el total: el segmento no
      // puede decir que incluye «gastó al menos» cuando no lo incluye.
      const conSinTraducir = await segmentoDesdeFiltros(db, tenantId, null, {
        nombre: "Prueba dinamica con filtro no traducible",
        filtros: { especies: ["felino"], gastoMinimo: 400000 },
      });
      assert(
        conSinTraducir.sinTraducir.length === 1 &&
          conSinTraducir.sinTraducir[0].includes("gastó al menos"),
        "DECLARA lo que no pudo traducir en vez de guardarlo mintiendo",
        conSinTraducir.sinTraducir
      );

      // Y un filtro del que NO sale ninguna regla no se guarda como un
      // segmento que no representa nada.
      let fallo = "";
      await segmentoDesdeFiltros(db, tenantId, null, {
        nombre: "Prueba sin reglas",
        filtros: { gastoMinimo: 1000 },
      }).catch((e: Error) => {
        fallo = e.message;
      });
      assert(
        fallo.includes("segmento fijo"),
        "y un filtro sin ninguna regla traducible NO se guarda: manda a guardar los elegidos",
        fallo
      );

      // ============================================================
      console.log("\n=== 6. Repartir las llamadas, sin pisar las que ya hay ===");
      const primera = await asignarLlamadas(db, tenantId, {
        ids: [perroViejoRico, gatoViejoRico, perroViejoPobre],
        responsableId: personaId,
        creadoPor: null,
        nota: "Ofrecer el paquete de vacunacion",
      });
      assert(primera.asignadas === 3, "una tarea por cliente", primera.asignadas);
      assert(primera.yaAsignados.length === 0, "y nadie tenía una antes");

      const segunda = await asignarLlamadas(db, tenantId, {
        ids: [perroViejoRico, gatoRecienVencido],
        responsableId: personaId,
        creadoPor: null,
        nota: null,
      });
      assert(
        segunda.asignadas === 1 && segunda.yaAsignados.length === 1,
        "A QUIEN YA TENÍA LLAMADA NO SE LE PISA, y se dice cuántos quedaron afuera",
        segunda
      );
      assert(
        segunda.yaAsignados[0]?.propietarioId === perroViejoRico,
        "y se dice QUIÉN, no solo cuántos",
        segunda.yaAsignados
      );
      assert(
        segunda.yaAsignados[0]?.responsable === "Recepcion de prueba",
        "con el nombre de quien la tiene, que es lo que la pantalla muestra",
        segunda.yaAsignados
      );

      // LA LISTA LO DICE, no solo el aviso del momento.
      //
      // Es el defecto que encontre en el navegador: repartir cuatro
      // llamadas dejaba las cuatro filas diciendo «sin llamar». Si la
      // lista no muestra que la llamada tiene dueno, repartir no evita
      // que dos personas llamen al mismo cliente, que es para lo unico
      // que sirve repartir.
      const conAsignadas = await clientesPorRecuperar(db, tenantId, { hoy: HOY, porPagina: 500 });
      const filaRico = conAsignadas.filas.find((f) => f.propietarioId === perroViejoRico);
      const filaSinAsignar = conAsignadas.filas.find(
        (f) => f.propietarioId === gatoRecienVencido
      );
      assert(
        filaRico?.asignadaA === "Recepcion de prueba",
        "LA LISTA DICE QUIEN TIENE LA LLAMADA, con nombre y todo",
        filaRico?.asignadaA
      );
      assert(
        filaSinAsignar?.asignadaA === "Recepcion de prueba",
        "y el que se asigno en la segunda ronda tambien",
        filaSinAsignar?.asignadaA
      );
      assert(
        conAsignadas.filas.find((f) => f.propietarioId === dentroDelTope) === undefined,
        "y el que no esta en la lista sigue sin estar"
      );

      const tareas = await db.query<{ n: string; nota: string | null }>(
        `SELECT count(*)::text AS n, max(detalle) AS nota
           FROM crm_tareas
          WHERE tenant_id = $1 AND origen = 'por_recuperar' AND cerrada_en IS NULL`,
        [tenantId]
      );
      assert(Number(tareas.rows[0].n) === 4, "quedaron cuatro llamadas abiertas", tareas.rows[0].n);
      assert(
        (tareas.rows[0].nota ?? "").includes("vacunacion"),
        "y la nota para quien llama se guardó",
        tareas.rows[0].nota
      );

      // LA LLAMADA YA CERRADA NO ESTORBA: volver a llamar es una
      // decisión válida, y la regla solo protege las abiertas.
      await db.query(
        `UPDATE crm_tareas SET cerrada_en = now()
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, perroViejoRico]
      );
      const tercera = await asignarLlamadas(db, tenantId, {
        ids: [perroViejoRico],
        responsableId: personaId,
        creadoPor: null,
        nota: null,
      });
      assert(
        tercera.asignadas === 1 && tercera.yaAsignados.length === 0,
        "a quien ya se llamó SÍ se le puede volver a asignar: la tarea cerrada no bloquea",
        tercera
      );

      // Y UNA TAREA CERRADA DEJA DE DECIR «LA TIENE»: esa llamada ya se
      // hizo, y lo que corresponde mostrar es su resultado.
      await db.query(
        `UPDATE crm_tareas SET cerrada_en = now(), resultado = 'no_contesta'
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, gatoViejoRico]
      );
      const cerrada = await clientesPorRecuperar(db, tenantId, { hoy: HOY, porPagina: 500 });
      const filaCerrada = cerrada.filas.find((f) => f.propietarioId === gatoViejoRico);
      assert(
        filaCerrada?.asignadaA === null && filaCerrada?.seguimiento?.resultado === "no_contesta",
        "una llamada ya hecha deja de decir «la tiene» y muestra su resultado",
        filaCerrada?.seguimiento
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
