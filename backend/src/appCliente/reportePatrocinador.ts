import PDFDocument from "pdfkit";
import { PoolClient } from "pg";
import { MarcaDeClinica } from "../marca/marcaClinica";
import { dibujarEncabezado, dibujarPie } from "../pdf/marcaPdf";
import { Reto, inicioDelPeriodo, inicioDelSiguiente, resumenDelReto } from "./retos";

// ---------------------------------------------------------------------
// EL REPORTE PARA EL PATROCINADOR — prompt 17b, §6.
//
// Lo que un proveedor que aportó cuatro cajas de latas tiene derecho a
// recibir: cuánto se vieron sus publicaciones, cuántos las compartieron,
// cuántos premios se entregaron y cuántos clientes nuevos llegaron en
// el período.
//
// ---------------------------------------------------------------------
// SIN UN SOLO DATO PERSONAL
// ---------------------------------------------------------------------
//
// El prompt lo pide y es lo único defendible: el patrocinador es una
// empresa de alimento, no la clínica. No hay nombres, ni correos, ni
// mascotas, ni «nueve clientes tocaron». Hay cuentas.
//
// Y el número de clientes nuevos se presenta como lo que es —clientes
// nuevos DEL PERÍODO— y no como «clientes que trajo su patrocinio»: el
// visitante de un enlace es anónimo a propósito, así que atribuirle a
// una campaña la llegada de una persona concreta sería inventar.
// ---------------------------------------------------------------------

function dinero(n: number): string {
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}

export interface DatosDelPatrocinio {
  proveedor: string;
  producto: string;
  unidadesAportadas: number;
  unidadesUsadas: number;
  desde: string;
  hasta: string | null;
}

export async function datosDelPatrocinio(
  db: PoolClient,
  tenantId: string,
  patrocinioId: string
): Promise<DatosDelPatrocinio | null> {
  const r = await db.query<{
    proveedor: string;
    producto: string;
    unidades_aportadas: number;
    unidades_usadas: number;
    desde: string;
    hasta: string | null;
  }>(
    // QUIEN APORTA PUEDE SER UNA MARCA, no solo el proveedor que
    // factura (migracion 292). Con el JOIN interno que habia acá, pedir
    // el reporte de un patrocinio de marca devolvia CERO FILAS y la
    // pantalla decia «no existe ese patrocinio»: el patrocinio existia
    // perfectamente y el reporte era el que no sabia leerlo.
    `SELECT coalesce(pr.nombre, ma.nombre) AS proveedor, p.nombre AS producto,
            pa.unidades_aportadas, pa.unidades_usadas, pa.desde::text, pa.hasta::text
       FROM app_patrocinios pa
       LEFT JOIN inv_proveedores pr ON pr.id = pa.proveedor_id
       LEFT JOIN inv_marcas ma ON ma.id = pa.marca_id
       JOIN inv_productos p ON p.id = pa.producto_id
      WHERE pa.id = $1 AND pa.tenant_id = $2`,
    [patrocinioId, tenantId]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    proveedor: f.proveedor,
    producto: f.producto,
    unidadesAportadas: Number(f.unidades_aportadas),
    unidadesUsadas: Number(f.unidades_usadas),
    desde: f.desde,
    hasta: f.hasta,
  };
}

/** Vistas y clics de las publicaciones que cuentan en este reto. */
async function alcanceDeLasPublicaciones(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  periodoInicio: string
): Promise<{ vistas: number; clics: number; publicaciones: number }> {
  const r = await db.query<{ vistas: string; clics: string; publicaciones: string }>(
    `WITH suyas AS (
       SELECT b.id FROM app_banners b
        WHERE b.tenant_id = $1 AND b.compartible
          AND ($3 = 'todas' OR EXISTS (
            SELECT 1 FROM app_reto_publicaciones rp
             WHERE rp.reto_id = $2 AND rp.banner_id = b.id
          ))
     )
     SELECT count(DISTINCT e.propietario_id) FILTER (WHERE e.tipo = 'vista')::text AS vistas,
            count(DISTINCT e.propietario_id) FILTER (WHERE e.tipo = 'clic')::text  AS clics,
            (SELECT count(*) FROM suyas)::text AS publicaciones
       FROM app_banner_eventos e
      WHERE e.tenant_id = $1 AND e.banner_id IN (SELECT id FROM suyas)
        AND NOT e.es_prueba AND e.creado_en >= $4::date`,
    [tenantId, reto.id, reto.publicaciones, periodoInicio]
  );
  return {
    vistas: Number(r.rows[0]?.vistas ?? 0),
    clics: Number(r.rows[0]?.clics ?? 0),
    publicaciones: Number(r.rows[0]?.publicaciones ?? 0),
  };
}

export async function reporteDelPatrocinador(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  marca: MarcaDeClinica,
  hoy: string
): Promise<Buffer> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const resumen = await resumenDelReto(db, tenantId, reto, hoy);
  const alcance = await alcanceDeLasPublicaciones(db, tenantId, reto, periodoInicio);
  const patrocinio = reto.premioPatrocinioId
    ? await datosDelPatrocinio(db, tenantId, reto.premioPatrocinioId)
    : null;

  const doc = new PDFDocument({ size: "LETTER", margin: 48 });
  const trozos: Buffer[] = [];
  doc.on("data", (c: Buffer) => trozos.push(c));
  const listo = new Promise<Buffer>((resolver) => {
    doc.on("end", () => resolver(Buffer.concat(trozos)));
  });

  dibujarEncabezado(
    doc,
    marca,
    "Reporte de patrocinio",
    `${reto.nombre} · del ${periodoInicio} al ${inicioDelSiguiente(reto.periodo, hoy)}`
  );

  doc.moveDown(0.6);
  if (patrocinio) {
    doc
      .fillColor("#111827")
      .fontSize(12)
      .font("Helvetica-Bold")
      .text(patrocinio.proveedor)
      .font("Helvetica")
      .fontSize(10)
      .fillColor(marca.tenue)
      .text(
        `Aportó ${patrocinio.unidadesAportadas} unidad(es) de ${patrocinio.producto}. ` +
          `Entregadas: ${patrocinio.unidadesUsadas}. ` +
          `Quedan: ${patrocinio.unidadesAportadas - patrocinio.unidadesUsadas}.`
      );
    doc.moveDown(0.8);
  }

  const filas: Array<[string, string]> = [
    ["Publicaciones del programa", String(alcance.publicaciones)],
    ["Clientes que las vieron", String(alcance.vistas)],
    ["Clientes que las tocaron", String(alcance.clics)],
    ["Compartidos verificados", String(resumen.verificados)],
    ["Visitas a los enlaces compartidos", String(resumen.visitas)],
    ["Premios entregados", String(resumen.premiosEmitidos)],
    ["Premios canjeados", String(resumen.premiosCanjeados)],
    ["Clientes nuevos de la clínica en el período", String(resumen.clientesNuevos)],
  ];

  const izquierda = doc.page.margins.left;
  const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  for (const [etiqueta, valor] of filas) {
    const y = doc.y;
    doc
      .fillColor("#111827")
      .fontSize(10.5)
      .font("Helvetica")
      .text(etiqueta, izquierda, y, { width: ancho - 90 });
    doc
      .font("Helvetica-Bold")
      .text(valor, izquierda + ancho - 90, y, { width: 90, align: "right" });
    doc.moveDown(0.45);
  }

  doc.moveDown(0.8);
  doc
    .fillColor(marca.tenue)
    .fontSize(8.5)
    .font("Helvetica")
    .text(
      "Este reporte no contiene datos personales de ningún cliente. «Clientes nuevos» son " +
        "los que entraron a la clínica durante el período y tuvieron su primera cita o compra " +
        "dentro de los 30 días: quien abre un enlace compartido es anónimo, así que no se le " +
        "puede atribuir uno por uno a este patrocinio.",
      { width: ancho }
    );

  dibujarPie(doc, marca, `${marca.nombre} · generado el ${hoy}`);
  doc.end();
  return listo;
}

/** El mismo contenido, en datos, para la pantalla y el verificador. */
export async function datosDelReporte(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  hoy: string
): Promise<{
  periodoInicio: string;
  publicaciones: number;
  vistas: number;
  clics: number;
  verificados: number;
  visitas: number;
  premiosEmitidos: number;
  premiosCanjeados: number;
  clientesNuevos: number;
  patrocinio: DatosDelPatrocinio | null;
  costoEstimado: string;
}> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const resumen = await resumenDelReto(db, tenantId, reto, hoy);
  const alcance = await alcanceDeLasPublicaciones(db, tenantId, reto, periodoInicio);
  const patrocinio = reto.premioPatrocinioId
    ? await datosDelPatrocinio(db, tenantId, reto.premioPatrocinioId)
    : null;
  return {
    periodoInicio,
    ...alcance,
    verificados: resumen.verificados,
    visitas: resumen.visitas,
    premiosEmitidos: resumen.premiosEmitidos,
    premiosCanjeados: resumen.premiosCanjeados,
    clientesNuevos: resumen.clientesNuevos,
    patrocinio,
    // EL COSTO NO ES DE LA CLÍNICA CUANDO HAY PATROCINADOR, y decirlo en
    // colones exigiría el costo unitario del producto, que es un dato
    // del proveedor y no tiene por qué volver a él en un reporte suyo.
    costoEstimado: patrocinio
      ? `${patrocinio.unidadesUsadas} unidad(es) aportadas por el patrocinador`
      : dinero(0),
  };
}
