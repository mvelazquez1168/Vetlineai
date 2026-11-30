import { Badge, Button, Card, Input } from "../ui";
import { FiltrosDelFichero, NivelDeRiesgo } from "../../lib/propietariosApi";

// ---------------------------------------------------------------------
// LOS FILTROS DEL FICHERO DE CLIENTES — ajustes del 2026-11-30, §5.
//
// ---------------------------------------------------------------------
// LO QUE ESTE PANEL NO HACE, Y ES LO IMPORTANTE
// ---------------------------------------------------------------------
//
// No arma la regla de segmento. Manda filtros y el backend los traduce
// (`reglaDeLosFiltros`, en `routes/propietarios.routes.ts`) al motor del
// 14. Si la armara acá habría dos traducciones —una para la tabla y otra
// para la exportación— y el día que difirieran, el archivo descargado
// no coincidiría con lo que el usuario está viendo, sin ninguna señal.
//
// Por lo mismo, el botón de «guardar como segmento» no vive acá: usa la
// regla que el backend DEVOLVIÓ con la lista.
//
// ---------------------------------------------------------------------
// EL RIESGO DE ABANDONO ES EL INDICADOR DEL 14, NO UNA ETIQUETA
// ---------------------------------------------------------------------
//
// Son los cuatro niveles del 14, incluido «sin historial», que no es un
// hueco: es la respuesta cuando el cliente tiene menos de tres visitas y
// no hay un intervalo habitual con el que comparar. Decirle «bajo» a eso
// sería inventar una tranquilidad.
// ---------------------------------------------------------------------

const RIESGOS: Array<{ valor: NivelDeRiesgo; etiqueta: string; ayuda: string }> = [
  { valor: "alto", etiqueta: "Alto", ayuda: "Hace más de 3 veces su intervalo habitual que no viene." },
  { valor: "medio", etiqueta: "Medio", ayuda: "Más de 2 veces su intervalo habitual." },
  { valor: "bajo", etiqueta: "Bajo", ayuda: "Está en su ritmo." },
  {
    valor: "sin_historial",
    etiqueta: "Sin historial",
    ayuda: "Menos de tres visitas: no hay intervalo habitual con el que comparar.",
  },
];

export interface PanelFiltrosFicheroProps {
  filtros: FiltrosDelFichero;
  onCambiar: (filtros: FiltrosDelFichero) => void;
  /** La frase que el backend devolvió con la lista. */
  descripcion?: string;
  /** Cuántos clientes quedaron, para que el usuario vea el efecto. */
  total: number;
}

export function PanelFiltrosFichero({
  filtros,
  onCambiar,
  descripcion,
  total,
}: PanelFiltrosFicheroProps) {
  const poner = (cambio: Partial<FiltrosDelFichero>) => onCambiar({ ...filtros, ...cambio });

  const alternarRiesgo = (nivel: NivelDeRiesgo) => {
    const puestos = filtros.riesgo ?? [];
    const nuevos = puestos.includes(nivel)
      ? puestos.filter((n) => n !== nivel)
      : [...puestos, nivel];
    poner({ riesgo: nuevos.length > 0 ? nuevos : undefined });
  };

  const hayFiltros =
    !!filtros.ingresoDesde ||
    !!filtros.ingresoHasta ||
    !!filtros.mascotasMin ||
    !!filtros.mascotasMax ||
    !!filtros.diasSinVisitaMin ||
    !!filtros.diasSinVisitaMax ||
    (filtros.riesgo?.length ?? 0) > 0;

  return (
    <Card className="mt-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Ingresó desde"
          name="ingresoDesde"
          type="date"
          value={filtros.ingresoDesde ?? ""}
          onChange={(e) => poner({ ingresoDesde: e.target.value || undefined })}
        />
        <Input
          label="Ingresó hasta"
          name="ingresoHasta"
          type="date"
          value={filtros.ingresoHasta ?? ""}
          onChange={(e) => poner({ ingresoHasta: e.target.value || undefined })}
        />
        <div className="grid grid-cols-2 gap-2">
          <Input
            label="Mascotas (mín.)"
            name="mascotasMin"
            type="number"
            min={0}
            value={filtros.mascotasMin ?? ""}
            onChange={(e) => poner({ mascotasMin: e.target.value || undefined })}
          />
          <Input
            label="Mascotas (máx.)"
            name="mascotasMax"
            type="number"
            min={0}
            value={filtros.mascotasMax ?? ""}
            onChange={(e) => poner({ mascotasMax: e.target.value || undefined })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input
            label="Sin venir, más de"
            name="diasSinVisitaMin"
            type="number"
            min={0}
            value={filtros.diasSinVisitaMin ?? ""}
            onChange={(e) => poner({ diasSinVisitaMin: e.target.value || undefined })}
            placeholder="días"
          />
          <Input
            label="Sin venir, menos de"
            name="diasSinVisitaMax"
            type="number"
            min={0}
            value={filtros.diasSinVisitaMax ?? ""}
            onChange={(e) => poner({ diasSinVisitaMax: e.target.value || undefined })}
            placeholder="días"
          />
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs font-bold uppercase tracking-wide text-text-muted">
          Riesgo de abandono
        </p>
        <p className="mt-1 text-xs text-text-muted">
          Se compara contra el intervalo habitual de cada cliente, no contra un promedio de la
          clínica: quien viene cada cuatro meses y lleva catorce no está en la misma situación que
          quien viene una vez al año.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {RIESGOS.map((r) => {
            const puesto = (filtros.riesgo ?? []).includes(r.valor);
            return (
              <button
                key={r.valor}
                type="button"
                title={r.ayuda}
                onClick={() => alternarRiesgo(r.valor)}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  puesto
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface text-text-secondary hover:border-primary"
                }`}
              >
                {r.etiqueta}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className="text-sm text-text-muted">
          <Badge variant="info">{total}</Badge>{" "}
          {total === 1 ? "cliente" : "clientes"}
          {descripcion ? ` · ${descripcion}` : ""}
        </p>
        {hayFiltros && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onCambiar({
                // LA BÚSQUEDA POR TEXTO SOBREVIVE a «quitar los filtros»:
                // es lo que el usuario está escribiendo arriba, y
                // borrárselo al limpiar los filtros de abajo se siente
                // como un error del sistema.
                q: filtros.q,
              })
            }
          >
            Quitar los filtros
          </Button>
        )}
      </div>
    </Card>
  );
}
