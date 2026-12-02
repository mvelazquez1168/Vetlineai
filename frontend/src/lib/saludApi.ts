import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Cliente de Salud del negocio y Potencial de crecimiento (16c).
//
// Los tipos son los del backend, uno a uno: si allá cambia una métrica,
// acá falla la compilación en vez de llegar `undefined` a la pantalla.
// Es la lección del campo `tipo` que el panel del asesor no recibía.
// ---------------------------------------------------------------------

function pedir<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { token: getStoredToken() });
}

export interface PeriodoSalud {
  etiqueta: string;
  desde: string;
  hasta: string;
  completo: boolean;
  meses: number;
}

export interface MetricasDelPeriodo {
  periodo: PeriodoSalud;
  ventaNeta: number;
  ventaDeContado: number;
  clientesActivos: number;
  clientesNuevos: number;
  retencionPct: number | null;
  retencionBase: number;
  facturasPorCliente: number | null;
  visitasPorCliente: number | null;
  ventaPorCliente: number | null;
  unaSolaVisitaPct: number | null;
  concentracionPct: number | null;
}

export interface SaludDelNegocio {
  periodos: MetricasDelPeriodo[];
  mezcla: Array<{ linea: string; monto: number; porcentaje: number }>;
  sinCategoriaPct: number;
  cohortes: Array<{
    anio: number;
    clientes: number;
    siguenPorAnio: Array<{ anio: number; pct: number }>;
  }>;
  perdidos: { cantidad: number; ventaAnualPromedio: number; umbralMeses: number };
  cumplimientoPreventivo: {
    aTiempo: number;
    vencidasSinAplicar: number;
    porcentaje: number | null;
  };
  tendencia: {
    ventaUltimos12: number;
    pico3Anios: number;
    variacionContraPicoPct: number | null;
  };
  salvedades: string[];
  calculadoEn: string;
}

export interface Palanca {
  clave: string;
  nombre: string;
  queHacer: string;
  supuesto: { palanca: string; bajo: number; alto: number; nota: string; propio: boolean };
  comoSeCalcula: string;
  montoBajo: number;
  montoAlto: number;
  pctBajo: number;
  pctAlto: number;
  faltaDato?: string;
}

export interface PotencialDeCrecimiento {
  ventaBase: number;
  palancas: Palanca[];
  realista: { pct: number; monto: number; horizonte: string };
  maduro: { pct: number; monto: number; horizonte: string };
  factorTraslape: number;
  referenteRetencion: { valor: number; fuente: string; anio: number } | null;
  avisoDeCapacidad: string | null;
  limites: string[];
}

export const saludApi = {
  salud: () => pedir<SaludDelNegocio>("/metricas/salud-del-negocio"),
  potencial: () => pedir<PotencialDeCrecimiento>("/metricas/potencial"),
  perdidos: () =>
    pedir<{ filas: Array<Record<string, unknown>> }>("/metricas/salud-del-negocio/perdidos"),
  unaSolaVisita: (desde: string, hasta: string) =>
    pedir<{ filas: Array<Record<string, unknown>> }>(
      `/metricas/salud-del-negocio/una-sola-visita?desde=${desde}&hasta=${hasta}`
    ),
  guardarSupuesto: (d: { palanca: string; bajo: number; alto: number; nota?: string }) =>
    apiFetch<PotencialDeCrecimiento>("/metricas/potencial/supuestos", {
      method: "PUT",
      token: getStoredToken(),
      body: JSON.stringify(d),
    }),
};
