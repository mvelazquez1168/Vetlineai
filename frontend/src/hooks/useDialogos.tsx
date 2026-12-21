import { ReactNode, useCallback, useRef, useState } from "react";
import { Modal } from "../components/ui/Modal";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";

// ---------------------------------------------------------------------
// PREGUNTAR SIN LA VENTANA DEL NAVEGADOR
// Pedido de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// Quedaban cinco `window.confirm()` y `window.prompt()` repartidos por el
// sistema. El navegador los dibuja con «app.vetlineai.com dice», con su
// tipografía y sus botones, encima de un sistema que tiene los suyos:
// parece un error del navegador y no una pregunta de la clínica. En
// móvil, además, bloquean la página entera.
//
// ---------------------------------------------------------------------
// POR QUÉ UN HOOK CON FORMA DE PROMESA, Y NO CADA PANTALLA CON SU MODAL
// ---------------------------------------------------------------------
//
// Porque `confirm()` **detiene la función** hasta que la persona
// contesta, y un modal de React no: hay que partir la función en dos,
// guardar lo pendiente en estado y seguir desde el `onClick` del botón.
// Hacer eso cinco veces son cinco reestructuraciones, cinco estados
// nuevos y cinco oportunidades de que una quede a medias —y de que la
// sexta pantalla vuelva a escribir `confirm()` porque es más corto—.
//
// Con esto, reemplazar uno es cambiar una línea:
//
//     if (!window.confirm("¿Seguir?")) return;
//     if (!(await confirmar({ titulo: "…", etiquetaConfirmar: "…" }))) return;
//
// La promesa se resuelve `false` al cancelar, al apretar Esc o al cerrar
// con la X, que es exactamente lo que hacía `confirm()`. Y `pedirTexto`
// resuelve `null` igual que `prompt()`, así que quien chequeaba
// `if (motivo === null) return` sigue funcionando.
//
// ---------------------------------------------------------------------
// LO QUE ESTE DIÁLOGO HACE Y EL DEL NAVEGADOR NO
// ---------------------------------------------------------------------
//
// · **«Cancelar» a la izquierda y la acción a la derecha**, como el resto
//   del sistema. `confirm()` los invierte en algunos navegadores, y ese
//   es justo el clic que no se quiere errar.
// · **El botón dice lo que hace** —«Cerrar la cuenta»— en vez de
//   «Aceptar».
// · **Rojo para lo que no se deshace.**
// · **No se cierra con el clic afuera**: quien abrió una confirmación
//   está a un clic de hacer algo, y cerrarla por accidente no puede ser
//   lo mismo que decir que no.
// · En `pedirTexto`, **Enter confirma y Esc cancela**, y el botón queda
//   deshabilitado mientras el campo obligatorio está vacío — cosa que
//   `prompt()` no sabe hacer: ahí se acepta la cadena vacía y el error
//   aparece después, del lado del servidor.
// ---------------------------------------------------------------------

export interface OpcionesConfirmar {
  /** Qué se va a hacer, en una línea: «Cerrar la cuenta #19904». */
  titulo: string;
  /** Las consecuencias, en prosa. Es lo único que la persona lee antes de decidir. */
  detalle?: string;
  /** El texto del botón que confirma. Dice la acción, nunca «Aceptar». */
  etiquetaConfirmar: string;
  etiquetaCancelar?: string;
  /** Rojo, para lo que no se deshace. */
  peligro?: boolean;
}

export interface OpcionesPedirTexto extends OpcionesConfirmar {
  etiquetaCampo: string;
  valorInicial?: string;
  marcador?: string;
  /** Con `true`, no se puede confirmar con el campo vacío. */
  obligatorio?: boolean;
}

type Pendiente =
  | { clase: "confirmar"; o: OpcionesConfirmar; resolver: (v: boolean) => void }
  | { clase: "texto"; o: OpcionesPedirTexto; resolver: (v: string | null) => void };

export function useDialogos(): {
  confirmar: (o: OpcionesConfirmar) => Promise<boolean>;
  pedirTexto: (o: OpcionesPedirTexto) => Promise<string | null>;
  /** Hay que renderizarlo una vez en la pantalla, al final del árbol. */
  dialogos: ReactNode;
} {
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [texto, setTexto] = useState("");
  // La promesa pendiente, para que cerrar sin contestar igual la resuelva.
  // Sin esto, un `await confirmar(...)` cuya pantalla se desmonta deja la
  // función colgada para siempre.
  const pendienteRef = useRef<Pendiente | null>(null);

  const cerrar = useCallback((valor: boolean | string | null) => {
    const p = pendienteRef.current;
    pendienteRef.current = null;
    setPendiente(null);
    setTexto("");
    if (!p) return;
    if (p.clase === "confirmar") p.resolver(valor === true);
    else p.resolver(typeof valor === "string" ? valor : null);
  }, []);

  const confirmar = useCallback((o: OpcionesConfirmar) => {
    return new Promise<boolean>((resolver) => {
      const p: Pendiente = { clase: "confirmar", o, resolver };
      pendienteRef.current = p;
      setPendiente(p);
    });
  }, []);

  const pedirTexto = useCallback((o: OpcionesPedirTexto) => {
    return new Promise<string | null>((resolver) => {
      const p: Pendiente = { clase: "texto", o, resolver };
      pendienteRef.current = p;
      setTexto(o.valorInicial ?? "");
      setPendiente(p);
    });
  }, []);

  const esTexto = pendiente?.clase === "texto";
  const opcionesTexto = esTexto ? (pendiente.o as OpcionesPedirTexto) : null;
  const puedeConfirmar =
    !esTexto || !opcionesTexto?.obligatorio || texto.trim().length > 0;

  const dialogos = (
    <Modal
      open={pendiente !== null}
      onClose={() => cerrar(pendiente?.clase === "texto" ? null : false)}
      title={pendiente?.o.titulo ?? ""}
      description={pendiente?.o.detalle}
      tipo="formulario"
      footer={
        <>
          <Button variant="secondary" onClick={() => cerrar(esTexto ? null : false)}>
            {pendiente?.o.etiquetaCancelar ?? "Cancelar"}
          </Button>
          <Button
            variant={pendiente?.o.peligro ? "danger" : "primary"}
            disabled={!puedeConfirmar}
            onClick={() => cerrar(esTexto ? texto : true)}
          >
            {pendiente?.o.etiquetaConfirmar ?? "Aceptar"}
          </Button>
        </>
      }
    >
      {opcionesTexto && (
        <Input
          label={opcionesTexto.etiquetaCampo}
          value={texto}
          autoFocus
          placeholder={opcionesTexto.marcador}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // ENTER CONFIRMA Y ESC CANCELA, como en el diálogo del
            // navegador: quien venía de `prompt()` no tiene que aprender
            // otra forma de contestar.
            if (e.key === "Enter" && puedeConfirmar) {
              e.preventDefault();
              cerrar(texto);
            }
          }}
        />
      )}
    </Modal>
  );

  return { confirmar, pedirTexto, dialogos };
}
