import { useCallback, useEffect, useMemo, useState } from "react";
import { facturacionCrApi, ReceptorEncontrado } from "../../lib/facturacionCrApi";
import { inventarioApi } from "../../lib/inventarioApi";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  ControlSegmentado,
  EmptyState,
  Input,
  LoadingState,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { KpiCard, REJILLA_DE_TARJETAS } from "../../components/ui/KpiCard";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { Modal } from "../../components/ui/Modal";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useAuth } from "../../hooks/useAuth";
import {
  ComponenteDePlantilla,
  ConsumoDePaquete,
  EconomiaDelPaquete,
  OperacionDePaquete,
  PaqueteVendidoEnLista,
  PasivoDePaquetes,
  Plantilla,
  Reembolso,
  RentabilidadDePlantilla,
  IngresoDePaquetes,
  CategoriaPaquete,
  paquetesApi,
} from "../../lib/fidelizacionApi";
import { useBuscarClientes, detalleDelCliente } from "../../hooks/useBuscarClientes";

// ---------------------------------------------------------------------
// PAQUETES PREPAGADOS — prompt 15b, parte A.
//
// Tres vistas: el CATÁLOGO (las plantillas que la clínica arma), los
// VENDIDOS (cada paquete de cada cliente, con su historial) y las
// FINANZAS (el pasivo, el ingreso reconocido y la rentabilidad por
// plantilla).
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE UN PAQUETE SE PUEDE VENDER A PÉRDIDA SIN DARSE CUENTA. El
//      descuento se reparte entre varios servicios y ninguno «se ve»
//      barato. Por eso el constructor muestra la economía ANTES de
//      guardar —lista, ahorro, costo y margen— y pide autorización
//      cuando el margen queda bajo el mínimo de la clínica.
//   2. QUE EL MARGEN PUEDE ESTAR CALCULADO CON COSTO INCOMPLETO. Si
//      algún componente no tiene costo cargado, el margen se ve mejor
//      de lo que es. Se dice con el número de componentes sin costo, no
//      con un ícono de información.
//   3. QUE LO COBRADO NO ES INGRESO. El pasivo es lo que la clínica
//      DEBE: servicios pagados y no entregados. La tarjeta lo dice con
//      esas palabras, porque es la confusión que hace que una clínica
//      crea que tuvo un mes extraordinario cuando lo que hizo fue
//      endeudarse.
//   4. QUE LA TASA DE CONSUMO ES LA CIFRA QUE DECIDE. Un paquete con
//      el 50 % de consumo es rentabilísimo y es una mala noticia: el
//      cliente pagó y no volvió. Va al lado del margen, siempre.
//   5. QUE CADA OPERACIÓN TIENE MOTIVO Y QUEDA ASENTADA. El motivo no
//      es un campo de cortesía: un paquete extendido tres veces sin
//      motivo es un paquete que alguien regaló.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n)} %`);

const ETIQUETA_ESTADO: Record<string, string> = {
  vigente: "Vigente",
  agotado: "Agotado",
  vencido: "Vencido",
  congelado: "Congelado",
  cancelado: "Cancelado",
};

const COLOR_ESTADO: Record<string, "success" | "neutral" | "warning" | "error" | "info"> = {
  vigente: "success",
  agotado: "info",
  vencido: "warning",
  congelado: "neutral",
  cancelado: "error",
};

const ETIQUETA_OPERACION: Record<string, string> = {
  congelar: "Congelado",
  reactivar: "Reactivado",
  extender: "Vigencia extendida",
  transferir: "Transferido",
  cancelar: "Cancelado",
  ajustar: "Saldo ajustado",
  vencer: "Vencido",
};

export function PaquetesPestana() {
  const [vista, setVista] = useState<"catalogo" | "vendidos" | "finanzas">("catalogo");
  return (
    <div className="flex flex-col gap-4">
      <ControlSegmentado
        etiqueta="Qué mirar de los paquetes"
        valor={vista}
        onCambio={setVista}
        opciones={[
          { valor: "catalogo", etiqueta: "Catálogo" },
          { valor: "vendidos", etiqueta: "Vendidos" },
          { valor: "finanzas", etiqueta: "Pasivo y rentabilidad" },
        ]}
      />
      {vista === "catalogo" && <Catalogo />}
      {vista === "vendidos" && <Vendidos />}
      {vista === "finanzas" && <Finanzas />}
    </div>
  );
}

// ---------------------------------------------------------------------
// 1. EL CATÁLOGO (§A1)
// ---------------------------------------------------------------------

function Catalogo() {
  const toast = useToast();
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [categorias, setCategorias] = useState<CategoriaPaquete[]>([]);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<Plantilla | "nueva" | null>(null);
  // ---------------------------------------------------------------
  // POR OMISION, SOLO LA VERSION VIGENTE
  // ---------------------------------------------------------------
  //
  // DEFECTO REAL, reportado por Medicavet: «al editar un paquete y
  // grabar, se crea un paquete duplicado». No se duplica — el guardado
  // VERSIONA: deja la anterior como no vigente y crea la siguiente,
  // porque los paquetes ya vendidos siguen apuntando a la version con la
  // que se vendieron, y eso esta bien.
  //
  // Lo que estaba mal es lo que la pantalla mostraba: pedia el catalogo
  // SIN filtrar, asi que despues de editar aparecian dos filas. Decia
  // «version 1 (version anterior)» y «version 2» en letra chica, pero lo
  // que la clinica ve son dos paquetes donde antes habia uno.
  //
  // El historial no se esconde: se pide.
  const [verHistorial, setVerHistorial] = useState(false);
  const [borrando, setBorrando] = useState<Plantilla | null>(null);
  const [borrandoAhora, setBorrandoAhora] = useState(false);

  const cargar = useCallback(() => {
    setCargando(true);
    paquetesApi
      .plantillas(!verHistorial)
      .then((r) => {
        setPlantillas(r.plantillas);
        setCategorias(r.categorias);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar el catálogo."))
      .finally(() => setCargando(false));
  }, [toast, verHistorial]);

  useEffect(cargar, [cargar]);

  if (cargando) return <LoadingState />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <p className="max-w-3xl text-sm text-text-muted">
          Un paquete es un servicio que el cliente paga antes de recibir. Mientras no lo consuma, la
          clínica se lo debe: por eso el precio, el valor de referencia de cada sesión y el margen se
          deciden acá y no en el mostrador.
        </p>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Button onClick={() => setEditando("nueva")}>Nuevo paquete</Button>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <input
              type="checkbox"
              checked={verHistorial}
              onChange={(e) => setVerHistorial(e.target.checked)}
            />
            Ver versiones anteriores
          </label>
        </div>
      </div>

      {plantillas.length === 0 ? (
        <EmptyState
          titulo="Todavía no hay paquetes"
          texto="Arme el primero: por ejemplo, cinco baños con un 20 % de ahorro y seis meses de vigencia."
          accion={<Button onClick={() => setEditando("nueva")}>Nuevo paquete</Button>}
        />
      ) : (
        <Table
          data={plantillas}
          rowKey={(p) => p.id}
          columns={[
            {
              key: "nombre",
              header: "Paquete",
              render: (p: Plantilla) => (
                <div>
                  <p className="font-semibold text-text-primary">{p.nombre}</p>
                  <p className="text-xs text-text-muted">
                    {p.codigo} · versión {p.version}
                    {p.vigente ? "" : " (versión anterior)"}
                  </p>
                </div>
              ),
            },
            {
              key: "categoria",
              header: "Categoría",
              render: (p: Plantilla) =>
                categorias.find((c) => c.clave === p.categoria)?.etiqueta ?? p.categoria,
            },
            {
              key: "precio",
              header: "Precio",
              render: (p: Plantilla) => colones(Number(p.precio)),
            },
            {
              key: "componentes",
              header: "Incluye",
              render: (p: Plantilla) => (
                <span className="text-xs text-text-muted">
                  {p.componentes.map((c) => `${c.cantidad} × ${c.etiqueta}`).join(" · ")}
                </span>
              ),
            },
            {
              key: "vigencia",
              header: "Vigencia",
              render: (p: Plantilla) =>
                `${p.vigenciaDias} días desde ${
                  p.vigenciaDesde === "primer_uso" ? "el primer uso" : "la compra"
                }`,
            },
            {
              key: "vendidos",
              header: "Vendidos",
              render: (p: Plantilla) => String(p.vendidos),
            },
            {
              key: "activa",
              header: "Estado",
              render: (p: Plantilla) =>
                p.activa ? (
                  <Badge variant="success">A la venta</Badge>
                ) : (
                  <Badge variant="neutral">Fuera de venta</Badge>
                ),
            },
            {
              key: "acciones",
              header: "",
              render: (p: Plantilla) => (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditando(p)}>
                    Editar
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      paquetesApi
                        .activar(p.id, !p.activa)
                        .then(() => {
                          toast.exito(p.activa ? "Sacado de la venta." : "Puesto a la venta.");
                          cargar();
                        })
                        .catch((e) =>
                          toast.error(e instanceof Error ? e.message : "No se pudo cambiar.")
                        )
                    }
                  >
                    {p.activa ? "Sacar de venta" : "Poner a la venta"}
                  </Button>
                  {/* BORRAR, SOLO SI NUNCA SE VENDIO.
                      El boton aparece igual cuando hay ventas, y el
                      servidor contesta 409 con el motivo: esconderlo
                      dejaria a la clinica sin saber por que no puede.
                      Lo que NO se hace es borrar un paquete vendido —es
                      dinero que el cliente pago y sesiones que la clinica
                      debe—. */}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setBorrando(p)}
                  >
                    Eliminar
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      {borrando && (
        <Modal
          open
          onClose={() => setBorrando(null)}
          title={`Eliminar «${borrando.nombre}»`}
          tipo="consulta"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setBorrando(null)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                disabled={borrandoAhora}
                onClick={() => {
                  setBorrandoAhora(true);
                  paquetesApi
                    .borrarPlantilla(borrando.id)
                    .then((r) => {
                      toast.exito(
                        r.borradas === 1
                          ? "Eliminado."
                          : `Eliminado, con sus ${r.borradas} versiones.`
                      );
                      setBorrando(null);
                      cargar();
                    })
                    .catch((e) =>
                      toast.error(e instanceof Error ? e.message : "No se pudo eliminar.")
                    )
                    .finally(() => setBorrandoAhora(false));
                }}
              >
                Eliminar
              </Button>
            </div>
          }
        >
          <p className="text-sm text-text-muted">
            {borrando.vendidos > 0
              ? `Este paquete ya se vendió ${borrando.vendidos} vez(ces): no se puede eliminar. Sacalo de la venta; los paquetes que los clientes ya compraron siguen valiendo.`
              : "Nunca se vendió, así que se elimina del catálogo con todas sus versiones. No afecta a ningún cliente."}
          </p>
        </Modal>
      )}

      {editando && (
        <ConstructorDePlantilla
          plantilla={editando === "nueva" ? null : editando}
          categorias={categorias}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}

/**
 * EL CONSTRUCTOR DE PLANTILLAS.
 *
 * LA ECONOMÍA SE CALCULA EN EL SERVIDOR, no acá. El precio de lista de
 * cada componente y su costo salen del inventario y de la receta del
 * servicio; calcularlos en el navegador sería una segunda definición de
 * costo que un día va a diferir de la del 10b. Lo que hace esta pantalla
 * es pedirla cada vez que cambia algo que la afecta.
 *
 * EDITAR UNA PLANTILLA VENDIDA CREA UNA VERSIÓN NUEVA, y la pantalla lo
 * dice antes de guardar: quien compró «5 baños» sigue teniendo 5 aunque
 * mañana el paquete pase a 4.
 */
function ConstructorDePlantilla({
  plantilla,
  categorias,
  onCerrar,
  onGuardado,
}: {
  plantilla: Plantilla | null;
  categorias: CategoriaPaquete[];
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [codigo, setCodigo] = useState(plantilla?.codigo ?? "");
  const [nombre, setNombre] = useState(plantilla?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(plantilla?.descripcion ?? "");
  const [categoria, setCategoria] = useState(plantilla?.categoria ?? categorias[0]?.clave ?? "otro");
  const [precio, setPrecio] = useState(plantilla ? String(plantilla.precio) : "");
  const [alcance, setAlcance] = useState(plantilla?.alcance ?? "una_mascota");
  const [vigenciaDias, setVigenciaDias] = useState(String(plantilla?.vigenciaDias ?? 180));
  const [vigenciaDesde, setVigenciaDesde] = useState(plantilla?.vigenciaDesde ?? "compra");
  const [alVencer, setAlVencer] = useState(plantilla?.alVencer ?? "se_pierde");
  const [graciaDias, setGraciaDias] = useState(String(plantilla?.graciaDias ?? 15));
  const [cancelacion, setCancelacion] = useState(plantilla?.cancelacion ?? "con_cargo");
  const [cancelacionCargoPct, setCancelacionCargoPct] = useState(
    String(plantilla?.cancelacionCargoPct ?? 10)
  );
  const [facturaAl, setFacturaAl] = useState(plantilla?.facturaAl ?? "vender");
  // LOS DOS CAMPOS FISCALES, que la pantalla NO TENÍA (defecto del
  // 2026-12-01). El modelo los guardaba desde el 15b y el editor no los
  // pedía, así que toda plantilla nacía sin tarifa y el paquete se
  // vendía sin IVA. Es el mismo patrón que los tipos de cita sin
  // servicio: no faltaba el setter, faltaba el campo.
  const [codigoCabys, setCodigoCabys] = useState(plantilla?.codigoCabys ?? "");
  const [codigoTarifaIva, setCodigoTarifaIva] = useState(plantilla?.codigoTarifaIva ?? "");
  // LAS TARIFAS SALEN DEL CATALOGO DE LA BASE, no de una lista escrita
  // acá: son las once de Hacienda y cambian por ley, no por pantalla.
  const [tarifas, setTarifas] = useState<Array<{ codigo: string; nombre: string }>>([]);
  useEffect(() => {
    inventarioApi
      .catalogos()
      .then((c) => setTarifas(c.tarifasIva.map((t) => ({ codigo: t.codigo, nombre: t.nombre }))))
      .catch(() => setTarifas([]));
  }, []);
  const [permiteCongelar, setPermiteCongelar] = useState(plantilla?.permiteCongelar ?? true);
  const [permiteTransferir, setPermiteTransferir] = useState(plantilla?.permiteTransferir ?? false);
  const [venderEnAtencion, setVenderEnAtencion] = useState(plantilla?.venderEnAtencion ?? true);
  const [componentes, setComponentes] = useState<ComponenteDePlantilla[]>(
    plantilla?.componentes.map((c) => ({
      id: c.id,
      etiqueta: c.etiqueta,
      presentacionId: c.presentacionId,
      servicioId: c.servicioId,
      grupo: c.grupo,
      cantidad: Number(c.cantidad),
      intervaloMinDias: c.intervaloMinDias,
      valorReferencia: Number(c.valorReferencia),
    })) ?? [{ etiqueta: "", cantidad: 1 }]
  );
  /**
   * El catalogo de servicios activos, para que cada componente cubra uno
   * de verdad y no una etiqueta escrita a mano.
   */
  const [servicios, setServicios] = useState<
    Array<{ id: string; nombre: string; precio: number }>
  >([]);
  useEffect(() => {
    inventarioApi
      .servicios()
      .then((r) =>
        setServicios(
          r.servicios.map((x) => ({ id: x.id, nombre: x.nombre, precio: Number(x.precio) }))
        )
      )
      .catch(() => setServicios([]));
  }, []);

  const [economia, setEconomia] = useState<EconomiaDelPaquete | null>(null);
  const [autorizarMargen, setAutorizarMargen] = useState(false);
  const [guardando, setGuardando] = useState(false);

  // LA ECONOMÍA, cada vez que cambia el precio o los componentes. Con
  // un retardo corto para no pedirla por cada tecla.
  useEffect(() => {
    const t = window.setTimeout(() => {
      paquetesApi
        .economia({
          precio: precio ? Number(precio) : null,
          descuentoPct: null,
          componentes,
        })
        .then(setEconomia)
        .catch(() => setEconomia(null));
    }, 400);
    return () => window.clearTimeout(t);
  }, [precio, componentes]);

  const cuerpo = useMemo(
    () => ({
      codigo: codigo.trim(),
      nombre: nombre.trim(),
      descripcion: descripcion.trim() || null,
      categoria,
      precio: precio ? Number(precio) : null,
      descuentoPct: null,
      alcance,
      vigenciaDias: Number(vigenciaDias),
      vigenciaDesde,
      alVencer,
      graciaDias: alVencer === "gracia" ? Number(graciaDias) : null,
      cancelacion,
      cancelacionCargoPct: Number(cancelacionCargoPct),
      facturaAl,
      codigoCabys: codigoCabys.trim() || null,
      codigoTarifaIva: codigoTarifaIva || null,
      permiteCongelar,
      permiteTransferir,
      venderEnAtencion,
      activa: plantilla?.activa ?? true,
      componentes,
      autorizarMargen,
    }),
    [
      codigo,
      nombre,
      descripcion,
      categoria,
      precio,
      alcance,
      vigenciaDias,
      vigenciaDesde,
      alVencer,
      graciaDias,
      cancelacion,
      cancelacionCargoPct,
      facturaAl,
      codigoCabys,
      codigoTarifaIva,
      permiteCongelar,
      permiteTransferir,
      venderEnAtencion,
      componentes,
      autorizarMargen,
      plantilla,
    ]
  );

  const guardar = async () => {
    setGuardando(true);
    try {
      await paquetesApi.guardarPlantilla(cuerpo);
      toast.exito(
        plantilla
          ? "Guardado. Los paquetes ya vendidos siguen con su versión."
          : "Paquete creado."
      );
      onGuardado();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  const { dialogo } = useCambiosSinGuardar({
    hayCambios: nombre.trim().length > 0 || codigo.trim().length > 0,
    onGuardar: guardar,
    queSePierde: "el paquete que está armando",
  });

  return (
    <Modal
      open
      onClose={onCerrar}
      ancho="xl"
      title={plantilla ? `Editar «${plantilla.nombre}»` : "Nuevo paquete"}
      description={
        plantilla && plantilla.vendidos > 0
          ? `Este paquete tiene ${plantilla.vendidos} vendidos. Guardar crea la versión ${
              plantilla.version + 1
            }: los ya vendidos no cambian.`
          : "Lo que arme acá es lo que el mostrador va a poder vender."
      }
      hayCambios={nombre.trim().length > 0}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      }
    >
      {dialogo}
      <div className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Código"
            name="codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            disabled={Boolean(plantilla)}
          />
          <Input
            label="Nombre"
            name="nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
          <Select
            label="Categoría"
            name="categoria"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
            options={categorias.map((c) => ({ value: c.clave, label: c.etiqueta }))}
          />
          <Input
            label="Precio al cliente (₡)"
            name="precio"
            type="number"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
          />
        </div>

        <Input
          label="Descripción (lo que el cliente va a leer)"
          name="descripcion"
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
        />

        {/* LOS COMPONENTES */}
        <div>
          <p className="text-sm font-semibold text-text-primary">Qué incluye</p>
          <p className="mb-2 text-xs text-text-muted">
            El valor de referencia es la parte contable: con él se reconoce el ingreso al consumir y
            se calcula el reembolso. Si lo deja vacío, se reparte el descuento del paquete en
            proporción al precio de lista de cada servicio.
          </p>
          <div className="flex flex-col gap-2">
            {componentes.map((c, i) => (
              <div key={i} className="grid gap-2 rounded-lg bg-background p-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  {/* QUÉ CUBRE, DEL CATÁLOGO — defecto del 2026-12-01.
                      «Qué es» era texto libre y nunca fijaba
                      `servicioId`, pero el backend exige que cada
                      componente cubra un producto, un servicio o un
                      grupo: un paquete armado desde esta pantalla nacía
                      con componentes que no cubrían nada, así que la
                      caja no podía descontar una sesión contra ellos.

                      Es el mismo patrón que el tipo de cita sin
                      servicio: el modelo guardaba el vínculo y la
                      pantalla pedía una etiqueta.

                      LA ETIQUETA SIGUE EXISTIENDO y se precarga del
                      servicio: es lo que el cliente lee en su paquete, y
                      una clínica puede querer llamarle «Baño grande» a
                      lo que en el catálogo es «Baño y corte». */}
                  <Select
                    label="Qué cubre"
                    name={`comp-servicio-${i}`}
                    value={c.servicioId ?? ""}
                    onChange={(e) => {
                      const servicioId = e.target.value || null;
                      const srv = servicios.find((x) => x.id === servicioId);
                      setComponentes((cs) =>
                        cs.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                servicioId,
                                etiqueta: x.etiqueta?.trim() ? x.etiqueta : (srv?.nombre ?? ""),
                                valorReferencia: x.valorReferencia ?? srv?.precio ?? null,
                              }
                            : x
                        )
                      );
                    }}
                    options={[
                      { value: "", label: "Elija el servicio del catálogo" },
                      ...servicios.map((x) => ({
                        value: x.id,
                        label: `${x.nombre} — ${colones(x.precio)}`,
                      })),
                    ]}
                  />
                  <Input
                    label="Cómo se llama en el paquete"
                    name={`comp-etiqueta-${i}`}
                    value={c.etiqueta}
                    onChange={(e) =>
                      setComponentes((cs) =>
                        cs.map((x, j) => (i === j ? { ...x, etiqueta: e.target.value } : x))
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Cantidad"
                    name={`comp-cantidad-${i}`}
                    type="number"
                    value={String(c.cantidad)}
                    onChange={(e) =>
                      setComponentes((cs) =>
                        cs.map((x, j) =>
                          i === j ? { ...x, cantidad: Number(e.target.value) } : x
                        )
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Intervalo mín. (días)"
                    name={`comp-intervalo-${i}`}
                    type="number"
                    value={c.intervaloMinDias ? String(c.intervaloMinDias) : ""}
                    onChange={(e) =>
                      setComponentes((cs) =>
                        cs.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                intervaloMinDias: e.target.value ? Number(e.target.value) : null,
                              }
                            : x
                        )
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Valor de ref. (₡)"
                    name={`comp-valor-${i}`}
                    type="number"
                    value={c.valorReferencia ? String(c.valorReferencia) : ""}
                    onChange={(e) =>
                      setComponentes((cs) =>
                        cs.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                valorReferencia: e.target.value ? Number(e.target.value) : null,
                              }
                            : x
                        )
                      )
                    }
                  />
                </div>
                <div className="flex items-end sm:col-span-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setComponentes((cs) => cs.filter((_, j) => j !== i))}
                  >
                    Quitar
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => setComponentes((cs) => [...cs, { etiqueta: "", cantidad: 1 }])}
          >
            Agregar lo que incluye
          </Button>
        </div>

        {/* LA ECONOMÍA, ANTES DE GUARDAR */}
        {economia && (
          <Card>
            <CardTitle>
              La economía de este paquete{" "}
              <QueSignifica clave="fidelizacion.paquetes" que="el pasivo de los paquetes" />
            </CardTitle>
            <CardDescription>
              Lo que el cliente ahorra y lo que le queda a la clínica, con la misma definición de
              costo que la pantalla de rentabilidad.
            </CardDescription>
            <div className={`mt-3 ${REJILLA_DE_TARJETAS}`}>
              <KpiCard
                titulo="Precio de lista"
                valor={colones(economia.precioDeLista)}
                metrica="ingresos"
                detalle="Lo mismo, suelto"
              />
              <KpiCard
                titulo="Ahorro del cliente"
                valor={colones(economia.ahorroCliente)}
                metrica="descuento"
                detalle={economia.ahorroPct === null ? "Sin precio de lista" : pct(economia.ahorroPct)}
              />
              <KpiCard
                titulo="Costo de entregarlo"
                valor={colones(economia.costoEstimado)}
                metrica="costo"
                detalle={
                  economia.componentesSinCosto > 0
                    ? `${economia.componentesSinCosto} sin costo cargado: el costo está bajo`
                    : "Todos los componentes tienen costo"
                }
                valorEstado={economia.componentesSinCosto > 0 ? "aviso" : "normal"}
              />
              <KpiCard
                titulo="Margen"
                valor={colones(economia.margen)}
                metrica="margen"
                detalle={`${pct(economia.margenPct)} · mínimo de la clínica ${pct(
                  economia.margenMinimo
                )}`}
                valorEstado={economia.bajoElMinimo ? "error" : "exito"}
              />
            </div>
            {economia.componentesSinCosto > 0 && (
              <p className="mt-3 rounded-lg bg-warning/20 px-4 py-3 text-sm text-text-primary">
                {economia.componentesSinCosto} de los componentes no tienen costo cargado. El margen
                de arriba está calculado con un costo incompleto: es MEJOR de lo que va a ser.
              </p>
            )}
            {economia.bajoElMinimo && (
              <div className="mt-3 rounded-lg bg-error/15 px-4 py-3">
                <p className="text-sm font-semibold text-text-primary">
                  El margen queda por debajo del mínimo de la clínica.
                </p>
                <label className="mt-2 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={autorizarMargen}
                    onChange={(e) => setAutorizarMargen(e.target.checked)}
                  />
                  <span>
                    Lo autorizo con mi usuario. Queda registrado quién lo autorizó y cuándo.
                  </span>
                </label>
              </div>
            )}
          </Card>
        )}

        {/* LAS REGLAS */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Para qué mascotas"
            name="alcance"
            value={alcance}
            onChange={(e) => setAlcance(e.target.value as typeof alcance)}
            options={[
              { value: "una_mascota", label: "Una sola mascota, la de la compra" },
              { value: "compartido", label: "Compartido entre las mascotas del cliente" },
              { value: "cualquier_mascota", label: "Cualquier mascota del cliente" },
            ]}
          />
          <Input
            label="Vigencia (días)"
            name="vigenciaDias"
            type="number"
            value={vigenciaDias}
            onChange={(e) => setVigenciaDias(e.target.value)}
          />
          <Select
            label="La vigencia empieza"
            name="vigenciaDesde"
            value={vigenciaDesde}
            onChange={(e) => setVigenciaDesde(e.target.value as typeof vigenciaDesde)}
            options={[
              { value: "compra", label: "Al comprarlo" },
              { value: "primer_uso", label: "En el primer uso" },
            ]}
          />
          <Select
            label="Qué pasa si vence con sesiones sin usar"
            name="alVencer"
            value={alVencer}
            onChange={(e) => setAlVencer(e.target.value as typeof alVencer)}
            options={[
              { value: "se_pierde", label: "Se pierde (se reconoce como ingreso)" },
              { value: "credito", label: "Queda como crédito a favor del cliente" },
              { value: "gracia", label: "Se da una prórroga, una sola vez" },
            ]}
          />
          {alVencer === "gracia" && (
            <Input
              label="Días de prórroga"
              name="graciaDias"
              type="number"
              value={graciaDias}
              onChange={(e) => setGraciaDias(e.target.value)}
            />
          )}
          <Select
            label="Si el cliente cancela"
            name="cancelacion"
            value={cancelacion}
            onChange={(e) => setCancelacion(e.target.value as typeof cancelacion)}
            options={[
              { value: "sin_reembolso", label: "Sin reembolso" },
              { value: "con_cargo", label: "Se devuelve lo no usado menos un cargo" },
              { value: "completo", label: "Se devuelve todo lo no usado" },
            ]}
          />
          {cancelacion === "con_cargo" && (
            <Input
              label="Cargo por cancelar (%)"
              name="cancelacionCargoPct"
              type="number"
              value={cancelacionCargoPct}
              onChange={(e) => setCancelacionCargoPct(e.target.value)}
            />
          )}
          <Select
            label="Cuándo se factura"
            name="facturaAl"
            value={facturaAl}
            onChange={(e) => setFacturaAl(e.target.value as typeof facturaAl)}
            options={[
              { value: "vender", label: "Al vender el paquete" },
              { value: "consumir", label: "A medida que se consume" },
            ]}
          />
          <Input
            label="Código CABYS"
            name="codigoCabys"
            value={codigoCabys}
            onChange={(e) => setCodigoCabys(e.target.value)}
            maxLength={13}
            placeholder="8312300000000"
          />
          <Select
            label="Tarifa de impuesto"
            name="codigoTarifaIva"
            value={codigoTarifaIva}
            onChange={(e) => setCodigoTarifaIva(e.target.value)}
            options={[
              { value: "", label: "Sin elegir" },
              ...tarifas.map((t) => ({ value: t.codigo, label: t.nombre })),
            ]}
          />
        </div>

        {/* POR QUÉ NO SE PUEDE ACTIVAR SIN ESTO, dicho antes de que el
            guardado falle. El backend lo valida igual —es él el que
            manda— y acá se explica, que es lo que el prompt pide. */}
        {facturaAl === "vender" && (!codigoCabys.trim() || !codigoTarifaIva) && (
          <p className="rounded-lg border border-warning/40 bg-warning/5 px-4 py-3 text-xs text-text-primary">
            <strong>Este paquete no se va a poder activar.</strong> Facturando al vender, el
            paquete es una línea del comprobante: Hacienda le exige el <strong>CABYS</strong> y
            una <strong>tarifa de impuesto</strong>. Sin la tarifa se cobraría sin IVA y el
            comprobante lo declararía igual. Si el paquete de verdad no lleva IVA, la tarifa es{" "}
            <strong>exenta</strong>, que también se declara.
          </p>
        )}
        {facturaAl === "consumir" && (
          <p className="rounded-lg bg-background px-4 py-3 text-xs text-text-muted">
            Facturando al consumir, la venta entra como <strong>saldo a favor del cliente, sin
            IVA</strong>, y el impuesto lo paga cada sesión con la tarifa del servicio que se
            usa. Por eso acá el CABYS y la tarifa del paquete no hacen falta.
          </p>
        )}

        {/* EL AVISO DEL CONTADOR: el prompt lo deja configurable y
            marcado a propósito, y la pantalla es el lugar donde eso
            tiene que estar escrito. */}
        <p className="rounded-lg bg-background px-4 py-3 text-xs text-text-muted">
          <strong>Para validar con su contador:</strong> cuándo se factura un paquete es una
          decisión fiscal, no de software. Facturar al vender cobra el IVA de una vez; facturar al
          consumir lo cobra sesión por sesión. Vetline hace las dos: la que elija acá es la que se
          va a aplicar.
        </p>

        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={permiteCongelar}
              onChange={(e) => setPermiteCongelar(e.target.checked)}
            />
            <span>Se puede congelar (viaje o enfermedad de la mascota)</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={permiteTransferir}
              onChange={(e) => setPermiteTransferir(e.target.checked)}
            />
            <span>Se puede transferir a otra mascota o a otro cliente</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={venderEnAtencion}
              onChange={(e) => setVenderEnAtencion(e.target.checked)}
            />
            <span>Se puede ofrecer durante la atención, no solo en el mostrador</span>
          </label>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// 2. LOS VENDIDOS (§A4, §A5)
// ---------------------------------------------------------------------

function Vendidos() {
  const toast = useToast();
  const [paquetes, setPaquetes] = useState<PaqueteVendidoEnLista[]>([]);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [estado, setEstado] = useState("");
  const [plantillaId, setPlantillaId] = useState("");
  const [venceAntesDe, setVenceAntesDe] = useState("");
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState<PaqueteVendidoEnLista | null>(null);

  const cargar = useCallback(() => {
    setCargando(true);
    paquetesApi
      .vendidos({
        estado: estado || undefined,
        plantillaId: plantillaId || undefined,
        venceAntesDe: venceAntesDe || undefined,
      })
      .then((r) => setPaquetes(r.paquetes))
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, [estado, plantillaId, venceAntesDe, toast]);

  useEffect(cargar, [cargar]);
  useEffect(() => {
    paquetesApi
      .plantillas()
      .then((r) => setPlantillas(r.plantillas))
      .catch(() => undefined);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Select
          label="Estado"
          name="estado"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
          options={[
            { value: "", label: "Todos" },
            { value: "vigente", label: "Vigentes" },
            { value: "agotado", label: "Agotados" },
            { value: "vencido", label: "Vencidos" },
            { value: "congelado", label: "Congelados" },
            { value: "cancelado", label: "Cancelados" },
          ]}
        />
        <Select
          label="Paquete"
          name="plantillaId"
          value={plantillaId}
          onChange={(e) => setPlantillaId(e.target.value)}
          options={[
            { value: "", label: "Todos" },
            ...plantillas.map((p) => ({ value: p.id, label: `${p.nombre} (v${p.version})` })),
          ]}
        />
        <Input
          label="Vence antes de"
          name="venceAntesDe"
          type="date"
          value={venceAntesDe}
          onChange={(e) => setVenceAntesDe(e.target.value)}
        />
      </div>

      {cargando ? (
        <LoadingState />
      ) : paquetes.length === 0 ? (
        <EmptyState
          titulo="Ningún paquete con esos filtros"
          texto="Pruebe sin filtros, o venda el primero desde la caja."
        />
      ) : (
        <>
          <p className="text-sm text-text-muted">
            {paquetes.length} paquete{paquetes.length === 1 ? "" : "s"} · la clínica debe{" "}
            <strong>{colones(paquetes.reduce((a, p) => a + Number(p.pasivo), 0))}</strong> en
            servicios ya pagados y no entregados.
          </p>
          <Table
            data={paquetes}
            rowKey={(p) => p.id}
            columns={[
              {
                key: "cliente",
                header: "Cliente",
                render: (p: PaqueteVendidoEnLista) => (
                  <div>
                    <p className="font-semibold text-text-primary">{p.cliente}</p>
                    <p className="text-xs text-text-muted">{p.paciente ?? "Cualquier mascota"}</p>
                  </div>
                ),
              },
              {
                key: "plantilla",
                header: "Paquete",
                render: (p: PaqueteVendidoEnLista) => p.plantilla,
              },
              {
                key: "estado",
                header: "Estado",
                render: (p: PaqueteVendidoEnLista) => (
                  <Badge variant={COLOR_ESTADO[p.estado] ?? "neutral"}>
                    {ETIQUETA_ESTADO[p.estado] ?? p.estado}
                  </Badge>
                ),
              },
              {
                key: "uso",
                header: "Usado",
                render: (p: PaqueteVendidoEnLista) => `${p.usado} de ${p.total}`,
              },
              {
                key: "venceEn",
                header: "Vence",
                render: (p: PaqueteVendidoEnLista) => p.venceEn,
              },
              {
                key: "precioCobrado",
                header: "Cobrado",
                render: (p: PaqueteVendidoEnLista) => colones(Number(p.precioCobrado)),
              },
              {
                key: "pasivo",
                header: "Se le debe",
                render: (p: PaqueteVendidoEnLista) => colones(Number(p.pasivo)),
              },
              {
                key: "acciones",
                header: "",
                render: (p: PaqueteVendidoEnLista) => (
                  <Button variant="secondary" size="sm" onClick={() => setAbierto(p)}>
                    Ver y operar
                  </Button>
                ),
              },
            ]}
          />
        </>
      )}

      {abierto && (
        <DetalleDePaquete
          paquete={abierto}
          onCerrar={() => setAbierto(null)}
          onCambio={() => {
            setAbierto(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}

/**
 * EL DETALLE DE UN PAQUETE VENDIDO: su historial de consumos, sus
 * operaciones y las cinco acciones.
 *
 * EL REEMBOLSO SE MUESTRA ANTES DE CANCELAR. Es la clase de número que
 * el cliente discute en el mostrador, y quien atiende tiene que poder
 * decirlo antes de apretar nada.
 */
function DetalleDePaquete({
  paquete,
  onCerrar,
  onCambio,
}: {
  paquete: PaqueteVendidoEnLista;
  onCerrar: () => void;
  onCambio: () => void;
}) {
  const toast = useToast();
  const [consumos, setConsumos] = useState<ConsumoDePaquete[]>([]);
  const [operaciones, setOperaciones] = useState<OperacionDePaquete[]>([]);
  const [reembolso, setReembolso] = useState<Reembolso | null>(null);
  const [cargando, setCargando] = useState(true);
  const [accion, setAccion] = useState<
    "congelar" | "reactivar" | "extender" | "cancelar" | "transferir" | "ajustar" | null
  >(null);
  const [motivo, setMotivo] = useState("");
  const [dias, setDias] = useState("30");
  const [comoCredito, setComoCredito] = useState(true);
  // TRANSFERIR Y AJUSTAR existían solo por API (A5 quedó parcial por
  // eso). El verificador las probaba, así que funcionaban; pero por la
  // §12 de la guía, una operación a la que no se llega desde la pantalla
  // no existe para la clínica.
  const [aQuien, setAQuien] = useState<ReceptorEncontrado | null>(null);
  const [buscaDestino, setBuscaDestino] = useState("");
  const { clientes: destinos, error: errorBusquedaDestino, limpiar: limpiarDestinos } =
    useBuscarClientes(buscaDestino);
  const [componenteId, setComponenteId] = useState("");
  const [usado, setUsado] = useState("0");
  // Los saldos y los dos permisos salen del DETALLE y no de la fila de
  // la lista: la lista trae lo que se muestra en una tabla, y pedirle
  // además lo que hace falta para operar la habría hecho cargar siete
  // columnas más para todas las filas.
  const [detalle, setDetalle] = useState<{
    propietarioId: string;
    permiteTransferir: boolean;
    saldos: Array<{ componenteId: string; etiqueta: string; usado: number; total: number }>;
  } | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    setCargando(true);
    paquetesApi
      .detalle(paquete.id)
      .then((r) => {
        setConsumos(r.consumos);
        setOperaciones(r.operaciones);
        setReembolso(r.reembolso);
        setDetalle({
          propietarioId: r.propietarioId,
          permiteTransferir: r.permiteTransferir,
          saldos: r.saldos,
        });
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar el detalle."))
      .finally(() => setCargando(false));
  }, [paquete.id, toast]);

  // A quién se le transfiere. Mismo buscador tolerante que el resto del
  // sistema —por nombre, cédula, teléfono o mascota—: un paquete se
  // transfiere a un cliente, no a un texto.
  const ejecutar = async () => {
    if (motivo.trim().length < 4) {
      toast.error("Escriba el motivo: queda asentado con su nombre.");
      return;
    }
    setTrabajando(true);
    try {
      if (accion === "congelar") await paquetesApi.congelar(paquete.id, motivo);
      if (accion === "reactivar") {
        const r = await paquetesApi.reactivar(paquete.id, motivo);
        toast.exito(`Reactivado. Vence el ${r.venceEn} (se le sumaron ${r.diasCongelado} días).`);
      }
      if (accion === "extender") await paquetesApi.extender(paquete.id, Number(dias), motivo);
      if (accion === "transferir") {
        if (!aQuien) {
          toast.error("Elija a quién se le transfiere.");
          setTrabajando(false);
          return;
        }
        await paquetesApi.transferir(paquete.id, { propietarioId: aQuien.id, motivo });
        toast.exito(`Transferido a ${aQuien.nombre}.`);
      }
      if (accion === "ajustar") {
        if (!componenteId) {
          toast.error("Elija qué componente se ajusta.");
          setTrabajando(false);
          return;
        }
        await paquetesApi.ajustar(paquete.id, {
          componenteId,
          usado: Number(usado),
          motivo,
        });
        toast.exito("Saldo ajustado. Queda asentado con su nombre y su motivo.");
      }
      if (accion === "cancelar") {
        const r = await paquetesApi.cancelar(paquete.id, { motivo, comoCredito });
        toast.exito(
          comoCredito
            ? `Cancelado. Le quedan ${colones(r.aDevolver)} de crédito a favor.`
            : `Cancelado. Hay que devolverle ${colones(r.aDevolver)} por caja o facturación.`
        );
      }
      if (accion !== "reactivar" && accion !== "cancelar") toast.exito("Listo.");
      onCambio();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo.");
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <Modal
      open
      onClose={onCerrar}
      ancho="xl"
      tipo="consulta"
      title={`${paquete.plantilla} — ${paquete.cliente}`}
      description={`${ETIQUETA_ESTADO[paquete.estado] ?? paquete.estado} · ${paquete.usado} de ${
        paquete.total
      } usado · vence el ${paquete.venceEn}`}
    >
      {cargando ? (
        <LoadingState />
      ) : (
        <div className="flex flex-col gap-5">
          <div className={REJILLA_DE_TARJETAS}>
            <KpiCard
              titulo="Cobrado"
              valor={colones(Number(paquete.precioCobrado))}
              metrica="ingresos"
            />
            <KpiCard
              titulo="Se le debe"
              valor={colones(Number(paquete.pasivo))}
              metrica="saldo"
              detalle="Valor de referencia de lo que no usó"
              valorEstado={Number(paquete.pasivo) > 0 ? "aviso" : "neutro"}
            />
            {reembolso && (
              <KpiCard
                titulo="Si cancela hoy"
                valor={colones(reembolso.aDevolver)}
                metrica="descuento"
                detalle={reembolso.explicacion}
              />
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {paquete.estado === "vigente" && (
              <Button variant="secondary" onClick={() => setAccion("congelar")}>
                Congelar
              </Button>
            )}
            {paquete.estado === "congelado" && (
              <Button variant="secondary" onClick={() => setAccion("reactivar")}>
                Reactivar
              </Button>
            )}
            {paquete.estado !== "cancelado" && (
              <>
                <Button variant="secondary" onClick={() => setAccion("extender")}>
                  Extender la vigencia
                </Button>
                {/* SOLO SI LA PLANTILLA LO PERMITE. El botón no existe
                    cuando no corresponde, en vez de existir y contestar
                    «esa plantilla no permite transferir». */}
                {detalle?.permiteTransferir &&
                  (paquete.estado === "vigente" || paquete.estado === "congelado") && (
                    <Button variant="secondary" onClick={() => setAccion("transferir")}>
                      Transferir a otro cliente
                    </Button>
                  )}
                <Button variant="ghost" onClick={() => setAccion("ajustar")}>
                  Corregir el saldo
                </Button>
                <Button variant="secondary" onClick={() => setAccion("cancelar")}>
                  Cancelar el paquete
                </Button>
              </>
            )}
          </div>

          {accion && (
            <div className="rounded-lg bg-background p-4">
              <p className="text-sm font-semibold text-text-primary">
                {accion === "congelar" && "Congelar el paquete"}
                {accion === "reactivar" && "Reactivarlo (se le suman los días congelados)"}
                {accion === "extender" && "Extender la vigencia"}
                {accion === "cancelar" && "Cancelar el paquete"}
                {accion === "transferir" && "Transferir el paquete a otro cliente"}
                {accion === "ajustar" && "Corregir el saldo de un componente"}
              </p>
              {accion === "transferir" && (
                <p className="mt-1 text-xs text-text-muted">
                  Lo que ya se usó <strong>no se mueve</strong>: queda en el historial de quien lo
                  usó. Lo que se transfiere es el saldo que queda.
                </p>
              )}
              {accion === "ajustar" && (
                <p className="mt-1 text-xs text-text-muted">
                  Para cuando una sesión se registró mal o se dio sin descontar. No borra el
                  consumo: deja un asiento con el antes, el después y su motivo.
                </p>
              )}
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {accion === "extender" && (
                  <Input
                    label="Días"
                    name="dias"
                    type="number"
                    value={dias}
                    onChange={(e) => setDias(e.target.value)}
                  />
                )}
                {accion === "transferir" && (
                  <div className="relative">
                    <Input
                      label="A quién"
                      name="destino"
                      value={aQuien?.nombre ?? buscaDestino}
                      onChange={(e) => {
                        setAQuien(null);
                        setBuscaDestino(e.target.value);
                      }}
                      placeholder="Nombre, cédula, teléfono o mascota"
                    />
                    {errorBusquedaDestino && (
                      <p className="mt-1 text-xs text-error">{errorBusquedaDestino}</p>
                    )}
                    {!aQuien && destinos.length > 0 && (
                      <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-auto rounded-lg border border-black/10 bg-surface shadow-lg">
                        {destinos
                          .filter((c) => c.id !== detalle?.propietarioId)
                          .map((c) => (
                            <li key={c.id}>
                              <button
                                type="button"
                                className="block w-full px-3 py-2 text-left text-sm hover:bg-black/5"
                                onClick={() => {
                                  setAQuien(c);
                                  limpiarDestinos();
                                }}
                              >
                                {c.nombre}
                                <span className="block text-xs text-text-muted">
                                  {detalleDelCliente(c) ?? "sin identificación"}
                                </span>
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                )}
                {accion === "ajustar" && (
                  <>
                    <Select
                      label="Componente"
                      name="componente"
                      value={componenteId}
                      onChange={(e) => {
                        setComponenteId(e.target.value);
                        const s = (detalle?.saldos ?? []).find(
                          (x) => x.componenteId === e.target.value
                        );
                        if (s) setUsado(String(s.usado));
                      }}
                      options={[
                        { value: "", label: "Elija el componente" },
                        ...(detalle?.saldos ?? []).map((x) => ({
                          value: x.componenteId,
                          label: `${x.etiqueta} — usadas ${x.usado} de ${x.total}`,
                        })),
                      ]}
                    />
                    <Input
                      label="Cuántas usó en realidad"
                      name="usado"
                      type="number"
                      value={usado}
                      onChange={(e) => setUsado(e.target.value)}
                    />
                  </>
                )}
                <Input
                  label="Motivo (queda asentado con su nombre)"
                  name="motivo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                />
              </div>
              {accion === "cancelar" && (
                <label className="mt-2 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={comoCredito}
                    onChange={(e) => setComoCredito(e.target.checked)}
                  />
                  <span>
                    Dejarlo como crédito a favor del cliente (si no, hay que devolverlo por caja o
                    por una nota de crédito)
                  </span>
                </label>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setAccion(null)}>
                  No, volver
                </Button>
                <Button onClick={ejecutar} disabled={trabajando}>
                  {trabajando ? "…" : "Confirmar"}
                </Button>
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold text-text-primary">
              Lo que se usó ({consumos.length})
            </p>
            {consumos.length === 0 ? (
              <p className="text-sm text-text-muted">Todavía no usó ninguna sesión.</p>
            ) : (
              <Table
                data={consumos}
                rowKey={(c) => c.id}
                columns={[
                  { key: "fecha", header: "Cuándo", render: (c: ConsumoDePaquete) => c.fecha },
                  {
                    key: "etiqueta",
                    header: "Qué",
                    render: (c: ConsumoDePaquete) => c.etiqueta,
                  },
                  {
                    key: "cantidad",
                    header: "Cantidad",
                    render: (c: ConsumoDePaquete) => String(c.cantidad),
                  },
                  {
                    key: "valorReconocido",
                    header: "Ingreso reconocido",
                    render: (c: ConsumoDePaquete) => colones(Number(c.valorReconocido)),
                  },
                  {
                    key: "paciente",
                    header: "Mascota",
                    render: (c: ConsumoDePaquete) => c.paciente ?? "—",
                  },
                  {
                    key: "persona",
                    header: "Quién",
                    render: (c: ConsumoDePaquete) => c.persona ?? "—",
                  },
                  {
                    key: "autorizado",
                    header: "",
                    render: (c: ConsumoDePaquete) =>
                      c.autorizado ? (
                        <span title={c.motivo ?? ""}>
                          <Badge variant="warning">Autorizado</Badge>
                        </span>
                      ) : null,
                  },
                ]}
              />
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-text-primary">
              Operaciones sobre este paquete ({operaciones.length})
            </p>
            {operaciones.length === 0 ? (
              <p className="text-sm text-text-muted">Ninguna: el paquete sigue como se vendió.</p>
            ) : (
              <Table
                data={operaciones}
                rowKey={(o) => `${o.fecha}-${o.tipo}`}
                columns={[
                  {
                    key: "fecha",
                    header: "Cuándo",
                    render: (o: OperacionDePaquete) => o.fecha.slice(0, 16).replace("T", " "),
                  },
                  {
                    key: "tipo",
                    header: "Qué",
                    render: (o: OperacionDePaquete) => ETIQUETA_OPERACION[o.tipo] ?? o.tipo,
                  },
                  {
                    key: "motivo",
                    header: "Motivo",
                    render: (o: OperacionDePaquete) => o.motivo,
                  },
                  {
                    key: "persona",
                    header: "Quién",
                    render: (o: OperacionDePaquete) => o.persona ?? "El sistema",
                  },
                ]}
              />
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------
// 3. EL PASIVO Y LA RENTABILIDAD (§A7)
// ---------------------------------------------------------------------

function Finanzas() {
  const toast = useToast();
  const { esAdminClinica } = useAuth();
  const [pasivo, setPasivo] = useState<PasivoDePaquetes | null>(null);
  const [ingreso, setIngreso] = useState<IngresoDePaquetes | null>(null);
  const [rentabilidad, setRentabilidad] = useState<RentabilidadDePlantilla[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCargando(true);
    paquetesApi
      .finanzas()
      .then((r) => {
        setPasivo(r.pasivo);
        setIngreso(r.ingreso);
        setRentabilidad(r.rentabilidad);
      })
      .catch((e) => {
        const m = e instanceof Error ? e.message : "No se pudo cargar.";
        setError(m);
        if (!m.includes("permiso")) toast.error(m);
      })
      .finally(() => setCargando(false));
  }, [toast]);

  if (cargando) return <LoadingState />;
  if (error)
    return (
      <EmptyState
        titulo="No se puede mostrar el pasivo de los paquetes"
        texto={
          esAdminClinica
            ? error
            : "Hace falta el permiso de ver los resultados de la clínica. Pídaselo a la dirección."
        }
      />
    );

  return (
    <div className="flex flex-col gap-4">
      {pasivo && ingreso && (
        <div className={REJILLA_DE_TARJETAS}>
          <KpiCard
            titulo="Cobrado en paquetes vivos"
            valor={colones(pasivo.cobrado)}
            metrica="ingresos"
            detalle={`${pasivo.paquetes} paquetes al ${pasivo.aFecha}`}
          />
          <KpiCard
            titulo="Ya reconocido como ingreso"
            valor={colones(pasivo.reconocido)}
            metrica="margen"
            detalle="Sesiones efectivamente entregadas"
          />
          <KpiCard
            titulo="Pasivo: lo que la clínica DEBE"
            valor={colones(pasivo.pasivo)}
            metrica="saldo"
            detalle="Servicios pagados y no entregados"
            valorEstado={pasivo.pasivo > 0 ? "aviso" : "neutro"}
          />
          <KpiCard
            titulo="Reconocido por vencimiento"
            valor={colones(ingreso.porVencimiento)}
            metrica="ingresos"
            detalle={`${colones(ingreso.aCredito)} se volvieron crédito a favor`}
          />
        </div>
      )}

      {pasivo?.salvedades.map((s) => (
        <p key={s} className="rounded-lg bg-background px-4 py-3 text-sm text-text-muted">
          {s}
        </p>
      ))}

      {ingreso && (
        <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-primary">
          {ingreso.lectura}
        </p>
      )}

      <Card>
        <CardTitle>Rentabilidad por paquete</CardTitle>
        <CardDescription>
          Lo cobrado contra el costo real de lo que se consumió. La tasa de consumo va al lado del
          margen a propósito: un paquete con poco consumo deja mucho margen hoy y significa que el
          cliente pagó y no volvió.
        </CardDescription>
        <div className="mt-3">
          {rentabilidad.length === 0 ? (
            <EmptyState
              titulo="Todavía no hay paquetes vendidos"
              texto="Cuando se venda el primero, acá aparece su margen y su tasa de consumo."
            />
          ) : (
            <Table
              data={rentabilidad}
              rowKey={(r) => `${r.plantillaId}-${r.version}`}
              columns={[
                {
                  key: "plantilla",
                  header: "Paquete",
                  render: (r: RentabilidadDePlantilla) => (
                    <div>
                      <p className="font-semibold text-text-primary">{r.plantilla}</p>
                      <p className="text-xs text-text-muted">versión {r.version}</p>
                    </div>
                  ),
                },
                {
                  key: "vendidos",
                  header: "Vendidos",
                  render: (r: RentabilidadDePlantilla) => String(r.vendidos),
                },
                {
                  key: "cobrado",
                  header: "Cobrado",
                  render: (r: RentabilidadDePlantilla) => colones(Number(r.cobrado)),
                },
                {
                  key: "costoConsumido",
                  header: "Costo de lo entregado",
                  render: (r: RentabilidadDePlantilla) => colones(Number(r.costoConsumido)),
                },
                {
                  key: "costoComprometido",
                  header: "Costo que falta",
                  render: (r: RentabilidadDePlantilla) => colones(Number(r.costoComprometido)),
                },
                {
                  key: "margen",
                  header: "Margen",
                  render: (r: RentabilidadDePlantilla) =>
                    `${colones(Number(r.margen))} (${pct(r.margenPct)})`,
                },
                {
                  key: "tasaConsumoPct",
                  header: "Tasa de consumo",
                  render: (r: RentabilidadDePlantilla) => pct(r.tasaConsumoPct),
                },
                {
                  key: "vencidosSinUsar",
                  header: "Vencidos sin usar",
                  render: (r: RentabilidadDePlantilla) => String(r.vencidosSinUsar),
                },
              ]}
            />
          )}
        </div>
        {rentabilidad[0]?.salvedad && (
          <p className="mt-3 text-xs text-text-muted">{rentabilidad[0].salvedad}</p>
        )}
      </Card>

      {pasivo && pasivo.porPlantilla.length > 0 && (
        <Card>
          <CardTitle>El pasivo, paquete por paquete</CardTitle>
          <CardDescription>Dónde está concentrado lo que la clínica debe entregar.</CardDescription>
          <div className="mt-3">
            <Table
              data={pasivo.porPlantilla}
              rowKey={(f) => f.plantilla}
              columns={[
                {
                  key: "plantilla",
                  header: "Paquete",
                  render: (f: { plantilla: string }) => f.plantilla,
                },
                {
                  key: "paquetes",
                  header: "Vivos",
                  render: (f: { paquetes: number }) => String(f.paquetes),
                },
                {
                  key: "cobrado",
                  header: "Cobrado",
                  render: (f: { cobrado: number }) => colones(Number(f.cobrado)),
                },
                {
                  key: "pasivo",
                  header: "Se debe",
                  render: (f: { pasivo: number }) => colones(Number(f.pasivo)),
                },
              ]}
            />
          </div>
        </Card>
      )}
    </div>
  );
}
