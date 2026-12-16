// Verificador: LOS RECORDATORIOS DEL ARRANQUE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_recordatorios_arranque.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// QUÉ CUBRE
// ---------------------------------------------------------------------
//
// El job mandaba UN CORREO POR PREVENTIVO. Medido en Medicavet con la
// definición única ya aplicada: 1 569 correos el primer día a 429
// dueños, 3,7 por persona, y entre ellos vacunas vencidas hace años.
//
// Las cuatro cosas que lo arreglan son las cuatro que este arnés mira:
// el tope de antigüedad, el resumen por dueño, las tandas por día y el
// enlace de baja.
//
// LAS TRES ASERCIONES QUE MÁS IMPORTAN, porque cubren errores que de
// verdad se cometieron o estuvieron a punto:
//
//   1. **La cola ordena por la fecha MÁS CERCANA a hoy.** El reflejo es
//      ordenar al revés —«primero lo más urgente»— y con eso la vacuna
//      que vence mañana espera nueve días detrás del atraso de 2025.
//
//   2. **El antirrepetido es por DUEÑO.** Con el de 7 días por
//      aplicación que el job tenía, la primera ronda no terminaba: los
//      dueños del día 1 volvían a ser elegibles el día 8 y volvían a
//      entrar adelante.
//
//   3. **El GET de la página de baja NO da de baja.** Los antivirus de
//      correo abren los enlaces por su cuenta; una baja en el GET habría
//      dado de baja a media lista sin que nadie hiciera clic.
//
//   4. **EL CLIENTE QUE SIGUE VINIENDO NO ES UN CLIENTE PERDIDO.** Caso
//      real del 3 de diciembre: Andrés Vidal Ortega debe un preventivo
//      desde mayo de 2025 y su última atención es de septiembre de 2026.
//      Con el tope de antigüedad a secas quedaba **fuera de las dos
//      listas**: sin recordatorio y, a la vez, dentro de «Por
//      recuperar». Las aserciones de la sección 14 son las que lo
//      cierran, y hay una por cada forma de actividad —atención, venta
//      y cita completada—, porque una sola no alcanza: el cliente que
//      pasa por el mostrador a comprar alimento no deja atención.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { LLEVA_ENLACE_DE_BAJA, TipoCorreo, construirCorreo } from "../correos";
import { MarcaCorreo } from "../marcaCorreo";
import { guardarPolitica, olvidarPoliticas } from "../clinica/politicas";
import { puedeEnviar } from "../crm/consentimientos";
import { abrirToken } from "../publico/tokens";
import {
  cambiarRecepcionDeAvisos,
  enlaceDeBaja,
  estadoDeAvisos,
} from "../recordatorios/bajaDeAvisos";
import { nombreDePila } from "../nombreDePila";
import {
  clientesPorRecuperar,
  colaDeResumenes,
  enviarTandaDeResumenes,
  firmaDeLaClinica,
  textoDelResumen,
} from "../recordatorios/resumenPreventivos";

import { CUANDO_SALEN_LOS_AVISOS } from "../jobs/notificaciones.job";
const PREFIJO = "probe-recordatorios";
const BACK = join(__dirname, "..");
const HOY = "2026-12-16"; // el día del arranque, fijo: la prueba no puede depender de hoy

// ---------------------------------------------------------------------
// LAS FECHAS DEL FIXTURE, RELATIVAS A «HOY» Y NO ESCRITAS A MANO
// ---------------------------------------------------------------------
//
// DEFECTO REAL DEL ARNÉS, encontrado el 13 de diciembre: las fechas
// estaban puestas a mano —«2026-06-01»— y se eligieron cuando el corte de
// revisión no existía. La migración 285, del 10 de diciembre, agregó ese
// corte: 90 días para vacunas y 30 para desparasitaciones. Desde
// entonces, Bruno, Diego y Carla quedaban fuera de la cola **por el corte
// de revisión**, no por lo que su aserción decía medir, y el verificador
// daba seis fallos con el código sano.
//
// Con las fechas relativas, cada cliente cae donde su aserción dice que
// cae, y el día que el corte cambie el fixture lo acompaña.
const diaRelativo = (dias: number): string => {
  const d = new Date(`${HOY}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
const haceDias = (n: number): string => diaRelativo(-n);
const enDias = (n: number): string => diaRelativo(n);

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  olvidarPoliticas();
}

async function clinica(nombre: string) {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria, telefono)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica','2222-3333') RETURNING id`,
      [`${PREFIJO}-${nombre}`, `${PREFIJO}-${nombre}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }
  return tenantId;
}

const MARCA: MarcaCorreo = {
  nombre: "Clínica Probe",
  logoUrl: null,
  logoTamano: null,
  replyTo: null,
  esComercio: true,
};

/**
 * EL `ON CONFLICT` DEL CÓDIGO Y EL ÍNDICE DE LA BASE TIENEN QUE DECIR LO
 * MISMO.
 *
 * Si no coinciden, Postgres falla con «42P10 there is no unique or
 * exclusion constraint matching the ON CONFLICT specification» a veinte
 * aserciones de acá, y el mensaje no dice nada de lo que pasó. Esto lo
 * dice en la primera línea, con qué espera cada lado.
 *
 * NO HAY UNA LISTA ESPERADA ESCRITA ACÁ: las columnas se LEEN del código
 * y de la base y se comparan. Así esta guarda sigue sirviendo el día que
 * el índice cambie a propósito —la rama de la app del cliente le agrega
 * `grupo` en su migración 251, junto con el `ON CONFLICT` que lo usa—.
 *
 * Pasó SEIS veces esta semana: la base de desarrollo es compartida con
 * la otra copia de trabajo, y cada vez que allá se aplica su migración,
 * acá el índice queda en cuatro columnas y el código en tres.
 */
async function consentimientosCoinciden(): Promise<void> {
  const fuente = readFileSync(join(__dirname, "../crm/consentimientos.ts"), "utf8");
  const enElCodigo = fuente
    .match(/ON CONFLICT \(propietario_id[^)]*\)/)?.[0]
    ?.replace(/ON CONFLICT \(|\)/g, "")
    .split(",")
    .map((c) => c.trim())
    .sort();

  const enLaBase = (
    await pool.query<{ columna: string }>(
      `SELECT a.attname AS columna
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
        WHERE i.indrelid = 'crm_consentimientos'::regclass
          AND i.indisunique
          AND a.attname <> 'id'`
    )
  ).rows
    .map((f) => f.columna)
    .sort();

  const iguales =
    enElCodigo !== undefined &&
    enElCodigo.length === enLaBase.length &&
    enElCodigo.every((c, i) => c === enLaBase[i]);

  assert(
    iguales,
    "el ON CONFLICT de registrarConsentimiento y el índice único de la base coinciden",
    iguales ? enLaBase.join(", ") : { codigo: enElCodigo, base: enLaBase }
  );
  if (!iguales) {
    console.log(
      [
        "      Esto es lo que produce el error 42P10 de más abajo.",
        "      DESDE LA UNIÓN DE LA APP DEL CLIENTE (5 de diciembre) el índice que",
        "      manda es el de CUATRO columnas, con el grupo. Se restablece con:",
        "        DROP INDEX IF EXISTS crm_consentimientos_unico;",
        "        ALTER TABLE crm_consentimientos DROP CONSTRAINT IF EXISTS",
        "          crm_consentimientos_propietario_id_canal_finalidad_key;",
        "        CREATE UNIQUE INDEX crm_consentimientos_unico ON crm_consentimientos",
        "          (propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT;",
        "      Es lo que hace la migración 251_app_cliente_fase3.sql, y es la",
        "      definición que espera el código de consentimientos.",
      ].join("\n")
    );
  }
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_recordatorios_arranque");
  await consentimientosCoinciden();
  await limpiar();

  const tenantId = await clinica("uno");
  const vecina = await clinica("vecina");

  // Hace falta una persona para las atenciones y las citas de la sección
  // 14. `es_medico` en false explícito —su valor por omisión es true— y
  // `password_hash` porque la columna es NOT NULL: dos tropiezos que ya
  // costaron una corrida en el arnés del cambio de dueño.
  const persona = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
       VALUES ($1,'Medico Probe',$2,false,true,'sin-login-de-prueba') RETURNING id`,
      [tenantId, `${PREFIJO}-medico@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n1. Las tres políticas, con su valor por omisión");
    // =================================================================
    const cat = await pool.query<{ clave: string; valor_por_omision: string; modulo: string }>(
      `SELECT clave, valor_por_omision, modulo FROM politicas
        WHERE clave LIKE 'recordatorios.%' ORDER BY clave`
    );
    const porClave = new Map(cat.rows.map((f) => [f.clave, f]));
    assert(
      porClave.get("recordatorios.antiguedad_maxima_meses")?.valor_por_omision === "18",
      "el tope de antigüedad son 18 meses",
      porClave.get("recordatorios.antiguedad_maxima_meses")?.valor_por_omision
    );
    assert(
      porClave.get("recordatorios.duenos_por_dia")?.valor_por_omision === "50",
      "la tanda diaria son 50 dueños",
      porClave.get("recordatorios.duenos_por_dia")?.valor_por_omision
    );
    assert(
      porClave.get("recordatorios.dias_entre_resumenes")?.valor_por_omision === "30",
      "y no se le vuelve a escribir al mismo dueño antes de 30 días",
      porClave.get("recordatorios.dias_entre_resumenes")?.valor_por_omision
    );
    assert(
      cat.rows.every((f) => f.modulo === "recordatorios"),
      "las tres están en el módulo `recordatorios`, no mezcladas con las del CRM"
    );

    // =================================================================
    console.log("\n2. Los datos: tres dueños, cada uno con su caso");
    // =================================================================
    //
    //   · ANA: una vacuna que vence MAÑANA. Es la que no puede esperar.
    //   · BRUNO: dos mascotas y tres pendientes, de hace unos meses. Es
    //     el que prueba que sale UN correo y no tres.
    //   · CARLA: todo lo que debe venció hace DOS AÑOS. No recibe nada y
    //     aparece en «Por recuperar».
    //   · DIEGO: uno viejo y uno reciente. Recibe correo y por lo tanto
    //     NO es un cliente a recuperar.
    //   · ELENA: pendiente dentro del tope, pero SIN correo ni teléfono.
    //     No gasta un lugar de la tanda.
    const ids: Record<string, { dueno: string; mascotas: string[] }> = {};
    await conAlcanceTenant(tenantId, async (db) => {
      const crearDueno = async (nombre: string, conContacto = true) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [
              tenantId,
              nombre,
              conContacto ? `${nombre.toLowerCase()}@probe.test` : null,
              conContacto ? "8888-0000" : null,
            ]
          )
        ).rows[0].id;

      let expediente = 950000;
      // LA MASCOTA NACE CON UNA ATENCION RECIENTE, y hace falta decir por
      // que: desde el 14 de diciembre la cola exige que la mascota haya
      // venido en los ultimos tres anios —es una de las dos guardas del
      // arranque, y saca 748 de las 1 520 de Medicavet—. Los fixtures
      // creaban mascotas sin ninguna atencion, asi que la guarda las
      // sacaba a todas y este arnes paso de 7 fallos a 17 sin que nada
      // estuviera roto.
      // `conAtencion` ES OPCIONAL A PROPOSITO. Carla e Irene tienen que
      // parecer clientes que NO vienen —es lo que sus aserciones miden—,
      // y darles una atencion reciente las sacaba de «Por recuperar». La
      // primera version se la daba a todas y rompio tres aserciones que
      // nada tenian que ver con las guardas.
      const crearMascota = async (duenoId: string, nombre: string, conAtencion = true) => {
        const id = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
             VALUES ($1,$2,$3,'canino',$4) RETURNING id`,
            [tenantId, duenoId, nombre, String(++expediente)]
          )
        ).rows[0].id;
        if (conAtencion) {
          await db.query(
            `INSERT INTO atenciones (tenant_id, paciente_id, estado, origen_sistema, creado_en)
             VALUES ($1,$2,'cerrada','probe', now() - interval '30 days')`,
            [tenantId, id]
          );
        }
        return id;
      };

      const preventivo = async (
        pacienteId: string,
        tipo: "vacunacion" | "desparasitacion",
        aplicacion: string,
        proxima: string,
        etiqueta: string
      ) =>
        db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, producto_desparasitacion, subtipo_desparasitacion, historico,
              origen_sistema, confianza)
           -- «origen_sistema» no es decorado: el CHECK
           -- «cuidado_registrado_o_importado» exige que toda aplicación
           -- tenga o quién la registró o de dónde se importó.
           VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true,'probe','confirmada')`,
          [
            tenantId,
            pacienteId,
            tipo,
            aplicacion,
            proxima,
            tipo === "vacunacion" ? etiqueta : null,
            tipo === "desparasitacion" ? etiqueta : null,
            tipo === "desparasitacion" ? "interna" : null,
          ]
        );

      const ana = await crearDueno("Ana");
      const anaPerro = await crearMascota(ana, "Toby");
      await preventivo(anaPerro, "vacunacion", haceDias(364), enDias(1), "RABIA");
      ids.ana = { dueno: ana, mascotas: [anaPerro] };

      const bruno = await crearDueno("Bruno");
      const b1 = await crearMascota(bruno, "Luna");
      const b2 = await crearMascota(bruno, "Rocky");
      await preventivo(b1, "vacunacion", haceDias(425), haceDias(60), "MULTIPLE");
      await preventivo(b1, "desparasitacion", haceDias(111), haceDias(20), "DRONTAL");
      await preventivo(b2, "vacunacion", haceDias(410), haceDias(45), "RABIA");
      ids.bruno = { dueno: bruno, mascotas: [b1, b2] };

      const carla = await crearDueno("Carla");
      const c1 = await crearMascota(carla, "Mishi", false);
      await preventivo(c1, "vacunacion", haceDias(1095), haceDias(730), "RABIA");
      ids.carla = { dueno: carla, mascotas: [c1] };

      const diego = await crearDueno("Diego");
      const d1 = await crearMascota(diego, "Kira");
      const d2 = await crearMascota(diego, "Nube");
      await preventivo(d1, "vacunacion", haceDias(1160), haceDias(795), "RABIA");
      await preventivo(d2, "vacunacion", haceDias(395), haceDias(30), "MULTIPLE");
      ids.diego = { dueno: diego, mascotas: [d1, d2] };

      const elena = await crearDueno("Elena", false);
      const e1 = await crearMascota(elena, "Pelusa");
      await preventivo(e1, "vacunacion", "2025-10-01", "2026-10-01", "RABIA");
      ids.elena = { dueno: elena, mascotas: [e1] };

      // -------------------------------------------------------------
      // LOS TRES «ANDRÉS VIDAL ORTEGA»: preventivo viejo, pero vienen
      // -------------------------------------------------------------
      //
      // Los tres deben lo mismo que Carla —una vacuna de hace dos
      // años— y la única diferencia es que dieron señales de vida
      // dentro del tope. Cada uno por una vía distinta, porque el
      // criterio mira tres y una sola se equivocaría.
      const fabian = await crearDueno("Fabian");
      const f1 = await crearMascota(fabian, "Rocky");
      await preventivo(f1, "vacunacion", "2023-11-01", "2024-11-01", "RABIA");
      ids.fabian = { dueno: fabian, mascotas: [f1] };
      // FABIÁN COMPRÓ, sin consulta: la cuenta de venta es su única
      // señal. Es el caso del mostrador.
      await db.query(
        `INSERT INTO vta_cuentas (tenant_id, numero, propietario_id, estado, abierta_en, cerrada_en)
         VALUES ($1, 900001, $2, 'cobrada', $3::date, $3::date)`,
        [tenantId, fabian, "2026-11-20"]
      );

      const gabriela = await crearDueno("Gabriela");
      const g1 = await crearMascota(gabriela, "Nala");
      await preventivo(g1, "vacunacion", "2023-11-01", "2024-11-01", "RABIA");
      ids.gabriela = { dueno: gabriela, mascotas: [g1] };
      // GABRIELA VINO AL CONSULTORIO.
      await db.query(
        // `origen_sistema` porque el CHECK «atencion_tiene_cita_o_origen»
        // exige cita o origen: una atención sin ninguno de los dos no
        // existe en el modelo. Acá va como importada, que es lo que es.
        `INSERT INTO atenciones
           (tenant_id, paciente_id, medico_id, estado, creado_en, origen_sistema, origen_id)
         VALUES ($1, $2, $3, 'cerrada', $4::date, 'probe', $5)`,
        [tenantId, g1, persona, "2026-10-15", `probe-at-${g1}`]
      );

      const hector = await crearDueno("Hector");
      const h1 = await crearMascota(hector, "Simba");
      await preventivo(h1, "vacunacion", "2023-11-01", "2024-11-01", "RABIA");
      ids.hector = { dueno: hector, mascotas: [h1] };
      // HÉCTOR TUVO UNA CITA COMPLETADA, sin atención abierta.
      await db.query(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado)
         VALUES ($1, $2, $3, $4::date, '09:00', '09:30', 30, 'completada')`,
        [tenantId, h1, persona, "2026-08-05"]
      );

      // Y UNO QUE TUVO UNA CITA CANCELADA, que no cuenta: una cita que
      // no se atendió no dice que el cliente vino.
      const irene = await crearDueno("Irene");
      const i1 = await crearMascota(irene, "Toto", false);
      await preventivo(i1, "vacunacion", "2023-11-01", "2024-11-01", "RABIA");
      ids.irene = { dueno: irene, mascotas: [i1] };
      await db.query(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado)
         VALUES ($1, $2, $3, $4::date, '09:00', '09:30', 30, 'cancelada')`,
        [tenantId, i1, persona, "2026-08-05"]
      );
    });

    // =================================================================
    console.log("\n3. El tope de antigüedad");
    // =================================================================
    const cola = await conAlcanceTenant(tenantId, (db) =>
      colaDeResumenes(db, tenantId, { hoy: HOY })
    );
    const enCola = new Set(cola.map((d) => d.propietarioId));
    assert(
      !enCola.has(ids.carla.dueno),
      "Carla NO entra en la cola: su vacuna venció hace dos años, más que el tope de 18 meses"
    );
    assert(enCola.has(ids.bruno.dueno), "Bruno sí: lo suyo venció hace meses, dentro del tope");
    assert(
      enCola.has(ids.diego.dueno),
      "y Diego también, por el pendiente reciente: tener uno viejo no lo excluye"
    );
    assert(
      !enCola.has(ids.elena.dueno),
      "Elena no gasta un lugar de la tanda: no tiene ni correo ni teléfono"
    );

    // Y el tope es configurable: con 36 meses, Carla entra.
    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, {
        clave: "recordatorios.antiguedad_maxima_meses",
        valor: "36",
      })
    );
    olvidarPoliticas(tenantId);
    const conTopeLargo = await conAlcanceTenant(tenantId, (db) =>
      colaDeResumenes(db, tenantId, { hoy: HOY })
    );
    // EL TOPE DEJA DE SER EL QUE LA FRENA, PERO EL CORTE DE REVISIÓN SIGUE.
    //
    // Esta aserción pedía que Carla entrara con el tope en 36 meses, y es
    // una regla incompleta: la vacuna de Carla venció hace 730 días, así
    // que `preventivo_estado_revision` la deja en `por_revisar` --el corte
    // son 90 días-- y el envío no la toma pase lo que pase con el tope.
    //
    // Miguel decidió el 14 de diciembre que **el corte de 90 días se
    // mantiene para el arranque**: nadie recibe un recordatorio de algo
    // vencido hace más de tres meses sin que la clínica lo mire primero.
    // La aserción pasa a pedir esa regla, que es la que el sistema aplica.
    assert(
      !conTopeLargo.some((d) => d.propietarioId === ids.carla.dueno),
      "ni con el tope en 36 meses entra Carla: la frena el CORTE DE REVISIÓN, no el tope " +
        "(su vacuna venció hace 730 días y el corte son 90)"
    );
    await conAlcanceTenant(tenantId, (db) =>
      guardarPolitica(db, tenantId, {
        clave: "recordatorios.antiguedad_maxima_meses",
        valor: "18",
      })
    );
    olvidarPoliticas(tenantId);

    // =================================================================
    console.log("\n4. El orden: primero la fecha más cercana a hoy");
    // =================================================================
    assert(
      cola[0]?.propietarioId === ids.ana.dueno,
      "Ana va primera: su vacuna vence mañana y no puede esperar la ronda",
      cola.map((d) => ({ cliente: d.cliente, fecha: d.fechaMasCercana }))
    );

    // =================================================================
    console.log("\n5. Un correo por dueño, con todas sus mascotas");
    // =================================================================
    const deBruno = cola.find((d) => d.propietarioId === ids.bruno.dueno);
    assert(deBruno?.mascotas.length === 2, "Bruno aparece UNA vez, con sus dos mascotas");
    assert(
      (deBruno?.mascotas ?? []).reduce((n, m) => n + m.pendientes.length, 0) === 3,
      "y con sus tres pendientes adentro, no en tres entradas distintas"
    );

    const tanda = await conAlcanceTenant(tenantId, (db) =>
      enviarTandaDeResumenes(db, tenantId, { hoy: HOY, limite: 2 })
    );
    assert(tanda.enviados === 2, "con la tanda en 2, salen 2", tanda);
    // TRES: Ana, Bruno y Diego. Quedan afuera Elena --sin ningún dato de
    // contacto-- y cinco por el CORTE DE REVISIÓN: Carla, Irene, Fabián,
    // Gabriela y Héctor, todos con una vacuna vencida hace más de 90 días.
    //
    // ESTE NÚMERO DECÍA 6 Y PEDÍA LA REGLA CONTRARIA. La aserción se
    // escribió esperando que la excepción de «cliente con actividad
    // reciente» --que sí vale para el tope de antigüedad-- valiera también
    // para el corte de revisión, y no vale: `preventivo_estado_revision`
    // deja en `por_revisar` todo lo vencido hace más de 90 días, y el
    // envío solo toma lo aceptado.
    //
    // Miguel decidió el 14 de diciembre que **el corte se mantiene para el
    // arranque**, así que las aserciones pasan a pedir esa regla. Aplicar
    // la excepción por actividad reciente queda anotado en la cola, junto
    // al programa de recuperación.
    assert(tanda.enCola === 3, "y la cola tenía 3 dueños", tanda.enCola);
    assert(tanda.diasParaTerminar === 2, "así que la ronda tarda 2 días", tanda.diasParaTerminar);
    assert(
      tanda.primerContacto === 2,
      "los dos son primer contacto: nunca se les escribió",
      tanda.primerContacto
    );

    const notifs = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'`,
        [tenantId]
      )
    );
    assert(
      Number(notifs.rows[0].n) === 2,
      "dos notificaciones y no cinco: una por dueño, no una por preventivo",
      notifs.rows[0].n
    );

    const detalle = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notificacion_preventivos WHERE tenant_id = $1`,
        [tenantId]
      )
    );
    assert(
      Number(detalle.rows[0].n) === 4,
      "y el detalle guarda las 4 aplicaciones que entraron (1 de Ana + 3 de Bruno)",
      detalle.rows[0].n
    );

    // =================================================================
    console.log("\n6. El antirrepetido es por DUEÑO: la ronda termina");
    // =================================================================
    const segundoDia = await conAlcanceTenant(tenantId, (db) =>
      colaDeResumenes(db, tenantId, { hoy: HOY })
    );
    const idsSegundoDia = new Set(segundoDia.map((d) => d.propietarioId));

    // -----------------------------------------------------------------
    // POR QUE ESTAS DOS ASERCIONES PEDIAN LO CONTRARIO, hasta el 14/12
    // -----------------------------------------------------------------
    //
    // Decian «al dia siguiente, los dos de ayer NO vuelven a la cola» y
    // esperaban 4. Fallaban las dos, y NO era un defecto del sistema: era
    // la asercion pidiendo el comportamiento viejo.
    //
    // Se escribieron cuando el antirrepetido contaba TODA notificacion,
    // sin mirar su estado. Con esa regla, este arnes --que corre con los
    // envios apagados-- veia las filas que `emitirNotificacion` deja
    // igual, las contaba como «ya recibio», y los dueños no volvian.
    //
    // EL 13 DE DICIEMBRE ESO SE CORRIGIO, y se corrigio por un defecto
    // real medido en produccion: nueve noches con CORREOS_APAGADOS habian
    // dejado 252 notificaciones en `fallida`, y la pantalla «Lo que se
    // enviaria» mostraba 0 mensajes con 15 dosis en la ventana. Nadie
    // habia recibido nada. Desde entonces el antirrepetido solo cuenta
    // `enviada`, `asistida` y `encolada`.
    //
    // Con los envios apagados, entonces, los dueños SI vuelven --y tienen
    // que volver, porque no les llego nada--. La asercion pasa a pedir
    // esa regla, que es la correcta.
    //
    // LA PROPIEDAD QUE LA ASERCION VIEJA QUERIA DEFENDER --«un cliente no
    // recibe dos avisos en la ventana»-- SI ESTA DEMOSTRADA, en
    // `verificar_no_dos_avisos_en_siete_dias.ts`, escrito el 14/12 a
    // pedido de Miguel: 11 aserciones contra `colaDeResumenes`, con los
    // tres estados que bloquean, los tres que no, los dos bordes de la
    // ventana y el tope por cliente. Lo que no se puede demostrar es esa
    // propiedad DESDE ESTE ARNES, con los envios apagados.
    assert(
      idsSegundoDia.has(ids.ana.dueno) && idsSegundoDia.has(ids.bruno.dueno),
      "con los envios apagados los dos VUELVEN: no les llego nada, y el antirrepetido no cuenta lo que no llego",
      segundoDia.map((d) => d.cliente)
    );
    assert(
      segundoDia.length === 3,
      "y la cola sigue siendo la misma de 3: ninguno fue atendido de verdad",
      segundoDia.length
    );

    // Y LA OTRA MITAD, AQUI MISMO: con las notificaciones marcadas como
    // `enviada` --o sea, como si hubieran salido-- los dos dejan de
    // volver. Es la misma regla vista del otro lado, y asi este arnes
    // cubre el antirrepetido sin depender de los envios.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `UPDATE notificaciones SET estado = 'enviada'
          WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'`,
        [tenantId]
      )
    );
    const comoSiHubieraLlegado = await conAlcanceTenant(tenantId, (db) =>
      colaDeResumenes(db, tenantId, { hoy: HOY })
    );
    const idsLlegado = new Set(comoSiHubieraLlegado.map((d) => d.propietarioId));
    assert(
      !idsLlegado.has(ids.ana.dueno) && !idsLlegado.has(ids.bruno.dueno),
      "pero marcadas como ENVIADAS, los dos de ayer ya NO vuelven: el antirrepetido funciona",
      comoSiHubieraLlegado.map((d) => d.cliente)
    );

    // =================================================================
    console.log("\n7. El primer contacto presenta el sistema, y una sola vez");
    // =================================================================
    const datosBase = {
      nombreCliente: "Bruno",
      nombreClinica: "Clínica Probe",
      telefonoClinica: "2222-3333",
      mascotas: [
        { nombre: "Luna", pendientes: ["la vacuna múltiple, pendiente desde el 01 de junio de 2026"] },
      ],
    };
    const primero = construirCorreo(
      "resumen_preventivos",
      { ...datosBase, esPrimerContacto: true },
      MARCA,
      { enlaceBaja: "http://x/r/avisos/t" }
    );
    const siguiente = construirCorreo(
      "resumen_preventivos",
      { ...datosBase, esPrimerContacto: false },
      MARCA,
      { enlaceBaja: "http://x/r/avisos/t" }
    );
    assert(
      /cambió su sistema/.test(primero.html),
      "el primer correo presenta que la clínica cambió de sistema"
    );
    assert(
      !/cambió su sistema/.test(siguiente.html),
      "y el segundo ya no: nadie quiere leer la misma presentación cada vez"
    );
    assert(
      !/vencid/i.test(primero.asunto),
      "el asunto no dice «vencido»: el dueño tiene que querer agendar, no sentirse retado",
      primero.asunto
    );

    // =================================================================
    console.log("\n8. El enlace de baja: obligatorio, y la plantilla se niega");
    // =================================================================
    let lanzo = false;
    try {
      construirCorreo(
        "resumen_preventivos",
        { ...datosBase, esPrimerContacto: false },
        MARCA
      );
    } catch {
      lanzo = true;
    }
    assert(
      lanzo,
      "sin enlace de baja, construirCorreo NO arma el recordatorio: falla en vez de mandarlo pelado"
    );
    assert(
      /Dejar de recibir estos avisos/.test(primero.html) &&
        /\/r\/avisos\//.test(primero.html),
      "con enlace, el pie lo muestra"
    );

    // Y los documentos que el cliente pidió NO están en la lista: de eso
    // no se da de baja a nadie.
    const noDebenEstar: TipoCorreo[] = [
      "comprobante_electronico",
      "receta_emitida",
      "resultado_laboratorio",
      "certificado_vacunas",
      "consentimiento_a_firmar",
      "recordatorio_saldo",
      "condolencia",
      "agenda_dia_siguiente",
    ];
    assert(
      noDebenEstar.every((t) => !LLEVA_ENLACE_DE_BAJA.has(t)),
      "la factura, la receta, el resultado, el certificado, el saldo y la condolencia NO llevan enlace de baja",
      noDebenEstar.filter((t) => LLEVA_ENLACE_DE_BAJA.has(t))
    );
    assert(
      LLEVA_ENLACE_DE_BAJA.has("resumen_preventivos") &&
        LLEVA_ENLACE_DE_BAJA.has("recordatorio_cita") &&
        LLEVA_ENLACE_DE_BAJA.has("recompra_sugerida"),
      "y los recordatorios y las promociones sí"
    );

    // =================================================================
    console.log("\n9. La baja corta los avisos, y se puede deshacer");
    // =================================================================
    let enlace: string | null = null;
    await conAlcanceTenant(tenantId, async (db) => {
      enlace = await enlaceDeBaja(db, tenantId, ids.diego.dueno);
    });
    assert(
      typeof enlace === "string" && /\/r\/avisos\/[A-Za-z0-9_-]{20,}/.test(enlace),
      "el enlace de baja se arma con un token largo, no con el id del cliente",
      enlace
    );

    // EL TOKEN NO ES DE UN SOLO USO: se abre dos veces y sigue sirviendo.
    const token = String(enlace).split("/").pop()!;
    const abierto1 = await abrirToken(token);
    const abierto2 = await abrirToken(token);
    assert(
      abierto1.tipo === "baja_avisos" && abierto2.propietarioId === ids.diego.dueno,
      "y se puede abrir dos veces: no es de un solo uso, porque el mismo enlace deshace la baja"
    );

    const antes = await conAlcanceTenant(tenantId, (db) =>
      puedeEnviar(db, {
        tenantId,
        propietarioId: ids.diego.dueno,
        pacienteId: ids.diego.mascotas[1],
        finalidad: "salud",
        tipo: "resumen_preventivos",
        // 10 de la mañana: la franja horaria no es lo que se está probando
        ahora: new Date("2026-12-16T16:00:00Z"),
      })
    );
    assert(antes.puede, "antes de la baja, el aviso de Diego puede salir", antes.motivo);

    await conAlcanceTenant(tenantId, (db) =>
      cambiarRecepcionDeAvisos(db, tenantId, ids.diego.dueno, false)
    );
    const despues = await conAlcanceTenant(tenantId, (db) =>
      puedeEnviar(db, {
        tenantId,
        propietarioId: ids.diego.dueno,
        pacienteId: ids.diego.mascotas[1],
        finalidad: "salud",
        tipo: "resumen_preventivos",
        ahora: new Date("2026-12-16T16:00:00Z"),
      })
    );
    // LA ASERCIÓN QUE ENCONTRÓ UN DEFECTO REAL. La primera versión de la
    // baja negaba SOLO el correo, y `puedeEnviar` recorre los canales
    // empezando por WhatsApp: el aviso salía igual, por el otro canal.
    // Acá se comprueba que no sale por NINGUNO.
    assert(
      !despues.puede && despues.motivo === "sin_consentimiento",
      "después de la baja no sale por ningún canal, ni correo ni WhatsApp",
      { puede: despues.puede, motivo: despues.motivo, canal: despues.canal }
    );
    const estadoBaja = await conAlcanceTenant(tenantId, (db) =>
      estadoDeAvisos(db, ids.diego.dueno)
    );
    assert(!estadoBaja.recibe, "y la página se lo dice: hoy no recibe avisos");

    await conAlcanceTenant(tenantId, (db) =>
      cambiarRecepcionDeAvisos(db, tenantId, ids.diego.dueno, true)
    );
    const reactivado = await conAlcanceTenant(tenantId, (db) =>
      estadoDeAvisos(db, ids.diego.dueno)
    );
    assert(reactivado.recibe, "y se deshace desde el mismo enlace");

    // =================================================================
    console.log("\n10. El GET de la página pública NO da de baja");
    // =================================================================
    //
    // Los clientes de correo y los antivirus corporativos abren los
    // enlaces de un correo por su cuenta. Una baja en el GET habría dado
    // de baja a media lista sin que nadie hiciera clic, y el síntoma
    // habría sido «dejaron de llegar los recordatorios».
    const ruta = readFileSync(join(BACK, "routes", "bajaAvisosPublica.routes.ts"), "utf8");
    const get = ruta.slice(
      ruta.indexOf('bajaAvisosPublicaRouter.get('),
      ruta.indexOf('bajaAvisosPublicaRouter.post(')
    );
    assert(
      get.length > 100 && !/cambiarRecepcionDeAvisos/.test(get),
      "el GET solo lee: no llama a cambiarRecepcionDeAvisos"
    );
    assert(
      /cambiarRecepcionDeAvisos/.test(ruta.slice(ruta.indexOf('bajaAvisosPublicaRouter.post('))),
      "y el POST sí: la baja la hace el botón"
    );

    // =================================================================
    console.log("\n11. El job ya no manda un correo por preventivo");
    // =================================================================
    const job = readFileSync(join(BACK, "jobs", "notificaciones.job.ts"), "utf8");
    assert(
      !/tipo:\s*"vacunacion_proxima"/.test(job) && !/tipo:\s*"desparasitacion_proxima"/.test(job),
      "el job no emite `vacunacion_proxima` ni `desparasitacion_proxima`: los reemplazó el resumen"
    );
    assert(
      /enviarTandaDeResumenes/.test(job),
      "y llama al resumen por dueño, que es donde viven las cuatro reglas"
    );

    // =================================================================
    console.log("\n12. Por recuperar: los que el correo ya no alcanza");
    // =================================================================
    // `porPagina` grande: esta prueba mira el conjunto, no la primera
    // página. La paginación de la pantalla tiene su propia aserción en
    // `verificar_crm_por_recuperar.ts`.
    const recuperar = (
      await conAlcanceTenant(tenantId, (db) =>
        clientesPorRecuperar(db, tenantId, { hoy: HOY, porPagina: 1000 })
      )
    ).filas;
    const idsRecuperar = new Set(recuperar.map((f) => f.propietarioId));
    assert(
      idsRecuperar.has(ids.carla.dueno),
      "Carla aparece: todo lo que debe está fuera del tope",
      recuperar.map((f) => f.cliente)
    );
    assert(
      !idsRecuperar.has(ids.diego.dueno),
      "Diego NO: tiene un pendiente reciente, así que recibe correo. No se lo llama Y se le escribe"
    );
    assert(
      !idsRecuperar.has(ids.bruno.dueno),
      "y Bruno tampoco: lo suyo está dentro del tope"
    );

    // =================================================================
    console.log("\n14. El cliente que sigue viniendo no es un cliente perdido");
    // =================================================================
    const colaConActivos = await conAlcanceTenant(tenantId, (db) =>
      colaDeResumenes(db, tenantId, { hoy: HOY })
    );
    const enColaAhora = new Set(colaConActivos.map((d) => d.propietarioId));
    const recuperarAhora = new Set(
      (
        await conAlcanceTenant(tenantId, (db) =>
          clientesPorRecuperar(db, tenantId, { hoy: HOY, porPagina: 1000 })
        )
      ).filas.map((f) => f.propietarioId)
    );

    // LA ACTIVIDAD RECIENTE SACA DE «POR RECUPERAR», PERO NO SALTA EL
    // CORTE DE REVISIÓN. Son dos reglas distintas y acá estaban mezcladas:
    //
    //   · el TOPE DE ANTIGÜEDAD (18 meses) decide si el preventivo es tan
    //     viejo que ya no tiene sentido recordarlo, y sí hace la excepción
    //     con quien vino hace poco;
    //   · el CORTE DE REVISIÓN (90 días) decide si la clínica tiene que
    //     mirarlo antes de que salga el correo, y NO hace excepciones:
    //     mira la fecha del preventivo y nada más.
    //
    // Fabián, Gabriela y Héctor deben una vacuna de hace ~13 meses. La
    // actividad reciente los saca de «Por recuperar» --no son clientes
    // perdidos, y eso sí funciona-- pero su preventivo sigue en
    // `por_revisar`, así que no recibe correo hasta que alguien lo acepte
    // en la pantalla de revisión.
    //
    // Estas tres aserciones pedían lo contrario. Miguel decidió el 14 de
    // diciembre que **el corte se mantiene para el arranque**: pasan a
    // pedir la regla que el sistema aplica, y aplicar la excepción por
    // actividad reciente queda anotado en la cola.
    for (const [quien, via] of [
      ["fabian", "una venta, sin consulta"],
      ["gabriela", "una atención"],
      ["hector", "una cita completada"],
    ] as const) {
      assert(
        !enColaAhora.has(ids[quien].dueno),
        `${quien} NO recibe correo todavía: tiene ${via}, pero su vacuna venció hace más de 90 ` +
          `días y el corte de revisión manda. Sale cuando la clínica la acepte`,
        colaConActivos.find((d) => d.propietarioId === ids[quien].dueno)?.fechaMasCercana
      );
      assert(
        !recuperarAhora.has(ids[quien].dueno),
        `pero ${quien} TAMPOCO está en «Por recuperar»: vino hace poco, no es un cliente perdido`
      );
    }

    assert(
      !enColaAhora.has(ids.irene.dueno) && recuperarAhora.has(ids.irene.dueno),
      "una cita CANCELADA no cuenta como venir: Irene sigue siendo cliente a recuperar"
    );
    assert(
      !enColaAhora.has(ids.carla.dueno) && recuperarAhora.has(ids.carla.dueno),
      "y Carla, con la misma vacuna vieja y sin ninguna señal, sigue en la lista de llamar"
    );

    // =================================================================
    console.log("\n13. La clínica vecina no ve nada de esto");
    // =================================================================
    const colaVecina = await conAlcanceTenant(vecina, (db) =>
      colaDeResumenes(db, vecina, { hoy: HOY })
    );
    assert(colaVecina.length === 0, "la cola de la vecina está vacía", colaVecina.length);
    const recuperarVecina = await conAlcanceTenant(vecina, (db) =>
      clientesPorRecuperar(db, vecina, { hoy: HOY, porPagina: 1000 })
    );
    assert(
      recuperarVecina.filas.length === 0 && recuperarVecina.total === 0,
      "y su lista de por recuperar también, filas y total",
      recuperarVecina.total
    );
    // =================================================================
    console.log("\n15. UN AVISO QUE NO SALIO NO BLOQUEA AL SIGUIENTE");
    // =================================================================
    //
    // DEFECTO REAL, MEDIDO EN PRODUCCION EL 13 DE DICIEMBRE. La pantalla
    // «Lo que se enviaria» mostraba 0 mensajes y 0 mascotas en Medicavet
    // con los dos avisos encendidos a 7 dias. Las 15 dosis de la ventana
    // pasaban contacto, revision y estado, y caian a cero en el
    // antirrepetido: el job habia corrido nueve noches con los correos
    // apagados y habia dejado 252 notificaciones en estado «fallida»,
    // sin ningun correo asociado. Nadie recibio nada y el antirrepetido
    // las contaba como «ya recibio».
    //
    // El arranque del lunes habria salido con la lista vacia.
    await conAlcanceTenant(tenantId, async (db) => {
      // EL CLIENTE SE MIDE, NO SE ELIGE A DEDO.
      //
      // La primera version nombraba a Diego y fallaba: sus dos vacunas
      // vencieron hace mas de 90 dias, asi que el corte de revision ya lo
      // sacaba de la cola por un motivo que no tiene nada que ver con lo
      // que esta seccion mide. Un verificador que elige el sujeto a mano
      // prueba el sujeto, no la regla.
      //
      // Y SE LIMPIA SU HISTORIAL ANTES, porque las secciones de arriba
      // corren tandas de verdad y dejan resumenes reales: sin esto la
      // seccion arranca de un estado que no controla.
      // SE LIMPIA EL HISTORIAL DEL TENANT DE PRUEBA, no el de un cliente.
      //
      // Para cuando se llega aca la cola esta VACIA: las secciones de
      // arriba corrieron tandas de verdad y todos los clientes ya
      // recibieron su resumen. Esas filas son del propio verificador
      // —el tenant se crea y se borra en esta corrida—, asi que
      // borrarlas es volver al punto de partida, no tocar un dato ajeno.
      //
      // Dos intentos costo llegar aca: primero nombre a Diego, a quien
      // el corte de revision ya sacaba por otra razon; despues medi
      // quien estaba en la cola, y no habia nadie.
      await db.query(
        `DELETE FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'`,
        [tenantId]
      );
      const enLaCola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(enLaCola.length > 0, "hay alguien en la cola para probar esto", enLaCola.length);
      const quien = { dueno: enLaCola[0].propietarioId };
      const antes = (await colaDeResumenes(db, tenantId, { hoy: HOY })).some(
        (d) => d.propietarioId === quien.dueno
      );
      assert(antes, "el cliente esta en la cola antes de nada", enLaCola[0].cliente);

      // Las tres que NO llegaron a nadie.
      const nota = async (estado: string): Promise<string> => {
        const r = await db.query<{ id: string }>(
          `INSERT INTO notificaciones
             (tenant_id, tipo, destinatario_tipo, destinatario_id, asunto, contenido, estado)
           VALUES ($1,'resumen_preventivos','propietario',$2,'x','x',$3) RETURNING id`,
          [tenantId, quien.dueno, estado]
        );
        return r.rows[0].id;
      };
      for (const estado of ["fallida", "simulada", "vencida"]) {
        const id = await nota(estado);
        const sigue = (await colaDeResumenes(db, tenantId, { hoy: HOY })).some(
          (d) => d.propietarioId === quien.dueno
        );
        assert(sigue, `un resumen «${estado}» NO lo saca de la cola: no le llego a nadie`);
        await db.query(`DELETE FROM notificaciones WHERE id = $1`, [id]);
      }

      // Y las tres que SI cuentan.
      for (const estado of ["enviada", "asistida", "encolada"]) {
        const id = await nota(estado);
        const salio = (await colaDeResumenes(db, tenantId, { hoy: HOY })).some(
          (d) => d.propietarioId === quien.dueno
        );
        assert(
          !salio,
          `un resumen «${estado}» SI lo saca: ` +
            (estado === "encolada"
              ? "esta esperando la franja y va a salir, asi que no se le manda otro"
              : "le llego")
        );
        await db.query(`DELETE FROM notificaciones WHERE id = $1`, [id]);
      }
    });

    // =================================================================
    console.log("\n17. La misma dosis no se dice dos veces en el mensaje");
    // =================================================================
    //
    // Reporte de Fiorela del 14 de diciembre, sobre el correo de Vitto:
    // «la vacuna anual (multiple+tos+rabia), pendiente desde el 20 de
    // septiembre de 2026» salia DOS VECES en el mismo mensaje.
    //
    // No era de Vitto. Medido ese dia en produccion, Medicavet tenia
    // 265 grupos de preventivos vigentes repetidos --270 filas de mas,
    // 233 mascotas--: la importacion de Digital Vet cargo la misma
    // aplicacion dos y hasta cuatro veces. `preventivos_vigentes` las
    // devuelve todas, porque la contencion pide `fecha_aplicacion >` y
    // dos copias con la misma fecha no se cubren entre si.
    //
    // SE PRUEBA DUPLICANDO DE VERDAD una fila y mirando el texto, no la
    // consulta: lo que estaba mal era lo que el cliente leia.
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `DELETE FROM notificaciones WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'`,
        [tenantId]
      );
      const cola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(cola.length > 0, "hay alguien en la cola para duplicarle una dosis", cola.length);
      const victima = cola[0];
      const mascota = victima.mascotas[0];
      const antes = mascota.pendientes.length;
      const laFrase = mascota.pendientes[0].frase;

      // LA COPIA EXACTA, con las mismas columnas que la original: es lo
      // que hizo la importacion.
      const copia = await db.query<{ id: string }>(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, subtipo_desparasitacion, producto_desparasitacion, lote, producto_id,
            historico, origen_sistema, origen_dato, confianza, registrado_por)
         SELECT tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
                vacuna, subtipo_desparasitacion, producto_desparasitacion, lote, producto_id,
                historico, origen_sistema, origen_dato, confianza, $2
           FROM cuidados_preventivos WHERE id = $1
         RETURNING id`,
        [mascota.pendientes[0].cuidadoId, persona]
      );
      assert(copia.rowCount === 1, "la copia de la aplicacion se creo");

      // La vista SI devuelve las dos: el defecto de datos sigue ahi, y
      // esa asercion es la que prueba que el arreglo no lo tapa.
      const vigentes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes
          WHERE tenant_id = $1 AND paciente_id = $2 AND id IN ($3, $4)`,
        [tenantId, mascota.pacienteId, mascota.pendientes[0].cuidadoId, copia.rows[0].id]
      );
      assert(
        vigentes.rows[0].n === "2",
        "la vista sigue devolviendo las dos filas: esto NO arregla los datos",
        vigentes.rows[0].n
      );

      const despues = await colaDeResumenes(db, tenantId, { hoy: HOY });
      const m2 = despues
        .find((d) => d.propietarioId === victima.propietarioId)!
        .mascotas.find((x) => x.pacienteId === mascota.pacienteId)!;
      assert(
        m2.pendientes.length === antes,
        `la cola sigue teniendo ${antes} pendientes y no ${antes + 1}`,
        String(m2.pendientes.length)
      );
      assert(
        m2.pendientes.filter((x) => x.frase === laFrase).length === 1,
        "la frase repetida aparece una sola vez",
        String(m2.pendientes.filter((x) => x.frase === laFrase).length)
      );

      // Y EL TEXTO DEL CORREO, que es lo que Fiorela leyo.
      const firma = await firmaDeLaClinica(db, tenantId);
      const { contenido } = textoDelResumen(
        despues.find((d) => d.propietarioId === victima.propietarioId)!,
        firma
      );
      const veces = contenido.split(laFrase).length - 1;
      assert(veces === 1, "el texto del correo nombra la dosis una sola vez", String(veces));

      await db.query(`DELETE FROM cuidados_preventivos WHERE id = $1`, [copia.rows[0].id]);
    });

    // =================================================================
    console.log("\n18. El saludo dice «Hola Tatiana», no «Hola TATIANA»");
    // =================================================================
    //
    // Reporte de Fiorela del 14 de diciembre sobre el correo de Kobe:
    // «Hola TATIANA». Los nombres vienen de la migracion de Digital Vet
    // en mayusculas, y el saludo los pegaba tal cual.
    //
    // SE PRUEBA LA FUNCION Y EL TEXTO. La funcion sola no alcanza: lo
    // que estaba mal era el correo, y entre las dos cosas hay siete
    // lugares que antes cortaban el nombre por su cuenta.
    for (const [crudo, esperado] of [
      ["TATIANA BRENES BONILLA", "Tatiana"],
      ["MARIA JOSE CAPITAN VILLALOBOS", "Maria"],
      ["MARÍA JOSÉ CAPITAN", "María"],
      ["josé ramirez", "José"],
      ["PEÑA", "Peña"],
      ["ANA-MARIA SOLANO", "Ana-Maria"],
      ["  tatiana  ", "Tatiana"],
      ["", ""],
    ] as Array<[string, string]>) {
      assert(
        nombreDePila(crudo) === esperado,
        `«${crudo}» se saluda como «${esperado}»`,
        nombreDePila(crudo)
      );
    }
    assert(nombreDePila(null) === "", "un nombre que falta no inventa uno", nombreDePila(null));

    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `DELETE FROM notificaciones WHERE tenant_id = $1 AND tipo = 'resumen_preventivos'`,
        [tenantId]
      );
      const cola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(cola.length > 0, "hay alguien en la cola para mirarle el saludo", cola.length);
      const quien = cola[0];
      // SE PONE EL NOMBRE EN MAYUSCULAS, que es como esta en Medicavet.
      const antes = quien.cliente;
      await db.query(`UPDATE propietarios SET nombre = $2 WHERE id = $1`, [
        quien.propietarioId,
        "TATIANA BRENES BONILLA",
      ]);
      const deNuevo = await colaDeResumenes(db, tenantId, { hoy: HOY });
      const d = deNuevo.find((x) => x.propietarioId === quien.propietarioId)!;
      const firma = await firmaDeLaClinica(db, tenantId);
      const { contenido, datosCorreo } = textoDelResumen(d, firma);
      assert(
        datosCorreo.nombreCliente === "Tatiana",
        "el correo saluda «Tatiana»",
        datosCorreo.nombreCliente
      );
      assert(
        !contenido.includes("TATIANA"),
        "y en ninguna parte del texto queda el nombre en mayusculas"
      );
      await db.query(`UPDATE propietarios SET nombre = $2 WHERE id = $1`, [quien.propietarioId, antes]);
    });

    // ===============================================================
    console.log("\n=== LA HORA A LA QUE SALE LA TANDA ===");
    // ===============================================================
    //
    // Decisión de Miguel del 15/12: **10:00, de lunes a viernes**. Antes
    // eran las 09:05, y se cambió porque Fiorela entra a las 9:00 y no
    // alcanzaba a revisar «Lo que se enviaría» antes de que la tanda
    // saliera.
    //
    // SE FIJA ACÁ para que cambiarla sea una decisión y no un descuido:
    // es la hora a la que les llega el correo a los clientes de una
    // clínica real.
    assert(
      CUANDO_SALEN_LOS_AVISOS === "0 10 * * 1-5",
      "la tanda sale a las 10:00, de lunes a viernes",
      CUANDO_SALEN_LOS_AVISOS
    );
    // Y QUE SIGA DENTRO DE LA FRANJA PERMITIDA. Mover la hora fuera de
    // 08:00–20:00 es el defecto del 14/12 otra vez: todo se encola, el
    // reintento vuelve a caer fuera, y a los dos intentos las filas pasan
    // a `vencida` sin que nadie se entere.
    const [minuto, hora] = CUANDO_SALEN_LOS_AVISOS.split(" ");
    assert(
      Number(hora) >= 8 && Number(hora) < 20,
      "y dentro de la franja de 08:00 a 20:00, que es lo que el 14/12 nos costó un día",
      `${hora}:${minuto.padStart(2, "0")}`
    );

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
