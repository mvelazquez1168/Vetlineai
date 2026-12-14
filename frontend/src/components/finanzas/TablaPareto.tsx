import { ReactNode } from "react";
import { Table } from "../ui";
import { Badge } from "../ui/Badge";
import { PastillaCuadrante } from "../ui/PastillaCuadrante";
import { colones } from "../../lib/colones";
import { plural } from "../../lib/plural";
import { RespuestaItems } from "../../lib/resultadosApi";

// ---------------------------------------------------------------------
// LA TABLA PARETO — puntos 11, 12 y 13 de la cola del 14 de diciembre
// ---------------------------------------------------------------------
//
// Un solo componente para las tres tablas que el BACKLOG pide: el Pareto
// de productos, el de rentabilidad por ítem y el de clientes. La razón
// está escrita en el propio pedido y no la invento acá: «dos tablas que
// se ven y funcionan distinto para el mismo tipo de pregunta son dos
// pantallas que hay que aprender por separado».
//
// ---------------------------------------------------------------------
// QUÉ RESUELVE, Y QUÉ ESTABA MAL
// ---------------------------------------------------------------------
//
// Hasta el 14 de diciembre el Pareto era un gráfico de quince barras
// sobre una lista que el backend ya había cortado en el 80 %, calculada
// solo por margen y sin los ítems de margen cero o negativo. De 412
// ítems se veían 15, elegidos por un criterio que no se podía cambiar.
//
// La tabla no es un complemento del gráfico: es lo que faltaba. El
// gráfico queda como complemento chico.
//
// ---------------------------------------------------------------------
// LAS DECISIONES DE ESTA TABLA
// ---------------------------------------------------------------------
//
//  · **El 80 % se resalta, no se recorta.** La clase A lleva un tinte y
//    el resto no, así que se ve dónde termina el ochenta sin perder de
//    vista lo que viene después.
//  · **Las clases tienen color Y letra.** A, B y C con su tinte: el
//    color solo deja afuera a quien no lo distingue.
//  · **Nada de textos largos adentro.** Un ítem sin costo muestra
//    «incompleto» como pastilla, no un párrafo. El pedido lo dice
//    expresamente, y una celda con tres renglones rompe la tabla.
//  · **El cuadrante viene del mismo mapa que la matriz**
//    (`coloresDeCuadrante`), no de un segundo mapa que hoy coincide.
// ---------------------------------------------------------------------

/**
 * La fila, tal como la arma `finanzas/rentabilidad.ts`.
 *
 * SE DERIVA DEL TIPO DE LA API, no se vuelve a escribir. La primera
 * versión de este archivo la declaraba a mano con las nueve columnas que
 * la tabla usaba, y el día que el backend agregó cinco más --precio,
 * costo, margen unitario, costo real-- el componente no las conocía. Una
 * copia de un tipo es un tipo que un día no coincide, y acá la
 * divergencia aparece como un error de compilación en la pantalla y no en
 * el componente, que es el lugar equivocado para enterarse.
 */
export type FilaDePareto = RespuestaItems["pareto"]["items"][number];

/**
 * El tinte de cada clase.
 *
 * Escrito entero y no con `${}`: Tailwind lee el código como texto y una
 * clase armada por interpolación no se genera. No falla, no avisa, no se
 * ve. Es la misma trampa de `coloresDeCuadrante`.
 */
const TINTE: Record<"A" | "B" | "C", string> = {
  A: "bg-success/[0.06]",
  B: "bg-warning/[0.04]",
  C: "",
};

export interface TablaParetoProps {
  filas: FilaDePareto[];
  /** La lectura de una línea que arma el backend. */
  lectura: string;
  criterio: "margen" | "ingresos";
  alCambiarCriterio: (c: "margen" | "ingresos") => void;
  /** Los nombres de los cuadrantes, del backend. Sin ellos se muestra la clave. */
  nombresDeCuadrante?: Record<string, string>;
  /** Qué hacer al tocar una fila. Sin esto, las filas no son clicables. */
  alElegir?: (fila: FilaDePareto) => void;
  /** Columnas extra, después de las comunes. Para la tabla por ítem. */
  columnasExtra?: Array<{
    key: string;
    header: string;
    render: (f: FilaDePareto) => ReactNode;
  }>;
  /** Cuántas filas se muestran antes de «ver todas». */
  tope?: number;
}

export function TablaPareto({
  filas,
  lectura,
  criterio,
  alCambiarCriterio,
  nombresDeCuadrante,
  alElegir,
  columnasExtra,
  tope,
}: TablaParetoProps) {
  const visibles = tope ? filas.slice(0, tope) : filas;
  const sinCosto = filas.filter((f) => f.sinCosto).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-secondary">{lectura}</p>
        {/* EL SELECTOR POR INGRESOS O POR MARGEN. No existía: el Pareto
            contestaba solo «¿quién me deja más margen?», y «¿quién me
            trae más plata?» es la otra mitad de la pregunta. */}
        <div className="flex overflow-hidden rounded-lg border border-black/10 text-sm">
          {(["margen", "ingresos"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => alCambiarCriterio(c)}
              className={`px-3 py-1.5 font-medium ${
                criterio === c
                  ? "bg-primary text-sobre-primary"
                  : "bg-surface text-text-secondary"
              }`}
            >
              Por {c}
            </button>
          ))}
        </div>
      </div>

      {/* UN SOLO AVISO ARRIBA resume lo que falta en general, en vez de
          repetir la explicación en cada celda. El pedido lo pide así. */}
      {sinCosto > 0 && (
        <p className="rounded-lg border border-warning/30 bg-warning/[0.08] px-3 py-2 text-sm">
          {plural(sinCosto, "ítem no tiene", "ítems no tienen")} costo cargado: su margen aparece
          más alto de lo que es. Las filas marcadas «incompleto» son esas.
        </p>
      )}

      <Table<FilaDePareto>
        columns={[
          { key: "posicion", header: "#", render: (f) => String(f.posicion) },
          {
            key: "nombre",
            header: "Ítem",
            render: (f) => (
              <span className="flex items-center gap-2">
                <span className="truncate">{f.nombre}</span>
                {/* «INCOMPLETO» COMO PASTILLA, no como párrafo: una celda
                    con tres renglones de explicación rompe la tabla. */}
                {f.sinCosto && <Badge variant="warning">incompleto</Badge>}
              </span>
            ),
          },
          {
            key: "clase",
            header: "Clase",
            // LA LETRA ADEMÁS DEL COLOR. El tinte de la fila dice dónde
            // termina el 80 %; la letra lo dice para quien no ve el tinte.
            render: (f) => <span className="font-semibold">{f.clase}</span>,
          },
          {
            key: "cuadrante",
            header: "Cuadrante",
            render: (f) => (
              <PastillaCuadrante
                clave={f.cuadrante}
                nombre={f.cuadrante ? nombresDeCuadrante?.[f.cuadrante] : undefined}
              />
            ),
          },
          { key: "volumen", header: "Volumen", render: (f) => String(f.volumen) },
          { key: "ingresos", header: "Ingresos", render: (f) => colones(f.ingresos) },
          { key: "margen", header: "Margen", render: (f) => colones(f.margen) },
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
          ...(columnasExtra ?? []),
        ]}
        data={visibles}
        rowKey={(f) => `${f.tipo}-${f.id ?? f.nombre}`}
        // EL 80 % SE RESALTA, NO SE RECORTA: así se ve dónde termina sin
        // perder de vista lo que viene después.
        rowClassName={(f) => TINTE[f.clase]}
        onRowClick={alElegir}
        emptyMessage="No hubo ventas en el período."
      />

      {tope && filas.length > tope && (
        <p className="text-sm text-text-muted">
          Se muestran {tope} de {filas.length}.
        </p>
      )}
    </div>
  );
}
