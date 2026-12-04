import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { TerminosVigentes, apiCliente, olvidarToken } from "../apiCliente";
import { olvidarFotos } from "../fotoAutenticada";
import { IconoFlecha, Pantalla, fechaCorta } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// CUENTA — lo MÍNIMO que es verdad en la fase 1.
//
// La pantalla 14 del recorrido («Mi cuenta», con los datos, los
// recordatorios y el invitar amigos) es de la fase 3. Esta no es esa
// pantalla: es el lugar donde está «cerrar sesión», que el punto 2 pide
// explícitamente («La sesión dura 30 días en el teléfono, con cierre de
// sesión en Cuenta»).
//
// Lleva cuatro cosas, y las cuatro son ciertas hoy: el nombre del
// cliente, la clínica, los términos que aceptó y el botón de salir. Lo
// demás del diseño llega con su fase, y poner los controles apagados
// ahora sería contenido de relleno.
//
// CÓMO SE INSTALA LA APP, acá: es el lugar natural —no hay otro en la
// fase 1— y en iPhone hace falta decirlo, porque Safari no ofrece
// instalar nada: hay que tocar «Compartir» y «Agregar a inicio». Un
// cliente que no lo sabe usa la app desde el navegador para siempre.
// ---------------------------------------------------------------------

/** `true` cuando la app ya está instalada y corriendo a pantalla completa. */
function yaEstaInstalada(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS no soporta `display-mode: standalone` en Safari viejo y usa
    // esta propiedad no estándar.
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function esIphone(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function Cuenta({ nombre }: { nombre: string }) {
  const marca = useMarca();
  const navegar = useNavigate();
  const [terminos, setTerminos] = useState<TerminosVigentes | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const instalada = yaEstaInstalada();

  useEffect(() => {
    let vivo = true;
    apiCliente
      .terminos(marca.slug)
      .then((e) => {
        if (vivo) setTerminos(e.terminos);
      })
      .catch(() => {
        /* sin conexión: la sección de términos no se dibuja */
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  async function salir() {
    setSaliendo(true);
    try {
      // Se avisa al servidor para que CIERRE la fila de la sesión: el
      // token es opaco y vive 30 días, así que borrarlo solo del
      // teléfono dejaría una sesión válida en la base. Si la llamada
      // falla —sin conexión— se borra igual del teléfono: lo que el
      // cliente pidió es dejar de estar adentro acá.
      await apiCliente.salir(marca.slug).catch(() => undefined);
    } finally {
      olvidarToken(marca.slug);
      olvidarFotos();
      navegar(`/c/${marca.slug}`, { replace: true });
    }
  }

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-4 px-6 pb-6">
        <h1 className="m-0 text-[26px] font-bold leading-tight">Mi cuenta</h1>

        <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] text-text-muted">Usted es</span>
            <span className="text-[16px] font-bold">{nombre}</span>
          </div>
          <div className="h-px" style={{ background: "rgb(var(--color-separador))" }} />
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] text-text-muted">Su clínica</span>
            <span className="text-[16px] font-bold">{marca.nombre}</span>
            {marca.telefono && (
              <a
                href={`tel:${marca.telefono}`}
                className="mt-1 min-h-11 text-[14px] font-semibold text-primary no-underline"
              >
                Llamar al {marca.telefono}
              </a>
            )}
          </div>
        </div>

        {terminos && (
          <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
            <h2 className="m-0 text-[16px] font-bold">Términos y privacidad</h2>
            <span className="text-[13px] text-text-muted">
              Aceptó la versión {terminos.version}, vigente desde el{" "}
              {fechaCorta(terminos.vigenteDesde)}.
            </span>
            <button
              type="button"
              onClick={() => navegar(`/c/${marca.slug}/terminos`)}
              className="mt-1 flex min-h-11 items-center justify-between text-[14px] font-semibold text-primary"
            >
              Volver a leerlos
              <IconoFlecha tamano={18} />
            </button>
          </div>
        )}

        {!instalada && (
          <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
            <h2 className="m-0 text-[16px] font-bold">Tenga la app a mano</h2>
            {esIphone() ? (
              <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
                En iPhone: toque <strong>Compartir</strong> abajo en Safari (el cuadrado con la
                flecha hacia arriba) y después <strong>Agregar a inicio</strong>. Queda como una app
                más, con el ícono de {marca.nombre}.
              </p>
            ) : (
              <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
                En Android: toque el menú <strong>⋮</strong> de su navegador y después{" "}
                <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla de inicio</strong>.
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void salir()}
          disabled={saliendo}
          className="mt-2 flex h-[52px] items-center justify-center rounded-[14px] bg-surface text-[15px] font-bold disabled:opacity-50"
          style={{ color: "rgb(var(--estado-alerta-texto))" }}
        >
          {saliendo ? "Cerrando…" : "Cerrar sesión"}
        </button>
        <p className="m-0 text-center text-[12px] leading-relaxed text-text-muted">
          Al cerrar la sesión se borra de este teléfono todo lo que la app había guardado para verse
          sin conexión.
        </p>
      </div>
    </Pantalla>
  );
}
