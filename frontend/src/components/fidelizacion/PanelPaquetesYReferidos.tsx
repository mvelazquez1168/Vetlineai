import { useEffect, useState } from "react";
import { Badge, Button, Card, CardDescription, CardTitle, LoadingState, useToast } from "../ui";
import {
  BeneficioPendiente,
  PaqueteDelCliente,
  ReferidoDeCliente,
  paquetesApi,
  referidosApi,
} from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// LOS PAQUETES Y LOS REFERIDOS DE UN CLIENTE — prompt 15b, §A4 y §B2.
//
// Va DENTRO de la ficha del cliente, como la línea de tiempo y los
// consentimientos: es del mismo cliente, y abrir dos lugares para ver a
// la misma persona es lo que hace que uno de los dos quede
// desactualizado.
//
// LAS TRES COSAS QUE TIENE QUE DECIR:
//
//   1. QUÉ LE QUEDA, con la frase que el mostrador puede leer en voz
//      alta: «Grooming: quedan 3 de 5 · vence 15 may». La insignia la
//      arma el servidor, así que la ficha del cliente, la cabecera del
//      paciente y la caja dicen exactamente lo mismo.
//   2. CUÁNTO SE LE DEBE. El pasivo del cliente no es un número
//      contable abstracto: es lo que la clínica tiene que entregarle.
//   3. SU CÓDIGO DE REFERIDO Y SU ENLACE, para poder compartirlo en el
//      momento en que el cliente está contento —que es el único momento
//      en que un programa de referidos funciona—.
//
// EL CÓDIGO SE PIDE AL ABRIR ESTA PESTAÑA Y NO ANTES: pedirlo lo CREA
// si no existía (es derivado del id, siempre el mismo), y no hace falta
// crear un código para cada cliente que alguien mira de paso.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const ETIQUETA_ESTADO: Record<string, string> = {
  vigente: "Vigente",
  agotado: "Agotado",
  vencido: "Vencido",
  congelado: "Congelado",
  cancelado: "Cancelado",
};

const ETIQUETA_ESTADO_REFERIDO: Record<string, string> = {
  pendiente: "Pendiente de su primera visita pagada",
  calificado: "Calificado",
  premiado: "Premiado",
  vencido: "Venció sin calificar",
  rechazado: "Rechazado",
};

export function PanelPaquetesYReferidos({ propietarioId }: { propietarioId: string }) {
  const toast = useToast();
  const [paquetes, setPaquetes] = useState<PaqueteDelCliente[]>([]);
  const [beneficios, setBeneficios] = useState<BeneficioPendiente[]>([]);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [enlace, setEnlace] = useState<string | null>(null);
  const [referidos, setReferidos] = useState<ReferidoDeCliente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    Promise.all([paquetesApi.delCliente(propietarioId), referidosApi.codigoDe(propietarioId)])
      .then(([p, r]) => {
        if (!vivo) return;
        setPaquetes(p.paquetes);
        setBeneficios(p.beneficios);
        setCodigo(r.codigo);
        setEnlace(r.enlace);
        setReferidos(r.referidos);
      })
      .catch((e) => {
        if (vivo) toast.error(e instanceof Error ? e.message : "No se pudo cargar.");
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [propietarioId, toast]);

  if (cargando) return <LoadingState />;

  const pasivoTotal = paquetes
    .filter((p) => p.estado === "vigente" || p.estado === "congelado")
    .reduce((a, p) => a + Number(p.pasivo), 0);

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardTitle>Paquetes</CardTitle>
        <CardDescription>
          {paquetes.length === 0
            ? "Este cliente no compró ningún paquete."
            : `La clínica le debe ${colones(pasivoTotal)} en servicios ya pagados y no entregados.`}
        </CardDescription>
        {paquetes.length > 0 && (
          <div className="mt-3 flex flex-col gap-3">
            {paquetes.map((p) => (
              <div key={p.id} className="rounded-lg bg-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-text-primary">{p.nombre}</p>
                    <p className="text-xs text-text-muted">
                      {p.paciente ?? "Cualquier mascota"} · vence el {p.venceEn} ·{" "}
                      {colones(Number(p.precioCobrado))} cobrados
                    </p>
                  </div>
                  <Badge
                    variant={
                      p.estado === "vigente"
                        ? "success"
                        : p.estado === "cancelado"
                          ? "error"
                          : p.estado === "vencido"
                            ? "warning"
                            : "neutral"
                    }
                  >
                    {ETIQUETA_ESTADO[p.estado] ?? p.estado}
                  </Badge>
                </div>
                <p className="mt-2 text-sm font-semibold text-text-primary">{p.insignia}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {p.componentes.map((c) => (
                    <li key={c.componenteId} className="text-xs text-text-muted">
                      {c.etiqueta}: quedan {c.disponible} de {c.total}
                      {c.ultimoUsoEn ? ` · último uso ${c.ultimoUsoEn}` : " · sin usar"}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>

      {beneficios.length > 0 && (
        <Card>
          <CardTitle>Beneficios por aplicar</CardTitle>
          <CardDescription>
            Los aplica la caja al cobrar el servicio que corresponda. El crédito a favor no aparece
            acá: ese ya es saldo del cliente y se usa como medio de pago.
          </CardDescription>
          <div className="mt-3 flex flex-col gap-2">
            {beneficios.map((b) => (
              <p key={b.id} className="rounded-lg bg-success/15 px-4 py-2 text-sm">
                {b.texto}
                {b.venceEn ? ` · vence el ${b.venceEn}` : ""}
              </p>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardTitle>Su código de referido</CardTitle>
        <CardDescription>
          Compártalo cuando el cliente esté contento: es el único momento en que un programa de
          referidos funciona. El código es siempre el mismo para este cliente.
        </CardDescription>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="font-mono text-lg font-bold text-text-primary">{codigo ?? "—"}</p>
          {enlace && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(enlace)
                  .then(() => {
                    setCopiado(true);
                    window.setTimeout(() => setCopiado(false), 2500);
                  })
                  .catch(() => toast.error("No se pudo copiar. El enlace está acá al lado."));
              }}
            >
              {copiado ? "✓ Enlace copiado" : "Copiar el enlace"}
            </Button>
          )}
        </div>
        {enlace && <p className="mt-2 break-all text-xs text-text-muted">{enlace}</p>}

        <div className="mt-4">
          <p className="text-sm font-semibold text-text-primary">
            A quién trajo ({referidos.length})
          </p>
          {referidos.length === 0 ? (
            <p className="text-sm text-text-muted">Todavía nadie llegó con su código.</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {referidos.map((r) => (
                <li key={r.id} className="text-sm text-text-primary">
                  {r.cliente} —{" "}
                  <span className="text-text-muted">
                    {ETIQUETA_ESTADO_REFERIDO[r.estado] ?? r.estado}
                    {r.estado === "pendiente" ? ` (hasta el ${r.calificaHasta})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
