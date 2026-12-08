import { useEffect, useState } from "react";
import { Icono } from "../ui";
import { fotoConSesion } from "../../lib/fotoProtegida";

// ---------------------------------------------------------------------
// LA FOTO DE LA MASCOTA, DONDE ANTES HABÍA UNAS HUELLAS.
//
// ---------------------------------------------------------------------
// EL ÍCONO ES EL RESPALDO, NO EL VALOR POR OMISIÓN
// ---------------------------------------------------------------------
//
// La diferencia importa. «Por omisión» sería dibujar las huellas y, si
// hay foto, cambiarla: eso deja un parpadeo y, peor, si la foto no
// carga se queda un cuadro vacío. Acá el ícono se dibuja cuando NO hay
// foto **y también** cuando la foto falló, que es el mismo caso desde
// el punto de vista de quien mira la pantalla.
//
// ---------------------------------------------------------------------
// LA URL YA VIENE CON SU MARCA DE TIEMPO
// ---------------------------------------------------------------------
//
// La arma `foto_url_paciente` en la base, con el `?v=` del momento en
// que la foto cambió. Sin eso, el dueño cambia la foto desde la app y
// en la clínica se sigue viendo la anterior hasta que el navegador
// suelte su caché. No se le agrega nada acá: una segunda marca de
// tiempo volvería inútil la caché del todo.
// ---------------------------------------------------------------------

const TAMANOS_DEL_ICONO = [14, 16, 20, 24, 32] as const;
type TamanoDeIcono = (typeof TAMANOS_DEL_ICONO)[number];

function tamanoDelIcono(lado: number): TamanoDeIcono {
  const objetivo = lado * 0.55;
  let elegido: TamanoDeIcono = TAMANOS_DEL_ICONO[0];
  for (const t of TAMANOS_DEL_ICONO) if (t <= objetivo) elegido = t;
  return elegido;
}

export function AvatarDeMascota({
  fotoUrl,
  nombre,
  tamano = 32,
  className = "",
}: {
  fotoUrl?: string | null;
  /** Para el texto alternativo. Lo lee quien no ve la imagen. */
  nombre?: string | null;
  /** El lado del cuadrado, en píxeles. */
  tamano?: number;
  className?: string;
}) {
  const [fallo, setFallo] = useState(false);
  /**
   * LA FOTO SE PIDE CON LA SESIÓN, no con el `src` a secas.
   *
   * `GET /api/pacientes/:id/foto` exige el token y una etiqueta `<img>`
   * no manda la cabecera Authorization: medido en producción, devolvía
   * **401** y el avatar caía siempre a las huellas, aunque la foto
   * estuviera guardada. `fotoConSesion` la trae con `fetch` y la deja
   * como URL de objeto, con caché por URL.
   */
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setFallo(false);
    setSrc(null);
    void fotoConSesion(fotoUrl).then((u) => {
      if (!vivo) return;
      if (u) setSrc(u);
      else if (fotoUrl) setFallo(true);
    });
    return () => {
      vivo = false;
    };
  }, [fotoUrl]);

  const lado = { width: tamano, height: tamano };

  if (src && !fallo) {
    return (
      <img
        src={src}
        alt={nombre ? `Foto de ${nombre}` : "Foto de la mascota"}
        style={lado}
        onError={() => setFallo(true)}
        className={`flex-shrink-0 rounded-lg object-cover ${className}`}
      />
    );
  }

  return (
    <span
      style={lado}
      className={`flex flex-shrink-0 items-center justify-center rounded-lg bg-primary-suave ${className}`}
      aria-hidden="true"
    >
      {/* `Icono` SOLO ACEPTA CINCO TAMAÑOS, a propósito: el sistema de
          diseño no quiere un ícono de 17 px. Se elige el mayor que
          entra en el cuadrado. */}
      <Icono nombre="paciente" tamano={tamanoDelIcono(tamano)} className="text-modulo-pacientes" />
    </span>
  );
}
