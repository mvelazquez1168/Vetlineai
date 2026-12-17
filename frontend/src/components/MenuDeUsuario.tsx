import { useEffect, useRef, useState } from "react";
import { capa } from "./ui/capas";
import { Link } from "react-router-dom";
import { Icono } from "./ui";
import { useAuth } from "../hooks/useAuth";
import { pantallasDisponibles } from "../lib/pantallaDeEntrada";
import { useModulos } from "../hooks/useModulos";

// ---------------------------------------------------------------------
// EL MENÚ DE USUARIO, ARRIBA A LA DERECHA — pedido del 10 de diciembre
// ---------------------------------------------------------------------
//
// «Cerrar sesión hoy está abajo en el menú lateral». Y abajo del todo:
// debajo de siete grupos, de Recientes y de dos selectores de
// preferencias. En una clínica con todos los módulos y la barra
// desplegada, salir del sistema pedía bajar hasta el final de una
// columna que además crecía con la pantalla.
//
// Ahora vive acá, al lado de la campana, donde está en todo lo demás
// que esta gente usa, y **se llega sin desplazarse desde cualquier
// pantalla**.
//
// LO QUE SE MUDÓ ENTERO, sin cambiarle nada:
//
//   · el nombre del rol y «Sesión activa»;
//   · «Al entrar, ir a» y el aviso sonoro, que son las dos preferencias
//     de esta persona y no de la clínica;
//   · «Mi calendario» y «Cambiar contraseña»;
//   · «Cerrar sesión», separado abajo.
//
// Los dos `select` crudos siguen siéndolo por la misma razón de antes
// —y ahora con más motivo—: acá el panel es `bg-surface`, así que
// vuelven al color normal del sistema en vez del del menú.
// ---------------------------------------------------------------------

/** Las iniciales del rol, que es lo que el token trae sin otra llamada. */
function iniciales(esAdminClinica: boolean, esMedico: boolean): string {
  if (esAdminClinica && esMedico) return "AM";
  return esAdminClinica ? "AD" : "MV";
}

function nombreDelRol(esAdminClinica: boolean, esMedico: boolean): string {
  if (esAdminClinica && esMedico) return "Administración y medicina";
  return esAdminClinica ? "Administración de la clínica" : "Medicina";
}

export function MenuDeUsuario() {
  const {
    esAdminClinica,
    esMedico,
    logout,
    pantallaInicio,
    elegirPantallaInicio,
    avisoSonoro,
    elegirAvisoSonoro,
  } = useAuth();
  const { modulos } = useModulos();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  // SE CIERRA AL HACER CLIC AFUERA Y CON ESCAPE. El clic se mira con
  // `contains` sobre el contenedor y no con `blur`: un `blur` se
  // dispara antes del `click` de adentro y se lleva puesta la opción
  // que la persona estaba eligiendo. Es el mismo defecto que costó una
  // ronda entera en el selector con buscador.
  useEffect(() => {
    if (!abierto) return;
    const alClic = (e: MouseEvent): void => {
      if (e.target instanceof Node && caja.current?.contains(e.target)) return;
      setAbierto(false);
    };
    const alTeclado = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setAbierto(false);
    };
    document.addEventListener("mousedown", alClic);
    document.addEventListener("keydown", alTeclado);
    return () => {
      document.removeEventListener("mousedown", alClic);
      document.removeEventListener("keydown", alTeclado);
    };
  }, [abierto]);

  return (
    <div className="relative" ref={caja}>
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label="Mi cuenta"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-sm font-bold text-sobre-primary hover:opacity-90"
      >
        {iniciales(esAdminClinica, esMedico)}
      </button>

      {abierto && (
        <div
          role="menu"
          className={`absolute right-0 ${capa("DESPLEGABLE")} mt-2 w-72 rounded-xl border border-black/10 bg-surface p-4 shadow-lg`}
        >
          <p className="truncate text-sm font-semibold text-text-primary">
            {nombreDelRol(esAdminClinica, esMedico)}
          </p>
          <p className="text-xs text-text-muted">Sesión activa</p>

          <label className="mt-3 block text-xs text-text-muted" htmlFor="pantalla-entrada">
            Al entrar, ir a
          </label>
          {/* SELECTOR-CRUDO-JUSTIFICADO: ocho pantallas como máximo, las
              que esta persona tiene habilitadas. Se mantiene crudo para
              no cambiar dos cosas a la vez; `<Select>` acá sí dibujaría
              bien, y cambiarlo es trabajo aparte. */}
          <select
            id="pantalla-entrada"
            value={pantallaInicio ?? ""}
            onChange={(e) => void elegirPantallaInicio(e.target.value || null)}
            className="mt-1 min-h-11 w-full rounded-lg border border-black/10 bg-background px-2 text-sm text-text-primary"
          >
            <option value="">La que corresponda</option>
            {pantallasDisponibles({ esMedico, esAdminClinica, modulos }).map((p) => (
              <option key={p.ruta} value={p.ruta}>
                {p.etiqueta}
              </option>
            ))}
          </select>

          <label className="mt-3 block text-xs text-text-muted" htmlFor="aviso-sonoro">
            Avisarme con un sonido
          </label>
          <select
            id="aviso-sonoro"
            value={avisoSonoro}
            onChange={(e) => void elegirAvisoSonoro(e.target.value as typeof avisoSonoro)}
            className="mt-1 min-h-11 w-full rounded-lg border border-black/10 bg-background px-2 text-sm text-text-primary"
          >
            <option value="menciones">Solo cuando me nombran</option>
            <option value="todos">En cada mensaje nuevo</option>
            <option value="ninguno">Nunca</option>
          </select>
          <p className="mt-1 text-xs text-text-muted">
            No suena la conversación que tenga abierta, ni una que haya silenciado.
          </p>

          <Link
            to="/mi-perfil/calendario"
            onClick={() => setAbierto(false)}
            className="mt-3 flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-text-primary hover:bg-black/5"
          >
            <Icono nombre="cita" tamano={16} />
            Mi calendario
          </Link>
          <Link
            to="/mi-perfil/contrasena"
            onClick={() => setAbierto(false)}
            className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-text-primary hover:bg-black/5"
          >
            <Icono nombre="ajustes" tamano={16} />
            Cambiar contraseña
          </Link>

          {/* CERRAR SESIÓN, SEPARADO Y AL FINAL. Separado porque es la
              única opción de este menú que no se deshace. */}
          <button
            type="button"
            onClick={logout}
            className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border-t border-black/10 px-2 pt-3 text-sm font-medium text-text-primary hover:bg-black/5"
          >
            <Icono nombre="salir" tamano={16} />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}
