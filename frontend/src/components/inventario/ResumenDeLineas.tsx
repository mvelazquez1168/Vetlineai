import { colones } from "../../lib/colones";
import { plural } from "../../lib/plural";
import { LineaConImporte, totalDeLineas } from "../../lib/totalDeLineas";

// ---------------------------------------------------------------------
// EL TOTAL DE LAS LÍNEAS, ARRIBA — punto 6 de la cola del 14/12
// ---------------------------------------------------------------------
//
// «El total (unidades y monto) visible arriba o junto al botón, sin
// bajar.» Con quince líneas cargadas de un tiquete, el total al pie
// queda fuera de la pantalla justo cuando hace falta: al apretar
// «Registrar la compra».
//
// Está acá y no copiado en cada pantalla porque el pedido termina con
// «lo mismo en órdenes de compra, toma física, presupuestos y
// traslados»: cinco copias del mismo cálculo son cinco oportunidades de
// que una sume distinto.
//
// La aritmetica vive en `lib/totalDeLineas.ts`, sin JSX, para que
// el verificador pueda EJECUTARLA con numeros reales.
//
// LAS UNIDADES NO SE SUMAN AL MONTO. Son dos cuentas distintas y se
// muestran separadas: «12 unidades · ₡84 500». Un solo número no dice
// si son doce cajas caras o cien jeringas baratas.
// ---------------------------------------------------------------------

export function ResumenDeLineas({
  lineas,
  className,
}: {
  lineas: LineaConImporte[];
  className?: string;
}) {
  if (lineas.length === 0) return null;
  const { unidades, monto, conCosto } = totalDeLineas(lineas);
  const faltanCostos = lineas.some((l) => l.costo !== undefined) && conCosto < lineas.length;
  return (
    <div
      className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg border border-black/5 bg-black/[0.02] px-3 py-2 ${
        className ?? ""
      }`}
    >
      <span className="text-sm text-text-secondary">
        {plural(lineas.length, "línea", "líneas")}
      </span>
      <span className="text-sm font-semibold text-text-primary">
        {plural(unidades, "unidad", "unidades")}
        {conCosto > 0 && <> · {colones(monto)}</>}
      </span>
      {faltanCostos && (
        // SE DICE QUE EL TOTAL ESTÁ INCOMPLETO. Un monto que suma solo
        // parte de las líneas y no lo avisa es peor que no mostrarlo:
        // parece el total y no lo es.
        <span className="w-full text-xs text-warning">
          El monto suma solo las líneas que ya tienen costo.
        </span>
      )}
    </div>
  );
}
