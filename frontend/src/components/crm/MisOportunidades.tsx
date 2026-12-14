import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardDescription, CardTitle } from "../ui";
import { Icono } from "../ui/Icono";
import { useAuth } from "../../hooks/useAuth";
import { colones } from "../../lib/colones";
import { plural } from "../../lib/plural";
import { Oportunidad, crmGestionApi } from "../../lib/crmGestionApi";

// ---------------------------------------------------------------------
// MIS OPORTUNIDADES, EN EL INICIO — punto 10 de la cola del 14/12
// ---------------------------------------------------------------------
//
// «Una tarjeta en el Inicio de cada persona con sus oportunidades
// pendientes.» Hasta hoy una oportunidad se asignaba y el asignado no se
// enteraba: el dato quedaba en la pantalla de quien asigna.
//
// SI NO HAY NINGUNA, NO OCUPA LUGAR. Es la regla que ya sigue el resto
// del Inicio: una tarjeta que dice «no tenés nada pendiente» le saca el
// sitio a una que sí tiene algo. Tampoco se dibuja mientras carga, por
// el mismo motivo --un esqueleto que aparece y desaparece en cada
// entrada es ruido--.
//
// CUÁNTAS SE MUESTRAN. Cinco, y el resto detrás de un enlace. Es un
// recordatorio en el Inicio, no la pantalla de CRM: quien tiene veinte
// oportunidades necesita la lista completa con sus filtros, no veinte
// filas acá.
// ---------------------------------------------------------------------

/** Cuántas filas entran antes de mandar a la pantalla de CRM. */
const CUANTAS = 5;

export function MisOportunidades() {
  const { user, puede } = useAuth();
  const [lista, setLista] = useState<Oportunidad[] | null>(null);

  useEffect(() => {
    if (!user?.userId || !puede("crm.ver")) return;
    crmGestionApi
      .oportunidades({ responsable: user.userId })
      // Si falla, la tarjeta no aparece: el Inicio tiene que seguir
      // sirviendo aunque el CRM esté caído.
      .then((r) => setLista(r.oportunidades))
      .catch(() => setLista([]));
  }, [user?.userId, puede]);

  if (!lista || lista.length === 0) return null;

  const visibles = lista.slice(0, CUANTAS);
  const total = lista.reduce((t, o) => t + (o.valorEstimado ?? 0), 0);

  return (
    <Card className="border-l-4 border-l-info bg-info/[0.04]">
      <CardTitle>
        <span className="mr-1.5 inline-block align-middle text-info">
          <Icono nombre="crm" tamano={16} />
        </span>
        Mis oportunidades ({lista.length})
      </CardTitle>
      <CardDescription>
        {/* EL VALOR SOLO SI HAY ALGUNO ESTIMADO. «₡0» sobre cinco
            oportunidades sin precio cargado parece que no valen nada, y
            lo que pasa es que nadie les puso precio todavía. */}
        {plural(lista.length, "oportunidad asignada", "oportunidades asignadas")} a su nombre
        {total > 0 && <> · {colones(total)} estimados</>}.
      </CardDescription>
      <ul className="mt-3 space-y-1.5 text-sm">
        {visibles.map((o) => (
          <li key={o.id} className="flex items-baseline justify-between gap-3">
            <Link to="/crm?tab=oportunidades" className="truncate hover:underline">
              {o.titulo}
            </Link>
            <span className="shrink-0 text-xs text-text-muted">{o.cliente}</span>
          </li>
        ))}
      </ul>
      {lista.length > CUANTAS && (
        <Link
          to="/crm?tab=oportunidades"
          className="mt-3 inline-block text-sm font-semibold text-primary hover:underline"
        >
          Ver las {lista.length} →
        </Link>
      )}
    </Card>
  );
}
