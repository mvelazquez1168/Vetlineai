import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PanelAppDelCliente } from "./PanelAppDelCliente";
import { PanelConsultaCerrada } from "./PanelConsultaCerrada";
import { ConsultaAnterior } from "./ConsultaAnterior";
import { CampoNumerico, type ReglaNumerica } from "./CampoNumerico";
import {
  borrarBorradorLocal,
  EstadoGuardado,
  leerBorradorLocal,
  useAutoguardadoAtencion,
} from "../../hooks/useAutoguardadoAtencion";
import { useAuth } from "../../hooks/useAuth";
import { administracionApi } from "../../lib/administracionApi";
import { paquetesApi } from "../../lib/fidelizacionApi";
import { ContextoDelPaciente } from "./ContextoDelPaciente";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { formatearHora } from "../../lib/formatFecha";
import { guardarComoArchivo } from "../../lib/descargas";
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
} from "../ui";
import {
  AtencionDetalle,
  EncabezadoExpediente,
  ItemAtencion,
  ProductoClinico,
  SistemaExaminado,
  atencionApi,
  expedienteApi,
  ANCLAS_DE_LA_ATENCION,
} from "../../lib/expedienteApi";
import { inventarioApi } from "../../lib/inventarioApi";
import { formatearMonto } from "../../lib/ventasApi";
import { BotonDictado, IndicadorMicrofono, useDictado } from "../ui";
import { plural } from "../../lib/plural";
import { DocumentosDelPaciente } from "./DocumentosDelPaciente";
import {
  ModalHistorico,
  ModalPreventivo,
  PanelReceta,
  ResumenDelCierre,
} from "./AccionesClinicas";
import { DictadoConsulta } from "./DictadoConsulta";
import { ModalLaboratorio } from "./ModalLaboratorio";
import { olvidarBusqueda, SelectorBuscable } from "../ui/SelectorBuscable";
import { IngresoYSalida } from "./IngresoYSalida";
import { AbrirCasoConIA } from "./AbrirCasoConIA";

// ---------------------------------------------------------------------
// LA ATENCIÓN EN EL EXPEDIENTE — sección 9 del prompt 07.
//
// Es la pantalla donde el médico trabaja con el paciente delante, y eso
// manda sobre el diseño:
//
//   * GUARDADO AUTOMÁTICO con retardo. Nadie aprieta "guardar" mientras
//     sostiene un perro. Se manda solo lo que cambió, 1,2 s después de
//     la última tecla.
//   * LO REALIZADO SE ELIGE DEL CATÁLOGO, nunca se escribe. El texto
//     libre no tiene precio, ni CABYS, ni descarga stock.
//   * EL TOTAL ESTÁ A LA VISTA mientras se trabaja: el cliente pregunta
//     "¿cuánto va a ser?" ANTES de que termine la consulta.
//   * ATAJOS: F2 servicio, F3 producto, F4 cerrar. Mismos que la caja
//     usa para lo equivalente, para no tener dos vocabularios.
//
// EL IVA NO SE MUESTRA ACÁ. Lo calcula la caja con la tarifa del
// catálogo al convertir el ítem en cargo; estimarlo en esta pantalla
// sería tener dos criterios de impuesto. El texto lo dice.
// ---------------------------------------------------------------------

interface Props {
  pacienteId: string;
  pacienteNombre: string;
  /**
   * La cabecera del expediente, que la pestaña de arriba ya cargó.
   *
   * Se pasa en vez de volver a pedirla: es la MISMA consulta, y dos
   * llamadas a la misma cosa en la misma pantalla son dos respuestas
   * que pueden diferir. La usa «Contexto del paciente».
   */
  encabezado?: EncabezadoExpediente | null;
  /** Para sugerir la próxima fecha según el protocolo de la especie. */
  pacienteEspecie?: string | null;
  esMedico: boolean;
  /** Para refrescar la franja de alertas y la línea de tiempo al cerrar. */
  onCerrada?: () => void;
}

interface PresentacionElegible {
  id: string;
  nombre: string;
  producto: string;
  productoId: string;
  precio: string | null;
  existencia: number;
  unidad: string;
  /** Lo que el selector busca además del nombre. */
  codigo: string | null;
  codigoBarras: string | null;
  principioActivo: string | null;
}

const ESTADOS_SISTEMA: Array<{ valor: SistemaExaminado["estado"]; etiqueta: string }> = [
  { valor: "no_evaluado", etiqueta: "No evaluado" },
  { valor: "normal", etiqueta: "Normal" },
  { valor: "anormal", etiqueta: "Anormal" },
];

// CADA OPCIÓN TIENE SU COLOR SIEMPRE, no solo al estar elegida.
//
// Antes el color aparecía únicamente en la opción elegida, y como los
// doce sistemas arrancan en «No evaluado», el médico veía treinta y seis
// botones grises y tenía que leer cada etiqueta para saber cuál era
// «Normal». El color es el que distingue antes de tocar; el relleno es
// el que dice qué está elegido.
//
// LOS NÚMEROS, porque «se ve bien» no es una medida. Los tokens de
// estado NO son configurables y valen lo mismo en los tres temas
// (`index.css`: solo cambian fondo, texto y secundario), y `surface` es
// blanco en los tres. Así que el contraste es uno y el mismo en Marca,
// Sereno y Vibrante:
//   · success rgb(22 128 97) sobre blanco = 4,89:1 → AA (≥4,5)
//   · error   rgb(190 60 55) sobre blanco = 5,40:1 → AA
//   · blanco sobre success = 4,89:1 · blanco sobre error = 5,40:1 → AA
//   · text-muted rgb(90 107 130) sobre blanco = 5,44:1 → AA
//
// POR QUÉ «Anormal» USA `error` Y NO `warning`: warning rgb(180 120 20)
// sobre blanco da 3,72:1, que NO llega a AA para texto. El prompt dejaba
// elegir «el que tenga mejor contraste» y el cálculo decide. El fondo de
// la fila sigue usando warning cuando el hallazgo ya está escrito: ahí
// es un tinte al 10 %, no texto.
const CLASES_ESTADO_SISTEMA: Record<
  SistemaExaminado["estado"],
  { sinElegir: string; elegido: string }
> = {
  no_evaluado: {
    sinElegir: "border-black/15 bg-transparent text-text-muted hover:bg-black/5",
    // ELEGIDO TIENE QUE VERSE ELEGIDO, y acá no se veía.
    //
    // Los doce sistemas ARRANCAN en «No evaluado», así que este es el
    // único de los tres botones cuyo estado elegido es también el estado
    // de partida. Con un relleno de `bg-black/10` —un gris apenas más
    // oscuro que el blanco de la tarjeta— apretarlo no cambiaba nada
    // visible, y se leía como que el botón no funciona. Reportado el 9
    // de diciembre: «que quede seleccionado».
    //
    // La diferencia ahora es la misma que usan «Normal» y «Anormal»:
    // relleno sólido y borde del mismo color, no un tinte. Y el texto
    // queda oscuro porque el relleno es claro: `text-text-primary`
    // rgb(23 37 56) sobre `bg-black/10` sobre blanco da 14,8:1.
    elegido: "border-text-muted bg-black/15 font-bold text-text-primary hover:bg-black/20",
  },
  normal: {
    sinElegir: "border-success/60 bg-transparent text-success hover:bg-success/10",
    elegido: "border-success bg-success text-white hover:bg-success/90",
  },
  anormal: {
    sinElegir: "border-error/60 bg-transparent text-error hover:bg-error/10",
    elegido: "border-error bg-error text-white hover:bg-error/90",
  },
};

export function AtencionActual({
  pacienteId,
  pacienteNombre,
  encabezado,
  pacienteEspecie,
  esMedico,
  onCerrada,
}: Props) {
  const toast = useToast();
  const navegar = useNavigate();
  const { user: usuario, zonaHoraria, puede } = useAuth();

  const [atencionId, setAtencionId] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<AtencionDetalle | null>(null);
  // LAS REGLAS DE LOS NUMÉRICOS VIENEN DEL SERVIDOR, no se escriben acá:
  // son las MISMAS que usa el guardado, y dos copias serían dos criterios
  // que un día no coinciden (incidente de Paris, 17/12).
  const [reglasNumericas, setReglasNumericas] = useState<Record<string, ReglaNumerica>>({});
  useEffect(() => {
    atencionApi
      .reglasDeCampos()
      .then((r) => setReglasNumericas(r.numericos))
      // SIN REGLAS EL CAMPO SIGUE SIENDO UN CAMPO: acepta números y el
      // servidor valida igual. Que falle esta lectura no puede dejar a
      // nadie sin poder escribir el peso.
      .catch(() => setReglasNumericas({}));
  }, []);
  /**
   * LOS PAQUETES QUE CUBREN LO CARGADO — prompt 15b, §A3.
   *
   * Se piden aparte del detalle de la atención a propósito: si la
   * fidelización falla, la consulta se sigue pudiendo escribir y cerrar.
   * Lo que no puede pasar es que un error del módulo de paquetes deje al
   * médico sin poder trabajar.
   */
  const [coberturas, setCoberturas] = useState<
    Awaited<ReturnType<typeof expedienteApi.paquetesDeLaAtencion>>["items"]
  >([]);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  /** El menú de acciones de la barra fija, por debajo de `lg`. */
  const [menuAcciones, setMenuAcciones] = useState(false);

  /**
   * LOS TIPOS DE CONSULTA, que son los MISMOS motivos de consulta.
   *
   * Antes esta lista eran las plantillas de examen, y al lado el
   * catalogo `motivo_consulta` --editable por la clinica-- no lo leia
   * nadie. Medicavet lo reporto asi: «el tipo y el motivo salen de
   * catalogos distintos». Ahora es un solo catalogo y la plantilla es un
   * atributo de cada entrada.
   */
  const [tiposDeConsulta, setTiposDeConsulta] = useState<
    Array<{ tipo_consulta: string; nombre: string; tiene_plantilla: boolean }>
  >([]);
  const [tipoConsulta, setTipoConsulta] = useState("consulta_general");

  // AGREGAR UN MOTIVO SIN SALIR DE LA ATENCION --pedido de Miguel del
  // 15/12--. El medico tiene `catalogos.clinicos.editar` desde la
  // migracion 301, y hasta hoy el unico camino era ir a Administracion,
  // encontrar el catalogo y volver: con un paciente en la mesa, eso
  // significa escribirlo a mano y que la lista nunca crezca.
  //
  // Es un campo en linea y NO un prompt() del navegador: las ventanas
  // nativas se estan sacando de todo el sistema (pedido del mismo dia).
  const puedeAgregarMotivo =
    puede("catalogos.clinicos.editar") || puede("catalogos.editar");
  const [motivoNuevo, setMotivoNuevo] = useState<string | null>(null);
  const [guardandoMotivo, setGuardandoMotivo] = useState(false);

  async function agregarMotivoAlCatalogo() {
    const nombre = (motivoNuevo ?? "").trim();
    if (!nombre) return;
    setGuardandoMotivo(true);
    try {
      const creado = await administracionApi.guardarItem("motivo_consulta", { nombre });
      // Se recarga la lista en vez de empujar el nombre a mano: el
      // backend decide el codigo y el orden, y adopta los heredados si
      // es el primero propio de la clinica.
      const r = await atencionApi.tiposDeConsulta();
      setTiposDeConsulta(r.tipos);
      setMotivoNuevo(null);
      // QUÉ EXAMEN VA A PROPONER, DICHO AL CREARLO (17/12). El 12/12
      // Medicavet creó «gastro» acá mismo y nadie supo que nacía sin
      // plantilla; cinco días después una consulta de ese tipo apareció
      // sin examen por sistemas. Ahora la base siempre le pone una y la
      // pantalla dice cuál.
      if (creado.aviso) {
        toast.aviso(`«${nombre}» quedó en la lista. ${creado.aviso}`);
      } else {
        toast.exito(
          creado.plantillaNombre
            ? `«${nombre}» quedó en la lista, con el examen de «${creado.plantillaNombre}».`
            : `«${nombre}» quedó en la lista de motivos de la clínica.`
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo agregar el motivo.");
    } finally {
      setGuardandoMotivo(false);
    }
  }

  // VENDER UN PAQUETE DESDE LA ATENCIÓN (15b, A2).
  //
  // El backend lo aceptaba desde el principio —`origen: "atención"`— y
  // no había dónde hacerlo: era el momento en que más sentido tiene
  // ofrecerlo, con el animal en la mesa y el plan de cinco baños recién
  // conversado, y había que mandar al cliente al mostrador.
  //
  // SOLO LAS PLANTILLAS QUE LA CLÍNICA HABILITÓ PARA ESTO: la bandera
  // `venderEnAtencion` existe en la plantilla porque no todo paquete se
  // vende en el consultorio —uno de hotelería no—.
  const [plantillasDePaquete, setPlantillasDePaquete] = useState<
    Array<{ id: string; nombre: string; precio: number | null; categoria: string }>
  >([]);
  const [restriccionesPaquete, setRestriccionesPaquete] = useState<string[]>([]);
  /** No se pudieron traer las plantillas, y la acción no está. */
  const [falloPlantillas, setFalloPlantillas] = useState(false);
  /** No se pudo comprobar a quién se le puede vender: no se vende. */
  const [falloRestricciones, setFalloRestricciones] = useState(false);
  const [plantillaElegida, setPlantillaElegida] = useState<string>("");

  const [servicios, setServicios] = useState<
    Array<{
      id: string;
      nombre: string;
      precio: string;
      linea_negocio: string | null;
      // Para poder buscarlos: el selector mira nombre, código y CABYS.
      codigo?: string | null;
      codigo_cabys?: string | null;
      usos?: number;
    }>
  >([]);
  const [presentaciones, setPresentaciones] = useState<PresentacionElegible[]>([]);

  const [panel, setPanel] = useState<
    | null
    | "servicio"
    | "producto"
    | "vacuna"
    | "limpieza_dental"
    | "desparasitacion"
    | "receta"
    | "estudio"
    | "cerrar"
    | "diagnostico"
    | "paquete"
  >(
    null
  );
  const [busqueda, setBusqueda] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [elegido, setElegido] = useState<PresentacionElegible | null>(null);
  const [lotes, setLotes] = useState<
    Array<{ id: string; numero: string; vencimiento: string | null; cantidad: string }>
  >([]);
  const [loteId, setLoteId] = useState("");
  const [dispensadoAqui, setDispensadoAqui] = useState(true);
  const [avisos, setAvisos] = useState<
    Array<{ porque: string; severidad: string; detalle: string }>
  >([]);

  // El panel de adjuntar de la atención. No es uno de los `panel` de
  // arriba: esos registran algo que se le hizo al paciente y esto sube
  // un archivo.
  const [adjuntando, setAdjuntando] = useState(false);

  const [diagTipo, setDiagTipo] = useState<"presuntivo" | "definitivo">("presuntivo");
  const [diagTexto, setDiagTexto] = useState("");
  const [diagAProblemas, setDiagAProblemas] = useState(false);

  const refBusqueda = useRef<HTMLInputElement>(null);

  // --- Carga ----------------------------------------------------------
  /**
   * Las plantillas vendibles en la atención.
   *
   * ES UNA FUNCIÓN Y NO UN `useEffect` SUELTO porque se puede
   * reintentar: si la consulta falla, la acción «Vender un paquete»
   * desaparecía sin decir nada y el médico concluía que la clínica no
   * tiene paquetes para vender acá. Ahora la acción se muestra igual y
   * el modal ofrece volver a intentarlo.
   */
  const cargarPlantillasDePaquete = useCallback(() => {
    if (!puede("paquetes.vender")) return;
    paquetesApi
      .plantillas(true)
      .then((r) => {
        setPlantillasDePaquete(
          r.plantillas
            .filter((pl) => pl.venderEnAtencion && pl.activa)
            .map((pl) => ({
              id: pl.id,
              nombre: pl.nombre,
              precio: pl.precio,
              categoria: pl.categoria,
            }))
        );
        setFalloPlantillas(false);
      })
      .catch(() => {
        setPlantillasDePaquete([]);
        setFalloPlantillas(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    cargarPlantillasDePaquete();
  }, [cargarPlantillasDePaquete]);

  // LAS RESTRICCIONES SE CONSULTAN AL BACKEND y no se evalúan acá: la
  // especie, la edad y el peso los decide `restricciones`, que es la
  // misma función que usa la caja. Dos criterios de «a quién se le
  // puede vender» es exactamente lo que no puede pasar.
  useEffect(() => {
    if (!plantillaElegida) {
      setRestriccionesPaquete([]);
      return;
    }
    setFalloRestricciones(false);
    paquetesApi
      .restricciones(plantillaElegida, pacienteId)
      .then((r) => {
        setRestriccionesPaquete(r.incumplidas);
        setFalloRestricciones(false);
      })
      .catch(() => {
        // UNA CONSULTA QUE FALLA NO ES «NO HAY RESTRICCIONES».
        //
        // Antes esto dejaba la lista vacía, y una lista vacía habilita
        // el botón: un paquete de grooming para gatos se le podía
        // vender a un perro porque la consulta se cayó. Ahora se dice y
        // el botón queda bloqueado hasta poder comprobarlo.
        setRestriccionesPaquete([]);
        setFalloRestricciones(true);
      });
  }, [plantillaElegida, pacienteId]);

  const venderPaquete = async () => {
    if (!plantillaElegida || !detalle) return;
    setOcupado(true);
    try {
      const r = await paquetesApi.vender({
        plantillaId: plantillaElegida,
        // El id de la cuenta y el dueno salen de la cabecera de la
        // atencion, que es la que ya los trae: pedirlos aparte seria
        // una consulta mas para un dato que esta en pantalla.
        cuentaId: String(detalle.atencion.cuenta_id ?? ""),
        propietarioId: String(detalle.atencion.propietario_id ?? ""),
        pacienteId,
        origen: "atencion",
        atencionId: atencionId ?? null,
      });
      // EL AVISO LLEVA A LA CUENTA. Quien vende es el médico y quien
      // cobra está en el mostrador: sin el enlace, encontrar la cuenta
      // es buscarla por el nombre del cliente en otra pantalla.
      //
      // La cuenta la devuelve el servidor y no la sabíamos de antemano:
      // durante la atención abierta todavía no hay ninguna, y el
      // servidor reusa la que el cliente tenga o abre una.
      toast.exito(
        `«${r.nombre}» vendido. Vence el ${r.vence} y ya está en la cuenta.` +
          (r.leyenda ? ` ${r.leyenda}` : ""),
        r.cuentaId
          ? { etiqueta: "Ver la cuenta", alUsar: () => navegar(`/ventas/cobro/${r.cuentaId}`) }
          : undefined
      );
      setPanel(null);
      setPlantillaElegida("");
      await cargar(atencionId as string);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo vender el paquete.");
    } finally {
      setOcupado(false);
    }
  };

  const cargar = useCallback(async (id: string) => {
    const d = await atencionApi.detalle(id);
    setDetalle(d);
    // Las coberturas cambian cada vez que se agrega o se quita un ítem,
    // así que se piden acá y no una sola vez al montar.
    expedienteApi
      .paquetesDeLaAtencion(id)
      .then((r) => setCoberturas(r.items))
      .catch(() => setCoberturas([]));
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [p, s] = await Promise.all([
          atencionApi.tiposDeConsulta(),
          inventarioApi.servicios(),
        ]);
        if (!vivo) return;
        setTiposDeConsulta(p.tipos);
        setServicios(s.servicios as typeof servicios);
      } catch {
        /* el catálogo vacío no impide escribir la nota */
      }
      // UNA SOLA LLAMADA (defecto 1.1 de la revisión del 2026-11-27).
      //
      // Acá había un bucle que pedía la lista de productos y después
      // **el detalle de cada uno, de a uno y esperando cada respuesta**:
      // con los 897 productos de una clínica real eran 101 solicitudes
      // autenticadas en serie, cada una abriendo su transacción. La
      // pestaña de la atención quedaba inutilizable durante varios
      // segundos y, con la latencia de un servidor de verdad, mucho más.
      //
      // `GET /expediente/catalogo-clínico` ya devolvía exactamente esto
      // —presentación, precio y lotes con existencia— en una consulta,
      // y es el mismo endpoint que usan las acciones de la atención: así
      // la lista del buscador y la de cada acción no pueden discrepar.
      try {
        const r = await atencionApi.catalogoClinico();
        if (!vivo) return;
        setPresentaciones(
          r.productos.map((pr: ProductoClinico) => ({
            id: pr.presentacionId,
            nombre: pr.presentacion,
            producto: pr.nombre,
            productoId: pr.productoId,
            precio: pr.precio === null ? null : String(pr.precio),
            codigo: pr.codigo,
            codigoBarras: pr.codigoBarras,
            principioActivo: pr.principioActivo,
            // La existencia es la de sus lotes con stock, que es lo que
            // se puede dispensar hoy.
            existencia: pr.lotes.reduce((t: number, l) => t + Number(l.cantidad), 0),
            unidad: "",
          }))
        );
      } catch {
        /* el catálogo vacío no impide escribir la nota */
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  // ¿Hay una atención en curso de este paciente? Es lo primero que el
  // médico necesita saber al entrar: si ya hay una empezada, sigue en
  // esa. Dos atenciones en borrador del mismo paciente serían dos
  // mitades de la misma visita.
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    atencionApi
      .enCurso(pacienteId)
      .then((r) => {
        if (!vivo) return;
        setAtencionId(r.atencionId);
        setDetalle(r.detalle);
      })
      .catch(() => {
        if (vivo) setAtencionId(null);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
  }, [pacienteId]);

  const descargarExamen = async () => {
    if (!atencionId) return;
    try {
      const { blob } = await atencionApi.examenPdf(atencionId);
      guardarComoArchivo(blob, `examen-${pacienteNombre}.pdf`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // --- Atajos ---------------------------------------------------------
  useEffect(() => {
    // LOS ATAJOS SON Alt + letra, NO las teclas de funcion que pedia el
    // prompt. El motivo es que no alcanzan: de F1 a F12, el navegador
    // ya usa F1 (ayuda), F3 (buscar), F5 (recargar), F7 (cursor de
    // texto en Firefox), F10 (barra de menu), F11 (pantalla completa) y
    // F12 (herramientas). Quedan cinco libres y hacen falta siete.
    //
    // Se podia hacer un remiendo —algunas de funcion y otras con Alt—
    // pero un juego de atajos a medias es peor que uno distinto y
    // consistente: nadie recuerda cual es de cada clase. Queda dicho en
    // el informe, que es lo que el prompt pide cuando un atajo esta
    // ocupado.
    const atajo = (e: KeyboardEvent) => {
      if (!atencionId || !esMedico) return;
      if (e.key === "Escape") {
        setPanel(null);
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const destino: Record<string, typeof panel> = {
        s: "servicio",
        p: "producto",
        v: "vacuna",
        d: "desparasitacion",
        l: "limpieza_dental",
        r: "receta",
        e: "estudio",
        c: "cerrar",
      };
      const elegido = destino[e.key.toLowerCase()];
      if (!elegido) return;
      e.preventDefault();
      setPanel(elegido);
      if (elegido === "producto") setTimeout(() => refBusqueda.current?.focus(), 50);
    };
    window.addEventListener("keydown", atajo);
    return () => window.removeEventListener("keydown", atajo);
  }, [atencionId, esMedico]);

  // --- Acciones -------------------------------------------------------
  const abrir = async () => {
    setOcupado(true);
    try {
      const r = await atencionApi.abrir({ pacienteId, tipoConsulta });
      setAtencionId(r.atencion.id);
      await cargar(r.atencion.id);
      toast.exito(
        r.atencion.creada
          ? "Atención abierta. La cita se creó sola."
          : "Sigue en la atención que ya estaba abierta."
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const marcar = async (sistema: string, estado: string, nota?: string | null) => {
    if (!atencionId) return;
    setDetalle((d) =>
      d
        ? {
            ...d,
            sistemas: d.sistemas.map((s) =>
              s.sistema === sistema
                ? { ...s, estado: estado as SistemaExaminado["estado"], nota: nota ?? null }
                : s
            ),
          }
        : d
    );
    try {
      await atencionApi.marcarSistema(atencionId, sistema, estado, nota);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // TODO NORMAL: marca de una vez lo que sigue sin evaluar. No toca lo
  // que el medico ya marco —ni los anormales ni los normales— porque
  // "todo normal" quiere decir "lo que no mire estaba bien", no "borra
  // lo que escribi".
  const todoNormal = async () => {
    if (!atencionId || !detalle) return;
    const pendientes = detalle.sistemas.filter((s) => s.estado === "no_evaluado");
    if (pendientes.length === 0) return;
    setOcupado(true);
    try {
      for (const s of pendientes) {
        await atencionApi.marcarSistema(atencionId, s.sistema, "normal", null);
      }
      setDetalle((d) =>
        d
          ? {
              ...d,
              sistemas: d.sistemas.map((s) =>
                s.estado === "no_evaluado" ? { ...s, estado: "normal" as const, nota: null } : s
              ),
            }
          : d
      );
      toast.exito(`${plural(pendientes.length, "sistema", "sistemas")} sin evaluar: marcados normales.`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const agregarServicio = async (servicioId: string) => {
    if (!atencionId) return;
    setOcupado(true);
    try {
      const r = await atencionApi.agregarItem(atencionId, {
        tipo: "servicio",
        servicioId,
        cantidad: Number(cantidad.replace(",", ".")) || 1,
      });
      toast.exito(`${r.descripcion} · ${formatearMonto(r.total)}`);
      await cargar(atencionId);
      setPanel(null);
      setCantidad("1");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const elegirPresentacion = async (p: PresentacionElegible) => {
    setElegido(p);
    setLoteId("");
    setAvisos([]);
    try {
      const [d, a] = await Promise.all([
        inventarioApi.producto(p.productoId),
        atencionApi.avisosReceta(pacienteId, p.id),
      ]);
      setLotes(
        (d.lotes ?? [])
          .filter((l) => Number(l.cantidad) > 0)
          .map((l) => ({
            id: l.id,
            numero: l.numero,
            vencimiento: l.vencimiento,
            cantidad: l.cantidad,
          }))
      );
      setAvisos(a.avisos);
    } catch {
      setLotes([]);
    }
  };

  const agregarProducto = async () => {
    if (!atencionId || !elegido) return;
    setOcupado(true);
    try {
      // Esta accion es la de PRODUCTO, y nada mas. La vacuna, la
      // desparasitacion y la receta tienen la suya: el tipo ya no se
      // elige en una casilla escondida (prompt 07c, seccion 1).
      const r = await atencionApi.agregarItem(atencionId, {
        tipo: "producto",
        presentacionId: elegido.id,
        loteId: loteId || undefined,
        cantidad: Number(cantidad.replace(",", ".")) || 1,
        dispensadoAqui,
      });
      toast.exito(`${r.descripcion} · ${formatearMonto(r.total)}`);
      await cargar(atencionId);
      setPanel(null);
      setElegido(null);
      setBusqueda("");
      setCantidad("1");
      setDispensadoAqui(true);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async (item: ItemAtencion) => {
    if (!atencionId) return;
    try {
      await atencionApi.quitarItem(atencionId, item.id);
      await cargar(atencionId);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const guardarDiagnostico = async () => {
    if (!atencionId || !diagTexto.trim()) return;
    setOcupado(true);
    try {
      await atencionApi.agregarDiagnostico(atencionId, {
        tipo: diagTipo,
        descripcion: diagTexto.trim(),
        aLaListaDeProblemas: diagAProblemas,
      });
      await cargar(atencionId);
      setDiagTexto("");
      setDiagAProblemas(false);
      setPanel(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const cerrar = async () => {
    if (!atencionId) return;
    setOcupado(true);
    try {
      // Lo pendiente del guardado automático primero: cerrar con una
      // nota que todavía no llegó al servidor la perdería.
      await autoguardado.vaciarPendientes();
      const r = await atencionApi.cerrar(atencionId);
      setPanel(null);
      onCerrada?.();

      // LO QUE FALTÓ, DICHO AL CERRAR (17/12). Va en un aviso aparte y no
      // mezclado con el de la cuenta: son dos cosas distintas --qué pasó
      // con la plata y qué quedó sin llenar-- y juntarlas en una frase
      // dejaba la segunda invisible. El texto es el del servidor, sin
      // redactarlo de nuevo acá: si un día cambia la regla, cambia en un
      // solo lugar.
      if (r.faltantes.length > 0) {
        toast.aviso(
          `${r.faltantes.join(" ")} La consulta queda marcada para revisar.`
        );
      }

      // DE LA ATENCIÓN A LA CAJA, sin dejar a nadie a mitad de camino
      // (2026-11-27). Antes la pantalla decidía con `r.cargos`, que es
      // lo que ESTE cierre creó. Si la atención ya estaba cerrada —el
      // reintento después de un corte, el caso Kira— eso vale cero, y
      // la pantalla decía «no había nada que cobrar» y se quedaba ahí,
      // con ₡59 500 esperando en la cuenta. Ahora decide con lo que
      // hay en la cuenta.
      if (r.cargosEnLaCuenta > 0) {
        toast.exito(
          r.yaEstabaCerrada
            ? `Esta atención ya estaba cerrada. Su cuenta #${r.cuentaNumero} tiene ${formatearMonto(r.totalPendiente)} sin cobrar.`
            : `Atención cerrada. Cuenta #${r.cuentaNumero} en caja por ${formatearMonto(r.totalPendiente)}.`
        );
        navegar(`/ventas/cobro/${r.cuentaId}`);
      } else {
        toast.exito(
          r.yaEstabaCerrada
            ? "Esta atención ya estaba cerrada y su cuenta no tiene nada pendiente."
            : "Atención cerrada y firmada. No había nada que cobrar."
        );
        await cargar(atencionId);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const coincidencias = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (q.length < 2) return [];
    return presentaciones
      .filter((p) => p.producto.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q))
      .slice(0, 8);
  }, [busqueda, presentaciones]);

  const a = detalle?.atencion as Record<string, string | number | null> | undefined;
  const cerrada = a?.estado === "cerrada";

  // --- Guardado automático (anexo 07-03, A4) --------------------------
  //
  // La lógica vive en `useAutoguardadoAtencion`: re-encola lo que no se
  // pudo subir, guarda un borrador local por si se cierra la pestaña,
  // reintenta al volver la conexión y manda la versión para que dos
  // sesiones no se pisen.
  const autoguardado = useAutoguardadoAtencion({
    atencionId,
    personaId: usuario?.userId ?? "",
    version: Number(a?.version ?? 0),
    onGuardado: (version) =>
      setDetalle((d) => (d ? { ...d, atencion: { ...d.atencion, version } } : d)),
    onCampoLocal: (campo, valor) =>
      setDetalle((d) => (d ? { ...d, atencion: { ...d.atencion, [campo]: valor as string } } : d)),
  });
  const guardarCampo = autoguardado.guardarCampo;

  // LA EXCEPCIÓN DE LA REGLA §4.7, y por qué es una excepción: la
  // atención se guarda sola, así que preguntar «¿descartar los cambios?»
  // al salir sería mentir —no hay nada que descartar—. Lo que SÍ puede
  // perderse es un guardado que todavía no subió: sin conexión, con un
  // reintento en vuelo o con un conflicto sin resolver. Solo en esos
  // tres casos se avisa.
  //
  // Y EL INFORME PARA EL CLIENTE, que NO se guarda solo: es un texto
  // aparte, con su propio botón, y el autoguardado de la atención no
  // sabe nada de él. El panel lo avisa desde abajo porque el router
  // admite un solo bloqueo por ruta y este es el que lo tiene.
  const [informeSinGuardar, setInformeSinGuardar] = useState(false);
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({
    hayCambios:
      ["pendiente", "guardando", "sin_conexion", "error", "conflicto", "rechazado"].includes(
        autoguardado.estado.tipo
      ) || informeSinGuardar,
    queSePierde:
      autoguardado.estado.tipo === "sin_conexion"
        ? "Lo último que escribiste todavía no se subió: no hay conexión. Si sale ahora se pierde."
        : autoguardado.estado.tipo === "rechazado"
          ? "Hay un campo que no se pudo guardar --un número mal escrito--. Si sale ahora, ese campo se pierde."
          : autoguardado.estado.tipo === "conflicto"
          ? "Hay un conflicto con otra sesión sin resolver. Si sale ahora, lo tuyo se pierde."
          : informeSinGuardar
            ? "El resumen para el cliente está escrito y sin guardar. Si sale ahora se pierde."
            : "Lo último que escribiste todavía se está guardando. Espere un segundo.",
  });

  // --- Quién tiene la atención abierta (anexo 07-03, A4) --------------
  //
  // Late cada 30 s, la mitad del vencimiento del servidor (2 min): si
  // una pasada se pierde, la siguiente todavía llega a tiempo.
  const [tomadaPor, setTomadaPor] = useState<{ nombre: string | null; desde: string | null } | null>(
    null
  );
  useEffect(() => {
    if (!atencionId || cerrada) return;
    let vivo = true;
    const latir = () => {
      atencionApi
        .latido(atencionId)
        .then((r) => {
          if (!vivo) return;
          setTomadaPor(r.mio ? null : { nombre: r.porNombre, desde: r.desde });
        })
        // Que falle el latido no puede impedir trabajar: el bloqueo es
        // una ayuda, y la protección real es la versión del guardado.
        .catch(() => undefined);
    };
    latir();
    const t = window.setInterval(latir, 30_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
      void atencionApi.soltarAtencion(atencionId).catch(() => undefined);
    };
  }, [atencionId, cerrada]);

  // Lo que quedó sin subir en este dispositivo de una sesión anterior.
  const [borradorLocal, setBorradorLocal] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    if (!atencionId || !usuario?.userId) return;
    setBorradorLocal(leerBorradorLocal(atencionId, usuario.userId));
  }, [atencionId, usuario?.userId]);

  // --- Vistas ---------------------------------------------------------
  //
  // LOS RETORNOS VAN DESPUÉS DE TODOS LOS HOOKS, SIEMPRE (defecto del
  // 2026-11-27). Este `if (cargando)` estaba arriba, antes del
  // autoguardado y del latido, así que el primer render de la ficha
  // llamaba tres hooks menos que el segundo y React tiraba «Rendered
  // more hooks than during the previous render»: la pantalla entera
  // quedaba en blanco. La regla `react-hooks/rules-of-hooks` está
  // activada como error en el build para que no vuelva a pasar.
  if (cargando) return <LoadingState forma="tarjetas" cantidad={2} />;

  if (!atencionId || !detalle) {
    return (
      <Card className="mt-4">
        <CardTitle>No hay ninguna atención abierta</CardTitle>
        <CardDescription>
          Una atención es el registro de una visita: lo que el dueño cuenta, lo que el examen
          encuentra, la evaluación y el plan. Al cerrarla, lo realizado pasa a la cuenta del
          cliente en caja y el inventario se descarga.
        </CardDescription>
        {esMedico ? (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="w-72">
              <Select
                label="Tipo de consulta"
                value={tipoConsulta}
                onChange={(e) => setTipoConsulta(e.target.value)}
                options={tiposDeConsulta.map((t) => ({
                  value: t.tipo_consulta,
                  label: t.nombre,
                }))}
              />
            </div>
            <Button onClick={abrir} disabled={ocupado}>
              <Icono nombre="agregar" className="mr-1 h-4 w-4" />
              Registrar atención de {pacienteNombre}
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-text-muted">
            Una atención la registra un médico: es contenido clínico y lleva su firma.
          </p>
        )}
      </Card>
    );
  }

  // LAS ACCIONES, EN UN SOLO LUGAR. Las dibujan dos cosas —la
  // cuadrícula de la columna derecha y el menú de la barra de pantalla
  // angosta—, y si cada una tuviera su lista, agregar una acción
  // significaría acordarse de las dos. Ya pasó con los modales.
  const accionesClinicas: Array<{ etiqueta: string; atajo?: string; abrir: () => void }> = [
    { etiqueta: "Servicio", atajo: "Alt+S", abrir: () => setPanel("servicio") },
    {
      etiqueta: "Producto",
      atajo: "Alt+P",
      abrir: () => {
        setPanel("producto");
        setTimeout(() => refBusqueda.current?.focus(), 50);
      },
    },
    { etiqueta: "Vacuna", atajo: "Alt+V", abrir: () => setPanel("vacuna") },
    { etiqueta: "Desparasitación", atajo: "Alt+D", abrir: () => setPanel("desparasitacion") },
    // LA LIMPIEZA DENTAL no usa el panel de preventivos con inventario:
    // es un servicio, no un frasco con lote. Va por el mismo camino que
    // el registro sin producto, marcada como hecha HOY y acá.
    {
      etiqueta: "Limpieza dental",
      atajo: "Alt+L",
      abrir: () => setPanel("limpieza_dental"),
    },
    { etiqueta: "Receta", atajo: "Alt+R", abrir: () => setPanel("receta") },
    { etiqueta: "Laboratorio", atajo: "Alt+E", abrir: () => setPanel("estudio") },
    ...(puede("paquetes.vender") && (plantillasDePaquete.length > 0 || falloPlantillas)
      ? [{ etiqueta: "Vender un paquete", abrir: () => setPanel("paquete") }]
      : []),
    { etiqueta: "Adjuntar", abrir: () => setAdjuntando(true) },
    {
      etiqueta: "Presupuesto",
      abrir: () =>
        navegar(`/ventas/presupuestos/nuevo?paciente=${pacienteId}&atencion=${atencionId}`),
    },
  ];

  return (
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
      {dialogoSalida}
      {/* ------------------------------------------------ El registro */}
      <div className="space-y-4 lg:col-span-2">
        {/* «PARA LA APP DEL CLIENTE» (fase 2, punto 7), SOLO con la
            atención CERRADA. Antes de cerrar no hay nada que resumirle
            al dueño —el médico todavía está escribiendo— y ofrecer
            publicar un informe a mitad de la consulta es ofrecer
            publicar un borrador. Se dibuja solo si el módulo está
            encendido: lo decide el componente. */}
        {/* LA CONSULTA, PARA LEERLA (cola C, punto 15). Va PRIMERA
            cuando la atencion esta cerrada: quien abre una atencion
            firmada viene a leer que paso ese dia, no a recorrer el
            formulario con el que se escribio. Trae el PDF y la adenda.
            */}
        {cerrada && atencionId && (
          <PanelConsultaCerrada atencionId={atencionId} esMedico={esMedico} />
        )}
        {/* LA CONSULTA ANTERIOR, al abrir una nueva. El componente
            decide solo si corresponde: no se dibuja en la primera
            visita del paciente. */}
        {!cerrada && (
          <ConsultaAnterior pacienteId={pacienteId} atencionActualId={atencionId} />
        )}
        {cerrada && atencionId && (
          <PanelAppDelCliente
            pacienteId={pacienteId}
            atencionId={atencionId}
            onInformeSinGuardar={setInformeSinGuardar}
          />
        )}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>
                {cerrada ? "Atención cerrada" : "Atención en curso"}
                {a?.tipo_consulta ? ` · ${String(a.tipo_consulta).replace(/_/g, " ")}` : ""}
              </CardTitle>
              <CardDescription>
                {cerrada
                  ? `Firmada por ${a?.firmada_nombre ?? "—"}. Lo que ya se firmó no se edita: la corrección es una adenda.`
                  : "Alt+S servicio · Alt+P producto · Alt+V vacuna · Alt+D desparasitación · Alt+L limpieza dental · Alt+R receta · Alt+E laboratorio · Alt+C cerrar · se guarda solo"}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <IndicadorGuardado estado={autoguardado.estado} />
              {cerrada && <Badge variant="success">Firmada</Badge>}
            </div>
          </div>

          {/* INGRESO, SALIDA Y ESTANCIA (anexo del 07, A2). Va en la
              cabecera de la atencion y no en una pestaña aparte: es el
              dato de ESTA visita, y quien lo mira es el mismo que mira
              si ya esta firmada. */}
          {atencionId && (
            <IngresoYSalida
              atencionId={atencionId}
              ingresoEn={(a?.ingreso_en as string | null) ?? null}
              salidaEn={(a?.salida_en as string | null) ?? null}
              esEstancia={Boolean(a?.es_estancia)}
              estanciaMotivo={(a?.estancia_motivo as string | null) ?? null}
              esMedico={esMedico}
              onCambio={() => void cargar(atencionId)}
            />
          )}
        </Card>

        {/* ABRIR UN CASO DE VETLINE AI (#79) — EL LUGAR PRINCIPAL.
            Acá es donde el médico tiene el paciente difícil delante, y
            el caso nace con el motivo y los hallazgos de ESTA consulta
            ya cargados y ligado a ella. El componente decide solo si
            corresponde mostrarse. */}
        {!cerrada && (
          <AbrirCasoConIA pacienteId={pacienteId} onAbierto={() => void cargar(atencionId)} />
        )}

        {/* LA TIENE OTRA SESIÓN (anexo 07-03, A4). No se bloquea el
            teclado: se avisa y se desaconseja. El que pisa igual se
            choca con la versión del servidor y se entera ahí. */}
        {tomadaPor && (
          <Card>
            <p className="text-sm font-semibold text-warning">
              Esta atención la tiene abierta {tomadaPor.nombre ?? "otra persona"}
              {tomadaPor.desde ? ` desde las ${formatearHora(tomadaPor.desde, zonaHoraria)}` : ""}.
            </p>
            <p className="mt-1 text-sm text-text-muted">
              Si escriben los dos, el segundo en guardar va a tener que elegir qué queda. Conviene
              ponerse de acuerdo antes.
            </p>
          </Card>
        )}

        {/* EL CONFLICTO LO RESUELVE EL MÉDICO, no el sistema. */}
        {/* QUÉ CAMPO NO ENTRÓ, CON SU NOMBRE Y SU PORQUÉ — 17/12.
            El incidente de Paris: «3/5» en Condición corporal hacía
            rebotar el guardado entero y la evaluación nunca llegaba al
            expediente, sin una sola señal en pantalla. */}
        {autoguardado.estado.tipo === "rechazado" && (
          <div className="mb-3 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm font-semibold text-text-primary">
              Se guardó todo lo demás. Esto no:
            </p>
            <ul className="mt-1 space-y-0.5 text-sm text-text-secondary">
              {autoguardado.estado.rechazados.map((r) => (
                <li key={r.campo}>{r.porque}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-text-muted">
              Lo que escribió sigue en el campo: corríjalo y se guarda solo.
            </p>
          </div>
        )}

        {autoguardado.estado.tipo === "conflicto" && (
          <Card>
            <CardTitle>Otra sesión guardó cambios mientras usted escribía</CardTitle>
            <CardDescription>
              Lo que usted escribió no se perdió: está acá abajo sin guardar. Elija con qué se queda.
            </CardDescription>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  autoguardado.aceptarDelServidor();
                  if (atencionId) void cargar(atencionId);
                }}
              >
                Quedarme con lo del servidor
              </Button>
              <Button onClick={() => void autoguardado.reintentarPisando()}>
                Guardar lo mío encima
              </Button>
            </div>
          </Card>
        )}

        {/* LO QUE QUEDÓ SIN SUBIR EN ESTE DISPOSITIVO. */}
        {borradorLocal && Object.keys(borradorLocal).length > 0 && (
          <Card>
            <p className="text-sm font-semibold text-text-primary">
              Quedó texto sin guardar de una sesión anterior en esta computadora.
            </p>
            <p className="mt-1 text-sm text-text-muted">
              {Object.keys(borradorLocal).join(", ")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  for (const [campo, valor] of Object.entries(borradorLocal)) {
                    guardarCampo(campo, valor);
                  }
                  setBorradorLocal(null);
                }}
              >
                Recuperarlo
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (atencionId && usuario?.userId) borrarBorradorLocal(atencionId, usuario.userId);
                  setBorradorLocal(null);
                }}
              >
                Descartarlo
              </Button>
            </div>
          </Card>
        )}

        {/* EL DICTADO VA PRIMERO, antes de los campos: el flujo del
            07d fase 2 es dictar de corrido y despues revisar lo que la
            IA reparto. Si estuviera abajo, habria que bajar a buscarlo
            con el paciente encima de la mesa. */}
        {atencionId && (
          <DictadoConsulta
            atencionId={atencionId}
            cerrada={cerrada}
            esMedico={esMedico}
            onAplicado={() => void cargar(atencionId)}
          />
        )}

        <Card>
          <CardTitle>Subjetivo</CardTitle>
          <CardDescription>Lo que cuenta quien trae al paciente.</CardDescription>
          <div className="mt-3 space-y-3">
            {/*
              EL MISMO CATALOGO QUE EL TIPO DE CONSULTA. Era el reporte de
              Medicavet: el tipo salia de una lista y el motivo se escribia
              a mano, sin relacion con el catalogo `motivo_consulta` que la
              clinica edita en Administracion. Ahora los dos salen de ahi.

              SIGUE SIENDO TEXTO LIBRE. El motivo de una consulta casi
              nunca cabe en una palabra --«vomita desde el viernes y no
              come»-- y cerrarlo a una lista seria perder el dato clinico.
              El catalogo precarga; el medico sigue escribiendo.
            */}
            {!cerrada && esMedico && tiposDeConsulta.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tiposDeConsulta.map((t) => (
                  <button
                    key={t.tipo_consulta}
                    type="button"
                    className="rounded-full border border-black/10 px-2.5 py-1 text-xs text-text-primary hover:border-accent hover:text-primary-texto"
                    onClick={() => {
                      const actual = String(a?.motivo_consulta ?? "").trim();
                      guardarCampo(
                        "motivo_consulta",
                        actual === "" ? t.nombre : `${actual}. ${t.nombre}`
                      );
                    }}
                  >
                    {t.nombre}
                  </button>
                ))}
                {puedeAgregarMotivo && motivoNuevo === null && (
                  <button
                    type="button"
                    className="rounded-full border border-dashed border-black/20 px-2.5 py-1 text-xs text-text-muted hover:border-accent hover:text-primary-texto"
                    onClick={() => setMotivoNuevo("")}
                  >
                    + Agregar un motivo
                  </button>
                )}
              </div>
            )}
            {puedeAgregarMotivo && motivoNuevo !== null && (
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label="Motivo nuevo para la lista de la clínica"
                  value={motivoNuevo}
                  autoFocus
                  onChange={(e) => setMotivoNuevo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void agregarMotivoAlCatalogo();
                    }
                    if (e.key === "Escape") setMotivoNuevo(null);
                  }}
                  placeholder="Gastroenterología"
                />
                <Button
                  size="sm"
                  disabled={guardandoMotivo || !motivoNuevo.trim()}
                  onClick={() => void agregarMotivoAlCatalogo()}
                >
                  {guardandoMotivo ? "Agregando…" : "Agregar a la lista"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setMotivoNuevo(null)}>
                  Cancelar
                </Button>
              </div>
            )}
            <Campo
              etiqueta="Motivo de consulta"
              valor={a?.motivo_consulta}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("motivo_consulta", v)}
            />
            <Campo
              etiqueta="Anamnesis"
              valor={a?.anamnesis}
              filas={4}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("anamnesis", v)}
            />
          </div>
        </Card>

        <Card>
          <CardTitle>Objetivo</CardTitle>
          <CardDescription>Los signos y el examen por sistemas.</CardDescription>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <CampoNumerico
              etiqueta="Peso (kg)"
              valor={String(a?.peso ?? "")}
              regla={reglasNumericas["peso"]}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("peso", v)}
            />
            <CampoNumerico
              etiqueta="Temperatura (°C)"
              valor={String(a?.temperatura ?? "")}
              regla={reglasNumericas["temperatura"]}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("temperatura", v)}
            />
            <CampoNumerico
              etiqueta="Condición corporal (1–9)"
              valor={String(a?.condicion_corporal ?? "")}
              regla={reglasNumericas["condicion_corporal"]}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("condicion_corporal", v)}
            />
            <CampoNumerico
              etiqueta="FC (lpm)"
              valor={String(a?.frecuencia_cardiaca ?? "")}
              regla={reglasNumericas["frecuencia_cardiaca"]}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("frecuencia_cardiaca", v)}
            />
            <CampoNumerico
              etiqueta="FR (rpm)"
              valor={String(a?.frecuencia_respiratoria ?? "")}
              regla={reglasNumericas["frecuencia_respiratoria"]}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("frecuencia_respiratoria", v)}
            />
            <Input
              label="Mucosas"
              value={String(a?.mucosas ?? "")}
              disabled={cerrada || !esMedico}
              onChange={(e) => guardarCampo("mucosas", e.target.value || null)}
            />
          </div>

          {/* EL ESTADO SE VE (prompt 07c, seccion 5). Antes los tres
              estados se leian igual y la fila repetia "Sin evaluar" al
              lado del boton que ya lo decia. Ahora la TARJETA toma el
              color del estado, con su icono, asi que al recorrer el
              examen lo anormal salta a la vista y lo no evaluado se
              distingue de lo revisado.

              Los colores son los TOKENS DE ESTADO del sistema de
              diseno, que no son configurables por clinica: un hallazgo
              anormal tiene que leerse igual en todas. */}
          <div className="mt-4 space-y-2">
            {detalle.sistemas.map((s) => {
              const faltaDetalle = s.estado === "anormal" && !(s.nota ?? "").trim();
              return (
                <div
                  key={s.sistema}
                  className={[
                    "grid items-center gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_auto_1fr]",
                    s.estado === "anormal"
                      ? faltaDetalle
                        ? "border-error bg-error/10"
                        : "border-warning/40 bg-warning/10"
                      : s.estado === "normal"
                        ? "border-success/30 bg-success/5"
                        : "border-black/5",
                  ].join(" ")}
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium text-text-primary">
                    {s.estado === "normal" && (
                      <Icono nombre="check" tamano={14} className="text-success" />
                    )}
                    {s.estado === "anormal" && (
                      <Icono nombre="aviso" tamano={14} className="text-error" />
                    )}
                    {s.sistema}
                  </span>
                  <div className="flex gap-1">
                    {ESTADOS_SISTEMA.map((e) => (
                      <button
                        key={e.valor}
                        type="button"
                        disabled={cerrada || !esMedico}
                        aria-pressed={s.estado === e.valor}
                        onClick={() => marcar(s.sistema, e.valor, s.nota)}
                        className={[
                          "rounded-md border px-2 py-1 text-xs font-semibold transition-colors",
                          CLASES_ESTADO_SISTEMA[e.valor][
                            s.estado === e.valor ? "elegido" : "sinElegir"
                          ],
                        ].join(" ")}
                      >
                        {e.etiqueta}
                      </button>
                    ))}
                  </div>
                  {s.estado === "anormal" ? (
                    <div>
                      {/* El hallazgo tambien se dicta (prompt 07d): es el
                          campo que mas se escribe con el animal encima
                          de la mesa. */}
                      <CampoHallazgo
                        sistema={s.sistema}
                        valor={s.nota ?? ""}
                        deshabilitado={cerrada || !esMedico}
                        onCambio={(v) =>
                          setDetalle((d) =>
                            d
                              ? {
                                  ...d,
                                  sistemas: d.sistemas.map((x) =>
                                    x.sistema === s.sistema ? { ...x, nota: v } : x
                                  ),
                                }
                              : d
                          )
                        }
                        onConfirmar={() => marcar(s.sistema, "anormal", s.nota)}
                      />
                      {/* ESTO DECÍA «no se puede cerrar», Y NO ERA
                          CIERTO: las únicas dos reglas que bloquean el
                          cierre son la receta transcrita sin confirmar y
                          el controlado sin lote (`cerrarAtencion`). Un
                          sistema anormal sin describir cierra igual.
                          Una pantalla que inventa una regla es peor que
                          una que no avisa: el médico busca por qué no lo
                          deja y no hay por qué. */}
                      {faltaDetalle && (
                        <p className="mt-1 text-xs text-warning">
                          Marcado anormal sin describir el hallazgo. Cierra igual, pero el examen
                          va a decir «anormal, sin detallar».
                        </p>
                      )}
                    </div>
                  ) : (
                    /* El estado lo dice el control: no se repite en texto. */
                    <span />
                  )}
                </div>
              );
            })}
          </div>

          {/* SI LOS BOTONES ESTÁN APAGADOS, SE DICE POR QUÉ. Un botón
              deshabilitado que no explica nada se lee como un botón
              roto: se aprieta, no pasa nada, y la conclusión es que el
              sistema no guarda. */}
          {!cerrada && !esMedico && detalle.sistemas.length > 0 && (
            <p className="mt-2 text-xs text-text-muted">
              El examen lo marca quien atiende. Usted puede leerlo, no cambiarlo.
            </p>
          )}

          {/* EL RESUMEN EN VIVO y "Todo normal". Sin esto hay que contar
              trece filas a ojo para saber si falta mirar algo. */}
          {detalle.sistemas.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-3">
              <p className="text-sm text-text-muted">
                {[
                  plural(
                    detalle.sistemas.filter((x) => x.estado === "normal").length,
                    "normal",
                    "normales"
                  ),
                  plural(
                    detalle.sistemas.filter((x) => x.estado === "anormal").length,
                    "anormal",
                    "anormales"
                  ),
                  plural(
                    detalle.sistemas.filter((x) => x.estado === "no_evaluado").length,
                    "sin evaluar",
                    "sin evaluar"
                  ),
                ].join(" · ")}
              </p>
              <div className="flex flex-wrap gap-2">
                {/* EL EXAMEN EN PAPEL (anexo 07-03, A1): el dueño que lo
                    pide y el colega al que se deriva el paciente. Sale
                    con la marca de la clínica y en el orden de lectura
                    del examen: primero lo anormal. */}
                <Button variant="secondary" onClick={() => void descargarExamen()} disabled={ocupado}>
                  Examen en PDF
                </Button>
                {!cerrada && esMedico && (
                  <Button variant="secondary" onClick={() => void todoNormal()} disabled={ocupado}>
                    Todo normal
                  </Button>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Evaluación</CardTitle>
              <CardDescription>Diagnósticos presuntivos y definitivos.</CardDescription>
            </div>
            {!cerrada && esMedico && (
              <Button variant="secondary" onClick={() => setPanel("diagnostico")}>
                Agregar diagnóstico
              </Button>
            )}
          </div>
          <div className="mt-3 space-y-2">
            {detalle.diagnosticos.length === 0 && (
              <p className="text-sm text-text-muted">Todavía no hay diagnósticos.</p>
            )}
            {detalle.diagnosticos.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-lg border border-black/5 p-2 text-sm"
              >
                <span>{d.descripcion}</span>
                <span className="flex items-center gap-2">
                  <Badge variant={d.tipo === "definitivo" ? "success" : "neutral"}>{d.tipo}</Badge>
                  {d.problema_id && <Badge variant="warning">en la lista de problemas</Badge>}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <Campo
              // EL ANCLA A LA QUE LLEGA EL ENLACE DEL IMPEDIMENTO. El
              // nombre sale de `ANCLAS_DE_LA_ATENCION`, en el backend,
              // que es el mismo que el resumen de cierre devuelve:
              // escribirlo a mano a los dos lados es como se rompen los
              // enlaces sin que nadie se entere.
              id={ANCLAS_DE_LA_ATENCION.evaluacion}
              etiqueta="Evaluación"
              valor={a?.evaluacion}
              filas={4}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("evaluacion", v)}
            />
          </div>
        </Card>

        <Card>
          <CardTitle>Plan</CardTitle>
          <CardDescription>
            Tratamiento, indicaciones al cliente y el control recomendado. El control se agenda
            como una cita al cerrar, y de ahí sale su recordatorio.
          </CardDescription>
          <div className="mt-3 space-y-3">
            <Campo
              etiqueta="Tratamiento"
              valor={a?.plan_tratamiento}
              filas={3}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("plan_tratamiento", v)}
            />
            <Campo
              etiqueta="Indicaciones al cliente"
              valor={a?.indicaciones_cliente}
              filas={3}
              deshabilitado={cerrada || !esMedico}
              onCambio={(v) => guardarCampo("indicaciones_cliente", v)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm font-semibold text-text-primary">Control el</label>
                <input
                  type="date"
                  className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                  value={String(a?.control_fecha ?? "").slice(0, 10)}
                  disabled={cerrada || !esMedico}
                  onChange={(e) => guardarCampo("control_fecha", e.target.value || null)}
                />
              </div>
              <Input
                label="Motivo del control"
                value={String(a?.control_motivo ?? "")}
                disabled={cerrada || !esMedico}
                onChange={(e) => guardarCampo("control_motivo", e.target.value || null)}
              />
            </div>
          </div>
        </Card>
      </div>

      {/* --------------------------------------------- La cuenta viva
          FIJA Y CON DESPLAZAMIENTO PROPIO (ajuste del 2026-11-28).
          Bajando por el formulario —Subjetivo, Objetivo, el examen por
          sistemas— la columna derecha se iba hacia arriba y quedaba
          vacía: el total y «Cerrar la atención» desaparecían justo
          cuando el médico termina de escribir, que es cuando los
          necesita.

          `sticky` y no `fixed` porque tiene que seguir siendo una
          columna de la grilla: con `fixed` habría que calcular su ancho
          a mano y se rompería en cada breakpoint.

          `max-h` + el cuerpo con `overflow-y-auto` son lo que hace que
          el pie no se vaya: si lo cargado es largo, se desplaza LO
          CARGADO, no el panel. Por debajo de `lg` nada de esto aplica
          —el panel va abajo, en el flujo normal— y la barra fija del
          final cubre ese caso. */}
      <div className="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-hidden">
        <Card className="flex flex-col lg:max-h-[calc(100vh-2rem)]">
          {/* El título arriba y en una sola línea, y las acciones
              debajo. Antes compartían fila con `justify-between`, así
              que con diez botones «Lo realizado» se partía en dos. */}
          <CardTitle className="whitespace-nowrap">Lo realizado</CardTitle>
          <div className="mt-2">
            {/* UNA ACCION POR CADA COSA QUE EL MEDICO HACE (prompt 07c,
                seccion 1). Antes eran dos, y la vacuna, la
                desparasitacion y la receta estaban escondidas dentro de
                "Producto" detras de una casilla. */}
            {!cerrada && esMedico && (
              // DOS COLUMNAS, TODOS DEL MISMO ANCHO (ajuste del
              // 2026-11-28). Antes era `flex-wrap`, así que el ancho de
              // cada botón lo decidía el largo de su texto y la
              // cuadrícula quedaba dentada: «Desparasitación» ocupaba
              // una fila entera y «Receta» quedaba suelta al lado. Con
              // `grid-cols-2` el ojo encuentra cada acción en el mismo
              // lugar todas las veces.
              <div className="grid w-full grid-cols-2 gap-1.5">
                {accionesClinicas.map((ac) => (
                  <Button
                    key={ac.etiqueta}
                    variant="secondary"
                    className="w-full min-w-0 justify-between"
                    onClick={ac.abrir}
                  >
                    {/* `truncate` + `min-w-0` en el boton: con dos
                        columnas, «Desparasitación» con su «Alt+D» al lado
                        no entra, y sin esto el contenido se salia del
                        borde. Se recorta la palabra, no el atajo. */}
                    <span className="truncate">{ac.etiqueta}</span>
                    {ac.atajo && <Atajo>{ac.atajo}</Atajo>}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <CardDescription>
            Elegido del catálogo: así tiene precio, código fiscal y descarga de inventario.
          </CardDescription>

          {/* EL ÚNICO QUE SE DESPLAZA. Lo de arriba (título y acciones)
              y lo de abajo (total y cierre) quedan siempre a la vista. */}
          <div className="mt-3 space-y-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {detalle.items.length === 0 && (
              <p className="text-sm text-text-muted">Todavía no hay nada cargado.</p>
            )}
            {detalle.items.map((i) => (
              <div key={i.id} className="rounded-lg border border-black/5 p-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-text-primary">{i.descripcion}</p>
                    <p className="text-xs text-text-muted">
                      {i.cantidad} × {formatearMonto(i.precio_unitario)}
                      {!i.dispensado_aqui && " · lo compra afuera"}
                      {i.cobrado && " · ya está en la cuenta"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {i.dispensado_aqui ? formatearMonto(i.total) : "—"}
                    </p>
                    {!cerrada && esMedico && !i.cobrado && (
                      <button
                        type="button"
                        onClick={() => quitar(i)}
                        className="text-xs text-error hover:underline"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>

                {/* EL PAQUETE QUE CUBRE ESTE ÍTEM — prompt 15b, §A3.
                    ES UN BOTÓN Y NO UN AUTOMATISMO, igual que en la
                    caja: el cliente puede preferir pagar esta vez
                    aparte y guardarse la sesión. Y LO QUE SE DESCUENTA
                    PASA EN EL CIERRE, no acá: una sesión descontada por
                    una atención que después se descarta es una sesión
                    que el cliente perdió sin recibir nada. */}
                {!i.cobrado &&
                  (() => {
                    const c = coberturas.find((x) => x.itemId === i.id);
                    if (!c) return null;
                    const elegida = c.coberturas.find(
                      (x) => x.paqueteId === c.paqueteId && x.componenteId === c.componenteId
                    );
                    const primera = c.coberturas.find((x) => !x.bloqueo);
                    if (c.paqueteId) {
                      return (
                        <p className="mt-1 flex items-center justify-between gap-2 rounded bg-success/15 px-2 py-1 text-xs">
                          <span>
                            Sale del paquete
                            {elegida ? ` «${elegida.paqueteNombre}»` : ""}: al cerrar, esta línea
                            queda en ₡0.
                          </span>
                          <button
                            type="button"
                            className="hover:underline"
                            onClick={() =>
                              expedienteApi
                                .marcarItemConPaquete(atencionId as string, i.id, null)
                                .then(() => cargar(atencionId as string))
                                .catch((e) =>
                                  toast.error(
                                    e instanceof Error ? e.message : "No se pudo quitar."
                                  )
                                )
                            }
                          >
                            Cobrarlo aparte
                          </button>
                        </p>
                      );
                    }
                    if (!primera) {
                      // Hay paquete pero no se puede usar: el motivo se
                      // dice, no se esconde.
                      const b = c.coberturas[0];
                      return (
                        <p className="mt-1 rounded bg-warning/20 px-2 py-1 text-xs">
                          El paquete «{b.paqueteNombre}» cubre esto y no se puede usar ahora:{" "}
                          {b.bloqueo}
                        </p>
                      );
                    }
                    return (
                      <p className="mt-1 flex items-center justify-between gap-2 rounded bg-background px-2 py-1 text-xs">
                        <span>
                          El paquete «{primera.paqueteNombre}» lo cubre: quedan{" "}
                          {primera.disponible} y vence el {primera.venceEn}.
                        </span>
                        <button
                          type="button"
                          className="font-semibold text-primary hover:underline"
                          onClick={() =>
                            expedienteApi
                              .marcarItemConPaquete(atencionId as string, i.id, {
                                paqueteId: primera.paqueteId,
                                componenteId: primera.componenteId,
                              })
                              .then(() => cargar(atencionId as string))
                              .catch((e) =>
                                toast.error(e instanceof Error ? e.message : "No se pudo usar.")
                              )
                          }
                        >
                          Usar del paquete
                        </button>
                      </p>
                    );
                  })()}
              </div>
            ))}
          </div>

          {/* EL PIE, que no se desplaza: `flex-shrink-0` dentro de la
              columna flex. Es donde está el botón que cierra la
              atención, y tiene que estar siempre visible. */}
          <div className="mt-4 flex-shrink-0 border-t border-black/5 pt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold text-text-primary">Va en</span>
              <span className="text-xl font-bold text-primary">{formatearMonto(detalle.total)}</span>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              Sin impuesto: el IVA lo calcula la caja con la tarifa de cada ítem al cobrar.
            </p>
          </div>

          {!cerrada && esMedico && (
            <Button
              className="mt-4 w-full flex-shrink-0"
              onClick={() => setPanel("cerrar")}
              disabled={ocupado}
            >
              Cerrar la atención (F4)
            </Button>
          )}
          {cerrada && a?.cuenta_numero && (
            <Button
              className="mt-4 w-full"
              variant="secondary"
              onClick={() => navegar(`/ventas/cobro/${a.cuenta_id}`)}
            >
              Ver la cuenta #{a.cuenta_numero} en caja
            </Button>
          )}
        </Card>

        {/* CONTEXTO DEL PACIENTE (pedido del 2026-11-28). Debajo de lo
            cargado: lo primero que el médico tiene que ver en esta
            columna es lo que lleva hecho y cuánto va. En pantalla
            angosta se oculta —ahí la ficha del paciente está a un
            toque— para no empujar la barra de cierre fuera de la
            vista. */}
        <div className="hidden lg:block lg:flex-shrink-0 lg:overflow-y-auto">
          <ContextoDelPaciente pacienteId={pacienteId} encabezado={encabezado ?? null} />
        </div>
      </div>

      {/* LA BARRA DE PANTALLA ANGOSTA (ajuste del 2026-11-28). Por
          debajo de `lg` la columna derecha queda al final de una página
          larga, así que el total y el cierre se vuelven invisibles. Esta
          barra los trae al pie de la ventana, que es donde está el
          pulgar.

          Las acciones NO entran acá una por una: diez botones en el
          ancho de un teléfono son diez blancos de 30 px. Van detrás de
          un botón que abre el mismo menú, con el nombre y el atajo de
          cada una. */}
      {!cerrada && esMedico && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-surface p-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)] lg:hidden">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-text-muted">Va en</p>
              <p className="truncate text-lg font-bold text-primary">
                {formatearMonto(detalle.total)}
              </p>
            </div>
            <Button variant="secondary" onClick={() => setMenuAcciones(true)}>
              Acciones
            </Button>
            <Button onClick={() => setPanel("cerrar")} disabled={ocupado}>
              Cerrar
            </Button>
          </div>
        </div>
      )}

      {/* El menú de acciones de pantalla angosta: las mismas diez, con
          su atajo, en una lista que se puede tocar. */}
      <Modal
        open={menuAcciones}
        onClose={() => setMenuAcciones(false)}
        title="¿Qué le hizo al paciente?"
        description="Lo mismo que los botones de la columna derecha en pantalla grande."
      >
        <div className="grid gap-2">
          {accionesClinicas.map((ac) => (
            <Button
              key={ac.etiqueta}
              variant="secondary"
              className="w-full min-w-0 justify-between"
              onClick={() => {
                setMenuAcciones(false);
                ac.abrir();
              }}
            >
              <span className="truncate">{ac.etiqueta}</span>
              {ac.atajo && <Atajo>{ac.atajo}</Atajo>}
            </Button>
          ))}
        </div>
      </Modal>

      {/* Deja aire al final para que la barra fija no tape la última
          fila de lo cargado. */}
      {!cerrada && esMedico && <div className="h-24 lg:hidden" />}

      {/* ------------------------------------------------- Modales */}
      {/* VENDER UN PAQUETE, desde la atención (15b, A2). */}
      <Modal
        open={panel === "paquete"}
        onClose={() => {
          setPanel(null);
          setPlantillaElegida("");
        }}
        title="Vender un paquete"
        description="Queda en la cuenta de la atención, con su vigencia desde hoy. Las sesiones se usan en esta consulta o en las que vengan."
      >
        {falloPlantillas && (
          <div className="rounded-lg border border-error/40 bg-error/5 p-3 text-sm">
            <p className="font-semibold text-text-primary">
              No se pudo traer la lista de paquetes.
            </p>
            <p className="mt-1 text-text-muted">
              No quiere decir que la clínica no tenga: la consulta falló.
            </p>
            <Button
              variant="secondary"
              className="mt-2"
              onClick={() => cargarPlantillasDePaquete()}
            >
              Reintentar
            </Button>
          </div>
        )}

        <ul className="max-h-72 overflow-auto rounded-lg border border-black/10">
          {plantillasDePaquete.map((pl) => (
            <li key={pl.id}>
              <button
                type="button"
                onClick={() => setPlantillaElegida(pl.id)}
                className={[
                  "block w-full px-3 py-2 text-left text-sm hover:bg-black/5",
                  plantillaElegida === pl.id ? "bg-primary/10" : "",
                ].join(" ")}
              >
                <span className="font-medium">{pl.nombre}</span>
                <span className="block text-xs text-text-muted">
                  {pl.precio !== null ? formatearMonto(pl.precio) : "precio por descuento"} ·{" "}
                  {pl.categoria}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {/* NO SE PUDO COMPROBAR A QUIÉN SE LE PUEDE VENDER. Se dice, y
            el botón de abajo queda bloqueado: vender sin comprobarlo
            sería vender un paquete de gatos para un perro. */}
        {falloRestricciones && (
          <div className="mt-3 rounded-lg border border-error/40 bg-error/5 p-3 text-sm">
            <p className="font-semibold text-text-primary">
              No se pudo comprobar si este paquete es para este paciente.
            </p>
            <p className="mt-1 text-text-muted">
              Vuelva a elegir el paquete para reintentar. Mientras tanto no se puede vender: la
              especie, la edad y el peso los decide el servidor, no esta pantalla.
            </p>
          </div>
        )}

        {/* LOS MOTIVOS SON FRASES, no códigos: salen escritas para poder
            leérselas al dueño con el animal delante. */}
        {restriccionesPaquete.length > 0 && (
          <div className="mt-3 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
            <p className="font-semibold text-text-primary">
              A este paciente no se le puede vender:
            </p>
            <ul className="mt-1 list-disc pl-5 text-text-muted">
              {restriccionesPaquete.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPanel(null)}>
            Cancelar
          </Button>
          <Button
            onClick={venderPaquete}
            disabled={
              ocupado ||
              !plantillaElegida ||
              restriccionesPaquete.length > 0 ||
              falloRestricciones
            }
          >
            {ocupado ? "Vendiendo…" : "Vender y cargar a la cuenta"}
          </Button>
        </div>
      </Modal>

      <Modal
        open={panel === "servicio"}
        onClose={() => {
          setPanel(null);
          olvidarBusqueda("atencion:servicio");
        }}
        title="Agregar un servicio"
        description="Del catálogo de servicios de la clínica, con su línea de negocio y su precio."
      >
        {/* LA CANTIDAD ES UN CAMPO APARTE, con 1 por omisión. Antes era el
            ÚNICO campo del panel, así que lo primero que se veía al
            querer agregar un servicio era una casilla que decía
            «Cantidad» sobre una lista de 197 nombres sin buscador. */}
        <div className="w-32">
          <Input
            label="Cantidad"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
          />
        </div>
        <div className="mt-3">
          <SelectorBuscable
            etiqueta="Servicio"
            placeholder="rx, hemograma, castración, 8351000000000…"
            opciones={servicios.map((x) => ({
              id: x.id,
              nombre: x.nombre,
              detalle: `${formatearMonto(x.precio)}${x.linea_negocio ? ` · ${x.linea_negocio}` : ""}`,
              claves: [x.codigo, x.codigo_cabys],
              usos: x.usos,
            }))}
            recuerdo="atencion:servicio"
            onElegir={(o) => {
              olvidarBusqueda("atencion:servicio");
              void agregarServicio(o.id);
            }}
            vacio="Ningún servicio coincide. Revise el catálogo de la clínica."
          />
        </div>
      </Modal>

      <Modal
        open={panel === "producto"}
        onClose={() => {
          setPanel(null);
          setElegido(null);
          setAvisos([]);
          olvidarBusqueda("atencion:producto");
        }}
        title="Agregar un producto"
        description="Lo que se aplica o se vende y no es vacuna, desparasitación ni receta: cada una de esas tiene su propia acción."
        ancho="lg"
        footer={
          elegido && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setElegido(null)}>
                Elegir otro
              </Button>
              <Button onClick={agregarProducto} disabled={ocupado}>
                Agregar
              </Button>
            </div>
          )
        }
      >
        {!elegido ? (
          <>
            {/* EL MISMO SELECTOR QUE EL SERVICIO. Acá ya había un
                buscador, pero propio: exigía dos letras antes de mostrar
                nada, no toleraba tildes, no se movía con las flechas y
                cortaba en ocho resultados sin decirlo. Seis copias de la
                misma lista con seis comportamientos distintos es lo que
                hace que una esté bien y las otras no. */}
            <SelectorBuscable
              etiqueta="Producto"
              placeholder="vacuna, amoxicilina, 7501234…"
              opciones={presentaciones.map((p) => ({
                id: p.id,
                nombre: `${p.producto} — ${p.nombre}`,
                detalle: `${p.precio ? formatearMonto(p.precio) : "sin precio"} · hay ${p.existencia} ${p.unidad}`,
                claves: [p.codigo, p.codigoBarras, p.principioActivo],
                nota: p.existencia <= 0 ? "sin existencia" : null,
              }))}
              recuerdo="atencion:producto"
              onElegir={(o) => {
                olvidarBusqueda("atencion:producto");
                const p = presentaciones.find((x) => x.id === o.id);
                if (p) void elegirPresentacion(p);
              }}
              vacio="Ningún producto coincide. Revise el inventario."
            />
          </>
        ) : (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-text-primary">
              {elegido.producto} — {elegido.nombre}
            </p>

            {avisos.length > 0 && (
              <div className="rounded-lg border border-error/30 bg-error/10 p-3">
                <p className="text-sm font-semibold text-error">
                  Este paciente tiene una alergia registrada
                </p>
                <ul className="mt-1 space-y-1 text-xs text-error">
                  {avisos.map((av, i) => (
                    <li key={i}>
                      Coincide por {av.porque} · {av.severidad}
                      {av.detalle ? ` · ${av.detalle}` : ""}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-text-muted">
                  Se puede agregar igual —puede haber una razón clínica—, pero queda dicho.
                </p>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Cantidad"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
              <Select
                label="Lote"
                value={loteId}
                onChange={(e) => setLoteId(e.target.value)}
                options={[
                  { value: "", label: "El que venza primero (FEFO)" },
                  ...lotes.map((l) => ({
                    value: l.id,
                    label: `${l.numero}${l.vencimiento ? ` · vence ${String(l.vencimiento).slice(0, 10)}` : ""} · ${l.cantidad}`,
                  })),
                ]}
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-text-muted">
              <input
                type="checkbox"
                checked={dispensadoAqui}
                onChange={(e) => setDispensadoAqui(e.target.checked)}
                className="h-4 w-4 rounded border-black/20"
              />
              Se dispensa en la clínica (si no, el cliente lo compra afuera: no se cobra ni
              descuenta stock)
            </label>
          </div>
        )}
      </Modal>

      <Modal
        open={panel === "diagnostico"}
        onClose={() => setPanel(null)}
        title="Agregar un diagnóstico"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPanel(null)}>
              Cancelar
            </Button>
            <Button onClick={guardarDiagnostico} disabled={ocupado || !diagTexto.trim()}>
              Agregar
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Select
            label="Tipo"
            value={diagTipo}
            onChange={(e) => setDiagTipo(e.target.value as "presuntivo" | "definitivo")}
            options={[
              { value: "presuntivo", label: "Presuntivo" },
              { value: "definitivo", label: "Definitivo" },
            ]}
          />
          <Input
            label="Diagnóstico"
            value={diagTexto}
            onChange={(e) => setDiagTexto(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-text-muted">
            <input
              type="checkbox"
              checked={diagAProblemas}
              onChange={(e) => setDiagAProblemas(e.target.checked)}
              className="h-4 w-4 rounded border-black/20"
            />
            Agregarlo a la lista de problemas del paciente (es del paciente, no solo de esta visita)
          </label>
        </div>
      </Modal>

      {atencionId && (
        <>
          <ModalPreventivo
            abierto={panel === "vacuna"}
            tipo="vacunacion"
            atencionId={atencionId}
            pacienteEspecie={pacienteEspecie ?? ""}
            onCerrar={() => setPanel(null)}
            onAgregado={() => atencionId && void cargar(atencionId)}
          />
          <ModalPreventivo
            abierto={panel === "desparasitacion"}
            tipo="desparasitacion"
            atencionId={atencionId}
            pacienteEspecie={pacienteEspecie ?? ""}
            onCerrar={() => setPanel(null)}
            onAgregado={() => atencionId && void cargar(atencionId)}
          />
          {/* LA LIMPIEZA DENTAL (Alt+L). Reusa el registro sin producto
              de inventario —una limpieza es un servicio, no un frasco con
              lote— abierto como «hecha hoy», que es lo que la marca como
              hecha acá y no como una cartilla de otra clínica. */}
          <ModalHistorico
            abierto={panel === "limpieza_dental"}
            tipo="limpieza_dental"
            pacienteId={pacienteId}
            hechaHoy
            onCerrar={() => setPanel(null)}
            onRegistrado={() => {
              setPanel(null);
              if (atencionId) void cargar(atencionId);
            }}
          />
          <PanelReceta
            abierto={panel === "receta"}
            atencionId={atencionId}
            pacienteId={pacienteId}
            onCerrar={() => setPanel(null)}
            onCambio={() => atencionId && void cargar(atencionId)}
          />
          <ModalLaboratorio
            abierto={panel === "estudio"}
            atencionId={atencionId}
            servicios={servicios.map((x) => ({
              id: x.id,
              nombre: x.nombre,
              precio: x.precio === null ? null : Number(x.precio),
            }))}
            onCerrar={() => setPanel(null)}
            onRegistrado={() => atencionId && void cargar(atencionId)}
          />
        </>
      )}

      <Modal
        open={panel === "cerrar"}
        onClose={() => setPanel(null)}
        title="Cerrar la atención"
        description="Pasa todo junto o no pasa nada."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPanel(null)}>
              Seguir editando
            </Button>
            {/*
              QUIEN NO ES MEDICO NO FIRMA (15/12). El boton se deshabilita
              acá, no se esconde: el modal es donde se lee POR QUE, y un
              boton que desaparece deja la pregunta sin contestar. La
              frase la pone el servidor, en los impedimentos, para que
              sea la misma que se guarda si alguien igual lo intenta.

              EL BOTON QUE ABRE ESTE MODAL en la barra compacta NO estaba
              limitado a medicos —el de la columna derecha sí—, asi que
              una asistente llegaba hasta acá y recien al confirmar se
              enteraba. Ahora se entera antes de apretar.
            */}
            <Button onClick={cerrar} disabled={ocupado || !esMedico}>
              {ocupado ? "Cerrando…" : "Cerrar y firmar"}
            </Button>
          </div>
        }
      >
        {/* LO QUE VA A PASAR, con nombre y monto (prompt 07c, seccion
            6). Antes era una lista de frases generales —"el inventario
            se descarga por lote"— que no decia QUE sale ni por cual
            lote. Ahora lo dice, leido del servidor. */}
        {panel === "cerrar" && atencionId && <ResumenDelCierre atencionId={atencionId} />}

        {/* QUÉ QUEDA SIN MIRAR, Y NO BLOQUEA.
            Hasta el 9 de diciembre el examen no decía nada al cerrar: el
            contador «3 sin evaluar» estaba arriba, fuera de la vista, y
            el único aviso que aparecía afirmaba una regla que no existe.
            Acá se nombran los sistemas, porque «faltan 3» obliga a
            volver a contar trece filas para saber cuáles. */}
        {panel === "cerrar" && detalle && (() => {
          const sinEvaluar = detalle.sistemas.filter((x) => x.estado === "no_evaluado");
          const sinDetallar = detalle.sistemas.filter(
            (x) => x.estado === "anormal" && !(x.nota ?? "").trim()
          );
          if (sinEvaluar.length === 0 && sinDetallar.length === 0) return null;
          return (
            <div className="mt-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
              <p className="text-sm font-semibold text-text-primary">
                El examen queda incompleto, y cierra igual
              </p>
              {sinEvaluar.length > 0 && (
                <p className="mt-1 text-xs text-text-muted">
                  <strong>Sin evaluar:</strong> {sinEvaluar.map((x) => x.sistema).join(", ")}. En el
                  examen van a figurar así, que es lo correcto: decir que no se miró no es lo mismo
                  que decir que estaba bien.
                </p>
              )}
              {sinDetallar.length > 0 && (
                <p className="mt-1 text-xs text-text-muted">
                  <strong>Anormales sin describir:</strong>{" "}
                  {sinDetallar.map((x) => x.sistema).join(", ")}.
                </p>
              )}
              {sinEvaluar.length > 0 && esMedico && (
                <button
                  type="button"
                  className="mt-2 text-xs font-semibold text-accent hover:underline"
                  disabled={ocupado}
                  onClick={() => void todoNormal()}
                >
                  Marcar {plural(sinEvaluar.length, "el que falta", "los que faltan")} como normal
                </button>
              )}
            </div>
          );
        })()}
        <p className="mt-3 text-sm text-text-primary">
          Después de firmar no se edita: la corrección es una adenda. Pasa todo junto o no pasa
          nada.
        </p>
      </Modal>

      {/* ADJUNTAR, ligado a esta atención. Reusa el mismo componente de
          la pestaña del expediente: dos cargadores serían dos juegos de
          reglas de tipo y tamaño. */}
      <Modal
        open={adjuntando}
        onClose={() => setAdjuntando(false)}
        title="Adjuntar a esta atención"
        description="Lo que subas queda ligado a la consulta de hoy y aparece en la historia del paciente."
        ancho="xl"
      >
        <DocumentosDelPaciente
          pacienteId={pacienteId}
          atencionId={atencionId}
          onCambio={() => void cargar(atencionId!)}
        />
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------
// Un campo de texto que se guarda solo. Está acá y no en el sistema de
// diseño porque el guardado con retardo es de esta pantalla: en un
// formulario normal, guardar al tipear sería peor.
// ---------------------------------------------------------------------
/**
 * El hallazgo de un sistema anormal, con su micrófono.
 *
 * Es un componente aparte y no un `Campo` porque la fila del examen es
 * compacta: acá la etiqueta ya la pone el nombre del sistema y el campo
 * va sin título propio.
 */
function CampoHallazgo({
  sistema,
  valor,
  deshabilitado,
  onCambio,
  onConfirmar,
}: {
  sistema: string;
  valor: string;
  deshabilitado?: boolean;
  onCambio: (v: string) => void;
  onConfirmar: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const valorRef = useRef(valor);
  valorRef.current = valor;
  const dictado = useDictado(
    () => valorRef.current,
    onCambio,
    ref as React.RefObject<HTMLElement>
  );

  return (
    <div className="flex items-center gap-1">
      <input
        ref={ref}
        className="min-h-11 w-full rounded-lg border border-black/10 bg-surface px-3 text-sm disabled:opacity-60"
        placeholder="Qué se encontró (obligatorio)"
        value={valor}
        disabled={deshabilitado}
        onChange={(e) => onCambio(e.target.value)}
        onBlur={onConfirmar}
      />
      {!deshabilitado && (
        <BotonDictado
          grabando={dictado.grabando}
          soportado={dictado.soportado}
          onAlternar={dictado.alternar}
          etiquetaCampo={`el hallazgo de ${sistema.toLowerCase()}`}
        />
      )}
      {dictado.grabando && <IndicadorMicrofono campo={`Hallazgo · ${sistema}`} />}
    </div>
  );
}

/** El atajo, al lado de su acción. Visible, que es como se aprende. */
/**
 * La tecla del atajo, al lado de la etiqueta del boton.
 *
 * `shrink-0` NO SOBRA. Los botones de acciones viven en un
 * `grid-cols-2` con `justify-between`, y «Desparatisación» + «Alt+D» no
 * entran en media columna: sin esto, lo que se desbordaba era el atajo y
 * se salia del borde del boton. Lo que tiene que ceder es la etiqueta
 * --que se recorta-- y nunca la tecla, que es el dato que no se adivina.
 */
function Atajo({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="ml-1.5 shrink-0 rounded border border-current/30 px-1 text-[10px] font-normal opacity-70">
      {children}
    </kbd>
  );
}

function Campo({
  etiqueta,
  valor,
  filas = 1,
  deshabilitado,
  onCambio,
  id,
}: {
  etiqueta: string;
  valor: string | number | null | undefined;
  filas?: number;
  deshabilitado?: boolean;
  onCambio: (v: string) => void;
  /**
   * EL ID VA EN EL CONTROL, NO EN LA CAJA DE AFUERA.
   *
   * Es lo que permite que un impedimento del resumen de cierre traiga un
   * enlace que lleve hasta acá Y DEJE EL CURSOR ADENTRO. Si el id
   * estuviera en el `div`, `focus()` no haría nada: un div no recibe el
   * cursor, y la persona llegaría al lugar correcto para tener que
   * hacer un clic más.
   */
  id?: string;
}) {
  const [texto, setTexto] = useState(String(valor ?? ""));
  const refCampo = useRef<HTMLTextAreaElement | HTMLInputElement>(null);
  useEffect(() => {
    setTexto(String(valor ?? ""));
    // Solo cuando cambia desde afuera (carga o plantilla): mientras se
    // tipea, el estado local manda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deshabilitado]);

  // DICTADO (prompt 07d, fase 1). `textoRef` y no `texto` a secas: el
  // hook pregunta el valor actual cuando se toca el microfono, y con la
  // variable capturada se quedaria con el de cuando se monto el
  // componente, borrando lo que el medico escribio despues.
  const textoRef = useRef(texto);
  textoRef.current = texto;
  const escribir = (v: string) => {
    setTexto(v);
    onCambio(v);
  };
  const dictado = useDictado(
    () => textoRef.current,
    escribir,
    refCampo as React.RefObject<HTMLElement>
  );

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-semibold text-text-primary">{etiqueta}</label>
        {!deshabilitado && (
          <BotonDictado
            grabando={dictado.grabando}
            soportado={dictado.soportado}
            onAlternar={dictado.alternar}
            etiquetaCampo={etiqueta.toLowerCase()}
          />
        )}
      </div>
      {dictado.aviso && <p className="text-xs text-error">{dictado.aviso}</p>}
      {dictado.grabando && <IndicadorMicrofono campo={etiqueta} />}
      {filas > 1 ? (
        <textarea
          id={id}
          ref={refCampo as React.RefObject<HTMLTextAreaElement>}
          rows={filas}
          className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm disabled:opacity-60"
          value={texto}
          disabled={deshabilitado}
          onChange={(e) => escribir(e.target.value)}
        />
      ) : (
        <input
          id={id}
          ref={refCampo as React.RefObject<HTMLInputElement>}
          className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm disabled:opacity-60"
          value={texto}
          disabled={deshabilitado}
          onChange={(e) => escribir(e.target.value)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// EL ESTADO DEL GUARDADO, dicho (anexo 07-03, A4).
//
// Antes era un «Guardando…» que aparecia y desaparecia, y nada mas: no
// habia forma de saber si lo ultimo que se escribio llego. Ahora cada
// estado tiene su palabra, incluida la unica que importa de verdad
// cuando se corta la red.
// ---------------------------------------------------------------------
function IndicadorGuardado({ estado }: { estado: EstadoGuardado }) {
  const [, redibujar] = useState(0);

  // «Guardado hace N s» tiene que envejecer solo: sin esto diria «hace
  // 0 s» para siempre.
  useEffect(() => {
    if (estado.tipo !== "guardado") return;
    const t = window.setInterval(() => redibujar((n) => n + 1), 10_000);
    return () => window.clearInterval(t);
  }, [estado.tipo]);

  switch (estado.tipo) {
    case "guardando":
      return <Badge variant="neutral">Guardando…</Badge>;
    case "pendiente":
      return <Badge variant="neutral">Sin guardar</Badge>;
    case "guardado": {
      const segundos = Math.round((Date.now() - estado.cuando) / 1000);
      return (
        <Badge variant="success">
          {segundos < 10 ? "Guardado" : `Guardado hace ${segundos < 60 ? `${segundos} s` : `${Math.round(segundos / 60)} min`}`}
        </Badge>
      );
    }
    case "sin_conexion":
      return <Badge variant="warning">Sin conexión — se guarda al volver</Badge>;
    case "conflicto":
      return <Badge variant="error">Conflicto</Badge>;
    case "error":
      return <Badge variant="error">No se pudo guardar</Badge>;
    case "rechazado":
      // SE GUARDÓ, MENOS UN CAMPO. Ámbar y no rojo: decir «no se pudo
      // guardar» sería mentir --el texto entró-- y decir «guardado» a
      // secas también.
      return (
        <Badge variant="warning">
          Guardado, menos {estado.rechazados.length === 1 ? "un campo" : `${estado.rechazados.length} campos`}
        </Badge>
      );
    default:
      return null;
  }
}
