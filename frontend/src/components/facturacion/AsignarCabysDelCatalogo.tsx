import { useEffect, useState } from "react";
import { Button, useToast } from "../ui";
import { BuscadorCabys } from "../catalogo/BuscadorCabys";
import { facturacionCrApi, ItemSinCabys } from "../../lib/facturacionCrApi";

// ---------------------------------------------------------------------
// ASIGNAR EL CABYS SIN SALIR DEL COBRO — punto 3 de caja
// ---------------------------------------------------------------------
//
// Pedido de Medicavet: «si un producto o servicio no tiene CABYS, la
// pantalla debe permitir asignárselo ahí mismo, y el código queda
// guardado en el catálogo —no solo en esa factura—. Hoy hay que abandonar
// el cobro, ir al catálogo y volver, con el cliente esperando».
//
// EL CÓDIGO VA AL CATÁLOGO. Ponerlo solo en la línea del comprobante
// arregla esa factura y deja la próxima igual de rota. Por eso este panel
// no toca las líneas de la factura: escribe en `inv_servicios` /
// `inv_productos`, y la factura toma el código de ahí.
//
// VIENE PLEGADO. Quien está cobrando y tiene todo clasificado no
// necesita ver nada; lo único que aparece es el número, y solo si hay
// algo que falta.
//
// NADA VIENE MARCADO, y es a propósito: es el mismo criterio que la cola
// de servicios sin CABYS. Marcar todo por omisión sería escribir el mismo
// código fiscal en decenas de ítems con un clic distraído. Hay «marcar
// todos» y es un clic explícito.
// ---------------------------------------------------------------------

export function AsignarCabysDelCatalogo({ alCambiar }: { alCambiar?: () => void }) {
  const toast = useToast();
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<{ items: ItemSinCabys[]; total: number } | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [codigo, setCodigo] = useState("");
  const [tarifa, setTarifa] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const recargar = (q: string) => {
    facturacionCrApi
      .itemsSinCabys(q)
      .then(setDatos)
      // Que no cargue no puede trabar la emisión: es un panel de ayuda.
      .catch(() => setDatos({ items: [], total: 0 }));
  };

  useEffect(() => recargar(""), []);

  if (!datos || datos.total === 0) return null;

  const clave = (i: ItemSinCabys) => `${i.clase}:${i.id}`;

  const asignar = async () => {
    const elegidos = datos.items.filter((i) => marcados.has(clave(i)));
    if (elegidos.length === 0 || codigo.trim() === "") return;
    setTrabajando(true);
    try {
      const r = await facturacionCrApi.asignarCabys({
        items: elegidos.map((i) => ({ clase: i.clase, id: i.id })),
        codigoCabys: codigo,
        codigoTarifaIva: tarifa,
      });
      toast.exito(
        `${r.asignados} ${r.asignados === 1 ? "ítem clasificado" : "ítems clasificados"} en el ` +
          `catálogo${r.descripcion ? ` como «${r.descripcion}»` : ""}` +
          `${r.tarifa ? `, con tarifa ${r.tarifa}` : ""}.`
      );
      setMarcados(new Set());
      setCodigo("");
      setTarifa(null);
      recargar(busqueda);
      alCambiar?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo asignar el código.");
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <div className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        onClick={() => setAbierto((v) => !v)}
      >
        <span>
          <strong>
            {datos.total}{" "}
            {datos.total === 1
              ? "producto o servicio no se puede facturar"
              : "productos o servicios no se pueden facturar"}
            .
          </strong>{" "}
          <span className="text-text-muted">
            Les falta el código CABYS o su tarifa de IVA. Se pueden asignar acá mismo, sin salir de
            esta pantalla, y queda guardado en el catálogo.
          </span>
        </span>
        <span className="ml-3 shrink-0 font-semibold text-primary-texto underline">
          {abierto ? "Ocultar" : "Asignarlos"}
        </span>
      </button>

      {abierto && (
        <div className="mt-3 space-y-3 border-t border-warning/30 pt-3">
          <input
            className="w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            placeholder="Buscar por nombre o código del ítem…"
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              recargar(e.target.value);
            }}
          />

          <div className="max-h-64 overflow-y-auto rounded-lg border border-black/5 bg-surface">
            {datos.items.length === 0 && (
              <p className="p-3 text-sm text-text-muted">
                Ningún ítem sin clasificar dice «{busqueda}».
              </p>
            )}
            {datos.items.map((i) => (
              <label
                key={clave(i)}
                className="flex cursor-pointer items-start gap-2 border-b border-black/5 px-3 py-2 last:border-b-0"
              >
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={marcados.has(clave(i))}
                  onChange={(e) => {
                    const s = new Set(marcados);
                    if (e.target.checked) s.add(clave(i));
                    else s.delete(clave(i));
                    setMarcados(s);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-text-primary">{i.nombre}</span>
                  <span className="ml-2 text-xs text-text-muted">
                    {i.clase}
                    {i.codigo ? ` · ${i.codigo}` : ""}
                    {i.usos > 0
                      ? ` · se cobró ${i.usos} ${i.usos === 1 ? "vez" : "veces"} en 90 días`
                      : " · no se cobró en 90 días"}
                  </span>
                  <span className="block text-xs text-warning">
                    {i.falta === "ambos"
                      ? "sin código CABYS y sin tarifa de IVA"
                      : i.falta === "cabys"
                        ? "sin código CABYS"
                        : `con código ${i.codigoCabys} y sin tarifa de IVA`}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="text-xs font-semibold text-primary-texto underline"
              onClick={() => setMarcados(new Set(datos.items.map(clave)))}
            >
              Marcar los {datos.items.length} de la lista
            </button>
            {marcados.size > 0 && (
              <button
                type="button"
                className="text-xs text-text-muted underline"
                onClick={() => setMarcados(new Set())}
              >
                Quitar la marca
              </button>
            )}
          </div>

          {/* EL MISMO BUSCADOR QUE EL CATÁLOGO Y QUE LA LÍNEA DEL
              COMPROBANTE. La tarifa viene con el código: el IVA viaja con
              el CABYS y no se elige aparte. */}
          <BuscadorCabys
            codigo={codigo}
            onElegir={(c, t) => {
              setCodigo(c);
              setTarifa(t ?? null);
            }}
          />

          <div className="flex items-center gap-3">
            <Button
              disabled={trabajando || marcados.size === 0 || codigo.trim() === ""}
              onClick={() => void asignar()}
            >
              {marcados.size === 1
                ? "Asignar a 1 ítem"
                : `Asignar a ${marcados.size} ítems`}
            </Button>
            <p className="text-xs text-text-muted">
              Se guarda en el catálogo, no solo en esta factura.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
