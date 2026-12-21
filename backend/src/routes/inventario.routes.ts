import { NextFunction, Request, Response, Router } from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import {
  ServicioInvalido,
  dondeSeUsa,
  duplicados,
  descartarDuplicado,
  editarServicio,
  historialDePrecios,
  unificarServicios,
} from "../inventario/servicios";
import {
  categoriasSinClasificar,
  ClasificacionInvalida,
  clasificarEnLote,
  cuantosSinClasificar,
  ETIQUETA_TIPO_CLINICO,
  productosSinClasificar,
  TipoClinicoProducto,
  TIPOS_CLINICOS,
} from "../inventario/clasificacionClinica";
import { requiereModulo } from "../tenantModulos";
import { esMovimientoManual, impactoDeMovimiento } from "../inventario/impactoMovimiento";
import { registrarMovimiento, registrarTraslado } from "../inventario/movimientos";
import { ultimoCostoConocido } from "../finanzas/costos";
import {
  fijarMinimoDeBodega,
  minimosPorBodega,
  sugerenciasDeTraslado,
} from "../inventario/minimosPorBodega";
import { aprobarAjuste, rechazarAjuste, solicitarAjuste } from "../inventario/ajustes";
import {
  FiltrosKardex,
  alertasDeInventario,
  consumoDeProducto,
  existenciasDeProducto,
  kardex,
  kardexDeProducto,
  saldosDelKardex,
  presentarExistencia,
} from "../inventario/consultas";
import {
  ColumnaExportable,
  aExcel,
  aPdf,
  nombreDeArchivo,
} from "../exportacion/tabla";
import { BodegaEnUso, actualizarBodega } from "../inventario/bodegas";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import {
  crearOrden,
  devolverAProveedor,
  recibirOrden,
  sugerirOrden,
} from "../inventario/compras";
import { CompraDirectaInvalida, registrarCompraDirecta } from "../inventario/compraDirecta";
import { buscarProductosParaComprar } from "../inventario/buscarParaComprar";
import { fechaHoyEnZona } from "../fecha";
import {
  OrdenNoEditable,
  anotarEnHistorial,
  cancelarOrden,
  duplicarOrden,
  editarOrden,
  historialDeOrden,
  moverLineaDeProveedor,
} from "../inventario/ordenesEdicion";
import { abrirConteo, anotarConteo, cerrarConteo } from "../inventario/conteos";
import { gruposParaContar, lineasDelConteo } from "../inventario/conteoConsulta";
import {
  cargarPlanillaDeConteo,
  planillaDeConteo,
} from "../inventario/planillaDeConteo";
import {
  COLUMNAS_PLANTILLA,
  analizarImportacion,
  COLUMNAS_OPCIONALES,
  importarInventario,
} from "../inventario/importacion";
import {
  AlcanceMasivo,
  aplicarMasiva,
  crearLista,
  editarLista,
  fijarItem,
  itemsDeLista,
  listas,
  vistaPreviaMasiva,
} from "../inventario/precios";

// ---------------------------------------------------------------------
// API del módulo `inventario`. Todo bajo `requiereModulo('inventario')`.
//
// Permisos, mismo criterio que el facturador: médico o administrador
// para consultar y mover; SOLO administrador para aprobar ajustes,
// configurar parámetros e importar.
//
// LA TOMA FÍSICA SON TRES PERMISOS Y NO UNO (migración 331):
// `inventario.contar` carga cantidades, `inventario.conteo_cerrar`
// cierra la toma y aprueba su ajuste, e `inventario.ajustar` ajusta
// fuera de un conteo. Y «aprobar el ajuste que uno mismo pidió no es un
// control» dejó de ser solo esta frase: lo imponen `aprobarAjuste` y
// `cerrarConteo`, que es donde se sabe quién contó qué.
//
// Las rutas son finas a propósito: validan la forma del pedido, llaman
// al módulo de dominio y traducen el error. La lógica —la conversión a
// unidad base, el FEFO, el umbral, el cálculo de la sugerida— vive en
// `src/inventario/`, para que caja y la atención la usen igual sin
// pasar por HTTP.
// ---------------------------------------------------------------------
export const inventarioRouter = Router();

const subir = subidaEnMemoria({ limits: { fileSize: 10 * 1024 * 1024 } });

inventarioRouter.use(authenticate, withTenantClient);

inventarioRouter.use(soloPersonalDeLaClinica());

inventarioRouter.use(requiereModulo("inventario"));

function fallo(res: Response, err: unknown, contexto: string) {
  const e = err as { message?: string; code?: string; esParteInteresada?: boolean };
  // NO ES UN PEDIDO MAL FORMADO, ES QUE ESTA PERSONA NO PUEDE HACERLO:
  // quien contó cerrando su propia toma, o quien pidió un ajuste
  // aprobándolo. 403 y el mensaje tal cual, que ya dice qué hacer.
  if (e.esParteInteresada) {
    return res.status(403).json({ error: e.message });
  }
  // Los errores de dominio ya traen un mensaje escrito para una
  // persona; los de la base, no. Un 23505 crudo no le dice nada a
  // quien está cargando un producto.
  if (e.code === "23505") {
    return res.status(409).json({ error: "Ya existe un registro con ese código." });
  }
  if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) {
    console.error(contexto, err);
    return res.status(400).json({ error: e.message ?? "No se pudo completar la operación." });
  }
  res.status(400).json({ error: e.message ?? "No se pudo completar la operación." });
}

// =====================================================================
// CATÁLOGOS DEL MÓDULO
// =====================================================================
inventarioRouter.get("/catalogos", async (req, res) => {
  try {
    const [lineas, especialidades, tipos, motivos, unidades, tarifas] = await Promise.all([
      req.db!.query(`SELECT codigo, nombre FROM lineas_negocio WHERE activo ORDER BY orden`),
      req.db!.query(`SELECT codigo, nombre FROM especialidades WHERE activo ORDER BY orden`),
      req.db!.query(
        `SELECT codigo, nombre, direccion, origen_tipico FROM inv_tipos_movimiento
          WHERE activo ORDER BY orden`
      ),
      req.db!.query(
        `SELECT codigo, nombre, exige_detalle FROM inv_motivos WHERE activo ORDER BY orden`
      ),
      req.db!.query(
        `SELECT codigo, descripcion FROM fact_cat_unidad_medida WHERE activo ORDER BY codigo`
      ),
      req.db!.query(
        `SELECT codigo, nombre, tarifa FROM fact_cat_tarifa_iva WHERE activo ORDER BY codigo`
      ),
    ]);
    res.json({
      lineasNegocio: lineas.rows,
      especialidades: especialidades.rows,
      tiposMovimiento: tipos.rows,
      motivos: motivos.rows,
      unidadesMedida: unidades.rows,
      tarifasIva: tarifas.rows,
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/catalogos");
  }
});

// =====================================================================
// BODEGAS
// =====================================================================
inventarioRouter.get("/bodegas", async (req, res) => {
  // CON SU SEDE, SU RESPONSABLE Y LO QUE TIENE ADENTRO (revisión del
  // 2026-11-30, §4). Lo último es lo que hace a la pantalla útil: una
  // bodega que no se puede desactivar porque tiene existencia tiene que
  // poder decirlo ANTES de que alguien lo intente.
  const r = await req.db!.query(
    `SELECT b.id, b.codigo, b.nombre, b.sede, b.es_default, b.activo,
            b.responsable_id, pe.nombre AS responsable,
            (SELECT count(DISTINCT l.producto_id)::int
               FROM inv_lotes l WHERE l.bodega_id = b.id AND l.cantidad > 0) AS productos,
            (SELECT COALESCE(sum(l.cantidad), 0)::text
               FROM inv_lotes l WHERE l.bodega_id = b.id) AS unidades
       FROM inv_bodegas b
       LEFT JOIN personas pe ON pe.id = b.responsable_id
      ORDER BY b.es_default DESC, b.nombre`
  );
  res.json({ bodegas: r.rows });
});

inventarioRouter.post("/bodegas", exigirPermiso("clinica.configurar"), async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, sede, responsable_id, es_default)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6,false)) RETURNING id`,
      [
        req.auth!.tenantId,
        b.codigo,
        b.nombre,
        b.sede?.trim() || null,
        b.responsableId || null,
        b.esDefault ?? false,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/bodegas");
  }
});

inventarioRouter.patch("/bodegas/:id", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    // LAS REGLAS VIVEN EN `inventario/bodegas.ts`, no acá: una regla que
    // solo existe dentro de una ruta se prueba por HTTP o no se prueba,
    // y estas dos son las que impiden perder inventario.
    await actualizarBodega(req.db!, req.auth!.tenantId!, req.params.id, req.body ?? {});
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof BodegaEnUso) return res.status(409).json({ error: err.message });
    fallo(res, err, "PATCH /inventario/bodegas/:id");
  }
});

// =====================================================================
// PRODUCTOS
// =====================================================================
// ---------------------------------------------------------------------
// EXISTENCIAS POR PRODUCTO, LOTE A LOTE
// ---------------------------------------------------------------------
//
// El grupo «Existencias» abría en Bodegas, que dice «136 producto(s) ·
// 9 714 unidades» y nada más. La pregunta que se hace en una clínica es
// la contraria: «¿cuánto me queda de este producto, en qué lote y
// cuándo vence?». Eso estaba solo en la ficha de cada producto, de a uno.
//
// Las cantidades salen de `inv_lotes`, que es donde las mantiene el
// trigger `inv_aplicar_movimiento_a_lote` desde los movimientos. No se
// suma nada acá: si esta pantalla sumara por su cuenta, podría decir un
// número distinto al del catálogo y al del kárdex.
//
// Un lote en CERO no se lista: ocupa una línea para decir que no hay
// nada. Un producto sin ningún lote con existencia sí se lista, en cero,
// porque «no me queda» es una respuesta.

inventarioRouter.get("/existencias-por-producto", async (req, res) => {
  const { q, bodega, soloConExistencia } = req.query as Record<string, string | undefined>;
  const valores: unknown[] = [];
  const condiciones = ["p.activo"];
  if (q) {
    valores.push(q);
    condiciones.push(
      `(inmutable_unaccent(lower(p.nombre)) ILIKE '%' || inmutable_unaccent(lower($${valores.length})) || '%'
        OR p.codigo ILIKE $${valores.length} || '%')`
    );
  }
  const filtroBodega = bodega ? `AND l.bodega_id = $${valores.length + 1}` : "";
  if (bodega) valores.push(bodega);

  try {
    const r = await req.db!.query(
      `SELECT p.id, p.codigo, p.nombre, p.categoria, p.unidad_base, p.minimo,
              p.requiere_refrigeracion, p.es_controlado,
              COALESCE((SELECT sum(l.cantidad) FROM inv_lotes l
                         WHERE l.producto_id = p.id ${filtroBodega}), 0)::text AS existencia,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'id', l.id,
                         -- El lote se identifica por «numero» y no por
                         -- «codigo»: en inv_lotes no existe esa columna.
                         'codigo', l.numero,
                         'cantidad', l.cantidad::text,
                         'vencimiento', l.vencimiento_efectivo,
                         'bodega', b.nombre
                       ) ORDER BY l.vencimiento_efectivo NULLS LAST, l.numero)
                  FROM inv_lotes l
                  LEFT JOIN inv_bodegas b ON b.id = l.bodega_id
                 WHERE l.producto_id = p.id AND l.cantidad > 0 ${filtroBodega}
              ), '[]'::json) AS lotes
         FROM inv_productos p
        WHERE ${condiciones.join(" AND ")}
        ORDER BY p.nombre`,
      valores
    );
    const productos = (soloConExistencia === "true"
      ? r.rows.filter((x: Record<string, unknown>) => Number(x.existencia) > 0)
      : r.rows);
    res.json({
      productos,
      // El total se cuenta sobre lo que se devuelve: un encabezado que
      // diga otro número que la lista de abajo es peor que no tenerlo.
      total: productos.length,
      unidades: productos.reduce(
        (a: number, x: Record<string, unknown>) => a + Number(x.existencia),
        0
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/existencias-por-producto");
  }
});

inventarioRouter.get("/productos", async (req, res) => {
  const { q, categoria, linea, bodega, bajoMinimo, porVencer } = req.query as Record<
    string,
    string | undefined
  >;
  const pagina = Math.max(1, Number(req.query.pagina ?? 1));
  const porPagina = Math.min(100, Math.max(1, Number(req.query.porPagina ?? 25)));

  const condiciones = ["p.activo"];
  const valores: unknown[] = [];
  const agregar = (sql: string, valor: unknown) => {
    valores.push(valor);
    condiciones.push(sql.replace("$?", `$${valores.length}`));
  };
  if (q) {
    valores.push(q);
    condiciones.push(
      `(inmutable_unaccent(lower(p.nombre)) ILIKE '%' || inmutable_unaccent(lower($${valores.length})) || '%'
        OR p.codigo ILIKE $${valores.length} || '%')`
    );
  }
  if (categoria) agregar("p.categoria = $?", categoria);
  if (linea) agregar("p.linea_negocio = $?", linea);

  const where = condiciones.join(" AND ");
  // El filtro de bodega entra en la SUBCONSULTA de existencia, no en el
  // WHERE: filtrar los productos por bodega escondería los que esa
  // bodega no tiene, y lo que se quiere es verlos en cero.
  const paramBodega = bodega ? `AND l.bodega_id = $${valores.length + 1}` : "";
  if (bodega) valores.push(bodega);

  try {
    const total = await req.db!.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM inv_productos p WHERE ${where}`,
      valores.slice(0, bodega ? valores.length - 1 : valores.length)
    );

    const r = await req.db!.query(
      `SELECT p.id, p.codigo, p.nombre, p.categoria, p.linea_negocio, p.unidad_base,
              p.minimo, p.punto_reorden, p.requiere_receta, p.es_controlado,
              p.requiere_refrigeracion, p.medicamento_id,
              COALESCE((SELECT sum(l.cantidad) FROM inv_lotes l
                         WHERE l.producto_id = p.id ${paramBodega}), 0)::text AS existencia,
              (SELECT min(l.vencimiento_efectivo) FROM inv_lotes l
                WHERE l.producto_id = p.id AND l.cantidad > 0) AS proximo_vencimiento,
              -- La presentacion natural para leer la existencia (6 cajas
              -- y 4 tabletas). MISMO criterio que existenciasDeProducto:
              -- la de mayor factor que sirva para vender.
              (SELECT pr.nombre FROM inv_presentaciones pr
                WHERE pr.producto_id = p.id AND pr.activo AND pr.para_venta AND pr.factor > 1
                ORDER BY pr.factor DESC LIMIT 1) AS presentacion_mayor,
              (SELECT pr.factor FROM inv_presentaciones pr
                WHERE pr.producto_id = p.id AND pr.activo AND pr.para_venta AND pr.factor > 1
                ORDER BY pr.factor DESC LIMIT 1) AS presentacion_factor,
              -- EL PRECIO DE REFERENCIA, para poder elegir en el
              -- selector. Es el de la presentacion de MENOR factor que
              -- se venda y tenga precio: la unidad mas chica que
              -- alguien puede comprar. Va con su nombre porque
              -- «1 250» sin unidad no se puede leer.
              --
              -- NO es el precio que se cobra: eso lo decide
              -- precioVigente, que puede reemplazarlo por el de una
              -- lista vigente. Aca no hay lista; esto es el fichero.
              venta.precio_venta::text AS precio_venta,
              venta.nombre AS precio_presentacion
         FROM inv_productos p
         LEFT JOIN LATERAL (
           SELECT pr.precio_venta, pr.nombre
             FROM inv_presentaciones pr
            WHERE pr.producto_id = p.id AND pr.activo AND pr.para_venta
              AND pr.precio_venta IS NOT NULL
            ORDER BY pr.factor ASC
            LIMIT 1
         ) venta ON true
        WHERE ${where}
        ORDER BY p.nombre
        LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
      valores
    );

    let productos = r.rows;
    // Los dos filtros que dependen de un cálculo se aplican después, y
    // está dicho: filtrarlos en SQL obligaría a repetir las
    // subconsultas en el WHERE y en el SELECT.
    if (bajoMinimo === "true") {
      productos = productos.filter((p) => Number(p.existencia) < Number(p.minimo));
    }
    if (porVencer === "true") {
      productos = productos.filter(
        (p) =>
          p.proximo_vencimiento &&
          new Date(p.proximo_vencimiento).getTime() <= Date.now() + 90 * 86400000
      );
    }

    // El texto de la existencia lo arma el BACKEND, con la misma
    // función que la ficha: si la pantalla lo recalculara, habría dos
    // formas de decir "6 cajas y 4 tabletas" y un día dirían distinto.
    const conTexto = productos.map((f: Record<string, unknown>) => ({
      ...f,
      existencia_presentada: presentarExistencia(
        Number(f.existencia),
        String(f.unidad_base),
        f.presentacion_mayor
          ? {
              nombre: String(f.presentacion_mayor),
              factor: Number(f.presentacion_factor),
            }
          : null
      ).texto,
    }));

    res.json({
      productos: conTexto,
      total: Number(total.rows[0].n),
      pagina,
      porPagina,
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/productos");
  }
});

inventarioRouter.get("/productos/:id", async (req, res) => {
  try {
    const p = await req.db!.query(`SELECT * FROM inv_productos WHERE id = $1`, [req.params.id]);
    if (p.rows.length === 0) return res.status(404).json({ error: "No existe ese producto." });

    const [presentaciones, lotes, existencias] = await Promise.all([
      req.db!.query(
        `SELECT * FROM inv_presentaciones WHERE producto_id = $1 ORDER BY factor DESC`,
        [req.params.id]
      ),
      req.db!.query(
        `SELECT l.*, b.nombre AS bodega FROM inv_lotes l
           JOIN inv_bodegas b ON b.id = l.bodega_id
          WHERE l.producto_id = $1 ORDER BY l.vencimiento_efectivo NULLS LAST`,
        [req.params.id]
      ),
      existenciasDeProducto(req.db!, req.params.id),
    ]);

    res.json({
      producto: p.rows[0],
      presentaciones: presentaciones.rows,
      lotes: lotes.rows,
      existencias,
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/productos/:id");
  }
});

inventarioRouter.post("/productos", async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, principio_activo, concentracion,
                                  medicamento_id, categoria, linea_negocio, codigo_cabys,
                                  codigo_tarifa_iva, unidad_base, requiere_receta,
                                  requiere_refrigeracion, vida_util_apertura_dias,
                                  permite_stock_negativo, minimo, punto_reorden,
                                  proveedor_preferido_id,
                                  -- CONTROLADOS (migración 249): «es_controlado» ya NO se
                                  -- escribe —es una columna generada de la sustancia—, así
                                  -- que lo que se guarda es la sustancia y cómo se convierte
                                  -- su unidad.
                                  sustancia_controlada_id, unidad_control,
                                  sustancia_por_unidad_base)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
               COALESCE($12,false),COALESCE($13,false),$14,
               COALESCE($15,false),COALESCE($16,0),COALESCE($17,0),$18,
               $19,$20,$21)
       RETURNING id`,
      [
        req.auth!.tenantId, b.codigo, b.nombre, b.principioActivo ?? null, b.concentracion ?? null,
        b.medicamentoId ?? null, b.categoria ?? null, b.lineaNegocio, b.codigoCabys ?? null,
        b.codigoTarifaIva ?? null, b.unidadBase, b.requiereReceta,
        b.requiereRefrigeracion, b.vidaUtilAperturaDias ?? null, b.permiteStockNegativo,
        b.minimo, b.puntoReorden, b.proveedorPreferidoId ?? null,
        b.sustanciaControladaId ?? null, b.unidadControl ?? null,
        b.sustanciaPorUnidadBase ?? null,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/productos");
  }
});

inventarioRouter.put("/productos/:id", async (req, res) => {
  const b = req.body ?? {};
  try {
    await req.db!.query(
      `UPDATE inv_productos SET
         nombre = $2, principio_activo = $3, concentracion = $4, medicamento_id = $5,
         categoria = $6, linea_negocio = $7, codigo_cabys = $8, codigo_tarifa_iva = $9,
         unidad_base = $10, requiere_receta = $11,
         requiere_refrigeracion = $12, vida_util_apertura_dias = $13,
         permite_stock_negativo = $14, minimo = $15, punto_reorden = $16,
         proveedor_preferido_id = $17, activo = COALESCE($18, activo),
         -- CONTROLADOS (migración 249): «es_controlado» se deriva de la
         -- sustancia, así que lo que se edita es la sustancia.
         --
         -- ACÁ HUBO UN HUECO, Y COSTÓ LA PANTALLA ENTERA. Al quitar la
         -- bandera vieja se dejó de nombrar «$12» en el SQL pero se
         -- siguió pasando un «null» en su posición, «para no renumerar
         -- veinte parámetros». Postgres no puede inferir el tipo de un
         -- parámetro que nadie usa, así que RECHAZABA LA CONSULTA
         -- ENTERA: «could not determine data type of parameter $12», y
         -- con eso NINGÚN producto se podía guardar.
         --
         -- Renumerar veinte parámetros es aburrido una vez; un hueco es
         -- una trampa para siempre. No se dejan huecos.
         sustancia_controlada_id = $32, unidad_control = $33,
         sustancia_por_unidad_base = $34,
         -- POSOLOGÍA SUGERIDA (anexo 07-03, A3). Las columnas existían
         -- desde la migración 111 y no había ninguna forma de cargarlas:
         -- la receta no podía precargar nada porque el catálogo estaba
         -- vacío de este dato, y nadie podía llenarlo.
         dosis_por_kg = $19, dosis_fija = $20, unidad_dosis = $21,
         via_administracion = $22, frecuencia_sugerida = $23,
         duracion_sugerida_cantidad = $24, duracion_sugerida_unidad = $25,
         tipo_clinico = COALESCE($26, tipo_clinico),
         -- DATOS FISCALES DE LA v4.4 (prompt 09b, B3). Las líneas del
         -- comprobante ya los llevaban; el producto no, así que había
         -- que escribirlos a mano en cada factura.
         registro_medicamento = $27, forma_farmaceutica = $28,
         codigo_comercial = $29, codigo_comercial_tipo = $30,
         partida_arancelaria = $31,
         actualizado_en = now()
       WHERE id = $1`,
      [
        req.params.id, b.nombre, b.principioActivo ?? null, b.concentracion ?? null,
        b.medicamentoId ?? null, b.categoria ?? null, b.lineaNegocio, b.codigoCabys ?? null,
        b.codigoTarifaIva ?? null, b.unidadBase, b.requiereReceta ?? false,
        b.requiereRefrigeracion ?? false,
        b.vidaUtilAperturaDias ?? null, b.permiteStockNegativo ?? false,
        b.minimo ?? 0, b.puntoReorden ?? 0, b.proveedorPreferidoId ?? null, b.activo ?? null,
        // El CHECK `producto_una_sola_dosis` de la migración 111 no deja
        // las dos a la vez: la que viene manda y la otra se limpia, en
        // vez de dejar que la base rechace el guardado entero.
        b.dosisPorKg ?? null,
        b.dosisPorKg != null ? null : (b.dosisFija ?? null),
        b.unidadDosis ?? null, b.viaAdministracion ?? null, b.frecuenciaSugerida ?? null,
        b.duracionSugeridaCantidad ?? null, b.duracionSugeridaUnidad ?? null,
        b.tipoClinico ?? null,
        b.registroMedicamento ?? null,
        b.formaFarmaceutica ?? null,
        // El CHECK `inv_productos_codigo_comercial_completo` exige que
        // el código y su tipo vengan juntos: si falta uno, se guardan
        // los dos en null en vez de que la base rechace el guardado.
        b.codigoComercial && b.codigoComercialTipo ? b.codigoComercial : null,
        b.codigoComercial && b.codigoComercialTipo ? b.codigoComercialTipo : null,
        b.partidaArancelaria ?? null,
        // $32-$34: la sustancia controlada y su conversión de unidades.
        b.sustanciaControladaId ?? null,
        b.unidadControl ?? null,
        b.sustanciaPorUnidadBase ?? null,
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /inventario/productos/:id");
  }
});

// --- Presentaciones ---------------------------------------------------
inventarioRouter.post("/productos/:id/presentaciones", async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, codigo_barras,
                                       nombre, factor, unidad_medida, precio_venta,
                                       para_compra, para_venta, para_consumo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,false),COALESCE($10,false),COALESCE($11,false))
       RETURNING id`,
      [
        req.auth!.tenantId, req.params.id, b.codigoInterno, b.codigoBarras ?? null, b.nombre,
        b.factor, b.unidadMedida, b.precioVenta ?? null,
        b.paraCompra, b.paraVenta, b.paraConsumo,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/productos/:id/presentaciones");
  }
});

inventarioRouter.delete("/presentaciones/:id", async (req, res) => {
  try {
    // Se DESACTIVA, no se borra: un movimiento viejo la referencia, y
    // borrarla dejaría el kardex sin poder decir en qué presentación se
    // registró.
    await req.db!.query(`UPDATE inv_presentaciones SET activo = false WHERE id = $1`, [
      req.params.id,
    ]);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "DELETE /inventario/presentaciones/:id");
  }
});

// =====================================================================
// MOVIMIENTOS, KARDEX Y TRAZABILIDAD
// =====================================================================
inventarioRouter.post("/movimientos", async (req, res) => {
  try {
    const hechos = await registrarMovimiento(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json({ movimientos: hechos });
  } catch (err) {
    fallo(res, err, "POST /inventario/movimientos");
  }
});

inventarioRouter.post("/traslados", async (req, res) => {
  try {
    const r = await registrarTraslado(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /inventario/traslados");
  }
});

// EL PANEL DE IMPACTO (punto 10): qué va a pasar ANTES de registrarlo.
//
// GET y no POST aunque reciba parámetros: es una lectura, no escribe
// nada y se puede repetir mientras la persona cambia la cantidad.
inventarioRouter.get("/impacto", async (req, res) => {
  const movimiento = String(req.query.movimiento ?? "");
  if (!esMovimientoManual(movimiento)) {
    return res.status(400).json({
      error: `"${movimiento}" no es uno de los siete movimientos manuales.`,
    });
  }
  const cantidad = Number(String(req.query.cantidadBase ?? "0").replace(",", "."));
  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return res.status(400).json({ error: "La cantidad tiene que ser un número mayor que cero." });
  }
  if (!req.query.productoId || !req.query.bodegaId) {
    return res.status(400).json({ error: "Falta el producto o la bodega." });
  }
  try {
    res.json(
      await impactoDeMovimiento(req.db!, req.auth!.tenantId!, {
        movimiento,
        productoId: String(req.query.productoId),
        bodegaId: String(req.query.bodegaId),
        bodegaDestinoId: req.query.bodegaDestinoId ? String(req.query.bodegaDestinoId) : null,
        cantidadBase: cantidad,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /inventario/impacto");
  }
});

inventarioRouter.get("/productos/:id/kardex", async (req, res) => {
  try {
    const movimientos = await kardexDeProducto(req.db!, req.params.id, req.query as never);
    res.json({ movimientos });
  } catch (err) {
    fallo(res, err, "GET /inventario/productos/:id/kardex");
  }
});

inventarioRouter.get("/productos/:id/consumo", async (req, res) => {
  const desde = String(req.query.desde ?? "").trim();
  const hasta = String(req.query.hasta ?? "").trim();
  if (!desde || !hasta) {
    return res.status(400).json({ error: "El consumo se pide para un período: desde y hasta." });
  }
  try {
    res.json({ origenes: await consumoDeProducto(req.db!, req.params.id, desde, hasta) });
  } catch (err) {
    fallo(res, err, "GET /inventario/productos/:id/consumo");
  }
});

// EL RESUMEN DEL MODULO, en una sola consulta agregada (prompt 01c,
// seccion 5). Los cuatro indicadores del catalogo salian, o iban a
// salir, de tres llamadas distintas; esto es una y respeta RLS como
// cualquier otra.
//
// El VALOR A COSTO se calcula con el costo del lote, no con el costo
// promedio del producto: dos lotes del mismo producto comprados a
// precios distintos valen lo que costaron, no su promedio.
inventarioRouter.get("/resumen", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT
         (SELECT COALESCE(sum(l.cantidad * COALESCE(l.costo_unitario, 0)), 0)::text
            FROM inv_lotes l WHERE l.cantidad > 0) AS valor_costo,
         (SELECT count(*)::int FROM (
            SELECT p.id, p.minimo, COALESCE(sum(l.cantidad), 0) AS existencia
              FROM inv_productos p
              LEFT JOIN inv_lotes l ON l.producto_id = p.id
             WHERE p.activo AND p.minimo IS NOT NULL AND p.minimo > 0
             GROUP BY p.id, p.minimo
          ) x WHERE x.existencia < x.minimo) AS bajo_minimo,
         -- vencimiento_efectivo y no vencimiento: ver la nota de
         -- inicio.routes.ts. Un lote abierto vence antes.
         (SELECT count(*)::int FROM inv_lotes
           WHERE cantidad > 0 AND vencimiento_efectivo IS NOT NULL
             AND vencimiento_efectivo <= CURRENT_DATE + 60) AS por_vencer_60,
         (SELECT count(*)::int FROM inv_ajustes WHERE estado = 'pendiente')
           AS ajustes_pendientes`
    );
    res.json(r.rows[0]);
  } catch (err) {
    fallo(res, err, "GET /inventario/resumen");
  }
});

// ---------------------------------------------------------------------
// EL MINIMO POR BODEGA Y «REPONER DESDE» (cola C, punto 20)
// ---------------------------------------------------------------------
//
// Leer es de todo el personal: quien atiende el quirofano tiene que
// poder ver que le falta y de donde sacarlo. ESCRIBIR el minimo es
// decidir cuanto inventario inmovilizado quiere la clinica en cada
// lugar, asi que pide el permiso de inventario.
inventarioRouter.get("/minimos-bodega", async (req, res) => {
  try {
    res.json({
      minimos: await minimosPorBodega(req.db!, {
        bodegaId: (req.query.bodega as string) || undefined,
        productoId: (req.query.producto as string) || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/minimos-bodega");
  }
});

inventarioRouter.put("/minimos-bodega", async (req, res) => {
  const { productoId, bodegaId, minimo } = req.body as {
    productoId?: string;
    bodegaId?: string;
    minimo?: number | null;
  };
  if (!productoId || !bodegaId) {
    return res.status(400).json({ error: "Hacen falta el producto y la bodega." });
  }
  try {
    await fijarMinimoDeBodega(req.db!, req.auth!.tenantId!, {
      productoId,
      bodegaId,
      // `null` BORRA el control; cero significa «aca no hace falta
      // tener». Son dos cosas distintas, ver `fijarMinimoDeBodega`.
      minimo: minimo === null || minimo === undefined ? null : Number(minimo),
      personaId: req.auth!.userId ?? null,
    });
    res.json({ guardado: true });
  } catch (err) {
    fallo(res, err, "PUT /inventario/minimos-bodega");
  }
});

/**
 * QUE SE PUEDE REPONER MOVIENDO, SIN COMPRAR.
 *
 * Es la respuesta a «el quirofano no tiene gasas» cuando hay cuatro
 * paquetes en la farmacia: no se compra, se camina quince metros.
 */
inventarioRouter.get("/sugerencias-traslado", async (req, res) => {
  try {
    res.json({ sugerencias: await sugerenciasDeTraslado(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /inventario/sugerencias-traslado");
  }
});

inventarioRouter.get("/alertas", async (req, res) => {
  try {
    res.json(await alertasDeInventario(req.db!));
  } catch (err) {
    fallo(res, err, "GET /inventario/alertas");
  }
});

// =====================================================================
// AJUSTES
// =====================================================================
inventarioRouter.get("/ajustes", async (req, res) => {
  const estado = String(req.query.estado ?? "").trim();
  const valores: unknown[] = [];
  let where = "1=1";
  if (estado) {
    valores.push(estado);
    where = `a.estado = $1`;
  }
  const r = await req.db!.query(
    `SELECT a.*, m.nombre AS motivo_nombre,
            ps.nombre AS solicitado_por_nombre, pa.nombre AS aprobado_por_nombre,
            (SELECT count(*) FROM inv_ajuste_lineas al WHERE al.ajuste_id = a.id)::int AS lineas
       FROM inv_ajustes a
       JOIN inv_motivos m ON m.codigo = a.motivo
       LEFT JOIN personas ps ON ps.id = a.solicitado_por
       LEFT JOIN personas pa ON pa.id = a.aprobado_por
      WHERE ${where}
      ORDER BY a.solicitado_en DESC LIMIT 200`,
    valores
  );
  // El CONTADOR de pendientes viaja con el listado y no en un endpoint
  // aparte: el badge del catálogo y esta pantalla tienen que decir el
  // mismo número, y dos consultas distintas se desincronizan.
  const pendientes = await req.db!.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inv_ajustes WHERE estado = 'pendiente'`
  );
  res.json({ ajustes: r.rows, pendientes: Number(pendientes.rows[0].n) });
});

inventarioRouter.post("/ajustes", async (req, res) => {
  try {
    const r = await solicitarAjuste(req.db!, req.auth!.tenantId!, {
      ...req.body,
      solicitadoPor: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /inventario/ajustes");
  }
});

/**
 * EL AJUSTE QUE VIENE DE UNA TOMA FÍSICA SE APRUEBA CON EL OTRO PERMISO.
 *
 * `inventario.ajustar` quedó siendo «ajustar fuera de un conteo» —la
 * merma, el vencido, el frasco quebrado—, que farmacia necesita todos
 * los días. Dar por buena una toma física entera es otra cosa, y es del
 * administrador: migración 331.
 *
 * Se resuelve acá y no con un `exigirPermiso` fijo porque depende del
 * ajuste, no de la ruta: el mismo endpoint sirve a los dos casos.
 * Devuelve `true` cuando se puede seguir.
 */
async function puedeDecidirSobreEsteAjuste(req: Request, res: Response): Promise<boolean> {
  const r = await req.db!.query<{ conteo_id: string | null }>(
    `SELECT conteo_id FROM inv_ajustes WHERE id = $1`,
    [req.params.id]
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "No existe ese ajuste." });
    return false;
  }
  if (r.rows[0].conteo_id && !req.auth!.permisos?.has("inventario.conteo_cerrar")) {
    res.status(403).json({
      error:
        "Este ajuste viene de una toma física. Cerrarla y aprobar su ajuste es del administrador de la clínica.",
    });
    return false;
  }
  return true;
}

inventarioRouter.post("/ajustes/:id/aprobar", exigirPermiso("inventario.ajustar"), async (req, res) => {
  try {
    if (!(await puedeDecidirSobreEsteAjuste(req, res))) return;
    await aprobarAjuste(req.db!, req.auth!.tenantId!, req.params.id, req.auth!.userId!);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /inventario/ajustes/:id/aprobar");
  }
});

inventarioRouter.post("/ajustes/:id/rechazar", exigirPermiso("inventario.ajustar"), async (req, res) => {
  try {
    if (!(await puedeDecidirSobreEsteAjuste(req, res))) return;
    await rechazarAjuste(req.db!, req.params.id, req.auth!.userId!);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /inventario/ajustes/:id/rechazar");
  }
});

// =====================================================================
// SERVICIOS Y SU RECETA DE INSUMOS
// =====================================================================
inventarioRouter.get("/servicios", async (req, res) => {
  // EL FILTRO POR ESTADO, con `activos` por omisión: la pantalla de
  // trabajo no tiene por qué mostrar lo que la clínica dio de baja,
  // pero tiene que poder verlo. Antes no había forma: el listado traía
  // `WHERE s.activo` y punto, así que un servicio desactivado
  // desaparecía del sistema sin manera de recuperarlo.
  const estado = String(req.query.estado ?? "activos");
  const filtroEstado =
    estado === "todos" ? "TRUE" : estado === "inactivos" ? "NOT s.activo" : "s.activo";
  const r = await req.db!.query(
    `SELECT s.*,
            COALESCE((
              SELECT sum(si.cantidad * pr.factor * COALESCE(
                       (SELECT avg(l.costo_unitario) FROM inv_lotes l
                         WHERE l.producto_id = pr.producto_id AND l.cantidad > 0), 0))
                FROM inv_servicio_insumos si
                JOIN inv_presentaciones pr ON pr.id = si.presentacion_id
               WHERE si.servicio_id = s.id
            ), 0)::text AS costo_insumos,
            (SELECT nombre FROM inv_servicios x WHERE x.id = s.reemplazado_por_id)
              AS reemplazado_por,
            -- CUÁNTAS VECES SE COBRÓ EN LOS ÚLTIMOS NOVENTA DÍAS.
            --
            -- Es lo que ordena el selector de la atención cuando todavía
            -- no se escribió nada: una clínica usa veinte servicios todos
            -- los días y los otros ciento setenta una vez al mes. Sin
            -- esto, «Agregar un servicio» abre en orden alfabético y la
            -- consulta general queda en la mitad de la lista.
            --
            -- Noventa días y no «siempre»: lo que se usaba hace dos años
            -- no es lo que se usa hoy, y el catálogo importado arrastra
            -- servicios que ya nadie cobra.
            (SELECT count(*) FROM vta_cargos vc
              WHERE vc.servicio_id = s.id
                AND vc.creado_en >= now() - interval '90 days')::int AS usos
       FROM inv_servicios s
      WHERE ${filtroEstado} ORDER BY s.nombre`
  );
  res.json({ servicios: r.rows });
});

inventarioRouter.get("/servicios/:id", async (req, res) => {
  const s = await req.db!.query(`SELECT * FROM inv_servicios WHERE id = $1`, [req.params.id]);
  if (s.rows.length === 0) return res.status(404).json({ error: "No existe ese servicio." });
  // CADA INSUMO VIAJA CON SU COSTO. La pantalla mostraba cantidad y
  // presentacion, y el costo total del servicio salia en otro lado: para
  // saber cual de los insumos era el caro --o cual no tiene costo-- habia
  // que salir a buscarlo. El costo sale de `ultimoCostoConocido`, la
  // MISMA definicion que usa `CTE_COSTO_RECETA` para el total; si fueran
  // dos consultas distintas, la suma de las lineas no cuadraria con el
  // total y nadie entenderia por que.
  const insumos = await req.db!.query(
    `SELECT si.id, si.cantidad, si.presentacion_id, pr.nombre AS presentacion,
            pr.factor, p.id AS producto_id, p.nombre AS producto, p.unidad_base,
            cu.costo::text AS costo_unidad_base,
            (si.cantidad * pr.factor * cu.costo)::numeric(14,4)::text AS costo_linea
       FROM inv_servicio_insumos si
       JOIN inv_presentaciones pr ON pr.id = si.presentacion_id
       JOIN inv_productos p ON p.id = pr.producto_id
       ${ultimoCostoConocido("pr.producto_id", "si.tenant_id")}
      WHERE si.servicio_id = $1 ORDER BY p.nombre`,
    [req.params.id]
  );
  // EL DETALLE TRAE DÓNDE SE USA Y EL HISTORIAL DE PRECIOS, porque el
  // formulario tiene que poder avisar ANTES de guardar: «está en 2
  // paquetes del catálogo y en 5 vendidos». Un aviso después del cambio
  // no sirve para decidir.
  const uso = await dondeSeUsa(req.db!, req.auth!.tenantId!, req.params.id);
  const precios = await historialDePrecios(req.db!, req.auth!.tenantId!, req.params.id);
  res.json({ servicio: s.rows[0], insumos: insumos.rows, uso, historialPrecios: precios });
});

// ---------------------------------------------------------------------
// EDITAR UN SERVICIO (ajustes del 2026-12-01)
//
// Hasta hoy no existía: un servicio se creaba y no se podía tocar. Para
// corregir un error de tipeo había que crear otro, y de ahí salen los
// duplicados que el catálogo ya tiene.
// ---------------------------------------------------------------------
inventarioRouter.patch(
  "/servicios/:id",
  exigirPermiso("catalogo.editar"),
  async (req, res) => {
    const b = req.body ?? {};
    try {
      const r = await editarServicio(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        {
          codigo: b.codigo,
          nombre: b.nombre,
          lineaNegocio: b.lineaNegocio,
          especialidad: b.especialidad ?? null,
          codigoCabys: b.codigoCabys ?? null,
          codigoTarifaIva: b.codigoTarifaIva ?? null,
          precio: b.precio,
          duracionMin: b.duracionMin ?? null,
          descripcion: b.descripcion ?? null,
          activo: b.activo,
          descuentoMaximoPct: b.descuentoMaximoPct ?? null,
        },
        { ajustarListasPct: b.ajustarListasPct === true }
      );
      res.json(r);
    } catch (err) {
      if (err instanceof ServicioInvalido) return res.status(400).json({ error: err.message });
      fallo(res, err, "PATCH /inventario/servicios/:id");
    }
  }
);

inventarioRouter.get("/servicios-duplicados", async (req, res) => {
  res.json({ pares: await duplicados(req.db!, req.auth!.tenantId!) });
});

/**
 * «No son duplicados»: la decisión se guarda y el grupo no se vuelve a
 * sugerir. Exige el permiso de editar el catálogo, igual que unificar:
 * las dos son decisiones sobre qué es el catálogo.
 */
inventarioRouter.post(
  "/servicios-duplicados/descartar",
  exigirPermiso("catalogo.editar"),
  async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (ids.length < 2) {
      return res.status(400).json({ error: "Hacen falta al menos dos servicios." });
    }
    try {
      const n = await descartarDuplicado(
        req.db!,
        req.auth!.tenantId!,
        ids,
        req.auth!.userId ?? null,
        typeof req.body?.motivo === "string" ? req.body.motivo : undefined
      );
      res.json({ parejasDescartadas: n });
    } catch (err) {
      console.error("POST /inventario/servicios-duplicados/descartar", err);
      res.status(500).json({ error: "No se pudo guardar la decisión." });
    }
  }
);

inventarioRouter.post(
  "/servicios/unificar",
  exigirPermiso("catalogo.editar"),
  async (req, res) => {
    const b = req.body ?? {};
    try {
      const r = await unificarServicios(req.db!, req.auth!.tenantId!, {
        sobrevivienteId: b.sobrevivienteId,
        absorbidoId: b.absorbidoId,
        motivo: b.motivo,
        personaId: req.auth!.userId,
      });
      res.json(r);
    } catch (err) {
      if (err instanceof ServicioInvalido) return res.status(400).json({ error: err.message });
      fallo(res, err, "POST /inventario/servicios/unificar");
    }
  }
);

// CREAR UN SERVICIO NO PEDÍA NINGÚN PERMISO. Lo encontré relevando esta
// pantalla: cualquiera con sesión en la clínica podía agregar un
// servicio al catálogo y ponerle precio. Ahora pide `catalogo.editar`,
// el mismo que gobierna los demás catálogos.
inventarioRouter.post("/servicios", exigirPermiso("catalogo.editar"), async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, especialidad,
                                  codigo_cabys, codigo_tarifa_iva, precio, duracion_min,
                                  descripcion)
       VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,0),$9,$10) RETURNING id`,
      [
        req.auth!.tenantId, b.codigo, b.nombre, b.lineaNegocio, b.especialidad ?? null,
        b.codigoCabys ?? null, b.codigoTarifaIva ?? null, b.precio, b.duracionMin ?? null,
        b.descripcion ?? null,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/servicios");
  }
});

inventarioRouter.post("/servicios/:id/insumos", async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (servicio_id, presentacion_id) DO UPDATE SET cantidad = EXCLUDED.cantidad
       RETURNING id`,
      [req.auth!.tenantId, req.params.id, b.presentacionId, b.cantidad]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/servicios/:id/insumos");
  }
});

inventarioRouter.delete("/servicios/:servicioId/insumos/:id", async (req, res) => {
  await req.db!.query(`DELETE FROM inv_servicio_insumos WHERE id = $1 AND servicio_id = $2`, [
    req.params.id,
    req.params.servicioId,
  ]);
  res.status(204).end();
});

// =====================================================================
// PROVEEDORES Y COMPRAS
// =====================================================================
inventarioRouter.get("/proveedores", async (req, res) => {
  const r = await req.db!.query(
    `SELECT * FROM inv_proveedores WHERE activo ORDER BY nombre`
  );
  res.json({ proveedores: r.rows });
});

inventarioRouter.post("/proveedores", async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO inv_proveedores (tenant_id, nombre, tipo_identificacion, numero_identificacion,
                                    contacto_nombre, contacto_telefono, contacto_email,
                                    condiciones_pago, dias_entrega)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,3)) RETURNING id`,
      [
        req.auth!.tenantId, b.nombre, b.tipoIdentificacion ?? null, b.numeroIdentificacion ?? null,
        b.contactoNombre ?? null, b.contactoTelefono ?? null, b.contactoEmail ?? null,
        b.condicionesPago ?? null, b.diasEntrega,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /inventario/proveedores");
  }
});

inventarioRouter.post("/proveedores/:id/productos", async (req, res) => {
  const b = req.body ?? {};
  try {
    await req.db!.query(
      `INSERT INTO inv_proveedor_productos (tenant_id, proveedor_id, producto_id,
                                            presentacion_compra_id, ultimo_costo)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (proveedor_id, producto_id) DO UPDATE SET
         presentacion_compra_id = EXCLUDED.presentacion_compra_id,
         ultimo_costo = EXCLUDED.ultimo_costo, actualizado_en = now()`,
      [req.auth!.tenantId, req.params.id, b.productoId, b.presentacionCompraId, b.ultimoCosto ?? null]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /inventario/proveedores/:id/productos");
  }
});

inventarioRouter.get("/proveedores/:id/orden-sugerida", async (req, res) => {
  try {
    res.json({ lineas: await sugerirOrden(req.db!, req.auth!.tenantId!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /inventario/proveedores/:id/orden-sugerida");
  }
});

inventarioRouter.get("/ordenes", async (req, res) => {
  const estado = String(req.query.estado ?? "").trim();
  const valores: unknown[] = [];
  let where = "1=1";
  if (estado) {
    valores.push(estado);
    where = "o.estado = $1";
  }
  const r = await req.db!.query(
    `SELECT o.*, pr.nombre AS proveedor, b.nombre AS bodega,
            (SELECT count(*) FROM inv_orden_compra_lineas ol WHERE ol.orden_id = o.id)::int AS lineas
       FROM inv_ordenes_compra o
       JOIN inv_proveedores pr ON pr.id = o.proveedor_id
       JOIN inv_bodegas b ON b.id = o.bodega_id
      WHERE ${where}
      ORDER BY o.numero DESC LIMIT 200`,
    valores
  );
  res.json({ ordenes: r.rows });
});

inventarioRouter.get("/ordenes/:id", async (req, res) => {
  const o = await req.db!.query(
    `SELECT o.*, pr.nombre AS proveedor, b.nombre AS bodega
       FROM inv_ordenes_compra o
       JOIN inv_proveedores pr ON pr.id = o.proveedor_id
       JOIN inv_bodegas b ON b.id = o.bodega_id
      WHERE o.id = $1`,
    [req.params.id]
  );
  if (o.rows.length === 0) return res.status(404).json({ error: "No existe esa orden." });
  const lineas = await req.db!.query(
    `SELECT ol.*, p.nombre AS producto, p.unidad_base, pres.nombre AS presentacion, pres.factor
       FROM inv_orden_compra_lineas ol
       JOIN inv_productos p ON p.id = ol.producto_id
       JOIN inv_presentaciones pres ON pres.id = ol.presentacion_id
      WHERE ol.orden_id = $1 ORDER BY p.nombre`,
    [req.params.id]
  );
  res.json({ orden: o.rows[0], lineas: lineas.rows });
});

inventarioRouter.post("/ordenes", async (req, res) => {
  try {
    const r = await crearOrden(req.db!, req.auth!.tenantId!, {
      ...req.body,
      creadoPor: req.auth!.userId,
    });
    await anotarEnHistorial(req.db!, req.auth!.tenantId!, {
      ordenId: r.id,
      accion: "creada",
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /inventario/ordenes");
  }
});

inventarioRouter.post("/ordenes/:id/estado", async (req, res) => {
  const estado = String(req.body?.estado ?? "");
  // CANCELAR SALIÓ DE ACÁ: pide motivo y tiene su propia ruta. Dejarla
  // en la lista de «cambiar el estado» era lo que permitía cancelar una
  // orden sin decir por qué.
  if (!["aprobada", "enviada"].includes(estado)) {
    return res.status(400).json({
      error:
        "Desde acá una orden se aprueba o se envía. Recibirla y cancelarla tienen su propio camino.",
    });
  }
  try {
    await req.db!.query(
      `UPDATE inv_ordenes_compra
          SET estado = $2::varchar, enviada_en = CASE WHEN $2::varchar = 'enviada' THEN now() ELSE enviada_en END
        WHERE id = $1`,
      [req.params.id, estado]
    );
    await anotarEnHistorial(req.db!, req.auth!.tenantId!, {
      ordenId: req.params.id,
      accion: estado === "enviada" ? "enviada" : "aprobada",
      personaId: req.auth!.userId,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /inventario/ordenes/:id/estado");
  }
});

// ---------------------------------------------------------------------
// LA ORDEN LA ARMA LA CLÍNICA (sección 5 del prompt del 1 de diciembre)
// ---------------------------------------------------------------------

inventarioRouter.put("/ordenes/:id/lineas", async (req, res) => {
  try {
    const r = await editarOrden(req.db!, req.auth!.tenantId!, req.params.id, {
      lineas: req.body?.lineas ?? [],
      motivo: req.body?.motivo ?? null,
      personaId: req.auth!.userId,
    });
    res.json(r);
  } catch (err) {
    if (err instanceof OrdenNoEditable) {
      return res.status(409).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "PUT /inventario/ordenes/:id/lineas");
  }
});

inventarioRouter.post("/ordenes/lineas/:lineaId/proveedor", async (req, res) => {
  try {
    if (!req.body?.proveedorId) {
      return res.status(400).json({ error: "Falta a qué proveedor pasa la línea." });
    }
    const r = await moverLineaDeProveedor(req.db!, req.auth!.tenantId!, {
      lineaId: req.params.lineaId,
      proveedorDestinoId: req.body.proveedorId,
      personaId: req.auth!.userId,
    });
    res.json(r);
  } catch (err) {
    if (err instanceof OrdenNoEditable) {
      return res.status(409).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "POST /inventario/ordenes/lineas/:lineaId/proveedor");
  }
});

inventarioRouter.post("/ordenes/:id/cancelar", async (req, res) => {
  try {
    await cancelarOrden(req.db!, req.auth!.tenantId!, req.params.id, {
      motivo: String(req.body?.motivo ?? ""),
      personaId: req.auth!.userId,
    });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof OrdenNoEditable) {
      return res.status(409).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "POST /inventario/ordenes/:id/cancelar");
  }
});

inventarioRouter.post("/ordenes/:id/duplicar", async (req, res) => {
  try {
    res.status(201).json(
      await duplicarOrden(req.db!, req.auth!.tenantId!, req.params.id, req.auth!.userId)
    );
  } catch (err) {
    if (err instanceof OrdenNoEditable) {
      return res.status(409).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "POST /inventario/ordenes/:id/duplicar");
  }
});

inventarioRouter.get("/ordenes/:id/historial", async (req, res) => {
  try {
    res.json({ historial: await historialDeOrden(req.db!, req.auth!.tenantId!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /inventario/ordenes/:id/historial");
  }
});

// Buscar un producto para comprarlo: devuelve la PRESENTACIÓN de compra
// y el último costo pagado. La consulta vive en el módulo para que el
// verificador pueda llamarla; ver `inventario/buscarParaComprar.ts`.
inventarioRouter.get("/productos-para-comprar", async (req, res) => {
  try {
    const productos = await buscarProductosParaComprar(req.db!, String(req.query.q ?? ""));
    res.json({ productos });
  } catch (err) {
    fallo(res, err, "GET /inventario/productos-para-comprar");
  }
});

// ---------------------------------------------------------------------
// LA COMPRA DE URGENCIA, EN UN SOLO PASO
// ---------------------------------------------------------------------
//
// Sin orden previa y sin comprobante electrónico: el tiquete de papel
// de la agroveterinaria de la esquina. Ver `compraDirecta.ts`.
inventarioRouter.post("/compras-directas", async (req, res) => {
  try {
    const b = req.body ?? {};
    if (!b.proveedorId || !b.bodegaId) {
      return res.status(400).json({ error: "Hay que decir a quién se le compró y a qué bodega entra." });
    }
    const r = await registrarCompraDirecta(req.db!, req.auth!.tenantId!, {
      proveedorId: b.proveedorId,
      bodegaId: b.bodegaId,
      documento: String(b.documento ?? ""),
      // EL DÍA DE LA CLÍNICA, no el de UTC: después de las 6 de la
      // tarde en Costa Rica, `toISOString()` ya dice mañana y la compra
      // de la noche quedaba fechada al día siguiente.
      fecha: b.fecha ?? fechaHoyEnZona(req.auth!.zonaHoraria),
      lineas: b.lineas ?? [],
      adjuntoId: b.adjuntoId ?? null,
      vencimiento: b.vencimiento ?? null,
      moneda: b.moneda ?? "CRC",
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    if (err instanceof CompraDirectaInvalida) {
      return res.status(400).json({ error: err.message });
    }
    fallo(res, err, "POST /inventario/compras-directas");
  }
});

inventarioRouter.post("/ordenes/:id/recibir", async (req, res) => {
  try {
    const r = await recibirOrden(req.db!, req.auth!.tenantId!, req.params.id, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "POST /inventario/ordenes/:id/recibir");
  }
});

inventarioRouter.post("/devoluciones-proveedor", async (req, res) => {
  try {
    const r = await devolverAProveedor(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json({ movimientos: r });
  } catch (err) {
    fallo(res, err, "POST /inventario/devoluciones-proveedor");
  }
});

// =====================================================================
// CONTEOS
// =====================================================================
inventarioRouter.get("/conteos", async (req, res) => {
  const r = await req.db!.query(
    `SELECT c.*, b.nombre AS bodega,
            (SELECT count(*) FROM inv_conteo_lineas cl WHERE cl.conteo_id = c.id)::int AS lineas,
            (SELECT count(*) FROM inv_conteo_lineas cl
              WHERE cl.conteo_id = c.id AND cl.cantidad_contada_base IS NOT NULL)::int AS contadas
       FROM inv_conteos c JOIN inv_bodegas b ON b.id = c.bodega_id
      ORDER BY c.creado_en DESC LIMIT 100`
  );
  res.json({ conteos: r.rows });
});

// VA ANTES DE `/conteos/:id` POR EL ORDEN DE RUTAS DE EXPRESS: con el
// orden al reves, «grupos» se leeria como un id de conteo y la lista
// nunca llegaria. Es el mismo cuidado que en expediente.routes.ts.
// QUÉ GRUPOS SE PUEDEN CONTAR, con cuántos productos tiene cada uno.
//
// Es lo que llena la lista de «Contar un grupo». Antes el valor del grupo
// se ESCRIBÍA A MANO, y quien cuenta no tiene por qué saber que la línea
// se llama `pet_shop` ni adivinar cómo se tecleó una categoría.
inventarioRouter.get("/conteos/grupos", async (req, res) => {
  try {
    res.json({
      grupos: await gruposParaContar(
        req.db!,
        req.auth!.tenantId!,
        typeof req.query.bodega === "string" ? req.query.bodega : undefined
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/conteos/grupos");
  }
});

// EL DETALLE DEL CONTEO, FILTRADO (21/12). Medicavet tiene 1 409
// productos: sin filtros ni buscador, la pantalla era una lista que nadie
// podía recorrer con la caja en la mano. El filtrado y el avance se
// resuelven en la base --ver `conteoConsulta.ts`-- porque el avance tiene
// que contar TODAS las líneas, no las que la pantalla haya cargado.
inventarioRouter.get("/conteos/:id", async (req, res) => {
  const c = await req.db!.query(`SELECT * FROM inv_conteos WHERE id = $1`, [req.params.id]);
  if (c.rows.length === 0) return res.status(404).json({ error: "No existe ese conteo." });
  const datos = await lineasDelConteo(req.db!, req.auth!.tenantId!, req.params.id, {
    q: typeof req.query.q === "string" ? req.query.q : undefined,
    lineaNegocio: typeof req.query.linea === "string" ? req.query.linea : undefined,
    categoria: typeof req.query.categoria === "string" ? req.query.categoria : undefined,
    estado: typeof req.query.estado === "string" ? req.query.estado : undefined,
    personaId: req.auth!.userId,
    limite: req.query.limite ? Number(req.query.limite) : undefined,
    // REVISAR LAS DIFERENCIAS DESTAPA EL NÚMERO DEL SISTEMA, aunque la
    // clínica cuente a ciegas: es el momento en que hay que compararlos
    // para decidir el ajuste.
    revisando: req.query.revisando === "true" || req.query.estado === "con_diferencia",
  });
  const lineas = { rows: datos.lineas };
  // Las presentaciones de los productos del conteo, para poder anotar
  // "2 cajas" en vez de obligar a multiplicar por 20 de cabeza. La
  // conversión a unidad base la hace `anotarConteo`, no la pantalla.
  const presentaciones = await req.db!.query(
    `SELECT pr.id, pr.producto_id, pr.nombre, pr.factor
       FROM inv_presentaciones pr
      WHERE pr.activo
        AND pr.producto_id IN (SELECT producto_id FROM inv_conteo_lineas WHERE conteo_id = $1)
      ORDER BY pr.factor DESC`,
    [req.params.id]
  );
  res.json({
    conteo: c.rows[0],
    lineas: lineas.rows,
    presentaciones: presentaciones.rows,
    avance: datos.avance,
    aCiegas: datos.aCiegas,
    mostradas: datos.mostradas,
    encontradas: datos.encontradas,
    tope: datos.tope,
  });
});

inventarioRouter.post("/conteos", exigirPermiso("inventario.contar"), async (req, res) => {
  try {
    const r = await abrirConteo(req.db!, req.auth!.tenantId!, {
      ...req.body,
      creadoPor: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /inventario/conteos");
  }
});

inventarioRouter.put(
  "/conteos/:id/lineas/:lineaId",
  exigirPermiso("inventario.contar"),
  async (req, res) => {
    try {
      const r = await anotarConteo(req.db!, req.params.id, req.params.lineaId, {
        ...req.body,
        // QUIÉN CONTÓ sale de la sesión, nunca del cuerpo: si viniera del
        // navegador, «contados por mí» sería lo que cada quien diga que es.
        personaId: req.auth!.userId,
      });
      res.json(r);
    } catch (err) {
      fallo(res, err, "PUT /inventario/conteos/:id/lineas/:lineaId");
    }
  }
);

// --- LA PLANILLA DEL CONTEO (punto 24, §2) ---------------------------

inventarioRouter.get("/conteos/:id/planilla.xlsx", async (req, res) => {
  try {
    const xlsx = await planillaDeConteo(req.db!, req.auth!.tenantId!, req.params.id, {
      usuario: req.auth!.userId,
      zonaHoraria: req.auth!.zonaHoraria,
      // LOS MISMOS FILTROS DE LA PANTALLA: quien eligió «solo farmacia, lo
      // que falta» y descarga espera esa planilla, no las 1 409 filas.
      filtros: {
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        lineaNegocio: typeof req.query.linea === "string" ? req.query.linea : undefined,
        categoria: typeof req.query.categoria === "string" ? req.query.categoria : undefined,
        estado: typeof req.query.estado === "string" ? req.query.estado : undefined,
        personaId: req.auth!.userId,
      },
    });
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="planilla-de-conteo.xlsx"`);
    res.end(xlsx);
  } catch (err) {
    fallo(res, err, "GET /inventario/conteos/:id/planilla.xlsx");
  }
});

/**
 * La planilla llena.
 *
 * `memoryStorage` y un tope de 5 MB: una planilla de mil líneas pesa
 * unos 60 KB, y lo que llegue por encima de eso no es una planilla de
 * conteo. No se guarda en disco porque no hace falta guardarla: lo que
 * importa queda en las líneas del conteo.
 */
const subirPlanilla = subidaEnMemoria({
  limits: { fileSize: 5 * 1024 * 1024 },
});

inventarioRouter.post("/conteos/:id/planilla", exigirPermiso("inventario.contar"), (req, res) => {
  subirPlanilla.single("planilla")(req, res, async (err: unknown) => {
    try {
      if (err) {
        return res.status(400).json({
          error:
            "No pude recibir el archivo. Tiene que ser el .xlsx de la planilla y pesar menos de 5 MB.",
        });
      }
      const archivo = (req as unknown as { file?: { buffer: Buffer } }).file;
      if (!archivo) return res.status(400).json({ error: "No vino ningún archivo." });
      res.json(
        await cargarPlanillaDeConteo(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          archivo.buffer,
          // Subir la planilla es contar: queda con nombre, como teclear.
          { personaId: req.auth!.userId }
        )
      );
    } catch (e) {
      fallo(res, e, "POST /inventario/conteos/:id/planilla");
    }
  });
});

inventarioRouter.post(
  "/conteos/:id/cerrar",
  exigirPermiso("inventario.conteo_cerrar"),
  async (req, res) => {
    try {
      const r = await cerrarConteo(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.auth!.userId
      );
      res.json(r);
    } catch (err) {
      fallo(res, err, "POST /inventario/conteos/:id/cerrar");
    }
  }
);

// =====================================================================
// IMPORTACIÓN
// =====================================================================
// ---------------------------------------------------------------------
// CLASIFICACIÓN CLÍNICA DEL CATÁLOGO — defecto del 2026-11-27, punto 3.
//
// `tipo_clinico` decide en qué acción de la atención aparece cada
// producto, y la migración 115 lo dejó en NULL en 1.782 de 1.787. Sin
// una forma de clasificar en lote, la única salida era abrir 891 fichas.
// ---------------------------------------------------------------------

/** El número del indicador: «Productos sin clasificar: N». */
inventarioRouter.get("/sin-clasificar/cuantos", async (req, res) => {
  try {
    res.json({ cuantos: await cuantosSinClasificar(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /inventario/sin-clasificar/cuántos");
  }
});

inventarioRouter.get("/sin-clasificar", async (req, res) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const datos = await productosSinClasificar(req.db!, req.auth!.tenantId!, {
      categoria: q.categoria || undefined,
      familiaId: q.familia || undefined,
      busqueda: q.q || undefined,
      limite: q.limite ? Number(q.limite) : undefined,
    });
    res.json({
      ...datos,
      categorias: await categoriasSinClasificar(req.db!, req.auth!.tenantId!),
      tipos: TIPOS_CLINICOS.map((t) => ({ valor: t, etiqueta: ETIQUETA_TIPO_CLINICO[t] })),
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/sin-clasificar");
  }
});

// Clasificar: uno o muchos, por el mismo camino. La pantalla de la
// receta manda un id; la herramienta masiva manda cien.
inventarioRouter.post(
  "/clasificar",
  exigirPermiso("catalogo.editar"),
  async (req, res) => {
    try {
      const { productoIds, tipo, pisarExistente } = req.body as {
        productoIds?: string[];
        tipo?: TipoClinicoProducto;
        pisarExistente?: boolean;
      };
      const cambiados = await clasificarEnLote(
        req.db!,
        req.auth!.tenantId!,
        productoIds ?? [],
        tipo as TipoClinicoProducto,
        { pisarExistente: Boolean(pisarExistente) }
      );
      res.json({ cambiados, quedan: await cuantosSinClasificar(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      if (err instanceof ClasificacionInvalida) {
        return res.status(400).json({ error: err.message });
      }
      fallo(res, err, "POST /inventario/clasificar");
    }
  }
);

inventarioRouter.get("/importacion/plantilla", (_req, res) => {
  // La plantilla se entrega como CSV y no como .xlsx: el analizador lee
  // .xlsx, pero generar uno acá exigiría una librería de ESCRITURA que
  // el proyecto no tiene, y un CSV se abre en Excel y se guarda como
  // .xlsx en dos clics. Queda dicho en vez de arrastrar 135 paquetes.
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="plantilla-inventario.csv"');
  // Con la columna opcional incluida: quien arranca de la plantilla se
  // entera de que el tipo clínico se puede traer desde acá, en vez de
  // clasificar 891 productos después.
  res.send([...COLUMNAS_PLANTILLA, ...COLUMNAS_OPCIONALES].join(",") + "\n");
});

inventarioRouter.post(
  "/importacion/analizar",
  exigirPermiso("catalogo.editar"),
  subir.single("planilla"),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Falta la planilla." });
    const temporal = path.join(os.tmpdir(), `inv-import-${Date.now()}.xlsx`);
    try {
      fs.writeFileSync(temporal, req.file.buffer);
      res.json(await analizarImportacion(req.db!, temporal));
    } catch (err) {
      fallo(res, err, "POST /inventario/importación/analizar");
    } finally {
      fs.rmSync(temporal, { force: true });
    }
  }
);

inventarioRouter.post(
  "/importacion/cargar",
  exigirPermiso("catalogo.editar"),
  subir.single("planilla"),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Falta la planilla." });
    const bodegaId = String(req.body?.bodegaId ?? "");
    if (!bodegaId) return res.status(400).json({ error: "Falta a qué bodega entra el inventario." });

    const temporal = path.join(os.tmpdir(), `inv-import-${Date.now()}.xlsx`);
    try {
      fs.writeFileSync(temporal, req.file.buffer);
      const analisis = await analizarImportacion(req.db!, temporal);
      // La transacción la abrió `withTenantClient`: si algo falla, la
      // carga entera se deshace. Eso es lo que la hace atómica.
      const r = await importarInventario(
        req.db!,
        req.auth!.tenantId!,
        analisis,
        bodegaId,
        req.auth!.userId
      );
      res.json(r);
    } catch (err) {
      fallo(res, err, "POST /inventario/importación/cargar");
    } finally {
      fs.rmSync(temporal, { force: true });
    }
  }
);

// =====================================================================
// PARÁMETROS
// =====================================================================
inventarioRouter.get("/parametros", async (req, res) => {
  const r = await req.db!.query(`SELECT * FROM inv_parametros WHERE tenant_id = $1`, [
    req.auth!.tenantId,
  ]);
  res.json({
    parametros: r.rows[0] ?? {
      tenant_id: req.auth!.tenantId,
      umbral_aprobacion_ajuste: "10000",
      dias_stock_seguridad: 7,
    },
  });
});

inventarioRouter.put("/parametros", exigirPermiso("clinica.configurar"), async (req, res) => {
  const b = req.body ?? {};
  try {
    await req.db!.query(
      `INSERT INTO inv_parametros (tenant_id, umbral_aprobacion_ajuste, dias_stock_seguridad)
       VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id) DO UPDATE SET
         umbral_aprobacion_ajuste = EXCLUDED.umbral_aprobacion_ajuste,
         dias_stock_seguridad = EXCLUDED.dias_stock_seguridad,
         actualizado_en = now()`,
      [req.auth!.tenantId, b.umbralAprobacionAjuste ?? 10000, b.diasStockSeguridad ?? 7]
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /inventario/parámetros");
  }
});

// ---------------------------------------------------------------------
// Listas de precio (prompt 06, sección 2).
//
// Consultar la lista vigente lo puede hacer cualquiera del personal —la
// caja necesita saber a qué precio cobrar—, pero CREARLAS, editar
// precios y correr la actualización masiva es solo del administrador:
// un porcentaje aplicado a todo el catálogo mueve el ingreso de la
// clínica, y no es una decisión de mostrador.
// ---------------------------------------------------------------------

inventarioRouter.get("/listas-precio", async (req, res) => {
  try {
    res.json({ listas: await listas(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /inventario/listas-precio");
  }
});

inventarioRouter.post("/listas-precio", exigirPermiso("catalogo.editar"), async (req, res) => {
  try {
    res.status(201).json(await crearLista(req.db!, req.auth!.tenantId!, req.body ?? {}));
  } catch (err) {
    fallo(res, err, "POST /inventario/listas-precio");
  }
});

inventarioRouter.put("/listas-precio/:id", exigirPermiso("catalogo.editar"), async (req, res) => {
  try {
    await editarLista(req.db!, req.auth!.tenantId!, req.params.id, req.body ?? {});
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /inventario/listas-precio/:id");
  }
});

inventarioRouter.get("/listas-precio/:id/items", async (req, res) => {
  try {
    res.json({ items: await itemsDeLista(req.db!, req.auth!.tenantId!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /inventario/listas-precio/:id/items");
  }
});

inventarioRouter.put("/listas-precio/:id/items", exigirPermiso("catalogo.editar"), async (req, res) => {
  const b = req.body ?? {};
  try {
    const precio = b.precio === null || b.precio === "" ? null : Number(b.precio);
    if (precio !== null && !Number.isFinite(precio)) {
      return res.status(400).json({ error: "El precio no es un número." });
    }
    await fijarItem(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      b.presentacionId
        ? { presentacionId: b.presentacionId, precio }
        : { servicioId: b.servicioId, precio }
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /inventario/listas-precio/:id/items");
  }
});

// La vista previa y la aplicación llaman al MISMO cálculo en el módulo
// de dominio. Son dos rutas porque una escribe y la otra no.
inventarioRouter.post("/precios/vista-previa", exigirPermiso("catalogo.editar"), async (req, res) => {
  try {
    res.json(await vistaPreviaMasiva(req.db!, req.auth!.tenantId!, cuerpoMasivo(req.body)));
  } catch (err) {
    fallo(res, err, "POST /inventario/precios/vista-previa");
  }
});

inventarioRouter.post("/precios/aplicar", exigirPermiso("catalogo.editar"), async (req, res) => {
  try {
    res.json(await aplicarMasiva(req.db!, req.auth!.tenantId!, cuerpoMasivo(req.body)));
  } catch (err) {
    fallo(res, err, "POST /inventario/precios/aplicar");
  }
});

function cuerpoMasivo(b: Record<string, unknown> | undefined): AlcanceMasivo {
  const c = b ?? {};
  return {
    destino: c.destino === "lista" ? "lista" : "base",
    listaId: (c.listaId as string) ?? null,
    porcentaje: Number(c.porcentaje),
    lineaNegocio: (c.lineaNegocio as string) || null,
    categoria: (c.categoria as string) || null,
    incluirProductos: c.incluirProductos !== false,
    incluirServicios: c.incluirServicios !== false,
    redondeo: (c.redondeo as AlcanceMasivo["redondeo"]) ?? "colon",
    // LO NUEVO DEL PUNTO 21 (cola C): el alcance acotado a la lista, la
    // seleccion explicita y el margen minimo.
    soloDeLaLista: c.soloDeLaLista === true,
    seleccion: Array.isArray(c.seleccion)
      ? (c.seleccion as Array<{ presentacionId?: string; servicioId?: string }>)
      : undefined,
    // EL MARGEN MINIMO VIENE DE LA PANTALLA Y PUEDE SER null: apagar la
    // proteccion es una decision legitima —liquidar algo por vencer— y
    // es distinto de pedir un minimo de cero.
    margenMinimo:
      c.margenMinimo === null || c.margenMinimo === undefined
        ? null
        : Number(c.margenMinimo),
  };
}

// ---------------------------------------------------------------------
// KARDEX GENERAL Y EXPORTACIÓN
//
// El kardex de un producto ya existía en la ficha. Lo que no había era
// la vista general —"todas las mermas del mes", "qué movió esta
// persona"—, y sin eso la única forma de auditar era entrar producto
// por producto.
//
// La exportación sale del backend con los MISMOS filtros: un archivo
// armado en el navegador exportaría la página que está cargada y nadie
// se daría cuenta.
// ---------------------------------------------------------------------

const COLUMNAS_KARDEX: ColumnaExportable[] = [
  { clave: "creado_en", titulo: "Fecha", tipo: "fecha" },
  { clave: "tipo_nombre", titulo: "Tipo" },
  { clave: "direccion", titulo: "E/S" },
  { clave: "producto", titulo: "Producto" },
  { clave: "cantidad_base", titulo: "Cantidad", tipo: "numero" },
  { clave: "unidad_base", titulo: "Unidad" },
  { clave: "bodega", titulo: "Bodega" },
  { clave: "lote", titulo: "Lote" },
  { clave: "costo_unitario", titulo: "Costo unit.", tipo: "dinero" },
  // EL VALOR Y EL SALDO van tambien al archivo (cola C, punto 19): el
  // kardex que se exporta para cuadrar con el contador es el mismo que
  // se mira en pantalla, y si al archivo le falta el saldo hay que
  // volver a calcularlo en Excel.
  { clave: "valor", titulo: "Valor", tipo: "dinero" },
  { clave: "saldo", titulo: "Saldo", tipo: "numero" },
  { clave: "bodega_par", titulo: "Bodega del traslado" },
  { clave: "motivo", titulo: "Motivo" },
  { clave: "motivo_detalle", titulo: "Detalle" },
  { clave: "persona", titulo: "Persona" },
  { clave: "paciente", titulo: "Paciente" },
];

function filtrosDeKardex(req: Request): FiltrosKardex {
  const q = req.query as Record<string, string | undefined>;
  return {
    productoId: q.producto || undefined,
    tipo: q.tipo || undefined,
    bodegaId: q.bodega || undefined,
    personaId: q.persona || undefined,
    // EL LOTE Y EL ORDEN (cola C, punto 19). Van por la URL como los
    // otros seis: un kardex filtrado se pega en un mensaje y el otro ve
    // lo mismo.
    loteId: q.lote || undefined,
    orden: q.orden === "asc" ? "asc" : "desc",
    desde: q.desde || undefined,
    hasta: q.hasta || undefined,
  };
}

/** Cómo se describieron los filtros, para que el archivo se pueda releer. */
async function textoDeFiltros(req: Request, f: FiltrosKardex): Promise<string> {
  const partes: string[] = [];
  if (f.desde || f.hasta) partes.push(`del ${f.desde ?? "inicio"} al ${f.hasta ?? "hoy"}`);
  if (f.tipo) {
    const r = await req.db!.query<{ nombre: string }>(
      `SELECT nombre FROM inv_tipos_movimiento WHERE codigo = $1`,
      [f.tipo]
    );
    partes.push(`tipo: ${r.rows[0]?.nombre ?? f.tipo}`);
  }
  if (f.productoId) {
    const r = await req.db!.query<{ nombre: string }>(
      `SELECT nombre FROM inv_productos WHERE id = $1`,
      [f.productoId]
    );
    if (r.rows[0]) partes.push(`producto: ${r.rows[0].nombre}`);
  }
  if (f.bodegaId) {
    const r = await req.db!.query<{ nombre: string }>(
      `SELECT nombre FROM inv_bodegas WHERE id = $1`,
      [f.bodegaId]
    );
    if (r.rows[0]) partes.push(`bodega: ${r.rows[0].nombre}`);
  }
  if (f.personaId) {
    const r = await req.db!.query<{ nombre: string }>(
      `SELECT nombre FROM personas WHERE id = $1`,
      [f.personaId]
    );
    if (r.rows[0]) partes.push(`persona: ${r.rows[0].nombre}`);
  }
  return partes.length > 0 ? partes.join(" · ") : "sin filtros: todo el histórico";
}

inventarioRouter.get("/kardex", async (req, res) => {
  try {
    const filtros = filtrosDeKardex(req);
    const movimientos = await kardex(req.db!, filtros);
    // LOS SALDOS VIENEN EN LA MISMA RESPUESTA y no en un segundo pedido:
    // el saldo inicial y las lineas tienen que ser del MISMO momento, y
    // dos llamadas con un movimiento en el medio darian un kardex que no
    // cuadra. Es `null` cuando no hay un producto fijado.
    const saldos = await saldosDelKardex(req.db!, filtros);
    res.json({
      movimientos,
      saldos,
      // El tope se dice en vez de esconderse: una tabla cortada en
      // silencio se lee como "no hay más".
      tope: 500,
      topeAlcanzado: movimientos.length >= 500,
    });
  } catch (err) {
    fallo(res, err, "GET /inventario/kardex");
  }
});

/**
 * LOS LOTES QUE SE MOVIERON, para el filtro de lote.
 *
 * Acotado al producto cuando viene: la lista de TODOS los lotes de la
 * clinica no le sirve a nadie, y con un producto fijado son tres o
 * cuatro. Y son los lotes que APARECEN EN EL KARDEX, no los del
 * catalogo: filtrar por un lote que nunca se movio da una tabla vacia.
 */
inventarioRouter.get("/kardex/lotes", async (req, res) => {
  try {
    const producto = (req.query.producto as string) || null;
    const r = await req.db!.query(
      `SELECT DISTINCT l.id, l.numero, p.nombre AS producto
         FROM inv_movimientos m
         JOIN inv_lotes l ON l.id = m.lote_id
         JOIN inv_productos p ON p.id = m.producto_id
        WHERE ($1::uuid IS NULL OR m.producto_id = $1::uuid)
        ORDER BY l.numero`,
      [producto]
    );
    res.json({ lotes: r.rows });
  } catch (err) {
    fallo(res, err, "GET /inventario/kardex/lotes");
  }
});

/** Quiénes movieron inventario, para el filtro de persona. */
inventarioRouter.get("/kardex/personas", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT DISTINCT per.id, per.nombre
         FROM inv_movimientos m JOIN personas per ON per.id = m.persona_id
        ORDER BY per.nombre`
    );
    res.json({ personas: r.rows });
  } catch (err) {
    fallo(res, err, "GET /inventario/kardex/personas");
  }
});

inventarioRouter.get("/kardex/exportar", async (req, res) => {
  const formato = String(req.query.formato ?? "excel");
  try {
    const filtros = { ...filtrosDeKardex(req), limite: 20000 };
    const movimientos = await kardex(req.db!, filtros);
    // EL SALDO INICIAL Y EL FINAL VAN EN EL SUBTITULO del archivo, no en
    // una fila: una fila mas en una tabla de 20 000 se pierde, y el
    // inicial no es un movimiento. Sin el, el archivo no se puede
    // cuadrar.
    const saldos = await saldosDelKardex(req.db!, filtros);
    const tabla = {
      titulo: "Kardex de inventario",
      subtitulo:
        (await textoDeFiltros(req, filtros)) +
        (saldos
          ? ` · Saldo inicial ${saldos.inicial} · entradas ${saldos.entradas}` +
            ` · salidas ${saldos.salidas} · saldo final ${saldos.final}`
          : ""),
      columnas: COLUMNAS_KARDEX,
      filas: movimientos as unknown as Array<Record<string, unknown>>,
      aviso:
        movimientos.length >= 20000
          ? "AVISO: se alcanzó el tope de 20 000 filas. Acotá el período para exportar el resto."
          : undefined,
    };

    if (formato === "pdf") {
      const pdf = await aPdf(tabla, await marcaYAutor(req));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("kardex", "pdf", req.auth!.zonaHoraria)}"`
      );
      return res.send(pdf);
    }
    if (formato !== "excel") {
      return res.status(400).json({ error: `Formato "${formato}" no soportado: excel o pdf.` });
    }
    const xlsx = aExcel(tabla, await marcaYAutor(req));
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo("kardex", "xlsx", req.auth!.zonaHoraria)}"`
    );
    res.send(xlsx);
  } catch (err) {
    fallo(res, err, "GET /inventario/kardex/exportar");
  }
});
