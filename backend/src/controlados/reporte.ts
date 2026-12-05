import { PoolClient } from "pg";
import { aExcel, aPdf, ColumnaExportable, TablaExportable } from "../exportacion/tabla";
import { marcaDeLaClinica } from "../marca/marcaClinica";
import { verLibro } from "./libro";

// ---------------------------------------------------------------------
// EL REPORTE DEL LIBRO PARA LA AUTORIDAD (§10 del prompt 19)
//
// NO HAY UN EXPORTADOR NUEVO ACÁ. `exportacion/tabla.ts` ya escribe
// Excel y PDF de cualquier tabla con el formato de fecha, el pie con
// autor y hora en la zona de la clínica, y la marca. Lo que este módulo
// hace es ARMAR la tabla: qué columnas, en qué orden y con qué
// encabezado, según la plantilla del país.
//
// LA PLANTILLA MANDA, Y SI NO ESTÁ VALIDADA EL DOCUMENTO LO DICE. Un
// reporte que se imprime como «el formato oficial» sin que nadie lo haya
// comparado con la norma es el peor resultado posible: la clínica lo
// presenta creyendo que cumple.
// ---------------------------------------------------------------------

export interface PlantillaDeReporte {
  id: string;
  nombre: string;
  encabezado: string | null;
  columnas: ColumnaExportable[];
  validada: boolean;
  propia: boolean;
  notas: string | null;
}

/**
 * La plantilla que usa esta clínica: la suya si la tiene, y si no la de
 * su país.
 */
export async function plantillaDelReporte(
  db: PoolClient,
  tenantId: string
): Promise<PlantillaDeReporte | null> {
  const r = await db.query<{
    id: string;
    nombre: string;
    encabezado: string | null;
    columnas: ColumnaExportable[];
    validada: boolean;
    propia: boolean;
    notas: string | null;
  }>(
    `SELECT id, nombre, encabezado, columnas, validada,
            (tenant_id IS NOT NULL) AS propia, notas
       FROM ctl_plantillas_reporte
      WHERE pais_codigo = (SELECT COALESCE(pais_codigo, 'CR') FROM tenants WHERE id = $1)
        AND (tenant_id IS NULL OR tenant_id = $1)
      /* La propia de la clínica gana sobre la de plataforma. */
      ORDER BY (tenant_id IS NOT NULL) DESC
      LIMIT 1`,
    [tenantId]
  );
  return r.rows[0] ?? null;
}

const COLUMNAS_SI_NO_HAY_PLANTILLA: ColumnaExportable[] = [
  { clave: "fecha", titulo: "Fecha", tipo: "fecha" },
  { clave: "producto", titulo: "Producto" },
  { clave: "lote", titulo: "Lote" },
  { clave: "tipo", titulo: "Movimiento" },
  { clave: "cantidad", titulo: "Cantidad", tipo: "numero" },
  { clave: "unidad", titulo: "Unidad" },
  { clave: "saldo", titulo: "Saldo", tipo: "numero" },
  { clave: "responsable", titulo: "Responsable" },
  { clave: "testigo", titulo: "Testigo" },
];

const NOMBRE_DEL_TIPO: Record<string, string> = {
  entrada: "Entrada",
  administracion: "Administración",
  dispensa: "Dispensa",
  desecho: "Desecho",
  ajuste: "Ajuste",
  arqueo: "Arqueo",
};

/** La tabla del libro, lista para exportar con la plantilla del país. */
export async function tablaDelLibro(
  db: PoolClient,
  tenantId: string,
  filtros: { desde?: string; hasta?: string; productoId?: string }
): Promise<{ tabla: TablaExportable; plantilla: PlantillaDeReporte | null }> {
  const plantilla = await plantillaDelReporte(db, tenantId);
  const asientos = await verLibro(db, tenantId, { ...filtros, limite: 2000 });

  const filas = asientos.map((a) => ({
    // `fecha` y no `creadoEn`: la columna de un reporte se llama como la
    // leería quien lo recibe.
    fecha: a.creadoEn,
    producto: a.producto,
    sustancia: a.sustancia,
    lote: a.lote,
    envase: a.envase,
    tipo: NOMBRE_DEL_TIPO[a.tipo] ?? a.tipo,
    cantidad: a.cantidad,
    unidad: a.unidad,
    saldo: a.saldo,
    responsable: a.responsable,
    testigo: a.testigo,
    paciente: a.paciente,
    documento: a.documento,
    formularioOficial: a.formularioOficial,
    motivo: a.motivo,
  }));

  const periodo =
    filtros.desde || filtros.hasta
      ? `Del ${filtros.desde ?? "inicio"} al ${filtros.hasta ?? "hoy"}`
      : "Todo el libro";

  const avisos: string[] = [];
  if (plantilla && !plantilla.validada) {
    avisos.push(
      "Formato SIN VALIDAR con la autoridad: las columnas salen de una plantilla que nadie comparó con la norma vigente."
    );
  }
  if (!plantilla) {
    avisos.push(
      "No hay plantilla de reporte para el país de la clínica: se usan las columnas del libro."
    );
  }
  if (asientos.length >= 2000) {
    avisos.push("Se alcanzó el tope de 2000 asientos: acote el período para ver el resto.");
  }

  return {
    plantilla,
    tabla: {
      titulo: plantilla?.nombre ?? "Libro de medicamentos controlados",
      subtitulo: plantilla?.encabezado ? `${periodo} · ${plantilla.encabezado}` : periodo,
      columnas: plantilla?.columnas?.length ? plantilla.columnas : COLUMNAS_SI_NO_HAY_PLANTILLA,
      filas,
      aviso: avisos.length ? avisos.join(" ") : undefined,
    },
  };
}

export async function libroPdf(
  db: PoolClient,
  tenantId: string,
  filtros: {
    desde?: string;
    hasta?: string;
    productoId?: string;
    usuario?: string;
    /** La zona de la clínica, para fechar el pie en SU reloj (D-010). */
    zonaHoraria?: string | null;
  }
): Promise<Buffer> {
  const { tabla } = await tablaDelLibro(db, tenantId, filtros);
  const marca = await marcaDeLaClinica(db, tenantId);
  return aPdf(tabla, { marca, usuario: filtros.usuario, zonaHoraria: filtros.zonaHoraria });
}

export async function libroExcel(
  db: PoolClient,
  tenantId: string,
  filtros: {
    desde?: string;
    hasta?: string;
    productoId?: string;
    usuario?: string;
    zonaHoraria?: string | null;
  }
): Promise<Buffer> {
  const { tabla } = await tablaDelLibro(db, tenantId, filtros);
  const marca = await marcaDeLaClinica(db, tenantId);
  return aExcel(tabla, { marca, usuario: filtros.usuario, zonaHoraria: filtros.zonaHoraria });
}
