import { useState } from "react";
import { FichaPropietarioModal, PestanaDeLaFicha } from "../caso/FichaPropietarioModal";

// ---------------------------------------------------------------------
// EL NOMBRE DE UN CLIENTE, QUE ABRE SU FICHA — revisión de la tarde del
// 2026-11-30, §2.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTO CIERRA, Y ERA SIETE VECES EL MISMO
// ---------------------------------------------------------------------
//
// El §2 pide que el nombre del cliente en la bandeja del día, en las
// oportunidades y en los segmentos abra su ficha directamente en «Visión
// 360 (CRM)». Al ir a hacerlo apareció algo peor: esos nombres ya eran
// enlaces, y apuntaban a `/propietarios/:id` — UNA RUTA QUE NO EXISTE.
// El fichero de clientes vive en `/admin/propietarios` y la ficha es un
// modal, no una página.
//
// Eran SIETE enlaces muertos, en cuatro pantallas distintas: la bandeja
// del día, los clientes en riesgo, las oportunidades, las filas de un
// segmento, las inscripciones de fidelización, la retención y los
// clientes de un cruce de afinidad. Clickear el nombre de un cliente no
// hacía nada en ninguna de las siete.
//
// Que fueran siete copias del mismo enlace es la razón de que este
// componente exista: con el enlace escrito a mano en cada pantalla, el
// próximo lugar que muestre un cliente va a escribir el octavo.
//
// ---------------------------------------------------------------------
// POR QUÉ UN MODAL Y NO UNA PÁGINA
// ---------------------------------------------------------------------
//
// Porque quien trabaja la bandeja del día está recorriendo una lista:
// abre un cliente, lo mira, lo cierra y sigue con el siguiente. Una
// página lo saca de la lista y lo obliga a volver con el botón de atrás,
// perdiendo el lugar. El modal lo deja donde estaba.
//
// Lo que se pierde es el enlace profundo —no se puede pegar la URL de la
// ficha de un cliente—, y queda anotado: el día que haga falta, la
// página se agrega SIN sacar este modal, porque son dos gestos
// distintos.
// ---------------------------------------------------------------------

export interface NombreDeClienteProps {
  propietarioId: string;
  nombre: string;
  /** Con qué pestaña abre. Desde el CRM, «Visión 360». */
  pestana?: PestanaDeLaFicha;
  /** Para refrescar la lista si la ficha cambió algo. */
  onGuardado?: () => void;
  className?: string;
}

export function NombreDeCliente({
  propietarioId,
  nombre,
  pestana = "crm",
  onGuardado,
  className = "",
}: NombreDeClienteProps) {
  const [abierta, setAbierta] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierta(true)}
        className={["text-left font-medium text-primary hover:underline", className].join(" ")}
      >
        {nombre}
      </button>
      {abierta && (
        <FichaPropietarioModal
          propietarioId={propietarioId}
          pestanaInicial={pestana}
          onClose={() => setAbierta(false)}
          onGuardado={() => onGuardado?.()}
        />
      )}
    </>
  );
}
