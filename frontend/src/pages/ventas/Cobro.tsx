import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PaquetesEnCaja } from "../../components/fidelizacion/PaquetesEnCaja";
import { EditorDeLinea } from "../../components/ventas/EditorDeLinea";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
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
} from "../../components/ui";
import {
  Cargo,
  HallazgoDelCatalogo,
  TotalesCuenta,
  formatearMonto,
  ventasApi,
} from "../../lib/ventasApi";
import { ApiError } from "../../lib/api";
import {
  ListaPrecio,
  ProductoListado,
  Servicio,
  inventarioApi,
} from "../../lib/inventarioApi";
import { Plantilla, paquetesApi } from "../../lib/fidelizacionApi";
import {
  EleccionReceptor,
  ResumenReceptor,
  SelectorReceptor,
} from "../../components/SelectorReceptor";
import { ReceptorEncontrado, facturacionCrApi } from "../../lib/facturacionCrApi";
import { useAuth } from "../../hooks/useAuth";
import { useBuscarClientes, detalleDelCliente } from "../../hooks/useBuscarClientes";
import { useDialogos } from "../../hooks/useDialogos";

// ---------------------------------------------------------------------
// LA PANTALLA DE COBRO. Es la más usada de la clínica, así que está
// hecha para ir rápido:
//
//   * **El buscador tiene el foco al entrar** y vuelve a tenerlo después
//     de cada línea. Un lector de código de barras funciona como un
//     teclado que escribe y aprieta Enter, así que con el foco puesto el
//     lector funciona solo, sin configurar nada.
//   * **El total y el vuelto van en grande.** El vuelto mal leído es
//     plata perdida en el mostrador, y es el número que se lee a un
//     metro de distancia.
//   * **Atajos:** F2 busca, F4 cobra, Esc cierra el modal de cobro.
//     Están escritos en pantalla, no escondidos.
//
// El total NO se calcula acá: viene del backend con cada cargo. Las
// reglas de IVA son las del Anexo y tienen que estar en un solo lugar.
//
// ---------------------------------------------------------------------
// LO QUE CAMBIÓ EN LA REVISIÓN DEL 2026-11-30 (§6), Y QUÉ HABÍA ANTES
// ---------------------------------------------------------------------
//
//   1. UN SOLO BUSCADOR PARA TODO EL CATÁLOGO. Antes solo encontraba
//      presentaciones de producto, aunque el backend acepta `servicioId`
//      desde que existe `agregarCargo`: la consulta y el baño no se
//      podían cobrar desde la caja, y eso no era una limitación del
//      modelo sino de esta pantalla. Ahora busca productos, servicios y
//      paquetes a la vez.
//
//      EL PAQUETE NO SE AGREGA DESDE EL BUSCADOR: necesita la mascota y
//      pasa por sus restricciones. Lo que hace el buscador es
//      PRESELECCIONARLO en el panel de paquetes, que es donde eso ya
//      está resuelto. Duplicar la venta de paquetes acá habría sido un
//      segundo camino para la misma cosa.
//
//   2. LAS LÍNEAS SE EDITAN Y SE QUITAN. Antes, una línea mal cargada
//      solo se podía arreglar anulando el cobro… que todavía no existía.
//      El detalle: quitar una línea NO BORRA, devuelve el producto a su
//      lote por el mismo camino que una anulación.
//
//   3. EL TOTAL VA ABAJO DE LAS LÍNEAS, no en una columna a la derecha.
//      Es el orden en que se trabaja: se carga, se mira lo cargado, se
//      cobra. Con el total al costado, en una pantalla de portátil la
//      lista quedaba en un tercio del ancho.
//
//   4. COBRAR ABRE UN MODAL. El panel se desplegaba hacia abajo dentro
//      de la tarjeta del total, así que en una cuenta de diez líneas el
//      botón de confirmar quedaba fuera de la pantalla y había que
//      buscarlo con la rueda del mouse, con el cliente esperando.
// ---------------------------------------------------------------------

interface MedioElegido {
  medio: string;
  moneda: string;
  monto: string;
  referencia: string;
}

const MEDIOS_FISCALES = [
  { value: "01", label: "Efectivo" },
  { value: "02", label: "Tarjeta" },
  { value: "06", label: "SINPE Móvil" },
  { value: "04", label: "Transferencia" },
];

/**
 * LOS MEDIOS QUE ESTE COBRO PUEDE USAR.
 *
 * «A crédito» NO se ofrece si el cliente no tiene crédito habilitado
 * —pedido de Miguel del 15/12—. Antes estaba siempre, y elegirlo
 * terminaba en un error varios pasos después: ofrecer una opción que
 * nunca va a funcionar es peor que no ofrecerla.
 *
 * La excepción es cuando el medio YA ESTÁ ELEGIDO: si el cobro quedó a
 * medias y el crédito se deshabilitó entretanto, la opción sigue en la
 * lista para que el selector no se quede mostrando un valor que no
 * figura entre sus opciones —eso lo dibuja vacío y nadie entiende por
 * qué—. El rechazo lo da la validación, con su motivo.
 */
function mediosDisponibles(opciones: {
  hayCliente: boolean;
  creditoHabilitado: boolean;
  creditoYaElegido: boolean;
}) {
  const lista = [...MEDIOS_FISCALES];
  if (opciones.hayCliente) {
    lista.push({ value: "anticipo", label: "Saldo a favor del cliente" });
  }
  if ((opciones.hayCliente && opciones.creditoHabilitado) || opciones.creditoYaElegido) {
    lista.push({ value: "credito", label: "A crédito" });
  }
  return lista;
}

/**
 * UN RESULTADO DEL BUSCADOR, de cualquiera de los tres tipos.
 *
 * Un solo tipo y no tres listas en paralelo: el cajero escribe
 * «vacuna» y no le interesa si eso es un producto, un servicio o un
 * paquete — le interesa agregarlo.
 */
/** Un lote del que puede salir una línea. */
interface LoteDisponible {
  id: string;
  numero: string;
  cantidad: number;
  vence: string | null;
}

// EL TIPO DEL HALLAZGO VIVE EN `ventasApi`, NO ACÁ.
//
// Era una copia: la pantalla declaraba su propio `Hallazgo` con el
// `precio` nullable y el servidor devolvía otro. Mientras el filtro era
// en memoria daba igual; desde que el servidor responde, dos formas del
// mismo dato es una que un día no coincide.

export function Cobro() {
  const { id: cuentaIdParam } = useParams();
  const [parametros] = useSearchParams();

  // LA SESION DE CAJA SE RESUELVE SOLA (V-015).
  //
  // Antes se tomaba UNICAMENTE de la direccion (`?sesion=...`). Dos
  // caminos reales llegan acá sin ese parámetro —el buscador Ctrl+K con
  // «Cobrar», y «Nueva venta» del tiquete recién impreso, que es lo que
  // el cajero aprieta después de cada venta— y entonces la pantalla
  // decía «Sin sesión de caja» y dejaba **Cobrar (F4) deshabilitado con
  // la caja abierta y la cuenta cargada**.
  //
  // La sesión abierta es un hecho de la clínica, no de la dirección: si
  // la dirección no la trae, se pregunta, igual que hace «Caja del día».
  const [sesionId, setSesionId] = useState(parametros.get("sesion") ?? "");
  const [buscandoSesion, setBuscandoSesion] = useState(!parametros.get("sesion"));

  useEffect(() => {
    const deLaDireccion = parametros.get("sesion") ?? "";
    if (deLaDireccion) {
      setSesionId(deLaDireccion);
      setBuscandoSesion(false);
      return;
    }
    let vivo = true;
    setBuscandoSesion(true);
    ventasApi
      .cajas()
      .then((r) => {
        if (!vivo) return;
        setSesionId(r.cajas.find((c) => c.sesion_abierta)?.sesion_abierta ?? "");
      })
      .catch(() => vivo && setSesionId(""))
      .finally(() => vivo && setBuscandoSesion(false));
    return () => {
      vivo = false;
    };
  }, [parametros]);
  const navegar = useNavigate();
  const toast = useToast();
  const { confirmar, dialogos } = useDialogos();
  const { puede } = useAuth();

  const puedeEditarPrecio = puede("caja.precio_editar");
  const puedeDescontar = puede("caja.descuento");

  const [cuentaId, setCuentaId] = useState(cuentaIdParam ?? "");
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [totales, setTotales] = useState<TotalesCuenta | null>(null);
  const [numero, setNumero] = useState<number | null>(null);
  /** Descartando la cuenta vacia: evita el doble clic. */
  const [descartando, setDescartando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  /**
   * LO QUE ENCONTRÓ EL SERVIDOR, sobre el catálogo COMPLETO.
   *
   * DEFECTO DEL 2026-12-24: antes esta pantalla se traía los primeros
   * 100 productos al entrar y filtraba esas cien filas en memoria.
   * Medicavet tiene 1 409: Fiorela podía cobrar el 7 % de su catálogo y
   * los otros 1 309 productos no aparecían nunca, sin ningún aviso.
   * «CANIS FULL 11-25KG» --el que reportó-- es el 202 por orden
   * alfabético.
   */
  const [coincidencias, setCoincidencias] = useState<HallazgoDelCatalogo[]>([]);
  /** Cuántos coinciden de verdad, para poder decir que hay más. */
  const [hayEnTotal, setHayEnTotal] = useState(0);
  const [buscando, setBuscando] = useState(false);
  /** La línea de controlado que espera que digan de qué lote sale. */
  const [pidiendoLote, setPidiendoLote] = useState<HallazgoDelCatalogo | null>(null);
  const [loteElegido, setLoteElegido] = useState("");
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [plantillaSugerida, setPlantillaSugerida] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [cantidad, setCantidad] = useState("1");
  // LA LISTA DE PRECIO que rige esta venta (nocturno, convenio…). Se
  // precarga con la de la clínica y se puede cambiar antes de agregar
  // líneas: cambiarla DESPUÉS no retasa lo ya cargado, porque un cargo
  // ya emitido a un precio es un hecho, no una preferencia.
  const [listas, setListas] = useState<ListaPrecio[]>([]);
  const [listaId, setListaId] = useState<string>("");
  const [elegido, setElegido] = useState("");
  const [editando, setEditando] = useState<Cargo | null>(null);
  const [quitando, setQuitando] = useState<Cargo | null>(null);
  const [motivoQuitar, setMotivoQuitar] = useState("");

  // EL CLIENTE DE LA CUENTA. Vive en la cuenta, en el backend, y acá se
  // refleja: ver `asignarClienteDeCuenta`.
  //
  // DEFECTO DEL 2026-12-01 (cuenta #2703): el commit que separó el
  // receptor del comprobante se llevó el buscador de cliente y no lo
  // reemplazó. `setCliente` quedó sin quien lo llamara, así que en una
  // venta de mostrador el cliente era siempre nulo, y con eso quedaron
  // inútiles los paquetes prepagados, los beneficios de referidos, el
  // saldo a favor y la cuenta corriente. Todo estaba probado por API.
  const [cliente, setCliente] = useState<ReceptorEncontrado | null>(null);
  /**
   * `true` cuando el cliente llegó con la cuenta —de una atención, de
   * una cita o de la cuenta que ya tenía abierta— y no lo eligió el
   * cajero en esta pantalla.
   *
   * Cambia lo que se ve: si llegó solo, se muestra el nombre con
   * «Cambiar»; si no hay ninguno, el buscador está abierto y a la vista,
   * porque eso es lo que falta hacer.
   */
  const [clienteDeLaCuenta, setClienteDeLaCuenta] = useState(false);
  const [cambiandoCliente, setCambiandoCliente] = useState(false);
  const [guardandoCliente, setGuardandoCliente] = useState(false);
  const [ventaSinCliente, setVentaSinCliente] = useState(false);
  // EL SALDO A FAVOR, A LA VISTA ANTES DE ELEGIR CON QUE PAGA (revision
  // de la tarde del 2026-11-30, §5).
  //
  // El medio «Saldo a favor del cliente» ya existia en la lista, pero
  // nada decia CUANTO habia. El cajero tenia que elegirlo y esperar a que
  // el cobro fallara para enterarse de que no alcanzaba, o no usarlo
  // nunca porque no sabia que existia.
  const [saldoAFavor, setSaldoAFavor] = useState<number | null>(null);
  /**
   * CUÁNTO HAY QUE COBRAR CON EL REPARTO QUE HAY AHORA.
   *
   * Con tarjeta, el IVA del 4 % de los servicios de salud no se le cobra
   * al cliente (Ley 9635 art. 11), así que el número del botón cambia
   * según el medio elegido. Lo calcula el servidor —la misma función que
   * después cobra— para que la pantalla no pueda decir un número y la
   * caja cobrar otro.
   */
  const [previa, setPrevia] = useState<{
    saldo: number;
    impuestoDeSalud: number;
    ivaDevuelto: number;
    motivo: string;
    aCobrar: number;
  } | null>(null);
  /** El crédito del cliente de la cuenta: decide si «A crédito» se ofrece. */
  const [creditoCliente, setCreditoCliente] = useState<{
    habilitado: boolean;
    limite: number;
    usado: number;
    disponible: number;
  } | null>(null);
  /**
   * EL MISMO VEREDICTO QUE VA A DAR EL COBRO, antes de apretar.
   *
   * Lo contesta `POST /ventas/credito/revisar`, que llama a la función
   * que usa `cobrar()`. No es una segunda validación escrita acá: si lo
   * fuera, el día que una de las dos cambie la pantalla dejaría pasar
   * algo que el backend rechaza, o al revés.
   */
  const [avisoCredito, setAvisoCredito] = useState<{
    ok: boolean;
    problema?: string;
    motivo?: string;
    montoACredito: number;
  } | null>(null);
  const [buscaCliente, setBuscaCliente] = useState("");
  const { clientes, error: errorBusqueda, limpiar: limpiarClientes } = useBuscarClientes(buscaCliente);

  const [panelCobro, setPanelCobro] = useState(false);
  const [medios, setMedios] = useState<MedioElegido[]>([
    { medio: "01", moneda: "CRC", monto: "", referencia: "" },
  ]);
  const [tipoComprobante, setTipoComprobante] = useState<"01" | "04">("04");
  // A NOMBRE DE QUIÉN SALE. El selector es el mismo componente que usa
  // la pantalla "Emitir" del facturador; acá se guarda la elección y el
  // backend la resuelve, que es lo que evita tener dos criterios de qué
  // dato falta.
  const [eleccionReceptor, setEleccionReceptor] = useState<EleccionReceptor | null>(null);

  // CÓMO SE VA A DOCUMENTAR ESTA VENTA — defecto del 18/12.
  //
  // Con el módulo de facturación apagado, un bloqueo de la plataforma o
  // el interruptor en «no enviar», la venta se cierra con un documento
  // interno. En ese caso NO se piden datos fiscales: pedirlos fue lo que
  // armó, en la Clínica Demo, una factura que nunca se iba a emitir --y
  // el cobro de ₡1 356 falló entero--.
  //
  // Se pregunta al router de VENTAS y no al de facturación: ese está
  // detrás de `requiereModulo("facturacion")` y con el módulo apagado
  // --el caso-- responde 403.
  const [documenta, setDocumenta] = useState<{
    documento: "electronico" | "interno";
    porque: string | null;
    pideDatosFiscales: boolean;
  } | null>(null);
  useEffect(() => {
    ventasApi
      .comoSeDocumenta()
      .then(setDocumenta)
      // SI NO SE PUEDE PREGUNTAR, SE ASUME LO MÁS PARECIDO A ANTES:
      // documento electrónico. El backend decide igual, así que el peor
      // caso es pedir datos que no hacían falta, no cobrar de más.
      .catch(() => setDocumenta({ documento: "electronico", porque: null, pideDatosFiscales: true }));
  }, []);
  const [resumenReceptor, setResumenReceptor] = useState<ResumenReceptor | null>(null);
  const [condicionVenta, setCondicionVenta] = useState("01");
  // LA MONEDA DEL COMPROBANTE es otra cosa que la moneda con la que paga.
  // Se puede facturar en dólares y cobrar en colones, y al revés: el
  // comprobante lleva sus montos en su moneda con el tipo de cambio del
  // día, y el arqueo cuenta lo que de verdad entró a la caja.
  const [monedaComprobante, setMonedaComprobante] = useState<"CRC" | "USD">("CRC");
  const [tipoCambio, setTipoCambio] = useState<number | null>(null);

  const refBusqueda = useRef<HTMLInputElement>(null);
  /**
   * Si la cuenta la abrió ESTA visita.
   *
   * Una cuenta a la que se llegó por la lista o desde una atención no se
   * descarta aunque esté vacía: no es basura de esta visita, y alguien
   * puede estar por cargarle algo.
   */
  const abiertaAca = useRef(false);

  // --- Carga inicial --------------------------------------------------
  useEffect(() => {
    // Las listas vigentes y la que la clínica dejó preseleccionada.
    Promise.all([inventarioApi.listasPrecio(), ventasApi.parametros()])
      .then(([l, p]) => {
        setListas(l.listas.filter((x) => x.vigenteHoy));
        const preferida = p.parametros.lista_precio_id ?? "";
        if (preferida && l.listas.some((x) => x.id === preferida && x.vigenteHoy)) {
          setListaId(preferida);
        }
      })
      .catch(() => setListas([]));
  }, []);

  useEffect(() => {
    ventasApi.tipoCambio().then((r) => setTipoCambio(r.valor)).catch(() => setTipoCambio(null));

    // LOS PAQUETES SE SIGUEN PIDIENDO AL ENTRAR: son pocos --una
    // clínica tiene un puñado-- y la pantalla los necesita además del
    // buscador, para sugerir el que corresponde al paciente.
    //
    // LOS PRODUCTOS Y LOS SERVICIOS, NO: son miles y el buscador los
    // consulta al servidor. Traerlos de antemano era el defecto del
    // 24/12 --cien de 1 409-- y además pedía una llamada por producto.
    paquetesApi
      .plantillas(true)
      .then((r) => setPlantillas(r.plantillas.filter((x) => x.activa)))
      .catch(() => setPlantillas([]));
  }, []);

  /**
   * DESCARTAR LA CUENTA VACIA.
   *
   * Solo se ofrece cuando no hay ni un cargo; igual el backend vuelve a
   * comprobar las seis tablas que cuelgan de una cuenta, porque entre que
   * la pantalla dibuja el boton y alguien lo aprieta puede haber entrado
   * un cargo desde la atencion.
   */
  /**
   * ANULAR LA CUENTA VACÍA desde la propia cuenta.
   *
   * Sin motivo y sin aprobación: no hay nada que explicar ni nada que
   * deshacer. Queda quién y cuándo, que es lo que la diferencia de
   * descartarla.
   */
  const anularLaCuentaVacia = async () => {
    if (!cuentaId) return;
    const sigo = await confirmar({
      titulo: `Anular la cuenta #${numero}`,
      detalle:
        "La cuenta no tiene ningún cargo. Queda anulada, con su número y con quién la anuló.",
      etiquetaConfirmar: "Anular la cuenta",
    });
    if (!sigo) return;
    setDescartando(true);
    try {
      const r = await ventasApi.anularCuentaVacia(cuentaId);
      toast.exito(`Cuenta #${r.numero} anulada.`);
      navegar("/ventas");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo anular la cuenta.");
    } finally {
      setDescartando(false);
    }
  };

  const descartarLaCuenta = async () => {
    if (!cuentaId) return;
    setDescartando(true);
    try {
      const r = await ventasApi.descartarCuenta(cuentaId);
      toast.exito(`La cuenta #${r.numero} se descarto: nunca tuvo nada.`);
      // `/caja` TAMPOCO EXISTE --segunda ruta inventada del mismo
      // archivo, hermana de `/caja/cobro`--. Se vuelve al turno si lo hay,
      // y si no a la caja del día.
      navegar(sesionId ? `/ventas/caja/${sesionId}` : "/ventas");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descartar la cuenta.");
    } finally {
      setDescartando(false);
    }
  };

  /**
   * LA CUENTA VACIA SE DESCARTA AL SALIR, no solo si alguien aprieta el
   * boton.
   *
   * DEFECTO MEDIDO EL 15/12 EN LA DEMO: 11 de 19 cuentas abiertas estaban
   * vacias, 6 de ellas sin cliente, creadas entre las 04:03 y las 04:10
   * de entrar y salir del cobro. En Medicavet, 3 de 3.
   *
   * `e34e33d` construyo la CAPACIDAD de descartar --el boton y el
   * endpoint-- pero no el descarte AUTOMATICO: si la persona entra y se
   * va con Esc, con el boton de volver o cerrando la pestaña, la cuenta
   * queda abierta y vacia para siempre. Y como cada entrada al cobro abre
   * una cuenta nueva (ver el `useEffect` de abajo), el numero salta de
   * #19904 a #19907 en siete minutos.
   *
   * SE MIRA LA REFERENCIA Y NO EL ESTADO. El efecto de limpieza corre con
   * los valores que tenia al montarse, no con los ultimos: leer `cargos`
   * ahi descartaria una cuenta que SI tiene cargos. Por eso el dato viaja
   * en un `ref`, que siempre tiene lo de ahora.
   *
   * NO PIDE CONFIRMACION, y es deliberado: una cuenta sin un solo cargo y
   * sin cliente no es nada que alguien haya hecho. Preguntar seria pedirle
   * a recepcion que decida sobre algo que no existe.
   */
  const estadoAlSalir = useRef<{ id: string | null; vacia: boolean; propia: boolean }>({
    id: null,
    vacia: true,
    propia: false,
  });
  estadoAlSalir.current = {
    id: cuentaId,
    vacia: cargos.length === 0 && !cliente,
    // SOLO LA QUE ESTA PANTALLA ABRIO. Una cuenta que ya existia --se
    // llego por la lista o desde una atencion-- no se descarta aunque
    // este vacia: no es basura de esta visita.
    propia: abiertaAca.current,
  };

  useEffect(() => {
    const soltar = () => {
      const e = estadoAlSalir.current;
      if (!e.id || !e.vacia || !e.propia) return;
      // `keepalive` PARA QUE SOBREVIVA AL CIERRE DE LA PESTAÑA: un fetch
      // normal se cancela cuando el documento se descarga, y entonces la
      // cuenta queda igual. Es lo mismo que ya hace el autoguardado de la
      // atencion.
      void ventasApi.descartarCuentaAlSalir(e.id);
    };
    window.addEventListener("beforeunload", soltar);
    return () => {
      window.removeEventListener("beforeunload", soltar);
      soltar();
    };
    // Sin dependencias A PROPOSITO: se registra una vez y lee del ref.
  }, []);

  const recargarCuenta = useCallback(async (id: string) => {
    const d = await ventasApi.cuenta(id);
    setCargos(d.cargos.filter((c) => !c.anulado_en));
    setTotales(d.totales);
    setNumero(d.cuenta.numero);

    // EL CLIENTE SALE DE LA CUENTA, no del estado de la pantalla. Una
    // cuenta abierta desde una atención o una cita ya lo trae
    // (`abrirCuenta` lo escribe con el dueño del paciente), y al
    // recargar la pantalla tiene que seguir ahí.
    //
    // No se sobreescribe lo que el cajero acaba de elegir: la recarga
    // corre después de cada cargo, y pisar su elección con el valor
    // viejo sería el mismo defecto con otra cara.
    if (d.cuenta.propietario_id) {
      setCliente((previo) =>
        previo?.id === d.cuenta.propietario_id
          ? previo
          : ({
              id: d.cuenta.propietario_id!,
              nombre: d.cuenta.cliente_nombre ?? "Cliente de la cuenta",
              telefono: null,
              email: null,
              numero_identificacion: null,
              tipo_identificacion_etiqueta: null,
              tipo_identificacion_codigo: null,
              cantidad_pacientes: 0,
            } as ReceptorEncontrado)
      );
      setClienteDeLaCuenta(true);
      setVentaSinCliente(false);
    }
  }, []);

  useEffect(() => {
    const preparar = async () => {
      setCargando(true);
      try {
        let id = cuentaId;
        if (!id) {
          const nueva = await ventasApi.abrirCuenta({ sesionId: sesionId || undefined });
          id = nueva.id;
          setCuentaId(id);
          // LA ABRIO ESTA VISITA: solo esas se descartan al salir.
          abiertaAca.current = true;
        }
        await recargarCuenta(id);
      } catch (err) {
        toast.error((err as Error).message);
      } finally {
        setCargando(false);
        refBusqueda.current?.focus();
      }
    };
    preparar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Búsqueda de cliente -------------------------------------------
  useEffect(() => {
    if (!cliente?.id) {
      setSaldoAFavor(null);
      setCreditoCliente(null);
      return;
    }
    ventasApi
      .cuentaCorriente(cliente.id)
      .then((r) => {
        setSaldoAFavor(Number(r.saldoAFavor ?? 0));
        // El crédito viene en la MISMA respuesta: no hace falta una
        // segunda llamada para saber si se ofrece «A crédito».
        setCreditoCliente(
          r.credito
            ? {
                habilitado: Boolean(r.credito.habilitado),
                limite: Number(r.credito.limite ?? 0),
                usado: Number(r.credito.usado ?? 0),
                disponible: Number(r.credito.disponible ?? 0),
              }
            : null
        );
      })
      .catch(() => {
        setSaldoAFavor(null);
        setCreditoCliente(null);
      });
  }, [cliente?.id]);

  /**
   * LA REVISIÓN DEL CRÉDITO, EN VIVO.
   *
   * Con retardo porque se dispara al teclear el monto, y pidiéndole la
   * respuesta al backend en vez de calcularla acá: el texto que se
   * muestra es LITERALMENTE el que el cobro va a devolver si se aprieta
   * igual. Ver `revisarVentaACredito`.
   */
  useEffect(() => {
    const hayCredito = medios.some((m) => m.medio === "credito" && Number(m.monto) > 0);
    const condicionDice = condicionVenta !== "01";
    // Sin crédito por ningún lado no hay nada que revisar, y preguntar
    // en cada tecla de una venta de contado es ruido.
    if (!hayCredito && !condicionDice) {
      setAvisoCredito(null);
      return;
    }
    const t = setTimeout(() => {
      ventasApi
        .revisarCredito({
          deudorId: cliente?.id ?? null,
          condicionVenta,
          medios: medios
            .filter((m) => Number(m.monto) > 0)
            .map((m) => ({ medio: m.medio, monto: Number(m.monto), moneda: m.moneda })),
        })
        .then(setAvisoCredito)
        .catch(() => setAvisoCredito(null));
    }, 400);
    return () => clearTimeout(t);
  }, [medios, condicionVenta, cliente?.id]);

  /**
   * Asocia el cliente A LA CUENTA, en el backend.
   *
   * `null` es «venta sin cliente (contado)»: un caso legítimo del
   * mostrador, no un dato faltante.
   */
  const elegirCliente = async (elegido: ReceptorEncontrado | null) => {
    if (!cuentaId) return;
    setGuardandoCliente(true);
    try {
      await ventasApi.asignarClienteDeCuenta(cuentaId, elegido?.id ?? null);
      setCliente(elegido);
      setClienteDeLaCuenta(false);
      setCambiandoCliente(false);
      setVentaSinCliente(elegido === null);
      setBuscaCliente("");
      limpiarClientes();
      // El receptor por defecto es el mismo cliente; si el cajero ya
      // había elegido otro a propósito, el selector lo conserva —esto
      // solo limpia lo que correspondía al cliente anterior—.
      setEleccionReceptor(null);
      setResumenReceptor(null);
    } catch (err) {
      // EL AVISO DE CUENTA DUPLICADA LLEVA A LA CUENTA.
      //
      // Reclamo de Miguel del 1 de diciembre: recibió «Hugo Espinoza ya
      // tiene la cuenta #2712 abierta» y se quedó buscándola en una lista
      // paginada de diez en diez, ordenada de la más vieja a la más
      // nueva. El mensaje era correcto y no servía para nada.
      //
      // Ahora el backend devuelve 409 con el id de la otra cuenta, así
      // que el aviso puede llevar a ella. Y cuando esa cuenta está
      // VACÍA, que es el caso frecuente --se abrió sin querer--, se
      // ofrece cerrarla y seguir en esta: es la única de las tres
      // salidas que de verdad resuelve el problema en vez de mudarlo.
      const otra = (err as ApiError | undefined)?.data as
        | { otra?: { cuentaId: string; numero: number; vacia: boolean } }
        | undefined;
      const o = otra?.otra;
      if (o) {
        if (o.vacia) {
          toast.aviso(`${(err as Error).message} Esa cuenta está vacía.`, {
            etiqueta: `Cerrar la #${o.numero} y usar esta`,
            alUsar: () => void cerrarLaOtraYSeguir(o.numero, o.cuentaId, elegido),
          });
        } else {
          toast.aviso((err as Error).message, {
            etiqueta: `Ir a la cuenta #${o.numero}`,
            // LA MISMA RUTA QUE USA LA LISTA DE CUENTAS ABIERTAS.
            //
            // Decía `/caja/cobro?cuenta=…`, que NO EXISTE: la ruta real
            // es `/ventas/cobro/:id`, y el router caía al Inicio. Era la
            // única referencia a `/caja/` en todo el frontend --un enlace
            // suelto, escrito de memoria, que nunca llevó a ningún lado--.
            //
            // Y lleva el `?sesion=`, como la lista (`CajaDelDia`, la
            // columna de cuentas abiertas): sin él la pantalla de cobro
            // abre sin turno y no deja cobrar, que es llegar a la cuenta
            // correcta pero inservible.
            alUsar: () =>
              navegar(
                sesionId
                  ? `/ventas/cobro/${o.cuentaId}?sesion=${sesionId}`
                  : `/ventas/cobro/${o.cuentaId}`
              ),
          });
        }
      } else {
        toast.error((err as Error).message);
      }
    } finally {
      setGuardandoCliente(false);
    }
  };

  /**
   * Cierra la otra cuenta --vacía-- y asocia el cliente a esta.
   *
   * CON CONFIRMACIÓN, aunque esté vacía: «cerrar» suena a algo que no se
   * deshace, y la persona acaba de descubrir que había otra cuenta que no
   * sabía que existía. Que el sistema diga qué va a hacer antes de
   * hacerlo cuesta un clic.
   *
   * Si el descarte falla --porque entre el aviso y el clic alguien le
   * cargó algo-- NO se asocia nada y se dice por qué. Media operación es
   * peor que ninguna.
   */
  const cerrarLaOtraYSeguir = async (
    numero: number,
    otraCuentaId: string,
    elegido: ReceptorEncontrado | null
  ) => {
    const sigue = await confirmar({
      titulo: `Cerrar la cuenta #${numero} y usar esta`,
      detalle:
        `La cuenta #${numero} no tiene ningún cargo, así que se cierra y el cliente queda en ` +
        `esta. No se pierde nada: una cuenta vacía no tiene qué perder.`,
      etiquetaConfirmar: `Cerrar la #${numero}`,
    });
    if (!sigue) return;
    try {
      await ventasApi.descartarCuenta(otraCuentaId);
      toast.exito(`La cuenta #${numero} se cerró. Ahora el cliente está en esta.`);
      await elegirCliente(elegido);
    } catch (e) {
      toast.error(`No se pudo cerrar la #${numero}: ${(e as Error).message}`);
    }
  };

  // --- Atajos ---------------------------------------------------------
  useEffect(() => {
    const atajo = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        refBusqueda.current?.focus();
        refBusqueda.current?.select();
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (totales && totales.saldo > 0) setPanelCobro(true);
      }
    };
    window.addEventListener("keydown", atajo);
    return () => window.removeEventListener("keydown", atajo);
  }, [totales]);

  // --- EL BUSCADOR ÚNICO ----------------------------------------------
  // ===================================================================
  // EL BUSCADOR CONSULTA AL SERVIDOR, SOBRE EL CATÁLOGO COMPLETO
  // ===================================================================
  //
  // Antes esto era un `useMemo` que filtraba las cien filas traídas al
  // entrar. Ahora pregunta, con 250 ms de espera entre teclas: lo
  // bastante corto para que no se sienta y lo bastante largo para no
  // consultar siete veces mientras se escribe «canis full».
  //
  // EL LECTOR DE CÓDIGO DE BARRAS SIGUE FUNCIONANDO IGUAL, y mejor: el
  // lector escribe el código de golpe y después manda Enter, así que
  // llega una sola consulta; y el servidor busca TAMBIÉN por código de
  // barras y código interno de la presentación, cosa que el filtro en
  // memoria no hacía —solo miraba los nombres—.
  useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) {
      setCoincidencias([]);
      setHayEnTotal(0);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    let vigente = true;
    const t = setTimeout(() => {
      ventasApi
        .buscarCatalogo(q)
        .then((r) => {
          // SI LLEGÓ TARDE, NO PISA LO NUEVO: dos consultas en vuelo y
          // la lenta respondiendo última dejaría en pantalla el
          // resultado de lo que ya no está escrito.
          if (!vigente) return;
          setCoincidencias(r.hallazgos);
          setHayEnTotal(r.hay);
        })
        .catch(() => {
          if (!vigente) return;
          setCoincidencias([]);
          setHayEnTotal(0);
        })
        .finally(() => {
          if (vigente) setBuscando(false);
        });
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [busqueda]);


  const agregar = async (hallazgo: HallazgoDelCatalogo, lote?: string) => {
    if (!cuentaId) return;
    const cant = Number(cantidad.replace(",", ".")) || 1;

    // EL LOTE DE UN CONTROLADO SE PIDE ANTES DE AGREGAR (D-042). El
    // backend lo rechaza igual --`LoteObligatorio`--, pero hacer que la
    // caja lo descubra con un error rojo después de apretar «Agregar» es
    // hacerle perder el intento a quien tiene el cliente enfrente.
    if (hallazgo.tipo === "producto" && hallazgo.esControlado && !lote) {
      setPidiendoLote(hallazgo);
      setLoteElegido(hallazgo.lotes[0]?.id ?? "");
      return;
    }

    if (hallazgo.tipo === "paquete") {
      // No se agrega desde acá: necesita la mascota y sus
      // restricciones. Se preselecciona en el panel que ya sabe eso.
      setPlantillaSugerida(hallazgo.id);
      setBusqueda("");
      toast.info(
        `«${hallazgo.titulo}» quedó elegido abajo, en el panel de paquetes: falta decir para cuál mascota.`
      );
      return;
    }

    if (hallazgo.tipo === "producto" && cant * hallazgo.factor > hallazgo.existencia) {
      toast.aviso(
        `Hay ${hallazgo.existencia} ${hallazgo.unidad} y esto descontaría ` +
          `${cant * hallazgo.factor}. Se registra igual si el producto lo permite.`
      );
    }

    setOcupado(true);
    try {
      const r = await ventasApi.agregarCargo(cuentaId, {
        origen: "mostrador",
        ...(hallazgo.tipo === "producto"
          ? { presentacionId: hallazgo.id }
          : { servicioId: hallazgo.id }),
        cantidad: cant,
        ...(lote ? { loteId: lote } : {}),
        // `null` explícito = a precio base. Sin esto el backend usaría
        // la preseleccionada de la clínica y el cajero no podría
        // volver al base para una línea.
        listaPrecioId: listaId || null,
      });
      setPidiendoLote(null);
      setLoteElegido("");
      setTotales(r.totales);
      await recargarCuenta(cuentaId);
      setBusqueda("");
      setCantidad("1");
      setElegido("");
      refBusqueda.current?.focus();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async () => {
    if (!cuentaId || !quitando) return;
    setOcupado(true);
    try {
      await ventasApi.quitarCargo(cuentaId, quitando.id, motivoQuitar);
      await recargarCuenta(cuentaId);
      toast.exito("Línea quitada. Si movía producto, volvió a su lote.");
      setQuitando(null);
      setMotivoQuitar("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const recibidoCrc = medios.reduce((a, m) => {
    const n = Number(m.monto.replace(",", ".")) || 0;
    const tc = m.moneda === "USD" ? tipoCambio ?? 0 : 1;
    return a + n * tc;
  }, 0);
  /** Lo que hay que cobrar: el saldo menos el IVA devuelto, si lo hay. */
  const aCobrar = previa ? previa.aCobrar : totales ? totales.saldo : 0;
  const vuelto = Math.max(0, Math.round((recibidoCrc - aCobrar) * 100) / 100);

  // SE RECALCULA AL CAMBIAR EL REPARTO, con un respiro de 300 ms para no
  // consultar en cada tecla del monto. Mientras el panel está cerrado no
  // se pide nada: no hay reparto que mirar.
  useEffect(() => {
    if (!panelCobro || !cuentaId) {
      setPrevia(null);
      return;
    }
    const reparto = medios
      .map((m) => ({
        medio: m.medio,
        montoCrc:
          (Number(m.monto.replace(",", ".")) || 0) *
          (m.moneda === "USD" ? tipoCambio ?? 0 : 1),
      }))
      .filter((m) => m.medio !== "");
    const t = setTimeout(() => {
      ventasApi
        .vistaPreviaCobro(cuentaId, reparto)
        .then(setPrevia)
        .catch(() => setPrevia(null));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelCobro, cuentaId, JSON.stringify(medios), tipoCambio]);

  const cobrar = async () => {
    if (!cuentaId || !totales) return;
    setOcupado(true);
    try {
      const r = await ventasApi.cobrar(cuentaId, {
        sesionId,
        tipoComprobante,
        monedaComprobante,
        condicionVenta,
        plazoCreditoDias: condicionVenta === "10" ? 30 : undefined,
        // La ELECCIÓN, no el receptor armado: el backend lo resuelve
        // con el mismo punto único que la pantalla "Emitir", y de ahí
        // sale también quién es el deudor si la venta es a crédito.
        eleccionReceptor: eleccionReceptor ?? undefined,
        medios: medios
          .filter((m) => Number(m.monto.replace(",", ".")) > 0)
          .map((m) => ({
            medio: m.medio,
            moneda: m.moneda,
            monto: Number(m.monto.replace(",", ".")),
            referencia: m.referencia.trim() || undefined,
          })),
      });
      toast.exito(
        `Cobrado ${formatearMonto(r.total)}${r.vueltoCrc > 0 ? ` · vuelto ${formatearMonto(r.vueltoCrc)}` : ""}` +
          (r.consecutivo ? ` · comprobante ${r.consecutivo}` : "")
      );
      navegar(`/ventas/tiquete/${r.cobroId}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  if (cargando) return <LoadingState forma="tarjetas" cantidad={2} />;

  return (
    <div>
      <Link
        to={sesionId ? `/ventas/caja/${sesionId}` : "/ventas"}
        className="text-sm text-text-muted hover:text-primary"
      >
        ← Caja
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-primary">
            Cobro {numero !== null && <span className="text-text-muted">· cuenta #{numero}</span>}
          </h2>
          <p className="mt-1 text-xs text-text-muted">F2 buscar · F4 cobrar · Esc cerrar</p>
        </div>
        {/* El aviso solo cuando de verdad NO hay caja abierta: mientras
            se averigua, decirlo es mentir medio segundo. */}
        {buscandoSesion ? (
          <Badge variant="neutral" dot>
            Buscando la caja abierta…
          </Badge>
        ) : (
          !sesionId && (
            <Badge variant="warning" dot>
              Sin sesión de caja: abra una para poder cobrar
            </Badge>
          )
        )}
      </div>

      <div className="mt-6 flex flex-col gap-4">
        {/* ------------------------------------ Cliente de la cuenta */}
        <Card>
          <CardTitle>Cliente de la cuenta</CardTitle>
          <CardDescription>
            De quién es la cuenta: sus <strong>paquetes</strong>, su <strong>saldo a favor</strong>,
            sus <strong>beneficios</strong> y su <strong>cuenta corriente</strong>. No es lo mismo
            que a nombre de quién sale el comprobante, que se elige abajo.
          </CardDescription>

          {cliente && !cambiandoCliente ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div>
                <p className="font-semibold text-text-primary">{cliente.nombre}</p>
                {clienteDeLaCuenta && (
                  <p className="text-xs text-text-muted">
                    Llegó con la cuenta: la abrió una atención o una cita.
                  </p>
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setCambiandoCliente(true)}>
                Cambiar
              </Button>
            </div>
          ) : ventaSinCliente && !cambiandoCliente ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Badge>Venta sin cliente (contado)</Badge>
              <Button variant="ghost" size="sm" onClick={() => setCambiandoCliente(true)}>
                Asociar un cliente
              </Button>
            </div>
          ) : (
            <div className="relative mt-3 max-w-md">
              <Input
                label="Buscar el cliente"
                value={buscaCliente}
                onChange={(e) => setBuscaCliente(e.target.value)}
                placeholder="Nombre, cédula, teléfono o nombre de la mascota"
                disabled={guardandoCliente}
              />
              {errorBusqueda && <p className="mt-1 text-xs text-error">{errorBusqueda}</p>}
              {clientes.length > 0 && (
                <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-black/10 bg-surface shadow-lg">
                  {clientes.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-black/5"
                        onClick={() => void elegirCliente(c)}
                      >
                        {c.nombre}
                        {/* QUIÉN ES, con el mismo formato en todas las
                            pantallas: la mascota que coincidió —si no,
                            buscar «Nube» devuelve nombres de personas y
                            parece un error del buscador—, el teléfono y la
                            identificación. */}
                        <span className="block text-xs text-text-muted">
                          {detalleDelCliente(c) ?? "sin identificación"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void elegirCliente(null)}
                  disabled={guardandoCliente}
                >
                  Venta sin cliente (contado)
                </Button>
                {(cliente || ventaSinCliente) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCambiandoCliente(false);
                      setBuscaCliente("");
                      limpiarClientes();
                    }}
                  >
                    Cancelar
                  </Button>
                )}
              </div>
            </div>
          )}

          {cliente && saldoAFavor !== null && saldoAFavor > 0 && (
            <p className="mt-3 text-sm text-text-primary">
              Tiene <strong>{formatearMonto(saldoAFavor)}</strong> de saldo a favor. Se puede usar
              como medio de pago.
            </p>
          )}
        </Card>

        {/* -------------------------------------------- Líneas */}
        <Card>
          <CardTitle>Qué se lleva</CardTitle>
          <CardDescription>
            Escriba el nombre o pase el lector de código de barras: con el foco acá, el lector
            escribe solo. Encuentra <strong>productos, servicios y paquetes</strong>.
          </CardDescription>

          <div className="mt-3 grid gap-2 sm:grid-cols-6">
            <div className="sm:col-span-4">
              <Input
                ref={refBusqueda}
                label="Producto, servicio o paquete"
                name="buscarCatalogo"
                data-sin-guardar="no"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && coincidencias.length > 0) {
                    e.preventDefault();
                    const elegidoAhora =
                      coincidencias.find((c) => c.id === elegido) ?? coincidencias[0];
                    void agregar(elegidoAhora);
                  }
                }}
                placeholder="amoxicilina, baño, vacunación anual, 7501234…"
              />
            </div>
            <Input
              label="Cantidad"
              name="cantidadNueva"
              data-sin-guardar="no"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
            />
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={ocupado || coincidencias.length === 0}
                onClick={() => {
                  const elegidoAhora =
                    coincidencias.find((c) => c.id === elegido) ?? coincidencias[0];
                  void agregar(elegidoAhora);
                }}
              >
                Agregar
              </Button>
            </div>
          </div>

          {listas.length > 0 && (
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <div className="w-64">
                <Select
                  label="Lista de precio de esta venta"
                  name="listaPrecioVenta"
                  data-sin-guardar="no"
                  value={listaId}
                  onChange={(e) => setListaId(e.target.value)}
                  options={[
                    { value: "", label: "Precio base del catálogo" },
                    ...listas.map((l) => ({ value: l.id, label: l.nombre })),
                  ]}
                />
              </div>
              <p className="pb-2 text-xs text-text-muted">
                Rige las líneas que se agreguen de acá en adelante. Las ya cargadas no se retasan:
                el precio con el que entró una línea es un hecho.
              </p>
            </div>
          )}

          {/* QUÉ ESTÁ PASANDO MIENTRAS SE BUSCA. Sin esto, entre que se
              deja de escribir y llega la respuesta la lista se ve vacía,
              que es indistinguible de «no existe». */}
          {buscando && busqueda.trim().length >= 2 && (
            <p className="mt-2 text-xs text-text-muted">Buscando en el catálogo…</p>
          )}
          {!buscando && busqueda.trim().length >= 2 && coincidencias.length === 0 && (
            <p className="mt-2 text-xs text-text-muted">
              No hay nada en el catálogo que coincida con «{busqueda.trim()}». Se buscó por nombre,
              código y código de barras.
            </p>
          )}
          {/* SI HAY MÁS DE LOS QUE CABEN, SE DICE. Una lista recortada en
              silencio es el defecto que esta pantalla acaba de dejar
              atrás: lo que no se muestra tiene que notarse. */}
          {hayEnTotal > coincidencias.length && (
            <p className="mt-2 text-xs text-warning">
              Se muestran {coincidencias.length} de {hayEnTotal} que coinciden. Escriba un poco más
              para acotar.
            </p>
          )}
          {coincidencias.length > 0 && (
            <ul className="mt-2 max-h-56 overflow-auto rounded-lg border border-black/10">
              {coincidencias.map((p) => (
                <li key={`${p.tipo}-${p.id}`}>
                  <button
                    type="button"
                    onClick={() => void agregar(p)}
                    className={[
                      "block w-full px-3 py-2 text-left text-sm hover:bg-black/5",
                      elegido === p.id ? "bg-black/5" : "",
                    ].join(" ")}
                  >
                    <span className="font-medium">{p.titulo}</span>
                    {p.tipo !== "producto" && (
                      <Badge variant={p.tipo === "paquete" ? "info" : "neutral"} className="ml-2">
                        {p.tipo === "paquete" ? "Paquete" : "Servicio"}
                      </Badge>
                    )}
                    <span className="block text-xs text-text-muted">
                      {p.precio !== null ? formatearMonto(p.precio) : "sin precio"} · {p.detalle}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                  <th className="py-2">Detalle</th>
                  <th className="py-2 text-right">Cant.</th>
                  <th className="py-2 text-right">Precio</th>
                  <th className="py-2 text-right">Desc.</th>
                  <th className="py-2 text-right">Total</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {cargos.map((c) => (
                  <tr key={c.id} className="border-b border-black/5">
                    <td className="py-2">
                      {c.descripcion}
                      {c.paciente && <span className="block text-xs text-accent">{c.paciente}</span>}
                    </td>
                    <td className="py-2 text-right">{Number(c.cantidad)}</td>
                    <td className="py-2 text-right">
                      {formatearMonto(c.precio_unitario)}
                      {c.lista_precio_nombre && (
                        <span className="block text-xs text-text-muted">
                          {c.lista_precio_nombre}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {Number(c.descuento) > 0 ? `−${formatearMonto(c.descuento)}` : "—"}
                    </td>
                    <td className="py-2 text-right font-medium">
                      {formatearMonto(
                        Number(c.cantidad) * Number(c.precio_unitario) - Number(c.descuento)
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          className="rounded px-2 py-1 text-xs text-text-muted underline hover:text-primary"
                          onClick={() => setEditando(c)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="rounded px-2 py-1 text-xs text-text-muted underline hover:text-error"
                          onClick={() => {
                            setQuitando(c);
                            setMotivoQuitar("");
                          }}
                        >
                          Quitar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {cargos.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-text-muted">
                      Todavía no hay nada en la cuenta.
                      {/* DESCARTARLA, PARA NO DEJAR UNA CUENTA VACIA
                          (pedido de Medicavet: «no crear cuentas vacias»).
                          Medido en produccion: hay 2 cuentas abiertas sin
                          un solo cargo. Cada una se lleva un numero del
                          consecutivo y queda en la lista de cuentas
                          abiertas molestando a quien cobra.

                          NO LA CIERRA: cerrar es lo que hace el cobro, y
                          una cuenta cerrada en cero es una venta de cero
                          en los reportes. La borra, y su numero vuelve a
                          estar disponible. */}
                      {cuentaId && (
                        <span className="mt-3 block">
                          <button
                            type="button"
                            className="text-sm font-semibold text-primary-texto underline"
                            disabled={descartando}
                            onClick={() => void descartarLaCuenta()}
                          >
                            Descartar la cuenta #{numero}
                          </button>
                          <span className="mt-1 block text-xs">
                            No queda registro ni sale en los reportes: nunca tuvo nada.
                          </span>
                          {/* ANULARLA, cuando sí se quiere que quede
                              rastro. Descartar borra la fila y libera el
                              número —sirve para la cuenta que se abrió
                              hace diez segundos por error—; anular la
                              deja con su número, con quién y con cuándo.
                              Son dos cosas distintas y las dos hacen
                              falta: la segunda es la que pidió Medicavet
                              el 24/12. Ninguna pide aprobación, porque
                              una cuenta en cero no tiene nada que
                              perder. */}
                          <button
                            type="button"
                            // `inline-block` Y NO `block`: con `block` el
                            // botón es una caja de nivel bloque y se pega
                            // al borde izquierdo, mientras su explicación
                            // —que sí es texto— queda centrada abajo. Se
                            // veía torcido al lado de «Descartar».
                            className="mt-2 inline-block text-sm font-semibold text-primary-texto underline"
                            disabled={descartando}
                            onClick={() => void anularLaCuentaVacia()}
                          >
                            Anular la cuenta #{numero}
                          </button>
                          <span className="mt-1 block text-xs">
                            Queda anulada, con su número y con quién la anuló.
                          </span>
                        </span>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* LOS PAQUETES DEL CLIENTE (prompt 15b, §A2-A4). Va DEBAJO de la
            cuenta y arriba del total, que es el orden en que el cajero
            trabaja: primero ve qué hay en la cuenta, después qué de eso
            ya está pagado con un paquete, y recién entonces cobra. */}
        <PaquetesEnCaja
          propietarioId={cliente?.id ?? null}
          cuentaId={cuentaId}
          cargos={cargos}
          plantillaSugerida={plantillaSugerida}
          onCambio={() => {
            if (cuentaId) void recargarCuenta(cuentaId);
          }}
        />

        {/* ---------------------------------- Total, ABAJO de las líneas */}
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-[220px]">
              <CardTitle>Total</CardTitle>
              {totales && (
                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between gap-8">
                    <dt className="text-text-muted">Neto</dt>
                    <dd>{formatearMonto(totales.neto)}</dd>
                  </div>
                  {totales.descuentos > 0 && (
                    <div className="flex justify-between gap-8">
                      <dt className="text-text-muted">Descuentos</dt>
                      <dd>−{formatearMonto(totales.descuentos)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-8">
                    <dt className="text-text-muted">Impuesto</dt>
                    <dd>{formatearMonto(totales.impuesto)}</dd>
                  </div>
                </dl>
              )}
            </div>
            <div className="text-right">
              {/* El total, en grande: es el número que se lee a un metro. */}
              <p className="text-4xl font-bold text-primary">
                {totales ? formatearMonto(totales.saldo) : "—"}
              </p>
              {totales && totales.cobrado > 0 && (
                <p className="text-xs text-text-muted">
                  Ya cobrado: {formatearMonto(totales.cobrado)}
                </p>
              )}
              <Button
                className="mt-3"
                disabled={!sesionId || !totales || totales.saldo <= 0}
                onClick={() => setPanelCobro(true)}
              >
                Cobrar (F4)
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* ------------------------------------------ Editar una línea */}
      {editando && cuentaId && (
        <EditorDeLinea
          cuentaId={cuentaId}
          cargo={editando}
          puedeEditarPrecio={puedeEditarPrecio}
          puedeDescontar={puedeDescontar}
          onCerrar={() => setEditando(null)}
          onGuardado={(aviso) => {
            setEditando(null);
            if (aviso) toast.aviso(aviso);
            else toast.exito("Línea actualizada.");
            void recargarCuenta(cuentaId);
          }}
        />
      )}

      {/* ------------------------- De qué lote sale el controlado (D-042) */}
      {pidiendoLote && (
        <Modal
          open
          onClose={() => setPidiendoLote(null)}
          title="¿De qué lote sale?"
          ancho="md"
          tipo="formulario"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPidiendoLote(null)}>
                Cancelar
              </Button>
              <Button
                disabled={!loteElegido || ocupado}
                onClick={() => void agregar(pidiendoLote, loteElegido)}
              >
                Agregar la línea
              </Button>
            </div>
          }
        >
          <p className="text-sm text-text-secondary">
            <strong>{pidiendoLote.titulo}</strong> es un medicamento controlado. El libro que
            mira la autoridad se lleva por lote, así que no se puede agregar sin decir de cuál
            sale: acá no hay «el que venza primero».
          </p>
          <div className="mt-3">
            {pidiendoLote.tipo === "producto" && pidiendoLote.lotes.length === 0 ? (
              <p className="text-sm text-danger">
                No hay ningún lote con existencia de este producto. Hay que ingresarlo al
                inventario antes de poder venderlo.
              </p>
            ) : (
              <Select
                label="Lote"
                value={loteElegido}
                onChange={(e) => setLoteElegido(e.target.value)}
                options={
                  pidiendoLote.tipo === "producto"
                    ? pidiendoLote.lotes.map((l) => ({
                        value: l.id,
                        label: `${l.numero} · quedan ${l.cantidad}${
                          l.vence ? ` · vence ${l.vence.slice(0, 10)}` : ""
                        }`,
                      }))
                    : []
                }
              />
            )}
          </div>
        </Modal>
      )}

      {/* ------------------------------------------- Quitar una línea */}
      {quitando && (
        <Modal
          open
          onClose={() => setQuitando(null)}
          title="Quitar la línea"
          ancho="md"
          tipo="formulario"
        >
          <p className="text-sm text-text-secondary">
            «{quitando.descripcion}» sale de la cuenta. <strong>No se borra:</strong> queda anulada
            con su motivo, y si movía producto, vuelve al lote del que salió — el mismo camino que
            una anulación en caja.
          </p>
          <div className="mt-3">
            <Input
              label="Motivo (opcional)"
              name="motivoQuitar"
              value={motivoQuitar}
              onChange={(e) => setMotivoQuitar(e.target.value)}
              placeholder="El cliente cambió de opinión"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setQuitando(null)}>
              Cancelar
            </Button>
            <Button disabled={ocupado} onClick={() => void quitar()}>
              Quitarla
            </Button>
          </div>
        </Modal>
      )}

      {/* ------------------------------------------ Cobrar, EN UN MODAL */}
      {panelCobro && totales && (
        <Modal
          open
          onClose={() => setPanelCobro(false)}
          title={`Cobrar ${formatearMonto(aCobrar)}`}
          ancho="lg"
          tipo="formulario"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-text-muted">
                  Recibido {formatearMonto(recibidoCrc)} · vuelto{" "}
                  <span className="text-lg font-bold text-success">{formatearMonto(vuelto)}</span>
                </p>
                {/* EL IVA QUE NO SE LE COBRA, con las tres líneas que
                    pide la ley: el impuesto documentado, lo devuelto y
                    el total cobrado. Solo aparece cuando hay algo que
                    devolver: una clínica sin servicios al 4 % no tiene
                    por qué leer una línea en cero. */}
                {previa && previa.ivaDevuelto > 0 && (
                  <p className="text-xs text-text-primary">
                    IVA devuelto por pago con tarjeta:{" "}
                    <strong>−{formatearMonto(previa.ivaDevuelto)}</strong> · total a cobrar{" "}
                    <strong>{formatearMonto(previa.aCobrar)}</strong>
                  </p>
                )}
                {previa &&
                  previa.impuestoDeSalud > 0 &&
                  previa.ivaDevuelto === 0 &&
                  previa.motivo === "sin_medio_electronico" && (
                    <p className="text-xs text-text-muted">
                      Esta cuenta tiene {formatearMonto(previa.impuestoDeSalud)} de IVA al 4 % que se
                      devolvería si se pagara con tarjeta.
                    </p>
                  )}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setPanelCobro(false)}>
                  Cancelar (Esc)
                </Button>
                <Button disabled={ocupado || recibidoCrc <= 0} onClick={() => void cobrar()}>
                  {ocupado ? "Cobrando…" : "Confirmar el cobro"}
                </Button>
              </div>
            </div>
          }
        >
          <div className="space-y-2">
            {/* LO QUE VA A RECIBIR EL CLIENTE, DICHO ANTES DE COBRAR. Con
                documento interno no hay nada fiscal que elegir, y el
                formulario lo refleja en vez de ofrecer campos que no se
                van a usar. */}
            {documenta?.documento === "interno" && (
              <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                <p className="font-semibold text-text-primary">
                  Esta venta se cierra con un documento interno, sin valor fiscal.
                </p>
                <p className="mt-1 text-text-secondary">{documenta.porque}</p>
                <p className="mt-1 text-xs text-text-muted">
                  La venta se registra, la caja se mueve y el inventario se descuenta igual. No se
                  manda nada a Hacienda.
                </p>
              </div>
            )}

            {documenta?.pideDatosFiscales !== false && (
            <>
            <Select
              label="Comprobante"
              name="tipoComprobante"
              value={tipoComprobante}
              onChange={(e) => setTipoComprobante(e.target.value as "01" | "04")}
              options={[
                { value: "04", label: "Tiquete electrónico" },
                { value: "01", label: "Factura (exige cliente identificado)" },
              ]}
            />
            <div className="rounded-lg border border-black/5 p-2">
              <p className="text-sm font-semibold text-text-primary">A nombre de quién sale</p>
              <p className="mb-2 mt-0.5 text-xs text-text-muted">
                Puede no ser el dueño: su empresa, una fundación, un familiar. La cuenta y el
                expediente siguen siendo del dueño.
              </p>
              <SelectorReceptor
                propietarioId={cliente?.id ?? null}
                propietarioNombre={cliente?.nombre ?? null}
                exigeIdentificacion={tipoComprobante === "01"}
                onCambio={(eleccion, resumen) => {
                  setEleccionReceptor(eleccion);
                  setResumenReceptor(resumen);
                  // Si no hay con qué facturar, el comprobante baja a
                  // tiquete solo: es lo que el prompt pide, y mejor
                  // que un botón que no responde.
                  if (eleccion.modo === "sin_datos") setTipoComprobante("04");
                }}
              />
              {tipoComprobante === "01" && resumenReceptor?.faltaIdentificacion && (
                <p className="mt-2 text-xs text-error">
                  Falta la identificación: con eso no se puede emitir factura. Cárguela o cobre con
                  tiquete.
                </p>
              )}
            </div>
            <Select
              label="Moneda del comprobante"
              name="monedaComprobante"
              value={monedaComprobante}
              onChange={(e) => setMonedaComprobante(e.target.value as "CRC" | "USD")}
              options={[
                { value: "CRC", label: "Colones" },
                {
                  value: "USD",
                  label: tipoCambio
                    ? `Dólares (al tipo de cambio ₡${tipoCambio})`
                    : "Dólares (sin tipo de cambio: no se puede)",
                },
              ]}
            />
            {monedaComprobante === "USD" && (
              <p className="text-xs text-text-muted">
                El comprobante sale con sus montos en dólares y el tipo de cambio del día guardado.
                Lo que el cliente paga puede ser en colones: son dos cosas distintas.
              </p>
            )}
            <Select
              label="Condición de venta"
              name="condicionVenta"
              value={condicionVenta}
              onChange={(e) => setCondicionVenta(e.target.value)}
              options={[
                { value: "01", label: "Contado" },
                { value: "10", label: "Crédito hasta 90 días (art. 27 LIVA)" },
              ]}
            />
            </>
            )}

            {/* EL CRÉDITO, ARRIBA DE LOS MEDIOS Y CON SU MOTIVO.

                Las cinco situaciones que Miguel probó el 15/12 caen
                todas acá, con el texto que el backend va a devolver si
                se aprieta igual. El botón de arreglo existe porque en
                dos de las cinco —la condición y los medios que no
                coinciden— la corrección es un solo campo, y hacérsela
                buscar al cajero con un cliente enfrente es gratuito.
                Lo que NO se hace es cambiar la condición de venta sola:
                es un dato fiscal, y lo elige una persona. */}
            {avisoCredito && !avisoCredito.ok && (
              <div className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
                <p>{avisoCredito.motivo}</p>
                {avisoCredito.problema === "credito_sin_condicion" && (
                  <Button
                    variant="ghost"
                    className="mt-1 px-0 text-sm underline"
                    onClick={() => setCondicionVenta("10")}
                  >
                    Poner la condición en «Crédito hasta 90 días»
                  </Button>
                )}
                {avisoCredito.problema === "condicion_sin_credito" && (
                  <Button
                    variant="ghost"
                    className="mt-1 px-0 text-sm underline"
                    onClick={() => setCondicionVenta("01")}
                  >
                    Poner la condición en «Contado»
                  </Button>
                )}
              </div>
            )}

            {/* LO QUE LE QUEDA DE CRÉDITO, cuando lo tiene y lo está
                usando. Es el mismo criterio que el saldo a favor: antes
                de elegir, no después de equivocarse. */}
            {avisoCredito?.ok &&
              avisoCredito.montoACredito > 0 &&
              creditoCliente?.habilitado && (
                <div className="rounded-lg bg-success/15 px-3 py-2 text-sm text-text-primary">
                  Se lleva <strong>{formatearMonto(avisoCredito.montoACredito)}</strong> a crédito.
                  Le quedaban {formatearMonto(creditoCliente.disponible)} de un límite de{" "}
                  {formatearMonto(creditoCliente.limite)}.
                </div>
              )}

            {/* EL SALDO A FAVOR, ARRIBA DE LOS MEDIOS. El §5 lo pide
                explicito: «verifica que tambien muestre el saldo a favor
                disponible antes de elegir los medios de pago». Antes de
                elegir, no despues de equivocarse. */}
            {saldoAFavor !== null && saldoAFavor > 0 && (
              <div className="rounded-lg bg-success/15 px-3 py-2 text-sm text-text-primary">
                <strong>Tiene {formatearMonto(saldoAFavor)} a favor.</strong> Para usarlo, elija el
                medio «Saldo a favor del cliente»: se aplica hasta donde alcance y el resto se cobra
                con otro medio.
              </div>
            )}

            {medios.map((m, i) => (
              <div key={i} className="rounded-lg border border-black/5 p-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select
                    label="Medio"
                    name={`medio-${i}`}
                    value={m.medio}
                    onChange={(e) =>
                      setMedios((ms) =>
                        ms.map((x, j) => (j === i ? { ...x, medio: e.target.value } : x))
                      )
                    }
                    options={mediosDisponibles({
                      hayCliente: Boolean(cliente?.id),
                      creditoHabilitado: Boolean(creditoCliente?.habilitado),
                      creditoYaElegido: m.medio === "credito",
                    })}
                  />
                  <Select
                    label="Moneda"
                    name={`moneda-${i}`}
                    value={m.moneda}
                    onChange={(e) =>
                      setMedios((ms) =>
                        ms.map((x, j) => (j === i ? { ...x, moneda: e.target.value } : x))
                      )
                    }
                    options={[
                      { value: "CRC", label: "Colones" },
                      {
                        value: "USD",
                        label: tipoCambio
                          ? `Dólares (₡${tipoCambio})`
                          : "Dólares (sin tipo de cambio)",
                      },
                    ]}
                  />
                  <Input
                    label="Monto"
                    name={`monto-${i}`}
                    value={m.monto}
                    onChange={(e) =>
                      setMedios((ms) =>
                        ms.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x))
                      )
                    }
                  />
                  {(m.medio === "02" || m.medio === "06") && (
                    <Input
                      label={m.medio === "02" ? "Autorización del datáfono" : "Referencia SINPE"}
                      name={`referencia-${i}`}
                      value={m.referencia}
                      onChange={(e) =>
                        setMedios((ms) =>
                          ms.map((x, j) => (j === i ? { ...x, referencia: e.target.value } : x))
                        )
                      }
                    />
                  )}
                </div>
                {medios.length > 1 && (
                  <button
                    type="button"
                    className="mt-1 text-xs text-text-muted underline"
                    onClick={() => setMedios((ms) => ms.filter((_, j) => j !== i))}
                  >
                    quitar
                  </button>
                )}
              </div>
            ))}

            <Button
              variant="secondary"
              className="w-full"
              onClick={() =>
                setMedios((ms) => [...ms, { medio: "02", moneda: "CRC", monto: "", referencia: "" }])
              }
            >
              <Icono nombre="agregar" className="mr-1 h-4 w-4" />
              Otro medio (pago mixto)
            </Button>
          </div>
        </Modal>
      )}
      {dialogos}
    </div>
  );
}
