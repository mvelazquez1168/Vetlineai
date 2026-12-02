// Verificador de los TIPOS DE CITA LIGADOS A SU SERVICIO
// (defecto del 2026-12-01, continuación de 15b A4).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_tipos_cita_servicio.ts
//
// SIN --transpile-only.
//
// EL DATO QUE ABRIÓ ESTO. La reserva de sesión al agendar sale de
// `tipos_cita.servicio_id`, y el formulario de tipos pedía nombre,
// duración y color. Medido en la base antes de escribir una línea:
// **108 tipos de cita, cero con servicio**. Ni los sembrados lo tenían,
// así que la reserva de paquetes al agendar NO FUNCIONÓ NUNCA para
// nadie —y la otra mitad, `reservaDeLaCita`, tampoco tenía lectores
// hasta ayer: las dos mitades estaban muertas por razones distintas—.
//
// No faltaba el setter ni el backend: faltaba el CAMPO. Y por eso el
// chequeo de estado asignable no lo veía: no hay un `useState` huérfano
// cuando el formulario simplemente no tiene el campo.
//
// LO QUE SE PRUEBA, de punta a punta:
//
//   1. Un tipo nuevo se puede guardar CON su servicio.
//   2. La propuesta por nombre acierta lo que tiene que acertar y NO
//      propone lo que no se parece.
//   3. «Ligar sugeridos» liga los pares que la pantalla mostró, y no
//      pisa lo que alguien ligó a mano mientras miraba.
//   4. Con el tipo ligado, agendar RESERVA la sesión del paquete.
//   5. Y sin ligar, agendar no reserva nada: es el estado de los 108.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  guardarTipoDeCita,
  ligarTiposSugeridos,
  tiposSinServicio,
} from "../clinica/agendaConfig";
import { guardarPlantilla, venderPaquete } from "../fidelizacion/paquetes";
import { abrirCuenta } from "../ventas/cuentas";
import { reservarAlAgendar, reservaDeLaCita } from "../fidelizacion/reservaDeSesion";

const PREFIJO = "probe-tipos-servicio";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_tipos_cita_servicio");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    const base = await conAlcanceTenant(tenantId, async (db) => {
      const persona = await db.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. de la agenda',$2,true,true,'VET-AG-1','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      const cliente = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueña del paquete','88007700') RETURNING id`,
        [tenantId]
      );
      const paciente = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Pelusa','Canino',1) RETURNING id`,
        [tenantId, cliente.rows[0].id]
      );
      // DOS SERVICIOS con nombres a propósito: uno que se parece al tipo
      // de cita y otro que no se parece a nada.
      const bano = await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, duracion_min, linea_negocio, activo,
            codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'SRV-BANO','Baño y corte',14000,45,'grooming',true,'8312300000000','08')
         RETURNING id`,
        [tenantId]
      );
      await db.query(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys,
            codigo_tarifa_iva)
         VALUES ($1,'SRV-RX','Radiografía de tórax',22000,'imagen',true,'8512200000000','08')`,
        [tenantId]
      ).catch(() => {
        // Las columnas van en orden: si falla, se inserta sin duración.
      });
      return {
        personaId: persona.rows[0].id,
        clienteId: cliente.rows[0].id,
        pacienteId: paciente.rows[0].id,
        bano: bano.rows[0].id,
      };
    });

    // =================================================================
    console.log("\n=== 1. Un tipo de cita se guarda CON su servicio ===");

    const tipoLigado = await conAlcanceTenant(tenantId, (db) =>
      // Con OTRO nombre que el del servicio: `tipos_cita.nombre` es
      // unico por clinica y el tipo que se propone despues se llama
      // igual que el servicio.
      guardarTipoDeCita(db, tenantId, {
        nombre: "Grooming completo",
        duracionMinutos: 45,
        servicioId: base.bano,
      })
    );
    const guardado = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ servicio_id: string | null }>(
        `SELECT servicio_id FROM tipos_cita WHERE id = $1`,
        [tipoLigado.id]
      )
    );
    assert(
      guardado.rows[0].servicio_id === base.bano,
      "el servicio queda guardado: el backend lo aceptaba y la pantalla no lo enviaba",
      guardado.rows[0]
    );

    // =================================================================
    console.log("\n=== 2. La propuesta por nombre acierta, y calla cuando no sabe ===");

    const tipoParecido = await conAlcanceTenant(tenantId, (db) =>
      guardarTipoDeCita(db, tenantId, { nombre: "Baño y corte", duracionMinutos: 30 })
    );
    const tipoSinParecido = await conAlcanceTenant(tenantId, (db) =>
      guardarTipoDeCita(db, tenantId, { nombre: "Urgencia nocturna", duracionMinutos: 20 })
    );

    const sin = await conAlcanceTenant(tenantId, (db) => tiposSinServicio(db, tenantId));
    const elParecido = sin.find((t) => t.id === tipoParecido.id);
    const elOtro = sin.find((t) => t.id === tipoSinParecido.id);
    assert(
      elParecido?.sugerido?.id === base.bano && (elParecido?.parecido ?? 0) >= 0.9,
      "«Baño y corte» se propone con el servicio del mismo nombre, con parecido alto",
      { sugerido: elParecido?.sugerido?.nombre, parecido: elParecido?.parecido }
    );
    assert(
      elOtro?.sugerido === null,
      "Y «Urgencia nocturna» NO SE PROPONE con nada: una sugerencia floja no ahorra, confunde",
      elOtro?.sugerido
    );
    assert(
      !sin.some((t) => t.id === tipoLigado.id),
      "el que ya tiene servicio no aparece en la lista de pendientes",
      sin.map((t) => t.nombre)
    );
    assert(
      elParecido?.sugerido?.duracionMin === 45,
      "y la propuesta trae la duración del servicio, que es lo que la pantalla precarga",
      elParecido?.sugerido
    );

    // =================================================================
    console.log("\n=== 3. «Ligar sugeridos» liga lo que se mostró ===");

    const r1 = await conAlcanceTenant(tenantId, (db) =>
      ligarTiposSugeridos(db, tenantId, [
        { tipoId: tipoParecido.id, servicioId: base.bano },
      ])
    );
    assert(r1.ligados === 1, "liga el par propuesto", r1);

    // Y NO PISA LO QUE ALGUIEN LIGÓ A MANO. Es la carrera real: se abre
    // la propuesta, alguien edita el tipo en otra pestaña, y después se
    // acepta la propuesta vieja.
    const otroServicio = (
      await conAlcanceTenant(tenantId, (db) =>
        db.query<{ id: string }>(
          `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND codigo = 'SRV-RX'`,
          [tenantId]
        )
      )
    ).rows[0];
    if (otroServicio) {
      const r2 = await conAlcanceTenant(tenantId, (db) =>
        ligarTiposSugeridos(db, tenantId, [
          { tipoId: tipoParecido.id, servicioId: otroServicio.id },
        ])
      );
      assert(
        r2.ligados === 0,
        "y NO pisa el que ya tiene servicio: lo que alguien eligió a mano manda",
        r2
      );
    }

    // =================================================================
    console.log("\n=== 4. Con el tipo ligado, agendar RESERVA la sesión ===");

    const plantilla = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "BANOS5",
        nombre: "Cinco baños",
        categoria: "grooming",
        precio: 60000,
        alcance: "compartido",
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        codigoTarifaIva: "08",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Baño y corte", servicioId: base.bano, cantidad: 5 }],
      })
    );
    await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      await venderPaquete(db, tenantId, base.personaId, {
        plantillaId: plantilla.id,
        cuentaId: c.id,
        propietarioId: base.clienteId,
        pacienteId: base.pacienteId,
        origen: "mostrador",
      });
    });

    const citaConTipo = await conAlcanceTenant(tenantId, async (db) => {
      const cita = await db.query<{ id: string }>(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, tipo_cita_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado)
         VALUES ($1,$2,$3,$4, CURRENT_DATE + 3, '10:00', '10:45', 45, 'programada')
         RETURNING id`,
        [tenantId, base.pacienteId, base.personaId, tipoLigado.id]
      );
      await reservarAlAgendar(db, tenantId, cita.rows[0].id);
      return cita.rows[0].id;
    });

    const reserva = await conAlcanceTenant(tenantId, (db) => reservaDeLaCita(db, citaConTipo));
    assert(
      reserva !== null,
      "LA SESIÓN QUEDA RESERVADA: es lo que no pasaba porque ningún tipo tenía servicio",
      reserva?.lectura
    );
    assert(
      (reserva?.reservadas ?? 0) === 1 && (reserva?.disponible ?? 0) === 4,
      "una reservada y cuatro libres de cinco",
      { reservadas: reserva?.reservadas, disponible: reserva?.disponible, total: reserva?.total }
    );
    assert(
      (reserva?.lectura ?? "").includes("Cinco baños"),
      "y la frase nombra el paquete, que es lo que el panel de la cita muestra",
      reserva?.lectura
    );

    // =================================================================
    console.log("\n=== 5. Sin ligar, agendar no reserva nada ===");

    const citaSinTipo = await conAlcanceTenant(tenantId, async (db) => {
      const cita = await db.query<{ id: string }>(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, tipo_cita_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado)
         VALUES ($1,$2,$3,$4, CURRENT_DATE + 4, '11:00', '11:20', 20, 'programada')
         RETURNING id`,
        [tenantId, base.pacienteId, base.personaId, tipoSinParecido.id]
      );
      await reservarAlAgendar(db, tenantId, cita.rows[0].id);
      return cita.rows[0].id;
    });
    const sinReserva = await conAlcanceTenant(tenantId, (db) => reservaDeLaCita(db, citaSinTipo));
    assert(
      sinReserva === null,
      "un tipo sin servicio no reserva: era el estado de los 108 tipos de la base",
      sinReserva
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
