import PDFDocument from "pdfkit";
import { fechaCortaEnZona } from "./fecha";
import { MarcaDeClinica, pieDeExportacion } from "./marca/marcaClinica";
import { dibujarEncabezado } from "./pdf/marcaPdf";

// prompt_code_reporte_atenciones, Paso 3 — documento que se presenta ante
// el colegio de médicos veterinarios. No reusa el ensamblado de docx de
// los informes clínicos (esto es PDF, no Word) — reusa en cambio pdfkit,
// que ya está en el proyecto para las recetas (recetas.routes.ts), así
// que no hace falta agregar ninguna biblioteca nueva.

// LOS COLORES SALEN DE LA MARCA DE LA CLÍNICA (barrido de
// exportaciones, 2026-11-27). Estaban copiados acá —y los mismos tres,
// literalmente, en el comprobante y en la receta—, así que una clínica
// con su paleta cargada desde el 01c recibía igual el azul de Vetline en
// un documento que presenta ante el colegio.

// prompt: vincular caso↔cita — el reporte muestra exactamente 5 columnas
// (fecha de atención, hora de inicio, hora de fin, número de expediente,
// número de colegiado). medico_id/medico_nombre siguen viajando en el
// payload general (para el bloque de totales por médico) pero no forman
// parte de esta fila — colegiatura sí, es la única identificación del
// profesional que se muestra en la tabla.
interface FilaAtencion {
  id: string;
  /**
   * El día de la atención, COMO TEXTO (`2026-12-08`).
   *
   * Era `Date` y la base manda `::text` desde el 10 de diciembre: una
   * fecha sin hora no se convierte de zona. Acá eso importaba el doble,
   * porque `new Date("2026-12-08T00:00:00.000Z")` formateado con
   * `timeZone: "UTC"` daba el día correcto por casualidad, y el día que
   * alguien sacara ese `timeZone` el PDF habría mostrado el 7.
   */
  fecha: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  numero_expediente: number | null;
  paciente_nombre: string;
  estado: string;
  colegiatura: string | null;
}

/** Una atención del rango sin cita en la agenda. Lleva su fecha. */
interface FilaSinCita {
  id: string;
  fecha: string;
  numero_expediente: number | null;
  paciente_nombre: string;
  medico_nombre: string;
}

export interface DatosReporteAtencionesPdf {
  clinica: { nombre: string; nombre_fiscal: string | null; numero_identificacion: string | null; tipo_identificacion_etiqueta: string | null } | undefined;
  rango: { desde: string; hasta: string };
  generadoPor: string;
  generadoEn: Date;
  /** La zona de la clínica, para fechar la emisión en su hora. */
  zonaHoraria?: string | null;
  atenciones: FilaAtencion[];
  casosSinCita: FilaSinCita[];
  totalAtenciones: number;
  totalesPorMedico: { medicoNombre: string; total: number }[];
  porEstado?: { estado: string; total: number }[];
}

/**
 * `2026-12-08` → `8 dic 2026`.
 *
 * SIN `new Date`, y por eso: lo que llega es un día, no un instante.
 * Construir un `Date` para formatear un día obliga a elegir una zona, y
 * la elección equivocada corre el papel un día entero. El mismo formato
 * que `formatearFechaCorta` del navegador, que es el de toda la
 * plataforma.
 */
const MESES_CORTOS = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];

function formatearFechaCorta(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha));
  if (!m) return String(fecha);
  return `${Number(m[3])} ${MESES_CORTOS[Number(m[2]) - 1]} ${m[1]}`;
}

function formatearHora(hora: string | null): string {
  // "09:00:00" -> "09:00" — pdfkit no formatea, y el segundo no aporta nada acá.
  return hora ? hora.slice(0, 5) : "—";
}

/** Cómo se lee el estado de una atención en el papel. */
function estadoLegible(estado: string): string {
  if (estado === "cerrada") return "Cerrada";
  if (estado === "borrador") return "En borrador";
  if (estado === "abierta") return "Abierta";
  return estado;
}

function colegiaturaOFaltante(colegiatura: string | null): string {
  return colegiatura && colegiatura.trim() ? colegiatura : "FALTA COLEGIATURA";
}

export function generarPdfReporteAtenciones(
  datos: DatosReporteAtencionesPdf,
  marca: MarcaDeClinica,
  usuario?: string
): Promise<Buffer> {
  const PDF_COLOR_PRIMARIO = marca.primario;
  const PDF_COLOR_ACENTO = marca.primario;
  const PDF_COLOR_MUTED = marca.tenue;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: "LETTER", bufferPages: true });
    const buffers: Buffer[] = [];
    doc.on("data", (chunk) => buffers.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(buffers)));
    doc.on("error", reject);

    // --- Encabezado: la marca de la clínica, con su logo ---
    dibujarEncabezado(doc, marca, "Reporte de Atenciones", pieDeExportacion(usuario));
    doc.fontSize(9).fillColor(PDF_COLOR_MUTED).font("Helvetica");
    if (datos.clinica?.nombre_fiscal) doc.text(`Nombre fiscal: ${datos.clinica.nombre_fiscal}`);
    if (datos.clinica?.numero_identificacion) {
      doc.text(
        `${datos.clinica.tipo_identificacion_etiqueta ?? "Identificación"}: ${datos.clinica.numero_identificacion}`
      );
    }
    doc.moveDown(0.6);

    doc.fontSize(10).fillColor("#000000").font("Helvetica-Bold");
    doc.text(`Rango cubierto: ${formatearFechaCorta(datos.rango.desde)} — ${formatearFechaCorta(datos.rango.hasta)}`);
    doc.font("Helvetica").fillColor(PDF_COLOR_MUTED).fontSize(9);
    // «Emitido el» SÍ es un instante, no un día: va con el formateador de
    // instantes, que pide una zona. `formatearFechaCorta` de acá arriba
    // es para días y toma texto, y pasarle un `Date` era el error que
    // encontró el compilador al cambiar el tipo.
    doc.text(
      `Emitido el ${fechaCortaEnZona(datos.generadoEn, datos.zonaHoraria)} por ${datos.generadoPor}`
    );
    doc.moveDown(1);

    // --- Tabla de atenciones ---
    doc.fontSize(12).fillColor(PDF_COLOR_ACENTO).font("Helvetica-Bold").text("Atenciones");
    doc.moveDown(0.3);

    // EL MISMO JUEGO DE COLUMNAS QUE LA PANTALLA. Entraron «Paciente» y
    // «Estado» el 10 de diciembre: sin el estado, el papel que se le
    // lleva al colegio da por cerrada una atención que el médico dejó
    // en borrador.
    const colX = {
      fecha: 50,
      inicio: 118,
      fin: 158,
      expediente: 198,
      paciente: 250,
      estado: 370,
      colegiatura: 440,
    };
    const anchoTabla = 500;

    const encabezadoFila = () => {
      doc.rect(50, doc.y, anchoTabla, 18).fill(PDF_COLOR_PRIMARIO);
      const y = doc.y + 4;
      doc.fontSize(8).fillColor("#FFFFFF").font("Helvetica-Bold");
      doc.text("Fecha", colX.fecha, y, { width: 64 });
      doc.text("Inicio", colX.inicio, y, { width: 36 });
      doc.text("Fin", colX.fin, y, { width: 36 });
      doc.text("Expediente", colX.expediente, y, { width: 48 });
      doc.text("Paciente", colX.paciente, y, { width: 116 });
      doc.text("Estado", colX.estado, y, { width: 66 });
      doc.text("Colegiado", colX.colegiatura, y, { width: 110 });
      doc.y += 20;
    };

    encabezadoFila();

    if (datos.atenciones.length === 0) {
      doc.fontSize(9).fillColor(PDF_COLOR_MUTED).font("Helvetica").text("Sin atenciones en este rango.", 50, doc.y);
      doc.moveDown(1);
    } else {
      doc.font("Helvetica").fontSize(8.5);
      for (const fila of datos.atenciones) {
        if (doc.y > 700) {
          doc.addPage();
          doc.y = 50;
          encabezadoFila();
          doc.font("Helvetica").fontSize(8.5);
        }
        const y = doc.y;
        doc.fillColor("#000000");
        doc.text(formatearFechaCorta(fila.fecha), colX.fecha, y, { width: 64 });
        doc.text(formatearHora(fila.hora_inicio), colX.inicio, y, { width: 36 });
        doc.text(formatearHora(fila.hora_fin), colX.fin, y, { width: 36 });
        doc.text(fila.numero_expediente != null ? String(fila.numero_expediente) : "—", colX.expediente, y, {
          width: 48,
        });
        doc.text(fila.paciente_nombre ?? "—", colX.paciente, y, { width: 116 });
        // El estado en ámbar cuando no está cerrada: en un papel sin
        // color igual se lee la palabra, y con color salta a la vista.
        doc.fillColor(fila.estado === "cerrada" ? "#000000" : "#B45309");
        doc.text(estadoLegible(fila.estado), colX.estado, y, { width: 66 });
        const colegiatura = colegiaturaOFaltante(fila.colegiatura);
        doc.fillColor(colegiatura === "FALTA COLEGIATURA" ? "#B91C1C" : "#000000");
        doc.text(colegiatura, colX.colegiatura, y, { width: 110 });
        doc.y = y + 14;
      }
    }

    // --- Totales ---
    doc.moveDown(1);
    if (doc.y > 680) {
      doc.addPage();
      doc.y = 50;
    }
    doc.fontSize(10).fillColor(PDF_COLOR_PRIMARIO).font("Helvetica-Bold").text(
        `Total de atenciones: ${datos.totalAtenciones}` +
          (datos.porEstado && datos.porEstado.length > 1
            ? ` — ${datos.porEstado
                .map((e) => `${e.total} ${estadoLegible(e.estado).toLowerCase()}`)
                .join(", ")}`
            : "")
      );
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica").fillColor("#000000");
    for (const fila of datos.totalesPorMedico) {
      doc.text(`  ${fila.medicoNombre}: ${fila.total}`);
    }

    // --- Casos sin cita asociada ---
    doc.moveDown(1.2);
    if (doc.y > 650) {
      doc.addPage();
      doc.y = 50;
    }
    // ACÁ DECÍA «Casos del rango sin cita asociada» y listaba los casos
    // de Vetline Ai, que en una clínica que no usa la IA están vacíos:
    // el papel afirmaba que no había nada mientras había atenciones.
    // Ahora son las atenciones sin cita, con su fecha, y salen de la
    // misma consulta que la tabla de arriba.
    doc.fontSize(12).fillColor("#000000").font("Helvetica-Bold").text("Atenciones sin cita en la agenda");
    doc.fontSize(8.5).fillColor(PDF_COLOR_MUTED).font("Helvetica");
    doc.text(
      "Pasaron, pero nadie las agendó: no tienen hora de la agenda, así que las horas de la tabla salen de cuándo se abrió y se cerró la atención. Están contadas en el total y listadas en la tabla de arriba; acá se repiten aparte para que no se pasen por alto."
    );
    doc.moveDown(0.4);

    if (datos.casosSinCita.length === 0) {
      doc
        .fontSize(9)
        .fillColor(PDF_COLOR_MUTED)
        .text("Todas las atenciones del rango tienen su cita.");
    } else {
      doc.fontSize(8.5).fillColor("#000000");
      for (const c of datos.casosSinCita) {
        const expediente = c.numero_expediente != null ? ` (expediente ${c.numero_expediente})` : "";
        doc.text(
          `${formatearFechaCorta(c.fecha)} · ${c.paciente_nombre}${expediente} · ${c.medico_nombre}`
        );
      }
    }

    // --- Numeración de páginas ---
    const rango = doc.bufferedPageRange();
    for (let i = rango.start; i < rango.start + rango.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(8)
        .fillColor(PDF_COLOR_MUTED)
        .text(`Página ${i - rango.start + 1} de ${rango.count}`, 50, 740, { width: 500, align: "center" });
    }

    doc.end();
  });
}
