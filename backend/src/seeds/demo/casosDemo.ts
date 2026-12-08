// =====================================================================
// CASOS CLÍNICOS DE LA CLÍNICA DE DEMOSTRACIÓN
//
// El área de trabajo de la Dra. Demo abría bien y sus nueve agentes
// estaban ahí, pero todas las tarjetas decían «0 casos activos». Un
// copiloto clínico sin un solo caso no se puede mostrar.
//
// ---------------------------------------------------------------------
// NO SE LLAMA AL MODELO
// ---------------------------------------------------------------------
//
// Los casos se escriben directo: motivo, mensajes del médico y
// respuestas. **El `dashboard_cache` queda en NULL a propósito**, que es
// el estado válido de «todavía no se generó». Dos razones:
//
//   1. Generar catorce tableros consumiría crédito de IA de verdad.
//   2. En la demostración conviene: se abre un caso, se aprieta generar
//      y se ve al agente trabajar con datos reales. Un tablero ya hecho
//      no demuestra nada.
//
// Las respuestas escritas acá son texto de demostración, cortas y
// plausibles, no salida de un modelo. Quien las lea en la base tiene que
// poder darse cuenta, por eso llevan la marca en el motivo.
// =====================================================================

export const MARCA_CASOS = "[seed-demo]";

export interface ResultadoCasos {
  casos: number;
  mensajes: number;
  porAgente: Array<{ agente: string; casos: number }>;
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

/**
 * Cada guion es un caso: a qué especialidad va, por qué llegó el
 * paciente y la conversación mínima entre el médico y el agente.
 */
interface Guion {
  /** Se busca por coincidencia parcial sobre el nombre del agente. */
  especialidad: string;
  motivo: string;
  estado: "triage" | "en_curso" | "completado";
  severidad: "estable" | "en_observacion" | "investigacion_en_curso" | "requiere_derivacion";
  consulta: string;
  respuesta: string;
  seguimiento?: string;
}

const GUIONES: Guion[] = [
  {
    especialidad: "cardio",
    motivo: "Soplo grado III/VI en control anual",
    estado: "en_curso",
    severidad: "en_observacion",
    consulta:
      "Perro mestizo de 9 años, soplo sistólico grado III/VI en foco mitral, sin tos ni intolerancia al ejercicio. Frecuencia 128, mucosas rosadas. ¿Qué estudio pido primero?",
    respuesta:
      "Con un soplo mitral grado III sin signos clínicos, lo primero es una radiografía de tórax en dos proyecciones para medir el índice vertebral cardíaco y descartar congestión. Si el VHS está por encima de 10,5 o hay hallazgos de edema, corresponde ecocardiografía antes de decidir tratamiento.",
    seguimiento: "VHS de 11,2 y aurícula izquierda aumentada en la radiografía.",
  },
  {
    especialidad: "cardio",
    motivo: "Tos nocturna y disnea de esfuerzo en Cocker de 11 años",
    estado: "en_curso",
    severidad: "requiere_derivacion",
    consulta:
      "Cocker Spaniel de 11 años con tos nocturna de tres semanas y cansancio al caminar. Frecuencia respiratoria en reposo de 42.",
    respuesta:
      "Una frecuencia respiratoria en reposo sostenida sobre 30 es el dato más útil que hay para sospechar edema pulmonar cardiogénico. Prioridad: radiografía torácica de urgencia. Si confirma edema, estabilizar antes de cualquier otro estudio.",
  },
  {
    especialidad: "dermato",
    motivo: "Prurito estacional con alopecia en flancos",
    estado: "en_curso",
    severidad: "estable",
    consulta:
      "Labrador de 4 años con prurito que empeora en época seca, alopecia bilateral en flancos y eritema interdigital. Ya se descartaron pulgas.",
    respuesta:
      "El patrón bilateral con eritema interdigital y estacionalidad apunta a dermatitis atópica. Antes de confirmarla hay que descartar sarna sarcóptica con raspado profundo y la sobreinfección por Malassezia con citología de las zonas afectadas.",
    seguimiento: "Citología con abundantes levaduras en pliegue interdigital.",
  },
  {
    especialidad: "dermato",
    motivo: "Otitis externa recurrente, cuarta en el año",
    estado: "completado",
    severidad: "estable",
    consulta:
      "Gata persa con cuarta otitis externa en doce meses. Responde al tratamiento y recae a las pocas semanas.",
    respuesta:
      "Una otitis que recae cuatro veces en un año no es una otitis: es el síntoma de una causa primaria sin tratar. Hay que buscar alergia alimentaria o atópica, y revisar el conducto con otoscopia para descartar pólipo, que en persas es frecuente.",
  },
  {
    especialidad: "gastro",
    motivo: "Diarrea crónica de intestino delgado con pérdida de peso",
    estado: "en_curso",
    severidad: "investigacion_en_curso",
    consulta:
      "Perro de 6 años con diarrea de seis semanas, heces voluminosas sin moco ni sangre, baja de 2,8 kg. Apetito conservado.",
    respuesta:
      "El cuadro es de intestino delgado con pérdida de peso y apetito conservado: la primera sospecha es malabsorción. Pedir TLI para descartar insuficiencia pancreática exocrina, y cobalamina y folato para ubicar el segmento afectado antes de pensar en biopsia.",
    seguimiento: "TLI normal, cobalamina baja.",
  },
  {
    especialidad: "gastro",
    motivo: "Vómito agudo con sospecha de cuerpo extraño",
    estado: "completado",
    severidad: "estable",
    consulta:
      "Cachorro de 7 meses con vómito desde ayer, abdomen doloroso a la palpación craneal. El dueño dice que juega con medias.",
    respuesta:
      "Con historia de ingestión de tela y dolor craneal, la radiografía simple puede no mostrar nada: las medias son radiolúcidas. Buscar signos indirectos de obstrucción —asas dilatadas, plicatura— y si quedan dudas, ecografía antes de laparotomía.",
  },
  {
    especialidad: "endocrin",
    motivo: "Poliuria y polidipsia con alopecia troncal",
    estado: "en_curso",
    severidad: "investigacion_en_curso",
    consulta:
      "Perra de 10 años con PU/PD de dos meses, abdomen péndulo y alopecia troncal simétrica. ALP muy elevada.",
    respuesta:
      "El conjunto —PU/PD, abdomen péndulo, alopecia simétrica y ALP alta— es el cuadro clásico de hiperadrenocorticismo. La prueba de elección para confirmar es la supresión con dexametasona a dosis baja; el cortisol basal solo no sirve para descartarlo.",
  },
  {
    especialidad: "endocrin",
    motivo: "Gato diabético con control glucémico inestable",
    estado: "en_curso",
    severidad: "en_observacion",
    consulta:
      "Gato de 12 años con diabetes, en insulina glargina 2 UI cada 12 horas. Curvas erráticas y sigue perdiendo peso.",
    respuesta:
      "Antes de subir la dosis hay que descartar tres cosas: técnica de aplicación, estrés hospitalario que distorsiona la curva —conviene medir en casa— y una causa concurrente, sobre todo acromegalia, que en gatos con resistencia a insulina está subdiagnosticada. IGF-1 es el primer paso.",
  },
  {
    especialidad: "neuro",
    motivo: "Convulsiones generalizadas en perro joven",
    estado: "en_curso",
    severidad: "requiere_derivacion",
    consulta:
      "Beagle de 2 años con tres convulsiones generalizadas en un mes, normal entre episodios. Examen neurológico sin hallazgos.",
    respuesta:
      "Edad de inicio entre 1 y 5 años, examen interictal normal y convulsiones generalizadas es el perfil de epilepsia idiopática. Igual corresponde descartar causas metabólicas con hemograma, bioquímica y ácidos biliares antes de iniciar anticonvulsivante.",
  },
  {
    especialidad: "neuro",
    motivo: "Paresia de miembros posteriores de aparición aguda",
    estado: "completado",
    severidad: "requiere_derivacion",
    consulta:
      "Dachshund de 6 años que amaneció sin poder apoyar los posteriores. Conserva sensibilidad profunda.",
    respuesta:
      "Hernia discal toracolumbar hasta que se demuestre lo contrario, y la raza lo refuerza. Que conserve sensibilidad profunda es el dato pronóstico más importante: con ella la cirugía tiene buen pronóstico, y es una urgencia de horas, no de días.",
  },
  {
    especialidad: "oncolog",
    motivo: "Masa cutánea de crecimiento rápido en flanco",
    estado: "en_curso",
    severidad: "investigacion_en_curso",
    consulta:
      "Boxer de 8 años con masa cutánea de 3 cm en flanco, creció en tres semanas, móvil y no dolorosa.",
    respuesta:
      "En Boxer, toda masa cutánea es mastocitoma hasta que la citología diga otra cosa. La punción con aguja fina es diagnóstica en la mayoría de los casos y cambia por completo la planificación quirúrgica: los márgenes de un mastocitoma no son los de un lipoma.",
    seguimiento: "Citología compatible con mastocitoma de bajo grado.",
  },
  {
    especialidad: "urolog",
    motivo: "Obstrucción uretral en gato macho",
    estado: "completado",
    severidad: "estable",
    consulta:
      "Gato macho castrado de 5 años, dos días sin orinar, vejiga distendida y dolorosa, decaído.",
    respuesta:
      "Es una urgencia. Antes de sondar, potasio y electrocardiograma: la hiperkalemia mata antes que la uremia. Estabilizar con fluidoterapia, desobstruir, y recién después investigar la causa —tapón uretral, urolitos o cistitis idiopática—.",
  },
  {
    especialidad: "reproduc",
    motivo: "Piómetra de muñón en perra esterilizada",
    estado: "en_curso",
    severidad: "requiere_derivacion",
    consulta:
      "Perra esterilizada hace cinco años, con secreción vulvar purulenta y decaimiento. ¿Es posible una piómetra?",
    respuesta:
      "Sí: si quedó tejido ovárico remanente, el muñón uterino puede infectarse. Confirmar con ecografía del muñón y medir progesterona para demostrar el tejido ovárico residual. El tratamiento es quirúrgico.",
  },
  {
    especialidad: "general",
    motivo: "Decaimiento y fiebre sin foco aparente",
    estado: "triage",
    severidad: "en_observacion",
    consulta:
      "Perro de 5 años con fiebre de 39,8, decaído desde ayer, sin vómito ni diarrea. Vive en zona con garrapatas.",
    respuesta:
      "Con fiebre sin foco y exposición a garrapatas, lo primero es hemograma buscando trombocitopenia y una prueba rápida de ehrlichia y anaplasma. La trombocitopenia sin sangrado visible es el hallazgo más frecuente y el que orienta el tratamiento.",
  },
];

export async function sembrarCasos(db: Ejecutor, tenantId: string): Promise<ResultadoCasos> {
  // Lo de la corrida anterior se va. Los casos del seed llevan la marca
  // en el motivo, igual que las citas.
  await db.query(
    `DELETE FROM casos WHERE tenant_id = $1 AND motivo LIKE $2`,
    [tenantId, `%${MARCA_CASOS}`]
  );

  const agentes = await db.query<{ persona_id: string; agente_id: string; nombre: string; ma: string }>(
    `SELECT ma.persona_id, ma.agente_id, a.nombre, ma.id AS ma
       FROM medico_agente ma
       JOIN agentes a ON a.id = ma.agente_id
       JOIN personas pe ON pe.id = ma.persona_id
      WHERE pe.tenant_id = $1 AND ma.habilitado AND pe.es_medico
      ORDER BY pe.creado_en, a.nombre`,
    [tenantId]
  );
  if (agentes.rows.length === 0) {
    return { casos: 0, mensajes: 0, porAgente: [] };
  }

  const pacientes = await db.query<{ id: string; numero_expediente: string | null }>(
    `SELECT id, numero_expediente FROM pacientes
      WHERE tenant_id = $1 AND estado = 'activo' AND numero_expediente IS NOT NULL
      ORDER BY creado_en DESC LIMIT 60`,
    [tenantId]
  );
  if (pacientes.rows.length === 0) {
    return { casos: 0, mensajes: 0, porAgente: [] };
  }

  let casos = 0;
  let mensajes = 0;
  for (let i = 0; i < GUIONES.length; i++) {
    const g = GUIONES[i];
    // Se reparte entre los médicos: el caso i va al médico i-ésimo, y
    // dentro de ese médico, al agente de la especialidad del guion.
    const candidatos = agentes.rows.filter((a) =>
      a.nombre.toLowerCase().includes(g.especialidad)
    );
    if (candidatos.length === 0) continue;
    const elegido = candidatos[i % candidatos.length];
    const paciente = pacientes.rows[(i * 7) % pacientes.rows.length];

    const caso = await db.query<{ id: string }>(
      `INSERT INTO casos (tenant_id, paciente_id, agente_id, medico_id, medico_agente_id,
                          motivo, estado, severidad, numero_expediente, creado_en, actualizado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
               now() - ($10 || ' days')::interval, now() - ($11 || ' hours')::interval)
       RETURNING id`,
      [
        tenantId,
        paciente.id,
        elegido.agente_id,
        elegido.persona_id,
        elegido.ma,
        `${g.motivo} ${MARCA_CASOS}`,
        g.estado,
        g.severidad,
        paciente.numero_expediente,
        String(i % 9),
        String((i * 5) % 40),
      ]
    );
    casos++;

    const hilo: Array<[string, string, string]> = [
      ["medico", "consulta", g.consulta],
      ["ai", "respuesta", g.respuesta],
    ];
    if (g.seguimiento) {
      hilo.push(["medico", "informacion", g.seguimiento]);
    }
    for (let k = 0; k < hilo.length; k++) {
      await db.query(
        `INSERT INTO mensajes (caso_id, remitente, tipo, contenido, creado_en, autor_persona_id)
         VALUES ($1,$2,$3,$4, now() - ($5 || ' hours')::interval, $6)`,
        [
          caso.rows[0].id,
          hilo[k][0],
          hilo[k][1],
          hilo[k][2],
          String((i * 5) % 40 + (hilo.length - k) * 2),
          hilo[k][0] === "medico" ? elegido.persona_id : null,
        ]
      );
      mensajes++;
    }
  }

  const porAgente = await db.query<{ agente: string; casos: number }>(
    `SELECT a.nombre AS agente, count(*)::int AS casos
       FROM casos c JOIN agentes a ON a.id = c.agente_id
      WHERE c.tenant_id = $1 GROUP BY a.nombre ORDER BY a.nombre`,
    [tenantId]
  );

  return { casos, mensajes, porAgente: porAgente.rows };
}
