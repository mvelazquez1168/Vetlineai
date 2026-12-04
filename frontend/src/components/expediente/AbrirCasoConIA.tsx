import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Modal, Select, useToast } from "../ui";
import { useAuth } from "../../hooks/useAuth";
import { rutaDelCaso } from "../../lib/rutaDelCaso";
import { expedienteApi, OpcionesParaAbrirCaso } from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// «ABRIR CASO CON IA» — el #79
//
// ---------------------------------------------------------------------
// EL PROBLEMA QUE RESUELVE
// ---------------------------------------------------------------------
//
// La pestaña «Casos de Vetline Ai» de la ficha solo listaba casos que ya
// existían. Vacía decía «Nada registrado de este tipo» y no ofrecía
// nada. Pero el momento en que el médico más necesita a Vetline Ai es
// justo cuando **todavía no hay caso**: tiene enfrente un paciente
// difícil. Si para abrirlo tiene que salir del expediente, ir a Vetline
// Ai y reescribir especie, raza, edad, peso, antecedentes y medicación,
// no lo va a hacer.
//
// ---------------------------------------------------------------------
// UN SOLO COMPONENTE PARA LOS TRES LUGARES
// ---------------------------------------------------------------------
//
// El prompt pide el botón en la atención en curso, en el estado vacío de
// la pestaña de casos y en la cabecera de la ficha. Son tres sitios con
// el mismo comportamiento y cinco decisiones detrás (¿hay Vetline Ai?,
// ¿cuántos agentes tiene este médico?, ¿hay un caso abierto?, ¿hay
// crédito?, ¿qué contexto viaja?). Tres copias habrían sido tres
// versiones de esas cinco decisiones.
//
// ---------------------------------------------------------------------
// LO QUE EL BOTÓN HACE SEGÚN LO QUE ENCUENTRA
// ---------------------------------------------------------------------
//
//   · sin Vetline Ai en la clínica → **no se dibuja nada**;
//   · el usuario no es médico → nada;
//   · con UN agente → un clic y el caso se abre, sin preguntar;
//   · con VARIOS → pregunta cuál, entre los suyos y solo los suyos;
//   · sin NINGUNO → el botón explica que hay que pedir la asignación al
//     administrador, en vez de ofrecer agentes que no puede usar;
//   · con un caso abierto → ofrece **continuarlo** primero, y abrir uno
//     nuevo como segunda opción;
//   · sin crédito de IA → lo dice **antes** de crear el caso.
// ---------------------------------------------------------------------

export function AbrirCasoConIA({
  pacienteId,
  /** `cabecera` es compacto; `panel` ocupa su propio bloque. */
  forma = "panel",
  onAbierto,
}: {
  pacienteId: string;
  forma?: "cabecera" | "panel";
  onAbierto?: () => void;
}) {
  // `user.userId` y no `userId`: es como lo expone el contexto de
  // sesión, y es el mismo que usa `PestanasExpediente` para la misma
  // decisión.
  const { esMedico, esAdminClinica, user } = useAuth();
  const userId = user?.userId;
  const toast = useToast();
  const navegar = useNavigate();
  const [opciones, setOpciones] = useState<OpcionesParaAbrirCaso | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [agente, setAgente] = useState("");
  const [motivo, setMotivo] = useState("");
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!esMedico) return;
    expedienteApi
      .opcionesParaAbrirCaso(pacienteId)
      // SIN RUIDO SI FALLA. Este botón es una ayuda: si la consulta no
      // responde, el expediente tiene que seguir funcionando igual.
      .then(setOpciones)
      .catch(() => setOpciones(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pacienteId, esMedico]);

  if (!esMedico || !opciones || !opciones.vetlineAiActivo) return null;

  // A DÓNDE LLEVA EL CLIC LO DECIDE `rutaDelCaso`, no esta pantalla.
  // Acá había una ruta armada a mano —`/workspace/agentes/…/casos/…`— y
  // un verificador del build la encontró: la misma lista lleva a dos
  // pantallas distintas según quién mire, y ese criterio vive en un solo
  // lugar desde el fix del 2 de diciembre.
  const irAlCaso = (caso: { id: string; agente_id: string; medico_id: string | null }) => {
    const ruta = rutaDelCaso(caso, { esMedico, esAdminClinica, userId });
    if (ruta) navegar(ruta);
  };

  const crear = async (agenteId: string) => {
    setCreando(true);
    try {
      const r = await expedienteApi.abrirCasoConIA(pacienteId, {
        agenteId,
        motivo: motivo.trim() || null,
      });
      toast.exito(
        r.atencionId
          ? "Caso abierto, con los datos de la consulta cargados."
          : "Caso abierto, con los datos del paciente cargados."
      );
      onAbierto?.();
      setEligiendo(false);
      // EL QUE LO ACABA DE CREAR ES EL TRATANTE, así que `rutaDelCaso`
      // lo manda a su área de trabajo. Se le pasa `userId` y no un
      // `true` suelto: la regla es «¿sos el tratante?», no «¿sos
      // médico?».
      irAlCaso({ id: r.caso.id, agente_id: agenteId, medico_id: userId ?? null });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir el caso.");
    } finally {
      setCreando(false);
    }
  };

  // ------------------------------------------------------------------
  // SIN AGENTES: se explica, no se ofrece lo que no se puede usar.
  // ------------------------------------------------------------------
  if (opciones.agentes.length === 0) {
    if (forma === "cabecera") return null;
    return (
      <div className="rounded-xl border border-black/5 bg-surface p-4 text-sm text-text-muted">
        <p className="font-semibold text-text-primary">Vetline Ai: sin agentes asignados</p>
        <p className="mt-1">
          Para abrir un caso con inteligencia artificial hace falta que el administrador de la
          clínica le asigne al menos un agente. Pídaselo y vuelva a esta pestaña.
        </p>
      </div>
    );
  }

  const unoSolo = opciones.agentes.length === 1;

  const alApretar = () => {
    if (!opciones.credito.permitido) {
      toast.error(opciones.credito.motivo ?? "No hay crédito de IA disponible.");
      return;
    }
    if (unoSolo && !opciones.casoAbierto) {
      void crear(opciones.agentes[0].id);
      return;
    }
    setAgente(opciones.agentes[0].id);
    setEligiendo(true);
  };

  return (
    <>
      {forma === "cabecera" ? (
        <Button variant="secondary" onClick={alApretar} disabled={creando}>
          {opciones.casoAbierto ? "Caso de IA abierto…" : "Abrir caso con IA"}
        </Button>
      ) : (
        <div className="rounded-xl border border-black/5 bg-surface p-4">
          <p className="text-sm font-semibold text-text-primary">
            {opciones.casoAbierto
              ? "Este paciente ya tiene un caso de Vetline Ai abierto"
              : "¿Caso difícil? Ábralo con Vetline Ai"}
          </p>
          <p className="mt-1 text-sm text-text-muted">
            {opciones.casoAbierto
              ? `«${opciones.casoAbierto.motivo}», abierto el ${opciones.casoAbierto.creadoEn.slice(0, 10)}.`
              : "El caso nace con los datos clínicos del expediente cargados: especie, raza, edad, peso, antecedentes, alergias, medicación activa y los últimos resultados de laboratorio. Usted no reescribe nada."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {opciones.casoAbierto && (
              <Button
                onClick={() =>
                  irAlCaso({
                    id: opciones.casoAbierto!.id,
                    agente_id: opciones.casoAbierto!.agenteId,
                    medico_id: opciones.casoAbierto!.medicoId,
                  })
                }
              >
                Continuar el caso
              </Button>
            )}
            <Button variant={opciones.casoAbierto ? "ghost" : "primary"} onClick={alApretar} disabled={creando}>
              {opciones.casoAbierto ? "Abrir uno nuevo" : "Abrir caso con IA"}
            </Button>
          </div>
          {/* EL CONSUMO, DICHO SIN ALARMAR. Un aviso discreto: abrir el
              caso no cobra por sí mismo —cobra la conversación—, y
              exagerarlo haría que nadie lo use. */}
          <p className="mt-2 text-xs text-text-muted">
            {opciones.credito.permitido
              ? "Conversar con el agente consume crédito de IA de la clínica."
              : opciones.credito.motivo}
          </p>
        </div>
      )}

      <Modal
        open={eligiendo}
        onClose={() => setEligiendo(false)}
        title="Abrir caso con Vetline Ai"
      >
        <div className="space-y-3">
          {opciones.casoAbierto && (
            <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-text-primary">
              Este paciente ya tiene un caso abierto: «{opciones.casoAbierto.motivo}». Si abre otro,
              la conversación queda partida en dos y ninguna de las dos tiene todo.
            </p>
          )}
          {!unoSolo && (
            <Select
              name="agente-del-caso"
              label="¿Con cuál agente?"
              value={agente}
              onChange={(e) => setAgente(e.target.value)}
              options={opciones.agentes.map((a) => ({ value: a.id, label: a.nombre }))}
            />
          )}
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">
              Motivo de consulta (opcional)
            </span>
            <textarea
              className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
              rows={2}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Vómitos de tres días, sin fiebre"
            />
          </label>
          <details className="rounded-lg border border-black/5 bg-background p-3">
            <summary className="cursor-pointer text-sm font-semibold text-text-primary">
              Qué le llega al agente ({opciones.contexto.partes.length} bloques)
            </summary>
            <p className="mt-2 text-xs text-text-muted">
              <strong>Nada del dueño:</strong> ni nombre, ni teléfono, ni correo, ni identificación.
              El caso es clínico.
            </p>
            <ul className="mt-2 space-y-2">
              {opciones.contexto.partes.map((p) => (
                <li key={p.titulo}>
                  <p className="text-xs font-semibold text-text-primary">{p.titulo}</p>
                  <p className="whitespace-pre-line text-xs text-text-muted">{p.contenido}</p>
                </li>
              ))}
            </ul>
          </details>
          <div className="flex gap-2">
            <Button
              onClick={() => void crear(unoSolo ? opciones.agentes[0].id : agente)}
              disabled={creando || (!unoSolo && !agente)}
            >
              {creando ? "Abriendo…" : "Abrir el caso"}
            </Button>
            <Button variant="ghost" onClick={() => setEligiendo(false)} disabled={creando}>
              Cancelar
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
