import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Input, Modal, Select, useToast } from "../../components/ui";
import {
  PatrocinioDeLaClinica,
  appClientePatrociniosApi,
} from "../../lib/appClienteApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// PATROCINIOS — fase 4, punto 4b.
//
// El 17b construyó el backend entero (un patrocinio aporta unidades de
// un producto para los premios de los retos, y el reporte para la marca
// sale sin un solo dato personal). Lo que faltaba era la pantalla: hasta
// hoy un patrocinio solo se podía crear llamando a la API.
//
// ---------------------------------------------------------------------
// CERRAR NO ES BORRAR
// ---------------------------------------------------------------------
//
// Cerrar un patrocinio le pone de fecha de fin el día de hoy. Las
// unidades que ya se entregaron siguen contadas, el reporte para el
// patrocinador sigue siendo el mismo, y lo que cambia es que no se
// pueden entregar más. Borrar la fila dejaría premios ya canjeados
// apuntando a un patrocinio que no existe.
//
// ---------------------------------------------------------------------
// NO SE PUEDE APORTAR MENOS DE LO YA ENTREGADO
// ---------------------------------------------------------------------
//
// Lo impone el backend y la pantalla lo dice antes: bajar las unidades
// por debajo de las usadas dejaría «quedan -3», y los premios
// entregados no se deshacen desde acá.
// ---------------------------------------------------------------------

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function estadoDe(p: PatrocinioDeLaClinica, hoy: string): {
  texto: string;
  tono: "success" | "warning" | "neutral";
} {
  const quedan = p.unidades_aportadas - p.unidades_usadas;
  if (p.hasta !== null && p.hasta < hoy) return { texto: "Cerrado", tono: "neutral" };
  if (quedan <= 0) return { texto: "Agotado", tono: "warning" };
  if (p.desde > hoy) return { texto: "Por empezar", tono: "neutral" };
  return { texto: "Vigente", tono: "success" };
}

export function AppClientePatrocinios() {
  const toast = useToast();
  const { zonaHoraria } = useAuth();
  const [datos, setDatos] = useState<Awaited<
    ReturnType<typeof appClientePatrociniosApi.lista>
  > | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState<PatrocinioDeLaClinica | null>(null);

  /**
   * QUIÉN APORTA, en un solo estado.
   *
   * El valor lleva el tipo adelante --«marca:<id>» o «proveedor:<id>»--
   * porque una marca y un proveedor pueden tener el mismo nombre, y con
   * dos selectores separados la pantalla tendría que decidir cuál gana.
   * Un solo campo, un solo valor, y el tipo viaja con él.
   */
  const [aportante, setAportante] = useState("");
  const [nuevaMarca, setNuevaMarca] = useState("");
  const [agregandoMarca, setAgregandoMarca] = useState(false);
  const [productoId, setProductoId] = useState("");
  const [unidades, setUnidades] = useState("");
  const [desde, setDesde] = useState(hoyIso());
  const [hasta, setHasta] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    void appClientePatrociniosApi
      .lista()
      .then(setDatos)
      .catch((err: Error) => toast.error(err.message));
  }, [toast]);

  useEffect(cargar, [cargar]);

  const abrirAlta = () => {
    setEditando(null);
    setAportante("");
    setNuevaMarca("");
    setProductoId("");
    setUnidades("");
    setDesde(hoyIso());
    setHasta("");
    setNota("");
    setAbierto(true);
  };

  const abrirEdicion = (p: PatrocinioDeLaClinica) => {
    setEditando(p);
    setAportante(
      p.aportante_tipo === "marca" ? `marca:${p.marca_id}` : `proveedor:${p.proveedor_id}`
    );
    setProductoId(p.producto_id);
    setUnidades(String(p.unidades_aportadas));
    setDesde(p.desde);
    setHasta(p.hasta ?? "");
    setNota(p.nota ?? "");
    setAbierto(true);
  };

  /**
   * Agrega la marca y LA DEJA ELEGIDA.
   *
   * Agregarla sin seleccionarla obliga a buscarla en la lista que uno
   * mismo acaba de llenar. La pantalla sabe cuál es: la pone.
   */
  const agregarMarca = async () => {
    const nombre = nuevaMarca.trim();
    if (nombre.length < 2) return;
    setAgregandoMarca(true);
    try {
      const creada = await appClientePatrociniosApi.crearMarca(nombre);
      const lista = await appClientePatrociniosApi.lista();
      setDatos(lista);
      setAportante(`marca:${creada.id}`);
      setNuevaMarca("");
      toast.exito(`Marca «${creada.nombre}» agregada al catálogo.`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setAgregandoMarca(false);
    }
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      if (editando) {
        await appClientePatrociniosApi.actualizar(editando.id, {
          unidades: Number(unidades),
          hasta: hasta || null,
          nota: nota || null,
        });
        toast.exito("Patrocinio actualizado.");
      } else {
        if (!aportante || !productoId || !unidades) {
          toast.error("Falta quién aporta, el producto o las unidades.");
          return;
        }
        const [tipo, id] = aportante.split(":");
        await appClientePatrociniosApi.crear({
          aportanteTipo: tipo === "marca" ? "marca" : "proveedor",
          marcaId: tipo === "marca" ? id : null,
          proveedorId: tipo === "marca" ? null : id,
          productoId,
          unidades: Number(unidades),
          desde,
          hasta: hasta || null,
          nota: nota || null,
        });
        toast.exito("Patrocinio registrado.");
      }
      setAbierto(false);
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  const cerrar = async (p: PatrocinioDeLaClinica) => {
    try {
      await appClientePatrociniosApi.actualizar(p.id, { cerrar: true });
      toast.exito("Patrocinio cerrado. Las unidades entregadas siguen contadas.");
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (!datos) return null;
  const hoy = hoyIso();

  return (
    <div className="rounded-2xl border border-black/5 bg-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-primary">Patrocinios</h2>
          <p className="mt-1 text-sm text-text-muted">
            Las marcas que aportan producto para los premios de sus retos. El reporte que se les
            entrega no lleva ningún dato de sus clientes.
          </p>
        </div>
        <Button onClick={abrirAlta}>Registrar patrocinio</Button>
      </div>

      {datos.patrocinios.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">
          Todavía no hay patrocinios. Un reto puede dar premios sin patrocinio: en ese caso el
          producto lo pone la clínica.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/5 text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="py-2 pr-3 font-semibold">Marca</th>
                <th className="py-2 pr-3 font-semibold">Producto</th>
                <th className="py-2 pr-3 font-semibold">Entregadas</th>
                <th className="py-2 pr-3 font-semibold">Quedan</th>
                <th className="py-2 pr-3 font-semibold">Vigencia</th>
                <th className="py-2 pr-3 font-semibold">Estado</th>
                <th className="py-2 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {datos.patrocinios.map((p) => {
                const estado = estadoDe(p, hoy);
                const quedan = p.unidades_aportadas - p.unidades_usadas;
                return (
                  <tr key={p.id} className="border-b border-black/5 last:border-b-0">
                    <td className="py-2.5 pr-3">
                      <span className="font-semibold">{p.aportante}</span>
                      {/* QUÉ ES, no solo cómo se llama. Sin esto, una
                          marca y un proveedor homónimos se ven igual en
                          la tabla y nadie sabe a cuál le llegó el
                          reporte. */}
                      <span className="ml-1.5 text-xs text-text-muted">
                        {p.aportante_tipo === "marca" ? "marca" : "proveedor"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">{p.producto}</td>
                    <td className="py-2.5 pr-3">
                      {p.unidades_usadas} de {p.unidades_aportadas}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">{Math.max(0, quedan)}</td>
                    <td className="py-2.5 pr-3 text-text-muted">
                      {formatearFechaCorta(p.desde, zonaHoraria)}
                      {p.hasta ? ` — ${formatearFechaCorta(p.hasta, zonaHoraria)}` : " — sin fin"}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={estado.tono}>{estado.texto}</Badge>
                    </td>
                    <td className="py-2.5">
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => abrirEdicion(p)}>
                          Editar
                        </Button>
                        {estado.texto !== "Cerrado" && (
                          <Button variant="secondary" onClick={() => void cerrar(p)}>
                            Cerrar
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={abierto}
        onClose={() => setAbierto(false)}
        title={editando ? "Editar el patrocinio" : "Registrar un patrocinio"}
      >
        <div className="space-y-4">
          {/* EL PROVEEDOR Y EL PRODUCTO NO SE CAMBIAN AL EDITAR: si ya se
              entregaron unidades, cambiar el producto convertiría premios
              ya canjeados en premios de otra cosa. */}
          {/* QUIÉN APORTA: marcas Y proveedores, diciendo cuál es cuál.
              El campo decía «Marca que aporta» y se llenaba con
              `inv_proveedores`: AgroVet del Valle es un proveedor, no una
              marca, y el catálogo Marcas se veía vacío porque es otra
              tabla. Las dos cosas pueden aportar de verdad --la marca
              que pone el producto no suele ser el proveedor que
              factura--, así que la lista lleva las dos, separadas. */}
          <div>
            <Select
              label="Quién aporta"
              value={aportante}
              onChange={(e) => setAportante(e.target.value)}
              disabled={editando !== null}
              options={[
                { value: "", label: "Elija una marca o un proveedor" },
                // EL TIPO VA EN LA ETIQUETA, no en un encabezado del
                // grupo: `SelectOption` no admite opciones
                // deshabilitadas, y un «— Marcas —» elegible es peor que
                // no tenerlo. Así además queda escrito en la opción
                // misma, que es donde se lee al elegir.
                ...datos.marcas.map((m) => ({
                  value: `marca:${m.id}`,
                  label: `${m.nombre} (marca)`,
                })),
                ...datos.proveedores.map((p) => ({
                  value: `proveedor:${p.id}`,
                  label: `${p.nombre} (proveedor)`,
                })),
              ]}
            />
            {editando === null && (
              <div className="mt-2">
                {datos.marcas.length === 0 && (
                  <p className="mb-1.5 text-xs text-text-muted">
                    El catálogo de marcas está vacío. Agregue la marca acá y queda disponible
                    también para los productos del inventario.
                  </p>
                )}
                {/* SE AGREGA DESDE ACÁ. Mandar a Inventario › Catálogos y
                    volver pierde el formulario a medio llenar, y entonces
                    nadie carga la marca: elige cualquier proveedor y el
                    dato queda mal para siempre. */}
                <div className="flex gap-2">
                  <Input
                    label="+ Agregar marca"
                    value={nuevaMarca}
                    placeholder="Nombre de la marca"
                    onChange={(e) => setNuevaMarca(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void agregarMarca();
                      }
                    }}
                  />
                  <Button
                    variant="secondary"
                    className="self-end"
                    disabled={nuevaMarca.trim().length < 2 || agregandoMarca}
                    onClick={() => void agregarMarca()}
                  >
                    {agregandoMarca ? "Agregando…" : "Agregar"}
                  </Button>
                </div>
              </div>
            )}
          </div>
          <Select
            label="Producto que aporta"
            value={productoId}
            onChange={(e) => setProductoId(e.target.value)}
            disabled={editando !== null}
            options={[
              { value: "", label: "Elija un producto" },
              ...datos.productos.map((p) => ({ value: p.id, label: p.nombre })),
            ]}
          />
          <div>
            <Input
              label="Unidades que aporta"
              type="number"
              min={editando ? editando.unidades_usadas : 1}
              value={unidades}
              onChange={(e) => setUnidades(e.target.value)}
            />
            {editando && editando.unidades_usadas > 0 && (
              <p className="mt-1 text-xs text-text-muted">
                Ya se entregaron {editando.unidades_usadas}: no puede poner menos que eso.
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Desde"
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              disabled={editando !== null}
            />
            <Input
              label="Hasta (opcional)"
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
          </div>
          <Input
            label="Nota (opcional)"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Acuerdo, contacto de la marca, lo que convenga recordar"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardar()} disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
