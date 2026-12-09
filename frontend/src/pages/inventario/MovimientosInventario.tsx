import { ElegirProducto } from "../../components/inventario/ElegirProducto";
import { plural } from "../../lib/plural";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Icono,
  Input,
  NombreIcono,
  Select,
  Table,
  TableColumn,
  Tabs,
  useToast,
  PageHeader,
} from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import {
  Ajuste,
  Bodega,
  CatalogosInventario,
  ImpactoMovimiento,
  LineaKardex,
  ProductoListado,
  formatearCantidad,
  formatearMonto,
  inventarioApi,
} from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// MOVIMIENTOS DE INVENTARIO — rediseño del punto 10 de la cola
//
// ---------------------------------------------------------------------
// LO QUE HABÍA, Y POR QUÉ NO SERVÍA
// ---------------------------------------------------------------------
//
// Tres tarjetas lado a lado —«Salida manual», «Traslado entre bodegas» y
// «Ajuste»—, cada una con su formulario. Para registrar algo había que
// adivinar PRIMERO en cuál de las tres columnas se llenaba: una baja por
// vencimiento estaba escondida dentro de un desplegable de «Salida
// manual», y los dos ajustes dentro de un desplegable de «Dirección».
// Siete movimientos repartidos en tres formularios y dos desplegables.
//
// Ahora el orden es el de la pregunta real: **¿qué necesita registrar?**
// Se elige entre los siete, y recién entonces aparece el formulario con
// los campos de ESE movimiento.
//
// ---------------------------------------------------------------------
// LOS DATOS COMUNES NO SE PIERDEN AL CAMBIAR DE MOVIMIENTO
// ---------------------------------------------------------------------
//
// Antes cada tarjeta tenía su propio estado: el producto elegido en
// «Salida manual» no existía para «Ajuste», así que cambiar de idea
// —«esto no es una merma, es un ajuste»— obligaba a buscar el producto
// otra vez en un selector de cien. Producto, bodega y cantidad son UN
// estado, compartido por los siete.
//
// ---------------------------------------------------------------------
// EL PANEL DE IMPACTO
// ---------------------------------------------------------------------
//
// Lo que antes se sabía después del clic —de qué lote sale, cuánto vale,
// si queda en negativo, y sobre todo **si el ajuste va a quedar
// esperando aprobación**— ahora está al lado del formulario antes de
// enviar. No lo calcula esta pantalla: lo pide a `/inventario/impacto`,
// que usa las mismas funciones que deciden al registrar. Una cuenta
// propia acá avisaría distinto de lo que el servidor hace.
// ---------------------------------------------------------------------

/** Los siete, con lo que cada uno pide. La única lista de la pantalla. */
interface Movimiento {
  clave: string;
  nombre: string;
  cuando: string;
  icono: NombreIcono;
  /** Qué hace el botón, dicho en el botón. */
  boton: string;
  /** El traslado pide dos bodegas; los demás, una. */
  pideDestino?: boolean;
  /** Los ajustes y las salidas manuales piden motivo del catálogo. */
  pideMotivo: boolean;
  /** Qué endpoint lo registra. */
  via: "movimiento" | "traslado" | "ajuste";
  /** Para los ajustes: la dirección que va al backend. */
  direccionAjuste?: "positivo" | "negativo";
}

const MOVIMIENTOS: Movimiento[] = [
  {
    clave: "ajuste_positivo",
    nombre: "Ajuste positivo",
    cuando: "Hay más de lo que dice el sistema",
    icono: "agregar",
    boton: "Pedir ajuste",
    pideMotivo: true,
    via: "ajuste",
    direccionAjuste: "positivo",
  },
  {
    clave: "ajuste_negativo",
    nombre: "Ajuste negativo",
    cuando: "Hay menos de lo que dice el sistema",
    icono: "borrar",
    boton: "Pedir ajuste",
    pideMotivo: true,
    via: "ajuste",
    direccionAjuste: "negativo",
  },
  {
    clave: "merma",
    nombre: "Merma",
    cuando: "Rotura, derrame o pérdida",
    icono: "aviso",
    boton: "Registrar merma",
    pideMotivo: true,
    via: "movimiento",
  },
  {
    clave: "consumo_interno",
    nombre: "Consumo interno",
    cuando: "Lo que usa la clínica y no se vende",
    icono: "clinico",
    boton: "Registrar consumo",
    pideMotivo: true,
    via: "movimiento",
  },
  {
    clave: "traslado",
    nombre: "Traslado entre bodegas",
    cuando: "Sale de una bodega y entra a otra",
    icono: "inventario",
    boton: "Trasladar",
    pideDestino: true,
    pideMotivo: false,
    via: "traslado",
  },
  {
    clave: "vencimiento",
    nombre: "Baja por vencimiento",
    cuando: "Se venció y no se puede usar",
    icono: "hora",
    boton: "Registrar la baja",
    pideMotivo: true,
    via: "movimiento",
  },
  {
    clave: "devolucion_proveedor",
    nombre: "Devolución a proveedor",
    cuando: "Vuelve al proveedor",
    icono: "recibidos",
    boton: "Registrar la devolución",
    pideMotivo: true,
    via: "movimiento",
  },
];

/**
 * El movimiento que piden los enlaces viejos.
 *
 * Los que ya existen y tienen que seguir funcionando: `?tipo=` con los
 * cuatro tipos manuales, y `?accion=traslado|ajuste|movimiento`. Un
 * enlace guardado en el menú de acciones del catálogo no se puede
 * romper por un rediseño.
 */
function movimientoPedido(params: URLSearchParams): string | null {
  // TRES NOMBRES PARA LO MISMO, y no es un descuido: `tipo` y `accion`
  // los usan enlaces que ya estan en produccion, y `movimiento` es como
  // lo llama el enlace de «Reponer desde otra bodega» (punto 20), que es
  // el nombre que usa el backend. Aceptar los tres cuesta una linea;
  // romper un enlace viejo cuesta una pantalla que no hace nada.
  const tipo = params.get("tipo") ?? params.get("movimiento");
  if (tipo && MOVIMIENTOS.some((m) => m.clave === tipo)) return tipo;
  const accion = params.get("accion");
  if (accion === "traslado") return "traslado";
  if (accion === "ajuste") return "ajuste_negativo";
  if (accion === "movimiento") return "merma";
  return null;
}

export function MovimientosInventario() {
  const toast = useToast();
  const { esAdminClinica } = useAuth();
  // `params` SOLO SE LEE. Los enlaces viejos preseleccionan el
  // movimiento y el producto una vez, al entrar; después la pantalla es
  // la que manda. Reescribir la URL en cada clic haría que el botón de
  // atrás recorriera los siete movimientos.
  const [params] = useSearchParams();

  const [catalogos, setCatalogos] = useState<CatalogosInventario | null>(null);
  const [bodegas, setBodegas] = useState<Bodega[]>([]);
  const [productos, setProductos] = useState<ProductoListado[]>([]);
  const [ajustes, setAjustes] = useState<Ajuste[]>([]);
  const [recientes, setRecientes] = useState<LineaKardex[]>([]);
  const [ocupado, setOcupado] = useState(false);

  // EL MOVIMIENTO ELEGIDO y los datos, que son UNO para los siete.
  const [clave, setClave] = useState<string>("merma");
  const [productoId, setProductoId] = useState("");
  const [bodegaId, setBodegaId] = useState("");
  const [bodegaDestinoId, setBodegaDestinoId] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("rotura");
  const [motivoDetalle, setMotivoDetalle] = useState("");

  const [impacto, setImpacto] = useState<ImpactoMovimiento | null>(null);

  const movimiento = MOVIMIENTOS.find((m) => m.clave === clave) ?? MOVIMIENTOS[2];

  const recargarActividad = () => {
    inventarioApi
      .ajustes()
      .then((r) => setAjustes(r.ajustes))
      .catch(() => setAjustes([]));
    inventarioApi
      .kardexGeneral({})
      .then((r) => setRecientes(r.movimientos.slice(0, 25)))
      .catch(() => setRecientes([]));
  };

  const recargarProductos = () =>
    inventarioApi
      .productos({ porPagina: 100 })
      .then((r) => setProductos(r.productos))
      .catch(() => setProductos([]));

  // CONGELADO AL MONTAR, y por eso no va en las dependencias: el efecto
  // de abajo corre UNA vez —trae catalogos, bodegas y productos— y lo
  // unico que necesita saber de la URL es si el enlace pidio un origen.
  // Leer `params` adentro haria que el efecto se repitiera con cada
  // cambio de la URL y volviera a pedir todo.
  const origenAlEntrar = useRef(params.get("origen")).current;

  useEffect(() => {
    inventarioApi.catalogos().then(setCatalogos).catch(() => setCatalogos(null));
    inventarioApi
      .bodegas()
      .then((r) => {
        setBodegas(r.bodegas);
        // LA BODEGA POR OMISION NO PISA LA QUE PIDIO EL ENLACE.
        //
        // CARRERA REAL, vista al escribir esto: la lista de bodegas
        // llega DESPUES de que el efecto de los parametros puso el
        // origen, asi que el `setBodegaId(def.id)` de aca lo borraba y
        // el traslado de «Reponer desde» aparecia con la bodega
        // equivocada. Un boton que arma el traslado mal es peor que uno
        // que no lo arma.
        if (origenAlEntrar) return;
        const def = r.bodegas.find((b) => b.es_default) ?? r.bodegas[0];
        if (def) setBodegaId(def.id);
      })
      .catch(() => setBodegas([]));
    void recargarProductos();
    recargarActividad();
    // `origenAlEntrar` esta congelado en un ref: ponerlo aca no hace que
    // el efecto se repita —su valor no cambia nunca— y deja dicho que se
    // lee adentro.
  }, [origenAlEntrar]);

  // LOS ENLACES QUE YA EXISTEN. `?producto=` precarga el producto y
  // `?tipo=`/`?accion=` preseleccionan el movimiento; `?ver=aprobaciones`
  // lo resuelve `Tabs` por su cuenta, porque la pestaña vive en la URL.
  useEffect(() => {
    const producto = params.get("producto");
    if (producto) setProductoId(producto);
    const pedido = movimientoPedido(params);
    if (pedido) setClave(pedido);
    // EL TRASLADO LLEGA ARMADO desde «Reponer desde otra bodega» (punto
    // 20): origen, destino y cantidad.
    //
    // DEFECTO QUE ESTO CIERRA, y lo encontre antes de entregarlo: el
    // boton ya mandaba esos tres parametros y esta pantalla solo leia
    // `producto`, asi que llegaba con el producto puesto y las bodegas
    // vacias. Un boton que promete dejar el traslado listo y deja la
    // mitad es peor que un boton que no promete nada.
    //
    // NO SE GUARDA SOLO, a proposito: mover inventario es la decision de
    // una persona, y ademas falta elegir el lote.
    const origen = params.get("origen");
    if (origen) setBodegaId(origen);
    const destino = params.get("destino");
    if (destino) setBodegaDestinoId(destino);
    const cantidadPedida = params.get("cantidad");
    if (cantidadPedida) setCantidad(cantidadPedida);
  }, [params]);

  // EL IMPACTO, con espera. Se pide cuando están los tres datos que lo
  // determinan; si falta uno, no hay nada que mostrar y se limpia —un
  // panel con el número de antes es peor que ninguno—.
  useEffect(() => {
    const n = Number(cantidad.replace(",", "."));
    const faltaDestino = movimiento.pideDestino && !bodegaDestinoId;
    if (!productoId || !bodegaId || !n || n <= 0 || faltaDestino) {
      setImpacto(null);
      return;
    }
    const t = setTimeout(() => {
      inventarioApi
        .impacto({
          movimiento: movimiento.clave,
          productoId,
          bodegaId,
          bodegaDestinoId: movimiento.pideDestino ? bodegaDestinoId : undefined,
          cantidadBase: cantidad.replace(",", "."),
        })
        .then(setImpacto)
        .catch(() => setImpacto(null));
    }, 350);
    return () => clearTimeout(t);
  }, [movimiento, productoId, bodegaId, bodegaDestinoId, cantidad]);

  const motivoElegido = catalogos?.motivos.find((m) => m.codigo === motivo);
  const opcionesProducto = productos.map((p) => ({
    value: p.id,
    label: `${p.nombre} (${formatearCantidad(p.existencia)} ${p.unidad_base})`,
  }));
  const opcionesBodega = bodegas.map((b) => ({ value: b.id, label: b.nombre }));

  const puedeRegistrar =
    !ocupado &&
    !!productoId &&
    !!bodegaId &&
    Number(cantidad.replace(",", ".")) > 0 &&
    (!movimiento.pideDestino || (!!bodegaDestinoId && bodegaDestinoId !== bodegaId)) &&
    (!movimiento.pideMotivo || !motivoElegido?.exige_detalle || !!motivoDetalle.trim());

  const registrar = async () => {
    setOcupado(true);
    try {
      if (movimiento.via === "traslado") {
        await inventarioApi.traslado({
          productoId,
          bodegaOrigenId: bodegaId,
          bodegaDestinoId,
          cantidadBase: cantidad.replace(",", "."),
        });
        toast.exito("Traslado registrado: salió de una bodega y entró a la otra, ligados entre sí.");
      } else if (movimiento.via === "ajuste") {
        const r = await inventarioApi.solicitarAjuste({
          tipo: movimiento.direccionAjuste,
          motivo,
          motivoDetalle: motivoDetalle.trim() || undefined,
          lineas: [{ productoId, bodegaId, cantidadBase: cantidad.replace(",", ".") }],
        });
        if (r.requiereAprobacion) {
          toast.aviso(
            `El ajuste vale ${formatearMonto(r.valor)} y el umbral es ${formatearMonto(r.umbral)}: queda esperando aprobación de un administrador. Todavía no movió stock.`
          );
        } else {
          toast.exito("Ajuste aplicado.");
        }
      } else {
        await inventarioApi.movimiento({
          tipo: movimiento.clave,
          productoId,
          bodegaId,
          cantidadBase: cantidad.replace(",", "."),
          motivo,
          motivoDetalle: motivoDetalle.trim() || undefined,
        });
        toast.exito(`${movimiento.nombre} registrada.`);
      }
      setCantidad("");
      setMotivoDetalle("");
      setImpacto(null);
      await recargarProductos();
      recargarActividad();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const resolver = async (id: string, accion: "aprobar" | "rechazar") => {
    setOcupado(true);
    try {
      if (accion === "aprobar") await inventarioApi.aprobarAjuste(id);
      else await inventarioApi.rechazarAjuste(id);
      toast.exito(accion === "aprobar" ? "Ajuste aprobado y aplicado." : "Ajuste rechazado.");
      recargarActividad();
      await recargarProductos();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const pendientes = ajustes.filter((a) => a.estado === "pendiente");

  return (
    <div>
      <PageHeader titulo="Movimientos" icono="ajustes" modulo="inventario" />
      <p className="mt-1 text-sm text-text-muted">
        Todo lo que mueve stock sin ser una venta ni una compra. Elija qué necesita registrar y
        complete los datos de ese movimiento. Los ajustes por encima del umbral de la clínica esperan
        aprobación antes de mover nada, y acá se avisa antes de enviarlos.
      </p>

      {/* ============================================ PASO 1: EL QUÉ */}
      <h2 className="mt-6 text-sm font-semibold text-text-primary">
        1. ¿Qué necesita registrar?
      </h2>

      {/* EN PANTALLA ANCHA, LAS SIETE A LA VISTA. Que las opciones se
          vean sin abrir nada es la mitad del rediseño: el problema era
          justamente que había que buscarlas dentro de desplegables. */}
      <div className="mt-2 hidden gap-2 md:grid md:grid-cols-2 lg:grid-cols-4">
        {MOVIMIENTOS.map((m) => {
          const elegido = m.clave === clave;
          return (
            <button
              key={m.clave}
              type="button"
              aria-pressed={elegido}
              onClick={() => setClave(m.clave)}
              className={[
                "flex min-h-11 items-start gap-2 rounded-xl border p-3 text-left transition-colors",
                elegido
                  ? "border-primary bg-primary text-sobre-primary"
                  : "border-black/10 bg-surface hover:bg-background",
              ].join(" ")}
            >
              <Icono nombre={m.icono} tamano={20} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">
                  {m.nombre}
                  {/* EL ✓ ADEMÁS DEL RELLENO: el color no puede ser la
                      única señal de lo elegido (§4.1 de la guía). */}
                  {elegido && " ✓"}
                </span>
                <span
                  className={[
                    "block text-xs",
                    elegido ? "text-sobre-primary/80" : "text-text-muted",
                  ].join(" ")}
                >
                  {m.cuando}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* EN PANTALLA ANGOSTA, UN DESPLEGABLE. Siete tarjetas apiladas
          empujan el formulario fuera de la pantalla del teléfono. */}
      <div className="mt-2 md:hidden">
        <Select
          name="mov-que"
          label="Movimiento"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          options={MOVIMIENTOS.map((m) => ({ value: m.clave, label: `${m.nombre} — ${m.cuando}` }))}
        />
      </div>

      {/* ====================== PASO 2: EL FORMULARIO Y EL IMPACTO */}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>2. {movimiento.nombre}</CardTitle>
          <CardDescription>
            {movimiento.via === "traslado"
              ? "Sale de una bodega y entra a la otra. Los dos movimientos quedan ligados, así que el kardex muestra un traslado y no una merma seguida de una aparición."
              : movimiento.via === "ajuste"
                ? "Un ajuste dice que la existencia del sistema no es la que hay. Sobre el umbral de la clínica lo aprueba un administrador, y hasta entonces no mueve stock."
                : "El lote lo elige el sistema por vencimiento (FEFO). Si no alcanza uno, reparte."}
          </CardDescription>

          <div className="mt-3 space-y-3">
            {/* CON BUSCADOR, no una lista desplegable. Con el catálogo de
                Medicavet —1 409 productos— elegir uno significaba
                recorrer la lista con la rueda del ratón. Es el mismo
                `ElegirProducto` que usan Kárdex y la venta de mostrador. */}
            <ElegirProducto
              productos={productos}
              valor={productoId}
              onElegir={setProductoId}
              recuerdo="movimientos-producto"
            />
            <Select
              name="mov-bodega"
              label={movimiento.pideDestino ? "Desde" : "Bodega"}
              value={bodegaId}
              onChange={(e) => setBodegaId(e.target.value)}
              options={opcionesBodega}
            />
            {movimiento.pideDestino && (
              <>
                <Select
                  name="mov-bodega-destino"
                  label="Hacia"
                  value={bodegaDestinoId}
                  onChange={(e) => setBodegaDestinoId(e.target.value)}
                  options={[
                    { value: "", label: "Elija la bodega destino" },
                    ...opcionesBodega.filter((b) => b.value !== bodegaId),
                  ]}
                />
                {bodegaDestinoId !== "" && bodegaDestinoId === bodegaId && (
                  <p className="text-xs text-text-muted">
                    El origen y el destino no pueden ser la misma bodega.
                  </p>
                )}
              </>
            )}
            <Input
              name="mov-cantidad"
              label="Cantidad (unidad base)"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              placeholder="5"
            />
            {movimiento.pideMotivo && (
              <>
                <Select
                  name="mov-motivo"
                  label="Motivo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  options={(catalogos?.motivos ?? []).map((m) => ({
                    value: m.codigo,
                    label: m.nombre,
                  }))}
                />
                {motivoElegido?.exige_detalle && (
                  <Input
                    name="mov-detalle"
                    // En usted, como el resto del sistema. Decía «Decí
                    // cuál», en voseo.
                    label="Indique cuál"
                    value={motivoDetalle}
                    onChange={(e) => setMotivoDetalle(e.target.value)}
                  />
                )}
              </>
            )}

            <Button className="w-full" disabled={!puedeRegistrar} onClick={registrar}>
              {ocupado ? "Registrando…" : movimiento.boton}
            </Button>
          </div>
        </Card>

        <PanelImpacto impacto={impacto} movimiento={movimiento} />
      </div>

      {/* ========================================= LA ACTIVIDAD */}
      <div className="mt-6">
        <Tabs
          parametro="ver"
          pestanas={[
            { clave: "recientes", etiqueta: "Recientes", icono: "reciente" },
            {
              clave: "aprobaciones",
              etiqueta: `Pendientes de aprobación (${pendientes.length})`,
              icono: "check",
            },
          ]}
        >
          {(activa) =>
            activa === "aprobaciones" ? (
              <Card className="mt-3">
                <CardTitle>Ajustes</CardTitle>
                <CardDescription>
                  Los pendientes esperan a un administrador. Queda registrado quién lo pidió y quién
                  lo resolvió.
                </CardDescription>
                <div className="mt-3">
                  <Table
                    columns={columnasAjustes(esAdminClinica, ocupado, resolver)}
                    data={ajustes}
                    rowKey={(a) => a.id}
                    emptyMessage="Sin ajustes todavía."
                  />
                </div>
              </Card>
            ) : (
              <Card className="mt-3">
                <CardTitle>Los últimos movimientos</CardTitle>
                <CardDescription>
                  De cualquier tipo, incluidos los de ventas y compras: es el kardex de la clínica
                  recortado a lo último. Para filtrar por producto, tipo o fecha está el kardex
                  completo.
                </CardDescription>
                <div className="mt-3">
                  <Table
                    columns={COLUMNAS_RECIENTES}
                    data={recientes}
                    rowKey={(m) => m.id}
                    emptyMessage="Todavía no hay movimientos."
                  />
                </div>
              </Card>
            )
          }
        </Tabs>
      </div>

    </div>
  );
}

// ---------------------------------------------------------------------
// EL PANEL DE IMPACTO
// ---------------------------------------------------------------------
function PanelImpacto({
  impacto,
  movimiento,
}: {
  impacto: ImpactoMovimiento | null;
  movimiento: Movimiento;
}) {
  if (!impacto) {
    return (
      <Card>
        <CardTitle>Qué va a pasar</CardTitle>
        <CardDescription>
          Elija el producto, la bodega y la cantidad
          {movimiento.pideDestino && " y la bodega destino"} y acá aparece cómo queda la existencia,
          de qué lote sale y cuánto vale — antes de registrar nada.
        </CardDescription>
      </Card>
    );
  }

  const u = impacto.unidadBase;

  return (
    <Card>
      <CardTitle>Qué va a pasar</CardTitle>
      <CardDescription>
        {impacto.productoNombre} · {movimiento.nombre}
      </CardDescription>

      <div className="mt-3 space-y-3 text-sm">
        {/* LA EXISTENCIA, ANTES Y DESPUÉS. En el traslado, las dos
            bodegas: es la única forma de ver que lo que sale de una
            entra a la otra. */}
        {impacto.bodegas.map((b) => (
          <div key={b.id} className="flex items-baseline justify-between gap-2">
            <span className="text-text-muted">
              {b.papel === "origen" ? "Desde " : b.papel === "destino" ? "Hacia " : ""}
              {b.nombre}
            </span>
            <span className="font-medium text-text-primary">
              {formatearCantidad(b.antes)} → {formatearCantidad(b.despues)} {u}
            </span>
          </div>
        ))}

        {impacto.dejaNegativo && (
          <p className="rounded-lg border border-error/30 bg-error/5 p-2 text-xs text-text-primary">
            <strong>Queda en negativo.</strong>{" "}
            {impacto.permiteStockNegativo
              ? "Este producto lo permite, así que se va a registrar igual."
              : "Este producto no lo permite: el registro se va a rechazar. Revise la cantidad o haga primero el ajuste positivo."}
          </p>
        )}

        {impacto.faltante > 0 && !impacto.dejaNegativo && (
          <p className="text-xs text-warning">
            Faltan {formatearCantidad(impacto.faltante)} {u} en los lotes de esa bodega.
          </p>
        )}

        {/* DE QUÉ LOTE SALE, que es lo que nadie podía saber antes. */}
        {impacto.lotes.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-text-primary">
              {impacto.lotes.length === 1
                ? "Sale del lote"
                : `Se reparte entre ${plural(impacto.lotes.length, "lote", "lotes")} (el que vence antes, primero)`}
            </p>
            <ul className="mt-1 space-y-1">
              {impacto.lotes.map((l) => (
                <li key={l.numero} className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-mono text-text-primary">{l.numero}</span>
                  <span className="text-text-muted">
                    {formatearCantidad(l.cantidad)} {u}
                    {l.vencimiento ? ` · vence ${l.vencimiento}` : " · sin vencimiento"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-baseline justify-between gap-2 border-t border-black/5 pt-2">
          <span className="text-text-muted">Valor del movimiento</span>
          <span className="font-semibold text-text-primary">{formatearMonto(impacto.valor)}</span>
        </div>

        {/* EL AVISO QUE ANTES LLEGABA DESPUÉS DEL CLIC. */}
        {impacto.umbral !== null &&
          (impacto.requiereAprobacion ? (
            <p className="rounded-lg border border-warning/30 bg-warning/5 p-2 text-xs text-text-primary">
              <strong>Va a quedar esperando aprobación.</strong> El ajuste vale{" "}
              {formatearMonto(impacto.valor)} y el umbral de la clínica es{" "}
              {formatearMonto(impacto.umbral)}. Hasta que un administrador lo apruebe,{" "}
              <strong>no mueve stock</strong>.
            </p>
          ) : (
            <p className="text-xs text-text-muted">
              Está por debajo del umbral de {formatearMonto(impacto.umbral)}: se aplica de una.
            </p>
          ))}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------
// LAS DOS TABLAS
// ---------------------------------------------------------------------
const COLUMNAS_RECIENTES: TableColumn<LineaKardex>[] = [
  {
    key: "cuando",
    header: "Cuándo",
    render: (m) => new Date(m.creado_en).toLocaleString("es-CR"),
  },
  {
    key: "que",
    header: "Movimiento",
    render: (m) => (
      <>
        <span className="font-medium">{m.tipo_nombre}</span>
        {m.motivo && <span className="block text-xs text-text-muted">{m.motivo}</span>}
      </>
    ),
  },
  {
    key: "producto",
    header: "Producto",
    render: (m) => (
      <>
        <span>{m.producto}</span>
        <span className="block text-xs text-text-muted">
          {m.bodega}
          {m.lote && ` · lote ${m.lote}`}
        </span>
      </>
    ),
  },
  {
    key: "cantidad",
    header: "Cantidad",
    className: "text-right",
    render: (m) => (
      <span className={m.direccion === "entrada" ? "text-success" : "text-text-primary"}>
        {m.direccion === "entrada" ? "+" : "−"}
        {formatearCantidad(m.cantidad_base)} {m.unidad_base}
      </span>
    ),
  },
  { key: "quien", header: "Quién", render: (m) => m.persona ?? "—" },
];

function columnasAjustes(
  esAdminClinica: boolean,
  ocupado: boolean,
  resolver: (id: string, accion: "aprobar" | "rechazar") => void
): TableColumn<Ajuste>[] {
  return [
    {
      key: "tipo",
      header: "Ajuste",
      render: (a) => (
        <>
          <span className="font-medium">
            {a.tipo === "positivo" ? "Positivo" : "Negativo"} · {a.motivo_nombre}
          </span>
          {a.motivo_detalle && (
            <span className="block text-xs text-text-muted">{a.motivo_detalle}</span>
          )}
          <span className="block text-xs text-text-muted">
            {plural(a.lineas, "línea", "líneas")}
          </span>
        </>
      ),
    },
    {
      key: "valor",
      header: "Valor",
      className: "text-right",
      render: (a) => formatearMonto(a.valor),
    },
    {
      key: "estado",
      header: "Estado",
      render: (a) => (
        <Badge
          variant={
            a.estado === "aplicado"
              ? "success"
              : a.estado === "pendiente"
                ? "warning"
                : a.estado === "rechazado"
                  ? "error"
                  : "neutral"
          }
          dot
        >
          {a.estado === "pendiente" ? "Esperando aprobación" : a.estado}
        </Badge>
      ),
    },
    {
      key: "quien",
      header: "Quién",
      render: (a) => (
        <>
          <span className="text-sm">Pidió: {a.solicitado_por_nombre ?? "—"}</span>
          {a.aprobado_por_nombre && (
            <span className="block text-xs text-text-muted">Resolvió: {a.aprobado_por_nombre}</span>
          )}
        </>
      ),
    },
    {
      key: "acciones",
      header: "",
      render: (a) =>
        a.estado === "pendiente" && esAdminClinica ? (
          <div className="flex gap-2">
            <Button disabled={ocupado} onClick={() => resolver(a.id, "aprobar")}>
              Aprobar
            </Button>
            <Button
              variant="secondary"
              disabled={ocupado}
              onClick={() => resolver(a.id, "rechazar")}
            >
              Rechazar
            </Button>
          </div>
        ) : a.estado === "pendiente" ? (
          <span className="text-xs text-text-muted">Lo aprueba un administrador</span>
        ) : null,
    },
  ];
}
