import { plural } from "../../lib/plural";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Icono,
  Input,
  LoadingState,
  Modal,
  Select,
  useToast,
  PageHeader,
} from "../../components/ui";
import {
  FilaPrecioMasivo,
  ItemListaPrecio,
  ListaPrecio,
  formatearMonto,
  inventarioApi,
} from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// LISTAS DE PRECIO — prompt 06, sección 2.
//
// Tres cosas en una pantalla porque son el mismo trabajo: ver qué
// listas hay, poner el precio de la lista ítem por ítem, y subir o
// bajar un conjunto por porcentaje.
//
// LA TABLA MUESTRA TODO LO VENDIBLE, no solo lo que la lista cubre. Una
// lista que solo muestra sus propios ítems esconde justamente lo que se
// está por revisar: qué quedó afuera. La columna «Precio de la lista»
// vacía significa "a precio base", y se dice con palabras.
//
// LA ACTUALIZACIÓN MASIVA NO APLICA SIN VISTA PREVIA. El botón de
// aplicar aparece recién cuando hay una previa en pantalla, y si se
// cambia cualquier parámetro la previa se descarta: autorizar un
// porcentaje y aplicar otro sería peor que no tener previa.
// ---------------------------------------------------------------------

const REDONDEOS = [
  { value: "colon", label: "Al colón" },
  { value: "cinco", label: "A los 5 colones" },
  { value: "decena", label: "A la decena" },
  { value: "ninguno", label: "Sin redondear" },
];

export function ListasPrecio() {
  // NUNCA SE PIERDEN DATOS AL SALIR (guia §4.7). El `ref` va en el
  // contenedor del formulario; lo marcado con `data-sin-guardar="no"`
  // —filtros y buscadores— no cuenta como cambio.
  const { ref: refSucio, hayCambios: hayCambiosSinGuardar } = useFormularioSucio();
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({
    hayCambios: hayCambiosSinGuardar,
  });

  const toast = useToast();
  const [listas, setListas] = useState<ListaPrecio[]>([]);
  const [elegida, setElegida] = useState<string>("");
  const [items, setItems] = useState<ItemListaPrecio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [filtro, setFiltro] = useState("");

  const [creando, setCreando] = useState(false);
  const [nueva, setNueva] = useState({
    codigo: "",
    nombre: "",
    vigenteDesde: "",
    vigenteHasta: "",
  });

  // La actualización masiva. `previa` en null = todavía no se miró.
  const [masiva, setMasiva] = useState(false);
  const [alcance, setAlcance] = useState({
    destino: "base" as "base" | "lista",
    porcentaje: "10",
    incluirProductos: true,
    incluirServicios: true,
    redondeo: "colon",
    // LO NUEVO DEL PUNTO 21.
    soloDeLaLista: false,
    // EL MARGEN MINIMO ARRANCA VACIO, que significa «sin proteccion».
    // No arranca en un numero porque no hay un minimo universal: el de
    // una clinica no es el de otra, e inventarlo seria bloquear
    // operaciones legitimas el primer dia.
    margenMinimo: "",
  });
  /**
   * LOS ITEMS ELEGIDOS A MANO. Cuando hay alguno, manda la seleccion y
   * los filtros no se usan: es lo que hace falta para «a estos ocho, un
   * 15%», que con filtros no se puede expresar.
   */
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [previa, setPrevia] = useState<{
    filas: FilaPrecioMasivo[];
    cuantos: number;
    sinPrecio: number;
    bloqueadas: number;
    sinCosto: number;
  } | null>(null);

  const recargarListas = async () => {
    const r = await inventarioApi.listasPrecio();
    setListas(r.listas);
    if (r.listas.length > 0 && !r.listas.some((l) => l.id === elegida)) {
      setElegida(r.listas[0].id);
    }
    return r.listas;
  };

  useEffect(() => {
    recargarListas()
      .catch((err) => toast.error((err as Error).message))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    if (!elegida) {
      setItems([]);
      return;
    }
    inventarioApi
      .itemsListaPrecio(elegida)
      .then((r) => setItems(r.items))
      .catch((err) => toast.error((err as Error).message));
  }, [elegida]);

  const lista = listas.find((l) => l.id === elegida);

  const visibles = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    return q ? items.filter((i) => i.etiqueta.toLowerCase().includes(q)) : items;
  }, [items, filtro]);

  const conPrecioPropio = items.filter((i) => i.precioLista !== null).length;

  const crear = async () => {
    setOcupado(true);
    try {
      const r = await inventarioApi.crearListaPrecio(nueva);
      toast.exito("Lista creada. Ahora cargale los precios que reemplazan al base.");
      setCreando(false);
      setNueva({ codigo: "", nombre: "", vigenteDesde: "", vigenteHasta: "" });
      await recargarListas();
      setElegida(r.id);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const alternarActivo = async () => {
    if (!lista) return;
    setOcupado(true);
    try {
      await inventarioApi.editarListaPrecio(lista.id, { activo: !lista.activo });
      await recargarListas();
      toast.exito(
        lista.activo
          ? "Lista desactivada: a partir de ahora se cobra el precio base."
          : "Lista activada."
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  /**
   * Agrega los items elegidos a la lista, AL PRECIO BASE.
   *
   * Al precio base y no a cero: el base es lo que el item cobra hoy,
   * asi que agregarlo a la lista no cambia ni un cobro todavia —solo lo
   * pone bajo el control de la lista—. A cero, el producto se regalaria
   * hasta que alguien escriba el precio.
   *
   * SE SALTAN LOS QUE YA ESTAN: volver a fijarlos les pisaria el precio
   * de lista que alguien ya habia puesto, que es justo lo contrario de
   * «agregar».
   */
  const agregarElegidos = async () => {
    const porAgregar = items.filter(
      (i) => elegidos.has(claveItem(i)) && i.precioLista === null
    );
    const yaEstaban = elegidos.size - porAgregar.length;
    if (porAgregar.length === 0) {
      toast.aviso("Los elegidos ya tienen precio en esta lista.");
      return;
    }
    setOcupado(true);
    try {
      for (const i of porAgregar) {
        await inventarioApi.fijarItemListaPrecio(elegida, {
          presentacionId: i.presentacionId,
          servicioId: i.servicioId,
          precio: i.precioBase,
        });
      }
      // Se recargan los items desde el servidor: lo que la tabla
      // muestra tiene que ser lo que quedo guardado, no lo que yo creo
      // que guarde.
      const r = await inventarioApi.itemsListaPrecio(elegida);
      setItems(r.items);
      await recargarListas();
      setElegidos(new Set());
      toast.exito(
        yaEstaban > 0
          ? `${porAgregar.length} agregados al precio base. ${yaEstaban} ya estaban y no se tocaron.`
          : `${porAgregar.length} agregados al precio base.`
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const guardarItem = async (item: ItemListaPrecio, texto: string) => {
    const limpio = texto.trim().replace(",", ".");
    const precio = limpio === "" ? null : Number(limpio);
    if (precio !== null && !Number.isFinite(precio)) {
      toast.error("Ese precio no es un número.");
      return;
    }
    try {
      await inventarioApi.fijarItemListaPrecio(elegida, {
        presentacionId: item.presentacionId,
        servicioId: item.servicioId,
        precio,
      });
      setItems((xs) =>
        xs.map((x) => (x.etiqueta === item.etiqueta ? { ...x, precioLista: precio } : x))
      );
      await recargarListas();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  /** La clave de un item en la seleccion: el tipo y su id. */
  const claveItem = (i: { presentacionId: string | null; servicioId: string | null }) =>
    i.presentacionId ? `p:${i.presentacionId}` : `s:${i.servicioId}`;

  const cuerpoMasivo = () => ({
    destino: alcance.destino,
    listaId: alcance.destino === "lista" ? elegida : null,
    porcentaje: Number(alcance.porcentaje.replace(",", ".")),
    incluirProductos: alcance.incluirProductos,
    incluirServicios: alcance.incluirServicios,
    redondeo: alcance.redondeo,
    soloDeLaLista: alcance.soloDeLaLista,
    // VACIO = SIN PROTECCION, y se manda `null` explicito. Mandar 0
    // seria pedir «margen cero o mas», que es otra cosa: prohibiria
    // vender a perdida pero no avisaria de un margen del 1%.
    margenMinimo:
      alcance.margenMinimo.trim() === ""
        ? null
        : Number(alcance.margenMinimo.replace(",", ".")),
    seleccion:
      elegidos.size === 0
        ? undefined
        : [...elegidos].map((c) =>
            c.startsWith("p:")
              ? { presentacionId: c.slice(2) }
              : { servicioId: c.slice(2) }
          ),
  });

  const verPrevia = async () => {
    setOcupado(true);
    try {
      setPrevia(await inventarioApi.vistaPreviaPrecios(cuerpoMasivo()));
    } catch (err) {
      toast.error((err as Error).message);
      setPrevia(null);
    } finally {
      setOcupado(false);
    }
  };

  const aplicar = async () => {
    setOcupado(true);
    try {
      const r = await inventarioApi.aplicarPrecios(cuerpoMasivo());
      toast.exito(`${plural(r.aplicadas, "precio actualizado", "precios actualizados")}.`);
      setMasiva(false);
      setPrevia(null);
      if (elegida) {
        const i = await inventarioApi.itemsListaPrecio(elegida);
        setItems(i.items);
      }
      await recargarListas();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  /** Cambiar cualquier parámetro invalida la previa, a propósito. */
  const cambiarAlcance = (cambios: Partial<typeof alcance>) => {
    setAlcance((a) => ({ ...a, ...cambios }));
    setPrevia(null);
  };

  if (cargando) return <LoadingState forma="tabla" cantidad={6} />;

  return (
    <div ref={refSucio as React.RefObject<HTMLDivElement>}>
      {dialogoSalida}
      <PageHeader
        titulo="Listas de precio"
        icono="plan"
        modulo="inventario"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mt-1 text-sm text-text-muted">
            El precio base vive en el producto y el servicio. Una lista lo <strong>reemplaza</strong>{" "}
            para los ítems que carga, mientras está vigente.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setMasiva(true)}>
            <Icono nombre="ajustes" className="mr-1 h-4 w-4" />
            Actualizar por porcentaje
          </Button>
          <Button onClick={() => setCreando(true)}>
            <Icono nombre="agregar" className="mr-1 h-4 w-4" />
            Nueva lista
          </Button>
        </div>
      </div>

      {listas.length === 0 ? (
        <Card className="mt-6">
          <CardTitle>Todavía no hay listas</CardTitle>
          <CardDescription>
            Sin listas se cobra el precio base, que es lo correcto para la mayoría de las clínicas.
            Una lista sirve para el precio de urgencia, el nocturno, el de fin de semana o el de un
            convenio.
          </CardDescription>
        </Card>
      ) : (
        <>
          <Card className="mt-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Lista"
                value={elegida}
                onChange={(e) => setElegida(e.target.value)}
                options={listas.map((l) => ({
                  value: l.id,
                  label: `${l.nombre} (${l.codigo})${l.activo ? "" : " — inactiva"}`,
                }))}
              />
              <Input
                label="Buscar en la tabla"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Nombre del producto o servicio"
              />
              <div className="flex items-end">
                {lista && (
                  <Button variant="secondary" disabled={ocupado} onClick={alternarActivo}>
                    {lista.activo ? "Desactivar" : "Activar"}
                  </Button>
                )}
              </div>
            </div>

            {lista && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <Badge variant={lista.vigenteHoy ? "success" : "warning"} dot>
                  {lista.vigenteHoy ? "Vigente hoy" : "No vigente hoy"}
                </Badge>
                <span className="text-text-muted">
                  {lista.vigenteDesde || lista.vigenteHasta
                    ? `Vigencia ${lista.vigenteDesde ?? "sin inicio"} → ${lista.vigenteHasta ?? "sin fin"}`
                    : "Sin vigencia limitada"}
                </span>
                <span className="text-text-muted">
                  {conPrecioPropio} de {items.length} ítems con precio propio
                </span>
              </div>
            )}

            {lista && !lista.vigenteHoy && (
              <p className="mt-3 rounded-lg bg-warning/10 p-3 text-sm text-text-primary">
                Esta lista no está vigente hoy: aunque la caja la tenga elegida, los cargos van a
                salir al <strong>precio base</strong>. Es a propósito — cobrar el precio de una
                lista vencida sería cobrar mal.
              </p>
            )}
          </Card>

          <Card className="mt-4">
            <CardTitle>Precios de la lista</CardTitle>
            <CardDescription>
              Se muestra todo lo vendible, no solo lo que la lista cubre. Un campo vacío significa
              que ese ítem se cobra al precio base.
            </CardDescription>

            {/* AGREGAR LOS ELEGIDOS A LA LISTA (cola C, punto 21).
                ENTRAN AL PRECIO BASE, no a cero: el precio base es lo
                que el ítem cobra hoy, así que agregarlo a la lista no
                cambia nada todavía. Entrar a cero regalaría el producto
                hasta que alguien escriba el precio.
                Reusa el mismo endpoint de un ítem —son ocho, no mil— en
                vez de inventar uno masivo que haría lo mismo. */}
            {elegidos.size > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-accent/10 p-3 text-sm">
                <span>
                  <strong>{elegidos.size}</strong>{" "}
                  {elegidos.size === 1 ? "ítem elegido" : "ítems elegidos"}
                </span>
                <Button variant="secondary" disabled={ocupado} onClick={() => void agregarElegidos()}>
                  Agregarlos a la lista al precio base
                </Button>
                <button
                  type="button"
                  className="font-semibold text-accent underline"
                  onClick={() => setElegidos(new Set())}
                >
                  Quitar la selección
                </button>
              </div>
            )}

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                    {/* LA CASILLA PARA ELEGIR (punto 21): «a estos ocho,
                        un 15%» no se puede expresar con un filtro. */}
                    <th className="py-2 w-8">
                      <span className="sr-only">Elegir</span>
                    </th>
                    <th className="py-2">Producto o servicio</th>
                    <th className="py-2">Línea</th>
                    <th className="py-2 text-right">Precio base</th>
                    <th className="py-2 text-right">Precio de la lista</th>
                    <th className="py-2 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((i) => (
                    <tr key={i.etiqueta} className="border-b border-black/5">
                      {/* ELEGIR ESTE ITEM. Cambiar la seleccion descarta
                          la vista previa: una previa calculada con otra
                          seleccion mostraria numeros que no son los que
                          se van a aplicar, que es exactamente lo que la
                          previa viene a evitar. */}
                      <td className="py-2">
                        <input
                          type="checkbox"
                          aria-label={`Elegir ${i.etiqueta}`}
                          checked={elegidos.has(claveItem(i))}
                          onChange={(e) => {
                            const clave = claveItem(i);
                            setElegidos((previos) => {
                              const siguiente = new Set(previos);
                              if (e.target.checked) siguiente.add(clave);
                              else siguiente.delete(clave);
                              return siguiente;
                            });
                            setPrevia(null);
                          }}
                        />
                      </td>
                      <td className="py-2">
                        {i.etiqueta}
                        {i.servicioId && (
                          <span className="ml-2 text-xs text-text-muted">servicio</span>
                        )}
                      </td>
                      <td className="py-2 text-xs text-text-muted">{i.lineaNegocio ?? "—"}</td>
                      <td className="py-2 text-right">{formatearMonto(i.precioBase)}</td>
                      <td className="py-2 text-right">
                        <input
                          className="w-28 rounded-lg border border-black/10 bg-surface px-2 py-1 text-right text-sm"
                          defaultValue={i.precioLista ?? ""}
                          placeholder="base"
                          onBlur={(e) => {
                            const texto = e.target.value;
                            const actual = i.precioLista === null ? "" : String(i.precioLista);
                            if (texto.trim() !== actual) guardarItem(i, texto);
                          }}
                        />
                      </td>
                      <td className="py-2 text-right text-xs text-text-muted">
                        {i.precioLista === null || i.precioBase === 0
                          ? "—"
                          : `${(((i.precioLista - i.precioBase) / i.precioBase) * 100).toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                  {visibles.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-4 text-sm text-text-muted">
                        Nada que coincida con ese texto.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Modal
        open={creando}
        onClose={() => setCreando(false)}
        title="Nueva lista de precio"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreando(false)}>
              Cancelar
            </Button>
            <Button disabled={ocupado || !nueva.codigo || !nueva.nombre} onClick={crear}>
              Crear
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input
            label="Código"
            value={nueva.codigo}
            onChange={(e) => setNueva({ ...nueva, codigo: e.target.value })}
            placeholder="NOCTURNO"
          />
          <Input
            label="Nombre"
            value={nueva.nombre}
            onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })}
            placeholder="Tarifa nocturna"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-sm font-semibold text-text-primary">Vigente desde</label>
              <input
                type="date"
                className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                value={nueva.vigenteDesde}
                onChange={(e) => setNueva({ ...nueva, vigenteDesde: e.target.value })}
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-text-primary">Vigente hasta</label>
              <input
                type="date"
                className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                value={nueva.vigenteHasta}
                onChange={(e) => setNueva({ ...nueva, vigenteHasta: e.target.value })}
              />
            </div>
          </div>
          <p className="text-xs text-text-muted">
            Las dos fechas son opcionales. Vacías, la lista vale mientras esté activa.
          </p>
        </div>
      </Modal>

      <Modal
        open={masiva}
        onClose={() => {
          setMasiva(false);
          setPrevia(null);
        }}
        title="Actualizar precios por porcentaje"
        ancho="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setMasiva(false);
                setPrevia(null);
              }}
            >
              Cancelar
            </Button>
            <Button variant="secondary" disabled={ocupado} onClick={verPrevia}>
              Ver la vista previa
            </Button>
            <Button disabled={ocupado || previa === null || previa.cuantos === 0} onClick={aplicar}>
              Aplicar {previa ? `a ${previa.cuantos}` : ""}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Qué se actualiza"
              value={alcance.destino}
              onChange={(e) => cambiarAlcance({ destino: e.target.value as "base" | "lista" })}
              options={[
                { value: "base", label: "El precio base del catálogo" },
                {
                  value: "lista",
                  label: lista ? `La lista ${lista.nombre}` : "La lista elegida",
                },
              ]}
            />
            <Input
              label="Porcentaje"
              value={alcance.porcentaje}
              onChange={(e) => cambiarAlcance({ porcentaje: e.target.value })}
              placeholder="10 o −5"
            />
            <Select
              label="Redondeo"
              value={alcance.redondeo}
              onChange={(e) => cambiarAlcance({ redondeo: e.target.value })}
              options={REDONDEOS}
            />
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={alcance.incluirProductos}
                onChange={(e) => cambiarAlcance({ incluirProductos: e.target.checked })}
              />
              Productos
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={alcance.incluirServicios}
                onChange={(e) => cambiarAlcance({ incluirServicios: e.target.checked })}
              />
              Servicios
            </label>
            {/* «SOLO LOS ITEMS DE ESTA LISTA» (punto 21). Sin esto,
                «subir un 10% la lista nocturno» tocaba el catalogo
                entero y le creaba un precio de lista a los 1 409
                productos, aunque la lista tuviera doce. Una lista que
                cubre todo deja de ser una lista. */}
            {alcance.destino === "lista" && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={alcance.soloDeLaLista}
                  onChange={(e) => cambiarAlcance({ soloDeLaLista: e.target.checked })}
                />
                Solo los ítems que ya están en esta lista
              </label>
            )}
          </div>

          {/* LA PROTECCION DE MARGEN. Vacio = sin proteccion, y se dice:
              hay rebajas legitimas por debajo del costo —liquidar algo
              que esta por vencer— y bloquearlas siempre seria pelear
              con la clinica. */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Margen mínimo sobre el costo (%)"
              value={alcance.margenMinimo}
              onChange={(e) => cambiarAlcance({ margenMinimo: e.target.value })}
              placeholder="vacío = sin protección"
            />
            <p className="self-end text-xs text-text-muted">
              Las filas que queden por debajo salen marcadas y <strong>no se aplican</strong>; las
              demás sí. Un servicio no tiene costo de reposición, así que no se puede comprobar.
            </p>
          </div>

          {/* LA SELECCION MANDA SOBRE LOS FILTROS, y se dice cuando hay
              alguna: si no, alguien elige ocho items, pone un filtro de
              linea de negocio y no entiende por que se aplico a otra
              cosa. */}
          {elegidos.size > 0 && (
            <p className="rounded-lg bg-accent/10 p-3 text-sm">
              Hay <strong>{elegidos.size}</strong>{" "}
              {elegidos.size === 1 ? "ítem elegido" : "ítems elegidos"} en la tabla: el porcentaje se
              aplica <strong>solo a esos</strong> y los filtros de arriba no se usan.{" "}
              <button
                type="button"
                className="font-semibold text-accent underline"
                onClick={() => {
                  setElegidos(new Set());
                  setPrevia(null);
                }}
              >
                Quitar la selección
              </button>
            </p>
          )}

          {alcance.destino === "lista" && !elegida && (
            <p className="text-sm text-error">Primero hay que elegir una lista.</p>
          )}

          {previa === null ? (
            <p className="rounded-lg bg-background p-3 text-sm text-text-muted">
              Nada se aplica sin verlo antes. Aprete «Ver la vista previa» y el botón de aplicar se
              habilita. Si cambia cualquier parámetro, la previa se descarta.
            </p>
          ) : (
            <>
              <p className="text-sm">
                <strong>{previa.cuantos}</strong> ítems entran en el alcance.
                {previa.sinPrecio > 0 && (
                  <span className="text-text-muted">
                    {" "}
                    {previa.sinPrecio} están en cero: un porcentaje sobre cero sigue siendo cero, así
                    que esos hay que cargarlos a mano.
                  </span>
                )}
                {previa.bloqueadas > 0 && (
                  <span className="block text-warning">
                    {previa.bloqueadas}{" "}
                    {previa.bloqueadas === 1 ? "queda afuera" : "quedan afuera"} por la protección de
                    margen, y no se van a aplicar. Están marcadas abajo.
                  </span>
                )}
                {previa.sinCosto > 0 && alcance.margenMinimo.trim() !== "" && (
                  <span className="block text-text-muted">
                    De {previa.sinCosto} no se pudo comprobar el margen: no tienen costo de
                    referencia cargado. Eso no es lo mismo que decir que están bien.
                  </span>
                )}
              </p>
              <div className="max-h-72 overflow-auto rounded-lg border border-black/5">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-surface">
                    <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                      <th className="px-3 py-2">Ítem</th>
                      <th className="px-3 py-2 text-right">Hoy</th>
                      <th className="px-3 py-2 text-right">Queda en</th>
                      <th className="px-3 py-2 text-right">Margen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.filas.map((f) => (
                      <tr
                        key={`${f.presentacionId ?? f.servicioId}`}
                        /* LA FILA BLOQUEADA SE VE DISTINTA, y no solo
                           lleva un texto: la tabla puede tener sesenta
                           renglones y el que va a apretar «Aplicar»
                           tiene que ver de un vistazo cuales quedan
                           afuera. */
                        className={`border-b border-black/5 ${f.bloqueada ? "bg-warning/10" : ""}`}
                      >
                        <td className="px-3 py-1.5">
                          {f.etiqueta}
                          {f.bloqueada && (
                            <span className="block text-xs text-warning">
                              No se aplica: {f.bloqueada}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right text-text-muted">
                          {formatearMonto(f.actual)}
                        </td>
                        <td
                          className={`px-3 py-1.5 text-right font-medium ${f.bloqueada ? "line-through opacity-60" : ""}`}
                        >
                          {formatearMonto(f.nuevo)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-xs">
                          {/* SIN COSTO NO SE DICE «0%»: se dice que no
                              se sabe. Un cero inventado se lee como un
                              margen malo y manda a investigar lo que
                              esta bien. */}
                          {f.margen === null || f.margen === undefined ? (
                            <span className="text-text-muted">sin costo</span>
                          ) : (
                            <span className={f.margen < 0 ? "font-semibold text-error" : ""}>
                              {f.margen}%
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
