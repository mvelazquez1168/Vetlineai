import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Card, CardDescription, CardTitle } from "./ui";
import { ResumenDelDia, asesorApi } from "../lib/asesorApi";
import { TextoMarkdown } from "./ui/TextoMarkdown";
import { QueSignifica } from "./asesor/QueSignifica";

// ---------------------------------------------------------------------
// EL RESUMEN DE LA MAÑANA — prompt 16b, §5.
//
// Va en Inicio y solo para quien tiene `asesor.usar`. Si la clínica no
// tiene nada que reportar, la tarjeta lo dice en una línea y no ocupa
// media pantalla: un resumen que todas las mañanas tiene ocho bloques
// aunque no pase nada es un resumen que nadie lee a la tercera semana.
//
// LAS ALERTAS LAS DETECTÓ EL CÓDIGO; el texto de arriba lo redactó la
// IA con esos bloques, y la tarjeta lo dice. Cada bloque lleva su cifra,
// su pantalla y —cuando existe— la pregunta del asesor que lo explica.
// ---------------------------------------------------------------------

const COLOR: Record<string, "error" | "warning" | "neutral"> = {
  alta: "error",
  media: "warning",
  baja: "neutral",
};

export function ResumenDeLaManana({ onPreguntar }: { onPreguntar?: (codigo: string) => void }) {
  const navegar = useNavigate();
  const [resumen, setResumen] = useState<ResumenDelDia | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    asesorApi
      .resumen()
      .then(setResumen)
      .catch(() => setError(true));
  }, []);

  if (error || !resumen) return null;

  return (
    <Card>
      <div className="flex items-center gap-1">
        <CardTitle>El resumen de la mañana</CardTitle>
        <QueSignifica clave="inicio.resumen_manana" que="el resumen de la mañana" tamano={14} />
      </div>
      <CardDescription>
        Lo detectan reglas del sistema; el texto lo redacta la IA con esos mismos números.
      </CardDescription>

      {/* EL TEXTO LO REDACTA LA IA Y VIENE EN MARKDOWN. Se mostraba
          con un `<p>`, así que los asteriscos de «**Lo más urgente:**»
          se veían crudos en la pantalla de inicio de todos los días.
          Es el mismo renderizador que usa el asesor: dos renderizadores
          del mismo Markdown son dos tipografías para el mismo texto. */}
      {resumen.texto && (
        <div className="mt-2 text-sm text-text">
          <TextoMarkdown>{resumen.texto}</TextoMarkdown>
        </div>
      )}

      {resumen.bloques.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted">
          Nada pendiente que el sistema haya podido detectar.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {resumen.bloques.map((b) => (
            <li key={b.clave} className="rounded-lg border border-black/5 p-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-text">{b.titulo}</span>
                <Badge variant={COLOR[b.urgencia]}>{b.valor}</Badge>
              </div>
              <p className="mt-1 text-xs text-text-muted">{b.detalle}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {b.pantalla && (
                  <Button size="sm" variant="ghost" onClick={() => navegar(b.pantalla as string)}>
                    Abrir
                  </Button>
                )}
                {b.pregunta && onPreguntar && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onPreguntar(b.pregunta as string)}
                  >
                    Preguntarle al asesor
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-xs text-text-muted">
        Generado el {resumen.generadoEn.slice(0, 16).replace("T", " ")}
        {resumen.modelo ? "" : " (sin redacción de IA: los bloques son del sistema)"}.
      </p>
    </Card>
  );
}
