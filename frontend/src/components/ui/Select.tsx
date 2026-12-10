import React, { useId, useRef, useState } from "react";
import { Coincidencia, filtrarOpciones } from "./SelectorBuscable";
import { ListaFlotante } from "./ListaFlotante";

// ---------------------------------------------------------------------
// NINGÚN SELECTOR LARGO SIN BUSCADOR — y la regla vive ACÁ
// ---------------------------------------------------------------------
//
// La regla es del 9 de diciembre: toda lista que venga de los datos de
// la clínica, o que pase de diez opciones, se busca escribiendo.
//
// ---------------------------------------------------------------------
// POR QUÉ EN EL COMPONENTE Y NO PANTALLA POR PANTALLA
// ---------------------------------------------------------------------
//
// Medido el 9 de diciembre: hay **63 selectores alimentados por una
// lista del servidor**, repartidos en unas 45 pantallas. Convertirlos a
// mano significa 63 decisiones —«¿esta lista es larga?»— y 63
// oportunidades de que la número 64 nazca sin buscador. Es la forma en
// que el defecto volvió tres veces: en la atención, en el laboratorio y
// en los seis formularios de inventario.
//
// Con la regla acá, los 63 la heredan **sin tocar ni un llamador** y el
// que se escriba mañana también. Lo único que puede saltársela es un
// `<select>` crudo escrito a mano, y eso lo cierra
// `verificar_selector_con_buscador.mjs`.
//
// ---------------------------------------------------------------------
// EL UMBRAL, Y POR QUÉ NO ES CERO
// ---------------------------------------------------------------------
//
// Con cuatro bodegas o tres médicos, un desplegable nativo es MEJOR que
// un buscador: se abre, se ve todo, se elige. Obligar a escribir para
// elegir entre tres cosas es trabajo de más.
//
// Diez es el número que puso Miguel, y coincide con lo que se ve: una
// lista de diez entra en pantalla de una sola vez.
//
// ---------------------------------------------------------------------
// EL `onChange` SINTÉTICO
// ---------------------------------------------------------------------
//
// El buscador no es un `<select>`, así que no hay un evento del DOM que
// pasar. Se arma uno con la forma que los llamadores leen.
//
// Y se puede afirmar que es suficiente porque está medido: de las **233**
// lecturas del evento en los llamadores de `<Select>`, **233 leen
// `e.target.value`** y ninguna lee otra cosa. El `name` va igual, que es
// lo único que podría hacer falta.
// ---------------------------------------------------------------------

/** Pasando de acá, el selector se busca escribiendo. */
export const OPCIONES_PARA_BUSCADOR = 10;

export interface SelectOption {
  value: string;
  label: string;
  /**
   * La segunda línea del buscador: precio, existencia, código, lo que
   * distinga una opción de otra parecida.
   *
   * Los tres campos de abajo son OPCIONALES y no cambian nada en el
   * desplegable corto: están para que una pantalla pueda enriquecer su
   * lista sin cambiar de componente ni de llamada.
   */
  detalle?: string | null;
  /** Lo que también la encuentra: código interno, CABYS, cédula. */
  claves?: Array<string | null | undefined>;
  /** Cuántas veces se usó. Ordena la lista antes de escribir nada. */
  usos?: number;
  /** Un aviso corto a la derecha: «sin existencia», «vencido». */
  nota?: string | null;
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
  /**
   * Fuerza el desplegable corto aunque la lista sea larga.
   *
   * Existe para las listas largas pero ORDENADAS por naturaleza, donde
   * buscar escribiendo es peor: los doce meses, los años de vencimiento
   * de una tarjeta, las veinticuatro horas del día. Nadie escribe
   * «marzo» en un selector de meses.
   *
   * No es un escape para no poner el buscador: si se usa, hay que poder
   * decir por qué la lista es ordenada, y el verificador exige esa
   * razón escrita arriba de la llamada (`SIN-BUSCADOR-PORQUE:`).
   */
  sinBuscador?: boolean;
  /**
   * Qué hacer con «+ Crear nuevo», cuando la pantalla permite dar de
   * alta ahí mismo. Sin esto el buscador no lo ofrece, que es lo
   * correcto donde no se puede crear nada.
   */
  onCrearNuevo?: () => void;
  etiquetaCrearNuevo?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      options,
      error,
      className = "",
      id,
      placeholder,
      sinBuscador = false,
      onCrearNuevo,
      etiquetaCrearNuevo,
      ...rest
    },
    ref
  ) => {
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

    // -----------------------------------------------------------------
    // ¿DESPLEGABLE O BUSCADOR?
    // -----------------------------------------------------------------
    //
    // Las opciones de valor vacío —«Todos», «Sin asignar», «Elija…»— no
    // cuentan para el umbral: son la forma de no elegir, no cosas entre
    // las que haya que buscar.
    const elegibles = options.filter((o) => o.value !== "");
    const conBuscador =
      !sinBuscador && !rest.disabled && elegibles.length > OPCIONES_PARA_BUSCADOR;

    if (conBuscador) {
      return (
        <SelectConBuscador
          label={label}
          selectId={selectId}
          options={options}
          elegibles={elegibles}
          error={error}
          placeholder={placeholder}
          onCrearNuevo={onCrearNuevo}
          etiquetaCrearNuevo={etiquetaCrearNuevo}
          rest={rest}
        />
      );
    }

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

/**
 * La misma caja, con buscador: un **combo**.
 *
 * ---------------------------------------------------------------------
 * LA LISTA FLOTA; NO VIVE ABIERTA NI CUELGA DEL CAMPO
 * ---------------------------------------------------------------------
 *
 * Dos versiones anteriores y lo que cada una enseñó, porque las dos se
 * vieron en el navegador:
 *
 * **1. La lista siempre abierta debajo del campo.** En Inventario →
 * Compras el formulario de la orden sugerida aparecía con los **41
 * proveedores abiertos** bajo «Proveedor», y el campo de bodega y el
 * botón «Calcular» empujados fuera de la vista. Un formulario con tres
 * selectores así es una pared de listas.
 *
 * **2. La lista `absolute` colgando del campo.** Funciona en un
 * formulario y **se recorta en una celda de tabla**: los renglones de
 * «Emitir comprobante» viven dentro de un `overflow-x-auto`, y un
 * contenedor con `overflow` recorta lo que sobresale sin importar el
 * `z-index`. Es el mismo defecto que ya se había corregido para la
 * búsqueda de CABYS de esa misma tabla —y la corrección de entonces es
 * `ListaFlotante`, que dibuja en un portal al `body` con posición
 * calculada—. Volver a resolverlo acá habría sido la segunda copia de
 * un problema ya resuelto.
 *
 * Así que esto es un **combo**: el campo es un `<input>` que muestra lo
 * elegido, y al escribir en él la lista aparece flotando con
 * `ListaFlotante`. De ahí salen gratis el posicionamiento, abrir hacia
 * arriba cerca del borde inferior, las flechas, Enter, Escape y el
 * cierre al hacer clic afuera.
 *
 * ---------------------------------------------------------------------
 * «NO ELEGIR» ES LA PRIMERA FILA DE LA LISTA
 * ---------------------------------------------------------------------
 *
 * La opción de valor vacío que pone la pantalla —«Todos», «Sin
 * asignar», «Elija un proveedor»— va **dentro de la lista, arriba**: es
 * donde estaba en el desplegable nativo y es donde la gente la busca.
 *
 * Antes la puse como un botón suelto debajo del campo, y era un no-op
 * en los dos estados posibles: mientras nada está elegido el valor ya
 * es vacío, así que el botón no hacía nada. En el navegador se leía
 * como un botón llamado **«Elija un proveedor»** que no respondía.
 */
function SelectConBuscador({
  label,
  selectId,
  options,
  elegibles,
  error,
  placeholder,
  onCrearNuevo,
  etiquetaCrearNuevo,
  rest,
}: {
  label?: string;
  selectId: string;
  options: SelectOption[];
  elegibles: SelectOption[];
  error?: string;
  placeholder?: string;
  onCrearNuevo?: () => void;
  etiquetaCrearNuevo?: string;
  rest: React.SelectHTMLAttributes<HTMLSelectElement>;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  const valor = String(rest.value ?? rest.defaultValue ?? "");
  const elegido = options.find((o) => o.value === valor && o.value !== "");
  /** La opción de valor vacío que la pantalla haya puesto, si la puso. */
  const laDeNoElegir = options.find((o) => o.value === "");

  /**
   * EL EVENTO SINTÉTICO. Ver el encabezado del archivo: los 233
   * llamadores leen `e.target.value`, y el `name` va igual por si
   * alguno lo necesitara.
   */
  const avisar = (value: string): void => {
    setTexto("");
    setAbierto(false);
    rest.onChange?.({
      target: { value, name: rest.name ?? "" },
      currentTarget: { value, name: rest.name ?? "" },
    } as unknown as React.ChangeEvent<HTMLSelectElement>);
  };

  // LA MISMA BÚSQUEDA QUE EL OTRO SELECTOR, no una parecida: una sola
  // `filtrarOpciones` para los dos. Ver su comentario.
  const visibles = filtrarOpciones(
    [
      // «No elegir» primero. `usos` al tope para que el orden por uso
      // —el que manda cuando no se escribió nada— no la mande al final.
      ...(laDeNoElegir
        ? [
            {
              id: "",
              nombre: laDeNoElegir.label,
              detalle: null,
              usos: Number.MAX_SAFE_INTEGER,
            },
          ]
        : []),
      ...elegibles.map((o) => ({
        id: o.value,
        nombre: o.label,
        detalle: o.detalle ?? null,
        claves: o.claves,
        usos: o.usos,
        nota: o.nota ?? null,
      })),
    ],
    texto
  );

  const enBlanco = placeholder ?? laDeNoElegir?.label ?? "Elija una opción";

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={selectId} className="text-sm font-semibold text-text-primary">
          {label}
        </label>
      )}

      <div className="relative">
        {/* EL CAMPO, DIBUJADO COMO EL `<select>` NATIVO. Mismas clases
            que la rama de arriba, para que un formulario con los dos
            tipos de selector no se vea cosido a mano. */}
        <input
          ref={campo}
          id={selectId}
          type="text"
          role="combobox"
          aria-expanded={abierto}
          autoComplete="off"
          // MIENTRAS ESTÁ CERRADO MUESTRA LO ELEGIDO; al escribir
          // muestra lo escrito. Si mostrara siempre lo elegido no se
          // podría buscar, y si mostrara siempre lo escrito el campo
          // quedaría en blanco con algo ya elegido.
          value={abierto ? texto : (elegido?.label ?? "")}
          placeholder={elegido ? elegido.label : enBlanco}
          onFocus={() => {
            setTexto("");
            setAbierto(true);
          }}
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierto(true);
          }}
          onClick={() => setAbierto(true)}
          className={[
            "w-full rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm",
            "text-text-primary placeholder:text-text-muted",
            "focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30",
            error ? "border-error" : "",
          ].join(" ")}
        />

        {abierto && (
          <ListaFlotante
            ancla={campo.current}
            items={visibles}
            claveDe={(o) => o.id || "__ninguna"}
            // DICE QUÉ SE BUSCÓ. «Ninguna opción coincide» no deja ver
            // si lo que falla es la lista o lo que se escribió; con el
            // texto adentro, quien mira sabe qué corregir.
            vacio={
              texto.trim() ? `Sin resultados para «${texto.trim()}»` : "No hay opciones para elegir."
            }
            // «+ CREAR» DONDE APLIQUE, y aplica justo acá: no encontrar
            // nada es el momento en que hace falta dar de alta.
            vacioPie={
              onCrearNuevo ? (
                <button
                  type="button"
                  className="font-semibold text-accent hover:underline"
                  // `onMouseDown`: el fondo de `ListaFlotante` cierra en
                  // `mousedown`, así que con `onClick` el botón ya no
                  // existiría cuando el clic llega.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setAbierto(false);
                    onCrearNuevo();
                  }}
                >
                  {etiquetaCrearNuevo ?? "+ Crear nuevo"}
                </button>
              ) : undefined
            }
            onElegir={(o) => avisar(o.id)}
            onCerrar={() => setAbierto(false)}
            render={(o) => (
              <>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">
                    <Coincidencia texto={o.nombre} busqueda={texto} />
                  </span>
                  {o.nota && <span className="shrink-0 text-xs text-warning">{o.nota}</span>}
                </span>
                {o.detalle && <span className="block truncate text-text-muted">{o.detalle}</span>}
              </>
            )}
          />
        )}
      </div>

      {onCrearNuevo && (
        <button
          type="button"
          className="self-start text-xs font-semibold text-accent hover:underline"
          onClick={onCrearNuevo}
        >
          {etiquetaCrearNuevo ?? "+ Crear nuevo"}
        </button>
      )}

      {error && <span className="text-xs text-error">{error}</span>}
    </div>
  );
}
