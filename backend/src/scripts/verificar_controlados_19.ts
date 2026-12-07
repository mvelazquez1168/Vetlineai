// MEDICAMENTOS CONTROLADOS — prompt 19, punto 23 de la cola del 03/12.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_controlados_19.ts
//
// SIN --transpile-only. Entra en `antes-del-despliegue`.
//
// LOS SIETE TESTS QUE PIDE EL §12, más los criterios de aceptación del
// §13 que se pueden sostener sin navegador:
//
//   1. el libro rechaza UPDATE y DELETE;
//   2. movimiento y asiento van en la MISMA transacción;
//   3. no hay saldo negativo;
//   4. sin colegiado no se prescribe ni se administra;
//   5. un desecho sin testigo queda pendiente —y NO baja el libro—;
//   6. la cadena de hash detecta una alteración;
//   7. no hay fuga entre clínicas.
//
// Y el recorrido completo del §13.2: entrada → apertura → tres
// administraciones → desecho con testigo, con el saldo correcto en cada
// paso y «libro íntegro» al final.
//
// POR LA BASE Y NO POR HTTP: lo que se verifica son reglas de dominio y
// triggers. Los permisos de las rutas los cubre `acceso-por-rol`, que
// corre con usuarios reales de Keycloak.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  aUnidadDeControl,
  escribirAsiento,
  productoControlado,
  saldosDelLibro,
  SinColegiatura,
  tipoDeAsientoPara,
  verificarIntegridad,
  verLibro,
} from "../controlados/libro";
import {
  abrirEnvase,
  administrarDesdeEnvase,
  cerrarEnvase,
  confirmarDesecho,
  desechosPendientes,
  envasesAbiertos,
  EnvaseNoDisponible,
} from "../controlados/envases";
import {
  abrirArqueo,
  ArqueoNoValido,
  cerrarArqueo,
  contarLinea,
  estadoDelArqueo,
} from "../controlados/arqueos";
import { alertasDeControlados } from "../controlados/alertas";
import { registrarMovimiento } from "../inventario/movimientos";
import { tablaDelLibro, libroExcel, libroPdf } from "../controlados/reporte";
import { agregarLinea } from "../expediente/receta";
import {
  configuracionDeControlados,
  crearSustancia,
  guardarSustancia,
  sustanciasDeLaClinica,
  SustanciaNoValida,
  verificarSustancia,
} from "../controlados/sustancias";

const PREFIJO = "probe-ctl";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  const like = `${PREFIJO}%`;
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [like]);
  for (const { id } of t.rows) {
    // El libro NO se borra con DELETE: su trigger lo prohíbe, y es su
    // razón de ser. Se desactiva para la limpieza, se borra la clínica
    // y se vuelve a activar — dentro de una transacción, para que no
    // quede desactivado si algo falla.
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);
      await c.query(`DELETE FROM ctl_libro WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE ctl_libro ENABLE TRIGGER trg_ctl_libro_inmutable`);
      // EN ESTE ORDEN, y no confiando en el borrado en cascada del
      // tenant: las líneas del arqueo y los frascos apuntan a productos
      // y lotes con ON DELETE RESTRICT —a propósito: un producto con
      // historial de controlados no se borra— y la cascada del tenant
      // choca con ellas.
      await c.query(
        `DELETE FROM ctl_arqueo_lineas WHERE arqueo_id IN
           (SELECT id FROM ctl_arqueos WHERE tenant_id = $1)`,
        [id]
      );
      await c.query(`DELETE FROM ctl_arqueos WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM ctl_desechos_pendientes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM ctl_envases WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

interface Clinica {
  tenantId: string;
  medico: string;
  /**
   * Alguien del personal que NO es médico.
   *
   * No es «un médico sin colegiatura»: la base no deja existir uno
   * —el CHECK `colegiatura_medico_obligatoria`, de agosto—, así que el
   * caso real de «sin colegiado» es el administrador o la recepción que
   * tiene el permiso de la clínica pero no el título.
   */
  noMedico: string;
  testigo: string;
  bodega: string;
  producto: string;
  presentacion: string;
  lote: string;
  sustancia: string;
  paciente: string;
  propietario: string;
}

/**
 * Una clínica con ketamina de verdad: frasco de 10 mL a 50 mg/mL, o sea
 * 500 mg por frasco. Es el ejemplo del prompt y del manual, y los
 * números de las aserciones son los de ese frasco.
 */
async function clinicaDePrueba(sufijo: string): Promise<Clinica> {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["inventario", "expediente", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  return conAlcanceTenant(tenantId, async (db) => {
    const persona = async (nombre: string, colegiatura: string | null, medico = true) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica,
                                 colegiatura, password_hash)
           VALUES ($1,$2,$3,$4,true,$5,'x') RETURNING id`,
          [
            tenantId,
            nombre,
            `${PREFIJO}-${sufijo}-${nombre.toLowerCase().replace(/ /g, "")}@probe.test`,
            medico,
            colegiatura,
          ]
        )
      ).rows[0].id;

    // EL NÚMERO DE COLEGIADO LLEVA EL SUFIJO porque
    // `colegiatura_admin_unica` es un índice único GLOBAL, no por
    // clínica: dos clínicas no pueden tener un administrador con el
    // mismo número. Tiene sentido —un número de colegiado es único en
    // el país— y la prueba tiene que respetarlo.
    const medico = await persona("Ana Colegiada", `CR-1234-${sufijo}`);
    const noMedico = await persona("Bruno Administra", null, false);
    const testigo = await persona("Carla Testigo", `CR-5678-${sufijo}`);

    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'RESG','Armario bajo llave',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // La sustancia: propia de la clínica, para no tocar la semilla de
    // plataforma desde una prueba.
    const sustancia = (
      await db.query<{ id: string }>(
        `INSERT INTO ctl_sustancias (tenant_id, pais_codigo, nombre, clase, lista, maximo_por_receta)
         VALUES ($1,'CR',$2,'psicotropico','Lista III', 1000) RETURNING id`,
        [tenantId, `Ketamina de prueba ${sufijo}`]
      )
    ).rows[0].id;

    const producto = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_productos
           (tenant_id, codigo, nombre, unidad_base, linea_negocio,
            sustancia_controlada_id, unidad_control, sustancia_por_unidad_base)
         VALUES ($1,$2,'Ketamina 50 mg/mL','mL','farmacia',$3,'mg',50) RETURNING id`,
        [tenantId, `CTL-${sufijo}`, sustancia]
      )
    ).rows[0].id;

    const presentacion = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_presentaciones
           (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
            para_compra, para_venta, para_consumo)
         VALUES ($1,$2,$3,'Frasco 10 mL',10,'mL',true,true,true) RETURNING id`,
        [tenantId, producto, `FRASCO-${sufijo}`]
      )
    ).rows[0].id;

    const lote = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                                costo_unitario, cantidad)
         VALUES ($1,$2,$3,'L-2027','2027-12-31', 1200, 0) RETURNING id`,
        [tenantId, producto, bodega]
      )
    ).rows[0].id;

    const propietario = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Dueño de prueba','8812-3456',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-cliente@probe.test`]
      )
    ).rows[0].id;

    const paciente = (
      await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nube','felino',$3) RETURNING id`,
        [tenantId, propietario, sufijo === "uno" ? 7701 : 7702]
      )
    ).rows[0].id;

    await db.query(
      `INSERT INTO ctl_configuracion (tenant_id, bodega_resguardo_id, responsable_id,
                                      frecuencia_arqueo_dias, dias_envase_abierto)
       VALUES ($1,$2,$3,30,28)
       ON CONFLICT (tenant_id) DO UPDATE SET bodega_resguardo_id = $2, responsable_id = $3`,
      [tenantId, bodega, medico]
    );

    return {
      tenantId,
      medico,
      noMedico,
      testigo,
      bodega,
      producto,
      presentacion,
      lote,
      sustancia,
      paciente,
      propietario,
    };
  });
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_controlados_19");
  await limpiar();

  try {
    const a = await clinicaDePrueba("uno");
    const b = await clinicaDePrueba("dos");

    // ===============================================================
    console.log("\n1. «ES CONTROLADO» SE DERIVA DE LA SUSTANCIA");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const p = await productoControlado(db, a.producto);
      assert(p !== null, "el producto con sustancia es controlado", p?.sustancia);
      assert(
        p?.unidadControl === "mg" && p?.unidadBase === "mL" && p?.sustanciaPorUnidadBase === 50,
        "y trae su unidad de control y cuánta sustancia hay por unidad base",
        { control: p?.unidadControl, base: p?.unidadBase, por: p?.sustanciaPorUnidadBase }
      );
      assert(
        aUnidadDeControl(p!, 10) === 500,
        "un frasco de 10 mL son 500 mg: la conversión sale del número, no del texto «500 mg»",
        aUnidadDeControl(p!, 10)
      );

      const bandera = await db.query<{ es_controlado: boolean }>(
        `SELECT es_controlado FROM inv_productos WHERE id = $1`,
        [a.producto]
      );
      assert(
        bandera.rows[0].es_controlado === true,
        "la columna `es_controlado` quedó en true sin que nadie la escriba: la calcula la base"
      );
      // LA GUARDA SE VE FALLAR: la bandera es generada y no se puede
      // escribir. Si alguien la vuelve editable, esto lo dice.
      let rechazo = "";
      await db.query("SAVEPOINT bandera");
      try {
        await db.query(`UPDATE inv_productos SET es_controlado = false WHERE id = $1`, [
          a.producto,
        ]);
        await db.query("RELEASE SAVEPOINT bandera");
      } catch (e) {
        rechazo = e instanceof Error ? e.message : String(e);
        await db.query("ROLLBACK TO SAVEPOINT bandera");
      }
      assert(
        rechazo.length > 0,
        "y NO se puede escribir a mano: es una columna generada",
        rechazo.slice(0, 80)
      );
    });

    // ===============================================================
    console.log("\n2. LOS TIPOS DE MOVIMIENTO QUE EXISTEN DE VERDAD");
    // ===============================================================
    {
      const reales = await pool.query<{ codigo: string }>(
        `SELECT codigo FROM inv_tipos_movimiento ORDER BY codigo`
      );
      const sinMapa = reales.rows
        .map((f) => f.codigo)
        .filter((c) => tipoDeAsientoPara(c) === null && c.indexOf("traslado") !== 0);
      assert(
        sinMapa.length === 0,
        "todos los tipos de movimiento tienen su tipo de asiento (menos los traslados, a propósito)",
        sinMapa
      );
      assert(
        tipoDeAsientoPara("atencion") === "administracion",
        "«atencion» es una administración: era el código que faltaba",
        tipoDeAsientoPara("atencion")
      );
      assert(
        tipoDeAsientoPara("inventario_inicial") === "entrada",
        "«inventario_inicial» es una entrada: el otro código que faltaba",
        tipoDeAsientoPara("inventario_inicial")
      );
    }

    // ===============================================================
    console.log("\n3. EL RECORRIDO COMPLETO DEL §13.2");
    // ===============================================================
    let envaseId = "";
    await conAlcanceTenant(a.tenantId, async (db) => {
      // 3.1 La entrada: un frasco de 10 mL = 500 mg.
      const entrada = await registrarMovimiento(db, a.tenantId, {
        tipo: "compra",
        productoId: a.producto,
        bodegaId: a.bodega,
        presentacionId: a.presentacion,
        cantidadPresentacion: 1,
        personaId: a.medico,
        lote: { numero: "L-2027", vencimiento: "2027-12-31", costoUnitario: 1200 },
        controlados: { documento: "Factura 00123" },
      });
      assert(entrada.length === 1, "la entrada registró su movimiento", entrada.length);

      const libro1 = await verLibro(db, a.tenantId);
      assert(
        libro1.length === 1 && libro1[0].tipo === "entrada" && libro1[0].cantidad === 500,
        "y el libro tiene UN asiento de entrada por 500 mg",
        libro1.map((l) => `${l.tipo} ${l.cantidad} ${l.unidad}`)
      );
      assert(
        libro1[0].saldo === 500,
        "con saldo 500 mg, calculado por la base y no por la aplicación",
        libro1[0].saldo
      );
      assert(
        libro1[0].documento === "Factura 00123",
        "y guarda el documento de respaldo",
        libro1[0].documento
      );

      // 3.2 Abrir el frasco NO mueve el libro.
      const envase = await abrirEnvase(db, a.tenantId, {
        productoId: a.producto,
        loteId: a.lote,
        presentacionId: a.presentacion,
        personaId: a.medico,
      });
      envaseId = envase.id;
      assert(
        envase.contenido === 500 && envase.unidad === "mg",
        "el frasco abierto tiene 500 mg",
        envase
      );
      const libro2 = await verLibro(db, a.tenantId);
      assert(
        libro2.length === 1,
        "y abrirlo NO escribió ningún asiento: la sustancia sigue en la clínica",
        libro2.length
      );

      // 3.3 Tres administraciones de 72 mg.
      for (let i = 0; i < 3; i++) {
        await administrarDesdeEnvase(db, a.tenantId, {
          envaseId: envase.id,
          dosis: 72,
          via: "intravenosa",
          pacienteId: a.paciente,
          personaId: a.medico,
          bodegaId: a.bodega,
        });
      }
      const abiertos = await envasesAbiertos(db, a.tenantId);
      assert(
        abiertos[0]?.contenidoRestante === 500 - 216,
        "al frasco le quedan 284 mg después de tres dosis de 72",
        abiertos[0]?.contenidoRestante
      );
      const saldos = await saldosDelLibro(db, a.tenantId);
      assert(
        saldos[0]?.saldo === 284,
        "y el libro dice lo mismo: 284 mg",
        saldos.map((s) => s.saldo)
      );

      // Y la línea de tiempo del paciente tiene los tres eventos (§11).
      const eventos = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_interacciones
          WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'controlado_administrado'`,
        [a.tenantId, a.paciente]
      );
      assert(
        Number(eventos.rows[0].n) === 3,
        "las tres administraciones dejaron su evento en la línea de tiempo del paciente",
        eventos.rows[0].n
      );

      // 3.4 El stock bajó lo mismo que el libro: 216 mg son 4,32 mL.
      const stock = await db.query<{ cantidad: string }>(
        `SELECT cantidad::text FROM inv_lotes WHERE id = $1`,
        [a.lote]
      );
      assert(
        Number(stock.rows[0].cantidad) === 10 - 4.32,
        "el stock del lote bajó 4,32 mL, que son los 216 mg administrados",
        stock.rows[0].cantidad
      );
    });

    // ===============================================================
    console.log("\n4. EL DESECHO SIN TESTIGO QUEDA PENDIENTE Y NO BAJA EL LIBRO");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const antes = (await saldosDelLibro(db, a.tenantId))[0]?.saldo;
      const r = await cerrarEnvase(db, a.tenantId, {
        envaseId,
        personaId: a.medico,
        bodegaId: a.bodega,
      });
      assert(
        r.cerrado === false,
        "sin testigo, cerrar el frasco NO lo cierra: deja una solicitud de desecho",
        r
      );
      const pendientes = await desechosPendientes(db, a.tenantId);
      assert(
        pendientes.length === 1 && pendientes[0].cantidad === 284,
        "y el desecho pendiente es por los 284 mg que sobraban",
        pendientes.map((p) => p.cantidad)
      );
      const despues = (await saldosDelLibro(db, a.tenantId))[0]?.saldo;
      assert(
        antes === despues,
        "el saldo del libro NO cambió: mientras nadie vio tirarlo, esa sustancia sigue estando",
        { antes, despues }
      );

      // El testigo no puede ser quien lo pidió.
      let mensaje = "";
      try {
        await confirmarDesecho(db, a.tenantId, {
          desechoId: pendientes[0].id,
          testigoId: a.medico,
          bodegaId: a.bodega,
        });
      } catch (e) {
        mensaje = e instanceof EnvaseNoDisponible ? e.motivo : String(e);
      }
      assert(
        mensaje === "sin_testigo",
        "y nadie puede ser testigo de su propio desecho",
        mensaje
      );

      // Con testigo de verdad, ahí sí sale del libro.
      await confirmarDesecho(db, a.tenantId, {
        desechoId: pendientes[0].id,
        testigoId: a.testigo,
        bodegaId: a.bodega,
      });
      const saldoFinal = (await saldosDelLibro(db, a.tenantId))[0]?.saldo;
      assert(saldoFinal === 0, "con testigo, el libro queda en cero: 216 + 284 = 500", saldoFinal);
      const abiertos = await envasesAbiertos(db, a.tenantId);
      assert(abiertos.length === 0, "y el frasco quedó cerrado", abiertos.length);

      const integridad = await verificarIntegridad(db, a.tenantId);
      assert(
        integridad.integro,
        `el libro está íntegro con sus ${integridad.asientos} asientos`,
        integridad.rotoEn
      );
    });

    // ===============================================================
    console.log("\n5. EL LIBRO NO SE EDITA NI SE BORRA");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const uno = (await verLibro(db, a.tenantId))[0];
      for (const [sql, que] of [
        [`UPDATE ctl_libro SET cantidad = 1 WHERE id = $1`, "UPDATE"],
        [`DELETE FROM ctl_libro WHERE id = $1`, "DELETE"],
      ] as const) {
        let mensaje = "";
        // EL SAVEPOINT NO ES ADORNO: un error de Postgres aborta la
        // transacción entera, y sin esto la primera aserción que espera
        // un rechazo rompía las cinco siguientes —que daban FALLO con
        // «current transaction is aborted» y parecían defectos—.
        await db.query("SAVEPOINT intento");
        try {
          await db.query(sql, [uno.id]);
          await db.query("RELEASE SAVEPOINT intento");
        } catch (e) {
          mensaje = e instanceof Error ? e.message : String(e);
          await db.query("ROLLBACK TO SAVEPOINT intento");
        }
        assert(
          mensaje.includes("no se puede"),
          `un ${que} sobre el libro se rechaza, y el mensaje dice qué hacer`,
          mensaje.slice(0, 90)
        );
      }
    });

    // ===============================================================
    console.log("\n6. EL SALDO NO PUEDE QUEDAR NEGATIVO");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      let mensaje = "";
      await db.query("SAVEPOINT negativo");
      try {
        await escribirAsiento(db, {
          tenantId: a.tenantId,
          productoId: a.producto,
          loteId: a.lote,
          tipo: "administracion",
          cantidad: -10,
          unidad: "mg",
          responsableId: a.medico,
        });
        await db.query("RELEASE SAVEPOINT negativo");
      } catch (e) {
        mensaje = e instanceof Error ? e.message : String(e);
        await db.query("ROLLBACK TO SAVEPOINT negativo");
      }
      assert(
        mensaje.includes("negativo"),
        "sacar 10 mg de un saldo de 0 se rechaza en la base, no en la aplicación",
        mensaje.slice(0, 90)
      );
    });

    // ===============================================================
    console.log("\n7. SIN COLEGIADO NO SE PRESCRIBE NI SE ADMINISTRA");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      // Entra otro frasco para tener con qué.
      await registrarMovimiento(db, a.tenantId, {
        tipo: "compra",
        productoId: a.producto,
        bodegaId: a.bodega,
        presentacionId: a.presentacion,
        cantidadPresentacion: 1,
        personaId: a.medico,
        lote: { numero: "L-2027", vencimiento: "2027-12-31", costoUnitario: 1200 },
      });
      const envase = await abrirEnvase(db, a.tenantId, {
        productoId: a.producto,
        loteId: a.lote,
        presentacionId: a.presentacion,
        personaId: a.medico,
      });

      let mensaje = "";
      try {
        await administrarDesdeEnvase(db, a.tenantId, {
          envaseId: envase.id,
          dosis: 10,
          personaId: a.noMedico,
          bodegaId: a.bodega,
        });
      } catch (e) {
        mensaje = e instanceof SinColegiatura ? e.message : `otro error: ${String(e)}`;
      }
      assert(
        mensaje.includes("colegiado"),
        "quien no es médico colegiado no puede administrar, y el mensaje dice dónde se carga el número",
        mensaje.slice(0, 110)
      );

      // Y el libro no tiene el asiento que esa administración habría
      // dejado: la negativa pasó ANTES de mover nada.
      const conSinColegio = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ctl_libro
          WHERE tenant_id = $1 AND responsable_id = $2`,
        [a.tenantId, a.noMedico]
      );
      assert(
        conSinColegio.rows[0].n === "0",
        "y no quedó ningún asiento suyo en el libro",
        conSinColegio.rows[0].n
      );
    });

    // ===============================================================
    console.log("\n8. LA RECETA EXIGE EL FORMULARIO OFICIAL");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const atencion = (
        await db.query<{ id: string }>(
          // `origen_sistema` y no una cita: el CHECK
          // `atencion_tiene_cita_o_origen` exige una de las dos, y
          // montar una cita para probar una receta sería traer media
          // agenda a esta prueba.
          `INSERT INTO atenciones (tenant_id, paciente_id, medico_id, estado, tipo_consulta,
                                   origen_sistema, origen_id)
           VALUES ($1,$2,$3,'borrador','consulta','verificador',$4) RETURNING id`,
          [a.tenantId, a.paciente, a.medico, `ctl-${Date.now()}`]
        )
      ).rows[0].id;

      let mensaje = "";
      try {
        await agregarLinea(
          db,
          a.tenantId,
          atencion,
          {
            presentacionId: a.presentacion,
            dosisCantidad: 2,
            dosisUnidad: "mL",
            cantidadTotal: 1,
            frecuenciaCodigo: "cada_12h",
            duracionCantidad: 3,
            duracionUnidad: "dias",
          },
          a.medico
        );
      } catch (e) {
        mensaje = e instanceof Error ? e.message : String(e);
      }
      assert(
        mensaje.includes("formulario oficial"),
        "una línea de controlado sin el número del formulario se rechaza",
        mensaje.slice(0, 110)
      );

      // Con el formulario, entra.
      const linea = await agregarLinea(
        db,
        a.tenantId,
        atencion,
        {
          presentacionId: a.presentacion,
          dosisCantidad: 2,
          dosisUnidad: "mL",
          cantidadTotal: 1,
          frecuenciaCodigo: "cada_12h",
          duracionCantidad: 3,
          duracionUnidad: "dias",
          formularioOficial: "JVD-00987",
        },
        a.medico
      );
      assert(
        linea.formularioOficial === "JVD-00987",
        "con el número, la línea entra y lo guarda",
        linea.formularioOficial
      );

      // Y el tope por sustancia se respeta: la sustancia de prueba tiene
      // 1000 mg de máximo y 30 frascos son 15 000 mg.
      let tope = "";
      try {
        await agregarLinea(
          db,
          a.tenantId,
          atencion,
          {
            presentacionId: a.presentacion,
            dosisCantidad: 2,
            dosisUnidad: "mL",
            cantidadTotal: 300,
            formularioOficial: "JVD-00988",
          },
          a.medico
        );
      } catch (e) {
        tope = e instanceof Error ? e.message : String(e);
      }
      assert(
        tope.includes("máximo por receta"),
        "y el máximo por receta de la sustancia se respeta",
        tope.slice(0, 110)
      );
    });

    // ===============================================================
    console.log("\n9. EL ARQUEO: DIFERENCIA, JUSTIFICACIÓN, AJUSTE Y AVISO");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const estado = await estadoDelArqueo(db, a.tenantId);
      assert(
        estado.vencido === true && estado.ultimoEn === null,
        "una clínica que lleva controlados y nunca arqueó está atrasada",
        estado
      );

      const arqueo = await abrirArqueo(db, a.tenantId, { personaId: a.medico });
      assert(arqueo.lineas.length > 0, "el arqueo abre con sus líneas", arqueo.lineas.length);

      // Sin contar todo, no cierra.
      let sinContar = "";
      try {
        await cerrarArqueo(db, a.tenantId, {
          arqueoId: arqueo.id,
          personaId: a.medico,
          testigoId: a.testigo,
        });
      } catch (e) {
        sinContar = e instanceof ArqueoNoValido ? e.motivo : String(e);
      }
      assert(sinContar === "sin_contar", "un arqueo a medias no se puede cerrar", sinContar);

      // Se cuentan todas; en una falta 20 mg.
      const linea = arqueo.lineas[0];
      await contarLinea(db, a.tenantId, {
        arqueoId: arqueo.id,
        lineaId: linea.id,
        contado: linea.saldoLibro - 20,
      });
      for (const l of arqueo.lineas.slice(1)) {
        await contarLinea(db, a.tenantId, {
          arqueoId: arqueo.id,
          lineaId: l.id,
          contado: l.saldoLibro,
        });
      }

      // Con diferencia y sin justificación, tampoco.
      let sinJust = "";
      try {
        await cerrarArqueo(db, a.tenantId, {
          arqueoId: arqueo.id,
          personaId: a.medico,
          testigoId: a.testigo,
        });
      } catch (e) {
        sinJust = e instanceof ArqueoNoValido ? e.motivo : String(e);
      }
      assert(
        sinJust === "sin_justificacion",
        "una diferencia sin explicación escrita no deja cerrar",
        sinJust
      );

      await contarLinea(db, a.tenantId, {
        arqueoId: arqueo.id,
        lineaId: linea.id,
        contado: linea.saldoLibro - 20,
        justificacion: "Se derramó al cargar la jeringa.",
      });

      // Y el testigo no puede ser quien contó.
      let mismoTestigo = "";
      try {
        await cerrarArqueo(db, a.tenantId, {
          arqueoId: arqueo.id,
          personaId: a.medico,
          testigoId: a.medico,
        });
      } catch (e) {
        mismoTestigo = e instanceof ArqueoNoValido ? e.motivo : String(e);
      }
      assert(
        mismoTestigo === "testigo_igual",
        "el testigo del arqueo tiene que ser otra persona",
        mismoTestigo
      );

      const cierre = await cerrarArqueo(db, a.tenantId, {
        arqueoId: arqueo.id,
        personaId: a.medico,
        testigoId: a.testigo,
      });
      assert(
        cierre.conDiferencia === 1 && cierre.ajustes === 1,
        "cierra con una diferencia y un ajuste en el libro",
        cierre
      );

      const asientos = await verLibro(db, a.tenantId, { tipo: "ajuste" });
      assert(
        asientos.length === 1 && asientos[0].cantidad === -20,
        "el ajuste es de −20 mg y lleva su justificación",
        { cantidad: asientos[0]?.cantidad, motivo: asientos[0]?.motivo }
      );
      assert(
        asientos[0]?.motivo?.includes("derramó") === true,
        "la justificación quedó escrita en el asiento",
        asientos[0]?.motivo
      );

      const arqueos = await verLibro(db, a.tenantId, { tipo: "arqueo" });
      const conDif = arqueos.find((x) => x.cantidad !== 0);
      assert(
        arqueos.length === arqueo.lineas.length,
        "y hay un asiento de arqueo por cada línea contada",
        { arqueos: arqueos.length, lineas: arqueo.lineas.length }
      );
      assert(
        conDif !== undefined && conDif.saldo === asientos[0].saldo + 20,
        "el asiento de arqueo NO movió el saldo: eso lo hizo el ajuste",
        { arqueo: conDif?.saldo, despuesDelAjuste: asientos[0].saldo }
      );

      // El aviso a la dirección (§8).
      const aviso = await db.query<{ n: string; estado: string }>(
        `SELECT count(*)::text AS n, max(estado) AS estado FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'arqueo_con_diferencia'`,
        [a.tenantId]
      );
      assert(
        Number(aviso.rows[0].n) > 0,
        "y la dirección recibió su aviso del arqueo con diferencia",
        aviso.rows[0]
      );

      const despues = await estadoDelArqueo(db, a.tenantId);
      assert(
        despues.vencido === false && despues.ultimoEn !== null,
        "después de arquear, la clínica queda al día",
        despues
      );
    });

    // ===============================================================
    console.log("\n10. LA CADENA DE HASH DETECTA UNA ALTERACIÓN");
    // ===============================================================
    // EL ROL DE LA APLICACIÓN NO PUEDE DESACTIVAR EL TRIGGER. Se
    // descubrió al escribir esta prueba: dentro de `conAlcanceTenant` el
    // `ALTER TABLE ... DISABLE TRIGGER` falla con «must be owner of
    // table ctl_libro». Es una propiedad del sistema que vale la pena
    // afirmar: ni con una inyección de SQL se puede apagar la
    // inmutabilidad del libro desde la aplicación.
    await conAlcanceTenant(a.tenantId, async (db) => {
      const antes = await verificarIntegridad(db, a.tenantId);
      assert(antes.integro, "el libro está íntegro antes de tocarlo", antes.asientos);

      let mensaje = "";
      await db.query("SAVEPOINT apagar");
      try {
        await db.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);
        await db.query("RELEASE SAVEPOINT apagar");
      } catch (e) {
        mensaje = e instanceof Error ? e.message : String(e);
        await db.query("ROLLBACK TO SAVEPOINT apagar");
      }
      assert(
        mensaje.includes("must be owner"),
        "el rol de la aplicación NO puede desactivar el trigger de inmutabilidad",
        mensaje.slice(0, 60)
      );
    });

    // La alteración se hace con el DUEÑO de la tabla, que es lo que
    // haría alguien con acceso directo a la base: de eso protege la
    // cadena de huellas.
    {
      const uno = await conAlcanceTenant(a.tenantId, async (db) =>
        (await verLibro(db, a.tenantId))[2]
      );
      await pool.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);
      await pool.query(`UPDATE ctl_libro SET cantidad = cantidad - 5 WHERE id = $1`, [uno.id]);
      await pool.query(`ALTER TABLE ctl_libro ENABLE TRIGGER trg_ctl_libro_inmutable`);

      const despues = await conAlcanceTenant(a.tenantId, (db) =>
        verificarIntegridad(db, a.tenantId)
      );
      assert(
        !despues.integro && despues.rotoEn?.id === uno.id,
        "la verificación encuentra el asiento alterado y dice cuál es",
        despues.rotoEn
      );

      await pool.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);
      await pool.query(`UPDATE ctl_libro SET cantidad = cantidad + 5 WHERE id = $1`, [uno.id]);
      await pool.query(`ALTER TABLE ctl_libro ENABLE TRIGGER trg_ctl_libro_inmutable`);
      const restaurado = await conAlcanceTenant(a.tenantId, (db) =>
        verificarIntegridad(db, a.tenantId)
      );
      assert(restaurado.integro, "y al deshacer el cambio vuelve a cerrar", restaurado.rotoEn);
    }

    // ===============================================================
    console.log("\n11. LAS ALERTAS, CON SU MOTIVO");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      // Un frasco vencido de verdad: se le pone fecha de ayer.
      await db.query(
        `UPDATE ctl_envases SET vence_en = CURRENT_DATE - 1
          WHERE tenant_id = $1 AND estado = 'abierto'`,
        [a.tenantId]
      );
      const alertas = await alertasDeControlados(db, a.tenantId);
      const clases = alertas.map((x) => x.clase);
      assert(
        clases.includes("envase_vencido"),
        "el frasco pasado de plazo aparece como alerta",
        clases
      );
      assert(
        clases.includes("diferencia_en_arqueo"),
        "y la diferencia del último arqueo también",
        clases
      );
      const vencido = alertas.find((x) => x.clase === "envase_vencido");
      assert(
        Array.isArray(vencido?.detalle) && (vencido?.detalle as unknown[]).length > 0,
        "y cada alerta trae el detalle que la sostiene, no solo el título",
        vencido?.detalle
      );
    });

    // ===============================================================
    console.log("\n12. EL REPORTE: PLANTILLA DEL PAÍS, PDF Y EXCEL");
    // ===============================================================
    await conAlcanceTenant(a.tenantId, async (db) => {
      const { tabla, plantilla } = await tablaDelLibro(db, a.tenantId, {});
      assert(plantilla !== null, "hay plantilla de reporte para Costa Rica", plantilla?.nombre);
      assert(
        plantilla?.validada === false,
        "y está marcada SIN VALIDAR con la autoridad",
        plantilla?.validada
      );
      assert(
        (tabla.aviso ?? "").includes("SIN VALIDAR"),
        "el documento lo dice, no solo la pantalla",
        tabla.aviso
      );
      assert(
        tabla.columnas.some((c) => c.clave === "formularioOficial"),
        "la plantilla incluye el número del formulario oficial",
        tabla.columnas.map((c) => c.clave)
      );

      const pdf = await libroPdf(db, a.tenantId, {});
      assert(
        pdf.length > 1000 && pdf.subarray(0, 4).toString() === "%PDF",
        "el PDF se genera de verdad",
        pdf.length
      );
      const xlsx = await libroExcel(db, a.tenantId, {});
      assert(
        xlsx.length > 500 && xlsx.subarray(0, 2).toString() === "PK",
        "y el Excel también",
        xlsx.length
      );
    });

    // ===============================================================
    console.log("\n13. NO HAY FUGA ENTRE CLÍNICAS");
    // ===============================================================
    await conAlcanceTenant(b.tenantId, async (db) => {
      const libro = await verLibro(db, b.tenantId);
      assert(libro.length === 0, "la clínica vecina no ve ni un asiento de la primera", libro.length);
      const saldos = await saldosDelLibro(db, b.tenantId);
      assert(saldos.length === 0, "ni un saldo", saldos.length);
      const envases = await envasesAbiertos(db, b.tenantId);
      assert(envases.length === 0, "ni un frasco abierto", envases.length);
      const sus = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ctl_sustancias WHERE nombre LIKE $1`,
        ["%de prueba uno%"]
      );
      assert(
        sus.rows[0].n === "0",
        "ni la sustancia propia de la otra clínica",
        sus.rows[0].n
      );
    });
    // ===============================================================
    console.log("\n14. AGREGAR, EDITAR Y VERIFICAR SUSTANCIAS");
    // ===============================================================
    //
    // EL DEFECTO QUE CIERRA ESTA SECCIÓN: hasta la migración 257 la
    // etiqueta «Sin verificar» de las diez sustancias sembradas no se
    // podía quitar nunca, porque `verificarSustancia` escribía
    // `WHERE tenant_id = $2` sobre `ctl_sustancias` y esas filas tienen
    // `tenant_id IS NULL`. Eran justo las únicas que una clínica usa.
    await conAlcanceTenant(a.tenantId, async (db) => {
      const persona = (
        await db.query<{ id: string }>(`SELECT id FROM personas WHERE tenant_id = $1 LIMIT 1`, [
          a.tenantId,
        ])
      ).rows[0].id;

      // --- Verificar una de PLATAFORMA (el defecto) ----------------
      const deLista = (await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })).find(
        (x) => !x.propia
      );
      assert(deLista !== undefined, "hay sustancias de la lista del país para probar", deLista?.nombre);
      if (deLista) {
        assert(!deLista.verificada, "y nacen sin verificar", deLista.verificada);
        await verificarSustancia(db, a.tenantId, {
          id: deLista.id,
          personaId: persona,
          verificada: true,
          norma: "Reglamento 37111-S, Lista II",
          notas: "Revisado contra el reglamento publicado.",
        });
        const despues = (
          await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })
        ).find((x) => x.id === deLista.id);
        assert(
          despues?.verificada === true,
          "una sustancia de la lista del país SE PUEDE verificar (antes era imposible)",
          despues?.verificada
        );
        assert(
          despues?.verificadaNorma === "Reglamento 37111-S, Lista II",
          "y queda contra qué norma se verificó",
          despues?.verificadaNorma
        );
        assert(
          Boolean(despues?.verificadaPorNombre) && Boolean(despues?.verificadaEn),
          "con quién y cuándo",
          { quien: despues?.verificadaPorNombre, cuando: despues?.verificadaEn }
        );

        // Sin la norma no se verifica: una casilla sin documento detrás
        // no es una verificación.
        let sinNorma = false;
        try {
          await verificarSustancia(db, a.tenantId, {
            id: deLista.id,
            personaId: persona,
            verificada: true,
            norma: "   ",
          });
        } catch (e) {
          sinNorma = e instanceof SustanciaNoValida;
        }
        assert(sinNorma, "sin decir contra qué norma, NO se puede verificar");

        // Y se puede quitar.
        await verificarSustancia(db, a.tenantId, {
          id: deLista.id,
          personaId: persona,
          verificada: false,
        });
        const quitada = (
          await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })
        ).find((x) => x.id === deLista.id);
        assert(quitada?.verificada === false, "quitar la verificación la devuelve a «Sin verificar»");
      }

      // --- Agregar una propia --------------------------------------
      const creada = await crearSustancia(db, a.tenantId, {
        nombre: `${PREFIJO} fenobarbital propio`,
        clase: "psicotropico",
        lista: "Lista IV",
        notas: "Agregada por la clínica.",
      });
      const propia = (await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })).find(
        (x) => x.id === creada.id
      );
      assert(propia?.propia === true, "la clínica puede agregar una sustancia propia", propia?.nombre);
      assert(propia?.verificada === false, "y nace sin verificar, como las de fábrica");
      assert(propia?.lista === "Lista IV", "con su lista o anexo", propia?.lista);

      // --- Editar la propia, incluido VACIAR un campo --------------
      await guardarSustancia(db, a.tenantId, {
        id: creada.id,
        nombre: `${PREFIJO} fenobarbital editado`,
        clase: "estupefaciente",
        maximoPorReceta: 30,
      });
      let editada = (await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })).find(
        (x) => x.id === creada.id
      );
      assert(editada?.nombre.endsWith("editado") === true, "editar le cambia el nombre", editada?.nombre);
      assert(editada?.clase === "estupefaciente", "y la clase", editada?.clase);
      assert(editada?.maximoPorReceta === 30, "y el máximo por receta", editada?.maximoPorReceta);
      assert(editada?.lista === "Lista IV", "sin tocar lo que no se mandó", editada?.lista);

      // VACIAR: con el COALESCE anterior el valor viejo volvía solo.
      await guardarSustancia(db, a.tenantId, { id: creada.id, lista: null, notas: "" });
      editada = (await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })).find(
        (x) => x.id === creada.id
      );
      assert(editada?.lista === null, "borrar la lista en la pantalla la deja vacía de verdad", editada?.lista);
      assert(editada?.notas === null, "y lo mismo las notas", editada?.notas);

      // --- Las de plataforma NO se editan --------------------------
      if (deLista) {
        let ajena = false;
        try {
          await guardarSustancia(db, a.tenantId, { id: deLista.id, nombre: "Otra cosa" });
        } catch (e) {
          ajena = e instanceof SustanciaNoValida && e.motivo === "ajena";
        }
        assert(ajena, "una sustancia de la lista del país NO se puede editar: se duplica");

        // Pero sí se puede dejar de manejar.
        await guardarSustancia(db, a.tenantId, { id: deLista.id, activa: false });
        const apagada = (
          await sustanciasDeLaClinica(db, a.tenantId, { incluirInactivas: true })
        ).find((x) => x.id === deLista.id);
        assert(apagada?.activa === false, "de ella sí se elige si la clínica la maneja o no");
        await guardarSustancia(db, a.tenantId, { id: deLista.id, activa: true });
      }

      // --- El conteo de «sin verificar» es por clínica -------------
      const cfg = await configuracionDeControlados(db, a.tenantId);
      assert(
        typeof cfg.sustanciasSinVerificar === "number",
        "la configuración cuenta las sustancias en uso sin verificar",
        cfg.sustanciasSinVerificar
      );
    });

    // La verificación de una clínica NO la hereda la vecina: es el
    // motivo de que viva en su propia tabla y no en la fila compartida.
    await conAlcanceTenant(a.tenantId, async (db) => {
      const persona = (
        await db.query<{ id: string }>(`SELECT id FROM personas WHERE tenant_id = $1 LIMIT 1`, [
          a.tenantId,
        ])
      ).rows[0].id;
      const deLista = (await sustanciasDeLaClinica(db, a.tenantId)).find((x) => !x.propia);
      if (deLista) {
        await verificarSustancia(db, a.tenantId, {
          id: deLista.id,
          personaId: persona,
          verificada: true,
          norma: "Reglamento 37111-S",
        });
      }
    });
    await conAlcanceTenant(b.tenantId, async (db) => {
      const sus = await sustanciasDeLaClinica(db, b.tenantId);
      assert(
        sus.length > 0 && sus.every((x) => !x.verificada),
        "la clínica vecina NO hereda la verificación: ve la misma lista sin verificar",
        sus.filter((x) => x.verificada).map((x) => x.nombre)
      );
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
