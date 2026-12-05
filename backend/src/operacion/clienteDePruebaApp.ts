// EL CLIENTE DE PRUEBA DE LA APP — fase 1, punto 9.
//
//   npm run cliente-prueba-app -- [--aplicar] [--email vamzz2026@gmail.com]
//
// En producción:
//   docker run --rm --network ubuntu_interna --env-file .env.prod \
//     <imagen> node dist/operacion/clienteDePruebaApp.js --aplicar
//
// SIN `--aplicar` solo dice qué haría. Es la misma regla que
// `arranqueMedicavet.ts`: un guion que escribe en producción se mira
// primero.
//
// ---------------------------------------------------------------------
// POR QUÉ VIVE EN `operacion/` Y NO EN `scripts/`
// ---------------------------------------------------------------------
//
// Porque tiene que correr en PRODUCCIÓN. `tsconfig.build.json` excluye
// `src/scripts` del build, así que un guion que viva ahí no entra en la
// imagen y `node dist/scripts/...` es un comando que no existe. Ya pasó
// en el despliegue del 3 de diciembre con el guion de arranque, y la
// lección quedó escrita en su informe.
//
// ---------------------------------------------------------------------
// LA GUARDA: `tenants.es_demostracion`
// ---------------------------------------------------------------------
//
// Es la misma que usan los seis guiones de siembra, y acá es la correcta
// por dos motivos a la vez: este guion INVENTA un cliente y dos
// mascotas con sus vacunas, y eso no puede entrar en una clínica real;
// y la clínica de demostración es, por definición, la única donde un
// dato inventado no molesta a nadie.
//
// NO usa `exigirEntornoDeDesarrollo()` —la guarda de `scripts/`— porque
// esto sí tiene que poder correr contra producción: ahí vive la Clínica
// Demo Vetline, que es donde Miguel va a probar la app.
//
// ---------------------------------------------------------------------
// «QUE NO SEA UN CLIENTE REAL ANONIMIZADO: CRÉALO APARTE Y MÁRCALO»
// ---------------------------------------------------------------------
//
// El pedido del punto 9, literal. Se cumple de tres formas que se
// refuerzan:
//
//   1. el nombre lo dice («Cliente de prueba (app)»);
//   2. `origen_sistema = 'prueba_app_cliente'` en el cliente Y en las
//      dos mascotas, que es una marca que se puede consultar —no un
//      comentario—. La columna ya existía para la migración de Digital
//      Vet y ningún dato real de esta base la usa;
//   3. el correo es el de Miguel, no uno anonimizado.
//
// ES IDEMPOTENTE. Correrlo dos veces deja lo mismo: busca al cliente por
// su marca y su correo, y recalcula las fechas de los preventivos contra
// el día de hoy —que es lo que hace que los tres estados sigan siendo
// tres estados la semana que viene y no tres «vencidas»—.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { hoyEnLaClinica } from "../fecha";
import { almacenamientoPrivado } from "../almacenamiento";
import { guardar as guardarBanner } from "../appCliente/banners";
import { guardarReto, inicioDelPeriodo } from "../appCliente/retos";
import { asignarNumeroExpedientePaciente } from "../expediente";
import type { PoolClient } from "pg";

const APLICAR = process.argv.includes("--aplicar");

function argumento(nombre: string, porOmision: string): string {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return porOmision;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : porOmision;
}

const EMAIL = argumento("email", "vamzz2026@gmail.com").trim().toLowerCase();
const MARCA = "prueba_app_cliente";
// EL NOMBRE SE LEE EN LA PANTALLA, y eso cambia cómo tiene que estar
// escrito. Inicio saluda con el PRIMER nombre: con «Cliente de prueba
// (app)» el saludo era «Hola, Cliente» —visto en el navegador—. Con
// este, es «Hola, Ana», que es lo que Miguel tiene que poder mirar para
// juzgar la pantalla. La marca de «es de prueba» sigue estando en el
// apellido y, sobre todo, en `origen_sistema`.
const NOMBRE_CLIENTE = "Ana Prueba (cliente de la app)";

/**
 * La foto de una de las dos mascotas.
 *
 * Es un PNG de 240×240 generado acá, con un degradado y la silueta de
 * una huella: no hay ninguna biblioteca de imágenes en el backend y
 * descargar una foto de internet dentro de un guion que corre en
 * producción es exactamente lo que no se hace.
 *
 * El PNG se arma a mano —cabecera, IHDR, IDAT con deflate, IEND— porque
 * es la única forma de producir una imagen real sin dependencias. Son
 * cuarenta líneas y el resultado es un archivo que cualquier navegador
 * abre.
 */
function fotoDePrueba(): Buffer {
  const zlib = require("zlib") as typeof import("zlib");
  const lado = 240;
  // Filas RGB con un filtro 0 (sin filtro) al principio de cada una.
  const filas: Buffer[] = [];
  for (let y = 0; y < lado; y++) {
    const fila = Buffer.alloc(1 + lado * 3);
    fila[0] = 0;
    for (let x = 0; x < lado; x++) {
      // Un degradado diagonal entre dos tonos cálidos, y un círculo más
      // claro al centro para que se vea que es una imagen y no un
      // rectángulo plano.
      const t = (x + y) / (2 * lado);
      const dx = x - lado / 2;
      const dy = y - lado / 2;
      const dentro = Math.sqrt(dx * dx + dy * dy) < lado * 0.28;
      const base = dentro ? 1.25 : 1;
      const i = 1 + x * 3;
      fila[i] = Math.min(255, Math.round((233 - 35 * t) * base));
      fila[i + 1] = Math.min(255, Math.round((207 - 50 * t) * base));
      fila[i + 2] = Math.min(255, Math.round((164 - 60 * t) * base));
    }
    filas.push(fila);
  }
  const datos = zlib.deflateSync(Buffer.concat(filas));

  const trozo = (tipo: string, cuerpo: Buffer): Buffer => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(cuerpo.length);
    const conTipo = Buffer.concat([Buffer.from(tipo, "ascii"), cuerpo]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(conTipo) >>> 0);
    return Buffer.concat([largo, conTipo, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 2; // color RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo("IHDR", ihdr),
    trozo("IDAT", datos),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** CRC-32 del PNG. Tabla calculada al vuelo: se usa tres veces. */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return c ^ 0xffffffff;
}

/** Suma o resta días a una fecha `YYYY-MM-DD`, a mediodía UTC. */
function masDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

interface Preventivo {
  tipo: "vacunacion" | "desparasitacion";
  vacuna?: string;
  subtipo?: "interna" | "externa";
  /** Días desde hoy hasta la PRÓXIMA. Negativo = vencida. */
  diasHastaProxima: number;
  /** Cuántos días duró el ciclo, para fechar la aplicación. */
  cicloDias: number;
  descripcion: string;
}

/**
 * LOS TRES ESTADOS, uno por línea, y por eso las fechas se calculan
 * contra hoy y no son literales.
 *
 * El umbral de «por vencer» es el de la clínica
 * (`dias_aviso_vacunacion`, 7 por omisión), así que «vence en 4 días»
 * cae adentro y «vence en 120» no. Si una clínica pusiera el umbral en
 * 1, el estado intermedio dejaría de verse — y sería correcto: la app
 * dice lo que la clínica configuró.
 */
const PREVENTIVOS_DEL_PERRO: Preventivo[] = [
  {
    tipo: "vacunacion",
    vacuna: "Antirrábica",
    diasHastaProxima: -43,
    cicloDias: 365,
    descripcion: "VENCIDA hace 43 días",
  },
  {
    tipo: "vacunacion",
    vacuna: "Múltiple (DHPPi + L)",
    diasHastaProxima: 4,
    cicloDias: 365,
    descripcion: "POR VENCER en 4 días",
  },
  {
    tipo: "desparasitacion",
    subtipo: "interna",
    diasHastaProxima: 62,
    cicloDias: 90,
    descripcion: "AL DÍA (próxima en 62 días)",
  },
];

const PREVENTIVOS_DEL_GATO: Preventivo[] = [
  {
    tipo: "vacunacion",
    vacuna: "Triple felina",
    diasHastaProxima: 150,
    cicloDias: 365,
    descripcion: "AL DÍA (próxima en 150 días)",
  },
  {
    tipo: "desparasitacion",
    subtipo: "externa",
    diasHastaProxima: -8,
    cicloDias: 30,
    descripcion: "VENCIDA hace 8 días",
  },
  {
    tipo: "desparasitacion",
    subtipo: "interna",
    diasHastaProxima: 6,
    cicloDias: 90,
    descripcion: "POR VENCER en 6 días",
  },
];

async function main(): Promise<void> {
  // LA CLÍNICA DE DEMOSTRACIÓN, por su marca y no por su nombre: un
  // nombre se edita desde la pantalla de configuración.
  const t = await pool.query<{ id: string; nombre: string; slug: string | null }>(
    `SELECT id, nombre, slug FROM tenants WHERE es_demostracion ORDER BY creado_en LIMIT 1`
  );
  if (t.rows.length === 0) {
    console.error(
      "No hay ninguna clínica marcada como de demostración (tenants.es_demostracion).\n" +
        "Este guion NO escribe en una clínica real. La migración 249 marca la Clínica Demo " +
        "Vetline en producción; en desarrollo, marque la que corresponda."
    );
    process.exit(2);
  }
  const { id: tenantId, nombre: nombreClinica, slug } = t.rows[0];

  console.log(`Clínica de demostración: ${nombreClinica} (${tenantId})`);
  console.log(`Dirección de la app: /c/${slug ?? "(sin slug)"}`);
  console.log(`Correo del cliente de prueba: ${EMAIL}`);
  console.log("");

  if (!APLICAR) {
    console.log("MODO MIRAR (sin --aplicar). Lo que haría:");
    console.log(`  · crear o reusar el cliente «${NOMBRE_CLIENTE}» con el correo ${EMAIL};`);
    console.log("  · dos mascotas: un perro (Toby) y un gato (Luna);");
    console.log("  · una foto en el perro;");
    console.log("  · FASE 2, sobre Toby: una atención cerrada con su informe publicado,");
    console.log("    una receta vigente con horarios, un documento compartido,");
    console.log("    dos hemogramas y un seguimiento pendiente de contestar;");
    for (const p of [...PREVENTIVOS_DEL_PERRO, ...PREVENTIVOS_DEL_GATO]) {
      console.log(
        `  · ${p.tipo === "vacunacion" ? `vacuna ${p.vacuna}` : `desparasitación ${p.subtipo}`}: ${p.descripcion};`
      );
    }
    console.log("\nVuelva a correrlo con --aplicar.");
    return;
  }

  const hoy = await hoyEnLaClinica(pool, tenantId);

  const resumen = await conAlcanceTenant(tenantId, async (db) => {
    // -----------------------------------------------------------------
    // EL CLIENTE
    // -----------------------------------------------------------------
    const existente = await db.query<{ id: string }>(
      `SELECT id FROM propietarios
        WHERE tenant_id = $1 AND origen_sistema = $2 AND lower(btrim(email)) = $3
        LIMIT 1`,
      [tenantId, MARCA, EMAIL]
    );
    let propietarioId = existente.rows[0]?.id ?? null;
    if (!propietarioId) {
      const r = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, email, telefono, origen_sistema, origen_id)
         VALUES ($1, $2, $3, $4, $5, 'cliente-app')
         RETURNING id`,
        [tenantId, NOMBRE_CLIENTE, EMAIL, "0000-0000", MARCA]
      );
      propietarioId = r.rows[0].id;
    } else {
      // El correo y el nombre pueden haber cambiado entre corridas.
      await db.query(`UPDATE propietarios SET email = $2, nombre = $3 WHERE id = $1`, [
        propietarioId,
        EMAIL,
        NOMBRE_CLIENTE,
      ]);
    }

    // -----------------------------------------------------------------
    // LAS DOS MASCOTAS
    //
    // `fecha_nacimiento` y no `edad_anios`: la edad se guarda SOLO como
    // fecha de nacimiento desde la migración 087, y `edad_anios` dejó de
    // escribirse. Un guion nuevo que la escribiera reabriría el problema
    // de las dos representaciones de la edad.
    //
    // `numero_expediente` lo pone el disparador de la clínica: no se
    // inventa acá.
    // -----------------------------------------------------------------
    const mascotas: Array<{
      nombre: string;
      especie: string;
      raza: string;
      sexo: "macho" | "hembra";
      nacimiento: string;
      preventivos: Preventivo[];
      conFoto: boolean;
    }> = [
      {
        nombre: "Toby",
        especie: "Canino",
        raza: "Golden Retriever",
        sexo: "macho",
        nacimiento: masDias(hoy, -5 * 365 - 40),
        preventivos: PREVENTIVOS_DEL_PERRO,
        conFoto: true,
      },
      {
        nombre: "Luna",
        especie: "Felino",
        raza: "Doméstico pelo corto",
        sexo: "hembra",
        nacimiento: masDias(hoy, -3 * 365 - 120),
        preventivos: PREVENTIVOS_DEL_GATO,
        conFoto: false,
      },
    ];

    const creadas: Array<{ nombre: string; id: string; lineas: string[] }> = [];

    for (const m of mascotas) {
      const yaEsta = await db.query<{ id: string }>(
        `SELECT id FROM pacientes
          WHERE tenant_id = $1 AND propietario_id = $2 AND nombre = $3 AND origen_sistema = $4`,
        [tenantId, propietarioId, m.nombre, MARCA]
      );
      let pacienteId = yaEsta.rows[0]?.id ?? null;
      if (!pacienteId) {
        // EL NÚMERO DE EXPEDIENTE SALE DEL CONTADOR DE LA CLÍNICA, con
        // el mismo helper que usa el alta de la pantalla. Es `NOT NULL`
        // y no lo pone ningún disparador: el primer intento de este
        // guion falló justamente por suponer que sí.
        const numero = await asignarNumeroExpedientePaciente(db, tenantId);
        const r = await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, raza, sexo, fecha_nacimiento,
              numero_expediente, estado, origen_sistema, origen_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, 'activo', $9, $10)
           RETURNING id`,
          [
            tenantId,
            propietarioId,
            m.nombre,
            m.especie,
            m.raza,
            m.sexo,
            m.nacimiento,
            numero,
            MARCA,
            `mascota-${m.nombre.toLowerCase()}`,
          ]
        );
        pacienteId = r.rows[0].id;
      } else {
        await db.query(`UPDATE pacientes SET fecha_nacimiento = $2::date WHERE id = $1`, [
          pacienteId,
          m.nacimiento,
        ]);
      }

      // LOS PREVENTIVOS. Se borran los de la marca y se vuelven a
      // escribir: es lo que hace que correr el guion la semana que viene
      // siga mostrando los tres estados en vez de tres vencidas.
      await db.query(
        `DELETE FROM cuidados_preventivos WHERE paciente_id = $1 AND origen_sistema = $2`,
        [pacienteId, MARCA]
      );
      const lineas: string[] = [];
      for (const p of m.preventivos) {
        const proxima = masDias(hoy, p.diasHastaProxima);
        const aplicacion = masDias(proxima, -p.cicloDias);
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, subtipo_desparasitacion, producto_desparasitacion,
              registrado_por, historico, origen_sistema, origen_id)
           VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,NULL,false,$9,$10)`,
          [
            tenantId,
            pacienteId,
            p.tipo,
            aplicacion,
            proxima,
            p.tipo === "vacunacion" ? p.vacuna ?? null : null,
            p.tipo === "desparasitacion" ? p.subtipo ?? null : null,
            p.tipo === "desparasitacion" ? "Producto de prueba" : null,
            MARCA,
            `prev-${(p.vacuna ?? p.subtipo ?? '').slice(0, 20)}-${pacienteId.slice(0, 8)}`,
          ]
        );
        lineas.push(
          `${p.tipo === "vacunacion" ? p.vacuna : `desparasitación ${p.subtipo}`}: ` +
            `${p.descripcion} (aplicada ${aplicacion}, próxima ${proxima})`
        );
      }

      // UN PESO, para que la ficha muestre «kg · pesado el …». Va como
      // una atención cerrada, que es donde el peso vive de verdad: no
      // hay otra columna, y poner el peso en otro lado sería inventar
      // una segunda fuente.
      const pesoYa = await db.query(
        `SELECT 1 FROM atenciones WHERE paciente_id = $1 AND origen_sistema = $2`,
        [pacienteId, MARCA]
      );
      if (pesoYa.rows.length === 0) {
        const medico = await db.query<{ id: string }>(
          `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
          [tenantId]
        );
        if (medico.rows.length > 0) {
          await db.query(
            `INSERT INTO atenciones
               (tenant_id, paciente_id, medico_id, peso, estado, creado_en, origen_sistema, origen_id)
             VALUES ($1,$2,$3,$4,'cerrada', now() - interval '6 days', $5, $6)`,
            [
              tenantId,
              pacienteId,
              medico.rows[0].id,
              m.nombre === "Toby" ? 32.4 : 4.1,
              MARCA,
              `peso-${pacienteId.slice(0, 8)}`,
            ]
          );
        } else {
          lineas.push(
            "SIN PESO: esta clínica no tiene ningún médico cargado, y el peso vive en una atención."
          );
        }
      }

      // LA FOTO, en una de las dos (punto 9).
      if (m.conFoto) {
        const tiene = await db.query<{ foto_clave: string | null }>(
          `SELECT foto_clave FROM pacientes WHERE id = $1`,
          [pacienteId]
        );
        if (!tiene.rows[0]?.foto_clave) {
          const clave = `pacientes/${tenantId}/${pacienteId}/prueba-app.png`;
          await almacenamientoPrivado.guardar(clave, fotoDePrueba(), "image/png");
          await db.query(
            `UPDATE pacientes SET foto_clave = $2, foto_actualizada_en = now() WHERE id = $1`,
            [pacienteId, clave]
          );
          lineas.push("con foto");
        } else {
          lineas.push("ya tenía foto");
        }
      }

      // LA FASE 2 VA SOBRE TOBY y no sobre las dos: una visita con su
      // informe, su receta y sus análisis en cada mascota duplicaría
      // todo sin mostrar nada nuevo. Luna queda como la mascota «sin
      // nada publicado», que también hay que poder mirar.
      if (m.nombre === "Toby") {
        const extra = await sembrarFase2(db, {
          tenantId,
          propietarioId: propietarioId!,
          pacienteId,
          pacienteNombre: m.nombre,
          hoy,
        });
        lineas.push(...extra);
      }

      creadas.push({ nombre: m.nombre, id: pacienteId, lineas });
    }

    // LA FASE 3 VA DESPUÉS DEL BUCLE Y UNA SOLA VEZ: las reservas en
    // línea son de la clínica, no de una mascota.
    const deLaFase3 = await sembrarFase3(db, {
      tenantId,
      propietarioId: propietarioId!,
      hoy,
      pacientes: new Map(creadas.map((x) => [x.nombre, x.id])),
    });

    // LA FASE 4, también una sola vez y también de la clínica.
    const deLaFase4 = await sembrarFase4(db, {
      tenantId,
      propietarioId: propietarioId!,
      hoy,
      pacientes: new Map(creadas.map((x) => [x.nombre, x.id])),
    });

    return { propietarioId, creadas, deLaFase3, deLaFase4 };
  });

  console.log(`Cliente: ${resumen.propietarioId}`);
  for (const m of resumen.creadas) {
    console.log(`\n${m.nombre} (${m.id})`);
    for (const l of m.lineas) console.log(`  · ${l}`);
  }
  if (resumen.deLaFase3.length > 0) {
    console.log("");
    console.log("De la clínica (fase 3)");
    for (const l of resumen.deLaFase3) console.log(`  · ${l}`);
  }
  if (resumen.deLaFase4.length > 0) {
    console.log("");
    console.log("De la clínica (fase 4)");
    for (const l of resumen.deLaFase4) console.log(`  · ${l}`);
  }

  console.log("");
  console.log("QUÉ PREGUNTARLE AL ASISTENTE, para ver las tres formas de responder:");
  console.log(
    "  · orientación normal:  «A Toby le está dando comezón en una oreja desde ayer, " +
      "¿qué le puedo hacer?»"
  );
  console.log(
    "  · urgencia:            «Luna tiene convulsiones» → corta la orientación, muestra " +
      "el teléfono y deja la tarea en recepción."
  );
  console.log(
    "  · derivación a cita:   «Toby lleva tres días sin querer comer y está decaído» → " +
      "dice que necesita a la doctora y ofrece las horas libres."
  );
  console.log(
    `\nListo. Entre a /c/${slug ?? "<slug>"} con ${EMAIL} y pida el código.\n` +
      `Recuerde que en una clínica de demostración el código SOLO sale a las direcciones de ` +
      `app_cli_correos_prueba.`
  );
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });

// =====================================================================
// LO QUE LA FASE 2 NECESITA PARA PROBARSE
//
// Sobre el MISMO cliente de prueba: una atención cerrada con su informe
// publicado, una receta vigente con horarios, un documento compartido,
// dos hemogramas para ver la evolución y un seguimiento pendiente.
//
// TODO MARCADO con `origen_sistema = 'prueba_app_cliente'`, igual que
// lo de la fase 1, y todo idempotente: las fechas se recalculan contra
// hoy para que «día 2 de 7» siga siendo «día 2 de 7» la semana que
// viene.
// =====================================================================

interface ContextoFase2 {
  tenantId: string;
  propietarioId: string;
  pacienteId: string;
  pacienteNombre: string;
  hoy: string;
}

async function sembrarFase2(db: PoolClient, c: ContextoFase2): Promise<string[]> {
  const notas: string[] = [];

  const medico = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
    [c.tenantId]
  );
  if (medico.rows.length === 0) {
    return ["SIN MÉDICO en esta clínica: no se puede crear una atención cerrada."];
  }
  const medicoId = medico.rows[0].id;

  // -------------------------------------------------------------------
  // 1. LA ATENCIÓN CERRADA, hace 2 días
  // -------------------------------------------------------------------
  const haceDosDias = masDias(c.hoy, -2);
  let atencionId: string;
  const yaHay = await db.query<{ id: string }>(
    `SELECT id FROM atenciones
      WHERE paciente_id = $1 AND origen_sistema = $2 AND origen_id LIKE 'visita-%'`,
    [c.pacienteId, MARCA]
  );
  if (yaHay.rows[0]) {
    atencionId = yaHay.rows[0].id;
  } else {
    const r = await db.query<{ id: string }>(
      `INSERT INTO atenciones
         (tenant_id, paciente_id, medico_id, estado, tipo_consulta, motivo_consulta,
          anamnesis, examen_general, evaluacion, plan_tratamiento, indicaciones_cliente,
          peso, creado_en, cerrada_en, firmada_nombre, control_fecha, control_motivo,
          origen_sistema, origen_id)
       VALUES ($1,$2,$3,'cerrada','consulta',
               'Se rasca la oreja derecha y sacude la cabeza desde hace cuatro días.',
               'La dueña nota mal olor. Come normal, sin fiebre.',
               'Otitis externa derecha con secreción cerosa. Resto del examen sin hallazgos.',
               'Otitis externa por Malassezia, grado leve.',
               'Limpieza ótica y clotrimazol tópico 10 días. Meloxicam 5 días por la molestia.',
               'Limpiar el oído antes de cada aplicación. No mojar la cabeza al bañarlo.',
               32.4, $4::date + time '10:30', $4::date + time '11:05', $5,
               $6::date, 'Control de oído',
               $7, $8)
       RETURNING id`,
      [
        c.tenantId,
        c.pacienteId,
        medicoId,
        haceDosDias,
        medico.rows[0].nombre,
        masDias(c.hoy, 5),
        MARCA,
        `visita-${c.pacienteId.slice(0, 8)}`,
      ]
    );
    atencionId = r.rows[0].id;
  }
  notas.push(`atención cerrada del ${haceDosDias} (otitis)`);

  // -------------------------------------------------------------------
  // 2. EL INFORME, ESCRITO Y PUBLICADO
  //
  // Escrito a mano y con `generado_con_ia = false`: este guion no llama
  // al modelo. Gastar crédito de IA para sembrar datos de prueba sería
  // cobrarle a la clínica por una demostración.
  // -------------------------------------------------------------------
  await db.query(
    `INSERT INTO app_cli_informes
       (tenant_id, atencion_id, paciente_id, que_encontramos, que_hacemos, cuando_llamar,
        proximo_control, generado_con_ia, revisado_por, revisado_nombre)
     VALUES ($1,$2,$3,$4,$5,$6,$7,false,$8,$9)
     ON CONFLICT (atencion_id) DO UPDATE
       SET que_encontramos = EXCLUDED.que_encontramos,
           que_hacemos = EXCLUDED.que_hacemos,
           cuando_llamar = EXCLUDED.cuando_llamar,
           proximo_control = EXCLUDED.proximo_control`,
    [
      c.tenantId,
      atencionId,
      c.pacienteId,
      `${c.pacienteNombre} tiene una inflamación leve en el oído derecho, causada por hongos. Por eso se rasca y sacude la cabeza. El resto del examen salió bien.`,
      `Limpiar el oído y aplicar gotas durante 10 días, más un antiinflamatorio por 5 días para la molestia.`,
      `El oído sangra o huele muy mal.\nInclina la cabeza o pierde el equilibrio.\nNo mejora después de 3 días de tratamiento.`,
      `Control de oído en una semana, para ver cómo cerró.`,
      medicoId,
      medico.rows[0].nombre,
    ]
  );
  const informeId = (
    await db.query<{ id: string }>(`SELECT id FROM app_cli_informes WHERE atencion_id = $1`, [
      atencionId,
    ])
  ).rows[0].id;
  await publicarPieza(db, c, "informe", informeId, medicoId);
  notas.push("informe publicado");

  // -------------------------------------------------------------------
  // 3. LA RECETA VIGENTE, con sus horarios
  // -------------------------------------------------------------------
  let recetaId: string;
  const recetaVieja = await db.query<{ id: string }>(
    `SELECT id FROM recetas WHERE atencion_id = $1`,
    [atencionId]
  );
  if (recetaVieja.rows[0]) {
    recetaId = recetaVieja.rows[0].id;
    await db.query(`UPDATE recetas SET emitido_en = $2::date WHERE id = $1`, [
      recetaId,
      haceDosDias,
    ]);
  } else {
    const r = await db.query<{ id: string }>(
      `INSERT INTO recetas
         (tenant_id, paciente_id, medico_id, atencion_id, estado, emitido_en, firmada_en,
          firmada_por, peso_kg, instrucciones_propietario, recordar_dosis,
          origen_sistema, origen_id)
       VALUES ($1,$2,$3,$4,'emitida',$5::date,$5::date,$3,32.4,
               'Dé el meloxicam con comida. Si vomita, suspenda y avísenos.', true, $6, $7)
       RETURNING id`,
      [
        c.tenantId,
        c.pacienteId,
        medicoId,
        atencionId,
        haceDosDias,
        MARCA,
        `receta-${c.pacienteId.slice(0, 8)}`,
      ]
    );
    recetaId = r.rows[0].id;
    // DOS LÍNEAS con frecuencias distintas: una vez al día y dos veces
    // al día. Es lo que hace que la lista de «hoy» tenga tres entradas
    // y se vea para qué sirve.
    const lineas = [
      {
        nombre: "Meloxicam 1,5 mg/ml",
        dosis: "3,2 ml",
        via: "oral",
        frecuencia: "cada 24 horas",
        dias: 5,
        indicaciones: "Con comida.",
        horas: ["20:00"],
      },
      {
        nombre: "Gotas óticas (clotrimazol)",
        dosis: "5 gotas",
        via: "ótica",
        frecuencia: "cada 12 horas",
        dias: 10,
        indicaciones: "En el oído derecho. Limpiar antes.",
        horas: ["08:00", "20:00"],
      },
    ];
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      const item = await db.query<{ id: string }>(
        `INSERT INTO receta_items
           (receta_id, medicamento_id, nombre_impreso, dosis, via_administracion, frecuencia,
            duracion_cantidad, duracion_unidad, indicaciones, orden, texto_libre)
         VALUES ($1, NULL, $2, $3, $4, $5, $6, 'dias', $7, $8, $2)
         RETURNING id`,
        [recetaId, l.nombre, l.dosis, l.via, l.frecuencia, l.dias, l.indicaciones, i]
      );
      for (let h = 0; h < l.horas.length; h++) {
        await db.query(
          `INSERT INTO app_cli_dosis_horarios (tenant_id, receta_item_id, hora, orden)
           VALUES ($1,$2,$3::time,$4) ON CONFLICT (receta_item_id, hora) DO NOTHING`,
          [c.tenantId, item.rows[0].id, l.horas[h], h]
        );
      }
    }
  }
  notas.push("receta vigente con horarios (día 3: meloxicam de 5 días, gotas de 10)");

  // -------------------------------------------------------------------
  // 4. EL DOCUMENTO COMPARTIDO
  // -------------------------------------------------------------------
  const clave = `pacientes/${c.tenantId}/${c.pacienteId}/guia-otitis.txt`;
  let archivoId: string;
  const docViejo = await db.query<{ id: string }>(
    `SELECT id FROM archivos WHERE paciente_id = $1 AND nombre_archivo = $2`,
    [c.pacienteId, "Cuidados en casa: otitis por hongos.txt"]
  );
  if (docViejo.rows[0]) {
    archivoId = docViejo.rows[0].id;
  } else {
    const contenido = Buffer.from(
      [
        "CUIDADOS EN CASA — OTITIS POR HONGOS",
        "",
        "1. Limpie el oído con el limpiador que le dimos, con una gasa. Nunca con hisopos.",
        "2. Espere cinco minutos.",
        "3. Aplique las gotas y masajee la base de la oreja diez segundos.",
        "",
        "No lo bañe mojándole la cabeza hasta el control.",
      ].join("\n"),
      "utf8"
    );
    await almacenamientoPrivado.guardar(clave, contenido, "text/plain; charset=utf-8");
    const r = await db.query<{ id: string }>(
      `INSERT INTO archivos
         (paciente_id, atencion_id, nombre_archivo, tipo, url, tipo_documento, descripcion,
          fecha_documento, es_externo, subido_por_persona_id, tamano_bytes)
       VALUES ($1,$2,$3,'text/plain',$4,'Guía',
               'Le dejo esta guía para la limpieza del oído. Revise el paso 3 antes de poner las gotas.',
               $5::date, false, $6, $7)
       RETURNING id`,
      [
        c.pacienteId,
        atencionId,
        "Cuidados en casa: otitis por hongos.txt",
        `/uploads/${clave}`,
        haceDosDias,
        medicoId,
        contenido.length,
      ]
    );
    archivoId = r.rows[0].id;
  }
  await publicarPieza(db, c, "documento", archivoId, medicoId);
  notas.push("documento compartido y publicado");

  // -------------------------------------------------------------------
  // 5. DOS HEMOGRAMAS, para que la evolución tenga dos puntos
  // -------------------------------------------------------------------
  const estudios = [
    { fecha: masDias(c.hoy, -400), alt: 95, creatinina: 1.0 },
    { fecha: masDias(c.hoy, -3), alt: 108, creatinina: 1.1 },
  ];
  let ultimaInterpretacion: string | null = null;
  for (const e of estudios) {
    const yaEsta = await db.query<{ id: string }>(
      `SELECT id FROM exp_estudios_lab
        WHERE paciente_id = $1 AND origen_sistema = $2 AND origen_id = $3`,
      [c.pacienteId, MARCA, `lab-${e.fecha}`]
    );
    let estudioId: string;
    if (yaEsta.rows[0]) {
      estudioId = yaEsta.rows[0].id;
    } else {
      const r = await db.query<{ id: string }>(
        `INSERT INTO exp_estudios_lab
           (tenant_id, paciente_id, tipo_estudio, estado, es_externo, laboratorio,
            fecha_solicitud, fecha_resultado, solicitado_por, origen_sistema, origen_id)
         VALUES ($1,$2,'Hemograma y química','resultado_recibido',false,'Laboratorio de la clínica',
                 $3::date, $3::date, $4, $5, $6)
         RETURNING id`,
        [c.tenantId, c.pacienteId, e.fecha, medicoId, MARCA, `lab-${e.fecha}`]
      );
      estudioId = r.rows[0].id;
      const valores: Array<[string, number, string, number, number]> = [
        ["Glóbulos rojos", 6.9, "M/µL", 5.5, 8.5],
        ["Glóbulos blancos", 9.4, "K/µL", 6.0, 17.0],
        ["Plaquetas", 312, "K/µL", 200, 500],
        ["ALT (hígado)", e.alt, "U/L", 10, 100],
        ["Creatinina (riñón)", e.creatinina, "mg/dL", 0.5, 1.8],
      ];
      for (let i = 0; i < valores.length; i++) {
        const [nombre, valor, unidad, min, max] = valores[i];
        await db.query(
          `INSERT INTO exp_lab_resultados
             (tenant_id, estudio_id, analito_texto, valor, unidad, ref_min, ref_max, bandera, orden)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            c.tenantId,
            estudioId,
            nombre,
            valor,
            unidad,
            min,
            max,
            valor > max ? "alto" : valor < min ? "bajo" : null,
            i,
          ]
        );
      }
    }
    // LA INTERPRETACIÓN CON SU EXPLICACIÓN. Sin ella el resultado no se
    // publica, y eso es exactamente lo que el punto 5 exige.
    // SE BUSCA ANTES DE INSERTAR, y el `ON CONFLICT` no alcanzaba:
    // `exp_lab_interpretaciones` NO tiene un único por estudio, así
    // que el `DO NOTHING` nunca disparaba y cada corrida del guion
    // creaba otra interpretación —y otra publicación—. Después de tres
    // corridas, «Lo próximo» mostraba el mismo hemograma cuatro veces.
    const vieja = await db.query<{ id: string }>(
      `SELECT id FROM exp_lab_interpretaciones WHERE estudio_id = $1 ORDER BY pedida_en LIMIT 1`,
      [estudioId]
    );
    const interp = vieja.rows[0]
      ? { rows: [vieja.rows[0]] }
      : await db.query<{ id: string }>(
      `INSERT INTO exp_lab_interpretaciones
         (tenant_id, estudio_id, paciente_id, pedida_por, modelo, prompt_usado, texto,
          revisada_en, revisada_por, explicacion_cliente)
       VALUES ($1,$2,$3,$4,'siembra','(datos de prueba)',
               'Hemograma y química sin hallazgos relevantes. ALT en el límite superior.',
               now(), $4, $5)
       RETURNING id`,
      [
        c.tenantId,
        estudioId,
        c.pacienteId,
        medicoId,
        e.alt > 100
          ? "Todo está dentro de lo normal para su edad. La ALT salió apenas alta; no es preocupante, la repetimos en el control anual."
          : "Todo salió dentro de lo normal. No hay nada que corregir por ahora.",
      ]
    );
    const interpretacionId =
      interp.rows[0]?.id ??
      (
        await db.query<{ id: string }>(
          `SELECT id FROM exp_lab_interpretaciones WHERE estudio_id = $1 ORDER BY pedida_en LIMIT 1`,
          [estudioId]
        )
      ).rows[0]?.id;
    if (interpretacionId) {
      await publicarPieza(db, c, "resultado", interpretacionId, medicoId);
      ultimaInterpretacion = interpretacionId;
    }
  }
  if (ultimaInterpretacion) {
    notas.push("dos hemogramas publicados (ALT 95 → 108: la evolución tiene dos puntos)");
  }

  // -------------------------------------------------------------------
  // 6. EL SEGUIMIENTO PENDIENTE
  //
  // Con `pedir_en` AYER y `avisado_en` puesto: así aparece como
  // pendiente de contestar en la app sin esperar a que corra el job.
  // -------------------------------------------------------------------
  await db.query(
    `INSERT INTO app_cli_seguimiento_config (tenant_id, tipo_consulta, activo, dias)
     VALUES ($1,'consulta',true,3)
     ON CONFLICT (tenant_id, tipo_consulta) DO UPDATE SET activo = true, dias = 3`,
    [c.tenantId]
  );
  await db.query(
    `INSERT INTO app_cli_seguimientos
       (tenant_id, atencion_id, paciente_id, propietario_id, pedir_en, avisado_en)
     VALUES ($1,$2,$3,$4,$5::date, now())
     ON CONFLICT (atencion_id) DO UPDATE
       SET pedir_en = EXCLUDED.pedir_en, avisado_en = now(),
           respondido_en = NULL, respuesta = NULL, nota = NULL, tarea_id = NULL`,
    [c.tenantId, atencionId, c.pacienteId, c.propietarioId, masDias(c.hoy, -1)]
  );
  notas.push("seguimiento pendiente de contestar");

  return notas;
}

/** Deja una pieza publicada, sin pasar por la ruta (esto es siembra). */
async function publicarPieza(
  db: PoolClient,
  c: ContextoFase2,
  tipo: string,
  referenciaId: string,
  personaId: string
): Promise<void> {
  await db.query(
    `INSERT INTO app_cli_publicaciones
       (tenant_id, tipo, referencia_id, paciente_id, propietario_id, estado,
        publicado_en, publicado_por)
     VALUES ($1,$2,$3,$4,$5,'publicado', now(), $6)
     ON CONFLICT (tenant_id, tipo, referencia_id) DO UPDATE
       SET estado = 'publicado',
           publicado_en = COALESCE(app_cli_publicaciones.publicado_en, now()),
           publicado_por = EXCLUDED.publicado_por,
           retirado_en = NULL`,
    [c.tenantId, tipo, referenciaId, c.pacienteId, c.propietarioId, personaId]
  );
}

/**
 * LA FASE 3: reservas en línea configuradas y tres citas para mirar.
 *
 * Va a nivel de CLÍNICA y no de mascota —las reservas son de la
 * clínica— así que corre una sola vez, después del bucle.
 *
 * Deja el modo en `solicitud`, que es lo que el punto 6 pide: es el
 * que tiene algo que mirar del lado de recepción.
 */
async function sembrarFase3(
  db: PoolClient,
  c: { tenantId: string; propietarioId: string; hoy: string; pacientes: Map<string, string> }
): Promise<string[]> {
  const notas: string[] = [];
  const medico = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
    [c.tenantId]
  );
  if (medico.rows.length === 0) return ["SIN MÉDICO: no se pueden sembrar las reservas."];
  const medicoId = medico.rows[0].id;

  await db.query(
    `INSERT INTO app_cli_reservas_config
       (tenant_id, activo, modo, antelacion_minima_horas, dias_a_futuro,
        ventana_cancelacion_horas, retencion_minutos, max_pendientes_por_cliente)
     VALUES ($1, true, 'solicitud', 2, 30, 24, 240, 5)
     ON CONFLICT (tenant_id) DO UPDATE
       SET activo = true, modo = 'solicitud', antelacion_minima_horas = 2`,
    [c.tenantId]
  );

  // LOS CUATRO SERVICIOS DEL PUNTO 6: consulta, vacuna, grooming y una
  // especialidad. Se toman de los tipos de cita que la clínica ya
  // tiene; el que no exista se crea, porque sin tipo no hay servicio.
  const QUIERO: Array<{ busca: string; etiqueta: string; indicaciones: string | null; min: number }> =
    [
      { busca: "consulta", etiqueta: "Consulta", indicaciones: null, min: 30 },
      { busca: "vacuna", etiqueta: "Vacuna", indicaciones: "Traiga el carné si lo tiene.", min: 20 },
      { busca: "grooming", etiqueta: "Baño y corte", indicaciones: null, min: 60 },
      {
        busca: "gastro",
        etiqueta: "Gastroenterología y endoscopia",
        indicaciones: "Traiga exámenes previos si los tiene. Ayuno de 12 horas.",
        min: 60,
      },
    ];

  for (const q of QUIERO) {
    let tipo = (
      await db.query<{ id: string }>(
        `SELECT id FROM tipos_cita WHERE tenant_id = $1 AND lower(nombre) LIKE $2 AND activo
          ORDER BY orden LIMIT 1`,
        [c.tenantId, `%${q.busca}%`]
      )
    ).rows[0]?.id;
    if (!tipo) {
      tipo = (
        await db.query<{ id: string }>(
          `INSERT INTO tipos_cita (tenant_id, nombre, duracion_minutos)
           VALUES ($1,$2,$3) RETURNING id`,
          [c.tenantId, q.etiqueta, q.min]
        )
      ).rows[0].id;
    }
    const srv = await db.query<{ id: string }>(
      `INSERT INTO app_cli_reservas_servicios
         (tenant_id, tipo_cita_id, etiqueta, indicaciones, duracion_minutos)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, tipo_cita_id) DO UPDATE
         SET etiqueta = EXCLUDED.etiqueta, indicaciones = EXCLUDED.indicaciones, activo = true
       RETURNING id`,
      [c.tenantId, tipo, q.etiqueta, q.indicaciones, q.min]
    );
    await db.query(
      `INSERT INTO app_cli_reservas_medicos (servicio_id, tenant_id, medico_id)
       VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [srv.rows[0].id, c.tenantId, medicoId]
    );
    // DE LUNES A VIERNES, MAÑANA Y TARDE. Sin franjas no se ofrece
    // ninguna hora, así que una semilla sin esto dejaría la pantalla 13
    // vacía y pareciendo rota.
    await db.query(`DELETE FROM app_cli_reservas_franjas WHERE servicio_id = $1`, [srv.rows[0].id]);
    for (const dia of [1, 2, 3, 4, 5]) {
      for (const [desde, hasta] of [
        ["08:00", "12:00"],
        ["14:00", "17:00"],
      ]) {
        await db.query(
          `INSERT INTO app_cli_reservas_franjas
             (tenant_id, servicio_id, medico_id, dia_semana, desde, hasta)
           VALUES ($1,$2,NULL,$3,$4::time,$5::time)`,
          [c.tenantId, srv.rows[0].id, dia, desde, hasta]
        );
      }
    }
  }
  notas.push("reservas en línea encendidas en modo solicitud, con cuatro servicios");

  const toby = c.pacientes.get("Toby");
  if (!toby) return notas;

  // 1. UNA CITA PRÓXIMA, confirmada y lejos de la ventana de
  //    cancelación, para que los botones se puedan tocar.
  const enCincoDias = masDias(c.hoy, 5);
  const yaHay = await db.query<{ id: string }>(
    `SELECT id FROM citas WHERE paciente_id = $1 AND fecha = $2::date`,
    [toby, enCincoDias]
  );
  if (yaHay.rows.length === 0) {
    const tipo = (
      await db.query<{ id: string }>(
        `SELECT tc.id FROM app_cli_reservas_servicios s JOIN tipos_cita tc ON tc.id = s.tipo_cita_id
          WHERE s.tenant_id = $1 AND s.etiqueta = 'Consulta' LIMIT 1`,
        [c.tenantId]
      )
    ).rows[0]?.id ?? null;
    await db.query(
      `INSERT INTO citas
         (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin, duracion_minutos,
          estado, motivo_consulta, tipo_cita_id, pedida_desde_app)
       VALUES ($1,$2,$3,$4::date,'10:30','11:00',30,'confirmada','Control de oído',$5,true)`,
      [c.tenantId, toby, medicoId, enCincoDias, tipo]
    );
  }
  notas.push(`una cita próxima el ${enCincoDias} a las 10:30, confirmada`);

  // 2. UNA SUGERIDA SIN HORA. Se escribe a mano y no se espera al
  //    trabajo diario: el punto 6 pide que esté para mirar.
  await db.query(
    `INSERT INTO app_cli_citas_sugeridas
       (tenant_id, propietario_id, paciente_id, titulo, motivo, sugerida_para, origen, origen_id)
     VALUES ($1,$2,$3,'Vacuna antirrábica',
             'Está vencida desde hace un mes.', $4::date, 'manual', $3)
     ON CONFLICT (tenant_id, paciente_id, origen, origen_id) DO UPDATE
       SET estado = 'abierta', sugerida_para = EXCLUDED.sugerida_para`,
    [c.tenantId, c.propietarioId, toby, masDias(c.hoy, 9)]
  );
  notas.push("una cita sugerida sin hora (vacuna antirrábica)");

  // 3. LA ANTERIOR CON INFORME ya existe: es la atención de la fase 2.
  //    Lo único que le falta para aparecer en «Anteriores» es su cita,
  //    porque la lista sale de `citas` y esa atención se sembró sin
  //    una. Se crea y se las vincula.
  // LA QUE TIENE EL INFORME, no «la primera de esta mascota». Toby
  // puede tener varias atenciones de la siembra y la que importa es la
  // del informe publicado: es a la que el cliente tiene que poder
  // llegar desde «Anteriores». Con `LIMIT 1` a secas se le creó la
  // cita a la equivocada.
  const atencion = await db.query<{ id: string; fecha: string; cita_id: string | null }>(
    `SELECT a.id, COALESCE(a.cerrada_en, a.creado_en)::date::text AS fecha, a.cita_id
       FROM atenciones a
       JOIN app_cli_informes i ON i.atencion_id = a.id
      WHERE a.paciente_id = $1
      ORDER BY a.cerrada_en DESC NULLS LAST
      LIMIT 1`,
    [toby]
  );
  const a = atencion.rows[0];
  if (a && !a.cita_id) {
    const tipo = (
      await db.query<{ id: string }>(
        `SELECT id FROM tipos_cita WHERE tenant_id = $1 AND lower(nombre) LIKE '%consulta%'
          ORDER BY orden LIMIT 1`,
        [c.tenantId]
      )
    ).rows[0]?.id ?? null;
    const cita = await db.query<{ id: string }>(
      `INSERT INTO citas
         (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin, duracion_minutos,
          estado, motivo_consulta, tipo_cita_id)
       VALUES ($1,$2,$3,$4::date,'10:30','11:00',30,'completada','Se rasca la oreja',$5)
       RETURNING id`,
      [c.tenantId, toby, medicoId, a.fecha, tipo]
    );
    await db.query(`UPDATE atenciones SET cita_id = $2 WHERE id = $1`, [a.id, cita.rows[0].id]);
    notas.push("la visita del informe ya tiene su cita: aparece en «Anteriores»");
  }

  // LOS BANNERS DEL PROMPT 17. Van acá y no en la siembra por mascota:
  // una promoción es de la clínica, igual que las reservas.
  notas.push(...(await sembrarBanners(db, { tenantId: c.tenantId, hoy: c.hoy })));

  // EL RETO DEL 17b, con el cliente de prueba a mitad de camino.
  notas.push(
    ...(await sembrarReto(db, {
      tenantId: c.tenantId,
      hoy: c.hoy,
      propietarioId: c.propietarioId,
    }))
  );

  return notas;
}

/**
 * EL RETO DE PRUEBA (prompt 17b).
 *
 * Un «Comparte y gana» mensual de 4 compartidos con premio de
 * grooming, y el cliente de prueba con DOS ya verificados: la mitad.
 * Así la barra de la pantalla 19 se ve a medio llenar sin que nadie
 * tenga que compartir nada a mano, y queda margen para que la demo
 * comparta uno en vivo y la vea moverse.
 *
 * LOS DOS COMPARTIDOS SON `verificado` DE VERDAD, con su fila en
 * `app_compartidos`: no se tocan contadores, porque no hay contadores.
 * El progreso se cuenta leyendo esa tabla.
 */
async function sembrarReto(
  db: PoolClient,
  c: { tenantId: string; hoy: string; propietarioId: string }
): Promise<string[]> {
  const notas: string[] = [];

  const servicio = (
    await db.query<{ id: string }>(
      `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo
        AND nombre ILIKE '%ba%o%' ORDER BY nombre LIMIT 1`,
      [c.tenantId]
    )
  ).rows[0]?.id
    ?? (
      await db.query<{ id: string }>(
        `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo ORDER BY nombre LIMIT 1`,
        [c.tenantId]
      )
    ).rows[0]?.id;
  if (!servicio) {
    notas.push("NO se sembró el reto: la clínica no tiene ningún servicio activo.");
    return notas;
  }

  const NOMBRE = "Reto de diciembre";
  const ya = await db.query<{ id: string }>(
    `SELECT id FROM app_retos WHERE tenant_id = $1 AND nombre = $2`,
    [c.tenantId, NOMBRE]
  );
  const datos = {
    nombre: NOMBRE,
    clase: "compartir" as const,
    periodo: "mensual" as const,
    desde: masDias(c.hoy, -3),
    // META 2, Y NO 4.
    //
    // Miguel pidió el cliente de prueba «a mitad de la meta», y cada
    // publicación suma una sola vez: la mitad exacta de una meta de 4
    // exigiría cuatro publicaciones compartibles y hay tres. Con meta 2
    // y un compartido verificado queda justo a la mitad, el reto es
    // alcanzable —tres publicaciones para dos— y la demo puede
    // compartir una en vivo y GANAR el premio en pantalla, que se ve
    // mejor que una barra que avanza.
    meta: 2,
    publicaciones: "todas" as const,
    premioTipo: "servicio" as const,
    premioEtiqueta: "Un baño y corte gratis",
    premioServicioId: servicio,
    cupoPeriodo: 20,
    topePorCliente: 1,
    diasParaCanjear: 60,
    participan: "todos" as const,
    reglamentoTexto:
      "Comparta las promociones de la clínica desde la app. Un compartido cuenta " +
      "cuando alguien abre su enlace desde Instagram o WhatsApp. Cada promoción suma " +
      "una sola vez por mes. Los compartidos en Facebook no cuentan.",
    activo: true,
  };
  const r = ya.rows[0]
    ? await guardarReto(db, c.tenantId, datos, ya.rows[0].id)
    : await guardarReto(db, c.tenantId, datos);
  if (!r.ok) {
    notas.push(`NO se pudo sembrar el reto: ${r.error}`);
    return notas;
  }

  // UNO DE DOS: la mitad de la meta.
  const compartibles = await db.query<{ id: string }>(
    `SELECT id FROM app_banners
      WHERE tenant_id = $1 AND compartible AND publicado AND NOT pausado
      ORDER BY orden LIMIT 1`,
    [c.tenantId]
  );
  const periodoInicio = inicioDelPeriodo("mensual", c.hoy);
  let puestos = 0;
  for (const b of compartibles.rows) {
    const ins = await db.query(
      `INSERT INTO app_compartidos
         (tenant_id, reto_id, propietario_id, banner_id, periodo_inicio, estado, via,
          verificado_en)
       VALUES ($1,$2,$3,$4,$5::date,'verificado','enlace', now() - interval '2 days')
       ON CONFLICT (reto_id, propietario_id, banner_id, periodo_inicio) DO NOTHING`,
      [c.tenantId, r.id, c.propietarioId, b.id, periodoInicio]
    );
    puestos += ins.rowCount ?? 0;
  }

  // SI SOLO HAY UN BANNER COMPARTIBLE, el segundo compartido no se
  // puede inventar: cada publicación suma una sola vez, y una fila
  // falsa con un banner repetido chocaría con el índice único. Se
  // dice en vez de disimularlo.
  const verificados = (
    await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_compartidos
        WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3
          AND periodo_inicio = $4::date AND estado = 'verificado'`,
      [c.tenantId, r.id, c.propietarioId, periodoInicio]
    )
  ).rows[0].n;

  notas.push(
    `reto «${NOMBRE}»: meta 2, premio un baño y corte, cupo 20 — el cliente de prueba ` +
      `va ${verificados} de 2, la mitad`
  );
  if (puestos === 0 && Number(verificados) > 0) {
    notas.push("  (el compartido ya estaba: no se duplicó)");
  }
  return notas;
}

/**
 * LOS TRES BANNERS DE PRUEBA (prompt 17).
 *
 * Tres activos, uno compartible, como pidió Miguel. Los tres cubren
 * destinos distintos a propósito: así la prueba en el teléfono recorre
 * los tres caminos sin tener que crear nada a mano.
 *
 * El PDF se escribe de verdad en el almacenamiento: un banner que dice
 * «PDF» y abre un 404 no sirve para probar nada.
 */
async function sembrarBanners(
  db: PoolClient,
  c: { tenantId: string; hoy: string }
): Promise<string[]> {
  const notas: string[] = [];

  // El servicio que cuenta como conversión, si la clínica tiene alguno.
  const servicio = (
    await db.query<{ id: string }>(
      `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo
        ORDER BY nombre LIMIT 1`,
      [c.tenantId]
    )
  ).rows[0]?.id ?? null;

  // EL PDF DEL REGLAMENTO, escrito de verdad.
  const clavePdf = `banners/${c.tenantId}/reglamento-referidos.pdf`;
  const pdf = Buffer.from(
    [
      "%PDF-1.4",
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R" +
        "/Resources<</Font<</F1 5 0 R>>>>>>endobj",
      "4 0 obj<</Length 94>>stream",
      "BT /F1 16 Tf 60 760 Td (Reglamento del programa de referidos) Tj ET",
      "endstream endobj",
      "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj",
      "trailer<</Root 1 0 R>>",
    ].join("\n"),
    "latin1"
  );
  await almacenamientoPrivado.guardar(clavePdf, pdf, "application/pdf");

  // El tipo de cita que la app ya ofrece reservar, para el banner que
  // lleva a «Pedir cita» con el servicio elegido.
  const paraReservar =
    (
      await db.query<{ id: string }>(
        `SELECT tc.id FROM app_cli_reservas_servicios s
           JOIN tipos_cita tc ON tc.id = s.tipo_cita_id
          WHERE s.tenant_id = $1 AND s.activo AND s.etiqueta ILIKE '%baño%'
          LIMIT 1`,
        [c.tenantId]
      )
    ).rows[0]?.id ?? null;

  const TRES: Array<Record<string, unknown>> = [
    {
      titulo: "Invite a un amigo",
      textoCorto: "Ustedes dos reciben ₡5 000 de crédito",
      etiqueta: "Comparta y gane",
      boton: "Ver el reglamento",
      destinoTipo: "pdf",
      pdfClave: clavePdf,
      pdfNombre: "Reglamento de referidos.pdf",
      accion: "invitar",
      compartible: true,
      orden: 1,
    },
    {
      titulo: "15 % en baños para gatos",
      textoCorto: "Hasta fin de mes, con cita previa",
      etiqueta: "Solo en diciembre",
      boton: "Reservar",
      // «Reservar» NECESITA SABER QUÉ. Sin el servicio, `guardar` lo
      // rechaza —y hace bien: un botón que dice «Reservar» y abre la
      // pantalla vacía es peor que no tenerlo—. Si la clínica no tiene
      // ningún servicio reservable, el banner cae a su página de texto.
      destinoTipo: paraReservar ? "accion" : "contenido",
      accion: paraReservar ? "reservar" : null,
      accionRef: paraReservar,
      contenidoCuerpo: paraReservar
        ? null
        : [
            "## 15 % en baños para gatos",
            "Hasta fin de mes. Llame a la clínica para agendar.",
          ].join(String.fromCharCode(10)),
      publico: "especie",
      especie: "Felino",
      // COMPARTIBLE COMO LAS OTRAS DOS. No es un detalle de la siembra:
      // un reto de «comparta N» necesita al menos N publicaciones que se
      // puedan compartir, porque cada una suma una sola vez. Con una
      // sola compartible, el reto más chico posible sería de 1.
      compartible: true,
      orden: 2,
    },
    {
      titulo: "Plan preventivo anual",
      textoCorto: "Vacunas, controles y desparasitación en cuotas",
      etiqueta: "Nuevo",
      boton: "Ver más",
      destinoTipo: "contenido",
      contenidoTitulo: "El plan preventivo, explicado",
      contenidoCuerpo: [
        "## Qué incluye",
        "Un año de cuidado preventivo, en cuotas mensuales:",
        "- **Vacunas** del esquema completo, con sus refuerzos.",
        "- **Dos controles** generales al año.",
        "- **Desparasitación** interna y externa, cuando toca.",
        "",
        "## Cómo se paga",
        "En doce cuotas, sin intereses. Se puede cancelar cuando quiera y lo que ya usó queda cubierto.",
        "",
        "Si tiene dudas, escríbanos o pregúntele a la recepción en su próxima visita.",
      ].join("\n"),
      compartible: true,
      orden: 3,
    },
  ];

  for (const b of TRES) {
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM app_banners WHERE tenant_id = $1 AND titulo = $2`,
      [c.tenantId, b.titulo]
    );
    const datos = {
      ...b,
      desde: masDias(c.hoy, -1) + "T00:00:00Z",
      hasta: masDias(c.hoy, 27) + "T23:59:00Z",
      publicado: true,
      conversionServicioId: servicio,
      conversionDias: 7,
    };
    const r = ya.rows[0]
      ? await guardarBanner(db, c.tenantId, null, datos as never, ya.rows[0].id)
      : await guardarBanner(db, c.tenantId, null, datos as never);
    if (!r.ok) {
      notas.push(`NO se pudo sembrar «${b.titulo}»: ${r.error}`);
    }
  }
  notas.push(
    "tres promociones activas y compartibles: el reglamento de referidos (con PDF), " +
      "el 15 % para gatos (solo a quien tenga uno) y el plan preventivo (con su página)"
  );
  return notas;
}

// =====================================================================
// LO QUE LA FASE 4 NECESITA PARA PROBARSE
//
// Un paquete con consumos, dos compras —una con su tiquete y otra
// sin—, avisos de varios tipos, dos invitados en distinto estado y el
// asistente encendido.
//
// ---------------------------------------------------------------------
// EL TIQUETE ELECTRÓNICO SOLO SI LA CLÍNICA TIENE EMISOR
// ---------------------------------------------------------------------
//
// `fact_comprobantes` necesita un emisor configurado. Si la clínica de
// demostración no lo tiene, la compra se siembra SIN comprobante y se
// DICE en el resumen. Fabricar un comprobante con un emisor inventado
// dejaría a la demo mostrando una factura electrónica que no
// corresponde a nadie, y eso es peor que un botón menos.
// =====================================================================

async function sembrarFase4(
  db: PoolClient,
  c: { tenantId: string; propietarioId: string; hoy: string; pacientes: Map<string, string> }
): Promise<string[]> {
  const notas: string[] = [];
  const toby = c.pacientes.get("Toby") ?? null;

  // -------------------------------------------------------------------
  // EL ASISTENTE, ENCENDIDO
  // -------------------------------------------------------------------
  await db.query(
    `INSERT INTO app_cli_asistente_config
       (tenant_id, activo, tope_diario, hora_desde, hora_hasta)
     VALUES ($1, true, 10, '07:00', '21:00')
     ON CONFLICT (tenant_id) DO UPDATE SET activo = true, tope_diario = 10`,
    [c.tenantId]
  );
  notas.push("asistente encendido, 10 consultas por día, de 07:00 a 21:00");

  // EL TELÉFONO DE LA CLÍNICA, QUE LA URGENCIA NECESITA.
  //
  // NO SE INVENTA: si la clínica de demostración no tiene teléfono
  // cargado, el asistente dice «llame a la clínica» sin número y no
  // hay botón de llamar. Se avisa acá para que quien prepare la demo
  // lo cargue en la configuración de la clínica, que es donde vive.
  const tel = await db.query<{ telefono: string | null }>(
    `SELECT telefono FROM tenants WHERE id = $1`,
    [c.tenantId]
  );
  if (!tel.rows[0]?.telefono) {
    notas.push(
      "SIN TELÉFONO: la clínica no tiene teléfono cargado, así que la respuesta de urgencia " +
        "del asistente no puede mostrar un número ni el botón de llamar. Cárguelo en la " +
        "configuración de la clínica antes de la demo."
    );
  }

  // -------------------------------------------------------------------
  // UN PAQUETE CON CONSUMOS
  // -------------------------------------------------------------------
  //
  // «Quedan 2 de 4» y «quedan 1 de 2»: dos componentes con distinto
  // avance, porque un paquete con todo sin usar no muestra la barra.
  const plantilla = await db.query<{ id: string }>(
    // `fid_paquete_plantillas` NO TIENE `origen_sistema`: de las tablas
    // que este guion toca, solo `propietarios` y `vta_cuentas` la
    // tienen. Lo que marca a esta plantilla como de prueba es su
    // código, `DEMO-PLAN-SANO`.
    `INSERT INTO fid_paquete_plantillas
       (tenant_id, codigo, nombre, descripcion, precio, vigencia_dias,
        activa, vigente, alcance)
     VALUES ($1,'DEMO-PLAN-SANO','Plan Sano Anual',
             'Cuatro consultas de control y dos baños medicados en el año.',
             85000, 365, true, true, 'compartido')
     ON CONFLICT (tenant_id, codigo, version) DO UPDATE SET nombre = EXCLUDED.nombre
     RETURNING id`,
    [c.tenantId]
  );
  const plantillaId = plantilla.rows[0].id;

  const componentes: Array<{ etiqueta: string; total: number; usado: number; valor: number }> = [
    { etiqueta: "Consulta de control", total: 4, usado: 2, valor: 18000 },
    { etiqueta: "Baño medicado", total: 2, usado: 1, valor: 12000 },
  ];
  const compIds: string[] = [];
  for (let i = 0; i < componentes.length; i += 1) {
    // SE BUSCA ANTES DE INSERTAR, y no con `ON CONFLICT`:
    // `fid_paquete_componentes` no tiene ningún índice único además de
    // la clave primaria, así que un `ON CONFLICT DO NOTHING` nunca
    // chocaría y cada corrida agregaría dos componentes más al mismo
    // paquete. Este guion tiene que poder correrse dos veces.
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM fid_paquete_componentes
        WHERE plantilla_id = $1 AND etiqueta = $2 LIMIT 1`,
      [plantillaId, componentes[i].etiqueta]
    );
    if (ya.rows[0]) {
      compIds.push(ya.rows[0].id);
    } else {
      const comp = await db.query<{ id: string }>(
        // `valor_referencia` ES OBLIGATORIO: es lo que valdría suelto
        // cada sesión, y de ahí sale el descuento que el paquete
        // representa. Sin él, el tablero de paquetes no puede decir
        // cuánto ahorra el cliente.
        // `grupo` Y NO `servicio_id`: el CHECK `fid_componente_una_forma`
        // exige exactamente UNA de las tres formas —una presentación, un
        // servicio o un grupo de servicios—, y el guion no puede
        // suponer que la clínica de demostración tenga un servicio con
        // un nombre determinado. El grupo por etiqueta vale para la
        // demo y no inventa un id.
        `INSERT INTO fid_paquete_componentes
           (tenant_id, plantilla_id, orden, etiqueta, cantidad, valor_referencia, grupo)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id`,
        [
          c.tenantId,
          plantillaId,
          i + 1,
          componentes[i].etiqueta,
          componentes[i].total,
          componentes[i].valor,
          JSON.stringify({ etiqueta: componentes[i].etiqueta, servicios: [] }),
        ]
      );
      compIds.push(comp.rows[0].id);
    }
  }

  const paqueteYa = await db.query<{ id: string }>(
    `SELECT id FROM fid_paquetes
      WHERE tenant_id = $1 AND propietario_id = $2 AND plantilla_id = $3`,
    [c.tenantId, c.propietarioId, plantillaId]
  );
  const paqueteId =
    paqueteYa.rows[0]?.id ??
    (
      await db.query<{ id: string }>(
        `INSERT INTO fid_paquetes
           (tenant_id, plantilla_id, propietario_id, precio_cobrado, estado,
            comprado_en, vence_en, condiciones, origen)
         VALUES ($1,$2,$3,85000,'vigente', now() - interval '120 days',
                 current_date + 245, '{}'::jsonb, 'vetline')
         RETURNING id`,
        [c.tenantId, plantillaId, c.propietarioId]
      )
    ).rows[0].id;

  for (let i = 0; i < compIds.length; i += 1) {
    await db.query(
      // `valor_referencia` SE COPIA DEL COMPONENTE: el saldo guarda el
      // valor que tenía al comprarse, para que un cambio de precio
      // posterior no reescriba lo que el cliente ya pagó.
      `INSERT INTO fid_paquete_saldos
         (tenant_id, paquete_id, componente_id, total, usado, valor_referencia)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (paquete_id, componente_id) DO UPDATE
         SET total = EXCLUDED.total, usado = EXCLUDED.usado`,
      [
        c.tenantId,
        paqueteId,
        compIds[i],
        componentes[i].total,
        componentes[i].usado,
        componentes[i].valor,
      ]
    );
  }
  notas.push("un paquete «Plan Sano Anual» con consumos (2 de 4 consultas, 1 de 2 baños)");

  // -------------------------------------------------------------------
  // DOS COMPRAS
  // -------------------------------------------------------------------
  const emisor = await db.query<{ id: string }>(
    `SELECT id FROM fact_emisores WHERE tenant_id = $1 LIMIT 1`,
    [c.tenantId]
  );
  const sesion = await db.query<{ id: string }>(
    `SELECT id FROM vta_sesiones_caja WHERE tenant_id = $1 ORDER BY abierta_en DESC LIMIT 1`,
    [c.tenantId]
  );

  const compras: Array<{
    dias: number;
    conTiquete: boolean;
    /** descripción, precio de lista, descuento y si lo cubrió el paquete. */
    lineas: Array<[string, number, number, boolean]>;
  }> = [
    {
      dias: -40,
      conTiquete: true,
      lineas: [
        ["Consulta general", 18000, 0, false],
        ["Vacuna triple felina", 12500, 0, false],
      ],
    },
    {
      dias: -12,
      conTiquete: true,
      // PRECIO 0 Y UNA FILA EN `fid_paquete_consumos`: es exactamente
      // lo que deja la caja cuando una línea se paga con el paquete
      // (ver `consumoPaquetes.ts`). La app la reconoce por el
      // consumo, no por el monto.
      lineas: [
        ["Consulta de control (Plan Sano)", 0, 0, true],
        ["Alimento medicado 2 kg", 23400, 0, false],
      ],
    },
  ];

  let sembradas = 0;
  let conTiquete = 0;
  for (const compra of compras) {
    const total = compra.lineas.reduce((a, l) => a + (l[1] - l[2]), 0);
    const ya = await db.query<{ id: string }>(
      `SELECT id FROM vta_cuentas
        WHERE tenant_id = $1 AND propietario_id = $2 AND origen_sistema = 'prueba_app_cliente'
          AND cerrada_en::date = (current_date + ($3 || ' days')::interval)::date`,
      [c.tenantId, c.propietarioId, String(compra.dias)]
    );
    if (ya.rows[0]) {
      sembradas += 1;
      continue;
    }

    const numero = await db.query<{ n: number }>(
      `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
      [c.tenantId]
    );
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas
         (tenant_id, numero, propietario_id, cliente_nombre, estado,
          abierta_en, cerrada_en, origen_sistema)
       VALUES ($1,$2,$3,$4,'cobrada',
               now() + ($5 || ' days')::interval, now() + ($5 || ' days')::interval,
               'prueba_app_cliente')
       RETURNING id`,
      [c.tenantId, numero.rows[0].n, c.propietarioId, "Cliente de prueba", String(compra.dias)]
    );
    for (const [descripcion, precio, descuento, porPaquete] of compra.lineas) {
      const cargo = await db.query<{ id: string }>(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, paciente_id, cantidad,
            precio_unitario, descuento)
         VALUES ($1,$2,'mostrador',$3,$4,1,$5,$6) RETURNING id
        `,
        [c.tenantId, cuenta.rows[0].id, descripcion, toby, precio, descuento]
      );
      if (porPaquete && compIds[0]) {
        await db.query(
          `INSERT INTO fid_paquete_consumos
             (tenant_id, paquete_id, componente_id, cargo_id, paciente_id,
              cantidad, valor_reconocido)
           VALUES ($1,$2,$3,$4,$5,1,$6)`,
          [
            c.tenantId,
            paqueteId,
            compIds[0],
            cargo.rows[0].id,
            toby,
            componentes[0].valor,
          ]
        );
      }
    }

    // EL TIQUETE, SOLO SI HAY EMISOR Y SESIÓN DE CAJA.
    if (compra.conTiquete && emisor.rows[0] && sesion.rows[0]) {
      // LA CLAVE SON 50 DÍGITOS Y EL CONSECUTIVO 20, lo impone el CHECK
      // (y antes que el CHECK, Hacienda). Una clave con letras —como
      // «...DEMO»— no pasa, y está bien que no pase: la clave es un
      // número con estructura, no una etiqueta.
      //
      // Estos son números de relleno para la demo, no claves emitidas:
      // el comprobante nace en `aceptado` sin haber pasado por Hacienda
      // porque el proveedor de esta instalación es SIMULADO.
      const relleno = String(Date.now()).slice(-9) + String(sembradas).padStart(2, "0");
      const consecutivo = `0010000101${relleno}`.slice(0, 20).padEnd(20, "0");
      const clave = `506${relleno}${"0".repeat(50)}`.slice(0, 50);
      const comp = await db.query<{ id: string }>(
        `INSERT INTO fact_comprobantes
           (tenant_id, emisor_id, tipo_comprobante, sucursal, terminal, clave, consecutivo,
            fecha_emision, condicion_venta, total_venta, total_venta_neta,
            total_comprobante, estado)
         VALUES ($1,$2,'04','001','00001',$3,$4,
                 now() + ($5 || ' days')::interval, '01', $6, $6, $6, 'aceptado')
         RETURNING id`,
        [
          c.tenantId,
          emisor.rows[0].id,
          clave,
          consecutivo,
          String(compra.dias),
          total,
        ]
      );
      await db.query(
        `INSERT INTO vta_cobros (tenant_id, sesion_id, cuenta_id, total, comprobante_id)
         VALUES ($1,$2,$3,$4,$5)`,
        [c.tenantId, sesion.rows[0].id, cuenta.rows[0].id, total, comp.rows[0].id]
      );
      conTiquete += 1;
    } else if (compra.conTiquete) {
      notas.push(
        "SIN TIQUETE: la clínica de demostración no tiene emisor de facturación o sesión " +
          "de caja, así que esta compra queda sin comprobante descargable. No se inventa uno."
      );
    }
    sembradas += 1;
  }
  notas.push(`${sembradas} compras en el historial, ${conTiquete} con tiquete descargable`);

  // -------------------------------------------------------------------
  // AVISOS DE VARIOS TIPOS
  // -------------------------------------------------------------------
  //
  // `simulada` Y NO `enviada`: en una clínica de demostración ningún
  // correo sale, y escribir `enviada` diría que salió. La pantalla 16
  // muestra los dos estados —ver `appCliente/avisos.ts`—, así que la
  // demo se ve igual sin mentir en el registro.
  const avisos: Array<{ tipo: string; asunto: string; contenido: string; dias: number }> = [
    {
      tipo: "recordatorio_cita",
      asunto: "Su cita del jueves",
      contenido: "Le recordamos la cita de Toby el jueves a las 10:30.",
      dias: 0,
    },
    {
      tipo: "informe_disponible",
      asunto: "El resumen de la visita de Toby",
      contenido: "Ya puede leer el resumen de la visita del martes en la app.",
      dias: -2,
    },
    {
      tipo: "resultado_laboratorio",
      asunto: "Los resultados de Toby",
      contenido: "El hemograma de Toby ya está disponible en la app.",
      dias: -3,
    },
    {
      tipo: "vacunacion_proxima",
      asunto: "A Luna le toca la triple felina",
      contenido: "La vacuna de Luna vence este mes.",
      dias: -9,
    },
    {
      tipo: "recordatorio_dosis",
      asunto: "La dosis de las 8 de la noche",
      contenido: "Le toca el meloxicam de Toby a las 20:00.",
      dias: -20,
    },
  ];
  let puestos = 0;
  for (const a of avisos) {
    const paciente = a.asunto.includes("Luna")
      ? (c.pacientes.get("Luna") ?? null)
      : toby;
    const r = await db.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id,
          asunto, contenido, estado, creado_en, leida)
       SELECT $1,$2,'propietario',$3,$4,$5,$6,'simulada',
              now() + ($7 || ' days')::interval, $8
        WHERE NOT EXISTS (
          SELECT 1 FROM notificaciones
           WHERE tenant_id = $1 AND destinatario_id = $3 AND asunto = $5
        )`,
      [
        c.tenantId,
        a.tipo,
        c.propietarioId,
        paciente,
        a.asunto,
        a.contenido,
        String(a.dias),
        // LOS DOS MÁS VIEJOS, LEÍDOS: así la pantalla muestra las dos
        // formas —con punto y sin punto— y el «marcar todo» tiene algo
        // que hacer.
        a.dias <= -9,
      ]
    );
    puestos += r.rowCount ?? 0;
  }
  notas.push(`${puestos} avisos nuevos en el centro de avisos (3 sin leer, 2 leídos)`);

  // -------------------------------------------------------------------
  // DOS INVITADOS, EN DISTINTO ESTADO
  // -------------------------------------------------------------------
  const cfg = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fid_referidos_config WHERE tenant_id = $1 AND activo`,
    [c.tenantId]
  );
  if (cfg.rows[0].n === "0") {
    await db.query(
      `INSERT INTO fid_referidos_config
         (tenant_id, activo, beneficio_refiere, beneficio_referido, dias_para_calificar,
          beneficio_vence_dias, tope_anual, rechazar_mismo_contacto)
       VALUES ($1, true, '{\"tipo\":\"credito\",\"monto\":10000}'::jsonb,
               '{\"tipo\":\"descuento\",\"porcentaje\":20}'::jsonb, 90, 180, 10, true)
       ON CONFLICT (tenant_id) DO UPDATE SET activo = true`,
      [c.tenantId]
    );
    notas.push("programa de referidos encendido (₡10 000 a favor / 20 % de descuento)");
  }

  // EL CÓDIGO DEL CLIENTE, por la misma función que lo crea en la app:
  // `fid_referidos.codigo` es obligatorio porque un referido sin código
  // no se puede rastrear hasta quién invitó.
  const { codigoDe } = await import("../fidelizacion/referidos");
  const miCodigo = await codigoDe(db, c.tenantId, c.propietarioId);

  const invitados: Array<{ nombre: string; estado: string; dias: number }> = [
    { nombre: "Marcela Jiménez", estado: "pendiente", dias: -10 },
    { nombre: "Óscar Rodríguez", estado: "premiado", dias: -60 },
  ];
  let referidos = 0;
  for (const i of invitados) {
    const ya = await db.query<{ id: string }>(
      `SELECT p.id FROM propietarios p WHERE p.tenant_id = $1 AND p.nombre = $2`,
      [c.tenantId, i.nombre]
    );
    const invitadoId =
      ya.rows[0]?.id ??
      (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, email, telefono, origen_sistema)
           VALUES ($1,$2,$3,'0000-0000','prueba_app_cliente') RETURNING id`,
          [
            c.tenantId,
            i.nombre,
            `invitado.${i.nombre.split(" ")[0].toLowerCase()}@demo.vetlineai.com`,
          ]
        )
      ).rows[0].id;

    const r = await db.query(
      `INSERT INTO fid_referidos
         (tenant_id, quien_refiere_id, referido_id, codigo, estado,
          registrado_en, califica_hasta)
       SELECT $1,$2,$3,$6,$4, now() + ($5 || ' days')::interval,
              (now() + ($5 || ' days')::interval + interval '90 days')::date
        WHERE NOT EXISTS (
          SELECT 1 FROM fid_referidos
           WHERE tenant_id = $1 AND quien_refiere_id = $2 AND referido_id = $3
        )`,
      [c.tenantId, c.propietarioId, invitadoId, i.estado, String(i.dias), miCodigo]
    );
    referidos += r.rowCount ?? 0;
  }
  if (referidos > 0) {
    notas.push(`${referidos} invitados: uno registrado sin visita y uno con el beneficio dado`);
  }

  return notas;
}
