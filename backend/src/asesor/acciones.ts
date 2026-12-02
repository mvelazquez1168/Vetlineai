import { PoolClient } from "pg";
import { fechaCortaEnZona, fechaHoyEnZona } from "../fecha";
import { ContextoAsesor } from "./herramientas";
import { guardarSegmento } from "../crm/segmentos";
import { guardarCampana } from "../crm/campanas";
import { crearTarea } from "../crm/tareas";
import { crearOrden } from "../inventario/compras";
import {
  crearIniciativa,
  iniciativaDeLaRespuesta,
  iniciativaIgualEnCurso,
} from "./iniciativas";
import { PANTALLA } from "../pantallas";

// ---------------------------------------------------------------------
// LAS ACCIONES DEL ASESOR — prompt 16b, §2.4 y §5.
//
// ---------------------------------------------------------------------
// TRES REGLAS, Y NINGUNA ES NEGOCIABLE
// ---------------------------------------------------------------------
//
//   1. **TODO PASA POR LA PUERTA ÚNICA DE SU MÓDULO.** Una campaña se
//      crea con `guardarCampana` del 14 —con su tope de descuento, su
//      segmento y su aprobación de cuatro ojos—; una orden de compra con
//      `crearOrden` del 06 —con su consecutivo y su estado «sugerida»—;
//      una tarea con `crearTarea`. El asesor NO escribe en esas tablas:
//      si lo hiciera, sería un segundo camino sin las validaciones del
//      primero, y el día que el 14 agregue una regla, el asesor no la
//      tendría.
//   2. **NADA SE ENVÍA.** Una campaña nace en BORRADOR y necesita que
//      una persona la apruebe —y en el 14 la aprueba alguien distinto de
//      quien la creó—. Una orden nace SUGERIDA. El asesor prepara; la
//      clínica decide.
//   3. **LA AUTONOMÍA MANDA.** `confirma` por omisión: el asesor
//      devuelve lo que haría y no lo hace hasta que alguien confirme.
//      `solo` se habilita acción por acción, y aun así la campaña queda
//      en borrador: «ejecuta solo» significa «prepará sin preguntarme»,
//      no «mandá sin preguntarme».
//
// ---------------------------------------------------------------------
// LO QUE NO EXISTE ACÁ, Y POR LO TANTO NO SE PUEDE HABILITAR
// ---------------------------------------------------------------------
//
// Escribir contenido clínico, mover saldo de controlados, anular, dar
// descuentos, registrar pagos y mandar mensajes fuera del CRM. No están
// en el CHECK de `agente_autonomia` ni en este archivo: no son una
// política apagada, son una ausencia.
// ---------------------------------------------------------------------

export type TipoAccion = "campana_borrador" | "orden_compra" | "tarea";

export interface ResultadoAccion {
  accion: TipoAccion;
  /** `false` cuando la autonomía exige confirmación y no vino. */
  ejecutada: boolean;
  /** Qué se hizo, o qué se haría. */
  descripcion: string;
  destinoTabla?: string | null;
  destinoId?: string | null;
  iniciativaId?: string;
  /**
   * Ya se había ejecutado antes: no se creó nada nuevo.
   *
   * La pantalla lo usa para decirlo así en vez de felicitar por algo que
   * no pasó.
   */
  yaEstaba?: boolean;
  /**
   * Hay una iniciativa igual en curso y hace falta confirmar.
   *
   * No es un error: es una pregunta. Quien llama la repite con
   * `forzar: true` si la respuesta es sí.
   */
  requiereConfirmacion?: boolean;
  /** Cuándo se mide la iniciativa, para decirlo en la confirmación. */
  venceEn?: string;
  /** Cuántos clientes quedaron en la lista. */
  clientes?: number;
  /** A dónde ir a verlo. */
  pantalla?: string;
  nivel: string;
  advertencias: string[];
}

export class AccionInvalida extends Error {}

async function nivel(db: PoolClient, tenantId: string, accion: string): Promise<string> {
  const r = await db.query<{ nivel: string }>(
    `SELECT nivel FROM agente_autonomia WHERE tenant_id = $1 AND accion = $2`,
    [tenantId, accion]
  );
  return r.rows[0]?.nivel ?? "confirma";
}

export async function guardarAutonomia(
  db: PoolClient,
  ctx: ContextoAsesor,
  accion: string,
  valor: string
): Promise<void> {
  await db.query(
    `INSERT INTO agente_autonomia (tenant_id, accion, nivel, actualizado_por, actualizado_en)
     VALUES ($1,$2,$3,$4, now())
     ON CONFLICT (tenant_id, accion) DO UPDATE
       SET nivel = EXCLUDED.nivel, actualizado_por = EXCLUDED.actualizado_por,
           actualizado_en = now()`,
    [ctx.tenantId, accion, valor, ctx.personaId]
  );
}

export async function autonomia(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ accion: string; nivel: string }>> {
  const acciones = ["campana_borrador", "orden_compra", "tarea", "cita", "iniciativa"];
  const r = await db.query<{ accion: string; nivel: string }>(
    `SELECT accion, nivel FROM agente_autonomia WHERE tenant_id = $1`,
    [tenantId]
  );
  const puestas = new Map(r.rows.map((f) => [f.accion, f.nivel]));
  return acciones.map((a) => ({ accion: a, nivel: puestas.get(a) ?? "confirma" }));
}

/**
 * Ejecuta una acción que el asesor sugirió.
 *
 * `confirmado` lo manda la pantalla cuando la persona apretó el botón.
 * Con autonomía `confirma` y sin `confirmado`, esto devuelve lo que
 * haría y no toca nada: es la vista previa.
 */
export async function ejecutarAccion(
  db: PoolClient,
  ctx: ContextoAsesor,
  d: {
    accion: TipoAccion;
    confirmado?: boolean;
    mensajeId?: string | null;
    diagnostico?: string | null;
    titulo: string;
    /** La lista accionable del diagnóstico. */
    lista: Array<Record<string, unknown>>;
    /** Para la campaña. */
    cuerpo?: string;
    asunto?: string | null;
    canal?: "correo" | "whatsapp";
    /** Para la orden de compra. */
    proveedorId?: string | null;
    bodegaId?: string | null;
    /** Para la tarea. */
    responsableId?: string | null;
    /** La medición de la iniciativa. */
    metrica?: string | null;
    horizonteDias?: 30 | 60 | 90;
    /**
     * Crear otra aunque ya haya una iniciativa igual en curso.
     *
     * Es la respuesta a la pregunta que devuelve `requiereConfirmacion`:
     * la pantalla la hace y, si la persona dice que sí, repite con esto.
     */
    forzar?: boolean;
  }
): Promise<ResultadoAccion> {
  if (!ctx.permisos.has("asesor.ejecutar")) {
    throw new AccionInvalida(
      "Hace falta el permiso «Ejecutar las acciones que el asesor sugiere»."
    );
  }
  const n = await nivel(db, ctx.tenantId, d.accion);
  if (n === "informa") {
    throw new AccionInvalida(
      "Esta acción está en «solo informa»: el asesor no la ejecuta. Se cambia en la configuración del asesor."
    );
  }
  const haceFaltaConfirmar = n !== "solo";
  if (haceFaltaConfirmar && !d.confirmado) {
    return {
      accion: d.accion,
      ejecutada: false,
      descripcion: previa(d),
      nivel: n,
      advertencias: ["Falta confirmar: la clínica tiene esta acción en «pide confirmación»."],
    };
  }
  if (d.lista.length === 0) {
    throw new AccionInvalida("La lista está vacía: no hay sobre qué actuar.");
  }

  if (d.accion === "campana_borrador") return campana(db, ctx, d, n);
  if (d.accion === "orden_compra") return orden(db, ctx, d, n);
  return tarea(db, ctx, d, n);
}

function previa(d: { accion: TipoAccion; lista: Array<Record<string, unknown>>; titulo: string }): string {
  if (d.accion === "campana_borrador") {
    return `Se crearía un segmento con ${d.lista.length} cliente(s) y una campaña EN BORRADOR, que después alguien tiene que aprobar.`;
  }
  if (d.accion === "orden_compra") {
    return `Se crearía una orden de compra SUGERIDA con ${d.lista.length} línea(s).`;
  }
  return `Se crearía${d.lista.length > 1 ? "n" : ""} ${d.lista.length} tarea(s): ${d.titulo}.`;
}

/**
 * La lista de clientes → segmento → campaña en borrador.
 *
 * EL SEGMENTO ES UNA FOTO y el nombre lo dice: lleva la fecha y el
 * diagnóstico del que salió. Un segmento «Clientes en riesgo» que se
 * recalculara solo haría que la campaña de hoy le llegue mañana a otra
 * gente, y entonces la medición de la iniciativa no mediría nada.
 */
async function campana(
  db: PoolClient,
  ctx: ContextoAsesor,
  d: Parameters<typeof ejecutarAccion>[2],
  nivelActual: string
): Promise<ResultadoAccion> {
  const ids = d.lista
    .map((f) => String(f.propietarioId ?? f.propietario_id ?? f.clienteId ?? ""))
    .filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (ids.length === 0) {
    throw new AccionInvalida(
      "Esa lista no trae clientes: no se puede armar una campaña con ella. (Las listas de productos van a una orden de compra.)"
    );
  }
  // ¿YA SE EJECUTÓ ESTA MISMA ACCIÓN SOBRE ESTA MISMA RESPUESTA?
  //
  // Se pregunta ANTES de crear el segmento: descubrirlo al final dejaba
  // un segmento y una campaña de más por cada clic. Miguel apretó tres
  // veces y quedaron tres de cada cosa.
  const ya = await iniciativaDeLaRespuesta(db, ctx.tenantId, d.mensajeId, "campana_borrador");
  if (ya) {
    return {
      accion: "campana_borrador",
      ejecutada: true,
      yaEstaba: true,
      descripcion:
        `Esta acción ya se había ejecutado: la campaña y la iniciativa existen, con ` +
        `${ya.clientes} cliente(s). No se creó nada nuevo.`,
      destinoTabla: ya.destinoTabla,
      destinoId: ya.destinoId,
      iniciativaId: ya.id,
      venceEn: ya.venceEn,
      clientes: ya.clientes,
      pantalla: PANTALLA.crmCampanas,
      nivel: nivelActual,
      advertencias: [],
    };
  }

  // ¿Y HAY UNA IGUAL EN CURSO, de otra respuesta? Ahí no se bloquea: se
  // avisa y se deja decidir, porque repetirle una campaña a los mismos
  // clientes puede ser deliberado.
  if (!d.forzar) {
    const igual = await iniciativaIgualEnCurso(db, ctx.tenantId, "campana_borrador", ids);
    if (igual) {
      return {
        accion: "campana_borrador",
        ejecutada: false,
        requiereConfirmacion: true,
        descripcion:
          `Ya hay una iniciativa igual en curso desde el ` +
          `${fechaCortaEnZona(igual.desde, ctx.zonaHoraria)}, con los ` +
          `mismos ${ids.length} cliente(s). ¿Crear otra de todos modos?`,
        destinoTabla: null,
        destinoId: null,
        iniciativaId: igual.id,
        pantalla: PANTALLA.iniciativas,
        nivel: nivelActual,
        advertencias: [],
      };
    }
  }

  // LA ZONA VIENE EN EL CONTEXTO (D-010): el nombre de la campaña
  // lleva la fecha, y a las 19:00 de Costa Rica decía la de mañana.
  const hoy = fechaHoyEnZona(ctx.zonaHoraria);
  const nombre = `${d.titulo} — ${hoy}`.slice(0, 120);

  const segmentoId = await guardarSegmento(db, ctx.tenantId, ctx.personaId, {
    nombre: nombre.slice(0, 80),
    descripcion:
      `Lista del asesor de gestión, diagnóstico «${d.diagnostico ?? "—"}», del ${hoy}. ` +
      `Es una foto: no se recalcula.`,
    reglas: { campo: "en_lista", ids },
  });

  const campanaId = await guardarCampana(db, ctx.tenantId, ctx.personaId, {
    nombre,
    segmentoId,
    canal: d.canal ?? "correo",
    asunto: d.asunto ?? d.titulo.slice(0, 120),
    cuerpo:
      d.cuerpo ??
      `Hola {{cliente}}: le escribimos de {{clinica}} porque queremos saber cómo está {{mascota}}. ` +
        `Si quiere, le buscamos un espacio.`,
    desde: hoy,
    ventanaDias: 30,
    controlPct: 10,
  });

  const iniciativa = await crearIniciativa(db, ctx, {
    titulo: d.titulo,
    diagnostico: d.diagnostico ?? null,
    accion: "campana_borrador",
    destinoTabla: "crm_campanas",
    destinoId: campanaId,
    lista: ids,
    metrica: d.metrica ?? "venta_atribuida",
    horizonteDias: d.horizonteDias ?? 30,
    mensajeId: d.mensajeId ?? null,
  });

  return {
    accion: "campana_borrador",
    ejecutada: true,
    venceEn: iniciativa.venceEn,
    clientes: ids.length,
    descripcion:
      `Segmento con ${ids.length} cliente(s) y campaña EN BORRADOR creados. ` +
      `No se envió nada: la campaña necesita que alguien la apruebe, y en el CRM la aprueba ` +
      `alguien distinto de quien la creó.`,
    destinoTabla: "crm_campanas",
    destinoId: campanaId,
    iniciativaId: iniciativa.id,
    pantalla: PANTALLA.crmCampanas,
    nivel: nivelActual,
    advertencias: [
      "Un 10 % de la lista queda como grupo de control, para poder medir si la campaña sirvió.",
      "Quien no dio consentimiento no recibe nada, y la previsualización de la campaña dice cuántos son.",
    ],
  };
}

/** La lista de productos → orden de compra sugerida. */
async function orden(
  db: PoolClient,
  ctx: ContextoAsesor,
  d: Parameters<typeof ejecutarAccion>[2],
  nivelActual: string
): Promise<ResultadoAccion> {
  const bodega =
    d.bodegaId ??
    (
      await db.query<{ id: string }>(
        `SELECT id FROM inv_bodegas WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
        [ctx.tenantId]
      )
    ).rows[0]?.id;
  if (!bodega) throw new AccionInvalida("La clínica no tiene ninguna bodega cargada.");

  // UNA ORDEN ES DE UN PROVEEDOR. La lista del diagnóstico puede traer
  // productos de varios, así que se arma la del proveedor pedido —o la
  // del que más líneas tenga— y la respuesta dice cuántas quedaron
  // afuera: una orden con productos de tres proveedores no se la puede
  // mandar a ninguno.
  const porProveedor = new Map<string, Array<Record<string, unknown>>>();
  for (const f of d.lista) {
    const prov = String(f.proveedorId ?? f.proveedor_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(prov)) continue;
    porProveedor.set(prov, [...(porProveedor.get(prov) ?? []), f]);
  }
  // El diagnóstico trae el nombre del proveedor, no su id: se resuelve.
  if (porProveedor.size === 0) {
    const nombres = [...new Set(d.lista.map((f) => String(f.proveedor ?? "")).filter(Boolean))];
    if (nombres.length > 0) {
      const r = await db.query<{ id: string; nombre: string }>(
        `SELECT id, nombre FROM inv_proveedores WHERE tenant_id = $1 AND nombre = ANY($2::text[])`,
        [ctx.tenantId, nombres]
      );
      for (const p of r.rows) {
        porProveedor.set(
          p.id,
          d.lista.filter((f) => String(f.proveedor ?? "") === p.nombre)
        );
      }
    }
  }
  const elegido =
    d.proveedorId ??
    [...porProveedor.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  if (!elegido) {
    throw new AccionInvalida(
      "Ninguno de esos productos tiene proveedor preferido cargado: la orden no sabría a quién pedirle."
    );
  }
  const lineas = porProveedor.get(elegido) ?? [];
  const afuera = d.lista.length - lineas.length;

  const presentaciones = await db.query<{ producto_id: string; id: string }>(
    `SELECT DISTINCT ON (producto_id) producto_id, id
       FROM inv_presentaciones
      WHERE tenant_id = $1 AND para_compra AND activo
        AND producto_id = ANY($2::uuid[])
      ORDER BY producto_id, factor DESC`,
    [ctx.tenantId, lineas.map((f) => String(f.productoId ?? f.producto_id))]
  );
  const porProducto = new Map(presentaciones.rows.map((f) => [f.producto_id, f.id]));

  const lineasOrden = lineas
    .map((f) => {
      const productoId = String(f.productoId ?? f.producto_id ?? "");
      const presentacionId = porProducto.get(productoId);
      const cantidad = Number(f.pedirAhora ?? f.faltante ?? 0);
      return presentacionId && cantidad > 0
        ? { productoId, presentacionId, cantidadPedida: Math.ceil(cantidad) }
        : null;
    })
    .filter((x): x is { productoId: string; presentacionId: string; cantidadPedida: number } => !!x);

  if (lineasOrden.length === 0) {
    throw new AccionInvalida(
      "Ninguno de esos productos tiene una presentación de compra activa: la orden no sabría en qué unidad pedir."
    );
  }

  const creada = await crearOrden(db, ctx.tenantId, {
    proveedorId: elegido,
    bodegaId: bodega,
    lineas: lineasOrden,
    estado: "sugerida",
    creadoPor: ctx.personaId,
  });

  const iniciativa = await crearIniciativa(db, ctx, {
    titulo: d.titulo,
    diagnostico: d.diagnostico ?? null,
    accion: "orden_compra",
    destinoTabla: "inv_ordenes_compra",
    destinoId: creada.id,
    lista: lineasOrden.map((l) => l.productoId),
    metrica: d.metrica ?? "quiebres",
    horizonteDias: d.horizonteDias ?? 30,
    mensajeId: d.mensajeId ?? null,
  });

  return {
    accion: "orden_compra",
    ejecutada: true,
    descripcion:
      `Orden de compra SUGERIDA número ${creada.numero} con ${lineasOrden.length} línea(s). ` +
      `No se envió a nadie: hay que revisarla y aprobarla.`,
    destinoTabla: "inv_ordenes_compra",
    destinoId: creada.id,
    iniciativaId: iniciativa.id,
    pantalla: PANTALLA.inventarioCompras,
    nivel: nivelActual,
    advertencias:
      afuera > 0
        ? [
            `${afuera} producto(s) de la lista son de otro proveedor y quedaron afuera: una orden es ` +
              `de un solo proveedor. Repita la acción eligiendo el otro.`,
          ]
        : [],
  };
}

/** La lista → tareas, una por fila, con su responsable. */
async function tarea(
  db: PoolClient,
  ctx: ContextoAsesor,
  d: Parameters<typeof ejecutarAccion>[2],
  nivelActual: string
): Promise<ResultadoAccion> {
  // EL TOPE ES DELIBERADO: veinte tareas son una bandeja de trabajo;
  // doscientas son una bandeja que nadie abre. Si la lista es más larga,
  // se dice y se crean las primeras veinte por valor.
  const tope = 20;
  const aCrear = d.lista.slice(0, tope);
  const ids: string[] = [];
  for (const f of aCrear) {
    const propietarioId = String(f.propietarioId ?? f.propietario_id ?? "");
    const id = await crearTarea(db, ctx.tenantId, ctx.personaId, {
      propietarioId: /^[0-9a-f-]{36}$/i.test(propietarioId) ? propietarioId : null,
      titulo: `${d.titulo}`.slice(0, 160),
      detalle:
        `Del asesor de gestión, diagnóstico «${d.diagnostico ?? "—"}». ` +
        `${JSON.stringify(f).slice(0, 400)}`,
      responsableId: d.responsableId ?? null,
      origen: "asesor",
    });
    ids.push(id);
  }

  const iniciativa = await crearIniciativa(db, ctx, {
    titulo: d.titulo,
    diagnostico: d.diagnostico ?? null,
    accion: "tarea",
    destinoTabla: "crm_tareas",
    destinoId: ids[0] ?? null,
    lista: ids,
    metrica: d.metrica ?? "tareas_cerradas",
    horizonteDias: d.horizonteDias ?? 30,
    mensajeId: d.mensajeId ?? null,
  });

  return {
    accion: "tarea",
    ejecutada: true,
    descripcion: `${ids.length} tarea(s) creadas en la bandeja del día.`,
    destinoTabla: "crm_tareas",
    destinoId: ids[0],
    iniciativaId: iniciativa.id,
    pantalla: PANTALLA.crmHoy,
    nivel: nivelActual,
    advertencias:
      d.lista.length > tope
        ? [
            `La lista tenía ${d.lista.length} filas y se crearon las primeras ${tope}: una bandeja ` +
              `con doscientas tareas es una bandeja que nadie abre.`,
          ]
        : [],
  };
}
