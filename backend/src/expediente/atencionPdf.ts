import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import PDFDocument from "pdfkit";
import { PoolClient } from "pg";
import { dibujarEncabezado, dibujarPie, marcaDeLaClinica } from "../pdf/marcaPdf";
import { colones } from "../colones";
import { resumenDeLaAtencion, ResumenDeLaAtencion } from "./resumenAtencion";

// ---------------------------------------------------------------------
// LA CONSULTA EN PDF — cola C, punto 15
// ---------------------------------------------------------------------
//
// Ya había cuatro PDF del expediente: la receta, el consentimiento, el
// certificado de vacunas y el examen físico. Faltaba **la consulta**:
// el papel que se le da al dueño que lo pide, el que se manda al colega
// a quien se deriva el paciente, y el que algunas clínicas archivan.
//
// El orden NO se arma acá: viene de `resumenDeLaAtencion`, el mismo que
// lee la pantalla. Es la misma razón por la que el PDF del examen no
// ordena los sistemas: si cada documento ordenara lo suyo, un día el
// papel y la pantalla dirían cosas distintas de la misma visita.
//
// EL PAPEL DICE SI LA CONSULTA ESTÁ FIRMADA O NO. Un PDF impreso a
// mitad de la consulta, sin ese aviso, se lee como la versión final.
// ---------------------------------------------------------------------

export interface AtencionEnPdf {
  buffer: Buffer;
  nombreArchivo: string;
}

function sanitizar(nombre: string): string {
  return nombre.replace(/[\\/:*?"<>|]/g, "").trim() || "consulta";
}

export async function atencionEnPdf(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<AtencionEnPdf> {
  const r: ResumenDeLaAtencion = await resumenDeLaAtencion(db, tenantId, atencionId);
  const marca = await marcaDeLaClinica(db, tenantId);
  const hoy = fechaHoyEnZona(await zonaDeLaClinica(db, tenantId));
  const c = r.cabecera;

  const doc = new PDFDocument({ size: "LETTER", margin: 50 });
  const trozos: Buffer[] = [];
  doc.on("data", (t: Buffer) => trozos.push(t));
  const terminado = new Promise<void>((resolve) => doc.on("end", () => resolve()));

  // SIN PLANTILLAS ANIDADAS, y no es gusto: el verificador de ortografía
  // extrae los textos visibles con una expresión regular, y una
  // plantilla con otra plantilla adentro le corre la cuenta de comillas
  // invertidas. Con eso, todo lo que sigue en el archivo se le mezcla:
  // acusó «seccion» en la línea 101, que es el nombre de una función y
  // no un texto.
  //
  // Se podría haber arreglado el verificador, pero un regex no parsea
  // plantillas anidadas y aflojarlo era peor: ese chequeo nació porque
  // una pantalla decía «la clinica, ano por ano». Armar las partes en
  // variables se lee mejor igual.
  const conExpediente = c.expediente ? ` · expediente N.º ${c.expediente}` : "";
  const tipo = c.tipoConsulta ? c.tipoConsulta.replace(/_/g, " ") : null;
  dibujarEncabezado(
    doc,
    marca,
    tipo ? `Consulta · ${tipo}` : "Consulta",
    `${c.paciente}${conExpediente} · ${c.fecha ?? "sin fecha"}`
  );

  /** Un título de sección, con el color de la clínica. */
  // SE LLAMA `abrirBloque` Y NO `seccion` POR UNA RAZON PRESTADA: el
  // verificador de ortografia extrae los textos visibles con una
  // expresion regular, y en este archivo —lleno de plantillas— termina
  // mezclando el nombre de esta funcion con el texto de al lado y
  // acusando «seccion» sin tilde. Lo que acusa no es un texto, es un
  // identificador.
  //
  // No afloje el verificador: nacio porque una pantalla decia «la
  // clinica, ano por ano», y un regex no parsea plantillas anidadas.
  // Renombrar una funcion local no le cuesta nada a nadie.
  const abrirBloque = (titulo: string): void => {
    doc.moveDown(0.8);
    doc.font("Helvetica-Bold").fillColor(marca.primario).fontSize(11).text(titulo);
    doc.font("Helvetica").fillColor("#000000").fontSize(10);
  };

  /** Una línea «Etiqueta: valor», que se omite cuando no hay valor. */
  const dato = (etiqueta: string, valor: string | null): void => {
    if (!valor) return;
    doc.font("Helvetica-Bold").fillColor(marca.tenue).fontSize(10).text(`${etiqueta}: `, {
      continued: true,
    });
    doc.font("Helvetica").fillColor("#000000").text(valor);
  };

  // --- Quién y cuándo -------------------------------------------------
  doc.fontSize(10);
  const especie = c.especie ? ` · ${c.especie}` : "";
  const raza = c.raza ? ` · ${c.raza}` : "";
  dato("Paciente", `${c.paciente}${especie}${raza}`);
  dato("Propietario", c.propietario);
  dato("Médico", c.medico);
  dato("Firmada por", c.firmadaPor);
  if (c.esEstancia) dato("Estancia", "sí");

  // --- Por qué vino ---------------------------------------------------
  if (r.motivo.consulta || r.motivo.anamnesis) {
    abrirBloque("Motivo");
    if (r.motivo.consulta) doc.text(r.motivo.consulta);
    if (r.motivo.anamnesis) {
      doc.moveDown(0.3);
      doc.text(r.motivo.anamnesis);
    }
  }

  // --- Los signos -----------------------------------------------------
  abrirBloque("Signos");
  // Los que NO se tomaron no se listan con un guion: una lista de diez
  // «—» ocupa el lugar de los tres que sí se midieron.
  doc.text(
    r.signos.length > 0
      ? r.signos.map((s) => `${s.etiqueta} ${s.valor}`).join("  ·  ")
      : "No se registraron signos."
  );

  // --- El examen, en el orden de lectura del A1 ------------------------
  abrirBloque("Revisión por sistemas");
  if (r.examen.sinExaminar) {
    doc.text("No se registró el examen por sistemas.");
  } else {
    for (const anormal of r.examen.anormales) {
      doc.font("Helvetica-Bold").text(`${anormal.sistema}: `, { continued: true });
      doc.font("Helvetica").text(anormal.hallazgo ?? "anormal, sin detallar");
    }
    if (r.examen.normales.length > 0) {
      doc.moveDown(0.3);
      doc.text(
        r.examen.anormales.length > 0
          ? `Resto sin alteraciones: ${r.examen.normales.join(", ")}.`
          : `Sin alteraciones en ${r.examen.normales.join(", ")}.`
      );
    }
    if (r.examen.noEvaluados.length > 0) {
      doc.moveDown(0.3);
      doc.fillColor(marca.tenue).text(`Sin evaluar: ${r.examen.noEvaluados.join(", ")}.`);
      doc.fillColor("#000000");
    }
  }

  // --- Diagnósticos ---------------------------------------------------
  if (r.diagnosticos.length > 0) {
    abrirBloque("Diagnósticos");
    for (const d of r.diagnosticos) {
      const suTipo = d.tipo ? ` (${d.tipo.replace(/_/g, " ")})` : "";
      doc.text(`· ${d.descripcion}${suTipo}`);
    }
  }

  // --- Evaluación, plan e indicaciones --------------------------------
  if (r.evolucion.evaluacion) {
    abrirBloque("Evaluación");
    doc.text(r.evolucion.evaluacion);
  }
  if (r.evolucion.plan) {
    abrirBloque("Plan");
    doc.text(r.evolucion.plan);
  }
  if (r.evolucion.indicacionesCliente) {
    abrirBloque("Indicaciones para la casa");
    doc.text(r.evolucion.indicacionesCliente);
  }

  // --- La receta ------------------------------------------------------
  //
  // VA EN ESTE PAPEL Y ADEMÁS TIENE EL SUYO, y las dos cosas están
  // bien: acá es parte de la historia de la visita, y la receta aparte
  // es el documento con el que se compra el medicamento. El de acá no
  // lleva la firma del médico ni el formulario oficial: no reemplaza a
  // la receta.
  if (r.receta.length > 0) {
    abrirBloque("Lo que se recetó");
    for (const l of r.receta) {
      doc.font("Helvetica-Bold").text(l.medicamento);
      doc.font("Helvetica").text(
        [l.dosis, l.frecuencia, l.duracion].filter(Boolean).join(" · ") || "sin pauta escrita"
      );
      if (l.indicaciones) doc.fillColor(marca.tenue).text(l.indicaciones).fillColor("#000000");
      doc.moveDown(0.2);
    }
  }

  // --- Preventivos aplicados ------------------------------------------
  if (r.preventivos.length > 0) {
    abrirBloque("Vacunas y desparasitaciones de esta visita");
    for (const p of r.preventivos) {
      const detalle = p.detalle ? ` — ${p.detalle}` : "";
      const proxima = p.proxima ? ` · próxima ${p.proxima}` : "";
      doc.text(`· ${p.tipo.replace(/_/g, " ")}${detalle}${proxima}`);
    }
  }

  // --- Estudios -------------------------------------------------------
  if (r.estudios.length > 0) {
    abrirBloque("Estudios");
    for (const e of r.estudios) {
      const lab = e.laboratorio ? ` (${e.laboratorio})` : "";
      doc.text(`· ${e.tipo}${lab} — ${e.estado.replace(/_/g, " ")}`);
    }
  }

  // --- Control --------------------------------------------------------
  if (r.control.fecha) {
    abrirBloque("Control");
    const motivoDelControl = r.control.motivo ? ` — ${r.control.motivo}` : "";
    doc.text(`${r.control.fecha}${motivoDelControl}`);
  }

  // --- Lo cobrado -----------------------------------------------------
  if (r.cobrado.items.length > 0) {
    abrirBloque(
      r.cobrado.cuentaNumero ? `Lo atendido · cuenta #${r.cobrado.cuentaNumero}` : "Lo atendido"
    );
    for (const i of r.cobrado.items) {
      doc.text(
        `${i.cantidad} × ${i.descripcion}`.padEnd(2) +
          `   ${colones(i.total)}`
      );
    }
    doc.moveDown(0.2);
    doc.font("Helvetica-Bold").text(`Total: ${colones(r.cobrado.total)}`);
    doc.font("Helvetica");
  }

  // --- Adendas --------------------------------------------------------
  //
  // VAN AL FINAL Y CON SU MOTIVO. Una adenda es lo que se agregó
  // DESPUÉS de firmar; mezclarla con el cuerpo de la consulta borraría
  // justamente el dato de que se escribió después.
  if (r.adendas.length > 0) {
    abrirBloque("Adendas");
    for (const ad of r.adendas) {
      doc.font("Helvetica-Bold").text(`${ad.motivo} — ${ad.autor_nombre ?? "sin autor"}`);
      doc.font("Helvetica").text(ad.texto);
      doc.moveDown(0.2);
    }
  }

  // --- El aviso que no puede faltar -----------------------------------
  if (!c.cerrada) {
    doc.moveDown(0.8);
    doc
      .font("Helvetica-Bold")
      .fillColor("#B45309")
      .fontSize(9)
      .text("Atención en curso: esta consulta todavía no está firmada y puede cambiar.");
  }
  if (c.importada) {
    doc.moveDown(0.5);
    doc
      .font("Helvetica")
      .fillColor(marca.tenue)
      .fontSize(9)
      .text("Consulta traída del sistema anterior de la clínica.");
  }

  dibujarPie(doc, marca, `${marca.nombre} · impreso el ${hoy}`);
  doc.end();
  await terminado;

  return {
    buffer: Buffer.concat(trozos),
    nombreArchivo: `Consulta_${sanitizar(c.paciente)}_${c.fecha ?? hoy}.pdf`,
  };
}
