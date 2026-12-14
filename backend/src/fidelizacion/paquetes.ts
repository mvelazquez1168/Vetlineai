import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { politicaNumero } from "../clinica/politicas";
import { abrirCuenta, agregarCargo } from "../ventas/cuentas";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// PAQUETES PREPAGADOS — prompt 15b, parte A.
//
// El cliente paga por adelantado y la clínica le DEBE ese servicio hasta
// entregarlo. Todo lo que sigue está escrito alrededor de esa idea:
//
//   · el saldo se descuenta al CONSUMIR, no al vender;
//   · el ingreso se reconoce al consumir, por el VALOR DE REFERENCIA;
//   · lo cobrado y no consumido es un PASIVO, y se puede mirar a una
//     fecha;
//   · un paquete vendido conserva las condiciones con que se compró,
//     aunque la plantilla cambie después.
//
// ---------------------------------------------------------------------
// POR QUÉ LAS PLANTILLAS SE VERSIONAN
// ---------------------------------------------------------------------
//
// Cambiar el precio o los componentes de una plantilla crea una VERSIÓN
// NUEVA y deja la anterior como no vigente. Los paquetes ya vendidos
// apuntan a su versión, así que:
//
//   · el cliente que compró «5 baños por ₡40 000» sigue teniendo 5 baños
//     aunque mañana el paquete pase a 4;
//   · la rentabilidad por plantilla se puede comparar en el tiempo,
//     porque cada versión es una cosa fija.
//
// Lo contrario —editar la plantilla en el lugar— significa que un
// paquete vendido cambia de contenido sin que nadie lo decida, y eso no
// se puede explicar a un cliente.
// ---------------------------------------------------------------------

export type Alcance = "una_mascota" | "compartido" | "cualquier_mascota";
export type AlVencer = "se_pierde" | "credito" | "gracia";
export type Cancelacion = "sin_reembolso" | "con_cargo" | "completo";
export type FacturaAl = "vender" | "consumir";

export interface ComponenteEntrada {
  id?: string;
  etiqueta: string;
  presentacionId?: string | null;
  servicioId?: string | null;
  grupo?: { servicios?: string[]; presentaciones?: string[] } | null;
  cantidad: number;
  intervaloMinDias?: number | null;
  calendario?: { tipo: "edad_semanas" | "cada_dias"; valores?: number[]; valor?: number } | null;
  valorReferencia?: number | null;
  codigoCabys?: string | null;
  codigoTarifaIva?: string | null;
}

export interface PlantillaEntrada {
  codigo: string;
  nombre: string;
  descripcion?: string | null;
  categoria: string;
  color?: string | null;
  precio?: number | null;
  descuentoPct?: number | null;
  alcance: Alcance;
  restricciones?: Record<string, unknown>;
  vigenciaDias: number;
  vigenciaDesde: "compra" | "primer_uso";
  alVencer: AlVencer;
  alVencerPct?: number | null;
  graciaDias?: number | null;
  beneficios?: Array<{ linea?: string; servicioId?: string; porcentaje: number }>;
  activa?: boolean;
  ventaDesde?: string | null;
  ventaHasta?: string | null;
  cupoMaximo?: number | null;
  venderEnAtencion?: boolean;
  permiteCongelar?: boolean;
  permiteTransferir?: boolean;
  cancelacion: Cancelacion;
  cancelacionCargoPct?: number;
  facturaAl: FacturaAl;
  codigoCabys?: string | null;
  codigoTarifaIva?: string | null;
  lineaNegocio?: string | null;
  componentes: ComponenteEntrada[];
}

export class PaqueteInvalido extends Error {}

export interface EconomiaDelPaquete {
  /** La suma de los componentes a precio de lista. */
  precioDeLista: number;
  precio: number;
  ahorroCliente: number;
  ahorroPct: number | null;
  /** Lo que cuesta entregar el paquete completo. */
  costoEstimado: number;
  /** Cuántos componentes no tienen costo cargado: el costo está bajo. */
  componentesSinCosto: number;
  margen: number;
  margenPct: number | null;
  margenMinimo: number;
  /** `true` cuando hace falta la autorización de dirección. */
  bajoElMinimo: boolean;
}

/**
 * La economía de una plantilla: lista, ahorro, costo y margen.
 *
 * SE CALCULA ANTES DE GUARDAR Y SE MUESTRA EN LA PANTALLA. El prompt lo
 * pide así y tiene un motivo concreto: un paquete es la forma más fácil
 * de vender a pérdida sin darse cuenta, porque el descuento se reparte
 * entre varios servicios y ninguno «se ve» barato.
 *
 * EL COSTO USA LA MISMA DEFINICIÓN QUE EL 10b —producto del inventario e
 * insumos de la receta del servicio—, importada de `finanzas/costos.ts`.
 * Si fuera otra, el margen del paquete y el de la pantalla de
 * rentabilidad dirían cosas distintas sobre el mismo servicio.
 */
export async function economia(
  db: PoolClient,
  tenantId: string,
  p: {
    precio?: number | null;
    descuentoPct?: number | null;
    componentes: ComponenteEntrada[];
  }
): Promise<EconomiaDelPaquete> {
  const margenMinimo = await politicaNumero(db, tenantId, "margen.minimo");

  let lista = 0;
  let costo = 0;
  let sinCosto = 0;

  for (const c of p.componentes) {
    const precioUnitario = await precioDeReferencia(db, tenantId, c);
    lista += precioUnitario * c.cantidad;
    const costoUnitario = await costoDeReferencia(db, tenantId, c);
    if (costoUnitario === null) sinCosto += 1;
    costo += (costoUnitario ?? 0) * c.cantidad;
  }

  const precio =
    p.precio !== null && p.precio !== undefined
      ? p.precio
      : Math.round(lista * (1 - (p.descuentoPct ?? 0) / 100) * 100) / 100;

  const margen = Math.round((precio - costo) * 100) / 100;
  const margenPct = precio > 0 ? Math.round((margen / precio) * 1000) / 10 : null;

  return {
    precioDeLista: Math.round(lista * 100) / 100,
    precio: Math.round(precio * 100) / 100,
    ahorroCliente: Math.round((lista - precio) * 100) / 100,
    ahorroPct: lista > 0 ? Math.round(((lista - precio) / lista) * 1000) / 10 : null,
    costoEstimado: Math.round(costo * 100) / 100,
    componentesSinCosto: sinCosto,
    margen,
    margenPct,
    margenMinimo,
    // SIN COSTO CARGADO NO SE PUEDE DECIR QUE ESTÁ BAJO EL MÍNIMO: el
    // margen aparente sería del 100 %. Se exige la autorización solo
    // cuando el costo es conocido y el margen es bajo de verdad.
    bajoElMinimo: sinCosto === 0 && margenPct !== null && margenPct < margenMinimo,
  };
}

/** El precio de lista de un componente. Con grupo, el promedio del grupo. */
async function precioDeReferencia(
  db: PoolClient,
  tenantId: string,
  c: ComponenteEntrada
): Promise<number> {
  if (c.servicioId) {
    const r = await db.query<{ precio: string }>(
      `SELECT precio::text FROM inv_servicios WHERE id = $1 AND tenant_id = $2`,
      [c.servicioId, tenantId]
    );
    return Number(r.rows[0]?.precio ?? 0);
  }
  if (c.presentacionId) {
    const r = await db.query<{ precio: string }>(
      `SELECT precio_venta::text AS precio FROM inv_presentaciones WHERE id = $1 AND tenant_id = $2`,
      [c.presentacionId, tenantId]
    );
    return Number(r.rows[0]?.precio ?? 0);
  }
  // CON UN GRUPO SE USA EL PROMEDIO, no el máximo ni el mínimo: «cualquier
  // vacuna de esta lista» vale, en promedio, lo que valen las de la
  // lista. El máximo haría ver un ahorro que no existe y el mínimo
  // esconderia el costo.
  const servicios = c.grupo?.servicios ?? [];
  const presentaciones = c.grupo?.presentaciones ?? [];
  const r = await db.query<{ promedio: string | null }>(
    `SELECT avg(precio)::text AS promedio FROM (
       SELECT precio FROM inv_servicios WHERE tenant_id = $1 AND id = ANY($2::uuid[])
       UNION ALL
       SELECT precio_venta FROM inv_presentaciones WHERE tenant_id = $1 AND id = ANY($3::uuid[])
     ) t`,
    [tenantId, servicios, presentaciones]
  );
  return Number(r.rows[0]?.promedio ?? 0);
}

/** El costo de un componente. `null` cuando no se puede saber. */
async function costoDeReferencia(
  db: PoolClient,
  tenantId: string,
  c: ComponenteEntrada
): Promise<number | null> {
  if (c.presentacionId) {
    const r = await db.query<{ costo: string | null }>(
      `SELECT (pre.factor * cu.costo)::text AS costo
         FROM inv_presentaciones pre
         LEFT JOIN LATERAL (
           SELECT m.costo_unitario AS costo FROM inv_movimientos m
            WHERE m.tenant_id = $2 AND m.producto_id = pre.producto_id
              AND m.costo_unitario IS NOT NULL AND m.costo_unitario > 0
            ORDER BY m.creado_en DESC LIMIT 1
         ) cu ON true
        WHERE pre.id = $1 AND pre.tenant_id = $2`,
      [c.presentacionId, tenantId]
    );
    const v = r.rows[0]?.costo;
    return v === null || v === undefined ? null : Number(v);
  }
  if (c.servicioId) {
    // El costo de un servicio es su receta de insumos, con la misma
    // definición del 10b.
    const r = await db.query<{ costo: string | null; incompleto: boolean | null }>(
      `SELECT sum(si.cantidad * pre.factor * cu.costo)::text AS costo,
              bool_or(cu.costo IS NULL) AS incompleto
         FROM inv_servicio_insumos si
         JOIN inv_presentaciones pre ON pre.id = si.presentacion_id
         LEFT JOIN LATERAL (
           SELECT m.costo_unitario AS costo FROM inv_movimientos m
            WHERE m.tenant_id = $2 AND m.producto_id = pre.producto_id
              AND m.costo_unitario IS NOT NULL AND m.costo_unitario > 0
            ORDER BY m.creado_en DESC LIMIT 1
         ) cu ON true
        WHERE si.servicio_id = $1 AND si.tenant_id = $2`,
      [c.servicioId, tenantId]
    );
    if (!r.rows[0] || r.rows[0].costo === null) return null;
    return r.rows[0].incompleto ? null : Number(r.rows[0].costo);
  }
  return null;
}

/**
 * Guarda una plantilla. Si ya existe el código, crea una VERSIÓN NUEVA.
 *
 * Y si el margen queda bajo el mínimo, exige la autorización: es la
 * misma regla que la caja aplica a un descuento grande, y por el mismo
 * motivo.
 */
export async function guardarPlantilla(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  p: PlantillaEntrada,
  opciones: { autorizadoPor?: string | null } = {}
): Promise<{ id: string; version: number; economia: EconomiaDelPaquete }> {
  if (!p.codigo?.trim()) throw new PaqueteInvalido("La plantilla necesita un código interno.");
  if (!p.nombre?.trim()) throw new PaqueteInvalido("La plantilla necesita un nombre.");
  if (p.componentes.length === 0) {
    throw new PaqueteInvalido("Un paquete sin componentes no cubre nada.");
  }
  for (const c of p.componentes) {
    const formas = [c.presentacionId, c.servicioId, c.grupo].filter((x) => x).length;
    if (formas !== 1) {
      throw new PaqueteInvalido(
        `El componente «${c.etiqueta}» tiene que cubrir un producto, un servicio o un grupo: una sola de las tres.`
      );
    }
    if (!(c.cantidad > 0)) {
      throw new PaqueteInvalido(`El componente «${c.etiqueta}» necesita una cantidad mayor que cero.`);
    }
  }

  const eco = await economia(db, tenantId, p);
  if (eco.bajoElMinimo && !opciones.autorizadoPor) {
    throw new PaqueteInvalido(
      `Ese paquete deja ${eco.margenPct} % de margen y el mínimo de la clínica es ${eco.margenMinimo} %. ` +
        `Hace falta la autorización de dirección para guardarlo así.`
    );
  }

  const anterior = await db.query<{ id: string; version: number }>(
    `SELECT id, version FROM fid_paquete_plantillas
      WHERE tenant_id = $1 AND codigo = $2 ORDER BY version DESC LIMIT 1`,
    [tenantId, p.codigo.trim()]
  );
  const version = (anterior.rows[0]?.version ?? 0) + 1;
  if (anterior.rowCount) {
    // LA ANTERIOR DEJA DE SER VIGENTE Y NO SE BORRA: los paquetes
    // vendidos siguen apuntando a ella.
    await db.query(
      `UPDATE fid_paquete_plantillas SET vigente = false
        WHERE tenant_id = $1 AND codigo = $2`,
      [tenantId, p.codigo.trim()]
    );
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO fid_paquete_plantillas
       (tenant_id, codigo, version, vigente, nombre, descripcion, categoria, color,
        precio, descuento_pct, margen_autorizado_por, margen_autorizado_en,
        alcance, restricciones, vigencia_dias, vigencia_desde, al_vencer, al_vencer_pct,
        gracia_dias, beneficios, activa, venta_desde, venta_hasta, cupo_maximo,
        vender_en_atencion, permite_congelar, permite_transferir, cancelacion,
        cancelacion_cargo_pct, factura_al, codigo_cabys, codigo_tarifa_iva, linea_negocio,
        creado_por)
     VALUES ($1,$2,$3,true,$4,$5,$6,$7,
             $8,$9,$10, CASE WHEN $10::uuid IS NULL THEN NULL ELSE now() END,
             $11,$12::jsonb,$13,$14,$15,$16,
             $17,$18::jsonb,$19,$20::date,$21::date,$22,
             $23,$24,$25,$26,
             $27,$28,$29,$30,$31,
             $32)
     RETURNING id`,
    [
      tenantId,
      p.codigo.trim(),
      version,
      p.nombre.trim(),
      p.descripcion ?? null,
      p.categoria,
      p.color ?? null,
      eco.precio,
      p.descuentoPct ?? null,
      opciones.autorizadoPor ?? null,
      p.alcance,
      JSON.stringify(p.restricciones ?? {}),
      p.vigenciaDias,
      p.vigenciaDesde,
      p.alVencer,
      p.alVencerPct ?? null,
      p.graciaDias ?? null,
      JSON.stringify(p.beneficios ?? []),
      p.activa ?? true,
      p.ventaDesde ?? null,
      p.ventaHasta ?? null,
      p.cupoMaximo ?? null,
      p.venderEnAtencion ?? true,
      p.permiteCongelar ?? true,
      p.permiteTransferir ?? false,
      p.cancelacion,
      p.cancelacionCargoPct ?? 10,
      p.facturaAl,
      p.codigoCabys ?? null,
      p.codigoTarifaIva ?? null,
      p.lineaNegocio ?? null,
      personaId,
    ]
  );
  const plantillaId = r.rows[0].id;

  // Los componentes, con su valor de referencia resuelto.
  for (const [i, c] of p.componentes.entries()) {
    const precioUnitario = await precioDeReferencia(db, tenantId, c);
    // EL VALOR DE REFERENCIA POR OMISIÓN ES EL PRECIO DE LISTA CON EL
    // DESCUENTO DEL PAQUETE: si el cliente pagó un 20 % menos, cada
    // sesión vale un 20 % menos, y eso es lo que se reconoce como
    // ingreso y lo que se devuelve si se cancela.
    const valor =
      c.valorReferencia ??
      (eco.precioDeLista > 0
        ? Math.round(precioUnitario * (eco.precio / eco.precioDeLista) * 100) / 100
        : 0);
    await db.query(
      `INSERT INTO fid_paquete_componentes
         (tenant_id, plantilla_id, orden, etiqueta, presentacion_id, servicio_id, grupo,
          cantidad, intervalo_min_dias, calendario, valor_referencia, codigo_cabys, codigo_tarifa_iva)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13)`,
      [
        tenantId,
        plantillaId,
        i + 1,
        c.etiqueta,
        c.presentacionId ?? null,
        c.servicioId ?? null,
        c.grupo ? JSON.stringify(c.grupo) : null,
        c.cantidad,
        c.intervaloMinDias ?? null,
        c.calendario ? JSON.stringify(c.calendario) : null,
        valor,
        c.codigoCabys ?? null,
        c.codigoTarifaIva ?? null,
      ]
    );
  }

  return { id: plantillaId, version, economia: eco };
}

export interface PlantillaConTodo {
  id: string;
  codigo: string;
  version: number;
  vigente: boolean;
  nombre: string;
  descripcion: string | null;
  categoria: string;
  precio: number;
  alcance: Alcance;
  restricciones: Record<string, unknown>;
  vigenciaDias: number;
  vigenciaDesde: string;
  alVencer: string;
  alVencerPct: number | null;
  graciaDias: number | null;
  beneficios: unknown[];
  activa: boolean;
  cupoMaximo: number | null;
  venderEnAtencion: boolean;
  permiteCongelar: boolean;
  permiteTransferir: boolean;
  cancelacion: string;
  cancelacionCargoPct: number;
  facturaAl: string;
  codigoCabys: string | null;
  codigoTarifaIva: string | null;
  lineaNegocio: string | null;
  vendidos: number;
  componentes: Array<{
    id: string;
    etiqueta: string;
    presentacionId: string | null;
    servicioId: string | null;
    grupo: { servicios?: string[]; presentaciones?: string[] } | null;
    cantidad: number;
    intervaloMinDias: number | null;
    calendario: unknown;
    valorReferencia: number;
  }>;
}

export async function plantillas(
  db: PoolClient,
  tenantId: string,
  opciones: { soloVigentes?: boolean } = {}
): Promise<PlantillaConTodo[]> {
  const r = await db.query<Record<string, unknown>>(
    `SELECT p.*, (SELECT count(*) FROM fid_paquetes q WHERE q.plantilla_id = p.id)::int AS vendidos
       FROM fid_paquete_plantillas p
      WHERE p.tenant_id = $1 AND ($2::boolean IS NOT TRUE OR p.vigente)
      ORDER BY p.categoria, p.nombre, p.version DESC`,
    [tenantId, opciones.soloVigentes ?? false]
  );
  const comps = await db.query<Record<string, unknown>>(
    `SELECT c.* FROM fid_paquete_componentes c
      WHERE c.tenant_id = $1 ORDER BY c.orden`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: String(f.id),
    codigo: String(f.codigo),
    version: Number(f.version),
    vigente: Boolean(f.vigente),
    nombre: String(f.nombre),
    descripcion: (f.descripcion as string) ?? null,
    categoria: String(f.categoria),
    precio: Number(f.precio),
    alcance: f.alcance as Alcance,
    restricciones: (f.restricciones as Record<string, unknown>) ?? {},
    vigenciaDias: Number(f.vigencia_dias),
    vigenciaDesde: String(f.vigencia_desde),
    alVencer: String(f.al_vencer),
    alVencerPct: f.al_vencer_pct === null ? null : Number(f.al_vencer_pct),
    graciaDias: f.gracia_dias === null ? null : Number(f.gracia_dias),
    beneficios: (f.beneficios as unknown[]) ?? [],
    activa: Boolean(f.activa),
    cupoMaximo: f.cupo_maximo === null ? null : Number(f.cupo_maximo),
    venderEnAtencion: Boolean(f.vender_en_atencion),
    permiteCongelar: Boolean(f.permite_congelar),
    permiteTransferir: Boolean(f.permite_transferir),
    cancelacion: String(f.cancelacion),
    cancelacionCargoPct: Number(f.cancelacion_cargo_pct),
    facturaAl: String(f.factura_al),
    codigoCabys: (f.codigo_cabys as string) ?? null,
    codigoTarifaIva: (f.codigo_tarifa_iva as string) ?? null,
    lineaNegocio: (f.linea_negocio as string) ?? null,
    vendidos: Number(f.vendidos),
    componentes: comps.rows
      .filter((c) => c.plantilla_id === f.id)
      .map((c) => ({
        id: String(c.id),
        etiqueta: String(c.etiqueta),
        presentacionId: (c.presentacion_id as string) ?? null,
        servicioId: (c.servicio_id as string) ?? null,
        grupo: (c.grupo as { servicios?: string[]; presentaciones?: string[] }) ?? null,
        cantidad: Number(c.cantidad),
        intervaloMinDias: c.intervalo_min_dias === null ? null : Number(c.intervalo_min_dias),
        calendario: c.calendario ?? null,
        valorReferencia: Number(c.valor_referencia),
      })),
  }));
}

/**
 * Lo que le falta a una plantilla para poder venderse.
 *
 * Lista vacia = se puede activar. Son FRASES, no codigos: las lee quien
 * configura el catalogo, no un programa.
 *
 * POR QUE EXISTE (2026-12-01): las tres plantillas de demostracion
 * estaban activas con `codigo_tarifa_iva` en NULL, y por eso el paquete
 * se vendia sin impuesto. Validar al activar es lo que impide que vuelva
 * a pasar; `TARIFA_IVA_POR_OMISION` en la caja es el piso para que una
 * linea vieja no declare mas de lo que cobra, no un permiso para no
 * declarar.
 *
 * SOLO CUANDO FACTURA AL VENDER. Con `factura_al = consumir` la venta no
 * es una linea de factura —entra como anticipo— y el impuesto lo lleva
 * cada sesion con la tarifa del servicio consumido: exigirle una tarifa
 * a la plantilla ahi seria pedir un dato que nadie va a usar.
 */
export function faltaParaVender(pl: {
  facturaAl: string;
  codigoCabys?: string | null;
  codigoTarifaIva?: string | null;
}): string[] {
  if (pl.facturaAl !== "vender") return [];
  const falta: string[] = [];
  if (!pl.codigoCabys) {
    falta.push(
      "el código CABYS: Hacienda lo exige en cada linea del comprobante y el paquete es una linea"
    );
  }
  if (!pl.codigoTarifaIva) {
    falta.push(
      "la tarifa de IVA: sin ella el paquete se cobraria sin impuesto y el comprobante lo " +
        "declararia igual. Si el paquete no lleva IVA, la tarifa es «exenta» (10), que también " +
        "se declara"
    );
  }
  return falta;
}

/**
 * LO QUE LE FALTA A CADA ÍTEM DEL PAQUETE PARA PODER FACTURARSE.
 *
 * Reporte de Medicavet: «la caja le pide un CABYS AL PAQUETE; lo correcto
 * es validar que cada producto o servicio incluido tenga el suyo».
 *
 * ---------------------------------------------------------------------
 * POR QUÉ HACEN FALTA LAS DOS VALIDACIONES, NO UNA EN VEZ DE LA OTRA
 * ---------------------------------------------------------------------
 *
 * Depende de cuándo factura el paquete, y son dos cosas distintas:
 *
 *   · `facturaAl = 'vender'` — el paquete ES una línea del comprobante,
 *     con su precio completo. Esa línea necesita SU código y SU tarifa,
 *     así que `faltaParaVender` no está de más. Pero una línea declara
 *     UNA sola tarifa: si adentro hay un servicio al 4 % y un producto
 *     al 13 %, el comprobante va a declarar todo a la del paquete y una
 *     de las dos queda mal. Eso hay que decirlo ANTES de activar, no
 *     después de facturar.
 *
 *   · `facturaAl = 'consumir'` — la venta entra como anticipo, sin IVA, y
 *     CADA SESIÓN es su propia línea con la tarifa del servicio que se
 *     consumió. Ahí el paquete no necesita código ninguno, y lo que sí
 *     necesita --y hasta hoy nadie comprobaba-- es que cada ítem tenga
 *     el suyo. Un paquete «consumir» con un servicio sin CABYS se
 *     activaba sin una palabra, y el problema aparecía recién el día que
 *     alguien usaba la sesión.
 *
 * ---------------------------------------------------------------------
 * LOS GRUPOS NO SE REVISAN ACÁ, Y SE DICE
 * ---------------------------------------------------------------------
 *
 * Un componente de tipo grupo («cualquiera de estos cinco servicios»)
 * resuelve qué se consume recién en el momento de usarlo. Comprobar los
 * cinco acá sería trabarle la activación a la clínica por un servicio
 * que tal vez nadie elija nunca. Se informan aparte, como aviso, para
 * que no pase por comprobado algo que no se comprobó.
 */
export interface FaltanteDeItem {
  etiqueta: string;
  /** `producto`, `servicio` o `grupo`. */
  clase: string;
  /** Qué le falta, en castellano. */
  falta: string;
}

export async function faltaEnLosItems(
  db: PoolClient,
  tenantId: string,
  plantillaId: string
): Promise<{ faltantes: FaltanteDeItem[]; avisos: string[] }> {
  const comps = await db.query<{
    etiqueta: string;
    clase: string;
    cabys: string | null;
    tarifa: string | null;
  }>(
    `SELECT c.etiqueta,
            CASE WHEN c.presentacion_id IS NOT NULL THEN 'producto'
                 WHEN c.servicio_id IS NOT NULL THEN 'servicio'
                 ELSE 'grupo' END AS clase,
            -- EL DEL COMPONENTE MANDA. La tabla de componentes tiene
            -- sus propias dos columnas desde la 191, para el caso en que
            -- dentro del paquete el ítem se declare distinto que suelto.
            -- Si están vacías, vale el del producto o el del servicio,
            -- que es lo normal: el código es del ítem, no del paquete.
            COALESCE(c.codigo_cabys, pro.codigo_cabys, s.codigo_cabys) AS cabys,
            COALESCE(c.codigo_tarifa_iva, pro.codigo_tarifa_iva, s.codigo_tarifa_iva) AS tarifa
       FROM fid_paquete_componentes c
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pro ON pro.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
      WHERE c.tenant_id = $1 AND c.plantilla_id = $2
      ORDER BY c.orden`,
    [tenantId, plantillaId]
  );

  const faltantes: FaltanteDeItem[] = [];
  const avisos: string[] = [];
  const tarifas = new Set<string>();

  for (const c of comps.rows) {
    if (c.clase === "grupo") {
      avisos.push(
        `«${c.etiqueta}» es un grupo: qué se consume se decide al usar la sesión, así que su ` +
          `CABYS no se puede comprobar desde acá. Revise que los del grupo lo tengan.`
      );
      continue;
    }
    if (!c.cabys || c.cabys.trim() === "") {
      faltantes.push({
        etiqueta: c.etiqueta,
        clase: c.clase,
        falta: "el código CABYS",
      });
    }
    if (!c.tarifa || c.tarifa.trim() === "") {
      faltantes.push({
        etiqueta: c.etiqueta,
        clase: c.clase,
        falta: "la tarifa de IVA",
      });
    } else {
      tarifas.add(c.tarifa);
    }
  }

  if (tarifas.size > 1) {
    avisos.push(
      `Los ítems de este paquete tienen ${tarifas.size} tarifas de IVA distintas ` +
        `(${[...tarifas].sort().join(", ")}). Si el paquete factura AL VENDER, el comprobante lleva ` +
        `una sola línea con una sola tarifa y una de ellas va a quedar mal declarada: para eso está ` +
        `facturar AL CONSUMIR, que cobra el impuesto de cada sesión con la tarifa de lo que se usó.`
    );
  }

  return { faltantes, avisos };
}

/** Lo que impide borrar una plantilla, dicho para una persona. */
export class NoSePuedeBorrar extends Error {}

/**
 * BORRAR UNA PLANTILLA QUE NUNCA SE USÓ.
 *
 * Pedido de Medicavet: «que se pueda eliminar un paquete que nunca se usó
 * ni se vendió; uno que ya tiene ventas se desactiva, no se borra».
 *
 * ---------------------------------------------------------------------
 * LA REGLA, Y DÓNDE SE PARTE
 * ---------------------------------------------------------------------
 *
 * Se borra solo si NINGUNA versión de ese código tiene un paquete
 * vendido. No alcanza con mirar la versión que se está borrando: el
 * catálogo versiona, así que la v3 puede no tener ventas mientras la v1
 * tiene doce. Borrar la v3 dejaría la v1 sin su sucesora y el historial
 * contando una historia falsa.
 *
 * SE BORRA EL CÓDIGO ENTERO, con todas sus versiones. Dejar la v1 y
 * borrar la v2 es exactamente la clase de medio borrado que después nadie
 * puede explicar.
 *
 * CON VENTAS NO SE BORRA NI SE PREGUNTA DE NUEVO: se devuelve el motivo y
 * cuántas ventas hay, para que la pantalla ofrezca desactivarlo. Un
 * paquete vendido es dinero que el cliente pagó y sesiones que la clínica
 * debe; borrar su plantilla deja esas sesiones sin saber a qué
 * correspondían.
 */
export async function borrarPlantilla(
  db: PoolClient,
  tenantId: string,
  plantillaId: string
): Promise<{ borradas: number; codigo: string }> {
  const pl = await db.query<{ codigo: string; nombre: string }>(
    `SELECT codigo, nombre FROM fid_paquete_plantillas WHERE id = $1 AND tenant_id = $2`,
    [plantillaId, tenantId]
  );
  if (pl.rowCount === 0) throw new PaqueteInvalido("Esa plantilla no existe.");
  const { codigo, nombre } = pl.rows[0];

  const vendidos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas p ON p.id = q.plantilla_id
      WHERE p.tenant_id = $1 AND p.codigo = $2`,
    [tenantId, codigo]
  );
  const cuantos = Number(vendidos.rows[0].n);
  if (cuantos > 0) {
    throw new NoSePuedeBorrar(
      `«${nombre}» ya se vendió ${cuantos} vez(ces): no se borra. ` +
        `Desactivalo para sacarlo de la venta; los paquetes vendidos siguen valiendo.`
    );
  }

  // LOS COMPONENTES PRIMERO, aunque la clave foránea esté diferida: así
  // el borrado dice qué borró en vez de depender del orden del COMMIT.
  await db.query(
    `DELETE FROM fid_paquete_componentes
      WHERE tenant_id = $1
        AND plantilla_id IN (
          SELECT id FROM fid_paquete_plantillas WHERE tenant_id = $1 AND codigo = $2
        )`,
    [tenantId, codigo]
  );
  const r = await db.query(
    `DELETE FROM fid_paquete_plantillas WHERE tenant_id = $1 AND codigo = $2`,
    [tenantId, codigo]
  );
  return { borradas: r.rowCount ?? 0, codigo };
}

export async function activarPlantilla(
  db: PoolClient,
  tenantId: string,
  plantillaId: string,
  activa: boolean
): Promise<void> {
  // DESACTIVAR SIEMPRE SE PUEDE. Lo que se valida es ENCENDER: una
  // plantilla a medias que ya esta apagada no le hace daño a nadie, y
  // bloquear el apagado dejaria a la clinica sin poder sacar de la venta
  // un paquete mal configurado.
  if (activa) {
    const pl = await db.query<{
      nombre: string;
      factura_al: string;
      codigo_cabys: string | null;
      codigo_tarifa_iva: string | null;
    }>(
      `SELECT nombre, factura_al, codigo_cabys, codigo_tarifa_iva
         FROM fid_paquete_plantillas WHERE id = $1 AND tenant_id = $2`,
      [plantillaId, tenantId]
    );
    if (pl.rowCount === 0) throw new PaqueteInvalido("Esa plantilla no existe.");
    const falta = faltaParaVender({
      facturaAl: pl.rows[0].factura_al,
      codigoCabys: pl.rows[0].codigo_cabys,
      codigoTarifaIva: pl.rows[0].codigo_tarifa_iva,
    });
    if (falta.length > 0) {
      throw new PaqueteInvalido(
        `«${pl.rows[0].nombre}» factura al vender y le falta ${falta.join("; y ")}.`
      );
    }

    // Y CADA ÍTEM, EL SUYO. Vale para los dos modos: con «consumir» cada
    // sesión es su propia línea del comprobante, y con «vender» hay que
    // saber si los ítems traen tarifas distintas antes de meterlos todos
    // en una sola línea.
    const porItem = await faltaEnLosItems(db, tenantId, plantillaId);
    if (porItem.faltantes.length > 0) {
      const lista = porItem.faltantes
        .map((f) => `${f.etiqueta} (${f.clase}): ${f.falta}`)
        .join("; ");
      throw new PaqueteInvalido(
        `«${pl.rows[0].nombre}» no se puede activar porque sus ítems no están listos para ` +
          `facturarse. ${lista}. El comprobante desglosa por línea, así que el código va en cada ` +
          `producto o servicio y no en el paquete.`
      );
    }
  }
  await db.query(
    `UPDATE fid_paquete_plantillas SET activa = $3 WHERE id = $1 AND tenant_id = $2`,
    [plantillaId, tenantId, activa]
  );
}

// =====================================================================
// LA VENTA (§A2)
// =====================================================================

/**
 * ¿Esta mascota cumple las restricciones de la plantilla?
 *
 * Devuelve la lista de motivos por los que NO. Vacía significa que sí.
 * Se devuelven TODOS y no el primero: quien vende tiene que poder
 * decirle al cliente «no aplica porque es gato y porque tiene 2 años»,
 * no enterarse de a uno.
 */
export async function restriccionesIncumplidas(
  db: PoolClient,
  tenantId: string,
  plantillaId: string,
  pacienteId: string | null
): Promise<string[]> {
  const p = await db.query<{ restricciones: Record<string, unknown>; alcance: string }>(
    `SELECT restricciones, alcance FROM fid_paquete_plantillas WHERE id = $1 AND tenant_id = $2`,
    [plantillaId, tenantId]
  );
  if (p.rowCount === 0) throw new PaqueteInvalido("Esa plantilla no existe.");
  const r = p.rows[0].restricciones ?? {};
  const motivos: string[] = [];

  if (p.rows[0].alcance === "una_mascota" && !pacienteId) {
    motivos.push("este paquete es de una mascota: hay que elegir cuál");
    return motivos;
  }
  if (!pacienteId) return motivos;

  const m = await db.query<{
    especie: string | null;
    edad_meses: number | null;
    peso: string | null;
    estado: string | null;
  }>(
    `SELECT pa.especie,
            CASE WHEN pa.fecha_nacimiento IS NOT NULL
                 THEN (EXTRACT(YEAR FROM age(pa.fecha_nacimiento)) * 12
                       + EXTRACT(MONTH FROM age(pa.fecha_nacimiento)))::int
                 WHEN pa.edad_anios IS NOT NULL THEN pa.edad_anios * 12
                 ELSE NULL END AS edad_meses,
            -- EL PESO VIVE EN LA ATENCIÓN, no en el paciente: la tabla
            -- de pacientes no tiene columna de peso y la que manda es la
            -- última medición. Es la misma fuente que usa «pesoVigente»
            -- del 07c para calcular una dosis.
            (SELECT a.peso::text FROM atenciones a
              WHERE a.paciente_id = pa.id AND a.peso IS NOT NULL
              ORDER BY a.creado_en DESC LIMIT 1) AS peso,
            pa.estado
       FROM pacientes pa WHERE pa.id = $1 AND pa.tenant_id = $2`,
    [pacienteId, tenantId]
  );
  if (m.rowCount === 0) {
    motivos.push("esa mascota no existe en la clínica");
    return motivos;
  }
  const paciente = m.rows[0];

  if (paciente.estado && paciente.estado !== "activo") {
    motivos.push(`la mascota está dada de baja («${paciente.estado}»)`);
  }

  const especies = (r.especies as string[]) ?? [];
  if (especies.length > 0 && paciente.especie && !especies.includes(paciente.especie)) {
    motivos.push(`es para ${especies.join(" o ")} y la mascota es ${paciente.especie}`);
  }

  const edadMin = r.edadMinMeses as number | undefined;
  const edadMax = r.edadMaxMeses as number | undefined;
  if ((edadMin !== undefined || edadMax !== undefined) && paciente.edad_meses === null) {
    // SIN EDAD NO SE PUEDE DECIR QUE CUMPLE NI QUE NO, y se dice: un
    // paquete de senior vendido a un cachorro por falta de dato es peor
    // que una venta que no se hizo.
    motivos.push("la mascota no tiene edad ni fecha de nacimiento cargada y el paquete pide una edad");
  } else if (paciente.edad_meses !== null) {
    if (edadMin !== undefined && paciente.edad_meses < edadMin) {
      motivos.push(`pide al menos ${Math.round(edadMin / 12)} año(s) y la mascota tiene menos`);
    }
    if (edadMax !== undefined && paciente.edad_meses > edadMax) {
      motivos.push(`es hasta ${Math.round(edadMax / 12)} año(s) y la mascota tiene más`);
    }
  }

  const pesoMin = r.pesoMinKg as number | undefined;
  const pesoMax = r.pesoMaxKg as number | undefined;
  if (pesoMin !== undefined || pesoMax !== undefined) {
    const peso = paciente.peso === null ? null : Number(paciente.peso);
    if (peso === null) {
      motivos.push("la mascota no tiene peso registrado y el paquete pide un rango de peso");
    } else {
      if (pesoMin !== undefined && peso < pesoMin) motivos.push(`pide al menos ${pesoMin} kg`);
      if (pesoMax !== undefined && peso > pesoMax) motivos.push(`es hasta ${pesoMax} kg`);
    }
  }

  return motivos;
}

export interface PaqueteVendido {
  id: string;
  nombre: string;
  vence: string;
  /**
   * La cuenta donde quedó, cuando quedó en una.
   *
   * Vender desde una atención abierta no trae cuenta —se resuelve
   * adentro—, así que sin esto la pantalla no tiene cómo ofrecer «ver
   * la cuenta» justo en el caso en que más falta hace: el médico acaba
   * de vender y quien cobra está en el mostrador.
   *
   * VIENE VACÍA cuando el paquete se factura al consumir: ahí entra
   * como anticipo y no hay ninguna cuenta de por medio. La pantalla no
   * ofrece el enlace en ese caso, que es lo correcto: llevaría a una
   * cuenta donde el paquete no está.
   */
  cuentaId: string;
  saldos: Array<{ componenteId: string; etiqueta: string; total: number; usado: number }>;
  /** Cómo se cobró: una línea de factura o un anticipo sin IVA. */
  facturaAl?: "vender" | "consumir";
  /** El anticipo, cuando factura al consumir. */
  anticipoId?: string | null;
  /** La leyenda para la pantalla, ya escrita. `null` cuando no hace falta. */
  leyenda?: string | null;
}

/**
 * ¿Esto parece un id de los nuestros?
 *
 * No alcanza con «no está vacío»: una cadena cualquiera llega hasta el
 * `INSERT` y vuelve como «invalid input syntax for type uuid», que es
 * un mensaje de Postgres en un cartel rojo del consultorio.
 */
function esUuid(x: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
}

/**
 * Vende un paquete: crea el cargo en la cuenta y el paquete con su saldo.
 *
 * EL COBRO NO PASA POR ACÁ. El cargo entra a la cuenta con `agregarCargo`
 * y la caja lo cobra con su flujo normal: medios de pago, vuelto,
 * comprobante. Un segundo camino de cobro para los paquetes sería un
 * segundo lugar donde se puede equivocar el arqueo.
 */
export async function venderPaquete(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: {
    plantillaId: string;
    /**
     * La cuenta donde cae el paquete. **Puede venir vacía**: ver abajo.
     */
    cuentaId: string;
    propietarioId: string;
    pacienteId?: string | null;
    origen?: "mostrador" | "atencion";
    atencionId?: string | null;
  }
): Promise<PaqueteVendido> {
  // SIN DUEÑO NO HAY VENTA, y se dice así.
  //
  // Es el caso de las 782 mascotas que la migración de Medicavet creó
  // con el marcador «Dueño por identificar»: un paquete es un contrato
  // con una persona.
  if (!esUuid(d.propietarioId)) {
    throw new PaqueteInvalido(
      "Para vender un paquete hace falta saber a quién: esta mascota no tiene dueño registrado."
    );
  }
  if (!esUuid(d.plantillaId) || (d.cuentaId !== "" && !esUuid(d.cuentaId))) {
    throw new PaqueteInvalido(
      "La venta llegó sin la cuenta o sin el paquete. Vuelva a abrir la pantalla e inténtelo otra vez."
    );
  }

  const p = await db.query<{
    nombre: string;
    precio: string;
    activa: boolean;
    vigente: boolean;
    alcance: string;
    vigencia_dias: number;
    vigencia_desde: string;
    cupo_maximo: number | null;
    vender_en_atencion: boolean;
    venta_desde: string | null;
    venta_hasta: string | null;
    codigo_cabys: string | null;
    codigo_tarifa_iva: string | null;
    linea_negocio: string | null;
    factura_al: string;
  }>(
    `SELECT nombre, precio::text, activa, vigente, alcance, vigencia_dias, vigencia_desde,
            cupo_maximo, vender_en_atencion, venta_desde::text, venta_hasta::text,
            codigo_cabys, codigo_tarifa_iva, linea_negocio, factura_al
       FROM fid_paquete_plantillas WHERE id = $1 AND tenant_id = $2`,
    [d.plantillaId, tenantId]
  );
  if (p.rowCount === 0) throw new PaqueteInvalido("Esa plantilla no existe.");
  const pl = p.rows[0];
  if (!pl.activa) throw new PaqueteInvalido("Esa plantilla está desactivada.");
  const hoy = await hoyEnLaClinica(db, tenantId);
  if (pl.venta_desde && hoy < pl.venta_desde) {
    throw new PaqueteInvalido(`Ese paquete se vende desde el ${pl.venta_desde}.`);
  }
  if (pl.venta_hasta && hoy > pl.venta_hasta) {
    throw new PaqueteInvalido(`La promoción de ese paquete terminó el ${pl.venta_hasta}.`);
  }
  if (d.origen === "atencion" && !pl.vender_en_atencion) {
    throw new PaqueteInvalido("Ese paquete no se vende desde la atención.");
  }
  if (pl.cupo_maximo !== null) {
    const v = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fid_paquetes
        WHERE plantilla_id = $1 AND estado <> 'cancelado'`,
      [d.plantillaId]
    );
    if (Number(v.rows[0].n) >= pl.cupo_maximo) {
      throw new PaqueteInvalido(
        `Ese paquete tiene un cupo de ${pl.cupo_maximo} ventas y ya se vendieron todas.`
      );
    }
  }

  const incumplidas = await restriccionesIncumplidas(
    db,
    tenantId,
    d.plantillaId,
    d.pacienteId ?? null
  );
  if (incumplidas.length > 0) {
    throw new PaqueteInvalido(`No se le puede vender a esa mascota: ${incumplidas.join("; ")}.`);
  }

  // CÓMO SE COBRA EL PAQUETE: las dos formas del §1 del prompt del
  // 2026-12-01. `factura_al` existía desde el 15b y no tenía lectores.
  //
  //   vender    el paquete ES una línea de factura, con su CABYS y su
  //             tarifa de IVA. El impuesto se paga al venderlo.
  //   consumir  la venta es plata recibida por adelantado —un ANTICIPO,
  //             sin IVA— y el impuesto lo paga cada sesión cuando el
  //             servicio se presta, con la tarifa de ESE servicio.
  //
  // El segundo modo existe porque es lo que un contador puede pedir: el
  // IVA se devenga cuando el servicio se presta, no cuando se cobra. Y
  // es también lo que hace que no haya que inventarle una tarifa a un
  // paquete que cubre servicios con tarifas distintas.
  let cargoId: string | null = null;
  let anticipoId: string | null = null;

  if (pl.factura_al === "consumir") {
    // SIN IVA, y con el motivo escrito en el anticipo: es lo que el
    // cajero y el contador van a leer después en la cuenta corriente
    // del cliente.
    const a = await db.query<{ id: string }>(
      `INSERT INTO vta_anticipos
         (tenant_id, propietario_id, monto, aplicado, estado, motivo, medio, moneda,
          recibido_por)
       VALUES ($1,$2,$3,0,'disponible',$4,'01','CRC',$5)
       RETURNING id`,
      [
        tenantId,
        d.propietarioId,
        Number(pl.precio),
        `Paquete: ${pl.nombre} — IVA al consumir`,
        personaId,
      ]
    );
    anticipoId = a.rows[0].id;
  } else {
    // -----------------------------------------------------------------
    // LA CUENTA, CUANDO LA VENTA VIENE DE UNA ATENCIÓN ABIERTA
    // -----------------------------------------------------------------
    //
    // DEFECTO MEDIDO EL 2026-12-03, con una llamada real: vender un
    // paquete desde la atención devolvía
    //
    //     invalid input syntax for type uuid: ""
    //
    // en un cartel rojo. La causa no estaba acá sino en el modelo:
    // `atenciones.cuenta_id` se escribe AL CERRAR la atención
    // (`atencion.ts`, el `UPDATE` del final), así que durante toda la
    // consulta vale NULL. La pantalla mandaba `String(null ?? "")` y la
    // función A2 del 15b —«vender con el animal en la mesa»— no podía
    // funcionar NUNCA desde una atención abierta, que es su único caso
    // de uso.
    //
    // Se resuelve acá y no en la pantalla porque la regla ya existe y es
    // del backend: `abrirCuenta` devuelve la cuenta ABIERTA del cliente
    // si la tiene, y si no abre una. Es la misma que usa el cierre de la
    // atención, así que el paquete y los cargos de la consulta terminan
    // en la misma cuenta, que es lo que el cajero espera.
    //
    // Y SE RESUELVE ACÁ ADENTRO, no al principio de la función: por el
    // otro camino —`factura_al = 'consumir'`— el paquete entra como
    // anticipo y la cuenta NO se usa para nada. Abrirla igual dejaría
    // una cuenta abierta y vacía en la lista de la caja por cada
    // paquete vendido así.
    if (!d.cuentaId) {
      const cuenta = await abrirCuenta(db, tenantId, { propietarioId: d.propietarioId });
      d = { ...d, cuentaId: cuenta.id };
    }

    // EL CARGO, por la puerta única de la caja.
    const cargo = await agregarCargo(db, tenantId, {
      cuentaId: d.cuentaId,
      origen: d.origen === "atencion" ? "atencion" : "mostrador",
      origenId: d.atencionId ?? undefined,
      descripcion: `Paquete: ${pl.nombre}`,
      pacienteId: d.pacienteId ?? undefined,
      cantidad: 1,
      precioUnitario: Number(pl.precio),
      personaId,
      atencionId: d.atencionId ?? undefined,
      // Un paquete no mueve inventario al venderse: lo mueve al
      // consumirse, cada sesión con su lote.
      sinDescargo: true,
      codigoCabys: pl.codigo_cabys ?? undefined,
      codigoTarifaIva: pl.codigo_tarifa_iva ?? undefined,
      lineaNegocio: pl.linea_negocio ?? undefined,
    });
    cargoId = cargo.id;
  }

  const vence =
    pl.vigencia_desde === "compra"
      ? sumarDias(hoy, pl.vigencia_dias)
      : // CON «desde el primer uso», la fecha se guarda igual para no
        // dejar la columna nula —el paquete sin usar también vence—, y se
        // recalcula en el primer consumo. Sin esto, un paquete que nunca
        // se usa no vencería nunca y el pasivo quedaría abierto para
        // siempre.
        sumarDias(hoy, pl.vigencia_dias);

  const paquete = await db.query<{ id: string }>(
    `INSERT INTO fid_paquetes
       (tenant_id, plantilla_id, propietario_id, paciente_id, precio_cobrado, cargo_id,
        anticipo_id, comprado_en, vence_en, vendido_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10)
     RETURNING id`,
    [
      tenantId,
      d.plantillaId,
      d.propietarioId,
      pl.alcance === "una_mascota" ? (d.pacienteId ?? null) : (d.pacienteId ?? null),
      Number(pl.precio),
      cargoId,
      anticipoId,
      hoy,
      vence,
      personaId,
    ]
  );
  const paqueteId = paquete.rows[0].id;

  const comps = await db.query<{ id: string; etiqueta: string; cantidad: string; valor_referencia: string }>(
    `SELECT id, etiqueta, cantidad::text, valor_referencia::text
       FROM fid_paquete_componentes WHERE plantilla_id = $1 ORDER BY orden`,
    [d.plantillaId]
  );
  for (const c of comps.rows) {
    await db.query(
      `INSERT INTO fid_paquete_saldos
         (tenant_id, paquete_id, componente_id, total, usado, valor_referencia)
       VALUES ($1,$2,$3,$4,0,$5)`,
      [tenantId, paqueteId, c.id, Number(c.cantidad), Number(c.valor_referencia)]
    );
  }

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: d.propietarioId,
    pacienteId: d.pacienteId ?? null,
    tipo: "paquete_vendido",
    nota: `${pl.nombre} por ₡${Math.round(Number(pl.precio)).toLocaleString("es-CR")}, vence el ${vence}`,
    origenTabla: "fid_paquetes",
    origenId: paqueteId,
    personaId,
  }).catch(() => {
    // La línea de tiempo no puede tumbar una venta: si el tipo de
    // interacción no existe todavía, la venta se hizo igual y queda el
    // paquete, que es el registro que importa.
  });

  return {
    id: paqueteId,
    nombre: pl.nombre,
    vence,
    cuentaId: d.cuentaId,
    // CÓMO QUEDÓ COBRADO, para que la pantalla lo diga en vez de que el
    // cajero lo deduzca de que no aparece una línea en la cuenta.
    facturaAl: pl.factura_al as "vender" | "consumir",
    anticipoId,
    leyenda:
      pl.factura_al === "consumir"
        ? "Entró como saldo a favor, sin IVA: el impuesto lo paga cada sesión al usarse."
        : null,
    saldos: comps.rows.map((c) => ({
      componenteId: c.id,
      etiqueta: c.etiqueta,
      total: Number(c.cantidad),
      usado: 0,
    })),
  };
}

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
