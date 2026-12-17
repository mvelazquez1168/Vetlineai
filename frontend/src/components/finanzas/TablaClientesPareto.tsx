import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Card, CardDescription, CardTitle, LoadingState, Table } from "../ui";
import { colones } from "../../lib/colones";
import { plural } from "../../lib/plural";
import { FilaDeClientePareto, resultadosApi } from "../../lib/resultadosApi";

// ---------------------------------------------------------------------
// EL PARETO DE CLIENTES — punto 11 de la cola del 16/12 (el 13)
// ---------------------------------------------------------------------
//
// EL BACKEND YA ESTABA: `paretoDeClientes` y
// `GET /resultados/rentabilidad/pareto-clientes` se entregaron con la
// cola del 14/12 y **ninguna pantalla los llamaba**. Por la §12 de la
// guía, una función a la que no se llega no existe: el cálculo —con sus
// mascotas, su ticket promedio, sus líneas y su riesgo— llevaba dos días
// corriendo sin que nadie pudiera verlo.
//
// ---------------------------------------------------------------------
// POR QUÉ NO USA `TablaPareto` AUNQUE SE VEA IGUAL
// ---------------------------------------------------------------------
//
// Y esto es una decisión, no una omisión. `TablaPareto` está atada al
// tipo de un ÍTEM: cuadrante, volumen, «sin costo». Un cliente no tiene
// cuadrante ni volumen; tiene mascotas, visitas, ticket y riesgo. Forzar
// el mismo componente pediría llenar esas columnas con `null` y leer una
// tabla medio vacía.
//
// LO QUE SÍ SE COMPARTE ES LO QUE EL PEDIDO PIDE que se comparta: el
// orden de mayor a menor, las clases A/B/C con su letra y su tinte, la
// contribución, el acumulado y el 80 % resaltado en vez de recortado. Un
// cliente que ya entendió la tabla de ítems entiende esta.
//
// ---------------------------------------------------------------------
// LA ALERTA ES LO QUE VALE LA PANTALLA
// ---------------------------------------------------------------------
//
// «Cuántos clientes hacen el 80 %» es un dato. «Cuántos de esos están en
// riesgo» es una tarea, y va arriba de todo. El riesgo sale del mismo
// `clientesEnRiesgo` que usa el CRM: un cliente «en riesgo» acá y «al
// día» allá sería imposible de decidir.
// ---------------------------------------------------------------------

/** El mismo tinte que la tabla de ítems: escrito entero, no interpolado. */
const TINTE: Record<"A" | "B" | "C", string> = {
  A: "bg-success/[0.06]",
  B: "bg-warning/[0.04]",
  C: "",
};

export function TablaClientesPareto({ periodo }: { periodo: { desde: string; hasta: string } }) {
  const navegar = useNavigate();
  const [criterio, setCriterio] = useState<"ingresos" | "margen">("ingresos");
  const [datos, setDatos] = useState<{
    clientes: FilaDeClientePareto[];
    lectura: string;
    cuantos: number;
    delTotalPct: number;
    enRiesgoDelOchenta: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDatos(null);
    setError(null);
    resultadosApi
      .paretoClientes(periodo.desde, periodo.hasta, criterio)
      .then(setDatos)
      .catch((e: Error) => setError(e.message));
  }, [periodo.desde, periodo.hasta, criterio]);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Pareto de clientes</CardTitle>
          <CardDescription>
            Quiénes sostienen el ingreso de la clínica, de mayor a menor, con lo que hace falta para
            decidir a quién llamar.
          </CardDescription>
        </div>
        {/* POR INGRESOS O POR MARGEN, igual que la tabla de ítems: son dos
            preguntas distintas y el cliente que más factura no siempre es
            el que más deja. */}
        <div className="flex overflow-hidden rounded-lg border border-black/10 text-sm">
          {(["ingresos", "margen"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCriterio(c)}
              className={`px-3 py-1.5 font-medium ${
                criterio === c ? "bg-primary text-sobre-primary" : "bg-surface text-text-secondary"
              }`}
            >
              Por {c}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-4 text-sm text-error">{error}</p>}
      {!datos && !error && <LoadingState forma="tabla" cantidad={5} className="mt-4" />}

      {datos && (
        <>
          <p className="mt-3 text-sm text-text-secondary">{datos.lectura}</p>

          {/* LA ALERTA, ARRIBA DE LA TABLA. Un número de clientes es un
              dato; cuántos de ellos se están yendo es una tarea. */}
          {datos.enRiesgoDelOchenta > 0 && (
            <p className="mt-3 rounded-lg border border-error/30 bg-error/[0.08] px-3 py-2 text-sm">
              <strong>
                {plural(
                  datos.enRiesgoDelOchenta,
                  "cliente del 80 % está en riesgo",
                  "clientes del 80 % están en riesgo"
                )}
              </strong>
              : hace más del triple de su propio intervalo que no vienen. Son los que más cuesta
              perder, y el mismo criterio que usa el CRM.
            </p>
          )}

          <div className="mt-3">
            <Table<FilaDeClientePareto>
              columns={[
                { key: "posicion", header: "#", render: (f) => String(f.posicion) },
                {
                  key: "nombre",
                  header: "Cliente",
                  render: (f) => (
                    <span className="flex items-center gap-2">
                      <span className="truncate">{f.nombre}</span>
                      {f.enRiesgo && <Badge variant="error">en riesgo</Badge>}
                    </span>
                  ),
                },
                // LA LETRA ADEMÁS DEL TINTE: el color solo deja afuera a
                // quien no lo distingue.
                {
                  key: "clase",
                  header: "Clase",
                  render: (f) => <span className="font-semibold">{f.clase}</span>,
                },
                { key: "mascotas", header: "Mascotas", render: (f) => String(f.mascotas) },
                {
                  key: "visitas",
                  header: "Visitas",
                  // DÍAS CON COMPRA, no cuentas: dos cuentas del mismo día
                  // son una visita.
                  render: (f) => String(f.visitas),
                },
                { key: "ingresos", header: "Ingresos", render: (f) => colones(f.ingresos) },
                { key: "margen", header: "Margen", render: (f) => colones(f.margen) },
                {
                  key: "ticket",
                  header: "Ticket promedio",
                  render: (f) => colones(f.ticketPromedio),
                },
                {
                  key: "lineas",
                  header: "Qué consume",
                  // LO QUE CONSUME DICE LO QUE LE FALTA OFRECERLE: un
                  // cliente que solo compra alimento no vio nunca el
                  // servicio de grooming.
                  render: (f) => (f.lineas.length > 0 ? f.lineas.join(", ") : "—"),
                },
                {
                  key: "ultima",
                  header: "Última visita",
                  render: (f) =>
                    f.ultimaVisita
                      ? `${f.ultimaVisita}${
                          f.diasSinVenir !== null ? ` · hace ${f.diasSinVenir} d` : ""
                        }`
                      : "—",
                },
                {
                  key: "contribucionPct",
                  header: "Contribución",
                  render: (f) => (f.contribucionPct > 0 ? `${f.contribucionPct} %` : "—"),
                },
                {
                  key: "acumuladoPct",
                  header: "Acumulado",
                  render: (f) => `${f.acumuladoPct} %`,
                },
              ]}
              data={datos.clientes}
              rowKey={(f) => f.propietarioId}
              // EL 80 % SE RESALTA, NO SE RECORTA.
              rowClassName={(f) => TINTE[f.clase]}
              // DE LA FILA A LA FICHA: una tabla de clientes que no lleva
              // a su ficha obliga a copiar el nombre y buscarlo.
              onRowClick={(f) => navegar(`/propietarios/${f.propietarioId}`)}
              emptyMessage="No hubo ventas de clientes en el período."
            />
          </div>
        </>
      )}
    </Card>
  );
}
