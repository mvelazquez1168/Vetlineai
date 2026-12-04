import crypto from "crypto";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { PoolClient } from "pg";
import { config } from "../config";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import { dibujarEncabezado, dibujarPie, marcaDeLaClinica } from "../pdf/marcaPdf";
import { puedeEnviar } from "../crm/consentimientos";
import { emitirNotificacion } from "../notificaciones";

// ---------------------------------------------------------------------
// EL CERTIFICADO DE VACUNAS — lo pedía el prompt 07 y no existía.
//
// Lo informé el 2026-11-27 corrigiendo el registro histórico: el código
// decía «la pestaña y el certificado muestran la marca de histórico» y
// el certificado no estaba construido.
//
// PARA QUÉ SIRVE DE VERDAD: lo piden para viajar, para una guardería,
// para un hotel de mascotas y para un criadero. Es un papel que alguien
// más va a leer, y por eso tiene dos cosas que un PDF cualquiera no
// necesita:
//
//   1. LA MARCA «HISTÓRICO» en las dosis que la clínica NO aplicó. Un
//      certificado que presenta como propia una vacuna que el cliente
//      dijo que le pusieron en otro lado es un documento falso. Esa es
//      la razón por la que la marca existe.
//   2. UN QR QUE SE PUEDE VERIFICAR. Sin él, el papel vale lo que vale
//      un PDF: cualquiera lo edita. El QR lleva a una página pública que
//      dice si esta clínica lo emitió, cuándo, y muestra EXACTAMENTE lo
//      que se imprimió.
//
// LA PÁGINA PÚBLICA NO EXPONE NADA MÁS QUE EL CERTIFICADO. Eso se
// consigue guardando el `contenido` emitido y mostrando ESO, en vez de
// volver a consultar el expediente: una consulta nueva traería datos que
// cambiaron después, y es la puerta por la que se filtra más de lo que
// el papel decía.
//
// EL TOKEN DEL QR SE GUARDA HASHEADO. Quien lea la base no puede
// fabricar enlaces válidos. Mismo criterio que la firma a distancia.
// ---------------------------------------------------------------------

export interface CertificadoEmitido {
  id: string;
  buffer: Buffer;
  nombreArchivo: string;
  /** La URL del QR. Se le puede mandar al cliente. */
  urlVerificacion: string;
}

interface DosisDelCertificado {
  fecha: string;
  tipo: string;
  producto: string;
  lote: string | null;
  proxima: string | null;
  aplicadaPor: string | null;
  historico: boolean;
}

interface ContenidoCertificado {
  clinica: { nombre: string; direccion: string | null; telefono: string | null };
  paciente: {
    nombre: string;
    especie: string | null;
    raza: string | null;
    sexo: string | null;
    fechaNacimiento: string | null;
    microchip: string | null;
    expediente: number | null;
  };
  propietario: { nombre: string; identificacion: string | null };
  medico: { nombre: string; colegiatura: string | null };
  dosis: DosisDelCertificado[];
  emitidoEn: string;
}

function sanitizar(nombre: string): string {
  return nombre.replace(/[\\/:*?"<>|]/g, "").trim() || "certificado";
}

/**
 * La huella del certificado: SHA-256 del contenido exacto.
 *
 * Los separadores son `\u0000` por el mismo motivo que en los
 * consentimientos: con un separador que pueda aparecer en los datos, dos
 * certificados distintos podrían dar la misma huella.
 */
function huellaDe(contenido: ContenidoCertificado): string {
  const partes = [
    contenido.clinica.nombre,
    contenido.paciente.nombre,
    contenido.paciente.microchip ?? "",
    contenido.propietario.nombre,
    contenido.medico.nombre,
    contenido.emitidoEn,
    ...contenido.dosis.map((d) =>
      [d.fecha, d.tipo, d.producto, d.lote ?? "", d.proxima ?? "", d.historico ? "H" : "C"].join("\u0000")
    ),
  ];
  return crypto.createHash("sha256").update(partes.join("\u0000"), "utf8").digest("hex");
}

export async function emitirCertificadoVacunas(
  db: PoolClient,
  tenantId: string,
  pacienteId: string,
  personaId: string
): Promise<CertificadoEmitido> {
  const marca = await marcaDeLaClinica(db, tenantId);
  const zona = await zonaDeLaClinica(db, tenantId);

  const p = await db.query<{
    nombre: string;
    especie: string | null;
    raza: string | null;
    sexo: string | null;
    fecha_nacimiento: string | null;
    microchip: string | null;
    numero_expediente: number | null;
    propietario: string | null;
    identificacion: string | null;
    direccion: string | null;
    telefono: string | null;
  }>(
    `SELECT pa.nombre, pa.especie, COALESCE(r.nombre, pa.raza) AS raza, pa.sexo,
            pa.fecha_nacimiento::text, pa.microchip, pa.numero_expediente,
            pr.nombre AS propietario, pr.numero_identificacion AS identificacion,
            t.direccion, t.telefono
       FROM pacientes pa
       -- LEFT, no JOIN: propietario_id es nulable, y un paciente sin
       -- cliente asociado tiene igual derecho a su certificado. Con un
       -- JOIN interno la emisión fallaba con «ese paciente no existe»,
       -- que además es un mensaje falso.
       LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
       JOIN tenants t ON t.id = pa.tenant_id
       LEFT JOIN razas r ON r.id = pa.raza_id
      WHERE pa.id = $1 AND pa.tenant_id = $2`,
    [pacienteId, tenantId]
  );
  if (p.rows.length === 0) throw new Error("Ese paciente no existe en esta clínica.");
  const pac = p.rows[0];

  const medico = await db.query<{ nombre: string; colegiatura: string | null }>(
    `SELECT nombre, colegiatura FROM personas WHERE id = $1`,
    [personaId]
  );
  if (medico.rows.length === 0) throw new Error("No se encontró quién emite el certificado.");

  // LAS DOSIS, de `cuidados_preventivos`, que es la tabla que el job
  // diario mira para avisar: el certificado dice lo mismo que el
  // sistema. Se incluyen las desparasitaciones porque un hotel o una
  // guardería las piden junto con las vacunas.
  const dosis = await db.query<{
    fecha: string;
    tipo: string;
    producto: string | null;
    lote: string | null;
    proxima: string | null;
    aplicada_por: string | null;
    historico: boolean;
  }>(
    `SELECT cp.fecha_aplicacion::text AS fecha, cp.tipo,
            COALESCE(cp.vacuna, cp.producto_desparasitacion) AS producto,
            cp.lote, cp.fecha_proxima_recomendada::text AS proxima,
            per.nombre AS aplicada_por, cp.historico
       FROM cuidados_preventivos cp
       LEFT JOIN personas per ON per.id = cp.registrado_por
      WHERE cp.paciente_id = $1 AND cp.tenant_id = $2
      ORDER BY cp.fecha_aplicacion DESC, cp.creado_en DESC`,
    [pacienteId, tenantId]
  );
  if (dosis.rows.length === 0) {
    throw new Error(
      "Este paciente no tiene ninguna vacuna ni desparasitación registrada: no hay nada que certificar."
    );
  }

  const contenido: ContenidoCertificado = {
    clinica: { nombre: marca.nombre, direccion: pac.direccion, telefono: pac.telefono },
    paciente: {
      nombre: pac.nombre,
      especie: pac.especie,
      raza: pac.raza,
      sexo: pac.sexo,
      fechaNacimiento: pac.fecha_nacimiento,
      microchip: pac.microchip,
      expediente: pac.numero_expediente,
    },
    propietario: {
      nombre: pac.propietario ?? "Sin cliente asociado",
      identificacion: pac.identificacion,
    },
    medico: { nombre: medico.rows[0].nombre, colegiatura: medico.rows[0].colegiatura },
    dosis: dosis.rows.map((d) => ({
      fecha: d.fecha,
      tipo: d.tipo === "vacunacion" ? "Vacuna" : "Desparasitación",
      producto: d.producto ?? "—",
      lote: d.lote,
      proxima: d.proxima,
      aplicadaPor: d.aplicada_por,
      historico: d.historico,
    })),
    emitidoEn: fechaHoyEnZona(zona),
  };

  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const urlVerificacion = `${config.frontendUrl}/certificado/${token}`;

  const fila = await db.query<{ id: string }>(
    `INSERT INTO exp_certificados_vacunas
       (tenant_id, paciente_id, emitido_por, token_hash, huella, contenido)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [tenantId, pacienteId, personaId, tokenHash, huellaDe(contenido), JSON.stringify(contenido)]
  );

  const buffer = await dibujar(contenido, marca, urlVerificacion, huellaDe(contenido));

  return {
    id: fila.rows[0].id,
    buffer,
    nombreArchivo: `certificado-vacunas-${sanitizar(pac.nombre)}-${contenido.emitidoEn}.pdf`,
    urlVerificacion,
  };
}

async function dibujar(
  c: ContenidoCertificado,
  marca: Awaited<ReturnType<typeof marcaDeLaClinica>>,
  url: string,
  huella: string
): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 48 });
  const trozos: Buffer[] = [];
  doc.on("data", (t: Buffer) => trozos.push(t));
  const terminado = new Promise<void>((r) => doc.on("end", () => r()));

  dibujarEncabezado(
    doc,
    marca,
    "Certificado de vacunación y desparasitación",
    `${c.paciente.nombre}${c.paciente.expediente ? ` · expediente ${c.paciente.expediente}` : ""}`
  );

  if (c.clinica.direccion || c.clinica.telefono) {
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#5A6B82")
      .text([c.clinica.direccion, c.clinica.telefono].filter(Boolean).join(" · "));
    doc.moveDown(0.6);
  }

  // --- El paciente y su dueño -------------------------------------
  const linea = (etiqueta: string, valor: string | null) => {
    if (!valor) return;
    // EL RÓTULO VA EN EL COLOR DE LA CLÍNICA (revisión del 2026-11-30):
    // acá había un azul propio escrito a mano, que en una clínica con
    // paleta violeta salía azul igual.
    doc.font("Helvetica-Bold").fontSize(9).fillColor(marca.primario).text(`${etiqueta}: `, {
      continued: true,
    });
    doc.font("Helvetica").text(valor);
  };

  doc.moveDown(0.4);
  linea("Paciente", c.paciente.nombre);
  linea("Especie", c.paciente.especie);
  linea("Raza", c.paciente.raza);
  linea("Sexo", c.paciente.sexo);
  linea("Fecha de nacimiento", c.paciente.fechaNacimiento);
  linea("Microchip", c.paciente.microchip);
  linea("Propietario", c.propietario.nombre);
  linea("Identificación", c.propietario.identificacion);

  // --- Las dosis ---------------------------------------------------
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(marca.primario).text("Dosis aplicadas");
  doc.moveDown(0.3);

  const X = [48, 112, 196, 340, 410, 480];
  const cabecera = ["Fecha", "Tipo", "Producto", "Lote", "Próxima", "Aplicó"];
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#5A6B82");
  cabecera.forEach((t, i) => doc.text(t, X[i], doc.y, { width: (X[i + 1] ?? 564) - X[i] - 4 }));
  doc.moveDown(0.4);

  for (const d of c.dosis) {
    const y = doc.y;
    const valores = [
      d.fecha,
      d.tipo,
      d.producto,
      d.lote ?? "—",
      d.proxima ?? "—",
      d.aplicadaPor ?? "—",
    ];
    doc.font("Helvetica").fontSize(8).fillColor("#000000");
    valores.forEach((t, i) =>
      doc.text(t, X[i], y, { width: (X[i + 1] ?? 564) - X[i] - 4, lineBreak: false })
    );
    doc.y = y + 12;

    // LA MARCA, debajo de su línea y en color: un certificado que
    // presenta como propia una dosis que la clínica no aplicó es un
    // documento falso.
    if (d.historico) {
      doc
        .font("Helvetica-Oblique")
        .fontSize(7)
        .fillColor("#B45309")
        .text(
          "histórico — cargado de la cartilla del propietario; esta clínica no aplicó esta dosis",
          X[1],
          doc.y,
          { width: 450 }
        );
      doc.y += 2;
    }
    if (doc.y > 640) {
      doc.addPage();
      doc.y = 60;
    }
  }

  // --- La firma y el QR -------------------------------------------
  doc.moveDown(1.2);
  const yFirma = doc.y;
  doc.font("Helvetica").fontSize(9).fillColor("#000000");
  doc.text("______________________________", 48, yFirma);
  doc.text(c.medico.nombre, 48, yFirma + 14);
  if (c.medico.colegiatura) {
    doc.fontSize(8).fillColor("#5A6B82").text(`Colegiado ${c.medico.colegiatura}`, 48, yFirma + 26);
  }
  doc.fontSize(8).fillColor("#5A6B82").text(`Emitido el ${c.emitidoEn}`, 48, yFirma + 38);

  const qr = await QRCode.toBuffer(url, { margin: 0, width: 300 });
  doc.image(qr, 440, yFirma - 10, { fit: [96, 96] });
  doc
    .font("Helvetica")
    .fontSize(7)
    .fillColor("#5A6B82")
    .text("Verificar este certificado", 430, yFirma + 90, { width: 116, align: "center" });
  doc.text(`Huella ${huella.slice(0, 16)}…`, 430, yFirma + 100, { width: 116, align: "center" });

  dibujarPie(
    doc,
    marca,
    `${marca.nombre} · certificado emitido el ${c.emitidoEn} · verificable en ${url}`
  );

  doc.end();
  await terminado;
  return Buffer.concat(trozos);
}

/**
 * Se lo manda al cliente, si se le puede escribir.
 *
 * POR EL MECANISMO ÚNICO: `puedeEnviar()` decide y `emitirNotificacion`
 * despacha. No hay un camino propio para esto — es el contrato C4 de los
 * pilares de crecimiento, y un segundo mecanismo de envío es un segundo
 * lugar donde olvidarse de un consentimiento de contacto.
 */
export async function enviarCertificadoAlCliente(
  db: PoolClient,
  tenantId: string,
  datos: {
    certificadoId: string;
    pacienteId: string;
    pacienteNombre: string;
    urlVerificacion: string;
  }
): Promise<{ enviado: boolean; motivo?: string }> {
  const prop = await db.query<{ propietario_id: string | null }>(
    `SELECT propietario_id FROM pacientes WHERE id = $1`,
    [datos.pacienteId]
  );
  const propietarioId = prop.rows[0]?.propietario_id ?? null;
  if (!propietarioId) {
    return { enviado: false, motivo: "El paciente no tiene un cliente asociado." };
  }

  const veredicto = await puedeEnviar(db, {
    tenantId,
    propietarioId,
    pacienteId: datos.pacienteId,
    finalidad: "salud",
    tipo: "certificado_vacunas",
  });
  if (!veredicto.puede) {
    return { enviado: false, motivo: veredicto.explicacion ?? veredicto.motivo };
  }

  await emitirNotificacion(db, {
    tenantId,
    tipo: "certificado_vacunas",
    destinatarioTipo: "propietario",
    destinatarioId: propietarioId,
    pacienteId: datos.pacienteId,
    asunto: `Certificado de vacunación de ${datos.pacienteNombre}`,
    contenido:
      `Adjuntamos el certificado de vacunación y desparasitación de ${datos.pacienteNombre}. ` +
      `Quien lo reciba puede comprobar que lo emitimos nosotros escaneando el código del papel ` +
      `o entrando a ${datos.urlVerificacion}.`,
    datosCorreo: {
      nombrePaciente: datos.pacienteNombre,
      enlace: datos.urlVerificacion,
    },
  });

  await db.query(
    `UPDATE exp_certificados_vacunas SET enviado_en = now(), enviado_canal = 'correo' WHERE id = $1`,
    [datos.certificadoId]
  );

  return { enviado: true };
}

/**
 * Lo que la página pública muestra, a partir del token del QR.
 *
 * Devuelve EL CONTENIDO EMITIDO, no una consulta nueva al expediente:
 * los datos pueden haber cambiado después, y el certificado dice lo que
 * decía el día que se emitió. Además, una consulta nueva sería la puerta
 * por la que se filtra más de lo que el papel mostraba.
 */
export async function verificarCertificado(
  db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> },
  token: string
): Promise<{
  valido: boolean;
  emitidoEn?: string;
  contenido?: ContenidoCertificado;
  huella?: string;
} > {
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  // `revocado_en IS NULL` (migración 248): un enlace cortado deja de
  // mostrar el documento, y responde lo mismo que un token inventado.
  // Distinguir «existía y fue revocado» de «nunca existió» confirmaría
  // que ese animal es paciente de esta clínica, que es justo lo que no
  // tiene que poder averiguar quien prueba tokens.
  const r = await db.query(
    `SELECT emitido_en, huella, contenido FROM exp_certificados_vacunas
      WHERE token_hash = $1 AND revocado_en IS NULL`,
    [hash]
  );
  if (r.rows.length === 0) return { valido: false };
  const fila = r.rows[0];
  return {
    valido: true,
    emitidoEn: String(fila.emitido_en),
    huella: String(fila.huella),
    contenido: fila.contenido as ContenidoCertificado,
  };
}
