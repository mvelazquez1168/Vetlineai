import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  MinimoDeBodega,
  ProductoListado,
  SugerenciaDeTraslado,
  formatearCantidad,
  inventarioApi,
} from "../../lib/inventarioApi";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card, CardDescription, CardTitle } from "../ui/Card";
import { Input } from "../ui/Input";
import { ElegirProducto } from "./ElegirProducto";
import { Select } from "../ui/Select";
import { useToast } from "../ui/Toast";

// ---------------------------------------------------------------------
// «REPONER DESDE» EN VEZ DE COMPRAR — cola C, punto 20
// ---------------------------------------------------------------------
//
// El caso, que es el de todos los martes: el quirófano se queda sin
// gasas a las tres de la tarde mientras hay cuatro paquetes en la
// farmacia, a quince metros.
//
// Con un solo mínimo por producto —comparado contra el total de la
// clínica— esa situación **no dispara nada**, porque la clínica tiene de
// sobra. Y el día que dispara, propone comprar: la respuesta equivocada.
//
// ---------------------------------------------------------------------
// LA PANTALLA DICE QUÉ HACER, NO OFRECE UN MENÚ
// ---------------------------------------------------------------------
//
// Por cada bodega corta se muestra **una** sugerencia —de dónde sacarlo
// y cuánto—, no las cuatro bodegas que podrían dar. El backend elige la
// que tiene más excedente, que es la que menos lo necesita.
//
// Y el origen **nunca queda bajo su propio mínimo**: mover de la
// farmacia hasta dejarla corta sería cambiar el problema de lugar y
// generar mañana la sugerencia inversa. Cuando el excedente no alcanza,
// se dice, y la decisión de comprar queda donde corresponde.
// ---------------------------------------------------------------------

export function ReponerDesdeOtraBodega() {
  const toast = useToast();
  const [sugerencias, setSugerencias] = useState<SugerenciaDeTraslado[]>([]);
  const [minimos, setMinimos] = useState<MinimoDeBodega[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recargar, setRecargar] = useState(0);

  // El editor del mínimo.
  const [productos, setProductos] = useState<ProductoListado[]>([]);
  const [bodegas, setBodegas] = useState<Array<{ id: string; nombre: string }>>([]);
  const [producto, setProducto] = useState("");
  const [bodega, setBodega] = useState("");
  const [valor, setValor] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    inventarioApi
      .productos({ porPagina: 100 })
      .then((r) => setProductos(r.productos))
      // La lista completa NO se usa para buscar --de eso se encarga
      // `ElegirProducto` contra el servidor-- sino para poder mostrar
      // el nombre del que ya está elegido.
      .catch(() => setProductos([]));
    inventarioApi
      .bodegas()
      .then((r) => setBodegas(r.bodegas.map((b) => ({ id: b.id, nombre: b.nombre }))))
      .catch(() => setBodegas([]));
  }, []);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    Promise.all([inventarioApi.sugerenciasTraslado(), inventarioApi.minimosBodega()])
      .then(([s, m]) => {
        if (!vivo) return;
        setSugerencias(s.sugerencias);
        setMinimos(m.minimos);
        setError(null);
      })
      // UNA FALLA NO SE DIBUJA COMO «NO HAY NADA QUE REPONER»: eso diría
      // que el inventario está bien repartido, que es una afirmación.
      .catch((e: unknown) => {
        if (vivo) setError(e instanceof Error ? e.message : "No se pudo leer el reparto.");
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [recargar]);

  const guardar = async (): Promise<void> => {
    if (!producto || !bodega) return;
    setGuardando(true);
    try {
      await inventarioApi.fijarMinimoBodega({
        productoId: producto,
        bodegaId: bodega,
        // VACÍO BORRA EL CONTROL; CERO ES «acá no hace falta tener».
        // Son dos cosas distintas y la pantalla las distingue.
        minimo: valor.trim() === "" ? null : Number(valor),
      });
      toast.exito(valor.trim() === "" ? "Se dejó de controlar." : "Mínimo guardado.");
      setValor("");
      setRecargar((n) => n + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el mínimo.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      <Card>
        <CardTitle>Reponer desde otra bodega</CardTitle>
        <CardDescription>
          Lo que falta en un lugar y sobra en otro: se traslada, no se compra. El origen nunca queda
          por debajo de su propio mínimo.
        </CardDescription>

        {error && <p className="mt-3 text-sm text-error">{error}</p>}

        {!error && !cargando && sugerencias.length === 0 && (
          <p className="mt-3 text-sm text-text-muted">
            {minimos.length === 0
              ? "Todavía no hay ningún mínimo por bodega definido. Abajo se fijan."
              : "Nada que reponer: todas las bodegas con mínimo están por encima."}
          </p>
        )}

        {sugerencias.length > 0 && (
          <ul className="mt-3 space-y-3">
            {sugerencias.map((s) => (
              <li
                key={`${s.productoId}-${s.destinoId}`}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-black/10 p-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-text-primary">{s.producto}</p>
                  <p className="mt-0.5 text-sm text-text-primary">
                    Mover <strong>{formatearCantidad(s.sugerido)} {s.unidadBase}</strong> de{" "}
                    <strong>{s.origen}</strong> a <strong>{s.destino}</strong>
                  </p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    {s.destino} tiene {formatearCantidad(s.existenciaDestino)} y su mínimo es{" "}
                    {formatearCantidad(s.minimoDestino)} · {s.origen} tiene{" "}
                    {formatearCantidad(s.existenciaOrigen)} con mínimo{" "}
                    {formatearCantidad(s.minimoOrigen)}
                  </p>
                  {/* CUANDO EL EXCEDENTE NO ALCANZA SE DICE, en vez de
                      sugerir un traslado que no resuelve el problema. */}
                  {!s.alcanzaSolo && (
                    <p className="mt-1 text-xs text-warning">
                      Con eso no alcanza: faltan {formatearCantidad(s.falta)} y{" "}
                      {s.origen} solo puede dar {formatearCantidad(s.sugerido)}. El resto hay que
                      comprarlo.
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={s.alcanzaSolo ? "info" : "warning"}>
                    faltan {formatearCantidad(s.falta)}
                  </Badge>
                  {/* EL BOTÓN LLEVA AL TRASLADO con todo cargado. No lo
                      hace solo: mover inventario es una decisión de
                      alguien, y además hay que elegir el lote. */}
                  <Link
                    to={`/inventario/movimientos?movimiento=traslado&producto=${s.productoId}&origen=${s.origenId}&destino=${s.destinoId}&cantidad=${s.sugerido}`}
                  >
                    <Button variant="secondary">Trasladar</Button>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle>Cuánto tiene que haber en cada bodega</CardTitle>
        <CardDescription>
          Este mínimo es por bodega y decide un <strong>traslado</strong>. El mínimo del producto —el
          de su ficha— es el total de la clínica y decide una <strong>compra</strong>: son dos cosas
          distintas y hacen falta las dos.
        </CardDescription>

        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          {/* CON BUSCADOR CONTRA EL SERVIDOR, no una lista de cien.
              DEFECTO DEL 2026-12-24: era un `Select` con los primeros 100
              productos; en Medicavet, que tiene 1 409, los otros 1 309 no
              se podían elegir. Es el mismo `ElegirProducto` del kárdex y
              de los movimientos. */}
          <div className="sm:col-span-2">
            <ElegirProducto
              productos={productos}
              valor={producto}
              onElegir={setProducto}
              recuerdo="reponer-producto"
            />
          </div>
          <Select
            label="Bodega"
            value={bodega}
            onChange={(e) => setBodega(e.target.value)}
            placeholder="Elija la bodega"
            options={bodegas.map((b) => ({ value: b.id, label: b.nombre }))}
          />
          <Input
            label="Mínimo (en unidad base)"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="vacío = no controlar"
          />
          <div className="flex items-end">
            <Button onClick={() => void guardar()} disabled={guardando || !producto || !bodega}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </div>

        {minimos.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                  <th className="py-2">Bodega</th>
                  <th className="py-2">Producto</th>
                  <th className="py-2 text-right">Mínimo</th>
                  <th className="py-2 text-right">Hay</th>
                </tr>
              </thead>
              <tbody>
                {minimos.map((m) => {
                  const corto = Number(m.existencia) < Number(m.minimo);
                  return (
                    <tr key={`${m.productoId}-${m.bodegaId}`} className="border-b border-black/5">
                      <td className="py-2">{m.bodega}</td>
                      <td className="py-2">{m.producto}</td>
                      <td className="py-2 text-right tabular-nums">
                        {formatearCantidad(m.minimo)} {m.unidadBase}
                      </td>
                      <td
                        className={`py-2 text-right tabular-nums ${corto ? "font-semibold text-error" : ""}`}
                      >
                        {formatearCantidad(m.existencia)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
