// ---------------------------------------------------------------------
// EL HISTORIAL COMPLETO DE DIGITAL VET — pedido urgente del 10 de diciembre
//
//   node dist/operacion/cargarConsultasDigitalVet.js --archivo <ruta> --tenant <id|nombre>
//   node dist/operacion/cargarConsultasDigitalVet.js --archivo <ruta> --tenant <id|nombre> --aplicar
//
// Sin `--aplicar` no escribe nada.
// ---------------------------------------------------------------------
//
// POR QUÉ EXISTE
//
// «La doctora no puede atender con Vetline sin ver lo que se hizo en las
// consultas anteriores.» La importación original trajo 4 354 atenciones
// con el MOTIVO y poco más: medido el 10 de diciembre, 670 con
// anamnesis y 657 con plan sobre 4 354. El reporte DIN-65 —«Reporte de
// Consultas Veterinarias»— trae 5 528 consultas con el Detalle completo
// (el más largo, 4 233 caracteres, contra los ~120 que muestra la
// lista de Digital Vet en pantalla).
//
// ES COMPLEMENTARIO E IDEMPOTENTE, POR Id DE DIGITAL VET
//
//   · la que ya está se COMPLETA, sin duplicarla;
//   · la que falta se CREA, ligada a su paciente;
//   · correrlo dos veces deja el mismo resultado.
//
// LA FECHA SE CORRIGE DE PASO. Las 4 354 quedaron con `creado_en` en
// medianoche UTC, que en Costa Rica es el día anterior a las 18:00: la
// consulta del 28 de diciembre se veía como 27. Acá la fecha se guarda
// al MEDIODÍA de la zona de la clínica, que es la hora que ningún
// cambio de zona puede correr de día.
//
// LO QUE NO HACE: no cobra, no agenda, no genera recordatorios ni
// movimientos de inventario, y no toca el peso ni los signos —el
// reporte no los trae, y eso queda anotado como pendiente—.
//
// CÓMO SE LIGA UNA CONSULTA NUEVA A SU PACIENTE. El reporte da nombres,
// no ids: «Cliente» y «Mascota». Se busca el paciente por nombre
// normalizado dentro de los de ese cliente, también por nombre
// normalizado. Lo que no case **no se crea**: se cuenta y se lista con
// su motivo. Inventar a qué paciente pertenece una consulta clínica es
// peor que no cargarla.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { leerTablaHtml, normalizarFecha } from "../migracion/lectores";
import { registrarEventosDeLoImportado } from "../migracion/eventosDeLoImportado";
import { zonaDeLaClinica } from "../fecha";

function arg(n: string): string | undefined {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Minúsculas, sin tildes ni signos: «Mª José» y «ma jose» son lo mismo. */
function nrm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

/** El valor de una columna, tolerando mayúsculas, tildes y espacios. */
function campo(f: Record<string, string>, ...nombres: string[]): string {
  const claves = Object.keys(f);
  for (const n of nombres) {
    const buscado = nrm(n);
    for (const k of claves) {
      if (nrm(k) === buscado) return String(f[k] ?? "").trim();
    }
  }
  return "";
}

function oNulo(s: string): string | null {
  const t = s.trim();
  return t === "" ? null : t;
}

interface Consulta {
  id: string;
  cliente: string;
  mascota: string;
  fecha: string | null;
  motivo: string | null;
  detalle: string | null;
  laboratorio: string | null;
  diagnostico: string | null;
  plan: string | null;
  recomendaciones: string | null;
  notas: string | null;
}

export function leerConsultas(ruta: string): Consulta[] {
  return leerTablaHtml(ruta, "consultas de Digital Vet")
    .map((f) => ({
      id: campo(f, "Id").trim(),
      cliente: campo(f, "Cliente"),
      mascota: campo(f, "Mascota"),
      fecha: normalizarFecha(campo(f, "Fecha")),
      motivo: oNulo(campo(f, "Motivo Consulta")),
      detalle: oNulo(campo(f, "Detalle")),
      laboratorio: oNulo(campo(f, "examenes laboratorio", "exámenes laboratorio")),
      diagnostico: oNulo(campo(f, "Diagnostico Presuntivo", "Diagnóstico Presuntivo")),
      plan: oNulo(campo(f, "plan tx")),
      recomendaciones: oNulo(campo(f, "Recomendaciones")),
      notas: oNulo(campo(f, "Notas")),
    }))
    .filter((c) => c.id !== "");
}

/**
 * El diagnóstico y las notas, en un solo texto cuando hay los dos.
 *
 * `atenciones.nota_medica` guarda lo que el médico anotó aparte, y el
 * reporte trae «Notas» y «exámenes laboratorio» como dos columnas
 * distintas. Se juntan con su rótulo en vez de perder una: el
 * expediente tiene que poder decir de dónde salió cada línea.
 */
function notaCompleta(c: Consulta): string | null {
  const partes: string[] = [];
  if (c.laboratorio) partes.push(`Exámenes de laboratorio: ${c.laboratorio}`);
  if (c.notas) partes.push(c.notas);
  return partes.length > 0 ? partes.join("\n\n") : null;
}

async function main(): Promise<void> {
  const ruta = arg("archivo");
  const quien = arg("tenant");
  const aplicar = process.argv.includes("--aplicar");
  if (!ruta || !quien) {
    console.error("Faltan --archivo y --tenant");
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE id::text = $1 OR nombre = $1 OR slug = $1`,
    [quien]
  );
  if (t.rows.length === 0) {
    console.error(`No encontré la clínica «${quien}».`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre}`);
  console.log(aplicar ? "Modo: APLICAR\n" : "Modo: ENSAYO (no escribe nada)\n");

  const consultas = leerConsultas(ruta);
  console.log(`Consultas en el archivo: ${consultas.length}`);
  console.log(`  con detalle ........ ${consultas.filter((c) => c.detalle).length}`);
  console.log(`  con plan ........... ${consultas.filter((c) => c.plan).length}`);
  console.log(`  sin fecha legible .. ${consultas.filter((c) => !c.fecha).length}`);

  await conAlcanceTenant(tenantId, async (db) => {
    const zona = await zonaDeLaClinica(db, tenantId);

    // --- lo que ya está, por Id de Digital Vet --------------------
    const existentes = new Map<string, string>();
    for (const r of (
      await db.query<{ id: string; origen_id: string }>(
        `SELECT id, origen_id FROM atenciones
          WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id IS NOT NULL`,
        [tenantId]
      )
    ).rows) {
      existentes.set(String(r.origen_id).trim(), r.id);
    }
    console.log(`\nYa importadas con Id: ${existentes.size}`);

    // --- los pacientes, por cliente + mascota ---------------------
    const porClienteMascota = new Map<string, string>();
    const porMascotaSola = new Map<string, string[]>();
    /** El dueño de cada paciente, normalizado, para desempatar homónimas. */
    const duenioDelPaciente = new Map<string, string>();
    for (const p of (
      await db.query<{ id: string; mascota: string; cliente: string | null }>(
        `SELECT pa.id, pa.nombre AS mascota, pr.nombre AS cliente
           FROM pacientes pa
           LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
          WHERE pa.tenant_id = $1`,
        [tenantId]
      )
    ).rows) {
      const m = nrm(p.mascota);
      porClienteMascota.set(`${nrm(p.cliente ?? "")}|${m}`, p.id);
      const lista = porMascotaSola.get(m);
      if (lista) lista.push(p.id);
      else porMascotaSola.set(m, [p.id]);
      duenioDelPaciente.set(p.id, nrm(p.cliente ?? ""));
    }

    const aCompletar: Consulta[] = [];
    const aCrear: Array<{ c: Consulta; pacienteId: string }> = [];
    const sinVincular: Array<{ c: Consulta; motivo: string }> = [];
    let ejemplosAmbiguos = 0;

    for (const c of consultas) {
      if (existentes.has(c.id)) {
        aCompletar.push(c);
        continue;
      }
      if (!c.fecha) {
        sinVincular.push({ c, motivo: "sin fecha legible" });
        continue;
      }
      const porLosDos = porClienteMascota.get(`${nrm(c.cliente)}|${nrm(c.mascota)}`);
      if (porLosDos) {
        aCrear.push({ c, pacienteId: porLosDos });
        continue;
      }
      // Por la mascota sola, SOLO si no hay ambigüedad: dos «Luna» de
      // dueños distintos no se resuelven adivinando.
      const soloUna = porMascotaSola.get(nrm(c.mascota));
      if (soloUna && soloUna.length === 1) {
        aCrear.push({ c, pacienteId: soloUna[0] });
        continue;
      }

      // HOMÓNIMAS: se desempata por las PALABRAS del nombre del dueño.
      //
      // El nombre completo casi nunca coincide carácter por carácter
      // —«MARIA JOSE SOLIS» contra «Maria Jose Solis Vargas»—, pero los
      // apellidos sí. Se cuenta cuántas palabras comparten, y solo se
      // liga si **una sola** candidata es la que más comparte y comparte
      // al menos dos. Un empate no se resuelve: se deja en la lista.
      if (soloUna && soloUna.length > 1) {
        const palabrasDelArchivo = new Set(nrm(c.cliente).split(" ").filter((x) => x.length > 2));
        const puntajes = soloUna.map((id) => {
          const duenio = duenioDelPaciente.get(id) ?? "";
          const suyas = new Set(duenio.split(" ").filter((x) => x.length > 2));
          let comunes = 0;
          for (const w of palabrasDelArchivo) if (suyas.has(w)) comunes += 1;
          return { id, comunes };
        });
        if (process.argv.includes("--mostrar-ambiguas") && ejemplosAmbiguos < 8) {
          ejemplosAmbiguos += 1;
          console.log(`
  AMBIGUA Id ${c.id}: archivo dice «${c.cliente}» / «${c.mascota}»`);
          for (const q of puntajes) {
            console.log(`     candidata: «${duenioDelPaciente.get(q.id) ?? ""}»  comunes=${q.comunes}`);
          }
        }
        const mejor = Math.max(...puntajes.map((x) => x.comunes));
        const empatados = puntajes.filter((x) => x.comunes === mejor);
        if (mejor >= 2 && empatados.length === 1) {
          aCrear.push({ c, pacienteId: empatados[0].id });
          continue;
        }
      }

      sinVincular.push({
        c,
        motivo: soloUna ? `${soloUna.length} pacientes se llaman así` : "no encontré la mascota",
      });
    }

    console.log(`\n  a completar (ya existen) ... ${aCompletar.length}`);
    console.log(`  a crear .................... ${aCrear.length}`);
    console.log(`  SIN VINCULAR ............... ${sinVincular.length}`);
    if (sinVincular.length > 0) {
      const porMotivo = new Map<string, number>();
      for (const s of sinVincular) porMotivo.set(s.motivo, (porMotivo.get(s.motivo) ?? 0) + 1);
      for (const [m, n] of [...porMotivo.entries()].sort((a, b) => b[1] - a[1])) {
        console.log(`      ${n.toString().padStart(5)} · ${m}`);
      }
      console.log("    Diez ejemplos:");
      for (const s of sinVincular.slice(0, 10)) {
        console.log(`      Id ${s.c.id} · ${s.c.cliente} / ${s.c.mascota} · ${s.c.motivo}`);
      }
    }

    // --- QUÉ SON LAS QUE NO SE PUEDEN VINCULAR --------------------
    //
    // Miguel pidió caracterizarlas antes de decidir. La pregunta es si
    // son mascotas que no se migraron o un problema de nombres, y la
    // respuesta sale de mirar si el DUEÑO existe en Vetline: si no está
    // ni el dueño, la mascota tampoco se migró.
    if (sinVincular.length > 0) {
      const duenosDeVetline = new Set([...duenioDelPaciente.values()]);
      const pares = new Map<string, { anios: Set<string>; n: number; duenoExiste: boolean }>();
      for (const sv of sinVincular) {
        const clave = `${nrm(sv.c.cliente)}|${nrm(sv.c.mascota)}`;
        const anio = (sv.c.fecha ?? "").slice(0, 4);
        const ya = pares.get(clave);
        if (ya) {
          ya.n += 1;
          if (anio) ya.anios.add(anio);
        } else {
          pares.set(clave, {
            n: 1,
            anios: new Set(anio ? [anio] : []),
            duenoExiste: duenosDeVetline.has(nrm(sv.c.cliente)),
          });
        }
      }
      const conDueno = [...pares.values()].filter((x) => x.duenoExiste).length;
      console.log("\n  QUE SON LAS QUE NO SE VINCULAN:");
      console.log(`    mascotas distintas (cliente + mascota) .... ${pares.size}`);
      console.log(`    de esas, el DUENO si esta en Vetline ...... ${conDueno}`);
      console.log(`    el dueno tampoco esta ..................... ${pares.size - conDueno}`);
      const porAnio = new Map<string, number>();
      for (const sv of sinVincular) {
        const a = (sv.c.fecha ?? "").slice(0, 4);
        porAnio.set(a, (porAnio.get(a) ?? 0) + 1);
      }
      console.log("    consultas por ano:");
      for (const [a, n] of [...porAnio.entries()].sort()) {
        console.log(`      ${a}: ${n}`);
      }
    }

    if (!aplicar) {
      console.log("\nEnsayo: no se escribió nada.");
      return;
    }

    // --- completar lo que ya está ---------------------------------
    //
    // COALESCE AL REVÉS: gana lo del archivo cuando trae algo, y se
    // conserva lo que ya hubiera cuando el archivo viene vacío. Así
    // correrlo dos veces no borra nada, y una consulta que alguien
    // completó a mano en Vetline no se pisa con un vacío.
    let completadas = 0;
    for (const c of aCompletar) {
      const r = await db.query(
        `UPDATE atenciones
            SET motivo_consulta = COALESCE($3, motivo_consulta),
                anamnesis = COALESCE($4, anamnesis),
                evaluacion = COALESCE($5, evaluacion),
                plan_tratamiento = COALESCE($6, plan_tratamiento),
                indicaciones_cliente = COALESCE($7, indicaciones_cliente),
                -- LA NOTA SOLO SE LLENA SI ESTABA VACIA, nunca se
                -- reemplaza. No es una precaucion teorica: 1 135 de las
                -- 4 354 ya traian nota, y el trigger de inmutabilidad
                -- —con razon— rechaza cambiar una nota que dice algo.
                -- Con COALESCE normal, la carga entera rebotaba.
                nota_medica = CASE
                  WHEN COALESCE(btrim(nota_medica), '') = '' THEN $8
                  ELSE nota_medica
                END,
                -- LA FECHA, AL MEDIODÍA DE LA CLÍNICA. Estaba en
                -- medianoche UTC y se veía un día antes.
                creado_en = COALESCE(($9::date + time '12:00') AT TIME ZONE $10, creado_en),
                cerrada_en = COALESCE(($9::date + time '12:00') AT TIME ZONE $10, cerrada_en)
          WHERE tenant_id = $1 AND id = $2`,
        [
          tenantId,
          existentes.get(c.id),
          c.motivo,
          c.detalle,
          c.diagnostico,
          c.plan,
          c.recomendaciones,
          notaCompleta(c),
          c.fecha,
          zona,
        ]
      );
      completadas += r.rowCount ?? 0;
    }
    console.log(`\nCompletadas: ${completadas}`);

    // --- crear las que faltan -------------------------------------
    let creadas = 0;
    for (const { c, pacienteId } of aCrear) {
      const r = await db.query(
        `INSERT INTO atenciones
           (tenant_id, paciente_id, estado, origen_sistema, origen_id, importado_en,
            motivo_consulta, anamnesis, evaluacion, plan_tratamiento,
            indicaciones_cliente, nota_medica, creado_en, cerrada_en)
         VALUES ($1,$2,'cerrada','digital_vet',$3, now(),
                 $4,$5,$6,$7,$8,$9,
                 ($10::date + time '12:00') AT TIME ZONE $11,
                 ($10::date + time '12:00') AT TIME ZONE $11)
         ON CONFLICT DO NOTHING`,
        [
          tenantId,
          pacienteId,
          c.id,
          c.motivo,
          c.detalle,
          c.diagnostico,
          c.plan,
          c.recomendaciones,
          notaCompleta(c),
          c.fecha,
          zona,
        ]
      );
      creadas += r.rowCount ?? 0;
    }
    console.log(`Creadas: ${creadas}`);

    // --- los eventos de la línea de tiempo ------------------------
    //
    // Es el paso que ya costó dos veces olvidar: sin su fila en
    // `crm_interacciones`, una atención existe y no se ve. La función
    // es idempotente.
    const eventos = await registrarEventosDeLoImportado(db, tenantId);
    const nuevos = eventos.porTipo.reduce((a, x) => a + x.creados, 0);
    console.log(`Eventos de la línea de tiempo creados: ${nuevos}`);
  });

  await pool.end();
}

void main().catch((e) => {
  console.error("ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
