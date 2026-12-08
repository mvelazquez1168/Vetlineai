import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  CardDescription,
  CardTitle,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { inventarioApi, type Bodega } from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// EXISTENCIAS POR PRODUCTO, LOTE A LOTE
// ---------------------------------------------------------------------
//
// El grupo «Existencias» abría en **Bodegas**, que dice «136 producto(s)
// · 9 714 unidades» y nada más. La pregunta que se hace en una clínica
// es la contraria y es por producto: «¿cuánto me queda de esto, en qué
// lote y cuándo vence?». Esa respuesta estaba solo en la ficha de cada
// producto, de a uno: para contestar «¿hay amoxicilina?» había que
// buscar el producto, abrirlo y leer.
//
// ---------------------------------------------------------------------
// POR QUÉ NO ES EL CATÁLOGO OTRA VEZ
// ---------------------------------------------------------------------
//
// El catálogo lista productos con su existencia **total** y sirve para
// administrar el producto: su precio, su CABYS, su mínimo. Esta pantalla
// no administra nada: muestra **dónde está** cada unidad —qué lote, qué
// bodega, qué vencimiento— y no tiene un solo botón que escriba.
//
// Las cantidades vienen de `inv_lotes`, que es donde las mantiene el
// trigger desde los movimientos. Esta pantalla **no suma nada**: si
// sumara por su cuenta, podría decir un número distinto al del catálogo
// y al del kárdex, y entonces no se le podría creer a ninguno de los
// tres.
// ---------------------------------------------------------------------

interface LoteDelProducto {
  id: string;
  codigo: string | null;
  cantidad: string;
  vencimiento: string | null;
  bodega: string | null;
}

interface FilaExistencia {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  unidad_base: string;
  minimo: string | null;
  requiere_refrigeracion: boolean;
  es_controlado: boolean;
  existencia: string;
  lotes: LoteDelProducto[];
}

function fechaCorta(valor: string | null): string {
  if (!valor) return "sin vencimiento";
  const d = new Date(valor);
  return Number.isNaN(d.getTime())
    ? valor
    : d.toLocaleDateString("es-CR", { day: "2-digit", month: "short", year: "numeric" });
}

/** Cuántos días faltan. Negativo = ya venció. */
function diasHasta(valor: string | null): number | null {
  if (!valor) return null;
  const d = new Date(valor).getTime();
  if (Number.isNaN(d)) return null;
  return Math.round((d - Date.now()) / 86400000);
}

export default function ExistenciasPorProducto() {
  const toast = useToast();
  const [filas, setFilas] = useState<FilaExistencia[]>([]);
  const [bodegas, setBodegas] = useState<Bodega[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [bodega, setBodega] = useState("");
  const [soloConExistencia, setSoloConExistencia] = useState(true);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [unidades, setUnidades] = useState(0);

  useEffect(() => {
    inventarioApi
      .bodegas()
      .then((r) => setBodegas(r.bodegas))
      .catch(() => setBodegas([]));
  }, []);

  // SE PIDE AL SERVIDOR CON EL FILTRO PUESTO, y no se filtra en la
  // pantalla: el filtro de bodega cambia la CANTIDAD de cada lote, no
  // solo qué filas se ven. Filtrarlo acá mostraría la existencia total
  // con el nombre de una bodega al lado.
  useEffect(() => {
    const t = setTimeout(() => {
      setCargando(true);
      inventarioApi
        .existenciasPorProducto({
          q: busqueda.trim() || undefined,
          bodega: bodega || undefined,
          soloConExistencia,
        })
        .then((r) => {
          setFilas(r.productos);
          setUnidades(r.unidades);
        })
        .catch((err) => toast.error((err as Error).message))
        .finally(() => setCargando(false));
    }, 300);
    return () => clearTimeout(t);
  }, [busqueda, bodega, soloConExistencia]);

  const bajoMinimo = useMemo(
    () => filas.filter((f) => f.minimo !== null && Number(f.existencia) < Number(f.minimo)).length,
    [filas]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Existencias por producto"
        subtitulo="Cuánto queda de cada producto, en qué lote, en qué bodega y cuándo vence. Esta pantalla solo mira: no mueve stock."
        icono="ajustes"
        modulo="inventario"
      />

      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label="Buscar"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="nombre o código"
          />
          <Select
            label="Bodega"
            value={bodega}
            onChange={(e) => setBodega(e.target.value)}
            options={[
              { value: "", label: "Todas las bodegas" },
              ...bodegas.map((b) => ({ value: b.id, label: b.nombre })),
            ]}
          />
          <label className="flex items-end gap-2 pb-2 text-sm text-text-muted">
            <input
              type="checkbox"
              checked={soloConExistencia}
              onChange={(e) => setSoloConExistencia(e.target.checked)}
              className="h-4 w-4 rounded border-black/20"
            />
            Solo lo que tiene existencia
          </label>
        </div>
        <p className="mt-3 text-sm text-text-muted">
          <strong className="text-text-primary">{filas.length}</strong> producto(s) ·{" "}
          <strong className="text-text-primary">{unidades.toLocaleString("es-CR")}</strong> unidades
          {bajoMinimo > 0 ? (
            <>
              {" · "}
              <span className="font-semibold text-error">{bajoMinimo} bajo el mínimo</span>
            </>
          ) : null}
        </p>
      </Card>

      {cargando ? (
        <LoadingState forma="tabla" />
      ) : filas.length === 0 ? (
        <Card>
          <p className="text-sm text-text-muted">
            {busqueda
              ? `Ningún producto coincide con «${busqueda}».`
              : soloConExistencia
                ? "Ningún producto tiene existencia. Quite el filtro para ver el catálogo completo."
                : "No hay productos cargados."}
          </p>
        </Card>
      ) : (
        <Card>
          <Table<FilaExistencia>
            data={filas}
            rowKey={(f) => f.id}
            columns={[
              {
                key: "nombre",
                header: "Producto",
                render: (f) => (
                  <div>
                    <Link
                      to={`/inventario/productos/${f.id}`}
                      className="font-medium text-text-primary hover:underline"
                    >
                      {f.nombre}
                    </Link>
                    <p className="text-xs text-text-muted">
                      {f.codigo}
                      {f.categoria ? ` · ${f.categoria}` : ""}
                      {f.requiere_refrigeracion ? " · frío" : ""}
                      {f.es_controlado ? " · controlado" : ""}
                    </p>
                  </div>
                ),
              },
              {
                key: "existencia",
                header: "Existencia",
                className: "text-right",
                render: (f) => {
                  const falta = f.minimo !== null && Number(f.existencia) < Number(f.minimo);
                  return (
                    <span className={falta ? "font-semibold text-error" : "font-medium"}>
                      {Number(f.existencia).toLocaleString("es-CR")} {f.unidad_base}
                      {falta ? (
                        <span className="block text-xs font-normal">mínimo {f.minimo}</span>
                      ) : null}
                    </span>
                  );
                },
              },
              {
                key: "lotes",
                header: "Lotes",
                render: (f) =>
                  f.lotes.length === 0 ? (
                    <span className="text-xs text-text-muted">sin lotes con existencia</span>
                  ) : (
                    <div>
                      <button
                        type="button"
                        className="text-xs font-semibold text-accent hover:underline"
                        onClick={() => setAbierto(abierto === f.id ? null : f.id)}
                      >
                        {abierto === f.id ? "Ocultar" : `${f.lotes.length} lote(s) — ver`}
                      </button>
                      {abierto === f.id && (
                        <div className="mt-2 space-y-1">
                          {f.lotes.map((l) => {
                            const d = diasHasta(l.vencimiento);
                            return (
                              <div
                                key={l.id}
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-black/10 px-2 py-1 text-xs"
                              >
                                <span className="font-medium text-text-primary">
                                  Lote {l.codigo ?? "sin código"}
                                </span>
                                <span className="text-text-muted">{l.bodega ?? "sin bodega"}</span>
                                <span className={d !== null && d < 0 ? "text-error" : "text-text-muted"}>
                                  {fechaCorta(l.vencimiento)}
                                  {d !== null && d < 0 ? " · vencido" : ""}
                                </span>
                                <span className="font-semibold text-text-primary">
                                  {Number(l.cantidad).toLocaleString("es-CR")} {f.unidad_base}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ),
              },
              {
                key: "vence",
                header: "Vence primero",
                render: (f) => {
                  const primero = f.lotes[0] ?? null;
                  if (!primero) return <span className="text-xs text-text-muted">—</span>;
                  const d = diasHasta(primero.vencimiento);
                  return (
                    <Badge
                      variant={
                        d === null ? "neutral" : d < 0 ? "error" : d <= 60 ? "warning" : "success"
                      }
                    >
                      {fechaCorta(primero.vencimiento)}
                      {d !== null && d < 0 ? " · vencido" : ""}
                    </Badge>
                  );
                },
              },
            ]}
          />
        </Card>
      )}

      <Card>
        <CardTitle>Para mover stock</CardTitle>
        <CardDescription>
          Esta pantalla no escribe nada. Una entrada, una salida, un ajuste o un traslado entre
          bodegas se registran en <strong>Inventario › Movimientos</strong>, y la historia de un
          producto se lee en <strong>Kárdex</strong>.
        </CardDescription>
      </Card>
    </div>
  );
}
