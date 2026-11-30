import { useEffect, useState } from "react";
import { Badge, Card, CardDescription, CardTitle } from "../ui";
import { Evento, PicoOValle, estacionalidadApi } from "../../lib/estacionalidadApi";

// ---------------------------------------------------------------------
// QUÉ VIENE: PICOS, VALLES Y EVENTOS — prompt 13b, §6.
//
// «CRM (14): calendario de "próximos picos y valles" por línea, para
// lanzar campañas un mes antes del pico y llenar los meses flojos.»
//
// EL DEFECTO QUE ESTO CIERRA, de la matriz del 2026-11-30: el cálculo
// (`calendarioDePicos`) estaba hecho desde el 13b, el asesor lo
// consumía como herramienta, y el CRM —que es quien lanza las campañas—
// no lo veía.
//
// POR QUÉ IMPORTA EL «UN MES ANTES»: una campaña de antiparasitarios en
// pleno pico llega tarde —el que iba a comprar ya compró— y una en el
// valle no mueve a nadie. El mes que sirve es el anterior al pico, y por
// eso cada fila dice su acción y su mes, no solo el índice.
//
// LA CONFIANZA SE MUESTRA SIEMPRE. Un índice de confianza baja sale de
// cinco observaciones: lanzar una campaña por eso es gastar plata por
// ruido. El backend ya los deja afuera del calendario de compras; acá se
// muestran con su etiqueta para que nadie lea «pico» como una certeza.
// ---------------------------------------------------------------------

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "setiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export function CalendarioDePicos() {
  const [picos, setPicos] = useState<PicoOValle[]>([]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [cargado, setCargado] = useState(false);

  useEffect(() => {
    estacionalidadApi
      .calendarioPicos(6)
      .then((r) => {
        setPicos(r.picos);
        setEventos(r.eventos);
      })
      // Sin análisis de ventas no se ve nada, y el CRM sigue
      // funcionando: no es su función principal.
      .catch(() => undefined)
      .finally(() => setCargado(true));
  }, []);

  if (!cargado) return null;
  if (picos.length === 0 && eventos.length === 0) return null;

  return (
    <Card>
      <CardTitle>Qué viene: picos, valles y fechas</CardTitle>
      <CardDescription>
        La campaña que sirve sale <strong>un mes antes</strong> del pico: en pleno pico llega tarde
        —el que iba a comprar ya compró— y en el valle no mueve a nadie.
      </CardDescription>

      {picos.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {picos.map((p) => (
            <li
              key={`${p.mes}-${p.linea}`}
              className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-background px-3 py-2"
            >
              <span className="min-w-0">
                <Badge variant={p.clase === "pico" ? "success" : "warning"}>
                  {p.clase === "pico" ? "Pico" : "Valle"}
                </Badge>{" "}
                <span className="font-semibold text-text-primary">
                  {MESES[p.mesDelAnio - 1]} · {p.linea}
                </span>
                <span className="block text-xs text-text-muted">
                  Índice {p.indice.toFixed(2)} · confianza {p.confianza}
                  {/* NO HAY FILAS DE CONFIANZA BAJA: el backend las deja
                      afuera del calendario a propósito (13b §5), porque
                      un índice de cinco observaciones movería una
                      campaña por ruido. Se escribe acá para que nadie
                      agregue el filtro de nuevo creyendo que falta. */}
                </span>
              </span>
              <span className="text-right text-sm text-text-primary">{p.accion}</span>
            </li>
          ))}
        </ul>
      )}

      {eventos.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Fechas de los próximos meses
          </p>
          <p className="mt-1 text-sm text-text-primary">
            {eventos
              .slice(0, 8)
              .map((e) => `${e.nombre} (${e.desde}${e.cierra ? ", cerrada" : ""})`)
              .join(" · ")}
          </p>
        </div>
      )}
    </Card>
  );
}
