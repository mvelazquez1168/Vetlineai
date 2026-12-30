import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { colones } from "../../lib/colones";
import { BuscadorCabys } from "../../components/catalogo/BuscadorCabys";
import { BuscadorProducto } from "../../components/expediente/BuscadorProducto";
import {
  Button,
  Card,
  CardDescription,
  CardTitle,
  Icono,
  Input,
  Modal,
  Select,
  Table,
  TableColumn,
  useToast,
  PageHeader,
} from "../../components/ui";
import {
  CatalogosInventario,
  DetalleProducto,
  CambioDePrecio,
  Servicio,
  UsoDelServicio,
  formatearCantidad,
  formatearMonto,
  inventarioApi,
} from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// Servicios y su RECETA DE INSUMOS.
//
// La receta es qué consume el servicio cada vez que se realiza: una
// castración gasta anestésico en ml, suturas en unidades y algodón en
// gramos. La atención la va a usar para descargar los insumos sola
// (prompt 07); acá se define y se ve su costo.
//
// El COSTO DE INSUMOS lo calcula el backend con el costo real de los
// lotes, no con un precio de lista. Es lo que permite ver que un
// servicio se está vendiendo por debajo de lo que cuesta hacerlo.
// ---------------------------------------------------------------------

export function Servicios() {
  const toast = useToast();
  const [catalogos, setCatalogos] = useState<CatalogosInventario | null>(null);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [detalles, setDetalles] = useState<Record<string, DetalleProducto>>({});
  const [ocupado, setOcupado] = useState(false);

  // UN SOLO FORMULARIO PARA CREAR Y PARA EDITAR. `editando` dice cuál
  // de las dos cosas es: con `null` se crea. Dos formularios distintos
  // para los mismos campos es la forma segura de que uno gane un campo
  // y el otro no.
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Servicio | null>(null);
  const [uso, setUso] = useState<UsoDelServicio | null>(null);
  const [historial, setHistorial] = useState<CambioDePrecio[]>([]);
  const [ajustarListas, setAjustarListas] = useState(false);
  const FORM_VACIO = {
    codigo: "",
    nombre: "",
    lineaNegocio: "consulta",
    especialidad: "",
    codigoCabys: "",
    // VACIA, NO INVENTADA. Ver EL_IVA_NO_SE_ADIVINA, abajo.
    codigoTarifaIva: "",
    precio: "",
    duracionMin: "",
    descripcion: "",
    activo: true,
  };
  const [nuevo, setNuevo] = useState(FORM_VACIO);

  // --- La lista: búsqueda, filtros y duplicados ---------------------
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<"activos" | "inactivos" | "todos">("activos");
  const [lineaFiltro, setLineaFiltro] = useState("");
  const [soloSinCabys, setSoloSinCabys] = useState(false);
  const [soloSinPrecio, setSoloSinPrecio] = useState(false);
  const [descartando, setDescartando] = useState<string | null>(null);
  const [pares, setPares] = useState<
    Array<{
      motivo: string;
      explicacion: string;
      servicios: Array<{ id: string; codigo: string; nombre: string; precio: number; activo: boolean; cargos: number }>;
    }>
  >([]);
  const [unificando, setUnificando] = useState<{
    servicios: Array<{ id: string; codigo: string; nombre: string; cargos: number }>;
    sobrevivienteId: string;
    motivo: string;
  } | null>(null);

  const [abierto, setAbierto] = useState<{
    servicio: Servicio;
    insumos: Array<Record<string, string>>;
  } | null>(null);
  const [insumoProducto, setInsumoProducto] = useState("");
  const [insumoNombre, setInsumoNombre] = useState("");
  const [insumoPresentacion, setInsumoPresentacion] = useState("");
  const [insumoCantidad, setInsumoCantidad] = useState("1");

  const recargar = () =>
    inventarioApi
      .servicios(estado)
      .then((r) => setServicios(r.servicios))
      .catch(() => setServicios([]));

  const recargarDuplicados = () =>
    inventarioApi
      .serviciosDuplicados()
      .then((r) => setPares(r.pares))
      .catch(() => setPares([]));

  useEffect(() => {
    inventarioApi.catalogos().then(setCatalogos).catch(() => setCatalogos(null));
    recargar();
    recargarDuplicados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El filtro de estado se pregunta al servidor: un servicio inactivo
  // no viene en la respuesta, así que no alcanza con esconderlo acá.
  useEffect(() => {
    recargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  const cargarDetalle = async (productoId: string) => {
    if (!productoId || detalles[productoId]) return;
    try {
      const d = await inventarioApi.producto(productoId);
      setDetalles((m) => ({ ...m, [productoId]: d }));
    } catch {
      /* sin presentaciones, el botón no se habilita */
    }
  };

  const crear = async () => {
    setOcupado(true);
    try {
      await inventarioApi.crearServicio({
        codigo: nuevo.codigo.trim(),
        nombre: nuevo.nombre.trim(),
        lineaNegocio: nuevo.lineaNegocio,
        especialidad: nuevo.especialidad || null,
        codigoCabys: nuevo.codigoCabys.trim() || null,
        codigoTarifaIva: nuevo.codigoTarifaIva || null,
        precio: Number(nuevo.precio.replace(",", ".")) || 0,
        duracionMin: nuevo.duracionMin ? Number(nuevo.duracionMin) : null,
      });
      toast.exito("Servicio creado.");
      setCreando(false);
      setNuevo({ ...nuevo, codigo: "", nombre: "", precio: "", duracionMin: "" });
      await recargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  /** Abre el formulario con los datos actuales del servicio. */
  const abrirEditor = async (servicio: Servicio) => {
    setEditando(servicio);
    setAjustarListas(false);
    setNuevo({
      codigo: servicio.codigo,
      nombre: servicio.nombre,
      lineaNegocio: servicio.linea_negocio,
      especialidad: servicio.especialidad ?? "",
      codigoCabys: servicio.codigo_cabys ?? "",
      // Si el servicio no tiene tarifa, el selector sale VACIO: que se
      // vea que falta. Antes decia «4 %» y al guardar lo grababa.
      codigoTarifaIva: servicio.codigo_tarifa_iva ?? "",
      precio: String(servicio.precio ?? ""),
      duracionMin: servicio.duracion_min ? String(servicio.duracion_min) : "",
      descripcion: servicio.descripcion ?? "",
      activo: servicio.activo,
    });
    // DÓNDE SE USA Y QUÉ PRECIOS TUVO, antes de tocar nada: son los dos
    // datos que hacen que el cambio sea una decisión y no una apuesta.
    try {
      const d = await inventarioApi.servicio(servicio.id);
      setUso(d.uso);
      setHistorial(d.historialPrecios);
    } catch {
      setUso(null);
      setHistorial([]);
    }
  };

  const guardarEdicion = async () => {
    if (!editando) return;
    setOcupado(true);
    try {
      const r = await inventarioApi.editarServicio(editando.id, {
        codigo: nuevo.codigo.trim(),
        nombre: nuevo.nombre.trim(),
        lineaNegocio: nuevo.lineaNegocio,
        especialidad: nuevo.especialidad || null,
        codigoCabys: nuevo.codigoCabys.trim() || null,
        codigoTarifaIva: nuevo.codigoTarifaIva || null,
        precio: Number(nuevo.precio.replace(",", ".")) || 0,
        duracionMin: nuevo.duracionMin ? Number(nuevo.duracionMin) : null,
        descripcion: nuevo.descripcion.trim() || null,
        activo: nuevo.activo,
        ajustarListasPct: ajustarListas,
      });
      toast.exito(
        r.codigoAnterior
          ? `Servicio guardado. El código ${r.codigoAnterior} queda como alias para que lo viejo lo siga encontrando.`
          : "Servicio guardado."
      );
      setEditando(null);
      await recargar();
      await recargarDuplicados();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const unificar = async () => {
    if (!unificando) return;
    const absorbido = unificando.servicios.find((x) => x.id !== unificando.sobrevivienteId);
    if (!absorbido) return;
    setOcupado(true);
    try {
      const r = await inventarioApi.unificarServicios({
        sobrevivienteId: unificando.sobrevivienteId,
        absorbidoId: absorbido.id,
        motivo: unificando.motivo || undefined,
      });
      const movido = Object.entries(r.movido)
        .map(([tabla, n]) => `${n} en ${tabla}`)
        .join(", ");
      toast.exito(
        movido
          ? `Unificados. Se movieron: ${movido}. El historial no se tocó.`
          : "Unificados. No había nada que mover y el historial no se tocó."
      );
      setUnificando(null);
      await recargar();
      await recargarDuplicados();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const abrir = async (id: string) => {
    try {
      setAbierto(await inventarioApi.servicio(id));
      setInsumoProducto("");
      setInsumoNombre("");
      setInsumoPresentacion("");
      setInsumoCantidad("1");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const agregarInsumo = async () => {
    if (!abierto) return;
    setOcupado(true);
    try {
      await inventarioApi.agregarInsumo(abierto.servicio.id, {
        presentacionId: insumoPresentacion,
        cantidad: Number(insumoCantidad.replace(",", ".")),
      });
      await abrir(abierto.servicio.id);
      await recargar();
      toast.exito("Insumo agregado a la receta.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const columnas: TableColumn<Servicio>[] = [
    {
      key: "nombre",
      header: "Servicio",
      // EL CLIC EN LA FILA ABRE EDITAR, no la receta. Antes lo único
      // que se podía abrir era la receta de insumos, y por eso no
      // había forma de corregir un nombre.
      render: (s) => (
        <button type="button" className="text-left hover:underline" onClick={() => void abrirEditor(s)}>
          <span className="font-medium text-primary">{s.nombre}</span>
          <span className="block text-xs text-text-muted">
            {s.codigo}
            {!s.activo && " · inactivo"}
            {s.reemplazado_por && ` · reemplazado por ${s.reemplazado_por}`}
          </span>
        </button>
      ),
    },
    {
      key: "linea",
      header: "Línea / especialidad",
      render: (s) => (
        <span className="text-sm">
          {catalogos?.lineasNegocio.find((l) => l.codigo === s.linea_negocio)?.nombre ??
            s.linea_negocio}
          {s.especialidad && (
            <span className="block text-xs text-text-muted">
              {catalogos?.especialidades.find((e) => e.codigo === s.especialidad)?.nombre}
            </span>
          )}
        </span>
      ),
    },
    { key: "precio", header: "Precio", className: "text-right", render: (s) => formatearMonto(s.precio) },
    {
      key: "costo",
      header: "Costo de insumos",
      className: "text-right",
      render: (s) => {
        const costo = Number(s.costo_insumos);
        const precio = Number(s.precio);
        const pierde = precio > 0 && costo > precio;
        return (
          <span className={pierde ? "font-semibold text-error" : ""}>
            {formatearMonto(costo)}
            {pierde && <span className="block text-xs">cuesta más de lo que se cobra</span>}
          </span>
        );
      },
    },
    {
      key: "duracion",
      header: "Duración",
      render: (s) => <span className="text-sm">{s.duracion_min ? `${s.duracion_min} min` : "—"}</span>,
    },
    {
      key: "estado",
      header: "Estado",
      render: (s) => (
        <span className="text-xs">
          {s.activo ? (
            <span className="text-success">Activo</span>
          ) : (
            <span className="text-text-muted">Inactivo</span>
          )}
          {/* SIN CABYS O SIN PRECIO NO SE FACTURA BIEN, y eso hay que
              verlo en la lista y no al emitir el comprobante. */}
          {!s.codigo_cabys && <span className="block text-warning">sin CABYS</span>}
          {Number(s.precio) === 0 && <span className="block text-warning">sin precio</span>}
        </span>
      ),
    },
    {
      key: "acciones",
      header: "",
      render: (s) => (
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" className="underline hover:text-primary" onClick={() => void abrirEditor(s)}>
            Editar
          </button>
          <button type="button" className="underline hover:text-primary" onClick={() => abrir(s.id)}>
            Receta
          </button>
        </div>
      ),
    },
  ];

  // Los filtros de la lista. El estado se pide al servidor; estos tres
  // se aplican acá porque no cambian lo que hay que traer.
  const visibles = servicios.filter((s) => {
    const texto = `${s.nombre} ${s.codigo} ${s.codigo_cabys ?? ""}`.toLowerCase();
    if (busqueda && !texto.includes(busqueda.toLowerCase())) return false;
    if (lineaFiltro && s.linea_negocio !== lineaFiltro) return false;
    if (soloSinCabys && s.codigo_cabys) return false;
    if (soloSinPrecio && Number(s.precio) > 0) return false;
    return true;
  });

  const presentaciones = (detalles[insumoProducto]?.presentaciones ?? []).filter(
    (p) => p.activo && (p.para_consumo || p.para_venta)
  );

  /**
   * «No son duplicados»: se guarda y el grupo desaparece de la lista sin
   * recargar la pantalla. Si falla, vuelve: una fila que se va sin que
   * el cambio haya entrado es peor que una que se queda.
   */
  const descartar = async (ids: string[]): Promise<void> => {
    const clave = ids.join("-");
    setDescartando(clave);
    const antes = pares;
    setPares((p) => p.filter((x) => x.servicios.map((y) => y.id).join("-") !== clave));
    try {
      await inventarioApi.descartarDuplicado(ids);
      toast.exito("Anotado: no se vuelven a sugerir.");
    } catch (err) {
      setPares(antes);
      toast.error((err as Error).message);
    } finally {
      setDescartando(null);
    }
  };

  return (
    <div>
      <PageHeader
        titulo="Servicios"
        subtitulo="Con su receta de insumos: qué consume cada vez que se realiza."
        icono="clinico"
        modulo="inventario"
      />
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          {/* `data-sin-guardar="no"` marca los FILTROS: no son datos a
              medio escribir y nadie pierde nada al salir. Es la misma
              marca que mira `useFormularioSucio` en vivo. */}
          <Input
            label="Buscar"
            data-sin-guardar="no"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Nombre, código o CABYS"
          />
          <Select
            label="Estado"
            data-sin-guardar="no"
            value={estado}
            onChange={(e) => setEstado(e.target.value as typeof estado)}
            options={[
              { value: "activos", label: "Activos" },
              { value: "inactivos", label: "Inactivos" },
              { value: "todos", label: "Todos" },
            ]}
          />
          <Select
            label="Línea"
            data-sin-guardar="no"
            value={lineaFiltro}
            onChange={(e) => setLineaFiltro(e.target.value)}
            options={[
              { value: "", label: "Todas" },
              ...(catalogos?.lineasNegocio ?? []).map((l) => ({ value: l.codigo, label: l.nombre })),
            ]}
          />
          <label className="flex items-center gap-1 pb-2 text-xs">
            <input
              type="checkbox"
              checked={soloSinCabys}
              onChange={(e) => setSoloSinCabys(e.target.checked)}
            />
            Sin CABYS
          </label>
          <label className="flex items-center gap-1 pb-2 text-xs">
            <input
              type="checkbox"
              checked={soloSinPrecio}
              onChange={(e) => setSoloSinPrecio(e.target.checked)}
            />
            Sin precio
          </label>
        </div>
        <Button onClick={() => { setEditando(null); setNuevo(FORM_VACIO); setCreando(true); }}>
          <Icono nombre="agregar" className="mr-1 h-4 w-4" />
          Nuevo servicio
        </Button>
      </div>

      {/* POSIBLES DUPLICADOS. Arriba de la lista y no en un reporte:
          acá es donde alguien puede unificarlos. */}
      {pares.length > 0 && (
        <Card className="mt-4 border-warning/40 bg-warning/5 p-4">
          <p className="text-sm font-semibold text-text">
            Posibles duplicados ({pares.length})
          </p>
          <ul className="mt-2 space-y-2">
            {pares.map((par) => (
              <li
                key={par.servicios.map((x) => x.id).join("-")}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span>
                  {par.servicios.map((x) => `${x.nombre} (${x.codigo})`).join("  ·  ")}
                  <span className="block text-xs text-text-muted">{par.explicacion}</span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setUnificando({
                      servicios: par.servicios,
                      sobrevivienteId:
                        // Se propone quedarse con el que MÁS se usó: es
                        // el que está en más documentos y el que la
                        // gente reconoce. Se puede cambiar.
                        [...par.servicios].sort((a, b) => b.cargos - a.cargos)[0].id,
                      motivo: "",
                    })
                  }
                >
                  Unificar
                </Button>
                {/* «NO SON DUPLICADOS». Sin esto, un par equivocado
                    —«OVH 0 a 10 KG» y «OVH 11 a 25 KG» se parecen
                    muchísimo y son dos servicios— se vuelve a sugerir
                    cada vez que alguien abre la pantalla, para siempre.
                    Una sugerencia que no se puede descartar deja de ser
                    una sugerencia: es ruido, y el ruido enseña a
                    ignorar la pantalla entera. */}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={descartando === par.servicios.map((x) => x.id).join("-")}
                  onClick={() => void descartar(par.servicios.map((x) => x.id))}
                >
                  No son duplicados
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mt-6">
        <Table
          columns={columnas}
          data={visibles}
          rowKey={(s) => s.id}
          emptyMessage={
            servicios.length === 0
              ? "Todavía no hay servicios."
              : "Ningún servicio coincide con el filtro."
          }
        />
      </Card>

      {/* ------------------------------------------- Nuevo servicio */}
      <Modal
        open={creando || editando !== null}
        onClose={() => {
          setCreando(false);
          setEditando(null);
        }}
        title={editando ? `Editar — ${editando.nombre}` : "Nuevo servicio"}
        ancho="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setCreando(false);
                setEditando(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              disabled={ocupado || !nuevo.codigo.trim() || !nuevo.nombre.trim()}
              onClick={editando ? guardarEdicion : crear}
            >
              {editando ? "Guardar" : "Crear"}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Código"
            value={nuevo.codigo}
            onChange={(e) => setNuevo({ ...nuevo, codigo: e.target.value })}
            placeholder="SRV-001"
          />
          <Input
            label="Nombre"
            value={nuevo.nombre}
            onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
            placeholder="Castración de gata"
          />
          <Select
            label="Línea de negocio"
            value={nuevo.lineaNegocio}
            onChange={(e) => setNuevo({ ...nuevo, lineaNegocio: e.target.value })}
            options={(catalogos?.lineasNegocio ?? []).map((l) => ({ value: l.codigo, label: l.nombre }))}
          />
          <Select
            label="Especialidad"
            value={nuevo.especialidad}
            onChange={(e) => setNuevo({ ...nuevo, especialidad: e.target.value })}
            options={[
              { value: "", label: "Sin especialidad" },
              ...(catalogos?.especialidades ?? []).map((e) => ({ value: e.codigo, label: e.nombre })),
            ]}
          />
          {/* EL BUSCADOR, no un campo de texto (punto 9 de la cola).
              Nadie se sabe un código CABYS de memoria: son 20 506. Con
              el campo libre, Medicavet llegó al piloto con 197
              servicios sin clasificar y la tarifa de impuesto vacía en
              los 197. Al elegir uno, la tarifa se sugiere sola —y se
              puede cambiar—. */}
          <BuscadorCabys
            codigo={nuevo.codigoCabys}
            onElegir={(codigo, tarifa) =>
              setNuevo((n) => ({
                ...n,
                codigoCabys: codigo,
                codigoTarifaIva: tarifa ?? n.codigoTarifaIva,
              }))
            }
          />
          {/* EL_IVA_NO_SE_ADIVINA
              ------------------------------------------------------
              DEFECTO DEL 2026-12-27, y es de plata.

              Este formulario nacia con la tarifa «04» (4 %) escrita, y
              al abrir un servicio sin tarifa la mostraba igual. Nadie
              la elegia: la pantalla la ponia y el guardado la grababa.

              Asi quedo «GROOMING COMPLETO» —estetica, 13 %— al 4 %: la
              caja cobraba ₡12 608,85 por lo que vale ₡13 700,00. Y la
              pantalla de PRODUCTOS hacia lo mismo con «08»: dos
              pantallas hermanas inventando tarifas distintas para el
              mismo campo fiscal.

              Quien decide la tarifa es el CABYS del servicio —el
              buscador de arriba la sugiere al elegir el codigo— o la
              persona. El formulario no. Vacio significa «falta», y asi
              se ve. */}
          <Select
            label="Tarifa de impuesto"
            value={nuevo.codigoTarifaIva}
            onChange={(e) => setNuevo({ ...nuevo, codigoTarifaIva: e.target.value })}
            placeholder="Elija la tarifa (la sugiere el CABYS)"
            options={(catalogos?.tarifasIva ?? []).map((t) => ({ value: t.codigo, label: t.nombre }))}
          />
          {nuevo.codigoTarifaIva === "" && (
            <p className="-mt-2 text-xs text-warning">
              Sin tarifa, este servicio se cobra y se declara al 13 % (la general). Si le
              corresponde otra, elijala acá.
            </p>
          )}
          <Input
            label="Precio"
            value={nuevo.precio}
            onChange={(e) => setNuevo({ ...nuevo, precio: e.target.value })}
            placeholder="45000"
          />
          <Input
            label="Duración estándar (min)"
            value={nuevo.duracionMin}
            onChange={(e) => setNuevo({ ...nuevo, duracionMin: e.target.value })}
            placeholder="60"
          />
          <div className="sm:col-span-2">
            <Input
              label="Descripción (opcional)"
              value={nuevo.descripcion}
              onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })}
              placeholder="Para el cliente y para el asesor"
            />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={nuevo.activo}
              onChange={(e) => setNuevo({ ...nuevo, activo: e.target.checked })}
            />
            <span>
              <span className="font-medium">Activo</span>
              <span className="block text-xs text-text-muted">
                Un servicio inactivo no aparece en caja, agenda ni paquetes nuevos. Se conserva en
                el historial y en los reportes: nada se borra.
              </span>
            </span>
          </label>
        </div>

        {/* LO QUE HAY QUE SABER ANTES DE GUARDAR. Solo al editar: al
            crear no hay nada que romper. */}
        {editando && (
          <div className="mt-4 space-y-3 border-t border-black/5 pt-4 text-sm">
            <p className="text-xs text-text-muted">
              El nombre y la descripción cambian en lo <strong>nuevo</strong>. Las facturas, los
              tiquetes y las atenciones cerradas conservan el texto con el que se emitieron: un
              comprobante no se reescribe.
            </p>

            {uso && (
              <ul className="space-y-1 text-xs text-text-muted">
                {uso.paquetesDelCatalogo > 0 && (
                  <li>
                    Está en <strong>{uso.paquetesDelCatalogo}</strong> paquete(s) del catálogo y en{" "}
                    <strong>{uso.paquetesVendidos}</strong> vendido(s). Editarlo no los rompe —el
                    paquete apunta al servicio, no a su nombre—; desactivarlo deja que los vendidos
                    se sigan usando hasta agotarse, pero no se podrá vender uno nuevo con este
                    componente.
                  </li>
                )}
                {uso.tiposDeCita > 0 && (
                  <li>
                    Lo usan <strong>{uso.tiposDeCita}</strong> tipo(s) de cita. La duración rige
                    para las citas nuevas; las ya agendadas no se mueven.
                  </li>
                )}
                {uso.cargosHistoricos > 0 && (
                  <li>
                    Tiene <strong>{uso.cargosHistoricos}</strong> cargo(s) en el historial. No se
                    tocan.
                  </li>
                )}
                {uso.reglasDeComision > 0 && (
                  <li>Hay {uso.reglasDeComision} regla(s) de comisión que lo nombran.</li>
                )}
              </ul>
            )}

            {uso && uso.listasDePrecio.length > 0 && (
              <div className="rounded-lg bg-background p-3">
                <p className="text-xs font-semibold text-text">
                  Este servicio tiene precio propio en {uso.listasDePrecio.length} lista(s):
                </p>
                <ul className="mt-1 text-xs text-text-muted">
                  {uso.listasDePrecio.map((l) => (
                    <li key={l.listaId}>
                      {l.lista}: {formatearMonto(l.precio)}
                    </li>
                  ))}
                </ul>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={ajustarListas}
                    onChange={(e) => setAjustarListas(e.target.checked)}
                  />
                  Ajustar esas listas en el mismo porcentaje que el precio base
                </label>
              </div>
            )}

            {nuevo.codigo.trim() !== editando.codigo && (
              <p className="rounded bg-warning/10 p-2 text-xs text-text">
                Va a cambiar el código. Otros sistemas o listas impresas pueden usar el anterior:
                se guarda como alias para que lo sigan encontrando.
              </p>
            )}

            {historial.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-text">Historial de precios</p>
                <ul className="mt-1 space-y-0.5 text-xs text-text-muted">
                  {historial.slice(0, 6).map((h, i) => (
                    <li key={i}>
                      {new Date(h.fecha).toLocaleDateString("es-CR")} ·{" "}
                      {h.anterior === null ? "alta" : formatearMonto(h.anterior)} →{" "}
                      {h.nuevo === null ? "—" : formatearMonto(h.nuevo)}
                      {h.quien ? ` · ${h.quien}` : ""}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-text-muted">
                  El precio nuevo rige para lo que se agregue desde ahora. Lo que ya está en una
                  cuenta abierta o en un presupuesto conserva el suyo.
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ------------------------------------------- Unificar duplicados */}
      <Modal
        open={unificando !== null}
        onClose={() => setUnificando(null)}
        title="Unificar servicios duplicados"
        description="Se elige cuál queda. El otro se desactiva y queda apuntando a este. Nada se borra."
        ancho="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUnificando(null)}>
              Cancelar
            </Button>
            <Button disabled={ocupado} onClick={unificar}>
              Unificar
            </Button>
          </div>
        }
      >
        {unificando && (
          <div className="space-y-3 text-sm">
            <p className="text-text-muted">¿Cuál se queda?</p>
            {unificando.servicios.map((x) => (
              <label key={x.id} className="flex items-start gap-2">
                <input
                  type="radio"
                  className="mt-1"
                  checked={unificando.sobrevivienteId === x.id}
                  onChange={() => setUnificando({ ...unificando, sobrevivienteId: x.id })}
                />
                <span>
                  <span className="font-medium">{x.nombre}</span>{" "}
                  <span className="text-text-muted">({x.codigo})</span>
                  <span className="block text-xs text-text-muted">
                    {x.cargos} cargo(s) en el historial
                  </span>
                </span>
              </label>
            ))}
            <Input
              label="Motivo"
              value={unificando.motivo}
              onChange={(e) => setUnificando({ ...unificando, motivo: e.target.value })}
              placeholder="Se cargó dos veces al importar el catálogo"
            />
            <p className="rounded bg-background p-2 text-xs text-text-muted">
              Se mueven los componentes de paquete, la receta de insumos, los precios de lista, los
              tipos de cita y las reglas de comisión. <strong>El historial no se reescribe</strong>:
              los cargos y los comprobantes siguen como están, y los reportes suman los dos.
            </p>
          </div>
        )}
      </Modal>

      {/* ------------------------------------------- Receta de insumos */}
      <Modal
        open={!!abierto}
        onClose={() => setAbierto(null)}
        title={abierto ? `Receta de insumos — ${abierto.servicio.nombre}` : ""}
        description="Lo que el servicio consume cada vez que se realiza. La atención lo va a descargar sola."
        /* LA LISTA ES UNA TABLA, y una tabla de seis columnas no entra en
           672 px: con `lg` el nombre del producto y su costo se apilaban
           uno sobre otro. */
        ancho="xl"
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setAbierto(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        {abierto && (
          <>
            {/*
              UNA TABLA, Y CON EL COSTO DE CADA LINEA. Antes decia cantidad
              y presentacion, y el costo total del servicio salia en otra
              pantalla: para saber cual de los insumos era el caro --o cual
              no tiene costo cargado-- habia que ir a buscarlo. El costo de
              cada linea sale de `ultimoCostoConocido`, la MISMA definicion
              con la que Finanzas calcula el total del servicio.
            */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-black/10 text-left text-xs text-text-muted">
                    <th className="pb-2 font-semibold">Producto</th>
                    <th className="pb-2 font-semibold">Presentación</th>
                    <th className="pb-2 text-right font-semibold">Cantidad</th>
                    <th className="pb-2 text-right font-semibold">Costo unitario</th>
                    <th className="pb-2 text-right font-semibold">Costo de la línea</th>
                    <th className="pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {abierto.insumos.map((i) => (
                    <tr key={i.id} className="border-b border-black/5">
                      <td className="py-2 font-medium text-text-primary">{i.producto}</td>
                      <td className="py-2 text-text-secondary">{i.presentacion}</td>
                      <td className="py-2 text-right text-text-secondary">
                        {formatearCantidad(i.cantidad)}
                        <span className="block text-xs text-text-muted">
                          = {formatearCantidad(Number(i.cantidad) * Number(i.factor))}{" "}
                          {i.unidad_base}
                        </span>
                      </td>
                      <td className="py-2 text-right text-text-secondary">
                        {/* SIN COSTO NO ES CERO. Un producto que nunca se
                            compro con costo no cuesta nada: no se sabe lo
                            que cuesta, y poner ₡0 afirma algo falso. */}
                        {i.costo_unidad_base == null ? (
                          <span className="text-warning">sin costo</span>
                        ) : (
                          <>
                            {colones(Number(i.costo_unidad_base))}
                            <span className="block text-xs text-text-muted">
                              por {i.unidad_base}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="py-2 text-right font-semibold text-text-primary">
                        {i.costo_linea == null ? "—" : colones(Number(i.costo_linea))}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          className="text-xs text-text-muted underline hover:text-error"
                          onClick={async () => {
                            await inventarioApi.quitarInsumo(abierto.servicio.id, i.id);
                            await abrir(abierto.servicio.id);
                            await recargar();
                          }}
                        >
                          quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {abierto.insumos.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-3 text-sm text-text-muted">
                        Sin insumos. Un servicio sin receta no descarga nada al realizarse.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* EL COSTO, EL PRECIO Y EL MARGEN, ABAJO Y JUNTOS. Es la
                pregunta que se contesta en esta pantalla --«¿me da el
                margen con estos insumos?»-- y antes habia que sumar a mano
                o salir a Finanzas a buscarla. */}
            {abierto.insumos.length > 0 && <TotalDeLaReceta abierto={abierto} />}

            <div className="mt-4 grid gap-2 border-t border-black/5 pt-4 sm:grid-cols-4">
              {/* UN BUSCADOR, NO UNA LISTA. La lista traía los primeros
                  cien productos del catálogo: con los 891 de una clínica
                  real, la receta de insumos no podía elegir el 791 que
                  faltaba. Es el mismo buscador de la atención, con
                  `uso="consumo"` para que entre también la presentación
                  marcada solo para consumo. */}
              <div className="sm:col-span-2">
                <BuscadorProducto
                  etiqueta="Producto"
                  placeholder="Nombre, código, principio activo o código de barras"
                  puedeClasificar={false}
                  autoFocus={false}
                  uso="consumo"
                  onElegir={(p) => {
                    setInsumoProducto(p.productoId);
                    setInsumoNombre(`${p.nombre} · ${p.presentacion}`);
                    setInsumoPresentacion(p.presentacionId);
                    cargarDetalle(p.productoId);
                  }}
                />
                {insumoNombre && (
                  <p className="mt-1 text-xs text-text-muted">Elegido: {insumoNombre}</p>
                )}
              </div>
              <Select
                label="Presentación"
                value={insumoPresentacion}
                onChange={(e) => setInsumoPresentacion(e.target.value)}
                options={[
                  { value: "", label: presentaciones.length ? "Elija" : "—" },
                  ...presentaciones.map((p) => ({
                    value: p.id,
                    label: `${p.nombre} (×${formatearCantidad(p.factor)})`,
                  })),
                ]}
              />
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="text-sm font-semibold text-text-primary">Cantidad</label>
                  <input
                    className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                    value={insumoCantidad}
                    onChange={(e) => setInsumoCantidad(e.target.value)}
                  />
                </div>
              </div>
                <Button
                  className="shrink-0"
                  disabled={ocupado || !insumoPresentacion || !Number(insumoCantidad.replace(",", "."))}
                  onClick={agregarInsumo}
                >
                  Agregar
                </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

/**
 * EL COSTO DE LA RECETA, EL PRECIO Y EL MARGEN.
 *
 * Suma las lineas que el backend ya calculo --no las vuelve a calcular--
 * para que la suma de la tabla y el total digan el mismo numero. El costo
 * de cada linea sale de `ultimoCostoConocido`, la misma definicion con la
 * que Finanzas calcula el costo del servicio.
 *
 * UN INSUMO SIN COSTO NO VALE CERO. Cuando falta alguno, el costo de
 * abajo esta por debajo del real y el margen por encima, y eso se dice:
 * presentarlo como el costo completo seria mentir sobre el margen, que es
 * justamente el numero por el que alguien abre esta pantalla.
 */
function TotalDeLaReceta({
  abierto,
}: {
  abierto: { servicio: Servicio; insumos: Array<Record<string, string>> };
}) {
  const faltanCostos = abierto.insumos.filter((i) => i.costo_unidad_base == null).length;
  const costo = abierto.insumos.reduce((a, i) => a + Number(i.costo_linea ?? 0), 0);
  const precio = Number(abierto.servicio.precio ?? 0);
  const margen = precio - costo;
  const margenPct = precio > 0 ? (margen / precio) * 100 : null;
  return (
    <div className="mt-3 rounded-lg bg-background p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <p className="text-xs text-text-muted">Costo de la receta</p>
          <p className="text-sm font-semibold text-text-primary">{colones(costo)}</p>
        </div>
        <div>
          <p className="text-xs text-text-muted">Precio del servicio</p>
          <p className="text-sm font-semibold text-text-primary">{colones(precio)}</p>
        </div>
        <div>
          <p className="text-xs text-text-muted">Margen</p>
          <p
            className={
              margen < 0
                ? "text-sm font-semibold text-error"
                : "text-sm font-semibold text-text-primary"
            }
          >
            {colones(margen)}
            {margenPct !== null && (
              <span className="ml-1 text-xs font-normal text-text-muted">
                ({margenPct.toFixed(1)} %)
              </span>
            )}
          </p>
        </div>
      </div>
      {faltanCostos > 0 && (
        <p className="mt-2 text-xs text-warning">
          {faltanCostos === 1
            ? "Un insumo no tiene costo cargado"
            : faltanCostos + " insumos no tienen costo cargado"}
          : el costo de arriba esta por debajo del real y el margen, por encima. Se completa
          comprando el producto o cargandole un costo en un ajuste.
        </p>
      )}
    </div>
  );
}
