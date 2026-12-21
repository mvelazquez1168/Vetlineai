import { useState } from "react";
import { Modal } from "./Modal";
import { Button } from "./Button";

// ---------------------------------------------------------------------
// EL DIÁLOGO DE CONFIRMACIÓN DEL SISTEMA — pedido de Miguel del 15/12.
//
// Hasta hoy no existía: había `Modal` y nada más, así que las
// confirmaciones se resolvían de dos maneras, las dos malas.
//
//  1. **Con `window.confirm()`** —cinco pantallas—. El navegador dibuja
//     «app.vetlineai.com dice», con sus botones y su tipografía, encima
//     de un sistema que tiene los suyos. Parece un error del navegador,
//     no una pregunta de la clínica. Y en móvil bloquea la página entera.
//  2. **Con un `Modal` armado a mano** cada vez. Funciona, pero son
//     cuarenta copias de la misma estructura: el día que cambie el orden
//     de los botones —o que haga falta un «no se puede deshacer» en
//     rojo— hay que encontrar las cuarenta.
//
// ---------------------------------------------------------------------
// LAS DECISIONES QUE QUEDAN FIJADAS ACÁ
// ---------------------------------------------------------------------
//
// · **«Cancelar» a la izquierda y la acción a la derecha**, que es el
//   orden del resto del sistema. `window.confirm()` los pone al revés en
//   algunos navegadores, y ese es justo el clic que no se quiere errar.
// · **El botón dice LO QUE HACE**, no «Aceptar». «Cerrar la cuenta»
//   contra «Aceptar» es la diferencia entre leer y adivinar.
// · **`peligro` pinta la acción de rojo**, para lo que no se deshace.
// · **No se cierra con el clic afuera** (`tipo="formulario"`): quien
//   abrió una confirmación está a un clic de hacer algo, y cerrarla por
//   accidente no puede ser lo mismo que decir que no.
// · **Mientras la acción corre, los dos botones quedan deshabilitados**
//   y el de confirmar dice que está trabajando. Sin eso, dos clics
//   rápidos mandan la operación dos veces, que en una caja es cobrar dos
//   veces.
// ---------------------------------------------------------------------

export interface ModalConfirmarProps {
  open: boolean;
  /** Se llama al cancelar, al cerrar con Esc o con la X. */
  onClose: () => void;
  /** Qué se va a hacer, en una línea: «Cerrar la cuenta #19904». */
  titulo: string;
  /**
   * Las consecuencias, en prosa. Va completo y sin abreviar: es lo único
   * que la persona lee antes de decidir.
   */
  detalle?: string;
  children?: React.ReactNode;
  /** El texto del botón que confirma. Dice la acción, nunca «Aceptar». */
  etiquetaConfirmar: string;
  etiquetaCancelar?: string;
  /**
   * Rojo para lo que no se deshace: anular, borrar, cerrar en firme.
   *
   * Se llama `peligro` y el botón usa `danger`: la variante del `Button`
   * está en inglés desde antes. Traducirla acá sería renombrar un
   * componente que usan cuarenta pantallas, y en este archivo el nombre
   * que importa es el que lee quien escribe la confirmación.
   */
  peligro?: boolean;
  /**
   * Qué hacer al confirmar. Si devuelve una promesa, el diálogo espera y
   * bloquea los botones hasta que termina — y lo cierra quien llama, no
   * esto: si la acción falla, el diálogo tiene que seguir abierto.
   */
  alConfirmar: () => void | Promise<void>;
}

export function ModalConfirmar({
  open,
  onClose,
  titulo,
  detalle,
  children,
  etiquetaConfirmar,
  etiquetaCancelar = "Cancelar",
  peligro = false,
  alConfirmar,
}: ModalConfirmarProps) {
  const [trabajando, setTrabajando] = useState(false);

  const confirmar = async () => {
    setTrabajando(true);
    try {
      await alConfirmar();
    } finally {
      // SE APAGA SIEMPRE, incluso si la acción lanzó: un diálogo que
      // queda con los botones muertos después de un error obliga a
      // recargar la página.
      setTrabajando(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={trabajando ? () => {} : onClose}
      title={titulo}
      description={detalle}
      tipo="formulario"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={trabajando}>
            {etiquetaCancelar}
          </Button>
          <Button
            variant={peligro ? "danger" : "primary"}
            onClick={() => void confirmar()}
            disabled={trabajando}
          >
            {trabajando ? "Un momento…" : etiquetaConfirmar}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
