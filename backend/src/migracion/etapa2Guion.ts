import fs from "fs";
import { PoolClient } from "pg";
import { OpcionesEtapa2, ResumenEtapa2 } from "./etapa2";
import { cargarConsultas, sembrarItems } from "./etapa2Carga";
import { cargarVentas, cruzarAplicaciones, leerLineasDeVenta, normalizarLinea } from "./etapa2Ventas";
import { cargarEstudios, cargarPatologias, cargarRecetas } from "./etapa2Clinico";
import { resolverDocumentosDeLaCola } from "./documentoDeLaCola";
import {
  contarEventosFaltantes,
  registrarEventosDeLoImportado,
} from "./eventosDeLoImportado";

// ---------------------------------------------------------------------
// EL GUION DE LA ETAPA 2, de punta a punta.
//
// EL ORDEN NO ES CASUAL:
//
//   1. Los ítems primero, porque el cruce necesita saber qué es cada
//      cosa antes de mirar una sola línea.
//   2. Las consultas, porque el cruce necesita saber qué dijo el
//      expediente ese día.
//   3. Las ventas.
//   4. El cruce, que usa las tres cosas anteriores.
//
// Invertir 2 y 4 haría que el cruce no encuentre ninguna consulta y
// todas las aplicaciones cayeran en la cola «por asignar»: el informe
// diría que hay cuatro mil cosas por revisar a mano, y sería falso.
// ---------------------------------------------------------------------

function vacioLocal(): ResumenEtapa2 {
  // La misma forma que `etapa2.ts`, pero no se exporta de allá para no
  // obligar a quien solo quiere las reglas a importar todo el guion.
  return {
    consultas: {
      leidas: 0,
      creadas: 0,
      yaEstaban: 0,
      porAnio: {},
      medicosMapeados: [],
      medicosSinMapear: [],
      conPlanDeTratamiento: 0,
      patologiasPermanentes: 0,
      pacientesCreados: 0,
      pacientesSinDuenoReal: 0,
    },
    ventas: {
      lineasLeidas: 0,
      documentos: 0,
      creadas: 0,
      yaEstaban: 0,
      sinCliente: 0,
      itemsSinCatalogo: 0,
      porMes: {},
    },
    aplicaciones: {
      confirmadas: 0,
      probables: 0,
      porAsignar: 0,
      vacunas: 0,
      desparasitaciones: 0,
      vencimientosFuturos: 0,
      sinMascotaConocida: 0,
      superadasPorUnaPosterior: 0,
    },
    estudios: { importados: 0, porTipo: {}, confirmados: 0, porAsignar: 0, conValores: 0 },
    recetas: { textoGuardado: 0, estructuradas: 0, ligadasAlCatalogo: 0 },
    itemsDeAplicacion: { detectados: 0, validadosPorLaClinica: 0 },
    senales: [],
  };
}

export async function correrEtapa2(
  db: PoolClient,
  o: Omit<OpcionesEtapa2, "loteId">
): Promise<{ loteId: string; resumen: ResumenEtapa2 }> {
  if (!fs.existsSync(o.carpeta)) {
    throw new Error(`No existe la carpeta ${o.carpeta}.`);
  }

  const lote = await db.query<{ id: string }>(
    `INSERT INTO mig_lotes (tenant_id, etapa, modo, archivos, corrido_por)
     VALUES ($1, 'etapa2', $2, $3::jsonb, $4) RETURNING id`,
    [
      o.tenantId,
      o.modo,
      JSON.stringify(fs.readdirSync(o.carpeta).filter((f) => /\.xlsx?$/i.test(f))),
      o.personaId ?? null,
    ]
  );
  const loteId = lote.rows[0].id;
  const opciones: OpcionesEtapa2 = { ...o, loteId };
  const resumen = vacioLocal();

  const crudas = leerLineasDeVenta(o.carpeta);
  const lineas = crudas.map(normalizarLinea).filter((l): l is NonNullable<typeof l> => l !== null);
  resumen.ventas.lineasLeidas = lineas.length;

  const items = await sembrarItems(db, opciones, crudas, resumen);
  const consultas = await cargarConsultas(db, opciones, resumen);
  await cargarVentas(db, opciones, lineas, resumen);
  await cruzarAplicaciones(db, opciones, lineas, consultas, items, resumen);
  // Los estudios DESPUÉS de las atenciones, porque cuelgan de la
  // atención del día; y las recetas después, por lo mismo.
  await cargarEstudios(db, opciones, lineas, consultas, items, resumen);
  await cargarRecetas(db, opciones, consultas, resumen);

  const patologias = new Map<string, string>();
  for (const c of consultas) {
    // LA ÚLTIMA GANA: una condición crónica se escribe en cada consulta
    // y la más reciente es la que vale. Las consultas vienen en el orden
    // del archivo, que es cronológico.
    if (c.pacienteId && c.patologia) patologias.set(c.pacienteId, c.patologia);
  }
  await cargarPatologias(db, opciones, patologias, resumen);

  // -------------------------------------------------------------------
  // Y LOS EVENTOS DE TODO LO QUE SE ACABA DE IMPORTAR
  // -------------------------------------------------------------------
  //
  // ESTE PASO FALTABA, Y COSTÓ DOS VECES.
  //
  // La línea de tiempo del expediente —y las pestañas, que son la misma
  // línea filtrada— se arma desde `crm_interacciones`, no desde las
  // tablas clínicas. Cuando la clínica registra algo desde la interfaz,
  // el mismo código que lo guarda registra el evento. La importación
  // escribía las filas clínicas **sin pasar por ese punto**.
  //
  // Resultado, medido en Medicavet: el paciente Maylo con 50 preventivos
  // cargados y sus pestañas diciendo «Nada registrado de este tipo»;
  // 3 064 filas en `cuidados_preventivos` y cero interacciones. Se
  // rellenó a mano con el guion de operación, y el 10 de diciembre el
  // relevamiento del historial clínico encontró que lo mismo podía estar
  // pasando con las atenciones importadas.
  //
  // Dos veces el mismo olvido es el momento de que deje de ser un paso
  // que alguien tiene que acordarse de correr. Ahora **el relleno es
  // parte de importar**, no algo que se hace después.
  //
  // Se puede correr acá sin miedo porque:
  //
  //   · es idempotente (`ON CONFLICT (tipo, origen_tabla, origen_id) DO
  //     NOTHING`), así que no duplica nada si ya se corrió;
  //   · usa la fecha REAL de cada registro, no la de hoy: cincuenta
  //     vacunas de ocho años no quedan todas en el día de la migración;
  //   · **no dispara ningún envío.** Registrar un evento no manda nada.
  //
  // En ENSAYO no escribe —como todo el resto de la etapa—, pero sí
  // cuenta cuántos faltarían, que es lo que el informe en seco necesita
  // para poder prometer algo.
  // `ResumenEventos` informa POR TIPO, no un total: el total se suma acá.
  const sumar = (r: { porTipo: Array<{ creados: number }> }): number =>
    r.porTipo.reduce((a, t) => a + t.creados, 0);

  if (o.modo === "aplicado") {
    const creados = sumar(await registrarEventosDeLoImportado(db, o.tenantId));
    resumen.eventosDelExpediente = creados;
    if (creados > 0) {
      resumen.senales.push(
        `Se registraron ${creados} evento(s) del expediente para que lo importado se ` +
          `vea en la línea de tiempo y en las pestañas del paciente.`
      );
    }
  } else {
    const faltan = sumar(await contarEventosFaltantes(db, o.tenantId));
    resumen.eventosDelExpediente = faltan;
    if (faltan > 0) {
      resumen.senales.push(
        `Al aplicar se registrarán ${faltan} evento(s) del expediente, que es lo que ` +
          `hace que lo importado se vea en la ficha del paciente.`
      );
    }
  }

  // -------------------------------------------------------------------
  // Y LA COLA VUELVE A APUNTAR A SU DOCUMENTO — D-023
  // -------------------------------------------------------------------
  //
  // MISMO ARGUMENTO QUE EL BLOQUE DE ARRIBA, y por el mismo motivo: ya
  // pasó una vez. La recarga de ventas del 13/12 cambió la clave del
  // documento y dejó 2 456 filas de «Estudios por asignar» apuntando a
  // una clave que ya no existía: el contador decía 2 456 y la pantalla
  // mostraba 0 durante tres días. Resolver el vínculo es parte de
  // importar, no un paso que alguien tiene que acordarse de correr.
  //
  // Es idempotente —solo toca lo que está en NULL— y no escribe nada
  // clínico: ata filas de la cola a la venta de la que salieron.
  if (o.modo === "aplicado") {
    const doc = await resolverDocumentosDeLaCola(db, o.tenantId);
    if (doc.ambiguos > 0 || doc.sinDocumento > 0 || doc.sinCliente > 0) {
      // SE DICE AUNQUE NO SEA UN ERROR: son las filas que la pantalla no
      // va a poder mostrar, y callarlas es volver a tener un contador que
      // promete más de lo que la lista entrega.
      resumen.senales.push(
        `De las colas con documento, ${doc.resueltos} quedaron atadas a su venta; ` +
          `${doc.ambiguos} tienen un número que existe en más de un documento, ` +
          `${doc.sinDocumento} no cruzan con ninguno y ${doc.sinCliente} salen de una venta sin ` +
          `cliente. Esas no se pueden resolver eligiendo.`
      );
    }
  }

  await db.query(`UPDATE mig_lotes SET resumen = $2::jsonb, terminado_en = now() WHERE id = $1`, [
    loteId,
    JSON.stringify(resumen),
  ]);

  return { loteId, resumen };
}

/**
 * El informe de la etapa 2, SIN DATOS PERSONALES.
 *
 * La regla es la misma que la etapa 1 y por el mismo motivo: este
 * archivo se commitea y se lee en una reunión. Los nombres viven en
 * `mig_pendientes`, que solo se ve dentro de la clínica.
 */
/** Las que de verdad quedan para que alguien elija la mascota. */
function enLaCola(r: ResumenEtapa2): number {
  return Math.max(
    0,
    r.aplicaciones.porAsignar -
      r.aplicaciones.sinMascotaConocida -
      r.aplicaciones.superadasPorUnaPosterior
  );
}

export function informeEtapa2(r: ResumenEtapa2, modo: "ensayo" | "aplicado"): string {
  const l: string[] = [];
  const tabla = (titulo: string, filas: Array<[string, string | number]>) => {
    l.push(`## ${titulo}`, "", "| Qué | Cuántos |", "|---|---|");
    for (const [k, v] of filas) l.push(`| ${k} | ${v} |`);
    l.push("");
  };

  l.push(`# Migración desde Digital Vet — etapa 2, el historial (${modo})`);
  l.push("");
  l.push("> Sin datos personales: conteos, años y descripciones de problemas.");
  l.push("");

  tabla("Consultas", [
    ["Leídas", r.consultas.leidas],
    ["Cargadas", r.consultas.creadas],
    ["Ya estaban (reejecución)", r.consultas.yaEstaban],
    ["Con plan de tratamiento", r.consultas.conPlanDeTratamiento],
    ["Con patología permanente", r.consultas.patologiasPermanentes],
    ["**Mascotas creadas desde el expediente**", r.consultas.pacientesCreados],
    ["De esas, sin dueño identificable", r.consultas.pacientesSinDuenoReal],
  ]);
  if (r.consultas.pacientesCreados > 0) {
    l.push("");
    l.push(
      "> El reporte de pacientes de Digital Vet trae menos mascotas que las que mencionan los " +
        "expedientes: las que faltaban se crearon acá, con el nombre, el dueño y el número de " +
        "expediente que traía la consulta. **Nacen con la ficha incompleta** —sin especie, sin " +
        "raza, sin sexo— y aparecen en el filtro «Ficha por completar» del listado de pacientes."
    );
  }
  l.push(
    `Por año: ${
      Object.entries(r.consultas.porAnio)
        .sort()
        .map(([a, n]) => `${a}: ${n}`)
        .join(" · ") || "ninguna"
    }`
  );
  l.push("");
  l.push(`Médicos mapeados a un usuario (${r.consultas.medicosMapeados.length}): ${
    r.consultas.medicosMapeados.join(", ") || "ninguno"
  }`);
  l.push(`**Médicos sin usuario** (${r.consultas.medicosSinMapear.length}): ${
    r.consultas.medicosSinMapear.join(", ") || "ninguno"
  }`);
  l.push("");

  tabla("Ventas", [
    ["Líneas leídas", r.ventas.lineasLeidas],
    ["Documentos", r.ventas.documentos],
    ["Cargados", r.ventas.creadas],
    ["Ya estaban", r.ventas.yaEstaban],
    ["**Sin cliente identificado**", r.ventas.sinCliente],
    ["Ítems sin ligar al catálogo", r.ventas.itemsSinCatalogo],
  ]);
  const meses = Object.entries(r.ventas.porMes).sort();
  if (meses.length > 0) {
    l.push("### Total por mes, para contrastar con el origen", "");
    l.push("| Mes | Total |", "|---|---|");
    for (const [m, total] of meses) l.push(`| ${m} | ${Math.round(total).toLocaleString("es-CR")} |`);
    l.push("");
  }

  tabla("Vacunas y desparasitaciones derivadas", [
    ["**Confirmadas** (venta y expediente, o una sola mascota)", r.aplicaciones.confirmadas],
    ["**Probables** (solo el texto del expediente)", r.aplicaciones.probables],
    ["Sin mascota a la cual asignarlas (el cliente no tiene ninguna)", r.aplicaciones.sinMascotaConocida],
    ["Superadas por otra posterior del mismo tipo", r.aplicaciones.superadasPorUnaPosterior],
    ["**EN LA COLA, para elegir la mascota**", enLaCola(r)],
    ["Vacunas", r.aplicaciones.vacunas],
    ["Desparasitaciones", r.aplicaciones.desparasitaciones],
    ["Con vencimiento a futuro (los únicos que pueden avisar)", r.aplicaciones.vencimientosFuturos],
  ]);
  l.push(
    "Las **probables** se confirman en la próxima visita: el expediente las muestra al hacer " +
      "check-in. Las **por asignar** se resuelven en Calidad de datos › De la migración, " +
      "eligiendo la mascota entre las candidatas."
  );
  l.push("");

  tabla("Estudios de laboratorio", [
    ["Importados", r.estudios.importados],
    ["Con la conclusión del médico (venta y expediente)", r.estudios.confirmados],
    ["**Por asignar** (venta con varias mascotas posibles)", r.estudios.porAsignar],
    ["Con valores numéricos", r.estudios.conValores],
  ]);
  l.push(
    "Digital Vet **no guarda los valores**: guarda qué estudio se hizo y qué concluyó el médico. " +
      "Los estudios importados lo dicen en su observación, y las gráficas de evolución empiezan " +
      "con los estudios nuevos."
  );
  l.push("");
  const tipos = Object.entries(r.estudios.porTipo).sort((a, b) => b[1] - a[1]);
  if (tipos.length > 0) {
    l.push(
      `Tipos más frecuentes: ${tipos
        .slice(0, 15)
        .map(([t, n]) => `${t} (${n})`)
        .join(" · ")}`
    );
    l.push("");
  }

  tabla("Tratamientos y recetas", [
    ["Consultas con plan de tratamiento (guardado tal cual)", r.recetas.textoGuardado],
    ["Recetas estructuradas extraídas", r.recetas.estructuradas],
    ["De esas, ligadas a un producto del catálogo", r.recetas.ligadasAlCatalogo],
    ["Patologías permanentes llevadas a alertas", r.consultas.patologiasPermanentes],
  ]);
  l.push(
    "El plan completo queda **tal cual** dentro de la atención: es lo más valioso para el médico " +
      "y no se interpreta. Solo se estructura lo que viene inequívoco —medicamento, dosis, " +
      "frecuencia y duración en la misma línea—, porque una receta a medias estructurada aparece " +
      "como si fuera completa y le falta la dosis."
  );
  l.push("");

  tabla("Ítems de venta clasificados", [
    ["Reconocidos como vacuna, desparasitante, estudio o medicamento", r.itemsDeAplicacion.detectados],
    ["Validados por la clínica", r.itemsDeAplicacion.validadosPorLaClinica],
  ]);

  l.push("## Trabajo de revisión que queda", "");
  // EL NÚMERO QUE SE INFORMA ES EL QUE ALGUIEN VA A TRABAJAR, no el
  // total de lo que no se pudo resolver. Decir «5 378 por revisar»
  // cuando 4 431 no se pueden revisar —son de clientes sin mascota— y
  // 339 ya están superadas no informa: asusta y se ignora.
  const aRevisar = enLaCola(r) + r.aplicaciones.probables;
  l.push(
    aRevisar === 0
      ? "- Nada pendiente de revisión."
      : `- **${aRevisar}** aplicaciones para revisar: ${enLaCola(r)} eligiendo la mascota y ` +
        `${r.aplicaciones.probables} confirmando en la próxima visita.`
  );
  if (r.aplicaciones.sinMascotaConocida + r.aplicaciones.superadasPorUnaPosterior > 0) {
    l.push(
      `- Las otras ${
        r.aplicaciones.sinMascotaConocida + r.aplicaciones.superadasPorUnaPosterior
      } que no se pudieron asignar NO están en la cola, y el motivo está en las señales de abajo.`
    );
  }
  l.push("");

  l.push("## Señales para confirmar con la clínica", "");
  for (const s of r.senales) l.push(`- ${s}`);
  if (r.senales.length === 0) l.push("- (ninguna)");
  l.push("");

  l.push("## Lo que esta etapa NO hizo, a propósito", "");
  l.push("- Las ventas importadas **no movieron inventario, no pasaron por caja y no emitieron comprobantes**.");
  l.push("- Las recetas históricas **nunca quedan activas** ni generan recordatorios de dosis.");
  l.push("- Lo controlado histórico es un **antecedente clínico**: el libro legal del 19 empieza con lo que se registre en Vetline.");
  l.push("- Los vencimientos **ya pasados no avisan**: solo los posteriores a la importación, y únicamente cuando la clínica encienda ese correo.");

  return l.join("\n");
}
