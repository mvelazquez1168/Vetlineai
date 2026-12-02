import { useEffect, useState } from "react";
import { Badge, Button, LoadingState, Modal, useToast } from "../ui";
import { adminApi, AccesoAgente } from "../../lib/adminApi";

// ---------------------------------------------------------------------
// LOS AGENTES DE IA DE UN MÉDICO — regresión del 2026-12-01.
//
// QUÉ PASÓ. El prompt 04 reemplazó `/admin/medicos` por «Personas», y la
// función de asignar agentes NO se perdió: quedó donde nadie la busca.
// Vive en la pestaña **Invitaciones**, dentro de una columna llamada
// **Especialidades**, detrás de un texto que dice «Gestionar accesos»
// solo cuando el médico no tiene ninguno.
//
// Nadie va a buscar «asignarle un agente de IA a la doctora» en
// «Invitaciones › Especialidades». Y el síntoma es real: en All Pets hay
// tres agentes activos y la Dra. Demo no tiene ni uno —comprobado en la
// base: cero filas en `medico_agente`—, así que Vetline Ai le queda
// inutilizable, con un mensaje que la manda a una pantalla que ya no
// existe.
//
// ASÍ QUE ESTO NO ES CÓDIGO NUEVO: es el MISMO backend de accesos que
// usaba `Medicos.tsx`, movido a donde se busca —el personal de la
// clínica— y extraído a un componente para que haya un solo lugar que lo
// sepa hacer. Lo usan la ficha de la persona y la pantalla de Agentes
// IA.
//
// LOS CUPOS SE MUESTRAN ANTES DE GUARDAR. Habilitar un agente de más
// cuesta plata todos los meses, y enterarse después de apretar es la
// forma de que a nadie le cuadre la factura.
// ---------------------------------------------------------------------

export interface AgentesDelMedicoProps {
  personaId: string;
  nombre: string;
  abierto: boolean;
  onCerrar: () => void;
  /** Para que quien lo abrió recargue su lista con los accesos nuevos. */
  onGuardado?: () => void;
}

export function AgentesDelMedico({
  personaId,
  nombre,
  abierto,
  onCerrar,
  onGuardado,
}: AgentesDelMedicoProps) {
  const toast = useToast();
  const [cargando, setCargando] = useState(true);
  /**
   * EL ERROR REAL, Y NO UN VACÍO FALSO — defecto del 2026-12-01.
   *
   * La primera versión de esto hacía `.catch(() => toast.error(...))` y
   * dejaba `accesos` en `[]`, así que la ventana concluía «la clínica no
   * tiene ningún agente activo todavía». Miguel vio ese texto en una
   * clínica con TRES agentes activos: el endpoint contestaba 404
   * «Médico no encontrado» y la pantalla lo traducía a «no hay nada».
   *
   * Un vacío falso es peor que un error: manda a buscar el problema al
   * lugar equivocado —fui a mirar si los agentes estaban habilitados— en
   * vez de decir qué pasó. La guía rectora lo pide así: los errores
   * dicen qué pasó.
   */
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [accesos, setAccesos] = useState<AccesoAgente[]>([]);
  const [cupos, setCupos] = useState<{
    incluidos: number;
    usadosPorOtros: number;
    precioExtraUsd: number | null;
  } | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setCargando(true);
    setError(null);
    Promise.all([adminApi.obtenerAccesos(personaId), adminApi.obtenerUsoFacturacion()])
      .then(([a, uso]) => {
        setAccesos(a.accesos);
        const habilitadosDeEstaPersona = a.accesos.filter((x) => x.habilitado).length;
        setCupos({
          incluidos: uso.cupos.incluidos,
          // Los de ESTA persona se restan: lo que interesa es cuántos
          // cupos ocupa el resto de la clínica, para saber cuántos
          // quedan libres mientras se edita acá.
          usadosPorOtros: uso.cupos.usados - habilitadosDeEstaPersona,
          precioExtraUsd: uso.suscripcion.plan.precioCupoExtraUsd ?? null,
        });
      })
      .catch((e) => {
        const motivo = e instanceof Error ? e.message : "No se pudieron cargar los agentes.";
        setError(motivo);
        toast.error(motivo);
      })
      .finally(() => setCargando(false));
  }, [abierto, personaId]);

  const habilitados = accesos.filter((a) => a.habilitado).length;
  const libres = cupos ? Math.max(0, cupos.incluidos - cupos.usadosPorOtros - habilitados) : 0;
  const excedidos = cupos ? Math.max(0, cupos.usadosPorOtros + habilitados - cupos.incluidos) : 0;

  const alternar = (agenteId: string) =>
    setAccesos((prev) =>
      prev.map((a) => (a.agenteId === agenteId ? { ...a, habilitado: !a.habilitado } : a))
    );

  const guardar = async () => {
    setGuardando(true);
    try {
      await adminApi.actualizarAccesos(
        personaId,
        accesos.map((a) => ({ agenteId: a.agenteId, habilitado: a.habilitado }))
      );
      toast.exito(
        `Agentes de ${nombre} actualizados. Los ve en su área de trabajo al recargar la pantalla, ` +
          `sin volver a iniciar sesión.`
      );
      onGuardado?.();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={`Agentes de IA · ${nombre}`}
      description="Los agentes clínicos de Vetline Ai a los que esta persona tiene acceso en su área de trabajo."
    >
      {cargando ? (
        <LoadingState forma="lineas" cantidad={3} />
      ) : error !== null ? (
        // TRES SITUACIONES DISTINTAS, tres mensajes distintos: cargando,
        // falló, y de verdad no hay ninguno. Antes las dos últimas se
        // veían iguales.
        <div className="rounded-lg border border-error/40 bg-error/5 p-3">
          <p className="text-sm font-semibold text-text-primary">
            No se pudieron cargar los agentes de {nombre}.
          </p>
          <p className="mt-1 text-sm text-text-muted">{error}</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setError(null);
              setCargando(true);
              // Se vuelve a pedir con el mismo id: reintentar es parte
              // de decir qué pasó, no una alternativa a decirlo.
              Promise.all([
                adminApi.obtenerAccesos(personaId),
                adminApi.obtenerUsoFacturacion(),
              ])
                .then(([a, uso]) => {
                  setAccesos(a.accesos);
                  const habilitadosDeEstaPersona = a.accesos.filter((x) => x.habilitado).length;
                  setCupos({
                    incluidos: uso.cupos.incluidos,
                    usadosPorOtros: uso.cupos.usados - habilitadosDeEstaPersona,
                    precioExtraUsd: uso.suscripcion.plan.precioCupoExtraUsd ?? null,
                  });
                })
                .catch((e) =>
                  setError(e instanceof Error ? e.message : "No se pudieron cargar los agentes.")
                )
                .finally(() => setCargando(false));
            }}
          >
            Volver a intentar
          </Button>
        </div>
      ) : accesos.length === 0 ? (
        <p className="text-sm text-text-muted">
          La clínica no tiene ningún agente activo todavía. Se habilitan desde{" "}
          <strong>Administración › Agentes IA</strong>.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-black/5 rounded-lg border border-black/10">
            {accesos.map((a) => (
              <li key={a.agenteId} className="flex items-center justify-between gap-3 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-text-primary">{a.agenteNombre}</p>
                  {a.rol && (
                    <p className="text-xs text-text-muted">
                      {a.rol === "general" ? "Medicina general" : "Especialista"}
                    </p>
                  )}
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={a.habilitado}
                    onChange={() => alternar(a.agenteId)}
                  />
                  {/* EL ESTADO EN PALABRAS, no solo con la casilla: la
                      regla «todo lleva color» de la guía pide que el
                      estado no dependa de ver un tilde. */}
                  <span className={a.habilitado ? "text-text-primary" : "text-text-muted"}>
                    {a.habilitado ? "Con acceso" : "Sin acceso"}
                  </span>
                </label>
              </li>
            ))}
          </ul>

          {cupos && (
            <div className="mt-3 rounded-lg bg-background p-3 text-xs">
              <p className="text-text-primary">
                <strong>{habilitados}</strong> agente(s) para {nombre} ·{" "}
                <strong>{cupos.usadosPorOtros}</strong> en el resto de la clínica ·{" "}
                <strong>{cupos.incluidos}</strong> incluidos en el plan.
              </p>
              {excedidos > 0 ? (
                <p className="mt-1 text-text-primary">
                  Con esto quedan <strong>{excedidos} cupo(s) por encima del plan</strong>
                  {cupos.precioExtraUsd !== null && (
                    <> , a ${cupos.precioExtraUsd} cada uno por mes</>
                  )}
                  . Se cobra en la próxima factura.
                </p>
              ) : (
                <p className="mt-1 text-text-muted">
                  Quedan {libres} cupo(s) libres en el plan.
                </p>
              )}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button onClick={guardar} disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar accesos"}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Las etiquetas de los agentes habilitados, para una tabla. */
export function EtiquetasDeAgentes({ accesos }: { accesos: AccesoAgente[] }) {
  const habilitados = accesos.filter((a) => a.habilitado);
  if (habilitados.length === 0) {
    return <span className="text-xs text-text-muted">sin agentes</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {habilitados.map((a) => (
        <Badge key={a.agenteId} variant="neutral">
          {a.agenteNombre}
        </Badge>
      ))}
    </div>
  );
}
