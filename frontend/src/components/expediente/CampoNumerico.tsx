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
  /** De cuántos puntos es la escala, cuando el campo se mide en una. */
  escala?: number;
}

/** Lo que se puede teclear: dígitos y, si admite decimales, un separador. */
function permitido(texto: string, decimales: number, escala?: number): boolean {
  if (texto === "") return true;
  // CON ESCALA SE PUEDE TECLEAR LA BARRA: «3/5» es lo que la médica
  // escribe, y hasta el 17/12 esa tecla hacía rebotar el guardado
  // entero. Se acepta la pulsación y el valor se interpreta abajo.
  if (escala !== undefined) {
    return /^\d*[.,]?\d*(\/\d*)?$/.test(texto);
  }
  const patron = decimales > 0 ? /^\d*[.,]?\d*$/ : /^\d*$/;
  return patron.test(texto);
}

/**
 * Lee el texto de un campo con escala. MISMO CRITERIO QUE EL SERVIDOR
 * (`leerCondicionCorporal` en `backend/src/expediente/atencion.ts`): si
 * acá y allá se interpretara distinto, la pantalla diría que está bien
 * y el guardado lo rechazaría --que es el defecto que estamos cerrando--.
 *
 * Devuelve el denominador escrito, si lo hubo, para poder decir «esta
 * clínica mide en 5» en vez de un «fuera de rango» que no explica nada.
 */
export function leerConEscala(texto: string): {
  valor: number | null;
  escalaEscrita: number | null;
} {
  const limpio = texto.trim().replace(",", ".");
  const conEscala = limpio.match(/^([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+)$/);
  if (conEscala) {
    const n = Number(conEscala[1]);
    const d = Number(conEscala[2]);
    return {
      valor: Number.isFinite(n) ? n : null,
      escalaEscrita: Number.isFinite(d) ? d : null,
    };
  }
  const n = Number(limpio);
  return { valor: limpio === "" || !Number.isFinite(n) ? null : n, escalaEscrita: null };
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

  /**
   * QUÉ TIENE DE MALO LO ESCRITO, en una frase o nada.
   *
   * Una sola función para la pantalla y para decidir si se manda: antes
   * eran dos expresiones separadas (`fueraDeRango` y la condición del
   * `onCambio`) y había que acordarse de tocar las dos.
   */
  const queLeFalta = (crudo: string): string | null => {
    if (!regla) return null;
    const { valor: n, escalaEscrita } =
      regla.escala !== undefined
        ? leerConEscala(crudo)
        : { valor: aNumero(crudo), escalaEscrita: null };
    if (n === null) {
      // Vacío es «no se midió»; un texto a medio escribir («3/») tampoco
      // es un error todavía.
      return null;
    }
    // «3/9» EN UNA CLÍNICA QUE MIDE EN 5 NO SE CONVIERTE: pasar un 3 de 9
    // a escala de 5 con una regla de tres sería inventar una medición que
    // nadie hizo. Mismo criterio que el servidor.
    if (escalaEscrita !== null && escalaEscrita !== regla.escala) {
      return (
        `${regla.comoSeLlama}: esta clínica mide en escala de ${regla.escala} y «${crudo}» ` +
        `viene en escala de ${escalaEscrita}. Escriba el valor en la escala de la clínica, ` +
        `o cámbiela en Configuración.`
      );
    }
    // MEDIOS PUNTOS SÍ, CUARTOS NO: 3,5 vale; 3,7 no es un punto de la
    // escala y guardarlo daría una precisión que la medición no tiene.
    if (regla.escala !== undefined && Math.round(n * 2) / 2 !== n) {
      return `${regla.comoSeLlama} se mide de medio punto en medio punto: 3 o 3,5.`;
    }
    if (n < regla.minimo || n > regla.maximo) {
      return `${regla.comoSeLlama} va de ${regla.minimo} a ${regla.maximo}. Mientras diga «${crudo}» no se guarda.`;
    }
    return null;
  };

  const problema = queLeFalta(texto);

  const alEscribir = (crudo: string) => {
    const decimales = regla?.decimales ?? 2;
    // LO QUE NO ES NÚMERO NO ENTRA: se ignora la tecla en vez de
    // aceptarla y rechazarla después.
    if (!permitido(crudo, decimales, regla?.escala)) return;
    escribiendo.current = true;
    setTexto(crudo);
    const lectura =
      regla?.escala !== undefined
        ? leerConEscala(crudo)
        : { valor: aNumero(crudo), escalaEscrita: null };
    if (lectura.valor === null) {
      // Vacío es «no se midió», y eso sí se guarda.
      if (crudo.trim() === "") onCambio(null);
      return;
    }
    if (queLeFalta(crudo) !== null) return;
    // SE MANDA EL NÚMERO SOLO, nunca «3/5»: la escala la pone el
    // servidor desde la política, y así no viaja dos veces.
    onCambio(String(lectura.valor));
  };

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-text-muted">{etiqueta}</label>
      <div className="relative">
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
          aria-invalid={problema !== null}
          className={`min-h-11 w-full rounded-lg border bg-surface px-3 text-sm disabled:opacity-60 ${
            regla?.escala !== undefined ? "pr-10" : ""
          } ${
            problema !== null ? "border-error ring-1 ring-error" : "border-black/10"
          }`}
        />
        {/* LA ESCALA, A LA VISTA Y SIEMPRE. El campo decía «Condición
            corporal» a secas y nadie podía saber si era sobre 5 o sobre 9:
            por eso se escribía «3/5», para dejarlo dicho. */}
        {regla?.escala !== undefined && (
          <span
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted"
            aria-hidden
          >
            / {regla.escala}
          </span>
        )}
      </div>
      {problema !== null && (
        <p className="mt-1 text-xs font-medium text-error">{problema}</p>
      )}
    </div>
  );
}
