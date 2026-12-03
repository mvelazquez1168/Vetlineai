import { Request, Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereVentasParaLeer } from "../tenantModulos";
import { aExcel, aPdf, nombreDeArchivo } from "../exportacion/tabla";
import { marcaDeLaClinica } from "../pdf/marcaPdf";
import { fechaHoyEnZona } from "../fecha";
import {
  Alcance,
  Periodo,
  descomponerTransaccionTicket,
  estadoDeLaSerie,
  reconciliacion,
  resumenPor,
  serieMensual,
} from "../estacionalidad/serie";
import {
  atipicosDe,
  desestacionalizada,
  indicesDe,
  mapaDiaHora,
  minimos,
  quiebresDe,
} from "../estacionalidad/indices";
import {
  errorReal,
  guardarSupuesto,
  pronosticoGuardado,
  quitarSupuesto,
  supuestosActivos,
} from "../estacionalidad/pronostico";
import {
  calendarioDePicos,
  capacidadPorFranja,
  compraEstacional,
  diagnosticoDeVentas,
  picosYValles,
  presupuestoEstacionalizado,
  tendenciaPorLinea,
  ventasContraEstacionalidad,
} from "../estacionalidad/diagnosticos";
import { borrarEvento, eventosDe, guardarEvento } from "../estacionalidad/eventos";
import { semanasQueSeSaturan } from "../estacionalidad/saturacion";
import { recalcularTodoDe } from "../jobs/estacionalidad.job";

// ---------------------------------------------------------------------
// VENTAS, ESTACIONALIDAD Y PROYECCIÓN — prompt 13b.
//
// TRES PERMISOS, Y CADA UNO PROTEGE ALGO DISTINTO (§11):
//
//   · `ventas.analisis_ver` — leer. Dirección y contador.
//   · `ventas.proyeccion_ajustar` — tocar un supuesto manual o marcar un
//     mes como atípico. Solo dirección: las dos cosas cambian el número
//     con el que la clínica compra y presupuesta.
//   · `calendario_eventos.editar` — corregir las fechas del año.
//
// LO QUE ESTAS RUTAS NO HACEN: calcular. Leen de las tablas que dejó el
// trabajo nocturno. La única que calcula es `POST /recalcular`, y existe
// porque quien acaba de cargar las ventas del día no tiene por qué
// esperar hasta la noche.
// ---------------------------------------------------------------------

export const estacionalidadRouter = Router();
estacionalidadRouter.use(authenticate, withTenantClient, soloPersonalDeLaClinica());
// LEER NO ES OPERAR: ver el comentario de `metricas.routes.ts` y
// `requiereVentasParaLeer` en `tenantModulos.ts`.
estacionalidadRouter.use(requiereVentasParaLeer());

function periodoDe(req: Request, mesesAtras = 24): Periodo {
  const hoy = fechaHoyEnZona(req.auth!.zonaHoraria);
  const porOmision = new Date(`${hoy}T00:00:00Z`);
  porOmision.setUTCMonth(porOmision.getUTCMonth() - mesesAtras);
  const desde = String(req.query.desde ?? porOmision.toISOString().slice(0, 10));
  const hasta = String(req.query.hasta ?? hoy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    throw new Error("Las fechas van en formato AAAA-MM-DD.");
  }
  if (desde > hasta) throw new Error("La fecha de inicio es posterior a la del final.");
  return { desde, hasta };
}

/** El mismo período, un año antes. Es la comparación que pide la §2. */
function unAnioAntes(p: Periodo): Periodo {
  const mover = (f: string) => {
    const d = new Date(`${f}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    return d.toISOString().slice(0, 10);
  };
  return { desde: mover(p.desde), hasta: mover(p.hasta) };
}

function alcanceDe(req: Request): { alcance: Alcance; clave: string } {
  const a = String(req.query.alcance ?? "total");
  if (a !== "total" && a !== "linea" && a !== "categoria" && a !== "producto") {
    throw new Error("El alcance va en «total», «linea», «categoría» o «producto».");
  }
  const clave = a === "total" ? "" : String(req.query.clave ?? "");
  if (a !== "total" && clave === "") {
    throw new Error("Falta la clave del alcance (la línea, la categoría o el producto).");
  }
  return { alcance: a, clave };
}

/** Quién pidió el archivo. El token no trae el nombre: se lee. */
async function nombreDeQuienPide(req: Request): Promise<string> {
  const r = await req.db!.query<{ nombre: string }>(
    `SELECT nombre FROM personas WHERE id = $1`,
    [req.auth!.userId]
  );
  return r.rows[0]?.nombre ?? "—";
}

function fallo(res: Response, err: unknown, donde: string) {
  const mensaje = err instanceof Error ? err.message : "Error inesperado.";
  if (/formato|posterior|no existe|no es de esta|Falta|va en|Escriba|mayor que/i.test(mensaje)) {
    return res.status(400).json({ error: mensaje });
  }
  console.error(`[estacionalidad] ${donde}:`, err);
  res.status(500).json({ error: "No se pudo calcular." });
}

// ---------------------------------------------------------------------
// §1 — El estado de la serie, que va al pie de todas las pantallas
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/estado",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const estado = await estadoDeLaSerie(req.db!, req.auth!.tenantId!);
      const min = await minimos(req.db!, req.auth!.tenantId!);
      res.json({
        estado,
        minimos: min,
        // Qué se puede hacer con lo que hay. La pantalla no tiene que
        // deducirlo comparando meses contra mínimos: si lo dedujera,
        // lo deduciría distinto que el backend.
        alcanza: {
          indicesMensuales: (estado?.meses ?? 0) >= min.meses,
          faltanMeses: Math.max(0, min.meses - (estado?.meses ?? 0)),
        },
      });
    } catch (err) {
      fallo(res, err, "estado");
    }
  }
);

estacionalidadRouter.post(
  "/recalcular",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const nombre = await req.db!
        .query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
          req.auth!.tenantId,
        ])
        .then((r) => r.rows[0]?.nombre ?? "esta clínica");
      const r = await recalcularTodoDe(req.db!, req.auth!.tenantId!, nombre);
      res.json(r);
    } catch (err) {
      fallo(res, err, "recalcular");
    }
  }
);

// ---------------------------------------------------------------------
// §2 — Resumen: volumen, descomposición y comparación
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/resumen",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 12);
      const comparacion = unAnioAntes(p);
      const eje = String(req.query.eje ?? "linea");
      if (!["linea", "categoria", "producto", "servicio", "medico"].includes(eje)) {
        throw new Error("El eje va en «linea», «categoría», «producto», «servicio» o «médico».");
      }
      const filtros = {
        linea: req.query.linea ? String(req.query.linea) : null,
        categoria: req.query.categoria ? String(req.query.categoria) : null,
        medicoId: req.query.medicoId ? String(req.query.medicoId) : null,
      };
      const filas = await resumenPor(
        req.db!,
        req.auth!.tenantId!,
        eje as "linea" | "categoria" | "producto" | "servicio" | "medico",
        p,
        comparacion,
        filtros
      );

      // La descomposición transacciones × ticket, sobre el total del
      // período. La de tres factores vive en el 13 y no se repite.
      const totales = filas.reduce(
        (a, f) => ({ monto: a.monto + f.monto, cargos: a.cargos + f.cargos }),
        { monto: 0, cargos: 0 }
      );
      const anteriorFilas = await resumenPor(
        req.db!,
        req.auth!.tenantId!,
        eje as "linea",
        comparacion,
        comparacion,
        filtros
      );
      const totalesAnterior = anteriorFilas.reduce(
        (a, f) => ({ monto: a.monto + f.monto, cargos: a.cargos + f.cargos }),
        { monto: 0, cargos: 0 }
      );

      const rec = await reconciliacion(req.db!, req.auth!.tenantId!, p);

      res.json({
        periodo: p,
        comparacion,
        eje,
        filas,
        totales,
        descomposicion: descomponerTransaccionTicket(totales, totalesAnterior),
        // Los crecimientos y las caídas: la misma lista ordenada de dos
        // formas, no dos consultas.
        crecimientos: [...filas]
          .filter((f) => f.variacion !== null)
          .sort((a, b) => (b.variacion ?? 0) - (a.variacion ?? 0))
          .slice(0, 5),
        caidas: [...filas]
          .filter((f) => f.variacion !== null)
          .sort((a, b) => (a.variacion ?? 0) - (b.variacion ?? 0))
          .slice(0, 5),
        reconciliacion: rec,
      });
    } catch (err) {
      fallo(res, err, "resumen");
    }
  }
);

estacionalidadRouter.get(
  "/resumen/exportar",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 12);
      const comparacion = unAnioAntes(p);
      const eje = String(req.query.eje ?? "linea") as "linea";
      const filas = await resumenPor(req.db!, req.auth!.tenantId!, eje, p, comparacion, {});
      const rec = await reconciliacion(req.db!, req.auth!.tenantId!, p);
      const formato = String(req.query.formato ?? "pdf");

      const tabla = {
        titulo: "Ventas por " + eje,
        subtitulo: `Del ${p.desde} al ${p.hasta}, contra ${comparacion.desde} a ${comparacion.hasta}`,
        columnas: [
          { clave: "etiqueta", titulo: "Concepto", tipo: "texto" as const },
          { clave: "monto", titulo: "Venta", tipo: "dinero" as const },
          { clave: "unidades", titulo: "Unidades", tipo: "numero" as const },
          { clave: "cargos", titulo: "Transacciones", tipo: "numero" as const },
          { clave: "anterior", titulo: "Año anterior", tipo: "dinero" as const },
          { clave: "variacion", titulo: "Variación", tipo: "texto" as const },
        ],
        filas: filas.map((f) => ({
          etiqueta: f.etiqueta,
          monto: f.monto,
          unidades: f.unidades,
          cargos: f.cargos,
          anterior: f.anterior,
          variacion: f.variacion === null ? "—" : `${(f.variacion * 100).toFixed(1)} %`,
        })),
        // EL AVISO VA IMPRESO: este total no es el de «Ingresos» del
        // dashboard, y un archivo que circula sin decirlo genera una
        // discusión de una hora en la próxima reunión.
        aviso: rec.lectura,
      };

      // LA MARCA, ANTES DE ELEGIR EL FORMATO (revisión del 2026-11-30).
      // DEFECTO REAL: estaba resuelta DEBAJO de esta rama, así que el
      // PDF salía con el logo de la clínica y el Excel del mismo botón
      // salía anónimo. Los dos son el mismo documento en dos formatos.
      const marca = await marcaDeLaClinica(req.db!, req.auth!.tenantId!);
      const usuario = await nombreDeQuienPide(req);
      if (formato === "excel") {
        const buf = await aExcel(tabla, { marca, usuario });
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${nombreDeArchivo("ventas-" + eje, "xlsx", req.auth!.zonaHoraria)}"`
        );
        return res.send(buf);
      }
      const pdf = await aPdf(tabla, { marca, usuario });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreDeArchivo("ventas-" + eje, "pdf", req.auth!.zonaHoraria)}"`
      );
      res.send(pdf);
    } catch (err) {
      fallo(res, err, "resumen/exportar");
    }
  }
);

// ---------------------------------------------------------------------
// §3 — Estacionalidad
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/indices",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const { alcance, clave } = alcanceDe(req);
      const min = await minimos(req.db!, req.auth!.tenantId!);
      const idx = await indicesDe(req.db!, req.auth!.tenantId!, alcance, clave);
      const estado = await estadoDeLaSerie(req.db!, req.auth!.tenantId!);
      res.json({
        alcance,
        clave,
        ...idx,
        minimos: min,
        // SIN ÍNDICES, LA RAZÓN. Una pantalla vacía sin explicación se
        // lee como un error del sistema.
        datosInsuficientes:
          idx.mes.length === 0
            ? {
                meses: estado?.meses ?? 0,
                minimo: min.meses,
                lectura:
                  `Historia insuficiente: hay ${estado?.meses ?? 0} mes(es) con ventas y se ` +
                  `necesitan ${min.meses} para calcular índices por mes. El mínimo se cambia en ` +
                  `Administración › Políticas, con la advertencia de que un índice calculado ` +
                  `sobre un solo diciembre es ese diciembre.`,
              }
            : null,
      });
    } catch (err) {
      fallo(res, err, "indices");
    }
  }
);

estacionalidadRouter.get(
  "/mapa-dia-hora",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 12);
      const mapa = await mapaDiaHora(req.db!, req.auth!.tenantId!, p);
      const capacidad = await capacidadPorFranja(req.db!, req.auth!.tenantId!, p);
      res.json({ periodo: p, ...mapa, capacidad });
    } catch (err) {
      fallo(res, err, "mapa-dia-hora");
    }
  }
);

estacionalidadRouter.get(
  "/tendencia",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const { alcance, clave } = alcanceDe(req);
      const p = periodoDe(req, 48);
      const serie = await desestacionalizada(req.db!, req.auth!.tenantId!, alcance, clave, p);
      const quiebres = (await quiebresDe(req.db!, req.auth!.tenantId!)).filter(
        (q) => q.alcance === alcance && q.clave === clave
      );
      const porLinea = await tendenciaPorLinea(req.db!, req.auth!.tenantId!);
      const atipicos = await atipicosDe(req.db!, req.auth!.tenantId!);
      res.json({ alcance, clave, periodo: p, serie, quiebres, porLinea, atipicos });
    } catch (err) {
      fallo(res, err, "tendencia");
    }
  }
);

// ---------------------------------------------------------------------
// §5 — Atípicos: se PROPONEN y la dirección confirma
// ---------------------------------------------------------------------
estacionalidadRouter.patch(
  "/atipicos/:mes",
  exigirPermiso("ventas.proyeccion_ajustar"),
  async (req, res) => {
    try {
      const mes = String(req.params.mes);
      if (!/^\d{4}-\d{2}-01$/.test(mes)) {
        throw new Error("El mes va como AAAA-MM-01.");
      }
      const excluido = req.body?.excluido === true;
      const r = await req.db!.query(
        `UPDATE est_atipicos
            SET excluido = $3,
                excluido_por = CASE WHEN $3 THEN $4::uuid ELSE NULL END,
                excluido_en = CASE WHEN $3 THEN now() ELSE NULL END
          WHERE tenant_id = $1 AND mes = $2::date`,
        [req.auth!.tenantId, mes, excluido, req.auth!.userId]
      );
      if (r.rowCount === 0) {
        throw new Error("Ese mes no está propuesto como atípico en esta clínica.");
      }
      // EXCLUIR UN MES CAMBIA TODOS LOS ÍNDICES, así que hay que
      // recalcular. Dejarlo para la noche mostraría la pantalla con el
      // mes ya marcado y los números de antes.
      const nombre = "esta clínica";
      await recalcularTodoDe(req.db!, req.auth!.tenantId!, nombre);
      res.json({ mes, excluido, recalculado: true });
    } catch (err) {
      fallo(res, err, "atipicos");
    }
  }
);

// ---------------------------------------------------------------------
// §4 — Proyección
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/pronostico",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const { alcance, clave } = alcanceDe(req);
      const paso = String(req.query.paso ?? "mes");
      if (paso !== "mes" && paso !== "semana") {
        throw new Error("El paso va en «mes» o «semana».");
      }
      const guardado = await pronosticoGuardado(
        req.db!,
        req.auth!.tenantId!,
        alcance,
        clave,
        paso
      );
      const err = await errorReal(req.db!, req.auth!.tenantId!, alcance, clave);
      const sup = await supuestosActivos(req.db!, req.auth!.tenantId!, alcance, clave);
      const candidatos = await req.db!.query<{
        metodo: string;
        origenes: number;
        wape: string;
        mape: string | null;
        cobertura80: string | null;
        elegido: boolean;
      }>(
        `SELECT metodo, origenes, wape::text, mape::text, cobertura80::text, elegido
           FROM est_backtest
          WHERE tenant_id = $1 AND alcance = $2 AND alcance_clave = $3
          ORDER BY wape`,
        [req.auth!.tenantId, alcance, clave]
      );
      // La serie real, para dibujarla antes de la proyección.
      const historia = await serieMensual(req.db!, req.auth!.tenantId!, alcance, clave, {
        desde: new Date(new Date().setUTCMonth(new Date().getUTCMonth() - 36))
          .toISOString()
          .slice(0, 10),
        hasta: fechaHoyEnZona(req.auth!.zonaHoraria),
      });
      res.json({
        alcance,
        clave,
        paso,
        ...guardado,
        errorReal: err,
        supuestos: sup,
        candidatos: candidatos.rows.map((f) => ({
          metodo: f.metodo,
          origenes: f.origenes,
          wape: Number(f.wape),
          mape: f.mape === null ? null : Number(f.mape),
          cobertura80: f.cobertura80 === null ? null : Number(f.cobertura80),
          elegido: f.elegido,
        })),
        historia,
      });
    } catch (err) {
      fallo(res, err, "pronostico");
    }
  }
);

estacionalidadRouter.post(
  "/supuestos",
  exigirPermiso("ventas.proyeccion_ajustar"),
  async (req, res) => {
    try {
      const { alcance, clave } = {
        alcance: String(req.body?.alcance ?? "total") as Alcance,
        clave: String(req.body?.clave ?? ""),
      };
      const id = await guardarSupuesto(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        alcance,
        clave,
        desde: String(req.body?.desde ?? ""),
        hasta: req.body?.hasta ? String(req.body.hasta) : null,
        factor: Number(req.body?.factor),
        motivo: String(req.body?.motivo ?? ""),
      });
      res.status(201).json({ id });
    } catch (err) {
      fallo(res, err, "supuestos");
    }
  }
);

estacionalidadRouter.delete(
  "/supuestos/:id",
  exigirPermiso("ventas.proyeccion_ajustar"),
  async (req, res) => {
    try {
      await quitarSupuesto(req.db!, req.auth!.tenantId!, String(req.params.id));
      res.json({ quitado: true });
    } catch (err) {
      fallo(res, err, "supuestos/quitar");
    }
  }
);

// ---------------------------------------------------------------------
// §3.1 — El calendario de eventos
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/eventos",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const anio = Number(req.query.anio ?? new Date().getUTCFullYear());
      if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) {
        throw new Error("El año va entre 2000 y 2100.");
      }
      const eventos = await eventosDe(
        req.db!,
        req.auth!.tenantId!,
        `${anio}-01-01`,
        `${anio}-12-31`
      );
      res.json({
        anio,
        eventos,
        // Cuántos esperan confirmación. Es lo que la pantalla usa para
        // el aviso de «revise las fechas de este año».
        porRevisar: eventos.filter((e) => e.revisar).length,
      });
    } catch (err) {
      fallo(res, err, "eventos");
    }
  }
);

estacionalidadRouter.post(
  "/eventos",
  exigirPermiso("calendario_eventos.editar"),
  async (req, res) => {
    try {
      const tipo = String(req.body?.tipo ?? "propio");
      if (!["feriado", "temporada", "pago", "propio"].includes(tipo)) {
        throw new Error("El tipo va en «feriado», «temporada», «pago» o «propio».");
      }
      const id = await guardarEvento(req.db!, req.auth!.tenantId!, {
        id: req.body?.id ?? null,
        clave: req.body?.clave ?? null,
        nombre: String(req.body?.nombre ?? "").trim(),
        tipo: tipo as "feriado" | "temporada" | "pago" | "propio",
        desde: String(req.body?.desde ?? ""),
        hasta: String(req.body?.hasta ?? req.body?.desde ?? ""),
        cierra: req.body?.cierra === true,
        nota: req.body?.nota ?? null,
      });
      res.status(201).json({ id });
    } catch (err) {
      fallo(res, err, "eventos/guardar");
    }
  }
);

estacionalidadRouter.delete(
  "/eventos/:id",
  exigirPermiso("calendario_eventos.editar"),
  async (req, res) => {
    try {
      await borrarEvento(req.db!, req.auth!.tenantId!, String(req.params.id));
      res.json({ borrado: true });
    } catch (err) {
      fallo(res, err, "eventos/borrar");
    }
  }
);

// ---------------------------------------------------------------------
// §7 — Los diagnósticos, que son lo que el 16b pide como herramienta
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/diagnostico",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const p = periodoDe(req, 1);
      res.json(await diagnosticoDeVentas(req.db!, req.auth!.tenantId!, p));
    } catch (err) {
      fallo(res, err, "diagnostico");
    }
  }
);

estacionalidadRouter.get(
  "/diagnostico/contra-estacionalidad",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      res.json(await ventasContraEstacionalidad(req.db!, req.auth!.tenantId!, periodoDe(req, 1)));
    } catch (err) {
      fallo(res, err, "contra-estacionalidad");
    }
  }
);

estacionalidadRouter.get(
  "/calendario-picos",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const meses = Number(req.query.meses ?? 12);
      const picos =
        meses === 12
          ? await calendarioDePicos(req.db!, req.auth!.tenantId!)
          : await picosYValles(req.db!, req.auth!.tenantId!, Math.max(1, Math.min(12, meses)));
      const eventos = await eventosDe(
        req.db!,
        req.auth!.tenantId!,
        fechaHoyEnZona(req.auth!.zonaHoraria),
        new Date(new Date().setUTCMonth(new Date().getUTCMonth() + 12))
          .toISOString()
          .slice(0, 10)
      );
      res.json({ picos, eventos });
    } catch (err) {
      fallo(res, err, "calendario-picos");
    }
  }
);

estacionalidadRouter.get(
  "/compra-estacional",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const hoy = new Date();
      const porOmision = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1))
        .toISOString()
        .slice(0, 10);
      const mes = String(req.query.mes ?? porOmision);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(mes)) throw new Error("El mes va como AAAA-MM-01.");
      res.json({
        mes,
        productos: await compraEstacional(req.db!, req.auth!.tenantId!, mes),
      });
    } catch (err) {
      fallo(res, err, "compra-estacional");
    }
  }
);

// ---------------------------------------------------------------------
// §6 — El presupuesto estacionalizado, que el 10b va a consumir
// ---------------------------------------------------------------------
estacionalidadRouter.get(
  "/presupuesto",
  exigirPermiso("ventas.analisis_ver"),
  async (req, res) => {
    try {
      const meta = Number(req.query.meta);
      if (!Number.isFinite(meta) || meta <= 0) {
        throw new Error("La meta anual va como un número mayor que cero.");
      }
      const anio = Number(req.query.anio ?? new Date().getUTCFullYear() + 1);
      const { alcance, clave } = alcanceDe(req);
      res.json(
        await presupuestoEstacionalizado(req.db!, req.auth!.tenantId!, meta, anio, alcance, clave)
      );
    } catch (err) {
      fallo(res, err, "presupuesto");
    }
  }
);

// ---------------------------------------------------------------------
// §6 — LAS SEMANAS QUE SE VAN A SATURAR (para la agenda)
//
// `agenda.ver` y NO `ventas.analisis_ver`: esto lo mira la recepción
// cuando agenda, y la recepción no tiene el permiso de análisis. Lo que
// devuelve son citas y horas de la clínica, no plata.
// ---------------------------------------------------------------------
estacionalidadRouter.get("/saturacion", exigirPermiso("agenda.ver"), async (req, res) => {
  try {
    const semanas = Math.min(12, Math.max(1, Number(req.query.semanas ?? 4)));
    res.json(await semanasQueSeSaturan(req.db!, req.auth!.tenantId!, semanas));
  } catch (err) {
    fallo(res, err, "saturacion");
  }
});
