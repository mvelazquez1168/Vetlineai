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
  /**
   * LA COLUMNA QUEDA PEGADA AL BORDE CUANDO LA TABLA SE DESBORDA.
   *
   * Pedido de Miguel del 15/12: «los botones Cobrar salen cortados» en
   * la lista de cuentas de la caja. Los botones no estaban cortados —ya
   * llevan `whitespace-nowrap`—: lo que pasaba es que la tabla es mas
   * ancha que la pantalla, el contenedor la deja desplazar
   * (`overflow-x-auto`) y la ULTIMA COLUMNA, que es la de las acciones,
   * queda fuera de la vista. Para cobrar habia que desplazar la tabla a
   * la derecha, y en una caja con alguien esperando eso es un clic que
   * nadie encuentra.
   *
   * Con `fija: "derecha"` esa columna flota sobre el resto y siempre se
   * ve. Es la columna de acciones de cualquier tabla; el nombre dice
   * donde se pega y no «acciones» porque el componente no sabe que hay
   * adentro.
   *
   * NO se usa por omision: una tabla que entra en la pantalla no
   * necesita nada pegado, y pegar algo que no hace falta agrega una
   * sombra y un borde que no explican nada.
   */
  fija?: "derecha";
}

/**
 * Las clases de una celda pegada a la derecha.
 *
 * ESCRITAS ENTERAS Y EN UNA CONSTANTE, no armadas con `${}`: Tailwind
 * lee el codigo como texto y una clase interpolada no se genera —no
 * falla, no avisa, no se ve—. Es la misma trampa que ya mordio en los
 * colores de cuadrante.
 *
 * `bg-inherit` y no `bg-surface`: la fila puede venir tenida
 * (`rowClassName`), y una celda flotante con su propio fondo dejaria una
 * costura de otro color justo donde esta el boton.
 *
 * El borde izquierdo es lo que avisa que la columna flota. Sin el, al
 * desplazar la tabla el texto pasa por debajo y parece un error de
 * dibujo.
 */
const CELDA_FIJA_DERECHA =
  "sticky right-0 z-10 bg-inherit border-l border-black/5";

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
  /**
   * Clases extra para una fila, según sus datos.
   *
   * ESTÁ ACÁ Y NO EN CADA PANTALLA, por el mismo motivo que `ordenables`:
   * la tabla Pareto necesita resaltar el 80 % del acumulado, y la
   * alternativa era que esa pantalla se escribiera su propia tabla a
   * mano. La siguiente que necesitara resaltar filas haría la suya, y
   * serían tres tablas distintas para la misma pregunta.
   */
  rowClassName?: (row: T) => string;
  /**
   * Qué hacer al tocar una fila.
   *
   * Cuando se pasa, la fila ES un botón: cursor, foco con el teclado y
   * Enter. Una fila clicable que no se puede alcanzar con el teclado deja
   * afuera a quien no usa el mouse, y la pantalla no avisa.
   */
  onRowClick?: (row: T) => void;
}

export function Table<T>({
  columns,
  data,
  rowKey,
  emptyMessage = "No hay datos para mostrar.",
  ordenables,
  orden,
  alOrdenar,
  rowClassName,
  onRowClick,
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
                  className={[
                    "px-6 py-3 text-xs font-bold uppercase tracking-wide text-primary",
                    col.fija === "derecha" ? CELDA_FIJA_DERECHA : "",
                  ].join(" ")}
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
            <tr
              key={rowKey(row)}
              className={[
                // `bg-surface` EXPLICITO para que la celda fija tenga un
                // fondo que heredar: sin el, `bg-inherit` da transparente
                // y el contenido de las otras columnas pasa por debajo.
                // Una fila tenida por `rowClassName` lo pisa, que es lo
                // que se quiere.
                "border-b border-black/5 bg-surface last:border-0 hover:bg-background/40",
                rowClassName?.(row) ?? "",
                onRowClick ? "cursor-pointer" : "",
              ].join(" ")}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              // CON EL TECLADO TAMBIÉN. Una fila clicable sin `tabIndex`
              // ni `Enter` deja afuera a quien no usa el mouse, y nada en
              // la pantalla lo avisa.
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={[
                    "px-6 py-4",
                    col.fija === "derecha" ? CELDA_FIJA_DERECHA : "",
                    col.className ?? "",
                  ].join(" ")}
                >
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
