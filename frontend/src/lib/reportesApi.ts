import { apiFetch, apiFetchFile } from "./api";
import { getStoredToken } from "../hooks/useAuth";

// ---------------------------------------------------------------------
// LOS REPORTES BÁSICOS — cola C, punto 28.
//
// Tres llamadas: qué reportes puede ver quien pregunta, el reporte en
// JSON para la pantalla, y el mismo reporte como archivo.
//
// EL PERMISO SE PREGUNTA, NO SE DEDUCE. El catálogo podría mirar los
// permisos de la sesión y decidir por su cuenta, pero entonces habría
// dos listas —una acá y otra en `reportes/basicos.ts`— y el día que una
// cambie el síntoma sería una pantalla que da 403 recién al abrirla.
// ---------------------------------------------------------------------

export interface ColumnaDeReporte {
  clave: string;
  titulo: string;
  tipo?: "texto" | "numero" | "dinero" | "fecha";
}

export interface ReporteBasico {
  titulo: string;
  columnas: ColumnaDeReporte[];
  filas: Array<Record<string, string | number | null>>;
  /** Los totales que van arriba de la tabla. */
  totales?: Array<{ etiqueta: string; valor: string; detalle?: string }>;
  /** Qué significa este reporte. Va en pantalla y en el PDF. */
  nota?: string;
}

function cola(opciones: {
  desde: string;
  hasta: string;
  agrupar?: string;
  tipo?: string;
  formato?: string;
}): string {
  const q = new URLSearchParams();
  q.set("desde", opciones.desde);
  q.set("hasta", opciones.hasta);
  if (opciones.agrupar) q.set("agrupar", opciones.agrupar);
  if (opciones.tipo) q.set("tipo", opciones.tipo);
  if (opciones.formato) q.set("formato", opciones.formato);
  return q.toString();
}

export const reportesApi = {
  /** Cuáles de los reportes básicos puede ver esta persona. */
  basicosPermitidos: () =>
    apiFetch<{ reportes: string[] }>("/reportes/basicos", { token: getStoredToken() }),

  basico: (cual: string, opciones: { desde: string; hasta: string; agrupar?: string; tipo?: string }) =>
    apiFetch<ReporteBasico>(`/reportes/basicos/${cual}?${cola(opciones)}`, {
      token: getStoredToken(),
    }),

  exportar: (
    cual: string,
    opciones: { desde: string; hasta: string; agrupar?: string; tipo?: string },
    formato: "excel" | "pdf"
  ) =>
    apiFetchFile(`/reportes/basicos/${cual}/exportar?${cola({ ...opciones, formato })}`, {
      token: getStoredToken(),
    }),
};
