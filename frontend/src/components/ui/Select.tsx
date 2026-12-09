import React, { useId } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: SelectOption[];
  error?: string;
  /**
   * Lo que se muestra cuando el dato está vacío. Por omisión «Elija una
   * opción»; una pantalla puede decir algo más preciso («Elija la
   * especie»).
   */
  placeholder?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, options, error, className = "", id, placeholder, ...rest }, ref) => {
    // DEFECTO QUE ESTO CIERRA: cuando no venia ni `id` ni `name`, el
    // htmlFor quedaba vacio y la etiqueta no apuntaba a nada —
    // clickearla no enfocaba el campo y un lector de pantalla no podia
    // decir de que campo se trata. `useId` da un id estable por
    // instancia, asi que la asociacion existe siempre sin obligar a
    // cada pantalla a inventar un id.
    const generado = useId();
    const selectId = id ?? rest.name ?? generado;

    // -----------------------------------------------------------------
    // UN DATO VACÍO NO SE MUESTRA COMO LA PRIMERA OPCIÓN
    // -----------------------------------------------------------------
    //
    // Un `<select>` de HTML sin ninguna opción de valor vacío muestra
    // **la primera** cuando el valor no coincide con nada. No está
    // elegida —el formulario sigue teniendo el campo en blanco— pero en
    // pantalla se lee como si lo estuviera.
    //
    // Caso real, Medicavet: el paciente **Río** (expediente 706) tiene
    // la especie vacía, y «Editar ficha» mostraba **Especie = Canino**
    // mientras el aviso de al lado decía que estaba «sin especie» y no
    // dejaba elegir raza. Dos partes de la misma pantalla
    // contradiciéndose, y la que miente es la que la gente cree.
    //
    // Y no es solo la especie: pasa en sexo, estado reproductivo y
    // cualquier otro campo opcional. Por eso el arreglo va **acá** y no
    // en cada formulario: el `<Select>` que alguien escriba mañana lo
    // hereda sin saberlo.
    //
    // La opción va `disabled` para que no se pueda volver a «ninguna»
    // por accidente después de haber elegido, pero **no** se oculta: si
    // se ocultara, no se podría mostrar como seleccionada, que es todo
    // el punto.
    const hayOpcionVacia = options.some((o) => o.value === "");
    const valor = rest.value ?? rest.defaultValue;
    const estaVacio = valor === "" || valor === null || valor === undefined;
    const necesitaPlaceholder = !hayOpcionVacia && (estaVacio || !!placeholder);

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={selectId} className="text-sm font-semibold text-text-primary">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={[
            "rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm text-text-primary",
            "focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30",
            error ? "border-error" : "",
            className,
          ].join(" ")}
          {...rest}
        >
          {necesitaPlaceholder && (
            <option value="" disabled>
              {placeholder ?? "Elija una opción"}
            </option>
          )}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && <span className="text-xs text-error">{error}</span>}
      </div>
    );
  }
);
Select.displayName = "Select";
