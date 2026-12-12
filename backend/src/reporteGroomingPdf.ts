import PDFDocument from "pdfkit";
import { fechaCortaEnZona } from "./fecha";
import { MarcaDeClinica, pieDeExportacion } from "./marca/marcaClinica";
import { dibujarEncabezado } from "./pdf/marcaPdf";
import { DatosReporteGrooming } from "./reporteGroomingDatos";

// ---------------------------------------------------------------------
// EL PDF DEL REPORTE DE GROOMING
// ---------------------------------------------------------------------
//
// EL LOGO NO SE DIBUJA ACÁ: lo pone `dibujarEncabezado`, que es el
// encabezado compartido de los PDF y el que lee la marca de la clínica
// (nombre, logo y color). Es la razón de que este archivo nazca con
// logo el primer día: el pedido del 10 de diciembre incluye «el logo de
// la clínica y el mismo encabezado que los otros PDF», y la única forma
// de garantizar «el mismo» es no tener un encabezado propio.
//
// LAS FECHAS NO PASAN POR `new Date`. Llegan como `2026-12-08` —día, no
// instante— y convertirlas a Date las haría viajar por UTC para volver
// a salir, con un día de diferencia para todo lo cerrado después de las
// 18:00 de Costa Rica. Es la familia D-018.
// ---------------------------------------------------------------------

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];

function formatearFechaCorta(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  if (!m) return fecha;
  return `${Number(m[3])} ${MESES_CORTOS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Colones con separador de miles, sin decimales: es dinero de caja. */
function colones(monto: string): string {
  const n = Math.round(Number(monto));
  if (!Number.isFinite(n)) return "—";
  return `₡${n.toLocaleString("es-CR")}`;
}

const PAGO_LEGIBLE: Record<string, string> = {
  cobrada: "Cobrado",
  abierta: "Pendiente de cobro",
};

export interface DatosPdfGrooming extends DatosReporteGrooming {
  clinica:
    | {
        nombre: string;
        nombre_fiscal: string | null;
        numero_identificacion: string | null;
        tipo_identificacion_etiqueta: string | null;
      }
    | undefined;
  rango: { desde: string; hasta: string };
  generadoPor: string;
  generadoEn: Date;
  zonaHoraria?: string | null;
}

export function generarPdfReporteGrooming(
  datos: DatosPdfGrooming,
  marca: MarcaDeClinica,
  usuario?: string
): Promise<Buffer> {
  const PRIMARIO = marca.primario;
  const TENUE = marca.tenue;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 40 });
    const trozos: Buffer[] = [];
    doc.on("data", (d: Buffer) => trozos.push(d));
    doc.on("end", () => resolve(Buffer.concat(trozos)));
    doc.on("error", reject);

    dibujarEncabezado(doc, marca, "Reporte de Grooming", pieDeExportacion(usuario));

    doc
      .fillColor(TENUE)
      .fontSize(9)
      .text(
        `Del ${formatearFechaCorta(datos.rango.desde)} al ${formatearFechaCorta(datos.rango.hasta)}` +
          ` · generado por ${datos.generadoPor}` +
          ` · ${fechaCortaEnZona(datos.generadoEn, datos.zonaHoraria)}`
      );
    doc.moveDown(0.8);

    // --- Los totales, arriba: es lo que se mira primero ---
    doc.fillColor(PRIMARIO).fontSize(11).text("Totales del período");
    doc.fillColor("#000000").fontSize(10);
    // SERVICIOS VENDIDOS, NO LINEAS: una linea de cantidad 2 son dos
    // servicios. Las lineas se informan al lado para que la diferencia
    // se vea en vez de sorprender a quien compare.
    doc.text(
      `Servicios de grooming: ${datos.total}` +
        (datos.lineas !== datos.total ? `   (en ${datos.lineas} lineas de venta)` : "")
    );
    doc.text(`Subtotal (sin IVA): ${colones(datos.montoTotal)}`);
    doc.text(`IVA: ${colones(datos.ivaTotal)}`);
    doc.text(`Total: ${colones(datos.totalConIva)}`);
    doc.text(`Promedio por servicio: ${colones(datos.promedioPorServicio)}`);
    doc.text(`Ticket promedio (por cuenta): ${colones(datos.ticketPromedio)}`);
    for (const e of datos.porEstadoPago) {
      doc.fillColor(TENUE).text(`   ${PAGO_LEGIBLE[e.estado] ?? e.estado}: ${e.cantidad} · ${colones(e.monto)}`);
    }
    doc.moveDown(0.6);

    // EL CORTE DE UNAS, INCLUIDO PERO APARTE. Va en el reporte porque
    // se cobra y es grooming; se muestra separado porque mezclar un
    // grooming completo con un corte de unas da un promedio que no es
    // el de ninguno de los dos.
    if (datos.porTipo.length > 0) {
      doc.fillColor(PRIMARIO).fontSize(11).text("Grooming completo y corte de unas");
      doc.fillColor("#000000").fontSize(10);
      for (const t of datos.porTipo) {
        const etiqueta = t.tipo === "unas" ? "Corte de unas" : "Grooming completo";
        doc.text(`${etiqueta}: ${t.cantidad} · ${colones(t.monto)} + IVA ${colones(t.iva)}`);
      }
      doc
        .fillColor(TENUE)
        .fontSize(9)
        .text("El corte de unas esta incluido en los totales de arriba.");
      doc.fillColor("#000000").fontSize(10);
      doc.moveDown(0.6);
    }

    // LOS DIAS SIN VENTAS, que es lo unico que puede explicar una
    // diferencia con el sistema anterior sin que sea un defecto.
    if (datos.diasSinVentas.length > 0) {
      doc.fillColor(PRIMARIO).fontSize(11).text("Dias del periodo sin ventas registradas");
      doc.fillColor("#000000").fontSize(9);
      doc.text(datos.diasSinVentas.join("  "));
      doc
        .fillColor(TENUE)
        .text(
          "Pueden ser dias cerrados o dias que todavia no se importaron. Lo ultimo registrado es " +
            `${datos.ultimoDiaConVentas ?? "nada"}.`
        );
      doc.fillColor("#000000").fontSize(10);
      doc.moveDown(0.6);
    }

    if (datos.porServicio.length > 0) {
      doc.fillColor(PRIMARIO).fontSize(11).text("Desglose por servicio");
      doc.fontSize(9);
      for (const s of datos.porServicio) {
        doc.fillColor("#000000").text(`${s.servicio}`, { continued: true });
        doc.fillColor(TENUE).text(`   ${s.cantidad} × · ${colones(s.monto)} + IVA ${colones(s.iva)}`);
      }
      doc.moveDown(0.6);
    }

    if (datos.porQuienLoHizo.length > 0) {
      doc.fillColor(PRIMARIO).fontSize(11).text("Por quién lo hizo");
      doc.fontSize(9);
      for (const q of datos.porQuienLoHizo) {
        doc.fillColor("#000000").text(`${q.nombre}`, { continued: true });
        doc.fillColor(TENUE).text(`   ${q.cantidad} × · ${colones(q.monto)}`);
      }
      doc.moveDown(0.6);
    }

    // --- El detalle ---
    doc.fillColor(PRIMARIO).fontSize(11).text("Detalle");
    doc.moveDown(0.3);

    // LAS COLUMNAS, CON SU ANCHO FIJO. Una tabla de pdfkit sin anchos se
    // desborda en cuanto un nombre de servicio es largo, y los de
    // Medicavet lo son («GROOMING COMPLETO PERRO GRANDE PELO LARGO»).
    const COLUMNAS: Array<{ titulo: string; ancho: number; valor: (f: DatosReporteGrooming["filas"][number]) => string }> = [
      { titulo: "Fecha", ancho: 58, valor: (f) => formatearFechaCorta(f.fecha) },
      { titulo: "Paciente", ancho: 82, valor: (f) => f.pacienteNombre ?? "—" },
      { titulo: "Especie / raza", ancho: 92, valor: (f) => [f.especie, f.raza].filter(Boolean).join(" · ") || "—" },
      { titulo: "Propietario", ancho: 102, valor: (f) => f.propietarioNombre ?? "—" },
      { titulo: "Servicio", ancho: 128, valor: (f) => f.servicio },
      { titulo: "Quién", ancho: 64, valor: (f) => f.realizadoPorNombre ?? "—" },
      { titulo: "Monto", ancho: 58, valor: (f) => colones(f.monto) },
    ];

    const izquierda = doc.page.margins.left;
    const dibujarFila = (valores: string[], negrita: boolean): void => {
      const y = doc.y;
      let x = izquierda;
      doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(8);
      let alto = 0;
      for (let i = 0; i < COLUMNAS.length; i += 1) {
        const ancho = COLUMNAS[i].ancho;
        doc.text(valores[i], x, y, { width: ancho - 4, ellipsis: true });
        alto = Math.max(alto, doc.y - y);
        x += ancho;
      }
      doc.y = y + Math.max(alto, 11);
    };

    doc.fillColor(PRIMARIO);
    dibujarFila(COLUMNAS.map((c) => c.titulo), true);
    doc.fillColor("#000000");

    if (datos.filas.length === 0) {
      doc.font("Helvetica").fontSize(9).fillColor(TENUE);
      doc.text("No hubo servicios de grooming en este período.");
    }

    for (const f of datos.filas) {
      // EL SALTO DE PÁGINA SE CONTROLA ACÁ y no se deja al flujo: una
      // fila partida entre dos páginas hace ilegible la que sigue.
      if (doc.y > doc.page.height - doc.page.margins.bottom - 24) {
        doc.addPage();
        doc.fillColor(PRIMARIO);
        dibujarFila(COLUMNAS.map((c) => c.titulo), true);
        doc.fillColor("#000000");
      }
      dibujarFila(COLUMNAS.map((c) => c.valor(f)), false);
    }

    // LO QUE SE RECONOCIÓ POR EL NOMBRE SE DICE EN EL PAPEL TAMBIÉN. Si
    // solo lo dijera la pantalla, el PDF que se archiva o se manda al
    // contador afirmaría una clasificación que nadie revisó.
    if (datos.reconocidasPorNombre > 0) {
      doc.moveDown(0.8);
      doc.font("Helvetica").fontSize(8).fillColor(TENUE);
      doc.text(
        `${datos.reconocidasPorNombre} de ${datos.lineas} líneas se reconocieron por el nombre del ` +
          `servicio, porque su línea de negocio no está marcada como grooming en el catálogo.`
      );
    }

    doc.end();
  });
}
