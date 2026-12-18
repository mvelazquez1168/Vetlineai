import { useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------
// UN CAMPO QUE SOLO ACEPTA NÚMEROS — incidente de Paris, 17/12
// ---------------------------------------------------------------------
//
// LO QUE PASÓ, con los registros: el 16/12 alguien escribió «3/5» en
// Condición corporal y, más tarde, «120 lpm» en FC. Los dos campos son
// numéricos en la base, así que el UPDATE rebotaba… y como el
// autoguardado manda todos los campos pendientes JUNTOS, se llevaba
// puesta la evaluación que la médica había escrito en el mismo lote. En
// la pantalla se veía; en el expediente no estaba.
//
// Entre las 15:35 y las 17:37 hubo **61 PATCH fallidos y 12 buenos**, y
// tres intentos de cierre rechazados. Nada de eso se veía: el campo se
// quedaba con su texto, sin un borde rojo, sin un mensaje.
//
// ---------------------------------------------------------------------
// LAS TRES COSAS QUE HACE ESTE CAMPO
// ---------------------------------------------------------------------
//
//   1. NO DEJA ESCRIBIR LO QUE NO ES NÚMERO. Letras y símbolos no
//      entran: «120 lpm» no se puede teclear. La unidad ya está en la
//      etiqueta.
//   2. LA COMA ES PUNTO. «38,5» es 38,5 en Costa Rica y en el teclado
//      numérico de un teléfono; convertirlo es nuestro trabajo, no del
//      médico.
//   3. EL RANGO SE AVISA AL ESCRIBIR, no al guardar. Un «380» en
//      temperatura se marca en el momento, con el rango en la frase.
//
// Y LO QUE NO HACE: borrar lo que la persona escribió. Si el valor está
// fuera de rango se queda a la vista, en rojo, y no se manda al
// servidor. Vaciar el campo «para arreglarlo» sería perderle el dato
// delante de los ojos.
// ---------------------------------------------------------------------

export interface ReglaNumerica {
  minimo: number;
  maximo: number;
  comoSeLlama: string;
  decimales: number;
}

/** Lo que se puede teclear: dígitos y, si admite decimales, un separador. */
function permitido(texto: string, decimales: number): boolean {
  if (texto === "") return true;
  const patron = decimales > 0 ? /^\d*[.,]?\d*$/ : /^\d*$/;
  return patron.test(texto);
}

/** «38,5» → 38.5. Vacío → null, que es «no se midió». */
export function aNumero(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

export function CampoNumerico({
  etiqueta,
  valor,
  regla,
  deshabilitado,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  regla: ReglaNumerica | undefined;
  deshabilitado?: boolean;
  /**
   * Se llama SOLO con un valor que el servidor va a aceptar, o con
   * `null` para borrarlo. Mientras el valor está fuera de rango no se
   * manda nada: es lo que corta el bucle de reintentos.
   */
  onCambio: (valor: string | null) => void;
}) {
  const [texto, setTexto] = useState(valor ?? "");
  // EL VALOR DEL SERVIDOR GANA cuando cambia por otra vía --el dictado,
  // otra pestaña-- pero NO mientras la persona está escribiendo acá.
  const escribiendo = useRef(false);
  useEffect(() => {
    if (!escribiendo.current) setTexto(valor ?? "");
  }, [valor]);

  const n = aNumero(texto);
  const fueraDeRango =
    regla !== undefined && n !== null && (n < regla.minimo || n > regla.maximo);

  const alEscribir = (crudo: string) => {
    const decimales = regla?.decimales ?? 2;
    // LO QUE NO ES NÚMERO NO ENTRA: se ignora la tecla en vez de
    // aceptarla y rechazarla después.
    if (!permitido(crudo, decimales)) return;
    escribiendo.current = true;
    setTexto(crudo);
    const valorNuevo = aNumero(crudo);
    if (valorNuevo === null) {
      // Vacío es «no se midió», y eso sí se guarda.
      if (crudo.trim() === "") onCambio(null);
      return;
    }
    if (regla && (valorNuevo < regla.minimo || valorNuevo > regla.maximo)) return;
    onCambio(String(valorNuevo));
  };

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-text-muted">{etiqueta}</label>
      <input
        value={texto}
        disabled={deshabilitado}
        // `decimal` levanta el teclado numérico CON la coma en el
        // teléfono; `numeric` no la trae.
        inputMode={(regla?.decimales ?? 2) > 0 ? "decimal" : "numeric"}
        onChange={(e) => alEscribir(e.target.value)}
        onBlur={() => {
          escribiendo.current = false;
          // AL SALIR, lo que quedó fuera de rango se muestra tal cual.
          // No se corrige solo: inventar un valor clínico sería peor.
        }}
        aria-invalid={fueraDeRango}
        className={`min-h-11 w-full rounded-lg border bg-surface px-3 text-sm disabled:opacity-60 ${
          fueraDeRango ? "border-error ring-1 ring-error" : "border-black/10"
        }`}
      />
      {fueraDeRango && regla && (
        <p className="mt-1 text-xs font-medium text-error">
          {regla.comoSeLlama} va de {regla.minimo} a {regla.maximo}. Mientras diga «{texto}» no se
          guarda.
        </p>
      )}
    </div>
  );
}
