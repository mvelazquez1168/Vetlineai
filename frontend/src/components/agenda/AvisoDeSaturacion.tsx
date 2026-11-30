import { useEffect, useState } from "react";
import { Badge } from "../ui";
import { estacionalidadApi } from "../../lib/estacionalidadApi";

// ---------------------------------------------------------------------
// EL AVISO DE LAS SEMANAS QUE SE VAN A SATURAR — prompt 13b, §6.
//
// Va en la agenda, que es donde alguien puede hacer algo al respecto:
// abrir horas, mover una cita, llamar a un médico. En un tablero de
// reportes sería un dato interesante que nadie acciona.
//
// ---------------------------------------------------------------------
// LO QUE NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE LA CAPACIDAD ES TEÓRICA. Horas abiertas × médicos ÷ duración
//      típica. Nadie atiende nueve horas seguidas sin parar, así que el
//      límite real es más bajo: si la pantalla no lo dijera, el 85 %
//      parecería holgado.
//   2. DE DÓNDE SALE LA PROYECCIÓN. «Se esperan 48» sin decir que son el
//      promedio de las últimas doce semanas por el índice del mes es un
//      número que nadie puede discutir.
//   3. CUÁNDO NO SE PUEDE ESTIMAR, y por qué: sin el horario cargado no
//      hay capacidad, y con menos de doce semanas de citas no hay
//      promedio. Se dice, en vez de mostrar un cero.
//
// NO SE MUESTRA NADA cuando las cuatro semanas tienen lugar: un aviso
// que aparece siempre deja de ser un aviso.
// ---------------------------------------------------------------------

export function AvisoDeSaturacion() {
  const [datos, setDatos] = useState<Awaited<
    ReturnType<typeof estacionalidadApi.saturacion>
  > | null>(null);

  useEffect(() => {
    estacionalidadApi
      .saturacion(4)
      .then(setDatos)
      // Un aviso que no carga no puede romper la agenda: la agenda es lo
      // que la recepción necesita para trabajar.
      .catch(() => setDatos(null));
  }, []);

  if (!datos) return null;

  const enRiesgo = datos.semanas.filter(
    (s) => s.riesgo === "saturada" || s.riesgo === "al_limite"
  );
  // Sin horario cargado se avisa UNA vez, porque es algo que se arregla.
  if (enRiesgo.length === 0 && datos.horarioConfigurado) return null;

  if (!datos.horarioConfigurado) {
    return (
      <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-muted">
        Para avisarle cuándo la agenda se va a quedar corta hace falta el horario de la clínica:
        cárguelo en Administración › Clínica › Horario y feriados.
      </p>
    );
  }

  return (
    <div className="rounded-lg bg-warning/20 px-4 py-3">
      <p className="text-sm font-semibold text-text-primary">
        {enRiesgo.length === 1
          ? "Una de las próximas cuatro semanas se va a quedar corta"
          : `${enRiesgo.length} de las próximas cuatro semanas se van a quedar cortas`}
      </p>
      <ul className="mt-1 flex flex-col gap-1">
        {enRiesgo.map((s) => (
          <li key={s.desde} className="text-sm text-text-primary">
            <Badge variant={s.riesgo === "saturada" ? "error" : "warning"}>
              {s.riesgo === "saturada" ? "Sin lugar" : "Al límite"}
            </Badge>{" "}
            {s.lectura}
            {s.indiceUsado !== null && (
              <span className="block text-xs text-text-muted">
                Se esperan {s.demandaEsperada} citas: el promedio de las últimas doce semanas por el
                índice del mes ({s.indiceUsado}, confianza {s.confianzaDelIndice}).
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-text-muted">
        La capacidad es <strong>teórica</strong>: horas abiertas × médicos activos ÷ duración típica
        de una cita. Nadie atiende nueve horas seguidas, así que el límite real es más bajo.
      </p>
    </div>
  );
}
