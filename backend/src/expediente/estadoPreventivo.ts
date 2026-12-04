import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------
// «AL DÍA», «VENCE EN N DÍAS» O «VENCIDA» — una sola definición.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE ARCHIVO
// ---------------------------------------------------------------------
//
// La migración 234 ya resolvió la mitad del problema: `preventivos_vigentes`
// es la única definición de QUÉ aplicación cuenta (la última de cada
// serie de un paciente activo). Lo que no existía era la otra mitad: en
// qué ESTADO está esa aplicación.
//
// Eso se calculaba comparando fechas en cada pantalla, y el umbral de
// «por vencer» se elegía suelto donde hiciera falta. La app del cliente
// habría sido el cuarto lugar, y con el peor síntoma posible: el correo
// del cliente diciendo «vence en 7 días» y su app pintando de ámbar algo
// que vence en 30. Dos verdades sobre la misma vacuna, firmadas por la
// misma clínica.
//
// ---------------------------------------------------------------------
// EL UMBRAL NO SE INVENTA ACÁ: ES EL DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// `configuracion_notificaciones.dias_aviso_vacunacion` y
// `dias_aviso_desparasitacion` (7 por omisión) ya existen y son los que
// deciden cuándo sale el recordatorio. Si la app usara otro número, la
// clínica tendría un aviso que no coincide con su propia pantalla.
//
// CONSECUENCIA QUE CONVIENE SABER ANTES DE MIRAR EL DISEÑO: el mockup
// del recorrido muestra «Vence en 12 días» en ámbar. Con el umbral por
// omisión de 7, esa misma vacuna sale «al día, próxima el 13 dic». No es
// una infidelidad al diseño: es el dato real ganándole al dato de
// ejemplo, que es lo que el prompt pide explícitamente («la misma
// definición de preventivos_vigentes que usa la clínica»).
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

export type EstadoPreventivo = "al_dia" | "por_vencer" | "vencida" | "sin_fecha";

export interface UmbralesPreventivo {
  vacunacion: number;
  desparasitacion: number;
}

/** Los mismos umbrales con los que la clínica manda sus recordatorios. */
export async function umbralesDeLaClinica(
  db: EjecutorSql,
  tenantId: string
): Promise<UmbralesPreventivo> {
  const r = await db.query<{ v: number | null; d: number | null }>(
    `SELECT dias_aviso_vacunacion AS v, dias_aviso_desparasitacion AS d
       FROM configuracion_notificaciones WHERE tenant_id = $1`,
    [tenantId]
  );
  // SIN FILA, los valores por omisión de la columna (7 y 7). Se repiten
  // acá porque una clínica que nunca tocó la pantalla no tiene fila, y
  // es el caso normal — no una excepción.
  return {
    vacunacion: r.rows[0]?.v ?? 7,
    desparasitacion: r.rows[0]?.d ?? 7,
  };
}

/**
 * Cuántos días faltan para una fecha, contados en días completos.
 *
 * Las dos fechas son `YYYY-MM-DD` y se comparan a mediodía UTC, no a
 * medianoche: a medianoche, un día con cambio de horario de verano
 * puede dar 23 o 25 horas y el redondeo se equivoca por uno. Es el
 * mismo truco que usa `vencimientoDe()`.
 */
export function diasHasta(fechaObjetivo: string, hoy: string): number {
  const a = Date.parse(`${fechaObjetivo}T12:00:00Z`);
  const b = Date.parse(`${hoy}T12:00:00Z`);
  return Math.round((a - b) / 86_400_000);
}

export function estadoDePreventivo(
  tipo: "vacunacion" | "desparasitacion",
  fechaProxima: string | null,
  hoy: string,
  umbrales: UmbralesPreventivo
): { estado: EstadoPreventivo; dias: number | null } {
  // SIN FECHA PRÓXIMA no es «al día»: es que no se sabe. La migración
  // del historial de Digital Vet dejó aplicaciones sin
  // `fecha_proxima_recomendada`, y mostrarlas en verde diría que están
  // cubiertas cuando nadie lo sabe.
  if (!fechaProxima) return { estado: "sin_fecha", dias: null };

  const dias = diasHasta(fechaProxima, hoy);
  if (dias < 0) return { estado: "vencida", dias };

  const umbral = tipo === "vacunacion" ? umbrales.vacunacion : umbrales.desparasitacion;
  if (dias <= umbral) return { estado: "por_vencer", dias };
  return { estado: "al_dia", dias };
}

/**
 * Cómo se lee ese estado, en «usted» y sin nombrar nada interno.
 *
 * La etiqueta vive al lado del cálculo y no en la pantalla porque la
 * usan la app del cliente, el carné y —cuando se unifique— la ficha de
 * la clínica. Tres pantallas escribiendo «Vence en N días» cada una por
 * su cuenta es cómo se llega a que una diga «vencido» y otra
 * «atrasado».
 */
export function etiquetaDeEstado(estado: EstadoPreventivo, dias: number | null): string {
  switch (estado) {
    case "vencida":
      // `dias` es negativo acá.
      return dias !== null && dias <= -1
        ? `Vencida hace ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "día" : "días"}`
        : "Vencida";
    case "por_vencer":
      if (dias === 0) return "Vence hoy";
      return `Vence en ${dias} ${dias === 1 ? "día" : "días"}`;
    case "al_dia":
      return "Al día";
    case "sin_fecha":
      return "Sin fecha de próxima";
  }
}

/** Lo que la app necesita para pintar: verde, ámbar o rojo. */
export function tonoDeEstado(estado: EstadoPreventivo): "ok" | "aviso" | "alerta" | "neutro" {
  switch (estado) {
    case "al_dia":
      return "ok";
    case "por_vencer":
      return "aviso";
    case "vencida":
      return "alerta";
    case "sin_fecha":
      return "neutro";
  }
}

/** ¿Es algo que el cliente tiene que resolver? Ordena las tarjetas de Inicio. */
export function pideAtencion(estado: EstadoPreventivo): boolean {
  return estado === "vencida" || estado === "por_vencer";
}
