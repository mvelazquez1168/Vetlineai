import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import { fichaDePaso } from "../pacientes/fichaDePaso";
import {
  FilaLeida,
  claveDeOrigen,
  normalizarFecha,
  normalizarNombre,
  nombreSinTratamiento,
  vacioSiNoAporta,
} from "./lectores";
import {
  MencionDeAplicacion,
  OpcionesEtapa2,
  ResumenEtapa2,
  clasificarItem,
  leerArchivo,
  mencionesDelTexto,
  normalizarItem,
  vencimientoDe,
} from "./etapa2";

// ---------------------------------------------------------------------
// LA CARGA DE LA ETAPA 2 — prompt 21b, secciones 1 a 3c.
//
// Este archivo hace el trabajo; `etapa2.ts` tiene las reglas y los
// tipos. Están separados porque las reglas —qué ítem es una vacuna, qué
// frase NO es una aplicación, cuándo vence cada cosa— son lo que la
// clínica y el verificador miran, y no tienen que estar enterradas
// entre consultas SQL.
// ---------------------------------------------------------------------

type FilaCruda = FilaLeida;

function col(fila: FilaCruda, ...nombres: string[]): string {
  for (const n of nombres) {
    const clave = Object.keys(fila).find((k) => k.toLowerCase().trim() === n.toLowerCase());
    if (clave && fila[clave] !== undefined) return fila[clave];
  }
  return "";
}

function numero(crudo: string): number {
  const limpio = (crudo ?? "").replace(/[^\d,.-]/g, "").replace(/,/g, "");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : 0;
}

function archivoQueEmpiezaCon(carpeta: string, prefijo: string): string | null {
  if (!fs.existsSync(carpeta)) return null;
  const f = fs
    .readdirSync(carpeta)
    .find((x) => x.toLowerCase().startsWith(prefijo) && /\.xlsx?$/i.test(x));
  return f ? path.join(carpeta, f) : null;
}

async function anotarPendiente(
  db: PoolClient,
  o: OpcionesEtapa2,
  datos: {
    cola: string;
    entidad: string;
    origenId?: string | null;
    destinoId?: string | null;
    detalle: string;
    candidatos?: unknown[];
  }
): Promise<void> {
  if (o.modo !== "aplicado") return;
  await db.query(
    `INSERT INTO mig_pendientes
       (tenant_id, lote_id, cola, entidad, origen_id, destino_id, detalle, candidatos)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      o.tenantId,
      o.loteId,
      datos.cola,
      datos.entidad,
      datos.origenId ?? null,
      datos.destinoId ?? null,
      datos.detalle,
      JSON.stringify(datos.candidatos ?? []),
    ]
  );
}

// =====================================================================
// 1. LOS ÍTEMS: QUÉ VENDE LA CLÍNICA Y QUÉ SIGNIFICA CADA COSA
// =====================================================================

export interface ItemClasificado {
  normalizado: string;
  origen: string;
  veces: number;
  tipo: string;
  subtipo: "interna" | "externa" | null;
  aplicaciones: number;
}

/**
 * Recorre las ventas, junta los ítems distintos y propone qué es cada
 * uno.
 *
 * SE SIEMBRA ANTES DE CARGAR NADA, y es a propósito: la clínica tiene
 * que poder mirar la lista —«¿«OVISTOP» es una desparasitación o un
 * anticonceptivo?»— antes de que cuatro mil aplicaciones entren al
 * expediente. El guion no se frena esperando esa revisión; la informa.
 */
export async function sembrarItems(
  db: PoolClient,
  o: OpcionesEtapa2,
  lineas: FilaCruda[],
  resumen: ResumenEtapa2
): Promise<Map<string, ItemClasificado>> {
  const porItem = new Map<string, ItemClasificado>();

  for (const l of lineas) {
    // «Ítem» CON TILDE es el nombre real de la columna, y sin él esta
    // función no reconocía un solo producto: el ensayo contra los datos
    // reales informó cero vacunas, cero desparasitantes y cero
    // estudios sobre 48 851 líneas. No falló: no encontró nada.
    const crudo = vacioSiNoAporta(
      col(l, "Ítem", "Item", "item", "Descripcion", "Descripción", "Producto")
    );
    if (!crudo) continue;
    const norm = normalizarItem(crudo);
    if (norm === "") continue;

    const ya = porItem.get(norm);
    if (ya) {
      ya.veces += 1;
      continue;
    }
    const regla = clasificarItem(crudo);
    porItem.set(norm, {
      normalizado: norm,
      origen: crudo,
      veces: 1,
      tipo: regla?.tipo ?? "otro",
      subtipo: regla?.subtipo ?? null,
      aplicaciones: regla?.aplicaciones ?? 1,
    });
  }

  resumen.itemsDeAplicacion.detectados = [...porItem.values()].filter(
    (i) => i.tipo !== "otro"
  ).length;

  // LEER MUCHO Y NO ENTENDER NADA ES UNA SEÑAL, no un resultado.
  //
  // El primer ensayo contra los datos reales informó cero vacunas y
  // cero estudios sobre 48 851 líneas, y el informe no lo decía de
  // ninguna forma que llamara la atención: la tabla mostraba un cero
  // como cualquier otro. La causa era una columna buscada con el
  // nombre equivocado.
  if (lineas.length > 100 && porItem.size === 0) {
    resumen.senales.push(
      `**SE LEYERON ${lineas.length} LÍNEAS DE VENTA Y NO SE RECONOCIÓ NI UN ÍTEM.** Eso no ` +
        `pasa con datos reales: casi seguro la columna del producto se llama distinto en este ` +
        `archivo. NO APLIQUE la migración hasta resolverlo.`
    );
  } else if (lineas.length > 100 && resumen.itemsDeAplicacion.detectados === 0) {
    resumen.senales.push(
      `Se leyeron ${porItem.size} ítems distintos y NINGUNO se reconoció como vacuna, ` +
        `desparasitante o estudio. Conviene revisarlo antes de aplicar: sin eso no se deriva ` +
        `ninguna aplicación al expediente.`
    );
  }

  if (o.modo === "aplicado") {
    for (const i of porItem.values()) {
      // LA CLASIFICACIÓN DE LA CLÍNICA MANDA. `ON CONFLICT` actualiza
      // las veces y el nombre de origen, pero NO el tipo ni el subtipo
      // si alguien ya los validó: la segunda corrida no puede deshacer
      // la revisión de la primera.
      await db.query(
        `INSERT INTO mig_items_aplicacion
           (tenant_id, item_normalizado, item_origen, veces, tipo, subtipo, aplicaciones)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id, item_normalizado) DO UPDATE
           SET veces = EXCLUDED.veces,
               item_origen = EXCLUDED.item_origen,
               tipo = CASE WHEN mig_items_aplicacion.validado_en IS NULL
                           THEN EXCLUDED.tipo ELSE mig_items_aplicacion.tipo END,
               subtipo = CASE WHEN mig_items_aplicacion.validado_en IS NULL
                              THEN EXCLUDED.subtipo ELSE mig_items_aplicacion.subtipo END`,
        [o.tenantId, i.normalizado, i.origen, i.veces, i.tipo, i.subtipo, i.aplicaciones]
      );
    }

    // Y se vuelve a leer, porque lo que vale es lo que está en la base
    // —con las correcciones de la clínica—, no lo que acaban de
    // proponer las reglas.
    const guardados = await db.query<{
      item_normalizado: string;
      item_origen: string;
      veces: number;
      tipo: string;
      subtipo: "interna" | "externa" | null;
      aplicaciones: number;
      validado_en: Date | null;
    }>(`SELECT * FROM mig_items_aplicacion WHERE tenant_id = $1`, [o.tenantId]);

    porItem.clear();
    for (const g of guardados.rows) {
      porItem.set(g.item_normalizado, {
        normalizado: g.item_normalizado,
        origen: g.item_origen,
        veces: g.veces,
        tipo: g.tipo,
        subtipo: g.subtipo,
        aplicaciones: g.aplicaciones,
      });
      if (g.validado_en) resumen.itemsDeAplicacion.validadosPorLaClinica += 1;
    }

    if (resumen.itemsDeAplicacion.validadosPorLaClinica === 0) {
      resumen.senales.push(
        `Ningún ítem fue validado por la clínica todavía: las ${resumen.itemsDeAplicacion.detectados} ` +
          `clasificaciones son las que propusieron las reglas. Conviene revisarlas antes del arranque.`
      );
    }
  }

  return porItem;
}

// =====================================================================
// 2. LAS CONSULTAS HISTÓRICAS
// =====================================================================

export interface ConsultaImportada {
  origenId: string;
  pacienteId: string | null;
  fecha: string;
  texto: string;
  menciones: MencionDeAplicacion[];
  /** El plan de tratamiento tal cual: de ahí salen las recetas históricas. */
  plan: string | null;
  /** Lo que el médico escribió en «Exámenes de laboratorio» ese día. */
  laboratorio: string | null;
  /** La condición crónica registrada, para las alertas del expediente. */
  patologia: string | null;
}

export async function cargarConsultas(
  db: PoolClient,
  o: OpcionesEtapa2,
  resumen: ResumenEtapa2
): Promise<ConsultaImportada[]> {
  const ruta = archivoQueEmpiezaCon(o.carpeta, "expedientes");
  if (!ruta) {
    resumen.senales.push("No había archivo de expedientes: no se cargó ninguna consulta.");
    return [];
  }

  const filas = leerArchivo(ruta, "Consultas", "el reporte de expedientes");

  // Los médicos de Vetline, por nombre normalizado. Lo que no coincida
  // queda como texto: el dato existe y perderlo sería peor que no
  // tenerlo mapeado.
  const medicos = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND es_medico AND estado = 'activo'`,
    [o.tenantId]
  );
  // POR NOMBRE SIN EL TRATAMIENTO DE ADELANTE. El porqué, con el caso
  // medido, está en `nombreSinTratamiento`: la migración 269 saco el
  // «Dr./Dra.» del campo nombre y esta comparación dejo de coincidir con
  // el archivo de Digital Vet, que si lo trae.
  const medicoPorNombre = new Map(
    medicos.rows.map((m) => [nombreSinTratamiento(m.nombre), m.id])
  );

  // DOS FORMAS DE ENCONTRAR A LA MASCOTA, y hacen falta las dos.
  //
  // El reporte real trae `No. expediente` **y** `Mascota` con su
  // nombre, además del `Cliente`. El expediente es exacto cuando está;
  // el nombre salva las filas donde no está o donde el número cambió
  // al importarse —la etapa 1 reasigna el expediente cuando choca con
  // uno que ya existía en Vetline—.
  const pacientes = await db.query<{
    id: string;
    origen_id: string | null;
    nombre: string;
    propietario_nombre: string;
  }>(
    `SELECT pa.id, pa.origen_id, pa.nombre, pr.nombre AS propietario_nombre
       FROM pacientes pa JOIN propietarios pr ON pr.id = pa.propietario_id
      WHERE pa.tenant_id = $1`,
    [o.tenantId]
  );
  const pacientePorOrigen = new Map(
    pacientes.rows.filter((p) => p.origen_id).map((p) => [p.origen_id as string, p.id])
  );
  /** «dueño|mascota» normalizado -> ids. Más de uno = ambiguo, no se usa. */
  const pacientePorNombres = new Map<string, string[]>();
  for (const p of pacientes.rows) {
    const clave = `${normalizarNombre(p.propietario_nombre)}|${normalizarNombre(p.nombre)}`;
    pacientePorNombres.set(clave, [...(pacientePorNombres.get(clave) ?? []), p.id]);
  }

  const clientesTodos = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM propietarios WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const clientePorNombre = new Map<string, string[]>();
  for (const c of clientesTodos.rows) {
    const n = normalizarNombre(c.nombre);
    clientePorNombre.set(n, [...(clientePorNombre.get(n) ?? []), c.id]);
  }

  const mapeados = new Set<string>();
  const sinMapear = new Set<string>();
  const salida: ConsultaImportada[] = [];

  for (const fila of filas) {
    const origenId = (
      col(fila, "id", "Id", "consulta", "Consulta", "expediente") || ""
    ).trim();
    const fecha = normalizarFecha(col(fila, "fecha", "Fecha", "Fecha Consulta"));
    if (!fecha) continue;
    resumen.consultas.leidas += 1;
    const anio = fecha.slice(0, 4);
    resumen.consultas.porAnio[anio] = (resumen.consultas.porAnio[anio] ?? 0) + 1;

    // EL MÉDICO SE LLAMA «Usuario» en el reporte real: es quien escribió
    // la consulta en Digital Vet.
    const medicoCrudo = vacioSiNoAporta(
      col(fila, "Usuario", "medico", "Médico", "Medico", "Veterinario")
    );
    const medicoId = medicoCrudo
      ? medicoPorNombre.get(nombreSinTratamiento(medicoCrudo)) ?? null
      : null;
    if (medicoCrudo) (medicoId ? mapeados : sinMapear).add(medicoCrudo);

    const expedienteOrigen = (
      col(fila, "No. expediente", "expediente", "Expediente") || ""
    ).trim();
    const clienteCrudo = vacioSiNoAporta(col(fila, "Cliente", "cliente"));
    const mascotaCruda = vacioSiNoAporta(col(fila, "Mascota", "mascota"));

    let pacienteId = pacientePorOrigen.get(expedienteOrigen) ?? null;
    if (!pacienteId && clienteCrudo && mascotaCruda) {
      const posibles =
        pacientePorNombres.get(
          `${normalizarNombre(clienteCrudo)}|${normalizarNombre(mascotaCruda)}`
        ) ?? [];
      // UNA SOLA, o ninguna. Dos mascotas del mismo dueño con el mismo
      // nombre existen —«Luna» y «Luna II»— y elegir una sería adivinar.
      if (posibles.length === 1) pacienteId = posibles[0];
    }

    const motivo = vacioSiNoAporta(col(fila, "Motivo de consulta", "motivo", "Motivo"));
    const diagnostico = vacioSiNoAporta(
      col(fila, "Diagnóstico presuntivo", "diagnostico", "Diagnóstico")
    );
    const plan = vacioSiNoAporta(col(fila, "Plan de tratamiento", "plan de tratamiento", "plan"));
    const recomendaciones = vacioSiNoAporta(col(fila, "recomendaciones", "Recomendaciones"));
    const seguimiento = vacioSiNoAporta(col(fila, "seguimiento", "Seguimiento"));
    const notas = vacioSiNoAporta(col(fila, "Notas", "notas", "Observaciones"));
    // «Detalle (anamnesis y examen)» es el texto clínico más largo del
    // reporte y el que más le sirve al médico: no se pierde.
    const anamnesis = vacioSiNoAporta(
      col(fila, "Detalle (anamnesis y examen)", "detalle", "Anamnesis")
    );
    const laboratorio = vacioSiNoAporta(col(fila, "Exámenes de laboratorio"));
    const patologia = vacioSiNoAporta(col(fila, "Patología permanente", "patologia permanente"));

    if (plan) resumen.consultas.conPlanDeTratamiento += 1;
    if (patologia) resumen.consultas.patologiasPermanentes += 1;

    const texto = [motivo, anamnesis, diagnostico, plan, recomendaciones, seguimiento, notas]
      .filter(Boolean)
      .join(". ");

    // LA MASCOTA QUE NO ESTABA, SE CREA.
    //
    // El reporte de pacientes de Digital Vet trae 526 mascotas y los
    // expedientes mencionan 1 275. La diferencia no es un error del
    // reporte: son mascotas que la clínica atendió y que su reporte de
    // pacientes no lista. Descartar sus consultas sería perder el
    // historial de 749 animales.
    //
    // Se crean con lo que la consulta sí tiene —nombre, dueño y número
    // de expediente— y NADA MÁS: sin especie, sin raza, sin sexo. No se
    // adivina «perro» porque la mayoría lo sea. Nacen con la ficha
    // incompleta y aparecen en el filtro «Ficha por completar», que es
    // exactamente lo que son.
    //
    // LA ESPECIE VA VACÍA Y NO NULA porque la columna es obligatoria,
    // y vacía es lo correcto: `pacientes_datos_basicos_faltantes`
    // cuenta la cadena vacía como «falta la especie», así que la ficha
    // se reporta incompleta en vez de aparentar que tiene un dato.
    if (!pacienteId && o.modo === "aplicado" && mascotaCruda) {
      pacienteId = await crearPacienteDelExpediente(db, o, resumen, {
        nombre: mascotaCruda,
        clienteNombre: clienteCrudo,
        expedienteOrigen,
        clientePorNombre,
      });
      if (pacienteId) {
        pacientePorNombres.set(
          `${normalizarNombre(clienteCrudo ?? "")}|${normalizarNombre(mascotaCruda)}`,
          [pacienteId]
        );
        if (expedienteOrigen) pacientePorOrigen.set(expedienteOrigen, pacienteId);
      }
    }

    // EL PUSH VA ACÁ, DESPUÉS DE CREAR LA MASCOTA. Estaba antes, y la
    // consulta viajaba con `pacienteId` en nulo aunque la mascota se
    // acabara de crear: el cruce de vacunas, los estudios y las recetas
    // la salteaban sin que nada fallara.
    salida.push({
      origenId: claveDeOrigen(origenId || `${expedienteOrigen}-${fecha}`),
      pacienteId,
      fecha,
      texto,
      menciones: mencionesDelTexto(texto),
      plan,
      laboratorio,
      patologia,
    });

    if (o.modo !== "aplicado" || !pacienteId) {
      if (!pacienteId && o.modo === "aplicado") {
        await anotarPendiente(db, o, {
          cola: "paciente_sin_dueno",
          entidad: "paciente",
          origenId: expedienteOrigen || null,
          detalle:
            `La consulta del ${fecha} no trae nombre de mascota y su expediente ` +
            `«${expedienteOrigen}» no está entre los pacientes importados. No se cargó.`,
        });
      }
      if (o.modo === "ensayo") resumen.consultas.creadas += 1;
      continue;
    }

    const ya = await db.query<{ id: string }>(
      `SELECT id FROM atenciones
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [o.tenantId, claveDeOrigen(origenId || `${expedienteOrigen}-${fecha}`)]
    );
    if (ya.rows[0]) {
      resumen.consultas.yaEstaban += 1;
      continue;
    }

    // CERRADA Y CON FECHA REAL. `creado_en` es la fecha de la consulta
    // de verdad, no la de la importación: es lo que hace que la línea
    // de tiempo del expediente quede en orden y que la estacionalidad
    // vea seis años.
    await db.query(
      `INSERT INTO atenciones
         (tenant_id, paciente_id, medico_id, medico_nombre_origen, estado,
          motivo_consulta, anamnesis, evaluacion, plan_tratamiento, indicaciones_cliente,
          nota_medica, creado_en, cerrada_en, origen_sistema, origen_id, importado_en)
       VALUES ($1,$2,$3,$4,'cerrada',$5,$6,$7,$8,$9,$10,
               $11::date::timestamptz, $11::date::timestamptz, 'digital_vet', $12, now())`,
      [
        o.tenantId,
        pacienteId,
        medicoId,
        medicoId ? null : medicoCrudo,
        motivo,
        anamnesis,
        diagnostico,
        plan,
        recomendaciones,
        [seguimiento, notas, laboratorio ? `Exámenes de laboratorio: ${laboratorio}` : null]
          .filter(Boolean)
          .join("\n\n") || null,
        fecha,
        claveDeOrigen(origenId || `${expedienteOrigen}-${fecha}`),
      ]
    );
    resumen.consultas.creadas += 1;
  }

  resumen.consultas.medicosMapeados = [...mapeados].sort();
  resumen.consultas.medicosSinMapear = [...sinMapear].sort();
  if (sinMapear.size > 0) {
    resumen.senales.push(
      `${sinMapear.size} médico(s) del origen no tienen usuario en Vetline. Sus consultas se ` +
        `cargaron igual, con el nombre tal como venía.`
    );
  }
  return salida;
}


/**
 * Crea la mascota que el expediente menciona y el reporte de pacientes
 * no trae.
 *
 * EL DUEÑO ES EL PROBLEMA. La consulta trae su nombre, no su id, y un
 * nombre puede corresponder a dos clientes. Cuando no se puede
 * resolver, la mascota se cuelga de la misma ficha de paso que usa la
 * etapa 1 —«Dueño por identificar (importado)»— y queda en la cola:
 * tener la mascota con el dueño por asignar es mucho mejor que no
 * tenerla.
 */
async function crearPacienteDelExpediente(
  db: PoolClient,
  o: OpcionesEtapa2,
  resumen: ResumenEtapa2,
  d: {
    nombre: string;
    clienteNombre: string | null;
    expedienteOrigen: string;
    clientePorNombre: Map<string, string[]>;
  }
): Promise<string | null> {
  let duenoId: string | null = null;
  if (d.clienteNombre) {
    const posibles = d.clientePorNombre.get(normalizarNombre(d.clienteNombre)) ?? [];
    if (posibles.length === 1) duenoId = posibles[0];
  }

  if (!duenoId) {
    // POR EL PUNTO ÚNICO (`pacientes/fichaDePaso.ts`). Acá el nombre
    // estaba escrito a mano DOS VECES, y la etapa 1 lo tenía en una
    // constante propia: tres copias del mismo dato.
    duenoId = await fichaDePaso(db, o.tenantId);
    resumen.consultas.pacientesSinDuenoReal += 1;
  }

  // El número de expediente del origen si está libre; si no, el
  // siguiente de la clínica, igual que en la etapa 1.
  const libre =
    /^\d+$/.test(d.expedienteOrigen) &&
    Number(
      (
        await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM pacientes
            WHERE tenant_id = $1 AND numero_expediente::text = $2`,
          [o.tenantId, d.expedienteOrigen]
        )
      ).rows[0].n
    ) === 0;

  const siguiente = await db.query<{ n: number }>(
    `SELECT COALESCE(max(numero_expediente), 0) + 1 AS n FROM pacientes WHERE tenant_id = $1`,
    [o.tenantId]
  );

  const creado = await db.query<{ id: string }>(
    `INSERT INTO pacientes
       (tenant_id, propietario_id, nombre, especie, estado, numero_expediente,
        expediente_anterior, origen_sistema, origen_id, importado_en)
     VALUES ($1,$2,$3,'','activo',$4,$5,'digital_vet',$6,now())
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      o.tenantId,
      duenoId,
      d.nombre,
      libre ? Number(d.expedienteOrigen) : siguiente.rows[0].n,
      libre ? null : d.expedienteOrigen || null,
      d.expedienteOrigen || null,
    ]
  );
  if (!creado.rows[0]) return null;
  resumen.consultas.pacientesCreados += 1;

  await anotarPendiente(db, o, {
    cola: "paciente_sin_dueno",
    entidad: "paciente",
    origenId: d.expedienteOrigen || null,
    destinoId: creado.rows[0].id,
    detalle:
      `«${d.nombre}» no estaba en el reporte de pacientes: se creó desde su expediente. ` +
      `Le falta la especie, la raza y el sexo` +
      (resumen.consultas.pacientesSinDuenoReal > 0 && !d.clienteNombre
        ? ", y el dueño."
        : "."),
  });

  return creado.rows[0].id;
}
