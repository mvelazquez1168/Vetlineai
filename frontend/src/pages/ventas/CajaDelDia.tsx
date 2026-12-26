import { useEffect, useMemo, useState } from "react";
import { DevolucionModal } from "../../components/ventas/DevolucionModal";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Icono,
  Input,
  LoadingState,
  KpiCard,
  Modal,
  PageHeader,
  Select,
  Table,
  TableColumn,
  TiraIndicadores,
  useToast,
} from "../../components/ui";
import { plural } from "../../lib/plural";
import { formatearAperturaDeCuenta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";
import { useDialogos } from "../../hooks/useDialogos";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  Caja,
  CobroListado,
  CuentaListada,
  ETIQUETA_MEDIO,
  LineaEsperada,
  LineaPorMedio,
  MovimientoEfectivo,
  QUE_DECLARAR,
  Sesion,
  formatearMonto,
  ventasApi,
} from "../../lib/ventasApi";

// ---------------------------------------------------------------------
// LA CAJA DEL DÍA: la sesión abierta, sus cuentas, sus cobros y su
// cierre con arqueo.
//
// EL ARQUEO está hecho para que sirva: **el esperado NO se precarga en
// el campo del declarado**. Si lo hiciera, el cajero confirmaría el
// número del sistema sin contar y el arqueo dejaría de detectar nada.
// La diferencia aparece recién cuando el cajero escribe lo que contó.
//
// El esperado se muestra igual —no es un examen sorpresa— pero en otra
// columna.
// ---------------------------------------------------------------------

// LAS DENOMINACIONES SALEN DE LA BASE (prompt 08b, A2).
//
// Estaban acá, como constante, con el argumento de que «son un hecho del
// país y no una configuración de la clínica». El argumento se cayó por
// dos lados: el prompt pide que la clínica pueda editarlas, y una
// clínica que no recibe billetes de ₡20 000 no quiere esa línea en su
// planilla de conteo. Ahora vienen de `vta_denominaciones`, con la
// semilla del BCCR como filas de plataforma.
//
// EL RESPALDO ES VACÍO Y NO UNA COPIA: si la consulta falla, no se
// dibuja el conteo por denominación y se cuenta por total, que es lo que
// el cierre siempre permitió. Dejar acá una segunda lista sería tener el
// mismo dato en dos lugares, que es el defecto que esto corrige.
const SIN_DENOMINACIONES: Record<string, number[]> = {};

/**
 * Los cuatro órdenes de la lista de cuentas abiertas.
 *
 * Cada uno tiene un NOMBRE, y eso no es cosmético: antes había un
 * criterio («antiguedad» o «monto») y un sentido (`asc`) por separado,
 * cuatro combinaciones, y solo algunas querían decir algo. «Antigüedad
 * descendente» es «la más vieja primero», que es justamente la que
 * escondía la cuenta recién abierta.
 */
type OrdenDeCuentas = "recientes" | "atrasadas" | "monto" | "numero";

const CLAVE_ORDEN = "vetline:caja:orden-cuentas";

/** El orden guardado, o «las recientes primero» si no hay ninguno. */
function leerOrdenGuardado(): OrdenDeCuentas {
  try {
    const v = window.localStorage.getItem(CLAVE_ORDEN);
    if (v === "recientes" || v === "atrasadas" || v === "monto" || v === "numero") return v;
  } catch {
    // Sin localStorage se usa el valor por omisión, que es el bueno.
  }
  return "recientes";
}

export function CajaDelDia() {
  const { id: sesionIdParam } = useParams();
  const navegar = useNavigate();
  const toast = useToast();
  const { puede, zonaHoraria } = useAuth();
  // `dialogos` HAY QUE DIBUJARLO, no alcanza con pedir `confirmar`.
  //
  // DEFECTO DEL 2026-12-26: acá se tomaba solo `confirmar`, y el botón
  // «Anular» de las cuentas en cero no hacía NADA —ni confirmación, ni
  // error, ni cambio—: `confirmar()` guarda la promesa y la resuelve el
  // modal, así que sin modal en pantalla el `await` se queda colgado
  // para siempre. No falla, no avisa: se muere en silencio.
  const { confirmar, dialogos } = useDialogos();

  const [cajas, setCajas] = useState<Caja[]>([]);
  /** El cobro cuya devolución se está pidiendo. `null` = ninguno. */
  const [devolviendo, setDevolviendo] = useState<string | null>(null);
  // Las denominaciones vigentes de la clínica y el modo predeterminado
  // de conteo, los dos de la base (prompt 08b, A2).
  const [denominaciones, setDenominaciones] =
    useState<Record<string, number[]>>(SIN_DENOMINACIONES);
  const [porDenominacionPorOmision, setPorDenominacionPorOmision] = useState(false);
  /** El personal, para decir quién recibió un vale. */
  const [personas, setPersonas] = useState<Array<{ id: string; nombre: string }>>([]);
  // EL LOTE DEL DATÁFONO (prompt 08b, A4). Mismo criterio que las
  // denominaciones: si se carga, el declarado de tarjeta sale de su
  // suma. El banco y el tipo son los que imprime el papel.
  const [lote, setLote] = useState<
    Array<{ banco: string; tipoTarjeta: string; cantidad: string; monto: string; numeroLote: string }>
  >([]);
  const [sesionId, setSesionId] = useState(sesionIdParam ?? "");
  const [datos, setDatos] = useState<{
    sesion: Sesion;
    /** La clínica cuenta a ciegas y el conteo todavía no se confirmó. */
    arqueoCiego?: boolean;
    /** Lo contado que quedó sellado al confirmar, si ya se confirmó. */
    conteoSellado?: Array<{ medio: string; moneda: string; declarado: number }> | null;
    esperado: Array<LineaEsperada & { esperadoOculto?: boolean }>;
    cobros: CobroListado[];
    movimientos: MovimientoEfectivo[];
    cuentasAbiertas: CuentaListada[];
    /** Desde cuántos días una cuenta abierta está atrasada (política). */
    diasParaAlerta?: number;
    porMedio: LineaPorMedio[];
    /**
     * EL IVA QUE NO SE LE COBRÓ A LOS CLIENTES este turno, por pagar con
     * tarjeta un servicio de salud al 4 % (Ley 9635 art. 11).
     *
     * NO entra en el esperado del arqueo: el datáfono cobró ya con la
     * devolución restada, así que la plata que hay en la caja es la que
     * dicen los medios. Va aparte porque es un monto que la clínica
     * recupera ante Hacienda y que el contador necesita ver.
     */
    ivaDevuelto?: number;
    comprobantes: {
      facturas: number;
      tiquetes: number;
      /** Ventas cerradas con documento interno: la facturación estaba apagada. */
      internos: number;
      sinComprobante: number;
    };
    // ---------------------------------------------------------------
    // EL DÍA DE LA SESIÓN Y EL DE LA CLÍNICA (cola C, punto 27)
    // ---------------------------------------------------------------
    //
    // La caja no se cierra sola: una sesión abierta ayer sigue siendo la
    // sesión abierta hoy, y los cobros de hoy entran en ella.
    /** Hoy, en la zona de la clínica. */
    diaDeLaClinica?: string;
    /** El día en que esta sesión se abrió. */
    diaEnQueSeAbrio?: string;
    /** La sesión se abrió en un día distinto del de hoy. */
    esDeOtroDia?: boolean;
    /** Lo cobrado HOY en esta sesión, en colones. */
    cobradoHoyCrc?: string;
    cobrosDeHoy?: number;
  } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  /** Por qué no se contó. Opcional: exigirlo haría que la gente vuelva a fingir el conteo. */
  const [motivoSinConteo, setMotivoSinConteo] = useState("");
  // LA LISTA DE CUENTAS ABIERTAS: búsqueda, orden y página (§4 del
  // paquete de la noche del 2026-11-30).
  //
  // SE FILTRA EN EL NAVEGADOR y no en el servidor, a propósito: la
  // consulta ya trae todas las cuentas abiertas de la clínica —son las
  // del día más las que quedaron—, y en una clínica eso son decenas, no
  // miles. Paginar en el servidor habría significado otra consulta por
  // cada clic en una columna para ahorrar un trabajo que no existe. Si
  // alguna clínica llega a cientos, acá hay un comentario que dice dónde
  // cambiarlo.
  const [buscarCuenta, setBuscarCuenta] = useState("");
  /**
   * LA MÁS RECIENTE PRIMERO, por omisión.
   *
   * Reclamo de Miguel del 1 de diciembre: recibió el aviso «Hugo Espinoza
   * ya tiene la cuenta #2712 abierta» y no la encontró, porque la lista
   * salía de la más VIEJA a la más nueva y paginada de diez en diez. La
   * cuenta que a uno le interesa en caja es casi siempre la que se acaba
   * de abrir.
   *
   * El criterio elegido SE RECUERDA en el navegador: quien prefiere ver
   * primero las atrasadas no tiene que volver a elegirlo cada vez que
   * entra a la caja.
   */
  const [ordenCuentas, setOrdenCuentas] = useState<OrdenDeCuentas>(() =>
    leerOrdenGuardado()
  );
  const [paginaCuentas, setPaginaCuentas] = useState(0);
  /**
   * LOS FILTROS DE LA LISTA (§2 del prompt de caja del 1 de diciembre).
   *
   * Combinables y en el navegador, igual que el orden: la consulta ya
   * trae todas las cuentas abiertas de la clínica --decenas, no miles--
   * y filtrar en el servidor sería una consulta por cada clic para
   * ahorrar un trabajo que no existe. El comentario de arriba dice dónde
   * cambiarlo si alguna clínica llega a cientos.
   *
   * LOS CUATRO QUE SE PUDIERON HACER. El prompt pedía siete; «abierta
   * por» y «médico de la atención» no están en los datos --`vta_cuentas`
   * no guarda quién la abrió, y el médico vive en la atención, no en la
   * cuenta--, así que no se inventaron. Quedan anotados en el BACKLOG
   * como pregunta, no como filtros vacíos.
   */
  const [filtroApertura, setFiltroApertura] = useState<"todas" | "hoy" | "ayer" | "semana" | "atrasadas">("todas");
  const [filtroOrigen, setFiltroOrigen] = useState("todos");
  const [filtroCliente, setFiltroCliente] = useState<"todos" | "con" | "sin">("todos");
  const [filtroMonto, setFiltroMonto] = useState<"todos" | "con_cargos" | "vacias">("todos");
  const hayFiltros =
    filtroApertura !== "todas" ||
    filtroOrigen !== "todos" ||
    filtroCliente !== "todos" ||
    filtroMonto !== "todos" ||
    buscarCuenta.trim() !== "";
  const limpiarFiltros = () => {
    setFiltroApertura("todas");
    setFiltroOrigen("todos");
    setFiltroCliente("todos");
    setFiltroMonto("todos");
    setBuscarCuenta("");
    setPaginaCuentas(0);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(CLAVE_ORDEN, ordenCuentas);
    } catch {
      // Sin localStorage --modo privado, cuota llena-- la pantalla sigue
      // funcionando: solo no recuerda la preferencia.
    }
  }, [ordenCuentas]);

  const [abriendo, setAbriendo] = useState(false);
  const [cajaId, setCajaId] = useState("");
  const [fondoCrc, setFondoCrc] = useState("0");
  const [fondoUsd, setFondoUsd] = useState("0");

  // --- ANULAR UNA CUENTA (§5 del prompt de caja del 1 de diciembre) ---
  //
  // Dos pasos a proposito: primero se PREGUNTA que se va a llevar puesto
  // --cuantos cargos, por cuanto, y cuantos vienen de una atencion-- y
  // recien despues se confirma con el motivo escrito. Una confirmacion
  // que no dice que arrastra no es una confirmacion.
  const [anulando, setAnulando] = useState<{
    cuentaId: string;
    resumen: Awaited<ReturnType<typeof ventasApi.resumenParaAnular>>;
  } | null>(null);
  const [motivoAnular, setMotivoAnular] = useState("");
  /** La limpieza masiva de cuentas vacias, con su vista previa. */
  const [limpieza, setLimpieza] = useState<{
    dias: number;
    cuentas: Array<{ id: string; numero: number; dias: number; cliente: string | null }>;
  } | null>(null);
  const [diasLimpieza, setDiasLimpieza] = useState("7");

  /**
   * ANULAR UNA CUENTA EN CERO, ahí mismo.
   *
   * Una confirmación y listo: no hay motivo que escribir ni aprobación
   * que pedir, porque no hay nada que deshacer. Lo que sí queda es
   * quién la anuló y cuándo, que lo escribe el servidor.
   */
  const anularVacia = async (cuentaId: string, numero: number) => {
    const sigo = await confirmar({
      titulo: `Anular la cuenta #${numero}`,
      detalle:
        "La cuenta no tiene ningún cargo, así que no hay nada que cobrar. Queda anulada, con su " +
        "número y con quién la anuló.",
      etiquetaConfirmar: "Anular la cuenta",
    });
    if (!sigo) return;
    try {
      const r = await ventasApi.anularCuentaVacia(cuentaId);
      toast.exito(`Cuenta #${r.numero} anulada.`);
      if (sesionId) await recargar(sesionId);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const prepararAnulacion = async (cuentaId: string) => {
    try {
      const resumen = await ventasApi.resumenParaAnular(cuentaId);
      if (!resumen.sePuede) {
        // SE DICE POR QUE NO, no «no se puede». Una cuenta con cobros no
        // se anula: se hace una nota de credito, que es otro camino con
        // sus reglas y su comprobante.
        toast.aviso(resumen.motivoNo ?? "Esa cuenta no se puede anular.");
        return;
      }
      setMotivoAnular("");
      setAnulando({ cuentaId, resumen });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const confirmarAnulacion = async () => {
    if (!anulando) return;
    try {
      const r = await ventasApi.anularCuenta(anulando.cuentaId, motivoAnular);
      // LO QUE PASO CON LOS CARGOS SE DICE. Si se mudaron a una cuenta
      // nueva, el cajero tiene que saber su numero: ahi esta el trabajo
      // que todavia hay que cobrar.
      toast.exito(
        r.numeroDestino !== null
          ? `Cuenta #${r.numero} anulada. ${plural(r.mudados, "cargo de atencion pasó", "cargos de atención pasaron")} a la cuenta #${r.numeroDestino}, pendiente de cobro.`
          : `Cuenta #${r.numero} anulada.`
      );
      setAnulando(null);
      if (sesionId) await recargar(sesionId);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const verLimpieza = async () => {
    try {
      const dias = Math.max(1, Number(diasLimpieza) || 7);
      setLimpieza(await ventasApi.cuentasVaciasViejas(dias));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const confirmarLimpieza = async () => {
    if (!limpieza) return;
    try {
      const r = await ventasApi.anularCuentasVaciasViejas(limpieza.dias, "");
      toast.exito(
        r.anuladas.length === 0
          ? "No había ninguna cuenta vacía para anular."
          : `${plural(r.anuladas.length, "cuenta vacía anulada", "cuentas vacías anuladas")}.`
      );
      setLimpieza(null);
      if (sesionId) await recargar(sesionId);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const [cerrando, setCerrando] = useState(false);
  /**
   * La comparación que devuelve el conteo confirmado.
   *
   * Vive acá y no en `datos` porque es de ESTE momento: el esperado que
   * la pantalla puede mostrar es el que el servidor acaba de devolver,
   * no uno que estuviera cargado antes.
   */
  const [comparacion, setComparacion] = useState<{
    lineas: Array<{ medio: string; moneda: string; esperado: number; declarado: number; diferencia: number }>;
    diferenciaTotalCrc: number;
    umbral: number;
    pasaElUmbral: boolean;
    pideMotivo: boolean;
  } | null>(null);
  const [declarado, setDeclarado] = useState<Record<string, string>>({});
  const [justificacion, setJustificacion] = useState<Record<string, string>>({});
  // EL CONTEO POR DENOMINACIÓN, opcional. Clave `moneda|valor` →
  // cantidad escrita. Cuando una moneda tiene al menos una cantidad
  // escrita, su efectivo declarado SALE de la suma y el campo manual
  // pasa a solo lectura: contar los billetes y además escribir el total
  // serían dos fuentes del mismo número.
  const [conteo, setConteo] = useState<Record<string, string>>({});

  const [movimiento, setMovimiento] = useState(false);
  const [mov, setMov] = useState({
    tipo: "retiro_caja_fuerte",
    // QUIÉN RECIBE (prompt 08b, A2). `persona_id` es quien lo registra;
    // en el caso que motiva el vale —el adelanto a un empleado, el pago
    // de la mensajería— la plata se la lleva otra persona, y es el dato
    // por el que se firma el vale.
    recibidoPor: "",
    recibidoPorNombre: "",
    moneda: "CRC",
    monto: "",
    categoriaGasto: "",
    motivo: "",
  });

  const recargar = async (id: string) => {
    const d = await ventasApi.sesion(id);
    setDatos(d);
    setDeclarado({});
    setJustificacion({});
  };

  useEffect(() => {
    ventasApi
      .cajas()
      .then((r) => {
        setCajas(r.cajas);
        if (!sesionId) {
          const abierta = r.cajas.find((c) => c.sesion_abierta);
          if (abierta?.sesion_abierta) {
            setSesionId(abierta.sesion_abierta);
            navegar(`/ventas/caja/${abierta.sesion_abierta}`, { replace: true });
          } else if (r.cajas[0]) {
            setCajaId(r.cajas[0].id);
          }
        }
      })
      .catch(() => setCajas([]))
      .finally(() => setCargando(false));

    // El catálogo de la clínica y el modo de conteo predeterminado. Si
    // falla, el cierre sigue contando por total: es lo que siempre pudo
    // hacer, y es mejor que dibujar una planilla con una lista inventada.
    ventasApi
      .denominaciones()
      .then((r) => {
        const porMoneda: Record<string, number[]> = {};
        for (const d of r.denominaciones) {
          porMoneda[d.moneda] = [...(porMoneda[d.moneda] ?? []), Number(d.valor)];
        }
        for (const moneda of Object.keys(porMoneda)) {
          porMoneda[moneda].sort((a, b) => b - a);
        }
        setDenominaciones(porMoneda);
      })
      .catch(() => setDenominaciones(SIN_DENOMINACIONES));
    ventasApi
      .parametros()
      .then((p) => setPorDenominacionPorOmision(p.parametros.arqueo_por_denominacion === true))
      .catch(() => setPorDenominacionPorOmision(false));
    ventasApi
      .personalDeLaClinica()
      .then((r) => setPersonas(r.personas))
      // Sin la lista, el vale se escribe con el nombre a mano: el campo
      // libre existe justamente porque quien recibe puede no ser del
      // personal.
      .catch(() => setPersonas([]));
  }, []);

  useEffect(() => {
    if (!sesionId) return;
    setCargando(true);
    recargar(sesionId)
      .catch((err) => toast.error(err.message))
      .finally(() => setCargando(false));
  }, [sesionId]);

  const abrir = async () => {
    setOcupado(true);
    try {
      const r = await ventasApi.abrirSesion({
        cajaId,
        fondoCrc: Number(fondoCrc.replace(",", ".")) || 0,
        fondoUsd: Number(fondoUsd.replace(",", ".")) || 0,
      });
      toast.exito("Caja abierta.");
      setAbriendo(false);
      setSesionId(r.id);
      navegar(`/ventas/caja/${r.id}`, { replace: true });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const clave = (l: LineaEsperada) => `${l.medio}|${l.moneda}`;

  /** Las denominaciones escritas, listas para el backend. */
  const denominacionesEscritas = () =>
    Object.entries(conteo)
      .map(([k, texto]) => {
        const [moneda, valor] = k.split("|");
        return { moneda, valor: Number(valor), cantidad: Number(texto.replace(/\D/g, "")) || 0 };
      })
      .filter((d) => d.cantidad > 0);

  /** Lo contado por denominación en una moneda, o null si no se contó. */
  const contadoEn = (moneda: string): number | null => {
    const propias = denominacionesEscritas().filter((d) => d.moneda === moneda);
    if (propias.length === 0) return null;
    return propias.reduce((a, d) => a + d.valor * d.cantidad, 0);
  };

  // --- EL ARQUEO CIEGO (punto 24, §1) ------------------------------
  //
  // Cuando la clínica cuenta a ciegas, el servidor NO manda el esperado:
  // la pantalla no lo tiene y por eso no lo puede mostrar ni por error.
  // Al confirmar el conteo llega la comparación y recién entonces se
  // piden los motivos.
  const ciego = datos?.arqueoCiego === true;
  /**
   * El esperado no está en la pantalla porque no está en la respuesta.
   *
   * `comparacion` es lo que devolvió la confirmación de ESTE momento;
   * mientras no exista y el servidor siga escondiéndolo, no hay número
   * que mostrar ni diferencia que calcular.
   */
  const escondido = ciego && comparacion === null;
  /**
   * Lo que se contó y quedó sellado al confirmar.
   *
   * Se muestra y NO se puede cambiar: el cierre rechaza un declarado
   * distinto del sellado, así que un campo editable acá solo serviría
   * para que la persona se equivoque y el cierre la rechace.
   */
  const sellado = datos?.conteoSellado ?? null;
  const selladoDe = (l: { medio: string; moneda: string }) =>
    sellado?.find((x) => x.medio === l.medio && x.moneda === l.moneda) ?? null;
  const reabrir = async () => {
    setOcupado(true);
    try {
      await ventasApi.reabrirArqueo(sesionId);
      setComparacion(null);
      toast.exito("Conteo reabierto: se puede contar otra vez.");
      await recargar(sesionId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo reabrir el conteo.");
    } finally {
      setOcupado(false);
    }
  };
  const confirmarElConteo = async () => {
    if (!datos) return;
    setOcupado(true);
    try {
      const r = await ventasApi.confirmarArqueo(sesionId, {
        lineas: datos.esperado.map((l) => ({
          medio: l.medio,
          moneda: l.moneda,
          declarado: Number((declarado[clave(l)] ?? "").replace(",", ".")) || 0,
        })),
        denominaciones: denominacionesEscritas(),
        loteDatafono: lote
          .filter((l) => l.banco.trim() && Number(l.monto.replace(",", ".")) > 0)
          .map((l) => ({
            banco: l.banco.trim(),
            tipoTarjeta: l.tipoTarjeta,
            cantidad: Number(l.cantidad) || 0,
            monto: Number(l.monto.replace(",", ".")),
            numeroLote: l.numeroLote.trim() || undefined,
          })),
      });
      setComparacion(r);
      toast.exito(
        r.pideMotivo
          ? "Conteo confirmado. Ahora escriba el motivo de cada diferencia."
          : "Conteo confirmado: cuadra."
      );
      // Se refresca la sesión —ahora sí trae el esperado— SIN limpiar lo
      // que se escribió: lo declarado ya está sellado y el cierre lo va
      // a comparar contra lo que escribió esta pantalla.
      setDatos(await ventasApi.sesion(sesionId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo confirmar el conteo.");
    } finally {
      setOcupado(false);
    }
  };

  /**
   * CERRAR SIN HABER CONTADO (cola C, punto 27).
   *
   * No es un atajo: es lo que la gente ya hacía escribiendo el esperado
   * en cada campo, pero dicho en voz alta. El arqueo queda marcado como
   * «sin conteo» y el reporte puede distinguir una caja que cuadró de
   * una que nadie abrió.
   */
  const cerrarSinContar = async () => {
    if (!datos) return;
    setOcupado(true);
    try {
      const r = await ventasApi.cerrarSesion(sesionId, {
        sinConteo: true,
        sinConteoMotivo: motivoSinConteo.trim() || undefined,
        // SIN LÍNEAS: el servidor toma el esperado. Mandar números acá
        // sería volver a fingir un conteo, que es lo que esto evita.
        lineas: [],
      });
      if (r.cerrada) {
        toast.exito("Caja cerrada SIN conteo. Queda anotado así en el arqueo.");
        setCerrando(false);
      } else {
        // SIN CONTEO NO HAY DIFERENCIA, así que el servidor no puede
        // pedir aprobación por este camino. Si igual la pide, se dice:
        // es un caso que no debería ocurrir y callarlo dejaría la caja
        // abierta sin que nadie sepa por qué.
        toast.aviso(
          `La caja NO se cerró: el servidor devolvió una diferencia de ${formatearMonto(r.diferenciaTotalCrc)}.`
        );
      }
      await recargar(sesionId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar la caja.");
    } finally {
      setOcupado(false);
    }
  };

  const cerrar = async () => {
    if (!datos) return;
    setOcupado(true);
    try {
      const r = await ventasApi.cerrarSesion(sesionId, {
        // CON CONTEO CONFIRMADO SE MANDA LO SELLADO, no lo que haya en
        // los campos: el servidor rechaza un declarado distinto del que
        // se confirmó, y mandar otro número sería pedirle que rechace.
        lineas: datos.esperado.map((l) => {
          const sellada =
            comparacion?.lineas.find((c) => c.medio === l.medio && c.moneda === l.moneda) ??
            selladoDe(l);
          return {
            medio: l.medio,
            moneda: l.moneda,
            declarado:
              sellada?.declarado ??
              (Number((declarado[clave(l)] ?? "").replace(",", ".")) || 0),
            justificacion: justificacion[clave(l)]?.trim() || undefined,
          };
        }),
        denominaciones: denominacionesEscritas(),
        // Las líneas con banco y monto: una fila a medio escribir no se
        // manda, para no guardar un lote de ₡0 que después nadie
        // entiende.
        loteDatafono: lote
          .filter((l) => l.banco.trim() && Number(l.monto.replace(",", ".")) > 0)
          .map((l) => ({
            banco: l.banco.trim(),
            tipoTarjeta: l.tipoTarjeta,
            cantidad: Number(l.cantidad) || 0,
            monto: Number(l.monto.replace(",", ".")),
            numeroLote: l.numeroLote.trim() || undefined,
          })),
      });
      if (!r.cerrada) {
        toast.aviso(
          `La diferencia es de ${formatearMonto(r.diferenciaTotalCrc)} y el umbral es ${formatearMonto(r.umbral)}: ` +
            `la caja NO se cerró. Quedó una solicitud para que la apruebe un administrador.`
        );
      } else {
        toast.exito("Caja cerrada. El arqueo queda inmutable.");
        setCerrando(false);
      }
      await recargar(sesionId);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const registrarMovimiento = async () => {
    setOcupado(true);
    try {
      await ventasApi.movimientoEfectivo(sesionId, {
        tipo: mov.tipo,
        moneda: mov.moneda,
        monto: Number(mov.monto.replace(",", ".")),
        categoriaGasto: mov.categoriaGasto.trim() || undefined,
        motivo: mov.motivo,
              recibidoPor: mov.recibidoPor || undefined,
        recibidoPorNombre: mov.recibidoPorNombre.trim() || undefined,
      });
      toast.exito("Movimiento registrado. El arqueo ya lo considera.");
      setMovimiento(false);
      setMov({ ...mov, monto: "", motivo: "", categoriaGasto: "" });
      await recargar(sesionId);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  // El total cobrado en colones sale de sumar los medios ya convertidos
  // (`monto_crc`), no de `total` de cada cobro: un cobro en dolares
  // guarda su total en la moneda del comprobante.
  const totalCobradoCrc = (datos?.porMedio ?? []).reduce((a, l) => a + Number(l.monto_crc), 0);

  // ------------------------------------------------------------------
  // LA LISTA DE CUENTAS: filtrada, ordenada y paginada (§4 noche).
  //
  // `useMemo` no por rendimiento sino para que el orden no se recalcule
  // en cada tecla del buscador y la página no se mueva sola.
  // ------------------------------------------------------------------
  const POR_PAGINA = 10;
  const diasParaAlerta = datos?.diasParaAlerta ?? 3;
  /**
   * SI LA CUENTA TIENE CLIENTE. El único criterio, para el filtro y para
   * la columna: ver el comentario de abajo y la migración 300.
   *
   * `cliente_nombre` NO cuenta: es el texto que vino del otro sistema
   * cuando no hubo a quién enlazar, no un cliente de la clínica.
   */
  const tieneCliente = (c: CuentaListada) =>
    c.propietario_id !== null && c.propietario_id !== undefined;

  const cuentasFiltradas = useMemo(() => {
    const todas = datos?.cuentasAbiertas ?? [];
    const texto = buscarCuenta.trim().toLowerCase();
    const dias = (c: CuentaListada) => Math.floor(c.antiguedad_segundos / 86400);
    const filtradas = todas.filter((c) => {
      // EL BUSCADOR, primero: es el que más se usa.
      if (
        texto !== "" &&
        !(c.cliente_nombre ?? "").toLowerCase().includes(texto) &&
        !(c.primer_paciente ?? "").toLowerCase().includes(texto) &&
        !String(c.numero).includes(texto)
      ) {
        return false;
      }
      // La apertura se mide en días cumplidos, no en fechas: «hoy» es
      // menos de un día abierta, que es lo mismo mientras la caja no
      // cruce la medianoche --y si la cruza, «hoy» con el día de la
      // clínica mentiría igual sobre una cuenta de las 23:50--.
      if (filtroApertura === "hoy" && dias(c) >= 1) return false;
      if (filtroApertura === "ayer" && dias(c) !== 1) return false;
      if (filtroApertura === "semana" && dias(c) > 7) return false;
      if (filtroApertura === "atrasadas" && dias(c) < diasParaAlerta) return false;
      if (filtroOrigen !== "todos" && (c.origen_cargos ?? "sin_cargos") !== filtroOrigen) {
        return false;
      }
      // EL FILTRO Y LA LISTA LEEN EL MISMO CAMPO (migración 300).
      //
      // El filtro preguntaba por `propietario_id` y la lista MOSTRABA
      // `cliente_nombre`. Medido en producción: 24 336 cuentas tienen
      // nombre y NO tienen `propietario_id`, así que «Con cliente»
      // escondía cuentas que mostraban nombre y la lista dibujaba
      // «Cliente sin registrar» en cuentas con dueño. El filtro estaba
      // bien escrito; lo que estaba mal era tener dos fuentes para un
      // hecho.
      //
      // `tieneCliente` es ahora el único criterio, y la columna de la
      // tabla usa esta misma función.
      if (filtroCliente === "con" && !tieneCliente(c)) return false;
      if (filtroCliente === "sin" && tieneCliente(c)) return false;
      if (filtroMonto === "con_cargos" && c.cargos === 0) return false;
      if (filtroMonto === "vacias" && c.cargos > 0) return false;
      return true;
    });
    // Los cuatro criterios en un solo lugar. `antiguedad_segundos` crece
    // hacia el pasado, así que «la más reciente» es el que MENOS tiene:
    // es la inversión que hacía que la lista saliera al revés de lo útil.
    const ordenadas = [...filtradas].sort((a, b) => {
      switch (ordenCuentas) {
        case "recientes":
          return a.antiguedad_segundos - b.antiguedad_segundos;
        case "atrasadas":
          return b.antiguedad_segundos - a.antiguedad_segundos;
        case "monto":
          return Number(b.total) - Number(a.total);
        case "numero":
          return b.numero - a.numero;
      }
    });
    return ordenadas;
  }, [
    datos?.cuentasAbiertas,
    buscarCuenta,
    ordenCuentas,
    filtroApertura,
    filtroOrigen,
    filtroCliente,
    filtroMonto,
    diasParaAlerta,
  ]);
  const paginasDeCuentas = Math.max(1, Math.ceil(cuentasFiltradas.length / POR_PAGINA));
  const cuentasEnPagina = cuentasFiltradas.slice(
    paginaCuentas * POR_PAGINA,
    paginaCuentas * POR_PAGINA + POR_PAGINA
  );
  // LAS CUENTAS VACÍAS NO SON UNA VENTA SIN COBRAR.
  //
  // El aviso «lleva más de N días sin cobrarse» contaba también las
  // cuentas en cero, que no tienen nada que cobrar: alguien las abrió y
  // no las usó. El aviso decía doce y de esas ocho eran aire, así que se
  // dejaba de mirar. Es el mismo criterio que ya usa
  // `cuentasAbiertasAtrasadas` en el servidor para el resumen de la
  // mañana —exige al menos un cargo vigente—, y acá faltaba.
  const cuentasAtrasadas = (datos?.cuentasAbiertas ?? []).filter(
    (c) => c.cargos > 0 && Math.floor(c.antiguedad_segundos / 86400) >= diasParaAlerta
  ).length;

  if (cargando) return <LoadingState forma="tarjetas" cantidad={3} />;

  // ------------------------------------------------ Sin sesión abierta
  if (!sesionId || !datos) {
    return (
      <div>
        <PageHeader titulo="Caja" icono="caja" modulo="caja" />
        <Card>
          <CardTitle>No hay ninguna caja abierta</CardTitle>
          <CardDescription>
            Para cobrar hace falta una sesión abierta, con su fondo inicial. El fondo entra al
            arqueo del cierre.
          </CardDescription>
          <Button className="mt-4" onClick={() => setAbriendo(true)} disabled={cajas.length === 0}>
            Abrir caja
          </Button>
          {cajas.length === 0 && (
            <p className="mt-2 text-sm text-text-muted">
              Todavía no hay ninguna caja configurada. La crea un administrador.
            </p>
          )}
        </Card>

        <Modal
          open={abriendo}
          onClose={() => setAbriendo(false)}
          title="Abrir caja"
          description="El fondo inicial en cada moneda. Es el punto de partida del arqueo."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAbriendo(false)}>
                Cancelar
              </Button>
              <Button disabled={ocupado || !cajaId} onClick={abrir}>
                Abrir
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Select
              label="Caja"
              value={cajaId}
              onChange={(e) => setCajaId(e.target.value)}
              options={cajas.map((c) => ({ value: c.id, label: `${c.nombre} — ${c.bodega}` }))}
            />
            <Input
              label="Fondo en colones"
              value={fondoCrc}
              onChange={(e) => setFondoCrc(e.target.value)}
            />
            <Input
              label="Fondo en dólares"
              value={fondoUsd}
              onChange={(e) => setFondoUsd(e.target.value)}
            />
          </div>
        </Modal>
      </div>
    );
  }

  const abiertaAun = datos.sesion.estado === "abierta";

  const columnasCobros: TableColumn<CobroListado>[] = [
    {
      key: "hora",
      header: "Hora",
      render: (c) => new Date(c.creado_en).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" }),
    },
    {
      key: "cuenta",
      header: "Cuenta",
      render: (c) => (
        <>
          <span className="font-medium">#{c.cuenta_numero ?? "—"}</span>
          {c.cliente_nombre && <span className="block text-xs text-text-muted">{c.cliente_nombre}</span>}
        </>
      ),
    },
    { key: "cajero", header: "Cobró", render: (c) => c.cajero ?? "—" },
    {
      key: "comprobante",
      header: "Comprobante",
      render: (c) => <span className="text-sm">{c.consecutivo ?? "—"}</span>,
    },
    {
      key: "total",
      header: "Total",
      className: "text-right",
      render: (c) => (
        <span className={c.estado === "anulado" ? "line-through text-text-muted" : "font-medium"}>
          {formatearMonto(c.total)}
        </span>
      ),
    },
    {
      key: "acciones",
      header: "",
      render: (c) => (
        <span className="flex items-center justify-end gap-3">
          <Link to={`/ventas/tiquete/${c.id}`} className="text-sm text-accent hover:underline">
            Tiquete
          </Link>
          {/* PEDIR UNA DEVOLUCIÓN (pantallas de caja, 3/3). El
              administrador podía APROBARLAS desde el 16/12 y nadie podía
              PEDIRLAS: una bandeja de aprobaciones a la que no llega nada
              está vacía por construcción.

              No se ofrece sobre un cobro anulado: no hay nada que
              devolver de una venta que ya no existe. */}
          {c.estado !== "anulado" && (
            <button
              type="button"
              className="text-sm text-accent hover:underline"
              onClick={() => setDevolviendo(c.id)}
            >
              Devolución
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div>
      <DevolucionModal
        cobroId={devolviendo}
        abierto={devolviendo !== null}
        alCerrar={() => setDevolviendo(null)}
        alPedir={() => {
          // SE RECARGA LA SESIÓN: con la devolución aprobada en un paso
          // --quien la pide es administrador--, el cargo queda anulado y
          // el total del día cambia. Sin esto, la pantalla seguiría
          // mostrando el monto viejo.
          if (sesionId) void recargar(sesionId);
        }}
      />

      <PageHeader
        titulo={datos.sesion.caja}
        icono="caja"
        modulo="caja"
        subtitulo={`Abierta por ${datos.sesion.abierta_por_nombre ?? "—"} el ${new Date(
          datos.sesion.abierta_en
        ).toLocaleString("es-CR")} · fondo ${formatearMonto(
          datos.sesion.fondo_crc
        )} y ${formatearMonto(datos.sesion.fondo_usd, "USD")}`}
        contexto={
          /* El estado NO va con el `Badge` del sistema: sus variantes
             estan calculadas para fondo claro, y sobre la franja de
             color un «success» verde oscuro sobre verde claro no se
             lee. Sobre la franja, el unico par garantizado es el
             primario con el texto que va encima. */
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sobre-primary/20 px-2.5 py-0.5 text-xs font-semibold text-sobre-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-sobre-primary" aria-hidden="true" />
            {abiertaAun ? "Caja abierta" : "Caja cerrada"}
          </span>
        }
        secundarias={
          <>
            {abiertaAun && (
              <>
                <Button variant="secondary" onClick={() => setMovimiento(true)}>
                  Movimiento de efectivo
                </Button>
                <Button variant="secondary" onClick={() => setCerrando(true)}>
                  Cerrar con arqueo
                </Button>
              </>
            )}
            {/* EL COMPROBANTE DEL CIERRE (prompt 08b, A2). Se puede bajar
                con la caja abierta —sale marcado «SIN CERRAR»— porque el
                cajero lo usa para contar antes de cerrar. */}
            {sesionId && (
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    // `apiFetchFile` devuelve el blob Y el nombre que
                    // mandó el servidor: se usa el del servidor, que es
                    // el que ya sabe cómo se llama el documento.
                    const r = await ventasApi.comprobanteDeCierre(sesionId);
                    guardarComoArchivo(
                      r.blob,
                      r.filename ?? `cierre-de-caja-${sesionId.slice(0, 8)}.pdf`
                    );
                  } catch (err) {
                    toast.mostrar(
                      "error",
                      err instanceof Error ? err.message : "No pudimos generar el comprobante."
                    );
                  }
                }}
              >
                Comprobante del cierre
              </Button>
            )}
          </>
        }
        accion={
          abiertaAun ? (
            <Button onClick={() => navegar(`/ventas/cobro?sesion=${sesionId}`)}>
              <Icono nombre="agregar" className="mr-1 h-4 w-4" />
              Cobrar
            </Button>
          ) : null
        }
        indicadores={
          /* UNA TARJETA POR MEDIO DE PAGO (prompt 01c, seccion 5), con
             monto, cantidad de cobros y, en dolares, su equivalente en
             colones al tipo con el que se cobro. La primera tarjeta es
             el total del dia: sin ella hay que sumar de memoria. */
          <TiraIndicadores>
            {/* DOS TARJETAS, PORQUE SON DOS NÚMEROS (cola C, punto 27).
                Lo que había era UNA rotulada «Cobrado hoy» que mostraba
                el total de LA SESIÓN. Mientras la sesión se abre y se
                cierra el mismo día coinciden; una sesión que quedó
                abierta de ayer sumaba los dos días bajo una etiqueta que
                decía uno, y es el número con el que alguien decide
                cuánto efectivo tiene que haber en la gaveta. */}
            <KpiCard
              titulo="Cobrado en esta sesión"
              valor={formatearMonto(totalCobradoCrc)}
              icono="caja"
              modulo="caja"
              variacionPorcentaje={null}
              /* QUÉ SE CUENTA EN EL DETALLE. Decía «2 cobros · 0 facturas ·
                 0 tiquetes» en una clínica con la facturación apagada, donde
                 TODA venta sale con documento interno: los tres números
                 juntos daban a entender que no se documentó nada.

                 Los que valen cero no se escriben: «0 facturas» en una
                 clínica que no factura es ruido en la tarjeta que se mira
                 todo el día. Si no salió ninguno de los tres, queda solo la
                 cuenta de cobros. */
              detalle={[
                plural(
                  datos.cobros.filter((c) => c.estado === "aplicado").length,
                  "cobro",
                  "cobros"
                ),
                ...(datos.comprobantes?.facturas
                  ? [plural(datos.comprobantes.facturas, "factura", "facturas")]
                  : []),
                ...(datos.comprobantes?.tiquetes
                  ? [plural(datos.comprobantes.tiquetes, "tiquete", "tiquetes")]
                  : []),
                ...(datos.comprobantes?.internos
                  ? [
                      `${datos.comprobantes.internos} ${
                        datos.comprobantes.internos === 1
                          ? "documento interno"
                          : "documentos internos"
                      }`,
                    ]
                  : []),
                ...(datos.ivaDevuelto
                  ? [`IVA devuelto ${formatearMonto(String(datos.ivaDevuelto))}`]
                  : []),
              ].join(" · ")}
            />
            {/* La del día solo cuando NO coincide con la sesión: dos
                tarjetas con el mismo número son ruido. */}
            {datos.esDeOtroDia && (
              <KpiCard
                titulo="Cobrado hoy"
                valor={formatearMonto(datos.cobradoHoyCrc ?? "0")}
                icono="hora"
                modulo="caja"
                variacionPorcentaje={null}
                detalle={`${plural(datos.cobrosDeHoy ?? 0, "cobro", "cobros")} de hoy · la sesión es del ${datos.diaEnQueSeAbrio}`}
                valorEstado="aviso"
              />
            )}
            {(datos.porMedio ?? []).map((l) => (
              <KpiCard
                key={`${l.medio}-${l.moneda}`}
                titulo={`${ETIQUETA_MEDIO[l.medio] ?? l.medio}${l.moneda !== "CRC" ? ` (${l.moneda})` : ""}`}
                valor={formatearMonto(l.monto, l.moneda)}
                icono={l.medio === "efectivo" ? "caja" : l.medio === "tarjeta" ? "plan" : "panel"}
                modulo="caja"
                variacionPorcentaje={null}
                detalle={
                  l.moneda === "CRC"
                    ? plural(l.cobros, "cobro", "cobros")
                    : `${plural(l.cobros, "cobro", "cobros")} · ${formatearMonto(l.monto_crc)}`
                }
              />
            ))}
            {(datos.porMedio ?? []).length === 0 && (
              <KpiCard
                titulo="Sin cobros todavía"
                valor="—"
                icono="caja"
                modulo="caja"
                variacionPorcentaje={null}
                detalle="Las tarjetas por medio de pago aparecen con el primer cobro."
              />
            )}
          </TiraIndicadores>
        }
      />

      {/* ----------------------------------------------------------------
          LA SESIÓN ES DE OTRO DÍA (cola C, punto 27)
          ----------------------------------------------------------------
          AVISA Y NO BLOQUEA. Una sesión que cruza la medianoche es
          normal —una urgencia a las once de la noche— y también es lo que
          pasa cuando alguien se olvidó de cerrar. Las dos se resuelven
          cerrando la caja, nunca impidiendo cobrar: una caja que no deja
          cobrar manda al cliente a la puerta. */}
      {datos.esDeOtroDia && datos.sesion.estado === "abierta" && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text-primary">
          <p className="font-semibold">
            Esta caja se abrió el {datos.diaEnQueSeAbrio} y hoy es {datos.diaDeLaClinica}.
          </p>
          <p className="mt-1 text-text-muted">
            Se puede seguir cobrando: lo que entra hoy queda en esta sesión. Pero el arqueo va a
            comparar el efectivo de los dos días juntos, así que conviene cerrarla y abrir la del
            día. «Cobrado hoy» está en su propia tarjeta, arriba.
          </p>
        </div>
      )}

      {/* ARRIBA, DOS COLUMNAS AL 50 % (§4 del paquete de la noche del
          2026-11-30). Eran tres, y la del medio —«Cuentas abiertas»— se
          alargaba tanto como cuentas hubiera: con doce cuentas, las dos
          columnas de al lado quedaban con un metro de blanco al costado.
          Una lista que crece no va en una columna. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>
            Lo que debería haber{" "}
            <QueSignifica clave="caja.arqueo" que="el arqueo de la caja" />
          </CardTitle>
          <CardDescription>
            {escondido
              ? "Esta clínica cuenta a ciegas: el esperado no se muestra hasta que se confirme el conteo del cierre."
              : "Calculado por el sistema. Se compara con lo contado al cerrar."}
          </CardDescription>
          {/* CON ARQUEO CIEGO, ESTA TARJETA NO TIENE NADA QUE MOSTRAR, y
              no porque se esconda: el servidor no manda el esperado
              mientras el conteo no se confirme (`esperado: null`).
              Esconderlo solo en el cierre y dejarlo acá todo el día
              habría dejado el control abierto por la puerta de al lado:
              basta mirar esta tarjeta antes de contar. */}
          {escondido ? (
            <ul className="mt-3 space-y-1 text-sm">
              {datos.esperado.map((l) => (
                <li key={clave(l)} className="flex justify-between border-b border-black/5 pb-1">
                  <span className="text-text-muted">
                    {ETIQUETA_MEDIO[l.medio] ?? l.medio} {l.moneda !== "CRC" && l.moneda}
                  </span>
                  <span className="text-text-muted">se cuenta a ciegas</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {datos.esperado.map((l) => (
                <li key={clave(l)} className="flex justify-between border-b border-black/5 pb-1">
                  <span className="text-text-muted">
                    {ETIQUETA_MEDIO[l.medio] ?? l.medio} {l.moneda !== "CRC" && l.moneda}
                  </span>
                  <span className="font-medium">
                    {l.esperado === null ? "—" : formatearMonto(l.esperado, l.moneda)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>Movimientos de efectivo</CardTitle>
          <CardDescription>Lo que entra y sale sin ser una venta.</CardDescription>
          <ul className="mt-3 space-y-1 text-sm">
            {datos.movimientos.map((m) => (
              <li key={m.id} className="border-b border-black/5 pb-1">
                <div className="flex justify-between">
                  <span>
                    {m.tipo === "ingreso_cambio" ? "+" : "−"}
                    {formatearMonto(m.monto, m.moneda)}
                  </span>
                  <span className="text-xs text-text-muted">{m.persona ?? "—"}</span>
                </div>
                <span className="block text-xs text-text-muted">{m.motivo}</span>
              </li>
            ))}
            {datos.movimientos.length === 0 && (
              <li className="text-text-muted">Ninguno todavía.</li>
            )}
          </ul>
        </Card>
      </div>

      {/* ABAJO, A TODO EL ANCHO: la lista de cuentas abiertas, en tabla.
          Cada fila con su botón de cobrar, que es lo que se hace con una
          cuenta abierta. */}
      {/* LAS DOS LISTAS SE DISTINGUEN A SIMPLE VISTA (§8 del prompt).
          Una es «lo que falta cobrar» y la otra «lo que ya se cobró», y
          hasta ahora eran dos tarjetas blancas iguales, una encima de la
          otra. El color sale de los tokens de estado --los mismos cuatro
          de `coloresDeCuadrante`-- y EL ESTADO SE REPITE EN PALABRAS: el
          color solo deja afuera a quien no distingue ámbar de verde. */}
      <Card className="mt-4 border-l-4 border-l-warning bg-warning/[0.04]">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>
              <span className="mr-1.5 inline-block align-middle text-warning">
                <Icono nombre="hora" tamano={16} />
              </span>
              {/* «CUENTAS ABIERTAS», NO «CUENTAS POR COBRAR».
                  Reportado por Miguel el 15/12, y no es solo la etiqueta:
                  «Cuentas por cobrar» es OTRA COSA --lo que los clientes
                  deben a crédito, que vive en Finanzas → Cuentas por
                  cobrar--. Que la caja use el mismo nombre para sus
                  cuentas abiertas del día obliga a saber en cuál de las
                  dos pantallas está uno para entender el número. Es el
                  mismo defecto de nombre que ya costó tres correcciones:
                  la etiqueta decía algo que el contenido no era. */}
              Cuentas abiertas ({cuentasFiltradas.length})
            </CardTitle>
            <CardDescription>
              Una cuenta puede quedar abierta varios días acumulando cargos.
              {cuentasAtrasadas > 0 && (
                <>
                  {" "}
                  <strong className="text-warning">
                    {cuentasAtrasadas} lleva(n) más de {diasParaAlerta} día(s) sin cobrarse.
                  </strong>
                </>
              )}
            </CardDescription>
          </div>
          <div className="w-full max-w-xs">
            <Input
              label="Buscar"
              name="buscarCuenta"
              value={buscarCuenta}
              onChange={(e) => {
                setBuscarCuenta(e.target.value);
                setPaginaCuentas(0);
              }}
              placeholder="Número, cliente o paciente"
            />
          </div>
        </div>

        {/* LOS FILTROS, VISIBLES ARRIBA DE LA LISTA (§2). No en un panel
            plegado: un filtro que hay que ir a buscar es un filtro que
            nadie usa, y la pantalla que motivó esto es la de alguien
            buscando una cuenta que no encontraba. */}
        <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-black/5 pt-3">
          <Select
            label="Apertura"
            value={filtroApertura}
            onChange={(e) => {
              setFiltroApertura(e.target.value as typeof filtroApertura);
              setPaginaCuentas(0);
            }}
            className="w-40"
            options={[
              { value: "todas", label: "Todas" },
              { value: "hoy", label: "Hoy" },
              { value: "ayer", label: "Ayer" },
              { value: "semana", label: "Últimos 7 días" },
              { value: "atrasadas", label: `Más de ${diasParaAlerta} día(s)` },
            ]}
          />
          <Select
            label="Origen"
            value={filtroOrigen}
            onChange={(e) => {
              setFiltroOrigen(e.target.value);
              setPaginaCuentas(0);
            }}
            className="w-44"
            options={[
              { value: "todos", label: "Todos" },
              { value: "atencion", label: "Atención" },
              { value: "mostrador", label: "Mostrador" },
              { value: "encargo", label: "Encargo" },
              { value: "presupuesto", label: "Presupuesto" },
              { value: "manual", label: "Cargado a mano" },
              // «Mixta» es un valor real, no un cajón de sastre: una
              // cuenta puede tener cargos de una atención y del mostrador.
              { value: "mixta", label: "De varios orígenes" },
              { value: "sin_cargos", label: "Sin cargos todavía" },
            ]}
          />
          <Select
            label="Cliente"
            value={filtroCliente}
            onChange={(e) => {
              setFiltroCliente(e.target.value as typeof filtroCliente);
              setPaginaCuentas(0);
            }}
            className="w-44"
            options={[
              { value: "todos", label: "Todos" },
              { value: "con", label: "Con cliente" },
              { value: "sin", label: "Sin cliente (contado)" },
            ]}
          />
          <Select
            label="Monto"
            value={filtroMonto}
            onChange={(e) => {
              setFiltroMonto(e.target.value as typeof filtroMonto);
              setPaginaCuentas(0);
            }}
            className="w-40"
            options={[
              { value: "todos", label: "Todos" },
              { value: "con_cargos", label: "Con cargos" },
              { value: "vacias", label: "Vacías" },
            ]}
          />
          {/* CUÁNTAS CUMPLEN, siempre a la vista: sin eso, un filtro que
              deja la lista en cero se confunde con una lista vacía. */}
          <p className="pb-2 text-sm text-text-muted">
            {plural(cuentasFiltradas.length, "cuenta", "cuentas")}
            {hayFiltros && ` de ${(datos.cuentasAbiertas ?? []).length}`}
          </p>
          {hayFiltros && (
            <Button variant="ghost" size="sm" className="mb-1" onClick={limpiarFiltros}>
              Limpiar filtros
            </Button>
          )}
        </div>
        <div className="mt-3">
          <Table<CuentaListada>
            columns={[
              {
                key: "paciente",
                header: "Paciente / cliente",
                render: (c) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium text-text-primary">
                      {c.primer_paciente ?? "Mostrador"}
                      {c.pacientes > 1 && (
                        <span className="font-normal text-text-muted">
                          {" "}
                          y {plural(c.pacientes - 1, "mascota más", "mascotas más")}
                        </span>
                      )}
                    </p>
                    {/* EL MISMO CRITERIO QUE EL FILTRO. Antes mostraba
                        `cliente_nombre` a secas: una cuenta con nombre y
                        sin `propietario_id` salía como si tuviera cliente
                        y el filtro la escondía.

                        Cuando no hay enlace se dice «Cliente sin
                        registrar» Y ADEMÁS el texto que vino del otro
                        sistema, si lo hay: perderlo sería borrar el único
                        rastro de a quién se le vendió. */}
                    <p className="truncate text-xs text-text-muted">
                      {tieneCliente(c)
                        ? (c.cliente_nombre ?? "Cliente registrado")
                        : c.cliente_nombre
                          ? `Cliente sin registrar · del otro sistema: ${c.cliente_nombre}`
                          : "Cliente sin registrar"}
                    </p>
                  </div>
                ),
              },
              { key: "numero", header: "N.º", render: (c) => `#${c.numero}` },
              {
                key: "cargos",
                header: "Cargos",
                render: (c) => String(c.cargos),
              },
              {
                key: "resumen",
                header: "Detalle",
                // RECORTADO, CON EL COMPLETO AL PASAR EL MOUSE: el §4 lo
                // pide así porque el detalle de una cuenta de ocho
                // cargos no cabe en una fila sin romper la tabla.
                render: (c) => (
                  <span className="block max-w-[18rem] truncate text-xs" title={c.resumen ?? ""}>
                    {c.resumen ?? "Sin cargos"}
                  </span>
                ),
              },
              {
                key: "antiguedad_segundos",
                header: "Antigüedad",
                render: (c) => {
                  const dias = Math.floor(c.antiguedad_segundos / 86400);
                  const horas = Math.floor(c.antiguedad_segundos / 3600);
                  const atrasada = dias >= diasParaAlerta;
                  const texto =
                    dias >= 1
                      ? plural(dias, "día abierta", "días abierta")
                      : horas < 1
                        ? "Menos de una hora"
                        : plural(horas, "hora", "horas");
                  // LA HORA DE APERTURA, al lado de la antigüedad.
                  //
                  // «3 horas» no dice a qué hora se abrió, y en caja esa
                  // es la referencia con la que la gente se ubica: «la de
                  // las 10:42». Pedido del 1 de diciembre, §1.
                  const cuando = formatearAperturaDeCuenta(c.abierta_en, zonaHoraria);
                  return (
                    <span>
                      {atrasada ? <Badge variant="warning">{texto}</Badge> : <span>{texto}</span>}
                      <span className="block text-xs text-text-muted">{cuando}</span>
                    </span>
                  );
                },
              },
              {
                key: "total",
                header: "Monto",
                render: (c) => (
                  <span className="whitespace-nowrap font-medium">{formatearMonto(c.total)}</span>
                ),
              },
              {
                key: "cobrar",
                header: "",
                // PEGADA A LA DERECHA: era el defecto de «los botones
                // Cobrar salen cortados». Ver `fija` en `Table.tsx`.
                fija: "derecha",
                render: (c) => (
                  <div className="flex items-center justify-end gap-2">
                    {/* UNA CUENTA EN CERO NO SE COBRA: SE ANULA.
                        Ofrecer «Cobrar» en una cuenta sin cargos es
                        mandar a quien atiende a una pantalla donde no hay
                        nada que hacer, y después a buscar a la
                        administradora para que la anule. Una cuenta vacía
                        no tiene nada que perder: se anula ahí mismo, con
                        una confirmación, y queda quién y cuándo. */}
                    {c.cargos === 0 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void anularVacia(c.id, c.numero)}
                      >
                        Anular
                      </Button>
                    ) : (
                      <Link
                        to={`/ventas/cobro/${c.id}?sesion=${sesionId}`}
                        className="whitespace-nowrap rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-sobre-primary hover:opacity-90"
                      >
                        Cobrar
                      </Link>
                    )}
                    {/* ANULAR, CON SU PERMISO PROPIO. `caja.anular` ya
                        existía y no lo usaba nadie para esto: el estado
                        `anulada` estaba en el CHECK de la tabla desde el
                        principio y no había función que lo escribiera.
                        Miguel terminó anulando 17 cuentas por SQL. */}
                    {c.cargos > 0 && puede("caja.anular") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void prepararAnulacion(c.id)}
                      >
                        Anular
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
            data={cuentasEnPagina}
            rowKey={(c) => c.id}
            emptyMessage={
              buscarCuenta.trim() !== ""
                ? "Ninguna cuenta coincide con la búsqueda."
                : "Ninguna cuenta abierta."
            }
            ordenables={["antiguedad_segundos", "total", "numero"]}
            orden={{
              key:
                ordenCuentas === "monto"
                  ? "total"
                  : ordenCuentas === "numero"
                    ? "numero"
                    : "antiguedad_segundos",
              // La flecha sigue al criterio, no a un `asc` aparte: con
              // dos estados --criterio y sentido-- había cuatro
              // combinaciones y solo cuatro tenían nombre.
              asc: ordenCuentas === "recientes",
            }}
            alOrdenar={(key) => {
              // Al apretar la misma columna se alterna entre sus dos
              // sentidos, que SÍ tienen nombre: «las recientes» y «las
              // atrasadas». El monto y el número van siempre de mayor a
              // menor, que es como se buscan.
              if (key === "total") setOrdenCuentas("monto");
              else if (key === "numero") setOrdenCuentas("numero");
              else
                setOrdenCuentas((v) => (v === "recientes" ? "atrasadas" : "recientes"));
              setPaginaCuentas(0);
            }}
          />
        </div>
        {/* LA LIMPIEZA MASIVA, al pie de la lista y solo con permiso.
            Anula de una vez las cuentas VACIAS de mas de N dias: lo que
            quedo de pruebas y de cobros a medio empezar. Las que tienen
            algo adentro van una por una, con su motivo escrito. */}
        {puede("caja.anular") && (
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-black/5 pt-3">
            <Input
              label="Anular cuentas vacías de más de (días)"
              type="number"
              min={1}
              value={diasLimpieza}
              onChange={(e) => setDiasLimpieza(e.target.value)}
              className="w-56"
            />
            <Button variant="secondary" size="sm" onClick={() => void verLimpieza()}>
              Ver cuáles
            </Button>
          </div>
        )}

        {paginasDeCuentas > 1 && (
          <div className="mt-3 flex items-center justify-between text-sm">
            <span className="text-text-muted">
              {cuentasFiltradas.length} cuenta(s) · página {paginaCuentas + 1} de{" "}
              {paginasDeCuentas}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={paginaCuentas === 0}
                onClick={() => setPaginaCuentas((n) => Math.max(0, n - 1))}
              >
                Anterior
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={paginaCuentas >= paginasDeCuentas - 1}
                onClick={() => setPaginaCuentas((n) => n + 1)}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card className="mt-4 border-l-4 border-l-success bg-success/[0.04]">
        <CardTitle>
          <span className="mr-1.5 inline-block align-middle text-success">
            <Icono nombre="check" tamano={16} />
          </span>
          {/* EL TOTAL EN EL TITULO, no al pie: es lo que uno viene a mirar.

              NO SE LE RESTA EL VUELTO: `vta_cobros.total` YA ES LO COBRADO.
              Hasta el 19/12 esta suma hacia `total - vuelto_crc` y descontaba
              el vuelto DOS VECES: con dos cobros de ₡1 356 pagados con ₡2 000,
              el titulo decia ₡1 424 --₡712 cada uno-- mientras las filas de
              abajo decian ₡1 356. El comentario que estaba aca decia que se
              descontaba «igual que el reporte de ventas», y ahi esta la
              confusion: el reporte suma MEDIOS --lo entregado-- y por eso
              tiene que restar; esto suma COBROS, que ya vienen netos. */}
          Cobrado en esta sesión ({formatearMonto(
            String(datos.cobros.reduce((t, c) => t + Number(c.total ?? 0), 0))
          )})
        </CardTitle>
        <div className="mt-3">
          <Table
            columns={columnasCobros}
            data={datos.cobros}
            rowKey={(c) => c.id}
            emptyMessage="Todavía no se cobró nada."
          />
        </div>
      </Card>

      {/* ------------------------------------------------ Arqueo */}
      <Modal
        open={cerrando}
        onClose={() => setCerrando(false)}
        title={escondido ? "Contar la caja" : "Cerrar con arqueo"}
        description={
          escondido
            ? "Cuente y escriba lo CONTADO en cada medio. Esta clínica cuenta a ciegas: el esperado aparece cuando confirme el conteo, y desde ahí lo contado ya no se cambia."
            : sellado !== null
              ? "El conteo ya se confirmó: esto es lo que había contra lo que debía haber, y lo contado no se cambia."
              : "Escriba lo CONTADO en cada medio. El esperado está al lado para comparar, no para copiar."
        }
        ancho="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCerrando(false)}>
              Cancelar
            </Button>
            {sellado !== null &&
              datos.sesion.estado === "abierta" &&
              puede("caja.aprobar") && (
                <Button variant="secondary" disabled={ocupado} onClick={reabrir}>
                  Contar otra vez
                </Button>
              )}
            {/* CERRAR SIN CONTAR, solo cuando NO hay un conteo sellado:
                si la persona ya contó, lo contado es lo que se cierra y
                el servidor rechaza lo demás. */}
            {sellado === null && !escondido && (
              <Button variant="ghost" disabled={ocupado} onClick={() => void cerrarSinContar()}>
                Cerrar sin contar
              </Button>
            )}
            {escondido ? (
              <Button disabled={ocupado} onClick={confirmarElConteo}>
                Confirmar el conteo
              </Button>
            ) : (
              <Button disabled={ocupado} onClick={cerrar}>
                Cerrar la caja
              </Button>
            )}
          </div>
        }
      >
        {/* EL MOTIVO DE NO HABER CONTADO (cola C, punto 27).
            Opcional a propósito: exigirlo convertiría el aviso honesto en
            un trámite, y entonces la gente volvería a escribir el
            esperado a mano, que es lo que esto vino a evitar. */}
        {sellado === null && !escondido && (
          <div className="mb-4 rounded-xl border border-black/5 bg-background p-3">
            <Input
              name="motivo-sin-conteo"
              label="Si va a cerrar SIN contar, ¿por qué? (opcional)"
              value={motivoSinConteo}
              onChange={(e) => setMotivoSinConteo(e.target.value)}
              placeholder="No alcanzó el tiempo, cierro mañana con el conteo"
            />
            <p className="mt-1 text-xs text-text-muted">
              Cerrar sin contar deja el arqueo marcado como «sin conteo»: una diferencia de cero ahí
              no significa que la caja cuadró, y el reporte lo distingue.
            </p>
          </div>
        )}

        {comparacion !== null && (
          <div
            className={`mb-4 rounded-xl border p-3 text-sm ${
              comparacion.diferenciaTotalCrc === 0
                ? "border-success/30 bg-success/5"
                : comparacion.pasaElUmbral
                  ? "border-error/30 bg-error/5"
                  : "border-warning/30 bg-warning/5"
            }`}
          >
            <p className="font-semibold text-text-primary">
              {comparacion.diferenciaTotalCrc === 0
                ? "El conteo cuadra."
                : `Diferencia de ${formatearMonto(comparacion.diferenciaTotalCrc)} contra un umbral de ${formatearMonto(comparacion.umbral)}.`}
            </p>
            {comparacion.pasaElUmbral && (
              <p className="mt-1 text-text-muted">
                Pasa el umbral: al cerrar, la caja queda pendiente de que un administrador apruebe
                la diferencia.
              </p>
            )}
            {comparacion.pideMotivo && (
              <p className="mt-1 text-text-muted">
                Escriba el motivo de cada línea que no cuadra antes de cerrar.
              </p>
            )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                <th className="py-2">Medio</th>
                {!escondido && <th className="py-2 text-right">Esperado</th>}
                <th className="py-2 text-right">{escondido ? "Contado" : "Declarado"}</th>
                {!escondido && <th className="py-2 text-right">Diferencia</th>}
                {!escondido && <th className="py-2">Justificación</th>}
              </tr>
            </thead>
            <tbody>
              {datos.esperado.map((l) => {
                const k = clave(l);
                const delSello = selladoDe(l);
                const porConteo =
                  delSello !== null
                    ? delSello.declarado
                    : l.medio === "efectivo"
                      ? contadoEn(l.moneda)
                      : null;
                const valor =
                  porConteo !== null ? String(porConteo) : declarado[k] ?? "";
                // Sin esperado no hay diferencia: `l.esperado` llega en
                // `null` mientras el servidor lo esconde.
                const dif =
                  escondido || valor === "" || l.esperado === null
                    ? null
                    : Number(valor.replace(",", ".")) - l.esperado;
                return (
                  <tr key={k} className="border-b border-black/5">
                    <td className="py-2">
                      <span className="font-medium">
                        {ETIQUETA_MEDIO[l.medio] ?? l.medio}
                        {l.moneda !== "CRC" ? ` (${l.moneda})` : ""}
                      </span>
                      <span className="block text-xs text-text-muted">
                        {QUE_DECLARAR[l.medio] ?? "El total confirmado"}
                      </span>
                    </td>
                    {!escondido && (
                      <td className="py-2 text-right">
                        {l.esperado === null ? (
                          <span className="text-text-muted">—</span>
                        ) : (
                          formatearMonto(l.esperado, l.moneda)
                        )}
                      </td>
                    )}
                    <td className="py-2 text-right">
                      <input
                        className={`w-32 rounded-lg border border-black/10 px-2 py-1 text-right ${
                          porConteo !== null ? "bg-background text-text-muted" : "bg-surface"
                        }`}
                        value={valor}
                        placeholder="0"
                        readOnly={porConteo !== null}
                        title={
                          delSello !== null
                            ? "Quedó sellado al confirmar el conteo: no se puede cambiar"
                            : porConteo !== null
                              ? "Sale del conteo por denominación de abajo"
                              : undefined
                        }
                        onChange={(e) => setDeclarado((d) => ({ ...d, [k]: e.target.value }))}
                      />
                      {porConteo !== null && (
                        <span className="block text-xs text-text-muted">
                          {delSello !== null ? "sellado" : "del conteo"}
                        </span>
                      )}
                    </td>
                    {!escondido && (
                      <td className="py-2 text-right">
                      {dif === null ? (
                        <span className="text-text-muted">—</span>
                      ) : dif === 0 ? (
                        <span className="text-success">cuadra</span>
                      ) : (
                        <span className="font-semibold text-error">
                          {dif > 0 ? "+" : ""}
                          {formatearMonto(dif, l.moneda)}
                        </span>
                      )}
                      </td>
                    )}
                    {!escondido && (
                    <td className="py-2">
                      {dif !== null && dif !== 0 && (
                        <input
                          className="w-full rounded-lg border border-black/10 bg-surface px-2 py-1"
                          value={justificacion[k] ?? ""}
                          placeholder="Por qué no cuadra"
                          onChange={(e) =>
                            setJustificacion((j) => ({ ...j, [k]: e.target.value }))
                          }
                        />
                      )}
                    </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* ------------------------------- Lote del datáfono (A4) */}
        <div className="mt-5 rounded-xl border border-black/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-text-primary">
              Lote del datáfono <span className="font-normal text-text-muted">(opcional)</span>
            </p>
            <Button
              variant="secondary"
              onClick={() =>
                setLote((l) => [
                  ...l,
                  { banco: "", tipoTarjeta: "credito", cantidad: "", monto: "", numeroLote: "" },
                ])
              }
            >
              + Agregar línea
            </Button>
          </div>
          <p className="mt-1 text-xs text-text-muted">
            Los totales que imprime el datáfono al cerrar el lote. Si los carga, el{" "}
            <strong>declarado de tarjeta sale de esta suma</strong> y la diferencia contra lo que el
            sistema cobró queda en el comprobante del cierre.
          </p>
          {lote.length > 0 && (
            <div className="mt-3 space-y-2">
              {lote.map((l, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-5">
                  <Input
                    label="Banco"
                    value={l.banco}
                    placeholder="BAC"
                    onChange={(e) =>
                      setLote((xs) => xs.map((x, j) => (j === i ? { ...x, banco: e.target.value } : x)))
                    }
                  />
                  <Select
                    label="Tipo"
                    value={l.tipoTarjeta}
                    onChange={(e) =>
                      setLote((xs) =>
                        xs.map((x, j) => (j === i ? { ...x, tipoTarjeta: e.target.value } : x))
                      )
                    }
                    options={[
                      { value: "credito", label: "Crédito" },
                      { value: "debito", label: "Débito" },
                    ]}
                  />
                  <Input
                    label="Transacciones"
                    value={l.cantidad}
                    inputMode="numeric"
                    onChange={(e) =>
                      setLote((xs) =>
                        xs.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x))
                      )
                    }
                  />
                  <Input
                    label="Monto del lote"
                    value={l.monto}
                    inputMode="decimal"
                    onChange={(e) =>
                      setLote((xs) => xs.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x)))
                    }
                  />
                  <Input
                    label="N.º de lote"
                    value={l.numeroLote}
                    onChange={(e) =>
                      setLote((xs) =>
                        xs.map((x, j) => (j === i ? { ...x, numeroLote: e.target.value } : x))
                      )
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* --------------------------------- Conteo por denominación */}
        {Object.keys(denominaciones).length > 0 && (
        <div
          className="mt-5 rounded-xl border border-black/5 p-3"
          // El modo predeterminado lo decide la clínica (prompt 08b, A2):
          // con `arqueo_por_denominacion` en true, el bloque nace
          // abierto. Contar por total sigue permitido siempre.
          data-predeterminado={porDenominacionPorOmision ? "denominacion" : "total"}
        >
          <p className="text-sm font-semibold text-text-primary">
            Conteo por denominación{" "}
            <span className="font-normal text-text-muted">
              {porDenominacionPorOmision ? "(así cuenta esta clínica)" : "(opcional)"}
            </span>
          </p>
          <p className="mt-1 text-xs text-text-muted">
            Contar billete por billete es más confiable que sumar de cabeza y deja el detalle
            guardado. Si escribas cantidades, el efectivo declarado de esa moneda{" "}
            <strong>sale de esta suma</strong> y el campo de arriba se bloquea: el mismo número en
            dos lugares es de donde salen los arqueos que no cuadran con su propio detalle.
          </p>

          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {Object.entries(denominaciones).map(([moneda, valores]) => {
              const total = contadoEn(moneda);
              return (
                <div key={moneda}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{moneda}</span>
                    <span className="text-sm">
                      {total === null ? (
                        <span className="text-text-muted">sin contar</span>
                      ) : (
                        <strong>{formatearMonto(total, moneda)}</strong>
                      )}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {valores.map((v) => {
                      const k = `${moneda}|${v}`;
                      const cantidad = Number((conteo[k] ?? "").replace(/\D/g, "")) || 0;
                      return (
                        <div key={k} className="flex items-center gap-2 text-sm">
                          <span className="w-20 text-right text-text-muted">
                            {formatearMonto(v, moneda)}
                          </span>
                          <span className="text-text-muted">×</span>
                          <input
                            className="w-16 rounded-lg border border-black/10 bg-surface px-2 py-1 text-right"
                            value={conteo[k] ?? ""}
                            placeholder="0"
                            inputMode="numeric"
                            onChange={(e) => setConteo((c) => ({ ...c, [k]: e.target.value }))}
                          />
                          <span className="w-24 text-right text-xs text-text-muted">
                            {cantidad > 0 ? formatearMonto(v * cantidad, moneda) : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {total !== null && (
                    <button
                      type="button"
                      className="mt-2 text-xs text-text-muted underline hover:text-primary"
                      onClick={() =>
                        setConteo((c) => {
                          const limpio = { ...c };
                          for (const v of valores) delete limpio[`${moneda}|${v}`];
                          return limpio;
                        })
                      }
                    >
                      Borrar el conteo de {moneda} y volver a declarar el total a mano
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        )}

        <p className="mt-3 text-xs text-text-muted">
          Cada diferencia lleva su justificación. Si la diferencia total supera el umbral de la
          clínica, la caja no cierra hasta que un administrador lo apruebe.
        </p>
      </Modal>

      {/* ------------------------------------- Movimiento de efectivo */}
      <Modal
        open={movimiento}
        onClose={() => setMovimiento(false)}
        title="Movimiento de efectivo"
        description="Lo que entra o sale de la caja sin ser una venta. El arqueo lo considera."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMovimiento(false)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado || !Number(mov.monto.replace(",", ".")) || !mov.motivo.trim()}
              onClick={registrarMovimiento}
            >
              Registrar
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Select
            label="Tipo"
            value={mov.tipo}
            onChange={(e) => setMov({ ...mov, tipo: e.target.value })}
            options={[
              { value: "retiro_caja_fuerte", label: "Retiro a caja fuerte (sale)" },
              { value: "ingreso_cambio", label: "Ingreso de cambio (entra)" },
              { value: "gasto_caja_chica", label: "Gasto de caja chica (sale)" },
            ]}
          />
          <Select
            label="Moneda"
            value={mov.moneda}
            onChange={(e) => setMov({ ...mov, moneda: e.target.value })}
            options={[
              { value: "CRC", label: "Colones" },
              { value: "USD", label: "Dólares" },
            ]}
          />
          <Input label="Monto" value={mov.monto} onChange={(e) => setMov({ ...mov, monto: e.target.value })} />
          {mov.tipo === "gasto_caja_chica" && (
            <Input
              label="Categoría del gasto"
              value={mov.categoriaGasto}
              onChange={(e) => setMov({ ...mov, categoriaGasto: e.target.value })}
              placeholder="Limpieza, papelería, mensajería…"
            />
          )}
          <Input
            label="Motivo"
            value={mov.motivo}
            onChange={(e) => setMov({ ...mov, motivo: e.target.value })}
            placeholder="Retiro del mediodía a la caja fuerte"
          />
          {/* EL VALE DE CAJA. Las dos salidas de efectivo que no son una
              venta —el gasto de caja chica y el adelanto— se firman, y lo
              que se firma es a quién se le entregó la plata. */}
          {mov.tipo !== "ingreso_extra" && (
            <>
              <Select
                label="Quién recibió la plata"
                value={mov.recibidoPor}
                onChange={(e) =>
                  setMov({ ...mov, recibidoPor: e.target.value, recibidoPorNombre: "" })
                }
                options={[
                  { value: "", label: "Alguien de afuera (escribir el nombre)" },
                  ...personas.map((p) => ({ value: p.id, label: p.nombre })),
                ]}
              />
              {!mov.recibidoPor && (
                <Input
                  label="Nombre de quien recibió"
                  value={mov.recibidoPorNombre}
                  placeholder="La mensajería, el ferretero…"
                  onChange={(e) => setMov({ ...mov, recibidoPorNombre: e.target.value })}
                />
              )}
            </>
          )}
        </div>
      </Modal>

      {/* ------------------------------------------------ Anular una cuenta */}
      <Modal
        open={anulando !== null}
        onClose={() => setAnulando(null)}
        title={anulando ? `Anular la cuenta #${anulando.resumen.numero}` : ""}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAnulando(null)}>
              No anular
            </Button>
            <Button
              // EL MOTIVO ES OBLIGATORIO. Tambien lo impone la base
              // (vta_cuentas_anulada_con_motivo): si la regla viviera solo
              // aca, el primer script que anule por lote se la saltaria.
              disabled={motivoAnular.trim().length < 5}
              onClick={() => void confirmarAnulacion()}
            >
              Anular la cuenta
            </Button>
          </div>
        }
      >
        {anulando && (
          <div className="space-y-3">
            {anulando.resumen.cargos > 0 ? (
              <p className="text-sm text-text-primary">
                Esta cuenta tiene{" "}
                <strong>{plural(anulando.resumen.cargos, "cargo", "cargos")}</strong> por{" "}
                <strong>{formatearMonto(String(anulando.resumen.total))}</strong>.
              </p>
            ) : (
              <p className="text-sm text-text-muted">Esta cuenta no tiene ningún cargo.</p>
            )}
            {anulando.resumen.cargosDeAtencion > 0 && (
              /* LO QUE SE HIZO NO SE PIERDE. Un cargo que nacio de una
                 atencion es trabajo clinico que ya se hizo: la vacuna se
                 aplico. Se muda a una cuenta nueva en vez de anularse. */
              <p className="rounded-lg border border-info/30 bg-info/[0.08] px-3 py-2 text-sm">
                {plural(
                  anulando.resumen.cargosDeAtencion,
                  "cargo viene de una atención y va a pasar",
                  "cargos vienen de atenciones y van a pasar"
                )}{" "}
                a una cuenta nueva, pendiente de cobro. El trabajo que ya se hizo no se pierde.
              </p>
            )}
            <Input
              label="¿Por qué se anula?"
              value={motivoAnular}
              placeholder="Se abrió por error, el cliente ya tenía otra cuenta."
              onChange={(e) => setMotivoAnular(e.target.value)}
            />
            <p className="text-xs text-text-muted">
              La cuenta no se borra: queda anulada, con su número, su motivo y quién la anuló.
            </p>
          </div>
        )}
      </Modal>

      {/* ------------------------------- Limpieza de cuentas vacías viejas */}
      <Modal
        open={limpieza !== null}
        onClose={() => setLimpieza(null)}
        title="Anular cuentas vacías"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLimpieza(null)}>
              Cancelar
            </Button>
            <Button
              disabled={(limpieza?.cuentas.length ?? 0) === 0}
              onClick={() => void confirmarLimpieza()}
            >
              Anular {limpieza?.cuentas.length ?? 0}
            </Button>
          </div>
        }
      >
        {limpieza && (
          <div className="space-y-3">
            <p className="text-sm text-text-primary">
              {limpieza.cuentas.length === 0
                ? `No hay ninguna cuenta vacía de más de ${limpieza.dias} día(s).`
                : `${plural(limpieza.cuentas.length, "cuenta vacía", "cuentas vacías")} de más de ${limpieza.dias} día(s). Ninguna tiene cargos ni cobros.`}
            </p>
            {/* LA VISTA PREVIA ES LA MISMA CONSULTA que la anulacion, no
                una parecida: si fueran dos, la previa podria decir doce y
                anularse trece. */}
            {limpieza.cuentas.length > 0 && (
              <ul className="max-h-60 overflow-y-auto rounded-lg border border-black/5 text-sm">
                {limpieza.cuentas.map((c) => (
                  <li
                    key={c.id}
                    className="flex justify-between border-b border-black/5 px-3 py-1.5 last:border-0"
                  >
                    <span>#{c.numero}</span>
                    <span className="text-text-muted">
                      {c.cliente ?? "sin cliente"} · {plural(c.dias, "día", "días")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      {/* La confirmacion de anular una cuenta vacia vive aca. */}
      {dialogos}
    </div>
  );
}
