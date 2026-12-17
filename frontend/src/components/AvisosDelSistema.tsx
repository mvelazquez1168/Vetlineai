import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AvisoDelSistema, notificacionesApi } from "../lib/workspaceApi";

// ---------------------------------------------------------------------
// LOS AVISOS DEL ESTADO, EN EL INICIO — punto 7 de la cola del 16/12
// ---------------------------------------------------------------------
//
// EL MISMO DATO QUE LA CAMPANA, DE LA MISMA LLAMADA. No hay una segunda
// consulta ni un segundo criterio: `GET /notificaciones/mias` devuelve
// `avisos`, y acá se dibujan arriba de todo.
//
// POR QUÉ TAMBIÉN EN EL INICIO Y NO SOLO EN LA CAMPANA: la campana hay
// que abrirla. Esto es el trabajo que la clínica no sabe que tiene
// pendiente —«faltan 4 días por importar»— y el Inicio es la pantalla
// donde Fiorela empieza el día. Lo que hay que ver sin buscarlo va donde
// uno ya está mirando.
//
// CUANDO NO HAY NADA, NO DIBUJA NADA. Un bloque vacío que dice «todo en
// orden» ocupa el lugar de lo que sí importa y enseña a saltearlo.
// ---------------------------------------------------------------------

export function AvisosDelSistema() {
  const [avisos, setAvisos] = useState<AvisoDelSistema[]>([]);

  useEffect(() => {
    notificacionesApi
      .listarMias()
      .then((r) => setAvisos(r.avisos ?? []))
      // SILENCIOSO A PROPÓSITO: si esto falla, el Inicio sigue
      // funcionando. Un error acá no tiene que tapar las citas del día.
      .catch(() => setAvisos([]));
  }, []);

  if (avisos.length === 0) return null;

  return (
    <div className="mt-4 space-y-2">
      {avisos.map((a) => (
        <div
          key={a.clave}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
            a.gravedad === "urgente"
              ? "border-error/40 bg-error/10"
              : "border-warning/40 bg-warning/10"
          }`}
        >
          <div>
            <p className="text-sm font-semibold text-text-primary">{a.titulo}</p>
            <p className="text-sm text-text-secondary">{a.detalle}</p>
          </div>
          {/* EL ENLACE LLEVA A DONDE SE RESUELVE, no a una lista donde
              volver a buscarlo: un aviso sin adónde ir es un reproche. */}
          <Link
            to={a.a}
            className="shrink-0 text-sm font-semibold text-accent hover:underline"
          >
            {a.etiquetaEnlace} →
          </Link>
        </div>
      ))}
    </div>
  );
}
