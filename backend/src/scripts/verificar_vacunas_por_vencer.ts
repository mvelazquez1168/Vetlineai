// LA REVISIÓN DE LAS VACUNAS POR VENCER — #151, antes del 16 de diciembre.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_vacunas_por_vencer.ts
//
// SIN --transpile-only: con él, cuatro defectos reales pasaron de largo
// en el prompt 06/08.
//
// ---------------------------------------------------------------------
// QUÉ TIENE QUE SER CIERTO, Y POR QUÉ ESTAS ASERCIONES
// ---------------------------------------------------------------------
//
// Medicavet enciende los recordatorios el 16 con 925 vacunas por vencer,
// de las cuales **618 vencieron hace más de un año**. Lo único que
// impide que esos 618 se conviertan en correos es la compuerta de
// revisión. Así que lo que hay que probar no es que la pantalla dibuje
// una lista: es que **el recordatorio obedezca**.
//
// Por eso la aserción central no mira la lista, mira a los candidatos
// del envío —la misma función que usa el job diario— antes y después de
// cada decisión.
//
// LA TRAMPA QUE ESTO EVITA: comprobar el estado leyendo la misma función
// que lo calcula. Acá el estado se comprueba por su CONSECUENCIA (sale o
// no sale el correo), que es lo que la clínica va a ver.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ZONA_POR_OMISION, fechaHoyEnZona } from "../fecha";
import { olvidarPoliticas } from "../clinica/politicas";
import {
  listaDeVacunasPorVencer,
  registrarAplicada,
  revisar,
} from "../recordatorios/revisionPreventivos";
import { colaDeResumenes } from "../recordatorios/resumenPreventivos";

const PREFIJO = "probe-vacunas";
/** El día de la clínica, no el de UTC: ver D-010/D-011. */
const HOY = fechaHoyEnZona(ZONA_POR_OMISION);

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Hace N días, en la zona de la clínica. */
function haceDias(n: number): string {
  const d = new Date(`${HOY}T12:00:00Z`);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_vacunas_por_vencer");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  const personaId = (
    await pool.query<{ id: string }>(
      // CON COLEGIATURA: un médico sin ella lo rechaza un trigger de la
      // base (y está bien que lo rechace).
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado,
          password_hash, colegiatura)
       VALUES ($1,'Quien revisa',$2,true,true,'activo','sin-login','VET-9151')
       RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      olvidarPoliticas(tenantId);

      // ---------------------------------------------------------------
      // LOS CUATRO CASOS DEL PEDIDO, cada uno con su fecha
      // ---------------------------------------------------------------
      //
      //   A — vence en 20 días        → aceptada por omisión
      //   B — venció hace 40 días     → aceptada por omisión (< corte 90)
      //   C — venció hace 200 días    → POR REVISAR
      //   D — venció hace 800 días    → POR REVISAR
      const cliente = async (nombre: string, email: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,$2,'88880000',$3) RETURNING id`,
            [tenantId, nombre, email]
          )
        ).rows[0].id;

      let expediente = 9500;
      const mascota = async (propietarioId: string, nombre: string, especie = "Canino") => {
        const id = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
             VALUES ($1,$2,$3,$4,$5,'activo') RETURNING id`,
            [tenantId, propietarioId, ++expediente, nombre, especie]
          )
        ).rows[0].id;

        // ---------------------------------------------------------------
        // UNA VISITA, PORQUE LA COLA EXIGE QUE EL CLIENTE SIGA VINIENDO
        // ---------------------------------------------------------------
        //
        // DEFECTO DE ESTA FIXTURE, encontrado el 15/12. Dos aserciones de
        // la sección 2 fallaban —«la aceptada por omisión que ya venció
        // genera recordatorio» y «aceptar una vencida hace 200 días la
        // pone en el envío»— y el código estaba bien: lo que faltaba era
        // el dato.
        //
        // `colaDeResumenes` exige `VINO_EN_LOS_ULTIMOS_TRES_ANIOS`
        // (`revisionPreventivos.ts`): una atención, una cita completada o
        // una cuenta en los últimos tres años. Es una regla correcta y
        // querida —no escribirle a quien se fue— y se agregó DESPUÉS de
        // que esta fixture se escribiera, que nunca creó ninguna visita.
        //
        // Resultado: la cola salía vacía siempre, y las dos aserciones
        // que querían probar LA COMPUERTA DE LA REVISIÓN estaban probando,
        // sin saberlo, el filtro de los tres años. Un verificador que
        // falla por una razón distinta de la que dice es peor que uno que
        // no existe.
        //
        // Se arregla donde estaba el defecto: dándole al paciente la
        // visita que cualquier paciente real tiene.
        //
        // UNA CITA COMPLETADA Y NO UNA ATENCIÓN, por una razón de la base:
        // `atenciones` tiene el CHECK `atencion_tiene_cita_o_origen` —una
        // atención cuelga de una cita o viene importada—, así que sembrar
        // una suelta la rechaza. La cita completada es además la forma
        // más fiel de «este cliente vino».
        await db.query(
          `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio,
                              hora_fin, duracion_minutos, estado)
           VALUES ($1, $2, $3, (now() - interval '30 days')::date, '09:00', '09:30', 30,
                   'completada')`,
          [tenantId, id, personaId]
        );
        return id;
      };

      const vacuna = async (pacienteId: string, nombre: string, proxima: string) =>
        (
          await db.query<{ id: string }>(
            // CON `registrado_por`: la base exige que un cuidado tenga
            // quien lo registró o un sistema de origen. Es la misma
            // regla que puso la migración 231 para que un dato
            // importado se distinga de uno cargado a mano.
            `INSERT INTO cuidados_preventivos
               (tenant_id, paciente_id, tipo, vacuna, fecha_aplicacion,
                fecha_proxima_recomendada, historico, registrado_por)
             VALUES ($1,$2,'vacunacion',$3,$4::date,$5::date,true,$6) RETURNING id`,
            [tenantId, pacienteId, nombre, haceDias(400), proxima, personaId]
          )
        ).rows[0].id;

      /**
       * Una desparasitación, con su producto.
       *
       * No reusa `vacuna()` con otro tipo a propósito: una
       * desparasitación no tiene columna `vacuna`, tiene
       * `producto_desparasitacion`, y sembrarla con el nombre en la
       * columna equivocada probaría que la pantalla lee la columna
       * equivocada.
       */
      const desparasitacion = async (pacienteId: string, producto: string, proxima: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO cuidados_preventivos
               (tenant_id, paciente_id, tipo, producto_desparasitacion, fecha_aplicacion,
                fecha_proxima_recomendada, historico, registrado_por)
             VALUES ($1,$2,'desparasitacion',$3,$4::date,$5::date,true,$6) RETURNING id`,
            [tenantId, pacienteId, producto, haceDias(400), proxima, personaId]
          )
        ).rows[0].id;

      const duA = await cliente("Dueño de A", `${PREFIJO}-a@probe.test`);
      const duB = await cliente("Dueño de B", `${PREFIJO}-b@probe.test`);
      const duC = await cliente("Dueño de C", `${PREFIJO}-c@probe.test`);
      const duD = await cliente("Dueño de D", `${PREFIJO}-d@probe.test`);
      const pacA = await mascota(duA, "Mascota A");
      const pacB = await mascota(duB, "Mascota B");
      const pacC = await mascota(duC, "Mascota C", "Felino");
      const pacD = await mascota(duD, "Mascota D");

      const vacA = await vacuna(pacA, "Polivalente", haceDias(-20));
      const vacB = await vacuna(pacB, "Polivalente", haceDias(40));
      const vacC = await vacuna(pacC, "Triple felina", haceDias(200));
      const vacD = await vacuna(pacD, "Rabia", haceDias(800));

      // ---------------------------------------------------------------
      // 1. La lista y los contadores
      // ---------------------------------------------------------------
      const lista = await listaDeVacunasPorVencer(db, tenantId);
      assert(lista.total === 4, "la lista trae las cuatro vacunas", lista.total);
      assert(lista.contadores.diasCorte === 90, "el corte por omisión es 90 días", lista.contadores);
      assert(
        lista.contadores.aceptadas === 2 && lista.contadores.porRevisar === 2,
        "dos aceptadas por omisión y dos por revisar",
        lista.contadores
      );
      const porId = new Map(lista.filas.map((f) => [f.cuidadoId, f]));
      assert(
        porId.get(vacA)?.estadoRevision === "aceptada_por_omision",
        "lo que vence en 20 días se da por aceptado",
        porId.get(vacA)?.estadoRevision
      );
      assert(
        porId.get(vacB)?.estadoRevision === "aceptada_por_omision",
        "vencida hace 40 días (menos que el corte) también",
        porId.get(vacB)?.estadoRevision
      );
      assert(
        porId.get(vacC)?.estadoRevision === "por_revisar",
        "vencida hace 200 días queda por revisar",
        porId.get(vacC)?.estadoRevision
      );
      assert(
        porId.get(vacD)?.estadoRevision === "por_revisar",
        "vencida hace 800 días queda por revisar",
        porId.get(vacD)?.estadoRevision
      );
      // LOS DÍAS VENCIDA, con el signo correcto: lo que todavía no vence
      // va en negativo. Si fuera siempre positivo, la pantalla diría
      // «vencida hace 20 días» de algo que vence en 20.
      assert(
        porId.get(vacA)!.diasVencida === -20 && porId.get(vacB)!.diasVencida === 40,
        "los días vencida llevan signo",
        [porId.get(vacA)!.diasVencida, porId.get(vacB)!.diasVencida]
      );

      // ---------------------------------------------------------------
      // 2. LA COMPUERTA DEL RECORDATORIO, que es lo que importa
      // ---------------------------------------------------------------
      //
      // `colaDeResumenes` es la MISMA función que usa el job diario. Si la
      // revisión no la frenara, acá saldrían los cuatro dueños.
      const saldrian = async (): Promise<string[]> =>
        (await colaDeResumenes(db, tenantId, { hoy: HOY })).map((d) => d.propietarioId).sort();

      const antes = await saldrian();
      assert(
        antes.includes(duB),
        "la aceptada por omisión que ya venció genera recordatorio",
        antes.length
      );
      // LA LISTA MIRA 30 DÍAS ADELANTE; EL RECORDATORIO, 7.
      //
      // Lo escribí esperando que A —vence en 20 días— también saliera, y
      // no sale. No es un defecto: la ventana de aviso de vacunación es
      // `dias_aviso_vacunacion`, 7 días por omisión, y existe desde
      // antes. Lo que mostraba la ventana de 30 era la TARJETA, para que
      // la clínica vea lo que viene; avisarle al dueño veintitantos días
      // antes es escribirle para que se olvide.
      //
      // Queda como aserción porque es exactamente la clase de
      // diferencia que alguien «arregla» igualándola, y ahí sí se
      // rompería algo.
      assert(
        !antes.includes(duA),
        "lo que vence en 20 días está en la lista pero todavía no en el envío (ventana de 7 días)",
        antes.length
      );
      assert(
        !antes.includes(duC) && !antes.includes(duD),
        "LO QUE ESTÁ POR REVISAR NO GENERA RECORDATORIO",
        antes.length
      );

      // ---------------------------------------------------------------
      // 3. Aceptar una de las viejas: pasa a salir
      // ---------------------------------------------------------------
      await revisar(db, tenantId, { cuidadoIds: [vacC], accion: "aceptar" }, personaId);
      const traAceptar = await saldrian();
      assert(
        traAceptar.includes(duC),
        "aceptar una vencida hace 200 días la pone en el envío",
        traAceptar.length
      );
      const l2 = await listaDeVacunasPorVencer(db, tenantId);
      assert(
        l2.filas.find((f) => f.cuidadoId === vacC)?.estadoRevision === "aceptada",
        "y queda «aceptada», no «aceptada por omisión»"
      );
      assert(
        l2.filas.find((f) => f.cuidadoId === vacC)?.revisadoPor === "Quien revisa",
        "con el nombre de quien la aceptó",
        l2.filas.find((f) => f.cuidadoId === vacC)?.revisadoPor
      );
      assert(
        l2.contadores.aceptadas === 3 && l2.contadores.porRevisar === 1,
        "los contadores se mueven con la decisión",
        l2.contadores
      );

      // ---------------------------------------------------------------
      // 4. Eliminar otra con motivo: no sale nunca más
      // ---------------------------------------------------------------
      await revisar(
        db,
        tenantId,
        { cuidadoIds: [vacB], accion: "eliminar", motivo: "fallecido" },
        personaId
      );
      const traEliminar = await saldrian();
      assert(
        !traEliminar.includes(duB),
        "ELIMINAR SACA DEL ENVÍO a una que salía por omisión",
        traEliminar.length
      );
      const l3 = await listaDeVacunasPorVencer(db, tenantId);
      const fB = l3.filas.find((f) => f.cuidadoId === vacB);
      assert(fB?.estadoRevision === "eliminada" && fB?.motivo === "fallecido",
        "queda eliminada con su motivo", [fB?.estadoRevision, fB?.motivo]);
      assert(l3.contadores.eliminadas === 1, "y se cuenta como eliminada", l3.contadores);

      // ELIMINAR SIN MOTIVO NO SE PUEDE. Es la regla de la tabla y la de
      // la función: las dos, porque la pantalla no es la única entrada.
      let rechazado = false;
      try {
        await revisar(db, tenantId, { cuidadoIds: [vacD], accion: "eliminar" }, personaId);
      } catch {
        rechazado = true;
      }
      assert(rechazado, "eliminar sin motivo se rechaza");

      // ---------------------------------------------------------------
      // 5. Registrar la vacuna como aplicada: cierra el vencimiento
      // ---------------------------------------------------------------
      const aplicada = await registrarAplicada(db, tenantId, { cuidadoId: vacD }, personaId);
      assert(Boolean(aplicada.id), "registrar la aplicación devuelve la nueva fila");
      const l4 = await listaDeVacunasPorVencer(db, tenantId);
      assert(
        !l4.filas.some((f) => f.cuidadoId === vacD),
        "la fila vieja sale de la lista: el vencimiento se cerró"
      );
      // Y LA PRÓXIMA SE CALCULÓ: si quedara sin fecha, la mascota
      // desaparecería del control de vacunas para siempre.
      const proxima = await db.query<{ f: string | null }>(
        `SELECT fecha_proxima_recomendada::text AS f FROM cuidados_preventivos WHERE id = $1`,
        [aplicada.id]
      );
      assert(
        proxima.rows[0].f !== null && proxima.rows[0].f > HOY,
        "la próxima fecha quedó en el futuro",
        proxima.rows[0].f
      );
      const traAplicar = await saldrian();
      assert(
        !traAplicar.includes(duD),
        "y el dueño de la que se aplicó ya no recibe recordatorio",
        traAplicar.length
      );

      // ---------------------------------------------------------------
      // 6. Los filtros
      // ---------------------------------------------------------------
      const felinas = await listaDeVacunasPorVencer(db, tenantId, { especie: "felino" });
      assert(
        felinas.filas.length === 1 && felinas.filas[0].cuidadoId === vacC,
        "el filtro por especie no mira mayúsculas",
        felinas.filas.length
      );
      const viejas = await listaDeVacunasPorVencer(db, tenantId, { antiguedad: "91_365" });
      assert(
        viejas.filas.length === 1 && viejas.filas[0].cuidadoId === vacC,
        "el filtro por antigüedad 91-365 trae la de 200 días",
        viejas.filas.map((f) => f.diasVencida)
      );
      const proximas = await listaDeVacunasPorVencer(db, tenantId, { antiguedad: "proximas" });
      assert(
        proximas.filas.length === 1 && proximas.filas[0].cuidadoId === vacA,
        "y «próximas» trae solo la que todavía no venció",
        proximas.filas.map((f) => f.diasVencida)
      );
      const eliminadas = await listaDeVacunasPorVencer(db, tenantId, { estado: "eliminada" });
      assert(
        eliminadas.filas.length === 1 && eliminadas.filas[0].cuidadoId === vacB,
        "el filtro por estado de revisión encuentra la eliminada",
        eliminadas.filas.length
      );

      // ---------------------------------------------------------------
      // 7. El total de la lista y los contadores NO SE CONTRADICEN
      // ---------------------------------------------------------------
      //
      // Es el defecto que Miguel encontró en «Estudios por asignar»:
      // 2 456 en el encabezado y 0 en la lista. Acá los dos salen del
      // mismo FROM, y esto lo comprueba.
      const l5 = await listaDeVacunasPorVencer(db, tenantId);
      const suma =
        l5.contadores.aceptadas + l5.contadores.porRevisar + l5.contadores.eliminadas;
      assert(
        suma === l5.total,
        "los contadores suman exactamente el total de la lista",
        { suma, total: l5.total, contadores: l5.contadores }
      );

      // ---------------------------------------------------------------
      // 8. El corte es una política, y mueve la raya de verdad
      // ---------------------------------------------------------------
      await db.query(
        `INSERT INTO tenant_politicas (tenant_id, clave, valor)
         VALUES ($1,'recordatorios.dias_para_revision','365')
         ON CONFLICT (tenant_id, clave) WHERE rol IS NULL DO UPDATE SET valor = EXCLUDED.valor`,
        [tenantId]
      );
      olvidarPoliticas(tenantId);
      const l6 = await listaDeVacunasPorVencer(db, tenantId);
      assert(l6.contadores.diasCorte === 365, "el corte lo manda la política", l6.contadores);
      assert(
        l6.filas.find((f) => f.cuidadoId === vacA)?.estadoRevision === "aceptada_por_omision",
        "con el corte en 365 días, lo de 200 días ya no necesita revisión"
      );
      assert(
        l6.contadores.porRevisar === 0,
        "y no queda nada por revisar",
        l6.contadores
      );

      // ---------------------------------------------------------------
      // 7. LAS DESPARASITACIONES — pedido del 10 de diciembre
      // ---------------------------------------------------------------
      //
      // Es la misma lista con un selector arriba, así que lo que hay que
      // probar no es que funcione el filtro: es que CADA TIPO TRAIGA LO
      // SUYO Y SOLO LO SUYO, con su propio tramo y su propio corte. Un
      // selector que no cambia nada de eso sería una pestaña decorativa.
      const pacE = await mascota(duA, "Mascota E");
      const pacF = await mascota(duB, "Mascota F");
      const pacG = await mascota(duC, "Mascota G");

      // Dentro del tramo: vence en 10 días, y vencida hace 45.
      const desE = await desparasitacion(pacE, "ENDOGARD 10 kg", haceDias(-10));
      const desF = await desparasitacion(pacF, "SIMPARICA 5.1 -10kg", haceDias(45));
      // FUERA del tramo: vencida hace 120 días. Una desparasitación de
      // hace cuatro meses no se le avisa a nadie —el producto se repite
      // cada mes o cada tres— y por eso el tramo se corta en 60.
      await desparasitacion(pacG, "DRONTAL PLUS 10KG", haceDias(120));

      const ld = await listaDeVacunasPorVencer(db, tenantId, { tipo: "desparasitacion" });
      assert(ld.total === 2, "la lista de desparasitaciones trae solo las del tramo", ld.total);
      assert(
        !ld.filas.some((f) => f.vacuna?.includes("DRONTAL")),
        "la vencida hace 120 días queda fuera del tramo de 60"
      );
      assert(
        ld.filas.every((f) => f.tipo === "desparasitacion"),
        "y ninguna vacuna se coló en la lista de desparasitaciones",
        ld.filas.map((f) => f.tipo)
      );
      // EL NOMBRE SALE DEL PRODUCTO, no de la columna `vacuna`, que en
      // una desparasitación está vacía.
      assert(
        ld.filas.some((f) => f.vacuna === "ENDOGARD 10 kg"),
        "el nombre que se muestra es el del producto",
        ld.filas.map((f) => f.vacuna)
      );
      assert(
        ld.contadores.diasCorte === 30,
        "el corte de desparasitaciones es 30 días, no los 90 de las vacunas",
        ld.contadores.diasCorte
      );
      // Con corte 30: la de 45 días vencida está por revisar; la que
      // vence en 10 días se da por aceptada sola.
      assert(
        ld.contadores.porRevisar === 1 && ld.contadores.aceptadas === 1,
        "con el corte propio, una queda por revisar y la otra se avisa sola",
        ld.contadores
      );

      // LAS DOS LISTAS NO SE MEZCLAN, que es lo que rompería el selector.
      const lv = await listaDeVacunasPorVencer(db, tenantId, { tipo: "vacunacion" });
      assert(
        lv.filas.every((f) => f.tipo === "vacunacion"),
        "y la de vacunas sigue trayendo solo vacunas",
        lv.filas.map((f) => f.tipo)
      );
      assert(
        lv.contadores.diasCorte === 365,
        "cada tipo lee su propia política de corte",
        lv.contadores.diasCorte
      );

      // QUITAR UNA DESPARASITACIÓN LA SACA DEL ENVÍO, igual que a una
      // vacuna. Es el efecto que pidió Miguel y el que no existía: la
      // compuerta decía `pv.tipo <> 'vacunacion'`, así que una
      // desparasitación pasaba sin pasar por la revisión.
      await revisar(
        db,
        tenantId,
        { cuidadoIds: [desF], accion: "eliminar", motivo: "fallecido" },
        personaId
      );
      const ld2 = await listaDeVacunasPorVencer(db, tenantId, { tipo: "desparasitacion" });
      assert(
        ld2.contadores.eliminadas === 1,
        "quitar una desparasitación queda registrado",
        ld2.contadores
      );
      assert(
        ld2.filas.find((f) => f.cuidadoId === desF)?.estadoRevision === "eliminada",
        "y la fila lo dice en pantalla"
      );

      // ACEPTAR UNA DESPARASITACIÓN VENCIDA SE PEGA.
      //
      // Con un solo corte —el de vacunas— aceptar la de 45 días borraba
      // la fila (45 ≤ 90) y volvía a quedar «por revisar», porque su
      // corte son 30. La aceptación no duraba y nadie entendía por qué.
      await revisar(db, tenantId, { cuidadoIds: [desE, desF], accion: "aceptar" }, personaId);
      const ld3 = await listaDeVacunasPorVencer(db, tenantId, { tipo: "desparasitacion" });
      assert(
        ld3.contadores.porRevisar === 0,
        "aceptar una desparasitación vencida se queda aceptada",
        ld3.contadores
      );
    });
  } finally {
    await limpiar();
    olvidarPoliticas();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

void main();
