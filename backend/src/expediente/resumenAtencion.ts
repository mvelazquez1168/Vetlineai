import { PoolClient } from "pg";
import { adendasDeAtencion } from "./clinico";
import { cuentaViva } from "./atencion";
import { resumenDelExamen, ResumenDelExamen } from "./examen";
import { lineasImpresasDeAtencion } from "./receta";
import { estudiosDeAtencion } from "./preventivos";

// ---------------------------------------------------------------------
// LA CONSULTA, LEÍDA DE CORRIDO — cola C, punto 15
// ---------------------------------------------------------------------
//
// «Ver una atención cerrada en modo consulta, con resumen, impresión o
// PDF, y el resumen de la última atención al abrir una nueva.»
//
// Hasta hoy una atención cerrada se veía en el MISMO formulario con el
// que se escribió, con los campos deshabilitados. Eso sirve para
// comprobar qué se escribió; no sirve para **leer la visita**: hay que
// recorrer catorce cajas de texto, trece sistemas en orden alfabético y
// tres pestañas para saber qué le pasó al paciente ese día.
//
// Y son tres los que necesitan exactamente la misma lectura:
//
//   1. la pantalla, cuando la atención está cerrada;
//   2. el PDF que se imprime o se le da al dueño;
//   3. el panel «la consulta anterior» al abrir una nueva — que es el
//      momento en que el médico más necesita saber qué pasó la última
//      vez, y justo cuando menos tiempo tiene para ir a buscarlo.
//
// Por eso esto es UNA función y no tres armados parecidos. Si la
// pantalla ordenara el examen de una forma y el PDF de otra, un día
// dirían cosas distintas de la misma consulta y nadie sabría cuál creer.
// Es la misma razón por la que `resumenDelExamen` ya vive aparte.
//
// NO GUARDA NADA Y NO RESUME CON IA. Es un armado de lo que ya está
// escrito en `atenciones`, `exp_examen_sistemas`, `exp_diagnosticos`,
// `exp_atencion_items`, la receta, los preventivos, los estudios y las
// adendas. Un resumen generado por el modelo sería **otra** cosa —una
// interpretación— y tendría que decir que lo es; esto es la consulta.
// ---------------------------------------------------------------------

export interface ResumenDeLaAtencion {
  /** Lo que identifica la visita. */
  cabecera: {
    atencionId: string;
    fecha: string | null;
    cerradaEn: string | null;
    estado: string;
    cerrada: boolean;
    tipoConsulta: string | null;
    paciente: string;
    especie: string | null;
    raza: string | null;
    expediente: number | null;
    propietario: string | null;
    medico: string | null;
    firmadaPor: string | null;
    ingresoEn: string | null;
    salidaEn: string | null;
    esEstancia: boolean;
    /** Una consulta traída de Digital Vet no la escribió nadie acá. */
    importada: boolean;
    /**
     * CUÁL sistema anterior, no sólo que hubo uno.
     *
     * Hace falta para dos cosas que la pantalla no puede adivinar: poner
     * la etiqueta con el nombre real («Digital Vet») y decir de las
     * secciones vacías que **no se registraron allá**, en vez de
     * «no evaluado», que afirmaría que alguien miró y no encontró nada.
     */
    origenSistema: string | null;
  };
  /** Motivo y anamnesis: por qué vino. */
  motivo: { consulta: string | null; anamnesis: string | null };
  /**
   * Los signos de ESA visita, ya con su unidad puesta. Se devuelven
   * como lista y no como objeto para que la pantalla y el PDF no tengan
   * que saber cuál es el nombre bonito de `frecuencia_cardiaca` ni qué
   * unidad lleva: los que faltan simplemente no están en la lista.
   */
  signos: Array<{ etiqueta: string; valor: string }>;
  /**
   * EL EXAMEN FISICO EN TEXTO LIBRE, que el formulario guarda y la vista
   * no mostraba.
   *
   * Comparado campo por campo el 11 de diciembre: `examen_general` esta
   * en la lista de columnas que persiste `guardarSoap` y no aparecia en
   * ninguna parte del resumen. Un medico que escribe ahi su examen
   * fisico y despues abre «Ver la atencion completa» no lo encontraba.
   */
  examenGeneral: string | null;
  examen: ResumenDelExamen;
  diagnosticos: Array<{ tipo: string; descripcion: string }>;
  /** Evaluación, plan e indicaciones al cliente. */
  evolucion: {
    evaluacion: string | null;
    plan: string | null;
    indicacionesCliente: string | null;
    notaMedica: string | null;
  };
  control: { fecha: string | null; motivo: string | null };
  /** Lo que se le hizo y se le cobró. */
  cobrado: {
    items: Array<{ descripcion: string; cantidad: number; total: number }>;
    total: number;
    cuentaNumero: number | null;
  };
  receta: Array<{
    medicamento: string;
    dosis: string | null;
    frecuencia: string | null;
    duracion: string | null;
    indicaciones: string | null;
  }>;
  preventivos: Array<{
    tipo: string;
    detalle: string | null;
    fecha: string | null;
    proxima: string | null;
  }>;
  estudios: Array<{ tipo: string; estado: string; laboratorio: string | null }>;
  adendas: Array<{
    id: string;
    motivo: string;
    texto: string;
    autor_nombre: string | null;
    creado_en: string;
  }>;
  /** Los consentimientos firmados en esa visita. */
  consentimientos: Array<{
    id: string;
    titulo: string;
    firmante: string;
    firmanteIdentificacion: string | null;
    firmadoEn: string;
    testigo: string | null;
    /** El PDF firmado, cuando se generó. */
    archivoId: string | null;
  }>;
  /** Los adjuntos: de la atención y de sus estudios. */
  adjuntos: Array<{
    id: string;
    nombre: string;
    descripcion: string | null;
    esImagen: boolean;
    origen: "atencion" | "laboratorio";
  }>;
  /**
   * Si la visita quedó sin nada escrito. Lo dice acá y no lo deduce
   * cada pantalla: «vacía» es el mismo criterio para la lectura, para
   * el PDF y para decidir si vale la pena mostrar la consulta anterior.
   */
  vacia: boolean;
}

/** Un signo entra en la lista solo si está medido. */
function signo(etiqueta: string, valor: unknown, unidad = ""): { etiqueta: string; valor: string } | null {
  if (valor === null || valor === undefined || String(valor).trim() === "") return null;
  return { etiqueta, valor: `${String(valor)}${unidad}` };
}

export async function resumenDeLaAtencion(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<ResumenDeLaAtencion> {
  const a = await db.query<Record<string, unknown>>(
    `SELECT at.*,
            COALESCE(at.cerrada_en::date::text, c.fecha::text, at.creado_en::date::text) AS fecha_visita,
            p.nombre AS paciente_nombre, p.especie,
            raza_visible(p.raza_id, p.raza) AS raza,
            p.numero_expediente,
            pr.nombre AS propietario_nombre,
            -- EL NOMBRE COMO SE ESCRIBE, con su titulo. La migracion 269
            -- saco el Dra. de personas.nombre, asi que pegarlo de nuevo
            -- aca a mano seria la segunda forma de armarlo.
            -- Y SI NO HAY PERSONA, EL NOMBRE TAL COMO VINO.
            --
            -- Medido en Medicavet el 10 de diciembre: de las **4 354**
            -- atenciones importadas de Digital Vet, **cero** tienen
            -- medico_id —el archivo trae el nombre como texto, no una
            -- persona de esta clínica— y **4 354** tienen
            -- medico_nombre_origen. Sin este COALESCE, la consulta
            -- completa de siete años de historia mostraría el médico
            -- vacío en todas.
            --
            -- Es el mismo arreglo que la lista de atenciones de
            -- Reportes necesitó ayer, dos capas más arriba.
            COALESCE(
              persona_nombre_con_titulo(m.titulo, m.nombre),
              NULLIF(btrim(COALESCE(at.medico_nombre_origen, '')), '')
            ) AS medico_nombre,
            -- LA FECHA DEL CONTROL, COMO TEXTO Y NO COMO date.
            --
            -- at.* la traía como columna date, y node-postgres
            -- convierte un date en un objeto Date de JavaScript. El
            -- resumen la pasaba por String(...) y en pantalla salía
            -- «Thu Dec 17 2026 00:00:00 GMT+0000 (Coordinated Universal
            -- Time)».
            --
            -- Una fecha SIN HORA no se convierte de zona: el 17 de
            -- diciembre es el 17 en Costa Rica y en Tokio. Convertirla a
            -- texto en la base es lo que garantiza que nadie la
            -- reinterprete, y es el mismo patrón que ya usa
            -- fecha_visita tres líneas arriba.
            at.control_fecha::text AS control_fecha,
            cu.numero AS cuenta_numero
       FROM atenciones at
       JOIN pacientes p ON p.id = at.paciente_id
       LEFT JOIN propietarios pr ON pr.id = p.propietario_id
       LEFT JOIN personas m ON m.id = at.medico_id
       LEFT JOIN citas c ON c.id = at.cita_id
       LEFT JOIN vta_cuentas cu ON cu.id = at.cuenta_id
      WHERE at.id = $1 AND at.tenant_id = $2`,
    [atencionId, tenantId]
  );
  if (a.rows.length === 0) throw new Error("Esa atención no existe.");
  const f = a.rows[0];
  const texto = (k: string): string | null => {
    const v = f[k];
    if (v === null || v === undefined) return null;
    // UN `Date` ACÁ ES UN DEFECTO, NO UN VALOR.
    //
    // `String(new Date(...))` da «Thu Dec 17 2026 00:00:00 GMT+0000
    // (Coordinated Universal Time)», que es lo que se vio en el resumen
    // de la consulta. Pasó porque `at.*` trae las columnas `date` como
    // objetos `Date`.
    //
    // La corrección de fondo es traerlas con `::text` desde la consulta
    // —así se hace arriba—, y esto es el cinturón: si mañana alguien
    // agrega otra columna de fecha al `SELECT *`, sale como `2026-12-17`
    // y no como un volcado del objeto. Nunca más un `toString()` en
    // pantalla.
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v).trim() === "" ? null : String(v);
  };

  const examen = await resumenDelExamen(db, atencionId);

  const diag = await db.query<{ tipo: string; descripcion: string }>(
    `SELECT tipo, descripcion FROM exp_diagnosticos
      WHERE atencion_id = $1 ORDER BY creado_en`,
    [atencionId]
  );

  const cuenta = await cuentaViva(db, atencionId);

  // LA RECETA, TAL COMO SE IMPRIME. `lineasImpresasDeAtencion` es el
  // mismo lector que usa el PDF de la receta: la dosis escrita, la
  // etiqueta de la frecuencia y de la vía, y la duración ya armada.
  //
  // Y NO `verReceta`, a propósito: esa devuelve la receta **para
  // editarla** —dosis recalculada con el peso de hoy, avisos de
  // alergia, líneas sin confirmar—. Para leer una consulta de hace
  // ocho meses eso sería peor que inútil: mostraría la dosis que
  // correspondería hoy, no la que se receto ese día.
  const receta = (await lineasImpresasDeAtencion(db, atencionId)).map((l) => ({
    medicamento: l.nombre,
    dosis: l.dosis,
    frecuencia: l.frecuencia,
    duracion: l.duracion,
    indicaciones: l.indicaciones,
  }));

  const prev = await db.query<{
    tipo: string;
    detalle: string | null;
    fecha: string | null;
    proxima: string | null;
  }>(
    `SELECT tipo,
            COALESCE(vacuna, producto_desparasitacion, subtipo_desparasitacion) AS detalle,
            fecha_aplicacion::text AS fecha,
            fecha_proxima_recomendada::text AS proxima
       FROM cuidados_preventivos
      WHERE atencion_id = $1
      ORDER BY fecha_aplicacion, tipo`,
    [atencionId]
  );

  const estudios = (await estudiosDeAtencion(db, atencionId)).map((e) => ({
    tipo: e.tipo,
    estado: e.estado,
    laboratorio: e.laboratorio,
  }));

  const adendas = (await adendasDeAtencion(db, atencionId)) as ResumenDeLaAtencion["adendas"];

  // LOS CONSENTIMIENTOS DE ESTA VISITA.
  //
  // Faltaban, y son lo primero que alguien busca cuando hay un
  // problema: quién autorizó, con qué nombre y cuándo. El texto
  // completo no se trae —puede ser una página— pero sí el enlace a su
  // PDF, que es el documento que vale.
  const cons = await db.query<{
    id: string;
    titulo: string;
    firmante_nombre: string;
    firmante_identificacion: string | null;
    firmado_en: string;
    testigo: string | null;
    pdf_archivo_id: string | null;
  }>(
    `SELECT c.id, c.titulo, c.firmante_nombre, c.firmante_identificacion,
            c.firmado_en::text AS firmado_en,
            per.nombre AS testigo,
            c.pdf_archivo_id::text AS pdf_archivo_id
       FROM exp_consentimientos c
       LEFT JOIN personas per ON per.id = c.testigo_id
      WHERE c.tenant_id = $2 AND c.atencion_id = $1
      ORDER BY c.firmado_en`,
    [atencionId, tenantId]
  );

  // LOS ADJUNTOS: los de la atención Y los de sus estudios.
  //
  // Una radiografía se sube contra el estudio de laboratorio o imagen,
  // no contra la atención, así que preguntar solo por atencion_id
  // dejaba afuera justo lo que el médico quiere mirar.
  const adj = await db.query<{
    id: string;
    nombre_archivo: string;
    descripcion: string | null;
    es_imagen: boolean;
    origen: string;
  }>(
    // `archivos` NO TIENE `tenant_id`, y lo descubrió el verificador con
    // un «column a.tenant_id does not exist». El aislamiento de esa
    // tabla va por lo que cuelga —el paciente, el caso, la atención—, y
    // acá alcanza: la atención de arriba ya se buscó por `tenant_id`, así
    // que `atencion_id = $1` solo puede traer archivos de esta clínica.
    `SELECT a.id, a.nombre_archivo, a.descripcion,
            (a.tipo = 'imagen' OR a.tipo LIKE 'image/%') AS es_imagen,
            CASE WHEN a.estudio_lab_id IS NOT NULL THEN 'laboratorio' ELSE 'atencion' END AS origen
       FROM archivos a
      WHERE a.atencion_id = $1
         OR a.estudio_lab_id IN (SELECT e.id FROM exp_estudios_lab e WHERE e.atencion_id = $1)
      ORDER BY a.creado_en`,
    [atencionId]
  );

  const signos = [
    signo("Peso", f.peso, " kg"),
    signo("Temperatura", f.temperatura, " °C"),
    signo("Frecuencia cardíaca", f.frecuencia_cardiaca, " lpm"),
    signo("Frecuencia respiratoria", f.frecuencia_respiratoria, " rpm"),
    signo("Condición corporal", f.condicion_corporal, "/9"),
    signo("Mucosas", f.mucosas),
    signo("Hidratación", f.hidratacion),
    // DOS COLUMNAS PARA LO MISMO. El formulario guarda en
    // `tiempo_llenado_capilar` y aca se leia `llenado_capilar_seg`: el
    // signo salia vacio en toda atencion escrita en Vetline. Se leen
    // las dos hasta que quede una sola; cual sobra es trabajo aparte y
    // queda anotado.
    signo("Llenado capilar", f.llenado_capilar_seg ?? f.tiempo_llenado_capilar, " s"),
    signo("Actitud", f.actitud),
    signo("Dolor", f.dolor_escala, "/10"),
  ].filter((s): s is { etiqueta: string; valor: string } => s !== null);

  const resumen: ResumenDeLaAtencion = {
    cabecera: {
      atencionId,
      fecha: (f.fecha_visita as string) ?? null,
      cerradaEn: (f.cerrada_en as string) ?? null,
      estado: String(f.estado),
      cerrada: String(f.estado) === "cerrada",
      tipoConsulta: texto("tipo_consulta"),
      paciente: String(f.paciente_nombre),
      especie: texto("especie"),
      raza: texto("raza"),
      expediente: (f.numero_expediente as number) ?? null,
      propietario: texto("propietario_nombre"),
      // UNA CONSULTA IMPORTADA PUEDE NO TENER MÉDICO LIGADO, y el nombre
      // que venía en el archivo es lo único que hay. Mostrarlo vacío
      // sería esconder un dato que sí existe.
      medico: texto("medico_nombre") ?? texto("medico_nombre_origen"),
      firmadaPor: texto("firmada_nombre"),
      ingresoEn: (f.ingreso_en as string) ?? null,
      salidaEn: (f.salida_en as string) ?? null,
      esEstancia: Boolean(f.es_estancia),
      importada: Boolean(f.origen_sistema),
      origenSistema: texto("origen_sistema"),
    },
    motivo: { consulta: texto("motivo_consulta"), anamnesis: texto("anamnesis") },
    examenGeneral: texto("examen_general"),
    signos,
    examen,
    diagnosticos: diag.rows,
    evolucion: {
      evaluacion: texto("evaluacion"),
      plan: texto("plan_tratamiento"),
      indicacionesCliente: texto("indicaciones_cliente"),
      notaMedica: texto("nota_medica"),
    },
    control: { fecha: texto("control_fecha"), motivo: texto("control_motivo") },
    cobrado: {
      items: cuenta.items.map((i) => ({
        descripcion: String(i.descripcion),
        cantidad: Number(i.cantidad),
        total: Number(i.total),
      })),
      total: Number(cuenta.total),
      cuentaNumero: (f.cuenta_numero as number) ?? null,
    },
    receta,
    preventivos: prev.rows,
    estudios,
    adendas,
    consentimientos: cons.rows.map((c) => ({
      id: c.id,
      titulo: c.titulo,
      firmante: c.firmante_nombre,
      firmanteIdentificacion: c.firmante_identificacion,
      firmadoEn: c.firmado_en,
      testigo: c.testigo,
      archivoId: c.pdf_archivo_id,
    })),
    adjuntos: adj.rows.map((a) => ({
      id: a.id,
      nombre: a.nombre_archivo,
      descripcion: a.descripcion,
      esImagen: a.es_imagen,
      origen: a.origen as "atencion" | "laboratorio",
    })),
    vacia: false,
  };

  // «VACÍA» ES UN SOLO CRITERIO. Una visita puede no tener examen y
  // tener receta, o ser solo una vacuna; lo que la hace vacía es que no
  // haya NADA escrito ni cobrado.
  resumen.vacia =
    !resumen.motivo.consulta &&
    !resumen.motivo.anamnesis &&
    resumen.signos.length === 0 &&
    resumen.examen.sinExaminar &&
    resumen.diagnosticos.length === 0 &&
    !resumen.evolucion.evaluacion &&
    !resumen.evolucion.plan &&
    !resumen.evolucion.indicacionesCliente &&
    !resumen.evolucion.notaMedica &&
    resumen.cobrado.items.length === 0 &&
    resumen.receta.length === 0 &&
    resumen.preventivos.length === 0 &&
    resumen.estudios.length === 0;

  return resumen;
}

/**
 * LA CONSULTA ANTERIOR DE ESTE PACIENTE.
 *
 * `excluir` es la atención que se está escribiendo ahora: sin eso, al
 * abrir una atención nueva el panel se mostraría a sí mismo.
 *
 * Solo atenciones **cerradas**. Un borrador de otro día es trabajo a
 * medio hacer, no la historia del paciente, y mostrarlo como «la
 * consulta anterior» sería afirmar algo que nadie firmó.
 */
export async function resumenDeLaAtencionAnterior(
  db: PoolClient,
  tenantId: string,
  pacienteId: string,
  excluir?: string | null
): Promise<ResumenDeLaAtencion | null> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM atenciones
      WHERE paciente_id = $1 AND tenant_id = $2 AND estado = 'cerrada'
        AND ($3::uuid IS NULL OR id <> $3::uuid)
      ORDER BY COALESCE(cerrada_en, creado_en) DESC
      LIMIT 1`,
    [pacienteId, tenantId, excluir ?? null]
  );
  if (r.rows.length === 0) return null;
  return resumenDeLaAtencion(db, tenantId, r.rows[0].id);
}
