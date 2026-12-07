import { pool } from "../db";
import { diasDesde, hoyEnLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPrograma, programa, sembrarProgramas } from "../fidelizacion/programas";
import { cortar, inscribir, protocoloDeFallecimiento } from "../fidelizacion/motor";
import { clasificar } from "../fidelizacion/encuestas";
import { ingresarComentario, temasDe } from "../fidelizacion/voz";
import { crearTarea } from "../crm/tareas";
import { crearToken } from "../publico/tokens";

// ---------------------------------------------------------------------
// DATOS DE DEMOSTRACIÓN DE FIDELIZACIÓN — prompt 15a, §11.
//
//   npm run demo:fidelizacion
//   npm run demo:fidelizacion -- <tenantId>
//
// LA GUARDA ES LO PRIMERO: `tenants.es_demostracion` tiene que ser
// `true`. Es la misma del historial de demostración del 12, y por el
// mismo motivo — una vez mezclados, no hay forma de distinguir un
// comentario inventado de uno que un cliente escribió de verdad.
//
// ES RE-CORRIBLE: cada cosa se saltea si ya está. No borra nada.
//
// ---------------------------------------------------------------------
// QUÉ SIEMBRA, Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
// Lo que el prompt pide, y cada caso existe para que algo se pueda
// MIRAR en la pantalla:
//
//   · clientes en cada paso de la recuperación → la secuencia con su
//     progreso;
//   · uno RECUPERADO con su cita atribuida → el ingreso atribuido del
//     tablero deja de ser cero;
//   · uno CORTADO por «no le interesa» → el motivo de corte, y el
//     bloqueo de 12 meses;
//   · un cliente nuevo en bienvenida con respuesta «peor» y su tarea
//     urgente → la tarea con el médico tratante;
//   · una mascota fallecida con todo cancelado → el protocolo;
//   · encuestas de las tres clasificaciones, con una tarea de detractor
//     resuelta y una vencida → el bloque de detractores del tablero;
//   · unos 40 comentarios con temas recurrentes —espera los sábados,
//     precio del grooming—, uno crítico y felicitaciones → la analítica
//     con su comparación contra el período anterior.
//
// LOS COMENTARIOS SE SIEMBRAN YA CLASIFICADOS, SIN LLAMAR AL MODELO. No
// es pereza: cuarenta llamadas al modelo para datos de demostración
// gastan crédito real y además harían que la demostración dependa de que
// haya saldo. La clasificación de verdad se prueba en el verificador,
// con una llamada real. Acá lo que importa es que la pantalla tenga qué
// mostrar.
// ---------------------------------------------------------------------

const PREFIJO = "Demo ·";

/** Azar reproducible, igual que el historial del 12. */
function azar(semilla: number) {
  let estado = semilla;
  return {
    siguiente(): number {
      estado = (estado * 1103515245 + 12345) & 0x7fffffff;
      return estado / 0x7fffffff;
    },
    entre(min: number, max: number): number {
      return min + Math.floor(this.siguiente() * (max - min + 1));
    },
    de<T>(lista: T[]): T {
      return lista[Math.floor(this.siguiente() * lista.length)];
    },
  };
}

const COMENTARIOS: Array<{
  tema: string;
  tipo: "queja" | "sugerencia" | "felicitacion";
  textos: string[];
}> = [
  {
    tema: "espera",
    tipo: "queja",
    textos: [
      "Los sábados hay que esperar más de una hora, aunque uno llegue con cita.",
      "Esperé 50 minutos el sábado. Entiendo que hay gente, pero avisen.",
      "El sábado pasado estuvimos una hora y media en la sala con el perro nervioso.",
      "Sería bueno poder reservar hora fija los sábados.",
      "Mucha espera los fines de semana. Los días de semana perfecto.",
      "Vine un sábado y había seis personas antes. Casi me voy.",
      "La espera del sábado se hizo larga con un gato en el canil.",
    ],
  },
  {
    tema: "precio",
    tipo: "queja",
    textos: [
      "El baño subió bastante este año.",
      "El grooming me parece caro comparado con otros lugares de la zona.",
      "Entiendo la calidad, pero el precio del corte está alto.",
      "Me gustaría que hubiera un paquete de baños a mejor precio.",
      "El precio del baño y corte ya no me calza todos los meses.",
    ],
  },
  {
    tema: "trato",
    tipo: "felicitacion",
    textos: [
      "La doctora nos explicó todo con mucha paciencia. Gracias.",
      "El trato en recepción es excelente, siempre se acuerdan del nombre de mi perra.",
      "Nos atendieron con mucho cariño cuando llegamos de urgencia.",
      "Se nota que quieren a los animales. Gracias por todo.",
      "La atención fue muy buena, nos fuimos tranquilos.",
    ],
  },
  {
    tema: "limpieza",
    tipo: "felicitacion",
    textos: [
      "El consultorio siempre impecable.",
      "Me da confianza lo limpio que está todo.",
    ],
  },
  {
    tema: "comunicacion",
    tipo: "sugerencia",
    textos: [
      "Estaría bueno recibir el resultado del laboratorio por WhatsApp.",
      "Me gustaría que me avisen cuando llegue el alimento que encargué.",
      "Sería útil poder ver las vacunas de mi perro desde el celular.",
    ],
  },
  {
    tema: "horarios",
    tipo: "sugerencia",
    textos: [
      "¿No podrían abrir más temprano algún día? Entro a trabajar a las 8.",
      "Un domingo por la mañana sería de mucha ayuda.",
    ],
  },
  {
    tema: "servicio_nuevo",
    tipo: "sugerencia",
    textos: [
      "¿Tienen pensado ofrecer guardería por el día?",
      "Me encantaría que hicieran limpieza dental sin anestesia.",
    ],
  },
];

const CRITICO =
  "Después de la cirugía mi perra quedó muy mal y nadie me llamó para ver cómo seguía. " +
  "Si no mejora voy a tener que consultar con un abogado.";

async function main() {
  exigirEntornoDeDesarrollo("demo_fidelizacion");
  const argumento = process.argv[2];

  const r = argumento
    ? await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE id = $1`,
        [argumento]
      )
    : await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE es_demostracion ORDER BY nombre LIMIT 1`
      );

  if (r.rows.length === 0) {
    console.error("No se encontró la clínica.");
    process.exit(1);
  }
  const { id: tenantId, nombre, es_demostracion } = r.rows[0];
  if (!es_demostracion) {
    // LA GUARDA. No es una convención de nombres —que cualquiera cambia
    // desde la pantalla de configuración— sino una columna.
    console.error(
      `«${nombre}» NO está marcada como clínica de demostración. No se escribe nada.\n` +
        `Esto siembra comentarios y encuestas inventados: mezclarlos con los de verdad no se deshace.`
    );
    process.exit(1);
  }

  console.log(`Sembrando fidelización de demostración en «${nombre}»…`);
  const rnd = azar(20261130);

  const resumen = {
    programas: 0,
    inscripciones: 0,
    recuperados: 0,
    cortados: 0,
    fallecimientos: 0,
    encuestas: 0,
    comentarios: 0,
    tareas: 0,
  };

  await conAlcanceTenant(tenantId, async (db) => {
    resumen.programas = await sembrarProgramas(db, tenantId);

    // Encender los tres que la demostración necesita mostrar.
    for (const tipo of ["recuperacion", "bienvenida", "nps"] as const) {
      const p = await programa(db, tenantId, tipo);
      if (!p.activo) {
        await guardarPrograma(db, tenantId, null, tipo, {
          activo: true,
          configuracion:
            tipo === "nps"
              ? { ...p.configuracion, enlaceResenas: "https://g.page/clinica-de-demostracion" }
              : p.configuracion,
        });
      }
    }

    // Los clientes de demostración, con su mascota y su médico.
    const clientes = await db.query<{
      propietario_id: string;
      paciente_id: string;
      paciente: string;
    }>(
      // DISTINCT ON EL PROPIETARIO, y no una fila por mascota.
      //
      // La primera versión no lo tenía, y un cliente con dos mascotas
      // aparecía dos veces en la lista: `lista[3]` resultaba ser el
      // mismo dueño que `lista[2]`, así que la segunda inscripción
      // rebotaba por duplicado y el «recuperado» y el «cortado» de la
      // demostración nunca se creaban. Lo vi en el resumen: decía
      // «recuperados: 0».
      `SELECT DISTINCT ON (pr.id)
              pr.id AS propietario_id, pa.id AS paciente_id, pa.nombre AS paciente
         FROM propietarios pr
         JOIN pacientes pa ON pa.propietario_id = pr.id
        WHERE pr.tenant_id = $1 AND pr.nombre LIKE $2
          AND COALESCE(pa.estado,'activo') = 'activo'
          AND pr.unificado_hacia_id IS NULL
        ORDER BY pr.id, pa.creado_en
        LIMIT 60`,
      [tenantId, `${PREFIJO}%`]
    );
    if (clientes.rows.length < 12) {
      console.error(
        `Hacen falta al menos 12 clientes de demostración y hay ${clientes.rows.length}. ` +
          `Corré primero «npm run demo:historial».`
      );
      process.exit(1);
    }
    const lista = clientes.rows;

    const medico = await db.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY nombre LIMIT 1`,
      [tenantId]
    );
    const medicoId = medico.rows[0]?.id ?? null;

    // ---------------------------------------------------------------
    // 1. CLIENTES EN CADA PASO DE LA RECUPERACIÓN.
    //
    // Se inscriben y se les retrocede la fecha de inscripción, para que
    // queden en pasos distintos: así la pantalla muestra «1 de 3», «2 de
    // 3» y «3 de 3» en vez de tres iguales.
    // ---------------------------------------------------------------
    for (const [i, c] of lista.slice(0, 3).entries()) {
      const ins = await inscribir(db, tenantId, {
        tipo: "recuperacion",
        propietarioId: c.propietario_id,
        pacienteId: c.paciente_id,
        claveDedupe: `demo-recuperacion:${c.propietario_id}`,
        finalidad: "salud",
      });
      if (!ins.inscripcion) continue;
      resumen.inscripciones++;
      const atras = i * 12;
      await db.query(
        `UPDATE fid_inscripciones
            SET inscrita_en = now() - ($2::int || ' days')::interval,
                paso_actual = $3
          WHERE id = $1`,
        [ins.inscripcion.id, atras, i]
      );
      // Los pasos ya pasados se marcan enviados.
      await db.query(
        `UPDATE fid_pasos_ejecutados
            SET resultado = 'enviado', ejecutada_en = now() - ($3::int || ' days')::interval
          WHERE inscripcion_id = $1 AND paso <= $2`,
        [ins.inscripcion.id, i, atras]
      );
    }

    // ---------------------------------------------------------------
    // 2. UNO RECUPERADO, con su cita atribuida.
    // ---------------------------------------------------------------
    const recuperado = lista[3];
    const insRec = await inscribir(db, tenantId, {
      tipo: "recuperacion",
      propietarioId: recuperado.propietario_id,
      pacienteId: recuperado.paciente_id,
      claveDedupe: `demo-recuperacion:${recuperado.propietario_id}`,
      finalidad: "salud",
    });
    if (insRec.inscripcion && medicoId) {
      const cita = await db.query<{ id: string }>(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado, motivo_consulta)
         VALUES ($1,$2,$3, CURRENT_DATE + 3, '09:00','09:30',30,'programada',
                 'Chequeo — volvió por el programa de recuperación')
         RETURNING id`,
        [tenantId, recuperado.paciente_id, medicoId]
      );
      await db.query(
        `UPDATE fid_inscripciones
            SET estado = 'convertida', cerrada_en = now(), proximo_paso_en = NULL,
                convertida_cita_id = $2, monto_atribuido = 38000,
                inscrita_en = now() - interval '20 days'
          WHERE id = $1`,
        [insRec.inscripcion.id, cita.rows[0].id]
      );
      await db.query(
        `UPDATE fid_pasos_ejecutados SET resultado = 'omitido', motivo_omision = 'convertida',
                ejecutada_en = now()
          WHERE inscripcion_id = $1 AND resultado = 'pendiente'`,
        [insRec.inscripcion.id]
      );
      resumen.recuperados++;
      resumen.inscripciones++;
    }

    // ---------------------------------------------------------------
    // 3. UNO CORTADO por «no le interesa».
    // ---------------------------------------------------------------
    const cortado = lista[4];
    const insCorte = await inscribir(db, tenantId, {
      tipo: "recuperacion",
      propietarioId: cortado.propietario_id,
      pacienteId: cortado.paciente_id,
      claveDedupe: `demo-recuperacion:${cortado.propietario_id}`,
      finalidad: "salud",
    });
    if (insCorte.inscripcion) {
      await cortar(db, tenantId, { inscripcionId: insCorte.inscripcion.id }, "no_le_interesa");
      resumen.cortados++;
      resumen.inscripciones++;
    }

    // ---------------------------------------------------------------
    // 4. UN CLIENTE NUEVO EN BIENVENIDA con respuesta «peor» y su tarea
    //    urgente para el médico tratante.
    // ---------------------------------------------------------------
    const nuevo = lista[5];
    const insBien = await inscribir(db, tenantId, {
      tipo: "bienvenida",
      propietarioId: nuevo.propietario_id,
      pacienteId: nuevo.paciente_id,
      claveDedupe: `demo-bienvenida:${nuevo.propietario_id}`,
      finalidad: "salud",
    });
    if (insBien.inscripcion) {
      resumen.inscripciones++;
      await db.query(
        `UPDATE fid_inscripciones SET inscrita_en = now() - interval '4 days', paso_actual = 2
          WHERE id = $1`,
        [insBien.inscripcion.id]
      );
      await db.query(
        `UPDATE fid_pasos_ejecutados SET resultado = 'enviado', ejecutada_en = now() - interval '1 day'
          WHERE inscripcion_id = $1 AND paso <= 2`,
        [insBien.inscripcion.id]
      );
      const tareaId = await crearTarea(db, tenantId, null, {
        propietarioId: nuevo.propietario_id,
        pacienteId: nuevo.paciente_id,
        titulo: `URGENTE: ${nuevo.paciente} está PEOR tres días después`,
        detalle:
          "El dueño dice: «sigue sin comer y está más decaído que ayer». " +
          "Lo contestó en el seguimiento de la bienvenida. Llamar hoy.",
        responsableId: medicoId,
        vence: await hoyEnLaClinica(pool, tenantId),
        origen: "fid_bienvenida_peor",
      });
      resumen.tareas++;
      void tareaId;
      await ingresarComentario(db, tenantId, {
        propietarioId: nuevo.propietario_id,
        pacienteId: nuevo.paciente_id,
        origen: "sugerencia",
        texto: "Sigue sin comer y está más decaído que ayer.",
        quiereRespuesta: true,
      });
      resumen.comentarios++;
    }

    // ---------------------------------------------------------------
    // 5. UNA MASCOTA FALLECIDA, con todo cancelado.
    // ---------------------------------------------------------------
    const duelo = lista[6];
    const yaFallecida = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM pacientes
        WHERE id = $1 AND estado = 'fallecido'`,
      [duelo.paciente_id]
    );
    if (yaFallecida.rows[0].n === "0" && medicoId) {
      // Una cita futura y una oportunidad, para que el protocolo tenga
      // qué cancelar y la demostración lo muestre.
      await db.query(
        `INSERT INTO citas
           (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
            duracion_minutos, estado, motivo_consulta)
         VALUES ($1,$2,$3, CURRENT_DATE + 10, '15:00','15:30',30,'programada','Control')`,
        [tenantId, duelo.paciente_id, medicoId]
      );
      await db.query(
        `INSERT INTO crm_oportunidades
           (tenant_id, origen, propietario_id, paciente_id, titulo, valor_estimado, clave_dedupe)
         VALUES ($1,'preventivo_vencido',$2,$3,$4,12000,$5)
         ON CONFLICT DO NOTHING`,
        [
          tenantId,
          duelo.propietario_id,
          duelo.paciente_id,
          `${duelo.paciente}: la vacuna venció`,
          `demo-prev:${duelo.paciente_id}`,
        ]
      );
      await db.query(
        `UPDATE pacientes
            SET estado = 'fallecido', fecha_fallecimiento = CURRENT_DATE - 5,
                baja_motivo = 'Falleció en casa', baja_en = CURRENT_DATE - 5
          WHERE id = $1`,
        [duelo.paciente_id]
      );
      const prot = await protocoloDeFallecimiento(db, tenantId, duelo.paciente_id);
      resumen.fallecimientos++;
      console.log(
        `  protocolo de fallecimiento de ${duelo.paciente}: ` +
          `${prot.citasCanceladas} cita(s), ${prot.oportunidadesDescartadas} oportunidad(es), ` +
          `${prot.inscripcionesCortadas} inscripción(es).`
      );
    }

    // ---------------------------------------------------------------
    // 6. ENCUESTAS DE LAS TRES CLASIFICACIONES, con una tarea de
    //    detractor resuelta y una vencida.
    // ---------------------------------------------------------------
    const puntajes: Array<{ puntaje: number; comentario: string | null; tarea: "resuelta" | "vencida" | null }> = [
      { puntaje: 10, comentario: "Excelente atención, siempre.", tarea: null },
      { puntaje: 9, comentario: null, tarea: null },
      { puntaje: 9, comentario: "Muy buena la doctora.", tarea: null },
      { puntaje: 8, comentario: "Bien, aunque esperé un rato.", tarea: null },
      { puntaje: 7, comentario: null, tarea: null },
      { puntaje: 5, comentario: "Me pareció caro para lo que hicieron.", tarea: "resuelta" },
      { puntaje: 3, comentario: "Esperé una hora y nadie me explicó nada.", tarea: "vencida" },
    ];

    for (const [i, p] of puntajes.entries()) {
      const c = lista[(i + 7) % lista.length];
      const ya = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM nps_encuestas
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, c.propietario_id]
      );
      if (ya.rows[0].n !== "0") continue;

      const token = await crearToken(db, tenantId, {
        tipo: "nps",
        propietarioId: c.propietario_id,
        pacienteId: c.paciente_id,
        datos: { servicio: "Consulta general", conNps: true },
      });
      const clas = clasificar(p.puntaje);
      const enc = await db.query<{ id: string }>(
        `INSERT INTO nps_encuestas
           (tenant_id, propietario_id, paciente_id, medico_id, linea_negocio, token_id,
            enviada_en, respondida_en, puntaje, comentario, clasificacion, resena_invitada)
         VALUES ($1,$2,$3,$4,'consulta',$5,
                 now() - ($6::int || ' days')::interval,
                 now() - ($6::int || ' days')::interval,
                 $7,$8,$9,$10)
         RETURNING id`,
        [
          tenantId,
          c.propietario_id,
          c.paciente_id,
          medicoId,
          token.id,
          rnd.entre(2, 25),
          p.puntaje,
          p.comentario,
          clas,
          clas === "promotor",
        ]
      );
      await db.query(`UPDATE pub_tokens SET usado_en = now() WHERE id = $1`, [token.id]);
      resumen.encuestas++;

      // La calificación de la visita, en la misma visita.
      await db.query(
        `INSERT INTO visita_calificaciones
           (tenant_id, propietario_id, paciente_id, medico_id, servicio, linea_negocio,
            token_id, estrellas, comentario, aspectos, enviada_en, respondida_en)
         VALUES ($1,$2,$3,$4,'Consulta general','consulta',$5,$6,$7,$8::jsonb,
                 now() - interval '3 days', now() - interval '3 days')`,
        [
          tenantId,
          c.propietario_id,
          c.paciente_id,
          medicoId,
          token.id,
          p.puntaje >= 9 ? 5 : p.puntaje >= 7 ? 4 : p.puntaje >= 5 ? 3 : 2,
          p.comentario,
          JSON.stringify(
            p.puntaje >= 9
              ? { "Atención del médico": true, Limpieza: true }
              : { "Tiempo de espera": true }
          ),
        ]
      );

      if (p.tarea) {
        const tareaId = await crearTarea(db, tenantId, null, {
          propietarioId: c.propietario_id,
          pacienteId: c.paciente_id,
          titulo: `Llamar: calificó ${p.puntaje} de 10`,
          detalle:
            (p.comentario ? `Dijo: «${p.comentario}». ` : "No dejó comentario. ") +
            "Plazo: 24 horas. Escuchar primero, no explicar primero.",
          vence:
            p.tarea === "vencida"
              ? diasDesde(await hoyEnLaClinica(db, tenantId), -3)
              : await hoyEnLaClinica(pool, tenantId),
          origen: "nps_detractor",
        });
        if (p.tarea === "resuelta") {
          await db.query(
            `UPDATE crm_tareas
                SET estado = 'hecha', resultado = 'Hablé con ella, le expliqué el detalle del cobro y quedó conforme.',
                    cerrada_en = now() - interval '1 day'
              WHERE id = $1`,
            [tareaId]
          );
        }
        await db.query(`UPDATE nps_encuestas SET tarea_id = $2 WHERE id = $1`, [
          enc.rows[0].id,
          tareaId,
        ]);
        resumen.tareas++;
      }

      if (p.comentario) {
        await ingresarComentario(db, tenantId, {
          propietarioId: c.propietario_id,
          pacienteId: c.paciente_id,
          medicoId,
          origen: "nps",
          texto: p.comentario,
          quiereRespuesta: clas === "detractor",
        });
        resumen.comentarios++;
      }
    }

    // ---------------------------------------------------------------
    // 7. LOS ~40 COMENTARIOS, YA CLASIFICADOS.
    //
    // Repartidos entre este mes y el anterior, con MÁS de «espera» y
    // «precio» este mes: así la analítica tiene una tendencia que
    // mostrar y no una lista plana.
    // ---------------------------------------------------------------
    const temas = await temasDe(db, tenantId);
    const porClave = new Map(temas.map((t) => [t.clave, t]));

    const yaSembrados = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM voz_cliente
        WHERE tenant_id = $1 AND canal = 'demostracion'`,
      [tenantId]
    );
    if (yaSembrados.rows[0].n === "0") {
      for (const grupo of COMENTARIOS) {
        const tema = porClave.get(grupo.tema);
        for (const [i, texto] of grupo.textos.entries()) {
          const c = rnd.de(lista);
          // LA MITAD DE «espera» Y «precio» VA AL MES ANTERIOR, y solo
          // un tercio de los demás: así esos dos temas aparecen
          // creciendo y el resto estable.
          const alAnterior =
            grupo.tema === "espera" || grupo.tema === "precio" ? i % 3 === 0 : i % 2 === 0;
          const diasAtras = alAnterior ? rnd.entre(32, 58) : rnd.entre(1, 28);
          const id = await ingresarComentario(db, tenantId, {
            propietarioId: c.propietario_id,
            pacienteId: c.paciente_id,
            medicoId: grupo.tema === "trato" ? medicoId : null,
            origen: i % 3 === 0 ? "calificacion" : "sugerencia",
            canal: "demostracion",
            texto,
            quiereRespuesta: grupo.tipo === "queja",
          });
          const plazo = grupo.tipo === "sugerencia" ? 72 : 24;
          const respondido = i % 3 !== 1;
          await db.query(
            `UPDATE voz_cliente
                SET creado_en = now() - ($2::int || ' days')::interval,
                    ia_tema = $3, ia_tipo = $4,
                    ia_sentimiento = $5, ia_urgencia = $6, ia_en = now(),
                    tema_id = $7,
                    estado = $8,
                    vence_en = now() - ($2::int || ' days')::interval
                              + ($9::int || ' hours')::interval,
                    -- $10 VA CASTEADO: sin el cast, Postgres lo deduce
                    -- del CASE y se queja con «could not determine data
                    -- type of parameter $10». Es el mismo tropiezo que
                    -- la baja del paciente y el CASE WHEN de agentes por
                    -- país.
                    respuesta = $10::text,
                    respondido_en = CASE WHEN $10::text IS NULL THEN NULL
                                         ELSE now() - ($2::int || ' days')::interval + interval '6 hours'
                                    END
              WHERE id = $1`,
            [
              id,
              diasAtras,
              grupo.tema,
              grupo.tipo,
              grupo.tipo === "felicitacion" ? "positivo" : "negativo",
              grupo.tipo === "queja" ? "media" : "baja",
              tema?.id ?? null,
              respondido ? "respondido" : "asignado",
              plazo,
              respondido
                ? "Gracias por escribirnos. Lo estamos revisando con el equipo."
                : null,
            ]
          );
          resumen.comentarios++;
        }
      }

      // EL CRÍTICO.
      const critico = lista[8];
      const idCritico = await ingresarComentario(db, tenantId, {
        propietarioId: critico.propietario_id,
        pacienteId: critico.paciente_id,
        medicoId,
        origen: "sugerencia",
        canal: "demostracion",
        texto: CRITICO,
        quiereRespuesta: true,
      });
      await db.query(
        `UPDATE voz_cliente
            SET ia_tema = 'resultado_clinico', ia_tipo = 'queja',
                ia_sentimiento = 'negativo', ia_urgencia = 'alta',
                ia_critico = true,
                ia_critico_motivo = 'Menciona un posible mal resultado clínico y una amenaza de consultar con un abogado.',
                ia_resumen = 'La perra quedó mal tras la cirugía y nadie llamó. Amenaza con un abogado.',
                ia_en = now(), tema_id = $2, estado = 'asignado',
                vence_en = now(), creado_en = now() - interval '6 hours'
          WHERE id = $1`,
        [idCritico, porClave.get("resultado_clinico")?.id ?? null]
      );
      await crearTarea(db, tenantId, null, {
        propietarioId: critico.propietario_id,
        pacienteId: critico.paciente_id,
        titulo: "URGENTE: comentario crítico de un cliente",
        detalle:
          "Menciona un posible mal resultado clínico y una amenaza de consultar con un abogado.\n\n" +
          `Lo que dijo: «${CRITICO}»\n\n` +
          "Esto lo marcó la IA y puede equivocarse: léalo y decida.",
        vence: await hoyEnLaClinica(pool, tenantId),
        origen: "voz_critico",
      });
      resumen.comentarios++;
      resumen.tareas++;
    }
  });

  console.log("\nResumen:");
  for (const [k, v] of Object.entries(resumen)) console.log(`  ${k}: ${v}`);
  console.log(
    "\nPara verlo: Fidelización › Programas (las secuencias), Tablero (las métricas con sus " +
      "salvedades), Voz del cliente (los temas con su tendencia y el crítico arriba) y Encuesta."
  );
  await pool.end();
}

void main();
