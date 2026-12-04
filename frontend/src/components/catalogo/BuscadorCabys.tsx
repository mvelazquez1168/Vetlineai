import { useEffect, useId, useRef, useState } from "react";
import { ListaFlotante } from "../ui";
import { BusquedaCabys, clinicaApi, FilaCabys } from "../../lib/clinicaApi";

// ---------------------------------------------------------------------
// EL BUSCADOR DE CABYS — punto 9 de la cola del 2026-12-03
//
// ---------------------------------------------------------------------
// EL PROBLEMA
// ---------------------------------------------------------------------
//
// El campo «Código CABYS» era un texto libre de 13 dígitos. **Nadie se
// sabe un código CABYS de memoria**: son 20 506 y los publica el Banco
// Central en una planilla. Sin búsqueda, la clínica no los completa
// —Medicavet tiene 197 servicios sin código— o los copia mal, y un
// código mal copiado hace que Hacienda rechace el comprobante o, peor,
// lo acepte con la clasificación equivocada.
//
// ---------------------------------------------------------------------
// UN SOLO CAMPO, DOS FORMAS DE USARLO
// ---------------------------------------------------------------------
//
// La emisión manual tenía DOS campos: el código y, debajo, otro que
// decía «buscar en CABYS…». Acá es uno: se escribe lo que se tenga.
//
//   · **palabras** («radiografia dental») → la lista de coincidencias;
//   · **un código o su comienzo** («8351») → los códigos que empiezan
//     así;
//   · **un código entero pegado** (13 dígitos) → se comprueba contra el
//     catálogo y, si no está, **se avisa sin bloquear**: la planilla del
//     BCCR se publica una vez al año y un código nuevo puede ser
//     legítimo. Quien guarda decide.
//
// Al elegir uno se llena el código y **se sugiere la tarifa de
// impuesto** con la del catálogo, que la persona puede cambiar. La
// sugerencia se avisa («tarifa sugerida: 04») en vez de cambiarla en
// silencio: la tarifa afecta el precio final, y un campo que se mueve
// solo sin decirlo es un campo en el que no se confía.
//
// ---------------------------------------------------------------------
// CUANDO NO HAY NADA, SE DICE QUÉ HACER
// ---------------------------------------------------------------------
//
// Es el caso MÁS frecuente con el vocabulario de una clínica:
// «castración» y «desparasitación» no existen en ninguna de las 20 506
// descripciones del BCCR (medido). Lo que existe es «Servicios
// veterinarios para animales domésticos». Así que cuando la búsqueda
// vuelve vacía, los tres códigos de servicios veterinarios aparecen
// como atajo —y vienen del catálogo, no de una lista escrita acá—.
// ---------------------------------------------------------------------

export function BuscadorCabys({
  codigo,
  onElegir,
  etiqueta = "Código CABYS",
  /** `celda` es el formato apretado para una fila de tabla. */
  forma = "campo",
  deshabilitado,
}: {
  codigo: string;
  /** El código elegido y, si el catálogo la trae, su tarifa sugerida. */
  onElegir: (codigo: string, tarifaSugerida: string | null) => void;
  etiqueta?: string;
  forma?: "campo" | "celda";
  deshabilitado?: boolean;
}) {
  const [texto, setTexto] = useState(codigo);
  const [abierto, setAbierto] = useState(false);
  const [ancla, setAncla] = useState<HTMLElement | null>(null);
  const [busqueda, setBusqueda] = useState<BusquedaCabys | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [elegido, setElegido] = useState<FilaCabys | null>(null);
  const [tarifaSugerida, setTarifaSugerida] = useState<string | null>(null);
  const ultima = useRef("");
  // Un id propio por instancia: la cola de Calidad de datos dibuja uno
  // por servicio, y dos campos con el mismo id rompen la etiqueta.
  const id = useId();

  // El valor de afuera manda: si la pantalla carga otro servicio, el
  // campo tiene que mostrar SU código y no el que quedó escrito.
  useEffect(() => {
    setTexto(codigo);
    setElegido(null);
    setTarifaSugerida(null);
  }, [codigo]);

  // LA BÚSQUEDA, CON ESPERA. 350 ms: escribir «radiografia» son once
  // teclas, y sin esto son once consultas sobre 20 506 filas.
  useEffect(() => {
    const q = texto.trim();
    if (q === codigo.trim() && q.length === 13) {
      // El código ya guardado no se vuelve a buscar al abrir la ficha.
      return;
    }
    if (q.length < 3) {
      setBusqueda(null);
      return;
    }
    ultima.current = q;
    setBuscando(true);
    const t = setTimeout(() => {
      clinicaApi
        .buscarCabys(q)
        .then((r) => {
          // Si mientras volvía se escribió otra cosa, esto ya no sirve.
          if (ultima.current !== q) return;
          setBusqueda(r);
        })
        .catch(() => setBusqueda(null))
        .finally(() => setBuscando(false));
    }, 350);
    return () => clearTimeout(t);
  }, [texto, codigo]);

  const resultados = busqueda?.resultados ?? [];
  const sugeridos = busqueda?.sugeridosVeterinaria ?? [];
  const vacio = busqueda?.catalogoVacio === true;

  const elegir = (f: FilaCabys) => {
    setTexto(f.codigo);
    setElegido(f);
    setTarifaSugerida(f.codigoTarifaIvaSugerido);
    setAbierto(false);
    setBusqueda(null);
    onElegir(f.codigo, f.codigoTarifaIvaSugerido);
  };

  const claseCampo =
    forma === "celda"
      ? "w-full rounded-lg border border-black/10 bg-surface px-2 py-1.5 text-sm"
      : "mt-1 min-h-11 w-full rounded-lg border border-black/10 bg-surface px-3 text-sm";

  return (
    <div>
      {forma === "campo" && (
        <label className="block text-sm font-medium text-text-primary" htmlFor={id}>
          {etiqueta}
        </label>
      )}
      <div className="relative">
        <input
          id={forma === "campo" ? id : undefined}
          className={claseCampo}
          value={texto}
          disabled={deshabilitado}
          // SIN `maxLength={13}`: el campo ya no es solo el código, es
          // también la búsqueda. Con el tope de 13 no se podía escribir
          // «radiografia dental», que es justamente para lo que existe.
          placeholder="8351000000000 o «radiografía dental»"
          onFocus={(e) => {
            setAncla(e.currentTarget);
            setAbierto(true);
          }}
          onChange={(e) => {
            setAncla(e.currentTarget);
            setAbierto(true);
            setTexto(e.target.value);
            setElegido(null);
            // UN CÓDIGO COMPLETO SE GUARDA MIENTRAS SE ESCRIBE, sin
            // esperar a que se elija de la lista: quien pega un código
            // ya eligió. La tarifa no se toca acá —la del catálogo
            // llega con el resultado de la búsqueda—.
            const t = e.target.value.trim();
            if (/^\d{13}$/.test(t)) onElegir(t, null);
            else if (t === "") onElegir("", null);
          }}
        />
        {abierto && texto.trim().length >= 3 && !vacio && (
          <ListaFlotante
            ancla={ancla}
            items={resultados.length > 0 ? resultados : sugeridos}
            claveDe={(f: FilaCabys) => f.codigo}
            vacio={
              buscando
                ? "Buscando…"
                : "Ningún código coincide. El catálogo del Banco Central no usa palabras como «castración» o «desparasitación»."
            }
            onCerrar={() => setAbierto(false)}
            onElegir={elegir}
            render={(f: FilaCabys) => (
              <>
                <span className="font-mono">{f.codigo}</span> — {f.descripcion}
                {resultados.length === 0 && (
                  <span className="ml-1 text-xs text-text-muted">(sugerido)</span>
                )}
              </>
            )}
          />
        )}
      </div>

      {/* LO QUE PASÓ CON LO ESCRITO, en una línea. Los tres estados que
          importan: lo elegido, el código que no está en el catálogo, y
          el catálogo sin cargar. */}
      {vacio ? (
        <p className="mt-1 text-xs text-warning">{busqueda?.aviso}</p>
      ) : elegido ? (
        <p className="mt-1 text-xs text-text-muted">
          {elegido.descripcion}
          {tarifaSugerida && (
            <>
              {" · "}
              <strong>tarifa sugerida: {tarifaSugerida}</strong>
            </>
          )}
        </p>
      ) : busqueda?.codigoInexistente ? (
        <p className="mt-1 text-xs text-warning">
          Ese código no está en el catálogo CABYS. Se puede guardar igual —la planilla del Banco
          Central se publica una vez al año—, pero conviene buscarlo por su descripción.
        </p>
      ) : (
        forma === "campo" && (
          <p className="mt-1 text-xs text-text-muted">
            Escriba el código o palabras de lo que es. Los servicios de una clínica suelen ir en
            «Servicios veterinarios para animales domésticos».
          </p>
        )
      )}
    </div>
  );
}
