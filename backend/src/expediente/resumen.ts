import { PoolClient } from "pg";
import {
  NOMBRE_DOCUMENTO_PREDISPOSICIONES,
  seleccionarSeccionRaza,
  soloPredisposiciones,
} from "../razaDocumento";
import { alergiasDePaciente, problemasDePaciente } from "./clinico";
import { normalizarEspecie } from "./laboratorio";
import { hallazgosPendientes } from "./grooming";

// ---------------------------------------------------------------------
// EL EXPEDIENTE COMO LECTURA: encabezado, franja de alertas, línea de
// tiempo, búsqueda en la historia, evolución y ficha racial.
//
// Secciones 2, 3 y 8 del prompt 07. Todo acá es SOLO LECTURA y nada se
// guarda: el expediente muestra lo que ya existe en citas, atenciones,
// preventivos, recetas, casos, estudios, archivos, grooming,
// consentimientos y comprobantes. No hay una tabla "expediente", y por
// eso no hay nada que pueda quedar desincronizado.
//
// LA LÍNEA DE TIEMPO ES UN UNION, no una tabla de eventos. La tabla de
// eventos del CRM (prompt 03) va a existir para lo que le pasa al
// CLIENTE a través de los módulos; la historia clínica del paciente ya
// está escrita en sus propias tablas, y copiarla a una línea de tiempo
// propia sería mantener dos verdades sobre la misma visita.
// ---------------------------------------------------------------------

export interface AlertaExpediente {
  tipo: "alergia" | "manejo" | "cronico" | "preventivo" | "saldo" | "hallazgo" | "estudio";
  severidad: "alta" | "media" | "baja";
  texto: string;
  detalle?: string;
}

export interface Encabezado {
  paciente: Record<string, unknown>;
  cliente: Record<string, unknown> | null;
  alertas: AlertaExpediente[];
  problemas: Awaited<ReturnType<typeof problemasDePaciente>>;
  alergias: Awaited<ReturnType<typeof alergiasDePaciente>>;
  medicacionActiva: Array<{
    receta_id: string;
    medicamento: string;
    dosis: string | null;
    frecuencia: string | null;
    duracion: string | null;
    emitido_en: string | null;
    fecha_fin: string | null;
    duracionEstructurada: boolean;
  }>;
  completitud: { porcentaje: number; faltan: string[] };
  pesoActual: number | null;
}

/** Días que una duración en texto representa, si se puede leer. */
export function diasDeDuracion(texto: string | null): number | null {
  if (!texto) return null;
  const t = texto.toLowerCase();
  const n = Number((t.match(/(\d+(?:[.,]\d+)?)/) ?? [])[1]?.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  if (/sem/.test(t)) return Math.round(n * 7);
  if (/mes/.test(t)) return Math.round(n * 30);
  if (/d[ií]a/.test(t)) return Math.round(n);
  // Un número suelto se lee como días: es lo que escribe todo el mundo.
  return Math.round(n);
}

/**
 * El encabezado del expediente: quién es el paciente y qué hay que
 * saber antes de tocarlo.
 *
 * LA FRANJA DE ALERTAS mezcla cosas de distinto origen a propósito —una
 * alergia, un hallazgo del groomer, un preventivo vencido, un resultado
 * de laboratorio sin mirar y el saldo del cliente— porque el médico no
 * tiene que ir a buscarlas a cinco pestañas distintas antes de empezar.
 *
 * EL SALDO va aparte en la respuesta (`alertas` lo incluye solo si
 * `verSaldo`): es un dato del cliente, no del paciente, y no todo el
 * personal tiene permiso de verlo.
 */
export async function encabezadoDeExpediente(
  db: PoolClient,
  pacienteId: string,
  opciones: { verSaldo?: boolean } = {}
): Promise<Encabezado> {
  const p = await db.query(
    `SELECT pa.*, raza_visible(pa.raza_id, pa.raza) AS raza_nombre,
            foto_url_paciente(pa.id, pa.foto_clave, pa.foto_actualizada_en) AS foto_url,
            (SELECT max(a.peso) FILTER (WHERE a.peso IS NOT NULL)
               FROM atenciones a WHERE a.paciente_id = pa.id
                AND a.creado_en = (SELECT max(a2.creado_en) FROM atenciones a2
                                    WHERE a2.paciente_id = pa.id AND a2.peso IS NOT NULL))
              AS peso_actual
       FROM pacientes pa
       LEFT JOIN razas r ON r.id = pa.raza_id
      WHERE pa.id = $1`,
    [pacienteId]
  );
  if (p.rows.length === 0) throw new Error("Ese paciente no existe.");
  const paciente = p.rows[0] as Record<string, unknown>;

  const cliente = paciente.propietario_id
    ? (
        await db.query(
          `SELECT id, nombre, telefono, email, numero_identificacion
             FROM propietarios WHERE id = $1`,
          [paciente.propietario_id]
        )
      ).rows[0] ?? null
    : null;

  // En ORDEN y no con Promise.all: `db` es UN cliente de Postgres, y
  // node-postgres no admite dos consultas a la vez sobre el mismo
  // cliente (avisa por deprecación y en pg@9 falla). Paralelizar acá no
  // ahorraría nada igual: la transacción es una sola.
  const problemas = await problemasDePaciente(db, pacienteId);
  const alergias = await alergiasDePaciente(db, pacienteId);
  const hallazgos = await hallazgosPendientes(db, pacienteId);

  // PREVENTIVOS VENCIDOS, por la definición única (`preventivos_vigentes`,
  // migración 234).
  //
  // ACÁ ESTABA EL DEFECTO que la vista corrige: esta consulta leía
  // `cuidados_preventivos` directo y contaba TODA aplicación cuya fecha
  // recomendada hubiera pasado. La ficha de Maylo mostraba **49 avisos
  // de vencido**, con desparasitaciones de 2021 que ya se habían vuelto
  // a aplicar seis veces. Con la vista son 9: una por serie.
  const preventivos = await db.query<{ tipo: string; vacuna: string | null; fecha: string }>(
    `SELECT tipo, vacuna, fecha_proxima_recomendada::text AS fecha
       FROM preventivos_vigentes
      WHERE paciente_id = $1 AND fecha_proxima_recomendada IS NOT NULL
        AND fecha_proxima_recomendada < CURRENT_DATE
      ORDER BY fecha_proxima_recomendada`,
    [pacienteId]
  );

  // Resultados de laboratorio que llegaron y nadie miró.
  const sinVer = await db.query<{ n: string; alterados: string }>(
    `SELECT count(*)::text AS n,
            COALESCE(sum((SELECT count(*) FROM exp_lab_resultados r
                           WHERE r.estudio_id = e.id AND r.bandera IN ('alto','bajo'))), 0)::text
              AS alterados
       FROM exp_estudios_lab e
      WHERE e.paciente_id = $1 AND exp_estudio_pendiente_de_revisar(e)`,
    [pacienteId]
  );

  const alertas: AlertaExpediente[] = [];
  for (const a of alergias) {
    alertas.push({
      tipo: "alergia",
      severidad: a.severidad === "grave" ? "alta" : "media",
      texto: `${a.tipo === "alergia" ? "Alergia" : "Reacción adversa"} a ${a.sustancia}`,
      detalle: a.reaccion ?? a.nota ?? undefined,
    });
  }
  // La nota libre de la ficha se muestra TAMBIÉN, etiquetada: existe
  // desde antes y es texto que alguien escribió para que se lea. Lo que
  // no hace es disparar la alerta al recetar — para eso están las
  // alergias estructuradas de arriba.
  if (typeof paciente.alergias === "string" && paciente.alergias.trim() !== "") {
    alertas.push({
      tipo: "alergia",
      severidad: "media",
      texto: "Nota de alergias en la ficha",
      detalle: String(paciente.alergias),
    });
  }
  if (typeof paciente.alerta_manejo === "string" && paciente.alerta_manejo.trim() !== "") {
    alertas.push({
      tipo: "manejo",
      severidad: "alta",
      texto: "Alerta de manejo",
      detalle: String(paciente.alerta_manejo),
    });
  }
  for (const pr of problemas.filter((x) => x.estado === "cronico")) {
    alertas.push({ tipo: "cronico", severidad: "media", texto: `Crónico: ${pr.descripcion}` });
  }
  for (const v of preventivos.rows) {
    alertas.push({
      tipo: "preventivo",
      severidad: "media",
      texto: `${v.tipo === "vacunacion" ? "Vacuna" : "Desparasitación"} vencida${v.vacuna ? ` (${v.vacuna})` : ""}`,
      detalle: `vencía el ${v.fecha}`,
    });
  }
  for (const h of hallazgos) {
    alertas.push({
      tipo: "hallazgo",
      severidad: "alta",
      texto: `Hallazgo del groomer: ${h.tipo}`,
      detalle: String(h.descripcion),
    });
  }
  if (Number(sinVer.rows[0].n) > 0) {
    alertas.push({
      tipo: "estudio",
      severidad: Number(sinVer.rows[0].alterados) > 0 ? "alta" : "media",
      texto: `${sinVer.rows[0].n} resultado(s) de laboratorio sin revisar`,
      detalle:
        Number(sinVer.rows[0].alterados) > 0
          ? `${sinVer.rows[0].alterados} valor(es) fuera de rango`
          : undefined,
    });
  }

  if (opciones.verSaldo && cliente) {
    const saldo = await db.query<{ total: string }>(
      // El pendiente se calcula POR FACTURA y después se suma: restar
      // los abonos del total agregado haría que Postgres se quejara —y
      // con razón— de una subconsulta correlacionada dentro de un
      // agregado.
      `SELECT COALESCE(sum(f.total_comprobante - COALESCE((
                SELECT sum(aa.monto) FROM vta_abono_aplicaciones aa
                 WHERE aa.comprobante_id = f.id), 0)), 0)::text AS total
         FROM fact_comprobantes f
        WHERE f.receptor_propietario_id = $1 AND f.tipo_comprobante = '01'
          AND f.condicion_venta IN ('02','10')
          AND f.estado IN ('aceptado','aceptado_parcial','enviado','en_cola')`,
      [cliente.id]
    );
    const total = Number(saldo.rows[0].total);
    if (total > 0) {
      alertas.push({
        tipo: "saldo",
        severidad: "media",
        // Con formato de moneda: «El cliente tiene 20510 pendiente» se
        // lee como un numero de referencia, no como plata. El resto de
        // la interfaz muestra colones formateados y esta alerta era la
        // unica que no.
        texto: `El cliente tiene ${new Intl.NumberFormat("es-CR", {
          style: "currency",
          currency: "CRC",
          maximumFractionDigits: 0,
        }).format(total)} pendiente`,
      });
    }
  }

  // --- Medicación activa --------------------------------------------
  //
  // Lo recetado cuya duración no terminó. La duración está en TEXTO
  // ("7 días", "una semana") porque así se guardó siempre, así que se
  // interpreta y se dice cuándo no se pudo: una medicación cuya
  // duración no se entiende se muestra igual, marcada, en vez de
  // desaparecer de la lista.
  const items = await db.query<{
    receta_id: string;
    medicamento: string;
    dosis: string | null;
    frecuencia: string | null;
    duracion: string | null;
    emitido_en: string | null;
  }>(
    // `nombre_impreso` y no el JOIN con `medicamentos` (migracion 117):
    // una linea del 07c puede salir del inventario o ser texto libre, y
    // con el COALESCE viejo todas esas decian "Medicamento".
    //
    // La duracion estructurada gana sobre el texto cuando esta: es la
    // misma informacion, pero no hay que adivinarla.
    `SELECT r.id AS receta_id, i.nombre_impreso AS medicamento,
            i.dosis, i.frecuencia,
            CASE WHEN i.duracion_cantidad IS NOT NULL
                 THEN i.duracion_cantidad || ' ' || i.duracion_unidad
                 ELSE i.duracion END AS duracion,
            COALESCE(r.emitido_en, r.creado_en)::text AS emitido_en
       FROM recetas r
       JOIN receta_items i ON i.receta_id = r.id
      WHERE r.paciente_id = $1 AND r.estado <> 'anulada'
      ORDER BY COALESCE(r.emitido_en, r.creado_en) DESC NULLS LAST, i.orden`,
    [pacienteId]
  );

  const ahora = Date.now();
  const medicacionActiva = items.rows
    .map((i) => {
      const dias = diasDeDuracion(i.duracion);
      const desde = i.emitido_en ? new Date(i.emitido_en).getTime() : null;
      const fin = dias !== null && desde !== null ? desde + dias * 86400000 : null;
      return {
        ...i,
        fecha_fin: fin ? new Date(fin).toISOString().slice(0, 10) : null,
        duracionEstructurada: dias !== null,
        activa: fin === null ? true : fin >= ahora,
      };
    })
    .filter((i) => i.activa)
    .map(({ activa: _activa, ...resto }) => resto);

  // --- Completitud ---------------------------------------------------
  //
  // Los cinco datos BÁSICOS no se recalculan acá: los devuelve
  // `pacientes_datos_basicos_faltantes` (migración 121), la misma
  // función que usan el fichero y la ficha para el aviso de «ficha por
  // completar». Tener la lista escrita dos veces era la forma de que un
  // día el fichero dijera que falta la raza y el expediente que no.
  //
  // Los cuatro de abajo sí son de acá, porque no salen de la fila del
  // paciente: el peso vive en las atenciones, las alergias en el
  // expediente y el cliente es un join.
  const basicos = await db.query<{ faltan: string[] }>(
    `SELECT pacientes_datos_basicos_faltantes($1, $2, $3, $4, $5, $6, $7) AS faltan`,
    [
      paciente.especie ?? null,
      paciente.raza ?? null,
      paciente.raza_id ?? null,
      paciente.sexo ?? null,
      paciente.estado_reproductivo ?? null,
      paciente.fecha_nacimiento ?? null,
      paciente.edad_anios ?? null,
    ]
  );
  const faltan: string[] = [...(basicos.rows[0]?.faltan ?? [])];
  if (!paciente.peso_actual) faltan.push("peso");
  if (!paciente.microchip) faltan.push("microchip");
  if (alergias.length === 0 && !paciente.alergias) faltan.push("alergias");
  if (!cliente) faltan.push("cliente");

  const total = 9;
  const completitud = {
    porcentaje: Math.round(((total - faltan.length) / total) * 100),
    faltan,
  };

  return {
    paciente,
    cliente,
    alertas: alertas.sort(
      (a, b) =>
        ["alta", "media", "baja"].indexOf(a.severidad) -
        ["alta", "media", "baja"].indexOf(b.severidad)
    ),
    problemas,
    alergias,
    medicacionActiva,
    completitud,
    pesoActual: paciente.peso_actual ? Number(paciente.peso_actual) : null,
  };
}

export interface EventoHistoria {
  tipo: string;
  fecha: string;
  titulo: string;
  detalle: string | null;
  medico: string | null;
  referencia_id: string;
  /**
   * Cargado de la cartilla, no aplicado en la clínica.
   *
   * La pestaña y la línea de tiempo lo muestran: una vacuna que la
   * clínica aplicó y una que el cliente dice que le pusieron en otro
   * lado no valen lo mismo, y el que lee el expediente tiene que poder
   * distinguirlas.
   *
   * EL CERTIFICADO DE VACUNAS TODAVÍA NO EXISTE (informado el
   * 2026-11-27). Cuando se construya, esta marca es la que tiene que
   * imprimir: un certificado que presenta como aplicada en la clínica
   * una vacuna cargada de la cartilla es un documento falso.
   */
  historico: boolean;
  /**
   * El agente y el medico del caso, cuando el evento es un caso.
   *
   * Los usa `rutaDelCaso` en el frontend para decidir a donde lleva el
   * clic: el medico tratante va a su area de trabajo —y esa ruta
   * necesita el agente— y el resto a la vista de administracion.
   */
  caso_agente_id?: string | null;
  caso_medico_id?: string | null;
  /**
   * EL DIAGNÓSTICO DEL EVENTO, cuando lo hay.
   *
   * La lista de la línea de tiempo lo muestra debajo del motivo
   * (pedido del 11 de diciembre): «motivo, una o dos líneas del
   * detalle, diagnóstico si hay». Sale de `exp_diagnosticos` —la lista
   * real, con el definitivo primero— y cae en `atenciones.evaluacion`
   * cuando nadie codificó un diagnóstico pero el médico sí escribió la
   * A del SOAP. En un caso de Vetline Ai es el diagnóstico final.
   */
  /**
   * EL EVENTO TODAVIA NO ES DEFINITIVO: esta registrado dentro de una
   * atencion que sigue abierta.
   *
   * Pedido del 11 de diciembre, despues de que Miguel registrara una
   * vacuna en una atencion y no la viera en la pestana Vacunas. No era
   * perdida de dato —estaba guardada en `exp_atencion_items`— pero el
   * expediente decia que no existia, que para quien lo lee es lo
   * mismo.
   *
   * Lo que cuelga de una atencion abierta no esta en la bitacora del
   * CRM: esa fila se escribe al CERRAR. Asi que se arma aca, en la
   * lectura, y se marca. Dos consecuencias que son justamente lo
   * pedido: la proxima dosis y los avisos se siguen fijando al cerrar
   * —no se toca nada de eso—, y si la atencion se descarta, el evento
   * desaparece solo, porque desaparece el item.
   */
  en_atencion_en_curso?: boolean;
  /** La atencion abierta de la que cuelga, para poder ir hacia ella. */
  atencion_id?: string | null;
  diagnostico?: string | null;
  /**
   * DE QUÉ SISTEMA VINO el registro, o `null` si nació en Vetline.
   *
   * Es lo que dibuja la etiqueta «Digital Vet» en la lista. No se
   * deriva de la fecha ni de que falten campos: lo dice la columna
   * `origen_sistema` del registro de origen, que es el único dato que
   * no se puede equivocar.
   */
  origen_sistema?: string | null;
}

/**
 * LA LÍNEA DE TIEMPO DEL PACIENTE — ahora LEE DE LA TABLA DEL CRM.
 *
 * Hasta el prompt 03 esto era un `UNION ALL` sobre las tablas de origen.
 * Funcionaba, pero dejaba DOS historias del mismo paciente: esta y la
 * del CRM. Dos historias que pueden divergir son peores que una
 * incompleta, porque nadie sabe cuál mirar.
 *
 * Ahora hay una sola tabla de eventos —`crm_interacciones`— y esta
 * función la filtra por la mascota. El DETALLE no está en el evento (el
 * evento nunca copia el contenido del origen): se resuelve leyendo el
 * registro referenciado, que es exactamente lo que el prompt 03 pide.
 * De ahí los `LEFT JOIN` por tabla de origen.
 *
 * Los nombres de tipo que la pantalla del expediente ya usaba —`visita`,
 * `vacuna`, `documento`…— se mantienen: el CRM los llama de otra forma
 * porque habla de la relación con el cliente, no del expediente. La
 * traducción vive acá, en un solo lugar.
 */
const TIPO_CRM_A_EXPEDIENTE: Record<string, string> = {
  atencion_cerrada: "visita",
  vacuna_aplicada: "vacuna",
  desparasitacion: "desparasitacion",
  // La limpieza dental, desde la migración 314. Tiene pestaña propia y
  // no cae en «desparasitación»: es un procedimiento con anestesia.
  limpieza_dental: "limpieza_dental",
  receta_emitida: "receta",
  estudio_laboratorio: "laboratorio",
  grooming: "grooming",
  documento_adjunto: "documento",
  consentimiento_firmado: "consentimiento",
  caso_abierto: "caso",
  // EL CAMBIO DE DUEÑO (secciones 5 y 6 del prompt de colas). No tiene
  // pestaña propia a propósito: es un evento raro y administrativo, y
  // una pestaña que casi siempre está vacía es una pestaña que estorba.
  // Aparece en «Línea de tiempo» y en el selector de tipo.
  //
  // Y TIENE QUE ESTAR EN ESTA TABLA, no solo en el catálogo de la base:
  // `lineaDeTiempo` filtra por `i.tipo = ANY(...)` usando las claves de
  // acá, así que un tipo ausente NO SE VE —sin error, sin log y sin
  // nada que falle—.
  dueno_cambiado: "dueno",
  // LA VALIDACIÓN CON IA DE LA RECETA cae en la pestaña «Prescripciones»
  // y no en una propia: lo que pasó es sobre una receta, y quien busca
  // «qué se le recetó y qué se revisó» mira ahí.
  receta_validada: "receta",
};

const TIPO_EXPEDIENTE_A_CRM: Record<string, string[]> = {
  visita: ["atencion_cerrada"],
  vacuna: ["vacuna_aplicada"],
  desparasitacion: ["desparasitacion"],
  limpieza_dental: ["limpieza_dental"],
  receta: ["receta_emitida", "receta_validada"],
  laboratorio: ["estudio_laboratorio"],
  grooming: ["grooming"],
  documento: ["documento_adjunto"],
  consentimiento: ["consentimiento_firmado"],
  caso: ["caso_abierto"],
  dueno: ["dueno_cambiado"],
};

/**
 * LA FECHA DE UN EVENTO SALE DE SU ORIGEN, NO DE LA BITÁCORA.
 *
 * `crm_interacciones.ocurrido_en` es una foto del momento en que se
 * creó el evento, y una foto se queda vieja. Peor: para todo lo que se
 * importó, la foto quedó a MEDIANOCHE UTC, que en Costa Rica es el día
 * anterior a las 18:00. Medido en producción el 11 de diciembre:
 * **3 184 de 3 198** eventos de preventivo de Medicavet están a
 * medianoche UTC, y los 3 184 se dibujan un día antes del día que
 * tienen guardado.
 *
 * Es lo que Miguel vio en Molly (expediente 1157): la vacuna Canigen
 * Puppy decía «07 feb 2022» y la consulta «08 feb 2022». Las dos son
 * del 8: `cuidados_preventivos.fecha_aplicacion` dice `2022-02-08`. Lo
 * que fallaba era el dibujo, no el dato.
 *
 * Y fallaba SOLO en los preventivos porque el 10 de diciembre esto se
 * arregló **para una rama y no para las demás**: la atención ya leía
 * `at.creado_en` y el resto seguía con la foto. De ahí que en la misma
 * pantalla una cosa dijera 8 y la otra 7.
 *
 * Ahora la fecha sale del origen para TODOS los tipos, en un solo
 * lugar, usado por el SELECT, por los filtros y por el orden —tres
 * copias de esta expresión serían tres respuestas a «de cuándo es este
 * evento»—.
 *
 * LAS FECHAS DE CALENDARIO SE PLANTAN AL MEDIODÍA DE LA CLÍNICA.
 * `fecha_aplicacion` y `fecha_documento` son `date`: no tienen hora y
 * no tienen zona. Convertirlas con `::timestamptz` las pone a
 * medianoche de la zona de la sesión, que es volver a crear el mismo
 * defecto. Al mediodía no hay corrimiento posible: ni doce horas para
 * atrás ni doce para adelante cambian el día.
 *
 * `exp_estudios_lab.fecha_solicitud` SÍ es `timestamptz`, y sus 1 440
 * filas importadas están a medianoche UTC: ese dato hay que
 * normalizarlo en la base, y hasta entonces esta lectura muestra lo
 * que hay. Leerlo del origen igual sirve: el día que se corrija, se ve
 * corregido acá sin tocar nada.
 */
const FECHA_DEL_EVENTO = `COALESCE(
              at.creado_en,
              (cp.fecha_aplicacion + time '12:00') AT TIME ZONE te_z.zona_horaria,
              (ar.fecha_documento + time '12:00') AT TIME ZONE te_z.zona_horaria,
              gr.fecha,
              rec.emitido_en,
              el.fecha_solicitud,
              cons.firmado_en,
              ca.creado_en,
              i.ocurrido_en
            )`;

export async function lineaDeTiempo(
  db: PoolClient,
  pacienteId: string,
  filtros: { tipo?: string; desde?: string; hasta?: string; medicoId?: string; limite?: number } = {}
): Promise<EventoHistoria[]> {
  const limite = Math.min(Math.max(filtros.limite ?? 200, 1), 1000);
  const tiposCrm = filtros.tipo ? TIPO_EXPEDIENTE_A_CRM[filtros.tipo] ?? [filtros.tipo] : null;

  const r = await db.query<EventoHistoria & { tipo_crm: string }>(
    `SELECT i.tipo AS tipo_crm,
            -- LA FECHA SALE DEL ORIGEN, igual que el titulo de abajo.
            --
            -- i.ocurrido_en es una foto del momento en que se creo el
            -- evento, y una foto se queda vieja: al cargar el historial
            -- completo de Digital Vet se corrigio la fecha de las 4 354
            -- atenciones —estaban en medianoche UTC y se veian un dia
            -- antes— y la linea de tiempo siguio mostrando la vieja.
            -- Miguel lo vio en Rio: «06 sept» en la linea y «07 sept»
            -- adentro.
            --
            -- crm_interacciones no se puede actualizar —hay un trigger
            -- que lo prohibe, y esta bien que lo haya: es la bitacora—,
            -- asi que la correccion va donde corresponde: en la LECTURA.
            -- Una sola fuente para la fecha de una atencion, que es la
            -- atencion.
            -- OJO CON EL ALIAS: la atencion es at; ci son las CITAS.
            -- CITAS. La primera version decia ci.creado_en, que no
            -- existe, y la consulta entera fallaba: la linea de tiempo
            -- quedaba VACIA en los cuatro pacientes que probe. Un alias
            -- equivocado no se ve leyendo, se ve corriendo.
            ${FECHA_DEL_EVENTO} AS fecha,
            -- EL TÍTULO: el del origen cuando el origen lo tiene mejor
            -- que el resumen del evento, y la etiqueta del catálogo
            -- cuando no.
            COALESCE(
              CASE i.tipo
                -- EL MOTIVO DE LA ATENCIÓN MANDA, y recién hoy.
                --
                -- Decía ci.motivo_consulta, que es el de la CITA. Una
                -- atención importada no tiene cita, así que las 4 354
                -- de Digital Vet caían en i.resumen —«Consulta
                -- cerrada»— aunque la atención sí tuviera su motivo
                -- escrito. atenciones.motivo_consulta existe desde el
                -- 07c y esta consulta no lo miraba.
                WHEN 'atencion_cerrada' THEN COALESCE(
                  NULLIF(btrim(at.motivo_consulta), ''),
                  NULLIF(btrim(ci.motivo_consulta), ''),
                  'Consulta'
                )
                WHEN 'vacuna_aplicada' THEN COALESCE(cp.vacuna, 'Vacuna')
                WHEN 'desparasitacion' THEN COALESCE(cp.producto_desparasitacion, 'Desparasitación')
                WHEN 'limpieza_dental' THEN 'Limpieza dental'
                WHEN 'receta_emitida' THEN 'Prescripción'
                WHEN 'estudio_laboratorio' THEN COALESCE(el.tipo_estudio, 'Laboratorio')
                WHEN 'grooming' THEN 'Grooming'
                WHEN 'documento_adjunto' THEN COALESCE(ar.tipo_documento, 'Documento')
                WHEN 'consentimiento_firmado' THEN COALESCE(cons.titulo, 'Consentimiento')
                WHEN 'caso_abierto' THEN COALESCE(ca.motivo, 'Caso de Vetline Ai')
                -- El cambio de dueño es el único cuyo título SÍ sale del
                -- evento: lo que pasó es el cambio en sí, y el registro
                -- de origen no tiene una frase mejor que «Pasó de X a
                -- Y». El COALESCE de abajo ya cae en el resumen, pero
                -- queda explícito para que se lea.
                WHEN 'dueno_cambiado' THEN i.resumen
              END,
              i.resumen, te.etiqueta
            ) AS titulo,
            -- EL DETALLE: se lee del origen. El evento no lo copia, y
            -- por eso una nota corregida se ve corregida también acá.
            CASE i.tipo
              WHEN 'atencion_cerrada' THEN at.nota_medica
              WHEN 'vacuna_aplicada' THEN
                CASE WHEN cp.lote IS NOT NULL THEN 'lote ' || cp.lote ELSE NULL END
              WHEN 'desparasitacion' THEN cp.subtipo_desparasitacion
              -- LA PRÓXIMA Y LA MARCA «probable», que es lo que Miguel
              -- pidió ver: la limpieza existió —hay un cargo de venta—
              -- pero a qué mascota fue lo dedujo una regla, no una
              -- persona. Sin decirlo, una limpieza deducida se lee igual
              -- que una que el médico registró mirando al animal.
              WHEN 'limpieza_dental' THEN NULLIF(concat_ws(' · ',
                'próxima: ' || cp.fecha_proxima_recomendada,
                CASE WHEN cp.confianza = 'probable' THEN 'probable' END
              ), '')
              WHEN 'receta_emitida' THEN
                (SELECT string_agg(COALESCE(m.nombre, 'ítem'), ', ')
                   FROM receta_items ri LEFT JOIN medicamentos m ON m.id = ri.medicamento_id
                  WHERE ri.receta_id = i.origen_id)
              WHEN 'estudio_laboratorio' THEN
                (SELECT count(*) || ' resultado(s), ' ||
                        count(*) FILTER (WHERE lr.bandera IS NOT NULL AND lr.bandera <> 'normal')
                        || ' fuera de rango'
                   FROM exp_lab_resultados lr WHERE lr.estudio_id = i.origen_id)
              WHEN 'grooming' THEN gr.observaciones
              WHEN 'documento_adjunto' THEN COALESCE(ar.descripcion, ar.nombre_archivo)
              WHEN 'consentimiento_firmado' THEN 'firmado por ' || cons.firmante_nombre
              WHEN 'caso_abierto' THEN ca.diagnostico_final
              -- El motivo del cambio, que es lo que alguien va a querer
              -- saber al verlo.
              WHEN 'dueno_cambiado' THEN i.nota
            END AS detalle,
            per.nombre AS medico,
            COALESCE(i.origen_id, i.id) AS referencia_id,
            COALESCE(cp.historico, false) AS historico,
            -- EL AGENTE Y EL MEDICO DEL CASO, para decidir a donde
            -- lleva el clic (ver rutaDelCaso en el frontend). El
            -- medico tratante va a su area de trabajo, y esa ruta
            -- necesita el agente; sin estos dos datos la pantalla solo
            -- podia mandar a todos a la vista de administracion.
            ca.agente_id AS caso_agente_id,
            ca.medico_id AS caso_medico_id,
            -- EL DIAGNÓSTICO, para que la lista diga de qué se trató
            -- sin abrir la consulta. El definitivo va primero: si hay
            -- uno presuntivo y uno definitivo, el que resume el día es
            -- el segundo.
            CASE i.tipo
              WHEN 'atencion_cerrada' THEN COALESCE(
                (SELECT string_agg(dx.descripcion, '; '
                          ORDER BY (dx.tipo = 'definitivo') DESC, dx.creado_en)
                   FROM exp_diagnosticos dx WHERE dx.atencion_id = at.id),
                NULLIF(btrim(at.evaluacion), '')
              )
              WHEN 'caso_abierto' THEN NULLIF(btrim(ca.diagnostico_final), '')
            END AS diagnostico,
            -- DE DÓNDE SALIÓ EL REGISTRO. Las cuatro tablas que tienen
            -- la columna; el resto de los eventos no se importaron
            -- nunca y dan NULL, que es lo correcto.
            COALESCE(at.origen_sistema, cp.origen_sistema, el.origen_sistema, rec.origen_sistema)
              AS origen_sistema
       FROM crm_interacciones i
       JOIN crm_tipos_evento te ON te.codigo = i.tipo
       -- La zona de la clinica, para plantar al mediodia las fechas
       -- que son de calendario. El alias NO es t: ya hay un te.
       JOIN tenants te_z ON te_z.id = i.tenant_id
       LEFT JOIN personas per ON per.id = i.persona_id
       LEFT JOIN atenciones at ON i.tipo = 'atencion_cerrada' AND at.id = i.origen_id
       LEFT JOIN citas ci ON ci.id = at.cita_id
       LEFT JOIN cuidados_preventivos cp
              ON i.tipo IN ('vacuna_aplicada', 'desparasitacion') AND cp.id = i.origen_id
       LEFT JOIN exp_estudios_lab el ON i.tipo = 'estudio_laboratorio' AND el.id = i.origen_id
       LEFT JOIN exp_grooming gr ON i.tipo = 'grooming' AND gr.id = i.origen_id
       LEFT JOIN archivos ar ON i.tipo = 'documento_adjunto' AND ar.id = i.origen_id
       LEFT JOIN exp_consentimientos cons
              ON i.tipo = 'consentimiento_firmado' AND cons.id = i.origen_id
       LEFT JOIN casos ca ON i.tipo = 'caso_abierto' AND ca.id = i.origen_id
       LEFT JOIN recetas rec
              ON i.tipo IN ('receta_emitida', 'receta_validada') AND rec.id = i.origen_id
      WHERE i.paciente_id = $1
        AND i.tipo = ANY($2::varchar[])
        -- SE FILTRA Y SE ORDENA POR LA FECHA QUE SE VE.
        --
        -- Arriba la fecha pasó a salir de la atención, porque
        -- i.ocurrido_en es una foto vieja; acá seguía filtrando y
        -- ordenando por la foto. Con el historial de Digital Vet
        -- cargado eso deja la lista desordenada —una consulta de 2019
        -- entre las de 2024— y hace que «Desde el 1 de enero» esconda
        -- consultas que la pantalla fecha dentro del rango.
        AND ($3::date IS NULL OR ${FECHA_DEL_EVENTO} >= $3::date)
        AND ($4::date IS NULL OR ${FECHA_DEL_EVENTO} < $4::date + interval '1 day')
        AND ($5::uuid IS NULL OR i.persona_id = $5::uuid)
      -- SE REPITE LA EXPRESION, no se usa el alias.
      --
      -- Decia ORDER BY fecha DESC y Postgres lo resolvio contra la
      -- columna fecha de exp_grooming, que entra por un LEFT JOIN de
      -- esta misma consulta: la lista salia casi ordenada y con una
      -- visita del 27 de noviembre metida entre las del 29. Un alias
      -- que choca con una columna de entrada no da error, da otro
      -- orden.
      ORDER BY ${FECHA_DEL_EVENTO} DESC, i.creado_en DESC
      LIMIT ${limite}`,
    [
      pacienteId,
      tiposCrm ?? Object.keys(TIPO_CRM_A_EXPEDIENTE),
      filtros.desde ?? null,
      filtros.hasta ?? null,
      filtros.medicoId ?? null,
    ]
  );

  // EL MAPEO ES EXPLÍCITO, así que una columna nueva en el SELECT no
  // llega sola: hay que agregarla acá. Me costó una vuelta de
  // diagnóstico con el fix del enlace al caso —la columna estaba en la
  // consulta y llegaba `undefined` al navegador—, y queda dicho para el
  // que agregue la próxima.
  const definitivos: EventoHistoria[] = r.rows.map((e) => ({
    tipo: TIPO_CRM_A_EXPEDIENTE[e.tipo_crm] ?? e.tipo_crm,
    fecha: e.fecha,
    titulo: e.titulo,
    detalle: e.detalle,
    medico: e.medico,
    referencia_id: e.referencia_id,
    historico: Boolean(e.historico),
    caso_agente_id: e.caso_agente_id ?? null,
    caso_medico_id: e.caso_medico_id ?? null,
    diagnostico: e.diagnostico ?? null,
    origen_sistema: e.origen_sistema ?? null,
  }));

  // LO QUE CUELGA DE UNA ATENCION ABIERTA, que todavia no esta en la
  // bitacora. Se suma aca y se ordena con el resto.
  const enCurso = await eventosDeAtencionesAbiertas(db, pacienteId, tiposCrm);
  if (enCurso.length === 0) return definitivos;

  return [...enCurso, ...definitivos].sort(
    (a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
  );
}

/**
 * LOS EVENTOS DE UNA ATENCION QUE SIGUE ABIERTA.
 *
 * No salen de `crm_interacciones` porque ahi todavia no estan: esa
 * bitacora se escribe al cerrar. Salen de donde el dato YA esta
 * guardado —`exp_atencion_items` para los preventivos, `recetas` en
 * borrador para la prescripcion— y se marcan `en_atencion_en_curso`.
 *
 * Los estudios de laboratorio NO entran aca: esos si escriben su
 * evento al registrarse, asi que ya aparecian. Agregarlos los
 * duplicaria.
 */
async function eventosDeAtencionesAbiertas(
  db: PoolClient,
  pacienteId: string,
  tiposCrm: string[] | null
): Promise<EventoHistoria[]> {
  // El filtro de tipo de la pantalla se respeta: si alguien esta
  // mirando «Vacunas», no le aparece la receta en borrador.
  const quiere = (tipoCrm: string): boolean => tiposCrm === null || tiposCrm.includes(tipoCrm);

  const eventos: EventoHistoria[] = [];

  if (quiere("vacuna_aplicada") || quiere("desparasitacion")) {
    const r = await db.query<{
      id: string;
      atencion_id: string;
      preventivo_tipo: string;
      nombre: string | null;
      subtipo: string | null;
      proxima: string | null;
      fecha: string;
      medico: string | null;
    }>(
      `SELECT i.id, i.atencion_id, i.preventivo_tipo,
              i.preventivo_nombre AS nombre, i.preventivo_subtipo AS subtipo,
              i.preventivo_proxima::text AS proxima,
              a.creado_en AS fecha, per.nombre AS medico
         FROM exp_atencion_items i
         JOIN atenciones a ON a.id = i.atencion_id
         LEFT JOIN personas per ON per.id = a.medico_id
        WHERE a.paciente_id = $1
          AND a.estado <> 'cerrada'
          AND i.preventivo_tipo IS NOT NULL
        ORDER BY i.creado_en`,
      [pacienteId]
    );
    for (const f of r.rows) {
      const tipoCrm = f.preventivo_tipo === "vacunacion" ? "vacuna_aplicada" : "desparasitacion";
      if (!quiere(tipoCrm)) continue;
      eventos.push({
        tipo: TIPO_CRM_A_EXPEDIENTE[tipoCrm],
        fecha: f.fecha,
        titulo: f.nombre ?? (f.preventivo_tipo === "vacunacion" ? "Vacuna" : "Desparasitación"),
        detalle: f.subtipo,
        medico: f.medico,
        referencia_id: f.id,
        historico: false,
        en_atencion_en_curso: true,
        atencion_id: f.atencion_id,
        diagnostico: null,
        origen_sistema: null,
      });
    }
  }

  if (quiere("receta_emitida")) {
    const r = await db.query<{
      id: string;
      atencion_id: string;
      fecha: string;
      medico: string | null;
      medicamentos: string | null;
    }>(
      `SELECT rec.id, rec.atencion_id, a.creado_en AS fecha, per.nombre AS medico,
              (SELECT string_agg(COALESCE(ri.nombre_impreso, 'ítem'), ', ' ORDER BY ri.orden)
                 FROM receta_items ri WHERE ri.receta_id = rec.id) AS medicamentos
         FROM recetas rec
         JOIN atenciones a ON a.id = rec.atencion_id
         LEFT JOIN personas per ON per.id = a.medico_id
        WHERE a.paciente_id = $1
          AND a.estado <> 'cerrada'
          AND rec.estado = 'borrador'
          -- Una receta sin una sola linea no es una receta: es un
          -- cascaron que se crea al abrir el panel. Mostrarla seria
          -- anunciar una prescripcion que no existe.
          AND EXISTS (SELECT 1 FROM receta_items ri WHERE ri.receta_id = rec.id)`,
      [pacienteId]
    );
    for (const f of r.rows) {
      eventos.push({
        tipo: "receta",
        fecha: f.fecha,
        titulo: "Prescripción",
        detalle: f.medicamentos,
        medico: f.medico,
        referencia_id: f.id,
        historico: false,
        en_atencion_en_curso: true,
        atencion_id: f.atencion_id,
        diagnostico: null,
        origen_sistema: null,
      });
    }
  }

  return eventos;
}

/**
 * BÚSQUEDA POR PALABRA dentro de toda la historia del paciente.
 *
 * Busca en la consulta entera —motivo, anamnesis, examen, nota,
 * evaluación, plan e indicaciones—, en los diagnósticos, en las
 * adendas, en los nombres de los medicamentos recetados, en los
 * analitos de laboratorio, en las observaciones y hallazgos de grooming
 * y en las descripciones de los documentos. Lo importado entra por el
 * mismo camino: Digital Vet escribe en esos mismos campos. Es `ILIKE` con `unaccent` y no trigramas: acá se busca una
 * palabra que el médico sabe que escribió ("vómito", "carprofeno"), no
 * un nombre mal tipeado.
 */
export async function buscarEnHistoria(
  db: PoolClient,
  pacienteId: string,
  texto: string
): Promise<Array<{ tipo: string; fecha: string; donde: string; fragmento: string; referencia_id: string }>> {
  const q = texto.trim();
  if (q.length < 2) return [];

  const r = await db.query<{
    tipo: string;
    fecha: string;
    donde: string;
    fragmento: string;
    referencia_id: string;
  }>(
    `WITH patron AS (SELECT '%' || inmutable_unaccent(lower($2)) || '%' AS p)
     -- LA CONSULTA ENTERA, NO SOLO LA NOTA (11 de diciembre).
     --
     -- Buscaba únicamente en nota_medica. Para lo importado alcanzaba
     -- —Digital Vet trae todo junto en la nota— pero una consulta
     -- escrita en Vetline reparte el texto en siete campos, y buscar
     -- «carprofeno» no encontraba la consulta donde el carprofeno
     -- estaba en el PLAN. El buscador decía «0 coincidencias» sobre un
     -- expediente que sí lo decía.
     --
     -- El fragmento se recorta alrededor de lo encontrado en vez de
     -- devolver el chorizo entero: con el texto unido de siete campos,
     -- mostrar todo es no mostrar nada.
     SELECT 'visita' AS tipo, a.creado_en AS fecha, 'la consulta' AS donde,
            substring(
              txt.t
              FROM greatest(1, strpos(inmutable_unaccent(lower(txt.t)),
                                      inmutable_unaccent(lower($2))) - 60)
              FOR 180
            ) AS fragmento,
            a.id AS referencia_id
       FROM atenciones a
       CROSS JOIN LATERAL (
         SELECT concat_ws(' · ',
                  NULLIF(btrim(a.motivo_consulta), ''),
                  NULLIF(btrim(a.anamnesis), ''),
                  NULLIF(btrim(a.examen_general), ''),
                  NULLIF(btrim(a.nota_medica), ''),
                  NULLIF(btrim(a.evaluacion), ''),
                  NULLIF(btrim(a.plan_tratamiento), ''),
                  NULLIF(btrim(a.indicaciones_cliente), '')) AS t
       ) txt, patron
      WHERE a.paciente_id = $1 AND inmutable_unaccent(lower(txt.t)) LIKE patron.p
     UNION ALL
     -- EL DIAGNÓSTICO TAMBIÉN SE BUSCA. Es lo primero que alguien
     -- escribe cuando quiere saber «¿cuándo tuvo esto?».
     SELECT 'diagnostico', a.creado_en, 'diagnóstico ' || dx.tipo, dx.descripcion, a.id
       FROM exp_diagnosticos dx
       JOIN atenciones a ON a.id = dx.atencion_id, patron
      WHERE a.paciente_id = $1 AND inmutable_unaccent(lower(dx.descripcion)) LIKE patron.p
     UNION ALL
     SELECT 'adenda', ad.creado_en, 'adenda: ' || ad.motivo, ad.texto, ad.atencion_id
       FROM exp_adendas ad
       JOIN atenciones a ON a.id = ad.atencion_id, patron
      WHERE a.paciente_id = $1 AND inmutable_unaccent(lower(ad.texto)) LIKE patron.p
     UNION ALL
     SELECT 'receta', COALESCE(rec.emitido_en, rec.creado_en), 'prescripción',
            COALESCE(m.nombre, i.nombre_impreso, '') || ' ' || COALESCE(i.dosis, ''), rec.id
       FROM recetas rec
       JOIN receta_items i ON i.receta_id = rec.id
       LEFT JOIN medicamentos m ON m.id = i.medicamento_id, patron
      WHERE rec.paciente_id = $1
        -- EL NOMBRE IMPRESO TAMBIEN. Una linea que sale del inventario
        -- no tiene medicamento_id —tiene presentacion_id— asi que
        -- mirar solo el catalogo de medicamentos la dejaba invisible:
        -- buscar «carprofeno» no encontraba la receta donde estaba el
        -- carprofeno. nombre_impreso es lo que se guarda y lo que se
        -- imprime, venga de donde venga la linea.
        AND (inmutable_unaccent(lower(COALESCE(m.nombre, ''))) LIKE patron.p
             OR inmutable_unaccent(lower(COALESCE(i.nombre_impreso, ''))) LIKE patron.p
             OR inmutable_unaccent(lower(COALESCE(i.observaciones, ''))) LIKE patron.p)
     UNION ALL
     SELECT 'laboratorio', COALESCE(e.fecha_resultado, e.fecha_solicitud),
            e.tipo_estudio || ' · ' || res.analito_texto,
            COALESCE(res.valor::text, res.valor_texto, '') || ' ' || COALESCE(res.unidad, ''), e.id
       FROM exp_estudios_lab e
       JOIN exp_lab_resultados res ON res.estudio_id = e.id, patron
      WHERE e.paciente_id = $1 AND inmutable_unaccent(lower(res.analito_texto)) LIKE patron.p
     UNION ALL
     SELECT 'grooming', g.fecha, 'grooming', COALESCE(g.observaciones, ''), g.id
       FROM exp_grooming g, patron
      WHERE g.paciente_id = $1 AND inmutable_unaccent(lower(COALESCE(g.observaciones,''))) LIKE patron.p
     UNION ALL
     SELECT 'hallazgo', h.creado_en, 'hallazgo del groomer: ' || h.tipo, h.descripcion, h.grooming_id
       FROM exp_grooming_hallazgos h, patron
      WHERE h.paciente_id = $1 AND inmutable_unaccent(lower(h.descripcion)) LIKE patron.p
     UNION ALL
     SELECT 'documento', COALESCE(ar.fecha_documento::timestamptz, ar.creado_en),
            COALESCE(ar.tipo_documento, 'documento'),
            COALESCE(ar.descripcion, ar.nombre_archivo), ar.id
       FROM archivos ar, patron
      WHERE ar.paciente_id = $1
        AND (inmutable_unaccent(lower(COALESCE(ar.descripcion,''))) LIKE patron.p
             OR inmutable_unaccent(lower(ar.nombre_archivo)) LIKE patron.p)
     UNION ALL
     SELECT 'problema', p.creado_en, 'lista de problemas', p.descripcion, p.id
       FROM exp_problemas p, patron
      WHERE p.paciente_id = $1 AND inmutable_unaccent(lower(p.descripcion)) LIKE patron.p
      ORDER BY fecha DESC
      LIMIT 100`,
    [pacienteId, q]
  );
  return r.rows;
}

/** Peso y signos vitales en el tiempo, para los gráficos de evolución. */
export async function evolucion(db: PoolClient, pacienteId: string) {
  const r = await db.query(
    `SELECT a.creado_en AS fecha, a.peso, a.temperatura, per.nombre AS medico
       FROM atenciones a
       LEFT JOIN personas per ON per.id = a.medico_id
      WHERE a.paciente_id = $1 AND (a.peso IS NOT NULL OR a.temperatura IS NOT NULL)
      ORDER BY a.creado_en`,
    [pacienteId]
  );
  return r.rows;
}

export interface FichaRacial {
  raza: string | null;
  especie: string;
  /** El texto de la sección del documento, tal como está escrito. */
  texto: string | null;
  coincidio: boolean;
  /** Si la sección agrupa varias razas, se dice. */
  seccionAgrupada: boolean;
  motivo: string | null;
}

/**
 * LA FICHA RACIAL sale del DOCUMENTO de la base de conocimiento, nunca
 * de un texto escrito a mano acá.
 *
 * Reusa `seleccionarSeccionRaza`, el mismo selector que arma el bloque
 * racial de un caso de Vetline Ai, y el mapeo explícito de
 * `razas_alias_documento`. Si la raza no tiene cobertura, se dice; si la
 * sección agrupa varias razas, se dice; y en mestizo o raza desconocida
 * NO se muestra nada — inventar predisposiciones de un mestizo es
 * exactamente el error que este diseño evita.
 */
export async function fichaRacial(db: PoolClient, pacienteId: string): Promise<FichaRacial> {
  const p = await db.query<{ especie: string; raza: string | null; raza_id: string | null }>(
    `SELECT pa.especie, COALESCE(r.nombre, pa.raza) AS raza, pa.raza_id
       FROM pacientes pa LEFT JOIN razas r ON r.id = pa.raza_id
      WHERE pa.id = $1`,
    [pacienteId]
  );
  if (p.rows.length === 0) throw new Error("Ese paciente no existe.");
  const { especie, raza, raza_id } = p.rows[0];

  const esMestizo =
    !raza ||
    /mestiz|criollo|desconocid|mixto|sin raza/i.test(raza) ||
    raza.trim() === "";
  if (esMestizo) {
    return {
      raza,
      especie,
      texto: null,
      coincidio: false,
      seccionAgrupada: false,
      motivo:
        "El paciente es mestizo o no tiene raza registrada. Las predisposiciones raciales no aplican, y mostrar las de alguna raza elegida al azar sería inventar un dato clínico.",
    };
  }

  const doc = await db.query<{ id: string; contenido_texto: string | null }>(
    `SELECT id, contenido_texto FROM documentos_conocimiento
      WHERE nombre = $1 AND estado = 'activo' LIMIT 1`,
    [NOMBRE_DOCUMENTO_PREDISPOSICIONES]
  );
  if (!doc.rows[0]?.contenido_texto) {
    return {
      raza,
      especie,
      texto: null,
      coincidio: false,
      seccionAgrupada: false,
      motivo:
        "El documento de predisposiciones raciales no está cargado en esta instalación, así que no hay de dónde leerlas.",
    };
  }

  // El mapeo explícito: qué sección del documento corresponde a esta
  // raza, cargado en `razas_alias_documento`.
  const alias = raza_id
    ? await db.query<{ titulo_seccion: string; nota: string | null }>(
        `SELECT titulo_seccion, nota FROM razas_alias_documento
          WHERE raza_id = $1 AND documento_id = $2`,
        [raza_id, doc.rows[0].id]
      )
    : null;

  const resultado = seleccionarSeccionRaza(
    doc.rows[0].contenido_texto,
    // El selector del documento mapea 'Canino' → "PERROS" con la clave
    // exacta: un paciente guardado como 'canino' no coincidiría y la
    // ficha diría "sin cobertura" sobre una raza que sí está.
    normalizarEspecie(especie),
    raza,
    alias?.rows[0]?.titulo_seccion ?? null,
    alias?.rows[0]?.nota ?? null
  );

  // SOLO LAS PREDISPOSICIONES (revisión del 2026-11-30, §1): ni el
  // encabezado del documento —que es para el agente— ni los datos
  // generales de la raza, que el médico ya tiene en la ficha.
  const predisposiciones = resultado.coincidio
    ? soloPredisposiciones(resultado.bloque)
    : null;

  return {
    raza,
    especie,
    texto: predisposiciones,
    coincidio: resultado.coincidio && predisposiciones !== null,
    seccionAgrupada: !!alias?.rows[0]?.nota,
    motivo: !resultado.coincidio
      ? `El documento de predisposiciones no tiene una sección para ${raza}. No se muestra nada en vez de mostrar la de una raza parecida.`
      : predisposiciones === null
        ? `La sección de ${raza} del documento no tiene predisposiciones registradas.`
        : (alias?.rows[0]?.nota ?? null),
  };
}
