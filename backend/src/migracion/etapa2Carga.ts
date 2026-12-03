import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import { FilaLeida, normalizarFecha, normalizarNombre, vacioSiNoAporta } from "./lectores";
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
    const crudo = vacioSiNoAporta(col(l, "item", "Item", "Descripcion", "Descripción", "Producto"));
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

  const filas = leerArchivo(ruta, "Detalle", "el reporte de expedientes");

  // Los médicos de Vetline, por nombre normalizado. Lo que no coincida
  // queda como texto: el dato existe y perderlo sería peor que no
  // tenerlo mapeado.
  const medicos = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND es_medico AND estado = 'activo'`,
    [o.tenantId]
  );
  const medicoPorNombre = new Map(medicos.rows.map((m) => [normalizarNombre(m.nombre), m.id]));

  const pacientes = await db.query<{ id: string; origen_id: string | null; nombre: string }>(
    `SELECT id, origen_id, nombre FROM pacientes WHERE tenant_id = $1`,
    [o.tenantId]
  );
  const pacientePorOrigen = new Map(
    pacientes.rows.filter((p) => p.origen_id).map((p) => [p.origen_id as string, p.id])
  );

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

    const medicoCrudo = vacioSiNoAporta(col(fila, "medico", "Médico", "Medico", "Veterinario"));
    const medicoId = medicoCrudo ? medicoPorNombre.get(normalizarNombre(medicoCrudo)) ?? null : null;
    if (medicoCrudo) (medicoId ? mapeados : sinMapear).add(medicoCrudo);

    const expedienteOrigen = (col(fila, "expediente", "Expediente") || "").trim();
    const pacienteId = pacientePorOrigen.get(expedienteOrigen) ?? null;

    const motivo = vacioSiNoAporta(col(fila, "motivo", "Motivo", "Motivo Consulta"));
    const diagnostico = vacioSiNoAporta(col(fila, "diagnostico", "Diagnóstico", "Diagnostico"));
    const plan = vacioSiNoAporta(col(fila, "plan de tratamiento", "Plan de tratamiento", "plan"));
    const recomendaciones = vacioSiNoAporta(col(fila, "recomendaciones", "Recomendaciones"));
    const seguimiento = vacioSiNoAporta(col(fila, "seguimiento", "Seguimiento"));
    const notas = vacioSiNoAporta(col(fila, "notas", "Notas", "Observaciones"));
    const patologia = vacioSiNoAporta(col(fila, "patologia permanente", "Patología permanente"));

    if (plan) resumen.consultas.conPlanDeTratamiento += 1;
    if (patologia) resumen.consultas.patologiasPermanentes += 1;

    const texto = [motivo, diagnostico, plan, recomendaciones, seguimiento, notas]
      .filter(Boolean)
      .join(". ");

    salida.push({
      origenId: origenId || `${expedienteOrigen}-${fecha}`,
      pacienteId,
      fecha,
      texto,
      menciones: mencionesDelTexto(texto),
    });

    if (o.modo !== "aplicado" || !pacienteId) {
      if (!pacienteId) {
        await anotarPendiente(db, o, {
          cola: "paciente_sin_dueno",
          entidad: "paciente",
          origenId: expedienteOrigen || null,
          detalle:
            `La consulta del ${fecha} es del expediente «${expedienteOrigen}», que no está ` +
            `entre los pacientes importados. La consulta no se cargó.`,
        });
      }
      if (o.modo === "ensayo") resumen.consultas.creadas += 1;
      continue;
    }

    const ya = await db.query<{ id: string }>(
      `SELECT id FROM atenciones
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [o.tenantId, origenId || `${expedienteOrigen}-${fecha}`]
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
          motivo_consulta, evaluacion, plan_tratamiento, indicaciones_cliente, nota_medica,
          creado_en, cerrada_en, origen_sistema, origen_id, importado_en)
       VALUES ($1,$2,$3,$4,'cerrada',$5,$6,$7,$8,$9,
               $10::date::timestamptz, $10::date::timestamptz, 'digital_vet', $11, now())`,
      [
        o.tenantId,
        pacienteId,
        medicoId,
        medicoId ? null : medicoCrudo,
        motivo,
        diagnostico,
        plan,
        recomendaciones,
        [seguimiento, notas].filter(Boolean).join("\n\n") || null,
        fecha,
        origenId || `${expedienteOrigen}-${fecha}`,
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
