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
import { asignarNumeroExpedientePaciente } from "../expediente";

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
        "Este guion NO escribe en una clínica real. La migración 238 marca la Clínica Demo " +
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

      creadas.push({ nombre: m.nombre, id: pacienteId, lineas });
    }

    return { propietarioId, creadas };
  });

  console.log(`Cliente: ${resumen.propietarioId}`);
  for (const m of resumen.creadas) {
    console.log(`\n${m.nombre} (${m.id})`);
    for (const l of m.lineas) console.log(`  · ${l}`);
  }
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
