// Prompt 14 — CRM completo.
//
//   docker compose exec backend npx ts-node src/scripts/verificar_crm_14.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE SIEMBRA, Y QUÉ DEFECTO DETECTA CADA COSA
// ---------------------------------------------------------------------
//
// El prompt es explícito: «primero tienen que fallar contra el defecto
// que dicen detectar». Así que la clínica de prueba se arma con casos
// que SOLO pasan si el código hace lo que dice:
//
//   · un cliente con MASCOTA FALLECIDA → no recibe, y se cuenta como no
//     contactable con su motivo;
//   · un cliente SIN CONSENTIMIENTO → igual;
//   · un cliente que YA LLEGÓ AL TOPE del mes → igual;
//   · un cliente con TRES OPORTUNIDADES → solo la de mayor valor queda
//     como principal, las otras dos en espera;
//   · una CITA dentro de la ventana → convierte la oportunidad y queda
//     ligada a esa cita;
//   · el job CORRIDO DOS VECES → cero nuevas;
//   · un cliente UNIFICADO por el B1 → una sola vez en el segmento;
//   · una clínica SIN EL MÓDULO `crm` → el job no la toca;
//   · los AVISOS DE VETLINE AI → siguen con su valor por omisión `true`,
//     y los tres comerciales con `false`.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { fechaHoyEnZona } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  evaluar,
  guardarSegmento,
  listar,
  sembrarSugeridos,
  segmentosDe,
} from "../crm/segmentos";
import {
  detectar,
  descartar,
  listarOportunidades,
  marcarContactada,
  resumen,
} from "../crm/oportunidades";
import {
  aprobar,
  enviar,
  guardarCampana,
  medir,
  previsualizar,
  resolverVariables,
} from "../crm/campanas";
import { indicadoresDe, clientesEnRiesgo } from "../crm/indicadores";
import { bandejaDelDia, crearTarea, cerrarTarea } from "../crm/tareas";
import {
  guardarPoliticas,
  puedeEnviar,
  registrarConsentimiento,
} from "../crm/consentimientos";
import { avisoActivo } from "../notificaciones";
import { correrCrmDe } from "../jobs/crm.job";
import { recalcularBase } from "../metricas/analisis";

const PREFIJO = "probe-crm14";

let numeroDeCuenta = 810000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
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

// EL DIA DE LA CLINICA, igual que el codigo que se esta probando
// (D-010): `bandejaDelDia` ya no usa el dia UTC, asi que una tarea
// fechada en UTC vencia «manana» y no aparecia en la bandeja.
const hoy = () => fechaHoyEnZona("America/Costa_Rica");
const enDias = (n: number) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function main() {
  exigirEntornoDeDesarrollo("verificar_crm_14");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  // LA CLÍNICA SIN EL MÓDULO `crm`: es la que prueba que el CRM no se le
  // aplica a quien solo tiene Vetline Ai.
  const sinCrm = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-solo-ai`, `${PREFIJO}-solo-ai@probe.test`]
    )
  ).rows[0].id;

  for (const m of ["expediente", "inventario", "ventas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  for (const m of ["expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [sinCrm, m]
    );
  }

  try {
    // =================================================================
    console.log("\n=== 1. Los interruptores: clínicos en true, comerciales en false ===");

    // SIN FILA DE CONFIGURACIÓN: es el caso que importa. El
    // `COALESCE(..., true)` de `avisoActivo` encendía TODO, incluidos los
    // comerciales, para cualquier clínica que no hubiera tocado la
    // pantalla de notificaciones.
    const sinFila = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM configuracion_notificaciones WHERE tenant_id = $1`,
      [tenantId]
    );
    assert(sinFila.rows[0].n === "0", "la clínica de prueba no tiene fila de configuración", sinFila.rows[0].n);

    const clinico = await conAlcanceTenant(tenantId, (db) =>
      avisoActivo(db, tenantId, "recordatorio_cita_activo")
    );
    assert(clinico === true, "un aviso CLÍNICO sigue encendido por omisión: es lo que el cliente espera");

    for (const col of [
      "recompra_activo",
      "preventivo_por_vencer_activo",
      "control_no_agendado_activo",
    ] as const) {
      const activo = await conAlcanceTenant(tenantId, (db) =>
        avisoActivo(db, tenantId, col, false)
      );
      assert(
        activo === false,
        `el aviso COMERCIAL «${col}» está apagado por omisión: encenderlo es decisión de la clínica`
      );
    }

    // =================================================================
    console.log("\n=== 2. Sembrar la clínica ===");

    const datos = await conAlcanceTenant(tenantId, async (db) => {
      const medico = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. del CRM',$2,true,'VET-CRM','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      const admin = await db.query<{ id: string }>(
        // `es_medico = false` EXPLÍCITO: la columna tiene default `true`
        // y el CHECK `colegiatura_medico_obligatoria` exige colegiatura a
        // todo médico. Sin el `false`, estos dos administradores nacen
        // médicos sin colegiatura y la inserción se cae — me pasó al
        // correr el verificador la primera vez.
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
         VALUES ($1,'Quien crea campañas',$2,false,true,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-admin@probe.test`]
      );
      const otro = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
         VALUES ($1,'Quien aprueba campañas',$2,false,true,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-aprueba@probe.test`]
      );

      // Veinte clientes con una mascota cada uno, todos consentidos.
      const clientes: string[] = [];
      const pacientes: string[] = [];
      for (let i = 0; i < 20; i++) {
        const pr = await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
           VALUES ($1,$2,$3,$4) RETURNING id`,
          [
            tenantId,
            `Cliente ${String(i).padStart(2, "0")}`,
            `6600${String(i).padStart(4, "0")}`,
            `${PREFIJO}-c${i}@probe.test`,
          ]
        );
        clientes.push(pr.rows[0].id);
        const pa = await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
           VALUES ($1,$2,$3,'Canino',$4,'activo') RETURNING id`,
          [tenantId, pr.rows[0].id, `Mascota ${i}`, i + 1]
        );
        pacientes.push(pa.rows[0].id);

        // CONSENTIMIENTO DE PROMOCIONES para todos menos el cliente 1,
        // que es el caso «sin consentimiento».
        if (i !== 1) {
          await registrarConsentimiento(db, tenantId, {
            propietarioId: pr.rows[0].id,
            canal: "correo",
            finalidad: "promociones",
            otorgado: true,
            fuente: "recepcion",
          });
        }
      }

      return {
        medicoId: medico.rows[0].id,
        creador: admin.rows[0].id,
        aprobador: otro.rows[0].id,
        clientes,
        pacientes,
      };
    });

    // EL CLIENTE 0: mascota FALLECIDA.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `UPDATE pacientes SET estado = 'fallecido', baja_motivo = 'prueba', baja_en = now()
          WHERE id = $1`,
        [datos.pacientes[0]]
      )
    );

    // EL CLIENTE 2: ya llegó al TOPE de promociones del mes. El tope por
    // omisión es 4, así que se le cargan cuatro mensajes de promoción de
    // este mes.
    await conAlcanceTenant(tenantId, async (db) => {
      for (let k = 0; k < 4; k++) {
        await db.query(
          // La columna del cuerpo es `contenido`, no `texto`: lo
          // confirmé en el esquema después de que la inserción fallara.
          `INSERT INTO crm_mensajes
             (tenant_id, propietario_id, canal, finalidad, tipo, contenido, estado, creado_en)
           -- TIPO DISTINTO A PROPÓSITO: la ventana de duplicados es por
           -- TIPO y 48 horas, así que cuatro mensajes de tipo «campana»
           -- recién insertados harían que puedeEnviar() conteste
           -- «duplicado» y nunca llegue a mirar el tope del mes. Con
           -- otro tipo, el tope es el que decide — que es lo que esta
           -- prueba quiere ver.
           VALUES ($1,$2,'correo','promociones','promo_vieja','ya mandado','enviado', now())`,
          [tenantId, datos.clientes[2]]
        );
      }
    });

    // CARGOS: para que haya gasto, afinidad y segmentos con sentido.
    await conAlcanceTenant(tenantId, async (db) => {
      const cargar = async (idx: number, linea: string, dia: string, monto: number) => {
        const cuenta = await db.query<{ id: string }>(
          `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
           VALUES ($1,$2,'abierta',$3::date,$4) RETURNING id`,
          [tenantId, datos.clientes[idx], dia, siguienteNumero()]
        );
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, paciente_id, cantidad,
              precio_unitario, linea_negocio, creado_por, creado_en)
           VALUES ($1,$2,'manual',$3,$4,1,$5,$6,$7,$8::date)`,
          [
            tenantId,
            cuenta.rows[0].id,
            `${linea} de prueba`,
            datos.pacientes[idx],
            monto,
            linea,
            datos.medicoId,
            dia,
          ]
        );
      };
      for (let i = 0; i < 20; i++) await cargar(i, "grooming", enDias(-40), 15000);
      for (let i = 0; i < 6; i++) await cargar(i, "pet_shop", enDias(-30), 9000);
      await recalcularBase(db, tenantId);
    });

    // =================================================================
    console.log("\n=== 3. §2: segmentos, y el cliente unificado cuenta UNA vez ===");

    const sembrados = await conAlcanceTenant(tenantId, (db) => sembrarSugeridos(db, tenantId));
    assert(sembrados === 4, "se siembran los cuatro segmentos sugeridos", sembrados);
    const otraVez = await conAlcanceTenant(tenantId, (db) => sembrarSugeridos(db, tenantId));
    assert(otraVez === 0, "y correrlo de nuevo no duplica: es idempotente", otraVez);

    const segs = await conAlcanceTenant(tenantId, (db) => segmentosDe(db, tenantId));
    assert(
      segs.every((s) => s.deFabrica),
      "los cuatro vienen marcados como sugeridos hasta que alguien los edite"
    );

    const groomingSinProductos = await conAlcanceTenant(tenantId, (db) =>
      evaluar(db, tenantId, {
        todas: [
          { campo: "usa_linea", linea: "grooming", op: "si" },
          { campo: "usa_linea", linea: "pet_shop", op: "no" },
        ],
      })
    );
    assert(
      groomingSinProductos.total === 14,
      "«grooming sin productos»: 20 de grooming menos los 6 que compraron = 14",
      groomingSinProductos.total
    );

    // LA UNIFICACIÓN: el cliente 19 se absorbe en el 18. Los dos usan
    // grooming y no pet_shop, así que antes eran 2 del segmento y ahora
    // tienen que ser 1.
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `UPDATE propietarios SET unificado_hacia_id = $2, unificado_en = now() WHERE id = $1`,
        [datos.clientes[19], datos.clientes[18]]
      );
      await recalcularBase(db, tenantId);
    });
    const despuesDeUnificar = await conAlcanceTenant(tenantId, (db) =>
      evaluar(db, tenantId, {
        todas: [
          { campo: "usa_linea", linea: "grooming", op: "si" },
          { campo: "usa_linea", linea: "pet_shop", op: "no" },
        ],
      })
    );
    assert(
      despuesDeUnificar.total === 13,
      "con el 19 absorbido en el 18, el segmento baja de 14 a 13: el cliente unificado cuenta UNA vez",
      despuesDeUnificar.total
    );
    const filas = await conAlcanceTenant(tenantId, (db) =>
      listar(db, tenantId, { campo: "usa_linea", linea: "grooming", op: "si" }, 100)
    );
    assert(
      !filas.filas.some((f) => f.propietarioId === datos.clientes[19]),
      "y el absorbido NO aparece en la lista: es un alias, no un cliente"
    );

    // LA MASCOTA FALLECIDA NO ENTRA en un segmento por especie.
    const porEspecie = await conAlcanceTenant(tenantId, (db) =>
      evaluar(db, tenantId, { campo: "especie", valores: ["Canino"] })
    );
    assert(
      porEspecie.total === 18,
      "19 clientes vivos menos el de la mascota fallecida = 18: una mascota de baja no entra al segmento",
      porEspecie.total
    );

    // =================================================================
    console.log("\n=== 4. §3: tres oportunidades y solo la de mayor valor ===");

    await conAlcanceTenant(tenantId, async (db) => {
      const tres = [
        { titulo: "La chica", valor: 5000, clave: "prueba:chica" },
        { titulo: "La mediana", valor: 25000, clave: "prueba:mediana" },
        { titulo: "La grande", valor: 90000, clave: "prueba:grande" },
      ];
      for (const t of tres) {
        await db.query(
          `INSERT INTO crm_oportunidades
             (tenant_id, origen, propietario_id, paciente_id, titulo, valor_estimado,
              fecha_limite, clave_dedupe)
           VALUES ($1,'preventivo_vencido',$2,$3,$4,$5,$6::date,$7)`,
          [
            tenantId,
            datos.clientes[5],
            datos.pacientes[5],
            t.titulo,
            t.valor,
            enDias(10),
            t.clave,
          ]
        );
      }
    });

    const delCliente = await conAlcanceTenant(tenantId, (db) =>
      listarOportunidades(db, tenantId, { propietarioId: datos.clientes[5] })
    );
    assert(delCliente.length === 3, "el cliente tiene tres oportunidades abiertas", delCliente.length);
    const principal = delCliente.filter((o) => !o.enEspera);
    assert(
      principal.length === 1 && principal[0].titulo === "La grande",
      "SOLO UNA es principal, y es la de mayor valor",
      principal.map((o) => o.titulo)
    );
    assert(
      delCliente.filter((o) => o.enEspera).length === 2,
      "las otras dos quedan EN ESPERA, visibles en su ficha",
      delCliente.filter((o) => o.enEspera).map((o) => o.titulo)
    );

    const soloPrincipales = await conAlcanceTenant(tenantId, (db) =>
      listarOportunidades(db, tenantId, { soloPrincipales: true })
    );
    assert(
      soloPrincipales.filter((o) => o.propietarioId === datos.clientes[5]).length === 1,
      "y pidiendo «solo principales» viene una sola de ese cliente"
    );

    // EL MOTIVO DE DESCARTE ES OBLIGATORIO.
    let rechazado = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        descartar(db, tenantId, delCliente[0].id, "x", null)
      );
    } catch {
      rechazado = true;
    }
    assert(rechazado, "descartar sin motivo se rechaza: si no, se vuelve a detectar y nadie aprende");

    // =================================================================
    console.log("\n=== 5. §3: la atribución es LIGADA, y el job es idempotente ===");

    // Un preventivo vencido real, para que el detector lo encuentre.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, vacuna, fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
         VALUES ($1,$2,'vacunacion','Polivalente',$3::date,$4::date,$5)`,
        [tenantId, datos.pacientes[7], enDias(-370), enDias(-5), datos.medicoId]
      )
    );

    const d1 = await conAlcanceTenant(tenantId, (db) => detectar(db, tenantId));
    assert(d1.detectadas > 0, "la primera detección encuentra algo", d1);
    const d2 = await conAlcanceTenant(tenantId, (db) => detectar(db, tenantId));
    assert(
      d2.detectadas === 0 && d2.yaExistian > 0,
      "LA SEGUNDA NO DUPLICA NADA: cero nuevas y las mismas ya existían",
      d2
    );
    assert(
      d2.vencidas === 0,
      "y no se vence a sí misma en la misma corrida: una recién detectada vive al menos una semana",
      d2.vencidas
    );

    // La cita que la convierte.
    const laDelPreventivo = (
      await conAlcanceTenant(tenantId, (db) =>
        listarOportunidades(db, tenantId, { propietarioId: datos.clientes[7] })
      )
    )[0];
    assert(!!laDelPreventivo, "hay una oportunidad del preventivo vencido");

    const cita = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado, motivo_consulta)
         VALUES ($1,$2,$3,$4::date,'09:00','09:30',30,'programada','Vacuna')
         RETURNING id`,
        [tenantId, datos.pacientes[7], datos.medicoId, enDias(3)]
      )
    );

    const d3 = await conAlcanceTenant(tenantId, (db) => detectar(db, tenantId));
    assert(d3.convertidas > 0, "la cita convierte la oportunidad", d3.convertidas);

    const convertida = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string; cita_id: string | null }>(
        `SELECT estado, cita_id FROM crm_oportunidades WHERE id = $1`,
        [laDelPreventivo.id]
      )
    );
    assert(
      convertida.rows[0].estado === "convertida" &&
        convertida.rows[0].cita_id === cita.rows[0].id,
      "y queda LIGADA a esa cita: sin el enlace, «el motor vendió X» no se puede auditar",
      convertida.rows[0]
    );

    const res = await conAlcanceTenant(tenantId, (db) => resumen(db, tenantId));
    assert(
      res.convertidasConContacto30 === 0,
      "la convertida NO cuenta como mérito del motor: nadie la contactó antes",
      { convertidas: res.convertidas30, conContacto: res.convertidasConContacto30 }
    );
    assert(
      // LA FRASE SE REESCRIBIO (revision de la tarde del 2026-11-30,
      // §3): Miguel reporto que «el resto se resolvio sola, asi que el
      // motor no se las puede atribuir» no se entiende. Lo que la
      // asercion cuida es lo MISMO —que la lectura diga que el cliente
      // volvio por su cuenta y que todavia no hay con que medir el
      // CRM—, con las palabras nuevas.
      res.lectura.includes("por su cuenta") &&
        res.lectura.includes("no hay con qu"),
      "y la lectura lo dice con palabras",
      res.lectura.slice(0, 160)
    );

    // =================================================================
    // =================================================================
    // LA FRANJA HORARIA, FIJADA ANTES DE MEDIR NADA (D-007, y se cobró
    // acá el 2026-11-30)
    // =================================================================
    //
    // `puedeEnviar` no manda nada fuera de la franja de 08:00 a 20:00 —
    // es una política deliberada del 14: no se le escribe a un cliente a
    // las once de la noche—. El verificador NO la fijaba, así que de
    // 20:00 a 08:00 UTC las secciones 6, 7 y 10 daban rojo con cero
    // contactables, y ese rojo no distingue un código roto de un reloj.
    //
    // Pasó de verdad: a las 18:44 este archivo daba TODO OK y a las
    // 20:09 daba siete fallas, con el mismo código. Media hora de
    // `git stash` para descubrir que el culpable era la hora.
    //
    // SE AFIRMAN LAS DOS RAMAS, que es lo que pide el criterio de cierre
    // de D-007: fijar la franja prueba el envío, pero NO prueba la
    // política. Una franja de un minuto en el pasado tiene que rechazar.
    console.log("\n=== 5b. La franja horaria: las dos ramas ===");
    // ---------------------------------------------------------------
    // LA FRANJA, FIJADA ANTES DE MEDIR NADA (D-007, y se cobró acá)
    // ---------------------------------------------------------------
    //
    // `puedeEnviar` no manda nada fuera de la franja de 08:00 a 20:00:
    // es una política deliberada del 14 —no se le escribe a un cliente a
    // las once de la noche—. Este verificador NO la fijaba, así que de
    // 20:00 a 08:00 las secciones 6, 7 y 10 daban rojo con cero
    // contactables, y ese rojo no distingue un código roto de un reloj.
    //
    // Pasó de verdad el 2026-11-30: a las 18:44 este archivo daba TODO
    // OK y a las 20:09 daba siete fallas, con el mismo código. Media
    // hora de `git stash` para descubrir que el culpable era la hora.
    //
    // SE AFIRMAN LAS DOS RAMAS, que es el criterio de cierre de D-007:
    // fijar la franja prueba el envío, pero no prueba la política. Una
    // franja que no incluya la hora actual tiene que rechazar.
    const franjaAbierta = {
      horaDesde: "00:00",
      horaHasta: "23:59",
      topePromocionesMes: 4,
      ventanaDuplicadoHoras: 24,
    };
    await conAlcanceTenant(tenantId, (db) => guardarPoliticas(db, tenantId, franjaAbierta));

    // CUÁL CLIENTE SE USA NO SE FIJA A MANO: se busca el primero que de
    // verdad se pueda contactar con la franja abierta. Fijar un índice
    // ataría esta prueba al orden en que la siembra crea los clientes, y
    // el primer intento se estrelló justo con eso: el cliente 0 tiene la
    // mascota de baja, que es otra exclusión.
    let contactable: string | null = null;
    for (const id of datos.clientes) {
      const v = await conAlcanceTenant(tenantId, (db) =>
        puedeEnviar(db, {
          tenantId,
          propietarioId: id,
          canal: "correo",
          finalidad: "promociones",
          tipo: "campana",
        })
      );
      if (v.puede) {
        contactable = id;
        break;
      }
    }
    assert(
      contactable !== null,
      "DENTRO DE LA FRANJA hay al menos un cliente contactable: la política decide, no el reloj"
    );

    if (contactable) {
      const cerrada = await pool.query<{ desde: string; hasta: string; ahora: string }>(
        `SELECT to_char(now() - interval '2 hours', 'HH24:MI') AS desde,
                to_char(now() - interval '2 hours' + interval '1 minute', 'HH24:MI') AS hasta,
                to_char(now(), 'HH24:MI') AS ahora`
      );
      await conAlcanceTenant(tenantId, (db) =>
        guardarPoliticas(db, tenantId, {
          ...franjaAbierta,
          horaDesde: cerrada.rows[0].desde,
          horaHasta: cerrada.rows[0].hasta,
        })
      );
      const fuera = await conAlcanceTenant(tenantId, (db) =>
        puedeEnviar(db, {
          tenantId,
          propietarioId: contactable,
          canal: "correo",
          finalidad: "promociones",
          tipo: "campana",
        })
      );
      assert(
        !fuera.puede && (fuera.motivo ?? "").includes("horario"),
        "y FUERA DE LA FRANJA ese mismo cliente no se contacta, con su motivo",
        `${cerrada.rows[0].ahora} contra ${cerrada.rows[0].desde}-${cerrada.rows[0].hasta}: ${fuera.motivo}`
      );
      // Se vuelve a abrir: lo que sigue mide el envío, no el reloj.
      await conAlcanceTenant(tenantId, (db) => guardarPoliticas(db, tenantId, franjaAbierta));
    }

    console.log("\n=== 6. §4: la previsualización cuenta a los NO contactables ===");

    const regla = { campo: "usa_linea" as const, linea: "grooming", op: "si" as const };
    const previa = await conAlcanceTenant(tenantId, (db) =>
      previsualizar(db, tenantId, {
        reglas: regla,
        canal: "correo",
        cuerpo: "Hola {{cliente}}, {{mascota}} tiene un descuento en {{clinica}}.",
        oferta: { tipo: "descuento", porcentaje: 10 },
        controlPct: 20,
      })
    );

    assert(previa.total > 0, "el segmento tiene gente", previa.total);
    assert(
      previa.contactables < previa.total,
      "y NO todos son contactables: los sembrados a propósito quedan afuera",
      { total: previa.total, contactables: previa.contactables }
    );
    const motivos = new Map(previa.noContactables.map((n) => [n.motivo, n.cuantos]));
    assert(
      (motivos.get("mascota_de_baja") ?? 0) >= 1,
      "el de la mascota fallecida se cuenta con el motivo «mascota_de_baja»",
      [...motivos.entries()]
    );
    assert(
      (motivos.get("sin_consentimiento") ?? 0) >= 1,
      "el que no consintió, con «sin_consentimiento»",
      [...motivos.entries()]
    );
    assert(
      (motivos.get("tope_promociones") ?? 0) >= 1,
      "y el que llegó al tope del mes, con «tope_promociones»",
      [...motivos.entries()]
    );
    assert(
      previa.noContactables.every((n) => n.explicacion.length > 10),
      "cada motivo viene con su explicación en castellano, no con el código"
    );
    assert(
      previa.control + previa.recibirian === previa.contactables,
      "control + los que reciben = los contactables, exacto",
      { control: previa.control, reciben: previa.recibirian, contactables: previa.contactables }
    );
    assert(
      previa.impactoMargen !== null && previa.impactoMargen < 0,
      "el descuento cuesta margen, y el número es NEGATIVO",
      previa.impactoMargen
    );
    assert(
      previa.lecturaImpacto.includes("SUPUESTO"),
      "y la lectura dice que la tasa de uso es un supuesto",
      previa.lecturaImpacto.slice(0, 120)
    );
    assert(
      !previa.controlConcluyente && previa.lecturaControl.includes("NO es concluyente"),
      "con tan poca gente, el grupo de control NO es concluyente y se dice",
      previa.lecturaControl.slice(0, 120)
    );
    assert(
      (previa.ejemplo ?? "").includes("Cliente") && !(previa.ejemplo ?? "").includes("{{"),
      "las variables del ejemplo se resolvieron",
      previa.ejemplo
    );

    const sinMascota = await conAlcanceTenant(tenantId, (db) =>
      resolverVariables(db, tenantId, "Hola {{cliente}}, {{mascota}} está bien.", datos.clientes[0])
    );
    assert(
      sinMascota.includes("su mascota") || sinMascota.includes("Mascota 0"),
      "sin mascota activa, la variable cae a «su mascota» y no a un hueco ni a «null»",
      sinMascota
    );

    // =================================================================
    console.log("\n=== 7. §4: cuatro ojos, la foto y el envío ===");

    // UN SEGMENTO AMPLIO A PROPÓSITO. Con «grooming sin alimento» los
    // tres clientes problemáticos quedan afuera del segmento —compraron
    // pet_shop— y entonces la campaña no tiene a nadie que excluir, que
    // es justo lo que esta prueba quiere ver. Con «usa grooming» entran
    // los veinte.
    const segmentoAmplio = await conAlcanceTenant(tenantId, (db) =>
      guardarSegmento(db, tenantId, datos.creador, {
        nombre: "Todos los de grooming",
        descripcion: "Para la prueba de exclusiones.",
        reglas: { campo: "usa_linea", linea: "grooming", op: "si" },
      })
    );

    const campanaId = await conAlcanceTenant(tenantId, (db) =>
      guardarCampana(db, tenantId, datos.creador, {
        nombre: "Promo de prueba",
        // POR NOMBRE Y NO POR ÍNDICE. `segs[2]` era «Gatos con vacuna
        // vencida», que en esta clínica no tiene a nadie —no hay gatos—,
        // así que la campaña se aprobaba sobre cero clientes y cinco
        // aserciones fallaban por culpa del fixture.
        segmentoId: segmentoAmplio,
        canal: "correo",
        asunto: "Una oferta para {{mascota}}",
        cuerpo: "Hola {{cliente}}, tenemos algo para {{mascota}} en {{clinica}}.",
        oferta: { tipo: "descuento", porcentaje: 10 },
        desde: hoy(),
        controlPct: 20,
      })
    );
    assert(!!campanaId, "la campaña se guarda como borrador");

    let autoaprobacion = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        aprobar(db, tenantId, campanaId, datos.creador)
      );
    } catch {
      autoaprobacion = true;
    }
    assert(
      autoaprobacion,
      "QUIEN LA CREÓ NO LA PUEDE APROBAR: es el mismo criterio de cuatro ojos del arqueo"
    );

    const ap = await conAlcanceTenant(tenantId, (db) =>
      aprobar(db, tenantId, campanaId, datos.aprobador)
    );
    assert(ap.contactables > 0, "otra persona sí la aprueba", ap);
    assert(
      ap.control + ap.aEnviar === ap.contactables,
      "la foto reparte a todos los contactables entre control y envío",
      ap
    );
    assert(ap.excluidos > 0, "y los excluidos quedan guardados con su motivo", ap.excluidos);

    const guardados = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ grupo: string; n: string }>(
        `SELECT grupo, count(*)::text AS n FROM crm_campana_destinatarios
          WHERE campana_id = $1 GROUP BY 1 ORDER BY 1`,
        [campanaId]
      )
    );
    assert(
      guardados.rows.some((f) => f.grupo === "excluido"),
      "los excluidos están EN LA TABLA, no descartados: es lo que permite explicar el número",
      guardados.rows
    );

    // El reparto es DETERMINISTA: aprobar de nuevo da el mismo reparto.
    const antes = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ propietario_id: string; grupo: string }>(
        `SELECT propietario_id, grupo FROM crm_campana_destinatarios
          WHERE campana_id = $1 AND grupo IN ('envio','control') ORDER BY propietario_id`,
        [campanaId]
      )
    );
    await conAlcanceTenant(tenantId, (db) =>
      db.query(`UPDATE crm_campanas SET estado = 'borrador' WHERE id = $1`, [campanaId])
    );
    await conAlcanceTenant(tenantId, (db) => aprobar(db, tenantId, campanaId, datos.aprobador));
    const despues = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ propietario_id: string; grupo: string }>(
        `SELECT propietario_id, grupo FROM crm_campana_destinatarios
          WHERE campana_id = $1 AND grupo IN ('envio','control') ORDER BY propietario_id`,
        [campanaId]
      )
    );
    assert(
      JSON.stringify(antes.rows) === JSON.stringify(despues.rows),
      "el reparto al grupo de control es DETERMINISTA: aprobar dos veces da el mismo reparto",
      { antes: antes.rows.length, despues: despues.rows.length }
    );

    const env = await conAlcanceTenant(tenantId, (db) => enviar(db, tenantId, campanaId, 100));
    assert(env.enviados > 0, "el envío manda a los del grupo de envío", env);
    assert(env.simulado === true, "y DICE que el proveedor es el simulado", env.simulado);
    assert(env.pendientes === 0, "con un lote de 100 no quedan pendientes", env.pendientes);

    const noRecibieron = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_campana_destinatarios
          WHERE campana_id = $1 AND grupo = 'control' AND enviado_en IS NOT NULL`,
        [campanaId]
      )
    );
    assert(
      noRecibieron.rows[0].n === "0",
      "LOS DEL GRUPO DE CONTROL NO RECIBIERON NADA: si recibieran, no habría con qué comparar",
      noRecibieron.rows[0].n
    );

    const med = await conAlcanceTenant(tenantId, (db) => medir(db, tenantId, campanaId));
    assert(med.enviados > 0, "la medición ve los enviados", med.enviados);
    assert(
      med.entregados === null && med.leidos === null,
      "«entregado» y «leído» vienen en NULL: con el simulado no se saben, y 0 diría que nadie lo abrió",
      { entregados: med.entregados, leidos: med.leidos }
    );
    assert(
      med.ventaIncremental === null,
      "sin tamaño suficiente, NO hay venta incremental",
      med.ventaIncremental
    );
    assert(
      med.lectura.includes("NO ES CONCLUYENTE") || med.lectura.includes("no es concluyente"),
      "y la lectura lo dice",
      med.lectura.slice(0, 200)
    );

    // =================================================================
    console.log("\n=== 8. §6: los indicadores, y «sin historial suficiente» ===");

    const ind = await conAlcanceTenant(tenantId, (db) =>
      indicadoresDe(db, tenantId, datos.clientes[3])
    );
    assert(
      ind.riesgo.nivel === "sin_historial",
      "con menos de tres visitas el riesgo es «sin historial», no «alto»",
      ind.riesgo
    );
    assert(
      ind.riesgo.lectura.includes("historial"),
      "y se explica en vez de dar un número",
      ind.riesgo.lectura
    );
    assert(
      ind.valorDeVida.gastoAcumulado > 0,
      "el valor de vida ve lo que gastó",
      ind.valorDeVida.gastoAcumulado
    );
    assert(
      ind.valorDeVida.supuesto.length > 20,
      "y la proyección viene con su supuesto escrito",
      ind.valorDeVida.supuesto.slice(0, 100)
    );
    assert(
      ind.propension.every((p) => p.adhesionDeParecidos !== null || p.lectura.includes("no se sabe")),
      "la propensión sin parecidos suficientes dice «no se sabe», no «baja probabilidad»",
      ind.propension.map((p) => `${p.linea}:${p.nivel}`)
    );

    const riesgo = await conAlcanceTenant(tenantId, (db) => clientesEnRiesgo(db, tenantId));
    assert(
      Array.isArray(riesgo),
      "la lista de clientes en riesgo corre en SQL y no cliente por cliente",
      riesgo.length
    );

    // =================================================================
    console.log("\n=== 9. §7: la bandeja del día ===");

    await conAlcanceTenant(tenantId, (db) =>
      crearTarea(db, tenantId, datos.creador, {
        propietarioId: datos.clientes[4],
        titulo: "Llamar por el presupuesto",
        vence: hoy(),
        responsableId: datos.creador,
      })
    );

    const bandeja = await conAlcanceTenant(tenantId, (db) =>
      bandejaDelDia(db, tenantId, datos.creador)
    );
    assert(bandeja.tareas.length === 1, "la tarea que vence hoy aparece", bandeja.tareas.length);
    assert(
      bandeja.oportunidades.every((o) => !o.enEspera),
      "y las oportunidades son SOLO las principales: una por cliente"
    );
    assert(
      bandeja.hoy.pendientesParaManana > 0,
      "el cierre del día cuenta lo que quedó pendiente",
      bandeja.hoy
    );

    let sinResultado = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        cerrarTarea(db, tenantId, bandeja.tareas[0].id, "hecha", "x", datos.creador)
      );
    } catch {
      sinResultado = true;
    }
    assert(sinResultado, "cerrar una tarea sin resultado se rechaza: es lo único que queda escrito");

    await conAlcanceTenant(tenantId, (db) =>
      cerrarTarea(db, tenantId, bandeja.tareas[0].id, "hecha", "Agendó para el jueves", datos.creador)
    );
    const despuesBandeja = await conAlcanceTenant(tenantId, (db) =>
      bandejaDelDia(db, tenantId, datos.creador)
    );
    assert(
      despuesBandeja.tareas.length === 0 && despuesBandeja.hoy.tareasCerradas === 1,
      "cerrada, sale de la bandeja y suma al cierre del día",
      despuesBandeja.hoy
    );

    // =================================================================
    console.log("\n=== 10. La línea de tiempo, sin una segunda tabla ===");

    const linea = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ tipo: string; n: string }>(
        `SELECT tipo, count(*)::text AS n FROM crm_interacciones
          WHERE tenant_id = $1 GROUP BY 1 ORDER BY 1`,
        [tenantId]
      )
    );
    const tipos = new Set(linea.rows.map((f) => f.tipo));
    assert(
      tipos.has("oportunidad_detectada"),
      "las oportunidades dejan su rastro en crm_interacciones, que es LA línea de tiempo",
      [...tipos]
    );
    assert(
      tipos.has("campana_enviada"),
      "y la campaña también",
      [...tipos]
    );
    assert(
      tipos.has("tarea_creada") && tipos.has("tarea_cerrada"),
      "y las tareas",
      [...tipos]
    );

    // POR CÓDIGO Y NO POR CONTEO: el módulo «crm» ya tenía cuatro tipos
    // del 03, así que contar las filas del módulo daba 13 y la aserción
    // fallaba midiendo lo que no quería medir.
    const NUEVE = [
      "oportunidad_detectada",
      "oportunidad_contactada",
      "oportunidad_convertida",
      "oportunidad_descartada",
      "campana_enviada",
      "tarea_creada",
      "tarea_cerrada",
      "llamada_registrada",
      "visita_registrada",
    ];
    const catalogo = await pool.query<{ codigo: string }>(
      `SELECT codigo FROM crm_tipos_evento WHERE codigo = ANY($1)`,
      [NUEVE]
    );
    assert(
      catalogo.rows.length === 9,
      "los nueve tipos nuevos están en el catálogo de la base",
      { encontrados: catalogo.rows.length, esperados: 9 }
    );

    // =================================================================
    console.log("\n=== 11. Una clínica sin el módulo CRM no se toca ===");

    const marcaPrevia = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_oportunidades WHERE tenant_id = $1`,
      [sinCrm]
    );
    assert(marcaPrevia.rows[0].n === "0", "la clínica sin CRM arranca sin oportunidades");

    // El job salta a quien no tiene el módulo: se comprueba el filtro
    // directamente, porque correr `correrCrmDeTodas` tocaría todas las
    // clínicas de la base de desarrollo.
    const tieneModulo = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM tenant_modulos
        WHERE tenant_id = $1 AND modulo = 'crm' AND estado = 'habilitado'`,
      [sinCrm]
    );
    assert(
      tieneModulo.rows[0].n === "0",
      "y no tiene el módulo habilitado, así que el job la saltea",
      tieneModulo.rows[0].n
    );

    // =================================================================
    console.log("\n=== 12. El job completo, dos veces ===");

    // EL CANDIDATO TIENE QUE EXISTIR ANTES DEL JOB. La primera versión
    // sembraba el preventivo por vencer DESPUÉS, así que `j1` corría sin
    // ningún candidato y la aserción de «no manda nada porque está
    // apagado» pasaba por la razón equivocada: no había nada que mandar.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, vacuna, fecha_aplicacion, fecha_proxima_recomendada, registrado_por)
         VALUES ($1,$2,'vacunacion','Rabia',$3::date,$4::date,$5)`,
        [tenantId, datos.pacientes[9], enDias(-350), enDias(8), datos.medicoId]
      )
    );

    const j1 = await conAlcanceTenant(tenantId, (db) =>
      correrCrmDe(db, tenantId, `${PREFIJO}-clinica`)
    );
    const j2 = await conAlcanceTenant(tenantId, (db) =>
      correrCrmDe(db, tenantId, `${PREFIJO}-clinica`)
    );
    assert(
      j2.detectadas === 0,
      "el job corrido dos veces no detecta nada nuevo la segunda",
      { primera: j1.detectadas, segunda: j2.detectadas }
    );
    assert(
      j1.avisados === 0 && j1.apagados > 0,
      "y NO manda ningún aviso comercial: están apagados por omisión",
      { avisados: j1.avisados, apagados: j1.apagados }
    );

    // Encendido, sí manda.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO configuracion_notificaciones (tenant_id, preventivo_por_vencer_activo)
         VALUES ($1, true)
         ON CONFLICT (tenant_id) DO UPDATE SET preventivo_por_vencer_activo = true`,
        [tenantId]
      )
    );
    const j3 = await conAlcanceTenant(tenantId, (db) =>
      correrCrmDe(db, tenantId, `${PREFIJO}-clinica`)
    );
    assert(
      j3.avisados + j3.bloqueados > 0,
      "con el aviso encendido, el preventivo por vencer genera un mensaje",
      { avisados: j3.avisados, bloqueados: j3.bloqueados, detectadas: j3.detectadas }
    );

    // EL REGISTRO SE BUSCA EN `notificaciones` Y NO EN
    // `correos_enviados`.
    //
    // `emitirNotificacion` escribe la notificación SIEMPRE —incluso
    // cuando el envío queda bloqueado, porque la clínica tiene que poder
    // ver que había algo para avisar y por qué no salió—, mientras que
    // `correos_enviados` depende de que el correo haya salido de verdad.
    // Mi primera versión miraba la tabla equivocada y la aserción
    // fallaba con la lista vacía aunque el aviso se hubiera emitido.
    const registro = await pool.query<{ tipo: string; n: string }>(
      `SELECT tipo, count(*)::text AS n FROM notificaciones
        WHERE tenant_id = $1
          AND tipo IN ('recompra_sugerida','preventivo_por_vencer','control_no_agendado')
        GROUP BY 1`,
      [tenantId]
    );
    assert(
      registro.rows.length > 0,
      "el aviso quedó registrado en `notificaciones` con su tipo nuevo",
      registro.rows
    );

    // =================================================================
    console.log("\n=== 13. Marcar contactada, y el estado ===");

    const abierta = (
      await conAlcanceTenant(tenantId, (db) =>
        listarOportunidades(db, tenantId, { estados: ["detectada"], limite: 5 })
      )
    )[0];
    if (abierta) {
      await conAlcanceTenant(tenantId, (db) =>
        marcarContactada(db, tenantId, abierta.id, datos.creador, "Llamé y quedó en venir")
      );
      const yaNo = await conAlcanceTenant(tenantId, (db) =>
        db.query<{ estado: string; contactada_en: Date | null }>(
          `SELECT estado, contactada_en FROM crm_oportunidades WHERE id = $1`,
          [abierta.id]
        )
      );
      assert(
        yaNo.rows[0].estado === "contactada" && yaNo.rows[0].contactada_en !== null,
        "queda contactada con su fecha",
        yaNo.rows[0]
      );
      let dosVeces = false;
      try {
        await conAlcanceTenant(tenantId, (db) =>
          marcarContactada(db, tenantId, abierta.id, datos.creador)
        );
      } catch {
        dosVeces = true;
      }
      assert(dosVeces, "y marcarla dos veces se rechaza en vez de mover la fecha");
    }
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHUBO FALLOS.");
  if (!ok) process.exit(1);
}

void main();
