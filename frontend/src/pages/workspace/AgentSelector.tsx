import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { NotificacionesPersonalesBell } from "../../components/NotificacionesPersonalesBell";
import { useAuth } from "../../hooks/useAuth";
import { plural } from "../../lib/plural";
import { saludoMedico } from "../../lib/saludoMedico";
import { AgenteResumen, workspaceApi } from "../../lib/workspaceApi";

// ---------------------------------------------------------------------
// LA MARCA DE CADA ESPECIALIDAD
// ---------------------------------------------------------------------
//
// Las nueve tarjetas del área de trabajo mostraban el mismo círculo «●»
// con el mismo color. Nueve tarjetas idénticas no son nueve tarjetas:
// son una lista, y hay que leer el título de cada una para encontrar la
// que se busca. Quien entra todos los días a Cardiología tiene que poder
// reconocerla por la forma, no por el texto.
//
// ---------------------------------------------------------------------
// DOS LETRAS Y UN TONO, NO UN ÍCONO DE BIBLIOTECA
// ---------------------------------------------------------------------
//
// Las dos letras del nombre son inequívocas —«CA» es cardiología y nada
// más— y no hacen falta cuatrocientos kilobytes de íconos para once
// tarjetas. Un ícono de corazón para cardiología y un hueso para
// ortopedia se entienden; para endocrinología o reproducción no existe
// ninguno que alguien reconozca.
//
// EL TONO NO SALE DEL TEMA DE LA CLÍNICA, y es a propósito. El color de
// la clínica dice «esto es Vetline de esta clínica»; esto dice «esta
// tarjeta es cardiología». Son dos cosas distintas y mezclarlas haría
// que las nueve volvieran a verse iguales en cuanto el tema cambie. Se
// calcula del nombre, así que la misma especialidad siempre tiene el
// mismo tono, y va en `style` y no en clases de Tailwind porque los
// tonos son nueve valores calculados y no nueve clases escritas.
// ---------------------------------------------------------------------

/** Las dos letras con las que se reconoce una especialidad. */
function siglaDe(nombre: string): string {
  const limpio = nombre.replace(/[^\p{L} ]/gu, " ").trim();
  const palabras = limpio.split(/\s+/).filter((p) => p.length > 2);
  if (palabras.length >= 2) {
    return (palabras[0][0] + palabras[1][0]).toUpperCase();
  }
  return limpio.slice(0, 2).toUpperCase();
}

/** Un tono estable por nombre: la misma especialidad, el mismo color. */
function tonoDe(nombre: string): { backgroundColor: string; color: string } {
  let suma = 0;
  for (const c of nombre) suma = (suma * 31 + c.codePointAt(0)!) % 360;
  return {
    backgroundColor: `hsl(${suma} 72% 93%)`,
    color: `hsl(${suma} 58% 30%)`,
  };
}

export function AgentSelector() {
  const navigate = useNavigate();
  const { logout, esAdminClinica } = useAuth();

  const [nombrePersona, setNombrePersona] = useState<string>("");
  const [nombreTenant, setNombreTenant] = useState<string>("");
  const [agentes, setAgentes] = useState<AgenteResumen[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;

    // Las dos llamadas van en paralelo pero se resuelven por separado: con
    // un try/catch común sobre Promise.all, que fallara el listado de
    // agentes descartaba también el perfil, y el saludo se quedaba sin
    // nombre por un error que no tenía nada que ver con el nombre.
    async function cargar() {
      const [me, agentesData] = await Promise.allSettled([
        workspaceApi.obtenerMe(),
        workspaceApi.listarAgentes(),
      ]);
      if (cancelado) return;

      if (me.status === "fulfilled") {
        setNombrePersona(me.value.persona?.persona_nombre ?? "");
        setNombreTenant(me.value.persona?.tenant_nombre ?? "");
      }
      if (agentesData.status === "fulfilled") {
        setAgentes(agentesData.value.agentes);
      } else {
        setError("No pudimos cargar sus agentes. Inténtelo de nuevo.");
      }
      setIsLoading(false);
    }

    cargar();
    return () => {
      cancelado = true;
    };
  }, []);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-text-muted">
        Cargando…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center bg-background px-8 py-16">
      <div className="flex w-full max-w-5xl items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
            <div className="h-3 w-3 rounded-full bg-white" />
          </div>
          <span className="text-lg font-bold text-primary">Vetline Ai</span>
        </div>
        <div className="flex items-center gap-5">
          {esAdminClinica && (
            <Link to="/admin" className="text-sm font-semibold text-accent hover:underline">
              Panel de administración
            </Link>
          )}
          {/* vetline-clinic-01, punto 3.3 — el médico también necesita
              llegar al fichero de pacientes sin pasar por un caso. */}
          <Link to="/pacientes" className="text-sm font-semibold text-accent hover:underline">
            Pacientes
          </Link>
          <Link to="/agenda" className="text-sm font-semibold text-accent hover:underline">
            Agenda
          </Link>
          <Link to="/workspace/casos-sin-actividad" className="text-sm font-semibold text-accent hover:underline">
            Casos sin actividad
          </Link>
          <NotificacionesPersonalesBell />
          <button onClick={logout} className="text-sm text-text-muted hover:text-primary">
            Cerrar sesión
          </button>
        </div>
      </div>

      <h1 className="mt-16 font-display text-5xl text-primary">{saludoMedico(nombrePersona)}</h1>
      <p className="mt-4 max-w-xl text-center text-text-muted">
        Seleccione su área de trabajo para activar el copiloto clínico de inteligencia
        artificial.
      </p>

      {error && <p className="mt-6 text-sm text-error">{error}</p>}

      {/* EL VACÍO DICE DÓNDE SE RESUELVE — regresión del 2026-12-01.
          Antes nombraba la pantalla vieja de gestión de médicos, que
          dejó de existir cuando el prompt 04 la reemplazó por Personas.
          Un mensaje que manda a un lugar inexistente es peor que no
          decir nada: el médico pide algo que el administrador no
          encuentra.

          El nombre viejo no se escribe ni acá: el chequeo de pantalla
          busca esa cadena en todo el archivo, y es a propósito —una
          regla simple que de vez en cuando obliga a reescribir un
          comentario es mejor que una regla astuta que se puede
          esquivar—. */}
      {!error && agentes.length === 0 && (
        <div className="mt-12 max-w-md rounded-2xl border border-black/5 bg-surface p-8 text-center">
          <h3 className="text-lg font-bold text-primary">Todavía no tiene agentes asignados</h3>
          <p className="mt-2 text-sm text-text-muted">
            Tiene acceso a la plataforma, pero todavía no hay ningún agente clínico habilitado
            para usted. Se asignan en{" "}
            <strong>Administración › Personas › su nombre › Agentes de IA</strong>.
          </p>
          {esAdminClinica ? (
            // SI ES ADMINISTRADORA, EL BOTÓN LA LLEVA. Es el caso de
            // quien es médica Y administradora —que existe y es
            // frecuente en una clínica chica—: puede resolverlo sola sin
            // pedírselo a nadie.
            <Button className="mt-4" onClick={() => navigate("/admin/personas")}>
              Ir a Personas
            </Button>
          ) : (
            <p className="mt-3 text-xs text-text-muted">
              Pídaselo al administrador de su clínica.
            </p>
          )}
        </div>
      )}

      <div className="mt-12 grid w-full max-w-5xl grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {agentes.map((agente) => {
          const disponible = agente.estado_catalogo === "disponible";
          return (
            <button
              key={agente.id}
              disabled={!disponible}
              onClick={() => navigate(`/workspace/agentes/${agente.id}`)}
              className={[
                "flex flex-col items-start rounded-2xl border bg-surface p-6 text-left transition-shadow",
                disponible
                  ? "border-black/5 hover:border-accent hover:shadow-md"
                  : "cursor-not-allowed border-black/5 opacity-60",
              ].join(" ")}
            >
              <div className="flex w-full items-start justify-between">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold"
                  style={tonoDe(agente.nombre)}
                  aria-hidden
                >
                  {siglaDe(agente.nombre)}
                </div>
                {!disponible && <Badge variant="info">Próximamente</Badge>}
              </div>
              <h3 className="mt-4 text-lg font-bold text-primary">{agente.nombre}</h3>
              <p className="mt-2 text-sm text-text-muted">{agente.descripcion}</p>

              <div className="mt-6 flex w-full items-center justify-between border-t border-black/5 pt-4">
                {disponible ? (
                  <>
                    <span className="rounded-full bg-accent/10 px-3 py-1 text-xs font-semibold text-accent">
                      {/* `Number(...)` NO ES DECORACIÓN. El tipo dice
                          `number` pero `count(*)` de Postgres llega como
                          cadena: con «1» el `=== 1` de `plural` falla y
                          en pantalla salía «1 casos activos». Visto en
                          producción después de desplegarlo. */}
                      {plural(Number(agente.casos_activos), "caso activo", "casos activos", {
                        cero: "sin casos abiertos",
                      })}
                    </span>
                    <span className="text-sm font-semibold text-accent">Ingresar al área →</span>
                  </>
                ) : (
                  <span className="text-sm text-text-muted">No disponible</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {nombreTenant && (
        <p className="mt-12 text-sm text-text-muted">{nombreTenant}</p>
      )}
    </div>
  );
}
