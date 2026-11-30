import { PageHeader } from "../../components/ui";
import { PanelChat } from "../../components/chat/PanelChat";

// ---------------------------------------------------------------------
// EL CHAT A PANTALLA COMPLETA — prompt 18, §3.
//
// Para quien lo usa mucho —la recepción, sobre todo— y para el teléfono,
// donde el panel lateral no tiene dónde caber.
//
// ES EL MISMO COMPONENTE QUE EL PANEL. Lo único que cambia es el `modo`:
// dos copias de una bandeja divergen, y la que se queda atrás siempre es
// la que menos se mira.
// ---------------------------------------------------------------------

export function Chat() {
  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader
        titulo="Chat del equipo"
        subtitulo="Lo que se coordina acá no entra al expediente: si algo tiene que quedar registrado, cópielo a la atención."
        icono="chat"
        modulo="expediente"
      />
      <div className="mt-4 min-h-0">
        <PanelChat modo="pantalla" />
      </div>
    </div>
  );
}
