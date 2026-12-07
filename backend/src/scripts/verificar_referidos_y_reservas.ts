/**
 * BENEFICIOS DE REFERIDO EN LA CAJA Y RESERVA DE SESIÓN AL AGENDAR —
 * revisión de la tarde del 2026-11-30, §5.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_referidos_y_reservas.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUÉ PRUEBA, Y POR QUÉ ESO
 * ---------------------------------------------------------------------
 *
 * 1. EL BENEFICIO CAMBIA EL TOTAL. Lo que había era un cartel:
 *    `marcarBeneficioAplicado` cambiaba el estado del beneficio y el
 *    cargo seguía costando lo mismo. La aserción central compara el neto
 *    de la cuenta ANTES y DESPUÉS.
 *
 * 2. Y LLEVA SU CÓDIGO DE HACIENDA. Cobrar menos sin el código deja un
 *    comprobante que no explica por qué esa línea salió más barata.
 *
 * 3. EL TOPE NO LO FRENA. Un programa de referidos del 20 % contra un
 *    tope de descuento del 10 %: sin `yaAprobado` el beneficio sería
 *    imposible de aplicar, que es lo que pasó en la demostración del
 *    15b.
 *
 * 4. RESERVADO NO ES USADO, y las dos cosas juntas no pasan del total:
 *    se agenda, se comprueba que el disponible bajó sin que suba
 *    `usado`, y que el CHECK de la base impide sobregirar.
 *
 * 5. SE LIBERA SOLA. Se cancela la cita con un UPDATE directo —sin
 *    pasar por ninguna función del backend— para probar que la
 *    liberación vive en el TRIGGER. Si estuviera en el código de la
 *    ruta, esta aserción fallaría.
 */
import { pool } from "../db";
import { hoyEnLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { abrirCuenta, agregarCargo, totalDeCuenta } from "../ventas/cuentas";
import { aplicarBeneficioALinea } from "../fidelizacion/beneficioEnCaja";
import {
  reservaDeLaCita,
  reservarAlAgendar,
  consumirReservaDeCita,
} from "../fidelizacion/reservaDeSesion";
import { paquetesDelCliente } from "../fidelizacion/consumoPaquetes";
import { costoDeBeneficios } from "../fidelizacion/costoDeBeneficios";
import { tablero } from "../fidelizacion/tablero";
import { guardarPrograma, sembrarProgramas } from "../fidelizacion/programas";
import { inscribir } from "../fidelizacion/motor";
import { guardarPoliticas, registrarConsentimiento } from "../crm/consentimientos";
import { correrFidelizacionDe } from "../jobs/fidelizacion.job";

const PREFIJO = "probe-refres";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function rechaza(fn: () => Promise<unknown>, frag: string, msg: string): Promise<void> {
  total += 1;
  try {
    await fn();
    console.log(`[FALLO] ${msg} — no falló`);
    ok = false;
  } catch (err) {
    const texto = err instanceof Error ? err.message : String(err);
    const bien = texto.toLowerCase().includes(frag.toLowerCase());
    console.log(`[${bien ? "OK" : "FALLO"}] ${msg}`, bien ? "" : `dijo: ${texto}`);
    if (!bien) ok = false;
  }
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_referidos_y_reservas");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "inventario", "expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  // LOS MOTIVOS NO SE SIEMBRAN ACA: las migraciones 204 y 205 los dejan en
  // el catalogo de la PLATAFORMA (`tenant_id` NULL), asi que una clinica
  // nueva —como esta— ya los tiene. La primera version de esta prueba los
  // insertaba por tenant y eso tapaba un defecto real: la semilla tambien
  // era por tenant, y ninguna clinica creada despues de la migracion
  // habria podido aplicar un beneficio.
  //
  // Lo que si se siembra es un motivo corriente, para la rama de «a mano».
  await pool.query(
    `INSERT INTO vta_motivos_descuento (tenant_id, etiqueta, codigo_hacienda, exige_autorizacion,
                                        activo, orden)
     VALUES ($1,'Cliente frecuente','02',false,true,10)
     ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Doctora Referida',$2,'x',true,'VET-REF','activo') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente referido','88884444') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const otro = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Otro cliente','88885555') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nala','Canino',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;
    const servicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio,
                                    codigo_cabys, codigo_tarifa_iva, activo)
         VALUES ($1,'BAN','Baño completo','grooming',15000,'8511100000000','08',true)
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // EL TOPE DE LA CLÍNICA: 10 %. El beneficio va a ser del 20 %.
    await pool.query(
      `INSERT INTO vta_parametros (tenant_id, umbral_diferencia_arqueo, descuento_maximo_pct)
       VALUES ($1, 2000, 10)`,
      [tenantId]
    );

    // =================================================================
    console.log("\n=== 1. El beneficio de referido CAMBIA EL TOTAL ===");
    const cuenta = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, { propietarioId: cliente })
    );
    const linea = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        origen: "mostrador",
        servicioId: servicio,
        cantidad: 1,
        personaId: medico,
      })
    );
    const antes = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuenta.id));

    const beneficio = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_beneficios (tenant_id, propietario_id, rol, tipo, porcentaje, estado)
         VALUES ($1,$2,'referido','descuento',20,'pendiente') RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;

    const r = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: beneficio,
        cargoId: linea.id,
        personaId: medico,
      })
    );
    const despues = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuenta.id));
    assert(
      r.descuento === 3000 && despues.neto === antes.neto - 3000,
      "EL TOTAL BAJA 3 000 (20 % de 15 000): antes esto era un cartel que no movía el total",
      { antes: antes.neto, despues: despues.neto, descuento: r.descuento }
    );
    assert(
      despues.descuentos === 3000,
      "y queda como DESCUENTO de la cuenta, no como un precio más bajo",
      despues.descuentos
    );

    const guardado = await pool.query<{
      descuento: string;
      descuento_codigo: string | null;
      descuento_naturaleza: string | null;
      precio_unitario: string;
    }>(
      `SELECT descuento::text, descuento_codigo, descuento_naturaleza, precio_unitario::text
         FROM vta_cargos WHERE id = $1`,
      [linea.id]
    );
    assert(
      guardado.rows[0].descuento_codigo === "06",
      "CON SU CÓDIGO DE HACIENDA (06, promoción): el comprobante tiene que explicar la rebaja",
      guardado.rows[0]
    );
    assert(
      Number(guardado.rows[0].precio_unitario) === 15000,
      "y el precio de la línea NO se tocó: la rebaja es un descuento, no otro precio",
      guardado.rows[0].precio_unitario
    );
    assert(
      guardado.rows[0].descuento_naturaleza === "Beneficio de referido",
      "y la naturaleza dice qué fue",
      guardado.rows[0].descuento_naturaleza
    );

    // =================================================================
    console.log("\n=== 2. El tope del 10 % no frena un beneficio del 20 % ===");
    // Es la aserción que justifica `yaAprobado`: lo autorizó el programa
    // cuando el referido calificó, no el cajero. Ya quedó demostrado
    // arriba —el 20 % se aplicó contra un tope del 10 %—, así que acá se
    // comprueba lo contrario: un descuento A MANO del 20 % SÍ se frena.
    const linea2 = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        origen: "mostrador",
        servicioId: servicio,
        cantidad: 1,
        personaId: medico,
      })
    );
    const { editarLinea } = await import("../ventas/lineas");
    const motivo = (
      await pool.query<{ id: string }>(
        `SELECT id FROM vta_motivos_descuento WHERE tenant_id = $1 AND activo
          AND etiqueta <> 'Beneficio de referido' ORDER BY orden LIMIT 1`,
        [tenantId]
      )
    ).rows[0]?.id;
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: linea2.id,
            descuento: 3000,
            motivoDescuentoId: motivo,
            personaId: medico,
            puedeEditarPrecio: false,
          })
        ),
      "autoriza",
      "el MISMO 20 % puesto a mano SÍ choca con el tope: `yaAprobado` no es una puerta de escape"
    );

    // =================================================================
    console.log("\n=== 3. Un beneficio de otro cliente no se usa ===");
    const ajeno = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_beneficios (tenant_id, propietario_id, rol, tipo, porcentaje, estado)
         VALUES ($1,$2,'referido','descuento',20,'pendiente') RETURNING id`,
        [tenantId, otro]
      )
    ).rows[0].id;
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          aplicarBeneficioALinea(db, tenantId, {
            beneficioId: ajeno,
            cargoId: linea2.id,
            personaId: medico,
          })
        ),
      "otro cliente",
      "un beneficio de referido NO se transfiere"
    );
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          aplicarBeneficioALinea(db, tenantId, {
            beneficioId: beneficio,
            cargoId: linea2.id,
            personaId: medico,
          })
        ),
      "aplicado",
      "y uno ya aplicado no se aplica dos veces"
    );

    // =================================================================
    console.log("\n=== 4. Reservado no es usado, y la suma no pasa del total ===");
    const plantilla = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, nombre, categoria, precio,
                                             alcance, vigencia_dias, activa)
         VALUES ($1,'PQ-BAN','Plan de 3 baños','grooming',40000,'una_mascota',365,true)
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const componente = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_paquete_componentes (tenant_id, plantilla_id, etiqueta, servicio_id,
                                              cantidad, valor_referencia, orden)
         VALUES ($1,$2,'Baños',$3,3,13333.33,1) RETURNING id`,
        [tenantId, plantilla, servicio]
      )
    ).rows[0].id;
    const paquete = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_paquetes (tenant_id, plantilla_id, propietario_id, paciente_id,
                                   precio_cobrado, vence_en, estado)
         VALUES ($1,$2,$3,$4,40000, CURRENT_DATE + 365,'vigente') RETURNING id`,
        [tenantId, plantilla, cliente, paciente]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO fid_paquete_saldos (tenant_id, paquete_id, componente_id, total, usado,
                                       valor_referencia)
       VALUES ($1,$2,$3,3,0,13333.33)`,
      [tenantId, paquete, componente]
    );

    const tipoCita = (
      await pool.query<{ id: string }>(
        `INSERT INTO tipos_cita (tenant_id, nombre, duracion_minutos, linea_negocio, servicio_id,
                                 activo)
         VALUES ($1,'Baño',60,'grooming',$2,true) RETURNING id`,
        [tenantId, servicio]
      )
    ).rows[0].id;

    const crearCita = async (enDias: number) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                              duracion_minutos, motivo_consulta, estado, tipo_cita_id)
           VALUES ($1,$2,$3, CURRENT_DATE + $4::int, '10:00','11:00',60,'Baño','confirmada',$5)
           RETURNING id`,
          [tenantId, paciente, medico, enDias, tipoCita]
        )
      ).rows[0].id;

    const cita1 = await crearCita(2);
    const reserva1 = await conAlcanceTenant(tenantId, (db) =>
      reservarAlAgendar(db, tenantId, cita1)
    );
    assert(
      reserva1 !== null && reserva1.disponible === 2 && reserva1.reservadas === 1,
      "al agendar queda 1 reservada y el disponible baja a 2 de 3",
      reserva1
    );
    const saldo1 = await pool.query<{ usado: string; reservado: string }>(
      `SELECT usado::text, reservado::text FROM fid_paquete_saldos WHERE paquete_id = $1`,
      [paquete]
    );
    assert(
      Number(saldo1.rows[0].usado) === 0 && Number(saldo1.rows[0].reservado) === 1,
      "Y `usado` SIGUE EN CERO: la sesión se gasta cuando el servicio se hace, no cuando se promete",
      saldo1.rows[0]
    );
    const insignia = await conAlcanceTenant(tenantId, (db) =>
      paquetesDelCliente(db, tenantId, cliente)
    );
    assert(
      insignia[0].insignia.includes("quedan 2 de 3") &&
        insignia[0].insignia.includes("1 reservada"),
      "y la insignia lo dice: «quedan 2 de 3, 1 reservada(s)»",
      insignia[0].insignia
    );

    // La misma cita, dos veces: no reserva dos.
    await conAlcanceTenant(tenantId, (db) => reservarAlAgendar(db, tenantId, cita1));
    const saldoRepetido = await pool.query<{ reservado: string }>(
      `SELECT reservado::text FROM fid_paquete_saldos WHERE paquete_id = $1`,
      [paquete]
    );
    assert(
      Number(saldoRepetido.rows[0].reservado) === 1,
      "guardar la misma cita dos veces NO compromete dos sesiones (UNIQUE por cita)",
      saldoRepetido.rows[0].reservado
    );

    // Tres citas para las tres sesiones, y la cuarta no reserva.
    const cita2 = await crearCita(3);
    const cita3 = await crearCita(4);
    await conAlcanceTenant(tenantId, (db) => reservarAlAgendar(db, tenantId, cita2));
    await conAlcanceTenant(tenantId, (db) => reservarAlAgendar(db, tenantId, cita3));
    const cita4 = await crearCita(5);
    const sinCupo = await conAlcanceTenant(tenantId, (db) =>
      reservarAlAgendar(db, tenantId, cita4)
    );
    assert(
      sinCupo === null,
      "LA CUARTA CITA NO RESERVA NADA: el paquete de tres ya está comprometido entero",
      sinCupo
    );

    // =================================================================
    console.log("\n=== 5. Se libera sola: la cancelación es un TRIGGER ===");
    // SE CANCELA CON UN UPDATE DIRECTO, sin pasar por ninguna función
    // del backend. Si la liberación viviera en la ruta de la agenda,
    // esta aserción fallaría — y eso es justo lo que se quiere impedir:
    // una cita se cancela desde cuatro pantallas distintas.
    await pool.query(`UPDATE citas SET estado = 'cancelada' WHERE id = $1`, [cita3]);
    const trasCancelar = await pool.query<{ reservado: string }>(
      `SELECT reservado::text FROM fid_paquete_saldos WHERE paquete_id = $1`,
      [paquete]
    );
    assert(
      Number(trasCancelar.rows[0].reservado) === 2,
      "cancelar la cita LIBERA su sesión, sin que ninguna función del backend intervenga",
      trasCancelar.rows[0].reservado
    );
    const reservaCancelada = await pool.query<{ estado: string; motivo_liberada: string }>(
      `SELECT estado, motivo_liberada FROM fid_paquete_reservas WHERE cita_id = $1`,
      [cita3]
    );
    assert(
      reservaCancelada.rows[0].estado === "liberada" &&
        reservaCancelada.rows[0].motivo_liberada === "cita_cancelada",
      "y queda el motivo: no es lo mismo que la cancelaron que que el cliente no vino",
      reservaCancelada.rows[0]
    );

    await pool.query(`UPDATE citas SET estado = 'no_show' WHERE id = $1`, [cita2]);
    const trasAusencia = await pool.query<{ reservado: string }>(
      `SELECT reservado::text FROM fid_paquete_saldos WHERE paquete_id = $1`,
      [paquete]
    );
    assert(
      Number(trasAusencia.rows[0].reservado) === 1,
      "y la ausencia también la libera",
      trasAusencia.rows[0].reservado
    );

    // =================================================================
    console.log("\n=== 6. Consumir la reserva baja `reservado`, no `usado` ===");
    const consumida = await conAlcanceTenant(tenantId, (db) =>
      consumirReservaDeCita(db, cita1)
    );
    const saldoFinal = await pool.query<{ usado: string; reservado: string }>(
      `SELECT usado::text, reservado::text FROM fid_paquete_saldos WHERE paquete_id = $1`,
      [paquete]
    );
    assert(
      consumida && Number(saldoFinal.rows[0].reservado) === 0,
      "al hacerse el servicio, la reserva se cierra y `reservado` vuelve a cero",
      saldoFinal.rows[0]
    );
    assert(
      Number(saldoFinal.rows[0].usado) === 0,
      "Y NO TOCA `usado`: de eso se encarga `consumir()` del 15b, que es el dueño del saldo. " +
        "Si los dos lo subieran, la sesión se contaría dos veces",
      saldoFinal.rows[0].usado
    );
    assert(
      (await conAlcanceTenant(tenantId, (db) => reservaDeLaCita(db, cita1))) === null,
      "y la cita ya no muestra una reserva viva"
    );

    // =================================================================
    // 7. EL COSTO DE LOS BENEFICIOS: §9 del 15a, conectada.
    //
    // Tres cosas que estaban rotas y se prueban juntas porque son la
    // misma cadena:
    //
    //   a) el beneficio que la clinica configura viajaba como
    //      «{{beneficio}}» y el job lo BORRABA del correo;
    //   b) nada lo registraba, asi que la caja no podia aplicarlo;
    //   c) y por eso el costo no se podia medir.
    // =================================================================
    console.log("\n=== 7. El beneficio del programa: del correo a la caja y al costo ===");

    await conAlcanceTenant(tenantId, (db) => sembrarProgramas(db, tenantId));
    await conAlcanceTenant(tenantId, (db) =>
      guardarPrograma(db, tenantId, medico, "bienvenida", {
        activo: true,
        configuracion: {
        pasos: [
          {
            dia: 0,
            accion: "mensaje",
            plantilla:
              "Hola {{cliente}}, gracias por confiarnos a {{mascota}}. {{beneficio}} " +
              "La esperamos.",
            asunto: "Bienvenida a {{clinica}}",
            activo: true,
          },
        ],
        beneficio: { activo: true, porcentaje: 10, descripcion: "10 % en la consulta de chequeo" },
        },
      })
    );

    const insB = await conAlcanceTenant(tenantId, (db) =>
      inscribir(db, tenantId, {
        tipo: "bienvenida",
        propietarioId: cliente,
        pacienteId: paciente,
        claveDedupe: `bienvenida:${cliente}:probe`,
        finalidad: "salud",
      })
    );
    assert(!!insB.inscripcion, "se inscribe al cliente en la bienvenida", insB.exclusion);

    // LA FRANJA, ABIERTA A PROPOSITO: esta seccion no prueba el horario
    // —eso lo prueba el verificador del 14— y sin esto el resultado
    // dependeria de la hora a la que se corra.
    await conAlcanceTenant(tenantId, (db) =>
      guardarPoliticas(db, tenantId, {
        horaDesde: "00:00",
        horaHasta: "23:59",
        topePromocionesMes: 8,
        ventanaDuplicadoHoras: 1,
      })
    );
    // EL CONSENTIMIENTO, POR SU FUNCION y no con un INSERT: es la que
    // escribe el historial inmutable, y un INSERT a mano se saltearia la
    // regla que el verificador deberia estar respetando.
    await conAlcanceTenant(tenantId, (db) =>
      registrarConsentimiento(db, tenantId, {
        propietarioId: cliente,
        canal: "correo",
        finalidad: "salud",
        otorgado: true,
        fuente: "recepcion",
      })
    );
    await pool.query(`UPDATE propietarios SET email = $2 WHERE id = $1`, [
      cliente,
      `${PREFIJO}-cliente@probe.test`,
    ]);

    const corrida = await conAlcanceTenant(tenantId, (db) =>
      correrFidelizacionDe(db, tenantId, `${PREFIJO}-clinica`)
    );
    assert(
      corrida.beneficiosOtorgados === 1,
      "AL SALIR EL MENSAJE SE OTORGA EL BENEFICIO: antes el programa prometia y nada quedaba",
      { otorgados: corrida.beneficiosOtorgados, enviados: corrida.pasosEnviados }
    );

    const benPrograma = await pool.query<{
      id: string;
      rol: string;
      porcentaje: string;
      inscripcion_id: string;
    }>(
      `SELECT id, rol, porcentaje::text, inscripcion_id FROM fid_beneficios
        WHERE tenant_id = $1 AND rol = 'programa'`,
      [tenantId]
    );
    assert(
      benPrograma.rows.length === 1 &&
        benPrograma.rows[0].inscripcion_id === insB.inscripcion!.id,
      "y queda ligado a SU INSCRIPCION, que es lo que deja medir el costo por programa",
      benPrograma.rows[0]
    );

    const correo = await pool.query<{ contenido: string }>(
      `SELECT contenido FROM notificaciones
        WHERE tenant_id = $1 AND destinatario_id = $2
        ORDER BY creado_en DESC LIMIT 1`,
      [tenantId, cliente]
    );
    assert(
      (correo.rows[0]?.contenido ?? "").includes("10 % en la consulta de chequeo"),
      "EL TEXTO DEL BENEFICIO VIAJA EN EL MENSAJE: «{{beneficio}}» no lo resolvia nadie y se borraba",
      correo.rows[0]?.contenido?.slice(0, 120)
    );

    const segunda = await conAlcanceTenant(tenantId, (db) =>
      correrFidelizacionDe(db, tenantId, `${PREFIJO}-clinica`)
    );
    const benDespues = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fid_beneficios WHERE tenant_id = $1 AND rol = 'programa'`,
      [tenantId]
    );
    assert(
      segunda.beneficiosOtorgados === 0 && benDespues.rows[0].n === "1",
      "correr el job de nuevo NO otorga otro: el indice unico por inscripcion lo impide",
      { otorgados: segunda.beneficiosOtorgados, total: benDespues.rows[0].n }
    );

    // --- Y SE APLICA EN LA CAJA, con su propio motivo.
    const cuenta3 = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, { propietarioId: cliente })
    );
    const linea3 = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuenta3.id,
        origen: "mostrador",
        servicioId: servicio,
        cantidad: 1,
        personaId: medico,
      })
    );
    const apl = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: benPrograma.rows[0].id,
        cargoId: linea3.id,
        personaId: medico,
      })
    );
    assert(apl.descuento === 1500, "el 10 % de 15 000 se descuenta de la linea", apl.descuento);

    const guardado3 = await pool.query<{
      etiqueta: string;
      codigo: string;
      monto_aplicado: string | null;
    }>(
      `SELECT m.etiqueta, m.codigo_hacienda AS codigo, b.monto_aplicado::text
         FROM vta_cargos c
         JOIN vta_motivos_descuento m ON m.id = c.motivo_descuento_id
         JOIN fid_beneficios b ON b.cargo_id = c.id
        WHERE c.id = $1`,
      [linea3.id]
    );
    assert(
      guardado3.rows[0]?.etiqueta === "Beneficio de fidelización" &&
        guardado3.rows[0]?.codigo === "06",
      "CON SU PROPIO MOTIVO: un beneficio de programa no es uno de referido, y el comprobante no los confunde",
      guardado3.rows[0]
    );
    assert(
      Number(guardado3.rows[0]?.monto_aplicado) === 1500,
      "y el costo REAL queda escrito: no se puede derivar del porcentaje, porque el 10 % de que depende de la linea",
      guardado3.rows[0]?.monto_aplicado
    );

    // --- Y LLEGA AL TABLERO, por programa.
    const hoy = await hoyEnLaClinica(pool, tenantId);
    const costos = await conAlcanceTenant(tenantId, (db) =>
      costoDeBeneficios(db, tenantId, { desde: hoy, hasta: hoy })
    );
    assert(
      costos.porPrograma.bienvenida?.costoAplicado === 1500,
      "`costoDeBeneficios` lo atribuye a la BIENVENIDA, no a un total indistinto",
      costos.porPrograma
    );
    assert(
      costos.referidos.costoAplicado === 3000 + 1500 * 0,
      "y los de referido van aparte: son dos programas distintos con dos costos distintos",
      costos.referidos
    );
    const tab = await conAlcanceTenant(tenantId, (db) =>
      tablero(db, tenantId, { desde: hoy, hasta: hoy })
    );
    const bienvenida = tab.programas.find((x) => x.tipo === "bienvenida");
    assert(
      bienvenida?.costoBeneficios === 1500,
      "EL TABLERO DEL 15a YA NO DICE «no se mide todavia»: dice 1 500",
      bienvenida
    );
    const metricaCosto = tab.metricas.find((m) => m.clave === "costo_beneficios");
    assert(
      metricaCosto?.valor === 4500,
      "y la metrica total suma los dos origenes: 3 000 del referido mas 1 500 de la bienvenida",
      metricaCosto?.valor
    );
    assert(
      (metricaCosto?.salvedad ?? "").includes("no lo prometido"),
      "con la salvedad de que cuenta lo aplicado y no lo prometido",
      metricaCosto?.salvedad?.slice(0, 70)
    );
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
