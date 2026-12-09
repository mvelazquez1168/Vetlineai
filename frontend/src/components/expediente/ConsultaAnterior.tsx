import { useEffect, useState } from "react";
import { expedienteApi, ResumenDeLaAtencion } from "../../lib/expedienteApi";
import { Card, CardTitle } from "../ui/Card";
import { ResumenDeLaConsulta } from "./ResumenDeLaConsulta";

// ---------------------------------------------------------------------
// LA CONSULTA ANTERIOR, AL ABRIR UNA NUEVA — cola C, punto 15
// ---------------------------------------------------------------------
//
// «…y el resumen de la última atención al abrir una nueva.»
//
// Es el momento exacto en que el médico necesita saber qué pasó la vez
// pasada, y justo cuando menos tiempo tiene para ir a buscarlo: hoy hay
// que salir de la atención, entrar a la línea de tiempo, encontrar la
// visita, abrirla y volver. En una consulta de quince minutos eso no se
// hace; se pregunta al dueño, que es la peor fuente disponible.
//
// ---------------------------------------------------------------------
// ABIERTO O CERRADO, Y POR QUÉ ABIERTO
// ---------------------------------------------------------------------
//
// Nace **abierto**: si hubiera que hacer clic para verlo, nadie lo
// abriría en la consulta apurada, que es el único momento en que sirve.
// Se puede plegar y la decisión no se recuerda a propósito: la próxima
// consulta es otro paciente y otra historia.
//
// Y arranca en la versión CORTA del resumen: motivo, examen,
// diagnósticos, plan y receta. No la cuenta de esa visita, que no tiene
// nada que ver con lo que hay que decidir ahora; «Ver todo» la abre acá
// mismo cuando hace falta.
// ---------------------------------------------------------------------

export function ConsultaAnterior({
  pacienteId,
  atencionActualId,
}: {
  pacienteId: string;
  /** La que se está escribiendo. Sin esto el panel se mostraría a sí mismo. */
  atencionActualId?: string | null;
}) {
  const [anterior, setAnterior] = useState<ResumenDeLaAtencion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [plegado, setPlegado] = useState(false);
  /**
   * «VER TODO» ABRE EL RESUMEN ENTERO ACÁ MISMO, y no lleva a otra
   * pantalla: no existe una pantalla por atención —el expediente son
   * pestañas de un paciente— y mandar al médico a la línea de tiempo a
   * buscar la visita de nuevo es exactamente el paseo que este panel
   * viene a evitar.
   */
  const [todo, setTodo] = useState(false);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    expedienteApi
      .atencionAnterior(pacienteId, atencionActualId ?? null)
      .then((r) => {
        if (!vivo) return;
        setAnterior(r.anterior);
        setError(null);
      })
      // UNA FALLA NO SE DISFRAZA DE «NO HAY CONSULTA ANTERIOR». Es el
      // defecto que cerró el verificador del 9 de diciembre: un
      // `.catch(() => setX(null))` convierte cualquier error en «no
      // existe», y acá «no existe» significaría que el paciente nunca
      // vino. Eso es una afirmación clínica, y falsa.
      .catch((e: unknown) => {
        if (!vivo) return;
        setError(e instanceof Error ? e.message : "No se pudo leer la consulta anterior.");
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [pacienteId, atencionActualId]);

  // Mientras carga no se dibuja nada: un esqueleto arriba del formulario
  // de la consulta mueve los campos justo cuando el médico va a escribir.
  if (cargando) return null;

  if (error) {
    return (
      <Card>
        <CardTitle>La consulta anterior</CardTitle>
        <p className="mt-1 text-sm text-error">{error}</p>
      </Card>
    );
  }

  // PRIMERA VISITA: no se dibuja el panel. Decir «no hay consultas
  // anteriores» en una caja propia es ocupar espacio para informar de
  // una ausencia que ya se ve en el expediente vacío.
  if (!anterior) return null;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>La consulta anterior</CardTitle>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="text-xs font-semibold text-accent hover:underline"
            onClick={() => {
              setTodo((v) => !v);
              setPlegado(false);
            }}
          >
            {todo ? "Ver lo esencial" : "Ver todo"}
          </button>
          <button
            type="button"
            className="text-xs font-semibold text-text-muted hover:underline"
            onClick={() => setPlegado((v) => !v)}
          >
            {plegado ? "Mostrar" : "Ocultar"}
          </button>
        </div>
      </div>
      {!plegado && (
        <div className="mt-2">
          <ResumenDeLaConsulta resumen={anterior} compacto={!todo} />
        </div>
      )}
    </Card>
  );
}
