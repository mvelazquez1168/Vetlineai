import { PoolClient } from "pg";
import { unzipSync, strFromU8 } from "fflate";
import { aExcel, TablaExportable } from "../exportacion/tabla";
import { anotarConteo } from "./conteos";

// ---------------------------------------------------------------------
// LA PLANILLA DEL CONTEO FÍSICO (punto 24, §2)
//
// Se descarga con los productos y los lotes del conteo abierto, se
// llena en papel o en la computadora, y se vuelve a cargar.
//
// POR QUÉ ESTO EXISTE, aunque la pantalla ya permita anotar línea por
// línea: una toma inicial de Medicavet son cientos de lotes. Contar con
// una planilla en la mano y después transcribir una sola vez es el
// trabajo real de una clínica; anotar en la pantalla lote por lote con
// el teléfono en la bodega no lo es.
//
// EL IDENTIFICADOR DE LA FILA ES EL ID DE LA LÍNEA, y va en la primera
// columna. No el código del producto: un producto con tres lotes son
// tres líneas distintas, y el código no las distingue. Si alguien borra
// esa columna, la carga lo dice en vez de adivinar.
//
// SE REUSA `exportacion/tabla.ts` para escribir el .xlsx —el mismo que
// usan el kardex y los reportes de caja— y se lee con `fflate`, que ya
// está en el proyecto. Ninguna dependencia nueva.
// ---------------------------------------------------------------------

export interface FilaDePlanilla {
  lineaId: string;
  codigo: string;
  producto: string;
  lote: string | null;
  vencimiento: string | null;
  unidad: string;
  /** Lo que el sistema cree que hay. Va en la planilla para contrastar. */
  sistema: number;
  contado: number | null;
}

/** Las filas del conteo, en el orden en que se recorre una bodega. */
export async function filasDelConteo(
  db: PoolClient,
  tenantId: string,
  conteoId: string,
  /**
   * LOS MISMOS FILTROS DE LA PANTALLA, y por el mismo motivo: quien
   * eligio «solo farmacia, lo que falta» y descarga la planilla espera
   * esa planilla, no las 1 409 filas. Que la descarga ignore los filtros
   * es lo que obliga a filtrar despues en Excel, a mano.
   */
  filtros: {
    q?: string;
    lineaNegocio?: string;
    categoria?: string;
    estado?: string;
    personaId?: string | null;
  } = {}
): Promise<FilaDePlanilla[]> {
  const condiciones: string[] = ["li.conteo_id = $1", "c.tenant_id = $2"];
  const valores: unknown[] = [conteoId, tenantId];
  const q = (filtros.q ?? "").trim();
  if (q !== "") {
    valores.push(`%${q}%`);
    const i = valores.length;
    condiciones.push(
      `(p.nombre ILIKE $${i} OR p.codigo ILIKE $${i}
        OR EXISTS (SELECT 1 FROM inv_presentaciones pb
                    WHERE pb.producto_id = p.id
                      AND (pb.codigo_barras ILIKE $${i} OR pb.codigo_interno ILIKE $${i})))`
    );
  }
  if (filtros.lineaNegocio) {
    valores.push(filtros.lineaNegocio);
    condiciones.push(`p.linea_negocio = $${valores.length}`);
  }
  if (filtros.categoria) {
    valores.push(filtros.categoria);
    condiciones.push(`btrim(COALESCE(p.categoria, '')) = $${valores.length}`);
  }
  if (filtros.estado === "sin_contar") {
    condiciones.push("li.cantidad_contada_base IS NULL");
  } else if (filtros.estado === "con_diferencia") {
    condiciones.push(
      "li.cantidad_contada_base IS NOT NULL AND li.cantidad_contada_base <> li.cantidad_sistema"
    );
  } else if (filtros.estado === "mios") {
    valores.push(filtros.personaId ?? null);
    condiciones.push(`li.contado_por = $${valores.length}`);
  }
  const r = await db.query<{
    id: string;
    codigo: string;
    producto: string;
    lote: string | null;
    vencimiento: string | null;
    unidad: string;
    cantidad_sistema: string;
    cantidad_contada_base: string | null;
  }>(
    `SELECT li.id, p.codigo, p.nombre AS producto, lo.numero AS lote,
            lo.vencimiento_efectivo::text AS vencimiento,
            p.unidad_base AS unidad,
            li.cantidad_sistema::text, li.cantidad_contada_base::text
       FROM inv_conteo_lineas li
       JOIN inv_conteos c ON c.id = li.conteo_id
       JOIN inv_productos p ON p.id = li.producto_id
       LEFT JOIN inv_lotes lo ON lo.id = li.lote_id
      WHERE ${condiciones.join(" AND ")}
      ORDER BY p.nombre, lo.vencimiento_efectivo NULLS LAST, lo.numero`,
    valores
  );
  return r.rows.map((f) => ({
    lineaId: f.id,
    codigo: f.codigo,
    producto: f.producto,
    lote: f.lote,
    vencimiento: f.vencimiento,
    unidad: f.unidad,
    sistema: Number(f.cantidad_sistema),
    contado: f.cantidad_contada_base === null ? null : Number(f.cantidad_contada_base),
  }));
}

export const COLUMNAS_DE_LA_PLANILLA = [
  { clave: "lineaId", titulo: "ID de la línea" },
  { clave: "codigo", titulo: "Código" },
  { clave: "producto", titulo: "Producto" },
  { clave: "lote", titulo: "Lote" },
  { clave: "vencimiento", titulo: "Vence", tipo: "fecha" as const },
  { clave: "unidad", titulo: "Unidad" },
  { clave: "sistema", titulo: "Según el sistema", tipo: "numero" as const },
  { clave: "contado", titulo: "CONTADO", tipo: "numero" as const },
];

/** La planilla en Excel, lista para imprimir o llenar. */
export async function planillaDeConteo(
  db: PoolClient,
  tenantId: string,
  conteoId: string,
  opciones: {
    usuario?: string;
    zonaHoraria?: string | null;
    marca?: never;
    filtros?: {
      q?: string;
      lineaNegocio?: string;
      categoria?: string;
      estado?: string;
      personaId?: string | null;
    };
  } = {}
): Promise<Buffer> {
  const cab = await db.query<{ tipo: string; bodega: string; motivo: string | null }>(
    `SELECT c.tipo, b.nombre AS bodega, c.motivo
       FROM inv_conteos c JOIN inv_bodegas b ON b.id = c.bodega_id
      WHERE c.id = $1 AND c.tenant_id = $2`,
    [conteoId, tenantId]
  );
  if (!cab.rows[0]) throw new Error("No existe ese conteo.");

  const filas = await filasDelConteo(db, tenantId, conteoId, opciones.filtros ?? {});
  const tabla: TablaExportable = {
    titulo:
      cab.rows[0].tipo === "inicial"
        ? `Toma inicial · ${cab.rows[0].bodega}`
        : `Conteo físico · ${cab.rows[0].bodega}`,
    subtitulo:
      (cab.rows[0].motivo ? `${cab.rows[0].motivo} · ` : "") +
      // SI SALIO FILTRADA, LA PLANILLA LO DICE. Una planilla de 90 filas
      // que no avisa que es un recorte se confunde con el conteo entero, y
      // alguien la carga creyendo que termino de contar.
      (describirFiltros(opciones.filtros) ? `${describirFiltros(opciones.filtros)} · ` : "") +
      "Escriba lo contado en la última columna y vuelva a cargar el archivo. " +
      "NO cambie la columna «ID de la línea»: es la que dice a qué lote corresponde cada fila.",
    columnas: COLUMNAS_DE_LA_PLANILLA,
    filas: filas as unknown as Array<Record<string, unknown>>,
  };
  return aExcel(tabla, { usuario: opciones.usuario, zonaHoraria: opciones.zonaHoraria });
}

export interface ResultadoDeLaCarga {
  anotadas: number;
  /** Filas que no se pudieron leer, con el motivo. Nada se adivina. */
  rechazadas: Array<{ fila: number; motivo: string; valor?: string }>;
  /** Filas sin nada escrito en «CONTADO»: no son un error. */
  vacias: number;
}

/**
 * Lee la planilla llena y anota lo contado.
 *
 * NO ADIVINA NADA: una fila cuyo id no existe, cuyo id no es de este
 * conteo o cuyo «contado» no es un número se rechaza **con su motivo y
 * su número de fila**, y las demás se anotan. Media planilla bien
 * cargada es mejor que una carga que falla entera, y un número inventado
 * es peor que las dos cosas.
 */
export async function cargarPlanillaDeConteo(
  db: PoolClient,
  tenantId: string,
  conteoId: string,
  archivo: Buffer,
  /**
   * QUIÉN CONTÓ, TAMBIÉN POR ACÁ.
   *
   * Cargar la planilla llena ES contar: deja las mismas cantidades que
   * teclear en la pantalla. Hasta el 2026-12-21 esta función llamaba a
   * `anotarConteo` sin persona, así que las líneas quedaban con
   * `contado_por` en NULL y la regla «quien contó no cierra» se podía
   * saltar entera descargando la planilla, llenándola y subiéndola.
   */
  quienCuenta?: { personaId?: string }
): Promise<ResultadoDeLaCarga> {
  const filas = leerFilasDeExcel(archivo);
  if (filas.length === 0) {
    throw new Error(
      "No pude leer ninguna fila del archivo. Tiene que ser el .xlsx que descargó esta pantalla."
    );
  }

  const validas = new Set(
    (await filasDelConteo(db, tenantId, conteoId)).map((f) => f.lineaId)
  );

  const resultado: ResultadoDeLaCarga = { anotadas: 0, rechazadas: [], vacias: 0 };

  // La primera fila es la cabecera. Se busca por título y no por
  // posición: si alguien agrega una columna a la izquierda, la carga
  // sigue funcionando.
  const cabecera = filas[0].map((c) => (c ?? "").trim().toLowerCase());
  const colId = cabecera.findIndex((c) => c.includes("id de la l"));
  const colContado = cabecera.findIndex((c) => c === "contado");
  if (colId < 0 || colContado < 0) {
    throw new Error(
      "El archivo no tiene las columnas «ID de la línea» y «CONTADO». Descargue la planilla de nuevo y llene esa última columna."
    );
  }

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const numeroDeFila = i + 1;
    const id = (fila[colId] ?? "").trim();
    const contado = (fila[colContado] ?? "").trim();

    if (!id && !contado) continue; // una fila en blanco al final no es nada
    if (!id) {
      resultado.rechazadas.push({ fila: numeroDeFila, motivo: "sin ID de línea" });
      continue;
    }
    if (!validas.has(id)) {
      resultado.rechazadas.push({
        fila: numeroDeFila,
        motivo: "el ID no es de este conteo",
        valor: id.slice(0, 12),
      });
      continue;
    }
    if (!contado) {
      resultado.vacias++;
      continue;
    }
    const n = Number(contado.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) {
      resultado.rechazadas.push({
        fila: numeroDeFila,
        motivo: "lo contado no es un número válido",
        valor: contado.slice(0, 20),
      });
      continue;
    }
    // Sin `presentacionId`: la planilla se cuenta en la unidad base, que
    // es la que imprime. Si alguien cuenta en cajas, lo anota en la
    // pantalla, donde elige la presentación.
    await anotarConteo(db, conteoId, id, {
      cantidad: n,
      personaId: quienCuenta?.personaId,
    });
    resultado.anotadas++;
  }

  return resultado;
}

/**
 * Las celdas de la primera hoja de un .xlsx, como texto.
 *
 * Se lee con `fflate` y expresiones regulares, igual que el lector de
 * planillas de la conciliación: un .xlsx es un zip con XML adentro y
 * traer una biblioteca para esto sería una dependencia nueva a cambio de
 * cuarenta líneas.
 *
 * SE RESPETA LA LETRA DE LA COLUMNA: una celda vacía no se escribe en el
 * XML, así que indexar por posición corre las columnas. Es el mismo
 * defecto que se encontró leyendo el `Clientes.xlsx` de Digital Vet.
 */
function leerFilasDeExcel(archivo: Buffer): string[][] {
  const zip = unzipSync(new Uint8Array(archivo));
  const compartidos: string[] = [];
  const ss = zip["xl/sharedStrings.xml"];
  if (ss) {
    for (const si of strFromU8(ss).match(/<si>[\s\S]*?<\/si>/g) ?? []) {
      compartidos.push([...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
    }
  }
  const nombre = Object.keys(zip).find((n) => n.startsWith("xl/worksheets/sheet"));
  if (!nombre) return [];
  const hoja = strFromU8(zip[nombre]);

  const filas: string[][] = [];
  for (const row of hoja.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const porLetra: Record<string, string> = {};
    for (const c of row.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const [, letra, attr, cont] = c;
      const v = cont.match(/<v>([\s\S]*?)<\/v>/);
      if (v && attr.includes('t="s"')) {
        porLetra[letra] = compartidos[Number(v[1])] ?? "";
      } else if (v) {
        porLetra[letra] = v[1];
      } else {
        porLetra[letra] = cont.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
      }
    }
    const letras = Object.keys(porLetra);
    if (letras.length === 0) {
      filas.push([]);
      continue;
    }
    const ultima = letras.reduce((a, b) => (indiceDeColumna(b) > indiceDeColumna(a) ? b : a));
    const fila: string[] = [];
    for (let i = 0; i <= indiceDeColumna(ultima); i++) {
      fila.push(porLetra[letraDeColumna(i)] ?? "");
    }
    filas.push(fila);
  }
  // Las filas de la cabecera de `aExcel` (título y subtítulo) vienen
  // antes de la tabla: la cabecera de verdad es la primera fila que
  // tiene la columna del ID.
  const primera = filas.findIndex((f) =>
    f.some((c) => (c ?? "").trim().toLowerCase().includes("id de la l"))
  );
  return primera <= 0 ? filas : filas.slice(primera);
}

function indiceDeColumna(letra: string): number {
  let n = 0;
  for (const c of letra) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function letraDeColumna(indice: number): string {
  let n = indice + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Los filtros, en una frase, para el encabezado de la planilla. */
function describirFiltros(f?: {
  q?: string;
  lineaNegocio?: string;
  categoria?: string;
  estado?: string;
}): string {
  if (!f) return "";
  const partes: string[] = [];
  if (f.q?.trim()) partes.push(`búsqueda «${f.q.trim()}»`);
  if (f.lineaNegocio) partes.push(`línea ${f.lineaNegocio.replace(/_/g, ' ')}`);
  if (f.categoria) partes.push(`categoría ${f.categoria}`);
  if (f.estado === "sin_contar") partes.push("solo lo que falta contar");
  if (f.estado === "con_diferencia") partes.push("solo lo que tiene diferencia");
  if (f.estado === "mios") partes.push("solo lo contado por esta persona");
  return partes.length ? `PLANILLA FILTRADA: ${partes.join(", ")}` : "";
}
