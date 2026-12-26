import { NextFunction, Request, Response, Router } from "express";
import { comoSeDocumentaLaVenta } from "../facturacion/bloqueoEmision";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica, tienePermiso } from "../permisos";
import { aExcel, aPdf, nombreDeArchivo } from "../exportacion/tabla";
import { marcaYAutor } from "../marca/marcaDeLaSolicitud";
import { esReporteConocido, reporteDeVentas } from "../ventas/reportes";
import { requiereModulo } from "../tenantModulos";
import {
  confirmarConteo,
  conteoConfirmado,
  hayQueEsconderElEsperado,
  queContar,
  reabrirConteo,
} from "../ventas/arqueoCiego";
import {
  abrirSesion,
  cerrarSesion,
  diaDeLaSesion,
  esperadoDeSesion,
  grupoDeArqueo,
  registrarMovimientoEfectivo,
  registrarTipoCambio,
  tipoDeCambioDelDia,
} from "../ventas/caja";
import {
  abrirCuenta,
  descartarCuentaVacia,
  NoSePuedeDescartar,
  agregarCargo,
  asignarClienteDeCuenta,
  CuentaDuplicada,
  NoSePuedeAnular,
  anularCuenta,
  anularCuentaVacia,
  anularCuentasVaciasViejas,
  cuentasVaciasViejas,
  resumenParaAnular,
  totalDeCuenta,
} from "../ventas/cuentas";
import { editarLinea, quitarLinea, vistaPreviaDeLinea } from "../ventas/lineas";
import { DescuentoSobreElTope } from "../ventas/descuentos";
import { devolucionDeLaCuenta } from "../ventas/devolucionIva";
import { buscarCatalogo } from "../ventas/buscarCatalogo";
import { politicaNumero } from "../clinica/politicas";
import {
  motivosDeDescuento,
  puedeAutorizarDescuento,
  topeDeDescuento,
} from "../ventas/descuentos";
import { conciliarTarjetas, registrarLoteDatafono } from "../ventas/comisionesTarjeta";
import {
  convertirPresupuesto,
  crearPresupuesto,
  listarPresupuestos,
  marcarEnviado,
  PresupuestoVencido,
  registrarRespuesta,
  verPresupuesto,
} from "../ventas/presupuestos";
import { presupuestoEnPdf } from "../ventas/presupuestoPdf";
import { comprobanteDeCierre } from "../ventas/cierrePdf";
import { cobrar, datosDeTiquete } from "../ventas/cobros";
import {
  cancelar,
  crearEncargo,
  entregar,
  marcarAvisado,
  marcarRecibido,
  pedirAlProveedor,
} from "../ventas/encargos";
import {
  Deudor,
  cuentaCorriente,
  estadoDeCredito,
  puedeComprarACredito,
  registrarAbono,
  registrarAnticipo,
  revisarVentaACredito,
  saldoAFavor,
} from "../ventas/credito";
import {
  aprobacionesPendientes,
  resolverAprobacion,
  solicitarAprobacion,
} from "../ventas/aprobaciones";
import {
  emitirTalonario,
  provisionalesPendientes,
  regularizarProvisional,
} from "../ventas/contingencia";

// ---------------------------------------------------------------------
// API del módulo `ventas`. Todo bajo `requiereModulo('ventas')`.
//
// PERMISOS. Hasta que exista el prompt de administración base no hay
// rol de caja, así que cada permiso se resuelve con los roles actuales
// pero tiene **nombre propio** para asignarlo después sin buscar los
// `if` por todo el archivo:
//
//   cobrar   → médico o admin        (hoy: cualquiera del personal)
//   aprobar  → SOLO admin            (anulaciones, excesos, arqueo)
//   config   → SOLO admin            (cajas, tipo de cambio, parámetros)
//
// Quien pide una aprobación NO puede resolverla: eso lo impone
// `resolverAprobacion`, no la ruta, porque es una regla del dominio.
// ---------------------------------------------------------------------
export const ventasRouter = Router();

ventasRouter.use(authenticate, withTenantClient);

ventasRouter.use(soloPersonalDeLaClinica());

ventasRouter.use(requiereModulo("ventas"));

/** PERMISO `aprobar`. Hoy lo tiene el administrador de clínica. */
// APROBAR Y CONFIGURAR DEJARON DE SER EL MISMO PERMISO (prompt 04).
//
// Hasta acá las dos guardas eran la misma función con dos nombres —el
// comentario decía «mismo titular hoy, nombre distinto a propósito»— y
// las dos preguntaban por `esAdminClinica`. Ahora cada una es su
// permiso, y la clínica puede darle a la caja la aprobación de una
// anulación sin darle la configuración de los topes.
const permisoAprobar = exigirPermiso("caja.aprobar");
const permisoConfig = exigirPermiso("clinica.configurar");

function fallo(res: Response, err: unknown, contexto: string) {
  const e = err as { message?: string; code?: string };
  if (e.code === "23505") {
    return res.status(409).json({ error: "Ya existe un registro con esos datos." });
  }
  if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) console.error(contexto, err);
  res.status(400).json({ error: e.message ?? "No se pudo completar la operación." });
}

// =====================================================================
// CAJAS Y SESIONES
// =====================================================================
ventasRouter.get("/cajas", async (req, res) => {
  const r = await req.db!.query(
    `SELECT c.*, b.nombre AS bodega,
            (SELECT s.id FROM vta_sesiones_caja s
              WHERE s.caja_id = c.id AND s.estado = 'abierta') AS sesion_abierta
       FROM vta_cajas c JOIN inv_bodegas b ON b.id = c.bodega_id
      WHERE c.activo ORDER BY c.nombre`
  );
  res.json({ cajas: r.rows });
});

ventasRouter.post("/cajas", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    const r = await req.db!.query<{ id: string }>(
      `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, sucursal, terminal, imprime_tiquete)
       VALUES ($1,$2,$3,COALESCE($4,'001'),COALESCE($5,'00001'),COALESCE($6,true)) RETURNING id`,
      [req.auth!.tenantId, b.nombre, b.bodegaId, b.sucursal, b.terminal, b.imprimeTiquete]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /ventas/cajas");
  }
});

// --- EL ARQUEO CIEGO (punto 24, §1) ----------------------------------

ventasRouter.get("/sesiones/:id/que-contar", async (req, res) => {
  try {
    res.json(await queContar(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /ventas/sesiones/:id/que-contar");
  }
});

/**
 * Confirma el conteo y DEVUELVE la comparación con el esperado.
 *
 * Es el único lugar donde el esperado aparece mientras la sesión está
 * abierta y la clínica cuenta a ciegas.
 */
ventasRouter.post("/sesiones/:id/arqueo", async (req, res) => {
  try {
    res.json(
      await confirmarConteo(req.db!, req.auth!.tenantId!, req.params.id, {
        lineas: req.body?.lineas ?? [],
        denominaciones: req.body?.denominaciones,
        loteDatafono: req.body?.loteDatafono,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /ventas/sesiones/:id/arqueo");
  }
});

/**
 * Permite contar otra vez. SOLO ADMINISTRACIÓN: borra el sello del
 * conteo, que es justamente lo que impide «corregir» lo contado después
 * de ver el esperado.
 */
ventasRouter.post(
  "/sesiones/:id/arqueo/reabrir",
  // `caja.aprobar` es el permiso que ya existe para aprobar una
  // diferencia de arqueo: reabrir el conteo es la misma clase de
  // decisión, y un permiso nuevo sin reparto sería un permiso que nadie
  // tiene.
  exigirPermiso("caja.aprobar"),
  async (req, res) => {
    try {
      await reabrirConteo(req.db!, req.auth!.tenantId!, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /ventas/sesiones/:id/arqueo/reabrir");
    }
  }
);

ventasRouter.get("/sesiones/:id", async (req, res) => {
  try {
    const s = await req.db!.query(
      `SELECT s.*, c.nombre AS caja, pa.nombre AS abierta_por_nombre,
              pc.nombre AS cerrada_por_nombre
         FROM vta_sesiones_caja s
         JOIN vta_cajas c ON c.id = s.caja_id
         LEFT JOIN personas pa ON pa.id = s.abierta_por
         LEFT JOIN personas pc ON pc.id = s.cerrada_por
        WHERE s.id = $1`,
      [req.params.id]
    );
    if (s.rows.length === 0) return res.status(404).json({ error: "No existe esa sesión." });

    const [esperado, cobros, movimientos, cuentas, porMedio, documentosInternos] =
      await Promise.all([
      esperadoDeSesion(req.db!, req.params.id),
      req.db!.query(
        `SELECT co.*, p.nombre AS cajero, cu.numero AS cuenta_numero, cu.cliente_nombre,
                cmp.consecutivo, cmp.tipo_comprobante
           FROM vta_cobros co
           LEFT JOIN personas p ON p.id = co.cobrado_por
           LEFT JOIN vta_cuentas cu ON cu.id = co.cuenta_id
           LEFT JOIN fact_comprobantes cmp ON cmp.id = co.comprobante_id
          WHERE co.sesion_id = $1 ORDER BY co.creado_en DESC`,
        [req.params.id]
      ),
      req.db!.query(
        `SELECT m.*, p.nombre AS persona FROM vta_movimientos_efectivo m
           LEFT JOIN personas p ON p.id = m.persona_id
          WHERE m.sesion_id = $1 ORDER BY m.creado_en DESC`,
        [req.params.id]
      ),
      // CUENTAS ABIERTAS con lo que la pantalla necesita mostrar
      // (prompt 01c, seccion 5): paciente, propietario, cuantos cargos
      // y cuanto suman, con que antiguedad. Antes se devolvian cinco
      // columnas y la pantalla escribia «{c.cargos} cargo(s)» con
      // `cargos` siempre indefinido: salia «cargo(s)», sin numero.
      //
      // El paciente sale de los cargos, no de la cuenta: una cuenta
      // puede tener cargos de dos mascotas del mismo dueno, y entonces
      // se nombra a la primera y se dice cuantas mas hay.
      req.db!.query(
        `SELECT c.id, c.numero, c.cliente_nombre, c.estado, c.abierta_en,
                COALESCE(x.cargos, 0)::int   AS cargos,
                COALESCE(x.total, 0)::text   AS total,
                x.resumen,
                x.pacientes,
                x.primer_paciente,
                EXTRACT(EPOCH FROM (now() - c.abierta_en))::bigint AS antiguedad_segundos
           FROM vta_cuentas c
           LEFT JOIN LATERAL (
             SELECT count(*)                                   AS cargos,
                    sum(g.cantidad * g.precio_unitario - g.descuento) AS total,
                    string_agg(DISTINCT g.descripcion, ', ')   AS resumen,
                    count(DISTINCT g.paciente_id)              AS pacientes,
                    min(pa.nombre)                             AS primer_paciente,
                    -- DE DONDE VIENE LA CUENTA, para poder filtrar por eso
                    -- (§2 del prompt de caja). La tabla de cuentas no
                    -- guarda el origen: lo guarda cada CARGO. Una con cargos
                    -- de una atencion y de mostrador es «mixta», y eso es
                    -- un dato, no un problema que haya que resolver
                    -- eligiendo uno.
                    CASE
                      WHEN count(DISTINCT g.origen) > 1 THEN 'mixta'
                      ELSE min(g.origen)
                    END                                        AS origen_cargos
               FROM vta_cargos g
               LEFT JOIN pacientes pa ON pa.id = g.paciente_id
              WHERE g.cuenta_id = c.id AND g.anulado_en IS NULL
           ) x ON true
          WHERE c.estado = 'abierta' ORDER BY c.abierta_en`
      ),
      // UNA LINEA POR MEDIO Y MONEDA, con el monto en su moneda, su
      // equivalente en colones y cuantos cobros lo usaron (prompt 01c,
      // seccion 5). El equivalente ya esta calculado en la tabla:
      // reconvertir con el tipo de cambio de hoy daria otro numero que
      // el del arqueo.
      //
      // EL VUELTO YA VIENE RESTADO: se lee la vista
      // `vta_cobro_medios_neto` y no la tabla. Hasta el 19/12 esta
      // consulta sumaba lo ENTREGADO --y lo decia en un comentario, como
      // si fuera una decision--: dos cobros de ₡1 356 pagados con
      // billetes de ₡2 000 pintaban ₡4 000 en «Cobrado en esta sesion» y
      // en «Efectivo», mientras «Lo que deberia haber» decia ₡2 712. La
      // misma pantalla, dos verdades del mismo dinero.
      req.db!.query(
        `SELECT cm.medio, cm.moneda, cm.es_fiscal,
                sum(cm.monto)::text     AS monto,
                sum(cm.monto_crc)::text AS monto_crc,
                count(DISTINCT cm.cobro_id)::int AS cobros
           FROM vta_cobro_medios_neto cm
          WHERE cm.sesion_id = $1 AND cm.estado = 'aplicado'
          GROUP BY cm.medio, cm.moneda, cm.es_fiscal
          ORDER BY cm.es_fiscal DESC, sum(cm.monto_crc) DESC`,
        [req.params.id]
      ),
      // LOS DOCUMENTOS INTERNOS DE LOS COBROS DE ESTA SESION. Por
      // `cobro_id`, que la migracion 324 relleno y `cobrar()` ya escribe:
      // antes la columna existia vacia y contar por cuenta no distingue
      // cual de dos cobros parciales lo disparo.
      req.db!.query(
        `SELECT d.cobro_id FROM vta_documentos_internos d
           JOIN vta_cobros co ON co.id = d.cobro_id
          WHERE co.sesion_id = $1`,
        [req.params.id]
      ),
    ]);

    // LOS CODIGOS DE HACIENDA NO SE MUESTRAN. La tabla guarda "01",
    // "02", "06"; la pantalla tiene que decir Efectivo, Tarjetas, SINPE
    // Movil. Se agrupa con la MISMA funcion que usa el arqueo
    // (`grupoDeArqueo`) para que las dos listas de la pantalla —lo
    // cobrado y lo que deberia haber— no partan el dinero distinto.
    //
    // `anticipo` y `credito` no son codigos de Hacienda (es_fiscal =
    // false) y se dejan con su nombre: agruparlos en "otros" diria que
    // entro plata que no entro.
    const agrupado = new Map<string, {
      medio: string; moneda: string; es_fiscal: boolean;
      monto: number; monto_crc: number; cobros: number;
    }>();
    for (const l of porMedio.rows as {
      medio: string; moneda: string; es_fiscal: boolean;
      monto: string; monto_crc: string; cobros: number;
    }[]) {
      const medio = l.es_fiscal ? grupoDeArqueo(l.medio) : l.medio;
      const clave = `${medio}|${l.moneda}`;
      const previo = agrupado.get(clave);
      if (previo) {
        previo.monto += Number(l.monto);
        previo.monto_crc += Number(l.monto_crc);
        previo.cobros += l.cobros;
      } else {
        agrupado.set(clave, {
          medio,
          moneda: l.moneda,
          es_fiscal: l.es_fiscal,
          monto: Number(l.monto),
          monto_crc: Number(l.monto_crc),
          cobros: l.cobros,
        });
      }
    }

    // CUANTAS FACTURAS, CUANTOS TIQUETES Y CUANTOS DOCUMENTOS INTERNOS
    // (prompt 01c seccion 5; los internos, el 19/12). Sale de los cobros
    // de la sesion, no de `fact_comprobantes` sueltos: lo que el cajero
    // quiere saber es cuanto de lo que EL cobro salio con factura.
    //
    // LOS INTERNOS NO SON «SIN COMPROBANTE». Con la facturacion apagada
    // TODA venta sale con documento interno, y la tarjeta decia «2 cobros
    // · 0 facturas · 0 tiquetes»: tres numeros que juntos daban a entender
    // que no se habia documentado nada. Lo que de verdad queda sin ningun
    // papel es otra cosa --una cuenta saldada contra un anticipo-- y por
    // eso sigue contandose aparte.
    const internos = new Set(
      (documentosInternos.rows as { cobro_id: string | null }[])
        .map((d) => d.cobro_id)
        .filter((x): x is string => x !== null)
    );
    const comprobantes = { facturas: 0, tiquetes: 0, internos: 0, sinComprobante: 0 };
    for (const c of cobros.rows as {
      id: string;
      estado: string;
      tipo_comprobante: string | null;
    }[]) {
      if (c.estado !== "aplicado") continue;
      if (c.tipo_comprobante === "01") comprobantes.facturas += 1;
      else if (c.tipo_comprobante === "04") comprobantes.tiquetes += 1;
      else if (internos.has(c.id)) comprobantes.internos += 1;
      else comprobantes.sinComprobante += 1;
    }

    // EL ESPERADO NO VIAJA MIENTRAS SE CUENTA A CIEGAS (punto 24, §1).
    //
    // Se quita acá, en el servidor, y no en la pantalla: una pantalla
    // que recibe el número y lo esconde lo sigue teniendo en la
    // respuesta, y basta abrir las herramientas del navegador para
    // verlo. El arqueo ciego que se puede espiar no es un arqueo ciego.
    const esconder = await hayQueEsconderElEsperado(
      req.db!,
      req.auth!.tenantId!,
      s.rows[0] as { estado: string; conteo_confirmado_en: string | Date | null }
    );

    // EL IVA DEVUELTO DEL TURNO, APARTE.
    //
    // No es plata que entró ni que salió: es IVA que se documentó y no
    // se cobró, y que la clínica recupera ante Hacienda. Por eso NO
    // entra en el esperado del arqueo —el datáfono cobró ya con la
    // devolución restada— y va en su propia línea del cierre. Si se
    // mezclara con los medios, el cierre pediría plata que nunca
    // existió.
    const ivaDevueltoDelTurno =
      Math.round(
        (cobros.rows as { estado: string; iva_devuelto: string | number | null }[])
          .filter((c) => c.estado === "aplicado")
          .reduce((a, c) => a + Number(c.iva_devuelto ?? 0), 0) * 100
      ) / 100;

    res.json({
      sesion: s.rows[0],
      comprobantes,
      ivaDevuelto: ivaDevueltoDelTurno,
      arqueoCiego: esconder,
      // LO QUE SE CONTÓ Y QUEDÓ SELLADO, si ya se confirmó el conteo.
      // La pantalla lo necesita para mostrarlo sin dejar cambiarlo: el
      // cierre rechaza un declarado distinto, y pedirle a la persona que
      // vuelva a escribir el mismo número solo serviría para que se
      // equivoque y el cierre la rechace.
      conteoSellado: await conteoConfirmado(req.db!, req.params.id),
      esperado: esconder
        ? esperado.map((e) => ({ ...e, esperado: null, esperadoOculto: true }))
        : esperado,
      cobros: cobros.rows,
      movimientos: movimientos.rows,
      cuentasAbiertas: cuentas.rows,
      // DESDE CUÁNTOS DÍAS UNA CUENTA ABIERTA ESTÁ ATRASADA (§4 del
      // paquete de la noche del 2026-11-30). Lo decide la clínica en
      // Políticas, y la pantalla lo recibe en vez de fijar un 3: una
      // clínica con hospitalizados tiene cuentas de una semana con toda
      // razón.
      diasParaAlerta: await politicaNumero(
        req.db!,
        req.auth!.tenantId!,
        "caja.cuenta_abierta_dias"
      ).catch(() => 3),
      porMedio: [...agrupado.values()]
        .sort((a, b) => Number(b.es_fiscal) - Number(a.es_fiscal) || b.monto_crc - a.monto_crc)
        .map((l) => ({ ...l, monto: l.monto.toFixed(2), monto_crc: l.monto_crc.toFixed(2) })),
      // ---------------------------------------------------------------
      // EL DÍA DE LA CLÍNICA Y EL DÍA DE LA SESIÓN (cola C, punto 27)
      // ---------------------------------------------------------------
      //
      // Son dos fechas distintas y hasta ahora la pantalla no sabía ni
      // una: una sesión abierta ayer y nunca cerrada sigue recibiendo
      // los cobros de hoy, y el total de la pantalla —rotulado «Cobrado
      // hoy»— sumaba los dos días.
      //
      // Se mandan las dos y el cobrado del día aparte. La pantalla
      // decide qué decir; el backend no esconde la diferencia.
      ...(await diaDeLaSesion(req.db!, req.auth!.tenantId!, req.params.id)),
    });
  } catch (err) {
    fallo(res, err, "GET /ventas/sesiones/:id");
  }
});

ventasRouter.post("/sesiones", async (req, res) => {
  try {
    const r = await abrirSesion(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/sesiones");
  }
});

ventasRouter.post("/sesiones/:id/cerrar", async (req, res) => {
  try {
    const r = await cerrarSesion(req.db!, req.auth!.tenantId!, req.params.id, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/sesiones/:id/cerrar");
  }
});

ventasRouter.post("/sesiones/:id/efectivo", async (req, res) => {
  try {
    const r = await registrarMovimientoEfectivo(req.db!, req.auth!.tenantId!, {
      ...req.body,
      sesionId: req.params.id,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/sesiones/:id/efectivo");
  }
});

// =====================================================================
// TIPO DE CAMBIO
// =====================================================================
ventasRouter.get("/tipo-cambio", async (req, res) => {
  try {
    const moneda = String(req.query.moneda ?? "USD");
    const valor = await tipoDeCambioDelDia(req.db!, req.auth!.tenantId!, moneda);
    // LA FECHA Y LA FUENTE VIAJAN CON EL NÚMERO (revisión del
    // 2026-11-30, §3). Un tipo de cambio sin su fecha no se puede
    // discutir: «₡520» puede ser de hoy o de hace tres semanas, y en un
    // comprobante esa diferencia la paga alguien. La fuente dice si lo
    // cargó una persona o un proveedor.
    const detalle = await req.db!.query<{ fecha: string; fuente: string }>(
      `SELECT fecha::text, fuente FROM vta_tipos_cambio
        WHERE tenant_id = $1 AND moneda = $2 AND fecha <= CURRENT_DATE
        ORDER BY fecha DESC LIMIT 1`,
      [req.auth!.tenantId, moneda]
    );
    res.json({
      valor,
      moneda,
      fecha: detalle.rows[0]?.fecha ?? null,
      fuente: detalle.rows[0]?.fuente ?? null,
    });
  } catch (err) {
    // Que no haya tipo de cambio NO es un error del servidor: es un
    // dato que falta, y la pantalla tiene que poder decirlo.
    res.json({ valor: null, aviso: (err as Error).message });
  }
});

ventasRouter.put("/tipo-cambio", permisoConfig, async (req, res) => {
  try {
    await registrarTipoCambio(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /ventas/tipo-cambio");
  }
});

// =====================================================================
// CUENTAS Y CARGOS
// =====================================================================
ventasRouter.get("/cuentas", async (req, res) => {
  const estado = String(req.query.estado ?? "abierta");
  const r = await req.db!.query(
    `SELECT c.*, (SELECT count(*) FROM vta_cargos g
                   WHERE g.cuenta_id = c.id AND g.anulado_en IS NULL)::int AS cargos
       FROM vta_cuentas c WHERE c.estado = $1 ORDER BY c.abierta_en DESC LIMIT 200`,
    [estado]
  );
  res.json({ cuentas: r.rows });
});

/**
 * CÓMO SE VA A DOCUMENTAR LA VENTA — defecto del 18/12.
 *
 * La pantalla de cobro lo pregunta ANTES de dibujar el formulario: con
 * documento interno no tiene sentido pedir moneda del comprobante,
 * condición de venta ni receptor con provincia, y pedirlos fue lo que
 * hizo que la caja de la Clínica Demo armara una factura que nunca se
 * iba a emitir.
 *
 * VA EN EL ROUTER DE VENTAS Y NO EN EL DE FACTURACIÓN, y es el punto:
 * el de facturación está detrás de `requiereModulo("facturacion")`, así
 * que con el módulo apagado --que es justo el caso-- responde 403 y la
 * pantalla se queda sin saber. Esta pregunta la hace la caja, y la caja
 * vive en el módulo de ventas.
 */
ventasRouter.get("/como-se-documenta", async (req, res) => {
  try {
    res.json(await comoSeDocumentaLaVenta(req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "GET /ventas/como-se-documenta");
  }
});

ventasRouter.get("/cuentas/:id", async (req, res) => {
  try {
    const c = await req.db!.query(`SELECT * FROM vta_cuentas WHERE id = $1`, [req.params.id]);
    if (c.rows.length === 0) return res.status(404).json({ error: "No existe esa cuenta." });
    const cargos = await req.db!.query(
      `SELECT g.*, pa.nombre AS paciente, per.nombre AS creado_por_nombre,
              lp.nombre AS lista_precio_nombre
         FROM vta_cargos g
         LEFT JOIN pacientes pa ON pa.id = g.paciente_id
         LEFT JOIN personas per ON per.id = g.creado_por
         LEFT JOIN inv_listas_precio lp ON lp.id = g.lista_precio_id
        WHERE g.cuenta_id = $1 ORDER BY g.creado_en`,
      [req.params.id]
    );
    res.json({
      cuenta: c.rows[0],
      cargos: cargos.rows,
      totales: await totalDeCuenta(req.db!, req.params.id),
    });
  } catch (err) {
    fallo(res, err, "GET /ventas/cuentas/:id");
  }
});

ventasRouter.post("/cuentas", async (req, res) => {
  try {
    res.status(201).json(await abrirCuenta(req.db!, req.auth!.tenantId!, req.body ?? {}));
  } catch (err) {
    fallo(res, err, "POST /ventas/cuentas");
  }
});

// DESCARTAR LA CUENTA QUE NO LLEGO A TENER NADA (pedido de Medicavet: «no
// crear cuentas vacias»). No la cierra --cerrar es lo que hace el cobro, y
// una cuenta cerrada en cero es una venta de cero en los reportes--: la
// borra, y su numero vuelve a estar disponible.
//
// Comprueba las SEIS tablas que cuelgan de una cuenta antes de borrar.
// Cinco son `ON DELETE SET NULL`, asi que borrar con una fila apuntando no
// da error: deja el cobro o el anticipo huerfano en silencio.
ventasRouter.delete("/cuentas/:id", async (req, res) => {
  try {
    const r = await descartarCuentaVacia(req.db!, req.auth!.tenantId!, req.params.id);
    res.json({ descartada: true, numero: r.numero });
  } catch (err) {
    if (err instanceof NoSePuedeDescartar) {
      return res.status(409).json({ error: err.message });
    }
    fallo(res, err, "DELETE /ventas/cuentas/:id");
  }
});

// EL CLIENTE DE LA CUENTA, en la cuenta y no en la pantalla.
//
// Antes solo se podía fijar al ABRIR la cuenta (`abrirCuenta`), así que
// una venta de mostrador —que abre la cuenta vacía— no tenía forma de
// asociarlo nunca. Y como vivía solo en el estado del navegador, al
// recargar la pantalla se perdía.
ventasRouter.patch("/cuentas/:id/cliente", async (req, res) => {
  try {
    const propietarioId = req.body?.propietarioId ?? null;
    res.json(
      await asignarClienteDeCuenta(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        propietarioId === null || propietarioId === "" ? null : String(propietarioId)
      )
    );
  } catch (err) {
    // EL AVISO DE CUENTA DUPLICADA VIAJA CON SUS DATOS, no como un texto.
    //
    // Con el mensaje suelto, la pantalla solo podía repetirlo y la
    // persona se quedaba buscando la cuenta #2712 en una lista paginada
    // de diez en diez --que es literalmente lo que le pasó a Miguel el 1
    // de diciembre--. Con `otra` puede ofrecer «Ir a la cuenta #N» y, si
    // está vacía, «Cerrar la #N y usar esta».
    //
    // 409 y no 400: no es que el pedido esté mal escrito, es que choca
    // con algo que ya existe.
    if (err instanceof CuentaDuplicada) {
      return res.status(409).json({ error: err.message, otra: err.otra });
    }
    fallo(res, err, "PATCH /ventas/cuentas/:id/cliente");
  }
});

// ---------------------------------------------------------------------
// ANULAR UNA CUENTA (§5 del prompt de caja del 1 de diciembre)
// ---------------------------------------------------------------------
//
// `caja.anular` ya existia como permiso y no lo usaba nadie para esto:
// el estado `anulada` estaba en el CHECK de la tabla desde el principio y
// no habia funcion que lo escribiera. Miguel anulo 17 cuentas por SQL.
//
// EL GET VA ANTES QUE EL POST a proposito: la pantalla pregunta primero
// que se va a llevar puesto --cuantos cargos y por cuanto-- y recien
// despues confirma. Una confirmacion que no dice que arrastra no es una
// confirmacion.
ventasRouter.get(
  "/cuentas/:id/anular",
  exigirPermiso("caja.anular"),
  async (req, res) => {
    try {
      res.json(await resumenParaAnular(req.db!, req.auth!.tenantId!, req.params.id));
    } catch (err) {
      if (err instanceof NoSePuedeAnular) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "GET /ventas/cuentas/:id/anular");
    }
  }
);

/**
 * ANULAR UNA CUENTA VACÍA: sin aprobación y sin motivo escrito.
 *
 * NO PIDE `caja.anular` a propósito. Ese permiso existe para deshacer
 * una venta; una cuenta en cero no es una venta. Pedirlo obligaba a
 * recepción —que abre casi todas las cuentas— a buscar a la
 * administradora para borrar una cuenta que ella misma acababa de abrir
 * por error.
 *
 * Lo que sí hace falta es poder operar la caja (`caja.ver`), y que la
 * cuenta esté de verdad vacía: eso lo comprueba el dominio, no esta
 * ruta, y no hay parámetro que lo apague.
 */
ventasRouter.post(
  "/cuentas/:id/anular-vacia",
  exigirPermiso("caja.ver"),
  async (req, res) => {
    try {
      const r = await anularCuentaVacia(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.auth!.userId ?? null
      );
      res.json({ anulada: true, numero: r.numero });
    } catch (err) {
      if (err instanceof NoSePuedeAnular) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "POST /ventas/cuentas/:id/anular-vacia");
    }
  }
);

ventasRouter.post(
  "/cuentas/:id/anular",
  exigirPermiso("caja.anular"),
  async (req, res) => {
    try {
      res.json(
        await anularCuenta(req.db!, req.auth!.tenantId!, req.params.id, {
          motivo: String(req.body?.motivo ?? ""),
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      if (err instanceof NoSePuedeAnular) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "POST /ventas/cuentas/:id/anular");
    }
  }
);

// LA VISTA PREVIA Y LA ACCION MASIVA COMPARTEN LA CONSULTA, no una
// parecida: la lista que se muestra tiene que ser exactamente la que se
// va a anular. Dos consultas parecidas es la forma de que la vista previa
// diga doce y se anulen trece.
ventasRouter.get(
  "/cuentas-vacias-viejas",
  exigirPermiso("caja.anular"),
  async (req, res) => {
    try {
      const dias = Math.max(1, Math.min(365, Number(req.query.dias ?? 7)));
      res.json({
        dias,
        cuentas: await cuentasVaciasViejas(req.db!, req.auth!.tenantId!, dias),
      });
    } catch (err) {
      fallo(res, err, "GET /ventas/cuentas-vacias-viejas");
    }
  }
);

ventasRouter.post(
  "/cuentas-vacias-viejas/anular",
  exigirPermiso("caja.anular"),
  async (req, res) => {
    try {
      const dias = Math.max(1, Math.min(365, Number(req.body?.dias ?? 7)));
      res.json(
        await anularCuentasVaciasViejas(req.db!, req.auth!.tenantId!, {
          dias,
          motivo: String(req.body?.motivo ?? ""),
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      if (err instanceof NoSePuedeAnular) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "POST /ventas/cuentas-vacias-viejas/anular");
    }
  }
);

ventasRouter.post("/cuentas/:id/cargos", async (req, res) => {
  try {
    const r = await agregarCargo(req.db!, req.auth!.tenantId!, {
      ...req.body,
      cuentaId: req.params.id,
      personaId: req.auth!.userId,
    });
    res.status(201).json({ ...r, totales: await totalDeCuenta(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "POST /ventas/cuentas/:id/cargos");
  }
});

// ---------------------------------------------------------------------
// EDITAR Y QUITAR UNA LINEA (ajustes del 2026-11-30, §6)
//
// El permiso de precio se resuelve ACA y viaja como un booleano: el
// modulo no lee la solicitud, y asi la misma funcion sirve para una
// llamada de la pantalla y para un verificador.
// ---------------------------------------------------------------------
/**
 * EL BUSCADOR DEL CATÁLOGO DE LA CAJA.
 *
 * Productos, servicios y paquetes en una sola consulta, resuelta en el
 * SERVIDOR sobre el catálogo completo. Antes la pantalla se traía los
 * primeros 100 productos y filtraba esas cien filas en memoria: con
 * 1 409 productos, Medicavet solo podía cobrar el 7 % de su catálogo.
 */
ventasRouter.get("/catalogo", async (req, res) => {
  try {
    const r = await buscarCatalogo(req.db!, String(req.query.q ?? ""), {
      bodegaId: typeof req.query.bodega === "string" ? req.query.bodega : null,
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "GET /ventas/catalogo");
  }
});

/**
 * LO QUE PASARÍA SI SE GUARDARA, sin guardar nada.
 *
 * La pantalla la llama mientras se escribe. Existe por el defecto del
 * 2026-12-24: el modal comparaba el precio nuevo contra el de la LÍNEA y
 * el servidor contra el del CATÁLOGO, así que decía «no hay rebaja»
 * mientras el servidor pedía un motivo que el modal ni mostraba — y
 * «Guardar» no guardaba sin decir por qué.
 */
ventasRouter.post("/cuentas/:id/cargos/:cargoId/vista-previa", async (req, res) => {
  try {
    const r = await vistaPreviaDeLinea(req.db!, req.auth!.tenantId!, {
      ...req.body,
      cuentaId: req.params.id,
      cargoId: req.params.cargoId,
      personaId: req.auth!.userId,
      puedeEditarPrecio: tienePermiso(req, "caja.precio_editar"),
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/cuentas/:id/cargos/:cargoId/vista-previa");
  }
});

ventasRouter.patch("/cuentas/:id/cargos/:cargoId", async (req, res) => {
  try {
    const r = await editarLinea(req.db!, req.auth!.tenantId!, {
      ...req.body,
      cuentaId: req.params.id,
      cargoId: req.params.cargoId,
      personaId: req.auth!.userId,
      puedeEditarPrecio: tienePermiso(req, "caja.precio_editar"),
    });
    res.json({ ...r, totales: await totalDeCuenta(req.db!, req.params.id) });
  } catch (err) {
    // EL TOPE VIAJA CON SUS NÚMEROS, no como un texto.
    //
    // Es lo que le permite a la pantalla ofrecer «Pedir aprobación» en
    // vez de mostrar un error y dejar a quien cobra sin nada que hacer.
    if (err instanceof DescuentoSobreElTope) {
      return res.status(409).json({
        error: err.message,
        bloqueo: {
          tipo: "sobre_el_tope",
          mensaje: err.message,
          topePct: err.topePct,
          pctPedido: err.pctPedido,
          origen: err.origen,
        },
      });
    }
    fallo(res, err, "PATCH /ventas/cuentas/:id/cargos/:cargoId");
  }
});

ventasRouter.delete("/cuentas/:id/cargos/:cargoId", async (req, res) => {
  try {
    const r = await quitarLinea(req.db!, req.auth!.tenantId!, {
      cuentaId: req.params.id,
      cargoId: req.params.cargoId,
      motivo: typeof req.query.motivo === "string" ? req.query.motivo : undefined,
    });
    res.json({ ...r, totales: await totalDeCuenta(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "DELETE /ventas/cuentas/:id/cargos/:cargoId");
  }
});

// =====================================================================
// COBROS
// =====================================================================
/**
 * CUÁNTO HAY QUE COBRAR CON ESTE REPARTO DE MEDIOS.
 *
 * Existe porque el total a cobrar **depende de cómo se paga**: con
 * tarjeta, el IVA del 4 % de los servicios de salud no se le cobra al
 * cliente (Ley 9635 art. 11), así que el número del botón cambia al
 * elegir el medio. Sin esta consulta, quien cobra tendría que apretar
 * para enterarse.
 *
 * No escribe nada: es la misma función que después usa `cobrar()`, así
 * que lo que la pantalla muestra y lo que se cobra no pueden diferir.
 */
ventasRouter.post("/cuentas/:id/cobrar/vista-previa", async (req, res) => {
  try {
    const medios = Array.isArray(req.body?.medios) ? req.body.medios : [];
    const totales = await totalDeCuenta(req.db!, req.params.id);
    const devolucion = await devolucionDeLaCuenta(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      medios.map((m: { medio?: string; monto?: number; montoCrc?: number }) => ({
        medio: String(m.medio ?? ""),
        montoCrc: Number(m.montoCrc ?? m.monto ?? 0),
      }))
    );
    const aCobrar = Math.max(
      Math.round((totales.saldo - devolucion.totalCrc) * 100) / 100,
      0
    );
    res.json({
      saldo: totales.saldo,
      impuestoDeSalud: devolucion.impuestoDeSaludCrc,
      ivaDevuelto: devolucion.totalCrc,
      motivo: devolucion.motivo,
      aCobrar,
    });
  } catch (err) {
    fallo(res, err, "POST /ventas/cuentas/:id/cobrar/vista-previa");
  }
});

ventasRouter.post("/cuentas/:id/cobrar", async (req, res) => {
  try {
    const r = await cobrar(req.db!, req.auth!.tenantId!, {
      ...req.body,
      cuentaId: req.params.id,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/cuentas/:id/cobrar");
  }
});

ventasRouter.get("/cobros/:id/tiquete", async (req, res) => {
  try {
    res.json(await datosDeTiquete(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /ventas/cobros/:id/tiquete");
  }
});

// =====================================================================
// CRÉDITO, ABONOS Y ANTICIPOS
//
// LAS RUTAS HABLAN DE UN DEUDOR, no de un cliente: el deudor de una
// venta a crédito es el RECEPTOR de la factura, que puede ser un perfil
// de facturación (la empresa del dueño, una fundación). El tipo viaja
// en la query (`?tipo=perfil`) y por defecto es cliente, que es el caso
// común y el que ya estaba.
// =====================================================================

/** El deudor que pide la ruta: cliente por defecto, perfil si lo dice. */
function deudorDeLaRuta(req: Request): Deudor {
  const tipo = String(req.query.tipo ?? req.body?.deudorTipo ?? "cliente");
  return { tipo: tipo === "perfil" ? "perfil" : "cliente", id: req.params.id };
}

ventasRouter.get("/clientes/:id/cuenta-corriente", async (req, res) => {
  try {
    res.json(await cuentaCorriente(req.db!, deudorDeLaRuta(req)));
  } catch (err) {
    fallo(res, err, "GET /ventas/clientes/:id/cuenta-corriente");
  }
});

ventasRouter.put("/clientes/:id/credito", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    const deudor = deudorDeLaRuta(req);
    const columna = deudor.tipo === "cliente" ? "propietario_id" : "perfil_id";
    // El ON CONFLICT apunta al índice único PARCIAL de cada columna
    // (migración 100): uno por cliente y uno por perfil.
    await req.db!.query(
      `INSERT INTO vta_credito_cliente (${columna}, tenant_id, habilitado, limite, plazo_dias)
       VALUES ($1,$2,COALESCE($3,false),COALESCE($4,0),COALESCE($5,30))
       ON CONFLICT (${columna}) WHERE ${columna} IS NOT NULL DO UPDATE SET
         habilitado = EXCLUDED.habilitado, limite = EXCLUDED.limite,
         plazo_dias = EXCLUDED.plazo_dias, actualizado_en = now()`,
      [deudor.id, req.auth!.tenantId, b.habilitado, b.limite, b.plazoDias]
    );
    res.json({ ok: true, estado: await estadoDeCredito(req.db!, deudor) });
  } catch (err) {
    fallo(res, err, "PUT /ventas/clientes/:id/crédito");
  }
});

ventasRouter.get("/clientes/:id/credito-disponible", async (req, res) => {
  try {
    const monto = Number(req.query.monto ?? 0);
    res.json(await puedeComprarACredito(req.db!, deudorDeLaRuta(req), monto));
  } catch (err) {
    fallo(res, err, "GET /ventas/clientes/:id/crédito-disponible");
  }
});

/**
 * LA VISTA PREVIA DE LAS CINCO VALIDACIONES DEL CRÉDITO.
 *
 * Existe para que la pantalla de cobro muestre el problema **antes** de
 * apretar, con el MISMO texto con el que el cobro lo va a rechazar. No
 * es una validación aparte: llama a `revisarVentaACredito`, que es la
 * que usa `cobrar()`.
 *
 * Es de solo lectura a propósito: recibe el deudor ya elegido en vez de
 * resolverlo con `resolverReceptor`, que puede **crear** un perfil. Una
 * vista previa que crea datos cada vez que el cajero teclea un monto no
 * es una vista previa.
 */
ventasRouter.post("/credito/revisar", async (req, res) => {
  try {
    const b = req.body ?? {};
    const deudor: Deudor | null = b.deudorId
      ? { tipo: b.deudorTipo === "perfil" ? "perfil" : "cliente", id: String(b.deudorId) }
      : null;

    // La conversión a colones usa el MISMO tipo de cambio del día que el
    // cobro, y no uno que calcule el navegador: con dos conversiones, el
    // aviso y el rechazo podrían discrepar justo en el borde del límite.
    const medios: Array<{ medio: string; montoCrc: number }> = [];
    for (const m of (b.medios ?? []) as Array<{ medio?: string; monto?: number; moneda?: string }>) {
      const moneda = (m.moneda ?? "CRC").toUpperCase();
      const monto = Number(m.monto ?? 0);
      if (!(monto > 0)) continue;
      const tc =
        moneda === "CRC" ? 1 : await tipoDeCambioDelDia(req.db!, req.auth!.tenantId!, moneda);
      medios.push({
        medio: String(m.medio ?? ""),
        montoCrc: Math.round(monto * tc * 100) / 100,
      });
    }

    res.json(
      await revisarVentaACredito(req.db!, {
        deudor,
        medios,
        condicionVenta: String(b.condicionVenta ?? "01"),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /ventas/crédito/revisar");
  }
});

/**
 * El deudor que viene en el CUERPO, para abonos y anticipos.
 *
 * Se exige explícito en vez de adivinarlo: un abono cargado contra el
 * dueño cuando la factura es de la empresa deja la cuenta por cobrar de
 * la empresa intacta, y el dinero aparece como saldo a favor de alguien
 * que no debía nada.
 */
function deudorDelCuerpo(cuerpo: Record<string, unknown> | undefined): Deudor {
  const c = cuerpo ?? {};
  const d = c.deudor as { tipo?: string; id?: string } | undefined;
  const id = d?.id ?? (c.propietarioId as string | undefined);
  if (!id) {
    throw new Error(
      "Falta decir quién paga: `deudor: { tipo: 'cliente' | 'perfil', id }`. En una venta a crédito el deudor es el receptor de la factura."
    );
  }
  return { tipo: d?.tipo === "perfil" ? "perfil" : "cliente", id };
}

ventasRouter.post("/abonos", async (req, res) => {
  try {
    const r = await registrarAbono(req.db!, req.auth!.tenantId!, {
      ...req.body,
      deudor: deudorDelCuerpo(req.body),
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/abonos");
  }
});

ventasRouter.post("/anticipos", async (req, res) => {
  try {
    const r = await registrarAnticipo(req.db!, req.auth!.tenantId!, {
      ...req.body,
      deudor: deudorDelCuerpo(req.body),
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/anticipos");
  }
});

// NO HAY ENDPOINT PARA "APLICAR ANTICIPOS" SUELTO, y lo hubo: consumía
// el saldo a favor del cliente sin tocar ninguna cuenta, así que la
// plata desaparecía del saldo y la cuenta seguía debiendo el total.
//
// Un anticipo se aplica COBRANDO, con el medio `anticipo` en
// `POST /ventas/cuentas/:id/cobrar`: ahí queda el `vta_cobros` que baja
// el saldo, el comprobante que lo respalda y la verificación de que el
// cliente tenga ese saldo a favor.

// =====================================================================
// ENCARGOS
// =====================================================================
ventasRouter.get("/encargos", async (req, res) => {
  const r = await req.db!.query(
    `SELECT e.*, p.nombre AS cliente, pr.nombre AS producto,
            oc.numero AS orden_numero,
            COALESCE((SELECT sum(a.monto) FROM vta_anticipos a
                       WHERE a.encargo_id = e.id), 0)::text AS anticipo,
            COALESCE((SELECT sum(a.monto - a.aplicado) FROM vta_anticipos a
                       WHERE a.encargo_id = e.id AND a.estado = 'disponible'), 0)::text
              AS anticipo_disponible
       FROM vta_encargos e
       JOIN propietarios p ON p.id = e.propietario_id
       LEFT JOIN inv_productos pr ON pr.id = e.producto_id
       LEFT JOIN inv_ordenes_compra oc ON oc.id = e.orden_compra_id
      WHERE e.estado <> 'entregado' OR e.entregado_en > now() - interval '30 days'
      ORDER BY e.creado_en DESC LIMIT 200`
  );
  res.json({ encargos: r.rows });
});

ventasRouter.post("/encargos", async (req, res) => {
  try {
    const r = await crearEncargo(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/encargos");
  }
});

/**
 * Las transiciones de estado, cada una con lo que pasa alrededor: la
 * orden de compra al pedir, la reserva al recibir, el cargo y el
 * anticipo al entregar. La tabla de transiciones válidas vive en el
 * módulo de dominio, no acá: la ruta no decide qué estado sigue a cuál.
 */
ventasRouter.post("/encargos/:id/estado", async (req, res) => {
  const b = req.body ?? {};
  const estado = String(b.estado ?? "");
  try {
    switch (estado) {
      case "pedido":
        return res.json(
          await pedirAlProveedor(req.db!, req.auth!.tenantId!, req.params.id, {
            ...b,
            personaId: req.auth!.userId,
          })
        );
      case "recibido":
        return res.json(await marcarRecibido(req.db!, req.params.id, b));
      case "avisado":
        await marcarAvisado(req.db!, req.params.id);
        return res.json({ ok: true });
      case "entregado":
        if (!b.cuentaId) {
          return res.status(400).json({
            error:
              "Para entregar el encargo hace falta la cuenta donde queda el cargo: la entrega " +
              "descarga el stock reservado y cobra, no solo cambia el estado.",
          });
        }
        return res.json(
          await entregar(req.db!, req.auth!.tenantId!, req.params.id, {
            ...b,
            personaId: req.auth!.userId,
          })
        );
      case "cancelado":
        return res.json(await cancelar(req.db!, req.params.id, b.motivo));
      default:
        return res.status(400).json({ error: "Ese no es un estado de encargo." });
    }
  } catch (err) {
    fallo(res, err, "POST /ventas/encargos/:id/estado");
  }
});

// =====================================================================
// APROBACIONES
// =====================================================================
ventasRouter.get("/aprobaciones", async (req, res) => {
  res.json({ aprobaciones: await aprobacionesPendientes(req.db!) });
});

ventasRouter.post("/aprobaciones", async (req, res) => {
  try {
    const r = await solicitarAprobacion(req.db!, req.auth!.tenantId!, {
      ...req.body,
      solicitadaPor: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/aprobaciones");
  }
});

ventasRouter.post("/aprobaciones/:id/resolver", permisoAprobar, async (req, res) => {
  try {
    const r = await resolverAprobacion(req.db!, req.auth!.tenantId!, req.params.id, {
      aprobar: !!req.body?.aprobar,
      resueltaPor: req.auth!.userId!,
      nota: req.body?.nota,
      // EN UN SOLO PASO, y solo acá: esta ruta ya exige `caja.aprobar`
      // (`permisoAprobar`), así que quien llega tiene el permiso. La
      // excepción al control de «quien pide no aprueba» queda atada al
      // permiso y no a un parámetro que cualquiera pueda mandar.
      enElMismoPaso: !!req.body?.enElMismoPaso,
    });
    res.json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/aprobaciones/:id/resolver");
  }
});

// =====================================================================
// CONTINGENCIA
// =====================================================================
ventasRouter.get("/provisionales", async (req, res) => {
  res.json({ provisionales: await provisionalesPendientes(req.db!) });
});

ventasRouter.post("/provisionales/talonario", permisoConfig, async (req, res) => {
  try {
    res.status(201).json(
      await emitirTalonario(req.db!, req.auth!.tenantId!, {
        cajaId: req.body?.cajaId,
        cantidad: Number(req.body?.cantidad ?? 50),
      })
    );
  } catch (err) {
    fallo(res, err, "POST /ventas/provisionales/talonario");
  }
});

ventasRouter.post("/provisionales/regularizar", async (req, res) => {
  try {
    res.status(201).json(await regularizarProvisional(req.db!, req.auth!.tenantId!, req.body));
  } catch (err) {
    fallo(res, err, "POST /ventas/provisionales/regularizar");
  }
});

// =====================================================================
// PARÁMETROS Y REPORTES
// =====================================================================
// ---------------------------------------------------------------------
// LOS CATÁLOGOS DE LA CAJA — prompt 08b, A2 y A3.
//
// Los tres siguen el mismo molde: las filas de la plataforma más las de
// la clínica, y la clínica solo escribe las suyas (lo impone la RLS, no
// estas rutas).
// ---------------------------------------------------------------------
/**
 * El personal de la clínica, para decir quién recibió un vale y quién
 * realizó un servicio (prompt 08b, A2 y A5).
 *
 * Vive en el router de ventas y no en el de administración porque la
 * necesita el mostrador: `/admin/medicos` exige rol administrador y
 * además devuelve solo médicos, y un vale se lo puede llevar cualquiera
 * del personal.
 */
// ---------------------------------------------------------------------
// PRESUPUESTOS — prompt 08b, A1.
//
// Los puede ver y crear todo el personal del mostrador: cotizar es parte
// de atender. Lo único con permiso aparte es respetar el precio de un
// presupuesto vencido, que va por el mismo camino que autorizar un
// descuento (porque es lo mismo).
// ---------------------------------------------------------------------
ventasRouter.get("/presupuestos", async (req, res) => {
  try {
    res.json({
      presupuestos: await listarPresupuestos(req.db!, {
        estado: (req.query.estado as string) || undefined,
        propietarioId: (req.query.cliente as string) || undefined,
        porVencer: req.query.porVencer === "1",
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /ventas/presupuestos");
  }
});

ventasRouter.get("/presupuestos/:id", async (req, res) => {
  try {
    const p = await verPresupuesto(req.db!, req.params.id);
    if (!p) return res.status(404).json({ error: "Ese presupuesto no existe." });
    res.json({ presupuesto: p });
  } catch (err) {
    fallo(res, err, "GET /ventas/presupuestos/:id");
  }
});

ventasRouter.post("/presupuestos", async (req, res) => {
  try {
    const r = await crearPresupuesto(req.db!, req.auth!.tenantId!, {
      ...req.body,
      personaId: req.auth!.userId,
    });
    res.status(201).json(r);
  } catch (err) {
    fallo(res, err, "POST /ventas/presupuestos");
  }
});

ventasRouter.post("/presupuestos/:id/enviar", async (req, res) => {
  try {
    await marcarEnviado(req.db!, req.auth!.tenantId!, req.params.id, req.auth!.userId);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /ventas/presupuestos/:id/enviar");
  }
});

ventasRouter.post("/presupuestos/:id/respuesta", async (req, res) => {
  try {
    await registrarRespuesta(req.db!, req.auth!.tenantId!, req.params.id, {
      acepta: req.body?.acepta === true,
      como: req.body?.como ?? "en_persona",
      nota: req.body?.nota,
      personaId: req.auth!.userId,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /ventas/presupuestos/:id/respuesta");
  }
});

ventasRouter.post("/presupuestos/:id/convertir", async (req, res) => {
  try {
    res.json(
      await convertirPresupuesto(req.db!, req.auth!.tenantId!, req.params.id, {
        cuentaId: req.body?.cuentaId,
        sesionId: req.body?.sesionId,
        bodegaId: req.body?.bodegaId,
        precioVencido: req.body?.precioVencido,
        autorizadoPor: req.body?.autorizadoPor,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    // EL VENCIDO ES UNA PREGUNTA, NO UN ERROR: el 409 lleva la fecha
    // para que la pantalla ofrezca las dos opciones en vez de mostrar
    // un mensaje rojo sin salida.
    if (err instanceof PresupuestoVencido) {
      return res.status(409).json({ error: err.message, venceEl: err.venceEl, vencido: true });
    }
    fallo(res, err, "POST /ventas/presupuestos/:id/convertir");
  }
});

ventasRouter.get("/presupuestos/:id/pdf", async (req, res) => {
  try {
    const { pdf, numero } = await presupuestoEnPdf(req.db!, req.auth!.tenantId!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="presupuesto-${numero}.pdf"`);
    res.send(pdf);
  } catch (err) {
    fallo(res, err, "GET /ventas/presupuestos/:id/pdf");
  }
});

ventasRouter.get("/personal", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT id, nombre, es_medico, es_admin_clinica
         FROM personas
        -- La columna es estado y no activo: verificado contra el
        -- esquema en vez de suponerlo.
        WHERE estado = 'activo'
        ORDER BY nombre`
    );
    res.json({ personas: r.rows });
  } catch (err) {
    fallo(res, err, "GET /ventas/personal");
  }
});

// ---------------------------------------------------------------------
// LAS DENOMINACIONES DEL ARQUEO
// ---------------------------------------------------------------------
//
// DEFECTO ENCONTRADO EL 14 DE DICIEMBRE: «quitar» no quitaba nada.
//
// El POST desactiva una denominacion de la plataforma insertando la misma
// (moneda, valor) como fila de la clinica con `activo = false` --y eso
// esta bien pensado: el dia que se quiera volver atras, la de la
// plataforma sigue ahi--. Pero este GET filtraba `WHERE activo` a secas,
// asi que la fila de la plataforma --que sigue en `true`-- aparecia
// igual. La clinica apretaba «quitar», el backend guardaba, y el billete
// de ₡20 000 seguia en la planilla de conteo.
//
// Ahora la fila de la clinica TAPA a la de la plataforma, que es lo que
// el POST ya daba por hecho: para cada (moneda, valor) manda la propia si
// existe, y si no, la de la plataforma.
//
// `?todas=1` trae tambien las apagadas, para que la pantalla pueda
// volverlas a encender. Sin eso, quitar una seria irreversible desde la
// interfaz: desaparece de la lista y ya no hay donde apretar.
ventasRouter.get("/denominaciones", async (req, res) => {
  try {
    const todas = req.query.todas === "1";
    const r = await req.db!.query(
      `SELECT DISTINCT ON (d.moneda, d.valor)
              d.id, d.moneda, d.valor::text, d.especie, d.activo,
              (d.tenant_id IS NOT NULL) AS de_la_clinica
         FROM vta_denominaciones d
        ORDER BY d.moneda, d.valor DESC, (d.tenant_id IS NOT NULL) DESC`
    );
    const vigentes = todas ? r.rows : r.rows.filter((f) => f.activo);
    res.json({ denominaciones: vigentes });
  } catch (err) {
    fallo(res, err, "GET /ventas/denominaciones");
  }
});

/**
 * Agregar o desactivar una denominación propia de la clínica.
 *
 * Las de la plataforma NO se borran: se desactivan agregando la misma
 * (moneda, valor) como fila de la clínica con `activo = false`. Así el
 * día que se quiera volver atrás, la de la plataforma sigue ahí.
 */
ventasRouter.post("/denominaciones", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.moneda || !(Number(b.valor) > 0)) {
      return res.status(400).json({ error: "Una denominación lleva su moneda y su valor." });
    }
    const r = await req.db!.query(
      `INSERT INTO vta_denominaciones (tenant_id, moneda, valor, especie, activo)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, moneda, valor) WHERE tenant_id IS NOT NULL
         DO UPDATE SET activo = EXCLUDED.activo, especie = EXCLUDED.especie
       RETURNING id`,
      [
        req.auth!.tenantId,
        String(b.moneda).toUpperCase(),
        b.valor,
        b.especie === "moneda" ? "moneda" : "billete",
        b.activo !== false,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /ventas/denominaciones");
  }
});

ventasRouter.get("/motivos-descuento", async (req, res) => {
  try {
    res.json({ motivos: await motivosDeDescuento(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /ventas/motivos-descuento");
  }
});

/**
 * Hasta cuánto puede descontar quien está pidiendo, para esta línea.
 *
 * La pantalla lo consulta ANTES de dejar escribir el descuento: así el
 * cajero ve «hasta 10 %» en vez de escribir 30 y recibir un error.
 */
ventasRouter.get("/tope-descuento", async (req, res) => {
  try {
    const tope = await topeDeDescuento(req.db!, req.auth!.tenantId!, {
      presentacionId: (req.query.presentacion as string) || null,
      servicioId: (req.query.servicio as string) || null,
      personaId: req.auth!.userId,
    });
    res.json({
      ...tope,
      puedeAutorizar: await puedeAutorizarDescuento(req.db!, req.auth!.tenantId!, req.auth!.userId),
    });
  } catch (err) {
    fallo(res, err, "GET /ventas/tope-descuento");
  }
});

ventasRouter.get("/topes-descuento", permisoConfig, async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT id, rol, tope_pct::text, puede_autorizar FROM vta_topes_descuento
        WHERE tenant_id = $1 ORDER BY rol`,
      [req.auth!.tenantId]
    );
    res.json({ topes: r.rows });
  } catch (err) {
    fallo(res, err, "GET /ventas/topes-descuento");
  }
});

ventasRouter.put("/topes-descuento", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.rol) return res.status(400).json({ error: "Falta el rol." });
    await req.db!.query(
      `INSERT INTO vta_topes_descuento (tenant_id, rol, tope_pct, puede_autorizar)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, rol) DO UPDATE SET
         tope_pct = EXCLUDED.tope_pct,
         puede_autorizar = EXCLUDED.puede_autorizar,
         actualizado_en = now()`,
      [
        req.auth!.tenantId,
        b.rol,
        // NULL explícito = sin tope. Se distingue de «no vino» para que
        // «sin tope» sea una decisión que se pueda guardar.
        b.topePct === null || b.topePct === "" || b.topePct === undefined ? null : b.topePct,
        b.puedeAutorizar === true,
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /ventas/topes-descuento");
  }
});

// ---------------------------------------------------------------------
// LAS COMISIONES DE TARJETA Y EL LOTE DEL DATÁFONO — prompt 08b, A4.
// ---------------------------------------------------------------------
ventasRouter.get("/comisiones-tarjeta", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT id, banco, tipo_tarjeta, marca, comision_pct::text, comision_fija::text,
              vigente_desde::text
         FROM vta_comisiones_tarjeta
        WHERE tenant_id = $1
        ORDER BY banco, tipo_tarjeta, vigente_desde DESC`,
      [req.auth!.tenantId]
    );
    res.json({ comisiones: r.rows });
  } catch (err) {
    fallo(res, err, "GET /ventas/comisiones-tarjeta");
  }
});

ventasRouter.post("/comisiones-tarjeta", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.banco?.trim() || !b.tipoTarjeta || b.comisionPct === undefined || !b.vigenteDesde) {
      return res.status(400).json({
        error: "Una comisión lleva banco, tipo de tarjeta, porcentaje y desde cuándo rige.",
      });
    }
    const r = await req.db!.query(
      `INSERT INTO vta_comisiones_tarjeta
         (tenant_id, banco, tipo_tarjeta, marca, comision_pct, comision_fija, vigente_desde)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id`,
      [
        req.auth!.tenantId,
        b.banco.trim(),
        b.tipoTarjeta,
        b.marca?.trim() || null,
        b.comisionPct,
        b.comisionFija ?? 0,
        b.vigenteDesde,
      ]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    fallo(res, err, "POST /ventas/comisiones-tarjeta");
  }
});

/** Los totales del lote que imprime el datáfono, para conciliar. */
ventasRouter.put("/sesiones/:id/lote-datafono", async (req, res) => {
  try {
    const lineas = (req.body?.lineas ?? []) as Parameters<typeof registrarLoteDatafono>[3];
    res.json(await registrarLoteDatafono(req.db!, req.auth!.tenantId!, req.params.id, lineas));
  } catch (err) {
    fallo(res, err, "PUT /ventas/sesiones/:id/lote-datafono");
  }
});

/**
 * El comprobante del cierre, en PDF.
 *
 * Se puede pedir con la sesión abierta —sale marcado «SIN CERRAR»—
 * porque el cajero lo usa para contar antes de cerrar.
 */
ventasRouter.get("/sesiones/:id/cierre.pdf", async (req, res) => {
  try {
    const pdf = await comprobanteDeCierre(req.db!, req.auth!.tenantId!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="cierre-de-caja.pdf"`);
    res.send(pdf);
  } catch (err) {
    fallo(res, err, "GET /ventas/sesiones/:id/cierre.pdf");
  }
});

ventasRouter.get("/sesiones/:id/conciliacion-tarjetas", async (req, res) => {
  try {
    res.json(await conciliarTarjetas(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /ventas/sesiones/:id/conciliación-tarjetas");
  }
});

ventasRouter.get("/parametros", async (req, res) => {
  const r = await req.db!.query(`SELECT * FROM vta_parametros WHERE tenant_id = $1`, [
    req.auth!.tenantId,
  ]);
  res.json({
    parametros: r.rows[0] ?? {
      tenant_id: req.auth!.tenantId,
      umbral_diferencia_arqueo: "2000",
      descuento_maximo_pct: "10",
      arqueo_por_denominacion: false,
    },
  });
});

ventasRouter.put("/parametros", permisoConfig, async (req, res) => {
  const b = req.body ?? {};
  try {
    await req.db!.query(
      // COALESCE Y NO EXCLUDED A SECAS: la pantalla de configuración de
      // caja guarda solo el modo de arqueo, y el PUT entero con los
      // defaults borraría el tope de descuento y la lista de precios que
      // otra pantalla había configurado. Lo que no viene en el body se
      // queda como está.
      `INSERT INTO vta_parametros (tenant_id, umbral_diferencia_arqueo, descuento_maximo_pct,
                                  lista_precio_id, arqueo_por_denominacion,
                                  cobra_fuera_de_vetline)
       VALUES ($1, COALESCE($2, 2000), COALESCE($3, 10), $4, COALESCE($5, false),
               COALESCE($7, false))
       ON CONFLICT (tenant_id) DO UPDATE SET
         umbral_diferencia_arqueo =
           COALESCE($2, vta_parametros.umbral_diferencia_arqueo),
         descuento_maximo_pct = COALESCE($3, vta_parametros.descuento_maximo_pct),
         lista_precio_id = CASE WHEN $6::boolean THEN $4 ELSE vta_parametros.lista_precio_id END,
         arqueo_por_denominacion =
           COALESCE($5, vta_parametros.arqueo_por_denominacion),
         cobra_fuera_de_vetline =
           COALESCE($7, vta_parametros.cobra_fuera_de_vetline),
         actualizado_en = now()`,
      [
        req.auth!.tenantId,
        b.umbralDiferenciaArqueo ?? null,
        b.descuentoMaximoPct ?? null,
        b.listaPrecioId || null,
        b.arqueoPorDenominacion ?? null,
        // «La lista vino en el body», aunque haya venido en null: null
        // explícito significa «a precio base» y tiene que poder guardarse.
        Object.prototype.hasOwnProperty.call(b, "listaPrecioId"),
        // `?? null` y no `?? false`: con `false` cualquier pantalla que
        // guarde otro parámetro apagaría el interruptor sin querer, que
        // es el defecto que el COALESCE de arriba existe para evitar.
        typeof b.cobraFueraDeVetline === "boolean" ? b.cobraFueraDeVetline : null,
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /ventas/parámetros");
  }
});

/**
 * LOS CINCO REPORTES, en un endpoint con un parámetro.
 *
 * Uno y no cinco porque los cinco son la misma forma —agrupar lo cobrado
 * de un período por una dimensión— y cinco endpoints serían cinco
 * filtros de fecha implementados distinto.
 *
 * El cálculo NO vive acá: vive en `ventas/reportes.ts`, porque lo piden
 * dos caminos —esta pantalla y la exportación— y una consulta escrita
 * dos veces es un reporte que un día dice dos cosas distintas.
 */
ventasRouter.get("/reportes/:cual", async (req, res) => {
  const desde = String(req.query.desde ?? "");
  const hasta = String(req.query.hasta ?? "");
  if (!desde || !hasta) {
    return res.status(400).json({ error: "El reporte se pide para un período: desde y hasta." });
  }
  if (!esReporteConocido(req.params.cual)) {
    return res.status(404).json({ error: "Ese reporte no existe." });
  }
  try {
    res.json(await reporteDeVentas(req.db!, req.params.cual, desde, hasta));
  } catch (err) {
    fallo(res, err, `GET /ventas/reportes/${req.params.cual}`);
  }
});

/**
 * El mismo reporte, como archivo.
 *
 * Se arma EN EL BACKEND y con los mismos filtros que la pantalla: un
 * Excel armado en el navegador con las filas que alcanzó a traer la
 * tabla es un archivo que no coincide con el reporte.
 */
ventasRouter.get("/reportes/:cual/exportar", async (req, res) => {
  const desde = String(req.query.desde ?? "");
  const hasta = String(req.query.hasta ?? "");
  const formato = String(req.query.formato ?? "excel");
  if (!desde || !hasta) {
    return res.status(400).json({ error: "El reporte se pide para un período: desde y hasta." });
  }
  if (!esReporteConocido(req.params.cual)) {
    return res.status(404).json({ error: "Ese reporte no existe." });
  }
  if (formato !== "excel" && formato !== "pdf") {
    return res.status(400).json({ error: "Formato: excel o pdf." });
  }
  try {
    const r = await reporteDeVentas(req.db!, req.params.cual, desde, hasta);
    const tabla = {
      titulo: r.titulo,
      // El período va en el archivo: un reporte sin su período es un
      // número que nadie puede volver a reproducir. Si el reporte lo
      // ignora, el archivo lo dice.
      subtitulo: r.ignoraPeriodo
        ? "Saldos al día de hoy (este reporte no depende del período)"
        : `Del ${desde} al ${hasta}`,
      columnas: r.columnas,
      filas: r.filas,
    };
    const nombre = nombreDeArchivo(r.titulo, formato === "excel" ? "xlsx" : "pdf", req.auth!.zonaHoraria);
    const marca = await marcaYAutor(req);
    const cuerpo = formato === "excel" ? aExcel(tabla, marca) : await aPdf(tabla, marca);
    res.setHeader(
      "Content-Type",
      formato === "excel"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
    res.send(cuerpo);
  } catch (err) {
    fallo(res, err, `GET /ventas/reportes/${req.params.cual}/exportar`);
  }
});
