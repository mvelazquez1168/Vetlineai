import { NextFunction, Request, Response } from "express";
import { Pool, PoolClient } from "pg";
// `req.auth` y `req.db` los declara el `declare global` de este módulo.
// La importación es SOLO de tipos (no emite nada, así que no hay ciclo
// en tiempo de ejecución) y hace falta para que un script que importe
// este archivo sin pasar por las rutas compile igual: sin ella, el
// aumento de Express no entra en el programa y `req.auth` no existe.
import type {} from "./middleware/auth";

// ---------------------------------------------------------------------
// vetline-clinic-01, punto 2 — PUNTO ÚNICO de consulta de los módulos
// habilitados de una clínica.
//
// Nadie más lee `tenant_modulos`. El motivo no es estético: el gate de
// `tenant_agentes` (el mecanismo equivalente que ya existía) está
// escrito a mano dentro de `casos.routes.ts`, y la consulta a
// `tenant_agentes` aparece además en `cupos.ts`, `cambios.ts`,
// `platform.routes.ts` y `platform-admin.routes.ts` con cinco variantes
// del mismo SELECT. Mientras sean cinco, cambiar el criterio (por
// ejemplo, que un módulo en 'deshabilitado' pase a dar 402 en vez de
// 403) obliga a encontrar los cinco. Acá hay uno.
//
// Mismo patrón de módulo plano que medicoAgente.ts / cupos.ts, y mismo
// tipado `Pool | PoolClient` que correos.ts: se llama tanto desde un
// handler (con `req.db`, ya dentro de la transacción del request) como
// desde un comando de operación (con el pool crudo).
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

/**
 * Los cinco módulos de Vetline Clinic. Espejo exacto del CHECK de
 * `tenant_modulos.modulo` (migración 086, renombrado en la 088) — si se
 * agrega uno, se toca la migración y esta lista, nunca una sola de las
 * dos.
 *
 * `crm` incluye las campañas, los recordatorios comerciales y el motor
 * de oportunidades: son piezas del CRM, no módulos aparte (guía rectora
 * §7). Se llamaba `campanas` y el nombre describía la parte, no el todo.
 */
// `finanzas` lo agrega el prompt 10a. El prompt decía que lo agregaba el
// 04, y el 04 no lo menciona: se creó donde se usa (migración 149).
export const MODULOS = [
  "expediente",
  "inventario",
  "ventas",
  "facturacion",
  "crm",
  "finanzas",
  // `app_cliente` lo agrega la fase 1 de la app del cliente (migración
  // 238). El prompt 17 —banners— decía que lo creaba él; no se
  // construyó, así que se crea donde primero se usa.
  "app_cliente",
] as const;

export type Modulo = (typeof MODULOS)[number];

/**
 * DE QUÉ MÓDULO SE ALIMENTA CADA UNO.
 *
 * Un solo lugar, al lado de `MODULOS`, como pide el §2 del prompt del
 * 2026-12-01. Lo usan la pantalla de plataforma, el endpoint y el
 * comando.
 *
 * LO QUE ENCONTRÓ EL RELEVAMIENTO, y conviene que esté escrito porque
 * contradice el supuesto del prompt: **hoy no hay ninguna combinación
 * técnicamente inválida**. Cada módulo protege sus rutas con
 * `requiereModulo` y trabaja sobre sus propias tablas; las lecturas
 * cruzadas son oportunistas y todas tienen su camino sin el otro:
 *
 *   - un cargo de caja puede ser MANUAL —descripción, precio y CABYS—,
 *     así que ventas no necesita el catálogo de inventario para
 *     funcionar;
 *   - `POST /facturación/comprobantes` emite sin pasar por una cuenta,
 *     así que facturación no necesita ventas;
 *   - finanzas sin ventas no se rompe: muestra ceros.
 *
 * ASÍ QUE ESTO NO ES UNA LISTA DE REQUISITOS: es de qué se alimenta cada
 * módulo. Encender ventas sin inventario deja una caja donde todo se
 * carga a mano; encender finanzas sin ventas deja tableros en cero.
 * Ninguna de las dos cosas está prohibida —una clínica que solo factura
 * es un caso real— y por eso la pantalla **ofrece y advierte** en vez de
 * bloquear, y el backend **exige que la decisión sea explícita** en vez
 * de inventar una restricción que no existe.
 *
 * Inventarle una dependencia dura a facturación habría impedido
 * exactamente el caso que la guía rectora ahora protege: que una clínica
 * contrate una parte y nada más.
 */
export const SE_ALIMENTA_DE: Record<Modulo, Modulo[]> = {
  // El expediente clínico se sostiene solo: es el eje del sistema.
  expediente: [],
  // El catálogo de productos y servicios, también.
  inventario: [],
  // La caja cobra productos y servicios del catálogo, y recibe los
  // cargos de una atención. Sin inventario, todo se carga a mano.
  ventas: ["inventario", "expediente"],
  // El comprobante sale de los cargos de una cuenta.
  facturacion: ["ventas"],
  // El CRM segmenta por lo que el cliente compró y por sus visitas.
  crm: ["ventas", "expediente"],
  // Rentabilidad, flujo y margen salen de lo vendido y de lo que costó.
  finanzas: ["ventas", "inventario"],
  // ---------------------------------------------------------------
  // `expediente` Y NADA MÁS, y acá sí hay una decisión que explicar.
  //
  // El prompt 17 había escrito «depende de `expediente` y `crm`».
  // Declarar `crm` acá significaría otra cosa de la que parece: este
  // mapa lo lee `cambiarModulo()`, que ARRASTRA EN CASCADA, y `crm` se
  // alimenta de `ventas` y `expediente`. O sea que encender la app del
  // cliente encendería CUATRO módulos, incluida la caja — justo lo que
  // Medicavet tiene apagado a propósito hasta enero.
  //
  // Lo que la app del cliente lee hoy es el expediente: mascotas,
  // vacunas, desparasitaciones y el carné. Del CRM no lee nada. Cuando
  // el prompt 17 traiga los banners y las promociones, ahí se agrega
  // `crm`, que es cuando va a ser verdad.
  // ---------------------------------------------------------------
  app_cliente: ["expediente"],
};

/**
 * Los módulos que se alimentan de este, directa o indirectamente.
 *
 * Es el reverso de `SE_ALIMENTA_DE`, calculado y no escrito aparte: dos
 * listas que hay que mantener en espejo terminan diciendo cosas
 * distintas.
 */
export function seAlimentanDe(modulo: Modulo): Modulo[] {
  const salida = new Set<Modulo>();
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const m of MODULOS) {
      if (salida.has(m)) continue;
      const suyas = SE_ALIMENTA_DE[m];
      if (suyas.includes(modulo) || suyas.some((d) => salida.has(d))) {
        salida.add(m);
        crecio = true;
      }
    }
  }
  return [...salida];
}

/** Lo que hace falta encender junto con este, en cascada. */
export function requiereEncender(modulo: Modulo): Modulo[] {
  const salida = new Set<Modulo>();
  const porVer: Modulo[] = [...SE_ALIMENTA_DE[modulo]];
  while (porVer.length > 0) {
    const m = porVer.pop()!;
    if (salida.has(m)) continue;
    salida.add(m);
    porVer.push(...SE_ALIMENTA_DE[m]);
  }
  return [...salida];
}

export function esModuloValido(valor: string): valor is Modulo {
  return (MODULOS as readonly string[]).includes(valor);
}

/**
 * Etiqueta de cada módulo tal como se le muestra a una persona. Vive acá
 * y no en el frontend porque el mensaje del gate (un 403 que lee el
 * administrador de la clínica) la necesita del lado del servidor, y
 * tener dos tablas de etiquetas que digan lo mismo es exactamente el
 * problema que este archivo viene a evitar.
 */
export const ETIQUETA_MODULO: Record<Modulo, string> = {
  expediente: "Expediente clínico",
  inventario: "Inventario y farmacia",
  ventas: "Ventas y caja",
  facturacion: "Facturación electrónica",
  crm: "CRM y fidelización",
  finanzas: "Finanzas y cuentas",
  app_cliente: "App del cliente",
};

/**
 * ¿Tiene esta clínica el módulo habilitado?
 *
 * Ausencia de fila = no habilitado. Es deliberado y es lo contrario del
 * default de `avisoActivo()` en notificaciones.ts (que ante la falta de
 * fila asume `true`): un aviso que no se configuró se manda igual porque
 * el default seguro es avisar; un módulo que nadie habilitó NO se
 * habilita solo. Ante la duda, un módulo de gestión está apagado.
 */
export async function moduloHabilitado(
  db: EjecutorSql,
  tenantId: string,
  modulo: Modulo
): Promise<boolean> {
  const result = await db.query(
    `SELECT 1 FROM tenant_modulos
     WHERE tenant_id = $1 AND modulo = $2 AND estado = 'habilitado'`,
    [tenantId, modulo]
  );
  return result.rows.length > 0;
}

/**
 * Los módulos habilitados de una clínica, para que el frontend sepa qué
 * secciones mostrar. Lo consume `GET /api/auth/me`.
 */
export async function modulosHabilitados(db: EjecutorSql, tenantId: string): Promise<Modulo[]> {
  const result = await db.query(
    `SELECT modulo FROM tenant_modulos
     WHERE tenant_id = $1 AND estado = 'habilitado'
     ORDER BY modulo`,
    [tenantId]
  );
  return result.rows.map((f) => f.modulo as Modulo);
}

// ---------------------------------------------------------------------
// LEER VENTAS NO ES OPERAR LA CAJA
// ---------------------------------------------------------------------
//
// EL CASO QUE LO PIDIÓ (3 de diciembre de 2026, Medicavet en
// producción): la clínica tiene caja, facturación e inventario
// **apagados a propósito** —sigue cobrando en Digital Vet hasta
// enero— y, al mismo tiempo, **19 602 ventas históricas** cargadas por
// el prompt 21b y ventas nuevas que entran todos los días por el 22.
//
// Con el interruptor único, esa clínica veía:
//
//   · Reportes › Clínica → «Esta función es del módulo "Ventas y caja"…»
//   · Ventas y estacionalidad → «No se pudo cargar el resumen»
//   · Análisis › Salud del negocio → «No se pudo cargar»
//
// Es decir: justamente lo que esta clínica contrató —que le digan cómo
// va— apagado por el interruptor de algo que no contrató.
//
// POR QUÉ UNA CONDICIÓN POR DATOS Y NO UN MÓDULO NUEVO. El prompt deja
// elegir entre tres formas: un módulo `analisis`, una marca de «ventas
// importadas» en la clínica, o una condición por datos. Las tres
// funcionan; esta es la única que **no se puede olvidar de encender**.
// Un módulo nuevo o una marca son un interruptor más que alguien tiene
// que acordarse de activar el día que una clínica importa su historia,
// y el día que se olvide el síntoma va a ser exactamente este. La
// pregunta que hay que contestar es «¿esta clínica tiene ventas que
// leer?», y eso lo sabe la base.
//
// Y SE APAGA SOLA EN EL SENTIDO ÚTIL: cuando Medicavet encienda la caja
// en enero, esto no cambia nada —ya pasaba por el módulo—. Si una
// clínica nunca tuvo ninguna venta, los reportes siguen diciendo que le
// falta el módulo, que es la verdad.
// ---------------------------------------------------------------------

/**
 * ¿Hay ventas que leer en esta clínica, aunque la caja esté apagada?
 *
 * Mira si existe al menos una cuenta que vino de otro sistema. Usa el
 * índice parcial de la migración 231 —`vta_cuentas (tenant_id,
 * origen_sistema, origen_id) WHERE origen_id IS NOT NULL`—, así que es
 * una búsqueda por índice y no un conteo.
 *
 * NO cuenta las cuentas propias: si la clínica tiene caja de Vetline,
 * ya pasó por `moduloHabilitado`. Esto responde solo por las importadas.
 */
export async function tieneVentasImportadas(
  db: EjecutorSql,
  tenantId: string
): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM vta_cuentas
      WHERE tenant_id = $1 AND origen_sistema IS NOT NULL AND origen_id IS NOT NULL
      LIMIT 1`,
    [tenantId]
  );
  return r.rows.length > 0;
}

/**
 * De dónde vienen las ventas de una clínica, para el panel de
 * plataforma.
 *
 * Lo pide el §1 del urgente del 2026-12-03: «que se vea en el panel de
 * plataforma qué tiene encendido la clínica y de dónde vienen sus
 * ventas». Sin esto, un administrador que ve «Ventas y caja: apagado»
 * y a la vez los reportes funcionando no tiene cómo entender por qué.
 *
 * Cuenta las cuentas, no los cargos: una cuenta es un documento de
 * venta y es la granularidad con la que se cargó el historial.
 */
export async function origenDeLasVentas(
  db: EjecutorSql,
  tenantId: string
): Promise<{ propias: number; importadas: number; sistemas: string[] }> {
  const r = await db.query<{ propias: string; importadas: string; sistemas: string[] | null }>(
    `SELECT count(*) FILTER (WHERE origen_sistema IS NULL)::text AS propias,
            count(*) FILTER (WHERE origen_sistema IS NOT NULL)::text AS importadas,
            array_agg(DISTINCT origen_sistema) FILTER (WHERE origen_sistema IS NOT NULL) AS sistemas
       FROM vta_cuentas WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  return {
    propias: Number(f?.propias ?? 0),
    importadas: Number(f?.importadas ?? 0),
    sistemas: f?.sistemas ?? [],
  };
}

/**
 * ¿Puede esta clínica LEER sus ventas —reportes, estacionalidad,
 * análisis, asesor—?
 *
 * Sí cuando tiene la caja encendida, y también cuando sus ventas
 * vinieron importadas. Operar la caja, cobrar, abrir cuentas y facturar
 * siguen exigiendo el módulo: para eso están `requiereModulo("ventas")`
 * en `ventas.routes.ts` y `requiereModulo("facturacion")`.
 */
export async function puedeLeerVentas(db: EjecutorSql, tenantId: string): Promise<boolean> {
  if (await moduloHabilitado(db, tenantId, "ventas")) return true;
  return tieneVentasImportadas(db, tenantId);
}

/**
 * Gate de ruta para lo que SOLO LEE ventas.
 *
 * Se monta igual que `requiereModulo`, después de `authenticate` y
 * `withTenantClient`.
 */
export function requiereVentasParaLeer() {
  return async function gateLecturaDeVentas(req: Request, res: Response, next: NextFunction) {
    if (!req.auth?.tenantId || !req.db) {
      console.error(
        "requiereVentasParaLeer(): se montó antes de authenticate/withTenantClient."
      );
      return res.status(500).json({ error: "Error interno de configuración de la ruta." });
    }
    try {
      if (!(await puedeLeerVentas(req.db, req.auth.tenantId))) {
        return res.status(403).json({
          // DICE QUÉ FALTA Y QUÉ HACER, no el nombre interno del módulo.
          error:
            `Esta pantalla lee las ventas de su clínica, y todavía no hay ninguna. ` +
            `Se llena sola cuando empiece a cobrar con el módulo "${ETIQUETA_MODULO.ventas}" ` +
            `o cuando se importe su historial de ventas.`,
          code: "SIN_VENTAS_QUE_LEER",
          modulo: "ventas",
        });
      }
      next();
    } catch (err) {
      console.error("requiereVentasParaLeer()", err);
      res.status(500).json({ error: "Error al verificar las ventas de la clínica." });
    }
  };
}

/**
 * Gate de ruta. Mismo estilo y mismo código de estado que el gate de
 * `tenant_agentes` en `casos.routes.ts` ("Este agente no está habilitado
 * para tu clínica."): 403 con un mensaje propio que nombra lo que falta.
 *
 * Se monta DESPUÉS de `authenticate` y `withTenantClient` — necesita
 * `req.auth.tenantId` y `req.db`. Si se monta antes, falla con un error
 * explicado en vez de dejar pasar el request.
 */
export function requiereModulo(modulo: Modulo) {
  return async function gateModulo(req: Request, res: Response, next: NextFunction) {
    if (!req.auth?.tenantId || !req.db) {
      console.error(
        `requiereModulo("${modulo}"): se montó antes de authenticate/withTenantClient — ` +
          `sin tenantId ni req.db no se puede resolver la habilitación.`
      );
      return res.status(500).json({ error: "Error interno de configuración de la ruta." });
    }

    try {
      if (!(await moduloHabilitado(req.db, req.auth.tenantId, modulo))) {
        return res.status(403).json({
          // EN USTED, como todo el producto, y diciendo qué significa.
          // «No está habilitado para tu clínica» suena a un error del
          // sistema; lo que pasa es que la clínica no contrató —o
          // todavía no encendió— ese módulo.
          error: `Esta función es del módulo "${ETIQUETA_MODULO[modulo]}", que su clínica no tiene encendido.`,
          code: "MODULO_NO_HABILITADO",
          modulo,
        });
      }
      next();
    } catch (err) {
      console.error(`requiereModulo("${modulo}")`, err);
      res.status(500).json({ error: "Error al verificar la habilitación del módulo." });
    }
  };
}

export type ResultadoHabilitar =
  | { ok: true; estadoAnterior: "ausente" | "habilitado" | "deshabilitado" }
  | { ok: false; motivo: "tenant_inexistente" };

/**
 * Habilita o deshabilita un módulo para una clínica. Idempotente: volver
 * a habilitar algo ya habilitado no es un error y no pisa
 * `habilitado_en` (la primera habilitación es el dato que importa).
 *
 * Único punto de escritura de `tenant_modulos`, por el mismo motivo que
 * `moduloHabilitado` es el único de lectura. Lo usa el comando de
 * operación (`habilitarModulo.ts`).
 */
export async function fijarEstadoModulo(
  db: EjecutorSql,
  tenantId: string,
  modulo: Modulo,
  estado: "habilitado" | "deshabilitado"
): Promise<ResultadoHabilitar> {
  const tenant = await db.query(`SELECT 1 FROM tenants WHERE id = $1`, [tenantId]);
  if (tenant.rows.length === 0) return { ok: false, motivo: "tenant_inexistente" };

  const actual = await db.query(`SELECT estado FROM tenant_modulos WHERE tenant_id = $1 AND modulo = $2`, [
    tenantId,
    modulo,
  ]);
  const estadoAnterior: "ausente" | "habilitado" | "deshabilitado" =
    actual.rows.length === 0 ? "ausente" : actual.rows[0].estado;

  // `$3::varchar` explícito en los tres usos, no por prolijidad: sin el
  // cast, Postgres ve el mismo parámetro una vez como valor de una
  // columna varchar y dos veces comparado contra un literal de texto, y
  // falla con "inconsistent types deduced for parameter $3" (42P08,
  // "text versus character varying"). Es la misma ambigüedad de tipo de
  // parámetro dentro de un CASE WHEN que ya apareció en los estados de
  // agentes por país. Encontrado al correr la verificación, no leyendo
  // el SQL.
  await db.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en, deshabilitado_en)
     VALUES ($1, $2, $3::varchar,
             CASE WHEN $3::varchar = 'habilitado'    THEN now() ELSE NULL END,
             CASE WHEN $3::varchar = 'deshabilitado' THEN now() ELSE NULL END)
     ON CONFLICT (tenant_id, modulo) DO UPDATE SET
       estado = EXCLUDED.estado,
       -- COALESCE: conserva la fecha de la PRIMERA habilitación. Sin
       -- esto, deshabilitar y volver a habilitar borraría cuándo esta
       -- clínica empezó a usar el módulo.
       habilitado_en = CASE WHEN EXCLUDED.estado = 'habilitado'
                            THEN COALESCE(tenant_modulos.habilitado_en, now())
                            ELSE tenant_modulos.habilitado_en END,
       deshabilitado_en = CASE WHEN EXCLUDED.estado = 'deshabilitado'
                               THEN now() ELSE NULL END,
       actualizado_en = now()`,
    [tenantId, modulo, estado]
  );

  return { ok: true, estadoAnterior };
}

// ---------------------------------------------------------------------
// CAMBIAR UN MÓDULO, CON SUS COMPAÑEROS Y SU RASTRO
// ---------------------------------------------------------------------
//
// Ajuste del 2026-12-01: el prompt 01 había decidido que los módulos se
// habilitaran SOLO por comando, para que el rol de la aplicación de una
// clínica no pudiera habilitarse módulos a sí mismo. **Ese motivo no
// cambia**: lo que cambia es que el administrador de PLATAFORMA pueda
// hacerlo con un clic, porque hacerle escribir un comando a quien
// contrata un módulo es una fricción sin dueño.
//
// La protección sigue siendo la misma y vive en tres lados a la vez:
// el endpoint está en las rutas de plataforma, exige ese rol, y escribe
// con el pool administrativo —nunca con la conexión de la clínica—. La
// pantalla de la clínica sigue siendo de solo lectura.
//
// LA DECISIÓN TIENE QUE SER EXPLÍCITA, y eso lo valida el backend y no
// la pantalla: encender ventas cuando inventario está apagado, o apagar
// inventario cuando ventas y finanzas se alimentan de él, pide
// `confirmado: true`. No es un bloqueo —el relevamiento encontró que no
// hay combinaciones inválidas, ver `SE_ALIMENTA_DE`— es la diferencia
// entre elegir y que pase sin que nadie lo vea.

export interface CambioDeModulo {
  /** Qué se cambió de verdad, en orden de aplicación. */
  aplicados: Array<{ modulo: Modulo; estado: "habilitado" | "deshabilitado" }>;
}

export type ResultadoCambio =
  | { ok: true; cambio: CambioDeModulo }
  | { ok: false; motivo: "tenant_inexistente" }
  | {
      ok: false;
      motivo: "falta_confirmar";
      /** Los que se encenderían junto con este. */
      tambienSeEncienden: Modulo[];
      /** Los que se apagarían con este, porque se alimentan de él. */
      tambienSeApagan: Modulo[];
      aviso: string;
    };

/**
 * Enciende o apaga un módulo, arrastrando lo que corresponda.
 *
 * `confirmado` es la respuesta a la pregunta que devuelve este mismo
 * método cuando hay arrastre: se llama dos veces —una para preguntar y
 * otra para hacer—, que es lo que permite que la pantalla y el comando
 * muestren el mismo aviso sin escribirlo cada uno.
 *
 * NO BORRA NINGÚN DATO. Apagar un módulo esconde su menú y sus rutas, y
 * detiene sus procesos automáticos; las tablas quedan como estaban y al
 * encenderlo otra vez todo reaparece.
 */
export async function cambiarModulo(
  db: EjecutorSql,
  tenantId: string,
  modulo: Modulo,
  estado: "habilitado" | "deshabilitado",
  opciones: {
    confirmado?: boolean;
    /** Quién lo hizo, para la bitácora. */
    staffId?: string | null;
    motivo?: string | null;
    /** `pantalla` o `comando`: el §6 pide distinguirlos. */
    origen: "pantalla" | "comando";
  }
): Promise<ResultadoCambio> {
  const tenant = await db.query(`SELECT 1 FROM tenants WHERE id = $1`, [tenantId]);
  if (tenant.rows.length === 0) return { ok: false, motivo: "tenant_inexistente" };

  const habilitados = new Set(await modulosHabilitados(db, tenantId));

  // Qué arrastra este cambio.
  const tambienSeEncienden =
    estado === "habilitado" ? requiereEncender(modulo).filter((m) => !habilitados.has(m)) : [];
  const tambienSeApagan =
    estado === "deshabilitado" ? seAlimentanDe(modulo).filter((m) => habilitados.has(m)) : [];

  if ((tambienSeEncienden.length > 0 || tambienSeApagan.length > 0) && !opciones.confirmado) {
    const nombres = (ms: Modulo[]) => ms.map((m) => ETIQUETA_MODULO[m]).join(" y ");
    return {
      ok: false,
      motivo: "falta_confirmar",
      tambienSeEncienden,
      tambienSeApagan,
      aviso:
        estado === "habilitado"
          ? `${ETIQUETA_MODULO[modulo]} se alimenta de ${nombres(tambienSeEncienden)}: ` +
            `se habilitan ${tambienSeEncienden.length + 1} módulos.`
          : `${nombres(tambienSeApagan)} se alimenta${tambienSeApagan.length > 1 ? "n" : ""} de ` +
            `${ETIQUETA_MODULO[modulo]} y se apaga${tambienSeApagan.length > 1 ? "n" : ""} con él. ` +
            `Ningún dato se borra: deja de verse el menú y se detienen sus envíos automáticos.`,
    };
  }

  // EL ORDEN IMPORTA. Al encender, primero lo que alimenta; al apagar,
  // primero lo que se alimenta. Así la clínica nunca pasa por un estado
  // intermedio donde un módulo encendido no tiene de dónde leer.
  const aAplicar: Modulo[] =
    estado === "habilitado" ? [...tambienSeEncienden, modulo] : [...tambienSeApagan, modulo];

  const aplicados: CambioDeModulo["aplicados"] = [];
  for (const m of aAplicar) {
    const r = await fijarEstadoModulo(db, tenantId, m, estado);
    if (!r.ok) return r;
    // Lo que no cambió no se asienta: una bitácora con cien «habilitado
    // → habilitado» es una bitácora que nadie lee.
    if (r.estadoAnterior !== estado) {
      aplicados.push({ modulo: m, estado });
      await db.query(
        // `entidad_id` ES UUID: el nombre del modulo no va ahi —se
        // intento y Postgres lo rechazo con «invalid input syntax for
        // type uuid»—. El modulo viaja en `detalle`, que es jsonb y es
        // donde ya estan el origen, el motivo y el arrastre.
        `INSERT INTO bitacora_auditoria (tenant_id, staff_id, accion, entidad, entidad_id, detalle)
         VALUES ($1,$2,$3,'tenant_modulos',NULL,$4::jsonb)`,
        [
          tenantId,
          opciones.staffId ?? null,
          estado === "habilitado" ? "modulo_habilitado" : "modulo_deshabilitado",
          JSON.stringify({
            modulo: m,
            estadoAnterior: r.estadoAnterior,
            estado,
            origen: opciones.origen,
            motivo: opciones.motivo ?? null,
            // Si vino arrastrado, se dice por quién: dentro de un mes
            // nadie se acuerda de por qué se apagó finanzas.
            arrastradoPor: m === modulo ? null : modulo,
          }),
        ]
      );
    }
  }

  return { ok: true, cambio: { aplicados } };
}

/** El historial de cambios de módulos de una clínica, para la pantalla. */
export async function historialDeModulos(
  db: EjecutorSql,
  tenantId: string,
  limite = 50
): Promise<
  Array<{
    modulo: string;
    accion: string;
    estado: string;
    origen: string;
    motivo: string | null;
    arrastradoPor: string | null;
    quien: string | null;
    cuando: string;
  }>
> {
  const r = await db.query<{
    accion: string;
    detalle: Record<string, unknown>;
    quien: string | null;
    creado_en: string;
  }>(
    `SELECT b.accion, b.detalle, s.nombre AS quien, b.creado_en::text
       FROM bitacora_auditoria b
       LEFT JOIN staff_plataforma s ON s.id = b.staff_id
      WHERE b.tenant_id = $1 AND b.entidad = 'tenant_modulos'
      ORDER BY b.creado_en DESC
      LIMIT $2`,
    [tenantId, limite]
  );
  return r.rows.map((f) => ({
    modulo: String(f.detalle?.modulo ?? ""),
    accion: f.accion,
    estado: String(f.detalle?.estado ?? ""),
    origen: String(f.detalle?.origen ?? "desconocido"),
    motivo: (f.detalle?.motivo as string) ?? null,
    arrastradoPor: (f.detalle?.arrastradoPor as string) ?? null,
    quien: f.quien,
    cuando: f.creado_en,
  }));
}

/**
 * Las clínicas que tienen ESTE módulo encendido y pueden trabajar.
 *
 * Para los trabajos nocturnos. El §3 del prompt del 2026-12-01 pide que
 * los procesos automáticos de un módulo se detengan para la clínica que
 * lo tiene apagado, y el relevamiento encontró que **tres de catorce
 * jobs** lo miraban: `asesor`, `crm` y `fidelizacion`. Los demás
 * recorrían TODAS las clínicas.
 *
 * Qué significaba eso en la práctica: una clínica con ventas apagado
 * seguía recalculando su estacionalidad y sus índices de análisis todas
 * las noches. No se le mostraba —el menú está oculto— pero se le gastaba
 * tiempo de servidor y, en los jobs que escriben avisos, podía mandarle
 * un correo de un módulo que no contrató.
 *
 * SE FILTRA ACÁ Y NO EN CADA JOB para que el criterio sea uno: el mismo
 * motivo por el que `moduloHabilitado` es el único lector de
 * `tenant_modulos`. Y se mantiene el filtro de suscripción que los jobs
 * ya tenían: una clínica finalizada o en ventana de purga no trabaja,
 * tenga el módulo o no.
 */
export async function clinicasConModulo(
  db: EjecutorSql,
  modulo: Modulo
): Promise<Array<{ id: string; nombre: string }>> {
  const r = await db.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
       JOIN tenant_modulos tm ON tm.tenant_id = t.id
                             AND tm.modulo = $1
                             AND tm.estado = 'habilitado'
      WHERE COALESCE(s.estado, 'activa') NOT IN ('finalizada', 'ventana_purga')
      ORDER BY t.nombre`,
    [modulo]
  );
  return r.rows;
}

/**
 * Las clínicas para las que hay VENTAS QUE CALCULAR esta noche.
 *
 * Es la versión de `clinicasConModulo(db, "ventas")` que entiende la
 * distinción entre leer y operar: entran las que tienen la caja
 * encendida **y también** las que tienen ventas importadas.
 *
 * POR QUÉ IMPORTA, con el caso real: los trabajos nocturnos del 13
 * (análisis) y del 13b (estacionalidad) recorrían
 * `clinicasConModulo(pool, "ventas")`. Medicavet, con 19 602 ventas
 * importadas y la caja apagada, **no entraba en ninguno de los dos**:
 * aunque la pantalla hubiera dejado de dar 403, habría mostrado tablas
 * vacías, porque las pantallas leen lo que dejó el trabajo nocturno y
 * ese trabajo nunca corría para ella.
 *
 * Arreglar solo el gate de las rutas habría sido arreglar el síntoma.
 */
export async function clinicasConVentasQueLeer(
  db: EjecutorSql
): Promise<Array<{ id: string; nombre: string }>> {
  const r = await db.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE COALESCE(s.estado, 'activa') NOT IN ('finalizada', 'ventana_purga')
        AND (
          EXISTS (SELECT 1 FROM tenant_modulos tm
                   WHERE tm.tenant_id = t.id AND tm.modulo = 'ventas'
                     AND tm.estado = 'habilitado')
          OR EXISTS (SELECT 1 FROM vta_cuentas c
                      WHERE c.tenant_id = t.id
                        AND c.origen_sistema IS NOT NULL
                        AND c.origen_id IS NOT NULL)
        )
      ORDER BY t.nombre`
  );
  return r.rows;
}
