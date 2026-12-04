import { useEffect, useState } from "react";
import { Button, useToast } from "../ui";
import { BuscadorCabys } from "../catalogo/BuscadorCabys";
import { migracionApi, ServicioSinCabys } from "../../lib/migracionApi";

// ---------------------------------------------------------------------
// «SERVICIOS SIN CABYS», RESUELTA ACÁ — punto 9 §3
//
// ---------------------------------------------------------------------
// LO QUE HABÍA
// ---------------------------------------------------------------------
//
// La cola listaba los servicios y ofrecía «Marcar como resuelto». Para
// resolver uno de verdad había que: ir a Inventario › Servicios, buscar
// el servicio, abrir su ficha, escribir el código, guardar, volver a
// Calidad de datos y marcar. Son **197 servicios** en Medicavet. Nadie
// lo iba a hacer.
//
// ---------------------------------------------------------------------
// EN BLOQUE, PORQUE ASÍ ES EL DATO
// ---------------------------------------------------------------------
//
// El catálogo del Banco Central tiene **un** código para «Servicios
// veterinarios para animales domésticos» y no uno por tipo de consulta:
// la consulta, la castración, la vacunación y el control van todos al
// mismo. Así que la forma natural de clasificar 197 servicios es elegir
// el código UNA vez y aplicarlo a los que correspondan.
//
// NADA VIENE MARCADO. Es la diferencia con «vacunas por asignar», donde
// el vacío significa «todas»: acá marcar todo por omisión sería
// escribir el mismo código fiscal en 197 servicios con un clic
// distraído. Hay «Marcar todos» para quien lo quiera, y es un clic
// explícito.
//
// ---------------------------------------------------------------------
// LA TARIFA VIENE DEL CATÁLOGO Y NO SE ELIGE ACÁ
// ---------------------------------------------------------------------
//
// Cada código CABYS trae su tarifa de impuesto sugerida, y es la que se
// escribe. No hay un selector de tarifa en esta pantalla a propósito:
// quien está cerrando la migración está clasificando, no decidiendo
// exenciones. Si un servicio tiene una tarifa distinta de la que sugiere
// su código, eso se cambia en la ficha del servicio —que es donde se
// mira el servicio entero— y queda dicho en la pantalla.
// ---------------------------------------------------------------------

export function ServiciosSinCabys({ alCambiar }: { alCambiar: () => void }) {
  const toast = useToast();
  const [datos, setDatos] = useState<{
    servicios: ServicioSinCabys[];
    yaClasificados: number;
  } | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [codigo, setCodigo] = useState("");
  const [tarifa, setTarifa] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const recargar = () => {
    migracionApi
      .serviciosSinCabys()
      .then(setDatos)
      .catch(() => setDatos({ servicios: [], yaClasificados: 0 }));
  };

  useEffect(recargar, []);

  if (datos === null) return <p className="text-sm text-text-muted">Cargando…</p>;

  const marcar = (id: string) =>
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const clasificar = async () => {
    setTrabajando(true);
    try {
      const r = await migracionApi.clasificarServicios(
        [...marcadas],
        codigo.trim(),
        tarifa
      );
      toast.exito(
        `${r.clasificados} servicio(s) clasificado(s)${r.descripcion ? ` como «${r.descripcion}»` : ""}.`
      );
      setMarcadas(new Set());
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo clasificar.");
    } finally {
      setTrabajando(false);
    }
  };

  const cerrarHechos = async () => {
    setTrabajando(true);
    try {
      const r = await migracionApi.cerrarServiciosYaClasificados();
      toast.exito(`${r.cerrados} fila(s) cerrada(s): esos servicios ya tenían su código.`);
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar.");
    } finally {
      setTrabajando(false);
    }
  };

  const puedeClasificar =
    marcadas.size > 0 && /^\d{13}$/.test(codigo.trim()) && !trabajando;

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">
        Digital Vet no exporta el código CABYS, que es la clasificación que Hacienda exige en cada
        línea de una factura o un tiquete electrónico. Sin él no se puede facturar
        electrónicamente, y la tarifa de impuesto del servicio queda vacía.
      </p>

      {datos.yaClasificados > 0 && (
        <div className="rounded-xl border border-black/5 bg-background p-3 text-sm">
          <p className="text-text-primary">
            <strong>{datos.yaClasificados}</strong> de estas filas corresponden a servicios que ya
            tienen su código —alguien los clasificó desde el catálogo—, así que no hay nada que
            hacer con ellas.
          </p>
          <Button variant="secondary" className="mt-2" onClick={cerrarHechos} disabled={trabajando}>
            Cerrar las {datos.yaClasificados} que ya están
          </Button>
        </div>
      )}

      {datos.servicios.length === 0 ? (
        <p className="text-sm text-success">No queda ningún servicio sin clasificar.</p>
      ) : (
        <>
          <div className="rounded-xl border border-black/5 bg-background p-3">
            <p className="text-sm font-semibold text-text-primary">
              1. El código para los servicios que marque
            </p>
            <div className="mt-2 max-w-xl">
              <BuscadorCabys
                codigo={codigo}
                etiqueta="Código CABYS del grupo"
                onElegir={(c, t) => {
                  setCodigo(c);
                  setTarifa(t);
                }}
              />
            </div>
            {tarifa && (
              <p className="mt-1 text-xs text-text-muted">
                La tarifa de impuesto <strong>{tarifa}</strong> —la que sugiere el catálogo para ese
                código— se escribe junto con el código. Si algún servicio necesita otra, se cambia
                en su ficha, en Inventario › Servicios.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-text-primary">
              2. Los servicios ({marcadas.size} de {datos.servicios.length} marcados)
            </p>
            <Button
              variant="ghost"
              onClick={() => setMarcadas(new Set(datos.servicios.map((s) => s.pendienteId)))}
            >
              Marcar todos
            </Button>
            {marcadas.size > 0 && (
              <Button variant="ghost" onClick={() => setMarcadas(new Set())}>
                Ninguno
              </Button>
            )}
          </div>

          <ul className="divide-y divide-black/5 rounded-xl border border-black/5">
            {datos.servicios.map((s) => (
              <li key={s.pendienteId} className="flex items-start gap-3 p-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  checked={marcadas.has(s.pendienteId)}
                  onChange={() => marcar(s.pendienteId)}
                  aria-label={`Marcar ${s.nombre}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-text-primary">{s.nombre}</p>
                  <p className="text-xs text-text-muted">
                    {s.codigo && <span className="font-mono">{s.codigo}</span>}
                    {s.lineaNegocio && ` · ${s.lineaNegocio}`}
                    {s.precio && ` · ₡${Number(s.precio).toLocaleString("es-CR")}`}
                    {/* SIN SERVICIO DETRÁS: pasa si alguien lo borró del
                        catálogo después de importar. Se dice, en vez de
                        mostrar una fila muda que no se puede resolver. */}
                    {!s.servicioId && " · el servicio ya no está en el catálogo"}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <Button onClick={clasificar} disabled={!puedeClasificar}>
            {trabajando
              ? "Clasificando…"
              : `Clasificar ${marcadas.size} servicio(s) con ${codigo || "…"}`}
          </Button>
          {marcadas.size > 0 && !/^\d{13}$/.test(codigo.trim()) && (
            <p className="text-xs text-text-muted">
              Falta elegir el código: búsquelo arriba por su descripción.
            </p>
          )}
        </>
      )}
    </div>
  );
}
