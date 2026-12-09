import React from "react";

export interface TableColumn<T> {
  key: string;
  /**
   * EL ENCABEZADO ES UN NODO, no un texto.
   *
   * Lo pide la columna de «elegir todos» de «Por recuperar» (cola C,
   * punto 22): su encabezado ES la casilla. La alternativa era un
   * `as unknown as string` en la pantalla, que es mentirle al tipo para
   * que deje pasar lo que igual se iba a renderizar bien.
   *
   * Un texto sigue siendo válido, así que las ~90 tablas del sistema no
   * se tocan.
   */
  header: React.ReactNode;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string;
  emptyMessage?: string;
  /**
   * Las columnas por las que se puede ordenar, por su `key`.
   *
   * ORDENAR VIVE ACÁ Y NO EN CADA PANTALLA (§4 del paquete de la noche
   * del 2026-11-30). La lista de cuentas de la caja lo necesitaba —por
   * antigüedad y por monto— y la tabla común no lo tenía: la alternativa
   * era una cabecera a mano en esa pantalla, y la siguiente que lo
   * necesitara haría la suya.
   *
   * LA TABLA NO ORDENA LOS DATOS: avisa que se apretó una cabecera. Quien
   * llama decide cómo comparar, porque solo él sabe si «antigüedad» es un
   * número de segundos o un texto, y si el orden se resuelve en el
   * navegador o pidiéndole otra página al servidor.
   */
  ordenables?: string[];
  /** Por qué columna está ordenada hoy, y en qué sentido. */
  orden?: { key: string; asc: boolean };
  alOrdenar?: (key: string) => void;
}

export function Table<T>({
  columns,
  data,
  rowKey,
  emptyMessage = "No hay datos para mostrar.",
  ordenables,
  orden,
  alOrdenar,
}: TableProps<T>) {
  if (data.length === 0) {
    return <p className="py-8 text-center text-sm text-text-muted">{emptyMessage}</p>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-black/5 bg-surface">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-black/5 bg-background/60">
            {columns.map((col) => {
              const ordenable = !!alOrdenar && (ordenables ?? []).includes(col.key);
              const activa = orden?.key === col.key;
              return (
                <th
                  key={col.key}
                  aria-sort={activa ? (orden?.asc ? "ascending" : "descending") : undefined}
                  className="px-6 py-3 text-xs font-bold uppercase tracking-wide text-primary"
                >
                  {ordenable ? (
                    <button
                      type="button"
                      onClick={() => alOrdenar?.(col.key)}
                      className="flex items-center gap-1 uppercase tracking-wide hover:underline"
                    >
                      {col.header}
                      {/* LA FLECHA SOLO EN LA COLUMNA ACTIVA: una flecha
                          en cada cabecera no dice por cuál está
                          ordenada, que es justo lo que hay que saber. */}
                      <span aria-hidden="true" className={activa ? "" : "text-text-muted/40"}>
                        {activa ? (orden?.asc ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={rowKey(row)} className="border-b border-black/5 last:border-0 hover:bg-background/40">
              {columns.map((col) => (
                <td key={col.key} className={["px-6 py-4", col.className ?? ""].join(" ")}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
