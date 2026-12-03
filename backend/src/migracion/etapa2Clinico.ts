import { PoolClient } from "pg";
import { claveDeOrigen, normalizarNombre } from "./lectores";
import { OpcionesEtapa2, ResumenEtapa2 } from "./etapa2";
import { ConsultaImportada, ItemClasificado } from "./etapa2Carga";
import { LineaDeVenta } from "./etapa2Ventas";

// ---------------------------------------------------------------------
// ESTUDIOS DE LABORATORIO Y RECETAS HISTÓRICAS — prompt 21b, §3b y §3c.
//
// ---------------------------------------------------------------------
// LA REGLA QUE GOBIERNA LAS DOS SECCIONES: NO SE INVENTAN VALORES
// ---------------------------------------------------------------------
//
// Digital Vet guarda QUÉ estudio se hizo y qué concluyó el médico. NO
// guarda los números. De 574 consultas con exámenes, unas 11 traen
// valores con unidades.
//
// Un hemograma sin valores sigue siendo útil —dice que se hizo, cuándo,
// en qué laboratorio y qué vio el médico— y eso es lo que se carga. Lo
// que no se hace es completar: un valor inventado en un expediente
// clínico se lee como medido, y la gráfica de evolución del analito lo
// trataría como un punto real.
//
// Por eso los estudios importados entran con `es_externo = true`,
// `estado = resultado_recibido` y la conclusión del médico en
// `observaciones`, y SIN una sola fila en `exp_lab_resultados`. Las
// gráficas empiezan con los estudios nuevos, y la pantalla lo dice.
//
// Lo mismo con las recetas: el plan de tratamiento se guarda TAL CUAL
// dentro de la atención —es lo más valioso para el médico y no se
// interpreta— y solo se estructura lo que viene inequívoco.
// ---------------------------------------------------------------------

async function anotarPendiente(
  db: PoolClient,
  o: OpcionesEtapa2,
  datos: { cola: string; entidad: string; origenId?: string | null; detalle: string; candidatos?: unknown[] }
): Promise<void> {
  if (o.modo !== "aplicado") return;
  await db.query(
    `INSERT INTO mig_pendientes
       (tenant_id, lote_id, cola, entidad, origen_id, detalle, candidatos)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      o.tenantId,
      o.loteId,
      datos.cola,
      datos.entidad,
      datos.origenId ?? null,
      datos.detalle,
      JSON.stringify(datos.candidatos ?? []),
    ]
  );
}

// =====================================================================
// §3b — LOS ESTUDIOS
// =====================================================================

/** De qué laboratorio es, cuando el nombre del ítem lo dice. */
export function laboratorioDelItem(nombre: string): string | null {
  const n = nombre.toLowerCase();
  if (n.includes("albeitar")) return "Albeitar";
  if (n.includes("vetlab")) return "Vetlab";
  if (n.includes("idexx")) return "IDEXX";
  return null;
}

/**
 * El tipo de estudio, limpio de prefijos y del nombre del laboratorio.
 *
 * «Albeitar Urianalisis» y «Urianalisis» son el mismo estudio en dos
 * laboratorios distintos, y agruparlos por el nombre completo daría dos
 * tipos donde hay uno.
 *
 * SE CORTA EN 40 porque `exp_estudios_lab.tipo_estudio` es varchar(40)
 * y los nombres reales se pasan: «Heces Completo: Directo, Flotación,
 * Gram y Sangre Oculta». El nombre entero no se pierde: va en la
 * observación del estudio, que es texto.
 */
export function tipoDeEstudio(nombre: string): string {
  return nombre
    .replace(/^\d{3,5}\s+/, "")
    .replace(/\b(albeitar|vetlab|idexx)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
}

export async function cargarEstudios(
  db: PoolClient,
  o: OpcionesEtapa2,
  lineas: LineaDeVenta[],
  consultas: ConsultaImportada[],
  items: Map<string, ItemClasificado>,
  resumen: ResumenEtapa2
): Promise<void> {
  // Las mascotas de cada cliente, igual que en el cruce de vacunas: una
  // venta de laboratorio es del cliente, no de la mascota.
  const mascotas = await db.query<{ id: string; propietario_id: string; nombre: string }>(
    `SELECT id, propietario_id, nombre FROM pacientes WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const porDueno = new Map<string, Array<{ id: string; nombre: string }>>();
  for (const m of mascotas.rows) {
    porDueno.set(m.propietario_id, [
      ...(porDueno.get(m.propietario_id) ?? []),
      { id: m.id, nombre: m.nombre },
    ]);
  }

  const clientes = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM propietarios WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const clientePorNombre = new Map<string, string[]>();
  for (const c of clientes.rows) {
    const n = normalizarNombre(c.nombre);
    clientePorNombre.set(n, [...(clientePorNombre.get(n) ?? []), c.id]);
  }

  // La atención de ese paciente ese día, para colgarle el estudio y que
  // aparezca donde el médico lo busca.
  const atenciones = await db.query<{ id: string; paciente_id: string; fecha: string }>(
    `SELECT id, paciente_id, creado_en::date::text AS fecha FROM atenciones
      WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
    [o.tenantId]
  );
  const atencionPorPacienteFecha = new Map(
    atenciones.rows.map((a) => [`${a.paciente_id}|${a.fecha}`, a.id])
  );

  /** La conclusión que escribió el médico ese día, si la escribió. */
  const conclusionPorPacienteFecha = new Map<string, string>();
  for (const c of consultas) {
    if (!c.pacienteId || !c.laboratorio) continue;
    conclusionPorPacienteFecha.set(`${c.pacienteId}|${c.fecha}`, c.laboratorio);
  }

  for (const l of lineas) {
    const item = items.get(l.itemNormalizado);
    if (!item || item.tipo !== "estudio") continue;

    let clienteId: string | null = null;
    if (l.clienteNombre) {
      const posibles = clientePorNombre.get(normalizarNombre(l.clienteNombre)) ?? [];
      if (posibles.length === 1) clienteId = posibles[0];
    }
    const suyas = clienteId ? porDueno.get(clienteId) ?? [] : [];

    if (suyas.length !== 1) {
      resumen.estudios.porAsignar += 1;
      await anotarPendiente(db, o, {
        cola: "aplicacion_por_asignar",
        entidad: "paciente",
        origenId: l.documento || null,
        detalle:
          `Estudio «${l.item}» del ${l.fecha}: no se pudo saber de cuál mascota es la muestra.`,
        candidatos: suyas.map((s) => ({ pacienteId: s.id, nombre: s.nombre })),
      });
      continue;
    }

    const pacienteId = suyas[0].id;
    const clave = `${pacienteId}|${l.fecha}`;
    const conclusion = conclusionPorPacienteFecha.get(clave) ?? null;
    const tipo = tipoDeEstudio(l.item);

    resumen.estudios.importados += 1;
    resumen.estudios.porTipo[tipo] = (resumen.estudios.porTipo[tipo] ?? 0) + 1;
    if (conclusion) resumen.estudios.confirmados += 1;

    if (o.modo !== "aplicado") continue;

    await db.query(
      `INSERT INTO exp_estudios_lab
         (tenant_id, paciente_id, atencion_id, tipo_estudio, estado, es_externo, laboratorio,
          fecha_solicitud, fecha_resultado, observaciones, creado_en,
          origen_sistema, origen_id, importado_en, confianza)
       VALUES ($1,$2,$3,$4,'resultado_recibido',true,$5,
               $6::date, $6::date, $7, $6::date::timestamptz,
               'digital_vet',$8,now(),$9)
       ON CONFLICT DO NOTHING`,
      [
        o.tenantId,
        pacienteId,
        atencionPorPacienteFecha.get(clave) ?? null,
        tipo,
        laboratorioDelItem(l.item),
        l.fecha,
        // SIN VALORES, y la observación lo dice. Quien abra el estudio
        // tiene que entender por qué no hay números: no se perdieron,
        // nunca estuvieron.
        [
          "Importado de Digital Vet, sin valores.",
          // EL NOMBRE COMPLETO acá, porque el tipo va recortado a 40.
          tipoDeEstudio(l.item) !== l.item.trim() ? `Como venía: «${l.item}».` : null,
          conclusion ? `Conclusión del médico: ${conclusion}` : null,
        ]
          .filter(Boolean)
          .join(" "),
        claveDeOrigen(l.documento || l.fecha, l.itemNormalizado),
        conclusion ? "confirmada" : "probable",
      ]
    );
  }
}

// =====================================================================
// §3c — LAS RECETAS HISTÓRICAS
// =====================================================================

/**
 * Lo que una línea de plan de tratamiento dice, cuando lo dice entero.
 *
 * «Amoxipets 250 mg: 1/2 tab cada 12 horas por 7 días» tiene las cinco
 * cosas. La mayoría de las 2 503 consultas con plan NO las tiene, y esa
 * mayoría se queda como texto dentro de la atención, que es donde el
 * médico la va a leer igual.
 *
 * SOLO SE ESTRUCTURA LO INEQUÍVOCO. Una receta a medias estructurada es
 * peor que ninguna: aparece en la ficha como si fuera una indicación
 * completa y le falta la dosis.
 */
export interface RecetaDelTexto {
  medicamento: string;
  concentracion: string | null;
  dosis: string;
  frecuencia: string;
  duracion: string;
}

const RECETA =
  /([A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ .-]{2,40}?)\s*(\d+\s*(?:mg|ml|g|mcg|ui)\b)?\s*[:,-]?\s*(\d+(?:[/.]\d+)?\s*(?:tab|tableta|comprimido|cap|c[aá]psula|ml|cc|gota|gotas|sobre)s?)\s*(?:cada|c\/)\s*(\d+\s*(?:h|hora|horas|d[ií]a|d[ií]as))\s*(?:por|durante|x)\s*(\d+\s*(?:d[ií]a|d[ií]as|semana|semanas|mes|meses))/gi;

export function recetasDelTexto(texto: string): RecetaDelTexto[] {
  const salida: RecetaDelTexto[] = [];
  for (const m of (texto ?? "").matchAll(RECETA)) {
    salida.push({
      medicamento: m[1].trim().replace(/[.,;:]+$/, ""),
      concentracion: m[2]?.trim() ?? null,
      dosis: m[3].trim(),
      frecuencia: `cada ${m[4].trim()}`,
      duracion: `por ${m[5].trim()}`,
    });
  }
  return salida;
}

export async function cargarRecetas(
  db: PoolClient,
  o: OpcionesEtapa2,
  consultas: ConsultaImportada[],
  resumen: ResumenEtapa2
): Promise<void> {
  const productos = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM inv_productos WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const productoPorNombre = new Map(
    productos.rows.map((p) => [normalizarNombre(p.nombre), p.id])
  );

  const atenciones = await db.query<{ id: string; origen_id: string }>(
    `SELECT id, origen_id FROM atenciones
      WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id IS NOT NULL`,
    [o.tenantId]
  );
  const atencionPorOrigen = new Map(atenciones.rows.map((a) => [a.origen_id, a.id]));

  for (const c of consultas) {
    if (!c.pacienteId || !c.plan) continue;
    resumen.recetas.textoGuardado += 1;

    const extraidas = recetasDelTexto(c.plan);
    if (extraidas.length === 0) continue;

    resumen.recetas.estructuradas += extraidas.length;
    if (o.modo !== "aplicado") continue;

    const atencionId = atencionPorOrigen.get(c.origenId);
    if (!atencionId) continue;

    // ESTADO `historica`: nunca activa, nunca genera un recordatorio de
    // dosis, nunca aparece como tratamiento en curso. Es lo que
    // distingue «esto se le dio en 2022» de «esto está tomando hoy».
    const receta = await db.query<{ id: string }>(
      `INSERT INTO recetas
         (tenant_id, paciente_id, atencion_id, medico_id, estado, instrucciones_generales,
          creado_en, origen_sistema, origen_id, importado_en)
       VALUES ($1,$2,$3,NULL,'historica',$4,$5::date::timestamptz,'digital_vet',$6,now())
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        o.tenantId,
        c.pacienteId,
        atencionId,
        "Receta importada de Digital Vet. El plan de tratamiento completo está en la atención.",
        c.fecha,
        claveDeOrigen("receta", c.origenId),
      ]
    );
    if (!receta.rows[0]) continue;

    for (const r of extraidas) {
      const productoId = productoPorNombre.get(normalizarNombre(r.medicamento)) ?? null;
      if (productoId) resumen.recetas.ligadasAlCatalogo += 1;
      await db.query(
        // `medicamento_id`, que es como se llama la columna: apunta al
        // producto del catálogo. `nombre_impreso` es lo que sale en el
        // papel, y para una receta histórica es lo que decía el plan.
        `INSERT INTO receta_items
           (receta_id, nombre_impreso, medicamento_id, dosis, frecuencia, duracion, texto_libre)
         VALUES ($1,$2,$3,$4,$5,$6,true)`,
        [
          receta.rows[0].id,
          [r.medicamento, r.concentracion].filter(Boolean).join(" "),
          productoId,
          r.dosis,
          r.frecuencia,
          r.duracion,
        ]
      );
    }
  }
}

/**
 * Las patologías permanentes, a las alertas del expediente.
 *
 * MARCADAS COMO IMPORTADAS para que el médico las confirme. Una
 * condición crónica que Digital Vet registró en 2021 puede haberse
 * resuelto, y una alerta que nadie confirmó pero que el sistema muestra
 * con la misma fuerza que una verificada enseña a no leer las alertas.
 */
export async function cargarPatologias(
  db: PoolClient,
  o: OpcionesEtapa2,
  patologias: Map<string, string>,
  resumen: ResumenEtapa2
): Promise<void> {
  for (const [pacienteId, texto] of patologias) {
    resumen.consultas.patologiasPermanentes += 0; // ya contado al leer
    if (o.modo !== "aplicado") continue;
    await db.query(
      `INSERT INTO exp_problemas (tenant_id, paciente_id, descripcion, estado, creado_en)
       VALUES ($1,$2,$3,'activo',now())
       ON CONFLICT DO NOTHING`,
      [o.tenantId, pacienteId, `${texto} (importado de Digital Vet, por confirmar)`]
    );
  }
}
