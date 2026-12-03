import { getStoredToken } from "../hooks/useAuth";
import { apiFetch } from "./api";

// ---------------------------------------------------------------------
// Importación diaria de ventas desde Digital Vet — prompt 22.
// ---------------------------------------------------------------------

export interface VistaPrevia {
  archivo: string;
  desde: string;
  hasta: string;
  lineas: number;
  documentosNuevos: number;
  documentosRepetidos: number;
  clientesLigados: number;
  clientesSinLigar: number;
  notasDeCredito: number;
  totalArchivo: number;
  sinLigar: Array<{ nombre: string; documentos: number; total: number }>;
  problemas: string[];
}

export interface ImportacionDelHistorial {
  id: string;
  archivo: string;
  desde: string;
  hasta: string;
  lineas: number;
  documentosNuevos: number;
  clientesSinLigar: number;
  totalArchivo: number;
  totalImportado: number;
  estado: string;
  subidaPor: string | null;
  subidaEn: string;
}

/**
 * El archivo viaja como `multipart/form-data`.
 *
 * NO SE LE PONE `Content-Type` A MANO: el navegador tiene que agregar
 * el `boundary`, y escribirlo uno mismo lo rompe sin decir por qué.
 */
async function subir<T>(path: string, archivo: File): Promise<T> {
  const cuerpo = new FormData();
  cuerpo.append("archivo", archivo);
  return apiFetch<T>(path, { method: "POST", token: getStoredToken(), body: cuerpo });
}

export const ventasDiariasApi = {
  previsualizar: (archivo: File) =>
    subir<VistaPrevia>("/migracion/ventas-diarias/previsualizar", archivo),

  aplicar: (archivo: File) =>
    subir<{
      importacionId: string;
      documentosCreados: number;
      documentosAnulados: number;
      ligadosAUnaAtencion: number;
      totalImportado: number;
    }>("/migracion/ventas-diarias/aplicar", archivo),

  historial: () =>
    apiFetch<{ importaciones: ImportacionDelHistorial[]; diasSinImportar: string[] }>(
      "/migracion/ventas-diarias",
      { token: getStoredToken() }
    ),

  deshacer: (id: string, motivo: string) =>
    apiFetch<{ borradas: number }>(`/migracion/ventas-diarias/${id}/deshacer`, {
      method: "POST",
      token: getStoredToken(),
      body: JSON.stringify({ motivo }),
    }),
};
