// EL CATÁLOGO DE DIGITAL VET: CABYS, IVA, PRECIOS Y UNIDAD FISCAL.
//
// Lo pidió Miguel el 15/12. El catálogo de Medicavet se cargó desde
// Digital Vet pero sin CABYS ni tarifa de IVA: le falta el CABYS a 194 de
// 196 servicios y a 600 de 1 409 productos, y los 197 servicios tienen
// `precio_por_revisar` porque su precio salió de promediar lo vendido.
// Eso frena la caja, la facturación de enero y la marcha blanca.
//
// ---------------------------------------------------------------------
// LAS DECISIONES QUE NO SE VEN EN EL CÓDIGO
// ---------------------------------------------------------------------
//
// **EL CRUCE ES POR EL Id DE DIGITAL VET, NO POR EL NOMBRE.** El 15/12
// crucé por nombre y reporté «80 faltantes» y «775 diferencias de
// precio»: las dos cifras estaban mal. El código del producto viaja de
// tres formas —con ceros a la izquierda, como `DV-<id>` y como código de
// barras— y el precio del archivo es sin IVA mientras el que yo comparaba
// lo tenía adentro. Normalizadas las dos cosas, eran 891 de 891
// coincidencias y 2 diferencias reales. Por eso el Id se guarda
// (`inv_productos.origen_id`, migración 309): para que el próximo cruce
// no dependa de normalizar nada.
//
// **NO SE PISA UN VALOR DISTINTO SIN QUE ALGUIEN LO APRUEBE.** Si el
// producto ya tiene CABYS, IVA o precio y el archivo trae otro, la
// corrida en seco lo lista y la carga real NO lo cambia, salvo
// `--pisar`. Un CABYS cargado a mano por la clínica puede ser más
// correcto que el de Digital Vet.
//
// **EL CABYS SE VALIDA CONTRA EL CATÁLOGO DE HACIENDA**, que ya está en
// la base (`fact_cat_cabys`). Trece dígitos no alcanzan: un código bien
// formado que no existe hace que Hacienda rechace el comprobante igual.
import type { PoolClient } from "pg";
import { leerPlanilla } from "./lectores";

export type QueSeCarga = "productos" | "servicios";

export interface CambioDeCatalogo {
  entidad: "producto" | "presentacion" | "servicio";
  entidadId: string | null;
  nombre: string;
  campo: string;
  antes: string | null;
  despues: string | null;
  accion: "actualizado" | "creado";
  /** `true` cuando había un valor distinto y NO se pisa. */
  enConflicto?: boolean;
}

export interface ResumenCarga {
  leidos: number;
  cruzados: number;
  sinCruzar: Array<{ id: string; nombre: string }>;
  creados: number;
  cambios: CambioDeCatalogo[];
  conflictos: CambioDeCatalogo[];
  cabysInvalidos: Array<{ id: string; nombre: string; cabys: string; motivo: string }>;
  aplicado: boolean;
  corridaId: string | null;
}

/** El CABYS viene con un apóstrofo adelante para que Excel no lo trunque. */
export function limpiarCabys(crudo: string | undefined | null): string {
  return String(crudo ?? "")
    .replace(/[^0-9]/g, "")
    .trim();
}

/**
 * LAS TRES FORMAS DEL CÓDIGO DE UN PRODUCTO.
 *
 * El mismo producto aparece como `0001460`, como `1460`, como `DV-1460` y
 * a veces con el código de barras en la columna «Código». Comparar sin
 * normalizar es de donde salieron los «80 faltantes» que no existían.
 */
export function clavesDelProducto(fila: {
  id: string;
  codigo?: string | null;
  codigoBarras?: string | null;
}): string[] {
  const claves = new Set<string>();
  const sinCeros = (t: string) => t.replace(/^0+/, "");
  for (const bruto of [fila.id, fila.codigo, fila.codigoBarras]) {
    const t = String(bruto ?? "").trim();
    if (!t) continue;
    claves.add(t);
    claves.add(sinCeros(t));
    claves.add(`DV-${t}`);
    claves.add(`DV-${sinCeros(t)}`);
  }
  return [...claves].filter(Boolean);
}

function col(fila: Record<string, string>, ...nombres: string[]): string {
  for (const n of nombres) {
    const clave = Object.keys(fila).find(
      (k) => k.toLowerCase().trim().replace(/\s+/g, " ") === n.toLowerCase()
    );
    if (clave && fila[clave] !== undefined) return String(fila[clave]).trim();
  }
  return "";
}

/** «12,123.89» → 12123.89. El archivo usa coma de miles. */
function numero(crudo: string): number | null {
  const limpio = crudo.replace(/[^\d.-]/g, "");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Dos montos son el mismo precio si difieren en menos de un céntimo. */
function mismoPrecio(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 0.01;
}

// ---------------------------------------------------------------------
// LO QUE TRAE CADA ARCHIVO
// ---------------------------------------------------------------------
export interface ProductoDeOrigen {
  id: string;
  codigo: string;
  codigoBarras: string | null;
  nombre: string;
  existencia: number | null;
  costo: number | null;
  precioSinIva: number | null;
  porcentajeIva: number | null;
  codigoTarifa: string | null;
  unidadMedidaFiscal: string | null;
  cabys: string;
  proveedor: string | null;
}

export interface ServicioDeOrigen {
  id: string;
  nombre: string;
  clasificacion: string | null;
  precioSinIva: number | null;
  codigoTarifa: string | null;
  unidadMedidaFiscal: string | null;
  cabys: string;
  esServicioMedico: boolean | null;
}

export function leerProductosDeOrigen(carpeta: string): ProductoDeOrigen[] {
  const filas = leerPlanilla(
    `${carpeta}/productos-migracion-digitalvet-2026-12-15.xls`,
    "Hoja1",
    "el catálogo de productos de Digital Vet"
  ) as unknown as Array<Record<string, string>>;
  return filas
    .map((f) => ({
      id: col(f, "Id"),
      codigo: col(f, "Código", "Codigo"),
      codigoBarras: col(f, "código de barras", "codigo de barras") || null,
      nombre: col(f, "Descripción", "Descripcion"),
      existencia: numero(col(f, "Existencia")),
      costo: numero(col(f, "Costo")),
      precioSinIva: numero(col(f, "precio venta (siv)")),
      porcentajeIva: numero(col(f, "porcentaje impuesto ventas")),
      codigoTarifa: col(f, "TipoTarifaDGTD") || null,
      unidadMedidaFiscal: col(f, "UnidadMedidaDGTD") || null,
      cabys: limpiarCabys(col(f, "CodigoDGTD")),
      proveedor: col(f, "Proveedor") || null,
    }))
    .filter((p) => p.id && p.nombre);
}

export function leerServiciosDeOrigen(carpeta: string): ServicioDeOrigen[] {
  const filas = leerPlanilla(
    `${carpeta}/servicios-migracion-digitalvet-2026-12-15.xls`,
    "Hoja1",
    "el catálogo de servicios de Digital Vet"
  ) as unknown as Array<Record<string, string>>;
  return filas
    .map((f) => {
      const medico = col(f, "servicio medico").toLowerCase();
      return {
        id: col(f, "Id"),
        nombre: col(f, "Servicio"),
        clasificacion: col(f, "clasificacion servicio") || null,
        precioSinIva: numero(col(f, "monto sin iva")),
        codigoTarifa: col(f, "Tipo Tarifa DGTD") || null,
        unidadMedidaFiscal: col(f, "unidad medida dgtd") || null,
        cabys: limpiarCabys(col(f, "codigo dgtd")),
        esServicioMedico: medico === "si" ? true : medico === "no" ? false : null,
      };
    })
    .filter((s) => s.id && s.nombre);
}

// ---------------------------------------------------------------------
// LA VALIDACIÓN DEL CABYS
// ---------------------------------------------------------------------
async function cabysConocidos(db: PoolClient, codigos: string[]): Promise<Set<string>> {
  if (codigos.length === 0) return new Set();
  // Si el catálogo de Hacienda no está cargado, no se inventa una
  // validación: se valida solo el formato y se dice en el informe.
  const hay = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fact_cat_cabys`);
  if (Number(hay.rows[0].n) === 0) return new Set(codigos);
  const r = await db.query<{ codigo: string }>(
    `SELECT codigo FROM fact_cat_cabys WHERE codigo = ANY($1::text[])`,
    [codigos]
  );
  return new Set(r.rows.map((f) => f.codigo));
}

function revisarCabys(
  cabys: string,
  conocidos: Set<string>,
  catalogoCargado: boolean
): string | null {
  if (cabys === "") return "viene vacío en el archivo";
  if (!/^[0-9]{13}$/.test(cabys)) return `no tiene 13 dígitos (son ${cabys.length})`;
  if (catalogoCargado && !conocidos.has(cabys)) return "no existe en el catálogo de Hacienda";
  return null;
}

// ---------------------------------------------------------------------
// LA CARGA
// ---------------------------------------------------------------------
export async function cargarCatalogo(
  db: PoolClient,
  tenantId: string,
  o: {
    carpeta: string;
    que: QueSeCarga;
    aplicar: boolean;
    /** Pisar un valor distinto que ya estaba. Solo con autorización. */
    pisar?: boolean;
    personaId?: string | null;
    /** Crear los servicios de Digital Vet que no están en Vetline. */
    crearFaltantes?: boolean;
  }
): Promise<ResumenCarga> {
  const cambios: CambioDeCatalogo[] = [];
  const conflictos: CambioDeCatalogo[] = [];
  const cabysInvalidos: ResumenCarga["cabysInvalidos"] = [];
  const sinCruzar: ResumenCarga["sinCruzar"] = [];
  let cruzados = 0;
  let creados = 0;

  const corrida = await db.query<{ id: string }>(`SELECT gen_random_uuid() AS id`);
  const corridaId = corrida.rows[0].id;

  const hayCabys = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fact_cat_cabys`);
  const catalogoCargado = Number(hayCabys.rows[0].n) > 0;

  /** Anota un cambio y, si corresponde, lo aplica. */
  const anotar = async (
    c: CambioDeCatalogo,
    aplicarloEn?: { tabla: string; columna: string; valor: unknown }
  ) => {
    // EL MISMO VALOR NO ES UN CAMBIO.
    if ((c.antes ?? "") === (c.despues ?? "")) return;
    const habiaOtro = c.antes !== null && c.antes !== "" && c.accion === "actualizado";
    if (habiaOtro && !o.pisar) {
      conflictos.push({ ...c, enConflicto: true });
      return;
    }
    cambios.push(c);
    if (!o.aplicar || !aplicarloEn || !c.entidadId) return;
    await db.query(
      `UPDATE ${aplicarloEn.tabla} SET ${aplicarloEn.columna} = $2 WHERE id = $1`,
      [c.entidadId, aplicarloEn.valor]
    );
    await db.query(
      `INSERT INTO mig_catalogo_cambios
         (tenant_id, corrida_id, entidad, entidad_id, nombre, campo, valor_antes, valor_despues,
          accion, hecho_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        tenantId,
        corridaId,
        c.entidad,
        c.entidadId,
        c.nombre,
        c.campo,
        c.antes,
        c.despues,
        c.accion,
        o.personaId ?? null,
      ]
    );
  };

  if (o.que === "productos") {
    const origen = leerProductosDeOrigen(o.carpeta);
    const conocidos = await cabysConocidos(
      db,
      origen.map((p) => p.cabys).filter((c) => c !== "")
    );

    // El catálogo de Vetline, indexado por todas las formas del código.
    const vetline = await db.query<{
      id: string;
      codigo: string;
      nombre: string;
      codigo_cabys: string | null;
      codigo_tarifa_iva: string | null;
      origen_codigo: string | null;
    }>(
      `SELECT id, codigo, nombre, codigo_cabys, codigo_tarifa_iva, origen_codigo
         FROM inv_productos WHERE tenant_id = $1`,
      [tenantId]
    );
    const porClave = new Map<string, (typeof vetline.rows)[number]>();
    for (const p of vetline.rows) {
      for (const k of clavesDelProducto({ id: p.origen_codigo ?? "", codigo: p.codigo })) {
        if (!porClave.has(k)) porClave.set(k, p);
      }
    }
    // Las presentaciones, para el precio y la unidad fiscal.
    const presentaciones = await db.query<{
      id: string;
      producto_id: string;
      nombre: string;
      precio_venta: string | null;
      unidad_medida: string;
      codigo_barras: string | null;
    }>(
      `SELECT p.id, p.producto_id, p.nombre, p.precio_venta::text, p.unidad_medida, p.codigo_barras
         FROM inv_presentaciones p
        WHERE p.tenant_id = $1 AND p.para_venta
        ORDER BY p.factor`,
      [tenantId]
    );
    const presentacionDe = new Map<string, (typeof presentaciones.rows)[number]>();
    for (const pr of presentaciones.rows) {
      if (!presentacionDe.has(pr.producto_id)) presentacionDe.set(pr.producto_id, pr);
    }

    for (const p of origen) {
      const encontrado = clavesDelProducto(p)
        .map((k) => porClave.get(k))
        .find(Boolean);
      if (!encontrado) {
        sinCruzar.push({ id: p.id, nombre: p.nombre });
        continue;
      }
      cruzados += 1;

      // El Id de Digital Vet, para que el próximo cruce sea directo.
      if (encontrado.origen_codigo !== p.id) {
        await anotar(
          {
            entidad: "producto",
            entidadId: encontrado.id,
            nombre: encontrado.nombre,
            campo: "origen_codigo",
            antes: encontrado.origen_codigo,
            despues: p.id,
            accion: "actualizado",
          },
          o.aplicar ? { tabla: "inv_productos", columna: "origen_codigo", valor: p.id } : undefined
        );
        if (o.aplicar) {
          await db.query(
            `UPDATE inv_productos SET origen_sistema = 'digital_vet', importado_en = now()
              WHERE id = $1`,
            [encontrado.id]
          );
        }
      }

      const malo = revisarCabys(p.cabys, conocidos, catalogoCargado);
      if (malo) {
        cabysInvalidos.push({ id: p.id, nombre: p.nombre, cabys: p.cabys, motivo: malo });
      } else {
        await anotar(
          {
            entidad: "producto",
            entidadId: encontrado.id,
            nombre: encontrado.nombre,
            campo: "codigo_cabys",
            antes: encontrado.codigo_cabys,
            despues: p.cabys,
            accion: "actualizado",
          },
          { tabla: "inv_productos", columna: "codigo_cabys", valor: p.cabys }
        );
      }

      if (p.codigoTarifa) {
        await anotar(
          {
            entidad: "producto",
            entidadId: encontrado.id,
            nombre: encontrado.nombre,
            campo: "codigo_tarifa_iva",
            antes: encontrado.codigo_tarifa_iva,
            despues: p.codigoTarifa,
            accion: "actualizado",
          },
          { tabla: "inv_productos", columna: "codigo_tarifa_iva", valor: p.codigoTarifa }
        );
      }

      const pres = presentacionDe.get(encontrado.id);
      if (pres && p.precioSinIva !== null) {
        const actual = pres.precio_venta === null ? null : Number(pres.precio_venta);
        if (!mismoPrecio(actual, p.precioSinIva)) {
          await anotar(
            {
              entidad: "presentacion",
              entidadId: pres.id,
              nombre: `${encontrado.nombre} · ${pres.nombre}`,
              campo: "precio_venta",
              antes: actual === null ? null : String(actual),
              despues: String(p.precioSinIva),
              accion: "actualizado",
            },
            { tabla: "inv_presentaciones", columna: "precio_venta", valor: p.precioSinIva }
          );
        }
      }
    }
    return {
      leidos: origen.length,
      cruzados,
      sinCruzar,
      creados,
      cambios,
      conflictos,
      cabysInvalidos,
      aplicado: o.aplicar,
      corridaId: o.aplicar ? corridaId : null,
    };
  }

  // -------------------------------------------------------------------
  // SERVICIOS
  // -------------------------------------------------------------------
  const origen = leerServiciosDeOrigen(o.carpeta);
  const conocidos = await cabysConocidos(
    db,
    origen.map((s) => s.cabys).filter((c) => c !== "")
  );
  const vetline = await db.query<{
    id: string;
    codigo: string;
    nombre: string;
    codigo_cabys: string | null;
    codigo_tarifa_iva: string | null;
    precio: string;
    precio_por_revisar: boolean;
    origen_id: string | null;
    origen_codigo: string | null;
    es_servicio_medico: boolean | null;
    unidad_medida: string | null;
  }>(
    `SELECT id, codigo, nombre, codigo_cabys, codigo_tarifa_iva, precio::text,
            precio_por_revisar, origen_id, origen_codigo, es_servicio_medico, unidad_medida
       FROM inv_servicios WHERE tenant_id = $1`,
    [tenantId]
  );

  // ===================================================================
  // EL CRUCE DE LOS SERVICIOS: POR NOMBRE, Y NO POR EL NÚMERO DEL CÓDIGO
  // ===================================================================
  //
  // ACÁ ME EQUIVOQUÉ, y la corrida en seco contra producción lo atrapó.
  // El código de un servicio importado se ve así: `DV-2RXIMAGENESD-1`.
  // Yo crucé por ese número final creyendo que era el Id de Digital Vet.
  // **No lo es: es un consecutivo alfabético de la propia importación.**
  //
  // Con ese cruce, «2 RX IMAGENES DIAGNOSTICAS» —consecutivo 1— emparejaba
  // con el servicio Id 1 de Digital Vet, que es GROOMING COMPLETO: la
  // carga le habría puesto a cada servicio el precio, el CABYS y la tarifa
  // de otro. La corrida reportó «157 precios distintos de 159» y yo casi
  // los leo como precios por corregir: eran 157 emparejamientos mal
  // hechos.
  //
  // `inv_servicios.origen_id`, pese al nombre, **guarda el NOMBRE del
  // servicio** cortado a 60 caracteres. Así que el cruce va por ahí, con
  // el nombre normalizado y cortado igual, y el Id de Digital Vet se
  // guarda en `origen_codigo` (migración 309) para que el próximo cruce
  // sea por un id de verdad.
  const normal = (t: string) =>
    t
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const porId = new Map<string, (typeof vetline.rows)[number]>();
  const porNombre = new Map<string, (typeof vetline.rows)[number]>();
  for (const s of vetline.rows) {
    if (s.origen_codigo) porId.set(s.origen_codigo, s);
    // Las dos formas: el nombre entero y el nombre cortado a 60, que es
    // como la importación lo guardó en `origen_id`.
    for (const clave of [normal(s.nombre), normal((s.origen_id ?? "").slice(0, 60))]) {
      if (clave && !porNombre.has(clave)) porNombre.set(clave, s);
    }
  }

  for (const s of origen) {
    // Primero por el Id, si ya se guardó en una corrida anterior; si no,
    // por el nombre, entero o cortado a 60 como lo dejó la importación.
    const encontrado =
      porId.get(s.id) ??
      porNombre.get(normal(s.nombre)) ??
      porNombre.get(normal(s.nombre.slice(0, 60)));
    if (!encontrado) {
      sinCruzar.push({ id: s.id, nombre: s.nombre });
      if (o.crearFaltantes && o.aplicar) {
        // Se crea con lo que trae el origen y marcado como venido de
        // Digital Vet. `precio_por_revisar` en false: este precio NO es
        // un promedio, es el del catálogo.
        const nuevo = await db.query<{ id: string }>(
          `INSERT INTO inv_servicios
             (tenant_id, codigo, nombre, linea_negocio, codigo_cabys, codigo_tarifa_iva,
              precio, unidad_medida, es_servicio_medico, origen_sistema, origen_codigo,
              importado_en, precio_por_revisar)
           VALUES ($1,$2,$3,'veterinaria',$4,$5,$6,$7,$8,'digital_vet',$9,now(),false)
           ON CONFLICT (tenant_id, codigo) DO NOTHING
           RETURNING id`,
          [
            tenantId,
            `DV-SRV-${s.id}`,
            s.nombre.slice(0, 160),
            revisarCabys(s.cabys, conocidos, catalogoCargado) ? null : s.cabys,
            s.codigoTarifa,
            s.precioSinIva ?? 0,
            s.unidadMedidaFiscal ?? "Sp",
            s.esServicioMedico,
            s.id,
          ]
        );
        if (nuevo.rowCount) {
          creados += 1;
          cambios.push({
            entidad: "servicio",
            entidadId: nuevo.rows[0].id,
            nombre: s.nombre,
            campo: "(servicio nuevo)",
            antes: null,
            despues: `${s.cabys} · tarifa ${s.codigoTarifa} · ₡${s.precioSinIva}`,
            accion: "creado",
          });
        }
      } else if (o.crearFaltantes) {
        creados += 1;
      }
      continue;
    }
    cruzados += 1;

    // EL Id DE DIGITAL VET VA A `origen_codigo`, NO A `origen_id`:
    // `origen_id` es la clave de reejecución de la importación diaria y
    // tiene el nombre adentro. Pisarla haría que la próxima corrida
    // vuelva a crear los 197 servicios que ya existen.
    if (encontrado.origen_codigo !== s.id && o.aplicar) {
      await db.query(
        `UPDATE inv_servicios SET origen_sistema = 'digital_vet', origen_codigo = $2,
                importado_en = now()
          WHERE id = $1`,
        [encontrado.id, s.id]
      );
    }

    const malo = revisarCabys(s.cabys, conocidos, catalogoCargado);
    if (malo) {
      cabysInvalidos.push({ id: s.id, nombre: s.nombre, cabys: s.cabys, motivo: malo });
    } else {
      await anotar(
        {
          entidad: "servicio",
          entidadId: encontrado.id,
          nombre: encontrado.nombre,
          campo: "codigo_cabys",
          antes: encontrado.codigo_cabys,
          despues: s.cabys,
          accion: "actualizado",
        },
        { tabla: "inv_servicios", columna: "codigo_cabys", valor: s.cabys }
      );
    }

    if (s.codigoTarifa) {
      await anotar(
        {
          entidad: "servicio",
          entidadId: encontrado.id,
          nombre: encontrado.nombre,
          campo: "codigo_tarifa_iva",
          antes: encontrado.codigo_tarifa_iva,
          despues: s.codigoTarifa,
          accion: "actualizado",
        },
        { tabla: "inv_servicios", columna: "codigo_tarifa_iva", valor: s.codigoTarifa }
      );
    }

    if (s.unidadMedidaFiscal) {
      await anotar(
        {
          entidad: "servicio",
          entidadId: encontrado.id,
          nombre: encontrado.nombre,
          campo: "unidad_medida",
          antes: encontrado.unidad_medida,
          despues: s.unidadMedidaFiscal,
          accion: "actualizado",
        },
        { tabla: "inv_servicios", columna: "unidad_medida", valor: s.unidadMedidaFiscal }
      );
    }

    if (s.esServicioMedico !== null) {
      await anotar(
        {
          entidad: "servicio",
          entidadId: encontrado.id,
          nombre: encontrado.nombre,
          campo: "es_servicio_medico",
          antes: encontrado.es_servicio_medico === null ? null : String(encontrado.es_servicio_medico),
          despues: String(s.esServicioMedico),
          accion: "actualizado",
        },
        { tabla: "inv_servicios", columna: "es_servicio_medico", valor: s.esServicioMedico }
      );
    }

    // EL PRECIO DEL SERVICIO SÍ SE REEMPLAZA, aunque haya otro: el que
    // está salió de promediar lo vendido —por eso `precio_por_revisar`—
    // y el del archivo es el del catálogo. Es la única excepción a «no se
    // pisa sin aprobar», y la pidió Miguel explícitamente.
    if (s.precioSinIva !== null && !mismoPrecio(Number(encontrado.precio), s.precioSinIva)) {
      const c: CambioDeCatalogo = {
        entidad: "servicio",
        entidadId: encontrado.id,
        nombre: encontrado.nombre,
        campo: "precio",
        antes: encontrado.precio,
        despues: String(s.precioSinIva),
        accion: "actualizado",
      };
      cambios.push(c);
      if (o.aplicar) {
        await db.query(
          `UPDATE inv_servicios SET precio = $2, precio_por_revisar = false WHERE id = $1`,
          [encontrado.id, s.precioSinIva]
        );
        await db.query(
          `INSERT INTO mig_catalogo_cambios
             (tenant_id, corrida_id, entidad, entidad_id, nombre, campo, valor_antes,
              valor_despues, accion, hecho_por)
           VALUES ($1,$2,'servicio',$3,$4,'precio',$5,$6,'actualizado',$7)`,
          [
            tenantId,
            corridaId,
            encontrado.id,
            encontrado.nombre,
            c.antes,
            c.despues,
            o.personaId ?? null,
          ]
        );
      }
    } else if (encontrado.precio_por_revisar && o.aplicar) {
      // Mismo precio: el promedio coincidía. Deja de estar por revisar.
      await db.query(`UPDATE inv_servicios SET precio_por_revisar = false WHERE id = $1`, [
        encontrado.id,
      ]);
    }
  }

  return {
    leidos: origen.length,
    cruzados,
    sinCruzar,
    creados,
    cambios,
    conflictos,
    cabysInvalidos,
    aplicado: o.aplicar,
    corridaId: o.aplicar ? corridaId : null,
  };
}

/**
 * DESHACER UNA CARGA COMPLETA.
 *
 * Devuelve cada campo a su valor anterior. Es la condición que puso
 * Miguel y la razón de ser de `mig_catalogo_cambios`: la carga toca
 * precios y códigos fiscales de más de mil productos.
 *
 * Lo que fue 'creado' NO se borra: borrar un servicio que la clínica ya
 * usó en una venta rompería la venta. Se devuelve desactivado.
 */
export async function deshacerCarga(
  db: PoolClient,
  tenantId: string,
  corridaId: string
): Promise<{ devueltos: number; desactivados: number }> {
  const filas = await db.query<{
    entidad: string;
    entidad_id: string;
    campo: string;
    valor_antes: string | null;
    accion: string;
  }>(
    `SELECT entidad, entidad_id, campo, valor_antes, accion
       FROM mig_catalogo_cambios
      WHERE tenant_id = $1 AND corrida_id = $2
      ORDER BY hecho_en DESC`,
    [tenantId, corridaId]
  );
  const tablaDe: Record<string, string> = {
    producto: "inv_productos",
    presentacion: "inv_presentaciones",
    servicio: "inv_servicios",
  };
  let devueltos = 0;
  let desactivados = 0;
  for (const f of filas.rows) {
    if (f.accion === "creado") {
      await db.query(`UPDATE ${tablaDe[f.entidad]} SET activo = false WHERE id = $1`, [
        f.entidad_id,
      ]);
      desactivados += 1;
      continue;
    }
    await db.query(`UPDATE ${tablaDe[f.entidad]} SET ${f.campo} = $2 WHERE id = $1`, [
      f.entidad_id,
      f.valor_antes,
    ]);
    devueltos += 1;
  }
  return { devueltos, desactivados };
}
